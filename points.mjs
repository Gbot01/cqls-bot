// Répartition classique : 600 points dans le ou les éléments, le reste en Vitalité
const toStat = p => { let s=0; for (const price of [1,2,3]) { const n=Math.min(100,Math.floor(p/price)); s+=n; p-=n*price; } return s+Math.floor(p/4); };
export function classic(level, els=[]) {
  const total = 5*(level-1), share = els.length ? Math.floor(Math.min(600,total)/els.length) : 0;
  const out = { 'Vitalité': total-share*els.length };
  for (const e of els) out[e] = toStat(share);
  return out;
}
