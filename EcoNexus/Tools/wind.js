// Steady, incompressible potential-flow approximation on a staggered grid.
// A voxel has a horizontal plan of 2.5 m x 2.5 m and a vertical extent of 4 m.
// The 96 m ceiling clips taller towers. There is no turbulence or thermal forcing.
// Shared by the path renderer and the offline comparison worker.
function createWindModel(grid) {
  const {nx, ny, nz, dx, dz, x0, y0, base, samples} = grid;
  const plane = nx * ny, count = plane * nz;
  const zWeight = (dx / dz) ** 2;

  // For each column, clip the first free voxel against terrain and roof elevations.
  const roof = new Float32Array(plane);
  function stampBuilding(b) {
    // The outer districts can contain rotated buildings. Use the bounding
    // footprint and leave a little clearance for overhangs and rooftop plant.
    const cos = Math.abs(Math.cos(b.angle || 0)), sin = Math.abs(Math.sin(b.angle || 0));
    const rx = (cos * b.w + sin * b.d) / 2 + .25;
    const ry = (cos * b.d + sin * b.w) / 2 + .25;
    const i0 = Math.max(0, Math.floor((b.x - rx - x0) / dx));
    const i1 = Math.min(nx, Math.ceil((b.x + rx - x0) / dx));
    const j0 = Math.max(0, Math.floor((b.y - ry - y0) / dx));
    const j1 = Math.min(ny, Math.ceil((b.y + ry - y0) / dx));
    const top = b.base + b.h + (b.style === 'tower' ? 5.2 : 2.9);
    for (let j = j0; j < j1; j++) {
      for (let i = i0; i < i1; i++) {
        const slot = i + nx * j;
        roof[slot] = Math.max(roof[slot], top);
      }
    }
  }

  // Solve div(K grad(phi)) = 0. Canopies reduce mobility K, while a solid
  // voxel has K = 0, so its shared faces allow no normal flux. The mobility
  // profile approximates vertical shear relative to the input wind at 10 m.
  const potential = new Float32Array(count);
  const mobility = new Float32Array(count);
  const east = new Float32Array(count);
  const north = new Float32Array(count);
  const up = new Float32Array(count);
  const inverse = new Float32Array(count);
  function shared(a, b) {
    return a && b ? 2 * a * b / (a + b) : 0;
  }

  // Horizontal two-grid correction. Sum the flux imbalance of a 4 x 4
  // block over its external faces only. Each shared face contributes equal
  // and opposite fluxes to its two neighbours. Retain all vertical layers.
  // This propagates changes on distant lots without hundreds of fine sweeps.
  const mx = nx / 4, my = ny / 4, slab = mx * my;
  const coarse = () => new Float32Array(slab * nz);
  const cx = coarse(), cy = coarse(), cz = coarse();
  const rhs = coarse(), correction = coarse(), weight = coarse();
  function correct() {
    rhs.fill(0);
    correction.fill(0);
    for (let k = 0; k < nz; k++) {
      for (let j = 0; j < my; j++) {
        for (let i = 0; i < mx; i++) {
          const c = k*slab + j*mx + i;
          const origin = k*plane + 4*(j*nx + i);
          let ax=0, ay=0, az=0, fx=0, fy=0, fz=0;
          for (let m = 0; m < 4; m++) {
            const x = origin + m*nx + 3, y = origin + 3*nx + m;
            if (i + 1 < mx) {
              ax += east[x];
              fx += east[x] * (potential[x+1] - potential[x]);
            }
            if (j + 1 < my) {
              ay += north[y];
              fy += north[y] * (potential[y+nx] - potential[y]);
            }
            if (k + 1 < nz) {
              for (let p = x-3; p <= x; p++) {
                az += up[p];
                fz += up[p] * (potential[p+plane] - potential[p]);
              }
            }
          }
          cx[c] = ax / 4;
          cy[c] = ay / 4;
          cz[c] = az;
          rhs[c] += fx + fy + fz;
          if (i + 1 < mx) rhs[c+1] -= fx;
          if (j + 1 < my) rhs[c+mx] -= fy;
          if (k + 1 < nz) rhs[c+slab] -= fz;
        }
      }
    }
    for (let c = slab; c < slab*(nz-1); c++) {
      const total = cx[c] + cx[c-1] + cy[c] + cy[c-mx] + cz[c] + cz[c-slab];
      weight[c] = total ? 1 / total : 0;
    }
    for (let sweep = 0; sweep < 49; sweep++) {
      for (let k = 1; k < nz-1; k++) {
        for (let j = 1; j < my-1; j++) {
          const row = k*slab + j*mx;
          for (let c = row+1; c < row+mx-1; c++) {
            const adjacent = cx[c]*correction[c+1] + cx[c-1]*correction[c-1]
              + cy[c]*correction[c+mx] + cy[c-mx]*correction[c-mx]
              + cz[c]*correction[c+slab] + cz[c-slab]*correction[c-slab];
            correction[c] += 1.86 * ((adjacent + rhs[c])*weight[c] - correction[c]);
          }
        }
      }
    }
    // Bilinear interpolation from block centres. The outer correction
    // values stay zero so the prescribed far-field potential is unchanged.
    for (let k = 1; k < nz-1; k++) {
      for (let j = 2; j < ny-2; j++) {
        const row = k*slab + ((j-2) >> 2)*mx;
        const v = ((j-2) & 3)*.25 + .125;
        for (let i = 2; i < nx-2; i++) {
          const c = row + ((i-2) >> 2);
          const u = ((i-2) & 3)*.25 + .125;
          const a = correction[c]*(1-u) + correction[c+1]*u;
          const b = correction[c+mx]*(1-u) + correction[c+mx+1]*u;
          potential[k*plane + j*nx + i] += a*(1-v) + b*v;
        }
      }
    }
  }

  function solve(angle, trees, buildings) {
    // Rebuild from bare terrain every time, including when a custom park
    // replaces a building that used to obstruct an entire column.
    for (let s = 0; s < plane; s++) roof[s] = base[s] + .35;
    for (const b of buildings) stampBuilding(b);
    const ux = Math.cos(angle), uy = Math.sin(angle);
    for (let k = 0; k < nz; k++) {
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
          const s = i + j * nx;
          const p = s + k * plane;
          const height = (k + .5) * dz - base[s];
          mobility[p] = k * dz >= roof[s] ? Math.min(1.32, (height / 10) ** .16) : 0;
          potential[p] = (i - nx / 2) * ux + (j - ny / 2) * uy;
        }
      }
    }
    // Approximate the disk of each crown by a radial drag footprint.
    for (const tree of trees) {
      const tx = (tree.x - x0) / dx - .5, ty = (tree.y - y0) / dx - .5;
      const radius = Math.max(1.2, Math.min(2.8, tree.h * .45 / dx));
      for (let j = Math.max(0, Math.ceil(ty-radius)); j <= Math.min(ny-1, ty+radius); j++) {
        for (let i = Math.max(0, Math.ceil(tx-radius)); i <= Math.min(nx-1, tx+radius); i++) {
          const d2 = ((i-tx)**2 + (j-ty)**2) / (radius * radius);
          if (d2 >= 1) continue;
          const s = j * nx + i;
          const top = Math.min(nz, Math.ceil((base[s]+tree.h)/dz));
          for (let k = Math.max(0, Math.floor(base[s]/dz)); k < top; k++) {
            mobility[s + k*plane] *= .42 + .58*d2;
          }
        }
      }
    }
    for (let p = 0; p < count; p++) {
      east[p] = shared(mobility[p], mobility[p+1]);
      north[p] = shared(mobility[p], mobility[p+nx]);
      up[p] = shared(mobility[p], mobility[p+plane]) * zWeight;
    }
    const interior = plane * (nz-1);
    for (let p = plane; p < interior; p++) {
      const total = east[p] + east[p-1] + north[p] + north[p-nx] + up[p] + up[p-plane];
      inverse[p] = total ? 1 / total : 0;
    }
    // Fixed potential on the far sides and at the upper boundary. Finish
    // with the original fine face conductances, including all walls.
    for (let pass = 0; pass < 26; pass++) {
      if (pass === 4 || pass === 10 || pass === 16) correct();
      for (let k = 1; k < nz-1; k++) {
        for (let j = 1; j < ny-1; j++) {
          const row = k * plane + j * nx;
          for (let p = row + 1; p < row + nx-1; p++) {
            if (!inverse[p]) continue;
            const adjacent = east[p] * potential[p+1] + east[p-1] * potential[p-1]
              + north[p] * potential[p+nx] + north[p-nx] * potential[p-nx]
              + up[p] * potential[p+plane] + up[p-plane] * potential[p-plane];
            potential[p] += 1.56 * (adjacent * inverse[p] - potential[p]);
          }
        }
      }
    }
    // Conductance arrays now store normal velocity at each positive face.
    for (let p = 0; p < interior; p++) {
      east[p] *= potential[p+1] - potential[p];
      north[p] *= potential[p+nx] - potential[p];
      up[p] *= (potential[p+plane] - potential[p]) * dz / dx;
    }
  }

  // Interpolate each component across its own cell. Its normal component
  // vanishes on a wall, making trajectories turn along the surface.
  function velocity(position, out) {
    const gx = (position.x - x0) / dx, gy = (position.y - y0) / dx;
    const gz = position.z / dz;
    const i = Math.floor(gx), j = Math.floor(gy), k = Math.floor(gz);
    if (i < 1 || i >= nx-1 || j < 1 || j >= ny-1 || k < 1 || k >= nz-1) return 0;
    const p = i + j * nx + k * plane;
    if (!mobility[p]) return 0;
    out.set(
      east[p-1] + (gx-i) * (east[p] - east[p-1]),
      north[p-nx] + (gy-j) * (north[p] - north[p-nx]),
      up[p-plane] + (gz-k) * (up[p] - up[p-plane])
    );
    return out.length();
  }

  function observe() {
    const ratios = new Float32Array(samples.length);
    for (let s = 0; s < samples.length; s++) {
      const p = samples[s];
      // Horizontal components at column centres equal the average of their
      // two opposite face velocities. Flag occupied positions separately
      // from still air, which is a legitimate zero-speed observation.
      ratios[s] = mobility[p]
        ? .5 * Math.hypot(east[p-1] + east[p], north[p-nx] + north[p])
        : -1;
    }
    return ratios;
  }
  return {solve, velocity, observe};
}

function runWindWorker({data}) {
  const model = createWindModel(data.grid);
  for (const {trees, buildings} of data.plans) {
    model.solve(data.angle, trees, buildings);
    const ratios = model.observe();
    postMessage(ratios, [ratios.buffer]);
  }
  close();
}

function createWindLayer(scene, buildings, ground, treePoints = []) {
  // The complete 640 m square study area and 20 m of exterior terrain
  // on each side. Keep editable lots away from the imposed boundary.
  const nx = 272, ny = 272, nz = 24;
  const dx = 2.5, dz = 4;
  const x0 = -20, y0 = -20, plane = nx * ny;
  const base = new Float32Array(plane), sites = [];
  const group = new THREE.Group();
  group.name = 'Wind paths';
  group.visible = false;
  scene.add(group);

  // Hold the original residential boundary fixed across every scenario.
  // Use the vertical grid layer containing 6 m above the local ground.
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const s = i + nx * j;
      const x = x0 + (i + .5) * dx, y = y0 + (j + .5) * dx;
      base[s] = ground(x,y);
      const k = Math.floor((base[s] + 6) / dz);
      if (x >= 0 && x < 640 && y >= 0 && y < 640) {
        const cell = cells[Math.floor(x/20) + 32 * Math.floor(y/20)];
        if (cell.residential && k >= 1 && k < nz - 1) sites.push(s + k * plane);
      }
    }
  }
  const grid = {nx, ny, nz, dx, dz, x0, y0, base, samples:Uint32Array.from(sites)};
  const model = createWindModel(grid);
  const {velocity} = model;

  // Integrate both directions from a cross-section through the study area.
  // Short midpoint steps keep the curves attached to narrow street canyons.
  function walk(seed, direction) {
    const points = [];
    const v = new THREE.Vector3(), mid = new THREE.Vector3();
    const point = seed.clone();
    for (let i = 0; i < 300; i++) {
      const gain = velocity(point, v);
      if (gain < .045) break;
      points.push({x:point.x, y:point.y, z:point.z, gain});
      const step = direction * 1.65;
      mid.copy(point).addScaledVector(v, step * .5 / gain);
      const next = velocity(mid, v);
      if (next < .045) break;
      point.addScaledVector(v, step / next);
    }
    return points;
  }

  // Constant pixel-width ribbons avoid platform-dependent WebGL line widths.
  // Pulses are spaced by integrated travel time and move faster in fast air.
  const material = new THREE.ShaderMaterial({
    uniforms: {
      viewport: {value:new THREE.Vector2(1280,720)},
      width: {value:1},
      speed: {value:0},
      elapsed: {value:0},
      stops: {value:['#1de5ff','#31f47e','#e9ff31','#ff9808','#ff3819'].map(s => new THREE.Color(s))}
    },
    transparent:true, depthTest:true, depthWrite:false, side:THREE.DoubleSide, toneMapped:false,
    vertexShader:`
      uniform vec2 viewport;
      uniform float width, speed;
      attribute vec3 tangent3;
      attribute vec4 stream;
      varying vec4 flow;
      void main(){
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.);
        vec4 t = projectionMatrix * modelViewMatrix * vec4(tangent3,0.);
        vec2 dir = (t.xy * p.w - p.xy * t.w) * viewport;
        vec2 side = vec2(-dir.y,dir.x) / max(length(dir),.00001);
        p.xy += side * stream.w * width * 2. * p.w / viewport;
        gl_Position = p;
        flow = vec4(stream.x*speed,stream.yzw);
      }
    `,
    fragmentShader:`
      uniform float elapsed, speed;
      uniform vec3 stops[5];
      varying vec4 flow;
      void main(){
        float q=clamp(flow.x/3.,0.,4.);
        vec3 col=mix(stops[0],stops[1],min(q,1.));
        col=mix(col,stops[2],clamp(q-1.,0.,1.));
        col=mix(col,stops[3],clamp(q-2.,0.,1.));
        col=mix(col,stops[4],max(q-3.,0.));
        float tail=mod(elapsed*speed - flow.y,62.);
        float streak=1.-smoothstep(0.,14.,tail);
        float edge=1.-smoothstep(.28+.37*streak,1.,abs(flow.w));
        float alpha=(.74+.26*streak)*edge*flow.z;
        col=mix(col,vec3(1.),.85*pow(streak,5.));
        gl_FragColor=vec4(col,alpha);
        #include <colorspace_fragment>
      }
    `
  });
  material.forceSinglePass = true;
  const ribbons = new THREE.Mesh(new THREE.BufferGeometry(),material);
  ribbons.renderOrder = 6;
  ribbons.onBeforeRender = renderer => {
    renderer.getDrawingBufferSize(material.uniforms.viewport.value);
    material.uniforms.width.value = 1.07 * renderer.getPixelRatio();
  };
  group.add(ribbons);

  let peakRatio = 0, lastAngle = NaN, previousTrees, previousBuildings;
  function trace(angle) {
    const vertices=[], tangents=[], streams=[], triangles=[];
    peakRatio = 0;
    const heights = [6, 12, 20, 31, 46];
    const sx = -Math.sin(angle), sy = Math.cos(angle);
    const test = new THREE.Vector3();
    for (let layer = 0; layer < heights.length; layer++) {
      const spacing = 7.5 + layer * .85;
      const span = Math.ceil((Math.SQRT1_2*nx*dx + 80)/spacing);
      for (let lane = -span; lane <= span; lane++) {
        // Retain the dense residential section. Elsewhere use a sparser
        // section across the map centre, including the southern lots.
        const outer = Math.abs(lane) > 24;
        if (outer && (layer % 2 || lane % 2)) continue;
        const offset = (lane + (layer*.37)%1) * spacing;
        const across = outer ? offset + 80*sy : offset;
        const x = 320+sx*across, y = (outer ? 320 : 400)+sy*across;
        if (x < x0+8 || x > x0+nx*dx-8 || y < y0+8 || y > y0+ny*dx-8) continue;
        const height = heights[layer] + 1.2*Math.sin(lane*1.3+layer);
        const seed = new THREE.Vector3(x,y,ground(x,y)+height);
        if (outer && velocity(seed,test) < .045) {
          // If the seed is inside a building, try nearby open air on the
          // same line. Every displayed point still uses the solved field.
          for (const d of [12,-12,27,-27]) {
            const a = x + d*sy, b = y - d*sx;
            seed.set(a,b,ground(a,b)+height);
            if (velocity(seed,test) >= .045) break;
          }
        }
        const path = walk(seed,-1).reverse();
        path.pop();
        path.push(...walk(seed,1));
        if (path.length < 22) continue;
        let travel = (lane*37 + layer*17) % 62;
        for (let n = 0; n < path.length; n++) {
          const pos = path[n], a = path[n-1] || pos, b = path[n+1] || pos;
          const fade = Math.min(1, n/14, (path.length-1-n)/14);
          if (n) travel += 3.3 / (pos.gain+a.gain);
          peakRatio = Math.max(peakRatio,pos.gain);
          const start = vertices.length/3;
          for (const side of [-1,1]) {
            vertices.push(pos.x,pos.z,-pos.y);
            tangents.push(b.x-a.x,b.z-a.z,a.y-b.y);
            streams.push(pos.gain,travel,fade,side);
          }
          if (n) triangles.push(start-2,start-1,start,start,start-1,start+1);
        }
      }
    }
    const mesh = new THREE.BufferGeometry();
    mesh.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    mesh.setAttribute('tangent3',new THREE.Float32BufferAttribute(tangents,3));
    mesh.setAttribute('stream',new THREE.Float32BufferAttribute(streams,4));
    mesh.setIndex(triangles);
    ribbons.geometry.dispose();
    ribbons.geometry = mesh;
  }

  // With fixed obstacles the model is linear in the reference wind speed.
  // Keep only the small residential samples, indexed by both geometry
  // arrays. Editing the plan replaces its arrays, so old samples expire.
  const measurements = new WeakMap();
  function cacheFor(trees, blocks) {
    let byBuilding = measurements.get(trees);
    if (!byBuilding) measurements.set(trees, byBuilding = new WeakMap());
    let byAngle = byBuilding.get(blocks);
    if (!byAngle) byBuilding.set(blocks, byAngle = new Map());
    return byAngle;
  }

  function update(bearingDeg, speed, trees = treePoints, blocks = buildings) {
    const angle = bearingDeg * Math.PI / 180;
    material.uniforms.speed.value = Math.max(0,speed);
    ribbons.visible = speed > 0;
    if (ribbons.visible && (angle !== lastAngle || trees !== previousTrees || blocks !== previousBuildings)) {
      model.solve(angle, trees, blocks);
      cacheFor(trees, blocks).set(angle, model.observe());
      trace(angle);
      lastAngle = angle;
      previousTrees = trees;
      previousBuildings = blocks;
    }
  }

  // One worker reuses its solver memory across all missing layouts.
  // A local-file browser that disallows blob workers can run the same
  // model in the main thread, yielding between layouts.
  function collect(job, plans) {
    const missing = [];
    const seen = new Set();
    job.maps.forEach((map, i) => {
      if (map.has(job.angle) || seen.has(map)) return;
      seen.add(map);
      const {trees, buildings} = plans[i];
      missing.push({map, plan:{trees, buildings}});
    });
    return new Promise((resolve, reject) => {
      let worker, timer, pos = 0, finished = false;
      function end(success, error) {
        finished = true;
        worker?.terminate();
        clearTimeout(timer);
        if (error) reject(error);
        else resolve(success);
      }
      job.stop = () => end(false);
      function save(values) {
        if (finished) return;
        missing[pos++].map.set(job.angle, values);
        if (pos === missing.length) end(true);
      }
      function local() {
        if (finished) return;
        worker?.terminate();
        worker = null;
        timer = setTimeout(() => {
          if (finished) return;
          try {
            const {trees, buildings} = missing[pos].plan;
            model.solve(job.angle, trees, buildings);
            save(model.observe());
            local();
          } catch (error) {
            end(false, error);
          }
        }, 0);
      }
      let url;
      try {
        const script = [createWindModel.toString(), '\nself.onmessage=', runWindWorker.toString()];
        url = URL.createObjectURL(new Blob(script, {type:'text/javascript'}));
        worker = new Worker(url);
        worker.onmessage = e => save(e.data);
        worker.onerror = e => { e.preventDefault(); local(); };
        worker.postMessage({grid, angle:job.angle, plans:missing.map(item => item.plan)});
      } catch {
        local();
      } finally {
        if (url) URL.revokeObjectURL(url);
      }
    });
  }

  let pending;
  async function compare(bearingDeg, speed, plans) {
    const angle = bearingDeg * Math.PI / 180;
    const maps = plans.map(({trees, buildings}) => cacheFor(trees, buildings));
    if (pending && (pending.angle !== angle || pending.maps.length !== maps.length ||
        maps.some((map, i) => map !== pending.maps[i]))) {
      pending.stop();
      pending = null;
    }
    if (!pending && maps.some(map => !map.has(angle))) {
      pending = {angle, maps};
      pending.ready = collect(pending, plans);
    }
    if (pending) {
      const job = pending;
      try {
        if (!await job.ready) return null;
      } finally {
        if (pending === job) pending = null;
      }
    }
    // Intersect the open-air masks before comparing. A demolished roof
    // must never add an observation to just one layout's mean.
    const values = maps.map(map => map.get(angle));
    const open = values.map(() => []);
    for (let i = 0; i < grid.samples.length; i++) {
      if (values.some(row => row[i] < 0)) continue;
      for (let m = 0; m < values.length; m++) open[m].push(values[m][i]);
    }
    const count = open[0].length;
    if (!count) throw new Error('주거지에 공통으로 측정할 수 있는 실외 지점이 없습니다.');
    const reference = Math.max(0, speed);
    const means = open.map(row => reference * row.reduce((sum, n) => sum + n, 0) / count);
    const rank = Math.ceil(.9 * count) - 1;
    const p90 = open.map(row => reference * row.sort((a,b) => a-b)[rank]);
    return {count, means, p90};
  }
  function animate(timeSeconds) {
    material.uniforms.elapsed.value = timeSeconds;
  }
  function peak() {
    return peakRatio * material.uniforms.speed.value;
  }
  return {group,update,animate,peak,compare};
}

// Regional 10 m wind proxy. Compute a terrain-following horizontal layer,
// not 3D street-canyon flow. The air-column thickness and empirical drag
// enter a conservative div(K grad(phi)) = 0 solve. Unit reference speed
// lets the UI rescale all four layouts without rerunning the solver.
function solveWideWind(grid, bearingDeg, buildings, mode, env={}) {
  const {side:n,dx,x:x0,y:y0,cells}=grid;
  const size=n*n, stride=n+2, inner=(i,j)=>i+1+(j+1)*stride;
  const f=()=>new Float64Array(size), padded=()=>new Float64Array(stride*stride);
  const angle=bearingDeg*Math.PI/180, ux=Math.cos(angle),uy=Math.sin(angle);
  const height=f(),depth=f(),frontal=f(),cover=f(),canopy=f();
  const permeability=padded(), east=padded(),north=padded();
  const tag=['','green_a','green_b','green_custom'][mode];
  const exposure={urban:.87,road:.94,forest:.48,grass:1,crop:.93,wetland:.88,river:1.04,sea:1.09};
  // Spread each surviving rotated footprint across the grid using 3x3
  // samples. Project the facade perpendicular to this wind direction.
  for(const b of buildings){
    const a=b.angle||0, c=Math.cos(a),s=Math.sin(a);
    const width=Math.abs(Math.sin(a-angle))*b.w+Math.abs(Math.cos(a-angle))*b.d;
    const face=width*b.h/(1+b.h/45)/(9*dx*dx), plan=b.w*b.d/(9*dx*dx);
    for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
      const u=Math.floor((b.x-x0+(i*b.w*c-j*b.d*s)/3)/dx);
      const v=Math.floor((b.y-y0+(i*b.w*s+j*b.d*c)/3)/dx);
      if(u<0||u>=n||v<0||v>=n)continue;
      const k=u+v*n;
      frontal[k]+=face;
      cover[k]+=plan;
    }
  }
  for(let k=0;k<size;k++){
    const cell=cells[k];
    height[k]=cell.land_type==='sea'?0:Math.max(0,cell.elevation_m);
    canopy[k]=Math.min(1,Math.max(0,cell[tag]||0));
  }
  for(let j=0,k=0;j<n;j++)for(let i=0;i<n;i++,k++){
    const z=height[k], base=exposure[cells[k].land_type]??.9;
    const gx=(height[i<n-1?k+1:k]-height[i?k-1:k])/(dx*(i&&i<n-1?2:1));
    const gy=(height[j<n-1?k+n:k]-height[j?k-n:k])/(dx*(j&&j<n-1?2:1));
    // The nominal depth, park exposure, and urban drag are assumptions.
    // Fractional green cover retains the 20 m plots in their 80 m parent.
    depth[k]=Math.max(.28,1-z/1000);
    const strength=mode===3?Math.min(2.2,Math.sqrt((env.height??10)/10)*(env.density??1)**.6*({pine:1.13,shrub:.6}[env.species]||1)):1;
    const ground=base+canopy[k]*(Math.max(.28,1-.425*strength)-base)-(mode===3?.06*(env.wall||0)*Math.min(1,cover[k]):0);
    const roughness=1+Math.min(4,1.35*cover[k]+1.25*frontal[k]);
    permeability[inner(i,j)]=depth[k]*ground/(roughness*Math.sqrt(1+gx*gx+gy*gy));
  }

  // Fixed far-field potential one cell beyond the grid. Harmonic means
  // give both neighbours the same normal flux, including along coasts.
  const shared=(a,b)=>2*a*b/(a+b);
  const diag=padded(), inv=padded(), r=padded();
  let maxError=0;
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const k=inner(i,j),v=permeability[k];
    if(!i)east[k-1]=v;
    if(!j)north[k-stride]=v;
    east[k]=i+1<n?shared(v,permeability[k+1]):v;
    north[k]=j+1<n?shared(v,permeability[k+stride]):v;
    const w=east[k-1],s=north[k-stride];
    diag[k]=east[k]+north[k]+w+s;
    inv[k]=1/(diag[k]-w*w*inv[k-1]-s*s*inv[k-stride]);
    r[k]=(east[k]-w)*ux+(north[k]-s)*uy;
    maxError=Math.max(maxError,Math.abs(r[k]));
  }

  // Solve only the departure from the linear far field. IC(0)-preconditioned
  // conjugate gradients, with a per-cell flux residual as the stopping rule.
  const phi=padded(),p=padded(),z=padded(),ap=padded();
  let previous=0,iterations=0;
  while(maxError>1e-6&&iterations<240){
    let rho=0;
    for(let j=0;j<n;j++)for(let k=inner(0,j),end=k+n;k<end;k++)
      z[k]=(r[k]+east[k-1]*z[k-1]+north[k-stride]*z[k-stride])*inv[k];
    for(let j=n-1;j>=0;j--)for(let k=inner(n-1,j),end=k-n;k>end;k--){
      z[k]+=inv[k]*(east[k]*z[k+1]+north[k]*z[k+stride]);
      rho+=z[k]*r[k];
    }
    const beta=previous?rho/previous:0;
    previous=rho;
    for(let k=0;k<p.length;k++)p[k]=z[k]+beta*p[k];
    let product=0;
    for(let j=0;j<n;j++)for(let k=inner(0,j),end=k+n;k<end;k++){
      ap[k]=diag[k]*p[k]-east[k]*p[k+1]-north[k]*p[k+stride]
        -east[k-1]*p[k-1]-north[k-stride]*p[k-stride];
      product+=ap[k]*p[k];
    }
    const alpha=rho/product;
    maxError=0;
    for(let k=0;k<p.length;k++){
      phi[k]+=alpha*p[k];
      r[k]-=alpha*ap[k];
      maxError=Math.max(maxError,Math.abs(r[k]));
    }
    iterations++;
  }
  if(!(maxError<=1e-6))throw Error('광역 바람장의 수렴을 확인하지 못했습니다.');
  const u=f(),v=f(),speed=f(),urban=[];
  let sum=0,peak=0;
  for(let j=0,k=0;j<n;j++)for(let i=0;i<n;i++,k++){
    const w=inner(i,j);
    u[k]=(east[w]*(ux+phi[w+1]-phi[w])+east[w-1]*(ux+phi[w]-phi[w-1]))/(2*depth[k]);
    v[k]=(north[w]*(uy+phi[w+stride]-phi[w])+north[w-stride]*(uy+phi[w]-phi[w-stride]))/(2*depth[k]);
    speed[k]=Math.hypot(u[k],v[k]);
    peak=Math.max(peak,speed[k]);
    // Do not drop cells that changed to parkland from the denominator.
    if(cells[k].land_type==='urban'){sum+=speed[k];urban.push(speed[k]);}
  }
  urban.sort((a,b)=>a-b);
  return {u,v,speed,canopy,ux,uy,iterations,maxError,peak,count:urban.length,
    mean:urban.length?sum/urban.length:0,p90:urban[Math.ceil(.9*urban.length)-1]||0};
}

// RK2 integration in grid coordinates, bilinearly sampling the same cell
// velocities that are published in the report. A second set of short
// tracks fills in sparse corridors behind ridges and dense tower blocks.
function wideStreamPaths(grid, field, elevation) {
  const {side:n,x:x0,y:y0,dx,cells}=grid;
  const paths=[],occupancy=new Uint8Array(4*n*n);
  let u,v;
  function sample(x,y){
    const i=Math.min(n-1,Math.max(0,x-.5)),j=Math.min(n-1,Math.max(0,y-.5));
    const p=Math.min(n-2,Math.floor(i)),q=Math.min(n-2,Math.floor(j));
    const k=p+n*q, tx=i-p,ty=j-q;
    const a=(1-tx)*(1-ty),b=tx*(1-ty),c=(1-tx)*ty,d=tx*ty;
    const U=field.u,V=field.v;
    u=a*U[k]+b*U[k+1]+c*U[k+n]+d*U[k+n+1];
    v=a*V[k]+b*V[k+1]+c*V[k+n]+d*V[k+n+1];
    return Math.hypot(u,v);
  }
  function march(x,y,dir,fill){
    const path=[], step=.36*dir;
    for(let m=0;m<n*4.75&&x>=0&&x<n&&y>=0&&y<n;m++){
      const slot=Math.floor(2*x)+Math.floor(2*y)*(2*n);
      if(fill&&occupancy[slot])break;
      const gain=sample(x,y);
      if(gain<.02)break;
      const a=x0+dx*x,b=y0+dx*y;
      // Reject a trapped integrator near a stagnation point before it
      // retraces a segment. The loop also caps total length at 1.71 spans.
      if(m>=8&&Math.hypot(a-path[m-8].x,b-path[m-8].y)<dx)break;
      const type=cells[Math.floor(x)+n*Math.floor(y)].land_type;
      path.push({x:a,y:b,z:Math.max(0,elevation(a,b))+10,slot,gain,sea:type==='sea'});
      const next=sample(x+.5*step*u/gain,y+.5*step*v/gain);
      if(next<.02)break;
      x+=step*u/next;
      y+=step*v/next;
    }
    return path;
  }
  function add(path,fill){
    if(path.length<16)return;
    for(const {slot} of path){
      occupancy[slot]=occupancy[slot+1]=occupancy[slot-1]=1;
      occupancy[slot+2*n]=occupancy[slot-2*n]=1;
    }
    paths.push({path,fill});
  }
  for(let edge=0;edge<4;edge++){
    // Seed only the prescribed upwind faces. Weak local inflow along
    // a lateral edge would seed a bundle of nearly coincident traces.
    const normal=[field.ux,-field.ux,field.uy,-field.uy][edge];
    if(normal<.1)continue;
    let spacing=.64+edge*.21;
    for(let k=0;spacing<n;k++){
      const t=spacing;
      spacing+=(1.35+.21*Math.sin(k*3.53+edge))/normal;
      const x=edge<2?(edge?n-.01:.01):t;
      const y=edge>=2?(edge===3?n-.01:.01):t;
      const gain=sample(x,y);
      const entering=edge===0?u:edge===1?-u:edge===2?v:-v;
      if(entering>.18*gain)add(march(x,y,1,false),false);
    }
  }
  for(let j=1;j<n;j+=2)for(let i=1;i<n;i+=2){
    const k=i+n*j;
    if(!['road','urban','crop','forest'].includes(cells[k].land_type))continue;
    const x=i+.5,y=j+.5;
    if(occupancy[2*i+1+(2*j+1)*2*n])continue;
    const left=march(x,y,-1,true).reverse();
    left.pop();
    add(left.concat(march(x,y,1,true)),true);
  }
  return paths;
}

function createWideWind(effects,coast,city) {
  const group=new THREE.Group();
  group.name='Regional wind';
  group.visible=false;
  effects.add(group);
  const uniforms={
    viewport:{value:new THREE.Vector2(1280,720)},ratio:{value:1},
    elapsed:{value:0},reference:{value:0},difference:{value:0},
    stops:{value:['#1de5ff','#31f47e','#e9ff31','#ff9808','#ff3819'].map(hex=>new THREE.Color(hex))}
  };
  // A narrow core and dark translucent outline stay legible over white
  // roofs and water. Travel integrates inverse speed, so pulses slow down
  // in sheltered zones. Elapsed display time is accelerated for readability.
  const material=new THREE.ShaderMaterial({
    uniforms,depthWrite:false,transparent:true,side:THREE.DoubleSide,toneMapped:false,
    vertexShader:`
      attribute vec3 pathStep;
      attribute vec4 flow;
      uniform vec2 viewport;
      uniform float ratio;
      varying vec4 ribbon;
      void main(){
        vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.);
        vec4 q=projectionMatrix*modelViewMatrix*vec4(pathStep,0.);
        vec2 dir=(q.xy*p.w-p.xy*q.w)*viewport;
        vec2 side=vec2(-dir.y,dir.x)/max(length(dir),.00001);
        p.xy+=side*flow.w*ratio*4.6*p.w/viewport;
        gl_Position=p;
        ribbon=flow;
      }`,
    fragmentShader:`
      varying vec4 ribbon;
      uniform float elapsed,reference,difference;
      uniform vec3 stops[5];
      void main(){
        float s=clamp(ribbon.x*reference/3.,0.,4.);
        vec3 col=mix(stops[0],stops[1],min(s,1.));
        col=mix(col,stops[2],clamp(s-1.,0.,1.));
        col=mix(col,stops[3],clamp(s-2.,0.,1.));
        col=mix(col,stops[4],max(s-3.,0.));
        float trailing=mod(elapsed*reference*1.3-ribbon.y,17.);
        float pulse=1.-smoothstep(.0,4.4,trailing);
        float d=abs(ribbon.w);
        float narrow=1.-smoothstep(.04+.13*pulse,.48+.16*pulse,d);
        float edge=1.-smoothstep(.16,.95,d);
        vec3 tint=mix(col,vec3(1.),.85*pow(pulse,4.));
        tint=mix(vec3(.003,.022,.05),tint,smoothstep(.04,.36,narrow));
        float opacity=(.27*edge+.73*narrow)*(.75+.25*pulse);
        gl_FragColor=vec4(tint,opacity*ribbon.z*mix(1.,.44+.4*pulse,difference));
        #include <colorspace_fragment>
      }`
  });
  material.forceSinglePass=true;
  const ribbons=new THREE.Mesh(new THREE.BufferGeometry(),material);
  ribbons.renderOrder=6;
  ribbons.onBeforeRender=renderer=>{
    renderer.getDrawingBufferSize(uniforms.viewport.value);
    uniforms.ratio.value=renderer.getPixelRatio();
  };
  group.add(ribbons);
  const cursor=new THREE.Mesh(new THREE.RingGeometry(.49,.57,36),new THREE.MeshBasicMaterial({
    color:0xffe286,depthTest:false,depthWrite:false,side:THREE.DoubleSide,transparent:true
  }));
  cursor.rotation.x=-Math.PI/2;
  cursor.visible=false;
  cursor.renderOrder=8;
  group.add(cursor);

  function drawPaths(grid,field) {
    const paths=wideStreamPaths(grid,field,coast.ground);
    let count=0;
    for(const item of paths)count+=item.path.length;
    const pos=new Float32Array(6*count),step=new Float32Array(6*count);
    const flow=new Float32Array(8*count),idx=new Uint32Array(6*(count-paths.length));
    let offset=0, index=0;
    for(let lane=0;lane<paths.length;lane++){
      const {path,fill}=paths[lane];
      let time=(lane*6.493)%17;
      for(let i=0;i<path.length;i++){
        const p=path[i],a=path[i-1]||p,b=path[i+1]||p;
        const fade=Math.min(1,i/9,(path.length-1-i)/9)*(fill?.82:1)*(p.sea?.65:1);
        if(i){
          time+=.72/(a.gain+p.gain);
          idx[index++]=offset-2;idx[index++]=offset-1;idx[index++]=offset;
          idx[index++]=offset;idx[index++]=offset-1;idx[index++]=offset+1;
        }
        for(let side=-1;side<=1;side+=2){
          const k=3*offset,j=4*offset;
          pos[k]=p.x;pos[k+1]=p.z;pos[k+2]=-p.y;
          step[k]=b.x-a.x;step[k+1]=b.z-a.z;step[k+2]=a.y-b.y;
          flow[j]=p.gain;flow[j+1]=time;flow[j+2]=fade;flow[j+3]=side;
          offset++;
        }
      }
    }
    const mesh=new THREE.BufferGeometry();
    mesh.setAttribute('position',new THREE.BufferAttribute(pos,3));
    mesh.setAttribute('pathStep',new THREE.BufferAttribute(step,3));
    mesh.setAttribute('flow',new THREE.BufferAttribute(flow,4));
    mesh.setIndex(new THREE.BufferAttribute(idx,1));
    ribbons.geometry.dispose();
    ribbons.geometry=mesh;
  }

  const records=new Map();
  let record,active,drawn,reference=0,angle=0;
  let deltaLayer,deltaScope='',showDelta=false;
  // One texel per analysis cell. Keep the terrain geometry unchanged when
  // comparing plans, including on converted sites whose roofs disappeared.
  function paintDifference(){
    uniforms.difference.value=showDelta?1:0;
    if(deltaLayer)deltaLayer.visible=false;
    if(!showDelta||!record||!reference||active===record.fields[0])return;
    const {grid,scope,fields}=record;
    const {side,dx}=grid;
    if(deltaScope!==scope){
      if(deltaLayer){
        group.remove(deltaLayer);
        deltaLayer.geometry.dispose();
        deltaLayer.material.map.dispose();
        deltaLayer.material.dispose();
      }
      const tex=new THREE.DataTexture(new Uint8Array(side*side*4),side,side,THREE.RGBAFormat);
      tex.minFilter=tex.magFilter=THREE.NearestFilter;
      tex.colorSpace=THREE.SRGBColorSpace;
      const mesh=new THREE.PlaneGeometry(1,1,side*2,side*2);
      const {position,uv}=mesh.attributes;
      for(let i=0;i<position.count;i++){
        const x=grid.x+side*dx*uv.getX(i),y=grid.y+side*dx*uv.getY(i);
        position.setXYZ(i,x,Math.max(0,coast.ground(x,y))+1.8,-y);
      }
      deltaLayer=new THREE.Mesh(mesh,new THREE.MeshBasicMaterial({
        map:tex,transparent:true,depthWrite:false,depthTest:false,toneMapped:false,alphaTest:.01
      }));
      deltaLayer.renderOrder=5;
      group.add(deltaLayer);
      deltaScope=scope;
    }
    const tex=deltaLayer.material.map, rgba=tex.image.data;
    rgba.fill(0);
    for(let k=0;k<active.speed.length;k++){
      const delta=(active.speed[k]-fields[0].speed[k])*reference;
      if(Math.abs(delta)<.01)continue;
      const strength=Math.min(1,Math.sqrt(Math.abs(delta)));
      const i=k*4;
      rgba[i]=delta>0?255:41;
      rgba[i+1]=delta>0?130:204;
      rgba[i+2]=delta>0?71:255;
      rgba[i+3]=Math.round(101+132*strength);
    }
    tex.needsUpdate=true;
    deltaLayer.visible=true;
  }
  function setDifference(on){
    if(showDelta===!!on)return;
    showDelta=!!on;
    paintDifference();
  }
  function invalidate(){
    record=active=drawn=null;
    records.clear();
    cursor.visible=false;
    if(deltaLayer)deltaLayer.visible=false;
  }
  function update(scope,bearingDeg,speed,plans,mode){
    const direction=((+bearingDeg%360)+360)%360;
    let data=records.get(scope);
    if(!data||data.direction!==direction||plans.some((p,i)=>data.sources[i]!==p.buildings)){
      const grid=wideData(scope);
      const sources=plans.map(p=>p.buildings);
      const fields=sources.map((buildings,i)=>solveWideWind(grid,direction,buildings,i,typeof envSettings==="function"?envSettings():{}));
      data={scope,grid,direction,sources,fields};
      // At most one orientation per scope, retaining the four layout
      // solutions for instant switching, playback and speed adjustments.
      records.set(scope,data);
    }
    record=data;
    active=record.fields[mode];
    reference=uniforms.reference.value=Math.max(0,+speed);
    angle=direction;
    if(reference&&drawn!==active){
      drawPaths(record.grid,active);
      drawn=active;
    }
    ribbons.visible=reference>0;
    cursor.visible=false;
    paintDifference();
    const means=record.fields.map(f=>f.mean*reference),p90=record.fields.map(f=>f.p90*reference);
    return {means,p90,count:active.count};
  }
  function inspect(x,y){
    if(!record)return '';
    const {grid,fields}=record;
    const i=Math.floor((x-grid.x)/grid.dx),j=Math.floor((y-grid.y)/grid.dx);
    cursor.visible=i>=0&&i<grid.side&&j>=0&&j<grid.side;
    if(!cursor.visible)return '계산 범위 안의 지점을 선택하세요.';
    const k=i+j*grid.side;
    const px=grid.x+(i+.5)*grid.dx,py=grid.y+(j+.5)*grid.dx;
    cursor.position.set(px,Math.max(0,coast.ground(px,py))+11,-py);
    cursor.scale.setScalar(grid.dx);
    const value=active.speed[k]*reference,base=fields[0].speed[k]*reference;
    const delta=value-base;
    return '('+i+', '+j+') · '+value.toFixed(2)+' m/s · 원본 대비 '+
      (delta>=.0005?'+':'')+(Math.abs(delta)<.0005?'0.000':delta.toFixed(3))+' m/s';
  }
  function save(){
    if(!record)return;
    const {grid,fields,scope}=record;
    const {cells,side,dx}=grid;
    const columns=['범위','격자 간격(m)','열 i','행 j','동쪽 위치(m)','북쪽 위치(m)','토지 피복','기존 도시 포함',
      '표고(m)','진행 방향(도 동쪽 기준 반시계)','기준 풍속(m/s)','지상 높이 근사(m)'];
    for(const label of ['원본','A 하천 주변형','B 분산형',typeof planLabel==='function'?planLabel():'내 배치']){
      for(const quantity of ['추가 녹지(m²)','동쪽 풍속(m/s)','북쪽 풍속(m/s)','수평 풍속(m/s)','원본 대비(m/s)'])
        columns.push(label+' '+quantity);
    }
    const rows=[columns.join(',')];
    for(let k=0;k<cells.length;k++){
      const c=cells[k],i=k%side,j=Math.floor(k/side);
      const row=[scope==='city'?'섬 전체':'광역',dx,i,j,grid.x+(i+.5)*dx,grid.y+(j+.5)*dx,
        c.land_type,+(c.land_type==='urban'),c.elevation_m.toFixed(4),angle,reference,10];
      for(const f of fields)row.push(f.canopy[k]*dx*dx,
        (reference*f.u[k]).toFixed(6),(reference*f.v[k]).toFixed(6),
        (reference*f.speed[k]).toFixed(6),(reference*(f.speed[k]-fields[0].speed[k])).toFixed(6));
      rows.push(row.join(','));
    }
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob(['\uFEFF',rows.join('\r\n')],{type:'text/csv;charset=utf-8'}));
    a.download='ECO-NEXUS_wind_'+scope+'_'+angle+'deg_'+reference+'ms.csv';
    document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }
  return {group,update,inspect,save,invalidate,setDifference,
    animate:t=>{uniforms.elapsed.value=t;},peak:()=>active?active.peak*reference:0};
}
