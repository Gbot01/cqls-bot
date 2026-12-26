// Exclusions : un mot vise le nom, la catégorie ou la panoplie d'un objet
const plain = s => String(s||'').toLowerCase().normalize('NFD').replace(/\p{M}/gu,'');
const words = text => plain(text).split(/[,;\n]/).map(w => w.trim().replace(/s$/,'').replace(/^(dofu)$/,'dofus')).filter(w => w.length>2);
export function withoutBanned(items, text, keep=[]) {
  const ban = words(text);
  return items.filter(i => keep.includes(i.id) || !ban.some(w => plain(`${i.name} | ${i.type} | ${i.set||''}`).includes(w)));
}
// « sans trophée », « pas de volkorne »
const KNOWN = '(?:trophee|dofus|prysmaradite|familier|montilier|bouclier|muldo|volkorne|dragodinde)s?';
const LIST = new RegExp(`(?:sans|pas de|pas d'|aucun|aucune)\\s*(${KNOWN}(?:\\s*(?:,|ni|et|ou)\\s*(?:de )?${KNOWN})*)`,'g');
export const bannedInPrompt = text => [...plain(text).matchAll(LIST)].flatMap(m => m[1].match(new RegExp(KNOWN,'g')));
