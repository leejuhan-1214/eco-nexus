// One persistent design. The first half is the supplied 20 m region. The
// second half contains only the remaining island plots in 80 m cells.
const NMAP=128*128, userPlots=new Uint8Array(NMAP*2);
const regionalPlan=userPlots.subarray(0,NMAP);
const coreLot=k=>(42+(k>>5))*128+58+(k&31);
const coreCell=k=>k<NMAP&&(k&127)>=58&&(k&127)<90&&(k>>7)>=42&&(k>>7)<74?
  ((k>>7)-42)*32+(k&127)-58:-1;
const atlasScopes={
  core:{side:32,dx:20,x:0,y:0,label:'중심 640 m'},
  region:{side:128,dx:20,x:-1160,y:-840,label:'광역 2.56 km'},
  city:{side:128,dx:80,x:-4640,y:-3920,label:'섬 전체 10.24 km'}
};
function gridIndex(x,y,scope){
  const {side,dx,x:a,y:b}=atlasScopes[scope];
  const i=Math.floor((x-a)/dx),j=Math.floor((y-b)/dx);
  return i>=0&&j>=0&&i<side&&j<side?i+j*side:-1;
}
function gridCenter(i,scope) {
  const {side,dx,x,y}=atlasScopes[scope];
  return [x+(i%side+.5)*dx,y+(Math.floor(i/side)+.5)*dx];
}
function plotAt(x,y){
  const local=gridIndex(x,y,'region');
  if(local>=0)return local;
  const wide=gridIndex(x,y,'city');
  return wide<0?-1:wide+NMAP;
}
// Full baseline footprints and all three vegetation plans are sampled on
// the same grid. Re-read edited fractions only when a layout changes.
let buildingPlans;
function wideData(scope) {
  if(scope!=='region' && scope!=='city')throw Error('광역 분석 범위를 선택하세요.');
  const buildingsByPlan=[0,1,2,3].map(i=>buildingPlans(i).buildings);
  return {...atlasScopes[scope],cells:scope==='city'?citywideCells():regionalCells(),
    buildings:buildingsByPlan[0],buildingsByPlan};
}
let atlasBase,wideLots,cityFraction,allowedPlots,lotBuildings;
function initializeAtlas(coast,graph,buildings){
  const {ground,riverAxis}=coast;
  const props=Object.fromEntries(regionData[0].map(([land_type,ksat_mm_h,manning_n,impervious_fraction])=>
    [land_type,{land_type,ksat_mm_h,manning_n,impervious_fraction}]));
  const source=sourceRegionalCells();
  wideLots=Array.from({length:NMAP},()=>[]);
  const roads=new Uint16Array(2*NMAP),units=new Uint16Array(NMAP);
  lotBuildings=new Uint16Array(2*NMAP);
  for(let k=0;k<NMAP;k++){
    const w=gridIndex(...gridCenter(k,'region'),'city');
    wideLots[w].push(k);
  }
  for(const b of buildings){
    const q=plotAt(b.x,b.y);
    if(q<0)continue;
    if(b.cell<0)b.plotId=q+1024;
    lotBuildings[q]++;
    units[gridIndex(b.x,b.y,'city')]++;
  }
  for(const p of graph.nodes){
    const k=plotAt(p.x,p.y);
    if(k<0||p.overChannel||p.z-p.base>3.5)continue;
    roads[k]++;
    if(k<NMAP)roads[NMAP+gridIndex(p.x,p.y,'city')]++;
  }
  // Retain original heights. On undeveloped source cells outside the study
  // patch, add hard cover where the generated buildings and streets stand.
  for(let k=0;k<NMAP;k++){
    const c=source[k];
    if(coreCell(k)>=0||['sea','river','road'].includes(c.land_type))continue;
    if(lotBuildings[k])Object.assign(c,props.urban);
    else if(roads[k])Object.assign(c,props.road);
  }
  cityFraction=new Float32Array(NMAP);
  const outer=Array.from({length:NMAP},(_,k)=>{
    const [x,y]=gridCenter(k,'city'),h=ground(x,y);
    const plots=wideLots[k],extra=16-plots.length;
    const ch=y>=-360&&y<1720&&Math.abs(x-riverAxis(y+10))<48;
    const built=units[k]>0;
    const mat=ch?'river':h<.08&&!built?'sea':built?'urban':roads[k+NMAP]?'road':
      h>49?'forest':h>2.5&&metroLand(x,y,0,0)>-80?'crop':'grass';
    const entry={i:k&127,j:k>>7,elevation_m:h,residential:0,green_custom:0,
      green_a:0,green_b:0,...props[mat]};
    let urban=false,crop=false;
    for(const p of plots){
      const c=source[p];
      entry.green_a+=(c.green_a||0)/16;
      entry.green_b+=(c.green_b||0)/16;
      urban ||= c.land_type==='urban';
      crop ||= c.land_type==='crop'&&coreCell(p)<0;
      if(c.residential)entry.residential=1;
    }
    // At a mixed bank keep the converted land area in the rainfall budget.
    if(urban)Object.assign(entry,props.urban);
    else if(crop&&(mat==='river'||mat==='sea'))Object.assign(entry,props.crop);
    if((urban||crop)&&entry.elevation_m<0)entry.elevation_m=.1;
    cityFraction[k]=extra/16;
    if(extra)plots.push(NMAP+k);
    return entry;
  });
  atlasBase=source.concat(outer);
  allowedPlots=Uint8Array.from(atlasBase,(c,k)=>+(coreCell(k)>=0?eligible(c):
    (k<NMAP||cityFraction[k-NMAP]>0) && ['urban','crop'].includes(c.land_type)));
  for(let i=0;i<userPlots.length;i++)if(!allowedPlots[i])userPlots[i]=0;
}
function regionalCells(){
  return atlasBase.slice(0,NMAP).map((c,i)=>({...c,green_custom:regionalPlan[i]}));
}
function citywideCells(){
  return atlasBase.slice(NMAP).map((c,i)=>{
    let f=0;
    for(const k of wideLots[i])if(userPlots[k])f+=k<NMAP?1/16:cityFraction[i];
    return {...c,green_custom:f};
  });
}
function plotArea(k){return k<NMAP?400:6400*cityFraction[k-NMAP];}
function designArea(scope){
  if(scope==='core')return countGreen()*400;
  let area=0;
  for(let k=0;k<(scope==='city'?2:1)*NMAP;k++)if(userPlots[k])area+=plotArea(k);
  return area;
}
function growDistrict(scene,coast,graph){
  let plants=null,last=null;
  return (mode,removed)=>{
    if(plants&&last===removed){plants.group.visible=mode===3;return;}
    if(plants)plants.group.visible=false;
    if(mode!==3)return;
    const points=[],env=typeof envSettings==='function'?envSettings():{density:1,height:10,species:'broadleaf'};
    for(let k=0;k<userPlots.length;k++){
      if(!userPlots[k]||coreCell(k)>=0)continue;
      const local=k<NMAP;
      const [x,y]=gridCenter(k%NMAP,local?'region':'city');
      let seed=k+401;
      const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
      for(let t=0;t<Math.round((local?7:47)*env.density);t++){
        const px=x+(rand()-.5)*(local?17:78),py=y+(rand()-.5)*(local?17:78);
        if(plotAt(px,py)!==k||coast.ground(px,py)<.4||graph.clearLot&&!graph.clearLot(px,py,1,1,0))continue;
        points.push({x:px,y:py,z:coast.ground(px,py),h:env.height*(.75+.5*rand()),species:env.species});
      }
    }
    if(plants)plants.dispose();
    plants=createTrees(scene,points);
    last=removed;
  };
}
