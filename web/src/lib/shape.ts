// Small helpers for drawing an area. Points are [x, y]: pixels or degrees.
export type Point = [number, number];

// Metres between two places [lng, lat]. Exact enough for some kilometres.
export function metres(a: Point, b: Point) {
  const x = (b[0] - a[0]) * Math.cos((a[1] + b[1]) * Math.PI / 360), y = b[1] - a[1];
  return Math.hypot(x, y) * 111195;
}

// Is the point inside the shape? A shape is a list of rings, also many parts or holes.
export function insideShape(point: Point, coordinates: unknown): boolean {
  let inside = false;
  const walk = (list: unknown[]) => {
    // A ring is a list of points; everything else is a list of rings or parts.
    if (typeof (list[0] as unknown[])?.[0] !== 'number') { list.forEach(part => walk(part as unknown[])); return; }
    const ring = list as Point[];
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [a, b] = [ring[i], ring[j]];
      if (a[1] > point[1] !== b[1] > point[1] && point[0] < (b[0] - a[0]) * (point[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
  };
  walk(coordinates as unknown[]);
  return inside;
}

// Distance from p to the line piece a-b.
export function distanceToLine(p: Point, a: Point, b: Point) {
  const dx = b[0] - a[0], dy = b[1] - a[1], length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length)); // t = place on the line, 0 to 1
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

// Which points of a free-hand line are important? Returns their positions.
// A point is dropped if the line stays closer than "tolerance" without it.
export function importantPoints(points: Point[], tolerance: number, from = 0, to = points.length - 1): number[] {
  if (to <= from) return [from];
  let far = from, most = 0;
  for (let i = from + 1; i < to; i++) {
    const distance = distanceToLine(points[i], points[from], points[to]);
    if (distance > most) { most = distance; far = i; }
  }
  if (most <= tolerance) return [from, to];
  return [...importantPoints(points, tolerance, from, far), ...importantPoints(points, tolerance, far, to).slice(1)];
}

// Does the closed shape cross itself, like the number 8?
export function crossesItself(points: Point[]) {
  const n = points.length;
  const side = (a: Point, b: Point, c: Point) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue; // these two lines are neighbours
    const a = points[i], b = points[i + 1], c = points[j], d = points[(j + 1) % n];
    if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
  }
  return false;
}
