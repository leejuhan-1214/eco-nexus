// Crossing times use the same real-time clock as the vehicles. All road
// coordinates are metres east, north, up; only instance poses use Three axes.
function createPedestrians(effects,graph,traffic) {
  const group=new THREE.Group();
  group.name='Pedestrians and walk signals';
  effects.add(group);
  const {nodes,edges}=graph;
  const sites=[], byNode=new Map();
  let seed=84237;
  function rand(){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
  }
  const shirts=['#a43739','#22628d','#e4b44b','#497263','#f2e8d5','#253244',
    '#65719a','#dcc1ae','#e3986d','#4a8398','#dce2e5','#8e5f77'].map(c=>new THREE.Color(c));
  const skin=['#ecb88f','#d4946d','#c0835a','#efc3a7','#865239'].map(c=>new THREE.Color(c));
  const pants=['#202c41','#354a65','#2c3639','#94745b','#484653','#b3aa91'].map(c=>new THREE.Color(c));
  const pick=colors=>colors[Math.floor(rand()*colors.length)];
  const stats={visible:0,walking:0,waiting:0,crossing:0,crossed:0,open:0};

  // Use the same approach width and 0.7–3.1 m crosswalk band as roads.js.
  // Avoid narrow shoulders, rails, ramps and skewed intersection corners.
  function approach(index,other,edge) {
    const n=nodes[index], b=nodes[other];
    if(n.arms.length<3 || n.radius<6 || edge.width<8 || edge.bridge ||
        n.overChannel || n.z-n.base>1.45 || b.z-b.base>1.45) return;
    const slope=(b.z-n.z)/edge.len;
    if(Math.abs(slope)>.067 || edge.len<n.radius+9)return;
    const dx=(b.x-n.x)/edge.len,dy=(b.y-n.y)/edge.len;
    for(const id of n.arms){
      if(id===other)continue;
      const a=nodes[id],x=a.x-n.x,y=a.y-n.y;
      if((dx*x+dy*y)/Math.hypot(x,y)>.157)return;
    }
    let site=byNode.get(index);
    if(!site){
      const focus=Math.abs(n.x-410)<1 && Math.abs(n.y-270)<1;
      site={index,n,focus,phase:0,timer:focus?4.5:7+rand()*49,walkers:[],arms:[]};
      byNode.set(index,site);
      sites.push(site);
    }
    const r=edge.width*.5, curb=r+(edge.width>=12?.88:.7);
    const arm={n,dx,dy,slope,r,curb,center:n.radius+1.9};
    site.arms.push(arm);
    for(const side of [-1,1]){
      const limit=edge.len-arm.center-1.5;
      const distance=Math.min(limit,site.focus?1.4+rand()*3:rand()*limit);
      site.walkers.push({arm,side,track:side,limit,distance,stage:0,
        speed:1.21+rand()*.39,scale:.913+rand()*.153,heading:0,
        step:rand()*6.28,stride:0,shirt:pick(shirts),skin:pick(skin),
        pants:pick(pants),style:rand(),across:0,dx:0,dy:0,x:0,y:0,z:0});
    }
  }
  for(const edge of edges) {
    approach(edge.a,edge.b,edge);
    approach(edge.b,edge.a,edge);
  }
  sites.sort((a,b)=>Number(b.focus)-Number(a.focus));

  // Rings form a single articulated mesh. Each part carries a joint number,
  // left/right side and surface code so the GPU can pose the entire crowd
  // in one draw without allocating a skeleton for each individual.
  function model(signal) {
    const positions=[],joints=[],indices=[];
    function shape(bone,side,kind,x,z,rows,segments=8) {
      let base=positions.length/3;
      for(let j=0;j<rows.length;j++){
        const [y,a,b,forward=0]=rows[j];
        for(let i=0;i<segments;i++){
          const t=i*Math.PI*2/segments;
          positions.push(x+forward+a*Math.cos(t),y,z+b*Math.sin(t));
          joints.push(bone,side,kind);
          if(j){
            const p=base+i,q=base+(i+1)%segments;
            indices.push(p-segments,p,q,q,q-segments,p-segments);
          }
        }
        base+=segments;
      }
      for(const k of [base-segments,base-segments*rows.length]){
        for(let i=2;i<segments;i++){
          if(k===base-segments)indices.push(k,k+i,k+i-1);
          else indices.push(k,k+i-1,k+i);
        }
      }
    }
    if(signal){
      shape(0,0,7,0,0,[[.01,.052,.052],[2.23,.052,.052]],6);
      shape(0,0,8,0,0,[[1.81,.18,.27],[2.58,.18,.27]],8);
      for(const s of [-1,1]){
        const y=s===1?2.35:2.027;
        shape(0,0,s===1?9:10,.159,0,[[y-.116,.041,.054],[y,.065,.132],[y+.116,.041,.054]],8);
      }
    } else {
      shape(0,0,1,0,0,[[.785,.095,.153],[.911,.128,.178],[1.018,.102,.143]]);
      shape(0,0,0,0,0,[[.937,.134,.178],[1.082,.123,.16],[1.307,.143,.181],
        [1.407,.112,.208],[1.47,.085,.102]],10);
      shape(0,0,2,0,0,[[1.43,.068,.069],[1.56,.06,.071]]);
      shape(0,0,2,.016,0,[[1.505,.055,.061,.022],[1.565,.113,.086,.011],
        [1.671,.112,.097],[1.736,.075,.072]],10);
      shape(0,0,3,-.006,0,[[1.583,.079,.093,-.034],[1.662,.134,.104],
        [1.736,.102,.091],[1.762,.048,.046]],10);
      shape(0,0,4,-.146,0,[[1.02,.063,.114],[1.11,.102,.144],[1.33,.088,.132],[1.39,.039,.089]]);
      for(const s of [-1,1]){
        shape(1,s,1,0,s*.091,[[.462,.065,.062],[.753,.091,.079],[.90,.092,.085]],7);
        shape(2,s,1,0,s*.091,[[.089,.049,.056],[.336,.065,.061],[.51,.067,.066]],7);
        shape(3,s,5,.049,s*.091,[[.012,.132,.058],[.051,.14,.064],[.092,.097,.059,-.023],[.123,.056,.048,-.05]],8);
        shape(3,s,6,.05,s*.091,[[.011,.14,.063],[.033,.143,.065]],8);
        shape(4,s,0,0,s*.209,[[1.081,.05,.046],[1.342,.067,.069],[1.412,.046,.041]],7);
        shape(5,s,0,0,s*.209,[[.845,.041,.042],[1.02,.055,.048],[1.109,.048,.045]],7);
        shape(5,s,2,0,s*.209,[[.736,.031,.026],[.798,.048,.036],[.857,.039,.033]],6);
      }
    }
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    geo.setAttribute('joint',new THREE.Float32BufferAttribute(joints,3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }
  const capacity=160;
  const material=new THREE.ShaderMaterial({
    vertexShader:`
      attribute vec3 joint;
      attribute vec4 gait;
      attribute vec3 skinTone, cloth;
      varying vec3 shade;
      mat2 turn(float a){
        float c=cos(a),s=sin(a);
        return mat2(c,s,-s,c);
      }
      void main(){
        vec3 p=position, normalLocal=normal;
        float bone=joint.x,side=joint.y,id=joint.z;
        float swing=sin(gait.x)*side*gait.y;
        float hip=.411*swing;
        float knee=-.075-.52*max(0.,cos(gait.x)*side)*gait.y;
        float shoulder=-.366*swing;
        float elbow=.218+.13*gait.y;
        if(bone>0. && bone<4.){
          if(bone==3.) {
            mat2 rot=turn(-hip-knee+.10*swing);
            p.xy=rot*(p.xy-vec2(0.,.092))+vec2(0.,.092);
            normalLocal.xy=rot*normalLocal.xy;
          }
          if(bone>=2.) {
            mat2 rot=turn(knee);
            p.xy=rot*(p.xy-vec2(0.,.482))+vec2(0.,.482);
            normalLocal.xy=rot*normalLocal.xy;
          }
          mat2 rot=turn(hip);
          p.xy=rot*(p.xy-vec2(0.,.878))+vec2(0.,.878);
          normalLocal.xy=rot*normalLocal.xy;
        }
        if(bone>=4.) {
          if(bone==5.) {
            mat2 rot=turn(elbow);
            p.xy=rot*(p.xy-vec2(0.,1.092))+vec2(0.,1.092);
            normalLocal.xy=rot*normalLocal.xy;
          }
          mat2 rot=turn(shoulder);
          p.xy=rot*(p.xy-vec2(0.,1.369))+vec2(0.,1.369);
          normalLocal.xy=rot*normalLocal.xy;
        }
        if(id==4. && gait.z<.62)p=vec3(0.,1.22,0.);
        if(id<7.) p.y+=gait.y*(.023*cos(2.*gait.x)-.025)+.008;
        vec3 n=normalize(mat3(instanceMatrix)*normalLocal);
        vec3 c=instanceColor;
        if(id==1.)c=cloth;
        if(id==2.)c=skinTone;
        if(id==3.)c=mix(vec3(.014,.011,.009),vec3(.174,.089,.035),gait.z*gait.z);
        if(id==4.||id==8.)c=vec3(.019,.033,.041);
        if(id==5.)c=gait.z<.34 ? vec3(.65,.70,.68):vec3(.047,.041,.035);
        if(id==6.)c=vec3(.51,.55,.563);
        if(id==7.)c=vec3(.147,.165,.177);
        shade=c*(.54+.22*n.y+.6*max(0.,dot(n,normalize(vec3(-.74,.84,-.24)))));
        if(id==9.)shade=gait.w>.5 ? vec3(.012):vec3(1.4,.024,.012);
        if(id==10.)shade=gait.w>.5 ? vec3(.022,1.53,.354):vec3(.012);
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(p,1.);
      }
    `,
    fragmentShader:`
      varying vec3 shade;
      void main(){
        gl_FragColor=vec4(shade,1.);
        #include <colorspace_fragment>
      }
    `
  });
  function batch(name,geometry) {
    const mesh=new THREE.InstancedMesh(geometry,material,capacity);
    mesh.name=name;
    mesh.frustumCulled=false;
    mesh.count=0;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.setColorAt(0,shirts[0]);
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    for(const [key,size] of [['gait',4],['skinTone',3],['cloth',3]]){
      const a=new THREE.InstancedBufferAttribute(new Float32Array(capacity*size),size);
      geometry.setAttribute(key,a.setUsage(THREE.DynamicDrawUsage));
    }
    group.add(mesh);
    return mesh;
  }
  const walkers=batch('Sidewalk pedestrians',model(false));
  const signals=batch('Pedestrian lights',model(true));
  const matrix=new THREE.Matrix4(),vp=new THREE.Matrix4(),point=new THREE.Vector3();
  const frustum=new THREE.Frustum();
  function pose(mesh,x,y,z,dx,dy,k,p,on){
    if(mesh.count===capacity)return;
    const i=mesh.count++;
    matrix.set(k*dx,0,k*dy,x, 0,k,0,z, -k*dy,0,k*dx,-y, 0,0,0,1);
    mesh.setMatrixAt(i,matrix);
    const a=mesh.geometry.attributes;
    if (p){
      mesh.setColorAt(i,p.shirt);
      a.gait.setXYZW(i,p.step,p.stride,p.style,0);
      a.skinTone.setXYZ(i,p.skin.r,p.skin.g,p.skin.b);
      a.cloth.setXYZ(i,p.pants.r,p.pants.g,p.pants.b);
    } else a.gait.setXYZW(i,0,0,0,on ? 1 : 0);
  }

  // Check both curbs and the road surface. During a flood, anyone already
  // on the crossing finishes clearing it before traffic is released.
  function flooded(arm,depth){
    if(!depth)return false;
    const {n,dx,dy,center,curb}=arm;
    for(const f of [-1,-.5,0,.5,1]){
      const x=n.x+dx*center-dy*curb*f, y=n.y+dy*center+dx*curb*f;
      if(x>=0 && x<640 && y>=0 && y<640 &&
          depth[Math.floor(x/20)+32*Math.floor(y/20)]>=.05)return true;
    }
    return false;
  }
  function walk(p,dt) {
    const {n,dx,dy,slope,curb,r,center}=p.arm;
    const travel=p.speed*dt;
    let moving=false;
    // 0 approach, 1 wait at curb, 2 cross, 3 continue along sidewalk.
    if(p.stage===0){
      p.distance=Math.max(0,p.distance-travel);
      if(p.distance===0)p.stage=1;
      moving=true;
    } else if(p.stage===2){
      p.across+=travel;
      if(p.across>=curb*2) {
        p.stage=3;
        p.side=-p.side;
        p.across=0;
        stats.crossed++;
      }
      moving=true;
    } else if(p.stage===3){
      p.distance=Math.min(p.limit,p.distance+travel);
      if(p.distance>=p.limit)p.stage=0;
      moving=true;
    }
    const along=center+p.distance+p.track*.431;
    const off=p.side*(curb-p.across);
    const onKerb=THREE.MathUtils.smoothstep(Math.abs(off)-r,-.095,.193);
    p.x=n.x+dx*along-dy*off;
    p.y=n.y+dy*along+dx*off;
    p.z=n.z+slope*along+.112*onKerb+.017;
    const target=p.stage===2 || p.stage===1 ? Math.atan2(-p.side*dx,p.side*dy):
      Math.atan2(dy,dx)+(p.stage===0?Math.PI:0);
    if(!p.posed){p.heading=target;p.posed=true;}
    const delta=target-p.heading;
    p.heading+=THREE.MathUtils.clamp(Math.atan2(Math.sin(delta),Math.cos(delta)),-7*dt,7*dt);
    p.dx=Math.cos(p.heading);
    p.dy=Math.sin(p.heading);
    if(moving)p.step=(p.step+travel*4.53)%(2*Math.PI);
    p.stride=THREE.MathUtils.clamp(p.stride+(moving?dt:-dt)*6,0,1);
  }

  function release(site){
    traffic.setCrossing(site.index,0);
    site.phase=0;
    site.timer=42+rand()*24;
  }
  function control(site,dt,near) {
    site.timer-=dt;
    if(site.phase===0) {
      if(near && site.timer<=0 && site.walkers.some(p=>p.stage===1 && !p.arm.wet)) {
        site.phase=1;
        site.timer=1.65;
        traffic.setCrossing(site.index,1);
      }
    } else if(site.phase===1 && site.timer<=0) {
      site.phase=2;
      site.timer=.62;
      traffic.setCrossing(site.index,2);
    } else if(site.phase===2 && site.timer<=0) {
      if(traffic.isClear(site.index)){
        let count=0;
        for(const p of site.walkers){
          if(p.stage===1 && !p.arm.wet){p.stage=2;count++;}
        }
        if(count){
          site.phase=3;
          site.timer=0;
        } else release(site);
      } else if(site.timer < -8) release(site);
    } else if(site.phase===3 && !site.walkers.some(p=>p.stage===2)) {
      site.phase=4;
      site.timer=.55;
    } else if(site.phase===4 && site.timer<=0) release(site);
  }

  function animate(dt,camera,budget=false,depth=null) {
    dt=THREE.MathUtils.clamp(dt||0,0,.25);
    if(camera?.isCamera){
      camera.updateMatrixWorld();
      vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(vp);
      for(const p of frustum.planes)p.constant+=2;
    }
    walkers.count=signals.count=0;
    stats.visible=stats.walking=stats.waiting=stats.crossing=stats.open=0;
    const range=budget?106:188;
    for(const site of sites) {
      const n=site.n;
      const near=camera?.position ?
        point.set(n.x,n.z,-n.y).distanceToSquared(camera.position)<(range+20)**2 : site.focus;
      if(!near&&!site.phase)continue;
      for(const arm of site.arms)arm.wet=flooded(arm,depth);
      if(dt)control(site,dt,near);
      if(site.phase===3)stats.open++;
      for(const p of site.walkers) {
        walk(p,dt);
        if(p.stage===2)stats.crossing++;
        if(!near)continue;
        point.set(p.x,p.z+.84,-p.y);
        if(camera?.position && point.distanceToSquared(camera.position)>range**2)continue;
        if(camera?.isCamera && !frustum.containsPoint(point))continue;
        if(p.stage===1)stats.waiting++;
        else stats.walking++;
        pose(walkers,p.x,p.y,p.z,p.dx,p.dy,p.scale,p,false);
      }
      if(!near)continue;
      for(const arm of site.arms){
        const {dx,dy,slope,center,r}=arm;
        for(const s of [-1,1]){
          const along=center+1.24,off=s*(r+.364);
          const x=n.x+dx*along-dy*off,y=n.y+dy*along+dx*off,z=n.z+slope*along+.112;
          point.set(x,z+1.31,-y);
          if(camera?.isCamera && !frustum.containsPoint(point))continue;
          pose(signals,x,y,z,s*dy,-s*dx,1,null,site.phase===3&&!arm.wet);
        }
      }
    }
    stats.visible=walkers.count;
    for(const mesh of [walkers,signals]){
      mesh.visible=mesh.count>0;
      if(!mesh.visible)continue;
      mesh.instanceMatrix.needsUpdate=true;
      mesh.instanceColor.needsUpdate=true;
      const a=mesh.geometry.attributes;
      a.gait.needsUpdate=true;
      if(mesh===walkers)a.cloth.needsUpdate=a.skinTone.needsUpdate=true;
    }
  }
  return {group,animate,stats};
}
