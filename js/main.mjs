import { autoSeat } from './autoseat.mjs';
import { findIssues } from './checks.mjs';
import { colorKey } from './colors.mjs';
import { mergeGuests, toCsv } from './csv.mjs';
import { createDetails } from './details.mjs';
import { createDialogs } from './dialogs.mjs';
import { download, dropOffers, h, iconButton, pickFile, plural, swap, toast } from './dom.mjs';
import { dragGuests } from './drag.mjs';
import { readPlan } from './files.mjs';
import { createGuestList, guestDot } from './guests.mjs';
import * as model from './model.mjs';
import { preparePrint } from './print.mjs';
import { createRoom } from './room.mjs';
import { samplePlan } from './sample.mjs';
import { createStore } from './store.mjs';

const { byId } = model;
const $ = (id) => document.getElementById(id);

const ui = {
  sel: { type: null, ids: [] },
  query: '',
  show: 'unseated',
  by: 'group',
  highlight: null, // the colour-key entry being shown on its own
  saveFailed: false,
  welcome: false,
};

let starter = null; // shown behind the welcome screen until something is saved
const store = createStore({
  // Even touching localStorage can throw when the browser blocks it.
  storage: { getItem: (k) => localStorage.getItem(k), setItem: (k, v) => localStorage.setItem(k, v) },
  onChange: () => { ui.saveFailed = false; dropOffers(); app.render(); },
  onSaveError: () => setTimeout(() => { ui.saveFailed = true; app.render(); }),
});

const app = {
  ui,
  get plan() { return store.plan ?? starter; },
  issues: [],
  key: null,

  // ---- Selection ----
  isSelected: (id) => ui.sel.ids.includes(id),
  // Selected guests who still need a seat; the next click in the room seats them.
  waiting() {
    if (ui.sel.type !== 'guests') return [];
    const seats = model.seatMap(app.plan);
    return ui.sel.ids.filter((id) => !seats.has(id));
  },
  select(type, ids = []) {
    ui.sel = ids.length ? { type, ids } : { type: null, ids: [] };
    app.render();
  },
  tap({ itemId, tableId, index, guestId }, event) {
    if (guestId) {
      const more = event.shiftKey || event.metaKey || event.ctrlKey;
      const current = ui.sel.type === 'guests' ? ui.sel.ids : [];
      if (more) return app.select('guests', app.isSelected(guestId) ? current.filter((id) => id !== guestId) : [...current, guestId]);
      return app.select('guests', [guestId]);
    }
    const table = byId(app.plan.tables, tableId ?? itemId);
    const waiting = app.waiting();
    if (table && waiting.length) return app.seatGuests(waiting, table.id, index ?? null);
    if (tableId) return app.fillSeat(tableId, index);
    if (!itemId) return app.select(null);
    app.select(table ? 'table' : 'fixture', [itemId]);
  },
  reveal({ guests, tables }) {
    const table = tables.length && byId(app.plan.tables, tables[0]);
    if (guests.length) app.select('guests', guests);
    else if (table) app.select('table', [table.id]);
    if (table) room.show(table);
  },

  showPane: (pane) => showPane(pane),

  // ---- Changes ----
  edit(change) {
    if (!store.plan) store.replace(structuredClone(app.plan));
    return store.update(change);
  },
  say(text, undo = false) {
    toast(text, undo && { label: 'Undo', run: () => store.undo() });
  },
  seatGuests(ids, tableId, index = null) {
    const { name } = byId(app.plan.tables, tableId);
    if (ids.length === 1 && index !== null) return app.edit((p) => model.seat(p, ids[0], tableId, index));
    const left = app.edit((p) => model.seatMany(p, ids, tableId, index ?? 0));
    if (!left.length) return;
    const text = ids.length === 1 ? `${name} is full` : `${name} is full. ${plural(left.length, 'guest')} didn’t fit`;
    toast(text, {
      label: left.length === 1 ? 'Add a chair' : 'Add chairs',
      run: () => app.edit((p) => {
        model.resizeTable(p, tableId, byId(p.tables, tableId).seats + left.length);
        model.seatMany(p, left, tableId);
      }),
    });
  },
  unseat: (ids) => app.edit((p) => ids.forEach((id) => model.unseat(p, id))),
  async fillSeat(tableId, index) {
    const { name } = byId(app.plan.tables, tableId);
    const id = await app.dialogs.pickGuest(`Who sits at ${name}?`, (g) => !byId(app.plan.tables, tableId).seated.includes(g.id));
    if (id) app.seatGuests([id], tableId, index);
  },
  rule: (kind, a, b) => app.edit((p) => model.setRule(p, kind, a, b)),
  removeGuests(ids) {
    const names = ids.map((id) => byId(app.plan.guests, id).name);
    app.edit((p) => model.removeGuests(p, ids));
    app.say(`Deleted ${names.length === 1 ? names[0] : plural(names.length, 'guest')}`, true);
  },
  moveItem: (id, { x, y }) => app.edit((p) => Object.assign(byId(p.tables, id) ?? byId(p.fixtures, id), { x, y })),
  removeItem(id) {
    const { name } = byId(app.plan.tables, id) ?? byId(app.plan.fixtures, id);
    app.edit((p) => {
      p.tables = p.tables.filter((t) => t.id !== id);
      p.fixtures = p.fixtures.filter((f) => f.id !== id);
    });
    app.say(`Deleted ${name}`, true);
  },
  duplicateTable(id) {
    const { shape, seats, rot } = byId(app.plan.tables, id);
    addTable({ shape, seats, rot });
  },
  importGuests(entries) {
    const { added, updated, seated } = app.edit((p) => mergeGuests(p, entries));
    ui.show = 'unseated';
    app.render();
    const parts = [added && `Added ${plural(added, 'guest')}`, updated && `${added ? 'updated' : 'Updated'} ${updated}`, seated && `seated ${seated}`];
    app.say(parts.filter(Boolean).join(', '), true);
  },
  autoSeat(options) {
    const { seated, left } = app.edit((p) => autoSeat(p, options));
    if (!seated && !left) return app.say('There’s nobody left to seat');
    app.say(`Seated ${plural(seated, 'guest')}${left ? `. ${left} still ${left === 1 ? 'needs' : 'need'} a seat` : ''}`, seated > 0);
  },
  dragFrom(event, id) {
    const ids = app.isSelected(id) ? ui.sel.ids : [id];
    const guest = byId(app.plan.guests, id);
    dragGuests(event, {
      label: ids.length === 1 ? guest.name : `${ids.length} guests`,
      dot: guestDot(app, guest),
      onDrop({ kind, tableId, index }) {
        if (kind === 'pool') app.unseat(ids);
        else app.seatGuests(ids, tableId, index);
      },
    });
  },

  // ---- Drawing ----
  // Waits for a click to finish, so redrawing never removes the button that is
  // being clicked.
  render() {
    if (pending) return;
    pending = true;
    if (!pointerDown) setTimeout(draw);
  },
};

let pending = false;
let pointerDown = false;
window.addEventListener('pointerdown', () => { pointerDown = true; }, true);
for (const type of ['pointerup', 'pointercancel', 'blur']) {
  window.addEventListener(type, () => {
    pointerDown = false;
    if (pending) setTimeout(draw);
  }, true);
}

function draw() {
  if (!pending || pointerDown) return;
  pending = false;
  const { plan } = app;
  // Drop anything selected that no longer exists.
  const { type } = ui.sel;
  const source = { guests: plan.guests, table: plan.tables, fixture: plan.fixtures }[type] ?? [];
  const ids = ui.sel.ids.filter((id) => byId(source, id));
  ui.sel = ids.length ? { type, ids } : { type: null, ids: [] };

  app.issues = findIssues(plan);
  app.key = colorKey(plan, ui.by);
  if (!app.key.entries.some((e) => e.value === ui.highlight)) ui.highlight = null;
  drawTopbar();
  guests.render();
  room.render();
  details.render();
  drawTabs();
  welcome.hidden = !ui.welcome;
}

// ---- Top bar ----
function menu(label, items) {
  const id = `menu-${label.toLowerCase()}`;
  const list = h('div', { id, class: 'menu', popover: true }, items.map((item) => item
    ? h('button', { type: 'button', onclick: () => { list.hidePopover(); item[1](); } }, item[0])
    : h('hr')));
  const button = h('button', { type: 'button', class: 'btn', popovertarget: id }, label);
  list.addEventListener('beforetoggle', (e) => {
    if (e.newState !== 'open') return;
    const box = button.getBoundingClientRect();
    list.style.top = `${box.bottom + 6}px`;
    list.style.left = `${Math.max(8, Math.min(box.left, innerWidth - 226))}px`;
  });
  return [button, list];
}

function addTable(props) {
  const id = app.edit((p) => model.addTables(p, 1, props)[0].id);
  app.select('table', [id]);
  room.show(byId(app.plan.tables, id));
}
function addFixture(kind) {
  const id = app.edit((p) => model.addFixture(p, kind).id);
  app.select('fixture', [id]);
  room.show(byId(app.plan.fixtures, id));
}

const title = h('input', {
  id: 'title', 'aria-label': 'Name of this plan', autocomplete: 'off', spellcheck: 'false',
  onchange: () => app.edit((p) => { p.title = title.value.trim() || p.title; }),
  onkeydown: (e) => e.key === 'Enter' && title.blur(),
});
const saved = h('span', { id: 'saved', class: 'small muted' });
const undo = iconButton('undo', 'Undo', () => store.undo());
const redo = iconButton('redo', 'Redo', () => store.redo());

function drawTopbar() {
  if (document.activeElement !== title) title.value = app.plan.title;
  document.title = `${app.plan.title}: seating chart`;
  undo.disabled = !store.canUndo;
  redo.disabled = !store.canRedo;
  saved.classList.toggle('bad', ui.saveFailed);
  saved.textContent = ui.saveFailed ? 'Couldn’t save in this browser. Save a file instead.' : store.plan ? 'Saved in this browser' : '';
}

function drawTabs() {
  swap($('tabs'), [['guests', 'Guests'], ['room', 'Room'], ['details', ui.sel.type ? 'Details' : 'Overview']].map(([pane, label]) =>
    h('button', { type: 'button', 'data-key': pane, 'aria-pressed': String(document.body.dataset.pane === pane), onclick: () => showPane(pane) }, label)));
}
function showPane(pane) {
  document.body.dataset.pane = pane;
  drawTabs();
}

// ---- Files ----
const fileName = (ext) => `${app.plan.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Seating chart'}.${ext}`;
const saveFile = () => download(fileName('json'), JSON.stringify(app.plan, null, 2), 'application/json');
const exportCsv = () => download(fileName('csv'), `\uFEFF${toCsv(app.plan)}`, 'text/csv');

function start(plan, message) {
  const replacing = store.plan !== null;
  ui.welcome = false;
  ui.sel = { type: null, ids: [] };
  ui.query = '';
  store.replace(plan);
  if (message) app.say(message, replacing);
}
async function openFile(file) {
  if (!file) return;
  const text = await file.text();
  if (/\.(csv|tsv|txt)$/i.test(file.name)) {
    ui.welcome = false;
    app.render();
    return app.dialogs.addGuests(text);
  }
  try {
    start(readPlan(text), `Opened ${file.name}`);
  } catch (error) {
    app.say(error.message);
  }
}
const openPlan = async () => openFile(await pickFile('.json,application/json'));

$('topbar').append(title, saved, undo, redo,
  ...menu('Add', [
    ['Round table', () => addTable({ seats: 10 })],
    ['Long table', () => addTable({ shape: 'long', seats: 12 })],
    ['Head table', () => addTable({ shape: 'head', seats: 8, name: 'Head table', locked: true })],
    ['Sweetheart table', () => addTable({ shape: 'head', seats: 2, name: 'Sweethearts', locked: true })],
    null,
    ...Object.entries(model.FIXTURES).map(([kind, { name }]) => [name, () => addFixture(kind)]),
    null,
    ['Room and tables…', () => app.dialogs.room()],
  ]),
  ...menu('File', [
    ['Add guests…', () => app.dialogs.addGuests()],
    ['Export guests as CSV', exportCsv],
    null,
    ['Open a saved plan…', openPlan],
    ['Save a copy', saveFile],
    null,
    ['New plan', () => start(model.starterPlan(), 'Started a new plan')],
    ['Open the sample wedding', () => start(samplePlan(), 'Opened the sample wedding')],
  ]),
  h('button', { type: 'button', class: 'btn', onclick: () => app.dialogs.print() }, 'Print'),
  h('button', { type: 'button', class: 'btn primary', onclick: () => app.dialogs.autoSeat() }, 'Auto-seat'));

// ---- Start ----
app.dialogs = createDialogs(app);
const guests = createGuestList(app, $('guests'));
const room = createRoom(app, $('room'));
const details = createDetails(app, $('details'));

const begin = () => { ui.welcome = false; app.render(); };
const welcome = h('div', { class: 'welcome', hidden: true }, h('div', null,
  h('h2', null, 'Who’s sitting where?'),
  h('p', null, 'Add your guest list, set out the tables, and drag people into place. Your plan stays in this browser and is never uploaded.'),
  h('button', { type: 'button', class: 'btn primary', onclick: () => { begin(); app.dialogs.addGuests(); } }, 'Add your guest list'),
  h('button', { type: 'button', class: 'btn', onclick: () => start(samplePlan()) }, 'Try a sample wedding'),
  h('button', { type: 'button', class: 'btn', onclick: openPlan }, 'Open a saved plan'),
  h('button', { type: 'button', class: 'btn plain', onclick: begin }, 'Skip for now')));
$('room').append(welcome);

if (!store.load()) {
  starter = model.starterPlan();
  ui.welcome = true;
}
app.render();

window.addEventListener('keydown', (e) => {
  const typing = e.target.closest?.('input, textarea, select');
  if (document.querySelector('dialog[open]')) return;
  const mod = e.metaKey || e.ctrlKey;
  const key = e.key.toLowerCase();
  if (mod && !typing && (key === 'z' || key === 'y')) {
    e.preventDefault();
    if (key === 'y' || e.shiftKey) store.redo();
    else store.undo();
  } else if (mod && key === 's') {
    e.preventDefault();
    saveFile();
  } else if (key === '/' && !typing) {
    e.preventDefault();
    showPane('guests');
    guests.focus();
  } else if (key === 'escape' && !document.querySelector(':popover-open')) app.select(null);
});

// Another tab changed the plan: show its version instead of overwriting it.
window.addEventListener('storage', (e) => {
  if (e.key === store.key && e.newValue && store.load()) {
    ui.welcome = false;
    app.say('Updated with changes from another tab');
  }
});

window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  openFile(e.dataTransfer.files[0]);
});

// Printing from the browser's own menu.
window.addEventListener('beforeprint', () => {
  if (!$('print').childElementCount) preparePrint(app, ['plan', 'lists']);
});
window.addEventListener('afterprint', () => $('print').replaceChildren());
