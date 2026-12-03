import type { Place, Region } from './region';
import type { RoadPoint } from './road-grid';
// The stock bridge consists of two flights of stairs with a level middle.
// Test the actual deck against terrain across its whole width before reserving it.
export function bridgeAcross(r: Region, a: RoadPoint, b: RoadPoint): Place | undefined {
  const deckLength = Math.hypot(a.x - b.x, a.z - b.z), half = deckLength / 2;
  const nx = (a.x - b.x) / deckLength, nz = (a.z - b.z) / deckLength;
  const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
  if (!r.inside(x, z, half + 6) || r.inMountainSite(x, z, half + 4) ||
    r.places.some(p => Math.hypot(p.x - x, p.z - z) < half + 11) ||
    r.caves.some(p => Math.hypot(p.x - x, p.z - z) < half + 18) ||
    r.pillars.some(p => Math.hypot(p.x - x, p.z - z) < half + p.r + 2))
    return;
  const level = r.waterAt(x, z);
  if (!Number.isFinite(level) || Number.isFinite(r.waterAt(a.x, a.z)) || Number.isFinite(r.waterAt(b.x, b.z)))
    return;
  const ay = r.heightAt(a.x, a.z), by = r.heightAt(b.x, b.z);
  if (Math.min(ay, by) < level + .45 || Math.abs(ay - by) > 1.8 || r.slopeAt(a.x, a.z) > .4 || r.slopeAt(b.x, b.z) > .4)
    return;
  const top = Math.max(ay + .25, by + .25, level + 1.6);
  let wet = 0;
  for (let j = 0; j <= Math.ceil(deckLength); j++) {
    const u = j / Math.ceil(deckLength) * deckLength - half;
    const bankHeight = u < 0 ? by : ay;
    const t = Math.max(0, (Math.abs(u) - 1.2) / (half - 1.2));
    const deck = top + (bankHeight + .25 - top) * t;
    for (const edge of [-.65, .65]) {
      const wx = x + nx * u - nz * edge, wz = z + nz * u + nx * edge;
      if (r.heightAt(wx, wz) > deck + .07 || r.skin?.covers(wx, wz))
        return;
    }
    const w = r.waterAt(x + nx * u, z + nz * u);
    if (Number.isFinite(w)) {
      if (Math.abs(w - level) > .6 || w > deck - .25)
        return;
      wet++;
    }
  }
  if (wet < deckLength * .2)
    return;
  return {
    kind: 'bridge', x, z, y: r.heightAt(x, z), yaw: Math.atan2(nx, nz),
    remote: Math.min(1, Math.hypot(x, z) / (r.size * .5)), data: { half, level, nx, nz, clear: 0, roadside: true }
  };
}
export function bridgeCandidates(r: Region): Place[] {
  const existing = r.places.filter(p => p.kind === 'bridge');
  const candidates = [...existing];
  for (const river of r.rivers) {
    for (let i = 2; i < river.x.length - 2; i += 2) {
      const x = river.x[i], z = river.z[i];
      if (river.width[i] < 3 || river.width[i] > 17 || !r.inside(x, z, 45) ||
        r.inMountainSite(x, z, 24) || !Number.isFinite(r.waterAt(x, z)) ||
        r.places.some(p => Math.hypot(p.x - x, p.z - z) < 30) ||
        candidates.some(p => Math.hypot(p.x - x, p.z - z) < 125))
        continue;
      const tx = river.x[i + 2] - river.x[i - 2], tz = river.z[i + 2] - river.z[i - 2];
      const tangent = Math.hypot(tx, tz);
      if (tangent < .01)
        continue;
      const nx = -tz / tangent, nz = tx / tangent;
      for (let half = Math.ceil(river.width[i] / 2) + 3; half <= 15; half += 2) {
        const ax = x + nx * half, az = z + nz * half, bx = x - nx * half, bz = z - nz * half;
        const bridge = bridgeAcross(r, { x: ax, z: az }, { x: bx, z: bz });
        if (!bridge)
          continue;
        candidates.push(bridge);
        break;
      }
    }
  }
  return candidates;
}
