// Which colour each guest gets, by group, meal or RSVP.
import { isComing, tally } from './model.mjs';

const PETALS = ['#ffd166', '#ff9b85', '#a9d8f5', '#d3bdf5', '#b5e37f', '#f9b8d6', '#7fdcc4', '#e9a45c', '#dfe3a0', '#c5cbd6'];
export const NONE = '#ffffff';
const RSVP = { yes: ['Attending', PETALS[4]], pending: ['No reply yet', PETALS[0]], no: ['Declined', PETALS[9]] };

export const COLOR_BY = { group: 'Group', meal: 'Meal', rsvp: 'RSVP' };

export function colorKey(plan, by) {
  const valueOf = (g) => (by === 'group' ? g.groups[0] ?? '' : by === 'meal' ? g.meal : g.rsvp);
  let entries;
  if (by === 'rsvp') {
    const used = new Set(plan.guests.map((g) => g.rsvp));
    entries = Object.entries(RSVP).filter(([v]) => used.has(v)).map(([value, [label, color]]) => ({ value, label, color }));
  } else {
    entries = tally(plan.guests.filter(isComing).map(valueOf).filter(Boolean))
      .map(([value], i) => ({ value, label: value, color: PETALS[i % PETALS.length] }));
    if (entries.length && plan.guests.some((g) => isComing(g) && !valueOf(g))) {
      entries.push({ value: '', label: by === 'group' ? 'No group' : 'No meal', color: NONE });
    }
  }
  const colors = new Map(entries.map((e) => [e.value, e.color]));
  return { entries, valueOf, color: (g) => colors.get(valueOf(g)) ?? NONE };
}
