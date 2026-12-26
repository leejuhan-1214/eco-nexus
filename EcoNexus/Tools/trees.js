// Each atlas texel stores a canopy normal (R/G), local light exposure (B)
// and leaf coverage (A). A depth buffer lets small leaf clusters overlap.
function makeCanopyAtlas() {
  const tileSize = 128;
  const width = tileSize * 4;
  const height = tileSize * 2;
  const data = new Uint8Array(width * height * 4);
  const depth = new Float32Array(tileSize * tileSize);
  let state = 1729;
  function random() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  }

  // Neutral padding avoids dark, saturated rims as the atlas is mipmapped.
  for (let i = 0; i < data.length; i += 4) {
    data[i] = data[i + 1] = data[i + 2] = 128;
  }
  for (let tile = 0; tile < 8; tile++) {
    const left = (tile % 4) * tileSize;
    const bottom = Math.floor(tile / 4) * tileSize;
    depth.fill(-100);
    function cluster(x, y, z, radius, tint) {
      const x0 = Math.max(3, Math.floor(x - radius));
      const x1 = Math.min(tileSize - 4, Math.ceil(x + radius));
      const y0 = Math.max(3, Math.floor(y - radius));
      const y1 = Math.min(tileSize - 4, Math.ceil(y + radius));
      for (let py = y0; py <= y1; py++) {
        for (let px = x0; px <= x1; px++) {
          const dx = (px - x) / radius;
          const dy = (py - y) / radius;
          const r2 = dx * dx + dy * dy;
          if (r2 > 1 || r2 > 0.53 + random() * 0.8) continue;
          const leafZ = z + Math.sqrt(1 - r2) * radius + random() * 2;
          const pixel = py * tileSize + px;
          if (leafZ < depth[pixel]) continue;
          depth[pixel] = leafZ;

          const index = 4 * ((py + bottom) * width + px + left);
          const nx = (px - 64) * 0.012 + dx * 0.42 + (random() - 0.5) * 0.57;
          const ny = (py - 64) * 0.012 + dy * 0.42 + (random() - 0.5) * 0.57;
          const scale = 126 / Math.max(1, Math.hypot(nx, ny));
          data[index] = 128 + nx * scale;
          data[index + 1] = 128 + ny * scale;
          // Fine clumps share a larger branch shadow. Bake the self-occlusion
          // into the mip levels so distant groves do not become solid orbs.
          const light = 0.39 + leafZ * 0.0104 - r2 * 0.17 + (random() - 0.5) * 0.36;
          data[index + 2] = Math.min(255, 255 * Math.max(0, light * tint));
          data[index + 3] = 255;
        }
      }
    }

    // The two conifer tiles have a leader and progressively wider whorls.
    // Store the same normals and coverage used by deciduous crowns so the
    // depth pass and day/night shading sample an identical silhouette.
    if(tile>=6) {
      for(let level=0;level<12;level++) {
        const y=114-level*8.44;
        const extent=5+level*(tile===6?3.99:3.52);
        const shade=.82+random()*.25;
        cluster(64,y,11,10,shade);
        for(let side=-1;side<=1;side+=2) {
          for(let sprig=0;sprig<34;sprig++) {
            const f=random();
            const reach=(extent+random()*4)*f;
            cluster(64+side*reach,y+random()*8-f*extent*.35,
                    14+random()*14-f*5,3+random()*5,shade+random()*.24);
          }
        }
      }
      continue;
    }

    // Vary width, crown offset and the lobes of the six broadleaf profiles.
    const branches = 10 + Math.floor(random() * 7);
    const axis = random() * Math.PI;
    const lean = (random()-.5)*11;
    const ratio = [.94,.78,1.,.69,.95,.84][tile];
    for (let branch = 0; branch < branches; branch++) {
      const angle = branch * 2.39996 + random() * 0.7;
      const lobe=.5+.5*Math.sin(angle*(3+tile%3)+axis);
      const reach = Math.sqrt(branch / branches) * (31+12*lobe+random()*4);
      const x = 64 + ratio*Math.cos(angle)*reach + lean*Math.sin(angle);
      const y = 64 + Math.sin(angle)*reach;
      const z = Math.sqrt(46 * 46 - reach * reach) * 0.61 + random() * 13;
      const size = 10 + 6 * random();
      const tint = 0.67 + random() * 0.57;
      cluster(x, y, z, size*.81, tint * 0.58);
      // Deep, shaded foliage connects the main limbs to the centre of
      // the crown. Open skylight remains visible between the twig tips.
      cluster(x*.57+27.52,y*.57+27.52,z*.6,size*.95,tint*.53);
      for (let sprig = 0; sprig < 20; sprig++) {
        const azimuth = random() * Math.PI * 2;
        const dist = Math.sqrt(random());
        const dx = Math.cos(azimuth) * size * dist;
        const dy = Math.sin(azimuth) * size * dist;
        const dz = Math.sqrt(1 - dist * dist) * size;
        cluster(x + dx, y + dy, z + dz, 2.45 + random() * 5, tint);
        if(sprig%3===0){
          // Separate small twigs near the rim instead of one smooth canopy.
          cluster(x+dx*1.42,y+dy*1.42,z+dz,1.5+random()*2.4,tint*.93);
        }
      }
    }
  }
  const texture = new THREE.DataTexture(data, width, height);
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// A shadow camera sees the same crown silhouette as the main camera.
function orientCanopy(shader) {
  shader.vertexShader = 'attribute vec2 treeTile;\n' + shader.vertexShader
    .replace('#include <uv_vertex>', `
      #include <uv_vertex>
      vMapUv = (treeTile + uv) * vec2(0.25, 0.5);
    `)
    .replace('#include <project_vertex>', `
      vec4 mvPosition = modelViewMatrix * instanceMatrix[3];
      float diameter = instanceMatrix[0].x;
      float verticalSize = mix(instanceMatrix[1].y, diameter, abs(viewMatrix[1].z));
      mvPosition.xy += position.xy * vec2(diameter, verticalSize);
      gl_Position = projectionMatrix * mvPosition;
    `);
}

function shadeCanopy(shader) {
  orientCanopy(shader);
  if(typeof cityRadiance!=='undefined')Object.assign(shader.uniforms,cityRadiance);
  shader.fragmentShader = 'uniform vec3 uSolarDir, uSkyTint; uniform float uLightDay;\n'+shader.fragmentShader.replace('#include <map_fragment>', `
    vec4 leaves = texture2D(map, vMapUv);
    vec2 n = leaves.rg * 2.0 - 1.0;
    vec3 leafNormal = vec3(n, sqrt(max(0.0, 1.0 - dot(n,n))));
    vec3 sun = mat3(viewMatrix) * uSolarDir;
    float incident = max(0.0, dot(leafNormal, sun));
    float rim=1.-leafNormal.z;
    float transmission=max(.0,-sun.z)*rim*rim;
    vec3 light = vec3(.172,.253,.36) + vec3(1.36,1.25,.90) * uSkyTint * incident;
    light+=vec3(.98,.92,.31)*transmission*leaves.b;
    light*=mix(vec3(.72,.81,.91),vec3(1.07,1.03,.93),leaves.b);
    light=mix(vec3(.019,.041,.079),light,uLightDay);
    // Diffuse skylight reaches the top of a crown more strongly than the understory.
    float slope = 1. - abs(viewMatrix[1].z);
    float bounce = mix(1., .47 + .73 * smoothstep(.08,.92,fract(vMapUv.y*2.)), slope);
    // Subsurface light filters through thin branch tips, giving warm
    // highlights above a cool, shaded understory at an oblique angle.
    float tip = smoothstep(.46,.97,leaves.b);
    light*=mix(vec3(.69,.79,.97),vec3(1.08,1.02,.94),tip);
    diffuseColor.rgb *= light * bounce * (0.20 + 1.22 * leaves.b);
    diffuseColor.a *= leaves.a;
  `);
}

function createTrees(scene, points, capacity = points.length) {
  if (!createTrees.atlas) createTrees.atlas = makeCanopyAtlas();
  // City-scale plantings span several islands. Keep all crowns, but cull
  // off-screen neighbourhoods and omit sub-pixel trunks on distant ones.
  // Normal park edits retain their single pre-allocated instance buffer.
  if (points.length < 16000) return treeBatch(scene, points, capacity, capacity >= 900);
  const group = new THREE.Group();
  group.name = 'Trees';
  const batches = [];
  let analyzing = false;
  function analysis(enabled) {
    analyzing = enabled;
    for (const batch of batches) batch.analysis(enabled);
  }
  function clear() {
    for (const batch of batches) batch.dispose();
    batches.length = 0;
  }
  function setPoints(next) {
    if (next.length > capacity) throw new RangeError('수목 배치 한도를 초과했습니다.');
    clear();
    const tiles = new Map();
    for (const p of next) {
      const id = Math.floor(p.x/1500) + ',' + Math.floor(p.y/1500);
      if (!tiles.has(id)) tiles.set(id, []);
      tiles.get(id).push(p);
    }
    for (const tile of tiles.values()) batches.push(treeBatch(group, tile, tile.length, true));
    group.visible = next.length > 0;
    analysis(analyzing);
  }
  function dispose() {
    clear();
    group.removeFromParent();
  }
  setPoints(points);
  scene.add(group);
  return {group, analysis, dispose, setPoints};
}

function treeBatch(scene, points, capacity, useLod = false) {
  const group = new THREE.Group();
  group.name = 'Trees';
  const material = new THREE.MeshBasicMaterial({
    map: createTrees.atlas, alphaTest: 0.39, shadowSide: THREE.DoubleSide
  });
  material.onBeforeCompile = shadeCanopy;
  const depthMaterial = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking, map: createTrees.atlas, alphaTest: 0.39
  });
  depthMaterial.onBeforeCompile = orientCanopy;

  const shape = new THREE.PlaneGeometry();
  const tiles = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
  shape.setAttribute('treeTile', tiles);
  const crowns = new THREE.InstancedMesh(shape, material, capacity);
  crowns.castShadow = true;
  crowns.customDepthMaterial = depthMaterial;

  const trunkShape = new THREE.CylinderGeometry(0.009, 0.022, 0.68, 4, 1, true);
  const bark = new THREE.MeshLambertMaterial({color:'#695445'});
  bark.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec2 vBark;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\nvBark=uv;');
    shader.fragmentShader='varying vec2 vBark;\n'+shader.fragmentShader.replace(
      '#include <color_fragment>',`
        #include <color_fragment>
        float furrow=sin(vBark.x*62.832+sin(vBark.y*7.));
        float detail=1.-smoothstep(.015,.12,fwidth(vBark.x));
        diffuseColor.rgb*=(.48+.52*smoothstep(.05,.53,vBark.y))*(1.+.22*detail*furrow);
      `);
  };
  const trunks = new THREE.InstancedMesh(trunkShape, bark, capacity);
  const colors = ['#354b42', '#47594e', '#485e45', '#566846',
                  '#495c43', '#64744e', '#3d594b', '#717d55'];
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  function writeTree(p, i) {
    // Stable across land-use switches, even if the point list changes order.
    let seed = Math.imul(Math.floor(p.x * 101), 73856093) ^
               Math.imul(Math.floor(p.y * 101), 19349663);
    seed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
    seed ^= seed >>> 16;
    const pine=p.species==='pine', bush=p.species==='shrub';
    const diameter=p.h*(pine?.40+((seed>>>3)&255)/1830:
      bush?1.14+((seed>>>3)&255)/570:.64+((seed>>>3)&255)/750);
    const height=p.h*(pine?.92:bush?.99:.71+((seed>>>11)&255)/1750);
    matrix.makeScale(diameter, height, diameter);
    matrix.setPosition(p.x, p.z + p.h - 0.46 * height, -p.y);
    crowns.setMatrixAt(i, matrix);
    const tile=pine?6+(seed&1):(seed>>>0)%6;
    tiles.setXY(i,tile&3,tile>>2);
    if(pine)color.set(seed&4?'#285944':'#304f3c');
    else if(bush)color.set(seed&4?'#6d863f':'#537c45');
    else {
      // Correlated stands break up the evenly speckled look at city scale.
      const stand = Math.sin(.027*p.x+.016*p.y) + Math.sin(.019*p.y-.006*p.x);
      const palette = stand>.55 ? 4 : stand<-.45 ? 0 : 2;
      color.set(colors[seed&24 ? palette+((seed>>>19)&3) : (seed>>>19)&7]);
    }
    crowns.setColorAt(i, color.multiplyScalar((.78+((seed>>>22)&255)/840)*(1-.33*THREE.MathUtils.smoothstep(p.z,27,76))));
    matrix.makeScale(p.h, p.h, p.h);
    matrix.setPosition(p.x, p.z + 0.24 * p.h, -p.y);
    trunks.setMatrixAt(i, matrix);
  }
  const lod = useLod ? new THREE.LOD() : null;
  if (lod) {
    lod.addLevel(trunks, 0);
    lod.addLevel(new THREE.Group(), 490, .08);
    group.add(lod);
  } else group.add(trunks);

  // Reuse one allocation for all park layouts, including an empty layout.
  // Three.js computes the bounds lazily, so clear them after moving trees.
  function setPoints(next) {
    if (next.length > capacity) throw new RangeError('수목 배치 한도를 초과했습니다.');
    group.visible = next.length > 0;
    crowns.count = trunks.count = next.length;
    next.forEach(writeTree);
    if (!next.length) return;
    tiles.needsUpdate = true;
    crowns.instanceColor.needsUpdate = true;
    for (const mesh of [crowns, trunks]) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.boundingSphere = mesh.boundingBox = null;
    }
    if (lod) {
      // Bounds follow edits, so the neighbourhood remains visible when the
      // user moves plantings. The opposite offset preserves world positions.
      trunks.computeBoundingSphere();
      lod.position.copy(trunks.boundingSphere.center);
      trunks.position.copy(lod.position).negate();
      lod.levels[1].distance = trunks.boundingSphere.radius + 490;
    }
  }
  setPoints(points);
  group.add(crowns);
  scene.add(group);
  function analysis(enabled) {
    if (enabled) material.color.setRGB(1.38, 1.75, 1.1);
    else material.color.setRGB(1, 1, 1);
  }
  function dispose() {
    group.removeFromParent();
    crowns.dispose();
    trunks.dispose();
    shape.dispose();
    trunkShape.dispose();
    material.dispose();
    depthMaterial.dispose();
    bark.dispose();
  }
  return {group, analysis, dispose, setPoints};
}
