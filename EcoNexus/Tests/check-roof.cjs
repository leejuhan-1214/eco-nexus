'use strict';
// Run in Node.js without a renderer. Verify the first-flush store, the
// untouched reference cases, and water conservation as vegetation varies.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8').replace(/^\uFEFF/,'');
const hydro=Function(read('Tools/hydro.js')+'\nreturn createHydroModel')();
const tiles=JSON.parse(read('Content/MapData/terrain.json'));
const urban=tiles.filter(c=>c.land_type==='urban');
let cases=0,err=0;
function test(mode,fraction,vegetation,overlap=0){
  const map=tiles.map(c=>({...c,roofFraction:c.land_type==='urban'?.5:0,
    green_custom:c.land_type==='urban'?overlap:0}));
  const model=hydro(map,mode,{planting:{roof:fraction,...vegetation},drainage:100,clogging:25});
  const expected=mode===3?Math.min(.5*fraction,1-overlap)*400*urban.length:0;
  let total=0;
  for(const [seconds,rate] of [[300,60],[300,0],[400,72],[700,60],[600,0]]){
    model.step(seconds,rate);
    total+=rate*seconds/3600;
    const m=model.metrics(),ideal=expected*Math.min(12,total)*.001;
    assert(Math.abs(m.roofStored-ideal)<1e-6,[m.roofStored,ideal].join(' vs '));
    const mass=m.rain-m.infiltration-m.evaporation-m.outflow-m.surface-m.pipeStorage-m.roofStored;
    assert(Math.abs(mass)<1e-6&&Math.abs(m.residual)<1e-6);
    assert(model.depth.every(v=>v>=0&&Number.isFinite(v)));
    err=Math.max(Math.abs(mass),err);
  }
  cases++;return model.metrics();
}
for(const mode of [0,1,2]){
  const off=test(mode,0,{}),on=test(mode,1,{height:20,species:'pine',density:2});
  assert.equal(on.infiltration,off.infiltration);
  assert.equal(on.surface,off.surface);
}
for(const f of [0,.15,.75,1])test(3,f,{});
const p=test(3,1,{species:'pine',height:15,density:2},.75);
const s=test(3,1,{species:'shrub',height:2,density:.5},.75);
assert(p.infiltration>s.infiltration);
console.log({cases,err});
