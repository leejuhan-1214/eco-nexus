'use strict';
// node Tests/check-weather.cjs (offline, includes simulated HTTP success and failure)
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=ext=>fs.readFileSync(path.join(__dirname,'../Tools/weather.'+ext),'utf8');
function element(){
  return {
    value:'',children:[],textContent:'',
    replaceChildren(...nodes){this.children=nodes;this.value=nodes[0]?.value??'';},
    appendChild(node){if(!this.children.length)this.value=node.value;this.children.push(node);}
  };
}
const elements=Object.fromEntries([...read('html').matchAll(/id="(\w+)"/g)].map(m=>[m[1],element()]));
const document={getElementById:id=>elements[id],createElement:element};
const calls=[];
const data={tm:'2025-07-26 14:00',stnNm:'서울',stnId:'108',ta:'35.5',rn:'0',ws:'2.2',wd:'45',dc10Tca:'3',icsr:'2.52'};
const response={response:{header:{resultCode:'00'},body:{items:{item:[data]}}}};
const fetch=async(url,options)=>{
  calls.push({url:new URL(url),options});
  if(calls.length>1)throw Error(url);
  return {ok:true,json:async()=>response};
};
const kma=Function('document','fetch',read('js')+'\nreturn {kmaRecord,kmaHour,kmaExamples,kmaParse,kmaYesterday,kmaRequest,initWeather};')(document,fetch);
const {kmaRecord,kmaHour,kmaExamples,kmaParse,kmaYesterday,kmaRequest,initWeather}=kma;
const bytes=s=>new TextEncoder().encode(s);
const [g,d,s]=kmaExamples();
assert.deepEqual([g.values.rate,d.values.rate,s.values.rate],[60,33.2,0]);
assert.deepEqual([g.values.bearing,d.values.bearing,s.values.bearing],[22.5,135,225]);
assert.deepEqual([g.values.day,g.values.hour,s.values.day,s.values.hour],[198,11,207,14]);
assert.deepEqual([g.values.cloud,d.values.cloud,s.values.cloud],[1,1,.3]);
assert.match(s.preview,/0 mm\/h로 가정/);
assert.equal(g.values.autoSun,true);
assert.equal(kmaHour('2024-12-31 23:00:00').day,366);
assert.equal(kmaHour('2024.02.29 3').day,60);
assert.equal(kmaHour('202507261400').hour,14);
for(const bad of ['2025-07-26','2025-07-26 14:30','2025-02-29 15:00','2024-01-01 24:00','2025.13.12 00','foo'])assert.equal(kmaHour(bad),undefined);
assert.equal(kmaYesterday(Date.parse('2025-07-23T14:59Z')),'2025-07-22');
assert.equal(kmaYesterday(Date.parse('2025-07-23T15:00Z')),'2025-07-23');
const e=kmaRecord(data).values;
assert.equal(e.solar,700);assert.equal(e.autoSun,false);
for(const [wd,to] of [[90,180],[180,90],[270,0],[360,270],['북',270],['SSW',67.5],['북북동',247.5],[0,undefined]]){
  assert.equal(kmaRecord({...data,wd}).values.bearing,to);
}
const missing=kmaRecord({tm:data.tm,ta:'-9',rn:'',icsr:'',dc10Tca:'-999',ws:'0',wd:'180'});
assert.deepEqual(Object.keys(missing.values).sort(),['air','autoSun','day','hour','source','speed']);
assert.match(missing.preview,/유지/);
assert.equal(kmaRecord({tm:data.tm,ta:'',rn:'-',ws:'-1'}),undefined);
assert.equal(kmaRecord({...data,rnQcflag:'1'}).values.rate,undefined);
assert.equal(kmaRecord({...data,taQcflg:'9'}).values.air,undefined);
assert.equal(kmaRecord({...data,taQcflag:'0'}).values.air,35.5);
assert.deepEqual(kmaParse(bytes(JSON.stringify(response)))[0].values,e);
assert.deepEqual(kmaParse(bytes(JSON.stringify([data])))[0].values,e);
assert.throws(()=>kmaParse(bytes('{"response":{"header":{"resultCode":"03"}}}')));
const csv='\ufeff지점,지점명,일시,기온(°C),강수량(mm),풍속(m/s),풍향(16방위),전운량(10분위),일사(MJ/m2),메모\r\n'+
  '108,"서울",2025-07-26 14:00,35.5,0,2.2,45,3,2.52,"a, b""\r\nz"\r\n'+
  '108,서울,2025-07-26 15:00,36,,2.2,북동,3,,\r\n';
const rows=kmaParse(bytes(csv));
assert.equal(rows.length,2);assert.deepEqual(rows[0].values,e);
assert.equal(rows[1].values.hour,15);assert.equal(rows[1].values.rate,undefined);
assert.equal(rows[1].values.bearing,225);
assert.equal(kmaParse(bytes('일시,기온(°C),기온 QC플래그,풍속(m/s)\n2025-07-26 14:00,12,1,2.1'))[0].values.air,undefined);
const legacy=Buffer.from('wfbBoSzB9sGhuO0swM+9wyyx4r/CKKHGQykssK289reuKG1tKSzHs7zTKG0vcyksx7PH4igxNrnmwKcpLMD8v+63rigxMLrQwKcpLMDPu+coTUovbTIpDQoxMDgsvK2/7ywyMDI1LTA3LTI2IDE0OjAwLDM1LjUsMCwyLjIsNDUsMywyLjUy','base64');
assert.deepEqual(kmaParse(legacy)[0].values,e);
async function ui(){
  const el=name=>elements['kma'+name],changes=[];
  initWeather(values=>changes.push(values));
  assert.equal(calls.length,0);
  assert.equal(el('Select').children.length,3);
  el('Apply').onclick();assert.deepEqual(changes[0],g.values);
  el('Select').value='2';el('Select').onchange();el('Apply').onclick();
  assert.deepEqual(changes[1],s.values);
  el('File').files=[{size:legacy.length,arrayBuffer:async()=>legacy}];
  await el('File').onchange();
  assert.equal(changes.length,2);
  el('Apply').onclick();assert.deepEqual(changes[2],e);
  const many=Array(168).fill(data).concat({...data,ta:25});
  el('File').files=[{size:50000,arrayBuffer:async()=>bytes(JSON.stringify(many))}];
  await el('File').onchange();
  assert.equal(el('Pager').hidden,false);assert.equal(el('Page').children.length,2);
  el('Page').value='1';el('Page').onchange();el('Apply').onclick();
  assert.equal(changes[3].air,25);
  el('File').files=[{size:4,arrayBuffer:async()=>bytes('[bad')}];
  await el('File').onchange();assert.match(el('Status').textContent,/읽을 수/);
  await assert.rejects(kmaRequest('no','2999-01-01','108'));
  await assert.rejects(kmaRequest('no','2025-02-30','108'));
  assert.equal(calls.length,0);
  el('Key').value='testing%2B%2F%3D';el('Date').value='2025-07-26';el('Station').value='108';
  await el('Fetch').onclick();
  assert.equal(el('Key').value,'');assert.equal(calls.length,1);
  const {url,options}=calls[0];
  assert.equal(url.origin+url.pathname,'https://apis.data.go.kr/1360000/AsosHourlyInfoService/getWthrDataList');
  assert.deepEqual(Object.fromEntries(url.searchParams),{serviceKey:'testing+/=',pageNo:'1',numOfRows:'24',dataType:'JSON',dataCd:'ASOS',dateCd:'HR',startDt:'20250726',startHh:'00',endDt:'20250726',endHh:'23',stnIds:'108'});
  assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');
  assert.equal(changes.length,4);el('Apply').onclick();assert.deepEqual(changes[4],e);
  el('Key').value='temporaryKey';await el('Fetch').onclick();
  assert.equal(el('Key').value,'');assert.equal(calls.length,2);
  assert.match(el('Status').textContent,/실패/);
  assert.doesNotMatch(JSON.stringify(elements),/temporaryKey|testing|apis\.data\.go\.kr/);
  console.log('Weather checks passed (offline samples, UTF-8 and EUC-KR CSV, JSON, KST, meteorology, paging, mock ASOS API).');
}
ui().catch(err=>{console.error(err);process.exitCode=1;});
