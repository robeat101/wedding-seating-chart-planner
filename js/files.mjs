// Saved plans: reading, checking and upgrading them.
import { parseRsvp } from './csv.mjs';
import { emptyPlan, FIXTURES, makeFixture, makeGuest, makeTable, MAX_SEATS, newId, VERSION } from './model.mjs';

export function readPlan(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('That file isn’t a saved plan.');
  }
  if (data?.version > VERSION) throw new Error('That plan was made with a newer version of this app.');
  if (data?.version === VERSION) return clean(data);
  if (data?.tableAssignments) return clean(fromFirstVersion(data));
  throw new Error('That file isn’t a saved plan.');
}

const str = (v, fallback = '') => (typeof v === 'string' ? v : fallback);
const num = (v, fallback, min = -1e5, max = 1e5) =>
  Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

// Rebuilds a plan from its known fields, so a damaged or hand-edited file can't
// put the app in a state it doesn't expect.
function clean(data) {
  const plan = emptyPlan();
  plan.title = str(data.title, plan.title);
  plan.room = { w: num(data.room?.w, plan.room.w, 120, 6000), h: num(data.room?.h, plan.room.h, 120, 6000) };
  const seen = new Set();
  const freshId = (id) => {
    const ok = typeof id === 'string' && id && !seen.has(id) ? id : newId();
    seen.add(ok);
    return ok;
  };
  plan.guests = list(data.guests).map((g) => makeGuest({
    id: freshId(g.id),
    name: str(g.name, 'Guest'),
    rsvp: ['yes', 'no', 'pending'].includes(g.rsvp) ? g.rsvp : 'pending',
    groups: Array.isArray(g.groups) ? g.groups.filter((x) => typeof x === 'string' && x) : [],
    party: str(g.party),
    meal: str(g.meal),
    notes: str(g.notes),
  }));
  const guests = new Set(plan.guests.map((g) => g.id));
  const seated = new Set();
  plan.tables = list(data.tables).map((t) => makeTable({
    id: freshId(t.id),
    name: str(t.name, 'Table'),
    shape: ['round', 'long', 'head'].includes(t.shape) ? t.shape : 'round',
    seats: Math.round(num(t.seats, 10, 1, MAX_SEATS)),
    x: num(t.x, 0),
    y: num(t.y, 0),
    rot: num(t.rot, 0),
    locked: t.locked === true,
    seated: (Array.isArray(t.seated) ? t.seated : []).map((id) => {
      if (!guests.has(id) || seated.has(id)) return null;
      seated.add(id);
      return id;
    }),
  }));
  plan.fixtures = list(data.fixtures).filter((f) => Object.hasOwn(FIXTURES, f.kind)).map((f) => {
    const base = makeFixture(f.kind);
    return {
      ...base,
      id: freshId(f.id),
      name: str(f.name, base.name),
      x: num(f.x, 0),
      y: num(f.y, 0),
      w: num(f.w, base.w, 12, 6000),
      h: num(f.h, base.h, 12, 6000),
      rot: num(f.rot, 0),
    };
  });
  plan.rules = list(data.rules)
    .filter((r) => ['together', 'apart'].includes(r.kind) && guests.has(r.a) && guests.has(r.b) && r.a !== r.b)
    .map(({ kind, a, b }) => ({ id: newId(), kind, a, b }));
  return plan;
}

// The first version of the app had numbered tables of 12 in fixed positions,
// measured in pixels. One pixel becomes one inch.
function fromFirstVersion(data) {
  const guests = Object.entries(data.guestData ?? {}).map(([id, g]) => ({
    id,
    name: str(g?.name, 'Guest'),
    rsvp: parseRsvp(str(g?.rsvp)),
    groups: (Array.isArray(g?.tags) ? g.tags : []).filter((t) => typeof t === 'string' && !/table/i.test(t)),
  }));
  const count = Math.round(num(data.currentTableCount, 14, 1, 100));
  const quarter = Math.ceil(count / 4);
  const half = Math.ceil(count / 2);
  const threeQuarters = Math.ceil((count * 3) / 4);
  const place = (i) => {
    if (i <= quarter) return [300, (i - 1) * 160];
    if (i <= half) return [150, (i - quarter - 1) * 160 + 80];
    if (i <= threeQuarters) return [850, (i - half - 1) * 160];
    return [1000, (i - threeQuarters - 1) * 160 + 80];
  };
  const seatedAt = (key) => {
    const ids = data.tableAssignments[key];
    return Array.isArray(ids) ? ids : [];
  };
  // Extra guests sat past the last chair, so give them real chairs.
  const table = (key, props) => {
    const ids = seatedAt(key);
    let seats = props.seats;
    let last = ids.length;
    while (last > 0 && !ids[last - 1]) last--;
    let list = ids.slice(0, last);
    if (list.length > seats) list = list.filter(Boolean);
    seats = Math.max(seats, list.length);
    return { ...props, seats, seated: list };
  };
  const tables = [table('sweetheart', { name: 'Sweethearts', shape: 'head', seats: 2, x: 525, y: 60, locked: true })];
  for (let i = 1; i <= count; i++) {
    const [x, y] = place(i);
    const name = str(data.tableNames?.[i]) || `Table ${i}`;
    tables.push(table(i, { name, shape: 'round', seats: 12, x: x - 50, y: y + 90 }));
  }
  return {
    version: VERSION,
    title: str(data.pageTitle, 'Our wedding'),
    room: { w: 1050, h: Math.max(600, ...tables.map((t) => t.y + 90)) },
    guests,
    tables,
    fixtures: [{ kind: 'dance', x: 525, y: 320 }],
    rules: [],
  };
}
