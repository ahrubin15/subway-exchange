(function (root) {
  'use strict';
  const trial = root.SubwayTrial;
  if (!trial) return;

  const routes = {
    '1': '#e23932', '2': '#e23932', '3': '#e23932',
    '4': '#11864a', '6': '#11864a', '7': '#ae4297'
  };
  const samples = [
    ['6', 'Grand Central–42 St', 'Downtown', 'Next train', 7, 62, 'YES'],
    ['2', 'Times Sq–42 St', 'Uptown', 'Next train', 8, 47, 'NO'],
    ['4', 'Brooklyn Bridge–City Hall', 'Downtown', 'Upcoming train', 12, 71, 'YES'],
    ['7', 'Court Sq', 'Manhattan-bound', 'Next train', 9, 45, 'NO'],
    ['1', '34 St–Penn Station', 'Uptown', 'Upcoming train', 14, 55, 'YES'],
    ['3', 'Wall St', 'Downtown', 'Next train', 8, 36, 'VOID'],
    ['6', 'Union Sq–14 St', 'Uptown', 'Upcoming train', 13, 54, 'NO'],
    ['2', 'Atlantic Av–Barclays Ctr', 'Brooklyn-bound', 'Upcoming train', 15, 66, 'YES'],
    ['7', 'Queensboro Plaza', 'Queens-bound', 'Upcoming train', 13, 51, 'NO']
  ];
  const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
  const number = value => Number(value).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const clock = value => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }).format(value);
  const badge = (route, extra = '') => `<span class="rd-route ${extra}" style="--route:${routes[route]}">${escape(route)}</span>`;
  const coin = (extra = '') => `<span class="rd-coin ${extra}" aria-hidden="true"><span>N</span><b>Y</b><span>C</span></span>`;
  const tokens = value => `${number(value)} <span class="rd-unit">T</span>`;
  const countdown = seconds => `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.max(0, seconds) % 60).padStart(2, '0')}`;
  const countLabel = count => `${count} ${count === 1 ? 'market' : 'markets'}`;

  function generateMarkets(now = Date.now()) {
    return samples.map(([route, station, direction, type, minutes, yes, previewResult], index) => {
      const deadline = now + minutes * 60000;
      const offsets = [0, -2, -2, -7, -9, -8, -5, -5, -1, 3, 3, 6, 5, 3, 7, 6, 2, 0];
      const history = offsets.map((offset, point) => Math.max(5, Math.min(96,
        yes + (point === offsets.length - 1 ? 0 : Math.round(offset * (index % 2 ? -1 : 1) + ((point + index * 2) % 4) - 2)))));
      return {
        id: `preview-${index}`, route, station, direction, type, minutes, deadline, closesAt: deadline - 4 * 60000,
        question: `Will the ${route} train reach ${station} by ${clock(deadline)}?`,
        prices: { YES: yes, NO: 104 - yes }, history, previewResult
      };
    });
  }

  function start() {
    document.body.classList.add('sx-preview');
    const originalLogo = document.querySelector('.approved-logo')?.getAttribute('src') || '';
    const host = document.createElement('div');
    host.id = 'rdApp';
    const view = document.createElement('div');
    const effects = document.createElement('div');
    effects.className = 'rd-effects';
    host.append(view, effects);
    document.body.prepend(host);
    const state = trial.load(root.localStorage);
    let markets = generateMarkets();
    const marketFromLocation = () => markets.find(market => root.location.hash === `#market/${market.id}`)?.id;
    const initialMarket = marketFromLocation();
    const ui = { page: 'markets', line: 'ALL', category: 'All markets', search: '', sort: 'closing',
      selected: initialMarket || markets[0].id, detail: !!initialMarket, side: root.history.state?.side || 'YES', stake: 25, message: '', signup: false,
      signupReason: 'join', toast: '', punching: false };
    let boardScroll = 0;
    let previousView = '';
    let toastTimeout;
    const save = () => trial.save(root.localStorage, state);
    const currentMarket = () => markets.find(market => market.id === ui.selected);
    const activeTickets = () => state.tickets.filter(ticket => ticket.status === 'pending').length;
    const remaining = () => trial.remaining(state);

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

    function navButton(page, label) {
      return `<button class="rd-nav-button ${ui.page === page ? 'active' : ''}" data-page="${page}" ${ui.page === page ? 'aria-current="page"' : ''}>
        ${label}${page === 'portfolio' && activeTickets() ? `<small>${activeTickets()}</small>` : ''}
      </button>`;
    }

    function header() {
      return `<header class="rd-header">
        <div class="rd-header-inner">
          <button class="rd-brand" data-page="markets" aria-label="Subway Exchange home">
            ${originalLogo ? `<img src="${escape(originalLogo)}" alt="Subway Exchange" width="140" height="56">` : '<strong>Subway Exchange</strong>'}
          </button>
          <nav class="rd-primary-nav" aria-label="Main navigation">
            ${navButton('markets', 'Markets')}${navButton('portfolio', 'Portfolio')}${navButton('crews', 'Crews')}${navButton('ranks', 'Rankings')}
          </nav>
          <label class="rd-search"><span class="rd-search-icon" aria-hidden="true"></span>
            <input id="rdSearch" type="search" placeholder="Search stations or trains" value="${escape(ui.search)}" aria-label="Search markets">
          </label>
          <div class="rd-header-actions">
            <span class="rd-header-balance" aria-label="${number(trial.balance(state))} available Tokens">${coin()}<span>${tokens(trial.balance(state))}</span></span>
            <button class="rd-button rd-header-cta" data-action="${state.account ? 'profile' : 'signup'}">${state.account ? escape(state.account.name) : 'Sign up'}</button>
          </div>
        </div>
      </header>`;
    }

    function trialBanner() {
      if (state.account) return '';
      return `<section class="rd-trial-banner" aria-label="Guest trial">
        <div class="rd-trial-main">${coin()}
          <div><strong>${remaining() ? 'Your guest pass' : 'Your guest pass is complete'}</strong>
          <span>${remaining() ? `${remaining()} of ${trial.TRIAL_LIMIT} free predictions left` : 'Sign up to continue playing'}</span></div>
        </div>
        <div class="rd-trial-bonus"><strong>+${number(trial.WELCOME_TOKENS)} Tokens</strong> when you sign up</div>
        <button class="rd-text-button" data-action="signup">${remaining() ? 'Create account' : 'Unlock Tokens'}</button>
      </section>`;
    }

    function routeStrip() {
      return `<div class="rd-route-strip" aria-label="Filter by subway line">
        <button data-line="ALL" class="${ui.line === 'ALL' ? 'active' : ''}" aria-pressed="${ui.line === 'ALL'}">All lines</button>
        ${Object.keys(routes).map(route => `<button data-line="${route}" class="${ui.line === route ? 'active' : ''}" aria-label="Line ${route}" aria-pressed="${ui.line === route}">${badge(route)}</button>`).join('')}
      </div>`;
    }

    function prices(market) {
      const closed = market.closesAt <= Date.now();
      return `<div class="rd-card-prices">${['YES', 'NO'].map(side => `
        <button class="rd-side-button ${side.toLowerCase()}" data-market="${market.id}" data-pick="${side}" ${closed ? 'disabled' : ''} aria-label="${side === 'YES' ? 'Yes' : 'No'} ${market.prices[side]} percent, ${escape(market.station)}">
          <span>${side === 'YES' ? 'Yes' : 'No'}</span><strong>${market.prices[side]}%</strong>
        </button>`).join('')}</div>`;
    }

    function feature(market) {
      const delta = market.prices.YES - market.history[0];
      return `<section class="rd-feature" style="--route:${routes[market.route]}" aria-label="Selected market">
        <div class="rd-feature-top">
          <div class="rd-feature-title">${badge(market.route, 'large')}<div>
            <div class="rd-market-meta">${escape(market.direction)} <span>·</span> ${market.type}</div>
            <h1 id="rdMarketTitle" tabindex="-1">${escape(market.question)}</h1>
          </div></div>
          <div class="rd-feature-lock"><span>Closes in</span><strong data-countdown="${market.id}">${countdown(Math.ceil((market.closesAt - Date.now()) / 1000))}</strong></div>
        </div>
        <div class="rd-feature-values">
          <div><span class="rd-value-label">YES price</span><strong class="rd-feature-price">${market.prices.YES}%</strong><span class="rd-value-label">${delta > 0 ? '+' : ''}${delta} pts in sample</span></div>
          <div class="rd-feature-deadline"><span class="rd-value-label">Arrival deadline</span><strong>${clock(market.deadline)}</strong><span class="rd-value-label">Eastern time</span></div>
        </div>
        <div class="rd-chart-wrap"><canvas data-chart="${market.id}" aria-label="Simulated YES price history, current quote ${market.prices.YES} percent"></canvas><div class="rd-chart-tooltip" hidden></div></div>
        <div class="rd-chart-footer"><span><span class="rd-line-key" style="--route:${routes[market.route]}"></span> YES quote</span><span>Sample history</span></div>
      </section>`;
    }

    function closingMarket() {
      if (ui.line !== 'ALL' || ui.category !== 'All markets' || ui.search.trim()) return null;
      return markets.filter(market => market.closesAt > Date.now()).sort((a, b) => a.closesAt - b.closesAt)[0];
    }

    function spotlight(market) {
      if (!market) return '';
      return `<section class="rd-spotlight" style="--route:${routes[market.route]}" data-spotlight="${market.id}" data-market-card="${market.id}" aria-label="Closing soon">
        <div class="rd-spotlight-copy">
          <div class="rd-spotlight-meta"><span class="rd-closing-label"><i></i>Closing soon</span><strong data-countdown="${market.id}">${countdown(Math.ceil((market.closesAt - Date.now()) / 1000))}</strong></div>
          <div class="rd-spotlight-title">${badge(market.route, 'large')}<div><p>${escape(market.direction)} · ${market.type}</p><button data-market="${market.id}">${escape(market.question)}</button></div></div>
          <div class="rd-spotlight-quote"><strong>${market.prices.YES}%</strong><span>YES price</span><span class="rd-spotlight-arrival">Arrive by ${clock(market.deadline)}</span></div>
          ${prices(market)}
        </div>
        <div class="rd-spotlight-chart"><div class="rd-chart-header"><span>Price history</span><button class="rd-text-button" data-market="${market.id}">View market <span aria-hidden="true">↗</span></button></div>
          <div class="rd-chart-wrap"><canvas data-chart="${market.id}" aria-label="Simulated YES price history, current quote ${market.prices.YES} percent"></canvas><div class="rd-chart-tooltip" hidden></div></div>
          <div class="rd-chart-footer"><span><span class="rd-line-key" style="--route:${routes[market.route]}"></span>YES quote</span><span>Sample history</span></div></div>
      </section>`;
    }

    function marketCard(market) {
      const timeLeft = Math.ceil((market.closesAt - Date.now()) / 1000);
      return `<article class="rd-market-card" style="--route:${routes[market.route]}" data-market-card="${market.id}">
        <div class="rd-card-heading">${badge(market.route)}<button class="rd-card-title" data-market="${market.id}">${escape(market.station)}</button></div>
        <div class="rd-card-meta">${escape(market.direction)} · ${market.type}</div>
        <div class="rd-card-time"><span>Arrive by</span><strong>${clock(market.deadline)}</strong></div>
        ${prices(market)}
        <div class="rd-card-footer"><span class="rd-clock" data-countdown="${market.id}">${timeLeft > 0 ? `Locks in ${countdown(timeLeft)}` : 'Closed'}</span><span class="rd-card-arrow" aria-hidden="true">↗</span></div>
      </article>`;
    }

    function filteredMarkets() {
      const query = ui.search.trim().toLowerCase();
      const shown = markets.filter(market => (ui.line === 'ALL' || ui.line === market.route) &&
        (ui.category === 'All markets' || ui.category === market.type) &&
        `${market.question} ${market.direction} ${market.station}`.toLowerCase().includes(query));
      if (ui.sort === 'closing') shown.sort((a, b) => a.closesAt - b.closesAt);
      else if (ui.sort === 'probability') shown.sort((a, b) => b.prices.YES - a.prices.YES);
      else shown.sort((a, b) => a.station.localeCompare(b.station));
      return shown;
    }

    function marketBoard() {
      const shown = filteredMarkets();
      return `<div class="rd-board-heading"><div><h1>Subway markets</h1><p>Practice markets · Virtual Tokens</p></div>
        <a class="rd-live-link" href="?live=1">Live market preview</a></div>
        ${spotlight(closingMarket())}
        ${routeStrip()}
        <section class="rd-market-list" aria-label="Market directory">
          <div class="rd-board-tools"><div class="rd-category-tabs" aria-label="Market types">
            ${['All markets', 'Next train', 'Upcoming train'].map(category => `<button data-category="${category}" class="${ui.category === category ? 'active' : ''}" aria-pressed="${ui.category === category}">${category}</button>`).join('')}
          </div><div class="rd-board-actions"><span class="rd-market-count" aria-live="polite">${countLabel(shown.length)}</span><label class="rd-sort-label"><select id="rdSort" aria-label="Sort markets"><option value="closing" ${ui.sort === 'closing' ? 'selected' : ''}>Closing soon</option><option value="probability" ${ui.sort === 'probability' ? 'selected' : ''}>Highest YES price</option><option value="station" ${ui.sort === 'station' ? 'selected' : ''}>Station name</option></select></label><button class="rd-text-button rd-refresh" data-action="refresh">Refresh</button></div></div>
          <div class="rd-market-grid" id="rdMarketGrid">${shown.length ? shown.map(marketCard).join('') : '<div class="rd-empty"><h3>No markets found</h3><p>Try a different station or line.</p><button class="rd-button rd-secondary" data-action="clear">Clear filters</button></div>'}</div>
        </section>`;
    }

    function ticketPanel() {
      const market = currentMarket();
      if (ui.page !== 'markets' || !ui.detail || !market) return '';
      const stake = Number(ui.stake);
      const price = market.prices[ui.side];
      const error = trial.validate(state, market, ui.side, stake, Date.now());
      const limited = !state.account && remaining() === 0;
      const payout = Number.isFinite(stake) && stake > 0 ? Math.round(stake * 10000 / price) / 100 : 0;
      return `<aside class="rd-ticket" aria-label="Prediction ticket">
        <div class="rd-ticket-head"><h2>Make a prediction</h2></div>
        <div class="rd-ticket-route">${badge(market.route)}<div><strong>${escape(market.station)}</strong><span>${escape(market.direction)} · Arrive by ${clock(market.deadline)}</span></div></div>
        <div class="rd-choice" aria-label="Your prediction">${['YES', 'NO'].map(side => `<button class="${side.toLowerCase()} ${ui.side === side ? 'selected' : ''}" data-side="${side}" aria-pressed="${ui.side === side}">${side === 'YES' ? 'Yes' : 'No'} <strong>${market.prices[side]}%</strong></button>`).join('')}</div>
        <label class="rd-input-label" for="rdStake">Amount <span>Available ${number(trial.balance(state))} T</span></label>
        <div class="rd-stake-field"><input id="rdStake" type="number" min="10" max="${state.account ? 250 : 100}" step="1" value="${escape(ui.stake)}" aria-label="Tokens to risk"><span>Tokens</span></div>
        <div class="rd-stake-pills">${[10, 25, 50, 100].map(value => `<button data-stake="${value}" class="${stake === value ? 'active' : ''}">${value}</button>`).join('')}</div>
        <div class="rd-payout"><div><span>Potential return</span><strong id="rdReturn">${tokens(payout)}</strong></div><div><span>Potential profit</span><strong class="rd-positive" id="rdProfit">${payout ? '+' + number(payout - stake) + ' T' : '—'}</strong></div></div>
        <p class="rd-error" id="rdTicketError" role="status">${escape(ui.message)}</p>
        <button class="rd-button rd-primary rd-place" data-action="${limited ? 'signup' : 'place'}" ${ui.punching || (!limited && error) ? 'disabled' : ''}>${limited ? `Sign up · +${number(trial.WELCOME_TOKENS)} T` : 'Punch ticket'}</button>
        <p class="rd-ticket-footer">${state.account ? 'Virtual Tokens · preview account' : `${remaining()} of ${trial.TRIAL_LIMIT} practice predictions left`}</p>
        <details class="rd-rules"><summary>How it settles</summary><p>YES if this train arrives by the deadline. NO if it arrives late. Unverifiable outcomes are refunded. Preview tickets settle using sample outcomes.</p></details>
      </aside>`;
    }

    function portfolio() {
      const results = state.tickets.filter(ticket => ticket.status !== 'pending');
      const wins = results.filter(ticket => ticket.status === 'won').length;
      const decisive = results.filter(ticket => ticket.status !== 'void').length;
      return `<div class="rd-board-heading"><div><h1>Portfolio</h1><p>Your predictions and settled results.</p></div><button data-page="markets" class="rd-button rd-secondary">Browse markets</button></div>
        <div class="rd-stat-grid"><div><span>Available Tokens</span><strong>${tokens(trial.balance(state))}</strong></div><div><span>Open tickets</span><strong>${activeTickets()}</strong></div><div><span>Win rate</span><strong>${decisive ? Math.round(100 * wins / decisive) + '%' : '—'}</strong></div></div>
        <h2 class="rd-section-title">Prediction history</h2>
        ${state.tickets.length ? `<div class="rd-history">${state.tickets.slice().reverse().map(ticket => `<article class="rd-ticket-row">${badge(ticket.route)}<div><strong>${escape(ticket.question)}</strong><span>${ticket.side} · ${number(ticket.stake)} T · ${ticket.price}% · ${ticket.mode === 'guest' ? 'Practice' : 'Preview account'}</span></div><div><span class="rd-status ${ticket.status}">${ticket.status === 'pending' ? 'Verifying' : ticket.status === 'void' ? 'Refunded' : ticket.status}</span><strong>${ticket.status === 'pending' ? '—' : `${ticket.payout ? '+' : ''}${number(ticket.payout)} T`}</strong></div></article>`).join('')}</div>` : '<div class="rd-empty"><h3>No predictions yet</h3><p>Your predictions will appear here.</p><button data-page="markets" class="rd-button rd-primary">Browse markets</button></div>'}`;
    }

    function social() {
      if (ui.page === 'crews') return `<div class="rd-board-heading"><div><h1>Crews</h1><p>Compete with friends on your commute.</p></div></div>
        <div class="rd-empty rd-social-card"><h3>${state.crew ? escape(state.crew) : 'Create a crew'}</h3><p>${state.crew ? 'Your preview crew is ready.' : 'Start a group for your friends and fellow riders.'}</p>
        ${state.account ? state.crew ? '' : '<form id="rdCrewForm"><label class="rd-input-label" for="rdCrewName">Crew name</label><input id="rdCrewName" maxlength="40" required placeholder="Crew name"><button class="rd-button rd-primary">Create preview crew</button></form>' : '<button data-action="signup" class="rd-button rd-primary">Create an account</button>'}</div>`;
      return `<div class="rd-board-heading"><div><h1>Rankings</h1><p>Compare your prediction performance.</p></div></div><div class="rd-empty rd-social-card"><h3>Preview rankings</h3><p>Official standings use settled account predictions.</p><a class="rd-button rd-secondary" href="https://subwayexchange.com/">View live beta</a></div>`;
    }

    function signupDialog() {
      if (!ui.signup) return '';
      return `<dialog class="rd-signup-dialog" id="rdSignup" aria-labelledby="rdSignupTitle">
        <button class="rd-icon-button rd-dialog-close" data-action="dismiss-signup" aria-label="Close signup">×</button>
        <h2 id="rdSignupTitle">${ui.signupReason === 'limit' ? 'Your two free picks are in.' : 'Create your account'}</h2>
        <p>${ui.signupReason === 'limit' ? 'Keep playing with a free account and a fresh balance.' : 'Get your own balance and keep track of your predictions.'}</p>
        <div class="rd-bonus"><span>Welcome balance</span><strong>${coin()} ${number(trial.WELCOME_TOKENS)} T</strong></div>
        <form id="rdSignupForm"><label class="rd-input-label" for="rdName">Display name</label><input id="rdName" maxlength="32" placeholder="Your rider name" required><button class="rd-button rd-primary">Create preview account</button></form>
        <p class="rd-dialog-note">The preview account and practice tickets are saved locally in this browser.</p>
        <div class="rd-dialog-actions"><button data-action="dismiss-signup">Keep browsing</button><a href="https://subwayexchange.com/">Live beta sign-in</a></div>
      </dialog>`;
    }

    function render(keepSearchFocus = false) {
      const previousName = host.querySelector('#rdName')?.value;
      const searchFocused = document.activeElement?.id === 'rdSearch';
      const searchSelection = searchFocused ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
      const preserveStakeFocus = document.activeElement?.id === 'rdStake';
      const marketPage = ui.page === 'markets';
      const detail = marketPage && ui.detail;
      const viewKey = `${ui.page}/${detail ? ui.selected : ''}`;
      const entered = viewKey !== previousView;
      previousView = viewKey;
      view.innerHTML = `${header()}<div class="rd-container">
        ${trialBanner()}
        ${detail ? '<button class="rd-detail-back" data-action="back-markets">← All markets</button>' : ''}
        <div class="rd-layout ${entered ? 'rd-enter' : ''} ${detail ? 'detail' : marketPage ? 'market-board' : 'single'}"><main class="rd-main" id="rdMain">${detail ? feature(currentMarket()) : marketPage ? marketBoard() : ui.page === 'portfolio' ? portfolio() : social()}</main>${ticketPanel()}</div>
        <footer class="rd-footer"><span>Practice preview · Sample markets and prices · Virtual Tokens</span><a href="./privacy.html">Privacy</a><a href="./terms.html">Terms</a>${state.tickets.length || state.account ? '<button data-action="reset" class="rd-text-button">Restart preview</button>' : ''}</footer>
      </div><nav class="rd-mobile-nav" aria-label="Mobile navigation">${navButton('markets', 'Markets')}${navButton('portfolio', 'Portfolio')}${navButton('crews', 'Crews')}${navButton('ranks', 'Rankings')}</nav>
      <div id="rdToast" role="status" class="rd-toast" ${ui.toast ? '' : 'hidden'}>${escape(ui.toast)}</div>${signupDialog()}`;
      drawCharts();
      if (keepSearchFocus || searchFocused) {
        const field = host.querySelector('#rdSearch');
        field?.focus({ preventScroll: true });
        field?.setSelectionRange(...(searchSelection || [ui.search.length, ui.search.length]));
      }
      else if (preserveStakeFocus && !ui.signup) host.querySelector('#rdStake')?.focus({ preventScroll: true });
      if (ui.signup) {
        const dialog = host.querySelector('#rdSignup');
        dialog.showModal();
        const name = host.querySelector('#rdName');
        if (previousName) name.value = previousName;
        name.focus();
        dialog.addEventListener('cancel', event => { event.preventDefault(); closeSignup(); });
      }
    }

    function drawCharts() {
      root.requestAnimationFrame(() => {
        host.querySelectorAll('canvas[data-chart]').forEach(canvas => {
          const market = markets.find(item => item.id === canvas.dataset.chart);
          if (!market || !canvas.clientWidth) return;
          const width = canvas.clientWidth, height = canvas.clientHeight, scale = root.devicePixelRatio || 1;
          canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
          const ctx = canvas.getContext('2d');
          ctx.scale(scale, scale);
          const max = Math.min(100, Math.ceil((Math.max(...market.history) + 6) / 10) * 10);
          const min = Math.max(0, Math.floor((Math.min(...market.history) - 6) / 10) * 10);
          const left = 5, right = 43, top = 12, bottom = 28;
          const y = value => top + (height - top - bottom) * (max - value) / (max - min);
          const x = index => left + (width - left - right) * index / (market.history.length - 1);
          const color = { '1': '#f36c66', '2': '#f36c66', '3': '#f36c66', '4': '#4dd39a', '6': '#4dd39a', '7': '#d17aba' }[market.route];
          const last = market.history.length - 1;
          function trace() {
            ctx.beginPath();
            market.history.forEach((value, index) => {
              if (index === 0) ctx.moveTo(x(index), y(value));
              else ctx.lineTo(x(index), y(value));
            });
          }
          function paint(point = null) {
            ctx.clearRect(0, 0, width, height);
            ctx.font = '11px Instrument Sans, Arial, sans-serif';
            ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.strokeStyle = '#ffffff13'; ctx.fillStyle = '#9b9fa7'; ctx.lineWidth = 1;
            for (let value = min; value <= max; value += 10) {
              ctx.beginPath(); ctx.moveTo(left, y(value)); ctx.lineTo(width - right, y(value)); ctx.stroke();
              ctx.fillText(`${value}%`, width - right + 8, y(value));
            }
            ctx.textBaseline = 'alphabetic';
            ctx.fillText('8m ago', left, height - 4); ctx.textAlign = 'center';
            ctx.fillText('4m ago', x(Math.floor(last / 2)), height - 4); ctx.textAlign = 'right';
            ctx.fillText('Now', width - right, height - 4);
            const fill = ctx.createLinearGradient(0, top, 0, height - bottom);
            fill.addColorStop(0, color + '33'); fill.addColorStop(1, color + '00');
            trace(); ctx.lineTo(x(last), height - bottom); ctx.lineTo(left, height - bottom); ctx.closePath();
            ctx.fillStyle = fill; ctx.fill();
            trace(); ctx.strokeStyle = color; ctx.lineWidth = 2.3; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
            const index = point === null ? last : point;
            if (point !== null) {
              ctx.beginPath(); ctx.setLineDash([4, 4]); ctx.moveTo(x(index), top); ctx.lineTo(x(index), height - bottom);
              ctx.strokeStyle = '#ffffff45'; ctx.lineWidth = 1; ctx.stroke(); ctx.setLineDash([]);
            }
            ctx.beginPath(); ctx.arc(x(index), y(market.history[index]), 4, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
            ctx.strokeStyle = '#181b20'; ctx.lineWidth = 1.5; ctx.stroke();
          }
          paint();
          const tooltip = canvas.parentElement.querySelector('.rd-chart-tooltip');
          canvas.onpointermove = event => {
            const relativeX = event.clientX - canvas.getBoundingClientRect().left;
            const point = Math.max(0, Math.min(market.history.length - 1, Math.round((relativeX - left) / (width - left - right) * (market.history.length - 1))));
            paint(point);
            const minutes = Math.round(8 * (1 - point / (market.history.length - 1)));
            tooltip.textContent = `${market.history[point]}% · ${minutes ? `${minutes}m ago` : 'Now'}`;
            tooltip.style.left = `${Math.max(0, Math.min(width - 100, x(point) - 38))}px`;
            tooltip.style.top = `${Math.max(0, y(market.history[point]) - 32)}px`;
            tooltip.hidden = false;
          };
          canvas.onpointerleave = () => { tooltip.hidden = true; paint(); };
        });
      });
    }

    function tick() {
      const completed = trial.settle(state);
      if (completed.length) {
        save(); render(); showToast(completed.length === 1 ? `Prediction ${completed[0].status === 'void' ? 'refunded' : completed[0].status}.` : `${completed.length} predictions settled.`);
        const payout = completed.filter(ticket => ticket.mode === (state.account ? 'account' : 'guest')).reduce((total, ticket) => total + ticket.payout, 0);
        if (payout > 0) showCoin(payout, 'Tokens returned');
      }
      const featured = host.querySelector('[data-spotlight]');
      if (featured && featured.dataset.spotlight !== closingMarket()?.id) render();
      for (const element of host.querySelectorAll('[data-countdown]')) {
        const market = markets.find(item => item.id === element.dataset.countdown);
        if (!market) continue;
        const seconds = Math.ceil((market.closesAt - Date.now()) / 1000);
        element.textContent = seconds <= 0 ? 'Closed' : (element.classList.contains('rd-clock') ? 'Locks in ' : '') + countdown(seconds);
        if (seconds <= 0) element.closest('[data-market-card], .rd-feature')?.querySelectorAll('[data-pick]').forEach(button => button.disabled = true);
      }
      const place = host.querySelector('[data-action="place"]');
      if (place) place.disabled = ui.punching || !!trial.validate(state, currentMarket(), ui.side, Number(ui.stake), Date.now());
    }

    function showCoin(amount, label) {
      effects.querySelector('.rd-coin-award')?.remove();
      const award = document.createElement('div');
      award.className = 'rd-coin-award'; award.setAttribute('role', 'status');
      award.innerHTML = `${coin('award')}<div><strong>+${number(amount)} Tokens</strong><span>${escape(label)}</span></div>`;
      effects.append(award);
      setTimeout(() => award.remove(), 2000);
    }

    function punchTicket(ticket) {
      ui.punching = true; render();
      const finish = () => {
        view.inert = false; ui.punching = false;
        if (!state.account && remaining() === 0) openSignup('limit');
        else { render(); host.querySelector('[data-action="place"]')?.focus({ preventScroll: true }); }
        showToast(`Ticket punched · ${ticket.side} · ${number(ticket.stake)} Tokens.`);
      };
      if (root.matchMedia('(prefers-reduced-motion: reduce)').matches) { finish(); return; }
      view.inert = true;
      const confirmation = document.createElement('div');
      confirmation.className = 'rd-punch-overlay'; confirmation.setAttribute('role', 'status');
      confirmation.innerHTML = `<div class="rd-punch-scene"><div class="rd-punch-slip">${badge(ticket.route)}<div><strong>Ticket punched</strong><span>${ticket.side} · ${number(ticket.stake)} Tokens</span></div><span class="rd-punch-check" aria-hidden="true">✓</span></div><div class="rd-train-track" aria-hidden="true"><div class="rd-train"><i></i><i></i>${badge(ticket.route)}<i></i><i></i></div></div></div>`;
      effects.append(confirmation);
      setTimeout(() => { confirmation.remove(); finish(); }, 1450);
    }

    function updateTicket() {
      const market = currentMarket(), amount = Number(ui.stake), price = market.prices[ui.side];
      const payout = Number.isFinite(amount) && amount > 0 ? Math.round(amount * 10000 / price) / 100 : 0;
      host.querySelectorAll('[data-side]').forEach(button => {
        const selected = button.dataset.side === ui.side;
        button.classList.toggle('selected', selected);
        button.setAttribute('aria-pressed', String(selected));
      });
      host.querySelector('#rdReturn').innerHTML = tokens(payout);
      host.querySelector('#rdProfit').textContent = payout ? '+' + number(payout - amount) + ' T' : '—';
      const error = trial.validate(state, market, ui.side, amount, Date.now());
      const button = host.querySelector('[data-action="place"]');
      if (button) button.disabled = !!error;
      host.querySelector('#rdTicketError').textContent = error;
      host.querySelectorAll('[data-stake]').forEach(button => button.classList.toggle('active', Number(button.dataset.stake) === amount));
    }

    function openSignup(reason = 'join') { ui.signup = true; ui.signupReason = reason; render(); }
    function closeSignup() { ui.signup = false; render(); host.querySelector('[data-action="signup"]')?.focus(); }
    function writeLocation(id, side, replace = false) {
      const url = new URL(root.location.href);
      url.hash = id ? `market/${id}` : '';
      const entry = id ? { fromBoard: true, side } : null;
      root.history[replace ? 'replaceState' : 'pushState'](entry, '', url);
    }
    function showBoard(restoreScroll = false) {
      ui.page = 'markets'; ui.detail = false; ui.message = ''; render();
      if (restoreScroll) host.querySelector(`.rd-card-title[data-market="${ui.selected}"]`)?.focus({ preventScroll: true });
      root.scrollTo(0, restoreScroll ? boardScroll : 0);
    }
    function backToMarkets() {
      if (root.history.state?.fromBoard) root.history.back();
      else { writeLocation(null, null, true); showBoard(true); }
    }
    function navigate(page) {
      if (page === 'markets' && ui.detail) { backToMarkets(); return; }
      if (ui.detail) writeLocation(null, null, true);
      ui.page = page; ui.detail = false; ui.message = ''; render();
      root.scrollTo(0, 0);
    }
    function chooseMarket(id, side) {
      boardScroll = root.scrollY;
      ui.selected = id; ui.side = side || 'YES'; ui.message = ''; ui.detail = true;
      writeLocation(id, ui.side); render(); root.scrollTo(0, 0);
      if (side && root.matchMedia('(max-width: 730px)').matches) {
        host.querySelector(`.rd-ticket [data-side="${ui.side}"]`)?.focus({ preventScroll: true });
        root.requestAnimationFrame(() => {
          if (ui.detail && ui.selected === id) host.querySelector('.rd-ticket')?.scrollIntoView({
            block: 'start', behavior: root.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
          });
        });
      } else host.querySelector('#rdMarketTitle')?.focus({ preventScroll: true });
    }

    host.addEventListener('pointermove', event => {
      if (event.pointerType !== 'mouse') return;
      const card = event.target.closest('[data-market-card]');
      if (!card) return;
      const rect = card.getBoundingClientRect();
      card.style.setProperty('--pointer-x', `${event.clientX - rect.left}px`);
      card.style.setProperty('--pointer-y', `${event.clientY - rect.top}px`);
    });

    root.history.scrollRestoration = 'manual';
    root.addEventListener('popstate', () => {
      const id = marketFromLocation();
      if (!id) { showBoard(true); return; }
      ui.page = 'markets'; ui.detail = true; ui.selected = id;
      ui.side = root.history.state?.side || 'YES'; ui.message = ''; render(); root.scrollTo(0, 0);
    });

    host.addEventListener('click', event => {
      if (ui.punching) return;
      const element = event.target.closest('button');
      if (!element) {
        const card = event.target.closest('[data-market-card]');
        if (card) chooseMarket(card.dataset.marketCard);
        return;
      }
      if (element.disabled) return;
      const { page, line, category, market, pick, side, stake, action } = element.dataset;
      if (page) { navigate(page); return; }
      if (line) { ui.line = line; render(); return; }
      if (category) { ui.category = category; render(); return; }
      if (market) { chooseMarket(market, pick); return; }
      if (side) { ui.side = side; ui.message = ''; updateTicket(); return; }
      if (stake) { ui.stake = Number(stake); ui.message = ''; host.querySelector('#rdStake').value = ui.stake; updateTicket(); return; }
      if (action === 'signup') { openSignup(!state.account && remaining() === 0 ? 'limit' : 'join'); return; }
      if (action === 'dismiss-signup') { closeSignup(); return; }
      if (action === 'profile') { navigate('portfolio'); return; }
      if (action === 'back-markets') { backToMarkets(); return; }
      if (action === 'clear') { ui.line = 'ALL'; ui.category = 'All markets'; ui.search = ''; render(); return; }
      if (action === 'refresh') { markets = generateMarkets(); render(); showToast('Sample markets refreshed.'); return; }
      if (action === 'reset') {
        if (!root.confirm('Restart the preview with a fresh guest pass?')) return;
        Object.assign(state, trial.create()); save(); ui.page = 'markets'; ui.selected = markets[0].id;
        ui.line = 'ALL'; ui.category = 'All markets'; ui.search = ''; ui.detail = false; ui.message = '';
        writeLocation(null, null, true); showBoard(); return;
      }
      if (action === 'place') {
        const result = trial.place(state, currentMarket(), ui.side, Number(ui.stake));
        if (!result.ok) { ui.message = result.error; render(); return; }
        save(); ui.message = ''; punchTicket(result.ticket);
      }
    });

    host.addEventListener('input', event => {
      if (event.target.id === 'rdSearch') {
        const fromOtherPage = ui.detail || ui.page !== 'markets';
        if (ui.detail) writeLocation(null, null, true);
        ui.search = event.target.value; ui.page = 'markets'; ui.detail = false; render(true);
        if (fromOtherPage) root.scrollTo(0, 0);
      }
      if (event.target.id !== 'rdStake') return;
      ui.stake = event.target.value;
      updateTicket();
    });
    host.addEventListener('change', event => { if (event.target.id === 'rdSort') { ui.sort = event.target.value; render(); } });
    host.addEventListener('submit', event => {
      if (event.target.id === 'rdSignupForm') {
        event.preventDefault(); const registered = trial.register(state, host.querySelector('#rdName').value);
        save(); ui.signup = false; render();
        if (registered) showCoin(trial.WELCOME_TOKENS, 'Welcome balance');
      }
      if (event.target.id === 'rdCrewForm') {
        event.preventDefault(); state.crew = host.querySelector('#rdCrewName').value.trim(); save(); render();
      }
    });
    root.addEventListener('resize', drawCharts);
    trial.settle(state); save(); render(); setInterval(tick, 1000);
    return true;
  }

  root.SubwayRedesignPreview = { start };
})(window);
