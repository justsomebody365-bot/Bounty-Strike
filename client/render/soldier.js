// Third-person soldier: skinned model (idle / walk / run) with a procedural aim pose —
// the spine bends to the pitch and both arms are solved (two-bone IK) onto the weapon's grip points every frame.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import glbUrl from '../assets/soldier.glb?url';
import diffUrl from '../assets/soldier_diffuse.jpg?url';
import nrmUrl from '../assets/soldier_normal.jpg?url';
import { buildGun } from './guns.js';
import { OUTFITS, TEAM_INFO } from '../../shared/data.js';

let ASSET = null, LOADING = null;
const loadImg = url => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
function dataToBuf(url) { const s = atob(url.slice(url.indexOf(',') + 1)), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a.buffer; }
export function loadSoldier() {
  if (ASSET) return Promise.resolve(ASSET);
  if (LOADING) return LOADING;
  LOADING = (async () => {
    const buf = glbUrl.startsWith('data:') ? dataToBuf(glbUrl) : await (await fetch(glbUrl)).arrayBuffer();
    const gltf = await new Promise((res, rej) => new GLTFLoader().parse(buf, '', res, rej));
    const [d, n] = await Promise.all([loadImg(diffUrl), loadImg(nrmUrl)]);
    const mk = (img, srgb) => { const t = new THREE.Texture(img); t.flipY = false; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true; return t; };
    ASSET = { scene: gltf.scene, clips: gltf.animations, diff: mk(d, true), nrm: mk(n, false) };
    return ASSET;
  })();
  return LOADING;
}

// where the weapon sits relative to the chest: right, up, forward (metres)
const HOLD = { pistol: [0.03, 0.17, 0.46], smg: [0.11, 0.12, 0.27], shotgun: [0.12, 0.1, 0.2], rifle: [0.12, 0.11, 0.2], sniper: [0.12, 0.12, 0.22], lmg: [0.14, 0.06, 0.22], launcher: [0.19, 0.24, 0.02], railgun: [0.12, 0.1, 0.2] };
const V1 = new THREE.Vector3(), V2 = new THREE.Vector3(), V3 = new THREE.Vector3(), V4 = new THREE.Vector3(), V5 = new THREE.Vector3(), V6 = new THREE.Vector3();
const A1 = new THREE.Vector3(), A2 = new THREE.Vector3(), A3 = new THREE.Vector3(), A4 = new THREE.Vector3(), A5 = new THREE.Vector3(), A6 = new THREE.Vector3(), A7 = new THREE.Vector3();
const Q1 = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), Q3 = new THREE.Quaternion(), Q4 = new THREE.Quaternion();
const INVIS = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
const CURL = 1.0; // radians; sign checked against renders
/** Rotate a bone by a world-space quaternion. */
function rotWorld(bone, q) { bone.parent.getWorldQuaternion(Q2); Q3.copy(Q2).invert(); bone.quaternion.premultiply(Q2).premultiply(q).premultiply(Q3); }
function ik(upper, lower, hand, target, pole) {
  const S = upper.getWorldPosition(V1), E = lower.getWorldPosition(V2), Hd = hand.getWorldPosition(V3);
  const a = S.distanceTo(E), b = E.distanceTo(Hd), dir = V4.copy(target).sub(S); let d = dir.length(); dir.multiplyScalar(1 / (d || 1));
  d = Math.max(Math.abs(a - b) + 0.01, Math.min(a + b - 0.004, d));
  const proj = (a * a + d * d - b * b) / (2 * d), hgt = Math.sqrt(Math.max(0, a * a - proj * proj));
  const bend = V5.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
  const E2 = V6.copy(S).addScaledVector(dir, proj).addScaledVector(bend, hgt);
  Q1.setFromUnitVectors(E.sub(S).normalize(), A7.copy(E2).sub(S).normalize()); rotWorld(upper, Q1); upper.updateMatrixWorld(true);
  const E3 = lower.getWorldPosition(V2), H3 = hand.getWorldPosition(V3), T = V5.copy(S).addScaledVector(dir, d);
  Q1.setFromUnitVectors(H3.sub(E3).normalize(), T.sub(E3).normalize()); rotWorld(lower, Q1); lower.updateMatrixWorld(true);
}

export class Soldier {
  /** opts: {outfit, team(-1..2), finish, weapon} */
  constructor(asset, opts = {}) {
    this.root = new THREE.Group(); this.root.rotation.order = 'YXZ';
    this.model = SkeletonUtils.clone(asset.scene); this.root.add(this.model);
    const outfit = OUTFITS.find(o => o.id === opts.outfit) || OUTFITS[0];
    const tint = new THREE.Color(outfit.c); this.team = opts.team ?? -1;
    if (this.team >= 0) tint.lerp(new THREE.Color(TEAM_INFO[this.team].c), 0.62);
    this.mat = new THREE.MeshStandardMaterial({ map: asset.diff, normalMap: asset.nrm, color: tint, roughness: 0.72, metalness: 0.08 });
    const rim = { value: new THREE.Color(this.team >= 0 ? TEAM_INFO[this.team].c : 0xffe9cf).multiplyScalar(this.team >= 0 ? 1.0 : 0.6) };
    this.mat.onBeforeCompile = sh => { sh.uniforms.rimC = rim; sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 rimC;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += rimC * pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);'); };
    this.mat.customProgramCacheKey = () => 'rim';
    if (this.team >= 0) { this.mat.emissive = new THREE.Color(TEAM_INFO[this.team].c); this.mat.emissiveIntensity = 0.1; this.mat.emissiveMap = asset.diff; }
    this.visor = new THREE.MeshStandardMaterial({ color: this.team >= 0 ? TEAM_INFO[this.team].c : 0x18202a, roughness: 0.12, metalness: 0.9, emissive: this.team >= 0 ? TEAM_INFO[this.team].c : 0x2a6aa0, emissiveIntensity: 0.5 });
    this.model.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false; o.material = /visor/i.test(o.name) ? this.visor : this.mat; o.userData.mat = o.material; } });
    const B = n => this.model.getObjectByName('mixamorig' + n);
    this.b = { spine: B('Spine'), spine1: B('Spine1'), spine2: B('Spine2'), head: B('Head'), neck: B('Neck'), rA: B('RightArm'), rF: B('RightForeArm'), rH: B('RightHand'), lA: B('LeftArm'), lF: B('LeftForeArm'), lH: B('LeftHand') };
    this.mixer = new THREE.AnimationMixer(this.model);
    const act = n => { const a = this.mixer.clipAction(asset.clips.find(c => c.name === n)); a.play(); return a; };
    this.acts = { idle: act('Idle'), walk: act('Walk'), run: act('Run') };
    this.acts.walk.setEffectiveWeight(0); this.acts.run.setEffectiveWeight(0);
    this.finish = opts.finish || 'steel'; this.weapon = -1; this.gun = null; this.setWeapon(opts.weapon || 0);
    this.dead = false; this.deadT = 0; this.kick = 0; this.speedS = 0; this.pitchS = 0; this.low = 0; this.t = Math.random() * 5; this.shadowOnly = false;
    // finger curl: each finger joint closes towards the palm (axis worked out from the hand's own shape, so it suits both hands)
    this.curl = []; this.model.updateMatrixWorld(true);
    for (const side of ['Left', 'Right']) {
      const H = B(side + 'Hand'); if (!H) continue; const hp = H.getWorldPosition(new THREE.Vector3());
      const ip = B(side + 'HandIndex1').getWorldPosition(new THREE.Vector3()).sub(hp), pp = B(side + 'HandPinky1').getWorldPosition(new THREE.Vector3()).sub(hp), N = ip.clone().cross(pp).normalize();
      for (const f of ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb']) for (let k = 1; k <= 3; k++) {
        const j = B(side + 'Hand' + f + k), ch = B(side + 'Hand' + f + (k + 1)); if (!j || !ch) continue;
        const D = ch.getWorldPosition(new THREE.Vector3()).sub(j.getWorldPosition(new THREE.Vector3())).normalize(), A = D.clone().cross(N).normalize();
        A.applyQuaternion(j.getWorldQuaternion(new THREE.Quaternion()).invert());
        this.curl.push([j, new THREE.Quaternion().setFromAxisAngle(A, CURL * (f === 'Thumb' ? 0.35 : k === 1 ? 0.9 : k === 2 ? 1.15 : 0.8))]);
      }
    }
  }
  /** Local player in first person: keep casting a shadow in the world without being drawn. */
  setShadowOnly(v) {
    if (v === this.shadowOnly) return; this.shadowOnly = v;
    this.root.traverse(o => { if (o.isMesh) { if (!o.userData.mat) o.userData.mat = o.material; o.material = v ? INVIS : o.userData.mat; } });
  }
  setWeapon(i) {
    if (i === this.weapon) return;
    if (this.gun) this.root.remove(this.gun);
    this.weapon = i; this.gun = buildGun(i, this.finish, true); this.root.add(this.gun); this.low = 1;
    if (this.shadowOnly) { this.shadowOnly = false; this.setShadowOnly(true); }
  }
  setTag(text, color) {
    if (this.tag) { this.root.remove(this.tag); this.tag.material.map.dispose(); this.tag.material.dispose(); }
    const c = document.createElement('canvas'); c.width = 256; c.height = 48; const g = c.getContext('2d');
    g.font = '700 30px Rajdhani, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,.75)'; g.strokeText(text, 128, 25); g.fillStyle = color; g.fillText(text, 128, 25);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false })); this.tag.scale.set(1.5, 0.28, 1); this.tag.position.y = 2.12; this.root.add(this.tag);
  }
  die() { this.dead = true; this.deadT = 0; if (this.gun) this.gun.visible = false; if (this.tag) this.tag.visible = false; }
  spawn() { this.dead = false; this.root.rotation.x = 0; this.root.visible = true; if (this.gun) this.gun.visible = true; if (this.tag) this.tag.visible = true; this.low = 1; }
  muzzle(out) { return this.gun.muzzle.getWorldPosition(out); }

  /** st: {speed, pitch, reloading, hidden} — position / yaw are set on root by the caller */
  update(dt, st) {
    this.t += dt;
    if (this.dead) {
      this.deadT += dt; const k = Math.min(1, this.deadT / 0.45), e = 1 - (1 - k) * (1 - k);
      this.root.rotation.x = e * 1.48; this.root.position.y += e * 0.12 - Math.max(0, this.deadT - 2.2) * 0.5;
      if (this.deadT > 3.2) this.root.visible = false;
      return;
    }
    this.speedS += (st.speed - this.speedS) * Math.min(1, dt * 10);
    const sp = this.speedS, run = Math.max(0, Math.min(1, (sp - 2.2) / 2.2)), walk = Math.max(0, Math.min(1, sp / 1.6)) * (1 - run);
    this.acts.idle.setEffectiveWeight(1 - walk - run); this.acts.walk.setEffectiveWeight(walk); this.acts.run.setEffectiveWeight(run);
    this.acts.run.setEffectiveTimeScale(Math.max(0.6, sp / 4.6)); this.acts.walk.setEffectiveTimeScale(Math.max(0.5, sp / 1.7));
    this.mixer.update(dt);
    if (st.hidden) return;
    const R = this.root, b = this.b;
    this.pitchS += (st.pitch - this.pitchS) * Math.min(1, dt * 14);
    this.low += ((st.reloading ? 1 : 0) - this.low) * Math.min(1, dt * 9);
    this.kick = Math.max(0, this.kick - dt * 7);
    R.updateMatrixWorld(); R.getWorldQuaternion(Q4);
    const right = A1.set(1, 0, 0).applyQuaternion(Q4), up = A2.set(0, 1, 0).applyQuaternion(Q4), fwd = A3.set(0, 0, -1).applyQuaternion(Q4);
    const p = this.pitchS, id = this.gun.gunId;
    for (const q of this.curl) q[0].quaternion.multiply(q[1]); // fingers close around the weapon
    rotWorld(b.spine, Q1.setFromAxisAngle(right, p * 0.2 - 0.04)); rotWorld(b.spine1, Q1.setFromAxisAngle(right, p * 0.25)); rotWorld(b.spine2, Q1.setFromAxisAngle(right, p * 0.2));
    R.updateMatrixWorld(true);
    const gp = p - this.low * 0.75 + this.kick * 0.05, h = HOLD[id] || HOLD.rifle;
    const c = R.worldToLocal(b.spine2.getWorldPosition(V2));
    const fy = Math.sin(gp), fz = -Math.cos(gp), uy = Math.cos(gp), uz = Math.sin(gp), back = this.kick * 0.035;
    this.gun.position.set(c.x + h[0], c.y + uy * h[1] + fy * (h[2] - back) - this.low * 0.12, c.z + uz * h[1] + fz * (h[2] - back));
    this.gun.rotation.set(gp, 0, 0);
    this.gun.updateMatrixWorld(true);
    const poleR = A4.set(0, 0, 0).addScaledVector(up, -0.85).addScaledVector(right, 0.65).addScaledVector(fwd, -0.25), poleL = A5.set(0, 0, 0).addScaledVector(up, -0.9).addScaledVector(right, -0.55).addScaledVector(fwd, -0.1);
    const tg = A6;
    ik(b.rA, b.rF, b.rH, this.gun.grip.getWorldPosition(tg), poleR);
    ik(b.lA, b.lF, b.lH, this.gun.fore.getWorldPosition(tg), poleL);
    rotWorld(b.neck, Q1.setFromAxisAngle(right, p * 0.3));
  }
  dispose() { this.mat.dispose(); this.visor.dispose(); if (this.tag) { this.tag.material.map.dispose(); this.tag.material.dispose(); } this.mixer.stopAllAction(); }
}
