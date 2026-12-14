// Effects: tracers, muzzle flashes, impacts + decals, explosions, rockets, rail beams, damage numbers, pickups.
import * as THREE from 'three';
import { spriteTex } from './textures.js';

const VS = `attribute float size; attribute vec4 pcolor; varying vec4 vC; uniform float scale;
  void main(){ vC = pcolor; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = size * scale / max(0.1, -mv.z); gl_Position = projectionMatrix * mv; }`;
const FS = (add) => `uniform sampler2D map; varying vec4 vC;
  void main(){ float a = texture2D(map, gl_PointCoord).a * vC.a; if (a < 0.01) discard; gl_FragColor = vec4(vC.rgb${add ? ' * a' : ''}, a);
  #include <colorspace_fragment>
  }`;

class Pool {
  constructor(scene, n, tex, add) {
    this.n = n; this.p = new Float32Array(n * 3); this.c = new Float32Array(n * 4); this.s = new Float32Array(n);
    this.v = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n); this.s0 = new Float32Array(n); this.grow = new Float32Array(n); this.grav = new Float32Array(n); this.drag = new Float32Array(n); this.a0 = new Float32Array(n); this.i = 0;
    const g = this.geo = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3)); g.setAttribute('pcolor', new THREE.BufferAttribute(this.c, 4)); g.setAttribute('size', new THREE.BufferAttribute(this.s, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    this.mat = new THREE.ShaderMaterial({ uniforms: { map: { value: tex }, scale: { value: 500 } }, vertexShader: VS, fragmentShader: FS(add), transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending });
    this.mesh = new THREE.Points(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = add ? 6 : 5; scene.add(this.mesh);
  }
  add(x, y, z, vx, vy, vz, life, size, r, g, b, a = 1, grow = 0, grav = 0, drag = 0) {
    const i = this.i; this.i = (i + 1) % this.n;
    this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z; this.v[i * 3] = vx; this.v[i * 3 + 1] = vy; this.v[i * 3 + 2] = vz;
    this.life[i] = this.max[i] = life; this.s0[i] = size; this.grow[i] = grow; this.grav[i] = grav; this.drag[i] = drag; this.a0[i] = a;
    this.c[i * 4] = r; this.c[i * 4 + 1] = g; this.c[i * 4 + 2] = b; this.c[i * 4 + 3] = a; this.s[i] = size;
  }
  update(dt) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      const l = this.life[i] -= dt;
      if (l <= 0) { this.s[i] = 0; this.c[i * 4 + 3] = 0; continue; }
      const k = Math.max(0, 1 - this.drag[i] * dt);
      this.v[i * 3] *= k; this.v[i * 3 + 1] = this.v[i * 3 + 1] * k - this.grav[i] * dt; this.v[i * 3 + 2] *= k;
      this.p[i * 3] += this.v[i * 3] * dt; this.p[i * 3 + 1] += this.v[i * 3 + 1] * dt; this.p[i * 3 + 2] += this.v[i * 3 + 2] * dt;
      const t = l / this.max[i]; this.s[i] = this.s0[i] + this.grow[i] * (1 - t); this.c[i * 4 + 3] = this.a0[i] * Math.min(1, t * 2.2);
    }
    const a = this.geo.attributes; a.position.needsUpdate = true; a.pcolor.needsUpdate = true; a.size.needsUpdate = true;
  }
  clear() { this.life.fill(0); this.s.fill(0); this.geo.attributes.size.needsUpdate = true; }
}

const UP = new THREE.Vector3(0, 1, 0), FWD = new THREE.Vector3(0, 0, 1), V = new THREE.Vector3(), V2 = new THREE.Vector3();
const rnd = (a = 1) => (Math.random() * 2 - 1) * a;

export class FX {
  constructor(world) {
    this.world = world; const sc = this.scene = world.scene;
    this.glowT = spriteTex('glow'); this.softT = spriteTex('soft'); this.smokeT = spriteTex('smoke'); this.flashT = spriteTex('flash'); this.holeT = spriteTex('hole'); this.ringT = spriteTex('ring');
    this.sparks = new Pool(sc, 700, this.glowT, true); this.smoke = new Pool(sc, 320, this.smokeT, false);
    // tracers
    const tg = new THREE.BoxGeometry(1, 1, 1);
    this.tracers = Array.from({ length: 56 }, () => { const m = new THREE.Mesh(tg, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); m.visible = false; m.frustumCulled = false; m.renderOrder = 7; sc.add(m); return { m, on: false, from: new THREE.Vector3(), dir: new THREE.Vector3(), dist: 0, t: 0, w: 0.03, len: 6 }; });
    this.ti = 0;
    this.flashes = Array.from({ length: 8 }, () => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.flashT, color: 0xffd9a0, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false })); s.visible = false; sc.add(s); return { s, t: 0 }; });
    this.fi = 0;
    this.light = new THREE.PointLight(0xffc27a, 0, 16, 1.6); sc.add(this.light); this.lightT = 0;
    const dg = new THREE.PlaneGeometry(1, 1);
    this.decals = Array.from({ length: 70 }, () => { const m = new THREE.Mesh(dg, new THREE.MeshBasicMaterial({ map: this.holeT, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })); m.visible = false; m.renderOrder = 2; sc.add(m); return m; });
    this.di = 0;
    this.beams = Array.from({ length: 5 }, () => { const m = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 8, 1, true).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x7fefff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide })); m.visible = false; m.frustumCulled = false; sc.add(m); return { m, t: 0 }; });
    this.bi = 0;
    this.rings = Array.from({ length: 4 }, () => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.ringT, color: 0xffd9a8, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); m.visible = false; sc.add(m); return { m, t: 0 }; });
    this.ri = 0;
    this.nums = []; this.numTex = new Map(); this.rockets = new Map();
    const sg = new THREE.CylinderGeometry(0.011, 0.011, 0.042, 6), sm = new THREE.MeshStandardMaterial({ color: 0xd9a13a, metalness: 1, roughness: 0.28 });
    this.shells = Array.from({ length: 30 }, () => { const m = new THREE.Mesh(sg, sm); m.visible = false; sc.add(m); return { m, v: new THREE.Vector3(), t: 0, f: 0, b: 0 }; }); this.si = 0;
    this.rocketGeo = new THREE.ConeGeometry(0.07, 0.5, 8).rotateX(-Math.PI / 2); this.rocketMat = new THREE.MeshStandardMaterial({ color: 0x9a3324, metalness: 0.5, roughness: 0.4, emissive: 0xff5a1a, emissiveIntensity: 0.6 });
  }
  setScale() { const w = this.world, k = w.h * w.pr / (2 * Math.tan(THREE.MathUtils.degToRad(w.camera.fov) / 2)); this.sparks.mat.uniforms.scale.value = k; this.smoke.mat.uniforms.scale.value = k; }

  tracer(from, to, color = 0xffc46b, w = 0.017) {
    const t = this.tracers[this.ti]; this.ti = (this.ti + 1) % this.tracers.length;
    t.from.copy(from); t.dir.copy(to).sub(from); t.dist = t.dir.length(); if (t.dist < 0.5) return; t.dir.multiplyScalar(1 / t.dist);
    t.t = 0; t.on = true; t.w = w; t.len = Math.min(t.dist, 3.5); t.m.material.color.set(color).multiplyScalar(1.5); t.m.quaternion.setFromUnitVectors(FWD, t.dir); t.m.visible = true; this._tr(t);
  }
  _tr(t) { const head = Math.min(t.dist, t.t * 260 + t.len * 0.5), tail = Math.max(0, head - t.len); if (tail >= t.dist - 0.01) { t.on = false; t.m.visible = false; return; } t.m.position.copy(t.from).addScaledVector(t.dir, (head + tail) / 2); t.m.scale.set(t.w, t.w, Math.max(0.05, head - tail)); }
  flash(pos, size = 0.5, color = 0xffd9a0, light = true) {
    const f = this.flashes[this.fi]; this.fi = (this.fi + 1) % this.flashes.length;
    f.s.position.copy(pos); f.s.scale.setScalar(size * (0.8 + Math.random() * 0.5)); f.s.material.rotation = Math.random() * 6.28; f.s.material.color.set(color).multiplyScalar(2.5); f.s.visible = true; f.t = 0.05;
    if (light) { this.light.position.copy(pos); this.light.color.set(color); this.light.intensity = 26 * size; this.lightT = 0.07; }
  }
  /** Spent casing flipping out of the gun; bounces once or twice on the floor. */
  shell(pos, vel, floor) { const s = this.shells[this.si]; this.si = (this.si + 1) % this.shells.length; s.m.position.copy(pos); s.v.copy(vel).add(V.set(rnd(0.5), rnd(0.4), rnd(0.5))); s.t = 1.4; s.f = floor + 0.02; s.b = 0; s.m.visible = true; s.m.rotation.set(rnd(3), rnd(3), rnd(3)); }
  /** Bullet hitting the world. n = surface normal. */
  impact(pos, n, mat) {
    const metal = mat === 'metal' || mat === 'dark', dust = mat === 'sand' || mat === 'sandbrick' || mat === 'sandstone' ? [0.82, 0.68, 0.48] : mat === 'wood' ? [0.5, 0.36, 0.22] : [0.6, 0.6, 0.6];
    for (let i = 0; i < (metal ? 9 : 4); i++) this.sparks.add(pos.x, pos.y, pos.z, n.x * 4 + rnd(3), n.y * 4 + rnd(3) + 1, n.z * 4 + rnd(3), 0.18 + Math.random() * 0.2, 0.07, 3, 2.2, 1, 1, 0, 12, 1);
    for (let i = 0; i < 2; i++) this.smoke.add(pos.x + n.x * 0.05, pos.y + n.y * 0.05, pos.z + n.z * 0.05, n.x * 1.2 + rnd(0.5), n.y * 1.2 + 0.4 + rnd(0.4), n.z * 1.2 + rnd(0.5), 0.5 + Math.random() * 0.3, 0.25, dust[0], dust[1], dust[2], 0.5, 0.9, -0.3, 2.5);
    const d = this.decals[this.di]; this.di = (this.di + 1) % this.decals.length;
    d.position.copy(pos).addScaledVector(n, 0.012); d.quaternion.setFromUnitVectors(FWD, n); d.scale.setScalar(0.16 + Math.random() * 0.1); d.material.opacity = 0.85; d.visible = true; d.userData.t = 14;
  }
  /** Bullet hitting a soldier (armour sparks, no gore). */
  hit(pos, head, armored) {
    const c = armored ? [1.2, 2.2, 3.2] : head ? [3.2, 1.2, 0.8] : [3, 2.2, 1.2];
    for (let i = 0; i < (head ? 12 : 7); i++) this.sparks.add(pos.x, pos.y, pos.z, rnd(3.5), rnd(3.5) + 1.5, rnd(3.5), 0.2 + Math.random() * 0.2, head ? 0.1 : 0.075, c[0], c[1], c[2], 1, 0, 11, 1);
    this.smoke.add(pos.x, pos.y, pos.z, rnd(0.4), 0.6, rnd(0.4), 0.35, 0.22, 0.75, 0.3, 0.25, 0.4, 0.7, 0, 2);
  }
  puff(pos, r, g, b, n = 8, s = 0.5) { for (let i = 0; i < n; i++) this.smoke.add(pos.x + rnd(0.3), pos.y + rnd(0.4), pos.z + rnd(0.3), rnd(1.4), Math.random() * 1.6, rnd(1.4), 0.6 + Math.random() * 0.4, s, r, g, b, 0.55, 1.4, -0.4, 2); }
  sparkle(pos, r, g, b, n = 14) { for (let i = 0; i < n; i++) this.sparks.add(pos.x + rnd(0.3), pos.y + rnd(0.3), pos.z + rnd(0.3), rnd(2.5), 2 + Math.random() * 3, rnd(2.5), 0.5 + Math.random() * 0.4, 0.09, r, g, b, 1, 0, 6, 0.5); }
  explode(pos) {
    for (let i = 0; i < 16; i++) this.sparks.add(pos.x + rnd(0.5), pos.y + rnd(0.5) + 0.3, pos.z + rnd(0.5), rnd(4), rnd(3) + 2, rnd(4), 0.32 + Math.random() * 0.25, 1.3 + Math.random(), 3.2, 1.5 + Math.random() * 0.8, 0.4, 0.9, 2.2, 0, 3);
    for (let i = 0; i < 26; i++) this.sparks.add(pos.x, pos.y + 0.2, pos.z, rnd(13), Math.random() * 11, rnd(13), 0.5 + Math.random() * 0.5, 0.09, 3.5, 2.4, 1, 1, 0, 14, 0.6);
    for (let i = 0; i < 12; i++) this.smoke.add(pos.x + rnd(0.9), pos.y + 0.4 + rnd(0.6), pos.z + rnd(0.9), rnd(2.4), 1 + Math.random() * 2.4, rnd(2.4), 1.3 + Math.random() * 0.9, 1.3, 0.16, 0.15, 0.15, 0.75, 2.8, -0.5, 1.6);
    this.light.position.copy(pos).y += 0.6; this.light.color.set(0xffa050); this.light.intensity = 220; this.lightT = 0.22;
    const r = this.rings[this.ri]; this.ri = (this.ri + 1) % this.rings.length; r.m.position.copy(pos).y += 0.15; r.m.visible = true; r.t = 0.001;
    const d = this.decals[this.di]; this.di = (this.di + 1) % this.decals.length; d.position.set(pos.x, Math.max(0.02, pos.y - 0.05), pos.z); d.quaternion.setFromUnitVectors(FWD, UP); d.scale.setScalar(4.2); d.material.opacity = 0.75; d.visible = true; d.userData.t = 20;
  }
  rocket(id, pos, dir, speed) {
    const m = new THREE.Mesh(this.rocketGeo, this.rocketMat); m.position.copy(pos); m.quaternion.setFromUnitVectors(V.set(0, 0, -1), dir); this.scene.add(m);
    this.rockets.set(id, { m, dir: dir.clone(), speed, t: 0 });
  }
  rocketEnd(id) { const r = this.rockets.get(id); if (r) { this.scene.remove(r.m); this.rockets.delete(id); } }
  beam(from, to, color = 0x7fefff) {
    const b = this.beams[this.bi]; this.bi = (this.bi + 1) % this.beams.length; const d = V.copy(to).sub(from), len = d.length(); if (len < 0.2) return;
    b.m.position.copy(from).addScaledVector(d, 0.5); b.m.quaternion.setFromUnitVectors(FWD, d.multiplyScalar(1 / len)); b.len = len; b.m.material.color.set(color).multiplyScalar(2.5); b.m.visible = true; b.t = 0.4;
    for (let s = 1; s < len; s += 1.1) this.sparks.add(from.x + d.x * s + rnd(0.08), from.y + d.y * s + rnd(0.08), from.z + d.z * s + rnd(0.08), rnd(0.6), rnd(0.6), rnd(0.6), 0.5 + Math.random() * 0.3, 0.11, 0.8, 2.6, 3.2, 1, 0, 0, 1);
    this.flash(from, 0.9, 0x7fefff);
  }
  number(pos, text, color = '#ffffff', big = false) {
    const key = text + color; let t = this.numTex.get(key);
    if (!t) { const c = document.createElement('canvas'); c.width = 128; c.height = 64; const g = c.getContext('2d'); g.font = '700 46px Rajdhani, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 7; g.strokeStyle = 'rgba(0,0,0,.8)'; g.strokeText(text, 64, 34); g.fillStyle = color; g.fillText(text, 64, 34); t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; this.numTex.set(key, t); }
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false, depthWrite: false, fog: false })); s.position.copy(pos); s.position.x += rnd(0.25); s.renderOrder = 20; this.scene.add(s);
    this.nums.push({ s, t: 0, big, vx: rnd(0.5) });
  }

  update(dt, cam) {
    this.sparks.update(dt); this.smoke.update(dt);
    for (const t of this.tracers) if (t.on) { t.t += dt; this._tr(t); }
    for (const s of this.shells) if (s.m.visible) { s.t -= dt; s.v.y -= 12 * dt; s.m.position.addScaledVector(s.v, dt); s.m.rotation.x += dt * 14; s.m.rotation.z += dt * 9; if (s.m.position.y < s.f) { s.m.position.y = s.f; if (s.b++ < 2) { s.v.y = -s.v.y * 0.4; s.v.x *= 0.6; s.v.z *= 0.6; } else s.v.set(0, 0, 0); } if (s.t <= 0) s.m.visible = false; }
    for (const f of this.flashes) if (f.s.visible) { f.t -= dt; if (f.t <= 0) f.s.visible = false; }
    if (this.lightT > 0) { this.lightT -= dt; if (this.lightT <= 0) this.light.intensity = 0; else this.light.intensity *= Math.max(0, 1 - dt * 14); }
    for (const d of this.decals) if (d.visible) { d.userData.t -= dt; if (d.userData.t < 2) d.material.opacity = Math.max(0, d.userData.t / 2) * 0.8; if (d.userData.t <= 0) d.visible = false; }
    for (const b of this.beams) if (b.m.visible) { b.t -= dt; const k = Math.max(0, b.t / 0.4), r = 0.015 + k * 0.05; b.m.scale.set(r, r, b.len); b.m.material.opacity = k; if (b.t <= 0) b.m.visible = false; }
    for (const r of this.rings) if (r.m.visible) { r.t += dt; const k = r.t / 0.45; r.m.scale.setScalar(1 + k * 11); r.m.material.opacity = Math.max(0, 1 - k); if (k >= 1) r.m.visible = false; }
    for (const [id, r] of this.rockets) {
      r.t += dt; r.m.position.addScaledVector(r.dir, r.speed * dt); const p = r.m.position;
      this.sparks.add(p.x - r.dir.x * 0.3, p.y - r.dir.y * 0.3, p.z - r.dir.z * 0.3, rnd(0.6), rnd(0.6), rnd(0.6), 0.14, 0.5, 3.2, 1.8, 0.6, 1, -0.4, 0, 0);
      this.smoke.add(p.x - r.dir.x * 0.5, p.y - r.dir.y * 0.5, p.z - r.dir.z * 0.5, rnd(0.4), rnd(0.4) + 0.3, rnd(0.4), 0.9, 0.3, 0.75, 0.75, 0.75, 0.45, 0.9, -0.2, 1);
      if (r.t > 5) this.rocketEnd(id);
    }
    for (let i = this.nums.length - 1; i >= 0; i--) {
      const n = this.nums[i]; n.t += dt; n.s.position.y += dt * (1.6 - n.t * 1.2); n.s.position.x += n.vx * dt;
      const d = cam ? cam.position.distanceTo(n.s.position) : 10, sc = Math.max(0.35, d * 0.055) * (n.big ? 1.5 : 1) * (n.t < 0.1 ? 0.6 + n.t * 4 : 1); n.s.scale.set(sc * 2, sc, 1); n.s.material.opacity = Math.min(1, (0.8 - n.t) * 4);
      if (n.t > 0.8) { this.scene.remove(n.s); n.s.material.dispose(); this.nums.splice(i, 1); }
    }
  }
  clear() {
    this.sparks.clear(); this.smoke.clear(); for (const s of this.shells) s.m.visible = false; for (const t of this.tracers) { t.on = false; t.m.visible = false; } for (const d of this.decals) d.visible = false; for (const b of this.beams) b.m.visible = false; for (const r of this.rings) r.m.visible = false;
    for (const id of [...this.rockets.keys()]) this.rocketEnd(id); for (const n of this.nums) { this.scene.remove(n.s); n.s.material.dispose(); } this.nums.length = 0; this.light.intensity = 0;
  }
}

/** Pickup models (visual only). type: 'cash' | 'health' */
export function pickupMesh(type, glowT) {
  const g = new THREE.Group();
  if (type === 'cash') {
    const wood = new THREE.MeshStandardMaterial({ color: 0x6a4424, roughness: 0.7 }), gold = new THREE.MeshStandardMaterial({ color: 0xffc83a, metalness: 1, roughness: 0.25, emissive: 0x6a4a00, emissiveIntensity: 0.6 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.3, 0.42), wood); base.position.y = 0.15; g.add(base);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.62, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2), wood); lid.position.y = 0.3; g.add(lid);
    for (const x of [-0.24, 0, 0.24]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.33, 0.45), gold); b.position.set(x, 0.165, 0); g.add(b); }
    const lock = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.05), gold); lock.position.set(0, 0.28, 0.22); g.add(lock);
    const coins = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 6).scale(1.5, 0.5, 0.9), gold); coins.position.y = 0.34; g.add(coins);
  } else {
    const white = new THREE.MeshStandardMaterial({ color: 0xf2f4f6, roughness: 0.5 }), green = new THREE.MeshStandardMaterial({ color: 0x2fe07a, emissive: 0x1fbf5f, emissiveIntensity: 1.4 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.34, 0.34), white); box.position.y = 0.2; g.add(box);
    for (const [w, h] of [[0.2, 0.07], [0.07, 0.2]]) { const c = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.36), green); c.position.y = 0.2; g.add(c); }
  }
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, color: type === 'cash' ? 0xffc83a : 0x2fe07a, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.55 })); s.scale.setScalar(1.9); s.position.y = 0.3; g.add(s);
  const inner = new THREE.Group(); while (g.children.length) inner.add(g.children[0]); g.add(inner); g.inner = inner;
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.3, 5, 12, 1, true), new THREE.MeshBasicMaterial({ color: type === 'cash' ? 0xffc83a : 0x2fe07a, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })); beam.position.y = 2.6; g.add(beam);
  return g;
}
