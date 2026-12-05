import { Vector3 } from 'three';
import { Rng } from '../../src/core/rng';
import { localPlan, worldPlan, type Tier } from './mountain-tiers';
import { plateauRadius } from './plateau-profile';
import { stream } from './range-seed';

// Belts of spruce occupy sheltered toes and side gullies. Broad openings
// between groves preserve the reveal of the next wall from the valley floor.
export function valleyWoods(tiers:Tier[],floor:(x:number,z:number)=>number) {
  const trees:{root:Vector3;height:number}[]=[];
  const roots=tiers.filter(t=>!t.parent),rng=stream('valley woodland');
  for(const tier of roots){
    const shape=new Rng(tier.seed^0x2d99),start=shape.float(-Math.PI,Math.PI);
    for(let i=0;i<15;i++){
      const bearing=start+i*2.39996+rng.float(-.26,.26);
      const radius=rng.float(1.25,2.38),x=260*radius*Math.cos(bearing),z=180*radius*Math.sin(bearing);
      const center=worldPlan(tier,x,z),spread=rng.float(42,112),height=rng.float(37,76);
      const count=rng.int(6,15);
      for(let j=0;j<count;j++){
        const a=rng.float(0,Math.PI*2),d=Math.sqrt(rng.next())*spread;
        const px=center.x+Math.cos(a)*d,pz=center.z+Math.sin(a)*d*.61;
        if(roots.some(other=>{
          const p=localPlan(other,px,pz);
          return plateauRadius(p.x,p.z)<1.36 || (p.x < -220 && p.x > -385 && Math.abs(p.z+50)<51);
        }))continue;
        const y=floor(px,pz);
        if(Math.hypot(floor(px+5,pz)-y,floor(px,pz+5)-y)>3.4)continue;
        if(trees.some(t=>Math.hypot(t.root.x-px,t.root.z-pz)<9))continue;
        trees.push({root:new Vector3(px,y,pz),height:height*rng.float(.49,1.28)});
      }
    }
  }
  return trees;
}
