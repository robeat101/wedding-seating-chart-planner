// A made-up wedding to explore.
import { arrangeTables, makeFixture, makeGuest, resizeTable, seat, setRule, starterPlan } from './model.mjs';

const PEOPLE = {
  'Maya’s family': 'Anita Rao, Suresh Rao / Kavya Rao, Dev Rao, Isha Rao / Leela Iyer, Mohan Iyer / Nikhil Iyer / Padma Krishnan / Vikram Shetty, Tara Shetty, Rohan Shetty / Geeta Menon, Arun Menon / Lakshmi Pillai',
  'Theo’s family': 'Ellen Marsh, Robert Marsh / Hannah Marsh, Luke Doyle, Finn Doyle / Peggy Marsh / Colin Marsh, Joyce Marsh / Ruth Whitlock, Alan Whitlock / Simon Whitlock / Bridget Doyle, Patrick Doyle / Moira Kelly, Sean Kelly / Agnes Kelly',
  College: 'Jordan Ellis, Sam Ortega / Naomi Fischer / Caleb Wright, Zoe Wright / Imani Brooks / Marcus Bell, Lena Hoffman / Yuki Tanaka / Diego Santos, Clara Santos / Owen Price / Fatima Haddad, Karim Haddad / Bea Lindqvist',
  'Maya’s work': 'Grace Liu, Peter Novak / Andre Baptiste / Olivia Chen, Ben Chen / Samira Aziz / Tom Hargrove / Ines Moreau, Paul Moreau / Rachel Stein / Wes Adeyemi',
  'Theo’s work': 'Dana Kowalski, Chris Kowalski / Malik Johnson / Freya Olsen / Hugo Alvarez, Mia Alvarez / Stella Park / Greg Tolliver / Nadia Petrova, Ivan Petrov',
  Neighbors: 'Frank Delgado, Rosa Delgado / Ida Bloom / Walt Jennings, Carol Jennings / Teddy Nguyen, Linh Nguyen',
};
const MEALS = ['Short rib', 'Sea bass', 'Mushroom risotto', 'Short rib', 'Sea bass'];

export function samplePlan() {
  const plan = starterPlan({ tables: 10, seats: 8 });
  plan.title = 'Maya & Theo';
  let n = 0;
  const add = (name, props) => {
    const guest = makeGuest({ name, meal: MEALS[(n * 7) % 5], rsvp: n % 9 === 4 ? 'pending' : 'yes', ...props });
    n++;
    plan.guests.push(guest);
    return guest;
  };
  for (const [group, text] of Object.entries(PEOPLE)) {
    for (const party of text.split(' / ')) {
      const names = party.split(', ');
      for (const name of names) add(name, { groups: [group], party: names.length > 1 ? `${names[0]}’s party` : '' });
    }
  }
  const find = (name) => plan.guests.find((g) => g.name === name);
  find('Rachel Stein').rsvp = 'no';
  find('Simon Whitlock').rsvp = 'no';
  find('Rachel Stein').meal = find('Simon Whitlock').meal = '';
  find('Yuki Tanaka').notes = 'Shellfish allergy';
  find('Finn Doyle').notes = 'Needs a high chair';
  find('Padma Krishnan').notes = 'Vegetarian, no onion or garlic';
  find('Padma Krishnan').meal = 'Mushroom risotto';
  setRule(plan, 'apart', find('Colin Marsh').id, find('Moira Kelly').id);
  setRule(plan, 'apart', find('Naomi Fischer').id, find('Owen Price').id);
  setRule(plan, 'together', find('Bea Lindqvist').id, find('Imani Brooks').id);

  const maya = add('Maya Rao', { rsvp: 'yes' });
  const theo = add('Theo Marsh', { rsvp: 'yes' });
  seat(plan, maya.id, plan.tables[0].id);
  seat(plan, theo.id, plan.tables[0].id);
  // Seat a few people, so there is something to look at and something to do.
  ['Anita Rao', 'Suresh Rao', 'Kavya Rao', 'Dev Rao', 'Isha Rao', 'Padma Krishnan'].forEach((name) => seat(plan, find(name).id, plan.tables[1].id));
  ['Ellen Marsh', 'Robert Marsh', 'Hannah Marsh', 'Luke Doyle', 'Finn Doyle', 'Peggy Marsh'].forEach((name) => seat(plan, find(name).id, plan.tables[2].id));
  resizeTable(plan, plan.tables[3].id, 10);
  // Set out the room around the bar and cake, then add a doorway at the end.
  const { room } = plan;
  plan.fixtures.push(makeFixture('bar', { x: 72, y: 24 }), makeFixture('cake', { x: room.w - 60, y: 36 }));
  arrangeTables(plan);
  room.h += 24;
  plan.fixtures.push(makeFixture('entrance', { x: room.w / 2, y: room.h - 12 }));
  return plan;
}
