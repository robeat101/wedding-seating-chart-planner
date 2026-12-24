// Seats guests automatically with simulated annealing: start from a sensible
// guess, then try hundreds of thousands of small moves, keeping good ones and,
// early on, some bad ones so it doesn't get stuck.
import { sameParty, sharesGroup } from './checks.mjs';
import { seatPositions } from './geometry.mjs';
import { isComing, seatMap } from './model.mjs';

const TOGETHER = 60;
const PARTY = 30;
const GROUP = 3;
const APART = -1000;
const ALONE = -20;
const UNSEATED = -400; // worse than splitting a party, better than breaking "apart"

export function seededRandom(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Changes the plan. Locked tables are never touched. With `fresh`, everyone at
// an unlocked table is seated again; otherwise only empty chairs are filled.
export function autoSeat(plan, { fresh = false, includePending = true, random = Math.random } = {}) {
  const tables = plan.tables.filter((t) => !t.locked);
  if (fresh) tables.forEach((t) => t.seated.fill(null));

  const placed = seatMap(plan);
  const eligible = (g) => isComing(g) && (includePending || g.rsvp === 'yes');
  const moving = plan.guests.filter((g) => !placed.has(g.id) && eligible(g));
  const fixed = tables.flatMap((t) => t.seated.filter(Boolean).map((id) => plan.guests.find((g) => g.id === id)));
  if (!moving.length || !tables.length) return { seated: 0, left: moving.length };

  // Keep groups and parties next to each other in the starting guess.
  const order = (g) => `${g.groups[0] ?? '~'}\t${g.party || '~'}`;
  moving.sort((a, b) => order(a).localeCompare(order(b)));

  const people = [...moving, ...fixed];
  const likes = affinity(people, plan.rules);
  const n = people.length;
  const m = moving.length;
  const POOL = tables.length; // an extra "table" for guests without a seat

  const free = tables.map((t) => t.seated.filter((id) => !id).length);
  free.push(Infinity);
  const settled = tables.map((t) => t.seated.filter(Boolean).map((id) => people.findIndex((g) => g.id === id)));
  settled.push([]);
  const members = free.map(() => []);
  const at = new Int32Array(m);
  let next = 0;
  for (let i = 0; i < m; i++) {
    while (next < POOL && members[next].length >= free[next]) next++;
    at[i] = next;
    members[next].push(i);
  }

  const score = (t) => {
    if (t === POOL) return members[t].length * UNSEATED;
    const all = settled[t].concat(members[t]);
    let sum = 0;
    for (let i = 0; i < all.length; i++) {
      let knows = false;
      for (let j = 0; j < all.length; j++) {
        if (i === j) continue;
        const v = likes[all[i] * n + all[j]];
        if (v > 0) knows = true;
        if (j > i) sum += v;
      }
      if (!knows) sum += ALONE;
    }
    return sum;
  };

  const partyOf = people.map((g) => g.party);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const companions = (i) =>
    partyOf[i] ? members[at[i]].filter((j) => partyOf[j] === partyOf[i]) : [i];

  const scores = members.map((_, t) => score(t));
  let total = scores.reduce((a, b) => a + b, 0);
  let best = total;
  let bestAt = at.slice();

  const steps = Math.min(300000, 20000 + m * 2500);
  const hot = 40;
  const cold = 0.5;
  for (let step = 0; step < steps; step++) {
    const guest = Math.floor(random() * m);
    const from = at[guest];
    const to = Math.floor(random() * (POOL + 1));
    if (to === from) continue;
    const going = random() < 0.5 ? companions(guest) : [guest];
    if (going.length > free[to]) continue;

    // Make room by sending the same number of people back, parties first.
    const coming = [];
    let need = going.length - (free[to] - members[to].length);
    while (need > 0) {
      const rest = members[to].filter((i) => !coming.includes(i));
      for (const i of companions(pick(rest))) {
        if (need > 0 && !coming.includes(i)) {
          coming.push(i);
          need--;
        }
      }
    }

    const oldFrom = members[from];
    const oldTo = members[to];
    members[from] = oldFrom.filter((i) => !going.includes(i)).concat(coming);
    members[to] = oldTo.filter((i) => !coming.includes(i)).concat(going);
    const a = score(from);
    const b = score(to);
    const change = a + b - scores[from] - scores[to];
    const heat = hot * (cold / hot) ** (step / steps);
    if (change >= 0 || random() < Math.exp(change / heat)) {
      scores[from] = a;
      scores[to] = b;
      going.forEach((i) => (at[i] = to));
      coming.forEach((i) => (at[i] = from));
      total += change;
      if (total > best + 1e-6) {
        best = total;
        bestAt = at.slice();
      }
    } else {
      members[from] = oldFrom;
      members[to] = oldTo;
    }
  }

  tables.forEach((table, t) => {
    const arriving = moving.filter((_, i) => bestAt[i] === t);
    if (arriving.length) chooseChairs(table, arriving, people, likes);
  });
  const left = bestAt.reduce((sum, t) => sum + (t === POOL ? 1 : 0), 0);
  return { seated: m - left, left };
}

function affinity(people, rules) {
  const n = people.length;
  const index = new Map(people.map((g, i) => [g.id, i]));
  const likes = new Float32Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const v = (sameParty(people[i], people[j]) ? PARTY : 0) + (sharesGroup(people[i], people[j]) ? GROUP : 0);
      likes[i * n + j] = likes[j * n + i] = v;
    }
  }
  for (const { kind, a, b } of rules) {
    const i = index.get(a);
    const j = index.get(b);
    if (i === undefined || j === undefined) continue;
    likes[i * n + j] = likes[j * n + i] = kind === 'apart' ? APART : TOGETHER;
  }
  return likes;
}

// Puts people who belong together in neighbouring chairs.
function chooseChairs(table, arriving, people, likes) {
  const spots = seatPositions(table);
  const near = spots.map((p, i) =>
    spots.flatMap((q, j) => {
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      return i === j || d > 62 ? [] : [[j, d < 36 ? 1 : 0.35]];
    }));
  const index = new Map(people.map((g, i) => [g.id, i]));
  const chairs = table.seated.flatMap((id, i) => (id ? [] : [i]));
  chairs.forEach((chair, i) => (table.seated[chair] = arriving[i]?.id ?? null));

  const comfort = () => {
    let sum = 0;
    near.forEach((list, i) => {
      if (!table.seated[i]) return;
      const a = index.get(table.seated[i]);
      for (const [j, w] of list) {
        if (table.seated[j]) sum += w * Math.max(0, likes[a * people.length + index.get(table.seated[j])]);
      }
    });
    return sum;
  };
  const swap = (i, j) => ([table.seated[i], table.seated[j]] = [table.seated[j], table.seated[i]]);
  let current = comfort();
  for (let improved = true, pass = 0; improved && pass < 10; pass++) {
    improved = false;
    for (const i of chairs) {
      for (const j of chairs) {
        if (j <= i) continue;
        swap(i, j);
        const now = comfort();
        if (now > current + 1e-6) {
          current = now;
          improved = true;
        } else swap(i, j);
      }
    }
  }
}
