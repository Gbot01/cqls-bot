// Recherche exacte : programmation linéaire en nombres entiers (HiGHS)
import loadHighs from 'highs';
import { overGain } from './over.mjs';
import { totals, variants, meets, DERIVED } from './engine.mjs';
const CAP = k => ({ PA:12, PM:6, 'Portée':6 })[k] ?? (k.startsWith('% Résistance ') && !/mêlée|distance/i.test(k) ? 50 : null);
const ELEMS = ['Force','Intelligence','Chance','Agilité'];
const parts = k => k.split('+').flatMap(n => n==='Initiative' ? [n,...ELEMS] : [n]);
const leaves = n => !n ? [] : n.is_operand ? [n.condition] : n.relation==='and' ? n.children.map(leaves).reduce((a,b)=>a&&b&&a.concat(b),[]) : null;
const readable = n => !n || (n.is_operand ? ['<','>'].includes(n.condition.operator) && meets(n,{})!==null : ['and','or'].includes(n.relation) && n.children.every(readable));
export const usable = it => readable(it.conditions);
const allLeaves = n => !n ? [] : n.is_operand ? [n.condition] : n.children.flatMap(allLeaves);

export async function solve(catalog, sets, req) {
  const highs = await loadHighs();
  const { level=200, min={}, max={}, weights={Vitalité:0.1}, locked={}, runes=[], maxRunes=0, results=3, seconds=30, exo={}, points, surplus=0, exoCost={}, resFm=0, priority='stats', flexible=false } = req;
  // importance d'un minimum de stats ou de dommages face aux autres critères
  const offence = { stats:5, equilibre:1, defense:0.1 }[priority] ?? 5;
  const base = { PA:level>=100?7:6, PM:3, ...req.base };
  const bonus = (id,n) => totals(Array.from({length:n},()=>({stats:{},setId:id})), sets, {});
  const lockedIds = [...new Set(Object.values(locked))];
  // un objet imposé est gardé même si sa condition n'est pas lisible
  const items = catalog.filter(i => i.level<=level && (usable(i) || lockedIds.includes(i.id)));
  for (const id of lockedIds) if (!items.some(i => i.id===id)) throw new Error('Objet verrouillé invalide ou condition non gérée');
  // on écarte les runes qui font moins bien qu'une autre version du même objet (sans risque s'il n'y a pas de maximum)
  const useful = [...new Set([...Object.keys(weights), ...Object.keys(min), ...items.flatMap(i => usable(i) ? allLeaves(i.conditions).map(c => c.element?.name) : [])].flatMap(k => k ? parts(k) : []).flatMap(k => DERIVED[k] ? [k,DERIVED[k]] : [k]))];
  const best = list => Object.keys(max).length ? list : list.reduce((kept,v) => {
    const beats = (a,b) => (!a.rune || b.rune) && useful.every(k => (a.stats[k]||0)>=(b.stats[k]||0));
    return kept.some(o => beats(o,v)) ? kept : [...kept.filter(o => !beats(v,o)), v];
  }, []);
  let pool = items.flatMap(it => best(variants(it, maxRunes?runes:[])));
  // un objet sans panoplie est inutile si assez d'autres font au moins aussi bien partout (même optimum)
  if (!Object.keys(max).length) {
    const beats = (a,b) => a.id!==b.id && !a.conditions && !sets.has(a.setId) && (!a.rune || b.rune) && (!a.twoHanded || b.twoHanded) && (!a.over || b.over)
      && (a.type!=='Prysmaradite' || b.type==='Prysmaradite') && Object.keys(exo).every(k => !exo[k] || !(a.stats[k]>0) || b.stats[k]>0)
      && useful.every(k => (a.stats[k]||0)>=(b.stats[k]||0));
    const out = new Set(), slots = {};
    for (const v of pool) (slots[v.slot] ||= []).push(v);
    for (const [slot,list] of Object.entries(slots)) {
      const need = (slot==='Anneau'?2:slot==='Dofus'?6:1) + results - 1;
      const total = v => useful.reduce((s,k)=>s+(v.stats[k]||0),0);
      const kept = [];
      for (const v of [...list].sort((a,b)=>total(b)-total(a))) {
        const ids = new Set();
        if (!sets.has(v.setId) && !lockedIds.includes(v.id)) for (const o of kept) if (beats(o,v) && ids.add(o.id).size>=need) break;
        if (ids.size>=need) out.add(v); else kept.push(v);
      }
    }
    pool = pool.filter(v => !out.has(v));
  }
  const vars = pool.map((v,n) => ({ ...v, x:'x'+n }));
  const rows = [], bin = [], bounds = [];
  const sum = list => list.map(([c,v]) => `${c<0?'-':'+'} ${Math.abs(c)} ${v}`).join('\n ') || '+ 0 x0';
  const row = (list,op,rhs) => rows.push(` c${rows.length}: ${sum(list)} ${op} ${rhs}`);
  const group = key => vars.reduce((m,v) => { const k = key(v); if (k!=null) (m[k] ||= []).push([1,v.x]); return m; }, {});
  for (const [k,l] of Object.entries(group(v=>v.slot))) row(l,'<=',k==='Anneau'?2:k==='Dofus'?6:1);
  for (const l of Object.values(group(v=>v.id))) row(l,'<=',1);
  for (const id of lockedIds) row(vars.filter(v=>v.id===id).map(v=>[1,v.x]),'=',1);
  const some = (f,limit) => { const l = vars.filter(f).map(v=>[1,v.x]); if (l.length) row(l,'<=',limit); };
  some(v=>v.rune, maxRunes); some(v=>v.type==='Prysmaradite', 1);
  const shields = vars.filter(v=>v.slot==='Bouclier'), two = vars.filter(v=>v.twoHanded);
  if (shields.length && two.length) row([...shields,...two].map(v=>[1,v.x]),'<=',1);
  const panos = []; // y = « exactement n pièces de la panoplie »
  for (const [id,l] of Object.entries(group(v => sets.has(v.setId)?v.setId:null))) {
    const size = Math.min(16, new Set(vars.filter(v=>v.setId==id).map(v=>v.id)).size);
    const ys = Array.from({length:size},(_,i) => ({ n:i+1, y:`y${id}_${i+1}`, stats:bonus(+id,i+1) }));
    ys.forEach(y => { bin.push(y.y); panos.push(y); });
    row(ys.map(y=>[1,y.y]),'<=',1);
    row([...l, ...ys.map(y=>[-y.n,y.y])],'=',0);
  }
  // exos : un seul PA, PM et PO, sur un objet qui n'a pas déjà la ligne
  const extra = [], gen = [];
  for (const k of ['PA','PM','Portée']) if (exo[k]) {
    const y = 'z'+extra.length, hosts = vars.filter(v => !['Dofus','Familier'].includes(v.slot) && !(v.stats[k]>0));
    bin.push(y); extra.push({ y, stats:{ [k]:1, ...(exoCost[k] && {'Vitalité':-exoCost[k]}) }, exo:k });
    row([[1,y], ...hosts.map(v=>[-1,v.x])], '<=', 0);
  }
  // un seul exo par objet
  const ex = extra.filter(e => e.exo);
  if (ex.length>1) row([...ex.map(e=>[1,e.y]), ...vars.filter(v => !['Dofus','Familier'].includes(v.slot) && ex.some(e => !(v.stats[e.exo]>0))).map(v=>[-1,v.x])], '<=', 0);
  // % résistance forgé : seulement sur les objets qui ne prennent pas l'over vita
  if (resFm) {
    const hosts = vars.filter(v => !['Dofus','Familier'].includes(v.slot) && !v.over && !overGain(v)), used = [];
    for (const e of ['Neutre','Terre','Feu','Eau','Air']) if (min['% Résistance '+e]) {
      const y = 'f'+gen.length; gen.push(y); used.push([1,y]); bounds.push(` 0 <= ${y} <= 9`);
      extra.push({ y, stats:{ ['% Résistance '+e]:resFm }, res:e });
    }
    if (used.length) row([...used, ...extra.filter(e=>['PA','PM'].includes(e.exo)).map(e=>[1,e.y]), ...hosts.map(v=>[-1,v.x])], '<=', 0);
  }
  // points : 5 par niveau ; un point d'élément coûte 1, 2, 3 puis 4 par tranche de 100
  if (points) {
    const cost = [];
    for (const k of points) for (const [t,price] of (k==='Vitalité' ? [1] : [1,2,3,4]).entries()) {
      const y = 'p'+gen.length;
      gen.push(y); extra.push({ y, stats:{ [k]:1 } }); cost.push([price,y]);
      bounds.push(` 0 <= ${y} <= ${k==='Vitalité' || t===3 ? 5*(level-1) : 100}`);
    }
    row(cost,'<=',5*(level-1));
  }
  // expression d'une statistique : termes variables + constante de base
  const expr = k => { const names = parts(k), t = [];
    for (const o of [...vars,...panos,...extra]) { const c = names.reduce((s,n)=>s+(o.stats[n]||0),0); if (c) t.push([c,o.x||o.y]); }
    return [t, names.reduce((s,n)=>s+(base[n]||0),0)]; };
  const objective = [], made = new Map();
  const stat = k => { // variable = valeur retenue (plafonnée) de la statistique
    if (made.has(k)) return made.get(k);
    const e = 'e'+made.size; made.set(k,e);
    const [t,c] = expr(k), cap = CAP(k);
    for (const part of k.split('+')) if (DERIVED[part]) { // +1 par tranche de 10 Sagesse ou Agilité
      const q = 'q'+gen.length, [src,add] = expr(DERIVED[part]), terms = [[10,q], ...src.map(([a,v])=>[-a,v])];
      gen.push(q); bounds.push(` -inf <= ${q} <= +inf`);
      row(terms,'<=',add); row(terms,'>=',add-9); t.push([1,q]);
    }
    row([[1,e], ...t.map(([a,v])=>[-a,v])], cap==null?'=':'<=', c);
    bounds.push(` -inf <= ${e} <= ${cap ?? '+inf'}`);
    return e;
  };
  for (const [k,w] of Object.entries(weights)) if (w) objective.push([w,stat(k)]);
  for (const [limits,sign] of [[min,1],[max,-1]]) for (const [k,v] of Object.entries(limits)) {
    const slack = 'm'+rows.length;
    const hard = k==='PA'||k==='PM'||k==='Portée', res = k.startsWith('% Résistance '), main = /Puissance|^(Force|Intelligence|Chance|Agilité|Dommages)/.test(k);
    // petite marge peu pénalisée : 3 % de résistance ou 5 % d'une autre valeur peuvent être échangés contre un gros gain
    const tol = !flexible || hard || main || sign<0 ? 0 : res ? 3 : Math.floor(Math.abs(v)*0.05), soft = 'n'+rows.length;
    row([[1,stat(k)],[sign,slack], ...(tol?[[1,soft]]:[])], sign>0?'>=':'<=', v);
    if (tol) { bounds.push(` 0 <= ${soft} <= ${tol}`); objective.push([-(res?60:1500/Math.abs(v)), soft]); }
    if (sign>0 && surplus) objective.push([(k==='PA'||k==='PM'?5:1)*surplus/Math.max(1,Math.abs(v)), stat(k)]); // bonus au-dessus du minimum
    objective.push([-10000*(k==='PA'||k==='PM'?10:main?offence:1)/Math.max(1,Math.abs(v)), slack]);
  }
  for (const e of extra) if (e.exo) objective.push([-0.01,e.y]); // pas d'exo inutile
  // la condition s'applique seulement si « on » vaut 1 ; un « ou » choisit au moins une branche
  const require = (node,on) => {
    if (node.is_operand) { const c = node.condition, [terms,k] = expr(c.element.name), M = 100000;
      if (c.operator==='<') row([...terms,[M,on]],'<=', c.int_value-1-k+M); else row([...terms,[-M,on]],'>=', c.int_value+1-k-M); }
    else if (node.relation==='and') node.children.forEach(n => require(n,on));
    else { const branches = node.children.map((n,i) => { const y = `o${rows.length}_${i}`; bin.push(y); require(n,y); return y; });
      row([...branches.map(y=>[1,y]), [-1,on]], '>=', 0); }
  };
  for (const v of vars) if (v.conditions && usable(v)) require(v.conditions, v.x);
  bin.push(...vars.map(v=>v.x));
  const found = [], until = Date.now()+seconds*1000;
  while (found.length<results && Date.now()<until) {
    const lp = `Maximize\n obj: ${sum(objective)}\nSubject To\n${rows.join('\n')}\nBounds\n${bounds.join('\n')}\nGeneral\n ${gen.join('\n ')}\nBinary\n ${bin.join('\n ')}\nEnd`;
    const sol = highs.solve(lp, { time_limit: Math.max(1,(until-Date.now())/1000), mip_rel_gap: 0 });
    const chosen = vars.filter(v => sol.Columns?.[v.x]?.Primal>0.5);
    if (!chosen.length) break;
    const added = {}, used = [], fmRes = {};
    for (const e of extra) { const q = Math.round(sol.Columns[e.y]?.Primal||0); if (!q) continue; if (e.exo) used.push(e.exo); if (e.res) { fmRes[e.res]=q; continue; } for (const k in e.stats) if (!e.exo) added[k]=(added[k]||0)+q; }
    const start = { ...base }; for (const e of extra) { const q=Math.round(sol.Columns[e.y]?.Primal||0); for (const k in e.stats) start[k]=(start[k]||0)+q*e.stats[k]; }
    const stats = totals(chosen,sets,start), picks = {}, n = {};
    for (const {x,...it} of chosen) { n[it.slot]=(n[it.slot]||0)+1; picks[['Anneau','Dofus'].includes(it.slot)?it.slot+n[it.slot]:it.slot]=it; }
    const val = k => k.split('+').reduce((s,a)=>s+(stats[a]||0),0);
    found.push({ picks, stats, added, fmRes, exos:used, unchecked:chosen.filter(i=>!usable(i)).map(i=>i.name), proven: sol.Status==='Optimal', unknown:[],
      valid: Object.entries(min).every(([k,v])=>val(k)>=v) && Object.entries(max).every(([k,v])=>val(k)<=v) && chosen.every(i=>meets(i.conditions,stats)===true) });
    row(chosen.map(v=>[1,v.x]),'<=',chosen.length-1); // interdit ce stuff pour trouver le suivant
  }
  return found;
}
