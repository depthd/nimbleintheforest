import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from 'three';
import { Rng } from '../../src/core/rng';

// Each texel is a patch of pigment. Coarse fields group the rust into veins,
// and a finer broken edge leaves unpainted areas across an individual joint.
export function mineralPaint(seed:number) {
  const n=128, rng=new Rng(seed ^ 0x67b91);
  const fields=[4,9,19,37].map(size=>{
    const grid=Float32Array.from({length:size*size},()=>rng.next());
    return (x:number,y:number)=>{
      const u=(x/n*size+size*4)%size,v=(y/n*size+size*4)%size,i=Math.floor(u),j=Math.floor(v),a=u-i,b=v-j;
      const at=(p:number,q:number)=>grid[(q%size)*size+p%size];
      return (1-b)*(at(i,j)*(1-a)+at(i+1,j)*a)+b*(at(i,j+1)*(1-a)+at(i+1,j+1)*a);
    };
  });
  const data=new Uint8Array(n*n*4);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const bend=18*fields[0](x+27,y-19);
    const broad=fields[0](x+bend,y), mid=fields[1](x+8,y+bend);
    const chips=fields[2](x+3,y-2), fleck=fields[3](x,y);
    const rust=.32*broad+.24*mid+.22*chips+.12*fleck+.1*rng.next();
    const mask=Math.max(0,Math.min(1,(rust-.50)*7));
    const grain=Math.round((.45*mid+.35*chips+.2*fleck)*9)/9;
    const k=4*(y*n+x);
    data[k]=Math.round(255*mask);data[k+1]=grain*255;data[k+2]=broad*255;data[k+3]=255;
  }
  const tex=new DataTexture(data,n,n);tex.wrapS=tex.wrapT=RepeatWrapping;
  tex.magFilter=LinearFilter;tex.minFilter=LinearMipmapLinearFilter;tex.generateMipmaps=true;tex.needsUpdate=true;return tex;
}

export const rockPigment = `
  vec3 weatheredFace(vec3 p, vec3 n) {
    vec3 blend = pow(abs(n),vec3(3.));
    blend /= max(.001,blend.x+blend.y+blend.z);
    vec2 bedding=vec2(dot(p.xz,vec2(.79,-.61)),p.y+.24*p.x+.13*p.z);
    float fold=texture2D(uNoise,p.xz*.0014+p.y*.0003).r;
    vec2 wash=bedding*vec2(.0018,.0032)+fold*.13;
    vec2 stain=texture2D(uPaint,wash).rb;
    vec3 uv=p*.009;
    float chips=dot(blend,vec3(texture2D(uPaint,uv.yz).g,texture2D(uPaint,uv.xz).g,texture2D(uPaint,uv.xy).g));
    float vein=texture2D(uNoise,wash*vec2(.9,2.4)).a;
    float oxide=smoothstep(.22,.79,stain.r*.60+stain.g*.25+vein*.22);
    vec3 slate=mix(vec3(.066,.080,.110),vec3(.143,.148,.165),stain.g);
    vec3 rust=mix(vec3(.19,.132,.105),vec3(.28,.183,.127),chips);
    float cleave=texture2D(uNoise,bedding*vec2(.004,.0015)+vec2(vein*.065,fold*.08)).g;
    float joint=1.-smoothstep(.012,.053,abs(cleave-.56));
    float fractured=smoothstep(.37,.69,stain.g*.64+chips*.36);
    vec3 col=mix(slate,rust,oxide)*(.78+.36*chips);
    col*=1.-.25*joint*fractured;
    col+=vec3(.045,.054,.062)*smoothstep(.64,.85,chips)*(.40+.60*stain.g);
    return col;
  }`;
