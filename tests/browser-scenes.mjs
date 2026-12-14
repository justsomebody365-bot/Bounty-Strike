// Staged screenshots (offline mode, so the test can reach into the in-page server): third person, scope, rocket, railgun, teams on Iron Depot.
import { chromium } from 'playwright';
const URL = (process.argv[2] || 'http://localhost:8093/') + '?local=1', OUT = process.argv[3] || '/tmp/bs', Q = process.argv[4] || '';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
const shot = async n => { await page.evaluate(() => window.__app.draw()); await page.waitForTimeout(150); await page.screenshot({ path: `${OUT}/c-${n}.png` }); console.log('shot', n); };
await page.goto(URL); await page.waitForFunction(() => window.__app?.asset, null, { timeout: 60000 });
if (Q) await page.evaluate(q => window.__app.settings.set('quality', q), Q);
await page.evaluate(() => window.__app.headless());
await page.mouse.click(420, 200); await page.waitForFunction(() => window.__app.screen === 'menu', null, { timeout: 30000 });
await page.locator('button', { hasText: 'PLAY' }).first().click(); await page.waitForTimeout(200);
await page.locator('.mode', { hasText: 'VS BOTS' }).click(); await page.waitForFunction(() => window.__app.screen === 'lobby'); await page.waitForTimeout(300);
await page.locator('.seg button', { hasText: '2 Teams' }).click(); await page.locator('.seg button', { hasText: 'Iron Depot' }).click(); await page.locator('.seg button', { hasText: 'Rookie' }).click(); await page.waitForTimeout(200);
for (let i = 0; i < 2; i++) { await page.locator('button', { hasText: 'Add bot' }).click(); await page.waitForTimeout(200); }
await shot('lobby-teams');
await page.locator('button', { hasText: 'START MATCH' }).click();
await page.waitForFunction(() => window.__app.session?.phase === 'play', null, { timeout: 30000 });
await page.evaluate(() => {
  const app = window.__app, room = [...app.net.hub.rooms.values()][0], M = room.exp, P = M.players.get(app.profile.id);
  window.__T = { room, M, P };
  P.s.own = 255; P.money = 9000;
  window.__god = setInterval(() => { P.prot = 5; P.hp = 100; }, 50);
  // put me 8 m from the nearest enemy with a clear line of sight, looking at them
  window.__stage = (want, dist = 8) => {
    const S = app.session, W = M.world; let E = null, best = null;
    for (const q of M.players.values()) { if (!q.alive || !M.enemies(P, q)) continue;
      for (let a = 0; a < 6.28; a += 0.4) { const x = q.s.x + Math.sin(a) * dist, z = q.s.z + Math.cos(a) * dist, y = W.ground(x, z, q.s.y + 0.3, false);
        if (y < -1 || Math.abs(y - q.s.y) > 0.6 || W.blocked(x, z, y, 0.6) || !W.los(x, y + 1.6, z, q.s.x, q.s.y + 1.2, q.s.z)) continue; E = q; best = [x, y, z]; break; }
      if (E) break; }
    if (!E) return false;
    P.s.x = best[0]; P.s.y = best[1]; P.s.z = best[2]; P.s.vx = P.s.vz = 0; S.want = want; window.__E = E;
    return true;
  };
  window.__aim = () => { const S = app.session, E = window.__E, dx = E.s.x - S.mePos.x, dy = E.s.y + 1.25 - (S.mePos.y + 1.62), dz = E.s.z - S.mePos.z; S.yaw = Math.atan2(-dx, -dz); S.pitch = Math.atan2(dy, Math.hypot(dx, dz)); };
  window.__freeze = v => { room.paused = v; app.headless(!v); };
  window.__fire = (frames = 2) => { app.input.kFire = true; for (let i = 0; i < frames; i++) app.frame(1 / 30, true); app.input.kFire = false; };
});
const stage = async (want, dist) => { for (let i = 0; i < 20; i++) { if (await page.evaluate(([w, d]) => window.__stage(w, d), [want, dist])) return true; await page.waitForTimeout(300); } return false; };
const settle = async () => { for (let i = 0; i < 8; i++) { await page.evaluate(() => window.__aim()); await page.waitForTimeout(90); } };
// 1. third person, rifle
await page.evaluate(() => window.__app.session.setView('tp')); await stage(3, 7); await settle();
await page.evaluate(() => { window.__freeze(true); window.__aim(); window.__app.frame(1 / 30, true); }); await shot('tp-aim');
await page.evaluate(() => window.__fire(2)); await shot('tp-fire');
// 2. first person, rifle
await page.evaluate(() => { window.__freeze(false); window.__app.session.setView('fp'); }); await stage(3, 6); await settle();
await page.evaluate(() => { window.__freeze(true); window.__aim(); window.__fire(2); }); await shot('fp-fire');
// 3. LMG first person + scoreboard
await page.evaluate(() => window.__freeze(false)); await stage(5, 9); await settle();
await page.evaluate(() => { window.__freeze(true); window.__aim(); window.__fire(3); }); await shot('fp-lmg');
// 4. sniper scope
await page.evaluate(() => window.__freeze(false)); await stage(4, 16); await page.evaluate(() => { window.__app.input.ads = true; }); await settle(); await settle();
await page.evaluate(() => { window.__freeze(true); window.__aim(); window.__app.frame(1 / 30, true); }); await shot('scope');
await page.evaluate(() => { window.__app.input.ads = false; });
// 5. railgun, third person
await page.evaluate(() => { window.__freeze(false); window.__app.session.setView('tp'); }); await stage(7, 10); await settle();
await page.evaluate(() => { window.__freeze(true); window.__aim(); window.__fire(2); window.__app.frame(1 / 30, true); }); await shot('rail');
// 6. rocket: fire, let it fly, catch the blast
await page.evaluate(() => { window.__freeze(false); window.__app.session.setView('fp'); }); await stage(6, 11); await settle(); await settle();
await page.evaluate(() => { window.__aim(); window.__app.input.kFire = true; }); await page.waitForTimeout(120); await page.evaluate(() => { window.__app.input.kFire = false; });
for (let i = 0; i < 40; i++) { if (await page.evaluate(() => window.__app.fx.rings.some(r => r.m.visible))) break; await page.waitForTimeout(16); }
await page.evaluate(() => { window.__freeze(true); }); await shot('rocket');
// 7. shop + scoreboard (teams)
await page.evaluate(() => { window.__freeze(false); window.__app.hud.toggleScore(true); }); await page.waitForTimeout(700); await shot('board-teams');
await page.evaluate(() => { window.__app.hud.toggleScore(false); });
console.log('state', JSON.stringify(await page.evaluate(() => { const S = window.__app.session, me = S.meP(); return { k: me.k, d: me.d, w: S.body.w, own: S.body.own, money: S.money, view: S.view }; })));
console.log('errors:', [...new Set(errors)].slice(0, 8).join(' | ') || 'none');
await browser.close();
