// Sorts depuis DofusDB (format à confirmer sur les données réelles)
const API = 'https://api.dofusdb.fr';
const EFFECT = { 91:'Eau',92:'Terre',93:'Air',94:'Feu',95:'Neutre',96:'Eau',97:'Terre',98:'Air',99:'Feu',100:'Neutre' };
const cache = new Map();
async function all(path, get) {
  const out = [];
  for (;;) {
    const r = await get(`${API}/${path}${path.includes('?')?'&':'?'}$limit=50&$skip=${out.length}`);
    out.push(...r.data);
    if (!r.data.length || out.length >= r.total) return out;
  }
}
const web = async url => { const r = await fetch(url,{ signal:AbortSignal.timeout(20000) }); if (!r.ok) throw new Error(`DofusDB : HTTP ${r.status}`); return r.json(); };
const lines = fx => [...new Map((fx||[]).filter(e => EFFECT[e.effectId]).map(e =>
  [`${e.effectId}:${e.diceNum}:${e.diceSide}`, { element:EFFECT[e.effectId], min:e.diceNum, max:e.diceSide||e.diceNum }])).values()];

export async function spells(cls, level, get=web) {
  if (!cache.has(cls)) {
    const breed = (await all('breeds',get)).find(b => b.shortName?.fr===cls);
    if (!breed) throw new Error('Classe introuvable sur DofusDB');
    const ids = (await all(`spell-variants?breedId=${breed.id}`,get)).flatMap(v => v.spellIds);
    if (!ids.length) throw new Error('Aucun sort trouvé');
    const list = await all(`spells?${ids.map(i=>'id[$in][]='+i).join('&')}`,get);
    const levels = await all(`spell-levels?${ids.map(i=>'spellId[$in][]='+i).join('&')}`,get);
    cache.set(cls, list.map(s => ({ name:s.name.fr, image:s.img, levels:levels.filter(l => l.spellId===s.id) })));
  }
  return cache.get(cls).map(s => {
    const l = s.levels.filter(x => (x.minPlayerLevel||1)<=level).sort((a,b)=>b.grade-a.grade)[0];
    return l && { name:s.name, image:s.image, pa:l.apCost, po:`${l.minRange} - ${l.range}`, cc:l.criticalHitProbability, normal:lines(l.effects), crit:lines(l.criticalEffect) };
  }).filter(Boolean);
}
