const { test } = require('node:test');
const assert = require('node:assert/strict');
const { serviceFor, scoreLine, readScores, pickScore, summarizeMonths, alertsForService } = require('../market-context.js');

test('joins peak and off-peak history by reported riders within each month and line', () => {
  const record = (month, period, riders, wait, ride, within) => ({ month, period, line:'6', num_passengers:riders, additional_platform_time:wait, additional_train_time:ride, customer_journey_time:within });
  const january = record('2027-01-01T00:00:00','peak',300,3,1,.8);
  const december = record('2026-12-01T00:00:00','peak',100,1,0,.9);
  const rows = [december,january,record(january.month,'offpeak',100,1,0,1),january,{ ...january, line:'5' },{ ...january, month:'2027-02-01', customer_journey_time:null }];
  const [latest,previous] = summarizeMonths(rows,'6');
  assert.equal(latest.month,'2027-01-01');
  assert.equal(latest.extraWait,2.5);
  assert.equal(latest.extraRide,.75);
  assert.equal(latest.withinFive,.85);
  assert.equal(previous.month,'2026-12-01');
  assert.deepEqual(previous.periods,['peak']);
});

test('looks up grouped historical lines and matches service-specific alerts', () => {
  assert.deepEqual(serviceFor({route:'Z'}),{ line:'JZ',alerts:['Z','JZ'] });
  assert.deepEqual(serviceFor({route:'S',stop:'901N'}),{ line:'S 42nd',alerts:['S','GS'] });
  assert.deepEqual(serviceFor({route:'S',stop:'H04S'}),{ line:'S Rock',alerts:['S','H'] });
  assert.deepEqual(serviceFor({route:'S'}),{ line:'',alerts:['S'] });
});

test('reads our monthly line scores and matches them to the month shown', () => {
  const december = { pct_within_2_min:85.4,first_day:'2026-12-02',last_day:'2026-12-26' }, january = { pct_within_2_min:88,first_day:'2027-01-01',last_day:'2027-01-17' };
  const scores = readScores([december,january,{ ...january,pct_within_2_min:'88' },{ ...january,pct_within_2_min:101 },{ ...january,first_day:null },null]);
  assert.deepEqual(scores.map(score => [score.month,score.percent,score.last]),[['2027-01-01',88,'2027-01-17'],['2026-12-01',85,'2026-12-26']]);
  assert.equal(pickScore(scores,'2026-12-01').percent,85);
  assert.equal(pickScore(scores,'2026-11-01').month,'2027-01-01');
  assert.equal(pickScore([],'2026-12-01'),null);
  for (const answer of [undefined,null,{},'no']) assert.deepEqual(readScores(answer),[]);
});

test('scores express trains with their line, and leaves the shuttles out', () => {
  assert.deepEqual(['4','6X','7x','FX','J','S','SI','GS','H',undefined].map(route => scoreLine({ route })),['4','6','7','F','J','','','','','']);
});

test('shows current route alerts, prioritizes recent updates, and rejects a stale feed', () => {
  const timestamp = 1797713298, now = timestamp*1000;
  const entity = (route,title,start,end,posted) => ({alert:{
    active_period:[{start,end}],informed_entity:[{route_id:route}],
    header_text:{translation:[{language:'en-html',text:`<p>${title}</p>`},{language:'en',text:title}]},
    'transit_realtime.mercury_alert':{updated_at:posted,alert_type:'Delays'},
  }});
  const feed = { header:{timestamp},entity:[
    entity('6','Ongoing',timestamp-90,timestamp+15,timestamp-5),
    entity('6','Newest',timestamp-80,undefined,timestamp),
    entity('6','Ongoing',timestamp-120,undefined,timestamp-70),
    entity('6','Planned later',timestamp+20,undefined,timestamp),
    entity('6','Ended',timestamp-90,timestamp,timestamp),
    entity('7','Other line',timestamp-90,undefined,timestamp),
  ] };
  assert.deepEqual(alertsForService(feed,['6'],now).map(item=>item.title),['Newest','Ongoing']);
  assert.throws(()=>alertsForService(feed,['6'],now+300001),/Stale/);
});
