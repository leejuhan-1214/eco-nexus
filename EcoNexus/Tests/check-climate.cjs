'use strict';
// node Tests/check-climate.cjs  (no browser, renderer or network required)
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const read=file=>fs.readFileSync(path.resolve(__dirname,'..',file),'utf8').replace(/^\uFEFF/,'');
const core=JSON.parse(read('Content/MapData/terrain.json'));
function corner(x,y){
  let count=0,sum=0;
  for(let j=y-1;j<=y;j++)for(let i=x-1;i<=x;i++){
    if(i<0||i>=32||j<0||j>=32)continue;
    count++;sum+=core[i+j*32].elevation_m;
  }
  return [20*x,20*y,Number((sum/count).toPrecision(15))];
}
const surface=core.map((c,k)=>{
  const i=k%32,j=k>>5;
  return [i*20+10,j*20+10,c.elevation_m,...corner(i,j),...corner(i+1,j),...corner(i+1,j+1),...corner(i,j+1)];
});
const clamp=(v,a,b)=>Math.min(Math.max(a,v),b);
const math={clamp,lerp:(a,b,t)=>a*(1-t)+b*t,
  smoothstep:(v,a,b)=>{const t=clamp((v-a)/(b-a),0,1);return t*t*(3-2*t);}};
const code=['metro','atlas','coast','city','design','hydro','climate'].map(
  m=>read('Tools/'+m+'.js')).join('\n').replace('/*REGION*/',read('Content/MapData/region.json'));
const build=Function('THREE','cells','surface',code+`
  const {standing}=createCity(null,createCoast(null));
  // Exercise edits on developed plots in the 20 m atlas outside the core,
  // and other plots on satellite islands outside the entire inner atlas.
  for(const outer of [false,true]){
    let added=0;
    for(let i=0;i<NMAP;i++){
      const k=i+(outer?NMAP:0);
      if((!outer&&coreCell(i)>=0)||!allowedPlots[k]||!lotBuildings[k])continue;
      userPlots[k]=1;
      if(++added>=30)break;
    }
    if(!added)throw Error('No editable plots');
  }
  buildingPlans=m=>({buildings:m===3?standing.filter(b=>!userPlots[b.plotId-1024]):standing});
  return {computeClimate,climateSunlight,wideData,designArea,
    rainCode:[createHydroModel,createDrainNetwork,climateRainWorker].map(f=>f.toString()).join('\\n')};
`);
const {computeClimate,climateSunlight,wideData,designArea,rainCode}=build({MathUtils:math,DataTexture:class{}},core,surface);
const env={minutes:180,sun:800,water:70};
const near=(a,b,tolerance=1e-7)=>assert(Math.abs(a-b)<tolerance,a+' vs '+b);
const land=c=>!['sea','river'].includes(c.land_type);
let maxHeat=0,maxWater=0,count=0;
function verify(result){
  maxHeat=Math.max(maxHeat,Math.abs(result.energyResidual));
  maxWater=Math.max(maxWater,Math.abs(result.waterResidual));
  assert(maxHeat<1e-5&&maxWater<1e-9);
  assert(result.vegetation.every(v=>v===-1||v>=0&&v<=100));
  assert(result.temperature.every(v=>Number.isFinite(v)&&v>=28&&v<110));
  assert(result.soil.every((v,i)=>v>=0&&v<=result.initial[i]&&v<=result.storage[i]));
  count++;
}
// Check legacy central results and analytic response to a uniform input.
const reference=computeClimate(core,0,env);
near(reference.urbanMean,48.40467706500914);
near(reference.homeMean,48.42593663619427);
assert.deepEqual(reference,computeClimate(core,3,env));
const solid=Array.from({length:1024},()=>({land_type:'urban',impervious_fraction:1}));
const analytic=28+800*.83*.92/17*(1-Math.pow(1-17*120/180000,90));
near(computeClimate(solid,0,env).urbanMean,analytic);
const rows=[];
for(const scope of ['region','city']){
  const data=wideData(scope),{cells,dx}=data,area=dx**2;
  assert.equal(cells.length,16384);
  const manual=computeClimate(cells,3,{...env,dx});
  const baseline=computeClimate(cells,0,{...env,dx});
  near(manual.newGreen*area,designArea(scope));
  assert(cells.some((c,i)=>c.green_custom&&manual.temperature[i]<baseline.temperature[i]));
  const exposure=[0,1,2,3].map(m=>climateSunlight(data,m));
  assert(exposure[0].every((x,i)=>x>=.19999&&x<1.34&&exposure[3][i]>=x));
  assert(exposure[0].some((x,i)=>x<exposure[3][i]-.001),'Removing buildings changed no shadows');
  assert(exposure[0].some(x=>x>1.01),'No sun-facing slopes');
  const options={dx,minutes:10,rate:120,drainage:100,clogging:0,boundary:'open',greenEffect:'both',evaporation:0};
  const byLayout=[];
  Function('postMessage','close','data',rainCode+'\nclimateRainWorker({data});')(
    data=>byLayout.push(data),()=>{},{cells,options});
  assert.equal(byLayout.length,4);
  for(let mode=0;mode<4;mode++){
    const conditions={...env,dx,exposure:exposure[mode]};
    const a=computeClimate(cells,mode,conditions);
    if(mode===1||mode===2)near(a.newGreen*area,64000);
    if(mode===3)near(a.newGreen*area,designArea(scope));
    assert.equal(a.landCount,cells.filter(land).length);
    const b=computeClimate(cells,mode,{...conditions,sun:0});
    const c=computeClimate(cells,mode,{...conditions,water:0});
    const d=computeClimate(cells,mode,{...conditions,infiltration:byLayout[mode]});
    const e=computeClimate(cells,mode,{...conditions,minutes:360,sun:1000,water:100});
    [a,b,c,d,e].forEach(verify);
    assert(b.temperature.every(v=>v===28));
    assert.equal(c.evaporation,0);
    assert(a.urbanMean<c.urbanMean&&a.landMean<c.landMean);
    assert(a.landMean>=d.landMean&&d.evaporation>=a.evaporation);
    const supplied=byLayout[mode].reduce((sum,v,i)=>sum+(land(cells[i])?v:0),0)*area/1000;
    const retained=d.initial.reduce((sum,v,i)=>sum+v-a.initial[i],0)*area/1000;
    near(supplied,retained+d.excess,1e-5);
    rows.push({scope,mode,green:a.newGreen*area,land:a.landCount,urban:a.urbanMean,landMean:a.landMean,evaporation:a.evaporation});
  }
}
console.table(rows);
console.log({count,maxHeat,maxWater});
