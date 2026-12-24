// Guest lists in and out: CSV files, cells pasted from a spreadsheet, or plain
// names, one per line.
import { addTables, byId, isComing, makeGuest, resizeTable, seat, seatMap } from './model.mjs';

export function parseCells(text) {
  text = text.replace(/^\uFEFF/, '');
  const firstLine = text.split(/\r?\n/, 1)[0];
  const delimiter = ['\t', ';', ','].find((d) => firstLine.includes(d)) ?? ',';
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const endCell = () => {
    row.push(cell.trim().replace(/^'(?=[=+\-@])/, ''));
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (row.some(Boolean)) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"' && cell.trim() === '') {
      quoted = true;
      cell = '';
    } else if (c === delimiter) endCell();
    else if (c === '\n') endRow();
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) endRow();
  return rows;
}

export const FIELDS = [
  { key: 'name', label: 'Full name', match: /^(full |guest )?names?$|^guests?$/ },
  { key: 'first', label: 'First name', match: /first|given/ },
  { key: 'last', label: 'Last name', match: /last|surname/ },
  { key: 'rsvp', label: 'RSVP', match: /rsvp|attending|response|status/ },
  { key: 'groups', label: 'Groups', match: /tag|group|relationship|side/ },
  { key: 'party', label: 'Party or household', match: /party|household|family|invitation/ },
  { key: 'meal', label: 'Meal', match: /meal|entr[eé]e|menu|dinner/ },
  { key: 'notes', label: 'Notes', match: /note|diet|allerg|comment/ },
  { key: 'table', label: 'Table', match: /^table/ },
];

// Guesses which column holds what. Without a recognisable name column, the
// first column is taken to be names and there is no header row.
export function guessColumns(rows) {
  const headers = (rows[0] ?? []).map((h) => h.toLowerCase());
  const columns = {};
  const used = new Set();
  for (const { key, match } of FIELDS) {
    const i = headers.findIndex((h, n) => !used.has(n) && match.test(h));
    columns[key] = i;
    if (i >= 0) used.add(i);
  }
  const hasHeader = columns.name >= 0 || columns.first >= 0 || columns.last >= 0;
  if (!hasHeader) FIELDS.forEach(({ key }) => (columns[key] = key === 'name' ? 0 : -1));
  return { columns, hasHeader };
}

export function parseRsvp(text = '') {
  const t = text.trim().toLowerCase();
  if (!t || /no (response|reply)|await|pending|maybe|invited|not (yet|sent|replied|responded)/.test(t)) return 'pending';
  if (/^(no|n|false|0)$|declin|regret|not (attending|coming|going)|can'?t|unable/.test(t)) return 'no';
  if (/^(yes|y|true|1)$|accept|attend|confirm|coming|going/.test(t)) return 'yes';
  return 'pending';
}

export function readGuests(rows, { columns, hasHeader }) {
  const entries = [];
  const atTable = new Map(); // how many guests each table tag has so far
  for (const row of hasHeader ? rows.slice(1) : rows) {
    const get = (key) => (columns[key] >= 0 ? row[columns[key]] ?? '' : '');
    const name = get('name') || `${get('first')} ${get('last')}`.trim();
    if (!name) continue;
    const tags = get('groups').split(/[,;|]/).map((t) => t.trim()).filter(Boolean);
    const rsvp = parseRsvp(get('rsvp'));
    let table = get('table');
    // Tags like "Table 4" also say where someone sits. With several, use the
    // emptiest.
    const tableTags = tags.filter((t) => /table/i.test(t));
    if (!table && tableTags.length) {
      const size = (t) => atTable.get(t) ?? 0;
      table = tableTags.reduce((min, t) => (size(t) < size(min) ? t : min));
    }
    if (table && rsvp !== 'no') atTable.set(table, (atTable.get(table) ?? 0) + 1);
    entries.push({
      name,
      rsvp,
      groups: tags.filter((t) => !/table/i.test(t)),
      party: get('party'),
      meal: get('meal'),
      notes: get('notes'),
      table,
    });
  }
  return entries;
}

// Adds new guests and updates the ones already in the plan, matched by name.
// Blank cells never erase anything, and nobody who has a seat is moved.
export function mergeGuests(plan, entries) {
  const waiting = Map.groupBy(plan.guests, (g) => g.name.toLowerCase());
  const result = { added: 0, updated: 0, seated: 0 };
  const wants = new Map();
  for (const { table, ...fields } of entries) {
    let guest = waiting.get(fields.name.toLowerCase())?.shift();
    if (guest) {
      if (fields.rsvp !== 'pending') guest.rsvp = fields.rsvp;
      if (fields.groups.length) guest.groups = fields.groups;
      for (const key of ['party', 'meal', 'notes']) if (fields[key]) guest[key] = fields[key];
      result.updated++;
    } else {
      guest = makeGuest(fields);
      plan.guests.push(guest);
      result.added++;
    }
    if (table && isComing(guest)) wants.set(table, [...(wants.get(table) ?? []), guest.id]);
  }

  const placed = seatMap(plan);
  const names = [...wants.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const asked = new Set(names.map((n) => n.toLowerCase()));
  for (const name of names) {
    const ids = wants.get(name).filter((id) => !placed.has(id));
    if (!ids.length) continue;
    let table = plan.tables.find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (!table) {
      // Reuse an empty table that still has its original name before adding one.
      table = plan.tables.find((t) => !t.locked && /^Table \d+$/.test(t.name)
        && !asked.has(t.name.toLowerCase()) && t.seated.every((id) => !id));
      if (table) table.name = name;
      else [table] = addTables(plan, 1, { name, seats: Math.max(10, Math.min(ids.length, 40)) });
    }
    const missing = ids.length - table.seated.filter((id) => !id).length;
    if (missing > 0) resizeTable(plan, table.id, table.seats + missing);
    for (const id of ids) if (seat(plan, id, table.id)) result.seated++;
  }
  return result;
}

const RSVP_TEXT = { yes: 'Attending', no: 'Declined', pending: 'No response' };

export function toCsv(plan) {
  const seats = seatMap(plan);
  const cell = (value) => {
    let text = String(value ?? '');
    // Stops spreadsheets from running a cell as a formula.
    if (/^[=+\-@]/.test(text)) text = `'${text}`;
    return /[",\n\r;\t]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  const rows = [['Name', 'RSVP', 'Groups', 'Party', 'Meal', 'Notes', 'Table', 'Seat']];
  for (const g of plan.guests) {
    const place = seats.get(g.id);
    rows.push([g.name, RSVP_TEXT[g.rsvp], g.groups.join(', '), g.party, g.meal, g.notes,
      place ? byId(plan.tables, place.table.id).name : '', place ? place.index + 1 : '']);
  }
  return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
