/* ═══════════════ Solstice Links — procedural hole builder ═══════════════ */
(function () {
  'use strict';
  const T = window.THREE;
  const { COURSE_SETTINGS, PHYSICS_SETTINGS } = window.GolfConfig;
  const { HOLES, CLUBS, clamp, lerp, smoothstep, TAU, mulberry32, sampleCurve } = window.GolfData;

  const SUN_DIR = new T.Vector3(
    COURSE_SETTINGS.SUN_DIRECTION.x,
    COURSE_SETTINGS.SUN_DIRECTION.y,
    COURSE_SETTINGS.SUN_DIRECTION.z
  ).normalize();
  const FOG_COLOR = new T.Color(COURSE_SETTINGS.FOG_COLOR_HEX);
  const SEA_LEVEL = COURSE_SETTINGS.SEA_LEVEL_YARDS;
  const BALL_R = PHYSICS_SETTINGS.BALL_RADIUS_YARDS;
  const X_MIN = COURSE_SETTINGS.WORLD_MIN_X_YARDS;
  const X_MAX = COURSE_SETTINGS.WORLD_MAX_X_YARDS;
  const T_MIN = COURSE_SETTINGS.WORLD_MIN_T_YARDS;

  /* ───────────── Ocean & sky shaders ───────────── */
  const oceanVert = `
    uniform float uTime;
    varying vec3 vWorld;
    varying float vViewDist;
    varying float vWave;
    float waveH(vec2 p){
      return sin(p.x*.055 + uTime*.9)*.26 + sin(p.y*.07 - uTime*.7)*.20 + sin((p.x+p.y)*.11 + uTime*1.25)*.11;
    }
    void main(){
      vec3 p = position;
      float h = waveH(p.xz);
      p.y += h;
      vec4 wp = modelMatrix * vec4(p, 1.0);
      vWorld = wp.xyz; vWave = h;
      vec4 mv = viewMatrix * wp;
      vViewDist = -mv.z;
      gl_Position = projectionMatrix * mv;
    }`;
  const oceanFrag = `
    uniform float uTime;
    uniform vec3 uSunDir;
    uniform vec3 uFogColor;
    varying vec3 vWorld;
    varying float vViewDist;
    varying float vWave;
    float waveH(vec2 p){
      return sin(p.x*.055 + uTime*.9)*.26 + sin(p.y*.07 - uTime*.7)*.20 + sin((p.x+p.y)*.11 + uTime*1.25)*.11;
    }
    void main(){
      float e = 1.1;
      float hl = waveH(vWorld.xz + vec2(-e, 0.0));
      float hr = waveH(vWorld.xz + vec2( e, 0.0));
      float hd = waveH(vWorld.xz + vec2(0.0, -e));
      float hu = waveH(vWorld.xz + vec2(0.0,  e));
      vec3 n = normalize(vec3(hl - hr, 2.0 * e, hd - hu));
      vec3 V = normalize(cameraPosition - vWorld);
      float fres = pow(1.0 - clamp(dot(V, n), 0.0, 1.0), 3.0);
      vec3 deep = vec3(.035, .24, .31);
      vec3 shallow = vec3(.12, .46, .49);
      vec3 col = mix(deep, shallow, clamp(vWave * .9 + .45, 0.0, 1.0));
      col = mix(col, vec3(.56, .73, .79), fres * .62);
      vec3 R = reflect(-uSunDir, n);
      float sd = max(dot(R, V), 0.0);
      col += vec3(1.0, .76, .48) * (pow(sd, 140.0) * 1.5 + pow(sd, 700.0) * 2.0);
      float crest = smoothstep(.47, .60, vWave + .045 * sin(vWorld.x * .37 + uTime * 1.4));
      col = mix(col, vec3(.82, .9, .88), crest * .16);
      col = mix(col, uFogColor, smoothstep(220.0, 1080.0, vViewDist));
      gl_FragColor = vec4(col, 1.0);
    }`;

  const skyVert = `
    varying vec3 vDir;
    void main(){
      vDir = normalize(position);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`;
  const skyFrag = `
    uniform float uTime;
    uniform vec3 uSunDir;
    varying vec3 vDir;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p){
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
    }
    float fbm(vec2 p){
      float v = 0.0, a = .5;
      for(int i = 0; i < 5; i++){ v += a * noise(p); p = p * 2.03 + vec2(13.1, 7.7); a *= .5; }
      return v;
    }
    void main(){
      vec3 d = normalize(vDir);
      float h = d.y;
      float sd = max(dot(d, uSunDir), 0.0);
      vec3 horizon = vec3(.96, .83, .70);
      vec3 mid = vec3(.55, .76, .88);
      vec3 zenith = vec3(.19, .43, .68);
      vec3 col = mix(horizon, mid, smoothstep(0.0, 0.26, h));
      col = mix(col, zenith, smoothstep(0.20, 0.78, h));
      col = mix(col, vec3(.94, .80, .66), pow(sd, 4.0) * .42 * (1.0 - smoothstep(0.0, 0.62, h)));
      col += vec3(1.0, .86, .62) * smoothstep(.9990, .99975, sd) * 1.35;
      col += vec3(1.0, .72, .45) * pow(sd, 120.0) * .55;
      if (h > 0.0) {
        vec2 uv = d.xz / (h + .22) * .55 + vec2(uTime * .004, 0.0);
        float c = fbm(uv * 1.55 + vec2(3.2, 1.4));
        float c2 = fbm(uv * 3.1 + 11.0);
        float cloud = smoothstep(.50, .72, c) * smoothstep(.006, .11, h) * (1.0 - smoothstep(.48, .82, h));
        vec3 cloudCol = mix(vec3(.98, .87, .80), vec3(1.0, .95, .88), smoothstep(.4, .8, c2));
        cloudCol = mix(cloudCol, vec3(1.0, .80, .60), pow(sd, 3.0) * .5);
        col = mix(col, cloudCol, cloud * .72);
      }
      if (h < .0) col = mix(horizon, vec3(.74, .77, .74), smoothstep(0.0, -.22, h));
      gl_FragColor = vec4(col, 1.0);
    }`;

  function createOceanMaterial() {
    return new T.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uSunDir: { value: SUN_DIR.clone() }, uFogColor: { value: FOG_COLOR.clone() } },
      vertexShader: oceanVert, fragmentShader: oceanFrag, toneMapped: false
    });
  }
  function createSky() {
    const mesh = new T.Mesh(new T.SphereGeometry(1700, 40, 24), new T.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uSunDir: { value: SUN_DIR.clone() } },
      vertexShader: skyVert, fragmentShader: skyFrag, side: T.BackSide, depthWrite: false, fog: false, toneMapped: false
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = -10;
    return mesh;
  }

  /* ───────────── Geometry helpers ───────────── */
  function mergeGeometries(list) {
    let vcount = 0; let hasUV = true;
    const src = list.map(g => { const ng = g.index ? g.toNonIndexed() : g; vcount += ng.attributes.position.count; if (!ng.attributes.uv) hasUV = false; return ng; });
    const pos = new Float32Array(vcount * 3), nor = new Float32Array(vcount * 3);
    const uv = hasUV ? new Float32Array(vcount * 2) : null;
    let o = 0;
    src.forEach(g => {
      pos.set(g.attributes.position.array, o * 3);
      nor.set(g.attributes.normal.array, o * 3);
      if (hasUV) uv.set(g.attributes.uv.array, o * 2);
      o += g.attributes.position.count;
    });
    const out = new T.BufferGeometry();
    out.setAttribute('position', new T.BufferAttribute(pos, 3));
    out.setAttribute('normal', new T.BufferAttribute(nor, 3));
    if (hasUV) out.setAttribute('uv', new T.BufferAttribute(uv, 2));
    return out;
  }

  /* ───────────── Hole core (terrain + surfaces + map) ───────────── */
  function buildHole(def, index, windOverride) {
    const rngSeed = (index + 1) * 7919;
    const length = def.yards;
    const gt = length + (def.green.dt || 0);
    const gx = sampleCurve(def.knots, length) + (def.green.dx || 0);
    const g = def.green;
    const wind = { speed: windOverride ? windOverride.speed : def.wind.speed, dir: windOverride ? windOverride.dir : def.wind.dir };
    const wr = wind.dir * Math.PI / 180;
    const windX = wind.speed * Math.sin(wr), windZ = -wind.speed * Math.cos(wr);
    const tMax = length + COURSE_SETTINGS.TERRAIN_BACK_PADDING_YARDS;
    const T_LEN = tMax - T_MIN;
    const centerX = (t) => sampleCurve(def.knots, t);
    const baseElev = (t) => {
      const s = clamp(t / length, 0, 1);
      return lerp(def.teeH, def.greenH, s) + (def.undulation || 0) * Math.sin(Math.PI * s);
    };
    const fwHalf = (t) => {
      if (def.noFairway) return 6.5;
      return clamp(sampleCurve(def.fwKnots, clamp(t, def.fwStart, gt)) * 0.5, 8, 17);
    };
    const greenPlateau = (x, t) => def.greenH + (g.tiltX || 0) * (x - gx) + (g.tiltT || 0) * (t - gt);
    const greenDist = (x, t) => Math.sqrt(Math.pow((x - gx) / g.rx, 2) + Math.pow((t - gt) / g.rt, 2));

    /* Resolve hazards to absolute coordinates */
    const resolve = (h) => {
      const baseT = h.t !== undefined ? h.t : (h.from === 'green' ? gt : 0);
      const t = baseT + (h.dt || 0);
      const baseX = h.from === 'green' ? gx : centerX(t);
      return { ...h, x: baseX + (h.dx || 0), t };
    };
    const bunkers = (def.bunkers || []).map(resolve).map(b => ({ ...b, depth: b.depth || 0.42 }));
    const ponds = (def.ponds || []).map(resolve).map(p => ({ ...p, waterY: baseElev(p.t) - 0.45 }));
    const creeks = (def.creeks || []).map(c => ({ ...c, hw: c.w / 2, waterY: baseElev(c.t) - 0.40 }));
    const creekT = (c, x) => c.t + c.amp * Math.sin(x * c.freq + c.phase);
    const island = def.island ? { ...def.island, teeBack: def.island.teeBack !== undefined ? def.island.teeBack : def.island.backTee, rx: def.island.rx, rt: def.island.rt } : null;

    function heightAt(x, t) {
      const cx = centerX(t);
      const half = fwHalf(t);
      const base = baseElev(t);
      const d = Math.abs(x - cx);
      const flat = 1 - smoothstep(half + 1.5, half + 15, d);
      const seed = index * 1.73 + 0.6;
      const u = x * 0.052 + t * 0.021 + seed * 1.3;
      const v = t * 0.047 - x * 0.018 + seed * 2.1;
      const hill = 1.7 * Math.sin(u) * Math.cos(v) + 0.75 * Math.sin(x * 0.11 - t * 0.07 + seed) + 0.55 * Math.cos(t * 0.09 + x * 0.03 + seed * 0.7);
      const edgeBonus = 2.6 * smoothstep(half + 22, half + 60, d) * (0.55 + 0.45 * Math.sin(t * 0.06 + x * 0.035 + seed));
      let h = base + (1 - flat) * (hill + edgeBonus);

      // Green plateau
      const gd = greenDist(x, t);
      const gm = 1 - smoothstep(0.80, 1.42, gd);
      if (gm > 0) h = lerp(h, greenPlateau(x, t), gm);

      // Tee box
      const td = Math.sqrt(Math.pow(x / 5.2, 2) + Math.pow(t / 8.5, 2));
      const tm = 1 - smoothstep(0.82, 1.45, td);
      if (tm > 0) h = lerp(h, def.teeH, tm);

      // Ponds
      for (let i = 0; i < ponds.length; i++) {
        const p = ponds[i];
        const pd = Math.sqrt(Math.pow((x - p.x) / p.rx, 2) + Math.pow((t - p.t) / p.rt, 2));
        if (pd < 1.24) h -= 1.6 * (1 - smoothstep(0.55, 1.22, pd));
      }
      // Creeks
      for (let i = 0; i < creeks.length; i++) {
        const c = creeks[i];
        const dt = Math.abs(t - creekT(c, x));
        if (dt < c.hw + 4.6) h -= 1.5 * (1 - smoothstep(c.hw * 0.35, c.hw + 4.6, dt));
      }
      // Bunkers
      for (let i = 0; i < bunkers.length; i++) {
        const b = bunkers[i];
        const bd = Math.sqrt(Math.pow((x - b.x) / b.rx, 2) + Math.pow((t - b.t) / b.rt, 2));
        if (bd < 1.4) {
          h -= b.depth * (1 - smoothstep(0.52, 1.07, bd));
          h += 0.13 * Math.exp(-Math.pow((bd - 1.10) / 0.09, 2));
        }
      }

      // Coastline
      if (island) {
        const teeEdge = Math.min(x - island.teeLeft, island.teeRight - x, t - island.teeBack, island.gapStart - t);
        const hTee = lerp(-6.2, h, smoothstep(0, 20, teeEdge));
        const di = Math.sqrt(Math.pow((x - gx) / island.rx, 2) + Math.pow((t - gt) / island.rt, 2));
        const islMask = 1 - smoothstep(0.80, 1.02, di);
        const ring = def.greenH - 0.25
          + 0.55 * Math.sin(x * 0.085 + seed) * Math.cos(t * 0.07 + seed * 1.4) * smoothstep(0.26, 0.7, di)
          + 0.35 * Math.sin((x + t) * 0.05 + seed);
        const hInner = lerp(ring, h, gm);
        const hIsl = lerp(-6.2, hInner, islMask);
        return Math.max(hTee, hIsl);
      }
      const c = def.coast;
      const edgeDist = Math.min(x - c.left, c.right - x, t - c.front, c.back - t);
      return lerp(-6.2, h, smoothstep(0, c.width, edgeDist));
    }

    function waterAt(x, t) {
      for (let i = 0; i < ponds.length; i++) {
        const p = ponds[i];
        const dx = (x - p.x) / p.rx, dt = (t - p.t) / p.rt;
        if (dx * dx + dt * dt <= 1.02) return p.waterY;
      }
      for (let i = 0; i < creeks.length; i++) {
        const c = creeks[i];
        if (Math.abs(t - creekT(c, x)) <= c.hw + 1.55) return c.waterY;
      }
      return null;
    }

    function surfaceAt(x, t) {
      if (heightAt(x, t) < SEA_LEVEL + 0.04) return 'water';
      for (let i = 0; i < ponds.length; i++) {
        const p = ponds[i];
        const dx = (x - p.x) / p.rx, dt = (t - p.t) / p.rt;
        if (dx * dx + dt * dt <= 1.0) return 'water';
      }
      for (let i = 0; i < creeks.length; i++) {
        const c = creeks[i];
        if (Math.abs(t - creekT(c, x)) <= c.hw + 1.35) return 'water';
      }
      const gd = greenDist(x, t);
      if (gd <= 1.0) return 'green';
      for (let i = 0; i < bunkers.length; i++) {
        const b = bunkers[i];
        const bd = Math.sqrt(Math.pow((x - b.x) / b.rx, 2) + Math.pow((t - b.t) / b.rt, 2));
        if (bd <= 0.90) return 'sand';
      }
      const td = Math.sqrt(Math.pow(x / 4.8, 2) + Math.pow(t / 7.8, 2));
      if (td <= 1.0) return 'tee';
      if (!def.noFairway && t >= def.fwStart - 2 && t <= gt && Math.abs(x - centerX(t)) <= fwHalf(t)) return 'fairway';
      if (gd < 1.17) return 'fairway';
      return 'rough';
    }

    const hole = {
      def, index, id: def.id, name: def.name, par: def.par, yards: length, gt, gx,
      teeH: def.teeH, greenH: def.greenH,
      green: { ...g, x: gx, t: gt },
      pinX: gx + (g.pinDx || 0), pinT: gt + (g.pinDt || 0),
      wind: { ...wind, x: windX, z: windZ },
      colorSeed: rngSeed,
      centerX, baseElev, fwHalf, heightAt, surfaceAt, waterAt,
      greenDist, greenPlateau,
      bunkers, ponds, creeks, creekT, island,
      coast: { ...def.coast },
      tMin: T_MIN, tMax, xMin: X_MIN, xMax: X_MAX,
      lighthouseSpec: def.lighthouse || null
    };
    hole.pinY = heightAt(hole.pinX, hole.pinT);
    hole.tee = { x: 0, t: 0, groundY: heightAt(0, 0) };
    hole.mapInfo = { xMin: -86, xMax: 86, tMin: -24, tMax: length + 42 };

    /* ───────── Paint the surface map ───────── */
    const W = 1024, H = 2048;
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    const px = (x) => (x - X_MIN) / (X_MAX - X_MIN) * W;
    const py = (t) => (t - T_MIN) / T_LEN * H;
    const rx = (r) => r / (X_MAX - X_MIN) * W;
    const ry = (r) => r / T_LEN * H;
    const rng = mulberry32(rngSeed);

    // 1 — rough base
    ctx.fillStyle = '#5e843e'; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 110; i++) {
      const x = lerp(X_MIN, X_MAX, rng()), t = lerp(T_MIN, tMax, rng());
      ctx.fillStyle = rng() < 0.5 ? 'rgba(45,82,36,.13)' : 'rgba(148,160,82,.11)';
      ctx.beginPath(); ctx.ellipse(px(x), py(t), rx(8 + rng() * 34), ry(8 + rng() * 34), rng() * 3, 0, TAU); ctx.fill();
    }
    for (let i = 0; i < 3400; i++) {
      const x = lerp(X_MIN, X_MAX, rng()), t = lerp(T_MIN, tMax, rng());
      const r = rng();
      ctx.fillStyle = r < 0.5 ? 'rgba(38,74,33,.22)' : (r < 0.8 ? 'rgba(168,173,95,.25)' : 'rgba(96,130,62,.3)');
      const s = 1 + rng() * 2.2;
      ctx.fillRect(px(x), py(t), s, s * 1.6);
    }

    // 2 — fairway surrounds + fairway with mowing stripes
    function traceFairway(extra) {
      ctx.beginPath();
      let first = true;
      for (let t = def.fwStart - 2; t <= gt; t += 3) {
        const x = centerX(t) - (fwHalf(t) + extra);
        if (first) { ctx.moveTo(px(x), py(t)); first = false; } else ctx.lineTo(px(x), py(t));
      }
      for (let t = gt; t >= def.fwStart - 2; t -= 3) ctx.lineTo(px(centerX(t) + fwHalf(t) + extra), py(t));
      ctx.closePath();
    }
    if (!def.noFairway) {
      traceFairway(5.2); ctx.fillStyle = '#6d9345'; ctx.fill();
      traceFairway(0); ctx.fillStyle = '#8aac50'; ctx.fill();
      ctx.save(); traceFairway(0); ctx.clip();
      for (let t = T_MIN, k = 0; t < tMax; t += 7.5, k++) {
        ctx.fillStyle = k % 2 ? 'rgba(166,192,98,.38)' : 'rgba(97,133,60,.24)';
        ctx.fillRect(0, py(t), W, py(t + 7.5) - py(t));
      }
      // subtle longitudinal grain
      for (let i = 0; i < 260; i++) {
        const t = lerp(def.fwStart, gt, rng()); const cx = centerX(t); const hw = fwHalf(t);
        const x = cx + (rng() * 2 - 1) * hw;
        ctx.fillStyle = rng() < 0.5 ? 'rgba(60,100,45,.12)' : 'rgba(210,222,150,.13)';
        ctx.fillRect(px(x), py(t), 2 + rng() * 3, ry(1.5 + rng() * 5));
      }
      ctx.restore();
    }

    // 3 — cart path (not on the island or par 3s)
    if (!def.noFairway && !def.island) {
      ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const pathPts = [];
      const endT = gt - g.rt * 1.7;
      for (let t = 12; t <= endT; t += 5) {
        pathPts.push([centerX(t) + fwHalf(t) + 6.2 + 1.4 * Math.sin(t * 0.028 + index), t]);
      }
      const trace = () => { ctx.beginPath(); pathPts.forEach((p, i) => i ? ctx.lineTo(px(p[0]), py(p[1])) : ctx.moveTo(px(p[0]), py(p[1]))); };
      trace(); ctx.strokeStyle = 'rgba(92,86,58,.35)'; ctx.lineWidth = rx(4.4); ctx.stroke();
      trace(); ctx.strokeStyle = '#cdbb97'; ctx.lineWidth = rx(3.2); ctx.stroke();
      trace(); ctx.strokeStyle = 'rgba(244,233,205,.35)'; ctx.lineWidth = rx(1.7); ctx.stroke();
      ctx.restore();
    }

    // 4 — ponds & creeks (banks painted into the terrain; 3D water sits above)
    ponds.forEach((p) => {
      ctx.fillStyle = '#6d7745';
      ctx.beginPath(); ctx.ellipse(px(p.x), py(p.t), rx(p.rx + 2.6), ry(p.rt + 2.6), 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#2c8596';
      ctx.beginPath(); ctx.ellipse(px(p.x), py(p.t), rx(p.rx + 1.1), ry(p.rt + 1.1), 0, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(110,190,195,.28)';
      ctx.beginPath(); ctx.ellipse(px(p.x), py(p.t), rx(p.rx * 0.62), ry(p.rt * 0.62), 0, 0, TAU); ctx.fill();
    });
    creeks.forEach((c) => {
      const cx0 = Math.max(X_MIN + 2, centerX(c.t) - 60), cx1 = Math.min(X_MAX - 2, centerX(c.t) + 60);
      const band = (half) => {
        ctx.beginPath(); let first = true;
        for (let x = cx0; x <= cx1; x += 3) { const X = px(x), Y = py(creekT(c, x) - half); first ? ctx.moveTo(X, Y) : ctx.lineTo(X, Y); first = false; }
        for (let x = cx1; x >= cx0; x -= 3) ctx.lineTo(px(x), py(creekT(c, x) + half));
        ctx.closePath();
      };
      band(c.hw + 3.4); ctx.fillStyle = '#6c7846'; ctx.fill();
      band(c.hw + 1.3); ctx.fillStyle = '#2c8596'; ctx.fill();
      band(c.hw * 0.5); ctx.fillStyle = 'rgba(112,190,194,.28)'; ctx.fill();
    });

    // 5 — green complex
    ctx.fillStyle = '#7aa044';
    ctx.beginPath(); ctx.ellipse(px(gx), py(gt), rx(g.rx * 1.24), ry(g.rt * 1.27), 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#70983f';
    ctx.beginPath(); ctx.ellipse(px(gx), py(gt), rx(g.rx * 1.10), ry(g.rt * 1.12), 0, 0, TAU); ctx.fill();
    ctx.save();
    ctx.beginPath(); ctx.ellipse(px(gx), py(gt), rx(g.rx), ry(g.rt), 0, 0, TAU); ctx.clip();
    ctx.fillStyle = '#a2c25c'; ctx.fillRect(0, 0, W, H);
    for (let t = gt - g.rt - 2, k = 0; t < gt + g.rt + 2; t += 3.1, k++) {
      ctx.fillStyle = k % 2 ? 'rgba(190,213,112,.36)' : 'rgba(125,163,74,.22)';
      ctx.fillRect(0, py(t), W, py(t + 3.1) - py(t));
    }
    const gr = ctx.createRadialGradient(px(gx + 2), py(gt - 1), rx(1), px(gx), py(gt), rx(g.rx * 1.1));
    gr.addColorStop(0, 'rgba(225,238,160,.22)'); gr.addColorStop(0.7, 'rgba(180,205,105,0)'); gr.addColorStop(1, 'rgba(50,88,36,.24)');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
    ctx.restore();
    ctx.strokeStyle = 'rgba(45,78,34,.34)'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.ellipse(px(gx), py(gt), rx(g.rx), ry(g.rt), 0, 0, TAU); ctx.stroke();

    // 6 — tee box
    const tg = ctx.createLinearGradient(0, py(-8), 0, py(8));
    tg.addColorStop(0, '#7fa046'); tg.addColorStop(1, '#92b256');
    ctx.fillStyle = '#7a9d44';
    ctx.beginPath(); ctx.ellipse(px(0), py(0), rx(6.2), ry(9.2), 0, 0, TAU); ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.ellipse(px(0), py(0), rx(4.7), ry(7.2), 0, 0, TAU); ctx.clip();
    ctx.fillStyle = tg; ctx.fillRect(0, 0, W, H);
    for (let t = -8, k = 0; t < 8; t += 4, k++) { if (k % 2) { ctx.fillStyle = 'rgba(190,210,120,.28)'; ctx.fillRect(0, py(t), W, py(t + 4) - py(t)); } }
    ctx.restore();

    // 7 — bunkers (organic blobs with a sandy rim)
    bunkers.forEach((b, bi) => {
      const blob = (scale) => {
        ctx.beginPath();
        for (let i = 0; i <= 30; i++) {
          const a = i / 30 * TAU;
          const wob = 1 + 0.09 * Math.sin(a * 3 + bi * 1.7) + 0.055 * Math.sin(a * 5 + bi * 2.3);
          const x = b.x + Math.cos(a) * b.rx * scale * wob, t = b.t + Math.sin(a) * b.rt * scale * wob;
          i ? ctx.lineTo(px(x), py(t)) : ctx.moveTo(px(x), py(t));
        }
        ctx.closePath();
      };
      blob(1.14); ctx.fillStyle = '#b3a076'; ctx.fill();
      blob(1.0); ctx.fillStyle = '#ecd8ad'; ctx.fill();
      ctx.save(); blob(1.0); ctx.clip();
      const grad = ctx.createRadialGradient(px(b.x - b.rx * 0.2), py(b.t - b.rt * 0.15), rx(b.rx * 0.1), px(b.x), py(b.t), rx(b.rx * 1.15));
      grad.addColorStop(0, 'rgba(250,238,206,.75)'); grad.addColorStop(0.65, 'rgba(236,216,173,.1)'); grad.addColorStop(1, 'rgba(150,124,82,.35)');
      ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(130,105,68,.13)'; ctx.lineWidth = 1.4;
      for (let k = 0; k < 6; k++) {
        ctx.beginPath();
        ctx.ellipse(px(b.x + (rng() - 0.5) * b.rx * 0.5), py(b.t + (rng() - 0.5) * b.rt * 0.4), rx(b.rx * (0.45 + rng() * 0.4)), ry(b.rt * (0.35 + rng() * 0.35)), rng() * 0.8 - 0.4, 0.2, 2.2);
        ctx.stroke();
      }
      ctx.restore();
    });

    // 8 — wildflowers & heather near greens and tees
    if (def.flowers) {
      const palettes = ['#fff5de', '#ffd979', '#f3a6a0', '#f7e9c0'];
      for (let i = 0; i < def.flowers / 3; i++) {
        const aroundGreen = rng() < 0.62;
        const x = aroundGreen ? gx + (rng() - 0.5) * 62 : (rng() - 0.5) * 52;
        const t = aroundGreen ? gt + (rng() - 0.5) * 48 : lerp(-26, 28, rng());
        if (surfaceAt(x, t) !== 'rough' || heightAt(x, t) < SEA_LEVEL + 0.4) continue;
        ctx.fillStyle = palettes[Math.floor(rng() * palettes.length)];
        ctx.globalAlpha = 0.72 + rng() * 0.25;
        for (let k = 0; k < 3; k++) {
          ctx.beginPath(); ctx.arc(px(x + (rng() - 0.5) * 2.4), py(t + (rng() - 0.5) * 2.4), 1.7 + rng() * 1.7, 0, TAU); ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }

    /* ───────── Terrain mesh ───────── */
    const nx = 132, nt = Math.min(440, Math.round(T_LEN / 1.72));
    const pos = new Float32Array((nx + 1) * (nt + 1) * 3);
    const uvs = new Float32Array((nx + 1) * (nt + 1) * 2);
    let vi = 0, ui = 0;
    for (let j = 0; j <= nt; j++) {
      const t = T_MIN + T_LEN * j / nt;
      for (let i = 0; i <= nx; i++) {
        const x = X_MIN + (X_MAX - X_MIN) * i / nx;
        pos[vi++] = x; pos[vi++] = heightAt(x, t); pos[vi++] = -t;
        uvs[ui++] = i / nx; uvs[ui++] = j / nt;
      }
    }
    const idx = new Uint32Array(nx * nt * 6); let ii = 0;
    for (let j = 0; j < nt; j++) for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      idx[ii++] = a; idx[ii++] = b; idx[ii++] = c; idx[ii++] = b; idx[ii++] = d; idx[ii++] = c;
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new T.BufferAttribute(uvs, 2));
    geo.setIndex(new T.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    const tex = new T.CanvasTexture(canvas);
    tex.flipY = false; tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 8;
    tex.wrapS = tex.wrapT = T.ClampToEdgeWrapping;
    tex.minFilter = T.LinearMipmapLinearFilter; tex.magFilter = T.LinearFilter;
    const normalTex = window.GolfTextures.get('turfNormal');
    const terrainMat = new T.MeshStandardMaterial({ map: tex, normalMap: normalTex, normalScale: new T.Vector2(0.55, 0.55), roughness: 0.94, metalness: 0.0 });
    const terrain = new T.Mesh(geo, terrainMat);
    terrain.receiveShadow = true;
    hole.terrain = terrain; hole.mapCanvas = canvas; hole.mapInfo = hole.mapInfo;

    const group = new T.Group(); group.name = 'hole-' + def.id;
    hole.group = group;
    hole.disposables = [geo, tex, terrainMat];
    group.add(terrain);

    /* ───────── Ocean, ponds, creeks ───────── */
    const oceanMat = createOceanMaterial();
    const oceanGeo = new T.PlaneGeometry(2800, 2800, 110, 110); oceanGeo.rotateX(-Math.PI / 2);
    const ocean = new T.Mesh(oceanGeo, oceanMat);
    ocean.position.set(0, SEA_LEVEL, -length / 2 - 40);
    ocean.renderOrder = -1;
    group.add(ocean);
    hole.ocean = ocean; hole.disposables.push(oceanGeo, oceanMat);

    const pondMat = new T.MeshPhysicalMaterial({ color: 0x258697, roughness: 0.08, metalness: 0.12, clearcoat: 1, clearcoatRoughness: 0.06, transparent: true, opacity: 0.94 });
    const pondGeo = new T.CircleGeometry(1, 44); pondGeo.rotateX(-Math.PI / 2);
    hole.disposables.push(pondMat, pondGeo);
    hole.pondMeshes = [];
    ponds.forEach((p) => {
      const m = new T.Mesh(pondGeo, pondMat);
      m.scale.set(p.rx * 1.0, 1, p.rt * 1.0); m.position.set(p.x, p.waterY, -p.t);
      m.receiveShadow = true; group.add(m); hole.pondMeshes.push(m);
    });
    creeks.forEach((c) => {
      const cg = new T.BufferGeometry();
      const xs = [], north = [], south = [];
      const cx0 = Math.max(X_MIN + 4, centerX(c.t) - 58), cx1 = Math.min(X_MAX - 4, centerX(c.t) + 58), segs = 72;
      for (let i = 0; i <= segs; i++) {
        const x = lerp(cx0, cx1, i / segs), tc = creekT(c, x), half = c.hw + 1.42;
        xs.push(x); north.push(tc - half); south.push(tc + half);
      }
      const p = [], uv = [], ind = [];
      for (let i = 0; i <= segs; i++) {
        p.push(xs[i], c.waterY, -north[i], xs[i], c.waterY, -south[i]);
        uv.push(i / segs, 0, i / segs, 1);
        if (i < segs) { const a = i * 2; ind.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
      cg.setAttribute('position', new T.Float32BufferAttribute(p, 3));
      cg.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
      cg.setIndex(ind); cg.computeVertexNormals();
      const cm = new T.Mesh(cg, pondMat); group.add(cm);
      hole.disposables.push(cg);
    });

    /* ───────── Scenery helpers ───────── */
    const rngS = mulberry32(rngSeed + 101);
    const isln = (val, lo, hi) => val >= lo && val <= hi;
    function pathXAt(t) { return centerX(t) + fwHalf(t) + 6.2 + 1.4 * Math.sin(t * 0.028 + index); }
    function onCartPath(x, t, pad) {
      if (def.noFairway || def.island) return false;
      const endT = gt - g.rt * 1.7;
      return t > 10 && t < endT + 2 && Math.abs(x - pathXAt(t)) < (pad || 2.2);
    }
    function freeSpot(x, t, o) {
      o = o || {};
      const h = heightAt(x, t);
      if (h < SEA_LEVEL + (o.sea !== undefined ? o.sea : 0.7)) return false;
      if (!def.noFairway && t >= def.fwStart - 2 && t <= gt && Math.abs(x - centerX(t)) < fwHalf(t) + (o.fw !== undefined ? o.fw : 7)) return false;
      if (greenDist(x, t) < (o.green !== undefined ? o.green : 1.36)) return false;
      const ts = o.tee !== undefined ? o.tee : 1.7;
      if (Math.sqrt(Math.pow(x / 5.2, 2) + Math.pow(t / 8.5, 2)) < ts) return false;
      if (o.cameraClear && t > -24 && t < 6 && Math.abs(x) < 10.5) return false;
      if (onCartPath(x, t, o.pathPad !== undefined ? o.pathPad : 2.4)) return false;
      for (let i = 0; i < bunkers.length; i++) {
        const b = bunkers[i], padB = o.bunkerPad !== undefined ? o.bunkerPad : 3;
        const bx = (x - b.x) / (b.rx + padB), bt = (t - b.t) / (b.rt + padB);
        if (bx * bx + bt * bt < 1) return false;
      }
      for (let i = 0; i < ponds.length; i++) {
        const p = ponds[i], padP = o.pondPad !== undefined ? o.pondPad : 4;
        const px_ = (x - p.x) / (p.rx + padP), pt_ = (t - p.t) / (p.rt + padP);
        if (px_ * px_ + pt_ * pt_ < 1) return false;
      }
      for (let i = 0; i < creeks.length; i++) {
        const c = creeks[i], padC = o.creekPad !== undefined ? o.creekPad : 5;
        if (Math.abs(t - creekT(c, x)) < c.hw + padC) return false;
      }
      const ls = hole.lighthouseSpec;
      if (ls) {
        if (Math.hypot(x - ls.x, t - ls.t) < (o.lighthousePad !== undefined ? o.lighthousePad : 11)) return false;
      }
      return true;
    }

    /* ───────── Trees (instanced pines & cypress) ───────── */
    const treeList = [];
    const tc = def.trees;
    if (tc && tc.count) {
      const maxTries = tc.count * 34;
      for (let tries = 0; tries < maxTries && treeList.length < tc.count; tries++) {
        const t = lerp(tc.tMin, tc.tMax, rngS());
        const cx = centerX(t), half = fwHalf(clamp(t, def.fwStart, gt));
        const side = rngS() < 0.5 ? -1 : 1;
        let x;
        if (rngS() < (tc.nearProb !== undefined ? tc.nearProb : 0.55)) {
          x = cx + side * (half + (tc.minD || 8) + Math.pow(rngS(), 1.5) * 34);
          if (tc.rightBias && side > 0) x += 4;
        } else {
          x = lerp(tc.xMin, tc.xMax, rngS());
        }
        x = clamp(x, tc.xMin, tc.xMax);
        if (!freeSpot(x, t, { fw: tc.minD || 8, green: 1.36, tee: 1.9, cameraClear: true, bunkerPad: 3, pondPad: 4.5, creekPad: 5.5, pathPad: 2.8, sea: 0.75 })) continue;
        let crowded = false;
        for (let k = 0; k < treeList.length; k++) {
          const tr = treeList[k];
          if (Math.abs(tr.t - t) < 2.3 && Math.abs(tr.x - x) < 2.3) { crowded = true; break; }
        }
        if (crowded) continue;
        treeList.push({
          x, t, y: heightAt(x, t) - 0.12,
          type: rngS() < (tc.cypress || 0) ? 'cypress' : 'pine',
          scale: lerp(0.82, 1.28, rngS()), rot: rngS() * TAU, tint: rngS()
        });
      }
    }

    const trunkGeo = new T.CylinderGeometry(0.25, 0.38, 2.9, 6); trunkGeo.translate(0, 1.45, 0);
    const pineParts = [
      new T.ConeGeometry(1.92, 3.3, 7).translate(0, 3.7, 0),
      new T.ConeGeometry(1.48, 2.8, 7).translate(0, 5.5, 0).rotateY(0.45),
      new T.ConeGeometry(0.98, 2.5, 7).translate(0, 7.2, 0)
    ];
    const pineGeo = mergeGeometries(pineParts); pineParts.forEach(g => g.dispose());
    const cypParts = [
      new T.ConeGeometry(1.36, 6.4, 7).translate(0, 5.15, 0),
      new T.ConeGeometry(0.84, 3.6, 7).translate(0, 7.85, 0).rotateY(0.5)
    ];
    const cypGeo = mergeGeometries(cypParts); cypParts.forEach(g => g.dispose());

    const treeDummy = new T.Object3D(), treeColor = new T.Color();
    function addTreeInstances(list, canopyGeo, palette, canopyName) {
      if (!list.length) return null;
      const canopyMat = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.87, metalness: 0, flatShading: true });
      const trunkMat = new T.MeshStandardMaterial({ color: 0x6b5238, roughness: 0.93 });
      const canopy = new T.InstancedMesh(canopyGeo, canopyMat, list.length);
      const trunks = new T.InstancedMesh(trunkGeo, trunkMat, list.length);
      canopy.name = canopyName || 'canopy';
      list.forEach((tr, i) => {
        treeDummy.position.set(tr.x, tr.y, -tr.t);
        treeDummy.rotation.set(0, tr.rot, 0);
        const sy = tr.scale * (0.88 + tr.tint * 0.3);
        treeDummy.scale.set(tr.scale, sy, tr.scale);
        treeDummy.updateMatrix();
        canopy.setMatrixAt(i, treeDummy.matrix); trunks.setMatrixAt(i, treeDummy.matrix);
        treeColor.setHex(palette[Math.floor(rngS() * palette.length)]);
        treeColor.offsetHSL((tr.tint - 0.5) * 0.03, 0, (tr.tint - 0.5) * 0.07);
        canopy.setColorAt(i, treeColor);
      });
      canopy.instanceMatrix.needsUpdate = true; trunks.instanceMatrix.needsUpdate = true;
      if (canopy.instanceColor) canopy.instanceColor.needsUpdate = true;
      canopy.castShadow = true; trunks.castShadow = true; trunks.receiveShadow = true;
      group.add(trunks, canopy);
      hole.disposables.push(canopyMat, trunkMat);
      return { canopy, trunks };
    }
    addTreeInstances(treeList.filter(t => t.type === 'pine'), pineGeo, [0x35613f, 0x3f6f45, 0x2b5637, 0x4c7a46, 0x56804a]);
    addTreeInstances(treeList.filter(t => t.type === 'cypress'), cypGeo, [0x234a32, 0x2d5839, 0x1e4430, 0x356141]);
    if (!treeList.some(t => t.type === 'pine')) pineGeo.dispose();
    if (!treeList.some(t => t.type === 'cypress')) cypGeo.dispose();
    trunkGeo.dispose();
    hole.trees = treeList.map(tr => ({ x: tr.x, t: tr.t, y: tr.y, scale: tr.scale, type: tr.type }));

    /* ───────── Dune grass tufts ───────── */
    const gc = def.grass;
    const tuftList = [];
    if (gc && gc.count) {
      const bladeOffsets = [[-0.28, 0.38, 0.06, -0.22], [0.24, 0.5, -0.08, 0.2], [0.03, 0.44, 0.25, 0.05], [-0.08, 0.34, -0.25, -0.1], [0.3, 0.3, 0.2, 0.32]];
      const tuftParts = bladeOffsets.map((b, k) => {
        const c = new T.ConeGeometry(0.105, 0.82 + (k % 3) * 0.1, 4);
        c.translate(b[0], (0.82 + (k % 3) * 0.1) * 0.45, b[2]);
        c.rotateZ(b[3]); c.rotateX((k - 2) * 0.07);
        return c;
      });
      const tuftGeo = mergeGeometries(tuftParts); tuftParts.forEach(g => g.dispose());
      const tuftMat = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true });
      const maxTries = gc.count * 16;
      for (let tries = 0; tries < maxTries && tuftList.length < gc.count; tries++) {
        const t = lerp(gc.tMin, gc.tMax, rngS());
        const cx = centerX(t), half = fwHalf(clamp(t, def.fwStart, gt));
        const side = rngS() < 0.6 ? -1 : 1;
        let x = rngS() < 0.68 ? cx + side * (half + 1.4 + Math.pow(rngS(), 1.4) * 32) : lerp(gc.xMin, gc.xMax, rngS());
        x = clamp(x, gc.xMin, gc.xMax);
        if (!freeSpot(x, t, { fw: 1.3, green: 1.075, tee: 1.06, cameraClear: false, bunkerPad: 0.6, pondPad: 1.3, creekPad: 2.2, pathPad: 2.0, sea: 0.45, lighthousePad: 4 })) continue;
        tuftList.push({ x, t, y: heightAt(x, t) + 0.02, scale: lerp(0.72, 1.42, rngS()), rot: rngS() * TAU, tint: rngS() });
      }
      if (tuftList.length) {
        const tufts = new T.InstancedMesh(tuftGeo, tuftMat, tuftList.length);
        const pal = [0xb8a65d, 0x9c9a53, 0xc8b46c, 0x87964e, 0xa7a25a];
        const dum = new T.Object3D(), col = new T.Color();
        tuftList.forEach((tu, i) => {
          dum.position.set(tu.x, tu.y, -tu.t); dum.rotation.set(0, tu.rot, 0); dum.scale.set(tu.scale, tu.scale * (0.8 + tu.tint * 0.5), tu.scale); dum.updateMatrix();
          tufts.setMatrixAt(i, dum.matrix);
          col.setHex(pal[Math.floor(tu.tint * pal.length) % pal.length]); col.offsetHSL(0.01, 0, (tu.tint - 0.5) * 0.08);
          tufts.setColorAt(i, col);
        });
        tufts.instanceMatrix.needsUpdate = true; if (tufts.instanceColor) tufts.instanceColor.needsUpdate = true;
        tufts.receiveShadow = true;
        group.add(tufts); hole.disposables.push(tuftGeo, tuftMat);
      } else { tuftGeo.dispose(); tuftMat.dispose(); }
    }

    /* ───────── Wildflowers ───────── */
    if (def.flowers) {
      const flowerPts = [];
      const maxTries = def.flowers * 22;
      for (let tries = 0; tries < maxTries && flowerPts.length < def.flowers; tries++) {
        const aroundGreen = rngS() < 0.64;
        const x = aroundGreen ? gx + (rngS() - 0.5) * 66 : (rngS() - 0.5) * 56;
        const t = aroundGreen ? gt + (rngS() - 0.5) * 50 : lerp(-28, 28, rngS());
        if (!freeSpot(x, t, { fw: 1.5, green: 1.12, tee: 1.2, bunkerPad: 0.8, pondPad: 1.6, creekPad: 2.8, pathPad: 2.3, sea: 0.45, lighthousePad: 5 })) continue;
        const cluster = 2 + Math.floor(rngS() * 3);
        for (let k = 0; k < cluster && flowerPts.length < def.flowers; k++) {
          const fx = x + (rngS() - 0.5) * 2.6, ft = t + (rngS() - 0.5) * 2.6;
          if (!freeSpot(fx, ft, { fw: 1.2, green: 1.08, tee: 1.1, bunkerPad: 0.5, pondPad: 1.2, creekPad: 2.2, pathPad: 2.0, sea: 0.4, lighthousePad: 4 })) continue;
          flowerPts.push({ x: fx, t: ft, y: heightAt(fx, ft), scale: lerp(0.75, 1.35, rngS()), rot: rngS() * TAU, color: Math.floor(rngS() * 4) });
        }
      }
      if (flowerPts.length) {
        const fGeo = new T.SphereGeometry(0.13, 6, 4); fGeo.translate(0, 0.3, 0);
        const fMat = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, flatShading: true });
        const flowers = new T.InstancedMesh(fGeo, fMat, flowerPts.length);
        const pal = [0xfff2dc, 0xffd36e, 0xf29d96, 0xf2b5d0];
        const dum = new T.Object3D(), col = new T.Color();
        flowerPts.forEach((fl, i) => {
          dum.position.set(fl.x, fl.y, -fl.t); dum.rotation.set(0, fl.rot, 0); dum.scale.setScalar(fl.scale); dum.updateMatrix();
          flowers.setMatrixAt(i, dum.matrix); col.setHex(pal[fl.color]); flowers.setColorAt(i, col);
        });
        flowers.instanceMatrix.needsUpdate = true; if (flowers.instanceColor) flowers.instanceColor.needsUpdate = true;
        group.add(flowers); hole.disposables.push(fGeo, fMat);
      }
    }

    /* ───────── Rocks & shoreline boulders ───────── */
    const rockList = [];
    if (island) {
      for (let i = 0; i < 30; i++) {
        const a = rngS() * TAU, f = 1.0 + rngS() * 0.085;
        const x = gx + Math.cos(a) * island.rx * f + (rngS() - 0.5) * 3;
        const t = gt + Math.sin(a) * island.rt * f + (rngS() - 0.5) * 3;
        rockList.push({ x, t, y: SEA_LEVEL + 0.15 + rngS() * 0.3, sx: 1.2 + rngS() * 2.1, sy: 0.7 + rngS() * 1.3, sz: 1.2 + rngS() * 2.1, rot: rngS() * TAU, tilt: (rngS() - 0.5) * 0.5, tint: rngS() });
      }
    } else if (def.rocks) {
      for (let tries = 0; tries < 900 && rockList.length < 30; tries++) {
        const t = lerp(def.coast.front + 6, def.coast.back - 6, rngS());
        const x = lerp(def.coast.left + 5, def.coast.right - 5, rngS());
        if (island) continue;
        const h = heightAt(x, t);
        if (h < SEA_LEVEL - 0.25 || h > SEA_LEVEL + 0.85) continue;
        const cx = centerX(t), half = fwHalf(clamp(t, def.fwStart, gt));
        if (t > def.fwStart - 4 && t < gt + g.rt && Math.abs(x - cx) < half + 4) continue;
        if (Math.hypot(x, t) < 12) continue;
        rockList.push({ x, t, y: h - 0.15, sx: 0.8 + rngS() * 1.7, sy: 0.55 + rngS() * 1.15, sz: 0.8 + rngS() * 1.7, rot: rngS() * TAU, tilt: (rngS() - 0.5) * 0.4, tint: rngS() });
      }
      // a few boulders in the rough as strategy landmarks
      for (let tries = 0; tries < 160 && rockList.length < 37; tries++) {
        const t = lerp(40, Math.max(60, gt - 12), rngS());
        const cx = centerX(t), side = rngS() < 0.5 ? -1 : 1;
        const x = cx + side * (fwHalf(clamp(t, def.fwStart, gt)) + 5 + rngS() * 18);
        if (!freeSpot(x, t, { fw: 3.5, green: 1.32, tee: 1.8, bunkerPad: 1.8, pondPad: 2.4, creekPad: 3, pathPad: 3.4, sea: 0.8, cameraClear: true })) continue;
        rockList.push({ x, t, y: heightAt(x, t) - 0.12, sx: 0.55 + rngS() * 0.75, sy: 0.45 + rngS() * 0.6, sz: 0.55 + rngS() * 0.75, rot: rngS() * TAU, tilt: (rngS() - 0.5) * 0.35, tint: rngS() });
      }
    }
    const lsSpec = hole.lighthouseSpec;
    if (lsSpec && lsSpec.water) {
      for (let i = 0; i < 16; i++) {
        const a = rngS() * TAU, r = 2.2 + rngS() * 5.8;
        rockList.push({ x: lsSpec.x + Math.cos(a) * r, t: lsSpec.t + Math.sin(a) * r, y: SEA_LEVEL + 0.3 + rngS() * 0.9, sx: 1.3 + rngS() * 2.0, sy: 1.0 + rngS() * 1.5, sz: 1.3 + rngS() * 2.0, rot: rngS() * TAU, tilt: (rngS() - 0.5) * 0.5, tint: rngS() });
      }
    } else if (lsSpec) {
      const gy = heightAt(lsSpec.x, lsSpec.t);
      for (let i = 0; i < 8; i++) {
        const a = rngS() * TAU, r = 3.4 + rngS() * 3.2;
        const x = lsSpec.x + Math.cos(a) * r, t = lsSpec.t + Math.sin(a) * r;
        rockList.push({ x, t, y: heightAt(x, t) - 0.2, sx: 1.0 + rngS() * 1.2, sy: 0.7 + rngS() * 0.9, sz: 1.0 + rngS() * 1.2, rot: rngS() * TAU, tilt: (rngS() - 0.5) * 0.4, tint: rngS() });
      }
    }
    if (rockList.length) {
      const rockGeo = new T.DodecahedronGeometry(1, 0);
      const rockMat = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, flatShading: true });
      const rocks = new T.InstancedMesh(rockGeo, rockMat, rockList.length);
      const pal = [0x8d887a, 0x77766b, 0x9b9282, 0x6c6c63, 0xa39883];
      const dum = new T.Object3D(), col = new T.Color();
      rockList.forEach((r, i) => {
        dum.position.set(r.x, r.y, -r.t); dum.rotation.set(r.tilt, r.rot, r.tilt * 0.6); dum.scale.set(r.sx, r.sy, r.sz); dum.updateMatrix();
        rocks.setMatrixAt(i, dum.matrix); col.setHex(pal[Math.floor(r.tint * pal.length) % pal.length]); rocks.setColorAt(i, col);
      });
      rocks.instanceMatrix.needsUpdate = true; if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
      rocks.castShadow = true; rocks.receiveShadow = true;
      group.add(rocks); hole.disposables.push(rockGeo, rockMat);
    }

    /* ───────── Tee markers, signboard & bag ───────── */
    const markerGeo = new T.SphereGeometry(0.17, 12, 8);
    const markerMatA = new T.MeshStandardMaterial({ color: 0xf5efe0, roughness: 0.55 });
    const markerMatB = new T.MeshStandardMaterial({ color: 0xef7f5d, roughness: 0.55 });
    [-1, 1].forEach((side) => {
      const m = new T.Mesh(markerGeo, side < 0 ? markerMatA : markerMatB);
      m.position.set(side * 2.1, heightAt(side * 2.1, 1.1) + 0.15, -1.1);
      m.castShadow = true; group.add(m);
    });
    hole.disposables.push(markerGeo, markerMatA, markerMatB);

    (function addSignAndBag() {
      const sx = 7.1, st = 3.4, gy = heightAt(sx, st);
      const sign = new T.Group(); sign.position.set(sx, gy, -st); sign.rotation.y = -0.3;
      const wood = new T.MeshStandardMaterial({ color: 0x473a2c, roughness: 0.9 });
      const postGeo = new T.BoxGeometry(0.16, 2.95, 0.16);
      [-1.15, 1.15].forEach((dx) => { const p = new T.Mesh(postGeo, wood); p.position.set(dx, 1.47, -0.02); p.castShadow = true; sign.add(p); });
      const board = new T.Mesh(new T.BoxGeometry(3.2, 1.85, 0.12), wood); board.position.set(0, 2.15, 0); board.castShadow = true; sign.add(board);

      // The printed panel is a PNG in assets/textures/sign-panel.png; only the
      // hole-specific lettering is painted here so every layout gets its own sign.
      const panelTex = window.GolfTextures.get('signPanel');
      const faceGeo = new T.PlaneGeometry(3.1, 1.74);
      const panelMat = new T.MeshStandardMaterial({ map: panelTex, roughness: 0.72, emissive: 0xffffff, emissiveMap: panelTex, emissiveIntensity: 0.42 });
      const face = new T.Mesh(faceGeo, panelMat); face.position.set(0, 2.15, 0.067); sign.add(face);

      const c = document.createElement('canvas'); c.width = 640; c.height = 360; const cx2 = c.getContext('2d');
      cx2.textBaseline = 'alphabetic';
      cx2.fillStyle = '#f0bb68'; cx2.font = '400 168px "Instrument Serif", Georgia, serif'; cx2.fillText(String(def.id).padStart(2, '0'), 34, 232);
      cx2.fillStyle = 'rgba(245,239,224,.62)'; cx2.font = '800 23px Manrope, sans-serif'; cx2.fillText('PAR ' + def.par, 266, 106);
      const nameSize = def.name.length > 11 ? 48 : 56; cx2.fillStyle = '#f5efe0'; cx2.font = '400 ' + nameSize + 'px "Instrument Serif", Georgia, serif'; cx2.fillText(def.name, 264, 186);
      cx2.fillStyle = '#f0bb68'; cx2.font = '800 24px Manrope, sans-serif'; cx2.fillText(def.yards + ' YARDS', 266, 236);
      const bt = new T.CanvasTexture(c); bt.colorSpace = T.SRGBColorSpace; bt.anisotropy = 8;
      const textMat = new T.MeshStandardMaterial({ map: bt, transparent: true, depthWrite: false, roughness: 0.72, emissive: 0xffffff, emissiveMap: bt, emissiveIntensity: 0.42 });
      const label = new T.Mesh(faceGeo, textMat); label.position.set(0, 2.15, 0.072); label.renderOrder = 1; sign.add(label);
      group.add(sign); hole.disposables.push(wood, postGeo, panelMat, faceGeo, textMat, bt, board.geometry);

      // small golf bag beside the sign
      const bag = new T.Group(); bag.position.set(sx - 1.9, heightAt(sx - 1.9, st + 1.0), -(st + 1.0)); bag.rotation.y = 0.5; bag.rotation.z = -0.1;
      const bagMat = new T.MeshStandardMaterial({ color: 0x19493c, roughness: 0.82 });
      const strapMat = new T.MeshStandardMaterial({ color: 0xefb25f, roughness: 0.65 });
      const bm = new T.Mesh(new T.CylinderGeometry(0.34, 0.29, 1.18, 12), bagMat); bm.position.y = 0.62; bm.castShadow = true; bag.add(bm);
      const rim = new T.Mesh(new T.TorusGeometry(0.34, 0.045, 6, 16), strapMat); rim.rotation.x = Math.PI / 2; rim.position.y = 1.2; bag.add(rim);
      const pocket = new T.Mesh(new T.SphereGeometry(0.26, 10, 8), strapMat); pocket.scale.set(0.8, 1.05, 0.55); pocket.position.set(0.05, 0.65, 0.3); bag.add(pocket);
      for (let i = 0; i < 3; i++) {
        const shaft = new T.Mesh(new T.CylinderGeometry(0.028, 0.028, 1.0, 5), new T.MeshStandardMaterial({ color: 0xc9c9c4, roughness: 0.35, metalness: 0.7 }));
        shaft.position.set(-0.14 + i * 0.15, 1.65, (i - 1) * 0.08); shaft.rotation.z = (i - 1) * 0.12; bag.add(shaft);
        const hd = new T.Mesh(new T.BoxGeometry(0.2, 0.12, 0.13), new T.MeshStandardMaterial({ color: 0x8a8d8e, roughness: 0.4, metalness: 0.6 }));
        hd.position.set(-0.14 + i * 0.15 - (i - 1) * 0.06, 2.15, (i - 1) * 0.08); bag.add(hd);
      }
      bag.traverse(o => { if (o.isMesh) o.castShadow = true; });
      group.add(bag);
    })();

    /* ───────── Pin, cup & flag ───────── */
    const pinGroup = new T.Group(); pinGroup.position.set(hole.pinX, hole.pinY, -hole.pinT);
    const cup = new T.Mesh(new T.CircleGeometry(0.30, 28), new T.MeshBasicMaterial({ color: 0x151b16 }));
    cup.rotation.x = -Math.PI / 2; cup.position.y = 0.055; pinGroup.add(cup);
    const cupRing = new T.Mesh(new T.RingGeometry(0.30, 0.375, 28), new T.MeshBasicMaterial({ color: 0xf7f1df }));
    cupRing.rotation.x = -Math.PI / 2; cupRing.position.y = 0.06; pinGroup.add(cupRing);
    const poleMat = new T.MeshStandardMaterial({ color: 0xf5f0e2, roughness: 0.45, metalness: 0.2 });
    const pole = new T.Mesh(new T.CylinderGeometry(0.055, 0.07, 2.85, 8), poleMat); pole.position.y = 1.47; pole.castShadow = true; pinGroup.add(pole);
    const finial = new T.Mesh(new T.SphereGeometry(0.11, 10, 8), new T.MeshStandardMaterial({ color: 0xf0bb68, roughness: 0.3, metalness: 0.5 })); finial.position.y = 2.93; pinGroup.add(finial);
    const flagTex = window.GolfTextures.get('flag');
    const flagGeo = new T.PlaneGeometry(1.18, 0.62, 12, 4); flagGeo.translate(0.59, 0, 0);
    const flagMat = new T.MeshStandardMaterial({ map: flagTex, side: T.DoubleSide, roughness: 0.82 });
    const flagPivot = new T.Group(); flagPivot.position.y = 2.3; pinGroup.add(flagPivot);
    const flag = new T.Mesh(flagGeo, flagMat); flag.castShadow = true; flagPivot.add(flag);
    const flagDir = Math.atan2(-hole.wind.z, hole.wind.x) || 0;
    flagPivot.rotation.y = wind.speed < 0.6 ? 0.45 : flagDir;
    const flagBase = flagGeo.attributes.position.array.slice();
    group.add(pinGroup);
    hole.flag = { pivot: flagPivot, mesh: flag, geo: flagGeo, base: flagBase };
    // flagTex and the terrain normal map are shared asset textures — never disposed per hole
    hole.disposables.push(cup.geometry, cup.material, cupRing.geometry, cupRing.material, pole.geometry, poleMat, finial.geometry, finial.material, flagGeo, flagMat);

    /* ───────── Lighthouse ───────── */
    if (lsSpec) {
      const lh = new T.Group();
      const whiteMat = new T.MeshStandardMaterial({ color: 0xf3ecdd, roughness: 0.72 });
      const coralMat = new T.MeshStandardMaterial({ color: 0xd95f49, roughness: 0.68 });
      const darkMat = new T.MeshStandardMaterial({ color: 0x173a33, roughness: 0.55, metalness: 0.2 });
      const glassMat = new T.MeshStandardMaterial({ color: 0xffe1a4, emissive: 0xffc66a, emissiveIntensity: 2.1, roughness: 0.2 });
      const towerR = (y) => 2.25 + (1.15 - 2.25) * (y / 12.5);
      const body = new T.Mesh(new T.CylinderGeometry(1.15, 2.25, 12.5, 22), whiteMat); body.position.y = 6.25; body.castShadow = true; lh.add(body);
      [4.25, 9.15].forEach((y) => {
        const r = towerR(y);
        const band = new T.Mesh(new T.CylinderGeometry(r - 0.18 + 0.035, r + 0.18 + 0.035, 1.75, 22), coralMat); band.position.y = y; band.castShadow = true; lh.add(band);
      });
      const baseRing = new T.Mesh(new T.CylinderGeometry(2.55, 2.85, 0.75, 22), new T.MeshStandardMaterial({ color: 0x8d8779, roughness: 0.95, flatShading: true })); baseRing.position.y = 0.2; lh.add(baseRing);
      const door = new T.Mesh(new T.BoxGeometry(0.72, 1.35, 0.25), darkMat); door.position.set(0, 1.05, 2.1); lh.add(door);
      const gallery = new T.Mesh(new T.CylinderGeometry(2.05, 1.9, 0.3, 22), darkMat); gallery.position.y = 12.62; lh.add(gallery);
      const rail = new T.Mesh(new T.TorusGeometry(1.9, 0.055, 6, 26), darkMat); rail.rotation.x = Math.PI / 2; rail.position.y = 13.7; lh.add(rail);
      for (let i = 0; i < 10; i++) { const a = i / 10 * TAU; const p = new T.Mesh(new T.CylinderGeometry(0.045, 0.045, 0.95, 5), darkMat); p.position.set(Math.cos(a) * 1.9, 13.2, Math.sin(a) * 1.9); lh.add(p); }
      const lantern = new T.Mesh(new T.CylinderGeometry(0.92, 0.92, 1.55, 14), glassMat); lantern.position.y = 13.55; lh.add(lantern);
      for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; const bar = new T.Mesh(new T.BoxGeometry(0.09, 1.6, 0.09), darkMat); bar.position.set(Math.cos(a) * 0.94, 13.55, Math.sin(a) * 0.94); lh.add(bar); }
      const roof = new T.Mesh(new T.ConeGeometry(1.32, 1.42, 16), coralMat); roof.position.y = 15.05; roof.castShadow = true; lh.add(roof);
      const finial2 = new T.Mesh(new T.SphereGeometry(0.18, 10, 8), darkMat); finial2.position.y = 15.82; lh.add(finial2);
      const beam = new T.Group(); beam.position.y = 13.55; lh.add(beam);
      const beamGeo = new T.ConeGeometry(0.78, 30, 14, 1, true); beamGeo.rotateZ(-Math.PI / 2); beamGeo.translate(15, 0, 0);
      const beamMat = new T.MeshBasicMaterial({ color: 0xffe4a6, transparent: true, opacity: 0.075, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending });
      const bl = new T.Mesh(beamGeo, beamMat); beam.add(bl);
      const br = new T.Mesh(beamGeo, beamMat); br.rotation.y = Math.PI; beam.add(br);
      const lhLight = new T.PointLight(0xffcf88, 60, 42, 1.7); lhLight.position.y = 13.55; lh.add(lhLight);

      let baseY;
      if (lsSpec.water) {
        baseY = SEA_LEVEL + 2.35;
        const rg = new T.DodecahedronGeometry(1, 0);
        const rm = new T.MeshStandardMaterial({ color: 0x7e7a6d, roughness: 0.97, flatShading: true });
        const rr = mulberry32(rngSeed + 707);
        for (let i = 0; i < 9; i++) {
          const a = rr() * TAU, rd = 1.4 + rr() * 3.4, sc = 1.5 + rr() * 2.2;
          const rk = new T.Mesh(rg, rm);
          rk.position.set(Math.cos(a) * rd, -2.35 + 0.5 + rr() * 1.1, Math.sin(a) * rd);
          rk.scale.set(sc, sc * (0.55 + rr() * 0.3), sc * (0.8 + rr() * 0.4)); rk.rotation.set(rr() * 2, rr() * 6, rr() * 2);
          rk.castShadow = true; rk.receiveShadow = true; lh.add(rk);
        }
      } else {
        baseY = heightAt(lsSpec.x, lsSpec.t) - 0.15;
      }
      lh.position.set(lsSpec.x, baseY, -lsSpec.t);
      lh.scale.setScalar(lsSpec.water ? 1.05 : 1.0);
      group.add(lh);
      hole.lighthouse = { group: lh, beam, x: lsSpec.x, t: lsSpec.t, baseY };
      hole.disposables.push(whiteMat, coralMat, darkMat, glassMat, beamGeo, beamMat, body.geometry, roof.geometry, lantern.geometry, gallery.geometry, rail.geometry, baseRing.geometry);
    }

    /* ───────── Gulls & distant sailboats ───────── */
    const birdGroup = new T.Group(); group.add(birdGroup);
    const birdMat = new T.MeshBasicMaterial({ color: 0x2e3f3c, side: T.DoubleSide });
    const wingGeo = new T.BufferGeometry();
    wingGeo.setAttribute('position', new T.Float32BufferAttribute([0, 0, -0.12, 0, 0, 0.28, 1.05, 0.08, 0.2], 3));
    wingGeo.computeVertexNormals();
    const birds = [];
    const brng = mulberry32(rngSeed + 303);
    for (let i = 0; i < 6; i++) {
      const b = new T.Group();
      const wl = new T.Mesh(wingGeo, birdMat); const wr = new T.Mesh(wingGeo, birdMat); wr.scale.x = -1; b.add(wl, wr);
      const sc = 0.55 + brng() * 0.45; b.scale.setScalar(sc);
      birdGroup.add(b);
      birds.push({ obj: b, wl, wr, radius: 26 + brng() * 28, height: 16 + brng() * 11, speed: (0.08 + brng() * 0.09) * (brng() < 0.5 ? -1 : 1), phase: brng() * TAU, flap: 3.5 + brng() * 2.5 });
    }
    hole.birds = { group: birdGroup, list: birds, cx: gx, ct: gt, mat: birdMat, geo: wingGeo };
    hole.disposables.push(birdMat, wingGeo);

    const boats = [];
    const bRng = mulberry32(rngSeed + 909);
    function makeBoat() {
      const b = new T.Group();
      const hullMat = new T.MeshStandardMaterial({ color: 0xf1ece0, roughness: 0.55 });
      const stripeMat = new T.MeshStandardMaterial({ color: 0xc9553e, roughness: 0.6 });
      const sailMat = new T.MeshStandardMaterial({ color: 0xfff5e2, roughness: 0.8, side: T.DoubleSide });
      const hull = new T.Mesh(new T.BoxGeometry(0.95, 0.52, 3.2), hullMat); hull.position.y = 0.12; b.add(hull);
      const bowShape = new T.Shape(); bowShape.moveTo(-0.475, 1.6); bowShape.lineTo(0.475, 1.6); bowShape.lineTo(0, 2.65); bowShape.closePath();
      const bowGeo = new T.ShapeGeometry(bowShape); bowGeo.rotateX(-Math.PI / 2);
      const bow = new T.Mesh(bowGeo, hullMat); bow.position.y = 0.38; b.add(bow);
      const stripe = new T.Mesh(new T.BoxGeometry(0.99, 0.12, 3.22), stripeMat); stripe.position.y = 0.22; b.add(stripe);
      const cabin = new T.Mesh(new T.BoxGeometry(0.56, 0.38, 1.15), stripeMat); cabin.position.set(0, 0.55, 0.45); b.add(cabin);
      const mast = new T.Mesh(new T.CylinderGeometry(0.045, 0.055, 4.2, 6), new T.MeshStandardMaterial({ color: 0xd9cfbd, roughness: 0.5 })); mast.position.set(0, 2.35, -0.25); b.add(mast);
      const sailGeo = new T.BufferGeometry();
      sailGeo.setAttribute('position', new T.Float32BufferAttribute([0.04, 0.95, -0.3, 0.04, 4.25, -0.3, 1.65, 0.95, 0.25], 3));
      sailGeo.computeVertexNormals();
      const sail = new T.Mesh(sailGeo, sailMat); b.add(sail);
      const jibGeo = new T.BufferGeometry();
      jibGeo.setAttribute('position', new T.Float32BufferAttribute([-0.04, 1.0, -0.2, -0.04, 3.7, -0.25, -1.2, 1.0, -0.95], 3));
      jibGeo.computeVertexNormals();
      const jib = new T.Mesh(jibGeo, sailMat); b.add(jib);
      b.traverse(o => { if (o.isMesh) o.castShadow = false; });
      return b;
    }
    for (let i = 0; i < 2; i++) {
      for (let tries = 0; tries < 24; tries++) {
        const side = (i === 0 ? 1 : -1) * (1) * (bRng() < 0.85 ? (i === 0 ? 1 : -1) : (i === 0 ? -1 : 1));
        const bx = side * (122 + bRng() * 46), bt = length * 0.22 + bRng() * length * 0.6;
        const hh = heightAt(clamp(bx, -104, 104), clamp(bt, -44, tMax - 4));
        if (Math.abs(bx) <= 104 && hh > SEA_LEVEL - 0.15) continue;
        const boat = makeBoat();
        boat.position.set(bx, SEA_LEVEL, -bt); boat.rotation.y = bRng() * TAU; boat.scale.setScalar(0.9 + bRng() * 0.35);
        group.add(boat);
        boats.push({ obj: boat, baseY: SEA_LEVEL, phase: bRng() * TAU, amp: 0.13 + bRng() * 0.08 });
        break;
      }
    }
    hole.boats = boats;

    /* ───────── Per-hole animation & cleanup ───────── */
    hole.update = function (time, dt) {
      // Flag ripple
      const fp = hole.flag.geo.attributes.position, base = hole.flag.base;
      for (let i = 0; i < fp.count; i++) {
        const x = base[i * 3], y = base[i * 3 + 1];
        const k = x / 1.18;
        fp.setZ(i, (Math.sin(x * 5.2 - time * 6.4 + y * 1.4) * 0.115 + Math.sin(x * 2.4 - time * 3.1) * 0.045) * k);
        fp.setY(i, y + Math.sin(x * 3.3 - time * 4.6) * 0.04 * k);
      }
      fp.needsUpdate = true;
      // Lighthouse beam
      if (hole.lighthouse) hole.lighthouse.beam.rotation.y += dt * 0.42;
      // Gulls
      for (let i = 0; i < birds.length; i++) {
        const b = birds[i], a = b.phase + time * b.speed;
        const x = b.cx + Math.cos(a) * b.radius, z = -b.ct + Math.sin(a) * b.radius * 0.72;
        b.obj.position.set(x, b.height + Math.sin(time * 0.45 + b.phase) * 1.6, z);
        b.obj.rotation.y = -a;
        const flap = Math.sin(time * b.flap + i) * 0.5;
        b.wl.rotation.z = flap; b.wr.rotation.z = -flap;
      }
      // Boats bob
      for (let i = 0; i < boats.length; i++) {
        const bt = boats[i];
        bt.obj.position.y = bt.baseY + Math.sin(time * 0.75 + bt.phase) * bt.amp;
        bt.obj.rotation.z = Math.sin(time * 0.62 + bt.phase) * 0.045;
        bt.obj.rotation.x = Math.sin(time * 0.5 + bt.phase * 1.3) * 0.03;
      }
      if (hole.ocean) hole.ocean.material.uniforms.uTime.value = time;
    };

    hole.dispose = function () {
      if (hole.group && hole.group.parent) hole.group.parent.remove(hole.group);
      hole.group.traverse((o) => {
        if (o.isMesh) {
          if (o.geometry && o.geometry !== pondGeo) o.geometry.dispose();
          if (Array.isArray(o.material)) o.material.forEach(m => m.dispose()); else if (o.material && o.material !== pondMat) o.material.dispose();
        }
      });
      hole.disposables.forEach((d) => { if (d && d.dispose) { try { d.dispose(); } catch (e) { /* already disposed */ } } });
    };

    return hole;
  }

  window.GolfCourse = {
    buildHole, createSky, createOceanMaterial,
    HOLES, CLUBS, SUN_DIR, FOG_COLOR, SEA_LEVEL,
    X_MIN, X_MAX, T_MIN, BALL_R
  };

})();
