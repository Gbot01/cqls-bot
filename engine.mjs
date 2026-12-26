export const SLOTS = ['Coiffe','Cape','Amulette','Anneau1','Anneau2','Ceinture','Bottes','Arme','Bouclier','Familier','Dofus1','Dofus2','Dofus3','Dofus4','Dofus5','Dofus6'];
const TYPES = { Coiffe:['Chapeau'], Cape:['Cape','Sac à dos'], Amulette:['Amulette'], Anneau:['Anneau'], Ceinture:['Ceinture'], Bottes:['Bottes'], Bouclier:['Bouclier'], Familier:['Familier','Montilier'], Dofus:['Dofus','Trophée','Prysmaradite'] };
const EL = { Force:'Terre', Intelligence:'Feu', Chance:'Eau', 'Agilité':'Air' };
const CAPS = { PA:12, PM:6, 'Portée':6 };
const NO_RUNE = /volkorne|boréale|nocturlabe/i;
const get = (s,k) => k.split('+').reduce((t,x) => t+(s[x]||0), 0);
export const DERIVED = { 'Retrait PA':'Sagesse','Retrait PM':'Sagesse','Esquive PA':'Sagesse','Esquive PM':'Sagesse', Tacle:'Agilité', Fuite:'Agilité', Prospection:'Chance' };
const fix = n => n.replace(/^Dommage\b/,'Dommages').replace(/^Dommages Critique$/,'Dommages Critiques').replace(/^Invocation$/,'Invocations');
const add = (s,k,v) => { s[k] = (s[k]||0)+v; };

export function statsOf(effects=[]) {
  const s = {};
  for (const e of effects) {
    if (e.type?.is_active || e.type?.is_meta || e.type.name.trim().endsWith(':') || /^(Attitude|Dracorune)/.test(e.type.name)) continue; // dégâts d'arme et effets spéciaux non calculés
    add(s, fix(e.type.name), e.ignore_int_max ? e.int_minimum : e.int_maximum); // jet parfait
  }
  return s;
}

// Versions d'un objet avec au plus UNE dracorune
export function variants(item, runes=[]) {
  const out = [item];
  if (item.rune) return out; // déjà une dracorune // lignes modifiées à la main : on n'y touche plus
  if (item.slot==='Dofus' || item.slot==='Familier' || NO_RUNE.test(item.set||'')) return out;
  const move = (s,a,b) => { if (a in s) { add(s,b,s[a]); delete s[a]; } };
  for (const rune of runes) {
    if (rune.startsWith('res:')) { // Ivoire : résistances % et fixes d'un élément vers un autre
      const to = rune.slice(4), keys = e => ['% Résistance '+e,'Résistance '+e];
      if (keys(to).some(k => k in item.stats)) continue;
      for (const from of ['Neutre','Terre','Feu','Eau','Air']) {
        if (from===to || !keys(from).some(k => k in item.stats)) continue;
        const s = {...item.stats};
        keys(from).forEach((k,i) => move(s,k,keys(to)[i]));
        out.push({...item, stats:s, rune:`Ivoire ${from} → ${to}`});
      }
    } else if (rune==='Puissance') { // Ébène : 70 % de la plus haute valeur
      const s = {...item.stats};
      for (const [keys,to] of [[Object.keys(EL),'Puissance'],[Object.values(EL).map(x=>'Dommages '+x),'Dommages']]) {
        const found = keys.filter(k => s[k]>0);
        if (!found.length) continue;
        add(s,to,Math.floor(0.7*Math.max(...found.map(k=>s[k]))));
        found.forEach(k => delete s[k]);
        out.push({...item, stats:s, rune:'Ébène'});
      }
    } else if (EL[rune]) {
      const to = EL[rune];
      if (rune in item.stats || 'Dommages '+to in item.stats) continue;
      for (const [from,el] of Object.entries(EL)) {
        if (!(from in item.stats) && !('Dommages '+el in item.stats)) continue;
        const s = {...item.stats};
        move(s,from,rune); move(s,'Dommages '+el,'Dommages '+to);
        out.push({...item, stats:s, rune:`${from} → ${rune}`});
      }
    }
  }
  return out;
}

export function normalize(raw, sets=new Map()) {
  const type = raw.type?.name;
  const slot = raw.is_weapon ? 'Arme' : Object.keys(TYPES).find(k => TYPES[k].includes(type));
  if (/\bMJ\b|ma[iî]tre jarbo/i.test(raw.name)) return null; // réservé aux maîtres de jeu
  return slot && { id:raw.ankama_id, name:raw.name, level:raw.level, slot, type, image:raw.image_urls?.icon,
    stats:statsOf(raw.effects), setId:raw.parent_set?.id, set:sets.get(raw.parent_set?.id)?.name ?? raw.parent_set?.name,
    twoHanded:!!raw.is_two_handed, conditions:raw.condition_tree };
}

export function totals(items, sets, base={}) {
  const s = {...base}, count = new Map();
  for (const it of items) {
    for (const [k,v] of Object.entries(it.stats)) add(s,k,v);
    if (it.setId) count.set(it.setId,(count.get(it.setId)||0)+1);
  }
  for (const [id,n] of count) {
    const fx = sets.get(id)?.effects;
    const bonus = Array.isArray(fx) ? fx[n-1] : fx?.[n];
    for (const [k,v] of Object.entries(statsOf(bonus||[]))) add(s,k,v);
  }
  for (const [k,c] of Object.entries(CAPS)) if (s[k]>c) s[k]=c;
  for (const e of ['Neutre','Terre','Feu','Eau','Air']) if (s['% Résistance '+e]>50) s['% Résistance '+e]=50;
  for (const [k,from] of Object.entries(DERIVED)) if (s[from]) add(s,k,Math.floor(s[from]/10));
  const ini = get(s,'Force+Intelligence+Chance+Agilité'); if (ini) add(s,'Initiative',ini);
  return s;
}

// true / false, ou null si la condition n'est pas reconnue
export function meets(node, stats) {
  if (!node) return true;
  if (!node.is_operand) {
    const r = node.children.map(c => meets(c,stats));
    if (node.relation==='or') return r.includes(true) ? true : r.includes(null) ? null : false;
    return r.includes(false) ? false : r.includes(null) ? null : true;
  }
  const { operator, int_value, element } = node.condition;
  if (!['PA','PM','Portée','Vitalité','Force','Intelligence','Chance','Agilité','Sagesse'].includes(element?.name)) return null;
  const v = stats[element.name]||0;
  return operator==='<' ? v<int_value : operator==='>' ? v>int_value : null;
}

const gap = (s,min={},max={}) =>
  Object.entries(min).reduce((g,[k,v]) => g+(k==='PA'||k==='PM'?10:1)*Math.max(0,v-get(s,k))/Math.max(1,Math.abs(v)), 0) +
  Object.entries(max).reduce((g,[k,v]) => g+Math.max(0,get(s,k)-v)/Math.max(1,Math.abs(v)), 0);
const value = (s,w) => Object.entries(w).reduce((t,[k,x]) => t+(s[k]||0)*x, 0);

export function optimize(catalog, sets, req) {
  const { level=200, min={}, max={}, weights={Vitalité:0.1}, locked={}, runes=[], maxRunes=0, width=400, perSlot=80, results=5 } = req;
  const base = { PA: level>=100?7:6, PM:3, ...req.base };
  const score = s => value(s,weights) - 10000*gap(s,min,max);
  const pool = {};
  for (const it of catalog) if (it.level<=level)
    for (const v of variants(it, maxRunes?runes:[])) (pool[it.slot] ||= []).push(v);
  const quick = it => value(it.stats,weights) + Object.entries(min).reduce((t,[k,v]) => t+100*get(it.stats,k)/Math.max(1,v), 0);
  for (const k in pool) { // élagage : meilleurs objets + meilleurs de chaque panoplie
    const sorted = pool[k].sort((a,b)=>quick(b)-quick(a)), seen = {};
    pool[k] = sorted.filter((it,i) => i<perSlot || (it.setId && (seen[it.setId]=(seen[it.setId]||0)+1)<=3));
  }
  const slots = [...SLOTS].sort((a,b) => !!locked[b] - !!locked[a]); // verrouillés d'abord
  const lockedIds = new Set(Object.values(locked));
  let beam = [{ picks:{}, items:[] }];
  for (const slot of slots) {
    const kind = slot.replace(/\d+$/,'');
    let cands = (pool[kind]||[]).filter(i => !lockedIds.has(i.id));
    if (locked[slot]!=null) {
      const item = catalog.find(i => i.id===locked[slot]);
      if (!item || item.slot!==kind || item.level>level) throw new Error(`Objet verrouillé invalide : ${slot}`);
      cands = variants(item, maxRunes?runes:[]);
    }
    const next = new Map();
    for (const b of beam) {
      if (locked[slot]==null) next.set(sig(b.picks), {...b, score:b.score ?? score(totals(b.items,sets,base))});
      for (const it of cands) {
        if (b.items.some(o => o.id===it.id)) continue;
        if (it.rune && b.items.filter(o=>o.rune).length>=maxRunes) continue;
        if (it.type==='Prysmaradite' && b.items.some(o=>o.type===it.type)) continue;
        const items = [...b.items,it];
        if (items.some(o=>o.twoHanded) && items.some(o=>o.slot==='Bouclier')) continue;
        const picks = {...b.picks,[slot]:it};
        next.set(sig(picks), { picks, items, score:score(totals(items,sets,base)) });
      }
    }
    beam = [...next.values()].sort((a,b)=>b.score-a.score).slice(0,width);
  }
  // amélioration : on remplace un objet à la fois tant que le score monte
  const full = items => { const s = totals(items,sets,base); return score(s) - 5000*items.filter(i => meets(i.conditions,s)!==true).length; };
  const end = Date.now()+8000; // l'amélioration s'arrête après 8 s
  for (const b of beam.slice(0,results)) {
    let best = full(b.items);
    for (let pass=0; pass<3; pass++) for (const slot of SLOTS) {
      if (locked[slot]!=null || Date.now()>end) continue;
      for (const it of pool[slot.replace(/\d+$/,'')]||[]) {
        const rest = b.items.filter(o => o!==b.picks[slot]), items = [...rest,it];
        if (lockedIds.has(it.id) || rest.some(o=>o.id===it.id) || (it.rune && rest.filter(o=>o.rune).length>=maxRunes)
          || (it.type==='Prysmaradite' && rest.some(o=>o.type===it.type))
          || (items.some(o=>o.twoHanded) && items.some(o=>o.slot==='Bouclier'))) continue;
        const v = full(items);
        if (v>best) { best=v; b.items=items; b.picks={...b.picks,[slot]:it}; }
      }
    }
  }
  beam = [...new Map(beam.map(b => [sig(b.picks),b])).values()];
  const all = beam.map(b => {
    const stats = totals(b.items,sets,base);
    const checks = b.items.map(i => meets(i.conditions,stats));
    return { picks:b.picks, stats, score:score(stats), unknown:b.items.filter((_,i)=>checks[i]===null).map(i=>i.name),
      valid: gap(stats,min,max)===0 && checks.every(c=>c===true) };
  }).sort((a,b) => b.valid-a.valid || b.score-a.score);
  return all.slice(0,results);
}
// même ensemble d'objets = même stuff, quel que soit l'ordre des anneaux ou Dofus
const sig = p => Object.entries(p).map(([s,i]) => s.replace(/\d+$/,'')+i.id+(i.rune||'')).sort().join('|');
