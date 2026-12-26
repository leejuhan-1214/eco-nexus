// Aviation lamps use a shared day/night signal. A small screen-sized
// halo keeps the marker visible at aerial scales with no point lights.
function cityObstructionLights(parent,markers,analysis={value:0}){
  if(!markers.length||typeof cityRadiance==='undefined')return;
  const geometry=new THREE.BufferGeometry();
  const positions=new THREE.BufferAttribute(new Float32Array(markers.length*3),3);
  geometry.setAttribute('position',positions);
  const material=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    uniforms:{uLights:cityRadiance.uLights,uAnalysis:analysis},
    vertexShader:`
      uniform float uLights,uAnalysis;
      varying float brightness;
      void main(){
        vec4 eye=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*eye;
        float range=max(.1,-eye.z);
        brightness=(1.-uAnalysis)*uLights*(1.-smoothstep(4300.,11000.,range));
        gl_PointSize=clamp(4.8+1420./range,4.8,26.);
      }`,
    fragmentShader:`
      varying float brightness;
      void main(){
        vec2 p=gl_PointCoord*2.-1.;
        float rr=dot(p,p);
        float halo=exp(-5.3*rr),lens=exp(-38.*rr);
        vec3 energy=vec3(1.,.021,.007)*halo*.38+vec3(1.,.26,.08)*lens;
        gl_FragColor=vec4(energy,brightness);
        #include <colorspace_fragment>
      }`
  });
  const lamps=new THREE.Points(geometry,material);
  lamps.name='Obstruction lights';
  function update(hidden){
    let n=0;
    for(const p of markers){
      if(p.plotId>=0 && hidden.has(p.plotId))continue;
      positions.setXYZ(n++,p.x,p.z,-p.y);
    }
    geometry.setDrawRange(0,n);
    positions.needsUpdate=true;
  }
  update(new Set());
  geometry.computeBoundingSphere();
  parent.add(lamps);
  return update;
}
function buildStreets(scene,graph,coast,block,segment){
  const {nodes,edges,spans}=graph;
  const verts=[],coords=[],distance=[],faces=[];
  function vert(x,y,z,u,v,w,mode,gap){
    verts.push(x,z,-y); coords.push(u,v,w,mode);distance.push(gap);
  }
  // The offset edges of two curved pieces meet on their angle bisector.
  // Leave a regular junction pad only at real intersections and tight bends.
  function bevel(a,b) {
    const p=nodes[a];
    if(p.arms.length!==2)return null;
    const q=nodes[p.arms[0]===b?p.arms[1]:p.arms[0]],r=nodes[b];
    const x=p.x-q.x,y=p.y-q.y,u=r.x-p.x,v=r.y-p.y;
    const len=Math.hypot(x,y)*Math.hypot(u,v),dot=x*u+y*v;
    return dot>len*.58 ? (x*v-y*u)/(len+dot) : null;
  }
  for(const edge of edges){
    const {a,b,width,angle,bridge,along,len,total,start,end}=edge;
    const A=nodes[a],B=nodes[b],r=width/2;
    const sx=-Math.sin(angle),sy=Math.cos(angle);
    const sidewalk=width<7?.29:width<11?1.35:1.92;
    const entry=bevel(a,b),exit=bevel(b,a);
    const junction=x=>Math.min(nodes[start].arms.length>=3?x-nodes[start].radius:30,
      nodes[end].arms.length>=3?total-x-nodes[end].radius:30);
    function point(x,d,z,mode){
      let offset=x;
      if(Math.abs(x)<.11&&entry!==null)offset=d*entry;
      if(Math.abs(len-x)<.11&&exit!==null)offset=len+d*exit;
      vert(A.x+sy*offset+sx*d,A.y-sx*offset+sy*d,A.z+x/len*(B.z-A.z)+z,along+x,d,width,mode+(raised?.125:0),junction(along+x));
    }
    function band(x0,x1,d0,d1,z0,z1,mode){
      const k=verts.length/3;
      point(x0,d0,z0,mode);point(x1,d0,z0,mode);
      point(x0,d1,z1,mode);point(x1,d1,z1,mode);
      faces.push(k,k+1,k+2,k+1,k+3,k+2);
    }
    const l=A.arms.length>=3?A.radius+.21:0,h=B.arms.length>=3?B.radius+.21:0;
    const raised=bridge||A.z-A.base>1.5||B.z-B.base>1.5;
    band(entry===null?-.09:0,exit===null?len+.09:len,-r,r,0,0,0);
    for(const sign of [-1,1]){
      if(len>l+h)band(l,len-h,sign*r,sign*(r+sidewalk),.1,.12,1);
      const side=(r+sidewalk)*sign;
      band(l,len-h,side,side,.12,raised?-1.55:-.85,2);
      band(l,len-h,sign*r,sign*r,.102,-.14,2);
      if(raised && len>l+h){
        const f=(r+sidewalk*.8)*sign;
        const x=A.x+sx*f+sy*l,y=A.y+sy*f-sx*l,endX=B.x+sx*f-sy*h,endY=B.y+sy*f+sx*h;
        const z=A.z+(B.z-A.z)*l/len,z1=B.z-(B.z-A.z)*h/len;
        segment(x,y,z+1.05,endX,endY,z1+1.05,.35,'#a2acaf');
        block((x+endX)*.5,(y+endY)*.5,(z+z1)*.5+.48,len-l-h+.15,.3,1.01,'#979d9d',angle);
      }
    }
    // The fixed furniture belongs to public sidewalks, never building lots.
    // Reserve the inner walking line and keep junctions and raised decks clear.
    if(!raised && width>=11 && len>l+h+8 && Math.abs(B.z-A.z)<len*.035){
      const key=(Math.imul(a,8191)^Math.imul(b,5333))>>>0;
      const pos=(l+len-h)*.5;
      if(key%5===0 && junction(along+pos)>9){
        const sign=key&4?1:-1, offset=sign*(r+.48);
        const x=A.x+sy*pos+sx*offset,y=A.y-sx*pos+sy*offset;
        const z=A.z+(B.z-A.z)*pos/len+.105;
        if(key&8){
          // Slatted bench on a pair of steel pedestals facing the pavement.
          for(const d of [-.59,.59])
            block(x+sy*d,y-sx*d,z+.19,.13,.42,.44,'#364145',angle);
          block(x,y,z+.443,1.76,.48,.097,'#926e51',angle);
          block(x-sign*sx*.20,y-sign*sy*.20,z+.685,1.76,.085,.41,'#805e43',angle);
        }else{
          block(x,y,z+.40,.48,.42,.82,'#465758',angle);
          block(x,y,z+.85,.425,.375,.10,'#1f292c',angle);
          block(x,y,z+.933,.50,.44,.076,'#808e8e',angle);
        }
      }
    }
    if(raised){
      band(0,len,-r-sidewalk,r+sidewalk,-1.5,-1.5,2);
      if(Math.round(along/len)%2===0&&A.z-A.base>1.7){
        const base=Math.max(-6,A.base);
        block(A.x,A.y,(A.z+base-1)*.5,2.3,width*.53,A.z-base,'#839092',angle);
        block(A.x,A.y,A.z-2.1,3.8,width+.1,1.46,'#b5bdc0',angle);
      }
    }else if(width>=8 && Math.round(along/len)%2===0 && !l){
      const off=(r+sidewalk*.53)*(Math.sin(A.x+A.y)>0?-1:1);
      const x=A.x+off*sx,y=A.y+off*sy;
      const height=width>=12?8.6:6.4;
      block(x,y,A.z+height*.5,.14,.14,height,'#525f64');
      block(x-sx*Math.sign(off)*.57,y-sy*Math.sign(off)*.57,A.z+height,.28,1.41,.155,'#c9ced2',angle);
    }
  }
  for(let index=0;index<nodes.length;index++){
    const n=nodes[index];
    if(n.arms.length===2&&bevel(index,n.arms[0])!==null)continue;
    const r=n.radius+.12,k=verts.length/3;
    for(let i=0;i<16;i++){
      const a=i*Math.PI/8;
      vert(n.x+r*Math.cos(a),n.y+r*Math.sin(a),n.z+.017,0,0,0,n.z-n.base>1.5?3.125:3,0);
      if(i>=2)faces.push(k,k+i-1,k+i);
    }
  }
  // A horizontal strip flickers at oblique angles. A three-sided stay
  // retains a cross-section when the viewpoint is level with the deck.
  const stays=[],towerLights=[];
  for(const {path,width,cable,angle} of spans){
    if(!cable||path.length<12)continue;
    const ux=-Math.sin(angle),uy=Math.cos(angle),count=Math.min(Math.floor(path.length*.14),8);
    const height=45+count*4;
    for(const f of [.32,.68]){
      const i=Math.round((path.length-1)*f),n=nodes[path[i]],r=width*.5+1.2;
      for(const s of [-1,1]){
        const x=n.x+ux*r*s,y=n.y+uy*r*s;
        block(x,y,n.z+height*.5-1,3.55,2.1,height+6,'#e8e5d9',angle);
        towerLights.push({x,y,z:n.z+height+2.6});
        for(let j=-count;j<=count;j++)if(j){
          const q=nodes[path[i+j]],m=height*(.57+.41*Math.abs(j)/count);
          stays.push([new THREE.Vector3(x,n.z+m,-y),
            new THREE.Vector3(q.x+ux*r*s,q.z+.6,-q.y-uy*r*s)]);
        }
      }
      block(n.x,n.y,n.z+height-1,3.35,r*2,2.3,'#d7e0e2',angle);
      block(n.x,n.y,n.z+height*.42,2.5,r*2,2.65,'#d7e0e2',angle);
    }
  }
  cityObstructionLights(scene,towerLights,coast.uniforms?.uAnalysis);
  if(stays.length){
    const material=new THREE.MeshLambertMaterial({
      color:'#9fa9af',transparent:true,depthWrite:false
    });
    // Filter the coverage when a stay occupies less than a screen pixel.
    // Distant bridges keep the towers and road deck as their silhouette.
    material.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
        diffuseColor.a*=1.-smoothstep(470.,3100.,1./gl_FragCoord.w);
        #include <opaque_fragment>
      `);
    };
    const cables=new THREE.InstancedMesh(
      new THREE.CylinderGeometry(.192,.192,1,3,1,true),material,stays.length);
    const frame=new THREE.Object3D(),up=new THREE.Vector3(0,1,0);
    stays.forEach(([a,b],index)=>{
      frame.position.lerpVectors(a,b,.5);
      frame.scale.y=a.distanceTo(b);
      frame.quaternion.setFromUnitVectors(up,b.sub(a).normalize());
      frame.updateMatrix();
      cables.setMatrixAt(index,frame.matrix);
    });
    cables.name='Bridge stays';
    scene.add(cables);
  }
  const mains=edges.filter(e=>e.width===15&&nodes[e.a].x<730&&nodes[e.a].x>=155&&nodes[e.a].y<730);
  for(const n of createDrainNetwork(cells)){
    const hor=[50,270,490].includes(n.y),rot=hor?0:Math.PI/2;
    const x=n.x+(hor?0:6.91),y=n.y-(hor?6.91:0);
    let nearest=Infinity,height=coast.ground(x,y)+.3;
    for(const e of mains){
      const a=nodes[e.a],b=nodes[e.b],dx=b.x-a.x,dy=b.y-a.y;
      const t=THREE.MathUtils.clamp(((x-a.x)*dx+(y-a.y)*dy)/(dx*dx+dy*dy),0,1);
      const d=(x-a.x-t*dx)**2+(y-a.y-t*dy)**2;
      if(d<nearest){nearest=d;height=a.z+(b.z-a.z)*t+.045;}
    }
    block(x,y,height,.99,.58,.06,'#242b30',rot);
    for(let j=-3;j<=3;j++)block(x+j*.124*Math.cos(rot),y+j*.124*Math.sin(rot),height+.04,.045,.54,.03,'#758085',rot);
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));
  geo.setAttribute('roadData',new THREE.Float32BufferAttribute(coords,4));
  geo.setAttribute('junction',new THREE.Float32BufferAttribute(distance,1));
  geo.setIndex(faces);
  geo.computeVertexNormals();
  const mat=new THREE.MeshLambertMaterial({side:THREE.DoubleSide});
  mat.onBeforeCompile=shader=>{
    shader.uniforms.roadNoise=coast.uniforms.uNoise;
    shader.uniforms.roadShade=coast.uniforms.uShade;
    shader.uniforms.uRoadWet=typeof cityRadiance!=='undefined' && cityRadiance.uWet || {value:0};
    shader.vertexShader='attribute vec4 roadData;attribute float junction;varying vec4 road;varying float distanceJ;varying vec2 roadPos;\n'+
      shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nroad=roadData;distanceJ=junction;roadPos=position.xz;');
    shader.fragmentShader=`
      uniform sampler2D roadNoise,roadShade;
      uniform float uRoadWet;
      varying vec4 road;
      varying float distanceJ;
      varying vec2 roadPos;
      // Average a finite stripe over one pixel. A 15 cm line must not
      // become a full bright pixel when seen from a kilometre away.
      float stripeCoverage(float d,float width,float span){
        float a=.5*span;
        return clamp((min(d+a,width*.5)-max(d-a,-width*.5))/span,0.,1.);
      }
    `+
      shader.fragmentShader.replace('#include <color_fragment>',`
        vec4 grit=texture2D(roadNoise,roadPos*.045);
        float broad=texture2D(roadNoise,roadPos*.0006).r;
        float aggregate=texture2D(roadNoise,roadPos*.129).b;
        // Aged asphalt scatters more sky light than recently resurfaced
        // lanes. Vary the binder by district, independently of the grain.
        float oxidation=smoothstep(.23,.8,broad*.63+grit.r*.37);
        vec3 paint=mix(vec3(.251,.268,.285),vec3(.368,.359,.346),oxidation)*
          (.73+.22*grit.b+.10*broad+.17*aggregate);
        vec2 spanRoad=max(vec2(.025),fwidth(road.xy));
        vec2 tangent=vec2(dFdx(road.x),dFdy(road.x));
        float directionJ=dot(tangent,vec2(dFdx(distanceJ),dFdy(distanceJ)));
        float r=road.z*.5;
        float d=abs(road.y);
        float grain=grit.b-.5;
        float distanceFade=smoothstep(.23,2.5,spanRoad.y);
        float axialVisibility=1.-smoothstep(1.8,7.,spanRoad.x);
        // Soft district shadows share the terrain pass. The central 2 km
        // already receive the higher-resolution light-space shadow map.
        vec2 planPos=roadPos*vec2(1.,-1.);
        vec2 radiusFromCore=abs(planPos-320.);
        // An eighth added to the material code denotes a raised deck.
        // Do not project the bridge's shadow back onto the bridge itself.
        float elevated=step(.07,fract(road.w+.015625));
        float blockLight=(1.-elevated)*texture2D(roadShade,planPos/12288.+.5).r*
          smoothstep(640.,1070.,max(radiusFromCore.x,radiusFromCore.y));
        if(road.w<.5){
          float laneWidth=road.z>=12.?r*.5:r;
          float lateral=abs(mod(d,laneWidth)-laneWidth*.5);
          float tread=abs(lateral-.71);
          float tracks=1.-smoothstep(.06,.53+spanRoad.y*.4,tread);
          float fine=1.-distanceFade;
          // Resurfacing follows individual lanes, while wheel marks wear
          // through the paint. Filter patch edges at aerial distances.
          float edge=1.-smoothstep(.28,.41+spanRoad.y*.14,abs(lateral/laneWidth-.24));
          float pavementRepair=smoothstep(.57,.67,grit.r)*edge*fine;
          paint*=1.-.14*tracks*fine-.16*pavementRepair;
          // Small tar repairs and cut lines are readable only near eye level.
          float fracture=abs(grit.g+.28*grit.r-.61);
          float tar=1.-smoothstep(.006,.018,fracture);
          paint*=1.-.25*tar*smoothstep(.48,.71,grit.b)*(1.-smoothstep(.06,.46,spanRoad.y));
          float film=clamp(.28+.48*grit.g+.35*tracks*fine,0.,1.)*uRoadWet;
          paint*=mix(vec3(1.),vec3(.68,.73,.79),film);
          paint*=1.-.37*smoothstep(r-.58,r,d);
          paint*=1.-.12*(1.-smoothstep(1.5,10.,abs(distanceJ-4.3)))*tracks*fine;
          float age=clamp(.76+.25*grain+.13*(broad-.5)-.16*tracks*fine,.43,.9);
          if(distanceJ>3.6){
            float line=stripeCoverage(d-.145,.119,spanRoad.y);
            if(road.z>6.9)paint=mix(paint,vec3(.91,.667,.195),line*age);
            float shoulder=stripeCoverage(d-r+.24,.133,spanRoad.y);
            float dash=stripeCoverage(d-r*.5,.128,spanRoad.y);
            float dashPhase=stripeCoverage(mod(road.x+1.7,8.)-4.,4.6,spanRoad.x);
            dash*=road.z>=12.?mix(.575,dashPhase,axialVisibility):0.;
            float stop=road.z>8.?stripeCoverage(distanceJ-3.88,.47,spanRoad.x)*axialVisibility:0.;
            float marking=max(max(dash,stop),shoulder);
            if(road.z>=11. && distanceJ>8. && distanceJ<13. && spanRoad.x<.57){
              // An approach is a right-hand lane whose junction distance
              // decreases along travel. Never stamp arrows on the exits.
              if(directionJ*road.y>.0){
                float alongArrow=distanceJ-9.0;
                float stem=stripeCoverage(lateral,.17,spanRoad.y)*
                  stripeCoverage(alongArrow-1.92,2.23,spanRoad.x);
                float head=stripeCoverage(lateral,clamp(alongArrow*.97,0.,1.),spanRoad.y)*
                  stripeCoverage(alongArrow-.57,1.13,spanRoad.x);
                marking=max(marking,max(stem,head)*(1.-smoothstep(.21,.57,max(spanRoad.x,spanRoad.y))));
              }
            }
            paint=mix(paint,vec3(.86,.873,.825),age*marking);
          }else if(distanceJ>.7&&distanceJ<3.1&&d<r-.33&&road.z>=8.){
            float zebra=stripeCoverage(mod(road.y+.2,1.13)-.27,.54,spanRoad.y);
            zebra=mix(.45,zebra,1.-smoothstep(.3,1.25,spanRoad.y));
            paint=mix(paint,vec3(.815,.815,.764),zebra*axialVisibility*age);
          }
        }else if(road.w<1.5){
          float walk=(road.z<7.?.29:road.z<11.?1.35:1.92);
          float widthFromCurb=d-r;
          float joint=abs(mod(road.x+.6,1.2)-.6);
          float pavers=abs(mod(widthFromCurb+.2,.4)-.2);
          paint=vec3(.536,.522,.481)*(.79+.17*grit.g+.18*broad-.13*uRoadWet);
          paint*=1.-(1.-smoothstep(0.,.045,min(joint,pavers)))*.24*(1.-distanceFade);
          float curb=stripeCoverage(widthFromCurb-.115,.22,spanRoad.y);
          paint=mix(paint,vec3(.655,.654,.618),curb);
          if(road.z>=11. && elevated<.5){
            // Tactile paving remains narrow and fades before it can alias.
            float pathTile=stripeCoverage(widthFromCurb-1.31,.28,spanRoad.y);
            float ribs=stripeCoverage(mod(widthFromCurb,.074)-.037,.026,spanRoad.y);
            float warning=1.-smoothstep(.09,.24,abs(distanceJ-1.8));
            float guide=max(pathTile,warning*axialVisibility)*(1.-smoothstep(.16,1.1,spanRoad.y));
            paint=mix(paint,vec3(.67,.563,.299)*(.92+.11*ribs+.09*grain),guide*.78);
          }
          paint*=.73+.27*smoothstep(0.,.36,walk-widthFromCurb);
        }else if(road.w<2.5)paint=vec3(.377,.392,.393)*(.91+grit.g*.15);
        paint*=mix(vec3(1.),vec3(.72,.78,.86),blockLight);
        diffuseColor.rgb=pow(paint,vec3(2.15));
      `);
  };
  // Use small index buffers sharing the original vertex attributes. At
  // street height only the visible part of the road network is drawn.
  const chunks=new Map();
  for(let i=0;i<faces.length;i+=3){
    const start=faces[i]*3;
    const key=Math.floor(verts[start]/930)*100+Math.floor(verts[start+2]/930);
    if(!chunks.has(key))chunks.set(key,[]);
    chunks.get(key).push(faces[i],faces[i+1],faces[i+2]);
  }
  const p=new THREE.Vector3();
  for(const indices of chunks.values()){
    const geometry=new THREE.BufferGeometry();
    geometry.attributes={...geo.attributes};
    geometry.setIndex(indices);
    const bounds=new THREE.Box3();
    for(const k of indices)bounds.expandByPoint(p.fromArray(verts,k*3));
    geometry.boundingSphere=bounds.getBoundingSphere(new THREE.Sphere());
    const mesh=new THREE.Mesh(geometry,mat);
    mesh.receiveShadow=true;
    mesh.name='Roads and bridge decks';
    scene.add(mesh);
  }
}
