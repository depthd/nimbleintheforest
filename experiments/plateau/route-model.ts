import { type Group, type Material, Mesh, PerspectiveCamera, Vector3 } from 'three';
import { type Tier } from './mountain-tiers';
import { metres } from './range-bridge';

export interface CrossingPath {
  route: Vector3[];
  lower: Vector3;
  upper: Vector3;
}
export interface CrossingPaths {
  rope?: CrossingPath;
  cave?: CrossingPath;
  bridge?: CrossingPath;
}
type ModelTrack = {
  label: string;
  view: string;
  points: Vector3[];
  stops: {index:number; name:string}[];
  underground?: boolean;
};

function walkingTrack(tier: Tier): ModelTrack {
  const shape=tier.passage!;
  const stations=shape.stations;
  const stops=[[stations.apron,'Вход'],[stations.throat,'Сужение'],[stations.pocket,'Полка'],
    [stations.climb,'Подъём'],[stations.plateau,'Выход']] as const;
  const xs=new Set<number>(stops.map(([x])=>x));
  for(let x=stations.apron;x<stations.plateau;x+=1)xs.add(x);
  const samples=[...xs].sort((a,b)=>a-b);
  const c=Math.cos(tier.yaw), s=Math.sin(tier.yaw);
  const points=samples.map(x=>{
    const route=shape.route(x), dx=x*tier.width, dz=route.z*(tier.depth??tier.width);
    return new Vector3(tier.x+dx*c+dz*s,tier.y+route.y*tier.rise,tier.z+dz*c-dx*s);
  });
  return {label:'Пешком',view:'ascent',points,stops:stops.map(([x,name])=>({name,index:samples.indexOf(x)}))};
}
function distanceTable(points:Vector3[]) {
  const values=[0];
  for(let i=1;i<points.length;i++)values.push(values[i-1]+points[i].distanceTo(points[i-1])*metres);
  return values;
}
function drawProfile(canvas:HTMLCanvasElement, track:ModelTrack, distance:number[]) {
  const ctx=canvas.getContext('2d')!, w=canvas.width, h=canvas.height;
  ctx.clearRect(0,0,w,h);
  const ys=track.points.map(p=>p.y*metres);
  const low=Math.min(...ys), high=Math.max(...ys);
  const x=(i:number)=>7+(w-14)*distance[i]/Math.max(distance[distance.length-1],1e-6);
  const y=(i:number)=>h-6-(h-14)*(ys[i]-low)/Math.max(high-low,1.5);
  ctx.beginPath();ys.forEach((v,i)=>i===0?ctx.moveTo(x(i),y(i)):ctx.lineTo(x(i),y(i)));
  ctx.strokeStyle='#e49b62';ctx.lineWidth=2.2;ctx.stroke();
  ctx.lineTo(x(ys.length-1),h);ctx.lineTo(x(0),h);ctx.closePath();
  ctx.fillStyle='#e49b6220';ctx.fill();
  for(const stop of track.stops){ctx.beginPath();ctx.arc(x(stop.index),y(stop.index),3.1,0,Math.PI*2);ctx.fillStyle='#ffddb7';ctx.fill();}
}

// Five-metre contours follow the rendered terrain, including tilted cut banks.
export function terrainContours(groups:Group[]) {
  const active={value:0}, seen=new Set<Material>();
  for(const group of groups)group.traverse(o=>{
    if(!(o instanceof Mesh) || o.name==='horizon')return;
    const materials:Material[]=Array.isArray(o.material)?o.material:[o.material];
    for(const material of materials){
      if(seen.has(material))continue;
      seen.add(material);
      const compile=material.onBeforeCompile, key=material.customProgramCacheKey();
      material.onBeforeCompile=function(shader,renderer){
        compile.call(this,shader,renderer);
        shader.uniforms.uRouteContours=active;
        shader.vertexShader='varying float vRouteElevation;\n'+shader.vertexShader.replace(
          '#include <worldpos_vertex>','#include <worldpos_vertex>\nvRouteElevation=(modelMatrix * vec4(transformed,1.0)).y * 0.17;');
        shader.fragmentShader='varying float vRouteElevation; uniform float uRouteContours;\n'+shader.fragmentShader.replace(
          '#include <opaque_fragment>',`if(uRouteContours>0.5){
            float band = vRouteElevation/5.0;
            float fw=max(fwidth(band),0.00001);
            float line=1.0-smoothstep(0.18,1.08,abs(fract(band+0.5)-0.5)/fw);
            float slope=smoothstep(0.0015,0.022,fw);
            vec3 tint=mix(vec3(.67,.77,.88),vec3(.98,.94,.87),clamp(vRouteElevation/48.0,0.0,1.0));
            outgoingLight*=tint*(1.0-.44*line*slope);
          }
          #include <opaque_fragment>`);
      };
      material.customProgramCacheKey=()=>key+'-route-contours';
      material.needsUpdate=true;
    }
  });
  return active;
}
// The same route coordinates drive both the perspective overlay and its elevation profile.
export function routeModel(tier:Tier, crossings:CrossingPaths, camera:PerspectiveCamera,
    changeAngle:(top:boolean, track:Vector3[])=>void, start:(view:string)=>void) {
  const tracks:ModelTrack[]=[walkingTrack(tier)];
  for(const [key,label,view] of [['rope','Канат','rope'],['bridge','Мост','bridge'],['cave','Пещера','entrance']] as const){
    const points=crossings[key]?.route;
    if(!points || points.length<2)continue;
    tracks.push({label,view,points,underground:key==='cave',stops:[{name:'Вход',index:0},{name:'Выход',index:points.length-1}]});
  }
  const screen=document.createElement('canvas');
  screen.className='route-ink';screen.setAttribute('aria-hidden','true');
  const panel=document.createElement('section');
  panel.className='route-panel';panel.setAttribute('aria-label','Макет маршрута');
  panel.innerHTML='<header><strong>Макет маршрута</strong><button type="button" class="plan-angle">Вид сверху</button></header><div class="route-tabs" role="group" aria-label="Маршрут"></div><div class="route-stops"></div><canvas class="profile" width="640" height="70" aria-label="Профиль высоты вдоль маршрута"></canvas><footer><span></span><button type="button" class="route-play">Ко входу ↗</button></footer>';
  document.body.append(screen,panel);
  const tabs=panel.querySelector<HTMLElement>('.route-tabs')!;
  const stops=panel.querySelector<HTMLElement>('.route-stops')!;
  const angle=panel.querySelector<HTMLButtonElement>('.plan-angle')!;
  const ctx=screen.getContext('2d')!;
  let selected=0, visible=false, overhead=false;
  screen.hidden=panel.hidden=true;
  const projection=new Vector3();
  function draw(){
    if(!visible)return;
    const w=innerWidth,h=innerHeight;
    if(screen.width!==w)screen.width=w;
    if(screen.height!==h)screen.height=h;
    ctx.clearRect(0,0,w,h);
    const track=tracks[selected];
    const project=(point:Vector3)=>{
      projection.copy(point).project(camera);
      return {x:(projection.x+1)*w/2,y:(1-projection.y)*h/2,inside:projection.z>-1 && projection.z<1};
    };
    const projected=track.points.map(project);
    ctx.beginPath();let drawing=false;
    for(const p of projected){
      if(!p.inside){drawing=false;continue;}
      if(drawing)ctx.lineTo(p.x,p.y);else ctx.moveTo(p.x,p.y);
      drawing=true;
    }
    ctx.lineJoin=ctx.lineCap='round';
    ctx.setLineDash(track.underground?[6,6]:[]);
    ctx.strokeStyle='rgba(25,27,42,.86)';ctx.lineWidth=5;ctx.stroke();
    ctx.strokeStyle='#ffac70';ctx.lineWidth=2.5;ctx.stroke();ctx.setLineDash([]);
    for(const [i,stop] of track.stops.entries()){
      const p=projected[stop.index];
      if(!p.inside)continue;
      ctx.beginPath();ctx.arc(p.x,p.y,9,0,Math.PI*2);ctx.fillStyle='#252638';ctx.fill();
      ctx.strokeStyle='#ffd2aa';ctx.lineWidth=1.6;ctx.stroke();
      ctx.font='bold 11px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#fff4e6';ctx.fillText(String(i+1),p.x,p.y+.5);
    }
  }
  function select(index:number){
    selected=index;
    const track=tracks[selected], distance=distanceTable(track.points);
    Array.from(tabs.children).forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)));
    stops.replaceChildren(...track.stops.map((s,i)=>{
      const tag=document.createElement('span');tag.textContent=(i+1)+' '+s.name;return tag;
    }));
    const rise=(track.points[track.points.length-1].y-track.points[0].y)*metres;
    panel.querySelector('footer span')!.textContent=Math.round(distance[distance.length-1])+' м · перепад '+(rise>=0?'+':'')+rise.toFixed(1).replace('.',',')+' м';
    drawProfile(panel.querySelector('.profile')!,track,distance);
    if(visible)changeAngle(overhead,track.points);
    draw();
  }
  tracks.forEach((track,i)=>{
    const b=document.createElement('button');b.type='button';b.textContent=track.label;b.onclick=()=>select(i);tabs.append(b);
  });
  angle.onclick=()=>{overhead=!overhead;changeAngle(overhead,tracks[selected].points);angle.textContent=overhead?'Объёмный вид':'Вид сверху';draw();};
  panel.querySelector<HTMLButtonElement>('.route-play')!.onclick=()=>start(tracks[selected].view);
  select(0);
  return {draw, setVisible(value:boolean){
    if(visible===value)return;
    visible=value;screen.hidden=panel.hidden=!value;
    if(value)draw();
  }};
}
