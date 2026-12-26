// Solar direction is ENU. Scene geometry uses (east,up,-north), with metres
// as world units. All design and environment changes share uniform objects.
const cityRadiance={
  uSolarDir:{value:new THREE.Vector3(-.65,.74,.18).normalize()},
  uLightDay:{value:1},uTwilight:{value:0},uLights:{value:0},uWet:{value:0},
  uSkyTint:{value:new THREE.Color(0xfff2e2)},
  uWallFraction:{value:0},uRoofFraction:{value:0}
};

function createDaylight(scene,effects,city,coast,sun,skyLight,renderer,traffic){
  const uniforms=cityRadiance;
  const {clamp,smoothstep}=THREE.MathUtils;
  const weather=coast.uniforms.uCloudCover;
  let active=false,solarKey='';
  // A single static pool of lamp sprites and one moving pool attached to
  // the traffic scene avoid thousands of shadow lights on integrated GPUs.
  const lampPositions=[],lampColours=[];
  const colors=[[1,.632,.305],[1,.777,.49],[.74,.872,1],[1,.89,.722]];
  for(const e of city.graph.edges){
    const p=city.graph.nodes[e.a];
    if(e.width<8&&!e.bridge)continue;
    const end=city.graph.nodes[e.b];
    const viaduct=e.bridge||p.z-p.base>1.5||end.z-end.base>1.5;
    const step=viaduct?3:2;
    if(Math.round(e.along/e.len)%step!==0||p.arms.length>=3)continue;
    const r=e.width*.5,sidewalk=e.width<7?.29:e.width<11?1.35:1.92;
    const offset=(r+(viaduct?sidewalk*.8:sidewalk*.53-.57))*(Math.sin(p.x+p.y)>0?-1:1);
    const rise=viaduct?1.2:e.width>=12?8.5:6.3;
    lampPositions.push(p.x-Math.sin(e.angle)*offset,p.z+rise,-p.y-Math.cos(e.angle)*offset);
    lampColours.push(...colors[viaduct?2:e.width>=12?3:e.a%2]);
  }
  function points(parent,name,positions,colors,scale) {
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    geo.setAttribute('lampColor',new THREE.Float32BufferAttribute(colors,3));
    const material=new THREE.ShaderMaterial({
      uniforms:{uLights:uniforms.uLights,uScale:{value:scale}},
      transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
      vertexShader:`
        attribute vec3 lampColor;
        varying vec3 tint;
        varying float glow;
        uniform float uLights,uScale;
        void main(){
          vec4 mv=modelViewMatrix*vec4(position,1.);
          gl_Position=projectionMatrix*mv;
          float d=max(.08,-mv.z);
          gl_PointSize=clamp(uScale*(2000./(d+2.)+4.),2.,108.);
          glow=uLights*(.62+.38*smoothstep(30.,160.,d))*(1.-smoothstep(3700.,13000.,d));
          tint=lampColor;
        }`,
      fragmentShader:`
        varying vec3 tint;
        varying float glow;
        void main(){
          vec2 uv=gl_PointCoord*2.-1.;
          float d=dot(uv,uv);
          float a=exp(-4.8*d)*.34+exp(-51.*d)*.92+exp(-255.*d);
          if(d>1.)discard;
          gl_FragColor=vec4(tint,clamp(a*glow,0.,1.));
          #include <colorspace_fragment>
        }`
    });
    const result=new THREE.Points(geo,material);
    result.frustumCulled=false;result.name=name;
    parent.add(result);
    return result;
  }
  const lamps=points(scene,'Streetlight lenses',lampPositions,lampColours,1.15);
  const roadMats=new Set();
  for(const mesh of scene.children)if(mesh.geometry?.attributes.roadData)
    roadMats.add(mesh.material);
  for(const mat of roadMats){
    const original=mat.onBeforeCompile;
    mat.onBeforeCompile=function(shader,context){
      original.call(this,shader,context);
      Object.assign(shader.uniforms,uniforms);
      shader.fragmentShader='uniform float uLights,uLightDay,uWet; uniform vec3 uSolarDir;\n'+shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',`
          #include <emissivemap_fragment>
          float arc=abs(fract(road.x/38.+.5)-.5)*38.;
          float lateral=abs(road.y)-road.z*.43;
          float pool=exp(-.011*arc*arc-.020*lateral*lateral);
          if(road.w>2.5)pool=.42;
          vec3 sodium=mix(vec3(1.,.507,.20),vec3(.80,.86,1.),step(11.,road.z));
          totalEmissiveRadiance+=uLights*sodium*(.04+.74*pool)*(vec3(.011,.009,.006)+diffuseColor.rgb*.79);
          // During rainfall shallow surface water darkens the asphalt.
          // View-dependent glints pick out wet wheel paths and lamp pools.
          if(uWet>.01 && (road.w<1.5||road.w>2.5)){
            vec3 viewer=normalize(vViewPosition);
            vec3 mirror=inverseTransformDirection(reflect(-viewer,normal),viewMatrix);
            float sheen=pow(1.-clamp(dot(viewer,normal),.0,1.),3.);
            float film=uWet*smoothstep(.3,.69,grit.r*.53+broad*.47);
            float shine=pow(max(.0,dot(uSolarDir,mirror)),68.);
            vec3 source=vec3(.28,.38,.46)*uLightDay+uLights*sodium*pool*.9;
            diffuseColor.rgb*=1.-uWet*.16-film*.34;
            totalEmissiveRadiance+=film*(source*(.03+.32*sheen)+vec3(.19)*shine*uLightDay);
          }
        `);
    };
    mat.needsUpdate=true;
  }
  const fleet=[],finish=new Set();
  const trafficGroup=traffic?.group||effects.getObjectByName('Street traffic');
  for(const mesh of trafficGroup?.children||[]){
    if(!mesh.geometry?.attributes.finish)continue;
    finish.add(mesh.material);
    if(mesh.name.includes('signals'))continue;
    const length=mesh.name.startsWith('SUVs')?4.78:mesh.name.startsWith('Vans')?5.22:
      mesh.name.startsWith('Box')?6.66:mesh.name.startsWith('City')?9.3:4.54;
    const lateral=length>6?.88:length>5?.73:.665;
    fleet.push({mesh,length,lateral,near:!mesh.name.endsWith(' distant')});
  }
  for(const mat of finish){
    Object.assign(mat.uniforms,uniforms);
    const pre='uniform vec3 uSolarDir; uniform float uLightDay,uLights;\n';
    mat.vertexShader=pre+mat.vertexShader.replace('normalize(vec3(-.728,.648,-.226))','uSolarDir')
      .replace('if(kind==2.) c=', 'c*=mix(vec3(.14,.19,.31),vec3(1.),uLightDay); if(kind==2.) c=')
      .replace('diffuse=mix(vec3(.296,.521,.738),','diffuse=mix(mix(vec3(.004,.011,.032),vec3(.296,.521,.738),uLightDay),');
    mat.fragmentShader=pre+mat.fragmentShader.replace('normalize(vec3(-.728,.648,-.226))','uSolarDir')
      .replace('c*=1.-weather*.22;','c*=mix(vec3(.17,.218,.35),vec3(1.),uLightDay)*(1.-weather*.22);');
    mat.needsUpdate=true;
  }
  const capacity=traffic?.count||3000;
  const moving=points(effects,'Moving vehicle lights',new Float32Array(capacity*12),new Float32Array(capacity*12),.75);
  const pos=moving.geometry.attributes.position,col=moving.geometry.attributes.lampColor;
  // Short headlight projections are aligned with the same graded road
  // tangent as the car. Skip far cars to minimise overdraw from orbit.
  const lane=new THREE.PlaneGeometry(1,1);
  lane.rotateX(-Math.PI*.5);
  const beams=new THREE.InstancedMesh(lane,new THREE.ShaderMaterial({
    uniforms:{uLights:uniforms.uLights},
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.DoubleSide,
    vertexShader:`
      varying vec2 v;
      void main(){
        v=uv;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 v;
      uniform float uLights;
      void main(){
        float l=smoothstep(.01,.13,v.x)*(1.-smoothstep(.17,.99,v.x));
        float d=(abs(v.y-.5)-.091)/(.08+v.x*.41);
        float beam=exp(-2.3*d*d)*l*(1.-smoothstep(.31,.50,abs(v.y-.5)));
        gl_FragColor=vec4(.93,.941,1.,beam*uLights*.27);
        #include <colorspace_fragment>
      }`
  }),capacity);
  beams.count=0;beams.frustumCulled=false;beams.name='Low beams';effects.add(beams);
  const tmp=new THREE.Matrix4(),scale=new THREE.Vector3(12,1,7);
  function animate(){
    const show=active&&!!trafficGroup?.visible;
    moving.visible=beams.visible=show;
    if(!show)return;
    let count=0;
    beams.count=0;
    for(const {mesh,length,lateral,near} of fleet){
      if(!mesh.visible)continue;
      const m=mesh.instanceMatrix.array;
      for(let i=0;i<mesh.count&&count<capacity*4;i++){
        const k=16*i,x=m[k+12],h=m[k+13],z=m[k+14],offset=.506*length;
        const brake=mesh.geometry.attributes.status.array[2*i]>.5;
        for(let side=near?-1:0;side<=1;side+=2){
          const u=x+m[k+8]*lateral*side,v=z+m[k+10]*lateral*side;
          pos.setXYZ(count,u+m[k]*offset,h+.58+m[k+1]*offset,v+m[k+2]*offset);
          col.setXYZ(count++,.91,.944,1.);
          pos.setXYZ(count,u-m[k]*offset,h+.65-m[k+1]*offset,v-m[k+2]*offset);
          col.setXYZ(count++,brake?1.:.49,.004,.001);
        }
        if(!near)continue;
        tmp.fromArray(m,k);
        tmp.setPosition(x+m[k]*(offset+5.6),h+.046+m[k+1]*(offset+5.6),z+m[k+2]*(offset+5.6));
        tmp.scale(scale);
        beams.setMatrixAt(beams.count++,tmp);
      }
    }
    moving.geometry.setDrawRange(0,count);
    pos.needsUpdate=col.needsUpdate=beams.instanceMatrix.needsUpdate=true;
  }
  function sync(settings,mode,analysis=false,cloudCover=0){
    const sunPos=solarPosition(settings);
    const day=analysis?1:smoothstep(sunPos.elevation,-7,14);
    const cloud=clamp(Math.max(settings.cloud||0,cloudCover||0),0,1);
    const dawn=analysis?0:(1-smoothstep(Math.abs(sunPos.elevation-2),0,18))*(1-cloud*.73);
    const lights=analysis?0:1-smoothstep(sunPos.elevation,-3,11);
    const strength=smoothstep(sunPos.elevation,-2,28);
    const direction=uniforms.uSolarDir.value;
    direction.set(sunPos.x,sunPos.z,-sunPos.y).normalize();
    uniforms.uLightDay.value=day;
    uniforms.uTwilight.value=dawn;
    uniforms.uLights.value=lights;
    uniforms.uWet.value=analysis?0:smoothstep(cloudCover||0,.22,.92);
    uniforms.uSkyTint.value.setHex(0xfff2dc).lerp(new THREE.Color(0xff8c4e),dawn);
    const roof=mode===3?clamp(settings.roof||0,0,1):0;
    const wall=mode===3?clamp(settings.wall||0,0,1):0;
    uniforms.uRoofFraction.value=roof;
    uniforms.uWallFraction.value=wall;
    city.architecture.greenery(roof,wall,analysis);
    weather.value=cloud;
    lamps.visible=active=lights>.01;
    if(!active)moving.visible=beams.visible=false;
    const dir=analysis?new THREE.Vector3(-.68,.72,.33).normalize():direction.clone();
    if(!analysis&&sunPos.elevation<0)dir.negate();
    dir.y=Math.max(dir.y,.085);dir.normalize();
    sun.position.copy(sun.target.position).addScaledVector(dir,1285);
    sun.color.copy(uniforms.uSkyTint.value).lerp(new THREE.Color(0xd6e2ef),cloud);
    if(!analysis&&sunPos.elevation<0)sun.color.setHex(0x859fda);
    const sunlight=settings.autoSun?1:Math.sqrt(clamp((sunPos.irradiance??800)/800,0,1.25));
    sun.intensity=analysis?1.99:(.16+(3.47*strength+1.26*dawn*day)*sunlight)*(1-.82*cloud);
    skyLight.intensity=analysis?1.62:.278+day*(.831+cloud*.51);
    skyLight.color.setHex(0x9ab7e7).lerp(new THREE.Color(analysis?0xcee5ff:0xc1dfff),day);
    skyLight.groundColor.setHex(0x665989).lerp(new THREE.Color(analysis?0x958d7c:0x958d80),day);
    scene.fog.color.setHex(0x172b4d).lerp(new THREE.Color(analysis?0x9bbede:0xaacde9),day)
      .lerp(new THREE.Color(0xf99877),dawn*.55).lerp(new THREE.Color(0x94abbc),cloud*day);
    scene.background?.isColor&&scene.background.copy(scene.fog.color);
    const key=[dir.x.toFixed(2),dir.y.toFixed(2),dir.z.toFixed(2),analysis].join('/');
    if(key!==solarKey){
      coast.shadowDirection(dir);
      renderer.shadowMap.needsUpdate=true;
      solarKey=key;
    }
  }
  return {sync,animate};
}
