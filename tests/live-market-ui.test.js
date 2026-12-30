const { test } = require('node:test');
const assert = require('node:assert/strict');
const { quoteAction, closingMarket, featuredRoutes, wrap, lockLabel } = require('../live-market-ui');

const now = Date.parse('2026-12-19T15:00:00Z');
function market(id, lockSeconds, yes = 620000, no = 420000, quoteVersion = 1) {
  const expiry = new Date(now + 120000).toISOString();
  return { market_id: id, lock_at: new Date(now + lockSeconds * 1000).toISOString(), quotes: {
    YES: { quote_id: `${id}-yes-${quoteVersion}`, ask_ppm: yes, quote_expires_at: expiry },
    NO: { quote_id: `${id}-no-${quoteVersion}`, ask_ppm: no, quote_expires_at: expiry }
  }};
}

test('a punched ticket waits out the gap, takes the same price or better, and asks about a worse one', () => {
  const quote = (ask, expiresIn) => ({ ask_ppm: ask, quote_expires_at: new Date(now + expiresIn).toISOString() });
  assert.equal(quoteAction(620000, quote(620000, -1), now), 'wait');
  assert.equal(quoteAction(620000, quote(500000, 0), now), 'wait');
  assert.equal(quoteAction(620000, null, now), 'wait');
  assert.equal(quoteAction(620000, { ask_ppm: 600000, quote_expires_at: 'bad' }, now), 'wait');
  assert.equal(quoteAction(620000, quote(620000, 20000), now), 'buy');
  assert.equal(quoteAction(620000, quote(590000, 20000), now), 'buy');
  assert.equal(quoteAction(620000, quote(620001, 20000), now), 'ask');
});

test('featured market is the next tradable one to close, excluding locked and unavailable markets', () => {
  const rows = [market('late',180),market('locked',-1),market('paused',10),market('next',20)];
  assert.equal(closingMarket(rows,now,row=>row.market_id!=='paused').market_id,'next');
  assert.equal(closingMarket(rows,now,()=>false),null);
  assert.equal(lockLabel(rows[3],now),'0:20');
  assert.equal(lockLabel(rows[1],now),'Closed');
});

test('carousel picks one current market per route and wraps in both directions', () => {
  const rows = [{...market('two-stale',10),route:'2'},{...market('two-fresh',20),route:'2'},{...market('one',30),route:'1'},{...market('seven',25),route:'7'},{...market('closed',-1),route:'4'}];
  assert.deepEqual(featuredRoutes(rows,now,row=>row.market_id!=='two-stale').map(row=>row.market_id),['one','two-fresh','seven']);
  assert.equal(wrap(-1,3),2); assert.equal(wrap(3,3),0);
});

test('a featured market stays on show until it is about to close, then the next one takes over', () => {
  const rows = seconds => [{...market('first',seconds),route:'2'},{...market('second',seconds+60),route:'2'}];
  const ids = (list, can, shown) => featuredRoutes(list,now,can,new Map(shown)).map(row=>row.market_id);
  const all = () => true;
  assert.deepEqual(ids(rows(40),all),['first']);
  assert.deepEqual(ids(rows(40),all,[['2','second']]),['second']);
  assert.deepEqual(ids(rows(15),all,[['2','first']]),['second']);
  assert.deepEqual(ids(rows(40),row=>row.market_id!=='second',[['2','second']]),['first']);
  assert.deepEqual(ids([{...market('last',5),route:'2'}],all),['last']);
});
