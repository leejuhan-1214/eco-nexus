// Session settings. Only hand-painted plots are persisted by design.js.
const experiment={hour:14,day:180,lat:37.5,air:28,cloud:0,solar:800,autoSun:false,roof:0,wall:0,species:'broadleaf',height:10,density:1};
let activeProposal=1,retrofitScale=1;
const proposalNames=['원본','내 배치','예산 AI','예산 무시 AI','무제한 AI'];
function planLabel(){return proposalNames[activeProposal];}
function envSettings(){
  return {...experiment,roof:experiment.roof*retrofitScale,wall:experiment.wall*retrofitScale};
}
function setEnvironment(patch){
  Object.assign(experiment,patch);
  window.dispatchEvent(new Event('env-change'));
}
function refreshRoofAreas(buildings){
  for(const c of cells)c.roofFraction=0;
  for(const c of atlasBase)c.roofFraction=0;
  for(const b of buildings){
    const area=b.w*b.d;
    if(b.cell>=0)cells[b.cell].roofFraction+=area/400;
    const k=gridIndex(b.x,b.y,'region'),w=gridIndex(b.x,b.y,'city');
    if(k>=0)atlasBase[k].roofFraction+=area/400;
    if(w>=0)atlasBase[NMAP+w].roofFraction+=area/6400;
  }
}
