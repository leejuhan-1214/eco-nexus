// Hydraulic quantities use metres, seconds and east/north discharges in m³/s.
// This layer can render against the cached urban depth buffer in a second scene.
function createRainLayer(scene, coast, camera) {
  const group = new THREE.Group();
  group.name = 'Rain and surface runoff';
  group.visible = false;
  scene.add(group);

  const elapsed = {value: 0};
  const intensity = {value: 0};
  const heatmap = {value: 0};
  const depthColors = ['#77d8f3', '#219dea', '#1658d5', '#7146ce', '#c53676'];
  const dryDepth = .00001;
  const side = 32;
  const cornerSide = side + 1;
  const corners = new Float32Array(cornerSide * cornerSide);
  const wet = new Float32Array(side * side);
  const cornerIndices = new Uint16Array(wet.length * 4);
  const positions = new Float32Array(wet.length * 12 * 3);
  const state = new THREE.BufferAttribute(new Float32Array(wet.length * 12 * 4), 4);
  const displacement = new THREE.BufferAttribute(new Float32Array(wet.length * 12), 1);
  displacement.setUsage(THREE.DynamicDrawUsage);
  const velocity = new Float32Array(wet.length);
  const frameTime = {value: 0};
  state.setUsage(THREE.DynamicDrawUsage);

  // Use exactly the same four triangles as the C++ land surface. The centre
  // has the measured depth. The corners join adjacent cells without cracks.
  for (let k = 0; k < wet.length; k++) {
    const sw = Math.floor(k / side) * cornerSide + k % side;
    cornerIndices.set([sw, sw + 1, sw + cornerSide + 1, sw + cornerSide], k * 4);
    const patch = surface[k];
    let index = k * 36;
    for (let t = 0; t < 4; t++) {
      for (const start of [0, 3 + t * 3, 3 + ((t + 1) % 4) * 3]) {
        positions[index++] = patch[start];
        positions[index++] = patch[start + 2];
        positions[index++] = -patch[start + 1];
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('hydro', state);
  geometry.setAttribute('travel', displacement);
  const water = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    transparent: true, depthTest: true, depthWrite: false,
    extensions: {derivatives: true},
    uniforms: {
      elapsed, frameTime, intensity, heatmap,
      hasView:{value:false}, cityImage:{value:null}, cityDepth:{value:null},
      projection:{value:camera.projectionMatrix},
      noiseMap: coast.uniforms.uNoise,
      depthColors: {value: depthColors.map(c => new THREE.Color(c))}
    },
    vertexShader: `
      attribute vec4 hydro;
      attribute float travel;
      varying vec3 point;
      varying float distanceAlongFlow;
      varying float depthAtPoint;
      varying vec3 sampleData;
      void main(){
        point = position + vec3(0., hydro.x, 0.);
        depthAtPoint = hydro.x;
        distanceAlongFlow = travel;
        sampleData = hydro.yzw;
        vec4 clip = projectionMatrix * modelViewMatrix * vec4(point, 1.);
        // Street stripes and asphalt sit up to 53 cm above the ground mesh.
        // Bias only the depth test. Neither projection XY nor height changes.
        float slope = abs(normalize(cameraPosition - point).y);
        float bias = .57 / max(.4, slope);
        clip.z += projectionMatrix[3][2] * bias / max(clip.w, 1.);
        gl_Position = clip;
      }
    `,
    fragmentShader: `
      uniform sampler2D noiseMap;
      uniform sampler2D cityImage, cityDepth;
      uniform bool hasView;
      uniform mat4 projection;
      uniform vec3 depthColors[5];
      uniform float elapsed, frameTime, intensity, heatmap;
      varying vec3 point;
      varying float distanceAlongFlow;
      varying float depthAtPoint;
      varying vec3 sampleData;

      // Short, screen-space reflection rays use the existing static depth buffer.
      // Prefer the cloud reflection for distant, off-screen or occluded rays.
      vec3 reflectedCity(vec3 ray, vec3 sky) {
        if (!hasView || length(cameraPosition-point) > 510. || ray.y < .08) return sky;
        vec3 p = (viewMatrix * vec4(point,1.)).xyz;
        vec3 d = mat3(viewMatrix) * ray;
        float previous = .5;
        float dist = 1.25;
        for (int i=0; i<10; ++i) {
          vec4 q = projection * vec4(p+d*dist,1.);
          vec2 uv = q.xy/q.w*.5+.5;
          if (min(uv.x,uv.y)<0. || max(uv.x,uv.y)>1. || q.w<1.) break;
          float z = 2.*texture2D(cityDepth,uv).x-1.;
          float delta = q.w - projection[3][2]/(z+projection[2][2]);
          if(delta > 0.) {
            if(delta > 4.+2.*(dist-previous))break;
            return mix(texture2D(cityImage,uv).rgb,sky,smoothstep(20.,80.,dist));
          }
          previous=dist;
          dist*=1.56;
        }
        return sky;
      }

      vec3 legend(float h) {
        if (h < .01) return depthColors[0];
        if (h < .05) return depthColors[1];
        if (h < .10) return depthColors[2];
        if (h < .30) return depthColors[3];
        return depthColors[4];
      }

      // One expanding impact per small tile. Reduce the contrast at altitude
      // as soon as an impact falls below the screen sampling resolution.
      float impacts(vec2 xy, float footprint) {
        vec2 p = xy / 3.5;
        vec4 seed = texture2D(noiseMap, (floor(p) + .5) / 256.);
        float age = fract(elapsed * (1.15 + .75 * seed.r) + seed.g);
        float dist = length(fract(p) - .5 - (seed.ba - .5) * .43);
        float width = max(.009, footprint * .15);
        float ring = 1. - smoothstep(.004, width, abs(dist - age * .29));
        return ring * (1. - age) * (1. - smoothstep(.45, 1.2, footprint));
      }

      float streaks(vec2 xy, vec2 direction, float speed, float travelM, float footprint) {
        // Rotate the streaks around their own cell to avoid large screen
        // jumps when a remote patch of water changes direction.
        vec2 tile = floor(xy / 20.);
        xy -= tile * 20. + 10.;
        xy += texture2D(noiseMap, (tile + .5) / 256.).xy * 11.;
        vec2 tangent = vec2(-direction.y, direction.x);
        float lateral = dot(tangent, xy) / 5.7;
        float lane = floor(lateral);
        vec4 seed = texture2D(noiseMap, vec2((lane + .5) / 256., .314));
        float offset = (fract(lateral) - .27 - .46 * seed.z) * 5.7;
        float period = 13. + 9. * seed.x;
        float phase = dot(direction, xy) - travelM;
        float behind = mod(seed.g * period - phase, period);
        float tail = 1. - smoothstep(0., 2.7 + 3. * seed.w, behind);
        float width = clamp(.6 * footprint, .09, .7);
        float line = 1. - smoothstep(0., width, abs(offset));
        return line * tail * smoothstep(.002, .055, speed);
      }

      void main() {
        vec2 xy = vec2(point.x, -point.z);
        float footprint = max(length(dFdx(xy)), length(dFdy(xy)));
        float measured = sampleData.x;
        if (measured <= 0.) discard;
        vec2 flux = sampleData.yz;
        float q = length(flux);
        vec2 direction = flux / max(q, .000001);
        float speed = q / (20. * measured);
        float travelM = distanceAlongFlow + max(0., elapsed - frameTime) * min(13., 2.6 + speed * 11.);
        vec3 rgb;
        float alpha;
        if (heatmap > .5) {
          rgb = legend(measured);
          alpha = .84;
        } else {
          // Only the reflective surface uses interpolated depths. The
          // legend always classifies the unmodified simulation cells.
          float h = depthAtPoint;
          vec2 transport = direction * travelM * .12;
          vec4 ripple = texture2D(noiseMap, (xy - transport) * .012 + elapsed * vec2(.004, -.006));
          vec4 broad = texture2D(noiseMap, (xy - transport) * .0017 - elapsed * vec2(.001, .002));
          vec2 slope = (ripple.xy - .5) * .135 + (broad.xy - .5) * .058;
          vec3 n = normalize(vec3(slope.x, 1., slope.y));
          vec3 view = normalize(cameraPosition - point);
          float fresnel = pow(1. - clamp(dot(n, view), 0., 1.), 3.);
          float glint = max(0., dot(reflect(-view, n), normalize(vec3(-.53, .84, -.41))));
          vec3 shallow = vec3(.021, .104, .147);
          vec3 deep = vec3(.006, .057, .108);
          rgb = mix(shallow, vec3(.019,.21,.313), smoothstep(.008,.051,h));
          rgb = mix(rgb, deep, smoothstep(.055, .24, h));
          rgb *= .72 + .32 * broad.b + .19 * ripple.b;
          vec3 sky = vec3(.31,.44,.56)*(.72+.39*broad.a);
          vec3 reflected = reflectedCity(reflect(-view,n),sky);
          rgb = mix(rgb, reflected, .12+.65*fresnel+.17*smoothstep(.03,.13,h));
          rgb += vec3(.78, .92, 1.) * (.28 * pow(glint, 22.) + .55 * pow(glint, 154.));
          if (intensity > 0.) rgb += vec3(.34, .49, .65) * impacts(xy, footprint) * intensity;
          alpha = (.12 + .28 * smoothstep(.001, .023, h) + .32 * smoothstep(.016,.056,h) + .2 * smoothstep(.05, .2, h))
                * smoothstep(0., .0015, h);
        }
        float pulse = streaks(xy, direction, speed, travelM, footprint);
        pulse *= smoothstep(.0003, .003, measured) * (1. - heatmap * .82);
        rgb = mix(rgb, vec3(.87, .98, 1.), pulse);
        gl_FragColor = vec4(rgb, max(alpha, pulse));
        #include <colorspace_fragment>
      }
    `
  }));
  water.name = 'Measured water surface';
  water.frustumCulled = false;
  water.visible = false;
  water.renderOrder = 4;
  group.add(water);

  function setFrame(depth, flowX, flowY) {
    let hasWater = false;
    for (let k = 0; k < wet.length; k++) {
      const included = cells[k].land_type !== 'river' && depth[k] >= dryDepth;
      wet[k] = included ? depth[k] : 0;
      hasWater ||= included;
    }
    water.visible = hasWater;
    const dt = Math.max(0, elapsed.value - frameTime.value);
    frameTime.value = elapsed.value;
    if (!hasWater) {
      velocity.fill(0);
      displacement.array.fill(0);
      return;
    }
    for (let j = 0; j <= side; j++) {
      for (let i = 0; i <= side; i++) {
        const lo = Math.max(0, i - 1), hi = Math.min(side - 1, i);
        const south = Math.max(0, j - 1) * side, north = Math.min(side - 1, j) * side;
        corners[j * cornerSide + i] = .25 * (wet[south + lo] + wet[south + hi] +
                                            wet[north + lo] + wet[north + hi]);
      }
    }
    for (let k = 0; k < wet.length; k++) {
      const h = wet[k];
      const east = flowX?.[k] || 0, north = flowY?.[k] || 0;
      // Preserve tracer positions as the solver changes its discharge.
      // The visual speed is scaled and capped for legibility from above.
      const distance = h ? displacement.getX(k * 12) + velocity[k] * dt : 0;
      displacement.array.fill(distance, k * 12, k * 12 + 12);
      velocity[k] = h ? Math.min(13, 2.6 + Math.hypot(east, north) * 11 / (20 * h)) : 0;
      for (let t = 0; t < 4; t++) {
        const vertex = 12 * k + 3 * t;
        const a = cornerIndices[4 * k + t], b = cornerIndices[4 * k + ((t + 1) % 4)];
        state.setXYZW(vertex, h, h, east, north);
        state.setXYZW(vertex + 1, corners[a], h, east, north);
        state.setXYZW(vertex + 2, corners[b], h, east, north);
      }
    }
    state.needsUpdate = true;
    displacement.needsUpdate = true;
  }

  // Raindrops near the lens have subpixel tails and a finite depth. They are
  // weather cues only, independent of the volume added by the hydraulic model.
  const maxDrops = 3500;
  const drops = new THREE.InstancedBufferGeometry();
  drops.setAttribute('position', new THREE.Float32BufferAttribute([
    -1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0
  ], 3));
  // The local +Y axis projects downwards along the falling streak.
  drops.setIndex([0, 2, 1, 0, 3, 2]);
  const seeds = new Float32Array(maxDrops * 4);
  let rng = 872917;
  for (let i = 0; i < seeds.length; i++) {
    rng = (Math.imul(1664525, rng) + 1013904223) >>> 0;
    seeds[i] = rng / 4294967296;
  }
  drops.setAttribute('dropSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  const viewport = {value:new THREE.Vector2(1366, 768)};
  const rainfall = new THREE.Mesh(drops, new THREE.ShaderMaterial({
    transparent: true, depthTest: true, depthWrite: false,
    uniforms: {elapsed, intensity, viewport},
    vertexShader: `
      uniform float elapsed, intensity;
      uniform vec2 viewport;
      attribute vec4 dropSeed;
      varying float strength;
      varying vec2 local;
      void main() {
        float distanceM = 14. + 77. * dropSeed.z;
        float phase = fract(dropSeed.y + elapsed * (19. / distanceM + .12));
        float start = fract(dropSeed.x + .16 * phase - .08);
        vec2 location = vec2(start, 1. - phase) * 2.12 - 1.06;
        vec2 heading = normalize(vec2(.16 * viewport.x / viewport.y, -1.));
        vec2 lateral = vec2(-heading.y, heading.x);
        float lengthPx = clamp(viewport.y * .49 / distanceM, 4., 24.) * (.65 + dropSeed.w);
        vec2 offset = heading * lengthPx * position.y + lateral * position.x * .84;
        local = position.xy;
        strength = (.14 + .27 * dropSeed.w) * (.56 + intensity * .44);
        vec4 p = projectionMatrix * vec4(0.,0.,-distanceM,1.);
        p.xy = (location + offset * 2. / viewport) * p.w;
        gl_Position = p;
      }
    `,
    fragmentShader: `
      varying vec2 local;
      varying float strength;
      void main() {
        float opacity = strength * (1. - abs(local.x)) * smoothstep(0.,.86,local.y);
        gl_FragColor = vec4(.69, .86, 1., opacity);
        #include <colorspace_fragment>
      }
    `
  }));
  rainfall.name = 'Rainfall';
  rainfall.visible = false;
  rainfall.frustumCulled = false;
  rainfall.renderOrder = 7;
  rainfall.onBeforeRender = renderer => renderer.getDrawingBufferSize(viewport.value);
  group.add(rainfall);

  function setRain(mmH) {
    intensity.value = Math.min(1, Math.sqrt(Math.max(0, mmH) / 200));
    drops.instanceCount = Math.round(maxDrops * intensity.value);
    rainfall.visible = drops.instanceCount > 0;
  }
  function animate(seconds) {
    elapsed.value = seconds;
  }
  function setHeatmap(enabled) {
    heatmap.value = enabled ? 1 : 0;
  }
  function setBackground(buffer) {
    const u = water.material.uniforms;
    u.hasView.value = !!buffer;
    u.cityImage.value = buffer?.texture ?? null;
    u.cityDepth.value = buffer?.depthTexture ?? null;
  }
  // A paired comparison uses the same cells, storm and instant for both
  // maps. Draw above roofs so that buildings cannot conceal changed cells.
  const delta=new THREE.InstancedMesh(new THREE.PlaneGeometry(18.9,18.9),
    new THREE.MeshBasicMaterial({transparent:true,opacity:.83,depthWrite:false,depthTest:false,
      side:THREE.DoubleSide}),cells.length);
  const tile=new THREE.Matrix4().makeRotationX(-Math.PI*.5);
  const wetter=new THREE.Color('#ff6347'),drier=new THREE.Color('#63ffb5');
  delta.visible=false;delta.frustumCulled=false;delta.renderOrder=10;
  group.add(delta);
  function setDifference(original,plan){
    let added=0,removed=0;
    delta.count=0;
    if(original && plan && original!==plan) for(let i=0;i<cells.length;i++){
      if(cells[i].land_type!=='urban')continue;
      const a=original.depth[i]>=.05,b=plan.depth[i]>=.05;
      if(a===b)continue;
      const [x,y,z]=surface[i];
      tile.setPosition(x,z+.2,-y);
      delta.setMatrixAt(delta.count,tile);
      delta.setColorAt(delta.count++,b?wetter:drier);
      if(b)added+=400;else removed+=400;
    }
    delta.visible=delta.count>0;
    if(delta.visible)delta.instanceMatrix.needsUpdate=delta.instanceColor.needsUpdate=true;
    return {added,removed};
  }
  return {group, setFrame, setRain, animate, setHeatmap, setBackground, setDifference};
}
