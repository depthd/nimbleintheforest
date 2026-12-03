import type { Place, Region } from './region';
import { RoadGrid, ROAD_GRID_STEP, roadDistance as length, approach, trace, type RoadPoint } from './road-grid';
import { bridgeAcross } from './road-bridges';
export type { RoadPoint } from './road-grid';
interface Anchor {
  name: string;
  id: string;
  point: RoadPoint;
  priority: number;
}
function outsideDoor(p: Place, d: number): RoadPoint {
  return { x: p.x + Math.sin(p.yaw) * d, z: p.z + Math.cos(p.yaw) * d };
}
function walkToEntrance(r: Region, access: RoadPoint, entry: RoadPoint) {
  const d = length(access, entry), n = Math.ceil(d);
  if (!n)
    return true;
  const dx = (entry.x - access.x) / n, dz = (entry.z - access.z) / n;
  let previous = r.heightAt(access.x, access.z);
  for (let i = 0; i <= n; i++) {
    const x = access.x + i * dx, z = access.z + i * dz, h = r.heightAt(x, z);
    if (Math.abs(previous - h) > .68 * d / n || r.skin?.covers(x, z) || r.inMountainSite(x, z, 2))
      return false;
    for (const offset of [-.5, 0, .5]) {
      if (Number.isFinite(r.waterAt(x + dz * n / d * offset, z - dx * n / d * offset)))
        return false;
    }
    previous = h;
  }
  return true;
}
function existingAnchors(r: Region): Anchor[] {
  const result: Anchor[] = [];
  r.places.forEach((p, i) => {
    const destinations = {
      hut: ['Заимка', 7.5, 2, 1.9], fishing: ['Рыбацкая изба', 7.5, 2, 1.65],
      station: ['Метеостанция', 9, 4, 2.3], logging: ['Лесосека', 9, 3, 4.5],
      leanto: ['Навес', 6.5, 1, 1]
    } as const;
    if (!(p.kind in destinations))
      return;
    const [name, offset, priority, entryOffset] = destinations[p.kind as keyof typeof destinations];
    const point = outsideDoor(p, offset);
    if (walkToEntrance(r, point, outsideDoor(p, entryOffset)))
      result.push({ id: 'place-' + i, name, point, priority });
  });
  if (r.sites.tower) {
    const t = r.sites.tower;
    const point = { x: t.x - 2.5, z: t.z + 8 };
    if (walkToEntrance(r, point, { x: t.x - 2.5, z: t.z + 2.5 }))
      result.push({ id: 'tower', name: 'Пожарная вышка', point, priority: 3 });
  }
  return result;
}
export interface Road {
  kind: 'main' | 'branch';
  /** Full surface width, in metres. */
  width: number;
  points: RoadPoint[];
}
export interface RoadDestination extends RoadPoint {
  label: string;
}
export interface RoadNetwork {
  roads: Road[];
  destinations: RoadDestination[];
  crossings?: {
    a: RoadPoint;
    b: RoadPoint;
  }[];
}
interface Reached {
  anchor: Anchor;
  cost: number;
  id: number;
  shelter?: Place;
}
type Flood = ReturnType<RoadGrid['flood']>;
interface Run {
  ids: number[];
  flood: Flood;
  start?: RoadPoint;
  end: RoadPoint;
  kind: Road['kind'];
}
function trunkValue(start: RoadPoint, destination: Reached) {
  return length(start, destination.anchor.point) + destination.anchor.priority * 78 - destination.cost * .15;
}
function makeShelter(r: Region, door: RoadPoint, from: RoadPoint): Place | undefined {
  const d = length(door, from);
  if (!d)
    return;
  // Keep the stock lean-to facing back down its approach, beyond the end of the road.
  const dx = (door.x - from.x) / d, dz = (door.z - from.z) / d;
  const x = door.x + dx * 5.8, z = door.z + dz * 5.8;
  if (!r.inside(x, z, 22) || r.inMountainSite(x, z, 20) || Math.hypot(x, z) < 65 ||
    r.places.some(p => Math.hypot(p.x - x, p.z - z) < 38) ||
    r.caves.some(p => Math.hypot(p.x - x, p.z - z) < 38) ||
    r.pillars.some(p => Math.hypot(p.x - x, p.z - z) < p.r + 10) ||
    (r.sites.tower && Math.hypot(r.sites.tower.x - x, r.sites.tower.z - z) < 24))
    return;
  const y = r.heightAt(x, z);
  for (let a = -4; a <= 4; a += 2)
    for (let b = -4; b <= 4; b += 2) {
      if (Number.isFinite(r.waterAt(x + a, z + b)) || Math.abs(r.heightAt(x + a, z + b) - y) > .48 ||
        r.skin?.covers(x + a, z + b))
        return;
    }
  return {
    kind: 'leanto', x, y, z, yaw: Math.atan2(-dx, -dz), remote: Math.min(1, Math.hypot(x, z) / (r.size * .5)),
    data: { clear: 6, roadside: true }
  };
}
// When there is no building on this dry landmass, choose a buildable stopping
// place from the reached cells. Every fallback therefore has a real game object.
function roadsideStop(grid: RoadGrid, flood: Flood, targetDistance: number, source: RoadPoint, available: (id: number) => boolean): Reached | undefined {
  const region = grid.region;
  const candidates: {
    id: number;
    score: number;
  }[] = [];
  const min = Math.min(targetDistance * .44, 100), max = targetDistance * 2.7;
  for (let id = 0; id < grid.count; id++) {
    if (flood.prev[id] < 0 || flood.dist[id] < min || flood.dist[id] > max)
      continue;
    const p = grid.point(id);
    // Sample every other grid cell. The flood itself still uses all cells.
    if (((id % grid.n) & 1) || ((Math.floor(id / grid.n)) & 1) || !available(id))
      continue;
    const score = Math.abs(flood.dist[id] - targetDistance) + region.slopeAt(p.x, p.z) * 180 -
      Math.min(length(p, source), targetDistance) * .12;
    candidates.push({ id, score });
  }
  candidates.sort((a, b) => a.score - b.score || a.id - b.id);
  for (const { id } of candidates) {
    const point = grid.point(id);
    const shelter = makeShelter(region, point, grid.point(flood.prev[id]));
    if (shelter)
      return {
        id, cost: flood.dist[id], shelter,
        anchor: { id: 'roadside-' + id, name: 'Дорожный навес', point, priority: 1 }
      };
  }
}
function simplify(grid: RoadGrid, input: RoadPoint[], fixed: Set<RoadPoint>) {
  const pts = input.filter((p, i) => !i || length(p, input[i - 1]) > .01);
  if (pts.length < 3)
    return pts;
  const result = [pts[0]];
  let i = 0;
  while (i < pts.length - 1) {
    let last = i + 1;
    // Keep branch mouths verbatim; a branch must touch the rendered main road.
    for (let j = i + 2; j < pts.length; j++) {
      if (fixed.has(pts[j - 1]) || length(pts[i], pts[j]) > 34)
        break;
      if (!Number.isFinite(grid.cost(pts[i], pts[j])))
        break;
      last = j;
    }
    result.push(pts[last]);
    i = last;
  }
  return result;
}
export function generateRoads(region: Region): RoadNetwork {
  const result: RoadNetwork = { roads: [], destinations: [] };
  // This layout may also be rebuilt in the diagnostic runner.
  for (let i = region.places.length - 1; i >= 0; i--)
    if (region.places[i].data.roadside)
      region.places.splice(i, 1);
  const anchors = existingAnchors(region);
  const home: Anchor = { id: 'house', name: 'Дом', point: { x: 1.8, z: 9.5 }, priority: 4 };
  const grid = new RoadGrid(region);
  const all = [home, ...anchors];
  const access = new Map(all.map(a => [a.id, grid.accessPoints(a.point)]));
  let start: Anchor = home;
  let primary: Reached | undefined;
  let first: Flood | undefined;
  const visited = new Set<string>();
  let bestScore = -Infinity;
  // Compare inhabited components before choosing a trunk. A house can stand
  // alone behind a cliff or lake while several gameplay sites share another valley.
  for (const candidate of [...all].sort((a, b) => length(a.point, home.point) - length(b.point, home.point))) {
    if (visited.has(candidate.id))
      continue;
    visited.add(candidate.id);
    const starts = access.get(candidate.id)!;
    if (!starts.length)
      continue;
    const flood = grid.flood(starts);
    const reached: Reached[] = [];
    for (const a of all) {
      if (a === candidate)
        continue;
      const port = approach(grid, flood.dist, a.point);
      if (port.id < 0)
        continue;
      visited.add(a.id);
      if (port.cost >= 64 && length(candidate.point, a.point) >= 55)
        reached.push({ anchor: a, ...port });
    }
    reached.sort((a, b) => trunkValue(candidate.point, b) - trunkValue(candidate.point, a));
    const target = reached[0] ?? (bestScore < 100 ? roadsideStop(grid, flood, Math.min(480, region.size * .25), candidate.point, () => true) : undefined);
    if (!target)
      continue;
    const score = reached.length * 100 + (candidate === home ? 36 : 0) + Math.min(25, length(candidate.point, target.anchor.point) / 45);
    if (score > bestScore) {
      bestScore = score;
      primary = target;
      first = flood;
      start = candidate;
    }
  }
  // A narrow lake neck may separate the starting house from the settled area
  // without appearing in the river polylines. Consider one short physical deck
  // between already-reached banks; never bridge a dry ravine or steep rock face.
  if (first && start !== home && access.get(home.id)!.length) {
    const homeFlood = grid.flood(access.get(home.id)!);
    let bestBridge: Place | undefined, bestCost = Infinity;
    for (let id = 0; id < grid.count; id++) {
      if (!Number.isFinite(homeFlood.dist[id]))
        continue;
      const i = id % grid.n, j = Math.floor(id / grid.n);
      for (let dz = -4; dz <= 4; dz++)
        for (let dx = -4; dx <= 4; dx++) {
          const span = Math.hypot(dx, dz) * ROAD_GRID_STEP;
          if (span < 12 || span > 36)
            continue;
          const ci = i + dx, cj = j + dz;
          if (ci < 1 || cj < 1 || ci >= grid.n - 1 || cj >= grid.n - 1)
            continue;
          const other = cj * grid.n + ci;
          const score = homeFlood.dist[id] + first.dist[other] + span * 3;
          if (score >= bestCost)
            continue;
          const bridge = bridgeAcross(region, grid.point(id), grid.point(other));
          if (bridge) {
            bestBridge = bridge;
            bestCost = score;
          }
        }
    }
    if (bestBridge) {
      grid.addBridge(bestBridge);
      const connected = grid.flood(access.get(home.id)!);
      const options = anchors.map(a => ({ anchor: a, ...approach(grid, connected.dist, a.point) }))
        .filter(t => t.id >= 0).sort((a, b) => trunkValue(home.point, b) - trunkValue(home.point, a));
      if (options.some(t => t.anchor.id === start.id)) {
        start = home;
        first = connected;
        primary = options[0];
      }
    }
  }
  if (!first || !primary)
    return result;
  const main = trace(first.prev, primary.id);
  if (main.length < 2)
    return result;
  const runs: Run[] = [{ kind: 'main', ids: main, flood: first, start: start.point, end: primary.anchor.point }];
  const used = new Set(main), fixedIds = new Set<number>();
  const stops = [start, primary.anchor];
  if (primary.shelter)
    region.places.push(primary.shelter);
  const branches = grid.flood(main.map(id => ({ id, cost: 0 })));
  const remaining = all.filter(a => a !== start && a !== primary!.anchor)
    .map(a => ({ anchor: a, ...approach(grid, branches.dist, a.point) }))
    .filter(t => t.id >= 0).sort((a, b) => a.cost - b.cost || b.anchor.priority - a.anchor.priority);
  const mainEnds = [grid.point(main[0]), grid.point(main[main.length - 1])];
  let interiorFork = false;
  const addBranch = (t: Reached) => {
    const ids = trace(branches.prev, t.id);
    let lastJoin = ids.length - 1;
    while (lastJoin >= 0 && !used.has(ids[lastJoin]))
      lastJoin--;
    if (lastJoin < 0)
      return false;
    const own = ids.slice(lastJoin), join = grid.point(own[0]);
    if (own.length === 1 && length(join, t.anchor.point) < .01) {
      fixedIds.add(own[0]);
      stops.push(t.anchor);
      return true;
    }
    if (t.shelter)
      region.places.push(t.shelter);
    fixedIds.add(own[0]);
    own.forEach(id => used.add(id));
    runs.push({ kind: 'branch', ids: own, flood: branches, end: t.anchor.point });
    stops.push(t.anchor);
    if (mainEnds.every(p => length(p, join) > 20))
      interiorFork = true;
    return true;
  };
  for (const target of remaining)
    addBranch(target);
  if (!interiorFork) {
    const origins = new Int32Array(grid.count).fill(-1);
    const origin = (id: number) => {
      let v = id;
      while (branches.prev[v] >= 0 && origins[v] < 0)
        v = branches.prev[v];
      const root = origins[v] >= 0 ? origins[v] : v;
      v = id;
      while (origins[v] < 0) {
        origins[v] = root;
        if (branches.prev[v] < 0)
          break;
        v = branches.prev[v];
      }
      return root;
    };
    const target = roadsideStop(grid, branches, Math.min(210, region.size * .13), start.point, id => {
      if (used.has(id))
        return false;
      const p = grid.point(origin(id));
      return mainEnds.every(e => length(p, e) > 22);
    });
    if (target)
      addBranch(target);
  }
  const nodes = new Map<number, RoadPoint>();
  const point = (id: number) => {
    let p = nodes.get(id);
    if (!p) {
      p = grid.point(id);
      nodes.set(id, p);
    }
    return p;
  };
  const fixed = new Set([...fixedIds].map(point));
  const builtBridges = new Set<Place>();
  result.crossings = [];
  for (const run of runs) {
    let piece: RoadPoint[] = run.start ? [run.start] : [];
    const emit = () => {
      const points = simplify(grid, piece, fixed);
      if (points.length > 1)
        result.roads.push({ kind: run.kind, width: run.kind === 'main' ? 4.6 : 2.8, points });
    };
    for (let i = 0; i < run.ids.length; i++) {
      const id = run.ids[i], crossing = i > 0 ? run.flood.crossings.get(id) : undefined;
      if (crossing) {
        piece.push(crossing.a);
        emit();
        piece = [crossing.b];
        if (!builtBridges.has(crossing.place)) {
          result.crossings.push({ a: crossing.a, b: crossing.b });
          builtBridges.add(crossing.place);
          if (crossing.place.data.roadside)
            region.places.push(crossing.place);
        }
      }
      piece.push(point(id));
    }
    piece.push(run.end);
    emit();
  }
  result.destinations = stops.map(a => ({ ...a.point, label: a.name }));
  return result;
}
