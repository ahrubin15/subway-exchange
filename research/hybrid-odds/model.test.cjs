const test = require('node:test');
const assert = require('node:assert/strict');
const { priceMarket } = require('./model.js');

const fill = (playerId, side, contracts) => ({ playerId, side, grossWinMinor: Math.round(contracts * 100) });

test('empty and balanced flow leave the latest baseline intact', () => {
  assert.equal(priceMarket(600000, []).fairYesPpm, 600000);
  const balanced = [fill('A', 'YES', 100), fill('B', 'NO', 100)];
  assert.equal(priceMarket(730000, balanced).fairYesPpm, 730000);
  assert.equal(priceMarket(410000, balanced).fairYesPpm, 410000);
});

test('more YES contracts lift the fair estimate and NO moves it by the same amount in the other direction', () => {
  assert.equal(priceMarket(600000, [fill('A', 'YES', 100)]).fairYesPpm, 620000);
  assert.equal(priceMarket(600000, [fill('A', 'NO', 100)]).fairYesPpm, 580000);
  const small = priceMarket(600000, [fill('A', 'YES', 10)]);
  assert.ok(small.shiftPpm > 0 && small.shiftPpm < 20000);
});

test('changing the forecast recalculates from the fresh baseline without stacking the previous move', () => {
  const fills = [fill('A', 'YES', 100)];
  assert.equal(priceMarket(600000, fills).fairYesPpm, 620000);
  assert.equal(priceMarket(480000, fills).fairYesPpm, 500000);
  assert.equal(priceMarket(480000, fills).fairYesPpm, 500000);
});

test('the cap applies across a rider’s fills and preserves their split across outcomes', () => {
  const split = priceMarket(600000, [fill('A', 'YES', 80), fill('A', 'YES', 80), fill('A', 'NO', 40)]);
  assert.deepEqual(split, priceMarket(600000, [fill('A', 'YES', 160), fill('A', 'NO', 40)]));
  assert.equal(split.yesVolumeMinor, 8000);
  assert.equal(split.noVolumeMinor, 2000);
  assert.equal(split.fairYesPpm, 612000);
  const rounded = priceMarket(600000, [fill('A', 'YES', 75), fill('A', 'NO', 50)]);
  assert.equal(rounded.yesVolumeMinor + rounded.noVolumeMinor, 10000);
});

test('many riders still cannot add more than eight points or move a quote outside its domain', () => {
  const fills = Array.from({ length: 250 }, (_, i) => fill(i + 1, 'YES', 150));
  assert.ok(priceMarket(600000, fills).fairYesPpm <= 680000);
  assert.equal(priceMarket(999100, fills).fairYesPpm, 999999);
  assert.equal(priceMarket(3, [fill('A', 'NO', 80)]).fairYesPpm, 1);
});

test('invalid probabilities and nonpositive contract sizes are rejected', () => {
  assert.throws(() => priceMarket(0, []), RangeError);
  assert.throws(() => priceMarket(1000000, []), RangeError);
  assert.throws(() => priceMarket(600000, [fill('A', 'NO', -1)]), RangeError);
});
