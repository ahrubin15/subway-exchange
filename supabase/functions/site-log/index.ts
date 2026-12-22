// Receives private error reports from the website (POST) and answers the health check (GET).
// It writes to Supabase's own function logs. It has no database tables and changes nothing.
// See docs/error-logging.md. Not deployed until the owner approves it.

declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (req: Request) => Promise<Response>): void } | undefined;

type Env = { enabled: boolean; allowLocal: boolean; url: string; key: string };
type Row = { lock_at?: string; quote_expires_at?: string };

const ORIGINS = ["https://subwayexchange.com", "https://www.subwayexchange.com"];
const TYPES = ["error", "unhandled_rejection", "request_failed", "freeze", "data_stale", "data_missing", "odds_missing"];
const MAX_BYTES = 8192, MAX_EVENTS = 10;
// Supabase drops log lines past 100 per 10 seconds, so stay under that.
const EVENTS_PER_10S = 80, REQUESTS_PER_MINUTE = 30;
const FEEDS = ["gtfs", "gtfs-ace", "gtfs-bdfm", "gtfs-g", "gtfs-jz", "gtfs-l", "gtfs-nqrw"];
const FEED_BASE = "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2F";
const STALE_S = 90, HEALTH_CACHE_MS = 30000;

// Same rules as clean() in error-log.js, because anyone can send a request here.
export function clean(value: unknown, max = 200): string {
  return String(value ?? "").slice(0, 2000)
    .replace(/\b(reading|setting|evaluating) '([\w$.]{1,60})'/g, "$1 $2")
    .replace(/"[^"]*"|“[^”]*”|`[^`]*`/g, "[text]")
    .replace(/(^|[^\w])'[^']*'/g, "$1[text]")
    .replace(/(https?:\/\/[^\s?#)]+)[?#][^\s)]*/gi, "$1")
    .replace(/[?#][\w%.-]+=[^\s)]*/g, "")
    .replace(/[^\s@]+@[^\s@]+/g, "[email]")
    .replace(/\b(bearer|password|token|secret|apikey)\b\s*[:=]?\s*[^\s]*\d[^\s]*/gi, "$1 [removed]")
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "[id]")
    .replace(/-?\d{1,3}\.\d{3,}/g, "[number]")
    .replace(/(?=[\w.-]*\d)[\w.-]{24,}/g, "[id]")
    .replace(/\d{6,}/g, "[number]")
    .replace(/\s+/g, " ").trim().slice(0, max);
}

// Reads the timestamp from the start of an MTA feed: message field 1 (header), then its field 3 (timestamp).
export function feedTimestamp(bytes: Uint8Array): number | null {
  let at = 0;
  const varint = () => { let value = 0, scale = 1; for (;;) { if (at >= bytes.length) throw Error("short"); const b = bytes[at++]; value += (b & 127) * scale; if (b < 128) return value; scale *= 128; } };
  try {
    if (varint() !== 10) return null;
    const length = varint(), end = at + length;
    while (at < end) {
      const tag = varint(), wire = tag % 8;
      if (tag === 24) return varint();
      if (wire === 0) varint(); else if (wire === 2) { const skip = varint(); at += skip; } else return null;
    }
  } catch { /* cut short or not a feed */ }
  return null;
}

async function readLimited(req: Request): Promise<string | null> {
  if (Number(req.headers.get("content-length") || 0) > MAX_BYTES) return null;
  const reader = req.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let text = "", size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > MAX_BYTES) { void reader.cancel(); return null; }
    text += decoder.decode(value, { stream: true });
  }
}

export function createHandler(env: Env, { write = (line: string) => console.log(line), get = fetch, now = Date.now } = {}) {
  // Kept in memory only, and never logged. Supabase may run several copies, so this is a brake, not a wall.
  let minute = 0, callers = new Map<string, number>(), slot = 0, slotEvents = 0;
  let health: { at: number; result: Promise<Record<string, unknown>> } | null = null;

  function tooMany(req: Request): boolean {
    const current = Math.floor(now() / 60000);
    if (current !== minute) { minute = current; callers = new Map(); }
    const caller = req.headers.get("cf-connecting-ip") || (req.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim();
    const count = (callers.get(caller) || 0) + 1;
    if (callers.size < 5000 || callers.has(caller)) callers.set(caller, count);
    return count > REQUESTS_PER_MINUTE;
  }

  async function checkSite() {
    const began = now();
    try {
      const response = await get("https://subwayexchange.com/", { signal: AbortSignal.timeout(5000) });
      void response.body?.cancel();
      return { up: response.ok, status: response.status, ms: now() - began };
    } catch { return { up: false, status: 0, ms: now() - began }; }
  }
  async function checkFeed(feed: string): Promise<number | null> {
    try {
      const response = await get(FEED_BASE + feed, { signal: AbortSignal.timeout(5000) });
      const reader = response.body?.getReader();
      if (!response.ok || !reader) return null;
      const { value } = await reader.read();
      void reader.cancel();
      const stamp = value ? feedTimestamp(value) : null;
      return stamp ? Math.max(0, Math.round(now() / 1000 - stamp)) : null;
    } catch { return null; }
  }
  async function checkOdds() {
    try {
      const response = await get(env.url + "/rest/v1/rpc/get_open_markets", { method: "POST", headers: { apikey: env.key, "content-type": "application/json" }, body: "{}", signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw Error("status");
      const rows = await response.json() as Row[], time = now();
      const newest = Math.max(0, ...rows.filter(row => Date.parse(row.lock_at || "") > time).map(row => Date.parse(row.quote_expires_at || "")).filter(Number.isFinite));
      // There is a normal gap of a few seconds between batches of odds, so allow 10.
      return { ok: newest > time - 10000, open_quotes: rows.length };
    } catch { return { ok: false, open_quotes: null }; }
  }
  async function checkAll() {
    const [site, odds, ages] = await Promise.all([checkSite(), checkOdds(), Promise.all(FEEDS.map(checkFeed))]);
    const problems = FEEDS.filter((_, i) => ages[i] === null || ages[i]! > STALE_S);
    const known = ages.filter((age): age is number => age !== null);
    const trains = { ok: !problems.length, oldest_age_seconds: known.length ? Math.max(...known) : null, problem_feeds: problems };
    return { status: !site.up ? "down" : trains.ok && odds.ok ? "ok" : "degraded", site, trains, odds, checked_at: new Date(now()).toISOString() };
  }

  return async function handler(req: Request): Promise<Response> {
    if (req.method === "GET" || req.method === "HEAD") {
      // One shared answer for 30 seconds, so refreshing this page cannot flood the MTA or the database.
      if (!health || now() - health.at > HEALTH_CACHE_MS) health = { at: now(), result: checkAll() };
      const result = await health.result;
      return new Response(req.method === "HEAD" ? null : JSON.stringify(result, null, 2), { status: result.status === "ok" ? 200 : 503, headers: { "content-type": "application/json", "cache-control": "no-store" } });
    }
    const origin = req.headers.get("origin") || "";
    const allowed = ORIGINS.includes(origin) || (env.allowLocal && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin));
    const reply = (status: number) => new Response(null, { status, headers: allowed ? { "access-control-allow-origin": origin, vary: "Origin" } : {} });
    if (req.method !== "POST") return reply(405);
    if (!allowed) return reply(403);
    if (!env.enabled) return reply(410);
    if (tooMany(req)) return reply(429);
    try {
      const text = await readLimited(req);
      if (text === null) return reply(413);
      const body = JSON.parse(text);
      if (!body || !Array.isArray(body.events) || !body.events.length || body.events.length > MAX_EVENTS) return reply(400);
      const received = now();
      // If the visitor's clock is wrong, use ours. A wrong clock also makes good data look old, so note it.
      const skew = Number.isFinite(body.sent) ? received - body.sent : 0;
      for (const event of body.events) {
        if (!event || !TYPES.includes(event.type)) continue;
        const current = Math.floor(received / 10000);
        if (current !== slot) { slot = current; slotEvents = 0; }
        if (++slotEvents > EVENTS_PER_10S) return reply(429);
        const time = Date.parse(event.time) + skew, seconds = Number(event.seconds), count = Number(event.count);
        write("sx_event " + JSON.stringify({
          time: new Date(time <= received + 1000 && time > received - 86400000 ? time : received).toISOString(),
          type: event.type,
          page: /^\/[\w.-]{0,40}(?: \(\w{1,20}\))?$/.test(event.page) ? event.page : "unknown",
          message: clean(event.message),
          ...(seconds > 0 && seconds < 1e6 ? { seconds } : {}),
          count: Number.isInteger(count) && count > 0 && count < 1e6 ? count : 1,
          browser: /^[A-Za-z ]{1,20}(?: \d{1,4})?$/.test(body.browser) ? body.browser : "unknown",
          device: /^(?:phone|tablet|desktop), \w{1,10}$/.test(body.device) ? body.device : "unknown",
          version: /^[\w.-]{1,40}$/.test(body.version) ? body.version : "unknown",
          ...(Math.abs(skew) > 30000 ? { clock_off_seconds: Math.round(skew / 1000) } : {}),
        }));
      }
      return reply(204);
    } catch { return reply(400); }
  };
}

if (typeof Deno !== "undefined") {
  const env = Deno.env;
  Deno.serve(createHandler({
    enabled: env.get("SITE_LOG_ENABLED") !== "false",
    allowLocal: false,
    url: env.get("SUPABASE_URL") || "",
    key: env.get("SUPABASE_ANON_KEY") || "",
  }));
}
