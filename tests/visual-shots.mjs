import { chromium } from 'playwright';
const base = process.argv[2] || 'http://localhost:5199/tests/visual/index.html', which = process.argv[3] || 'all', q = process.argv[4] || 'high';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1100, height: 560 } });
const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(base + '?q=' + q); await page.waitForFunction(() => window.__ready, null, { timeout: 90000 });
const shot = async n => { await page.waitForTimeout(150); await page.screenshot({ path: `/tmp/bs/v-${n}.png` }); console.log('shot', n); };
const S = {
  ruinsTop: () => page.evaluate(() => __view('ruins', [0, 46, 34], [0, 0, 2], [], 60)),
  ruinsEye: () => page.evaluate(() => __view('ruins', [14, 1.7, 9], [2, 2.2, -4], [{ x: 8, z: 3, yaw: 2.4, weapon: 3, speed: 4, name: 'Viper', col: '#ff6b5a' }, { x: 3.2, y: 1.6, z: -2.5, yaw: -0.6, weapon: 4, pitch: -0.15 }])),
  ruinsHall: () => page.evaluate(() => __view('ruins', [-21.5, 1.65, -3], [-14, 2.0, -16], [{ x: -15, z: -11.5, yaw: 0.2, weapon: 1 }])),
  depotTop: () => page.evaluate(() => __view('depot', [0, 44, 34], [0, 0, 2], [], 60)),
  depotEye: () => page.evaluate(() => __view('depot', [-9, 1.65, 3.2], [6, 2.2, -6], [{ x: -3, z: 0.5, yaw: 1.2, weapon: 5, team: 1, name: 'Rook', col: '#ff4d4d' }, { x: 1, y: 2.6, z: -7.6, yaw: 2.6, weapon: 4, team: 0, pitch: -0.3 }])),
  depotLane: () => page.evaluate(() => __view('depot', [-22.5, 1.65, -17], [-6, 1.5, -3], [{ x: -14, z: -9.5, yaw: -2.2, weapon: 2, team: 2 }])),
  soldiers: () => page.evaluate(() => __view('ruins', [0, 1.45, 14.6], [0, 1.0, 10], [0, 1, 2, 3, 4, 5, 6, 7].map(i => ({ x: -3.5 + i, z: 10.4 + (i % 2) * 0.5, yaw: Math.PI + (i - 3.5) * 0.12, weapon: i, team: i < 3 ? -1 : (i - 3) % 3, outfit: ['ranger', 'desert', 'arctic'][i % 3], pitch: (i - 3) * 0.12, speed: i === 2 ? 4.5 : 0 })), 50)),
  side: () => page.evaluate(() => __view('depot', [2.6, 1.3, 12], [0, 1.1, 12], [{ x: 0, z: 12, yaw: 0, weapon: 3 }, { x: 0, z: 13.2, yaw: 0, weapon: 0, pitch: 0.5 }, { x: 0, z: 10.8, yaw: 0, weapon: 6, pitch: -0.4 }], 55)),
  guns: () => page.evaluate(() => __guns('steel')),
  icons: () => page.evaluate(() => __icons()),
};
for (const k of Object.keys(S)) if (which === 'all' || which.split(',').includes(k)) { const t = Date.now(); await S[k](); await shot(k); console.log('  ', Date.now() - t, 'ms'); }
console.log('errors:', errors.slice(0, 6).join(' | ') || 'none');
await browser.close();
