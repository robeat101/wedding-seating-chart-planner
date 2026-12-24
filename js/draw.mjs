// Draws a plan as SVG. The room view and the printed floor plan both use this.
import { s } from './dom.mjs';
import { CHAIR, seatPositions, tableSize } from './geometry.mjs';
import { byId, initials } from './model.mjs';

const STRIPE = 60;

function patterns() {
  const p = 12;
  return s('defs', null,
    s('pattern', { id: 'stripes', width: STRIPE * 2, height: STRIPE, patternUnits: 'userSpaceOnUse' },
      s('rect', { class: 'stripe-a', width: STRIPE, height: STRIPE }),
      s('rect', { class: 'stripe-b', x: STRIPE, width: STRIPE, height: STRIPE })),
    s('pattern', { id: 'parquet', width: p * 2, height: p * 2, patternUnits: 'userSpaceOnUse' },
      s('rect', { class: 'parquet-a', width: p * 2, height: p * 2 }),
      s('rect', { class: 'parquet-b', width: p, height: p }),
      s('rect', { class: 'parquet-b', x: p, y: p, width: p, height: p })));
}

// Fits a label to a width: on one line if it can be, slightly smaller if that
// helps, then on two lines, and shortened only as a last resort.
export function fitLabel(text, width, size, maxLines) {
  const room = (px) => Math.max(3, Math.floor(width / (px * 0.52)));
  const smallest = Math.round(size * 0.72);
  const words = text.split(/\s+/);
  for (let lines = 1; lines <= Math.min(maxLines, words.length); lines++) {
    for (let px = size; px >= smallest; px--) {
      const split = wrap(words, room(px), lines);
      if (split) return { lines: split, size: px };
    }
  }
  return { lines: [`${text.slice(0, room(smallest) - 1).trimEnd()}…`], size: smallest };
}

function wrap(words, max, maxLines) {
  const lines = [];
  for (const word of words) {
    const joined = lines.length ? `${lines.at(-1)} ${word}` : word;
    if (lines.length && joined.length <= max) lines[lines.length - 1] = joined;
    else lines.push(word);
  }
  return lines.length <= maxLines && lines.every((l) => l.length <= max) ? lines : null;
}

const upright = (rot) => {
  const r = ((rot % 360) + 360) % 360;
  return r > 90 && r <= 270 ? 180 : 0;
};
const slab = (item, w, h, cls) => item.shape === 'round'
  ? s('circle', { class: cls, r: w / 2 })
  : s('rect', { class: cls, x: -w / 2, y: -h / 2, width: w, height: h, rx: cls === 'linen' ? 4 : 2 });

function label(item, w, h) {
  const isTable = 'seats' in item;
  const round = item.shape === 'round';
  const { lines, size } = fitLabel(item.name, w * (round ? 0.86 : 0.94), item.kind === 'dance' ? 14 : 11, h >= 44 ? 2 : 1);
  const step = size + 1;
  let y = -(lines.length * step + (isTable ? 10 : 0)) / 2 + step / 2;
  const out = lines.map((line) => {
    const node = s('text', { class: isTable ? 'table-name' : '', y, style: { 'font-size': `${size}px` } }, line);
    y += step;
    return node;
  });
  if (isTable) {
    const count = `${item.seated.filter(Boolean).length}/${item.seats}`;
    out.push(s('text', { class: 'table-count', y: y - 1 }, count));
    if (item.locked) {
      out.push(s('path', { class: 'lock', transform: `translate(${count.length * 2.3 + 6} ${y - 2})`, d: 'M-2.6 0h5.2v3.6h-5.2ZM-1.7 0v-1.3a1.7 1.7 0 0 1 3.4 0V0' }));
    }
  }
  return s('g', { transform: `rotate(${round ? 0 : upright(item.rot)})` }, out);
}

// `look` says how each guest is shown: { color(guest), chairClass(guest) }.
export function drawPlan(plan, look, { interactive = false, selected = new Set() } = {}) {
  const item = (thing, kind, body, extra) => s('g', {
    class: `item ${kind} ${thing.kind ?? ''} ${selected.has(thing.id) ? 'selected' : ''}`,
    transform: `translate(${thing.x} ${thing.y})`,
    [`data-${kind}`]: thing.id,
    'data-key': thing.id,
    ...(interactive ? { tabindex: 0, role: 'button', 'aria-pressed': String(selected.has(thing.id)) } : {}),
    ...extra,
  }, body);

  const fixtures = plan.fixtures.map((f) => item(f, 'fixture',
    s('g', { transform: `rotate(${f.shape === 'round' ? 0 : f.rot})` }, slab(f, f.w, f.h, 'slab'), label(f, Math.max(f.w, 30), f.h)),
    interactive && { 'aria-label': f.name }));

  const tables = plan.tables.map((t) => {
    const { w, h } = tableSize(t);
    const taken = t.seated.filter(Boolean).length;
    const chairs = seatPositions(t).map((p, i) => {
      const guest = t.seated[i] && byId(plan.guests, t.seated[i]);
      const at = { class: `chair ${guest ? 'taken' : ''} ${look.chairClass?.(guest) ?? ''}`, transform: `translate(${p.x} ${p.y})`, 'data-seat': i, 'data-drop': 'seat', 'data-to': t.id };
      if (!guest) return s('g', at, s('circle', { r: CHAIR / 2 }));
      at['data-guest'] = guest.id;
      const anchor = p.nx > 0.35 ? 'start' : p.nx < -0.35 ? 'end' : 'middle';
      const name = guest.name.split(/\s+/)[0];
      return s('g', at,
        s('circle', { r: CHAIR / 2, style: { fill: look.color(guest) } }),
        s('text', null, initials(guest.name)),
        s('text', { class: 'full', x: p.nx * 13, y: p.ny * 16, style: { 'text-anchor': anchor } }, name.length > 11 ? `${name.slice(0, 10)}…` : name));
    });
    return item(t, 'table', [
      ...chairs,
      s('g', { transform: `rotate(${t.shape === 'round' ? 0 : t.rot})` },
        slab(t, w, h, 'linen'),
        label(t, w, h)),
    ], { 'data-drop': 'table', 'data-to': t.id, ...(interactive && { 'aria-label': `${t.name}, ${taken} of ${t.seats} seats taken` }) });
  });

  const { w, h } = plan.room;
  return [
    patterns(),
    s('rect', { class: 'lawn', width: w, height: h }),
    s('rect', { class: 'chalk', width: w, height: h }),
    ...fixtures,
    ...tables,
  ];
}
