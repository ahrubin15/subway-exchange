// Run with: node --test tests/commutes.test.js
const test=require('node:test');
const assert=require('node:assert/strict');
const C=require('../commutes.js');
const data=require('../commute-stations.js');

const leg=(routes,from,to)=>({routes:routes.split(''),from,to});
// The 6 uptown from 33 St to Grand Central, then the 7 to Court Sq.
const work={id:'a',name:'Work',legs:[leg('6','632','631'),leg('7','723','719')]};
const memory=(seed={})=>({d:{...seed},getItem(k){return this.d[k]??null;},setItem(k,v){this.d[k]=v;}});
const at=(route,stop)=>({route,stop});

test('station data is complete and unambiguous',()=>{
  assert.deepEqual([...C.lines].sort(),[...'1234567ABCDEFGJLMNQRSWZ']);
  for(const route of C.lines){
    const list=C.stationsFor(route);
    assert.ok(list.length>3,route);
    assert.equal(new Set(list.map(s=>s.label)).size,list.length,'duplicate label on '+route);
    for(const {stop} of list){
      assert.ok(C.stationName(stop),stop);
      for(const dir of ['N','S'])assert.notEqual(C.directionLabel(stop,dir),'');
      assert.ok(C.destinationsFor(route,stop).length,route+' goes nowhere from '+stop);
    }
  }
  assert.ok(C.stationsFor('R').some(s=>s.label==='36 St (Brooklyn)'));
  assert.deepEqual(C.stationsFor('7').map(s=>s.stop).slice(0,2),['701','702'],'stations are in line order');
});

test('every station offered gives a ride, and every line offered for it shares its stops',()=>{
  for(const route of C.lines)for(const {stop:from} of C.stationsFor(route))for(const g of C.destinationsFor(route,from))for(const {stop:to} of g.stops){
    const trip=C.ride(route,from,to),where=route+' '+from+'-'+to;
    assert.ok(trip,where);assert.equal(trip.dir,g.dir,where);
    assert.equal(trip.stops[0],from);assert.equal(trip.stops.at(-1),to);
    const routes=[route];
    for(const r of C.alsoFor(route,from,to)){
      const shown=C.legRide({routes:[route,r],from,to}).stops;
      for(const x of [route,r])for(const s of C.ride(x,from,to).stops)assert.ok(shown.includes(s),where+' hides '+s+' with '+r);
      routes.push(r);
    }
    assert.ok(C.isValid({id:'x',name:'x',legs:[{routes,from,to}]}),where+' '+routes);
  }
});

test('works out direction, stops and transfers',()=>{
  assert.deepEqual(C.ride('6','635','631'),{dir:'N',stops:['635','634','633','632','631']});
  assert.deepEqual(C.ride('4','635','631').stops,['635','631'],'express skips');
  assert.deepEqual(C.alsoFor('6','635','631'),['4','5']);
  assert.equal(C.ride('6','632','719'),null);
  assert.deepEqual(C.transfersAt('631').map(t=>t.route),['4','5','6','7','S']);
  assert.equal(C.transfersAt('631').find(t=>t.route==='7').from,'723');
  assert.deepEqual(C.transfersAt('632'),[{route:'6',from:'632'}]);
});

test('matches every stop on every leg, in the right direction only',()=>{
  assert.deepEqual(C.locate(work,at('6','632N')),{leg:0,stop:'632'});
  assert.deepEqual(C.locate(work,at('6','631N')),{leg:0,stop:'631'},'arriving at the transfer');
  assert.deepEqual(C.locate(work,at('7','723N')),{leg:1,stop:'723'});
  assert.deepEqual(C.locate(work,at('7','721N')),{leg:1,stop:'721'},'a stop along the way');
  for(const m of [at('6','632S'),at('6','633N'),at('4','631N'),at('7','718N'),at('7','721S')])assert.equal(C.matches(work,m),false,JSON.stringify(m));
  const either={id:'b',name:'b',legs:[leg('64','635','631')]};
  assert.equal(C.matches(either,at('6','633N')),true);assert.equal(C.matches(either,at('4','631N')),true);assert.equal(C.matches(either,at('5','631N')),false);
});

test('falls back to names when a market has no stop ID',()=>{
  const m=(station,direction)=>({route:'6',station,direction});
  assert.equal(C.matches(work,m('33 St','Uptown')),true);
  assert.equal(C.matches(work,m('33 St','Downtown')),false);
  assert.equal(C.matches(work,m('28 St','Uptown')),false);
  assert.equal(C.matches(work,m('33 St')),false,'unknown direction never matches');
});

test('upsert adds, edits, names, and rejects bad input',()=>{
  const one=C.upsert([],{...work,name:'  '}).list;
  assert.equal(one[0].name,'To Court Sq');
  assert.equal(C.upsert(one,work).list[0].name,'Work');
  assert.match(C.upsert(one,{...work,id:'b'}).error,/already saved/);
  assert.match(C.upsert([],{...work,legs:[]}).error,/Choose/);
  assert.match(C.upsert([],{...work,legs:[work.legs[0],leg('7','723','')]}).error,/Train 2: Choose/);
  assert.match(C.upsert([],{...work,legs:[work.legs[0],leg('7','719','718')]}).error,/do not connect/);
  assert.match(C.upsert([],{...work,legs:[leg('67','632','631')]}).error,/do not connect/,'7 cannot make that trip');
  const full=C.destinationsFor('6','640')[0].stops.slice(0,C.MAX).map((s,i)=>({id:'x'+i,name:'n',legs:[leg('6','640',s.stop)]}));
  assert.match(C.upsert(full,work).error,/up to 6/);
  assert.ok(C.upsert(full,{...full[0],name:'Renamed'}).list,'editing still works when full');
});

test('reverse gives the trip home',()=>{
  const home=C.reverse(work);
  assert.deepEqual(home,{id:'a',name:'Work',legs:[leg('7','719','723'),leg('6','631','632')]});
  assert.deepEqual(C.reverse(home),work);
  assert.equal(C.reverse({...work,name:'To Court Sq'}).name,'To 33 St','automatic names follow the trip');
});

test('storage is per player, survives bad data and upgrades old commutes',()=>{
  const s=memory();
  assert.equal(C.save(s,'p1',[work]),true);
  assert.deepEqual(C.load(s,'p1'),[work]);
  assert.deepEqual(C.load(s,'p2'),[]);
  for(const bad of ['{oops','null','{}','[null,5,{"id":"x"},{"id":"x","name":"x","legs":[null]}]'])assert.deepEqual(C.load(memory({[C.storageKey('p1')]:bad}),'p1'),[]);
  assert.equal(C.save({setItem(){throw Error('full');}},'p1',[work]),false);
  const [old]=C.load(memory({[C.storageKey('p1')]:'[{"id":"o","name":"Old","route":"6","stop":"632","dir":"S"}]'}),'p1');
  assert.deepEqual(old,{id:'o',name:'Old',legs:[{routes:['6'],from:'632',dir:'S'}]});
  assert.equal(C.matches(old,at('6','632S')),true);assert.equal(C.matches(old,at('6','632N')),false);
  assert.equal(C.reverse(old),null);
  assert.equal(data.stops['632'][0],'33 St');
});
