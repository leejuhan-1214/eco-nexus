'use strict';
// Usage: node Tests/directions.cjs [path-to-Examples]
// Use the complete-city CSV from the two trials as masks. Only full cells
// were selected. Refuse custom partial cells: they require the original
// 20 m plan to decide which buildings stay in the model.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.resolve(__dirname,'..',f),'utf8').replace(/^\uFEFF/,'').replaceAll('\r','');
const source=name=>read('Tools/'+name+'.js');
const examples=process.argv[2]?path.resolve(process.argv[2]):path.resolve(__dirname,'../../Examples');
const html=read('../index.html');
const library=html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
assert.equal(require('node:crypto').createHash('sha256').update(library).digest('hex'),
  '170c6789f43217c96b3170f4b42fafe135de7f7cd48497a4218f9757ee1d49fa');
const THREE={};
Function('module','exports',library)({exports:THREE},THREE);
const cells=JSON.parse(read('Content/MapData/terrain.json'));
const surface=JSON.parse(html.match(/const\s+surface\s*=\s*(\[[^;]*\]);/)[1]);
const code=['metro','atlas','coast','city','design','hydro','wind'].map(source).join('\n')
  .replace('/*REGION*/',read('Content/MapData/region.json'));
const init=Function('THREE','cells','surface',code+`
  const coast=createCoast(null);
  const {standing}=createCity(null,coast);

  return {standing,wideLots,userPlots,citywideCells,solveWideWind,atlasScopes,coreLot};
`);
const {standing,wideLots,userPlots,citywideCells,solveWideWind,atlasScopes,coreLot}=init(THREE,cells,surface);
const results=[];
for(const key of ['원본','수변 우선','밀집지 우선']){
  userPlots.fill(0);
  if(key!=='원본'){
    const table=fs.readFileSync(path.join(examples,key,'ECO-NEXUS_wind_city_0deg_6ms.csv'),'utf8').trim().split(/\r?\n/).slice(1);
    assert.equal(table.length,16384);
    let count=0;
    for(const r of table){
      const f=r.split(',');
      if(+f[27]===0)continue;
      assert.equal(+f[27],6400);count++;
      for(const p of wideLots[+f[2]+128*(+f[3])])userPlots[p]=1;
    }
    assert.equal(count,100);
  }
  const buildings=standing.filter(b=>!userPlots[b.cell>=0?coreLot(b.cell):b.plotId-1024]);
  const map={...atlasScopes.city,cells:citywideCells()};
  const mask=map.cells.map(c=>c.land_type==='urban');
  for(const angle of [0,45,90,135]){
    const flow=solveWideWind(map,angle,buildings,3);
    const urban=Array.from(flow.speed).filter((x,k)=>mask[k]).map(x=>6*x);
    const avg=urban.reduce((p,q)=>p+q,0)/urban.length;
    assert.equal(urban.length,1818);
    assert(Number.isFinite(avg));
    if(!angle)assert.equal(+avg.toFixed(3),{'원본':4.004,'수변 우선':3.980,'밀집지 우선':4.032}[key]);
    results.push([key,angle,6,standing.length-buildings.length,urban.length,avg.toFixed(6),urban.filter(v=>v<3).length]);
  }
}
console.log(['배치,진행 방향(도 동쪽 기준 반시계),기준 풍속(m/s),철거(동),기존 시가지(칸),평균 풍속(m/s),3m/s 미만(칸)',...results.map(row=>row.join(','))].join('\n'));
