function createLab(city,traffic,refresh,choose,repaint,syncRain,focus,syncFromStorm){
  const ui=k=>el('lab'+k),dlg=ui(''),num=id=>+el(id).value;
  const manual=userPlots.slice(),format=(v,d=0)=>v==null?'—':v.toLocaleString('ko-KR',{minimumFractionDigits:d,maximumFractionDigits:d});
  const plots=Array(userPlots.length).fill(null);
  for(let i=0;i<wideLots.length;i++)for(const k of wideLots[i])if(allowedPlots[k])
    plots[k]={i,area:plotArea(k),z:atlasBase[k].elevation_m};
  const buildings=city.windPlan(0).buildings.map(({x,y,w,d,h,angle,cell,plotId,base})=>
    ({x,y,w,d,h,angle,base,i:gridIndex(x,y,'city'),lot:cell>=0?coreLot(cell):plotId===undefined?-1:plotId-1024}));
  const grid={...atlasScopes.city,cells:citywideCells()};
  let worker,plans=[],last,done=false,editingFrom=1;
  let trials=[],winners={},computed=0;
  const tbody=ui('Table').tBodies[0],status=ui('Status');
  const envFields=['height','density','roof','wall','hour','day','lat','air','cloud'];
  const cap=s=>s[0].toUpperCase()+s.slice(1);
  const factor=k=>['roof','wall','cloud'].includes(k)?100:1;
  function read(){
    const limits={unlimited:true,goal:ui('Goal').value,rounds:num('labRounds')};
    for(const k of ['budget','max','area','ground','demolition','top','face'])limits[k]=+ui(cap(k)).value;
    limits.budget=Math.round(limits.budget*1e8);limits.area=Math.round(limits.area*10000);
    const weather={threshold:num('labLevel'),rate:num('rgRain'),minutes:num('rgMinutes'),clogging:Math.round(clamp(num('rgClogging'),0,100)),
      drainage:Math.round(clamp(num('rgDrainage'),0,200)),evaporation:Math.round(clamp(num('rgEvap'),0,1)*10)/10,greenEffect:el('rgEffect').value,
      boundary:el('rgBoundary').value,heatMinutes:num('climateTime'),moisture:num('climateWater'),
      bearing:num('direction'),speed:num('speed'),load:num('airLoad')};
    const ids=[];manual.forEach((v,k)=>{if(v&&plots[k])ids.push(k);});
    return {plots,buildings,grid,env:{...experiment},weather,limits,manual:ids};
  }
  function stop(){
    worker?.terminate();worker=null;ui('Run').disabled=false;
    ui('Cancel').hidden=true;ui('Progress').hidden=true;
  }
  function use(i,show=false){
    if(!i){choose(0);repaint();return;}
    activeProposal=i;retrofitScale=i===1?1:plans[i].scale;
    if(i===1)userPlots.set(manual);
    else {userPlots.fill(0);for(const k of plans[i].ids)userPlots[k]=1;}
    refresh(show);
  }
  function reset(message){
    stop();
    if(activeProposal>1)use(1);
    last=null;done=false;plans=[];trials=[];winners={};computed=0;
    ui('TrialRows').replaceChildren();
    ui('Trials').hidden=ui('Timeline').hidden=ui('Finding').hidden=true;
    status.textContent=message||'AI 세 가지와 직접 그린 녹지를 비교하세요.';
    if(dlg.open)render();
  }
  function valid(panel){
    for(const field of panel.querySelectorAll('input[type=number]')){
      field.required=true;
      if(!field.reportValidity())return false;
    }
    return true;
  }
  function tab(part){
    for(const b of dlg.querySelectorAll('[data-lab]')){
      const active=b.dataset.lab===part;
      ui(b.dataset.lab).hidden=!active;b.setAttribute('aria-pressed',String(active));
    }
    ui('Title').textContent={Plans:'녹지 배치 비교',Weather:'기상 관측 자료',Env:'녹화와 기상 설정'}[part];
    if(part==='Plans')render();
    if(part==='Env')fill();
    dlg.scrollTop=0;
  }
  function open(part){
    syncFromStorm();
    ui('Level').value=el('rgThreshold').value;
    if(last&&JSON.stringify(read().weather)!==JSON.stringify(last.weather))reset('분석 조건이 변경됐습니다. AI를 다시 계산하세요.');
    if(!dlg.open)dlg.showModal();tab(part);
  }
  function fill(){
    for(const k of envFields)ui(cap(k)).value=+(experiment[k]*factor(k)).toFixed(4);
    ui('Species').value=experiment.species;ui('Sun').value=experiment.autoSun?'auto':'manual';
    ui('Rain').value=num('rgRain');ui('Speed').value=num('speed');
    for(const [dest,id] of [['Duration','rgMinutes'],['Bearing','direction']]){
      ui(dest).innerHTML=el(id).innerHTML;ui(dest).value=el(id).value;
    }
    ui('Height').max=experiment.species==='shrub'?3.5:35;
  }
  function applyWeather(patch){
    const {rate,bearing,speed,minutes,...params}=patch;
    if(rate!=null){
      for(const id of ['rainRate','rateNumber','rgRain','airRain'])el(id).value=clamp(rate,0,200);
      params.rain=num('rgRain');
      for(const id of ['rainMinutes','rgMinutes'])el(id).value=minutes||60;
    }
    if(bearing!=null){
      const sel=el('direction');
      if(![...sel.options].some(o=>+o.value===bearing))sel.add(new Option('진행 '+bearing+'°',String(bearing)));
      sel.value=bearing;
    }
    if(speed!=null){
      el('speed').value=clamp(speed,0,40);
      el('speedValue').textContent=el('speed').value+' m/s';
    }
    if(params.solar!=null)params.solar=clamp(params.solar,0,1000);
    setEnvironment(params);
    syncRain();
  }
  function commit(next){
    if(!valid(ui('Env')))return;
    const patch={species:ui('Species').value,autoSun:ui('Sun').value==='auto',source:'직접 설정',
      rate:num('labRain'),minutes:num('labDuration'),speed:num('labSpeed'),bearing:num('labBearing')};
    for(const k of envFields)patch[k]=+ui(cap(k)).value/factor(k);
    applyWeather(patch);
    if(next)tab('Plans');else{dlg.close();choose(3);}
  }
  function preview(i,zoom){
    const ids=plans[i]?.ids||[];
    dlg.close();use(i,true);
    if(zoom&&ids.length){
      const byArea=[...ids].sort((a,b)=>plots[b].area-plots[a].area);
      const k=byArea[0], [x,y]=gridCenter(k%NMAP,k<NMAP?'region':'city');
      focus(x,y,k<NMAP?380:750);
    }
  }
  const bg=document.createElement('canvas');bg.width=bg.height=256;
  const pen=bg.getContext('2d');
  for(let k=0;k<NMAP;k++){
    const c=grid.cells[k];
    pen.fillStyle=({urban:'#909e9f',road:'#75847f',river:'#173a57',sea:'#113750',forest:'#324f4a',crop:'#506a59'})[c.land_type]||'#476462';
    pen.fillRect((k%128)*2,254-2*(k>>7),2,2);
  }
  function map(cell,i,p){
    const b=document.createElement('button'),c=document.createElement('canvas');
    b.className='labMap';b.title=p.ids.length?'녹지 위치로 이동':'지도에 적용';b.ariaLabel=proposalNames[i]+' '+b.title;
    c.width=256;c.height=160;
    const ctx=c.getContext('2d');ctx.drawImage(bg,0,0,256,160);
    for(const k of p.ids){
      const [x,y]=gridCenter(k%NMAP,k<NMAP?'region':'city');
      const a=(x-grid.x)/40,b=160-(y-grid.y)/64;
      ctx.fillStyle='#093d32';ctx.fillRect(a-2,b-2,4,4);ctx.fillStyle='#39ff96';ctx.fillRect(a-1.3,b-1.3,2.6,2.6);
    }
    for(const [ids,color] of [[p.saved,'#66d8ff'],[p.added,'#ff854a']])for(const k of ids||[]){
      const x=(k%128+.5)*2,y=160-(Math.floor(k/128)+.5)*1.25;
      ctx.beginPath();ctx.arc(x,y,4,0,Math.PI*2);ctx.fillStyle=color;ctx.fill();ctx.lineWidth=1;ctx.strokeStyle='#0b2337';ctx.stroke();
    }
    b.append(c);cell.append(b);b.onclick=()=>preview(i,true);
  }
  const rows=[['지상 녹지 (m²)','area'],['철거 (동)','count'],['총비용 (억 원)','cost',3,1e8],['옥상 (m²)','roof'],['벽면 (m²)','wall'],
    ['시가지 최대 (m²)','peakArea'],['육지 최대 (m²)','peakLand'],['시가지 최대 물 (m³)','urbanWater',1],['옥상 저류 (m³)','roofStored',1],
    ['지표 온도 (°C)','temp',3],['풍속 (m/s)','speed',3],['교통 PM (µg/m³)','pm',5]];
  function render(){
    const data=last||read(),{weather:w,limits:l,env:e}=data;
    ui('Conditions').textContent='강우 '+w.rate+' mm/h × '+w.minutes+'분　·　기준 '+w.threshold+' cm　·　배수 '+w.drainage+'%　·　풍속 '+w.speed+'\u00a0m/s　·　기온 '+e.air+'°C　·　열 실험 '+w.heatMinutes+'분　·　옥상 '+format(e.roof*100,1)+'% / 벽면 '+format(e.wall*100,1)+'%';
    ui('Save').disabled=!done;
    if(plans.length<3){
      const cost=ledger(data);
      plans=[{ids:[],...cost.quote([],0)},{ids:data.manual,...cost.quote(data.manual)}];
    }
    tbody.replaceChildren();ui('Difference').replaceChildren();
    const row=(name,draw)=>{
      const r=tbody.insertRow(),th=document.createElement('th');th.textContent=name;r.append(th);
      for(let i=0;i<5;i++){
        const c=r.insertCell();
        if(plans[i])draw(c,i,plans[i]);else c.textContent='—';
      }
    };
    row('배치 위치',map);
    for(const [name,key,d=0,div=1] of rows){
      if((key==='roof'&&!e.roof)||(key==='wall'&&!e.wall)||(key==='roofStored'&&!e.roof))continue;
      row(name,(c,i,p)=>{
        const v=p[key];c.textContent=v==null?'—':format(v/div,d);
        if(key==='cost'&&v>0&&v<1e5)c.textContent='< 0.001';
        if(i===1&&(key==='cost'&&v>l.budget||key==='area'&&v>l.area||key==='count'&&v>l.max)){
          c.className='over';c.textContent+=' 초과';
        }
        if(key==='cost')c.title=format(v)+'원';
      });
    }
    if(done){
      row('시가지 누적 (m²·분)',(c,i,p)=>{c.textContent=format(p.areaMinutes);});
      row('시가지 최대 시점',(c,i,p)=>{c.textContent=p.peakArea?p.peakMinute+'분':'침수 없음';});
      row('해소 / 신규 (칸)',(c,i,p)=>{c.textContent=i?p.saved.length+' / '+p.added.length:'기준';});
    }
    row('같은 시점', (c,i)=>{
      const b=document.createElement('button');b.textContent='지도에 적용';b.id='labUse'+i;
      b.onclick=()=>preview(i,false);c.append(b);
    });
    if(done)summary();
    if(plans[1]?.area>0)ui('Match').disabled=false;else ui('Match').disabled=true;
    for(let i=2;i<=4;i++){
      const p=plans[i];if(p?.temp==null)continue;
      const delta=(k,d)=>{const v=p[k]-plans[1][k];return (v>0?'+':'')+format(v,d);};
      const r=document.createElement('div');
      r.textContent=proposalNames[i]+' − 내 배치　침수 '+delta('peakArea',0)+' m²　지표 '+delta('temp',3)+'°C　풍속 '+delta('speed',3)+' m/s　PM '+delta('pm',5)+' µg/m³'+(p.scale<1?'　건물 녹화율은 설정의 '+format(p.scale*100,2)+'%':'');
      ui('Difference').append(r);
    }
  }
  const signed=v=>(v>0?'+':'')+format(v);
  function historyTable(){
    ui('Trials').hidden=false;ui('History').disabled=!done;
    ui('TrialSummary').textContent='후보 기록 '+trials.length+'건　·　실제 계산 '+computed+'개 (원본·내 배치 포함)';
    ui('TrialRows').replaceChildren();
    for(const {i,p} of trials){
      const tr=ui('TrialRows').insertRow(),selected=winners[i]===p.serial;
      if(selected)tr.className='chosen';
      const delta=p.peakArea-plans[0].peakArea;
      const values=[(selected?'★ ':'')+(i===2?'예산':i===3?'예산 무시':'무제한'),(p.reuse?'↺ ':'')+p.label,format(p.cost/1e8,2),p.count,
        format(p.peakArea),signed(delta),format(p.urbanWater,1)];
      for(const v of values)tr.insertCell().textContent=v;
      if(delta)tr.cells[5].style.color=delta<0?'#83ebd2':'#ffb08e';
    }
  }
  ui('History').onclick=()=>{
    if(!done)return;
    const {weather:w,limits:l}=last;
    const out=[['조건','번호','생성 방식','선택','결과 재사용','총비용(원)','철거(동)','지상 녹지(m²)','시가지 최대(m²)','원본 대비(m²)',
      '시가지 누적(m²·분)','육지 최대(m²)','시가지 최대 시각(분)','해소 셀(원본 최대 시각)','신규 셀(원본 최대 시각)',
      '시가지 최대 물(m³)','지표 온도(°C)','평균 풍속(m/s)','PM2.5(µg/m³)','물수지 오차(m³)','균형 점수','목표','예산(원)','최대 철거(동)','최대 면적(m²)',
      '강우(mm/h)','강우 시간(분)','침수 기준(cm)','필지 목록','시가지 침수(m²) 1분부터 매분']];
    for(const {i,p} of trials)out.push([proposalNames[i],p.serial,p.label,+(winners[i]===p.serial),+p.reuse,p.cost,p.count,p.area,p.peakArea,
      p.peakArea-plans[0].peakArea,p.areaMinutes,p.peakLand,p.peakMinute,'cells '+p.saved.join(' '),'cells '+p.added.join(' '),
      p.urbanWater,p.temp,p.speed,p.pm,p.residual,p.benefit,i===4?"water":l.goal,i===2?l.budget:"제한 없음",i===4?"제한 없음":l.max,i===4?"제한 없음":l.area,w.rate,w.minutes,w.threshold,'lots '+p.ids.join(' '),'series '+p.curve.join(' ')]);
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+out.map(r=>r.join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
    a.download='ECO-NEXUS_후보별_검증.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  };
  function summary(){
    const box=ui('Finding'),ref=plans[0];
    box.hidden=false;box.replaceChildren();
    for(let i=2;i<=4;i++){
      const p=plans[i],diff=p.peakArea-ref.peakArea;
      const card=document.createElement('div'),title=document.createElement('b'),amount=document.createElement('strong'),hint=document.createElement('small');
      title.textContent=proposalNames[i]+' · 원본 대비 시가지 최대';
      amount.textContent=diff?format(Math.abs(diff))+' m² '+(diff<0?'감소':'증가'):'면적 변화 없음';
      amount.style.color=diff>0?'#ffb08e':diff<0?'#8ff8d9':'#f1f7fe';
      hint.textContent=ref.peakArea?ref.peakMinute+'분 해소 '+p.saved.length+'칸 · 신규 '+p.added.length+'칸'+(p.peakArea?'　최대 '+p.peakMinute+'분':''):
        '원본 시가지에 기준 이상 침수가 없습니다.';
      const detail=document.createElement('em');
      detail.textContent=format(p.cost/1e8,1)+'억 원　·　'+format(p.count)+'동 철거　·　'+format(p.area/10000,2)+' ha';
      if(i===4){
        const view=document.createElement('button');view.id='labView';view.textContent='지도 보기';
        view.onclick=()=>preview(4,false);card.append(view);
      }
      card.append(title,amount,hint,detail);box.append(card);
    }
    const note=text=>{const p=document.createElement('p');p.textContent=text;box.append(p);};
    const [,,a,b,f]=plans;
    if(a.peakArea===b.peakArea&&a.cost!==b.cost){
      const t=a.peakMinute-1,u=b.peakMinute-1;
      const why=t!==u?a.peakMinute+'분에는 예산안 '+format(a.curve[t])+' m², 예산 무시안 '+format(b.curve[t])+' m²입니다. '+b.peakMinute+'분에 예산 무시안도 '+format(b.peakArea)+' m²에 도달했습니다.':
        a.peakArea?'두 안 모두 '+a.peakMinute+'분에 최대 '+format(a.peakArea)+' m²를 기록했습니다.':'두 안 모두 침수 기준을 넘은 칸이 없습니다.';
      note(why+' 예산 무시안의 누적 침수는 '+format(Math.abs(b.areaMinutes-a.areaMinutes))+' m²·분 '+(a.areaMinutes>b.areaMinutes?'적습니다.':a.areaMinutes<b.areaMinutes?'많습니다.':'차이입니다.'));
    }
    const count=plots.filter(Boolean).length;
    const all=trials.find(t=>t.i===4&&t.p.ids.length===count)?.p;
    const pct=ref.peakArea?' ('+(f.peakArea>ref.peakArea?'+':'')+format((f.peakArea-ref.peakArea)*100/ref.peakArea,2)+'%)':'';
    note('무제한 후보 중 최저 '+format(f.peakArea)+' m²'+pct+' · 예산안 대비 '+signed(f.peakArea-a.peakArea)+' m²'+
      (all?' · 허용 필지 '+format(all.ids.length)+'개를 모두 녹화하면 '+format(all.peakArea)+' m²':'')+' · 철거 전 시가지 기준');
    const cheap=trials.filter(t=>t.i===4&&t.p.peakArea===f.peakArea).map(t=>t.p).sort((a,b)=>a.cost-b.cost)[0];
    if(cheap&&cheap.cost<f.cost){
      const saved=cheap.areaMinutes-f.areaMinutes;
      note('무제한 후보 중 같은 최대 면적을 낸 최저 비용은 '+format(cheap.cost/1e8,2)+'억 원입니다. '+
        (saved?'선택안은 누적 침수가 '+format(saved)+' m²·분 적습니다.':'선택안은 최대 지표수량 또는 육지 침수 면적을 더 줄였습니다.'));
    }
    if(all&&all.peakArea>ref.peakArea){
      note('전 필지 녹화 시 최대 침수가 원본보다 '+format(all.peakArea-ref.peakArea)+' m² 늘었습니다. 이 모형에서는 녹지가 물을 흡수하는 동시에 지표면에서 물이 흐르는 속도도 바꿀 수 있습니다.');
    }
    ui('Timeline').hidden=false;ui('Minute').max=ref.curve.length;
    ui('Minute').value=ref.peakArea?ref.peakMinute:last.weather.minutes;
    ui('When').textContent='해소와 신규는 원본 최대 시각에 같은 시가지 칸을 대조한 값입니다. 한 칸은 6,400 m²입니다. 각 안의 최대 시점이 다르면 면적 차이와 칸 수 차이가 다를 수 있습니다. 물의 양과 면적은 각각 매분 집계합니다.';
    drawCurve();
  }
  function drawCurve(){
    if(!done)return;
    const c=ui('Curve'),g=c.getContext('2d'),t=num('labMinute'),n=plans[0].curve.length;
    const x=j=>156+1246*j/n,top=Math.max(6400,...plans.map(p=>p.peakArea)),y=h=>266-h/top*230;
    g.clearRect(0,0,c.width,c.height);
    g.fillStyle='#19425b';g.fillRect(x(0),22,x(last.weather.minutes)-x(0),244);
    g.font='21px "Segoe UI",sans-serif';g.textAlign='right';
    for(let i=0;i<3;i++){
      const row=y(i*top/2);g.fillStyle='#b6d6e0';g.fillText(format(top*i/2),x(0)-12,row+7);
      g.fillStyle='#46606e';g.fillRect(x(0),row,x(n)-x(0),1);
    }
    g.textAlign='center';g.fillStyle='#bcdae4';
    for(const j of [0,last.weather.minutes,n])g.fillText(j+'분',x(j),308);
    g.fillText('강우',x(last.weather.minutes/2),57);
    const colors=['#fff2c3','#abc9ff','#6bffce','#edafff','#ffce76'];
    ui('Readout').replaceChildren();
    plans.forEach((p,i)=>{
      g.strokeStyle=colors[i];g.lineWidth=i<2?5:3;g.setLineDash(i%2?[12,9]:[]);
      g.beginPath();g.moveTo(x(0),y(0));p.curve.forEach((v,j)=>g.lineTo(x(j+1),y(v)));g.stroke();
      const item=document.createElement('span');item.style.color=colors[i];
      item.textContent=proposalNames[i]+'　'+format(t?p.curve[t-1]:0)+' m²';ui('Readout').append(item);
    });
    g.fillStyle='#f2fffe';g.fillRect(x(t),18,2,250);
    ui('Readout').prepend(t+'분');
  }
  ui('Minute').oninput=drawCurve;
  ui('Curve').onclick=e=>{
    const r=e.currentTarget.getBoundingClientRect();
    ui('Minute').value=Math.round(clamp(((e.clientX-r.left)/r.width*1450-156)/1246,0,1)*Number(ui('Minute').max));
    drawCurve();
  };

  function run(){
    if(!valid(ui('Plans')))return;
    reset();last=read();last.vehicles=traffic.snapshot();
    last.parallel=(navigator.hardwareConcurrency||2)>=4;
    ui('Progress').max=last.limits.rounds*2+1;
    const fail=error=>{stop();status.textContent='계산을 마치지 못했습니다. '+error;};
    try{
      worker=plannerWorker();ui('Run').disabled=true;ui('Cancel').hidden=false;
      ui('Progress').value=0;ui('Progress').hidden=false;status.textContent='원본 지형과 침수 위험을 계산하고 있습니다.';
      worker.onerror=e=>fail(e.message);
      worker.onmessage=({data:r})=>{
        if(r.error){fail(r.error);return;}
        if(r.i!=null){
          ui('Progress').value=r.i+r.t;
          status.textContent=proposalNames[r.i]+' 시뮬레이션 중　'+Math.round(100*r.t)+'%';
        }
        if(r.round){
          ui('Progress').value=r.round+1+(r.phase==='end'?1:0);
          if(r.labels)status.textContent='후보 '+r.round+' / '+r.rounds+'　'+[...new Set(r.labels.filter(Boolean))].join(' · ');
        }
        if(r.freeStep){
          ui('Progress').value=last.limits.rounds+1+r.freeStep;
          status.textContent='무제한 AI　'+r.freeStep+' / '+r.batch+'단계　·　현재 최저 '+format(r.minimum)+' m²　·　수심 변화로 다음 후보 탐색 중';
        }
        if(r.trial){
          computed=r.computed;
          winners[r.indexOfTrial]=r.winner;
          trials.push({i:r.indexOfTrial,p:r.trial});historyTable();
        }
        if(r.plans){plans=r.plans;render();}
        if(r.result){plans[r.index]=r.result;render();}
        if(r.done){
          stop();done=true;computed=r.computed;historyTable();render();
          status.textContent='서로 다른 배치 '+computed+'개 계산 완료 · '+(plans[2].ids.length?'각 열에서 지도에 적용할 수 있습니다.':'예산안은 지상 녹지 추가 없이 선택됐습니다.')+
            (plans[2].scale<1?' 예산 AI는 건물 녹화율을 조정했습니다.':'');
        }
      };
      worker.postMessage(last);
    }catch(err){fail(err.message);}
  }
  function save(){
    if(!done)return;
    const {weather:w,env:e,limits:l}=last;
    const desc={...w,...l,hour:e.hour,day:e.day,latitude:e.lat,temperature:e.air,cloud:e.cloud,autoSun:e.autoSun,solar:e.solar,species:e.species,height:e.height,density:e.density,roofRate:e.roof,wallRate:e.wall};
    const csv=[['배치',...rows.map(r=>r[0]),'총비용(원)','지상조성(원)','철거비(원)','건물녹화비(원)','건물녹화적용배율','물수지오차(m³)',...Object.keys(desc),'시가지 최대 시각(분)','시가지 침수 누적(m²·분)','원본 최대 시각 해소(칸)','원본 최대 시각 신규(칸)','선택 방식','필지번호']];
    plans.forEach((p,i)=>csv.push([proposalNames[i],...rows.map(([,k,d,div=1])=>p[k]/div),p.cost,p.ground,p.demo,p.retrofitCost,p.scale,p.residual,...Object.values({...desc,unlimited:i===4,budget:i===2?l.budget:'제한 없음',max:i===2||i===3?l.max:'제한 없음',area:i===2||i===3?l.area:'제한 없음',goal:i===4?'water':i>=2?l.goal:'-'}),p.peakMinute,p.areaMinutes,p.saved.length,p.added.length,p.label||proposalNames[i],'lots '+p.ids.join(' ')]));
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+csv.map(r=>r.join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
    a.download='ECO-NEXUS_AI_배치비교.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }
  ui('Species').onchange=()=>{
    const shrub=ui('Species').value==='shrub';ui('Height').max=shrub?3.5:35;
    if(shrub)ui('Height').value=Math.min(+ui('Height').value,3.5);
  };
  for(const b of dlg.querySelectorAll('[data-hour]'))b.onclick=()=>{ui('Hour').value=b.dataset.hour;ui('Sun').value='auto';};
  for(const b of dlg.querySelectorAll('[data-lab]'))b.onclick=()=>tab(b.dataset.lab);
  for(const b of ui('Plans').querySelectorAll('input[type=number],select'))b.oninput=()=>reset('실험 조건을 바꿨습니다. 다시 계산하세요.');
  ui('Level').addEventListener('input',()=>{
    el('rgThreshold').value=ui('Level').value;
    el('rgThreshold').dispatchEvent(new Event('change'));
  });
  ui('Match').onclick=()=>{
    const ha=plans[1].area/10000;
    ui('Area').value=ha;reset('지상 한도를 내 배치와 같은 '+ha+' ha로 맞췄습니다.');
  };
  ui('Run').onclick=run;ui('Cancel').onclick=()=>reset('계산을 중단했습니다.');ui('Save').onclick=save;
  ui('Close').onclick=()=>dlg.close();dlg.onclose=()=>{el('kmaKey').value='';repaint();};
  ui('Paint').onclick=()=>{dlg.close();el('editGreen').click();};
  ui('Open').onclick=()=>open('Plans');el('envOpen').onclick=()=>open('Env');
  ui('Apply').onclick=()=>commit(false);ui('Then').onclick=()=>commit(true);
  window.addEventListener('env-change',()=>{
    reset('새 환경이 적용됐습니다. AI를 다시 계산하세요.');
    refresh(false);
  });
  initWeather(patch=>{
    applyWeather(patch);
    ui('Observation').textContent='지도에 적용한 조건　'+num('rgRain')+' mm/h · '+num('speed')+' m/s · '+experiment.air+'°C · '+experiment.hour+'시'+
      (patch.rate>200||patch.speed>40||patch.solar>1000?' · 모형 상한 200 mm/h, 40 m/s, 1000 W/m² 이내로 제한했습니다.':'');
  });
  status.textContent='AI 세 가지와 직접 그린 녹지를 비교하세요.';
  return {
    beforeEdit(){editingFrom=activeProposal;userPlots.set(manual);},
    afterEdit(apply,changed){
      if(apply){
        if(changed){manual.set(userPlots);reset('내 배치가 바뀌었습니다. 새로 비교하세요.');}
        use(1);
      }else if(editingFrom>1&&plans[editingFrom])use(editingFrom);
    }
  };
}
