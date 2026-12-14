// In-match HUD: health/armor/cash, ammo + weapon bar, crosshair + hit markers, score header, kill feed, shop, scoreboard, death screen.
import { h } from './core.js';
import { WEAPONS, NW, ARMOR, GUNRUN, GUNRUN_KILLS, TEAM_INFO, MODES, MAPS } from '../../shared/data.js';
import { gunIcon } from '../render/guns.js';

const icons = new Map();
export function iconURL(i, finish = 'steel') { const k = i + finish; if (!icons.has(k)) icons.set(k, gunIcon(i, finish).toDataURL()); return icons.get(k); }
const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const money = n => '$' + Math.round(n).toLocaleString('en-US');

export class HUD {
  constructor(app) {
    this.app = app; const B = (name, label, cls = '') => h('button', { class: 'hbtn ' + cls, 'data-btn': name }, label);
    this.cross = h('div', { class: 'cross' }, h('i'), h('i'), h('i'), h('i'), h('b'));
    this.hitm = h('div', { class: 'hitm' }); this.amini = h('div', { class: 'amini' }); this.fpsEl = h('div', { class: 'fps' });
    this.scope = h('div', { class: 'scope' }, h('div', { class: 'ring' }));
    this.dmg = h('div', { class: 'dmgdir' });
    this.hpT = h('b', null, '100'); this.hpB = h('i'); this.arT = h('b', null, '0'); this.arB = h('i'); this.cash = h('div', { class: 'cash' }, '$0'); this.helm = h('span', { class: 'helm' }, '⛑');
    this.vitals = h('div', { class: 'vitals' }, h('div', { class: 'vrow hp' }, h('span', null, '✚'), h('div', { class: 'vbar' }, this.hpB), this.hpT), h('div', { class: 'vrow ar' }, h('span', null, '⛨'), h('div', { class: 'vbar' }, this.arB), this.arT, this.helm), this.cash);
    this.wIcon = h('img', { class: 'wicon' }); this.ammo = h('div', { class: 'ammo' }); this.wName = h('div', { class: 'wname' }); this.slots = h('div', { class: 'slots' });
    this.weapon = h('div', { class: 'weapon' }, this.slots, h('div', { class: 'wrow' }, this.wIcon, h('div', null, this.ammo, this.wName)));
    this.score = h('div', { class: 'scorebar', 'data-btn': 'score' }); this.timer = h('div', { class: 'timer' }, '0:00');
    this.feedEl = h('div', { class: 'feed' }); this.center = h('div', { class: 'center' }); this.notes = h('div', { class: 'notes' });
    this.viewBtn = B('view', 'FP', 'sm');
    this.topl = h('div', { class: 'topl' }, B('pause', '☰', 'sm'), this.shopBtn = B('shop', '🛒 SHOP', 'sm shopb'), this.viewBtn);
    const T = (name, icon, label, cls) => h('button', { class: 'hbtn ' + cls, 'data-btn': name }, h('span', null, icon), h('small', null, label));
    this.touchUI = h('div', { class: 'touchui' }, B('fire', '', 'fire'), T('ads', '⌖', 'AIM', 'ads'), T('jump', '⤒', 'JUMP', 'jump'), T('reload', '↻', 'RELOAD', 'rel'), T('swap', '⇄', 'SWAP', 'swap'));
    this.deathEl = h('div', { class: 'death', style: { display: 'none' } });
    this.el = h('div', { class: 'hud' }, this.scope, this.dmg, this.cross, this.hitm, this.amini, this.fpsEl, h('div', { class: 'tophud' }, this.topl, h('div', { class: 'topc' }, this.timer, this.score), this.feedEl), this.vitals, this.weapon, this.touchUI, this.center, this.notes, this.deathEl);
    this.shopEl = null; this.boardEl = null; this.c = {}; this.hitT = 0; this.shopDirty = false;
  }
  mount(root) { root.append(this.el); document.body.classList.toggle('touch', this.app.input.touch); }
  unmount() { this.el.remove(); this.closeShop(); this.toggleScore(false); }
  clear() { this.feedEl.replaceChildren(); this.center.replaceChildren(); this.notes.replaceChildren(); this.dmg.replaceChildren(); this.deathEl.style.display = 'none'; this.c = {}; this.closeShop(); this.toggleScore(false); }
  set(key, val, fn) { if (this.c[key] !== val) { this.c[key] = val; fn(val); } }

  update(dt) {
    const S = this.app.session; if (!S?.info) return; const B = S.body, W = WEAPONS[B.w], me = S.meP(), gm = S.info.gm;
    const hp = me ? me.hp : 0;
    this.set('hp', hp, v => { this.hpT.textContent = v; this.hpB.style.width = v + '%'; this.vitals.classList.toggle('low', v < 35); });
    this.set('ar', S.armor, v => { this.arT.textContent = v; this.arB.style.width = Math.min(100, v) + '%'; });
    this.set('he', S.helmet, v => { this.helm.style.display = v ? '' : 'none'; });
    this.set('cash', gm === 'dm' ? S.money : -1, v => { this.cash.textContent = v < 0 ? '' : money(v); this.cash.classList.remove('pop'); void this.cash.offsetWidth; this.cash.classList.add('pop'); if (this.shopEl) this.shopDirty = true; });
    this.set('w', B.w + S.finish, () => { this.wIcon.src = iconURL(B.w, S.finish); this.wName.textContent = W.name; });
    const reloading = B.rl > 0;
    this.set('ammo', reloading ? 'R' + Math.ceil(B.rl * 5) : B.am[B.w], () => { this.ammo.innerHTML = reloading ? '<span class="rl">RELOADING</span>' : `<b>${B.am[B.w]}</b><span>/${W.mag}</span>`; this.ammo.classList.toggle('lowammo', !reloading && B.am[B.w] <= W.mag * 0.25); this.amini.textContent = reloading ? 'RELOADING' : B.am[B.w]; this.amini.className = 'amini' + (reloading ? ' rl' : B.am[B.w] <= W.mag * 0.25 ? ' low' : ''); });
    this.set('own', B.own + '|' + S.want + '|' + gm, () => {
      this.slots.replaceChildren(...(gm === 'dm' ? WEAPONS.map((w, i) => ((B.own >> i) & 1) ? h('div', { class: 'slot' + (i === S.want ? ' on' : '') }, h('img', { src: iconURL(i, S.finish) })) : null).filter(Boolean) : []));
    });
    this.set('shopvis', gm === 'dm', v => { this.shopBtn.style.display = v ? '' : 'none'; });
    this.set('view', S.view, v => { this.viewBtn.textContent = v === 'fp' ? '👁 1st' : '🎥 3rd'; });
    this.set('adsb', S.ads, v => this.el.classList.toggle('aiming', !!v));
    // crosshair
    const alive = B.alive && S.phase !== 'end';
    this.set('cv', alive && !S.scoped, v => { this.cross.style.display = v ? '' : 'none'; this.amini.style.display = v ? '' : 'none'; });
    this.set('sc', S.scoped, v => { this.scope.style.display = v ? 'block' : 'none'; });
    this.set('hot', !!S.onEnemy, v => this.cross.classList.toggle('hot', v));
    const fpsOn = !!this.app.settings.get('showFps'); this.set('fpsOn', fpsOn, v => { this.fpsEl.style.display = v ? '' : 'none'; }); if (fpsOn && this.fc % 24 === 1) this.fpsEl.textContent = Math.round(this.app.fps || 0) + ' fps';
    const gap = Math.round(Math.max(3, Math.min(60, S.spreadPx)) + 3);
    this.set('gap', gap, v => this.cross.style.setProperty('--g', v + 'px'));
    if (this.hitT > 0) { this.hitT -= dt; if (this.hitT <= 0) this.hitm.className = 'hitm'; }
    // header
    this.set('tl', S.timeLeft, v => { this.timer.textContent = mmss(v); this.timer.classList.toggle('hot', v <= 30); });
    if ((this.fc = (this.fc || 0) + 1) % 8 === 1) {
    const ps = [...S.players.values()];
    let key, html;
    if (gm === 'gunrun') {
      const lead = ps.slice().sort((a, b) => b.lvl - a.lvl)[0], lvl = me ? me.lvl : 0, need = lvl >= GUNRUN.length - 1 ? 1 : GUNRUN_KILLS;
      key = `g${lvl}|${S.gp}|${lead.id}|${lead.lvl}`;
      html = () => `<span class="chip me">GUN ${Math.min(lvl + 1, GUNRUN.length)}/${GUNRUN.length} <small>${S.gp}/${need}</small></span><span class="chip">NEXT: ${lvl + 1 < GUNRUN.length ? WEAPONS[GUNRUN[lvl + 1]].cls : 'WIN!'}</span><span class="chip dim">👑 ${esc(lead.name)} ${Math.min(lead.lvl + 1, GUNRUN.length)}</span>`;
    } else if (S.info.nTeams) {
      const sc = new Array(S.info.nTeams).fill(0); for (const p of ps) sc[p.team] += p.k;
      key = 't' + sc.join(',');
      html = () => sc.map((v, t) => `<span class="chip team${t === S.myTeam ? ' me' : ''}" style="--tc:${TEAM_INFO[t].css}">${TEAM_INFO[t].name.toUpperCase()} <b>${v}</b></span>`).join('') + `<span class="chip dim">/ ${S.info.target}</span>`;
    } else {
      const sorted = ps.slice().sort((a, b) => b.k - a.k || a.d - b.d), rank = sorted.findIndex(p => p.id === S.me) + 1, lead = sorted[0];
      key = `f${rank}|${me?.k}|${lead.id}|${lead.k}`;
      html = () => `<span class="chip me">#${rank} YOU <b>${me?.k ?? 0}</b></span><span class="chip dim">👑 ${esc(lead.name)} <b>${lead.k}</b> / ${S.info.target}</span>`;
    }
    this.set('score', key, () => { this.score.innerHTML = html(); });
    }
    // death timer / shop refresh / scoreboard refresh
    if (this.deathEl.style.display !== 'none') this.set('resp', Math.ceil(S.resp), v => { const t = this.deathEl.querySelector('.resp'); if (t) t.textContent = v > 0 ? `Respawn in ${v}` : 'Respawning…'; });
    if (this.shopEl && this.shopDirty) this._renderShop();
    if (this.boardEl) { this.bt = (this.bt || 0) + dt; if (this.bt > 0.5) { this.bt = 0; this._renderBoard(); } }
  }

  hitMarker(head) { this.hitm.className = 'hitm on' + (head ? ' head' : ''); this.hitT = 0.16; }
  damageFrom(ang) { const d = h('i', { style: { transform: `rotate(${-ang}rad)` } }); this.dmg.append(d); setTimeout(() => d.remove(), 900); while (this.dmg.children.length > 5) this.dmg.firstChild.remove(); }
  feed(a, v, w, head, mine) {
    const S = this.app.session, col = p => (!p ? '#fff' : p.id === S.me ? '#ffd23a' : p.team >= 0 ? TEAM_INFO[p.team].css : '#e8edf2');
    const row = h('div', { class: 'frow' + (mine ? ' mine' : '') }, a && a !== v ? h('b', { style: { color: col(a) } }, a.name) : null, h('img', { src: iconURL(w) }), head ? h('span', { class: 'hs' }, '☠') : null, h('b', { style: { color: col(v) } }, v ? v.name : '?'));
    this.feedEl.append(row); setTimeout(() => row.remove(), 5200); while (this.feedEl.children.length > (this.app.input.touch ? 3 : 5)) this.feedEl.firstChild.remove();
  }
  kill(name, head, cash, streak) {
    const el = h('div', { class: 'killmsg' }, h('div', { class: 'k1' }, head ? '☠ HEADSHOT' : 'ELIMINATED'), h('div', { class: 'k2' }, name, cash ? h('span', null, ' +' + money(cash)) : null), streak ? h('div', { class: 'k3' }, streak) : null);
    this.center.replaceChildren(el); setTimeout(() => el.remove(), 1700);
  }
  banner(title, sub) { const el = h('div', { class: 'killmsg' }, h('div', { class: 'k3' }, title), h('div', { class: 'k2' }, sub || '')); this.center.replaceChildren(el); setTimeout(() => el.remove(), 2000); }
  big(text, cls = '') { const el = h('div', { class: 'bigmsg ' + cls }, text); this.center.replaceChildren(el); setTimeout(() => el.remove(), cls === 'hold' ? 6000 : 900); }
  note(text, kind = '') { const el = h('div', { class: 'note ' + kind }, text); this.notes.append(el); setTimeout(() => el.remove(), 2200); while (this.notes.children.length > 3) this.notes.firstChild.remove(); }
  death(killer, weapon, head) {
    const S = this.app.session;
    this.deathEl.replaceChildren(h('div', { class: 'd1' }, 'ELIMINATED'), h('div', { class: 'd2' }, killer ? `by ${killer} · ${weapon}${head ? ' · headshot' : ''}` : 'by your own rocket'), h('div', { class: 'resp' }, ''),
      S.info.gm === 'dm' ? h('button', { class: 'btn primary ui-block', onclick: () => this.toggleShop(true) }, '🛒 Spend your cash') : null);
    this.deathEl.style.display = ''; this.c.resp = null;
  }
  alive() { this.deathEl.style.display = 'none'; }

  // ---------------------------------------------------------------- shop
  toggleShop(force) { if (this.shopEl && force !== true) return this.closeShop(); if (this.app.session?.info.gm !== 'dm') return; if (!this.shopEl) { this.shopEl = h('div', { class: 'shop ui-block' }); this.el.append(this.shopEl); this.app.input.skipPause = true; this.app.input.unlock(); } this._renderShop(); this.app.audio.play('click'); }
  closeShop() { if (this.shopEl) { this.shopEl.remove(); this.shopEl = null; } }
  _renderShop() {
    const S = this.app.session, B = S.body, net = this.app.net; this.shopDirty = false;
    const bar = (l, v) => h('div', { class: 'stat' }, h('span', null, l), h('div', { class: 'sbar' }, h('i', { style: { width: Math.round(Math.min(1, v) * 100) + '%' } })));
    const cards = WEAPONS.map((w, i) => {
      const own = (B.own >> i) & 1, eq = S.want === i, can = S.money >= w.price;
      const dps = w.dmg * w.pellets * w.rpm / 60;
      return h('div', { class: 'card' + (own ? ' own' : '') + (eq ? ' eq' : '') + (!own && !can ? ' poor' : ''), onclick: () => { if (own) { S.equip(i); this.shopDirty = true; } else if (can) net.send({ t: 'buy', it: 'w' + i }); else this.app.audio.play('error'); } },
        h('div', { class: 'cn' }, h('b', null, w.name), h('small', null, w.cls)), h('img', { src: iconURL(i, S.finish) }),
        bar('DMG', w.dmg * w.pellets / 150), bar('RATE', w.rpm / 850), bar('RANGE', w.fall[1] > 900 ? 1 : w.fall[1] / 80), h('div', { class: 'cd' }, w.desc),
        h('div', { class: 'price' }, eq ? 'EQUIPPED' : own ? 'TAP TO EQUIP' : money(w.price)));
    });
    const armor = Object.values(ARMOR).map(a => {
      const has = a.id === 'helmet' ? S.helmet : S.armor >= a.armor, can = S.money >= a.price && B.alive;
      return h('div', { class: 'card arm' + (has ? ' own' : '') + (!has && !can ? ' poor' : ''), onclick: () => { if (!has) net.send({ t: 'buy', it: a.id }); } }, h('div', { class: 'cn' }, h('b', null, a.name)), h('div', { class: 'aic' }, a.id === 'helmet' ? '⛑' : a.id === 'heavy' ? '🛡' : '🦺'), h('div', { class: 'cd' }, a.desc), h('div', { class: 'price' }, has ? 'ACTIVE' : money(a.price)));
    });
    this.shopEl.replaceChildren(h('div', { class: 'shead' }, h('b', null, 'ARMORY'), h('span', { class: 'cash' }, money(S.money)), h('span', { class: 'hint' }, 'Kills pay $300 · headshots +$100 · chests $250'), h('button', { class: 'btn small', onclick: () => this.closeShop() }, '✕ Close')),
      h('div', { class: 'sgrid' }, ...cards), h('div', { class: 'shead2' }, 'ARMOR — lost when you die'), h('div', { class: 'sgrid arm' }, ...armor));
  }

  // ---------------------------------------------------------------- scoreboard
  toggleScore(v) { if (v === undefined) v = !this.boardEl; if (!v) { this.boardEl?.remove(); this.boardEl = null; return; } if (!this.boardEl) { this.boardEl = h('div', { class: 'board ui-block', onclick: () => this.toggleScore(false) }); this.el.append(this.boardEl); } this._renderBoard(); }
  _renderBoard() {
    const S = this.app.session; if (!S?.info) return;
    this.boardEl.replaceChildren(h('div', { class: 'bhead' }, `${MODES[S.info.gm].name} · ${MAPS[S.info.map].name}`, h('small', null, 'tap to close')), boardTable(S.info, [...S.players.values()], S.me));
  }
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Shared by the in-game scoreboard and the results screen. rows: [{id,name,team,k,d,lvl,isBot}] */
export function boardTable(info, rows, meId, awards) {
  const gun = info.gm === 'gunrun', sort = (a, b) => (gun ? b.lvl - a.lvl : 0) || b.k - a.k || a.d - b.d;
  const row = p => h('div', { class: 'brow' + (p.id === meId ? ' me' : '') }, h('span', { class: 'bn' }, `${p.name}${p.isBot ? ' · bot' : ''}`), gun ? h('span', null, 'L' + Math.min(p.lvl + 1, GUNRUN.length)) : null, h('span', null, p.k), h('span', null, p.d), awards ? h('span', { class: 'ba' }, (awards[p.id] || []).join(' ')) : null);
  const head = h('div', { class: 'brow hd' }, h('span', { class: 'bn' }, 'PLAYER'), gun ? h('span', null, 'GUN') : null, h('span', null, 'K'), h('span', null, 'D'), awards ? h('span', { class: 'ba' }) : null);
  if (!info.nTeams) return h('div', { class: 'btable' }, head, ...rows.slice().sort(sort).map(row));
  const teams = [];
  for (let t = 0; t < info.nTeams; t++) { const l = rows.filter(p => p.team === t).sort(sort); teams.push(h('div', { class: 'bteam', '--tc': TEAM_INFO[t].css }, h('div', { class: 'bth' }, TEAM_INFO[t].name.toUpperCase(), h('b', null, l.reduce((a, p) => a + p.k, 0))), ...l.map(row))); }
  return h('div', { class: 'btable' }, head, ...teams);
}
