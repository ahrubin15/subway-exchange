/* Presentation for the live market board. The existing live engine owns quotes,
   authentication, purchase validation, settlement and account actions. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SubwayMarketUI = api;
})(typeof window === 'undefined' ? globalThis : window, function () {
  'use strict';

  const sides = ['YES', 'NO'];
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

  // What to do with a punched ticket when its quote may have expired: 'wait' for the next one, 'buy' at the agreed price
  // or better, or 'ask' the player first because the price went up.
  function quoteAction(agreedPpm, quote, now) {
    if (!quote || !Number.isInteger(quote.ask_ppm) || !(Date.parse(quote.quote_expires_at) > now)) return 'wait';
    return quote.ask_ppm <= agreedPpm ? 'buy' : 'ask';
  }

  function create({ safe, fmt, badge, routeColors, time, lineScores }) {
    const marketContext = typeof window === 'undefined' ? null : window.SubwayMarketContext?.create({ safe, lineScores });
    const carousels = new WeakMap();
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
      // The whole card opens the market, so its name is plain text. Enter does the same from the keyboard.
      card.tabIndex = 0; card.setAttribute('role', 'group');
      card.addEventListener('click', event => { if (!event.target.closest('button:disabled')) open(id, event.target.closest('[data-lr-pick]')?.dataset.lrPick || null); });
      card.addEventListener('keydown', event => { if (event.key === 'Enter' && event.target === card) { event.preventDefault(); open(id, null); } });
    }

    function marketTitle(title, row) {
      const short = row.station && Number.isFinite(Date.parse(row.outcome_deadline)) ? row.station : row.question;
      if (title.dataset.question !== row.question || title.dataset.station !== short) {
        title.dataset.question = row.question; title.dataset.station = short;
        title.closest('[data-market]').setAttribute('aria-label', 'Open ' + row.question);
        title.innerHTML = `<span class="lr-question-long">${safe(row.question)}</span><span class="lr-question-short" aria-hidden="true">${safe(short)}</span>`;
      }
    }

    function syncHero(panel, row, now, canTrade, open) {
      let hero = panel.firstElementChild;
      if (hero?.dataset.market !== row.market_id) {
        panel.innerHTML = `<article class="lr-spotlight" data-market="${safe(row.market_id)}" style="--route:${routeColors[row.route] || '#657181'}"><div class="lr-spotlight-copy"><div class="lr-spotlight-status"><span class="lr-status"><i></i><span></span></span><strong data-hero-lock></strong></div><div class="lr-spotlight-title">${badge(row.route)}<div><p data-hero-meta></p><div class="lr-title"></div></div></div></div><div class="lr-spotlight-trade"><div class="lr-spotlight-quote"><strong data-hero-price></strong><span>YES price</span><span class="lr-deadline" data-hero-deadline></span></div>${prices()}</div></article>`;
        hero = panel.firstElementChild; wireCard(hero, row.market_id, open);
      }
      marketTitle(hero.querySelector('.lr-title'), row);
      hero.querySelector('[data-hero-lock]').textContent = `Locks in ${lockLabel(row, now)}`;
      hero.querySelector('[data-hero-meta]').textContent = [row.direction, row.type].filter(Boolean).join(' · ');
      hero.querySelector('[data-hero-price]').textContent = fmt(row.quotes.YES.ask_ppm);
      hero.querySelector('[data-hero-deadline]').textContent = row.outcome_deadline ? `Arrive by ${time(row.outcome_deadline)} ET` : '';
      setStatus(hero.querySelector('.lr-status'), row, now, canTrade); updatePrices(hero, row, canTrade);
    }

    // The featured row is a native scroll-snap strip, so touch swipes, trackpads and shift-scroll all work. Dragging with
    // a mouse is added on top. The dots show the place in the row and can be tapped.
    const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ROTATE_MS = 9000;
    const panelLeft = (view, panel) => panel.offsetLeft - (view.viewport.clientWidth - panel.offsetWidth) / 2;
    const panelFor = (view, route) => [...view.viewport.children].find(panel => panel.dataset.route === route);
    function goTo(view, route, smooth = true) {
      const panel = panelFor(view, route);
      if (panel) view.viewport.scrollTo({ left: panelLeft(view, panel), behavior: smooth && !reducedMotion() ? 'smooth' : 'instant' });
    }
    function markDots(view) {
      view.dots.querySelectorAll('button').forEach(dot => {
        const on = dot.dataset.route === view.route;
        if (on) dot.setAttribute('aria-current', 'true'); else dot.removeAttribute('aria-current');
      });
    }
    function readPosition(view) {
      const { viewport } = view;
      if (!viewport.clientWidth) return;
      let best = null, distance = Infinity;
      for (const panel of viewport.children) {
        const away = Math.abs(panelLeft(view, panel) - viewport.scrollLeft);
        if (away < distance) { best = panel; distance = away; }
      }
      if (best && best.dataset.route !== view.route) { view.route = best.dataset.route; markDots(view); }
    }
    const resting = view => !view.held && !view.dragging && Date.now() - view.scrolledAt > 250;

    function syncCarousel(view) {
      const { pool, viewport, dots, now, canTrade, open } = view;
      const order = pool.map(row => row.route), shown = [...viewport.children].map(panel => panel.dataset.route);
      if (order.join() !== shown.join()) {
        if (!resting(view)) return; // never move the row under someone's finger
        const place = Math.max(0, shown.indexOf(view.route));
        const existing = new Map([...viewport.children].map(panel => [panel.dataset.route, panel]));
        for (const [route, panel] of existing) if (!order.includes(route)) panel.remove();
        order.forEach((route, i) => {
          let panel = existing.get(route);
          if (!panel) { panel = document.createElement('div'); panel.className = 'lr-carousel-panel'; panel.dataset.route = route; }
          if (viewport.children[i] !== panel) viewport.insertBefore(panel, viewport.children[i] || null);
        });
        if (!order.includes(view.route)) view.route = order[Math.min(place, order.length - 1)];
        dots.innerHTML = order.map((route, i) => `<button type="button" data-route="${safe(route)}" aria-label="Featured market ${i + 1} of ${order.length}, line ${safe(route)}"></button>`).join('');
        dots.hidden = order.length < 2;
        view.host.classList.toggle('lr-carousel-single', order.length === 1);
        markDots(view);
      }
      for (const row of pool) syncHero(panelFor(view, row.route), row, now, canTrade, open);
      // Hold the current market in place when the row changes size or comes back into view.
      const current = panelFor(view, view.route);
      if (viewport.clientWidth && resting(view) && Math.abs(panelLeft(view, current) - viewport.scrollLeft) > 2) goTo(view, view.route, false);
    }

    function wireCarousel(view) {
      const { viewport, dots } = view;
      const taken = () => { view.rotate = false; }; // once someone moves the row themselves, it stops turning on its own
      let drag = null, suppressUntil = 0;
      viewport.addEventListener('scroll', () => { view.scrolledAt = Date.now(); readPosition(view); }, { passive: true });
      viewport.addEventListener('touchstart', () => { view.held = true; taken(); }, { passive: true });
      for (const type of ['touchend', 'touchcancel']) viewport.addEventListener(type, () => { view.held = false; view.scrolledAt = Date.now(); }, { passive: true });
      viewport.addEventListener('wheel', event => { if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) taken(); }, { passive: true });
      viewport.addEventListener('dragstart', event => event.preventDefault());
      viewport.addEventListener('pointerdown', event => {
        if (event.pointerType !== 'mouse' || event.button !== 0 || view.pool.length < 2) return;
        drag = { id: event.pointerId, x: event.clientX, left: viewport.scrollLeft, route: view.route, moved: 0 };
      });
      viewport.addEventListener('pointermove', event => {
        if (!drag || drag.id !== event.pointerId) return;
        drag.moved = event.clientX - drag.x;
        if (!view.dragging) {
          if (Math.abs(drag.moved) < 8) return;
          view.dragging = true; taken(); viewport.classList.add('is-dragging');
          try { viewport.setPointerCapture(event.pointerId); } catch {}
        }
        viewport.scrollLeft = drag.left - drag.moved;
      });
      function release(event) {
        if (!drag || drag.id !== event.pointerId) return;
        const { moved, route } = drag; drag = null;
        if (!view.dragging) return;
        view.dragging = false; suppressUntil = Date.now() + 300;
        const order = view.pool.map(row => row.route), from = order.indexOf(route);
        // A short, clear drag moves one card. A long one lands on whichever card is nearest.
        const target = view.route !== route ? view.route : Math.abs(moved) >= 44 ? order[Math.min(order.length - 1, Math.max(0, from + (moved < 0 ? 1 : -1)))] : route;
        view.scrolledAt = Date.now(); goTo(view, target);
        setTimeout(() => viewport.classList.remove('is-dragging'), reducedMotion() ? 0 : 450);
      }
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) viewport.addEventListener(type, release);
      viewport.addEventListener('click', event => {
        const panel = event.target.closest('.lr-carousel-panel');
        const peek = panel && panel.dataset.route !== view.route && event.detail > 0;
        if (Date.now() >= suppressUntil && !peek) return;
        event.preventDefault(); event.stopPropagation();
        if (peek && Date.now() >= suppressUntil) { taken(); goTo(view, panel.dataset.route); }
      }, true);
      dots.addEventListener('click', event => { const dot = event.target.closest('button'); if (dot) { taken(); goTo(view, dot.dataset.route); } });
    }

    function renderCarousel(host, rows, now, canTrade, open, featured) {
      if (!host) return;
      const pool = featured ? featuredRoutes(rows, now, canTrade) : [];
      host.hidden = !pool.length;
      if (!pool.length) return;
      let view = carousels.get(host);
      if (!view) {
        host.classList.add('lr-carousel'); host.setAttribute('aria-label', 'Featured subway markets');
        host.innerHTML = '<div class="lr-carousel-viewport"></div><div class="lr-carousel-dots" role="group" aria-label="Choose a featured market"></div>';
        view = { host, viewport: host.querySelector('.lr-carousel-viewport'), dots: host.querySelector('.lr-carousel-dots'), route: pool[0].route, rotate: !reducedMotion(), held: false, dragging: false, scrolledAt: 0, nextAt: Date.now() + ROTATE_MS };
        carousels.set(host, view);
        wireCarousel(view);
      }
      Object.assign(view, { pool, now, canTrade, open });
      syncCarousel(view);
      if (!view.rotate || pool.length < 2 || Date.now() < view.nextAt) return;
      view.nextAt = Date.now() + ROTATE_MS;
      const reading = (matchMedia('(hover:hover) and (pointer:fine)').matches && host.matches(':hover')) || host.contains(document.activeElement);
      if (reading || !resting(view) || document.hidden || document.body.classList.contains('modal-open')) return;
      const order = pool.map(row => row.route);
      goTo(view, order[wrap(order.indexOf(view.route) + 1, order.length)]);
    }

    function renderBoard(host, featuredHost, { rows, now, canTrade, open, featured = true, featuredRows = rows, commute = null }) {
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
          card.innerHTML = `<div class="lr-card-top"><span class="lr-status"><i></i><span></span></span><span class="lr-clock"></span></div><div class="lr-card-title">${badge(row.route,'small')}<div class="lr-title"></div></div><div class="lr-card-meta"></div><div class="lr-card-deadline"><span>Arrive by</span><strong></strong></div>${prices()}`;
          wireCard(card, row.market_id, open);
          card.classList.add('lr-card-enter'); card.addEventListener('animationend', () => card.classList.remove('lr-card-enter'), { once: true });
        }
        const title = card.querySelector('.lr-title');
        marketTitle(title,row);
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
      renderCarousel(featuredHost,featuredRows,now,canTrade,open,featured && !commute);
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
        if(!stop){label.textContent=available?'No train reported on this stretch':'Live train position unavailable';return;}
        const station=stop.querySelector('span').textContent;
        const state=position.older?(position.status===1?'last reported at':'last reported toward'):['arriving at','at','toward'][position.status];
        label.textContent=`Live data · ${position.service} train ${state} ${station}`;
      });
    }

    // legs: [{ available, rows, why, dates, lately }], worded by next-trains.js. Runs every second, so it only redraws changes.
    function updateNextTrains(map,legs){
      let explained=false; // one full explanation per commute; the other legs only need their dates
      map.querySelectorAll('.commute-next-trains').forEach((section,index)=>{
        const {available,rows,why,dates}=legs[index],full=!!why&&!explained;
        if(why)explained=true;
        const signature=JSON.stringify([available,rows,why,dates,full]);
        if(section.dataset.signature===signature)return;
        section.dataset.signature=signature;
        section.querySelector('ol').innerHTML=rows.map(row=>`<li>${badge(row.route,'small')}<div><small>${safe(row.label)}</small> <strong>${safe(row.value)}${row.unit?` <span>${safe(row.unit)}</span>`:''}</strong></div>${row.unconfirmed?'<em>Not confirmed yet</em>':row.percent?`<b>${safe(row.percent)}<span class="sr-only"> right within 2 minutes</span></b>`:''}</li>`).join('');
        section.classList.toggle('has-percent',!!why);
        const status=section.querySelector('p[role="status"]');
        status.textContent=rows.length?'':available?'No trains listed for this trip right now':'Arrival times unavailable';
        status.hidden=!!rows.length;
        section.querySelector('.commute-unconfirmed').textContent=rows.some(row=>row.unconfirmed)?'No train assigned yet, so it may not come.':'';
        const note=section.querySelector('.commute-why');
        if(note)note.innerHTML=!why?'':full?`<b>${safe(why.percent)} means:</b> ${safe(why.text)} Based on ${safe(dates)}.`:`Based on ${safe(dates)}.`;
      });
      const more=map.querySelector('.commute-accuracy');
      if(!more)return;
      const stations=[...map.querySelectorAll('.commute-stops')].map(strip=>strip.querySelector('.commute-stop span').textContent);
      const part=(name,{percent,dates})=>`<b>${safe(percent)}</b> ${name} (${safe(dates)})`;
      const html=legs.map(({lately},index)=>lately?`<li>${badge(lately.route,'small')}<span>Lately, ${safe(lately.away)} away: ${[lately.station&&part('at '+safe(stations[index]),lately.station),lately.line&&part(`on the whole ${safe(lately.route)} line`,lately.line)].filter(Boolean).join(', ')}</span></li>`:'').join('');
      const list=more.querySelector('ul');
      if(list.dataset.html!==html){list.dataset.html=html;list.innerHTML=html;}
    }

    function enhanceCommuteMap(map, reveal) {
      const resize = new ResizeObserver(entries => entries.forEach(({target})=>{
        shareRows(target);
        updateEdges(target);
        const marker=commuteMarkers.get(target);
        if(marker)placeCommuteTrain(target,marker.position);
      }));
      // When the stops need several rows, share them out evenly instead of leaving one alone on the last row.
      function shareRows(strip) {
        const stops=strip.querySelectorAll('.commute-stop').length,most=Math.max(1,Math.floor((strip.clientWidth-20)/91));
        strip.style.setProperty('--columns',Math.max(Math.ceil(stops/Math.ceil(stops/most)),Math.min(4,most)));
      }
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
        shareRows(strip);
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

    // The ticket popup holds the market, its odds and the Token amounts. Everything else waits behind one link.
    function decorateDetail(host, row) {
      const modal = host.querySelector('section.modal[aria-label="Market details"]');
      if (!modal) return;
      modal.classList.add('lr-market-detail');
      const extras = [...modal.querySelectorAll('.stats-booth,.market-rules')];
      modal.querySelectorAll('[data-side],[data-gside]').forEach(button => button.setAttribute('aria-pressed', String(button.classList.contains('selected'))));
      const more = document.createElement('details'); more.className = 'lr-ticket-more';
      more.innerHTML = '<summary>Line history and alerts</summary>';
      extras.forEach(extra => extra.remove());
      more.addEventListener('toggle', () => {
        if (!more.open || more.querySelector('.lr-market-context')) return;
        marketContext?.mount(more, row); more.append(...extras);
      });
      modal.append(more);
    }

    function showReward(message) {
      document.querySelector('.lr-reward-toast')?.remove();
      const notice = document.createElement('div'); notice.className = 'lr-reward-toast'; notice.setAttribute('role','status');
      notice.innerHTML = `<span class="nyc-coin" aria-hidden="true"><small>N</small><b>Y</b><small>C</small></span><strong>${safe(message)}</strong>`;
      document.body.append(notice); setTimeout(() => notice.remove(), 2300);
    }

    return { renderBoard, decorateDetail, showReward, enhanceCommuteMap, focusCommuteStop, updateCommuteTrains, updateNextTrains,
      syncDetail(host,row){
        marketContext?.refresh(host?.querySelector('.lr-market-context'));
      } };
  }
  return { create, quoteAction, closingMarket, featuredRoutes, wrap, lockLabel, secondsLeft };
});
