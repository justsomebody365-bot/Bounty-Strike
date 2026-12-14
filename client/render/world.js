// Renderer, sky + sun, post-processing, and the visual build of a map from the shared collision solids.
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { makeTextures, spriteTex, fbm } from './textures.js';

const SKIES = {
  sunset: { cloud: [3.6, 2.7, 2.1], cloudA: 0.9, elev: 31, azim: 236, turb: 7, ray: 2.2, mie: 0.006, g: 0.86, sun: 0xffc48f, sunI: 3.3, fog: 0xdcb793, fogD: 0.0058, exp: 0.5, env: 0.85, hemi: [0xffe6c8, 0x9a7650, 0.55] },
  day: { cloud: [3.4, 3.5, 3.7], cloudA: 0.85, elev: 54, azim: 138, turb: 2.4, ray: 1.1, mie: 0.004, g: 0.8, sun: 0xfff2dd, sunI: 3.4, fog: 0xc3d6e8, fogD: 0.0042, exp: 0.5, env: 0.9, hemi: [0xd6e8ff, 0x7c7f86, 0.5] },
};
// Tone mapping happens here (before bloom) so only pixels that are bright on screen glow, not the whole HDR sky.
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, vig: { value: 0.3 }, sat: { value: 1.16 }, hurt: { value: 0 }, exposure: { value: 0.5 }, px: { value: new THREE.Vector2(1 / 1000, 1 / 500) }, sharp: { value: 0.55 }, contrast: { value: 0.28 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float vig, sat, hurt, exposure, sharp, contrast; uniform vec2 px; varying vec2 vUv;
    vec3 fit(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
    vec3 aces(vec3 c){ const mat3 I = mat3(vec3(0.59719,0.07600,0.02840), vec3(0.35458,0.90834,0.13383), vec3(0.04823,0.01566,0.83777));
      const mat3 O = mat3(vec3(1.60475,-0.10208,-0.00327), vec3(-0.53108,1.10813,-0.07276), vec3(-0.07367,-0.00605,1.07602));
      c *= exposure / 0.6; return clamp(O * fit(I * c), 0.0, 1.0); }
    void main(){ vec4 c = texture2D(tDiffuse, vUv);
      vec3 nb = texture2D(tDiffuse, vUv + vec2(px.x, 0.0)).rgb + texture2D(tDiffuse, vUv - vec2(px.x, 0.0)).rgb + texture2D(tDiffuse, vUv + vec2(0.0, px.y)).rgb + texture2D(tDiffuse, vUv - vec2(0.0, px.y)).rgb;
      c.rgb = max(c.rgb + clamp((c.rgb - nb * 0.25) * sharp, -0.25, 0.25), 0.0);
      c.rgb = aces(c.rgb); c.rgb = mix(c.rgb, c.rgb * c.rgb * (3.0 - 2.0 * c.rgb), contrast); float l = dot(c.rgb, vec3(0.2126,0.7152,0.0722)); c.rgb = mix(vec3(l), c.rgb, sat);
      vec2 p = vUv - 0.5; float d = dot(p,p); c.rgb *= 1.0 - vig * smoothstep(0.1, 0.6, d); c.rgb = mix(c.rgb, vec3(c.r * 1.15 + 0.06, c.g * 0.4, c.b * 0.35), hurt * smoothstep(0.03, 0.42, d)); gl_FragColor = c; }`,
};

function cloudTex() {
  const W = 1024, H = 256, n = fbm(512, 71, 5, 5), n2 = fbm(512, 77, 11, 3), c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), img = g.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = y / H, a = n[((y * 2) % 512) * 512 + (x % 512)] * 0.7 + n2[((y * 2 + 97) % 512) * 512 + ((x + 211) % 512)] * 0.3; // v = 0 at the zenith
    const cover = Math.max(0, Math.min(1, (a - 0.5) / 0.2)), fade = Math.min(1, v * 5) * Math.min(1, (1 - v) * 7), i = (y * W + x) * 4, sh = 0.82 + 0.18 * Math.min(1, (a - 0.5) * 6);
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255 * sh; img.data[i + 3] = 255 * cover * cover * (3 - 2 * cover) * fade;
  }
  g.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class World {
  constructor(container, settings) {
    this.settings = settings; this.quality = settings.get('quality');
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', stencil: false });
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.autoClear = false;
    r.domElement.id = 'gl'; container.prepend(r.domElement);
    this.scene = new THREE.Scene(); this.vmScene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.06, 900); this.camera.rotation.order = 'YXZ';
    this.vmCamera = new THREE.PerspectiveCamera(52, 1, 0.01, 6);
    this.sun = new THREE.DirectionalLight(0xffffff, 3); this.sun.castShadow = true; this.scene.add(this.sun, this.sun.target);
    const sc = this.sun.shadow.camera; sc.left = -38; sc.right = 38; sc.top = 38; sc.bottom = -38; sc.near = 1; sc.far = 220; this.sun.shadow.bias = -0.0005; this.sun.shadow.normalBias = 0.04; this.sun.shadow.radius = 2.5; this.sun.shadow.autoUpdate = false; this.frameN = 0;
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 0.5); this.scene.add(this.hemi);
    this.vmSun = new THREE.DirectionalLight(0xffffff, 3); this.vmHemi = new THREE.HemisphereLight(0xffffff, 0x888888, 0.7); this.vmScene.add(this.vmSun, this.vmHemi);
    this.sky = new Sky(); this.sky.scale.setScalar(450000); this.scene.add(this.sky);
    this.clouds = new THREE.Mesh(new THREE.SphereGeometry(520, 48, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), new THREE.MeshBasicMaterial({ map: cloudTex(), transparent: true, depthWrite: false, side: THREE.BackSide, fog: false }));
    this.clouds.scale.y = 0.2; this.clouds.position.y = -6; this.clouds.renderOrder = -1; this.scene.add(this.clouds);
    { const n = 160, p = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) p[i] = Math.random(); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      this.dust = new THREE.Points(g, new THREE.PointsMaterial({ map: spriteTex('soft', 32), size: 0.07, transparent: true, opacity: 0.5, depthWrite: false, color: 0xfff0d0, sizeAttenuation: true })); this.dust.frustumCulled = false; this.dustSeed = p.slice(); this.scene.add(this.dust); }
    this.pmrem = new THREE.PMREMGenerator(r);
    this.tex = makeTextures(512);
    this.map = null; this.time = 0; this.hurt = 0; this.vmVisible = false; this.slow = 0;
    this.setQuality(this.quality);
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  setQuality(q) {
    this.quality = q; const r = this.renderer;
    this.basePr = Math.min(devicePixelRatio || 1, q === 'high' ? 2.5 : q === 'medium' ? 2 : 1.5); this.scale = 1; this.slow = 0; this.pr = this.basePr; this.maxPx = q === 'high' ? 4.4e6 : q === 'medium' ? 2.8e6 : 1.7e6;
    r.setPixelRatio(this.pr);
    r.shadowMap.enabled = true; this.sun.shadow.mapSize.setScalar(q === 'high' ? 2048 : 1024); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; this.sun.shadow.needsUpdate = true;
    this.composer = null; r.toneMapping = q === 'low' ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    if (q !== 'low') {
      const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: q === 'high' ? 4 : 0 }); // Balanced: phones render at 2x pixels already, so multisampling would only cost frame time
      const c = this.composer = new EffectComposer(r, rt);
      c.addPass(new RenderPass(this.scene, this.camera));
      const vm = this.vmPass = new RenderPass(this.vmScene, this.vmCamera); vm.clear = false; vm.clearDepth = true; c.addPass(vm);
      this.grade = new ShaderPass(GradeShader); c.addPass(this.grade);
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.28, 0.5, 0.86); c.addPass(this.bloom);
      c.addPass(new OutputPass());
    }
    this.resize();
  }
  resize() {
    const w = innerWidth, h = innerHeight; this.w = w; this.h = h;
    this.pr = Math.min(this.basePr, Math.sqrt((this.maxPx || 2.8e6) / Math.max(1, w * h))) * (this.scale || 1); this.renderer.setPixelRatio(this.pr);
    this.renderer.setSize(w, h);
    this.camera.aspect = this.vmCamera.aspect = w / h; this.camera.updateProjectionMatrix(); this.vmCamera.updateProjectionMatrix();
    if (this.composer) { this.composer.setPixelRatio(this.pr); this.composer.setSize(w, h); this.bloom.resolution.set(w * this.pr / 2, h * this.pr / 2); this.grade.uniforms.px.value.set(1 / (w * this.pr), 1 / (h * this.pr)); }
  }

  setSky(id) {
    const S = SKIES[id] || SKIES.day; this.skyCfg = S;
    const u = this.sky.material.uniforms, phi = THREE.MathUtils.degToRad(90 - S.elev), th = THREE.MathUtils.degToRad(S.azim);
    const dir = new THREE.Vector3().setFromSphericalCoords(1, phi, th);
    u.turbidity.value = S.turb; u.rayleigh.value = S.ray; u.mieCoefficient.value = S.mie; u.mieDirectionalG.value = S.g; u.sunPosition.value.copy(dir);
    this.sunDir = dir;
    this.sun.color.set(S.sun); this.sun.intensity = S.sunI; this.sun.position.copy(dir).multiplyScalar(110); this.sun.target.position.set(0, 0, 0);
    this.hemi.color.set(S.hemi[0]); this.hemi.groundColor.set(S.hemi[1]); this.hemi.intensity = S.hemi[2];
    this.vmSun.color.set(S.sun); this.vmSun.intensity = S.sunI * 0.8; this.vmHemi.color.set(S.hemi[0]); this.vmHemi.groundColor.set(S.hemi[1]);
    this.scene.fog = new THREE.FogExp2(S.fog, S.fogD);
    this.clouds.material.color.setRGB(...S.cloud); this.clouds.material.opacity = S.cloudA;
    this.renderer.toneMappingExposure = S.exp;
    const tmp = new THREE.Scene(), sky2 = new Sky(); sky2.scale.setScalar(1000); sky2.material.uniforms.turbidity.value = S.turb; sky2.material.uniforms.rayleigh.value = S.ray; sky2.material.uniforms.mieCoefficient.value = S.mie; sky2.material.uniforms.mieDirectionalG.value = S.g; sky2.material.uniforms.sunPosition.value.copy(dir); tmp.add(sky2);
    this.envRT?.dispose(); this.envRT = this.pmrem.fromScene(tmp, 0.02, 1, 2000);
    this.scene.environment = this.vmScene.environment = this.envRT.texture; this.scene.environmentIntensity = S.env; this.vmScene.environmentIntensity = S.env;
    sky2.material.dispose(); sky2.geometry.dispose();
  }
  setMap(world) {
    if (this.map && this.map.id === world.id) return this.map;
    if (this.map) { this.scene.remove(this.map.group); this.map.dispose(); }
    this.setSky(world.sky);
    this.map = new MapView(world, this.tex, this);
    this.scene.add(this.map.group);
    this.sun.shadow.needsUpdate = true;
    return this.map;
  }
  /** Keep the frame rate up: lower the render resolution when frames are slow, raise it again when there is headroom. */
  adapt(dt) {
    // Many phones cap pages at 30 fps (low-power mode, embedded views), so only frames slower than ~24 fps count as "slow",
    // the picture never drops below 80% resolution, and the quality preset is never changed behind the player's back.
    this.ft = (this.ft || dt) * 0.94 + dt * 0.06; this.adT = (this.adT || 0) + dt; if (this.adT < 2) return; this.adT = 0;
    const old = this.scale;
    if (this.ft > 1 / 24) { if (++this.slow >= 2) { this.slow = 0; this.scale = Math.max(0.8, this.scale - 0.1); } }
    else { this.slow = 0; if (this.ft < 1 / 50 && this.scale < 1) this.scale = Math.min(1, this.scale + 0.1); }
    if (this.scale !== old) { this.pr = this.basePr * this.scale; this.renderer.setPixelRatio(this.pr); this.resize(); }
  }
  /** Camera-space view direction → sun-relative vm light (so the gun is lit like the world). */
  render(dt) {
    this.time += dt; this.map?.update(this.time); this.clouds.rotation.y = this.time * 0.004;
    if (this.quality === 'high' || (this.frameN++ & 1) === 0) this.sun.shadow.needsUpdate = true; // the shadow map is the most expensive pass: redraw it every other frame
    { const a = this.dust.geometry.attributes.position, s = this.dustSeed, c = this.camera.position, B = 16, t = this.time; // motes drift in a box that follows the camera
      for (let i = 0; i < a.count; i++) { const x = s[i * 3] * B + t * 0.12 + Math.sin(t * 0.3 + i) * 0.3, y = s[i * 3 + 1] * 5 + Math.sin(t * 0.2 + i * 1.7) * 0.25, z = s[i * 3 + 2] * B + t * 0.05;
        a.setXYZ(i, c.x + ((x - c.x) % B + B) % B - B / 2, 0.2 + ((y % 5) + 5) % 5, c.z + ((z - c.z) % B + B) % B - B / 2); } a.needsUpdate = true; }
    this.vmSun.position.copy(this.sunDir || this.sun.position).applyQuaternion(this.camera.quaternion.clone().invert());
    if (this.composer) {
      this.vmPass.enabled = this.vmVisible; this.grade.uniforms.hurt.value = this.hurt; this.grade.uniforms.exposure.value = this.renderer.toneMappingExposure;
      this.composer.render(dt);
    } else {
      const r = this.renderer; r.setRenderTarget(null); r.clear(); r.render(this.scene, this.camera);
      if (this.vmVisible) { r.clearDepth(); r.render(this.vmScene, this.vmCamera); }
    }
  }
}

// ----------------------------------------------------------------------------------------------------------------- map visuals
function patchAO(m) {
  m.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aoh; varying float vAoh;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAoh = aoh;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vAoh;').replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= mix(0.5, 1.0, smoothstep(-0.05, 1.2, vAoh));');
  };
  m.customProgramCacheKey = () => 'aoh';
  return m;
}
/** Give any geometry world-space UVs, a vertex colour and the height-above-base attribute used for fake contact AO. */
function finish(g, tile, color, baseY, mode = 'world') {
  g = g.index ? g.toNonIndexed() : g;
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv, col = new Float32Array(p.count * 3), aoh = new Float32Array(p.count), c = new THREE.Color(color);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
    if (mode === 'world') { if (Math.abs(ny) > 0.6) uv.setXY(i, x / tile, z / tile); else if (Math.abs(nx) > Math.abs(nz)) uv.setXY(i, z / tile, y / tile); else uv.setXY(i, x / tile, y / tile); }
    else if (mode === 'cyl') uv.setXY(i, Math.atan2(nz, nx) * 0.5 / tile, y / tile);
    else if (mode === 'side') { if (Math.abs(ny) > 0.6) uv.setXY(i, x / tile, z / tile); else uv.setXY(i, (Math.abs(nx) > Math.abs(nz) ? z : x) / tile, y / tile); }
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    aoh[i] = ny > 0.6 ? 5 : y - baseY;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aoh', new THREE.BufferAttribute(aoh, 1));
  return g;
}
const boxG = (x0, y0, z0, x1, y1, z1) => new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
/** Box with chamfered edges: edges catch the light instead of looking like razor-sharp blocks. */
const rbG = (x0, y0, z0, x1, y1, z1, r = 0.045) => new RoundedBoxGeometry(x1 - x0, y1 - y0, z1 - z0, 2, Math.min(r, Math.min(x1 - x0, y1 - y0, z1 - z0) * 0.3)).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
function wedgeG(s) {
  // local: a = along the rise (0..L), c = across (0..W)
  const L = s.rd < 3 ? s.x1 - s.x0 : s.z1 - s.z0, W = s.rd < 3 ? s.z1 - s.z0 : s.x1 - s.x0, yb = s.y0, yl = s.yl, yh = s.y1;
  const P = (a, y, c) => { const t = s.rd === 1 || s.rd === 3 ? a : L - a; return s.rd < 3 ? [s.x0 + t, y, s.z0 + c] : [s.x0 + c, y, s.z0 + t]; };
  const v = [], tri = (a, b, c) => v.push(...a, ...b, ...c), quad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d); };
  quad(P(0, yl, 0), P(0, yl, W), P(L, yh, W), P(L, yh, 0)); quad(P(L, yb, 0), P(L, yh, 0), P(L, yh, W), P(L, yb, W));
  tri(P(0, yl, 0), P(L, yh, 0), P(L, yb, 0)); tri(P(0, yl, W), P(L, yb, W), P(L, yh, W));
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(v.length / 3 * 2), 2));
  g.computeVertexNormals();
  // make sure the slope faces up (double-sided material handles the rest)
  const n = g.attributes.normal; if (n.getY(0) < 0) { const idx = []; for (let i = 0; i < v.length / 3; i += 3) idx.push(i, i + 2, i + 1); g.setIndex(idx); const g2 = g.toNonIndexed(); g2.computeVertexNormals(); return g2; }
  return g;
}

export class MapView {
  constructor(world, T, W) {
    this.id = world.id; this.world = world; this.group = new THREE.Group(); this.flames = []; this.disposables = [];
    const L = {}; const add = (k, g) => (L[k] || (L[k] = [])).push(g);
    const ruins = world.sky === 'sunset';
    const tile = { sandbrick: 2.5, sandstone: 2.2, concrete: 3, dark: 1.2, metal: 1.6 };
    const tint = { sandbrick: 0xffffff, sandstone: 0xffffff, concrete: 0xffffff, dark: 0xffffff };
    const skirts = [];
    for (const s of world.solids) {
      const w = s.x1 - s.x0, h = s.y1 - s.y0, d = s.z1 - s.z0, cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2;
      if (s.k === 'ground') continue;
      if (s.y0 <= 0.01) skirts.push([s.x0, s.z0, s.x1, s.z1, 0.012, 0.75]);
      else { const base = world.solids.find(t => t !== s && Math.abs(t.y1 - s.y0) < 0.02 && !t.rd && t.x0 <= s.x0 - 0.3 && t.x1 >= s.x1 + 0.3 && t.z0 <= s.z0 - 0.3 && t.z1 >= s.z1 + 0.3); if (base) skirts.push([s.x0, s.z0, s.x1, s.z1, s.y0 + 0.012, 0.4]); }
      if (s.k === 'ramp') { add(s.m + '_ds', finish(wedgeG(s), tile[s.m] || 2, 0xffffff, s.y0)); continue; }
      if (s.k === 'pillar') {
        const r = Math.min(w, d) / 2, t = tile[s.m];
        add(s.m, finish(new THREE.CylinderGeometry(r * 0.86, r * 0.92, h - 0.5, 16).translate(cx, s.y0 + 0.25 + (h - 0.5) / 2, cz), t, 0xfff4e6, s.y0, 'cyl'));
        add(s.m, finish(rbG(s.x0, s.y0, s.z0, s.x1, s.y0 + 0.28, s.z1), t, 0xf2e2cc, s.y0));
        add(s.m, finish(rbG(s.x0 - 0.04, s.y1 - 0.26, s.z0 - 0.04, s.x1 + 0.04, s.y1, s.z1 + 0.04), t, 0xf2e2cc, s.y0 - 3));
        continue;
      }
      if (s.k === 'crate') { const g = finish(rbG(s.x0, s.y0, s.z0, s.x1, s.y1, s.z1, 0.03), 1, 0xffffff, s.y0, 'none'); add('wood', g); continue; }
      if (s.k === 'container') {
        const c = new THREE.Color(s.c), dk = c.clone().multiplyScalar(0.62), alongX = s.along === 'x';
        const body = finish(boxG(s.x0 + 0.03, s.y0 + 0.03, s.z0 + 0.03, s.x1 - 0.03, s.y1 - 0.03, s.z1 - 0.03), tile.metal, c, s.y0 - 2, 'side');
        add('metal', body);
        const f = 0.13; // frame: posts + rails
        for (const x of [s.x0, s.x1 - f]) for (const z of [s.z0, s.z1 - f]) add('frame', finish(boxG(x, s.y0, z, x + f, s.y1, z + f), 1, dk, s.y0));
        for (const y of [s.y0, s.y1 - f]) { for (const z of [s.z0, s.z1 - f]) add('frame', finish(boxG(s.x0, y, z, s.x1, y + f, z + f), 1, dk, s.y0 - 2)); for (const x of [s.x0, s.x1 - f]) add('frame', finish(boxG(x, y, s.z0, x + f, y + f, s.z1), 1, dk, s.y0 - 2)); }
        for (const e of [0, 1]) { // doors on both ends
          const g = new THREE.PlaneGeometry(alongX ? d - 2 * f : w - 2 * f, h - 2 * f);
          if (alongX) g.rotateY(e ? Math.PI / 2 : -Math.PI / 2).translate(e ? s.x1 - 0.02 : s.x0 + 0.02, s.y0 + h / 2, cz); else { if (!e) g.rotateY(Math.PI); g.translate(cx, s.y0 + h / 2, e ? s.z1 - 0.02 : s.z0 + 0.02); }
          add('door', finish(g, 1, c, s.y0 - 2, 'none'));
        }
        continue;
      }
      if (s.k === 'barrel') {
        const r = w / 2, c = new THREE.Color(s.c);
        add('frame', finish(new THREE.CylinderGeometry(r, r, h, 16).translate(cx, s.y0 + h / 2, cz), 1, c, s.y0, 'cyl'));
        for (const y of [0.3, 0.7]) add('frame', finish(new THREE.CylinderGeometry(r + 0.025, r + 0.025, 0.05, 16).translate(cx, s.y0 + h * y, cz), 1, c.clone().multiplyScalar(0.75), s.y0 - 2, 'cyl'));
        add('frame', finish(new THREE.CylinderGeometry(r - 0.05, r - 0.05, 0.02, 16).translate(cx, s.y1 + 0.005, cz), 1, 0x33373c, s.y0 - 2, 'cyl'));
        continue;
      }
      if (s.k === 'barrier') {
        const g = boxG(s.x0, s.y0, s.z0, s.x1, s.y1, s.z1), p = g.attributes.position, thinX = w < d;
        for (let i = 0; i < p.count; i++) if (p.getY(i) > s.y0 + 0.1) { if (thinX) p.setX(i, cx + (p.getX(i) - cx) * 0.42); else p.setZ(i, cz + (p.getZ(i) - cz) * 0.42); }
        g.computeVertexNormals(); add('concrete', finish(g, tile.concrete, 0xf4f1ea, s.y0)); continue;
      }
      if (s.k === 'slab') {
        add('dark', finish(boxG(s.x0, s.y0, s.z0, s.x1, s.y1, s.z1), tile.dark, 0xffffff, s.y0 - 2));
        if (Math.max(w, d) > 6) { // railings along the long sides (visual only)
          const lz = d > w, len = lz ? d : w, n = Math.round(len / 1.5), c = 0x2c3138;
          for (const side of [0, 1]) {
            const o = lz ? (side ? s.x1 - 0.06 : s.x0) : (side ? s.z1 - 0.06 : s.z0);
            for (let i = 0; i <= n; i++) { const a = (lz ? s.z0 : s.x0) + (len - 0.06) * i / n; add('frame', finish(lz ? boxG(o, s.y1, a, o + 0.06, s.y1 + 1.0, a + 0.06) : boxG(a, s.y1, o, a + 0.06, s.y1 + 1.0, o + 0.06), 1, c, s.y1 - 2)); }
            for (const y of [0.5, 1.0]) add('frame', finish(lz ? boxG(o, s.y1 + y - 0.05, s.z0, o + 0.06, s.y1 + y, s.z1) : boxG(s.x0, s.y1 + y - 0.05, o, s.x1, s.y1 + y, o + 0.06), 1, c, s.y1 - 2));
          }
        }
        continue;
      }
      if (s.k === 'platform') {
        const t = tile[s.m] || 2.5, cap = ruins ? 'sandstone' : s.m, ch = Math.min(0.18, h * 0.4), ov = s.trim ? 0.05 : 0.1;
        add(s.m, finish(boxG(s.x0, s.y0, s.z0, s.x1, s.y1 - ch, s.z1), t, 0xffffff, s.y0));
        add(cap, finish(rbG(s.x0 - ov, s.y1 - ch, s.z0 - ov, s.x1 + ov, s.y1, s.z1 + ov, 0.04), tile[cap] || 2.5, ruins ? 0xfff0dc : 0xe9e4d8, s.y0 - 3));
        continue;
      }
      const tall = h >= 5 && (w > 30 || d > 30);
      add(s.m, finish((tall ? boxG : rbG)(s.x0, s.y0, s.z0, s.x1, s.y1, s.z1), tile[s.m] || 2.5, s.k === 'block' ? 0xf6ead8 : 0xffffff, s.y0));
      if (tall) this._wallArt(s, ruins);
      if (tall) { // perimeter dressing: pilasters + battlements / cap rail
        const alongX = w > d, len = alongX ? w : d, inner = alongX ? (cz > 0 ? s.z0 : s.z1) : (cx > 0 ? s.x0 : s.x1), sg = (alongX ? cz : cx) > 0 ? -1 : 1;
        for (let a = -len / 2 + 4; a < len / 2 - 2; a += 8) {
          const g = alongX ? boxG(cx + a - 0.6, 0, Math.min(inner, inner + sg * 0.45), cx + a + 0.6, s.y1 + (ruins ? 0.5 : 0), Math.max(inner, inner + sg * 0.45)) : boxG(Math.min(inner, inner + sg * 0.45), 0, cz + a - 0.6, Math.max(inner, inner + sg * 0.45), s.y1 + (ruins ? 0.5 : 0), cz + a + 0.6);
          add(ruins ? 'sandstone' : 'concrete', finish(g, 2.5, ruins ? 0xfff0dc : 0xe4e0d6, 0));
        }
        if (ruins) for (let a = -len / 2 + 1; a < len / 2 - 1; a += 2.4) add('sandbrick', finish(alongX ? boxG(cx + a, s.y1, s.z0, cx + a + 1.2, s.y1 + 0.8, s.z1) : boxG(s.x0, s.y1, cz + a, s.x1, s.y1 + 0.8, cz + a + 1.2), 2.5, 0xffffff, s.y1 - 3));
        else add('frame', finish(boxG(s.x0 - 0.06, s.y1, s.z0 - 0.06, s.x1 + 0.06, s.y1 + 0.16, s.z1 + 0.06), 1, 0x2c3138, s.y1 - 3));
      }
    }
    const M = k => {
      const ds = k.endsWith('_ds'), key = ds ? k.slice(0, -3) : k, t = T[key];
      const o = { vertexColors: true, roughness: 0.92, metalness: 0, side: ds ? THREE.DoubleSide : THREE.FrontSide };
      if (t) { o.map = t.map; o.normalMap = t.normalMap; }
      if (key === 'metal') { o.roughness = 0.5; o.metalness = 0.55; o.normalScale = new THREE.Vector2(1.2, 1.2); }
      if (key === 'frame') { o.roughness = 0.55; o.metalness = 0.5; }
      if (key === 'door') { o.roughness = 0.55; o.metalness = 0.45; }
      if (key === 'dark') { o.roughness = 0.5; o.metalness = 0.7; }
      if (key === 'wood') o.roughness = 0.8;
      if (key === 'concrete') o.roughness = 0.88;
      return patchAO(new THREE.MeshStandardMaterial(o));
    };
    for (const k of Object.keys(L)) {
      const g = mergeGeometries(L[k], false); for (const x of L[k]) x.dispose();
      const m = new THREE.Mesh(g, M(k)); m.castShadow = true; m.receiveShadow = true; this.group.add(m); this.disposables.push(g, m.material);
    }
    this._ground(world, T, ruins); this._skirts(skirts); this._overlay(world, ruins); this._decor(world, T, ruins); if (ruins) this._grass(world); else this._puddles(world); this._props(world, ruins);
  }

  /** Painted detail on the big perimeter walls: carved glyph friezes (temple) or hazard stripes and bay letters (depot). */
  _wallArt(s, ruins) {
    const w = s.x1 - s.x0, d = s.z1 - s.z0, alongX = w > d, len = alongX ? w : d, cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2, inward = (alongX ? cz : cx) > 0 ? -1 : 1;
    const face = (alongX ? (inward > 0 ? s.z1 : s.z0) : (inward > 0 ? s.x1 : s.x0)) + inward * 0.025;
    const place = (g, y) => { if (alongX) { if (inward < 0) g.rotateY(Math.PI); g.translate(cx, y, face); } else { g.rotateY(inward > 0 ? Math.PI / 2 : -Math.PI / 2); g.translate(face, y, cz); } return g; };
    if (!this.art) {
      const c = document.createElement('canvas'); c.width = 1024; c.height = 256; const g = c.getContext('2d'); let sd = 3; const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
      if (ruins) {
        g.fillStyle = 'rgba(120,78,40,.5)'; g.fillRect(0, 0, 1024, 14); g.fillRect(0, 242, 1024, 14); g.strokeStyle = 'rgba(70,40,18,.85)'; g.fillStyle = 'rgba(70,40,18,.8)'; g.lineWidth = 7; g.lineCap = 'round';
        for (let i = 0; i < 16; i++) { const x = 32 + i * 64, y = 128, k = Math.floor(rnd() * 7); g.beginPath();
          if (k === 0) { g.arc(x, y, 22, 0, 7); g.moveTo(x + 6, y); g.arc(x, y, 6, 0, 7); } else if (k === 1) { g.moveTo(x - 20, y + 30); g.lineTo(x, y - 34); g.lineTo(x + 20, y + 30); g.moveTo(x - 10, y + 4); g.lineTo(x + 10, y + 4); }
          else if (k === 2) { g.moveTo(x - 24, y); g.quadraticCurveTo(x, y - 34, x + 24, y); g.quadraticCurveTo(x, y + 34, x - 24, y); g.moveTo(x + 7, y); g.arc(x, y, 7, 0, 7); } else if (k === 3) { for (const o of [-16, 0, 16]) { g.moveTo(x + o, y - 32); g.lineTo(x + o, y + 32); } }
          else if (k === 4) { g.moveTo(x - 22, y + 20); g.lineTo(x - 22, y - 10); g.quadraticCurveTo(x, y - 44, x + 22, y - 10); g.lineTo(x + 22, y + 20); g.moveTo(x - 30, y + 30); g.lineTo(x + 30, y + 30); }
          else if (k === 5) { g.moveTo(x - 24, y - 20); g.lineTo(x + 24, y - 20); g.lineTo(x - 24, y + 20); g.lineTo(x + 24, y + 20); } else { g.arc(x, y - 12, 14, Math.PI, 0); g.lineTo(x + 14, y + 30); g.moveTo(x - 14, y - 12); g.lineTo(x - 14, y + 30); g.moveTo(x - 24, y + 30); g.lineTo(x + 24, y + 30); }
          g.stroke(); }
      } else {
        g.fillStyle = '#e8b520'; g.fillRect(0, 96, 1024, 160); g.fillStyle = '#17181a'; for (let x = -200; x < 1100; x += 128) { g.beginPath(); g.moveTo(x, 256); g.lineTo(x + 64, 256); g.lineTo(x + 224, 96); g.lineTo(x + 160, 96); g.fill(); }
        g.fillStyle = 'rgba(40,90,150,.9)'; g.fillRect(0, 40, 1024, 26); g.fillStyle = 'rgba(0,0,0,.18)'; for (let i = 0; i < 60; i++) g.fillRect(rnd() * 1024, 96 + rnd() * 160, 2 + rnd() * 30, 2 + rnd() * 5);
      }
      const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
      this.art = new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false });
      this.artG = []; this.disposables.push(t, this.art);
    }
    const hgt = ruins ? 1.1 : 0.9, g = new THREE.PlaneGeometry(len, hgt), uv = g.attributes.uv, rep = len / (ruins ? 8 : 4.5);
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * rep);
    this.artG.push(place(g, ruins ? 2.9 : 0.45));
    if (this.artG.length === 4) { const m = new THREE.Mesh(mergeGeometries(this.artG), this.art); m.receiveShadow = true; m.renderOrder = 1; this.group.add(m); }
  }
  /** Wet patches on the yard that mirror the sky. */
  _puddles(world) {
    const S = 512, n = fbm(S, 123, 6, 4), c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'), img = g.createImageData(S, S);
    for (let i = 0; i < S * S; i++) { const a = Math.max(0, Math.min(1, (n[i] - 0.6) / 0.045)), v = a * a * (3 - 2 * a) * 255; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
    g.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2.3, 1.9);
    const geo = new THREE.PlaneGeometry(world.hx * 2, world.hz * 2).rotateX(-Math.PI / 2);
    const m = new THREE.MeshStandardMaterial({ color: 0x1b222a, alphaMap: t, transparent: true, opacity: 0.92, roughness: 0.03, metalness: 0.25, envMapIntensity: 2.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    const mesh = new THREE.Mesh(geo, m); mesh.position.y = 0.011; mesh.receiveShadow = true; mesh.renderOrder = 2; this.group.add(mesh); this.disposables.push(geo, m, t);
  }
  /** Small clutter that hugs walls and crates (visual only): pots and rubble in the temple, cones and tyres in the yard. */
  _props(world, ruins) {
    const A = [], Bg = [], ni = g => (g.index ? g.toNonIndexed() : g); let sd = 23, n = 0; const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
    for (let i = 0; i < 1400 && n < 80; i++) {
      const x = (rnd() * 2 - 1) * (world.hx - 0.8), z = (rnd() * 2 - 1) * (world.hz - 0.8), k = rnd();
      if (world.ground(x, z, 0.2, false) > 0.01 || world.blocked(x, z, 0, 0.5) || !world.blocked(x, z, 0, 0.92)) continue;
      if (world.spawns.some(s => Math.hypot(s.x - x, s.z - z) < 2.2) || world.pickups.some(p => Math.hypot(p.x - x, p.z - z) < 1.8)) continue;
      n++;
      if (ruins) {
        if (k < 0.45) { const s = 0.7 + rnd() * 0.7; A.push(ni(new THREE.LatheGeometry([[0.001, 0], [0.16, 0], [0.26, 0.18], [0.28, 0.34], [0.2, 0.5], [0.12, 0.56], [0.15, 0.62], [0.13, 0.63]].map(q => new THREE.Vector2(q[0] * s, q[1] * s)), 12).translate(x, 0, z))); }
        else for (let j = 0; j < 4; j++) { const s = 0.1 + rnd() * 0.24; Bg.push(ni(new THREE.DodecahedronGeometry(s, 0).scale(1, 0.7, 1).rotateY(rnd() * 6).translate(x + (rnd() - 0.5) * 0.7, s * 0.45, z + (rnd() - 0.5) * 0.7))); }
      } else if (k < 0.45) A.push(ni(new THREE.ConeGeometry(0.15, 0.56, 12).translate(x, 0.3, z)), ni(new THREE.BoxGeometry(0.36, 0.04, 0.36).translate(x, 0.02, z)));
      else { const h = 1 + Math.floor(rnd() * 3); for (let j = 0; j < h; j++) Bg.push(ni(new THREE.TorusGeometry(0.29, 0.13, 8, 16).rotateX(Math.PI / 2).translate(x + (rnd() - 0.5) * 0.06, 0.13 + j * 0.26, z + (rnd() - 0.5) * 0.06))); }
    }
    for (const [list, mat] of [[A, new THREE.MeshStandardMaterial(ruins ? { color: 0xb5653a, roughness: 0.75 } : { color: 0xff6418, roughness: 0.55 })], [Bg, new THREE.MeshStandardMaterial(ruins ? { color: 0xc9a878, roughness: 0.95, flatShading: true } : { color: 0x141516, roughness: 0.85 })]]) {
      if (!list.length) continue; const m = new THREE.Mesh(mergeGeometries(list), mat); m.castShadow = true; m.receiveShadow = true; this.group.add(m); this.disposables.push(m.geometry, mat);
    }
  }
  _grass(world) {
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.strokeStyle = '#fff'; g.lineCap = 'round';
    for (let i = 0; i < 26; i++) { const x = 14 + (i * 37 % 100), lean = ((i * 53) % 40) - 20, hh = 50 + (i * 29 % 60); g.lineWidth = 3 + (i % 3); g.beginPath(); g.moveTo(x, 128); g.quadraticCurveTo(x + lean * 0.3, 128 - hh * 0.6, x + lean, 128 - hh); g.stroke(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const geos = []; let sd = 11; const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
    for (let i = 0; i < 520 && geos.length < 420; i++) {
      const x = (rnd() * 2 - 1) * (world.hx - 0.6), z = (rnd() * 2 - 1) * (world.hz - 0.6);
      if (world.ground(x, z, 0.2, false) > 0.01 || world.blocked(x, z, 0, 0.25) || Math.hypot(x, z) < 9.5 || Math.abs(x) < 2.6 || Math.abs(z) < 2.6) continue;
      const near = world.blocked(x, z, 0, 1.3); if (!near && rnd() < 0.55) continue; // mostly along walls and around props
      const s = 0.35 + rnd() * 0.45, a = rnd() * 3.14;
      for (const r of [0, 1.57]) geos.push(new THREE.PlaneGeometry(s * 1.3, s).rotateY(a + r).translate(x, s / 2 - 0.02, z));
    }
    if (!geos.length) return;
    const m = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshStandardMaterial({ map: t, alphaMap: t, alphaTest: 0.45, color: 0xb9b06a, side: THREE.DoubleSide, roughness: 1 }));
    m.receiveShadow = true; this.group.add(m); this.disposables.push(t, m.material, m.geometry);
  }
  _ground(world, T, ruins) {
    const t = ruins ? T.sand : T.asphalt, g = new THREE.PlaneGeometry(700, 700).rotateX(-Math.PI / 2), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 700 / 4, uv.getY(i) * 700 / 4);
    const m = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, roughness: ruins ? 0.96 : 0.82, metalness: 0, color: ruins ? 0xffffff : 0xdfe3ea });
    const large = { value: T.large };
    m.onBeforeCompile = sh => { sh.uniforms.tLarge = large; sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tLarge;').replace('#include <map_fragment>', '#include <map_fragment>\n{ float a = texture2D(tLarge, vMapUv * 0.043).r, b = texture2D(tLarge, vMapUv * 0.0071 + 0.3).r; diffuseColor.rgb *= mix(0.74, 1.16, a) * mix(0.82, 1.1, b); vec3 far = texture2D(map, vMapUv * 0.19).rgb; diffuseColor.rgb = mix(diffuseColor.rgb, far * mix(0.8, 1.15, a), 0.35); }'); };
    m.customProgramCacheKey = () => 'ground';
    const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; this.group.add(mesh); this.disposables.push(g, m);
  }
  _skirts(list) {
    const S = 64, c = document.createElement('canvas'); c.width = c.height = S; const ctx = c.getContext('2d'), img = ctx.createImageData(S, S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const e = Math.min(x, S - 1 - x, y, S - 1 - y) / (S * 0.3), a = Math.max(0, Math.min(1, e)); img.data[(y * S + x) * 4 + 3] = a * a * (3 - 2 * a) * 255; }
    ctx.putImageData(img, 0, 0); const tex = new THREE.CanvasTexture(c);
    const pos = [], uv = [], idx = []; let n = 0;
    for (const [x0, z0, x1, z1, y, mg] of list) {
      // 9-slice so the soft edge keeps its width whatever the footprint
      const xs = [x0 - mg, x0 + mg * 0.4, x1 - mg * 0.4, x1 + mg], zs = [z0 - mg, z0 + mg * 0.4, z1 - mg * 0.4, z1 + mg], us = [0, 0.3, 0.7, 1];
      for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { pos.push(xs[i], y, zs[j]); uv.push(us[i], us[j]); }
      for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) { const a = n + j * 4 + i; idx.push(a, a + 4, a + 1, a + 1, a + 4, a + 5); }
      n += 16;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const m = new THREE.MeshBasicMaterial({ map: tex, color: 0x000000, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: false });
    const mesh = new THREE.Mesh(g, m); mesh.renderOrder = 1; this.group.add(mesh); this.disposables.push(g, m, tex);
  }
  /** Painted ground details: ancient paving (ruins) or yard markings (depot). */
  _overlay(world, ruins) {
    const S = 2048, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
    const ext = Math.max(world.hx, world.hz) + 1, k = S / (ext * 2), X = x => (x + ext) * k, Z = z => (z + ext) * k;
    let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    if (ruins) {
      const paved = (x, z) => Math.hypot(x, z) < 9.5 || (Math.abs(x) < 2.4 && Math.abs(z) < 23) || (Math.abs(z) < 2.4 && Math.abs(x) < 23) || (Math.abs(x - 15) < 2.6 && z > -12 && z < -3) || (Math.abs(x + 15) < 2.6 && z < 12 && z > 3) || (x < -9.6 && x > -20.4 && z < -9.6 && z > -20.4) || (x > 9.6 && x < 20.4 && z > 9.6 && z < 20.4);
      if (!g.roundRect) g.roundRect = function (x, y, w, h) { this.rect(x, y, w, h); };
      const cs = 1.15;
      for (let z = -ext; z < ext; z += cs) for (let x = -ext; x < ext; x += cs) {
        const ox = (Math.floor(z / cs) & 1) * cs * 0.5, px = x + ox;
        if (!paved(px + cs / 2, z + cs / 2) || rnd() < 0.13) continue;
        const l = 58 + rnd() * 14, in1 = 0.04 + rnd() * 0.04;
        g.fillStyle = `hsla(${32 + rnd() * 8},${26 + rnd() * 10}%,${l}%,${0.82 + rnd() * 0.15})`;
        g.beginPath(); g.roundRect(X(px + in1), Z(z + in1), (cs - in1 * 2) * k, (cs - in1 * 2) * k, 0.1 * k); g.fill();
        g.strokeStyle = 'rgba(70,45,20,.35)'; g.lineWidth = 2; g.stroke();
        if (rnd() < 0.25) { g.strokeStyle = 'rgba(60,40,20,.4)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(X(px + rnd() * cs), Z(z + in1)); g.lineTo(X(px + rnd() * cs), Z(z + cs - in1)); g.stroke(); }
      }
      g.strokeStyle = 'rgba(120,70,30,.55)'; g.lineWidth = 0.22 * k; g.beginPath(); g.arc(X(0), Z(0), 8.2 * k, 0, 7); g.stroke();
      g.strokeStyle = 'rgba(190,150,60,.5)'; g.lineWidth = 0.08 * k; g.beginPath(); g.arc(X(0), Z(0), 7.6 * k, 0, 7); g.stroke();
    } else {
      const line = (x0, z0, x1, z1, w, col, dash) => { g.strokeStyle = col; g.lineWidth = w * k; g.setLineDash(dash ? dash.map(d => d * k) : []); g.beginPath(); g.moveTo(X(x0), Z(z0)); g.lineTo(X(x1), Z(z1)); g.stroke(); g.setLineDash([]); };
      for (const z of [-5.2, 5.2]) line(-21, z, 21, z, 0.14, 'rgba(240,196,48,.8)');
      line(-21, 0, 21, 0, 0.12, 'rgba(235,235,235,.6)', [1.6, 1.4]);
      for (const z of [-17, 17]) line(-25, z > 0 ? 11 : -11, 25, z > 0 ? 11 : -11, 0.12, 'rgba(240,196,48,.7)');
      for (const s of world.solids) if (s.k === 'container' && s.y0 < 0.1) { g.strokeStyle = 'rgba(235,235,235,.55)'; g.lineWidth = 0.1 * k; g.strokeRect(X(s.x0 - 0.35), Z(s.z0 - 0.35), (s.x1 - s.x0 + 0.7) * k, (s.z1 - s.z0 + 0.7) * k); }
      const hazard = (x0, z0, w, d) => { g.save(); g.beginPath(); g.rect(X(x0), Z(z0), w * k, d * k); g.clip(); g.fillStyle = 'rgba(240,196,48,.75)'; g.fillRect(X(x0), Z(z0), w * k, d * k); g.strokeStyle = 'rgba(25,25,25,.85)'; g.lineWidth = 0.28 * k; for (let i = -d; i < w + d; i += 0.8) { g.beginPath(); g.moveTo(X(x0 + i), Z(z0)); g.lineTo(X(x0 + i - d), Z(z0 + d)); g.stroke(); } g.restore(); };
      hazard(20.4, -8.6, 0.7, 17.2); hazard(-21.1, -8.6, 0.7, 17.2); hazard(-3.6, -6.2, 7.2, 0.5); hazard(-3.6, 5.7, 7.2, 0.5);
      g.fillStyle = 'rgba(235,235,235,.7)'; g.font = `900 ${2.4 * k}px Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      for (const [t, x, z, r] of [['01', -14, -3.4, 0], ['02', 14, 3.4, Math.PI], ['A', -22, -13, 0], ['B', 22, 13, Math.PI], ['03', 0, -13, 0], ['04', 0, 13, Math.PI]]) { g.save(); g.translate(X(x), Z(z)); g.rotate(r); g.fillText(t, 0, 0); g.restore(); }
      for (let i = 0; i < 26; i++) { const x = (rnd() * 2 - 1) * world.hx, z = (rnd() * 2 - 1) * world.hz, r = (0.5 + rnd() * 1.6) * k, gr = g.createRadialGradient(X(x), Z(z), 0, X(x), Z(z), r); gr.addColorStop(0, `rgba(8,8,10,${0.25 + rnd() * 0.3})`); gr.addColorStop(1, 'rgba(8,8,10,0)'); g.fillStyle = gr; g.beginPath(); g.ellipse(X(x), Z(z), r, r * (0.5 + rnd() * 0.5), rnd() * 3, 0, 7); g.fill(); }
      g.strokeStyle = 'rgba(10,10,12,.22)'; g.lineWidth = 0.22 * k; for (let i = 0; i < 9; i++) { const x = (rnd() * 2 - 1) * 18, z = (rnd() * 2 - 1) * 14; g.beginPath(); g.arc(X(x), Z(z), (3 + rnd() * 5) * k, rnd() * 6, rnd() * 6 + 1.2); g.stroke(); }
    }
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const geo = new THREE.PlaneGeometry(ext * 2, ext * 2).rotateX(-Math.PI / 2);
    const m = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: ruins ? 0.9 : 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const mesh = new THREE.Mesh(geo, m); mesh.position.y = 0.006; mesh.receiveShadow = true; this.group.add(mesh); this.disposables.push(geo, m, tex);
  }

  _decor(world, T, ruins) {
    const G = this.group, std = (color, o) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...o });
    const far = [], glow = spriteTex('glow');
    if (ruins) {
      const trunkM = std(0x8a6a48), leafM = new THREE.MeshStandardMaterial({ color: 0x6fa13f, alphaMap: spriteTex('frond', 256), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 });
      const trunks = [], leaves = [];
      for (const d of world.decor) {
        if (d.t === 'palm') {
          const s = d.s || 1, H = 6.5 * s, lean = 0.9 * s; let px = d.x, pz = d.z;
          for (let i = 0; i < 7; i++) { const t = i / 7, y = H * t, g = new THREE.CylinderGeometry(0.16 * s * (1 - t * 0.35), 0.2 * s * (1 - t * 0.3), H / 7 + 0.05, 8); const ox = Math.sin(d.r) * lean * t * t, oz = Math.cos(d.r) * lean * t * t; g.translate(d.x + ox, y + H / 14, d.z + oz); trunks.push(g); px = d.x + ox; pz = d.z + oz; }
          for (let i = 0; i < 11; i++) {
            const g = new THREE.PlaneGeometry(1.15 * s, 3.6 * s, 2, 7), p = g.attributes.position, a = i / 11 * Math.PI * 2 + d.r, droop = 0.55 + (i % 3) * 0.2;
            for (let v = 0; v < p.count; v++) { const t = (p.getY(v) + 1.8 * s) / (3.6 * s); p.setXYZ(v, p.getX(v), Math.sin(t * 1.9) * 1.1 * s - t * t * droop * 2.2 * s + Math.abs(p.getX(v)) * -0.35, -t * 3.1 * s); }
            g.computeVertexNormals(); g.rotateY(a); g.translate(px, H + 0.1, pz); leaves.push(g);
          }
        } else if (d.t === 'torch') {
          const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.14, 0.22, 10), std(0x3a2a1c, { metalness: 0.6, roughness: 0.5 })); bowl.position.set(d.x, d.y + 0.11, d.z); bowl.castShadow = true; G.add(bowl);
          const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffa040, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); f.position.set(d.x, d.y + 0.5, d.z); G.add(f);
          const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xff7a20, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.35 })); h.position.copy(f.position); G.add(h);
          this.flames.push({ f, h, ph: d.x * 3.1 + d.z * 1.7 });
        } else if (d.t === 'pyramid') { const g = new THREE.ConeGeometry(d.s, d.s * 0.72, 4).rotateY(Math.PI / 4).translate(d.x, d.s * 0.36 - 2, d.z); far.push(g); }
      }
      if (trunks.length) { const m = new THREE.Mesh(mergeGeometries(trunks), trunkM); m.castShadow = true; G.add(m); const l = new THREE.Mesh(mergeGeometries(leaves), leafM); l.castShadow = true; G.add(l); }
      const dunes = [], hN = fbm(64, 5, 4, 3);
      for (let i = 0; i < 22; i++) { const a = i / 22 * Math.PI * 2 + hN[i] * 0.4, r = 62 + hN[i * 7] * 90, s = 26 + hN[i * 13] * 44; dunes.push(new THREE.SphereGeometry(1, 14, 8).scale(s, 5 + hN[i * 3] * 9, s * (0.5 + hN[i * 5] * 0.5)).rotateY(a * 1.7).translate(Math.cos(a) * r, -1.2, Math.sin(a) * r)); }
      const dm = new THREE.Mesh(mergeGeometries(dunes), std(0xd9b27c, { roughness: 1 })); dm.receiveShadow = true; G.add(dm);
      if (far.length) G.add(new THREE.Mesh(mergeGeometries(far), std(0xc79a62, { roughness: 1, flatShading: true })));
    } else {
      const stacks = [], cols = [0xc8452e, 0x2f6fb0, 0x3f8f5a, 0xd9a23a, 0xe0e0e0, 0x7a4bb0, 0x2d8f95], hs = fbm(64, 9, 8, 2);
      let n = 0; const tm = new THREE.Color();
      for (let i = 0; i < 90; i++) {
        const side = i % 4, t = (hs[i * 3] - 0.5) * 2.4, off = 34 + hs[i * 7 + 1] * 60, x = side < 2 ? t * 70 : (side === 2 ? -1 : 1) * off * 1.2, z = side < 2 ? (side ? 1 : -1) * off : t * 70, high = 1 + Math.floor(hs[i * 5 + 2] * 3.4);
        for (let k = 0; k < high; k++) { const g = finish(boxG(x - (side < 2 ? 3.05 : 1.25), k * 2.6, z - (side < 2 ? 1.25 : 3.05), x + (side < 2 ? 3.05 : 1.25), k * 2.6 + 2.6, z + (side < 2 ? 1.25 : 3.05)), 1.6, tm.set(cols[(i + k * 3) % cols.length]), -9, 'side'); stacks.push(g); n++; }
      }
      const sm = new THREE.Mesh(mergeGeometries(stacks), patchAO(new THREE.MeshStandardMaterial({ map: T.metal.map, normalMap: T.metal.normalMap, vertexColors: true, roughness: 0.55, metalness: 0.5 }))); sm.castShadow = false; G.add(sm);
      const steel = [], lamp = [];
      for (const d of world.decor) {
        if (d.t === 'pole') { steel.push(new THREE.CylinderGeometry(0.07, 0.1, 7.5, 8).translate(d.x, 3.75, d.z), boxG(d.x - 0.08, 7.4, d.z - 0.08, d.x + 0.08, 7.55, d.z + 0.08)); const dirx = -Math.sign(d.x) * (Math.abs(d.x) > 24 ? 1 : 0), dirz = -Math.sign(d.z) * (Math.abs(d.x) > 24 ? 0 : 1); steel.push(boxG(d.x + Math.min(0, dirx * 1.4) - 0.05, 7.45, d.z + Math.min(0, dirz * 1.4) - 0.05, d.x + Math.max(0, dirx * 1.4) + 0.05, 7.55, d.z + Math.max(0, dirz * 1.4) + 0.05)); lamp.push(boxG(d.x + dirx * 1.4 - 0.3, 7.32, d.z + dirz * 1.4 - 0.3, d.x + dirx * 1.4 + 0.3, 7.44, d.z + dirz * 1.4 + 0.3)); }
        else if (d.t === 'crane') {
          const parts = [boxG(-7, 0, -1, -5.5, 30, 1), boxG(5.5, 0, -1, 7, 30, 1), boxG(-8, 30, -1.5, 8, 32.5, 1.5), boxG(-1.2, 32.5, -22, 1.2, 34.5, 30), boxG(-2, 28, 8, 2, 30.5, 12), boxG(-0.15, 14, 20, 0.15, 32.5, 20.3)];
          for (const g of parts) far.push(g.rotateY(d.r).translate(d.x, 0, d.z));
        }
      }
      if (steel.length) { const m = new THREE.Mesh(mergeGeometries(steel.map(g => g.index ? g.toNonIndexed() : g)), std(0x30353c, { metalness: 0.7, roughness: 0.5 })); m.castShadow = true; G.add(m); }
      if (lamp.length) G.add(new THREE.Mesh(mergeGeometries(lamp), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff1c8, emissiveIntensity: 2.2 })));
      if (far.length) G.add(new THREE.Mesh(mergeGeometries(far), std(0xd0902a, { roughness: 0.7, metalness: 0.3 })));
      const hall = [boxG(-110, 0, -110, -50, 16, -84), boxG(40, 0, 80, 120, 13, 104), boxG(92, 0, -40, 118, 18, 40)];
      G.add(new THREE.Mesh(mergeGeometries(hall), std(0x8d98a3, { metalness: 0.3, roughness: 0.7 })));
    }
  }

  update(t) { for (const fl of this.flames) { const k = 0.85 + Math.sin(t * 13 + fl.ph) * 0.1 + Math.sin(t * 29 + fl.ph * 2) * 0.08; fl.f.scale.set(0.7 * k, 1.1 * k, 1); fl.h.scale.setScalar(3.2 * k); } }
  dispose() { for (const d of this.disposables) d.dispose?.(); this.group.traverse(o => { if (o.isMesh || o.isSprite) { o.geometry?.dispose?.(); } }); }
}
