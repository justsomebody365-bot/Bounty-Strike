// QA sweep (offline mode): HUD overlap on many phone sizes, first-person view at every pitch, aiming down sights with every gun,
// reload / swap poses, both maps. Prints overlaps and console warnings; writes contact sheets for review.
import { chromium } from 'playwright';
const URL = (process.argv[2] || 'http://localhost:8093/') + '?local=1', OUT = process.argv[3] || '/tmp/bs/qa';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true }); const page = await ctx.newPage();
const errors = [], warns = new Set(); page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if ((m.type() === 'warning' || m.type() === 'error') && !/Failed to load resource|GPU stall|Automatic fallback/.test(m.text())) warns.add(m.text().slice(0, 160)); });
const shot = async n => { await page.evaluate(() => window.__app.draw()); await page.waitForTimeout(120); await page.screenshot({ path: `${OUT}/${n}.png` }); };
const start = async (map) => {
  await page.evaluate(m => { const a = window.__app; a.net.send({ t: 'room.create', mode: 'practice' }); setTimeout(() => { a.net.send({ t: 'set', k: 'map', v: m }); a.net.send({ t: 'set', k: 'diff', v: 0 }); a.net.send({ t: 'start' }); }, 400); }, map);
  await page.waitForFunction(() => window.__app.session?.phase === 'play', null, { timeout: 40000 });
  await page.evaluate(() => { const app = window.__app, room = [...app.net.hub.rooms.values()][0], M = room.exp, P = M.players.get(app.profile.id); window.__T = { room, M, P }; P.s.own = 255; P.money = 9000; clearInterval(window.__god); window.__god = setInterval(() => { P.prot = 5; P.hp = 100; }, 50); for (const q of M.players.values()) if (q !== P) { q.s.x = 0; q.s.z = 0; } });
};
await page.goto(URL); await page.waitForFunction(() => window.__app?.asset, null, { timeout: 60000 });
await page.evaluate(() => window.__app.headless()); await page.mouse.click(420, 200);
await page.waitForFunction(() => window.__app.screen === 'menu', null, { timeout: 30000 });
await start('ruins'); await page.waitForTimeout(600);
// ---- 1. HUD overlap sweep
const sizes = [[360, 560], [360, 740], [390, 664], [390, 844], [430, 932], [568, 320], [667, 375], [740, 360], [844, 390], [932, 430]];
for (const [w, h] of sizes) {
  await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(250);
  const res = await page.evaluate(() => {
    const q = s => [...document.querySelectorAll(s)].filter(e => e.offsetParent !== null || getComputedStyle(e).position === 'fixed'), R = e => e.getBoundingClientRect();
    const items = [['top buttons', q('.topl')[0]], ['timer+score', q('.topc')[0]], ['vitals', q('.vitals')[0]], ['weapon panel', q('.weapon')[0]], ['FIRE', q('.hbtn.fire')[0]], ['AIM', q('.hbtn.ads')[0]], ['JUMP', q('.hbtn.jump')[0]], ['RELOAD', q('.hbtn.rel')[0]], ['SWAP', q('.hbtn.swap')[0]]].filter(i => i[1]);
    const out = [], hit = (a, b) => a.left < b.right - 2 && b.left < a.right - 2 && a.top < b.bottom - 2 && b.top < a.bottom - 2;
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) if (hit(R(items[i][1]), R(items[j][1]))) out.push(items[i][0] + ' × ' + items[j][0]);
    const cx = innerWidth / 2, cy = innerHeight / 2; for (const [n, e] of items) { const r = R(e); if (r.left < cx + 30 && r.right > cx - 30 && r.top < cy + 30 && r.bottom > cy - 30) out.push(n + ' covers the crosshair'); if (r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.left < -1 || r.top < -1) out.push(n + ' off-screen'); }
    return out;
  });
  console.log(`${w}x${h}: ${res.length ? 'OVERLAP → ' + res.join('; ') : 'ok'}`);
}
await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(300);
// ---- 2. first-person pitch sweep (rifle), reload + swap poses
const pose = (w, pitch, o = {}) => page.evaluate(([w, pitch, o]) => { const app = window.__app, S = app.session, P = window.__T.P; P.s.x = 0; P.s.y = 0; P.s.z = 13; P.s.vx = P.s.vz = 0; S.want = w; S.yaw = 0.35; S.pitch = pitch; app.input.ads = !!o.ads; S.setView(o.tp ? 'tp' : 'fp'); }, [w, pitch, o]);
const settle = async (ms = 900) => { await page.waitForTimeout(ms); };
const names = [];
for (const p of [-1.2, -0.6, 0, 0.6, 1.2]) { await pose(3, p); await settle(700); await shot('pitch' + p); names.push('pitch' + p); }
await pose(3, 0); await settle(600); await page.evaluate(() => { window.__app.input.reload = true; }); await page.evaluate(() => { window.__T.P.s.am[3] = 5; }); await page.waitForTimeout(200); await page.evaluate(() => { window.__app.input.reload = true; }); await page.waitForTimeout(700); await shot('reload'); names.push('reload');
await pose(3, -0.3, { tp: 1 }); await settle(800); await shot('tp-down'); names.push('tp-down');
await pose(3, 0.5, { tp: 1 }); await settle(500); await shot('tp-up'); names.push('tp-up');
// ---- 3. aim down sights with every gun
for (let w = 0; w < 8; w++) { await pose(w, 0, { ads: 1 }); await settle(1100); await shot('ads' + w); names.push('ads' + w); }
await page.evaluate(() => { window.__app.input.ads = false; });
console.log('SHOTS ' + names.join(','));
console.log('warnings:', [...warns].slice(0, 8).join(' | ') || 'none');
console.log('errors:', [...new Set(errors)].slice(0, 6).join(' | ') || 'none');
await browser.close();
