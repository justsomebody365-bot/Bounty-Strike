// Authoritative match simulation: spawning, shooting with lag compensation, damage/armor, cash + shop, rockets, pickups,
// Bounty Brawl (free-for-all / teams) and Gun Run. Runs on the server; the browser runs the same code only for offline play vs bots.
import { DT, PHYS, WEAPONS, NW, ARMOR, ECON, GUNRUN, GUNRUN_KILLS, TEAMS, TIME_LIMIT, killTarget } from './data.js';
import { getWorld, MAP_IDS } from './map.js';
import { RNG } from './rng.js';
import { newBody, stepPlayer, shotDirs } from './move.js';

export const AWARDS = {
  mvp: { icon: '🎯', name: 'MVP', desc: 'Most kills' },
  sharp: { icon: '💀', name: 'Sharpshooter', desc: 'Most headshot kills' },
  tank: { icon: '🔥', name: 'Heavy Hitter', desc: 'Most damage dealt' },
  rich: { icon: '💰', name: 'Treasure Hunter', desc: 'Most cash chests looted' },
};
const r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000, r4 = v => Math.round(v * 10000) / 10000;
const OUT = {};
const IDLE = { mx: 0, mz: 0, b: 0 };

/** Ray vs a standing body at feet position (px,py,pz). Returns {t, head} or null. */
export function rayBody(ox, oy, oz, dx, dy, dz, px, py, pz) {
  let th = Infinity, tb = Infinity;
  { const cx = ox - px, cy = oy - (py + 1.62), cz = oz - pz, b = cx * dx + cy * dy + cz * dz, c = cx * cx + cy * cy + cz * cz - 0.0576, disc = b * b - c; if (disc >= 0) { const t = -b - Math.sqrt(disc); if (t >= 0) th = t; } }
  const a = dx * dx + dz * dz;
  if (a > 1e-9) {
    const cx = ox - px, cz = oz - pz, b = cx * dx + cz * dz, c = cx * cx + cz * cz - 0.1444, disc = b * b - a * c;
    if (disc >= 0) {
      const sq = Math.sqrt(disc), t1 = (-b - sq) / a, t2 = (-b + sq) / a, bot = py + 0.02, top = py + 1.46;
      if (t2 >= 0) {
        const ta = Math.max(0, t1), y1 = oy + dy * ta, y2 = oy + dy * t2;
        if (y1 >= bot && y1 <= top) tb = ta;
        else if (y1 > top && y2 <= top) tb = (top - oy) / dy;
        else if (y1 < bot && y2 >= bot) tb = (bot - oy) / dy;
      }
    }
  }
  if (th === Infinity && tb === Infinity) return null;
  return th <= tb + 0.05 ? { t: th, head: true } : { t: tb, head: false };
}

export class Match {
  /** cfg: {seed, mode, settings:{gm,teams,map,diff}, players:[{id,name,slot,isBot,look,team}]}  hooks: {onStart,onSnapshot,onPhase,onEnd} */
  constructor(cfg, hooks) {
    this.cfg = cfg; this.hooks = hooks || {};
    this.rng = new RNG(cfg.seed);
    const st = cfg.settings || {};
    this.gm = st.gm === 'gunrun' ? 'gunrun' : 'dm';
    this.teams = TEAMS[st.teams] ? st.teams : 'ffa';
    this.nTeams = TEAMS[this.teams].n;
    this.mapId = MAP_IDS.includes(st.map) ? st.map : this.rng.pick(MAP_IDS);
    this.world = getWorld(this.mapId);
    this.players = new Map();
    for (const c of cfg.players) {
      const s = newBody();
      this.players.set(c.id, {
        id: c.id, name: c.name, slot: c.slot, isBot: !!c.isBot, look: c.look, team: this.nTeams ? c.team % this.nTeams : -1, s,
        hp: 0, ar: 0, arType: null, helmet: false, money: this.gm === 'dm' ? ECON.start : 0, k: 0, d: 0, lvl: 0, prog: 0, alive: false, respT: 0, prot: 0, lastHurt: -99,
        queue: [], credit: 2, lastSeq: 0, lastInp: null, botInp: null, botSeq: 0, offline: false, loaded: !!c.isBot, ads: false, streak: 0,
        stats: { kills: 0, deaths: 0, headshots: 0, damage: 0, chests: 0, streak: 0 },
      });
    }
    this.target = this.gm === 'dm' ? killTarget(this.teams, this.players.size) : GUNRUN.length;
    this.limit = TIME_LIMIT[this.gm];
    this.clock = 0; this.time = 0; this.phase = 'loading'; this.phaseT = 0;
    this.events = []; this.proj = []; this.projId = 1; this.hist = [];
    this.pk = this.world.pickups.map(p => ({ ...p, on: !(this.gm === 'gunrun' && p.type === 'cash'), off: this.gm === 'gunrun' && p.type === 'cash', t: 0 }));
    this.winners = null; this.done = false;
  }

  startInfo() {
    return { seed: this.cfg.seed, map: this.mapId, gm: this.gm, teams: this.teams, nTeams: this.nTeams, target: this.target, limit: this.limit, phase: this.phase, time: this.time,
      players: [...this.players.values()].map(p => ({ id: p.id, name: p.name, slot: p.slot, isBot: p.isBot, look: p.look, team: p.team })) };
  }
  start() { this.hooks.onStart?.(this.startInfo()); }
  markLoaded(pid) { const p = this.players.get(pid); if (p) p.loaded = true; }
  setOffline(pid, v) { const p = this.players.get(pid); if (p) { p.offline = v; p.queue.length = 0; if (v) p.loaded = true; } }
  ev(...a) { this.events.push(a); }
  setBotInput(pid, inp) { const p = this.players.get(pid); if (p) p.botInp = inp; }
  enemies(a, b) { return a !== b && (a.team < 0 || a.team !== b.team); }
  teamScores() { const s = new Array(this.nTeams).fill(0); for (const p of this.players.values()) if (p.team >= 0) s[p.team] += p.k; return s; }

  pushInput(pid, m) {
    const p = this.players.get(pid); if (!p || p.isBot || p.offline) return;
    if (!(m.s > p.lastSeq) || p.queue.length >= 8) return;
    if (p.queue.length && !(m.s > p.queue[p.queue.length - 1].s)) return;
    const f = v => (Number.isFinite(+v) ? +v : 0);
    p.queue.push({ s: m.s | 0, mx: Math.max(-1, Math.min(1, f(m.mx))), mz: Math.max(-1, Math.min(1, f(m.mz))), yaw: f(m.yaw), pitch: f(m.pitch), b: m.b | 0, w: m.w | 0, tm: f(m.tm) });
  }

  /** Shop. Returns an error string or null. */
  buy(pid, item) {
    const p = this.players.get(pid); if (!p) return 'No player.';
    if (this.gm !== 'dm') return 'No shop in Gun Run.';
    if (this.phase !== 'play' && this.phase !== 'countdown') return 'Shop is closed.';
    item = String(item);
    if (item[0] === 'w') {
      const i = +item.slice(1), W = WEAPONS[i]; if (!W || !W.price) return 'Unknown item.';
      if ((p.s.own >> i) & 1) return 'You already own it.';
      if (p.money < W.price) return 'Not enough cash.';
      p.money -= W.price; p.s.own |= 1 << i; p.s.am[i] = W.mag;
    } else {
      const A = ARMOR[item]; if (!A) return 'Unknown item.';
      if (!p.alive) return 'Buy armor once you respawn.';
      if (item === 'helmet') { if (p.helmet) return 'You already wear one.'; if (p.money < A.price) return 'Not enough cash.'; p.money -= A.price; p.helmet = true; }
      else {
        if (p.ar >= A.armor) return 'Your armor is already that strong.';
        if (p.money < A.price) return 'Not enough cash.';
        p.money -= A.price; p.ar = A.armor; p.arType = item;
      }
    }
    this.ev('buy', pid, item);
    return null;
  }

  // ------------------------------------------------------------------ loop
  setPhase(ph, data) { this.phase = ph; this.phaseT = 0; this.hooks.onPhase?.(ph, data || {}); }
  tick() {
    if (this.done) return;
    this.clock += DT; this.phaseT += DT; this.pathBudget = 1; // bots share one path search per tick so a busy moment never stalls a frame
    if (this.phase === 'loading') {
      let ready = true; for (const p of this.players.values()) if (!p.loaded && !p.offline) ready = false;
      if (ready || this.phaseT > 8) { for (const p of this.players.values()) this._spawn(p, true); this.setPhase('countdown', { t: 3.5 }); }
      return;
    }
    if (this.phase === 'countdown') { if (this.phaseT >= 3.5) this.setPhase('play'); }
    else if (this.phase === 'play') this.time += DT;
    else if (this.phase === 'end') { if (this.phaseT >= 4.5) { this.done = true; this.hooks.onEnd?.(this.results()); return; } }
    const live = this.phase === 'play';
    for (const p of this.players.values()) {
      if (!p.alive && live) { p.respT -= DT; if (p.respT <= 0) this._spawn(p); }
      if (p.prot > 0) p.prot -= DT;
      if (p.isBot || p.offline) { const b = p.botInp || IDLE; this._apply(p, { s: ++p.botSeq, mx: b.mx, mz: b.mz, yaw: b.yaw ?? p.s.yaw, pitch: b.pitch ?? p.s.pitch, b: b.b, w: b.w ?? p.s.w, tm: this.clock }, true); continue; }
      p.credit = Math.min(4, p.credit + 1.05); // 5% tolerance for clock drift; anything faster is not simulated
      let n = 0;
      while (p.queue.length && p.credit >= 1 && n < 3) { p.credit--; n++; const inp = p.queue.shift(); p.lastSeq = inp.s; p.lastInp = inp; this._apply(p, inp, false); }
      if (!n && p.alive) { const l = p.lastInp; this._apply(p, { s: 0, mx: 0, mz: 0, yaw: l ? l.yaw : p.s.yaw, pitch: l ? l.pitch : p.s.pitch, b: l ? l.b & 8 : 0, w: p.s.w, tm: this.clock }, true); }
      if (p.alive && p.hp < 100 && this.clock - p.lastHurt > PHYS.regenDelay) p.hp = Math.min(100, p.hp + PHYS.regenRate * DT);
    }
    for (const p of this.players.values()) if ((p.isBot || p.offline) && p.alive && p.hp < 100 && this.clock - p.lastHurt > PHYS.regenDelay) p.hp = Math.min(100, p.hp + PHYS.regenRate * DT);
    const m = new Map(); for (const p of this.players.values()) m.set(p.id, [p.s.x, p.s.y, p.s.z]);
    this.hist.push({ t: this.clock, m }); if (this.hist.length > 24) this.hist.shift();
    if (live) { this._projectiles(); this._pickups(); if (this.time >= this.limit) this._finish(); }
    this.hooks.onSnapshot?.(this);
    this.events = [];
  }

  _apply(p, inp, synthetic) {
    if (!p.alive) return;
    const s = p.s; s.freeze = this.phase !== 'play'; p.ads = (inp.b & 8) !== 0;
    stepPlayer(s, inp, DT, this.world, OUT);
    if (OUT.fire) this._fire(p, inp, OUT.spread);
    if (OUT.reload) this.ev('rl', p.id);
  }

  _spawn(p, first) {
    const W = this.world, s = p.s; let best = null, bs = -1;
    for (const sp of W.spawns) {
      let near = 1e9;
      for (const q of this.players.values()) { if (q === p || !q.alive) continue; const d = Math.hypot(q.s.x - sp.x, q.s.z - sp.z); near = Math.min(near, this.enemies(p, q) ? d : d + 14); }
      if (first && p.team >= 0) { // teams start in their own corner of the map
        const a = (p.team / this.nTeams) * Math.PI * 2 + 0.6; near = 60 - Math.hypot(sp.x - Math.sin(a) * W.hx * 0.85, sp.z - Math.cos(a) * W.hz * 0.85);
        for (const q of this.players.values()) if (q !== p && q.alive && Math.hypot(q.s.x - sp.x, q.s.z - sp.z) < 1.5) near -= 100;
      }
      const sc = Math.min(near, 40) + this.rng.next() * 4;
      if (sc > bs) { bs = sc; best = sp; }
    }
    s.x = best.x; s.y = best.y; s.z = best.z; s.vx = s.vy = s.vz = 0; s.g = 1; s.yaw = best.yaw; s.pitch = 0; s.alive = true; s.cd = 0; s.rl = 0; s.sw = 0; s.bl = 0;
    if (this.gm === 'gunrun') { const w = GUNRUN[Math.min(p.lvl, GUNRUN.length - 1)]; s.own = 1 << w; s.w = w; }
    for (let i = 0; i < NW; i++) s.am[i] = WEAPONS[i].mag;
    p.alive = true; p.hp = 100; p.prot = PHYS.protect; p.respT = 0; p.lastHurt = -99;
    if (p.isBot || p.offline) p.botInp = null;
    this.ev('spawn', p.id, r3(best.yaw));
  }

  _rewind(q, tm) {
    const h = this.hist;
    for (let i = h.length - 1; i > 0; i--) {
      if (h[i - 1].t <= tm) {
        const a = h[i - 1].m.get(q.id), b = h[i].m.get(q.id); if (!a || !b) break;
        const k = Math.max(0, Math.min(1, (tm - h[i - 1].t) / (h[i].t - h[i - 1].t)));
        if (Math.hypot(b[0] - a[0], b[2] - a[2]) > 3) break; // respawned in between
        return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
      }
    }
    return [q.s.x, q.s.y, q.s.z];
  }

  _fire(p, inp, spread) {
    const s = p.s, wi = s.w, W = WEAPONS[wi];
    p.prot = 0;
    const ex = s.x, ey = s.y + PHYS.eye, ez = s.z;
    const dirs = shotDirs(s.yaw, s.pitch, spread, inp.s, W.pellets);
    if (W.kind === 'rocket') {
      const d = dirs[0], id = this.projId++;
      this.proj.push({ id, o: p.id, w: wi, x: ex + d[0] * 0.5, y: ey + d[1] * 0.5 - 0.1, z: ez + d[2] * 0.5, dx: d[0], dy: d[1], dz: d[2], age: 0 });
      this.ev('rk', id, p.id, r2(ex + d[0] * 0.5), r2(ey + d[1] * 0.5 - 0.1), r2(ez + d[2] * 0.5), r3(d[0]), r3(d[1]), r3(d[2]));
      return;
    }
    const tm = Math.max(this.clock - 0.35, Math.min(this.clock, inp.tm || this.clock));
    const ends = [], o = {};
    for (const d of dirs) {
      const tw = this.world.raycast(ex, ey, ez, d[0], d[1], d[2], 200, o);
      let hits = [];
      for (const q of this.players.values()) {
        if (!q.alive || !this.enemies(p, q) || q.prot > 0) continue;
        const pos = this._rewind(q, tm), h = rayBody(ex, ey, ez, d[0], d[1], d[2], pos[0], pos[1], pos[2]);
        if (h && h.t < tw && h.t < 200) hits.push({ q, t: h.t, head: h.head });
      }
      hits.sort((a, b) => a.t - b.t);
      if (W.kind !== 'rail') hits = hits.slice(0, 1);
      for (const h of hits) {
        const f = W.fall, fo = h.t <= f[0] ? 1 : h.t >= f[1] ? f[2] : 1 - (1 - f[2]) * (h.t - f[0]) / (f[1] - f[0]);
        let head = h.head, mul = 1;
        if (head) { if (h.q.helmet) { h.q.helmet = false; this.ev('helm', h.q.id); } else mul = W.head; }
        this._damage(h.q, W.dmg * fo * mul, p, wi, head && mul > 1, ex + d[0] * h.t, ey + d[1] * h.t, ez + d[2] * h.t);
      }
      const t = W.kind === 'rail' ? Math.min(tw, 200) : hits.length ? hits[0].t : Math.min(tw, 200);
      ends.push(r2(ex + d[0] * t), r2(ey + d[1] * t), r2(ez + d[2] * t), W.kind !== 'rail' && hits.length ? 2 : tw < 200 ? 1 : 0);
    }
    this.ev('sh', p.id, wi, ends);
  }

  _damage(q, dmg, a, wi, head, x, y, z) {
    if (!q.alive || this.phase !== 'play') return;
    let armored = 0;
    if (q.ar > 0 && q.arType) { const ab = Math.min(q.ar, dmg * ARMOR[q.arType].absorb); q.ar -= ab; dmg -= ab; armored = 1; if (q.ar < 0.5) { q.ar = 0; q.arType = null; } }
    dmg = Math.max(1, Math.round(dmg));
    q.hp -= dmg; q.lastHurt = this.clock;
    if (a && a !== q) a.stats.damage += dmg + Math.min(0, q.hp);
    this.ev('hit', q.id, a ? a.id : q.id, dmg, head ? 1 : 0, armored, r2(x), r2(y), r2(z));
    if (q.hp <= 0) this._kill(q, a, wi, head);
  }

  _kill(q, a, wi, head) {
    q.alive = false; q.s.alive = false; q.hp = 0; q.d++; q.stats.deaths++; q.respT = PHYS.respawn; q.ar = 0; q.arType = null; q.helmet = false; q.streak = 0; q.queue.length = 0;
    let streak = 0;
    if (a && a !== q) {
      a.k++; a.stats.kills++; if (head) a.stats.headshots++; a.streak++; a.stats.streak = Math.max(a.stats.streak, a.streak); streak = a.streak;
      if (this.gm === 'dm') { a.money += ECON.kill + (head ? ECON.headshot : 0); q.money += ECON.death; }
      else if (++a.prog >= (a.lvl >= GUNRUN.length - 1 ? 1 : GUNRUN_KILLS)) { a.lvl++; a.prog = 0; if (a.lvl < GUNRUN.length) this._giveGun(a); }
    } else if (this.gm === 'gunrun') { if (q.prog > 0) q.prog = 0; else if (q.lvl > 0) q.lvl--; }
    this.ev('kill', q.id, a ? a.id : q.id, wi, head ? 1 : 0, streak);
    if (this.gm === 'gunrun') { if (a && a.lvl >= GUNRUN.length) this._finish(a); }
    else if (a && a !== q) { if (this.nTeams ? this.teamScores()[a.team] >= this.target : a.k >= this.target) this._finish(a); }
  }
  _giveGun(p) { const w = GUNRUN[p.lvl], s = p.s; s.own = 1 << w; s.w = w; s.am[w] = WEAPONS[w].mag; s.rl = 0; s.sw = 0.35; s.bl = 0; if (s.cd < 0.15) s.cd = 0.15; this.ev('lvl', p.id, p.lvl); }

  _projectiles() {
    for (let i = this.proj.length - 1; i >= 0; i--) {
      const pr = this.proj[i], W = WEAPONS[pr.w], step = W.speed * DT;
      let t = this.world.raycast(pr.x, pr.y, pr.z, pr.dx, pr.dy, pr.dz, step), boom = t <= step;
      if (!boom) t = step;
      const owner = this.players.get(pr.o);
      for (const q of this.players.values()) {
        if (!q.alive || q.id === pr.o || (owner && !this.enemies(owner, q))) continue;
        const cx = q.s.x - pr.x, cy = q.s.y + 0.95 - pr.y, cz = q.s.z - pr.z, along = Math.max(0, Math.min(t, cx * pr.dx + cy * pr.dy + cz * pr.dz));
        if (Math.hypot(cx - pr.dx * along, (cy - pr.dy * along) * 0.6, cz - pr.dz * along) < 0.6) { t = along; boom = true; }
      }
      pr.x += pr.dx * t; pr.y += pr.dy * t; pr.z += pr.dz * t; pr.age += DT;
      if (boom || pr.age > 4) { this.proj.splice(i, 1); this._explode(pr.x - pr.dx * 0.08, pr.y - pr.dy * 0.08, pr.z - pr.dz * 0.08, owner, pr); }
    }
  }
  _explode(x, y, z, owner, pr) {
    const W = WEAPONS[pr.w];
    this.ev('ex', pr.id, r2(x), r2(y), r2(z));
    for (const q of [...this.players.values()]) {
      if (!q.alive || (owner && q !== owner && !this.enemies(owner, q))) continue;
      if (q.prot > 0 && q !== owner) continue;
      const cy = q.s.y + 0.9, d = Math.hypot(q.s.x - x, cy - y, q.s.z - z);
      if (d >= W.radius) continue;
      if (d > 1.3 && !this.world.los(x, y + 0.05, z, q.s.x, cy, q.s.z) && !this.world.los(x, y + 0.05, z, q.s.x, q.s.y + 1.6, q.s.z)) continue;
      const f = 1 - Math.pow(d / W.radius, 1.4), il = 1 / Math.max(0.3, d);
      q.s.vx += (q.s.x - x) * il * 9 * f; q.s.vz += (q.s.z - z) * il * 9 * f; q.s.vy = Math.max(q.s.vy, 5.5 * f); q.s.g = 0;
      this._damage(q, W.dmg * f * (q === owner ? 0.5 : 1), owner || q, pr.w, false, q.s.x, cy, q.s.z);
    }
  }

  _pickups() {
    for (let i = 0; i < this.pk.length; i++) {
      const k = this.pk[i]; if (k.off) continue;
      if (!k.on) { k.t -= DT; if (k.t <= 0) k.on = true; continue; }
      for (const p of this.players.values()) {
        if (!p.alive || Math.hypot(p.s.x - k.x, p.s.z - k.z) > 1.15 || Math.abs(p.s.y - k.y) > 1.3) continue;
        if (k.type === 'health') { if (p.hp >= 100) continue; p.hp = Math.min(100, p.hp + ECON.health); k.t = 20; }
        else { p.money += ECON.chest; p.stats.chests++; k.t = 30; }
        k.on = false; this.ev('pick', i, p.id, k.type === 'health' ? 1 : 0); break;
      }
    }
  }

  _finish(by) {
    if (this.phase !== 'play') return;
    const ps = [...this.players.values()];
    let winners, team = -1;
    if (this.nTeams) {
      const sc = this.gm === 'gunrun' ? new Array(this.nTeams).fill(0).map((_, t) => Math.max(...ps.filter(p => p.team === t).map(p => p.lvl), 0)) : this.teamScores();
      team = by ? by.team : sc.indexOf(Math.max(...sc));
      winners = ps.filter(p => p.team === team);
    } else {
      const top = by || ps.slice().sort((a, b) => (this.gm === 'gunrun' ? b.lvl - a.lvl : 0) || b.k - a.k || a.d - b.d)[0];
      winners = [top];
    }
    this.winners = winners.map(p => p.id); this.winTeam = team;
    for (const p of ps) { p.s.freeze = true; p.queue.length = 0; }
    this.setPhase('end', { winners: this.winners, team });
  }

  results() {
    const ps = [...this.players.values()], win = new Set(this.winners || []);
    ps.sort((a, b) => (win.has(b.id) - win.has(a.id)) || (this.gm === 'gunrun' ? b.lvl - a.lvl : 0) || b.k - a.k || a.d - b.d);
    const best = (f) => { const m = Math.max(...ps.map(f)); return m > 0 ? ps.find(p => f(p) === m).id : null; };
    const aw = { mvp: best(p => p.stats.kills), sharp: best(p => p.stats.headshots), tank: best(p => p.stats.damage), rich: best(p => p.stats.chests) };
    return {
      gm: this.gm, teams: this.teams, nTeams: this.nTeams, map: this.mapId, target: this.target, time: Math.round(this.time), winners: [...win], winTeam: this.winTeam ?? -1,
      champion: ps[0].id, teamScores: this.nTeams ? this.teamScores() : [],
      players: ps.map((p, i) => ({ id: p.id, name: p.name, isBot: p.isBot, look: p.look, team: p.team, place: i + 1, k: p.k, d: p.d, lvl: p.lvl, stats: { ...p.stats, damage: Math.round(p.stats.damage) }, awards: Object.keys(aw).filter(k => aw[k] === p.id) })),
    };
  }

  // ------------------------------------------------------------------ network views
  snapshot() {
    const p = [];
    for (const q of this.players.values()) {
      const s = q.s;
      p.push([q.id, r2(s.x), r2(s.y), r2(s.z), r3(s.yaw), r2(s.pitch), Math.ceil(q.hp), s.w,
        (q.alive ? 1 : 0) | (q.ar > 0 ? 2 : 0) | (q.ads ? 4 : 0) | (q.isBot ? 8 : 0) | (q.offline ? 16 : 0) | (q.prot > 0 ? 32 : 0) | (q.helmet ? 64 : 0) | (s.rl > 0 ? 128 : 0), q.k, q.d, q.lvl]);
    }
    let pk = ''; for (const k of this.pk) pk += k.off ? '2' : k.on ? '1' : '0';
    return { tm: r3(this.clock), tl: Math.max(0, Math.ceil(this.limit - this.time)), p, pk, ev: this.events };
  }
  meState(pid) {
    const q = this.players.get(pid); if (!q) return null; const s = q.s;
    return { a: q.lastSeq, s: [r4(s.x), r4(s.y), r4(s.z), r4(s.vx), r4(s.vy), r4(s.vz), s.g, s.w, r4(s.cd), r4(s.rl), r4(s.sw), r4(s.bl), s.own, ...s.am], mo: q.money, ar: Math.ceil(q.ar), at: q.arType ? q.arType[0] : '', rs: q.alive ? 0 : r2(Math.max(0, q.respT)), gp: q.prog, he: q.helmet ? 1 : 0 };
  }
}
