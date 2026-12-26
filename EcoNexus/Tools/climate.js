// Local solar time in hours. The declination and cloud attenuation rule
// approximate a short idealized day, without longitude or equation of time.
// Coordinates are east, north and up, all other model angles use degrees.
function solarPosition(config={}) {
  const rad=Math.PI/180;
  const phi=Math.max(-90,Math.min(90,config.lat??37.5))*rad;
  const hour=config.hour??14, day=config.day??180;
  const h=(hour-12)*15*rad;
  const declination=23.44*rad*Math.sin((day-81)*2*Math.PI/365);
  const c=Math.cos(declination),s=Math.sin(declination);
  const x=-c*Math.sin(h);
  const y=s*Math.cos(phi)-c*Math.cos(h)*Math.sin(phi);
  const z=Math.min(1,Math.max(-1,s*Math.sin(phi)+c*Math.cos(h)*Math.cos(phi)));
  const cloud=Math.max(0,Math.min(1,config.cloud??0));
  const elevation=Math.asin(z)/rad;
  const clear=1000*Math.max(0,z)**1.15;
  const irradiance=z<=1e-8?0:config.autoSun?clear*(1-.75*cloud**3):Math.max(0,Math.min(1000,config.solar??800));
  return {x,y,z,elevation,irradiance,diffuse:.20+.65*cloud};
}

// Surface °C, and plant-available water in mm per horizontal cell.
// Without the optional environment, use the original constant-sun experiment.
function computeClimate(cells, mode, {minutes, sun, water, infiltration = null, dx=20, exposure=null, env=null, frames=null, roof=null, wall=null}) {
  const side = cells.length===16384 ? 128 : 32, n = side * side, area=dx*dx;
  if (cells.length !== n || ![0,1,2,3].includes(mode) || ![20,80].includes(dx) ||
      (exposure!==null && exposure.length!==n) ||
      ![minutes,sun,water].every(Number.isFinite) || minutes < 0 || minutes > 360 ||
      sun < 0 || sun > 1000 || water < 0 || water > 100 ||
      (infiltration !== null && infiltration.length !== n)) {
    throw new Error('일사량, 시간, 토양 수분 또는 배치 자료를 확인하세요.');
  }
  const air = env?.air??28, capacity = 180000; // areal heat capacity, J m⁻² K⁻¹
  const loss = 17, exchange = 4*(20/dx)**2; // same effective diffusivity at 20 and 80 m
  const latent = 2450000;            // J m⁻² per mm of evapotranspiration
  const properties = { // assumed albedo, shaded fraction
    urban:[.17,.08], road:[.10,.02], grass:[.22,.25], crop:[.23,.10], green:[.22,.50],
    forest:[.14,.63], wetland:[.16,.22]
  };
  const flags = [null, 'green_a', 'green_b', 'green_custom'];
  // Coefficients are project assumptions for scenario comparison.
  const species=mode===3?env?.species:'broadleaf';
  const leaf=species==='pine'?[.15,.83,.86]:species==='shrub'?[.24,.53,.69]:[.22,1,1];
  const density=env&&mode===3?Math.max(0,Math.min(2,env.density??1)):1;
  const treeHeight=env&&mode===3?Math.min(species==='shrub'?3.5:35,Math.max(.1,env.height??10)):10;
  const parkShade=Math.min(.91,1-Math.exp(-Math.LN2*leaf[1]*density*(treeHeight/10)**.6));
  const plantUse=Math.min(1.12,leaf[2]*Math.sqrt(density));
  const nightLoss=(1-.85*Math.min(1,Math.max(0,env?.cloud??0)))*36;
  const emissivity=new Float32Array(n), transmission=new Float64Array(n), evaporative=new Float64Array(n);
  const temperature = new Float64Array(n).fill(air);
  const vegetation = new Float64Array(n).fill(-1); // -1 means no vegetation model
  const converted = new Float32Array(n);
  const leafCover = new Float32Array(n);
  const storage = new Float64Array(n);
  const initial = new Float64Array(n);
  const soil = new Float64Array(n);
  const flux = new Float64Array(n);
  const absorbed = new Float64Array(n);
  const potential = new Float64Array(n);
  const land = [], from = [], to = [];
  let input = 0, rejected = 0, newGreen = 0, roofArea=0, wallArea=0;
  for (let i = 0; i < n; i++) {
    const c = cells[i];
    const kind=c.land_type;
    if (kind === 'river' || kind==='sea') continue;
    // An 80 m cell can hold an unmodified residence and 15 other 20 m plots.
    const green = mode && (side===128 || (kind==='urban' && !c.residential))
      ? Number(c[flags[mode]]??0) : 0;
    const pervious=(1-green)*(1-c.impervious_fraction)+green*.95;
    const irradiance=sun*(exposure?.[i]??1);
    const extra = infiltration === null ? 0 : infiltration[i];
    if (!Object.hasOwn(properties, kind) || !(pervious >= 0 && pervious <= 1) ||
        !(green>=0 && green<=1) || !Number.isFinite(irradiance) || irradiance<0 ||
        !Number.isFinite(extra) || extra < 0) throw new Error('셀 물성값을 확인하세요. '+i);
    const [albedo, shade] = properties[kind];
    const garden=Math.min(1-green,roof?.[i]??0);
    const facades=wall?.[i]??0;
    const passive=1-green-garden;
    // Walls are vertical. They can shade and evaporate, without adding
    // ground area or multiplying horizontal solar energy by wall area.
    const screen=passive*(1-Math.exp(-.13*facades));
    const leafy=Math.min(1,screen+garden);
    roofArea+=(roof?.[i]??0)*area;
    wallArea+=facades*area;
    const daylight = irradiance * (1 - shade);
    const parkLight=irradiance*(1-parkShade);
    converted[i] = +green;
    newGreen += converted[i];
    transmission[i]=(passive-.53*screen)*(1-albedo)*(1-shade)+green*(1-leaf[0])*(1-parkShade)+garden*.74*.81;
    absorbed[i]=transmission[i]*irradiance;
    emissivity[i]=Math.min(1,.72+green*.23+leafy*.20+pervious*.075);
    input+=absorbed[i];
    storage[i]=8*pervious+12*garden+2*screen;
    const supply = storage[i] * water / 100 + extra;
    initial[i] = soil[i] = Math.min(storage[i], supply);
    rejected += supply - initial[i];
    evaporative[i]=.72*Math.min(1,pervious+green*.95*(plantUse-1)+.93*garden+.45*screen);
    potential[i]=evaporative[i]*absorbed[i];
    const existing = ['grass','crop','forest','wetland'].includes(kind) ? passive : 0;
    leafCover[i]=existing+green+garden;
    if(leafCover[i])vegetation[i]=Math.min(1,(green*Math.min(1,parkLight/400)+existing*Math.min(1,daylight/400)+garden*Math.min(1,irradiance*.81/400))/(existing+green+garden));
    land.push(i);
    if (i % side && !['sea','river'].includes(cells[i-1].land_type)) {
      from.push(i-1); to.push(i);
    }
    if (i >= side && !['sea','river'].includes(cells[i-side].land_type)) {
      from.push(i-side); to.push(i);
    }
  }

  // Explicit stepping. Even at 120 s the sum of all exchange weights is
  // (17+4*4)*120/180000 = 0.022. Every shared edge cancels in the heat budget.
  const duration = minutes * 60;
  const steps = Math.ceil(duration / 120);
  const dt = steps ? duration / steps : 0;
  const available = i => storage[i] > 0 ? Math.min(1, soil[i] / (.60 * storage[i])) : 0;
  let released = 0, evaporated = 0, frame=0;
  if(frames)input=0;
  for (let step = 0; step < steps; step++) {
    if(frames&&frame<frames.length&&frames[frame].first===step){
      const phase=frames[frame++];
      const weight=(phase.last-phase.first)/steps;
      let watts=0;
      for(const i of land){
        const gain=transmission[i]*phase.sun*phase.weights[i];
        // Net outgoing longwave cooling is relative to the sky. It is
        // reduced by clouds, and does not drive latent water losses.
        absorbed[i]=gain-(phase.night?nightLoss*emissivity[i]:0);
        watts+=absorbed[i];
        potential[i]=evaporative[i]*gain;
      }
      input+=weight*watts;
    }
    flux.fill(0);
    for (let k = 0; k < from.length; k++) {
      const a = from[k], b = to[k];
      const q = exchange * (temperature[b] - temperature[a]);
      flux[a] += q;
      flux[b] -= q;
    }
    let stepReleased = 0, stepEvap = 0;
    for (let k = 0; k < land.length; k++) {
      const i = land[k];
      const sensible = loss * (temperature[i] - air);
      const evap = Math.min(soil[i], potential[i] * available(i) * dt / latent);
      soil[i] -= evap;
      stepEvap += evap;
      stepReleased += sensible * dt;
      temperature[i] += ((absorbed[i] - sensible + flux[i])*dt - latent*evap) / capacity;
    }
    evaporated += stepEvap;
    released += stepReleased;
  }
  let heat = 0, used = 0, urbanCount = 0, homeCount = 0, greenCount = 0;
  let urban = 0, homes = 0, urbanMax = -Infinity, score = 0, suitableArea = 0;
  for (const i of land) {
    const t = temperature[i];
    heat += capacity * (t - air);
    used += initial[i] - soil[i];
    if (cells[i].land_type === 'urban') {
      urban += t;
      urbanCount++;
      urbanMax = Math.max(urbanMax,t);
    }
    if (cells[i].residential) {
      homes += t;
      homeCount++;
    }
    if (vegetation[i] >= 0) {
      const comfort = Math.max(0, 1 - Math.abs(t - 28) / 20);
      vegetation[i] *= 100 * comfort * available(i);
      greenCount+=leafCover[i];
      score += vegetation[i]*leafCover[i];
      if (vegetation[i] >= 60) suitableArea += leafCover[i]*area;
    }
  }
  // Per-area residuals over land. Convert millimetres to cubic metres.
  return {
    temperature, vegetation, converted, initial, soil, storage, newGreen, leafCover,roofArea,wallArea,
    urbanCount, landCount:land.length, landMean:land.length ? air+heat/(capacity*land.length) : null,
    urbanMean: urbanCount ? urban/urbanCount : null, urbanMax: urbanCount ? urbanMax : null,
    homeMean: homeCount ? homes/homeCount : null, vegetationMean: greenCount ? score/greenCount : null,
    vegetatedArea:greenCount*area, suitableArea, evaporation:evaporated*area/1000, excess:rejected*area/1000,
    energyResidual: (input*duration - released - latent*evaporated - heat)/(land.length || 1),
    waterResidual: (used - evaporated)/(land.length || 1)
  };
}

// Shade follows the terrain horizon and the buildings that remain in
// a particular layout. The default direction reproduces the old SW test.
function climateSunlight({cells,dx,x=0,y=0,side,buildings,buildingsByPlan},mode,solar){
  const n=cells.length;
  const ratio=new Float32Array(n);
  const sun=solar||{x:-.5,y:-.5,z:Math.SQRT1_2,diffuse:.2};
  if(sun.z<=1e-8)return ratio;
  const rise=new Float32Array(n),mask=new Float32Array(n);
  const sky=sun.diffuse??.2;
  const slopeX=-sun.x, slopeY=-sun.y, horizontal=Math.hypot(slopeX,slopeY);
  const major=Math.max(Math.abs(slopeX),Math.abs(slopeY),1e-12);
  const stepX=slopeX<0?-1:1,stepY=slopeY<0?-1:1;
  const advanceX=Math.abs(slopeX)>=Math.abs(slopeY);
  const along=advanceX?stepX:side*stepY;
  const across=advanceX?side*stepY:stepX;
  const mix=Math.min(Math.abs(slopeX),Math.abs(slopeY))/major;
  const drop=dx*sun.z/major;
  const height=i=>Math.max(0,cells[i].elevation_m);
  for(let j=0;j<side;j++)for(let i=0;i<side;i++){
    const col=stepX>0?i:side-1-i,row=stepY>0?j:side-1-j,k=col+row*side;
    const E=col<side-1?k+1:k,W=col?k-1:k;
    const N=row<side-1?k+side:k,S=row?k-side:k;
    const gx=(height(E)-height(W))/(dx*(E-W));
    const gy=(height(N)-height(S))/(dx*((N-S)/side));
    const incidence=(sun.z+gx*slopeX+gy*slopeY)/(Math.max(.27,sun.z)*Math.sqrt(1+gx*gx+gy*gy));
    let horizon=0;
    if(advanceX?i:j){
      const p=k-along;
      const a=rise[p],b=(advanceX?j:i)?rise[p-across]:0;
      horizon=a+(b-a)*mix-drop;
    }
    const direct=horizon>height(k)?0:Math.min(1.55,Math.max(0,incidence));
    rise[k]=Math.max(height(k),horizon);
    ratio[k]=sky+(1-sky)*direct;
  }
  // Project the swept length of a roof across grid cells, capped at
  // eight times its height for near-horizon sun. Soften overlapping shadows.
  if(horizontal<1e-8)return ratio;
  const shadowDir=Math.atan2(slopeY,slopeX);
  const factor=Math.min(8,horizontal/sun.z),u=slopeX/horizontal,v=slopeY/horizontal;
  const maxX=x+side*dx,maxY=y+side*dx;
  for(const b of buildingsByPlan?.[mode]??buildings??[]){
    const length=b.h*factor,ex=b.x+length*u,ey=b.y+length*v;
    if(Math.max(b.x,ex)<x||Math.min(b.x,ex)>maxX||Math.max(b.y,ey)<y||Math.min(b.y,ey)>maxY)continue;
    const angle=(b.angle||0)-shadowDir;
    const span=Math.abs(Math.sin(angle))*b.w+Math.abs(Math.cos(angle))*b.d;
    const steps=Math.max(1,Math.ceil(3*length/dx));
    const amount=span*length/(steps*dx*dx);
    for(let j=0;j<steps;j++){
      const offset=length*(j+.5)/steps;
      const a=Math.floor((b.x+offset*u-x)/dx),d=Math.floor((b.y+offset*v-y)/dx);
      if(a>=0&&d>=0&&a<side&&d<side)mask[a+side*d]+=amount;
    }
  }
  for(let i=0;i<n;i++)ratio[i]=sky+(ratio[i]-sky)*Math.exp(-mask[i]);
  return ratio;
}

// This entry point is shared with the optimizer. Only its four named
// functions are needed in a worker. The optional rainfall link supplies
// a depth in mm for each cell of this layout, at the start of the run.
function climateTrial(atlas,mode,env={},options={}){
  const {minutes=180,water=70,infiltration=null}=options;
  const {cells,dx,x=0,y=0,buildings,buildingsByPlan}=atlas;
  const n=cells.length,side=atlas.side??Math.sqrt(n),area=dx*dx;
  const roof=new Float64Array(n),wall=new Float64Array(n);
  const roofRate=mode===3?Math.min(1,Math.max(0,env.roof??0)):0;
  const wallRate=mode===3?Math.min(1,Math.max(0,env.wall??0)):0;
  if(roofRate||wallRate)for(const b of buildingsByPlan?.[mode]??buildings??[]){
    const i=Math.floor((b.x-x)/dx),j=Math.floor((b.y-y)/dx);
    if(i<0||j<0||i>=side||j>=side)continue;
    const k=i+side*j;
    roof[k]+=roofRate*b.w*b.d/area;
    wall[k]+=wallRate*2*(b.w+b.d)*b.h/area;
  }
  // Interval ends at the selected hour. Sample the sun at the midpoint
  // of each segment no longer than 1h. A night segment has no shortwave.
  const frames=[], exposure=new Float32Array(n);
  const duration=Math.max(0,minutes)/60, end=env.hour??14;
  const steps=Math.ceil(minutes*.5), segments=Math.max(1,Math.ceil(duration));
  let meanSun=0;
  for(let j=0;j<segments;j++){
    const first=Math.round(steps*j/segments),last=Math.round(steps*(j+1)/segments);
    const t=end-duration*(steps?1-(first+last)/(2*steps):0);
    const day=(env.day??180)+Math.floor(t/24);
    const light=solarPosition({...env,day,hour:(t+24)%24});
    const weights=climateSunlight({...atlas,side},mode,light);
    const weight=steps?(last-first)/steps:1;
    const watts=light.irradiance*weight;
    meanSun+=watts;
    for(let i=0;i<n;i++)exposure[i]+=weights[i]*watts;
    frames.push({first,last,sun:light.irradiance,weights,night:light.z<=1e-8});
  }
  if(meanSun>0)for(let i=0;i<n;i++)exposure[i]/=meanSun;
  const result=computeClimate(cells,mode,{minutes,sun:Math.min(1000,meanSun),water,infiltration,dx,exposure,env,frames,roof,wall});
  return {...result,exposure,meanSun,roof,wall};
}

// The regional flood tool exports two scenarios. Recompute all four for the
// exact selected extent, including 30 minutes of recession, on a worker.
function climateRainWorker({data:{cells,options}}){
  for(let mode=0;mode<4;mode++){
    const model=createHydroModel(cells,mode,options);
    for(let t=0;t<options.minutes+30;t++)model.step(60,t<options.minutes?options.rate:0);
    const m=model.metrics();
    if(!Number.isFinite(m.residual)||Math.abs(m.residual)>Math.max(1e-5,m.rain*1e-10)){
      throw new Error('침투량 계산을 확인할 수 없습니다.');
    }
    postMessage(model.infiltrationMm,[model.infiltrationMm.buffer]);
  }
  close();
}

function createClimateController(effects, coast, repaint, choose, getInfiltration = () => null) {
  const lab = el('climateLab');
  const input = ['climateTime','climateSun','climateWater'].map(el);
  const link = el('climateRain');
  const environment=()=>typeof envSettings==='function'?envSettings():{
    lat:37.5,day:180,hour:14,air:28,cloud:0,solar:+input[1].value,autoSun:false,
    species:'broadleaf',height:10,density:1,roof:0,wall:0
  };
  const fmtClock=h=>{
    const t=(Math.round(h*60)%1440+1440)%1440;
    return String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0');
  };
  const clock=el('climateHour'),arc=el('climateArc').getContext('2d');
  function solarStrip(env,minutes){
    const p=solarPosition(env), hour=env.hour;
    const text=fmtClock(hour)+' · '+(p.elevation>0?'태양 고도 '+p.elevation.toFixed(1)+'°':'야간')+' · 기온 '+env.air+'°C';
    el('climateSky').textContent=text;
    clock.setAttribute('aria-valuetext',text);
    if(!arc)return;
    const x=h=>21+418*h/24,y=a=>57-50*Math.max(0,a)/90;
    arc.clearRect(0,0,460,96);
    arc.strokeStyle='#9abbce4f';arc.lineWidth=1;arc.font='18px "Segoe UI",sans-serif';
    arc.textAlign='center';arc.fillStyle='#a7c7d9';
    for(let j=0;j<=24;j+=6){
      arc.fillText(String(j),x(j),89);
      arc.beginPath();arc.moveTo(x(j),6);arc.lineTo(x(j),57);arc.stroke();
    }
    arc.fillStyle='#3d5875';arc.fillRect(x(0),57,418,3);
    const path=new Path2D();
    for(let i=0;i<=96;i++){
      const h=i/4,sun=solarPosition({...env,hour:h});
      const point=y(sun.elevation);
      if(i)path.lineTo(x(h),point);else path.moveTo(x(h),point);
    }
    arc.strokeStyle='#f9c371';arc.lineWidth=2.5;arc.stroke(path);
    path.lineTo(x(24),57);path.lineTo(x(0),57);path.closePath();
    const sky=arc.createLinearGradient(0,4,0,58);
    sky.addColorStop(0,'#f3ae4987');sky.addColorStop(1,'#ffca6612');
    arc.fillStyle=sky;arc.fill(path);
    const start=hour-minutes/60;
    arc.fillStyle='#69e8dc';
    if(start<0)arc.fillRect(x(24+start),57,x(24)-x(24+start),5);
    arc.fillRect(x(Math.max(0,start)),57,x(hour)-x(Math.max(0,start)),5);
    arc.fillStyle=p.z>0?'#ffe299':'#a4d4fa';
    arc.fillRect(x(hour)-1,5,2,53);
    arc.beginPath();arc.arc(x(hour),y(p.elevation),6.3,0,2*Math.PI);
    arc.fill();arc.strokeStyle='#0b2838';arc.stroke();
  }
  clock.oninput=()=>solarStrip({...environment(),hour:+clock.value},+input[0].value);
  clock.onchange=()=>{
    if(typeof setEnvironment==='function')setEnvironment({hour:+clock.value});
    else sync();
  };
  const names = ['원본', 'A 하천 주변형', 'B 분산형', '내 배치'];
  const colors = ['#ffbf75','#6ff1d1','#89baff','#d8a7ff'];
  const rows = names.map((name,i) => {
    const row = document.createElement('button');
    row.className = 'climateRow';
    row.style.setProperty('--series',colors[i]);
    row.innerHTML = '<span>'+name+'</span><strong></strong><strong></strong>';
    row.onclick = () => choose(i);
    el('climateRows').append(row);
    return row;
  });
  const palettes = [
    ['#1684cc','#1bcfbd','#b9e68e','#ffda5e','#ff8547','#de3a50','#942968'],
    ['#bd603b','#efa250','#f6e797','#7cdf92','#0b9e75'],
    ['#1477ff','#2be9fa','#c2d0d6','#ff9847','#fa314f']
  ];
  const scales = [['28','34','40','46','52','58','64°C'], ['0','25','50','75','100점'],['−10','−2.5','0','+2.5','+10°C']];
  const neutral = new THREE.Color('#35455a'), color = new THREE.Color();
  // The central terrain has four triangles per cell. Share its positions,
  // changing only the overlay colours. Keep buildings and crowns in front.
  const geo = new THREE.BufferGeometry();
  const positions = coast.core.geometry.getAttribute('position');
  geo.setAttribute('position',positions);
  const tint = new THREE.BufferAttribute(new Float32Array(positions.count*4),4);
  geo.setAttribute('climateTint',tint);
  const map = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent:true, depthWrite:false, depthTest:true,
    vertexShader:`
      attribute vec4 climateTint;
      varying vec4 shade;
      void main(){
        shade = climateTint;
        vec4 clip = projectionMatrix * modelViewMatrix * vec4(position,1.);
        // Bias the depth test for road markings without moving the terrain.
        float slope = abs(normalize(cameraPosition-position).y);
        clip.z += projectionMatrix[3][2] * .58 / (max(clip.w,1.) * max(.4,slope));
        gl_Position = clip;
      }
    `,
    fragmentShader:`
      varying vec4 shade;
      void main(){
        gl_FragColor = shade;
        #include <colorspace_fragment>
      }
    `
  }));
  map.name = 'Surface temperature and vegetation suitability';
  map.visible = false;
  effects.add(map);
  const scopeControl=el('climateScope');
  let active=false, view=0, results=[], forcing, rainInput=null, scope, atlas;
  let tMin=28,tSpan=6,rainKey='',solarTimer;
  let probe=-1, meshScope='', rainJob=null, stormCache=null, sliderTimer;
  const core=()=>scope==='core';
  const area=v=>Math.round(v).toLocaleString('ko-KR');
  const signed=v=>(v>=.005?'+':'')+(Math.abs(v)<.005?0:v).toFixed(2);
  const wet=c=>c.land_type==='sea'||c.land_type==='river';
  const rgba=new Uint8Array(128*128*4),tex=new THREE.DataTexture(rgba,128,128);
  tex.magFilter=tex.minFilter=THREE.NearestFilter;
  tex.colorSpace=THREE.SRGBColorSpace;
  const terrain=new THREE.PlaneGeometry(1,1,256,256);
  const field=new THREE.Mesh(terrain,new THREE.MeshBasicMaterial({
    transparent:true,depthWrite:false,depthTest:false,toneMapped:false,map:tex,alphaTest:.01
  }));
  field.renderOrder=4;
  const wide=new THREE.Group();
  wide.visible=false;
  wide.add(field);
  effects.add(wide);
  const line=new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(
    Array.from({length:4},()=>new THREE.Vector3())),
    new THREE.LineBasicMaterial({color:'#ffffff',depthWrite:false,depthTest:false,transparent:true}));
  line.visible=false;line.renderOrder=6;
  wide.add(line);
  let border;
  function geometry(){
    if(core()||meshScope===scope)return;
    meshScope=scope;
    const {x,y,side,dx}=atlas,w=side*dx, {uv,position}=terrain.attributes;
    const outline=[];
    for(let i=0;i<uv.count;i++){
      const u=x+w*uv.getX(i),v=y+w*uv.getY(i);
      position.setXYZ(i,u,coast.ground(u,v)+1,-v);
    }
    position.needsUpdate=true;
    terrain.computeBoundingSphere();
    for(const [a,b,du,dv] of [[x,y,w,0],[x+w,y,0,w],[x+w,y+w,-w,0],[x,y+w,0,-w]]){
      for(let i=0;i<256;i++){
        const u=a+du*i/256,v=b+dv*i/256;
        outline.push(new THREE.Vector3(u,coast.ground(u,v)+1,-v));
      }
    }
    if(!border){
      border=new THREE.LineLoop(new THREE.BufferGeometry(),
        new THREE.LineBasicMaterial({color:'#9aede5',depthTest:false,depthWrite:false,transparent:true,opacity:.63}));
      border.renderOrder=5;
      wide.add(border);
    }
    border.geometry.setFromPoints(outline);
    border.geometry.computeBoundingSphere();
  }
  function panel(name){
    lab.dataset.panel=name;
    el('climateSetupTab').setAttribute('aria-pressed',String(name==='setup'));
    el('climateResultTab').setAttribute('aria-pressed',String(name==='result'));
  }
  function paint(state){
    const palette=palettes[view].map(c=>new THREE.Color(c));
    for(let i=0;i<atlas.cells.length;i++){
      const delta=state.temperature[i]-results[0].temperature[i];
      const vacant=view===1&&state.vegetation[i]<0;
      const p=view===0?(state.temperature[i]-tMin)/tSpan:
              view===1?state.vegetation[i]/25:2+2*Math.sign(delta)*Math.sqrt(Math.abs(delta)/10);
      const fraction=Math.min(palette.length-1,Math.max(0,p));
      const index=Math.min(palette.length-2,Math.floor(fraction));
      if(vacant)color.copy(neutral);
      else color.copy(palette[index]).lerp(palette[index+1],fraction-index);
      let alpha=core()?.84:.72;
      if(vacant)alpha=.40;
      if(view===2)alpha=Math.abs(delta)<.005?0:.38+.58*Math.min(1,Math.abs(delta)/2);
      if(wet(atlas.cells[i]))alpha=0;
      if(core()){
        for(let j=i*12;j<(i+1)*12;j++)tint.setXYZW(j,color.r,color.g,color.b,alpha);
      }else{
        const srgb=color.getHex(THREE.SRGBColorSpace);
        rgba[4*i]=srgb>>16;rgba[4*i+1]=(srgb>>8)&255;rgba[4*i+2]=srgb&255;rgba[4*i+3]=Math.round(alpha*255);
      }
    }
    if(core())tint.needsUpdate=true;
    else tex.needsUpdate=true;
  }
  function syncCell(picked=false){
    el('climateCell').hidden=!active||!core()||selected<0;
    const point=el('climatePoint');
    point.hidden=!active||core();
    if(!active)return;
    const state=results[layout];
    if(!state)return;
    function readout(i){
      if(wet(atlas.cells[i]))return '물 표면 제외';
      if(view===0)return state.temperature[i].toFixed(2)+' °C';
      if(view===2)return signed(state.temperature[i]-results[0].temperature[i])+' °C';
      return state.vegetation[i]<0?'대상 외':state.vegetation[i].toFixed(1)+'점';
    }
    if(core()){
      if(selected<0)return;
      if(picked&&getComputedStyle(el('climateTabs')).display!=='none')panel('none');
      el('climateCellLabel').textContent=['지표 온도','식생 적합도','원본 대비'][view];
      el('climateCellValue').textContent=readout(selected);
      return;
    }
    if(probe<0){
      point.textContent='지도에서 한 지점을 눌러 원본과 비교하세요.';
      return;
    }
    const c=atlas.cells[probe], f=state.converted[probe];
    const label=f===1?'새 녹지':palette[c.land_type]||c.land_type;
    const lines=['('+probe%128+', '+(probe>>7)+') '+label+' · '+readout(probe)];
    if(!wet(c)){
      const a=results[0].temperature[probe],b=state.temperature[probe];
      lines.push('원본 '+a.toFixed(2)+' → '+b.toFixed(2)+'°C ('+signed(b-a)+')');
      lines.push('수분 '+state.soil[probe].toFixed(2)+' mm · 표고 '+c.elevation_m.toFixed(1)+' m');
      if(f>0)lines.push('추가 녹지 '+area(f*atlas.dx**2)+' m²');
      const garden=state.roof[probe],wall=state.wall[probe];
      if(garden>0||wall>0)lines.push('옥상 '+area(garden*atlas.dx**2)+' · 벽면 '+area(wall*atlas.dx**2)+' m²');
    }
    point.textContent=lines.join('\n');
  }
  function inspect(x,y){
    if(!active||core())return false;
    const {side,dx}=atlas;
    const col=Math.floor((x-atlas.x)/dx),row=Math.floor((y-atlas.y)/dx);
    const inside=col>=0&&row>=0&&col<side&&row<side;
    line.visible=inside;
    probe=inside?row*side+col:-1;
    if(inside){
      const p=line.geometry.attributes.position;
      [[0,0],[1,0],[1,1],[0,1]].forEach(([i,j],k)=>{
        const u=atlas.x+(col+i)*dx,v=atlas.y+(row+j)*dx;
        p.setXYZ(k,u,coast.ground(u,v)+1.5,-v);
      });
      p.needsUpdate=true;
      line.geometry.computeBoundingSphere();
      panel('result');
    }
    syncCell();
    if(inside){
      const box=el('climateResult');
      box.scrollTop=box.scrollHeight;
    }
    repaint(false);
    return inside;
  }
  function report(){
    const state=results[layout], veg=view===1;
    const env=forcing.env;
    const meanSun=state.meanSun;
    clock.value=env.hour;solarStrip(env,forcing.minutes);
    el('climatePeriod').textContent=fmtClock(env.hour-forcing.minutes/60)+'–'+fmtClock(env.hour)+' 평균 '+Math.round(meanSun)+' W/m²';
    tSpan=meanSun<35?.5:Math.max(1,Math.ceil(meanSun/140));
    tMin=meanSun<35?Math.floor(env.air)-2:Math.floor(env.air)-(meanSun<300?1:0);
    scales[0]=Array.from({length:7},(_,i)=>(tMin+i*tSpan)+(i===6?'°C':''));
    names[3]=typeof planLabel==='function'?planLabel():'내 배치';
    for(const [i,id] of ['climateTempMap','climateVegMap','climateDiffMap'].entries()){
      el(id).setAttribute('aria-pressed',String(i===view));
    }
    el('climateRamp').style.background='linear-gradient(90deg,'+palettes[view].join(',')+')';
    el('climateScale').innerHTML=scales[view].map(s=>'<span>'+s+'</span>').join('');
    el('climateMapNote').textContent=veg?'회색은 식생 평가 대상에서 제외한 땅입니다.':
      view===2?(layout?'파랑은 원본보다 낮고 빨강은 높습니다. 0.005°C 미만의 차이는 숨깁니다.':'다른 배치를 선택해 원본과 비교하세요.'):
      meanSun<1?'밤에는 하늘로 빠져나가는 열과 구름의 영향을 반영합니다.':
      '경사와 시간에 따른 지형·건물 그늘을 반영합니다.';
    el('climateTitle').textContent=veg?'식생 적합도 비교':'평균 지표 온도';
    el('climateUnits').textContent=veg?'점 · ha':'°C';
    el('climateFirst').textContent=veg?'평균 점수':'도시';
    el('climateSecond').textContent=veg?'60점 이상':core()?'주거지':'육지 전체';
    rows.forEach((row,i)=>{
      const s=results[i];
      row.setAttribute('aria-pressed',String(i===layout));
      row.children[0].textContent=names[i];
      row.children[1].textContent=veg?s.vegetationMean.toFixed(1):s.urbanMean.toFixed(2);
      row.children[2].textContent=veg?(s.suitableArea/10000).toFixed(2):(core()?s.homeMean:s.landMean).toFixed(2);
    });
    el('climateSummary').textContent=veg
      ? '식생 면적에 따라 가중 평균합니다. 평가 대상은 배치별로 다릅니다.'
      : core()?'전환 전 도시 599칸과 주거지 64칸을 고정해 비교합니다.':
        atlas.dx+' m 격자 · 기존 도시 '+area(state.urbanCount)+'칸과 육지 '+area(state.landCount)+'칸을 고정해 비교합니다.';
    const diff=core()?state.homeMean-results[0].homeMean:state.urbanMean-results[0].urbanMean;
    const delta=(core()?'주거지':'도시')+' 평균 '+(Math.abs(diff)<.005?'차이 0.005°C 미만':signed(diff)+'°C');
    el('climateDelta').textContent=names[layout]+' · '+(veg
      ? '평가 면적 '+(state.vegetatedArea/10000).toFixed(2)+' ha · 증발산 '+area(state.evaporation)+' m³'
      : '도시 최고 '+state.urbanMax.toFixed(2)+'°C'+(layout?' · '+delta:''));
    const gardens=el('climateGarden');
    gardens.hidden=state.roofArea+state.wallArea<.01;
    gardens.textContent='옥상 '+area(state.roofArea)+' m² · 벽면 '+area(state.wallArea)+' m²';
    paint(state);
    syncCell();
    repaint(false);
  }
  function stopRain(){
    rainJob?.terminate();
    rainJob=null;
  }
  function wideRain(){
    const get=id=>el('rg'+id).value;
    const options={dx:atlas.dx,minutes:+get('Minutes'),rate:+get('Rain'),
      boundary:get('Boundary'),greenEffect:get('Effect'),drainage:+get('Drainage'),
      clogging:+get('Clogging'),evaporation:+get('Evap')};
    const {species,height,density,roof,wall}=environment();
    options.planting={species,height,density,roof,wall};
    const key=JSON.stringify(options);
    if(key!==rainKey)stopRain();
    rainKey=key;
    const label=options.rate+' mm/h · '+options.minutes+'분 · 이후 30분';
    if(stormCache?.key===key)return stormCache;
    if(!link.checked||rainJob)return {label};
    function failed(){
      stopRain();
      link.checked=false;
      sync();
      el('climateRainNote').textContent='침투량 연계 실패 · 초기 수분만 적용했습니다.';
    }
    let url;
    try{
      const src=[createDrainNetwork,createHydroModel,climateRainWorker]
        .map(fn=>fn.toString()).join('\n')+'\nonmessage=climateRainWorker;';
      url=URL.createObjectURL(new Blob([src],{type:'text/javascript'}));
      const worker=rainJob=new Worker(url);
      const byLayout=[];
      worker.onmessage=e=>{
        if(worker!==rainJob)return;
        byLayout.push(e.data);
        if(byLayout.length===4){
          stopRain();
          stormCache={key,options,label,byLayout};
          sync();
        }else el('climateRainNote').textContent='침투량 계산 중 '+byLayout.length+'/4 · 현재 초기 수분만 반영';
      };
      worker.onerror=e=>{e.preventDefault();if(rainJob===worker)failed();};
      worker.postMessage({cells:atlas.cells,options});
    }catch{
      stopRain();
      link.checked=false;
      return {label:'이 환경에서는 광역 강우 연계를 사용할 수 없습니다.'};
    }finally{
      if(url)URL.revokeObjectURL(url);
    }
    return {label};
  }
  function sync(){
    if(!active)return;
    clearTimeout(sliderTimer);
    if(scope!==scopeControl.value||!atlas){
      stopRain();
      if(scope!==scopeControl.value)link.checked=false;
      scope=scopeControl.value;
      atlas=core()?{cells,x:0,y:0,dx:20,side:32,buildingsByPlan:
        typeof buildingPlans==='function'?[0,1,2,3].map(i=>buildingPlans(i).buildings):undefined
      }:wideData(scope);
      results=[];rainInput=null;
      probe=-1;line.visible=false;
      geometry();
    }
    map.visible=core();
    wide.visible=!core();
    const [minutes,,water]=input.map(i=>Number(i.value));
    const env=environment(), sun=Math.round(solarPosition(env).irradiance);
    const envKey=JSON.stringify(env);
    input[1].value=env.autoSun?sun:env.solar;
    input[1].title='직접 움직이면 자동 일사가 수동으로 전환됩니다.';
    if(!link.checked)stopRain();
    const rain=core()?getInfiltration():wideRain();
    link.disabled=!rain;
    if(!rain)link.checked=false;
    const linked=link.checked&&rain?.byLayout?rain:null;
    el('climateRainLabel').textContent=core()?'직전 강우의 침투량 더하기':'광역 강우 조건으로 침투량 계산';
    el('climateRainNote').textContent=rainJob?'침투량 계산 중 · 현재 초기 수분만 반영':
      rain?(linked?'적용 중 · ':'')+rain.label:'강우·침수 계산을 마치면 연결할 수 있습니다.';
    el('climateCSV').disabled=!!rainJob;
    el('climateTimeText').textContent=minutes+'분';
    el('climateSunText').textContent=(env.autoSun?'자동 ':sun===0&&env.solar?'야간 ':'')+sun+' W/m²';
    el('climateWaterText').textContent=water+'%';
    if(!forcing||forcing.minutes!==minutes||forcing.envKey!==envKey||forcing.water!==water||
       linked?.byLayout.some((a,i)=>a!==rainInput?.byLayout[i])||(!linked&&rainInput))results=[];
    forcing={minutes,sun,water,env,envKey};
    rainInput=linked;
    for(let i=0;i<4;i++){
      results[i]??=climateTrial(atlas,i,env,{minutes,water,infiltration:linked?.byLayout[i]});
    }
    report();
  }
  function save(){
    sync();
    if(rainJob)return;
    const header=['배치','경과(분)','일사량(W/m²)','초기 수분(%)','강우 연계','열','행','원본 피복',
      '주거지','새 녹지','연결 침투량(mm)','저장 한도(mm)','시작 가용수(mm)','남은 가용수(mm)',
      '증발산량(mm)','지표 온도(°C)','식생 적합도(점)'];
    const spec=rainInput?.options;
    if(!core())header.push('격자 간격(m)','동쪽 위치(m)','북쪽 위치(m)','표고(m)','추가 녹지(m²)','식생 면적(m²)',
      '지형 및 건물 일사 보정비','원본 지표 온도(°C)','원본과 차이(°C)','강우 강도(mm/h)','강우 시간(분)',
      '관거 통수능(%)','빗물받이 막힘률(%)','지표 경계','녹지 효과','증발 설정(mm/h)');
    header.push('계절 기준일(연중 일수)','태양시 종료 시각','위도(도)','기온(°C)','운량 비율','일사 설정','입력 일사량(W/m²)',
      '실험 평균 일사량(W/m²)','수종 가정','수고(m)','식재 밀도 배수','옥상 녹화(m²)','벽면 녹화(m²)');
    const lines=[header.join(',')];
    const env=forcing.env;
    results.forEach((s,m)=>atlas.cells.forEach((c,i)=>{
      if(wet(c))return;
      const row=[names[m],forcing.minutes,forcing.sun,forcing.water,rainInput?'예':'아니오',
        c.i,c.j,c.land_type,c.residential,s.converted[i],rainInput?.byLayout[m][i]??0,
        s.storage[i],s.initial[i],s.soil[i],s.initial[i]-s.soil[i],s.temperature[i],
        s.vegetation[i]<0?'':s.vegetation[i]];
      if(!core()){
        const {dx,x,y,side}=atlas;
        row.push(dx,x+dx*(i%side+.5),y+dx*(Math.floor(i/side)+.5),c.elevation_m,
          s.converted[i]*dx*dx,s.leafCover[i]*dx*dx,s.exposure[i],results[0].temperature[i],
          s.temperature[i]-results[0].temperature[i],spec?.rate,spec?.minutes,spec?.drainage,
          spec?.clogging,spec?.boundary,spec?.greenEffect,spec?.evaporation);
      }
      const custom=m===3&&s.converted[i]>0;
      row.push(env.day,fmtClock(env.hour),env.lat,env.air,env.cloud,env.autoSun?'자동':'수동',env.autoSun?'':env.solar,
        s.meanSun,custom?env.species:'',custom?env.height:'',custom?env.density:'',
        s.roof[i]*atlas.dx**2,s.wall[i]*atlas.dx**2);
      lines.push(row.join(','));
    }));
    const a=document.createElement('a');
    const csv='\uFEFF'+lines.join('\r\n')+'\r\n';
    a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    a.download='ECO-NEXUS_climate_'+(core()?'':scope+'_')+forcing.minutes+'min_'+forcing.sun+'W_'+forcing.water+'pct.csv';
    document.body.appendChild(a);
    a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }
  for(const i of input){
    i.oninput=()=>{
      if(core()){sync();return;}
      el(i.id+'Text').textContent=i.value+['분',' W/m²','%'][input.indexOf(i)];
      clearTimeout(sliderTimer);sliderTimer=setTimeout(sync,90);
    };
    i.onchange=sync;
  }
  function manualSun(){
    clearTimeout(solarTimer);
    if(typeof setEnvironment==='function')setEnvironment({solar:+input[1].value,autoSun:false});
    else sync();
  }
  input[1].oninput=()=>{
    el('climateSunText').textContent=input[1].value+' W/m²';
    clearTimeout(solarTimer);
    solarTimer=setTimeout(manualSun,150);
  };
  input[1].onchange=manualSun;
  window.addEventListener('env-change',()=>{
    clearTimeout(solarTimer);
    if(active)sync();
    else forcing=null;
  });
  link.onchange=sync;
  ['climateTempMap','climateVegMap','climateDiffMap'].forEach((id,i)=>{
    el(id).onclick=()=>{view=i;sync();};
  });
  el('climateHelp').onclick=()=>el('climateMethod').showModal();
  el('climateClose').onclick=()=>el('climateMethod').close();
  function openPanel(name){
    if(selected>=0)el('hideInfo').click();
    panel(name);
  }
  el('climateSetupTab').onclick=()=>openPanel('setup');
  el('climateResultTab').onclick=()=>openPanel('result');
  el('climateHide').onclick=()=>panel('none');
  el('climateCSV').onclick=save;
  function setActive(on){
    active=on;
    lab.hidden=!on;
    if(on){
      panel('setup');
      sync();
    }else{
      stopRain();
      clearTimeout(sliderTimer);clearTimeout(solarTimer);
      map.visible=wide.visible=false;
      el('climateMethod').close();
      syncCell();
    }
  }
  function invalidateLayout(){
    stopRain();
    stormCache=atlas=forcing=null; results=[];
    sync();
  }
  return {setActive,sync,syncCell,inspect,invalidateLayout};
}
