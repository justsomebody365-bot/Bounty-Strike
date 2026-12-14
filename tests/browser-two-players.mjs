// Two real browser clients in the same online room against the real server: join by code, see each other, fight, reload → rejoin.
import { chromium } from 'playwright';
const URL = process.argv[2] || 'http://localhost:8093/', OUT = process.argv[3] || '/tmp/bs';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];
const mk = async () => { const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true }); const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); return p; };
const boot = async (p, url) => { await p.goto(url); await p.waitForFunction(() => window.__app?.asset, null, { timeout: 60000 }); await p.evaluate(() => window.__app.headless()); await p.mouse.click(420, 200); };
const A = await mk(), B = await mk();
await boot(A, URL); await A.waitForFunction(() => window.__app.screen === 'menu', null, { timeout: 30000 });
console.log('A online:', await A.evaluate(() => window.__app.net.mode));
await A.evaluate(() => window.__app.net.send({ t: 'room.create' })); await A.waitForFunction(() => window.__app.room?.code);
const code = await A.evaluate(() => window.__app.room.code); console.log('room', code);
await boot(B, URL + '?room=' + code); await B.waitForFunction(() => window.__app.screen === 'lobby', null, { timeout: 30000 });
await A.waitForFunction(() => window.__app.room.players.length === 2);
console.log('lobby players (A sees):', await A.evaluate(() => window.__app.room.players.map(p => p.name).join(', ')));
await A.evaluate(() => { window.__app.net.send({ t: 'set', k: 'map', v: 'ruins' }); });
await B.locator('button', { hasText: 'READY UP' }).click(); await A.waitForTimeout(400);
await A.locator('button', { hasText: 'START MATCH' }).click();
for (const p of [A, B]) await p.waitForFunction(() => window.__app.session?.phase === 'play', null, { timeout: 40000 });
// both stand still: each client's view of the other must match the other's own position
await A.waitForTimeout(1500);
const pos = async (p) => p.evaluate(() => { const S = window.__app.session, o = [...S.players.values()].find(q => q.id !== S.me); return { me: [S.mePos.x, S.mePos.y, S.mePos.z], other: [o.pos.x, o.pos.y, o.pos.z], hp: S.meP().hp, k: S.meP().k, d: S.meP().d }; });
let a = await pos(A), b = await pos(B);
const dist = (u, v) => Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2]);
console.log('standing still: A sees B', dist(a.other, b.me).toFixed(3), 'm from where B is · B sees A', dist(b.other, a.me).toFixed(3), 'm from where A is');
// both hunt each other (same scripted player as the flow test)
const hunt = p => p.evaluate(() => { const app = window.__app; let path = null, pi = 0, n = 0; window.__iv = setInterval(() => { const S = app.session; if (!S?.info || S.phase !== 'play') return; const o = [...S.players.values()].find(q => q.id !== S.me), I = app.input, W = S.gw; I.keys.delete('KeyW'); I.kFire = false; I.jump = false; if (!o.alive || !S.body.alive) { path = null; return; }
  const m = S.mePos, dx = o.pos.x - m.x, dy = o.pos.y + 1.2 - (m.y + 1.62), dz = o.pos.z - m.z, d = Math.hypot(dx, dz);
  const los = W.los(m.x, m.y + 1.62, m.z, o.pos.x, o.pos.y + 1.2, o.pos.z);
  if (los && Math.abs(o.pos.y - m.y) < 1.5) { S.yaw = Math.atan2(-dx, -dz); S.pitch = Math.atan2(dy, d); I.kFire = true; if (d > 8) I.keys.add('KeyW'); return; }
  if (!path || n++ % 6 === 0) { path = W.path(W.navNearest(m.x, m.y, m.z), W.navNearest(o.pos.x, o.pos.y, o.pos.z)); pi = 0; }
  if (path && path.length) { const N = W.nav.nodes; while (pi < path.length - 1 && Math.hypot(N[path[pi]].x - m.x, N[path[pi]].z - m.z) < 0.5) pi++; const nd = N[path[pi]]; S.yaw = Math.atan2(-(nd.x - m.x), -(nd.z - m.z)); S.pitch = 0; I.keys.add('KeyW'); if (nd.y > m.y + 0.5) I.jump = true; } }, 80); });
await hunt(A); await hunt(B);
let seen = false, t0 = Date.now();
while (Date.now() - t0 < 90000) {
  await A.waitForTimeout(400); a = await pos(A); b = await pos(B);
  const vis = await A.evaluate(() => { const S = window.__app.session, o = [...S.players.values()].find(q => q.id !== S.me); return o.alive && S.body.alive && S.gw.los(S.mePos.x, S.mePos.y + 1.6, S.mePos.z, o.pos.x, o.pos.y + 1.2, o.pos.z) && Math.hypot(o.pos.x - S.mePos.x, o.pos.z - S.mePos.z) < 14; });
  if (vis && !seen) { seen = true; for (const [n, p] of [['A', A], ['B', B]]) { await p.evaluate(() => window.__app.draw()); await p.waitForTimeout(100); await p.screenshot({ path: `${OUT}/two-${n}.png` }); } console.log('shot both views'); }
  if (a.k + b.k >= 3 && seen) break;
}
console.log('after the fight: A k/d', a.k + '/' + a.d, '· B k/d', b.k + '/' + b.d, '· scores agree:', a.k === b.d && b.k === a.d);
// B reloads the page mid-match and must come back as the same soldier
const idB = await B.evaluate(() => window.__app.profile.id);
await B.reload(); await B.waitForFunction(() => window.__app?.asset, null, { timeout: 60000 }); await B.evaluate(() => window.__app.headless()); await B.mouse.click(420, 200);
const back = await B.waitForFunction(() => window.__app.session?.phase === 'play' && window.__app.session.meP()?.seen, null, { timeout: 30000 }).then(() => true, () => false);
const b2 = back ? await B.evaluate(() => ({ id: window.__app.profile.id, k: window.__app.session.meP().k, d: window.__app.session.meP().d })) : null;
console.log('B reloaded the page → rejoined the running match:', back, b2 ? `same player: ${b2.id === idB}, score kept: ${b2.k}/${b2.d}` : '');
console.log('errors:', [...new Set(errors)].slice(0, 6).join(' | ') || 'none');
await browser.close();
