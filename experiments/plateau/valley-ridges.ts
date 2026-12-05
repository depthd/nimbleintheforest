import { BufferAttribute, BufferGeometry, Color, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { Simplex2, smoothstep } from '../../src/core/rng';
import type { Tier } from './mountain-tiers';
import { stream } from './range-seed';

// Two watersheds enclose the playable valley. Their height samples are also
// the walking floor if the player leaves the main massif and crosses the valley.
export function valleyRidges(tiers: Tier[]) {
  const rng = stream('outer watersheds'), noise = new Simplex2(rng.next);
  const protectedRadius = Math.max(...tiers.map(t =>
    Math.hypot(t.x,t.z) + 360 * Math.max(t.width,t.depth ?? t.width))) + 180;
  const crests = [0,1].map(layer => {
    const peaks = Array.from({length:layer ? 17 : 11}, (_,i) => ({
      bearing:(i+rng.float(-.31,.31))*Math.PI*2/(layer ? 17 : 11),
      spread:rng.float(.12,.31), lift:rng.float(.49,1.24),
    }));
    return (x:number,z:number,r:number) => {
      const a = Math.atan2(z,x);
      let peak = 0;
      for (const p of peaks) {
        const d = Math.acos(Math.max(-1,Math.min(1,Math.cos(a-p.bearing))));
        peak = Math.max(peak,p.lift*(1-smoothstep(.03,p.spread,d)));
      }
      const radius = protectedRadius + (layer ? 2360 : 940) + 222*noise.noise(x/r*3+layer*7,z/r*3);
      const flank = Math.max(0,1-Math.abs(r-radius)/(layer ? 1000 : 760));
      const folds = noise.noise(x/390,z/390)*.15 + noise.noise(x/165,z/165)*.04;
      return Math.max(0,flank*(layer ? 780 : 480)*(.25+peak+folds));
    };
  });
  const cell = 48, edge = Math.ceil((protectedRadius+4100)/cell)*cell;
  const n = 2*edge/cell, stride = n+1;
  const heights = new Float32Array(stride*stride);
  const vertices:number[] = [], colors:number[] = [], indices:number[] = [], normal = new Vector3();
  const snow = new Color('#dae4ea'), rock = new Color('#6d7689'), tint = new Color();
  const height = (x:number,z:number) => {
    const r = Math.hypot(x,z);
    if (r <= protectedRadius) return 0;
    return Math.max(...crests.map(f => f(x,z,r))) * smoothstep(protectedRadius,protectedRadius+410,r);
  };
  for (let j=0;j<=n;j++) for(let i=0;i<=n;i++) heights[i+j*stride]=height(i*cell-edge,j*cell-edge);
  for(let j=0;j<=n;j++) for(let i=0;i<=n;i++) {
    const k=j*stride+i,x=i*cell-edge,z=j*cell-edge;
    const h=(dx:number,dz:number)=>heights[(Math.min(n,Math.max(0,j+dz)))*stride+Math.min(n,Math.max(0,i+dx))];
    normal.set(h(-1,0)-h(1,0),2*cell,h(0,-1)-h(0,1)).normalize();
    const grain=noise.noise(x/295,z/295);
    const cover=smoothstep(.57,.84,normal.y+normal.x*.22+grain*.12);
    tint.copy(rock).lerp(snow,cover).multiplyScalar(.95+.05*grain);
    vertices.push(x,heights[k]-.15,z);colors.push(tint.r,tint.g,tint.b);
  }
  for(let j=0;j<n;j++) for(let i=0;i<n;i++) {
    const k=j*stride+i;
    if(heights[k]+heights[k+1]+heights[k+stride]+heights[k+stride+1]>0)
      indices.push(k,k+stride,k+1,k+1,k+stride,k+stride+1);
  }
  const g=new BufferGeometry();
  g.setIndex(indices);
  g.setAttribute('position',new BufferAttribute(Float32Array.from(vertices),3));
  g.setAttribute('color',new BufferAttribute(Float32Array.from(colors),3));
  g.computeVertexNormals();
  const mesh=new Mesh(g,new MeshStandardMaterial({vertexColors:true,roughness:1}));
  mesh.name='valley-watersheds';
  function floor(x:number,z:number) {
    const u=(x+edge)/cell,v=(z+edge)/cell,i=Math.floor(u),j=Math.floor(v);
    if(i<0||j<0||i>=n||j>=n)return 0;
    const dx=u-i,dz=v-j,k=i+j*stride;
    const h=dx+dz<=1?heights[k]*(1-dx-dz)+heights[k+1]*dx+heights[k+stride]*dz:
      heights[k+1]*(1-dz)+heights[k+stride]*(1-dx)+heights[k+stride+1]*(dx+dz-1);
    return Math.max(0,h-.15);
  }
  return {mesh,floor};
}
