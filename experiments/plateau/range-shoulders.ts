import { Color, type Vector3 } from 'three';
import { Rng } from '../../src/core/rng';
import { ascentSample } from './ascent';
import type { buildMountainMasses } from './mountain-shape';
import { localPlan, worldPlan, type Tier } from './mountain-tiers';
import { contourTangent, plateauRadius } from './plateau-profile';
import { jointedCrag, type CliffProfile } from './jointed-crag';

type Dressing = ReturnType<typeof buildMountainMasses>;
type Point = { x: number; z: number };
type Rim = (angle: number) => Point & { y: number };
type Shell = { points: Vector3[]; indices: number[] };
type Piece = { rock: Shell; snow: Shell; clearance: number[]; tint: Color };
const circle = Math.PI * 2;

// Keep the same faces and materials in the rock, snow and walking meshes.
// A single append per tier avoids reallocating its existing large vertex buffer
// for every fractured piece in a bedding plane.
function appendBeds(target: Dressing['snow'], pieces: Piece[], surface: 'rock' | 'snow') {
  const vertices = pieces.reduce((n, p) => n + p[surface].points.length, 0);
  const faces = pieces.reduce((n, p) => n + p[surface].indices.length, 0);
  const positions = new Float32Array(target.positions.length + 3 * vertices);
  const indices = new Uint32Array(target.indices.length + faces);
  positions.set(target.positions);
  indices.set(target.indices);
  let vertex = target.positions.length / 3, index = target.indices.length;
  for (const piece of pieces) {
    const offset = vertex;
    for (const p of piece[surface].points) {
      p.toArray(positions, vertex++ * 3);
      if (surface === 'rock') target.colors.push(piece.tint.r, piece.tint.g, piece.tint.b);
      else target.colors.push(1, 1, 1);
    }
    for (const i of piece[surface].indices) indices[index++] = offset + i;
  }
  target.positions = positions;
  target.indices = indices;
}

function bridgeBank(tier: Tier, tiers: Tier[], rim: Rim) {
  if (tier.name !== 'lower' && tier.name !== 'spur') return;
  const other = tiers.find(t => t.name === (tier.name === 'lower' ? 'spur' : 'lower'));
  if (!other) return;
  const side = Math.sign(other.z - tier.z);
  let lip = { x: 0, z: -side * Infinity };
  for (let i = 0; i < 180; i++) {
    const p = rim(circle * i / 180), w = worldPlan(tier, p.x, p.z);
    if (side * w.z > side * lip.z) lip = w;
  }
  return { ...lip, side };
}

// Each partial spur is a stack of beds. At the toe the longest slab lies
// furthest out; higher beds step back through the existing face and their
// back edges emerge from the plateau. Snow settles on the upper facets.
export function addRangeShoulders(dressing: Dressing, tier: Tier, tiers: Tier[], rim: Rim) {
  const rng = new Rng(tier.seed ^ 0x31f8a4), pieces: Piece[] = [];
  const parent = tiers.find(t => t.name === tier.parent);
  const child = tiers.find(t => t.parent === tier.name);
  const bank = bridgeBank(tier, tiers, rim);
  const occupied: number[] = [];
  function clear(x: number, z: number) {
    const w = worldPlan(tier, x, z);
    if (bank && Math.abs(w.x - bank.x) < 146 && (bank.z - w.z) * bank.side < 110) return false;
    const s = ascentSample(x);
    if (x < 55 && Math.abs(z - s.z) < s.w + 23) return false;
    if (tier.name === 'lower' && x > 218 && Math.abs(z) < 52) return false;
    if (child) {
      const p = localPlan(child, w.x, w.z), path = ascentSample(p.x);
      if (plateauRadius(p.x, p.z) < 1.24 || (p.x > -368 && p.x < 34 && Math.abs(p.z - path.z) < path.w + 16)) return false;
    }
    if (parent) {
      const p = localPlan(parent, w.x, w.z), path = ascentSample(p.x);
      if (plateauRadius(p.x, p.z) > .98 || (p.x < 38 && Math.abs(p.z - path.z) < path.w + 14)) return false;
    }
    return true;
  }
  const stations = rng.shuffle(Array.from({ length: 64 }, (_, i) => circle * (i + rng.float(-.27, .27)) / 64));
  const count = parent ? 2 : 3;
  for (const a of stations) {
    if (occupied.length >= count) break;
    if (occupied.some(angle => Math.cos(a - angle) > .58)) continue;
    const p = rim(a), tangent = contourTangent(a);
    const length = Math.hypot(tangent.x, tangent.z), tx = tangent.x / length, tz = tangent.z / length;
    const at = (strike: number, outward: number) => ({
      x: p.x + tx * strike + tz * outward, z: p.z + tz * strike - tx * outward,
    });
    const span = rng.float(82, 124), depth = rng.float(42, 58);
    const footprint = [-.52, -.26, 0, .26, .52].flatMap(u => [-.72, 0, 1.16].map(v => at(span * u, depth * v)));
    if (footprint.some(q => !clear(q.x, q.z))) continue;
    const strike = Math.atan2(tz, tx) + rng.float(-.12, .12);
    const hand=rng.chance(.5)?1:-1;
    const beds:[CliffProfile,number,number,number,number,number][]=[
      ['tower',-.18,-.02,.58,1.04,rng.float(1.06,1.37)],
      ['buttress',.27,.20,.53,.85,rng.float(.65,.94)],
      ['wedge',-.36,.55,.44,.69,rng.float(.32,.54)]
    ];
    for (const [kind,u,v,w,d,h] of beds) {
      const offset=at(u*hand*span,v*depth);
      const tint=new Color('#6d6970');
      for (const part of jointedCrag(offset.x,offset.z,-4,w*span,d*depth,p.y*h+5,
        strike+rng.float(-.28,.28),kind,rng))pieces.push({...part,tint});
    }
    // The grove picker must not grow trunks through the crown.
    for (const u of [-.30, 0, .30]) dressing.stoneFootprints.push({ ...at(u * span, 0), radius: depth * .49 });
    occupied.push(a);
  }
  if (!pieces.length) return 0;
  const finish = new Float32Array(dressing.rocks.finish.length + pieces.reduce((n, p) => n + 3 * p.rock.points.length, 0));
  finish.set(dressing.rocks.finish);
  let offset = dressing.rocks.finish.length;
  for (const p of pieces) for (const joint of p.clearance) {
    finish[offset++] = .08; finish[offset++] = .18; finish[offset++] = joint;
  }
  dressing.rocks.finish = finish;
  appendBeds(dressing.rocks, pieces, 'rock');
  appendBeds(dressing.snow, pieces, 'snow');
  dressing.stats.buttresses += pieces.length;
  return occupied.length;
}
