// Lokale ontwikkelserver: serveert public/ en de API, met opslag in .data/store.json.
//   ADMIN_PASSWORD=geheim node dev-server.mjs   ->  http://localhost:8888
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handle } from './lib/core.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const pub = join(root, 'public');
const dataFile = join(root, '.data', 'store.json');
const env = { ...process.env, ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || 'admin' };

let data = existsSync(dataFile) ? JSON.parse(await readFile(dataFile, 'utf8')) : {};
const persist = async () => {
  await mkdir(join(root, '.data'), { recursive: true });
  await writeFile(dataFile, JSON.stringify(data, null, 2));
};
const store = {
  get: async (k) => (k in data ? structuredClone(data[k]) : null),
  set: async (k, v) => { data[k] = structuredClone(v); await persist(); },
  delete: async (k) => { delete data[k]; await persist(); },
  list: async (p) => Object.keys(data).filter((k) => k.startsWith(p)),
};

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const request = new Request(url, { method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined });
    const r = await handle(request, store, env);
    res.writeHead(r.status, Object.fromEntries(r.headers));
    return res.end(await r.text());
  }
  let file = normalize(join(pub, url.pathname));
  if (!file.startsWith(pub) || !existsSync(file) || url.pathname.endsWith('/')) file = join(pub, 'index.html');
  res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' });
  res.end(await readFile(file));
}).listen(process.env.PORT || 8888, () => console.log(`Kerstboom draait op http://localhost:${process.env.PORT || 8888} (admin-wachtwoord: ${env.ADMIN_PASSWORD})`));
