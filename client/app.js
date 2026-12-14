// App shell: boot, connection, routing, match flow, 3D backdrop + soldier line-up for menus, main loop.
import * as THREE from 'three';
import { World } from './render/world.js';
import { loadSoldier, Soldier } from './render/soldier.js';
import { FX } from './render/fx.js';
import { Settings, IS_MOBILE } from './settings.js';
import { Net } from './net.js';
import { Audio } from './audio.js';
import { Input, haptic } from './input.js';
import { HUD } from './ui/hud.js';
import { GameSession } from './game/session.js';
import { h, toast } from './ui/core.js';
import * as S from './ui/screens.js';
import { MAPS, MODES, TEAMS, DEFAULT_LOOK } from '../shared/data.js';
import { World as GameWorld } from '../shared/map.js';

export class App {
  constructor() {
    this.ui = document.getElementById('ui');
    this.settings = new Settings();
    this.world = new World(document.body, this.settings);
    this.fx = new FX(this.world);
    this.net = new Net(); this.audio = new Audio(this.settings); this.input = new Input(this.settings);
    this.screen = 'splash'; this.profile = null; this.room = null; this.session = null; this.inMatch = false; this.overlay = null; this.asset = null;
    this.settings.on(k => { if (k === 'quality' || k === '*') this.world.setQuality(this.settings.get('quality')); if (['music', 'sfx', 'master', '*'].includes(k)) this.audio.applyVolumes(); if (k === 'view' && this.session?.info) this.session.view = this.settings.get('view'); });
    this._wire();
    this.menuWorld = new GameWorld('ruins'); this.world.setMap(this.menuWorld);
    this.show = []; this.showSig = ''; this.showMode = 'menu'; this.t = 0;
    const I = this.input;
    I.on('swap', d => this.session?.cycleWeapon(d)); I.on('slot', i => this.session?.equip(i)); I.on('shop', () => this.hud?.toggleShop());
    I.on('view', () => { const s = this.session; if (s?.info) { s.setView(s.view === 'fp' ? 'tp' : 'fp'); this.audio.play('click'); } });
    I.on('pause', () => { if (I.skipPause) { I.skipPause = false; return; } if (!this.inMatch) return; if (this.hud?.shopEl) return this.hud.closeShop(); if (this.overlayName === 'pause') this.resume(); else if (!this.overlay) this.pause(); });
    I.on('score', v => this.hud?.toggleScore(v === true ? undefined : false));
    this.go('splash');
    loadSoldier().then(a => { this.asset = a; const t = document.getElementById('tapmsg'); if (t) t.textContent = 'TAP TO START'; }).catch(e => { console.error(e); toast('Could not load the soldier model', 'err'); });
    this.last = performance.now(); this.running = true;
    const loop = () => { requestAnimationFrame(loop); if (this.running) this.frame(); }; requestAnimationFrame(loop);
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.audio.suspend(); else this.audio.resume(); });
    window.__app = this; document.getElementById('boot')?.remove();
  }
  /** Test hooks: stop the render loop and step frames by hand. */
  stopLoop() { this.running = false; }
  step(dt = 1 / 30, n = 1) { for (let i = 0; i < n; i++) this.frame(dt); }

  async begin() {
    if (this.booting || !this.asset) return; this.booting = true;
    this.audio.start(); this.audio.play('confirm');
    const t = document.getElementById('tapmsg'); if (t) t.textContent = 'CONNECTING…';
    if (IS_MOBILE) { try { await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); } catch {} try { await screen.orientation?.lock?.('landscape'); } catch {} }
    const url = new URLSearchParams(location.search).has('local') ? null : this.net.serverUrl(this.settings.get('server'));
    let ok = false; if (url) ok = await this.net.connectOnline(url);
    if (!ok) { this.net.disconnectOnline(); await this.net.connectLocal(); }
    this.audio.setTheme('menu', { root: 57 });
  }
  async retryOnline() {
    const url = this.net.serverUrl(this.settings.get('server'));
    if (!url) return toast('No server set. Add one in Settings.', 'err');
    toast('Connecting…');
    const ok = await this.net.connectOnline(url);
    if (!ok) { this.net.disconnectOnline(); await this.net.connectLocal(); toast('Could not reach the server', 'err'); } else toast('Online', 'unlock');
    this.render();
  }

  _wire() {
    const N = this.net;
    N.on('welcome', m => {
      this.profile = m.profile;
      if (this.screen === 'splash') {
        if (N.mode === 'local') toast('Offline: Vs Bots works. Online play needs a server.');
        this.go('menu');
        const code = new URLSearchParams(location.search).get('room');
        if (code && N.mode === 'online') { N.send({ t: 'room.join', code }); history.replaceState(null, '', location.pathname); }
      }
    });
    N.on('profile', m => { this.profile = m.profile; if (!this.inMatch && ['menu', 'custom', 'ranks'].includes(this.screen)) this.render(); });
    N.on('error', m => { toast(m.msg, 'err'); this.audio.play('error'); if (m.code === 'version') setTimeout(() => location.reload(), 2500); });
    N.on('toast', m => { toast(m.msg, m.kind || ''); if (m.kind === 'err') this.audio.play('error'); });
    N.on('claimed', m => { toast(`+${m.coins} coins`, 'unlock'); this.audio.play('cash'); });
    N.on('lb', m => this.onLeaderboard?.(m));
    N.on('mm', m => { this.mm = m; if (this.screen === 'play') this.render(); if (m.status === 'found') { toast('Match found', 'unlock'); this.audio.play('confirm'); } });
    N.on('kicked', () => { toast('You were removed from the room', 'err'); this.room = null; this.go('play'); });
    N.on('left', () => { if (!this.inMatch && this.screen === 'lobby') { this.room = null; this.go('play'); } });
    N.on('room', m => {
      this.room = m.room;
      if (m.room.state === 'lobby') { if (this.inMatch || this.screen === 'results') this.endMatch(); if (this.screen !== 'lobby') this.go('lobby'); else this.render(); }
      else if (this.screen === 'results') this.render();
    });
    N.on('start', m => this.startMatch(m.info));
    N.on('phase', m => this.onPhase(m.phase, m.data));
    N.on('s', m => this.session?.onSnap(m));
    N.on('results', m => this.showResults(m));
    N.on('net', m => { if (m.status === 'reconnecting' && this.inMatch) toast('Connection lost. Reconnecting…', 'err'); });
  }

  go(name) { if (this.inMatch && name === 'menu' && this.overlayName === 'settings') return this.pause(); this.screen = name; this.render(); }
  render() {
    if (this.screen !== 'splash' && !this.profile) return;
    const map = { splash: S.splash, menu: S.menu, play: S.play, lobby: S.lobby, custom: S.custom, ranks: S.ranks, settings: S.settings, results: (a) => S.results(a, this.lastResults) };
    if (this.screen === 'game') return;
    const el = map[this.screen]?.(this);
    for (const c of [...this.ui.children]) if (!c.classList.contains('toastbox') && c !== this.hud?.el) c.remove();
    if (el) this.ui.prepend(el);
    if (!this.inMatch) {
      if (this.screen === 'lobby' && this.room) this.showcase(this.room.players.map(p => ({ id: p.id, look: p.look, team: p.team })), 'lobby');
      else if (this.screen === 'results' && this.lastResults) this.showcase(this.lastResults.results.players.filter(p => this.lastResults.results.winners.includes(p.id)).map(p => ({ id: p.id, look: p.look, team: p.team })), 'lobby');
      else if (this.screen !== 'custom') this.showcase([], 'menu');
    }
  }

  // ---------------------------------------------------------------- menu backdrop: map fly-by + soldier line-up
  showcase(list, mode) {
    this.showMode = mode;
    const sig = JSON.stringify(list);
    if (sig === this.showSig || !this.asset) { if (!this.asset) this.showSig = ''; return; }
    this.showSig = sig;
    for (const s of this.show) { this.world.scene.remove(s.root); s.dispose(); }
    this.show = list.slice(0, 6).map((it, i) => { const look = { ...DEFAULT_LOOK, ...it.look }, s = new Soldier(this.asset, { outfit: look.outfit, team: it.team ?? -1, finish: look.finish, weapon: [3, 4, 1, 5, 2, 7][i % 6] }); this.world.scene.add(s.root); return s; });
  }
  _backdrop(dt) {
    const cam = this.world.camera, n = this.show.length, portrait = innerWidth < innerHeight, mode = this.showMode;
    this.show.forEach((s, i) => {
      const z = 4.5 + (i - (n - 1) / 2) * 1.2;
      s.root.visible = true; s.root.position.set(-16 + (i % 2) * 0.35, 0, z); s.root.rotation.y = Math.PI / 2 + (mode === 'custom' ? Math.sin(this.t * 0.6) * 0.7 : (i - (n - 1) / 2) * -0.08);
      s.update(dt, { speed: 0, pitch: Math.sin(this.t * 0.7 + i) * 0.06, reloading: false });
    });
    let P, L, fov = 52;
    if (mode === 'custom') { const o = portrait ? 0 : 1.05; P = [-19.5, 1.55, 4.5 + o]; L = [-16, 1.05, 4.5 + o]; fov = portrait ? 62 : 44; }
    else if (mode === 'lobby' && n) { P = [-22.2, 1.9, 4.5]; L = [-16, 1.15, 4.5]; fov = portrait ? 80 : 56; }
    else { const a = this.t * 0.045 + 0.9; P = [Math.sin(a) * 21, 7 + Math.sin(this.t * 0.11) * 1.5, Math.cos(a) * 21]; L = [0, 2.4, 0]; fov = 58; }
    const p = new THREE.Vector3(...P), l = new THREE.Vector3(...L), k = this.camMode === mode ? Math.min(1, dt * 4) : 1; this.camMode = mode;
    this.camPos = (this.camPos || p.clone()).lerp(p, k); this.camLook = (this.camLook || l.clone()).lerp(l, k);
    cam.position.copy(this.camPos); cam.lookAt(this.camLook);
    if (cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix(); }
  }

  // ---------------------------------------------------------------- match flow
  startMatch(info) {
    if (!this.asset) return;
    if (!this.inMatch) { this.inMatch = true; this.session = new GameSession(this); if (!this.hud) this.hud = new HUD(this); }
    this.closeOverlay(); for (const s of this.show) s.root.visible = false; this.fx.clear();
    for (const c of [...this.ui.children]) if (!c.classList.contains('toastbox')) c.remove();
    this.hud.clear(); this.hud.mount(this.ui); this.screen = 'game';
    this.session.start(info);
    this.audio.setTheme('match', { root: 57, ambience: 'wind' });
    this._overlay('loading', h('div', { class: 'overlay' }, h('div', { class: 'panel mapcard' }, h('div', { class: 'muted' }, `${MODES[info.gm].name} · ${TEAMS[info.teams].name}`), h('div', { class: 'nm' }, MAPS[info.map].name), h('div', null, MAPS[info.map].desc), h('div', { class: 'muted' }, info.gm === 'dm' ? `First to ${info.target} kills. Kills pay cash — spend it in the shop.` : 'Two kills per gun. Finish all 8 guns to win.'))));
    this.input.enabled = false;
    if (info.phase === 'play' || info.phase === 'countdown') { this.closeOverlay(); this.input.enabled = true; }
    if (IS_MOBILE && innerWidth < innerHeight && !this.rot) { this.rot = 1; toast('Turn your phone sideways for the best view'); }
  }
  onPhase(phase, data) {
    const s = this.session; if (!s?.info) return;
    s.onPhase(phase, data);
    if (phase === 'countdown') {
      if (this.overlayName === 'loading') this.closeOverlay();
      this.input.enabled = true; clearInterval(this.cdIv); let n = 3;
      const tick = () => { if (!this.inMatch || this.session?.phase !== 'countdown') return clearInterval(this.cdIv); if (n > 0) { this.hud.big(String(n)); this.audio.play('beep'); n--; } };
      if (!data.resume) { setTimeout(tick, 350); this.cdIv = setInterval(tick, 1000); }
    }
    if (phase === 'play') { clearInterval(this.cdIv); if (this.overlayName === 'loading') this.closeOverlay(); if (!this.overlay) this.input.enabled = true; if (!data.resume) { this.hud.big('GO!', 'go'); this.audio.play('beep', { high: true }); } }
    if (phase === 'end') {
      this.input.enabled = false; this.input.release(); this.input.skipPause = true; this.input.unlock(); this.hud.closeShop(); this.hud.alive();
      const won = (data.winners || []).includes(this.profile.id); this.hud.big(won ? 'VICTORY' : 'DEFEAT', 'hold ' + (won ? 'win' : 'lose')); this.audio.play(won ? 'victory' : 'defeat');
    }
  }
  showResults(m) {
    this.lastResults = m; this.endMatch();
    if (m.results.winners.includes(this.profile.id)) haptic(this.settings, 'success');
    if (m.reward?.levelAfter > m.reward?.levelBefore) setTimeout(() => this.audio.play('levelup'), 900);
    this.go('results');
  }
  endMatch() {
    if (!this.inMatch) return;
    this.inMatch = false; clearInterval(this.cdIv); this.closeOverlay(); this.input.enabled = false; this.input.release(); this.input.skipPause = true; this.input.unlock();
    this.session?.dispose(); this.session = null; this.hud?.clear(); this.hud?.unmount(); this.fx.clear();
    this.world.setMap(this.menuWorld); this.camPos = null; this.showSig = '';
    this.audio.setTheme('menu', { root: 57 });
  }
  leaveMatch() { this.net.send({ t: 'room.leave' }); this.room = null; this.endMatch(); this.go('menu'); }
  _overlay(name, el) { this.overlay?.remove(); this.overlay = el; this.overlayName = name; this.ui.append(el); if (name !== 'loading') { this.input.enabled = false; this.input.release(); this.input.skipPause = true; this.input.unlock(); } }
  closeOverlay() { this.overlay?.remove(); this.overlay = null; this.overlayName = null; const ph = this.session?.phase; if (this.inMatch && (ph === 'play' || ph === 'countdown')) this.input.enabled = true; }
  pause() { if (!this.inMatch) return; this.audio.play('click'); this._overlay('pause', S.pause(this)); if (this.room?.mode === 'practice') this.net.send({ t: 'pause', v: true }); }
  resume() { this.closeOverlay(); if (this.room?.mode === 'practice') this.net.send({ t: 'pause', v: false }); this.input.lock(); }
  openSettings() { this._overlay('settings', S.settings(this, true)); }

  frame(fixed, noRender) {
    const now = performance.now(), dt = fixed || Math.min(0.1, (now - this.last) / 1000); this.last = now; this.t += dt;
    if (this.inMatch && this.session?.info) { this.session.update(dt); this.hud?.update(dt); }
    else this._backdrop(dt);
    this.fx.setScale(); this.fx.update(dt, this.world.camera);
    if (!noRender) { this.world.render(dt); if (!fixed) { this.world.adapt(dt); this.fps = (this.fps || 60) * 0.92 + (1 / Math.max(dt, 0.001)) * 0.08; } }
  }
  /** Test hook: run game logic at 30 Hz without drawing (frames are drawn on demand with draw()). */
  headless(on = true) { this.running = false; clearInterval(this.hlIv); if (on) this.hlIv = setInterval(() => this.frame(0, true), 16); }
  draw() { this.world.render(0.016); }
}
