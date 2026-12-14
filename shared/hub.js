// Hub: routes client messages to profiles, rooms and matchmaking.
// Used by the Node server (many WebSocket clients, file store) and by the browser's offline Practice server (one client, localStorage).
import { Room } from './room.js';
import { DT, PROTOCOL } from './data.js';
import { newProfile, migrateProfile, selfProfile, publicProfile, setName, equip, buy, claimDaily, grantMatch, leaderboardValue } from './progression.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CMDS = new Set(['in', 'ready', 'set', 'team', 'buy', 'addbot', 'rmbot', 'kick', 'start', 'loaded', 'rematch', 'tolobby', 'pause']);

export class Hub {
  /** opts: {store, log, online:boolean, random?:()=>number} */
  constructor(opts) {
    this.store = opts.store;
    this.log = opts.log || (() => {});
    this.online = opts.online;
    this.random = opts.random || Math.random;
    this.clients = new Map();     // client.cid -> client
    this.byProfile = new Map();   // profile id -> client
    this.session = new Map();     // profile id -> room code
    this.rooms = new Map();
    this.queue = [];              // matchmaking [{pid, since}]
    this.clock = 0;
    this.lbCache = new Map();
    this.stats = { matches: 0, connections: 0 };
  }

  code() {
    for (;;) {
      let c = ''; for (let i = 0; i < 5; i++) c += CODE_ALPHABET[Math.floor(this.random() * CODE_ALPHABET.length)];
      if (!this.rooms.has(c)) return c;
    }
  }

  send(client, msg) { try { client.send(typeof msg === 'string' ? msg : JSON.stringify(msg)); } catch (e) { /* closed */ } }
  sendTo(pid, msg) { const c = this.byProfile.get(pid); if (c) this.send(c, msg); }
  err(client, msg, code) { this.send(client, { t: 'error', msg, code }); }

  connect(client) { this.clients.set(client.cid, client); this.stats.connections++; }

  disconnect(client) {
    this.clients.delete(client.cid);
    const pid = client.pid; if (!pid) return;
    if (this.byProfile.get(pid) !== client) return; // replaced by a newer connection
    this.byProfile.delete(pid);
    this.queue = this.queue.filter(q => q.pid !== pid);
    const code = this.session.get(pid);
    const room = code && this.rooms.get(code);
    if (room) room.disconnect(pid);
  }

  async message(client, m) {
    if (!m || typeof m.t !== 'string') return;
    if (m.t === 'hello') return this._hello(client, m);
    if (m.t === 'P') return this.send(client, { t: 'P', c: m.c, st: Date.now() });
    const pid = client.pid;
    if (!pid) return this.err(client, 'Say hello first.');
    if (ROOM_CMDS.has(m.t)) { // hot path (inputs): synchronous, keeps ordering
      const room = this.rooms.get(this.session.get(pid));
      if (room) room.handle(pid, m);
      return;
    }
    const prof = await this.store.get(pid);
    if (!prof) return this.err(client, 'Profile missing.');
    switch (m.t) {
      case 'prof.get': return this._sendProfile(client, prof);
      case 'prof.name': { const e = setName(prof, m.name); if (e) return this.err(client, e); await this.store.save(prof); return this._sendProfile(client, prof); }
      case 'prof.equip': { const e = equip(prof, m.slot, m.id); if (e) return this.err(client, e); await this.store.save(prof); this._lookToRoom(prof); return this._sendProfile(client, prof); }
      case 'prof.buy': { const e = buy(prof, m.slot, m.id); if (e) return this.err(client, e); equip(prof, m.slot, m.id); await this.store.save(prof); this.send(client, { t: 'toast', msg: 'Unlocked!', kind: 'unlock' }); this._lookToRoom(prof); return this._sendProfile(client, prof); }
      case 'prof.claim': { const r = claimDaily(prof, m.id); if (r.err) return this.err(client, r.err); await this.store.save(prof); this.send(client, { t: 'claimed', id: m.id, ...r }); return this._sendProfile(client, prof); }
      case 'lb': return this.send(client, { t: 'lb', cat: m.cat, scope: m.scope, rows: await this._leaderboard(prof, m.cat, m.scope), online: this.online });
      case 'room.create': return this._createRoom(client, prof, m.mode === 'practice' || !this.online ? 'practice' : 'private');
      case 'room.join': return this._joinRoom(client, prof, String(m.code || '').toUpperCase().trim());
      case 'room.leave': return this._leaveRoom(pid);
      case 'mm.join': return this._queue(client, prof);
      case 'mm.leave': this.queue = this.queue.filter(q => q.pid !== pid); return this.send(client, { t: 'mm', status: 'idle' });
    }
  }

  async _hello(client, m) {
    if (m.v !== PROTOCOL) return this.err(client, 'Your game version is out of date. Please refresh.', 'version');
    let prof = m.token ? await this.store.byToken(m.token) : null;
    let token = m.token;
    if (!prof) { const created = await this.store.create(m.name); prof = created.profile; token = created.token; }
    migrateProfile(prof);
    client.pid = prof.id;
    const old = this.byProfile.get(prof.id);
    if (old && old !== client) { this.send(old, { t: 'error', msg: 'Signed in on another device.', code: 'replaced' }); old.pid = null; old.close?.(); }
    this.byProfile.set(prof.id, client);
    await this.store.save(prof);
    this.send(client, { t: 'welcome', token, profile: selfProfile(prof), online: this.online, serverTime: Date.now() });
    // Resume an active room
    const code = this.session.get(prof.id);
    const room = code && this.rooms.get(code);
    if (room && room.get(prof.id) && !room.get(prof.id).left) {
      room.reconnect(prof.id);
      this.send(client, { t: 'toast', msg: 'Reconnected to your match.' });
    } else if (code) this.session.delete(prof.id);
  }

  _sendProfile(client, prof) { this.send(client, { t: 'profile', profile: selfProfile(prof) }); }
  _lookToRoom(prof) { const room = this.rooms.get(this.session.get(prof.id)); if (room?.state === 'lobby') room.setLook(prof.id, prof.look); }

  _makeRoom(mode) {
    const code = this.code();
    const room = new Room({
      code, mode,
      send: (pid, msg) => this.sendTo(pid, msg),
      onMatchEnd: (room, results) => this._rewards(room, results),
      log: this.log,
    });
    this.rooms.set(code, room);
    return room;
  }

  async _createRoom(client, prof, mode) {
    this._leaveRoom(prof.id);
    this.queue = this.queue.filter(q => q.pid !== prof.id);
    const room = this._makeRoom(mode);
    this.session.set(prof.id, room.code);
    room.join({ id: prof.id, name: prof.name, profile: publicProfile(prof) });
    if (mode === 'practice') { room.addBot(); room.addBot(); room.addBot(); }
    this.log('room_create', room.code, mode, prof.name);
  }

  async _joinRoom(client, prof, code) {
    const room = this.rooms.get(code);
    if (!room || room.closed) return this.err(client, `No room with code ${code}.`, 'noroom');
    if (room.mode === 'practice') return this.err(client, 'That is a private practice room.', 'noroom');
    if (this.session.get(prof.id) !== code) this._leaveRoom(prof.id);
    this.queue = this.queue.filter(q => q.pid !== prof.id);
    const e = room.join({ id: prof.id, name: prof.name, profile: publicProfile(prof) });
    if (e) return this.err(client, e, 'joinfail');
    this.session.set(prof.id, code);
  }

  _leaveRoom(pid) {
    const code = this.session.get(pid); if (!code) return;
    const room = this.rooms.get(code);
    if (room) room.leave(pid);
    this.session.delete(pid);
    this.sendTo(pid, { t: 'left' });
  }

  _queue(client, prof) {
    if (!this.online) return this.err(client, 'Public matchmaking needs the online server.', 'offline');
    this._leaveRoom(prof.id);
    if (!this.queue.some(q => q.pid === prof.id)) this.queue.push({ pid: prof.id, since: this.clock });
    this._mmStatus();
  }

  _mmStatus() {
    for (const q of this.queue) this.sendTo(q.pid, { t: 'mm', status: 'searching', waited: Math.floor(this.clock - q.since), queued: this.queue.length });
  }

  async _matchmake() {
    this.queue = this.queue.filter(q => this.byProfile.has(q.pid));
    if (!this.queue.length) return;
    const oldest = this.clock - this.queue[0].since;
    let take = 0;
    if (this.queue.length >= 6) take = 6;
    else if (this.queue.length >= 2 && oldest >= 10) take = this.queue.length;
    else if (oldest >= 20) take = this.queue.length;
    if (!take) return this._mmStatus();
    const group = this.queue.splice(0, take);
    const room = this._makeRoom('public');
    for (const g of group) {
      const prof = await this.store.get(g.pid); if (!prof) continue;
      room.join({ id: prof.id, name: prof.name, profile: publicProfile(prof) });
      this.session.set(prof.id, room.code);
      this.sendTo(prof.id, { t: 'mm', status: 'found', code: room.code });
    }
    while (room.players.length < 4) room.addBot();
    this.log('mm_match', room.code, group.length, 'humans');
  }

  async _rewards(room, results) {
    this.stats.matches++;
    const humans = results.players.filter(r => !r.isBot);
    const inRoom = new Set(room.players.filter(p => !p.isBot && !p.left).map(p => p.id));
    const out = {};
    for (const r of humans) {
      if (!inRoom.has(r.id)) continue;
      const prof = await this.store.get(r.id); if (!prof) continue;
      out[r.id] = grantMatch(prof, r, { mode: room.mode, humans: humans.length, win: results.winners.includes(r.id), gm: results.gm, companions: humans.filter(h => h.id !== r.id).map(h => ({ id: h.id, name: h.name })) });
      await this.store.save(prof);
      this.sendTo(r.id, { t: 'profile', profile: selfProfile(prof) });
      const rp = room.get(r.id); if (rp) { rp.level = prof.level; rp.wins = prof.stats.wins; }
    }
    this.lbCache.clear();
    return out;
  }

  async _leaderboard(prof, cat, scope) {
    if (!['wins', 'kills', 'level'].includes(cat)) cat = 'wins';
    const key = cat;
    let rows = this.lbCache.get(key);
    if (!rows || this.clock - rows.at > 15) {
      const all = [];
      for (const p of await this.store.all()) all.push({ id: p.id, name: p.name, level: p.level, value: leaderboardValue(p, cat), look: p.look });
      all.sort((a, b) => b.value - a.value);
      all.forEach((r, i) => { r.pos = i + 1; });
      rows = { at: this.clock, list: all };
      this.lbCache.set(key, rows);
    }
    let list = rows.list;
    if (scope === 'companions') {
      const ids = new Set([prof.id, ...Object.keys(prof.companions || {})]);
      list = list.filter(r => ids.has(r.id));
    }
    const top = list.slice(0, 50).map(r => ({ ...r, me: r.id === prof.id }));
    const mine = list.find(r => r.id === prof.id);
    if (mine && !top.some(r => r.me)) top.push({ ...mine, me: true });
    return top;
  }

  tick() {
    this.clock += DT;
    for (const [code, room] of this.rooms) {
      room.update();
      if (room.closed) {
        this.rooms.delete(code);
        for (const p of room.players) if (this.session.get(p.id) === code) this.session.delete(p.id);
        this.log('room_close', code);
      }
    }
    if (Math.floor(this.clock / DT) % 20 === 0) this._matchmake();
  }

  status() {
    let players = 0, matches = 0;
    for (const r of this.rooms.values()) { players += r.humans().filter(p => p.connected).length; if (r.state === 'match') matches++; }
    return { rooms: this.rooms.size, inMatch: matches, playersInRooms: players, connected: this.byProfile.size, queue: this.queue.length, matchesPlayed: this.stats.matches };
  }
}

/** Simple in-memory store (used by the browser with localStorage persistence, and by tests). */
export class MemoryStore {
  constructor(persist) { this.profiles = new Map(); this.tokens = new Map(); this.persist = persist || null; }
  async byToken(t) { const id = this.tokens.get(t); return id ? this.profiles.get(id) : null; }
  async get(id) { return this.profiles.get(id) || null; }
  async create(name) {
    const id = 'p_' + Math.random().toString(36).slice(2, 12);
    const token = Array.from({ length: 4 }, () => Math.random().toString(36).slice(2)).join('');
    const p = newProfile(id, 'Agent ' + Math.floor(100 + Math.random() * 900));
    if (name) setName(p, name);
    this.profiles.set(id, p); this.tokens.set(token, id);
    return { token, profile: p };
  }
  async save(p) { this.profiles.set(p.id, p); this.persist?.(this); }
  async all() { return [...this.profiles.values()]; }
  toJSON() { return { profiles: [...this.profiles.values()], tokens: [...this.tokens.entries()] }; }
  load(data) { if (!data) return; for (const p of data.profiles || []) this.profiles.set(p.id, p); for (const [t, id] of data.tokens || []) this.tokens.set(t, id); }
}
