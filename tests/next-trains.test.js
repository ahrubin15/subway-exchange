// Run with: node --test tests/next-trains.test.js
const test=require('node:test');
const assert=require('node:assert/strict');
const T=require('../next-trains.js');

const NOW=Date.parse('2026-12-28T15:00:00Z');
// A small protobuf writer, so the raw feed and the decoded feed come from the same made-up trains.
const varint=n=>{const out=[];while(n>127){out.push(n%128+128);n=Math.floor(n/128);}return [...out,n];};
const number=(field,n)=>[...varint(field*8),...varint(n)];
const block=(field,bytes)=>[...varint(field*8+2),...varint(bytes.length),...bytes];
const text=(field,value)=>block(field,[...Buffer.from(value)]);
/* trains: {route, assigned (true, false, or undefined for no MTA fields), stops: [[stop, seconds away, 'departs'?]]} */
function feed(trains,age=0){
  const raw=[...block(1,text(1,'1.0'))],entity=[];
  trains.forEach((train,index)=>{
    const extra=train.assigned===undefined?[]:block(1001,[...text(1,'01 1200 A/B'),...(train.assigned?number(2,1):[])]);
    raw.push(...block(2,[...text(1,String(index)),...block(3,block(1,[...text(1,train.id||'trip'+index),...text(5,train.route),...extra]))]));
    entity.push({tripUpdate:{trip:{tripId:train.id||'trip'+index,routeId:train.route,...train.trip},stopTimeUpdate:train.stops.map(([stopId,seconds,departs])=>({stopId,[departs?'departure':'arrival']:{time:NOW/1000+seconds}}))}});
    raw.push(...block(2,[...text(1,'v'+index),...block(4,[])])); // the train position that follows each trip
    entity.push({vehicle:{}});
  });
  return T.feedTrips({header:{timestamp:NOW/1000-age},entity},Uint8Array.from(raw),NOW);
}
const leg={routes:['4','5','6'],from:'631',to:'635'}; // Grand Central to Union Sq
const stops=seconds=>[['631S',seconds],['635S',seconds+300]];
const next=(trains,ride=leg)=>T.nextTrains(ride,'S',feed(trains),NOW);
const row=(scope,line,stop_id,minutes_away,pct_within_2_min,first_day='2026-12-02',last_day='2026-12-26')=>({scope,line,stop_id,minutes_away,pct_within_2_min,first_day,last_day});

test('lists the next three trains that stop where the rider gets on and off',()=>{
  const trains=next([
    {route:'6',assigned:true,stops:stops(900)},{route:'4',assigned:true,stops:stops(60)},{route:'5',assigned:true,stops:stops(400)},
    {route:'6',assigned:true,stops:stops(1300)},
    {route:'7',assigned:true,stops:stops(30)}, // another line
    {route:'4',assigned:true,stops:[['631S',45]]}, // ends before the rider's stop
    {route:'4',assigned:true,stops:[['635N',10],['631N',50]]}, // other direction
    {route:'4',assigned:true,stops:stops(-90)}, // already gone
    {route:'4',assigned:true,stops:stops(20),trip:{scheduleRelationship:3}}, // canceled
  ]);
  assert.deepEqual(trains.map(t=>[t.route,t.seconds]),[['4',60],['5',400],['6',900]]);
  assert.deepEqual(T.describe(trains).rows.map(r=>r.value),['1','6','15']);
  assert.equal(next([{route:'6X',assigned:true,stops:stops(60)}])[0].route,'6');
  assert.equal(next([{route:'4',assigned:true,stops:[['631S',45]]}],{routes:['4'],from:'631',dir:'S'}).length,1,'a commute with only a direction');
});

test('a train is "not confirmed yet" only when the feed says no train is assigned',()=>{
  const flags=next([{route:'4',assigned:true,stops:stops(60)},{route:'5',assigned:false,stops:stops(120)},{route:'6',stops:stops(180)}]).map(t=>t.unconfirmed);
  assert.deepEqual(flags,[false,true,false]);
  assert.equal(T.describe(next([{route:'5',assigned:false,stops:stops(120)}])).rows[0].unconfirmed,true);
  assert.equal(T.describe(next([{route:'4',assigned:true,stops:stops(60)}])).rows[0].unconfirmed,false);
});

test('two trains that share a trip ID keep their own answers',()=>{
  const trains=next([{id:'same',route:'4',assigned:false,stops:stops(60)},{id:'same',route:'4',assigned:true,stops:stops(200)}]);
  assert.deepEqual(trains.map(t=>t.unconfirmed),[true,false]);
});

test('the label stops at 10 minutes',()=>{
  for(const [seconds,shown] of [[0,true],[599,true],[600,false],[1100,false]])
    assert.equal(next([{route:'4',assigned:false,stops:stops(seconds)}])[0].unconfirmed,shown,seconds+' seconds');
});

test('a damaged feed gives no answer instead of a guess',()=>{
  assert.deepEqual(T.readAssigned(Uint8Array.from([0x12,0x7f,1,2])),[]);
  assert.deepEqual(T.readAssigned(Uint8Array.from([0x80])),[]);
  assert.deepEqual(T.readAssigned(new Uint8Array()),[]);
  const trips=T.feedTrips({header:{timestamp:NOW/1000},entity:[{tripUpdate:{trip:{routeId:'4'},stopTimeUpdate:[{stopId:'631S',arrival:{time:NOW/1000+60}},{stopId:'635S',arrival:{time:NOW/1000+300}}]}}]},Uint8Array.from([0x12,0x7f]),NOW);
  assert.equal(T.nextTrains(leg,'S',trips,NOW)[0].unconfirmed,false);
});

test('an old feed is not used',()=>{
  assert.equal(feed([{route:'4',assigned:true,stops:stops(60)}],151),null);
  assert.equal(feed([{route:'4',assigned:true,stops:stops(60)}],149).length,1);
});

test('first stations show when the train leaves, with no accuracy',()=>{
  const trains=next([{route:'4',assigned:true,stops:[['631S',200,'departs'],['635S',500]]},{route:'4',assigned:true,stops:[['631S',10,'departs'],['635S',500]]}]);
  const tags=T.indexTags([row('ALL','4','631S','2-5',70),row('ALL','4','631S','0-2',80)]);
  assert.deepEqual(T.describe(trains,tags,NOW).rows.map(r=>[r.label,r.value,r.unit,r.percent]),[['Leaving','Now','',''],['2nd train','3','min','']]);
  assert.equal(T.describe(trains.slice(1),tags,NOW).rows[0].label,'Leaves in');
});

test('the words and the percentage change as the train gets closer',()=>{
  const trips=feed([{route:'4',assigned:true,stops:stops(400)},{route:'4',assigned:true,stops:stops(1000)}]);
  const tags=T.indexTags([['0-2',93],['2-5',80],['5-10',62],['10-15',51],['15-20',41]].map(([range,value])=>row('ALL','4','631S',range,value)));
  const at=later=>T.describe(T.nextTrains(leg,'S',trips,NOW+later*1000),tags,NOW+later*1000).rows.map(r=>[r.label,r.value+r.unit,r.percent].join(' '));
  assert.deepEqual(at(0),['Next train 6min 62%','2nd train 16min 41%']);
  assert.deepEqual(at(101),['Next train 4min 80%','2nd train 14min 51%']);
  assert.deepEqual(at(341),['Arriving Now 93%','2nd train 10min 51%']);
  assert.deepEqual(at(431),['Next train 9min 62%'],'the first train has left, so the second is now next');
});

test('minutes away use the same ranges as the study',()=>{
  const cases=[[0,'0-2'],[119,'0-2'],[120,'2-5'],[299,'2-5'],[300,'5-10'],[599,'5-10'],[600,'10-15'],[899,'10-15'],[900,'15-20'],[1199,'15-20'],[1200,'']];
  for(const [seconds,range] of cases)assert.equal(T.rangeOf(seconds),range,seconds+' seconds');
});

test('accuracy matches line, station, direction and minutes away, and always has dates',()=>{
  const tags=T.indexTags([row('ALL','4','631S','5-10',72.4),row('WEEK','4','631S','5-10',68,'2026-12-20','2026-12-26'),row('YESTERDAY','4','','5-10',75,'2026-12-26','2026-12-26')]);
  const say=(route,seconds,at=NOW)=>T.describe(next([{route,assigned:true,stops:stops(seconds)}]),tags,at);
  const known=say('4',400);
  assert.deepEqual([known.rows[0].percent,known.dates],['72%','Dec 2–26']);
  assert.deepEqual(known.why,{percent:'72%',text:'when the MTA said the 4 train was 5–10 min away from here, it came within 2 minutes of that time 72 times out of 100.'});
  assert.deepEqual(known.lately,{route:'4',away:'5–10 min',station:{percent:'68%',dates:'Dec 20–26'},line:{percent:'75%',dates:'Dec 26'}});
  for(const other of [say('5',400),say('4',200),say('4',1300)])assert.deepEqual([other.rows[0].percent,other.why,other.dates,other.lately],['',null,'',null]);
  assert.equal(T.describe(T.nextTrains({routes:['4'],from:'631',dir:'N'},'N',feed([{route:'4',assigned:true,stops:[['631N',400]]}]),NOW),tags,NOW).rows[0].percent,'','the other platform');
  assert.equal(say('4',400,NOW+8*86400000).lately,null,'"lately" disappears when it is a week old');
  const years=T.indexTags([row('ALL','4','631S','5-10',72,'2026-12-02','2027-01-04')]);
  assert.match(T.describe(next([{route:'4',assigned:true,stops:stops(400)}]),years,NOW).dates,/^Dec 2–Jan 4$/);
  const mixed=T.indexTags([row('ALL','4','631S','5-10',72),row('ALL','5','631S','5-10',60,'2026-12-15','2026-12-27')]);
  assert.equal(T.describe(next([{route:'4',assigned:true,stops:stops(400)},{route:'5',assigned:true,stops:stops(500)}]),mixed,NOW).dates,'Dec 2–26 and Dec 15–27');
});

test('too little data shows nothing',()=>{
  const missing=[null,undefined,'','not enough data',-1,101].map(value=>row('ALL','4','631S','5-10',value));
  assert.equal(T.indexTags(missing).size,0);
  assert.equal(T.indexTags([row('ALL','4','631S','5-10',70,null,null)]).size,0,'no dates');
  for(const nothing of [null,undefined,{},'x',[null]])assert.equal(T.indexTags(nothing).size,0);
  assert.equal(T.indexTags([row('ALL','4','631S','5-10',0)]).size,1,'a real 0% is still a number');
});

test('lettered lines and first stations wait until 3 minutes before warning',()=>{
  const flag=(route,seconds,...first)=>T.nextTrains({routes:[route==='H'?'S':route],from:'A27',to:'A32'},'S',feed([{route,assigned:false,stops:[['A27S',seconds,...first],['A32S',900]]}]),NOW)[0].unconfirmed;
  for(const [route,seconds,shown,...first] of [['A',179,true],['A',180,false],['H',179,true],['H',180,false],['4',180,true],['4',599,true],['4',600,false],['4',179,true,'departs'],['4',180,false,'departs']])
    assert.equal(flag(route,seconds,...first),shown,[route,seconds,...first].join(' '));
});

test('unconfirmed trains show the label, not a percentage',()=>{
  const tags=T.indexTags([row('ALL','4','631S','5-10',72)]);
  const {rows,why}=T.describe(next([{route:'4',assigned:false,stops:stops(400)}]),tags,NOW);
  assert.deepEqual([rows[0].unconfirmed,rows[0].percent,why],[true,'',null]);
});

test('lettered lines work the same way',async()=>{
  const ride={routes:['A'],from:'A27',to:'A32'},line=assigned=>feed([{route:'A',assigned,stops:[['A27S',400],['A32S',700]]}]);
  const say=rows=>T.describe(T.nextTrains(ride,'S',line(true),NOW),T.indexTags(rows),NOW);
  assert.deepEqual(say([row('ALL','1','631S','5-10',72),row('ALL','C','A27S','5-10',72)]),{rows:[{route:'A',unconfirmed:false,label:'Next train',value:'6',unit:'min',percent:''}],why:null,dates:'',lately:null},'no numbers for this line yet');
  assert.equal(say([row('ALL','A','A27S','5-10',64)]).rows[0].percent,'64%');
  assert.equal(T.nextTrains(ride,'S',line(false),NOW)[0].unconfirmed,false,'normal this far away on a lettered line');
  const shuttle=feed([{route:'H',assigned:true,stops:[['H19S',120],['H12S',400]]},{route:'FX',assigned:true,stops:[['F20S',90]]}]);
  assert.deepEqual(T.nextTrains({routes:['S'],from:'H04',to:'H12'},'S',shuttle,NOW).map(t=>[t.route,t.stop]),[['S','H04S']]);
  assert.equal(T.nextTrains({routes:['F'],from:'F20',dir:'S'},'S',shuttle,NOW).length,1);
  let asked;
  await T.createTagStore({call:async args=>{asked=args.p_stops;return [];}}).load(['A27S','bad','']);
  assert.deepEqual(asked,['A27S']);
});

test('a missing table means no tags, and it asks again after five minutes',async()=>{
  let calls=0,clock=0,broken=true;
  const store=T.createTagStore({now:()=>clock,call:async args=>{calls++;assert.deepEqual(args,{p_stops:['631S','723S']});if(broken)throw Object.assign(new Error('Request failed'),{status:404});return [row('ALL','4','631S','5-10',72)];}});
  const load=()=>store.load(['723S','631S','631S']);
  assert.equal((await load()).size,0);
  clock=299000;await load();assert.equal(calls,1,'not on every 20-second refresh');
  broken=false;clock=301000;assert.equal((await load()).size,1);
  clock=3800000;await load();assert.equal(calls,2,'good answers are kept for an hour');
  clock=3902000;await load();assert.equal(calls,3);
});

test('trains are described without waiting for a slow table',()=>{
  const waiting=T.createTagStore({call:()=>new Promise(()=>{})}).load(['631S']);
  assert.ok(waiting instanceof Promise);
  assert.equal(T.describe(next([{route:'4',assigned:true,stops:stops(400)}]),undefined,NOW).rows[0].value,'6');
});
