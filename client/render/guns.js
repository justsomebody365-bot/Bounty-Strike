// Procedural weapon models. Each gun is authored in side view (x = towards the muzzle, y = up, z = thickness, metres)
// and built into a group that points down -Z, with anchors for the muzzle and both hands. The same part lists draw the 2D shop icons.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FINISHES } from '../../shared/data.js';

// part: [material, shape, ...]   b: box [x,y,z, len,height,thick, rotZ] · c: cylinder along x [x,y,z, len,radius,_,rotZ] · k: cone [x,y,z, len,radius]
//                                p: side-profile polygon extruded with bevelled edges [points, thickness, z]
const grip = (x, y) => [[x - 0.022, y], [x + 0.023, y], [x + 0.008, y - 0.06], [x - 0.007, y - 0.115], [x - 0.052, y - 0.108], [x - 0.038, y - 0.05]];
const DEF = {
  pistol: { muzzle: [0.195, 0.052], grip: [-0.022, -0.03], fore: [-0.005, -0.062], sight: 0.082, len: 0.25, parts: [
    ['metal', 'p', [[-0.045, 0.03], [0.176, 0.03], [0.182, 0.04], [0.182, 0.068], [0.17, 0.072], [-0.045, 0.072]], 0.03], ['body', 'p', [[-0.04, 0.0], [0.13, 0.006], [0.176, 0.014], [0.176, 0.031], [-0.045, 0.031]], 0.027],
    ['grip', 'p', [[-0.047, 0.03], [0.002, 0.03], [0.012, 0.0], [-0.012, -0.096], [-0.064, -0.088], [-0.052, -0.02]], 0.03], ['grip', 'b', -0.036, -0.099, 0, 0.056, 0.012, 0.032, 0.085],
    ['metal', 'b', 0.045, -0.024, 0, 0.062, 0.006, 0.012], ['metal', 'b', 0.074, -0.01, 0, 0.006, 0.03, 0.012], ['metal', 'b', 0.03, -0.006, 0, 0.006, 0.02, 0.008, 0.2],
    ['metal', 'c', 0.186, 0.052, 0, 0.014, 0.0085], ['grip', 'b', 0.06, 0.06, 0.0152, 0.042, 0.013, 0.002], ['metal', 'b', -0.03, 0.078, 0, 0.012, 0.011, 0.02], ['metal', 'b', 0.165, 0.078, 0, 0.006, 0.011, 0.006],
    ['grip', 'b', -0.022, 0.052, 0, 0.004, 0.03, 0.032], ['grip', 'b', -0.012, 0.052, 0, 0.004, 0.03, 0.032], ['grip', 'b', -0.032, 0.052, 0, 0.004, 0.03, 0.032]] },
  smg: { muzzle: [0.44, 0.04], grip: [-0.025, -0.045], fore: [0.222, -0.05], sight: 0.114, len: 0.74, parts: [
    ['body', 'p', [[-0.08, 0.0], [0.245, 0.0], [0.272, 0.02], [0.272, 0.076], [-0.05, 0.076], [-0.08, 0.05]], 0.046], ['metal', 'c', 0.315, 0.04, 0, 0.1, 0.021], ['metal', 'c', 0.395, 0.04, 0, 0.09, 0.012],
    ['grip', 'b', 0.3, 0.04, 0, 0.012, 0.046, 0.046], ['grip', 'b', 0.33, 0.04, 0, 0.012, 0.046, 0.046], ['metal', 'b', 0.09, 0.083, 0, 0.27, 0.012, 0.024], ['metal', 'b', -0.03, 0.101, 0, 0.014, 0.026, 0.026], ['metal', 'b', 0.215, 0.1, 0, 0.01, 0.024, 0.01],
    ['grip', 'p', [[0.098, 0.0], [0.152, 0.0], [0.144, -0.172], [0.092, -0.172]], 0.026], ['grip', 'p', grip(-0.027, 0.0), 0.032], ['grip', 'p', [[0.2, 0.0], [0.246, 0.0], [0.24, -0.082], [0.205, -0.082]], 0.03],
    ['metal', 'b', -0.18, 0.058, 0.015, 0.2, 0.012, 0.012], ['metal', 'b', -0.18, 0.058, -0.015, 0.2, 0.012, 0.012], ['grip', 'b', -0.287, 0.035, 0, 0.022, 0.1, 0.042],
    ['metal', 'b', 0.04, -0.03, 0, 0.07, 0.006, 0.012], ['grip', 'b', 0.09, 0.05, 0.0235, 0.06, 0.016, 0.002], ['metal', 'b', 0.03, -0.008, 0, 0.006, 0.02, 0.008, 0.2]] },
  shotgun: { muzzle: [0.82, 0.062], grip: [-0.1, -0.028], fore: [0.36, 0.012], sight: 0.092, len: 1.2, parts: [
    ['metal', 'p', [[-0.07, 0.005], [0.19, 0.005], [0.19, 0.08], [-0.04, 0.08], [-0.07, 0.052]], 0.046], ['metal', 'c', 0.5, 0.062, 0, 0.63, 0.0155], ['metal', 'c', 0.44, 0.03, 0, 0.5, 0.0145], ['metal', 'c', 0.7, 0.03, 0, 0.02, 0.018],
    ['metal', 'b', 0.66, 0.046, 0, 0.02, 0.064, 0.022], ['wood', 'p', [[0.27, 0.002], [0.45, 0.002], [0.456, 0.02], [0.45, 0.054], [0.27, 0.054], [0.264, 0.02]], 0.056],
    ['grip', 'b', 0.31, 0.028, 0, 0.008, 0.054, 0.058], ['grip', 'b', 0.36, 0.028, 0, 0.008, 0.054, 0.058], ['grip', 'b', 0.41, 0.028, 0, 0.008, 0.054, 0.058],
    ['wood', 'p', [[-0.07, 0.062], [-0.07, 0.0], [-0.125, -0.038], [-0.36, -0.078], [-0.372, -0.07], [-0.372, 0.03], [-0.2, 0.052]], 0.04], ['grip', 'b', -0.379, -0.02, 0, 0.014, 0.108, 0.042],
    ['metal', 'b', 0.0, -0.018, 0, 0.08, 0.006, 0.012], ['metal', 'b', 0.0, 0.0, 0, 0.006, 0.02, 0.008, 0.2], ['metal', 'b', 0.4, 0.082, 0, 0.6, 0.004, 0.01], ['metal', 'b', 0.8, 0.088, 0, 0.008, 0.008, 0.006], ['grip', 'b', 0.07, 0.03, 0.0235, 0.08, 0.02, 0.002]] },
  rifle: { muzzle: [0.72, 0.054], grip: [-0.058, -0.045], fore: [0.36, 0.02], sight: 0.139, len: 1.07, parts: [
    ['body', 'p', [[-0.10, 0.015], [0.20, 0.015], [0.20, 0.086], [0.16, 0.093], [-0.07, 0.093], [-0.10, 0.07]], 0.046], ['metal', 'p', [[-0.07, -0.022], [0.13, -0.022], [0.136, 0.018], [-0.07, 0.018]], 0.04],
    ['body', 'p', [[0.20, 0.022], [0.50, 0.03], [0.50, 0.08], [0.20, 0.086]], 0.05], ['grip', 'b', 0.26, 0.055, 0, 0.034, 0.012, 0.054], ['grip', 'b', 0.32, 0.055, 0, 0.034, 0.012, 0.054], ['grip', 'b', 0.38, 0.055, 0, 0.034, 0.012, 0.054], ['grip', 'b', 0.44, 0.055, 0, 0.034, 0.012, 0.054],
    ['metal', 'b', 0.2, 0.099, 0, 0.52, 0.012, 0.022], ['metal', 'c', 0.58, 0.054, 0, 0.17, 0.011], ['metal', 'b', 0.51, 0.062, 0, 0.03, 0.044, 0.03], ['metal', 'c', 0.688, 0.054, 0, 0.062, 0.0155],
    ['grip', 'p', [[0.06, -0.02], [0.116, -0.02], [0.136, -0.10], [0.152, -0.166], [0.102, -0.177], [0.086, -0.10]], 0.026], ['grip', 'p', grip(-0.052, -0.02), 0.03],
    ['metal', 'b', 0.0, -0.047, 0, 0.076, 0.006, 0.012], ['metal', 'b', 0.0, -0.03, 0, 0.006, 0.02, 0.008, 0.2], ['metal', 'c', -0.17, 0.06, 0, 0.16, 0.0145],
    ['grip', 'p', [[-0.33, 0.087], [-0.18, 0.087], [-0.16, 0.062], [-0.17, 0.035], [-0.25, 0.03], [-0.33, -0.03], [-0.347, -0.03], [-0.347, 0.082]], 0.036],
    ['metal', 'b', 0.08, 0.112, 0, 0.074, 0.014, 0.03], ['metal', 'b', 0.08, 0.137, 0, 0.062, 0.044, 0.036], ['glowR', 'b', 0.05, 0.139, 0, 0.004, 0.026, 0.024], ['lens', 'b', 0.11, 0.139, 0, 0.004, 0.03, 0.028],
    ['metal', 'b', 0.47, 0.115, 0, 0.012, 0.03, 0.008], ['metal', 'b', -0.085, 0.086, 0, 0.03, 0.012, 0.032], ['grip', 'b', 0.06, 0.066, 0.0235, 0.062, 0.018, 0.002]] },
  sniper: { muzzle: [1.06, 0.055], grip: [-0.085, -0.035], fore: [0.36, 0.014], sight: 0.135, len: 1.55, parts: [
    ['body', 'p', [[-0.12, 0.01], [0.30, 0.01], [0.30, 0.035], [0.26, 0.076], [-0.10, 0.076], [-0.12, 0.05]], 0.046], ['body', 'p', [[0.30, 0.012], [0.52, 0.02], [0.52, 0.05], [0.30, 0.06]], 0.044],
    ['metal', 'c', 0.67, 0.055, 0, 0.72, 0.0135], ['metal', 'b', 1.02, 0.055, 0, 0.075, 0.04, 0.05], ['grip', 'b', 1.005, 0.055, 0, 0.012, 0.022, 0.054], ['grip', 'b', 1.035, 0.055, 0, 0.012, 0.022, 0.054],
    ['body', 'p', [[-0.12, 0.072], [-0.12, 0.01], [-0.2, -0.02], [-0.42, -0.05], [-0.47, -0.05], [-0.47, 0.087], [-0.3, 0.087], [-0.25, 0.072]], 0.042], ['grip', 'b', -0.33, 0.012, 0, 0.1, 0.032, 0.046],
    ['grip', 'b', -0.33, 0.097, 0, 0.16, 0.02, 0.036], ['grip', 'b', -0.479, 0.018, 0, 0.016, 0.138, 0.046], ['grip', 'p', grip(-0.078, 0.01), 0.03], ['metal', 'b', 0.08, -0.02, 0, 0.085, 0.06, 0.032],
    ['metal', 'b', -0.04, 0.056, 0.036, 0.012, 0.012, 0.04], ['metal', 'b', -0.04, 0.05, 0.058, 0.02, 0.02, 0.02], ['metal', 'c', 0.08, 0.135, 0, 0.3, 0.02], ['metal', 'c', 0.27, 0.135, 0, 0.09, 0.034], ['metal', 'c', -0.1, 0.135, 0, 0.07, 0.028],
    ['metal', 'b', 0.08, 0.165, 0, 0.03, 0.03, 0.03], ['metal', 'b', 0.08, 0.135, 0.03, 0.03, 0.03, 0.03], ['metal', 'b', 0.0, 0.105, 0, 0.022, 0.04, 0.03], ['metal', 'b', 0.16, 0.105, 0, 0.022, 0.04, 0.03], ['lens', 'c', 0.316, 0.135, 0, 0.004, 0.03],
    ['metal', 'c', 0.42, 0.006, 0.02, 0.2, 0.006], ['metal', 'c', 0.42, 0.006, -0.02, 0.2, 0.006], ['metal', 'b', 0.0, -0.014, 0, 0.07, 0.006, 0.012]] },
  lmg: { muzzle: [0.9, 0.06], grip: [-0.125, -0.045], fore: [0.4, 0.012], sight: 0.138, len: 1.36, parts: [
    ['body', 'p', [[-0.14, 0.0], [0.30, 0.0], [0.30, 0.096], [0.26, 0.106], [-0.11, 0.106], [-0.14, 0.07]], 0.06], ['metal', 'b', 0.08, 0.114, 0, 0.3, 0.02, 0.052], ['metal', 'b', 0.14, 0.136, 0, 0.012, 0.03, 0.012], ['metal', 'b', 0.25, 0.136, 0, 0.012, 0.03, 0.012], ['metal', 'b', 0.195, 0.153, 0, 0.13, 0.012, 0.014],
    ['metal', 'c', 0.58, 0.06, 0, 0.54, 0.017], ['metal', 'b', 0.43, 0.086, 0, 0.24, 0.022, 0.044], ['grip', 'b', 0.34, 0.088, 0, 0.026, 0.024, 0.03], ['grip', 'b', 0.4, 0.088, 0, 0.026, 0.024, 0.03], ['grip', 'b', 0.46, 0.088, 0, 0.026, 0.024, 0.03], ['grip', 'b', 0.52, 0.088, 0, 0.026, 0.024, 0.03],
    ['metal', 'c', 0.45, 0.03, 0, 0.3, 0.009], ['metal', 'c', 0.87, 0.06, 0, 0.06, 0.022], ['body', 'p', [[0.30, 0.0], [0.5, 0.01], [0.5, 0.04], [0.30, 0.046]], 0.05],
    ['grip', 'p', [[0.02, -0.005], [0.19, -0.005], [0.19, -0.14], [0.02, -0.14]], 0.1], ['body', 'b', 0.105, -0.075, 0, 0.176, 0.03, 0.104], ['grip', 'p', grip(-0.118, 0.0), 0.032],
    ['grip', 'p', [[-0.14, 0.092], [-0.14, 0.02], [-0.3, -0.01], [-0.44, -0.02], [-0.44, 0.1], [-0.3, 0.102]], 0.042], ['metal', 'b', -0.448, 0.04, 0, 0.014, 0.128, 0.046],
    ['metal', 'c', 0.66, -0.03, 0.035, 0.2, 0.007, 0, -1.15], ['metal', 'c', 0.66, -0.03, -0.035, 0.2, 0.007, 0, -1.15], ['metal', 'b', 0.6, 0.035, 0, 0.03, 0.03, 0.05],
    ['metal', 'b', -0.06, 0.126, 0, 0.014, 0.026, 0.026], ['metal', 'b', 0.5, 0.12, 0, 0.012, 0.03, 0.008], ['metal', 'b', -0.06, -0.03, 0, 0.07, 0.006, 0.012]] },
  launcher: { muzzle: [0.74, 0.07], grip: [0.03, -0.045], fore: [0.262, -0.05], sight: 0.16, len: 1.2, parts: [
    ['body', 'c', 0.05, 0.07, 0, 0.9, 0.05], ['wood', 'c', -0.12, 0.07, 0, 0.26, 0.055], ['metal', 'k', -0.5, 0.07, 0, -0.14, 0.075], ['metal', 'c', 0.48, 0.07, 0, 0.055, 0.058], ['metal', 'c', 0.1, 0.07, 0, 0.05, 0.057], ['metal', 'c', -0.3, 0.07, 0, 0.05, 0.057],
    ['warn', 'k', 0.62, 0.07, 0, 0.22, 0.05], ['metal', 'c', 0.52, 0.07, 0, 0.04, 0.03], ['grip', 'p', grip(0.035, 0.02), 0.032], ['grip', 'p', [[0.24, 0.02], [0.286, 0.02], [0.28, -0.07], [0.245, -0.07]], 0.03],
    ['metal', 'b', 0.12, 0.15, 0.045, 0.065, 0.065, 0.012], ['metal', 'b', 0.12, 0.118, 0.045, 0.02, 0.02, 0.012], ['lens', 'b', 0.153, 0.15, 0.045, 0.004, 0.05, 0.008], ['grip', 'b', -0.2, 0.005, 0, 0.11, 0.05, 0.055], ['metal', 'b', 0.15, 0.012, 0, 0.26, 0.016, 0.02]] },
  railgun: { muzzle: [0.8, 0.048], grip: [-0.068, -0.045], fore: [0.22, -0.05], sight: 0.14, len: 1.2, parts: [
    ['body', 'p', [[-0.16, 0.0], [0.16, 0.0], [0.2, 0.02], [0.2, 0.086], [0.16, 0.106], [-0.13, 0.106], [-0.16, 0.07]], 0.062], ['metal', 'p', [[0.12, 0.075], [0.74, 0.075], [0.74, 0.1], [0.16, 0.11]], 0.042], ['metal', 'p', [[0.12, 0.022], [0.74, 0.022], [0.74, -0.003], [0.16, -0.012]], 0.042],
    ['glow', 'c', 0.43, 0.048, 0, 0.6, 0.012], ['body', 'c', 0.26, 0.048, 0, 0.03, 0.05], ['body', 'c', 0.38, 0.048, 0, 0.03, 0.05], ['body', 'c', 0.5, 0.048, 0, 0.03, 0.05], ['body', 'c', 0.62, 0.048, 0, 0.03, 0.05],
    ['metal', 'b', 0.757, 0.048, 0, 0.045, 0.108, 0.052], ['grip', 'p', [[-0.16, 0.088], [-0.16, 0.02], [-0.3, -0.01], [-0.4, -0.015], [-0.4, 0.09], [-0.3, 0.097]], 0.044], ['metal', 'b', -0.407, 0.035, 0, 0.014, 0.115, 0.05],
    ['grip', 'p', grip(-0.062, 0.0), 0.032], ['grip', 'p', [[0.2, 0.0], [0.246, 0.0], [0.24, -0.078], [0.205, -0.078]], 0.03], ['glow', 'b', -0.02, 0.109, 0, 0.11, 0.008, 0.024], ['glow', 'b', 0.02, 0.05, 0.0315, 0.1, 0.01, 0.002],
    ['metal', 'b', 0.05, 0.13, 0, 0.085, 0.04, 0.032], ['glow', 'b', 0.008, 0.132, 0, 0.004, 0.024, 0.02], ['metal', 'b', 0.0, -0.03, 0, 0.07, 0.006, 0.012]] },
};
export const GUN_IDS = Object.keys(DEF);
export const gunDef = i => DEF[GUN_IDS[i]];

const matCache = new Map();
function mats(finishId) {
  if (matCache.has(finishId)) return matCache.get(finishId);
  const f = FINISHES.find(x => x.id === finishId) || FINISHES[0], gold = f.id === 'gold';
  const m = {
    metal: new THREE.MeshStandardMaterial({ color: gold ? 0x6a5420 : 0x23262b, metalness: 0.9, roughness: 0.34 }),
    body: new THREE.MeshStandardMaterial({ color: f.c, metalness: gold ? 1 : 0.55, roughness: gold ? 0.22 : 0.42 }),
    grip: new THREE.MeshStandardMaterial({ color: f.a, metalness: 0.15, roughness: 0.72 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x7a4a26, metalness: 0, roughness: 0.55 }),
    warn: new THREE.MeshStandardMaterial({ color: 0x9a3324, metalness: 0.4, roughness: 0.5 }),
    lens: new THREE.MeshStandardMaterial({ color: 0x1a3a6a, metalness: 1, roughness: 0.05 }),
    glow: new THREE.MeshStandardMaterial({ color: 0x8ff3ff, emissive: 0x39d8ff, emissiveIntensity: 3 }),
    glowR: new THREE.MeshStandardMaterial({ color: 0xff5544, emissive: 0xff2a1a, emissiveIntensity: 2.5 }),
  };
  matCache.set(finishId, m); return m;
}
const geoCache = new Map();
function geos(id) {
  if (geoCache.has(id)) return geoCache.get(id);
  const by = {};
  for (const part of DEF[id].parts) {
    const [mat, sh] = part; let g;
    if (sh === 'p') {
      const [, , pts, th, z = 0] = part, shape = new THREE.Shape(pts.map(q => new THREE.Vector2(q[0], q[1]))), bv = Math.min(0.0035, th * 0.14);
      g = new THREE.ExtrudeGeometry(shape, { depth: th - bv * 2, bevelEnabled: true, bevelThickness: bv, bevelSize: bv, bevelOffset: -bv, bevelSegments: 2, steps: 1, curveSegments: 4 }).translate(0, 0, z - th / 2 + bv);
    } else {
      const [, , x, y, z, a, b, c, rz] = part;
      if (sh === 'b') g = new RoundedBoxGeometry(a, b, c, 1, Math.min(a, b, c) * 0.2);
      else if (sh === 'c') g = new THREE.CylinderGeometry(b, b, a, 16).rotateZ(-Math.PI / 2);
      else g = new THREE.ConeGeometry(b, Math.abs(a), 16).rotateZ(a < 0 ? Math.PI / 2 : -Math.PI / 2);
      if (rz) g.rotateZ(rz);
      g.translate(x, y, z);
    }
    g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv');
    (by[mat] || (by[mat] = [])).push(g);
  }
  const out = {}; for (const k of Object.keys(by)) { out[k] = mergeGeometries(by[k]).rotateY(Math.PI / 2); for (const g of by[k]) g.dispose(); }
  geoCache.set(id, out); return out;
}

/** Returns a group pointing down -Z with .muzzle / .grip / .fore anchors and .def. */
export function buildGun(index, finishId = 'steel', shadows = true) {
  const id = GUN_IDS[index] || 'pistol', d = DEF[id], G = new THREE.Group(), M = mats(finishId), geo = geos(id);
  for (const k of Object.keys(geo)) { const m = new THREE.Mesh(geo[k], M[k]); m.castShadow = shadows; G.add(m); }
  const anchor = (p) => { const o = new THREE.Object3D(); o.position.set(0, p[1], -p[0]); G.add(o); return o; };
  G.muzzle = anchor(d.muzzle); G.grip = anchor(d.grip); G.fore = anchor(d.fore); G.def = d; G.gunId = id;
  return G;
}

/** Flat side-view icon of a weapon, drawn from the same part list. */
export function gunIcon(index, finishId = 'steel', w = 220, h = 90) {
  const id = GUN_IDS[index], d = DEF[id], f = FINISHES.find(x => x.id === finishId) || FINISHES[0];
  const c = document.createElement('canvas'), pr = 2; c.width = w * pr; c.height = h * pr; const g = c.getContext('2d');
  const col = { metal: '#3a4048', body: '#' + f.c.toString(16).padStart(6, '0'), grip: '#' + f.a.toString(16).padStart(6, '0'), wood: '#8a5630', warn: '#b03a2a', lens: '#2a5a9a', glow: '#6fe8ff', glowR: '#ff5544' };
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const p of d.parts) {
    if (p[1] === 'p') { for (const q of p[2]) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); } continue; }
    const hl = Math.abs(p[5]) / 2, hh = p[1] === 'b' ? p[6] / 2 : p[6]; x0 = Math.min(x0, p[2] - hl); x1 = Math.max(x1, p[2] + hl); y0 = Math.min(y0, p[3] - hh); y1 = Math.max(y1, p[3] + hh);
  }
  const s = Math.min(w * pr * 0.92 / (x1 - x0), h * pr * 0.86 / (y1 - y0), w * pr * 1.6), ox = w * pr / 2 - (x0 + x1) / 2 * s, oy = h * pr / 2 + (y0 + y1) / 2 * s;
  g.lineJoin = 'round';
  for (const pass of [0, 1]) for (const p of d.parts) {
    const mat = p[0], sh = p[1];
    g.save(); g.beginPath();
    if (sh === 'p') { p[2].forEach((q, i) => (i ? g.lineTo(ox + q[0] * s, oy - q[1] * s) : g.moveTo(ox + q[0] * s, oy - q[1] * s))); g.closePath(); }
    else {
      const [, , x, y, , a, b, , rz] = p, hh = sh === 'b' ? b : b * 2, al = Math.abs(a);
      g.translate(ox + x * s, oy - y * s); if (rz) g.rotate(-rz);
      if (sh === 'k') { const dir = a < 0 ? -1 : 1; g.moveTo(-dir * al / 2 * s, -b * s); g.lineTo(dir * al / 2 * s, 0); g.lineTo(-dir * al / 2 * s, b * s); g.closePath(); } else g.rect(-al / 2 * s, -hh / 2 * s, al * s, hh * s);
    }
    if (!pass) { g.strokeStyle = 'rgba(0,0,0,.85)'; g.lineWidth = 5; g.stroke(); } else { g.fillStyle = col[mat]; g.fill(); }
    g.restore();
  }
  return c;
}
