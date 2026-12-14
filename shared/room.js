// A room = lobby + match + results. Transport-agnostic: the server (online) and the browser (offline Practice) both host it.
import { Match } from './game.js';
import { BotBrain } from './bots.js';
import { RNG } from './rng.js';
import { MAX_PLAYERS, BOT_NAMES, DT, OUTFITS, FINISHES, TRACERS, DEFAULT_LOOK, MODES, TEAMS, MAPS } from './data.js';
const SKILL = [0.22, 0.5, 0.8];

const LOBBY_GRACE = 25;     // seconds a disconnected player keeps their lobby slot
const EMPTY_CLOSE = 90;     // seconds a room survives with no connected humans
const PUBLIC_SELECT_TIME = 15;

export class Room {
  /**
   * opts: {code, mode:'private'|'public'|'practice', send(pid, msg), onMatchEnd(room, results) => rewards map | Promise, log}
   */
  constructor(opts) {
    this.code = opts.code;
    this.mode = opts.mode;
    this.send = opts.send;
    this.onMatchEnd = opts.onMatchEnd;
    this.log = opts.log || (() => {});
    this.players = [];
    this.settings = { gm: 'dm', teams: 'ffa', map: 'random', diff: 1 };
    this.state = 'lobby';
    this.hostId = null;
    this.brains = new Map();
    this.rng = new RNG((Math.random() * 2 ** 31) | 0);
    this.exp = null; this.results = null; this.rewards = null;
    this.rematch = new Set();
    this.rate = {};
    this.botTimers = [];
    this.emptyT = 0;
    this.closed = false;
    this.paused = false;
    this.selectT = this.mode === 'public' ? PUBLIC_SELECT_TIME : 0;
    this.matchCount = 0;
  }

  humans() { return this.players.filter(p => !p.isBot); }
  get(pid) { return this.players.find(p => p.id === pid); }
  freeSlot() { for (let s = 0; s < MAX_PLAYERS; s++) if (!this.players.some(p => p.slot === s)) return s; return -1; }
  /** Auto-balance teams; a player's own pick is kept when it is valid. */
  _teams() {
    const n = TEAMS[this.settings.teams].n;
    if (!n) { for (const p of this.players) p.team = -1; return; }
    const cnt = new Array(n).fill(0), list = this.players.slice().sort((a, b) => a.slot - b.slot);
    for (const p of list) if (p.pick != null && p.pick < n) { p.team = p.pick; cnt[p.team]++; }
    for (const p of list) if (!(p.pick != null && p.pick < n)) { let t = 0; for (let i = 1; i < n; i++) if (cnt[i] < cnt[t]) t = i; p.team = t; cnt[t]++; }
  }
  setLook(pid, look) { const p = this.get(pid); if (p && this.state === 'lobby') { p.look = { ...DEFAULT_LOOK, ...look }; this.broadcastRoom(); } }

  // ---------------------------------------------------------------- membership
  join(info) {
    if (this.closed) return 'This room has closed.';
    const existing = this.get(info.id);
    if (existing) { this.reconnect(info.id); return null; }
    if (this.state !== 'lobby') return 'That match has already started.';
    if (this.players.length >= MAX_PLAYERS) {
      const bot = this.players.find(p => p.isBot);
      if (!bot) return 'This room is full.';
      this._removePlayer(bot.id);
    }
    const prof = info.profile || {};
    const look = { ...DEFAULT_LOOK, ...(prof.look || {}) };
    const p = { team: -1, pick: null, id: info.id, name: info.name, slot: this.freeSlot(), ready: false, isBot: false, connected: true, discT: 0, level: prof.level || 1, wins: prof.wins || 0, look };
    this.players.push(p);
    if (!this.hostId || !this.get(this.hostId)) this.hostId = p.id;
    this.log('join', this.code, p.id, p.name);
    this._teams(); this.broadcastRoom();
    return null;
  }

  addBot() {
    if (this.players.length >= MAX_PLAYERS || this.state !== 'lobby') return false;
    const used = new Set(this.players.map(p => p.name));
    const name = this.rng.shuffle(BOT_NAMES.filter(n => !used.has(n)))[0] || 'Bot';
    const id = 'bot_' + Math.floor(this.rng.next() * 1e9).toString(36);
    const look = { outfit: this.rng.pick(OUTFITS).id, finish: this.rng.pick(FINISHES).id, tracer: this.rng.pick(TRACERS).id };
    const p = { team: -1, pick: null, id, name, slot: this.freeSlot(), ready: true, isBot: true, connected: true, discT: 0, level: this.rng.int(2, 25), wins: 0, look };
    this.players.push(p);
    this._teams(); this.broadcastRoom();
    return true;
  }

  _removePlayer(pid) {
    this.players = this.players.filter(p => p.id !== pid);
    this.brains.delete(pid);
    this.rematch.delete(pid);
    if (this.hostId === pid) {
      const next = this.humans().find(p => p.connected);
      this.hostId = next ? next.id : null;
    }
    if (this.state === 'lobby') this._teams();
  }

  leave(pid) {
    const p = this.get(pid); if (!p) return;
    if (this.state === 'match' && this.exp) {
      // A bot keeps their soldier in the fight; they forfeit rewards.
      p.left = true; p.connected = false;
      this.exp.setOffline(pid, true);
      if (!this.brains.has(pid)) this.brains.set(pid, new BotBrain(pid, this.rng.int(1, 1e9), 0.5));
    } else this._removePlayer(pid);
    this.log('leave', this.code, pid);
    this.broadcastRoom();
    if (!this.humans().some(h => h.connected && !h.left)) this.emptyT = Math.min(this.emptyT, 0);
  }

  disconnect(pid) {
    const p = this.get(pid); if (!p || p.isBot) return;
    p.connected = false; p.discT = 0;
    if (this.state === 'match' && this.exp) {
      this.exp.setOffline(pid, true);
      if (!this.brains.has(pid)) this.brains.set(pid, new BotBrain(pid, this.rng.int(1, 1e9), 0.5));
    }
    if (this.hostId === pid && this.state === 'lobby') {
      const next = this.humans().find(h => h.connected);
      if (next) this.hostId = next.id;
    }
    this.log('disconnect', this.code, pid);
    this.broadcastRoom();
  }

  reconnect(pid) {
    const p = this.get(pid); if (!p || p.left) return false;
    p.connected = true; p.discT = 0;
    if (this.exp) this.exp.setOffline(pid, false);
    if (!this.hostId || !this.get(this.hostId)?.connected) this.hostId = pid;
    this.log('reconnect', this.code, pid);
    this.sync(pid);
    this.broadcastRoom();
    return true;
  }

  // Full state for a (re)joining client
  sync(pid) {
    this.send(pid, { t: 'room', room: this.lobbyState() });
    if (this.state === 'match' && this.exp) {
      this.send(pid, { t: 'start', info: this.exp.startInfo() });
      if (this.exp.phase !== 'loading') this.send(pid, { t: 'phase', phase: this.exp.phase, data: { resume: 1, winners: this.exp.winners, team: this.exp.winTeam } });
    } else if (this.state === 'results' && this.results) {
      this.send(pid, { t: 'results', results: this.results, reward: this.rewards?.[pid] || null, rematch: [...this.rematch] });
    }
  }

  lobbyState() {
    return {
      code: this.code, mode: this.mode, state: this.state, host: this.hostId, settings: this.settings, selectT: Math.ceil(this.selectT),
      players: this.players.map(p => ({
        id: p.id, name: p.name, slot: p.slot, ready: p.ready, isBot: p.isBot, connected: p.connected, level: p.level, wins: p.wins, look: p.look, left: !!p.left, team: p.team,
      })),
      rematch: [...this.rematch],
    };
  }

  broadcast(msg) {
    const s = typeof msg === 'string' ? msg : JSON.stringify(msg);
    for (const p of this.players) if (!p.isBot && p.connected) this.send(p.id, s);
  }
  broadcastRoom() { this.broadcast({ t: 'room', room: this.lobbyState() }); }

  _limited(pid, key, sec) {
    const k = pid + key, now = this.clock || 0;
    if (this.rate[k] && now - this.rate[k] < sec) return true;
    this.rate[k] = now; return false;
  }

  // ---------------------------------------------------------------- commands
  handle(pid, m) {
    const p = this.get(pid); if (!p || p.isBot) return;
    const isHost = pid === this.hostId;
    const lobby = this.state === 'lobby';
    switch (m.t) {
      case 'in': if (this.exp && (this.exp.phase === 'play' || this.exp.phase === 'countdown')) this.exp.pushInput(pid, m); break;
      case 'buy': if (this.exp && this.state === 'match') { const e = this.exp.buy(pid, m.it); if (e) this.send(pid, { t: 'toast', msg: e, kind: 'err' }); } break;
      case 'set': if (lobby && isHost && this.mode !== 'public') this._set(m.k, m.v); break;
      case 'team': if (lobby && TEAMS[this.settings.teams].n) { const n = TEAMS[this.settings.teams].n; p.pick = ((p.team < 0 ? 0 : p.team) + 1) % n; this._teams(); this.broadcastRoom(); } break;
      case 'ready': if (lobby) { p.ready = !!m.v; this.broadcastRoom(); this._maybeAutoStart(); } break;
      case 'addbot': if (lobby && isHost && this.mode !== 'public') this.addBot(); break;
      case 'rmbot': if (lobby && isHost) { const b = this.get(m.id); if (b?.isBot) { this._removePlayer(b.id); this.broadcastRoom(); } } break;
      case 'kick': if (lobby && isHost && this.mode === 'private' && m.id !== pid) { const k = this.get(m.id); if (k && !k.isBot) { this.send(k.id, { t: 'kicked' }); this._removePlayer(k.id); this.broadcastRoom(); } } break;
      case 'start': if (lobby && isHost) this.tryStart(pid); break;
      case 'loaded': if (this.exp) this.exp.markLoaded(pid); break;
      case 'rematch': if (this.state === 'results') { this.rematch.add(pid); this.broadcastRoom(); this._maybeRematch(); } break;
      case 'tolobby': if (this.state === 'results' && isHost) this.backToLobby(); break;
      case 'pause': if (this.mode === 'practice') this.paused = !!m.v; break;
      case 'leave': this.leave(pid); break;
    }
  }

  _set(k, v) {
    const S = this.settings;
    if (k === 'gm' && MODES[v]) S.gm = v;
    else if (k === 'teams' && TEAMS[v]) { S.teams = v; for (const p of this.players) p.pick = null; }
    else if (k === 'map' && (MAPS[v] || v === 'random')) S.map = v;
    else if (k === 'diff' && [0, 1, 2].includes(v)) S.diff = v;
    else return;
    this._teams(); this.broadcastRoom();
  }

  tryStart(pid) {
    const notReady = this.humans().filter(p => p.id !== this.hostId && p.connected && !p.ready);
    if (notReady.length) { if (pid) this.send(pid, { t: 'toast', msg: `Waiting for ${notReady.map(p => p.name).join(', ')} to be ready.` }); return false; }
    // drop disconnected humans before starting
    for (const p of this.humans()) if (!p.connected) this._removePlayer(p.id);
    const n = TEAMS[this.settings.teams].n, minTotal = Math.max(this.mode === 'public' ? 4 : 2, n);
    while (this.players.length < minTotal && this.addBot());
    if (n) for (let guard = 0; guard < 6; guard++) { // even out the teams with bots where there is room
      const cnt = new Array(n).fill(0); for (const p of this.players) cnt[p.team]++;
      if (Math.max(...cnt) === Math.min(...cnt) || !this.addBot()) break;
    }
    this.startMatch();
    return true;
  }

  _maybeAutoStart() {
    if (this.mode !== 'public' || this.state !== 'lobby') return;
    if (this.humans().every(p => p.ready || !p.connected)) this.tryStart(null);
  }

  startMatch() {
    this.state = 'match';
    this.results = null; this.rewards = null; this.rematch.clear();
    this.matchCount++;
    this.brains.clear();
    for (const p of this.players) if (p.isBot) this.brains.set(p.id, new BotBrain(p.id, this.rng.int(1, 1e9), SKILL[this.settings.diff] + this.rng.next() * 0.16));
    this._teams();
    const seed = this.rng.int(1, 2 ** 30);
    this.exp = new Match({
      seed, mode: this.mode, settings: this.settings,
      players: this.players.map(p => ({ id: p.id, name: p.name, slot: p.slot, isBot: p.isBot, look: p.look, team: p.team })),
    }, {
      onStart: info => this.broadcast({ t: 'start', info }),
      onSnapshot: match => this._sendSnapshots(match),
      onPhase: (phase, data) => this.broadcast({ t: 'phase', phase, data }),
      onEnd: results => this._onEnd(results),
    });
    for (const p of this.players) if (!p.isBot && !p.connected) this.exp.setOffline(p.id, true);
    this.broadcastRoom();
    this.exp.start();
    this.log('match_start', this.code, this.players.map(p => p.name).join(','));
  }

  _sendSnapshots(round) {
    const reach = round;
    const shared = JSON.stringify(Object.assign({ t: 's' }, round.snapshot()));
    const body = shared.slice(1);
    for (const p of this.players) {
      if (p.isBot || !p.connected) continue;
      const me = reach.meState(p.id);
      this.send(p.id, '{"me":' + JSON.stringify(me) + ',' + body);
    }
  }

  async _onEnd(results) {
    this.state = 'results';
    this.results = results;
    this.botTimers = [];
    let rewards = {};
    try { rewards = (await this.onMatchEnd?.(this, results)) || {}; } catch (e) { this.log('reward_error', e?.message || e); }
    this.rewards = rewards;
    for (const p of this.humans()) if (p.connected) this.send(p.id, { t: 'results', results, reward: rewards[p.id] || null, rematch: [] });
    // players who left mid-match are removed now
    for (const p of [...this.players]) if (p.left) this._removePlayer(p.id);
    for (const p of this.players) p.ready = p.isBot;
    this.broadcastRoom();
    this.log('match_end', this.code, results.champion);
  }

  _maybeRematch() {
    const hs = this.humans().filter(p => p.connected);
    if (hs.length && hs.every(p => this.rematch.has(p.id))) { this.broadcast({ t: 'toast', msg: 'Rematch!' }); this.startMatch(); }
  }

  backToLobby() {
    this.state = 'lobby'; this.exp = null; this.results = null; this.rematch.clear();
    for (const p of this.players) p.ready = p.isBot;
    this.selectT = this.mode === 'public' ? PUBLIC_SELECT_TIME : 0;
    this.broadcastRoom();
  }

  // ---------------------------------------------------------------- loop (called every DT by the host)
  update() {
    this.clock = (this.clock || 0) + DT;
    if (this.paused) return;
    for (let i = this.botTimers.length - 1; i >= 0; i--) { const b = this.botTimers[i]; b.t -= DT; if (b.t <= 0) { this.botTimers.splice(i, 1); try { b.fn(); } catch (e) { this.log('bot_err', e.message); } } }
    if (this.state === 'match' && this.exp) {
      const R = this.exp;
      if (R.phase === 'play' || R.phase === 'countdown') {
        for (const [pid, brain] of this.brains) {
          const rp = R.players.get(pid);
          if (rp && (rp.isBot || rp.offline)) R.setBotInput(pid, brain.think(R));
        }
      }
      try { this.exp.tick(); } catch (e) { this.log('tick_error', e.stack || e.message); }
    }
    if (this.state === 'lobby') {
      for (const p of [...this.players]) {
        if (!p.isBot && !p.connected) { p.discT += DT; if (p.discT > LOBBY_GRACE) { this._removePlayer(p.id); this.broadcastRoom(); } }
      }
      if (this.mode === 'public' && this.players.length) {
        const prev = Math.ceil(this.selectT);
        this.selectT -= DT;
        if (Math.ceil(this.selectT) !== prev) this.broadcastRoom();
        if (this.selectT <= 0) this.tryStart(null);
      }
    }
    const anyone = this.humans().some(p => p.connected && !p.left);
    this.emptyT = anyone ? 0 : this.emptyT + DT;
    if (this.emptyT > (this.state === 'lobby' ? 5 : EMPTY_CLOSE)) this.closed = true;
  }
}
