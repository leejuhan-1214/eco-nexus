'use strict';
// node Tests/check-planner.cjs
// Run the same two functions as the worker in isolation. Costs are won,
// input rates are ten thousand won per m² (or per demolished building).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../Tools/planner.js'),'utf8');
const worker=Function(src+'\nreturn [ledger,searchGreen]')().map(String).join('\n');
const {ledger,searchGreen}=Function(worker+'\nreturn {ledger,searchGreen}')();
const env={air:28,species:'broadleaf',density:1,height:10,roof:0,wall:0};
const limits={goal:'balanced',area:200000,max:50,budget:8e9,ground:5,demolition:5000,top:12,face:15};
const goals=['balanced','water','heat','wind','air'];
const close=(a,b)=>assert(Math.abs(a-b)<1e-6,a+' vs '+b);
let searches=0,manualChecks=0;

// Small plots share a climate cell. Some plots cannot be converted, but
// their buildings still count towards the cost of rooftop and facade work.
function district(side){
  const cells=[],plots=[],buildings=[],n=side*side;
  const base={peak:35};
  for(const field of ['depth','heat','wind','field'])base[field]=new Float32Array(n);
  for(let i=0;i<n;i++){
    cells.push({land_type:i%5?'urban':'crop'});
    base.depth[i]=.15*((17*i)%71)/70;
    base.heat[i]=27+((11*i)%41)/3;
    base.wind[i]=((7*i)%59)/50;
    base.field[i]=((13*i)%36);
    const parts=i%7===0?16:1;
    for(let part=0;part<parts;part++){
      const k=plots.length;
      plots.push(k%11===5?null:{i,z:(19*i+part)%44,area:6400/parts});
      for(let j=0;j<(k*13)%4;j++)buildings.push({lot:k,i,w:5+j,d:6+(i%4),h:8+4*j});
    }
  }
  return {grid:{side,cells},plots,buildings,base};
}
const sample=district(12);
const input=(caps={},plant={},city=sample)=>({...city,limits:{...limits,...caps},env:{...env,...plant}});

// Compute expected charges independently by filtering buildings by lot.
// Repeated cell numbers are valid, repeated plot IDs are not.
function checkQuote(data,ids,plan,scale){
  const {plots,buildings,limits:l,env:e}=data;
  assert(Number.isSafeInteger(plan.cost)&&plan.cost>=0);
  const mask=new Set(ids);
  assert.equal(mask.size,ids.length);
  let area=0,ground=0,count=0,roof=0,wall=0;
  const rate={broadleaf:1,pine:1.2,shrub:.75}[e.species];
  const factor=.55+.45*e.density*Math.sqrt(e.height/10)*rate;
  for(const k of ids){
    assert(Number.isInteger(k)&&plots[k],'invalid plot '+k);
    area+=plots[k].area;
    ground+=Math.round(l.ground*10000*factor*plots[k].area);
  }
  for(const b of buildings){
    if(mask.has(b.lot))count++;
    else {roof+=b.w*b.d;wall+=2*b.h*(b.w+b.d);}
  }
  roof*=e.roof*scale;wall*=e.wall*scale;
  const demo=Math.round(count*l.demolition*10000);
  const retrofitCost=Math.round((roof*l.top+wall*l.face)*10000);
  for(const [key,value] of Object.entries({area,count,ground,demo,retrofitCost,cost:ground+demo+retrofitCost}))
    assert.equal(plan[key],value,key+' for '+JSON.stringify(l));
  close(plan.scale,scale);close(plan.roof,roof);close(plan.wall,wall);
}
function search(data,open=false){
  const l=data.limits,e=data.env;
  const full=data.buildings.reduce((v,b)=>v+(b.w*b.d*e.roof*l.top+2*(b.w+b.d)*b.h*e.wall*l.face)*10000,0);
  const scale=open||!full?1:Math.min(1,l.budget*(l.area>0?.5:1)/full);
  const result=searchGreen(data,data.base,open);
  searches++;
  checkQuote(data,result.ids,result,scale);
  assert(result.area<=l.area&&result.count<=l.max);
  assert(open||result.cost<=l.budget);
  return result;
}
function manual(data,mask){
  const ids=Array.from(mask.keys()).filter(k=>mask[k]);
  const result=ledger(data).quote(ids);
  checkQuote(data,ids,result,1);
  manualChecks++;
  return result;
}

// Exact won and m² boundaries. First of the small plots is vacant.
const vacant=input({area:400,max:0,budget:2e7});
assert.equal(search(vacant).cost,2e7);
assert.equal(search(input({budget:2e7-1})).ids.length,0);
assert.equal(search(input({area:399}),true).ids.length,0);
assert.equal(search(input({budget:0})).cost,0);
assert(search(input({budget:0,max:0}),true).cost>0);
assert.equal(search(input({budget:0,ground:0,demolition:0})).area,200000);
const built={...sample,plots:sample.plots.map((p,k)=>k===2?p:null)};
assert.equal(search(input({max:1},{},built),true).area,0);
assert.equal(search(input({max:2,budget:12e7},{},built)).count,2);
assert.equal(search(input({max:2,budget:12e7-1},{},built)).count,0);
const green={roof:.5,wall:.25};
const roofOnly=input({area:0,budget:1e8},green);
assert.equal(search(roofOnly).retrofitCost,1e8);
assert.equal(search(input({area:400,budget:1e8},green)).retrofitCost,5e7);
assert(search(roofOnly,true).retrofitCost>1e8);
assert.equal(search(input({budget:0},green)).cost,0);
assert.equal(search(input({budget:0,face:0,top:0},green)).scale,1);
assert.equal(search(input({},green,{...sample,plots:sample.plots.map(()=>null)})).area,0);
assert.throws(()=>ledger(vacant).quote([5]));
assert.throws(()=>ledger(vacant).quote([sample.plots.length]));
const fullMask=Uint8Array.from(sample.plots,Boolean);
const all=manual(input({budget:0,max:0,area:0},green),fullMask);
assert(all.count>0&&all.cost>0&&all.area>0&&all.roof>0&&all.wall>0);
const free=input({budget:1e14,max:100000,area:2e7},green);
assert.equal(search(free).cost,all.cost);
assert.equal(search(free,true).area,all.area);

// Four otherwise equivalent central sites with distinct hazards. The
// requested priority should identify its own hotspot in both budget modes.
const focus=district(9);
focus.grid.cells.forEach(c=>c.land_type='urban');
focus.buildings=[];
focus.plots=[20,24,56,60].map(i=>({i,z:30,area:400}));
focus.base.depth.fill(0);focus.base.depth[20]=.15;
focus.base.heat.fill(26);focus.base.heat[24]=41;
focus.base.wind.fill(1);focus.base.wind[56]=0;
focus.base.field.fill(0);focus.base.field[60]=focus.base.peak;
for(const [index,goal] of goals.slice(1).entries()){
  const data=input({goal,area:400,budget:2e7},{},focus);
  assert.deepEqual(search(data).ids,[index]);
  assert.deepEqual(search(data,true).ids,[index]);
}

const plants=[{},green,{species:'pine',height:35,density:2,roof:1,wall:1},
  {species:'shrub',height:3.5,density:.25,roof:0,wall:.75},
  {height:17.5,density:.85,roof:.63,wall:0}];
const prices=[{}, {ground:0,demolition:0,top:0,face:0},
  {ground:7.13,demolition:175,top:2.61,face:17.55},
  {ground:1000,demolition:1000000,top:1000,face:1000}];
const snapshot=structuredClone(sample);
for(let i=0;i<120;i++){
  const caps={...prices[i%prices.length],goal:goals[i%goals.length],
    max:[0,1,3,27,100000][(i*3+Math.floor(i/5))%5],
    budget:[0,1e6,2e7,5e8,8e9,1e14][Math.floor(i/4)%6],
    area:[0,100,400,6400,6800,200000,2e7][(i*3)%7]};
  const data=input(caps,plants[Math.floor(i/3)%plants.length]);
  const mask=Uint8Array.from(data.plots,(p,k)=>+(p&&(k+i)%13===0));
  const drawn=manual(data,mask);
  const normal=search(data),open=search(data,true);
  // Removing only the money constraint must have no effect in open mode.
  if(i%11===0){
    assert.deepEqual(open,search({...data,limits:{...data.limits,budget:1e14}},true));
    assert.deepEqual(normal,search(data));
  }
  assert.deepEqual(manual(data,mask),drawn);
}
assert.deepEqual(sample,snapshot);
// Also run at island grid size. A completely clean baseline has peak=0.
const city=district(128);
city.base.field.fill(0);city.base.peak=0;
const wide=input({max:12,area:100000,budget:1e9,goal:'air'},green,city);
assert(search(wide).area>0);
assert(search(wide,true).area>0);
console.log({searches,manualChecks,widePlots:city.plots.length,wideBuildings:city.buildings.length});
