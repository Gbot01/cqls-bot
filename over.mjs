// Over vita : +100 sur la ligne si elle reste sous 505 ; sinon le gain est jugé trop faible
export const overGain = i => !i.custom && !['Dofus','Familier'].includes(i.slot) && i.stats['Vitalité']>0 && i.stats['Vitalité']<=405 ? 100 : 0;
export const withOver = i => overGain(i) ? { ...i, over:100, stats:{ ...i.stats, 'Vitalité':i.stats['Vitalité']+100 } } : i;
// l'exo PA prend la place de l'over sur son objet, l'exo PM n'en laisse que la moitié
export const EXO_COST = { PA:100, PM:50 };
