'use strict';
// Run node Tests/check-wind.cjs [path/to/index.html] in the
// unpacked project. No network, browser, dependencies or GPU required.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.resolve(__dirname,'..',f),'utf8').replace(/^\uFEFF/,'').replaceAll('\r','');
const source=name=>read('Tools/'+name+'.js');
const {solve,stream}=Function(source('wind')+'\nreturn {solve:solveWideWind,stream:wideStreamPaths};')();
const approx=(a,b,tol=1e-9)=>assert(Math.abs(a-b)<=tol,`${a} vs ${b}`);
const side=48,center=24+24*side;
const grid={side,dx:20,x:0,y:0,cells:Array.from({length:side*side},()=>({land_type:'grass',elevation_m:0}))};
// Uniform open field must reproduce both components of the reference wind.
for(const bearing of [0,45,90,135,180,225,270,315]){
  const s=solve(grid,bearing,[],0);
  approx(s.u[center],Math.cos(bearing*Math.PI/180));
  approx(s.v[center],Math.sin(bearing*Math.PI/180));
  approx(s.peak,1);
}
const block={x:490,y:490,w:17,d:12,h:62,angle:.38};
const one=solve(grid,0,[block],0);
assert(one.speed[center]<.72&&one.peak>1.01);
assert(one.v[center+side+1]*one.v[center-side+1]<0);
grid.cells[center].green_custom=.25;
const partial=solve(grid,0,[],3);
grid.cells[center].green_custom=1;
const grove=solve(grid,0,[],3);
assert(grove.speed[center]<partial.speed[center]&&partial.speed[center]<1);
assert.equal(solve(grid,0,[],0).speed[center],1);
grid.cells[center].elevation_m=240;
const ridge=solve(grid,45,[],0);
assert(ridge.v.some(v=>Math.abs(v-Math.SQRT1_2)>.05));
assert(ridge.maxError<=1e-6);

// Load only the checksummed library and data from the adjacent HTML.
// The geometry and calculations come from the working source files.
const html=process.argv[2]?fs.readFileSync(process.argv[2],'utf8').replaceAll('\r',''):read('../index.html');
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
  // Edit an exterior group of occupied cells, leaving the entire supplied
  // region unchanged. The custom plan should only affect island results.
  const edge=standing.find(b=>b.x< -1800&&b.plotId>=1024+NMAP&&allowedPlots[b.plotId-1024]);
  for(const b of standing)if(b.plotId>=1024+NMAP&&allowedPlots[b.plotId-1024]&&
    Math.hypot(b.x-edge.x,b.y-edge.y)<270)userPlots[b.plotId-1024]=1;
  const plans=[0,1,2,3].map(mode=>({buildings:standing.filter(b=>{
    if(!mode)return true;
    const k=b.cell>=0?coreLot(b.cell):b.plotId-1024;
    if(mode===3)return !userPlots[k];
    return !atlasBase[k]?.[mode===1?'green_a':'green_b'];
  })}));
  buildingPlans=mode=>plans[mode];
  return {plans,edge,wideData,layer:createWideWind(new THREE.Scene(),coast)};
`);
const {plans,edge,wideData,layer}=init(THREE,cells,surface);
for(const scope of ['region','city']){
  const grid=wideData(scope), n=grid.cells.filter(c=>c.land_type==='urban').length;
  const area=key=>grid.cells.reduce((s,c)=>s+(c[key]||0)*grid.dx**2,0);
  assert.equal(area('green_a'),64000);
  assert.equal(area('green_b'),64000);
  assert.equal(area('green_custom')>0,scope==='city');
  const stats=layer.update(scope,0,6,plans,0);
  assert.equal(stats.count,n);
  assert(n>0&&stats.means.every((x,i)=>x>0&&stats.p90[i]>x));
  assert(stats.means[0]!==stats.means[1]&&stats.means[1]!==stats.means[2]);
  assert.equal(stats.means[0]!==stats.means[3],scope==='city');
  const ribbons=layer.group.children[0],mesh=ribbons.geometry;
  assert(mesh.index.count>1000&&mesh.attributes.position.array.every(Number.isFinite));
  assert(mesh.index.array.every(i=>i>=0&&i<mesh.attributes.position.count));
  const faster=layer.update(scope,0,12,plans,0);
  assert.strictEqual(mesh,ribbons.geometry);
  for(let i=0;i<4;i++)approx(faster.means[i],2*stats.means[i]);
  assert(layer.update(scope,0,0,plans,3).means.every(x=>x===0));
  assert.equal(ribbons.visible,false);
  const changed=layer.update(scope,0,6,plans,3);
  assert.deepEqual(changed,stats);
  assert.notStrictEqual(mesh,ribbons.geometry);
  assert.equal(layer.inspect(edge.x,edge.y).includes('m/s'),scope==='city');
  layer.setDifference(true);
  const diff=layer.group.children.find(c=>c.material.map);
  assert(diff.visible);
  const mask=diff.material.map.image.data;
  assert.equal(mask.length,128*128*4);
  assert.equal(mask.some(x=>x!==0),scope==='city');
  const original=solve(grid,0,plans[0].buildings,0);
  const custom=solve(grid,0,plans[3].buildings,3);
  const traces=stream(grid,original,()=>0);
  for(const {path,fill} of traces){
    if(!fill)approx(path[0].x,grid.x+.01*grid.dx);
    assert(path.length>=16&&path.length<=Math.ceil(4.75*grid.side));
    for(let m=8;m<path.length;m++){
      const a=path[m-8],b=path[m];
      assert(Math.hypot(a.x-b.x,a.y-b.y)>=grid.dx,'Stuck streamline');
    }
  }
  for(let k=0;k<128*128;k++){
    const delta=6*(custom.speed[k]-original.speed[k]);
    assert.equal(mask[k*4+3]>0,Math.abs(delta)>=.01);
    if(mask[k*4+3])assert.equal(mask[k*4]===255,delta>0);
  }
  layer.update(scope,0,6,plans,0);
  assert.equal(diff.visible,false);
  layer.setDifference(false);
  const reverse=layer.update(scope,180,6,plans,3);
  for(let i=0;i<4;i++)approx(reverse.means[i],stats.means[i],1e-5);
  const diagonal=layer.update(scope,45,6,plans,3);
  assert(Math.abs(diagonal.means[0]-stats.means[0])>1e-4);
  layer.invalidate();
  assert.equal(layer.inspect(0,0),'');
  console.log({scope,urban:n,added:area('green_custom'),means:stats.means,p90:stats.p90});
}
console.log('Wide wind checks passed.');
