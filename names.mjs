// Repère les objets cités dans le prompt, même sans « de / d' » ou avec une petite faute
const STOP = new Set(['de','d','du','des','la','le','l','les','a','au','aux']);
const tok = s => String(s||'').toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').split(/[^a-z0-9]+/).filter(w => w && !STOP.has(w));
const TYPE = /^(coiffe|chapeau|casque|masque|cape|amulette|anneau|ceinture|bottes|epee|baton|dague|arc|baguette|marteau|hache|pelle|faux|lance|bouclier|dofus|prytek|familier)$/;
function dist(a,b) { // distance d'édition
  let prev = [...Array(b.length+1).keys()];
  for (let i=1;i<=a.length;i++) { const cur=[i];
    for (let j=1;j<=b.length;j++) cur[j]=Math.min(prev[j]+1, cur[j-1]+1, prev[j-1]+(a[i-1]!==b[j-1]));
    prev=cur; }
  return prev[b.length];
}
const like = (a,b) => a===b || (a.length>=5 && b.length>=5 && dist(a,b) <= (Math.min(a.length,b.length)>=6?2:1));
export function itemsInPrompt(items, text, level=200) {
  const segs = String(text).split(/[,;.\n+]|\bet\b|\bavec\b/i).map(raw => ({ raw:raw.trim(), words:tok(raw), hit:false }));
  const list = items.filter(i => i.level<=level).map(i => ({ i, w:tok(i.name) })).filter(x => x.w.join('').length>=6)
    .sort((a,b) => b.w.length-a.w.length || b.i.level-a.i.level);
  const force = [], banned = [];
  for (const fuzzy of [false,true]) for (const { i, w } of list) {
    if (fuzzy && w.length<2) continue;
    for (const s of segs) {
      const at = s.words.findIndex((_,p) => w.every((x,k) => { const y=s.words[p+k]; return y && (fuzzy?like(x,y):x===y); })
        && (!fuzzy || w.some((x,k) => x===s.words[p+k])));
      if (at<0) continue;
      (/\b(sans|pas de|aucun|aucune)\b/i.test(s.raw) ? banned : force).push(i);
      s.words.splice(at,w.length,'#'); s.hit = true; break;
    }
  }
  // « coiffe oto mustam » : catégorie + un morceau du nom (Ardeur d'Oto Mustam)
  const SLOT = { coiffe:'Coiffe', chapeau:'Coiffe', casque:'Coiffe', masque:'Coiffe', cape:'Cape', amulette:'Amulette', anneau:'Anneau', ceinture:'Ceinture', bottes:'Bottes', bouclier:'Bouclier', dofus:'Dofus', prytek:'Dofus', familier:'Familier',
    epee:'Arme', baton:'Arme', dague:'Arme', arc:'Arme', baguette:'Arme', marteau:'Arme', hache:'Arme', pelle:'Arme', faux:'Arme', lance:'Arme' };
  for (const s of segs) {
    const kind = !s.hit && s.words.find(x => SLOT[x]);
    const rest = s.words.filter(x => !SLOT[x]);
    if (!kind || rest.join('').length<5) continue;
    let found = items.filter(i => i.level<=level && i.slot===SLOT[kind] && rest.every(a => tok(i.name).some(b => like(a,b))));
    const exactType = found.filter(i => tok(i.type)[0]===kind);
    if (exactType.length) found = exactType;
    // surnom écorché (« épée d'amaryo ») : dans la même catégorie seulement, et s'il n'y a qu'un candidat
    if (!found.length) found = items.filter(i => i.level<=level && tok(i.type)[0]===kind && rest.every(a => tok(i.name).some(b => a.length>=6 && dist(a,b)<=3)));
    if (new Set(found.map(i=>i.name)).size!==1) continue; // plusieurs candidats : on ne devine pas
    (/\b(sans|pas de|aucun|aucune)\b/i.test(s.raw) ? banned : force).push(found.sort((a,b)=>b.level-a.level)[0]);
    s.hit = true;
  }
  // parties qui ressemblent à un objet mais ne correspondent à rien
  const missing = segs.filter(s => !s.hit && s.words.some(x => TYPE.test(x))).map(s => {
    const score = x => x.w.reduce((n,a) => n+(s.words.some(b => like(a,b) || (a.length>=5 && dist(a,b)<=3)) ? (TYPE.test(a)?1:3) : 0),0);
    const kind = s.words.find(x => TYPE.test(x)), same = list.filter(x => tok(x.i.type)[0]===kind);
    const close = (same.length?same:list.filter(x => x.w.some(a => s.words.some(b => like(a,b))))).map(x => [score(x),x.i.name]).filter(x => x[0]>=3).sort((a,b) => b[0]-a[0]).slice(0,3).map(x => x[1]);
    return `« ${s.raw} » non trouvé` + (close.length ? ` (proches : ${close.join(', ')})` : '');
  });
  return { force, banned, missing };
}
