import { BufferAttribute, BufferGeometry, Group, type Material, Mesh } from 'three';
import { Rng } from '../../src/core/rng';
import type { PassageShape } from './passage-shape';
import { jointedCrag, type CliffProfile } from './jointed-crag';

export function passageStrata(shape: PassageShape, seed: number, stone: Material, snow: Material) {
  const rng = new Rng(seed ^ 0x872ea);
  const result = new Group();

  // A single translation keeps each fracture planar and leaves a continuous
  // walking envelope, even when the passage curves sharply on another seed.
  function crag(x: number, side: number, width: number, depth: number, height: number, reach: number,kind:CliffProfile) {
    const route = shape.route(x);
    const edge = side < 0 ? route.left : route.right;
    const z = route.z + (edge - route.z) * reach + side * depth * .34;
    const angle = rng.float(-.27, .32) + (side < 0 ? Math.PI : 0);
    const base = shape.floorAt(x,z) - 6;
    const blocks = jointedCrag(x,z,base,width,depth,height,angle,kind,rng);
    let offset = 0;
    for (const { rock } of blocks) for (const p of rock.points) {
      const row = shape.route(p.x);
      const half = Math.abs((side < 0 ? row.left : row.right) - row.z);
      offset = Math.max(offset, Math.max(6,half*.29) - side*(p.z-row.z));
    }
    for (const block of blocks) {
      for (const [shell, material] of [[block.rock, stone], [block.snow, snow]] as const) {
        const g = new BufferGeometry();
        const positions = shell.points.flatMap(p => [p.x,p.y,p.z+side*offset]);
        g.setAttribute('position',new BufferAttribute(Float32Array.from(positions),3));
        g.setIndex(shell.indices);
        g.computeVertexNormals();
        const rock = shell === block.rock;
        if (rock) {
          const finish = block.clearance.flatMap(v => [.10,.18,v]);
          g.setAttribute('rockFinish',new BufferAttribute(Float32Array.from(finish),3));
          g.setAttribute('color',new BufferAttribute(new Float32Array(positions.length).fill(.78),3));
        }
        const m = new Mesh(g, material);
        m.name = rock ? 'passage-beds' : 'passage-drift';
        m.castShadow = m.receiveShadow = true;
        result.add(m);
      }
    }
  }
  const { throat, pocket } = shape.stations;
  // A tall fault block behind a shorter nose. The far bank starts after
  // the bend so the shelf beyond is visible from within the narrows.
  crag(throat-16,-1,51,55,rng.float(93,117),.82,'tower');
  crag(throat-41,-1,36,41,rng.float(29,38),.58,'wedge');
  crag(throat+14,-1,35,46,rng.float(52,70),.75,'buttress');
  crag(throat+27,1,38,38,rng.float(23,32),1.01,'wedge');
  crag(pocket+11,1,26,30,rng.float(27,39),.92,'buttress');
  return result;
}
