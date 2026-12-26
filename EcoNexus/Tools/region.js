// The original and selected layouts use identical conditions. Store counts
// for all cutoffs so changing the threshold or clock needs no new run.
function* regionalFrames(map, mode, config) {
  const model = createHydroModel(map, mode, config), reference=mode?createHydroModel(map,0,config):model;
  const cutoffs = [.01,.05,.10,.30];
  const area=(config.dx||20)**2;
  function sample(model,minute,saveNetwork) {
    if (minute) model.step(60, minute <= config.minutes ? config.rate : 0);
    const m = model.metrics();
    const pipeError = m.captured - m.surcharge - m.sewerOutflow - m.pipeStorage;
    if (![m.residual,pipeError].every(v => Number.isFinite(v) && Math.abs(v) < Math.max(1e-5,m.rain*1e-10))) {
      throw new Error('광역 물수지를 확인하지 못했습니다.');
    }
    const land = [0,0,0,0], urban = [0,0,0,0];
    const depth = new Float32Array(map.length);
    for (let i=0;i<map.length;i++) {
      const type = map[i].land_type;
      if (type === 'sea' || type === 'river') continue;
      const h = model.depth[i];
      depth[i] = h;
      for (let n=0;n<cutoffs.length && h>=cutoffs[n];n++) {
        land[n] += area;
        if (type === 'urban') urban[n] += area;
      }
    }
    let pipes;
    if(saveNetwork){
      pipes=new Float32Array(4*model.network.length);
      for(let i=0;i<model.network.length;i++){
        pipes[4*i]=model.pipeFill[i];
        pipes[4*i+1]=model.pipeFlow[i];
        pipes[4*i+2]=model.inletFlow[i];
        pipes[4*i+3]=model.surchargeFlow[i];
      }
    }
    return {minute, depth, land, urban, pipes, rain:m.rain, infiltration:m.infiltration,
      roofStored:m.roofStored,evaporation:m.evaporation, surface:m.surface, pipeStorage:m.pipeStorage,
      sewerOutflow:m.sewerOutflow, seaOutflow:m.seaOutflow, outflow:m.outflow,
      captured:m.captured, surcharge:m.surcharge, sewerRiverOutflow:m.sewerRiverOutflow,
      sewerSeaOutflow:m.sewerSeaOutflow, activeSurcharges:m.activeSurcharges,
      greenArea:model.greenArea,pipeError,
      maxDepth:m.maxDepth, residual:m.residual};
  }
  for(let minute=0;minute<=config.minutes+30;minute++){
    const frame=sample(model,minute,true);
    if(mode)frame.before=sample(reference,minute,false);
    yield frame;
  }
}

function runRegionalWorker({data}) {
  for (const frame of regionalFrames(...data)){
    const transfers=[frame.depth.buffer,frame.pipes.buffer];
    if(frame.before)transfers.push(frame.before.depth.buffer);
    postMessage(frame,transfers);
  }
  close();
}

function copyRainConditions(){
  for(const [dest,src] of Object.entries({Rain:'rainRate',Minutes:'rainMinutes',Boundary:'boundary',Effect:'greenEffect',
      Drainage:'drainage',Clogging:'clogging',Evap:'evaporation'}))el('rg'+dest).value=el(src).value;
}
function createRegionController(effects, coast, repaint, focus, notice) {
  const ui = key => el('rg'+key);
  const names = ['원본','A 하천형','B 분산형','내 배치'];
  if(typeof planLabel==='function')Object.defineProperty(names,3,{get:planLabel});
  const kinds = {urban:'도시',grass:'초지',forest:'산림',road:'도로',wetland:'습지',crop:'농지',
    river:'하천',sea:'바다',green:'새 녹지',home:'주거지'};
  const cutoffs = [1,5,10,30];
  const fmt = v => Math.round(v).toLocaleString('ko-KR');

  const group = new THREE.Group();
  group.visible = false;
  effects.add(group);
  const rgba = new Uint8Array(128*128*4);
  const tex = new THREE.DataTexture(rgba,128,128,THREE.RGBAFormat);
  tex.magFilter = tex.minFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  const colors = [[101,222,241],[33,155,246],[57,90,223],[163,92,226],[255,85,125]];
  let dx=20,x0=-1160,y0=-840,network=[],lookup,geometryScope='',diff=false,showPipes=false;
  const grid = new THREE.PlaneGeometry(1,1,256,256);
  grid.rotateX(-Math.PI/2);
  const pos = grid.attributes.position;
  const uv=grid.attributes.uv;
  const shade = new THREE.Mesh(grid,new THREE.MeshBasicMaterial({map:tex,transparent:true,
    depthWrite:false,toneMapped:false,alphaTest:.01}));
  shade.renderOrder=4;
  group.add(shade);
  function outline(x,y,w,h,color,opacity) {
    const pts=[];
    for(const [a,b,dx,dy] of [[x,y,w,0],[x+w,y,0,h],[x+w,y+h,-w,0],[x,y+h,0,-h]]) {
      for(let k=0,n=Math.ceil(Math.max(w,h)/20);k<n;k++) {
        const u=a+dx*k/n, v=b+dy*k/n;
        pts.push(new THREE.Vector3(u,coast.ground(u,v)+1.3,-v));
      }
    }
    const loop = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({color,transparent:true,opacity,depthTest:false,depthWrite:false}));
    loop.renderOrder=5;
    group.add(loop);
    return loop;
  }
  let border;
  const highlight=outline(0,0,20,20,0xffff95,1);
  highlight.visible=false;
  const conduit=new THREE.Group();
  group.add(conduit);
  let links,markers;
  function setGeometry(){
    const city=ui('Scope').value==='city';
    dx=city?80:20; x0=city?-4640:-1160; y0=city?-3920:-840;
    if(geometryScope===ui('Scope').value)return;
    geometryScope=ui('Scope').value;
    const w=128*dx;
    for(let i=0;i<pos.count;i++){
      const x=x0+w*uv.getX(i),y=y0+w*uv.getY(i);
      pos.setXYZ(i,x,coast.ground(x,y)+(city?2:.75),-y);
    }
    pos.needsUpdate=true;
    grid.computeBoundingSphere();
    if(border){
      group.remove(border);border.geometry.dispose();border.material.dispose();
    }
    border=outline(x0,y0,w,w,0x7bf1fb,.74);
    network=createDrainNetwork(map,dx);
    lookup=new Int32Array(map.length).fill(-1);
    for(const item of [...conduit.children]){
      conduit.remove(item);item.geometry.dispose();item.material.dispose();
    }
    const line=[],points=[],ends=[];
    let inlets=0,river=0,sea=0;
    network.forEach((p,j)=>{
      lookup[p.cell]=j;
      const x=x0+p.x,y=y0+p.y,u=x0+p.toX,v=y0+p.toY;
      const a=[x,coast.ground(x,y)+2,-y],b=[u,coast.ground(u,v)+2,-v];
      line.push(...a,...b);
      points.push(...a);
      if(p.inlet)inlets++;
      if(p.down<0){
        ends.push(...b);
        if(p.receiving==='sea')sea++;else river++;
      }
    });
    ui('Network').textContent=`유입 셀 ${fmt(inlets)}곳 · 하천 방류구 ${river}곳 · 해안 방류구 ${sea}곳. 도로와 도시 피복에서 추정한 중력식 관망입니다.`+
      (city?' 80 m 유입 셀의 유입 능력은 20 m 셀 16개에 해당합니다.':'');
    function geometry(positions){
      const geo=new THREE.BufferGeometry();
      geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
      geo.setAttribute('color',new THREE.Float32BufferAttribute(new Float32Array(positions.length),3));
      return geo;
    }
    const opts={depthWrite:false,depthTest:false,transparent:true,toneMapped:false};
    links=new THREE.LineSegments(geometry(line),new THREE.LineBasicMaterial({...opts,opacity:.72,vertexColors:true}));
    markers=new THREE.Points(geometry(points),new THREE.PointsMaterial({...opts,vertexColors:true,size:city?3.5:4,sizeAttenuation:false}));
    const targets=new THREE.Points(geometry(ends),new THREE.PointsMaterial({...opts,size:7,color:0xffda68,sizeAttenuation:false}));
    links.renderOrder=6;markers.renderOrder=7;targets.renderOrder=8;highlight.renderOrder=10;
    conduit.add(links,markers,targets);
  }
  function showNetwork(frame){
    conduit.visible=showPipes;
    if(!showPipes)return;
    const a=links.geometry.attributes.color,b=markers.geometry.attributes.color;
    const colors=[0x548394,0x5ddffe,0xc484ff,0xff6b36].map(c=>new THREE.Color(c));
    for(let j=0;j<network.length;j++){
      const p=frame?.pipes,k=4*j;
      const level=p?.[k+3]>0?3:p?.[k]>=.999?2:p?.[k+1]>1e-6?1:0;
      let c=colors[level];
      a.setXYZ(2*j,c.r,c.g,c.b);a.setXYZ(2*j+1,c.r,c.g,c.b);
      if(level<2)c=colors[network[j].inlet && config.drainage?1:0];
      b.setXYZ(j,c.r,c.g,c.b);
    }
    a.needsUpdate=b.needsUpdate=true;
  }

  let active=false, map, config, mode=-1, frames=[], index=-1, minute=0, target=0;
  let timer, runner, playback, version=0, peakAt=[0,0,0,0], failed=false;
  let beforePeak=[0,0,0,0];
  const threshold = () => cutoffs.indexOf(+ui('Threshold').value);
  const ready = () => config && frames.length===config.minutes+31;
  function syncCell() {
    if(!active || index<0 || !map) {
      highlight.visible=false;
      ui('Point').textContent='지도에서 지점을 선택해 수심을 확인하세요.';
      return;
    }
    const c=map[index], m=frames[minute];
    const fraction=Number([0,c.green_a,c.green_b,c.green_custom][mode]||0);
    const type=fraction===1?'green':c.residential?'home':c.land_type;
    const label=c.land_type==='river'||c.land_type==='sea' ? '침수 집계 제외'
      : m ? '수심 '+(100*m.depth[index]).toFixed(2)+' cm' : '계산 중';
    const text=[`(${index%128}, ${index>>7}) ${kinds[type]||type} · ${label}`];
    if(fraction>0)text.push('추가 녹지 '+fmt(fraction*dx*dx)+' m²');
    if(m?.before && c.land_type!=='river' && c.land_type!=='sea'){
      text.push('원본 수심 '+(100*m.before.depth[index]).toFixed(2)+' cm');
    }
    const j=lookup[index],p=network[j];
    if(p){
      text.push((p.inlet?(c.land_type==='road'?'빗물받이':'대지 배수구'):'연결관')+' · 관경 '+fmt(p.diameter*1000)+' mm');
      if(m){
        const q=m.pipes,k=4*j;
        text.push(`관내 ${fmt(q[k]*100)}% · 통과 ${(q[k+1]*1000).toFixed(1)} L/s`);
        text.push(`유입 ${(q[k+2]*1000).toFixed(1)} · 역류 ${(q[k+3]*1000).toFixed(1)} L/s`);
      }
    }
    ui('Point').textContent=text.join('\n');
  }
  function inspect(x,y) {
    if(!active)return false;
    const col=Math.floor((x-x0)/dx), row=Math.floor((y-y0)/dx);
    if(col<0||row<0||col>=128||row>=128) {
      index=-1;
      syncCell();
      notice('하늘색 경계 안에서 지점을 선택하세요.');
      repaint(false);
      return false;
    }
    index=row*128+col;
    const a=col*dx+x0,b=row*dx+y0, p=highlight.geometry.attributes.position;
    [[a,b],[a+dx,b],[a+dx,b+dx],[a,b+dx]].forEach(([u,v],i)=>p.setXYZ(i,u,coast.ground(u,v)+2,-v));
    p.needsUpdate=true;
    highlight.geometry.computeBoundingSphere();
    highlight.visible=true;
    syncCell();
    if(ui('Content').hidden)ui('Fold').onclick();
    ui('Panel').scrollTop=0;
    repaint(false);
    return true;
  }
  function pause() {
    clearInterval(playback);
    playback=null;
    ui('Play').textContent='재생';
  }
  function urbanPeak(n){
    let best=0;
    for(let i=1;i<frames.length;i++)if(frames[i].urban[n]>frames[best].urban[n])best=i;
    return best;
  }
  function paint() {
    const frame=frames[minute], n=threshold();
    const baseline=frame?.before||frame;
    const change=frame?frame.land[n]-baseline.land[n]:0;
    const signed=v=>(v>0?'+':'')+fmt(v)+' m²';
    ui('Before').textContent=frame?fmt(baseline.land[n])+' m²':'—';
    ui('Delta').textContent=frame?signed(change):'—';
    ui('Compare').textContent=ready()?
      `원본 육지 최대 ${fmt(beforePeak[n])} m² · 변화 ${signed(frames[peakAt[n]].land[n]-beforePeak[n])}`:'';
    ui('Stored').textContent=frame?fmt(frame.pipeStorage)+' m³':'—';
    ui('Spill').textContent=frame?fmt(frame.surcharge)+' m³':'—';
    ui('Split').textContent=frame?`하천 ${fmt(frame.sewerRiverOutflow)} m³ · 바다 ${fmt(frame.sewerSeaOutflow)} m³`:'';
    ui('Captured').textContent=frame?fmt(frame.captured)+' m³':'—';
    ui('Seek').value=minute;
    ui('Time').textContent=`${minute}분 / ${config.minutes+30}분`;
    ui('Land').textContent=frame ? fmt(frame.land[n])+' m²' : '—';
    ui('Urban').textContent=frame ? fmt(frame.urban[n])+' m²' : '—';
    const at=urbanPeak(n);
    ui('UrbanPeak').disabled=!ready();
    ui('UrbanMax').textContent=ready()?fmt(frames[at].urban[n])+' m² · '+at+'분':'—';
    ui('Largest').textContent=ready() ? fmt(frames[peakAt[n]].land[n])+' m²' : '—';
    ui('Sewer').textContent=frame ? fmt(frame.sewerOutflow)+' m³' : '—';
    ui('Sea').textContent=frame ? fmt(frame.seaOutflow)+' m³' : '—';
    if(ready()) ui('Progress').textContent=!config.rate?'강우 없음':minute<config.minutes?'강우 구간':'비 그침';
    shade.visible=!!frame;
    if(frame) {
      const min=cutoffs[n]/100;
      rgba.fill(0);
      for(let i=0;i<frame.depth.length;i++) {
        const h=frame.depth[i];
        if(diff){
          const delta=h-baseline.depth[i];
          if(Math.abs(delta)<.001)continue;
          const offset=i*4;
          rgba[offset]=delta>0?255:50;rgba[offset+1]=delta>0?116:211;rgba[offset+2]=delta>0?55:255;
          rgba[offset+3]=Math.min(237,122+Math.abs(delta)*5500);
          continue;
        }
        if(h<min)continue;
        const k=h>=.6?4:h>=.30?3:h>=.10?2:h>=.05?1:0;
        const c=colors[k],offset=4*i;
        rgba[offset]=c[0];rgba[offset+1]=c[1];rgba[offset+2]=c[2];rgba[offset+3]=200;
      }
      tex.needsUpdate=true;
    }
    showNetwork(frame);
    syncCell();
    repaint(false);
  }
  function cancel() {
    version++;
    clearTimeout(timer);
    if(runner)runner.terminate();
    runner=null;
    pause();
  }
  function lock(busy) {
    for(const key of ['Play','Peak','Seek','RainEnd','Save','Nodes'])ui(key).disabled=busy;
    ui('Clogging').disabled=!config.drainage;
  }
  function receive(frame) {
    if(frame.minute!==frames.length)return;
    frames.push(frame);
    for(let n=0;n<4;n++)if(frame.land[n]>frames[peakAt[n]].land[n])peakAt[n]=frame.minute;
    for(let n=0;n<4;n++)beforePeak[n]=Math.max(beforePeak[n],(frame.before||frame).land[n]);
    ui('Progress').textContent='계산 '+Math.round(100*frames.length/(config.minutes+31))+'%';
    if(ready()){
      runner=null;
      lock(false);
      minute=target;
      paint();
    } else if(frame.minute<=target && (frame.minute===target||frame.minute%3===0)) {
      minute=frame.minute;
      paint();
    }
  }
  function run(token) {
    if(token!==version || !active)return;
    const args=[map,mode,config];
    function local() {
      if(token!==version)return;
      runner?.terminate();
      runner=null;
      frames=[];peakAt=[0,0,0,0];beforePeak.fill(0);
      const it=regionalFrames(...args);
      function tick() {
        if(token!==version || !active)return;
        try {
          const {value,done}=it.next();
          if(!done)receive(value);
          if(!done&&!ready())timer=setTimeout(tick,0);
        } catch(e) {
          failed=true;
          ui('Progress').textContent='계산 중단';
          notice(e.message);
        }
      }
      tick();
    }
    let url;
    try {
      const src=[createDrainNetwork,createHydroModel,regionalFrames,runRegionalWorker]
        .map(f=>f.toString()).join('\n')+'\nonmessage=runRegionalWorker;';
      url=URL.createObjectURL(new Blob([src],{type:'text/javascript'}));
      const w=runner=new Worker(url);
      w.onmessage=e=>{if(token===version&&runner===w)receive(e.data);};
      w.onerror=e=>{e.preventDefault();if(runner===w)local();};
      w.postMessage(args);
    }catch(e){local();}
    finally{if(url)URL.revokeObjectURL(url);}
  }
  function bounded(key,scale=1) {
    const node=ui(key);
    return Math.round(Math.max(+node.min,Math.min(+node.max,+node.value))*scale)/scale;
  }
  function calculate(delay=0,reset=false) {
    if(!active)return;
    cancel();
    map=ui('Scope').value==='city'?citywideCells():regionalCells();
    setGeometry();
    mode=layout;
    failed=false;
    config={planting:typeof envSettings==='function'?envSettings():{},rate:+ui('Rain').value,minutes:+ui('Minutes').value,dx,greenEffect:ui('Effect').value||'both',
      boundary:ui('Boundary').value,evaporation:bounded('Evap',10),
      drainage:bounded('Drainage'),clogging:bounded('Clogging')};
    ui('Layout').textContent=names[mode];
    const green=map.reduce((s,c)=>s+Number([0,c.green_a,c.green_b,c.green_custom][mode]||0),0);
    ui('Grid').textContent=`128 × 128 · ${dx} m 격자 · 추가 녹지 ${fmt(green*dx*dx)} m²`;
    if(!mode)diff=false;
    ui('Diff').disabled=!mode;
    updateKeys();
    ui('Rate').textContent=config.rate+' mm/h';
    ui('Seek').max=config.minutes+30;
    ui('Progress').textContent='계산 준비';
    target=reset?config.minutes:Math.min(target,config.minutes+30);
    minute=target;
    frames=[];peakAt=[0,0,0,0];beforePeak.fill(0);
    lock(true);
    paint();
    const token=version;
    timer=setTimeout(()=>run(token),delay);
  }
  function setActive(on, keepConditions=false) {
    if(on===active)return;
    active=group.visible=on;
    ui('Panel').hidden=!on;
    index=-1;
    if(on){
      const preserve=keepConditions&&!!config;
      if(!preserve)copyRainConditions();
      calculate(0,!preserve);
    }else{
      cancel();frames=[];map=null;mode=-1;
    }
  }
  function sync() {
    if(!active)return;
    if(mode!==layout||geometryScope!==ui('Scope').value||failed)calculate();
    else syncCell();
  }
  function invalidateLayout() {
    if(active && (layout===3||mode===3)) calculate(180);
  }
  function updateKeys() {
    ui('Pipes').setAttribute('aria-pressed',String(showPipes));
    ui('Diff').setAttribute('aria-pressed',String(diff));
    ui('PipeKey').hidden=!showPipes;
    ui('DepthKey').hidden=diff;
    ui('DiffKey').hidden=!diff;
  }
  ui('Pipes').onclick=()=>{showPipes=!showPipes;updateKeys();paint();};
  ui('Diff').onclick=()=>{diff=!diff;updateKeys();paint();};
  ui('Scope').onchange=()=>{
    index=-1;
    window.dispatchEvent(new Event('scope-change'));
    focus();
    calculate();
  };
  ui('Effect').onchange=()=>calculate();
  function jump(t) {
    if(!ready())return;
    minute=target=t;
    paint();
  }
  ui('Play').onclick=()=>{
    if(playback){pause();return;}
    if(minute>=config.minutes+30)jump(0);
    ui('Play').textContent='정지';
    playback=setInterval(()=>{
      if(!active||minute>=config.minutes+30){pause();return;}
      jump(minute+1);
      if(minute>=config.minutes+30)pause();
    },250);
  };
  ui('Threshold').onchange=()=>{pause();paint();};
  ui('Seek').oninput=()=>{pause();jump(+ui('Seek').value);};
  ui('RainEnd').onclick=()=>{pause();jump(config.minutes);};
  ui('UrbanPeak').onclick=()=>{if(ready()){pause();jump(urbanPeak(threshold()));}};
  ui('Peak').onclick=()=>{pause();jump(peakAt[threshold()]);};
  ui('Rain').oninput=()=>calculate(250,true);
  ui('Minutes').onchange=()=>calculate(0,true);
  ui('Boundary').onchange=()=>calculate();
  for(const key of ['Drainage','Clogging','Evap']){
    ui(key).oninput=()=>calculate(350);
    ui(key).onchange=()=>{ui(key).value=bounded(key,key==='Evap'?10:1);};
  }
  ui('Fold').onclick=()=>{
    const collapsed=ui('Content').hidden=!ui('Content').hidden;
    ui('Fold').setAttribute('aria-expanded',String(!collapsed));
    ui('Fold').textContent=collapsed?'펼치기':'접기';
  };
  ui('Save').onclick=()=>{
    if(!ready())return;
    const n=threshold();
    const records=[['배치','강우 강도(mm/h)','강우 시간(분)','경과 시간(분)','침수 기준(cm)','육지 침수면적(m²)',
      '기존 도시 침수면적(m²)','육지 최대 수심(cm)','지표 경계','관거 통수능(%)','빗물받이 막힘률(%)','증발 설정(mm/h)',
      '누적 강우(m³)','누적 침투(m³)','누적 증발(m³)','지표 저류(m³)','관망 저류(m³)','누적 전체 외부 유출(m³)',
      '총 관거 방류(m³)','해안 유출 합계(m³)','물수지 오차(m³)','격자 간격(m)','추가 녹지(m²)','녹지 효과',
      '누적 관망 유입(m³)','누적 지표 역류(m³)','하천행 관거 방류(m³)','바다행 관거 방류(m³)',
      '관망 수지 오차(m³)','원본 육지 침수면적(m²)','원본 대비 증감(m²)','원본 도시 침수면적(m²)',
      '원본 누적 침투(m³)','원본 누적 지표 역류(m³)','원본 관거 방류(m³)','원본 관내 저류(m³)','옥상 저류(m³)']];
    for(const f of frames){
      const r=f.before||f;
      records.push([names[mode],config.rate,config.minutes,f.minute,cutoffs[n],
      f.land[n],f.urban[n],f.maxDepth*100,config.boundary,config.drainage,config.clogging,config.evaporation,
      f.rain,f.infiltration,f.evaporation,f.surface,f.pipeStorage,f.outflow,f.sewerOutflow,f.seaOutflow,f.residual,
      dx,f.greenArea,config.greenEffect,f.captured,f.surcharge,f.sewerRiverOutflow,f.sewerSeaOutflow,
      f.pipeError,r.land[n],f.land[n]-r.land[n],r.urban[n],r.infiltration,r.surcharge,r.sewerOutflow,r.pipeStorage,f.roofStored]);
    }
    download(records,`시간별_${cutoffs[n]}cm`);
  };
  ui('Nodes').onclick=()=>{
    if(!ready())return;
    const f=frames[minute],r=f.before||f;
    const records=[['배치','경과 시간(분)','격자 간격(m)','열 i','행 j','동쪽 위치(m)','북쪽 위치(m)','종류',
      '하류 열 i','하류 행 j','방류 방향','관경(mm)','관저고(m)','경사','설정 통수능(m³/s)',
      '원본 수심(cm)','선택 수심(cm)','관내 충전율(%)','관내 유량(L/s)','지표 유입(L/s)','지표 역류(L/s)',
      '강우 강도(mm/h)','강우 시간(분)','관거 통수능(%)','빗물받이 막힘률(%)','지표 경계','녹지 효과','증발 설정(mm/h)']];
    network.forEach((p,j)=>{
      const i=p.cell,k=4*j;
      records.push([names[mode],minute,dx,i%128,i>>7,p.x+x0,p.y+y0,
        p.inlet?(map[i].land_type==='road'?'빗물받이':'대지 배수구'):'연결관',
        p.toCell%128,p.toCell>>7,p.receiving?kinds[p.receiving]:'하류 관거',p.diameter*1000,
        p.invert,p.slope,p.capacity*config.drainage/100,r.depth[i]*100,f.depth[i]*100,
        f.pipes[k]*100,f.pipes[k+1]*1000,f.pipes[k+2]*1000,f.pipes[k+3]*1000,
        config.rate,config.minutes,config.drainage,config.clogging,config.boundary,config.greenEffect,config.evaporation]);
    });
    download(records,`관망_${minute}분`);
  };
  function download(records,suffix){
    const text='\uFEFF'+records.map(r=>r.join(',')).join('\r\n')+'\r\n';
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}));
    a.download=`ECO-NEXUS_${dx===80?'섬전체':'광역'}_${mode}_${config.rate}mmh_${config.minutes}min_${suffix}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }
  return {setActive,sync,invalidateLayout,syncCell,inspect};
}
