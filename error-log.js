/* Private error logging. Riders never see it, and it must never slow or break the page.
   What is logged, how to read it and how to turn it off: docs/error-logging.md */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { try { api.start(root); } catch {} }
})(typeof window === 'undefined' ? globalThis : window, function () {
  'use strict';
  const ENDPOINT = 'https://jxymdjkzbjntfbbyjdfa.supabase.co/functions/v1/site-log';
  const FREEZE_MS = 2000, TICK_MS = 500, STALE_MS = 90000, NO_ODDS_MS = 10000;
  const MAX_EVENTS = 30, MAX_BATCH = 10, SEND_MS = 5000, REPEAT_MS = 60000;

  // Remove anything that could identify a rider. The server function applies the same rules again.
  function clean(value) {
    return String(value ?? '').slice(0, 2000)
      .replace(/\b(reading|setting|evaluating) '([\w$.]{1,60})'/g, '$1 $2')
      .replace(/"[^"]*"|“[^”]*”|`[^`]*`/g, '[text]')
      .replace(/(^|[^\w])'[^']*'/g, '$1[text]')
      .replace(/(https?:\/\/[^\s?#)]+)[?#][^\s)]*/gi, '$1')
      .replace(/[?#][\w%.-]+=[^\s)]*/g, '')
      .replace(/[^\s@]+@[^\s@]+/g, '[email]')
      .replace(/\b(bearer|password|token|secret|apikey)\b\s*[:=]?\s*[^\s]*\d[^\s]*/gi, '$1 [removed]')
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '[id]')
      .replace(/-?\d{1,3}\.\d{3,}/g, '[number]')
      .replace(/(?=[\w.-]*\d)[\w.-]{24,}/g, '[id]')
      .replace(/\d{6,}/g, '[number]')
      .replace(/\s+/g, ' ').trim().slice(0, 200);
  }

  function browserOf(ua) {
    for (const [name, pattern] of [['Edge',/Edg(?:e|A|iOS)?\/(\d+)/],['Samsung Internet',/SamsungBrowser\/(\d+)/],['Opera',/OPR\/(\d+)/],['Firefox',/(?:Firefox|FxiOS)\/(\d+)/],['Chrome',/(?:Chrome|CriOS)\/(\d+)/],['Safari',/Version\/(\d+).*Safari/]]) {
      const found = pattern.exec(ua);
      if (found) return name + ' ' + found[1];
    }
    return 'Other';
  }
  function deviceOf(ua, touchPoints = 0) {
    const kind = /iPad|Tablet/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1) || (/Android/.test(ua) && !/Mobile/.test(ua)) ? 'tablet' : /Mobi|iPhone/.test(ua) ? 'phone' : 'desktop';
    const system = /iPhone|iPad/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : 'other';
    return kind + ', ' + system;
  }
  // "live-preview.js:120", or "page:300" for a script inside the page. Never the full address.
  function placeOf(text, line) {
    const found = /([\w.-]+\.m?js)(?:\?[^\s:)]*)?(?::(\d+))?/.exec(String(text || ''));
    if (found) return found[1] + (line || found[2] ? ':' + (line || found[2]) : '');
    return line ? 'page:' + line : '';
  }

  /* Groups repeats. An event is sent at once, then its repeats are added up and sent after 1, 5, 25... minutes. */
  function createQueue({ now = Date.now } = {}) {
    const groups = new Map();
    let sent = 0;
    return {
      add(event) {
        const key = event.type + '|' + event.page + '|' + event.message, time = now();
        let group = groups.get(key);
        if (!group) {
          if (groups.size >= MAX_EVENTS) return false;
          group = { event, count: 0, seconds: 0, due: time, sends: 0 };
          groups.set(key, group);
        }
        if (!group.count) group.time = time;
        group.count++;
        group.seconds = Math.max(group.seconds, event.seconds || 0);
        return true;
      },
      take(all = false) {
        const batch = [], time = now();
        for (const group of groups.values()) {
          if (batch.length >= MAX_BATCH || sent >= MAX_EVENTS) break;
          if (!group.count || (!all && group.due > time)) continue;
          batch.push({ ...group.event, time: new Date(group.time).toISOString(), count: group.count, ...(group.seconds ? { seconds: Math.round(group.seconds * 10) / 10 } : {}) });
          group.count = group.seconds = 0;
          group.due = time + REPEAT_MS * 5 ** group.sends++;
          sent++;
        }
        return batch;
      },
      // When the next group is due, or null if nothing is waiting or the cap for this visit is reached.
      nextDue() {
        const waiting = [...groups.values()].filter(group => group.count);
        return waiting.length && sent < MAX_EVENTS ? Math.min(...waiting.map(group => group.due)) : null;
      },
    };
  }

  /* Told about every attempt to load the market list. Attempts stop when the board is hidden or closed, so a
     long pause between them starts the clock again instead of counting as an outage. */
  function createBoardWatch(report, { now = Date.now } = {}) {
    let last = 0, since = 0, loadedAt = 0, expiry = 0, noOdds = false, stale = false;
    return function board(ok, rows) {
      const time = now();
      if (time - last > 30000) { since = time; noOdds = stale = false; }
      last = time;
      if (ok) {
        loadedAt = time;
        expiry = Math.max(0, ...(rows || []).filter(row => Date.parse(row.lock_at) > time)
          .map(row => Math.min(Date.parse(row.quotes.YES.quote_expires_at), Date.parse(row.quotes.NO.quote_expires_at))).filter(Number.isFinite));
      }
      const withoutOdds = time - Math.max(expiry, since), age = time - Math.max(loadedAt, since);
      if (withoutOdds <= 0) noOdds = false;
      else if (withoutOdds > NO_ODDS_MS && !noOdds) { noOdds = true; report('odds_missing', 'No usable odds on the board', withoutOdds / 1000); }
      if (ok) stale = false;
      else if (age > STALE_MS && !stale) { stale = true; report('data_stale', 'Market list has not loaded', age / 1000); }
    };
  }

  function start(win) {
    const doc = win.document, tag = doc.currentScript, host = win.location.hostname;
    if (tag?.dataset.enabled !== 'true') return;
    const live = host === 'subwayexchange.com' || host === 'www.subwayexchange.com';
    const local = ['localhost','127.0.0.1'].includes(host) && new URLSearchParams(win.location.search).get('sxlog') === '1';
    if (!live && !local) return;
    const endpoint = live ? ENDPOINT : win.location.origin + '/site-log';
    const nativeFetch = win.fetch, queue = createQueue(), ua = win.navigator.userAgent;
    const browser = browserOf(ua), device = deviceOf(ua, win.navigator.maxTouchPoints);
    let timer = null, failures = 0, off = false, leaving = false;

    // The version is the ?v= label already used on the main script, so there is nothing extra to update.
    const version = () => /[?&]v=([\w.-]{1,40})/.exec(doc.querySelector('script[src*="live-preview.js"]')?.getAttribute('src') || '')?.[1] || 'unknown';
    function page() {
      const path = /^\/(?:[\w-]+\.html)?$/.test(win.location.pathname) ? win.location.pathname : '/other';
      if (new URLSearchParams(win.location.search).has('market')) return path + ' (market)';
      const tab = doc.querySelector('.lr-header-nav [aria-current="page"]')?.dataset.lrTab;
      return tab ? path + ' (' + tab + ')' : path;
    }
    function schedule() {
      const due = off || timer ? null : queue.nextDue();
      if (due !== null) timer = setTimeout(() => { timer = null; send(); }, Math.max(SEND_MS, due - Date.now()));
    }
    function send(all) {
      if (off) return;
      try {
        const events = queue.take(all);
        if (!events.length) return schedule();
        // text/plain avoids a second "may I send this?" request. keepalive lets it finish after the page closes.
        nativeFetch.call(win, endpoint, { method: 'POST', keepalive: true, credentials: 'omit', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ sent: Date.now(), version: version(), browser, device, events }) })
          .then(response => { if (response.status === 410) off = true; else if (!response.ok) throw 0; failures = 0; })
          .catch(() => { if (++failures >= 2) off = true; });
        schedule();
      } catch { off = true; }
    }
    function log(type, message, seconds) {
      try {
        if (off) return;
        const text = clean(message);
        if (text && queue.add({ type, page: page(), message: text, seconds: Number(seconds) || 0 })) schedule();
      } catch {}
    }

    win.addEventListener('error', event => {
      try {
        if (event.target && event.target !== win) {
          const source = event.target.tagName === 'SCRIPT' ? event.target.src : event.target.tagName === 'LINK' ? event.target.href : '';
          if (source) log('request_failed', 'Could not load ' + source.split(/[?#]/)[0].split('/').pop());
          return;
        }
        if (/^(?!https?:)[\w-]+:\/\//.test(event.filename || '') || /^ResizeObserver loop/.test(event.message || '')) return;
        log('error', [event.message || 'Unknown error', placeOf(event.filename, event.lineno)].filter(Boolean).join(' at '));
      } catch {}
    }, true);
    win.addEventListener('unhandledrejection', event => {
      try {
        const reason = event.reason;
        if (reason?.name === 'AbortError' || /-extension:\/\//.test(reason?.stack || '')) return;
        // Only real errors have a message meant for developers. Anything else could hold a rider's data.
        const text = reason instanceof Error || reason instanceof win.DOMException ? reason.name + ': ' + reason.message : 'Rejected with ' + (reason === null ? 'null' : typeof reason);
        log('unhandled_rejection', [text, placeOf(reason?.stack)].filter(Boolean).join(' at '));
      } catch {}
    });

    // Watch data requests. The page gets back exactly what the browser returned.
    function describe(input, init) {
      const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, win.location.href);
      return { url, name: (init?.method || input?.method || 'GET').toUpperCase() + ' ' + url.host + decodeURIComponent(url.pathname) };
    }
    win.fetch = function (input, init) {
      const began = Date.now(), result = nativeFetch.apply(this === undefined ? win : this, arguments);
      try {
        const { url, name } = describe(input, init);
        result.then(response => {
          // A wrong password is not a fault.
          if (response.status < 400 || (url.pathname.startsWith('/auth/') && response.status < 500 && response.status !== 429)) return;
          log('request_failed', name + ' returned ' + response.status);
        }, error => {
          const seconds = (Date.now() - began) / 1000, stopped = error?.name === 'AbortError';
          // The page cancels its own requests after 8 or 12 seconds. A quicker cancel was on purpose.
          if (doc.hidden || win.navigator.onLine === false || (stopped && seconds < 7.5)) return;
          // Closing the page also ends requests, so wait a moment to see whether that is what happened.
          setTimeout(() => { if (!leaving) log('request_failed', name + (stopped ? ' timed out' : ' could not connect'), seconds); }, 500);
        }).catch(() => {});
      } catch {}
      return result;
    };

    const freeze = ms => log('freeze', 'Page was blocked', ms / 1000);
    if (win.PerformanceObserver?.supportedEntryTypes?.includes('longtask')) {
      new win.PerformanceObserver(list => { for (const entry of list.getEntries()) if (entry.duration > FREEZE_MS) freeze(entry.duration); }).observe({ type: 'longtask', buffered: true });
    } else {
      // Safari and Firefox: a timer that runs late means the page was blocked. Over a minute means the device slept.
      let last = Date.now();
      setInterval(() => { const time = Date.now(), late = time - last - TICK_MS; last = time; if (!doc.hidden && late > FREEZE_MS && late < 60000) freeze(late); }, TICK_MS);
      doc.addEventListener('visibilitychange', () => { last = Date.now(); });
    }

    win.addEventListener('pagehide', () => { leaving = true; send(true); });
    win.addEventListener('pageshow', () => { leaving = false; });
    const board = createBoardWatch(log);
    win.sxLog = Object.freeze({
      board(ok, rows) { try { board(ok, rows); } catch {} },
      // feedTime is the MTA's own timestamp for the feed, in milliseconds.
      trains(feed, feedTime) {
        const age = Date.now() - feedTime;
        if (!Number.isFinite(feedTime) || feedTime <= 0) log('data_missing', 'Train feed ' + feed + ' has no time');
        else if (age > STALE_MS) log('data_stale', 'Train feed ' + feed + ' is old', age / 1000);
      },
      problem(type, message) { log(type, message); },
    });
  }
  return { clean, browserOf, deviceOf, placeOf, createQueue, createBoardWatch, start, MAX_EVENTS };
});
