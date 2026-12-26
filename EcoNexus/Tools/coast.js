// All terrain and street coordinates are in metres, X east and Y north.
function createCoast(scene) {
  const {clamp, smoothstep, lerp} = THREE.MathUtils;
  const noiseSize = 256;
  const raw = new Uint8Array(noiseSize * noiseSize * 4);
  let state = 345176;
  for (let i=0; i<raw.length; ++i) {
    state = (Math.imul(1664525,state)+1013904223) >>> 0;
    raw[i] = state >>> 24;
  }
  const tex = new THREE.DataTexture(raw,noiseSize,noiseSize,THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter=THREE.LinearFilter;
  tex.minFilter=THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps=true;
  tex.needsUpdate = true;

  function noise(x,y) {
    const i=Math.floor(x), j=Math.floor(y);
    const x0=(i&255)*4, x1=((i+1)&255)*4;
    const y0=(j&255)*1024, y1=((j+1)&255)*1024;
    let a=x-i,b=y-j;
    a=a*a*(3-2*a);
    b=b*b*(3-2*b);
    const bot=lerp(raw[x0+y0],raw[x1+y0],a);
    const top=lerp(raw[x0+y1],raw[x1+y1],a);
    return lerp(bot,top,b)/127.5-1;
  }
  function rough(x,y) {
    return .54*noise(x,y)+.27*noise(-2.1*y,2.1*x)+
      .13*noise(4.13*x,4.13*y)+.06*noise(8.31*x,8.31*y);
  }
  function cellIndex(x,y) {
    if (x<0 || y<0 || x>=640 || y>=640) return -1;
    return Math.floor(y/20)*32+Math.floor(x/20);
  }
  // Barycentric interpolation on the original four triangles per grid cell.
  function sampleCore(x,y) {
    const i=clamp(Math.floor(x/20),0,31), j=clamp(Math.floor(y/20),0,31);
    const p=surface[j*32+i];
    const dx=x-p[0], dy=y-p[1];
    const ax=Math.abs(dx),ay=Math.abs(dy);
    const corner=dx>=0 ? (dy>=0?11:8) : (dy>=0?14:5);
    const across=ax>ay ? (dx>=0 ? (dy>=0?8:11) : (dy>=0?5:14))
                       : (dy>=0 ? (dx>=0?14:11) : (dx>=0?5:8));
    return p[2]*(1-Math.max(ax,ay)/10)+p[corner]*(ax+ay)/20+p[across]*Math.abs(ax-ay)/20;
  }
  function ellipse(x,y,cx,cy,rx,ry) {
    const u=(x-cx)/rx,v=(y-cy)/ry;
    return (1-Math.sqrt(u*u+v*v))*Math.min(rx,ry);
  }
  function riverAxis(y) {
    return 20*(128*(.45+.075*Math.sin(14*(42+y/20)/128))-58);
  }
  // Protect the original bridge profiles. Build a small distance mask from
  // the same road centre lines, independently of the sampled bed elevations.
  const bridgeMask=new Uint8Array(400*400);
  {
    const graph=createStreetGrid({ground:()=>0});
    for(const span of graph.spans)for(const i of span.path){
      const p=graph.nodes[i],u=p.x/32+200,v=p.y/32+200;
      for(let y=Math.floor(v)-5;y<=v+5;y++)for(let x=Math.floor(u)-5;x<=u+5;x++){
        const d=Math.sqrt((x-u)**2+(y-v)**2);
        const k=x+y*400;
        bridgeMask[k]=Math.max(bridgeMask[k],255*(1-smoothstep(d,1.7,5)));
      }
    }
  }
  function bridgeProtection(x,y) {
    const u=x/32+200,v=y/32+200,i=Math.floor(u),j=Math.floor(v);
    if(i<0||i>=399||j<0||j>=399)return 0;
    const k=i+j*400;
    return lerp(lerp(bridgeMask[k],bridgeMask[k+1],u-i),
      lerp(bridgeMask[k+400],bridgeMask[k+401],u-i),v-j)/255;
  }
  function ground(x,y) {
    const sx=clamp(x,0,640),sy=clamp(y,0,640);
    const distance=Math.max(Math.abs(x-sx),Math.abs(y-sy));
    if (distance===0) return sampleCore(x,y);
    if(x>=-1160&&x<=1400&&y>=-840&&y<=1720){
      let base=regionalHeight(x,y);
      // Shape the intertidal strip only. Survey heights in the analytical
      // 20 m table remain intact. Preserve quays and bridge approaches.
      if(y<-252&&y>-625){
        const width=Math.min(Math.abs(x+952)-136,Math.abs(x-817)-135,Math.abs(x-265)-95);
        const amount=smoothstep(width,-8,60)*(1-bridgeProtection(x,y))*
          smoothstep(y,-625,-535)*(1-smoothstep(y,-322,-252));
        const tide=rough(x*.005+4.2,y*.0013)*121+noise(x*.026,2.51)*10+
           104*Math.exp(-(((x+517)/152)**2))-72*Math.exp(-(((x+246)/94)**2));
        base=lerp(base,regionalHeight(x,y+tide),amount);
      }
      return distance<42?lerp(sampleCore(sx,sy),base,smoothstep(distance,0,42)):base;
    }
    const r=rough(.0037*x,.0037*y);
    const detail=rough(x*.017,y*.017);
    const xx=x+135*r+18*detail;
    const yy=y+116*rough(y*.003,x*.003)+20*detail;
    const outside=Math.max(-1160-x,x-1400,-840-y,y-1720,0);

    const town=metroLand(x,y,r,detail);
    // Pinched passes between asymmetric headlands. Break the outer mountain
    // wall with multiple basins sloping north rather than one level shelf.
    const band=rough(.001*xx-1.94,.00081*yy+3);
    const headlands=Math.max(ellipse(xx,yy,380,3000,4050,1470),
      ellipse(xx,yy,-1850,3600,1550,1540),ellipse(xx,yy,-3290,3090,1160,1030),
      ellipse(xx,yy,-4050,3570,590,882),ellipse(xx,yy,1390,4310,1160,754),
      ellipse(xx,yy,2540,3440,1045,845),ellipse(xx,yy,3530,2810,1080,751),
      ellipse(xx,yy,4390,1580,723,1290));
    const inlets=Math.max(ellipse(xx,yy,-280,5050,485,1500),
      ellipse(xx,yy,-3320,4530,250,975),ellipse(xx,yy,2430,4620,435,942),
      ellipse(xx,yy,4370,2470,925,174));
    const skerries=Math.max(
      ellipse(xx,yy,-4270,-109,339,704),ellipse(xx,yy,-4325,-1120,182,317),
      ellipse(xx,yy,-3710,-2420,530,341),ellipse(xx,yy,-3290,-2730,512,215),
      ellipse(xx,yy,-2790,-2950,143,122),ellipse(xx,yy,170,-3230,457,275),
      ellipse(xx,yy,429,-3410,339,368),ellipse(xx,yy,128,-2875,145,167),
      ellipse(xx,yy,3220,-2860,895,305),ellipse(xx,yy,3710,-2510,475,215),
      ellipse(xx,yy,4380,-2200,126,173),ellipse(xx,yy,3700,-3110,131,86));
    const mountain=Math.max(Math.min(headlands+311*band,-inlets*2.9),skerries+158*band)+105*r+29*detail;
    const ridge=1-Math.abs(rough(.0018*xx+.00052*yy,.002*yy));
    const height=6+2.2*r+.35*detail+5*smoothstep(town,40,320);
    const cliff=6+smoothstep(mountain,5,830)*(54+425*ridge*ridge+136*r+43*detail);
    const uplands=Math.max(.4,cliff);
    let z=town>0?Math.min(height,town*.18):Math.min(-.03,Math.max(town,mountain)*.22);
    if(mountain>0)z=lerp(Math.min(uplands,mountain*.37),z,smoothstep(town,-160,25));
    // Vary the depth of undeveloped coastline independently of the boundary
    // of each urban block. Broad spurs, small coves and uneven tidal shelves
    // break up the straight lines without moving a road or building.
    let extent=195;
    if(town<32){
      const adjustment=(1-smoothstep(town,-8,32))*(1-bridgeProtection(x,y));
      const sweep=rough(xx*.00155+4.9,yy*.00165-2.6);
      const fringe=86+284*sweep+73*r+24*detail;
      const spit=Math.max(town+fringe,
        ellipse(xx,yy,-1650,1100,340,700)+60*r,
        ellipse(xx,yy,1510,1040,289,525)+75*r,
        ellipse(xx,yy,-520,1790,629,352)+75*r,
        ellipse(xx,yy,260,-1910,390,219)+52*r);
      // A lower frequency ridgeline and subordinated rock outcrops avoid
      // a sawtooth silhouette. Small-scale breakup comes from the material.
      const spine=1-Math.abs(noise(xx*.00131+yy*.00037+7,yy*.00153+band*.4-5));
      const drainage=noise(xx*.00085+band*.2+3.1,yy*.001+spine*.14);
      const valley=smoothstep(Math.abs(drainage),0,.52);
      const peak=(.6+.53*valley)*(.98+.29*band);
      const massif=(60+215*spine*spine+131*ridge*ridge+83*r+16*detail)*peak;
      const slope=smoothstep(mountain,0,760);
      const relief=Math.max(3,7+massif*slope+Math.max(0,16+22*r)*smoothstep(mountain,0,110));
      const barrier=Math.max(spit,mountain);
      const shelf=4.6+3.3*r+1.2*detail+Math.max(0,spit)*.072;
      const coastZ=Math.min(barrier*.127+Math.max(0,mountain)*.51,Math.max(shelf,relief));
      const rise=lerp(coastZ,height,smoothstep(town,-116,32));
      z=lerp(z,rise,adjustment);
      extent=Math.max(115,extent+adjustment*(112+275*sweep+88*r));
    }
    // Cut tidal passes through the low saddles between settlements.
    // These channels follow the existing bridge landings.
    if(town<25&&y<1600&&y>-1450){
      const east=1570+69*Math.sin(.005*y+.1);
      const west=-1440+86*Math.sin(.0045*y);
      const width=148+40*noise(.007*y,11)+16*detail;
      const cut=Math.max(width-Math.abs(x-east),width-Math.abs(x-west),
        103+32*r-Math.abs(y+952+38*Math.sin(.007*x)));
      z=lerp(z,Math.min(z,-.106*cut),(1-smoothstep(town,-66,25))*smoothstep(cut,-72,12)*(1-smoothstep(y,1020,1550)));
    }
    z=metroRelief(x,y,z,r,detail,town,bridgeProtection);
    if(outside<extent)z=lerp(regionalHeight(x,y),z,smoothstep(outside,0,extent));
    return Math.max(-90,z);
  }
  if(!scene)return {ground,riverAxis,noise,cellIndex};
  const streets=new Uint8Array(32*32*4);
  const landMap=new THREE.DataTexture(streets,32,32,THREE.RGBAFormat);
  landMap.magFilter=landMap.minFilter=THREE.NearestFilter;
  const planting=new Uint8Array(128*128*4);
  const treeMap=new THREE.DataTexture(planting,128,128,THREE.RGBAFormat);
  treeMap.magFilter=treeMap.minFilter=THREE.NearestFilter;
  // Cast low-resolution building silhouettes over the districts outside
  // the centre shadow map. Update after sun motion or changes to a lot.
  let districtBuildings,bridgeNetwork,prevRemoved,shadowX=1.24,shadowY=.55;
  function shadowDirection(dir){
    const last=prevRemoved;
    prevRemoved=undefined;
    shadowX=-dir.x/Math.max(.19,dir.y);
    shadowY=dir.z/Math.max(.19,dir.y);
    castDistricts(last);
  }
  const shade=document.createElement('canvas');
  shade.width=shade.height=2048;
  const shadeMap=new THREE.CanvasTexture(shade);
  shadeMap.flipY=false;
  function castDistricts(removed){
    if(!districtBuildings)return;
    const next=removed?.size?removed:null;
    if(next===prevRemoved)return;
    const ctx=shade.getContext('2d');
    ctx.setTransform(1,0,0,1,0,0);ctx.fillStyle='#000';ctx.fillRect(0,0,2048,2048);
    ctx.setTransform(1/6,0,0,1/6,1024,1024);
    // Red holds cast shadows, green holds the shadows of the larger cloud
    // banks, and blue the heights of occupied roofs for water reflections.
    // Keep each channel additive so a removed lot cannot leave a reflection.
    ctx.globalCompositeOperation='lighter';
    for(const [x,y,h,r] of banks){
      ctx.save();
      ctx.translate(x+h*shadowX,y+h*shadowY);
      ctx.scale(r*.64,r*.39);
      const umbra=ctx.createRadialGradient(0,0,0,0,0,1.);
      umbra.addColorStop(0,'#009000');umbra.addColorStop(.36,'#006500');umbra.addColorStop(1,'#000000');
      ctx.fillStyle=umbra;ctx.fillRect(-1,-1,2,2);ctx.restore();
    }
    // Project the deck with its actual grade onto the water plane. Render
    // only the over-water segments to avoid overlaying the approaches.
    ctx.strokeStyle='#f00';ctx.lineJoin='round';ctx.lineCap='round';
    if(bridgeNetwork)for(const {path,width} of bridgeNetwork.spans){
      let pen=false;
      ctx.beginPath();ctx.lineWidth=width+2.6;
      for(const i of path){
        const p=bridgeNetwork.nodes[i];
        if(p.base>1.2&&!p.overChannel){pen=false;continue;}
        const h=Math.max(0,p.z-.65);
        const x=p.x+h*shadowX,y=p.y+h*shadowY;
        if(pen)ctx.lineTo(x,y);else ctx.moveTo(x,y);
        pen=true;
      }
      ctx.stroke();
    }
    ctx.fillStyle='#f00';
    for(const b of districtBuildings){
      if(next?.has(b.plotId)||next?.has(b.cell))continue;
      const a=b.angle||0,u=Math.cos(a)*b.w*.5,v=Math.sin(a)*b.w*.5;
      const w=-Math.sin(a)*b.d*.5,h=Math.cos(a)*b.d*.5;
      const px=[b.x-u-w,b.x+u-w,b.x+u+w,b.x-u+w];
      const py=[b.y-v-h,b.y+v-h,b.y+v+h,b.y-v+h];
      const dx=b.h*shadowX,dy=b.h*shadowY;
      ctx.beginPath();
      for(let i=0;i<4;i++){
        const j=(i+1)%4;
        if((px[j]-px[i])*dy>(py[j]-py[i])*dx)continue;
        ctx.moveTo(px[i],py[i]);ctx.lineTo(px[j],py[j]);
        ctx.lineTo(px[j]+dx,py[j]+dy);ctx.lineTo(px[i]+dx,py[i]+dy);ctx.closePath();
      }
      ctx.fill();
    }
    for(const b of districtBuildings){
      if(next?.has(b.plotId)||next?.has(b.cell))continue;
      const angle=b.angle||0,c=Math.cos(angle)/6,s=Math.sin(angle)/6;
      ctx.setTransform(c,s,-s,c,1024+b.x/6,1024+b.y/6);
      ctx.fillStyle='rgb(0,0,'+Math.min(255,Math.round(b.h))+')';
      ctx.fillRect(-b.w*.5,-b.d*.5,b.w,b.d);
    }
    ctx.globalCompositeOperation='source-over';
    prevRemoved=next;shadeMap.needsUpdate=true;
  }
  function paint(layout,removed) {
    castDistricts(removed);
    planting.fill(0);
    if(layout===3)for(let i=0;i<128*128;i++){
      planting[i*4]=255*userPlots[i];
      planting[i*4+1]=255*userPlots[NMAP+i];
    }
    treeMap.needsUpdate=true;
    cells.forEach((c,i)=>{
      const kind=cover(c,layout);
      streets[i*4]=kind==='green' ? 255 : kind==='grass'?176:kind==='crop'?120:0;
      streets[i*4+1]=kind==='road'?255:0;
      streets[i*4+2]=kind==='river'?255:0;
      // Mask contact shadows on vacated lots without repainting the full city.
      streets[i*4+3]=removed?.has(i)?0:255;
    });
    landMap.needsUpdate=true;
  }
  paint(1);

  // 6 m per texel covers all districts including the eastern peninsula.
  const parcels=document.createElement('canvas');
  parcels.width=parcels.height=2048;
  const pavingMap=new THREE.CanvasTexture(parcels);
  pavingMap.flipY=false;
  // Chamfer distances on the same variable-spacing triangles as the shore.
  // Red is distance to the water and green is distance to the built-up area.
  function traceCoast(buildings,graph,wild){
    const reach=new Float32Array(n*n*2).fill(640);
    for(let k=0;k<n*n;k++)if(vertices[k*3+1]<=0)reach[k*2]=0;
    function closest(x){
      let l=1,r=n-2;
      while(l+1<r){let m=(l+r)>>1;if(ticks[m]<x)l=m;else r=m;}
      return x-ticks[l]<ticks[r]-x?l:r;
    }
    for(const b of buildings)reach[2*(closest(b.x)+n*closest(b.y))+1]=0;
    for(const d of [1,-1]){
      for(let j=d===1?1:n-2;j>0&&j<n-1;j+=d){
        const dy=Math.abs(ticks[j]-ticks[j-d]);
        for(let i=d===1?1:n-2;i>0&&i<n-1;i+=d){
          const dx=Math.abs(ticks[i]-ticks[i-d]),diag=Math.sqrt(dx*dx+dy*dy);
          for(let m=0;m<=1;m++){
            const k=(i+n*j)*2+m,p=k-n*2*d;
            reach[k]=Math.min(reach[k],reach[k-2*d]+dx,reach[p]+dy,reach[p+2*d]+diag,reach[p-2*d]+diag);
          }
        }
      }
    }
    // Low-pass the landward distance so that the walkway curves through
    // marching-cell corners. Leave actual shoreline elevations unmodified.
    const filtered=new Float32Array(n*n);
    for(let pass=0;pass<5;pass++){
      for(let j=1;j<n-1;j++)for(let i=1;i<n-1;i++){
        const k=i+j*n,p=2*k,v=reach[p];
        if(v>280||reach[p+1]>400)continue;
        filtered[k]=.28*v+.18*(reach[p-2]+reach[p+2]+reach[p-2*n]+reach[p+2*n]);
      }
      for(let k=0;k<filtered.length;k++)if(filtered[k]>0)reach[2*k]=filtered[k];
    }
    terrainGeometry.setAttribute('fringe',new THREE.BufferAttribute(reach,2));
    // Add clusters in the vacant strips between streets, beaches and slopes.
    let seed=13254991;
    const next=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    if(!wild||!graph.clearLot)return;
    for(let j=3;j<n-3;j++)for(let i=3;i<n-3;i++){
      const x=ticks[i],y=ticks[j],k=i+n*j,d=reach[k*2],u=reach[k*2+1];
      if(u<44||u>420||d<38||vertices[3*k+1]<3.5||vertices[3*k+1]>105||cellIndex(x,y)>=0)continue;
      if(y<1720&&Math.abs(x-riverAxis(y))<64||y < -309&&y > -605&&x>-1120&&x<962)continue;
      const grove=.55*noise(x*.014,y*.015)+.45*noise(x*.0041,y*.0046);
      const odds=(ticks[i]-ticks[i-1])*(ticks[j]-ticks[j-1])*.0018;
      if(grove<-.055||next()>odds)continue;
      const count=3+Math.floor((grove+.03)*11);
      for(let b=0;b<count;b++){
        const tx=x+(next()-.5)*34,ty=y+(next()-.5)*34;
        if(!graph.clearLot(tx,ty,5.5,5.5,0))continue;
        const tz=ground(tx,ty);
        if(tz>3)wild.push({x:tx,y:ty,z:tz,h:4+next()*9.8});
      }
    }
  }
  function paintDistricts(buildings,graph,wild){
    traceCoast(buildings,graph,wild);
    districtBuildings=buildings;
    bridgeNetwork=graph;
    castDistricts(null);
    const ctx=parcels.getContext('2d');
    ctx.fillStyle='black';
    ctx.fillRect(0,0,2048,2048);
    ctx.setTransform(1/6,0,0,1/6,1024,1024);
    // Blue marks paved forecourts outside the study mesh. Draw these first
    // to preserve the footprint and shadow channels sampled by the water.
    function forecourt(b){
      if(b.cell>=0)return 0;
      if(b.style==='tower')return 16;
      if(b.style==='warehouse')return 13;
      return b.style==='commercial'&&b.h>22?10:0;
    }
    ctx.fillStyle='rgb(0,0,229)';
    for(const b of buildings){
      const apron=forecourt(b);
      if(!apron)continue;
      ctx.save();
      ctx.translate(b.x,b.y);
      ctx.rotate(b.angle||0);
      ctx.fillRect(-b.w/2-apron,-b.d/2-apron,b.w+2*apron,b.d+2*apron);
      ctx.restore();
    }
    for(const b of buildings){
      ctx.save();
      ctx.translate(b.x,b.y);
      ctx.rotate(b.angle||0);
      const width=b.w+9,depth=b.d+9;
      const paved=forecourt(b)>0;
      ctx.fillStyle=paved?'rgb(188,0,229)':'rgb(188,0,0)';
      ctx.fillRect(-width/2,-depth/2,width,depth);
      ctx.strokeStyle=paved?'rgb(110,0,229)':'rgb(110,0,0)';
      ctx.lineWidth=1.5;
      ctx.strokeRect(-width/2,-depth/2,width,depth);
      ctx.fillStyle=paved?'rgb(165,126,229)':'rgb(165,126,0)';
      ctx.fillRect(-b.w/2-1.2,-b.d/2-1.2,b.w+2.4,b.d+2.4);
      ctx.restore();
    }
    pavingMap.needsUpdate=true;
  }

  // A fine central mesh ties into coarser rings offshore.
  const ticks = [];
  for(let i=-6112;i<6720;) {
    ticks.push(i);
    i+= i< -1600 || i>=2240 ? 24 : i< -640 || i>=1280 ? 10 : 5;
  }
  // Extend only the deep-water perimeter past the camera's far clip.
  ticks.unshift(-29000);ticks.push(29000);
  const vertices=[],indices=[], seaIndices=[];
  const n=ticks.length;
  for(let j=0;j<n;j++) for(let i=0;i<n;i++){
    const x=ticks[i], y=ticks[j];
    vertices.push(x,i&&j&&i<n-1&&j<n-1?ground(x,y):-90,-y);
    if(i===0||j===0)continue;
    const k=j*n+i;
    const a=k-n-1,b=k-n,c=k,d=k-1;
    if(x>0&&x<=640&&y>0&&y<=640)continue;
    const z0=vertices[a*3+1],z1=vertices[b*3+1],z2=vertices[c*3+1],z3=vertices[d*3+1];
    if(Math.max(z0,z1,z2,z3)>-2) indices.push(a,b,d,b,c,d);
    if(Math.min(z0,z1,z2,z3)<1) seaIndices.push(a,b,d,b,c,d);
  }
  const vertices3=new THREE.Float32BufferAttribute(vertices,3);
  const terrainGeometry = new THREE.BufferGeometry();
  terrainGeometry.setAttribute('position',vertices3);
  terrainGeometry.setIndex(indices);
  terrainGeometry.computeVertexNormals();
  // Horizon estimates retain shadows on distant terrain beyond the
  // central directional light. The sample spacing changes across LOD rings.
  // Four compressed horizon slopes let a moving sun cast terrain shadows
  // in either direction, without changing the heightfield or water model.
  const shelter=new Uint8Array(n*n*4);
  for(let j=1;j<n-1;j++)for(let i=1;i<n-1;i++){
    const k=j*n+i,z=vertices[k*3+1];
    if(z<.2||z<24&&ticks[j]<1700)continue;
    let east=0,west=0,south=0,north=0;
    for(let reach=2;reach<=64;reach*=2){
      if(i+reach<n-1)east=Math.max(east,(vertices[3*(k+reach)+1]-z)/(ticks[i+reach]-ticks[i]));
      if(i-reach>0)west=Math.max(west,(vertices[3*(k-reach)+1]-z)/(ticks[i]-ticks[i-reach]));
      if(j-reach>0)south=Math.max(south,(vertices[3*(k-reach*n)+1]-z)/(ticks[j]-ticks[j-reach]));
      if(j+reach<n-1)north=Math.max(north,(vertices[3*(k+reach*n)+1]-z)/(ticks[j+reach]-ticks[j]));
    }
    shelter[4*k]=Math.min(255,85*east);shelter[4*k+1]=Math.min(255,85*west);
    shelter[4*k+2]=Math.min(255,85*south);shelter[4*k+3]=Math.min(255,85*north);
  }
  terrainGeometry.setAttribute('shelter',new THREE.BufferAttribute(shelter,4,true));
  const land = new THREE.MeshStandardMaterial({color:0xffffff,roughness:1});
  const analysis={value:0};
  const illumination=typeof cityRadiance!=='undefined'?cityRadiance:{};
  const uniforms={...illumination,uShade:{value:shadeMap},uNoise:{value:tex},uCover:{value:landMap},uStudy:{value:0},uAnalysis:analysis,uParcels:{value:pavingMap},uPlanting:{value:treeMap}};
  // Continuous material field on both sides of the waterline. A sandy
  // inlet gets a light bottom, while the same rocky point extends offshore.
  // Metres, east/north. Independent of the moving wave texture and the DEM.
  const coastalShader=`
    vec4 coastBed(vec2 metres){
      vec2 p=mat2(.8,.6,-.6,.8)*metres;
      vec4 cape=texture2D(uNoise,p*.000012+vec2(.41,.32));
      vec4 banks=texture2D(uNoise,p*.000043+.006*(cape.ba-.5));
      float exposed=smoothstep(.378,.578,.58*cape.x+.42*banks.y);
      return vec4(exposed,banks.r,.59*cape.g+.41*banks.a,banks.b);
    }
  `;
  land.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,uniforms);
    shader.vertexShader='attribute vec4 shelter; attribute vec2 fringe; uniform vec3 uSolarDir; varying vec2 vFringe,vShelter; varying vec3 terrainP;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>', `#include <begin_vertex>
      terrainP=position;vFringe=fringe;
      vec4 horizon=max(vec4(uSolarDir.x,-uSolarDir.x,uSolarDir.z,-uSolarDir.z),vec4(0.));
      float sunClearance=uSolarDir.y-dot(horizon,3.*shelter);
      vShelter=vec2(1.-smoothstep(-.135,.145,sunClearance),smoothstep(.035,1.21,dot(shelter,vec4(.75))));`);
    shader.fragmentShader=`
      uniform sampler2D uNoise, uCover, uParcels, uPlanting, uShade;
      varying vec2 vShelter;
      varying vec2 vFringe;
      uniform float uStudy, uAnalysis, uLightDay, uCloudCover, uWet;
      uniform vec3 uSolarDir;
      varying vec3 terrainP;
      ${coastalShader}
      float fbm(vec2 p){
        return dot(vec4(texture2D(uNoise,p*.00034).r, texture2D(uNoise,p*.0013).g,
             texture2D(uNoise,p*.0052).b, texture2D(uNoise,p*.016).a), vec4(.4,.28,.2,.12));
      }
    `+shader.fragmentShader.replace('#include <color_fragment>',`
      vec2 q=terrainP.xz*vec2(1.,-1.);
      float elevation=terrainP.y;
      vec3 upN=normalize((vec4(vNormal,0.)*viewMatrix).xyz);
      float steep=1.-abs(upN.y);
      float large=fbm(q);
      vec4 fine=texture2D(uNoise,q*.024);
      float mottling=texture2D(uNoise,q*.004).b;
      float micro=texture2D(uNoise,q*.082).b;
      vec4 broad=texture2D(uNoise,q*.000021+vec2(.47,.76));
      float variation=clamp(.52+(large-.5)*1.44+(broad.r-.5)*.45+(mottling-.5)*.27,0.,1.);
      vec3 meadow=mix(vec3(.129,.215,.119),vec3(.584,.532,.319),variation);
      vec3 forest=mix(vec3(.029,.082,.079),vec3(.25,.327,.178),variation);
      float woods=smoothstep(.28,.78,broad.g+large*.34+min(1.,elevation*.009)*.73-.25);
      vec3 grass=mix(meadow,forest,woods);
      // Outcrops cut across slopes. Vegetation gathers in sheltered folds
      // and the rock face breaks into tilted strata along the same strike.
      vec2 strata=mat2(.72,.694,-.694,.72)*(q+87.*(broad.ba-.5));
      vec4 fold=texture2D(uNoise,strata*vec2(.000051,.000103)+vec2(.11,.07));
      float lode=fold.g;
      float gully=1.-smoothstep(.025,.24,abs(lode-.44+.2*(large-.5)));
      vec2 strike=strata+vec2(22.*fold.b,.49*elevation+47.*fold.r+7.*large);
      float veins=texture2D(uNoise,strike*vec2(.000196,.000472)).b;
      vec4 shale=texture2D(uNoise,(strike+8.*veins)*vec2(.00085,.0024));
      float seam=1.-smoothstep(.01,.19,abs(.6*shale.r+.4*veins-.48));
      float apron=smoothstep(.35,.76,veins+.19*(lode-.5))*(1.-steep);
      // Dark bedrock breaks into sunlit upper escarpments. Valley
      // shade remains cool even when a steep facet catches skylight.
      vec3 cliff=mix(vec3(.119,.141,.179),vec3(.474,.437,.392),veins*.46+large*.23+.31*lode);
      cliff*=.846+.31*shale.g+.147*apron-.137*seam;
      float rock=smoothstep(.257,.562,steep*.82+elevation*.00048+.189*fold.b+.214*(veins-.5)-.14*gully);
      float canopy=texture2D(uNoise,q*.00086+.002*large).g;
      vec4 grove=texture2D(uNoise,q*.000394+vec2(.008*canopy,.005*large));
      float crowns=smoothstep(.18,.84,.53*grove.x+.31*canopy+.16*mottling);
      grass*=.78+.32*fine.g+.115*canopy+woods*(crowns-.5)*.56;
      grass=mix(grass,cliff,rock);
      float ravine=.5+.5*dot(upN,uSolarDir)*uLightDay;
      float upland=smoothstep(21.,125.,elevation);
      float lee=smoothstep(-.28,.49,dot(upN,uSolarDir));
      float exposure=clamp((lee-.6)*uLightDay*(1.-uCloudCover),-.6,.4);
      float erosion=abs(.72*fold.g+.28*veins-.41+.18*(broad.g-.5));
      float incision=(1.-smoothstep(.012,.119,erosion))*upland;
      float crest=smoothstep(.57,.86,.43*fold.b+.4*veins+.17*grove.g)*rock;
      grass*=mix(1.,(.62+.66*ravine)*(1.-.21*gully)+.28*exposure,upland);
      grass*=1.-.26*vShelter.y-.19*incision;
      grass+=upland*crest*lee*vec3(.085,.081,.068)*(1.-.82*uCloudCover);
      grass=mix(grass,vec3(.07,.106,.158),upland*(1.-lee)*.22*uLightDay);
      vec4 bed=coastBed(q);
      float surfSlope=steep*1.9+.79*bed.x+.26*grove.z+.31*(large-.5);
      float headland=smoothstep(.28,.76,surfSlope);
      vec3 dry=mix(vec3(.877,.815,.698),vec3(.59,.539,.438),mottling);
      float margin=min(min(q.x,q.y),min(640.-q.x,640.-q.y));
      float tideMark=1.-smoothstep(.04,1.15,elevation+.37*(fine.r-.5)+.57*(grove.x-.5));
      vec3 damp=dry*mix(vec3(1.),vec3(.56,.618,.66),tideMark);
      vec3 shingle=cliff*(.63+.58*grove.g-.25*tideMark);
      damp=mix(damp,shingle,headland);
      float zone=elevation+4.4*(large-.5)+1.2*(mottling-.5)-2.1*(bed.w-.5)+headland;
      vec3 soil=mix(damp,grass,smoothstep(.45,3.2,zone));
      // Promenades follow the gentle developed banks. Exposed outcrops,
      // steep ravines and unbuilt stretches interrupt the manicured verge.
      if(margin<0.&&vFringe.y<385.&&vFringe.x<210.){
        float inland=vFringe.x;
        float beach=(1.-smoothstep(14.,39.,inland+21.*(large-.5)+47.*(bed.w-.5)))*(1.-headland);
        float access=(1.-smoothstep(183.,371.,vFringe.y))*(1.-smoothstep(.022,.078,steep))*(1.-smoothstep(.39,.92,bed.x));
        soil=mix(soil,mix(vec3(.63,.581,.463),damp,.79),beach*access*.85);
        float promenade=inland-52.+9.*sin(q.x*.016)+6.*sin(q.y*.023)+12.*(broad.g-.5);
        float grassVerge=1.-smoothstep(10.,24.,abs(promenade)+6.*large);
        soil=mix(soil,vec3(.32,.402,.20)*(.72+large*.48),grassVerge*access*.43);
        float aa=min(6.,.5*fwidth(promenade));
        float walk=1.-smoothstep(2.05-aa,2.75+aa,abs(promenade));
        float cycle=1.-smoothstep(1.3-aa,1.9+aa,abs(promenade-4.6));
        float link=abs(fract((q.x+q.y*.7+22.*sin(.024*q.x)+18.*sin(.013*q.y))/225.)-.5)*225.;
        float branch=(1.-smoothstep(1.,2.8,link))*smoothstep(-1.,2.,promenade)*(1.-smoothstep(80.,162.,inland));
        soil=mix(soil,vec3(.7,.626,.522),access*max(walk,branch));
        soil=mix(soil,vec3(.492,.278,.195),access*cycle*.83);
      }
      // The channel widens across the sandbar. Mottled mud and reed patches
      // soften the bank where the ribbon meets the tidal shelf.
      if(q.y< -190.&&q.y> -580.&&abs(q.x)<440.){
        float axis=-8.+192.*sin(14.*(42.+q.y/20.)/128.);
        float toBank=abs(q.x-axis)+44.*(bed.w-.5)+31.*(grove.z-.5);
        float silt=(1.-smoothstep(92.,166.,toBank))*(1.-smoothstep(1.4,5.1,elevation))*
                   smoothstep(-580.,-450.,q.y)*(1.-smoothstep(-345.,-190.,q.y));
        vec3 marsh=mix(vec3(.235,.244,.193),vec3(.395,.416,.262),crowns);
        soil=mix(soil,marsh*(.78+.43*large),silt);
      }
      vec2 parcelUV=(q+vec2(6144.))/12288.;
      vec3 property=texture2D(uParcels,parcelUV).rgb;
      if(min(parcelUV.x,parcelUV.y)<0.||max(parcelUV.x,parcelUV.y)>1.)property=vec3(0.);
      float paved=smoothstep(.103,.824,property.b)*(1.-uAnalysis)*float(margin<0.);
      float footprint=max(length(dFdx(q)),length(dFdy(q)));
      float approach=property.r;
      float thresholdAA=min(.21,.5*fwidth(approach));
      vec3 plaza=mix(vec3(.372,.384,.392),vec3(.536,.524,.491),.52*large+.31*broad.a+.17*mottling);
      soil=mix(soil,plaza,smoothstep(.103,.824,property.b));
      soil=mix(soil,vec3(.51,.508,.475),approach);
      if(paved>.001){
        // The footprint falls away from each facade into the public walk.
        // A granite edge and a narrow drainage course follow that perimeter.
        float course=abs(approach-.24);
        float trim=1.-smoothstep(.021,.063+thresholdAA,course);
        float groove=1.-smoothstep(.008,.034+thresholdAA,abs(approach-.14));
        float edging=(.136*trim-.142*groove)*(1.-smoothstep(.09,.21,thresholdAA));
        float joints=0.;
        if(footprint<1.1){
          // 1.2 m x 0.8 m staggered paving units. Fade the seams before
          // their projected width is too small to sample at skyline scale.
          vec2 slab=q/vec2(1.2,.8);
          slab.x+=.5*mod(floor(slab.y),2.);
          vec2 edgeDist=(.5-abs(fract(slab)-.5))*vec2(1.2,.8);
          float grout=1.-smoothstep(.007,.022+.48*footprint,min(edgeDist.x,edgeDist.y));
          float tone=fract(dot(floor(slab),vec2(.4471,.7821)))-.5;
          joints=(.066*tone-.19*grout/(1.+6.*footprint))*(1.-smoothstep(.22,1.1,footprint));
        }
        float contact=smoothstep(.023,.401,property.g);
        float apronShade=.078*smoothstep(.17,.69,approach)+.24*contact;
        soil*=1.+paved*(edging+joints-apronShade-.125*uWet);
      }
      vec2 atlasUV=(q+vec2(1160.,840.))/2560.;
      vec2 wideUV=(q+vec2(4640.,3920.))/10240.;
      bool inner=all(greaterThanEqual(atlasUV,vec2(0.)))&&all(lessThan(atlasUV,vec2(1.)));
      bool outer=all(greaterThanEqual(wideUV,vec2(0.)))&&all(lessThan(wideUV,vec2(1.)));
      float design=inner?texture2D(uPlanting,atlasUV).r:(outer?texture2D(uPlanting,wideUV).g:0.);
      if(design>.5&&margin<0.){
        soil=mix(grass,vec3(.08,.38,.15),.67);
        property.g=0.;
        paved=0.;
      }
      if(margin>=-.001){
        vec4 tag=texture2D(uCover,q/640.);
        property.g*=tag.a;
        vec2 cellPos=mod(q,20.);
        float edge=min(min(cellPos.x,cellPos.y),min(20.-cellPos.x,20.-cellPos.y));
        vec2 lot=floor(q/20.);
        vec2 suite=floor(q/80.);
        float blockSeed=fract(dot(suite,vec2(.56183,.73121)));
        float lotSeed=fract(dot(lot,vec2(.17993,.39116)));
        float warmth=.43*blockSeed+.23*lotSeed+.34*mottling;
        vec3 paving=mix(vec3(.36,.389,.405),vec3(.565,.52,.447),warmth);
        paving*=.89+.12*fine.a+.10*micro;
        vec2 seam=abs(fract(q*.47)-.5);
        float joint=smoothstep(.473,.5,max(seam.x,seam.y));
        paving*=1.-.13*joint*(1.-smoothstep(95.,240.,length(vViewPosition)));
        // A lane of stone slabs follows the lot edge. On public squares
        // alternate planted beds and a sheltered path near the entrances.
        float walkAA=clamp(footprint*.43,.025,1.45);
        float border=1.-smoothstep(.035,.105+walkAA,abs(edge-1.7));
        vec3 pathTint=mix(vec3(.325,.352,.37),vec3(.433,.418,.377),blockSeed);
        soil=mix(pathTint,paving,smoothstep(1.65-walkAA,1.9+walkAA,edge));
        soil*=1.-.22*border*(1.-smoothstep(.44,1.8,footprint));
        if(tag.r<.35 && tag.g<.5 && tag.b<.5 && uAnalysis<.5 && uStudy<.5){
          // Keep a clear route between the planters and the entrances.
          vec2 bedAxis=blockSeed<.5?cellPos:cellPos.yx;
          if(lotSeed>.48)bedAxis.x=20.-bedAxis.x;
          vec2 radius=vec2(.82,3.15+lotSeed*2.);
          vec2 sideD=abs(bedAxis-vec2(1.82,9.22))-radius;
          float bedDist=length(max(sideD,vec2(0.)))+min(0.,max(sideD.x,sideD.y));
          float nearBed=1.-smoothstep(.7,3.7,footprint);
          float curb=1.-smoothstep(.09,.19+walkAA,abs(bedDist));
          float hedge=1.-smoothstep(-.23-walkAA,.02+walkAA,bedDist);
          float cavity=1.-smoothstep(-.22,.64+walkAA,bedDist);
          vec3 top=mix(vec3(.115,.211,.129),vec3(.364,.461,.207),fine.g*.54+micro*.46);
          float planter=nearBed*smoothstep(.14,.23,lotSeed);
          soil*=1.-.34*cavity*planter;
          soil=mix(soil,vec3(.506,.498,.436),curb*planter);
          soil=mix(soil,top,hedge*planter);
          float porch=smoothstep(.027,.57,property.g)*tag.a;
          soil*=1.-.36*porch;
        }
        if(tag.r>.95) soil=mix(grass,vec3(.10,.235,.087),.42);
        else if(tag.r>.55) soil=grass;
        else if(tag.r>.35){
          // Keep mapped field colours on the study grid. Blend furrows
          // into grassy headlands at the shore and along parcel borders.
          float rows=sin(q.x*3.14);
          vec3 crop=mix(dry,vec3(.47,.386,.18),.6+.22*rows);
          if(uStudy<.5){
            float edgeCover=smoothstep(.38,3.1,edge+.65*(large-.5))*smoothstep(0.,12.,vFringe.x);
            float rowContrast=.073*(1.-smoothstep(.23,1.1,fwidth(q.x)));
            vec3 planted=mix(grass,vec3(.441,.399,.189),.51+rowContrast*rows);
            crop=mix(grass,planted,edgeCover);
          }
          soil=crop;
        }
        if(tag.g>.5) soil=vec3(.246,.266,.286);
        if(tag.b>.5) soil=uStudy>.5?vec3(.12,.34,.363):mix(grass,dry,.16);
        if(uAnalysis>.5) soil=tag.g>.5?vec3(.42,.465,.509):vec3(.735,.758,.764);
        if (uStudy>.5) {
          if (edge<.22) soil=mix(soil,vec3(.94,.98,.95),.42);
          if (tag.r>.95) soil=vec3(.14,.77,.4);
          if (margin<1.4) soil=vec3(.39,1.,.88);
        }
      }else if(uAnalysis>.5) soil=mix(vec3(.7,.72,.74),soil,.15);
      soil*=(.81+.23*fine.r+.15*micro)*(1.-property.g*.4);
      float distCentre=max(abs(q.x-320.),abs(q.y-320.));
      vec2 shadowFields=texture2D(uShade,parcelUV).rg;
      float sunBlock=shadowFields.r*smoothstep(640.,1070.,distCentre);
      float sunlight=(1.-uAnalysis)*uLightDay*(1.-.89*uCloudCover);
      float castShadow=max(vShelter.x*.83,sunBlock);
      soil*=mix(vec3(1.),vec3(.51,.607,.73),castShadow*sunlight);
      soil*=1.-shadowFields.g*.31*sunlight;
      diffuseColor.rgb=pow(max(soil,vec3(.0001)),vec3(2.15));
    `).replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      // Screen derivatives of relief yield a consistent tangent frame on
      // the plain, mountain folds, and steep cliffs, including grid seams.
      float relief=mix(.22*grove.x+.43*crowns,1.7*shale.g+.84*veins-.48*seam,rock);
      relief+=upland*(2.7*fold.b-3.7*gully+1.4*veins);
      relief-=incision*(4.1+3.4*steep);
      float lift=relief*(1.-max(property.r,paved))*(1.-uAnalysis)*(1.-uStudy)*smoothstep(.1,4.,elevation);
      vec3 dPdx=dFdx(-vViewPosition),dPdy=dFdy(-vViewPosition);
      vec3 Ucross=cross(dPdy,normal),Vcross=cross(normal,dPdx);
      float detP=dot(dPdx,Ucross);
      vec3 perturb=sign(detP)*(Ucross*dFdx(lift)+Vcross*dFdy(lift));
      normal=normalize(normal-perturb/max(.0001,abs(detP)+length(perturb)*1.45));
    `);
  };
  const landMesh = new THREE.Mesh(terrainGeometry,land);
  landMesh.receiveShadow=true;
  scene.add(landMesh);
  const coreVertices=[];
  for(const patch of surface)for(let i=0;i<4;i++) {
    for(const start of [0,3+3*i,3+3*((i+1)%4)])
      coreVertices.push(patch[start],patch[start+2],-patch[start+1]);
  }
  const coreGeo=new THREE.BufferGeometry();
  coreGeo.setAttribute('position',new THREE.Float32BufferAttribute(coreVertices,3));
  coreGeo.setAttribute('fringe',new THREE.BufferAttribute(new Float32Array(coreVertices.length*2/3),2));
  coreGeo.setAttribute('shelter',new THREE.BufferAttribute(new Float32Array(coreVertices.length/3*4),4));
  coreGeo.computeVertexNormals();
  const core=new THREE.Mesh(coreGeo,land);
  core.receiveShadow=true;
  scene.add(core);

  uniforms.uCloudCover={value:0};
  uniforms.uTide={value:0};
  uniforms.uShark={value:new THREE.Vector4()};
  uniforms.uSharkStrength={value:0};
  uniforms.uSharkLevel={value:0};
  uniforms.uImpacts={value:Array.from({length:6},()=>new THREE.Vector4())};
  uniforms.uLaunch={value:new THREE.Vector4()};
  uniforms.uFerry={value:new THREE.Vector4(0,0,0,0)};
  const ocean = new THREE.ShaderMaterial({
    uniforms:{...illumination,uNoise:uniforms.uNoise,uShade:uniforms.uShade,uAnalysis:analysis,uCloudCover:uniforms.uCloudCover,uTide:uniforms.uTide,uFerry:uniforms.uFerry,uShark:uniforms.uShark,uSharkStrength:uniforms.uSharkStrength,uParcels:uniforms.uParcels},
    vertexShader:`
      varying vec3 eye;
      varying float depth;
      uniform float uTide;
      void main(){
        depth=-position.y;
        float swell=(.145*sin(dot(position.xz,vec2(.056,.047))-uTide*.93)+.084*sin(dot(position.xz,vec2(.092,-.071))-uTide*1.16));
        eye=vec3(position.x,swell*smoothstep(.1,5.,depth),position.z);
        gl_Position=projectionMatrix*viewMatrix*vec4(eye,1.);
      }`,
    fragmentShader:`
      varying vec3 eye;
      varying float depth;
      uniform sampler2D uNoise;
      uniform float uLightDay,uTwilight,uLights;
      uniform vec3 uSolarDir,uSkyTint;
      uniform float uAnalysis, uCloudCover,uTide,uWet;
      uniform sampler2D uParcels,uShade;
      uniform vec4 uFerry;
      #ifdef STREAM
        uniform vec4 uShark;
        uniform float uSharkStrength;
        uniform vec4 uImpacts[6],uLaunch;
      #endif
      ${coastalShader}
      #ifdef STREAM
        varying float bankEdge;
      #endif
      void main(){
        vec2 uv=eye.xz;
        #ifdef STREAM
          vec2 current=vec2(-1.05*cos(14.*(42.-uv.y/20.)/128.),1.);
          uv-=current*uTide*1.55;
        #endif
        vec4 big=texture2D(uNoise,uv*.00018);
        vec4 mid=texture2D(uNoise,(uv-vec2(2.25,.8)*uTide)*.0013);
        vec4 wave=texture2D(uNoise,(uv-vec2(1.,1.18)*uTide)*vec2(.004,.016));
        vec4 detail=texture2D(uNoise,(uv+vec2(.8,-.39)*uTide)*.014);
        float p=dot(uv,vec2(.167,.257))-uTide*1.54+mid.g*1.8;
        float q=dot(uv,vec2(-.323,.12))-uTide*1.4+wave.x*1.1;
        vec3 v=normalize(cameraPosition-eye);
        float rangeM=length(cameraPosition-eye);
        float aerial=smoothstep(350.,3400.,rangeM);
        // An oblique train of capillary waves rides the longer swell. Use
        // a warped second direction so the wind texture has no square seams.
        float foot=max(length(dFdx(uv)),length(dFdy(uv)));
        vec2 fetch=mat2(.83,.558,-.558,.83)*uv;
        vec4 chops=texture2D(uNoise,(fetch-vec2(1.6,.45)*uTide+mid.rb*2.2)*vec2(.003,.0011));
        // Long, wind-aligned facets still resolve when the individual ripples
        // have mipmapped away. Keep their wavelength in world coordinates.
        vec4 facets=texture2D(uNoise,(fetch-vec2(1.25,2.15)*uTide+9.*(big.ba-.5))*vec2(.000224,.000384));
        vec2 disp=(big.xy-.5)*.045+(mid.xy-.5)*.105+(wave.xy-.5)*.16+(detail.zw-.5)*.20;
        disp+=(facets.xy-.5)*vec2(.072,.094)*(.57+.43*aerial);
        disp+=(chops.rg-.5)*vec2(.166,.087)*(1.+.39*uWet);
        disp+=vec2(sin(p)+.65*sin(q),cos(p)-.65*cos(q))*.041*(1.-smoothstep(180.,850.,rangeM));
        if(uWet>.01&&rangeM<125.){
          // Wind-blown ripples share the moving water clock. Phase varies
          // per cell, so neighbouring impacts never form a regular wave.
          vec2 tile=uv*vec2(1.85,2.3);
          vec3 event=texture2D(uNoise,(floor(tile)+.5)/256.).rgb;
          vec2 dx=fract(tile)-mix(vec2(.21),vec2(.79),event.xy);
          float dt=fract(uTide*1.97+event.z*11.);
          float radius=length(dx);
          float ring=sin((radius-.38*dt)*79.)*(1.-smoothstep(.017,.096,abs(radius-.38*dt)));
          disp+=dx*ring*(1.-dt)*.92*uWet*(1.-smoothstep(34.,125.,rangeM));
        }
        vec3 normal=normalize(vec3(disp.x,1.,disp.y));
        vec3 reflected=reflect(-v,normal);
        float fresnel=.018+.982*pow(1.-clamp(dot(normal,v),0.,1.),4.5);
        float d=max(0.,depth+(big.r-.5)*.73+(mid.g-.5)*.47+(chops.z-.5)*.33);
        vec2 en=eye.xz*vec2(1.,-1.);
        vec4 bed=coastBed(en);
        float shelf=bed.z;
        float reef=.24*bed.w+.37*big.g+.39*bed.y;
        float rocks=bed.x*smoothstep(.29,.69,reef+.13*(big.a-.5));
        float clarity=clamp(.29+.92*shelf+.76*(reef-.5)-.29*rocks,0.,1.);
        float attenuation=max(.0,d*(.86+.99*(1.-clarity))*(1.-.18*v.y)+.76*(reef-.5));
        // The submerged sand bars and the darker rocky shelves use the
        // fixed coastal field. Scattering in deeper water varies on a much
        // broader scale, so a bay does not acquire a repeating cyan rim.
        vec4 basin=texture2D(uNoise,mat2(.764,.645,-.645,.764)*en*.0000052+.006*(bed.zw-.5));
        float clearWater=smoothstep(.25,.83,.58*basin.a+.29*shelf+.13*big.a);
        vec3 sand=mix(vec3(.221,.362,.348),vec3(.45,.641,.599),clarity);
        vec3 lagoon=mix(vec3(.058,.241,.311),vec3(.053,.406,.46),clarity);
        lagoon*=.83+.27*clearWater;
        vec3 deep=mix(vec3(.029,.169,.305),vec3(.045,.296,.428),.14*big.b+.49*basin.g+.37*basin.b);
        vec3 shallows=mix(lagoon,sand,exp(-.57*attenuation));
        shallows=mix(shallows,vec3(.063,.173,.201)+.069*big.g,rocks*.79);
        vec3 sea=mix(deep,shallows,exp(-(.123+.093*rocks+.077*(1.-clearWater))*attenuation));
        float shoal=smoothstep(.37,.78,.4*big.r+.37*bed.g+.23*mid.a);
        sea+=vec3(.026,.061,.047)*shoal*exp(-.107*attenuation)*(1.-rocks);
        // Fine suspended sediment fans out past the river mouth. Its plume
        // crosses the seam between the channel and sea in map coordinates.
        vec2 delta=en-vec2(157.,-452.);
        float reach=-delta.y;
        float plumeEdge=abs(delta.x-.31*reach+47.*(bed.y-.5)+12.*(big.b-.5));
        float plume=(1.-smoothstep(.33,1.,plumeEdge/(103.+.32*max(0.,reach))))*
                    smoothstep(-120.,-22.,reach)*(1.-smoothstep(66.,413.,reach));
        sea=mix(sea,vec3(.112,.324,.331)+.046*big.g,plume*.76);
        float caustics=1.-smoothstep(.02,.12,abs(chops.z*.65+wave.g*.35-.45));
        sea+=vec3(.072,.087,.049)*caustics*exp(-.26*d)*(1.-aerial)*(1.-uCloudCover);
        sea*=.918+.071*wave.b+.056*chops.x+.037*facets.g;
        vec3 skyWater=mix(vec3(.157,.41,.675),vec3(.695,.814,.902),1.-smoothstep(.01,.56,reflected.y));
        float horizonGlaze=1.-smoothstep(-.28,.2,reflected.y);
        sea=mix(sea,skyWater,.083+.65*fresnel+.143*horizonGlaze);
        vec3 sunray=uSolarDir.y>=0.?uSolarDir:-uSolarDir;
        float sg=clamp(dot(reflected,sunray),0.,1.);
        vec3 halfDir=(sunray+v)/max(.0001,length(sunray+v));
        float tilt=clamp(dot(halfDir,normal),0.,1.);
        float waveSlope=1.-tilt*tilt;
        float unresolved=smoothstep(.45,11.,foot);
        float spread=.007+.058*unresolved+.023*uWet;
        float glimmer=exp(-waveSlope/spread)*mix(.82,.16,unresolved);
        float flash=exp(-waveSlope/(.001+.005*unresolved));
        float reflection=exp(-max(0.,1.-halfDir.y)*8.);
        float shear=smoothstep(.21,.84,.42*facets.y+.32*chops.y+.26*mid.r);
        vec3 sparkle=mix(vec3(.46,.66,1.),uSkyTint,uLightDay);
        float glintLobe=.137/(.137+waveSlope);
        float facetsLit=smoothstep(.616,.817,.56*facets.z+.29*big.w+.15*mid.x);
        float flecks=smoothstep(.64,.88,mid.y*.62+chops.b*.38)*(.041+.225*reflection);
        flecks+=glintLobe*glintLobe*(.045+.37*shear*shear+3.2*flecks)*(.54+.46*aerial);
        flecks+=facetsLit*facetsLit*(.047+glintLobe*.24+.26*reflection)*unresolved;
        float glintGain=.61+.39*smoothstep(.14,.51,v.y);
        sea+=sparkle*(glimmer+flash*(.21+.73*shear)+flecks+reflection*(.022+.073*shear))*(1.-uCloudCover*.97)*glintGain;
        // Distant pixels represent many wind ripples. Combine the broad
        // sun path with a narrow crosswind streak rather than tinting the
        // entire bay when the reflected ray approaches the solar disc.
        float openSea=smoothstep(1.1,11.,d);
        vec2 streakUV=(fetch-vec2(1.4,.83)*uTide+37.*(big.ba-.5)+17.*(mid.ag-.5))*vec2(.000247,.000739);
        vec4 ribbons=texture2D(uNoise,streakUV);
        float offAxis=max(0.,1.-halfDir.y*halfDir.y);
        float glitter=exp(-offAxis*5.3);
        float ripples=.63*ribbons.a+.37*facets.x;
        float sunlightPath=glitter*glitter*(.066+1.07*smoothstep(.505,.83,ripples));
        float silver=smoothstep(.602,.897,.66*ribbons.b+.34*mid.g);
        float skyPath=.063+.161*glitter+.17*fresnel;
        sea+=sparkle*openSea*glintGain*(1.-.97*uCloudCover)*
             (silver*skyPath+sunlightPath*(.38+.62*aerial));
        sea*=1.+(.113+.062*aerial)*(ripples-.5)*openSea;
        float breaker=smoothstep(.717,.924,facets.b*.51+wave.b*.21+mid.y*.33)*smoothstep(.8,5.,d);
        sea+=vec3(.073,.086,.092)*breaker*(.56+1.55*uWet);
        sea=mix(sea,vec3(.124,.234,.296)+.089*big.x,uCloudCover*.51);
        // Wave crests run up the depth gradient and break over the reef.
        // Integrate narrow bands into a mean froth cover in distant views.
        float wash=depth+.32*(big.y-.5)+.22*(mid.g-.5);
        float foam=(1.-smoothstep(.03,.56,abs(wash-.102)))*(.17+.26*detail.y+.14*bed.x);
        float shoreAA=min(1.,fwidth(depth)*.11);
        float surge=wash*4.12+mid.b*2.36+uTide*1.59+facets.r*1.55;
        float curl=.5+.5*cos(surge);
        float curlAA=1.-smoothstep(1.25,4.1,fwidth(surge));
        float broken=smoothstep(.354,.695,.45*big.r+.3*facets.b+.25*chops.a);
        foam+=broken*(1.-smoothstep(.1,1.92,d))*(.124+.24*rocks);
        foam+=mix(.17,smoothstep(.735,.994,curl),curlAA)*(1.-smoothstep(.19,2.72,d))*(.094+.55*broken);
        // Shoaling waves form discontinuous lines parallel to the shore.
        // Suppress unresolved lines before they could shimmer during orbit.
        float shorePhase=2.72*depth+3.88*big.x+1.6*mid.r+1.03*uTide;
        float shoalEdge=(1.-smoothstep(.4,4.8,d))*(.16+.35*rocks)*broken;
        float lineAA=1.-smoothstep(.65,3.6,fwidth(shorePhase));
        foam+=mix(.15,smoothstep(.61,.99,cos(shorePhase)),lineAA)*shoalEdge;
        foam*=(1.-.82*plume)*(1.-.56*shoreAA);
        #ifdef STREAM
          foam+=.23*smoothstep(.65,.95,wave.b)*smoothstep(.22,.55,mid.r);
          float bankShoal=smoothstep(.39,.97,bankEdge+.261*(big.y-.5)+.21*(shoal-.5));
          vec3 creek=mix(vec3(.101,.281,.284),vec3(.247,.419,.352),bankShoal);
          sea=mix(sea,creek,(.35+.32*bankShoal)*(1.-plume));
          sea+=vec3(.018,.051,.047)*smoothstep(.53,.77,mid.z)*(.41+.59*bankShoal);
          float wetEdge=smoothstep(.636,.992,bankEdge+.28*(big.b-.5)+.32*(mid.x-.5));
          sea=mix(sea,vec3(.181,.268,.22)+.062*big.a,wetEdge*.79);
        #endif
        sea=mix(sea,vec3(.82,.942,.952),min(.84,foam));
        // Short, wave-distorted hull reflection and lee-side shadow.
        vec2 local=eye.xz-uFerry.xy;
        if(dot(local,local)<3400.&&uFerry.w!=0.){
          mat2 hull=mat2(uFerry.z,uFerry.w,-uFerry.w,uFerry.z);
          vec2 st=hull*(local+disp*.87);
          float profile=3.91*(1.-.86*smoothstep(7.8,18.6,st.x));
          float sh=1.-smoothstep(.87,1.36,max(abs(st.x+.28)/18.2,abs(st.y)/profile));
          sea*=1.-.51*sh;
          // Distort the reflected hull, window band and wheelhouse at
          // their own height above the waterline.
          vec2 rayStep=hull*(v.xz/max(.19,v.y));
          vec2 jitter=hull*(disp+vec2(.23,.18)*(detail.ra-.5));
          vec2 hullBase=st-rayStep*.96+jitter*2.6;
          float hullTint=1.-smoothstep(.83,1.17,max(abs(hullBase.x+.95)/17.9,abs(hullBase.y)/3.87));
          sea=mix(sea,vec3(.014,.044,.067),hullTint*(.58+.25*wave.a));
          vec2 reflectedHull=st-rayStep*3.7+jitter*8.;
          float cabin=1.-smoothstep(.6,1.27,length(reflectedHull/vec2(14.,5.8)));
          float glassStripe=smoothstep(.27,.58,.45*detail.g+.55*mid.y);
          vec3 mirrorPaint=mix(vec3(.071,.14,.179),vec3(.604,.707,.723),glassStripe);
          sea=mix(sea,mirrorPaint,cabin*.47*(.53+detail.a));
          vec2 upper=st-rayStep*6.87+jitter*14.;
          float pilothouse=1.-smoothstep(.64,1.56,length((upper-vec2(4.,0.))/vec2(7.,3.56)));
          sea=mix(sea,mirrorPaint,pilothouse*.38*chops.g);
          float bowWave=abs(st.y)-profile-.4-.47*(wave.y-.5);
          float bowMist=(1.-smoothstep(.025,.71,abs(bowWave)))*smoothstep(1.8,12.,st.x)*(1.-smoothstep(16.2,18.5,st.x));
          sea=mix(sea,vec3(.788,.938,.949),bowMist*(.27+.51*detail.g));
        }
        float fogAmt=max(1.-exp(-(.0000000037+.0000000015*uCloudCover)*rangeM*rangeM),smoothstep(12200.,20600.,rangeM));
        vec2 shore=(eye.xz*vec2(1.,-1.)+6144.+disp*13.)/12288.;
        vec2 shadow=texture2D(uShade,shore).rg;
        sea*=mix(vec3(1.),vec3(.53,.667,.81),uLightDay*(1.-.81*uCloudCover)*max(shadow.r,.63*shadow.g));
        sea*=mix(vec3(.14,.22,.32),vec3(1.),uLightDay)*mix(vec3(1.),vec3(.81,.56,.52),uTwilight);
        sea+=vec3(.86,.385,.187)*uTwilight*(.125+fresnel*.42+pow(sg,14.)*.45);
        // Sample the waterfront across a wave-distorted reflection ray.
        // Weights taper towards the skyline, keeping the open sea dark.
        if((uLights>.01||d<21.||rangeM<840.) && max(abs(eye.x),abs(eye.z))<6040.){
          vec2 viewRay=(-v.xz+disp*.25)*vec2(1.,-1.)/max(.17,v.y+disp.x*.32);
          float city=texture2D(uParcels,shore+viewRay*.0022).r*.48+
                     texture2D(uParcels,shore+viewRay*.0053).r*.33+
                     texture2D(uParcels,shore+viewRay*.0092).r*.19;
          float streak=smoothstep(.39,.84,wave.b*.45+detail.r*.42+mid.a*.25);
          vec3 silhouette=mix(vec3(.072,.145,.196),vec3(.406,.427,.43),streak);
          sea=mix(sea,silhouette,city*uLightDay*(.19+.61*fresnel)*(1.-smoothstep(7.,14.,d)));
          sea+=uLights*city*streak*mix(vec3(.92,.56,.26),vec3(.39,.62,.91),mid.r);
          // Intersect the water's mirror ray with a few metres of projected
          // roof height. This includes the surviving skyline after removals.
          if(rangeM<1050.&&v.y<.73){
            float cover=0.;
            for(int i=1;i<=6;i++){
              float h=float(i*i)*3.7;
              float height=texture2D(uShade,shore+viewRay*(h/12288.)).b*255.;
              cover=max(cover,smoothstep(.72*h,1.24*h,height));
            }
            float window=smoothstep(.55,.81,.44*wave.y+.56*chops.r);
            vec3 skyline=mix(vec3(.084,.154,.182),vec3(.405,.458,.494),streak)*uLightDay+
                         vec3(.83,.39,.18)*window*uLights;
            sea=mix(sea,skyline,.48*cover*(1.-smoothstep(690.,1050.,rangeM))*(1.-smoothstep(.42,.73,v.y)));
          }
        }
        // Project reflections from the five gantry floodlights. Stretch the
        // glint at grazing angles and break it across the animated wave field.
        if(uLights>.01 && abs(en.x-817.)<930. && abs(en.y+475.)<930.){
          vec2 toward=-v.xz*vec2(1.,-1.);
          float incidence=max(.085,v.y);
          vec2 wharf=en-vec2(817.,-475.)+toward*(34./incidence);
          vec2 axis=toward/max(.01,length(toward));
          vec2 dockUV=wharf+disp*19.;
          float beamSpan=11.+42.*(1.-incidence);
          float shine=0.;
          for(int i=-2;i<=2;i++){
            vec2 deltaLight=dockUV-vec2(47.*float(i),-95.);
            vec2 r=vec2(dot(deltaLight,axis)/beamSpan,dot(deltaLight,vec2(-axis.y,axis.x))/6.);
            shine+=exp(-dot(r,r));
          }
          sea+=vec3(1.,.61,.21)*shine*(.18+.92*shear)*uLights*(1.-uAnalysis);
        }
        vec3 haze=mix(vec3(.075,.14,.239),mix(vec3(.669,.805,.915),vec3(.58,.67,.736),uCloudCover),uLightDay);
        sea=mix(sea,mix(haze,vec3(.975,.582,.408),.56*uTwilight),fogAmt);
        float alpha=1.;
        #ifdef STREAM
          float mouth=smoothstep(-493.,-355.,en.y+19.*(big.b-.5)+9.*(mid.a-.5));
          // The dorsal fin pushes a V-shaped wave along its bearing.
          vec2 offsetFish=eye.xz-uShark.xy;
          if(uSharkStrength>.01 && dot(offsetFish,offsetFish)<1024.){
            vec2 fish=vec2(dot(offsetFish,vec2(uShark.w,-uShark.z)),dot(offsetFish,uShark.zw));
            float trail=-fish.y;
            float ripple=(wave.r+mid.g+chops.b-1.5);
            float crest=abs(abs(fish.x)-(.42+.236*trail+.31*ripple));
            float finWash=exp(-crest*crest*2.)*smoothstep(-1.,1.,trail)*(1.-smoothstep(6.,27.,trail));
            float froth=finWash*(.3+.65*chops.a)+.32*exp(-.21*dot(fish,fish));
            sea=mix(sea,vec3(.81,.94,.985)*(.3+.7*uLightDay),froth*.77*uSharkStrength);
            sea*=1.-.32*uSharkStrength*exp(-dot(fish*vec2(.21,.12),fish*vec2(.21,.12)));
          }
          // Local breaking waves, moving bow wake and persistent surface foam.
          if(uLaunch.w>.0){
            vec2 dv=eye.xz-uLaunch.xy;
            vec2 boat=vec2(dot(dv,vec2(cos(uLaunch.z),-sin(uLaunch.z))),dot(dv,vec2(sin(uLaunch.z),cos(uLaunch.z))));
            float aft=4.-boat.x;
            float crest=abs(abs(boat.y)-1.65-.206*aft+.37*(wave.r-.5));
            float wash=exp(-1.27*crest*crest)*smoothstep(-2.,4.,aft)*(1.-smoothstep(9.,33.,aft));
            wash+=.81*exp(-.24*boat.y*boat.y)*smoothstep(10.,13.,aft)*(1.-smoothstep(14.,34.,aft));
            sea=mix(sea,vec3(.84,.95,.98)*(.22+.78*uLightDay),wash*uLaunch.w*(.25+.62*chops.g));
          }
          for(int hit=0;hit<6;hit++){
            vec4 source=uImpacts[hit];
            if(source.w<=.001)continue;
            vec2 across=eye.xz-source.xy;
            float age=source.z;
            if(dot(across,across)>1681.)continue;
            float dWave=length(across)+1.35*(chops.x-.5)+.81*(wave.r-.5);
            float radius=age*(6.68-.366*age)+.28;
            float behind=radius-dWave;
            float edgeWave=exp(-abs(behind)*1.78);
            float front=smoothstep(-.8,.52,behind);
            float undulation=cos(behind*2.78)*front*exp(-abs(behind)*.66);
            float weight=source.w*(1.-smoothstep(2.,7.,age))*smoothstep(0.,.19,age);
            float eddies=smoothstep(.33,.65,mid.b*.28+chops.g*.42+wave.r*.30);
            float churn=exp(-.376*age)*exp(-dWave*dWave/(19.+24.*age))*front;
            float lace=front*exp(-abs(behind)*.37)*smoothstep(.38,.78,mid.b*.64+chops.a*.36);
            sea+=vec3(.05,.24,.27)*weight*churn;
            float bubbles=(edgeWave*.73+churn*1.62+lace*.68)*(.24+.89*eddies);
            sea*=1.+weight*undulation*.53;
            vec3 bubblesRGB=mix(vec3(.083,.16,.207),vec3(.87,.956,.993),uLightDay);
            sea=mix(sea,bubblesRGB,clamp(weight*bubbles,0.,.94));
          }
          float edge=bankEdge+.057*(big.r-.5)+.044*(mid.b-.5);
          float fringeAA=min(.32,fwidth(edge)*.68);
          alpha*=mouth*(1.-smoothstep(mix(.53,.861,mouth)-fringeAA,1.+fringeAA,edge));
        #endif
        gl_FragColor=vec4(pow(mix(sea,vec3(.095,.195,.291),uAnalysis*.86),vec3(2.2)),alpha);
        #include <colorspace_fragment>
      }`
  });
  const oceanGeo=new THREE.BufferGeometry();
  oceanGeo.setAttribute('position',vertices3);
  oceanGeo.setIndex(seaIndices);
  const water=new THREE.Mesh(oceanGeo,ocean);
  water.frustumCulled=false;
  scene.add(water);

  // The reference river mask is also used for picking. Its visible banks
  // follow the original synthetic channel centreline between samples.
  const path=[];
  for(let i=0;i<=210;i++){
    const y=-490+10.5*i;
    const x=riverAxis(y+10);
    const z=y<-360?Math.max(0,2.1*smoothstep(y,-490,-360)):Math.max(2.1,ground(x,y)+1.47);
    const slope=(riverAxis(y+11)-riverAxis(y+9))*.5;
    const half=(56+3*noise(y*.024,8)+3*noise(y*.054,5)+41*(1-smoothstep(y,-505,-350)))/Math.sqrt(1+slope*slope);
    path.push({x,y,z,dx:half,dy:-slope*half});
  }
  const riverVertices=[],riverIndices=[],riverDepth=[],riverEdge=[];
  path.forEach(({x,y,z,dx,dy},i)=>{
    for (let j=0;j<=6;j++) {
      const f=j/3-1;
      const px=x+f*dx,py=y+f*dy;
      riverVertices.push(px,z+.02,-py);
      riverEdge.push(Math.abs(f));
      const bed=ground(px,py);
      const riverWeight=smoothstep(y,-455,-300);
      riverDepth.push(lerp(-bed,Math.max(2,11-6*f*f),riverWeight));
      if(i && j) {
        const k=i*7+j;
        riverIndices.push(k-8,k-7,k-1,k-1,k-7,k);
      }
    }
  });
  const riverGeo=new THREE.BufferGeometry();
  riverGeo.setAttribute('position',new THREE.Float32BufferAttribute(riverVertices,3));
  riverGeo.setAttribute('riverDepth',new THREE.Float32BufferAttribute(riverDepth,1));
  riverGeo.setAttribute('riverEdge',new THREE.Float32BufferAttribute(riverEdge,1));
  riverGeo.setIndex(riverIndices);
  riverGeo.computeVertexNormals();
  const riverMat=new THREE.ShaderMaterial({
    defines:{STREAM:1},uniforms:{...ocean.uniforms,uImpacts:uniforms.uImpacts,uLaunch:uniforms.uLaunch},fragmentShader:ocean.fragmentShader,
    vertexShader:`
      attribute float riverDepth,riverEdge;
      varying float bankEdge;
      varying vec3 eye;
      varying float depth;
      void main(){
        depth=riverDepth;
        bankEdge=riverEdge;
        eye=position;
        gl_Position=projectionMatrix*viewMatrix*vec4(eye,1.);
      }`
  });
  const river=new THREE.Mesh(riverGeo,riverMat);
  riverMat.transparent=true;
  riverMat.depthWrite=false;
  river.renderOrder=1;
  river.receiveShadow=true;
  scene.add(river);

  const sky=new THREE.Mesh(new THREE.SphereGeometry(19000,30,18), new THREE.ShaderMaterial({
    side:THREE.BackSide,depthWrite:false,uniforms:{...illumination,uNoise:uniforms.uNoise,uCloudCover:uniforms.uCloudCover},
    vertexShader:`
      varying vec3 direction;
      void main(){
        direction=position;
        gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);
        gl_Position.z=gl_Position.w;
      }`,
    fragmentShader:`
      uniform sampler2D uNoise;
      uniform float uLightDay,uTwilight,uLights;
      uniform vec3 uSolarDir,uSkyTint;
      uniform float uCloudCover;
      varying vec3 direction;
      void main(){
        vec3 d=normalize(direction);
        vec3 blue=mix(vec3(.669,.805,.915),vec3(.106,.362,.721),pow(smoothstep(.0,.76,d.y),.55));
        vec2 uv=d.xz/max(.015,d.y+.019);
        float cloud=texture2D(uNoise,uv*.009).r*.54+texture2D(uNoise,uv*.018).r*.26+
          texture2D(uNoise,uv*.036).a*.14+texture2D(uNoise,uv*.073).g*.06;
        vec3 vapour=mix(vec3(.635,.713,.794),vec3(1.,.997,.967),smoothstep(.52,.73,cloud));
        blue=mix(blue,vapour,smoothstep(.53,.69,cloud)*smoothstep(.0,.18,d.y)*.88);
        vec3 overcast=mix(vec3(.58,.67,.736),vec3(.27,.35,.436)+.33*cloud,smoothstep(.0,.34,d.y));
        float sunView=clamp(dot(d,uSolarDir),-1.,1.);
        float glow=max(sunView,.0);
        float horizon=1.-smoothstep(.0,.46,d.y);
        float clear=(1.-uCloudCover)*(1.-smoothstep(.57,.75,cloud)*.84);
        vec3 night=mix(vec3(.009,.024,.078),vec3(.077,.145,.246),horizon);
        // Stable star positions, independent of camera and elapsed time.
        vec2 cell=d.xz/(1.+max(0.,d.y))*440.;
        float star=fract(sin(dot(floor(cell),vec2(12.9898,78.233)))*43758.5453);
        night+=step(.9965,star)*(.27+.39*fract(star*320.))*clear*
               (1.-smoothstep(.025,.32,length(fract(cell)-.5)))*(1.-horizon);
        float moon=max(-sunView,.0);
        night+=vec3(.63,.77,1.)*clear*(.096*pow(moon,90.)+.91*smoothstep(.999945,.999971,moon));
        vec3 skyColor=mix(night,mix(blue,overcast,uCloudCover),uLightDay);
        vec3 sunset=mix(vec3(.23,.16,.357),vec3(.98,.469,.262),horizon);
        skyColor=mix(skyColor,sunset,uTwilight*(.43+.35*glow));
        skyColor+=uSkyTint*clear*(.29*pow(glow,15.)+.55*pow(glow,240.)+
                   1.7*smoothstep(.999928,.999966,glow))*smoothstep(-.065,.036,uSolarDir.y);
        gl_FragColor=vec4(pow(skyColor,vec3(2.2)),1.);
        #include <colorspace_fragment>
      }`
  }));
  sky.frustumCulled=false;
  sky.renderOrder=-100;
  scene.add(sky);
  // Small banks of sea clouds are sampled along the viewing ray inside
  // each volume. They stay anchored to the outer ridges during orbit.
  const cloudMaterial=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{...illumination,uNoise:uniforms.uNoise,uAnalysis:analysis},
    vertexShader:`
      varying vec3 point,ray;
      varying float phase;
      void main(){
        point=position;
        vec3 centre=instanceMatrix[3].xyz;
        vec3 size=vec3(instanceMatrix[0].x,instanceMatrix[1].y,instanceMatrix[2].z);
        vec3 p=centre+position*size;
        ray=(p-cameraPosition)/size;
        phase=centre.x*.81;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`
      uniform sampler2D uNoise;
      uniform float uLightDay,uTwilight,uLights;
      uniform vec3 uSolarDir,uSkyTint;
      uniform float uAnalysis;
      varying vec3 point,ray;
      varying float phase;
      float volume(vec3 p){
        vec3 f=fract(p);
        f=f*f*(3.-2.*f);
        vec3 u=floor(p);
        vec2 uv=(u.xy+f.xy+vec2(37.,17.)*u.z+phase+.5)/256.;
        // These marching samples are separated by a fixed distance in
        // local box space. Disable screen derivatives across divergent rays.
        return mix(texture2D(uNoise,uv,-10.).r,texture2D(uNoise,uv+vec2(37.,17.)/256.,-10.).r,f.z);
      }
      void main(){
        vec3 d=normalize(ray);
        vec3 color=vec3(0.);
        float density=0.;
        for(int i=0;i<16;i++){
          vec3 p=point+d*(float(i)+.45)*.074;
          if(max(max(abs(p.x),abs(p.y)),abs(p.z))>.5)break;
          float n=.63*volume(p*vec3(8.,3.4,6.))+.26*volume(p*18.)+.11*volume(p*38.);
          float cloud=.307+.71*(n-.45)-length(p*vec3(.84,1.093,.97));
          float taper=1.-smoothstep(.357,.493,max(max(abs(p.x),abs(p.y)),abs(p.z)));
          float a=clamp(cloud*3.72,0.,1.)*(1.-density)*taper;
          float glow=.5*dot(p,uSolarDir)+.55*p.y+.34*(n-.5);
          color+=a*mix(vec3(.235,.368,.515),vec3(1.14,1.135,1.105),smoothstep(-.19,.208,glow));
          density+=a;
        }
        // High, distant puffs pick up more of the same blue horizon haze.
        float cameraRange=1./gl_FragCoord.w;
        color*=mix(vec3(.009,.021,.054),vec3(1.),uLightDay)*uSkyTint;
        color=mix(color,vec3(.405,.627,.83)*density,.38*smoothstep(3300.,9900.,cameraRange)*uLightDay);
        gl_FragColor=vec4(color/max(.01,density),density*.75*(1.-uAnalysis)*smoothstep(850.,2250.,cameraRange));
        #include <colorspace_fragment>
      }`
  });
  const banks=[
    [-1490,2150,471,686],[-990,3490,510,317],[2110,2940,550,590],
    [-1629,2185,511,385],[-1340,2145,435,291],[1950,2975,503,341],
    [2265,2885,510,257],[-3003,-1580,364,310],[-2817,-1654,325,236],
    [1890,2210,415,280],[2870,1470,440,522],[3530,-1820,512,340],
    [44,-3100,452,280],[-2890,-1600,324,420],[-2220,1849,405,651],
    [-1762,3420,631,763],[-1970,3384,618,534],[2713,3360,744,963],[3186,3289,727,685],
    [-3735,1850,534,884],[-3927,1883,514,517],[700,4350,734,842],[397,4424,736,435],
    [4635,993,342,744],[4865,953,335,487],[2580,-2608,362,604],
    [-3440,4160,590,1140],[-3160,4180,657,510],[-2730,4230,575,338],
    [-3250,135,395,344],[-3110,158,414,242],[-3600,540,423,177],
    [4075,-635,524,495],[4250,-672,580,275]
  ];
  const clouds=new THREE.InstancedMesh(new THREE.BoxGeometry(),cloudMaterial,banks.length);
  banks.forEach(([x,y,h,w],i)=>{
    const m=new THREE.Matrix4().makeScale(w,w*(.236+.092*Math.sin(x)),w*(.65+.18*Math.cos(y)));
    clouds.setMatrixAt(i,m.setPosition(x,h,-y));
  });
  scene.add(clouds);
  return {ground,cellIndex,paint,paintDistricts,core,landMesh,river,uniforms,noise,riverAxis,water,clouds,shadowDirection};
}
