// Single CC0 Mint megalodon. Local +Z points towards the nose.
// See Content/Marine/README.md for the mesh layout and source.
function createMegalodon(parent,coast,graph){
  const data=Uint8Array.from(atob('/*MEGA_GEOMETRY*/'),c=>c.charCodeAt(0));
  const geometry=new THREE.BufferGeometry();
  const count=12894;
  const positions=new Float32Array(count*3);
  const packed=new Int16Array(data.buffer,0,count*3);
  for(let i=0;i<packed.length;i++)positions[i]=packed[i]/32000;
  geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
  geometry.setAttribute('normal',new THREE.BufferAttribute(new Int8Array(data.buffer,count*6,count*3),3,true));
  geometry.setAttribute('uv',new THREE.BufferAttribute(new Uint16Array(data.buffer,count*9,count*2),2,true));
  geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(data.buffer,count*13),1));
  const albedo=new THREE.TextureLoader().load('data:image/jpeg;base64,/*MEGA_SKIN*/');
  albedo.flipY=false;
  albedo.colorSpace=THREE.SRGBColorSpace;
  const material=new THREE.MeshStandardMaterial({map:albedo,roughness:.43,metalness:0,transparent:true,side:THREE.FrontSide});
  // Propagate a bending wave from the shoulders down to the caudal fin.
  // Rotate normals with the local centreline so highlights track the stroke.
  material.onBeforeCompile=shader=>{
    shader.uniforms.swimTime=coast.uniforms.uTide;
    shader.uniforms.waterLine=coast.uniforms.uSharkLevel;
    shader.vertexShader='uniform float swimTime; varying float sharkHeight;\n'+shader.vertexShader
      .replace('#include <beginnormal_vertex>',`
        #include <beginnormal_vertex>
        float tail=clamp((.24-position.z)/1.19,0.,1.);
        float phase=swimTime*3.52-4.71*tail;
        float bend=.39*pow(tail,1.32)*cos(phase);
        mat2 rotation=mat2(cos(bend),-sin(bend),sin(bend),cos(bend));
        objectNormal.xz=rotation*objectNormal.xz;
      `).replace('#include <begin_vertex>',`
        #include <begin_vertex>
        transformed.x+=.171*tail*tail*sin(phase);
        transformed.z+=.022*tail*tail*tail;
        transformed.y+=.018*tail*sin(phase*.5);
        sharkHeight=(modelMatrix*vec4(transformed,1.)).y;
      `);
    shader.fragmentShader='uniform float waterLine; varying float sharkHeight;\n'+shader.fragmentShader
      .replace('#include <opaque_fragment>',`
        float layer=clamp(waterLine-sharkHeight,0.,6.);
        outgoingLight*=exp(-layer*vec3(.35,.151,.092));
        outgoingLight+=vec3(.005,.061,.079)*(1.-exp(-layer*.46));
        outgoingLight*=1.+.28*exp(-abs(waterLine-sharkHeight)*3.);
        #include <opaque_fragment>
        float foamLine=1.-smoothstep(.01,.13,abs(waterLine-sharkHeight));
        float above=smoothstep(-.09,.06,sharkHeight-waterLine);
        float shimmer=sin(vViewPosition.x*2.87+vViewPosition.z*1.21+waterLine);
        gl_FragColor.rgb+=foamLine*vec3(.061,.095,.097);
        gl_FragColor.a=mix(.805*exp(-.15*layer)+.04*shimmer,1.,above);

      `);
  };
  const body=new THREE.Mesh(geometry,material);
  // Blend the underwater portion over the transparent river pass, so that
  // the moving animal never opens a clear hole down to the shallow bed.
  body.renderOrder=2;
  body.name='Megalodon';
  body.scale.setScalar(20/1.902);
  parent.add(body);

  // Read the actual ribbon vertices, including its vertical offset and
  // variable width. Choose a continuous pool clear of bridge decks.
  const vertices=coast.river.geometry.attributes.position;
  const spans=graph.spans.flatMap(s=>s.path.map(i=>graph.nodes[i]));
  let pool=[],longest=[];
  for(let i=0;i<vertices.count;i+=7){
    const x=vertices.getX(i+3),y=-vertices.getZ(i+3);
    if(y< -302||y>323||spans.some(p=>Math.hypot(p.x-x,p.y-y)<82)){
      pool=[];
      continue;
    }
    pool.push(i);
    if(pool.length>longest.length)longest=pool;
  }
  const loop=[],lengths=[0];
  if(longest.length<8){
    parent.remove(body);
    geometry.dispose();material.dispose();albedo.dispose();
    return null;
  }
  const center=(longest[0]+longest.at(-1))/14;
  const stretch=(longest.length-1)*.453;
  for(let i=0;i<=384;i++){
    const t=i*Math.PI/192,row=center+stretch*Math.sin(t);
    const k=Math.floor(row)*7,f=row-Math.floor(row),side=1.10*Math.cos(t);
    const at=(j,axis)=>THREE.MathUtils.lerp(vertices[axis](j+3),vertices[axis](j+(side<0?0:6)),Math.abs(side)/3);
    const coord=axis=>THREE.MathUtils.lerp(at(k,axis),at(k+7,axis),f);
    const pos=new THREE.Vector3(coord('getX'),coord('getY'),coord('getZ'));
    if(i)lengths.push(lengths[i-1]+pos.distanceTo(loop[i-1]));
    loop.push(pos);
  }
  const total=lengths.at(-1);
  function sample(s){
    const a=(s%total+total)%total;
    let l=0,r=loop.length-1;
    while(r-l>1){
      const m=(l+r)>>1;
      if(lengths[m]<a)l=m;else r=m;
    }
    return loop[l].clone().lerp(loop[r],(a-lengths[l])/(lengths[r]-lengths[l]));
  }
  // One strike per circuit. The model and target use the same river frame.
  const state={};
  const hitPoint=sample(7.3),along=sample(9).sub(sample(5));
  const bearing=Math.atan2(along.x,along.z);
  const encounter=createRiverEncounter(parent,coast,hitPoint,bearing);
  const period=total/5.7;
  const step=(t,a,b)=>THREE.MathUtils.smoothstep(t,a,b);
  const mix=THREE.MathUtils.lerp;
  let anchor=0;
  const timeFromStrike=t=>((t-anchor+period/2)%period+period)%period-period/2;
  function restart(t){
    // Rewind this encounter independently of vessel and traffic clocks.
    anchor=t+5.8;
  }
  restart(0);
  function animate(t,active){
    const u=timeFromStrike(t);
    const swim=u+5.8;
    // Smooth acceleration into the breach, followed by a glide. The added
    // distance fades to zero before the loop seam so speed stays continuous.
    const progress=Math.min(4,Math.max(0,u+2));
    const thrust=3.5*(progress-2/Math.PI*Math.sin(progress*Math.PI*.5));
    const travel=5.7*u+thrust-7+7*step(u,-9,-2)-7*step(u,3.,11.);
    const p=sample(travel),ahead=sample(travel+3),back=sample(travel-3);
    const angle=Math.atan2(ahead.x-back.x,ahead.z-back.z);
    const freeDive=1.51+.43*Math.sin(.79*swim)+1.61*(.5-.5*Math.cos(.29*swim));
    const flight=-1.42+11.3*u-4.905*u*u;
    const launch=step(u,-.33,0)*(1.-step(u,2.45,2.97));
    const preDive=step(u,-2.8,-.76)*(1.-step(u,-.76,.05));
    const dive=mix(freeDive+2.65*preDive+2.4*step(u,2.,2.9)*(1.-step(u,2.97,5.5)),-flight,launch);
    const surge=step(u,-.96,-.06)*(1.-step(u,2.48,3.51));
    const nose=Math.atan2(11.3-9.81*u,12.7);
    body.position.set(p.x,p.y-dive,p.z);
    body.rotation.set(-Math.atan2(ahead.y-back.y,6)-surge*nose,angle,
      .052*Math.sin(swim*1.76)+surge*.27*Math.sin(2.45*u),'YXZ');
    body.visible=active;
    coast.uniforms.uSharkLevel.value=p.y;
    coast.uniforms.uShark.value.set(p.x,p.z,Math.sin(angle),Math.cos(angle));
    coast.uniforms.uSharkStrength.value=active?(1.-surge)*THREE.MathUtils.clamp((4.6-dive)/2.4,0,1):0;
    encounter.update(u,active);
    Object.assign(state,{x:p.x,y:p.y,z:p.z,angle,age:u,breach:surge,height:p.y-dive,impact:hitPoint,bearing});
  }
  return {animate,state,body,restart,period};
}
