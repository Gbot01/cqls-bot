import test from 'node:test'; import assert from 'node:assert';
import { spells } from './spells.mjs';
test('sorts : lecture (données fictives)', async () => {
  const get = async url => { const d = url.includes('/breeds') ? [{id:1,shortName:{fr:'Iop'}}] : url.includes('variants') ? [{spellIds:[5]}]
    : url.includes('/spell-levels') ? [{spellId:5,grade:1,apCost:3,effects:[{effectId:97,diceNum:10,diceSide:12}]}] : [{id:5,name:{fr:'Sort fictif'}}];
    return { data:d, total:d.length }; };
  const [s] = await spells('Iop',200,get);
  assert.deepEqual(s.normal, [{element:'Terre',min:10,max:12}]);
});
