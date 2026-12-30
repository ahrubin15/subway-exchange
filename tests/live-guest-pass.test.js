const { test } = require('node:test');
const assert = require('node:assert/strict');
const pass = require('../live-guest-pass');
const now = Date.parse('2026-12-19T15:00:00Z');
const market = (id = 'a') => ({ market_id:id, route:'4', question:'Will the train arrive on time?', lock_at:new Date(now+60000).toISOString(), outcome_deadline:new Date(now+120000).toISOString(), current:true,
  quotes:{YES:{quote_id:'yes-'+id,ask_ppm:620000,quote_expires_at:new Date(now+20000).toISOString()},NO:{quote_id:'no-'+id,ask_ppm:420000,quote_expires_at:new Date(now+20000).toISOString()}} });

test('two free live picks use actual quote IDs and a separate practice balance', () => {
  const p=pass.create();
  assert.equal(pass.place(p,market(),'YES',25,now).ok,true);
  assert.equal(pass.place(p,market('b'),'NO',50,now).ok,true);
  assert.equal(pass.remaining(p),0);assert.equal(p.balance,17500);
  assert.equal(p.tickets[0].quoteId,'yes-a');assert.equal(p.tickets[1].askPpm,420000);
  assert.equal(pass.place(p,market('c'),'YES',25,now).ok,false);
});
test('rejects expired, unavailable or excessive stakes without consuming a pick', () => {
  const p=pass.create(),row=market();
  assert.equal(pass.place(p,row,'YES',101,now).ok,false);
  assert.equal(pass.place(p,row,'YES',25,now+20001).ok,false);
  assert.equal(pass.place(p,{...row,current:false},'NO',25,now).ok,false);
  assert.equal(pass.remaining(p),2);assert.equal(p.balance,25000);
});
test('settles from official outcome data only, once, with correct return or refund', () => {
  const p=pass.create();pass.place(p,market(),'YES',25,now);pass.place(p,market('b'),'NO',50,now);
  assert.equal(pass.settle(p,[]).length,0);
  const values=[{market_id:'a',decision:'YES',decided_at:new Date(now+130000).toISOString()},{market_id:'b',decision:'VOID',decided_at:new Date(now+140000).toISOString()}];
  assert.equal(pass.settle(p,values).length,2);assert.equal(p.balance,17500+4032+5000);
  assert.equal(pass.settle(p,values).length,0);assert.equal(pass.remaining(p),0);
});
test('settles even when the device clock runs ahead of the server', () => {
  const p=pass.create(),fast=now+10*60000;pass.place(p,market(),'YES',25,now);
  p.tickets[0].placedAt=fast;
  const values=[{market_id:'a',decision:'YES',decided_at:new Date(now+130000).toISOString()}];
  assert.equal(pass.settle(p,values).length,1);assert.equal(p.tickets[0].status,'won');
});
test('ignores an outcome dated before the market locked', () => {
  const p=pass.create();pass.place(p,market(),'YES',25,now);
  assert.equal(pass.settle(p,[{market_id:'a',decision:'YES',decided_at:new Date(now+30000).toISOString()}]).length,0);
  assert.equal(p.tickets[0].status,'pending');
});
