import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { SLOTS, normalize, totals, variants } from './engine.mjs';
import { withoutBanned, bannedInPrompt } from './filters.mjs';
import { classic } from './points.mjs';
import { itemsInPrompt } from './names.mjs';
import { overGain, withOver, EXO_COST } from './over.mjs';
import { usable } from './solver.mjs';
import { spells } from './spells.mjs';
import { parsePrompt } from './prompt.mjs';
const API = 'https://api.dofusdu.de/dofus3/v1/fr';
import { Worker } from 'node:worker_threads';
let busy = false;
function search(req, pool) {
  if (busy) return Promise.reject(new Error('Une recherche est déjà en cours, réessaie dans un instant'));
  busy = true;
  return new Promise((ok,ko) => {
    const w = new Worker(new URL('./worker.mjs',import.meta.url), { workerData:{ items:pool, sets, req } });
    const timer = setTimeout(() => { w.terminate(); ko(new Error('Recherche trop longue')); }, (req.seconds+90)*1000);
    w.once('message', m => m.error ? ko(new Error(m.error)) : ok(m.results));
    w.once('error', ko);
    w.once('exit', () => { clearTimeout(timer); busy = false; ko(new Error('Recherche interrompue')); });
  });
}
let items = [], sets = new Map(), error = 'Catalogue en cours de chargement';

async function get(path, file) {
  if (process.env.CATALOG_DIR) return JSON.parse(await readFile(`${process.env.CATALOG_DIR}/${file}.json`,'utf8'));
  const r = await fetch(`${API}/${path}`, { signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
async function load() {
  try {
    const e = await get('items/equipment/all','equipment'), s = await get('sets/all','sets');
    const nextSets = new Map((s.sets||s).map(x => [x.ankama_id,x]));
    const next = (e.items||e).map(i => normalize(i,nextSets)).filter(Boolean);
    try { // montures : facultatif, le site fonctionne sans
      const m = await get('mounts/all','mounts');
      for (const x of m.mounts||m.items||m) {
        const family = x.family?.name || x.family_name || 'Monture';
        const mount = normalize({ ...x, level:60, type:{name:'Familier'} });
        if (mount && Object.keys(mount.stats).length) next.push({ ...mount, id:1e7+x.ankama_id, type:'Monture '+family });
      }
    } catch (e) { console.error('Montures non chargées :', e.message); }
    if (!next.length) throw new Error('catalogue vide');
    items = next; sets = nextSets; error = null;
    console.log(`${items.length} objets, ${sets.size} panoplies`);
    setTimeout(load, 12*3600e3);
  } catch (e) {
    console.error(e); if (!items.length) error = `Catalogue indisponible (${e.message}), nouvel essai dans 1 min`;
    setTimeout(load, 60000);
  }
}
const body = async req => { let d=''; for await (const c of req) { d+=c; if (d.length>2e4) throw new Error('Requête trop grande'); } return JSON.parse(d||'{}'); };
const baseOf = b => { const l = Number(b.level)||200, p = b.parcho?100:0;
  return { PA:l>=100?7:6, PM:3, Prospection:100, 'Vitalité':50+5*l+p, Sagesse:p, Force:p, Intelligence:p, Chance:p, 'Agilité':p }; };
// lignes saisies par la personne : seulement des nombres, sous des noms raisonnables
const custom = (item,stats,rune) => stats ? { ...item, custom:true, ...(typeof rune==='string' && { rune:rune.slice(0,40) }), stats:Object.fromEntries(Object.entries(stats).slice(0,40).filter(([k,v]) => k.length<50 && !/[+\n]/.test(k) && Number.isFinite(v))) } : item;
const addTo = (base,more) => { for (const [k,v] of Object.entries(more||{})) if (Number.isFinite(v)) base[k]=(base[k]||0)+v; return base; };
const clean = o => Object.fromEntries(Object.entries(o||{}).filter(([,v]) => Number.isFinite(v)));

http.createServer(async (req,res) => {
  const send = (code,data,type='application/json') => { res.writeHead(code,{'content-type':type+'; charset=utf-8'}); res.end(type==='application/json'?JSON.stringify(data):data); };
  try {
    const url = new URL(req.url,'http://x');
    if (url.pathname==='/') return send(200, await readFile(new URL('./index.html',import.meta.url)), 'text/html');
    if (url.pathname==='/api/health') return send(200,{ objets:items.length, panoplies:sets.size, erreur:error });
    if (url.pathname==='/api/spells') return send(200, await spells(url.searchParams.get('cls'), Number(url.searchParams.get('level'))||200));
    if (url.pathname==='/api/class') {
      const r = await fetch('https://api.dofusdb.fr/breeds?$limit=50',{ signal:AbortSignal.timeout(15000) });
      const c = (await r.json()).data.find(b => b.shortName?.fr===url.searchParams.get('cls'));
      return send(200,{ image: c?.img || null });
    }
    if (url.pathname==='/api/diagnostic') { // objets écartés de la recherche, par type de condition
      const skipped = items.filter(i => !usable(i)), groups = {};
      const walk = n => n.is_operand ? [`${n.condition.element?.name} ${n.condition.operator}`] : [n.relation, ...n.children.flatMap(walk)];
      for (const i of skipped) { const key = [...new Set(walk(i.conditions))].join(' | '); (groups[key] ||= []).push(i.name); }
      return send(200,{ total:items.length, ecartes:skipped.length, conditions:Object.entries(groups).sort((a,b)=>b[1].length-a[1].length).slice(0,25).map(([condition,l])=>({ condition, objets:l.length, exemples:l.slice(0,3) })) });
    }
    if (error) return send(503,{ erreur:error });
    if (url.pathname==='/api/items') {
      const kind = (url.searchParams.get('slot')||'').replace(/\d+$/,''), q = (url.searchParams.get('q')||'').toLowerCase(), level = Number(url.searchParams.get('level'))||200;
      const want = (url.searchParams.get('stats')||'').split(',').filter(Boolean);
      return send(200, items.filter(i => i.slot===kind && i.level<=level && i.name.toLowerCase().includes(q)).sort((a,b)=>b.level-a.level).filter(i => want.every(k => i.stats[k]>0)).sort((a,b) => want.reduce((s,k)=>s+b.stats[k]-a.stats[k],0) || b.level-a.level).slice(0,60));
    }
    if (req.method!=='POST') return send(404,{ erreur:'Introuvable' });
    const b = await body(req);
    const locked = Object.fromEntries(Object.entries(b.locked||{}).filter(([k]) => SLOTS.includes(k)));
    // un objet verrouillé devenu introuvable (MJ, etc.) ne doit pas bloquer la recherche
    const lost = Object.keys(locked).filter(k => !items.some(i => i.id===locked[k]));
    lost.forEach(k => delete locked[k]);
    if (url.pathname==='/api/stats') {
      const level = Number(b.level)||200;
      const worn = Object.values(b.picks||{}).map(p => {
        const item = items.find(i => i.id===p.id);
        if (item && p.stats) return custom(item,p.stats,p.rune);
        return item && (variants(item,['Force','Intelligence','Chance','Agilité','Puissance',...['Neutre','Terre','Feu','Eau','Air'].map(e=>'res:'+e)]).findLast(v => v.rune===p.rune) || item);
      }).filter(Boolean).map(i => b.over ? withOver(i) : i);
      const start = addTo(baseOf(b), b.points==='classic' ? classic(level,b.elements) : b.points==='auto' ? b.added : {});
      for (const k of b.exos||[]) addTo(start, { [k]:1, ...(b.over && EXO_COST[k] && {'Vitalité':-EXO_COST[k]}) });
      for (const [e,n] of Object.entries(b.fmRes||{})) addTo(start, { ['% Résistance '+e]: n*(Number(b.resFm)||0) });
      return send(200, totals(worn, sets, start));
    }
    let request, warnings = [];
    if (url.pathname==='/api/prompt') ({ req:request, warnings } = parsePrompt(String(b.text||'')));
    else if (url.pathname==='/api/optimize') {
      const min = clean(b.min), weights = { Vitalité:0.1 };
      for (const [stat,el] of [['Force','Terre'],['Intelligence','Feu'],['Chance','Eau'],['Agilité','Air']])
        if (b.elements?.includes(stat)) Object.assign(weights,{ [stat]:1, ['Dommages '+el]:5, Puissance:1, Dommages:5 });
      const maxRunes = Math.min(16, Math.max(0, Number(b.maxRunes)||0));
      request = { level:Number(b.level)||200, min, max:clean(b.max), weights, maxRunes, runes: maxRunes ? [...(b.elements||[]), ...(b.ebene?['Puissance']:[])] : [] };
    } else return send(404,{ erreur:'Introuvable' });
    const all = ['Force','Intelligence','Chance','Agilité'];
    if (url.pathname==='/api/prompt' && !request.maxRunes && !/sans dracorune/i.test(b.text||'') && b.maxRunes) request.maxRunes = 16;
    if (request.maxRunes) { // le solveur choisit : éléments utiles, Ébène et Ivoire
      const want = all.filter(e => request.weights[e] || request.min[e] || request.min[e+'+Puissance']);
      request.runes = [...(want.length?want:all), 'Puissance', ...['Neutre','Terre','Feu','Eau','Air']
        .filter(e => request.min['% Résistance '+e]>0 || request.min['Résistance '+e]>0).map(e => 'res:'+e)];
    }
    // tout ce qui rend un stuff meilleur compte toujours, même sans le demander
    for (const [k,w] of [...['Neutre','Terre','Feu','Eau','Air'].map(e=>['% Résistance '+e,1.5]),['% Critique',1],['Dommages Critiques',0.5],['Initiative',0.01]])
      request.weights[k] = (request.weights[k]||0)+w;
    let banned = [];
    if (url.pathname==='/api/prompt') {
      const found = itemsInPrompt(items, b.text, request.level); banned = found.banned.map(i=>i.id);
      found.force.forEach((i,n) => locked['prompt'+n] = i.id);
      if (found.force.length) warnings.push('Objets imposés : '+found.force.map(i=>i.name).join(', '));
      warnings.push(...found.missing);
    }
    const chars = ['Vitalité', ...Object.keys(request.weights).filter(k => ['Force','Intelligence','Chance','Agilité'].includes(k))];
    const fixed = b.points==='classic' ? classic(request.level, chars.slice(1)) : null;
    const results = await search({ ...request, exo: b.exo||{}, points: b.points==='auto' ? chars : null, base: addTo(baseOf({ ...b, level: request.level }), fixed), locked, results: b.time==='rapide'?1:3, seconds: { rapide:15, normal:60, long:180 }[b.time]||60, surplus:300, flexible: !/strict|imp[ée]rativement/i.test(String(b.text||'')), exoCost: b.over ? EXO_COST : {}, resFm: Math.min(15, Math.max(0, Number(b.resFm)||0)) }, withoutBanned(items, [b.ban||'', ...bannedInPrompt(String(b.text||''))].join(','), Object.values(locked)).filter(i => !banned.includes(i.id)).map(i => Object.values(locked).includes(i.id) ? custom(i,b.custom?.[i.id]?.stats,b.custom?.[i.id]?.rune) : i).map(i => b.over ? withOver(i) : i));
    if (lost.length) warnings.push(`Objet verrouillé retiré car interdit ou introuvable : ${lost.join(', ')}`);
    if (fixed) results.forEach(r => r.added = fixed);
    if (!results.length) warnings.push('Aucun stuff possible avec ces objets imposés.');
    send(200,{ over: !!b.over, exo: b.exo||{}, forced: Object.values(locked), request, warnings, results, elements: chars.slice(1) });
  } catch (e) { send(400,{ erreur:e.message }); }
}).listen(process.env.PORT||3000, '0.0.0.0');
load();
