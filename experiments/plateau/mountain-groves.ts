import { Box3, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Object3D, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Rng } from '../../src/core/rng';
import { plateauRadius } from './plateau-profile';
import { distanceToAscent } from './mountain-snow';
import { winterSpruces } from './winter-spruce';

export interface GroveSite {
  seed: number;
  density: number;
  heightFactor: number;
  outcrops: { x: number; z: number; radius: number }[];
  rootAt: (x: number, z: number, outside: boolean) => { x: number; y: number; z: number } | undefined;
}

export async function buildMountainGroves(sites: GroveSite[], ledgeTrees: {root:Vector3;height:number}[] = [], woodland=false) {
  const tree = woodland ? undefined : (
    await new GLTFLoader().loadAsync(new URL('../../models/conifer_c1.glb', document.baseURI).href)
  ).scene;
  tree?.updateMatrixWorld(true);
  const bounds = tree ? new Box3().setFromObject(tree) : new Box3(new Vector3(0,0,0),new Vector3(0,10,0)),
    modelHeight = bounds.max.y - bounds.min.y;
  const poses: Matrix4[] = [],
    transform = new Object3D();
  const snags:Matrix4[]=[];
  const up = new Vector3(0,1,0);
  function bareSpruce(x:number,y:number,z:number,height:number,rng:Rng) {
    const lean = rng.float(-.11,.12);
    function limb(start:Vector3,end:Vector3,radius:number) {
      const axis=end.clone().sub(start);
      transform.position.copy(start).lerp(end,.5);
      transform.quaternion.setFromUnitVectors(up,axis.clone().normalize());
      transform.scale.set(radius,axis.length(),radius);
      transform.updateMatrix();snags.push(transform.matrix.clone());
    }
    const at=(t:number)=>new Vector3(x+height*t*lean,y+height*t,z);
    limb(at(-.02),at(1),height*.029);
    const count=rng.int(5,9), twist=rng.float(0,6.28);
    for(let i=0;i<count;i++){
      const f=.23+.70*i/count, length=height*(1.12-f)*rng.float(.10,.24), angle=i*2.39+twist;
      const p=at(f);
      limb(p,p.clone().add(new Vector3(length*Math.cos(angle),length*rng.float(.12,.62),length*Math.sin(angle))),height*.011*(1-f*.6));
    }
  }
  // The crest shelters small groves. The middle of the plateau and the pass are open.
  const groves = [
    [-169, 58, 7],
    [-99, 125, 9],
    [29, 114, 7],
    [156, 61, 10],
    [207, -4, 6],
    [111, -93, 9],
    [13, -127, 8],
    [-115, -103, 5],
    [-204, 7, 4],
    [75, 20, 3],
    [-261, -170, 4],
    [-281, 91, 5],
    [145, -220, 6],
    [256, 126, 4],
    [-346, 43, 4],
    [-374, -144, 3],
    [-296, -108, 3],
    [-231, 25, 2],
  ];
  const trunks: { x:number; y:number; z:number; height:number; radius:number }[] = [];
  const counts: number[] = [];
  for (const site of sites) {
    const rng = new Rng(site.seed),
      start = poses.length;
    const roots: { x: number; z: number }[] = [];
    for (const [gx, gz, originalCount] of groves) {
      const count = Math.max(1, Math.round(originalCount * site.density));
      for (let i = 0, planted = 0; i < count * 2 && planted < count; i++) {
        const x = gx + rng.float(-27, 27),
          z = gz + rng.float(-23, 23),
          r = plateauRadius(x, z);
        if ((r > 0.91 && r < 1.32) || distanceToAscent({ x, z }) < 7) continue;
        if (roots.some((p) => Math.hypot(x - p.x, z - p.z) < 7)) continue;
        if (site.outcrops.some((p) => Math.hypot(x - p.x, z - p.z) < p.radius + 1)) continue;
        const root = site.rootAt(x, z, r > 1);
        if (!root) continue;
        const height = site.heightFactor * rng.float(8, 24) * (r > 1 ? 1.18 : 1),
          scale = height / modelHeight;
        transform.position.set(root.x, root.y - 0.23 - bounds.min.y * scale, root.z);
        transform.rotation.set(rng.float(-0.035, 0.035), rng.float(0, Math.PI * 2), rng.float(-0.04, 0.04));
        const breadth=scale*rng.float(.64,1.04);
        transform.scale.set(breadth,scale,breadth*rng.float(.91,1.08));
        transform.updateMatrix();
        if(rng.chance(.12))bareSpruce(root.x,root.y,root.z,height*rng.float(.78,1.23),rng);
        else poses.push(transform.matrix.clone());
        trunks.push({...root, height, radius:height*.04});
        roots.push({ x, z });
        planted++;
      }
    }
    counts.push(poses.length - start);
  }
  for (const { root, height } of ledgeTrees) {
    const scale=height/modelHeight;
    transform.position.copy(root);
    transform.position.y -= .23 + bounds.min.y*scale;
    transform.rotation.set(0,root.x*.31,0);
    transform.scale.setScalar(scale);
    transform.updateMatrix();
    poses.push(transform.matrix.clone());
    trunks.push({x:root.x,y:root.y,z:root.z,height,radius:height*.04});
  }
  const group = new Group(),
    matrix = new Matrix4();
  if(woodland)for(let variant=0;variant<4;variant++){
    const instances=poses.filter((_,i)=>i%4===variant);
    if(instances.length)group.add(winterSpruces(instances,variant,sites[0]?.seed??1));
  }
  tree?.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    let material = node.material;
    if (node.name.includes('Crown') && material instanceof MeshStandardMaterial) {
      const needles = material.clone();
      needles.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying float vBranchSlope;')
          .replace(
            '#include <beginnormal_vertex>',
            '#include <beginnormal_vertex>\nvBranchSlope = normal.y;',
          );
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying float vBranchSlope;')
          .replace(
            '#include <map_fragment>',
            '#include <map_fragment>\ndiffuseColor.rgb=mix(diffuseColor.rgb*vec3(.67,.89,.86),vec3(.60,.76,.81),smoothstep(.43,.88,vBranchSlope)*.66);',
          );
      };
      material = needles;
    }
    const instances = new InstancedMesh(node.geometry, material, poses.length);
    poses.forEach((pose, i) => instances.setMatrixAt(i, matrix.multiplyMatrices(pose, node.matrixWorld)));
    instances.castShadow = instances.receiveShadow = true;
    instances.computeBoundingSphere();
    group.add(instances);
  });
  if(snags.length) {
    const deadwood=new InstancedMesh(new CylinderGeometry(.34,1,1,5),new MeshStandardMaterial({color:'#514946',roughness:1}),snags.length);
    snags.forEach((pose,i)=>deadwood.setMatrixAt(i,pose));
    deadwood.castShadow=deadwood.receiveShadow=true;deadwood.computeBoundingSphere();group.add(deadwood);
  }
  group.userData.trunks = trunks;
  group.userData.count = poses.length;
  group.userData.tierCounts = counts;
  return group;
}
