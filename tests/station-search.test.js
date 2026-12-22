const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createIndex, suggest, matches } = require('../station-search');
const index = createIndex(require('../commute-stations'));
const names = (text, rows = [], limit = 20) => suggest(index, text, rows, limit).filter(item => item.kind === 'station').map(item => item.station.name);
const row = (route, stop, station, direction = 'Uptown') => ({ route, stop, station, direction });

test('42 finds the separate 42 St stations, each with its own lines', () => {
  const found = suggest(index, '42', [], 20).map(item => item.station), by = name => found.find(station => station.name.startsWith(name));
  assert.deepEqual(['1','2','3','7'].filter(line => !by('Times Sq').lines.includes(line)), []);
  assert.deepEqual(['4','5','6','7'].filter(line => !by('Grand Central').lines.includes(line)), []);
  assert.ok(!by('Grand Central').lines.includes('1'));
  assert.ok(by('42 St-Port Authority').lines.includes('A'));
});

test('street, ordinal, full-word and partial spellings all work', () => {
  for (const text of ['times square', '42nd street times', 'time', 'TIMES SQ-42 ST', "the times sq station"]) assert.ok(names(text).includes('Times Sq-42 St'), text);
  assert.ok(names('penn').includes('34 St-Penn Station'));
  assert.ok(names('msg').includes('34 St-Penn Station'));
  assert.ok(names('park place').includes('Park Place'));
  assert.deepEqual(names('zzzz'), []);
});

test('Penn Station is one result, while the 86 St stations stay apart', () => {
  assert.equal(names('penn').filter(name => name === '34 St-Penn Station').length, 1);
  const eighty = suggest(index, '86', [], 20).map(item => item.station).filter(station => station.name === '86 St' && station.borough === 'Manhattan');
  assert.equal(eighty.length, 4);
  assert.equal(new Set(eighty.map(station => station.lines.join())).size, 4);
});

test('a line can be typed alone or with a station, and open markets rank first', () => {
  const rows = [row('6', '632N', '33 St'), row('4', '626N', '86 St')];
  assert.deepEqual(suggest(index, '6', rows)[0], { kind: 'line', line: '6', open: 1 });
  assert.equal(suggest(index, 'b', rows).some(item => item.kind === 'line'), false);
  const [first] = suggest(index, '86', rows);
  assert.equal(first.open, 1); assert.ok(first.station.lines.includes('4'));
  assert.ok(suggest(index, '86 q', rows).every(item => item.station.lines.includes('Q')));
  assert.deepEqual(suggest(index, '', rows).map(item => item.open), [1, 1]);
});

test('typed text filters the board by station, line or direction', () => {
  const shuttle = row('7', '725N', 'Times Sq-42 St'), wall = row('2', '230S', 'Wall St', 'Downtown');
  assert.ok(matches(index, shuttle, 'times square')); assert.ok(matches(index, shuttle, '7 train')); assert.ok(!matches(index, wall, '7'));
  assert.ok(matches(index, wall, 'downtown')); assert.ok(matches(index, wall, '')); assert.ok(!matches(index, wall, 'times'));
  assert.ok(matches(index, row('2', 'X99N', 'New Stop'), 'new stop')); // a stop missing from the station data still matches by name
});
