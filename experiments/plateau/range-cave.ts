import { Vector3 } from 'three';
import { ascent, ascentSample, cutAscent } from './ascent';
import { boundaryInMountain, plane, type MeshData, type Point } from './cavity';
import { worldPlan, type Tier } from './mountain-tiers';
import { Rng } from '../../src/core/rng';
import { wallOutcrop } from './wall-outcrop';

// A rising gallery starts at the old east mouth and breaks into the open
// ascent from below. Both holes and the lining use the very same six faces.
const outside = 333, daylight = -76, crest = -40;
const end = ascentSample(crest);
// Bring the gallery up along the right bank so its open mouth leaves a continuous uphill tread.
const entryFloor = -8;
const grade = (end.y - entryFloor) / (outside - crest), bend = (end.z + end.w * .52) / (outside - crest);
const section = [
  [-10, 0], [10, 0], [10, 12], [5, 23], [-4, 25], [-10, 16],
];
function station(x: number, offset = 0, lift = 0): Point {
  return {x, y: entryFloor + (outside - x) * grade + lift, z: (outside - x) * bend + offset};
}
export const galleryPlanes = [plane(-1, 0, 0, daylight), plane(1, 0, 0, -outside)];
const faces: Point[][] = [];
for (const [i, [z, y]] of section.entries()) {
  const [nextZ, nextY] = section[(i + 1) % section.length];
  const dz = nextZ - z, dy = nextY - y;
  const tilt = dy * bend - dz * grade;
  galleryPlanes.push(plane(tilt, -dz, dy, -tilt * outside - dy * z + dz * (entryFloor + y)));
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
// A joint in the high bank exposes the upper end of the gallery. The two
// shoulders straddle it and the cap runs back into the existing hillside.
export function galleryBrow(seed:number) {
  const rng=new Rng(seed^0x7c913d);
  const pieces:ReturnType<typeof wallOutcrop>=[];
  const outline=[[-.50,-.27],[-.26,-.52],[.33,-.46],[.51,-.14],[.43,.38],[-.14,.49],[-.52,.23]];
  for(const [x,offset,lift,width,depth,height] of [
    [-21,18,-2,36,19,43],[-17,-10,11,26,10,26],[-18,4,19,45,34,19]
  ]) {
    const p=station(x,offset,lift);
    const corners=outline.map(([u,v])=>[u*width,v*depth,rng.float(-.09,.12),rng.float(.90,1.12)]);
    pieces.push(...wallOutcrop({...p,base:p.y,width,depth,height,angle:rng.float(-.12,.16),
      crown:1.55,wear:.21,rake:-3,lean:2},corners,rng.int(0,0x7fffffff)));
  }
  return pieces;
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
