// ASOS clock values are KST wall-clock times. Use UTC arithmetic only for day numbering.
function kmaHour(raw) {
  const m=String(raw??'').trim().match(/^(?:(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})[ T]+(\d{1,2})(?::00(?::00)?)?|(\d{4})(\d{2})(\d{2})(\d{2})(?:00)?)$/);
  if(!m)return;
  const [year,month,date,hour]=(m[1]?m.slice(1,5):m.slice(5)).map(Number);
  const utc=Date.UTC(year,month-1,date,hour), d=new Date(utc);
  if(year<1900||hour>23||d.getUTCMonth()!==month-1||d.getUTCDate()!==date)return;
  return {hour,day:Math.floor((utc-Date.UTC(year,0,1))/86400000)+1,
          time:d.toISOString().slice(0,16).replace('T',' ')};
}
function kmaRecord(input,source='ASOS',note='') {
  if(!input||typeof input!=='object')return;
  const row=Object.create(null);
  for(const [key,value] of Object.entries(input)){
    const name=key.toLowerCase().replace(/\s+/g,'').replace(/\([^)]*\)/g,'');
    row[name]=String(value??'').trim();
  }
  const tm=kmaHour(row.tm??row.일시);
  if(!tm)return;
  function number(code,ko,min,max,str=row[code]??row[ko]){
    const qc=row[code+'qcflag']??row[code+'qcflg']??row[ko+'qc플래그'];
    if(qc&&Number(qc)!==0)return;
    if(!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(str))return;
    const n=Number(str);
    if(n>=min&&n<=max)return n;
  }
  const station=number('stnid','지점',1,999);
  const bases={108:['서울',37.57],133:['대전',36.37],156:['광주',35.17]};
  const name=(row.stnnm||row.지점명||'').replace(/[^가-힣a-zA-Z0-9 ._-]/g,'').trim().slice(0,32);
  const base=bases[station]||(!station&&Object.values(bases).find(b=>b[0]===name));
  const label=name||base?.[0]||(station?'지점 '+station:'관측지 미상');
  const wd=(row.wd??row.풍향??'').toUpperCase();
  const point='N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW 북 북북동 북동 동북동 동 동남동 남동 남남동 남 남남서 남서 서남서 서 서북서 북서 북북서'.split(' ').indexOf(wd);
  const direction=number('wd','풍향',0,360,point>=0?String((point%16)*22.5||360):wd);
  const speed=number('ws','풍속',0,120), cloud=number('dc10tca','전운량',0,10);
  const air=number('ta','기온',-90,70), rate=number('rn','강수량',0,500);
  const energy=number('icsr','일사',0,6);
  // ASOS 0° denotes calm, 360° denotes north. Our bearing points downwind from east.
  const bearing=direction&&speed!==0?(630-direction)%360:undefined;
  if([air,rate,speed,bearing,cloud,energy].every(x=>x===undefined))return;
  const title=label+' · '+tm.time;
  const values={hour:tm.hour,day:tm.day,source:source+' '+title+' KST',autoSun:energy===undefined};
  const summary=[],keep=[];
  function put(key,value,caption,display) {
    if(value===undefined){keep.push(caption);return;}
    values[key]=value;
    summary.push(caption+' '+display);
  }
  put('air',air,'기온',air+' °C');
  put('rate',rate,'강수',rate+' mm/h');
  put('speed',speed,'풍속',speed+' m/s');
  if(speed!==0)put('bearing',bearing,'풍향',direction+'°에서');
  put('cloud',cloud===undefined?undefined:cloud/10,'전운량',cloud+'/10');
  const lat=number('lat','위도',-90,90)??base?.[1];
  put('lat',lat,'위도',lat+'°');
  if(energy===undefined)summary.push('일사량 자동 추정');
  else{
    // ASOS hourly incident energy (MJ/m²) → hourly average flux (W/m²).
    values.solar=energy*1e6/3600;
    summary.push('일사 '+Math.round(values.solar)+' W/m²');
  }
  let preview=summary.join(' · ');
  if(note)preview+='. '+note;
  if(keep.length)preview+='. '+keep.join('·')+' 자료가 없거나 유효하지 않아 현재 값을 유지합니다.';
  return {values,title,preview};
}

// CSV supports quoted fields, escaped double quotes and multiline weather descriptions.
function kmaCSV(text) {
  const result=[],delimiter=text.split(/\r?\n/,1)[0].includes('\t')?'\t':',';
  let header,fields=[],field='',quoted=false;
  for(let i=0;i<=text.length;i++){
    const c=text[i]??'\n';
    if(c==='"'){
      if(quoted&&text[i+1]==='"'){field+='"';i++;}
      else quoted=!quoted;
    }else if(!quoted&&(c===delimiter||c==='\r'||c==='\n')){
      fields.push(field);field='';
      if(c===delimiter)continue;
      if(!header&&fields.length>1)header=fields;
      else if(header&&fields.length===header.length){
        const record=kmaRecord(Object.fromEntries(header.map((key,index)=>[key,fields[index]])));
        if(record)result.push(record);
      }
      fields=[];
      if(c==='\r'&&text[i+1]==='\n')i++;
    }else field+=c;
  }
  if(quoted)throw Error('CSV');
  return result;
}
function kmaJSON(data) {
  const status=data?.response?.header?.resultCode;
  if(status!=null&&Number(status)!==0)throw Error('ASOS');
  const rows=data?.response?.body?.items?.item??data?.items?.item??data?.items??data;
  return (Array.isArray(rows)?rows:[rows]).map(r=>kmaRecord(r)).filter(Boolean);
}
function kmaParse(bytes) {
  let text;
  try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
  catch{text=new TextDecoder('euc-kr',{fatal:true}).decode(bytes);}
  text=text.trim();
  return /^[\[{]/.test(text)?kmaJSON(JSON.parse(text)):kmaCSV(text);
}
function kmaExamples(){
  return [
    kmaRecord({tm:'2025071711',stnId:156,ta:24.5,dc10Tca:10,wd:'서남서',ws:3,rn:60},'날씨누리','일 누적 강수량이 16.5에서 76.5 mm로 늘었습니다'),
    kmaRecord({tm:'2025071711',stnId:133,ta:22,dc10Tca:10,wd:'남동',ws:3,rn:33.2},'날씨누리','일 누적 강수량이 89.3에서 122.5 mm로 늘었습니다'),
    kmaRecord({tm:'2025072614',stnId:108,ta:35.5,dc10Tca:3,wd:'북동',ws:2.2,rn:0},'날씨누리','강수 기록이 비어 있어 0 mm/h로 가정했습니다')
  ];
}
function kmaYesterday(timestamp=Date.now()){
  return new Date(timestamp+(9-24)*3600000).toISOString().slice(0,10);
}
async function kmaRequest(key,date,station){
  const tm=kmaHour(date+' 00');
  if(!key.trim()||!tm||tm.time.slice(0,10)!==date||date>kmaYesterday()||!/^\d{1,3}$/.test(station)||+station<1)throw Error('ASOS');
  const day=date.replace(/-/g,'');
  const params=new URLSearchParams({
    serviceKey:decodeURIComponent(key.trim()),pageNo:1,numOfRows:24,dataType:'JSON',
    dataCd:'ASOS',dateCd:'HR',startDt:day,startHh:'00',endDt:day,endHh:'23',stnIds:station
  });
  const timeout=new AbortController(),tick=setTimeout(()=>timeout.abort(),15000);
  try{
    const response=await fetch('https://apis.data.go.kr/1360000/AsosHourlyInfoService/getWthrDataList?'+params,{
      signal:timeout.signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',redirect:'error'
    });
    if(!response.ok)throw Error('ASOS');
    return kmaJSON(await response.json());
  }catch{
    // Never put the request URL or the provider's raw error into the UI or logs.
    throw Error('ASOS');
  }finally{clearTimeout(tick);}
}

function initWeather(apply){
  const item=id=>document.getElementById('kma'+id);
  const select=item('Select'),page=item('Page'),status=item('Status');
  const examples=kmaExamples(),pageSize=168;
  let loaded=[],current=[];
  const option=(label,index)=>{
    const opt=document.createElement('option');
    opt.value=String(index);opt.textContent=label;
    return opt;
  };
  function preview(){
    item('Preview').textContent=current[+select.value].preview;
  }
  function showPage(){
    const offset=(+page.value||0)*pageSize;
    current=examples.concat(loaded.slice(offset,offset+pageSize));
    select.replaceChildren(...current.map((row,i)=>option((i<examples.length?'예시 · ':'')+row.title,i)));
    select.value=String(loaded.length?examples.length:0);
    preview();
  }
  function replace(rows){
    if(!rows.length)throw Error('ASOS');
    loaded=rows;
    page.replaceChildren();
    for(let i=0;i<rows.length;i+=pageSize){
      const end=Math.min(i+pageSize,rows.length);
      page.appendChild(option((i+1)+'–'+end+' · '+rows[i].title,i/pageSize));
    }
    item('Pager').hidden=rows.length<=pageSize;
    showPage();
    status.textContent='관측값 '+rows.length+'개를 읽었습니다. 위 목록에서 시간을 고른 뒤 적용하세요.';
  }
  function busy(on){
    item('File').disabled=item('Fetch').disabled=item('Apply').disabled=on;
    if(on)status.textContent='관측값을 읽는 중입니다.';
  }
  select.onchange=preview;
  page.onchange=showPage;
  item('Apply').onclick=()=>{
    const {values}=current[+select.value];
    apply({...values});
    status.textContent=values.source+' 적용 완료';
  };
  item('File').onchange=async()=>{
    const file=item('File').files[0];
    if(!file)return;
    busy(true);
    try{
      if(file.size>20*1024*1024){
        status.textContent='파일이 20 MB를 넘습니다. 조회 기간을 짧게 나눠서 불러오세요.';
        return;
      }
      replace(kmaParse(await file.arrayBuffer()));
    }catch{
      status.textContent='읽을 수 있는 관측값이 없습니다. ASOS 시간자료의 일시와 열 이름, 파일 형식을 확인하세요.';
    }finally{item('File').value='';busy(false);}
  };
  item('Date').max=item('Date').value=kmaYesterday();
  const forgetKey=()=>{item('Key').value='';};
  item('Remote').ontoggle=()=>{if(!item('Remote').open)forgetKey();};
  document.getElementById('lab')?.addEventListener('close',forgetKey);
  document.defaultView?.addEventListener('pagehide',forgetKey);
  item('Fetch').onclick=async()=>{
    const key=item('Key').value,date=item('Date').value,station=item('Station').value;
    item('Key').value='';
    if(!key.trim()||!date||date>kmaYesterday()||!/^\d{1,3}$/.test(station)||+station<1){
      status.textContent='지점 번호와 어제까지의 날짜, 인증키를 입력하세요.';
      return;
    }
    busy(true);
    try{replace(await kmaRequest(key,date,station));}
    catch{
      status.textContent='조회에 실패했습니다. 인증키와 지점·날짜를 확인하세요. 브라우저에서 요청이 차단되면 CSV를 불러오세요.';
    }finally{busy(false);}
  };
  showPage();
}
