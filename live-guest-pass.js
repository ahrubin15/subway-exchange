/* A local practice wallet using actual live quote IDs and official outcomes.
   Practice tickets are never written to the account ledger or leaderboards. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SubwayLiveGuest = api;
})(typeof window === 'undefined' ? globalThis : window, function () {
  'use strict';
  const START_MINOR = 25000, LIMIT = 2, MAX_STAKE = 100;
  const KEY = 'sx_live_guest_pass_v1';
  const create = () => ({ version: 1, balance: START_MINOR, tickets: [] });
  const remaining = state => Math.max(0, LIMIT - state.tickets.length);
  function load(storage) {
    try {
      const saved = JSON.parse(storage.getItem(KEY));
      if (saved?.version === 1 && Number.isSafeInteger(saved.balance) && saved.balance >= 0 && Array.isArray(saved.tickets) && saved.tickets.length <= LIMIT) return saved;
    } catch {}
    return create();
  }
  function save(storage, state) { storage.setItem(KEY, JSON.stringify(state)); }
  function validate(state, market, side, stake, now) {
    if (!remaining(state)) return 'Your two free predictions are used.';
    if (!['YES','NO'].includes(side)) return 'Choose YES or NO.';
    const q = market?.quotes?.[side];
    if (!market || !q || market.current === false || !Number.isFinite(Date.parse(market.lock_at)) || Date.parse(market.lock_at) <= now || !Number.isFinite(Date.parse(q.quote_expires_at)) || Date.parse(q.quote_expires_at) <= now) return 'This quote is unavailable. Check for fresh odds.';
    if (!Number.isInteger(q.ask_ppm) || q.ask_ppm < 1 || q.ask_ppm > 999999 || !q.quote_id) return 'This quote is unavailable.';
    if (!Number.isInteger(stake) || stake < 10 || stake > MAX_STAKE) return `Enter 10–${MAX_STAKE} whole practice Tokens.`;
    if (stake * 100 > state.balance) return 'Insufficient practice Tokens.';
    return '';
  }
  function place(state, market, side, stake, now = Date.now()) {
    const error = validate(state, market, side, stake, now);
    if (error) return { ok: false, error };
    const quote = market.quotes[side], stakeMinor = stake * 100;
    const ticket = { marketId: market.market_id, quoteId: quote.quote_id, question: market.question, route: market.route, side,
      stakeMinor, askPpm: quote.ask_ppm, grossMinor: Math.floor(stakeMinor * 1000000 / quote.ask_ppm + .5), placedAt: now,
      lockAt: market.lock_at, deadline: market.outcome_deadline, status: 'pending', payoutMinor: 0 };
    state.balance -= stakeMinor; state.tickets.push(ticket);
    return { ok: true, ticket };
  }
  // Both times come from the server, so a device clock that runs fast or slow cannot hold a ticket back.
  function decidedBeforeLock(result, ticket) {
    const lock = Date.parse(ticket.lockAt);
    return Number.isFinite(lock) && Date.parse(result.decided_at) < lock;
  }
  function settle(state, outcomes) {
    const completed = [], byId = new Map((Array.isArray(outcomes) ? outcomes : []).map(item => [item.market_id, item]));
    for (const ticket of state.tickets) {
      const result = byId.get(ticket.marketId);
      if (ticket.status !== 'pending' || !result || !['YES','NO','VOID'].includes(result.decision) || !Number.isFinite(Date.parse(result.decided_at)) || decidedBeforeLock(result, ticket)) continue;
      ticket.status = result.decision === 'VOID' ? 'void' : result.decision === ticket.side ? 'won' : 'lost';
      ticket.payoutMinor = ticket.status === 'void' ? ticket.stakeMinor : ticket.status === 'won' ? ticket.grossMinor : 0;
      ticket.decidedAt = result.decided_at; state.balance += ticket.payoutMinor; completed.push(ticket);
    }
    return completed;
  }
  return { create, remaining, load, save, validate, place, settle, KEY, LIMIT, MAX_STAKE, START_MINOR };
});
