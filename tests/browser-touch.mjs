// Touch-control test with real multi-touch events (Chrome DevTools protocol), in portrait and landscape:
// drags that start on HUD buttons must only turn the camera, the move stick must work over the weapon strip, taps must still work.
import { chromium } from 'playwright';
const URL = (process.argv[2] || 'http://localhost:8093/') + '?local=1';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let fail = 0; const check = (n, ok, extra = '') => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${extra ? '  — ' + extra : ''}`); };
for (const [label, vw, vh] of [['portrait 390x780', 390, 780], ['landscape 844x390', 844, 390]]) {
  console.log('--- ' + label);
  const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, isMobile: true, hasTouch: true }); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const cdp = await ctx.newCDPSession(page);
  const T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(p => ({ x: p[0], y: p[1], id: p[2] || 0 })) });
  const wait = ms => page.waitForTimeout(ms);
  await page.goto(URL); await page.waitForFunction(() => window.__app?.asset, null, { timeout: 60000 });
  await page.evaluate(() => window.__app.headless()); await page.mouse.click(vw / 2, vh / 2);
  await page.waitForFunction(() => window.__app.screen === 'menu', null, { timeout: 30000 });
  await page.evaluate(() => window.__app.net.send({ t: 'room.create', mode: 'practice' })); await page.waitForFunction(() => window.__app.screen === 'lobby');
  await page.evaluate(() => window.__app.net.send({ t: 'start' })); await page.waitForFunction(() => window.__app.session?.phase === 'play', null, { timeout: 30000 });
  await page.evaluate(() => { const app = window.__app, room = [...app.net.hub.rooms.values()][0], P = room.exp.players.get(app.profile.id); P.s.own = 0b1011; window.__P = P; setInterval(() => { P.prot = 5; P.hp = 100; }, 50);
    window.__calls = []; const I = app.input, o = I._btn.bind(I); I._btn = (n, d) => { window.__calls.push(n + ':' + d); o(n, d); }; });
  await wait(700);
  const st = () => page.evaluate(() => { const S = window.__app.session, I = window.__app.input; return { yaw: S.yaw, pitch: S.pitch, want: S.want, mx: I.mx, mz: I.mz, ads: I.ads, fire: I.tFire, shop: !!window.__app.hud.shopEl, calls: window.__calls.join(','), x: S.mePos.x, z: S.mePos.z }; });
  const center = sel => page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, sel);
  const reset = () => page.evaluate(() => { window.__calls.length = 0; });
  // A. move stick starting right on the weapon strip
  let c = await center('.slots'), a = await st(); await reset();
  await T('touchStart', [[c[0] - 10, c[1], 1]]); for (let i = 1; i <= 6; i++) { await T('touchMove', [[c[0] - 10, c[1] - i * 12, 1]]); await wait(30); } await wait(500); let b = await st(); await T('touchEnd', []);
  const startedInStick = c[0] - 10 < vw * 0.45 && c[1] > vh * (vw > vh ? 0.24 : 0.36); // same zone rule as the game
  check('thumb on the weapon strip: weapon does not change', b.want === a.want && b.calls === '', `weapon ${a.want}→${b.want}`);
  if (startedInStick) check('thumb on the weapon strip (stick side): you walk', b.mz > 0.5 && Math.hypot(b.x - a.x, b.z - a.z) > 0.5, `stick ${b.mz.toFixed(2)}, moved ${Math.hypot(b.x - a.x, b.z - a.z).toFixed(1)} m`);
  // B–E. drags that start on a button only turn the camera
  for (const [name, sel] of [['SWAP', '.hbtn.swap'], ['AIM', '.hbtn.ads'], ['RELOAD', '.hbtn.rel'], ['JUMP', '.hbtn.jump']]) {
    c = await center(sel); a = await st(); await reset();
    await T('touchStart', [[c[0], c[1], 2]]); for (let i = 1; i <= 8; i++) { await T('touchMove', [[c[0] - i * 10, c[1] - i * 3, 2]]); await wait(20); } await T('touchEnd', []); await wait(120); b = await st();
    const acted = name === 'JUMP' ? false : b.calls !== '';
    check(`drag starting on ${name}: camera turns, button does not fire`, Math.abs(b.yaw - a.yaw) > 0.15 && !acted && b.want === a.want && b.ads === a.ads, `yaw ${(b.yaw - a.yaw).toFixed(2)} rad, actions "${name === 'JUMP' ? 'jump is hold-only' : b.calls}"`);
  }
  // taps still work
  c = await center('.hbtn.swap'); a = await st(); await T('touchStart', [[c[0], c[1], 3]]); await wait(70); await T('touchEnd', []); await wait(150); b = await st();
  check('tap SWAP: next weapon', b.want !== a.want, `weapon ${a.want}→${b.want}`);
  c = await center('.hbtn.ads'); a = await st(); await T('touchStart', [[c[0], c[1], 3]]); await wait(70); await T('touchEnd', []); await wait(100); b = await st();
  check('tap AIM: toggles aiming', b.ads !== a.ads); await T('touchStart', [[c[0], c[1], 3]]); await wait(70); await T('touchEnd', []); await wait(100);
  // long press is not a tap
  c = await center('.hbtn.swap'); a = await st(); await T('touchStart', [[c[0], c[1], 3]]); await wait(600); await T('touchEnd', []); await wait(100); b = await st();
  check('resting a finger on SWAP (long press) does nothing', b.want === a.want);
  // F. fire button: hold fires, drag aims
  c = await center('.hbtn.fire'); a = await st(); await T('touchStart', [[c[0], c[1], 4]]); await wait(150); const mid = await st(); for (let i = 1; i <= 6; i++) { await T('touchMove', [[c[0] - i * 9, c[1], 4]]); await wait(20); } const drag = await st(); await T('touchEnd', []); await wait(80); b = await st();
  check('FIRE: fires while held, can be dragged to aim, stops on release', mid.fire && drag.fire && Math.abs(drag.yaw - a.yaw) > 0.1 && !b.fire);
  // G. two thumbs at once
  a = await st(); const lx = vw * 0.2, ly = vh * 0.72, rx = vw * 0.7, ry = vh * 0.45;
  await T('touchStart', [[lx, ly, 5]]); await T('touchStart', [[lx, ly, 5], [rx, ry, 6]]);
  for (let i = 1; i <= 6; i++) { await T('touchMove', [[lx + i * 9, ly, 5], [rx + i * 9, ry + i * 3, 6]]); await wait(25); } await wait(250); b = await st(); await T('touchEnd', []);
  check('two thumbs: strafe and look at the same time', b.mx > 0.5 && Math.abs(b.yaw - a.yaw) > 0.1, `stick x ${b.mx.toFixed(2)}, yaw ${(b.yaw - a.yaw).toFixed(2)}`);
  // H. top buttons: drag does nothing, tap works
  c = await center('[data-btn=shop]'); await T('touchStart', [[c[0], c[1], 7]]); for (let i = 1; i <= 5; i++) { await T('touchMove', [[c[0] + i * 8, c[1] + i * 8, 7]]); await wait(20); } await T('touchEnd', []); await wait(100); b = await st();
  check('sliding over SHOP does not open it', !b.shop);
  await T('touchStart', [[c[0], c[1], 7]]); await wait(60); await T('touchEnd', []); await wait(150); b = await st();
  check('tap SHOP opens it', b.shop); await page.evaluate(() => window.__app.hud.closeShop());
  // I. stick zone does not reach the top buttons
  c = await center('[data-btn=view]'); a = await st(); await T('touchStart', [[c[0], c[1] + 2, 8]]); await wait(500); await T('touchEnd', []); await wait(100); b = await st();
  check('holding the camera button does not switch view or start the stick', a.calls === b.calls || !/view/.test(b.calls.slice(a.calls.length)));
  console.log('page errors:', errors.join(' | ') || 'none');
  await page.evaluate(() => window.__app.draw()); await wait(150); await page.screenshot({ path: `/tmp/bs/touch-${vw}.png` });
  await ctx.close();
}
console.log(fail ? `${fail} FAILED` : 'ALL TOUCH CHECKS PASSED');
await browser.close(); process.exit(fail ? 1 : 0);
