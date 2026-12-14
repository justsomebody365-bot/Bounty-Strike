// One match on the client: prediction + reconciliation of the local soldier, interpolation of everyone else,
// first/third-person camera, weapon view, aim assist, and turning server events into visuals and sound.
import * as THREE from 'three';
import { DT, PHYS, WEAPONS, NW, GUNRUN, TEAM_INFO, TRACERS, ECON, ARMOR } from '../../shared/data.js';
import { World as GameWorld } from '../../shared/map.js';
import { newBody, copyBody, stepPlayer, shotDirs, spreadOf, aimDir } from '../../shared/move.js';
import { rayBody } from '../../shared/game.js';
import { angleLerp, clamp } from '../../shared/rng.js';
import { Soldier } from '../render/soldier.js';
import { ViewModel } from '../render/viewmodel.js';
import { pickupMesh } from '../render/fx.js';
import { haptic } from '../input.js';

const INTERP = 0.1, OUT = {}, OUT2 = {}, HIT = {};
const V1 = new THREE.Vector3(), V2 = new THREE.Vector3(), V3 = new THREE.Vector3(), V4 = new THREE.Vector3(), V5 = new THREE.Vector3();
const FR = new THREE.Frustum(), M4 = new THREE.Matrix4(), SPH = new THREE.Sphere();
const wrap = a => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
const r4 = v => Math.round(v * 10000) / 10000;
const STREAK = { 2: 'DOUBLE KILL', 3: 'TRIPLE KILL', 4: 'QUAD KILL', 5: 'RAMPAGE', 7: 'UNSTOPPABLE', 10: 'LEGENDARY' };

export class GameSession {
  constructor(app) { this.app = app; this.info = null; }

  start(info) {
    const app = this.app, W = app.world;
    this.dispose();
    this.info = info; this.me = app.profile.id; this.gw = new GameWorld(info.map); W.setMap(this.gw);
    this.phase = info.phase || 'loading'; this.players = new Map();
    const mine = info.players.find(p => p.id === this.me) || info.players[0]; this.myTeam = mine.team;
    for (const p of info.players) {
      const s = new Soldier(app.asset, { outfit: p.look?.outfit, team: p.team, finish: p.look?.finish, weapon: 0 });
      if (p.id !== this.me) s.setTag(p.name, p.team >= 0 ? TEAM_INFO[p.team].css : '#ff6b5a');
      s.root.visible = false; W.scene.add(s.root);
      const tr = TRACERS.find(t => t.id === p.look?.tracer) || TRACERS[0];
      this.players.set(p.id, { ...p, buf: [], alive: false, hp: 0, w: 0, fl: 0, k: 0, d: 0, lvl: 0, pos: new THREE.Vector3(), yaw: 0, pitch: 0, speed: 0, soldier: s, seen: false, tracer: tr.c });
    }
    this.body = newBody(); this.prev = newBody(); this.srv = newBody(); this.pending = []; this.seq = 0; this.acc = 0; this.corr = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0; this.want = 0; this.kick = 0; this.shake = 0; this.adsK = 0; this.camY = null; this.mePos = new THREE.Vector3(); this.lookD = [0, 0];
    this.rt = null; this.latest = 0; this.money = 0; this.armor = 0; this.armorType = ''; this.helmet = 0; this.resp = 0; this.gp = 0; this.timeLeft = info.limit;
    this.view = app.settings.get('view') === 'tp' ? 'tp' : 'fp';
    this.finish = mine.look?.finish || 'steel'; this.vm = new ViewModel(W, { outfit: mine.look?.outfit, team: mine.team, finish: this.finish }); this.vm.setWeapon(0, this.finish);
    this.pk = this.gw.pickups.map(p => { const m = pickupMesh(p.type, app.fx.glowT); m.position.set(p.x, p.y, p.z); W.scene.add(m); return { m, on: true, type: p.type }; });
    this.hitDist = 30; this.stepAcc = 0; this.killer = null; this.deadT = 0; this.orbit = 0; this.autoFire = false; this.onT = 0; this.spreadPx = 10; this.scoped = false; this.winners = null; this.t = 0; this.roll = 0; this.dip = 0; this.lbx = 0; this.lby = 0;
    app.net.send({ t: 'loaded' });
  }
  enemy(p) { return p.id !== this.me && (this.myTeam < 0 || p.team !== this.myTeam); }
  meP() { return this.players.get(this.me); }

  onPhase(phase, data) {
    this.phase = phase;
    if (phase === 'end') { this.winners = data.winners || []; this.winTeam = data.team; }
  }

  // ------------------------------------------------------------------ network
  onSnap(m) {
    if (!this.info) return;
    this.latest = m.tm; this.timeLeft = m.tl;
    for (const a of m.p) {
      const p = this.players.get(a[0]); if (!p) continue;
      p.buf.push({ t: m.tm, x: a[1], y: a[2], z: a[3], yaw: a[4], pitch: a[5] }); if (p.buf.length > 24) p.buf.shift();
      p.hp = a[6]; p.w = a[7]; p.fl = a[8]; p.alive = !!(a[8] & 1); p.k = a[9]; p.d = a[10]; p.lvl = a[11]; p.seen = true;
    }
    for (let i = 0; i < this.pk.length; i++) this.pk[i].on = m.pk[i] === '1';
    const me = m.me;
    if (me) {
      const s = me.s, S = this.srv, B = this.body, mp = this.meP();
      S.x = s[0]; S.y = s[1]; S.z = s[2]; S.vx = s[3]; S.vy = s[4]; S.vz = s[5]; S.g = s[6]; S.w = s[7]; S.cd = s[8]; S.rl = s[9]; S.sw = s[10]; S.bl = s[11]; S.own = s[12];
      for (let i = 0; i < NW; i++) S.am[i] = s[13 + i];
      S.alive = !!mp?.alive; S.freeze = this.phase !== 'play'; S.yaw = this.yaw; S.pitch = this.pitch;
      while (this.pending.length && this.pending[0].s <= me.a) this.pending.shift();
      for (const inp of this.pending) stepPlayer(S, inp, DT, this.gw, OUT2);
      const ex = B.x - S.x, ey = B.y - S.y, ez = B.z - S.z, err = Math.hypot(ex, ey, ez);
      if (!B.alive || !S.alive || err > 3) { this.corr.set(0, 0, 0); copyBody(S, this.prev); }
      else if (err > 0.0005) { this.corr.x += ex; this.corr.y += ey; this.corr.z += ez; this.prev.x -= ex; this.prev.y -= ey; this.prev.z -= ez; }
      copyBody(S, B);
      this.money = me.mo; this.armor = me.ar; this.armorType = me.at; this.resp = me.rs; this.gp = me.gp; this.helmet = me.he;
      if (!((S.own >> this.want) & 1)) this.want = S.w;
    }
    for (const e of m.ev) this._event(e);
  }

  _event(e) {
    const app = this.app, fx = app.fx, au = app.audio, hud = app.hud, me = this.me;
    switch (e[0]) {
      case 'sh': {
        const p = this.players.get(e[1]); if (!p || e[1] === me) break;
        const W = WEAPONS[e[2]], ends = e[3], eye = V1.set(p.pos.x, p.pos.y + PHYS.eye, p.pos.z), from = p.soldier.root.visible && !p.soldier.dead ? p.soldier.muzzle(V2) : V2.copy(eye);
        p.soldier.kick = 1; fx.flash(from, W.kind === 'rail' ? 0.8 : 0.42 + W.kick * 0.06, W.kind === 'rail' ? 0x7fefff : 0xffd9a0); au.play('shot', { w: e[2], pos: p.pos });
        if (W.kind === 'hit' && p.pos.distanceTo(app.world.camera.position) < 22) { const c = Math.cos(p.yaw), s = Math.sin(p.yaw); fx.shell(V4.set(p.pos.x + c * 0.25 - s * 0.3, p.pos.y + 1.3, p.pos.z - s * 0.25 - c * 0.3), V5.set(c * 2, 1.8, -s * 2), p.pos.y); }
        for (let i = 0; i < ends.length; i += 4) {
          const end = V3.set(ends[i], ends[i + 1], ends[i + 2]);
          if (W.kind === 'rail') fx.beam(from, end); else { // a tracer that would streak right past the camera is not drawn (it would fill the screen)
            const cam = app.world.camera.position, ab = V4.copy(end).sub(from), k = clamp(V5.copy(cam).sub(from).dot(ab) / Math.max(0.01, ab.lengthSq()), 0, 1);
            if (V5.copy(from).addScaledVector(ab, k).distanceTo(cam) > 2.4) fx.tracer(from, end, p.tracer, W.pellets > 1 ? 0.009 : 0.012); }
          if (ends[i + 3] === 1) { const d = V4.copy(end).sub(eye), len = d.length(); d.multiplyScalar(1 / len); const t = this.gw.raycast(eye.x, eye.y, eye.z, d.x, d.y, d.z, len + 0.6, HIT); if (t < Infinity) fx.impact(end, V5.set(HIT.nx, HIT.ny, HIT.nz), HIT.m); }
        }
        break;
      }
      case 'hit': {
        const [, vic, att, dmg, head, armored, x, y, z] = e, pos = V1.set(x, y, z);
        fx.hit(pos, head, armored);
        if (att === me && vic !== me) { hud.hitMarker(head); au.play(head ? 'headshot' : 'hitmark'); fx.number(pos, String(dmg), head ? '#ffd23a' : armored ? '#7fd2ff' : '#ffffff', !!head); }
        if (vic === me) {
          app.world.hurt = Math.min(1, app.world.hurt + 0.25 + dmg / 90); this.shake += 0.12; au.play('hurt'); haptic(app.settings, 'hit');
          const a = this.players.get(att); if (a && att !== me) hud.damageFrom(Math.atan2(-(a.pos.x - this.mePos.x), -(a.pos.z - this.mePos.z)) - this.yaw);
        }
        break;
      }
      case 'kill': {
        const [, vic, att, w, head, streak] = e, v = this.players.get(vic), a = this.players.get(att);
        hud.feed(a, v, w, head, vic === me || att === me);
        if (v) { au.play('death', { pos: v.pos }); fx.sparkle(V1.set(v.pos.x, v.pos.y + 1.1, v.pos.z), 3, 2.2, 1.2, 18); fx.puff(V1, 0.32, 0.32, 0.35, 6, 0.6); }
        if (vic === me) { this.killer = att !== me ? att : null; this.deadT = 0; app.input.ads = false; hud.death(a && att !== me ? a.name : null, WEAPONS[w].name, head); app.world.hurt = 1; }
        else if (att === me) {
          hud.kill(v ? v.name : '?', head, this.info.gm === 'dm' ? ECON.kill + (head ? ECON.headshot : 0) : 0, STREAK[streak]); au.play('kill'); haptic(app.settings, 'kill');
          if (STREAK[streak]) au.play('streak');
        }
        break;
      }
      case 'spawn': if (e[1] === me) { this.yaw = e[2]; this.pitch = 0; this.pending.length = 0; this.camY = null; this.corr.set(0, 0, 0); this.kick = 0; hud.alive(); app.world.hurt = 0; au.play('spawn'); } break;
      case 'rk': fx.rocket(e[1], V1.set(e[3], e[4], e[5]), V2.set(e[6], e[7], e[8]), WEAPONS[6].speed); if (e[2] !== me) { const p = this.players.get(e[2]); if (p) { p.soldier.kick = 1; au.play('shot', { w: 6, pos: p.pos }); } } break;
      case 'ex': { const pos = V1.set(e[2], e[3], e[4]); fx.rocketEnd(e[1]); fx.explode(pos); au.play('explode', { pos }); const d = pos.distanceTo(this.mePos); if (d < 18) { this.shake += 0.9 * (1 - d / 18); haptic(app.settings, 'hit'); } break; }
      case 'pick': {
        const k = this.pk[e[1]]; if (!k) break; const pos = k.m.position;
        if (e[3]) fx.sparkle(pos, 0.6, 3, 1.4); else fx.sparkle(pos, 3.2, 2.4, 0.6, 22);
        au.play(e[3] ? 'heal' : 'cash', { pos }); if (e[2] === me) hud.note(e[3] ? `+${ECON.health} HP` : `+$${ECON.chest}`, e[3] ? 'heal' : 'cash');
        break;
      }
      case 'buy': if (e[1] === me) { au.play('buy'); const it = String(e[2]); if (it[0] === 'w') { this.want = +it.slice(1); hud.note(WEAPONS[this.want].name + ' equipped', 'cash'); } else hud.note(ARMOR[it].name + ' on', 'cash'); hud.shopDirty = true; } break;
      case 'lvl': if (e[1] === me) { this.want = GUNRUN[e[2]]; hud.banner('WEAPON UP', WEAPONS[this.want].name); au.play('levelup'); } break;
      case 'helm': { const p = this.players.get(e[1]); if (p) { fx.sparkle(V1.set(p.pos.x, p.pos.y + 1.7, p.pos.z), 1.5, 2.2, 3, 10); au.play('helm', { pos: p.pos }); } if (e[1] === me) hud.note('Helmet broken', 'warn'); break; }
      case 'rl': if (e[1] !== me) { const p = this.players.get(e[1]); if (p) au.play('reload', { pos: p.pos, w: p.w, quiet: 1 }); } break;
    }
  }

  // ------------------------------------------------------------------ local simulation
  _tick() {
    const app = this.app, raw = app.input.sample(DT), B = this.body;
    if (!B.alive || (this.phase !== 'play' && this.phase !== 'countdown')) return;
    let b = raw.b; if (this.autoFire) b |= 1;
    const inp = { s: ++this.seq, mx: raw.mx, mz: raw.mz, yaw: r4(this.yaw), pitch: r4(this.pitch), b, w: this.want, tm: Math.round((this.rt || 0) * 1000) / 1000 };
    copyBody(B, this.prev); B.freeze = this.phase !== 'play';
    stepPlayer(B, inp, DT, this.gw, OUT);
    if (OUT.fire) this._localFire(inp, OUT.spread);
    if (OUT.jump) app.audio.play('jump');
    if (OUT.land > 2) this.dip = Math.min(0.15, OUT.land * 0.013);
    if (OUT.land > 6) { app.audio.play('land'); this.shake += 0.08; app.fx.puff(V1.set(B.x, B.y + 0.1, B.z), 0.75, 0.68, 0.55, 5, 0.4); }
    if (OUT.reload) app.audio.play('reload', { w: B.w });
    if (OUT.empty) app.audio.play('empty');
    this.pending.push(inp); if (this.pending.length > 45) this.pending.shift();
    app.net.send({ t: 'in', s: inp.s, mx: inp.mx, mz: inp.mz, yaw: inp.yaw, pitch: inp.pitch, b: inp.b, w: inp.w, tm: inp.tm });
  }

  _localFire(inp, spread) {
    const app = this.app, fx = app.fx, B = this.body, W = WEAPONS[B.w], mp = this.meP();
    this.kick += W.kick * 0.011; this.shake += W.kick * 0.01; this.vm.fire(W.kick); app.audio.play('shot', { w: B.w }); haptic(app.settings, 'tap');
    const fp = this.view === 'fp' || this.scoped, cam = app.world.camera;
    const muzzle = fp ? this.vm.muzzleWorld(cam, V2) : mp.soldier.muzzle(V2);
    fx.smoke.add(muzzle.x, muzzle.y, muzzle.z, 0, 0.5, 0, 0.5, 0.12, 0.8, 0.8, 0.8, 0.2, 0.5, -0.2, 1.5);
    if (!fp) { mp.soldier.kick = 1; fx.flash(muzzle, 0.42 + W.kick * 0.06, W.kind === 'rail' ? 0x7fefff : 0xffd9a0); }
    else { fx.light.position.copy(cam.position); fx.light.color.set(W.kind === 'rail' ? 0x7fefff : 0xffc27a); fx.light.intensity = 9; fx.lightT = 0.05; }
    if (W.kind === 'rocket') return;
    if (W.kind === 'hit') { const c = Math.cos(this.yaw), s = Math.sin(this.yaw); fx.shell(V1.set(B.x + c * 0.2 - s * 0.4, B.y + PHYS.eye - 0.14, B.z - s * 0.2 - c * 0.4), V5.set(c * 2.2 + B.vx, 1.8, -s * 2.2 + B.vz), this.mePos.y); }
    const ex = B.x, ey = B.y + PHYS.eye, ez = B.z, dirs = shotDirs(inp.yaw, clamp(inp.pitch, -1.5, 1.5), spread, inp.s, W.pellets);
    for (const d of dirs) {
      let t = Math.min(200, this.gw.raycast(ex, ey, ez, d[0], d[1], d[2], 200, HIT)), onPlayer = false;
      if (W.kind !== 'rail') for (const p of this.players.values()) { if (!p.alive || !this.enemy(p)) continue; const h = rayBody(ex, ey, ez, d[0], d[1], d[2], p.pos.x, p.pos.y, p.pos.z); if (h && h.t < t) { t = h.t; onPlayer = true; } }
      const end = V3.set(ex + d[0] * t, ey + d[1] * t, ez + d[2] * t);
      if (W.kind === 'rail') fx.beam(muzzle, end); else fx.tracer(muzzle, end, mp.tracer, W.pellets > 1 ? 0.009 : 0.013);
      if (!onPlayer && t < 200) fx.impact(end, V4.set(HIT.nx, HIT.ny, HIT.nz), HIT.m);
    }
  }

  setView(v) { this.view = v; this.app.settings.set('view', v); }
  cycleWeapon(dir) { const own = this.body.own; let i = this.want; for (let n = 0; n < NW; n++) { i = (i + dir + NW) % NW; if ((own >> i) & 1) break; } if (i !== this.want) { this.want = i; this.app.audio.play('switch'); } }
  equip(i) { if ((this.body.own >> i) & 1 && i !== this.want) { this.want = i; this.app.audio.play('switch'); } }

  // ------------------------------------------------------------------ frame
  update(dt) {
    if (!this.info) return;
    const app = this.app, W = app.world, cam = W.camera, B = this.body, mp = this.meP(), Wp = WEAPONS[B.w], inp = app.input, touch = inp.touch;
    this.t += dt;
    const playing = B.alive && (this.phase === 'play' || this.phase === 'countdown');
    // ---- look (+ aim assist on touch)
    let [dx, dy] = inp.takeLook(); this.autoFire = false;
    if (touch) { this.lbx += dx; this.lby += dy; const k = 1 - Math.exp(-dt / 0.018); dx = this.lbx * k; dy = this.lby * k; this.lbx -= dx; this.lby -= dy; } // touch events arrive in uneven bursts: spread them over frames so the camera glides
    const ads = playing && inp.ads; inp.zoom = 1 + (Wp.zoom - 1) * this.adsK;
    if (playing) {
      const ex = B.x, ey = B.y + PHYS.eye, ez = B.z, f = aimDir(this.yaw, this.pitch);
      if (touch && app.settings.get('aimAssist') && this.phase === 'play') {
        let best = null, ba = 0.15, bd = 0;
        for (const p of this.players.values()) {
          if (!p.alive || !this.enemy(p) || (p.fl & 32)) continue;
          const cx = p.pos.x - ex, cy = p.pos.y + 1.15 - ey, cz = p.pos.z - ez, d = Math.hypot(cx, cy, cz); if (d > 70 || d < 0.5) continue;
          const ang = Math.acos(clamp((cx * f[0] + cy * f[1] + cz * f[2]) / d, -1, 1));
          if (ang < ba && this.gw.los(ex, ey, ez, p.pos.x, p.pos.y + 1.15, p.pos.z)) { ba = ang; best = p; bd = d; }
        }
        if (best) {
          const k = ba / 0.15, fr = 0.5 + 0.5 * k; dx *= fr; dy *= fr;
          const cx = best.pos.x - ex, cy = best.pos.y + 1.15 - ey, cz = best.pos.z - ez, ty = Math.atan2(-cx, -cz), tp = Math.atan2(cy, Math.hypot(cx, cz));
          const active = Math.abs(inp.mx) + Math.abs(inp.mz) > 0.1 || inp.tFire || Math.abs(dx) + Math.abs(dy) > 0.0005;
          if (active) { const pull = dt * 1.5 * (1 - k * 0.6); this.yaw += clamp(wrap(ty - this.yaw), -pull, pull); this.pitch += clamp(tp - this.pitch, -pull, pull); }
          if (app.settings.get('autoFire') && Wp.kind !== 'rocket' && (!Wp.scope || this.adsK > 0.8) && ba * bd < 0.45 && bd < (Wp.fall[1] < 900 ? Wp.fall[1] : 90)) { this.onT += dt; if (this.onT > 0.1) this.autoFire = true; } else this.onT = 0;
        } else this.onT = 0;
      }
      this.yaw = wrap(this.yaw + dx); this.pitch = clamp(this.pitch + dy, -1.45, 1.45);
    }
    this.lookD[0] = dx / Math.max(dt, 0.001); this.lookD[1] = dy / Math.max(dt, 0.001);
    this.onEnemy = false;
    if (playing) { const f = aimDir(this.yaw, this.pitch), ex = B.x, ey = B.y + PHYS.eye, ez = B.z, tw = this.gw.raycast(ex, ey, ez, f[0], f[1], f[2], 120);
      for (const p of this.players.values()) { if (!p.alive || !this.enemy(p)) continue; const h = rayBody(ex, ey, ez, f[0], f[1], f[2], p.pos.x, p.pos.y, p.pos.z); if (h && h.t < tw) { this.onEnemy = true; break; } } }
    // ---- fixed-rate simulation
    this.acc += dt; let n = 0; while (this.acc >= DT && n++ < 5) { this.acc -= DT; this._tick(); } if (this.acc > DT) this.acc = 0;
    // ---- remote interpolation clock
    const target = this.latest - INTERP;
    if (this.rt === null || Math.abs(target - this.rt) > 0.6) this.rt = target; else this.rt += dt + (target - this.rt) * Math.min(1, dt * 3);
    FR.setFromProjectionMatrix(M4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    for (const p of this.players.values()) {
      const S = p.soldier, buf = p.buf;
      if (p.id === this.me) continue;
      if (buf.length) {
        let i = buf.length - 1; while (i > 0 && buf[i - 1].t > this.rt) i--;
        const b1 = buf[i], a = buf[Math.max(0, i - 1)], span = b1.t - a.t, k = span > 0 ? clamp((this.rt - a.t) / span, 0, 1.2) : 1;
        const jump = Math.hypot(b1.x - a.x, b1.z - a.z) > 4;
        const ox = p.pos.x, oz = p.pos.z;
        if (jump) { p.pos.set(b1.x, b1.y, b1.z); p.yaw = b1.yaw; p.pitch = b1.pitch; p.speed = 0; }
        else { p.pos.set(a.x + (b1.x - a.x) * k, a.y + (b1.y - a.y) * k, a.z + (b1.z - a.z) * k); p.yaw = angleLerp(a.yaw, b1.yaw, Math.min(1, k)); p.pitch = a.pitch + (b1.pitch - a.pitch) * Math.min(1, k); p.speed = span > 0 ? Math.hypot(b1.x - a.x, b1.z - a.z) / span : 0; }
      }
      if (p.alive && p.speed > 4 && Math.random() < dt * 3) app.fx.puff(V1.set(p.pos.x, p.pos.y + 0.05, p.pos.z), 0.75, 0.68, 0.55, 1, 0.3);
      SPH.center.set(p.pos.x, p.pos.y + 1, p.pos.z); SPH.radius = 1.5; this._soldier(p, dt, true, !FR.intersectsSphere(SPH));
    }
    // ---- my render position
    const a = clamp(this.acc / DT, 0, 1), dec = Math.exp(-dt * 14); this.corr.multiplyScalar(dec);
    if (B.alive) this.mePos.set(this.prev.x + (B.x - this.prev.x) * a + this.corr.x, this.prev.y + (B.y - this.prev.y) * a + this.corr.y, this.prev.z + (B.z - this.prev.z) * a + this.corr.z);
    if (mp) { mp.pos.copy(this.mePos); mp.yaw = this.yaw; mp.pitch = this.pitch; mp.speed = Math.hypot(B.vx, B.vz); mp.w = B.w; }
    // ---- camera
    this.adsK += ((ads ? 1 : 0) - this.adsK) * Math.min(1, dt * 12);
    this.kick *= Math.exp(-dt * 9); this.shake *= Math.exp(-dt * 7); this.dip *= Math.exp(-dt * 9);
    { const vr = B.vx * Math.cos(this.yaw) - B.vz * Math.sin(this.yaw); this.roll += (-vr / PHYS.speed * 0.024 - this.roll) * Math.min(1, dt * 8); } // lean into strafes
    this.scoped = !!Wp.scope && this.adsK > 0.75 && playing;
    const aspect = W.w / W.h, baseFov = clamp(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(app.settings.get('fov') || 100) / 2) / aspect) * 180 / Math.PI, 52, aspect < 1 ? 86 : 84);
    let fov = baseFov / (1 + (Math.pow(Wp.zoom, 0.9) - 1) * this.adsK);
    const eyeY = this.mePos.y + PHYS.eye; if (this.camY === null || Math.abs(eyeY - this.camY) > 1.6) this.camY = eyeY; else this.camY += (eyeY - this.camY) * Math.min(1, dt * 20);
    const sh = this.shake * (app.settings.get('shake') ? 1 : 0), shx = (Math.random() - 0.5) * sh * 0.05, shy = (Math.random() - 0.5) * sh * 0.05;
    const fp = (this.view === 'fp' || this.scoped) && B.alive && this.phase !== 'end';
    let showSelf = !fp;
    if (this.phase === 'end' && this.winners) {
      const w = this.players.get(this.winners[0]) || mp; this.orbit += dt * 0.5; fov = baseFov * 0.8;
      cam.position.set(w.pos.x + Math.sin(this.orbit) * 4.2, w.pos.y + 2.2, w.pos.z + Math.cos(this.orbit) * 4.2); cam.lookAt(w.pos.x, w.pos.y + 1.1, w.pos.z);
    } else if (!B.alive) {
      this.deadT += dt; this.orbit += dt * 0.35; const k = this.killer && this.players.get(this.killer), c = this.mePos, r = 4.6;
      const ang = k ? Math.atan2(c.x - k.pos.x, c.z - k.pos.z) + Math.sin(this.orbit) * 0.5 : this.orbit;
      const px = c.x + Math.sin(ang) * r, pz = c.z + Math.cos(ang) * r, d = V1.set(px - c.x, 2.4, pz - c.z), len = d.length(); d.multiplyScalar(1 / len);
      const t = Math.min(len, this.gw.raycast(c.x, c.y + 0.6, c.z, d.x, d.y, d.z, len) - 0.3);
      cam.position.set(c.x + d.x * t, c.y + 0.6 + d.y * t, c.z + d.z * t); if (k) cam.lookAt(k.pos.x, k.pos.y + 1.2, k.pos.z); else cam.lookAt(c.x, c.y + 0.5, c.z);
    } else if (fp) {
      cam.position.set(this.mePos.x, this.camY - this.dip, this.mePos.z); cam.rotation.set(this.pitch + this.kick + shy, this.yaw + shx, this.roll);
    } else {
      const f = aimDir(this.yaw, this.pitch), rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
      const hit = Math.min(120, this.gw.raycast(this.mePos.x, this.camY, this.mePos.z, f[0], f[1], f[2], 120));
      this.hitDist += (clamp(hit, 4, 90) - this.hitDist) * Math.min(1, dt * 8);
      const dist = 3.4 - this.adsK * 1.7, side = 1.1 - this.adsK * 0.45, px = this.mePos.x, py = this.camY + 0.12, pz = this.mePos.z;
      const d = V1.set(-f[0] * dist + rx * side, -f[1] * dist + 0.32, -f[2] * dist + rz * side), len = d.length(); d.multiplyScalar(1 / len);
      const t = Math.max(0.35, Math.min(len, this.gw.raycast(px, py, pz, d.x, d.y, d.z, len + 0.3) - 0.3));
      cam.position.set(px + d.x * t, py + d.y * t, pz + d.z * t);
      cam.lookAt(this.mePos.x + f[0] * this.hitDist, this.camY + f[1] * this.hitDist, this.mePos.z + f[2] * this.hitDist);
      cam.rotation.x += this.kick + shy; cam.rotation.y += shx;
      if (t < 0.9) showSelf = false;
    }
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = fov; cam.updateProjectionMatrix(); }
    // ---- soldiers + weapon view
    if (mp) { mp.soldier.setShadowOnly(fp && B.alive); this._soldier(mp, dt, true); if (!showSelf && !fp && B.alive) mp.soldier.root.visible = false; }
    this.vm.setWeapon(B.w, this.finish);
    const busy = Math.max(B.sw > 0 ? B.sw / 0.32 : 0, B.rl > 0 ? Math.min(1, Math.min(B.rl, Wp.reload - B.rl) * 5) : 0);
    this.vm.update(dt, { speed: Math.hypot(B.vx, B.vz), ground: !!B.g, ads, busy, dyaw: clamp(this.lookD[0] * 0.02, -0.2, 0.2), dpitch: clamp(this.lookD[1] * 0.02, -0.2, 0.2), visible: fp && !this.scoped, narrow: aspect < 1 });
    W.vmVisible = fp && !this.scoped && B.alive;
    W.vmCamera.fov = (aspect < 1 ? 70 : 54) - this.adsK * (aspect < 1 ? 16 : 14); W.vmCamera.updateProjectionMatrix();
    // ---- pickups, feedback
    for (const k of this.pk) { k.m.visible = k.on; if (k.on) { k.m.inner.rotation.y = this.t * 1.4; k.m.inner.position.y = 0.12 + Math.sin(this.t * 2.4 + k.m.position.x) * 0.07; } }
    W.hurt = Math.max(B.alive && mp && mp.hp < 35 ? 0.25 + Math.sin(this.t * 5) * 0.08 : 0, W.hurt - dt * 1.6);
    if (B.alive && B.g) { this.stepAcc += Math.hypot(B.vx, B.vz) * dt; if (this.stepAcc > 2.3) { this.stepAcc = 0; app.audio.play('step'); } }
    app.audio.listener.x = cam.position.x; app.audio.listener.z = cam.position.z; app.audio.listener.yaw = this.yaw;
    this.spreadPx = Math.tan(spreadOf(B, ads)) / Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2) * (W.h / 2);
    this.ads = ads; this.fp = fp;
  }

  _soldier(p, dt, visible, skipPose) {
    const S = p.soldier;
    if (!p.seen) { S.root.visible = false; return; }
    if (p.alive && S.dead) S.spawn(); else if (!p.alive && !S.dead) S.die();
    S.setWeapon(p.w);
    S.root.position.copy(p.pos); S.root.rotation.y = p.yaw;
    if (!S.dead) S.root.visible = visible;
    if (S.tag) S.tag.visible = !S.dead && (p.team === this.myTeam && this.myTeam >= 0 || p.pos.distanceTo(this.app.world.camera.position) < 32);
    S.update(dt, { speed: p.speed, pitch: p.pitch, reloading: !!(p.fl & 128), hidden: !visible || skipPose });
  }

  dispose() {
    if (!this.info) return;
    const sc = this.app.world.scene;
    for (const p of this.players.values()) { sc.remove(p.soldier.root); p.soldier.dispose(); }
    for (const k of this.pk) sc.remove(k.m);
    this.vm?.dispose(); this.app.world.vmVisible = false; this.app.world.hurt = 0; this.info = null;
  }
}
