import { BufferAttribute, BufferGeometry, Color, DoubleSide, InstancedMesh, type Matrix4, MeshStandardMaterial, Vector3 } from 'three';
import { Rng } from '../../src/core/rng';

// Open-grown spruce carries snow along the upper side of individual boughs.
// The two rows of lower needles hang past the snow and break its silhouette.
export function winterSpruces(poses:Matrix4[], variant:number, seed:number) {
  const rng=new Rng(seed^Math.imul(variant+1,17431));
  const points:number[]=[], colors:number[]=[];
  const needles=new Color('#27443f'), shade=new Color('#263b3b'), snow=new Color('#cddde0');
  const bark=new Color('#594b43'), cambium=new Color('#7b6a5a');
  function tri(a:Vector3,b:Vector3,c:Vector3,tint:Color) {
    for(const p of [a,b,c]){points.push(p.x,p.y,p.z);colors.push(tint.r,tint.g,tint.b);}
  }
  function limb(a:Vector3,b:Vector3,r:number,end:number) {
    const axis=b.clone().sub(a).normalize();
    const u=new Vector3(0,0,1).cross(axis).normalize(),v=axis.clone().cross(u);
    function ring(p:Vector3,radius:number,i:number) {
      return p.clone().addScaledVector(u,radius*Math.cos(i*Math.PI/3)).addScaledVector(v,radius*Math.sin(i*Math.PI/3));
    }
    for(let i=0;i<6;i++) {
      const q=ring(a,r,i),t=ring(a,r,i+1),s=ring(b,end,i),f=ring(b,end,i+1);
      const color=i%3?bark:cambium;tri(q,t,f,color);tri(q,f,s,color);
    }
  }
  const bend=rng.float(-.32,.32),lean=rng.float(-.25,.25);
  const stem=(y:number)=>new Vector3(bend*Math.max(0,y/10)**1.6,y,lean*(y/10)**2);
  limb(stem(-.10),stem(6),.16,.085);limb(stem(6),stem(10),.085,.01);
  const lowest=rng.float(1.7,2.9), whorls=rng.int(11,14), wind=rng.float(0,6.28);
  for(let i=0;i<whorls;i++){
    const f=i/whorls,y=lowest+(9.91-lowest)*f;
    const phase=i*2.39+wind+rng.float(-.49,.49),count=rng.int(5,8);
    for(let j=0;j<count;j++){
      if(i<2&&rng.chance(.18))continue;
      const az=phase+(j+rng.float(-.20,.20))*Math.PI*2/count;
      const length=(2.25+.35*Math.cos(az-wind))*(1-f)**.62*rng.float(.66,1.26);
      const wide=length*rng.float(.18,.36),drop=length*rng.float(.19,.42);
      const root=stem(y+rng.float(-.14,.14)),dx=Math.cos(az),dz=Math.sin(az);
      const pt=(t:number,s:number,h:number)=>new Vector3(root.x+dx*length*t-dz*wide*s,root.y-drop*t+h,root.z+dz*length*t+dx*wide*s);
      limb(root,pt(.86,0,0),.044*(1-f)+.008,.009);
      const ridge=[pt(.05,0,.06),pt(.40,0,.16*(1-f)),pt(.74,0,.11),pt(.97,0,.035)];
      const load=snow.clone().multiplyScalar(rng.float(.75,1.02));
      const foliage=needles.clone().multiplyScalar(rng.float(.79,1.18));
      for(const side of [-1,1]){
        const edge=[pt(.05,0,0),pt(.34,side*.80,-.13),pt(.72,side*.47,-.15),pt(.97,0,.035)];
        const tips=[pt(.20,side*.54,-.22),pt(.52,side*1.14,-.38),pt(.91,side*.68,-.46),pt(1.10,side*.14,-.18)];
        for(let k=0;k<3;k++){
          // Keep the snow normal facing the sky on both sides of the bough.
          const triangle=(a:Vector3,b:Vector3,c:Vector3,t:Color)=>side<0?tri(a,b,c,t):tri(a,c,b,t);
          triangle(ridge[k],ridge[k+1],edge[k+1],load);triangle(ridge[k],edge[k+1],edge[k],load);
          triangle(edge[k],edge[k+1],tips[k+1],foliage);triangle(edge[k],tips[k+1],tips[k],shade);
        }
      }
    }
  }
  const geometry=new BufferGeometry();
  geometry.setAttribute('position',new BufferAttribute(Float32Array.from(points),3));
  geometry.setAttribute('color',new BufferAttribute(Float32Array.from(colors),3));
  geometry.computeVertexNormals();
  const mesh=new InstancedMesh(geometry,new MeshStandardMaterial({vertexColors:true,roughness:1,side:DoubleSide}),poses.length);
  poses.forEach((p,i)=>mesh.setMatrixAt(i,p));
  mesh.castShadow=mesh.receiveShadow=true;mesh.computeBoundingSphere();return mesh;
}
