// Télécharge le catalogue réel : node sync.mjs
import { writeFile } from 'node:fs/promises';
const API = 'https://api.dofusdu.de/dofus3/v1/fr';
for (const [file,path] of [['equipment','items/equipment/all'],['sets','sets/all']]) {
  const r = await fetch(`${API}/${path}`);
  if (!r.ok) throw new Error(`${path} : HTTP ${r.status}`);
  await writeFile(`${file}.json`, await r.text());
  console.log('OK', file);
}
