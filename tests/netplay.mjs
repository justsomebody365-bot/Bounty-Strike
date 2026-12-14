// End-to-end multiplayer test over real WebSockets against the real server process (sped up 5x).
// Four scripted clients play real matches: they path-find to enemies, aim and shoot through the normal input channel.
import { spawn } from 'node:child_process';
import WebSocket from 'ws';
import { PROTOCOL, DT, PHYS, WEAPONS, ECON } from '../shared/data.js';
import { World } from '../shared/map.js';

const SPEED = 5, PORT = 18080 + Math.floor(Math.random() * 1000), URL = `ws://127.0.0.1:${PORT}/ws`;
const srv = spawn('node', ['server/index.js'], { env: { ...process.env, PORT, DATA_DIR: '/tmp/bs-test-' + PORT, SIM_SPEED: String(SPEED), LOG_LEVEL: 'info' }, stdio: ['ignore', 'pipe', 'pipe'] });
srv.stderr.on('data', d => process.stderr.write(d)); srv.stdout.on('data', () => {});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => { results.push([name, !!ok]); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`); };

class Client {
  constructor(name) { this.name = name; this.msgs = []; this.snaps = 0; this.lastSnap = null; this.seq = 0; this.token = null; this.ev = []; this.maxStep = 0; this.prevPos = null; this.cheat = false; this.fire = true; this.pathT = 0; this.path = null; }
  connect() {
    return new Promise((res, rej) => {
      this.ws = new WebSocket(URL, { perMessageDeflate: true });
      this.ws.on('open', () => { this.send({ t: 'hello', v: PROTOCOL, name: this.name, token: this.token }); });
      this.ws.on('message', d => {
        const m = JSON.parse(d);
        if (m.t === 's') {
          this.snaps++; this.lastSnap = m; for (const e of m.ev) this.ev.push(e);
          const me = m.p.find(p => p[0] === this.profile.id);
          if (me && this.prevPos && (me[8] & 1) && this.prevAlive && this.phase === 'play') { const d2 = Math.hypot(me[1] - this.prevPos[0], me[3] - this.prevPos[1]); if (d2 < 3 && !this.blast) { this.dist = (this.dist || 0) + d2; this.distT = (this.distT || 0) + DT; } }
          if (me) { this.prevPos = [me[1], me[3]]; this.prevAlive = !!(me[8] & 1); }
          this.blast = m.ev.some(e => e[0] === 'ex') ? 20 : Math.max(0, (this.blast || 0) - 1);
        } else this.msgs.push(m);
        if (m.t === 'welcome') { this.token = m.token; this.profile = m.profile; res(); }
        if (m.t === 'room') this.room = m.room;
        if (m.t === 'start') { this.start = m.info; this.world = new World(m.info.map); this.phase = m.info.phase; this.results = null; this.path = null; this.pathT = 0; this.send({ t: 'loaded' }); }
        if (m.t === 'phase') this.phase = m.phase;
        if (m.t === 'results') this.results = m;
        if (m.t === 'profile') this.profile = m.profile;
      });
      this.ws.on('error', rej);
    });
  }
  send(m) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  wait(pred, ms = 8000) { return new Promise(res => { const t0 = Date.now(); const iv = setInterval(() => { if (pred()) { clearInterval(iv); res(true); } else if (Date.now() - t0 > ms) { clearInterval(iv); res(false); } }, 15); }); }
  last(t) { for (let i = this.msgs.length - 1; i >= 0; i--) if (this.msgs[i].t === t) return this.msgs[i]; }
  team(id) { return this.start.players.find(p => p.id === id)?.team; }
  /** One input per (sped-up) tick: chase the nearest enemy along the nav graph, aim at the chest, hold fire. */
  think() {
    const S = this.lastSnap, W = this.world; if (!S || !W || !this.start) return;
    const me = S.p.find(p => p[0] === this.profile.id); if (!me) return;
    let mx = 0, mz = 0, b = 0, yaw = this.yaw || 0, pitch = 0;
    const myTeam = this.team(me[0]);
    let best = null, bd = 1e9;
    for (const p of S.p) { if (p[0] === me[0] || !(p[8] & 1)) continue; const t = this.team(p[0]); if (myTeam >= 0 && t === myTeam) continue; const d = Math.hypot(p[1] - me[1], p[3] - me[3]); if (d < bd) { bd = d; best = p; } }
    if (best && (me[8] & 1)) {
      const dx = best[1] - me[1], dy = best[2] + 1.2 - (me[2] + PHYS.eye), dz = best[3] - me[3];
      const los = W.los(me[1], me[2] + PHYS.eye, me[3], best[1], best[2] + 1.2, best[3]);
      let gx = dx, gz = dz;
      if (!los || Math.abs(best[2] - me[2]) > 1) {
        if (--this.pathT <= 0) { this.pathT = 20; this.path = W.path(W.navNearest(me[1], me[2], me[3]), W.navNearest(best[1], best[2], best[3])); this.pi = 0; }
        if (this.path && this.path.length) { const N = W.buildNav().nodes; while (this.pi < this.path.length - 1 && Math.hypot(N[this.path[this.pi]].x - me[1], N[this.path[this.pi]].z - me[3]) < 0.5) this.pi++; const n = N[this.path[this.pi]]; gx = n.x - me[1]; gz = n.z - me[3]; if (n.y > me[2] + 0.5) b |= 2; }
      }
      yaw = los ? Math.atan2(-dx, -dz) : Math.atan2(-gx, -gz); pitch = los ? Math.atan2(dy, Math.hypot(dx, dz)) : 0;
      const gl = Math.hypot(gx, gz) || 1, sn = Math.sin(yaw), cs = Math.cos(yaw), wx = gx / gl, wz = gz / gl;
      if (!los || bd > 6) { mx = cs * wx - sn * wz; mz = -sn * wx - cs * wz; }
      if (los && this.fire) b |= 1;
    }
    if (this.cheat) { mx *= 50; mz *= 50; }
    this.yaw = yaw;
    this.send({ t: 'in', s: ++this.seq, mx, mz, yaw, pitch, b, w: this.want ?? 0, tm: S.tm });
  }
  startInputs() { clearInterval(this.iv); this.iv = setInterval(() => this.think(), 1000 * DT / SPEED); }
  stopInputs() { clearInterval(this.iv); }
  close() { this.stopInputs(); this.ws.close(); }
}

let code = 1;
try {
  await sleep(800);
  const A = new Client('Alma'), B = new Client('Besa'), C = new Client('Cola'), D = new Client('Dren'), all = [A, B, C, D];
  await Promise.all(all.map(c => c.connect()));
  check('4 clients connect and receive profiles', all.every(c => c.profile), A.profile?.name);

  A.send({ t: 'room.create' }); await A.wait(() => A.room);
  const rc = A.room.code;
  check('private room created with a 5-letter code', /^[A-Z2-9]{5}$/.test(rc), rc);
  B.send({ t: 'room.join', code: rc }); C.send({ t: 'room.join', code: rc }); D.send({ t: 'room.join', code: 'ZZZZZ' });
  await D.wait(() => D.last('error'));
  check('joining a wrong code is rejected', D.last('error')?.code === 'noroom', D.last('error')?.msg);
  D.send({ t: 'room.join', code: rc }); await A.wait(() => A.room.players.length === 4);
  check('4 players in the lobby, everyone sees the same roster', all.every(c => c.room?.players.length === 4));

  B.send({ t: 'set', k: 'teams', v: 't3' }); await sleep(250);
  check('only the host can change match settings', A.room.settings.teams === 'ffa');
  A.send({ t: 'set', k: 'teams', v: 't2' }); A.send({ t: 'set', k: 'map', v: 'depot' }); await A.wait(() => D.room.settings.teams === 't2' && D.room.settings.map === 'depot');
  const cnt = [0, 1].map(t => D.room.players.filter(p => p.team === t).length);
  check('2 Teams: players are auto-balanced 2v2', cnt[0] === 2 && cnt[1] === 2, cnt.join('v'));
  const bTeam = B.room.players.find(p => p.id === B.profile.id).team;
  B.send({ t: 'team' }); await B.wait(() => B.room.players.find(p => p.id === B.profile.id).team !== bTeam, 2000);
  check('a player can switch team', A.room.players.find(p => p.id === B.profile.id).team !== bTeam);
  B.send({ t: 'team' }); await B.wait(() => B.room.players.find(p => p.id === B.profile.id).team === bTeam, 2000);

  A.send({ t: 'start' }); await A.wait(() => A.last('toast'), 1500);
  check('host cannot start until everyone is ready', !A.start && /Waiting/.test(A.last('toast')?.msg || ''), A.last('toast')?.msg);
  for (const c of [B, C, D]) c.send({ t: 'ready', v: true });
  await A.wait(() => A.room.players.every(p => p.ready || p.id === A.room.host));
  A.send({ t: 'start' }); await A.wait(() => all.every(c => c.start));
  check('match starts for all 4 with the same map, seed and teams', all.every(c => c.start.seed === A.start.seed && c.start.map === 'depot' && c.start.nTeams === 2 && JSON.stringify(c.start.players) === JSON.stringify(A.start.players)), `seed ${A.start?.seed} target ${A.start?.target}`);
  for (const c of all) c.startInputs();
  await A.wait(() => all.every(c => c.phase === 'play'), 15000);
  const s0 = A.snaps; await sleep(1000);
  const rate = (A.snaps - s0) / SPEED;
  check('snapshots arrive at the tick rate', rate > 24 && rate < 36, rate.toFixed(1) + '/s (game time)');
  { await sleep(60); const tm = Math.min(...all.map(c => c.lastSnap.tm)); const same = await A.wait(() => { const t = A.lastSnap.tm; return all.every(c => c.lastSnap.tm === t && JSON.stringify(c.lastSnap.p) === JSON.stringify(A.lastSnap.p)); }, 3000); check('all clients receive identical world state', same, 'tm ' + tm); }
  check('server acknowledges each client\'s inputs', all.every(c => c.lastSnap.me.a > 20), all.map(c => c.lastSnap.me.a).join(','));

  // speed hack: C sends 50x stick values
  C.cheat = true; C.dist = 0; C.distT = 0; await sleep(2500); C.cheat = false;
  const avg = C.dist / Math.max(0.01, C.distT);
  check('speed hack ignored: movement stays at the server speed', avg <= PHYS.speed * 1.08 && avg > 0.5, `average ${avg.toFixed(2)} m/s while sending 50x stick input (max speed ${PHYS.speed})`);

  // fire-rate cap: pistol holds fire constantly
  const ok1 = await A.wait(() => all.some(c => c.ev.some(e => e[0] === 'hit')), 30000);
  check('shots register hits on enemies', ok1);
  const kill = await A.wait(() => A.ev.some(e => e[0] === 'kill'), 40000);
  check('kills happen and are broadcast', kill, JSON.stringify(A.ev.find(e => e[0] === 'kill')));
  const ff = A.ev.filter(e => e[0] === 'hit').some(e => e[1] !== e[2] && A.team(e[1]) === A.team(e[2]));
  check('no friendly fire in team mode', !ff);
  { const k = A.ev.find(e => e[0] === 'kill' && e[1] !== e[2]), killer = all.find(c => c.profile.id === k[2]); await sleep(200); check('the killer is paid for the kill', killer && killer.lastSnap.me.mo >= ECON.start + ECON.kill - 2200, killer ? '$' + killer.lastSnap.me.mo : 'bot'); }
  { // fire rate
    const shooter = all.find(c => c.ev.some(e => e[0] === 'sh' && e[1] === c.profile.id)); const id = shooter.profile.id;
    let maxPerSec = 0; const times = []; const n0 = shooter.ev.length; const t0 = shooter.lastSnap.tm; await sleep(1600); const t1 = shooter.lastSnap.tm;
    const shots = shooter.ev.slice(n0).filter(e => e[0] === 'sh' && e[1] === id).length; maxPerSec = shots / Math.max(0.1, t1 - t0);
    const w = shooter.lastSnap.me.s[7], lim = WEAPONS[w].rpm / 60;
    check('fire rate is capped by the server', maxPerSec <= lim * 1.1, `${maxPerSec.toFixed(1)}/s with ${WEAPONS[w].id} (limit ${lim.toFixed(1)}/s)`); }
  // shop
  D.msgs.length = 0; D.send({ t: 'buy', it: 'w7' }); await D.wait(() => D.last('toast'), 2000);
  check('shop refuses a gun you cannot afford', /Not enough/.test(D.last('toast')?.msg || '') && !((D.lastSnap.me.s[12] >> 7) & 1), D.last('toast')?.msg);
  const rich = await A.wait(() => all.some(c => c.lastSnap.me.mo >= 900), 60000), buyer = all.find(c => c.lastSnap.me.mo >= 900);
  if (buyer) { const before = buyer.lastSnap.me.mo; buyer.send({ t: 'buy', it: 'w1' }); await buyer.wait(() => (buyer.lastSnap.me.s[12] >> 1) & 1, 3000); buyer.want = 1; await buyer.wait(() => buyer.lastSnap.me.s[7] === 1, 3000);
    check('buying a gun charges cash and the gun can be equipped', ((buyer.lastSnap.me.s[12] >> 1) & 1) && buyer.lastSnap.me.mo <= before - 900 + 800 && buyer.lastSnap.me.s[7] === 1, `$${before} → $${buyer.lastSnap.me.mo}, weapon ${WEAPONS[buyer.lastSnap.me.s[7]].id}`); }
  else check('buying a gun charges cash and the gun can be equipped', false, 'nobody earned $900');

  // disconnect + reconnect
  const bid = B.profile.id; B.stopInputs(); B.ws.close(); await sleep(500);
  const off = await A.wait(() => (A.lastSnap.p.find(p => p[0] === bid)[8] & 16) !== 0, 3000);
  const p1 = A.lastSnap.p.find(p => p[0] === bid).slice(1, 4); await sleep(1500); const p2 = A.lastSnap.p.find(p => p[0] === bid).slice(1, 4);
  check('disconnected player is flagged offline and a bot keeps playing for them', off && Math.hypot(p1[0] - p2[0], p1[2] - p2[2]) > 0.3, `moved ${Math.hypot(p1[0] - p2[0], p1[2] - p2[2]).toFixed(1)} m`);
  const B2 = new Client('Besa'); B2.token = B.token; await B2.connect(); const back = await B2.wait(() => B2.start && B2.lastSnap, 4000); B2.seq = 100000; B2.startInputs(); all[1] = B2;
  await sleep(600);
  check('reconnect with the same token resumes the same soldier mid-match', back && B2.profile.id === bid && B2.start.phase === 'play' && (A.lastSnap.p.find(p => p[0] === bid)[8] & 16) === 0 && B2.lastSnap.me.a >= 100000, `phase ${B2.start?.phase}`);

  const done = await A.wait(() => all.every(c => c.results), 150000);
  const R = A.results?.results;
  check('match runs to the end and everyone gets results', done && R, R ? `${R.time}s, team scores ${R.teamScores.join('-')}, winners ${R.winners.length}` : '');
  check('results name a winning team and rank the players', R && R.winTeam >= 0 && R.winners.length === 2 && R.players.length === 4 && R.players[0].k >= R.players[3].k);
  check('rewards granted with the friends bonus', A.results?.reward?.xp > 0 && A.results.reward.notes.some(n => /Friends/.test(n)), `xp ${A.results?.reward?.xp}, coins ${A.results?.reward?.coins}`);
  for (const c of all) c.stopInputs();
  const A2 = new Client('Alma'); A2.token = A.token; await A2.connect(); await sleep(200);
  check('progress is saved on the server', A2.profile.stats.matches === 1 && A2.profile.xp === A.profile.xp && A2.profile.xp > 0, `xp ${A2.profile.xp}`);
  all[0] = A2; const host = all.find(c => c.room?.host === c.profile.id) || A2; await sleep(300);

  // back to lobby → Gun Run, free-for-all
  const H = all.find(c => c.room && c.room.host === c.profile.id);
  H.send({ t: 'tolobby' }); await H.wait(() => H.room.state === 'lobby', 3000);
  H.send({ t: 'set', k: 'gm', v: 'gunrun' }); H.send({ t: 'set', k: 'teams', v: 'ffa' }); H.send({ t: 'set', k: 'map', v: 'ruins' });
  for (const c of all) { c.start = null; c.ev.length = 0; c.want = 0; if (c !== H) c.send({ t: 'ready', v: true }); }
  await H.wait(() => H.room.settings.gm === 'gunrun' && H.room.players.filter(p => !p.isBot).every(p => p.ready || p.id === H.room.host), 3000);
  H.send({ t: 'start' }); await H.wait(() => all.every(c => c.start), 5000);
  check('Gun Run starts on the chosen map', all.every(c => c.start?.gm === 'gunrun' && c.start.map === 'ruins' && c.start.nTeams === 0));
  for (const c of all) c.startInputs();
  const lv = await H.wait(() => H.ev.some(e => e[0] === 'lvl'), 60000);
  const le = H.ev.find(e => e[0] === 'lvl'), lp = le && all.find(c => c.profile.id === le[1]);
  if (lp) await lp.wait(() => lp.lastSnap.me.s[7] !== 0, 2000);
  check('Gun Run: two kills swap the gun for the next one', lv && (!lp || lp.lastSnap.me.s[7] !== 0), lp ? 'now holding ' + WEAPONS[lp.lastSnap.me.s[7]].id : '');
  H.msgs.length = 0; H.send({ t: 'buy', it: 'w3' }); await H.wait(() => H.last('toast'), 2000);
  check('no shop in Gun Run', /No shop/.test(H.last('toast')?.msg || ''), H.last('toast')?.msg);
  const done2 = await H.wait(() => all.every(c => c.results), 150000);
  const R2 = H.results?.results;
  check('Gun Run finishes when someone completes the ladder', done2 && R2 && R2.players[0].lvl >= 8, R2 ? `${R2.time}s, levels ${R2.players.map(p => p.lvl).join(',')}` : '');
  for (const c of all) c.stopInputs();
  for (const c of all) c.send({ t: 'rematch' });
  for (const c of all) c.start = null;
  check('rematch starts when all players vote', await H.wait(() => all.every(c => c.start), 5000));
  for (const c of all) c.send({ t: 'room.leave' });
  await sleep(300);

  // matchmaking
  all[2].send({ t: 'mm.join' }); all[3].send({ t: 'mm.join' });
  const found = await all[2].wait(() => all[2].last('mm')?.status === 'found' && all[3].last('mm')?.status === 'found', 20000);
  await all[2].wait(() => all[2].room?.mode === 'public', 2000);
  check('quick match pairs queued players into a public room and fills with bots', found && all[2].room?.mode === 'public' && all[2].room.code === all[3].room.code && all[2].room.players.length >= 4, `${all[2].room?.players.length} players`);
  for (const c of [all[2], all[3]]) { c.start = null; c.send({ t: 'ready', v: true }); }
  check('public room starts when everyone is ready', await all[2].wait(() => all[2].start && all[3].start, 6000));

  const st = await (await fetch(`http://127.0.0.1:${PORT}/api/status`)).json();
  check('server tick stays fast', +st.tickMaxMs < 20, `avg ${st.tickMs} ms, max ${st.tickMaxMs} ms`);
  for (const c of [...all, A, B]) try { c.close(); } catch {}
  const fail = results.filter(r => !r[1]).length;
  console.log(`\n${results.length - fail}/${results.length} checks passed`);
  code = fail ? 1 : 0;
} catch (e) { console.error('TEST ERROR', e); }
srv.kill();
process.exit(code);
