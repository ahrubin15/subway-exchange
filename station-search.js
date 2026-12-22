/* Station search for the market board: suggests stations and lines as you type.
   A result is one named station with every line that stops there, so Times Sq-42 St and Grand Central-42 St are
   separate results for "42", and the three 86 St stations in Manhattan are told apart by their lines.
   Station data comes from commute-stations.js. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SubwayStationSearch = api;
})(typeof window === 'undefined' ? globalThis : window, function () {
  'use strict';

  const LINES = ['1','2','3','4','5','6','7','A','C','E','B','D','F','M','G','J','Z','L','N','Q','R','W','S'];
  const BOROUGHS = { M:'Manhattan', Bk:'Brooklyn', Q:'Queens', Bx:'The Bronx', SI:'Staten Island' };
  // Same name and one place to riders, but with no free transfer between them.
  const SAME_PLACE = ['128 A28'];
  // Other ways riders write the words in station names.
  const WORDS = { st:['street'], sq:['square'], av:['ave','avenue'], pk:['park'], park:['pk'], pkwy:['parkway'], pl:['place'], place:['pl'],
    rd:['road'], hts:['heights'], ctr:['center','centre'], center:['ctr'], blvd:['boulevard'], ft:['fort'], jct:['junction'], w:['west'], e:['east'],
    '3':['third'], '4':['fourth'], '5':['fifth'], '6':['sixth'], '7':['seventh'], '8':['eighth'] };
  const NICKNAMES = [[/^34 St-Penn/, 'msg madison square garden'], [/^Mets-Willets/, 'citi field shea'], [/^WTC|^World Trade/, 'world trade center'],
    [/^161 St-Yankee/, 'yankees'], [/^Grand Central/, 'gct'], [/^Times Sq/, 'times square']];
  const FILLER = new Set(['train','trains','line','lines','station','the','at']);

  const words = text => String(text || '').toLowerCase().replace(/['’.]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  function ordinal(n) {
    const tens = n % 100, unit = n % 10;
    return n + (tens > 10 && tens < 14 ? 'th' : unit === 1 ? 'st' : unit === 2 ? 'nd' : unit === 3 ? 'rd' : 'th');
  }
  function nameWords(name) {
    const nick = NICKNAMES.filter(([pattern]) => pattern.test(name)).map(([, extra]) => extra).join(' ');
    return new Set(words(name + ' ' + nick).flatMap(word => [word, ...(WORDS[word] || []), ...(/^\d+$/.test(word) ? [ordinal(Number(word))] : [])]));
  }
  const queryTokens = text => words(text).filter(word => !FILLER.has(word));
  // A stop ID in a market carries the direction: "127N" is station 127, northbound.
  const stopKey = stop => String(stop || '').replace(/[NS]$/, '');
  const lineOrder = (a, b) => (LINES.indexOf(a) + 1 || 99) - (LINES.indexOf(b) + 1 || 99);

  function createIndex(data) {
    const parent = new Map(), find = id => { while (parent.has(id) && parent.get(id) !== id) id = parent.get(id); return id; };
    for (const id of Object.keys(data.stops)) parent.set(id, id);
    for (const group of [...data.transfers, ...SAME_PLACE]) {
      const [first, ...rest] = group.split(' ').filter(id => parent.has(id));
      for (const id of rest) parent.set(find(id), find(first));
    }
    const served = new Map();
    for (const [line, directions] of Object.entries(data.patterns))
      for (const run of [...directions.N, ...directions.S]) for (const id of run.split(' ')) {
        if (!served.has(id)) served.set(id, new Set());
        served.get(id).add(line);
      }
    const byKey = new Map(), byStop = new Map();
    for (const [id, [name, borough]] of Object.entries(data.stops)) {
      const key = find(id) + '|' + name;
      let station = byKey.get(key);
      if (!station) {
        station = { id: key, name, borough: BOROUGHS[borough] || '', lines: new Set(), words: nameWords(name) };
        byKey.set(key, station);
      }
      for (const line of served.get(id) || []) station.lines.add(line);
      byStop.set(id, station);
    }
    const stations = [...byKey.values()];
    for (const station of stations) station.lines = [...station.lines].sort(lineOrder);
    return { stations, stationOf: stop => byStop.get(stopKey(stop)) || null };
  }

  // How well a station fits: 0 whole words, 1 the start of a word, 2 only its lines, -1 no match.
  function fit(station, tokens) {
    let worst = 0, named = false;
    for (const token of tokens) {
      if (station.words.has(token)) { named = true; continue; }
      if (station.lines.some(line => line.toLowerCase() === token)) continue;
      if (![...station.words].some(word => word.startsWith(token))) return -1;
      named = true; worst = 1;
    }
    return named ? worst : 2;
  }
  const lineFor = (tokens, lines) => tokens.length === 1 ? lines.find(line => line.toLowerCase() === tokens[0]) || null : null;

  function suggest(index, text, rows, limit = 8) {
    const open = new Map(), byLine = new Map();
    for (const row of rows) {
      const station = index.stationOf(row.stop);
      if (station) open.set(station, (open.get(station) || 0) + 1);
      byLine.set(row.route, (byLine.get(row.route) || 0) + 1);
    }
    const tokens = queryTokens(text), count = station => open.get(station) || 0;
    const busiest = (a, b) => count(b) - count(a) || b.lines.length - a.lines.length || a.name.localeCompare(b.name, 'en', { numeric: true });
    if (!tokens.length) return [...open.keys()].sort(busiest).slice(0, 6).map(station => ({ kind: 'station', station, open: count(station) }));
    const line = lineFor(tokens, LINES);
    const found = index.stations.map(station => ({ station, score: fit(station, tokens) })).filter(item => item.score >= 0)
      .sort((a, b) => a.score - b.score || Number(!count(a.station)) - Number(!count(b.station)) || busiest(a.station, b.station))
      .map(({ station }) => ({ kind: 'station', station, open: count(station) }));
    return [...(line && byLine.get(line) ? [{ kind: 'line', line, open: byLine.get(line) }] : []), ...found].slice(0, limit);
  }

  // The board's own filter for text that has been typed but not picked from the list.
  function matches(index, row, text) {
    const tokens = queryTokens(text);
    if (!tokens.length) return true;
    if (lineFor(tokens, LINES)) return row.route.toLowerCase() === tokens[0];
    const known = index.stationOf(row.stop), direction = words(row.direction);
    const all = new Set([...(known?.words || []), ...nameWords(row.station)]);
    return tokens.every(token => row.route.toLowerCase() === token || direction.some(word => word.startsWith(token)) || [...all].some(word => word.startsWith(token)));
  }

  function create({ data, safe, badge }) {
    const index = createIndex(data);
    const state = { text: '', station: null };

    function mount(slot, { rows, onStation, onLine, onChange }) {
      slot.classList.add('lr-search');
      slot.innerHTML = `<label class="lr-search-label" for="marketSearch">Find a station</label>
        <div class="lr-search-box"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg>
        <input id="marketSearch" class="field" type="text" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="marketSearchList" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search" placeholder="Try 42, Union Sq or 7">
        <button type="button" class="lr-search-clear" aria-label="Clear search" hidden>×</button></div>
        <ul id="marketSearchList" class="lr-search-list" role="listbox" aria-label="Stations and lines" hidden></ul>`;
      const input = slot.querySelector('input'), list = slot.querySelector('ul'), clear = slot.querySelector('.lr-search-clear');
      let items = [], active = -1;
      const sync = () => { input.value = state.station ? state.station.name : state.text; clear.hidden = !input.value; };
      const close = () => { list.hidden = true; active = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
      const openLabel = n => n ? `${n} open` : 'None open now';
      function show() {
        items = suggest(index, state.station ? '' : state.text, rows());
        active = -1; input.removeAttribute('aria-activedescendant');
        const heading = queryTokens(state.text).length && !state.station ? '' : '<li class="lr-search-heading" role="presentation">Most open markets</li>';
        list.innerHTML = items.length ? heading + items.map((item, i) => item.kind === 'line'
          ? `<li id="marketSearch-${i}" role="option" aria-selected="false" data-i="${i}"><span class="lr-search-name">${badge(item.line, 'small')}<strong>All ${safe(item.line)} trains</strong></span><span class="lr-search-open${item.open ? '' : ' none'}">${openLabel(item.open)}</span></li>`
          : `<li id="marketSearch-${i}" role="option" aria-selected="false" data-i="${i}"><span class="lr-search-name"><strong>${safe(item.station.name)}</strong></span><span class="lr-search-open${item.open ? '' : ' none'}">${openLabel(item.open)}</span><span class="lr-search-lines">${item.station.lines.map(line => badge(line, 'small')).join('')}<small>${safe(item.station.borough)}</small></span></li>`).join('')
          : queryTokens(state.text).length ? '<li class="lr-search-heading" role="presentation">No station matches that. Try a street number or a line.</li>' : '';
        list.hidden = !list.innerHTML;
        input.setAttribute('aria-expanded', String(!list.hidden));
      }
      function choose(item) {
        if (!item) return;
        state.text = ''; state.station = item.kind === 'station' ? item.station : null;
        sync(); close(); input.blur();
        if (item.kind === 'line') onLine(item.line); else onStation(item.station);
      }
      function move(step) {
        if (list.hidden) show();
        if (!items.length) return;
        active = (active + step + items.length + (active < 0 && step < 0 ? 1 : 0)) % items.length;
        list.querySelectorAll('[role=option]').forEach((option, i) => { option.setAttribute('aria-selected', String(i === active)); if (i === active) option.scrollIntoView({ block: 'nearest' }); });
        input.setAttribute('aria-activedescendant', `marketSearch-${active}`);
      }
      input.oninput = () => { state.station = null; state.text = input.value; clear.hidden = !input.value; show(); onChange(); };
      input.onfocus = () => {
        input.select(); show();
        // On a phone, bring the field to the top so the keyboard does not cover the suggestions.
        if (matchMedia('(max-width: 750px)').matches) slot.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
      };
      input.onclick = () => { if (list.hidden) show(); };
      input.onblur = close;
      input.onkeydown = event => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); move(event.key === 'ArrowDown' ? 1 : -1); }
        else if (event.key === 'Enter') { event.preventDefault(); if (!list.hidden && (active >= 0 || queryTokens(state.text).length)) choose(items[Math.max(0, active)]); }
        else if (event.key === 'Escape') { if (!list.hidden) close(); else if (input.value) clear.onclick(); }
      };
      list.onpointerdown = event => { if (event.pointerType === 'mouse') event.preventDefault(); }; // keep focus until the click lands
      list.onmousedown = event => event.preventDefault();
      list.onclick = event => choose(items[event.target.closest('[data-i]')?.dataset.i]);
      clear.onmousedown = event => event.preventDefault();
      clear.onclick = () => { state.text = ''; state.station = null; sync(); close(); onChange(); };
      sync();
    }
    function reset() {
      state.text = ''; state.station = null;
      const input = document.getElementById('marketSearch');
      if (input) { input.value = ''; input.parentElement.querySelector('.lr-search-clear').hidden = true; }
    }
    return {
      mount, reset,
      active: () => !!state.station || !!queryTokens(state.text).length,
      label: () => state.station ? 'at ' + state.station.name : 'for “' + state.text.trim() + '”',
      station: () => state.station,
      matches: row => state.station ? index.stationOf(row.stop) === state.station : matches(index, row, state.text),
    };
  }
  return { create, createIndex, suggest, matches };
});
