const { test } = require('node:test');
const assert = require('node:assert/strict');
const L = require('../error-log.js');
const server = import('../supabase/functions/site-log/index.ts');

const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U';
const now = Date.parse('2026-12-21T15:00:00Z');

test('private details are removed in the browser and again on the server', async () => {
  const { clean } = await server;
  const cases = [
    ['Failed for sam.rider+x@example.com today', 'Failed for [email] today'],
    ['GET https://subwayexchange.com/?crew=ABCD2345&ref=x failed', 'GET https://subwayexchange.com/ failed'],
    ['Bearer ' + jwt, 'Bearer [removed]'],
    ['Bad session ' + jwt, 'Bad session [id]'],
    ['password: hunter2', 'password [removed]'],
    ['User 3f2b8c1e-1111-4222-8333-abcdefabcdef missing', 'User [id] missing'],
    ['At 40.712776, -74.005974', 'At [number], [number]'],
    ['Unexpected token, "Sam Rider" is not valid JSON', 'Unexpected token, [text] is not valid JSON'],
    ["Unknown player 'Sam Rider'", 'Unknown player [text]'],
    ["Cannot read properties of undefined (reading 'quotes')", 'Cannot read properties of undefined (reading quotes)'],
    ['POST abcdefghijklmnopqrst.supabase.co/rest/v1/rpc/get_open_markets returned 500', 'POST abcdefghijklmnopqrst.supabase.co/rest/v1/rpc/get_open_markets returned 500'],
  ];
  for (const [input, output] of cases) { assert.equal(L.clean(input), output); assert.equal(clean(input), output); }
  assert.equal(L.clean('word '.repeat(500)).length <= 200, true);
});

test('browser and device are reduced to a name and type', () => {
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  assert.equal(L.browserOf(iphone), 'Safari 18'); assert.equal(L.deviceOf(iphone), 'phone, iOS');
  const android = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
  assert.equal(L.browserOf(android), 'Chrome 143'); assert.equal(L.deviceOf(android), 'phone, Android');
  assert.equal(L.placeOf('https://subwayexchange.com/live-preview.js?v=a-1', 12), 'live-preview.js:12');
  assert.equal(L.placeOf('https://subwayexchange.com/?crew=SECRET', 300), 'page:300');
});

test('repeats are grouped and a visit is capped', () => {
  let time = now; const queue = L.createQueue({ now: () => time });
  const event = { type:'error', page:'/', message:'Same' };
  queue.add(event); queue.add(event);
  assert.deepEqual(queue.take().map(e => e.count), [2]);
  for (let i = 0; i < 500; i++) queue.add(event);
  assert.deepEqual(queue.take(), []);
  time += 60000;
  assert.deepEqual(queue.take().map(e => e.count), [500]);
  let sent = 2;
  for (let i = 0; i < 200; i++) queue.add({ ...event, message:'Error ' + i });
  for (let i = 0; i < 20; i++) sent += queue.take(true).length;
  assert.equal(sent, L.MAX_EVENTS);
  assert.equal(queue.nextDue(), null);
});

test('missing odds are reported once after 10 seconds, but not the normal gap or a hidden tab', () => {
  let time = now; const seen = [], board = L.createBoardWatch((type, message, seconds) => seen.push([type, seconds]), { now: () => time });
  const rows = seconds => [{ lock_at:new Date(time + 600000).toISOString(), quotes:{ YES:{ quote_expires_at:new Date(time + seconds * 1000).toISOString() }, NO:{ quote_expires_at:new Date(time + seconds * 1000).toISOString() } } }];
  const step = (seconds, ok, list) => { time += seconds * 1000; board(ok, list); };
  board(true, rows(5)); const expired = rows(5);
  step(5, true, expired); step(3.5, true, expired); assert.deepEqual(seen, []);
  step(5, true, rows(5));
  step(600, true, []); assert.deepEqual(seen, []);
  for (let i = 0; i < 10; i++) step(1.5, true, []);
  assert.deepEqual(seen, [['odds_missing', 10.5]]);
  step(1.5, true, rows(30));
  for (let i = 0; i < 20; i++) step(5, false);
  assert.deepEqual(seen.map(([type]) => type), ['odds_missing','odds_missing','data_stale']);
});

const varint = n => { const out = []; do { let b = n % 128; n = Math.floor(n / 128); if (n) b += 128; out.push(b); } while (n); return out; };
const feed = seconds => { const header = [10, 3, 50, 46, 48, 16, 0, 24, ...varint(seconds)]; return new Uint8Array([10, header.length, ...header, 18, 0]); };
async function setup(options = {}) {
  const { createHandler } = await server, lines = [], calls = [], ages = options.ages || {};
  const get = async url => {
    calls.push(url);
    if (url.includes('mta.info')) return new Response(feed(now / 1000 - (ages[url.split('%2F')[1]] ?? 10)));
    if (url.includes('/rpc/')) return Response.json(options.rows ?? [{ lock_at:new Date(now + 60000).toISOString(), quote_expires_at:new Date(now + 20000).toISOString() }]);
    return new Response('ok', { status: options.site ?? 200 });
  };
  const handler = createHandler({ enabled:true, allowLocal:false, url:'https://db.test', key:'k', ...options.env }, { write: line => lines.push(line), get, now: () => now });
  const post = (body, headers = {}) => handler(new Request('https://db.test/site-log', { method:'POST', headers:{ origin:'https://subwayexchange.com', 'x-forwarded-for':'203.0.113.7', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }));
  return { handler, post, lines, calls };
}
const report = (events = [{}]) => ({ sent:now, version:'v-1', browser:'Chrome 143', device:'phone, Android', events:events.map(e => ({ type:'error', page:'/ (lines)', message:'Broken', time:new Date(now).toISOString(), count:1, ...e })) });

test('the function saves only the listed fields', async () => {
  const { post, lines } = await setup();
  assert.equal((await post({ ...report([{ email:'a@b.co', message:'Hi a@b.co' }]), user:'Sam' })).status, 204);
  assert.deepEqual(JSON.parse(lines[0].replace('sx_event ', '')), { time:'2026-12-21T15:00:00.000Z', type:'error', page:'/ (lines)', message:'Hi [email]', count:1, browser:'Chrome 143', device:'phone, Android', version:'v-1' });
  await post({ ...report([{ page:'/?crew=ABCD', time:'nonsense' }]), browser:'sam@example.com', version:'a b' });
  const bad = JSON.parse(lines[1].replace('sx_event ', ''));
  assert.deepEqual([bad.page, bad.browser, bad.version, bad.time], ['unknown','unknown','unknown','2026-12-21T15:00:00.000Z']);
});

test('the function refuses other sites, bad or large requests, and floods', async () => {
  const { post, lines } = await setup();
  assert.equal((await post(report(), { origin:'https://evil.example' })).status, 403);
  assert.equal((await post(report(), { origin:'http://localhost:8000' })).status, 403);
  assert.equal((await post('{nope')).status, 400);
  assert.equal((await post('null')).status, 400);
  assert.equal((await post('x'.repeat(9000))).status, 413);
  assert.equal((await post(report(Array(11).fill({})))).status, 400);
  assert.equal((await post(report([{ type:'made_up' }]))).status, 204);
  assert.equal(lines.length, 0);
  const statuses = []; for (let i = 0; i < 40; i++) statuses.push((await post(report())).status);
  assert.equal(statuses.at(-1), 429);
  assert.equal(lines.some(line => line.includes('203.0.113.7')), false);
  const flood = await setup();
  for (let i = 0; i < 20; i++) await flood.post(report(Array(10).fill({})), { 'x-forwarded-for':'198.51.100.' + i });
  assert.equal(flood.lines.length, 80);
  assert.equal((await (await setup({ env:{ enabled:false } })).post(report())).status, 410);
});

test('the health check reports data age, problems and a shared answer', async () => {
  const get = () => new Request('https://db.test/site-log');
  const good = await setup(), reply = await good.handler(get()), body = await reply.json();
  assert.equal(reply.status, 200); assert.equal(body.status, 'ok'); assert.equal(body.trains.oldest_age_seconds, 10);
  const calls = good.calls.length; await good.handler(get()); assert.equal(good.calls.length, calls);
  const stale = await (await setup({ ages:{ 'gtfs-l':95 } })).handler(get()), late = await stale.json();
  assert.equal(stale.status, 503); assert.equal(late.status, 'degraded'); assert.deepEqual(late.trains.problem_feeds, ['gtfs-l']);
  assert.equal((await (await (await setup({ rows:[] })).handler(get())).json()).odds.ok, false);
  assert.equal((await (await (await setup({ site:500 })).handler(get())).json()).status, 'down');
});
