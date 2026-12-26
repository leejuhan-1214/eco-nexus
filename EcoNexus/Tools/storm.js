// Each snapshot is shared by the map, instruments, plots and CSV export.
// Integrate all four layouts in lockstep at 2 s. Keep 20 s frames.
function* stormFrames(cells, rate, minutes, options = {}) {
  const models = [0, 1, 2, 3].map(mode => createHydroModel(cells, mode, options));
  for (let t = 0; t <= (minutes + 30) * 60; t += 20) {
    yield models.map(m => {
      if (t) m.step(20, t <= minutes * 60 ? rate : 0);
      const values = m.metrics();
      // Capture and surcharge are internal transfers. Verify the pipe budget
      // separately from rainfall, external discharge and stored water.
      const pipeResidual = values.captured-values.surcharge-values.sewerOutflow-values.pipeStorage;
      const worst = Math.max(Math.abs(values.residual),Math.abs(pipeResidual));
      if (!Number.isFinite(worst) || worst > Math.max(1e-8, values.rain * 1e-6)) {
        throw new Error('물수지 검증에 실패했습니다.');
      }
      return {...values, pipeResidual, greenCells:m.greenCells, greenArea:m.greenArea,
        peakHomeMax:m.peakHomeMax, peakDepth:m.peakDepth,
        peakUrbanArea:m.peakUrbanArea, peakHomeArea:m.peakHomeArea, peakLandArea:m.peakLandArea,
        remainingAtPeak:m.peakUrbanArea-values.greenAtPeak,
        pipeFill:Float32Array.from(m.pipeFill), pipeFlow:Float32Array.from(m.pipeFlow),
        inletFlow:Float32Array.from(m.inletFlow), surchargeFlow:Float32Array.from(m.surchargeFlow),
        infiltrationMm:t === (minutes + 30) * 60 ? Float32Array.from(m.infiltrationMm) : undefined,
        depth:m.depth.slice(), flowX:Float32Array.from(m.flowX), flowY:Float32Array.from(m.flowY)};
    });
  }
}

function runStormWorker({data}) {
  let batch = [];
  for (const frame of stormFrames(...data)) {
    batch.push(frame);
    if (batch.length === 6) {
      postMessage(batch);
      batch = [];
    }
  }
  if (batch.length) postMessage(batch);
  close();
}

function createStormController(scene, coast, cam, repaint, choose, weather, locate, onPipes = () => {}) {
  const layer = createRainLayer(scene, coast, cam);
  const report = createStormReport();
  const seek = el('stormSeek');
  const slider = el('rainRate');
  const rateInput = el('rateNumber');
  const boundary = el('boundary');
  const evaporation = el('evaporation');
  const drainage = el('drainage');
  const clogging = el('clogging');
  const compare = el('compareStorm');
  const empty = new Float32Array(cells.length);
  let difference=false;
  el('diffMap').onclick=()=>{
    difference=!difference;
    el('diffMap').setAttribute('aria-pressed',String(difference));
    sync();repaint(false);
  };
  const names = ['원본', 'A 하천 주변형', 'B 분산형', '내 배치'];
  if(typeof planLabel==='function')Object.defineProperty(names,3,{get:planLabel});
  const colors = ['#ffbf75','#6ff1d1','#89baff','#d8a7ff'];
  const rows = names.map((name, i) => {
    const b = document.createElement('button');
    b.style.setProperty('--series',colors[i]);
    b.innerHTML = '<span>'+name+'</span><strong>—</strong><i></i>';
    b.onclick = () => choose(i);
    el('liveAreas').append(b);
    return b;
  });
  const fmt = v => Number(v.toFixed(2)).toLocaleString('ko-KR');
  const two = n => String(n).padStart(2,'0');
  const clock = s => two(Math.floor(s/60))+':'+two(s%60);
  let worker, timer, generation = 0, frames = [], pendingLayout = false;
  let rate, minutes, duration, options, active = false, playing = true, heatmap = false;
  let elapsed = 0, displayIndex = 0, animationTime = 0;

  function controls() {
    const done = elapsed >= duration;
    el('playStorm').textContent = done ? '다시 재생' : playing ? '일시정지' : '재생';
    el('rainPhase').textContent = !frames[displayIndex] ? '계산 중' : done ? '관찰 종료'
      : rate === 0 ? '강우 없음' : displayIndex*20 < minutes*60 ? '비 내리는 중' : '비 그침';
  }
  function syncCell(picked=false) {
    el('wetCell').hidden = !active || selected < 0;
    const readings = el('pointReadings');
    readings.hidden = true;
    if (!active || selected < 0) return;
    if (picked && getComputedStyle(el('compactControls')).display !== 'none') panel('none');
    const frame = frames[displayIndex];
    const v = frame?.[layout];
    el('cellDepth').textContent = cells[selected].land_type === 'river' ? '하천 제외' :
      v ? (v.depth[selected]*100).toFixed(2)+' cm' : '—';
    if (!v || cells[selected].land_type === 'river') return;
    readings.hidden = false;
    frame.forEach((s,i) => {
      const item = readings.children[i];
      item.style.color = colors[i];
      item.firstElementChild.textContent = (s.depth[selected]*100).toFixed(2);
      item.classList.toggle('active',i===layout);
    });
  }
  function sync() {
    if (!active) return;
    const frame = frames[displayIndex];
    const state = frame?.[layout];
    const t = displayIndex * 20;
    const stamp = clock(t);
    seek.value = t;
    el('stormClock').textContent = el('liveTime').textContent = stamp;
    el('accRain').textContent = '누적 '+fmt(Math.min(t, minutes*60)*rate/3600)+' mm';
    const scale = Math.max(400, ...rows.map((_,i) => frame?.[i].urbanArea || 0));
    rows.forEach((b, i) => {
      const area = frame?.[i].urbanArea;
      b.setAttribute('aria-pressed', String(layout === i));
      b.children[1].textContent = frame ? fmt(area)+' m²' : '—';
      b.children[2].style.width = ((area || 0)/scale)*100+'%';
    });
    el('liveDepth').textContent = state ? (state.homeMax*100).toFixed(2)+' cm' : '—';
    el('liveGreen').textContent = state
      ? '새 녹지 '+fmt(state.greenPonding)+' · 남은 도시 '+fmt(state.remainingArea)+' m²' : '—';
    el('liveSewer').textContent = !state ? '—' : !state.drainage ? '관로 꺼짐'
      : '관로 방류 '+state.sewerFlow.toFixed(2)+' m³/s · 역류 '+state.activeSurcharges+'곳';
    el('findDeepest').disabled = !state?.homeMax;
    const {added,removed}=layer.setDifference(difference?frame?.[0]:null,state);
    el('diffKey').hidden=!difference;
    el('diffPlus').textContent=!layout?'아래에서 비교할 배치를 선택하세요.':
      !frame?'계산 중…':'■ 새 침수 '+fmt(added)+' m²';
    el('diffMinus').textContent=layout&&frame?'■ 해소 '+fmt(removed)+' m²':'';
    onPipes(state??null,true);
    layer.setFrame(state?.depth || empty, state?.flowX, state?.flowY);
    layer.setRain(frame && t < minutes*60 ? rate : 0);
    weather(t < minutes*60 ? rate : 0);
    controls();
    syncCell();
  }
  function collect(batch) {
    const waiting = !frames[displayIndex];
    frames.push(...batch);
    // After a layout edit resume at the preserved time, even when paused.
    if (waiting && frames[displayIndex]) {
      el('rewind').disabled = seek.disabled = el('playStorm').disabled = false;
      sync();
      repaint(false);
    }
    if (frames.length === duration/20+1) {
      compare.disabled = false;
      compare.textContent = '전체 결과 비교';
      worker = null;
      window.dispatchEvent(new Event('storm-ready'));
    }
  }
  function getInfiltration() {
    if (pendingLayout || !frames.length || frames.length !== duration/20 + 1) return null;
    return {label: `${rate} mm/h · ${minutes}분`+(options.greenEffect==="both"?"":options.greenEffect==="infiltration"?" · 침투만":" · 저항만"), byLayout: frames[frames.length - 1].map(s=>s.infiltrationMm)};
  }
  function start(request) {
    if (request !== generation) return;
    const args = [cells,rate,minutes,options];
    // A local worker may be unavailable on a managed school computer.
    // Yield to the browser between batches in that case.
    function local() {
      if (request !== generation) return;
      worker?.terminate();
      worker = null;
      frames = [];
      el('rewind').disabled = el('playStorm').disabled = seek.disabled = true;
      sync();
      const it = stormFrames(...args);
      function tick() {
        if (request !== generation) return;
        try {
          const batch = [];
          for (let i=0; i<4; i++) {
            const s = it.next();
            if (s.done) break;
            batch.push(s.value);
          }
          if (batch.length) collect(batch);
          if (compare.disabled) timer = setTimeout(tick,0);
        } catch(error) {
          playing = false;
          el('stormError').textContent = error.message;
          el('stormError').hidden = false;
          el('rainPhase').textContent = '계산 중단';
          el('rewind').disabled = el('playStorm').disabled = seek.disabled = true;
          compare.textContent = '조건을 다시 설정하세요';
          console.error(error);
        }
      }
      tick();
    }
    let url;
    try {
      const code = [createDrainNetwork,createHydroModel,stormFrames,runStormWorker].map(f=>f.toString()).join('\n')
        + '\nonmessage = runStormWorker;';
      url = URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
      const thread = worker = new Worker(url);
      thread.onmessage = e => {
        if (request === generation && thread === worker) collect(e.data);
      };
      thread.onerror = e => {
        e.preventDefault();
        if (thread === worker) local();
      };
      thread.postMessage(args);
    } catch {
      local();
    } finally {
      if (url) URL.revokeObjectURL(url);
    }
  }
  function restart(delay=0, preserveTime=false) {
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
    const request = ++generation;
    frames = [];
    if (el('comparison').open) el('comparison').close();
    if (!preserveTime) {
      displayIndex = elapsed = animationTime = 0;
      playing = true;
    }
    rate = +slider.value;
    minutes = +el('rainMinutes').value;
    options = {planting:typeof envSettings==='function'?envSettings():{},boundary: boundary.value || 'open', evaporation: evaporationValue(),
      drainage:percent(drainage,200), clogging:percent(clogging,100), greenEffect:el('greenEffect').value || 'both'};
    clogging.disabled = !options.drainage;
    duration = (minutes + 30) * 60;
    el('stormError').hidden = true;
    el('rewind').disabled = seek.disabled = compare.disabled = el('playStorm').disabled = true;
    compare.textContent = '네 배치 계산 중…';
    seek.max = duration;
    el('stormEnd').textContent = '/ '+clock(duration);
    el('totalRain').textContent = fmt(rate*minutes/60)+' mm';
    el('rainSpan').textContent = '강우 '+minutes+'분';
    pendingLayout = !active;
    if (active) {
      sync();
      repaint(false);
      timer = setTimeout(()=>start(request),delay);
    }
  }
  // Invalidate synchronously but let a burst of brush edits share one run.
  function invalidateLayout() { restart(150, true); }
  function jump(t) {
    playing = false;
    elapsed = Math.min(t, Math.max(0, frames.length-1)*20);
    displayIndex = Math.floor(elapsed/20);
    sync();
    repaint(false);
  }
  function advance(dt) {
    if (!active || !playing || !frames[displayIndex] || document.querySelector('dialog[open]')) return false;
    const available = Math.max(elapsed, (frames.length-1)*20);
    const next = Math.min(duration, elapsed + dt * +el('playSpeed').value, available);
    elapsed = next;
    if (elapsed >= duration) playing = false;
    const n = Math.floor(elapsed/20);
    if (n !== displayIndex) {
      displayIndex = n;
      sync();
    }
    animationTime += dt;
    layer.animate(animationTime);
    return playing;
  }
  function setActive(on) {
    active = layer.group.visible = on;
    el('storm').hidden = !on;
    if (on && !generation) restart();
    else if (on && pendingLayout) restart(0, true);
    else if (on) sync();
    else {
      onPipes(null,false);
      syncCell();
    }
  }
  seek.oninput = () => jump(+seek.value);
  el('rewind').onclick = () => jump(0);
  el('playStorm').onclick = () => {
    if (elapsed >= duration) jump(0);
    playing = !playing;
    controls();
    repaint(false);
  };
  slider.oninput = () => {
    rateInput.value = slider.value;
    restart(160);
  };
  function editRate(commit) {
    if (rateInput.value !== '') {
      const value = clamp(Math.round(+rateInput.value*10)/10,0,200);
      if (value !== +slider.value) {
        slider.value = value;
        restart(200);
      }
    }
    if (commit) rateInput.value = slider.value;
  }
  rateInput.oninput = () => editRate(false);
  rateInput.onchange = () => editRate(true);
  rateInput.onkeydown = e => { if (e.key === 'Enter') rateInput.blur(); };
  el('rainMinutes').onchange = () => restart();
  el('greenEffect').onchange = boundary.onchange = () => restart(0, true);
  function percent(input,max) {
    return Math.round(Math.max(0,Math.min(max,Number(input.value) || 0)));
  }
  for(const [input,key,max] of [[drainage,'drainage',200],[clogging,'clogging',100]]) {
    input.oninput = () => {
      if (input.value!=='' && percent(input,max)!==options?.[key]) restart(160,true);
    };
    input.onchange = () => {
      input.value = percent(input,max);
      if (+input.value!==options?.[key]) restart(0,true);
    };
    input.onkeydown = e => { if(e.key==='Enter') input.blur(); };
  }
  function evaporationValue() {
    return Math.min(1, Math.max(0, Math.round((Number(evaporation.value) || 0) * 10) / 10));
  }
  evaporation.oninput = () => {
    if (evaporation.value !== '' && evaporationValue() !== options?.evaporation) restart(180, true);
  };
  evaporation.onchange = () => {
    evaporation.value = evaporationValue();
    if (evaporationValue() !== options?.evaporation) restart(0, true);
  };
  evaporation.onkeydown = e => { if (e.key === 'Enter') evaporation.blur(); };
  el('depthMap').onclick = () => {
    heatmap = !heatmap;
    layer.setHeatmap(heatmap);
    el('depthLegend').hidden = !heatmap;
    el('depthMap').setAttribute('aria-pressed',heatmap);
    repaint(false);
  };
  function panel(tab) {
    el('storm').dataset.tab = tab;
    el('showRain').setAttribute('aria-pressed',tab === 'rain');
    el('showResults').setAttribute('aria-pressed',tab === 'results');
  }
  el('findDeepest').onclick = () => {
    const depth = frames[displayIndex]?.[layout].depth;
    if (!depth) return;
    let best = -1;
    for (let i=0;i<cells.length;i++) {
      if (cells[i].residential && (best<0 || depth[i]>depth[best])) best=i;
    }
    if (best>=0) locate(best);
  };
  panel('rain');
  el('showRain').onclick = () => { if(selected>=0)el('hideInfo').click(); panel('rain'); };
  el('showResults').onclick = () => { if(selected>=0)el('hideInfo').click(); panel('results'); };
  el('hideStorm').onclick = () => panel('none');
  compare.onclick = () => { if (!compare.disabled) report.open(frames,rate,minutes,layout); };
  for (const dialog of [el('comparison'),el('guide')]) {
    dialog.addEventListener('close',()=>repaint(false));
  }
  return {setActive, advance, sync, syncCell, invalidateLayout, getInfiltration, setBackground:layer.setBackground};
}
