// The plan and every way to change it. These functions change the plan they are
// given; the store hands them a copy, which is what makes undo work.
import { footprint, insideRoom, overlaps, tableSize } from './geometry.mjs';

export const VERSION = 2;
export const MAX_SEATS = 40;
const FT = 12;

export const FIXTURES = {
  dance: { name: 'Dance floor', w: 16 * FT, h: 16 * FT },
  bar: { name: 'Bar', w: 10 * FT, h: 3 * FT },
  band: { name: 'Band', w: 12 * FT, h: 6 * FT },
  buffet: { name: 'Buffet', w: 12 * FT, h: 3 * FT },
  cake: { name: 'Cake', w: 3 * FT, h: 3 * FT, shape: 'round' },
  gifts: { name: 'Gifts', w: 6 * FT, h: 2.5 * FT },
  entrance: { name: 'Entrance', w: 6 * FT, h: 2 * FT },
  pillar: { name: 'Pillar', w: 2 * FT, h: 2 * FT, shape: 'round' },
};

export const newId = () => crypto.randomUUID();
export const isComing = (guest) => guest.rsvp !== 'no';
export const byId = (list, id) => list.find((item) => item.id === id);

export function makeGuest(props = {}) {
  return { id: newId(), name: '', rsvp: 'pending', groups: [], party: '', meal: '', notes: '', ...props };
}

export function makeTable(props = {}) {
  const table = { id: newId(), name: '', shape: 'round', seats: 10, x: 0, y: 0, rot: 0, locked: false, ...props };
  table.seated = Array.from({ length: table.seats }, (_, i) => table.seated?.[i] ?? null);
  return table;
}

export function makeFixture(kind, props = {}) {
  const { name, w, h, shape = 'rect' } = FIXTURES[kind];
  return { id: newId(), kind, name, w, h, shape, x: 0, y: 0, rot: 0, ...props };
}

export function emptyPlan() {
  return {
    version: VERSION,
    title: 'Our wedding',
    room: { w: 70 * FT, h: 50 * FT },
    guests: [],
    tables: [],
    fixtures: [],
    rules: [],
  };
}

export function starterPlan({ tables = 10, seats = 10 } = {}) {
  const plan = emptyPlan();
  const cx = plan.room.w / 2;
  plan.tables.push(makeTable({ name: 'Sweethearts', shape: 'head', seats: 2, x: cx, y: 54, locked: true }));
  plan.fixtures.push(makeFixture('dance', { x: cx, y: 230 }));
  addTables(plan, tables, { seats });
  arrangeTables(plan);
  return plan;
}

// ---- Seating ----

export function seatMap(plan) {
  const map = new Map();
  for (const table of plan.tables) {
    table.seated.forEach((id, index) => id && map.set(id, { table, index }));
  }
  return map;
}

export function unseat(plan, guestId) {
  for (const table of plan.tables) {
    const i = table.seated.indexOf(guestId);
    if (i >= 0) table.seated[i] = null;
  }
}

// Seats one guest. With no index, uses the first empty chair. If the chair is
// taken, the two guests trade places. Returns false if the table is full.
export function seat(plan, guestId, tableId, index = null) {
  const table = byId(plan.tables, tableId);
  const from = seatMap(plan).get(guestId);
  if (index === null) {
    if (from?.table === table) return true;
    index = table.seated.indexOf(null);
    if (index < 0) return false;
  }
  const other = table.seated[index];
  if (other === guestId) return true;
  if (from) from.table.seated[from.index] = other;
  table.seated[index] = guestId;
  return true;
}

// Seats several guests at one table, starting from a chair if one is given.
// Never moves anyone already sitting there. Returns the guests who didn't fit.
export function seatMany(plan, guestIds, tableId, index = 0) {
  const table = byId(plan.tables, tableId);
  const left = [];
  for (const id of guestIds) {
    if (table.seated.includes(id)) continue;
    let free = table.seated.indexOf(null, index);
    if (free < 0) free = table.seated.indexOf(null);
    if (free < 0) left.push(id);
    else {
      unseat(plan, id);
      table.seated[free] = id;
    }
  }
  return left;
}

export function removeGuests(plan, ids) {
  const gone = new Set(ids);
  ids.forEach((id) => unseat(plan, id));
  plan.guests = plan.guests.filter((g) => !gone.has(g.id));
  plan.rules = plan.rules.filter((r) => !gone.has(r.a) && !gone.has(r.b));
}

export function setRule(plan, kind, a, b) {
  if (a === b) return;
  plan.rules = plan.rules.filter((r) => !((r.a === a && r.b === b) || (r.a === b && r.b === a)));
  if (kind) plan.rules.push({ id: newId(), kind, a, b });
}

// ---- Tables ----

// Changes how many chairs a table has. Guests in removed chairs move to empty
// ones; anyone left over goes back to the guest list. Returns how many did.
export function resizeTable(plan, tableId, seats) {
  const table = byId(plan.tables, tableId);
  seats = Math.min(MAX_SEATS, Math.max(1, Math.round(seats) || 1));
  const cut = table.seated.slice(seats).filter(Boolean);
  table.seats = seats;
  table.seated = Array.from({ length: seats }, (_, i) => table.seated[i] ?? null);
  return seatMany(plan, cut, tableId).length;
}

export function nextTableName(plan) {
  const used = new Set(plan.tables.map((t) => t.name));
  let n = 1;
  while (used.has(`Table ${n}`)) n++;
  return `Table ${n}`;
}

export function addTables(plan, count, props = {}) {
  return Array.from({ length: count }, () => {
    const table = makeTable({ name: nextTableName(plan), ...props });
    Object.assign(table, freeSpot(plan, table));
    plan.tables.push(table);
    return table;
  });
}

export function addFixture(plan, kind) {
  const fixture = makeFixture(kind);
  Object.assign(fixture, freeSpot(plan, fixture));
  plan.fixtures.push(fixture);
  return fixture;
}

const AISLE = 24; // clear floor kept on each side of an item

// The open spot nearest the middle of the room. Makes the room longer if there
// is none.
export function freeSpot(plan, item) {
  const { room } = plan;
  const taken = [...plan.tables, ...plan.fixtures].map((other) => footprint(other, AISLE));
  for (;;) {
    let best = null;
    for (let y = 24; y < room.h; y += 12) {
      for (let x = 24; x < room.w; x += 12) {
        const d = Math.hypot(x - room.w / 2, y - room.h / 2);
        if (best && d >= best.d) continue;
        const spot = footprint({ ...item, x, y }, AISLE);
        if (insideRoom(spot, room) && !taken.some((t) => overlaps(spot, t))) best = { x, y, d };
      }
    }
    if (best) return { x: best.x, y: best.y };
    room.h += 10 * FT;
    if (room.w < tableDepth(item)) room.w = tableDepth(item);
  }
}

const tableDepth = (item) => {
  const { w, h } = 'seats' in item ? tableSize(item) : item;
  return Math.max(w, h) + 2 * (AISLE + 36);
};

// Lines the unlocked tables up in even rows around everything else.
export function arrangeTables(plan) {
  const moving = plan.tables.filter((t) => !t.locked);
  if (!moving.length) return;
  const { room } = plan;
  const fixed = [...plan.fixtures, ...plan.tables.filter((t) => t.locked)].map((i) => footprint(i, AISLE));
  // Every cell fits the biggest table, so the rows come out straight.
  const boxes = moving.map((t) => {
    const f = footprint({ ...t, x: 0, y: 0 }, AISLE);
    return { w: 2 * Math.max(...f.map((p) => Math.abs(p.x))), h: 2 * Math.max(...f.map((p) => Math.abs(p.y))) };
  });
  const cw = Math.max(...boxes.map((b) => b.w));
  const ch = Math.max(...boxes.map((b) => b.h));
  room.w = Math.max(room.w, Math.ceil(cw / 12) * 12);
  for (;;) {
    const cols = Math.floor(room.w / cw);
    const rows = Math.floor(room.h / ch);
    const cells = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = Math.round(((c + 0.5) * room.w) / cols);
        const y = Math.round(((r + 0.5) * room.h) / rows);
        const box = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => ({ x: x + (sx * cw) / 2, y: y + (sy * ch) / 2 }));
        if (!fixed.some((f) => overlaps(box, f))) cells.push({ x, y });
      }
    }
    if (cells.length >= moving.length) {
      // Take the cells nearest the middle, then number them row by row.
      const near = (p) => Math.hypot(p.x - room.w / 2, p.y - room.h / 2);
      const chosen = cells.sort((a, b) => near(a) - near(b)).slice(0, moving.length);
      chosen.sort((a, b) => a.y - b.y || a.x - b.x);
      moving.forEach((t, i) => Object.assign(t, chosen[i]));
      return;
    }
    room.h += 5 * FT;
  }
}

// ---- Counts ----

export function counts(plan) {
  const seated = seatMap(plan);
  const coming = plan.guests.filter(isComing);
  const seats = plan.tables.reduce((sum, t) => sum + t.seats, 0);
  return {
    guests: plan.guests.length,
    coming: coming.length,
    pending: plan.guests.filter((g) => g.rsvp === 'pending').length,
    declined: plan.guests.length - coming.length,
    seated: coming.filter((g) => seated.has(g.id)).length,
    unseated: coming.filter((g) => !seated.has(g.id)).length,
    seats,
    free: seats - seated.size,
  };
}

export const lastName = (name) => name.trim().split(/\s+/).at(-1) || '';
export const byLastName = (a, b) =>
  lastName(a.name).localeCompare(lastName(b.name)) || a.name.localeCompare(b.name);
export const byTableName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });

export function initials(name) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = (word) => [...word][0] ?? '';
  return (first(parts[0] ?? '?') + (parts.length > 1 ? first(parts.at(-1)) : '')).toUpperCase();
}

export function tally(values) {
  const map = new Map();
  values.forEach((v) => map.set(v, (map.get(v) ?? 0) + 1));
  return [...map].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
