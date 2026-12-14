// Persistent client settings (localStorage).
const KEY = 'bs_settings_v1';
const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && window.innerWidth < 1100);
export const DEFAULTS = {
  quality: isMobile ? 'medium' : 'high', shake: true, view: 'fp', fov: 100,
  sensitivity: 1, joystickSize: 1, leftHanded: false, aimAssist: true, autoFire: true,
  haptics: true, master: 0.8, music: 0.5, sfx: 0.9, ambience: 0.6,
  server: '', tips: true, showFps: false,
};
export class Settings {
  constructor() { this.v = { ...DEFAULTS }; try { Object.assign(this.v, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch {} this.listeners = []; }
  get(k) { return this.v[k]; }
  set(k, val) { this.v[k] = val; try { localStorage.setItem(KEY, JSON.stringify(this.v)); } catch {} for (const f of this.listeners) f(k, val); }
  on(f) { this.listeners.push(f); }
  reset() { this.v = { ...DEFAULTS }; try { localStorage.setItem(KEY, JSON.stringify(this.v)); } catch {} for (const f of this.listeners) f('*'); }
}
export const IS_MOBILE = isMobile;
