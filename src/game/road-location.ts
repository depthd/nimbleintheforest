import { Vector3 } from 'three';
import type { Region } from '../gen/region';
import type { RoadPoint } from '../gen/roads';

type Pose = { spawn: Vector3; yaw: number; pitch: number };

function distance(a: RoadPoint, b: RoadPoint) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function along(points: RoadPoint[], index: number, direction: number, meters: number): RoadPoint {
  let a = points[index];
  for (let i = index + direction; i >= 0 && i < points.length; i += direction) {
    const b = points[i], length = distance(a, b);
    if (length >= meters) {
      const t = meters / length;
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    }
    meters -= length;
    a = b;
  }
  return a;
}

export function roadPose(region: Region): Pose | null {
  const { roads, destinations } = region.roadNetwork;
  function pose(feet: RoadPoint, aim: RoadPoint) {
    const y = region.outdoorHeightAt(feet.x, feet.z);
    return {
      spawn: new Vector3(feet.x, y + .12, feet.z),
      yaw: Math.atan2(feet.x - aim.x, feet.z - aim.z),
      pitch: Math.atan2(region.outdoorHeightAt(aim.x, aim.z) - y - .95, distance(feet, aim)),
    };
  }

  // Approach from the side where the two exits appear distinct in front of the player.
  let best: Pose | null = null, bestScore = -Infinity;
  for (const branch of roads) {
    if (branch.kind !== 'branch' || branch.points.length < 2) continue;
    const fork = branch.points[0], exit = along(branch.points, 0, 1, 11);
    const end = branch.points[branch.points.length - 1];
    const leadsToPlace = destinations.some(p => p.x === end.x && p.z === end.z);
    const nearbyPlace = leadsToPlace ? Math.max(0, 1 - distance(fork, end) / 140) : 0;
    for (const trunk of roads) {
      if (branch === trunk) continue;
      const i = trunk.points.findIndex(p => p.x === fork.x && p.z === fork.z);
      if (i <= 0 || i >= trunk.points.length - 1) continue;
      for (const direction of [-1, 1]) {
        const feet = along(trunk.points, i, direction, 13);
        const onward = along(trunk.points, i, -direction, 11);
        const d1 = distance(feet, onward), d2 = distance(feet, exit);
        if (distance(feet, fork) < 7 || d1 < 9 || d2 < 9) continue;
        const cosine = ((onward.x - feet.x) * (exit.x - feet.x) + (onward.z - feet.z) * (exit.z - feet.z)) / (d1 * d2);
        const angle = Math.acos(Math.max(-1, Math.min(1, cosine)));
        let score = nearbyPlace * 1.3 + (trunk.kind === 'main' ? .25 : 0) - Math.abs(angle - .8);
        const aim = { x: (onward.x + exit.x) / 2, z: (onward.z + exit.z) / 2 };
        const camera = pose(feet, aim);
        if (nearbyPlace) {
          // Keep the turn and its destination in the same view when the road bends near the building.
          const forkYaw = Math.atan2(feet.x - fork.x, feet.z - fork.z);
          const bearings = [0, ...[onward, exit, end].map(p => {
            const delta = Math.atan2(feet.x - p.x, feet.z - p.z) - forkYaw;
            return Math.atan2(Math.sin(delta), Math.cos(delta));
          })];
          const left = Math.min(...bearings), right = Math.max(...bearings);
          score -= Math.max(0, right - left - 1.25) * 1.6;
          camera.yaw = forkYaw + (left + right) / 2;
        }
        if (score <= bestScore) continue;
        best = camera;
        bestScore = score;
      }
    }
  }
  if (best) return best;
  const road = roads.find(r => r.points.length >= 2);
  if (!road) return null;
  const mid = Math.floor((road.points.length - 1) / 2);
  return pose(road.points[mid], along(road.points, mid, 1, 12));
}
