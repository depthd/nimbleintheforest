import { Box3, BufferAttribute, BufferGeometry, Color, DoubleSide, Group, Mesh, MeshStandardMaterial, Plane, Vector3 } from 'three';

export function valleyMiniature(outline:Vector3[],floor:(x:number,z:number)=>number) {
  const box=new Box3().setFromPoints(outline), step=30, margin=120;
  const left=Math.floor((box.min.x-margin)/step)*step,right=Math.ceil((box.max.x+margin)/step)*step;
  const back=Math.floor((box.min.z-margin)/step)*step,front=Math.ceil((box.max.z+margin)/step)*step;
  const base=-55, group=new Group(), points:Vector3[]=[];
  const loop:number[][]=[];
  for(let x=left;x<right;x+=step)loop.push([x,back]);
  for(let z=back;z<front;z+=step)loop.push([right,z]);
  for(let x=right;x>left;x-=step)loop.push([x,front]);
  for(let z=front;z>back;z-=step)loop.push([left,z]);
  const vertices:number[]=[],colors:number[]=[],indices:number[]=[];
  const snow=new Color('#dce5e5'),soil=new Color('#837c75'),stone=new Color('#665f5b'),rim=new Color('#3c4246');
  for(const [i,[x,z]] of loop.entries()){
    const top=floor(x,z),seam=-6+6*Math.sin(x*.006+z*.002);
    const layers:[number,Color][]=[[top,snow],[top-2,snow],[top-2,soil],[Math.min(top-3,seam),stone],[base+7,stone],[base+7,rim],[base,rim]];
    for(const [y,color] of layers){vertices.push(x,y,z);colors.push(color.r,color.g,color.b);}
    const n=layers.length,j=(i+1)%loop.length;
    for(let k=0;k<n-1;k++){const a=i*n+k,b=j*n+k;indices.push(a,b,a+1,b,b+1,a+1);}
  }
  for(const x of [left,right])for(const z of [back,front]){
    points.push(new Vector3(x,base,z),new Vector3(x,floor(x,z),z));
  }
  const underside=vertices.length/3;
  for(const [x,z] of [[left,back],[right,back],[right,front],[left,front]]){
    vertices.push(x,base,z);colors.push(rim.r,rim.g,rim.b);
  }
  indices.push(underside,underside+1,underside+2,underside,underside+2,underside+3);
  const g=new BufferGeometry();g.setAttribute('position',new BufferAttribute(Float32Array.from(vertices),3));
  g.setAttribute('color',new BufferAttribute(Float32Array.from(colors),3));g.setIndex(indices);g.computeVertexNormals();
  group.add(new Mesh(g,new MeshStandardMaterial({roughness:1,vertexColors:true,side:DoubleSide})));
  const planes=[new Plane(new Vector3(1,0,0),-left+.08),new Plane(new Vector3(-1,0,0),right+.08),
    new Plane(new Vector3(0,0,1),-back+.08),new Plane(new Vector3(0,0,-1),front+.08)];
  group.visible=false;
  return {group,planes,points};
}
