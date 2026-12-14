// Procedural PBR textures (colour + normal), generated once at boot. No image files, so nothing to license or download.
import * as THREE from 'three';

const hash = (x, y, s) => { let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1274126177)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
const sm = t => t * t * (3 - 2 * t);
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Tileable fractal value noise in [0,1]. */
export function fbm(size, seed, baseF, oct, pers = 0.5) {
  const out = new Float32Array(size * size); let amp = 1, tot = 0, f = baseF;
  for (let o = 0; o < oct; o++) {
    const lat = new Float32Array(f * f); for (let i = 0; i < f * f; i++) lat[i] = hash(i % f, (i / f) | 0, seed + o * 17);
    for (let y = 0; y < size; y++) {
      const v = y / size * f, y0 = Math.floor(v), fy = sm(v - y0), ya = (y0 % f) * f, yb = ((y0 + 1) % f) * f;
      for (let x = 0; x < size; x++) {
        const u = x / size * f, x0 = Math.floor(u), fx = sm(u - x0), xa = x0 % f, xb = (x0 + 1) % f;
        const a = lat[ya + xa], b = lat[ya + xb], c = lat[yb + xa], d = lat[yb + xb];
        out[y * size + x] += amp * (a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy);
      }
    }
    tot += amp; amp *= pers; f *= 2;
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot;
  return out;
}

function tex(canvas, srgb, repeat = true) {
  const t = new THREE.CanvasTexture(canvas);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
function normalFrom(h, size, strength, wrap = true) {
  const c = document.createElement('canvas'); c.width = c.height = size; const ctx = c.getContext('2d'), img = ctx.createImageData(size, size), d = img.data;
  const at = (x, y) => { if (wrap) { x = (x + size) % size; y = (y + size) % size; } else { x = Math.max(0, Math.min(size - 1, x)); y = Math.max(0, Math.min(size - 1, y)); } return h[y * size + x]; };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength, l = 1 / Math.hypot(dx, dy, 1), i = (y * size + x) * 4;
    d[i] = (-dx * l * 0.5 + 0.5) * 255; d[i + 1] = (dy * l * 0.5 + 0.5) * 255; d[i + 2] = (l * 0.5 + 0.5) * 255; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return tex(c, false, wrap);
}
/** fn(u, v, x, y) -> [r, g, b, height] with colour 0..1 */
function generate(size, strength, fn) {
  const c = document.createElement('canvas'); c.width = c.height = size; const ctx = c.getContext('2d'), img = ctx.createImageData(size, size), d = img.data, h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const o = fn(x / size, y / size, x, y), i = (y * size + x) * 4;
    d[i] = Math.max(0, Math.min(255, o[0] * 255)); d[i + 1] = Math.max(0, Math.min(255, o[1] * 255)); d[i + 2] = Math.max(0, Math.min(255, o[2] * 255)); d[i + 3] = 255; h[y * size + x] = o[3];
  }
  ctx.putImageData(img, 0, 0);
  return { map: tex(c, true), normalMap: normalFrom(h, size, strength) };
}

function bricks(size, seed, rows, cols, base, vary, mortar, strength) {
  const n1 = fbm(size, seed, 8, 5), n2 = fbm(size, seed + 5, 3, 3), n3 = fbm(size, seed + 9, 48, 2);
  return generate(size, strength, (u, v, x, y) => {
    const i = y * size + x, vr = v * rows, row = Math.floor(vr), bu = u * cols + (row % 2) * 0.5, bc = Math.floor(bu) % cols, lx = bu - Math.floor(bu), ly = vr - row;
    const ex = Math.min(lx, 1 - lx) / cols, ey = Math.min(ly, 1 - ly) / rows, e = Math.min(ex, ey);
    const id = hash(bc, row, seed), wob = (n1[i] - 0.5) * 0.006;
    const m = smooth(mortar + wob, mortar * 2.6 + wob, e); // 0 in the joint, 1 on the face
    const chip = id > 0.82 ? smooth(0.5, 0.62, n1[i]) * 0.5 : 0;
    const shade = (0.86 + id * vary + (n1[i] - 0.5) * 0.3 + (n2[i] - 0.5) * 0.25 + (n3[i] - 0.5) * 0.12) * (0.62 + 0.38 * m) * (1 - chip * 0.25);
    const warm = (hash(bc + 7, row, seed) - 0.5) * 0.06;
    return [base[0] * shade + warm, base[1] * shade, base[2] * shade - warm, m * 0.75 + n1[i] * 0.22 + n3[i] * 0.08 - chip * 0.3];
  });
}

export function makeTextures(size = 512) {
  const T = {};
  T.sandbrick = bricks(size, 11, 5, 3, [0.80, 0.62, 0.42], 0.22, 0.010, 5);
  T.sandstone = bricks(size, 23, 2, 2, [0.90, 0.74, 0.52], 0.10, 0.006, 3.5);
  { const a = fbm(size, 31, 6, 5), b = fbm(size, 37, 40, 2), c = fbm(size, 41, 3, 2);
    T.sand = generate(size, 2.6, (u, v, x, y) => { const i = y * size + x, rip = Math.sin((v * 26 + a[i] * 5) * Math.PI * 2) * 0.5 + 0.5, s = 0.84 + (a[i] - 0.5) * 0.32 + (b[i] - 0.5) * 0.16 + rip * 0.05 + (c[i] - 0.5) * 0.2; return [0.86 * s, 0.70 * s, 0.47 * s, a[i] * 0.6 + rip * 0.25 + b[i] * 0.2]; }); }
  { const a = fbm(size, 51, 5, 5), b = fbm(size, 53, 64, 2), c = fbm(size, 57, 2, 3);
    T.concrete = generate(size, 3, (u, v, x, y) => {
      const i = y * size + x, seam = Math.min(u, 1 - u, v, 1 - v), g = smooth(0.004, 0.012, seam), pit = b[i] > 0.78 ? (b[i] - 0.78) * 3 : 0;
      const hole = Math.min(Math.hypot(u - 0.14, v - 0.14), Math.hypot(u - 0.86, v - 0.14), Math.hypot(u - 0.14, v - 0.86), Math.hypot(u - 0.86, v - 0.86)) < 0.016 ? 1 : 0;
      const streak = smooth(0.55, 0.9, fbmStreak(a, size, x, y)) * 0.12;
      const s = (0.62 + (a[i] - 0.5) * 0.26 + (c[i] - 0.5) * 0.2 - pit * 0.5 - streak) * (0.55 + 0.45 * g) * (1 - hole * 0.45);
      return [s * 1.0, s * 0.99, s * 0.96, g * 0.7 + a[i] * 0.2 - pit - hole * 0.5];
    }); }
  { const a = fbm(size, 61, 6, 4), b = fbm(size, 63, 96, 1), c = fbm(size, 67, 12, 4);
    T.asphalt = generate(size, 2.2, (u, v, x, y) => { const i = y * size + x, crack = Math.abs(c[i] - 0.5) < 0.006 ? 1 : 0, s = 0.2 + (a[i] - 0.5) * 0.1 + (b[i] - 0.5) * 0.14 - crack * 0.09; return [s, s * 1.01, s * 1.04, b[i] * 0.8 + a[i] * 0.3 - crack]; }); }
  { const a = fbm(size, 71, 6, 4), b = fbm(size, 73, 3, 3);
    T.metal = generate(size, 7, (u, v, x, y) => {
      const i = y * size + x, w = Math.max(-1, Math.min(1, Math.sin(u * Math.PI * 2 * 10) * 2.2)), st = hash(x >> 1, 3, 9) * 0.5 + 0.5;
      const dirt = smooth(0.5, 0.85, b[i] * 0.6 + a[i] * 0.4 + (1 - v) * 0.12) * 0.3, rust = smooth(0.7, 0.9, a[i] * st + (v > 0.9 ? 0.2 : 0)) * 0.5;
      const s = 0.93 - dirt + w * 0.05 + (a[i] - 0.5) * 0.08;
      return [s * (1 - rust * 0.25), s * (1 - rust * 0.5), s * (1 - rust * 0.7), w * 0.5 + 0.5];
    }); }
  { const a = fbm(size, 81, 8, 3);
    T.dark = generate(size, 5, (u, v, x, y) => {
      const i = y * size + x, k = 12, p = (u + v) * k, q = (u - v) * k, cx = p - Math.floor(p) - 0.5, cy = q - Math.floor(q) - 0.5, par = (Math.floor(p) + Math.floor(q)) & 1;
      const dd = par ? Math.hypot(cx * 2.6, cy * 0.9) : Math.hypot(cx * 0.9, cy * 2.6), r = 1 - smooth(0.28, 0.4, dd), s = 0.27 + r * 0.1 + (a[i] - 0.5) * 0.08;
      return [s * 0.92, s * 0.98, s * 1.08, r];
    }); }
  T.wood = crateTex(size);
  T.door = doorTex(size);
  T.large = tex(noiseCanvas(256, 91), false);
  return T;
}
function fbmStreak(a, size, x, y) { return a[((y >> 3) % size) * size + x]; }
function noiseCanvas(size, seed) {
  const a = fbm(size, seed, 4, 4), c = document.createElement('canvas'); c.width = c.height = size; const ctx = c.getContext('2d'), img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) { const v = a[i] * 255; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
  ctx.putImageData(img, 0, 0); return c;
}
function heightOf(canvas) { const s = canvas.width, d = canvas.getContext('2d').getImageData(0, 0, s, s).data, h = new Float32Array(s * s); for (let i = 0; i < s * s; i++) h[i] = d[i * 4] / 255; return h; }

function crateTex(S) {
  const c = document.createElement('canvas'), hc = document.createElement('canvas'); c.width = c.height = hc.width = hc.height = S;
  const g = c.getContext('2d'), hg = hc.getContext('2d'), n = fbm(S, 101, 4, 4);
  const plank = (x, y, w, h, tone, vert) => {
    const grd = g.createLinearGradient(x, y, vert ? x + w : x, vert ? y : y + h);
    grd.addColorStop(0, `hsl(30,${38 + tone * 8}%,${30 + tone * 9}%)`); grd.addColorStop(0.5, `hsl(31,${40 + tone * 8}%,${36 + tone * 9}%)`); grd.addColorStop(1, `hsl(29,${38 + tone * 8}%,${28 + tone * 9}%)`);
    g.fillStyle = grd; g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgba(40,22,8,.35)'; g.lineWidth = 1;
    for (let i = 0; i < 14; i++) { const t = Math.random(); g.beginPath(); if (vert) { g.moveTo(x + t * w, y); g.bezierCurveTo(x + t * w + 3, y + h * 0.3, x + t * w - 3, y + h * 0.7, x + t * w, y + h); } else { g.moveTo(x, y + t * h); g.bezierCurveTo(x + w * 0.3, y + t * h + 3, x + w * 0.7, y + t * h - 3, x + w, y + t * h); } g.stroke(); }
    g.strokeStyle = 'rgba(20,10,4,.75)'; g.lineWidth = 3; g.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
  };
  hg.fillStyle = '#555'; hg.fillRect(0, 0, S, S);
  const pw = S / 5; for (let i = 0; i < 5; i++) { plank(i * pw, 0, pw, S, (i * 37 % 5) / 5, true); hg.fillStyle = '#222'; hg.fillRect(i * pw - 2, 0, 4, S); }
  const f = S * 0.13;
  g.save(); g.translate(S / 2, S / 2); g.rotate(Math.PI / 4); plank(-S * 0.62, -f * 0.45, S * 1.24, f * 0.9, 0.5, false); g.restore();
  hg.save(); hg.translate(S / 2, S / 2); hg.rotate(Math.PI / 4); hg.fillStyle = '#aaa'; hg.fillRect(-S * 0.62, -f * 0.45, S * 1.24, f * 0.9); hg.restore();
  for (const [x, y, w, h, v] of [[0, 0, S, f, false], [0, S - f, S, f, false], [0, 0, f, S, true], [S - f, 0, f, S, true]]) { plank(x, y, w, h, 0.8, v); hg.fillStyle = '#eee'; hg.fillRect(x, y, w, h); }
  g.fillStyle = 'rgba(20,14,10,.9)'; for (const [x, y] of [[f / 2, f / 2], [S - f / 2, f / 2], [f / 2, S - f / 2], [S - f / 2, S - f / 2], [S / 2, f / 2], [S / 2, S - f / 2], [f / 2, S / 2], [S - f / 2, S / 2]]) { g.beginPath(); g.arc(x, y, S * 0.012, 0, 7); g.fill(); }
  const img = g.getImageData(0, 0, S, S); for (let i = 0; i < S * S; i++) { const k = 0.82 + n[i] * 0.36; img.data[i * 4] *= k; img.data[i * 4 + 1] *= k; img.data[i * 4 + 2] *= k; } g.putImageData(img, 0, 0);
  return { map: tex(c, true, false), normalMap: normalFrom(heightOf(hc), S, 2.2, false) };
}
function doorTex(S) {
  const c = document.createElement('canvas'), hc = document.createElement('canvas'); c.width = c.height = hc.width = hc.height = S;
  const g = c.getContext('2d'), hg = hc.getContext('2d');
  g.fillStyle = '#e9e9e9'; g.fillRect(0, 0, S, S); hg.fillStyle = '#808080'; hg.fillRect(0, 0, S, S);
  for (let i = 0; i < 9; i++) { const y = S * (0.08 + i * 0.1); g.fillStyle = 'rgba(0,0,0,.10)'; g.fillRect(0, y, S, S * 0.012); g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(0, y + S * 0.012, S, S * 0.008); hg.fillStyle = '#5a5a5a'; hg.fillRect(0, y, S, S * 0.014); }
  g.fillStyle = '#3a3a3a'; g.fillRect(S * 0.495, 0, S * 0.01, S); g.strokeStyle = '#555'; g.lineWidth = S * 0.02; g.strokeRect(S * 0.01, S * 0.01, S * 0.98, S * 0.98);
  hg.fillStyle = '#303030'; hg.fillRect(S * 0.492, 0, S * 0.016, S);
  for (const u of [0.16, 0.36, 0.64, 0.84]) {
    g.fillStyle = '#9a9a9a'; g.fillRect(S * (u - 0.012), S * 0.03, S * 0.024, S * 0.94); g.fillStyle = 'rgba(255,255,255,.5)'; g.fillRect(S * (u - 0.012), S * 0.03, S * 0.006, S * 0.94);
    hg.fillStyle = '#d8d8d8'; hg.fillRect(S * (u - 0.012), S * 0.03, S * 0.024, S * 0.94);
    g.fillStyle = '#6a6a6a'; g.fillRect(S * (u - 0.05), S * 0.52, S * 0.1, S * 0.022); g.fillRect(S * (u - 0.03), S * 0.08, S * 0.06, S * 0.03); g.fillRect(S * (u - 0.03), S * 0.89, S * 0.06, S * 0.03);
    hg.fillStyle = '#f0f0f0'; hg.fillRect(S * (u - 0.05), S * 0.52, S * 0.1, S * 0.022);
  }
  g.fillStyle = 'rgba(20,20,20,.8)'; g.font = `700 ${S * 0.05}px Arial, sans-serif`; g.textAlign = 'right'; g.fillText('BSTU 482917 3', S * 0.47, S * 0.2); g.font = `700 ${S * 0.032}px Arial, sans-serif`; g.fillText('MAX GR  30,480 KG', S * 0.47, S * 0.26); g.fillText('TARE     2,250 KG', S * 0.47, S * 0.3);
  g.fillStyle = '#f2c230'; g.fillRect(S * 0.56, S * 0.7, S * 0.12, S * 0.08); g.fillStyle = '#222'; g.font = `700 ${S * 0.05}px Arial, sans-serif`; g.textAlign = 'center'; g.fillText('!', S * 0.62, S * 0.76);
  return { map: tex(c, true, false), normalMap: normalFrom(heightOf(hc), S, 2.5, false) };
}

/** Soft radial sprites + helpers used by effects and decor. */
export function spriteTex(kind, S = 128) {
  const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
  if (kind === 'soft' || kind === 'glow') { const r = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(kind === 'glow' ? 0.25 : 0.45, 'rgba(255,255,255,.55)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, S, S); }
  else if (kind === 'smoke') { const n = fbm(S, 7, 4, 4); const img = g.createImageData(S, S); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const d = Math.hypot(x - S / 2, y - S / 2) / (S / 2), a = Math.max(0, 1 - d) * (0.45 + n[y * S + x] * 0.9); const i = (y * S + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = Math.min(255, a * a * 330); } g.putImageData(img, 0, 0); }
  else if (kind === 'flash') { g.translate(S / 2, S / 2); for (let i = 0; i < 7; i++) { g.rotate(Math.PI * 2 / 7 + (i % 2) * 0.3); const L = S * (0.3 + (i * 37 % 10) / 50), r = g.createLinearGradient(0, 0, L, 0); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.beginPath(); g.moveTo(0, -S * 0.06); g.lineTo(L, 0); g.lineTo(0, S * 0.06); g.fill(); } const r = g.createRadialGradient(0, 0, 0, 0, 0, S * 0.3); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.beginPath(); g.arc(0, 0, S * 0.3, 0, 7); g.fill(); }
  else if (kind === 'ring') { g.strokeStyle = '#fff'; g.lineWidth = S * 0.06; g.beginPath(); g.arc(S / 2, S / 2, S * 0.42, 0, 7); g.stroke(); }
  else if (kind === 'shadow') { const m = S * 0.3; g.filter = `blur(${S * 0.09}px)`; g.fillStyle = '#000'; g.fillRect(m, m, S - 2 * m, S - 2 * m); }
  else if (kind === 'hole') { const r = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2); r.addColorStop(0, 'rgba(10,8,6,.95)'); r.addColorStop(0.3, 'rgba(20,16,12,.7)'); r.addColorStop(1, 'rgba(30,25,20,0)'); g.fillStyle = r; g.fillRect(0, 0, S, S); }
  else if (kind === 'frond') { g.translate(S / 2, 0); g.fillStyle = '#fff'; for (let i = 0; i < 26; i++) { const y = S * (0.04 + i / 27 * 0.94), w = S * 0.48 * Math.sin((i + 2) / 28 * Math.PI) ** 0.6; for (const sx of [-1, 1]) { g.beginPath(); g.moveTo(0, y - S * 0.012); g.lineTo(sx * w, y + S * 0.05); g.lineTo(0, y + S * 0.022); g.fill(); } } g.fillRect(-S * 0.012, 0, S * 0.024, S); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
