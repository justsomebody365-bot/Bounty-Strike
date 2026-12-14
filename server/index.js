// BOUNTY STRIKE game server: static client hosting + WebSocket hub with a fixed-rate authoritative simulation.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Hub } from '../shared/hub.js';
import { DT, VERSION, PROTOCOL } from '../shared/data.js';
import { FileStore } from './store.js';
import { MAP_IDS, getWorld } from '../shared/map.js';
for (const id of MAP_IDS) getWorld(id).buildNav(); // build bot navigation up front so no match pays for it mid-tick

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = +process.env.PORT || 8080;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const STATIC_DIR = process.env.STATIC_DIR || path.join(__dirname, '..', 'dist');
const LOG_LEVEL = process.env.LOG_LEVEL || 'info';
const MAX_MSG_BYTES = 4096;
const SIM_SPEED = Math.max(1, +process.env.SIM_SPEED || 1); // >1 only for automated tests

function log(...a) {
  if (LOG_LEVEL === 'silent') return;
  const quiet = LOG_LEVEL !== 'debug' && ['join', 'leave', 'disconnect', 'reconnect'].includes(a[0]);
  if (quiet) return;
  console.log(new Date().toISOString(), ...a);
}

const store = new FileStore(DATA_DIR, log);
const hub = new Hub({ store, log, online: true });

// ---------------------------------------------------------------- HTTP (static files + status)
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/health') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('ok'); }
  if (url.pathname === '/api/status') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' });
    return res.end(JSON.stringify({ version: VERSION, protocol: PROTOCOL, uptime: Math.round(process.uptime()), tickMs: tickStats.avg.toFixed(3), tickMaxMs: tickStats.max.toFixed(2), ...hub.status() }));
  }
  let file = path.normalize(path.join(STATIC_DIR, decodeURIComponent(url.pathname)));
  if (!file.startsWith(STATIC_DIR)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || st.isDirectory()) file = path.join(STATIC_DIR, 'index.html');
    fs.readFile(file, (err2, data) => {
      if (err2) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Client not built. Run: npm run build'); }
      const ext = path.extname(file);
      const immutable = file.includes(`${path.sep}assets${path.sep}`);
      res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' });
      res.end(data);
    });
  });
});

// ---------------------------------------------------------------- WebSocket
const wss = new WebSocketServer({
  server, path: '/ws', maxPayload: MAX_MSG_BYTES,
  perMessageDeflate: { threshold: 512, zlibDeflateOptions: { level: 3 }, serverNoContextTakeover: false, clientNoContextTakeover: true },
});
let nextCid = 1;
wss.on('connection', (ws, req) => {
  const client = {
    cid: nextCid++, pid: null, ip: req.socket.remoteAddress,
    send: (s) => { if (ws.readyState === 1) ws.send(s); },
    close: () => ws.close(4000, 'replaced'),
    tokens: 80, last: Date.now(), strikes: 0, alive: true,
  };
  hub.connect(client);
  ws._dead = false;
  ws.on('pong', () => { ws._dead = false; });
  ws.on('message', (data) => {
    // token-bucket rate limit: ~40 msg/s sustained, bursts to 80
    const now = Date.now();
    client.tokens = Math.min(80 * SIM_SPEED, client.tokens + (now - client.last) * 0.06 * SIM_SPEED); client.last = now;
    if (client.tokens < 1) { if (++client.strikes > 200) ws.close(4008, 'rate limit'); return; }
    client.tokens -= 1;
    let m; try { m = JSON.parse(data); } catch { return; }
    hub.message(client, m).catch(e => log('msg_error', e.stack || e.message));
  });
  ws.on('close', () => hub.disconnect(client));
  ws.on('error', () => {});
});
// Drop dead sockets (mobile networks often vanish without a FIN)
setInterval(() => {
  for (const ws of wss.clients) {
    if (ws._dead) { ws.terminate(); continue; }
    ws._dead = true; ws.ping();
  }
}, 15000);

// ---------------------------------------------------------------- Fixed-rate simulation loop
const tickStats = { avg: 0, max: 0 };
let acc = 0, lastT = performance.now();
setInterval(() => {
  const now = performance.now();
  acc += (now - lastT) / 1000 * SIM_SPEED; lastT = now;
  if (acc > 0.25 * SIM_SPEED) acc = 0.25 * SIM_SPEED; // never spiral
  while (acc >= DT) {
    const t0 = performance.now();
    hub.tick();
    const ms = performance.now() - t0;
    tickStats.avg = tickStats.avg * 0.98 + ms * 0.02; tickStats.max = Math.max(tickStats.max * 0.999, ms);
    acc -= DT;
  }
}, 10);

server.listen(PORT, () => log(`BOUNTY STRIKE server v${VERSION} listening on :${PORT} (static: ${STATIC_DIR}, data: ${DATA_DIR})`));

function shutdown() { log('shutdown'); store.flush(); process.exit(0); }
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
