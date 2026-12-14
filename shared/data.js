// Static game data shared by server and client.
export const VERSION = '3.4.0';
export const PROTOCOL = 21;
export const TICK_RATE = 30;
export const DT = 1 / TICK_RATE;
export const MAX_PLAYERS = 6;

export const PHYS = {
  radius: 0.4, height: 1.8, eye: 1.62, speed: 5.7, adsMul: 0.55, accel: 11, airAccel: 2.4,
  jumpV: 6.7, gravity: -19, step: 0.5, respawn: 3.5, protect: 1.6, regenDelay: 5, regenRate: 14,
};

// kind: 'hit' hitscan, 'rocket' projectile, 'rail' piercing beam
export const WEAPONS = [
  { id: 'pistol', name: 'P9 Sidearm', cls: 'Pistol', price: 0, kind: 'hit', dmg: 26, head: 1.8, rpm: 330, mag: 12, reload: 1.2, spread: 0.010, bloom: 0.010, maxBloom: 0.05, ads: 0.45, zoom: 1.25, fall: [16, 40, 0.6], pellets: 1, kick: 1, desc: 'Free. Reliable. Always with you.' },
  { id: 'smg', name: 'Wasp SMG', cls: 'SMG', price: 900, kind: 'hit', dmg: 17, head: 1.6, rpm: 820, mag: 32, reload: 1.6, spread: 0.020, bloom: 0.006, maxBloom: 0.06, ads: 0.55, zoom: 1.3, fall: [12, 30, 0.5], pellets: 1, kick: 0.6, desc: 'Sprays fast. Deadly up close.' },
  { id: 'shotgun', name: 'Breaker 12', cls: 'Shotgun', price: 1300, kind: 'hit', dmg: 13, head: 1.3, rpm: 78, mag: 6, reload: 2.2, spread: 0.07, bloom: 0, maxBloom: 0, ads: 0.75, zoom: 1.2, fall: [7, 20, 0.25], pellets: 9, kick: 2.6, desc: 'Nine pellets. One problem solved.' },
  { id: 'rifle', name: 'Ranger AR', cls: 'Rifle', price: 2300, kind: 'hit', dmg: 27, head: 1.9, rpm: 600, mag: 30, reload: 1.9, spread: 0.009, bloom: 0.007, maxBloom: 0.05, ads: 0.3, zoom: 1.6, fall: [30, 70, 0.7], pellets: 1, kick: 1, desc: 'The all-rounder. Good at any range.' },
  { id: 'sniper', name: 'Longshot .50', cls: 'Sniper', price: 3200, kind: 'hit', dmg: 92, head: 2.5, rpm: 46, mag: 5, reload: 2.6, spread: 0.085, bloom: 0, maxBloom: 0, ads: 0.02, zoom: 4.2, fall: [200, 300, 1], pellets: 1, kick: 3.2, scope: true, desc: 'Scope in. Headshots delete people.' },
  { id: 'lmg', name: 'Hammer LMG', cls: 'LMG', price: 3800, kind: 'hit', dmg: 30, head: 1.7, rpm: 720, mag: 75, reload: 3.3, spread: 0.022, bloom: 0.004, maxBloom: 0.05, ads: 0.5, zoom: 1.5, fall: [30, 70, 0.7], pellets: 1, kick: 0.9, desc: '75 rounds of "stay down".' },
  { id: 'launcher', name: 'Dragon RPG', cls: 'Launcher', price: 4500, kind: 'rocket', dmg: 125, head: 1, rpm: 50, mag: 1, reload: 2.0, spread: 0.004, bloom: 0, maxBloom: 0, ads: 0.5, zoom: 1.3, fall: [999, 999, 1], pellets: 1, kick: 3.5, speed: 36, radius: 5, desc: 'Rockets. Splash damage. Chaos.' },
  { id: 'railgun', name: 'Zeus Railgun', cls: 'Railgun', price: 6000, kind: 'rail', dmg: 150, head: 1.5, rpm: 42, mag: 3, reload: 2.8, spread: 0.02, bloom: 0, maxBloom: 0, ads: 0.05, zoom: 2.2, fall: [999, 999, 1], pellets: 1, kick: 3, desc: 'The best gun. Goes through everyone.' },
];
export const NW = WEAPONS.length;
export const ARMOR = {
  vest: { id: 'vest', name: 'Light Vest', price: 500, armor: 50, absorb: 0.5, desc: '+50 armor. Soaks half of each hit.' },
  heavy: { id: 'heavy', name: 'Heavy Plate', price: 1300, armor: 100, absorb: 0.66, desc: '+100 armor. Soaks two thirds.' },
  helmet: { id: 'helmet', name: 'Helmet', price: 350, desc: 'Blocks the bonus damage of one headshot.' },
};
export const ECON = { start: 800, kill: 300, headshot: 100, death: 100, chest: 250, health: 50 };
export const GUNRUN = [0, 1, 2, 3, 5, 4, 6, 7];

export const MODES = {
  dm: { id: 'dm', name: 'Bounty Brawl', short: 'BOUNTY', desc: 'Kills pay cash. Buy better guns and armor. Reach the kill target first.' },
  gunrun: { id: 'gunrun', name: 'Gun Run', short: 'GUN RUN', desc: 'Every kill swaps your gun for the next one. First kill with the Zeus Railgun wins.' },
};
export const TEAMS = {
  ffa: { id: 'ffa', name: 'Free-for-all', n: 0, desc: 'Everyone against everyone (1v1v1…)' },
  t2: { id: 't2', name: '2 Teams', n: 2, desc: '1v1, 2v2 or 3v3' },
  t3: { id: 't3', name: '3 Teams', n: 3, desc: '1v1v1 or 2v2v2' },
};
export const TEAM_INFO = [
  { name: 'Blue', c: 0x3da5ff, css: '#3da5ff' }, { name: 'Red', c: 0xff4d4d, css: '#ff4d4d' }, { name: 'Gold', c: 0xffc233, css: '#ffc233' },
];
export const MAPS = {
  ruins: { id: 'ruins', name: 'Sunken Temple', desc: 'Sandstone ruins at sunset. Fight for the altar.' },
  depot: { id: 'depot', name: 'Iron Depot', desc: 'A container yard at noon. Long lanes, high catwalk.' },
};
export const DIFFS = ['Rookie', 'Regular', 'Veteran'];
export function killTarget(teams, n) { return teams === 'ffa' ? (n <= 2 ? 10 : n === 3 ? 15 : n === 4 ? 20 : 25) : teams === 't2' ? (n <= 2 ? 10 : n <= 4 ? 25 : 40) : (n <= 3 ? 15 : 30); }
export const TIME_LIMIT = { dm: 480, gunrun: 480 };
export const GUNRUN_KILLS = 2; // kills needed per weapon (the last weapon needs one)

export const OUTFITS = [
  { id: 'ranger', name: 'Ranger', c: 0xffffff }, { id: 'desert', name: 'Desert', c: 0xf2d9a0 }, { id: 'arctic', name: 'Arctic', c: 0xbfe0ff, level: 3 },
  { id: 'crimson', name: 'Crimson', c: 0xff9a8a, level: 5 }, { id: 'jungle', name: 'Jungle', c: 0x9fe08a, level: 7 }, { id: 'midnight', name: 'Midnight', c: 0x8a8fc8, price: 300 },
  { id: 'toxic', name: 'Toxic', c: 0xd8ff5a, price: 500 }, { id: 'royal', name: 'Royal', c: 0xd9a0ff, price: 800 }, { id: 'gold', name: 'Gilded', c: 0xffd75a, price: 1500 },
];
export const FINISHES = [
  { id: 'steel', name: 'Steel', c: 0x6b7480, a: 0x2a2f36 }, { id: 'sand', name: 'Sandstorm', c: 0xc2a26b, a: 0x3a3226, level: 2 }, { id: 'olive', name: 'Olive', c: 0x66754a, a: 0x23281c, level: 4 },
  { id: 'carbon', name: 'Carbon', c: 0x23262b, a: 0x111317, level: 6 }, { id: 'ember', name: 'Ember', c: 0xd8452a, a: 0x2a1512, price: 400 }, { id: 'ice', name: 'Glacier', c: 0x7fd2ff, a: 0x1c2c3a, price: 400 },
  { id: 'violet', name: 'Ultraviolet', c: 0x9a5cff, a: 0x1c1430, price: 700 }, { id: 'gold', name: 'Solid Gold', c: 0xffc83a, a: 0x5a4210, price: 2000 },
];
export const TRACERS = [
  { id: 'amber', name: 'Amber', c: 0xffc46b }, { id: 'cyan', name: 'Cyan', c: 0x6be9ff, level: 3 }, { id: 'white', name: 'Ghost', c: 0xffffff, level: 8 },
  { id: 'lime', name: 'Lime', c: 0x9dff5a, price: 250 }, { id: 'magenta', name: 'Magenta', c: 0xff5ad2, price: 250 }, { id: 'red', name: 'Hellfire', c: 0xff4a3a, price: 400 },
];
export const DEFAULT_LOOK = { outfit: 'ranger', finish: 'steel', tracer: 'amber' };
export const BOT_NAMES = ['Viper', 'Ghost', 'Rook', 'Nova', 'Jinx', 'Blaze', 'Echo', 'Raven', 'Tank', 'Mako', 'Ash', 'Onyx', 'Dash', 'Kilo', 'Saber', 'Wolf'];
export const DAILY_TEMPLATES = [
  { id: 'kills', text: 'Get {n} kills', stat: 'kills', range: [10, 20], coins: 60 },
  { id: 'heads', text: 'Land {n} headshot kills', stat: 'headshots', range: [3, 6], coins: 70 },
  { id: 'matches', text: 'Finish {n} matches', stat: 'matches', range: [2, 3], coins: 50 },
  { id: 'wins', text: 'Win {n} matches', stat: 'wins', range: [1, 2], coins: 80 },
  { id: 'chests', text: 'Loot {n} cash chests', stat: 'chests', range: [4, 8], coins: 50 },
  { id: 'friends', text: 'Play {n} match with a friend', stat: 'friendMatches', range: [1, 1], coins: 90 },
];
