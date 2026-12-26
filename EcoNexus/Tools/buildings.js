// ENU coordinates in metres. Building angles rotate east towards north.
function createArchitecture(scene, buildings) {
  const group = new THREE.Group();
  group.name = 'Coastal city';
  scene.add(group);
  const analysisMode = {value: 0};
  const concrete = ['#f6efe1', '#e1e2de', '#dfc5a6', '#cad0d9', '#f8faf3', '#dbccbc', '#eddbcb'];
  const office = ['#bdc9ce', '#f5f3ea', '#c4cdcf', '#fbf9f2', '#81929c', '#dfccad', '#b19484'];
  const glazing = ['#e9eff0', '#a8bfcd', '#afc4bf', '#cfd5d3', '#d7c9b1', '#a2afc0',
                   '#516f7c','#bda894','#9fbcbe','#627e91','#d9d8d0','#546873'];
  const brick = ['#cd8366','#a9654c','#bc9476','#c3ada1','#9c6559','#d1ad98'];
  const steel = ['#b6cbd0','#ebebdf','#8b9eae','#e1d3b7','#9bada7'];
  const metal = ['#305677','#6598af','#807b71','#d1d6d3','#9a4f3e','#366875'];
  const roofing = ['#63717c', '#808a91', '#b6aa95', '#79908f', '#a2aaa9', '#a09e99',
                   '#82817a', '#a89a86', '#798272', '#798894', '#726f6c', '#b7b8b4'];
  const tiles = ['#7f564a', '#b17b62', '#675346', '#7e4036', '#696967', '#405669', '#847667'];

  // Each address receives a stable stream, independent of draw or loading order.
  function sequence(seed) {
    let state = seed >>> 0;
    return () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  // A repeating sheet of 64 full storey bays. Baking details into the texture
  // gives mullions and balustrades filtered mip levels at aerial distances.
  function facadeSheet(style) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 512;
    const ctx = canvas.getContext('2d');
    const random = sequence(8801);
    function rect(x,y,w,h,color) {
      ctx.fillStyle = color;
      ctx.fillRect(x,y,w,h);
    }
    const curtain = style === 'tower';
    const commercial = style === 'commercial';
    const apartment = style === 'residential';
    for (let i=0; i<8; i++) {
      for (let j=0; j<8; j++) {
        ctx.setTransform(1,0,0,1,i*64,j*64);
        if(style==='warehouse') {
          rect(0,0,64,64,'#d5d9db');
          for(let k=0;k<64;k+=4)rect(k,0,1,64,'#b5bbbe');
          rect(0,0,64,5,'#65737c');
          rect(2,8,60,8,'#263746');
          for(let k=3;k<63;k+=10)rect(k,8,1,8,'#96b0be');
          if((i+j)%3!==1) {
            rect(6,24,52,40,'#4b5158');
            rect(8,26,48,38,'#929ca4');
            for(let k=28;k<64;k+=4)rect(8,k,48,1,'#76838c');
            rect(5,22,54,3,'#db9534');
            rect(14,35,35,6,'#2e4655');
          }
          continue;
        }
        const balcony = apartment && (i%4===0 || i%4===1);
        const x = curtain ? 1 : commercial ? 2 : balcony ? 3 : 10;
        const y = curtain ? 2 : commercial ? 9 : 11;
        const w = 64-2*x;
        const h = curtain ? 58 : balcony ? 48 : commercial ? 39 : 33;
        rect(0,0,64,64,'#ededeb');
        rect(0,0,64,2,'#d6d4ce');
        rect(0,60,64,4,'#fffefa');
        if (apartment || style === 'low') {
          rect(0,2,64,4,'#d7d7d5');
          rect(1,3,1,57,'#dcdcd9');
        }
        rect(x-1,y-1,w+2,h+2,'#c9ced0');
        rect(x,y,w,h,'#233340');
        const bright = 0.65 + .45*random() + .13*Math.sin(i*1.5);
        const glass = ctx.createLinearGradient(0,y,0,y+h);
        const grey = Math.floor((curtain ? 115 : 91)*bright);
        glass.addColorStop(0,'#1d2b38');
        glass.addColorStop(.2,'rgb('+(grey-19)+','+(grey+4)+','+(grey+20)+')');
        glass.addColorStop(.72,'rgb('+(grey-10)+','+(grey+10)+','+(grey+22)+')');
        glass.addColorStop(1,'#354452');
        rect(x+2,y+2,w-4,h-4,glass);
        const blind = random();
        if (blind<.37) {
          const opaque = style==='low' ? .54 : .28;
          rect(x+2,y+3,w/2-2,Math.round((h-7)*(.25+random()*.74)),
            'rgba(210,217,214,'+opaque+')');
        }
        rect(x+2,y+2,w-4,curtain ? 3 : 5,'#22374880');
        rect(31,y+1,2,h-2,curtain ? '#9cacb5' : '#c0c8c8');
        if (curtain || commercial) {
          rect(x+1,y+1,1,h-2,'#bfcdd3');
          rect(x+1,y+h-10,w-2,8,'#24343e74');
          rect(x+1,y+h-11,w-2,1,'#1b2d3a');
          rect(x+1,y+h-12,w-2,1,'#a1b1b8');
          if (i%4===0) rect(0,0,4,64,'#d8dcda');
        } else if (balcony) {
          rect(0,37,64,21,'#c8dadd66');
          rect(0,36,64,2,'#f3f5ef');
          for(let bar=0;bar<64;bar+=12) rect(bar,38,1,21,'#b4c2c5');
          rect(0,56,64,6,'#faf7f1');
          rect(0,62,64,2,'#939897');
        } else {
          rect(x-2,y+h+1,w+4,2,'#fffdfa');
          rect(x,y+h+3,w+4,2,'#83808066');
          if(random()<.21) {
            rect(x+w-13,y+h+4,13,9,'#9a9b99');
            rect(x+w-15,y+h+3,13,8,'#dbdfdb');
            rect(x+w-13,y+h+4,6,6,'#798388');
          }
        }
      }
    }
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 4;
    return map;
  }

  // The first sixteen 256x128 tiles contain street-level glazing, entrances
  // and signs, the next sixteen rooftop plant, skylights and panel arrays.
  // Mipmaps replace thousands of small boxes in the satellite districts.
  function detailSheet() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1024;
    const ctx = canvas.getContext('2d');
    const random = sequence(4091), wear=sequence(2489);
    const signs = ['약국','커피','서점','식당','마켓','꽃집','안경','세탁소',
      '101','102','103','104','CENTRAL','NORTH','PLAZA','SQUARE'];
    const awnings = ['#257764','#805240','#344f71','#a9523d','#397888','#bd8367','#36526a','#35656d'];
    function box(x,y,w,h,col) { ctx.fillStyle=col;ctx.fillRect(x,y,w,h); }
    for(let i=0;i<16;i++) {
      const x=(i%4)*256, y=Math.floor(i/4)*128;
      ctx.setTransform(1,0,0,1,x,y);
      const trim = i<8 ? awnings[i] : i<12 ? '#8e7660' : '#405466';
      box(0,0,256,128,'#c0bcb4');
      box(5,4,246,120,'#36404c');
      const glass=ctx.createLinearGradient(0,32,0,128);
      glass.addColorStop(0,'#1b2d36'); glass.addColorStop(.43,'#537286');
      glass.addColorStop(.59,'#344250'); glass.addColorStop(1,'#29343b');
      box(10,31,236,89,glass);
      for(const xx of [47,86,127,169,207])box(xx,31,3,89,'#abb0a9');
      for(const xx of [88,165])box(xx,35,4,85,'#ddddcd');
      box(89,48,77,3,'#d9dad1');
      for(const xx of [122,133])box(xx,74,2,18,'#fff3d4');
      box(10,39,236,7,'#0b18255c');
      box(4,5,248,34,trim);
      box(3,34,250,4,'#d6d1bf');
      ctx.fillStyle='#fff8de';
      ctx.textAlign='center';
      ctx.font=i<8?'bold 22px "Malgun Gothic",sans-serif':'bold 18px "Segoe UI",sans-serif';
      ctx.fillText(signs[i],128,27);
      ctx.setTransform(1,0,0,1,x,y+512);
      const roof=roofing[Math.floor(random()*roofing.length)];
      box(0,0,256,128,i%3===0?'#aeb4b3':'#bab9b1');
      box(6,5,244,118,roof);
      // Runoff collects along the parapet, particularly around downpipes.
      for (let v=0;v<14;v++){
        box(6+v,5+v,1,118-2*v,'#222f40'+(29-v*2).toString(16).padStart(2,'0'));
        box(6+v,123-v,244-2*v,1,'#222f40'+(42-v*3).toString(16).padStart(2,'0'));
      }
      box(6,5,244,6,'#17212e4a');
      box(6,11,7,112,'#17212e38');
      for(let col=1;col<6;col++)box(43*col,11,1,111,'#171f2b33');
      for(let row=1;row<3;row++)box(12,41*row,238,1,'#171f2b33');
      // Membrane seams, worn patches and roof outlets. Bake these details
      // once. No extra geometry for every rooftop in the wider city.
      for(let k=0;k<240;k++){
        box(8+wear()*224,10+wear()*102,1+wear()*11,1+wear()*3,
          k%2?'#392d210d':'#ffffff10');
      }
      for(const xx of [15,236]){
        box(xx-2,110,10,7,'#43505166');
        box(xx,112,6,3,'#212f37');
      }
      const count=1+Math.floor(random()*3);
      for(let j=0;j<count;j++){
        const ax=30+j*42,ay=25+Math.floor(random()*11);
        box(ax+4,ay+4,30,21,'#26314183');
        box(ax,ay,30,21,'#c8ced0');
        box(ax+4,ay+3,22,14,'#586269');
        if((i+j)%2===0){
          for(let line=0;line<5;line++)box(ax+5,ay+4+line*3,20,1,'#95a2a6');
        }else{
          for(const offset of [9,21]){
            ctx.fillStyle='#263740';
            ctx.beginPath();ctx.ellipse(ax+offset,ay+10,5,6,0,0,2*Math.PI);ctx.fill();
            box(ax+offset-1,ay+9,2,2,'#b6b9b8');
          }
        }
        box(ax+12,ay+21,4,55-ay,'#14263766');
        box(ax+11,ay+21,3,54-ay,'#b6bbb8');
      }
      box(41,74,count*42+14,3,'#3042557a');
      box(41,73,count*42+14,2,'#c7cbca');
      if(i%3!==0){
        const ax=162+Math.round(wear()*29),ay=21+Math.round(wear()*15);
        box(ax+6,ay+7,41,25,'#20304172');
        box(ax,ay,41,25,'#dedfdd');
        box(ax+2,ay+2,37,21,'#7d8887');
        box(ax+3,ay+3,35,19,'#afb8b5');
        if(i%2===0){
          // A narrow skylight at the rear service core.
          box(65,90,124,17,'#4b545b');
          for(let k=0;k<8;k++){
            box(66+15*k,91,14,14,'#637e90');
            box(66+15*k,91,14,3,'#97abb7');
          }
        }
      }
      if(i%3===0)for(let r=0;r<2;r++)for(let k=0;k<6;k++){
        box(65+k*29,64+r*22,28,20,'#d4dadb');
        box(66+k*29,65+r*22,26,18,'#354f69');
        box(79+k*29,65+r*22,1,18,'#7890a1');
      }
    }
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace=THREE.SRGBColorSpace;
    map.anisotropy=4;
    return map;
  }
  const details=detailSheet();

  // A metre-scaled skyline shared by every glazed surface. Each sample is
  // the highest occupied roof at a 10 m texel centre. Rebuild on lot edits
  // so demolished buildings also disappear from neighbouring reflections.
  const skylineSize = 1024;
  const roofField = new Uint8Array(skylineSize * skylineSize);
  const skylineMap = new THREE.DataTexture(roofField, skylineSize, skylineSize, THREE.RedFormat);
  skylineMap.magFilter = skylineMap.minFilter = THREE.LinearFilter;
  function refreshSkyline(removed) {
    roofField.fill(0);
    for (const b of buildings) {
      const id = b.cell >= 0 ? b.cell : b.plotId;
      if (id >= 0 && removed.has(id)) continue;
      const cx = (b.x - 320) / 10 + skylineSize / 2 - .5;
      const cy = (320 - b.y) / 10 + skylineSize / 2 - .5;
      const c = Math.cos(b.angle || 0), s = Math.sin(b.angle || 0);
      const radius = Math.hypot(b.w, b.d) / 20;
      const top = Math.min(255, Math.round((b.base + b.h) * .8));
      const x1 = Math.min(skylineSize-1, Math.floor(cx+radius));
      const y1 = Math.min(skylineSize-1, Math.floor(cy+radius));
      for (let y = Math.max(0, Math.ceil(cy-radius)); y <= y1; y++) {
        for (let x = Math.max(0, Math.ceil(cx-radius)); x <= x1; x++) {
          const dx = x-cx, dy = y-cy;
          if (Math.abs(c*dx-s*dy)>b.w/20 || Math.abs(s*dx+c*dy)>b.d/20) continue;
          const pixel = x + y*skylineSize;
          roofField[pixel] = Math.max(roofField[pixel],top);
        }
      }
    }
    skylineMap.needsUpdate = true;
  }
  refreshSkyline(new Set());
  function shellMaterial(style) {
    const material = new THREE.MeshStandardMaterial({
      map: facadeSheet(style), roughness:.74
    });
    material.onBeforeCompile = shader => {
      if(typeof cityRadiance!=='undefined')Object.assign(shader.uniforms,cityRadiance);
      shader.uniforms.uAnalysis = analysisMode;
      shader.uniforms.uBuildingDetails = {value:details};
      shader.uniforms.uRoofField = {value:skylineMap};
      shader.uniforms.uUse = {value:{tower:1,residential:2,commercial:3,low:4,warehouse:5}[style]||0};
      shader.vertexShader = `
        attribute vec4 moduleSize;
        varying vec3 vCityPoint;
        varying vec4 vEnvelope;
        varying vec3 vFrontage;
        varying vec2 vLocalUV, vAddress;
      ` + shader.vertexShader.replace('#include <uv_vertex>', `
        #include <uv_vertex>
        float variant = floor(moduleSize.w);
        vCityPoint = (instanceMatrix * vec4(position,1.)).xyz;
        float foundation = 2.*fract(moduleSize.w);
        float bays = mix(moduleSize.x, moduleSize.y, abs(normal.x));
        float level = position.y+.5;
        vMapUv = (vec2(uv.x*bays,level*moduleSize.z) + vec2(variant, floor(variant*.6))) / 8.;
        float wallHeight = length(instanceMatrix[1].xyz);
        vEnvelope = vec4(level*wallHeight-foundation,wallHeight-foundation,normal.y,foundation);
        vFrontage = vec3(length(instanceMatrix[0].xyz),normal.z,variant);
        vLocalUV = uv;
        vAddress = floor(instanceMatrix[3].xz+.5);
      `);
      shader.fragmentShader = `
        uniform float uAnalysis,uUse,uLights,uLightDay,uWallFraction,uRoofFraction,uWet;
        uniform vec3 uSolarDir,uSkyTint;
        float roomSeed(vec2 p) {
          vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
          q+=dot(q,q.yzx+33.33);
          return fract((q.x+q.y)*q.z);
        }
        uniform sampler2D uBuildingDetails;
        uniform sampler2D uRoofField;
        varying vec3 vCityPoint;
        float cityObstruction(vec3 ray,float distanceM) {
          vec3 point = vCityPoint+ray*distanceM;
          vec2 at = (point.xz-vec2(320.,-320.))/10240.+.5;
          float height = texture2D(uRoofField,at).r*318.75;
          float spread = 2.+.047*distanceM;
          return smoothstep(-spread,spread,height-point.y)*smoothstep(0.,6.,height);
        }
        varying vec4 vEnvelope;
        varying vec3 vFrontage;
        varying vec2 vLocalUV, vAddress;
        vec3 detailTile(float tile,vec2 coord) {
          vec2 cell = vec2(mod(tile,4.),7.-floor(tile*.25));
          vec2 pad = vec2(.011,.021);
          return texture2D(uBuildingDetails,(cell+mix(pad,1.-pad,coord))/vec2(4.,8.)).rgb;
        }
      ` + shader.fragmentShader
        .replace('#include <map_fragment>', `
          vec3 face = texture2D(map, vMapUv).rgb;
          float isWall = 1. - step(.5,abs(vEnvelope.z));
          float clearance = vEnvelope.x;
          float buildingVariant = floor(vFrontage.z+.5);
          float tile = mod(buildingVariant,16.);
          if(isWall<.5) {
            // Independent tile choice and orientation avoid repeating the
            // same rooftop plant on every property along a street.
            float roofKey=floor(roomSeed(floor(vAddress+.5)+vec2(3.72,-.83))*64.);
            vec2 slab=mod(roofKey,4.)<2. ? vLocalUV : vLocalUV.yx;
            if(mod(roofKey,2.)<1.) slab=1.-slab;
            face = detailTile(16.+floor(roofKey*.25),slab);
          } else if(vFrontage.y>.5 && vEnvelope.w>.0 && clearance<4. && uUse<4.5 && (uUse<3.5 || tile<3.)) {
            float doorWidth = min(7.3,vFrontage.x*.78);
            vec2 entrance = vec2(.5+(vLocalUV.x-.5)*vFrontage.x/doorWidth,
              clearance/min(3.8,vEnvelope.y*.91));
            if(entrance.x>.0 && entrance.x<1. && entrance.y<1.)
              face = detailTile(tile,vec2(entrance.x,max(0.,entrance.y)));
          }
          float windowMask = (1. - smoothstep(.13,.54,face.r)) * isWall;
          // Darken at pavement level. Only a narrow strip of an upper
          // setback has a terrace immediately below it.
          float ao=1.;
          if(isWall>.5){
            float podium=vEnvelope.w>.001?1.:0.;
            // Apply the contact gradient to each facade, including its
            // reflected light. It disappears with that building's instances.
            float falloff=mix(1.24,clamp(vEnvelope.y*.73,2.2,13.),podium);
            float recess=1.-smoothstep(.0,falloff,clearance);
            float foot=1.-smoothstep(.0,1.34,clearance);
            float corner=smoothstep(.0,.11,min(vLocalUV.x,1.-vLocalUV.x));
            ao=1.-(.22+.36*podium)*recess;
            ao*=1.-podium*(.25+.18*corner)*foot;
            // Open corners receive more skylight than recessed shopfronts.
            ao*=1.-.14*podium*corner*recess;
          }
          float topShade = smoothstep(.0, .42, vEnvelope.y-clearance);
          diffuseColor.rgb = face * mix(1.,.74+.26*topShade,isWall);
        `)
        .replace('#include <color_fragment>', `
          #include <color_fragment>
          // Filter the secondary skin before its bays become subpixel.
          vec2 panel = vMapUv*8.;
          vec2 footprint = fwidth(panel);
          float wallPixel=fwidth(vLocalUV.x);
          float trimVisibility = 1.-smoothstep(.15,.68,max(footprint.x,footprint.y));
          vec2 address=floor(vAddress+.5);
          float family = floor(buildingVariant/16.);
          float tenant=roomSeed(address);
          float facadeBand=roomSeed(address+vec2(5.83,-9.92));
          if(isWall<.5){
            // A roof membrane is independent of the tint of the curtain wall.
            diffuseColor.rgb=mix(face*(.75+.19*tenant),diffuseColor.rgb,.16);
            vec2 edgeRoof=min(vLocalUV,1.-vLocalUV);
            vec2 edgeGrad=fwidth(vLocalUV);
            float shading=(1.-smoothstep(.017,.086,min(edgeRoof.x,edgeRoof.y)))*
              (1.-smoothstep(.05,.24,max(edgeGrad.x,edgeGrad.y)));
            diffuseColor.rgb*=1.-.21*shading;
          }else if(uUse<4.5){
            // Recessed plinth with a narrow fascia above the storefront.
            if(vEnvelope.w>.01 && clearance<4.21 && trimVisibility>.01){
              float plinth=1.-smoothstep(.16,.48,clearance);
              float awning=1.-smoothstep(.04,.19,abs(clearance-min(3.82,vEnvelope.y*.92)));
              float reveal=1.-smoothstep(.05,.47,abs(clearance-3.52));
              diffuseColor.rgb*=1.-trimVisibility*(.35*reveal+.48*plinth);
              diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.155,.174,.179),awning*trimVisibility);
              windowMask*=1.-max(plinth,awning)*trimVisibility;
            }
            float canopyShade=1.-smoothstep(.5,8.,clearance);
            float recess=1.-smoothstep(.0,1.,vLocalUV.y);
            float wallGradient=mix(1.-.085*recess,1.-.16*canopyShade,step(.001,vEnvelope.w));
            diffuseColor.rgb*=wallGradient*(.94+.12*facadeBand);
          }
          // Large-scale features survive after the fine frame lines fade.
          // Vary the exposed cores on office and residential blocks to avoid
          // a continuous stack of identical horizontal bands on every street.
          if(isWall>.5 && clearance>3.85 && wallPixel<.32 && uUse<=3.){
            float widthFade=(1.-smoothstep(.065,.32,wallPixel))*smoothstep(7.,18.,vEnvelope.y);
            float edgeDist=min(vLocalUV.x,1.-vLocalUV.x);
            float axis=mix(vLocalUV.x,1.-vLocalUV.x,step(.5,tenant));
            float strip=family==0.?abs(axis-.18):family==1.?edgeDist:abs(axis-.67);
            float rib=1.-smoothstep(.044,.063+wallPixel*.62,strip);
            float inset=1.-smoothstep(.071,.123+wallPixel*.55,strip);
            if(uUse==1.){
              // Recessed dark channels and a glazed return at the corner.
              float jamb=1.-smoothstep(.009,.027+wallPixel*.45,abs(strip-.064));
              float weight=widthFade*step(.56,facadeBand);
              diffuseColor.rgb*=1.-.35*weight*inset;
              diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.38,.42,.42),weight*jamb*.66);
              windowMask*=1.-weight*jamb*.76;
            }else if(family<3.){
              vec3 stone=mix(vec3(.128,.150,.152),vec3(.421,.390,.337),facadeBand);
              vec3 metal=mix(vec3(.049,.078,.102),vec3(.280,.342,.365),tenant);
              float solidBay=rib*widthFade;
              diffuseColor.rgb*=1.-.34*widthFade*inset;
              diffuseColor.rgb=mix(diffuseColor.rgb,uUse==2.?stone:metal,solidBay*.9);
              windowMask*=1.-solidBay;
            }
          }
          if(isWall>.5 && clearance>3.7 && trimVisibility>.01){
            float pilaster = 1.-smoothstep(.033,.087+footprint.x*.38,abs(fract(panel.x+.5)-.5));
            float ribbon = 1.-smoothstep(.06,.12+footprint.y*.38,abs(fract(panel.y+.5)-.5));
            if(uUse==1.){
              float frame=0.;
              vec3 trim=mix(vec3(.145,.184,.211),vec3(.692,.718,.705),tenant);
              if(family==0.){
                frame=pilaster*(.43+.35*facadeBand);
              }else if(family==1.){
                frame=ribbon*(.36+.38*facadeBand);
              }else if(family==2.&&facadeBand>.76){
                vec2 brace=abs(fract(vec2(panel.x*.21+panel.y*.17,panel.x*.21-panel.y*.17)+.5)-.5);
                frame=1.-smoothstep(.009,.024+.064*footprint.x,min(brace.x,brace.y));
              }else{
                float flutes=abs(fract(panel.x*.33+.5)-.5);
                frame=(1.-smoothstep(.027,.045+.11*footprint.x,flutes))*.49;
              }
              float structure=frame*trimVisibility;
              diffuseColor.rgb=mix(diffuseColor.rgb,trim,structure*.78);
              windowMask*=1.-structure;
              // Louvred service floors and spandrel shadow, spaced per tower.
              float spacing=floor(10.+tenant*6.);
              float belt=abs(mod(panel.y+floor(facadeBand*6.),spacing)-spacing*.5);
              float mechanical=(1.-smoothstep(.36,.57,belt))*step(47.,vEnvelope.y)*trimVisibility;
              diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.057,.076,.089),mechanical*.69);
              windowMask*=1.-mechanical;
              diffuseColor.rgb*=1.-.26*trimVisibility*(1.-smoothstep(.1,.19,fract(panel.y)));
            } else if(uUse==2.){
              // Stairwells, bay setbacks and balcony fascias vary by address.
              float span=abs(vLocalUV.x-.5);
              float channel=family==0. ? abs(span-.34) :
                family==1. ? span : abs(vLocalUV.x-(family==2.?.26:.73));
              float core=1.-smoothstep(.045,.065+footprint.x*.11,channel);
              float reveal=1.-smoothstep(.053,.114+footprint.x*.12,channel);
              vec3 trim=mix(vec3(.097,.129,.151),vec3(.46,.398,.318),tenant);
              diffuseColor.rgb*=1.-.35*trimVisibility*reveal;
              diffuseColor.rgb=mix(diffuseColor.rgb,trim,.76*trimVisibility*core);
              windowMask*=1.-core*trimVisibility;
              if(family>1.){
                float balcony=1.-smoothstep(.22,.26,abs(vLocalUV.x-(family==2.?.64:.36)));
                float soffit=1.-smoothstep(.0,.29,fract(panel.y));
                diffuseColor.rgb*=1.-.46*balcony*soffit*trimVisibility;
                diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.52,.53,.499),balcony*ribbon*trimVisibility*.57);
              }
            } else if(uUse==3.){
              float frame=family<2. ? pilaster : ribbon;
              diffuseColor.rgb*=1.-.38*frame*trimVisibility;
            }
          }
          // Structural bays remain visible beyond the distance at which a
          // single pane disappears. Use full-height piers on some towers,
          // limestone reveals on others, with softer edges at a distance.
          if(isWall>.5 && uUse<3.5 && clearance>3.8 && wallPixel<.27){
            float relief=(1.-smoothstep(.075,.27,wallPixel))*smoothstep(6.,17.,vEnvelope.y);
            float cadence=family==0.?4.:family==1.?2.:family==2.?5.:3.;
            float bayPhase=fract(panel.x/cadence);
            float widthBay=footprint.x/cadence;
            float baySide=min(bayPhase,1.-bayPhase);
            float widthPier=(uUse==1.?.018:.045)+.045*tenant;
            float fin=1.-smoothstep(widthPier*.49,widthPier+widthBay*.53,baySide);
            float returnShade=1.-smoothstep(widthPier,widthPier+.075+widthBay*.4,baySide);
            float amount=relief*(uUse==1.?step(.35,tenant):.82);
            vec3 stonePier=mix(vec3(.32,.36,.37),vec3(.83,.78,.67),facadeBand);
            if(uUse==1.&&family==1.)stonePier=vec3(.042,.063,.074);
            diffuseColor.rgb*=1.-amount*.41*returnShade;
            diffuseColor.rgb=mix(diffuseColor.rgb,stonePier,fin*amount*.86);
            windowMask*=1.-fin*amount;
          }
          // Soft rain tracks on sills, local variations in glazing and stone.
          if(isWall>.5 && trimVisibility>.03){
            float streak=roomSeed(vec2(floor(panel.x*12.),address.x));
            float stain=(1.-smoothstep(.0,.28,fract(panel.y)))*streak;
            float bay=roomSeed(address+floor(panel));
            diffuseColor.rgb*=1.+trimVisibility*((bay-.5)*.21-stain*.19);
            if(uUse==2.||uUse==3.){
              // Composite cladding panels are fastened to the opaque
              // spandrels. Openings and the glass keep their original UV.
              vec2 jointUV=fract(panel*vec2(2.,3.)+vec2(.0,.18));
              vec2 seamDistance=min(jointUV,1.-jointUV);
              vec2 seamSpan=footprint*vec2(2.,3.);
              vec2 seam=(1.-smoothstep(vec2(.004),vec2(.016)+seamSpan*.56,seamDistance))*
                (1.-smoothstep(vec2(.045),vec2(.22),seamSpan));
              float sill=1.-smoothstep(.07,.30,fract(panel.y));
              float sheltered=1.-.15*sill;
              float weathering=roomSeed(floor(panel*vec2(2.,3.)+vec2(.0,.18))+address);
              float cladding=sheltered*(.925+.15*weathering)*(1.-.35*max(seam.x,seam.y));
              diffuseColor.rgb*=mix(1.,cladding,trimVisibility*(1.-windowMask));
            }
            if(windowMask>.55 && uUse<4.5){
              vec3 glass=mix(vec3(.84,.91,1.),vec3(1.,.94,.81),roomSeed(address));
              diffuseColor.rgb*=mix(vec3(1.),glass,trimVisibility);
            }
          }
          diffuseColor.rgb*=1.-uWet*mix(.24,.065,windowMask);
          float cover=mix(uRoofFraction,uWallFraction,isWall);
          if(cover>0.){
            float blade=roomSeed(floor(panel*vec2(7.,9.))+address);
            float gap=(blade-.5)*.043*trimVisibility;
            float aa=max(.003,fwidth(vLocalUV.x)*.5);
            float bed=1.-smoothstep(cover-aa+gap,cover+aa+gap,vLocalUV.x);
            if(isWall>.5 && vEnvelope.w>0.)bed*=smoothstep(.48,2.9,clearance);
            float species=roomSeed(floor(panel*vec2(2.,1.))+address);
            vec3 leaves=mix(vec3(.022,.085,.031),vec3(.214,.381,.058),species);
            leaves=mix(vec3(.078,.231,.042),leaves*(.58+blade*.81),trimVisibility);
            diffuseColor.rgb=mix(diffuseColor.rgb,leaves,bed);
            windowMask*=1.-bed;
          }
          diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.83,.87,.91),uAnalysis) * ao;
        `)
        .replace('#include <emissivemap_fragment>', `
          #include <emissivemap_fragment>
          // Analytic sky and ground reflection, in world coordinates.
          vec3 toViewer = normalize(vViewPosition);
          vec3 mirrorRay = inverseTransformDirection(reflect(-toViewer,normal),viewMatrix);
          float grazing = 1.-clamp(dot(toViewer,normal),0.,1.);
          float paneVariation=(roomSeed(floor(panel)+address)-.5)*trimVisibility;
          vec3 look=mirrorRay+vec3(paneVariation*.018,.007*sin(panel.x*3.)*trimVisibility,.0);
          float horizon=smoothstep(-.62,.16,look.y+.36*vLocalUV.y);
          float skyExposure=smoothstep(8.,118.,vCityPoint.y);
          float obscured=0.;
          if(windowMask>.03 && uAnalysis<.5 && uUse<4.5) {
            // Trace a low-frequency silhouette instead of re-rendering a
            // reflection camera for each building. Trace only outward rays.
            vec3 ray=look/max(.32,length(look.xz));
            obscured=max(cityObstruction(ray,23.),cityObstruction(ray,49.));
            obscured=max(obscured,.88*cityObstruction(ray,86.));
            obscured=max(obscured,.66*cityObstruction(ray,156.));
            obscured*=smoothstep(.05,.42,1.-grazing);
          }
          vec3 highSky=mix(vec3(.19,.35,.51),vec3(.39,.57,.69),skyExposure);
          vec3 reflected=mix(vec3(.042,.052,.063),highSky,horizon);
          vec3 opposite=mix(vec3(.021,.034,.055),vec3(.11,.13,.14),skyExposure);
          reflected=mix(reflected,opposite,obscured*.86);
          float lit=max(0.,dot(look,uSolarDir));
          // Thin cloud veils brighten upward reflections, while a small
          // fraction of inclined panes catch a more intense solar glint.
          reflected+=vec3(1.,.89,.68)*(.26*pow(lit,7.)+1.9*pow(lit,74.))*(1.-obscured);
          reflected*=mix(vec3(.80,.94,1.035),vec3(1.,.948,.822),tenant);
          // Some office towers have cobalt low-e coatings, others have
          // insulated champagne-bronze glazing. A whole address shares
          // its coating so a change of tenant never changes the material.
          if(uUse==1.){
            vec3 lowE=tenant<.28?vec3(.64,.84,1.13):
              tenant>.81?vec3(1.06,.89,.69):vec3(.965,1.,1.035);
            reflected*=lowE;
          }
          #ifdef USE_COLOR
            reflected *= mix(vec3(1.),vColor.rgb,.66);
          #endif
          float spec=(uUse==1.?.47+.29*facadeBand:.238)+.45*grazing*grazing*grazing;
          spec*=1.+paneVariation*.33;
          reflected*=mix(vec3(.034,.066,.135),uSkyTint,uLightDay);
          totalEmissiveRadiance += reflected * spec * windowMask * (1.-uAnalysis) * ao;
          // Once a pixel spans several storeys, a single window sample
          // aliases. Preserve the illuminated floor area and tenant colour
          // as a soft band, then converge to the average for the whole bay.
          float aerialGlass=smoothstep(.20,.93,max(footprint.x,footprint.y));
          float occupancyMask=mix(windowMask,max(windowMask,uUse==1.?.82:uUse==5.?.12:.47),aerialGlass);
          if((uLights>.001||trimVisibility>.02) && isWall>.5 && occupancyMask>.01 && clearance>.4){
            // An office tends to light a whole floor. Apartments vary by bay.
            float floorLamp=roomSeed(address+floor(panel.y)*vec2(7.11,13.71));
            float room=roomSeed(floor(panel)+address);
            float litFraction=uUse==1.?.29:uUse==5.?.10:.41;
            float occupancy=step(1.-litFraction,.72*room+.28*floorLamp);
            if(clearance<3.95 && uUse<3.5)occupancy=max(occupancy,.66);
            vec2 inside=abs(fract(panel)-vec2(.5,uUse>4.5?.81:.54));
            vec2 edge=uUse==1.?vec2(.42,.38):uUse>4.5?vec2(.44,.061):vec2(.32,.25);
            vec2 panes=1.-smoothstep(edge-.037,edge+.02,inside);
            float aperture=panes.x*panes.y;
            float blinds=.61+.39*smoothstep(.13,.57,fract(panel.y));
            // The viewing ray intersects a shallow room behind the pane.
            // A visible return wall, soffit and blinds respond to parallax.
            float interior=1.;
            if(trimVisibility>.02&&aperture>.01&&uUse<4.5){
              vec3 incoming=inverseTransformDirection(-toViewer,viewMatrix);
              vec3 wallN=inverseTransformDirection(normal,viewMatrix);
              vec3 across=normalize(cross(vec3(0.,1.,0.),wallN));
              vec2 offset=vec2(dot(incoming,across),incoming.y)/max(.15,abs(dot(incoming,wallN)));
              vec2 roomUV=fract(panel)-.5;
              vec2 reach=(vec2(.49)-roomUV*sign(offset))/(abs(offset)+.0001);
              float back=smoothstep(.56,.60,min(reach.x,reach.y));
              interior=mix(reach.x<reach.y?.56:offset.y>.0?.98:.32,.79,back);
              float blindHeight=step(.54,room)*(.19+.57*fract(room*18.13));
              float slat=.78+.17*sin(104.*roomUV.y)*(1.-smoothstep(.018,.08,footprint.y));
              float shade=smoothstep(.455-blindHeight,.47-blindHeight,roomUV.y);
              interior=mix(interior,slat*.68,shade);
              vec3 lining=mix(vec3(.081,.079,.064),vec3(.21,.229,.244),tenant);
              float gain=mix(.068*interior,.53*slat,shade);
              totalEmissiveRadiance+=lining*gain*uLightDay*windowMask*trimVisibility*aperture*(1.-uAnalysis);
            }
            float litBelt=roomSeed(address+vec2(19.,4.)*floor(panel.y/3.));
            float beltVisibility=1.-smoothstep(.52,3.1,footprint.y);
            float officeRow=mix(.45,litBelt,beltVisibility);
            float ribbonLight=1.+beltVisibility*.41*cos(2.0944*(panel.y+tenant));
            float meanRadiance=litFraction*(.235+.466*tenant)*(.29+1.27*officeRow)*ribbonLight;
            float radiant=mix(meanRadiance,aperture*occupancy*blinds*interior,trimVisibility);
            float white=step(uUse==1.?.36:.76,tenant*.52+room*.48);
            vec3 lamp=mix(vec3(1.,.556,.202),vec3(.663,.804,1.),white);
            vec3 districtLamp=mix(vec3(1.,.52,.18),vec3(.57,.77,1.),smoothstep(.25,.81,tenant));
            lamp=mix(lamp,districtLamp,aerialGlass);
            totalEmissiveRadiance+=lamp*radiant*(.72+tenant*.71)*occupancyMask*uLights*(1.-uAnalysis);
          }
        `)
        .replace('#include <roughnessmap_fragment>', `
          float roughnessFactor = roughness-(.44+.114*tenant)*windowMask*(1.-uAnalysis);
          roughnessFactor=max(.16,roughnessFactor-uWet*.09);
        `);
    };
    return material;
  }

  // Hip roof with its ridge on the local X axis.
  function hipGeometry() {
    const a=[-.5,0,.5], b=[.5,0,.5], c=[.5,0,-.5], d=[-.5,0,-.5];
    const l=[-.24,1,0], r=[.24,1,0];
    const geometry = new THREE.BufferGeometry();
    const corners = [a,b,r,a,r,l,b,c,r,c,d,l,c,l,r,d,a,l];
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(corners.flat(),3));
    geometry.computeVertexNormals();
    return geometry;
  }

  // Unit solids are instanced at their final scales so the same silhouettes
  // take part in the main pass, the shadow pass and ray picking.
  function cutBox(taper,cut) {
    const g = new THREE.BoxGeometry();
    const p = g.getAttribute('position');
    for(let i=0;i<p.count;i++)if(p.getY(i)>0) {
      const x=p.getX(i);
      p.setXYZ(i,x*taper,.5-cut*(.5-x),p.getZ(i)*taper);
    }
    g.computeVertexNormals();
    return g;
  }
  // Extrude a closed pitched or north-light roof profile along the ridge.
  function ridges(count) {
    const xyz=[];
    for(let i=0;i<count;i++){
      const v=i/count-.5, u=(i+1)/count-.5;
      const ridge=v+(u-v)*(count===1?.5:.82);
      const a=[-.5,0,u],b=[.5,0,u],c=[.5,0,v],d=[-.5,0,v];
      const e=[-.5,1,ridge], f=[.5,1,ridge];
      xyz.push(...[a,b,f,a,f,e,e,f,c,e,c,d,b,c,f,a,e,d].flat());
    }
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
    g.computeVertexNormals();
    return g;
  }
  const forms={
    box:()=>new THREE.BoxGeometry(),
    oval:()=>new THREE.CylinderGeometry(.5,.5,1,16),
    octagon:()=>new THREE.CylinderGeometry(.53,.53,1,8,1,false,Math.PI/8),
    batter:()=>cutBox(.68,0),
    blade:()=>cutBox(1,.34),
    shaft:()=>new THREE.CylinderGeometry(.295,.5,1,12),
    flare:()=>new THREE.CylinderGeometry(.5,.23,1,16),
    cone:()=>new THREE.CylinderGeometry(.045,.5,1,12),
    pyramid:()=>new THREE.CylinderGeometry(0,Math.SQRT1_2,1,4,1,false,Math.PI/4),
    hip:hipGeometry, gable:()=>ridges(1), saw:()=>ridges(3)
  };
  const shapes=new Map();
  function pieces(shape) {
    if(!shapes.has(shape))shapes.set(shape,[]);
    return shapes.get(shape);
  }
  // Choose a single existing property per district, never a second building
  // occupying the same plot. The foreground study lots are left as mapped.
  const landmarks=new Map();
  for(const [x,y,design] of [[798,220,'observatory'],[2730,730,'spire'],
      [-2600,-210,'obelisk'],[1230,-1470,'spire'],[4660,-308,'observatory']]) {
    let chosen;
    for(const b of buildings) {
      if(b.cell>=0 || b.style!=='tower' || Math.abs(b.x-x)>250 || Math.abs(b.y-y)>250)continue;
      if(!chosen || b.h>chosen.h)chosen=b;
    }
    if(chosen)landmarks.set(chosen,design);
  }
  const shells = new Map();
  const fittings = pieces('box');
  const stages = [];
  const terraces = [], trellises = [],beacons=[];
  const batches = [];
  for (const b of buildings) {
    const {w,d,h,base,style} = b;
    if (!(w>0 && d>0 && h>0)) continue;
    const angle = b.angle || 0;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const seed = (Math.round(b.x*427) ^ Math.imul(Math.round(b.y*109),1361));
    const random = sequence(seed);
    const pick = list => list[Math.floor(random()*list.length)];
    const tower=style==='tower', low=style==='low', home=style==='residential';
    const cell=b.cell ?? -1;
    const plotId=cell>=0?cell:(b.plotId??-1);
    const landmark=landmarks.get(b);
    let beacon;
    if(h>=123 || landmark){
      beacon={x:b.x,y:b.y,z:base+h+.85,plotId};
      beacons.push(beacon);
    }
    const detailed=cell>=0;
    const warehouse=style==='warehouse'||(low&&!detailed&&b.y<-130&&b.y>-530&&random()<.42);
    const wallColor=pick(tower?glazing:warehouse?steel:low&&random()<.42?brick:home||low?concrete:office);
    const roofColor=pick(warehouse?metal:roofing);
    const embed=-Math.min(1.4,h*.12);
    const pattern=Math.floor(random()*4);
    const shop=Math.floor(random()*8);
    const block=(list,dx,dy,z,sx,sy,sz,color,turn=0)=>{
      list.push({
        x:b.x+dx*cos-dy*sin,y:b.y+dx*sin+dy*cos,z:base+z,
        w:sx,d:sy,h:sz,angle:angle+turn,color,cell,plotId
      });
    };
    function facade(z0,z1,sx,sy,shape='box',use=style,tone=wallColor,dx=0,dy=0,turn=0) {
      const key=use+'/'+shape;
      if(!shells.has(key))shells.set(key,[]);
      const list=shells.get(key);
      block(list,dx,dy,(z0+z1)*.5,sx,sy,z1-z0,tone,turn);
      if(shape==='box'&&z1-z0>4.6 && (detailed||z1>16)) {
        const a=angle+turn;
        trellises.push({
          x:b.x+dx*cos-dy*sin,y:b.y+dx*sin+dy*cos,z:base+Math.max(0,z0),
          w:sx,d:sy,h:z1-Math.max(0,z0),angle:a,plotId
        });
      }
      const rounded=shape==='oval'||shape==='octagon'||shape==='shaft';
      const grid=use==='tower'?1.92+.14*pattern:use==='commercial'?2.41+.23*pattern:
        use==='warehouse'?5.25:3.03+.20*pattern;
      const floorH=use==='tower'||use==='commercial'?3.48+.09*shop:3.14;
      const perimeter=Math.PI*(sx+sy)*.5;
      const variant=use==='tower'?12+shop%4:use==='residential'?8+shop%4:shop;
      list[list.length-1].modules=[
        Math.max(1,Math.round((rounded?perimeter:sx)/grid)),
        Math.max(1,Math.round((rounded?perimeter:sy)/grid)),
        use==='warehouse'?1:Math.max(1,Math.round((z1-z0)/floorH)),
        16*pattern+variant+Math.max(0,-z0)*.5
      ];
    }
    function solid(shape,bottom,top,sx,sy,color,dx=0,dy=0) {
      block(pieces(shape),dx,dy,(bottom+top)/2,sx,sy,top-bottom,color);
    }
    function mast(bottom,height,dx=0,dy=0) {
      const width=Math.max(.4,height*.032);
      if(beacon){
        beacon.x=b.x+dx*cos-dy*sin;
        beacon.y=b.y+dx*sin+dy*cos;
        beacon.z=base+bottom+height+.52;
      }
      solid('cone',bottom,bottom+height,width*1.8,width*1.8,'#cacbc7',dx,dy);
      solid('oval',bottom+.69*height,bottom+.78*height,width*.69,width*.69,'#b44533',dx,dy);
    }
    if(landmark==='observatory') {
      // An exposed shaft, flared support, two glazed viewing galleries and
      // a striped broadcasting mast. Both galleries fit inside the lot.
      const r=Math.min(w,d);
      const ivory='#e0e2d9', trim='#cc6d40';
      facade(embed,.085*h,w*.94,d*.94,'box','commercial',ivory);
      solid('shaft',.085*h,.76*h,r*.50,r*.50,ivory);
      solid('flare',.71*h,.795*h,r*.98,r*.98,ivory);
      solid('oval',.786*h,.801*h,r,r,trim);
      facade(.801*h,.86*h,r*.955,r*.955,'oval','tower','#44788c');
      solid('oval',.86*h,.873*h,r*1.02,r*1.02,ivory);
      facade(.873*h,.908*h,r*.81,r*.81,'oval','tower','#517d90');
      solid('shaft',.908*h,.94*h,r*.91,r*.91,ivory);
      solid('oval',.94*h,h,2.2,2.2,'#606d76');
      for(let j=0;j<5;j++){
        const size=2.-j*.24;
        solid('oval',h+j*.051*h,h+(j+1)*.051*h,size,size,j%2?ivory:'#bf4f41');
      }
      mast(h*1.255,h*.055);
      continue;
    }
    if(landmark==='spire'||landmark==='obelisk'){
      const metalTone=landmark==='spire'?'#dfcbaa':'#cbd4d8';
      const glass=landmark==='spire'?'#4a8893':'#748ba1';
      const form=landmark==='spire'?'octagon':'box';
      const tier=[0,.15,.53,.77,.90,1];
      for(let j=0;j<5;j++){
        const s=[1,.92,.76,.58,.37][j], top=tier[j+1]*h;
        facade(j?tier[j]*h:embed,top,w*s,d*s,j?form:'box',j?'tower':'commercial',glass);
        solid(form,top-.67,top+.43,w*s+.32,d*s+.32,metalTone);
      }
      solid(form==='box'?'pyramid':'cone',h,h*1.10,w*.37,d*.37,metalTone);
      mast(h*1.085,h*.105);
      continue;
    }
    if(warehouse){
      const rise=Math.min(Math.min(w,d)*.14,h*.26);
      const serrated=random()<.48;
      facade(embed,h-rise,w,d,'box','warehouse');
      block(pieces(serrated?'saw':'gable'),0,0,h-rise,Math.max(w,d)+.7,Math.min(w,d)+.7,
        serrated?rise*.70:rise,roofColor,w<d?Math.PI/2:0);
      block(fittings,0,-d/2-.67,h*.59,w*.85,1.63,.21,'#d6d7c9');
      continue;
    }
    if(low&&random()<.67) {
      const rise=Math.min(Math.min(w,d)*(.13+random()*.13),h*.34);
      const kind=random()<.54?'hip':'gable';
      facade(embed,h-rise,w,d);
      block(pieces(kind),0,0,h-rise,Math.max(w,d)+.61,Math.min(w,d)+.61,rise,pick(tiles),w<d?Math.PI/2:0);
      if(random()<(detailed?.49:.08))block(fittings,w*.16,d*.12,h-.27,.58,.82,1.48,'#aa8370');
      continue;
    }

    let topW=w,topD=d,topShape='box',cx=0,cy=0;
    if(tower) {
      const type=random();
      const podium=Math.min(12,h*.135);
      facade(embed,podium,w,d,'box','commercial',pick(office));
      if(type<.205) {
        // Elliptical or faceted glass shafts with a low service drum.
        topShape=random()<.58?'oval':'octagon';
        topW=w*.94;topD=d*.94;
        facade(podium,h,topW,topD,topShape);
        if(pattern===1){
          solid(topShape,h-.65,h+.25,topW+.28,topD+.28,'#798c94');
        }else if(pattern===2){
          // A narrower glazed mechanical crown with a recessed louvre belt.
          const cap=Math.min(6.4,h*.053);
          solid(topShape,h,h+.92,topW*.82,topD*.82,'#374853');
          topW*=.76;topD*=.76;
          facade(h+.92,h+cap,topW,topD,topShape,'tower','#72919c');
          solid(topShape,h+cap-.13,h+cap+.12,topW+.22,topD+.22,roofColor);
          if(shop%3===0)mast(h+cap,Math.min(12,h*.096));
          continue;
        }
      } else if(type<.296) {
        // Steep asymmetric crown on a rectangular podium.
        const shoulder=h*(.64+.13*random());
        topW=w*.90;topD=d*.92;
        facade(podium,shoulder,topW,topD);
        facade(shoulder,h,topW,topD,'blade');
        for(const sign of [-1,1])
          block(fittings,topW*.5-.07,sign*(topD*.5-.09),(h+podium)*.5,.38,.47,h-podium,'#dce0df');
        if(h>115)mast(h-.48,9,topW*.47);
        continue;
      } else if(type<.36) {
        // Broad structural blade on one edge, framing a sky terrace and
        // a set-back mechanical enclosure at the top of the glass shaft.
        const terrace=h-Math.min(16,h*.12);
        const side=shop%2?1:-1;
        const cladding=pattern<2?'#ece9df':'#9ba5a6';
        topW=w*.92;topD=d*.87;
        facade(podium,terrace,topW,topD);
        solid('box',terrace,terrace+.54,topW+.21,topD+.18,cladding);
        solid('box',terrace+.54,h,topW*.54,topD*.71,'#66757c',side*topW*.15);
        block(fittings,side*(topW*.5-.4),0,(h+podium)*.5,.82,topD*.99,h-podium,cladding);
        block(fittings,-side*topW*.36,0,(h+terrace)*.5,.48,topD*.81,h-terrace,cladding);
        solid('box',h-.62,h+.16,topW*.875,topD*.92,roofColor,side*topW*.067);
        continue;
      } else if(type<.49) {
        facade(podium,h,w*.93,d*.93,'batter');
        topW=w*.63;topD=d*.63;
      } else if(type<.59&&h>87) {
        // Split towers share one commercial base and a sky lobby.
        const gap=w*.08;
        topW=w*.40;topD=d*.87;cx=gap*.5+topW*.5;
        facade(podium,h,topW,topD,'box','tower',wallColor,cx);
        facade(podium,h*.84,topW,topD,'box','tower',wallColor,-cx);
        block(fittings,0,0,h*.64,gap+.5,topD*.64,4.6,'#8d9eaa');
      } else {
        // Offset the upper terraces on one side, or step them back evenly.
        const tiers=h>100&&random()<.56?3:2;
        let baseZ=podium;
        const side=random()<.5?-1:1;
        for(let i=0;i<tiers;i++) {
          const roof=i===tiers-1?h:h*(tiers===3?(i?.845:.605):.71);
          facade(baseZ,roof,topW,topD,'box','tower',wallColor,cx,cy);
          if(i===tiers-1)break;
          const sx=topW*(.73+random()*.16),sy=topD*(.77+random()*.16);
          if(pattern%2===1)cx+=side*(topW-sx)*.44;
          cy+=(topD-sy)*.32;
          topW=sx;topD=sy;baseZ=roof;
        }
      }
      if(h>95 && random()<.34){
        const tip=Math.min(h*.064,Math.min(topW,topD)*.72);
        let mastX=cx;
        if(pattern===0&&topShape==='box'){
          solid('pyramid',h,h+tip,topW*.88,topD*.88,'#68808e',cx,cy);
        }else{
          // Asymmetric service decks fit the upper footprint of split towers.
          mastX+=topW*(shop%2===0?-.11:.11);
          const offset=topShape==='box'?mastX:cx;
          const screen=pattern===2?'#5f727f':'#415360';
          solid(topShape,h,h+tip*.43,topW*.81,topD*.81,screen,cx,cy);
          solid(topShape,h+tip*.43,h+tip,topW*.52,topD*.52,roofColor,offset,cy);
          if(pattern===3 && topShape==='box'){
            solid('box',h+tip*.43,h+tip*1.08,.52,topD*.55,'#9eaea9',offset-topW*.26,cy);
          }
        }
        if(random()<.47)mast(h+tip-.35,Math.min(17,h*.108),mastX,cy);
        continue;
      }
    } else if(h>=17 && (home||random()<.23)) {
      // The upper floors of mixed-use buildings are pulled in from the street.
      const shopH=h>26&&random()<.45?7.45:3.95;
      const balcony=home && (detailed || random()<.044);
      topW=w*(.86+.10*random());topD=d*(balcony?.79:.91);
      facade(embed,shopH,w,d,'box','commercial',pick(office));
      if(!balcony && h>=23 && pattern===2){
        // Top-floor maisonettes open onto a terrace rather than another
        // monolithic slab. Keep the plot, total height and floor plan stable.
        const shoulder=h-(shop<3?6.28:3.14);
        facade(shopH,shoulder,topW,topD,'box',style,wallColor);
        cx=topW*(shop%2===0?-.105:.105);
        cy=topD*.08;
        topW*=.74;
        topD*=.81;
        facade(shoulder,h,topW,topD,'box',style,pick(office),cx,cy);
      }else facade(shopH,h,topW,topD,'box',style,wallColor);
      if(balcony){
        const floors=Math.max(1,Math.round((h-shopH)/3.14));
        const dy=-topD/2-.47;
        const side=random()<.5?-1:1;
        for(let j=0;j<floors;j++){
          const level=shopH+j*(h-shopH)/floors;
          const offset=topW*.18*side;
          block(fittings,offset,dy,level+.05,topW*.59,1.04,.18,'#e6e2d6');
          if(detailed)block(fittings,offset,dy-.46,level+.50,topW*.58,.09,.82,'#8ba5ae');
        }
      }
    } else {
      facade(embed,h,w,d);
    }

    const inset=topShape==='box'?1:.69;
    terraces.push({x:b.x+cx*cos-cy*sin,y:b.y+cx*sin+cy*cos,
      z:base+h+(topShape!=='box'&&pattern===1?.25:0),w:topW*inset,d:topD*inset,
      angle,plotId,seed,detailed});
    if(detailed){
      block(fittings,0,-d/2-.48,Math.min(3.83,h*.91),Math.min(7.6,w*.81),1.25,.17,
        tower?'#788e9c':'#d3d1c5');
      if(topShape==='box'){
        // Lower-contrast parapet cappings avoid sparkling outlines at distance.
        for(const sign of [-1,1]){
          block(fittings,cx+sign*(topW-.15)/2,cy,h+.21,.24,topD,.43,'#a8aaa7');
          block(fittings,cx,cy+sign*(topD-.15)/2,h+.21,topW,.24,.43,'#a6a8a8');
        }
        for(const dx of [-.19,.09]){
          const sx=Math.min(3.7,topW*.19);
          block(fittings,cx+dx*topW,cy-topD*.23,h+.54,sx,Math.min(2.3,topD*.38),1.1,'#9fa6a6');
          block(fittings,cx+dx*topW,cy-topD*.23,h+1.12,sx*.63,Math.min(1.4,topD*.28),.08,'#56646c');
        }
      }
    }
    if(detailed||h>=65||(h>=15&&random()<.22)){
      const coreH=tower?2.3+random()*2.7:1.55+random()*.87;
      const x=cx+topW*(shop%2===0?-.13:.13),y=cy+topD*(pattern<2?.12:-.12);
      solid(topShape,h,h+coreH,topW*.40,topD*.32,roofColor,x,y);
      if(tower && pattern===3){
        const side=shop%2===0?.23:-.23;
        block(fittings,cx+topW*side,cy,h+coreH*.21,topW*.16,topD*.38,coreH*.42,'#4b616e');
      }
      if(detailed)solid(topShape,h+coreH,h+coreH+.18,topW*.43,topD*.35,'#969fa2',x,y);
      if(tower&&h>=88&&random()<.31)mast(h+coreH,Math.min(16,h*.115),x,y);
    }
  }

  const accessoryMaterial = new THREE.MeshStandardMaterial({roughness:.82});
  // Pitched surfaces have local ridge coordinates instead of facade UVs.
  const pitchedMaterial=accessoryMaterial.clone();
  pitchedMaterial.onBeforeCompile=shader=>{
    if(typeof cityRadiance!=='undefined')shader.uniforms.uRoofFraction=cityRadiance.uRoofFraction;
    shader.vertexShader='varying vec4 vRidge;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec2 pitchScale=vec2(length(instanceMatrix[0].xyz),length(instanceMatrix[2].xyz));
      vRidge=vec4(position.x+.5,normal.y,position.xz*pitchScale);
    `);
    shader.fragmentShader='varying vec4 vRidge; uniform float uRoofFraction;\n'+
      shader.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        // Diminish the roof tile courses as soon as individual shingles
        // fall below the pixel footprint. Keep the slope readable at height.
        vec2 tile=vRidge.zw*vec2(3.7,2.74);
        vec2 aa=fwidth(tile);
        float pattern=1.-smoothstep(.15,.72,max(aa.x,aa.y));
        float row=floor(tile.y);
        float key=floor(tile.x+.5*mod(row,2.));
        float fired=fract(52.982*fract(dot(vec2(key,row),vec2(.06711,.00584))));
        float seam=1.-smoothstep(.06,.2,fract(tile.y));
        float ridgeLight=.88+.12*cos(6.28318*tile.x);
        diffuseColor.rgb*=mix(.955,ridgeLight*(.92+.29*fired)*(1.-.49*seam),pattern);
        if(uRoofFraction>0. && vRidge.y>.28){
          float top=1.-smoothstep(uRoofFraction-.018,uRoofFraction+.018,vRidge.x);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.099,.235,.041),top);
        }`);
  };
  const neutralMaterial = new THREE.MeshStandardMaterial({roughness:.9});
  neutralMaterial.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>', 'diffuseColor.rgb = vec3(.72,.77,.82);');
  };
  function batch(list, shape, material, name) {
    if(!list.length) return;
    const geometry = shape();
    const mesh = new THREE.InstancedMesh(geometry,material,list.length);
    mesh.name = name;
    mesh.userData.pick = true;
    mesh.userData.cells = list.map(part=>part.cell);
    mesh.userData.plotIds = list.map(part=>part.plotId);
    mesh.castShadow = mesh.receiveShadow = true;
    const transform = new THREE.Object3D();
    const color = new THREE.Color();
    const modules = [];
    list.forEach((part,i)=>{
      transform.position.set(part.x,part.z,-part.y);
      transform.rotation.y=part.angle;
      transform.scale.set(part.w,part.h,part.d);
      transform.updateMatrix();
      mesh.setMatrixAt(i,transform.matrix);
      mesh.setColorAt(i,color.set(part.color));
      if(part.modules) modules.push(...part.modules);
    });
    if(modules.length) geometry.setAttribute('moduleSize',
      new THREE.InstancedBufferAttribute(new Float32Array(modules),4));
    if(material===accessoryMaterial||material===pitchedMaterial)stages.push({mesh,material});
    group.add(mesh);
    if(!list.some(p=>p.plotId>=0))return;
    // Keep one original copy per batch. Compact every per-instance attribute
    // together so rendering, shadow casting and picking use the same lots.
    const cells = mesh.userData.cells.slice();
    const ids = mesh.userData.plotIds.slice();
    const buffers = [mesh.instanceMatrix,mesh.instanceColor,geometry.getAttribute('moduleSize')]
      .filter(Boolean).map(attr=>({attr,original:attr.array.slice()}));
    mesh.computeBoundingSphere(); // The full bounds include any restored lots.
    batches.push((removed,changed)=>{
      if(!ids.some(id=>changed.has(id)))return;
      let count=0;
      for(let i=0;i<cells.length;i++){
        if(ids[i]>=0&&removed.has(ids[i]))continue;
        mesh.userData.cells[count]=cells[i];
        mesh.userData.plotIds[count]=ids[i];
        for(const {attr,original} of buffers){
          const size=attr.itemSize;
          for(let j=0;j<size;j++)attr.array[count*size+j]=original[i*size+j];
        }
        count++;
      }
      mesh.count=mesh.userData.cells.length=mesh.userData.plotIds.length=count;
      for(const {attr} of buffers)attr.needsUpdate=true;
    });
  }
  function districtBatches(parts,shape,material,name) {
    // Keep far neighbourhoods culled during close views. Batch uncommon
    // silhouettes more broadly to limit draw calls in the overview.
    const districts=new Map();
    for(const part of parts) {
      const key=part.cell>=0?'core':parts.length<500?'outer':
        Math.round(part.x/2300)+','+Math.round(part.y/2100);
      if(!districts.has(key))districts.set(key,[]);
      districts.get(key).push(part);
    }
    for(const list of districts.values())batch(list,shape,material,name);
  }
  const materials=new Map();
  for(const [key,parts] of shells){
    const [use,shape]=key.split('/');
    if(!materials.has(use))materials.set(use,shellMaterial(use));
    districtBatches(parts,forms[shape],materials.get(use),use+' '+shape+' facades');
  }
  for(const [shape,parts] of shapes) {
    districtBatches(parts,forms[shape],['saw','hip','gable'].includes(shape)?pitchedMaterial:accessoryMaterial,
      shape==='box'?'Architectural fittings':shape+' details');
  }

  let hidden=new Set(),gardens,roofCover=0,wallCover=0;
  const updateBeacons=typeof cityObstructionLights==='function'?
    cityObstructionLights(scene,beacons,analysisMode):null;
  function greenery(roof,wall,analysis=false,force=false){
    if(analysis)roof=wall=0;
    if(!force&&roof===roofCover&&wall===wallCover)return;
    roofCover=roof;wallCover=wall;
    if(!roof&&!wall){
      if(gardens)gardens.visible=false;
      return;
    }
    if(!gardens){
      gardens=new THREE.Group();
      gardens.name='Roof gardens and vertical planting';
      const material=new THREE.MeshStandardMaterial({roughness:.97});
      material.onBeforeCompile=shader=>{
        shader.vertexShader='varying vec3 vBed;\n'+shader.vertexShader.replace(
          '#include <begin_vertex>','#include <begin_vertex>\nvBed=(instanceMatrix*vec4(position,1.)).xyz;');
        shader.fragmentShader=`
          varying vec3 vBed;
          float leafGroup(vec3 p){
            p=fract(floor(p)*vec3(.1031,.1030,.0973));
            p+=dot(p,p.yzx+33.33);
            return fract((p.x+p.y)*p.z);
          }
        `+shader.fragmentShader.replace('#include <color_fragment>',`
          #include <color_fragment>
          float viewM=length(vViewPosition);
          float hue=leafGroup(vBed*vec3(2.,1.2,2.));
          float veins=leafGroup(vBed*11.);
          float leaf=mix(hue,hue*.52+veins*.48,1.-smoothstep(15.,95.,viewM));
          vec3 foliage=mix(vec3(.32,.52,.59),vec3(1.6,1.35,.87),leaf);
          diffuseColor.rgb*=mix(foliage,vec3(1.),smoothstep(48.,240.,viewM));
        `);
      };
      const add=(shape,capacity)=>{
        const mesh=new THREE.InstancedMesh(shape,material,Math.max(1,capacity));
        mesh.count=0;mesh.receiveShadow=true;mesh.frustumCulled=false;
        gardens.add(mesh);
      };
      add(new THREE.BoxGeometry(),terraces.length+trellises.length);
      add(new THREE.IcosahedronGeometry(.5),terraces.length+terraces.filter(t=>t.detailed).length*5);
      scene.add(gardens);
    }
    gardens.visible=true;
    const [beds,bushes]=gardens.children;
    beds.count=bushes.count=0;
    const obj=new THREE.Object3D(),color=new THREE.Color();
    function place(mesh,t,x,y,z,w,d,h,c){
      const cos=Math.cos(t.angle),sin=Math.sin(t.angle);
      obj.position.set(t.x+x*cos-y*sin,t.z+z,-t.y-x*sin-y*cos);
      obj.rotation.y=t.angle;
      obj.scale.set(w,h,d);
      obj.updateMatrix();
      mesh.setMatrixAt(mesh.count,obj.matrix);
      mesh.setColorAt(mesh.count++,color.setHex(c));
    }
    if(roof)for(const t of terraces){
      if(hidden.has(t.plotId))continue;
      const random=sequence(t.seed);
      const width=roof*(t.w-.54),left=.27-t.w*.5;
      place(beds,t,left+width*.5,0,.175,width,t.d-.54,.36,random()<.5?0x609339:0x4f8336);
      if(width<.54)continue;
      const n=t.detailed?6:1;
      for(let j=0;j<n;j++){
        const r=Math.min(1.32+random()*1.15,width,t.d*.24);
        const x=left+r*.5+(width-r)*random();
        const y=(random()-.5)*Math.max(.2,t.d-r-.52);
        place(bushes,t,x,y,.41,r,r*.91,.67+random()*1.25,random()<.5?0x8aa947:0x457a33);
      }
    }
    if(wall)for(const t of trellises){
      if(hidden.has(t.plotId))continue;
      const w=(t.w-.27)*wall,h=t.h-3.34;
      if(h<=0||w<.12)continue;
      place(beds,t,(w-t.w+.27)*.5,-t.d*.5-.11,t.h-h*.5-.17,w,.26,h,0x548337);
    }
    for(const mesh of gardens.children){
      mesh.visible=mesh.count>0;
      mesh.instanceMatrix.needsUpdate=true;
      if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
    }
  }
  return {
    group,greenery,
    setRemoved(removed) {
      const changed=new Set();
      for(const id of hidden)if(!removed.has(id))changed.add(id);
      for(const id of removed)if(!hidden.has(id))changed.add(id);
      if(!changed.size)return;
      refreshSkyline(removed);
      if(updateBeacons)updateBeacons(removed);
      for(const update of batches)update(removed,changed);
      hidden=new Set(removed);
      if(roofCover||wallCover)greenery(roofCover,wallCover,false,true);
    },
    analysis(enabled) {
      analysisMode.value = enabled ? 1 : 0;
      for(const {mesh,material} of stages)mesh.material=enabled?neutralMaterial:material;
    }
  };
}
