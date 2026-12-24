// The panel on the right: an overview, or whatever is selected.
import { plural, h, icon, iconButton, swap } from './dom.mjs';
import { guestDot } from './guests.mjs';
import { byId, byLastName, byTableName, counts, isComing, MAX_SEATS, resizeTable, seatMap, tally } from './model.mjs';

export function createDetails(app, root) {
  let allIssues = false;
  let last = '';

  const button = (text, onclick, cls = '', props = {}) =>
    h('button', { type: 'button', class: `btn ${cls}`, onclick, 'data-key': `b:${text}`, ...props }, text);
  const field = (label, control) => h('label', { class: 'field' }, h('span', null, label), control);
  const section = (title, ...kids) => h('section', { class: 'section' }, h('h3', null, title), kids);
  const text = (key, value, save, props = {}) =>
    h('input', { type: 'text', 'data-key': key, value, autocomplete: 'off', onchange: (e) => save(e.target.value.trim()), onkeydown: (e) => e.key === 'Enter' && e.target.blur(), ...props });
  const options = (id, values) =>
    h('datalist', { id }, [...new Set(values.filter(Boolean))].sort().map((value) => h('option', { value })));
  const header = (title) => h('div', { class: 'row' }, h('h2', { class: 'grow' }, title), iconButton('close', 'Close', () => app.select(null)));

  // A number box with buttons on each side.
  function stepper(key, label, value, { min, max, step = 1 }, save) {
    const set = (v) => save(Math.min(max, Math.max(min, Number.isFinite(v) ? v : value)));
    return h('div', { class: 'field', role: 'group', 'aria-label': label }, h('span', null, label),
      h('div', { class: 'stepper' },
        iconButton('minus', `${label}: less`, () => set(value - step), { 'data-key': `${key}-`, disabled: value <= min }),
        h('input', { type: 'number', 'data-key': key, 'aria-label': label, min, max, step, value: String(value), onchange: (e) => set(e.target.value === '' ? NaN : Number(e.target.value)) }),
        iconButton('plus', `${label}: more`, () => set(value + step), { 'data-key': `${key}+`, disabled: value >= max })));
  }

  function seatSelect(ids) {
    const { plan } = app;
    const seats = seatMap(plan);
    const current = new Set(ids.map((id) => seats.get(id)?.table.id ?? ''));
    const value = current.size === 1 ? [...current][0] : 'mixed';
    return field('Table', h('select', {
      'data-key': 'table', value,
      onchange: (e) => (e.target.value ? app.seatGuests(ids, e.target.value) : app.unseat(ids)),
    },
    value === 'mixed' && h('option', { value: 'mixed', disabled: true }, 'Different tables'),
    h('option', { value: '' }, 'Not seated'),
    plan.tables.toSorted(byTableName).map((t) => {
      const free = t.seated.filter((id) => !id).length;
      return h('option', { value: t.id, disabled: !free && !current.has(t.id) }, `${t.name} (${free ? `${free} free` : 'full'})`);
    })));
  }

  const rsvpSelect = (value, save) => field('RSVP', h('select', { 'data-key': 'rsvp', value, onchange: (e) => save(e.target.value) },
    value === 'mixed' && h('option', { value: 'mixed', disabled: true }, 'Different replies'),
    h('option', { value: 'yes' }, 'Attending'), h('option', { value: 'pending' }, 'No reply yet'), h('option', { value: 'no' }, 'Declined')));

  // ---- Overview ----
  function overview() {
    const { plan, issues } = app;
    const n = counts(plan);
    const fact = (label, value) => h('li', null, h('span', null, label), h('span', { class: 'num' }, String(value)));
    const shown = allIssues ? issues : issues.slice(0, 7);
    const meals = tally(plan.guests.filter(isComing).map((g) => g.meal || 'Not chosen'));
    return h('div', { class: 'stack' },
      h('div', { class: 'stack tight' },
        h('p', { class: 'big num' }, n.coming ? `${n.seated} of ${n.coming}` : 'No guests yet'),
        n.coming > 0 && h('p', { class: 'muted' }, n.seated === n.coming ? 'Everyone has a seat.' : 'guests have a seat'),
        n.coming > 0 && h('div', { class: 'meter' }, h('i', { style: { width: `${(n.seated / n.coming) * 100}%` } }))),
      h('ul', { class: 'facts' },
        fact('Tables', plan.tables.length), fact('Empty chairs', n.free), fact('No reply yet', n.pending), fact('Declined', n.declined)),
      section(issues.length ? `To check (${issues.length})` : 'To check',
        !issues.length && h('p', { class: 'muted' }, 'No problems found.'),
        issues.length > 0 && h('div', null, shown.map((issue) => h('button', {
          type: 'button', class: `issue ${issue.level}`,
          onclick: () => (issue.kind === 'chairs' ? app.dialogs.room() : app.reveal(issue)),
        }, icon('alert'), h('span', null, issue.text)))),
        issues.length > 7 && button(allIssues ? 'Show fewer' : `Show all ${issues.length}`, () => { allIssues = !allIssues; app.render(); })),
      plan.guests.some((g) => g.meal) && section('Meals', h('ul', { class: 'facts' }, meals.map(([m, c]) => fact(m, c)))));
  }

  // ---- Guests ----
  function guest(g) {
    const { plan } = app;
    const save = (key) => (value) => app.edit((p) => { byId(p.guests, g.id)[key] = value; });
    const rules = plan.rules.filter((r) => r.a === g.id || r.b === g.id);
    const ruleList = (kind, title) => {
      const mine = rules.filter((r) => r.kind === kind);
      return h('div', { class: 'stack tight' }, h('span', { class: 'small muted' }, title),
        h('div', { class: 'row wrap' },
          mine.map((r) => {
            const other = byId(plan.guests, r.a === g.id ? r.b : r.a);
            return h('span', { class: 'chip' }, other.name, h('button', {
              type: 'button', 'aria-label': `Remove ${other.name}`, onclick: () => app.rule(null, g.id, other.id),
            }, '×'));
          }),
          button('Add', async () => {
            const other = await app.dialogs.pickGuest(title.replace('…', ` ${g.name}`), (o) => o.id !== g.id && !rules.some((r) => r.a === o.id || r.b === o.id));
            if (other) app.rule(kind, g.id, other);
          }, '', { 'data-key': `rule:${kind}`, 'aria-label': `Add: ${title}` })));
    };
    return h('div', { class: 'stack' },
      header(g.name),
      seatSelect([g.id]),
      field('Name', text('name', g.name, (v) => v ? save('name')(v) : app.render())),
      rsvpSelect(g.rsvp, save('rsvp')),
      field('Groups', text('groups', g.groups.join(', '), (v) => save('groups')([...new Set(v.split(',').map((x) => x.trim()).filter(Boolean))]), { list: 'group-list', placeholder: 'College, Bridal party' })),
      field('Party or household', text('party', g.party, save('party'), { list: 'party-list' })),
      field('Meal', text('meal', g.meal, save('meal'), { list: 'meal-list' })),
      field('Notes', h('textarea', { 'data-key': 'notes', value: g.notes, rows: 2, placeholder: 'Allergies, high chair, wheelchair space', onchange: (e) => save('notes')(e.target.value.trim()) })),
      section('Seating rules', ruleList('together', 'Seat with…'), ruleList('apart', 'Keep apart from…')),
      h('div', { class: 'section' }, button('Delete guest', () => app.removeGuests([g.id]), 'danger')),
      options('group-list', plan.guests.flatMap((o) => o.groups)),
      options('party-list', plan.guests.map((o) => o.party)),
      options('meal-list', plan.guests.map((o) => o.meal)));
  }

  function manyGuests(ids) {
    const { plan } = app;
    const people = ids.map((id) => byId(plan.guests, id));
    const each = (change) => app.edit((p) => ids.forEach((id) => change(byId(p.guests, id))));
    const rsvps = new Set(people.map((g) => g.rsvp));
    return h('div', { class: 'stack' },
      header(plural(ids.length, 'guest')),
      seatSelect(ids),
      rsvpSelect(rsvps.size === 1 ? people[0].rsvp : 'mixed', (v) => each((g) => { g.rsvp = v; })),
      field('Add to group', text('add-group', '', (v) => v && each((g) => { if (!g.groups.includes(v)) g.groups.push(v); }), { list: 'group-list' })),
      field('Make them one party', text('set-party', '', (v) => v && each((g) => { g.party = v; }), { placeholder: 'The Garcias' })),
      h('ul', { class: 'section' }, people.toSorted(byLastName).map((g) => h('li', { class: 'seat' },
        h('button', { type: 'button', onclick: () => app.select('guests', [g.id]) }, guestDot(app, g), g.name)))),
      h('div', { class: 'section' }, button(`Delete ${plural(ids.length, 'guest')}`, () => app.removeGuests(ids), 'danger')),
      options('group-list', plan.guests.flatMap((o) => o.groups)));
  }

  // ---- Tables and fixtures ----
  function rotation(item) {
    return stepper('rot', 'Rotation (°)', item.rot, { min: -180, max: 360, step: 15 }, (v) => app.edit((p) => {
      (byId(p.tables, item.id) ?? byId(p.fixtures, item.id)).rot = ((v % 360) + 360) % 360;
    }));
  }

  function table(t) {
    const save = (key) => (value) => app.edit((p) => { byId(p.tables, t.id)[key] = value; });
    return h('div', { class: 'stack' },
      header(t.name),
      field('Name', text('name', t.name, (v) => v ? save('name')(v) : app.render())),
      h('div', { class: 'segments', role: 'group', 'aria-label': 'Shape' },
        [['round', 'Round'], ['long', 'Two sides'], ['head', 'One side']].map(([value, label]) =>
          h('button', { type: 'button', 'data-key': `s:${value}`, 'aria-pressed': String(t.shape === value), onclick: () => save('shape')(value) }, label))),
      h('div', { class: 'pair' },
        stepper('seats', 'Chairs', t.seats, { min: 1, max: MAX_SEATS }, (v) => {
          const out = app.edit((p) => resizeTable(p, t.id, v));
          if (out) app.say(`${plural(out, 'guest')} went back to the guest list`, true);
        }),
        t.shape !== 'round' && rotation(t)),
      h('label', { class: 'check' },
        h('input', { type: 'checkbox', 'data-key': 'locked', checked: t.locked, onchange: (e) => save('locked')(e.target.checked) }),
        h('span', null, 'Lock this table', h('br'), h('span', { class: 'small muted' }, 'Auto-seat and Arrange leave it alone.'))),
      section('Seats', h('ol', { style: { margin: 0, padding: 0, 'list-style': 'none' } }, t.seated.map((id, i) => {
        const g = id && byId(app.plan.guests, id);
        return h('li', { class: 'seat', 'data-drop': 'seat', 'data-to': t.id, 'data-seat': i },
          h('span', { class: 'num' }, String(i + 1)),
          g ? h('button', {
            type: 'button', 'data-key': `seat${i}`, onclick: () => app.select('guests', [id]),
            onpointerdown: (e) => e.button === 0 && e.pointerType !== 'touch' && app.dragFrom(e, id),
          }, guestDot(app, g), g.name)
            : h('button', { type: 'button', class: 'muted', 'data-key': `seat${i}`, onclick: () => app.fillSeat(t.id, i) }, 'Choose a guest'),
          g && iconButton('close', `Take ${g.name} off this table`, () => app.unseat([id]), { class: 'btn plain icon' }));
      }))),
      h('div', { class: 'section row wrap' },
        button('Duplicate', () => app.duplicateTable(t.id)),
        t.seated.some(Boolean) && button('Empty table', () => app.unseat(t.seated.filter(Boolean))),
        button('Delete table', () => app.removeItem(t.id), 'danger')));
  }

  function fixture(f) {
    const save = (key) => (value) => app.edit((p) => { byId(p.fixtures, f.id)[key] = value; });
    const feet = (key, label) => stepper(key, label, Math.round((f[key] / 12) * 2) / 2, { min: 1, max: 200, step: 1 }, (v) => app.edit((p) => {
      const item = byId(p.fixtures, f.id);
      item[key] = v * 12;
      if (f.shape === 'round') item.w = item.h = v * 12;
    }));
    return h('div', { class: 'stack' },
      header(f.name),
      field('Name', text('name', f.name, (v) => v ? save('name')(v) : app.render())),
      f.shape === 'round' ? feet('w', 'Width (ft)') : [h('div', { class: 'pair' }, feet('w', 'Width (ft)'), feet('h', 'Depth (ft)')), rotation(f)],
      h('div', { class: 'section' }, button('Delete', () => app.removeItem(f.id), 'danger')));
  }

  function render() {
    const { plan, ui: { sel } } = app;
    const view = sel.type === 'guests' ? (sel.ids.length === 1 ? guest(byId(plan.guests, sel.ids[0])) : manyGuests(sel.ids))
      : sel.type === 'table' ? table(byId(plan.tables, sel.ids[0]))
        : sel.type === 'fixture' ? fixture(byId(plan.fixtures, sel.ids[0]))
          : overview();
    swap(root, view);
    const now = `${sel.type}${sel.ids}`;
    if (now !== last) root.scrollTop = 0;
    last = now;
  }
  return { render };
}
