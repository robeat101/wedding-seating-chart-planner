// The guest list on the left.
import { h, icon, swap } from './dom.mjs';
import { byLastName, counts, initials, isComing, seatMap } from './model.mjs';

export const guestDot = (app, guest) =>
  h('span', { class: 'dot', style: { '--c': app.key.color(guest) }, 'aria-hidden': 'true' }, initials(guest.name));

export function createGuestList(app, root) {
  const search = h('input', {
    type: 'search', placeholder: 'Search guests', 'aria-label': 'Search guests', autocomplete: 'off',
    oninput: () => { app.ui.query = search.value; app.render(); },
    onkeydown: (e) => {
      if (e.key !== 'Escape' || !search.value) return;
      e.stopPropagation();
      search.value = app.ui.query = '';
      app.render();
    },
  });
  const filters = h('div', { class: 'segments', role: 'group', 'aria-label': 'Show' });
  const list = h('div', { id: 'guest-list' });
  const chooseSeat = h('div', { class: 'choose-seat', hidden: true },
    h('button', { type: 'button', class: 'btn primary', onclick: () => app.showPane('room') }));
  root.dataset.drop = 'pool';
  root.append(
    h('div', { class: 'guest-tools' },
      h('div', { class: 'row' }, search,
        h('button', { type: 'button', class: 'btn', onclick: () => app.dialogs.addGuests() }, icon('plus'), 'Add')),
      filters),
    list,
    chooseSeat);

  // Rows as shown, so shift-click can select a range.
  let shown = [];
  let anchor = null;

  function click(e, id) {
    const { sel } = app.ui;
    const current = sel.type === 'guests' ? sel.ids : [];
    if (e.shiftKey && anchor && shown.includes(anchor)) {
      const [a, b] = [shown.indexOf(anchor), shown.indexOf(id)].sort((x, y) => x - y);
      return app.select('guests', shown.slice(a, b + 1));
    }
    anchor = id;
    if (e.metaKey || e.ctrlKey) {
      return app.select('guests', current.includes(id) ? current.filter((x) => x !== id) : [...current, id]);
    }
    app.select('guests', current.length === 1 && current[0] === id ? [] : [id]);
  }

  function row(guest, seats) {
    const place = seats.get(guest.id);
    const note = place ? place.table.name : guest.rsvp === 'pending' ? 'No reply yet' : guest.party;
    return h('button', {
      type: 'button', class: `guest ${isComing(guest) ? '' : 'declined'}`, 'data-key': guest.id,
      'aria-pressed': String(app.isSelected(guest.id)),
      onclick: (e) => click(e, guest.id),
      onpointerdown: (e) => e.button === 0 && e.pointerType !== 'touch' && app.dragFrom(e, guest.id),
    }, guestDot(app, guest), h('span', { class: 'who' }, guest.name), note && h('span', { class: 'where' }, note));
  }

  function render() {
    const { plan, ui } = app;
    const seats = seatMap(plan);
    const n = counts(plan);
    if (search.value !== ui.query) search.value = ui.query;
    const options = [['unseated', `To seat ${n.unseated}`], ['seated', `Seated ${n.seated}`], ['all', 'All']];
    swap(filters, options.map(([value, text]) => h('button', {
      type: 'button', 'data-key': value, 'aria-pressed': String(ui.show === value),
      onclick: () => { ui.show = value; app.render(); },
    }, text)));

    const waiting = app.waiting().length;
    chooseSeat.hidden = !waiting;
    chooseSeat.firstChild.textContent = waiting === 1 ? 'Choose a seat' : `Choose a table for ${waiting} guests`;

    const query = ui.query.trim().toLowerCase();
    // A search looks through everyone, whichever list is showing.
    const visible = plan.guests.filter((g) => {
      if (query) return [g.name, g.party, ...g.groups].some((t) => t.toLowerCase().includes(query));
      if (ui.show === 'all') return true;
      return ui.show === 'seated' ? seats.has(g.id) : isComing(g) && !seats.has(g.id);
    });
    if (!visible.length) {
      shown = [];
      const message = query ? 'No guests match that search.'
        : !plan.guests.length ? 'Your guest list is empty.'
          : ui.show === 'seated' ? 'Nobody has a seat yet. Drag guests onto a table, or use Auto-seat.'
            : 'Everyone has a seat.';
      swap(list, h('div', { class: 'empty' }, h('p', null, message),
        !plan.guests.length && !query && h('button', { type: 'button', class: 'btn', onclick: () => app.dialogs.addGuests() }, 'Add guests')));
      return;
    }
    const groups = [...Map.groupBy(visible, (g) => g.groups[0] ?? '')]
      .sort(([a], [b]) => (a === '') - (b === '') || a.localeCompare(b));
    // Parties stay together, sorted by their first member's last name.
    const sorted = groups.map(([name, guests]) => {
      const parties = [...Map.groupBy(guests.toSorted(byLastName), (g) => g.party || g.id).values()];
      return [name, parties.flat()];
    });
    shown = sorted.flatMap(([, guests]) => guests.map((g) => g.id));
    swap(list, sorted.map(([name, guests]) => h('section', null,
      (groups.length > 1 || name) && h('button', {
        type: 'button', class: 'group-head', 'data-key': `group:${name}`, title: 'Select this group',
        onclick: () => app.select('guests', guests.map((g) => g.id)),
      }, name || 'No group', h('span', { class: 'num' }, String(guests.length))),
      guests.map((g) => row(g, seats)))));
  }
  return { render, focus: () => search.focus() };
}
