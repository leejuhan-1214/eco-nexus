// Local frame at the point of contact: +X follows the launch, +Z follows
// the animal. All times are seconds from impact and distances are metres.
// The deterministic timeline also drives spray, river ripples and the camera.
function createRiverEncounter(parent,coast,point,bearing){
  const group=new THREE.Group();
  group.name='River launch and surface spray';
  group.position.copy(point);
  group.rotation.y=bearing;
  parent.add(group);
  const {clamp,smoothstep,lerp}=THREE.MathUtils;
  const daylight=coast.uniforms.uLightDay;
  const materials=new Map();
  const cube=new THREE.BoxGeometry();
  let seed=77541;
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
  const range=(a,b)=>lerp(a,b,random());
  const vec=(...args)=>new THREE.Vector3(...args);
  const hit=vec();
  const level=coast.uniforms.uSharkLevel;
  function finish(color){
    if(materials.has(color))return materials.get(color);
    const m=new THREE.MeshStandardMaterial({
      color,roughness:.62,metalness:color===0x8796a1 ? .51 : .055,
      transparent:true,side:THREE.DoubleSide,forceSinglePass:true
    });
    m.onBeforeCompile=s=>{
      s.uniforms.riverY=level;
      s.vertexShader='varying float shipHeight;\n'+s.vertexShader.replace('#include <project_vertex>',`
        #include <project_vertex>
        shipHeight=(modelMatrix*vec4(transformed,1.)).y;
      `);
      s.fragmentShader='uniform float riverY; varying float shipHeight;\n'+s.fragmentShader.replace('#include <opaque_fragment>',`
        float submersion=max(0.,riverY-shipHeight);
        outgoingLight*=exp(-submersion*vec3(.96,.47,.31));
        outgoingLight+=vec3(.005,.044,.072)*(1.-exp(-submersion*1.25));
        outgoingLight*=1.-.38*(1.-smoothstep(.0,.36,abs(shipHeight-riverY)));
        #include <opaque_fragment>
        gl_FragColor.a*=exp(-.63*submersion);
      `);
    };
    materials.set(color,m);
    return m;
  }
  function mesh(owner,geo,color){
    const part=new THREE.Mesh(geo,finish(color));
    part.renderOrder=3;
    owner.add(part);
    return part;
  }
  function box(owner,x,y,z,w,h,d,color){
    const m=mesh(owner,cube,color);
    m.position.set(x,y,z);m.scale.set(w,h,d);return m;
  }
  function rod(owner,a,b,r,color){
    const p=box(owner,0,0,0,r,r,a.distanceTo(b),color);
    p.position.lerpVectors(a,b,.5);
    p.quaternion.setFromUnitVectors(vec(0,0,1),b.clone().sub(a).normalize());
    return p;
  }
  const white=0xf8f4e7,ink=0x183947,wood=0xa66b43,metal=0x8796a1;
  // Each station gives distance along the keel, half beam and sheer.
  // The two sections use a matching, torn cross section through the hull.
  function hull(sign){
    const half=new THREE.Group();
    half.name=sign>0?'Bow':'Engine section';group.add(half);
    const stations=sign>0?[[0,2.14,1.51],[2,2.09,1.53],[4.6,1.85,1.76],[6.4,1.1,2.09],[7.65,.06,2.32]]:
      [[0,2.14,1.51],[-2.9,2.13,1.5],[-5.8,2.06,1.45],[-7.1,1.89,1.41]];
    const sections=stations.map(([x,b,h])=>{
      const rim=[[-1,h],[-.98,1.13],[-.945,.96],[-.92,.22],[-.84,-.44],[0,-1.12],
        [.84,-.44],[.92,.22],[.945,.96],[.98,1.13],[1,h]];
      return rim.map(([w,z],k)=>vec(x||(k%2?.33:-.18),z,b*w));
    });
    const bands=[white,0xe57625,ink,0xab482e,0x64362b,0x64362b,0xab482e,ink,0xe57625,white,0xad7951];
    const triangles=new Map();
    function face(c,a,b,d){
      if(!triangles.has(c))triangles.set(c,[]);
      triangles.get(c).push(...a.toArray(),...b.toArray(),...d.toArray());
    }
    for(let i=1;i<sections.length;i++){
      const l=sections[i-1],r=sections[i];
      for(let j=0;j<l.length;j++){
        const k=(j+1)%l.length;
        face(bands[j],l[j],l[k],r[k]);face(bands[j],l[j],r[k],r[j]);
      }
    }
    for(const end of [sections[0],sections.at(-1)]){
      const cap=vec(end[0].x,.35,0);
      for(let j=0;j<end.length;j++)face(end===sections[0]?0x52372b:ink,cap,end[j],end[(j+1)%end.length]);
    }
    for(const [color,array] of triangles){
      const g=new THREE.BufferGeometry();
      g.setAttribute('position',new THREE.Float32BufferAttribute(array,3));g.computeVertexNormals();
      mesh(half,g,color);
    }
    for(const side of [-1,1]){
      for(let j=1;j<stations.length;j++){
        const [x,w,h]=stations[j-1],[a,b,c]=stations[j];
        const start=vec(x,h,side*w),end=vec(a,c,side*b);
        for(const rise of [0,.68])rod(half,start.clone().add(vec(0,rise,0)),end.clone().add(vec(0,rise,0)),.067,metal);
        rod(half,end,end.clone().add(vec(0,.68,0)),.058,metal);
      }
      for(let j=0;j<5;j++){
        const x=sign*(.75+j*1.16);
        box(half,x,.65,side*(2.-Math.max(0,Math.abs(x)-2)*.15),.37,.225,.077,0x091e2a);
      }
      for(let j=0;j<5;j++){
        const z=side*(.45+j*.34);
        box(half,sign*.09,1.28,z,range(.55,1.23),.16,.17,j%2?wood:metal).rotation.z=range(-.5,.48);
      }
    }
    return half;
  }
  const bow=hull(1),stern=hull(-1);
  // Raised wheelhouse, bridge glazing, roof trim, radar, and aft equipment.
  box(bow,2.32,1.98,0,4.14,1.05,3.44,white);
  box(bow,2.14,2.95,0,3.73,1.08,3.35,0x133448);
  box(bow,2.12,3.53,0,4.32,.19,3.82,white);
  box(bow,2.09,3.68,0,3.93,.12,3.62,ink);
  for(const side of [-1,1]){
    for(let j=0;j<=4;j++)box(bow,.285+j*.923,2.97,side*1.69,.102,1.09,.09,white);
    for(let j=0;j<3;j++)box(bow,4.034,2.96,(j-1)*1.58,.078,1.12,.09,metal);
    box(stern,-4.21,1.86,side*1.56,3.59,.65,.54,white);
    box(stern,-7.3,.49,side*.67,.69,1.93,.6,0x273946);
    box(stern,-7.3,1.17,side*.67,.73,.09,.65,0xe4ae49);
    const ring=mesh(stern,new THREE.TorusGeometry(.36,.091,7,20),0xff6425);
    ring.position.set(-4.61,2.47,side*1.71);
  }
  box(bow,1.65,4.53,0,.088,1.8,.088,metal);
  box(bow,1.65,4.88,0,.21,.16,1.61,white);
  box(bow,2.75,3.91,0,.68,.42,.67,white);
  box(stern,-2.74,2.06,0,1.67,1.17,1.18,0xff922e);
  box(stern,-2.74,2.69,0,1.72,.11,1.24,white);

  // Rub strakes, window gaskets, life preservers and the radar arch stay
  // attached to their respective sections when the cabin breaks away.
  for(const side of [-1,1]){
    rod(bow,vec(1.05,3.68,side*1.34),vec(1.68,4.53,side*.92),.078,metal);
    box(bow,1.7,4.53,side*.89,.33,.23,.24,side>0?0x1cb188:0xe43424);
    for(const x of [.74,1.68,2.61,3.49]){
      box(bow,x,2.45,side*1.71,.84,.058,.07,ink);
      box(bow,x,2.09,side*1.73,.55,.32,.063,ink);
    }
    for(let i=0;i<6;i++){
      const x=-.63-i*1.14;
      box(stern,x,1.12,side*(2.12-Math.max(0,-x-3)*.03),1.1,.105,.09,0x273642);
    }
    for(let j=0;j<3;j++)box(stern,-4.3+j*.46,2.51,side*1.72,.047,.7,.045,metal);
    rod(stern,vec(-6.97,1.45,side*1.82),vec(-6.97,2.18,side*1.82),.063,metal);
    rod(stern,vec(-6.97,2.17,side*1.82),vec(-5.2,2.17,side*1.86),.064,metal);
    box(stern,-3.1,1.95,side*2.01,.31,.89,.33,0x314556);
    box(stern,-1.35,1.94,side*2.11,.28,.89,.31,white);
    for(let i=0;i<3;i++){
      box(stern,-7.65,.82+.107*i,side*.67,.035,.057,.47,0x10181e);
    }
  }
  box(bow,1.65,5.32,0,.65,.076,.074,metal);
  box(bow,1.47,5.66,0,.038,1.55,.038,ink);
  box(stern,-6.85,.12,0,.34,.48,3.26,metal);
  box(stern,-1.06,1.91,0,1.1,.84,2.77,0xb8b7a7);
  box(stern,-1.06,2.37,0,1.17,.15,2.85,ink);

  // Flatten the rigid portions once. This keeps the draw count independent
  // of how many windows, ribs, rails and fittings the boat carries.
  function weld(section){
    const xyz=[],normals=[],colors=[],v=vec(),basis=new THREE.Matrix3();
    const buffers=new Set();
    for(const part of section.children){
      part.updateMatrix();
      const g=part.geometry,attr=g.attributes;
      buffers.add(g);
      basis.getNormalMatrix(part.matrix);
      const count=g.index?g.index.count:attr.position.count;
      for(let i=0;i<count;i++){
        const j=g.index?g.index.getX(i):i;
        v.fromBufferAttribute(attr.position,j).applyMatrix4(part.matrix);
        xyz.push(v.x,v.y,v.z);
        v.fromBufferAttribute(attr.normal,j).applyNormalMatrix(basis);
        normals.push(v.x,v.y,v.z);
        const tint=part.material.color;
        colors.push(tint.r,tint.g,tint.b);
      }
    }
    section.clear();
    for(const g of buffers)if(g!==cube)g.dispose();
    const geometry=new THREE.BufferGeometry();
    for(const [key,array] of [['position',xyz],['normal',normals],['color',colors]])
      geometry.setAttribute(key,new THREE.Float32BufferAttribute(array,3));
    mesh(section,geometry,0xffffff).material.vertexColors=true;
  }
  weld(bow);weld(stern);

  // Contact, head slap, tail re-entry and the last air expelled by the
  // two flooded sections. The same centres and clocks feed the water shader.
  const bursts=[
    [-.52,0,-6.6,10,5,390], [.045,0,0,11.5,8.2,680],
    [1.99,0,12.8,13.8,6.8,875], [2.56,0,19.4,11.1,8.2,465],
    [6.1,-6.4,4,5.6,3.4,115],[8.32,8.2,5.1,6.6,3.3,130]
  ];
  const rings=coast.uniforms.uImpacts.value;
  const drops=[],motion=[],size=[];
  for(const [time,x,z,up,out,n] of bursts){
    for(let i=0;i<n;i++){
      const angle=random()*Math.PI*2, height=up*range(.36,1.4);
      const across=out*range(.29,1.51);
      drops.push(x+range(-1.62,1.62),time+range(0,.27),z+range(-1.76,1.76));
      motion.push(Math.cos(angle)*across,height,Math.sin(angle)*across*.77+out*.36);
      size.push(range(.024,.202)*(.4+.6*random()));
    }
  }
  const dropsGeo=new THREE.BufferGeometry();
  dropsGeo.setAttribute('position',new THREE.Float32BufferAttribute(drops,3));
  dropsGeo.setAttribute('launch',new THREE.Float32BufferAttribute(motion,3));
  dropsGeo.setAttribute('radiusM',new THREE.Float32BufferAttribute(size,1));
  const clock={value:0};
  const spray=new THREE.Points(dropsGeo,new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{age:clock,day:daylight},
    vertexShader:`
      uniform float age;
      attribute vec3 launch;
      attribute float radiusM;
      varying float alpha; varying vec2 directionDrop;
      void main(){
        float t=max(0.,age-position.y);
        float height=t*(launch.y-4.905*t);
        vec3 p=vec3(position.x,height,position.z);
        p.xz+=launch.xz*log(1.+.37*t)/.37;
        vec4 eye=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*eye;
        float scale=clamp(930.*radiusM/max(1.,-eye.z),1.,32.);
        vec3 velocity=mat3(modelViewMatrix)*vec3(launch.x,launch.y-9.81*t,launch.z);
        directionDrop=velocity.xy/max(.01,length(velocity.xy));
        gl_PointSize=scale*1.32;
        alpha=smoothstep(.0,.115,height)*(.91-.009*scale);
      }`,
    fragmentShader:`
      uniform float day;
      varying float alpha; varying vec2 directionDrop;
      void main(){
        vec2 uv=gl_PointCoord*2.-1.;
        vec2 axial=vec2(dot(uv,directionDrop),dot(uv,vec2(-directionDrop.y,directionDrop.x)));
        axial.y*=1.64+.56*axial.x;
        float d=dot(axial,axial);
        if(d>1.||alpha<.01)discard;
        gl_FragColor=vec4(mix(vec3(.051,.115,.185),vec3(.68,.89,.97),day),alpha*(1.-smoothstep(.03,1.,d)));
        #include <colorspace_fragment>
      }`
  }));
  spray.renderOrder=6;spray.frustumCulled=false;group.add(spray);

  // Expand a torn, translucent sheet through the first half of each splash.
  // Droplets continue along ballistic arcs after this sheet has collapsed.
  const columns=56,layers=7;
  const curtainGeo=new THREE.PlaneGeometry(1,1,columns,layers);
  const curtainMaterial=new THREE.ShaderMaterial({
    transparent:true,side:THREE.DoubleSide,forceSinglePass:true,depthWrite:false,
    uniforms:{age:clock,day:daylight,noiseAtlas:coast.uniforms.uNoise},
    vertexShader:`
      uniform float age;
      attribute vec4 fountain;
      attribute float throwSpeed;
      varying vec2 sheet;
      varying float coverage;
      void main(){
        float t=clamp(age-fountain.x,0.,1.45);
        float a=uv.x*6.2831853;
        float jet=.92+.17*sin(a*5.+fountain.y)+.16*sin(a*11.-fountain.z)+.09*sin(a*19.);
        float h=max(0.,fountain.w*t*jet-4.905*t*t);
        float radius=1.68+t*throwSpeed*(.52+.39*uv.y+.31*jet);
        vec3 p=vec3(fountain.y+radius*cos(a),h*uv.y-.17,fountain.z+radius*.74*sin(a)+t*2.);
        sheet=vec2(uv.x*6.,uv.y-t*.48);
        coverage=(1.-smoothstep(.19,1.,uv.y))*(1.-smoothstep(.54,1.38,t))*smoothstep(0.,.12,t);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`
      varying vec2 sheet;
      varying float coverage;
      uniform sampler2D noiseAtlas;
      uniform float day;
      void main(){
        vec4 n=texture2D(noiseAtlas,sheet*vec2(.13,.29));
        float froth=smoothstep(.22,.75,n.r*.54+n.b*.46);
        float holes=texture2D(noiseAtlas,vec2(sheet.x*.41,sheet.y*.67)).g;
        float a=coverage*(.14+.82*froth)*smoothstep(.08,.62,holes+coverage*.39);
        if(a<.008)discard;
        vec3 tint=mix(vec3(.35,.63,.72),vec3(.94,.993,1.),froth);
        gl_FragColor=vec4(tint*mix(vec3(.073,.143,.256),vec3(1.),day),a);
        #include <colorspace_fragment>
      }`
  });
  const curtains=new THREE.InstancedMesh(curtainGeo,curtainMaterial,bursts.length);
  const jets=[],strength=[];
  for(const [start,x,z,up,out] of bursts){jets.push(start,x,z,up);strength.push(out);}
  curtainGeo.setAttribute('fountain',new THREE.InstancedBufferAttribute(new Float32Array(jets),4));
  curtainGeo.setAttribute('throwSpeed',new THREE.InstancedBufferAttribute(new Float32Array(strength),1));
  curtains.frustumCulled=false;curtains.renderOrder=5;group.add(curtains);

  const pieces=[];
  for(let i=0;i<49;i++){
    const plank=i<24,loose=i>=38;
    const part=box(group,0,0,0,plank?range(.46,2.36):range(.2,.72),plank ? .111 : .32,
      plank?range(.11,.42):range(.25,.7),[wood,white,ink,0xe47b28,metal,0x665747][i%6]);
    const side=i%2?1:-1;
    pieces.push({part,x:side*range(.25,2.5),z:range(-1.9,1.9),vx:side*range(1.5,8.1),vz:range(-3.9,7.4),
      vy:range(3,12),delay:range(.04,.34),spin:range(-5,5),drift:loose?range(8,13):range(2,8)});
  }
  function debris(t){
    for(const {part,x,z,vx,vy,vz,delay,spin,drift} of pieces){
      const age=t-delay,fall=(vy+Math.sqrt(vy*vy+2*9.81*1.6))/9.81;
      const afloat=Math.max(0,age-fall);
      part.visible=age>=0&&afloat<drift+1.2;
      if(!part.visible)continue;
      const h=Math.min(age,fall),drag=h+.39*(1.-Math.exp(-1.8*afloat));
      const y=1.6+vy*h-4.905*h*h+.115*Math.sin(4*afloat+vx)-1.9*Math.max(0,afloat-drift);
      part.position.set(x+vx*drag,y,z+vz*drag+.56*afloat);
      part.rotation.set(spin*h*Math.exp(-afloat*3),spin*h+afloat*.24,Math.sin(h*spin)*Math.exp(-afloat*2)+.15*Math.sin(afloat*3));
    }
  }
  function update(t,visible){
    const moving=t<0;
    group.visible=visible&&t>=-10&&t<18;
    coast.uniforms.uLaunch.value.w=0;
    for(let i=0;i<bursts.length;i++){
      const [start,x,z,velocity]=bursts[i];
      const age=t-start;
      const pos=hit.set(x,0,z).applyQuaternion(group.quaternion).add(point);
      const gain=visible&&age>0&&age<7?velocity/13:0;
      rings[i].set(pos.x,pos.z,clamp(age,0,7),gain);
    }
    if(!group.visible)return;
    clock.value=t;
    const roll=.028*Math.sin(t*1.76),heave=.105*Math.sin(t*2.18);
    const start=clamp(t,-10,0);
    const shift=start*3.26;
    const lift=Math.max(0,t);
    const blow=1.-Math.exp(-lift*2.12);
    const split=smoothstep(t,.06,1.46),drift=1.-Math.exp(-lift*.32);
    const flooding=smoothstep(t,1.4,7.5);
    for(const [part,sign] of [[bow,1],[stern,-1]]){
      const delay=sign>0?2.78:1.17;
      const sink=Math.max(0,t-delay),tilt=smoothstep(sink,0,7.6);
      // Inherit the launch speed, then translate with water drag. The
      // inboard ends flood first and the engine compartment loses lift first.
      const rise=Math.max(0,7.53*lift-4.905*lift*lift);
      part.visible=sink<10.5;
      part.position.set(shift+3.26*drift+sign*(3.16*split+2.8*drift),
        heave+rise*(sign>0?1.24:.86)-.161*sink*sink-.28*flooding+.27*blow*Math.sin(lift*3.8+sign)*Math.exp(-lift*.35),
        blow*(sign>0?4.7:2.8)+drift*(sign>0?3.8:-2.2));
      part.rotation.set(roll+sign*blow*(.54*Math.exp(-lift*.43)+tilt*1.24),
        sign*(split*.32+.25*drift),.016*Math.sin(t*2.11)+sign*(tilt*1.16-.44*split+.34*blow*Math.sin(lift*3.1)*Math.exp(-.42*lift)),'YXZ');
    }
    const wake=hit.set(shift,0,0).applyQuaternion(group.quaternion).add(point);
    coast.uniforms.uLaunch.value.set(wake.x,wake.z,bearing,moving?smoothstep(t,-10,-8):1.-smoothstep(t,0,2));
    spray.visible=curtains.visible=t>-.52&&t<12;
    debris(t);
  }
  return {update,group,bow,stern};
}
