// Light progression: levels, coins, cosmetics, daily challenges, stats, leaderboards.
import { RNG, hashStr } from './rng.js';
import { OUTFITS, FINISHES, TRACERS, DEFAULT_LOOK, DAILY_TEMPLATES } from './data.js';

export const xpForLevel = L => 300 + 100 * (L - 1);
export function levelInfo(xp) { let L = 1, rem = xp; while (L < 99 && rem >= xpForLevel(L)) { rem -= xpForLevel(L); L++; } return { level: L, into: rem, need: xpForLevel(L) }; }
export const SLOTS = { outfit: OUTFITS, finish: FINISHES, tracer: TRACERS };
export const dayKey = now => new Date(now).toISOString().slice(0, 10);

export function newProfile(id, name, now = Date.now()) {
  const p = { id, name, created: now, xp: 0, level: 1, coins: 100, look: { ...DEFAULT_LOOK }, owned: [], stats: { matches: 0, wins: 0, kills: 0, deaths: 0, headshots: 0, damage: 0, chests: 0, streak: 0, friendMatches: 0 }, daily: null, companions: {}, history: [] };
  ensureDaily(p, now); return p;
}
export function migrateProfile(p, now = Date.now()) {
  const f = newProfile(p.id, p.name, now);
  for (const k of Object.keys(f)) if (p[k] === undefined) p[k] = f[k];
  for (const k of Object.keys(f.stats)) if (p.stats[k] === undefined) p.stats[k] = 0;
  for (const k of Object.keys(DEFAULT_LOOK)) if (!SLOTS[k].some(x => x.id === p.look[k])) p.look[k] = DEFAULT_LOOK[k];
  p.level = levelInfo(p.xp).level; ensureDaily(p, now); return p;
}
export function ensureDaily(p, now = Date.now()) {
  const key = dayKey(now);
  if (p.daily?.key === key) return;
  const rng = new RNG(hashStr(p.id + key));
  p.daily = { key, list: rng.shuffle([...DAILY_TEMPLATES]).slice(0, 3).map(t => { const n = rng.int(t.range[0], t.range[1]); return { id: t.id, text: t.text.replace('{n}', n), stat: t.stat, goal: n, progress: 0, claimed: false, coins: t.coins }; }) };
}
export function isUnlocked(p, slot, id) {
  const it = SLOTS[slot]?.find(x => x.id === id); if (!it) return false;
  if (it.price) return p.owned.includes(id);
  if (it.level) return p.level >= it.level;
  return true;
}
export function unlockText(it) { return it.price ? `${it.price} coins` : it.level ? `Level ${it.level}` : 'Free'; }
export function setName(p, name) {
  const n = String(name || '').replace(/[^\p{L}\p{N} _\-.]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 14);
  if (n.length < 2) return 'Name must be 2–14 letters or numbers.'; p.name = n; return null;
}
export function equip(p, slot, id) { if (!isUnlocked(p, slot, id)) return 'Locked.'; p.look[slot] = id; return null; }
export function buy(p, slot, id) {
  const it = SLOTS[slot]?.find(x => x.id === id); if (!it?.price) return 'Not for sale.';
  if (p.owned.includes(id)) return 'Already yours.'; if (p.coins < it.price) return 'Not enough coins.';
  p.coins -= it.price; p.owned.push(id); return null;
}
export function claimDaily(p, id, now = Date.now()) {
  ensureDaily(p, now); const d = p.daily.list.find(x => x.id === id);
  if (!d || d.claimed || d.progress < d.goal) return { err: 'Not ready yet.' };
  d.claimed = true; p.coins += d.coins; return { ok: true, coins: d.coins };
}
/** ctx: {mode, humans, win, gm, companions:[{id,name}], now} */
export function grantMatch(p, row, ctx) {
  ensureDaily(p, ctx.now || Date.now());
  const win = !!ctx.win, s = row.stats;
  const parts = [['Played', 80], ['Kills', 30 * s.kills], ['Headshots', 15 * s.headshots]]; if (win) parts.push(['Victory', 150]);
  let mult = 1; const notes = [];
  if (ctx.mode === 'private' && ctx.humans >= 2) { mult += 0.25; notes.push('Friends +25%'); }
  if (ctx.humans <= 1) { mult *= 0.6; notes.push('Bots only −40%'); }
  const xp = Math.round(parts.reduce((a, b) => a + b[1], 0) * mult);
  const coins = Math.round((20 + 6 * s.kills + 4 * s.headshots + (win ? 45 : 0)) * (ctx.humans <= 1 ? 0.6 : 1));
  const before = p.level; p.xp += xp; p.level = levelInfo(p.xp).level; p.coins += coins;
  const st = p.stats; st.matches++; if (win) st.wins++; st.kills += s.kills; st.deaths += s.deaths; st.headshots += s.headshots; st.damage += s.damage; st.chests += s.chests; st.streak = Math.max(st.streak, s.streak);
  const friend = ctx.mode === 'private' && ctx.humans >= 2 ? 1 : 0; st.friendMatches += friend;
  const sum = { kills: s.kills, headshots: s.headshots, matches: 1, wins: win ? 1 : 0, chests: s.chests, friendMatches: friend };
  const daily = [];
  for (const d of p.daily.list) { if (d.claimed) continue; d.progress = Math.min(d.goal, d.progress + (sum[d.stat] || 0)); daily.push({ text: d.text, progress: d.progress, goal: d.goal }); }
  const unlocked = [];
  for (const list of Object.values(SLOTS)) for (const it of list) if (it.level && it.level > before && it.level <= p.level) unlocked.push(it.name);
  for (const c of ctx.companions || []) { const e = p.companions[c.id] || { name: c.name, count: 0 }; e.name = c.name; e.count++; e.last = ctx.now || Date.now(); p.companions[c.id] = e; }
  p.history.unshift({ at: ctx.now || Date.now(), win, gm: ctx.gm, k: row.k, d: row.d, place: row.place }); p.history = p.history.slice(0, 10);
  return { xp, coins, parts: parts.map(([a, b]) => [a, b]), notes, levelBefore: before, levelAfter: p.level, unlocked, daily };
}
export function selfProfile(p, now = Date.now()) { ensureDaily(p, now); const n = new Date(now); n.setUTCHours(24, 0, 0, 0); return { ...p, levelInfo: levelInfo(p.xp), dailyReset: n.getTime() }; }
export function publicProfile(p) { return { id: p.id, name: p.name, level: p.level, wins: p.stats.wins, look: { ...p.look } }; }
export function leaderboardValue(p, cat) { return cat === 'kills' ? p.stats.kills : cat === 'level' ? p.xp : p.stats.wins; }
