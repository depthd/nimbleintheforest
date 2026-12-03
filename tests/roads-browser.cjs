// Run with CHROMIUM_PATH if using system Chromium. Only the initial viewpoint is preset.
// All subsequent movement uses the ordinary player's forward input and Rapier controller.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const out = process.argv[2] || path.join(__dirname, '../test-results/roads');
const root = path.join(__dirname, '..');
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const key = p => p.x + ',' + p.z;

function chooseWalk(network, start) {
  const edges = new Map();
  const join = (a, b) => {
    if (!edges.has(key(a))) edges.set(key(a), []);
    edges.get(key(a)).push(b);
  };
  for (const road of network.roads) {
    road.points.slice(1).forEach((b, i) => {
      const a = road.points[i];
      join(a, b);
      join(b, a);
    });
  }
  for (const { a, b } of network.crossings || []) {
    join(a,b);
    join(b,a);
  }
  const branches = network.roads.filter(r => r.kind === 'branch' && edges.get(key(r.points[0])).length >= 3);
  branches.sort((a,b) => distance(start,a.points[0]) - distance(start,b.points[0]));
  const branch = branches[0];
  assert.ok(branch, 'the preview seed needs a fork');
  const fork = branch.points[0];
  assert.ok(distance(start,fork) <= 18, 'the initial viewpoint must approach the fork');

  // If the fork-to-place path includes another fork or a bridge, choose the nearest
  // reachable destination on this side. Other exits from the initial fork are excluded.
  const second = branch.points[1], queue = [{point:second, path:[fork,second], meters:distance(fork,second)}];
  const visited = new Set([key(fork)]);
  while (queue.length) {
    queue.sort((a,b) => b.meters-a.meters);
    const current = queue.pop(), id = key(current.point);
    if (visited.has(id)) continue;
    visited.add(id);
    const goal = network.destinations.find(d => distance(d,current.point)<.05);
    if (goal) return { points:current.path, goal, fork, meters:current.meters };
    for (const point of edges.get(id) || []) if (!visited.has(key(point))) {
      queue.push({point,path:[...current.path,point],meters:current.meters+distance(current.point,point)});
    }
  }
  throw Error('preview branch has no reachable destination');
}

(async () => {
  fs.mkdirSync(out, {recursive:true});
  const {createServer} = await import('vite');
  const server = await createServer({root,server:{host:'127.0.0.1',port:0,hmr:false},logLevel:'error'});
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({
      executablePath:process.env.CHROMIUM_PATH || undefined,
      args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']
    });
    const page = await browser.newPage({viewport:{width:1000,height:620}});
    const errors = [];
    page.on('pageerror', e=>errors.push(e.message));
    page.on('console', message=>{
      if (message.type()==='error' && !message.location().url?.endsWith('/favicon.ico')) errors.push(message.text());
    });
    await page.goto(server.resolvedUrls.local[0]+'?roads=1&test=1&seed=7&size=1536', {waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.__game?.G.snow || document.querySelector('#loading pre'), null, {timeout:240000});
    const failure = await page.locator('#loading pre').allTextContents();
    assert.deepEqual(failure,[]);
    const snapshot = await page.evaluate(()=>{
      const g = window.__game, {G} = g;
      g.setManualStepping(true);
      G.input.enabled=true;
      g.steps(10);
      return {network:G.region.roadNetwork,start:{x:G.player.pos.x,z:G.player.pos.z,y:G.player.pos.y,yaw:G.player.yaw,pitch:G.player.pitch}};
    });
    const walk = chooseWalk(snapshot.network,snapshot.start);
    console.log('Road walk', JSON.stringify({start:snapshot.start,fork:walk.fork,goal:walk.goal,meters:walk.meters}));
    const capture = async name => {
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
      await page.screenshot({path:path.join(out,name+'.jpg'),quality:88,timeout:180000});
    };
    await capture('01-fork');
    const initialWeather = await page.evaluate(()=>{
      const {G} = window.__game;
      const initial = {time:G.time,weather:G.weather.type,lock:G.settings.weatherLock};
      G.time = Math.floor(G.time/86400)*86400+16*3600;
      G.settings.weatherLock='snow';
      G.weather.setType('snow',true);
      G.weather.update(0,.1);
      G.sky.update();
      return initial;
    });
    await capture('01-fork-snow');
    await page.evaluate(({time,weather,lock})=>{
      const {G}=window.__game;
      G.time=time;
      G.settings.weatherLock=lock;
      G.weather.setType(weather,true);
      G.weather.update(0,.1);
      G.sky.update();
    },initialWeather);
    // Aim every few physics ticks. Stream terrain and solid scenery as the ordinary
    // render loop does, even while the deterministic test runs faster than rendering.
    const step = async target => page.evaluate(({target})=>{
      const g = window.__game, {G} = g, player=G.player;
      G.input.keys.add('KeyW');
      let lastDistance = Infinity, stalled = 0;
      let traveled=0,samples=0;
      const stopped = () => ({pos:{x:player.pos.x,y:player.pos.y,z:player.pos.z},traveled,samples});
      try {
        for (let i=0;i<1500;i++) {
          const dx=target.x-player.pos.x, dz=target.z-player.pos.z, remaining=Math.hypot(dx,dz);
          if (remaining<.6) return {...stopped(),reached:true};
          if (!Number.isFinite(remaining) || stalled>22) return {...stopped(),reached:false,remaining};
          player.yaw=Math.atan2(-dx,-dz);
          const ahead=Math.min(6,remaining), x=player.pos.x+dx*ahead/remaining,z=player.pos.z+dz*ahead/remaining;
          player.pitch=Math.max(-.2,Math.min(.14,Math.atan2(G.terrain.heightAt(x,z)-player.pos.y,Math.max(4,ahead))-.065));
          const before=player.pos.clone();
          g.steps(6);
          traveled+=Math.hypot(player.pos.x-before.x,player.pos.z-before.z);
          samples++;
          stalled=remaining>=lastDistance-.012?stalled+1:0;
          lastDistance=remaining;
          if (!(i%8)) {
            G.terrain.update(player.eyePos);
            G.cliffs?.update(player.eyePos,player.pos);
            G.forest.update(player.pos);
            G.lake.stream(player.pos);
          }
        }
        return {...stopped(),reached:false};
      } finally { G.input.keys.delete('KeyW'); }
    },{target});
    let traveled=0;
    const route=walk.points.slice();
    const approach=route.at(-2), distanceToGoal=distance(approach,walk.goal);
    if (distanceToGoal>12) {
      const t=10/distanceToGoal;
      route.splice(-1,0,{x:walk.goal.x+(approach.x-walk.goal.x)*t,z:walk.goal.z+(approach.z-walk.goal.z)*t});
    }
    let tookTurn=false;
    for (const [i,point] of route.entries()) {
      const result=await step(point);
      traveled+=result.traveled;
      if (!result.reached) {
        await capture('failed-walk');
        throw Error('Player blocked on road '+JSON.stringify({point,i,result}));
      }
      if (!tookTurn && i>0 && traveled>20 && i<route.length-2) {
        await capture('02-road');
        tookTurn=true;
      }
      if (i===route.length-2) await capture('03-approach');
    }
    const arrival=await page.evaluate(()=>{
      const {G} = window.__game, p=G.player.pos;
      const sites=[...G.region.places.filter(site=>['hut','leanto','fishing','station','logging'].includes(site.kind)),G.region.sites.house,G.region.sites.tower].filter(Boolean).sort((a,b)=>Math.hypot(a.x-p.x,a.z-p.z)-Math.hypot(b.x-p.x,b.z-p.z));
      const site=sites[0], height=G.terrain.heightAt(site.x,site.z)+1.5;
      window.__game.lookAt(site.x,height,site.z);
      return {place:site.kind||'landmark',meters:Math.hypot(site.x-p.x,site.z-p.z),pos:{x:p.x,y:p.y,z:p.z}};
    });
    assert.ok(arrival.meters<12,'road must end beside an actual place: '+JSON.stringify(arrival));
    assert.ok(traveled>20);
    await capture('04-arrival');
    assert.deepEqual(errors,[]);
    const report={seed:7,size:1536,start:snapshot.start,fork:walk.fork,destination:walk.goal,arrival,walkedMeters:Math.round(traveled)};
    fs.writeFileSync(path.join(out,'walk.json'),JSON.stringify(report,null,2));
    console.log('PASS road fork to destination',JSON.stringify(report));
  } finally {
    await browser?.close();
    await server.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
