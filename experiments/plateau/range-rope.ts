import { BufferAttribute, BufferGeometry, Group, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { createMountainRope, ropeDecoration, type MountainRope } from '../../src/world/mountains/rope';
import type { MeshData } from '../../src/world/mountains/geometry';
import { ascentSample } from './ascent';
import { metres } from './range-bridge';
import { worldPlan, type Tier } from './mountain-tiers';
import type { walkingSurface } from './range-walk';

type Ground = ReturnType<typeof walkingSurface>;
type Tree = {x:number; y:number; z:number; height:number; radius:number};
function solid(data:MeshData, color:number) {
  const geo=new BufferGeometry();
  geo.setAttribute('position',new BufferAttribute(data.positions,3));
  geo.setIndex(new BufferAttribute(data.indices,1));
  geo.computeVertexNormals();
  const mesh=new Mesh(geo,new MeshStandardMaterial({color,roughness:.89,flatShading:true}));
  mesh.castShadow=mesh.receiveShadow=true;
  return mesh;
}
function rig(lower:Vector3, upper:Vector3, approach:Vector3, exit:Vector3) {
  const group=new Group(), delta=upper.clone().sub(lower);
  const reach=Math.hypot(delta.x,delta.z);
  const rope:MountainRope=createMountainRope({x:0,y:0,z:0},{x:0,y:delta.y*metres,z:-reach*metres});
  const decor=ropeDecoration(rope);
  group.name='climbing-rope';
  group.add(solid(decor.line,0xab7247),solid(decor.anchor,0x443c35));
  group.scale.setScalar(1/metres);
  group.position.copy(lower);group.rotation.y=Math.atan2(-delta.x,-delta.z);
  group.updateMatrixWorld(true);
  const toWorld=(p:{x:number;y:number;z:number})=>group.localToWorld(new Vector3(p.x,p.y,p.z));
  const route=rope.path.map(toWorld);
  return {lower, upper, approach, exit, route, group, rope, toWorld};
}
export function hangRangeRope(tiers:Tier[], surface:Ground, trees:Tree[]) {
  // A cut bank already has a walking approach at its foot and snow at its rim.
  // Search the drawn faces: jointed buttresses and wind lips can overhang the line.
  const preferred=tiers.find(t=>t.parent===tiers[0].name);
  for(const tier of (preferred?[preferred,tiers[0]]:[tiers[0]])) {
    for(const x of [-145,-168,-120,-191,-96,-210,-75,-54])for(const side of [1,-1]){
      const s=ascentSample(x), lip=worldPlan(tier,x,s.z+side*s.w);
      const center=worldPlan(tier,x,s.z);
      const outward=new Vector3(lip.x-center.x,0,lip.z-center.z).normalize();
      const direction=(d:number)=>new Vector3(lip.x,0,lip.z).addScaledVector(outward,d);
      const atFloor=tier.y+tier.rise*(tier.passage?.route(x).y??s.y);
      const atTop=tier.y+tier.rise*115;
      const supported=(p:Vector3,limit:number,min:number)=>{
        const y=surface.below(p.x,p.z,limit,min);
        if(y===undefined)return false;
        p.y=y;return surface.move(p,0,0);
      };
      for(let edge=3;edge<17;edge+=2) {
        const upper=direction(edge), exit=direction(edge+8);
        if(!supported(upper,atTop,atTop-tier.rise*29) || !supported(exit,upper.y+5,upper.y-5))continue;
        for(let inset=3;inset<=26;inset+=2){
          const lower=direction(-inset), approach=direction(-inset-9);
          if(!supported(lower,atFloor+9,atFloor-9)||!supported(approach,lower.y+5,lower.y-5))continue;
          if(upper.y-lower.y<18)continue;
          const clearance=(d:number)=>{
            const p=direction(d);
            for(const across of [-1.6,0,1.6]){
              const px=p.x+outward.z*across,pz=p.z-outward.x*across;
              if(!surface.clear(px,pz,upper.y+2.9,upper.y+surface.eye+4))return false;
              if(d<=-inset+1 && !surface.clear(px,pz,lower.y+2.8,upper.y+surface.eye+4))return false;
            }
            return true;
          };
          let clear=true;
          for(let d=-inset;d<=edge && clear;d+=1)clear=clearance(d);
          if(!clear)continue;
          const walk=(from:Vector3,to:Vector3)=>{
            const p=from.clone(),length=p.distanceTo(to),n=Math.ceil(length/.75);
            for(let i=0;i<n;i++)if(!surface.move(p,(to.x-from.x)/n,(to.z-from.z)/n))return false;
            return Math.abs(p.y-to.y)<1;
          };
          if(!walk(approach,lower)||!walk(upper,exit))continue;
          if(trees.some(t=>t.y+t.height>lower.y && t.y<upper.y+surface.eye &&
            [lower,upper,exit].some(p=>Math.hypot(t.x-p.x,t.z-p.z)<t.radius+2)))continue;
          return rig(lower,upper,approach,exit);
        }
      }
    }
  }
  return undefined;
}
export type RangeRope = NonNullable<ReturnType<typeof hangRangeRope>>;
