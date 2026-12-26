const el = id => document.getElementById(id);
const clamp = THREE.MathUtils.clamp;
const V = THREE.Vector3;
const backdrop = el('message');
const palette = {river:'하천',grass:'초지',green:'새 녹지',sea:'바다',forest:'숲',wetland:'습지',home:'주거지',urban:'도시',road:'도로',crop:'농지'};
let layout = restorePlan()?3:1;
let selected = -1;
function cover(cell, mode) {
  if ((mode === 1 && cell.green_a) || (mode === 2 && cell.green_b) || (mode===3 && cell.green_custom)) return 'green';
  return cell.residential ? 'home' : cell.land_type;
}

function initialize() {
  const renderer = new THREE.WebGLRenderer({antialias:true, powerPreference:'high-performance'});
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const canvas = renderer.domElement;
  el('map').append(canvas);
  const scene = new THREE.Scene();
  scene.background=new THREE.Color(0xbbd6e6);
  scene.fog=new THREE.FogExp2(0x94bfdf,.000085);
  const cam = new THREE.PerspectiveCamera(43,1,1.1,21500);
  const sun = new THREE.DirectionalLight(0xffefd8,3.28);
  sun.position.set(-605,745,90);
  sun.target.position.set(320,0,-320);
  sun.castShadow=true;
  sun.shadow.mapSize.set(2048,2048);
  Object.assign(sun.shadow.camera,{near:1,far:3000,left:-1050,right:1050,top:1050,bottom:-1050});
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias=-.00016;
  sun.shadow.normalBias=.39;
  const skyLight=new THREE.HemisphereLight(0xd7e9ff,0x8ea6bc,1.07);
  scene.add(sun,sun.target,skyLight);
  const coast=createCoast(scene);
  const city=createCity(scene,coast);
  buildingPlans=city.windPlan;
  const target=new V();
  const ray=new THREE.Raycaster();
  const marker=new THREE.Group();
  const pin=new THREE.Mesh(new THREE.SphereGeometry(1,16,10),new THREE.MeshBasicMaterial({color:'#6ff1d1',depthTest:false}));
  const rim=new THREE.Mesh(new THREE.SphereGeometry(1,16,10),new THREE.MeshBasicMaterial({color:'#062434',depthTest:false}));
  const stem=new THREE.Mesh(new THREE.CylinderGeometry(.32,.32,1,6),new THREE.MeshBasicMaterial({color:'#87ffe9'}));
  pin.renderOrder=13;rim.renderOrder=12;
  marker.add(pin,rim,stem);
  marker.visible=false;
  scene.add(marker);
  let yaw,pitch,distance,span;
  let budget=false,windMode=false,paused=false,pending=false;
  let wind,coreWind,wideWind,windPoint=null,windTime=0,lastRender=0;
  let stormCover=0,airMode=false,air,lab;
  let stormMode=false,storm,climateMode=false,climate;
  let regionMode=false,region,following=false,trafficPaused=false,trafficDepth=null;
  const editor=createGreenEditor(finishEditing,city.windPlan(0).buildings,repaint);
  const effects=new THREE.Scene();
  const traffic=createTraffic(effects,city.graph);
  const people=createPedestrians(effects,city.graph,traffic);
  const pipes=createPipeView(effects,coast);
  const marine=createMarine(effects,coast,city.graph);
  const shark=createMegalodon(marine.group,coast,city.graph);
  if(!shark)el('district').querySelector('[value=megalodon]').disabled=true;
  const daylight=createDaylight(scene,effects,city,coast,sun,skyLight,renderer,traffic);
  function updateLighting(){
    const settings={...envSettings()};
    // Time comparison is local to the photograph. Do not invalidate a
    // saved plan or rerun the heat model just to preview shadows.
    const hour=el('cameraLight').value;
    if(hour!=='')Object.assign(settings,{hour:Number(hour),autoSun:true});
    daylight.sync(settings,layout,windMode||regionMode||climateMode||airMode||editor.active,
      stormMode?stormCover:0);
  }
  let ferryMode=false,sharkMode=false,seaTime=0;
  el('district').querySelector('[value=attack]').disabled=!shark;
  // Keep a common scope when switching between environment layers.
  let lastWideRain=false;
  for(const id of ['rainRate','rateNumber','rainMinutes','boundary','greenEffect','drainage','clogging','evaporation']){
    const sync=()=>{if(stormMode)lastWideRain=false;};
    el(id).addEventListener('input',sync);
    el(id).addEventListener('change',sync);
  }
  let sharedScope='city';
  el('climateScope').value=sharedScope;
  function activeScope(){
    if(airMode)return el('airScope').value;
    if(regionMode)return el('rgScope').value;
    if(windMode)return el('windScope').value;
    if(climateMode)return el('climateScope').value;
    return 'core';
  }
  const regional=()=>activeScope()!=='core';
  function pointWind(){
    const panel=el('windProbe');
    panel.hidden=!windMode||!regional();
    if(panel.hidden)return;
    panel.textContent=windPoint&&wideWind?wideWind.inspect(...windPoint):'지도에서 위치를 눌러 풍속을 비교하세요.';
  }
  function switchScope(){
    sharedScope=activeScope();
    selected=-1;marker.visible=false;el('info').hidden=true;
    windPoint=null;
    if(windMode)resolveWind();
    if(climateMode)climate.sync();
    if(airMode)air.sync();
    areaStats();
    home();
  }
  el('airScope').onchange=el('windScope').onchange=el('climateScope').onchange=switchScope;
  window.addEventListener('scope-change',()=>{if(regionMode)sharedScope=activeScope();});
  function areaStats(){
    const scope=activeScope();
    el('grid').hidden=regional();
    const whole=scope==='city'||(!regionMode&&!stormMode&&!windMode&&!climateMode&&!airMode);
    const name=whole?'city':scope;
    el('area').textContent=layout===3?planLabel()+' '+designArea(name).toLocaleString('ko-KR')+'\u00a0m²':layout?'녹지  +64,000 m²':scope==='core'?'원본  1,024셀':'원본  16,384셀';
    el('extent').textContent=regional()?atlasScopes[scope].label+' · '+atlasScopes[scope].dx+' m 격자':
      whole?'섬 전체 10.24 × 10.24 km':'실험 구역 640 × 640 m';
  }
  window.addEventListener('scope-change',areaStats);
  function cityStats(){
    el('cityStats').textContent='건물 '+city.buildings.length.toLocaleString('ko-KR')+'동  ·  도로 '+city.graph.km.toFixed(1)+' km  ·  차량 '+traffic.count.toLocaleString('ko-KR')+'대';
    el('cityTravel').title='항해 선박 '+marine.count+'척 · 속도 단위 kn은 노트입니다.';
  }
  function pipeInfo(){
    const text=selected<0?'':pipes.describe(selected);
    el('pipeCell').hidden=!text;
    el('pipeStats').textContent=text;
  }
  function onPipes(state,active){
    pipes.setFrame(state,active);
    trafficDepth=active?state?.depth:null;
    pipeInfo();
  }
  el('pipeView').onclick=()=>{
    const on=el('pipeView').getAttribute('aria-pressed')!=='true';
    el('pipeView').setAttribute('aria-pressed',String(on));
    el('pipeLegend').hidden=!on;
    pipes.setVisible(on);
    repaint(false);
  };
  let cachedView, needsBackground=true;
  let clearDensity=.000076;
  const viewSize=new THREE.Vector2();
  // Keep the city's depth buffer so streams also disappear behind nearby
  // buildings on animation frames that reuse the same camera and landscape.
  const composite=new THREE.Scene();
  const backdropMaterial=new THREE.ShaderMaterial({
    uniforms:{image:{value:null},depth:{value:null},pixel:{value:new THREE.Vector2()},
      cameraBasis:{value:new THREE.Matrix3()},eye:{value:cam.position},lens:{value:new THREE.Vector2()},
      daylight:cityRadiance.uLightDay,solar:cityRadiance.uSolarDir,overcast:coast.uniforms.uCloudCover},depthFunc:THREE.AlwaysDepth,
    vertexShader:`
      varying vec2 texCoord;
      void main(){
        texCoord=uv;
        gl_Position=vec4(position.xy,0.,1.);
      }`,
    fragmentShader:`
      varying vec2 texCoord;
      uniform sampler2D image,depth;
      uniform vec2 pixel,lens;
      uniform vec3 eye,solar;
      uniform mat3 cameraBasis;
      uniform float daylight,overcast;
      void main(){
        vec3 c=texture2D(image,texCoord).rgb;
        float d=texture2D(depth,texCoord).r;
        if(pixel.x>0.){
          float meters=21500./(21500.-21498.9*d)*1.1;
          // Cap subpixel shimmer on distant rails, facades and lane markings.
          vec2 offset=pixel*vec2(.38,.38);
          vec3 average=(texture2D(image,texCoord+offset).rgb+texture2D(image,texCoord-offset).rgb+
            texture2D(image,texCoord+vec2(-offset.x,offset.y)).rgb+
            texture2D(image,texCoord+vec2(offset.x,-offset.y)).rgb)*.25;
          c=mix(c,average,.32+.39*smoothstep(.998,.9998,d));
          // Small contact shadows from nearby geometry in the cached depth.
          vec2 h=vec2(pixel.x*3.5,0.), v=vec2(0.,pixel.y*3.5);
          vec4 adjacent=vec4(texture2D(depth,texCoord+h).r,texture2D(depth,texCoord-h).r,
                             texture2D(depth,texCoord+v).r,texture2D(depth,texCoord-v).r);
          vec4 proximity=(d-adjacent)/max(.0002,1.000051-d);
          vec4 weight=smoothstep(.002,.016,proximity)*(1.-smoothstep(.04,.22,proximity));
          c*=1.-.121*dot(weight,vec4(1.));
          // Filter by opposing depth samples so flat slopes stay lit.
          vec2 diag=pixel*clamp(2550./meters,1.75,6.)*.707;
          vec2 crossDir=vec2(diag.x,-diag.y);
          vec4 samples=vec4(texture2D(depth,texCoord+diag).r,texture2D(depth,texCoord-diag).r,
            texture2D(depth,texCoord+crossDir).r,texture2D(depth,texCoord-crossDir).r);
          vec4 delta=(d-samples)/max(.00006,1.000051-d);
          vec2 cavity=max(vec2(0.),delta.xz+delta.yw);
          vec2 contact=smoothstep(.003,.031,cavity)*(1.-smoothstep(.06,.24,cavity));
          c*=1.-.137*dot(contact,vec2(1.));

          // Reconstruct the camera ray and height from the cached city depth.
          vec3 ray=cameraBasis*vec3((texCoord*2.-1.)*lens,-1.);
          vec3 world=eye+meters*ray;
          float rangeM=meters*length(ray);
          float air=1.-exp(-.00009*max(0.,rangeM-580.));
          float silver=pow(max(dot(normalize(ray),solar),0.),5.);
          vec3 scatter=mix(vec3(.38,.616,.88),vec3(.975,.84,.64),silver*.84);
          float mountain=smoothstep(60.,610.,world.y);
          float noon=daylight*(1.-.88*overcast);
          float mist=air*(.157+.183*mountain);
          float luma=dot(c,vec3(.2126,.7152,.0722));
          vec3 lit=mix(vec3(luma),c,1.108);
          lit*=mix(vec3(.79,.91,1.015),vec3(1.15,1.12,1.065),smoothstep(.008,.235,luma));
          lit=max(vec3(.001),lit-.005);
          float urbanRange=smoothstep(500.,2650.,rangeM)*(1.-mountain);
          lit*=1.+urbanRange*(.19+.16*smoothstep(.04,.22,luma));
          // More blue light reaches distant valleys than exposed ridges.
          vec3 highAir=vec3(.40,.628,.94);
          float valleys=smoothstep(2750.,7200.,rangeM)*(1.-smoothstep(130.,640.,world.y));
          lit=mix(lit,highAir,valleys*.088);
          lit+=.14*max(vec3(0.),c-average);
          lit=mix(lit,scatter,mist);
          lit*=1.-.22*dot(texCoord-.5,texCoord-.5);
          float geometry=1.-smoothstep(.999994,1.,d);
          c=mix(c,lit,noon*geometry);
          // Lift shaded facades as direct sunlight fades. Keep a soft
          // shoulder on bright windows, headlights and sky reflections.
          float lowSun=1.-smoothstep(.04,.65,solar.y);
          float evening=lowSun*(1.-smoothstep(.09,.46,luma));
          float gain=mix(.274,.146,daylight)*evening*(1.-.8*overcast);
          c*=1.+gain*geometry;
          c+=vec3(.026,.018,.012)*evening*daylight*urbanRange*geometry;
          // A very small night halo around emissive windows and pier lights.
          if(daylight<.98){
            vec2 streak=pixel*vec2(3.,1.5);
            vec3 glow=texture2D(image,texCoord+streak).rgb+texture2D(image,texCoord-streak).rgb;
            glow+=texture2D(image,texCoord+vec2(-streak.y,streak.x)).rgb;
            glow+=texture2D(image,texCoord+vec2(streak.y,-streak.x)).rgb;
            c+=max(vec3(0.),glow-.13)*.056*(1.-daylight);
          }
        }
        gl_FragColor=vec4(c,1.);
        gl_FragDepth=d;
        #include <colorspace_fragment>
      }`
  });
  const quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),backdropMaterial);
  quad.frustumCulled=false;
  composite.add(quad);
  function renderView(){
    const seaLayer=traffic.group.visible?effects:scene;
    if(coast.water.parent!==seaLayer){
      seaLayer.add(coast.water,coast.river,coast.clouds);
      needsBackground=true;
    }
    if(editor.active){
      const fog=scene.fog.density;
      scene.fog.density=0;
      renderer.render(scene,editor.camera);scene.fog.density=fog;
      return;
    }
    if(!traffic.group.visible && !airMode && !regionMode && !climateMode && !stormMode && (!windMode||!wind?.group.visible)){
      renderer.render(scene,cam);
      return;
    }
    if(following||ferryMode||sharkMode){
      renderer.render(scene,cam);
      renderer.autoClear=false;
      renderer.render(effects,cam);
      renderer.autoClear=true;
      return;
    }
    if(renderer.capabilities.isWebGL2){
      renderer.getDrawingBufferSize(viewSize);
      const {x:w,y:h}=viewSize;
      if(!cachedView||cachedView.width!==w||cachedView.height!==h){
        if(cachedView)cachedView.dispose();
        cachedView=new THREE.WebGLRenderTarget(w,h,{depthTexture:new THREE.DepthTexture(w,h)});
        cachedView.texture.colorSpace=THREE.SRGBColorSpace;
        backdropMaterial.uniforms.image.value=cachedView.texture;
        backdropMaterial.uniforms.depth.value=cachedView.depthTexture;
        needsBackground=true;
      }
      if(needsBackground){
        renderer.setRenderTarget(cachedView);
        renderer.render(scene,cam);
        renderer.setRenderTarget(null);
        needsBackground=false;
      }
      const photo=traffic.group.visible&&!stormMode&&!budget&&coast.uniforms.uStudy.value===0;
      backdropMaterial.uniforms.pixel.value.set(photo?1/w:0,1/h);
      const optics=backdropMaterial.uniforms;
      optics.cameraBasis.value.setFromMatrix4(cam.matrixWorld);
      optics.lens.value.set(1/cam.projectionMatrix.elements[0],1/cam.projectionMatrix.elements[5]);
      renderer.render(composite,cam);
    }else{
      renderer.render(scene,cam);
    }
    renderer.autoClear=false;
    if(stormMode)storm.setBackground(budget ? null : cachedView);
    renderer.render(effects,cam);
    renderer.autoClear=true;
  }
  let landscapePose;
  let noteTimeout, calculationToken=0;
  function notice(message,duration=2400){
    clearTimeout(noteTimeout);
    el('notice').textContent=message;
    el('notice').hidden=false;
    if(duration) noteTimeout=setTimeout(()=>el('notice').hidden=true,duration);
  }
  // Keep navigation controls outside WebGL so photos contain just the city.
  const cameraBar=el('cameraBar');
  let orbit=false,shoot=false;
  function orbiting(active){
    const changed=orbit!==active;
    if(active&&sharkMode)unfollow();
    orbit=active;
    el('cameraOrbit').setAttribute('aria-pressed',String(active));
    el('cameraOrbit').textContent=active?'회전 정지':'자동 회전';
    if(changed)resize();
  }
  function photoMode(on){
    orbiting(false);
    if(on){
      if(!sharkMode)unfollow();
      marker.visible=false;
    }else{
      el('cameraLight').value='';
      el('cameraLens').value=String(defaultLens);
      setLens();
      updateLighting();
      inspect();
    }
    document.body.classList.toggle('photograph',on);
    cameraBar.hidden=!on;
    el('photo').setAttribute('aria-pressed',String(on));
    el(on?'cameraExit':'photo').focus({preventScroll:true});
    repaint();
  }
  const defaultLens=cam.fov;
  function setLens(){
    cam.fov=Number(el('cameraLens').value);
    cam.updateProjectionMatrix();
    repaint();
  }
  el('cameraLens').onchange=setLens;
  el('cameraLight').onchange=()=>{updateLighting();repaint();};
  el('photo').onclick=()=>photoMode(true);
  el('cameraExit').onclick=()=>photoMode(false);
  el('cameraOrbit').onclick=()=>orbiting(!orbit);
  el('cameraSave').onclick=()=>{
    shoot=true;
    if(orbit)resize();else repaint();
  };
  function exportFrame(){
    shoot=false;
    canvas.toBlob(blob=>{
      if(!blob){el('cameraSave').textContent='다시 저장';return;}
      const link=document.createElement('a');
      link.href=URL.createObjectURL(blob);
      link.download='ECO-NEXUS-'+el('district').value+'-'+Date.now()+'.png';
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    },'image/png');
    if(orbit)resize();
  }
  function draw(now) {
    pending=false;
    const automatic=!editor.active&&windMode&&!paused&&wind?.group.visible;
    const dt=Math.min(.16,Math.max(0,(now-lastRender)/1000));
    lastRender=now;
    if(orbit){
      yaw+=dt*.041;
      needsBackground=true;
    }
    const urbanView=!editor.active&&!airMode&&!windMode&&!climateMode&&!regionMode;
    traffic.group.visible=urbanView;
    const running=urbanView&&!trafficPaused&&!document.querySelector('dialog[open]');
    const raining=!editor.active && stormMode && storm.advance(dt);
    const dispersing=airMode&&!editor.active&&air.animate(dt);
    if(raining)pipes.animate(dt);
    const driving=running&&(!stormMode||raining);
    marine.group.visible=urbanView;
    if(driving)seaTime+=dt;
    if(urbanView){
      coast.uniforms.uTide.value=seaTime;
      marine.animate(seaTime);
      shark?.animate(seaTime,!stormMode&&coast.uniforms.uStudy.value===0);
    }
    if(sharkMode&&urbanView){
      const v=shark.state,t=v.age;
      const fade=THREE.MathUtils.smoothstep;
      // Start framing the launch during the approach. Follow the two
      // sections until the final bubbles disperse, then reacquire the shark.
      const cut=fade(t,-7.94,-.63)*(1-fade(t,10.7,16.7));
      const lift=fade(t,-.8,.72)*(1-fade(t,1.65,3.38));
      const focusZ=1.4+4.6*fade(t,.11,2.95)+2.1*lift;
      target.set(v.x,v.y,v.z).lerp(new THREE.Vector3(
        v.impact.x+Math.sin(v.bearing)*focusZ,v.impact.y+1.6+2.17*lift,
        v.impact.z+Math.cos(v.bearing)*focusZ),cut);
      const fixed=v.bearing+.33+.86*fade(t,-4.6,3.46)+.31*fade(t,3.46,11.5);
      const turn=v.angle+1.02;
      const bearing=turn+cut*Math.atan2(Math.sin(fixed-turn),Math.cos(fixed-turn));
      yaw+=Math.atan2(Math.sin(bearing-yaw),Math.cos(bearing-yaw))*Math.min(1,dt*3.2);
      pitch=.408-.104*cut+.17*fade(t,3.7,10.)*cut;
      distance=(33+6.5*cut+3.8*lift+8.*(1.-fade(t,-4.6,-.6))*cut)/Math.min(1,cam.aspect);
      needsBackground=true;
      const action=t< -5.3||t>=14?'강 하류 유영':t< -1.1?'선박 접근':t<.04?'수면 돌파':
        t<1.89?'선체 파손':t<3.45?'재입수':t<10.8?'선체 침몰':'잔해 표류';
      el('cityStats').textContent='메갈로돈 1마리 · '+action+' · 드래그로 종료';
    }else if(ferryMode&&urbanView){
      const v=marine.follow();
      target.set(v.x,4.1,-v.y);
      yaw=v.angle-Math.PI*.81;pitch=.278;distance=104;
      needsBackground=true;
      el('cityStats').textContent='여객선 추적 · '+(v.speed*1.94384).toFixed(1)+' kn · 드래그로 종료';
    }else if(following&&urbanView){
      const v=traffic.follow();
      if(v){
        const aim=v.angle-Math.PI/2;
        yaw+=Math.atan2(Math.sin(aim-yaw),Math.cos(aim-yaw))*Math.min(dt*9,1);
        target.set(v.x,v.z+1.04,-v.y);
        pitch=.32;distance=14.3;
        needsBackground=true;
        el('cityStats').textContent='차량 추적  ·  '+Math.round(v.speed*3.6)+' km/h  ·  드래그로 종료';
      }
    }
    cam.position.set(Math.sin(yaw)*Math.cos(pitch)*distance,Math.sin(pitch)*distance,
                     Math.cos(yaw)*Math.cos(pitch)*distance).add(target);
    const landZ=coast.ground(cam.position.x,-cam.position.z);
    cam.position.y=Math.max(cam.position.y,landZ+(following?1.8:6));
    cam.lookAt(target);
    const photo=urbanView&&!stormMode&&!budget&&coast.uniforms.uStudy.value===0;
    scene.fog.density=(photo ? .000056 : clearDensity)*Math.min(1,4780/distance);
    span=distance*2*Math.tan(THREE.MathUtils.degToRad(cam.fov/2));
    const north=Math.atan2(Math.sin(yaw),Math.cos(yaw)*Math.sin(pitch));
    el('compass').firstElementChild.style.transform='rotate('+north+'rad)';
    pin.scale.setScalar(span*.006);
    rim.scale.setScalar(span*.008);
    if(automatic){
      windTime+=dt;
      wind.animate(windTime);
    }
    coast.clouds.visible=urbanView&&!stormMode;
    people.group.visible=urbanView;
    if(urbanView){
      traffic.animate(driving?dt:0,cam,budget,trafficDepth);
      people.animate(driving?dt:0,cam,budget,trafficDepth);
      daylight.animate(seaTime);
    }
    renderView();
    if(shoot)exportFrame();
    if(automatic || raining || driving || dispersing || orbit) repaint(false);
  }
  function repaint(updateScene=true){
    if(updateScene)needsBackground=true;
    if(!pending) {
      pending=true;
      requestAnimationFrame(draw);
    }
  }
  function resize(){
    cam.aspect=innerWidth/innerHeight;
    cam.updateProjectionMatrix();
    // Reduce fill rate while orbiting. Still photos use the selected quality.
    const touring=orbit&&!shoot;
    renderer.setPixelRatio(touring?Math.min(devicePixelRatio,budget?.64:1):following?Math.min(devicePixelRatio,budget?.6:1):budget?Math.min(devicePixelRatio,.8):Math.min(1.65,devicePixelRatio));
    renderer.setSize(innerWidth,innerHeight);
    editor.resize();
    repaint();
  }
  function resetPose(){
    const small=Math.min(1,innerWidth/innerHeight/.97);
    target.set(190,51,-530);
    yaw=0.615;pitch=0.454;distance=3720/small;
    el('district').value='panorama';
  }
  function unfollow(){
    if(!following&&!ferryMode&&!sharkMode)return;
    if(sharkMode&&['megalodon','attack'].includes(el('district').value))el('district').value='panorama';
    el('replayStrike').hidden=true;
    sharkMode=false;
    if(ferryMode&&el('district').value==='ferry')el('district').value='haven';
    ferryMode=false;
    following=false;
    el('follow').setAttribute('aria-pressed','false');
    cityStats();
    distance=Math.max(55,distance);
    resize();
  }
  const travel={
    archipelago:[554,24,-390,-.49,.493,3740],harbourAir:[474,33,190,.34,.56,2820],haven:[500,8,-610,-.36,.32,796],metro:[110,45,55,-.26,.84,8600],core:[367,15,300,-.32,.86,1180],
    tower:[752,62,219,-.72,.39,585],bridge:[-100,28,280,-.83,.36,630],
    shore:[1320,36,-1600,-.5,.46,1480],west:[-2630,40,60,.36,.5,1910],
    east:[2810,45,615,-.42,.55,1900],road:[410,9,270,-.157,.526,91],walk:[410,9.5,270,.045,.219,37]
  };
  el('district').onchange=()=>{
    const requested=el('district').value;
    unfollow();
    el('district').value=requested;
    if(shark&&['megalodon','attack'].includes(el('district').value)){
      if(el('grid').getAttribute('aria-pressed')==='true')el('grid').click();
      if(!cameraBar.hidden)photoMode(false);
      sharkMode=true;
      el('replayStrike').hidden=false;
      if(el('district').value==='attack'){
        if(trafficPaused)el('stopCars').click();
        shark.restart(seaTime);
        shark.animate(seaTime,true);
      }
      if(shark.state.angle===undefined)shark.animate(seaTime,true);
      yaw=shark.state.angle+1.02;
      repaint();return;
    }
    if(el('district').value==='ferry'){ferryMode=true;repaint();return;}
    const pose=travel[el('district').value];
    if(!pose)resetPose();
    else{
      const [x,h,y,a,p,d]=pose;
      target.set(x,h,-y);yaw=a;pitch=p;distance=d/Math.min(1,cam.aspect);
    }
    repaint();
  };
  el('replayStrike').onclick=()=>{
    el('district').value='attack';
    el('district').onchange();
  };
  el('follow').onclick=()=>{
    if(following){unfollow();return;}
    if(sharkMode)unfollow();
    ferryMode=false;following=true;
    const v=traffic.follow();
    yaw=(v?.angle??0)-Math.PI/2;
    el('follow').setAttribute('aria-pressed','true');resize();
  };
  el('stopCars').onclick=()=>{
    trafficPaused=!trafficPaused;
    el('stopCars').textContent=trafficPaused?'▶':'Ⅱ';
    el('stopCars').setAttribute('aria-pressed',String(trafficPaused));
    el('stopCars').title=trafficPaused?'교통·수면 재생':'교통·수면 일시정지';
    el('stopCars').setAttribute('aria-label',el('stopCars').title);
    repaint(false);
  };
  function regionalPose(){
    const wide=activeScope()==='city';
    const mid=windMode||climateMode||airMode;
    target.set(wide?(mid?380:-360):(mid?120:-65),15,wide?(mid?-720:-495):-440);
    yaw=mid?0:-.056; pitch=wide?(windMode?1.05:1.26):1.24;
    distance=wide?(mid?14600:12200):4310;
    distance=Math.min(18300,distance/Math.min(1,cam.aspect));
    areaStats();
    repaint();
  }
  function home(){
    unfollow();
    if(regional()){regionalPose();return;}
    if(windMode){
      target.set(321,37,-387);
      yaw=-.46;pitch=.49;distance=442/Math.min(1,cam.aspect);
      repaint();return;
    }
    if(stormMode || climateMode){
      target.set(330,14,-267);
      yaw=-.22;pitch=.96;distance=1015/Math.min(1,cam.aspect);
    }else resetPose();
    repaint();
  }
  function housing(){
    unfollow();
    target.set(320,22,-400);
    yaw=-.53;pitch=.55;distance=windMode?478:401;
    repaint();
  }
  function locate(index){
    selected=index;
    const [x,y,z]=surface[index];
    target.set(x,z+18,-y);
    yaw=-.21;pitch=1.04;distance=335/Math.min(1,cam.aspect);
    inspect();
  }
  function overhead(){
    unfollow();
    if(activeScope()==='city')target.set(480,0,-1200);else if(regional())target.set(120,0,-440);else target.set(320,0,-320);
    yaw=0;pitch=Math.PI/2-.0001;distance=Math.min(18800,(regional()?(activeScope()==='city'?14700:3980):1130)/Math.min(1,cam.aspect));
    repaint();
  }
  function move(x,y){
    unfollow();
    target.x=clamp(target.x+x*Math.cos(yaw)+y*Math.sin(yaw),-5200,5600);
    target.z=clamp(target.z-x*Math.sin(yaw)+y*Math.cos(yaw),-4050,3250);
    target.y=Math.max(0,coast.ground(target.x,-target.z))+18;
    repaint();
  }
  function adjustZoom(factor) {
    unfollow();
    distance=clamp(distance*factor,23,19600);
    repaint();
  }
  function inspect(){
    pipeInfo();
    el('info').hidden=selected<0;
    if(stormMode) storm.syncCell(true);
    if(climateMode&&!regional()) climate.syncCell(true);
    marker.visible=selected>=0;
    if(selected>=0){
      const c=cells[selected],kind=cover(c,layout);
      const values=kind==='green'&&!(stormMode&&el('greenEffect').value==='resistance')?cells.find(t=>t.land_type==='grass'):c;
      el('kind').textContent=palette[kind];
      el('coord').textContent='('+c.i+', '+c.j+')';
      el('height').textContent=c.elevation_m.toFixed(2)+' m';
      el('sealed').textContent=Math.round(values.impervious_fraction*100)+'%';
      el('rate').textContent=values.ksat_mm_h+' mm/h';
      const [x,y,z]=surface[selected];
      marker.position.set(x,z,-y);
      const b=city.buildings.find(b=>b.cell===selected);
      const h=(b?.h??10)+10;
      stem.scale.y=h;
      stem.position.y=h*.5;
      pin.position.y=rim.position.y=h;
    }
    repaint();
  }
  function pickCell(e) {
    ray.setFromCamera(new THREE.Vector2(e.clientX/innerWidth*2-1,1-e.clientY/innerHeight*2),cam);
    if(regional()){
      let p=ray.intersectObjects([coast.core,coast.landMesh,coast.river],false)[0]?.point;
      if(!p||p.y<0)p=ray.ray.intersectPlane(new THREE.Plane(new V(0,1,0),0),new V());
      if(!p)return;
      if(regionMode)region.inspect(p.x,-p.z);
      if(climateMode)climate.inspect(p.x,-p.z);
      if(airMode)air.inspect(p.x,-p.z);
      if(windMode&&wind===wideWind&&wind?.group.visible){
        windPoint=[p.x,-p.z];pointWind();
      }
      if(climateMode||airMode){
        const inside=gridIndex(p.x,-p.z,activeScope())>=0;
        marker.visible=inside;
        marker.position.set(p.x,Math.max(p.y,0),p.z);
        const h=atlasScopes[activeScope()].dx;
        stem.scale.y=h;stem.position.y=h*.5;pin.position.y=rim.position.y=h;
      }
      repaint();return;
    }
    if(stormMode&&pipes.group.visible){
      const inlet=pipes.pick(e.clientX,e.clientY,cam);
      if(inlet>=0){selected=inlet;inspect();return;}
    }
    const items=city.architecture.group.children.filter(mesh=>mesh.userData.pick);
    const hit=ray.intersectObjects([coast.core,coast.landMesh,coast.river,...items],false)[0];
    if(!hit)selected=-1;
    else if(hit.object.isInstancedMesh)selected=hit.object.userData.cells[hit.instanceId];
    else selected=coast.cellIndex(hit.point.x,-hit.point.z);
    if(selected<0)notice('실험 구역 안을 클릭하면 셀 정보가 표시됩니다.');
    inspect();
  }
  const windRows=['원본','A 하천 주변형','B 분산형','내 배치'].map((name,i)=>{
    const b=document.createElement('button');
    b.className='windRow';
    b.innerHTML='<span>'+name+'</span><strong>—</strong><span>—</span>';
    b.onclick=()=>choose(i);
    el('windRows').append(b);
    return b;
  });
  el('foldWind').onclick=()=>{
    el('windDetails').hidden=!el('windDetails').hidden;
    el('foldWind').setAttribute('aria-expanded',String(!el('windDetails').hidden));
    el('foldWind').textContent=el('windDetails').hidden?'+':'−';
  };
  if(innerWidth<760||innerHeight<555)el('foldWind').click();
  function differenceMode(){
    const state=el('windDiff').getAttribute('aria-pressed')==='true';
    el('windDiff').hidden=!regional();el('windKey').hidden=!regional()||!state;
    wideWind?.setDifference(state);
    repaint(false);
  }
  el('windDiff').onclick=()=>{
    const enable=el('windDiff').getAttribute('aria-pressed')!=='true';
    el('windDiff').setAttribute('aria-pressed',String(enable));differenceMode();
    if(enable&&!layout)notice('원본을 보고 있습니다. 비교할 녹지 배치를 선택하세요.');
  };
  function wideComparison(scope,direction,speed){
    wind=wideWind??=createWideWind(effects,coast,city);
    const {count,means,p90}=wind.update(scope,direction,speed,[0,1,2,3].map(city.windPlan),layout);
    el('sampleNote').textContent='지상 약 10 m · 기존 시가지 '+count.toLocaleString('ko-KR')+'칸 · '+atlasScopes[scope].dx+' m 격자';
    const delta=means[layout]-means[0];
    windRows.forEach((b,i)=>{
      b.children[1].textContent=means[i].toFixed(3);
      b.children[2].textContent=p90[i].toFixed(3);
    });
    el('windDelta').textContent=layout===0?'시가지 평균 비교의 기준이 되는 원본입니다.':
      !designArea(scope)&&!envSettings().wall&&layout===3?'현재 범위에 내 녹지가 없습니다. 녹지 설계에서 추가하세요.':
      '원본 대비 평균 '+(Math.abs(delta)<.00005?'차이 0.0001 m/s 미만':(delta>0?'+':'')+delta.toFixed(4)+' m/s');
    wind.group.visible=true;
    el('saveWind').onclick=()=>wideWind.save();
    el('saveWind').disabled=false;
    el('notice').hidden=true;
    pointWind();differenceMode();
    repaint();
  }
  async function compareWind(id,direction,speed) {
    try {
      const result=await wind.compare(direction,speed,[0,1,2,3].map(i=>city.windPlan(i)));
      if(!result||id!==calculationToken||!windMode)return;
      const {count,means,p90}=result;
      el('saveWind').disabled=false;
      el('saveWind').onclick=()=>{
        const csv=[['배치','추가 녹지(m²)','진행 방향(도 동쪽 기준 반시계)','기준 풍속(m/s)','관측 높이(m)','공통 실외 지점 수','평균 수평 풍속(m/s)','90백분위 풍속(m/s)']];
        windRows.forEach((b,i)=>csv.push([b.children[0].textContent,[0,64000,64000,400*countGreen()][i],direction,speed,6,count,means[i],p90[i]]));
        const a=document.createElement('a');
        a.href=URL.createObjectURL(new Blob(['\uFEFF',csv.map(row=>row.join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
        a.download='ECO-NEXUS_wind_'+direction+'deg_'+speed+'ms.csv';
        document.body.appendChild(a);a.click();a.remove();
        setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      };
      el('sampleNote').textContent='지상 약 6 m · 공통 실외 '+count.toLocaleString('ko-KR')+'곳';
      windRows.forEach((b,i)=>{
        b.children[1].textContent=means[i].toFixed(3);
        b.children[2].textContent=p90[i].toFixed(3);
      });
      const delta=means[3]-means[0];
      el('windDelta').textContent=!countGreen()?'녹지를 설계하면 여기에 원본과의 차이가 표시됩니다.':
        Math.abs(delta)<.0005?planLabel()+'와 원본의 평균 차이가 0.001 m/s 미만입니다.':
        planLabel()+'의 평균이 원본보다 '+Math.abs(delta).toFixed(3)+' m/s '+(delta>0?'높습니다.':'낮습니다.');
    } catch(error) {
      if(id===calculationToken)el('windDelta').textContent='비교 계산을 마치지 못했습니다. 방향을 바꿔 다시 시도해 주세요.';
      console.error(error);
    }
  }
  function resolveWind(){
    const id=++calculationToken;
    const scope=activeScope();
    el('windTitle').textContent=regional()?'시가지 풍속 비교':'주거지 풍속 비교';
    el('windMethod').textContent=regional()?'지형 흐름 근사':'3D 근사 모형';
    el('windProbe').hidden=true;
    if(!regional())el('windKey').hidden=el('windDiff').hidden=true;
    el('saveWind').disabled=true;
    windRows.forEach((b,i)=>{
      b.setAttribute('aria-pressed',String(i===layout));
      b.children[1].textContent=b.children[2].textContent='—';
    });
    el('windDelta').textContent='네 배치 계산 중…';
    notice('바람길 계산 중…',0);
    if(wind)wind.group.visible=false;
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if(id!==calculationToken||!windMode)return;
      const direction=+el('direction').value,speed=+el('speed').value;
      if(scope!=='core'){
        try {wideComparison(scope,direction,speed);}
        catch(err){console.error(err);notice('바람길 계산을 완료하지 못했습니다.');el('windDelta').textContent='범위를 다시 선택하세요.';}
        return;
      }
      wind=coreWind??=createWindLayer(effects,city.buildings,coast.ground,city.treePoints());
      wind.update(direction,speed,city.treePoints(),city.buildings);
      wind.group.visible=true;
      el('notice').hidden=true;
      repaint();
      compareWind(id,direction,speed);
    }));
  }
  function choose(mode) {
    layout=mode;
    document.querySelector('[data-mode="3"]').textContent=planLabel();
    windRows[3].children[0].textContent=planLabel();
    for(const b of document.querySelectorAll('[data-mode]')){
      b.setAttribute('aria-pressed',String(+b.dataset.mode===mode));
    }
    city.setLayout(mode);
    cityStats();
    city.analysis(windMode);
    updateLighting();
    areaStats();
    renderer.shadowMap.needsUpdate=true;
    if(windMode)resolveWind();
    if(stormMode)storm.sync();
    if(climateMode)climate.sync();
    if(regionMode)region.sync();
    if(airMode)air.sync();
    inspect();
  }
  el('editRegion').onclick=el('editGreen').onclick=()=>{
    if(editor.active)return;
    unfollow();
    if(airMode)air.setActive(false);
    if(regionMode)region.setActive(false);
    ++calculationToken;
    clearTimeout(noteTimeout);
    el('notice').hidden=true;
    if(wind)wind.group.visible=false;
    if(stormMode)storm.setActive(false);
    if(climateMode)climate.setActive(false);
    marker.visible=false;
    city.setLayout(0);
    city.analysis(false);
    coast.uniforms.uAnalysis.value=0;
    coast.uniforms.uStudy.value=0;
    renderer.shadowMap.needsUpdate=true;
    lab.beforeEdit();
    const broad=!airMode&&!stormMode&&!climateMode&&!windMode&&!regionMode&&
      ['panorama','archipelago','harbourAir','metro','east','west','shore','haven','ferry','megalodon','attack'].includes(el('district').value);
    editor.open(broad?'city':activeScope());
    updateLighting();
    repaint();
  };
  function finishEditing(apply,changed,saved,scope){
    lab.afterEdit(apply,changed);
    coast.uniforms.uStudy.value=el('grid').getAttribute('aria-pressed')==='true'?1:0;
    coast.uniforms.uAnalysis.value=windMode?1:0;
    const switched=apply&&scope!==activeScope();
    if(apply){
      sharedScope=scope;
      if(windMode)el('windScope').value=scope;
      if(climateMode)el('climateScope').value=scope;
      if(airMode)el('airScope').value=scope==='core'?'region':scope;
      if(scope!=='core')el('rgScope').value=scope;
      if(switched){selected=-1;windPoint=null;}
    }
    choose(apply?3:layout);
    if(stormMode)storm.setActive(true);
    if(climateMode)climate.setActive(true);
    if(airMode)air.setActive(true);
    if(climateMode||windMode||airMode){
      if(switched)home();
    }else if(regionMode){
      region.setActive(true,true);
      if(apply&&scope!=='core')regionalPose();
    }else if(apply&&scope!=='core'){
      mode('region');
    }
    if(apply&&!windMode){
      if(!stormMode&&!climateMode&&!regionMode&&!airMode)homeDesign();
      notice(saved?atlasScopes[scope].label+' 적용 · '+designArea(scope).toLocaleString('ko-KR')+' m²':'적용했습니다. 브라우저 저장이 차단돼 이 창에서만 유지됩니다.');
    }
    if(!saved&&windMode)el('area').title='브라우저 저장이 차단돼 이 창에서만 유지됩니다.';
  }
  function homeDesign(){
    target.set(324,15,-280);yaw=-.2;pitch=.83;distance=1110/Math.min(1,cam.aspect);
    repaint();
  }
  function weather(rain) {
    const cover=stormMode?Math.min(.99, .22+.78*Math.sqrt(rain/135)):0;
    if(cover===stormCover && stormMode)return;
    stormCover=cover;
    coast.uniforms.uCloudCover.value=cover;
    skyLight.intensity=windMode?1.75:1.07+cover*.46;
    sun.intensity=windMode?1.75:3.28-cover*2.08;
    sun.color.setHex(0xfff0d5).lerp(new THREE.Color(0xd8ebff),cover);
    scene.fog.color.setHex(0x94bfdf).lerp(new THREE.Color(0x98b4c7),cover);
    clearDensity=.000076+cover*.000216;
    updateLighting();
    repaint();
  }
  function mode(next){
    if(el(next).getAttribute('aria-pressed')==='true')return;
    unfollow();
    if(!cameraBar.hidden)photoMode(false);
    if(!airMode&&!windMode&&!stormMode&&!climateMode&&!regionMode)landscapePose={target:target.clone(),yaw,pitch,distance};
    ++calculationToken;
    clearTimeout(noteTimeout);
    el('notice').hidden=true;
    if(wind)wind.group.visible=false;
    windPoint=null;
    if(next==='wind')el('windScope').value=sharedScope;
    if(next==='climate')el('climateScope').value=sharedScope;
    if(next==='air'){
      if(sharedScope==='core')sharedScope='region';
      el('airScope').value=sharedScope;
    }
    if(next==='region'){
      if(sharedScope==='core')sharedScope='region';
      el('rgScope').value=sharedScope;
    }
    airMode=next==='air';
    document.body.classList.toggle('air',airMode);
    windMode=next==='wind';
    stormMode=next==='flood';
    climateMode=next==='climate';
    regionMode=next==='region';
    document.body.classList.toggle('region',regionMode);
    el('cityTravel').hidden=next!=='landscape';
    el('extent').textContent=regionMode?'광역 계산 2.56 × 2.56 km':'실험 구역 640 × 640 m';
    document.body.classList.toggle('climate',climateMode);
    document.body.classList.toggle('wind',windMode);
    document.body.classList.toggle('flood',stormMode);
    for(const id of ['wind','landscape','flood','climate','region','air'])el(id).setAttribute('aria-pressed',String(id===next));
    el('flow').hidden=el('windResults').hidden=!windMode;
    el('lowland').hidden=!stormMode;
    selected=-1;
    if(stormMode&&!storm)storm=createStormController(effects,coast,cam,repaint,choose,weather,locate,onPipes);
    storm?.setActive(stormMode);
    if(climateMode&&!climate)climate=createClimateController(effects,coast,repaint,choose,()=>storm?.getInfiltration()??null);
    climate?.setActive(climateMode);
    if(airMode&&!air)air=createAirController(effects,coast,repaint,choose,city,traffic);
    air?.setActive(airMode);
    if(regionMode&&!region)region=createRegionController(effects,coast,repaint,regionalPose,notice);
    region?.setActive(regionMode,regionMode&&lastWideRain);
    if(regionMode)lastWideRain=true;
    if(stormMode)lastWideRain=false;
    areaStats();
    if(!stormMode)weather(0);
    inspect();
    coast.uniforms.uAnalysis.value=windMode?1:0;
    city.analysis(windMode);
    updateLighting();
    renderer.shadowMap.needsUpdate=true;
    if(windMode){
      home();
      resolveWind();
    }else if(stormMode||climateMode||regionMode||airMode){
      home();
    }else{
      target.copy(landscapePose.target);
      ({yaw,pitch,distance}=landscapePose);
    }
    repaint();
  }
  for(const id of ['landscape','wind','flood','climate','region','air'])el(id).onclick=()=>mode(id);
  el('lowland').onclick=()=>{
    target.set(582,Math.max(0,coast.ground(582,53))+5,-53);
    yaw=.82;pitch=.54;distance=211/Math.min(1,cam.aspect);
    repaint();
  };
  el('speed').oninput=()=>{
    el('speedValue').textContent=el('speed').value+' m/s';
    if(windMode)resolveWind();
  };
  el('direction').onchange=resolveWind;
  el('pause').onclick=()=>{
    paused=!paused;el('pause').textContent=paused?'재생':'일시정지';
    repaint();
  };
  el('budget').onclick=()=>{
    budget=!budget;
    renderer.shadowMap.enabled=!budget;
    renderer.shadowMap.needsUpdate=true;
    el('budget').setAttribute('aria-pressed',String(budget));
    el('budget').querySelector('b').textContent=budget?'가볍게':'고화질';
    resize();
  };
  el('grid').onclick=()=>{
    const active=coast.uniforms.uStudy.value===0;
    coast.uniforms.uStudy.value=active?1:0;
    el('grid').setAttribute('aria-pressed',String(active));
    if(active){unfollow();overhead();}
    repaint();
  };
  el('hideInfo').onclick=()=>{selected=-1;inspect();};
  const pointers = new Map();
  let dragged=false;
  const separation = () => {
    const [a,b] = Array.from(pointers.values());
    return Math.max(1,Math.hypot(b.x-a.x,b.y-a.y));
  };
  canvas.oncontextmenu = e=>e.preventDefault();
  canvas.onpointerdown = e=>{
    if(orbit)orbiting(false);
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,button:e.button});
    dragged=pointers.size>1;
  };
  canvas.onpointermove = e=>{
    const p=pointers.get(e.pointerId);
    if(!p) return;
    const dx=e.clientX-p.x,dy=e.clientY-p.y;
    if(!dragged && Math.abs(dx)+Math.abs(dy)<3) return;
    unfollow();
    dragged=true;
    const previous=pointers.size===2 ? separation() : 0;
    p.x=e.clientX;p.y=e.clientY;
    if(previous){
      adjustZoom(previous/separation());
    }else if(p.button!==0 || e.shiftKey){
      move(-dx*span/innerHeight,-dy*span/innerHeight/Math.sin(pitch));
    }else{
      yaw-=dx*.007;
      pitch=clamp(pitch+dy*.006,.13,Math.PI/2-.0001);
      repaint();
    }
  };
  canvas.onpointerup=e=>{
    if(cameraBar.hidden && pointers.has(e.pointerId) && !dragged && e.button===0) pickCell(e);
    pointers.delete(e.pointerId);
  };
  canvas.onpointercancel=e=>pointers.delete(e.pointerId);
  canvas.onwheel=e=>{
    e.preventDefault();
    adjustZoom(Math.exp(clamp(e.deltaY,-240,240)*.0017));
  };
  document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>choose(+b.dataset.mode));
  el('plus').onclick=()=>adjustZoom(1/1.32);
  el('minus').onclick=()=>adjustZoom(1.32);
  el('home').onclick=home;
  el('topview').onclick=overhead;
  el('focus').onclick=housing;
  el('compass').onclick=()=>{yaw=0;repaint();};
  el('help').onclick=()=>el('guide').showModal();
  el('close').onclick=()=>el('guide').close();
  el('guide').addEventListener('close',()=>repaint(false));
  window.addEventListener('keydown',e=>{
    if(editor.active){editor.key(e);return;}
    if(document.querySelector('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey) return;
    if(!cameraBar.hidden){
      if(e.key==='Escape'||e.key.toLowerCase()==='p')photoMode(false);
      return;
    }
    if(e.target?.matches?.('input[type=number],select'))return;
    if(e.key.toLowerCase()==='p'&&el('photo').getClientRects().length){photoMode(true);return;}
    const speed=span*.04;
    const actions = {
      '1':()=>choose(0),'2':()=>choose(1),'3':()=>choose(2),
      '4':()=>choose(3),g:()=>el('editGreen').click(),c:()=>mode(climateMode?'landscape':'climate'),
      r:home,h:overhead,f:housing,v:()=>mode(windMode?'landscape':'wind'),
      t:()=>mode(stormMode?'landscape':'flood'),
      m:()=>mode(regionMode?'landscape':'region'),
      ' ':()=>{if(windMode||stormMode){e.preventDefault();if(!e.repeat)el(windMode?'pause':'playStorm').click();}},
      w:()=>move(0,-speed),s:()=>move(0,speed),
      a:()=>move(-speed,0),d:()=>move(speed,0)
    };
    const action=actions[e.key.toLowerCase()];
    if(action) action();
  });
  window.addEventListener('resize',resize);
  window.addEventListener('storm-ready',()=>{ if(climateMode&&!editor.active)climate.sync(); });
  function refreshProposal(show=false){
    cells.forEach((c,k)=>c.green_custom=userPlots[coreLot(k)]);
    city.invalidateLayout();
    refreshRoofAreas(city.windPlan(3).buildings);
    storm?.invalidateLayout();
    climate?.invalidateLayout();
    region?.invalidateLayout();
    wideWind?.invalidate();
    air?.invalidateLayout();
    if(!editor.active)choose(show?3:layout);
    repaint();
  }
  lab=createLab(city,traffic,refreshProposal,choose,repaint,()=>{
    if(regionMode)region.setActive(false);
    if(regionMode)region.setActive(true,true);
    lastWideRain=true;
  },(x,y,size)=>{
    unfollow();
    if(airMode||windMode||climateMode||regionMode||stormMode)mode('landscape');
    target.set(x,Math.max(0,coast.ground(x,y)),-y);
    yaw=-.18;pitch=.88;distance=clamp(size*1.7/Math.min(1,cam.aspect),450,15400);
    repaint();
  },()=>{if(!lastWideRain)copyRainConditions();});
  refreshRoofAreas(city.windPlan(3).buildings);
  resize();
  resetPose();
  if(layout===3&&designArea('city')===designArea('core'))homeDesign();
  choose(layout);
  function openRiverScene(){
    if(!shark||!['#megalodon','#attack'].includes(location.hash))return;
    if(editor.active||document.querySelector('dialog[open]'))return;
    if(regionMode||windMode||climateMode||airMode||stormMode)mode('landscape');
    el('district').value=location.hash.slice(1);
    el('district').onchange();
  }
  window.addEventListener('hashchange',openRiverScene);
  openRiverScene();
  backdrop.hidden=true;
}
try {
  initialize();
} catch(error) {
  backdrop.hidden=false;
  backdrop.textContent='3D 지도를 열 수 없습니다. Chrome이나 Edge에서 하드웨어 가속과 WebGL 지원을 확인해주세요.';
  console.error(error);
}
