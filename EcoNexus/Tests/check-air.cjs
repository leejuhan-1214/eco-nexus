'use strict';
// node Tests/check-air.cjs [viewer HTML path] • uses bundled fixtures only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const readFile=f=>fs.readFileSync(f,'utf8').replace(/^\uFEFF/,'').replaceAll('\r','');
const read=f=>readFile(path.join(__dirname,'..',f));
const source=f=>read('Tools/'+f+'.js');
const simulate=Function(source('air')+'\nreturn simulateAir;')();
const eq=(a,b,tol=1e-9)=>assert(Math.abs(a-b)<=tol*Math.max(1,Math.abs(a),Math.abs(b)),a+' != '+b);
let tested=0;
function check(out){
  for(const f of [out,...out.frames]){
    eq(f.emitted,f.inAir+f.removed+f.escaped);
    assert(f.field.every(x=>x>=0&&Number.isFinite(x)));
    assert(f.mean>=0&&f.peak>=f.mean-1e-10);
  }
  tested++;return out;
}
for(const dx of [20,80]){
  const n=35,c=n>>1,k=c*n+c;
  const grid={side:n,x:0,y:0,dx,cells:Array.from({length:n*n},()=>({land_type:'urban',green_custom:1}))};
  const v={x:(c+.5)*dx,y:(c+.5)*dx,speed:9,type:0};
  const cars=[v,{...v,x:-1},{...v,x:n*dx}];
  const east={u:new Float64Array(n*n).fill(1),v:new Float64Array(n*n)};
  const west={u:new Float64Array(n*n).fill(-1),v:new Float64Array(n*n)};
  const evaluate=(options={},mode=0,env={},flow=east)=>check(simulate(grid,flow,cars,mode,env,options));
  const dry=evaluate({record:true});assert.equal(dry.cars,1);eq(dry.emitted,12*11*600);
  assert.equal(dry.frames.length,11);assert.equal(dry.frames[0].mean,0);
  eq(dry.mean,evaluate().mean);
  assert.equal(evaluate({load:0}).peak,0);
  const doubled=evaluate({load:200});eq(doubled.mean,dry.mean*2);eq(doubled.peak,dry.peak*2);
  assert(dry.field[k+1]>dry.field[k-1]);
  const reverse=evaluate({},0,{},west);
  for(let j=0;j<n;j++)for(let i=0;i<n;i++)eq(dry.field[j*n+i],reverse.field[j*n+n-i-1]);
  const still=evaluate({speed:0});eq(still.field[k-1],still.field[k+1]);eq(still.field[k+n],still.field[k-1]);
  assert(still.peak>dry.peak);
  const wet=evaluate({rain:70});
  assert(wet.mean<dry.mean&&wet.removed>dry.removed);
  const green=evaluate({},3);
  assert(green.mean<dry.mean&&green.removed>dry.removed);
  assert(evaluate({},3,{species:'shrub',height:2,density:.5}).mean>green.mean);
  const tall=evaluate({},3,{species:'pine',height:14,density:2});
  assert(tall.mean<green.mean);
  grid.buildings=[{x:v.x,y:v.y,h:15,w:18,d:12}];
  assert(evaluate({},3,{wall:1,roof:.8}).mean<green.mean);
  eq(evaluate({},0,{wall:1,roof:.8}).mean,dry.mean);
  assert(evaluate({load:10,speed:12,rain:200}).removed>0);
  assert.equal(simulate(grid,east,[],0).peak,0);
  assert.throws(()=>simulate(grid,east,cars,0,{},{load:-5}));
}
const html=process.argv[2]?readFile(process.argv[2]):read('../index.html');
const library=html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
assert.equal(require('node:crypto').createHash('sha256').update(library).digest('hex'),
  '170c6789f43217c96b3170f4b42fafe135de7f7cd48497a4218f9757ee1d49fa');
const THREE={};Function('module','exports',library)({exports:THREE},THREE);
const cells=JSON.parse(read('Content/MapData/terrain.json'));
const surface=JSON.parse(html.match(/const\s+surface\s*=\s*(\[[^;]*\]);/)[1]);
const code=['metro','atlas','coast','city','hydro','design','wind','traffic','air'].map(source).join('\n')
  .replace('/*REGION*/',read('Content/MapData/region.json'));
const init=Function('THREE','cells','surface',code+'\n'+[
  'const coast=createCoast(null),{graph,standing}=createCity(null,coast);',
  'const traffic=createTraffic(new THREE.Scene(),graph);',
  'const edge=standing.find(b=>b.x< -1800&&b.plotId>=1024+NMAP&&allowedPlots[b.plotId-1024]);',
  'for(const b of standing)if(b.plotId>=1024+NMAP&&allowedPlots[b.plotId-1024]&&Math.hypot(b.x-edge.x,b.y-edge.y)<340)userPlots[b.plotId-1024]=1;',
  'const plans=[0,1,2,3].map(mode=>({buildings:standing.filter(b=>{',
  '  const k=b.cell>=0?coreLot(b.cell):b.plotId-1024;',
  '  return mode===0||!(mode===3?userPlots[k]:atlasBase[k]?.[mode===1?"green_a":"green_b"]);',
  '})}));',
  'buildingPlans=mode=>plans[mode];',
  'return {traffic,wideData,airRunPlan};'
].join('\n'));
const {traffic,wideData,airRunPlan}=init(THREE,cells,surface);
const snapshot=traffic.snapshot();
assert.equal(snapshot.length,traffic.count);
const camera=new THREE.PerspectiveCamera(43,1.8,1.3,13000);
for(let t=0;t<18;t++)traffic.animate(.08,camera);
const vehicles=traffic.snapshot();
assert(vehicles.some((v,i)=>v.x!==snapshot[i].x||v.y!==snapshot[i].y));
for(const scope of ['city','region']){
  const grid=wideData(scope);
  const payload={grid,vehicles,options:{speed:6,direction:0,record:true},env:{species:'broadleaf',height:10,density:1}};
  const scenarios=[0,1,2,3].map(m=>check(airRunPlan(payload,m)));
  const baseline=scenarios[0];
  assert.equal(baseline.count,grid.cells.filter(c=>c.land_type==='urban').length);
  assert(baseline.cars>0&&baseline.mean>0);
  assert.equal(baseline.cars===vehicles.length,scope==='city');
  assert(baseline.mean!==scenarios[1].mean&&baseline.mean!==scenarios[2].mean);
  assert.equal(baseline.mean!==scenarios[3].mean,scope==='city');
  for(const out of scenarios)eq(out.emissionRate,baseline.emissionRate);
  console.log({scope,vehicles:baseline.cars,means:scenarios.map(r=>r.mean),peaks:scenarios.map(r=>r.peak)});
}
console.log('Air checks passed:',tested);
