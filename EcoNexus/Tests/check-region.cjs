'use strict';
// Run with Node.js 18+ from any directory. Uses the shipped map initializers
// without a browser, network access, generated fixtures or third-party packages.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname,'..',file),'utf8').replace(/^\uFEFF/,'');

function buildMaps() {
  const cells=JSON.parse(read('Content/MapData/terrain.json'));
  // Same four corner samples as Source/EcoNexus/BasinGeometry.h.
  function corner(x,y) {
    let count=0,sum=0;
    for(let j=y-1;j<=y;j++)for(let i=x-1;i<=x;i++){
      if(i<0||i>=32||j<0||j>=32)continue;
      sum+=cells[i+j*32].elevation_m;count++;
    }
    return [20*x,20*y,Number((sum/count).toPrecision(15))];
  }
  const surface=cells.map((c,k)=>{
    const x=k%32,y=k>>5;
    return [20*x+10,20*y+10,c.elevation_m,...corner(x,y),...corner(x+1,y),
      ...corner(x+1,y+1),...corner(x,y+1)];
  });
  // Geometry generation only uses the math helpers. Texture storage has no
  // bearing on the terrain samples. The renderer is never instantiated.
  const math={
    clamp:(v,lo,hi)=>Math.max(lo,Math.min(hi,v)),
    lerp:(a,b,t)=>(1-t)*a+t*b,
    smoothstep:(v,a,b)=>{
      if(v<=a)return 0;
      if(v>=b)return 1;
      const t=(v-a)/(b-a);return t*t*(3-2*t);
    }
  };
  const code=['metro','atlas','coast','city','design','hydro'].map(
    mod=>read('Tools/'+mod+'.js')).join('\n').replace('/*REGION*/',read('Content/MapData/region.json'));
  const build=Function('THREE','cells','surface',code+`
    const coast = createCoast(null);
    createCity(null,coast);
    return {make:createHydroModel,region:regionalCells(),city:citywideCells()};`);
  return build({MathUtils:math,DataTexture:class{}},cells,surface);
}

function checkRegions(){
  const {make,region,city}=buildMaps();
  let globalError=0,networkError=0,runs=0;
  const rows=[];
  for(const [dx,map] of [[20,region],[80,city]]){
    const area=dx*dx;
    const count=map.filter(c=>c.land_type!=='sea').length;
    const developed=map.filter(c=>c.land_type==='urban'||c.land_type==='road').length;
    assert.equal(map.length,16384);
    for(const key of ['green_a','green_b']){
      assert.equal(map.reduce((s,c)=>s+(c[key]||0)*area,0),64000);
    }
    function simulate(layout,drainage=100,clogging=0,rate=120){
      const h=make(map,layout,{dx,drainage,clogging,boundary:'open',evaporation:0});
      const net=h.network;
      assert.equal(h.metrics().inletCount,developed);
      assert.equal(h.greenArea,layout?64000:0);
      assert(net.some(p=>p.receiving==='sea')&&net.some(p=>p.receiving==='river'));
      for(let j=0;j<net.length;j++){
        const p=net[j];
        assert(p.invert>p.toInvert&&p.capacity>0&&p.storage>=p.pipeVolume);
        assert.equal(p.inlet,['urban','road'].includes(map[p.cell].land_type));
        if(p.down<0){
          assert(['sea','river'].includes(p.receiving));
          assert.equal(map[p.toCell].land_type,p.receiving);
        }else{
          assert(p.down>j); // strict ordering rules out cycles
          assert.equal(net[p.down].cell,p.toCell);
          assert.equal(net[p.down].invert,p.toInvert);
        }
      }
      let maxUrban=0,maxLand=0,m;
      const history=[];
      for(let t=60;t<=3600;t+=60){
        h.step(60,t<=1800?rate:0);
        m=h.metrics();
        let urban=0,land=0,surface=0;
        for(let i=0;i<map.length;i++){
          const d=h.depth[i],type=map[i].land_type;
          if(!Number.isFinite(d)||d<0)throw Error('수심 계산 오류 '+i);
          if(type==='sea')assert.equal(d,0);
          surface+=d*area;
          if(type==='river'||d<.05)continue;
          land+=area;
          if(type==='urban')urban+=area;
        }
        maxUrban=Math.max(maxUrban,urban);
        maxLand=Math.max(maxLand,land);
        history.push(urban,land,surface);
        assert.equal(urban,m.urbanArea);
        assert.equal(land,m.landArea);
        // River-bound pipe discharge re-enters the model. The coastal
        // subtotal is already included in surface and pipe exports.
        const rain=rate*count*area*Math.min(t,1800)/3600000;
        const exported=m.landOutflow+m.riverOutflow+m.sewerSeaOutflow;
        const err=rain-surface-m.pipeStorage-m.evaporation-m.infiltration-exported;
        const pipes=m.captured-m.surcharge-m.pipeStorage-m.sewerOutflow;
        globalError=Math.max(globalError,Math.abs(err),Math.abs(m.residual));
        networkError=Math.max(networkError,Math.abs(pipes));
        assert(Math.abs(m.outflow-exported)<1e-6);
        assert(Math.abs(m.sewerOutflow-m.sewerRiverOutflow-m.sewerSeaOutflow)<1e-6);
        assert(globalError<1e-5&&networkError<1e-5);
        if(!drainage||clogging===100||!rate)assert.equal(m.captured+m.pipeStorage+m.sewerOutflow,0);
      }
      if(rate===0)assert.equal(m.outflow+m.surface+maxLand,0);
      if(rate&&drainage&&clogging<100)assert(m.sewerSeaOutflow>0&&m.sewerRiverOutflow>0);
      if(rate&&drainage===20)assert(m.surcharge>0);
      rows.push({dx,layout:['원본','A','B'][layout],rate,drainage,clogging,inlets:developed,
        nodes:net.length,maxUrban,maxLand,captured:Math.round(m.captured),spill:Math.round(m.surcharge),
        toRiver:Math.round(m.sewerRiverOutflow),toSea:Math.round(m.sewerSeaOutflow),stored:Math.round(m.pipeStorage)});
      runs++;
      return history;
    }
    for(const layout of [0,1,2])simulate(layout);
    simulate(0,20);
    assert.deepEqual(simulate(0,0),simulate(0,100,100));
    simulate(0,100,0,0);
  }
  console.log('광역 20 m · 섬 전체 80 m, 1분 표본 최대 침수면적 m², 누적량과 최종 저장량 m³');
  console.table(rows);
  console.log(`${runs}회 통과 · 전체 물수지 최대 오차 ${globalError.toExponential(3)} m³ · 관망 최대 오차 ${networkError.toExponential(3)} m³`);
}
if(require.main===module)checkRegions();
module.exports=checkRegions;
