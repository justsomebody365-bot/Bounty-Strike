// Controls. Touch: left thumb = floating move stick (lower-left zone only), right thumb = drag anywhere else to look.
// On-screen buttons never steal a drag: FIRE and JUMP act while held, every other button acts only on a clean tap
// (short press, finger did not slide), and a drag that starts on any of them just turns the camera.
// Desktop: WASD + mouse (pointer lock). Gamepad: twin sticks + triggers.
import { IS_MOBILE } from './settings.js';

const TAP_MS = 380, TAP_PX = 16;
export function haptic(settings, kind) {
  if (!settings.get('haptics') || !navigator.vibrate) return;
  try { navigator.vibrate(kind === 'hit' ? 35 : kind === 'kill' ? [20, 40, 60] : kind === 'success' ? [30, 50, 30, 50, 80] : 10); } catch {}
}

export class Input {
  constructor(settings) {
    this.settings = settings; this.enabled = false; this.touch = IS_MOBILE || 'ontouchstart' in window;
    this.mx = 0; this.mz = 0; this.lx = 0; this.ly = 0; this.ads = false; this.jump = false; this.reload = false;
    this.keys = new Set(); this.cb = {}; this.zoom = 1; this.locked = false; this.kFire = false; this.mFire = false; this.tFire = false;
    this.stickId = null; this.lookId = null; this.sx = 0; this.sy = 0; this.px = 0; this.py = 0; this.presses = new Map();
    this.base = document.createElement('div'); this.base.className = 'stick'; this.knob = document.createElement('div'); this.knob.className = 'knob'; this.base.append(this.knob); this.base.style.display = 'none'; document.body.append(this.base);
    const opt = { passive: false };
    document.addEventListener('pointerdown', e => this._down(e), opt); document.addEventListener('pointermove', e => this._move(e), opt);
    document.addEventListener('pointerup', e => this._up(e), opt); document.addEventListener('pointercancel', e => this._up(e, true), opt);
    document.addEventListener('contextmenu', e => e.preventDefault());
    for (const ev of ['gesturestart', 'gesturechange', 'dblclick']) document.addEventListener(ev, e => e.preventDefault(), opt);
    document.addEventListener('touchmove', e => { if (!e.target.closest?.('.scroll, .grid, .shop, .board, input')) e.preventDefault(); }, opt); // no page scroll / rubber-banding while playing
    document.addEventListener('mousemove', e => { if (this.locked && this.enabled) { const s = 0.0021 * this.settings.get('sensitivity') / this.zoom; this.lx -= e.movementX * s; this.ly -= e.movementY * s; } });
    document.addEventListener('pointerlockchange', () => { const was = this.locked; this.locked = !!document.pointerLockElement; if (was && !this.locked && this.enabled) this.cb.pause?.(); });
    addEventListener('keydown', e => this._key(e, true)); addEventListener('keyup', e => this._key(e, false));
    addEventListener('blur', () => this.release());
    addEventListener('wheel', e => { if (this.enabled) this.cb.swap?.(e.deltaY > 0 ? 1 : -1); }, { passive: true });
  }
  on(name, fn) { this.cb[name] = fn; }
  lock() { if (!this.touch && !this.locked) { try { document.getElementById('gl')?.requestPointerLock?.(); } catch {} } }
  unlock() { if (this.locked) document.exitPointerLock?.(); }

  _key(e, d) {
    if (e.target?.tagName === 'INPUT') return;
    const k = e.code;
    if (d && !e.repeat) {
      if (k === 'Escape' || k === 'KeyP') { this.cb.pause?.(); return; }
      if (!this.enabled) return;
      if (k === 'KeyQ') this.cb.swap?.(1); else if (k === 'KeyE') this.cb.swap?.(-1); else if (k === 'KeyB') this.cb.shop?.(); else if (k === 'KeyV') this.cb.view?.(); else if (k === 'KeyR') this.reload = true; else if (k === 'KeyF') this.ads = !this.ads;
      else if (/^Digit[1-8]$/.test(k)) this.cb.slot?.(+k[5] - 1);
      else if (k === 'Tab') { e.preventDefault(); this.cb.score?.(true); }
    }
    if (!d && k === 'Tab') this.cb.score?.(false);
    if (k === 'Tab' || k === 'Space') e.preventDefault?.();
    if (d) this.keys.add(k); else this.keys.delete(k);
    this.kFire = this.keys.has('Enter') || this.keys.has('KeyJ');
  }
  /** hold buttons get (name, true/false); tap buttons get (name, true) once, on a clean tap. */
  _btn(name, d) {
    switch (name) {
      case 'fire': this.tFire = d; break;
      case 'jump': this.jump = d; break;
      case 'ads': this.ads = !this.ads; break;
      case 'reload': this.reload = true; break;
      case 'swap': this.cb.swap?.(1); break;
      case 'shop': this.cb.shop?.(); break;
      case 'view': this.cb.view?.(); break;
      case 'pause': this.cb.pause?.(); break;
      case 'score': this.cb.score?.(true); break;
    }
  }
  _down(e) {
    const b = e.target.closest?.('[data-btn]');
    if (b) {
      const name = b.dataset.btn;
      if (name !== 'pause' && !this.enabled) return;
      if (e.pointerType === 'mouse' && this.locked) return;
      e.preventDefault();
      const hold = name === 'fire' || name === 'jump';
      this.presses.set(e.pointerId, { b, name, hold, x0: e.clientX, y0: e.clientY, px: e.clientX, py: e.clientY, t0: performance.now(), moved: false, look: this.enabled && !!b.closest('.touchui') });
      b.classList.add('down'); if (hold) this._btn(name, true);
      return;
    }
    if (!this.enabled || e.target.closest?.('.ui-block')) return;
    if (e.pointerType === 'mouse') { if (!this.locked) { this.lock(); return; } if (e.button === 0) this.mFire = true; if (e.button === 2) this.ads = true; return; }
    e.preventDefault();
    const W = innerWidth, H = innerHeight, lh = this.settings.get('leftHanded');
    const inStick = (lh ? e.clientX > W * 0.55 : e.clientX < W * 0.45) && e.clientY > H * (W > H ? 0.24 : 0.36);
    if (inStick && this.stickId === null) {
      this.stickId = e.pointerId; this.sx = e.clientX; this.sy = e.clientY;
      const s = 124 * this.settings.get('joystickSize'); Object.assign(this.base.style, { display: 'block', left: this.sx - s / 2 + 'px', top: this.sy - s / 2 + 'px', width: s + 'px', height: s + 'px' }); this.knob.style.transform = 'translate(-50%,-50%)';
    } else if (this.lookId === null) { this.lookId = e.pointerId; this.px = e.clientX; this.py = e.clientY; }
  }
  _look(dx, dy) { const s = 0.0052 * this.settings.get('sensitivity') / Math.pow(this.zoom, 0.85); this.lx -= dx * s; this.ly -= dy * s * 0.8; }
  _move(e) {
    const p = this.presses.get(e.pointerId);
    if (p) {
      if (!p.moved && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) > TAP_PX) { p.moved = true; if (!p.hold) p.b.classList.remove('down'); p.px = e.clientX; p.py = e.clientY; }
      if (p.moved && p.look) { this._look(e.clientX - p.px, e.clientY - p.py); p.px = e.clientX; p.py = e.clientY; }
      return;
    }
    if (e.pointerId === this.stickId) {
      const r = 54 * this.settings.get('joystickSize'); let dx = (e.clientX - this.sx) / r, dy = (e.clientY - this.sy) / r; const l = Math.hypot(dx, dy);
      if (l > 1) { dx /= l; dy /= l; this.sx = e.clientX - dx * r; this.sy = e.clientY - dy * r; const s = 124 * this.settings.get('joystickSize'); this.base.style.left = this.sx - s / 2 + 'px'; this.base.style.top = this.sy - s / 2 + 'px'; } // the stick follows the thumb
      const dead = l < 0.12 ? 0 : 1; this.mx = dx * dead; this.mz = -dy * dead; this.knob.style.transform = `translate(calc(-50% + ${dx * r}px), calc(-50% + ${dy * r}px))`;
    } else if (e.pointerId === this.lookId) { this._look(e.clientX - this.px, e.clientY - this.py); this.px = e.clientX; this.py = e.clientY; }
  }
  _up(e, cancelled) {
    const p = this.presses.get(e.pointerId);
    if (p) {
      this.presses.delete(e.pointerId); p.b.classList.remove('down');
      if (p.hold) this._btn(p.name, false);
      else if (!cancelled && !p.moved && performance.now() - p.t0 < TAP_MS) this._btn(p.name, true);
    }
    if (e.pointerType === 'mouse') { if (e.button === 0) this.mFire = false; if (e.button === 2) this.ads = false; }
    if (e.pointerId === this.stickId) { this.stickId = null; this.mx = this.mz = 0; this.base.style.display = 'none'; }
    if (e.pointerId === this.lookId) this.lookId = null;
  }
  release() {
    this.keys.clear(); this.mx = this.mz = 0; this.kFire = this.mFire = this.tFire = false; this.jump = false; this.reload = false; this.stickId = this.lookId = null; this.base.style.display = 'none';
    for (const p of this.presses.values()) p.b.classList.remove('down'); this.presses.clear();
  }

  /** Look deltas (radians) accumulated since the last call. */
  takeLook() { const r = [this.lx, this.ly]; this.lx = this.ly = 0; return r; }
  /** Called once per network tick. */
  sample(dt) {
    if (!this.enabled) return { mx: 0, mz: 0, b: 0 };
    const K = this.keys; let mx = this.mx, mz = this.mz, jump = this.jump || K.has('Space'), fire = this.kFire || this.mFire || this.tFire, ads = this.ads;
    if (K.has('KeyA') || K.has('ArrowLeft')) mx -= 1; if (K.has('KeyD') || K.has('ArrowRight')) mx += 1; if (K.has('KeyW') || K.has('ArrowUp')) mz += 1; if (K.has('KeyS') || K.has('ArrowDown')) mz -= 1;
    const gp = navigator.getGamepads?.()[0];
    if (gp) {
      const dz = v => (Math.abs(v) < 0.16 ? 0 : v);
      mx += dz(gp.axes[0]); mz -= dz(gp.axes[1]); this.lx -= dz(gp.axes[2]) * 2.6 * dt / this.zoom; this.ly -= dz(gp.axes[3]) * 1.8 * dt / this.zoom;
      fire = fire || gp.buttons[7]?.pressed; ads = ads || gp.buttons[6]?.pressed; jump = jump || gp.buttons[0]?.pressed;
      if (gp.buttons[2]?.pressed) this.reload = true;
      if (gp.buttons[3]?.pressed && !this.gY) this.cb.swap?.(1); this.gY = gp.buttons[3]?.pressed;
    }
    const l = Math.hypot(mx, mz); if (l > 1) { mx /= l; mz /= l; }
    const b = (fire ? 1 : 0) | (jump ? 2 : 0) | (this.reload ? 4 : 0) | (ads ? 8 : 0); this.reload = false;
    return { mx: Math.round(mx * 100) / 100, mz: Math.round(mz * 100) / 100, b };
  }
}
