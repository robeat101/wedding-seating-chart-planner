// Dragging guests between the list, the room and the details panel. Anything
// with data-drop ("seat", "table" or "pool") can take a drop.
import { h } from './dom.mjs';

const THRESHOLD = 5;

export function dragGuests(event, { label, dot, onDrop }) {
  const start = { x: event.clientX, y: event.clientY };
  const { pointerId } = event;
  let ghost = null;
  let over = null;

  const mark = (el) => {
    if (over === el) return;
    over?.classList.remove('drop');
    over = el;
    over?.classList.add('drop');
  };
  const find = (e) => document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-drop]') ?? null;
  const move = (e) => {
    if (e.pointerId !== pointerId) return;
    if (!ghost) {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < THRESHOLD) return;
      ghost = h('div', { class: 'ghost' }, dot, label);
      document.body.append(ghost);
      document.body.classList.add('dragging');
    }
    ghost.style.left = `${e.clientX}px`;
    ghost.style.top = `${e.clientY}px`;
    mark(find(e));
  };
  const stop = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', stop);
    window.removeEventListener('keydown', key, true);
    mark(null);
    document.body.classList.remove('dragging');
    ghost?.remove();
  };
  const up = (e) => {
    if (e.pointerId !== pointerId) return;
    const dragged = ghost !== null;
    const target = dragged ? find(e) : null;
    stop();
    if (!dragged) return;
    // The browser still sends a click after a drag; swallow it.
    const swallow = (c) => { c.stopPropagation(); c.preventDefault(); };
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, true), 0);
    if (target) {
      const { drop, to, seat } = target.dataset;
      onDrop({ kind: drop, tableId: to, index: seat === undefined ? null : Number(seat) });
    }
  };
  const key = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      stop();
    }
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', stop);
  window.addEventListener('keydown', key, true);
}
