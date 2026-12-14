// Bot brain: produces the same kind of input a human sends (move, look, buttons, weapon). Runs on whichever side hosts the match.
// Bots navigate the map's walk/jump graph, pick fights, keep a weapon-appropriate range, loot, and shop with their kill money.
import { PHYS, WEAPONS, ARMOR, GUNRUN, DT } from './data.js';
import { RNG, clamp } from './rng.js';

const RANGE = [9, 8, 5, 15, 26, 14, 13, 20];
const wrap = a => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

export class BotBrain {
  constructor(id, seed, skill = 0.55) {
    this.id = id; this.rng = new RNG(seed); this.skill = clamp(skill, 0.1, 1);
    this.yaw = 0; this.pitch = 0; this.init = false;
    this.path = null; this.pi = 0; this.pathT = 0; this.goal = null;
    this.tid = null; this.seenT = 0; this.reactT = 0; this.scanT = 0; this.lastSeen = null;
    this.strafe = 1; this.strafeT = 0; this.shopT = 1 + this.rng.next() * 2; this.stuckT = 0; this.lx = 0; this.lz = 0; this.jumpT = 0;
    this.errY = 0; this.errP = 0; this.errT = 0; this.wanderT = 0; this.fav = this.rng.pick([1, 2, 3, 3, 3, 5, 4]); this.burst = 0;
  }

  think(G) {
    const me = G.players.get(this.id); if (!me) return null;
    const s = me.s, W = G.world, rng = this.rng;
    if (!me.alive) { this.path = null; this.tid = null; this.init = false; return { mx: 0, mz: 0, b: 0, yaw: this.yaw, pitch: this.pitch, w: s.w }; }
    if (!this.init) { this.yaw = s.yaw; this.pitch = 0; this.init = true; this.lx = s.x; this.lz = s.z; this.stuckT = 0; }
    const live = G.phase === 'play';
    // ---- shop
    let want = s.w;
    if (G.gm === 'dm') {
      this.shopT -= DT;
      if (this.shopT <= 0) {
        this.shopT = 1.5 + rng.next() * 2;
        let top = 0; for (let i = 1; i < WEAPONS.length; i++) if ((s.own >> i) & 1 && WEAPONS[i].price > WEAPONS[top].price) top = i;
        const fav = WEAPONS[this.fav];
        if (!((s.own >> this.fav) & 1) && me.money >= fav.price) G.buy(this.id, 'w' + this.fav);
        else if ((s.own >> this.fav) & 1 || top > 0) {
          if (me.ar < 25 && me.money >= ARMOR.heavy.price + 600) G.buy(this.id, 'heavy'); else if (me.ar < 10 && me.money >= ARMOR.vest.price + 300) G.buy(this.id, 'vest');
          if (!me.helmet && me.money >= 2500) G.buy(this.id, 'helmet');
          for (const up of [7, 5, 3]) if (!((s.own >> up) & 1) && WEAPONS[up].price > WEAPONS[top].price && me.money >= WEAPONS[up].price + 500) { G.buy(this.id, 'w' + up); break; }
        } else if (top === 0 && me.money >= WEAPONS[1].price && fav.price > 2500 && me.d >= 2) G.buy(this.id, 'w1');
      }
      for (let i = 0; i < WEAPONS.length; i++) if ((s.own >> i) & 1 && WEAPONS[i].price >= WEAPONS[want].price) want = i;
    } else want = GUNRUN[Math.min(me.lvl, GUNRUN.length - 1)];
    const Wp = WEAPONS[s.w];
    const ex = s.x, ey = s.y + PHYS.eye, ez = s.z;

    // ---- target
    this.scanT -= DT;
    if (this.scanT <= 0) {
      this.scanT = 0.18 + rng.next() * 0.1;
      let best = null, bd = 1e9;
      for (const q of G.players.values()) {
        if (!q.alive || !G.enemies(me, q)) continue;
        const d = Math.hypot(q.s.x - ex, q.s.z - ez);
        if (d > 70) continue;
        const ang = Math.abs(wrap(Math.atan2(-(q.s.x - ex), -(q.s.z - ez)) - this.yaw));
        const aware = ang < 1.5 || d < 6 || (G.clock - me.lastHurt < 1.5);
        if (!aware) continue;
        if (!W.los(ex, ey, ez, q.s.x, q.s.y + 1.3, q.s.z)) continue;
        const sc = d - (q.id === this.tid ? 4 : 0) - (100 - q.hp) * 0.05;
        if (sc < bd) { bd = sc; best = q; }
      }
      if (best) { if (this.tid !== best.id) { this.tid = best.id; this.reactT = 0.55 - this.skill * 0.38 + rng.next() * 0.15; } this.seenT = 0; this.lastSeen = { x: best.s.x, y: best.s.y, z: best.s.z }; }
      else if (this.tid) { this.seenT += 0.25; if (this.seenT > 2.5) this.tid = null; }
    }
    const T = this.tid ? G.players.get(this.tid) : null;
    const tgt = T && T.alive ? T : null; if (!tgt) this.tid = null;
    const visible = tgt && this.seenT === 0;

    // ---- where to go
    let mxw = 0, mzw = 0, jump = false; // desired world-space move
    const dT = tgt ? Math.hypot(tgt.s.x - s.x, tgt.s.z - s.z) : 0, pref = RANGE[s.w];
    let goal = null;
    if (visible && dT < pref * 1.25 && Math.abs(tgt.s.y - s.y) < 2.2) {
      // fight: hold range, strafe
      this.strafeT -= DT; if (this.strafeT <= 0) { this.strafeT = 0.5 + rng.next() * 1.1; this.strafe = rng.next() < 0.5 ? -1 : 1; if (rng.next() < 0.12 + this.skill * 0.15) this.jumpT = 0.1; }
      const dx = (tgt.s.x - s.x) / (dT || 1), dz = (tgt.s.z - s.z) / (dT || 1);
      const push = dT > pref ? 0.7 : dT < pref * 0.55 ? -0.8 : 0;
      mxw = dx * push + -dz * this.strafe * 0.9; mzw = dz * push + dx * this.strafe * 0.9;
      // don't strafe into walls or off ledges
      const nx = s.x + mxw * 0.9, nz = s.z + mzw * 0.9;
      if (W.blocked(nx, nz, s.y) || W.ground(nx, nz, s.y, false) < s.y - 1.2) { this.strafe = -this.strafe; mxw = dx * push; mzw = dz * push; }
      this.path = null;
    } else {
      if (tgt) goal = visible ? tgt.s : this.lastSeen;
      else {
        // loot or hunt
        this.wanderT -= DT;
        if (!this.goal || this.wanderT <= 0 || Math.hypot(this.goal.x - s.x, this.goal.z - s.z) < 1.2) {
          this.wanderT = 6 + rng.next() * 4; this.goal = null;
          let bd = 1e9;
          for (const k of G.pk) { if (!k.on || k.off) continue; if (k.type === 'health' && me.hp > 70) continue; const d = Math.hypot(k.x - s.x, k.z - s.z) * (k.type === 'health' ? 0.5 : 1); if (d < 22 && d < bd) { bd = d; this.goal = k; } }
          if (!this.goal || rng.next() < 0.5) { let nd = 1e9, e = null; for (const q of G.players.values()) { if (!q.alive || !G.enemies(me, q)) continue; const d = Math.hypot(q.s.x - s.x, q.s.z - s.z); if (d < nd) { nd = d; e = q; } } if (e) this.goal = { x: e.s.x, y: e.s.y, z: e.s.z }; }
          if (!this.goal) { const sp = rng.pick(W.spawns); this.goal = { x: sp.x * 0.5, y: 0, z: sp.z * 0.5 }; }
          this.path = null;
        }
        goal = this.goal;
      }
      if (goal) {
        this.pathT -= DT;
        if ((!this.path || this.pathT <= 0) && (G.pathBudget ?? 1) > 0) {
          G.pathBudget = (G.pathBudget ?? 1) - 1; this.pathT = 0.7 + rng.next() * 0.5;
          const a = W.navNearest(s.x, s.y, s.z), b = W.navNearest(goal.x, goal.y, goal.z);
          this.path = W.path(a, b); this.pi = 0;
        }
        const N = W.nav.nodes;
        if (this.path && this.pi < this.path.length) {
          let n = N[this.path[this.pi]];
          while (this.pi < this.path.length - 1 && Math.hypot(n.x - s.x, n.z - s.z) < 0.45 && Math.abs(n.y - s.y) < 0.6) n = N[this.path[++this.pi]];
          if (this.pi === this.path.length - 1 && Math.hypot(n.x - s.x, n.z - s.z) < 0.35) this.pi++;
          const dx = n.x - s.x, dz = n.z - s.z, d = Math.hypot(dx, dz) || 1;
          mxw = dx / d; mzw = dz / d;
          if (n.y > s.y + PHYS.step + 0.02 && d < 1.3 && s.g) jump = true;
        } else if (Math.hypot(goal.x - s.x, goal.z - s.z) > 0.6) { const dx = goal.x - s.x, dz = goal.z - s.z, d = Math.hypot(dx, dz); mxw = dx / d; mzw = dz / d; }
      }
    }
    // stuck detection
    this.stuckT += DT;
    if (this.stuckT > 0.5) {
      const moved = Math.hypot(s.x - this.lx, s.z - this.lz); this.lx = s.x; this.lz = s.z; this.stuckT = 0;
      if (moved < 0.25 && (mxw || mzw) && live) { jump = true; this.path = null; this.pathT = 0; this.strafe = -this.strafe; if (rng.next() < 0.4) this.goal = null; }
    }
    if (this.jumpT > 0) { this.jumpT -= DT; jump = true; }

    // ---- aim
    let fire = false, ads = false, ty, tp;
    if (visible) {
      const rocket = Wp.kind === 'rocket';
      const lead = rocket ? dT / Wp.speed : 0;
      const ax = tgt.s.x + tgt.s.vx * lead, az = tgt.s.z + tgt.s.vz * lead, ay = tgt.s.y + (rocket ? 0.15 : this.skill > 0.7 ? 1.5 : 1.15);
      const dx = ax - ex, dy = ay - ey, dz = az - ez, hd = Math.hypot(dx, dz);
      ty = Math.atan2(-dx, -dz); tp = Math.atan2(dy, hd);
      this.errT -= DT;
      if (this.errT <= 0) { this.errT = 0.25 + rng.next() * 0.3; const e = (0.11 - this.skill * 0.085) * (1 + Math.min(1, Math.hypot(tgt.s.vx, tgt.s.vz) / 6)); this.errY = (rng.next() * 2 - 1) * e; this.errP = (rng.next() * 2 - 1) * e * 0.6; }
      ty += this.errY; tp += this.errP;
      this.reactT -= DT;
      const off = Math.abs(wrap(ty - this.yaw)) + Math.abs(tp - this.pitch);
      const inRange = dT < (Wp.fall[1] < 900 ? Wp.fall[1] * 1.1 : 80);
      if (this.reactT <= 0 && off < 0.09 + (Wp.pellets > 1 ? 0.06 : 0) && inRange && live) {
        // tap-fire at long range with automatic guns
        if (Wp.rpm > 500 && dT > 22) { this.burst -= DT; if (this.burst < -0.25) this.burst = 0.35; fire = this.burst > 0; } else fire = true;
        if (rocket && dT < 4.5) fire = false;
      }
      ads = (Wp.scope || dT > 16) && off < 0.5;
    } else {
      if (mxw || mzw) { ty = Math.atan2(-mxw, -mzw); tp = 0; }
      else { ty = this.yaw; tp = 0; }
      if (tgt && this.lastSeen) { ty = Math.atan2(-(this.lastSeen.x - ex), -(this.lastSeen.z - ez)); }
    }
    const rate = (3.5 + this.skill * 6) * DT;
    this.yaw += clamp(wrap(ty - this.yaw), -rate, rate); this.yaw = wrap(this.yaw);
    this.pitch += clamp(tp - this.pitch, -rate, rate);
    // world move → local stick
    const sn = Math.sin(this.yaw), cs = Math.cos(this.yaw);
    const mx = cs * mxw - sn * mzw, mz = -sn * mxw - cs * mzw;
    let b = (fire ? 1 : 0) | (jump ? 2 : 0) | (ads ? 8 : 0);
    if (!visible && s.rl === 0 && s.am[s.w] < Wp.mag * 0.4) b |= 4;
    return { mx: clamp(mx, -1, 1), mz: clamp(mz, -1, 1), yaw: this.yaw, pitch: this.pitch, b, w: want };
  }
}
