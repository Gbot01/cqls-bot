import test from 'node:test'; import assert from 'node:assert';
import { solve } from './solver.mjs';
import { totals } from './engine.mjs';
test('même optimum que la force brute (150 catalogues aléatoires)', async () => {
  let r=11; const rnd=n=>(r=(r*48271)%2147483647)%n;
  const fx=(name,n)=>({type:{name},int_maximum:n});
  for (let t=0;t<150;t++) {
    const slots=['Coiffe','Cape','Amulette','Ceinture'];
    const cat=Array.from({length:12},(_,i)=>({id:i+1,level:200,slot:slots[i%4],setId:rnd(3)||undefined,stats:{Force:rnd(100),Vitalité:rnd(100)}}));
    const sets=new Map([1,2].map(i=>[i,{effects:{2:[fx('Force',rnd(150))],3:[fx('Vitalité',rnd(200))]}}]));
    let best=-1;
    const walk=(s,worn)=>{ if (s===4) { const v=totals(worn,sets,{}); if ((v.Vitalité||0)>=150) best=Math.max(best,v.Force||0); return; }
      walk(s+1,worn); for (const it of cat.filter(i=>i.slot===slots[s])) walk(s+1,[...worn,it]); };
    walk(0,[]);
    const [out]=await solve(cat,sets,{weights:{Force:1},min:{Vitalité:150},results:1,base:{}});
    if (best>=0) { assert.equal(out.stats.Force||0,best); assert.ok(out.valid && out.proven); }
  }
});
test('points de caractéristiques et exo', async () => {
  const [a]=await solve([],new Map(),{weights:{Force:1},points:['Force'],results:1,base:{}}); assert.equal(a, undefined);
  const cat=[{id:1,level:200,slot:'Coiffe',stats:{Force:1}}];
  const [b]=await solve(cat,new Map(),{weights:{Force:1},min:{PA:8},exo:{PA:true},points:['Force'],results:1,base:{PA:7}});
  assert.equal(b.stats.Force,399); assert.equal(b.stats.PA,8); assert.deepEqual(b.exos,['PA']);
});
test('cadenas : un objet verrouillé est conservé même s’il est moins bon', async () => {
  const cat=[{id:1,level:200,slot:'Coiffe',stats:{Force:100}},{id:2,level:200,slot:'Coiffe',stats:{Force:1}}];
  const [r]=await solve(cat,new Map(),{weights:{Force:1},locked:{Coiffe:2},results:1,base:{}});
  assert.equal(r.picks.Coiffe.id,2);
});
test('esquive : objets + Sagesse / 10', async () => {
  const cat=[{id:1,level:200,slot:'Coiffe',stats:{Sagesse:100}},{id:2,level:200,slot:'Coiffe',stats:{'Esquive PA':5,Force:50}}];
  const [r]=await solve(cat,new Map(),{weights:{Force:1},min:{'Esquive PA':10},results:1,base:{}});
  assert.equal(r.picks.Coiffe.id,1); assert.equal(r.stats['Esquive PA'],10); assert.ok(r.valid);
});
test('au-delà du minimum : à force égale, on prend plus d’initiative', async () => {
  const cat=[{id:1,level:200,slot:'Coiffe',stats:{Force:50,Initiative:100}},{id:2,level:200,slot:'Coiffe',stats:{Force:50,Initiative:400}}];
  const [r]=await solve(cat,new Map(),{weights:{Force:1},min:{Initiative:100},surplus:20,results:1,base:{}});
  assert.equal(r.picks.Coiffe.id,2);
});
test('forgemagie % résistance comptée dans la recherche', async () => {
  const cat=[{id:1,level:200,slot:'Coiffe',stats:{Force:1}}];
  const [r]=await solve(cat,new Map(),{weights:{Force:1},min:{'% Résistance Terre':5},resFm:5,results:1,base:{}});
  assert.equal(r.stats['% Résistance Terre'],5); assert.equal(r.fmRes.Terre,1);
});
test('prospection : base + Chance / 10', async () => {
  const cat=[{id:1,level:200,slot:'Coiffe',stats:{Chance:250,Prospection:20}}];
  const [r]=await solve(cat,new Map(),{weights:{Chance:1},min:{Prospection:145},results:1,base:{Prospection:100}});
  assert.equal(r.stats.Prospection,145); assert.ok(r.valid);
});
test('exo : jamais sur une ligne déjà présente, un seul par objet', async () => {
  const solveWith = async stats => (await solve([{id:1,level:200,slot:'Coiffe',stats}],new Map(),{weights:{Force:1},min:{PA:9,PM:4},exo:{PA:true,PM:true},results:1,base:{PA:7,PM:3}}))[0];
  assert.deepEqual((await solveWith({Force:1,PA:1})).exos,['PM']);
  assert.equal((await solveWith({Force:1})).exos.length,1);
});
test('dracorune choisie toute seule, Ébène comprise', async () => {
  const cat=[{id:1,level:200,slot:'Cape',stats:{Chance:80,'Dommages Eau':10}}];
  const run=async weights=>(await solve(cat,new Map(),{weights,runes:['Force','Puissance'],maxRunes:16,results:1,base:{}}))[0].picks.Cape.rune;
  assert.equal(await run({Force:1,Puissance:0.5}),'Chance → Force');
  assert.equal(await run({Puissance:1,Force:0.1}),'Ébène');
});
test('condition « ou » respectée', async () => {
  const leaf=(name,operator,int_value)=>({is_operand:true,condition:{operator,int_value,element:{name}}});
  const cat=[{id:1,level:200,slot:'Coiffe',stats:{Force:100},conditions:{is_operand:false,relation:'or',children:[leaf('PA','<',5),leaf('PM','<',9)]}},{id:2,level:200,slot:'Coiffe',stats:{Force:1}}];
  const run=async PM=>(await solve(cat,new Map(),{weights:{Force:1},results:1,base:{PA:7,PM}}))[0].picks.Coiffe.id;
  assert.equal(await run(3),1); assert.equal(await run(9),2);
});
test('priorité : stats ou résistances', async () => {
  const cat=[{id:1,level:200,slot:'Coiffe',stats:{Force:100,'% Résistance Feu':38}},{id:2,level:200,slot:'Coiffe',stats:{Force:60,'% Résistance Feu':40}}];
  const run=async priority=>(await solve(cat,new Map(),{weights:{Force:1},min:{'Force+Puissance':100,'% Résistance Feu':40},priority,results:1,base:{}}))[0].picks.Coiffe.id;
  assert.equal(await run('stats'),1); assert.equal(await run('defense'),2);
});
test('au-delà du minimum : un PA ou des résistances en plus sont pris', async () => {
  const cat=[{id:1,level:200,slot:'Coiffe',stats:{Force:100,'% Résistance Feu':10}},{id:2,level:200,slot:'Coiffe',stats:{Force:90,'% Résistance Feu':25}}];
  const [r]=await solve(cat,new Map(),{weights:{Force:1},min:{'% Résistance Feu':10},surplus:300,results:1,base:{}});
  assert.equal(r.picks.Coiffe.id,2);
});
test('1600 stats et 38 % battent 1400 et 40 %, mais pas n’importe quoi', async () => {
  const run=async list=>(await solve(list.map(([f,r],i)=>({id:i+1,level:200,slot:'Coiffe',stats:{Force:f,'% Résistance Feu':r}})),new Map(),
    {weights:{Force:1,'% Résistance Feu':1.5},min:{'Force+Puissance':1400,'% Résistance Feu':40},flexible:true,surplus:300,results:1,base:{}}))[0].picks.Coiffe.id;
  assert.equal(await run([[1400,40],[1600,38]]),2); assert.equal(await run([[1400,40],[1700,30]]),1);
});
