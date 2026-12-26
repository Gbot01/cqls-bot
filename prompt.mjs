// Interprétation par règles (sans IA externe)
const CLASSES = 'Bellaphone Crâ Ecaflip Eliotrope Eniripsa Enutrof Féca Forgelance Huppermage Iop Osamodas Ouginak Pandawa Roublard Sacrieur Sadida Sram Steamer Xélor Zobal'.split(' ');
const EL = { terre:['Force','Terre'], feu:['Intelligence','Feu'], eau:['Chance','Eau'], air:['Agilité','Air'] };
export function parsePrompt(text) {
  const t = text.toLowerCase().replace(/(\d)k(\d?)/g,(_,a,b)=>String(a*1000+(b||0)*100)).replace(/(\d)[ \u00a0\u202f](\d{3})\b/g,'$1$2');
  const req = { min:{}, max:{}, weights:{Vitalité:0.1}, runes:[], maxRunes:0 }, warnings = [];
  const num = re => { const m = t.match(re); return m && Number(m[1]); };
  req.level = num(/(?:niveau|niv\.?|lvl)\s*(\d+)/) ?? 200;
  req.cls = CLASSES.find(c => t.includes(c.toLowerCase()));
  const set = (k,v) => { if (v!=null) req.min[k]=v; };
  set('PA',num(/(\d+)\s*pa\b/)); set('PM',num(/(\d+)\s*pm\b/)); set('Portée',num(/(\d+)\s*po\b/));
  set('Vitalité',num(/(\d+)\s*(?:de )?(?:vitalité|vita)/));
  set('Initiative',num(/(\d+)\s*(?:d['’]\s*|de |en )?(?:ini\b|initiative)/));
  set('Résistance Poussée',num(/(\d+)\s*(?:de )?r[ée]s\w*\s*(?:de )?pouss/));
  set('Résistance Critiques',num(/(\d+)\s*(?:de )?r[ée]s\w*\s*(?:de )?crit/));
  for (const [re,name] of [['(?:esquive|esq)','Esquive'],['(?:retrait|ret)','Retrait']]) {
    const m = t.match(new RegExp(`(\\d+)\\s*(?:en |de |d['’])?${re}\\w*\\s*(pa|pm)?(?:\\s*(?:/|et|-)?\\s*(pm|pa))?`));
    if (m) for (const x of m[2] ? [m[2],m[3]].filter(Boolean) : ['pa','pm']) set(`${name} ${x.toUpperCase()}`,Number(m[1]));
  }
  set('Tacle',num(/(\d+)\s*(?:de )?tacle/)); set('Fuite',num(/(\d+)\s*(?:de )?fuite/));
  set('Prospection',num(/(\d+)\s*(?:de )?(?:prospection|pp\b)/));
  set('Soin',num(/(\d+)\s*(?:de )?soins?/));
  // « 40% res terre » parle de défense, pas de l'élément d'attaque
  const attack = t.replace(/(\d+\s*%\s*)?r[ée]s\w*\s*(terre|feu|eau|air|neutre)|\d+\s*%\s*(terre|feu|eau|air|neutre)/g,' ');
  const els = Object.entries(EL).filter(([w]) => new RegExp(`(^|[^a-zé])${w}($|[^a-zé])`).test(attack));
  for (const [w,[stat,el]] of els) {
    Object.assign(req.weights,{ [stat]:1, ['Dommages '+el]:5, Puissance:1, Dommages:5 });
    req.runes.push(stat);
    set(`Dommages ${el}+Dommages`, num(new RegExp(`(\\d+)\\s*(?:de )?(?:do|dos|dommages?)\\s*${w}`)));
  }
  // « 1300-1400 stats » = caractéristique + Puissance
  const total = num(/(\d{3,4})(?:\s*(?:-|à)\s*\d{3,4})?\s*(?:de |en )?(?:stats?|carac)/);
  if (total && els.length) for (const [,[stat]] of els) set(stat+'+Puissance', total);
  const res = el => num(new RegExp(`(\\d+)\\s*%\\s*(?:de )?(?:r[ée]s\\w*\\s*)?${el}`));
  const other = num(/(\d+)\s*%\s*(?:(?:de )?r[ée]s\w*\s*)?(?:dans |pour |sur )?(?:les |le )?(?:autres|reste|partout)/);
  for (const el of ['neutre','terre','feu','eau','air']) {
    const v = res(el) ?? other;
    if (v!=null) set('% Résistance '+el[0].toUpperCase()+el.slice(1), Math.min(50,v));
  }
  if (/pvp/.test(t) && req.level===200) {
    if (!req.min.PA) { set('PA',11); warnings.push('PvP : 11 PA minimum supposés.'); }
    if (!req.min.PM) { set('PM',5); warnings.push('PvP : 5 PM minimum supposés.'); }
  }
  if (/dracorune/.test(t) && !/sans dracorune/.test(t)) {
    req.maxRunes = num(/(\d+)\s*dracorunes?/) ?? 16;
    if (/ébène/.test(t)) req.runes.push('Puissance');
  } else req.runes = [];
  if (!els.length) warnings.push('Aucun élément reconnu.');
  if (/garder|conserver/.test(t)) warnings.push('Pour garder un objet, utilise son cadenas.');
  warnings.unshift('Compris : ' + Object.entries(req.min).map(([k,v])=>`${k} ${v}`).join(', '));
  return { req, warnings };
}
