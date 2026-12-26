// Derive one fixed, synthetic gravity network from the original 20 m road
// mask. No green-layout data or simulation results enter the design.
function createDrainNetwork(cells, spacing = 20) {
  const n = 32, dx = 20, minSlope = 0.003, maxSlope = 0.02, cover = 1.2;
  if (cells.length === 128*128) {
    // A separate regional design. Grow a multi-source least-cost forest
    // from river and sea cells using only the unmodified terrain. Prefer
    // road corridors and penalize uphill cuts. Keep only paths that serve
    // urban parcels or roads. Other reaches are sealed transit pipes.
    const N=128, size=N*N, d=spacing;
    const dist=new Float64Array(size).fill(Infinity);
    const next=new Int32Array(size).fill(-1);
    const lookup=new Int32Array(size).fill(-1);
    const queue=[], order=[], nodes=[];
    const isWater=c=>c.land_type==='sea'||c.land_type==='river';
    const isInlet=c=>c.land_type==='urban'||c.land_type==='road';
    const weight=c=>c.land_type==='road'?.6:c.land_type==='urban'?1.35:2;
    function push(i,cost){
      let k=queue.length;
      while(k>0) {
        const parent=(k-1)>>1;
        if(queue[parent].cost<=cost)break;
        queue[k]=queue[parent];
        k=parent;
      }
      queue[k]={i,cost};
    }
    function pop(){
      const head=queue[0],tail=queue.pop();
      if(queue.length) {
        let k=0;
        while(2*k+1<queue.length){
          let c=2*k+1;
          if(c+1<queue.length&&queue[c+1].cost<queue[c].cost)c++;
          if(tail.cost<=queue[c].cost)break;
          queue[k]=queue[c];k=c;
        }
        queue[k]=tail;
      }
      return head;
    }
    for(let i=0;i<size;i++)if(isWater(cells[i])){
      dist[i]=0;push(i,0);
    }
    while(queue.length) {
      const {i,cost}=pop();
      if(dist[i]!==cost)continue;
      if(cost>0)order.push(i);
      const z=cells[i].land_type==='sea'?0:cells[i].elevation_m;
      for(const j of [i-1,i+1,i-N,i+N]){
        if(j<0||j>=size||Math.abs(i%N-j%N)>1||dist[j]<=cost)continue;
        const excavation=Math.max(0,z-cells[j].elevation_m);
        const value=cost+d*weight(cells[j])+30*excavation;
        if(value<dist[j]){
          next[j]=i;dist[j]=value;push(j,value);
        }
      }
    }
    const served=new Uint32Array(size);
    const maxInvert=new Float64Array(size).fill(Infinity);
    const grade=.0015;
    for(let rank=order.length-1;rank>=0;rank--){
      const cell=order[rank],c=cells[cell],to=next[cell];
      const inlet=isInlet(c);
      if(inlet)served[cell]++;
      if(!served[cell])continue;
      const units=served[cell]*(d/20)**2;
      const diameter=units<=5?.30:units<=15?.45:units<=35?.60:units<=65?.75:
        units<=120?.90:units<=240?1.05:units<=480?1.20:units<=900?1.50:1.80;
      const invert=Math.min(maxInvert[cell],c.elevation_m-.9-diameter);
      const receiving=isWater(cells[to])?cells[to].land_type:'';
      lookup[cell]=nodes.length;
      nodes.push({cell,x:(cell%N+.5)*d,y:((cell>>7)+.5)*d,
        toX:(to%N+.5)*d,toY:((to>>7)+.5)*d,toCell:to,receiving,
        rim:c.elevation_m,diameter,invert,length:d,upstream:served[cell],inlet,
        grateUnits:inlet?(d/20)**2:0});
      served[to]+=served[cell];
      maxInvert[to]=Math.min(maxInvert[to],invert-d*grade);
    }
    for(let j=nodes.length-1;j>=0;j--){
      const p=nodes[j];
      p.down=lookup[p.toCell];
      p.toInvert=p.down<0?p.invert-d*grade:nodes[p.down].invert;
      p.invert=Math.min(p.invert,p.toInvert+maxSlope*d);
      p.slope=(p.invert-p.toInvert)/d;
      const section=Math.PI*p.diameter**2/4;
      p.capacity = section*(p.diameter/4)**(2/3)*Math.sqrt(p.slope)/.013;
      p.pipeVolume=section*d;
      p.storage=p.pipeVolume+Math.PI/4*(p.rim-p.invert-p.diameter);
    }
    return nodes;
  }
  const nodes = [], lookup = new Int16Array(n*n).fill(-1);
  for (let cell = 0; cell < cells.length; cell++) {
    if (cells[cell].land_type !== 'road') continue;
    lookup[cell] = nodes.length;
    const col = cell % n, row = Math.floor(cell / n);
    nodes.push({cell, x:(col+.5)*dx, y:(row+.5)*dx, rim:cells[cell].elevation_m,
      down:-1, upstream:1, length:dx});
  }
  if (!nodes.length) return nodes;
  // The supplied map has 95 connected road cells. Route toward the lowest
  // road on the perimeter, following adjacent road cells only.
  let root = -1;
  for (let i = 0; i < nodes.length; i++) {
    const {cell, rim} = nodes[i], x = cell % n, y = Math.floor(cell/n);
    if (x && x !== n-1 && y && y !== n-1) continue;
    if (root < 0 || rim < nodes[root].rim) root = i;
  }
  if (root < 0) throw new Error('외곽에서 배수관 방류구를 찾을 수 없습니다.');
  const queue = [root];
  for (let pos = 0; pos < queue.length; pos++) {
    const down = queue[pos], a = nodes[down].cell;
    for (const b of [a-1,a+1,a-n,a+n]) {
      if (b < 0 || b >= n*n || Math.abs(b%n - a%n) > 1) continue;
      const i = lookup[b];
      if (i < 0 || i === root || nodes[i].down >= 0) continue;
      nodes[i].down = down;
      queue.push(i);
    }
  }
  if (queue.length !== nodes.length) throw new Error('도로망의 일부가 방류구에 연결되지 않았습니다.');

  // Assumed nominal diameters and 1.2 m minimum cover. Lower the downstream
  // invert where necessary, then smooth steep links from downstream up.
  for (let pos = queue.length - 1; pos >= 0; pos--) {
    const p = nodes[queue[pos]], k = p.upstream;
    p.diameter = k <= 5 ? .30 : k <= 15 ? .45 : k <= 35 ? .60 : k <= 65 ? .75 : .90;
    p.invert = Math.min(p.invert ?? Infinity, p.rim - cover - p.diameter);
    if (p.down >= 0) {
      const receiver = nodes[p.down];
      receiver.upstream += k;
      receiver.invert = Math.min(receiver.invert ?? Infinity, p.invert - minSlope * dx);
    }
  }
  for (const i of queue) {
    const p = nodes[i];
    if (p.down < 0) {
      p.length = dx / 2;
      p.toX = p.x;
      p.toY = p.y;
      if (p.cell % n === 0) p.toX = 0;
      else if (p.cell % n === n-1) p.toX = n*dx;
      else p.toY = p.cell < n ? 0 : n*dx;
      p.toInvert = p.invert - minSlope * p.length;
    } else {
      const next = nodes[p.down];
      p.toX = next.x;
      p.toY = next.y;
      p.toInvert = next.invert;
      p.invert = Math.min(p.invert, next.invert + maxSlope * p.length);
    }
    p.slope = (p.invert - p.toInvert) / p.length;
    const section = Math.PI * p.diameter ** 2 / 4;
    // Full circular pipe, Manning n=0.013. One 1 m diameter riser above
    // the crown adds shaft storage before the manhole overflows onto the road.
    p.capacity = section * (p.diameter/4) ** (2/3) * Math.sqrt(p.slope) / .013;
    p.pipeVolume = section * p.length;
    p.storage = p.pipeVolume + Math.PI/4 * (p.rim - p.invert - p.diameter);
  }
  return nodes;
}

// The district, original regional grid and aggregated city use one solver.
// Both functions run in the worker or on the main thread of the offline file.
function createHydroModel(cells, layout, options = {}) {
  const side = cells.length === 128*128 ? 128 : 32;
  const count = side * side;
  const dx = side===128 ? (options.dx ?? 20) : 20;
  if(dx!==20&&dx!==80)throw new Error('지원하지 않는 격자 간격입니다.');
  const area = dx * dx;
  const mmHourToMetresSecond = 1 / 3600000;
  const floodDepth = 0.05;
  const maxStep = 2;
  const boundary = options.boundary ?? 'open';
  const evaporationRate = options.evaporation ?? 0; // potential surface loss in mm/h
  const drainage = options.drainage ?? 100;
  const clogging = options.clogging ?? 0;
  const greenEffect = options.greenEffect ?? 'both';
  if (!['both','infiltration','resistance'].includes(greenEffect)) throw new Error('녹지 조건 오류');
  if (!Number.isFinite(drainage) || drainage < 0 || drainage > 200 ||
      !Number.isFinite(clogging) || clogging < 0 || clogging > 100) {
    throw new Error('관거 통수능과 빗물받이 막힘률을 확인하세요.');
  }
  if (!['open', 'closed'].includes(boundary) || !Number.isFinite(evaporationRate) ||
      evaporationRate < 0 || evaporationRate > 1) {
    throw new Error('경계 조건과 시간당 증발량을 확인하세요.');
  }

  if (cells.length !== count || ![0, 1, 2, 3].includes(layout)) {
    throw new Error('지형 크기 또는 녹지 배치를 확인하세요.');
  }
  const grass = cells.find(cell => cell.land_type === 'grass');
  const bed = new Float64Array(count);
  const roughness = new Float64Array(count);
  const infiltrationRate = new Float64Array(count);
  const home = new Uint8Array(count);
  const urban = new Uint8Array(count);
  const land = new Uint8Array(count);
  const sea = new Uint8Array(count);
  const converted = new Float64Array(count);
  const common = new Uint8Array(count);
  const veg=layout===3?options.planting||{}:{};
  const leaf=Math.sqrt(veg.density??1)*Math.pow((veg.height??10)/10,.28)*({pine:1.08,shrub:.75}[veg.species]||1);
  const roofCover=new Float64Array(count);
  let roofStored=0,roofWet=0;
  let greenCells = 0, commonCells = 0;
  for (let i = 0; i < count; i++) {
    const cell = cells[i];
    const green = Number((layout === 1 && cell.green_a) || (layout === 2 && cell.green_b) ||
      (layout === 3 && cell.green_custom) || 0);
    if(!(green>=0&&green<=1))throw new Error('녹지 면적비를 확인하세요.');
    greenCells+=green;
    const cover = green && greenEffect !== 'resistance' ? grass : cell;
    if (!cover || !Number.isFinite(cell.elevation_m) ||
        !Number.isFinite(cover.manning_n) || cover.manning_n <= 0 ||
        !Number.isFinite(cover.ksat_mm_h) || cover.ksat_mm_h < 0 ||
        !(cover.impervious_fraction >= 0 && cover.impervious_fraction <= 1)) {
      throw new Error('셀의 표고 또는 토지 물성값을 확인하세요. 셀 번호 ' + i);
    }
    bed[i] = cell.elevation_m;
    roughness[i] = (green && greenEffect !== 'infiltration' ? grass : cell).manning_n;
    infiltrationRate[i] = cover.ksat_mm_h * (1 - cover.impervious_fraction) * mmHourToMetresSecond;
    if(green&&greenEffect!=='infiltration')roughness[i]*=.65+.35*leaf;
    if(green&&greenEffect!=='resistance')infiltrationRate[i]*=.8+.2*leaf;
    roofCover[i]=Math.min(Math.max(0,1-green),(cell.roofFraction||0)*(veg.roof||0));
    if(green>0&&green<1){
      // Coarse atlas cells contain fractions of sixteen source cells.
      roughness[i]=cell.manning_n*(1-green)+green*roughness[i];
      infiltrationRate[i]=cell.ksat_mm_h*(1-cell.impervious_fraction)*mmHourToMetresSecond*(1-green)
        +green*infiltrationRate[i];
    }
    // Freeze observation masks before land conversion for comparable areas.
    home[i] = cell.residential ? 1 : 0;
    urban[i] = cell.land_type === 'urban';
    sea[i] = cell.land_type === 'sea';
    land[i] = !sea[i] && cell.land_type !== 'river';
    converted[i] = urban[i] ? green : 0;
    common[i] = urban[i] && !cell.green_a && !cell.green_b && !cell.green_custom ? 1 : 0;
    commonCells += common[i];
  }

  // Enumerate each interior face once.
  const faces = 2 * side * (side - 1);
  const first = new Uint16Array(faces);
  const second = new Uint16Array(faces);
  const conductance = new Float64Array(faces);
  const allCells = Uint16Array.from({length: count}, (_, i) => i).filter(i => !sea[i]);
  const channel = allCells.filter(i => !land[i]);
  let edge = 0, riverStart = faces;
  function connect(a, b) {
    if (sea[a] || sea[b]) return;
    const f = boundary === 'open' && !land[a] && !land[b] ? --riverStart : edge++;
    first[f] = a;
    second[f] = b;
    // Convert Manning discharge across a dx-wide face to a depth rate.
    conductance[f] = 2 / ((roughness[a] + roughness[b]) * dx * Math.sqrt(dx));
  }
  for (let i = 0; i < count; i++) {
    if (i % side < side - 1) connect(i, i + 1);
    if (i + side < count) connect(i, i + side);
  }

  // No survey outside this crop. Use a one-way normal-depth outlet wherever
  // the last two bed samples descend out of the domain. The river's upstream
  // reach enters from the north and has no prescribed inflow. Its western end
  // is the crop's river outlet. Each corner has two distinct exterior faces.
  const landExits = [], riverExits = [];
  function outlet(i, inward, east, north) {
    if (sea[i] || sea[inward] || (!land[i] && (side !== 32 || east !== -1))) return;
    const slope = (bed[inward] - bed[i]) / dx;
    if (slope <= 0) return;
    const exits = land[i] ? landExits : riverExits;
    exits.push({i, east, north, coast:false, coefficient: Math.sqrt(slope) / (roughness[i] * dx), proposed: 0});
  }
  // The regional CSV defines sea level at 0 m. Treat the sea as an external
  // constant stage (no tide or reverse flow), not an initially dry basin.
  function coastExit(i, east, north) {
    const exits = land[i] ? landExits : riverExits;
    exits.push({i, east, north, coast:true, coefficient:1/(roughness[i]*dx*Math.sqrt(dx)), proposed:0});
  }
  if (boundary === 'open') {
    for (let k = 0; k < side; k++) {
      const west = k * side, east = west + side - 1, north = count - side + k;
      outlet(west, west + 1, -1, 0);
      outlet(east, east - 1, 1, 0);
      outlet(k, k + side, 0, -1);
      outlet(north, north - side, 0, 1);
    }
    if (allCells.length < count) {
      for (const i of allCells) {
        if (i % side > 0 && sea[i-1]) coastExit(i,-1,0);
        if (i % side < side-1 && sea[i+1]) coastExit(i,1,0);
        if (i >= side && sea[i-side]) coastExit(i,0,-1);
        if (i < count-side && sea[i+side]) coastExit(i,0,1);
      }
    }
  }

  const depth = new Float64Array(count);
  const infiltrationMm = new Float64Array(count);
  const flowX = new Float64Array(count);
  const flowY = new Float64Array(count);
  const head = new Float64Array(count);
  const transfer = new Float64Array(faces);
  const outgoing = new Float64Array(count);
  const delta = new Float64Array(count);
  let rain = 0, infiltration = 0, surface = 0;
  let evaporation = 0, landOutflow = 0, riverOutflow = 0;
  let riverFlow = 0, landFlow = 0, peakRiverFlow = 0;
  let seaOutflow = 0, seaFlow = 0, seaLoss = 0;
  let homeMax = 0, homeArea = 0, urbanArea = 0, landArea = 0, maxDepth = 0;
  let peakHomeMax = 0, peakHomeArea = 0, peakUrbanArea = 0, peakLandArea = 0, peakDepth = 0;
  let elapsed = 0, urbanPeakSeconds = 0, greenPonding = 0, greenAtPeak = 0;
  let commonArea = 0, peakCommonArea = 0, urbanWater = 0, peakUrbanWater = 0;

  const network = createDrainNetwork(cells,dx);
  const networkSize=network.length;
  const inletCount = network.reduce((n,p)=>n+Number(p.inlet!==false),0);
  const pipeCapacity = network.reduce((sum,p) => sum + p.storage, 0);
  const storage = new Float64Array(networkSize), incoming = new Float64Array(networkSize);
  const pipeFill = new Float64Array(networkSize), pipeFlow = new Float64Array(networkSize);
  const inletFlow = new Float64Array(networkSize), surchargeFlow = new Float64Array(networkSize);
  const returnedRiver=new Float64Array(count);
  let sewerRiverOutflow=0, sewerSeaOutflow=0, sewerSeaFlow=0;
  let pipeStorage = 0, peakPipeStorage = 0, captured = 0, surcharge = 0;
  let sewerOutflow = 0, sewerFlow = 0, peakSewerFlow = 0;
  let inletRate = 0, surchargeRate = 0, peakSurchargeFlow = 0, activeSurcharges = 0;

  function drain(dt) {
    incoming.fill(0);
    let released = 0, taken = 0, returned = 0, toRiver=0, toSea=0;
    pipeStorage = activeSurcharges = 0;
    // Conservative finite-volume routing. A partly filled reach is a linear
    // reservoir with mean travel time Vfull/Qfull. At and above the crown,
    // throughput is capped. Water arriving now cannot cross a second link
    // within this step. The external outfall is independent of surface edges.
    for (let j = 0; j < networkSize; j++) {
      const p = network[j];
      const fill=Math.min(1,storage[j]/p.pipeVolume);
      let q = p.capacity * (drainage/100) * fill;
      if(p.receiving){
        // One-way flap at a receiving water. Hold water in a submerged
        // outfall until the estimated upstream hydraulic head is higher.
        const level=p.invert+p.diameter*fill+Math.max(0,storage[j]-p.pipeVolume)*4/Math.PI;
        const tail=p.receiving==='sea'?0:head[p.toCell];
        q*=Math.sqrt(Math.min(1,Math.max(0,(level-tail)/(p.length*p.slope))));
      }
      const sent = Math.min(storage[j], q * dt);
      storage[j] -= sent;
      pipeFlow[j] = sent / dt;
      if (p.down < 0) {
        released += sent;
        if(p.receiving==='river'){
          toRiver+=sent;
          returnedRiver[p.toCell]+=sent;
        }else if(p.receiving==='sea')toSea+=sent;
      }
      else incoming[p.down] += sent;
    }
    if(toRiver>0)for(const i of channel)if(returnedRiver[i]){
      depth[i]+=returnedRiver[i]/area;
      head[i]=bed[i]+depth[i];
      returnedRiver[i]=0;
    }
    for (let j = 0; j < networkSize; j++) {
      const p = network[j], i = p.cell;
      const volume = storage[j] + incoming[j];
      const spill = Math.max(0, volume - p.storage);
      if (spill > 0) activeSurcharges++;
      // Simplified sag grate rating (HEC-22 ch. 7). Treat the cell depth
      // as local head over a 0.60 x 0.45 m grate, 55% clear opening.
      // Use the lower of perimeter weir and submerged orifice capacities.
      const h = depth[i];
      const weir = 1.66 * (0.60 + 2*0.45) * h;
      const orifice = 0.67 * (0.60 * 0.45 * 0.55) * Math.sqrt(2*9.81);
      const q = (p.grateUnits??1) * (1 - clogging/100) * Math.sqrt(h) * Math.min(weir, orifice);
      // A full receiver bypasses local inflow. Return upstream excess to
      // its surface cell once. Do not immediately draw that overflow back.
      const intake = Math.min(h * area, q * dt, Math.max(0, p.storage - volume));
      storage[j] = Math.min(volume, p.storage) + intake;
      pipeStorage += storage[j];
      pipeFill[j] = Math.min(1, storage[j] / p.pipeVolume);
      inletFlow[j] = intake / dt;
      surchargeFlow[j] = spill / dt;
      taken += intake;
      returned += spill;
      depth[i] = Math.max(0, h + (spill - intake)/area);
      head[i] = bed[i] + depth[i];
    }
    captured += taken;
    surcharge += returned;
    sewerOutflow += released;
    sewerRiverOutflow+=toRiver;
    sewerSeaOutflow+=toSea;
    sewerSeaFlow=toSea/dt;
    sewerFlow = released / dt;
    inletRate = taken / dt;
    surchargeRate = returned / dt;
    peakPipeStorage = Math.max(peakPipeStorage, pipeStorage);
    peakSewerFlow = Math.max(peakSewerFlow, sewerFlow);
    peakSurchargeFlow = Math.max(peakSurchargeFlow, surchargeRate);
  }

  function route(dt, from, to, indices, outlets, halfDischarge) {
    if (indices === allCells) {
      outgoing.fill(0);
      delta.fill(0);
    } else {
      for (let k=0;k<indices.length;k++) outgoing[indices[k]] = delta[indices[k]] = 0;
    }

    // All proposals use the same start-of-substep surface. The higher bed is
    // the sill. Limit exchange on nearly level surfaces to keep the sum of
    // the four neighbour weights below one, even as the slope tends to zero.
    for (let f = from; f < to; f++) {
      const a = first[f], b = second[f];
      const difference = head[a] - head[b];
      const source = difference > 0 ? a : b;
      const h = head[source] - Math.max(bed[a], bed[b]);
      if (h <= 0 || difference === 0) {
        transfer[f] = 0;
        continue;
      }
      const drop = Math.abs(difference);
      const moved = dt * conductance[f] * h * Math.cbrt(h * h) * Math.sqrt(drop);
      const amount = Math.min(moved, 0.2 * drop);
      transfer[f] = source === a ? amount : -amount;
      outgoing[source] += amount;
    }

    // Wide-sheet Manning flux divided by cell area. Treat the outgoing
    // boundary fluxes and interior fluxes as claims on the same water.
    for (const face of outlets) {
      const h = depth[face.i];
      face.proposed = dt * face.coefficient * h * Math.cbrt(h * h);
      if (face.coast) face.proposed *= Math.sqrt(Math.max(0,head[face.i]));
      outgoing[face.i] += face.proposed;
    }
    // A donor can feed several faces. Apply one common scale to all of them.
    for (let k = 0; k < indices.length; k++) {
      const i = indices[k];
      outgoing[i] = outgoing[i] > depth[i] ? depth[i] / outgoing[i] : 1;
    }
    let exported = 0;
    for (const face of outlets) {
      const i = face.i;
      const moved = face.proposed * outgoing[i];
      delta[i] -= moved;
      exported += moved;
      if (face.coast) seaLoss += moved * area;
      if (halfDischarge) {
        flowX[i] += face.east * moved * halfDischarge;
        flowY[i] += face.north * moved * halfDischarge;
      }
    }
    for (let f = from; f < to; f++) {
      const a = first[f], b = second[f];
      const proposal = transfer[f];
      const moved = proposal * outgoing[proposal > 0 ? a : b];
      delta[a] -= moved;
      delta[b] += moved;
      if (halfDischarge) {
        // Cell-centred discharge (m³/s), east and north positive.
        const component = b === a + 1 ? flowX : flowY;
        const q = moved * halfDischarge;
        component[a] += q;
        component[b] += q;
      }
    }

    for (let k = 0; k < indices.length; k++) {
      const i = indices[k];
      const h = depth[i] + delta[i];
      if (!Number.isFinite(h) || h < -1e-10) throw new Error('수심 계산 실패. 셀 번호 ' + i);
      depth[i] = Math.max(0, h);
      head[i] = bed[i] + depth[i];
    }
    return exported * area;
  }

  function advance(dt, rainRate, captureFlow) {
    const water = rainRate * dt;
    const roofRain=Math.min(water,Math.max(0,.012-roofWet));
    roofWet+=roofRain;
    rain += water * allCells.length * area;
    let infiltrated = 0, evaporated = 0;
    const potentialLoss = evaporationRate * mmHourToMetresSecond * dt;
    for (let k = 0; k < allCells.length; k++) {
      const i = allCells[k];
      const held=roofCover[i]*roofRain;
      roofStored+=held*area;
      const available = depth[i] + (water-held);
      const loss = Math.min(available, infiltrationRate[i] * dt);
      infiltrationMm[i] += loss * 1000;
      infiltrated += loss;
      const vapor = Math.min(available - loss, potentialLoss);
      evaporated += vapor;
      depth[i] = available - loss - vapor;
      head[i] = bed[i] + depth[i];
    }
    infiltration += infiltrated * area;
    evaporation += evaporated * area;
    if (drainage > 0 && inletCount) drain(dt);
    if (captureFlow) {
      flowX.fill(0);
      flowY.fill(0);
    }
    const halfDischarge = captureFlow ? area / (2 * dt) : 0;
    // Open mode splits the face set. Route overland and bank exchanges once,
    // then subcycle the deeper, faster river using the updated water volumes.
    // Closed mode keeps the original all-face calculation for reproducibility.
    seaLoss = 0;
    const landLoss = route(dt, 0, edge, allCells, landExits, halfDischarge);
    let riverLoss = 0;
    if (boundary === 'open') {
      const substeps = Math.ceil(dt / 0.125);
      for (let k = 0; k < substeps; k++) {
        riverLoss += route(dt / substeps, riverStart, faces, channel, riverExits, halfDischarge);
      }
    }
    riverOutflow += riverLoss;
    landOutflow += landLoss;
    // Sea discharge is already included in the river and land totals.
    seaOutflow += seaLoss;
    seaFlow = seaLoss/dt;
    riverFlow = riverLoss / dt;
    landFlow = landLoss / dt;
    peakRiverFlow = Math.max(peakRiverFlow, riverFlow);

    surface = homeMax = homeArea = urbanArea = landArea = maxDepth = 0;
    elapsed += dt;
    greenPonding = commonArea = urbanWater = 0;
    for (let k = 0; k < allCells.length; k++) {
      const i = allCells[k];
      const h = depth[i];
      surface += h * area;
      if (!land[i]) continue;
      if (urban[i]) urbanWater += h * area;
      if (h > maxDepth) maxDepth = h;
      if (home[i] && h > homeMax) homeMax = h;
      if (h >= floodDepth) {
        landArea += area;
        if (urban[i]) urbanArea += area;
        if (converted[i]) greenPonding += area*converted[i];
        if (common[i]) commonArea += area;
        if (home[i]) homeArea += area;
      }
    }
    peakHomeMax = Math.max(peakHomeMax, homeMax);
    peakHomeArea = Math.max(peakHomeArea, homeArea);
    if (urbanArea > peakUrbanArea) {
      peakUrbanArea = urbanArea;
      greenAtPeak = greenPonding;
      urbanPeakSeconds = elapsed;
    }
    peakCommonArea = Math.max(peakCommonArea, commonArea);
    peakUrbanWater = Math.max(peakUrbanWater, urbanWater);
    peakLandArea = Math.max(peakLandArea, landArea);
    peakDepth = Math.max(peakDepth, maxDepth);
  }

  function step(seconds, rainMmH) {
    if (!Number.isFinite(seconds) || seconds < 0 || !Number.isFinite(rainMmH) || rainMmH < 0) {
      throw new Error('시간과 강우 강도는 0 이상의 수여야 합니다.');
    }
    const rate = rainMmH * mmHourToMetresSecond;
    const steps = Math.ceil(seconds / maxStep);
    for (let i = 0; i < steps; i++) {
      advance(seconds / steps, rate, i === steps - 1);
    }
  }

  function metrics() {
    // A pipe-to-river discharge is an internal transfer. Do not count it a
    // second time when the river reaches the sea. The crop has an external
    // interceptor, so all pipe discharge exits that smaller domain.
    const outflow = riverOutflow + landOutflow + (side===128?sewerSeaOutflow:sewerOutflow);
    const residual = rain - roofStored - infiltration - evaporation - outflow - surface - pipeStorage;
    return {boundary, evaporationRate, rain, roofStored, infiltration, evaporation, outflow, riverOutflow,
      landOutflow, riverFlow, landFlow, peakRiverFlow,
      seaOutflow:seaOutflow+sewerSeaOutflow, seaFlow:seaFlow+sewerSeaFlow,
      sewerRiverOutflow, sewerSeaOutflow,
      surface, residual, homeMax,
      homeArea, urbanArea, landArea, maxDepth, urbanWater, peakUrbanWater, greenPonding,
      remainingArea: urbanArea - greenPonding, commonArea, commonCells,
      peakCommonArea, greenAtPeak, urbanPeakSeconds,
      drainage, clogging, greenEffect, inletCount, pipeCapacity, pipeStorage, peakPipeStorage,
      sewerOutflow, sewerFlow, peakSewerFlow, captured, surcharge, inletRate,
      surchargeRate, peakSurchargeFlow, activeSurcharges};
  }

  return {
    depth, flowX, flowY, infiltrationMm, step, metrics, greenCells, greenArea: greenCells * area,
    network, pipeFill, pipeFlow, inletFlow, surchargeFlow,
    get peakHomeMax() { return peakHomeMax; },
    get peakHomeArea() { return peakHomeArea; },
    get peakUrbanArea() { return peakUrbanArea; },
    get peakLandArea() { return peakLandArea; },
    get peakDepth() { return peakDepth; }
  };
}
