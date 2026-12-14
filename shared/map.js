// Maps: solid geometry (boxes + ramps), collision, ray casts and a walk/jump navigation graph for bots.
// The same code runs on the server (authority) and the client (prediction + rendering reads the same solids).
import { PHYS } from './data.js';
const STEP = PHYS.step, R = PHYS.radius, H = PHYS.height;

function builder() {
  const S = [], decor = [], spawns = [], pickups = [];
  const box = (x, y, z, w, h, d, m, k, o) => { const s = { x0: x - w / 2, x1: x + w / 2, y0: y, y1: y + h, z0: z - d / 2, z1: z + d / 2, m, k: k || 'wall', rd: 0, yl: 0, ...o }; S.push(s); return s; };
  // ramp: footprint centred (x,z), base y, rises h towards dir (1:+x 2:-x 3:+z 4:-z)
  const ramp = (x, y, z, w, h, d, dir, m, o) => box(x, y, z, w, h, d, m, 'ramp', { rd: dir, yl: y, ...o });
  const flip = d => (d === 1 ? 2 : d === 2 ? 1 : d === 3 ? 4 : d === 4 ? 3 : 0);
  const box2 = (x, y, z, w, h, d, m, k, o) => { box(x, y, z, w, h, d, m, k, o); box(-x, y, -z, w, h, d, m, k, o); };
  const ramp2 = (x, y, z, w, h, d, dir, m, o) => { ramp(x, y, z, w, h, d, dir, m, o); ramp(-x, y, -z, w, h, d, flip(dir), m, o); };
  const dec2 = (t, x, y, z, o) => { decor.push({ t, x, y, z, ...o }); decor.push({ t, x: -x, y, z: -z, ...o, r: (o?.r || 0) + Math.PI }); };
  const spawn2 = (x, z) => { spawns.push({ x, y: 0, z }); spawns.push({ x: -x, y: 0, z: -z }); };
  const pick2 = (type, x, y, z) => { pickups.push({ type, x, y, z }); pickups.push({ type, x: -x, y, z: -z }); };
  return { S, decor, spawns, pickups, box, ramp, box2, ramp2, dec2, spawn2, pick2 };
}

const DEFS = {
  ruins() {
    const b = builder(), { box, box2, ramp2, dec2, spawn2, pick2 } = b;
    const HX = 24, HZ = 24;
    box(0, -2, 0, 120, 2, 120, 'sand', 'ground');
    box(0, 0, -HZ - 0.6, 2 * HX + 2.4, 7, 1.2, 'sandbrick', 'wall'); box(0, 0, HZ + 0.6, 2 * HX + 2.4, 7, 1.2, 'sandbrick', 'wall');
    box(-HX - 0.6, 0, 0, 1.2, 7, 2 * HZ, 'sandbrick', 'wall'); box(HX + 0.6, 0, 0, 1.2, 7, 2 * HZ, 'sandbrick', 'wall');
    // altar
    box(0, 0, 0, 9, 1.6, 9, 'sandstone', 'platform');
    ramp2(6.75, 0, 0, 4.5, 1.6, 3, 2, 'sandstone');
    box(0, 1.6, 0, 2.6, 0.5, 1.4, 'sandstone', 'platform', { trim: 1 });
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) box(sx * 3.7, 1.6, sz * 3.7, 0.9, 4.2, 0.9, 'sandstone', 'pillar');
    box2(2.6, 0, -5.2, 1.4, 1.1, 1.4, 'sandstone', 'block'); box2(-2.9, 0, -5.4, 1.3, 1.3, 1.3, 'wood', 'crate');
    // towers (NE + SW)
    box2(15, 0, -15, 7, 2.6, 7, 'sandbrick', 'platform');
    ramp2(15, 0, -8.5, 3, 2.6, 6, 4, 'sandstone');
    box2(18.25, 2.6, -15, 0.5, 0.9, 7, 'sandstone', 'block'); box2(15, 2.6, -18.25, 7, 0.9, 0.5, 'sandstone', 'block');
    box2(11.75, 2.6, -16.25, 0.5, 0.9, 4.5, 'sandstone', 'block'); box2(17.5, 2.6, -11.75, 2, 0.9, 0.5, 'sandstone', 'block');
    // ruined halls (NW + SE)
    box2(-15, 0, -20, 10.8, 3.4, 0.8, 'sandbrick', 'wall'); box2(-20, 0, -15, 0.8, 3.4, 9.2, 'sandbrick', 'wall');
    box2(-10, 0, -18.2, 0.8, 3.4, 2.8, 'sandbrick', 'wall'); box2(-10, 0, -11.6, 0.8, 2.2, 3.2, 'sandbrick', 'wall');
    box2(-17.6, 0, -10, 4.8, 3.4, 0.8, 'sandbrick', 'wall'); box2(-11.4, 0, -10, 2.8, 1.4, 0.8, 'sandbrick', 'wall');
    box2(-17.6, 0, -17.6, 1.4, 1.4, 1.4, 'wood', 'crate'); box2(-12.2, 0, -17.9, 1.2, 0.9, 1.2, 'wood', 'crate');
    // lanes and cover
    box2(0, 0, -15.5, 7, 2.6, 0.9, 'sandbrick', 'wall'); box2(4.1, 0, -15.5, 1.2, 3.6, 1.2, 'sandstone', 'pillar'); box2(-4.1, 0, -15.5, 1.2, 1.5, 1.2, 'sandstone', 'pillar');
    box2(8.5, 0, -9.5, 1.1, 2.4, 1.1, 'sandstone', 'pillar'); box2(-7, 0, -10.5, 4.2, 0.95, 1.0, 'sandstone', 'block');
    box2(7.6, 0, 7.4, 2.6, 1.15, 0.8, 'sandstone', 'block'); box2(7.6, 0, -7.2, 0.8, 1.15, 2.6, 'sandstone', 'block');
    box2(19.2, 0, 2.5, 1.5, 3.6, 1.5, 'sandstone', 'pillar'); box2(20.3, 0, 8, 1.3, 1.3, 1.3, 'wood', 'crate'); box2(21.7, 0, 8.3, 1.3, 0.9, 1.3, 'wood', 'crate');
    box2(13.5, 0, 3.5, 0.9, 1.6, 4.5, 'sandbrick', 'wall'); box2(3.5, 0, 20.5, 3.4, 1.2, 0.9, 'sandstone', 'block');
    box2(-3.5, 0, 11, 1.2, 2.8, 1.2, 'sandstone', 'pillar'); box2(11.5, 0, -22, 1.3, 1.3, 1.3, 'wood', 'crate');
    spawn2(21, -21.5); spawn2(-22.3, -22.3); spawn2(0, -21.5); spawn2(22, -3); spawn2(-21.5, -6); spawn2(8, 21.5);
    b.pickups.push({ type: 'cash', x: 0, y: 2.1, z: 0 }); pick2('cash', 15, 2.6, -15); pick2('cash', -22, 0, 14);
    pick2('health', -15, 0, -15); pick2('health', 10.5, 0, 0);
    for (const [x, z, r, s] of [[21.5, -12, 0.3, 1.1], [-9, -22.3, 1.2, 0.9], [22.4, 15, 2.2, 1.2], [4, 22.6, 4, 1], [-22.6, 9.5, 5.1, 0.95]]) dec2('palm', x, 0, z, { r, s });
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) b.decor.push({ t: 'torch', x: sx * 3.7, y: 5.8, z: sz * 3.7 });
    dec2('torch', -10, 2.2, -11.6, {}); dec2('torch', 4.1, 3.6, -15.5, {}); dec2('torch', 19.2, 3.6, 2.5, {});
    b.decor.push({ t: 'pyramid', x: -70, y: 0, z: -95, s: 46 }, { t: 'pyramid', x: 40, y: 0, z: -120, s: 62 }, { t: 'pyramid', x: 118, y: 0, z: 30, s: 40 }, { t: 'pyramid', x: -110, y: 0, z: 60, s: 52 });
    return { ...b, hx: HX, hz: HZ, sky: 'sunset' };
  },
  depot() {
    const b = builder(), { box, box2, ramp2, dec2, spawn2, pick2 } = b;
    const HX = 26, HZ = 20;
    const cont = (x, y, z, along, c) => box2(x, y, z, along === 'x' ? 6.1 : 2.5, 2.6, along === 'x' ? 2.5 : 6.1, 'metal', 'container', { c, along });
    box(0, -2, 0, 130, 2, 130, 'asphalt', 'ground');
    box(0, 0, -HZ - 0.5, 2 * HX + 2, 5, 1, 'concrete', 'wall'); box(0, 0, HZ + 0.5, 2 * HX + 2, 5, 1, 'concrete', 'wall');
    box(-HX - 0.5, 0, 0, 1, 5, 2 * HZ, 'concrete', 'wall'); box(HX + 0.5, 0, 0, 1, 5, 2 * HZ, 'concrete', 'wall');
    // centre: two containers bridged by a catwalk, ramps and a crate stair
    cont(0, 0, -8, 'x', 0xc8452e);
    box(0, 2.3, 0, 2.6, 0.3, 13.5, 'dark', 'slab');
    ramp2(6.05, 0, -8, 6, 2.6, 2.5, 2, 'dark');
    box2(-3.75, 0, -8, 1.3, 1.9, 1.3, 'wood', 'crate'); box2(-5.1, 0, -8, 1.3, 1.0, 1.3, 'wood', 'crate');
    box2(1.7, 2.6, -8.7, 0.4, 0.9, 1.1, 'dark', 'block'); // cover on the roof
    // lanes
    cont(-14, 0, -13.5, 'x', 0x2f6fb0); cont(14, 0, -13.5, 'x', 0x3f8f5a); cont(14, 2.6, -13.5, 'x', 0xd9a23a);
    cont(11, 0, -3.2, 'z', 0xe0e0e0); cont(-19, 0, -10.5, 'x', 0xd9a23a); cont(-7.5, 0, -14.5, 'z', 0x7a4bb0);
    cont(18, 0, 3.5, 'x', 0x2f6fb0);
    box2(5, 0, 3.6, 2.6, 0.95, 0.7, 'concrete', 'barrier'); box2(-4.5, 0, 13.2, 0.7, 0.95, 2.6, 'concrete', 'barrier'); box2(15.5, 0, -7.5, 2.6, 0.95, 0.7, 'concrete', 'barrier');
    box2(6.3, 0, -2.2, 1.3, 1.3, 1.3, 'wood', 'crate'); box2(7.6, 0, -2.4, 1.3, 0.85, 1.3, 'wood', 'crate'); box2(-13.5, 0, 7.5, 1.4, 1.4, 1.4, 'wood', 'crate');
    box2(-15.2, 0, -9.9, 0.85, 1.15, 0.85, 'metal', 'barrel', { c: 0xb03a2e }); box2(-15.0, 0, -8.8, 0.85, 1.15, 0.85, 'metal', 'barrel', { c: 0x2f6fb0 }); box2(2.2, 0, 16.5, 0.85, 1.15, 0.85, 'metal', 'barrel', { c: 0x3f8f5a });
    // loading docks (east + west)
    box2(23.6, 0, 0, 4.8, 1.2, 10, 'concrete', 'platform');
    ramp2(23.6, 0, -6.75, 4.8, 1.2, 3.5, 3, 'concrete'); ramp2(23.6, 0, 6.75, 4.8, 1.2, 3.5, 4, 'concrete');
    box2(24.4, 1.2, -2.4, 1.3, 1.3, 1.3, 'wood', 'crate'); box2(22, 1.2, 3.6, 0.6, 0.9, 2.4, 'concrete', 'barrier');
    spawn2(23, -17); spawn2(-23, -17); spawn2(0, -17.5); spawn2(17, 0.2); spawn2(-9, 17.5); spawn2(23.2, 14.5);
    b.pickups.push({ type: 'cash', x: 0, y: 2.6, z: 0 }); pick2('cash', 23.6, 1.2, 1); pick2('cash', -22.5, 0, -15.5);
    pick2('health', 12.5, 0, -8.6); pick2('health', -3, 0, 4.5);
    for (const [x, z] of [[-13, -19.3], [13, -19.3], [25.3, -11]]) dec2('pole', x, 0, z, {});
    b.decor.push({ t: 'crane', x: -60, y: 0, z: -58, r: 0.5 }, { t: 'crane', x: 70, y: 0, z: -40, r: -0.9 }, { t: 'crane', x: 10, y: 0, z: 75, r: 2.6 }, { t: 'stacks', x: 0, y: 0, z: 0 });
    return { ...b, hx: HX, hz: HZ, sky: 'day' };
  },
};

export class World {
  constructor(id) {
    const d = (DEFS[id] || DEFS.ruins)();
    this.id = DEFS[id] ? id : 'ruins';
    this.solids = d.S; this.decor = d.decor; this.spawns = d.spawns; this.pickups = d.pickups; this.hx = d.hx; this.hz = d.hz; this.sky = d.sky;
    for (const sp of this.spawns) { sp.y = Math.max(0, this.ground(sp.x, sp.z, 0.2)); sp.yaw = Math.atan2(sp.x, sp.z); } // yaw faces the centre
    this.nav = null;
  }
  surf(s, x, z) {
    if (!s.rd) return s.y1;
    let t = s.rd === 1 ? (x - s.x0) / (s.x1 - s.x0) : s.rd === 2 ? (s.x1 - x) / (s.x1 - s.x0) : s.rd === 3 ? (z - s.z0) / (s.z1 - s.z0) : (s.z1 - z) / (s.z1 - s.z0);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return s.yl + (s.y1 - s.yl) * t;
  }
  /** Highest walkable surface no more than one step above y. */
  ground(x, z, y, wide = true) {
    let best = -1e9; const lim = y + STEP, o = wide ? R * 0.5 : 0, S = this.solids;
    for (let i = 0; i < S.length; i++) {
      const s = S[i];
      if (x < s.x0 - o || x > s.x1 + o || z < s.z0 - o || z > s.z1 + o || s.y0 > lim) continue;
      for (let k = 0; k < (wide ? 5 : 1); k++) {
        const px = x + (k === 1 ? o : k === 2 ? -o : 0), pz = z + (k === 3 ? o : k === 4 ? -o : 0);
        if (px < s.x0 || px > s.x1 || pz < s.z0 || pz > s.z1) continue;
        const h = this.surf(s, px, pz);
        if (h <= lim && h > best) best = h;
      }
    }
    return best;
  }
  /** Push a standing body (circle) out of everything it cannot step onto. Mutates p.x / p.z. */
  collide(p, feet, r = R) {
    let hit = false; const S = this.solids, head = feet + H;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < S.length; i++) {
        const s = S[i];
        if (s.y0 >= head || p.x < s.x0 - r || p.x > s.x1 + r || p.z < s.z0 - r || p.z > s.z1 + r) continue;
        const cx = p.x < s.x0 ? s.x0 : p.x > s.x1 ? s.x1 : p.x, cz = p.z < s.z0 ? s.z0 : p.z > s.z1 ? s.z1 : p.z;
        if ((s.rd ? this.surf(s, cx, cz) : s.y1) <= feet + STEP) continue;
        const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        hit = true;
        if (d2 > 1e-9) { const d = Math.sqrt(d2), k = (r - d) / d; p.x += dx * k; p.z += dz * k; }
        else { // centre inside: leave by the nearest face
          const a = p.x - s.x0, b = s.x1 - p.x, c = p.z - s.z0, e = s.z1 - p.z, m = Math.min(a, b, c, e);
          if (m === a) p.x = s.x0 - r; else if (m === b) p.x = s.x1 + r; else if (m === c) p.z = s.z0 - r; else p.z = s.z1 + r;
        }
      }
      if (!hit) break;
    }
    return hit;
  }
  blocked(x, z, feet, r = R) {
    const S = this.solids, head = feet + H;
    for (let i = 0; i < S.length; i++) {
      const s = S[i];
      if (s.y0 >= head || x < s.x0 - r || x > s.x1 + r || z < s.z0 - r || z > s.z1 + r) continue;
      const cx = x < s.x0 ? s.x0 : x > s.x1 ? s.x1 : x, cz = z < s.z0 ? s.z0 : z > s.z1 ? s.z1 : z;
      if ((s.rd ? this.surf(s, cx, cz) : s.y1) <= feet + STEP) continue;
      const dx = x - cx, dz = z - cz;
      if (dx * dx + dz * dz < r * r) return true;
    }
    return false;
  }
  /** Lowest underside between heights a..b above the body, or null. */
  ceiling(x, z, a, b) {
    let best = null; const S = this.solids, r = R * 0.8;
    for (let i = 0; i < S.length; i++) {
      const s = S[i];
      if (s.y0 < a - 0.05 || s.y0 > b || x < s.x0 - r || x > s.x1 + r || z < s.z0 - r || z > s.z1 + r) continue;
      if (best === null || s.y0 < best) best = s.y0;
    }
    return best;
  }
  /** Nearest hit distance along a ray, or Infinity. out (optional) receives nx,ny,nz,m,k. */
  raycast(ox, oy, oz, dx, dy, dz, maxT, out) {
    let best = Infinity; const S = this.solids;
    for (let i = 0; i < S.length; i++) {
      const s = S[i];
      let t0 = 0, t1 = best < maxT ? best : maxT, ax = -1, sg = 0, a, b, n;
      // x
      if (Math.abs(dx) < 1e-9) { if (ox < s.x0 || ox > s.x1) continue; } else { a = (s.x0 - ox) / dx; b = (s.x1 - ox) / dx; n = -1; if (a > b) { const q = a; a = b; b = q; n = 1; } if (a > t0) { t0 = a; ax = 0; sg = n; } if (b < t1) t1 = b; if (t0 > t1) continue; }
      if (Math.abs(dy) < 1e-9) { if (oy < s.y0 || oy > s.y1) continue; } else { a = (s.y0 - oy) / dy; b = (s.y1 - oy) / dy; n = -1; if (a > b) { const q = a; a = b; b = q; n = 1; } if (a > t0) { t0 = a; ax = 1; sg = n; } if (b < t1) t1 = b; if (t0 > t1) continue; }
      if (Math.abs(dz) < 1e-9) { if (oz < s.z0 || oz > s.z1) continue; } else { a = (s.z0 - oz) / dz; b = (s.z1 - oz) / dz; n = -1; if (a > b) { const q = a; a = b; b = q; n = 1; } if (a > t0) { t0 = a; ax = 2; sg = n; } if (b < t1) t1 = b; if (t0 > t1) continue; }
      let t = t0, nx = ax === 0 ? sg : 0, ny = ax === 1 ? sg : 0, nz = ax === 2 ? sg : 0;
      if (s.rd) {
        const f0 = oy + dy * t0 - this.surf(s, ox + dx * t0, oz + dz * t0), f1 = oy + dy * t1 - this.surf(s, ox + dx * t1, oz + dz * t1);
        if (f0 > 1e-4) {
          if (f1 >= 0) continue;
          t = t0 + (t1 - t0) * f0 / (f0 - f1);
          const k = (s.y1 - s.yl) / (s.rd < 3 ? s.x1 - s.x0 : s.z1 - s.z0), il = 1 / Math.hypot(k, 1);
          nx = s.rd === 1 ? -k * il : s.rd === 2 ? k * il : 0; nz = s.rd === 3 ? -k * il : s.rd === 4 ? k * il : 0; ny = il;
        } else if (ax < 0) continue;
      } else if (ax < 0) continue; // started inside
      if (t < best) { best = t; if (out) { out.nx = nx; out.ny = ny; out.nz = nz; out.m = s.m; out.k = s.k; } }
    }
    return best;
  }
  los(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, d = Math.hypot(dx, dy, dz);
    if (d < 1e-4) return true;
    return this.raycast(ax, ay, az, dx / d, dy / d, dz / d, d - 0.05) === Infinity;
  }

  // ------------------------------------------------------------------ navigation graph
  buildNav() {
    if (this.nav) return this.nav;
    const C = 0.8, nodes = [], key = new Map(), cells = new Map(), queue = [];
    const stand = (x, z, y) => !this.blocked(x, z, y, R + 0.04) && this.ceiling(x, z, y + 0.3, y + H) === null;
    const add = (ix, iz, y) => {
      const k = ix + ',' + iz + ',' + Math.round(y * 2); let i = key.get(k);
      if (i === undefined) { i = nodes.length; nodes.push({ x: ix * C, y, z: iz * C, nb: [] }); key.set(k, i); queue.push(i); const ck = ix + ',' + iz; (cells.get(ck) || cells.set(ck, []).get(ck)).push(i); }
      return i;
    };
    for (const sp of this.spawns) { const ix = Math.round(sp.x / C), iz = Math.round(sp.z / C), y = this.ground(ix * C, iz * C, sp.y + 0.2, false); if (y > -1e8 && stand(ix * C, iz * C, y)) add(ix, iz, y); }
    const D = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    for (let q = 0; q < queue.length && nodes.length < 20000; q++) {
      const ai = queue[q], a = nodes[ai], ix = Math.round(a.x / C), iz = Math.round(a.z / C);
      for (let d = 0; d < 8; d++) {
        const bx = (ix + D[d][0]) * C, bz = (iz + D[d][1]) * C;
        if (Math.abs(bx) > this.hx || Math.abs(bz) > this.hz) continue;
        const dist = d < 4 ? C : C * 1.4142;
        const g = this.ground(bx, bz, a.y, false);
        if (g > -1e8 && a.y - g <= 4.5 && stand(bx, bz, g)) {
          const top = Math.max(a.y, g);
          let ok = !this.blocked((a.x + bx) / 2, (a.z + bz) / 2, top);
          if (ok && d >= 4) ok = !this.blocked(bx, a.z, top) && !this.blocked(a.x, bz, top);
          if (ok) a.nb.push({ i: add(ix + D[d][0], iz + D[d][1], g), c: dist + (a.y - g > 0.7 ? 0.6 : 0), j: 0 });
        }
        if (d < 4) { // jump / mantle up
          const g2 = this.ground(bx, bz, a.y + 1.0, false);
          if (g2 > a.y + STEP + 0.01 && g2 > g + 0.01 && stand(bx, bz, g2) && this.ceiling(a.x, a.z, a.y + H - 0.1, a.y + H + 1.3) === null)
            a.nb.push({ i: add(ix + D[d][0], iz + D[d][1], g2), c: dist + 2.2, j: 1 });
        }
      }
    }
    this.nav = { nodes, cells, C };
    return this.nav;
  }
  navNearest(x, y, z) {
    const { nodes, cells, C } = this.buildNav(), ix = Math.round(x / C), iz = Math.round(z / C);
    let best = -1, bd = 1e9;
    for (let r = 0; r <= 3 && best < 0; r++) for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
      const l = cells.get((ix + i) + ',' + (iz + j)); if (!l) continue;
      for (const n of l) { const a = nodes[n], d = Math.hypot(a.x - x, a.z - z) + Math.abs(a.y - y) * 2; if (d < bd) { bd = d; best = n; } }
    }
    return best;
  }
  /** A* over the nav graph. Returns node indices from → to (exclusive of from), or null. */
  path(from, to) {
    const { nodes } = this.buildNav(); if (from < 0 || to < 0) return null; if (from === to) return [];
    const n = nodes.length;
    const g = this._g || (this._g = new Float32Array(n)), came = this._came || (this._came = new Int32Array(n)), mark = this._mark || (this._mark = new Uint32Array(n));
    const gen = this._gen = (this._gen || 0) + 2; // mark: gen = open/seen, gen+1 = closed
    const heap = [], T = nodes[to];
    const hf = i => { const a = nodes[i]; return Math.hypot(a.x - T.x, a.z - T.z) + Math.abs(a.y - T.y); };
    const push = (i, f) => { heap.push([f, i]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; const t = heap[p]; heap[p] = heap[c]; heap[c] = t; c = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = c * 2 + 1, r = l + 1; let m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === c) break; const t = heap[m]; heap[m] = heap[c]; heap[c] = t; c = m; } } return top; };
    g[from] = 0; came[from] = -1; mark[from] = gen; push(from, hf(from));
    let guard = 0;
    while (heap.length && guard++ < 30000) {
      const cur = pop()[1];
      if (mark[cur] === gen + 1) continue; mark[cur] = gen + 1;
      if (cur === to) { const out = []; for (let c = to; c !== from && c >= 0; c = came[c]) out.push(c); return out.reverse(); }
      for (const e of nodes[cur].nb) {
        if (mark[e.i] === gen + 1) continue;
        const ng = g[cur] + e.c;
        if (mark[e.i] !== gen || ng < g[e.i]) { g[e.i] = ng; came[e.i] = cur; mark[e.i] = gen; push(e.i, ng + hf(e.i)); }
      }
    }
    return null;
  }
}
export const MAP_IDS = Object.keys(DEFS);
const CACHE = new Map();
/** Shared, read-only map instance (collision + nav graph are built once per process). */
export function getWorld(id) { if (!DEFS[id]) id = 'ruins'; if (!CACHE.has(id)) CACHE.set(id, new World(id)); return CACHE.get(id); }
