/* Browser-only trial state for the redesign preview. Amounts are in Tokens. */
(function(root, factory) {
  const trial = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = trial;
  else root.SubwayTrial = trial;
})(typeof window === 'undefined' ? globalThis : window, function() {
  'use strict';

  const TRIAL_TOKENS = 250;
  const TRIAL_LIMIT = 2;
  const WELCOME_TOKENS = 1000;
  const STORAGE_KEY = 'subway-exchange-redesign-trial-v1';
  const round = value => Math.round(value * 100) / 100;

  function create() {
    return { version: 1, guestBalance: TRIAL_TOKENS, accountBalance: 0, account: null, tickets: [], crew: '' };
  }

  function guestUsed(state) {
    return state.tickets.filter(ticket => ticket.mode === 'guest').length;
  }

  function balance(state) {
    return state.account ? state.accountBalance : state.guestBalance;
  }

  function remaining(state) {
    return Math.max(0, TRIAL_LIMIT - guestUsed(state));
  }

  function validate(state, market, side, stake, now) {
    if (!state.account && remaining(state) === 0) return 'Create an account to keep making predictions.';
    if (!market || market.closesAt <= now) return 'This market has closed. Choose another.';
    if (!['YES', 'NO'].includes(side)) return 'Choose YES or NO.';
    if (!Number.isInteger(stake) || stake < 10 || stake > (state.account ? 250 : 100)) {
      return `Enter a whole stake between 10 and ${state.account ? 250 : 100} Tokens.`;
    }
    if (stake > balance(state)) return 'You do not have enough available Tokens.';
    const price = market.prices[side];
    if (!Number.isFinite(price) || price <= 0 || price >= 100) return 'The quote is unavailable.';
    return '';
  }

  function place(state, market, side, stake, now = Date.now()) {
    const error = validate(state, market, side, stake, now);
    if (error) return { ok: false, error };
    const mode = state.account ? 'account' : 'guest';
    const ticket = {
      id: `${now}-${state.tickets.length}`, marketId: market.id,
      route: market.route, question: market.question, side, stake,
      price: market.prices[side], mode, placedAt: now,
      resolvesAt: now + 12000, result: market.previewResult, status: 'pending', payout: 0
    };
    state.tickets.push(ticket);
    const key = mode === 'account' ? 'accountBalance' : 'guestBalance';
    state[key] = round(state[key] - stake);
    return { ok: true, ticket };
  }

  function settle(state, now = Date.now()) {
    const completed = [];
    for (const ticket of state.tickets) {
      if (ticket.status !== 'pending' || now < ticket.resolvesAt) continue;
      if (ticket.result === 'VOID') {
        ticket.status = 'void';
        ticket.payout = ticket.stake;
      } else if (ticket.result === ticket.side) {
        ticket.status = 'won';
        ticket.payout = round(ticket.stake * 100 / ticket.price);
      } else {
        ticket.status = 'lost';
      }
      const key = ticket.mode === 'account' ? 'accountBalance' : 'guestBalance';
      state[key] = round(state[key] + ticket.payout);
      completed.push(ticket);
    }
    return completed;
  }

  function register(state, name) {
    if (state.account) return false;
    state.account = { name: String(name || 'Rider').trim().slice(0, 32) || 'Rider' };
    state.accountBalance = WELCOME_TOKENS;
    return true;
  }

  function load(storage) {
    try {
      const value = JSON.parse(storage.getItem(STORAGE_KEY));
      if (value?.version === 1 && Array.isArray(value.tickets) && Number.isFinite(value.guestBalance) &&
          Number.isFinite(value.accountBalance)) return value;
    } catch {}
    return create();
  }

  function save(storage, state) {
    try { storage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
  }

  return { TRIAL_TOKENS, TRIAL_LIMIT, WELCOME_TOKENS, STORAGE_KEY, create, load, save, balance, remaining, validate, place, settle, register };
});
