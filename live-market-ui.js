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
  const wrap = (index, size) => ((index % size) + size) % size;
  function featuredRoutes(rows, now, canTrade) {
    const byRoute = new Map();
    for (const row of rows.filter(item => secondsLeft(item, now) > 0).sort((a,b) => Date.parse(a.lock_at) - Date.parse(b.lock_at))) {
      const prior = byRoute.get(row.route);
      if (!prior || (!canTrade(prior) && canTrade(row))) byRoute.set(row.route, row);
    }
    return [...byRoute.values()].sort((a,b) => a.route.localeCompare(b.route, 'en', { numeric: true }));
  }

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

  function sampleHistory(marketId, firstQuote) {
    let seed = 2166136261;
    for (const character of marketId) seed = Math.imul(seed ^ character.codePointAt(0), 16777619);
    const next = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    const midpoint = (firstQuote.YES + 100 - firstQuote.NO) / 2;
    const scale = Math.min(13, 3 + Math.min(midpoint, 100 - midpoint) * .34);
    const range = scale * 1.45;
    const price = value => Math.round(Math.max(.1, Math.min(99.9, value)) * 10) / 10;
    let time = firstQuote.time, move = 0, drift = 0, spread = 0;
    const points = Array.from({ length: 42 }, (_, index) => {
      time -= 2000 + Math.round(next() * 7600);
      if (index % 6 === 0) drift = (next() - .5) * scale * .58;
      const activity = next();
      if (activity > .19) {
        const change = drift + (next() - .5) * scale * (activity > .87 ? .9 : .55) - move * .1;
        move = Math.max(-range, Math.min(range, move + Math.max(-5, Math.min(5, change))));
        spread = (next() - .5) * .6;
      }
      return { key: `sample-${index}`, time, YES: price(firstQuote.YES + move + spread), NO: price(firstQuote.NO - move + spread), simulated: true };
    });
    return points.reverse();
  }

  function create({ safe, fmt, badge, routeColors, time, simulateHistory = false }) {
    const history = createHistory();
    const marketContext = typeof window === 'undefined' ? null : window.SubwayMarketContext?.create({ safe });
    const samples = new WeakMap();
    const chartState = new WeakMap();
    const carousels = new WeakMap();
    const chartWindow = new ResizeObserver(entries => {
      for (const entry of entries) if (entry.target.isConnected) draw(entry.target);
      else chartWindow.unobserve(entry.target);
    });
    const clock = at => new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit', timeZone: 'America/New_York' });

    function chartPoints(marketId) {
      const observed = history.get(marketId), first = observed[0];
      if (!simulateHistory || !first) return observed;
      if (!samples.has(first)) samples.set(first, sampleHistory(marketId, first));
      return [...samples.get(first), ...observed];
    }

    function chartMarkup(row) {
      const source = simulateHistory ? 'Simulated history' : 'Observed this session';
      const description = simulateHistory ? 'Simulated YES and NO price history with observed quotes at the end' : 'YES and NO quoted prices over time';
      return `<div class="lr-chart" data-quote-chart="${safe(row.market_id)}"><div class="lr-chart-heading"><strong>Price history</strong><span${simulateHistory ? ' class="lr-chart-simulated"' : ''}>${source}</span></div><div class="lr-chart-plot"><canvas aria-label="${description}" role="img"></canvas><div class="lr-chart-tooltip" hidden></div></div><div class="lr-chart-legend"><span class="lr-legend-yes"><i></i> YES <b data-chart-price="YES">${fmt(row.quotes.YES.ask_ppm)}</b></span><span class="lr-legend-no"><i></i> NO <b data-chart-price="NO">${fmt(row.quotes.NO.ask_ppm)}</b></span><span class="lr-chart-note" data-chart-note></span></div></div>`;
    }

    function draw(canvas, point = null) {
      const chart = canvas.closest('[data-quote-chart]');
      if (!chart) return;
      const points = chartPoints(chart.dataset.quoteChart), width = canvas.clientWidth, height = canvas.clientHeight;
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
      const firstObserved = points.findIndex(item => !item.simulated);
      const sample = firstObserved > 0 ? points.slice(0, firstObserved + 1) : [];
      const observed = sample.length ? points.slice(firstObserved) : points;
      function trace(series, side, stepped) {
        ctx.beginPath();
        ctx.moveTo(x(series[0]), y(series[0][side]));
        for (let index = 1; index < series.length; index++) {
          const item = series[index];
          if (stepped) ctx.lineTo(x(item), y(series[index - 1][side]));
          ctx.lineTo(x(item), y(item[side]));
        }
      }
      for (const side of sides) {
        ctx.strokeStyle = colors[side]; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        if (sample.length) {
          const baseline = height - bottom;
          const fill = ctx.createLinearGradient(0, top, 0, baseline);
          fill.addColorStop(0, `${colors[side]}23`); fill.addColorStop(1, `${colors[side]}04`);
          trace(sample, side, true);
          ctx.lineTo(x(sample.at(-1)), baseline); ctx.lineTo(x(sample[0]), baseline); ctx.closePath();
          ctx.fillStyle = fill; ctx.fill();
          ctx.lineWidth = 1.65; ctx.globalAlpha = .84;
          trace(sample, side, true); ctx.stroke();
          ctx.globalAlpha = 1;
        }
        ctx.lineWidth = 2.1;
        trace(observed, side, simulateHistory); ctx.stroke();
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
      const points = chartPoints(row.market_id);
      chart.querySelector('[data-chart-note]').textContent = simulateHistory && points.length ? 'Latest quotes · ET' : points.length < 2 ? 'Waiting for the next quote' : `${points.length} quote updates · ET`;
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
          const label = simulateHistory ? (selected.simulated ? 'Simulated · ' : 'Observed · ') : '';
          tooltip.textContent = `${label}${clock(selected.time)} · YES ${selected.YES.toFixed(1)}% · NO ${selected.NO.toFixed(1)}%`;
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
      card.addEventListener('click', event => { if (!event.target.closest('a[href],button:disabled')) open(id, event.target.closest('[data-lr-pick]')?.dataset.lrPick || null); });
      card.addEventListener('pointermove', event => {
        if (event.pointerType !== 'mouse') return;
        const rect = card.getBoundingClientRect(); card.style.setProperty('--pointer-x', `${event.clientX - rect.left}px`); card.style.setProperty('--pointer-y', `${event.clientY - rect.top}px`);
      });
    }

    function marketTitle(button, row) {
      const short = row.station && Number.isFinite(Date.parse(row.outcome_deadline)) ? row.station : row.question;
      if (button.dataset.question !== row.question || button.dataset.station !== short) {
        button.dataset.question = row.question; button.dataset.station = short;
        button.setAttribute('aria-label', row.question);
        button.innerHTML = `<span class="lr-question-long">${safe(row.question)}</span><span class="lr-question-short" aria-hidden="true">${safe(short)}</span>`;
      }
    }

    function syncHero(panel, row, now, canTrade, open) {
      let hero = panel.firstElementChild;
      if (hero?.dataset.market !== row.market_id) {
        panel.innerHTML = `<article class="lr-spotlight" data-market="${safe(row.market_id)}" style="--route:${routeColors[row.route] || '#657181'}"><div class="lr-spotlight-copy"><div class="lr-spotlight-status"><span class="lr-status"><i></i><span></span></span><strong data-hero-lock></strong></div><div class="lr-spotlight-title">${badge(row.route)}<div><p data-hero-meta></p><button class="lr-title" type="button"></button></div></div><div class="lr-spotlight-quote"><strong data-hero-price></strong><span>YES price</span><span class="lr-deadline" data-hero-deadline></span></div>${prices()}</div>${chartMarkup(row)}</article>`;
        hero = panel.firstElementChild; wireCard(hero, row.market_id, open);
      }
      marketTitle(hero.querySelector('.lr-title'), row);
      hero.querySelector('.lr-title').disabled = !canTrade(row);
      hero.querySelector('[data-hero-lock]').textContent = `Locks in ${lockLabel(row, now)}`;
      hero.querySelector('[data-hero-meta]').textContent = [row.direction, row.type].filter(Boolean).join(' · ');
      hero.querySelector('[data-hero-price]').textContent = fmt(row.quotes.YES.ask_ppm);
      hero.querySelector('[data-hero-deadline]').textContent = row.outcome_deadline ? `Arrive by ${time(row.outcome_deadline)} ET` : '';
      setStatus(hero.querySelector('.lr-status'), row, now, canTrade); updatePrices(hero, row, canTrade); syncChart(hero.querySelector('.lr-chart'), row);
    }

    function syncCarousel(view) {
      const { pool, host, track, panels, now, canTrade, open } = view;
      if (!pool.length) return;
      let index = pool.findIndex(row => row.route === view.route);
      if (index < 0) { const first = closingMarket(pool, now, canTrade) || pool[0]; index = pool.indexOf(first); view.route = first.route; }
      host.classList.toggle('lr-carousel-single', pool.length === 1);
      panels.forEach((panel, i) => {
        panel.hidden = pool.length === 1 && i !== 2;
        if (panel.hidden) return;
        panel.inert = i !== 2; panel.setAttribute('aria-hidden', String(i !== 2));
        syncHero(panel, pool[wrap(index + i - 2, pool.length)], now, canTrade, open);
      });
      const prev = pool[wrap(index - 1, pool.length)], next = pool[wrap(index + 1, pool.length)];
      const prevButton = host.querySelector('[data-carousel-step="-1"]'), nextButton = host.querySelector('[data-carousel-step="1"]');
      prevButton.hidden = nextButton.hidden = pool.length === 1;
      prevButton.setAttribute('aria-label', `Previous featured market · Line ${prev.route}`);
      nextButton.setAttribute('aria-label', `Next featured market · Line ${next.route}`);
      for (const [button,row] of [[prevButton,prev],[nextButton,next]]) {
        const marker=button.querySelector('.lr-peek-route');marker.textContent=row.route;marker.style.background=routeColors[row.route]||'#657181';
      }
      host.querySelector('.lr-carousel-position').textContent = `Line ${view.route} · ${index + 1} of ${pool.length}`;
      host.querySelector('.lr-carousel-controls').hidden = pool.length === 1;
      const pause = host.querySelector('[data-carousel-pause]');
      pause.textContent = view.paused ? 'Resume' : 'Pause'; pause.setAttribute('aria-label', view.paused ? 'Resume featured market rotation' : 'Pause featured market rotation');
    }

    function slideCarousel(view, direction, dragOffset = 0) {
      if (view.moving || view.pool.length < 2) return;
      const index = view.pool.findIndex(row => row.route === view.route);
      const nextRoute = view.pool[wrap(Math.max(0, index) + direction, view.pool.length)].route;
      view.nextAt = Date.now() + 9000;
      const finish = () => { view.track.style.removeProperty('transform'); view.moving = false; view.route = nextRoute; syncCarousel(view); };
      if (matchMedia('(prefers-reduced-motion: reduce)').matches || !view.track.isConnected) { finish(); return; }
      const track = view.track, start = track.getBoundingClientRect().left - track.parentElement.getBoundingClientRect().left, base = start - dragOffset;
      const step = view.panels[3].getBoundingClientRect().left - view.panels[2].getBoundingClientRect().left;
      if (!step) { finish(); return; }
      view.moving = true;
      const animation = track.animate([{ transform:`translateX(${start}px)` }, { transform:`translateX(${base - direction * step}px)` }], { duration:dragOffset?420:680, easing:'cubic-bezier(.24,.75,.24,1)', fill:'both' });
      animation.onfinish = () => { finish(); animation.cancel(); };
      animation.oncancel = () => { if (view.moving) finish(); };
    }

    function wireCarouselSwipe(view) {
      const viewport = view.host.querySelector('.lr-carousel-viewport');
      let gesture = null, suppressUntil = 0;
      viewport.addEventListener('pointerdown', event => {
        if (view.moving || view.pool.length < 2 || event.button !== 0 || (event.pointerType === 'mouse' && !matchMedia('(max-width: 750px)').matches)) return;
        const base = view.track.getBoundingClientRect().left - viewport.getBoundingClientRect().left;
        gesture = { id:event.pointerId, x:event.clientX, y:event.clientY, base, offset:0, horizontal:false };
        view.nextAt=Date.now()+9000;
      });
      viewport.addEventListener('pointermove', event => {
        if (!gesture || gesture.id !== event.pointerId) return;
        const dx=event.clientX-gesture.x, dy=event.clientY-gesture.y;
        if (!gesture.horizontal) {
          if (Math.abs(dy)>10 && Math.abs(dy)>Math.abs(dx)) { gesture=null; return; }
          if (Math.abs(dx)<12 || Math.abs(dx)<=Math.abs(dy)) return;
          gesture.horizontal=true; view.dragging=true;
          try { viewport.setPointerCapture(event.pointerId); } catch {}
        }
        gesture.offset=Math.max(-viewport.clientWidth*.62,Math.min(viewport.clientWidth*.62,dx));
        view.track.style.transform=`translateX(${gesture.base+gesture.offset}px)`;
      });
      function complete(event, cancelled=false) {
        if (!gesture || event.pointerId!==gesture.id) return;
        const current=gesture;gesture=null;view.dragging=false;
        if (!current.horizontal) return;
        suppressUntil=Date.now()+500;view.nextAt=Date.now()+9000;
        if (view.pool.length<2) { view.track.style.removeProperty('transform');syncCarousel(view);return; }
        if (!cancelled && Math.abs(current.offset)>=44) { slideCarousel(view,current.offset<0?1:-1,current.offset);return; }
        view.track.style.removeProperty('transform');
        if(matchMedia('(prefers-reduced-motion: reduce)').matches){syncCarousel(view);return;}
        view.moving=true;
        const animation=view.track.animate([{transform:`translateX(${current.base+current.offset}px)`},{transform:`translateX(${current.base}px)`}],{duration:210,easing:'cubic-bezier(.2,.75,.25,1)'});
        animation.onfinish=()=>{view.moving=false;syncCarousel(view);};animation.oncancel=animation.onfinish;
      }
      viewport.addEventListener('pointerup',event=>complete(event));
      viewport.addEventListener('pointercancel',event=>complete(event,true));
      viewport.addEventListener('lostpointercapture',event=>complete(event,true));
      viewport.addEventListener('click',event=>{if(Date.now()<suppressUntil){event.preventDefault();event.stopPropagation();}},true);
    }

    function renderCarousel(host, rows, now, canTrade, open, featured) {
      if (!host) return;
      const pool = featured ? featuredRoutes(rows, now, canTrade) : [];
      host.hidden = !pool.length;
      if (!pool.length) return;
      let view = carousels.get(host);
      if (!view) {
        host.classList.add('lr-carousel'); host.setAttribute('aria-label','Featured subway markets');
        host.innerHTML = `<div class="lr-carousel-viewport"><div class="lr-carousel-track">${Array.from({length:5},()=>'<div class="lr-carousel-panel"></div>').join('')}</div></div><div class="lr-carousel-controls"><button type="button" class="lr-carousel-arrow prev" data-carousel-step="-1"><small class="lr-peek-route" aria-hidden="true"></small><span aria-hidden="true">‹</span></button><div class="lr-carousel-center"><span class="lr-carousel-position"></span><button type="button" data-carousel-pause>Pause</button></div><button type="button" class="lr-carousel-arrow next" data-carousel-step="1"><small class="lr-peek-route" aria-hidden="true"></small><span aria-hidden="true">›</span></button></div>`;
        view = {host,track:host.querySelector('.lr-carousel-track'),panels:[...host.querySelectorAll('.lr-carousel-panel')],route:(closingMarket(pool,now,canTrade)||pool[0]).route,paused:matchMedia('(prefers-reduced-motion: reduce)').matches,moving:false,nextAt:Date.now()+9000};
        carousels.set(host,view);
        wireCarouselSwipe(view);
        host.querySelectorAll('[data-carousel-step]').forEach(button => button.onclick = () => slideCarousel(view, Number(button.dataset.carouselStep)));
        host.querySelector('[data-carousel-pause]').onclick = () => { view.paused = !view.paused; view.nextAt = Date.now()+9000; syncCarousel(view); };
      }
      Object.assign(view,{pool,now,canTrade,open});
      if (view.moving || view.dragging) return;
      syncCarousel(view);
      if (!view.paused && Date.now()>=view.nextAt && !document.hidden && !document.body.classList.contains('modal-open')) {
        if ((matchMedia('(hover:hover) and (pointer:fine)').matches && host.matches(':hover')) || host.contains(document.activeElement)) view.nextAt=Date.now()+9000;
        else slideCarousel(view,1);
      }
    }

    function renderBoard(host, featuredHost, { rows, now, canTrade, open, marketHref, openPage = open, featured = true, commute = null }) {
      if (!host) return;
      host.classList.remove('cards'); host.classList.add('lr-board');
      if (!host.querySelector('#boardMore')) host.innerHTML = '<div class="lr-commute-next" hidden><h2></h2><div class="lr-commute-next-card"></div></div><h2 class="lr-commute-more" hidden></h2><div class="cards lr-market-grid" id="boardMore"></div><div id="boardEmpty" class="empty"><h3>No Trains on This Track</h3><p>Checking for live markets...</p></div>';
      const grid = host.querySelector('#boardMore'), next = host.querySelector('.lr-commute-next'), nextCard = next.querySelector('.lr-commute-next-card');
      const sorted = [...rows].sort((a,b) => Date.parse(a.lock_at) - Date.parse(b.lock_at) || a.market_id.localeCompare(b.market_id));
      const upcoming = commute ? sorted.find(row => canTrade(row) && secondsLeft(row, now)) : null;
      const moreLabel = host.querySelector('.lr-commute-more');
      next.hidden = !upcoming;
      moreLabel.hidden = !commute || sorted.length <= Number(Boolean(upcoming));
      if (commute) {
        next.querySelector('h2').textContent = commute.next;
        moreLabel.textContent = upcoming ? commute.more : commute.all;
      }
      const liveIds = new Set(sorted.map(row => row.market_id));
      const existing = new Map();
      for (const card of [...grid.children, ...nextCard.children]) {
        if (liveIds.has(card.dataset.market)) existing.set(card.dataset.market, card);
        else card.remove();
      }
      let gridIndex = 0;
      for (const row of sorted) {
        let card = existing.get(row.market_id);
        if (!card) {
          card = document.createElement('article'); card.className = 'market-card lr-card'; card.dataset.market = row.market_id;
          card.style.setProperty('--route', routeColors[row.route] || '#657181');
          const title = marketHref ? `<a class="lr-title" href="${safe(marketHref(row.market_id))}"></a>` : '<button type="button" class="lr-title"></button>';
          card.innerHTML = `<div class="lr-card-top"><span class="lr-status"><i></i><span></span></span><span class="lr-clock"></span></div><div class="lr-card-title">${badge(row.route,'small')}${title}</div><div class="lr-card-meta"></div><div class="lr-card-deadline"><span>Arrive by</span><strong></strong></div>${prices()}`;
          wireCard(card, row.market_id, openPage);
          card.classList.add('lr-card-enter'); card.addEventListener('animationend', () => card.classList.remove('lr-card-enter'), { once: true });
        }
        const title = card.querySelector('.lr-title');
        marketTitle(title,row);
        if (!marketHref) title.disabled = !canTrade(row);
        card.querySelector('.lr-card-meta').textContent = [row.direction, row.type].filter(Boolean).join(' · ');
        const deadline=card.querySelector('.lr-card-deadline');deadline.hidden=!Number.isFinite(Date.parse(row.outcome_deadline));deadline.querySelector('strong').textContent=deadline.hidden?'':time(row.outcome_deadline)+' ET';
        card.querySelector('.lr-clock').textContent = `${secondsLeft(row, now) ? 'Locks in ' : ''}${lockLabel(row, now)}`;
        setStatus(card.querySelector('.lr-status'), row, now, canTrade); updatePrices(card, row, canTrade);
        if (row === upcoming) {
          if (nextCard.firstElementChild !== card) nextCard.prepend(card);
        } else {
          if (grid.children[gridIndex] !== card) grid.insertBefore(card, grid.children[gridIndex] || null);
          gridIndex++;
        }
      }
      host.querySelector('#boardEmpty').hidden = !!sorted.length;
      renderCarousel(featuredHost,sorted,now,canTrade,open,featured && !commute);
    }

    const reduceCommuteMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
    const commuteScrollBehavior = () => reduceCommuteMotion() ? 'auto' : 'smooth';

    const commuteMarkers = new WeakMap();
    function placeCommuteTrain(strip,position,slide=false) {
      const train=strip.querySelector('.commute-train'),previous=commuteMarkers.get(strip);
      const stop=position&&[...strip.querySelectorAll('.commute-stop')].find(item=>item.dataset.commuteKey.split(':')[2]===position.stop);
      if(previous?.stop!==stop)previous?.stop?.classList.remove('is-train-stop');
      train.classList.toggle('is-live',!!stop);
      if(!stop){commuteMarkers.delete(strip);return null;}
      stop.classList.add('is-train-stop');
      const x=stop.offsetLeft+stop.offsetWidth/2-(position.status===1?10:33),y=stop.offsetTop+11;
      const transform=`translate3d(${Math.max(0,x)}px,${y}px,0)`;
      if(train.style.transform!==transform){
        const from=getComputedStyle(train).transform;
        train.getAnimations().forEach(animation=>animation.cancel());
        train.style.transform=transform;
        if(slide&&previous?.position.id===position.id&&previous.y===y&&!reduceCommuteMotion()&&from!=='none'){
          train.animate([{transform:from},{transform}],{duration:540,easing:'cubic-bezier(.2,.75,.25,1)'});
        }
      }
      commuteMarkers.set(strip,{position,stop,y});
      return stop;
    }

    function updateCommuteTrains(map,legs){
      map.querySelectorAll('.commute-stops').forEach((strip,index)=>{
        const {position,available}=legs[index];
        const stop=placeCommuteTrain(strip,position,true);
        const status=strip.closest('.commute-leg').querySelector('.commute-train-status'),label=status.querySelector('span');
        status.querySelector('button').hidden=!stop;
        if(!stop){label.textContent=available?'No train reported on this leg':'Live train position unavailable';return;}
        const station=stop.querySelector('span').textContent;
        const state=position.older?(position.status===1?'last reported at':'last reported toward'):['arriving at','at','toward'][position.status];
        label.textContent=`MTA · ${position.service} train ${state} ${station}`;
      });
    }

    function enhanceCommuteMap(map, reveal) {
      const resize = new ResizeObserver(entries => entries.forEach(({target})=>{
        updateEdges(target);
        const marker=commuteMarkers.get(target);
        if(marker)placeCommuteTrain(target,marker.position);
      }));
      function updateEdges(strip) {
        const track = strip.closest('.commute-track');
        const controls = strip.closest('.commute-leg').querySelector('.commute-scroll-controls');
        const max = strip.scrollWidth - strip.clientWidth;
        const canScroll = max > 2 && strip.clientWidth > 0;
        const back = canScroll && strip.scrollLeft > 2;
        const forward = canScroll && strip.scrollLeft < max - 2;
        controls.hidden = !canScroll;
        controls.firstElementChild.setAttribute('aria-disabled', String(!back));
        controls.lastElementChild.setAttribute('aria-disabled', String(!forward));
        track.classList.toggle('can-scroll-back', back);
        track.classList.toggle('can-scroll-forward', forward);
      }
      for (const strip of map.querySelectorAll('.commute-stops')) {
        const leg=strip.closest('.commute-leg'),controls=leg.querySelector('.commute-scroll-controls');
        leg.querySelector('.commute-train-status button').onclick=()=>{
          const stop=commuteMarkers.get(strip)?.stop;
          if(!stop)return;
          if(strip.scrollWidth>strip.clientWidth+2)focusCommuteStop(stop);
          else stop.scrollIntoView({block:'nearest',behavior:commuteScrollBehavior()});
        };
        controls.onclick = event => {
          const step = event.target.closest('button[data-commute-scroll]');
          if (!step || step.getAttribute('aria-disabled') === 'true') return;
          strip.scrollBy({ left: Number(step.dataset.commuteScroll) * strip.clientWidth * .7, behavior: commuteScrollBehavior() });
        };
        strip.addEventListener('scroll', () => updateEdges(strip), { passive: true });
        updateEdges(strip);
        resize.observe(strip);
      }
      map.querySelector('.commute-selection a').onclick = event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const board = document.getElementById('liveCards');
        if (!board) return;
        event.preventDefault();
        board.tabIndex = -1;
        board.focus({ preventScroll: true });
        board.scrollIntoView({ block: 'start', behavior: commuteScrollBehavior() });
      };
      if (reveal) map.classList.add('commute-reveal');
      return () => resize.disconnect();
    }

    function focusCommuteStop(stop) {
      const strip = stop.closest('.commute-stops');
      if (strip.scrollWidth > strip.clientWidth + 2) {
        strip.scrollTo({ left: stop.offsetLeft + (stop.offsetWidth - strip.clientWidth) / 2, behavior: commuteScrollBehavior() });
      }
    }

    function decorateDetail(host, row, { focusTicket = false, page = false } = {}) {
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
      const back=modal.querySelector('.modal-close');
      if(back)back.innerHTML='<span class="lr-desktop-close" aria-hidden="true">×</span><span class="lr-mobile-back" aria-hidden="true">‹ Markets</span>';
      if (page) {
        modal.classList.remove('modal');
        modal.classList.add('lr-market-page-content');
        modal.removeAttribute('role');
        modal.removeAttribute('aria-modal');
        modal.querySelector('.modal-head')?.remove();
        host.querySelector('.backdrop')?.remove();
        const question = market.querySelector('.market-line h3');
        const heading = document.createElement('h1');
        heading.textContent = question.textContent;
        question.replaceWith(heading);
      }
      const action=ticket.querySelector('#gCta,#reviewPick'),status=ticket.querySelector('#gMsg,#liveQuoteStatus');
      if(action){
        const bar=document.createElement('div');bar.className='lr-detail-actionbar';bar.innerHTML='<span class="lr-mobile-ticket-summary" aria-live="off"></span>';
        if(status)bar.append(status);bar.append(action);ticket.insertBefore(bar,ticket.lastElementChild?.classList.contains('fineprint')?ticket.lastElementChild:null);
      }
      ticket.querySelectorAll('[data-side],[data-gside]').forEach(button => button.setAttribute('aria-pressed', String(button.classList.contains('selected'))));
      const context = marketContext?.mount(market,row);
      if(context){
        const notes=document.createElement('section');notes.className='lr-detail-market lr-market-context-area';
        notes.append(context,...market.querySelectorAll('.stats-booth,.market-rules'));
        layout.classList.add('has-market-context');
        layout.append(notes);
      }
      syncChart(market.querySelector('.lr-chart'), row);
      if(!page && focusTicket && matchMedia('(max-width: 750px)').matches){
        requestAnimationFrame(()=>{if(!modal.isConnected)return;ticket.querySelector('.selected[data-side],.selected[data-gside]')?.focus({preventScroll:true});modal.scrollTo({top:ticket.getBoundingClientRect().top-modal.getBoundingClientRect().top+modal.scrollTop-54,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});});
      }
    }

    function syncTicketSummary(host, side, stake) {
      const summary=host?.querySelector('.lr-mobile-ticket-summary');if(!summary)return;
      const label=side?`${side}${Number.isInteger(stake)&&stake>0?' · '+stake+' Tokens':''}`:'Choose a side';
      if(summary.textContent!==label)summary.textContent=label;
    }

    function showReward(message) {
      document.querySelector('.lr-reward-toast')?.remove();
      const notice = document.createElement('div'); notice.className = 'lr-reward-toast'; notice.setAttribute('role','status');
      notice.innerHTML = `<span class="nyc-coin" aria-hidden="true"><small>N</small><b>Y</b><small>C</small></span><strong>${safe(message)}</strong>`;
      document.body.append(notice); setTimeout(() => notice.remove(), 2300);
    }

    return { record: (rows, now) => history.record(rows, now), renderBoard, decorateDetail, showReward, syncTicketSummary, enhanceCommuteMap, focusCommuteStop, updateCommuteTrains,
      syncDetail(host,row){
        syncChart(host?.querySelector('.lr-chart'),row);
        marketContext?.refresh(host?.querySelector('.lr-market-context'));
      } };
  }
  return { create, createHistory, sampleHistory, closingMarket, featuredRoutes, wrap, lockLabel, secondsLeft };
});
