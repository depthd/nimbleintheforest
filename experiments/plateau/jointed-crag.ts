import { Vector3 } from 'three';
import { Rng } from '../../src/core/rng';

type Corner={u:number;v:number};
type Shell={points:Vector3[];indices:number[]};
export type CliffProfile='tower'|'buttress'|'wedge';

// A single fracture surface divides the parent rock. The two sides keep the
// same bedding direction, but one settles lower and opens a visible cleft.
export function jointedCrag(x:number,z:number,base:number,width:number,depth:number,height:number,angle:number,kind:CliffProfile,rng:Rng){
  const outline=[[-.54,-.22],[-.37,-.47],[.13,-.54],[.43,-.35],[.54,-.05],[.45,.32],[.18,.52],[-.32,.46],[-.52,.23]]
    .map(([u,v])=>({u:u*rng.float(.92,1.08),v:v*rng.float(.91,1.09)}));
  const split=rng.float(-.15,.18), strike=rng.float(-.63,.69);
  const plane=(p:Corner)=>p.u+strike*p.v-split;
  function half(side:number){
    if(!side)return outline;
    const poly:Corner[]=[];
    for(const [i,p] of outline.entries()){
      const q=outline[(i+1)%outline.length],a=side*plane(p),b=side*plane(q);
      if(a>=0)poly.push(p);
      if((a<0)!==(b<0)){
        const t=a/(a-b);poly.push({u:p.u+(q.u-p.u)*t,v:p.v+(q.v-p.v)*t});
      }
    }
    return poly;
  }
  const ca=Math.cos(angle),sa=Math.sin(angle);
  const dipU=rng.float(-.19,.18),dipV=rng.float(-.23,-.04),tilt=rng.float(-.10,.07);
  return (kind==='tower'?[-1,1]:[0]).map(side=>{
    const corners=half(side),n=corners.length;
    const cu=corners.reduce((s,p)=>s+p.u,0)/n,cv=corners.reduce((s,p)=>s+p.v,0)/n;
    const settled=side===1?rng.float(.67,.83):1;
    const rock:Shell={points:[],indices:[]},snow:Shell={points:[],indices:[]},clearance:number[]=[];
    const irregular=corners.map(()=>rng.float(-1,1));
    const jointAt=rng.float(.23,.52);
    function point(i:number,t:number,spread:number,level:number){
      const p=corners[i], k=irregular[i], fresh=side!==0 && Math.abs(plane(p))<.001;
      const endCut=kind==='wedge'?.53*p.u:0;
      const crest=settled + p.u*dipU+p.v*dipV+endCut+k*.025;
      const breakY=level===1 || level===2 ? .18*p.u+.11*p.v+k*.035 : 0;
      const exposed=Math.max(0,.32+p.v-.43*p.u);
      const splitLip=level===2 && !fresh?exposed*.21:0;
      const fractureShift=side*(.018+.016*t);
      const u=(cu+(p.u-cu)*(spread+splitLip)+fractureShift+tilt*t)*width;
      const v=(cv+(p.v-cv)*(spread+splitLip)+t*.055+k*.021*t)*depth;
      return new Vector3(x+ca*u-sa*v,base+height*(t*crest+breakY),z+sa*u+ca*v);
    }
    const crownInset=kind==='tower'?.77:kind==='wedge'?.65:.78;
    const bands=[[-.09,1.03],[jointAt,.92],[jointAt+.059,1.02],[.84,.93],[1,crownInset]];
    for(const [j,[t,spread]] of bands.entries()){
      for(let i=0;i<n;i++){
        rock.points.push(point(i,t,spread,j));
        clearance.push(side!==0&&Math.abs(plane(corners[i]))<.001?.051:1);
      }
      if(j)for(let i=0;i<n;i++){
        const next=(i+1)%n,a=(j-1)*n+i,b=(j-1)*n+next;
        rock.indices.push(a,a+n,b+n,a,b+n,b);
      }
    }
    const last=(bands.length-1)*n;
    const capCenter=corners.reduce((sum,_,i)=>sum.add(rock.points[last+i]),new Vector3()).divideScalar(n);
    const top=rock.points.push(capCenter)-1;clearance.push(1);
    for(let i=0;i<n;i++)rock.indices.push(top,last+(i+1)%n,last+i);
    // The lee edge carries a deep scalloped cornice. At the exposed edge its
    // lower lip dies into the rock at a different height on each facet.
    const load=Math.min(4.5,Math.max(1.65,height*.057));
    const faces=corners.map((p,i)=>{
      const high=rock.points[last+i],shoulder=rock.points[last-n+i];
      const wind=.5+.46*Math.cos(Math.atan2(p.v-cv,p.u-cu)+angle-.71);
      const edge=high.clone().lerp(shoulder,.05+.39*wind+.06*irregular[i]);
      const out=new Vector3(edge.x-capCenter.x,0,edge.z-capCenter.z).normalize();
      edge.addScaledVector(out,.15);
      const lip=edge.clone().addScaledVector(out,.18+wind*.62);
      lip.y+=load*(.23+.40*wind);
      const crest=high.clone().lerp(capCenter,.14);
      crest.y+=load*(.63+.38*wind);
      return [edge,lip,crest];
    });
    for(let j=0;j<3;j++){
      faces.forEach(row=>snow.points.push(row[j]));
      if(j)for(let i=0;i<n;i++){
        const a=(j-1)*n+i,b=(j-1)*n+(i+1)%n;
        snow.indices.push(a,a+n,b+n,a,b+n,b);
      }
    }
    const mid=snow.points.push(capCenter.clone().add(new Vector3(0,load*1.14,0)))-1;
    for(let i=0;i<n;i++)snow.indices.push(mid,2*n+(i+1)%n,2*n+i);
    return {rock,snow,clearance};
  });
}
