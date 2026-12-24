// Pages for the printer.
import { h, plural, s } from './dom.mjs';
import { drawPlan } from './draw.mjs';
import { byId, byLastName, byTableName, seatMap, tally } from './model.mjs';

const sheet = (title, cls, ...kids) => h('section', { class: 'sheet' }, title && h('h1', null, title), h('div', { class: cls }, kids));

const PAGES = {
  plan({ plan, key }) {
    const { w, h: height } = plan.room;
    return sheet(plan.title, 'plan', s('svg', { viewBox: `-4 -4 ${w + 8} ${height + 8}` }, drawPlan(plan, { color: key.color })));
  },
  lists({ plan }) {
    return sheet(plan.title, 'lists', plan.tables.filter((t) => t.seated.some(Boolean)).toSorted(byTableName).map((t) => {
      const people = t.seated.filter(Boolean).map((id) => byId(plan.guests, id));
      const meals = tally(people.map((g) => g.meal).filter(Boolean));
      return h('section', null, h('h2', null, t.name),
        h('ul', null, people.map((g) => h('li', null, g.name, (g.meal || g.notes) && h('small', null, [g.meal, g.notes].filter(Boolean).join('. '))))),
        meals.length > 0 && h('small', null, `${plural(people.length, 'guest')}: ${meals.map(([m, n]) => `${n} ${m}`).join(', ')}`));
    }));
  },
  index({ plan }) {
    const seats = seatMap(plan);
    return sheet(plan.title, 'index', h('ul', null, plan.guests.filter((g) => seats.has(g.id)).toSorted(byLastName)
      .map((g) => h('li', null, h('span', null, g.name), h('span', null, seats.get(g.id).table.name)))));
  },
  cards({ plan }) {
    return sheet('', 'cards', plan.tables.toSorted(byTableName).flatMap((t) => t.seated.filter(Boolean)
      .map((id) => h('div', null, h('strong', null, byId(plan.guests, id).name), h('span', null, t.name)))));
  },
};

export function preparePrint(app, parts) {
  document.getElementById('print').replaceChildren(...parts.map((part) => PAGES[part](app)));
}

export function printPlan(app, parts) {
  preparePrint(app, parts);
  window.print();
}
