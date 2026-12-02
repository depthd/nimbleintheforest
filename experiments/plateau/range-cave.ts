import { Vector3 } from 'three';
import { ascent, ascentSample, cutAscent } from './ascent';
import { boundaryInMountain, plane, type MeshData, type Point } from './cavity';
import { worldPlan, type Tier } from './mountain-tiers';

// A rising gallery starts at the old east mouth and breaks into the open
// ascent from below. Both holes and the lining use the very same six faces.
const outside = 333, daylight = -76, crest = -40;
const end = ascentSample(crest);
const grade = end.y / (outside - crest), bend = end.z / (outside - crest);
const section = [
  [-10, 0], [10, 0], [10, 12], [5, 23], [-4, 25], [-10, 16],
];
function station(x: number, offset = 0, lift = 0): Point {
  return {x, y: (outside - x) * grade + lift, z: (outside - x) * bend + offset};
}
export const galleryPlanes = [plane(-1, 0, 0, daylight), plane(1, 0, 0, -outside)];
const faces: Point[][] = [];
for (const [i, [z, y]] of section.entries()) {
  const [nextZ, nextY] = section[(i + 1) % section.length];
  const dz = nextZ - z, dy = nextY - y;
  const tilt = dy * bend - dz * grade;
  galleryPlanes.push(plane(tilt, -dz, dy, -tilt * outside - dy * z + dz * y));
  faces.push([station(daylight, nextZ, nextY), station(outside, nextZ, nextY),
    station(outside, z, y), station(daylight, z, y)]);
}
export function lineGallery(source: MeshData) {
  // The cut ascent is already air, including where its floor meets the gallery.
  const lining = boundaryInMountain(source, faces, {
    minX: daylight, maxX: outside, minZ: Math.min(0, station(daylight).z) - 10,
    maxZ: Math.max(0, station(daylight).z) + 10,
  });
  return cutAscent(lining);
}
export function galleryRoute(tier: Tier, surface: (x: number, z: number) => number) {
  const route: Vector3[] = [];
  for (let x = outside + 6; x >= daylight; x -= 2) {
    const p = station(x), path = ascentSample(x), w = worldPlan(tier, x, p.z);
    const inAscent = x < ascent.end && Math.abs(p.z - path.z) < path.w;
    const floor = Math.min(Math.max(0, p.y), surface(x, p.z), inAscent ? path.y : Infinity);
    route.push(new Vector3(w.x, tier.y + tier.rise * (tier.passage?.elevation(x, floor, p.z) ?? floor), w.z));
  }
  return {route, lower:route[0], upper:route[route.length - 1]};
}
