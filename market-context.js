/* Published MTA rider metrics, our own score for MTA arrival estimates, and active service alerts, shown alongside a market. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SubwayMarketContext = api;
})(typeof window === 'undefined' ? globalThis : window, function () {
  'use strict';

  const historyApi = 'https://data.ny.gov/resource/r7qk-6tcy.json';
  const historySource = 'https://data.ny.gov/Transportation/MTA-Subway-Customer-Journey-Focused-Metrics-Beginn/r7qk-6tcy';
  const alertApi = 'https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/camsys%2Fsubway-alerts.json';
  const alertSource = 'https://www.mta.info/alerts';
  const periodName = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const metrics = ['additional_platform_time', 'additional_train_time', 'customer_journey_time'];

  function serviceFor(row) {
    const route = String(row.route || '').toUpperCase(), stop = String(row.stop || '').replace(/[NS]$/, '');
    if (/^[67]X$/.test(route)) return { line: route[0], alerts: [route, route[0]] };
    if (route === 'J' || route === 'Z') return { line: 'JZ', alerts: [route, 'JZ'] };
    if (route === 'S') {
      if (/^90[12]$/.test(stop)) return { line: 'S 42nd', alerts: ['S','GS'] };
      if (/^S0[134]$/.test(stop) || stop === 'D26') return { line: 'S Fkln', alerts: ['S','FS'] };
      if (/^H\d+$/.test(stop)) return { line: 'S Rock', alerts: ['S','H'] };
    }
    return { line: /^[1-7ABCDEFGJLMNQRWZ]$/.test(route) ? route : '', alerts: [route] };
  }

  // Our score for a whole line, by month. Express trains count with their line. The shuttles have no score.
  const scoreLine = row => /^([1-7A-GJLMNQRWZ])X?$/.exec(String(row.route || '').toUpperCase())?.[1] || '';
  function readScores(rows) {
    const day = value => /^\d{4}-\d\d-\d\d$/.test(value);
    return (Array.isArray(rows) ? rows : [])
      .filter(row => typeof row?.pct_within_2_min === 'number' && row.pct_within_2_min >= 0 && row.pct_within_2_min <= 100 && day(row.first_day) && day(row.last_day))
      .map(row => ({ month:`${row.first_day.slice(0,7)}-01`, percent:Math.round(row.pct_within_2_min), first:row.first_day, last:row.last_day }))
      .sort((a,b) => b.month.localeCompare(a.month));
  }
  // The same month as the numbers above it when we have it, otherwise our newest.
  const pickScore = (scores, month) => scores.find(score => score.month === month) || scores[0] || null;

  function summarizeMonths(rows, line) {
    const months = new Map();
    for (const row of rows) {
      if (row.line !== line || !['peak','offpeak'].includes(row.period) || !/^\d{4}-(0[1-9]|1[0-2])-01(?:T|$)/.test(row.month)) continue;
      const riders = Number(row.num_passengers);
      const values = metrics.map(field => row[field] == null || row[field] === '' ? NaN : Number(row[field]));
      if (!Number.isFinite(riders) || riders <= 0 || values.some(value => !Number.isFinite(value)) || values[2] < 0 || values[2] > 1) continue;
      const month = row.month.slice(0,10), periods = months.get(month) || new Map();
      if (!periods.has(row.period)) periods.set(row.period, { riders, values });
      months.set(month, periods);
    }
    return [...months].sort(([a],[b]) => b.localeCompare(a)).slice(0,4).map(([month,periods]) => {
      const records = [...periods.values()], riders = records.reduce((sum,row) => sum + row.riders, 0);
      const [extraWait,extraRide,withinFive] = metrics.map((_,i) => records.reduce((sum,row) => sum + row.values[i] * row.riders,0) / riders);
      return { month, extraWait, extraRide, withinFive, periods:[...periods.keys()] };
    });
  }

  function alertsForService(feed, routes, now) {
    const timestamp = Number(feed?.header?.timestamp) * 1000;
    if (!Number.isFinite(timestamp) || Math.abs(now - timestamp) > 300000 || !Array.isArray(feed.entity)) throw new Error('Stale MTA alerts');
    const time = now / 1000;
    const plainEnglish = value => value?.translation?.find(item => item.language === 'en' || !item.language)?.text?.trim() || '';
    const active = [];
    for (const { alert } of feed.entity) {
      if (!alert?.informed_entity?.some(entity => routes.includes(entity.route_id))) continue;
      const periods = alert.active_period || [];
      if (periods.length && !periods.some(period => (!period.start || Number(period.start) <= time) && (!period.end || Number(period.end) > time))) continue;
      const title = plainEnglish(alert.header_text);
      if (!title) continue;
      const details = alert['transit_realtime.mercury_alert'];
      active.push({ title, description: plainEnglish(alert.description_text), type: details?.alert_type || '', posted: Number(details?.updated_at) || 0 });
    }
    const unique = new Map();
    for (const alert of active.sort((a,b) => b.posted - a.posted)) if (!unique.has(alert.title)) unique.set(alert.title,alert);
    return [...unique.values()].slice(0,2);
  }

  // `lineScores` is optional: given a line, it promises rows for readScores. Without it, or if it fails, no score is shown.
  function create({ safe, fetcher = fetch, now = Date.now, lineScores = null }) {
    const sections = new WeakMap(), cache = new Map();
    async function read(url) {
      const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const response = await fetcher(url,{ signal:controller.signal, credentials:'omit' });
        if (!response.ok) throw new Error('MTA data unavailable');
        return await response.json();
      } finally { clearTimeout(timeout); }
    }
    function request(url,ttl,load = read) {
      const previous = cache.get(url), time = now();
      if (previous?.until > time) return previous.promise;
      const entry = { until:time+ttl, promise:load(url) };
      cache.set(url,entry);
      return entry.promise.catch(error => { entry.until = now()+30000; throw error; });
    }
    const formatPercent = value => `${(value*100).toFixed(1)}%`;
    function formatExtra(value) {
      const seconds = Math.round(Math.abs(value) * 12) * 5;
      const minutes = Math.trunc(seconds / 60), remainder = seconds % 60;
      return `${seconds ? (value < 0 ? '−' : '+') : ''}${minutes ? `${minutes}m${remainder ? ' ' : ''}` : ''}${remainder || !minutes ? `${remainder}s` : ''}`;
    }
    const shortDay = new Intl.DateTimeFormat('en-US',{ month:'short', day:'numeric', timeZone:'UTC' });
    const formatDays = ({ first, last }) => `${shortDay.format(new Date(`${first}T12:00:00Z`))}–${Number(last.slice(8))}`;
    const formatMonth = month => periodName.format(new Date(`${month}T12:00:00Z`));

    function drawHistory(target, months, line, scores, train) {
      const latest = months[0];
      if (!latest) { target.textContent = 'Line history is unavailable for this service.'; return; }
      const name = { JZ:'J/Z lines', 'S 42nd':'42 St Shuttle', 'S Fkln':'Franklin Av Shuttle', 'S Rock':'Rockaway Park Shuttle' }[line] || `${line} line`;
      const period = latest.periods.length > 1 ? 'peak and off-peak service' : `${latest.periods[0] === 'peak' ? 'peak' : 'off-peak'} service`;
      const score = pickScore(scores,latest.month), inMonth = month => scores.find(item => item.month === month), scored = months.some(item => inMonth(item.month));
      const open = target.querySelector('details')?.open; // the score can arrive after someone has opened the list
      target.innerHTML = `<p class="lr-context-period">${safe(name)} · ${formatMonth(latest.month)}<span>Rider averages across ${period}</span></p>
        <dl class="lr-context-stats"><div><dt>Extra platform wait</dt><dd>${formatExtra(latest.extraWait)}</dd></div><div><dt>Extra time onboard</dt><dd>${formatExtra(latest.extraRide)}</dd></div><div><dt>Trips within 5 min of schedule</dt><dd>${formatPercent(latest.withinFive)}</dd></div></dl>`+
        (score ? `<div class="lr-context-score"><div><h3>MTA arrival estimates · ${formatMonth(score.month)}</h3><p>With ${/^[AEFLMNR]/.test(train) ? 'an' : 'a'} ${safe(train)} train 5–10 min away, the MTA’s estimate was right within 2 min ${score.percent} times out of 100. This is about the MTA, not this market’s odds. Measured by Subway Exchange, ${formatDays(score)}.</p></div><strong aria-hidden="true">${score.percent}%</strong></div>` : '')+
        (months.length > 1 ? `<details class="lr-context-months"><summary>Recent months</summary><table><thead><tr><th scope="col">Month</th><th scope="col">Extra wait</th><th scope="col">Within 5 min</th>${scored ? '<th scope="col">Estimates within 2 min</th>' : ''}</tr></thead><tbody>${months.map(item=>`<tr><th scope="row">${formatMonth(item.month)}</th><td>${formatExtra(item.extraWait)}</td><td>${formatPercent(item.withinFive)}</td>${scored ? `<td>${inMonth(item.month) ? `${inMonth(item.month).percent}%` : '—'}</td>` : ''}</tr>`).join('')}</tbody></table></details>` : '');
      if (open && target.querySelector('details')) target.querySelector('details').open = true;
    }
    function drawAlerts(target, alerts) {
      if (!alerts.length) { target.textContent = 'No active service alerts for this line.'; return; }
      target.innerHTML = alerts.map(alert=>`<div class="lr-context-alert">${alert.type ? `<strong>${safe(alert.type)}</strong>` : ''}<p>${safe(alert.title)}</p>${alert.description && alert.description !== alert.title ? `<details><summary>Alert details</summary><p>${safe(alert.description)}</p></details>` : ''}</div>`).join('');
    }

    function refresh(panel) {
      if (!panel?.isConnected) return;
      const info = sections.get(panel), time = now();
      if (info.line && time >= info.nextHistory) {
        info.nextHistory = Infinity;
        const url = new URL(historyApi);
        url.searchParams.set('$where',`line='${info.line}' AND period IN ('peak','offpeak')`);
        url.searchParams.set('$order','month DESC');
        url.searchParams.set('$limit','8');
        const draw = () => { if (panel.isConnected && info.months) drawHistory(info.history,info.months,info.line,info.scores,info.train); };
        if (lineScores && info.train) request(`score ${info.train}`,3600000,() => lineScores(info.train)).then(rows => { info.scores = readScores(rows); draw(); }).catch(() => {});
        request(url.href,3600000).then(rows => { info.months = summarizeMonths(rows,info.line); draw(); }).catch(() => { info.history.textContent = 'Line history is temporarily unavailable.'; info.nextHistory = now()+60000; });
      }
      if (time >= info.nextAlerts) {
        info.nextAlerts = Infinity;
        request(alertApi,60000).then(feed => {
          const alerts = alertsForService(feed,info.routes,now());
          const signature = JSON.stringify(alerts);
          if (panel.isConnected && signature !== info.alertSignature) { drawAlerts(info.alerts,alerts); info.alertSignature = signature; }
        }).catch(() => { info.alerts.textContent = 'Live service alerts are temporarily unavailable.'; info.alertSignature = ''; })
          .finally(() => { info.nextAlerts = now()+60000; });
      }
    }

    function mount(market,row) {
      const { line, alerts:routes } = serviceFor(row), panel = market.ownerDocument.createElement('div');
      panel.className = 'lr-market-context';
      panel.innerHTML = `<section id="market-line-history" aria-labelledby="market-history-title"><div class="lr-context-head"><h2 id="market-history-title">Line history</h2><a href="${historySource}" target="_blank" rel="noopener">Source: NY Open Data</a></div><div data-context-history>${line ? 'Loading line history…' : 'Line history is unavailable for this service.'}</div></section>
        <section aria-label="Service alerts"><div class="lr-context-head"><h2>Service alerts</h2><a href="${alertSource}" target="_blank" rel="noopener">All service alerts</a></div><div data-context-alerts>Checking live alerts…</div></section>`;
      sections.set(panel,{ line,routes,train:scoreLine(row),scores:[],months:null,nextHistory:0,nextAlerts:0,history:panel.querySelector('[data-context-history]'),alerts:panel.querySelector('[data-context-alerts]') });
      market.append(panel);
      refresh(panel);
      return panel;
    }
    return { mount, refresh };
  }
  return { create, serviceFor, scoreLine, readScores, pickScore, summarizeMonths, alertsForService };
});
