(function(root) {
  'use strict';
  const trial = root.SubwayTrial;
  if (!trial) return;

  const routes = {
    '1': { color: '#e44037', name: 'Broadway–7 Av Local' },
    '2': { color: '#e44037', name: '7 Av Express' },
    '3': { color: '#e44037', name: '7 Av Express' },
    '4': { color: '#16834d', name: 'Lexington Av Express' },
    '6': { color: '#16834d', name: 'Lexington Av Local' },
    '7': { color: '#a744aa', name: 'Flushing Local' }
  };
  const sampleMarkets = [
    ['6', 'Grand Central–42 St', 'Downtown', 'Next Train', 7, 62, 'YES'],
    ['2', 'Times Sq–42 St', 'Uptown', 'Next Train', 8, 47, 'NO'],
    ['4', 'Brooklyn Bridge–City Hall', 'Downtown', 'Upcoming Train', 12, 71, 'YES'],
    ['7', 'Court Sq', 'Manhattan-bound', 'Next Train', 9, 45, 'NO'],
    ['1', '34 St–Penn Station', 'Uptown', 'Upcoming Train', 14, 55, 'YES'],
    ['3', 'Wall St', 'Downtown', 'Next Train', 8, 36, 'VOID'],
    ['6', 'Union Sq–14 St', 'Uptown', 'Upcoming Train', 13, 54, 'NO'],
    ['2', 'Atlantic Av–Barclays Ctr', 'Brooklyn-bound', 'Upcoming Train', 15, 66, 'YES'],
    ['7', 'Queensboro Plaza', 'Queens-bound', 'Upcoming Train', 13, 51, 'NO']
  ];
  const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
  const number = value => Number(value).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const clock = value => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }).format(value);
  const icon = text => `<span class="rd-icon" aria-hidden="true">${text}</span>`;
  const badge = route => `<span class="rd-route" style="--route:${routes[route].color}">${escape(route)}</span>`;
  const token = value => `<span class="rd-token" aria-hidden="true">T</span> ${number(value)}`;
  const countdown = seconds => `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.max(0, seconds) % 60).padStart(2, '0')}`;

  function generateMarkets(now = Date.now()) {
    return sampleMarkets.map(([route, station, direction, type, minutes, yesPrice, previewResult], index) => {
      const deadline = now + minutes * 60000;
      const closesAt = deadline - 4 * 60000;
      const history = Array.from({ length: 12 }, (_, point) => {
        const movement = Math.sin((point + index) * 1.5) * 7 + Math.cos((point * 0.9 + index)) * 4;
        return Math.max(7, Math.min(96, Math.round(yesPrice + movement + (point - 12) * 0.4)));
      });
      history.push(yesPrice);
      return { id: `preview-${index}`, route, station, direction, type, minutes, deadline, closesAt,
        question: `Will the ${route} train reach ${station} by ${clock(deadline)}?`, prices: { YES: yesPrice, NO: 104 - yesPrice }, history, previewResult };
    });
  }

  function start() {
    document.body.classList.add('sx-preview');
    const host = document.createElement('div');
    host.id = 'rdApp';
    document.body.prepend(host);
    const state = trial.load(root.localStorage);
    let markets = generateMarkets();
    const ui = { page: 'markets', line: 'ALL', category: 'All markets', search: '', sort: 'closing', selected: markets[0].id, side: 'YES', stake: 25, mobileTicket: false, message: '', signup: false, signupReason: 'join', toast: '' };
    let toastTimeout;

    const save = () => trial.save(root.localStorage, state);
    const currentMarket = () => markets.find(market => market.id === ui.selected);
    const activeTickets = () => state.tickets.filter(ticket => ticket.status === 'pending').length;

    function showToast(message) {
      ui.toast = message;
      const toast = host.querySelector('#rdToast');
      if (toast) { toast.textContent = message; toast.hidden = false; }
      clearTimeout(toastTimeout);
      toastTimeout = setTimeout(() => {
        ui.toast = '';
        const next = host.querySelector('#rdToast');
        if (next) next.hidden = true;
      }, 4500);
    }

    function navButton(page, label, glyph) {
      return `<button class="rd-nav-button ${ui.page === page ? 'active' : ''}" data-page="${page}" ${ui.page === page ? 'aria-current="page"' : ''}>${icon(glyph)}<span>${label}</span>${page === 'portfolio' && activeTickets() ? `<small>${activeTickets()}</small>` : ''}</button>`;
    }

    function passCard() {
      if (state.account) return `<section class="rd-pass"><div class="rd-pass-top"><span>Rider account</span>${icon('◈')}</div><div class="rd-pass-number">${token(state.accountBalance)}</div><div class="rd-pass-bottom">Available preview Tokens</div></section>`;
      const used = trial.TRIAL_LIMIT - trial.remaining(state);
      return `<section class="rd-pass"><div class="rd-pass-top"><span>Guest pass</span><span class="rd-pass-label">FREE</span></div><div class="rd-pass-number">${token(state.guestBalance)}</div><div class="rd-pass-bottom">Practice Tokens</div><div class="rd-pass-divider"></div><div class="rd-pass-progress" aria-label="${used} of ${trial.TRIAL_LIMIT} predictions used">${Array.from({ length: trial.TRIAL_LIMIT }, (_, index) => `<span class="${index < used ? 'used' : ''}">${index < used ? '✓' : index + 1}</span>`).join('')}<span>${trial.remaining(state)} ${trial.remaining(state) === 1 ? 'pick' : 'picks'} left</span></div><button class="rd-pass-cta" data-action="signup">${trial.remaining(state) ? 'Create a free account' : `Unlock ${number(trial.WELCOME_TOKENS)} Tokens`}</button></section>`;
    }

    function mobilePass() {
      return `<div class="rd-mobile-pass"><div><strong>${state.account ? 'Rider balance' : 'Free guest pass'}</strong><span>${state.account ? 'Preview account' : `${trial.remaining(state)} of ${trial.TRIAL_LIMIT} practice predictions left`}</span></div><strong>${token(trial.balance(state))} T</strong></div>`;
    }

    function sidebar() {
      return `<aside class="rd-sidebar"><div class="rd-sidebar-label">Explore</div><nav aria-label="Main navigation">${navButton('markets', 'Markets', '◉')}${navButton('portfolio', 'My tickets', '▤')}${navButton('crews', 'Crews', '◎')}${navButton('ranks', 'Rankings', '▥')}</nav><div class="rd-sidebar-label rd-sidebar-spaced">Subway lines</div><div class="rd-side-lines"><button data-line="ALL" class="${ui.line === 'ALL' ? 'active' : ''}"><span class="rd-all-route">All</span><span>All lines</span></button>${Object.entries(routes).map(([route, details]) => `<button data-line="${route}" class="${ui.line === route ? 'active' : ''}">${badge(route)}<span>${escape(details.name)}</span></button>`).join('')}</div>${passCard()}<div class="rd-sidebar-foot">Independent game · Virtual Tokens</div></aside>`;
    }

    function marketCard(market) {
      const timeLeft = Math.ceil((market.closesAt - Date.now()) / 1000);
      const active = market.id === ui.selected;
      return `<article class="rd-market-card ${active ? 'selected' : ''}"><div class="rd-card-meta">${badge(market.route)} <span>${escape(market.direction)}</span><span class="rd-market-kind">${market.type}</span></div><button class="rd-card-title" data-market="${market.id}">${escape(market.question)}</button><div class="rd-card-data"><div class="rd-probability"><strong>${market.prices.YES}%</strong><span>YES price</span></div><canvas class="rd-spark" width="115" height="36" data-chart="${market.id}" aria-label="Simulated price trend"></canvas></div><div class="rd-card-prices"><button class="rd-side-button yes" data-market="${market.id}" data-pick="YES" ${timeLeft <= 0 ? 'disabled' : ''}><span>Yes</span><strong>${market.prices.YES}%</strong></button><button class="rd-side-button no" data-market="${market.id}" data-pick="NO" ${timeLeft <= 0 ? 'disabled' : ''}><span>No</span><strong>${market.prices.NO}%</strong></button></div><div class="rd-card-footer"><span class="rd-clock" data-countdown="${market.id}">${timeLeft > 0 ? `Locks in ${countdown(timeLeft)}` : 'Closed'}</span><span>${escape(market.station)}</span></div></article>`;
    }

    function marketBoard() {
      let shown = markets.filter(market => (ui.line === 'ALL' || ui.line === market.route) &&
        (ui.category === 'All markets' || ui.category === market.type) &&
        `${market.question} ${market.direction} ${market.station}`.toLowerCase().includes(ui.search.toLowerCase()));
      if (ui.sort === 'closing') shown.sort((a, b) => a.closesAt - b.closesAt);
      else if (ui.sort === 'probability') shown.sort((a, b) => b.prices.YES - a.prices.YES);
      else shown.sort((a, b) => a.station.localeCompare(b.station));
      return `<div class="rd-board-heading"><div><div class="rd-eyebrow"><span class="rd-dot"></span> NYC SUBWAY · PRACTICE BOARD</div><h1>Markets</h1><p>Predict when your train will arrive.</p></div><button class="rd-button rd-secondary rd-refresh" data-action="refresh">↻ Refresh</button></div>${mobilePass()}<div class="rd-route-strip" aria-label="Filter by subway line"><button data-line="ALL" class="${ui.line === 'ALL' ? 'active' : ''}"><span class="rd-all-route">All</span> All lines</button>${Object.keys(routes).map(route => `<button data-line="${route}" class="${ui.line === route ? 'active' : ''}" aria-label="Line ${route}">${badge(route)}</button>`).join('')}</div><section class="rd-board-tools"><div class="rd-category-tabs" aria-label="Market types">${['All markets','Next Train','Upcoming Train'].map(category => `<button data-category="${category}" class="${ui.category === category ? 'active' : ''}">${category}</button>`).join('')}</div><label class="rd-search"><span aria-hidden="true">⌕</span><input id="rdSearch" type="search" placeholder="Find a station or train" value="${escape(ui.search)}" aria-label="Search markets"></label><div class="rd-list-caption"><span><strong>${shown.length}</strong> ${shown.length === 1 ? 'market' : 'markets'}</span><label>Sort by <select id="rdSort" aria-label="Sort markets"><option value="closing" ${ui.sort === 'closing' ? 'selected' : ''}>Closing soon</option><option value="probability" ${ui.sort === 'probability' ? 'selected' : ''}>Highest YES price</option><option value="station" ${ui.sort === 'station' ? 'selected' : ''}>Station name</option></select></label></div></section><div class="rd-market-grid" id="rdMarketGrid">${shown.length ? shown.map(marketCard).join('') : '<div class="rd-empty"><h3>No markets found</h3><p>Try a different station, line or market type.</p><button class="rd-button rd-secondary" data-action="clear">Clear filters</button></div>'}</div><div class="rd-board-note">Sample markets and prices are simulated in this branch preview. ${state.tickets.length || state.account ? '<button data-action="reset" class="rd-reset">Restart preview</button>' : ''}</div>`;
    }

    function ticketPanel() {
      const market = currentMarket();
      if (ui.page !== 'markets' || !market) return `<aside class="rd-ticket rd-ticket-info">${passCard()}<div class="rd-ticket-help"><h3>Every prediction is free</h3><p>Pick a train, choose whether it arrives on time, and see how your practice ticket settles.</p></div></aside>`;
      const stake = Number(ui.stake);
      const price = market.prices[ui.side];
      const valid = !trial.validate(state, market, ui.side, stake, Date.now());
      const limited = !state.account && trial.remaining(state) === 0;
      const payout = Number.isFinite(stake) && stake > 0 ? Math.round(stake * 10000 / price) / 100 : 0;
      return `<aside class="rd-ticket ${ui.mobileTicket ? 'mobile-open' : ''}" aria-label="Prediction ticket"><div class="rd-ticket-head"><span class="rd-ticket-name">${icon('▤')} Prediction ticket</span><button class="rd-icon-button rd-mobile-close" data-action="close-ticket" aria-label="Close ticket">×</button><span class="rd-ticket-balance">${token(trial.balance(state))}</span></div><div class="rd-ticket-body"><div class="rd-ticket-route">${badge(market.route)}<div><strong>${escape(market.station)}</strong><span>${escape(market.direction)} · ${escape(market.type)}</span></div></div><h2>${escape(market.question)}</h2><div class="rd-chart-label"><div><span>YES price</span><strong>${market.prices.YES}%</strong></div><span class="rd-chart-note">Sample history</span></div><canvas class="rd-detail-chart" width="300" height="108" data-chart="${market.id}" data-detail="true" aria-label="Simulated historical YES prices"></canvas><div class="rd-chart-times"><span>Earlier</span><span>Now</span></div><div class="rd-ticket-lock"><span>Market closes in</span><strong data-countdown="${market.id}">${countdown(Math.ceil((market.closesAt - Date.now()) / 1000))}</strong></div><div class="rd-ticket-separator"></div><label class="rd-input-label">Your prediction</label><div class="rd-choice"><button class="${ui.side === 'YES' ? 'selected yes' : ''}" data-side="YES" aria-pressed="${ui.side === 'YES'}">Yes <strong>${market.prices.YES}%</strong></button><button class="${ui.side === 'NO' ? 'selected no' : ''}" data-side="NO" aria-pressed="${ui.side === 'NO'}">No <strong>${market.prices.NO}%</strong></button></div><label class="rd-input-label" for="rdStake">Tokens to risk</label><div class="rd-stake-field"><span>${icon('◉')}</span><input id="rdStake" type="number" min="10" max="${state.account ? 250 : 100}" step="1" value="${escape(ui.stake)}"><span>Tokens</span></div><div class="rd-stake-pills">${[10,25,50,100].map(value => `<button data-stake="${value}" class="${stake === value ? 'active' : ''}">${value}</button>`).join('')}</div><div class="rd-payout"><div><span>Potential return</span><strong id="rdReturn">${token(payout)}</strong></div><div><span>Potential profit</span><strong class="rd-positive" id="rdProfit">${payout ? '+' + number(payout - stake) : '—'} T</strong></div></div><p class="rd-error" id="rdTicketError" role="status">${escape(ui.message)}</p><button class="rd-button rd-primary rd-place" data-action="${limited ? 'signup' : 'place'}" ${!limited && !valid ? 'disabled' : ''}>${limited ? `Create account · +${number(trial.WELCOME_TOKENS)} T` : 'Place prediction'} <span>→</span></button><p class="rd-ticket-footer">${state.account ? 'Preview account · virtual currency' : `${trial.remaining(state)} of ${trial.TRIAL_LIMIT} free practice predictions left`}</p></div></aside>`;
    }

    function portfolio() {
      const results = state.tickets.filter(ticket => ticket.status !== 'pending');
      const wins = results.filter(ticket => ticket.status === 'won').length;
      const decisive = results.filter(ticket => ticket.status !== 'void').length;
      return `<div class="rd-board-heading"><div><div class="rd-eyebrow">YOUR RIDE</div><h1>My tickets</h1><p>Track open predictions and settled outcomes.</p></div><button data-page="markets" class="rd-button rd-secondary">Explore markets →</button></div><div class="rd-stat-grid"><div><span>Available Tokens</span><strong>${token(trial.balance(state))}</strong></div><div><span>Open tickets</span><strong>${activeTickets()}</strong></div><div><span>Win rate</span><strong>${decisive ? Math.round(100 * wins / decisive) + '%' : '—'}</strong></div></div><h2 class="rd-section-title">Prediction history</h2>${state.tickets.length ? `<div class="rd-history">${state.tickets.slice().reverse().map(ticket => `<article class="rd-ticket-row">${badge(ticket.route)}<div><strong>${escape(ticket.question)}</strong><span>${ticket.side} · ${number(ticket.stake)} T · ${ticket.price}% · ${ticket.mode === 'guest' ? 'Practice' : 'Preview account'}</span></div><div><span class="rd-status ${ticket.status}">${ticket.status === 'pending' ? 'Verifying' : ticket.status === 'void' ? 'Refunded' : ticket.status}</span><strong>${ticket.status === 'pending' ? '—' : `${ticket.payout ? '+' : ''}${number(ticket.payout)} T`}</strong></div></article>`).join('')}</div>` : '<div class="rd-empty"><h3>No predictions yet</h3><p>Make a prediction to see it here.</p><button data-page="markets" class="rd-button rd-primary">Explore markets</button></div>'}`;
    }

    function social() {
      if (ui.page === 'crews') return `<div class="rd-board-heading"><div><div class="rd-eyebrow">RIDE TOGETHER</div><h1>Crews</h1><p>Challenge the people you commute with.</p></div></div><div class="rd-empty rd-social-card"><span class="rd-social-mark">◎</span><h3>${state.crew ? escape(state.crew) : 'Your crew is waiting'}</h3><p>${state.crew ? 'Your preview crew is ready.' : 'Create a crew and compete on your own leaderboard.'}</p>${state.account ? state.crew ? '' : '<form id="rdCrewForm"><label class="rd-input-label" for="rdCrewName">Crew name</label><input id="rdCrewName" maxlength="40" required placeholder="Name your crew"><button class="rd-button rd-primary">Create preview crew</button></form>' : '<button data-action="signup" class="rd-button rd-primary">Create an account</button>'}</div>`;
      return `<div class="rd-board-heading"><div><div class="rd-eyebrow">NYC RIDERS</div><h1>Rankings</h1><p>Compare your prediction performance.</p></div></div><div class="rd-empty rd-social-card"><span class="rd-social-mark">▥</span><h3>Rankings preview</h3><p>Official standings use settled account predictions. The live beta is where your crew competes.</p><a class="rd-button rd-secondary" href="https://subwayexchange.com/">View live beta →</a></div>`;
    }

    function signupDialog() {
      if (!ui.signup) return '';
      return `<div class="rd-modal-backdrop" data-action="dismiss-signup"><section class="rd-signup-dialog" role="dialog" aria-modal="true" aria-labelledby="rdSignupTitle"><button class="rd-icon-button rd-dialog-close" data-action="dismiss-signup" aria-label="Close signup">×</button><div class="rd-welcome-graphic"><span class="rd-route" style="--route:#16834d">6</span><span class="rd-welcome-line"></span><span class="rd-bonus-coin">T</span></div><p class="rd-eyebrow">NEXT STOP: YOUR ACCOUNT</p><h2 id="rdSignupTitle">${ui.signupReason === 'limit' ? 'Your guest pass is complete.' : 'Ready for your next ride?'}</h2><p>${ui.signupReason === 'limit' ? 'You made two practice predictions. Keep your momentum with a free account.' : 'Get your own account and unlock more predictions.'}</p><div class="rd-bonus"><strong>+${number(trial.WELCOME_TOKENS)} T</strong><span>Preview welcome Tokens</span></div><form id="rdSignupForm"><label class="rd-input-label" for="rdName">Display name</label><input id="rdName" maxlength="32" placeholder="Choose a rider name" required><button class="rd-button rd-primary">Create preview account →</button></form><p class="rd-dialog-note">This prototype creates a local preview account. Practice results stay in your ticket history.</p><div class="rd-dialog-actions"><button data-action="dismiss-signup">Keep browsing</button><a href="https://subwayexchange.com/">Live beta sign-in</a></div></section></div>`;
    }

    function render(keepSearchFocus = false) {
      const previousName = host.querySelector('#rdName')?.value;
      host.innerHTML = `<header class="rd-header"><div class="rd-brand"><div class="rd-brand-mark"><span>S</span><span>X</span></div><div><strong>Subway Exchange</strong><small>NYC · Prediction game</small></div></div><div class="rd-header-center"><span class="rd-header-dot"></span> UI REDESIGN PREVIEW</div><div class="rd-header-actions"><a class="rd-live-link" href="?live=1">Live board preview ↗</a><button class="rd-button rd-header-cta" data-action="${state.account ? 'profile' : 'signup'}">${state.account ? escape(state.account.name) : 'Create account'}</button></div></header><div class="rd-layout">${sidebar()}<main class="rd-main" id="rdMain">${ui.page === 'markets' ? marketBoard() : ui.page === 'portfolio' ? portfolio() : social()}</main>${ticketPanel()}</div><nav class="rd-mobile-nav" aria-label="Mobile navigation">${navButton('markets','Markets','◉')}${navButton('portfolio','Tickets','▤')}${navButton('crews','Crews','◎')}${navButton('ranks','Ranks','▥')}</nav><div id="rdToast" role="status" class="rd-toast" ${ui.toast ? '' : 'hidden'}>${escape(ui.toast)}</div>${signupDialog()}`;
      drawCharts();
      if (keepSearchFocus) {
        const field = host.querySelector('#rdSearch');
        field?.focus();
        field?.setSelectionRange(ui.search.length, ui.search.length);
      }
      if (ui.signup) {
        const name = host.querySelector('#rdName');
        if (previousName) name.value = previousName;
        name?.focus();
      }
    }

    function drawCharts() {
      root.requestAnimationFrame(() => {
        host.querySelectorAll('canvas[data-chart]').forEach(canvas => {
          const market = markets.find(item => item.id === canvas.dataset.chart);
          const ctx = canvas.getContext('2d');
          if (!market || !ctx) return;
          const detail = canvas.dataset.detail === 'true';
          const width = canvas.width, height = canvas.height;
          const pad = detail ? 10 : 3;
          const min = detail ? 0 : Math.min(...market.history) - 4;
          const max = detail ? 100 : Math.max(...market.history) + 4;
          const points = market.history.map((value, index) => [pad + (width - pad * 2) * index / (market.history.length - 1), pad + (height - pad * 2) * (max - value) / (max - min)]);
          ctx.clearRect(0, 0, width, height);
          if (detail) {
            ctx.strokeStyle = '#e4e7e3'; ctx.lineWidth = 1;
            for (const value of [25, 50, 75]) {
              const y = pad + (height - 2 * pad) * value / 100;
              ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke();
            }
          }
          ctx.beginPath(); ctx.moveTo(points[0][0], height - pad);
          for (const point of points) ctx.lineTo(...point);
          ctx.lineTo(points.at(-1)[0], height - pad); ctx.closePath();
          const fill = ctx.createLinearGradient(0, 0, 0, height);
          fill.addColorStop(0, '#16834d25'); fill.addColorStop(1, '#16834d02');
          ctx.fillStyle = fill; ctx.fill();
          ctx.beginPath(); points.forEach((point, index) => index ? ctx.lineTo(...point) : ctx.moveTo(...point));
          ctx.strokeStyle = '#16834d'; ctx.lineWidth = detail ? 2.5 : 1.7; ctx.lineJoin = 'round'; ctx.stroke();
          const last = points.at(-1); ctx.beginPath(); ctx.arc(last[0], last[1], detail ? 4 : 2.7, 0, Math.PI * 2); ctx.fillStyle = '#16834d'; ctx.fill();
        });
      });
    }

    function tick() {
      const completed = trial.settle(state);
      if (completed.length) { save(); render(); showToast(completed.length === 1 ? `Prediction ${completed[0].status === 'void' ? 'refunded' : completed[0].status}.` : `${completed.length} predictions settled.`); }
      for (const element of host.querySelectorAll('[data-countdown]')) {
        const market = markets.find(item => item.id === element.dataset.countdown);
        if (!market) continue;
        const seconds = Math.ceil((market.closesAt - Date.now()) / 1000);
        element.textContent = seconds <= 0 ? 'Closed' : (element.classList.contains('rd-clock') ? 'Locks in ' : '') + countdown(seconds);
        if (seconds <= 0) element.closest('.rd-market-card')?.querySelectorAll('[data-pick]').forEach(button => button.disabled = true);
      }
      const placeButton = host.querySelector('[data-action="place"]');
      if (placeButton) placeButton.disabled = !!trial.validate(state, currentMarket(), ui.side, Number(ui.stake), Date.now());
    }

    function openSignup(reason = 'join') { ui.signup = true; ui.signupReason = reason; render(); }
    function closeSignup() { ui.signup = false; render(); host.querySelector('[data-action="signup"]')?.focus(); }
    function chooseMarket(id, side) { ui.selected = id; ui.side = side || 'YES'; ui.message = ''; ui.mobileTicket = true; render(); }

    host.addEventListener('click', event => {
      const element = event.target.closest('button, [data-action]');
      if (!element || element.disabled) return;
      const { page, line, category, market, pick, side, stake, action } = element.dataset;
      if (action === 'dismiss-signup' && element.classList.contains('rd-modal-backdrop') && event.target !== element) return;
      if (page) { ui.page = page; ui.mobileTicket = false; render(); return; }
      if (line) { ui.line = line; ui.page = 'markets'; render(); return; }
      if (category) { ui.category = category; render(); return; }
      if (market) { chooseMarket(market, pick); return; }
      if (side) { ui.side = side; ui.message = ''; render(); return; }
      if (stake) { ui.stake = Number(stake); ui.message = ''; render(); return; }
      if (action === 'signup') { openSignup(!state.account && trial.remaining(state) === 0 ? 'limit' : 'join'); return; }
      if (action === 'dismiss-signup') { closeSignup(); return; }
      if (action === 'profile') { ui.page = 'portfolio'; render(); return; }
      if (action === 'close-ticket') { ui.mobileTicket = false; render(); return; }
      if (action === 'clear') { ui.line = 'ALL'; ui.category = 'All markets'; ui.search = ''; render(); return; }
      if (action === 'refresh') { markets = generateMarkets(); render(); showToast('Sample markets refreshed.'); return; }
      if (action === 'reset') {
        if (!root.confirm('Restart the preview with a fresh guest pass?')) return;
        Object.assign(state, trial.create()); save(); ui.selected = markets[0].id; ui.mobileTicket = false; ui.message = ''; render(); return;
      }
      if (action === 'place') {
        const result = trial.place(state, currentMarket(), ui.side, Number(ui.stake));
        if (!result.ok) { ui.message = result.error; render(); return; }
        save(); ui.message = ''; ui.mobileTicket = false;
        if (!state.account && trial.remaining(state) === 0) openSignup('limit');
        else render();
        showToast(`${result.ticket.side} prediction placed · ${number(result.ticket.stake)} Tokens.`);
      }
    });

    host.addEventListener('input', event => {
      if (event.target.id === 'rdSearch') { ui.search = event.target.value; render(true); }
      if (event.target.id === 'rdStake') {
        ui.stake = event.target.value;
        const value = Number(ui.stake), price = currentMarket().prices[ui.side];
        const payout = Number.isFinite(value) && value > 0 ? Math.round(value * 10000 / price) / 100 : 0;
        host.querySelector('#rdReturn').innerHTML = token(payout);
        host.querySelector('#rdProfit').textContent = payout ? '+' + number(payout - value) + ' T' : '—';
        const error = trial.validate(state, currentMarket(), ui.side, value, Date.now());
        const button = host.querySelector('[data-action="place"]');
        if (button) button.disabled = !!error;
        host.querySelector('#rdTicketError').textContent = error;
        host.querySelectorAll('[data-stake]').forEach(button => button.classList.toggle('active', Number(button.dataset.stake) === value));
      }
    });
    host.addEventListener('change', event => { if (event.target.id === 'rdSort') { ui.sort = event.target.value; render(); } });
    host.addEventListener('submit', event => {
      if (event.target.id === 'rdSignupForm') {
        event.preventDefault();
        trial.register(state, host.querySelector('#rdName').value);
        save(); ui.signup = false; render(); showToast(`Welcome aboard! ${number(trial.WELCOME_TOKENS)} preview Tokens added.`);
      }
      if (event.target.id === 'rdCrewForm') {
        event.preventDefault(); state.crew = host.querySelector('#rdCrewName').value.trim(); save(); render();
      }
    });
    document.addEventListener('keydown', event => { if (event.key === 'Escape') { if (ui.signup) closeSignup(); else if (ui.mobileTicket) { ui.mobileTicket = false; render(); } } });
    trial.settle(state); save(); render(); setInterval(tick, 1000);
    return true;
  }

  root.SubwayRedesignPreview = { start };
})(window);
