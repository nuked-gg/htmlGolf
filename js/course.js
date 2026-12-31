/* ═══════════════ Solstice Links — procedural hole builder ═══════════════ */
(function () {
  'use strict';
  const T = window.THREE;
  const {
    COURSE_SETTINGS,
    PHYSICS_SETTINGS,
    FLOWER_FIELD_SETTINGS,
    SOLID_COLOR_PALETTE,
    ENVIRONMENT_DETAIL_SETTINGS
  } = window.GolfConfig;
  const { HOLES, CLUBS, clamp, lerp, smoothstep, TAU, mulberry32, sampleCurve } = window.GolfData;

  const SUN_DIR = new T.Vector3(
    COURSE_SETTINGS.SUN_DIRECTION.x,
    COURSE_SETTINGS.SUN_DIRECTION.y,
    COURSE_SETTINGS.SUN_DIRECTION.z
  ).normalize();
  const MOON_DIR = new T.Vector3(
    COURSE_SETTINGS.MOON_DIRECTION.x,
    COURSE_SETTINGS.MOON_DIRECTION.y,
    COURSE_SETTINGS.MOON_DIRECTION.z
  ).normalize();
  const FOG_COLOR = new T.Color(COURSE_SETTINGS.FOG_COLOR_HEX);
  // Sky and ocean shaders write colors straight to the screen (no tone mapping), so their
  // night hex colors are stored as-is instead of being linearized like lit-material colors.
  const shaderColor = (hex) => new T.Color().setHex(hex, T.LinearSRGBColorSpace);
  const NIGHT_SKY_COLOR = shaderColor(COURSE_SETTINGS.NIGHT_SKY_COLOR_HEX);
  const NIGHT_ZENITH_COLOR = shaderColor(COURSE_SETTINGS.NIGHT_ZENITH_COLOR_HEX);
  const NIGHT_SEA_COLOR = shaderColor(COURSE_SETTINGS.NIGHT_SEA_COLOR_HEX);
  const SEA_LEVEL = COURSE_SETTINGS.SEA_LEVEL_YARDS;
  const BALL_R = PHYSICS_SETTINGS.BALL_RADIUS_YARDS;
  const X_MIN = COURSE_SETTINGS.WORLD_MIN_X_YARDS;
  const X_MAX = COURSE_SETTINGS.WORLD_MAX_X_YARDS;
  const T_MIN = COURSE_SETTINGS.WORLD_MIN_T_YARDS;
  const damp01 = (cur, target, rate, dt) => target + (cur - target) * Math.exp(-rate * dt);

  /* ───────────── Ocean & sky shaders ───────────── */
  const oceanVert = `
    uniform float uTime;
    varying vec3 vWorld;
    varying float vViewDist;
    varying float vWave;
    float waveH(vec2 p){
      float w1 = sin(p.x * 0.048 + p.y * 0.018 + uTime * 1.05) * 0.52;
      float w2 = sin(p.y * 0.068 - p.x * 0.025 - uTime * 0.85) * 0.38;
      float w3 = sin((p.x - p.y * 1.2) * 0.115 + uTime * 1.55) * 0.22;
      float w4 = sin((p.x * 0.7 + p.y * 0.9) * 0.21 - uTime * 2.1) * 0.11;
      float w5 = cos(p.x * 0.31 - p.y * 0.19 + uTime * 2.6) * 0.06;
      return w1 + w2 + w3 + w4 + w5;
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
    uniform vec3 uMoonDir;
    uniform vec3 uFogColor;
    uniform vec3 uNightSea;
    uniform float uNight;
    varying vec3 vWorld;
    varying float vViewDist;
    varying float vWave;
    float waveH(vec2 p){
      float w1 = sin(p.x * 0.048 + p.y * 0.018 + uTime * 1.05) * 0.52;
      float w2 = sin(p.y * 0.068 - p.x * 0.025 - uTime * 0.85) * 0.38;
      float w3 = sin((p.x - p.y * 1.2) * 0.115 + uTime * 1.55) * 0.22;
      float w4 = sin((p.x * 0.7 + p.y * 0.9) * 0.21 - uTime * 2.1) * 0.11;
      float w5 = cos(p.x * 0.31 - p.y * 0.19 + uTime * 2.6) * 0.06;
      return w1 + w2 + w3 + w4 + w5;
    }
    void main(){
      float e = 0.85;
      float hl = waveH(vWorld.xz + vec2(-e, 0.0));
      float hr = waveH(vWorld.xz + vec2( e, 0.0));
      float hd = waveH(vWorld.xz + vec2(0.0, -e));
      float hu = waveH(vWorld.xz + vec2(0.0,  e));
      vec3 n = normalize(vec3(hl - hr, 1.8 * e, hd - hu));
      vec3 V = normalize(cameraPosition - vWorld);
      float fres = pow(1.0 - clamp(dot(V, n), 0.0, 1.0), 2.8);
      float waveMix = clamp(vWave * .65 + .48, 0.0, 1.0);
      float foamNoise = 0.09 * sin(vWorld.x * 0.39 + uTime * 1.7) * cos(vWorld.z * 0.29 - uTime * 1.3);
      float crest = smoothstep(.52, .88, vWave + foamNoise);
      float farFog = smoothstep(220.0, 1080.0, vViewDist);

      // Day water: teal shallows, warm sun glint, pale foam and a soft horizon haze.
      vec3 dayCol = mix(vec3(.03, .22, .30), vec3(.14, .49, .53), waveMix);
      dayCol = mix(dayCol, vec3(.58, .76, .82), fres * .64);
      vec3 R = reflect(-uSunDir, n);
      float sd = max(dot(R, V), 0.0);
      dayCol += vec3(1.0, .78, .50) * (pow(sd, 110.0) * 1.6 + pow(sd, 620.0) * 2.1);
      dayCol = mix(dayCol, vec3(.88, .94, .93), crest * .34);
      dayCol = mix(dayCol, uFogColor, farFog);

      // Night water: deep blue that keeps wave shading, moon glints and faint crests, and
      // stays darker than the horizon glow so the sea edge reads clearly after dark.
      vec3 nightCol = mix(uNightSea * .55, uNightSea + vec3(.05, .10, .15), waveMix);
      nightCol = mix(nightCol, vec3(.20, .32, .48), fres * .26);
      vec3 Rm = reflect(-uMoonDir, n);
      float md = max(dot(Rm, V), 0.0);
      nightCol += vec3(.75, .84, 1.0) * (pow(md, 120.0) * .55 + pow(md, 480.0) * .95);
      nightCol = mix(nightCol, vec3(.40, .52, .68), crest * .20);
      nightCol *= 1.0 - smoothstep(240.0, 980.0, vViewDist) * .30;

      gl_FragColor = vec4(mix(dayCol, nightCol, uNight), 1.0);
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
    uniform vec3 uMoonDir;
    uniform vec3 uNightHorizon;
    uniform vec3 uNightZenith;
    uniform float uMoonBloom;
    uniform float uCloudOpacity;
    uniform float uNight;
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
      float md = max(dot(d, uMoonDir), 0.0);
      vec3 horizon = vec3(.96, .83, .70);
      vec3 mid = vec3(.55, .76, .88);
      vec3 zenith = vec3(.19, .43, .68);
      vec3 dayCol = mix(horizon, mid, smoothstep(0.0, 0.26, h));
      dayCol = mix(dayCol, zenith, smoothstep(0.20, 0.78, h));
      float dayAmount = 1.0 - uNight;
      // The low sun's wide glow is what used to brighten the sea line. It leaves with the day.
      dayCol = mix(dayCol, vec3(.94, .80, .66), pow(sd, 4.0) * .42 * (1.0 - smoothstep(0.0, 0.62, h)) * dayAmount);
      dayCol += vec3(1.0, .86, .62) * smoothstep(.9990, .99975, sd) * 1.35 * dayAmount;
      dayCol += vec3(1.0, .72, .45) * pow(sd, 120.0) * .55 * dayAmount;
      if (h < .0) dayCol = mix(horizon, vec3(.74, .77, .74), smoothstep(0.0, -.22, h));
      // Night dome: dark zenith with a soft glow band at the horizon so the sea line stays readable.
      vec3 nightCol = mix(uNightHorizon, uNightZenith, smoothstep(0.0, 0.55, max(h, 0.0)));
      nightCol += uNightHorizon * 0.28 * exp(-max(h, 0.0) * 16.0);
      vec3 col = mix(dayCol, nightCol, uNight);
      vec2 starCell = floor(d.xy * 210.0 + d.z * 140.0);
      float star = step(0.9972, hash(starCell)) * smoothstep(0.18, 0.4, h);
      col += vec3(0.72, 0.8, 1.0) * star * 0.28 * uNight;
      float moonDisc = smoothstep(0.99855, 0.99925, md);
      // Bloom stays local to the moon. It falls off before it can light the horizon.
      float moonBloom = pow(md, 72.0) * 0.7 + pow(md, 22.0) * 0.22 + pow(md, 8.0) * 0.045;
      vec3 moonCol = vec3(0.86, 0.91, 1.0);
      col += moonCol * moonDisc * 1.35 * uNight;
      col += moonCol * moonBloom * uMoonBloom * uNight;
      // Clouds stay in the sky after dark as dim moonlit shapes instead of disappearing.
      if (h > 0.0) {
        vec2 uv = d.xz / (h + .22) * .55 + vec2(uTime * .004, 0.0);
        float c = fbm(uv * 1.55 + vec2(3.2, 1.4));
        float c2 = fbm(uv * 3.1 + 11.0);
        float cloud = smoothstep(.50, .72, c) * smoothstep(.006, .11, h) * (1.0 - smoothstep(.48, .82, h));
        vec3 dayCloud = mix(vec3(.98, .87, .80), vec3(1.0, .95, .88), smoothstep(.4, .8, c2));
        dayCloud = mix(dayCloud, vec3(1.0, .80, .60), pow(sd, 3.0) * .5 * dayAmount);
        vec3 nightCloud = mix(vec3(.17, .24, .37), vec3(.32, .41, .58), smoothstep(.35, .8, c2));
        // Moonlit silver edges on the clouds nearest the moon.
        nightCloud += vec3(.38, .46, .62) * pow(md, 10.0) * .55;
        vec3 cloudCol = mix(dayCloud, nightCloud, uNight);
        float cloudAlpha = cloud * mix(.72, uCloudOpacity, uNight);
        col = mix(col, cloudCol, cloudAlpha);
      }
      gl_FragColor = vec4(col, 1.0);
    }`;

  function createOceanMaterial() {
    return new T.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: SUN_DIR.clone() },
        uMoonDir: { value: MOON_DIR.clone() },
        uFogColor: { value: FOG_COLOR.clone() },
        uNightSea: { value: NIGHT_SEA_COLOR.clone() },
        uNight: { value: 0 }
      },
      vertexShader: oceanVert, fragmentShader: oceanFrag, toneMapped: false
    });
  }
  function createSky() {
    const uniforms = {
      uTime: { value: 0 },
      uSunDir: { value: SUN_DIR.clone() },
      uMoonDir: { value: MOON_DIR.clone() },
      uNightHorizon: { value: NIGHT_SKY_COLOR.clone() },
      uNightZenith: { value: NIGHT_ZENITH_COLOR.clone() },
      uMoonBloom: { value: COURSE_SETTINGS.MOON_BLOOM_STRENGTH },
      uCloudOpacity: { value: COURSE_SETTINGS.NIGHT_CLOUD_OPACITY },
      uNight: { value: 0 }
    };
    const mesh = new T.Mesh(new T.SphereGeometry(1700, 40, 24), new T.ShaderMaterial({
      uniforms,
      vertexShader: skyVert, fragmentShader: skyFrag, side: T.BackSide, depthWrite: false, fog: false, toneMapped: false
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = -10;
    mesh.setNight = (amount, rate, dt) => {
      uniforms.uNight.value = damp01(uniforms.uNight.value, amount, rate, dt);
      return uniforms.uNight.value;
    };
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
    const bunkers = (def.bunkers || []).map(resolve).map((b) => ({
      ...b,
      depth: Math.max(
        ENVIRONMENT_DETAIL_SETTINGS.BUNKER_MIN_DEPTH_YARDS,
        (b.depth || 0.42) * ENVIRONMENT_DETAIL_SETTINGS.BUNKER_DEPTH_MULTIPLIER
      )
    }));
    const ponds = (def.ponds || []).map(resolve).map(p => ({ ...p, waterY: baseElev(p.t) - 0.45 }));
    const creeks = (def.creeks || []).map(c => ({ ...c, hw: c.w / 2, waterY: baseElev(c.t) - 0.40 }));
    const creekT = (c, x) => c.t + c.amp * Math.sin(x * c.freq + c.phase);
    const island = def.island ? {
      ...def.island,
      teeBack: def.island.teeBack !== undefined ? def.island.teeBack : def.island.backTee,
      rx: def.island.rx, rt: def.island.rt,
      lobes: (def.island.lobes && def.island.lobes.length)
        ? def.island.lobes
        : [{ dx: 0, dt: 0, rx: def.island.rx, rt: def.island.rt }]
    } : null;
    // Normalised distance to the nearest island lobe (0 = lobe centre, 1 = shore).
    const islandDistAt = (x, t) => {
      if (!island) return Infinity;
      let best = Infinity;
      for (let i = 0; i < island.lobes.length; i++) {
        const l = island.lobes[i];
        const nx = (x - (gx + l.dx)) / l.rx, nt = (t - (gt + l.dt)) / l.rt;
        const d = nx * nx + nt * nt;
        if (d < best) best = d;
      }
      return Math.sqrt(best);
    };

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
      // Bunkers (deepened visible sandpits with a steeper inner wall and raised turf lip)
      for (let i = 0; i < bunkers.length; i++) {
        const b = bunkers[i];
        const bd = Math.sqrt(Math.pow((x - b.x) / b.rx, 2) + Math.pow((t - b.t) / b.rt, 2));
        if (bd < 1.45) {
          h -= b.depth * (1 - smoothstep(0.32, 0.98, bd));
          h += ENVIRONMENT_DETAIL_SETTINGS.BUNKER_LIP_HEIGHT_YARDS * Math.exp(-Math.pow((bd - 1.08) / 0.10, 2));
        }
      }

      // Coastline
      if (island) {
        const teeEdge = Math.min(x - island.teeLeft, island.teeRight - x, t - island.teeBack, island.gapStart - t);
        const hTee = lerp(-6.2, h, smoothstep(0, 20, teeEdge));
        const di = islandDistAt(x, t);
        const islMask = 1 - smoothstep(0.88, 1.05, di);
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
      colorSeed: rngSeed, night: 0,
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

    // 1 — minimalist solid-color rough base
    ctx.fillStyle = SOLID_COLOR_PALETTE.ROUGH; ctx.fillRect(0, 0, W, H);

    // 2 — fairway surrounds + solid-color fairway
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
      traceFairway(5.2); ctx.fillStyle = SOLID_COLOR_PALETTE.FAIRWAY_FRINGE; ctx.fill();
      traceFairway(0); ctx.fillStyle = SOLID_COLOR_PALETTE.FAIRWAY; ctx.fill();
    }

    // 3 — cart path (solid flat ribbon; not on the island or par 3s)
    if (!def.noFairway && !def.island) {
      ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const pathPts = [];
      const endT = gt - g.rt * 1.7;
      for (let t = 12; t <= endT; t += 5) {
        pathPts.push([centerX(t) + fwHalf(t) + 6.2 + 1.4 * Math.sin(t * 0.028 + index), t]);
      }
      const trace = () => { ctx.beginPath(); pathPts.forEach((p, i) => i ? ctx.lineTo(px(p[0]), py(p[1])) : ctx.moveTo(px(p[0]), py(p[1]))); };
      trace(); ctx.strokeStyle = SOLID_COLOR_PALETTE.CART_PATH_EDGE; ctx.lineWidth = rx(4.2); ctx.stroke();
      trace(); ctx.strokeStyle = SOLID_COLOR_PALETTE.CART_PATH; ctx.lineWidth = rx(3.0); ctx.stroke();
      ctx.restore();
    }

    // 4 — ponds & creeks (solid flat banks and water)
    ponds.forEach((p) => {
      ctx.fillStyle = SOLID_COLOR_PALETTE.WATER_BANK;
      ctx.beginPath(); ctx.ellipse(px(p.x), py(p.t), rx(p.rx + 2.6), ry(p.rt + 2.6), 0, 0, TAU); ctx.fill();
      ctx.fillStyle = SOLID_COLOR_PALETTE.WATER_SURFACE;
      ctx.beginPath(); ctx.ellipse(px(p.x), py(p.t), rx(p.rx + 1.1), ry(p.rt + 1.1), 0, 0, TAU); ctx.fill();
    });
    creeks.forEach((c) => {
      const cx0 = Math.max(X_MIN + 2, centerX(c.t) - 60), cx1 = Math.min(X_MAX - 2, centerX(c.t) + 60);
      const band = (half) => {
        ctx.beginPath(); let first = true;
        for (let x = cx0; x <= cx1; x += 3) { const X = px(x), Y = py(creekT(c, x) - half); first ? ctx.moveTo(X, Y) : ctx.lineTo(X, Y); first = false; }
        for (let x = cx1; x >= cx0; x -= 3) ctx.lineTo(px(x), py(creekT(c, x) + half));
        ctx.closePath();
      };
      band(c.hw + 3.4); ctx.fillStyle = SOLID_COLOR_PALETTE.WATER_BANK; ctx.fill();
      band(c.hw + 1.3); ctx.fillStyle = SOLID_COLOR_PALETTE.WATER_SURFACE; ctx.fill();
    });

    // 5 — green complex (solid flat layers)
    ctx.fillStyle = SOLID_COLOR_PALETTE.GREEN_FRINGE;
    ctx.beginPath(); ctx.ellipse(px(gx), py(gt), rx(g.rx * 1.24), ry(g.rt * 1.27), 0, 0, TAU); ctx.fill();
    ctx.fillStyle = SOLID_COLOR_PALETTE.GREEN_COLLAR;
    ctx.beginPath(); ctx.ellipse(px(gx), py(gt), rx(g.rx * 1.10), ry(g.rt * 1.12), 0, 0, TAU); ctx.fill();
    ctx.fillStyle = SOLID_COLOR_PALETTE.GREEN;
    ctx.beginPath(); ctx.ellipse(px(gx), py(gt), rx(g.rx), ry(g.rt), 0, 0, TAU); ctx.fill();

    // 6 — tee box (solid flat layers)
    ctx.fillStyle = SOLID_COLOR_PALETTE.TEE_FRINGE;
    ctx.beginPath(); ctx.ellipse(px(0), py(0), rx(6.2), ry(9.2), 0, 0, TAU); ctx.fill();
    ctx.fillStyle = SOLID_COLOR_PALETTE.TEE;
    ctx.beginPath(); ctx.ellipse(px(0), py(0), rx(4.7), ry(7.2), 0, 0, TAU); ctx.fill();

    // 7 — bunkers (clean solid-color rim and sand)
    bunkers.forEach((b, bi) => {
      const blob = (scale) => {
        ctx.beginPath();
        for (let i = 0; i <= 30; i++) {
          const a = i / 30 * TAU;
          const wob = 1 + 0.08 * Math.sin(a * 3 + bi * 1.7) + 0.045 * Math.sin(a * 5 + bi * 2.3);
          const x = b.x + Math.cos(a) * b.rx * scale * wob, t = b.t + Math.sin(a) * b.rt * scale * wob;
          i ? ctx.lineTo(px(x), py(t)) : ctx.moveTo(px(x), py(t));
        }
        ctx.closePath();
      };
      blob(1.12); ctx.fillStyle = SOLID_COLOR_PALETTE.BUNKER_RIM; ctx.fill();
      blob(1.0); ctx.fillStyle = SOLID_COLOR_PALETTE.BUNKER_SAND; ctx.fill();
    });

    // Keep a copy of the painted surface map so grass tufts can borrow the exact color beneath them.
    const mapPixels = ctx.getImageData(0, 0, W, H).data;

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
    const terrainMat = new T.MeshStandardMaterial({
      map: tex, normalMap: normalTex, normalScale: new T.Vector2(0.0, 0.0),
      roughness: 0.98, metalness: 0.0,
      // Skip pixels inside the circular stencil punched by the 3D golf cup opening
      stencilWrite: true, stencilRef: 1, stencilFunc: T.NotEqualStencilFunc
    });
    const terrain = new T.Mesh(geo, terrainMat);
    terrain.renderOrder = 2;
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

    /* ───────── Procedural bark & foliage textures for trees ───────── */
    function makeBarkTexture(baseHex, streakHex) {
      const c = document.createElement('canvas'); c.width = 64; c.height = 128;
      const g2 = c.getContext('2d');
      g2.fillStyle = baseHex; g2.fillRect(0, 0, 64, 128);
      const bTexRng = mulberry32(rngSeed + 511);
      for (let i = 0; i < 42; i++) {
        const bx = bTexRng() * 64;
        g2.fillStyle = streakHex;
        g2.globalAlpha = 0.25 + bTexRng() * 0.35;
        g2.fillRect(bx, bTexRng() * 128, 1.5 + bTexRng() * 3.5, 16 + bTexRng() * 34);
      }
      g2.globalAlpha = 1;
      const texture = new T.CanvasTexture(c);
      texture.colorSpace = T.SRGBColorSpace;
      texture.wrapS = texture.wrapT = T.RepeatWrapping;
      return texture;
    }
    function makeFoliageTexture() {
      const c = document.createElement('canvas'); c.width = 128; c.height = 128;
      const g2 = c.getContext('2d');
      g2.fillStyle = '#e5eadf'; g2.fillRect(0, 0, 128, 128);
      const fTexRng = mulberry32(rngSeed + 613);
      for (let i = 0; i < 190; i++) {
        g2.fillStyle = fTexRng() < 0.5 ? 'rgba(255,255,255,0.28)' : 'rgba(60,90,55,0.22)';
        g2.beginPath();
        g2.arc(fTexRng() * 128, fTexRng() * 128, 2 + fTexRng() * 5, 0, TAU);
        g2.fill();
      }
      const texture = new T.CanvasTexture(c);
      texture.colorSpace = T.SRGBColorSpace;
      texture.wrapS = texture.wrapT = T.RepeatWrapping;
      return texture;
    }
    const barkTex = makeBarkTexture('#6f5339', '#483423');
    const birchBarkTex = makeBarkTexture('#ddd8cb', '#5a554c');
    const foliageTex = makeFoliageTexture();
    hole.disposables.push(barkTex, birchBarkTex, foliageTex);

    /* ───────── Trees (varied textured multi-type species) ───────── */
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
        const speciesRoll = rngS();
        const cypressCut = tc.cypress || 0.2;
        let treeType = 'pine';
        if (speciesRoll < cypressCut * 0.7) treeType = 'cypress';
        else if (speciesRoll < cypressCut * 0.7 + 0.26) treeType = 'oak';
        else if (speciesRoll < cypressCut * 0.7 + 0.42) treeType = 'birch';
        treeList.push({
          x, t, y: heightAt(x, t) - 0.12,
          type: treeType,
          scale: lerp(0.82, 1.32, rngS()), rot: rngS() * TAU, tint: rngS()
        });
      }
    }

    const trunkGeo = new T.CylinderGeometry(0.22, 0.42, 3.1, 10, 2); trunkGeo.translate(0, 1.55, 0);
    const birchTrunkGeo = new T.CylinderGeometry(0.14, 0.24, 4.1, 10, 2); birchTrunkGeo.translate(0, 2.05, 0);
    const pineParts = [
      new T.ConeGeometry(2.05, 3.1, 12, 2).translate(0, 3.3, 0),
      new T.ConeGeometry(1.68, 2.8, 12, 2).translate(0, 4.9, 0).rotateY(0.28),
      new T.ConeGeometry(1.26, 2.5, 12, 2).translate(0, 6.45, 0).rotateY(0.55),
      new T.ConeGeometry(0.78, 2.1, 10, 2).translate(0, 7.8, 0)
    ];
    const pineGeo = mergeGeometries(pineParts); pineParts.forEach(g => g.dispose());
    const cypParts = [
      new T.ConeGeometry(1.38, 4.8, 12, 2).translate(0, 4.4, 0),
      new T.ConeGeometry(1.12, 4.2, 12, 2).translate(0, 6.8, 0).rotateY(0.32),
      new T.ConeGeometry(0.72, 2.9, 10, 2).translate(0, 8.75, 0)
    ];
    const cypGeo = mergeGeometries(cypParts); cypParts.forEach(g => g.dispose());
    const oakParts = [
      new T.IcosahedronGeometry(1.85, 1).scale(1.18, 0.92, 1.12).translate(0, 4.5, 0),
      new T.IcosahedronGeometry(1.32, 1).translate(-1.25, 4.05, 0.55),
      new T.IcosahedronGeometry(1.28, 1).translate(1.18, 4.15, -0.45),
      new T.IcosahedronGeometry(1.15, 1).translate(0.15, 5.55, 0.2)
    ];
    const oakGeo = mergeGeometries(oakParts); oakParts.forEach(g => g.dispose());
    const birchParts = [
      new T.IcosahedronGeometry(1.35, 1).scale(0.95, 1.15, 0.95).translate(0, 4.75, 0),
      new T.IcosahedronGeometry(0.95, 1).translate(0.68, 5.55, -0.25),
      new T.IcosahedronGeometry(0.85, 1).translate(-0.62, 5.2, 0.35)
    ];
    const birchGeo = mergeGeometries(birchParts); birchParts.forEach(g => g.dispose());

    const treeDummy = new T.Object3D(), treeColor = new T.Color();
    const treeSwayGroups = [];
    function addTreeInstances(list, canopyGeo, palette, canopyName, customTrunkGeo, customBarkTex) {
      if (!list.length) return null;
      const canopyMat = new T.MeshStandardMaterial({
        color: 0xffffff, map: foliageTex, bumpMap: foliageTex, bumpScale: 0.14,
        roughness: 0.84, metalness: 0, flatShading: false
      });
      const trunkMat = new T.MeshStandardMaterial({
        color: 0xffffff, map: customBarkTex || barkTex, bumpMap: customBarkTex || barkTex, bumpScale: 0.18,
        roughness: 0.93
      });
      const canopy = new T.InstancedMesh(canopyGeo, canopyMat, list.length);
      const trunks = new T.InstancedMesh(customTrunkGeo || trunkGeo, trunkMat, list.length);
      canopy.name = canopyName || 'canopy';
      const entries = [];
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
        entries.push({ tr, sy });
      });
      canopy.instanceMatrix.needsUpdate = true; trunks.instanceMatrix.needsUpdate = true;
      if (canopy.instanceColor) canopy.instanceColor.needsUpdate = true;
      canopy.castShadow = true; trunks.castShadow = true; trunks.receiveShadow = true;
      group.add(trunks, canopy);
      hole.disposables.push(canopyMat, trunkMat);
      const swayGroup = { canopy, trunks, entries };
      treeSwayGroups.push(swayGroup);
      return swayGroup;
    }
    addTreeInstances(treeList.filter(t => t.type === 'pine'), pineGeo, [0x35613f, 0x3f6f45, 0x2b5637, 0x4c7a46, 0x56804a], 'pine');
    addTreeInstances(treeList.filter(t => t.type === 'cypress'), cypGeo, [0x234a32, 0x2d5839, 0x1e4430, 0x356141], 'cypress');
    addTreeInstances(treeList.filter(t => t.type === 'oak'), oakGeo, [0x4c7b40, 0x5d8944, 0x3f6e3a, 0x7a8f45, 0x998e46], 'oak');
    addTreeInstances(treeList.filter(t => t.type === 'birch'), birchGeo, [0x7aa854, 0x8db85c, 0xa2c15d, 0x6c9a4e], 'birch', birchTrunkGeo, birchBarkTex);
    if (!treeList.some(t => t.type === 'pine')) pineGeo.dispose();
    if (!treeList.some(t => t.type === 'cypress')) cypGeo.dispose();
    if (!treeList.some(t => t.type === 'oak')) oakGeo.dispose();
    if (!treeList.some(t => t.type === 'birch')) birchGeo.dispose();
    trunkGeo.dispose(); birchTrunkGeo.dispose();
    hole.trees = treeList.map(tr => ({ x: tr.x, t: tr.t, y: tr.y, scale: tr.scale, type: tr.type }));
    hole.treeSway = treeSwayGroups;

    /* ───────── Flat 2D dune grass cards (real PNG tuft texture) ───────── */
    const gc = def.grass;
    const tuftList = [];
    let grassSway = null;
    if (gc && gc.count) {
      const targetGrassCount = Math.round(gc.count * ENVIRONMENT_DETAIL_SETTINGS.GRASS_DENSITY_MULTIPLIER);
      const cardCount = Math.max(1, Math.round(ENVIRONMENT_DETAIL_SETTINGS.GRASS_CARDS_PER_TUFT));
      const cardW = ENVIRONMENT_DETAIL_SETTINGS.GRASS_CARD_WIDTH_YARDS;
      const cardH = ENVIRONMENT_DETAIL_SETTINGS.GRASS_CARD_HEIGHT_YARDS;
      // Crossed flat quads give each 2D tuft volume from every camera angle without 3D blades.
      const tuftParts = [];
      for (let k = 0; k < cardCount; k++) {
        const card = new T.PlaneGeometry(cardW, cardH);
        card.translate(0, cardH * 0.5, 0);
        card.rotateY((k / cardCount) * Math.PI);
        tuftParts.push(card);
      }
      const tuftGeo = mergeGeometries(tuftParts); tuftParts.forEach(g => g.dispose());
      const grassTex = window.GolfTextures.get('grassTuft');

      // Average color of the opaque pixels in grass-tuft.png. Dividing the ground color by this
      // gives an instance tint so the blades (average) match the painted terrain under them.
      const textureAvg = new T.Color(1, 1, 1);
      try {
        const sampleCanvas = document.createElement('canvas');
        sampleCanvas.width = grassTex.image.width; sampleCanvas.height = grassTex.image.height;
        const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
        sampleCtx.drawImage(grassTex.image, 0, 0);
        const pxData = sampleCtx.getImageData(0, 0, sampleCanvas.width, sampleCanvas.height).data;
        let sumR = 0, sumG = 0, sumB = 0, opaqueCount = 0;
        for (let i = 0; i < pxData.length; i += 4) {
          if (pxData[i + 3] > 128) { sumR += pxData[i]; sumG += pxData[i + 1]; sumB += pxData[i + 2]; opaqueCount++; }
        }
        if (opaqueCount) textureAvg.setRGB(sumR / opaqueCount / 255, sumG / opaqueCount / 255, sumB / opaqueCount / 255, T.SRGBColorSpace);
      } catch (err) { /* canvas read blocked: fall back to white */ }
      const groundSample = new T.Color();
      function grassColorAt(x, t, shade) {
        const mapX = clamp(Math.floor(px(x)), 0, W - 1), mapY = clamp(Math.floor(py(t)), 0, H - 1);
        const p = (mapY * W + mapX) * 4;
        groundSample.setRGB(mapPixels[p] / 255, mapPixels[p + 1] / 255, mapPixels[p + 2] / 255, T.SRGBColorSpace);
        return new T.Color(
          clamp(groundSample.r / Math.max(textureAvg.r, 0.02), 0, 4) * shade,
          clamp(groundSample.g / Math.max(textureAvg.g, 0.02), 0, 4) * shade,
          clamp(groundSample.b / Math.max(textureAvg.b, 0.02), 0, 4) * shade
        );
      }

      const tuftMat = new T.MeshStandardMaterial({
        map: grassTex, color: 0xffffff, alphaTest: 0.45, side: T.DoubleSide,
        roughness: 0.94, metalness: 0
      });
      // Wind sway: tips bend with the wind like the flag, with a wave rolling along the wind
      // direction so neighbouring tufts lean in sequence instead of all at once.
      const wLen = Math.hypot(windX, windZ);
      grassSway = {
        uniforms: {
          uTime: { value: 0 },
          uWindDir: { value: new T.Vector2(wLen > 0.001 ? windX / wLen : 1, wLen > 0.001 ? windZ / wLen : 0) },
          uSwayDistance: { value: 0 },
          uSwaySpeed: { value: ENVIRONMENT_DETAIL_SETTINGS.GRASS_SWAY_SPEED },
          uWaveFrequency: { value: ENVIRONMENT_DETAIL_SETTINGS.GRASS_SWAY_WAVE_FREQUENCY },
          uGustAmount: { value: ENVIRONMENT_DETAIL_SETTINGS.GRASS_SWAY_GUST_AMOUNT },
          uCardHeight: { value: cardH }
        }
      };
      tuftMat.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, grassSway.uniforms);
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', `#include <common>
            uniform float uTime;
            uniform vec2 uWindDir;
            uniform float uSwayDistance;
            uniform float uSwaySpeed;
            uniform float uWaveFrequency;
            uniform float uGustAmount;
            uniform float uCardHeight;`)
          .replace('#include <project_vertex>', `
            vec4 mvPosition = vec4( transformed, 1.0 );
            #ifdef USE_INSTANCING
              mvPosition = instanceMatrix * mvPosition;
            #endif
            // Only the upper card bends; the base stays rooted in the ground.
            vec4 grassBase = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
            float bend = clamp(transformed.y / uCardHeight, 0.0, 1.0);
            bend *= bend;
            float alongWind = dot(grassBase.xz, uWindDir);
            float wave = sin(alongWind * uWaveFrequency - uTime * uSwaySpeed);
            float ripple = sin(alongWind * uWaveFrequency * 2.3 - uTime * uSwaySpeed * 1.7 + grassBase.x * 0.7);
            float gust = 1.0 + uGustAmount * (0.6 * ripple + 0.4 * sin(uTime * uSwaySpeed * 0.55 + grassBase.z * 0.11));
            float lean = uSwayDistance * (0.55 + 0.45 * wave) * gust * bend;
            mvPosition.xz += uWindDir * lean;
            mvPosition.y -= abs(lean) * 0.22 * bend;
            mvPosition = modelViewMatrix * mvPosition;
            gl_Position = projectionMatrix * mvPosition;`);
      };
      tuftMat.customProgramCacheKey = () => 'grass-sway';

      const grassSpotOptions = { fw: 0.85, green: 1.055, tee: 1.05, cameraClear: false, bunkerPad: 0.5, pondPad: 1.2, creekPad: 2.0, pathPad: 1.8, sea: 0.4, lighthousePad: 4 };
      const maxTries = targetGrassCount * 10;
      for (let tries = 0; tries < maxTries && tuftList.length < targetGrassCount; tries++) {
        const t = lerp(gc.tMin, gc.tMax, rngS());
        const cx = centerX(t), half = fwHalf(clamp(t, def.fwStart, gt));
        const side = rngS() < 0.55 ? -1 : 1;
        let x = rngS() < 0.74 ? cx + side * (half + 0.9 + Math.pow(rngS(), 1.35) * 38) : lerp(gc.xMin, gc.xMax, rngS());
        x = clamp(x, gc.xMin, gc.xMax);
        if (!freeSpot(x, t, grassSpotOptions)) continue;
        tuftList.push({ x, t, y: heightAt(x, t) + 0.01, scale: lerp(0.75, 1.55, rngS()), rot: rngS() * TAU, tint: rngS() });
      }
      // Smaller tufts hug the edge of each big tuft so clumps taper out naturally.
      const smallTintsMin = ENVIRONMENT_DETAIL_SETTINGS.GRASS_SHADE_VARIATION_MIN;
      const smallTintsMax = ENVIRONMENT_DETAIL_SETTINGS.GRASS_SHADE_VARIATION_MAX;
      const bigTuftCount = tuftList.length;
      for (let i = 0; i < bigTuftCount; i++) {
        const big = tuftList[i];
        const smallCount = ENVIRONMENT_DETAIL_SETTINGS.GRASS_SMALL_TUFTS_MIN
          + Math.floor(rngS() * (ENVIRONMENT_DETAIL_SETTINGS.GRASS_SMALL_TUFTS_MAX - ENVIRONMENT_DETAIL_SETTINGS.GRASS_SMALL_TUFTS_MIN + 1));
        for (let k = 0; k < smallCount; k++) {
          const angle = rngS() * TAU;
          const dist = cardW * big.scale * ENVIRONMENT_DETAIL_SETTINGS.GRASS_SMALL_TUFT_EDGE_DISTANCE * lerp(0.75, 1.15, rngS());
          const sx = big.x + Math.cos(angle) * dist, st = big.t + Math.sin(angle) * dist;
          if (sx < gc.xMin || sx > gc.xMax || st < gc.tMin || st > gc.tMax) continue;
          if (!freeSpot(sx, st, grassSpotOptions)) continue;
          tuftList.push({
            x: sx, t: st, y: heightAt(sx, st) + 0.01,
            scale: big.scale * lerp(ENVIRONMENT_DETAIL_SETTINGS.GRASS_SMALL_TUFT_SCALE_MIN, ENVIRONMENT_DETAIL_SETTINGS.GRASS_SMALL_TUFT_SCALE_MAX, rngS()),
            rot: rngS() * TAU, tint: rngS()
          });
        }
      }
      if (tuftList.length) {
        const tufts = new T.InstancedMesh(tuftGeo, tuftMat, tuftList.length);
        const dum = new T.Object3D();
        tuftList.forEach((tu, i) => {
          dum.position.set(tu.x, tu.y, -tu.t); dum.rotation.set(0, tu.rot, 0); dum.scale.set(tu.scale, tu.scale * (0.82 + tu.tint * 0.46), tu.scale); dum.updateMatrix();
          tufts.setMatrixAt(i, dum.matrix);
          tufts.setColorAt(i, grassColorAt(tu.x, tu.t, lerp(smallTintsMin, smallTintsMax, tu.tint)));
        });
        tufts.instanceMatrix.needsUpdate = true; if (tufts.instanceColor) tufts.instanceColor.needsUpdate = true;
        tufts.castShadow = false; tufts.receiveShadow = true;
        group.add(tufts); hole.disposables.push(tuftGeo, tuftMat);
      } else { tuftGeo.dispose(); tuftMat.dispose(); grassSway = null; }
    }
    hole.grassSway = grassSway;

    /* ───────── Detailed 3D wildflowers & optional flower field meadow ───────── */
    if (def.flowers || def.flowerField) {
      const flowerPts = [];
      const flowerColors = FLOWER_FIELD_SETTINGS.BLOSSOM_COLORS_HEX;
      if (def.flowers) {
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
            flowerPts.push({ x: fx, t: ft, y: heightAt(fx, ft), scale: lerp(0.82, 1.45, rngS()), rot: rngS() * TAU, color: Math.floor(rngS() * flowerColors.length) });
          }
        }
      }
      if (def.flowerField) {
        const ff = def.flowerField;
        const ffRng = mulberry32(ff.seed);
        const maxFieldTries = ff.count * 6;
        let placed = 0;
        for (let tries = 0; tries < maxFieldTries && placed < ff.count; tries++) {
          const angle = ffRng() * TAU;
          const dist = Math.sqrt(ffRng()) * 0.96;
          const fx = ff.x + Math.cos(angle) * ff.rx * dist;
          const ft = ff.t + Math.sin(angle) * ff.rt * dist;
          if (!freeSpot(fx, ft, { fw: 1.1, green: 1.08, tee: 1.15, bunkerPad: 0.8, pondPad: 1.4, creekPad: 2.4, pathPad: 2.2, sea: 0.45, lighthousePad: 5 })) continue;
          flowerPts.push({ x: fx, t: ft, y: heightAt(fx, ft), scale: lerp(1.0, 1.75, ffRng()), rot: ffRng() * TAU, color: Math.floor(ffRng() * flowerColors.length) });
          placed++;
        }
      }
      if (flowerPts.length) {
        // Green stem + small angled leaf pair
        const stemParts = [
          new T.CylinderGeometry(0.025, 0.038, 0.44, 6).translate(0, 0.22, 0),
          new T.SphereGeometry(0.075, 5, 4).scale(1.8, 0.35, 0.7).rotateZ(0.45).translate(-0.1, 0.16, 0),
          new T.SphereGeometry(0.07, 5, 4).scale(1.6, 0.35, 0.65).rotateZ(-0.45).translate(0.09, 0.19, 0)
        ];
        const stemGeo = mergeGeometries(stemParts); stemParts.forEach(g => g.dispose());
        const stemMat = new T.MeshStandardMaterial({ color: 0x4b7d3c, roughness: 0.9 });
        // Five radial petals forming a detailed blossom head
        const petalParts = [];
        for (let p = 0; p < 5; p++) {
          const pa = (p / 5) * TAU;
          const petal = new T.SphereGeometry(0.09, 6, 4);
          petal.scale(1.35, 0.38, 0.82);
          petal.rotateZ(0.28);
          petal.rotateY(pa);
          petal.translate(Math.cos(pa) * 0.11, 0.45, -Math.sin(pa) * 0.11);
          petalParts.push(petal);
        }
        const petalGeo = mergeGeometries(petalParts); petalParts.forEach(g => g.dispose());
        const petalMat = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75 });
        const centerGeo = new T.SphereGeometry(0.068, 7, 5); centerGeo.translate(0, 0.48, 0);
        const centerMat = new T.MeshStandardMaterial({ color: 0xf6c94d, roughness: 0.7 });

        const stems = new T.InstancedMesh(stemGeo, stemMat, flowerPts.length);
        const petals = new T.InstancedMesh(petalGeo, petalMat, flowerPts.length);
        const centers = new T.InstancedMesh(centerGeo, centerMat, flowerPts.length);
        const dum = new T.Object3D(), col = new T.Color();
        flowerPts.forEach((fl, i) => {
          dum.position.set(fl.x, fl.y, -fl.t); dum.rotation.set(0, fl.rot, 0); dum.scale.setScalar(fl.scale); dum.updateMatrix();
          stems.setMatrixAt(i, dum.matrix);
          petals.setMatrixAt(i, dum.matrix);
          centers.setMatrixAt(i, dum.matrix);
          col.setHex(flowerColors[fl.color]);
          petals.setColorAt(i, col);
        });
        stems.instanceMatrix.needsUpdate = true;
        petals.instanceMatrix.needsUpdate = true;
        centers.instanceMatrix.needsUpdate = true;
        if (petals.instanceColor) petals.instanceColor.needsUpdate = true;
        group.add(stems, petals, centers);
        hole.disposables.push(stemGeo, stemMat, petalGeo, petalMat, centerGeo, centerMat);
      }
    }

    /* ───────── Rocks & shoreline boulders ───────── */
    const rockList = [];
    if (island) {
      // Scatter boulders around the whole lobed shoreline, weighted by each lobe's perimeter.
      let perimTotal = 0;
      const lobePerims = island.lobes.map((l) => {
        const p = Math.PI * (3 * (l.rx + l.rt) - Math.sqrt((3 * l.rx + l.rt) * (l.rx + 3 * l.rt)));
        perimTotal += p;
        return p;
      });
      for (let tries = 0; tries < 420 && rockList.length < 46; tries++) {
        let pick = rngS() * perimTotal, li = 0;
        while (li < island.lobes.length - 1 && pick > lobePerims[li]) { pick -= lobePerims[li]; li++; }
        const lobe = island.lobes[li];
        const a = rngS() * TAU, f = 1.01 + rngS() * 0.085;
        const x = gx + lobe.dx + Math.cos(a) * lobe.rx * f;
        const t = gt + lobe.dt + Math.sin(a) * lobe.rt * f;
        if (islandDistAt(x, t) < 0.94) continue; // covered by a neighbouring lobe: inland, not shore
        rockList.push({
          x: x + (rngS() - 0.5) * 1.6, t: t + (rngS() - 0.5) * 1.6,
          y: SEA_LEVEL + 0.15 + rngS() * 0.35,
          sx: 1.2 + rngS() * 2.0, sy: 0.7 + rngS() * 1.25, sz: 1.2 + rngS() * 2.0,
          rot: rngS() * TAU, tilt: (rngS() - 0.5) * 0.5, tint: rngS()
        });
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
      // Higher-detail icosphere with smooth normals gives rounded, soft-edged boulders.
      const rockGeo = new T.IcosahedronGeometry(1, 2);
      const rockMat = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, flatShading: false });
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

    /* ───────── Pin, recessed 3D cup & flag ───────── */
    const cupRadius = PHYSICS_SETTINGS.CUP_RADIUS_YARDS;
    const cupDepth = PHYSICS_SETTINGS.CUP_DEPTH_YARDS;
    const pinGroup = new T.Group(); pinGroup.position.set(hole.pinX, hole.pinY, -hole.pinT);

    // Invisible stencil mask disk punches an exact circular hole in the terrain mesh
    const cupMaskGeo = new T.CircleGeometry(cupRadius, 36);
    const cupMaskMat = new T.MeshBasicMaterial({
      colorWrite: false, depthWrite: false,
      stencilWrite: true, stencilRef: 1,
      stencilFunc: T.AlwaysStencilFunc, stencilZPass: T.ReplaceStencilOp
    });
    const cupMask = new T.Mesh(cupMaskGeo, cupMaskMat);
    cupMask.rotation.x = -Math.PI / 2;
    cupMask.position.y = 0.02;
    cupMask.renderOrder = 1;
    pinGroup.add(cupMask);

    // Dark recessed cylinder wall descending below the green surface
    const cupWallGeo = new T.CylinderGeometry(cupRadius, cupRadius, cupDepth, 36, 1, true);
    const cupWallMat = new T.MeshStandardMaterial({ color: 0x202721, roughness: 0.95, metalness: 0.0, side: T.BackSide });
    const cupWall = new T.Mesh(cupWallGeo, cupWallMat);
    cupWall.position.y = 0.02 - cupDepth * 0.5;
    cupWall.receiveShadow = true;
    cupWall.renderOrder = 3;
    pinGroup.add(cupWall);

    // White plastic lip liner just below the turf edge (like a real golf cup), leaving the
    // dark wall and the cream floor below it clearly visible.
    const linerHeight = cupDepth * 0.32;
    const cupLinerGeo = new T.CylinderGeometry(cupRadius - 0.004, cupRadius - 0.004, linerHeight, 36, 1, true);
    const cupLinerMat = new T.MeshStandardMaterial({ color: 0xf1ecdf, roughness: 0.65, metalness: 0.05, side: T.BackSide });
    const cupLiner = new T.Mesh(cupLinerGeo, cupLinerMat);
    cupLiner.position.y = 0.02 - linerHeight * 0.5 - 0.002;
    cupLiner.receiveShadow = true;
    cupLiner.renderOrder = 3;
    pinGroup.add(cupLiner);

    // Solid, clearly visible cream floor at the bottom of the 3D cup (not a black void)
    const cupBottomGeo = new T.CircleGeometry(cupRadius, 36);
    const cupBottomMat = new T.MeshStandardMaterial({ color: 0xe8e2d2, roughness: 0.8, metalness: 0.0 });
    const cupBottom = new T.Mesh(cupBottomGeo, cupBottomMat);
    cupBottom.rotation.x = -Math.PI / 2;
    cupBottom.position.y = 0.02 - cupDepth;
    cupBottom.receiveShadow = true;
    cupBottom.renderOrder = 3;
    pinGroup.add(cupBottom);

    // Thin bevel ring at the lip marks where the floor meets the wall so the bottom reads clearly.
    const cupBottomRimGeo = new T.RingGeometry(cupRadius * 0.86, cupRadius, 36);
    const cupBottomRimMat = new T.MeshStandardMaterial({ color: 0x857c68, roughness: 0.9, metalness: 0.0 });
    const cupBottomRim = new T.Mesh(cupBottomRimGeo, cupBottomRimMat);
    cupBottomRim.rotation.x = -Math.PI / 2;
    cupBottomRim.position.y = 0.02 - cupDepth + 0.002;
    cupBottomRim.receiveShadow = true;
    cupBottomRim.renderOrder = 3;
    pinGroup.add(cupBottomRim);

    // Crisp rim bevel framing the opening
    const cupRingGeo = new T.RingGeometry(cupRadius, cupRadius + 0.045, 36);
    const cupRingMat = new T.MeshStandardMaterial({ color: 0xf7f1df, roughness: 0.72, metalness: 0.0 });
    const cupRing = new T.Mesh(cupRingGeo, cupRingMat);
    cupRing.rotation.x = -Math.PI / 2;
    cupRing.position.y = 0.025;
    cupRing.receiveShadow = true;
    cupRing.renderOrder = 3;
    pinGroup.add(cupRing);

    // White pole is a normal lit material, so sun and moonlight shade it like the flag cloth.
    const poleMat = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.0 });
    const poleTopY = PHYSICS_SETTINGS.FLAGPOLE_HEIGHT_YARDS;
    const poleBaseY = 0.02 - cupDepth;
    const poleHeight = poleTopY - poleBaseY;
    const poleBaseRadius = PHYSICS_SETTINGS.FLAGPOLE_THICKNESS_YARDS * 0.5;
    const poleTopRadius = poleBaseRadius * 0.8;
    const poleGeo = new T.CylinderGeometry(poleTopRadius, poleBaseRadius, poleHeight, 10);
    const pole = new T.Mesh(poleGeo, poleMat);
    pole.position.y = poleBaseY + poleHeight * 0.5;
    pole.castShadow = true;
    pole.renderOrder = 4;
    pinGroup.add(pole);
    const flagTex = window.GolfTextures.get('flag');
    const flagW = ENVIRONMENT_DETAIL_SETTINGS.FLAG_WIDTH_YARDS;
    const flagH = ENVIRONMENT_DETAIL_SETTINGS.FLAG_HEIGHT_YARDS;
    const flagGeo = new T.PlaneGeometry(flagW, flagH, 12, 4); flagGeo.translate(flagW * 0.5, 0, 0);
    // The flag PNG is a white cloth texture; tinting it with a per-hole color randomizes each flag.
    const flagColors = ENVIRONMENT_DETAIL_SETTINGS.FLAG_COLORS_HEX;
    const flagColorHex = flagColors[Math.floor(Math.random() * flagColors.length) % flagColors.length];
    const flagMat = new T.MeshStandardMaterial({ map: flagTex, color: flagColorHex, side: T.DoubleSide, roughness: 0.82 });
    const flagPivot = new T.Group();
    // Hang the flag just below the pole tip so it always stays at the top when the pole height changes.
    flagPivot.position.y = poleTopY - flagH * 0.5 - ENVIRONMENT_DETAIL_SETTINGS.FLAG_TOP_GAP_YARDS;
    pinGroup.add(flagPivot);
    const flag = new T.Mesh(flagGeo, flagMat); flag.castShadow = true; flagPivot.add(flag);
    const flagDir = Math.atan2(-hole.wind.z, hole.wind.x) || 0;
    flagPivot.rotation.y = wind.speed < 0.6 ? 0.45 : flagDir;
    const flagBase = flagGeo.attributes.position.array.slice();
    group.add(pinGroup);
    const flagCss = '#' + flagColorHex.toString(16).padStart(6, '0');
    hole.flag = { pivot: flagPivot, mesh: flag, geo: flagGeo, base: flagBase, width: flagW, color: flagColorHex, css: flagCss };
    // flagTex and the terrain normal map are shared asset textures — never disposed per hole
    hole.disposables.push(
      cupMaskGeo, cupMaskMat, cupWallGeo, cupWallMat, cupLinerGeo, cupLinerMat,
      cupBottomGeo, cupBottomMat, cupBottomRimGeo, cupBottomRimMat, cupRingGeo, cupRingMat,
      poleGeo, poleMat, flagGeo, flagMat
    );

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
      // Soft additive disc so the lamp blooms at night. Hidden during the day.
      const glowMat = new T.SpriteMaterial({
        map: window.GolfTextures.get('softDot'),
        color: 0xffe2b0,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: T.AdditiveBlending
      });
      const glow = new T.Sprite(glowMat);
      glow.position.y = 13.55;
      glow.scale.set(11, 11, 1);
      lh.add(glow);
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
        const rg = new T.IcosahedronGeometry(1, 2);
        const rm = new T.MeshStandardMaterial({ color: 0x7e7a6d, roughness: 0.97, flatShading: false });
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
      hole.lighthouse = { group: lh, beam, glow, x: lsSpec.x, t: lsSpec.t, baseY };
      hole.disposables.push(whiteMat, coralMat, darkMat, glassMat, glowMat, beamGeo, beamMat, body.geometry, roof.geometry, lantern.geometry, gallery.geometry, rail.geometry, baseRing.geometry);
    }

    /* ───────── Birds (gulls + soaring seabirds) & ambient insects ───────── */
    const birdGroup = new T.Group(); group.add(birdGroup);
    const gullMat = new T.MeshBasicMaterial({ color: 0xf5f1e6, side: T.DoubleSide, transparent: true });
    const soarMat = new T.MeshBasicMaterial({ color: 0x2a3b38, side: T.DoubleSide, transparent: true });
    const wingGeo = new T.BufferGeometry();
    wingGeo.setAttribute('position', new T.Float32BufferAttribute([
      0, 0, -0.14,  0, 0, 0.28,  0.55, 0.14, 0.06,
      0.55, 0.14, 0.06,  0, 0, 0.28,  1.15, 0.04, 0.24
    ], 3));
    wingGeo.computeVertexNormals();
    const bodyGeo = new T.ConeGeometry(0.11, 0.62, 6); bodyGeo.rotateX(Math.PI / 2);
    const birds = [];
    const brng = mulberry32(rngSeed + 303);
    const totalBirds = ENVIRONMENT_DETAIL_SETTINGS.GULL_COUNT + ENVIRONMENT_DETAIL_SETTINGS.SOARING_BIRD_COUNT;
    for (let i = 0; i < totalBirds; i++) {
      const isSoarer = i >= ENVIRONMENT_DETAIL_SETTINGS.GULL_COUNT;
      const b = new T.Group();
      const mat = isSoarer ? soarMat : gullMat;
      const body = new T.Mesh(bodyGeo, mat);
      const wl = new T.Mesh(wingGeo, mat); const wr = new T.Mesh(wingGeo, mat); wr.scale.x = -1;
      b.add(body, wl, wr);
      const sc = isSoarer ? 0.9 + brng() * 0.55 : 0.55 + brng() * 0.45;
      b.scale.setScalar(sc);
      birdGroup.add(b);
      birds.push({
        obj: b, wl, wr, isSoarer,
        cx: isSoarer ? gx + (brng() - 0.5) * 44 : gx + (brng() - 0.5) * 20,
        ct: isSoarer ? lerp(length * 0.25, gt + 20, brng()) : gt + (brng() - 0.5) * 30,
        radius: isSoarer ? 36 + brng() * 34 : 20 + brng() * 26,
        height: isSoarer ? 24 + brng() * 14 : 13 + brng() * 10,
        speed: (isSoarer ? 0.055 + brng() * 0.05 : 0.09 + brng() * 0.1) * (brng() < 0.5 ? -1 : 1),
        phase: brng() * TAU,
        flap: isSoarer ? 1.2 + brng() * 0.8 : 3.8 + brng() * 2.4
      });
    }
    hole.birds = { group: birdGroup, list: birds, cx: gx, ct: gt, mat: gullMat, geo: wingGeo };
    hole.disposables.push(gullMat, soarMat, wingGeo, bodyGeo);

    // Tiny ambient insects (butterflies/dragonflies by day, warm fireflies at night)
    const insectList = [];
    const insectCount = ENVIRONMENT_DETAIL_SETTINGS.INSECT_COUNT;
    const insectGeo = new T.BufferGeometry();
    const insectPos = new Float32Array(insectCount * 3);
    const insectCol = new Float32Array(insectCount * 3);
    const insectRng = mulberry32(rngSeed + 811);
    const insectPalette = [0xffe7a8, 0xf2b5d0, 0xfff7dc, 0xa8e0ff, 0xf5d76e];
    const tmpInsectCol = new T.Color();
    for (let i = 0; i < insectCount; i++) {
      let ax, at;
      if (def.flowerField && insectRng() < 0.55) {
        const angle = insectRng() * TAU;
        const dist = Math.sqrt(insectRng()) * 0.9;
        ax = def.flowerField.x + Math.cos(angle) * def.flowerField.rx * dist;
        at = def.flowerField.t + Math.sin(angle) * def.flowerField.rt * dist;
      } else if (ponds.length && insectRng() < 0.35) {
        const pond = ponds[Math.floor(insectRng() * ponds.length)];
        ax = pond.x + (insectRng() - 0.5) * pond.rx * 1.4;
        at = pond.t + (insectRng() - 0.5) * pond.rt * 1.4;
      } else {
        at = lerp(8, Math.max(24, gt), insectRng());
        const side = insectRng() < 0.5 ? -1 : 1;
        ax = centerX(at) + side * (fwHalf(clamp(at, def.fwStart, gt)) + 2 + insectRng() * 20);
      }
      const ay = heightAt(clamp(ax, X_MIN + 2, X_MAX - 2), clamp(at, T_MIN + 2, tMax - 2)) + 0.7 + insectRng() * 2.1;
      insectList.push({
        ax, ay, at,
        rx: 1.4 + insectRng() * 2.8,
        ry: 0.35 + insectRng() * 0.65,
        rt: 1.4 + insectRng() * 2.8,
        speed: 0.9 + insectRng() * 1.6,
        phase: insectRng() * TAU
      });
      tmpInsectCol.setHex(insectPalette[Math.floor(insectRng() * insectPalette.length)]);
      insectCol[i * 3] = tmpInsectCol.r;
      insectCol[i * 3 + 1] = tmpInsectCol.g;
      insectCol[i * 3 + 2] = tmpInsectCol.b;
    }
    insectGeo.setAttribute('position', new T.BufferAttribute(insectPos, 3));
    insectGeo.setAttribute('color', new T.BufferAttribute(insectCol, 3));
    const insectMat = new T.PointsMaterial({
      size: 0.24, vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false, sizeAttenuation: true
    });
    const insects = new T.Points(insectGeo, insectMat);
    insects.frustumCulled = false;
    group.add(insects);
    hole.disposables.push(insectGeo, insectMat);

    // Night-time fireflies: warm glowing points that crossfade in as the day birds/insects fade out.
    const fireflyCount = ENVIRONMENT_DETAIL_SETTINGS.FIREFLY_COUNT;
    const fireflyList = [];
    const fireflyGeo = new T.BufferGeometry();
    const fireflyPos = new Float32Array(fireflyCount * 3);
    const fireflyCol = new Float32Array(fireflyCount * 3);
    const fireflyRng = mulberry32(rngSeed + 977);
    const fireflyPalette = ENVIRONMENT_DETAIL_SETTINGS.FIREFLY_COLORS_HEX;
    for (let i = 0; i < fireflyCount; i++) {
      let ax = 0, at = 0;
      for (let tries = 0; tries < 12; tries++) {
        if (def.flowerField && fireflyRng() < 0.5) {
          const angle = fireflyRng() * TAU;
          const dist = Math.sqrt(fireflyRng()) * 0.95;
          ax = def.flowerField.x + Math.cos(angle) * def.flowerField.rx * dist;
          at = def.flowerField.t + Math.sin(angle) * def.flowerField.rt * dist;
        } else {
          at = lerp(6, Math.max(24, gt), fireflyRng());
          const side = fireflyRng() < 0.5 ? -1 : 1;
          ax = centerX(at) + side * (fwHalf(clamp(at, def.fwStart, gt)) + 1.5 + fireflyRng() * 18);
        }
        if (heightAt(clamp(ax, X_MIN + 2, X_MAX - 2), clamp(at, T_MIN + 2, tMax - 2)) > SEA_LEVEL + 0.35) break;
      }
      const ay = heightAt(clamp(ax, X_MIN + 2, X_MAX - 2), clamp(at, T_MIN + 2, tMax - 2)) + 0.55 + fireflyRng() * 1.6;
      fireflyList.push({
        ax, ay, at,
        rx: 0.8 + fireflyRng() * 1.8,
        ry: 0.25 + fireflyRng() * 0.5,
        rt: 0.8 + fireflyRng() * 1.8,
        speed: 0.6 + fireflyRng() * 1.1,
        phase: fireflyRng() * TAU
      });
      tmpInsectCol.setHex(fireflyPalette[Math.floor(fireflyRng() * fireflyPalette.length)]);
      fireflyCol[i * 3] = tmpInsectCol.r;
      fireflyCol[i * 3 + 1] = tmpInsectCol.g;
      fireflyCol[i * 3 + 2] = tmpInsectCol.b;
    }
    fireflyGeo.setAttribute('position', new T.BufferAttribute(fireflyPos, 3));
    fireflyGeo.setAttribute('color', new T.BufferAttribute(fireflyCol, 3));
    const fireflyMat = new T.PointsMaterial({
      size: ENVIRONMENT_DETAIL_SETTINGS.FIREFLY_SIZE_YARDS, vertexColors: true, transparent: true,
      opacity: 0, depthWrite: false, sizeAttenuation: true, blending: T.AdditiveBlending
    });
    const fireflies = new T.Points(fireflyGeo, fireflyMat);
    fireflies.frustumCulled = false; fireflies.visible = false;
    group.add(fireflies);
    hole.disposables.push(fireflyGeo, fireflyMat);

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
        const k = x / hole.flag.width;
        fp.setZ(i, (Math.sin(x * 5.2 - time * 6.4 + y * 1.4) * 0.115 + Math.sin(x * 2.4 - time * 3.1) * 0.045) * k);
        fp.setY(i, y + Math.sin(x * 3.3 - time * 4.6) * 0.04 * k);
      }
      fp.needsUpdate = true;
      // Lighthouse beam
      if (hole.lighthouse) {
        hole.lighthouse.beam.rotation.y += dt * 0.42;
        if (hole.lighthouse.glow) hole.lighthouse.glow.material.opacity = hole.night * 0.9;
      }
      // Trees lean and bob very gently with the wind.
      if (hole.treeSway && hole.treeSway.length) {
        const windSpeed = hole.wind.speed || 0;
        const wLen = Math.hypot(hole.wind.x, hole.wind.z);
        const wdx = wLen > 0.01 ? hole.wind.x / wLen : 1, wdz = wLen > 0.01 ? hole.wind.z / wLen : 0;
        const swayBase = ENVIRONMENT_DETAIL_SETTINGS.TREE_SWAY_RADIANS * clamp(windSpeed / 8, 0.25, 1.35);
        const swayRate = ENVIRONMENT_DETAIL_SETTINGS.TREE_SWAY_SPEED;
        for (let gi = 0; gi < hole.treeSway.length; gi++) {
          const tg = hole.treeSway[gi];
          for (let i = 0; i < tg.entries.length; i++) {
            const e = tg.entries[i], tr = e.tr;
            const gust = 0.62 + 0.28 * Math.sin(time * swayRate + tr.tint * 6.2) + 0.10 * Math.sin(time * swayRate * 2.3 + tr.tint * 13.0);
            const ang = swayBase * gust;
            treeDummy.position.set(tr.x, tr.y, -tr.t);
            treeDummy.rotation.set(wdz * ang, tr.rot, -wdx * ang);
            treeDummy.scale.set(tr.scale, e.sy, tr.scale);
            treeDummy.updateMatrix();
            tg.canopy.setMatrixAt(i, treeDummy.matrix); tg.trunks.setMatrixAt(i, treeDummy.matrix);
          }
          tg.canopy.instanceMatrix.needsUpdate = true; tg.trunks.instanceMatrix.needsUpdate = true;
        }
      }
      // Grass cards lean and roll with the wind like the flag.
      if (hole.grassSway) {
        const gu = hole.grassSway.uniforms;
        const gWindLen = Math.hypot(hole.wind.x, hole.wind.z);
        if (gWindLen > 0.001) gu.uWindDir.value.set(hole.wind.x / gWindLen, hole.wind.z / gWindLen);
        const windFactor = clamp((hole.wind.speed || 0) / ENVIRONMENT_DETAIL_SETTINGS.GRASS_SWAY_FULL_WIND_MPH, 0.35, 1.5);
        gu.uSwayDistance.value = ENVIRONMENT_DETAIL_SETTINGS.GRASS_SWAY_DISTANCE_YARDS * windFactor;
        gu.uTime.value = time;
      }
      // Day birds and insects fade out while the night fireflies fade in.
      const nightMix = clamp(hole.night || 0, 0, 1);
      const dayFade = 1 - smoothstep(0.12, 0.55, nightMix);
      const fireflyFade = smoothstep(0.45, 0.9, nightMix);
      birdGroup.visible = dayFade > 0.01;
      gullMat.opacity = dayFade; soarMat.opacity = dayFade;
      // Birds (gulls flap actively, soaring seabirds glide slowly on wide thermals)
      for (let i = 0; i < birds.length; i++) {
        const b = birds[i], a = b.phase + time * b.speed;
        const x = b.cx + Math.cos(a) * b.radius, z = -b.ct + Math.sin(a) * b.radius * 0.72;
        b.obj.position.set(x, b.height + Math.sin(time * 0.45 + b.phase) * 1.6, z);
        b.obj.rotation.y = -a;
        const flap = b.isSoarer
          ? 0.14 + Math.sin(time * b.flap + i) * 0.12
          : Math.sin(time * b.flap + i) * 0.52;
        b.wl.rotation.z = flap; b.wr.rotation.z = -flap;
      }
      // Ambient insects drifting near flower fields, ponds, and rough
      const iPos = insectGeo.attributes.position.array;
      for (let i = 0; i < insectList.length; i++) {
        const ins = insectList[i];
        const phase = ins.phase + time * ins.speed;
        iPos[i * 3] = ins.ax + Math.sin(phase) * ins.rx;
        iPos[i * 3 + 1] = ins.ay + Math.sin(phase * 1.9 + i) * ins.ry;
        iPos[i * 3 + 2] = -ins.at + Math.cos(phase * 0.85) * ins.rt;
      }
      insectGeo.attributes.position.needsUpdate = true;
      insectMat.opacity = 0.85 * dayFade;
      insects.visible = dayFade > 0.01;
      // Fireflies drift low over the rough and brighten gently once night falls.
      const fPos = fireflyGeo.attributes.position.array;
      for (let i = 0; i < fireflyList.length; i++) {
        const fl = fireflyList[i], phase = fl.phase + time * fl.speed;
        fPos[i * 3] = fl.ax + Math.sin(phase) * fl.rx;
        fPos[i * 3 + 1] = fl.ay + Math.sin(phase * 1.7 + i * 1.3) * fl.ry;
        fPos[i * 3 + 2] = -fl.at + Math.cos(phase * 0.8) * fl.rt;
      }
      fireflyGeo.attributes.position.needsUpdate = true;
      fireflyMat.opacity = fireflyFade * (0.82 + 0.18 * Math.sin(time * 2.2));
      fireflyMat.size = ENVIRONMENT_DETAIL_SETTINGS.FIREFLY_SIZE_YARDS * (0.92 + 0.08 * Math.sin(time * 1.7 + 0.5));
      fireflies.visible = fireflyFade > 0.01;
      // Gentle ripple bob on ponds
      for (let i = 0; i < hole.pondMeshes.length; i++) {
        hole.pondMeshes[i].position.y = ponds[i].waterY + Math.sin(time * 1.4 + i * 1.7) * 0.035;
      }
      // Boats bob
      for (let i = 0; i < boats.length; i++) {
        const bt = boats[i];
        bt.obj.position.y = bt.baseY + Math.sin(time * 0.75 + bt.phase) * bt.amp;
        bt.obj.rotation.z = Math.sin(time * 0.62 + bt.phase) * 0.045;
        bt.obj.rotation.x = Math.sin(time * 0.5 + bt.phase * 1.3) * 0.03;
      }
      if (hole.ocean) hole.ocean.material.uniforms.uTime.value = time;
      if (hole.ocean && hole.ocean.material.uniforms.uNight) hole.ocean.material.uniforms.uNight.value = hole.night;
    };

    hole.setNight = (amount) => { hole.night = amount; };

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
    HOLES, CLUBS, SUN_DIR, MOON_DIR, FOG_COLOR, NIGHT_SKY_COLOR, SEA_LEVEL,
    X_MIN, X_MAX, T_MIN, BALL_R
  };

})();
