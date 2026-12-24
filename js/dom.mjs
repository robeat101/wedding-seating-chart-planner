// Small helpers for building the page.
const SVG = 'http://www.w3.org/2000/svg';

function build(el, props, kids) {
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'style') for (const [k, v] of Object.entries(value)) el.style.setProperty(k, v);
    else if (key === 'value') el.value = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
  return el;
}

export const h = (tag, props, ...kids) => {
  const el = build(document.createElement(tag), props, kids);
  // A select only accepts its value once its options exist.
  if (tag === 'select' && props?.value !== undefined) el.value = props.value;
  return el;
};
export const s = (tag, props, ...kids) => build(document.createElementNS(SVG, tag), props, kids);

const ICONS = {
  undo: 'M8 5 4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'm16 5 4 4-4 4M20 9H10a6 6 0 0 0 0 12h3',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  close: 'm6 6 12 12M18 6 6 18',
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  alert: 'M12 7v6M12 17v.01M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z',
};
export const icon = (name) =>
  s('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, s('path', { d: ICONS[name] }));

export const iconButton = (name, label, onclick, props = {}) =>
  h('button', { type: 'button', class: 'btn icon', 'aria-label': label, title: label, onclick, ...props }, icon(name));

// Replaces what's inside `el`, keeping the keyboard focus on the same control.
// Controls that should keep it need a data-key.
export function swap(el, ...kids) {
  const active = el.contains(document.activeElement) ? document.activeElement : null;
  const key = active?.closest('[data-key]')?.getAttribute('data-key');
  el.replaceChildren(...kids.flat(Infinity).filter(Boolean));
  if (key) el.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}

const hideTimers = new Map();
export function toast(text, action) {
  const box = document.getElementById('toasts');
  const el = h('div', { class: 'toast', 'data-action': Boolean(action) }, text, action && h('button', { type: 'button', onclick: () => { el.remove(); action.run(); } }, action.label));
  box.append(el);
  while (box.children.length > 2) box.firstChild.remove();
  const hide = () => hideTimers.set(el, setTimeout(() => el.remove(), action ? 9000 : 5000));
  el.addEventListener('pointerenter', () => clearTimeout(hideTimers.get(el)));
  el.addEventListener('pointerleave', hide);
  hide();
}

// An offer like "Undo" only makes sense until the plan changes again.
export function dropOffers() {
  document.querySelectorAll('.toast[data-action]').forEach((el) => el.remove());
}

export function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function pickFile(accept) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept, onchange: () => resolve(input.files[0] ?? null), oncancel: () => resolve(null) });
    input.click();
  });
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
