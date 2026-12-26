function createCity(scene,coast) {
  const {ground,cellIndex,riverAxis,noise}=coast;
  const {smoothstep}=THREE.MathUtils;
  const buildings=[],fixedTrees=[],wild=[],details=[];
  const strips=[],tints=[],flyovers=[];
  let seed=42009;
  function rand(){
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;
    return seed/4294967296;
  }
  function block(x,y,z,w,d,h,color,angle=0){
    details.push({x,y,z,w,d,h,color,angle});
  }
  const colors=new Map();
  function triangle(a,b,c,color){
    if(!colors.has(color)) colors.set(color,new THREE.Color(color).toArray());
    const rgb=colors.get(color);
    for(const v of [a,b,c]){
      strips.push(v[0],v[2],-v[1]);
      tints.push(...rgb);
    }
  }
  function segment(x1,y1,z1,x2,y2,z2,width,col){
    const dir=Math.atan2(y2-y1,x2-x1);
    const co=Math.cos(dir)*width/2,si=Math.sin(dir)*width/2;
    const a=[x1+si,y1-co,z1],b=[x2+si,y2-co,z2];
    const c=[x2-si,y2+co,z2],d=[x1-si,y1+co,z1];
    triangle(a,b,c,col);
    triangle(a,c,d,col);
  }
  const graph=createStreetGrid(coast);
  if(scene)buildStreets(scene,graph,coast,block,segment);
  // Keep the random stream used by the reference study independent of the metro.
  function skipLegacyStreetSeed(){
    for(let i=0;i<8;i++)if(rand()<.105){rand();rand();}
  }
  function tree(points,x,y,h){
    points.push({x,y,h,z:ground(x,y)});
  }
  // Keep identical footprints between the original, corridor and dispersed plans.
  for(let k=0;k<cells.length;k++) {
    const c=cells[k],[x,y,base]=surface[k];
    const i=k%32,j=Math.floor(k/32);
    if(c.land_type==='urban'){
      if(c.residential||(!c.green_a&&!c.green_b&&(i*7+j*11)%3!==0)) {
        const downtown=Math.exp(-(((x-513)/107)**2+((y-164)/160)**2));
        let h=6+rand()**2*25+Math.pow(downtown,.75)*(52+rand()*140);
        if(c.residential)h=15+rand()**1.6*43+((i+j)%4===0?19:0);
        const style=c.residential?'residential':h>63?'tower':h<15?'low':'commercial';
        buildings.push({x,y,w:11+rand()*4,d:10+rand()*5,h,base,cell:k,style});
      }
      if(rand()<.67)tree(fixedTrees,x-8,y-7.7,4+rand()*4);
    }
    if(c.land_type==='grass'||c.land_type==='crop'){
      const density=1.8+noise(x*.03,y*.03)*2.7;
      for(let t=0;t<density;t++) {
        const u=x+rand()*16-8,v=y+rand()*16-8,h=4+rand()*9;
        if(Math.abs(u-riverAxis(v))>53)tree(fixedTrees,u,v,h);
      }
    }
    if(c.land_type==='road'&&!(i===20&&[2,13,24].includes(j)))skipLegacyStreetSeed();
  }
  for(const b of buildings){
    if([200,280,540].some(x=>Math.abs(x-b.x)<12))b.w=Math.min(b.w,12.7);
    if([160,380,600].some(y=>Math.abs(y-b.y)<12))b.d=Math.min(b.d,12.7);
  }
  // Keep lane clearances for every tree lot. Major roads use full 20 m cells.
  function treeFit(point){
    for(const x of [200,280,540])if(Math.abs(point.x-x)<4)point.x=x+(point.x<x?-4:4);
    for(const y of [160,380,600])if(Math.abs(point.y-y)<4)point.y=y+(point.y<y?-4:4);
    point.z=ground(point.x,point.y);
  }
  fixedTrees.forEach(treeFit);
  // Each eligible lot has stable tree positions. Reuse them for comparisons
  // without switching the displayed city or changing the random sequence.
  const parkLots=new Map();
  const candidates=[];
  cells.forEach((c,k)=>{
    if(c.land_type==='urban'&&!c.residential)candidates.push(k);
  });
  function parkLot(k) {
    if(parkLots.has(k))return parkLots.get(k);
    const points=[];
    const [x,y]=surface[k];
    seed=k*8711+33;
    for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++) {
      tree(points,x+6*i+rand()*4-2,y+6*j+rand()*4-2,6+rand()*8);
    }
    points.forEach(treeFit);
    parkLots.set(k,points);
    return points;
  }


  // Fill only the interiors of road-bounded blocks. Houses sit on the same
  // coordinate transform as their streets, including the curved coast grids.
  seed=664531;
  const standing=buildings;
  const anchors=[
    [798,220,242,132],[1080,824,205,65],[-846,226,155,64],
    [-2320,-288,281,84],[-3220,560,259,47],[-1940,730,220,39],
    [2770,775,350,131],[3090,498,286,98],[2470,-380,270,63],
    [1600,-1400,225,211],[1320,-1360,200,140],[1260,-2380,213,82],
    [-1090,-1460,234,59],[-3870,1950,160,26],[4610,-365,153,42]
  ];
  const across=(a,b)=>Math.hypot(b.x-a.x,b.y-a.y);
  const mix=(a,b,t)=>a+(b-a)*t;
  const exclusion=[];
  for(const edge of graph.edges)if(edge.bridge)exclusion.push(graph.nodes[edge.a]);
  function occupiedByBridge(x,y,r=13){
    for(const p of exclusion)if(Math.abs(p.x-x)<r+11&&Math.abs(p.y-y)<r+11)return true;
    return false;
  }
  for(const {corners:[a,b,c,d],name} of graph.blocks){
    const width=across(a,b),height=across(a,d);
    const east=Math.atan2(b.y-a.y,b.x-a.x);
    const x0=(a.x+c.x)*.5,y0=(a.y+c.y)*.5;
    const coastEdge=metroLand(x0,y0,0,0);
    const fringe=coastEdge>0&&coastEdge<235;
    const relief=ground(x0,y0);
    let rise=0;
    for(const [x,y,r,tall] of anchors)rise=Math.max(rise,tall*Math.exp(-(((x-x0)/r)**2+((y-y0)/r)**2)));
    const outer=name==='ridge'||name==='dock';
    // A low fishing village, terraced suburbs and the busy southern
    // waterfront each have a distinct frontage, scale and setback.
    const village=name==='cliff'||name==='cove';
    const marina=name==='marina'||name==='harbour';
    const topography=Math.max(a.base,b.base,c.base,d.base)-Math.min(a.base,b.base,c.base,d.base);
    const hill=village||topography>8||relief>32;
    const canopy=hill?.15:rise>28?.041:fringe?.136:.082;
    const park=rand()<(name==='ridge'?.48:canopy);
    const pitch=outer?(name==='dock'?30:21):rise>82?27:rise>43?23:
      village?15.7:marina?17+rand()*3:16+rand()*5;
    const nx=Math.max(1,Math.floor((width-15)/pitch)),ny=Math.max(1,Math.floor((height-15)/pitch));
    const dx=(width-21)/nx,dy=(height-21)/ny;
    const apartment=rand()>(village?.91:marina?.52:.64), garden=rand()<(village?.41:.25);
    for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
      const u=(10.5+(i+.5+(rand()-.5)*.094)*dx)/width,v=(10.5+(j+.5+(rand()-.5)*.094)*dy)/height;
      const x=mix(mix(a.x,b.x,u),mix(d.x,c.x,u),v),y=mix(mix(a.y,b.y,u),mix(d.y,c.y,u),v);
      if (x>-10&&y>-10&&x<655&&y<655)continue;
      const z=ground(x,y);
      if(z<1.75||occupiedByBridge(x,y,Math.max(dx,dy)*.5))continue;
      if(park||rand()<(village?.136:.051)||garden&&j>0&&i>0&&i<nx-1&&j<ny-1){
        for(let k=0;k<10;k++)tree(wild,x+(rand()-.5)*dx*.92,y+(rand()-.5)*dy*.92,4+13*rand());
        continue;
      }
      const styleDir=Math.atan2(mix(b.y-a.y,c.y-d.y,v),mix(b.x-a.x,c.x-d.x,v));
      const sx=Math.hypot(mix(b.x-a.x,c.x-d.x,v),mix(b.y-a.y,c.y-d.y,v))/width;
      const sy=Math.hypot(mix(d.x-a.x,c.x-b.x,u),mix(d.y-a.y,c.y-b.y,u))/height;
      const f=Math.min(1,sx,sy);
      let w=dx*(.51+.29*rand())*f,dep=dy*(.5+.31*rand())*f;
      if(graph.clearLot){
        if(!graph.clearLot(x,y,w,dep,styleDir)){w*=.78;dep*=.78;}
        if(!graph.clearLot(x,y,w,dep,styleDir)||Math.min(w,dep)<6)continue;
      }
      const heightCap=hill?13+31*rand():Math.min(245,Math.min(w,dep)*11);
      const h=outer?4.5+rand()*6:Math.min(heightCap,4.5+rand()**2*(apartment?34:11)+rise*(.13+rand()**2*1.24));
      const style=name==='dock'?'warehouse':h>68?'tower':h<13?'low':apartment?'residential':'commercial';
      const base=Math.max(z,ground(x-w*.39,y-dep*.39),ground(x+w*.39,y+dep*.39));
      if(base-z>3.2)continue;
      standing.push({x,y,w,d:dep,h,base,cell:-1,style,angle:styleDir});
      if(rand()<.83)tree(wild,x+Math.cos(east)*dx*.455,y+Math.sin(east)*dx*.455,4.8+6*rand());
    }
  }
  initializeAtlas(coast,graph,standing);
  if(!scene)return {graph,standing};
  const extraGreens=growDistrict(scene,coast,graph);
  coast.paintDistricts(standing,graph,wild);
  // Restrict non-urban vegetation to hillsides, field edges and natural shores.
  for(let i=0;i<102000;i++){
    const x=rand()*10400-5200,y=rand()*5800-1830;
    if(cellIndex(x,y)>=0)continue;
    const z=ground(x,y);
    if(z<2.6||z>360)continue;
    if(y<1720&&Math.abs(x-riverAxis(y))<69)continue;
    if(z<48&&metroLand(x,y,0,0)>-15)continue;
    if(x>-1140&&x<1390&&y>-330&&y<1480){
      const bank=x<-440||x>167||y>850;
      if(bank||occupiedByBridge(x,y,7)||noise(x*.018,y*.018)<-.12)continue;
    }
    if(noise(x/97,y/97)<-.38)continue;
    wild.push({x,y,z,h:6+rand()*14});
  }
  // Continuous belts on both banks. Keep the original study area clear.
  for(let k=0;k<5600;k++){
    const y=-305+rand()*1650,x=riverAxis(y)+(rand()<.5?-1:1)*(72+rand()*222);
    if(cellIndex(x,y)>=0||x<-384||x>167||occupiedByBridge(x,y,8))continue;
    const z=ground(x,y);
    if(z>2&&noise(x*.009,y*.009)>.04)wild.push({x,y,z,h:6+rand()*10});
  }
  // Open quays on the south shore.
  function boat(x,y,angle,length){
    const w=length*.26;
    block(x,y,.55,length,w,1.42,'#e8eceb',angle);
    block(x,y,1.68,length*.54,w*.78,1.01,'#486470',angle);
    block(x,y,2.32,length*.38,w*.77,.4,'#f3f5ee',angle);
    const u=Math.cos(angle),v=Math.sin(angle);
    if(length>18) {
      const l=length*.46;
      for(const side of [-1,1]) {
        segment(x-l*u,y-l*v,.13,x-l*2.9*u+v*side*7,y-l*2.9*v-u*side*7,.13,1.15,'#b8dadd');
      }
    }
  }
  for(let i=0;i<5;i++){
    const x=188+i*38;
    let y=-320;
    while(y>-550 && ground(x,y)>1)y-=4;
    block(x,y-22,1.35,4.8,111,2.75,'#c5b7a0');
    for(let k=0;k<7;k++) {
      if(rand()<.17)continue;
      const bx=x+9+rand()*1.5,by=y-k*9-3;
      if(ground(bx,by)<-.3)boat(bx,by,.04,11+rand()*3);
    }
  }
  const dockBeacons=[];
  for(const [x,y] of [[817,-475],[-952,-454]]){
    // Short concrete apron connects the last service lane to the wharf.
    block(x,y+129,1.55,216,48,4.35,'#a7a496');
    // West harbour is a fishing basin. The east retains the deep-water
    // container terminal. Pontoons follow the open water between the arms.
    if(x<0){
      block(x,y+86,1.45,216,60,4.2,'#a49d8d');
      block(x-114,y+3,1.16,16,181,3.4,'#968d7b');
      block(x+110,y+24,.96,23,146,3.8,'#a09d8a');
      block(x-61,y-84,1.15,115,14,4,'#a7a297');
      block(x-11,y-84,6,4.7,4.7,10,'#eee8d3');
      block(x-11,y-84,11.5,5.2,5.2,2.3,'#c24830');
      for(let k=0;k<4;k++){
        const q=x-79+k*48;
        block(q,y+78,6.8,37,24,7,'#c7b9a4');
        block(q,y+78,10.7,39,26,1.3,k%2?'#778d95':'#455a6a');
        block(q,y+4,.74,3.6,106,1.51,'#b3a493');
        for(let m=0;m<7;m++)for(const sign of [-1,1]){
          if((k+m*5+sign+1)%6===2)continue;
          const bx=q+sign*11,by=y+43-m*14;
          if(ground(bx,by)>-.4)continue;
          const len=10+((k+1)*m+4)%7;
          boat(bx,by,sign===1?0:Math.PI,len);
          if((m+k+sign)%3)block(bx-.5,by,9,.27,.27,15,'#e7e0cc');
          else block(bx,by,2.6,len*.38,len*.21,.61,'#225775');
        }
      }
      continue;
    }
    block(x,y+28,1.65,250,192,4.65,'#9b9f9f');
    block(x,y-70,1.36,270,21,4,'#bfc0b6');
    for(let i=0;i<23;i++)for(let j=0;j<10;j++){
      const h=2+Math.floor(rand()*4)*1.2;
      block(x-108+i*9,y+70-j*9,3.9+h*.5,8.1,3.3,h,
        ['#9b5539','#b14a34','#456681','#c9beb1','#637a76'][Math.floor(rand()*5)]);
    }
    for(let i=0;i<5;i++){
      const u=x-94+i*47;
      dockBeacons.push({x:u,y:y-53,z:44.1});
      block(u,y-95,34.65,5.6,1.2,.58,'#f6fae6');
      block(u,y+83,12.5,.72,.72,18.5,'#596369');
      block(u,y+83,22,3.7,1.35,1.14,'#dee0db');
      for(const s of [-1,1])block(u+s*5,y-58,19,3.2,4,32,'#d07132');
      block(u,y-73,36,15,63,2.3,'#d66c27');
      block(u,y-53,40,5,11,7,'#e1e0d5');
      block(u,y-101,29,.43,.43,14,'#3c4b5b');
    }
    block(x,y-105,2,191,26,6.2,'#303f4d');
    block(x-73,y-105,11,18,21,14,'#e9e6db');
    for(let i=0;i<13;i++)block(x-55+i*11,y-105,8.5,10.4,19,6,i%3===0?'#a05642':'#5b767a');
  }
  if(typeof cityObstructionLights==='function'){
    dockBeacons.push({x:-963,y:-538,z:13.2});
    cityObstructionLights(scene,dockBeacons,coast.uniforms?.uAnalysis);
  }
  const colorMat=new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide,roughness:.91});
  const lanes=new THREE.BufferGeometry();
  lanes.setAttribute('position',new THREE.Float32BufferAttribute(strips,3));
  lanes.setAttribute('color',new THREE.Float32BufferAttribute(tints,3));
  lanes.computeVertexNormals();
  const roads=new THREE.Mesh(lanes,colorMat);
  roads.receiveShadow=true;
  scene.add(roads);
  const boxes=new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial(),details.length);
  // Light the loading dock from gantry and apron lamps using the existing
  // instanced geometry. No extra shadow passes per floodlight.
  if(typeof cityRadiance!=='undefined'&&coast.uniforms){
    boxes.material.onBeforeCompile=shader=>{
      shader.uniforms.uPierLights=cityRadiance.uLights;
      shader.uniforms.uInspection=coast.uniforms.uAnalysis;
      shader.vertexShader='varying vec3 portPos;\n'+shader.vertexShader.replace('#include <project_vertex>',`
        #include <project_vertex>
        portPos=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;
      `);
      shader.fragmentShader='uniform float uPierLights,uInspection; varying vec3 portPos;\n'+shader.fragmentShader.replace('#include <emissivemap_fragment>',`
        #include <emissivemap_fragment>
        if(uPierLights>.001&&uInspection<.5){
          vec3 p=portPos;
          vec2 wharf=p.xz-vec2(817.,475.);
          if(abs(wharf.x)<135.&&abs(wharf.y)<120.){
            float along=abs(mod(wharf.x+23.5,47.)-23.5);
            float spot=length(vec2(along,wharf.y-69.));
            float apron=length(vec2(along,wharf.y+83.));
            float pin=1.-smoothstep(1.1,4.5,length(vec3(along,wharf.y-95.,p.y-34.65)));
            float high=1.-smoothstep(1.1,4.3,length(vec3(along,wharf.y+83.,p.y-22.)));
            vec3 workLight=vec3(1.,.54,.185)*(.027+.48*exp(-.0027*spot*spot)+pin);
            workLight+=vec3(.58,.78,1.)*(.26*exp(-.0023*apron*apron)+.93*high);
            totalEmissiveRadiance+=workLight*uPierLights*(.17+.83*diffuseColor.rgb);
          }
          vec2 pier=p.xz-vec2(-952.,454.);
          if(abs(pier.x)<125.&&abs(pier.y)<105.){
            float quay=abs(mod(pier.x+103.,48.)-24.);
            float dist=length(vec2(quay,pier.y+78.));
            totalEmissiveRadiance+=vec3(.41,.207,.074)*exp(-.0027*dist*dist)*uPierLights;
          }
        }
      `);
    };
  }
  const instance=new THREE.Object3D();
  details.forEach(({x,y,z,w,d,h,color,angle},i)=>{
    instance.position.set(x,z,-y);
    instance.rotation.y=angle;
    instance.scale.set(w,h,d);
    instance.updateMatrix();
    boxes.setMatrixAt(i,instance.matrix);
    boxes.setColorAt(i,new THREE.Color(color));
  });
  boxes.castShadow=boxes.receiveShadow=true;
  scene.add(boxes);
  const architecture=createArchitecture(scene,standing);
  // Draw only the groves visible from the current camera.
  const groves=new Map();
  for(const p of wild.concat(fixedTrees)){
    const k=Math.floor(p.x/1250)*100+Math.floor(p.y/1250);
    if(!groves.has(k))groves.set(k,[]);
    groves.get(k).push(p);
  }
  const baseTrees=Array.from(groves.values(),points=>createTrees(scene,points));
  const plantings=createTrees(scene,[],candidates.length*18);
  const occupied=new Set(standing.map(b=>b.cell));
  const plans=[];
  let active;
  function planFor(mode) {
    if(plans[mode])return plans[mode];
    const added=[],removed=new Set();
    for(const k of candidates){
      if(cover(cells[k],mode)!=='green')continue;
      const lot=parkLot(k);
      if(mode===3&&typeof envSettings==='function'){
        const env=envSettings();
        for(let t=0;t<Math.round(lot.length*env.density);t++){
          const a=lot[(t*5)%lot.length],d=t>=lot.length?1.35:0;
          const b={...a,x:a.x+d,y:a.y+d,h:env.height*(.75+.5*(a.h-6)/8),species:env.species};
          if(d)treeFit(b);
          added.push(b);
        }
      }else added.push(...lot);
      if(occupied.has(k))removed.add(k);
    }
    if(mode===3)for(const b of standing)if(b.plotId!==undefined&&userPlots[b.plotId-1024])removed.add(b.plotId);
    const wind={
      buildings:removed.size ? standing.filter(b=>!removed.has(b.cell)&&!removed.has(b.plotId)) : standing,
      trees:fixedTrees.concat(added)
    };
    return plans[mode]={added,removed,wind};
  }
  function invalidateLayout() {
    plans[3]=null;
  }
  function setLayout(mode) {
    const plan=planFor(mode);
    if(plan===active)return;
    architecture.setRemoved(plan.removed);
    extraGreens(mode,plan.removed);
    plantings.setPoints(plan.added);
    coast.paint(mode,plan.removed);
    active=plan;
  }
  function analysis(enabled) {
    architecture.analysis(enabled);
    plantings.analysis(enabled);
    for(const group of baseTrees)group.analysis(enabled);
  }
  return {
    graph,architecture,setLayout,invalidateLayout,analysis,
    get buildings(){return active?.wind.buildings??standing;},
    treePoints:()=>active?.wind.trees??fixedTrees,
    windPlan:mode=>planFor(mode).wind
  };
}
