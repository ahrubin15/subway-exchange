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
  // One market per line: the next to close that still leaves time to bet. The market already on show (shown: line -> id)
  // stays until it is about to close, so a card never turns into a different market just as someone taps it.
  const FEATURED_MIN_SECONDS = 20;
  function featuredRoutes(rows, now, canTrade, shown = new Map()) {
    const byRoute = new Map();
    const score = row => (canTrade(row) ? 4 : 0) + (secondsLeft(row, now) >= FEATURED_MIN_SECONDS ? 2 : 0) + (shown.get(row.route) === row.market_id ? 1 : 0);
    for (const row of rows.filter(item => secondsLeft(item, now) > 0).sort((a,b) => Date.parse(a.lock_at) - Date.parse(b.lock_at))) {
      const prior = byRoute.get(row.route);
      if (!prior || score(row) > score(prior)) byRoute.set(row.route, row);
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
        // Still tappable while the odds update: the ticket opens with this side and shows the new price when it arrives.
        button.classList.toggle('is-updating', !canTrade(row));
      }
    }
    function wireCard(card, id, open) {
      // The whole card opens the market, so its name is plain text. Enter does the same from the keyboard.
      card.tabIndex = 0; card.setAttribute('role', 'group');
      card.addEventListener('click', event => open(id, event.target.closest('[data-lr-pick]')?.dataset.lrPick || null));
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

    function syncHeroes(view) {
      const { pool, now, canTrade, open } = view;
      for (const row of pool) {
        const panel = panelFor(view, row.route);
        if (!panel) continue;
        // A press on a card that is swapped out before the finger lifts would be lost.
        const swap = panel.firstElementChild && panel.firstElementChild.dataset.market !== row.market_id;
        if (!swap || resting(view)) syncHero(panel, row, now, canTrade, open);
      }
    }

    function syncCarousel(view) {
      const { pool, viewport, dots } = view;
      const order = pool.map(row => row.route), shown = [...viewport.children].map(panel => panel.dataset.route);
      if (order.join() !== shown.join()) {
        // Never move the row under someone's finger, but keep the cards already in it up to date.
        if (!resting(view)) return syncHeroes(view);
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
      syncHeroes(view);
      // Hold the current market in place when the row changes size or comes back into view.
      const current = panelFor(view, view.route);
      if (viewport.clientWidth && resting(view) && Math.abs(panelLeft(view, current) - viewport.scrollLeft) > 2) goTo(view, view.route, false);
    }

    function wireCarousel(view) {
      const { viewport, dots } = view;
      const taken = () => { view.rotate = false; }; // once someone moves the row themselves, it stops turning on its own
      let drag = null, suppressUntil = 0;
      viewport.addEventListener('scroll', () => { view.scrolledAt = Date.now(); readPosition(view); }, { passive: true });
      const letGo = () => { view.held = false; view.scrolledAt = Date.now(); };
      viewport.addEventListener('touchstart', event => {
        view.held = true; taken();
        // Listen on the touched element itself: if it leaves the page mid-touch, its touchend never reaches the row.
        for (const type of ['touchend', 'touchcancel']) event.target.addEventListener(type, letGo, { passive: true, once: true });
      }, { passive: true });
      viewport.addEventListener('wheel', event => { if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) taken(); }, { passive: true });
      viewport.addEventListener('dragstart', event => event.preventDefault());
      viewport.addEventListener('pointerdown', event => {
        if (event.pointerType !== 'mouse' || event.button !== 0) return;
        view.held = true;
        for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, letGo, { once: true });
        if (view.pool.length < 2) return;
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
        // The end of a mouse drag is not a tap. Any real tap opens the market, including one peeking in from the side.
        if (Date.now() < suppressUntil) { event.preventDefault(); event.stopPropagation(); return; }
        const panel = event.target.closest('.lr-carousel-panel');
        if (panel && panel.dataset.route !== view.route) { taken(); goTo(view, panel.dataset.route); }
      }, true);
      dots.addEventListener('click', event => { const dot = event.target.closest('button'); if (dot) { taken(); goTo(view, dot.dataset.route); } });
    }

    function renderCarousel(host, rows, now, canTrade, open, featured) {
      if (!host) return;
      let view = carousels.get(host);
      const shown = new Map([...(view?.viewport.children || [])].map(panel => [panel.dataset.route, panel.firstElementChild?.dataset.market]));
      const pool = featured ? featuredRoutes(rows, now, canTrade, shown) : [];
      host.hidden = !pool.length;
      if (!pool.length) return;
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
    // Each train on the commute has its own marker: the first belongs to the first leg, and so on.
    // A silver subway car seen from the side, nose to the right. CSS turns it around on rows that run back.
    const trainCar=route=>`<svg viewBox="0 0 38 20"><path d="M4 1h25q4 0 5.7 5L37 14v2.5A2.5 2.5 0 0 1 34.5 19H4a2.5 2.5 0 0 1-2.5-2.5v-13A2.5 2.5 0 0 1 4 1Z" fill="#d9dee6" stroke="#fff" stroke-width="1.4"/><path d="M2.2 13.8h34V16H2.2Z" fill="var(--train)"/><path d="M3.8 4.5h4.4v5.5H3.8zM23.6 4.5h4.2v5.5h-4.2zM29.5 4.5q2.5.5 3.5 5.5h-3.5z" fill="#27303d"/><circle cx="34.3" cy="11.7" r="1.2" fill="#ffd34d"/></svg><b>${safe(route)}</b>`;

    // How far a moving train is from its last station to the next, from 0 to 1. The MTA gives an arrival time, not a place.
    function trainProgress({status,seen,due},now=Date.now()){
      if(!due)return status===0?.8:.5;
      const done=1-(due-now)/Math.max(due-seen,120000);
      return Math.max(status===0?.8:.15,Math.min(.85,done));
    }

    // Puts every train on the line: over the station it is stopped at, or part of the way to the next one.
    function placeCommuteTrains(strip,slide=false) {
      const trains=commuteMarkers.get(strip),stops=[...strip.querySelectorAll('.commute-stop')];
      if(!trains?.size||!strip.clientWidth)return;
      const spot=stop=>({x:stop.offsetLeft+stop.offsetWidth/2,y:stop.offsetTop+4,back:stop.classList.contains('runs-back'),side:(stop.classList.contains('runs-back')?-1:1)*stop.offsetWidth*.36});
      const rows=new Map();
      for(const train of trains.values()){
        const {at,start,position}=train;let x,y,back;
        if(position.status===1)({x,y,back}=spot(stops[at]));
        else{
          const way=start+trainProgress(position)*(at-start),i=Math.floor(way),part=way-i,to=spot(stops[i+1]),from=i<0?null:spot(stops[i]);
          if(from?.y===to.y){x=from.x+(to.x-from.x)*part;({y,back}=to);}
          else if(from&&part<.5){x=from.x+from.side*part*2;({y,back}=from);}
          else{x=to.x-to.side*(from?(1-part)*2:1-part);({y,back}=to);}
        }
        rows.set(y,[...(rows.get(y)||[]),{train,x,back}]);
      }
      const gap=Math.min(24,stops[0].offsetWidth*.27);
      for(const [y,row] of rows){
        // Trains that would cover each other spread out side by side, in order.
        const groups=[];
        for(const item of row.sort((a,b)=>a.x-b.x)){
          groups.push({items:[item],x:item.x});
          for(let n=groups.length;n>1&&groups[n-1].x-groups[n-2].x<(groups[n-1].items.length+groups[n-2].items.length)/2*gap;n--){
            const last=groups.pop(),items=[...groups[n-2].items,...last.items];
            groups[n-2]={items,x:items.reduce((sum,{x})=>sum+x,0)/items.length};
          }
        }
        for(const {items,x} of groups)items.forEach(({train,back},i)=>{
          // The whole group stays inside the card, so trains at the edge don't pile up.
          const wide=(items.length-1)*gap+38,left=Math.max(0,Math.min(strip.clientWidth-wide,x-wide/2))+i*gap,{el,y:oldY}=train;
          // Glide along a row. A change of row just appears.
          el.style.transition=slide&&oldY===y&&!reduceCommuteMotion()?'transform 1s linear':'none';
          el.style.transform=`translate3d(${left.toFixed(1)}px,${y}px,0)`;
          // Overlapping trains stack so that each one's letter stays in view.
          el.classList.toggle('runs-back',back);el.style.zIndex=2+(back?items.length-i:i);
          train.y=y;
        });
      }
    }
    function moveCommuteTrains(map){placeCommuteTrains(map.querySelector('.commute-stops'),true);}

    // legs: [{ available, trains }], with every train that is on that part of the trip.
    function updateCommuteTrains(map,legs){
      const strip=map.querySelector('.commute-stops'),stops=[...strip.querySelectorAll('.commute-stop')];
      const old=commuteMarkers.get(strip)||new Map(),now=new Map(),words=[];
      legs.forEach(({trains},leg)=>trains.forEach(position=>{
        const find=id=>stops.findIndex(stop=>stop.dataset.stops.split(' ').includes(`${leg}:${id}`));
        const at=find(position.stop),stopped=position.status===1,from=position.from?find(position.from):-1;
        // Before a transfer the line belongs to the other train, so this one shows once it reaches the station.
        if(at<0||(stops[at].dataset.leg!==String(leg)&&!stopped))return;
        const key=`${leg}/${position.id}`,el=old.get(key)?.el||document.createElement('span');
        if(!el.isConnected){
          el.className='commute-train';el.setAttribute('aria-hidden','true');el.innerHTML=trainCar(position.route);
          el.style.setProperty('--train',routeColors[position.route]||'#3e526a');el.style.setProperty('--ink',/^[NQRW]$/.test(position.route)?'#15181d':'#fff');
          strip.append(el);
        }
        el.classList.toggle('is-older',position.older);
        now.set(key,{el,at,start:from>=0&&from<at?from:at-1,position,y:old.get(key)?.y});
        words.push(`${position.service} train ${position.older?'last reported ':''}${stopped?'at':'heading to'} ${stops[at].querySelector('span').textContent}`);
      }));
      old.forEach(({el},key)=>{if(!now.has(key))el.remove();});
      commuteMarkers.set(strip,now);
      placeCommuteTrains(strip,true);
      const count=map.querySelector('.commute-count'),html=`${now.size?`${now.size} train${now.size===1?'':'s'}`:'No trains'} on your route right now${words.length?`<span class="sr-only">: ${safe(words.join(', '))}</span>`:''}`;
      count.hidden=!legs.some(leg=>leg.available);
      if(count.dataset.html!==html){count.dataset.html=html;count.innerHTML=html;}
    }

    const unconfirmedNote=rows=>!rows.length?'':rows.length>1?'The dotted times aren\u2019t confirmed yet, so those trains may not come.':
      `The ${rows[0].unit?`${rows[0].value} ${rows[0].unit} train`:'train due now'} isn\u2019t confirmed yet, so it may not come.`;

    // legs: [{ available, rows, why, dates, lately }], worded by next-trains.js. Runs every second, so it only redraws changes.
    function updateNextTrains(map,legs){
      let explained=false; // one full explanation per commute; the other legs only need their dates
      map.querySelectorAll('.commute-next-trains').forEach((section,index)=>{
        const {available,rows,why,dates}=legs[index],full=!!why&&!explained;
        if(why)explained=true;
        const signature=JSON.stringify([available,rows,why,dates,full]);
        if(section.dataset.signature===signature)return;
        section.dataset.signature=signature;
        section.querySelector('ol').innerHTML=rows.map(row=>`<li${row.unconfirmed?' class="is-unconfirmed"':''}>${badge(row.route,'small')}<span class="sr-only">${safe(row.label)} </span><strong>${safe(row.value)}${row.unit?` <span>${safe(row.unit)}</span>`:''}</strong>${row.unconfirmed?'<span class="sr-only">, not confirmed yet</span>':row.percent?`<b>${safe(row.percent)}<span class="sr-only"> right within 2 minutes</span></b>`:''}</li>`).join('');
        section.classList.toggle('has-percent',!!why);
        const status=section.querySelector('p[role="status"]');
        status.textContent=rows.length?'':available?'No trains listed for this trip right now':'Arrival times unavailable';
        status.hidden=!!rows.length;
        section.querySelector('.commute-unconfirmed').textContent=unconfirmedNote(rows.filter(row=>row.unconfirmed));
        const note=section.querySelector('.commute-why');
        if(note)note.innerHTML=!why?'':full?`<b>${safe(why.percent)} means:</b> ${safe(why.text)} Based on ${safe(dates)}.`:`Based on ${safe(dates)}.`;
      });
      const more=map.querySelector('.commute-accuracy');
      if(!more)return;
      const stations=[...map.querySelectorAll('.commute-next-trains')].map(section=>section.dataset.station);
      const part=(name,{percent,dates})=>`<b>${safe(percent)}</b> ${name} (${safe(dates)})`;
      const html=legs.map(({lately},index)=>lately?`<li>${badge(lately.route,'small')}<span>Lately, ${safe(lately.away)} away: ${[lately.station&&part('at '+safe(stations[index]),lately.station),lately.line&&part(`on the whole ${safe(lately.route)} line`,lately.line)].filter(Boolean).join(', ')}</span></li>`:'').join('');
      const list=more.querySelector('ul');
      if(list.dataset.html!==html){list.dataset.html=html;list.innerHTML=html;}
    }

    // Lays the stops out like a snake: left to right, around the bend, then right to left, so nothing scrolls sideways.
    function layOutStops(strip) {
      const stops = [...strip.querySelectorAll('.commute-stop')], width = strip.clientWidth;
      if (!width) return;
      const columns = Math.max(2, Math.min(stops.length, Math.floor(width / (width < 600 ? 78 : 112))));
      strip.style.gridTemplateColumns = `repeat(${columns},minmax(0,1fr))`;
      stops.forEach((stop, i) => {
        const row = Math.floor(i / columns), back = row % 2 === 1;
        stop.style.gridRow = row + 1; stop.style.gridColumn = (back ? columns - 1 - i % columns : i % columns) + 1;
        stop.classList.toggle('runs-back', back);
      });
      const at = stops.map(stop => [stop.offsetLeft + stop.offsetWidth / 2, stop.offsetTop + 14]);
      const reach = stops[0].offsetWidth / 2 - 1, r = 12;
      // One path per train, so the color changes at the transfer.
      const paths = [...strip.querySelectorAll('.commute-line path')].map(() => '');
      for (let i = 1; i < at.length; i++) {
        const [x, y] = at[i], [px, py] = at[i - 1], leg = stops[i].dataset.leg;
        paths[leg] ||= `M${at[i - 1]}`;
        if (y === py) { paths[leg] += `H${x}`; continue; }
        const side = Math.floor((i - 1) / columns) % 2 ? -1 : 1, edge = px + side * reach, sweep = side > 0 ? 1 : 0;
        paths[leg] += `H${edge - side * r}A${r} ${r} 0 0 ${sweep} ${edge} ${py + r}V${y - r}A${r} ${r} 0 0 ${sweep} ${edge - side * r} ${y}H${x}`;
      }
      strip.querySelectorAll('.commute-line path').forEach((line, leg) => { if (line.getAttribute('d') !== paths[leg]) line.setAttribute('d', paths[leg]); });
    }

    function enhanceCommuteMap(map, reveal) {
      const resize = new ResizeObserver(entries => entries.forEach(({target})=>{
        layOutStops(target);
        placeCommuteTrains(target);
      }));
      for (const strip of map.querySelectorAll('.commute-stops')) { layOutStops(strip); resize.observe(strip); }
      map.querySelector('.commute-foot a').onclick = event => {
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

    return { renderBoard, decorateDetail, showReward, enhanceCommuteMap, updateCommuteTrains,moveCommuteTrains, updateNextTrains,
      syncDetail(host,row){
        marketContext?.refresh(host?.querySelector('.lr-market-context'));
      } };
  }
  return { create, quoteAction, closingMarket, featuredRoutes, wrap, lockLabel, secondsLeft };
});
