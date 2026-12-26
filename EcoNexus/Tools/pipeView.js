// X-ray layer. The network and frame arrays share one road-cell node order.
// Centre lines follow pipe inverts. A minimum on-screen width, the markers
// and the travelling pulses are visual aids, independent of hydraulic scale.
function createPipeView(effects, coast) {
  const nodes = createDrainNetwork(cells);
  const lookup = new Map(nodes.map((p,i)=>[p.cell,i]));
  const group = new THREE.Group();
  group.name = 'Storm sewer · underground';
  group.visible = false;
  group.renderOrder = 20;
  effects.add(group);
  const uniforms = {
    pipeTime:{value:0}, screenSize:{value:new THREE.Vector2(1366,768)},
    normalColor:{value:new THREE.Color('#43cffa')},
    highColor:{value:new THREE.Color('#ffba47')},
    overflowColor:{value:new THREE.Color('#ff5361')},
    offColor:{value:new THREE.Color('#a1b4c2')}
  };
  const shade = `
    uniform vec3 normalColor, highColor, overflowColor, offColor;
    uniform float pipeTime;
    varying vec4 state;
    vec3 status(){
      if (state.x < 0.) return offColor;
      if (state.w > 0.) return overflowColor;
      return state.x >= .8 ? highColor : normalColor;
    }
  `;
  // x = fraction of full pipe volume (-1 for off), y = outflow,
  // z = local inlet flow, w = local surcharge, all three rates in m³/s.
  const hydraulics = new THREE.InstancedBufferAttribute(new Float32Array(nodes.length*4),4);
  hydraulics.setUsage(THREE.DynamicDrawUsage);
  const tubeState = new THREE.InstancedBufferAttribute(new Float32Array(nodes.length*8),4);
  tubeState.setUsage(THREE.DynamicDrawUsage);
  const reaches = new THREE.CylinderGeometry(1,1,1,16,1,true);
  reaches.setAttribute('pipeData',tubeState);
  const travel = new THREE.InstancedBufferAttribute(new Float32Array(nodes.length*4),2);
  reaches.setAttribute('route',travel);
  const tubes = new THREE.InstancedMesh(reaches,new THREE.ShaderMaterial({
    transparent:true,depthTest:false,depthWrite:false,uniforms,
    vertexShader:`
      attribute vec4 pipeData;
      attribute vec2 route;
      uniform vec2 screenSize;
      varying vec3 radial, eye;
      varying vec4 state;
      varying vec2 along;
      void main(){
        state = pipeData;
        mat4 m = modelViewMatrix * instanceMatrix;
        vec3 centre = (m * vec4(0.,position.y,0.,1.)).xyz;
        vec3 offset = mat3(m) * vec3(position.x,0.,position.z);
        float radius = length(offset);
        radial = offset / radius;
        float pixel = max(0.,-2.*centre.z) / (screenSize.y * projectionMatrix[1][1]);
        float width = mix(1.52 + radius*2.5, 1.28, route.y);
        float size = max(radius, min(3.4,pixel*width));
        vec3 p = centre + radial*size;
        eye = -p;
        along = vec2((position.y+.5)*length(m[1].xyz)-route.x,route.y);
        gl_Position = projectionMatrix * vec4(p,1.);
      }
    `,
    fragmentShader:shade+`
      varying vec3 radial, eye;
      varying vec2 along;
      void main(){
        vec3 n = normalize(radial);
        vec3 v = normalize(eye);
        float face = abs(dot(n,v));
        float exposure = .55+.45*dot(n,normalize(vec3(-.32,.67,.72)));
        float gleam = pow(max(0.,dot(n,normalize(v+vec3(-.25,.52,.1)))),20.);
        float rim = smoothstep(.30,.73,face);
        vec3 tint = status();
        vec3 shell = tint * (.32+.79*exposure) * (.66+.34*clamp(state.x,0.,1.));
        shell += vec3(.22)*gleam;
        // Distances to the outfall align the pulse at adjacent pipe ends.
        // A shaft runs downward into the main, or upward if surcharging.
        bool shaft = along.y>.5;
        float flow = shaft ? max(state.z,state.w) : state.y;
        float direction = shaft && state.w>0. ? -1. : 1.;
        float wavelength = shaft ? 6. : 49.;
        float arc = fract(along.x/wavelength - direction*pipeTime*(shaft ? 1.3 : .59));
        float glint = 1.-smoothstep(.01,.13,abs(arc-.5));
        float strength = smoothstep(.00001,.001,flow);
        shell = mix(shell,vec3(1.),glint*strength);
        gl_FragColor = vec4(mix(vec3(.002,.018,.042),shell,rim),.97);
        #include <colorspace_fragment>
      }
    `
  }),nodes.length*2);
  tubes.name = 'Sewer mains and inlet shafts';
  tubes.renderOrder = 21;

  // A dark outer rim keeps each grate visible against pale road markings.
  const markers = new THREE.PlaneGeometry(2,2);
  markers.setAttribute('pipeData',hydraulics);
  const inlets = new THREE.InstancedMesh(markers,new THREE.ShaderMaterial({
    transparent:true,depthTest:false,depthWrite:false,uniforms,
    vertexShader:`
      attribute vec4 pipeData;
      uniform vec2 screenSize;
      varying vec4 state;
      varying vec2 local;
      varying float radius;
      void main(){
        state = pipeData;
        vec4 pos = projectionMatrix * modelViewMatrix * instanceMatrix[3];
        float scale = .5*screenSize.y*projectionMatrix[1][1]/max(pos.w,.1);
        radius = clamp(min(4.6*scale,max(.72*scale,3.8)),1.1,15.);
        local = position.xy * (state.w>0. ? 2.55 : 1.26);
        pos.xy += local*radius*2./screenSize * pos.w;
        gl_Position = pos;
      }
    `,
    fragmentShader:shade+`
      varying vec2 local;
      varying float radius;
      void main(){
        float r = length(local);
        float aa = .57/radius;
        vec3 tint = status();
        vec3 backing = vec3(.003,.016,.035);
        float light = step(.00001,state.z);
        vec3 grate = mix(backing,tint,.30+.47*light);
        if(radius>5.5 && r<.53) {
          float bars = smoothstep(.20,.30,abs(fract(local.x*3.6)-.5));
          grate = mix(backing,tint,bars);
        }
        float alpha = 1.-smoothstep(1.-aa,1.+aa,r);
        vec3 col = mix(grate,tint,smoothstep(.43-aa,.43+aa,r));
        col = mix(col,backing,smoothstep(.82-aa,.82+aa,r));
        if(state.w>0. && r>1.){
          float phase = fract(pipeTime*1.12);
          float ring = abs(r-1.22-phase*1.12);
          alpha = (1.-smoothstep(.09,.1+aa,ring))*(1.-.60*phase);
          col = overflowColor;
        }
        gl_FragColor = vec4(col,alpha);
        #include <colorspace_fragment>
      }
    `
  }),nodes.length);
  inlets.name = 'Storm drains and overflow warnings';
  inlets.renderOrder = 22;
  const matrix = new THREE.Matrix4(), transform = new THREE.Object3D();
  const axis = new THREE.Vector3(0,1,0), tangent = new THREE.Vector3();
  function reach(i,start,end,radius,distance,shaft) {
    tangent.subVectors(end,start);
    const length = tangent.length();
    transform.position.lerpVectors(start,end,.5);
    transform.quaternion.setFromUnitVectors(axis,tangent.normalize());
    transform.scale.set(radius,length,radius);
    transform.updateMatrix();
    tubes.setMatrixAt(i,transform.matrix);
    travel.setXY(i,distance,+shaft);
  }
  nodes.forEach((p,i)=>{
    const start = new THREE.Vector3(p.x,p.invert+p.diameter/2,-p.y);
    const end = new THREE.Vector3(p.toX,p.toInvert+p.diameter/2,-p.toY);
    const rim = new THREE.Vector3(p.x,coast.ground(p.x,p.y)+.22,-p.y);
    let distance = 0;
    for(let j=i;j>=0;j=nodes[j].down) {
      const node = nodes[j];
      distance += Math.hypot(node.length,node.toInvert-node.invert);
    }
    reach(i,start,end,p.diameter/2,distance,false);
    reach(i+nodes.length,rim,start,.5,0,true);
    inlets.setMatrixAt(i,matrix.makeTranslation(rim.x,rim.y,rim.z));
  });
  tubes.onBeforeRender = inlets.onBeforeRender = renderer => renderer.getSize(uniforms.screenSize.value);
  group.add(tubes,inlets);

  let visible = false, active = false, current = null;
  function setVisible(on) {
    visible = !!on;
    group.visible = visible && active && !!current;
  }
  function setFrame(state,on) {
    active = !!on;
    current = state;
    setVisible(visible);
    if (!state) return;
    for(let i=0;i<nodes.length;i++){
      hydraulics.setXYZW(i,state.drainage ? state.pipeFill[i] : -1,
        state.pipeFlow[i],state.inletFlow[i],state.surchargeFlow[i]);
    }
    tubeState.array.set(hydraulics.array);
    tubeState.array.set(hydraulics.array,hydraulics.array.length);
    hydraulics.needsUpdate = tubeState.needsUpdate = true;
  }
  function animate(dt) {
    if(group.visible && dt>0) uniforms.pipeTime.value += dt;
  }
  function describe(index) {
    const i = lookup.get(index);
    if (i===undefined || !active) return '';
    if (!current) return '관로 계산 중';
    if (!current.drainage) return '관로 꺼짐';
    const overflow = current.surchargeFlow[i];
    const flow = overflow || current.inletFlow[i];
    const rate = Math.round(flow*1000);
    const amount = rate===0 && flow>0 ? '1 미만' : String(rate);
    return Math.round(current.pipeFill[i]*100)+'% · '+(overflow ? '역류 ' : '유입 ')+amount+' L/s';
  }
  // In x-ray mode a projected inlet can be in front of a building.
  const projected = new THREE.Vector3();
  function pick(x,y,camera){
    let nearest=-1, dist=9*9;
    if (!group.visible) return nearest;
    nodes.forEach((p,i)=>{
      inlets.getMatrixAt(i,matrix);
      projected.setFromMatrixPosition(matrix).project(camera);
      if(Math.abs(projected.z)>1) return;
      const d=((projected.x+1)*innerWidth*.5-x)**2+((1-projected.y)*innerHeight*.5-y)**2;
      if(d<dist) { dist=d; nearest=p.cell; }
    });
    return nearest;
  }
  return {group,setFrame,animate,setVisible,describe,pick};
}
