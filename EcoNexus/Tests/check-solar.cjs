'use strict';
// node Tests/check-solar.cjs — exercise exactly the optimizer's serializable
// thermal functions in a fresh scope, without HTML, browser or network.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../Tools/climate.js'),'utf8');
const isolated=Function(source+'\nreturn [solarPosition,climateSunlight,computeClimate,climateTrial]')()
  .map(f=>f.toString()).join('\n');
const {solarPosition,climateSunlight,climateTrial}=Function(isolated+'\nreturn {solarPosition,climateSunlight,climateTrial}')();
const env={air:28,lat:37.5,day:180,hour:14,autoSun:true,solar:800,cloud:0,
  species:'broadleaf',height:10,density:1,roof:0,wall:0};
const close=(a,b,e=1e-7)=>assert(Math.abs(a-b)<e,a+' vs '+b);
const position=(hour,extra={})=>solarPosition({...env,hour,...extra});
let checks=0;
for(const day of [1,81,172,265,355])for(let hour=0;hour<24;hour+=.25){
  const p=position(hour,{day});
  close(Math.hypot(p.x,p.y,p.z),1);
  assert(p.elevation>=-90&&p.elevation<=90&&p.irradiance>=0&&p.irradiance<=1000);
  if(p.z<=0)assert.equal(p.irradiance,0);
  checks++;
}
close(position(12,{day:81,lat:0}).z,1);
assert(position(8).x>0&&position(16).x<0&&position(12).y<0);
assert(position(12,{day:172}).irradiance>position(12,{day:355}).irradiance);
close(position(12,{cloud:1}).irradiance,position(12).irradiance*.25);
close(position(1,{autoSun:false}).irradiance,0);
close(position(14,{autoSun:false}).irradiance,800);
let maxEnergy=0,maxWater=0,trials=0;
for(const [side,dx] of [[32,20],[128,20],[128,80]]){
  const n=side*side,mid=(side/2)*(side+1),c=.5*side*dx+.5*dx;
  const b={x:c,y:c,w:.63*dx,d:.6*dx,h:2.3*dx,angle:0};
  const base={land_type:'urban',elevation_m:5,impervious_fraction:.91,green_custom:0};
  const cells=Array.from({length:n},()=>({...base}));
  const atlas={cells,x:0,y:0,side,dx,buildings:[b]};
  const morning=climateSunlight(atlas,3,position(9,{day:81,lat:0}));
  const evening=climateSunlight(atlas,3,position(15,{day:81,lat:0}));
  assert(morning[mid-1]<morning[mid+1]);
  assert(evening[mid-1]>evening[mid+1]);
  const run=(extra={},mode=3,options={})=>{
    const r=climateTrial(atlas,mode,{...env,...extra},options);
    maxEnergy=Math.max(maxEnergy,Math.abs(r.energyResidual));
    maxWater=Math.max(maxWater,Math.abs(r.waterResidual));
    assert(maxEnergy<1e-5&&maxWater<1e-9);
    assert(r.temperature.every(Number.isFinite));
    assert(r.vegetation.every(s=>s===-1||s>=0&&s<=100));
    assert(r.soil.every((v,i)=>v>=0&&v<=r.initial[i]&&v<=r.storage[i]));
    trials++;
    return r;
  };
  const baseline=run();
  const bare=run({roof:1,wall:1},0);
  close(baseline.urbanMean,bare.urbanMean);
  assert.equal(bare.roofArea+bare.wallArea,0);
  const roof=run({roof:.5}),wall=run({wall:.5});
  close(roof.roofArea,.5*b.w*b.d);
  close(wall.wallArea,(b.w+b.d)*b.h);
  close(wall.vegetatedArea,0);
  assert(roof.temperature[mid]<baseline.temperature[mid]);
  assert(wall.temperature[mid]<baseline.temperature[mid]);
  assert(roof.storage[mid]>baseline.storage[mid]&&wall.storage[mid]>baseline.storage[mid]);
  const empty=run({},0,{minutes:0});
  close(empty.urbanMean,env.air);
  const night=run({hour:3,air:17}),clouds=run({hour:3,air:17,cloud:1});
  assert(night.urbanMean<17&&clouds.urbanMean>night.urbanMean);
  close(night.meanSun,0);close(night.evaporation,0);
  const morningStart=run({hour:7}),hot=run({air:34});
  assert(morningStart.urbanMean<baseline.urbanMean);
  close(hot.urbanMean-baseline.urbanMean,6);
  cells[mid].green_custom=.25;
  const park=run(),sparse=run({density:.35}),high=run({height:24}),hedge=run({species:'shrub'});
  assert(park.temperature[mid]<sparse.temperature[mid]);
  assert(high.temperature[mid]<park.temperature[mid]);
  assert(hedge.temperature[mid]>park.temperature[mid]);
  const mixed=run({wall:.5,roof:.7,height:12,species:'pine',cloud:.7},3,
    {minutes:310,water:15,infiltration:new Float32Array(n).fill(.9)});
  assert(mixed.evaporation>0&&mixed.excess>=0);
}
console.log({solarPositions:checks,trials,maxEnergy,maxWater});
