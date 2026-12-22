/* Serves the site and the logging function together, for testing on your own computer.
     node tests/local-site.mjs
     http://localhost:8000/?live=1&test=1&sxlog=1   the site, with logging on
     http://localhost:8000/site-log                 the health check
   Events are printed here and saved to the file named by SITE_LOG_FILE, if set. */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { appendFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHandler } from '../supabase/functions/site-log/index.ts';

const root = fileURLToPath(new URL('..', import.meta.url)), port = Number(process.env.PORT) || 8000;
const source = await readFile(join(root, 'live-preview.js'), 'utf8');
const handler = createHandler({
  enabled: process.env.SITE_LOG_ENABLED !== 'false', allowLocal: true,
  url: /https:\/\/\w+\.supabase\.co/.exec(source)[0], key: /sb_publishable_[\w-]+/.exec(source)[0],
}, { write(line) { console.log(line); if (process.env.SITE_LOG_FILE) appendFileSync(process.env.SITE_LOG_FILE, line + '\n'); } });
const types = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.png':'image/png', '.jpg':'image/jpeg', '.woff2':'font/woff2' };

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost:' + port);
    if (url.pathname === '/site-log') {
      const body = req.method === 'POST' ? Buffer.concat(await Array.fromAsync(req)) : undefined;
      const reply = await handler(new Request(url, { method:req.method, headers:req.headers, body }));
      res.writeHead(reply.status, Object.fromEntries(reply.headers));
      return res.end(Buffer.from(await reply.arrayBuffer()));
    }
    const path = normalize(decodeURIComponent(url.pathname)).replace(/^[\\/]+/, '') || 'index.html';
    if (path.startsWith('.')) throw 0;
    const file = await readFile(join(root, path));
    res.writeHead(200, { 'content-type':types[extname(path)] || 'text/plain', 'cache-control':'no-store' });
    res.end(file);
  } catch { res.writeHead(404); res.end('Not found'); }
}).listen(port, '127.0.0.1', () => console.log('http://localhost:' + port + '/?live=1&test=1&sxlog=1'));
