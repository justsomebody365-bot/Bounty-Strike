// Connection to the game: online (WebSocket to the authoritative server) or local (in-browser Hub for offline Practice).
import { PROTOCOL } from '../shared/data.js';
import { Hub, MemoryStore } from '../shared/hub.js';
import { DT } from '../shared/data.js';

const LS = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };

export class Net {
  constructor() {
    this.handlers = new Map();
    this.mode = 'none';           // 'online' | 'local' | 'none'
    this.status = 'idle';         // 'connecting' | 'open' | 'closed' | 'reconnecting'
    this.rtt = 0; this.wantOnline = false; this.retry = 0;
  }
  on(t, f) { (this.handlers.get(t) || this.handlers.set(t, []).get(t)).push(f); return () => this.off(t, f); }
  off(t, f) { const l = this.handlers.get(t); if (l) l.splice(l.indexOf(f) >>> 0, 1); }
  emit(t, m) { for (const f of this.handlers.get(t) || []) { try { f(m); } catch (e) { console.error('handler', t, e); } } for (const f of this.handlers.get('*') || []) f(m); }
  _recv(m) { if (m.t === 'P') { this.rtt = this.rtt ? this.rtt * 0.8 + (performance.now() - m.c) * 0.2 : performance.now() - m.c; return; } if (m.t === 'welcome') this._welcome(m); this.emit(m.t, m); }
  _welcome(m) { LS.set(this.tokenKey, m.token); }

  serverUrl(custom) {
    const baked = import.meta.env?.VITE_SERVER_URL; // set at build time for native (Capacitor) builds
    if (!custom && baked) custom = baked;
    if (custom) { let u = custom.trim().replace(/\/$/, ''); if (!/^wss?:\/\//.test(u)) u = u.replace(/^http/, 'ws'); if (!/^wss?:\/\//.test(u)) u = 'wss://' + u; return u.endsWith('/ws') ? u : u + '/ws'; }
    if (location.protocol === 'file:' || location.hostname.endsWith('claudeusercontent.com') || location.hostname.endsWith('claude.ai')) return null;
    return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
  }

  /** Try to connect online; resolves true on welcome, false on failure. */
  connectOnline(url, name) {
    this.closeLocal();
    this.mode = 'online'; this.url = url; this.name = name; this.wantOnline = true;
    this.tokenKey = 'bs_token_' + url;
    return new Promise(resolve => {
      let done = false;
      const finish = ok => { if (!done) { done = true; resolve(ok); } };
      this._open(finish);
      setTimeout(() => finish(false), 6000);
    });
  }
  _open(onWelcome) {
    this.status = 'connecting'; this.emit('net', { status: this.status });
    let ws;
    try { ws = new WebSocket(this.url); } catch { this.status = 'closed'; this.emit('net', { status: 'closed' }); onWelcome?.(false); return; }
    this.ws = ws;
    ws.onopen = () => { this.retry = 0; this.send({ t: 'hello', v: PROTOCOL, token: LS.get(this.tokenKey) || undefined, name: this.name }); };
    ws.onmessage = ev => { let m; try { m = JSON.parse(ev.data); } catch { return; } if (m.t === 'welcome') { this.status = 'open'; this.emit('net', { status: 'open' }); onWelcome?.(true); onWelcome = null; } this._recv(m); };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.status = 'closed'; this.emit('net', { status: 'closed', code: ev.code });
      onWelcome?.(false); onWelcome = null;
      if (this.wantOnline && ev.code !== 4000) {
        this.retry++;
        const wait = Math.min(8000, 500 * 2 ** Math.min(4, this.retry));
        this.status = 'reconnecting'; this.emit('net', { status: 'reconnecting', wait });
        clearTimeout(this.rt); this.rt = setTimeout(() => this.wantOnline && this._open(), wait);
      }
    };
    ws.onerror = () => {};
    clearInterval(this.pingIv);
    this.pingIv = setInterval(() => this.send({ t: 'P', c: performance.now() }), 2000);
  }
  disconnectOnline() { this.wantOnline = false; clearTimeout(this.rt); clearInterval(this.pingIv); if (this.ws) { const w = this.ws; this.ws = null; w.close(); } }

  /** Offline: run the same Hub in the browser. */
  connectLocal(name) {
    this.disconnectOnline();
    this.mode = 'local'; this.tokenKey = 'bs_token_local';
    const store = new MemoryStore(s => { clearTimeout(this.saveT); this.saveT = setTimeout(() => { LS.set('bs_local_store', JSON.stringify(s.toJSON())); }, 500); });
    try { store.load(JSON.parse(LS.get('bs_local_store') || 'null')); } catch {}
    this.hub = new Hub({ store, online: false, log: () => {} });
    this.client = { cid: 1, send: s => { const m = JSON.parse(s); queueMicrotask(() => this._recv(m)); }, close() {} };
    this.hub.connect(this.client);
    let acc = 0, last = performance.now();
    clearInterval(this.localIv);
    this.localIv = setInterval(() => {
      const now = performance.now(); acc += (now - last) / 1000; last = now;
      if (acc > 0.25) acc = 0.25;
      while (acc >= DT) { this.hub.tick(); acc -= DT; }
    }, 16);
    this.status = 'open'; this.emit('net', { status: 'open' });
    return new Promise(res => { const off = this.on('welcome', () => { off(); res(true); }); this.send({ t: 'hello', v: PROTOCOL, token: LS.get(this.tokenKey) || undefined, name }); });
  }
  closeLocal() { clearInterval(this.localIv); this.hub = null; }

  send(m) {
    if (this.mode === 'local' && this.hub) { this.hub.message(this.client, m); return; }
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m));
  }
}
