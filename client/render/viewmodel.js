// First-person weapon view: the gun and two armoured forearms with gloved fists, drawn in their own pass over the world
// so nothing clips into walls. Purpose-built for the camera (a full body seen from the eyes looks wrong up close).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { buildGun } from './guns.js';
import { spriteTex } from './textures.js';
import { OUTFITS, TEAM_INFO } from '../../shared/data.js';

const Y = new THREE.Vector3(0, 1, 0);
export class ViewModel {
  constructor(world, opts = {}) {
    this.world = world; this.root = new THREE.Group(); world.vmScene.add(this.root);
    const o = OUTFITS.find(x => x.id === opts.outfit) || OUTFITS[0], tint = new THREE.Color(o.c);
    if (opts.team >= 0) tint.lerp(new THREE.Color(TEAM_INFO[opts.team].c), 0.62);
    this.armor = new THREE.MeshStandardMaterial({ color: tint.clone().multiplyScalar(0.62), roughness: 0.5, metalness: 0.25 });
    this.suit = new THREE.MeshStandardMaterial({ color: 0x1b1e23, roughness: 0.85 });
    this.glove = new THREE.MeshStandardMaterial({ color: 0x121417, roughness: 0.7 });
    this.trim = new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.4, metalness: 0.8 });
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: spriteTex('flash'), color: 0xffd9a0, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false }));
    this.flash.visible = false; this.flashT = 0; this.finish = opts.finish || 'steel';
    this.weapon = -1; this.gun = null; this.kick = 0; this.kickV = 0; this.bob = 0; this.swX = 0; this.swY = 0; this.adsK = 0; this.low = 1; this.t = 0;
  }
  /** Forearm from wrist to elbow: undersuit sleeve, armour shell with a raised plate, metal cuff. */
  _arm(wrist, elbow) {
    const g = new THREE.Group(), d = elbow.clone().sub(wrist), len = d.length();
    g.position.copy(wrist); g.quaternion.setFromUnitVectors(Y, d.normalize());
    const add = (geo, mat, y) => { const m = new THREE.Mesh(geo, mat); m.position.y = y; g.add(m); return m; };
    add(new THREE.CylinderGeometry(0.046, 0.036, len, 14), this.suit, len / 2);
    add(new THREE.CylinderGeometry(0.058, 0.047, len * 0.62, 14), this.armor, len * 0.6);
    add(new THREE.CylinderGeometry(0.043, 0.041, 0.035, 14), this.trim, 0.03);
    add(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 14), this.trim, len * 0.3);
    const plate = add(new RoundedBoxGeometry(0.07, len * 0.4, 0.03, 1, 0.008), this.armor, len * 0.6); plate.position.z = -0.045;
    return g;
  }
  _fist(pos, w, h, dp, thumbX) {
    const g = new THREE.Group(); g.position.copy(pos);
    g.add(new THREE.Mesh(new RoundedBoxGeometry(w, h, dp, 2, Math.min(w, h, dp) * 0.32), this.glove));
    const k = new THREE.Mesh(new RoundedBoxGeometry(w * 0.96, h * 0.34, dp * 0.5, 1, 0.006), this.trim); k.position.set(0, h * 0.2, -dp * 0.32); g.add(k); // knuckle guard
    const th = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.04, 3, 8), this.glove); th.position.set(thumbX, h * 0.25, -dp * 0.05); th.rotation.x = Math.PI / 2.4; g.add(th);
    return g;
  }
  setWeapon(i, finish) {
    if (i === this.weapon && finish === this.finish) return;
    if (this.gun) this.root.remove(this.gun);
    this.weapon = i; this.finish = finish; const g = this.gun = buildGun(i, finish, false); this.root.add(g);
    const grip = g.grip.position.clone(), fore = g.fore.position.clone(), pistol = g.gunId === 'pistol', arms = new THREE.Group();
    const rp = grip.clone().add(new THREE.Vector3(0.004, -0.012, 0.006));
    arms.add(this._fist(rp, 0.07, 0.085, 0.078, -0.04));
    arms.add(this._arm(rp.clone().add(new THREE.Vector3(0.012, -0.045, 0.045)), rp.clone().add(new THREE.Vector3(0.15, -0.24, 0.46))));
    const lp = pistol ? grip.clone().add(new THREE.Vector3(-0.04, -0.03, -0.004)) : fore.clone().add(new THREE.Vector3(-0.004, -0.03, 0));
    arms.add(this._fist(lp, pistol ? 0.07 : 0.085, pistol ? 0.08 : 0.055, pistol ? 0.075 : 0.1, 0.045));
    arms.add(this._arm(lp.clone().add(new THREE.Vector3(-0.02, -0.035, 0.04)), new THREE.Vector3(-0.34, -0.32, Math.max(0.28, lp.z + 0.5))));
    g.add(arms);
    this.flash.removeFromParent(); g.muzzle.add(this.flash);
    this.low = 1; this.def = g.def;
  }
  fire(power = 1) { this.kickV += 5 * power; this.flashT = 0.045; this.flash.visible = true; const s = 0.16 + Math.random() * 0.08 + power * 0.03; this.flash.scale.set(s, s, 1); this.flash.material.rotation = Math.random() * 6.28; }
  /** st: {speed, ground, ads, busy (0..1 lowered for reload / swap), dyaw, dpitch, visible, narrow} */
  update(dt, st) {
    this.t += dt; if (!this.gun) return;
    this.root.visible = st.visible;
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) this.flash.visible = false; }
    this.kickV += (-this.kick * 190 - this.kickV * 20) * dt; this.kick += this.kickV * dt;
    this.adsK += ((st.ads ? 1 : 0) - this.adsK) * Math.min(1, dt * 14);
    this.low += (st.busy - this.low) * Math.min(1, dt * 12);
    const move = Math.min(1, st.speed / 5.5) * (st.ground ? 1 : 0.2); this.bob += dt * (6 + move * 6) * (move > 0.05 ? 1 : 0);
    this.swX += (-st.dyaw * 0.9 - this.swX) * Math.min(1, dt * 9); this.swY += (st.dpitch * 0.9 - this.swY) * Math.min(1, dt * 9);
    const a = this.adsK, d = this.def, id = this.gun.gunId, pistol = id === 'pistol', big = id === 'launcher', nar = st.narrow ? 0.55 : 1;
    const hx = (pistol ? 0.13 : 0.17) * nar, hy = big ? -0.24 : pistol ? -0.15 : -0.18, hz = pistol ? -0.46 : -0.4;
    const ax = 0, ay = -d.sight - 0.001, az = pistol ? -0.4 : -0.27, bobK = (1 - a * 0.85) * move, g = this.gun;
    g.position.set(hx + (ax - hx) * a + Math.sin(this.bob) * 0.006 * bobK + this.swX * 0.05, hy + (ay - hy) * a - Math.abs(Math.cos(this.bob)) * 0.007 * bobK - this.low * 0.24 + this.swY * 0.04 + Math.sin(this.t * 1.6) * 0.0015, hz + (az - hz) * a + this.kick * 0.9);
    g.rotation.set(this.kick * 1.3 - this.low * 0.95 + this.swY * 0.25, (1 - a) * 0.04 + this.swX * 0.3, (1 - a) * -0.035 + this.swX * -0.4 + this.low * 0.25);
  }
  /** Approximate world position of the muzzle (for tracers). */
  muzzleWorld(cam, out) { const a = this.adsK; return out.set(0.2 * (1 - a), -0.16 * (1 - a) - 0.05, -1.7).applyQuaternion(cam.quaternion).add(cam.position); }
  dispose() { this.world.vmScene.remove(this.root); for (const m of [this.armor, this.suit, this.glove, this.trim, this.flash.material]) m.dispose(); }
}
