import assert from 'node:assert/strict';
import test from 'node:test';
import { autoSeat, seededRandom } from '../js/autoseat.mjs';
import { findIssues } from '../js/checks.mjs';
import { guessColumns, mergeGuests, parseCells, parseRsvp, readGuests, toCsv } from '../js/csv.mjs';
import { readPlan } from '../js/files.mjs';
import { footprint, insideRoom, overlaps, seatPositions } from '../js/geometry.mjs';
import * as model from '../js/model.mjs';
import { samplePlan } from '../js/sample.mjs';
import { createStore } from '../js/store.mjs';

const { arrangeTables, addTables, counts, emptyPlan, makeGuest, resizeTable, seat, seatMany, setRule, starterPlan } = model;

function planWith(names, tables = [4, 4]) {
  const plan = emptyPlan();
  tables.forEach((seats) => addTables(plan, 1, { seats }));
  plan.guests = names.map((name) => makeGuest({ id: name, name, rsvp: 'yes' }));
  return plan;
}
const importText = (plan, text) => {
  const rows = parseCells(text);
  return mergeGuests(plan, readGuests(rows, guessColumns(rows)));
};
const kinds = (plan) => findIssues(plan).map((i) => i.kind);

test('seating: first empty chair, trading places, and full tables', () => {
  const plan = planWith(['a', 'b', 'c'], [2, 2]);
  const [t1, t2] = plan.tables;
  seat(plan, 'a', t1.id);
  seat(plan, 'b', t2.id, 1);
  seat(plan, 'a', t2.id, 1);
  assert.deepEqual([t1.seated, t2.seated], [['b', null], [null, 'a']]);
  // Someone without a seat takes the chair; whoever had it is unseated.
  seat(plan, 'c', t2.id, 1);
  assert.deepEqual(t2.seated, [null, 'c']);
  assert.equal(counts(plan).unseated, 1);
  seat(plan, 'a', t2.id);
  plan.guests.push(makeGuest({ id: 'd', name: 'd' }));
  assert.equal(seat(plan, 'd', t2.id), false);
});

test('seating several guests never moves people already there', () => {
  const plan = planWith(['a', 'b', 'c', 'd'], [3]);
  seat(plan, 'a', plan.tables[0].id, 1);
  assert.deepEqual(seatMany(plan, ['b', 'c', 'd'], plan.tables[0].id, 2), ['d']);
  assert.deepEqual(plan.tables[0].seated, ['c', 'a', 'b']);
});

test('removing chairs keeps guests at the table while there is room', () => {
  const plan = planWith(['a', 'b', 'c'], [6]);
  const [table] = plan.tables;
  seat(plan, 'a', table.id, 0);
  seat(plan, 'b', table.id, 4);
  seat(plan, 'c', table.id, 5);
  assert.equal(resizeTable(plan, table.id, 3), 0);
  assert.deepEqual(table.seated, ['a', 'b', 'c']);
  assert.equal(resizeTable(plan, table.id, 2), 1);
  assert.equal(counts(plan).unseated, 1);
});

test('tables never overlap when they are added or arranged', () => {
  for (const [n, seats, shape] of [[10, 10, 'round'], [30, 12, 'round'], [12, 14, 'long'], [2, 40, 'head']]) {
    const plan = starterPlan({ tables: 0 });
    addTables(plan, n, { seats, shape });
    for (const arrange of [false, true]) {
      if (arrange) arrangeTables(plan);
      const polys = [...plan.tables, ...plan.fixtures].map((i) => footprint(i));
      polys.forEach((p, i) => {
        assert.ok(insideRoom(p, plan.room), `${shape} ${i} inside, arranged ${arrange}`);
        polys.slice(i + 1).forEach((q) => assert.ok(!overlaps(p, q)));
      });
    }
  }
});

test('every shape has one position per chair', () => {
  for (const shape of ['round', 'long', 'head']) {
    for (const seats of [1, 2, 7, 12]) assert.equal(seatPositions({ shape, seats, rot: 30 }).length, seats);
  }
});

test('CSV: quotes, line breaks in cells, tabs and byte order marks', () => {
  assert.deepEqual(parseCells('\uFEFFa,"b, ""c""\nd"\r\n\r\n1,2'), [['a', 'b, "c"\nd'], ['1', '2']]);
  assert.deepEqual(parseCells('Name\tMeal\nMeg "Peg" O’Neil\tFish, grilled'), [['Name', 'Meal'], ['Meg "Peg" O’Neil', 'Fish, grilled']]);
});

test('RSVP wording', () => {
  const cases = { Attending: 'yes', 'Not Attending': 'no', Declined: 'no', 'No Response': 'pending', '': 'pending', 'Not yet replied': 'pending', no: 'no', Y: 'yes', 'Not coming': 'no' };
  for (const [text, want] of Object.entries(cases)) assert.equal(parseRsvp(text), want, text);
});

test('the first version’s CSV files still work, table tags included', () => {
  const plan = starterPlan();
  const result = importText(plan, 'First Name,Last Name,Tags,RSVP\nAna,Diaz,"Friends, Table 2",Attending\nBo,Lee,"💐 Rose Table",Attending\nCy,Fox,Table 2,Declined\n');
  assert.deepEqual(result, { added: 3, updated: 0, seated: 2 });
  const at = (name) => plan.tables.find((t) => t.name === name).seated.filter(Boolean).length;
  assert.equal(at('Table 2'), 1);
  assert.equal(at('💐 Rose Table'), 1);
  assert.deepEqual(plan.guests[0].groups, ['Friends']);
  assert.equal(plan.tables.length, 11);
});

test('importing again updates guests and keeps their seats', () => {
  const plan = planWith([]);
  importText(plan, 'Name,RSVP,Meal\nAna Diaz,,Fish\nAna Diaz,,Beef');
  seat(plan, plan.guests[0].id, plan.tables[0].id);
  assert.deepEqual(importText(plan, 'Name,RSVP,Meal\nana diaz,Yes,\nBo Lee,No,'), { added: 1, updated: 1, seated: 0 });
  assert.equal(plan.guests.length, 3);
  assert.deepEqual([plan.guests[0].rsvp, plan.guests[0].meal], ['yes', 'Fish']);
  assert.equal(counts(plan).seated, 1);
});

test('plain names, one per line', () => {
  const plan = planWith([]);
  importText(plan, 'Ana Diaz\nBo Lee\n');
  assert.deepEqual(plan.guests.map((g) => g.name), ['Ana Diaz', 'Bo Lee']);
});

test('exported CSV can be imported into an empty plan', () => {
  const plan = samplePlan();
  plan.guests[0].name = '=SUM(1)';
  const csv = toCsv(plan);
  assert.ok(csv.includes("'=SUM(1)"));
  const copy = starterPlan();
  importText(copy, csv);
  const strip = (p) => p.guests.map(({ id, ...g }) => g);
  assert.deepEqual(strip(copy), strip(plan));
  assert.equal(counts(copy).seated, counts(plan).seated);
});

test('checks catch broken rules, split parties, declines and lone guests', () => {
  const plan = planWith(['a', 'b', 'c', 'd'], [4, 4]);
  const [t1, t2] = plan.tables;
  const [a, b, c, d] = plan.guests;
  setRule(plan, 'apart', 'a', 'b');
  setRule(plan, 'together', 'c', 'd');
  ['a', 'b', 'c'].forEach((id) => seat(plan, id, t1.id));
  seat(plan, 'd', t2.id);
  assert.deepEqual(kinds(plan), ['apart', 'together']);
  setRule(plan, null, 'b', 'a');
  setRule(plan, null, 'c', 'd');
  c.party = d.party = 'CD';
  a.groups = b.groups = ['x'];
  c.groups = ['y'];
  assert.deepEqual(kinds(plan), ['party', 'alone']);
  d.rsvp = 'no';
  assert.ok(kinds(plan).includes('declined'));
});

test('new plans and the sample start without problems', () => {
  assert.deepEqual(findIssues(starterPlan()), []);
  assert.deepEqual(findIssues(samplePlan()), []);
});

test('auto-seat honours rules, parties and locked tables', () => {
  for (const seed of [1, 2, 3]) {
    const plan = samplePlan();
    const locked = structuredClone(plan.tables[0].seated);
    const { left } = autoSeat(plan, { fresh: true, random: seededRandom(seed) });
    assert.equal(left, 0);
    assert.deepEqual(plan.tables[0].seated, locked);
    assert.deepEqual(kinds(plan).filter((k) => ['apart', 'together', 'party', 'declined'].includes(k)), []);
    const ids = plan.tables.flatMap((t) => t.seated).filter(Boolean);
    assert.equal(new Set(ids).size, ids.length);
  }
});

test('auto-seat can fill empty chairs without moving anyone', () => {
  const plan = samplePlan();
  const before = plan.tables.map((t) => [...t.seated]);
  autoSeat(plan, { random: seededRandom(4) });
  before.forEach((seats, t) => seats.forEach((id, i) => id && assert.equal(plan.tables[t].seated[i], id)));
});

test('auto-seat leaves people out before it breaks "keep apart"', () => {
  const plan = planWith(['a', 'b', 'c'], [3]);
  setRule(plan, 'apart', 'a', 'b');
  assert.deepEqual(autoSeat(plan, { random: seededRandom(5) }), { seated: 2, left: 1 });
  assert.deepEqual(kinds(plan), []);
});

test('auto-seat handles 300 guests quickly', () => {
  const plan = starterPlan({ tables: 32, seats: 10 });
  for (let i = 0; i < 300; i++) plan.guests.push(makeGuest({ name: `G${i}`, groups: [`g${i % 9}`], party: `p${i >> 1}` }));
  const start = performance.now();
  assert.equal(autoSeat(plan, { random: seededRandom(6) }).left, 0);
  assert.ok(performance.now() - start < 3000);
});

test('plans survive saving and opening', () => {
  const plan = samplePlan();
  const copy = readPlan(JSON.stringify(plan));
  const strip = (p) => ({ ...p, rules: p.rules.map(({ id, ...r }) => r) });
  assert.deepEqual(strip(copy), strip(plan));
});

test('files from the first version open with everyone in place', () => {
  const g = (name, rsvp = 'Attending') => ({ name, rsvp, tags: ['Friends', 'Table 1'] });
  const guestData = Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`id${i}`, g(`G${i}`)]));
  guestData.id15.rsvp = 'Declined';
  const plan = readPlan(JSON.stringify({
    pageTitle: 'Ours',
    currentTableCount: 2,
    tableNames: { 1: 'Rose' },
    guestData,
    tableAssignments: {
      sweetheart: ['id0', 'id1'],
      1: [null, ...Array.from({ length: 13 }, (_, i) => `id${i + 2}`)], // over capacity
      2: [],
      9: ['id15'], // left behind when the table count went down
    },
  }));
  assert.equal(plan.title, 'Ours');
  assert.deepEqual(plan.tables.map((t) => [t.name, t.seated.filter(Boolean).length]), [['Sweethearts', 2], ['Rose', 13], ['Table 2', 0]]);
  assert.equal(plan.guests.length, 16);
  assert.equal(plan.guests[15].rsvp, 'no');
  assert.deepEqual(plan.guests[2].groups, ['Friends']);
});

test('first-version layouts don’t overlap', () => {
  for (const currentTableCount of [1, 7, 14, 20]) {
    const plan = readPlan(JSON.stringify({ currentTableCount, tableAssignments: {} }));
    assert.deepEqual(kinds(plan), [], `${currentTableCount} tables`);
  }
});

test('damaged files are repaired or refused', () => {
  assert.throws(() => readPlan('nope'), /isn’t a saved plan/);
  assert.throws(() => readPlan('[]'), /isn’t a saved plan/);
  assert.throws(() => readPlan('{"version":99}'), /newer/);
  const plan = readPlan(JSON.stringify({ version: 2, guests: [{ id: 'a', name: 'A' }], tables: [{ seats: 2, seated: ['a', 'ghost'] }, { seated: ['a'] }], fixtures: [{ kind: 'constructor' }], rules: [{ kind: 'apart', a: 'a', b: 'x' }] }));
  assert.deepEqual(plan.tables.map((t) => t.seated.filter(Boolean)), [['a'], []]);
  assert.deepEqual([plan.fixtures, plan.rules], [[], []]);
});

test('store: undo, redo, saving, and keeping an unreadable copy', () => {
  const data = new Map();
  const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  const store = createStore({ storage });
  store.replace(emptyPlan());
  assert.equal(store.canUndo, false);
  store.update((p) => { p.title = 'One'; });
  store.update((p) => { p.title = 'One'; });
  store.undo();
  assert.equal(store.plan.title, 'Our wedding');
  assert.equal(store.canUndo, false);
  store.redo();
  const again = createStore({ storage });
  assert.ok(again.load());
  assert.equal(again.plan.title, 'One');
  data.set(store.key, '{broken');
  assert.equal(createStore({ storage }).load(), false);
  assert.equal(data.get(`${store.key}-unreadable`), '{broken');
});
