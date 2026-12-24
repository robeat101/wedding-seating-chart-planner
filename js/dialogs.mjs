// Everything that opens in a dialog.
import { guessColumns, FIELDS, parseCells, readGuests } from './csv.mjs';
import { h, pickFile, plural } from './dom.mjs';
import { guestDot } from './guests.mjs';
import { addTables, arrangeTables, byLastName, counts, isComing, MAX_SEATS, seatMap } from './model.mjs';
import { printPlan } from './print.mjs';

export function createDialogs(app) {
  // Buttons: { label, run }. The first is the main one; Cancel is added.
  function open(title, body, { label, run } = {}, onclose) {
    const id = `dialog-${crypto.randomUUID()}`;
    const go = label && h('button', { type: 'button', class: 'btn primary', onclick: () => { dialog.close(); run(); } }, label);
    const dialog = h('dialog', { 'aria-labelledby': id, onclose: () => { dialog.remove(); onclose?.(); } },
      h('div', { class: 'dialog-body' }, h('h2', { id }, title), body),
      h('div', { class: 'dialog-foot' }, h('button', { type: 'button', class: 'btn', onclick: () => dialog.close() }, 'Cancel'), go));
    document.body.append(dialog);
    dialog.showModal();
    return { dialog, go };
  }
  const number = (label, value, min, max) => {
    const input = h('input', { type: 'number', value: String(value), min, max });
    const get = () => Math.min(max, Math.max(min, Math.round(Number(input.value)) || min));
    return { el: h('label', { class: 'field' }, h('span', null, label), input), get, input };
  };
  const check = (label, note, checked = false, type = 'checkbox', name) => {
    const input = h('input', { type, name, checked });
    return { input, el: h('label', { class: 'check' }, input, h('span', null, label, note && [h('br'), h('span', { class: 'small muted' }, note)])) };
  };

  function addGuests(startText = '') {
    const area = h('textarea', { rows: 6, 'aria-label': 'Guest names or cells', placeholder: 'Priya Shah\nDaniel Shah\nMorgan Lee', oninput: () => read() });
    const result = h('div', { class: 'stack' });
    let rows = [];
    let setup = null;
    const { go } = open('Add guests', [
      h('p', { class: 'muted' }, 'Type names one per line, paste cells from a spreadsheet, or choose a CSV file. Guests already on your list are updated and keep their seats.'),
      area,
      h('div', null, h('button', { type: 'button', class: 'btn', onclick: async () => {
        const file = await pickFile('.csv,.tsv,.txt,text/csv');
        if (file) { area.value = await file.text(); read(); }
      } }, 'Choose a CSV file')),
      result,
    ], { label: 'Add guests', run: () => app.importGuests(readGuests(rows, setup)) });

    function read() {
      rows = parseCells(area.value);
      setup = guessColumns(rows);
      show();
    }
    function show() {
      const guests = rows.length ? readGuests(rows, setup) : [];
      go.disabled = !guests.length;
      go.textContent = guests.length ? `Add ${plural(guests.length, 'guest')}` : 'Add guests';
      const headers = rows[0] ?? [];
      const pick = ({ key, label }) => h('label', { class: 'field' }, h('span', null, label),
        h('select', { value: String(setup.columns[key]), onchange: (e) => { setup.columns[key] = Number(e.target.value); show(); } },
          h('option', { value: '-1' }, 'None'), headers.map((name, i) => h('option', { value: String(i) }, name || `Column ${i + 1}`))));
      const used = [['Name', (g) => g.name], ['RSVP', (g) => ({ yes: 'Attending', no: 'Declined', pending: 'No reply yet' })[g.rsvp]],
        ['Groups', (g) => g.groups.join(', ')], ['Party', (g) => g.party], ['Meal', (g) => g.meal], ['Notes', (g) => g.notes], ['Table', (g) => g.table]]
        .filter(([, get], i) => i === 0 || guests.some(get));
      result.replaceChildren(...(headers.length < 2 ? [] : [
        h('h3', null, 'Which column is which?'),
        h('div', { class: 'columns' }, FIELDS.map(pick)),
        h('div', { class: 'preview', tabindex: 0, role: 'region', 'aria-label': 'Preview' }, h('table', null,
          h('thead', null, h('tr', null, used.map(([label]) => h('th', null, label)))),
          h('tbody', null, guests.slice(0, 5).map((g) => h('tr', null, used.map(([, get]) => h('td', null, get(g)))))))),
      ]));
    }
    area.value = startText;
    read();
    area.focus();
  }

  function autoSeat() {
    const n = counts(app.plan);
    const fill = check('Fill empty chairs', 'Everyone who has a seat stays where they are.', n.unseated > 0, 'radio', 'mode');
    const fresh = check('Seat everyone again', 'Starts over at every table that isn’t locked.', n.unseated === 0, 'radio', 'mode');
    const pending = check('Include guests who haven’t replied', null, true);
    open('Auto-seat', [
      h('p', { class: 'muted' }, 'Keeps parties together, puts people near others from their groups, and follows your seating rules.'),
      fill.el, fresh.el, n.pending > 0 && pending.el,
    ], { label: 'Seat guests', run: () => app.autoSeat({ fresh: fresh.input.checked, includePending: pending.input.checked }) });
  }

  function room() {
    const { plan } = app;
    const n = counts(plan);
    const chairs = 10;
    const short = Math.max(0, Math.ceil((n.coming - n.seats) / chairs));
    const w = number('Room width (ft)', Math.round(plan.room.w / 12), 10, 500);
    const d = number('Room depth (ft)', Math.round(plan.room.h / 12), 10, 500);
    const add = number('Round tables to add', short, 0, 60);
    const seats = number('Chairs at each', chairs, 1, MAX_SEATS);
    const arrange = check('Arrange tables in even rows', 'Moves every table that isn’t locked. Seats don’t change.', false);
    open('Room and tables', [
      h('p', { class: 'muted' }, `You have ${plural(n.seats, 'chair')} for ${plural(n.coming, 'guest')}.`),
      h('div', { class: 'pair' }, w.el, d.el), h('div', { class: 'pair' }, add.el, seats.el), arrange.el,
    ], { label: 'Update room', run: () => app.edit((p) => {
      p.room = { w: w.get() * 12, h: d.get() * 12 };
      addTables(p, add.get(), { seats: seats.get() });
      if (arrange.input.checked) arrangeTables(p);
    }) });
  }

  function print() {
    const parts = [
      ['plan', check('Floor plan', 'The room, with every guest in their chair.', true)],
      ['lists', check('Table lists', 'Who sits where, with meals and notes for the caterer.', true)],
      ['index', check('Guests A to Z', 'Find your name, find your table. For the entrance.')],
      ['cards', check('Place cards', 'Two across. Cut them out and fold.')],
    ];
    const { go } = open('Print', [h('p', { class: 'muted' }, 'To get a PDF, choose “Save as PDF” in the print window.'), parts.map(([, c]) => c.el)],
      { label: 'Print', run: () => { printPlan(app, parts.filter(([, c]) => c.input.checked).map(([key]) => key)); } });
    parts.forEach(([, c]) => c.input.addEventListener('change', () => { go.disabled = !parts.some(([, x]) => x.input.checked); }));
  }

  // Resolves to a guest's id, or null if the dialog is closed.
  function pickGuest(title, filter) {
    return new Promise((resolve) => {
      const seats = seatMap(app.plan);
      const all = app.plan.guests.filter((g) => isComing(g) && filter(g)).sort((a, b) => seats.has(a.id) - seats.has(b.id) || byLastName(a, b));
      const list = h('div', { class: 'picker-list' });
      let chosen = null;
      const choose = (id) => { chosen = id; dialog.close(); };
      const matches = () => all.filter((g) => [g.name, g.party, ...g.groups].some((t) => t.toLowerCase().includes(search.value.trim().toLowerCase())));
      const show = () => {
        const found = matches();
        list.replaceChildren(...(found.length ? found.map((g) => h('button', { type: 'button', class: 'guest', onclick: () => choose(g.id) },
          guestDot(app, g), h('span', { class: 'who' }, g.name), h('span', { class: 'where' }, seats.get(g.id)?.table.name ?? '')))
          : [h('p', { class: 'empty' }, 'No guests to choose from.')]));
      };
      const search = h('input', { type: 'search', placeholder: 'Search guests', 'aria-label': 'Search guests', oninput: show, onkeydown: (e) => {
        if (e.key === 'Enter' && matches().length) choose(matches()[0].id);
      } });
      const { dialog } = open(title, [search, list], {}, () => resolve(chosen));
      show();
      search.focus();
    });
  }

  return { addGuests, autoSeat, room, print, pickGuest };
}
