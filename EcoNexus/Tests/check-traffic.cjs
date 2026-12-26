// Usage: node Tests/check-traffic.cjs [path/to/index.html]
// Only the checked library is executed from the HTML. All city and traffic
// logic comes from the working source tree. No browser or network.
const fs=require('node:fs'), assert=require('node:assert/strict'), path=require('node:path');
const readFile=n=>fs.readFileSync(n,'utf8').replace(/^\uFEFF/,'').replaceAll('\r','');
const read=n=>readFile(path.join(__dirname,'../Tools',n));
const html=readFile(process.argv[2]||path.resolve(__dirname,'../../index.html'));
const library=html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
assert(library,'Expected inline Three.js in viewer HTML');
assert.equal(require('node:crypto').createHash('sha256').update(library).digest('hex'),
  '170c6789f43217c96b3170f4b42fafe135de7f7cd48497a4218f9757ee1d49fa');
const THREE={};
new Function('module','exports',library)({exports:THREE},THREE);
const cells=JSON.parse(read('../Content/MapData/terrain.json'));
const surface=JSON.parse(html.match(/const\s+surface\s*=\s*(\[[^;]*\]);/)?.[1]||'null');
assert.equal(surface?.length,1024,'Expected 32 × 32 terrain from viewer HTML');
for(const [i,c] of cells.entries())
  assert.deepEqual(surface[i].slice(0,3),[(c.i-58)*20+10,(c.j-42)*20+10,c.elevation_m]);

// Exercise the same bridge mask, road mesh, urban lots and atlas as the
// viewer. Exit before the coast needs a canvas or the city adds trees.
function prefix(name,before){
  const src=read(name),end=src.indexOf(before);
  assert(end>0,'Missing initialization boundary in '+name+': '+before);
  return src.slice(0,end);
}
const code=[
  read('metro.js').replace('/*REGION*/',read('../Content/MapData/region.json')),
  read('atlas.js'),
  prefix('coast.js','const streets=new')+'return {ground,riverAxis,noise,cellIndex};}',
  read('roads.js'),
  prefix('city.js','const extraGreens=')+'return {graph,standing};}',
  read('hydro.js'),read('design.js'),
  'const scene=new THREE.Scene(), city=createCity(scene,createCoast());',
  'return {...city,scene,atlas:regionalCells(),urban:citywideCells()};'
].join('\n');
const {graph,scene,standing,atlas,urban}=new Function('THREE','cells','surface',code)(THREE,cells,surface);
assert.equal(atlas.length,128*128);
assert.equal(urban.length,128*128);
assert(standing.some(b=>b.cell>=0)&&standing.some(b=>b.cell<0));
const decks=scene.children.filter(m=>m.geometry?.attributes.roadData);
assert(decks.length>0,'No road geometry');
for(const deck of decks)assert(Number.isFinite(deck.geometry.boundingSphere?.radius));
console.log({roadMeshes:decks.length,buildings:standing.length});
const {nodes,edges,spans,blocks,km}=graph;
const loc=n=>[n.x.toFixed(1),n.y.toFixed(1)].join(',');

const corner=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
const crosses=(a,b,c,d)=>corner(a,b,c)*corner(a,b,d)<-1e-6&&corner(c,d,a)*corner(c,d,b)<-1e-6;
const angle=(a,b,c)=>Math.acos(Math.min(1,Math.max(-1,((b.x-a.x)*(c.x-a.x)+(b.y-a.y)*(c.y-a.y))/(Math.hypot(b.x-a.x,b.y-a.y)*Math.hypot(c.x-a.x,c.y-a.y)))))*180/Math.PI;

let bins=new Map(),collide=new Set(),minAng=180,visited=new Set(),check=[0],maxSlope=0;
 for(let i=0;i<edges.length;i++){
  const e=edges[i],n=nodes[e.a],m=nodes[e.b];
  maxSlope=Math.max(maxSlope,Math.abs(n.z-m.z)/e.len);
  for(let x=Math.floor(Math.min(n.x,m.x)/40);x<=Math.floor(Math.max(n.x,m.x)/40);x++)
   for(let y=Math.floor(Math.min(n.y,m.y)/40);y<=Math.floor(Math.max(n.y,m.y)/40);y++){
    const key=100000*x+y;
    if(!bins.has(key))bins.set(key,[]);
    const list=bins.get(key);
    for(let j of list) {
      const q=edges[j];
      if(crosses(n,m,nodes[q.a],nodes[q.b]))collide.add(i+','+j+' '+loc(n)+' '+loc(nodes[q.a]));
    }
    list.push(i);
   }
 }
 while(check.length){
   const i=check.pop();if(visited.has(i))continue;
   visited.add(i);
   const n=nodes[i];
   check.push(...n.arms);
   for(let a of n.arms)for(let b of n.arms)if(a!==b)minAng=Math.min(minAng,angle(n,nodes[a],nodes[b]));
 }
 console.log({km,n:nodes.length,e:edges.length,visited:visited.size,blocks:blocks.length,spans:spans.length,collide:[...collide].slice(0,18),minAng,maxSlope});
assert.equal(visited.size,nodes.length);
assert.equal(collide.size,0);
assert(maxSlope<.07601);
const traffic=read('traffic.js').replace(/return\s*\{\s*group,\s*animate,\s*follow,/,
  'return {cars,lanes,widths,group,animate,follow,');
const t=new Function('THREE','graph',traffic+'\nreturn createTraffic(new THREE.Scene(),graph);')(THREE,graph);
assert(t.cars?.length>0&&t.cars.length===t.count,'Expected a populated fleet');

const camera=new THREE.PerspectiveCamera(43,1.8,1.3,13000);
camera.position.set(345,24,-268);camera.lookAt(310,15,-275);
function overlap(a,b){
  const x=b.x-a.x,y=b.y-a.y;
  if(Math.abs(x)>10||Math.abs(y)>10||Math.abs(a.z-b.z)>2.3)return false;
  const c=Math.abs(a.dx*b.dx+a.dy*b.dy),s=Math.abs(a.dy*b.dx-a.dx*b.dy);
  const h=a.length/2,g=b.length/2,w=t.widths[a.type]/2,v=t.widths[b.type]/2;
  return Math.abs(x*a.dx+y*a.dy)<h+g*c+v*s-.08&&Math.abs(x*a.dy-y*a.dx)<w+g*s+v*c-.08&&
    Math.abs(x*b.dx+y*b.dy)<g+h*c+w*s-.08&&Math.abs(x*b.dy-y*b.dx)<v+h*s+w*c-.08;
}

function conflicts(){
  let count=0;
  const index=new Map();
  for(const a of t.cars){
    const k=Math.floor(a.x/11)*20000+Math.floor(a.y/11);
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
      const list=index.get(k+i*20000+j);
      if(list)for(const b of list)if(overlap(a,b))count++;
    }
    if(!index.has(k))index.set(k,[]);
    index.get(k).push(a);
  }
  return count;
}
let collisions=0,distance=0;
const initial=t.follow();
t.animate(0,camera,true);
assert.deepEqual(t.follow(),initial,'Pausing must preserve the tracked car');
for(let s=0;s<240;s++){
  for(let frame=0;frame<15;frame++){
    const a=t.follow();
    t.animate(1/15,camera);
    const b=t.follow();
    distance+=Math.hypot(a.x-b.x,a.y-b.y);
  }
  collisions+=conflicts();
}
console.log({fleet:t.count,collisions,distance});
assert.equal(collisions,0);
assert(distance>300);
const depths=new Float32Array(1024).fill(.25);
for(let j=0;j<100;j++)t.animate(.08,camera,false,depths);
const local=t.cars.filter(v=>v.x>1&&v.x<639&&v.y>1&&v.y<639&&
  !v.lane.arm.road.bridge&&!v.lane.arm.road.overChannel);
const stopped=local.filter(v=>v.speed<.01);
console.log({surfaceCars:local.length, stopped:stopped.length});
assert(local.length>0);
// A moving vehicle can arrive from a bridge after the flood starts.
const entering=local.filter(v=>v.speed>=.01);
for(let j=0;j<100;j++)t.animate(.08,camera,false,depths);
const stoppedLater=local.filter(v=>v.speed<.01);
console.log({brakingAt8s:entering.length,stoppedAt16s:stoppedLater.length});
assert.equal(stoppedLater.length,local.length);
for(let j=0;j<100;j++)t.animate(.08,camera,true,null);
const restarted=local.filter(v=>v.speed>.1).length;
console.log({movingAfterDrying:restarted});
assert(restarted>0,'Vehicles should move again after water clears');


const ocean=new Function('THREE','cells','surface',
  read('metro.js').replace('/*REGION*/',read('../Content/MapData/region.json'))+'\n'+
  prefix('coast.js','const streets=new')+'return {ground,noise};}\nreturn createCoast();')(THREE,cells,surface);
ocean.uniforms={uFerry:{value:new THREE.Vector4()},uNoise:{value:null}};
const marine=new Function('THREE',read('marine.js').replace('return {group,animate,follow:', 'return {fleet,group,animate,follow:')+'\nreturn createMarine;')(THREE)(new THREE.Scene(),ocean,graph);
assert(marine.count>=4&&marine.paths.length>=2);
let travelled=0,minDepth=Infinity;
for(const {path,size,speed,phase,dir} of marine.fleet){
  for(let i=0;i<512;i++){
    const {x,y}=path.sample(path.total*i/512,dir);
    const depth=-ocean.ground(x,y);
    minDepth=Math.min(minDepth,depth);
    assert(depth>0,'Vessel track must stay on water');
  }
}
for(let s=1;s<=600;s++){
  const p=marine.follow();
  marine.animate(s);
  const q=marine.follow(),dist=Math.hypot(q.x-p.x,q.y-p.y);
  assert(dist>.97*p.speed&&dist<1.01*p.speed);
  travelled+=dist;
}
console.log({ships:marine.count,routes:marine.paths.length,minDepth,travelled});
const walkers=new Function('THREE',read('people.js')+'\nreturn createPedestrians;')(THREE)(new THREE.Scene(),graph,t);
camera.position.set(410,17,-230);camera.lookAt(410,8,-270);
let peak=0,waiting=0;
for(let step=0;step<15*42;step++){
  t.animate(1/15,camera);
  walkers.animate(1/15,camera);
  const {open,crossing,waiting:pending}=walkers.stats;
  if(crossing)assert(open>0,'Walking while pedestrian light is closed');
  peak=Math.max(peak,crossing);
  waiting=Math.max(waiting,pending);
}
console.log({peak,waiting,completed:walkers.stats.crossed});
assert(walkers.stats.crossed>0&&waiting>0&&peak>0);
