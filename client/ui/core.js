// Tiny DOM toolkit used by all screens.
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('--')) el.style.setProperty(k, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) { if (c === null || c === undefined || c === false) continue; el.append(c instanceof Node ? c : document.createTextNode(String(c))); }
  return el;
}
export const $ = (sel, root = document) => root.querySelector(sel);

let toastBox;
export function toast(msg, kind = '') {
  if (!toastBox) { toastBox = h('div', { class: 'toastbox' }); document.getElementById('ui').append(toastBox); }
  if (!toastBox.isConnected) document.getElementById('ui').append(toastBox);
  const t = h('div', { class: 'toast ' + kind }, msg);
  toastBox.append(t); setTimeout(() => t.remove(), 3700);
  while (toastBox.children.length > 4) toastBox.firstChild.remove();
}

export function modal(content, { onClose, dismissable = true } = {}) {
  const bg = h('div', { class: 'modal-bg' });
  const box = h('div', { class: 'modal panel' }, content);
  bg.append(box);
  const close = () => { bg.remove(); onClose?.(); };
  if (dismissable) bg.addEventListener('pointerdown', e => { if (e.target === bg) close(); });
  document.getElementById('ui').append(bg);
  return close;
}
export function confirmBox(title, text, okLabel, onOk, danger = false) {
  let close;
  const c = h('div', { class: 'col' }, h('h2', null, title), h('div', { class: 'muted' }, text),
    h('div', { class: 'row', style: { justifyContent: 'flex-end', marginTop: '8px' } },
      h('button', { class: 'btn', onclick: () => close() }, 'Cancel'),
      h('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), onclick: () => { close(); onOk(); } }, okLabel)));
  close = modal(c);
}

export const fmt = n => (n >= 10000 ? (n / 1000).toFixed(1) + 'k' : String(Math.round(n)));
export function timeLeft(ms) {
  const s = Math.max(0, Math.floor(ms / 1000)), d = Math.floor(s / 86400), hh = Math.floor(s % 86400 / 3600), mm = Math.floor(s % 3600 / 60);
  return d ? `${d}d ${hh}h` : hh ? `${hh}h ${mm}m` : `${mm}m`;
}

export const ICONS = {
  pulse: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff3d0" stroke-width="2" stroke-linecap="round"><path d="M5 17c3-8 11-8 14 0"/><path d="M8 13c2-4 6-4 8 0"/><circle cx="12" cy="18" r="1.6" fill="#ffd27a" stroke="none"/></svg>',
  dash: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff3d0" stroke-width="2" stroke-linecap="round"><path d="M4 12h9"/><path d="M6 8h6"/><path d="M6 16h6"/><path d="M14 7l5 5-5 5"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="#fff3d0"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
  ping: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff3d0" stroke-width="2"><path d="M12 21s-6-6-6-11a6 6 0 0 1 12 0c0 5-6 11-6 11z"/><circle cx="12" cy="10" r="2"/></svg>',
};
export const ABILITY_ICON = { bastion: '🛡️', sanctuary: '💠', flaredash: '☄️', blink: '✨', flask: '🧪', brew: '⚗️', lamppost: '🏮', snare: '🪤' };
export const WICK_ICON = { warden: '🛡️', seeker: '🏹', alchemist: '🧪', tinker: '🔧' };
