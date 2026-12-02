import { BufferAttribute, BufferGeometry, Color, Group, Material, Mesh, Vector3 } from 'three';
import { Rng } from '../../src/core/rng';
import type { PassageShape } from './passage-shape';

type FaceBuffer = { positions:number[]; colors:number[] };
type SlabEnd = { dx:number; inset:number; outer:number; height:number };

// Both arrays use the deformed local coordinates of the tier. At the throat
// the face of the left slab physically occupies the former straight approach.
export function passageStrata(shape:PassageShape, seed:number, stone:Material, snow:Material){
  const rng=new Rng(seed^0x872ea);
  const rocks:FaceBuffer={positions:[],colors:[]}, drifts:FaceBuffer={positions:[],colors:[]};
  const white=new Color(1,1,1);
  function face(target:FaceBuffer,a:Vector3,b:Vector3,c:Vector3,tint:Color,reverse=false){
    for(const p of reverse?[c,b,a]:[a,b,c]){
      target.positions.push(p.x,p.y,p.z);
      target.colors.push(tint.r,tint.g,tint.b);
    }
  }
  function quad(target:FaceBuffer,a:Vector3,b:Vector3,c:Vector3,d:Vector3,tint:Color,reverse=false){
    face(target,a,b,c,tint,reverse);
    face(target,a,c,d,tint,reverse);
  }
  function bank(x:number,side:number,inset:number){
    const p=shape.route(x);
    return p.z+inset*((side<0?p.left:p.right)-p.z);
  }
  const {throat,pocket,climb}=shape.stations;
  // A sheared bed has an inclined top, a broken lip and an undercut above
  // its grounded toe. Its end face is exposed where the pocket opens.
  function bed(origin:number,side:number,ends:SlabEnd[],color:string,cover:boolean){
    const tint=new Color(color);
    const rows:Vector3[][]=[], caps:Vector3[][]=[];
    function section(s:SlabEnd){
      const x=origin+s.dx, outside=bank(x,side,s.outer), inside=bank(x,side,s.inset);
      const at=(z:number,h:number)=>new Vector3(x,shape.floorAt(x,z)+h,z);
      const tall=s.height, span=inside-outside;
      const back=at(outside,tall), brow=at(inside-.08*span,tall*.60);
      rows.push([at(outside,-3.6),back,brow,at(inside,tall*.48),
        at(inside-.10*span,tall*.23),at(inside-.048*span,.7),at(inside+side*-1.0,-2.8)]);
      if(cover){
        const position=(s.dx-ends[0].dx)/(ends[ends.length-1].dx-ends[0].dx);
        const load=Math.max(0,Math.sin(Math.PI*position))**.62;
        caps.push([.05,.20,.64,.78].map((t,j)=>{
          const p=back.clone().lerp(brow,.32+(t-.32)*load);
          p.y+=(j===0||j===3?.025:.85)*load;
          return p;
        }));
      }
    }
    section(ends[0]);
    for(let i=1;i<ends.length;i++){
      const a=ends[i-1], b=ends[i], count=Math.ceil((b.dx-a.dx)/7);
      for(let j=1;j<=count;j++){
        const f=j/count;
        section({dx:a.dx+f*(b.dx-a.dx),inset:a.inset+f*(b.inset-a.inset),
          outer:a.outer+f*(b.outer-a.outer),height:a.height+f*(b.height-a.height)});
      }
    }
    const rev=side>0, n=rows[0].length;
    for(let i=1;i<rows.length;i++){
      const a=rows[i-1], b=rows[i];
      for(let j=0;j<n;j++){
        const k=(j+1)%n;
        quad(rocks,a[j],a[k],b[k],b[j],tint,rev);
      }
      if(cover)for(let k=0;k<3;k++){
        quad(drifts,caps[i-1][k],caps[i-1][k+1],caps[i][k+1],caps[i][k],white,rev);
      }
    }
    for(const [row,reverse] of [[rows[0],!rev],[rows[rows.length-1],rev]] as const){
      // A triangle fan from the back toe cannot cross the re-entrant face.
      for(let j=1;j+1<n;j++)face(rocks,row[0],row[j],row[j+1],tint,reverse);
    }
  }
  const slab=(dx:number,inset:number,outer:number,height:number)=>({dx,inset,outer,height});
  const height=rng.float(24,33), lead=rng.float(53,66);
  bed(throat,-1,[slab(-lead,1.08,1.66,9),slab(-lead*.63,.70,1.45,height),
    slab(-15,.31,1.25,height*.81),slab(1,.24,1.10,height*.65),
    slab(8,.42,1.05,height*.43),slab(12,.87,1.09,4)],'#5d576f',true);
  // A deeper second bed ends sooner, leaving the forward lip in silhouette.
  bed(throat,-1,[slab(-49,1.09,1.70,18),slab(-37,.95,1.58,height*1.52),
    slab(-13,.76,1.53,height*1.27),slab(-7,.77,1.26,height*.95)],'#514f67',false);
  bed(throat,1,[slab(-19,.89,1.42,5),slab(-9,.67,1.33,10),slab(10,.54,1.38,15),
    slab(29,.72,1.47,20),slab(47,.95,1.27,8)],'#686070',true);
  bed(climb,-1,[slab(-24,1.04,1.40,4),slab(-13,.62,1.47,12),
    slab(5,.56,1.33,9),slab(16,.88,1.36,3)],'#615a73',true);

  // The perimeter of each exposed bedding plane dives back under the snow.
  // Its inward edge can be crossed without a step up onto an isolated rock.
  function tread(x:number,side:number,length:number,inner:number,outer:number,lift:number,color:string){
    const tint=new Color(color);
    const point=(dx:number,across:number,height:number)=>{
      const px=x+dx, z=bank(px,side,inner+(outer-inner)*across);
      return new Vector3(px,shape.floorAt(px,z)+height,z);
    };
    const plan=[[-.50,.50],[-.32,.93],[.27,1],[.50,.60],[.33,.22],[-.19,0]];
    const edge=plan.map(([dx,s])=>point(dx*length,s,-.75));
    const ridgeA=point(-.19*length,.58,lift),ridgeB=point(.24*length,.49,lift*.72);
    const tri=(a:Vector3,b:Vector3,c:Vector3)=>{
      const up=(b.z-a.z)*(c.x-a.x)-(b.x-a.x)*(c.z-a.z);
      face(rocks,a,b,c,tint,up<0);
    };
    tri(edge[0],edge[1],ridgeA);tri(edge[1],edge[2],ridgeA);tri(edge[2],ridgeB,ridgeA);
    tri(edge[2],edge[3],ridgeB);tri(edge[3],edge[4],ridgeB);tri(edge[4],edge[5],ridgeB);
    tri(edge[5],ridgeA,ridgeB);tri(edge[5],edge[0],ridgeA);
  }
  tread(throat-lead*.60,-1,34,.21,1.24,2.0,'#605e74');
  tread(pocket-7,-1,38,-.16,.83,1.25,'#676578');
  tread(pocket+18,1,21,.30,1.04,1.0,'#666173');
  tread(climb-1,1,38,-.26,.79,1.55,'#625f74');
  tread(climb+25,-1,21,.15,.86,.92,'#645f71');

  const result=new Group();
  for(const [faces,material,name] of [[rocks,stone,'passage-beds'],[drifts,snow,'passage-drift']] as const){
    const g=new BufferGeometry();
    g.setAttribute('position',new BufferAttribute(Float32Array.from(faces.positions),3));
    g.setAttribute('color',new BufferAttribute(Float32Array.from(faces.colors),3));
    g.computeVertexNormals();
    if(faces===rocks){
      const finish=new Float32Array(faces.positions.length);
      for(let i=0;i<finish.length;i+=3){finish[i]=.035;finish[i+1]=.10;finish[i+2]=1;}
      g.setAttribute('rockFinish',new BufferAttribute(finish,3));
    }
    const mesh=new Mesh(g,material);mesh.name=name;mesh.castShadow=mesh.receiveShadow=true;
    result.add(mesh);
  }
  return result;
}
