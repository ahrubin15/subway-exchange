const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHistory, closingMarket, featuredRoutes, wrap, lockLabel } = require('../live-market-ui');

const now = Date.parse('2026-12-19T15:00:00Z');
function market(id, lockSeconds, yes = 620000, no = 420000, quoteVersion = 1) {
  const expiry = new Date(now + 120000).toISOString();
  return { market_id: id, lock_at: new Date(now + lockSeconds * 1000).toISOString(), quotes: {
    YES: { quote_id: `${id}-yes-${quoteVersion}`, ask_ppm: yes, quote_expires_at: expiry },
    NO: { quote_id: `${id}-no-${quoteVersion}`, ask_ppm: no, quote_expires_at: expiry }
  }};
}

test('history stores the observed YES and NO quotes independently and deduplicates repeated polls', () => {
  const history = createHistory();
  const row = market('a', 240);
  history.record([row], now); history.record([row], now + 5000);
  history.record([market('a', 240, 590000, 450000, 2)], now + 10000);
  assert.deepEqual(history.get('a').map(({ YES, NO }) => [YES, NO]), [[62,42],[59,45]]);
  assert.equal(history.get('a')[1].time, now + 10000);
  assert.deepEqual(history.get('unknown'), []);
});

test('history ignores expired quotes and bounds retained samples', () => {
  const history = createHistory(2);
  for (let v=1; v<=3; v++) history.record([market('a',240,620000,420000,v)], now + v*1000);
  history.record([market('a',240,610000,430000,4)], now + 120001);
  assert.equal(history.get('a').length, 2);
  assert.equal(history.get('a').at(-1).key, 'a-yes-3/a-no-3');
  history.record([], now + 240000 + 1800001);
  assert.deepEqual(history.get('a'), []);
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
