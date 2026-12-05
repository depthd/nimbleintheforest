import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { Rng } from '../../src/core/rng';
import { ascentSample } from './ascent';
import { worldPlan, type Tier } from './mountain-tiers';
import type { walkingSurface } from './range-walk';

export function passMargin(tier:Tier,support:ReturnType<typeof walkingSurface>){
  const rng=new Rng(tier.seed^0x6a764f);
  const vertices:number[]=[],colors:number[]=[],trees:{root:Vector3;height:number}[]=[];
  function root(x:number,side:number,inset:number){
    const s=ascentSample(x),w=worldPlan(tier,x,s.z+side*s.w*inset);
    const tread=tier.y+(tier.passage?.route(x).y??s.y)*tier.rise;
    const h=support.below(w.x,w.z,tread+27,tread-12);
    return h===undefined?undefined:new Vector3(w.x,h,w.z);
  }
  for(const [x,side,inset,height] of [[-300,1,.77,62],[-277,-1,.87,46],[-139,-1,.85,42]]){
    const p=root(x+rng.float(-3,3),side,inset);
    if(p)trees.push({root:p,height:height*rng.float(.88,1.14)});
  }
  for(const [x,side] of [[-308,-1],[-290,1],[-263,1],[-254,-1],[-222,-1],[-190,1],[-151,1],[-111,-1],[-72,-1],[-22,1],[9,-1]]){
    const inset=rng.float(.62,.95);
    for(let i=0;i<rng.int(7,12);i++){
      const base=root(x+rng.float(-6,6),side,inset+rng.float(-.10,.10));
      if(!base)continue;
      for(let j=0;j<rng.int(8,19);j++){
        const az=rng.float(0,Math.PI*2),d=rng.float(.15,1.1),height=rng.float(1.3,4.4);
        const origin=base.clone().add(new Vector3(d*Math.cos(az),-.27,d*Math.sin(az)));
        const lean=height*rng.float(.3,.78),width=rng.float(.11,.23);
        const sideVec=new Vector3(-Math.sin(az)*width,0,Math.cos(az)*width);
        const tip=origin.clone().add(new Vector3(lean*Math.cos(az)+.6,height,lean*Math.sin(az)));
        const tint=new Color(rng.pick(['#967c58','#816e50','#b49a6d','#9e8a65']));
        for(const v of [origin.clone().sub(sideVec),origin.clone().add(sideVec),tip]){
          vertices.push(v.x,v.y,v.z);colors.push(tint.r,tint.g,tint.b);
        }
      }
    }
  }
  const g=new BufferGeometry();
  g.setAttribute('position',new BufferAttribute(Float32Array.from(vertices),3));
  g.setAttribute('color',new BufferAttribute(Float32Array.from(colors),3));
  g.computeVertexNormals();
  const grass=new Mesh(g,new MeshStandardMaterial({vertexColors:true,side:DoubleSide,roughness:1}));
  grass.receiveShadow=true;grass.name='winter-grass';return {trees,grass};
}
