// City-scale portfolio search. All costs use won. Each building is charged
// exactly once, using the same lot identifiers as the renderer.
function ledger(data){
  const {plots,buildings,env,limits}=data;
  const totals={roof:0,wall:0};
  const unit=limits.ground*10000*(.55+.45*env.density*Math.sqrt(env.height/10)*({pine:1.2,shrub:.75}[env.species]||1));
  const fees=plots.map(p=>p?{roof:0,wall:0,count:0,ground:Math.round(unit*p.area)}:null);
  for(const b of buildings){
    const roof=b.w*b.d*env.roof,wall=2*(b.w+b.d)*b.h*env.wall;
    totals.roof+=roof;totals.wall+=wall;
    const f=fees[b.lot];
    if(f){f.count++;f.roof+=roof;f.wall+=wall;}
  }
  const retrofit=(r,w)=>(r*limits.top+w*limits.face)*10000;
  const base=retrofit(totals.roof,totals.wall);
  // Reserve at most half a binding budget for existing buildings when
  // ground planting is also requested. Keep the two retrofit ratios linked.
  const cap=limits.budget*(limits.area>0?.5:1);
  const scale=base>cap?cap/base:1;
  function quote(ids,s=1){
    let roof=totals.roof,wall=totals.wall,area=0,count=0,ground=0;
    for(const k of new Set(ids)){
      const p=plots[k],f=fees[k];
      if(!p)throw Error('허용되지 않은 필지입니다.');
      roof-=f.roof;wall-=f.wall;count+=f.count;ground+=f.ground;area+=p.area;
    }
    roof=Math.max(0,roof)*s;wall=Math.max(0,wall)*s;
    const demo=Math.round(count*limits.demolition*10000);
    const retrofitCost=Math.round(retrofit(roof,wall));
    return {area,count,roof,wall,ground,demo,retrofitCost,cost:ground+demo+retrofitCost,scale:s};
  }
  return {quote,fees,base,retrofit,scale};
}

// Evolve ranked portfolios with crossover and mutation. Diminishing marginal
// benefit in a 3x3 neighbourhood discourages selecting a single dense clump.
// Constraints are hard at construction and checked again on the final quote.
function searchGreen(data,base,open,targeted=false){
  const {plots,limits,grid,env}=data,{side:n,cells}=grid;
  const {quote,fees,retrofit,base:fixed,scale}=ledger(data),s=open?1:scale;
  let seed=15173;
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
  const weights={balanced:[.4,.34,.16,.1],water:[.8,.1,.05,.05],heat:[.1,.8,.05,.05],
    wind:[.1,.12,.73,.05],air:[.1,.15,.1,.65]}[limits.goal];
  const clamp=a=>Math.min(1,Math.max(0,a));
  const city=new Float32Array(cells.length);
  for(let j=0;j<cells.length;j++){
    for(let y=-2;y<=2;y++)for(let x=-2;x<=2;x++){
      const b=cells[j+y*n+x];
      if(b?.land_type==='urban'&&(j%n+x)>=0&&j%n+x<n)city[j]+=.04;
    }
  }
  const list=[];
  for(let k=0;k<plots.length;k++){
    const p=plots[k];if(!p)continue;
    const i=p.i,f=fees[k],c=cells[i],urban=c.land_type==='urban';
    if(f.count>limits.max||p.area>limits.area)continue;
    const occupants=.15+.5*city[i]+(urban?.35:0);
    const wet=clamp(base.depth[i]/.1)*.65+.35*clamp(1-p.z/30);
    const hot=clamp((base.heat[i]-env.air+1)/12);
    const stagnant=clamp(1-base.wind[i]);
    const clearing=clamp(f.count*400/p.area);
    const draft=.12+stagnant*(.3+.7*clearing)+.15*clearing-.1*clamp(env.height*env.density/25);
    const dust=clamp(base.field[i]/Math.max(1e-9,base.peak));
    let q=occupants*(.04+weights[0]*wet+weights[1]*hot+weights[2]*draft+weights[3]*dust);
    if(targeted){
      // At the time of the largest urban flood a small change in loss may
      // keep a marginal cell below the 5 cm threshold. Also test its uphill
      // neighbours, without changing the threshold used in evaluation.
      let edge=0;
      for(let y=-1;y<=1;y++)for(let x=-1;x<=1;x++){
        const j=i+y*n+x;
        if(i%n+x<0||i%n+x>=n||cells[j]?.land_type!=='urban'||cells[j].elevation_m>c.elevation_m+.01)continue;
        const z=base.critical[j];
        const level=(data.weather?.threshold??5)/100;
        if(z>=level)edge=Math.max(edge,((x||y)?.55:1)*Math.exp(-85*(z-level)));
      }
      const focus={water:edge,heat:hot**3*occupants,wind:clearing*(.3+stagnant),
        air:dust**2*occupants,balanced:edge+.2*clearing+.15*dust}[limits.goal];
      q=.35*q+focus;
    }
    const delta=f.ground+f.count*limits.demolition*10000-s*retrofit(f.roof,f.wall);
    const unit=Math.max(.05,delta/p.area/Math.max(1,limits.ground*10000));
    list.push({i,k,count:f.count,a:p.area,q,delta,unit,congestion:f.count*400/p.area});
  }
  let best={score:-1,ids:[]},pool=[];
  const ranking=new Float64Array(plots.length);
  for(let round=0;round<14;round++){
    const ma=pool[Math.floor(random()*pool.length)],pa=pool[Math.floor(random()*pool.length)];
    const costWeight=open?0:round===0?1:random(), demoWeight=round===0?0:random()*1.5;
    for(const t of list){
      const inherited=round<4?0:.23*((ma?.has(t.k)?1:0)+(pa?.has(t.k)?1:0));
      const mutation=round===0?0:(random()-.5)*.66;
      ranking[t.k]=t.q*(1+mutation+inherited)/(t.unit**costWeight*(1+t.congestion*demoWeight));
    }
    list.sort((a,b)=>ranking[b.k]-ranking[a.k]||a.k-b.k);
    const ids=[],crowd=new Float32Array(cells.length);
    let area=0,count=0,cost=s*fixed,score=0;
    for(const t of list){
      if(area+t.a>limits.area||count+t.count>limits.max||(!open&&Math.round(cost+t.delta)>limits.budget))continue;
      const gain=t.q*t.a/(1+.22*crowd[t.i]);
      ids.push(t.k);area+=t.a;count+=t.count;cost+=t.delta;score+=gain;
      for(let y=-1;y<=1;y++)for(let x=-1;x<=1;x++)if(t.i%n+x>=0&&t.i%n+x<n&&cells[t.i+y*n+x])crowd[t.i+y*n+x]+=t.a/6400;
      if(area>=limits.area)break;
    }
    const proposal={ids,score};
    if(score>best.score)best=proposal;
    const offspring=new Set(ids);offspring.score=score;
    pool.push(offspring);pool.sort((a,b)=>b.score-a.score);pool.length=Math.min(4,pool.length);
  }
  const result=quote(best.ids,s);
  if(result.count>limits.max||result.area>limits.area||!open&&result.cost>limits.budget)
    throw Error('선택한 배치의 한도 검증에 실패했습니다.');
  return {...result,ids:best.ids};
}

function evaluateGreen(data,plan,index,progress,atMinute=0,retain=false){
  const {grid,weather,vehicles,plots}=data,mode=index?3:0;
  const env={...data.env,roof:data.env.roof*plan.scale,wall:data.env.wall*plan.scale};
  const set=new Set(plan.ids),cells=grid.cells.map(c=>({...c,green_custom:0,roofFraction:0}));
  for(const k of set)cells[plots[k].i].green_custom+=plots[k].area/6400;
  const buildings=data.buildings.filter(b=>!set.has(b.lot));
  for(const b of buildings)if(b.i>=0)cells[b.i].roofFraction+=b.w*b.d/6400;
  const atlas={...grid,cells,buildings};
  const flow=solveWideWind(atlas,weather.bearing,buildings,mode,env);
  const heat=climateTrial(atlas,mode,env,{minutes:weather.heatMinutes,water:weather.moisture});
  const air=simulateAir(atlas,flow,vehicles,mode,env,{speed:weather.speed,rain:weather.rate,minutes:10,load:weather.load});
  const hydro=createHydroModel(cells,mode,{...weather,dx:80,planting:env});
  const depth=new Float64Array(cells.length),critical=new Float64Array(cells.length);
  const aligned=new Float64Array(cells.length),minutesInFlood=new Uint16Array(cells.length);
  const area=grid.dx**2, limit=(weather.threshold??5)/100;
  let peakArea=0,peakLand=0,peakMinute=0,urbanWater=0,areaMinutes=0;
  const curve=[],land=[],urban=[],history=retain?[]:null;
  for(let k=0;k<cells.length;k++){
    const c=cells[k];
    if(c.land_type!=='sea'&&c.land_type!=='river')land.push(k);
    if(c.land_type==='urban')urban.push(k);
  }
  for(let t=1;t<=weather.minutes+30;t++){
    hydro.step(60,t<=weather.minutes?weather.rate:0);
    const stamp=hydro.metrics(),h=hydro.depth;
    if(history)history.push(Float32Array.from(h));
    let flood=0,total=0,water=0;
    for(const k of land){
      if(h[k]>=limit)total+=area;
      depth[k]=Math.max(depth[k],h[k]);
    }
    for(const k of urban){
      if(h[k]>=limit){flood+=area;minutesInFlood[k]++;}
      water+=h[k]*area;
    }
    // Independent, fixed original urban mask. Cross-check the 5 cm solver
    // counters and both volume balances at every exported sample.
    const pipeError=stamp.captured-stamp.surcharge-stamp.sewerOutflow-stamp.pipeStorage;
    if((limit===.05&&(flood!==stamp.urbanArea||total!==stamp.landArea))||
        Math.abs(water-stamp.urbanWater)>1e-5||
        ![pipeError,stamp.residual].every(v=>Number.isFinite(v)&&Math.abs(v)<Math.max(1e-5,stamp.rain*1e-10)))
      throw Error('광역 침수 면적 또는 물수지 검산에 실패했습니다.');
    if(t===atMinute)aligned.set(h);
    if(t===1||flood>peakArea){peakArea=flood;peakMinute=t;critical.set(h);}
    peakLand=Math.max(peakLand,total);urbanWater=Math.max(urbanWater,water);
    areaMinutes+=flood;curve.push(flood);
    if(t%10===0)progress(index,t/(weather.minutes+30));
  }
  const m=hydro.metrics(),result={...plan,peakArea,peakLand,urbanWater,peakMinute,areaMinutes,curve,
    roofStored:m.roofStored,residual:m.residual,temp:heat.urbanMean,speed:flow.mean*weather.speed,pm:air.mean};
  if(![result.temp,result.speed,result.pm,result.urbanWater].every(Number.isFinite))
    throw Error('환경 계산값을 확인하세요.');
  return {result,history,critical,aligned:index?aligned:critical,minutesInFlood,depth,wind:flow.speed,heat:heat.temperature,field:air.field,peak:air.peak};
}

// Rank actual simulation outputs. In water mode a smaller peak dominates
// secondary metrics, so better cooling cannot conceal worse flooding.
function preferGreen(a,b,goal){
  if(!b)return true;
  const keys={water:['peakArea','areaMinutes','urbanWater','peakLand','cost'],
    wind:['-speed','peakArea','cost'],heat:['temp','peakArea','cost'],
    air:['pm','peakArea','cost'],balanced:['-benefit','peakArea','cost']}[goal];
  for(const key of keys){
    const desc=key.startsWith('-'),k=desc?key.slice(1):key;
    if(a[k]!==b[k])return desc?a[k]>b[k]:a[k]<b[k];
  }
  return false;
}
function describeGreen(data,base,trial){
  const {grid,weather}=data,L=weather.threshold/100;
  const a=trial.result,r=base.result;
  const saved=[],added=[];
  for(let i=0;i<grid.cells.length;i++){
    if(grid.cells[i].land_type!=='urban')continue;
    if(base.critical[i]>=L&&trial.aligned[i]<L)saved.push(i);
    if(base.critical[i]<L&&trial.aligned[i]>=L)added.push(i);
  }
  if(a.curve[r.peakMinute-1]!==r.peakArea+(added.length-saved.length)*grid.dx**2)
    throw Error('같은 시각의 침수 변화와 면적이 일치하지 않습니다.');
  const flood=(r.peakArea-a.peakArea)/Math.max(grid.dx**2,r.peakArea)+
    .22*(r.urbanWater-a.urbanWater)/Math.max(1,r.urbanWater)+
    .18*(r.areaMinutes-a.areaMinutes)/Math.max(grid.dx**2,r.areaMinutes);
  const benefit=.4*flood+.34*(r.temp-a.temp)/Math.max(8,Math.abs(r.temp-data.env.air))+
    .16*(a.speed-r.speed)/Math.max(.1,r.speed)+.1*(r.pm-a.pm)/Math.max(.001,r.pm);
  return {...a,saved,added,benefit};
}

// Use original water surface elevations to trace actual descending links.
// The heuristic only proposes plots. No surrogate score decides a winner.
function greenCandidates(data,base,open){
  const {plots,weather,limits,grid,env}=data,{cells,side:n}=grid;
  const account=ledger(data),{quote,fees,retrofit}=account,s=open?1:account.scale;
  const L=weather.threshold/100, key=p=>p.ids.slice().sort((a,b)=>a-b).join('.');
  const byCell=cells.map(()=>[]),allowed=[];
  for(let k=0;k<plots.length;k++)if(plots[k]){
    const p=plots[k],f=fees[k];
    if(p.area>limits.area||f.count>limits.max)continue;
    const price=f.ground+f.count*limits.demolition*10000-s*retrofit(f.roof,f.wall);
    const t={k,i:p.i,area:p.area,count:f.count,price,unit:Math.max(1,price/p.area)};
    byCell[p.i].push(t);allowed.push(t);
  }
  const around=(k,r=1)=>{
    const a=[],x=k%n,y=k/n|0;
    for(let v=Math.max(0,y-r);v<=Math.min(n-1,y+r);v++)
      for(let u=Math.max(0,x-r);u<=Math.min(n-1,x+r);u++)a.push(v*n+u);
    return a;
  };
  const earlier=new Set(),courses=[],links=[];
  const head=k=>cells[k].elevation_m+base.critical[k];
  const upstream=i=>[i-1,i+1,i-n,i+n].filter(j=>cells[j]&&Math.abs(j%n-i%n)<=1&&head(j)>head(i)&&!['sea','river'].includes(cells[j].land_type));
  const targets=[];
  for(let i=0;i<cells.length;i++){
    if(cells[i].land_type!=='urban'||base.critical[i]<L)continue;
    targets.push(i);
    for(const j of upstream(i)){
      const h=base.critical[j],flow=h**(5/3)*Math.sqrt(head(j)-head(i))/cells[j].manning_n;
      links.push({i,j,h,flow,gap:base.critical[i]-L});
    }
  }
  targets.sort((a,b)=>base.critical[a]-base.critical[b]);
  function pack(list,label){
    let area=0,count=0,cost=account.base*s;
    const ids=[],used=new Set();
    for(const t of list){
      if(!t||used.has(t.k)||area+t.area>limits.area||count+t.count>limits.max||
        (!open&&Math.round(cost+t.price)>limits.budget))continue;
      area+=t.area;count+=t.count;cost+=t.price;ids.push(t.k);used.add(t.k);
      if(area===limits.area)break;
    }
    return {ids,...quote(ids,s),label};
  }
  function inflows(variant){
    const list=[];
    for(const {i,j,h,flow,gap} of links){
      const outside=h<L*(variant===3?.8:.66)||h>L*1.1;
      if((variant===0||variant===2||variant===3)&&!outside)continue;
      const v=variant===0?Math.exp(-7*gap/L)*Math.min(1,flow/.01):
        variant===2?flow*Math.exp(-10*gap/L):
        variant===3?Math.exp(-6*gap/L):flow/Math.max(.0005,gap);
      if(v>1e-8)for(const t of byCell[j])list.push({t,q:v/(open?1:t.unit)});
    }
    return list.sort((a,b)=>b.q-a.q).map(a=>a.t);
  }
  function second(){
    const high=i=>upstream(i).sort((a,b)=>base.critical[b]**(5/3)*Math.sqrt(head(b)-head(i))-
      base.critical[a]**(5/3)*Math.sqrt(head(a)-head(i)));
    return targets.flatMap(i=>high(i).flatMap(j=>high(j).flatMap(k=>byCell[k])));
  }
  function adapt(round,history,best){
    const negative=new Set(),kept=new Set(),benefit=new Float64Array(cells.length);
    for(const h of history){
      const a=h.result;
      for(const k of a.added)for(const j of around(k))negative.add(j);
      const touched=new Set(a.ids.map(k=>plots[k].i));
      for(const i of a.saved)for(const j of around(i,2)){
        if(!touched.has(j))continue;
        benefit[j]+=1/(1+Math.abs(j%n-i%n)+Math.abs((j/n|0)-(i/n|0)));
        for(const t of byCell[j])kept.add(t.k);
      }
      for(let i=0;i<cells.length;i++){
        if(cells[i].land_type!=='urban')continue;
        const reduced=(base.minutesInFlood[i]-h.minutesInFlood[i])*.05+(base.depth[i]-h.depth[i])/L;
        if(Math.abs(reduced)<.01)continue;
        for(const j of around(i))if(touched.has(j))benefit[j]+=reduced*.15;
      }
    }
    const elite=new Set(best.ids),extra=[];
    let seed=(round+2)*91283;
    const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    const cautious=round%3===1;
    for(const t of allowed){
      const {i,k}=t,danger=base.critical[i]>=L*.91&&base.critical[i]<L;
      if(negative.has(i)||danger&&!kept.has(k))continue;
      if(cautious&&!kept.has(k)&&!(elite.has(k)&&benefit[i]>.02))continue;
      const heat=Math.max(0,base.heat[i]-env.air)/10,pm=base.field[i]/Math.max(1e-7,base.peak);
      const goal=limits.goal==='heat'?heat:limits.goal==='air'?pm:limits.goal==='wind'?t.count*400/t.area:0;
      const q=(kept.has(k)?6:0)+(elite.has(k)?(round%2?.9:2):0)+benefit[i]+goal+.25*heat+.2*pm+.2*base.depth[i]/L;
      extra.push({t,value:q*(.74+.52*rand())/(open?1:Math.pow(t.unit,round%2?.14:.04))});
    }
    const list=extra.sort((a,b)=>b.value-a.value).map(a=>a.t);
    if(round%3===2)list.unshift(...inflows(round%4).filter(t=>kept.has(t.k)&&!negative.has(t.i)));
    return pack(list,cautious?'침수 개선 구역 선별':'결과 반영 재배치');
  }
  function goalProposal(index){
    let seed=28171+index*26479;
    const rank=allowed.map(t=>{
      const i=t.i,f=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
      const heat=Math.max(0,base.heat[i]-env.air),stagnant=t.count*400/t.area/(.1+base.wind[i]);
      const dust=base.field[i]/Math.max(1e-9,base.peak);
      const v=({heat,wind:stagnant,air:dust})[limits.goal]??(base.depth[i]+base.minutesInFlood[i]*.002);
      return {t,value:(v+.001)*(.65+f()*.7)/(open?1:t.unit**.2)};
    });
    return pack(rank.sort((a,b)=>b.value-a.value).map(a=>a.t),'우선 목표 분산 배치');
  }
  const flood=limits.goal==='water'||limits.goal==='balanced';
  if(flood&&targets.length){
    courses.push(()=>pack(inflows(0),'상류 유입 저감'),()=>pack(second(),'상류 두 구간'),
      ()=>pack(inflows(1),'유입량 대비 비용'));
  }
  courses.push(()=>({...searchGreen(data,base,open,true),label:'위험 지역 집중'}));
  if(!flood)courses.push(()=>goalProposal(1));
  courses.push(()=>({...searchGreen(data,base,open,false),label:'시가지 분산'}));
  if(!flood&&targets.length)courses.push(()=>pack(inflows(0),'상류 유입 저감'));
  let count=0;
  function next(history,best){
    if(!allowed.length)return null;
    for(let tries=0;tries<9;tries++){
      const j=count++;
      let p;
      if(courses.length)p=courses.shift()();
      else if(j===5&&targets.length&&flood){
        const avoid=new Set(best.added.flatMap(i=>around(i)));
        const fill=history.find(h=>h.result.label==='위험 지역 집중')?.result.ids||[];
        const ids=best.ids.concat(fill).filter(k=>!avoid.has(plots[k].i));
        const lookup=new Map(allowed.map(t=>[t.k,t]));
        p=pack(ids.map(k=>lookup.get(k)),'새 침수 구역 회피');
      }
      else if(j===6&&targets.length&&flood)p=pack(inflows(2),'유입 강도 집중');
      else if(j===8&&targets.length&&flood)p=pack(inflows(3),'침수 경계 보호');
      else if(j%4===0||tries>3)p=goalProposal(j);
      else p=adapt(j,history,best);
      if(!p.ids.length||earlier.has(key(p)))continue;
      if(new Set(p.ids).size!==p.ids.length||p.count>limits.max||p.area>limits.area||!open&&p.cost>limits.budget)
        throw Error('배치 한도 검산에 실패했습니다.');
      earlier.add(key(p));return p;
    }
    return null;
  }
  function extend(plan,history){
    const avoid=new Set();
    for(const h of history)for(const i of h.result.added)for(const j of around(i))avoid.add(j);
    for(let i=0;i<cells.length;i++)if(cells[i].land_type==='urban'&&base.critical[i]>.86*L&&base.critical[i]<L)
      for(const j of around(i))avoid.add(j);
    const lookup=new Map(allowed.map(t=>[t.k,t]));
    const spare=allowed.filter(t=>!avoid.has(t.i)).map(t=>({t,score:Math.min(1,base.depth[t.i]/L)+
      (cells[t.i].land_type==='urban'?.4:0)+base.heat[t.i]/70}));
    return pack([...plan.ids.map(k=>lookup.get(k)),...spare.sort((a,b)=>b.score-a.score).map(a=>a.t)],'선택안 주변 추가 녹지');
  }
  return {next,extend,empty:pack([],'지상 추가 없음')};
}


// Candidate proposal only. Trace the sensitivity of a smoothed flood
// threshold backwards over minute samples of the actual run. Linearize
// soil losses and Manning transfers, freezing pipe flows and the river.
// Neither this estimate nor the smooth threshold is used for scoring.
function floodPreference(data,plan,history,width=.11,spread=.022,tilt=0){
  const {weather:w,plots,env,grid}=data,{cells,dx,side:n}=grid;
  const len=cells.length,vec=()=>new Float64Array(len),z=vec(),rough=vec(),dn=vec(),ks=vec(),frac=vec();
  const land=[],urban=[],a=[],b=[],sea=[];
  const grass=cells.find(c=>c.land_type==='grass')||cells[0],L=w.threshold/100;
  const leaf=Math.sqrt(env.density)*Math.pow(env.height/10,.28)*({pine:1.08,shrub:.75}[env.species]||1);
  for(const k of plan.ids)frac[plots[k].i]+=plots[k].area/(dx*dx);
  for(let i=0;i<len;i++){
    const c=cells[i];z[i]=c.elevation_m;
    if(c.land_type==='sea'||c.land_type==='river')continue;
    land.push(i);if(c.land_type==='urban')urban.push(i);
    dn[i]=w.greenEffect==='infiltration'?0:grass.manning_n*(.65+.35*leaf)-c.manning_n;
    rough[i]=c.manning_n+frac[i]*dn[i];
    ks[i]=w.greenEffect==='resistance'?0:(grass.ksat_mm_h*(1-grass.impervious_fraction)*(.8+.2*leaf)-c.ksat_mm_h*(1-c.impervious_fraction))/3600000;
  }
  for(const i of land)for(const j of [i-1,i+1,i-n,i+n]){
    if(!cells[j]||Math.abs(i%n-j%n)>1)continue;
    if(rough[j]&&j>i){a.push(i);b.push(j);}
    if(!rough[j]&&w.boundary==='open')sea.push(i);
  }
  const lam=vec(),delta=vec(),grad=vec(),rate=vec();
  const m=a.length,x=new Uint16Array(m),y=new Uint16Array(m);
  const flux=new Float64Array(m),d1=new Float64Array(m),d2=new Float64Array(m);
  const unit=2/(dx*Math.sqrt(dx)),sigma=Math.max(.0004,L*width);
  for(let t=history.length-1;t>=0;t--){
    const h=history[t],peak=Math.max(dx*dx,plan.peakArea);
    const weight=Math.exp((plan.curve[t]-peak)/(spread*peak));
    for(const i of urban){
      const r=(h[i]-L)/sigma;
      if(Math.abs(r)<9)lam[i]+=weight*Math.exp(-Math.abs(r))*(r<0?1-tilt:1+tilt);
    }
    rate.fill(0);let active=0;
    for(let j=0;j<m;j++){
      let u=a[j],v=b[j],drop=z[u]+h[u]-z[v]-h[v];
      if(drop<0){const tmp=u;u=v;v=tmp;drop=-drop;}
      const depth=h[u]+Math.min(0,z[u]-z[v]);
      if(depth<=0||drop<1e-9)continue;
      const k=active++;x[k]=u;y[k]=v;
      const f=unit*depth*Math.cbrt(depth*depth)*Math.sqrt(drop)/(rough[u]+rough[v]);
      flux[k]=f/(rough[u]+rough[v]);
      d2[k]=.5*f/drop;d1[k]=d2[k]+(5/3)*f/depth;
      rate[u]+=d1[k];rate[v]+=d2[k];
    }
    for(let step=0;step<4;step++){
      delta.fill(0);
      for(let k=0;k<active;k++){
        const i=x[k],j=y[k],v=lam[i]-lam[j];
        const s=15*v/Math.max(1,16*rate[i],16*rate[j]);
        delta[i]-=d1[k]*s;delta[j]+=d2[k]*s;
        grad[i]+=s*flux[k]*dn[i];grad[j]+=s*flux[k]*dn[j];
      }
      for(const i of sea){
        const outlet=15*.5*unit*Math.cbrt(h[i]*h[i])*Math.sqrt(Math.max(0,z[i]+h[i]))/rough[i];
        const s=lam[i]*Math.min(.12,outlet);
        delta[i]-=(5/3)*s;grad[i]+=s*h[i]*dn[i]/rough[i];
      }
      for(const i of land){
        lam[i]=h[i]>0?Math.max(0,lam[i]+delta[i]):0;
        grad[i]-=15*lam[i]*ks[i];
      }
    }
  }
  return grad;
}

// Blend the neighbourhoods that actually reduced depth at the original
// peak. Keep the incumbent outside of sensitive blocks. Every composite
// must still survive all minutes of a new storm + drawdown simulation.
function mergeCatchments(data,pool,incumbent,radius){
  const {grid:{side:n,cells},plots,weather}=data,L=weather.threshold/100;
  const ref=new Array(cells.length),score=new Float64Array(cells.length);
  const winners=new Map();
  for(let i=0;i<cells.length;i++){
    if(cells[i].land_type!=='urban')continue;
    let low=Infinity,high=-Infinity,pick;
    for(const ev of pool){
      const v=ev.aligned[i];
      const risk=Math.max(-1,Math.min(1,(v-L)/(.08*L)))+(v>=L?.5:0);
      if(risk<low||risk===low&&ev.depth[i]<pick.depth[i]){low=risk;pick=ev;}
      high=Math.max(risk,high);
    }
    if(low===high||incumbent.aligned[i]<L||pick.aligned[i]>=L)continue;
    if(!winners.has(pick))winners.set(pick,new Set(pick.result.ids));
    const x=i%n,y=Math.floor(i/n);
    for(let u=Math.max(0,x-radius);u<=Math.min(n-1,x+radius);u++)
      for(let v=Math.max(0,y-radius);v<=Math.min(n-1,y+radius);v++){
        const w=(high-low)/(1+Math.hypot(u-x,v-y)),j=v*n+u;
        if(w>score[j]){score[j]=w;ref[j]=winners.get(pick);}
      }
  }
  const keep=new Set(incumbent.result.ids),ids=[];
  plots.forEach((p,k)=>{if(p&&(ref[p.i]||keep).has(k))ids.push(k);});
  return ids;
}

async function unlimitedGreen(data,base,cache,streams,account,order,pair,rounds){
  const {plots}=data,all=[];
  plots.forEach((p,k)=>{if(p)all.push(k);});
  // The domain is the editable map. No cost, demolition or planting
  // ceiling is used in this search, including when all three inputs are 0.
  const free={free:true,history:[],seen:new Set(),best:null};
  const make=(ids,label)=>({ids,label,...account.quote(ids,1),retain:true});
  const previous=[make([],'지상 추가 없음'),make(data.manual,'내 배치 검증'),
    ...streams.map((s,i)=>make(s.best.ids,i?'예산 무시안 검증':'예산안 검증'))];
  // A cooling or wind winner need not be the least-flooded design.
  // Also carry over the water winners, with the requested roof/wall rates.
  if(data.limits.goal!=='water')for(const s of streams){
    let best=null;
    for(const {result:r} of s.history)if(preferGreen(r,best,'water'))best=r;
    if(best)previous.push(make(best.ids,'다른 목표의 침수 우수안'));
  }
  for(let j=0;j<previous.length;j+=2)await pair(previous[j],previous[j+1],free);
  function propose(ev,width,spread,tilt,cut){
    const g=floodPreference(data,ev.result,ev.history,width,spread,tilt);
    return all.filter(k=>g[plots[k].i]<-cut);
  }
  // Build the next generation from the last measured winner. Alternate
  // broad upstream changes with local repairs to still-flooded cells.
  const presets=[[.17,.06,.1,1e-5],[.09,.03,.1,1e-5],[.04,.005,.97,0],
    [.024,.01,.3,1e-6],[.11,.008,.8,0],[.055,.05,.25,5e-6],
    [.15,.035,.6,1e-6],[.08,.03,0,1e-4],[.22,.02,.45,1e-5]];
  const pool=[base],batch=rounds-1;
  function remember(p){
    const ev=cache.get(order(p));
    if(!pool.includes(ev))pool.push(ev);
    const leader=cache.get(order(free.best));
    for(const item of cache.values())if(item!==base&&item!==leader)item.history=null;
  }
  for(let j=0;j<batch;j++){
    postMessage({freeStep:j+1,batch,minimum:free.best.peakArea});
    if(j===0){
      const initial=make(propose(base,...presets[0]),'유입 경로 분석');
      await pair(make(all,'전 필지 녹화'),initial,free);
      remember(initial);
      if(!all.length||!base.result.peakArea&&!free.best.peakArea&&!free.best.urbanWater)break;
      continue;
    }
    const parent=cache.get(order(free.best)),source=parent.history?parent:base;
    const step=Math.ceil(j/2);
    let p;
    if(j%2)p=make(propose(source,...presets[step]),'수심 피드백 '+step);
    else if(step<=3)p=make(mergeCatchments(data,pool,parent,[1,2,1][step-1]),'구역별 우수안 조합 '+step);
    else{
      // A wide change can improve the rest of the storm while losing the
      // peak. Restore the incumbent's successful blocks in that proposal.
      const alt=pool[pool.length-1];
      p=make(mergeCatchments(data,[parent,alt],alt,[3,4,2,1][step-4]),'최대 침수 구역 보완 '+(step-3));
    }
    // Convergence can produce a repeat. Try a different spatial scale.
    for(let k=0;k<4&&free.seen.has(order(p));k++){
      const ids=k===0?mergeCatchments(data,pool,parent,step%4+1):
        propose(k===2?base:source,.035+.014*(step+k),.01+.006*k,.18*k,10**(-3-k));
      p=make(ids,'대안 탐색');
    }
    await pair(p,null,free);remember(p);
  }
  postMessage({index:4,result:free.best});
}

function greenWorkerSource(){
  return [createDrainNetwork,createHydroModel,solarPosition,computeClimate,climateSunlight,climateTrial,
    solveWideWind,simulateAir,ledger,searchGreen,evaluateGreen,greenCandidates,preferGreen,describeGreen,floodPreference,mergeCatchments,unlimitedGreen];
}
function createPlannerThread(src){
  const url=URL.createObjectURL(new Blob([src],{type:'text/javascript'}));
  try{return new Worker(url);}finally{URL.revokeObjectURL(url);}
}
function plannerWorker(){
  const src=[...greenWorkerSource(),greenWorkerSource,createPlannerThread,runGreen].map(String).join('\n')+'\nonmessage=runGreen;';
  return createPlannerThread(src);
}

async function runGreen(event){
  let helper=null;
  try{
    const data=event.data,{limits:l,env,weather}=data;
    weather.threshold??=5;
    if(![1,5,10,30].includes(weather.threshold))throw Error('침수 기준을 확인하세요.');
    const rounds=[4,8,16].includes(l.rounds)?l.rounds:8;
    const empty={ids:[],cost:0,count:0,area:0,scale:0,roof:0,wall:0,ground:0,demo:0,retrofitCost:0};
    const base=evaluateGreen(data,empty,0,(i,t)=>postMessage({i,t}),0,!!l.unlimited);
    const order=p=>p.ids.slice().sort((a,b)=>a-b).join('.')+'/'+(env.roof||env.wall?p.scale:0);
    const cache=new Map([[order(empty),base]]);
    const account=ledger(data);
    const manual={...account.quote(data.manual),ids:data.manual};
    const plans=[describeGreen(data,base,base),manual,null,null];
    if(l.unlimited)plans.push(null);
    postMessage({plans});
    postMessage({i:1,t:0});
    if(!cache.has(order(manual)))cache.set(order(manual),evaluateGreen(data,manual,1,(i,t)=>postMessage({i,t}),base.result.peakMinute));
    plans[1]={...describeGreen(data,base,cache.get(order(manual))),...manual};
    postMessage({index:1,result:plans[1]});
    // Offload the second independent proposal while the first runs here.
    // A single-thread browser or a blocked worker can run the same loop.
    if(typeof Worker!=='undefined'&&data.parallel!==false){
      try{
        helper=createPlannerThread(greenWorkerSource().map(String).join('\n')+
          '\nlet shared;onmessage=({data:p})=>{if(p.setup){shared=p.setup;return;}'+
          'postMessage(evaluateGreen(shared,p.plan,3,()=>{},p.minute,p.plan.retain));};');
        helper.onerror=()=>{helper?.terminate();helper=null;};
        helper.postMessage({setup:data});
      }catch{helper?.terminate();helper=null;}
    }
    const noProgress=()=>{},at=base.result.peakMinute;
    const solve=p=>evaluateGreen(data,p,3,noProgress,at,p.retain);
    const solveAsync=p=>new Promise(resolve=>{
      helper.onmessage=e=>resolve(e.data);
      helper.onerror=e=>{e.preventDefault();helper?.terminate();helper=null;resolve(null);};
      helper.postMessage({plan:p,minute:at});
    });
    const streams=[false,true].map(open=>({open,gen:greenCandidates(data,base,open),history:[],seen:new Set(),best:null}));
    let seq=0;
    function accept(s,p,ev,reuse){
      if(s.seen.has(order(p)))return;
      s.seen.add(order(p));
      const r={...describeGreen(data,base,ev),...p,serial:++seq,reuse};
      if(s.best==null||preferGreen(r,s.best,s.free?'water':l.goal))s.best=r;
      s.history.push({result:r,minutesInFlood:ev.minutesInFlood,depth:ev.depth});
      const index=s.free?4:s.open?3:2;
      postMessage({trial:r,indexOfTrial:index,winner:s.best.serial,computed:cache.size});
    }
    async function pair(a,b,free=null){
      const ka=a&&order(a),kb=b&&order(b);
      const runA=a&&!cache.has(ka),runB=b&&!cache.has(kb)&&ka!==kb;
      const pending=helper&&runA&&runB?solveAsync(b):null;
      if(runA)cache.set(ka,solve(a));
      if(a)accept(free||streams[0],a,cache.get(ka),!runA);
      if(runB)cache.set(kb,(pending&&await pending)||solve(b));
      if(b)accept(free||streams[1],b,cache.get(kb),!runB);
    }
    await pair(...streams.map(s=>s.gen.empty));
    // A feasible hand-painted portfolio is also a candidate. Infeasible
    // manual inputs remain visible, but never enter the constrained pool.
    if(manual.count<=l.max&&manual.area<=l.area&&manual.ids.length){
      const p={...manual,label:'내 배치 검증'};
      await pair(manual.cost<=l.budget?p:null,p);
    }
    for(let round=0;round<rounds;round++){
      const next=streams.map(s=>s.finished?null:s.gen.next(s.history,s.best));
      next.forEach((p,i)=>{if(!p)streams[i].finished=true;});
      if(!next.some(Boolean))break;
      postMessage({round:round+1,rounds,phase:'run',labels:next.map(t=>t?.label||'')});
      await pair(...next);
      postMessage({round:round+1,rounds,phase:'end'});
    }
    // Carry a feasible winner into the other pool at that pool's retrofit
    // rate. A cache hit reuses a proven calculation, not an extra trial.
    const [a,b]=streams;
    const relax={ids:a.best.ids,...account.quote(a.best.ids,1),label:'예산안 교차 평가'};
    const conserve={ids:b.best.ids,...account.quote(b.best.ids,account.scale),label:'자유안 교차 평가'};
    await pair(conserve.cost<=l.budget?conserve:null,relax);
    if(a.best.serial!==undefined&&a.best.label==='자유안 교차 평가'){
      await pair(null,{ids:a.best.ids,...account.quote(a.best.ids,1),label:'예산안 교차 평가'});
    }
    const extension=b.gen.extend(a.best,a.history.concat(b.history));
    if(!b.seen.has(order(extension)))await pair(null,extension);
    if(extension.cost<=l.budget&&account.scale===1&&!a.seen.has(order(extension)))await pair(extension,null);
    for(const s of streams)postMessage({index:s.open?3:2,result:s.best});
    if(l.unlimited)await unlimitedGreen(data,base,cache,streams,account,order,pair,rounds);
    postMessage({done:true,computed:cache.size});
  }catch(e){postMessage({error:String(e.message)});}
  finally{helper?.terminate();}
}
