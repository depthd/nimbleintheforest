import type { Place, Region } from './region';
import { MinHeap } from './heap';
import { bridgeCandidates } from './road-bridges';
export interface RoadPoint {
  x: number;
  z: number;
}
export const ROAD_GRID_STEP = 8;
const HALF_WIDTH = 2.6;
const DIRECTIONS = [[1, 0], [0, 1], [1, 1], [-1, 1]] as const;
export const roadDistance = (a: RoadPoint, b: RoadPoint) => Math.hypot(b.x - a.x, b.z - a.z);
interface BridgeSpan {
  a: RoadPoint;
  b: RoadPoint;
  place: Place;
}
interface BridgeStep {
  to: number;
  cost: number;
  span: BridgeSpan;
}
// One global, dry walking graph. Edge costs are cached so the trunk and its
// feeders search precisely the same terrain, even when approached in reverse.
export class RoadGrid {
  readonly n: number;
  readonly count: number;
  private readonly bridgeSteps = new Map<number, BridgeStep[]>();
  private readonly flags: Uint8Array;
  private readonly edgeCosts: Float32Array;
  private readonly blockedFootprints: {
    x: number;
    z: number;
    radius: number;
  }[] = [];
  constructor(readonly region: Region) {
    this.n = Math.floor(region.size / ROAD_GRID_STEP) + 1;
    this.count = this.n * this.n;
    this.edgeCosts = new Float32Array(this.count * 4);
    this.flags = new Uint8Array((region.n + 1) ** 2);
    const reserve = (p: RoadPoint, radius: number) => this.blockedFootprints.push({ ...p, radius });
    reserve({ x: 0, z: -1 }, 7);
    if (region.sites.tower)
      reserve(region.sites.tower, 4.4);
    for (const p of region.places) {
      const radius = {
        hut: 3.5, fishing: 3.8, station: 5.4, logging: 4.5, car: 3.2,
        grotto: 6, cross: 1.7, leanto: 3.1, bridge: 2, cave: 11
      }[p.kind];
      reserve(p, radius);
    }
    for (const p of region.pillars)
      reserve(p, p.r + 3);
    for (const p of region.caves)
      reserve(p, 15);
    for (const p of this.blockedFootprints) {
      const f = region.cell, stride = region.n + 1;
      const ir = Math.ceil(p.radius / f) + 1;
      const cx = Math.round((p.x + region.ox) / f), cz = Math.round((p.z + region.oz) / f);
      for (let j = Math.max(0, cz - ir); j <= Math.min(region.n, cz + ir); j++) {
        for (let i = Math.max(0, cx - ir); i <= Math.min(region.n, cx + ir); i++) {
          if (Math.hypot(i * f - region.ox - p.x, j * f - region.oz - p.z) < p.radius)
            this.flags[j * stride + i] = 2;
        }
      }
    }
    for (const bridge of bridgeCandidates(region))
      this.addBridge(bridge);
  }
  addBridge(bridge: Place) {
    const { nx, nz, half, level } = bridge.data;
    const a = { x: bridge.x + nx * half, z: bridge.z + nz * half };
    const b = { x: bridge.x - nx * half, z: bridge.z - nz * half };
    if (!Number.isFinite(level) || this.region.inMountainSite(bridge.x, bridge.z, half + 3) ||
      Number.isFinite(this.region.waterAt(a.x, a.z)) || Number.isFinite(this.region.waterAt(b.x, b.z)))
      return;
    const bankA = this.accessPoints(a), bankB = this.accessPoints(b);
    const connect = (id: number, to: number, cost: number, span: BridgeSpan) => {
      const steps = this.bridgeSteps.get(id) ?? [];
      steps.push({ to, cost, span });
      this.bridgeSteps.set(id, steps);
    };
    const ab = { a, b, place: bridge }, ba = { a: b, b: a, place: bridge };
    // A bridge requires two dry, full-width landing approaches. Account for its
    // narrow deck in the cost; new construction only pays off across a real barrier.
    const deckCost = roadDistance(a, b) + (bridge.data.roadside ? 120 : 12);
    for (const left of bankA)
      for (const right of bankB) {
        if (left.id === right.id)
          continue;
        const cost = left.cost + right.cost + deckCost;
        connect(left.id, right.id, cost, ab);
        connect(right.id, left.id, cost, ba);
      }
  }
  point(id: number): RoadPoint {
    return { x: this.region.minX + (id % this.n) * ROAD_GRID_STEP, z: this.region.minZ + Math.floor(id / this.n) * ROAD_GRID_STEP };
  }
  private dry(x: number, z: number) {
    const r = this.region, f = r.cell, stride = r.n + 1;
    const i = Math.round((x + r.ox) / f), j = Math.round((z + r.oz) / f);
    if (i < 3 || j < 3 || i > r.n - 3 || j > r.n - 3)
      return false;
    const id = j * stride + i;
    if (!this.flags[id]) {
      const h = r.h, wx = i * f - r.ox, wz = j * f - r.oz;
      const dx = (h[id + 1] - h[id - 1]) / (2 * f), dz = (h[id + stride] - h[id - stride]) / (2 * f);
      const blocked = Number.isFinite(r.water[id]) || dx * dx + dz * dz > .52 * .52 ||
        r.inMountainSite(wx, wz, 4) || r.skin?.covers(wx, wz) || r.cliffs.some(c => c.occupied(wx, wz, 2));
      this.flags[id] = blocked ? 2 : 1;
    }
    return this.flags[id] === 1;
  }
  cost(a: RoadPoint, b: RoadPoint) {
    const d = roadDistance(a, b);
    if (!d)
      return this.dry(a.x, a.z) ? 0 : Infinity;
    const n = Math.ceil(d / 2), step = d / n;
    const dx = (b.x - a.x) / n, dz = (b.z - a.z) / n;
    const sx = dz / step * HALF_WIDTH, sz = -dx / step * HALF_WIDTH;
    let rise = 0, previous = this.region.heightAt(a.x, a.z);
    for (let k = 0; k <= n; k++) {
      const x = a.x + k * dx, z = a.z + k * dz;
      if (!this.dry(x, z) || !this.dry(x + sx, z + sz) || !this.dry(x - sx, z - sz))
        return Infinity;
      const h = this.region.heightAt(x, z), dh = Math.abs(h - previous);
      if (dh > .45 * step)
        return Infinity;
      rise += dh;
      previous = h;
    }
    return d + 8 * rise;
  }
  // The access point can fall between grid nodes; validate the last few metres too.
  accessPoints(p: RoadPoint) {
    const cx = Math.round((p.x - this.region.minX) / ROAD_GRID_STEP), cz = Math.round((p.z - this.region.minZ) / ROAD_GRID_STEP);
    const candidates: {
      id: number;
      cost: number;
    }[] = [];
    for (let j = cz - 2; j <= cz + 2; j++)
      for (let i = cx - 2; i <= cx + 2; i++) {
        if (i <= 0 || j <= 0 || i >= this.n - 1 || j >= this.n - 1)
          continue;
        const id = j * this.n + i, q = this.point(id);
        if (roadDistance(p, q) > 18)
          continue;
        const c = this.cost(p, q);
        if (Number.isFinite(c))
          candidates.push({ id, cost: c });
      }
    return candidates;
  }
  flood(starts: {
    id: number;
    cost: number;
  }[]) {
    const dist = new Float64Array(this.count).fill(Infinity), prev = new Int32Array(this.count).fill(-1);
    const heap = new MinHeap();
    const crossings = new Map<number, BridgeSpan>();
    for (const s of starts)
      if (s.cost < dist[s.id]) {
        dist[s.id] = s.cost;
        heap.push(s.cost, s.id);
      }
    while (heap.size) {
      const v = heap.peekKey(), id = heap.pop();
      if (v > dist[id])
        continue;
      const i = id % this.n, j = Math.floor(id / this.n), p = this.point(id);
      for (let k = 0; k < 4; k++)
        for (const sign of [1, -1]) {
          const [di, dj] = DIRECTIONS[k], ci = i + di * sign, cj = j + dj * sign;
          if (ci <= 0 || cj <= 0 || ci >= this.n - 1 || cj >= this.n - 1)
            continue;
          const next = cj * this.n + ci, cache = 4 * (sign === 1 ? id : next) + k;
          let c = this.edgeCosts[cache];
          if (!c) {
            c = this.cost(p, this.point(next));
            this.edgeCosts[cache] = c;
          }
          if (v + c >= dist[next])
            continue;
          crossings.delete(next);
          prev[next] = id;
          dist[next] = v + c;
          heap.push(v + c, next);
        }
      for (const crossing of this.bridgeSteps.get(id) ?? []) {
        const nextCost = v + crossing.cost;
        if (nextCost >= dist[crossing.to])
          continue;
        crossings.set(crossing.to, crossing.span);
        prev[crossing.to] = id;
        dist[crossing.to] = nextCost;
        heap.push(nextCost, crossing.to);
      }
    }
    return { dist, prev, crossings };
  }
}
export function approach(grid: RoadGrid, dist: Float64Array, p: RoadPoint) {
  let cost = Infinity, id = -1;
  for (const a of grid.accessPoints(p))
    if (a.cost + dist[a.id] < cost) {
      cost = a.cost + dist[a.id];
      id = a.id;
    }
  return { cost, id };
}
export function trace(prev: Int32Array, id: number) {
  const result: number[] = [];
  while (id >= 0) {
    result.push(id);
    id = prev[id];
  }
  return result.reverse();
}
