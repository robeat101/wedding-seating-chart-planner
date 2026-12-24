// Shapes and positions. All lengths are in inches, and x/y is always a centre.

export const CHAIR = 20;
const PITCH = 25; // room for one person along a straight edge
const REACH = 24; // how far chairs stick out past the table edge

export function tableSize({ shape, seats }) {
  if (shape === 'round') {
    const d = Math.max(36, (seats * 20) / Math.PI);
    return { w: d, h: d };
  }
  if (shape === 'long') return { w: Math.max(48, Math.ceil(seats / 2) * PITCH), h: 36 };
  return { w: Math.max(48, seats * PITCH), h: 30 };
}

export function rotate({ x, y }, degrees) {
  const a = (degrees * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: x * c - y * s, y: x * s + y * c };
}

// Chair positions relative to the table's centre, with rotation applied.
// nx/ny points away from the table.
export function seatPositions(table) {
  const { w, h } = tableSize(table);
  const n = table.seats;
  const out = [];
  const add = (x, y, nx, ny) => {
    const p = rotate({ x, y }, table.rot || 0);
    const d = rotate({ x: nx, y: ny }, table.rot || 0);
    out.push({ x: p.x, y: p.y, nx: d.x, ny: d.y });
  };
  if (table.shape === 'round') {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI - Math.PI / 2;
      add(Math.cos(a) * (w / 2 + 12), Math.sin(a) * (w / 2 + 12), Math.cos(a), Math.sin(a));
    }
    return out;
  }
  const top = table.shape === 'long' ? Math.ceil(n / 2) : n;
  const row = (count, i) => ((i + 0.5) / count - 0.5) * w;
  for (let i = 0; i < top; i++) add(row(top, i), -h / 2 - 12, 0, -1);
  // The far side runs backwards, so seat numbers go around the table.
  for (let i = n - top - 1; i >= 0; i--) add(row(n - top, i), h / 2 + 12, 0, 1);
  return out;
}

// The floor area an item takes up, chairs included, as a polygon.
export function footprint(item, pad = 0) {
  const isTable = 'seats' in item;
  const size = isTable ? tableSize(item) : item;
  const reach = (isTable ? REACH : 0) + pad;
  if (item.shape === 'round') {
    const r = (size.w / 2 + reach) / Math.cos(Math.PI / 16);
    return Array.from({ length: 16 }, (_, i) => {
      const a = ((i + 0.5) / 16) * 2 * Math.PI;
      return { x: item.x + Math.cos(a) * r, y: item.y + Math.sin(a) * r };
    });
  }
  const w = size.w / 2 + pad;
  const top = size.h / 2 + reach;
  const bottom = size.h / 2 + (item.shape === 'head' ? pad : reach);
  return [[-w, -top], [w, -top], [w, bottom], [-w, bottom]].map(([x, y]) => {
    const p = rotate({ x, y }, item.rot || 0);
    return { x: item.x + p.x, y: item.y + p.y };
  });
}

// Separating axis test for two convex polygons. Touching edges don't count.
export function overlaps(a, b) {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % poly.length];
      const nx = q.y - p.y;
      const ny = p.x - q.x;
      const range = (pts) => {
        const d = pts.map((v) => v.x * nx + v.y * ny);
        return [Math.min(...d), Math.max(...d)];
      };
      const [a0, a1] = range(a);
      const [b0, b1] = range(b);
      if (a1 <= b0 + 1e-6 || b1 <= a0 + 1e-6) return false;
    }
  }
  return true;
}

export function insideRoom(poly, room) {
  return poly.every((p) => p.x >= 0 && p.y >= 0 && p.x <= room.w && p.y <= room.h);
}
