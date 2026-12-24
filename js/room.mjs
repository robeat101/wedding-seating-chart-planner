// The room view: panning, zooming, and moving tables around.
import { COLOR_BY } from './colors.mjs';
import { h, iconButton, s, swap } from './dom.mjs';
import { drawPlan } from './draw.mjs';
import { byId } from './model.mjs';

const NAMES_FROM = 1.55; // zoom level where first names appear
const SNAP = 6;

export function createRoom(app, root) {
  const world = s('g');
  const guides = s('g');
  const svg = s('svg', { 'aria-label': 'Floor plan', role: 'group' }, world, guides);
  const hint = h('div', { class: 'hint', hidden: true });
  const legend = h('div', { class: 'legend' });
  const tip = h('div', { class: 'tip', hidden: true });
  const view = { x: 0, y: 0, k: 1, fitted: true };

  const zoomButtons = h('div', { class: 'zoom' },
    iconButton('minus', 'Zoom out', () => zoomBy(1 / 1.35), { class: 'btn plain icon' }),
    iconButton('fit', 'Fit the whole room', fit, { class: 'btn plain icon' }),
    iconButton('plus', 'Zoom in', () => zoomBy(1.35), { class: 'btn plain icon' }));
  root.append(svg, hint, legend, zoomButtons);
  document.body.append(tip);

  // ---- View ----
  function applyView() {
    const t = `translate(${view.x} ${view.y}) scale(${view.k})`;
    world.setAttribute('transform', t);
    guides.setAttribute('transform', t);
    svg.classList.toggle('names', view.k >= NAMES_FROM);
  }
  function fit() {
    const { w, h: height } = app.plan.room;
    const W = root.clientWidth;
    const H = root.clientHeight;
    if (!W || !H) return;
    const bottom = Math.max(64, legend.offsetHeight + 28);
    view.k = Math.max(0.05, Math.min((W - 32) / w, (H - 16 - bottom) / height));
    view.x = (W - w * view.k) / 2;
    view.y = (H - bottom + 16 - height * view.k) / 2;
    view.fitted = true;
    applyView();
  }
  function zoomAt(px, py, factor) {
    const k = Math.min(6, Math.max(0.15, view.k * factor));
    view.x = px - ((px - view.x) * k) / view.k;
    view.y = py - ((py - view.y) * k) / view.k;
    view.k = k;
    view.fitted = false;
    applyView();
  }
  const zoomBy = (f) => zoomAt(root.clientWidth / 2, root.clientHeight / 2, f);
  const local = (e) => {
    const box = svg.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  function show(item) {
    const x = item.x * view.k + view.x;
    const y = item.y * view.k + view.y;
    const pad = 80;
    if (x > pad && y > pad && x < root.clientWidth - pad && y < root.clientHeight - pad) return;
    view.x = root.clientWidth / 2 - item.x * view.k;
    view.y = root.clientHeight / 2 - item.y * view.k;
    view.fitted = false;
    applyView();
  }
  new ResizeObserver(() => view.fitted && fit()).observe(root);
  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = local(e);
    const unit = e.deltaMode === 1 ? 16 : 1;
    if (e.ctrlKey || e.metaKey) return zoomAt(p.x, p.y, Math.exp(-e.deltaY * unit * 0.008));
    view.x -= e.deltaX * unit;
    view.y -= e.deltaY * unit;
    view.fitted = false;
    applyView();
  }, { passive: false });

  // ---- Pointer ----
  const pointers = new Map();
  let gesture = null;
  const itemOf = (id) => byId(app.plan.tables, id) ?? byId(app.plan.fixtures, id);

  svg.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    tip.hidden = true;
    pointers.set(e.pointerId, local(e));
    if (pointers.size === 2) {
      gesture?.cancel?.();
      gesture = { type: 'pinch' };
      return;
    }
    if (pointers.size > 2) return;
    const chair = e.target.closest('[data-seat]');
    const el = e.target.closest('[data-table], [data-fixture]');
    const id = el?.dataset.table ?? el?.dataset.fixture;
    const guestId = chair?.dataset.guest;
    const mouse = e.pointerType !== 'touch';
    const start = local(e);
    gesture = { type: 'press', start, chair, id, guestId, el };
    // By touch, only something already selected can be dragged. Otherwise it
    // would be too easy to move a table while scrolling around.
    if (guestId && (mouse || app.isSelected(guestId))) {
      app.dragFrom(e, guestId);
      gesture.dragsGuest = true;
    } else if (id && !chair && (mouse || app.isSelected(id))) gesture.canMove = true;
  });

  window.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    const before = pointers.get(e.pointerId);
    const p = local(e);
    if (gesture?.type === 'pinch' && pointers.size === 2) {
      const other = [...pointers].find(([id]) => id !== e.pointerId)[1];
      const was = Math.hypot(before.x - other.x, before.y - other.y);
      const now = Math.hypot(p.x - other.x, p.y - other.y);
      view.x += (p.x - before.x) / 2;
      view.y += (p.y - before.y) / 2;
      zoomAt((p.x + other.x) / 2, (p.y + other.y) / 2, now / Math.max(was, 1));
    }
    pointers.set(e.pointerId, p);
    if (!gesture || gesture.type === 'pinch') return;
    if (gesture.type === 'press' && Math.hypot(p.x - gesture.start.x, p.y - gesture.start.y) >= 5) {
      if (gesture.dragsGuest) gesture = { type: 'guest' };
      else if (gesture.canMove) beginMove(gesture);
      else {
        gesture = { type: 'pan' };
        svg.classList.add('panning');
      }
    }
    if (gesture.type === 'pan') {
      view.x += p.x - before.x;
      view.y += p.y - before.y;
      view.fitted = false;
      applyView();
    }
    if (gesture.type === 'move') gesture.to(p, e.altKey);
  });

  const finish = (e) => {
    if (!pointers.delete(e.pointerId)) return;
    const done = gesture;
    if (pointers.size) return;
    gesture = null;
    svg.classList.remove('panning');
    if (done?.type === 'move') e.type === 'pointerup' ? done.commit() : done.cancel();
    if (done?.type === 'press' && e.type === 'pointerup') app.tap(done.chair
      ? { tableId: done.id, index: Number(done.chair.dataset.seat), guestId: done.guestId }
      : { itemId: done.id }, e);
  };
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);

  function beginMove({ id, el, start }) {
    const item = itemOf(id);
    const others = [...app.plan.tables, ...app.plan.fixtures].filter((o) => o.id !== id);
    let spot = { x: item.x, y: item.y };
    app.select('seats' in item ? 'table' : 'fixture', [id]);
    const place = () => {
      const node = world.querySelector(`[data-key="${id}"]`) ?? el;
      node.setAttribute('transform', `translate(${spot.x} ${spot.y})`);
    };
    gesture = {
      type: 'move',
      to(p, free) {
        const raw = { x: item.x + (p.x - start.x) / view.k, y: item.y + (p.y - start.y) / view.k };
        const lines = [];
        for (const axis of ['x', 'y']) {
          if (free) spot[axis] = raw[axis];
          else {
            const size = axis === 'x' ? app.plan.room.w : app.plan.room.h;
            const near = [size / 2, ...others.map((o) => o[axis])]
              .filter((v) => Math.abs(v - raw[axis]) < 7 / view.k)
              .sort((a, b) => Math.abs(a - raw[axis]) - Math.abs(b - raw[axis]))[0];
            spot[axis] = near ?? Math.round(raw[axis] / SNAP) * SNAP;
            if (near !== undefined) {
              const { w, h: H } = app.plan.room;
              lines.push(s('line', axis === 'x'
                ? { class: 'guide', x1: near, x2: near, y1: 0, y2: H }
                : { class: 'guide', x1: 0, x2: w, y1: near, y2: near }));
            }
          }
        }
        spot = clamp(spot);
        guides.replaceChildren(...lines);
        place();
      },
      commit() {
        guides.replaceChildren();
        app.moveItem(id, spot);
      },
      cancel() {
        guides.replaceChildren();
        spot = { x: item.x, y: item.y };
        place();
      },
    };
  }
  const clamp = ({ x, y }) => ({
    x: Math.min(app.plan.room.w, Math.max(0, x)),
    y: Math.min(app.plan.room.h, Math.max(0, y)),
  });

  svg.addEventListener('pointermove', (e) => {
    const id = !pointers.size && e.pointerType === 'mouse' && e.target.closest('[data-guest]')?.dataset.guest;
    const guest = id && byId(app.plan.guests, id);
    tip.hidden = !guest;
    if (!guest) return;
    tip.textContent = [guest.name, guest.party, guest.groups.join(', '), guest.meal, guest.notes].filter(Boolean).join('\n');
    tip.style.left = `${Math.min(e.clientX + 14, innerWidth - 250)}px`;
    tip.style.top = `${Math.min(e.clientY + 16, innerHeight - 120)}px`;
  });
  svg.addEventListener('pointerleave', () => (tip.hidden = true));

  svg.addEventListener('keydown', (e) => {
    const id = e.target.closest('.item')?.dataset.key;
    if (!id) return;
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (step) {
      e.preventDefault();
      const item = itemOf(id);
      const by = e.shiftKey ? 24 : SNAP;
      app.moveItem(id, clamp({ x: item.x + step[0] * by, y: item.y + step[1] * by }));
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      app.tap({ itemId: id }, e);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      app.removeItem(id);
    }
  });

  // ---- Drawing ----
  let roomSize = '';
  function render() {
    const { plan, ui, key, issues } = app;
    const bad = new Set(issues.filter((i) => i.level === 'bad').flatMap((i) => i.guests));
    const waiting = app.waiting();
    const query = ui.query.trim().toLowerCase();
    const look = {
      color: key.color,
      chairClass(guest) {
        if (!guest) return waiting.length ? 'waiting' : '';
        const dim = (query && !guest.name.toLowerCase().includes(query))
          || (ui.highlight !== null && key.valueOf(guest) !== ui.highlight);
        return `${bad.has(guest.id) ? 'bad' : ''} ${app.isSelected(guest.id) ? 'selected' : ''} ${dim ? 'dim' : ''}`;
      },
    };
    swap(world, drawPlan(plan, look, { interactive: true, selected: new Set(ui.sel.type === 'guests' ? [] : ui.sel.ids) }));

    hint.hidden = !waiting.length;
    if (waiting.length) {
      const who = waiting.length === 1 ? byId(plan.guests, waiting[0]).name : `${waiting.length} guests`;
      hint.textContent = `Pick a table or an empty chair for ${who}`;
    }
    legend.hidden = !plan.guests.length;
    swap(legend,
      h('select', { 'aria-label': 'Color guests by', 'data-key': 'by', value: ui.by, onchange: (e) => { ui.by = e.target.value; ui.highlight = null; app.render(); } },
        Object.entries(COLOR_BY).map(([v, text]) => h('option', { value: v }, text))),
      key.entries.map(({ value, label, color }) => h('button', {
        type: 'button', 'data-key': `v:${value}`, 'aria-pressed': String(ui.highlight === value), title: `Show only ${label}`,
        onclick: () => { ui.highlight = ui.highlight === value ? null : value; app.render(); },
      }, h('span', { class: 'dot', style: { '--c': color } }), label)));

    const size = `${plan.room.w}x${plan.room.h}`;
    if (view.fitted || size !== roomSize) {
      roomSize = size;
      fit();
    }
  }
  return { render, fit, show };
}
