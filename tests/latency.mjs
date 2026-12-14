// Prediction/reconciliation under latency: a client plays through a proxy that adds one-way delay (+jitter).
// It predicts with the same shared stepPlayer() the server runs and measures how far each server correction moves it.
import { spawn } from 'node:child_process';
import WebSocket, { WebSocketServer } from 'ws';
import { PROTOCOL, DT, NW } from '../shared/data.js';
import { World } from '../shared/map.js';
import { newBody, copyBody, stepPlayer } from '../shared/move.js';

const ONE_WAY = +(process.argv[2] || 60), JITTER = +(process.argv[3] || 15);
const SPORT = 19300 + Math.floor(Math.random() * 500), PPORT = SPORT + 1;
const srv = spawn('node', ['server/index.js'], { env: { ...process.env, PORT: SPORT, DATA_DIR: '/tmp/bs-lat-' + SPORT, LOG_LEVEL: 'silent' }, stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const proxy = new WebSocketServer({ port: PPORT }); // delay proxy that keeps ordering like TCP
proxy.on('connection', c => {
  const up = new WebSocket(`ws://127.0.0.1:${SPORT}/ws`);
  let lastUp = 0, lastDown = 0; const q = [];
  const d = () => ONE_WAY + Math.random() * JITTER;
  up.on('open', () => { for (const m of q) up.send(m); });
  c.on('message', m => { const t = Math.max(lastUp, Date.now() + d()); lastUp = t; setTimeout(() => up.readyState === 1 ? up.send(m.toString()) : q.push(m.toString()), t - Date.now()); });
  up.on('message', m => { const t = Math.max(lastDown, Date.now() + d()); lastDown = t; setTimeout(() => c.readyState === 1 && c.send(m.toString()), t - Date.now()); });
});
await sleep(900);
const ws = new WebSocket(`ws://127.0.0.1:${PPORT}`);
let world, B = null, S = newBody(), pend = [], seq = 0, phase = 'loading', errs = [], ammoBad = 0, ammoN = 0, snaps = 0, started, myId, alive = false, yaw = 0, hurtT = 0, lastTm = 0;
const OUT = {};
const send = m => ws.readyState === 1 && ws.send(JSON.stringify(m));
ws.on('open', () => send({ t: 'hello', v: PROTOCOL, name: 'Lag' }));
ws.on('message', d => {
  const m = JSON.parse(d);
  if (m.t === 'welcome') { myId = m.profile.id; send({ t: 'room.create', mode: 'practice' }); }
  if (m.t === 'room' && m.room.state === 'lobby' && !started) { started = 1; send({ t: 'set', k: 'diff', v: 0 }); send({ t: 'start' }); }
  if (m.t === 'start') { world = new World(m.info.map); B = null; send({ t: 'loaded' }); }
  if (m.t === 'phase') phase = m.phase;
  if (m.t === 's' && m.me) {
    snaps++; lastTm = m.tm; const s = m.me.s, me = m.p.find(p => p[0] === myId); const wasAlive = alive; alive = !!(me[8] & 1);
    for (const e of m.ev) { if ((e[0] === 'hit' && e[1] === myId) || e[0] === 'ex' || (e[0] === 'spawn' && e[1] === myId)) hurtT = 12; if (e[0] === 'spawn' && e[1] === myId) { yaw = e[2]; pend.length = 0; } }
    S.x = s[0]; S.y = s[1]; S.z = s[2]; S.vx = s[3]; S.vy = s[4]; S.vz = s[5]; S.g = s[6]; S.w = s[7]; S.cd = s[8]; S.rl = s[9]; S.sw = s[10]; S.bl = s[11]; S.own = s[12]; for (let i = 0; i < NW; i++) S.am[i] = s[13 + i];
    S.alive = alive; S.freeze = phase !== 'play';
    while (pend.length && pend[0].s <= m.me.a) pend.shift();
    for (const inp of pend) stepPlayer(S, inp, DT, world, OUT);
    if (B && alive && wasAlive && phase === 'play') { if (hurtT <= 0) { errs.push(Math.hypot(B.x - S.x, B.y - S.y, B.z - S.z)); ammoN++; if (B.am[B.w] !== S.am[S.w]) ammoBad++; } }
    if (hurtT > 0) hurtT--;
    if (!B) B = newBody(); copyBody(S, B);
  }
});
let acc = 0, last = Date.now(); const t0 = Date.now();
const iv = setInterval(() => {
  const now = Date.now(); acc += (now - last) / 1000; last = now; if (acc > 0.2) acc = 0.2;
  while (acc >= DT) {
    acc -= DT;
    if (phase !== 'play' || !B || !alive) continue;
    // wander: turn slowly, run, strafe, hop, and fire bursts (exercises walls, ramps, ammo and reload prediction)
    const t = (now - t0) / 1000; yaw += Math.sin(t * 0.7) * 0.06 + 0.012;
    const inp = { s: ++seq, mx: Math.round(Math.sin(t * 1.3) * 100) / 100, mz: 1, yaw: Math.round(yaw * 1e4) / 1e4, pitch: 0, b: (seq % 41 === 0 ? 2 : 0) | (Math.sin(t * 0.9) > 0.2 ? 1 : 0), w: 0, tm: lastTm };
    B.freeze = false; stepPlayer(B, inp, DT, world, OUT); pend.push(inp); send({ t: 'in', ...inp });
  }
}, 4);
await sleep(40000);
clearInterval(iv);
errs.sort((a, b) => a - b);
const pct = p => errs[Math.floor(errs.length * p)]?.toFixed(3);
const small = errs.filter(e => e < 0.05).length / errs.length;
console.log(`one-way delay ${ONE_WAY}ms ±${JITTER}ms · ${snaps} snapshots · ${errs.length} reconciliations · ${seq} inputs`);
console.log(`correction distance (m), excluding moments when hit: median ${pct(0.5)} · p90 ${pct(0.9)} · p99 ${pct(0.99)} · max ${errs[errs.length - 1]?.toFixed(3)} · ${(small * 100).toFixed(1)}% under 5cm`);
console.log(`predicted ammo matched the server in ${(100 - ammoBad / Math.max(1, ammoN) * 100).toFixed(1)}% of snapshots`);
srv.kill(); proxy.close(); ws.close(); process.exit(0);
