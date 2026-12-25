export type Point = { x: number; z: number };
type Cube = [number, number, number];
const INNER = 10 / 3 * Math.sqrt(3) / 2;
const OUTER = 10 / 3;

export function toWorldPosition(locationX: number, locationZ: number): Point {
  const q = (locationX - Math.trunc(locationZ / 2)) / 1000;
  const r = locationZ / 1000;
  return fromAxial(q, r);
}

export function fromAxial(q: number, r: number): Point {
  return { x: (2 * q + r) * INNER, z: 1.5 * r * OUTER };
}

function toCube(p: Point): Cube {
  const r = p.z / (1.5 * OUTER);
  const q = p.x / (2 * INNER) - r / 2;
  return [q, -q - r, r];
}

function snapCube([x, y, z]: Cube): Cube {
  let rx = Math.round(x), ry = Math.round(y), rz = Math.round(z);
  const dx = Math.abs(rx - x), dy = Math.abs(ry - y), dz = Math.abs(rz - z);
  if (dx > dy && dx > dz) rx = -ry - rz;
  else if (dy > dz) ry = -rx - rz;
  else rz = -rx - ry;
  return [rx, ry, rz];
}

export function hexDistance(a: Point, b: Point) {
  const ac = toCube(a), bc = toCube(b);
  return Math.max(...ac.map((n, i) => Math.abs(n - bc[i])));
}

export function centerAngle(angles: number[]): number | null {
  if (!angles.length || angles.some(a => !Number.isFinite(a))) return null;
  const x = angles.reduce((s, a) => s + Math.cos(a), 0);
  const z = angles.reduce((s, a) => s + Math.sin(a), 0);
  if (Math.hypot(x, z) < 1e-7) return null;
  return Math.atan2(z, x);
}

// The angle is from the snapped small-hex center, but distance is from
// the fractional mobile position. Intersect the bearing ray with the
// hex-distance contour centered on the fractional position.
export function estimateTarget(player: Point, angles: number[], distance: number) {
  if (!Number.isFinite(distance) || distance < 0 || distance > 100000) return null;
  const angle = centerAngle(angles);
  if (angle === null) return null;
  const pc = toCube(player);
  const sc = snapCube(pc);
  const d = toCube({ x: Math.cos(angle), z: Math.sin(angle) });
  let entry = 0, exit = Infinity;
  for (let i = 0; i < 3; i++) {
    const offset = sc[i] - pc[i];
    if (Math.abs(d[i]) < 1e-12) {
      if (Math.abs(offset) > distance + 1e-6) return null;
      continue;
    }
    const a = (-distance - offset) / d[i];
    const b = (distance - offset) / d[i];
    entry = Math.max(entry, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
  }
  if (entry > exit + 1e-6 || exit < 0 || !Number.isFinite(exit)) return null;
  const start = fromAxial(sc[0], sc[2]);
  const pointAt = (t: number) => ({
    x: start.x + Math.cos(angle) * t,
    z: start.z + Math.sin(angle) * t
  });
  // If the snapped origin is outside the distance contour, both entry
  // and exit may satisfy the clue. Do not present an ambiguous solution.
  if (entry > 1e-6 && exit - entry > 1e-6) return null;
  const continuous = pointAt(exit);
  const snapped = snapCube(toCube(continuous));
  const target = fromAxial(snapped[0], snapped[2]);
  return {
    angleRadians: angle,
    // 0=N, 90=E, assuming +Z north and +X east.
    compassDegrees: ((90 - angle * 180 / Math.PI) % 360 + 360) % 360,
    world: continuous,
    nearestHex: { q: snapped[0], r: snapped[2], world: target },
    hexDistanceResidual: hexDistance(player, target) - distance,
  };
}
