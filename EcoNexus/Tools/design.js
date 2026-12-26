const planKey='eco-nexus:plan:v1', wideKey='eco-nexus:districts:v2';
const eligible = cell => cell.land_type==='urban' && !cell.residential;
function restorePlan(){
  let saved,outer;
  try{
    saved=JSON.parse(localStorage.getItem(planKey));
    outer=JSON.parse(localStorage.getItem(wideKey));
  }catch{}
  const valid=Array.isArray(saved)&&saved.length<=1024&&saved.every(i=>Number.isInteger(i)&&i>=0&&i<1024&&eligible(cells[i]));
  if(Array.isArray(outer)&&outer.length<=2*NMAP)for(const i of outer)
    if(Number.isInteger(i)&&i>=0&&i<2*NMAP&&coreCell(i)<0)userPlots[i]=1;
  if(valid)for(const k of saved)userPlots[coreLot(k)]=1;
  cells.forEach((c,i)=>c.green_custom=userPlots[coreLot(i)]);
  return valid||userPlots.includes(1);
}
function countGreen(){return cells.reduce((sum,c)=>sum+c.green_custom,0);}
function createGreenEditor(finish,buildings,repaint){
  const camera=new THREE.OrthographicCamera(-320,320,320,-320,1,25000);
  const board=el('paintSurface'),ctx=board.getContext('2d'),tools=el('designTools'),root=el('design');
  let side=32, scope='core', lots, draft, undo=[],redo=[],stroke=null,hover=null,ink=1,radius=0,active=false;
  let zoom=1,ox=0,oy=0,pan=null;
  const permitted=k=>allowedPlots[k]&&(!el('vacantOnly').checked||!lotBuildings[k]);
  function changeScope(key){
    endStroke();scope=key;
    el('editScope').value=scope;
    el('studyPlans').hidden=scope==='core';
    const spec=atlasScopes[key];
    side=spec.side; zoom=1;ox=oy=0;hover=null;
    lots=scope==='city'?wideLots:Array.from({length:side*side},(_,k)=>[scope==='core'?coreLot(k):k]);
    el('editSize').textContent=spec.dx+' m 격자';
    el('designGuide').textContent=key==='core'?'밝은 칸을 클릭하거나 끌어 심으세요. 주거지·도로·하천은 고정됩니다.':
      '밝은 칸을 칠하면 건물이 녹지로 바뀝니다. 휠로 확대하고 Shift를 누른 채 끌어 이동하세요. 도로와 물은 유지됩니다.';
    board.setAttribute('aria-label',spec.label+' 녹지 설계 격자');
    resize();repaint();
  }
  el('editScope').onchange=e=>changeScope(e.target.value);
  el('vacantOnly').onchange=()=>paint();
  function resize(){
    if(!active)return;
    const panel=tools.getBoundingClientRect();
    const narrow=matchMedia('(max-width:740px) and (orientation:portrait)').matches;
    const x0=narrow?0:panel.right+10,x1=innerWidth,y1=narrow?panel.top-4:innerHeight;
    const size=Math.max(32,Math.floor(Math.min(x1-x0,y1)-22));
    const left=Math.round((x0+x1-size)/2),top=Math.round((y1-size)/2);
    Object.assign(board.style,{left:left+'px',top:top+'px',width:size+'px',height:size+'px'});
    const spec=atlasScopes[scope],shown=side/zoom,scale=spec.dx*shown/size;
    ox=clamp(ox,0,side-shown);oy=clamp(oy,0,side-shown);
    const x=spec.x+(ox+.5*shown)*spec.dx+(innerWidth/2-left-size/2)*scale;
    const z=-spec.y-(side-oy-.5*shown)*spec.dx+(innerHeight/2-top-size/2)*scale;
    camera.position.set(x,3500,z);camera.up.set(0,0,-1);camera.lookAt(x,0,z);
    camera.left=-innerWidth*scale/2;camera.right=-camera.left;
    camera.top=innerHeight*scale/2;camera.bottom=-camera.top;camera.updateProjectionMatrix();
    el('editMagnify').textContent=zoom+'×';
    paint();
  }
  function magnify(by,x=.5,y=.5){
    endStroke();
    const before=side/zoom;
    zoom=clamp(zoom*by,1,scope==='core'?4:8);
    ox+=x*(before-side/zoom);oy+=y*(before-side/zoom);
    hover=null;resize();repaint();
  }
  el('zoomInEdit').onclick=()=>magnify(2);
  el('zoomOutEdit').onclick=()=>magnify(.5);
  board.onwheel=e=>{
    e.preventDefault();const r=board.getBoundingClientRect();
    magnify(e.deltaY<0?2:.5,(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height);
  };
  function paint(){
    if(!active)return;
    ctx.clearRect(0,0,1024,1024);
    let count=0,removed=0,area=0;
    const u=1024*zoom/side;
    for(let i=0;i<lots.length;i++){
      const x=(i%side-ox)*u,y=(side-1-Math.floor(i/side)-oy)*u;
      let on=false,can=false,home=false;
      for(const k of lots[i]){
        if(draft[k]){area+=plotArea(k);removed+=lotBuildings[k];on=true;}
        if(permitted(k))can=true;
        if(coreCell(k)>=0&&atlasBase[k].residential)home=true;
      }
      if(on)count++;
      if(x>1024||y>1024||x+u<0||y+u<0)continue;
      ctx.fillStyle=on?'rgba(5,163,108,.89)':home?'rgba(226,166,64,.46)':can?'rgba(191,239,249,.21)':'rgba(4,22,40,.37)';
      ctx.fillRect(x,y,u+.1,u+.1);
      if(can||home||on){
        ctx.lineWidth=u>14?1.25:.68;
        const d=u>14?1:.42;
        ctx.strokeStyle=on?'#71f6c4bb':home?'#ffe29f77':u>14?'#d8f9ffba':'#c2f7f980';
        ctx.strokeRect(x+d,y+d,u-2*d,u-2*d);
      }
      if(on&&u>=16){
        ctx.fillStyle='#bcffcf';ctx.beginPath();ctx.arc(x+u*.5,y+u*.45,u*.21,0,Math.PI*2);ctx.fill();
        ctx.fillRect(x+u*.44,y+u*.6,u*.12,u*.19);
      }
    }
    if(hover){
      const got=lots[hover.index],c=atlasBase[hover.index+(scope==='city'?NMAP:0)];
      const allowed=got.some(permitted)||got.some(k=>draft[k]);
      ctx.lineWidth=3;ctx.strokeStyle=allowed?'white':'#ff9175';
      ctx.strokeRect((hover.x-radius-ox)*u+1,(hover.y-radius-oy)*u+1,(2*radius+1)*u-2,(2*radius+1)*u-2);
      const cell=scope==='core'?cells[hover.index]:c;
      el('cellHint').textContent='('+cell.i+', '+cell.j+') · '+cell.elevation_m.toFixed(1)+' m · '+
        (allowed?(got.some(k=>draft[k])?'내 녹지':got.some(k=>lotBuildings[k])?'건물 전환':'빈터'):(palette[cover(cell,0)]||'보호 지역')+' 고정');
    }else el('cellHint').textContent='북쪽 ↑ · '+atlasScopes[scope].label+' · '+side+' × '+side;
    el('greenArea').textContent=area.toLocaleString('ko-KR')+' m²';
    el('greenCells').textContent=count+'칸';
    el('removedCount').textContent='건물 철거 '+removed+'동';
    el('greenMeter').firstElementChild.style.width=Math.min(100,area/640)+'%';
    el('areaNote').textContent=scope!=='core'?'중심부와 연결된 배치 · A·B 기준 64,000 m²':count===160?'A·B와 같은 면적입니다.':'A·B와 같은 면적까지 '+Math.abs(160-count)+'칸 '+(count<160?'남음':'초과');
    el('undoGreen').disabled=!undo.length;el('redoGreen').disabled=!redo.length;el('clearGreen').disabled=!area;
  }
  function at(e){
    const r=board.getBoundingClientRect(),w=side/zoom;
    const x=Math.floor(ox+(e.clientX-r.left)*w/r.width),y=Math.floor(oy+(e.clientY-r.top)*w/r.height);
    if(x<0||x>=side||y<0||y>=side||e.clientX<r.left||e.clientX>=r.right||e.clientY<r.top||e.clientY>=r.bottom)return null;
    return {x,y,index:x+(side-1-y)*side};
  }
  function stamp(x,y,value){
    for(let a=Math.max(0,x-radius);a<=Math.min(side-1,x+radius);a++)
      for(let b=Math.max(0,y-radius);b<=Math.min(side-1,y+radius);b++)
        for(const k of lots[a+(side-1-b)*side])if(!value||permitted(k))draft[k]=value;
  }
  function record(before) {
    if (before.some((v,i)=>v!==draft[i])) {
      undo.push(before);
      if(undo.length>128)undo.shift();
      redo=[];
    }
    paint();
  }
  function endStroke() {
    if(!stroke)return;
    const before=stroke.before;
    stroke=null;
    record(before);
  }
  function swap(source,target) {
    endStroke();
    if(!source.length)return;
    target.push(draft);draft=source.pop();paint();
  }
  function replace(values){
    endStroke();
    const before=draft;draft=values;record(before);
  }
  function tool(value) {
    ink=value;
    el('drawGreen').setAttribute('aria-pressed',ink===1);
    el('eraseGreen').setAttribute('aria-pressed',ink===0);
    board.style.cursor=ink?'crosshair':'cell';
  }
  board.oncontextmenu=e=>e.preventDefault();
  board.onpointerdown=e=>{
    if(stroke || !active || ![0,2].includes(e.button))return;
    if(e.shiftKey){pan={x:e.clientX,y:e.clientY,ox,oy};board.setPointerCapture(e.pointerId);return;}
    hover=at(e);
    if(!hover)return;
    e.preventDefault();
    board.setPointerCapture(e.pointerId);
    stroke={id:e.pointerId,last:hover,before:draft.slice(),value:e.button===2?0:ink};
    stamp(hover.x,hover.y,stroke.value);
    paint();
  };
  board.onpointermove=e=>{
    if(stroke&&e.pointerId!==stroke.id)return;
    if(pan){const f=side/zoom/board.getBoundingClientRect().width;
      ox=pan.ox-(e.clientX-pan.x)*f;oy=pan.oy-(e.clientY-pan.y)*f;resize();repaint();return;}
    const next=at(e);
    if(next?.index===hover?.index)return;
    hover=next;
    if(stroke&&hover){
      const prev=stroke.last || hover;
      const dx=hover.x-prev.x,dy=hover.y-prev.y;
      const n=Math.max(1,Math.abs(dx),Math.abs(dy));
      for(let s=1;s<=n;s++)stamp(prev.x+Math.round(dx*s/n),prev.y+Math.round(dy*s/n),stroke.value);
    }
    if(stroke)stroke.last=hover;
    paint();
  };
  board.onpointerleave=()=>{hover=null;paint();};
  board.onpointerup=board.onpointercancel=board.onlostpointercapture=e=>{
    pan=null;if(e.pointerId===stroke?.id)endStroke();
  };
  el('drawGreen').onclick=()=>tool(1);
  el('eraseGreen').onclick=()=>tool(0);
  const sizes=document.querySelectorAll('[data-brush]');
  sizes.forEach(b=>b.onclick=()=>{
    radius=(+b.dataset.brush-1)/2;
    sizes.forEach(a=>a.setAttribute('aria-pressed',a===b));
    paint();
  });
  el('undoGreen').onclick=()=>swap(undo,redo);
  el('redoGreen').onclick=()=>swap(redo,undo);
  function copy(kind){
    const next=draft.slice();
    for(const group of lots)for(const k of group)next[k]=kind&&k<NMAP&&atlasBase[k][kind]&&permitted(k)?1:0;
    replace(next);
  }
  // Offer two equal-area trials. Keep only fully editable, original urban
  // cells so a preset never rounds away a protected sub-plot.
  function trial(byWater){
    const offset=scope==='city'?NMAP:0;
    const mask=atlasBase.slice(offset,offset+NMAP);
    const distance=new Uint16Array(NMAP).fill(65535);
    const density=new Uint16Array(NMAP);
    const queue=[];
    const options=[];
    mask.forEach((cell,i)=>{
      if(cell.land_type==='sea'||cell.land_type==='river'){queue.push(i);distance[i]=0;}
      for(const k of lots[i])density[i]+=lotBuildings[k];
      if(cell.land_type==='urban'&&lots[i].length&&lots[i].every(permitted))options.push(i);
    });
    for(let a=0;a<queue.length;a++){
      const i=queue[a];
      for(const j of [i-128,i+128,i-1,i+1]){
        if(j<0||j>=NMAP||Math.abs((i&127)-(j&127))>1||distance[j]<=distance[i]+1)continue;
        distance[j]=distance[i]+1;queue.push(j);
      }
    }
    const nearby=i=>density[i]*4+(density[i-128]||0)+(density[i+128]||0)+
      ((i&127)>0?density[i-1]:0)+((i&127)<127?density[i+1]:0);
    const rank=new Int32Array(NMAP);
    for(const i of options)rank[i]=nearby(i);
    options.sort((a,b)=>byWater?(distance[a]-distance[b]||rank[a]-rank[b]||a-b):
      (rank[b]-rank[a]||distance[b]-distance[a]||a-b));
    if(!options.length){el('cellHint').textContent='조건에 맞는 빈터가 없습니다. 빈터 제한을 해제하세요.';return;}
    const next=draft.slice();
    for(const group of lots)for(const k of group)next[k]=0;
    const n=Math.min(options.length,scope==='city'?100:160);
    for(const i of options.slice(0,n))for(const k of lots[i])next[k]=1;
    replace(next);
    el('areaNote').textContent=(byWater?'수변 우선':'밀집지 우선')+' · 같은 면적 비교용 '+n+'칸';
  }
  el('waterGreen').onclick=()=>trial(true);
  el('denseGreen').onclick=()=>trial(false);
  el('copyA').onclick=()=>copy('green_a');
  el('copyB').onclick=()=>copy('green_b');
  el('clearGreen').onclick=()=>copy(null);
  function close(apply){
    endStroke();
    const changed=apply&&draft.some((v,i)=>v!==userPlots[i]);
    let saved=true;
    if(apply){
      userPlots.set(draft);
      const inside=[],outside=[];
      cells.forEach((c,i)=>{c.green_custom=draft[coreLot(i)];if(c.green_custom)inside.push(i);});
      draft.forEach((v,i)=>{if(v&&coreCell(i)<0)outside.push(i);});
      try{localStorage.setItem(planKey,JSON.stringify(inside));localStorage.setItem(wideKey,JSON.stringify(outside));}
      catch{saved=false;}
    }
    active=false;root.hidden=true;document.body.classList.remove('editing');
    finish(apply,changed,saved,scope);
  }
  el('applyDesign').onclick=()=>close(true);
  el('exitDesign').onclick=()=>close(false);
  function key(e){
    if(e.key==='Escape')close(false);
    if(e.ctrlKey||e.metaKey) {
      const k=e.key.toLowerCase();
      if(k==='z'||k==='y'){
        e.preventDefault();
        el(k==='y'||e.shiftKey?'redoGreen':'undoGreen').click();
      }
    }
  }

  function open(key='core'){
    draft=userPlots.slice();hover=stroke=pan=null;undo=[];redo=[];tool(1);
    active=true;root.hidden=false;document.body.classList.add('editing');
    tools.scrollTop=0;changeScope(key);board.focus({preventScroll:true});
  }
  return {open,resize,camera,key,get active(){return active;}};
}
