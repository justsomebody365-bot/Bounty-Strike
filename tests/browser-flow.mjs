// Full flow in a real browser against the real server: menu → Vs Bots lobby → match (scripted player) → results → loadout.
// Game logic runs without drawing; frames are rendered only for the screenshots.
import { chromium } from 'playwright';
const URL = process.argv[2] || 'http://localhost:8093/', OUT = process.argv[3] || '/tmp/bs', MODE = process.argv[4] || 'dm';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
const shot = async n => { await page.evaluate(() => window.__app.draw()); await page.waitForTimeout(120); await page.screenshot({ path: `${OUT}/f-${n}.png` }); console.log('shot', n); };
await page.goto(URL); await page.waitForFunction(() => window.__app?.asset, null, { timeout: 60000 });
await page.evaluate(() => window.__app.headless());
await shot('splash');
await page.mouse.click(420, 200);
await page.waitForFunction(() => window.__app.screen === 'menu', null, { timeout: 30000 });
console.log('net mode', await page.evaluate(() => window.__app.net.mode));
await page.waitForTimeout(600); await shot('menu');
await page.locator('button', { hasText: 'PLAY' }).first().click(); await page.waitForTimeout(300); await shot('play');
await page.locator('.mode', { hasText: 'VS BOTS' }).click(); await page.waitForFunction(() => window.__app.screen === 'lobby'); await page.waitForTimeout(500);
if (MODE === 'gunrun') await page.locator('.seg button', { hasText: 'Gun Run' }).click();
if (MODE === 'teams') await page.locator('.seg button', { hasText: '2 Teams' }).click();
await page.locator('.seg button', { hasText: MODE === 'teams' ? 'Iron Depot' : 'Sunken Temple' }).click(); await page.locator('.seg button', { hasText: 'Rookie' }).click(); await page.waitForTimeout(400);
if (MODE === 'dm') { for (let i = 0; i < 2; i++) { await page.locator('.slot button', { hasText: '✕' }).first().click(); await page.waitForTimeout(250); } }
await shot('lobby');
await page.locator('button', { hasText: 'START MATCH' }).click();
await page.waitForFunction(() => window.__app.session?.phase === 'countdown' || window.__app.session?.phase === 'play', null, { timeout: 30000 });
await page.waitForTimeout(1200); await shot('countdown');
// scripted player: face the nearest enemy, walk at them, shoot, buy
await page.evaluate(() => {
  const app = window.__app; window.__stats = { fired: 0, maxErr: 0, corr: 0 };
  window.__botIv = setInterval(() => {
    const S = app.session; if (!S?.info || S.phase !== 'play') return;
    const me = S.meP(); let best = null, bd = 1e9;
    for (const p of S.players.values()) { if (p.id === S.me || !p.alive || !S.enemy(p)) continue; const d = Math.hypot(p.pos.x - S.mePos.x, p.pos.z - S.mePos.z); if (d < bd) { bd = d; best = p; } }
    const I = app.input; I.keys.delete('KeyW'); I.kFire = false;
    if (best && S.body.alive) {
      const dx = best.pos.x - S.mePos.x, dy = best.pos.y + 1.2 - (S.mePos.y + 1.62), dz = best.pos.z - S.mePos.z;
      S.yaw = Math.atan2(-dx, -dz); S.pitch = Math.atan2(dy, Math.hypot(dx, dz));
      const los = S.gw.los(S.mePos.x, S.mePos.y + 1.62, S.mePos.z, best.pos.x, best.pos.y + 1.2, best.pos.z);
      if (bd > 7 || !los) I.keys.add('KeyW'); I.kFire = los; if (!los && Math.random() < 0.2) I.jump = true; else I.jump = false;
    }
    if (S.info.gm === 'dm') for (const w of [5, 3, 1]) if (!((S.body.own >> w) & 1) && S.money >= window.__W[w]) { app.net.send({ t: 'buy', it: 'w' + w }); break; }
    if (S.info.gm === 'dm' && S.body.alive && S.armor < 20 && S.money >= 900 && (S.body.own >> 3) & 1) app.net.send({ t: 'buy', it: 'vest' });
    window.__stats.corr = Math.max(window.__stats.corr, S.corr.length());
  }, 100);
});
await page.addScriptTag({ content: 'window.__W = [0,900,1300,2300,3200,3800,4500,6000];' });
const seen = new Set(), t0 = Date.now(); let last = '';
while (Date.now() - t0 < 420000) {
  await page.waitForTimeout(500);
  const s = await page.evaluate(() => { const a = window.__app, S = a.session, me = S?.meP?.(); return { screen: a.screen, ph: S?.phase, alive: S?.body?.alive, k: me?.k, d: me?.d, w: S?.body?.w, money: S?.money, hp: me?.hp, tl: S?.timeLeft, pend: S?.pending?.length, lvl: me?.lvl, vis: S ? [...S.players.values()].filter(p => p.id !== S.me && p.alive && S.gw.los(S.mePos.x, S.mePos.y + 1.6, S.mePos.z, p.pos.x, p.pos.y + 1.2, p.pos.z)).length : 0 }; });
  const line = JSON.stringify(s); if (line !== last && (Date.now() - t0) % 5000 < 600) console.log(Math.round((Date.now() - t0) / 1000) + 's', line); last = line;
  if (s.screen === 'results') { await page.waitForTimeout(800); await shot('results'); seen.add('results'); break; }
  if (s.ph !== 'play') { if (s.ph === 'end' && !seen.has('end')) { seen.add('end'); await shot('end'); } continue; }
  if (s.alive && s.vis && !seen.has('fp')) { seen.add('fp'); await shot('fp'); }
  else if (s.alive && s.vis && seen.has('fp') && !seen.has('tp') && Date.now() - t0 > 9000) { seen.add('tp'); await page.evaluate(() => window.__app.session.setView('tp')); await page.waitForTimeout(700); await shot('tp'); await page.waitForTimeout(300); if (s.vis) await shot('tp2'); await page.evaluate(() => window.__app.session.setView('fp')); }
  else if (s.alive && seen.has('tp') && !seen.has('shop') && MODE !== 'gunrun') { seen.add('shop'); await page.evaluate(() => window.__app.hud.toggleShop(true)); await page.waitForTimeout(300); await shot('shop'); await page.evaluate(() => window.__app.hud.closeShop()); }
  else if (seen.has('tp') && !seen.has('board') && s.k + s.d > 2) { seen.add('board'); await page.evaluate(() => window.__app.hud.toggleScore(true)); await page.waitForTimeout(700); await shot('board'); await page.evaluate(() => window.__app.hud.toggleScore(false)); }
  else if (!s.alive && !seen.has('death')) { seen.add('death'); await page.waitForTimeout(500); await shot('death'); }
  else if (s.alive && s.vis && s.w >= 3 && !seen.has('fp2')) { seen.add('fp2'); await shot('fp2'); }
}
await page.evaluate(() => clearInterval(window.__botIv));
console.log('seen', [...seen].join(','), Math.round((Date.now() - t0) / 1000) + 's', 'maxCorr', await page.evaluate(() => window.__stats.corr.toFixed(3)));
console.log('profile', JSON.stringify(await page.evaluate(() => { const p = window.__app.profile; return { lvl: p.level, xp: p.xp, coins: p.coins, stats: p.stats }; })));
if (seen.has('results')) {
  await page.locator('button', { hasText: 'MENU' }).click(); await page.waitForTimeout(600);
  await page.locator('button', { hasText: 'LOADOUT' }).click(); await page.waitForTimeout(900); await shot('loadout');
  await page.click('.back'); await page.waitForTimeout(300); await page.locator('button', { hasText: 'RANKS' }).click(); await page.waitForTimeout(600); await shot('ranks');
}
console.log('errors:', [...new Set(errors)].slice(0, 8).join(' | ') || 'none');
await browser.close();
