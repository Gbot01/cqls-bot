// Objets FICTIFS, réservés aux tests
import test from 'node:test'; import assert from 'node:assert';
import { optimize, variants } from './engine.mjs';
import { parsePrompt } from './prompt.mjs';
const it = (id,slot,stats,extra={}) => ({id,slot,stats,name:'T'+id,level:200,...extra});
const fx = (name,n) => ({type:{name},int_minimum:n,int_maximum:n});
const cat = [it(1,'Coiffe',{Force:100}), it(2,'Coiffe',{Force:10},{setId:1}), it(3,'Cape',{Force:10},{setId:1}), it(4,'Coiffe',{PA:1})];
const sets = new Map([[1,{effects:{2:[fx('Force',200)]}}]]);
const run = o => optimize(cat,sets,{weights:{Force:1},...o})[0];
test('panoplie', () => assert.equal(run({}).stats.Force, 220));
test('cadenas', () => assert.equal(run({locked:{Coiffe:1}}).picks.Coiffe.id, 1));
test('minimum PA', () => { const r=run({min:{PA:8}}); assert.ok(r.valid); assert.equal(r.picks.Coiffe.id,4); });
test('impossible signalé', () => assert.equal(run({min:{PA:12}}).valid, false));
test('niveau', () => assert.deepEqual(run({level:50}).picks, {}));
test('dracorune', () => assert.equal(variants(it(9,'Cape',{Chance:50,'Dommages Eau':8}),['Force'])[1].stats['Dommages Terre'], 8));
test('prompt', () => { const {req}=parsePrompt('Iop terre niveau 200, 12 PA, 4 500 vitalité'); assert.equal(req.min.PA,12); assert.equal(req.min['Vitalité'],4500); });
test('prompt réel', () => { const {req}=parsePrompt("Roublard air niveau 200 pvp, je veux 1k3-1k4 stats (puissance/agi cumuler) +-200 do air, 15% res neutre et 40% dans les autres +-, 3000 d'ini +-");
  assert.equal(req.cls,'Roublard'); assert.equal(req.min['Agilité+Puissance'],1300); assert.equal(req.min['Dommages Air+Dommages'],200);
  assert.equal(req.min['% Résistance Neutre'],15); assert.equal(req.min['% Résistance Feu'],40); assert.equal(req.min.Initiative,3000); });
test('dracorune Ivoire : % et fixe déplacés ensemble', () => {
  const v=variants(it(9,'Cape',{'% Résistance Feu':12,'Résistance Feu':20}),['res:Terre']);
  assert.equal(v[1].stats['% Résistance Terre'],12); assert.equal(v[1].stats['Résistance Terre'],20); assert.equal(v[1].stats['% Résistance Feu'],undefined);
});
test('dracorune posée après la forgemagie, une seule', () => {
  const v=variants(it(9,'Cape',{'% Résistance Feu':12,'Vitalité':450},{custom:true}),['res:Terre']); assert.equal(v[1].stats['Vitalité'],450);
  assert.equal(variants(it(9,'Cape',{'% Résistance Feu':12},{custom:true,rune:'Ébène'}),['res:Terre']).length,1);
});
