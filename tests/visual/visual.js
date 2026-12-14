// Visual test bench: renders single frames of maps, soldiers and guns for screenshot review (no game loop).
import * as THREE from 'three';
import { World } from '../../client/render/world.js';
import { World as GameWorld } from '../../shared/map.js';
import { loadSoldier, Soldier } from '../../client/render/soldier.js';
import { buildGun, gunIcon, GUN_IDS } from '../../client/render/guns.js';
import { Settings } from '../../client/settings.js';
const settings = new Settings(); settings.v.quality = new URLSearchParams(location.search).get('q') || 'high';
const W = new World(document.body, settings);
const asset = await loadSoldier();
let soldiers = [], extra = [];
window.__W = W;
window.__view = (mapId, cam, look, list = [], fov = 72) => {
  const gw = new GameWorld(mapId); W.setMap(gw);
  for (const s of soldiers) { W.scene.remove(s.root); s.dispose(); } soldiers = [];
  for (const e of extra) W.scene.remove(e); extra = [];
  for (const o of list) {
    const s = new Soldier(asset, { outfit: o.outfit, team: o.team ?? -1, finish: o.finish || 'steel', weapon: o.weapon || 0 });
    s.root.position.set(o.x, o.y ?? Math.max(0, gw.ground(o.x, o.z, 5)), o.z); s.root.rotation.y = o.yaw || 0; if (o.name) s.setTag(o.name, o.col || '#fff');
    W.scene.add(s.root); for (let i = 0; i < 40; i++) s.update(0.033, { speed: o.speed || 0, pitch: o.pitch || 0, reloading: false }); soldiers.push(s);
  }
  W.camera.fov = fov; W.camera.updateProjectionMatrix();
  W.camera.position.set(...cam); W.camera.lookAt(...look); W.vmVisible = false;
  W.render(0.016); W.render(0.016);
};
window.__guns = (finish = 'steel') => {
  const gw = new GameWorld('depot'); W.setMap(gw);
  for (const e of extra) W.scene.remove(e); extra = [];
  GUN_IDS.forEach((id, i) => { const g = buildGun(i, finish); g.position.set(-2.2 + (i % 4) * 1.5, 1.5 - Math.floor(i / 4) * 0.7, -14); g.rotation.y = -Math.PI / 2 + 0.5; W.scene.add(g); extra.push(g); });
  W.camera.fov = 40; W.camera.updateProjectionMatrix(); W.camera.position.set(0, 1.3, -10.2); W.camera.lookAt(0, 1.15, -14); W.render(0.016); W.render(0.016);
};
window.__icons = () => { const el = document.getElementById('icons'); el.style.display = 'flex'; el.replaceChildren(...GUN_IDS.map((_, i) => gunIcon(i, ['steel', 'ember', 'gold', 'ice'][i % 4]))); };
window.__ready = true;
