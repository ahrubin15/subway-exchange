const test = require('node:test');
const assert = require('node:assert/strict');
const trial = require('../redesign-trial.js');

const market = {
  id: 'test-market', route: '6', question: 'Will the train arrive on time?',
  closesAt: 100000, prices: { YES: 50, NO: 54 }, previewResult: 'YES'
};

test('guest pass permits exactly two valid predictions and survives reload', () => {
  const state = trial.create();
  const storage = new Map();
  const browserStorage = { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) };
  assert.equal(trial.balance(state), 250);
  assert.equal(trial.remaining(state), 2);
  assert.equal(trial.place(state, market, 'YES', 100, 1000).ok, true);
  assert.equal(trial.place(state, market, 'NO', 100, 2000).ok, true);
  trial.save(browserStorage, state);
  const reloaded = trial.load(browserStorage);
  assert.equal(trial.remaining(reloaded), 0);
  assert.equal(trial.place(reloaded, market, 'YES', 10, 3000).ok, false);
  assert.equal(trial.balance(reloaded), 50);
});

test('invalid predictions never consume a guest pick or Tokens', () => {
  const state = trial.create();
  assert.equal(trial.place(state, market, 'YES', 250, 1000).ok, false);
  assert.equal(trial.place(state, market, 'YES', 25, 100000).ok, false);
  assert.equal(trial.place(state, market, 'MAYBE', 25, 1000).ok, false);
  assert.equal(trial.remaining(state), 2);
  assert.equal(trial.balance(state), 250);
});

test('practice results settle once with exact payout or refund', () => {
  const state = trial.create();
  trial.place(state, market, 'YES', 25, 1000);
  trial.place(state, { ...market, previewResult: 'VOID' }, 'NO', 50, 2000);
  assert.equal(trial.settle(state, 12999).length, 0);
  assert.equal(trial.settle(state, 14000).length, 2);
  assert.equal(state.tickets[0].payout, 50);
  assert.equal(state.tickets[1].payout, 50);
  assert.equal(trial.balance(state), 275);
  assert.equal(trial.settle(state, 15000).length, 0);
  assert.equal(trial.balance(state), 275);
});

test('account unlock grants 1000 once and keeps guest credits separate', () => {
  const state = trial.create();
  trial.place(state, market, 'YES', 100, 1000);
  trial.place(state, market, 'YES', 100, 2000);
  assert.equal(trial.register(state, 'Rider'), true);
  assert.equal(trial.register(state, 'Another name'), false);
  assert.equal(trial.balance(state), 1000);
  trial.settle(state, 15000);
  assert.equal(trial.balance(state), 1000);
  assert.equal(trial.place(state, market, 'YES', 250, 16000).ok, true);
  assert.equal(trial.balance(state), 750);
});
