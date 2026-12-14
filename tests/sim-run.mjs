// Headless full matches with bots only: checks that every mode/map/team layout finishes, and reports pacing + bandwidth.
import { Match } from '../shared/game.js';
import { BotBrain } from '../shared/bots.js';
import { WEAPONS, TEAMS, DT } from '../shared/data.js';
const runs = +process.argv[2] || 1;
let fail = 0;
for (let r = 0; r < runs; r++) for (const [gm, teams, map, n] of [['dm', 'ffa', 'ruins', 6], ['dm', 't2', 'depot', 6], ['dm', 't3', 'ruins', 6], ['gunrun', 'ffa', 'depot', 4], ['dm', 'ffa', 'depot', 2], ['gunrun', 't2', 'ruins', 6]]) {
  const nT = TEAMS[teams].n, players = Array.from({ length: n }, (_, i) => ({ id: 'b' + i, name: 'Bot' + i, slot: i, isBot: true, look: {}, team: nT ? i % nT : -1 }));
  let res = null, bytes = 0, maxB = 0, snaps = 0; const evc = {}; let stuck = 0;
  const m = new Match({ seed: 1000 + r * 77 + n, settings: { gm, teams, map }, players }, { onSnapshot: g => { const s = JSON.stringify(g.snapshot()) + JSON.stringify(g.meState('b0')); bytes += s.length; maxB = Math.max(maxB, s.length); snaps++; for (const e of g.events) evc[e[0]] = (evc[e[0]] || 0) + 1; }, onEnd: x => { res = x; } });
  const brains = players.map((p, i) => new BotBrain(p.id, 5 + i * 13 + r, 0.3 + (i % 3) * 0.25));
  m.start(); const t0 = Date.now(); let ticks = 0; const last = new Map();
  while (!res && ticks < 30 * 700) {
    if (m.phase === 'play' || m.phase === 'countdown') for (const b of brains) m.setBotInput(b.id, b.think(m));
    m.tick(); ticks++;
    if (ticks % 150 === 0 && m.phase === 'play') for (const p of m.players.values()) { const l = last.get(p.id); if (l && p.alive && Math.hypot(l[0] - p.s.x, l[1] - p.s.z) < 0.3) stuck++; last.set(p.id, [p.s.x, p.s.z]); }
  }
  const ms = Date.now() - t0;
  if (!res) { fail++; console.log('FAIL', gm, teams, map, 'did not finish'); continue; }
  const own = [...m.players.values()].map(p => p.s.own.toString(2).split('').reverse().map((c, i) => c === '1' ? WEAPONS[i].id[0] : '').join('')).join(' ');
  console.log(`${gm}/${teams}/${map}/${n}p: ${res.time}s game, ${(ms / ticks).toFixed(3)} ms/tick, winners ${res.winners.join(',')} team ${res.winTeam} | k/d ${res.players.map(p => p.k + '/' + p.d + (gm === 'gunrun' ? ' L' + p.lvl : '')).join('  ')} | snap avg ${(bytes / snaps) | 0}B max ${maxB}B | ev ${JSON.stringify(evc)} | stuck5s ${stuck} | guns ${own}`);
}
console.log(fail ? 'FAILED' : 'ALL MATCHES FINISHED');
process.exit(fail ? 1 : 0);
