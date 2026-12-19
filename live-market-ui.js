/* Presentation for the live market board. The existing live engine owns quotes,
   authentication, purchase validation, settlement and account actions. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SubwayMarketUI = api;
})(typeof window === 'undefined' ? globalThis : window, function () {
  'use strict';

  const sides = ['YES', 'NO'];
  const colors = { YES: '#71d8a8', NO: '#ef9298' };
  const secondsLeft = (row, now) => Math.max(0, Math.ceil((Date.parse(row.lock_at) - now) / 1000));
  const lockLabel = (row, now) => {
    const seconds = secondsLeft(row, now);
    return seconds ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : 'Closed';
  };
  const closingMarket = (rows, now, canTrade) => rows.filter(row => secondsLeft(row, now) > 0 && canTrade(row))
    .sort((a, b) => Date.parse(a.lock_at) - Date.parse(b.lock_at))[0] || null;

  function createHistory(limit = 120) {
    const markets = new Map();
    return {
      record(rows, now = Date.now()) {
        for (const [id, market] of markets) if (market.expires + 30 * 60000 < now) markets.delete(id);
        for (const row of rows) {
          const yes = row.quotes?.YES, no = row.quotes?.NO;
          if (!yes || !no || !sides.every(side => Number.isFinite(row.quotes[side].ask_ppm))) continue;
          // Only record quotes that are valid when observed. The API does not expose prior quotes.
          if (sides.some(side => Date.parse(row.quotes[side].quote_expires_at) <= now)) continue;
          const market = markets.get(row.market_id) || { expires: Date.parse(row.lock_at), points: [] };
          const last = market.points.at(-1), key = `${yes.quote_id}/${no.quote_id}`;
          if (last?.key !== key) {
            market.points.push({ key, time: now, YES: yes.ask_ppm / 10000, NO: no.ask_ppm / 10000 });
            if (market.points.length > limit) market.points.shift();
          }
          market.expires = Date.parse(row.lock_at);
          markets.set(row.market_id, market);
        }
      },
      get(id) { return markets.get(id)?.points || []; }
    };
  }

  function create({ safe, fmt, badge, routeColors, time }) {
    const history = createHistory();
    const chartState = new WeakMap();
    const chartWindow = new ResizeObserver(entries => {
      for (const entry of entries) if (entry.target.isConnected) draw(entry.target);
      else chartWindow.unobserve(entry.target);
    });
    const clock = at => new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit', timeZone: 'America/New_York' });

    function chartMarkup(row) {
      return `<div class="lr-chart" data-quote-chart="${safe(row.market_id)}"><div class="lr-chart-heading"><strong>Price history</strong><span>Observed this session</span></div><div class="lr-chart-plot"><canvas aria-label="YES and NO quoted prices over time" role="img"></canvas><div class="lr-chart-tooltip" hidden></div></div><div class="lr-chart-legend"><span class="lr-legend-yes"><i></i> YES <b data-chart-price="YES">${fmt(row.quotes.YES.ask_ppm)}</b></span><span class="lr-legend-no"><i></i> NO <b data-chart-price="NO">${fmt(row.quotes.NO.ask_ppm)}</b></span><span class="lr-chart-note" data-chart-note></span></div></div>`;
    }

    function draw(canvas, point = null) {
      const chart = canvas.closest('[data-quote-chart]');
      if (!chart) return;
      const points = history.get(chart.dataset.quoteChart), width = canvas.clientWidth, height = canvas.clientHeight;
      if (!width || !height) return;
      const scale = window.devicePixelRatio || 1, left = 7, right = 39, top = 12, bottom = 24;
      canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
      const ctx = canvas.getContext('2d'); ctx.scale(scale, scale);
      const last = points.at(-1), first = points[0];
      const minTime = first?.time || 0, spread = Math.max(1, (last?.time || 0) - minTime);
      const x = item => points.length < 2 ? width - right : left + (width - right - left) * (item.time - minTime) / spread;
      const y = price => top + (height - top - bottom) * (1 - price / 100);
      ctx.font = '11px Instrument Sans, Arial, sans-serif'; ctx.textBaseline = 'middle';
      for (const price of [0, 25, 50, 75, 100]) {
        ctx.strokeStyle = '#ffffff13'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(left, y(price)); ctx.lineTo(width - right, y(price)); ctx.stroke();
        ctx.fillStyle = '#a2a8b2'; ctx.fillText(`${price}%`, width - right + 6, y(price));
      }
      if (!last) return;
      for (const side of sides) {
        ctx.strokeStyle = colors[side]; ctx.lineWidth = 2.1; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.beginPath();
        points.forEach((item, index) => index ? ctx.lineTo(x(item), y(item[side])) : ctx.moveTo(x(item), y(item[side]))); ctx.stroke();
        const current = point || last;
        ctx.fillStyle = colors[side]; ctx.beginPath(); ctx.arc(x(current), y(current[side]), 3.6, 0, Math.PI * 2); ctx.fill();
      }
      if (point) { ctx.strokeStyle = '#ffffff55'; ctx.lineWidth = 1; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(x(point), top); ctx.lineTo(x(point), height - bottom); ctx.stroke(); ctx.setLineDash([]); }
      ctx.fillStyle = '#a2a8b2'; ctx.textBaseline = 'alphabetic';
      if (points.length > 1) ctx.fillText(clock(first.time), left, height - 4);
      ctx.textAlign = 'right'; ctx.fillText(clock(last.time), width - right, height - 4);
      chartState.set(canvas, { points, x, y, width, lastKey: last.key });
    }

    function syncChart(chart, row) {
      if (!chart || !row) return;
      const canvas = chart.querySelector('canvas'), tooltip = chart.querySelector('.lr-chart-tooltip');
      for (const side of sides) chart.querySelector(`[data-chart-price="${side}"]`).textContent = fmt(row.quotes[side].ask_ppm);
      const points = history.get(row.market_id);
      chart.querySelector('[data-chart-note]').textContent = points.length < 2 ? 'Waiting for the next quote' : `${points.length} quote updates · ET`;
      const prev = chartState.get(canvas);
      if (!prev || prev.points.length !== points.length || prev.lastKey !== points.at(-1)?.key) {
        draw(canvas);
        if (chartState.has(canvas)) chartState.get(canvas).lastKey = points.at(-1)?.key;
      }
      if (!canvas.onpointermove) {
        chartWindow.observe(canvas);
        canvas.onpointermove = event => {
          const data = chartState.get(canvas); if (!data?.points.length) return;
          const relativeX = event.clientX - canvas.getBoundingClientRect().left;
          const selected = data.points.reduce((best, item) => Math.abs(data.x(item) - relativeX) < Math.abs(data.x(best) - relativeX) ? item : best);
          draw(canvas, selected);
          tooltip.textContent = `${clock(selected.time)} · YES ${selected.YES.toFixed(1)}% · NO ${selected.NO.toFixed(1)}%`;
          tooltip.hidden = false;
          tooltip.style.left = `${Math.max(0, Math.min(data.width - tooltip.offsetWidth - 5, data.x(selected) - 85))}px`;
        };
        canvas.onpointerleave = () => { tooltip.hidden = true; draw(canvas); };
      }
    }

    const freshLabel = (row, now, canTrade) => !canTrade(row) ? 'Updating odds' : secondsLeft(row, now) <= 120 ? 'Closing soon' : 'Live';
    function setStatus(el, row, now, canTrade) {
      const status = freshLabel(row, now, canTrade);
      const className = `lr-status ${status === 'Live' ? 'is-live' : status === 'Closing soon' ? 'is-closing' : 'is-updating'}`;
      if (el.className !== className) el.className = className;
      if (el.querySelector('span').textContent !== status) el.querySelector('span').textContent = status;
    }
    function prices() { return `<div class="card-side-buttons">${sides.map(side => `<button type="button" class="pricebtn ${side === 'NO' ? 'no' : ''}" data-lr-pick="${side}">${side === 'YES' ? 'Yes' : 'No'} <b></b></button>`).join('')}</div>`; }
    function updatePrices(card, row, canTrade) {
      for (const button of card.querySelectorAll('[data-lr-pick]')) {
        const side = button.dataset.lrPick, label = fmt(row.quotes[side].ask_ppm);
        const value = button.querySelector('b');
        if (value.textContent && value.textContent !== label && !matchMedia('(prefers-reduced-motion: reduce)').matches) value.animate([{ opacity: .45, transform: 'translateY(3px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.25,1)' });
        if (value.textContent !== label) { value.textContent = label; button.setAttribute('aria-label', `${side} ${label}, ${row.station}`); }
        button.disabled = !canTrade(row);
      }
    }
    function wireCard(card, id, open) {
      card.addEventListener('click', event => { if (!event.target.closest('button:disabled')) open(id, event.target.closest('[data-lr-pick]')?.dataset.lrPick || null); });
      card.addEventListener('pointermove', event => {
        if (event.pointerType !== 'mouse') return;
        const rect = card.getBoundingClientRect(); card.style.setProperty('--pointer-x', `${event.clientX - rect.left}px`); card.style.setProperty('--pointer-y', `${event.clientY - rect.top}px`);
      });
    }

    function renderBoard(host, featuredHost, { rows, now, canTrade, open, featured = true }) {
      if (!host) return;
      host.classList.remove('cards'); host.classList.add('lr-board');
      if (!host.querySelector('#boardMore')) host.innerHTML = '<div class="cards lr-market-grid" id="boardMore"></div><div id="boardEmpty" class="empty"><h3>No Trains on This Track</h3><p>Checking for live markets...</p></div>';
      const grid = host.querySelector('#boardMore'), sorted = [...rows].sort((a,b) => Date.parse(a.lock_at) - Date.parse(b.lock_at) || a.market_id.localeCompare(b.market_id));
      const liveIds = new Set(sorted.map(row => row.market_id));
      for (const card of [...grid.children]) if (!liveIds.has(card.dataset.market)) card.remove();
      const existing = new Map([...grid.children].map(card => [card.dataset.market, card]));
      for (const [index, row] of sorted.entries()) {
        let card = existing.get(row.market_id);
        if (!card) {
          card = document.createElement('article'); card.className = 'market-card lr-card'; card.dataset.market = row.market_id;
          card.style.setProperty('--route', routeColors[row.route] || '#657181');
          card.innerHTML = `<div class="lr-card-top"><span class="lr-status"><i></i><span></span></span><span class="lr-clock"></span></div><div class="lr-card-title">${badge(row.route,'small')}<button type="button" class="lr-title"></button></div><div class="lr-card-meta"></div>${prices()}`;
          wireCard(card, row.market_id, open);
          card.classList.add('lr-card-enter'); card.addEventListener('animationend', () => card.classList.remove('lr-card-enter'), { once: true });
        }
        card.querySelector('.lr-title').textContent = row.question; card.querySelector('.lr-title').disabled = !canTrade(row);
        card.querySelector('.lr-card-meta').textContent = [row.direction, row.type].filter(Boolean).join(' · ');
        card.querySelector('.lr-clock').textContent = `${secondsLeft(row, now) ? 'Locks in ' : ''}${lockLabel(row, now)}`;
        setStatus(card.querySelector('.lr-status'), row, now, canTrade); updatePrices(card, row, canTrade);
        if (grid.children[index] !== card) grid.insertBefore(card, grid.children[index] || null);
      }
      host.querySelector('#boardEmpty').hidden = !!sorted.length;
      if (!featuredHost) return;
      const row = featured ? closingMarket(sorted, now, canTrade) || sorted.find(item => secondsLeft(item, now) > 0) : null;
      featuredHost.hidden = !row;
      if (!row) { featuredHost.replaceChildren(); return; }
      let hero = featuredHost.firstElementChild;
      if (hero?.dataset.market !== row.market_id) {
        featuredHost.innerHTML = `<article class="lr-spotlight" data-market="${safe(row.market_id)}" style="--route:${routeColors[row.route] || '#657181'}"><div class="lr-spotlight-copy"><div class="lr-spotlight-status"><span class="lr-status"><i></i><span></span></span><strong data-hero-lock></strong></div><div class="lr-spotlight-title">${badge(row.route)}<div><p data-hero-meta></p><button class="lr-title" type="button"></button></div></div><div class="lr-spotlight-quote"><strong data-hero-price></strong><span>YES price</span><span class="lr-deadline" data-hero-deadline></span></div>${prices()}</div>${chartMarkup(row)}</article>`;
        hero = featuredHost.firstElementChild; wireCard(hero, row.market_id, open);
      }
      hero.querySelector('.lr-title').textContent = row.question;
      hero.querySelector('[data-hero-lock]').textContent = `Locks in ${lockLabel(row, now)}`;
      hero.querySelector('[data-hero-meta]').textContent = [row.direction, row.type].filter(Boolean).join(' · ');
      hero.querySelector('[data-hero-price]').textContent = fmt(row.quotes.YES.ask_ppm);
      hero.querySelector('[data-hero-deadline]').textContent = row.outcome_deadline ? `Arrive by ${time(row.outcome_deadline)} ET` : '';
      setStatus(hero.querySelector('.lr-status'), row, now, canTrade); updatePrices(hero, row, canTrade); syncChart(hero.querySelector('.lr-chart'), row);
    }

    function decorateDetail(host, row) {
      const modal = host.querySelector('section.modal[aria-label="Market details"]');
      if (!modal) return;
      modal.classList.add('lr-market-detail');
      const layout = document.createElement('div'); layout.className = 'lr-detail-layout';
      const market = document.createElement('section'); market.className = 'lr-detail-market';
      const ticket = document.createElement('section'); ticket.className = 'lr-detail-ticket';
      ticket.innerHTML = '<h2>Prediction ticket</h2>';
      for (const child of [...modal.children]) {
        if (child.classList.contains('modal-head')) continue;
        if (child.classList.contains('market-line')) { market.append(child); market.insertAdjacentHTML('beforeend',chartMarkup(row)); }
        else if (child.matches('.stats-booth, .market-rules')) market.append(child);
        else ticket.append(child);
      }
      layout.append(market,ticket); modal.append(layout);
      ticket.querySelectorAll('[data-side],[data-gside]').forEach(button => button.setAttribute('aria-pressed', String(button.classList.contains('selected'))));
      syncChart(market.querySelector('.lr-chart'), row);
    }

    function showReward(message) {
      document.querySelector('.lr-reward-toast')?.remove();
      const notice = document.createElement('div'); notice.className = 'lr-reward-toast'; notice.setAttribute('role','status');
      notice.innerHTML = `<span class="nyc-coin" aria-hidden="true"><small>N</small><b>Y</b><small>C</small></span><strong>${safe(message)}</strong>`;
      document.body.append(notice); setTimeout(() => notice.remove(), 2300);
    }

    return { record: (rows, now) => history.record(rows, now), renderBoard, decorateDetail, showReward,
      syncDetail: (host, row) => syncChart(host?.querySelector('.lr-chart'), row) };
  }
  return { create, createHistory, closingMarket, lockLabel, secondsLeft };
});
