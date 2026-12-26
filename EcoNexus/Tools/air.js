// Vehicle-only PM2.5 increment, in µg/m³. Coefficients are illustrative
// scenario parameters, not calibrated emissions or regulatory measurements.
// Pure, including when serialized by the design comparison worker.
function simulateAir(grid,flow,vehicles,mode,env={},options={}) {
  const {side:n,dx,x:x0,y:y0,cells}=grid,N=n*n;
  const {speed=6,rain=0,minutes=10,load=100,record=false}=options;
  if(!Number.isInteger(n)||n<2||!Number.isFinite(dx)||dx<1||
      cells.length!==N||flow.u.length!==N||flow.v.length!==N||
      ![speed,rain,minutes,load].every(v=>Number.isFinite(v)&&v>=0)||
      speed>120||rain>1500||minutes>120||load>1000)throw Error('배출·바람 조건을 확인하세요.');
  const array=()=>new Float64Array(N);
  const source=array(),canopy=array(),added=array(),tag=['','green_a','green_b','green_custom'][mode];
  const H=18,volume=dx*dx*H,D=6; // fixed mixing depth [m], lateral diffusivity [m²/s]
  const perMetre=[12,15,18,48,74]; // µg/m by vehicle type, plus 2 m/s equivalent idling contribution
  let cars=0,emissionRate=0;
  for(const car of vehicles){
    const i=Math.floor((car.x-x0)/dx),j=Math.floor((car.y-y0)/dx);
    if(i<0||j<0||i>=n||j>=n||!Number.isFinite(i+j+car.speed))continue;
    const rate=(perMetre[car.type]||perMetre[0])*(2+Math.max(0,car.speed))*load/100;
    cars++;emissionRate+=rate;source[j*n+i]+=rate;
  }
  const clip=x=>Math.max(0,Math.min(1,x||0));
  const leaf=mode===3?({pine:1.17,shrub:.65,broadleaf:1}[env.species]||1)*
    Math.min(2.4,Math.max(0,env.density??1))*Math.sqrt(Math.max(.15,Math.min(3,(env.height??10)/10))):1;
  if(mode===3&&(env.roof||env.wall))for(const b of grid.buildingsByPlan?.[mode]||grid.buildings||[]){
    const i=Math.floor((b.x-x0)/dx),j=Math.floor((b.y-y0)/dx);
    if(i>=0&&j>=0&&i<n&&j<n){
      // Exposed area projected into the model's mixed layer.
      const roof=b.w*b.d*clip(env.roof)*Math.min(1,H/Math.max(1,b.h));
      const wall=2*(b.w+b.d)*Math.min(H,b.h)*clip(env.wall);
      added[i+n*j]+=(roof+.45*wall)/(dx*dx);
    }
  }
  const east=array(),west=array(),north=array(),south=array(),loss=array(),remain=array(),edge=array();
  const wet=.00018*Math.sqrt(rain),diff=D/(dx*dx),adv=speed/dx;
  const urban=[];
  let worst=0;
  // Shared face velocity gives the same flux out of one cell and into
  // its neighbour. Exterior inflow contains zero local PM increment.
  for(let k=0;k<N;k++){
    const i=k%n, j=(k/n)|0, c=cells[k],a=flow.u[k],b=flow.v[k];
    if(c.land_type==='urban')urban.push(k);
    let base=c.land_type==='forest'?1:c.land_type==='crop'?.24:c.land_type==='grass'?.28:.04;
    const f=clip(c[tag]);
    canopy[k]=base*(1-f)+f*leaf+Math.min(1.5,added[k]);
    loss[k]=(.0007+.009*canopy[k])/H+wet;
    east[k]=diff+adv*Math.max(0,i+1<n?.5*(a+flow.u[k+1]):a);
    west[k]=diff+adv*Math.max(0,i>0?-.5*(a+flow.u[k-1]):-a);
    north[k]=diff+adv*Math.max(0,j+1<n?.5*(b+flow.v[k+n]):b);
    south[k]=diff+adv*Math.max(0,j>0?-.5*(b+flow.v[k-n]):-b);
    edge[k]=(i===0?west[k]:i===n-1?east[k]:0)+(j===0?south[k]:j===n-1?north[k]:0);
    remain[k]=east[k]+west[k]+north[k]+south[k]+loss[k];
    worst=Math.max(worst,remain[k]);
  }
  if(!Number.isFinite(worst))throw Error('풍속에 유효하지 않은 값이 있습니다.');
  const duration=minutes*60;
  const chunks=Math.max(1,Math.ceil(minutes));
  const steps=Math.max(1,Math.ceil(worst*duration/(.9*chunks)));
  const dt=duration/(chunks*steps);
  for(let k=0;k<N;k++){
    east[k]*=dt;west[k]*=dt;north[k]*=dt;south[k]*=dt;remain[k]=1-remain[k]*dt;
    loss[k]*=dt;edge[k]*=dt;
  }
  let mass=array(),next=array(),removed=0,escaped=0;
  const frames=[];
  function frame(time){
    let mean=0,peak=0,inAir=0;
    const field=array();
    for(let k=0;k<N;k++){field[k]=mass[k]/volume;inAir+=mass[k];}
    for(const k of urban){mean+=field[k];peak=Math.max(peak,field[k]);}
    const emitted=emissionRate*time,residual=emitted-removed-escaped-inAir;
    if(!Number.isFinite(residual)||Math.abs(residual)>Math.max(1e-7,emitted*1e-8))throw Error('입자 질량 수지 오류');
    return {field,mean:mean/(urban.length||1),peak,count:urban.length,emitted,removed,escaped,inAir,residual};
  }
  if(record)frames.push(frame(0));
  for(let t=0;t<chunks;t++){
    for(let step=0;step<steps;step++){
      for(let k=0;k<N;k++){
        const m=mass[k],i=k%n;
        let value=m*remain[k]+source[k]*dt;
        if(i)value+=east[k-1]*mass[k-1];
        if(i+1<n)value+=west[k+1]*mass[k+1];
        if(k>=n)value+=north[k-n]*mass[k-n];
        if(k<N-n)value+=south[k+n]*mass[k+n];
        next[k]=value;
        removed+=loss[k]*m;escaped+=edge[k]*m;
      }
      const tmp=next;next=mass;mass=tmp;
    }
    if(record)frames.push(frame((t+1)*duration/chunks));
  }
  return {...(record?frames[frames.length-1]:frame(duration)),cars,emissionRate,source,frames};
}


// The same stationary traffic snapshot and initial conditions are used
// across all four layout slots, including a preview of a proposed design.
function airRunPlan({grid,vehicles,env,options},mode){
  const wind=solveWideWind(grid,options.direction,grid.buildingsByPlan[mode],mode,env);
  const out=simulateAir(grid,wind,vehicles,mode,env,options);
  return {...out,u:wind.u,v:wind.v};
}
function runAirWorker({data}){
  for(let m=0;m<4;m++){
    const r=airRunPlan(data,m);
    postMessage(r,[r.u.buffer,r.v.buffer,r.source.buffer,...r.frames.map(f=>f.field.buffer)]);
  }
  close();
}

function createAirController(effects,coast,repaint,choose,city,traffic){
  const item=id=>el('air'+id), names=()=>['원본','A 하천형','B 분산형',typeof planLabel==='function'?planLabel():'내 배치'];
  let active=false,changed=0,stamp='',meshScope='',snapshot,grid,settings,results=[],playing=false;
  let job,serial=0,timer,selectedCell=-1,elapsed=0,difference=false,scale=1,deltaScale=1,lastRain,lastWind;
  const group=new THREE.Group();effects.add(group);group.visible=false;
  const texels=new Uint8Array(128*128*4);
  const texture=new THREE.DataTexture(texels,128,128,THREE.RGBAFormat);
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.minFilter=texture.magFilter=THREE.NearestFilter;
  const surface=new THREE.PlaneGeometry(1,1,192,192);
  const shade=new THREE.Mesh(surface,new THREE.MeshBasicMaterial({
    map:texture,transparent:true,toneMapped:false,depthTest:false,depthWrite:false
  }));
  shade.renderOrder=6;group.add(shade);
  function line(segments,tint,opacity=1){
    const material=new THREE.LineBasicMaterial({color:tint,transparent:true,opacity,depthTest:false,depthWrite:false});
    const geometry=new THREE.BufferGeometry();
    const mesh=segments?new THREE.LineSegments(geometry,material):new THREE.LineLoop(geometry,material);
    mesh.frustumCulled=false;mesh.renderOrder=7;
    group.add(mesh);return mesh;
  }
  const border=line(false,0xc8f8ff,.33), marker=line(false,0xfffdbd), arrows=line(true,0xffffff,.67);
  marker.visible=false;
  const heights=new Float32Array(128*128);
  function shape(scope){
    if(scope===meshScope)return;
    selectedCell=-1;meshScope=scope;
    const {side:n,x,y,dx}=grid,w=n*dx;
    const {position,uv}=surface.attributes;
    const z=(x,y)=>Math.max(0,coast.ground(x,y))+1.7;
    for(let k=0;k<position.count;k++){
      const a=x+w*uv.getX(k),b=y+w*uv.getY(k);
      position.setXYZ(k,a,z(a,b),-b);
    }
    for(let k=0;k<n*n;k++)heights[k]=z(x+(k%n+.5)*dx,y+((k/n|0)+.5)*dx);
    position.needsUpdate=true;surface.computeBoundingSphere();
    border.geometry.setFromPoints([[x,y],[x+w,y],[x+w,y+w],[x,y+w]].map(([a,b])=>new THREE.Vector3(a,0,-b)));
  }
  function vectors(){
    const {side:n,x,y,dx}=grid;
    arrows.visible=settings.options.speed>0;
    if(!arrows.visible)return;
    const values=[],{u,v}=results[layout];
    for(let j=4;j<n;j+=8)for(let i=4;i<n;i+=8){
      const k=i+j*n,h=heights[k]+dx*.24;
      const norm=Math.max(1e-9,Math.hypot(u[k],v[k])),a=u[k]/norm,b=v[k]/norm;
      const x1=x+(i+.5)*dx,y1=y+(j+.5)*dx,L=dx*(.83+.41*Math.min(1.3,norm));
      const point=(f,t=0)=>values.push(x1+L*(a*f+b*t),h,-y1-L*(b*f-a*t));
      point(-1);point(1);
      for(const d of [-1,1]){point(1);point(.32,d*.38);}
    }
    arrows.geometry.setAttribute('position',new THREE.Float32BufferAttribute(values,3));
  }
  const rowNames=names();
  const rows=rowNames.map((name,i)=>{
    const btn=document.createElement('button');btn.className='airValues';
    for(const value of [name,'—','—']){
      const v=document.createElement('span');v.textContent=value;btn.append(v);
    }
    btn.onclick=()=>choose(i);item('Rows').append(btn);return btn;
  });
  const colors=[[50,197,224],[91,232,164],[255,216,98],[255,128,76],[223,58,130]];
  const low=[44,196,255],high=[255,122,69];
  const fmt=v=>v.toFixed(3);
  const signed=v=>Math.abs(v)<1e-9?'0':
    (v>0?'+':'−')+(Math.abs(v)<.00005?Math.abs(v).toExponential(1):Math.abs(v).toFixed(4));
  const mark=(v)=>{
    const abs=Math.abs(v);
    return abs<1e-8?'0':+v.toPrecision(2);
  };
  const ready=()=>active&&results.length===4;
  function probe(){
    marker.visible=false;
    if(!ready()||selectedCell<0){
      item('Point').textContent='지도에서 칸별 농도를 비교하세요. 단위는 µg/m³입니다.';
      return;
    }
    const k=selectedCell,i=k%grid.side,j=(k/grid.side)|0,t=+item('Seek').value;
    const a=results[0].frames[t].field[k],b=results[layout].frames[t].field[k];
    item('Point').textContent='('+i+', '+j+')  '+fmt(a)+' → '+fmt(b)+' µg/m³\n원본 대비 '+signed(b-a)+' · 배출 '+results[layout].source[k].toFixed(1)+' µg/s';
    const x=grid.x+i*grid.dx,y=grid.y+j*grid.dx,d=grid.dx;
    marker.geometry.setFromPoints([[x,y],[x+d,y],[x+d,y+d],[x,y+d]].map(([a,b])=>new THREE.Vector3(a,heights[k],-b)));
    marker.visible=true;
  }
  function inspect(x,y){
    if(!ready())return;
    selectedCell=gridIndex(x,y,meshScope);probe();repaint(false);
  }
  function palette(){
    const stops=difference?['#2cc4ff','#63768b','#ff7a45']:colors.map(c=>'rgb('+c.join(',')+')');
    item('Ramp').style.background='linear-gradient(90deg,'+stops.join(',')+')';
    const labels=difference?['감소 −'+mark(deltaScale),'0','+'+mark(deltaScale)+' 증가']:
      [0,.25,.5,.75,1].map(q=>mark(q*scale));
    item('Scale').replaceChildren(...labels.map(label=>{
      const span=document.createElement('span');span.textContent=label;return span;
    }));
    item('Map').setAttribute('aria-pressed',String(!difference));
    item('Diff').setAttribute('aria-pressed',String(difference));
  }
  function paint(){
    if(!ready())return;
    const minute=+item('Seek').value,labels=names();
    const before=results[0].frames[minute],out=results[layout].frames[minute];
    item('Time').textContent=minute+'분';
    const rel=out.mean-before.mean;
    item('Summary').textContent=layout?
      labels[layout]+' · 원본 대비 평균 '+signed(rel)+' µg/m³':
      '시가지 '+out.count.toLocaleString('ko-KR')+'칸의 비교 기준입니다.';
    rows.forEach((btn,i)=>{
      const s=results[i].frames[minute];
      btn.setAttribute('aria-pressed',String(i===layout));
      btn.children[0].textContent=labels[i];btn.children[1].textContent=fmt(s.mean);btn.children[2].textContent=fmt(s.peak);
    });
    item('Source').textContent=grid.dx+' m 격자 · 차량 '+results[0].cars.toLocaleString('ko-KR')+'대의 위치 고정 · 외부 배경 농도 제외';
    item('Balance').textContent='누적 배출 '+fmt(out.emitted/1e6)+' g · 침착 및 빗물 제거 '+fmt(out.removed/1e6)+
      ' g · 외곽 유출 '+fmt(out.escaped/1e6)+' g · 공기 중 '+fmt(out.inAir/1e6)+' g';
    for(let k=0;k<out.field.length;k++){
      const v=out.field[k]-(difference?before.field[k]:0);
      const t=Math.min(1,Math.abs(v)/(difference?deltaScale:scale));
      const index=4*k;
      if(difference){
        const c=v<0?low:high;
        for(let j=0;j<3;j++)texels[index+j]=c[j];
      }else{
        const q=t*4,a=Math.min(3,q|0);
        for(let j=0;j<3;j++)texels[index+j]=colors[a][j]+(colors[a+1][j]-colors[a][j])*(q-a);
      }
      texels[index+3]=Math.round(222*Math.pow(t,difference?.57:.43));
    }
    texture.needsUpdate=true;probe();repaint(false);
  }
  function stop(){
    playing=false;elapsed=0;
    item('Play').setAttribute('aria-pressed','false');item('Play').textContent='재생';
  }
  function animate(dt){
    if(!ready()||!playing)return false;
    elapsed+=Math.max(0,dt);
    if(elapsed>.52){
      elapsed-=.52;item('Seek').value=+item('Seek').value+1;paint();
      if(+item('Seek').value>=10)stop();
    }
    return playing;
  }
  function cancel(){
    serial++;clearTimeout(timer);job?.terminate();job=null;stop();
  }
  function onResult(output,ticket){
    if(ticket!==serial||!active)return;
    results.push(output);
    if(!ready()){
      item('Summary').textContent='차량 배출과 바람길 계산 중 · '+results.length+'/4';
      return;
    }
    job?.terminate();job=null;
    // Hold colour limits fixed across layouts and all replay frames.
    const values=[],deltas=[];
    const base=results[0].field;
    for(const r of results)for(let k=0;k<base.length;k++)if(grid.cells[k].land_type==='urban'){
      values.push(r.field[k]);
      if(r!==results[0])deltas.push(Math.abs(r.field[k]-base[k]));
    }
    const quantile=(a,p)=>a.sort((a,b)=>a-b)[Math.floor((a.length-1)*p)]||0;
    scale=Math.max(.01,mark(quantile(values,.96)));
    deltaScale=Math.max(.001,mark(quantile(deltas,.975)));
    for(const key of ['Save','Seek','Play'])item(key).disabled=false;
    group.visible=true;palette();vectors();paint();
  }
  function start(ticket){
    if(ticket!==serial||!active)return;
    grid=wideData(settings.scope);shape(settings.scope);
    const payload={grid,vehicles:snapshot,env:settings.env,options:settings.options};
    function fallback(){
      if(ticket!==serial||!active)return;
      job?.terminate();job=null;results=[];
      function step(){
        if(ticket!==serial||!active)return;
        try {
          onResult(airRunPlan(payload,results.length),ticket);
          if(!ready())timer=setTimeout(step,12);
        } catch(err){
          console.error(err);stamp='';
          item('Summary').textContent='계산을 완료하지 못했습니다. 조건을 바꿔 다시 계산하세요.';
        }
      }
      timer=setTimeout(step,0);
    }
    try{
      const source=[solveWideWind,simulateAir,airRunPlan,runAirWorker].map(String).join('\n')+'\nonmessage=runAirWorker;';
      const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
      try{job=new Worker(url);}finally{URL.revokeObjectURL(url);}
      job.onmessage=e=>onResult(e.data,ticket);
      job.onerror=e=>{e.preventDefault();fallback();};
      job.postMessage(payload);
    } catch {fallback();}
  }
  function fromWeather(){
    const env=envSettings();
    const wind=el('direction').value+'/'+el('speed').value;
    if(wind!==lastWind){
      // ASOS imports can add bearings between the standard eight directions.
      lastWind=wind;
      item('Direction').innerHTML=el('direction').innerHTML;
      item('Direction').value=el('direction').value;
      item('Speed').value=el('speed').value;
    }
    if(Number.isFinite(env.rain)&&lastRain!==env.rain){
      lastRain=env.rain;item('Rain').value=env.rain;
    }
    return env;
  }
  function sync(delay=0){
    if(!active)return;
    const env=fromWeather(),scope=item('Scope').value;
    const options={speed:+item('Speed').value,direction:+item('Direction').value,
      load:+item('Load').value,rain:+item('Rain').value,minutes:10,record:true};
    item('Factor').textContent=options.load+'%';
    item('Rate').textContent=options.rain+' mm/h';
    item('Wind').textContent=options.speed+' m/s';
    const key=JSON.stringify([scope,changed,names()[3],env,options]);
    if(key===stamp){
      if(ready()){group.visible=true;vectors();paint();}
      return;
    }
    settings={scope,env,options};stamp=key;
    cancel();
    group.visible=false;results=[];
    for(const btn of rows){btn.children[1].textContent=btn.children[2].textContent='—';}
    for(const key of ['Save','Seek','Play'])item(key).disabled=true;
    item('Summary').textContent='차량 배출과 바람길 계산 중…';
    item('Source').textContent=item('Balance').textContent='';
    probe();repaint(false);
    const ticket=serial;
    timer=setTimeout(()=>start(ticket),delay);
  }
  function invalidateLayout(){changed++;if(active)sync(40);}
  function setActive(on){
    if(active===on)return;
    active=on;item('Panel').hidden=!on;
    if(on){
      if(!snapshot)snapshot=traffic.snapshot();
      sync();
    }else{
      if(results.length!==4)stamp='';
      cancel();group.visible=false;
    }
  }
  item('Direction').onchange=()=>sync();
  for(const key of ['Rain','Load','Speed'])item(key).oninput=()=>sync(180);
  item('UseRain').onclick=()=>{item('Rain').value=el('rgRain').value;sync();};
  item('Map').onclick=()=>{difference=false;palette();paint();};
  item('Diff').onclick=()=>{difference=true;palette();paint();};
  item('Refresh').onclick=()=>{snapshot=traffic.snapshot();changed++;sync();};
  item('Play').onclick=()=>{
    if(playing){stop();return;}
    if(!ready())return;
    if(+item('Seek').value>=10)item('Seek').value=0;
    playing=true;item('Play').setAttribute('aria-pressed','true');item('Play').textContent='정지';paint();
  };
  item('Seek').oninput=()=>{stop();paint();};
  item('Fold').onclick=()=>{
    const collapsed=item('Content').hidden=!item('Content').hidden;
    item('Fold').setAttribute('aria-expanded',String(!collapsed));
    item('Fold').textContent=collapsed?'펼치기':'접기';
  };
  item('Save').onclick=()=>{
    if(!ready())return;
    const minute=+item('Seek').value,labels=names(),o=settings.options,e=settings.env;
    const head=['격자 간격(m)','열 i','행 j','기존 시가지 여부','경과(분)','바람 진행 방향(도 동쪽 기준 반시계)',
      '기준 풍속(m/s)','강우(mm/h)','배출량(%)','배출(µg/s)','옥상 비율','벽면 비율','수종','높이(m)','밀도'];
    labels.forEach(name=>head.push(name+' 차량 PM2.5(µg/m³)',name+' 동쪽 풍속(m/s)',name+' 북쪽 풍속(m/s)'));
    const data=[head.join(',')];
    for(let k=0;k<grid.cells.length;k++){
      const row=[grid.dx,k%grid.side,k/grid.side|0,+(grid.cells[k].land_type==='urban'),minute,o.direction,o.speed,
        o.rain,o.load,results[0].source[k],e.roof,e.wall,e.species,e.height,e.density];
      for(const out of results)row.push(out.frames[minute].field[k],out.u[k]*o.speed,out.v[k]*o.speed);
      data.push(row.join(','));
    }
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob(['\uFEFF'+data.join('\r\n')],{type:'text/csv;charset=utf-8'}));
    link.download='ECO-NEXUS_PM25_'+settings.scope+'_'+o.direction+'deg_'+minute+'min.csv';
    document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),10000);
  };
  window.addEventListener('env-change',()=>{if(active)sync(160);});
  return {setActive,sync,inspect,invalidateLayout,animate};
}
