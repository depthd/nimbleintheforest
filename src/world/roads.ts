import * as THREE from 'three';
import { MinHeap } from '../gen/heap';
import type { Region } from '../gen/region';
import { Rng } from '../core/rng';
import { G, GROUPS_STATIC } from '../game/ctx';
import { groundUniforms } from './terrain';

interface Point { x: number; z: number }
type Network = Region['roadNetwork'];
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

// Store distance across the road section in one channel. The same filtered mask is
// sampled by all terrain LODs and by the snow meshes that replace the ground underfoot.
function paintRoads(roads: Network['roads']) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const road of roads) for (const p of road.points) {
    const pad = road.width * .5 + 3;
    x0 = Math.min(x0, p.x - pad); x1 = Math.max(x1, p.x + pad);
    z0 = Math.min(z0, p.z - pad); z1 = Math.max(z1, p.z + pad);
  }
  groundUniforms.uRoad.value?.dispose();
  groundUniforms.uRoad.value = null;
  groundUniforms.uRoadBounds.value.set(0, 0, 0, 0);
  if (!Number.isFinite(x0)) return;
  const step = Math.max(.40, (x1-x0)/2048, (z1-z0)/2048);
  const width = Math.max(1,Math.ceil((x1-x0)/step)), height = Math.max(1,Math.ceil((z1-z0)/step));
  const pixels = new Uint8Array(width * height);
  for (const road of roads) {
    const radius = road.width * .5 + .65;
    for (let n = 1; n < road.points.length; n++) {
      const a = road.points[n-1], b = road.points[n], dx = b.x-a.x, dz = b.z-a.z;
      const len2 = dx*dx+dz*dz;
      if (len2 < 1e-6) continue;
      const i0 = Math.max(0,Math.floor((Math.min(a.x,b.x)-radius-x0)/step));
      const j0 = Math.max(0,Math.floor((Math.min(a.z,b.z)-radius-z0)/step));
      const i1 = Math.min(width-1,Math.ceil((Math.max(a.x,b.x)+radius-x0)/step));
      const j1 = Math.min(height-1,Math.ceil((Math.max(a.z,b.z)+radius-z0)/step));
      for (let j=j0; j<=j1; j++) for (let i=i0; i<=i1; i++) {
        const x=x0+(i+.5)*step-a.x, z=z0+(j+.5)*step-a.z;
        const t=Math.max(0,Math.min(1,(x*dx+z*dz)/len2));
        const d=Math.hypot(x-dx*t,z-dz*t), k=j*width+i;
        if (d < radius) pixels[k]=Math.max(pixels[k],Math.round(255*(1-d/radius)));
      }
    }
  }
  const tex = new THREE.DataTexture(pixels,width,height,THREE.RedFormat);
  tex.minFilter=THREE.LinearMipMapLinearFilter; tex.magFilter=THREE.LinearFilter;
  tex.generateMipmaps=true; tex.needsUpdate=true;
  groundUniforms.uRoad.value=tex;
  groundUniforms.uRoadBounds.value.set(x0,z0,1/(width*step),1/(height*step));
}

interface Node extends Point { edges: Map<number,number>; label?: string; width: number }
function roadGraph(network: Network) {
  const nodes:Node[]=[], ids=new Map<string,number>();
  const index=(p:Point) => {
    const key=p.x+','+p.z;
    let id=ids.get(key);
    if (id===undefined) { id=nodes.length; ids.set(key,id); nodes.push({x:p.x,z:p.z,edges:new Map(),width:0}); }
    return id;
  };
  const link=(a:Point,b:Point,width:number) => {
    const i=index(a), j=index(b);
    if (i===j) return;
    const len=distance(a,b);
    nodes[i].edges.set(j,len); nodes[j].edges.set(i,len);
    nodes[i].width=Math.max(nodes[i].width,width);
    nodes[j].width=Math.max(nodes[j].width,width);
  };
  for (const road of network.roads) {
    for (let k=1;k<road.points.length;k++) link(road.points[k-1],road.points[k],road.width);
  }
  for (const bridge of network.crossings??[]) link(bridge.a,bridge.b,1.4);
  for (const dest of network.destinations) nodes[index(dest)].label=dest.label;
  return nodes;
}

function firstDestination(nodes:Node[], fork:number, arm:number) {
  const costs=new Map([[arm,nodes[fork].edges.get(arm)!]]);
  const heap=new MinHeap();
  heap.push(costs.get(arm)!,arm);
  while (heap.size) {
    const cost=heap.peekKey(), id=heap.pop(), node=nodes[id];
    if (cost!==costs.get(id)) continue;
    if (node.label) return {id,label:node.label,cost};
    for (const [next,len] of node.edges) {
      const sum=cost+len;
      if (next===fork || sum >= (costs.get(next)??Infinity)) continue;
      costs.set(next,sum); heap.push(sum,next);
    }
  }
}

interface Arrow { x:number; y:number; z:number; angle:number; label:string }
function signFaces(signs:Arrow[]) {
  const labels=Array.from(new Set(signs.map(s=>s.label)));
  const canvas=document.createElement('canvas'), cellW=512, cellH=96;
  canvas.width=cellW; canvas.height=cellH*labels.length;
  const ctx=canvas.getContext('2d')!, rng=new Rng(391);
  for (const [row,label] of labels.entries()) {
    const y=row*cellH;
    ctx.fillStyle='#465e58'; ctx.fillRect(0,y,cellW,cellH);
    // Narrow flakes of old paint follow the grain of the board.
    for (let i=0;i<200;i++) {
      ctx.fillStyle=rng.chance(.5)?'rgba(142,134,99,.37)':'rgba(36,44,42,.45)';
      ctx.fillRect(rng.float(0,cellW),y+rng.float(1,cellH-1),rng.float(2,20),rng.float(.5,1.8));
    }
    ctx.fillStyle='#c7c5ae'; ctx.fillRect(0,y+6,cellW,2); ctx.fillRect(0,y+cellH-8,cellW,2);
    ctx.fillStyle='#f1e9cf'; ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.font='bold 52px sans-serif';
    ctx.fillText(label.toLocaleUpperCase('ru'),cellW*.5,y+cellH*.52,cellW*.72);
  }
  const atlas=new THREE.CanvasTexture(canvas);
  atlas.colorSpace=THREE.SRGBColorSpace; atlas.anisotropy=4;
  const positions:number[]=[], uvs:number[]=[];
  for (const s of signs) {
    const row=labels.indexOf(s.label), length=Math.min(2.1,1.28+s.label.length*.042);
    const dx=Math.cos(s.angle), dz=Math.sin(s.angle), h=.32;
    const outline=[[0,0],[.89,0],[1,.5],[.89,1],[0,1]];
    const vertex=(i:number,side:number,edge=false) => {
      const [u,v]=outline[i], t=length*u-.10, depth=side*.035;
      positions.push(s.x+t*dx-depth*dz,s.y+(v-.5)*h,s.z+t*dz+depth*dx);
      const imageU=edge?.02:(side>0?u:1-u);
      uvs.push(.006+.988*imageU,1-(row+.02+(1-v)*.96)/labels.length);
    };
    for (const side of [1,-1]) for (const i of (side>0?[0,1,3,0,3,4,1,2,3]:[3,1,0,4,3,0,3,2,1])) vertex(i,side);
    for (let i=0;i<outline.length;i++) {
      const j=(i+1)%outline.length;
      vertex(i,1,true); vertex(i,-1,true); vertex(j,-1,true);
      vertex(i,1,true); vertex(j,-1,true); vertex(j,1,true);
    }
  }
  const geom=new THREE.BufferGeometry();
  geom.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geom.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2)); geom.computeVertexNormals();
  const mesh=new THREE.Mesh(geom,new THREE.MeshStandardMaterial({map:atlas,roughness:.96}));
  mesh.name='Road direction boards'; mesh.castShadow=mesh.receiveShadow=true;
  return mesh;
}

interface Instance { matrix:THREE.Matrix4; color:THREE.Color }
export function buildRoads(region:Region, scene:THREE.Scene) {
  const network=region.roadNetwork;
  paintRoads(network.roads);
  if (!network.roads.length) return;
  const group=new THREE.Group(); group.name='Island roads'; scene.add(group);
  const nodes=roadGraph(network), rng=new Rng(region.seed+70579);
  const poles:Instance[]=[], parts:Instance[]=[], wire:number[]=[], signs:Arrow[]=[];
  const instances=new THREE.Object3D();
  const put=(list:Instance[],x:number,y:number,z:number,sx:number,sy:number,sz:number,yaw:number,col:number) => {
    instances.position.set(x,y,z); instances.rotation.set(0,yaw,0); instances.scale.set(sx,sy,sz);
    instances.updateMatrix(); list.push({matrix:instances.matrix.clone(),color:new THREE.Color(col)});
  };
  const post=(x:number,z:number,y:number,h:number,r:number) => {
    put(poles,x,y+h*.5,z,r,h,r,0,rng.pick([0x655744,0x574a3e,0x726351]));
    if (G.world && G.R) G.world.createCollider(G.R.ColliderDesc.cylinder(h*.5,r).setTranslation(x,y+h*.5,z).setCollisionGroups(GROUPS_STATIC));
  };
  // Put the post in the wedge between arms; no board or trunk belongs on the road bed.
  for (const [id,node] of nodes.entries()) {
    if (node.edges.size<3) continue;
    const arms=Array.from(node.edges.keys(),arm=>({arm,angle:Math.atan2(nodes[arm].z-node.z,nodes[arm].x-node.x)}))
      .sort((a,b)=>a.angle-b.angle);
    let gap=0, side=0;
    for (let i=0;i<arms.length;i++) {
      const next=i+1<arms.length?arms[i+1].angle:arms[0].angle+2*Math.PI;
      if (next-arms[i].angle>gap) { gap=next-arms[i].angle; side=(next+arms[i].angle)*.5; }
    }
    const offset=node.width*.5+1.05;
    const x=node.x+Math.cos(side)*offset, z=node.z+Math.sin(side)*offset;
    if (Number.isFinite(region.waterAt(x,z))) continue;
    const y=region.heightAt(x,z);
    const directions=arms.map(a=>({...a,target:firstDestination(nodes,id,a.arm)}))
      .filter(a=>a.target).sort((a,b)=>a.target!.cost-b.target!.cost);
    const destinations=new Set<number>();
    for (const arm of directions) {
      const dest=arm.target!;
      if (destinations.has(dest.id) || destinations.size>=4) continue;
      signs.push({x,y:y+2.52-destinations.size*.34,z,angle:arm.angle,label:dest.label});
      destinations.add(dest.id);
    }
    if (destinations.size) post(x,z,y,2.78,.1);
  }
  const markers:Point[]=[];
  for (const road of network.roads) {
    const main=road.kind==='main', side=1;
    const step=main?39:32;
    let travelled=0, next=step*.45;
    let last:THREE.Vector3|null=null;
    for (let k=1;k<road.points.length;k++) {
      const a=road.points[k-1], b=road.points[k], len=distance(a,b);
      if (len<.01) continue;
      const dx=(b.x-a.x)/len, dz=(b.z-a.z)/len;
      for (; next<travelled+len; next+=step) {
        const s=next-travelled, offset=side*(road.width*.5+1.05);
        const x=a.x+dx*s+dz*offset, z=a.z+dz*s-dx*offset;
        if (Number.isFinite(region.waterAt(x,z)) || markers.some(p=>Math.hypot(p.x-x,p.z-z)<12) ||
            signs.some(p=>Math.hypot(p.x-x,p.z-z)<8)) { last=null; continue; }
        const y=region.heightAt(x,z);
        markers.push({x,z});
        if (main) {
          const h=rng.float(4.7,5.25), angle=Math.atan2(dx,dz);
          post(x,z,y,h,.135);
          put(parts,x,y+h-.46,z,1.54,.13,.14,angle,0x635443);
          for (const j of [-1,1]) {
            const w=.58*j;
            put(parts,x+dz*w,y+h-.31,z-dx*w,.12,.18,.12,angle,0xadb7a8);
          }
          const top=new THREE.Vector3(x+dz*.58,y+h-.22,z-dx*.58);
          if (last && last.distanceTo(top)<step*1.25 && rng.chance(.82)) {
            for (let j=0;j<6;j++) for (const t of [j/6,(j+1)/6]) {
              wire.push(last.x+(top.x-last.x)*t,last.y+(top.y-last.y)*t-3.2*t*(1-t),last.z+(top.z-last.z)*t);
            }
          }
          last=top;
        } else {
          const h=rng.float(1.12,1.37);
          post(x,z,y,h,.075);
          put(poles,x,y+h-.12,z,.079,.16,.079,0,0xa3523a);
          put(poles,x,y+h-.012,z,.08,.055,.08,0,0xd8d8c6);
        }
      }
      travelled+=len;
    }
  }
  const material=new THREE.MeshStandardMaterial({roughness:.98});
  const batch=(geo:THREE.BufferGeometry, list:Instance[], name:string) => {
    if (!list.length) { geo.dispose(); return; }
    const mesh=new THREE.InstancedMesh(geo,material,list.length);
    mesh.name=name; mesh.castShadow=mesh.receiveShadow=true;
    list.forEach((p,i)=>{mesh.setMatrixAt(i,p.matrix);mesh.setColorAt(i,p.color);});
    mesh.computeBoundingSphere(); group.add(mesh);
  };
  batch(new THREE.CylinderGeometry(.87,1,1,7),poles,'Roadside posts');
  batch(new THREE.BoxGeometry(),parts,'Telegraph crossarms');
  if (wire.length) {
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(wire,3));
    const lines=new THREE.LineSegments(geo,new THREE.LineBasicMaterial({color:0x484844}));
    lines.name='Surviving telegraph wire'; group.add(lines);
  }
  if (signs.length) group.add(signFaces(signs));
}
