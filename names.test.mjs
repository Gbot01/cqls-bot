import test from 'node:test'; import assert from 'node:assert';
import { itemsInPrompt } from './names.mjs';
import { parsePrompt } from './prompt.mjs';
const items=["Coiffe d'Oto Mustam","Épée d'Amayiro",'Prytek Brillante','Coiffe Fictive'].map((name,n)=>({id:n+1,name,level:200}));
test('objets cités', () => { const r=itemsInPrompt(items,"iop, coiffe oto mustam, épée d'amaryo, prytek brillante, sans la coiffe fictive, cape zzz");
  assert.deepEqual(r.force.map(i=>i.id).sort(),[1,3]); assert.ok(r.missing[0].includes("Épée d'Amayiro")); assert.deepEqual(r.banned.map(i=>i.id),[4]); assert.equal(r.missing.length,2); });
test('résistances poussée, critique et soins', () => { const {req}=parsePrompt('200 resistances poussé, 70 resistance critique, 50 soin');
  assert.equal(req.min['Résistance Poussée'],200); assert.equal(req.min['Résistance Critiques'],70); assert.equal(req.min.Soin,50); });
test('une résistance n’est pas un élément d’attaque', () => assert.deepEqual(parsePrompt('air 200, 40% res terre').req.runes, []) || assert.deepEqual(Object.keys(parsePrompt('air 200, 40% res terre').req.weights).includes('Force'), false));
test('surnom : catégorie + morceau du nom', () => {
  const l=[{id:1,name:"Ardeur d'Oto Mustam",slot:'Coiffe',type:'Chapeau',level:200},{id:2,name:"Tranchant d'Amaryo",slot:'Arme',type:'Épée',level:200}];
  assert.deepEqual(itemsInPrompt(l,"coiffe oto mustam, épée d'amaryo").force.map(i=>i.id),[1,2]);
});
test('esquive dans le prompt', () => { const {req}=parsePrompt('11 pa, 60 esquive pa/pm'); assert.equal(req.min['Esquive PA'],60); assert.equal(req.min['Esquive PM'],60); assert.equal(req.min.PA,11); });
test('épée d’amaryo : Ferveur d’Amayiro, sans proposer de dragodinde', () => {
  const l=[{id:1,name:"Ferveur d'Amayiro",slot:'Arme',type:'Épée',level:200},{id:2,name:'Dragodinde Amande et Dorée',slot:'Familier',type:'Monture',level:60}];
  const r=itemsInPrompt(l,"épée d'amaryo"); assert.deepEqual(r.force.map(i=>i.id),[1]); assert.deepEqual(r.missing,[]);
});
