'use strict';
// Run from any directory with Node.js 18+. No dependencies or written files.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8').replace(/^\uFEFF/, '');
const create = Function(read('Tools/hydro.js') + '\nreturn createHydroModel;')();
const core = JSON.parse(read('Content/MapData/terrain.json'));
const [materials, tags, elevations] = JSON.parse(read('Content/MapData/region.json'));
const wide = elevations.map((z, k) => {
  const [land_type, ksat_mm_h, manning_n, impervious_fraction] = materials[tags.charCodeAt(k)-65];
  return {i:k%128, j:k>>7, land_type, ksat_mm_h, manning_n, impervious_fraction, elevation_m:z/10000};
});
for (const c of core) {
  const k = c.j*128+c.i;
  assert.equal(wide[k].land_type,c.land_type);
  assert.equal(wide[k].elevation_m,c.elevation_m);
  wide[k] = {...c};
}
assert.equal(wide.length,16384);
assert.equal(core.length,1024);
assert.equal(wide.filter(c => c.land_type !== 'sea').length,13555);
const grass = core.find(c => c.land_type === 'grass');
const urban = c => c.land_type === 'urban';
const common = c => urban(c) && !c.green_a && !c.green_b && !c.green_custom;
const planted = (c,l) => Boolean(l===1 ? c.green_a : l===2 && c.green_b);
assert.equal(core.filter(urban).length,599);
assert.equal(core.filter(common).length,326);
assert.equal(core.filter(c=>c.residential).length,64);
for (const l of [1,2]) {
  const chosen = core.filter(c=>planted(c,l));
  assert.equal(chosen.length,160);
  assert(chosen.every(c=>urban(c)&&!c.residential));
}
const effects={'침투만':'infiltration','저항만':'resistance','둘 다':'both'};
const names = ['원본','A','B'];
const round = (x,n=2) => Number(x.toFixed(n));
let worst=0, pipeWorst=0, simulations=0;
function run(l,{effect='둘 다',drainage=100,clogging=0,rate=120,dt=2}={}) {
  const cells=core;
  const h=create(cells,l,{boundary:'open',evaporation:0,drainage,clogging,greenEffect:effects[effect]});
  const count=cells.filter(c=>c.land_type!=='sea').length;
  assert.equal(h.network.length,95);
  assert.equal(h.network.filter(p=>p.down<0).length,1);
  assert(h.network.every(p=>cells[p.cell].land_type==='road' && p.invert>p.toInvert));
  let urbanMax=0, atPeak=0, landMax=0, homeMax=0, sameMax=0, greenAtPeak=0, wetHome=0;
  let last;
  const interval=dt;
  for(let t=interval;t<=3600;t+=interval) {
    h.step(interval,t<=1800?rate:0);
    const m=last=h.metrics();
    let surface=0,u=0,g=0,land=0,same=0,home=0;
    for(let i=0;i<cells.length;i++) {
      const c=cells[i],d=h.depth[i];
      if(!(Number.isFinite(d)&&d>=0))throw Error('수심 계산 오류 '+i);
      if(c.land_type==='sea'){assert.equal(d,0);continue;}
      surface+=400*d;
      if(c.residential)homeMax=Math.max(homeMax,d);
      if(c.land_type==='river'||d<.05)continue;
      land+=400;
      if(urban(c))u+=400;
      if(common(c))same+=400;
      if(c.residential)home+=400;
      if(planted(c,l))g+=400;
    }
    if(u>urbanMax){urbanMax=u;greenAtPeak=g;atPeak=t;}
    landMax=Math.max(landMax,land);
    sameMax=Math.max(sameMax,same);
    wetHome=Math.max(wetHome,home);
    const input=rate*Math.min(1800,t)/3600000*400*count;
    const balance=input-surface-m.infiltration-m.evaporation-m.pipeStorage-
      m.landOutflow-m.riverOutflow-m.sewerOutflow;
    const pipes=m.captured-m.surcharge-m.pipeStorage-m.sewerOutflow;
    worst=Math.max(worst,Math.abs(balance),Math.abs(m.residual));
    pipeWorst=Math.max(pipeWorst,Math.abs(pipes));
    assert(Math.abs(input-m.rain)<1e-6 && Math.abs(surface-m.surface)<1e-6);
    assert(worst<1e-6 && pipeWorst<1e-6);
    assert.equal(m.urbanArea,u);
    assert.equal(m.commonArea,same);
    assert.equal(m.homeArea,home);
    assert.equal(m.landArea,land);
    assert.equal(m.greenPonding,g);
    if(!drainage||clogging===100)assert.equal(m.captured+m.sewerOutflow+m.pipeStorage,0);
  }
  assert.equal(urbanMax,h.peakUrbanArea);
  assert.equal(atPeak,last.urbanPeakSeconds);
  assert.equal(homeMax,h.peakHomeMax);
  assert.equal(sameMax,last.peakCommonArea);
  assert.equal(greenAtPeak,last.greenAtPeak);
  simulations++;
  return {layout:names[l],effect,drainage,clogging,urbanMax,greenAtPeak,sameMax,wetHome,
    homeCm:round(homeMax*100),atPeak,landMax,infil:round(last.infiltration),
    captured:round(last.captured),sewer:round(last.sewerOutflow),spill:round(last.surcharge),
    storage:round(last.pipeStorage),sea:round(last.seaOutflow)};
}
const baseline=[0,1,2].map(l=>run(l));
const ablation=['침투만','저항만'].flatMap(effect=>[0,1,2].map(l=>run(l,{effect})));
const pipes=[run(0,{drainage:0}),run(0,{drainage:20}),baseline[0],run(0,{clogging:90}),run(0,{clogging:100})];
console.log('중심 구역 • 최대 면적 m², 주거지 수심 cm, 최초 최대 시각 초, 물의 부피 m³');
console.table([...baseline,...ablation,...pipes.filter(r=>r!==baseline[0])]);
assert.deepEqual(baseline.map(r=>r.urbanMax),[12400,13200,15600]);
assert.deepEqual(ablation.map(r=>r.urbanMax),[12400,11200,11200,12400,14000,15600]);
assert(pipes[1].spill>0&&pipes[1].storage>0&&pipes[1].sewer>0);
assert.equal(pipes[0].urbanMax,pipes[4].urbanMax);
assert.equal(pipes[0].homeCm,pipes[4].homeCm);
assert.equal(run(0,{rate:0}).landMax,0);
const finer=run(0,{dt:1});
assert(Math.abs(finer.urbanMax-baseline[0].urbanMax)<=400);
assert(Math.abs(finer.sewer-baseline[0].sewer)<3);
console.log(`${simulations}회 통과 · 전체 물수지 최대 오차 ${worst.toExponential(3)} m³ · 관망 최대 오차 ${pipeWorst.toExponential(3)} m³`);
require('./check-region.cjs')();
