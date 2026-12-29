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

test('live vehicle markers use reported stops, the correct direction, and a fresh feed',()=>{
  const now=1800000000000,timestamp=now/1000;
  const train=(tripId,routeId,stopId,currentStatus,secondsAgo=0)=>({vehicle:{trip:{tripId,routeId},stopId,currentStatus,timestamp:timestamp-secondsAgo}});
  const feed={header:{timestamp},entity:[train('front','6','632N',1),train('next','6','631N',2),train('other-way','6','632S',1),train('express','7X','721N',0,100),train('no-position','7','',2)]};
  const positions=C.feedPositions(feed,now);
  assert.deepEqual(positions.map(({route,stop,status,older})=>[route,stop,status,older]),[['6','632',1,false],['6','631',2,false],['6','632',1,false],['7','721',0,true]]);
  assert.deepEqual(C.trainsOnLeg(work.legs[0],[...positions,positions[0]]).map(train=>train.stop),['632','631'],'every train once, in order, one direction only');
  assert.deepEqual(C.trainsOnLeg(work.legs[1],positions).map(train=>train.service),['7X']);
  assert.equal(C.feedPositions(feed,now+151000),null);
});

test('lettered trains: ones that have not left are skipped, and ones between stations are heading to the next',()=>{
  // From the MTA's B feed on December 29, 2026 at 1:45 PM.
  const now=1798569919000,at=seconds=>now/1000+seconds;
  const entity=(tripId,stopId,sequence,seconds,stops,currentStatus=1)=>[
    {tripUpdate:{trip:{tripId,routeId:'B'},stopTimeUpdate:stops.map(([id,due])=>({stopId:id,arrival:{time:at(due)},departure:{time:at(due)}}))}},
    {vehicle:{trip:{tripId,routeId:'B'},stopId,...(sequence?{currentStopSequence:sequence}:{}),currentStatus,timestamp:at(seconds)}}];
  const feed={header:{timestamp:now/1000},entity:[
    ...entity('083250','D13S',0,251,[['D13S',251]],undefined),...entity('084400','D13S',0,1121,[['D13S',1121]],2),
    ...entity('080350','A16S',13,-6,[['A16S',-6],['A17S',60]]),
    ...entity('077100','A20S',27,-347,[['A21S',60]]),
    ...entity('081950','D13S',0,-61,[['A15S',60]]),
  ]};
  const trains=C.feedPositions(feed,now);
  assert.deepEqual(trains.map(({stop,status,from,older})=>[stop,status,from,older]),[['A16',1,'',false],['A21',2,'A20',false],['A15',2,'D13',false]]);
  assert.equal(trains[1].due,now+60000);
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

// A pretend account shared by any number of browsers, with the same rules as migrations/0053_saved_commutes.sql.
function account(){
  const rows=[],log=[];
  const a={rows,log,fail:null,async call(name,args){
    log.push(name);await null;
    if(a.fail)throw Object.assign(Error('Request failed'),a.fail);
    if(name==='get_my_commutes')return structuredClone(rows);
    const i=rows.findIndex(r=>r.commute_id===args.p_commute_id);
    if(name==='delete_my_commute'){if(i>=0)rows.splice(i,1);return i>=0;}
    if(i<0&&rows.length>=C.MAX)throw Object.assign(Error('Request failed'),{status:400,detail:'Commute limit reached'});
    const row=structuredClone({commute_id:args.p_commute_id,commute_name:args.p_name,legs:args.p_legs});
    if(i<0)rows.push(row);else rows[i]=row;
    return args.p_commute_id;
  }};
  return a;
}
const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const trip=(n,to='631')=>({id:uid(n),name:'Trip '+n,legs:[leg('6','632',to)]});
const trips=C.destinationsFor('6','640')[0].stops.map((s,i)=>({id:uid(100+i),name:'T'+i,legs:[leg('6','640',s.stop)]}));
let made=900;
const browser=(a,storage=memory())=>({storage,...C.createStore({storage,userId:'p',call:a.call,newId:()=>uid(made++)})});
const seeded=list=>memory({[C.storageKey('p')]:JSON.stringify(list)});

test('commutes saved before accounts are uploaded once, without duplicates',async()=>{
  const a=account(),old={id:'short-id',name:'Old',legs:[{routes:['6'],from:'632',dir:'S'}]};
  await a.call('save_my_commute',{p_commute_id:uid(5),p_name:'Already there',p_legs:trip(1).legs});
  const phone=browser(a,seeded([trip(1),trip(2,'630'),old]));
  assert.equal(phone.list().length,3,'shown before the account loads');
  assert.deepEqual(await phone.sync(),{left:0});
  assert.deepEqual(phone.list().map(c=>c.name),['Already there','Trip 2','Old']);
  assert.match(a.rows[2].commute_id,/^[0-9a-f-]{36}$/,'old short IDs are replaced');
  assert.deepEqual(C.load(phone.storage,'p'),phone.list(),'browser copy matches');
  a.rows.length=0;await phone.sync();
  assert.deepEqual(phone.list(),[],'removed elsewhere stays removed');
});

test('two devices share one account',async()=>{
  const a=account(),phone=browser(a),laptop=browser(a);
  await phone.sync();await laptop.sync();
  await phone.put(trip(1));await laptop.sync();
  assert.deepEqual(laptop.list(),[trip(1)]);assert.equal(laptop.place(),'account');
  await laptop.put({...trip(1),name:'Renamed'});await phone.sync();
  assert.equal(phone.list()[0].name,'Renamed');
  await phone.remove(uid(1));await laptop.sync();
  assert.deepEqual(laptop.list(),[]);
});

test('a failed change keeps the list as it was, and a retry does not duplicate',async()=>{
  const a=account(),b=browser(a);
  await b.sync();await b.put(trip(1));
  a.fail={status:503};
  await assert.rejects(b.put(trip(2,'630')));await assert.rejects(b.remove(uid(1)));await assert.rejects(b.sync());
  assert.deepEqual(b.list(),[trip(1)]);assert.equal(b.place(),'account','an outage does not switch to browser-only');
  a.fail=null;
  await b.put(trip(2,'630'));await b.put(trip(2,'630'));
  assert.equal(a.rows.length,2);
});

test('an upload that fails part way carries on next time',async()=>{
  const a=account(),b=browser(a,seeded(trips.slice(0,3))),call=a.call;let n=0;
  const flaky=browser({call:(name,args)=>name==='save_my_commute'&&++n===2?Promise.reject(Object.assign(Error(),{status:0})):call(name,args)},b.storage);
  await assert.rejects(flaky.sync());assert.equal(flaky.list().length,3,'nothing is lost');
  await flaky.sync();assert.equal(a.rows.length,3);
});

test('a full account says how many did not fit',async()=>{
  const a=account();for(const t of trips.slice(0,5))await a.call('save_my_commute',{p_commute_id:t.id,p_name:t.name,p_legs:t.legs});
  const b=browser(a,seeded([trips[0],trip(1),trip(2,'630')]));
  assert.deepEqual(await b.sync(),{left:1});assert.equal(b.list().length,6);
  await assert.rejects(b.put(trips[7]),e=>/limit/.test(e.detail));
});

test('without the backend functions, everything stays in the browser and is uploaded later',async()=>{
  const a=account(),s=memory(),b=browser(a,s);a.fail={status:404};
  await b.put(trip(1));await b.sync();
  assert.equal(b.place(),'browser');assert.deepEqual(C.load(s,'p'),[trip(1)]);
  a.fail=null;const later=browser(a,s);await later.sync();
  assert.deepEqual(a.rows.map(r=>r.commute_id),[uid(1)]);
  const blocked=browser(a,{getItem:()=>null,setItem(){throw Error('full');}});a.fail={status:404};
  await assert.rejects(blocked.put(trip(1)),e=>e.reason==='storage');
});

test('a slow refresh cannot undo a save made while it was running',async()=>{
  const a=account();let release;const gate=new Promise(r=>release=r);
  const b=browser({call:async(n,x)=>{const r=await a.call(n,x);if(n==='get_my_commutes')await gate;return r;}});
  const sync=b.sync(),put=b.put(trip(1));release();await Promise.all([sync,put]);
  assert.deepEqual(b.list(),[trip(1)]);
});

test('plans a trip from the lines a rider ticked and adds the transfer',()=>{
  const trip=(lines,from,to)=>C.planTrip(lines,from,to);
  const flushing=trip(['1','2','3','7'],'701','137');
  assert.deepEqual(flushing.legs.map(l=>[[...l.routes].sort().join(''),l.from,l.to]),[['7','701','725'],['123','127','137']]);
  assert.deepEqual(flushing.unused,[]);
  assert.deepEqual(trip(['2','7'],'137','701').legs.map(l=>l.routes[0]),['2','7']); // works from either end
  assert.equal(trip(['4','5'],'621','419').legs.length,1); // same tracks: one train, no transfer
  assert.deepEqual(trip(['7','A'],'701','725').unused,['A']);
  assert.equal(trip(['7'],'701','137'),null);
  assert.ok(C.missingLines(['7'],'701','137').includes('2'));
  assert.equal(trip(['7'],'701','701'),null);
  assert.equal(trip([],'701','725'),null);
  assert.equal(trip(['1','7'],'725','127'),null); // the same station
});
test('every planned trip can be saved',()=>{
  const all=C.lines,pick=(list,n)=>list[n%list.length];let planned=0;
  for(let n=0;n<400;n++){
    const lines=[...new Set([pick(all,n*7),pick(all,n*11+3),pick(all,n*5+1)])];
    const from=pick(C.stationsFor(lines[0]),n*13).stop,to=pick(C.stationsFor(lines.at(-1)),n*17+5).stop;
    const plan=C.planTrip(lines,from,to);if(!plan)continue;
    planned++;
    assert.ok(C.upsert([],{id:'t',name:'',legs:plan.legs}).list,JSON.stringify([lines,from,to,plan]));
    assert.ok(C.connects(from,plan.legs[0].from)&&C.connects(plan.legs.at(-1).to,to));
  }
  assert.ok(planned>200);
});

test('quick trips last 24 hours, stay in this browser and keep their end time when edited',()=>{
  let time=1e12;const storage=memory(),quick=()=>C.createQuickTrips({storage,userId:'u',now:()=>time});
  quick().put({id:'q',name:'Museum',legs:work.legs});
  assert.deepEqual(quick().list().map(c=>[c.id,c.expires]),[['q',1e12+86400000]]);
  assert.deepEqual(C.createQuickTrips({storage,userId:'other',now:()=>time}).list(),[]);
  assert.deepEqual(C.load(storage,'u'),[]); // never mixed in with saved commutes
  time+=3600000;quick().put({id:'q',name:'Zoo',legs:work.legs});
  assert.deepEqual(quick().list().map(c=>[c.name,c.expires]),[['Zoo',1e12+86400000]]);
  time=1e12+86400000;assert.deepEqual(quick().list(),[]);
  assert.throws(()=>C.createQuickTrips({storage:null,userId:'u'}).put(work),e=>e.reason==='storage');
  assert.match(C.upsert(['a','b','c'].map(id=>({...work,id,legs:[leg('7','701',{a:'702',b:'705',c:'706'}[id])]})),{...work,id:'d'},C.QUICK_MAX).error,/3 quick trips/);
});
