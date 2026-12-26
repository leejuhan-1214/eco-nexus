function createStormReport() {
  const dialog = el('comparison');
  const plot = el('stormPlot');
  const metric = el('chartMetric');
  const detail = el('compareDetail');
  const colors = ['#ffbf75', '#6ff1d1', '#89baff', '#d8a7ff'];
  const names = ['원본', 'A 하천 주변형', 'B 분산형', '내 배치'];
  const short = ['원본', 'A', 'B', '내 배치'];
  if(typeof planLabel==='function')for(const n of [names,short])Object.defineProperty(n,3,{get:planLabel});
  const step = 20;
  const fmt = (n, digits = 0) => n.toLocaleString('ko-KR', {
    minimumFractionDigits: digits, maximumFractionDigits: digits
  });
  let records, rate, minutes, reference;
  let cursor = -1, left = 0, right = 0;
  const effect = s => s.greenEffect==='infiltration'?'침투만':s.greenEffect==='resistance'?'저항만':'침투와 저항';
  const boundaryText = s => s.boundary === 'open' ? '개방 경계' : '폐쇄 경계';
  const stamp = seconds => Math.floor(seconds/60)+'분 '+String(seconds%60).padStart(2,'0')+'초';

  function summary(last) {
    const first = last[0];
    const water = detail.value==='water';
    const pipes = first.drainage ? `관로 ${first.drainage}% · 빗물받이 막힘 ${first.clogging}%` : '관로 꺼짐';
    el('compareConditions').textContent =
      `${rate} mm/h · ${minutes}분 강우 · 총 ${fmt(rate * minutes / 60, 2)} mm · 종료 후 30분 관찰` +
      ` · 지표 ${boundaryText(first)} · 증발 설정 ${fmt(first.evaporationRate, 1)} mm/h · ${pipes} · 녹지 ${effect(first)}`;
    const floodRows = [
      ['추가 녹지 면적 (m²)', 'greenArea'],
      ['도시 최대 침수면적 (m²)', 'peakUrbanArea'],
      ['최대 면적 첫 시각', 'urbanPeakSeconds'],
      ['↳ 그중 새 녹지 (m²)', 'greenAtPeak'],
      ['↳ 그중 남은 도시 (m²)', 'remainingAtPeak'],
      [`공통 도시 ${first.commonCells}칸 최대 (m²)`, 'peakCommonArea'],
      ['주거지 최대 침수면적 (m²)', 'peakHomeArea'],
      ['주거지 최대 수심 (cm)', 'peakHomeMax', 100, 2],
      ['전체 육지 최대 침수면적 (m²)', 'peakLandArea'],
      ['도시 최대 지표수량 (m³)', 'peakUrbanWater', 1, 1]
    ];
    const waterRows = [
      ['누적 침투량 (m³)', 'infiltration', 1, 1],
      ['옥상 저류 (m³)', 'roofStored', 1, 1],
      ['누적 증발량 (m³)', 'evaporation', 1, 1],
      ['빗물받이 누적 유입 (m³)', 'captured', 1, 1],
      ['관로 누적 역류 (m³)', 'surcharge', 1, 1],
      ['관로 누적 방류 (m³)', 'sewerOutflow', 1, 1],
      ['관로 최대 방류 유량 (m³/s)', 'peakSewerFlow', 1, 3],
      ['관내 최대 저류량 (m³)', 'peakPipeStorage', 1, 1],
      ['마지막 관내 저류량 (m³)', 'pipeStorage', 1, 1],
      ['육지 경계 유출량 (m³)', 'landOutflow', 1, 1],
      ['서쪽 하천 유출량 (m³)', 'riverOutflow', 1, 1],
      ['서쪽 하천 최대 유량 (m³/s)', 'peakRiverFlow', 1, 3],
      ['마지막 지표수량 (m³)', 'surface', 1, 1]
    ];
    el('compareRows').innerHTML = (water ? waterRows : floodRows).map(([label, key, factor = 1, digits = 0]) =>
      '<tr><th scope="row">' + label + '</th>' +
      last.map(s => '<td>' + (key==='urbanPeakSeconds'
        ? (s.peakUrbanArea ? stamp(s[key]) : '—') : fmt(s[key] * factor, digits)) + '</td>').join('') + '</tr>'
    ).join('');
    const s = last[reference];
    const delta = d => (d>0?'+':'')+fmt(d)+' m²';
    const subject = names[reference]+'('+s.greenCells+'셀)';
    let note;
    if (!rate) note='비가 내리지 않아 네 배치 모두 지표수량과 침수면적이 0입니다.';
    else if (water) {
      note = !first.drainage ? '관로를 꺼서 빗물받이 유입과 관로 방류가 없습니다.'
        : `빗물받이 ${first.inletCount}곳의 누적 유입량은 관로 방류량, 지표로 돌아온 역류량, 관 안에 남은 물의 합과 같습니다. 지표 경계와 관로 방류구는 별개입니다.`;
    } else if (!s.greenCells&&!s.roofStored) {
      note = names[reference]+'에 추가한 녹지가 없어 원본과 결과가 같습니다. 도시 침수면적에는 새 녹지에 고인 물도 포함됩니다.';
    } else {
      note = `${subject}의 원본 대비 최대 침수면적 변화는 도시 전체 ${delta(s.peakUrbanArea-first.peakUrbanArea)}, 공통 도시 ${delta(s.peakCommonArea-first.peakCommonArea)}입니다. `+
        (s.greenAtPeak ? `도시 최대 시각에 새 녹지 ${fmt(s.greenAtPeak)} m²에도 물이 고였습니다.`
          : '도시 전체에는 새 녹지도 포함됩니다.');
    }
    el('takeaway').textContent = note;
    const error = Math.max(...last.map(s=>Math.max(Math.abs(s.residual),Math.abs(s.pipeResidual))));
    el('balance').textContent = `총 강우량 ${fmt(first.rain,1)} m³ = 옥상 저류 + 침투 + 증발 + 외부 유출(지표·관로) + 지표수 + 관내 저류. 전체와 관로의 물수지 오차는 `+
      (error < .001 ? '모두 0.001 m³ 미만입니다.' : `최대 ${fmt(error,3)} m³입니다.`);
  }

  function draw() {
    if (!dialog.open || !records) return;
    const w = plot.clientWidth, h = plot.clientHeight;
    if (!w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    plot.width = Math.round(w * dpr);
    plot.height = Math.round(h * dpr);
    const g = plot.getContext('2d');
    g.scale(dpr, dpr);
    g.font = '11px "Segoe UI", "Malgun Gothic", sans-serif';
    const key = metric.value;
    const value = s => key === 'homeMax' ? s.homeMax * 100 : s[key];
    const total = minutes + 30;
    const n = records.length - 1;
    const max = records.reduce((m, frame) => Math.max(m, ...frame.map(value)), 0);
    const base = Math.pow(10, Math.floor(Math.log10(max || 1)));
    const limit = Math.ceil((max || 1) * 4 / base) * base / 4;
    const ticks = Array.from({length: 5}, (_, i) => (limit * i / 4)
      .toLocaleString('ko-KR', {maximumSignificantDigits: 5}));
    left = Math.ceil(Math.max(...ticks.map(s => g.measureText(s).width))) + 10;
    right = w - 20;
    const top = 23, bottom = h - 24;
    const x = i => left + (right - left) * i / n;
    const y = v => bottom - (bottom - top) * v / limit;
    const stop = x(minutes * 60 / step);
    function line(x1, y1, x2, y2, color) {
      g.strokeStyle = color;
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x2, y2);
      g.stroke();
    }
    g.textAlign = 'center';
    if (rate) {
      g.fillStyle = 'rgba(98,172,239,.12)';
      g.fillRect(left, top, stop - left, bottom - top);
      g.fillStyle = '#aad2ff';
      g.fillText('강우', (left + stop) / 2, 14);
      g.fillStyle = '#c0d4de';
      g.fillText('비가 그친 뒤', (stop + right) / 2, 14);
      g.setLineDash([3, 3]);
      line(stop, top, stop, bottom, '#92b9dcaa');
      g.setLineDash([]);
    }
    g.fillStyle = '#c0d4de';
    const times = [0, minutes, total];
    for (let t = 10; t < total; t += 10) {
      if (times.every(m => Math.abs(x(m * 3) - x(t * 3)) > 41)) times.push(t);
    }
    for (const t of times) g.fillText(t + '분', x(t * 3), h - 6);
    g.textAlign = 'right';
    ticks.forEach((s, i) => {
      const pos = y(i * limit / 4);
      g.fillText(s, left - 7, pos + 4);
      line(left, pos, right, pos, '#e0f1ff28');
    });
    g.lineWidth = 2;
    g.lineJoin = 'round';
    colors.forEach((color, j) => {
      g.beginPath();
      // Keep the reference visible if the custom layout matches another line.
      g.setLineDash(j === 3 ? [6, 4] : []);
      g.strokeStyle = color;
      records.forEach((frame, i) => {
        const py = y(value(frame[j]));
        if (i === 0) g.moveTo(left, py);
        else {
          if (key.endsWith('Area') || key==='greenPonding') g.lineTo(x(i), y(value(records[i - 1][j])));
          g.lineTo(x(i), py);
        }
      });
      g.stroke();
    });
    g.setLineDash([]);
    if (cursor >= 0) {
      const px = x(cursor), sec = cursor * step;
      g.lineWidth = 1;
      line(px, top, px, bottom, '#ffffff88');
      const box = px + 127 < w ? px + 8 : Math.max(0, px - 123);
      g.fillStyle = '#071a2bee';
      g.fillRect(box, top, 115, 95);
      g.fillStyle = '#fff';
      g.textAlign = 'left';
      g.fillText(Math.floor(sec / 60) + '분 ' + (sec % 60) + '초', box + 8, top + 15);
      records[cursor].forEach((s, j) => {
        const py = top + 34 + j * 17;
        g.fillStyle = colors[j];
        g.textAlign = 'left';
        g.fillText(short[j], box + 8, py);
        g.textAlign = 'right';
        const digits = key.endsWith('Area') || key==='greenPonding' ? 0
          : ({homeMax:2,riverFlow:3,sewerFlow:3}[key] ?? 1);
        g.fillText(fmt(value(s), digits), box + 107, py);
      });
    }
  }

  function download() {
    if (!records || !dialog.open) return;
    const rows = [[
      '배치','설정 강우 강도(mm/h)','강우 시간(분)','강우 후 관찰(분)','경과 시간(초)',
      '누적 강수량(mm)','누적 강우 부피(m³)','누적 침투량(m³)','전체 지표수량(m³)','물수지 오차(m³)',
      '도시 지표수량(m³)','도시 침수면적(m²)','주거지 침수면적(m²)','육지 침수면적(m²)',
      '주거지 최대 수심(cm)','육지 최대 수심(cm)','현재까지 도시 최대 침수면적(m²)',
      '현재까지 주거지 최대 침수면적(m²)','현재까지 육지 최대 침수면적(m²)',
      '현재까지 주거지 최대 수심(cm)','현재까지 육지 최대 수심(cm)','침수 기준 수심(cm)',
      '추가 녹지 셀 수','추가 녹지 면적(m²)','경계 조건','설정 증발률(mm/h)','누적 증발량(m³)',
      '누적 전체 유출량(m³)','누적 육지 경계 유출량(m³)','누적 서쪽 하천 유출량(m³)',
      '육지 경계 유량(m³/s)','서쪽 하천 유량(m³/s)','현재까지 서쪽 하천 최대 유량(m³/s)',
      '새 녹지 물고임(m²)','남은 도시 침수면적(m²)','공통 도시 셀 수','공통 도시 침수면적(m²)',
      '현재까지 공통 도시 최대 침수면적(m²)','현재까지 도시 최대 침수면적 첫 시각(초)',
      '도시 최대 시각 새 녹지 물고임(m²)','도시 최대 시각 남은 도시 침수면적(m²)','현재까지 도시 최대 지표수량(m³)',
      '관로 통수능(%)','빗물받이 막힘(%)','빗물받이 수','관로 저장 용량(m³)',
      '누적 빗물받이 유입량(m³)','누적 관로 역류량(m³)','누적 관로 방류량(m³)','관내 저류량(m³)',
      '현재까지 최대 관내 저류량(m³)','빗물받이 유입 유량(m³/s)','역류 유량(m³/s)','관로 방류 유량(m³/s)',
      '현재까지 최대 관로 방류 유량(m³/s)','현재까지 최대 역류 유량(m³/s)','역류 지점 수','관로 물수지 오차(m³)','새 녹지의 효과','옥상 저류(m³)'
    ]];
    records.forEach((frame, i) => frame.forEach((s, j) => {
      rows.push([names[j], rate, minutes, 30, i * step,
        rate * Math.min(i * step, minutes * 60) / 3600, s.rain, s.infiltration, s.surface, s.residual,
        s.urbanWater, s.urbanArea, s.homeArea, s.landArea, s.homeMax * 100, s.maxDepth * 100,
        s.peakUrbanArea, s.peakHomeArea, s.peakLandArea, s.peakHomeMax * 100, s.peakDepth * 100, 5,
        s.greenCells, s.greenArea, boundaryText(s), s.evaporationRate, s.evaporation, s.outflow,
        s.landOutflow, s.riverOutflow, s.landFlow, s.riverFlow, s.peakRiverFlow,
        s.greenPonding,s.remainingArea,s.commonCells,s.commonArea,s.peakCommonArea,
        s.peakUrbanArea?s.urbanPeakSeconds:'',s.greenAtPeak,s.remainingAtPeak,s.peakUrbanWater,
        s.drainage,s.clogging,s.inletCount,s.pipeCapacity,s.captured,s.surcharge,s.sewerOutflow,s.pipeStorage,
        s.peakPipeStorage,s.inletRate,s.surchargeRate,s.sewerFlow,s.peakSewerFlow,s.peakSurchargeFlow,
        s.activeSurcharges,s.pipeResidual,effect(s),s.roofStored]);
    }));
    const csv = '\uFEFF' + rows.map(row => row.join(',')).join('\r\n') + '\r\n';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], {type: 'text/csv;charset=utf-8'}));
    const base = records[0][0];
    a.download = `ECO-NEXUS_${rate}mmh_${minutes}min_${base.boundary}_E${base.evaporationRate}_D${base.drainage}_C${base.clogging}_${base.greenEffect}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }

  el('chartLegend').innerHTML = short.map((s, i) =>
    `<span style="color:${colors[i]}">● ${s}</span>`).join(' ');
  el('closeComparison').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { if (!dialog.open) records = null; });
  el('saveStorm').addEventListener('click', download);
  metric.addEventListener('change', draw);
  detail.addEventListener('change',()=>{
    if (!records) return;
    summary(records[records.length-1]);
    metric.value = detail.value==='water' ? 'sewerFlow' : 'urbanArea';
    cursor=-1;
    draw();
  });
  window.addEventListener('resize', draw);
  plot.addEventListener('pointermove', e => {
    if (!records || right <= left) return;
    const fraction = Math.max(0, Math.min(1, (e.offsetX - left) / (right - left)));
    const index = Math.round(fraction * (records.length - 1));
    if (cursor !== index) { cursor = index; draw(); }
  });
  plot.addEventListener('pointerleave', () => { cursor = -1; draw(); });
  function open(frames, rainRate, duration, selectedLayout) {
    records = frames;
    rate = Number(rainRate);
    minutes = Number(duration);
    reference = selectedLayout || (frames[0][3].greenCells ? 3 : 1);
    cursor = -1;
    summary(records[records.length - 1]);
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    draw();
  }
  return {open};
}
