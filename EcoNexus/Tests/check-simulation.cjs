'use strict';
// node Tests/check-simulation.cjs [viewer HTML path] • uses bundled fixtures only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const readFile=f=>fs.readFileSync(f,'utf8').replace(/^\uFEFF/,'').replaceAll('\r','');
const read=f=>readFile(path.join(__dirname,'..',f));
const source=f=>read('Tools/'+f+'.js');
const html=process.argv[2]?readFile(process.argv[2]):read('../index.html');
const library=html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
assert.equal(require('node:crypto').createHash('sha256').update(library).digest('hex'),
  '170c6789f43217c96b3170f4b42fafe135de7f7cd48497a4218f9757ee1d49fa');
const THREE={};Function('module','exports',library)({exports:THREE},THREE);
const cells=JSON.parse(read('Content/MapData/terrain.json'));
const surface=JSON.parse(html.match(/const\s+surface\s*=\s*(\[[^;]*\]);/)[1]);
const code=['metro','atlas','coast','city','hydro','design','wind','traffic','air','environment','climate','region','planner'].map(source).join('\n')
  .replace('/*REGION*/',read('Content/MapData/region.json'));
const init=Function('THREE','cells','surface',code+'\n'+[
  'const coast=createCoast(null),{graph,standing}=createCity(null,coast);',
  'const traffic=createTraffic(new THREE.Scene(),graph);',
  "const city={windPlan:()=>({buildings:standing})};",
  "  const plots=Array(userPlots.length).fill(null);\n  for(let i=0;i<wideLots.length;i++)for(const k of wideLots[i])if(allowedPlots[k])\n    plots[k]={i,area:plotArea(k),z:atlasBase[k].elevation_m};\n  const buildings=city.windPlan(0).buildings.map(({x,y,w,d,h,angle,cell,plotId,base})=>\n    ({x,y,w,d,h,angle,base,i:gridIndex(x,y,'city'),lot:cell>=0?coreLot(cell):plotId===undefined?-1:plotId-1024}));\n  const grid={...atlasScopes.city,cells:citywideCells()};\n",
  "const weather={rate:120,minutes:30,clogging:0,drainage:100,evaporation:0,greenEffect:'both',boundary:'open',heatMinutes:180,moisture:70,bearing:0,speed:6,load:100},limits={goal:'balanced',budget:8e9,max:50,area:200000,ground:5,demolition:5000,top:12,face:15};",
  'return {payload:{plots,grid,buildings,weather,limits,env:envSettings(),vehicles:traffic.snapshot(),manual:[]},citywideCells,userPlots,createHydroModel,lotBuildings};'
].join('\n'));
const {payload,citywideCells,userPlots,createHydroModel,lotBuildings}=init(THREE,cells,surface);

// This input is the archived handoff from the earlier 7.99bn KRW trial.
const previous=JSON.parse(read('Tests/plan-799.json'));
const messages=[];
const run=Function('postMessage',code+'\nreturn runGreen;')(message=>messages.push(structuredClone(message)));
const plans=[],trials={2:[],3:[],4:[]};
const level=.05;
function independent(p){
  userPlots.fill(0);
  for(const k of p.ids)userPlots[k]=1;
  const map=citywideCells(),m=createHydroModel(map,3,{dx:80,planting:payload.env});
  let peakArea=0,peakMinute=0,maxWater=0,areaMinutes=0,residual=0;
  let h;
  for(let t=1;t<=60;t++){
    m.step(60,t<=30?120:0);
    const stat=m.metrics();
    let area=0,water=0;
    for(let i=0;i<map.length;i++)if(map[i].land_type==='urban'){
      if(m.depth[i]>=level)area+=6400;
      water+=m.depth[i]*6400;
    }
    assert.equal(area,p.curve[t-1]);
    if(area>peakArea){peakArea=area;peakMinute=t;}
    if(t===plans[0].peakMinute)h=m.depth.slice();
    areaMinutes+=area;maxWater=Math.max(maxWater,water);
    residual=Math.max(residual,Math.abs(stat.residual));
  }
  assert.equal(p.peakArea,peakArea);
  assert.equal(p.peakMinute,peakMinute);
  assert.equal(p.areaMinutes,areaMinutes);
  assert(Math.abs(p.urbanWater-maxWater)<1e-5);
  assert(residual<1e-5);
  assert.equal(p.count,p.ids.reduce((n,k)=>n+lotBuildings[k],0));
  assert.equal(m.greenArea,p.area);
  console.log('check',p.label||'reference',peakArea,peakMinute,maxWater,residual,'2s peak',m.peakUrbanArea);
  return h;
}
async function test(){
  payload.parallel=false;payload.limits.goal='water';payload.limits.rounds=8;payload.limits.unlimited=true;
  payload.weather.threshold=5;payload.manual=previous;
  await run({data:payload});
  for(const msg of messages){
    if(msg.error)throw Error(msg.error);
    if(msg.plans)plans[0]=msg.plans[0];
    if(msg.result)plans[msg.index]=msg.result;
    if(msg.trial)trials[msg.indexOfTrial].push(msg.trial);
  }
  assert(messages.at(-1).done&&messages.at(-1).computed>=12);
  assert.equal(plans[0].peakArea,171*6400);
  assert.equal(plans[1].cost,7990000000);
  assert.equal(plans[1].peakArea,plans[0].peakArea);
  assert.deepEqual(plans[1].saved,[6081]);assert.deepEqual(plans[1].added,[7104]);
  for(const i of [2,3,4]){
    const all=trials[i],L=payload.limits;
    assert(all.length>=8&&all.some(p=>p.ids.length===0));
    const best=all.slice().sort((a,b)=>a.peakArea-b.peakArea||a.areaMinutes-b.areaMinutes||a.urbanWater-b.urbanWater||a.peakLand-b.peakLand||a.cost-b.cost)[0];
    assert.equal(plans[i].serial,best.serial);
    for(const p of all){
      assert.equal(p.ids.length,new Set(p.ids).size);
      if(i!==4)assert(p.count<=L.max&&p.area<=L.area&&(i===3||p.cost<=L.budget));
      assert.equal(p.cost,p.count*5e7+p.area*5e4);
      assert.equal(p.peakArea,Math.max(...p.curve));
      assert.equal(p.curve[plans[0].peakMinute-1],plans[0].peakArea+(p.added.length-p.saved.length)*6400);
      assert(Math.abs(p.residual)<1e-5);
    }
    console.log('track',i,all.length,'winner',best.label,best.peakArea,best.cost);
  }
  assert(plans[2].peakArea<plans[1].peakArea&&plans[3].peakArea<=plans[2].peakArea);
  const [,,budget,open,free]=plans;
  assert.equal(budget.peakArea,164*6400);
  assert.equal(open.peakArea,budget.peakArea);
  assert.equal(open.curve[29],budget.curve[29]-6400);
  assert.equal(open.curve[30],budget.peakArea);
  // A fresh search may select different lots when the traffic snapshot
  // or floating-point ranking changes. Verify the original browser tie
  // separately by replaying the exact archived plot identifiers below.
  assert(open.areaMinutes<budget.areaMinutes);
  const all=trials[4].find(p=>p.ids.length===payload.plots.filter(Boolean).length);
  assert(all&&all.peakArea===175*6400);
  assert(free.cost>open.cost&&free.count>payload.limits.max&&free.area>payload.limits.area);
  assert(free.peakArea<=141*6400);
  const sampled=plans.concat(all).map(independent);
  const archived=JSON.parse(read('Tests/plan-80-125.json'));
  for(const p of archived){
    independent(p);
    assert.equal(p.peakArea,164*6400);
    assert.equal(p.count,50);
    assert.equal(p.cost,p.count*5e7+p.area*5e4);
  }
  assert.equal(archived[1].areaMinutes-archived[0].areaMinutes,-51200);
  assert.equal(archived[0].peakMinute,30);
  assert.equal(archived[1].peakMinute,31);
  // Set all input ceilings to zero. The first two tracks cannot plant.
  // The maximum-reduction experiment is still allowed to use all the lots.
  messages.length=0;payload.manual=[];
  Object.assign(payload.limits,{budget:0,area:0,max:0});
  await run({data:payload});
  const unrestricted=messages.find(m=>m.index===4)?.result;
  assert(messages.at(-1).done);
  assert.equal(unrestricted.peakArea,free.peakArea);
  for(const {result:p,index} of messages)if(index===2||index===3)assert.equal(p.ids.length,0);
  assert.equal(unrestricted.area,free.area);
  console.log('all caps zero, free track unchanged',unrestricted.peakArea);
  console.log('old depths in mm',[6081,7104].map(i=>[sampled[0][i]*1000,sampled[1][i]*1000]));
}
test().catch(e=>{console.error(e);process.exitCode=1;});
