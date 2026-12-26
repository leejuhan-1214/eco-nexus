// Distances in metres and time in real seconds. Road coordinates use east,
// north, deck height. The vehicle model's local +X points forward, +Z right.
function createTraffic(effects, graph) {
  const group = new THREE.Group();
  group.name = 'Street traffic';
  effects.add(group);
  let seed = 83023;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const clamp = THREE.MathUtils.clamp;
  const lengths = [4.54, 4.78, 5.22, 6.66, 9.3];
  const widths = [1.83, 1.94, 1.98, 2.22, 2.41];
  const nodes = graph.nodes.map(({x,y,z}) => ({
    x,y,z, roads:[], arms:[], crossing:[], width:0, phase:random()*28
  }));
  const roads = [], lanes = [], signals = [];
  for (const edge of graph.edges) {
    const a = nodes[edge.a], b = nodes[edge.b], width = edge.width;
    if (!a || !b || a === b || width < 6) continue;
    const length = Math.hypot(b.x-a.x,b.y-a.y);
    if (length < .1) continue;
    const road = {a,b,length,width,bridge:!!edge.bridge,
      overChannel:graph.nodes[edge.a].overChannel && graph.nodes[edge.b].overChannel};
    roads.push(road);
    a.roads.push(road);
    b.roads.push(road);
  }
  // Keep only roads with a way through. Parked cars and U-turns at a
  // dead end would otherwise occupy the same narrow strip of asphalt.
  for (const n of nodes) n.degree = n.roads.length;
  const ends = nodes.filter(n => n.degree === 1);
  while (ends.length) {
    const n = ends.pop();
    for (const r of n.roads) {
      if (r.skip) continue;
      r.skip = true;
      const other = r.a === n ? r.b : r.a;
      if (--other.degree === 1) ends.push(other);
    }
  }
  for (const n of nodes) {
    n.roads = n.roads.filter(r => !r.skip);
    for (const r of n.roads) n.width = Math.max(n.width, r.width);
    n.signal = n.roads.length >= 3 && n.width >= 12;
    // Begin the bend at the painted stop bar, leaving a clear crosswalk
    // and enough radius for the outer lane of a skewed intersection.
    n.cut = n.width * .5 + 4.35;
    if (n.roads.length===2) {
      const [r,s]=n.roads, a=r.a===n?r.b:r.a, b=s.a===n?s.b:s.a;
      const dot=((a.x-n.x)*(b.x-n.x)+(a.y-n.y)*(b.y-n.y))/(r.length*s.length);
      // Curves along a terraced road have no crossing traffic. Do not
      // reserve them as intersections or opposing queues can lock each other.
      n.through=dot<-.35 && (r.width>=12)===(s.width>=12);
      if (n.through) n.cut=2.2+(1+dot)*8.4;
    }
  }
  function direction(a,b,r) {
    const dx = (b.x-a.x)/r.length, dy = (b.y-a.y)/r.length;
    const slope = (b.z-a.z)/r.length;
    const scale=Math.min(1,r.length*.87/(a.cut+b.cut));
    const start = a.cut*scale, end = b.cut*scale;
    const arm = {a,b,dx,dy,road:r,tracks:[]};
    a.arms.push(arm);
    const count = r.width >= 12 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const offset = (i+.5)*r.width/(2*count);
      const lane = {
        a,b,dx,dy,slope,start,end,offset,arm,index:i,width:r.width,
        x:a.x+dx*start+dy*offset, y:a.y+dy*start-dx*offset, z:a.z+start*slope,
        length:r.length-start-end,
        // A long bus turning from the outer arterial lane sweeps its nose
        // past the centreline of a narrow two-way street. Set the opposing
        // queue back so its first vehicle leaves the full swept path clear.
        stopGap:r.width<7.5 && b.width>=12 ? 3.1 : .6,
        limit:count === 2 ? (i ? 12.5 : 14.2) : (r.width < 8 ? 7.7 : 9.2),
        queue:[], choices:[]
      };
      arm.tracks.push(lane);
      lanes.push(lane);
    }
  }
  for (const r of roads) {
    if (r.skip) continue;
    direction(r.a,r.b,r);
    direction(r.b,r.a,r);
  }

  // Connect lane ends with tangent-continuous cubic arcs. A small table
  // of arc lengths keeps speed in metres/second around the turn.
  function bend(lane, next, cross, dot) {
    const x0=lane.x+lane.dx*lane.length, y0=lane.y+lane.dy*lane.length;
    const x3=next.x, y3=next.y;
    const qx=x3-x0, qy=y3-y0;
    const straight = dot>.91;
    let h1=Math.hypot(qx,qy)/3, h2=h1;
    if (Math.abs(cross)>.25) {
      const t1=(qx*next.dy-qy*next.dx)/cross;
      const t2=(lane.dx*qy-lane.dy*qx)/cross;
      if (t1>0 && t2>0) {
        h1 = Math.min(.56*t1, lane.end*.93);
        h2 = Math.min(.56*t2, next.start*.93);
      }
    }
    const x1=x0+lane.dx*h1, y1=y0+lane.dy*h1;
    const x2=x3-next.dx*h2, y2=y3-next.dy*h2;
    const z0=lane.b.z-lane.slope*lane.end, z3=next.z;
    const z1=z0+lane.slope*h1, z2=z3-next.slope*h2;
    const steps = straight ? 5 : 12;
    const samples = new Float32Array((steps+1)*7);
    let length = 0, px=x0, py=y0;
    for (let i=0; i<=steps; i++) {
      const u=i/steps, v=1-u, a=v*v*v, b=3*v*v*u, c=3*v*u*u, d=u*u*u;
      const x=a*x0+b*x1+c*x2+d*x3, y=a*y0+b*y1+c*y2+d*y3;
      const dx=v*v*(x1-x0)+2*u*v*(x2-x1)+u*u*(x3-x2);
      const dy=v*v*(y1-y0)+2*u*v*(y2-y1)+u*u*(y3-y2);
      const dz=v*v*(z1-z0)+2*u*v*(z2-z1)+u*u*(z3-z2);
      const inv=1/Math.max(.00001, Math.hypot(dx,dy));
      length+=Math.hypot(x-px,y-py);
      const k=7*i;
      samples[k]=length;
      samples[k+1]=x;
      samples[k+2]=y;
      samples[k+3]=a*z0+b*z1+c*z2+d*z3;
      samples[k+4]=dx*inv;
      samples[k+5]=dy*inv;
      samples[k+6]=dz*inv;
      px=x; py=y;
    }
    return {lane,next,samples,length,straight,
      indicator:straight ? 0 : cross<0 ? 1 : -1,
      limit:straight ? Math.min(lane.limit,next.limit) :
        clamp(Math.sqrt(2.3*length/Math.acos(clamp(dot,-1,1))),1.9,5.1),
      weight:straight ? 5.4 : (next.width>=12 ? 1.6 : 1)};
  }

  for (const lane of lanes) {
    const n = lane.b;
    for (const arm of n.arms) {
      if (arm.road === lane.arm.road) continue;
      const cross=lane.dx*arm.dy-lane.dy*arm.dx, dot=lane.dx*arm.dx+lane.dy*arm.dy;
      const i=arm.tracks.length===1 ? 0 : !n.through&&dot<.91 ? (cross<0?1:0) : lane.index;
      lane.choices.push(bend(lane,arm.tracks[i],cross,dot));
    }
    if (lane.arm.tracks.length===2) {
      const allowed=lane.choices.filter(c=>c.straight || c.indicator===(lane.index ? 1 : -1));
      if (allowed.length) lane.choices=allowed;
    }
    if (n.signal) {
      const major=n.arms.find(arm=>arm.road.width===n.width);
      lane.phase=n.phase+(Math.abs(lane.dx*major.dx+lane.dy*major.dy)>.71 ? 0 : 14);
      if (!lane.index) {
        const d=lane.end+.5, o=lane.width*.25;
        signals.push({node:n,x:n.x-lane.dx*d+lane.dy*o,y:n.y-lane.dy*d-lane.dx*o,
          z:n.z-lane.slope*d,dx:lane.dx,dy:lane.dy,phase:lane.phase,side:o+.32});
      }
    }
  }

  function choose(lane, type) {
    const options=lane.choices;
    if (options.length===1) return options[0];
    let total=0;
    for (const c of options) total+=c.weight*(type>=3 && c.next.width<12 ? .12 : 1);
    let r=random()*total;
    for (const c of options) {
      r-=c.weight*(type>=3 && c.next.width<12 ? .12 : 1);
      if (r<=0) return c;
    }
    return options[0];
  }
  const colors=[
    '#faf9f5','#f5f7fa','#e7e8eb','#d4d9dd','#b8c0c6','#868f96','#5a6671',
    '#333b45','#212831','#17202b','#f5f6f3','#ebeff2','#bac3cd','#304a66',
    '#af302a','#8d2335','#447481','#deae68','#284c85','#d7d4c8'
  ].map(c=>new THREE.Color(c));
  const liveries=['#ed7938','#27a674','#3062bc','#2583b8','#ce442b'].map(c=>new THREE.Color(c));
  const cars = [];
  let totalRoad=0;
  for (const lane of lanes) {
    const central=Math.max(Math.abs(lane.x-380),Math.abs(lane.y-310));
    lane.density=central<460 ? 6 : lane.arm.road.bridge ? 3.8 : central<990 ? 2.5 : 1;
    if (lane.length>=12) totalRoad+=lane.length*lane.density;
  }
  const spacing=Math.max(120,totalRoad/1840);
  for (const lane of lanes) {
    if (!lane.choices.length || lane.length<12) continue;
    const count=Math.min(Math.floor(lane.length/12),Math.floor(random()+lane.length*lane.density/spacing));
    for (let i=0; i<count; i++) {
      const r=random(), major=lane.width>=12;
      const type=major && lane.index && r<.074 ? 4 :
        major && r<.125 ? 3 : r<.20 ? 2 : r<.48 ? 1 : 0;
      const length=lengths[type];
      const s=(i+.5)*lane.length/count+(random()-.5)*(lane.length/count-12);
      const paint=type===4 ? liveries[Math.floor(random()*liveries.length)] :
        colors[Math.floor(random()*(type===3 ? 9 : colors.length))];
      const driver=.83+random()*.24;
      const car={type,paint,length,lane,s,driver,turn:choose(lane,type),
        speed:lane.limit*driver*.76,brake:0,granted:false,clearing:null,
        x:0,y:0,z:0,dx:1,dy:0,slope:0};
      lane.queue.push(car);
      cars.push(car);
    }
  }

  let time=0;
  function light(phase) {
    const t=(time+phase)%28;
    return t<11.5 ? 2 : t<13.25 ? 1 : 0;
  }
  function reserve(v,commit) {
    const lane=v.lane, n=lane.b, next=v.turn.next;
    if (n.walkPhase) return false;
    if (n.signal && light(lane.phase)!==2) return false;
    const tail=next.queue[0];
    if (tail && tail.s-tail.length*.5 < v.length+2.5) return false;
    for (const other of n.crossing) {
      const t=other.turn;
      if (next===t.next || !v.turn.straight || !t.straight ||
          Math.abs(lane.dx*t.lane.dx+lane.dy*t.lane.dy)<.98) return false;
    }
    if (commit) n.crossing.push({turn:v.turn,car:v});
    return true;
  }
  function place(v) {
    const lane=v.lane, d=v.s-lane.length;
    if (d<=0) {
      v.x=lane.x+lane.dx*v.s;
      v.y=lane.y+lane.dy*v.s;
      v.z=lane.z+lane.slope*v.s;
      v.dx=lane.dx; v.dy=lane.dy; v.slope=lane.slope;
      return;
    }
    const a=v.turn.samples;
    let k=0;
    while (k<a.length-14 && a[k+7]<d) k+=7;
    const u=clamp((d-a[k])/Math.max(.0001,a[k+7]-a[k]),0,1), t=1-u;
    v.x=t*a[k+1]+u*a[k+8];
    v.y=t*a[k+2]+u*a[k+9];
    v.z=t*a[k+3]+u*a[k+10];
    const dx=t*a[k+4]+u*a[k+11], dy=t*a[k+5]+u*a[k+12];
    const inv=1/Math.max(.001,Math.hypot(dx,dy));
    v.dx=dx*inv; v.dy=dy*inv;
    v.slope=t*a[k+6]+u*a[k+13];
  }
  for (const v of cars) place(v);
  function water(depth,x,y) {
    if (x<0 || y<0 || x>=640 || y>=640) return 0;
    return depth[Math.floor(x/20)+32*Math.floor(y/20)] || 0;
  }
  function advance(v,dt,depth) {
    const lane=v.lane, q=lane.queue, left=lane.length-v.s;
    const ahead=q[q.indexOf(v)+1];
    let target=lane.limit*v.driver, room=Infinity;
    if (ahead) {
      room=Math.max(0,ahead.s-v.s-(ahead.length+v.length)*.5-1.5);
      if (!lane.b.through) room=Math.min(room,Math.max(0,left-v.length*.5-lane.stopGap));
      target=Math.min(target,room/.94,Math.sqrt(ahead.speed**2+6*room));
    } else if (lane.b.through) {
      if(!v.turn.straight)target=Math.min(target,Math.sqrt(v.turn.limit**2+5*Math.max(0,left)));
      const first=v.turn.next.queue[0];
      if (first) {
        room=Math.max(0,left+v.turn.length+first.s-(v.length+first.length)*.5-1.5);
        target=Math.min(target,room/.94,Math.sqrt(first.speed**2+6*room));
      }
    } else {
      const stop=left-v.length*.5-lane.stopGap;
      if (!v.granted && stop<40) {
        const commit=stop<Math.max(3,v.speed*v.speed/10+.6);
        if (!reserve(v,commit)) {
          room=Math.max(0,stop);
          target=Math.min(target,Math.sqrt(7*room));
        } else if (commit) v.granted=true;
      }
      target=Math.min(target, Math.sqrt(v.turn.limit**2+5*Math.max(0,left)));
    }
    if (depth && !lane.arm.road.bridge && !lane.arm.road.overChannel) {
      // Illustrative traffic response, independent of the hydraulic solver.
      const look=Math.min(14,Math.max(3,v.speed*1.1));
      const h=Math.max(water(depth,v.x,v.y),water(depth,v.x+v.dx*look,v.y+v.dy*look));
      target*=clamp((.18-h)/.16,0,1);
    }
    const diff=target-v.speed;
    v.brake=diff<-.38 || v.speed<.2 ? 1 : Math.max(0,v.brake-dt*3);
    v.speed+=clamp(diff,-dt*5.6,dt*(v.type>=3 ? 1.7 : 2.9));
    const travel=Math.min(room,v.speed*dt);
    v.s+=travel;
    if (travel>=room) v.speed=0;
    if (v.clearing && v.s>Math.min(lane.length*.8, v.length*.5+.45)) {
      const busy=v.clearing.crossing;
      const slot=busy.findIndex(item=>item.car===v);
      if (slot>=0) busy.splice(slot,1);
      v.clearing=null;
    }
    if (v.s>=lane.length+v.turn.length) {
      q.pop();
      v.clearing=lane.b.through?null:lane.b;
      v.s-=lane.length+v.turn.length;
      v.lane=v.turn.next;
      v.lane.queue.unshift(v);
      v.granted=false;
      const next=choose(v.lane,v.type);
      // Keep the tracked driver's route on the central arterial through
      // the cable-stayed crossing. It obeys the same signals and spacing.
      v.turn=v===leader && Math.abs(v.lane.b.y-270)<1 && v.lane.width>=12
        ? v.lane.choices.find(c=>c.straight) || next : next;
    }
    place(v);
  }

  // Each model is one mesh. Surface IDs select enamel, glazing, lenses,
  // trim and signals in a shared shader. No per-car lights or textures.
  const palette=new Map();
  function body(type,detail) {
    const positions=[],normals=[],finish=[],indices=[];
    function panel(points,axis,color='#ffffff',surface=9) {
      const [a,b,c]=points;
      const u=b[0]-a[0],v=b[1]-a[1],w=b[2]-a[2];
      const p=c[0]-a[0],q=c[1]-a[1],r=c[2]-a[2];
      const n=[v*r-w*q,w*p-u*r,u*q-v*p];
      const len=Math.hypot(...n);
      if (len<1e-7) return;
      const reverse=n[Math.abs(axis)-1]*axis<0;
      const scale=(reverse?-1:1)/len;
      const start=positions.length/3;
      if (!palette.has(color)) palette.set(color,new THREE.Color(color));
      const paint=palette.get(color);
      for (const point of points) {
        positions.push(...point);
        normals.push(n[0]*scale,n[1]*scale,n[2]*scale);
        finish.push(paint.r,paint.g,paint.b,surface);
      }
      for (let i=2; i<points.length; i++) {
        if (reverse) indices.push(start,start+i,start+i-1);
        else indices.push(start,start+i-1,start+i);
      }
    }
    function box(x,y,z,l,h,w,color,surface=9) {
      const a=x-l/2,b=x+l/2,d=y-h/2,e=y+h/2,f=z-w/2,g=z+w/2;
      panel([[a,e,f],[a,e,g],[b,e,g],[b,e,f]],2,color,surface);
      if(detail) panel([[a,d,f],[a,d,g],[b,d,g],[b,d,f]],-2,color,surface);
      for (const sign of [-1,1]) {
        const i=sign<0?a:b,k=sign<0?f:g;
        panel([[i,d,f],[i,d,g],[i,e,g],[i,e,f]],sign,color,surface);
        panel([[a,d,k],[b,d,k],[b,e,k],[a,e,k]],3*sign,color,surface);
      }
    }
    const trim='#19222a',silver='#b4c3cf',glass='#203546',white='#ffffff';
    function cabin(x1,x2,u1,u2,y,h,w,top,count) {
      // Sloping windscreen, recessed pillars and side windows.
      const point=(t,upper,sign)=>upper ?
        [u1+(u2-u1)*t,h,sign*top] : [x1+(x2-x1)*t,y,sign*w];
      if (!detail) panel([point(0,1,-1),point(0,1,1),point(1,1,1),point(1,1,-1)],2,white,0);
      else {
        // Crown the roof and curve its edges into both screens.
        const roof=(t,s)=>[u1+t*(u2-u1)+(t-.5)*.17*(1-s*s),
          h+.085*(1-s*s)+.045*Math.sin(t*Math.PI),top*s];
        for(let j=0;j<6;j++)for(let i=0;i<8;i++){
          const t=j/6,v=(j+1)/6,a=i*.25-1,b=a+.25;
          const sunroof=type<2 && i>=1 && i<7 && j>=2 && j<5;
          panel([roof(t,a),roof(t,b),roof(v,b),roof(v,a)],2,
            sunroof?glass:white,sunroof?1:0);
        }
      }
      for (const sign of [-1,1]) {
        const k=sign<0?0:1;
        if (!detail) panel([point(k,0,-1),point(k,0,1),point(k,1,1),point(k,1,-1)],sign,glass,1);
        else {
          const screen=(u,t,bias=0)=>{
            const curve=1-u*u;
            return [(k?x2:x1)*(1-t)+(k?u2:u1)*t+sign*(bias+curve*(.085+.065*Math.sin(Math.PI*t))),
              y+(h-y)*t+(.03+.055*t)*curve, u*(w+(top-w)*t)];
          };
          const us=[-1,-.92,-.88,-.68,-.37,0,.37,.68,.88,.92,1];
          const ts=[0,.069,.12,.4,.68,.9,.955,1];
          for(let j=0;j<ts.length-1;j++)for(let i=0;i<us.length-1;i++){
            const a=us[i],b=us[i+1],c=ts[j],d=ts[j+1];
            const paint=i===0||i===9||j===6;
            const seal=!paint&&(i===1||i===8||j===0||j===1||j===5);
            panel([screen(a,c),screen(b,c),screen(b,d),screen(a,d)],sign,
              paint?white:seal?'#0e1419':glass,paint?0:seal?9:1);
          }
          // Windscreen wipers, heated rear glass and central stop lamp.
          function strip(a,b,t,hgt,col,id) {
            for(let i=0;i<6;i++) {
              const u=a+(b-a)*i/6,v=a+(b-a)*(i+1)/6;
              panel([screen(u,t,.019),screen(v,t,.019),
                screen(v,t+hgt,.019),screen(u,t+hgt,.019)],sign,col,id);
            }
          }
          if (sign>0) {
            strip(-.82,-.05,.145,.026,'#11181c',9);
            strip(-.025,.78,.145,.026,'#11181c',9);
          } else if(type!==3) {
            for(let i=0;i<6;i++) strip(-.84,.84,.235+i*.1,.008,'#344352',9);
            strip(-.245,.245,.84,.049,'#72242b',12);
          }
        }
        const panes=detail ? count : 1;
        for (let i=0; i<panes; i++) {
          const a=i/panes, b=(i+1)/panes;
          const left=detail ? a+.018 : a, right=detail ? b-.018 : b;
          const strip=(f,t,c,id)=>panel([point(f,0,sign),point(t,0,sign),
            point(t,1,sign),point(f,1,sign)],3*sign,c,id);
          if (detail) {
            strip(a,left,i?trim:white,i?9:0);
            strip(right,b,i===panes-1?white:trim,i===panes-1?0:9);
          }
          strip(left,right,glass,1);
        }
      }
      if (detail) for(const s of [-1,1]){
        box((u1+u2)/2,h+.011,s*top,u2-u1,.064,.052,white,0);
        box((x1+x2)/2,y+.018,s*w,x2-x1,.031,.032,silver);
      }
    }
    if (type===5) {
      // Horizontal signals face incoming traffic, clear of bus roofs.
      box(0,2.73,3.5,.14,5.46,.14,'#77838b');
      box(0,5.3,1.13,.13,.13,4.76,'#828a91');
      box(0,5.27,0,.34,.72,2.47,'#525e61');
      box(-.07,5.27,0,.29,.65,2.39,'#142029');
      box(0,5.63,0,.61,.075,2.5,trim);
      for(let i=0;i<3;i++){
        const z=(i-1)*.764;
        const lens=[];
        for(let j=0;j<12;j++){
          const a=j*Math.PI/6;
          lens.push([-.23,5.27+.243*Math.sin(a),z+.264*Math.cos(a)]);
        }
        panel(lens,-1,white,6+i);
        box(-.29,5.545,z,.29,.045,.58,trim);
      }
    } else {
      const l=lengths[type]/2, w=widths[type]/2;
      const belt=[.92,1.04,1.14,1.33,1.22][type];
      const radius=[.329,.36,.35,.399,.435][type];
      // Longitudinal sections round off both the fenders and bumpers.
      if (detail) {
        const ring=(x,r,h)=>{
          const side=[[.137,.752],[.203,.91],[.31,.973],[.445,.991],
            [h-.255,.98],[h-.166,1],[h-.095,.986],[h-.039,.941],
            [h,.84],[h+.018,.64],[h+.027,.34]];
          return [...side.map(([y,z])=>[x,y,-z*r]),[x,h+.031,0],
            ...side.reverse().map(([y,z])=>[x,y,z*r])];
        };
        const rings=[ring(-l,w*.839,belt-.102),ring(-l+.072,w*.95,belt-.069),
          ring(-l+.202,w*.987,belt-.04),ring(-l+.49,w,belt),
          ring(-l+.82,w,belt),ring(.46,w*.986,belt),ring(l-.82,w,belt),
          ring(l-.48,w,belt-.013),ring(l-.198,w*.98,belt-.067),
          ring(l-.063,w*.91,belt-.109),ring(l,w*.818,belt-.148)];
        panel(rings[0],-1,white,0);
        panel(rings[rings.length-1],1,white,0);
        for(let i=0;i<rings.length-1;i++){
          const a=rings[i],b=rings[i+1];
          for(let j=0;j<a.length;j++){
            const k=(j+1)%a.length, underside=k===0;
            const axis=underside?-2:j<8?-3:j>13?3:2;
            panel([a[j],a[k],b[k],b[j]],axis,
              underside||j===0||j===21?trim:white,underside||j===0||j===21?9:0);
          }
        }
      } else box(0,(.2+belt)/2,0,2*l,belt-.2,2*w,white,0);
      if (type===0) cabin(-1.79,1.46,-.928,.58,belt,1.39,w*.926,w*.695,2);
      if (type===1) cabin(-2.18,1.55,-1.93,.76,belt,1.706,w*.91,w*.775,3);
      if (type===2) cabin(-2.38,1.93,-2.29,1.39,belt,2.01,w*.909,w*.828,3);
      if (type===3) {
        cabin(l-1.88,l-.09,l-1.79,l-.41,belt,2.37,w*.88,w*.8,1);
        box(-.92,1.976,0,4.68,2.28,2.18,'#e1e4e5');
        if (detail) {
          box(-3.28,2,0,.05,2.15,2.03,'#b4c2c8');
          box(-3.313,2,0,.03,2.1,.04,trim);
          for (const s of [-1,1]) {
            box(-.92,1.45,s*1.1,4.61,.16,.018,'#3c74a4');
            for(let i=0;i<9;i++) box(-3.05+i*.52,2.27,s*1.1,.024,1.36,.016,silver);
          }
        }
      }
      if (type===4) {
        cabin(-l+.08,l-.04,-l+.09,l-.22,belt,2.73,w*.97,w*.94,7);
        box(-.08,2.87,0,2*l-.26,.32,w*1.94,'#e6e9e4');
        if (detail) {
          box(-.77,3.15,0,2.44,.28,1.68,'#bdc9ce');
          box(l-.18,2.67,0,.1,.32,1.53,trim);
          box(l-.116,2.68,0,.025,.16,.96,'#e5bc5c');
          for (const s of [-1,1]) box(0,1.045,s*(w+.013),2*l-.6,.115,.025,white);
          for (const x of [-.65,l-1.12]) {
            box(x,1.37,w+.01,1.02,2.15,.036,trim);
            box(x,1.37,w+.04,.04,2.15,.015,silver);
          }
        }
      }
      for (const s of [-1,1]) {
        const z=s*w*.645;
        const lens=(x,y,span,height,id)=>{
          panel([[x,y-height,z-span],[x,y-height,z+span],[x,y+height,z+span],
            [x,y+height,z-span]],Math.sign(x),white,id);
        };
        if (!detail) {
          lens(l+.012,.59,.214,.076,3);
          lens(-l-.012,.64,.201,.084,2);
          continue;
        }
        // Tapered lamp clusters wrap around the outer quarter panels.
        function lamp(sign,pts,bias,col,id=9) {
          panel(pts.map(([z,h])=>[sign*(l+bias-.74*Math.max(0,z-.823)),
            h+(sign===1&&type>=3?.18:0),s*z*w]),sign,col,id);
        }
        lamp(-1,[[.296,.725],[.875,.767],[.885,.612],[.424,.566]],.014,'#39171f');
        lamp(-1,[[.329,.712],[.877,.749],[.88,.636],[.444,.59]],.022,'#98121c');
        lamp(-1,[[.353,.697],[.865,.731],[.861,.699],[.39,.668]],.031,white,2);
        lamp(-1,[[.39,.669],[.427,.636],[.855,.655],[.855,.623],[.426,.608]],.033,white,2);
        lamp(-1,[[.489,.656],[.705,.668],[.703,.641],[.506,.632]],.035,silver);
        lamp(-1,[[.728,.668],[.867,.683],[.865,.646],[.73,.64]],.036,'#be3c20',s===1?5:4);
        lamp(-1,[[.615,.322],[.852,.352],[.851,.315],[.63,.289]],.023,'#b52724');
        lamp(1,[[.362,.638],[.879,.701],[.856,.522],[.431,.514]],.024,'#111920');
        lamp(1,[[.403,.619],[.851,.67],[.833,.598],[.454,.569]],.036,white,3);
        lamp(1,[[.456,.559],[.82,.585],[.821,.562],[.479,.532]],.038,silver);
        lamp(1,[[.745,.541],[.86,.567],[.849,.52],[.743,.514]],.039,'#d2852f',s===1?5:4);
        for(const sign of [-1,1]){
          const x=sign*l,h=sign<0?.703:type>=3?.844:.626;
          const pt=(a,b,z)=>[x-sign*a,h+b,s*w*z];
          panel([pt(.07,.014,.946),pt(.35,.053,1),pt(.29,-.035,.999),
            pt(.07,-.076,.946)],3*s,sign<0?'#931521':'#e9f4ff');
        }
        box(0,.246,s*(w-.023),2*l-.58,.088,.055,trim);
        if(type<3) {
          box(.025,belt-.145,s*(w+.012),.22,.039,.032,silver);
          box(-1.01,belt-.145,s*(w+.012),.22,.039,.032,silver);
        }
        const mirror=[.95,1.2,1.62,2.91,4.42][type];
        box(mirror,belt+.067,s*(w-.013),.127,.076,.22,trim);
        box(mirror,belt+.135,s*(w+.111),.18,.121,.223,trim);
        box(mirror+.016,belt+.185,s*(w+.111),.16,.061,.21,white,0);
        box(mirror-.096,belt+.139,s*(w+.11),.015,.086,.173,silver);
        if (type===1) box(-.61,1.827,s*.59,2.45,.055,.064,silver);
        const axle=[1.405,1.48,1.642,2.08,2.94][type];
        for(const x of [-axle,axle]) {
          const circle=(rad,offset)=>Array.from({length:14},(_,i)=>{
            const a=i*Math.PI/7;
            return [x+rad*Math.cos(a),radius+rad*Math.sin(a),s*(w+offset)];
          });
          const inner=circle(radius,-.224), outer=circle(radius,.026);
          panel(outer,3*s,'#10161b');
          panel(circle(radius*.715,.033),3*s,'#a5b0ba');
          panel(circle(radius*.628,.036),3*s,'#26323b');
          for(let j=0;j<10;j++) {
            const a=Math.PI*j/5;
            const rim=(r,t)=>[x+radius*r*Math.cos(a+t),radius+radius*r*Math.sin(a+t),s*(w+.045)];
            panel([rim(.14,-.25),rim(.655,.014),rim(.655,.173),rim(.14,.244)],3*s,'#c1c9d2');
          }
          panel(circle(radius*.212,.048),3*s,'#d3d8dc');
          panel(circle(radius*.107,.052),3*s,'#424b51');
          for(let i=0;i<14;i++){
            const j=(i+1)%14, a=(i+.5)*Math.PI/7;
            panel([inner[i],outer[i],outer[j],inner[j]],Math.abs(Math.cos(a))>.7 ?
              Math.sign(Math.cos(a)):2*Math.sign(Math.sin(a)),'#14191d');
          }
        }
      }
      if (detail) {
        // Rear bumper, deck-lid shut lines, air dams and twin exhaust tips.
        const face=(s,d,points,color,id)=>panel(points.map(([z,y])=>[s*(l+d),y,z]),s,color,id);
        face(-1,.013,[[-.755,.228],[-.558,.284],[.558,.284],[.755,.228],[.631,.136],[-.631,.136]],'#141922');
        face(-1,.016,[[-.664,.373],[-.352,.345],[.352,.345],[.664,.373],[.428,.32],[-.428,.32]],'#59616a');
        face(-1,.015,[[-.398,.575],[.398,.575],[.297,.394],[-.297,.394]],'#616b73');
        face(-1,.021,[[-.399,.577],[.399,.577],[.337,.55],[-.337,.55]],trim);
        box(-l-.026,.735,0,.028,.02,.69,silver);
        if (type<3) box(-l-.003,belt-.1,0,.075,.028,1.39,white,0);
        for(const side of [-1,1]) {
          for (const r of [.093,.068]) {
            const oval=Array.from({length:12},(_,j)=>[side*.515+r*Math.cos(j*Math.PI/6),.193+.54*r*Math.sin(j*Math.PI/6)]);
            face(-1,r>.07?.043:.05,oval,r>.07?silver:'#0b1114');
          }
          face(1,.021,[[.35*side,.438],[.732*side,.44],[.662*side,.235],[.48*side,.235]],trim);
          face(1,.028,[[.47*side,.324],[.665*side,.344],[.645*side,.301],[.483*side,.298]],silver);
        }
        const grille=type>=3?.95:.643;
        face(1,.012,[[-.365,grille],[.365,grille],[.44,.243],[-.44,.243]],'#0d161e');
        for(let y=.298;y<grille;y+=.065)box(l+.017,y,0,.008,.014,.718,silver);
        for(const sign of [-1,1]){
          const py=sign<0?.477:.401;
          box(sign*(l+.036),py,0,.018,.141,.543,trim);
          box(sign*(l+.049),py,0,.015,.124,.515,'#f0f3e9');
          box(sign*(l+.059),py,-.232*sign,.007,.11,.037,'#255088');
          // Tiny fictional plate glyphs, built from seven-segment strokes.
          for(let i=0;i<6;i++) {
            const bits=[91,7,79,102,111,6][i],z=i*.071-.173+(i>=2?.02:0);
            for (let bit=0;bit<7;bit++){
              if (!(bits & (1<<bit))) continue;
              const cx=z+[0,.017,.017,0,-.017,-.017,0][bit];
              const cy=py+[.037,.018,-.018,-.037,-.018,.018,0][bit];
              const dx=bit%3===0?.021:.006,dy=bit%3===0?.006:.019;
              face(sign,.063,[[cx-dx,cy-dy],[cx+dx,cy-dy],[cx+dx,cy+dy],[cx-dx,cy+dy]],'#19242c');
            }
          }
          for(const radius of [.057,.041]) {
            const disk=Array.from({length:12},(_,j)=>[radius*Math.cos(j*Math.PI/6),
              (sign<0?.665:grille-.071)+.72*radius*Math.sin(j*Math.PI/6)]);
            face(sign,radius>.05?.042:.048,disk,radius>.05?silver:trim);
          }
        }
        if (type===3) {
          for(const s of [-1,1]) {
            box(-3.32,2,s*.467,.034,1.96,.036,silver);
            for(const y of [1.13,2.01,2.8])box(-3.31,y,s*.924,.052,.086,.171,trim);
          }
          box(l-.839,2.588,0,1.45,.153,1.757,'#c1cbd0');
          box(l-.111,2.405,0,.161,.093,1.856,trim);
        }
      }
    }
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    geo.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
    geo.setAttribute('finish',new THREE.Float32BufferAttribute(finish,4));
    geo.setIndex(indices);
    return geo;
  }

  const weather={value:0};
  const enamel=new THREE.ShaderMaterial({
    uniforms:{weather},
    vertexShader:`
      attribute vec4 finish;
      attribute vec2 status;
      uniform float weather;
      varying vec3 diffuse;
      void main() {
        vec4 world=instanceMatrix*vec4(position,1.);
        vec3 n=normalize(mat3(instanceMatrix)*normal);
        vec3 eye=cameraPosition-world.xyz;
        vec3 v=normalize(eye);
        vec3 sun=normalize(vec3(-.728,.648,-.226));
        float kind=finish.a;
        vec3 base=finish.rgb;
        if(kind<.5) base=instanceColor;
        float illumination=.43+.27*n.y+.68*max(0.,dot(n,sun));
        vec3 c=base*illumination*mix(1.,.77,weather);
        if (kind<1.5) {
          vec3 reflected=reflect(-v,n);
          float fresnel=pow(1.-clamp(dot(n,v),0.,1.),4.);
          float sky=smoothstep(-.2,.45,reflected.y);
          vec3 horizon=mix(vec3(.045,.057,.066),vec3(.52,.715,.86),sky);
          if(kind>.5) c=mix(base,horizon,.18+.29*fresnel);
          else c+=horizon*(.054+.41*fresnel);
          c+=vec3(1.,.94,.84)*pow(max(0.,dot(reflected,sun)),76.)*1.35;
        }
        if(kind==2.) c=vec3(.46,.012,.009)+status.x*vec3(1.,.067,.025);
        if(kind==3.) c=vec3(1.26,1.32,1.4);
        if((kind==4. && status.y<-.5)||(kind==5. && status.y>.5)) c=vec3(1.6,.45,.015);
        if(kind>=6. && kind<=8.) {
          c=vec3(.012,.018,.021);
          if(kind==status.x+6.) c=kind==6. ? vec3(1.5,.02,.012) :
             kind==7. ? vec3(1.6,.5,.01) : vec3(.01,1.3,.32);
        }
        diffuse=mix(vec3(.296,.521,.738),c,exp(-3.277e-8*dot(eye,eye)));
        gl_Position=projectionMatrix*viewMatrix*world;
      }
    `,
    fragmentShader:`
      varying vec3 diffuse;
      void main() {
        gl_FragColor=vec4(diffuse,1.);
        #include <colorspace_fragment>
      }
    `
  });
  // Analytic reflection for the close models only. It follows the camera,
  // sun direction and vehicle orientation, without rendering six cube faces.
  const clearcoat=new THREE.ShaderMaterial({
    uniforms:{weather},
    vertexShader:`
      attribute vec4 finish;
      attribute vec2 status;
      varying vec3 eye, normalW, localP;
      varying vec4 materialData;
      varying vec2 switches;
      void main() {
        vec4 world=instanceMatrix*vec4(position,1.);
        vec3 n=normal;
        if(finish.w<1.5) {
          n.z+=position.z*(finish.w>.5 ? .235 : .061);
          n.x+=position.x*.033*abs(normal.y);
        }
        normalW=normalize(mat3(instanceMatrix)*n);
        eye=cameraPosition-world.xyz;
        localP=position;
        materialData=vec4(finish.a<.5 ? instanceColor : finish.rgb,finish.a);
        switches=status;
        gl_Position=projectionMatrix*viewMatrix*world;
      }
    `,
    fragmentShader:`
      varying vec3 eye, normalW, localP;
      varying vec4 materialData;
      varying vec2 switches;
      uniform float weather;
      void main() {
        vec3 n=normalize(normalW),v=normalize(eye);
        vec3 sun=normalize(vec3(-.728,.648,-.226));
        vec3 r=reflect(-v,n);
        float rim=pow(1.-clamp(dot(v,n),0.,1.),4.);
        float highlight=max(0.,dot(r,sun));
        float kind=materialData.a;
        float q=dot(r.xz,vec2(.647,.823));
        float band=smoothstep(.03,.18,r.y+.105*sin(q*26.)+.151*sin(q*13.));
        vec3 pavement=mix(vec3(.031,.045,.059),vec3(.11,.132,.141),smoothstep(-.52,-.05,r.y));
        vec3 sky=mix(vec3(.84,.906,.973),vec3(.216,.475,.77),smoothstep(.11,.98,r.y));
        vec3 ambient=mix(pavement,sky,band);
        float ao=.61+.39*smoothstep(.15,.63,localP.y);
        vec3 c=materialData.rgb*ao*(.43+.253*n.y+.68*max(0.,dot(n,sun)));
        if(kind<.5) {
          c+=ambient*(.072+.39*rim)+vec3(1.,.96,.88)*(.22*pow(highlight,14.)+1.4*pow(highlight,165.));
        } else if (kind<1.5) {
          float edge=1.-smoothstep(.28,.87,abs(localP.z));
          float light=.071+.178*rim+.083*edge+.051*sin(4.7*localP.y+2.4);
          c=vec3(.008,.019,.03)+ambient*max(.032,light)+vec3(.57,.7,.84)*pow(highlight,54.);
          c+=vec3(.071,.084,.093)*smoothstep(.65,.91,abs(q));
        }
        c*=1.-weather*.22;
        if(kind==2.) c=vec3(.987,.023,.019)+switches.x*vec3(1.45,.169,.058);
        if(kind==12.) c=vec3(.12,.007,.008)+switches.x*vec3(1.56,.06,.021);
        if(kind==3.) c=vec3(1.36,1.51,1.66);
        if ((kind==4. && switches.y<-.5)||(kind==5. && switches.y>.5)) c=vec3(1.6,.37,.006);
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }
    `
  });
  const shadowGeometry=new THREE.PlaneGeometry(2,2);
  shadowGeometry.rotateX(-Math.PI/2);
  const shadowMaterial=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
    vertexShader:`
      varying vec2 offset;
      void main(){
        offset=position.xz;
        gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.);
      }
    `,
    fragmentShader:`
      varying vec2 offset;
      void main(){
        vec2 d=max(abs(offset)-vec2(.58,.43),0.)/vec2(.42,.57);
        float alpha=.58*(1.-smoothstep(.04,1.,dot(d,d)));
        gl_FragColor=vec4(.008,.015,.024,alpha);
        #include <colorspace_fragment>
      }
    `
  });
  const batches=[];
  function batch(name,geometry,n,mat=enamel) {
    const mesh=new THREE.InstancedMesh(geometry,mat,Math.max(n,1));
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (mat===enamel || mat===clearcoat) {
      const state=new THREE.InstancedBufferAttribute(new Float32Array(Math.max(n,1)*2),2);
      geometry.setAttribute('status',state.setUsage(THREE.DynamicDrawUsage));
      mesh.setColorAt(0,colors[0]);
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    }
    mesh.count=0;
    mesh.name=name;
    mesh.frustumCulled=false;
    group.add(mesh);
    batches.push(mesh);
    return mesh;
  }
  const names=['Sedans','SUVs','Vans','Box trucks','City buses'];
  const models=names.map((name,i)=>{
    const count=cars.filter(v=>v.type===i).length;
    return [batch(name+' distant',body(i,false),count),batch(name,body(i,true),count,clearcoat)];
  });
  const contact=batch('Tyre contact shadows',shadowGeometry,cars.length,shadowMaterial);
  const lights=batch('Intersection signals',body(5,true),signals.length);
  const frustum=new THREE.Frustum(),vp=new THREE.Matrix4(),point=new THREE.Vector3();
  const stats={visible:0,moving:0,near:0,drawCalls:0,triangles:0,signals:0};

  function instance(mesh,v,scaleX,scaleZ,bias,paint,brake,indicator) {
    const i=mesh.count++, k=16*i;
    const a=mesh.instanceMatrix.array;
    const dx=v.dx,dy=v.dy,slope=v.slope||0;
    const cos=1/Math.sqrt(1+slope*slope),sin=slope*cos;
    a[k]=dx*cos*scaleX; a[k+1]=sin*scaleX; a[k+2]=-dy*cos*scaleX;
    a[k+4]=-dx*sin; a[k+5]=cos; a[k+6]=dy*sin;
    a[k+8]=dy*scaleZ; a[k+9]=0; a[k+10]=dx*scaleZ;
    a[k+12]=v.x; a[k+13]=v.z+bias; a[k+14]=-v.y;
    if (paint) {
      mesh.setColorAt(i,paint);
      const data=mesh.geometry.attributes.status.array;
      data[2*i]=brake; data[2*i+1]=indicator;
    }
  }
  function touched(attribute,count) {
    if (attribute.clearUpdateRanges) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0,attribute.itemSize*count);
    }
    attribute.needsUpdate=true;
  }

  function animate(dt,camera,budget=false,depth=null) {
    dt=clamp(dt||0,0,.25);
    const steps=Math.ceil(dt/.085);
    for(let i=0;i<steps;i++){
      time+=dt/steps;
      for (const v of cars) advance(v,dt/steps,depth);
    }
    weather.value=depth?1:0;
    const cull=camera?.isCamera;
    if (cull) {
      camera.updateMatrixWorld();
      vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(vp);
      for (const plane of frustum.planes) plane.constant+=7;
    }
    for (const mesh of batches) mesh.count=0;
    stats.visible=stats.moving=stats.near=stats.drawCalls=stats.triangles=0;
    const near2=(budget ? 82 : 152)**2;
    const far2=(budget ? 2650 : 5600)**2;
    const blink=(time%1)<.53;
    for (const v of cars) {
      if (v.speed>.2) stats.moving++;
      point.set(v.x,v.z+1,-v.y);
      const d2=camera?.position ? point.distanceToSquared(camera.position) : 1e6;
      if (d2>far2 || (cull && !frustum.containsPoint(point))) continue;
      stats.visible++;
      const detail=d2<near2;
      if (detail) stats.near++;
      const indicator=blink && v.lane.length-v.s<20 ? v.turn.indicator : 0;
      instance(models[v.type][detail?1:0],v,1,1,.052,v.paint,v.brake,indicator);
      if (d2<(budget?250:675)**2) {
        instance(contact,v,v.length*.62,widths[v.type]*.77,.062);
      }
    }
    for (const signal of signals) {
      point.set(signal.x,signal.z+3,-signal.y);
      if (camera?.position && point.distanceToSquared(camera.position)>(budget?160:350)**2) continue;
      if (cull && !frustum.containsPoint(point)) continue;
      const phase=signal.node.walkPhase;
      const lamp=phase===2 ? 0 : phase===1 ? Math.min(1,light(signal.phase)) : light(signal.phase);
      instance(lights,signal,1,signal.side/3.5,.015,colors[0],lamp,0);
    }
    stats.signals=lights.count;
    for (const mesh of batches) {
      mesh.visible=mesh.count>0;
      if (!mesh.visible) continue;
      touched(mesh.instanceMatrix,mesh.count);
      if (mesh.instanceColor) {
        touched(mesh.instanceColor,mesh.count);
        touched(mesh.geometry.attributes.status,mesh.count);
      }
      stats.drawCalls++;
      stats.triangles+=mesh.count*mesh.geometry.index.count/3;
    }
  }

  let leader=null, best=Infinity;
  for (const v of cars) {
    const score=Math.hypot(v.x-330,v.y-270)+(v.lane.width<12?300:0)+(v.type>=3?100:0);
    if (score<best) { leader=v; best=score; }
  }
  function follow() {
    if (!leader) return null;
    const {x,y,z,dx,dy,speed,length}=leader;
    return {x,y,z,angle:Math.atan2(dy,dx),speed,length};
  }
  // A crossing request first closes the gate for new vehicle reservations.
  // Previously committed cars keep their reservations until their tails clear.
  const setCrossing=(index,phase)=>{ nodes[index].walkPhase=phase; };
  const isClear=index=>nodes[index].crossing.length===0;
  return {group, animate, follow, snapshot:()=>cars.map(({x,y,z,speed,type,dx,dy,length})=>({x,y,z,speed,type,dx,dy,length})), count:cars.length, stats, setCrossing, isClear};
}
