// Metres in local ENU coordinates. Height and land cover tags from the original
// 128 by 128 grid are kept independently from the generated satellite towns.
const regionData = /*REGION*/;
function sourceRegionalCells(){
  const [materials,tags,heights]=regionData;
  return heights.map((h,k)=>{
    const i=k%128,j=k>>7;
    if(i>=58&&i<90&&j>=42&&j<74)return {...cells[(j-42)*32+(i-58)]};
    const [land_type,ksat_mm_h,manning_n,impervious_fraction]=materials[tags.charCodeAt(k)-65];
    return {i,j,elevation_m:h*.0001,land_type,ksat_mm_h,manning_n,impervious_fraction,
      green_a:0,green_b:0,green_custom:0,residential:0};
  });
}
function regionalHeight(x,y){
  const a=Math.min(127,Math.max(0,(x+1150)/20)), b=Math.min(127,Math.max(0,(y+830)/20));
  const i=Math.min(126,a|0),j=Math.min(126,b|0),u=a-i,v=b-j,k=j*128+i,g=regionData[2];
  return ((1-v)*((1-u)*g[k]+u*g[k+1])+v*((1-u)*g[k+128]+u*g[k+129]))*.0001;
}
// Independent coastal shelves, rocky spurs and low passes in local metres.
// The first list traces the high-water line. The second gives the centre,
// two radii, bearing and rise of each local ridge. Neither uses street data.
const townSpecs=[
  ['west',-3000,500,64,28,50,108,-.41,1.25,-3720,
   [[-4460,1250],[-4210,920],[-4010,630],[-3900,460],[-4080,40],[-4250,-340],
    [-4100,-710],[-3710,-660],[-3490,-460],[-3300,-390],[-3140,19],[-2910,130],
    [-2790,-95],[-2920,-516],[-2800,-715],[-2460,-860],[-2080,-752],[-1990,-570],
    [-1600,-450],[-1640,100],[-1930,270],[-1810,600],[-1590,770],[-1670,1270],
    [-2120,1550],[-2450,1950],[-3150,2050],[-3480,1720],[-3990,1550],[-4320,1450]],
   [[-2720,1650,1100,660,.58,220],[-3080,1190,817,456,.97,177],
    [-2110,1260,420,270,-.44,92],[-3990,-270,272,520,-.59,81],
    [-2540,67,269,349,.8,54]]],
  ['east',2850,722,65,28,53,113,.32,4.6,3570,
   [[1640,-205],[2010,-360],[2170,-735],[2560,-875],[3040,-827],[3140,-558],
    [2990,-393],[2680,-390],[2460,-164],[2510,66],[2800,146],[3070,62],
    [3410,-55],[3500,-365],[3690,-596],[4090,-650],[4130,-362],[4010,32],
    [4280,490],[4060,760],[3900,888],[3940,1530],[3810,2180],[3410,2780],
    [2900,2800],[2580,2300],[2410,1590],[2040,1390],[1640,1010],[1760,520],[1880,279]],
   [[2660,1900,1250,522,-.62,226],[3980,2000,660,930,.29,223],
    [3310,702,210,444,-.27,73],[3830,-186,270,330,.52,34],[1940,770,180,347,.2,51]]],
  ['marina',-1410,-1820,51,18,52,106,.19,2.73,2240,
   [[-2740,-2080],[-2530,-1570],[-2350,-1170],[-2100,-995],[-1590,-1030],
    [-1260,-1250],[-875,-1045],[-511,-1020],[-303,-1140],[-170,-1570],
    [-650,-1640],[-860,-1900],[-1350,-1830],[-1600,-1930],[-1340,-2330],
    [-1680,-2780],[-2120,-2620],[-2350,-2180]],
   [[-1970,-2250,617,522,.45,182],[-2390,-1930,539,219,.57,94],
    [-1640,-1870,325,262,-.47,74],[-1870,-1240,204,198,.4,34]]],
  ['harbour',1350,-1820,52,20,50,109,.48,5.4,-2380,
   [[260,-1450],[570,-1190],[1140,-1030],[1470,-1160],[1880,-1009],[2340,-1160],
    [2360,-1560],[2120,-1820],[2030,-2200],[1750,-2390],[1430,-2550],
    [760,-2760],[560,-2360],[935,-2130],[1350,-2060],[1480,-1800],[1220,-1610],
    [995,-1720],[755,-1750],[571,-1990],[226,-1780]],
   [[2200,-2130,532,300,.73,120],[1830,-2250,340,237,.4,64],[910,-2630,274,324,-.83,45]]],
  ['cove',-3780,2330,39,16,53,119,1.16,.29,-2160,
   [[-4510,1540],[-4100,1580],[-3600,1670],[-3230,1920],[-3310,2280],
    [-3000,2620],[-3390,3090],[-3710,2970],[-3920,2420],[-4240,2340]],
   [[-3170,2390,788,278,1.03,224],[-3910,2800,556,313,1.4,173],
    [-4380,1860,537,202,-1.21,118]]],
  ['cliff',4820,-230,47,14,51,115,1.17,3.6,-2510,
   [[4220,-1260],[4520,-1070],[4300,-625],[4340,-310],[4370,190],
    [4660,421],[4730,902],[5040,1060],[5390,740],[5350,265],[5100,190],
    [5160,-464],[4960,-1030],[4480,-1440]],
   [[5230,568,782,318,1.27,183],[5100,-365,442,229,1.26,105],
    [4470,-1120,445,229,.54,97]]]
].map(([id,cx,cy,n,m,s,t,angle,phase,bend,outline,peaks])=>{
  const c=Math.cos(angle),d=Math.sin(angle);
  // Round cape tips with two steps of corner cutting. The signed-distance
  // field and height field are then sampled once, before parcel selection.
  let perimeter=outline;
  for(let p=0;p<2;p++)perimeter=perimeter.flatMap(([x,y],i)=>{
    const [a,b]=perimeter[(i+1)%perimeter.length];
    return [[.75*x+.25*a,.75*y+.25*b],[.25*x+.75*a,.25*y+.75*b]];
  });
  const stride=24,loX=Math.min(...perimeter.map(p=>p[0]))-380;
  const loY=Math.min(...perimeter.map(p=>p[1]))-380;
  const nx=2+Math.ceil((Math.max(...perimeter.map(p=>p[0]))+380-loX)/stride);
  const ny=2+Math.ceil((Math.max(...perimeter.map(p=>p[1]))+380-loY)/stride);
  const dist=new Float32Array(nx*ny),ridge=new Float32Array(nx*ny);
  const slopes=peaks.map(([x,y,a,b,phi,h])=>[x,y,a,b,Math.cos(phi),Math.sin(phi),h]);
  for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
    const x=loX+stride*i,y=loY+stride*j;
    let sq=Infinity,inside=false,h=0;
    for(let k=0;k<perimeter.length;k++){
      const a=perimeter[k],b=perimeter[(k+1)%perimeter.length];
      const vx=b[0]-a[0],vy=b[1]-a[1],dx=x-a[0],dy=y-a[1];
      if((a[1]>y)!==(b[1]>y)&&dx<vx*dy/vy)inside=!inside;
      const f=Math.max(0,Math.min(1,(dx*vx+dy*vy)/(vx*vx+vy*vy)));
      sq=Math.min(sq,(dx-f*vx)**2+(dy-f*vy)**2);
    }
    const xx=x+64*Math.sin(y*.0043+phase),yy=y+47*Math.cos(x*.006-phase);
    for(const [u,v,a,b,cos,sin,top] of slopes){
      const q=((xx-u)*cos+(yy-v)*sin)/a,r=((yy-v)*cos-(xx-u)*sin)/b;
      h+=top*Math.max(0,1-q*q-r*r)**2;
    }
    dist[i+j*nx]=(inside?1:-1)*Math.sqrt(sq)+
      27*Math.sin(x*.007+y*.004+phase)+24*Math.cos(y*.009-x*.003);
    ridge[i+j*nx]=h;
  }
  function lookup(x,y,a=dist){
    const u=(x-loX)/stride,v=(y-loY)/stride;
    if(u<0||u>=nx-1||v<0||v>=ny-1){
      if(a===ridge)return 0;
      const i=Math.min(nx-1,Math.max(0,Math.round(u)));
      const j=Math.min(ny-1,Math.max(0,Math.round(v)));
      return a[i+j*nx]-stride*Math.hypot(u-i,v-j);
    }
    const i=u|0,j=v|0,r=u-i,q=v-j,k=i+j*nx;
    return (a[k]*(1-r)+a[k+1]*r)*(1-q)+(a[k+nx]*(1-r)+a[k+nx+1]*r)*q;
  }
  function height(x,y){return lookup(x,y,ridge);}
  // A curved main avenue and its terraces. The shoreline and ridges
  // displace the closest lanes away from water and steep slopes.
  function at(i,j){
    const a=(i-n/2)*s,b=(j-m/2)*t;
    const u=(bend+b)*Math.sin(a/bend)+73*Math.sin(.0029*b+phase)+17*Math.sin(.0054*a+.004*b);
    const v=(bend+b)*Math.cos(a/bend)-bend+67*Math.sin(.0041*a+phase*2.2)+
      29*Math.sin(.004*b-.0044*a+phase)+13*Math.cos(.0081*a+phase);
    const x=cx+u*c-v*d,y=cy+u*d+v*c;
    const influence=(x,y)=>Math.min(0,lookup(x,y)-230)-Math.min(150,height(x,y)*1.6);
    return [x+.136*(influence(x+125,y)-influence(x-125,y)),
      y+.136*(influence(x,y+125)-influence(x,y-125))];
  }
  return {at,cx,cy,n,m,phase,id,distance:lookup,height};
});
function metroLand(x,y,warp=0,detail=0){
  let edge=-1e5;
  for(const spec of townSpecs){
    if(Math.abs(x-spec.cx)>2430||Math.abs(y-spec.cy)>2430)continue;
    edge=Math.max(edge,spec.distance(x,y));
  }
  return edge+40*warp+15*detail;
}
function metroRelief(x,y,z,r,detail,town,protect){
  // Sea channels continue beneath crossings. Preserve an uninterrupted
  // bay from the western inlet to the coastal plain and the eastern cape.
  if(town<32&&((x< -2580&&x> -4100&&y<290&&y> -950)||
               (x>3980&&x<4470&&y<540&&y> -800))){
    const gap=x<0?Math.abs(x+3160-.39*y+54*Math.sin(.005*y))-102:
      Math.abs(x-4214-54*Math.sin(.006*y))-83;
    const ch=x<0?Math.max(gap,y-8,-y-807):Math.max(gap,y-379,-y-692);
    const weight=Math.min(1,Math.max(0,(32-town)/67));
    if(ch<93)z+=Math.min(0,ch*.16-z)*weight*weight*(3-2*weight);
  }
  // A tidal inlet occupies the low ground behind the south headland.
  // Extend the two narrow bays to the sea through the littoral shelf.
  if(town<45&&y<90&&y> -2530){
    const w=1-Math.min(1,Math.max(0,(town+68)/113));
    const west=Math.max(Math.abs(x+3140-.41*y)-178,y-20,-y-890);
    const south=Math.max(Math.abs(y+1960-.24*(x-990))-158,x-1330,284-x);
    const inlet=Math.min(west,south)+42*r+17*detail;
    if(inlet<155)z+=Math.min(0,inlet*.105-z)*w*w*(3-2*w);
  }
  if(town < -220)return z;
  let relief=0;
  for(const spec of townSpecs){
    if(Math.abs(x-spec.cx)>1940||Math.abs(y-spec.cy)>1920)continue;
    relief=Math.max(relief,spec.height(x,y));
  }
  if(!relief)return z;
  const t=Math.min(1,Math.max(0,(town+220)/260));
  const q=Math.min(1,Math.max(0,(relief-8)/80));
  return z+t*t*(3-2*t)*(1-protect(x,y))*relief*(1+q*(.44*r+.24*detail));
}
function createStreetGrid(coast){
  const {ground}=coast;
  const nodes=[],edges=[],blocks=[],lookup=new Map(),links=new Set(),spans=[];
  let km=0;
  function junction(x,y) {
    const id=Math.round(x*1e3)+':'+Math.round(y*1e3);
    if(lookup.has(id))return lookup.get(id);
    const base=ground(x,y);
    const k=nodes.length;
    nodes.push({x,y,z:base+.26,base,arms:[],radius:0});
    lookup.set(id,k);
    return k;
  }
  function join(a,b,width,bridge=false,cable=false,curve=null){
    const A=nodes[a],B=nodes[b];
    if(a===b)return;
    const key=Math.min(a,b)+':'+Math.max(a,b);
    if(links.has(key))return;
    links.add(key);
    const length=Math.hypot(B.x-A.x,B.y-A.y);
    const angle=Math.atan2(B.y-A.y,B.x-A.x),sx=-Math.sin(angle),sy=Math.cos(angle);
    // Reserve an approach length for long vehicles between bent junctions.
    const n=Math.max(1,Math.min(Math.round(length/(bridge?26:23)),
      Math.floor(length/(curve?22.5:17))));
    const path=[a];
    let along=0;
    for(let k=0;k<=n;k++){
      const [x,y]=curve?curve(k/n):[A.x+(B.x-A.x)*k/n,A.y+(B.y-A.y)*k/n];
      const id=k===n?b:k===0?a:junction(x,y);
      const p=nodes[id];
      const r=.49*width;
      p.z=Math.max(p.z,ground(x+sx*r,y+sy*r)+.11,ground(x-sx*r,y-sy*r)+.11);
      p.radius=Math.max(p.radius,width*.5);
      if(bridge){
        const deck=(cable?24:11)*Math.sin(Math.PI*k/n);
        p.z=Math.max(p.z,Math.min(Math.min(k,n-k)*length/n*.063+Math.min(A.base,B.base)+.25,deck+Math.min(A.base,B.base)));
      }
      if(k){
        const prev=path[k-1],M=nodes[prev],mx=(x+M.x)/2,my=(y+M.y)/2;
        const floor=ground(mx,my)+.16;
        const extra=Math.max(0,floor-(p.z+M.z)*.5);
        p.z+=extra;M.z+=extra;
        const len=Math.hypot(p.x-M.x,p.y-M.y);
        const edge={a:prev,b:id,width,angle:Math.atan2(p.y-M.y,p.x-M.x),bridge,cable,along,len,total:length,start:a,end:b};
        along+=len;
        edges.push(edge);
        M.arms.push(id);p.arms.push(prev);path.push(id);
      }
    }
    for(let i=edges.length-n;i<edges.length;i++)edges[i].total=along;
    if(bridge)spans.push({path,width,cable,angle});
    km+=along/1000;
  }
  function district(xs,ys,project,name,sw,sh){
    const grid=ys.map((y,j)=>xs.map((x,i)=>junction(...project(x,y))));
    for(let j=0;j<ys.length;j++)for(let i=0;i<xs.length;i++){
      const k=grid[j][i],x=xs[i],y=ys[j];
      if(i)join(grid[j][i-1],k,sh(y,j));
      const side=i===0||i===xs.length-1;
      const skip=!side&&sw(x,i)<12&&((name==='central'&&x>670)||name==='old'||name==='ridge')&&
        (i*7+j*11+i*j)%7<2;
      if(j&&!skip)join(grid[j-1][i],k,sw(x,i));
      if(i&&j)blocks.push({corners:[grid[j-1][i-1],grid[j-1][i],k,grid[j][i-1]].map(i=>nodes[i]),name});
    }
    return grid;
  }
  // Keep the experimental road coordinates and the fixed port quays.
  function core(x,y){
    const a=Math.max(0,Math.min(1,(x-670)/330));
    const b=Math.max(0,Math.min(1,(y-710)/255));
    const f=Math.min(1,Math.max(a,b)*((y+160)/250));
    const shoulder=Math.min(1,Math.max(0,(x-1060)/280));
    return [x+f*(66*Math.sin(y*.005)+27*Math.cos(x*.009)-shoulder*67),
      y+f*(51*Math.sin(x*.0059+.9)+21*Math.cos(y*.008)+.056*(x-800))];
  }
  function bank(x,y){
    const f=Math.max(0,Math.min(1,(y+150)/340));
    const bank=Math.min(1,Math.max(0,(x+925)/512));
    const delta=117+153*Math.sin(.00405*y-.53);
    return [x+f*(32*Math.cos(.006*y)+17*Math.sin(.007*x)+delta*bank),
      y+f*(59*Math.sin(.007*x)+24*Math.cos(.009*y)+.072*(x+850))];
  }
  const east=district([200,280,410,540,670,800,930,1040,1160,1280,1360],
    [-160,-60,50,160,270,380,490,600,710,820,930,1040,1150],core,'central',
    x=>[410,670,930,1160].includes(x)?15:x<=540?6:8.5,
    y=>[50,270,490,710,930].includes(y)?15:(y>=0&&y<=640?6:8.5));
  const west=district([-1110,-998,-882,-770,-655,-535,-410],[-150,-50,50,160,270,380,490,600,710,820,930],
    bank,'old',x=>x===-770?15:8.5,y=>[50,270,490,710].includes(y)?15:8.5);
  for(const j of [2,4,6,8])join(west[j][6],east[j][0],15,true,j===4);
  // Stagger the cross streets on successive contours. Retain only
  // blocks on the contiguous, gently sloping coastal plain.
  function coastalTown(spec) {
    const {n,m,at,id,phase,distance,height}=spec;
    let seed=Math.floor(phase*73291);
    function rand(){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      return seed/4294967296;
    }
    const arteries=[Math.round(n*.26),Math.round(n*.54),Math.round(n*.74)];
    const strips=Array.from({length:m},()=>[]);
    const accepted=[];
    for(let j=0;j<m;j++){
      const cuts=[[0,0]];
      let last=0;
      for(const stop of [...arteries,n]) {
        while(stop-last>=4) {
          let step=rand()<.54?2:rand()<.79?3:4;
          step=Math.min(step,stop-last-2);
          const i=last+step;
          let delta=0;
          if(step>=3&&stop-i>=3&&rand()<.58)delta=rand()<.5 ? -1:1;
          cuts.push([i,i+delta]);
          last=i+Math.max(0,delta);
        }
        cuts.push([stop,stop]);
        last=stop;
      }
      for(let slot=1;slot<cuts.length;slot++){
        const [a,d]=cuts[slot-1],[b,c]=cuts[slot];
        const pts=[at(a,j),at(b,j),at(c,j+1),at(d,j+1),at((a+b+c+d)/4,j+.5)];
        const h=pts.map(([x,y])=>height(x,y));
        if(pts.some(([x,y])=>distance(x,y)<39||x< -4590||x>5540||
          x> -1270&&x<1525&&y> -945&&y<1590))continue;
        if(Math.max(...h)>30||Math.max(...h)-Math.min(...h)>17)continue;
        const block={a,b,c,d,j,slot,near:[]};
        const connectBlock=q=>{block.near.push(q);q.near.push(block);};
        const prior=strips[j].at(-1);
        if(prior&&prior.b===a)connectBlock(prior);
        if(j)for(const q of strips[j-1])if(q.c>a&&q.d<b)connectBlock(q);
        strips[j].push(block);accepted.push(block);
      }
    }
    let main=[];
    for(const b of accepted){
      if(b.marked)continue;
      const island=[b];b.marked=true;
      for(const q of island)for(const next of q.near)if(!next.marked){
        next.marked=true;island.push(next);
      }
      if(island.length>main.length)main=island;
    }
    const rows=Array.from({length:m+1},()=>new Map());
    const runs=Array.from({length:m+1},()=>[]);
    function get(i,j){
      if(!rows[j].has(i))rows[j].set(i,junction(...at(i,j)));
      return rows[j].get(i);
    }
    for(const {a,b,c,d,j} of main) {
      const corners=[get(a,j),get(b,j),get(c,j+1),get(d,j+1)];
      blocks.push({corners:corners.map(i=>nodes[i]),name:id});
      runs[j].push([a,b]);runs[j+1].push([d,c]);
      for(const [i,k] of [[a,d],[b,c]]){
        join(get(i,j),get(k,j+1),arteries.includes(i)?15:8.4,false,false,
          t=>at(i+(k-i)*t,j+t));
      }
    }
    const border=[];
    for(let j=0;j<=m;j++) {
      const line=[...rows[j].entries()].sort((a,b)=>a[0]-b[0]);
      for(let p=1;p<line.length;p++){
        const [a,i]=line[p-1],[b,k]=line[p];
        const cover=runs[j].filter(([l,r])=>l<=a&&r>=b).length;
        if(!cover)continue;
        join(i,k,j%4===2?15:cover<2?10:8.5,false,false,t=>at(a+(b-a)*t,j));
        if(cover===1)border.push(i,k);
      }
      for(const [,i] of line)if(nodes[i].arms.length===2)border.push(i);
    }
    const rim=[...new Set(border)];
    return {south:rim,north:rim,west:rim,east:rim};
  }
  const towns=townSpecs.map(coastalTown);
  const [w,e,m,h,k,l]=towns;
  // Port access loops join existing waterfront junctions. Reuse each node
  // and each east-west link on the shared side of two blocks.
  district([-1110,-998,-882],[-324,-239,-150],(x,y)=>[x,y],'dock',()=>8.5,()=>8.5);
  district([540,670,800,930,1040],[-324,-244,-160],(x,y)=>[x,y],'dock',()=>8.5,()=>8.5);
  district([-655,-535,-410],[-290,-150],(x,y)=>[x,y],'dock',()=>8.5,()=>8.5);
  district([1280,1360],[-280,-160],(x,y)=>[x,y],'dock',()=>8.5,()=>8.5);
  // Streets follow the foot of the northern hills in short terraced loops.
  district([410,540,670,800,930,1040,1160,1280,1360],[0,1,2,3],
    (x,y)=>{const [a,b]=core(x,1150);return [a-10*y*y,b+y*(89+28*Math.sin(x*.0052))];},
    'ridge',()=>7,()=>8);
  district([-1110,-998,-882,-770,-655,-535,-410],[0,1,2],
    (x,y)=>{const [a,b]=bank(x,930);return [a+y*16,b+y*(108+35*Math.cos(x*.009))];},
    'ridge',()=>7,()=>8);
  // Coastline junction pairs are selected from the exposed perimeter.
  // Avoid both nearly tangential entries and crossings of existing streets.
  const used=new Set();
  function connect(from,to,tx,ty,cable=false) {
    let best=Infinity,pair;
    function clearance(a,b,len){
      let cosine=-1;
      for(const i of a.arms) {
        const c=nodes[i],x=c.x-a.x,y=c.y-a.y;
        cosine=Math.max(cosine,((b.x-a.x)*x+(b.y-a.y)*y)/(len*Math.hypot(x,y)));
      }
      return cosine;
    }
    for(const u of from)for(const v of to) {
      if(used.has(u)||used.has(v))continue;
      const a=nodes[u],b=nodes[v],dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
      const angle=Math.max(clearance(a,b,len),clearance(b,a,len));
      if(angle>.68)continue;
      const score=len*.3+Math.hypot((a.x+b.x)/2-tx,(a.y+b.y)/2-ty)+1200*Math.max(0,angle-.12);
      if(score>=best)continue;
      const risk=edges.some(edge=>{
        if(edge.a===u||edge.b===u||edge.a===v||edge.b===v)return false;
        const c=nodes[edge.a],d=nodes[edge.b];
        const x=c.x-a.x,y=c.y-a.y;
        if(Math.abs(dx*y-dy*x)>len*46)return false;
        const t=(x*dx+y*dy)/(len*len);
        if(t<0||t>1)return false;
        return Math.abs(dx*y-dy*x)<len*(10+edge.width*.5) ||
          (dx*y-dy*x)*(dx*(d.y-a.y)-dy*(d.x-a.x))<0;
      });
      if(!risk){best=score;pair=[u,v];}
    }
    if(!pair)throw new Error('교량 접속 지점을 찾지 못했습니다. '+tx+', '+ty);
    for(const u of pair)used.add(u);
    join(...pair,16,true,cable);
  }
  const westRim=west.map(row=>row[0]),eastRim=east.map(row=>row[10]);
  connect(w.east,westRim,-1470,15,true);
  connect(w.east,westRim,-1440,565);
  connect(eastRim,e.west,1720,87,true);
  connect(eastRim,e.west,1590,790);
  connect(w.south,m.north,-2160,-980);
  connect([west[0][3]],m.north,-785,-800,true);
  connect([east[0][2]],h.north,450,-800,true);
  connect([east[0][8]],h.north,1180,-710);
  connect(h.west,m.east,0,-1740,true);
  connect(h.east,e.south,2220,-930);
  connect(w.north,k.south,-3470,1500);
  connect(e.east,l.west,4220,-450);
  connect(e.east,l.west,4200,92);
  // Ease skewed side streets into the intersection. Only the approach
  // samples move, preserving the lot corners, bridge axes and study area.
  const locked=new Set(spans.flatMap(s=>s.path));
  function free(i) {
    const p=nodes[i];
    return !locked.has(i)&&p.arms.length===2&&
      (p.x<0||p.x>680||p.y<0||p.y>700);
  }
  function swing(n,p,t) {
    const x=p.x-n.x,y=p.y-n.y;
    p.x=n.x+x*Math.cos(t)-y*Math.sin(t);
    p.y=n.y+x*Math.sin(t)+y*Math.cos(t);
    p.base=ground(p.x,p.y);
    p.z=p.base+.26;
    p.realigned=true;
  }
  for(let pass=0;pass<5;pass++)for(const n of nodes){
    for(let i=1;i<n.arms.length;i++)for(let j=0;j<i;j++){
      const a=nodes[n.arms[i]],b=nodes[n.arms[j]];
      const u=a.x-n.x,v=a.y-n.y,x=b.x-n.x,y=b.y-n.y;
      if(u*x+v*y<=0)continue;
      const angle=Math.atan2(u*y-v*x,u*x+v*y);
      const delta=1.15-Math.abs(angle);
      if(delta<=0)continue;
      const left=free(n.arms[i]),right=free(n.arms[j]);
      const correction=Math.sign(angle)*Math.min(.26,delta/(left&&right?2:1));
      if(left)swing(n,a,-correction);
      if(right)swing(n,b,correction);
    }
  }
  km=0;
  let run=0;
  for(let i=0;i<edges.length;i++){
    const edge=edges[i],a=nodes[edge.a],b=nodes[edge.b];
    edge.angle=Math.atan2(b.y-a.y,b.x-a.x);
    edge.len=Math.hypot(b.y-a.y,b.x-a.x);
    edge.along=run;
    run+=edge.len;
    if(edge.b===edge.end){
      for(let k=i;k>=0&&edges[k].start===edge.start&&edges[k].end===edge.end;k--)edges[k].total=run;
      km+=run/1000;
      run=0;
    }
  }
  // Match the rendered 59 m half-width channel. The eastern bank curves
  // underneath the north-south street at x=200 near the residential district.
  // Include half a road segment in the search radius to cover interpolated decks.
  if (coast.riverAxis) {
    const bank=nodes.filter(p=>p.x>=-295&&p.x<=280&&p.y>=-490&&p.y<=1720);
    for(let i=0;i<=210;i++){
      const y=-490+i*10.5,x=coast.riverAxis(y+10);
      const level=Math.max(2.1,ground(x,y)+1.47)+.02;
      for (const p of bank) {
        if((p.x-x)**2+(p.y-y)**2>(59+p.radius+16)**2)continue;
        p.z=Math.max(p.z,level+3.4);
        p.overChannel=true;
      }
    }
  }
  // Check both shoulders between height samples, including the transition
  // from an elevated deck to a road following the terrain.
  for (const {a,b,width,angle} of edges) {
    const A=nodes[a],B=nodes[b];
    const x=Math.sin(angle)*width/2,y=Math.cos(angle)*width/2;
    for (const p of [A,B]) if (p.realigned) {
      p.z=Math.max(p.z,ground(p.x-x,p.y+y)+.13,ground(p.x+x,p.y-y)+.13);
    }
    let lift=0;
    for (const t of [.25,.5,.75]) {
      const u=A.x+(B.x-A.x)*t,v=A.y+(B.y-A.y)*t;
      const deck=A.z+(B.z-A.z)*t;
      lift=Math.max(lift,Math.max(ground(u-x,v+y),ground(u+x,v-y))+.095-deck);
    }
    if (lift>0) { A.z+=lift; B.z+=lift; }
  }
  // Limit slopes in both directions at bridge approaches, including corners.
  for(let pass=0;pass<64;pass++){
    let changed=false;
    for(const edge of edges){
      const A=nodes[edge.a],B=nodes[edge.b],diff=A.z-B.z;
      const excess=Math.abs(diff)-edge.len*.076;
      if(excess>1e-8){(diff>0?B:A).z+=excess;changed=true;}
    }
    if(!changed)break;
  }
  // A compact spatial index keeps building placement independent of the
  // number of streets. Test the complete rotated footprint and sidewalks.
  const bins=new Map();
  for(const edge of edges) {
    const a=nodes[edge.a],b=nodes[edge.b];
    const x=(a.x+b.x)*.5,y=(a.y+b.y)*.5;
    const key=Math.floor(x/64)*1000+Math.floor(y/64);
    if(!bins.has(key))bins.set(key,[]);
    const side=edge.width*.5+(edge.width<7?.4:edge.width<12?1.55:2.15);
    bins.get(key).push({x,y,c:(b.x-a.x)/edge.len,s:(b.y-a.y)/edge.len,
      side,half:edge.len*.5+1});
  }
  function clearLot(x,y,w,d,angle=0) {
    const c=Math.cos(angle),s=Math.sin(angle),h=w*.5,r=d*.5;
    const reach=Math.hypot(h,r)+26;
    for(let i=Math.floor((x-reach)/64);i<=Math.floor((x+reach)/64);i++)
    for(let j=Math.floor((y-reach)/64);j<=Math.floor((y+reach)/64);j++){
      const local=bins.get(i*1000+j);
      if(!local)continue;
      for(const q of local) {
        const dx=x-q.x,dy=y-q.y;
        const co=Math.abs(c*q.c+s*q.s),si=Math.abs(c*q.s-s*q.c);
        if(Math.abs(dx*q.s-dy*q.c)>q.side+h*si+r*co)continue;
        if(Math.abs(dx*q.c+dy*q.s)>q.half+h*co+r*si)continue;
        if(Math.abs(dx*c+dy*s)>h+q.half*co+q.side*si)continue;
        if(Math.abs(dx*s-dy*c)>r+q.half*si+q.side*co)continue;
        return false;
      }
    }
    return true;
  }
  return {nodes,edges,blocks,spans,km,clearLot};
}
