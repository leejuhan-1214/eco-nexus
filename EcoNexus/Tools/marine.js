// Hull coordinates: local +X points forward. Route lengths and travel
// speeds are in metres and seconds. Bathymetry is tested before launching.
function createMarine(effects,coast,graph){
  const group=new THREE.Group();group.name='Coastal traffic';effects.add(group);
  const tau=2*Math.PI, pi=Math.PI;
  const paths=[],fleet=[];
  const piers=graph.spans.flatMap(span=>span.path.map(i=>graph.nodes[i]));
  const clear=(x,y,d)=>coast.ground(x,y)<-d&&!piers.some(p=>Math.abs(p.x-x)<27&&Math.abs(p.y-y)<27);
  function route(x,y,a,b,turn,depth){
    const cos=Math.cos(turn),sin=Math.sin(turn);
    const path=[],length=[0];let total=0;
    for(let k=0;k<=256;k++){
      const t=tau*k/256;
      const u=a*Math.cos(t),v=b*Math.sin(t);
      const p={x:x+u*cos-v*sin,y:y+v*cos+u*sin};
      if(!clear(p.x,p.y,depth))return null;
      if(k){total+=Math.hypot(p.x-path[k-1].x,p.y-path[k-1].y); length.push(total);}
      path.push(p);
    }
    const sample=(distance,sign)=>{
      let d=((distance*sign)%total+total)%total,lo=0,hi=256;
      while(hi>lo+1){const m=lo+hi>>1;if(length[m]>d)hi=m;else lo=m;}
      const r=(d-length[lo])/(length[hi]-length[lo]);
      const p=path[lo],q=path[hi],t=(lo+r)*tau/256,dx=-a*Math.sin(t)*sign,dy=b*Math.cos(t)*sign;
      return {x:p.x+(q.x-p.x)*r,y:p.y+(q.y-p.y)*r,angle:Math.atan2(dy,dx)+turn};
    };
    paths.push({x,y,a,b});return {sample,total};
  }
  function vessel(kind){
    const vertices=[],colors=[],normals=[];
    const col=new THREE.Color(),u=new THREE.Vector3(),v=new THREE.Vector3();
    function tri(a,b,c,tint){
      col.set(tint);
      u.fromArray(b).sub(v.fromArray(a));
      v.fromArray(c).sub(new THREE.Vector3(...a));u.cross(v).normalize();
      for(const p of [a,b,c]){
        vertices.push(...p);colors.push(col.r,col.g,col.b);normals.push(u.x,u.y,u.z);
      }
    }
    function quad(a,b,c,d,tint){tri(a,b,c,tint);tri(c,d,a,tint);}
    function slab(x,y,z,l,h,w,color){
      const points=[];
      for(let i=0;i<8;i++)points.push([x+(i&1?.5:-.5)*l,y+(i&2?.5:-.5)*h,z+(i&4?.5:-.5)*w]);
      for(const f of [[0,2,3,1],[4,5,7,6],[2,6,7,3],[0,1,5,4],[1,3,7,5],[0,4,6,2]])
        quad(...f.map(i=>points[i]),color);
    }
    const ferry=kind===0,freight=kind===1,sail=kind===3;
    const beam=freight?.166:ferry?.209:.267;
    const white=0xeff3ec,steel=0xa7b2bc,glass=0x16394e,ink=0x233442;
    const hull=freight?0x253343:ferry?0x124d6c:sail?0x164063:0xf4eee0;
    const deck=freight?.072:.056;
    const ribs=[[-.5,.85],[-.39,.99],[.17,1],[.32,.87],[.44,.47],[.50,.035]];
    function rib(i,side,ratio,h){
      const [x,w]=ribs[i];return [x,h+Math.max(0,x-.28)*.058,w*side*beam*ratio*.5];
    }
    for(let i=1;i<ribs.length;i++){
      for(const side of [-1,1]){
        const bands=[[-.05,.61,0xaa3e27],[.007,.9,hull],[deck*.76,.99,ferry?0xe89f34:white],[deck,1]];
        for(let j=0;j<3;j++){
          const [h,r,c]=bands[j],[top,w]=bands[j+1];
          quad(rib(i-1,side,r,h),rib(i,side,r,h),rib(i,side,w,top),rib(i-1,side,w,top),c);
        }
      }
      quad(rib(i-1,-1,1,deck),rib(i-1,1,1,deck),rib(i,1,1,deck),rib(i,-1,1,deck),freight?0x795e52:0xd6c9af);
    }
    slab(-.497,.012,0,.007,.08,beam*.84,hull);
    if(freight){
      const paint=[0x963d31,0xa86b42,0xc75b32,0x275777,0x4b736c,0xc2c6c3];
      for(let i=0;i<8;i++)for(let j=0;j<4;j++){
        const h=.034*(2+((i+j*3)%4>1?1:0));
        slab(-.276+i*.087,deck+h*.5,(j-1.5)*.036,.082,h,.034,paint[(3*i+j*7)%6]);
      }
      slab(-.402,.15,0,.122,.17,.113,white);slab(-.40,.218,0,.134,.021,.14,glass);
      slab(-.4,.241,0,.14,.015,.142,white);slab(-.462,.237,0,.039,.096,.06,0xa1422a);
    }else{
      const length=ferry?.671:.47,levels=ferry?2:1;
      for(let i=0;i<levels;i++){
        const y=deck+i*.074;
        slab(-.054,y+.033,0,length,.064,beam*.78,white);
        slab(-.053,y+.05,0,length+.006,.028,beam*.801,glass);
        slab(-.054,y+.069,0,length+.033,.009,beam*.9,white);
        for(let k=0;k<10;k++)slab(-.054+length*(k/9-.5),y+.05,0,.006,.031,beam*.808,white);
      }
      if(ferry){
        slab(.15,.218,0,.178,.042,.144,white);
        slab(.15,.235,0,.187,.026,.147,glass);
        slab(.15,.251,0,.2,.006,.157,white);
        for(let side of [-1,1]){
          for(let k=0;k<4;k++)slab(-.302+k*.073,.217,.068*side,.058,.029,.025,0xeb742c);
          slab(-.193,.257,.035*side,.046,.115,.035,0x164d6a);
          slab(-.193,.309,.035*side,.047,.022,.036,0xe8a636);
        }
      }
    }
    const mh=sail?1.13:ferry?.36:.285;
    slab(.04,mh*.5+.045,0,.006,mh-.06,.006,steel);
    slab(.04,mh-.023,0,.009,.006,.071,ink);
    if(sail){
      tri([.04,1.13,0],[.04,.178,0],[-.421,.205,.137],white);
      tri([.064,.986,0],[.406,.128,0],[.063,.201,0],0xc7dbe1);
    }
    if(ferry){
      // Boarding doors, passenger rails, vents and two rescue craft.
      for(const sign of [-1,1]){
        for(let j=0;j<12;j++){
          const x=-.348+j*.052;
          slab(x,.080,.083*sign,.028,.013,.002,glass);
          slab(x,.216,.087*sign,.002,.023,.002,steel);
        }
        slab(-.06,.226,.087*sign,.585,.003,.002,white);
        for(const x of [-.272,.129]){
          slab(x,.089,.085*sign,.032,.06,.003,0xb5c1bd);
          slab(x,.096,.087*sign,.017,.02,.003,glass);
        }
        slab(-.125,.164,.102*sign,.128,.028,.031,0xd85b1a);
        slab(-.125,.179,.102*sign,.109,.009,.027,white);
        for(let j=0;j<6;j++)slab(.081+j*.026,.234,.075*sign,.003,.026,.002,white);
        slab(.148,.256,.073*sign,.009,.009,.009,sign===1?0x36db9b:0xff4e38);
      }
      for(let i=0;i<5;i++){
        slab(-.193,.286-i*.005,0,.048,.002,.105,ink);
      }
      slab(.038,.315,0,.053,.004,.006,steel);
      slab(.039,.357,0,.011,.014,.011,white);
    }
    if(ferry||freight)for(const sign of [-1,1]){
      for(let i=0;i<15;i++)slab(-.487+i*.053,deck+.021,sign*beam*.452,.003,.042,.003,steel);
      slab(-.117,deck+.041,sign*beam*.452,.745,.003,.003,white);
    }
    const geometry=new THREE.BufferGeometry();
    for(const [key,values] of Object.entries({position:vertices,normal:normals,color:colors}))
      geometry.setAttribute(key,new THREE.Float32BufferAttribute(values,3));
    return geometry;
  }
  function add(path,kind,size,speed,phase,dir=1){
    if(!path)return;
    fleet.push({path,kind,size,speed,phase:path.total*phase,dir});
  }
  const ferryRoute=route(-158,-749,505,114,.008,2.1);
  add(ferryRoute,0,36,8.1,.114);add(ferryRoute,0,33,8.1,.614);
  const shuttle=route(-155,-749,362,56,.002,1.5);
  for(let i=0;i<4;i++)add(shuttle,2,12,10.3,i/4,-1);
  let seed=317;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  // Reject a route if any sample grazes a pier, another route or a shoal.
  for(let i=0;i<620&&paths.length<36;i++){
    const x=-5120+random()*10520,y=random()*5120-3370;
    const large=i%4===0, a=large?420:176+random()*133,b=large?165:72+random()*74;
    if(Math.hypot(x,y)>=5560||paths.some(p=>Math.hypot(x-p.x,y-p.y)<a+p.a+45))continue;
    const way=route(x,y,a,b,random()*pi,large?6:2.3);
    if(!way)continue;
    const count=large?2:3;
    for(let j=0;j<count;j++)add(way,large&&j===0?1:j===1?3:2,large&&j===0?62:12+random()*7,large?6.8:4.7,j/count);
  }
  const mat=new THREE.MeshStandardMaterial({side:THREE.DoubleSide,vertexColors:true,roughness:.54,metalness:.1});
  const batches=[0,1,2,3].map(i=>{
    const obj=new THREE.InstancedMesh(vessel(i),mat,fleet.length);
    obj.frustumCulled=false;group.add(obj);return obj;
  });
  const light=new THREE.HemisphereLight(0xf9fcff,0x7396aa,1.9),sun=new THREE.DirectionalLight(0xffeed9,2.1);
  sun.position.set(-800,940,400);group.add(light,sun);
  // The outer vertices describe the wake envelope. Two narrow foam
  // ribbons and propeller wash are resolved inside it by a single draw.
  const geom=new THREE.BufferGeometry(),steps=23,verts=fleet.length*steps*2;
  const pos=new THREE.BufferAttribute(new Float32Array(verts*3),3);
  const trail=new THREE.BufferAttribute(new Float32Array(verts*3),3);
  const indices=[];
  for(let n=0;n<fleet.length;n++){
    const ship=fleet[n];
    const drive=[.91,.67,1,.12][ship.kind];
    for(let j=0;j<steps;j++){
      const i=2*(n*steps+j),age=j/(steps-1);
      trail.setXYZ(i,-1,age,drive);
      trail.setXYZ(i+1,1,age,drive);
      if(j)indices.push(i-2,i-1,i,i-1,i+1,i);
    }
  }
  geom.setAttribute('position',pos);geom.setAttribute('trail',trail);geom.setIndex(indices);
  const clock={value:0},wake=new THREE.Mesh(geom,new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,side:THREE.DoubleSide,
    uniforms:{clock,waves:coast.uniforms.uNoise,uLightDay:coast.uniforms.uLightDay,uAnalysis:coast.uniforms.uAnalysis},
    vertexShader:`attribute vec3 trail;varying vec3 track; varying vec2 uvW;
      void main(){uvW=position.xz;track=trail;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
    fragmentShader:`uniform sampler2D waves;uniform float clock,uLightDay,uAnalysis;varying vec2 uvW;varying vec3 track;
      void main(){
        vec4 foam=texture2D(waves,uvW*.027+vec2(clock*.027,0.));
        vec4 swirl=texture2D(waves,uvW*.006-vec2(.008,.004)*clock);
        float age=track.y;
        float aa=min(.7,fwidth(track.x));
        float distanceToWake=abs(track.x+.23*(swirl.g-.5)+.107*(foam.a-.5));
        float width=.099+.087*age;
        float sides=1.-smoothstep(.036,width+aa,abs(distanceToWake-.708));
        float center=1.-smoothstep(.02,.44+aa,distanceToWake);
        float mixing=smoothstep(.06,.87,.46*swirl.r+.54*foam.x);
        float thrust=track.z*center*(.17+.77*mixing);
        float crest=sides*(.17+.79*mixing)*(.31+.69*track.z);
        float fade=smoothstep(.0,.07,age)*(1.-smoothstep(.14,1.,age));
        float density=max(crest,thrust)*fade*(1.-smoothstep(.82,1.,abs(track.x)));
        vec3 white=mix(vec3(.022,.061,.1),vec3(.815,.944,.972),uLightDay);
        gl_FragColor=vec4(white,density*(1.-uAnalysis));
        #include <colorspace_fragment>
      }`
  }));
  wake.frustumCulled=false;wake.renderOrder=2;group.add(wake);
  const transform=new THREE.Object3D();let leader;
  function animate(time){
    clock.value=time;
    batches.forEach(b=>b.count=0);
    for(let n=0;n<fleet.length;n++){
      const {path,kind,size,speed,phase,dir}=fleet[n];
      const d=phase+time*speed;
      const p=path.sample(d,dir),z=.136*Math.sin(p.x*.056-p.y*.047-time*.93);
      if(!n){
        leader={...p,z,speed};
        coast.uniforms.uFerry.value.set(p.x,-p.y,Math.cos(p.angle),Math.sin(p.angle));
      }
      const b=batches[kind];
      transform.position.set(p.x,z,-p.y);
      transform.rotation.set(.023*Math.sin(time*1.4+n),p.angle,.012*Math.cos(n+.7*time),'YXZ');
      transform.scale.setScalar(size);transform.updateMatrix();
      b.setMatrixAt(b.count++,transform.matrix);
      const trailLength=kind===3?2.2:Math.min(126/size,2.95+.38*speed);
      for(let j=0;j<steps;j++){
        const frac=j/(steps-1);
        const t=path.sample(d-size*(.12+trailLength*frac),dir);
        const width=size*(.115+.208*trailLength*frac)*(1+.051*Math.sin(2*time+1.9*j));
        for(let k=0;k<2;k++){
          const s=(k*2-1)*width;
          pos.setXYZ((n*steps+j)*2+k,t.x-s*Math.sin(t.angle),.26,-t.y-s*Math.cos(t.angle));
        }
      }
    }
    batches.forEach(b=>b.instanceMatrix.needsUpdate=true);
    pos.needsUpdate=true;
  }
  animate(0);
  return {group,animate,follow:()=>leader,count:fleet.length,paths};
}
