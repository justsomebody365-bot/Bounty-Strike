// Procedural audio: every sound is synthesized at runtime (gunshots, impacts, UI, music) — no audio files.
const MODES = {
  dorian: [0, 2, 3, 5, 7, 9, 10], phrygian: [0, 1, 3, 5, 7, 8, 10], aeolian: [0, 2, 3, 5, 7, 8, 10], minor: [0, 2, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11], major: [0, 2, 4, 5, 7, 9, 11], pent: [0, 2, 4, 7, 9, 12, 14],
};
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);

export class Audio {
  constructor(settings) {
    this.settings = settings;
    this.ctx = null; this.started = false;
    this.intensity = 0; this.targetIntensity = 0;
    this.theme = null; this.listener = { x: 0, z: 0, yaw: 0 };
    this.plucks = new Map();
    this.combo = 0; this.comboT = 0;
  }

  start() {
    if (this.started) { this.ctx?.resume?.(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    this.ctx = new AC({ latencyHint: 'interactive' });
    const c = this.ctx;
    this.comp = c.createDynamicsCompressor(); this.comp.threshold.value = -14; this.comp.ratio.value = 4; this.comp.connect(c.destination);
    this.master = c.createGain(); this.master.connect(this.comp);
    this.music = c.createGain(); this.music.connect(this.master);
    this.sfx = c.createGain(); this.sfx.connect(this.master);
    this.amb = c.createGain(); this.amb.connect(this.master);
    // shared reverb (synthetic impulse) for space
    this.verb = c.createConvolver(); this.verb.buffer = this._impulse(2.6, 2.2);
    this.verbGain = c.createGain(); this.verbGain.gain.value = 0.32; this.verb.connect(this.verbGain); this.verbGain.connect(this.master);
    this.noiseBuf = this._noiseBuf(2);
    this.applyVolumes();
    this.started = true;
    this._sched = setInterval(() => this._schedule(), 90);
    this.nextNote = c.currentTime + 0.1; this.step = 0; this.bar = 0;
    if (this.pendingTheme) this.setTheme(...this.pendingTheme);
  }
  applyVolumes() {
    if (!this.ctx) return;
    const s = this.settings, t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(s.get('master'), t, 0.05);
    this.music.gain.setTargetAtTime(s.get('music') * 0.42, t, 0.05);
    this.sfx.gain.setTargetAtTime(s.get('sfx') * 0.9, t, 0.05);
    this.amb.gain.setTargetAtTime(s.get('ambience') * 0.5, t, 0.05);
  }
  suspend() { this.ctx?.suspend(); }
  resume() { this.ctx?.resume(); }

  _noiseBuf(sec) { const c = this.ctx, b = c.createBuffer(1, c.sampleRate * sec, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b; }
  _impulse(sec, decay) {
    const c = this.ctx, len = c.sampleRate * sec, b = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay); }
    return b;
  }
  _pluckBuf(freq) {
    const key = Math.round(freq);
    if (this.plucks.has(key)) return this.plucks.get(key);
    const c = this.ctx, sr = c.sampleRate, len = Math.floor(sr * 1.6), b = c.createBuffer(1, len, sr), d = b.getChannelData(0);
    const N = Math.max(2, Math.floor(sr / freq)); const ring = new Float32Array(N);
    for (let i = 0; i < N; i++) ring[i] = Math.random() * 2 - 1;
    let idx = 0;
    for (let i = 0; i < len; i++) { const a = ring[idx], bb = ring[(idx + 1) % N]; const v = (a + bb) * 0.5 * 0.996; d[i] = a; ring[idx] = v; idx = (idx + 1) % N; }
    this.plucks.set(key, b); return b;
  }

  // ---------------------------------------------------------------- primitives
  _out(pos, vol = 1, bus) {
    const c = this.ctx, g = c.createGain(); g.gain.value = vol;
    let node = g;
    if (pos) {
      const dx = pos.x - this.listener.x, dz = pos.z - this.listener.z, d = Math.hypot(dx, dz);
      const att = 1 / (1 + Math.max(0, d - 3) * 0.085);
      g.gain.value = vol * att;
      if (c.createStereoPanner) { const p = c.createStereoPanner(), y = this.listener.yaw; p.pan.value = Math.max(-0.85, Math.min(0.85, (dx * Math.cos(y) - dz * Math.sin(y)) / Math.max(d, 0.001) * Math.min(1, d / 3))); g.connect(p); node = p; }
      if (d > 80) return null;
    }
    node.connect(bus || this.sfx);
    return g;
  }
  tone(freq, dur, { type = 'sine', vol = 0.3, attack = 0.005, freqEnd = null, pos = null, bus = null, verb = 0, delay = 0, filter = null } = {}) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + delay;
    const out = this._out(pos, 1, bus); if (!out) return;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let src = o;
    if (filter) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = filter; o.connect(f); src = f; }
    src.connect(g); g.connect(out);
    if (verb) { const vg = c.createGain(); vg.gain.value = verb; g.connect(vg); vg.connect(this.verb); }
    o.start(t); o.stop(t + dur + 0.05);
  }
  noise(dur, { vol = 0.3, type = 'bandpass', freq = 1200, freqEnd = null, q = 1, attack = 0.005, pos = null, bus = null, verb = 0, delay = 0 } = {}) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + delay;
    const out = this._out(pos, 1, bus); if (!out) return;
    const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(out);
    if (verb) { const vg = c.createGain(); vg.gain.value = verb; g.connect(vg); vg.connect(this.verb); }
    s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  pluck(freq, { vol = 0.35, pos = null, bus = null, verb = 0.3, delay = 0, dur = 1.4 } = {}) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + delay;
    const out = this._out(pos, 1, bus); if (!out) return;
    const s = c.createBufferSource(); s.buffer = this._pluckBuf(freq);
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 3200;
    s.connect(f); f.connect(g); g.connect(out);
    if (verb) { const vg = c.createGain(); vg.gain.value = verb; g.connect(vg); vg.connect(this.verb); }
    s.start(t); s.stop(t + dur);
  }

  // ---------------------------------------------------------------- named SFX
  play(name, o = {}) {
    if (!this.ctx) return;
    const pos = o.pos || null, far = pos ? 0.8 : 1;
    switch (name) {
      case 'click': this.tone(520, 0.05, { type: 'square', vol: 0.05, filter: 2400 }); break;
      case 'back': this.tone(420, 0.08, { type: 'square', vol: 0.05, filter: 1800, freqEnd: 260 }); break;
      case 'confirm': this.tone(440, 0.09, { type: 'square', vol: 0.06, filter: 2600 }); this.tone(660, 0.14, { type: 'square', vol: 0.06, filter: 2600, delay: 0.07 }); break;
      case 'error': this.tone(180, 0.18, { type: 'square', vol: 0.06, filter: 900, freqEnd: 130 }); break;
      case 'shot': {
        const G = [ // [noise dur, type, f0, f1, vol, thump f0, thump f1, thump dur, tail]
          [0.09, 'bandpass', 1900, 600, 0.5, 230, 70, 0.08, 0.1], [0.06, 'bandpass', 2500, 900, 0.38, 270, 90, 0.05, 0.06], [0.3, 'lowpass', 2400, 180, 0.75, 120, 40, 0.22, 0.3], [0.1, 'bandpass', 1500, 480, 0.55, 185, 60, 0.1, 0.16],
          [0.38, 'lowpass', 3200, 140, 0.85, 140, 34, 0.32, 0.5], [0.09, 'bandpass', 1050, 380, 0.55, 150, 52, 0.09, 0.14], [0.55, 'bandpass', 380, 1700, 0.42, 95, 48, 0.3, 0.2], [0.3, 'highpass', 2600, 900, 0.3, 60, 40, 0.3, 0.4]][o.w ?? 0];
        const v = far * (0.9 + Math.random() * 0.2);
        this.noise(G[0], { vol: G[4] * v, type: G[1], freq: G[2] * (0.94 + Math.random() * 0.12), freqEnd: G[3], q: 0.9, pos, attack: 0.002 });
        this.tone(G[5], G[7], { type: 'sine', vol: 0.4 * v, freqEnd: G[6], pos, attack: 0.002 });
        if (G[8] > 0.12) this.noise(G[8] + 0.2, { vol: 0.12 * v, type: 'lowpass', freq: 900, freqEnd: 150, pos, delay: 0.03, verb: 0.3 });
        if (o.w === 7) this.tone(1900, 0.34, { type: 'sawtooth', vol: 0.16 * v, freqEnd: 110, filter: 4200, pos });
        break;
      }
      case 'reload': { const v = o.quiet ? 0.07 : 0.16; this.noise(0.03, { vol: v, type: 'highpass', freq: 2600, pos }); this.noise(0.04, { vol: v, type: 'bandpass', freq: 1400, q: 3, pos, delay: 0.22 }); this.tone(900, 0.03, { type: 'square', vol: v * 0.3, filter: 2000, pos, delay: 0.42 }); break; }
      case 'empty': this.tone(1200, 0.02, { type: 'square', vol: 0.06, filter: 2400 }); break;
      case 'switch': this.noise(0.05, { vol: 0.12, type: 'bandpass', freq: 900, q: 2 }); this.tone(600, 0.03, { type: 'square', vol: 0.04, filter: 1800, delay: 0.06 }); break;
      case 'hitmark': this.tone(1500, 0.045, { type: 'triangle', vol: 0.2, freqEnd: 1100 }); break;
      case 'headshot': this.tone(2100, 0.07, { type: 'triangle', vol: 0.22 }); this.tone(2800, 0.16, { type: 'sine', vol: 0.16, delay: 0.03 }); break;
      case 'kill': this.tone(660, 0.08, { type: 'triangle', vol: 0.2 }); this.tone(990, 0.2, { type: 'triangle', vol: 0.2, delay: 0.07 }); break;
      case 'streak': [0, 4, 7, 12].forEach((n, i) => this.tone(mtof(69 + n), 0.22, { type: 'sawtooth', vol: 0.07, filter: 2600, delay: 0.12 + i * 0.07 })); break;
      case 'hurt': this.noise(0.12, { vol: 0.3, type: 'lowpass', freq: 700 }); this.tone(120, 0.14, { type: 'sine', vol: 0.3, freqEnd: 60 }); break;
      case 'death': this.tone(280, 0.4, { type: 'sawtooth', vol: 0.1 * far, freqEnd: 70, filter: 900, pos }); this.noise(0.25, { vol: 0.16 * far, type: 'lowpass', freq: 500, pos }); break;
      case 'spawn': this.tone(330, 0.3, { type: 'triangle', vol: 0.12, freqEnd: 880 }); break;
      case 'jump': this.noise(0.07, { vol: 0.06, type: 'bandpass', freq: 500, q: 1 }); break;
      case 'land': this.noise(0.09, { vol: 0.16, type: 'lowpass', freq: 400 }); this.tone(90, 0.08, { vol: 0.14, freqEnd: 50 }); break;
      case 'step': this.noise(0.035, { vol: 0.045, type: 'lowpass', freq: 700 + Math.random() * 300 }); break;
      case 'explode': this.noise(0.9, { vol: 0.9, type: 'lowpass', freq: 1400, freqEnd: 50, pos, verb: 0.4, attack: 0.003 }); this.tone(70, 0.6, { vol: 0.6, freqEnd: 28, pos }); this.noise(0.25, { vol: 0.3, type: 'highpass', freq: 1800, pos }); break;
      case 'cash': [0, 7, 12].forEach((n, i) => this.tone(mtof(84 + n), 0.12, { type: 'square', vol: 0.05, filter: 5000, delay: i * 0.05, pos })); break;
      case 'heal': [0, 4, 7].forEach((n, i) => this.tone(mtof(72 + n), 0.18, { type: 'sine', vol: 0.12, delay: i * 0.06, pos })); break;
      case 'buy': this.noise(0.05, { vol: 0.14, type: 'bandpass', freq: 2200, q: 2 }); this.tone(mtof(88), 0.09, { type: 'square', vol: 0.05, filter: 5000, delay: 0.06 }); this.tone(mtof(93), 0.22, { type: 'square', vol: 0.05, filter: 5000, delay: 0.13 }); break;
      case 'helm': this.tone(2400, 0.25, { type: 'triangle', vol: 0.14, freqEnd: 1800, pos }); this.noise(0.05, { vol: 0.2, type: 'highpass', freq: 3000, pos }); break;
      case 'levelup': [0, 4, 7, 12].forEach((n, i) => this.tone(mtof(72 + n), 0.2, { type: 'square', vol: 0.06, filter: 3000, delay: i * 0.08 })); break;
      case 'beep': this.tone(o.high ? 1046 : 660, o.high ? 0.4 : 0.14, { type: 'square', vol: 0.08, filter: 2600 }); break;
      case 'victory': [0, 4, 7, 12, 7, 12, 16].forEach((n, i) => this.tone(mtof(64 + n), 0.3, { type: 'sawtooth', vol: 0.07, filter: 3000, delay: i * 0.12 })); break;
      case 'defeat': [7, 3, 0, -5].forEach((n, i) => this.tone(mtof(57 + n), 0.4, { type: 'triangle', vol: 0.12, delay: i * 0.2 })); break;
    }
  }

  // ---------------------------------------------------------------- music
  /** theme: 'menu'|'campfire'|'reach'|'finale'|'results'|null; biome music params {root, mode} */
  setTheme(theme, params = {}) {
    if (!this.ctx) { this.pendingTheme = [theme, params]; return; }
    if (this.theme === theme && this.params?.root === params.root) return;
    this.theme = theme; this.params = params; this.bar = 0; this.step = 0;
    this._setAmbience(params.ambience || null);
  }
  setIntensity(v) { this.targetIntensity = Math.max(0, Math.min(1, v)); }

  _schedule() {
    if (!this.ctx || !this.theme) return;
    const c = this.ctx;
    this.intensity += (this.targetIntensity - this.intensity) * 0.06;
    const th = this.theme;
    const bpm = th === 'menu' ? 92 : 112;
    const spb = 60 / bpm / 4; // 16ths
    while (this.nextNote < c.currentTime + 0.3) {
      this._note(this.step, this.nextNote, spb);
      this.nextNote += spb; this.step++;
      if (this.step % 16 === 0) this.bar++;
    }
  }
  _note(step, t, spb) {
    // dark synth pulse in a minor key: i – VI – III – VII. The match theme adds drums.
    const th = this.theme, s16 = step % 16, delay = Math.max(0, t - this.ctx.currentTime);
    const root = this.params.root || 57, bus = this.music, menu = th === 'menu';
    const prog = [[0, 3, 7], [-4, 0, 3], [3, 7, 10], [-2, 2, 5]], ch = prog[Math.floor(this.bar / 2) % 4];
    if (s16 % 2 === 0) this.tone(mtof(root - 24 + ch[0]), spb * 1.6, { type: 'sawtooth', vol: s16 % 4 === 0 ? 0.11 : 0.06, bus, delay, filter: menu ? 380 : 520 });
    if (s16 === 0) for (const n of ch) this.tone(mtof(root + n), spb * 15, { type: 'triangle', vol: 0.03, bus, delay, attack: 0.4, verb: 0.3 });
    if (!menu) {
      if (s16 % 4 === 0) this.tone(110, 0.13, { type: 'sine', vol: 0.2, freqEnd: 42, bus, delay });
      if (s16 === 4 || s16 === 12) this.noise(0.11, { vol: 0.07, type: 'bandpass', freq: 1700, q: 0.8, bus, delay });
      if (s16 % 2 === 1) this.noise(0.03, { vol: 0.02, type: 'highpass', freq: 8000, bus, delay });
    } else if (s16 === 0 || s16 === 10) this.tone(90, 0.2, { type: 'sine', vol: 0.14, freqEnd: 40, bus, delay });
    const arp = [0, 1, 2, 1, 0, 2, 1, 2];
    if (s16 % 2 === 0 && (menu || this.bar % 4 >= 2)) this.pluck(mtof(root + 12 + ch[arp[(s16 / 2 + this.bar) % 8]]), { vol: menu ? 0.07 : 0.045, bus, verb: 0.35, delay, dur: 0.7 });
  }
  _setAmbience(kind) {
    if (this.ambNodes) { for (const n of this.ambNodes) { try { n.stop(); } catch {} } this.ambNodes = null; }
    clearInterval(this.ambTimer);
    if (!kind || !this.ctx) return;
    const c = this.ctx, nodes = [];
    const bed = (freq, type, vol, q = 0.7) => {
      const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
      const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = c.createGain(); g.gain.value = vol;
      const lfo = c.createOscillator(); lfo.frequency.value = 0.07 + Math.random() * 0.05; const lg = c.createGain(); lg.gain.value = vol * 0.5; lfo.connect(lg); lg.connect(g.gain); lfo.start();
      s.connect(f); f.connect(g); g.connect(this.amb); s.start(); nodes.push(s, lfo);
    };
    if (kind === 'wind') { bed(420, 'lowpass', 0.07); bed(1400, 'bandpass', 0.02, 0.5); }
    if (kind === 'glowmoss') { bed(500, 'lowpass', 0.12); this.ambTimer = setInterval(() => { if (Math.random() < 0.6) for (let i = 0; i < 3; i++) this.tone(4200 + Math.random() * 600, 0.04, { vol: 0.02, delay: i * 0.07, bus: this.amb }); }, 700); }
    if (kind === 'cinder') { bed(160, 'lowpass', 0.3); this.ambTimer = setInterval(() => { if (Math.random() < 0.4) this.noise(0.08, { vol: 0.05, freq: 3000, q: 3, bus: this.amb }); }, 500); }
    if (kind === 'drowned') { bed(700, 'lowpass', 0.08); this.ambTimer = setInterval(() => { if (Math.random() < 0.5) this.tone(1400 + Math.random() * 900, 0.15, { vol: 0.04, freqEnd: 600, bus: this.amb, verb: 0.8 }); }, 900); }
    if (kind === 'frost') { bed(900, 'bandpass', 0.18, 0.4); this.ambTimer = setInterval(() => { if (Math.random() < 0.35) this.pluck(mtof(84 + [0, 4, 7, 11][Math.floor(Math.random() * 4)]), { vol: 0.05, bus: this.amb, verb: 0.9, dur: 2 }); }, 1100); }
    if (kind === 'maw') { bed(120, 'lowpass', 0.22); const o = c.createOscillator(); o.frequency.value = 41; const g = c.createGain(); g.gain.value = 0.05; o.connect(g); g.connect(this.amb); o.start(); nodes.push(o); }
    if (kind === 'campfire') { bed(300, 'lowpass', 0.1); this.ambTimer = setInterval(() => { for (let i = 0; i < 2; i++) if (Math.random() < 0.7) this.noise(0.02 + Math.random() * 0.03, { vol: 0.06 + Math.random() * 0.06, type: 'highpass', freq: 1500, bus: this.amb, delay: Math.random() * 0.3 }); }, 300); }
    this.ambNodes = nodes;
  }
}
