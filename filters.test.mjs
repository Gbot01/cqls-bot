import test from 'node:test'; import assert from 'node:assert';
import { withoutBanned, bannedInPrompt } from './filters.mjs';
const items=[{id:1,name:'Cascadeur',type:'Trophée'},{id:2,name:'Coiffe',type:'Chapeau',set:'Panoplie Volkorne'},{id:3,name:'Dofus Ocre',type:'Dofus'}];
const ids=(t,k)=>withoutBanned(items,t,k).map(i=>i.id);
test('filtres', () => { assert.deepEqual(ids('trophées, volkorne'),[3]); assert.deepEqual(ids('Dofus Ocre'),[1,2]); assert.deepEqual(ids('volkorne',[2]),[1,2,3]);
  assert.deepEqual(bannedInPrompt('Iop sans trophée, pas de Volkorne, sans dracorune'),['trophee','volkorne']); assert.deepEqual(bannedInPrompt('sans trophées ni muldo'),['trophees','muldo']); });
