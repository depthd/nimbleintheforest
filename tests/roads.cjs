// Independent checks against the finished survival region, including its surface and props.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createHash } = require('node:crypto');
const Module = require('node:module');
const path = require('node:path');
const { buildSync } = require('esbuild');
const root = path.resolve(__dirname, '..');
const bundle = buildSync({
  entryPoints: [path.join(root, 'src/gen/region.ts')],
  platform: 'node', bundle: true, format: 'cjs', write: false,
});
const moduleForTest = new Module(__filename);
moduleForTest._compile(bundle.outputFiles[0].text, __filename);
const { Region } = moduleForTest.exports;

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const pointKey = p => p.x.toFixed(4) + ',' + p.z.toFixed(4);
const buildingKinds = new Set(['hut', 'leanto', 'station', 'logging', 'fishing']);

function inspectGraph(region) {
  const { roads, destinations, crossings = [] } = region.roadNetwork;
  const vertices = new Map();
  const connect = (a, b) => {
    const ka = pointKey(a), kb = pointKey(b);
    assert.notEqual(ka, kb, 'duplicate consecutive points at ' + ka);
    for (const [p, key, neighbor] of [[a, ka, kb], [b, kb, ka]]) {
      if (!vertices.has(key)) vertices.set(key, { point: p, neighbors: new Set() });
      vertices.get(key).neighbors.add(neighbor);
    }
  };
  assert.ok(roads.some(r => r.kind === 'main'), 'missing main route');
  for (const r of roads) {
    assert.ok(r.width > 0 && Number.isFinite(r.width));
    assert.ok(r.points.length >= 2);
    for (let i = 1; i < r.points.length; i++) connect(r.points[i - 1], r.points[i]);
  }
  for (const { a, b } of crossings) {
    const matches = region.places.some(p => {
      if (p.kind !== 'bridge') return false;
      const { nx, nz, half } = p.data;
      const end = sign => ({ x: p.x + sign * nx * half, z: p.z + sign * nz * half });
      return [1, -1].some(s => distance(a, end(s)) < .05 && distance(b, end(-s)) < .05);
    });
    assert.ok(matches, 'crossing without a physical bridge at ' + pointKey(a));
    assert.ok(vertices.has(pointKey(a)) && vertices.has(pointKey(b)), 'bridge disconnected from approach');
    connect(a, b);
  }
  const start = vertices.keys().next().value;
  const seen = new Set([start]);
  for (const key of seen) for (const neighbor of vertices.get(key).neighbors) seen.add(neighbor);
  assert.equal(seen.size, vertices.size, 'network has disconnected stretches');
  const signedStops = new Set(destinations.map(pointKey));
  const places = region.places.filter(p => buildingKinds.has(p.kind));
  places.push(region.sites.house);
  if (region.sites.tower) places.push(region.sites.tower);
  for (const stop of destinations) {
    assert.ok(stop.label.trim());
    assert.ok(seen.has(pointKey(stop)), 'unreachable signed stop ' + stop.label);
    const site = places.reduce((nearest, p) => distance(p, stop) < distance(nearest, stop) ? p : nearest);
    assert.ok(distance(stop, site) <= 15, 'signed stop has no nearby site: ' + stop.label);
    // These prefabs open along local +Z. A path which ends behind a cabin
    // technically reaches its map marker but leaves the player facing a wall.
    const front = { hut: 1.8, fishing: 1.5, station: 2.2, leanto: .6 }[site.kind];
    if (front !== undefined) {
      const sx = Math.sin(site.yaw), sz = Math.cos(site.yaw);
      const dot = (stop.x - site.x) * sx + (stop.z - site.z) * sz;
      assert.ok(dot >= front, 'road approaches the back of ' + stop.label);
      const door = { x: site.x + front * sx, z: site.z + front * sz };
      const steps = Math.max(1, Math.ceil(distance(stop, door)));
      for (let i = 0; i <= steps; i++) {
        const x = stop.x + (door.x - stop.x) * i / steps;
        const z = stop.z + (door.z - stop.z) * i / steps;
        assert.ok(Number.isNaN(region.waterAt(x,z)), 'water between road and entrance of ' + stop.label);
      }
    }
  }
  for (const [key, v] of vertices) {
    if (v.neighbors.size === 1) assert.ok(signedStops.has(key), 'unexplained dead end at ' + key);
  }
  const forks = [...vertices.values()].filter(v => v.neighbors.size >= 3);
  assert.ok(forks.length && signedStops.size >= 3, 'no real choice between destinations');
  const mainWidths = roads.filter(r => r.kind === 'main').map(r => r.width);
  const sideWidths = roads.filter(r => r.kind === 'branch').map(r => r.width);
  assert.ok(sideWidths.length && Math.min(...mainWidths) > Math.max(...sideWidths),
    'main road and branches lost their visible width hierarchy');
  return forks.length;
}

function inspectSegment(region, road, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, len = distance(a, b);
  const half = road.width / 2;
  const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
  // Project live obstacles onto the segment, so a tree between two samples still fails.
  for (const props of [region.rocks, region.trees]) {
    region.forEachProp(props, mid.x, mid.z, len / 2 + half + 10, i => {
      if (props.flags[i] & 3) return;
      const x = props.x[i] - a.x, z = props.z[i] - a.z;
      const t = Math.max(0, Math.min(1, (x * dx + z * dz) / (len * len)));
      const radius = props === region.rocks ? .72 * props.s[i] : .08;
      assert.ok(Math.hypot(x - t * dx, z - t * dz) >= half + radius,
        'obstructed carriageway at ' + pointKey({ x: props.x[i], z: props.z[i] }));
    });
  }
  // Sample a pedestrian's continuous approach, including the shoulders, on the final heightfield.
  const steps = Math.ceil(len / .8);
  for (const offset of [-half, -half / 2, 0, half / 2, half]) {
    let previous;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = a.x + dx * t - offset * dz / len;
      const z = a.z + dz * t + offset * dx / len;
      const where = () => road.kind + ' at ' + pointKey({ x, z });
      if (!region.inside(x, z)) assert.fail('off map ' + where());
      if (Number.isFinite(region.waterAt(x, z))) assert.fail('submerged ' + where());
      if (region.inMountainSite(x, z)) assert.fail('crosses mountain site ' + where());
      const height = region.outdoorHeightAt(x, z);
      if (!Number.isFinite(height)) assert.fail('invalid height ' + where());
      if (i && Math.abs(height - previous) > len / steps * .85)
        assert.fail('abrupt road slope ' + where());
      previous = height;
    }
  }
}

function digest(region) {
  return createHash('sha256').update(JSON.stringify([region.roadNetwork,
    region.places.filter(p => p.data.roadside)])).digest('hex');
}

const previousLayouts = new Set();
let firstDigest;
for (const [seed, size] of [[42, 1536], [7, 1536], [42, 3072], [7, 3072], [8191, 2048], [23011, 1536]]) {
  test('survival roads, seed ' + seed + ', ' + size + ' m', async t => {
    const region = new Region(seed, size);
    await region.generate();
    const signature = digest(region);
    if (seed === 42 && size === 1536) firstDigest = signature;
    assert.ok(!previousLayouts.has(signature), 'different worlds produced the same network');
    previousLayouts.add(signature);
    const forks = inspectGraph(region);
    let metres = 0;
    for (const road of region.roadNetwork.roads) {
      for (let i = 1; i < road.points.length; i++) {
        const a = road.points[i - 1], b = road.points[i];
        inspectSegment(region, road, a, b);
        metres += distance(a, b);
      }
    }
    t.diagnostic(Math.round(metres) + ' m, ' + forks + ' forks, ' + region.roadNetwork.destinations.length + ' stops');
  });
}

test('regenerating a world reproduces its roads, bridges and new shelters', async () => {
  const region = new Region(42, 1536);
  await region.generate();
  assert.equal(digest(region), firstDigest);
});
