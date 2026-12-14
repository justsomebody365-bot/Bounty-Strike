// Deterministic player step shared by the server (authority) and the client (prediction): movement, weapon timers, firing.
import { PHYS, WEAPONS, NW } from './data.js';
import { mulberry32 } from './rng.js';
const H = PHYS.height;

export function newBody() {
  return { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, g: 1, yaw: 0, pitch: 0, w: 0, cd: 0, rl: 0, sw: 0, bl: 0, own: 1, am: WEAPONS.map(w => w.mag), alive: false, freeze: false };
}
export function copyBody(a, b) {
  b.x = a.x; b.y = a.y; b.z = a.z; b.vx = a.vx; b.vy = a.vy; b.vz = a.vz; b.g = a.g; b.yaw = a.yaw; b.pitch = a.pitch; b.w = a.w; b.cd = a.cd; b.rl = a.rl; b.sw = a.sw; b.bl = a.bl; b.own = a.own; b.alive = a.alive; b.freeze = a.freeze;
  for (let i = 0; i < NW; i++) b.am[i] = a.am[i];
  return b;
}
/** Current cone half-angle (radians) for the equipped weapon. */
export function spreadOf(s, ads) {
  const W = WEAPONS[s.w]; let sp = W.spread * (ads ? W.ads : 1);
  if (W.pellets === 1) { sp *= 1 + Math.min(1, Math.hypot(s.vx, s.vz) / PHYS.speed) * (ads ? 0.5 : 0.7); if (!s.g) sp *= 2; }
  return sp + s.bl;
}
/**
 * inp: {s:seq, mx, mz, yaw, pitch, b, w}   buttons: 1 fire, 2 jump, 4 reload, 8 aim
 * out: {fire, spread, jump, land, empty}
 */
export function stepPlayer(s, inp, dt, world, out) {
  out.fire = false; out.jump = false; out.land = 0; out.empty = false; out.reload = false;
  if (!s.alive) return out;
  s.yaw = inp.yaw; s.pitch = inp.pitch < -1.5 ? -1.5 : inp.pitch > 1.5 ? 1.5 : inp.pitch;
  const b = inp.b | 0, ads = (b & 8) !== 0;
  // ---- weapon
  const want = inp.w | 0;
  if (want !== s.w && want >= 0 && want < NW && ((s.own >> want) & 1)) { s.w = want; s.sw = 0.32; s.rl = 0; s.bl = 0; s.cd = s.cd < 0 ? 0 : Math.min(s.cd, 0.32); }
  const W = WEAPONS[s.w];
  s.cd -= dt; if (s.cd < -dt) s.cd = -dt;
  if (s.sw > 0) { s.sw -= dt; if (s.sw < 0) s.sw = 0; }
  if (s.rl > 0) { s.rl -= dt; if (s.rl <= 1e-6) { s.rl = 0; s.am[s.w] = W.mag; } }
  if (s.bl > 0) { s.bl -= (W.maxBloom * 2.2 + 0.01) * dt; if (s.bl < 0) s.bl = 0; }
  if ((b & 4) && s.rl === 0 && s.sw === 0 && s.am[s.w] < W.mag) { s.rl = W.reload; out.reload = true; }
  if ((b & 1) && !s.freeze && s.cd <= 1e-6 && s.sw === 0 && s.rl === 0) {
    if (s.am[s.w] > 0) {
      s.am[s.w]--; s.cd += 60 / W.rpm; out.fire = true; out.spread = spreadOf(s, ads);
      s.bl = Math.min(W.maxBloom, s.bl + W.bloom);
      if (s.am[s.w] === 0) { s.rl = W.reload; out.reload = true; }
    } else { s.rl = W.reload; out.reload = true; out.empty = true; }
  }
  // ---- movement
  let mx = s.freeze ? 0 : +inp.mx || 0, mz = s.freeze ? 0 : +inp.mz || 0;
  const ml = Math.hypot(mx, mz); if (ml > 1) { mx /= ml; mz /= ml; }
  const sp = PHYS.speed * (ads ? PHYS.adsMul : 1) * (W.id === 'lmg' || W.id === 'launcher' ? 0.9 : 1);
  const sn = Math.sin(s.yaw), cs = Math.cos(s.yaw);
  const wx = (cs * mx - sn * mz) * sp, wz = (-sn * mx - cs * mz) * sp;
  const k = Math.min(1, (s.g ? PHYS.accel : PHYS.airAccel) * dt);
  s.vx += (wx - s.vx) * k; s.vz += (wz - s.vz) * k;
  if (s.g && (b & 2) && !s.freeze) { s.vy = PHYS.jumpV; s.g = 0; out.jump = true; }
  s.vy += PHYS.gravity * dt; if (s.vy < -40) s.vy = -40;
  const px = s.x, pz = s.z;
  s.x += s.vx * dt; s.z += s.vz * dt;
  if (world.collide(s, s.y)) { // lose the velocity that went into the wall
    const ax = (s.x - px) / dt, az = (s.z - pz) / dt;
    if (Math.abs(ax) < Math.abs(s.vx)) s.vx = ax; if (Math.abs(az) < Math.abs(s.vz)) s.vz = az;
  }
  const prevY = s.y; let ny = s.y + s.vy * dt;
  if (s.vy > 0) { const c = world.ceiling(s.x, s.z, prevY + H, ny + H); if (c !== null) { ny = c - H; s.vy = 0; } }
  const gh = world.ground(s.x, s.z, prevY);
  if (s.vy <= 0 && (ny <= gh || (s.g && gh >= prevY - 0.45))) {
    if (!s.g) out.land = -s.vy;
    s.y = gh; s.vy = 0; s.g = 1;
  } else { s.y = ny < gh ? gh : ny; s.g = 0; }
  if (s.y < -20) { s.y = 0; s.vy = 0; }
  return out;
}
/** Pellet directions for a shot. Seeded by the input sequence so client and server agree. */
export function shotDirs(yaw, pitch, spread, seq, pellets) {
  const cp = Math.cos(pitch), fx = -Math.sin(yaw) * cp, fy = Math.sin(pitch), fz = -Math.cos(yaw) * cp;
  const rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy; // up = right × forward
  const rnd = mulberry32(((seq | 0) * 2654435761 + 977) >>> 0), out = [];
  for (let i = 0; i < pellets; i++) {
    const a = rnd() * 6.2832, r = spread * Math.sqrt(rnd()), c = Math.cos(a) * r, s = Math.sin(a) * r;
    const dx = fx + rx * c + ux * s, dy = fy + uy * s, dz = fz + rz * c + uz * s, l = Math.hypot(dx, dy, dz);
    out.push([dx / l, dy / l, dz / l]);
  }
  return out;
}
export function aimDir(yaw, pitch) { const cp = Math.cos(pitch); return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp]; }
