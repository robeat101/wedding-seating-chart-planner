// Finds problems with a plan. "bad" breaks something the couple asked for;
// "warn" is worth a look.
import { footprint, insideRoom, overlaps } from './geometry.mjs';
import { byId, counts, isComing, seatMap } from './model.mjs';

export const sharesGroup = (a, b) => a.groups.some((g) => b.groups.includes(g));
export const sameParty = (a, b) => a.party !== '' && a.party === b.party;

export function findIssues(plan) {
  const issues = [];
  const seats = seatMap(plan);
  const tableOf = (id) => seats.get(id)?.table;
  const add = (level, kind, text, { guests = [], tables = [] } = {}) =>
    issues.push({ level, kind, text, guests, tables });

  for (const { kind, a, b } of plan.rules) {
    const ga = byId(plan.guests, a);
    const gb = byId(plan.guests, b);
    const ta = tableOf(a);
    const tb = tableOf(b);
    if (!ga || !gb || !ta || !tb) continue;
    if (kind === 'apart' && ta === tb) {
      add('bad', 'apart', `${ga.name} and ${gb.name} should be apart, but both are at ${ta.name}`, { guests: [a, b], tables: [ta.id] });
    }
    if (kind === 'together' && ta !== tb) {
      add('bad', 'together', `${ga.name} and ${gb.name} should be together`, { guests: [a, b], tables: [ta.id, tb.id] });
    }
  }

  for (const guest of plan.guests) {
    if (!isComing(guest) && seats.has(guest.id)) {
      add('bad', 'declined', `${guest.name} declined but has a seat at ${tableOf(guest.id).name}`, { guests: [guest.id], tables: [tableOf(guest.id).id] });
    }
  }

  const { coming, seats: chairs } = counts(plan);
  if (coming > chairs) {
    const short = coming - chairs;
    add('bad', 'chairs', `You need ${short} more ${short === 1 ? 'chair' : 'chairs'} for everyone`);
  }

  const parties = Map.groupBy(plan.guests.filter((g) => g.party && seats.has(g.id)), (g) => g.party);
  for (const [party, members] of parties) {
    const tables = [...new Set(members.map((g) => tableOf(g.id)))];
    if (tables.length > 1) {
      add('warn', 'party', `${party} is split across ${tables.map((t) => t.name).join(' and ')}`, { guests: members.map((g) => g.id), tables: tables.map((t) => t.id) });
    }
  }

  const friends = new Set(plan.rules.filter((r) => r.kind === 'together').flatMap((r) => [`${r.a} ${r.b}`, `${r.b} ${r.a}`]));
  for (const table of plan.tables) {
    const here = table.seated.filter(Boolean).map((id) => byId(plan.guests, id));
    if (here.length < 3) continue;
    for (const guest of here) {
      if (!guest.groups.length) continue;
      const knows = here.some((o) => o !== guest && (sharesGroup(guest, o) || sameParty(guest, o) || friends.has(`${guest.id} ${o.id}`)));
      if (!knows) add('warn', 'alone', `${guest.name} may not know anyone at ${table.name}`, { guests: [guest.id], tables: [table.id] });
    }
  }

  const items = [...plan.tables, ...plan.fixtures].map((item) => ({ item, poly: footprint(item) }));
  items.forEach(({ item, poly }, i) => {
    const ids = 'seats' in item ? [item.id] : [];
    if (!insideRoom(poly, plan.room)) add('warn', 'outside', `${item.name} sticks out of the room`, { tables: ids });
    for (const other of items.slice(i + 1)) {
      if (overlaps(poly, other.poly)) {
        add('warn', 'overlap', `${item.name} and ${other.item.name} overlap`, { tables: [item, other.item].filter((t) => 'seats' in t).map((t) => t.id) });
      }
    }
  });

  return issues.sort((a, b) => (a.level === 'bad' ? 0 : 1) - (b.level === 'bad' ? 0 : 1));
}
