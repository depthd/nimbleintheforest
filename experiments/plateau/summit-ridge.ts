import { Rng } from '../../src/core/rng';
import { localPlan, worldPlan, type Tier } from './mountain-tiers';

// A stepped headwall backs onto the terminal plateau. Every toe starts
// inside its supporting snowfield; the open exit of the ascent is west of x=20.
export function summitRidge(tier:Tier, child:Tier|undefined, roof:(x:number,z:number)=>number, main:boolean) {
  const rng=new Rng(tier.seed^0x694e37);
  const height=rng.float(main?155:68,main?197:102);
  const length=rng.float(79,98), width=rng.float(55,74);
  const centerX=137;
  const side=child?(localPlan(tier,child.x,child.z).z>0?-1:1):(rng.chance(.5)?1:-1);
  const centerZ=side*rng.float(62,77);
  const levels=[0,.18,.38,.70,.79,.98,1,.82,.39,.11,0];
  const offsets=[-1,-.76,-.60,-.48,-.38,-.16,.02,.28,.59,.82,1];
  const knots=[0,.18,.46,.54,.67,.91,.94,.71,.67,.77,.55,.31,0];
  const points:number[]=[], indices:number[]=[];
  for(let i=0;i<knots.length;i++){
    const u=i/(knots.length-1),spine=Math.sin(u*Math.PI);
    const sweep=Math.sin(u*Math.PI*2+.32)*11+(.5-u)*20;
    const rise=knots[i]*rng.float(.94,1.08);
    for(let j=0;j<offsets.length;j++){
      const v=offsets[j], inner=Math.sin(j/(offsets.length-1)*Math.PI);
      const x=centerX+(u*2-1)*length+v*(u-.48)*13+inner*spine*rng.float(-3,3);
      const z=centerZ+sweep+side*v*(width*(.63+.37*spine))+inner*spine*rng.float(-2.2,2.2);
      const local=worldPlan(tier,x,z);
      const q=child?localPlan(child,local.x,local.z):undefined;
      const access=q && q.x<38 ? Math.min(1,Math.max(0,(Math.abs(q.z+35)-82)/65)) : 1;
      const y=roof(x,z)-5+access*height*rise*(levels[j]+inner*rng.float(-.034,.034));
      points.push(x,y,z);
      if(i && j){
        const d=i*offsets.length+j,c=d-1,b=d-offsets.length,a=b-1;
        if(side>0)indices.push(a,b,c,b,d,c);
        else indices.push(a,c,b,b,c,d);
      }
    }
  }
  return {positions:Float32Array.from(points),indices:Uint32Array.from(indices)};
}
