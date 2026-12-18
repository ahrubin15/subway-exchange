// Run with: node --test tests/commutes.test.js
const test=require('node:test');
const assert=require('node:assert/strict');
const C=require('../commutes.js');
const data=require('../commute-stations.js');

const home={id:'a',name:'Morning',route:'6',stop:'632',dir:'S'}; // 33 St, downtown
const memory=(seed={})=>({d:{...seed},getItem(k){return this.d[k]??null;},setItem(k,v){this.d[k]=v;}});

test('station data is complete and unambiguous',()=>{
  for(const route of ['1','2','3','4','5','6','7','A','C','E','B','D','F','M','G','J','Z','L','N','Q','R','W','S']){
    const list=C.stationsFor(route);
    assert.ok(list.length>3,route);
    assert.equal(new Set(list.map(s=>s.label)).size,list.length,'duplicate label on '+route);
    for(const s of list)for(const dir of ['N','S'])assert.notEqual(C.directionLabel(s.stop,dir),'');
  }
  assert.equal(data.stops['632'][0],'33 St');
  assert.ok(C.stationsFor('R').some(s=>s.label==='36 St (Brooklyn)'));
});

test('matches by stop ID, line and direction',()=>{
  const m=(stop,route='6')=>({route,stop,station:'33 St',direction:'Downtown'});
  assert.equal(C.matches(home,m('632S')),true);
  assert.equal(C.matches(home,m('632N')),false,'other direction');
  assert.equal(C.matches(home,m('631S')),false,'other station');
  assert.equal(C.matches(home,m('632S','4')),false,'other line');
});

test('falls back to names when a market has no stop ID',()=>{
  assert.equal(C.matches(home,{route:'6',station:'33 St',direction:'Downtown'}),true);
  assert.equal(C.matches(home,{route:'6',station:'33 St',direction:'Uptown'}),false);
  assert.equal(C.matches(home,{route:'6',station:'28 St',direction:'Downtown'}),false);
  assert.equal(C.matches(home,{route:'6',station:'33 St'}),false,'unknown direction never matches');
});

test('upsert adds, edits, names, and rejects bad input',()=>{
  const one=C.upsert([],{...home,name:'  '}).list;
  assert.equal(one[0].name,'33 St');
  assert.equal(C.upsert(one,{...home,name:'Work'}).list[0].name,'Work');
  assert.match(C.upsert(one,{...home,id:'b'}).error,/already saved/);
  assert.match(C.upsert([],{...home,stop:'L01'}).error,/Choose/);
  const full=C.stationsFor('6').slice(0,C.MAX).map((s,i)=>({id:'x'+i,name:'n',route:'6',stop:s.stop,dir:'N'}));
  assert.match(C.upsert(full,home).error,/up to 6/);
  assert.ok(C.upsert(full,{...full[0],name:'Renamed'}).list,'editing still works when full');
});

test('storage is per player and survives bad data',()=>{
  const s=memory();
  assert.equal(C.save(s,'p1',[home]),true);
  assert.deepEqual(C.load(s,'p1'),[home]);
  assert.deepEqual(C.load(s,'p2'),[]);
  for(const bad of ['{oops','null','{}','[null,5,{"id":"x"}]'])assert.deepEqual(C.load(memory({[C.storageKey('p1')]:bad}),'p1'),[]);
  assert.equal(C.save({setItem(){throw Error('full');}},'p1',[home]),false);
});
