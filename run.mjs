// node run.mjs "stuff niveau 200 terre 12 PA 6 PM avec 2 dracorunes"
import { readFile } from 'node:fs/promises';
import { normalize, optimize } from './engine.mjs';
import { parsePrompt } from './prompt.mjs';
const load = async f => JSON.parse(await readFile(f,'utf8'));
const e = await load('equipment.json'), s = await load('sets.json');
const sets = new Map((s.sets||s).map(x=>[x.ankama_id,x]));
const { req, warnings } = parsePrompt(process.argv[2]||'');
console.log(req, warnings);
for (const r of optimize((e.items||e).map(i=>normalize(i,sets)).filter(Boolean), sets, req)) {
  console.log(r.valid?'\nCONFORME':'\nNON CONFORME', r.stats);
  for (const [slot,i] of Object.entries(r.picks)) console.log(' ',slot,i.name,i.rune?`[Dracorune ${i.rune}]`:'');
}
