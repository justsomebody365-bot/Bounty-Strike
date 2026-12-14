// Menu screens: splash, main menu, play, lobby, loadout, ranks, settings, pause, results.
import { h, toast, confirmBox } from './core.js';
import { OUTFITS, FINISHES, TRACERS, MODES, TEAMS, MAPS, DIFFS, TEAM_INFO, WEAPONS, GUNRUN, MAX_PLAYERS, VERSION, killTarget } from '../../shared/data.js';
import { AWARDS } from '../../shared/game.js';
import { isUnlocked, unlockText, levelInfo } from '../../shared/progression.js';
import { boardTable, iconURL } from './hud.js';

const hex = c => '#' + c.toString(16).padStart(6, '0');
const top = (app, title, extra) => h('div', { class: 'top' }, h('button', { class: 'back', onclick: () => { app.audio.play('back'); app.go('menu'); } }, '‹'), h('div', { class: 'title' }, title), h('div', { class: 'spacer' }), extra || null, app.profile ? h('span', { class: 'chip coins' }, app.profile.coins) : null);
const btn = (app, label, cls, fn, sound = 'click') => h('button', { class: 'btn ' + cls, onclick: () => { app.audio.play(sound); fn(); } }, label);

export function splash(app) {
  return h('div', { class: 'screen splash', onclick: () => app.begin() },
    h('div', { class: 'logo' }, h('span', null, 'BOUNTY'), h('span', { class: 'l2' }, 'STRIKE')),
    h('div', { class: 'tagline' }, 'Kill. Get paid. Buy bigger guns.'),
    h('div', { class: 'tap' }, h('span', { class: 'btn primary big', id: 'tapmsg' }, app.asset ? 'TAP TO START' : 'LOADING…')),
    h('div', { class: 'foot' }, `v${VERSION} · 2–6 players · play in landscape`));
}

export function menu(app) {
  const P = app.profile, li = levelInfo(P.xp), online = app.net.mode === 'online';
  return h('div', { class: 'screen menu' },
    h('div', { class: 'left' },
      h('div', { class: 'logo sm' }, h('span', null, 'BOUNTY'), h('span', { class: 'l2' }, 'STRIKE')),
      btn(app, 'PLAY', 'primary big', () => app.go('play'), 'confirm'),
      h('div', { class: 'row' }, btn(app, 'LOADOUT', 'grow', () => app.go('custom')), btn(app, 'RANKS', 'grow', () => app.go('ranks'))),
      btn(app, 'SETTINGS', '', () => app.go('settings'))),
    h('div', { class: 'right' },
      h('div', { class: 'row' },
        online ? h('span', { class: 'chip on' }, '● ONLINE') : h('button', { class: 'chip off', onclick: () => app.retryOnline() }, '● OFFLINE · retry'),
        h('div', { class: 'panel pcard' }, h('div', { class: 'lvl' }, P.level), h('div', { class: 'col', style: { gap: '4px' } }, h('b', null, P.name), h('div', { class: 'bar', style: { width: '120px' } }, h('i', { style: { width: (li.into / li.need * 100) + '%' } }))), h('span', { class: 'chip coins' }, P.coins))),
      h('div', { class: 'panel daily' }, h('h3', null, 'DAILY CONTRACTS'),
        P.daily.list.map(d => h('div', { class: 'drow' }, h('span', null, d.text), d.claimed ? h('span', { class: 'ok' }, '✔ done') : d.progress >= d.goal ? h('button', { class: 'btn small primary', onclick: () => { app.audio.play('cash'); app.net.send({ t: 'prof.claim', id: d.id }); } }, `Claim +${d.coins}`) : h('span', { class: 'muted' }, `${d.progress}/${d.goal}`), h('div', { class: 'bar' }, h('i', { style: { width: Math.min(100, d.progress / d.goal * 100) + '%' } })))))));
}

export function play(app) {
  const online = app.net.mode === 'online';
  const code = h('input', { class: 'field code', maxlength: 5, placeholder: 'CODE', autocomplete: 'off', autocapitalize: 'characters' });
  const join = () => { const c = code.value.trim().toUpperCase(); if (c.length !== 5) return toast('Room codes have 5 letters', 'err'); app.net.send({ t: 'room.join', code: c }); };
  code.addEventListener('keydown', e => e.key === 'Enter' && join());
  const mm = app.mm?.status === 'searching';
  const mode = (title, text, cls, fn, off) => h('button', { class: 'mode ' + cls + (off ? ' off' : ''), onclick: () => { if (off) return toast('That needs the online server. Vs Bots works offline.', 'err'); app.audio.play('confirm'); fn(); } }, h('b', null, title), h('span', null, text));
  return h('div', { class: 'screen scroll' },
    top(app, 'PLAY'),
    h('div', { class: 'modes' },
      mode('VS BOTS', 'Any mode, any map, 1–5 bots. Works offline.', 'm1', () => app.net.send({ t: 'room.create', mode: 'practice' })),
      mode('PARTY ROOM', 'Make a room and send friends the code (2–6 players)', 'm2', () => app.net.send({ t: 'room.create' }), !online),
      h('div', { class: 'mode m3' + (online ? '' : ' off') }, h('b', null, 'JOIN ROOM'), h('div', { class: 'row' }, code, h('button', { class: 'btn small primary', onclick: () => { if (!online) return toast('That needs the online server', 'err'); join(); } }, 'Join'))),
      mode(mm ? `SEARCHING… ${app.mm.waited || 0}s` : 'QUICK MATCH', mm ? 'Tap to cancel · bots fill in after 20s' : 'Free-for-all with anyone online', 'm4', () => app.net.send({ t: mm ? 'mm.leave' : 'mm.join' }), !online)),
    h('div', { class: 'panel how' }, h('h3', null, 'HOW IT WORKS'),
      h('div', null, h('b', null, 'Bounty Brawl: '), 'every kill pays $300 (+$100 for a headshot). Open the shop any time to buy guns (you keep them all match) and armor (lost on death). Gold chests on the map pay $250.'),
      h('div', null, h('b', null, 'Gun Run: '), 'everyone starts with the pistol. Two kills move you to the next gun: ', GUNRUN.map(i => WEAPONS[i].cls).join(' → '), '. One kill with the Railgun wins.'),
      h('div', null, h('b', null, 'Teams: '), 'free-for-all, 2 teams (1v1 · 2v2 · 3v3) or 3 teams (1v1v1 · 2v2v2). Set it in the lobby.'),
      h('div', { class: 'muted' }, 'Touch: left thumb moves, right thumb aims. Keyboard: WASD, mouse, R reload, Q swap, B shop, V view, Tab scores.')));
}

export function lobby(app) {
  const R = app.room; if (!R) return h('div');
  const me = R.players.find(p => p.id === app.profile.id), isHost = R.host === app.profile.id, S = R.settings;
  const pub = R.mode === 'public', practice = R.mode === 'practice', canEdit = isHost && !pub, nT = TEAMS[S.teams].n;
  const pick = (k, opts) => h('div', { class: 'seg' }, opts.map(([v, l]) => h('button', { class: S[k] === v ? 'on' : '', disabled: canEdit ? null : true, onclick: () => { app.audio.play('click'); app.net.send({ t: 'set', k, v }); } }, l)));
  const prow = p => h('div', { class: 'slot' + (p.id === me?.id ? ' me' : ''), '--tc': p.team >= 0 ? TEAM_INFO[p.team].css : '#8a96a3' },
    h('span', { class: 'dot' }), h('div', { class: 'col grow', style: { gap: '0' } }, h('span', { class: 'nm' }, `${p.name}${p.isBot ? ' · bot' : ''}${p.connected ? '' : ' (offline)'}`), h('span', { class: 'sub' }, p.isBot ? DIFFS[S.diff] : `Level ${p.level} · ${p.wins} wins`)),
    p.id === R.host ? h('span', { class: 'chip' }, 'HOST') : p.ready ? h('span', { class: 'chip on' }, 'READY') : p.isBot ? null : h('span', { class: 'chip' }, '…'),
    nT && p.id === me?.id ? h('button', { class: 'btn small', onclick: () => app.net.send({ t: 'team' }) }, 'Switch team') : null,
    isHost && p.id !== app.profile.id && !pub ? h('button', { class: 'btn small', onclick: () => app.net.send(p.isBot ? { t: 'rmbot', id: p.id } : { t: 'kick', id: p.id }) }, '✕') : null);
  let roster;
  if (nT) roster = Array.from({ length: nT }, (_, t) => h('div', { class: 'tgroup', '--tc': TEAM_INFO[t].css }, h('div', { class: 'th' }, `${TEAM_INFO[t].name.toUpperCase()} TEAM`), R.players.filter(p => p.team === t).map(prow)));
  else roster = R.players.slice().sort((a, b) => a.slot - b.slot).map(prow);
  const humans = R.players.filter(p => !p.isBot), allReady = humans.every(p => p.id === R.host || p.ready);
  const share = async () => { const url = `${location.origin}${location.pathname}?room=${R.code}`; try { if (navigator.share) await navigator.share({ title: 'Bounty Strike', text: `Join my room: ${R.code}`, url }); else { await navigator.clipboard.writeText(url); toast('Invite link copied'); } } catch { toast(`Room code: ${R.code}`); } };
  let action;
  if (pub) action = btn(app, me?.ready ? `READY ✓ ${R.selectT}s` : `READY (${R.selectT}s)`, me?.ready ? 'big' : 'primary big', () => app.net.send({ t: 'ready', v: !me?.ready }));
  else if (isHost) action = btn(app, allReady ? 'START MATCH' : 'WAITING…', 'primary big', () => app.net.send({ t: 'start' }), 'confirm');
  else action = btn(app, me?.ready ? 'READY ✓' : 'READY UP', me?.ready ? 'big' : 'primary big', () => app.net.send({ t: 'ready', v: !me?.ready }));
  const n = R.players.length, tgt = S.gm === 'dm' ? `First to ${killTarget(S.teams, Math.max(n, nT || 2))} kills` : 'First to finish all 8 guns';
  return h('div', { class: 'screen lobby scroll' },
    h('div', { class: 'head row wrap' },
      h('button', { class: 'back', onclick: () => confirmBox('Leave room?', 'You will leave this room.', 'Leave', () => { app.net.send({ t: 'room.leave' }); app.room = null; app.go('play'); }) }, '‹'),
      practice ? h('div', { class: 'title' }, 'VS BOTS') : pub ? h('div', { class: 'title' }, 'QUICK MATCH') : h('div', { class: 'row' }, h('span', { class: 'title', style: { fontSize: '18px' } }, 'ROOM'), h('span', { class: 'codebox' }, R.code)),
      !practice && !pub ? btn(app, 'Invite', 'small', share) : null,
      h('div', { class: 'spacer' }), action),
    h('div', { class: 'lgrid' },
      h('div', { class: 'col' }, ...roster,
        canEdit && n < MAX_PLAYERS ? h('button', { class: 'btn small', onclick: () => app.net.send({ t: 'addbot' }) }, `+ Add bot (${n}/${MAX_PLAYERS})`) : n < MAX_PLAYERS && !pub ? h('div', { class: 'muted' }, 'Waiting for more players…') : null),
      h('div', { class: 'panel col opts' },
        h('label', null, 'MODE'), pick('gm', Object.values(MODES).map(m => [m.id, m.name])), h('div', { class: 'muted' }, MODES[S.gm].desc + ' ' + tgt + '.'),
        h('label', null, 'TEAMS'), pick('teams', Object.values(TEAMS).map(t => [t.id, t.name])), h('div', { class: 'muted' }, TEAMS[S.teams].desc + (nT ? '. Bots even out the teams.' : '')),
        h('label', null, 'MAP'), pick('map', [['random', 'Random'], ...Object.values(MAPS).map(m => [m.id, m.name])]),
        h('label', null, 'BOT SKILL'), pick('diff', DIFFS.map((d, i) => [i, d])),
        canEdit ? null : h('div', { class: 'muted' }, pub ? 'Quick Match uses the standard rules.' : 'Only the host can change these.'))));
}

export function custom(app) {
  const P = app.profile; let tab = app.ctab || 'outfit';
  const grid = h('div', { class: 'grid' }), tabs = h('div', { class: 'tabs' }), info = h('div', { class: 'cinfo' });
  const LISTS = { outfit: OUTFITS, finish: FINISHES, tracer: TRACERS };
  const draw = () => {
    app.ctab = tab;
    tabs.replaceChildren(...[['outfit', 'Armor colour'], ['finish', 'Gun finish'], ['tracer', 'Tracer']].map(([k, l]) => h('button', { class: 'tab' + (k === tab ? ' on' : ''), onclick: () => { tab = k; draw(); } }, l)));
    grid.replaceChildren(...LISTS[tab].map(it => {
      const un = isUnlocked(P, tab, it.id), on = P.look[tab] === it.id;
      return h('button', { class: 'it' + (on ? ' on' : '') + (un ? '' : ' locked'), onclick: () => pick(it, un) },
        tab === 'finish' ? h('img', { src: iconURL(3, it.id) }) : h('div', { class: 'sw2', style: { background: hex(it.c), boxShadow: tab === 'tracer' ? `0 0 14px ${hex(it.c)}` : '' } }),
        h('span', null, it.name), un ? null : h('span', { class: 'lock' }, unlockText(it)));
    }));
    app.showcase([{ id: 'me', look: app.previewLook || P.look, team: -1 }], 'custom');
  };
  const pick = (it, un) => {
    app.audio.play('click');
    app.previewLook = { ...P.look, [tab]: it.id };
    if (un) { app.net.send({ t: 'prof.equip', slot: tab, id: it.id }); P.look[tab] = it.id; app.previewLook = null; info.replaceChildren(`${it.name} equipped`); }
    else info.replaceChildren(...[h('span', null, `${it.name}: unlocks with ${unlockText(it)} `), it.price ? h('button', { class: 'btn small primary', disabled: P.coins < it.price ? true : null, onclick: () => { app.audio.play('cash'); app.net.send({ t: 'prof.buy', slot: tab, id: it.id }); app.previewLook = null; } }, `Buy for ${it.price}`) : null].filter(Boolean));
    draw();
  };
  app.previewLook = null;
  draw();
  return h('div', { class: 'screen light' }, top(app, 'LOADOUT'), h('div', { class: 'custom grow' }, h('div'), h('div', { class: 'panel cpanel' }, tabs, grid, info)));
}

export function ranks(app) {
  let cat = app.lbCat || 'wins';
  const tabs = h('div', { class: 'tabs' }), body = h('div', { class: 'col' }, 'Loading…');
  const load = () => { app.lbCat = cat; tabs.replaceChildren(...[['wins', 'Wins'], ['kills', 'Kills'], ['level', 'Level']].map(([k, l]) => h('button', { class: 'tab' + (k === cat ? ' on' : ''), onclick: () => { cat = k; load(); } }, l))); app.net.send({ t: 'lb', cat, scope: 'global' }); };
  app.onLeaderboard = m => {
    if (m.cat !== cat) return;
    const rows = m.rows.map(r => h('div', { class: 'lbrow' + (r.me ? ' me' : '') }, h('span', null, '#' + r.pos), h('span', null, r.name), h('span', null, cat === 'level' ? 'Lv ' + levelInfo(r.value).level : r.value)));
    body.replaceChildren(...(m.online ? [] : [h('div', { class: 'panel muted' }, 'Offline: this list only has your own profile. Global ranks need the online server.')]), ...rows);
  };
  load();
  const S = app.profile.stats, kd = S.deaths ? (S.kills / S.deaths).toFixed(2) : S.kills;
  return h('div', { class: 'screen scroll' }, top(app, 'RANKS'), h('div', { class: 'row wrap' }, ...[['Wins', S.wins], ['Matches', S.matches], ['Kills', S.kills], ['K/D', kd], ['Headshots', S.headshots], ['Best streak', S.streak]].map(([l, v]) => h('span', { class: 'chip' }, `${l}: ${v}`))), tabs, body);
}

export function settings(app, inGame) {
  const S = app.settings;
  const seg = (k, opts) => { const el = h('div', { class: 'seg' }); const d = () => el.replaceChildren(...opts.map(([v, l]) => h('button', { class: S.get(k) === v ? 'on' : '', onclick: () => { S.set(k, v); app.audio.play('click'); d(); } }, l))); d(); return el; };
  const tog = k => { const el = h('button', { class: 'tog' + (S.get(k) ? ' on' : ''), onclick: () => { S.set(k, !S.get(k)); el.classList.toggle('on', S.get(k)); app.audio.play('click'); } }); return el; };
  const range = (k, a, b, st) => { const el = h('input', { type: 'range', min: a, max: b, step: st, value: S.get(k) }); el.addEventListener('input', () => S.set(k, +el.value)); return el; };
  const row = (l, c) => h('div', { class: 'set' }, h('span', null, l), c);
  const name = h('input', { class: 'field', value: app.profile?.name || '', maxlength: 14 });
  const server = h('input', { class: 'field', placeholder: 'default (this website)', value: S.get('server') || '', style: { fontSize: '15px' } });
  return h('div', { class: 'screen scroll' + (inGame ? ' ingame ui-block' : '') }, inGame ? h('div', { class: 'top' }, h('button', { class: 'back', onclick: () => app.pause() }, '‹'), h('div', { class: 'title' }, 'SETTINGS')) : top(app, 'SETTINGS'),
    h('div', { class: 'panel' },
      inGame ? null : row('Your name', h('div', { class: 'row' }, name, btn(app, 'Save', 'small primary', () => { app.net.send({ t: 'prof.name', name: name.value }); toast('Saved'); }))),
      row('Camera', seg('view', [['fp', 'First person'], ['tp', 'Third person']])),
      row('Graphics', seg('quality', [['low', 'Fast'], ['medium', 'Balanced'], ['high', 'Best']])),
      row('Look sensitivity', range('sensitivity', 0.3, 2.5, 0.05)), row('Field of view', range('fov', 80, 115, 1)),
      row('Aim assist (touch)', tog('aimAssist')), row('Auto-fire when on target (touch)', tog('autoFire')),
      row('Music', range('music', 0, 1, 0.05)), row('Sound effects', range('sfx', 0, 1, 0.05)),
      row('Show FPS', tog('showFps')), row('Vibration', tog('haptics')), row('Screen shake', tog('shake')), row('Stick size', range('joystickSize', 0.7, 1.5, 0.05)), row('Left-handed (swap sides)', tog('leftHanded'))),
    inGame ? null : h('div', { class: 'panel col' }, h('b', null, `Server: ${app.net.mode === 'online' ? 'online · ' + (app.net.url || '') : 'offline (Vs Bots only)'}`), server,
      h('div', { class: 'row' }, btn(app, 'Connect', 'small primary', () => { S.set('server', server.value.trim()); app.retryOnline(); }), btn(app, 'Default', 'small', () => { server.value = ''; S.set('server', ''); app.retryOnline(); })),
      h('div', { class: 'muted' }, 'Host your own server so friends can play online. See docs/DEPLOY.md.')));
}

export function pause(app) {
  const practice = app.room?.mode === 'practice';
  return h('div', { class: 'overlay ui-block' }, h('div', { class: 'title big' }, practice ? 'PAUSED' : 'MENU'),
    !practice ? h('div', { class: 'chip' }, 'The match keeps running') : null,
    h('div', { class: 'col', style: { width: 'min(300px, 80vw)' } },
      btn(app, 'RESUME', 'primary big', () => app.resume()), btn(app, 'SETTINGS', '', () => app.openSettings()),
      btn(app, 'LEAVE MATCH', 'danger', () => confirmBox('Leave the match?', practice ? 'Back to the menu.' : 'A bot takes over your soldier and you get no rewards.', 'Leave', () => app.leaveMatch(), true))));
}

export function results(app, m) {
  const R = m.results, rw = m.reward, me = app.profile.id, room = app.room;
  const won = R.winners.includes(me), champ = R.players.find(p => p.id === R.champion);
  const humans = room?.players.filter(p => !p.isBot && p.connected) || [], votes = room?.rematch?.length || 0;
  const aw = {}; for (const p of R.players) aw[p.id] = p.awards.map(a => AWARDS[a].icon);
  const headline = won ? 'VICTORY' : R.nTeams ? `${TEAM_INFO[R.winTeam]?.name.toUpperCase()} TEAM WINS` : `${champ?.name} WINS`;
  return h('div', { class: 'screen scroll results' },
    h('div', { class: 'row wrap' }, h('div', { class: 'title big' + (won ? ' win' : '') }, headline), h('div', { class: 'spacer' }),
      btn(app, room?.rematch?.includes(me) ? `REMATCH ✓ ${votes}/${humans.length}` : `REMATCH${humans.length > 1 ? ` ${votes}/${humans.length}` : ''}`, 'primary', () => app.net.send({ t: 'rematch' }), 'confirm'),
      room?.host === me && room?.mode !== 'public' ? btn(app, 'LOBBY', '', () => app.net.send({ t: 'tolobby' })) : null,
      btn(app, 'MENU', '', () => { app.net.send({ t: 'room.leave' }); app.room = null; app.endMatch(); app.go('menu'); })),
    h('div', { class: 'rgrid' },
      h('div', { class: 'panel' }, h('div', { class: 'muted' }, `${MODES[R.gm].name} · ${MAPS[R.map].name} · ${Math.floor(R.time / 60)}:${String(R.time % 60).padStart(2, '0')}`), boardTable(R, R.players, me, aw),
        h('div', { class: 'awards' }, R.players.flatMap(p => p.awards.map(a => h('span', { class: 'aw' }, `${AWARDS[a].icon} ${AWARDS[a].name}: ${p.name}`))))),
      rw ? h('div', { class: 'panel' }, h('h3', null, 'REWARDS'),
        h('div', { class: 'rline' }, h('b', null, `+${rw.xp} XP`), h('span', null, rw.levelAfter > rw.levelBefore ? `Level up! Now level ${rw.levelAfter}` : `Level ${rw.levelAfter}`)),
        h('div', { class: 'rline' }, h('b', { class: 'coins' }, `+${rw.coins}`), h('span', { class: 'muted' }, rw.notes.join(' · '))),
        rw.unlocked.length ? h('div', null, rw.unlocked.map(u => h('span', { class: 'aw' }, `Unlocked: ${u}`))) : null,
        rw.daily.map(d => h('div', { class: 'rline small' }, h('span', null, (d.progress >= d.goal ? '✔ ' : '') + d.text), h('span', null, `${d.progress}/${d.goal}`))))
        : h('div', { class: 'panel muted' }, 'No rewards (you left early).')));
}
