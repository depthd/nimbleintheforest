import { Rng, smoothstep } from '../../src/core/rng';
import { ascent, ascentSample } from './ascent';

type Knot = {x:number; v:number};

// Shape-preserving cubic interpolation. Folds flatten at an extremum while
// a straight traverse keeps its heading through intermediate stations.
function curve(knots:Knot[]) {
  const slopes=knots.slice(1).map((b,i)=>(b.v-knots[i].v)/(b.x-knots[i].x));
  const tangent=knots.map((_,i)=>{
    const a=slopes[i-1],b=slopes[i];
    return a*b>0?2*a*b/(a+b):0;
  });
  return (x:number)=>{
    if(x<=knots[0].x)return knots[0].v;
    const j=knots.findIndex(p=>p.x>=x);
    if(j<0)return knots[knots.length-1].v;
    const a=knots[j-1], b=knots[j], w=b.x-a.x, t=(x-a.x)/w;
    return a.v+(b.v-a.v)*t*t*(3-2*t)+w*t*(1-t)*((1-t)*tangent[j-1]-t*tangent[j]);
  };
}

const xmin=-360, xmax=355, boundary=345, shoulder=172;
const clamp=(x:number)=>Math.min(1,Math.max(0,x));

export function passageShape(seed:number, width:number, depth:number, rise:number){
  const rng=new Rng(seed ^ 0x622a9f);
  const run=ascent.end-ascent.start;
  const throat=rng.float(.31,.41), pocket=throat+rng.float(.15,.21);
  const lip=rng.float(.84,.91);
  const entranceZ=rng.float(-88,-56), noseZ=rng.float(-34,-8);
  const pocketZ=noseZ-rng.float(13,25), exitZ=pocketZ+rng.float(22,38);
  const center=curve([{x:0,v:entranceZ},{x:throat-.15,v:entranceZ-rng.float(1,11)},
    {x:throat,v:noseZ},{x:pocket,v:pocketZ},{x:lip,v:exitZ},{x:1,v:exitZ+rng.float(1,7)}]);
  // The left bank breaks off behind its nose. Across from it the opposing
  // wall continues uphill, making the recessed shelf visibly one-sided.
  const leftWidth=curve([{x:0,v:rng.float(52,69)},{x:throat,v:rng.float(19,26)},
    {x:pocket,v:rng.float(48,65)},{x:lip,v:rng.float(23,36)},{x:1,v:rng.float(48,62)}]);
  const rightWidth=curve([{x:0,v:rng.float(51,74)},{x:throat+.035,v:rng.float(15,21)},
    {x:pocket,v:rng.float(31,43)},{x:lip-.04,v:rng.float(19,31)},{x:1,v:rng.float(50,73)}]);
  function breadth(f:number, nominal:number){
    const slope=(center(f+.01)-center(f-.01))*depth/(.02*run*width);
    return Math.max(nominal,Math.min(shoulder*.77,8*Math.hypot(1,slope)/depth));
  }
  // Unequal headlands on the two flanks change the whole terrace outline.
  function flank(){
    return curve([{x:xmin,v:0},{x:rng.float(-307,-250),v:rng.float(-18,20)},
      {x:rng.float(-224,-128),v:rng.float(-48,45)},{x:rng.float(-88,-14),v:rng.float(-40,48)},
      {x:rng.float(16,88),v:rng.float(-43,40)},{x:rng.float(120,199),v:rng.float(-44,47)},
      {x:rng.float(246,297),v:rng.float(-20,19)},{x:xmax,v:0}]);
  }
  const leftFlank=flank(), rightFlank=flank();

  // Integrate grades in horizontal metres, including a short dip and a
  // near-level landing. Solve for the steeper stretches at this tier's scale.
  const grades=curve([{x:0,v:.14},{x:.12,v:.58},{x:throat-.045,v:1.04},
    {x:throat+.035,v:.80},{x:pocket-.078,v:0},{x:pocket-.043,v:0},{x:pocket,v:-.22},
    {x:pocket+.038,v:.06},{x:pocket+.12,v:1.13},
    {x:.86,v:1.08},{x:.95,v:.43},{x:1,v:.17}]);
  const maxGrade=.85*width/rise;
  const efforts=Array.from({length:run},(_,i)=>grades((i+.5)/run));
  // At the mouth the old solid grades into the apron. Preserve that contact
  // before gaining height where there is a continuous rock floor to carry it.
  const approach=efforts.map((_,i)=>({
    original:ascentSample(ascent.start+i+1).y-ascentSample(ascent.start+i).y,
    blend:smoothstep(.20,.30,(i+.5)/run),
  }));
  const grade=(v:number,scale:number,i:number)=>{
    const {original,blend}=approach[i];
    return original*(1-blend)+blend*(v<0?v*.63:Math.min(maxGrade,v*scale));
  };
  // A dip close to the entrance has less elevation to spend. Taper its
  // downhill grade before it could run beneath the surrounding snowfield.
  function advance(y:number,v:number,scale:number,i:number){
    const dy=grade(v,scale,i);
    return y+(dy>=0?dy:Math.max(dy,-Math.max(0,y-1)*.09));
  }
  let lo=0,hi=12;
  for(let i=0;i<30;i++){
    const scale=(lo+hi)*.5;
    if(efforts.reduce((sum,v,i)=>advance(sum,v,scale,i),0)<ascent.rise)lo=scale;else hi=scale;
  }
  const heights=[0];
  for(const [i,v] of efforts.entries())heights.push(advance(heights[i],v,hi,i));
  const heightScale=ascent.rise/heights[run];

  // Each section maps the original two banks and two outer shoulders to
  // their new locations. Keep the order strictly monotone so rocks, snow,
  // feet, and the inverse used by placement all agree at a shared edge.
  const rows=Array.from({length:xmax-xmin+1},(_,i)=>{
    const x=xmin+i, s=ascentSample(x), f=clamp((x-ascent.start)/run);
    const blend=smoothstep(xmin,ascent.start,x)*(1-smoothstep(ascent.end,ascent.end+78,x));
    const z=s.z+(center(f)-s.z)*blend;
    const l=z-s.w-(breadth(f,leftWidth(f))-s.w)*blend;
    const r=z+s.w+(breadth(f,rightWidth(f))-s.w)*blend;
    const low=Math.min(-shoulder+leftFlank(x),l-32),high=Math.max(shoulder+rightFlank(x),r+32);
    const y=heights[Math.round(f*run)]*heightScale;
    // Crossfall follows the bedding of the projecting slab and dwindles at
    // both contacts with the unmodified outside snow. Store it per section.
    const cant=-Math.min(.19,.125*depth/rise)*smoothstep(.15,.31,f)*(1-smoothstep(.82,1,f));
    return {original:[-boundary,-shoulder,s.z-s.w,s.z,s.z+s.w,shoulder,boundary],
      target:[-boundary,low,l,z,r,high,boundary],floor:s.y,lift:(y-s.y)*blend,cant};
  });
  function section(x:number){
    const i=Math.max(0,Math.min(rows.length-2,Math.floor(x-xmin)));
    return {a:rows[i],b:rows[i+1],f:clamp(x-xmin-i)};
  }
  function lateral(x:number,z:number,inverse=false){
    if(x<=xmin || x>=xmax || Math.abs(z)>=boundary)return z;
    const {a,b,f}=section(x), src=inverse?'target':'original', dst=inverse?'original':'target';
    let prev=-boundary, mapped=-boundary;
    for(let j=1;j<a[src].length;j++){
      const next=a[src][j]+f*(b[src][j]-a[src][j]);
      const to=a[dst][j]+f*(b[dst][j]-a[dst][j]);
      if(z<=next)return mapped+(to-mapped)*(z-prev)/(next-prev);
      mapped=to;prev=next;
    }
    return z;
  }
  // Lower the outer shoulder towards the opening. The snow, stone and tree
  // roots use this same surface, including the roll back onto the plateau.
  function shoulderHeight(x:number,y:number,z:number){
    if(x < -330 || x > 8 || y <= 0) return y;
    const s=ascentSample(x), side=z-s.z;
    const atEdge=Math.abs(side)-s.w;
    const band=(1-smoothstep(0,115,Math.max(0,atEdge))) * smoothstep(-s.w,0,atEdge);
    const reach=smoothstep(-330,-245,x)*(1-smoothstep(-112,8,x));
    const exposure=side>0 ? .78 : .29;
    return y-Math.max(0,y-s.y)*exposure*band*reach;
  }
  function elevation(x:number,y:number,z:number){
    if(x<=ascent.start || x>=ascent.end || y<=0 || y>=103 || Math.abs(z)>195)return shoulderHeight(x,y,z);
    const {a,b,f}=section(x);
    const floor=a.floor+f*(b.floor-a.floor), lift=a.lift+f*(b.lift-a.lift);
    const left=a.original[2]+f*(b.original[2]-a.original[2]);
    const middle=a.original[3]+f*(b.original[3]-a.original[3]);
    const right=a.original[4]+f*(b.original[4]-a.original[4]);
    const bank=1-smoothstep(0,36,Math.max(left-z,z-right));
    const contact=y<floor?y/Math.max(.00001,floor):(103-y)/Math.max(.00001,103-floor);
    const side=z<middle?2:4, span=a.target[side]-a.target[3]+f*(b.target[side]-b.target[3]-a.target[side]+a.target[3]);
    const offset=Math.min(1,Math.abs((z-middle)/((side===2?left:right)-middle)))*span;
    const cant=a.cant+f*(b.cant-a.cant);
    return shoulderHeight(x,y,z)+(lift+offset*cant)*bank*Math.min(1,contact);
  }
  function route(x:number){
    const s=ascentSample(x), l=lateral(x,s.z-s.w),r=lateral(x,s.z+s.w);
    return {x,z:lateral(x,s.z),y:elevation(x,s.y,s.z),w:(r-l)/2,left:l,right:r};
  }
  const station=(f:number)=>ascent.start+run*f;
  const stations={apron:ascent.start-12,throat:station(throat),pocket:station(pocket),climb:station(lip-.10),plateau:ascent.end+16};
  const floorAt=(x:number,z:number)=>elevation(x,ascentSample(x).y,lateral(x,z,true));
  return {lateral,elevation,route,floorAt,stations,benchX:stations.pocket};
}
export type PassageShape=ReturnType<typeof passageShape>;
