/* ═══════════════ Solstice Links — main game ═══════════════ */
(function () {
  'use strict';
  const T = window.THREE;
  const {
    GAME_INFO,
    COURSE_SETTINGS,
    PHYSICS_SETTINGS,
    CAMERA_SETTINGS,
    TIMING_AND_FX_SETTINGS,
    MAP_SETTINGS,
    FLOWER_FIELD_SETTINGS,
    SOLID_COLOR_PALETTE
  } = window.GolfConfig;
  const { HOLES, CLUBS, clamp, lerp, smoothstep, TAU, mulberry32, setCourse } = window.GolfData;
  const C = window.GolfCourse;
  const { SUN_DIR, MOON_DIR, FOG_COLOR, SEA_LEVEL, BALL_R } = C;
  const $ = (id) => document.getElementById(id);
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  const damp = (cur, target, rate, dt) => target + (cur - target) * Math.exp(-rate * dt);
  const easeOutCubic = (t) => 1 - Math.pow(1 - clamp01(t), 3);
  const easeInOut = (t) => { t = clamp01(t); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
  const damp01 = (cur, target, rate, dt) => target + (cur - target) * Math.exp(-rate * dt);
  // How quickly the night sky/sunlight settles toward its target (0..1 per second-ish).
  const NIGHT_RATE = 0.9;
  const NIGHT_GLOW_STRENGTH = 0.9;

  const dom = {
    canvas: $('game-canvas'), title: $('title-screen'), hud: $('hud'),
    btnStart: $('btn-start'), btnGuide: $('btn-guide'), titleBest: $('title-best'), titleBestDiff: $('title-best-diff'), titleRounds: $('title-rounds'), titleYardage: $('title-yardage'), sunLogo: $('title-sun'),
    modalRoot: $('modal-root'), modalCard: $('modal-card'), fade: $('fade'), bootError: $('boot-error'),
    toast: $('toast'), toastText: $('toast-text'), holeIntro: $('hole-intro'), hiKicker: $('hi-kicker'), hiName: $('hi-name'), hiSub: $('hi-sub'), hudBottom: document.querySelector('.hud-bottom'),
    powerWrap: $('power-wrap'), powerFill: $('power-fill'), powerKnob: $('power-knob'), powerPct: $('power-pct'), powerLabel: $('power-label'),
    shotHint: $('shot-hint'), shotHintText: $('shot-hint-text'),
    clubName: $('club-name'), clubMeta: $('club-meta'), clubPrev: $('club-prev'), clubNext: $('club-next'),
    windArrow: $('wind-arrow'), windSpeed: $('wind-speed'), windDesc: $('wind-desc'),
    hudHoleNum: $('hud-hole-num'), hudHoleName: $('hud-hole-name'), hudPar: $('hud-par'), hudYards: $('hud-yards'),
    hudScore: $('hud-score'), hudThru: $('hud-thru'), hudStrokes: $('hud-strokes'), hudLie: $('hud-lie'),
    mapDistance: $('map-distance'), minimap: $('minimap'), btnMenu: $('btn-menu'),
    mapWrap: $('map-expand-btn'),
    moRoot: $('map-overlay'), moStage: $('mo-stage'), moCanvas: $('mo-canvas'), moTop: $('mo-top'), moFoot: $('mo-foot'),
    moNum: $('mo-num'), moName: $('mo-name'), moSub: $('mo-sub'), moZoomIn: $('mo-zoom-in'), moZoomOut: $('mo-zoom-out'),
    moZoomReset: $('mo-zoom-reset'), moZoomLevel: $('mo-zoom-level'), moClose: $('mo-close'), moHint: $('mo-hint'),
    moWindArrow: $('mo-wind-arrow'), moWindText: $('mo-wind-text'),
    touchControls: $('touch-controls'), touchLeft: $('touch-left'), touchRight: $('touch-right'), touchSwing: $('touch-swing'),
    soundButtons: Array.from(document.querySelectorAll('[data-action="sound"]'))
  };
  const MAP_W = MAP_SETTINGS.WIDTH_PX, MAP_H = MAP_SETTINGS.HEIGHT_PX, MAP_RES = MAP_SETTINGS.RESOLUTION_SCALE;

  const GRAV = PHYSICS_SETTINGS.GRAVITY_YARDS_PER_SEC_SQ;
  const DRAG = PHYSICS_SETTINGS.AIR_DRAG_FACTOR;
  const WIND_ACC = PHYSICS_SETTINGS.WIND_ACCELERATION_FACTOR;
  const WIND_CURVE = PHYSICS_SETTINGS.WIND_CURVE_FACTOR;
  const PHYS_DT = PHYSICS_SETTINGS.PHYSICS_STEP_SECONDS;
  const POWER_RATE = PHYSICS_SETTINGS.POWER_FILL_RATE_PCT_PER_SEC;
  const SWEET_MIN = PHYSICS_SETTINGS.PURE_WINDOW_MIN_PERCENT;
  const MAX_AIM = PHYSICS_SETTINGS.MAX_AIM_OFFSET_RADIANS;
  // How fast the flight trail fades in/out (opacity per second, range: 1–12)
  const TRAIL_FADE = 8;
  // Aim-camera zoom is a multiplier on the camera-to-golfer offset (dolly in/out from the player).
  const AIM_ZOOM_MIN = CAMERA_SETTINGS.AIM_ZOOM_MIN;
  const AIM_ZOOM_MAX = CAMERA_SETTINGS.AIM_ZOOM_MAX;
  const AIM_ZOOM_RATE = CAMERA_SETTINGS.AIM_ZOOM_RATE;
  // In-flight orbit: drag (or A/D) sweeps the camera around the moving ball; vertical drag tilts the orbit.
  const ORBIT_SENS_X = CAMERA_SETTINGS.ORBIT_SENSITIVITY_X;
  const ORBIT_SENS_Y = CAMERA_SETTINGS.ORBIT_SENSITIVITY_Y;
  const ORBIT_PITCH_MIN = CAMERA_SETTINGS.ORBIT_PITCH_MIN_RADIANS;
  const ORBIT_PITCH_MAX = CAMERA_SETTINGS.ORBIT_PITCH_MAX_RADIANS;
  const ORBIT_KEY_RATE = CAMERA_SETTINGS.ORBIT_KEY_RATE_RAD_PER_SEC;
  const SURFS = PHYSICS_SETTINGS.SURFACES;
  const BEST_KEY = GAME_INFO.BEST_SCORE_STORAGE_KEY;
  const ROUNDS_KEY = GAME_INFO.ROUNDS_STORAGE_KEY;
  let A = null; // GolfAudio instance, created at boot

  /* ───────────── Game state ───────────── */
  const G = {
    renderer: null, scene: null, camera: null, sky: null, sun: null, hemi: null, fill: null,
    hole: null, holeIndex: 0, winds: [], state: 'boot', stateTime: 0, pausedFrom: null, modalType: null,
    time: 0, last: 0, introT: 0, introDur: TIMING_AND_FX_SETTINGS.HOLE_INTRO_DURATION_SECONDS,
    round: { scores: [], started: false, best: null }, course: { seed: 0, code: '0000', holes: HOLES },
    holeStrokes: 0, pathPts: [],
    ball: null, golfer: null, aim: null, particles: null, windMotes: null,
    clubIndex: 0, autoClub: true, aimOffset: 0, aimYaw: 0, aimBaseYaw: 0,
    charge: { power: 0, dir: 1, active: false, pure: false },
    swing: { active: false, t: 0, dur: 0.62, startAngle: 0 },
    shot: { time: 0, bounces: 0, treeCooldown: 0, lastBounceAt: -9, restCount: 0, power: 100, pure: false, clubId: 'driver' },
    penaltyTimer: 0, holedTimer: 0, holedAnim: 0, ballVisible: true,
    cam: { pos: new T.Vector3(), look: new T.Vector3(), fov: 55, introStartPos: new T.Vector3(), introStartLook: new T.Vector3(), flyDir: new T.Vector3(0, 0, -1), snap: true,
      zoomCur: 1, zoomTarget: 1, zoomMin: AIM_ZOOM_MIN, zoomMax: AIM_ZOOM_MAX,
      orbitYaw: 0, orbitPitch: 0, orbitDrag: null, flyOff: new T.Vector3(), flyInit: false },
    keys: { left: false, right: false }, lastPointerX: 0, pointerAim: false, touchAiming: null,
    titleTime: 0, previewKey: '', preview: null, mapBase: null, mapFns: null, audio: null,
    sunLogo: null, night: false, nightAmount: 0, nightTarget: 0,
    toastTimer: 0, introTimer: 0, fadeTimer: 0, fadeLiftTimer: 0, exitingToTitle: false, debug: false,
    land: null, mapOpen: false, mo: null,
    levelFade: null,
  };

  function aimDir() { return new T.Vector3(Math.sin(G.aimYaw), 0, -Math.cos(G.aimYaw)); }
  function rightOf(dir) { return new T.Vector3(-dir.z, 0, dir.x); }
  function ballT() { return -G.ball.pos.z; }
  function holeSurface(x, t) { return G.hole.surfaceAt(x, t); }
  function currentClub() { return CLUBS[G.clubIndex]; }
  function ballGroundY() { const b = G.ball; return G.hole.heightAt(b.pos.x, -b.pos.z); }
  function distToPin() { const h = G.hole, b = G.ball; return Math.hypot(h.pinX - b.pos.x, h.pinT - (-b.pos.z)); }
  function lieInfo() {
    const s = G.hole.surfaceAt(G.ball.pos.x, -G.ball.pos.z);
    return SURFS[s] || SURFS.rough;
  }
  function formatRel(n) { return n === 0 ? 'E' : (n > 0 ? '+' + n : '' + n); }
  function scoreClass(d) { return d < 0 ? 'score-good' : (d > 0 ? 'score-bad' : ''); }
  function scoreName(strokes, par) {
    const d = strokes - par;
    if (d <= -3) return 'Albatross'; if (d === -2) return 'Eagle'; if (d === -1) return 'Birdie';
    if (d === 0) return 'Par'; if (d === 1) return 'Bogey'; if (d === 2) return 'Double bogey';
    if (d === 3) return 'Triple bogey'; return '+' + d;
  }

  /* ───────────── Scene setup ───────────── */
  function initScene() {
    const canvas = dom.canvas;
    G.renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    G.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, CAMERA_SETTINGS.MAX_DEVICE_PIXEL_RATIO));
    G.renderer.setSize(window.innerWidth, window.innerHeight, false);
    G.renderer.outputColorSpace = T.SRGBColorSpace;
    G.renderer.toneMapping = T.ACESFilmicToneMapping;
    G.renderer.toneMappingExposure = 1.05;
    G.renderer.shadowMap.enabled = true;
    G.renderer.shadowMap.type = T.PCFSoftShadowMap;

    G.scene = new T.Scene();
    G.scene.fog = new T.Fog(FOG_COLOR, 230, 1020);
    G.camera = new T.PerspectiveCamera(CAMERA_SETTINGS.DEFAULT_FOV_DEGREES, window.innerWidth / window.innerHeight, 0.1, 3600);
    G.camera.position.set(0, 14, 30);

    G.hemi = new T.HemisphereLight(0xd4ebff, 0x55613a, 1.12); G.scene.add(G.hemi);
    G.sun = new T.DirectionalLight(0xffdfb2, 2.35);
    G.nightHemi = new T.HemisphereLight(0x24344c, 0x12181c, 0);
    G.nightSun = new T.DirectionalLight(0x9fc0ff, 0);
    G.nightMoon = new T.DirectionalLight(0xbcd0ff, 0);
    G.scene.add(G.nightHemi, G.nightSun, G.nightMoon);
    G.nightSun.target.position.set(0, 20, -60); G.nightMoon.target.position.set(40, 40, -140);
    G.scene.add(G.nightSun.target, G.nightMoon.target);
    G.nightAmount = 0; G.nightTarget = 0;
    G.sunDayColor = new T.Color(0xffdfb2);
    G.moonColor = new T.Color(COURSE_SETTINGS.MOON_LIGHT_COLOR_HEX);
    G.hemiDaySky = new T.Color(0xd4ebff);
    G.hemiDayGround = new T.Color(0x55613a);
    G.hemiNightSky = new T.Color(0x2a3d5c);
    G.hemiNightGround = new T.Color(0x12181c);
    G.fogDayColor = FOG_COLOR.clone();
    G.fogNightColor = new T.Color(COURSE_SETTINGS.NIGHT_FOG_COLOR_HEX);
    G.fillDayColor = new T.Color(0x8dc7e8);
    G.fillNightColor = new T.Color(0x1a2740);
    G.lightDir = new T.Vector3();
    // One shadow-casting light. At night it becomes the moon instead of turning off.
    G.sun.castShadow = true; G.sun.shadow.mapSize.set(CAMERA_SETTINGS.SHADOW_MAP_SIZE_PX, CAMERA_SETTINGS.SHADOW_MAP_SIZE_PX);
    G.sun.shadow.camera.left = -72; G.sun.shadow.camera.right = 72; G.sun.shadow.camera.top = 72; G.sun.shadow.camera.bottom = -72;
    G.sun.shadow.camera.near = 20; G.sun.shadow.camera.far = 420;
    G.sun.shadow.bias = -0.0005; G.sun.shadow.normalBias = 0.055;
    G.scene.add(G.sun); G.scene.add(G.sun.target);
    G.fill = new T.DirectionalLight(0x8dc7e8, 0.38); G.fill.position.set(60, 35, 70); G.scene.add(G.fill);

    G.sky = C.createSky(); G.scene.add(G.sky);
    G.dotTex = window.GolfTextures.get('softDot');
    buildBall();
    buildAim();
    buildParticles();
    buildConfetti();
    buildWindMotes();
  }

  function buildBall() {
    const geo = new T.SphereGeometry(BALL_R, 20, 16);
    const mat = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.32, metalness: 0.04, emissive: 0xfff3df, emissiveIntensity: 0.16 });
    const mesh = new T.Mesh(geo, mat); mesh.visible = false; G.scene.add(mesh);
    // soft contact shadow / locator beneath the ball
    const blobGeo = new T.CircleGeometry(0.26, 20); blobGeo.rotateX(-Math.PI / 2);
    const blobMat = new T.MeshBasicMaterial({ color: 0x1b2a1f, transparent: true, opacity: 0.28, depthWrite: false });
    const blob = new T.Mesh(blobGeo, blobMat); blob.visible = false; G.scene.add(blob);
    // Solid white ribbon trail behind the ball in flight (real width in yards, not a 1px line)
    const trailMax = TIMING_AND_FX_SETTINGS.BALL_TRAIL_MAX_POINTS;
    const trailGeo = new T.BufferGeometry();
    trailGeo.setAttribute('position', new T.BufferAttribute(new Float32Array(trailMax * 2 * 3), 3));
    const trailIdx = new Uint16Array((trailMax - 1) * 6);
    for (let i = 0; i < trailMax - 1; i++) {
      const a = i * 2;
      trailIdx[i * 6] = a; trailIdx[i * 6 + 1] = a + 1; trailIdx[i * 6 + 2] = a + 2;
      trailIdx[i * 6 + 3] = a + 1; trailIdx[i * 6 + 4] = a + 3; trailIdx[i * 6 + 5] = a + 2;
    }
    trailGeo.setIndex(new T.BufferAttribute(trailIdx, 1));
    trailGeo.setDrawRange(0, 0);
    const trailMat = new T.MeshBasicMaterial({ color: 0xffffff, side: T.DoubleSide, transparent: true, opacity: 0, toneMapped: false });
    const trail = new T.Mesh(trailGeo, trailMat); trail.frustumCulled = false; trail.visible = false; trail.renderOrder = 3; G.scene.add(trail);
    G.ball = { pos: new T.Vector3(), vel: new T.Vector3(), airborne: false, moving: false, radius: BALL_R, mesh, blob, trail, trailGeo, trailMat, trailPts: [], trailTimer: 0, trailDirty: false, trailOpacity: 0, trailTargetOpacity: 0, lastSafe: { x: 0, t: 0 } };
  }

  function buildAim() {
    const dotGeo = new T.BufferGeometry();
    dotGeo.setAttribute('position', new T.BufferAttribute(new Float32Array(96 * 3), 3));
    // Solid crisp white trajectory preview dots (alphaTest clips transparent corners without fading)
    const dotMat = new T.PointsMaterial({ map: G.dotTex, size: 0.4, color: 0xffffff, transparent: false, opacity: 1.0, alphaTest: 0.5, depthWrite: true, sizeAttenuation: true });
    const dots = new T.Points(dotGeo, dotMat); dots.frustumCulled = false; dots.visible = false; dots.renderOrder = 4; G.scene.add(dots);
    const ringGeo = new T.RingGeometry(1.18, 1.42, 48); ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new T.MeshBasicMaterial({ color: 0xffe2a6, transparent: true, opacity: 0.9, depthWrite: false, side: T.DoubleSide });
    const ring = new T.Mesh(ringGeo, ringMat); ring.visible = false; ring.renderOrder = 5; G.scene.add(ring);
    const innerGeo = new T.CircleGeometry(0.17, 16); innerGeo.rotateX(-Math.PI / 2);
    const inner = new T.Mesh(innerGeo, ringMat); ring.add(inner); inner.position.y = 0.01;
    // vertical hint above the landing spot (a fine pin of light)
    const beamGeo = new T.CylinderGeometry(0.03, 0.03, 3.4, 5); beamGeo.translate(0, 1.7, 0);
    const beamMat = new T.MeshBasicMaterial({ color: 0xffe2a6, transparent: true, opacity: 0.42, depthWrite: false });
    const beam = new T.Mesh(beamGeo, beamMat); ring.add(beam);
    G.aim = { dots, dotGeo, dotMat, ring, ringMat, beamMat, ringGeo, innerGeo, beamGeo, pulse: 0, ringScale: 1 };
  }

  function buildParticles() {
    const MAX = TIMING_AND_FX_SETTINGS.PARTICLE_MAX_COUNT;
    const geo = new T.BufferGeometry();
    const pos = new Float32Array(MAX * 3), col = new Float32Array(MAX * 3);
    for (let i = 0; i < MAX; i++) pos[i * 3 + 1] = -999;
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    geo.setAttribute('color', new T.BufferAttribute(col, 3));
    const mat = new T.PointsMaterial({ map: G.dotTex, size: 0.46, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false, blending: T.AdditiveBlending, sizeAttenuation: true, alphaTest: 0.01 });
    const pts = new T.Points(geo, mat); pts.frustumCulled = false; G.scene.add(pts);
    G.particles = { pts, geo, mat, pos, col, list: [], max: MAX, cursor: 0 };
  }
  function buildConfetti() {
    const MAX = TIMING_AND_FX_SETTINGS.CONFETTI_COUNT;
    const geo = new T.PlaneGeometry(1, 1);
    const mat = new T.MeshBasicMaterial({ color: 0xffffff, side: T.DoubleSide, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false });
    const mesh = new T.InstancedMesh(geo, mat, MAX);
    mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 6;
    const zero = new T.Matrix4().makeScale(0, 0, 0);
    const white = new T.Color(0xffffff);
    for (let i = 0; i < MAX; i++) { mesh.setMatrixAt(i, zero); mesh.setColorAt(i, white); }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    G.scene.add(mesh);
    G.confetti = { mesh, geo, mat, list: [], max: MAX };
  }
  function spawnConfetti(pos) {
    const C = G.confetti; if (!C) return;
    const S = TIMING_AND_FX_SETTINGS, colors = S.CONFETTI_COLORS_HEX;
    const count = Math.min(S.CONFETTI_COUNT, C.max);
    const dummy = new T.Object3D(), col = new T.Color();
    C.list = [];
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * TAU, speed = 1.4 + Math.random() * 3.3;
      const size = S.CONFETTI_SIZE_YARDS * (0.75 + Math.random() * 0.55);
      col.setHex(colors[Math.floor(Math.random() * colors.length)]);
      C.mesh.setColorAt(i, col);
      const piece = {
        x: pos.x + (Math.random() - 0.5) * 0.3, y: pos.y + Math.random() * 0.35, z: pos.z + (Math.random() - 0.5) * 0.3,
        vx: Math.cos(angle) * speed, vz: Math.sin(angle) * speed, vy: 2.4 + Math.random() * 4.2,
        rx: Math.random() * TAU, ry: Math.random() * TAU, rz: Math.random() * TAU,
        sx: (Math.random() - 0.5) * 10, sy: (Math.random() - 0.5) * 10, sz: (Math.random() - 0.5) * 8,
        size, aspect: 0.62 + Math.random() * 0.5,
        life: S.CONFETTI_LIFE_SECONDS * (0.72 + Math.random() * 0.38),
        sway: Math.random() * TAU, spin: 0.7 + Math.random() * 1.3
      };
      C.list.push(piece);
      dummy.position.set(piece.x, piece.y, piece.z); dummy.rotation.set(piece.rx, piece.ry, piece.rz);
      dummy.scale.set(size * piece.aspect, size, 1); dummy.updateMatrix(); C.mesh.setMatrixAt(i, dummy.matrix);
    }
    C.mesh.count = count;
    C.mesh.instanceMatrix.needsUpdate = true;
    if (C.mesh.instanceColor) C.mesh.instanceColor.needsUpdate = true;
    C.mesh.visible = count > 0;
  }
  function updateConfetti(dt) {
    const C = G.confetti; if (!C || !C.list.length) { if (C) C.mesh.visible = false; return; }
    const dummy = new T.Object3D(), drag = Math.exp(-1.8 * dt);
    const alive = [];
    for (let i = 0; i < C.list.length; i++) {
      const p = C.list[i]; p.life -= dt;
      if (p.life <= 0) continue;
      // Light paper pieces: quick air drag, slow flutter, gentle gravity.
      p.vx *= drag; p.vz *= drag;
      p.vy = p.vy * Math.exp(-0.55 * dt) - 1.2 * dt;
      p.sway += dt * p.spin * 3.2;
      p.x += (p.vx + Math.cos(p.sway) * 0.5) * dt;
      p.z += (p.vz + Math.sin(p.sway * 0.85) * 0.45) * dt;
      p.y += p.vy * dt;
      p.rx += p.sx * dt; p.ry += p.sy * dt; p.rz += p.sz * dt;
      alive.push(p);
    }
    C.list = alive;
    if (!alive.length) { C.mesh.visible = false; return; }
    for (let i = 0; i < alive.length; i++) {
      const p = alive[i], fade = Math.min(1, p.life / 0.5);
      dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(p.rx, p.ry, p.rz);
      dummy.scale.set(p.size * p.aspect * fade, p.size * fade, 1); dummy.updateMatrix();
      C.mesh.setMatrixAt(i, dummy.matrix);
    }
    C.mesh.count = alive.length;
    C.mesh.instanceMatrix.needsUpdate = true;
    C.mesh.visible = true;
  }
  function spawnParticles(pos, count, opts) {
    const P = G.particles; opts = opts || {};
    for (let i = 0; i < count; i++) {
      if (P.list.length >= P.max) P.list.shift();
      const a = Math.random() * TAU, sp = (opts.speed !== undefined ? opts.speed : 4) * (0.35 + Math.random() * 0.8);
      const col = new T.Color(opts.colors[Math.floor(Math.random() * opts.colors.length)]);
      P.list.push({
        x: pos.x, y: pos.y + (opts.yOff || 0), z: pos.z,
        vx: Math.cos(a) * sp * (opts.flat || 1), vz: Math.sin(a) * sp * (opts.flat || 1),
        vy: (opts.up !== undefined ? opts.up : 3) * (0.4 + Math.random() * 0.9),
        life: (opts.life || 0.9) * (0.55 + Math.random() * 0.6), maxLife: opts.life || 0.9, r: col.r, g: col.g, b: col.b, grav: opts.grav !== undefined ? opts.grav : 9
      });
    }
  }
  function updateParticles(dt) {
    const P = G.particles; if (!P.list.length) { P.geo.setDrawRange(0, 0); return; }
    const alive = [];
    for (let i = 0; i < P.list.length; i++) {
      const p = P.list[i]; p.life -= dt;
      if (p.life <= 0) continue;
      p.vy -= p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; alive.push(p);
    }
    P.list = alive;
    const n = Math.min(alive.length, P.max);
    for (let i = 0; i < n; i++) {
      const p = alive[i], k = clamp01(p.life / p.maxLife), fade = Math.min(1, k * 2.4);
      P.pos[i * 3] = p.x; P.pos[i * 3 + 1] = p.y; P.pos[i * 3 + 2] = p.z;
      P.col[i * 3] = p.r * fade; P.col[i * 3 + 1] = p.g * fade; P.col[i * 3 + 2] = p.b * fade;
    }
    P.geo.setDrawRange(0, n);
    P.geo.attributes.position.needsUpdate = true; P.geo.attributes.color.needsUpdate = true;
  }

  function buildWindMotes() {
    const N = TIMING_AND_FX_SETTINGS.WIND_MOTE_COUNT, geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(new Float32Array(N * 3), 3));
    const mat = new T.PointsMaterial({ map: G.dotTex, size: 0.24, color: 0xfff1d8, transparent: true, opacity: 0.32, depthWrite: false, sizeAttenuation: true });
    const pts = new T.Points(geo, mat); pts.frustumCulled = false; G.scene.add(pts);
    const seeds = [];
    for (let i = 0; i < N; i++) seeds.push({ x: (Math.random() - 0.5) * 56, y: 0.6 + Math.random() * 10, z: (Math.random() - 0.5) * 56, sp: 0.5 + Math.random() * 0.8 });
    G.windMotes = { pts, geo, mat, seeds, center: new T.Vector3(0, 5, 0) };
  }
  function updateWindMotes(dt) {
    const W = G.windMotes; if (!G.hole || G.state === 'title') { W.pts.visible = false; return; }
    W.pts.visible = true;
    const h = G.hole, b = G.ball, dir = aimDir();
    const target = new T.Vector3(b.pos.x + dir.x * 20, Math.max(4, b.pos.y + 3), b.pos.z + dir.z * 20);
    W.center.lerp(target, 1 - Math.exp(-2.5 * dt));
    const wx = h.wind.x * 0.55, wz = h.wind.z * 0.55;
    const arr = W.geo.attributes.position.array;
    for (let i = 0; i < W.seeds.length; i++) {
      const s = W.seeds[i]; s.x += wx * s.sp * dt; s.z += wz * s.sp * dt; s.y += Math.sin(G.time * 0.7 + i) * 0.12 * dt;
      if (s.x > 28) s.x -= 56; if (s.x < -28) s.x += 56; if (s.z > 28) s.z -= 56; if (s.z < -28) s.z += 56;
      arr[i * 3] = W.center.x + s.x; arr[i * 3 + 1] = W.center.y + s.y; arr[i * 3 + 2] = W.center.z + s.z;
    }
    W.geo.attributes.position.needsUpdate = true;
  }

  /* ───────────── Golfer (stylised low-poly) ───────────── */
  function limbBetween(a, b, r, mat, radial) {
    const dir = new T.Vector3().subVectors(b, a), len = dir.length();
    const geo = new T.CapsuleGeometry(r, Math.max(0.01, len - r * 1.4), 3, radial || 8);
    const mesh = new T.Mesh(geo, mat);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dir.normalize());
    return mesh;
  }
  function updateGolfer(dt) {
    // No golfer body: the camera follows the ball directly. Kept as a no-op so the
    // per-frame call site can stay unchanged.
  }

  /* ───────────── Best score & audio toggle ───────────── */
  function readBest() {
    try {
      const raw = localStorage.getItem(BEST_KEY); if (!raw) return null;
      const b = JSON.parse(raw); return (b && typeof b.diff === 'number') ? b : null;
    } catch (e) { return null; }
  }
  function writeBest(b) { try { localStorage.setItem(BEST_KEY, JSON.stringify(b)); } catch (e) { /* ignore */ } }
  function readRounds() { try { return parseInt(localStorage.getItem(ROUNDS_KEY) || '0', 10) || 0; } catch (e) { return 0; } }
  function addRound() { const n = readRounds() + 1; try { localStorage.setItem(ROUNDS_KEY, String(n)); } catch (e) { /* ignore */ } return n; }
  function updateSoundUI() {
    document.body.classList.toggle('is-muted', G.audio.muted);
    dom.soundButtons.forEach((b) => {
      const label = b.querySelector('.sound-label'); if (label) label.textContent = G.audio.muted ? 'Sound off' : 'Sound on';
      b.setAttribute('aria-label', G.audio.muted ? 'Unmute sound' : 'Mute sound');
    });
  }
  function toggleSound() {
    if (!G.audio.ctx) G.audio.init();
    G.audio.toggleMute(); updateSoundUI(); if (!G.audio.muted) G.audio.ui();
  }

  /* ───────────── HUD helpers ───────────── */
  function setHint(html, hot) {
    // In-game control hints removed: no on-screen hint text is shown during play.
  }
  function showToast(text, type, ms) {
    dom.toastText.textContent = text;
    dom.toast.className = 'toast is-show' + (type === 'good' ? ' is-good' : type === 'bad' ? ' is-bad' : '');
    clearTimeout(G.toastTimer);
    G.toastTimer = setTimeout(() => dom.toast.classList.remove('is-show'), ms || TIMING_AND_FX_SETTINGS.DEFAULT_TOAST_MS);
  }
  function showHoleIntro() {
    const h = G.hole, d = h.def;
    dom.hiKicker.textContent = 'Hole ' + String(d.id).padStart(2, '0') + ' · Par ' + d.par;
    dom.hiName.textContent = d.name;
    dom.hiSub.textContent = d.yards + ' yards · ' + d.blurb.split('.')[0].toLowerCase();
    dom.holeIntro.classList.add('is-show');
    clearTimeout(G.introTimer);
    G.introTimer = setTimeout(() => dom.holeIntro.classList.remove('is-show'), TIMING_AND_FX_SETTINGS.HOLE_INTRO_BANNER_MS);
  }
  function updateScoreHud() {
    const scores = G.round.scores;
    let strokes = 0, par = 0, played = 0;
    for (let i = 0; i < HOLES.length; i++) {
      if (scores[i] !== null && scores[i] !== undefined) { strokes += scores[i]; par += HOLES[i].par; played++; }
    }
    dom.hudScore.textContent = formatRel(strokes - par);
    dom.hudScore.className = (strokes - par < 0) ? 'score-good' : (strokes - par > 0 ? 'score-bad' : '');
    dom.hudThru.textContent = played === 0 ? 'Tee ' + (G.holeIndex + 1) : (played >= HOLES.length ? 'Round complete' : 'Thru ' + played);
  }
  function updateHoleHud() {
    const h = G.hole, d = h.def;
    dom.hudHoleNum.textContent = String(d.id).padStart(2, '0');
    dom.hudHoleName.textContent = d.name;
    dom.hudPar.textContent = 'Par ' + d.par;
    dom.hudYards.textContent = d.yards + ' yds';
    dom.hudStrokes.textContent = G.holeStrokes;
    updateScoreHud();
  }
  function updateWindHud() {
    if (!G.hole) return;
    const h = G.hole, dir = aimDir(), right = rightOf(dir);
    const forward = h.wind.x * dir.x + h.wind.z * dir.z, rt = h.wind.x * right.x + h.wind.z * right.z;
    const angle = Math.atan2(rt, forward);
    dom.windArrow.style.transform = 'rotate(' + (angle * 180 / Math.PI).toFixed(1) + 'deg)';
    dom.windSpeed.textContent = Math.round(h.wind.speed) + ' mph';
    let desc;
    if (Math.abs(forward) > Math.abs(rt) * 1.25) desc = forward > 0.3 ? 'Helping' : (forward < -0.3 ? 'In your face' : 'Still');
    else desc = rt > 0 ? 'L → R' : 'R → L';
    dom.windDesc.textContent = desc;
  }
  function updateClubHud() {
    const club = currentClub();
    dom.clubName.textContent = club.name;
    if (club.id === 'putter') dom.clubMeta.textContent = 'Pick your pace · rolls out';
    else dom.clubMeta.textContent = club.carry + ' yd carry · ' + (G.autoClub ? 'auto' : 'manual');
  }
  function updateLieHud() {
    const s = G.hole.surfaceAt(G.ball.pos.x, -G.ball.pos.z);
    dom.hudLie.textContent = (SURFS[s] || SURFS.rough).label;
    dom.hudStrokes.textContent = G.holeStrokes;
    dom.mapDistance.textContent = Math.round(distToPin()) + ' yd';
  }
  function updatePowerUI(power) {
    const pct = power === undefined ? G.charge.power : power;
    dom.powerFill.style.width = pct + '%'; dom.powerKnob.style.left = pct + '%';
    dom.powerPct.textContent = Math.round(pct) + '%';
    const charging = G.state === 'charging', pure = charging && pct >= SWEET_MIN;
    dom.powerWrap.classList.toggle('is-charging', charging);
    dom.powerWrap.classList.toggle('is-pure', pure);
    dom.powerLabel.textContent = charging ? (pure ? 'Pure window' : 'Charging') : 'Power';
  }
  function updateAimBase() {
    const h = G.hole, b = G.ball;
    G.aimBaseYaw = Math.atan2(h.pinX - b.pos.x, b.pos.z - (-h.pinT));
    G.aimYaw = G.aimBaseYaw + G.aimOffset;
  }

  /* ───────────── Minimap ───────────── */
  function renderMinimapBase() {
    const h = G.hole, mi = h.mapInfo, W = MAP_W, H = MAP_H;
    const X = (x) => (x - mi.xMin) / (mi.xMax - mi.xMin) * W;
    const Y = (t) => H - (t - mi.tMin) / (mi.tMax - mi.tMin) * H;
    G.mapFns = { X, Y, W, H, mi };
    // Drawn at 3× resolution so the fullscreen map stays crisp when zoomed.
    const c = document.createElement('canvas'); c.width = W * MAP_RES; c.height = H * MAP_RES; const ctx = c.getContext('2d'); ctx.scale(MAP_RES, MAP_RES);
    const ell = (x, t, rx, rt, fill) => {
      ctx.beginPath(); ctx.ellipse(X(x), Y(t), Math.max(1, rx / (mi.xMax - mi.xMin) * W), Math.max(1, rt / (mi.tMax - mi.tMin) * H), 0, 0, TAU);
      ctx.fillStyle = fill; ctx.fill();
    };
    if (h.island) {
      ctx.fillStyle = SOLID_COLOR_PALETTE.OCEAN; ctx.fillRect(0, 0, W, H);
      const isl = h.island;
      ell(0, (isl.teeBack + isl.gapStart) / 2, (isl.teeRight - isl.teeLeft) / 2, (isl.gapStart - isl.teeBack) / 2 + 20, SOLID_COLOR_PALETTE.ROUGH);
      ell(0, (isl.teeBack + isl.gapStart) / 2, (isl.teeRight - isl.teeLeft) / 2 - 7, (isl.gapStart - isl.teeBack) / 2 + 11, SOLID_COLOR_PALETTE.FAIRWAY_FRINGE);
      // Draw every island lobe so oval, S, L and kidney shorelines match the 3D terrain.
      const lobes = (isl.lobes && isl.lobes.length) ? isl.lobes : [{ dx: 0, dt: 0, rx: isl.rx, rt: isl.rt }];
      lobes.forEach((lb) => ell(h.gx + lb.dx, h.gt + lb.dt, lb.rx, lb.rt, SOLID_COLOR_PALETTE.ROUGH));
      lobes.forEach((lb) => ell(h.gx + lb.dx, h.gt + lb.dt, Math.max(2, lb.rx - 4), Math.max(2, lb.rt - 4), SOLID_COLOR_PALETTE.FAIRWAY_FRINGE));
      // Explicit island label so the hole reads as land surrounded by sea on both maps.
      ctx.save();
      ctx.fillStyle = 'rgba(255,246,225,.92)';
      ctx.font = '700 ' + Math.max(9, Math.round(W * 0.035)) + 'px Manrope, Arial, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const label = 'ISLAND';
      const lw = ctx.measureText(label).width;
      const lx = X(h.gx), ly = Y(h.gt);
      ctx.fillStyle = 'rgba(6,26,22,.55)';
      ctx.beginPath(); ctx.roundRect(lx - lw / 2 - 7, ly - 9, lw + 14, 18, 9); ctx.fill();
      ctx.fillStyle = 'rgba(255,246,225,.95)';
      ctx.fillText(label, lx, ly + 0.5);
      ctx.restore();
    } else {
      ctx.fillStyle = SOLID_COLOR_PALETTE.ROUGH; ctx.fillRect(0, 0, W, H);
    }
    // optional flower field meadow
    if (h.def.flowerField) {
      const ff = h.def.flowerField;
      ell(ff.x, ff.t, ff.rx, ff.rt, SOLID_COLOR_PALETTE.FLOWER_FIELD_GROUND);
      const ffRng = mulberry32(ff.seed + 31);
      const cssColors = FLOWER_FIELD_SETTINGS.BLOSSOM_COLORS_CSS;
      for (let i = 0; i < 24; i++) {
        const angle = ffRng() * TAU;
        const dist = Math.sqrt(ffRng()) * 0.88;
        ctx.fillStyle = cssColors[Math.floor(ffRng() * cssColors.length)];
        ctx.beginPath();
        ctx.arc(X(ff.x + Math.cos(angle) * ff.rx * dist), Y(ff.t + Math.sin(angle) * ff.rt * dist), 2.3, 0, TAU);
        ctx.fill();
      }
    }
    // fairway (solid flat layers)
    if (!h.def.noFairway) {
      const trace = (extra, fill) => {
        ctx.beginPath(); let first = true;
        for (let t = h.def.fwStart - 2; t <= h.gt; t += 5) {
          const x = h.centerX(t) - (h.fwHalf(t) + extra), px = X(x), py = Y(t);
          first ? ctx.moveTo(px, py) : ctx.lineTo(px, py); first = false;
        }
        for (let t = h.gt; t >= h.def.fwStart - 2; t -= 5) ctx.lineTo(X(h.centerX(t) + h.fwHalf(t) + extra), Y(t));
        ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
      };
      trace(4.5, SOLID_COLOR_PALETTE.FAIRWAY_FRINGE); trace(0, SOLID_COLOR_PALETTE.FAIRWAY);
    }
    // creeks & ponds (solid flat fills)
    h.creeks.forEach((cr) => {
      ctx.strokeStyle = SOLID_COLOR_PALETTE.WATER_SURFACE; ctx.lineCap = 'round'; ctx.lineWidth = 10;
      ctx.beginPath(); let first = true;
      for (let x = h.centerX(cr.t) - 58; x <= h.centerX(cr.t) + 58; x += 4) { const px = X(x), py = Y(h.creekT(cr, x)); first ? ctx.moveTo(px, py) : ctx.lineTo(px, py); first = false; }
      ctx.stroke();
    });
    h.ponds.forEach((p) => { ell(p.x, p.t, p.rx + 2, p.rt + 2, SOLID_COLOR_PALETTE.WATER_BANK); ell(p.x, p.t, p.rx, p.rt, SOLID_COLOR_PALETTE.WATER_SURFACE); });
    // green complex (solid flat layers)
    ell(h.gx, h.gt, h.green.rx * 1.26, h.green.rt * 1.28, SOLID_COLOR_PALETTE.GREEN_FRINGE);
    ell(h.gx, h.gt, h.green.rx * 1.08, h.green.rt * 1.1, SOLID_COLOR_PALETTE.GREEN_COLLAR);
    ell(h.gx, h.gt, h.green.rx, h.green.rt, SOLID_COLOR_PALETTE.GREEN);
    // bunkers (solid flat layers)
    h.bunkers.forEach((b) => { ell(b.x, b.t, b.rx, b.rt, SOLID_COLOR_PALETTE.BUNKER_RIM); ell(b.x - b.rx * 0.12, b.t - b.rt * 0.1, b.rx * 0.74, b.rt * 0.74, SOLID_COLOR_PALETTE.BUNKER_SAND); });
    // tee complex (solid flat layers)
    ell(0, 0, 5.3, 8.2, SOLID_COLOR_PALETTE.TEE_FRINGE); ell(0, 0, 4.3, 6.9, SOLID_COLOR_PALETTE.TEE);
    // decorative tiny trees (static solid dots outside fairway)
    if (h.trees && h.trees.length) {
      ctx.fillStyle = SOLID_COLOR_PALETTE.TREE_DOT;
      for (let i = 0; i < h.trees.length; i += 3) {
        const tr = h.trees[i], px = X(tr.x), py = Y(tr.t);
        if (px < 0 || px > W || py < 0 || py > H) continue;
        ctx.beginPath(); ctx.arc(px, py, tr.type === 'cypress' ? 2.2 : 2.8, 0, TAU); ctx.fill();
      }
    }
    G.mapBase = c;
  }

  // Dynamic markers shared by the HUD minimap and the fullscreen map.
  // tf maps logical map coordinates (360×440) into canvas pixels: px = ox + X*s, py = oy + Y*s.
  function drawMapDynamic(ctx, tf, pulseTime) {
    const f = G.mapFns, h = G.hole, b = G.ball, k = tf.k || 1;
    const SX = (x) => tf.ox + f.X(x) * tf.s, SY = (t) => tf.oy + f.Y(t) * tf.s;
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // played route
    const pts = G.pathPts.slice(); pts.push({ x: b.pos.x, t: -b.pos.z });
    if (pts.length > 1) {
      ctx.strokeStyle = 'rgba(255,246,225,.76)'; ctx.lineWidth = 2 * k; ctx.setLineDash([2 * k, 5 * k]);
      ctx.beginPath(); pts.forEach((p, i) => { const px = SX(p.x), py = SY(p.t); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }); ctx.stroke(); ctx.setLineDash([]);
    }
    // aim line & landing spot
    if ((G.state === 'aim' || G.state === 'charging') && G.preview) {
      const pv = G.preview; ctx.strokeStyle = 'rgba(255,224,160,.92)'; ctx.lineWidth = 2 * k; ctx.setLineDash([4 * k, 5 * k]);
      ctx.beginPath(); ctx.moveTo(SX(b.pos.x), SY(-b.pos.z)); ctx.lineTo(SX(pv.landX), SY(pv.landT)); ctx.stroke(); ctx.setLineDash([]);
      const lx = SX(pv.landX), ly = SY(pv.landT);
      ctx.fillStyle = pv.hazard ? 'rgba(255,130,98,.95)' : 'rgba(255,227,165,.95)';
      ctx.beginPath(); ctx.arc(lx, ly, 3.6 * k, 0, TAU); ctx.fill();
      if (tf.ring) {
        ctx.strokeStyle = pv.hazard ? 'rgba(255,130,98,.85)' : 'rgba(255,224,160,.85)'; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.arc(lx, ly, 9 * k, 0, TAU); ctx.stroke();
      }
    }
    // pin flag
    const px = SX(h.pinX), py = SY(h.pinT);
    ctx.strokeStyle = '#fff7e6'; ctx.lineWidth = 1.8 * k; ctx.beginPath(); ctx.moveTo(px, py + 2 * k); ctx.lineTo(px, py - 13 * k); ctx.stroke();
    ctx.fillStyle = '#ef7f5d'; ctx.beginPath(); ctx.moveTo(px, py - 13 * k); ctx.lineTo(px + 12 * k, py - 9 * k); ctx.lineTo(px, py - 4.5 * k); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff7e6'; ctx.beginPath(); ctx.arc(px, py + 2 * k, 2.2 * k, 0, TAU); ctx.fill();
    // ball marker
    const bx = SX(b.pos.x), by = SY(-b.pos.z), pulse = 2.2 + Math.sin((pulseTime !== undefined ? pulseTime : G.time) * 4.2) * 0.8;
    ctx.strokeStyle = 'rgba(255,255,255,.38)'; ctx.lineWidth = 1.5 * k; ctx.beginPath(); ctx.arc(bx, by, (7 + pulse) * k, 0, TAU); ctx.stroke();
    ctx.fillStyle = 'rgba(8,32,26,.9)'; ctx.beginPath(); ctx.arc(bx, by, 5.4 * k, 0, TAU); ctx.fill();
    ctx.fillStyle = '#fff9ea'; ctx.beginPath(); ctx.arc(bx, by, 3.3 * k, 0, TAU); ctx.fill();
  }

  function drawMinimap() {
    if (!G.hole || !G.mapBase) return;
    const ctx = dom.minimap.getContext('2d'), f = G.mapFns, h = G.hole;
    ctx.clearRect(0, 0, f.W, f.H); ctx.drawImage(G.mapBase, 0, 0, f.W, f.H);
    drawMapDynamic(ctx, { ox: 0, oy: 0, s: 1, k: 1 });
    // wind arrow in the corner (map orientation; up = toward the green)
    const wx = h.wind.x, wz = h.wind.z, mag = Math.hypot(wx, wz) || 1;
    const ax = 28, ay = f.H - 28, len = 9 + Math.min(8, h.wind.speed * 0.8);
    const ux = wx / mag, uz = wz / mag;
    ctx.strokeStyle = 'rgba(255,246,225,.85)'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(ax - ux * len, ay - uz * len); ctx.lineTo(ax + ux * len, ay + uz * len); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ax + ux * len, ay + uz * len); ctx.lineTo(ax + ux * len - ux * 5 - uz * 4, ay + uz * len - uz * 5 + ux * 4); ctx.lineTo(ax + ux * len - ux * 5 + uz * 4, ay + uz * len - uz * 5 - ux * 4); ctx.closePath(); ctx.fillStyle = 'rgba(255,246,225,.85)'; ctx.fill();
  }

  /* ───────────── Fullscreen hole map (pan + zoom) ───────────── */
  function roundRectPath(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r); ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }
  function updateMapZoomUI() {
    const mo = G.mo; if (!mo) return;
    dom.moZoomLevel.textContent = (mo.s / mo.fit).toFixed(1) + '×';
    dom.moZoomIn.disabled = mo.s >= mo.maxS - 0.002;
    dom.moZoomOut.disabled = mo.s <= mo.minS + 0.002;
  }
  function mapFit() {
    const mo = G.mo, f = G.mapFns; if (!mo || !f) return;
    const availW = Math.max(60, mo.w - mo.sidePad * 2), availH = Math.max(60, mo.availH);
    const fit = Math.min(availW / f.W, availH / f.H);
    mo.fit = fit; mo.minS = fit; mo.maxS = fit * MAP_SETTINGS.FULLSCREEN_MAX_ZOOM_MULTIPLIER; mo.s = fit;
    mo.ox = (mo.w - f.W * fit) / 2; mo.oy = mo.availTop + (availH - f.H * fit) / 2;
  }
  function mapClamp() {
    const mo = G.mo, f = G.mapFns; if (!mo || !f) return;
    const mw = f.W * mo.s, mh = f.H * mo.s, availW = mo.w - mo.sidePad * 2, availH = mo.availH;
    if (mw <= availW) mo.ox = (mo.w - mw) / 2;
    else { const keepX = Math.min(mw * 0.5, Math.max(70, Math.min(150, availW * 0.26))); mo.ox = clamp(mo.ox, keepX - mw, mo.w - keepX); }
    if (mh <= availH) mo.oy = mo.availTop + (availH - mh) / 2;
    else { const keepY = Math.min(mh * 0.5, Math.max(70, Math.min(150, availH * 0.26))); mo.oy = clamp(mo.oy, keepY - mh, mo.h - keepY); }
  }
  function mapZoomAt(px, py, factor) {
    const mo = G.mo; if (!mo) return;
    const ns = clamp(mo.s * factor, mo.minS, mo.maxS);
    if (Math.abs(ns - mo.s) < 0.0001) return;
    const mx = (px - mo.ox) / mo.s, my = (py - mo.oy) / mo.s;
    mo.s = ns; mo.ox = px - mx * ns; mo.oy = py - my * ns;
    mapClamp(); updateMapZoomUI();
  }
  function mapResetView() {
    const mo = G.mo; if (!mo) return;
    mapFit(); mapClamp(); updateMapZoomUI();
  }
  function layoutFullMap(preserve) {
    const mo = G.mo; if (!mo) return;
    const f = G.mapFns;
    // Remember what is under the centre of the viewing area so a resize keeps the view.
    let keepRatio = 1, keepMx = 0.5, keepMy = 0.5;
    if (preserve && f && mo.fit > 0) {
      keepRatio = mo.s / mo.fit;
      const cy = mo.availTop + mo.availH / 2;
      keepMx = ((mo.w / 2) - mo.ox) / mo.s; keepMy = (cy - mo.oy) / mo.s;
    }
    const w = window.innerWidth, h = window.innerHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
    mo.w = w; mo.h = h; mo.dpr = dpr;
    dom.moCanvas.width = Math.max(1, Math.round(w * dpr)); dom.moCanvas.height = Math.max(1, Math.round(h * dpr));
    mo.ctx = dom.moCanvas.getContext('2d');
    const topH = dom.moTop ? dom.moTop.offsetHeight : 80, footH = dom.moFoot ? dom.moFoot.offsetHeight : 60;
    mo.availTop = topH + 10; mo.availH = Math.max(80, h - topH - footH - 20);
    mo.sidePad = Math.max(12, Math.min(46, w * 0.03));
    mapFit();
    if (preserve && f) {
      mo.s = clamp(mo.fit * keepRatio, mo.minS, mo.maxS);
      mo.ox = w / 2 - keepMx * mo.s;
      mo.oy = mo.availTop + mo.availH / 2 - keepMy * mo.s;
    }
    mapClamp(); updateMapZoomUI();
  }
  function renderFullMap() {
    const mo = G.mo, f = G.mapFns; if (!mo || !mo.ctx || !f || !G.mapBase) return;
    const ctx = mo.ctx, w = mo.w, h = mo.h, dpr = mo.dpr;
    const mw = f.W * mo.s, mh = f.H * mo.s, r = Math.min(28, 14 + mo.fit * 8);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    // soft drop shadow under the map sheet
    ctx.save(); ctx.shadowColor = 'rgba(0, 0, 0, .55)'; ctx.shadowBlur = 42; ctx.shadowOffsetY = 16;
    roundRectPath(ctx, mo.ox, mo.oy, mw, mh, r); ctx.fillStyle = '#244f45'; ctx.fill(); ctx.restore();
    // the map sheet with its live markers
    ctx.save(); roundRectPath(ctx, mo.ox, mo.oy, mw, mh, r); ctx.clip();
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(G.mapBase, mo.ox, mo.oy, mw, mh);
    drawMapDynamic(ctx, { ox: mo.ox, oy: mo.oy, s: mo.s, k: clamp(mo.s / mo.fit * 0.55 + 0.55, 1.05, 1.75), ring: true }, performance.now() / 1000);
    ctx.restore();
    // hairline frame
    ctx.strokeStyle = 'rgba(245,239,224,.3)'; ctx.lineWidth = 1.5; roundRectPath(ctx, mo.ox + 0.75, mo.oy + 0.75, mw - 1.5, mh - 1.5, r); ctx.stroke();
  }
  function mapPointInSheet(px, py) {
    const mo = G.mo, f = G.mapFns; if (!mo || !f) return false;
    return px >= mo.ox && px <= mo.ox + f.W * mo.s && py >= mo.oy && py <= mo.oy + f.H * mo.s;
  }
  function mapSetZoom(factor, px, py) {
    const mo = G.mo; if (!mo) return;
    mapZoomAt(px === undefined ? mo.w / 2 : px, py === undefined ? mo.availTop + mo.availH / 2 : py, factor);
  }
  function openFullMap() {
    if (!G.hole || !G.mapBase || G.mapOpen || modalOpen()) return;
    if (G.state !== 'aim' && G.state !== 'charging' && G.state !== 'intro') return;
    wakeAudio();
    if (G.state === 'charging') cancelCharge();
    G.mapOpen = true;
    G.mo = { w: 1, h: 1, dpr: 1, s: 1, fit: 1, minS: 1, maxS: 1, ox: 0, oy: 0, sidePad: 20, availTop: 90, availH: 400, ctx: null, pointers: new Map(), dragging: false, moved: false, pinchDist: 0, pinchZoom: 1, pinchMx: 0, pinchMy: 0, startX: 0, startY: 0, startOx: 0, startOy: 0 };
    const h = G.hole, d = h.def;
    dom.moNum.textContent = String(d.id).padStart(2, '0');
    dom.moName.textContent = d.name;
    dom.moSub.textContent = 'Par ' + d.par + ' · ' + d.yards + ' yds · ' + Math.round(distToPin()) + ' yd to pin';
    dom.moWindArrow.style.transform = 'rotate(' + (Math.atan2(h.wind.x, -h.wind.z) * 180 / Math.PI).toFixed(1) + 'deg)';
    dom.moWindText.textContent = 'Wind ' + Math.round(h.wind.speed) + ' mph';
    dom.moHint.innerHTML = isCoarse()
      ? 'Drag to pan · Pinch to zoom · <b>✕</b> to close'
      : 'Drag to pan · Scroll or pinch to zoom · <kbd>+</kbd> <kbd>−</kbd> zoom · <kbd>R</kbd> reset · <kbd>Esc</kbd> to close';
    dom.moRoot.classList.remove('is-hidden'); dom.moStage.classList.remove('is-dragging');
    layoutFullMap(false);
    try { dom.moClose.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    A.ui();
  }
  function closeFullMap() {
    if (!G.mapOpen) return;
    G.mapOpen = false; G.mo = null;
    dom.moRoot.classList.add('is-hidden'); dom.moStage.classList.remove('is-dragging');
    try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e) { /* ignore */ }
    if (G.state === 'aim') { G.previewKey = ''; updatePreview(true); }
    A.ui();
  }
  // Pan / zoom / pinch / wheel / keyboard controls for the fullscreen map.
  function bindFullMapInput() {
    const stage = dom.moStage; if (!stage) return;
    const localPt = (e) => { const r = stage.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const beginPan = (p) => {
      const mo = G.mo; if (!mo) return;
      mo.dragging = true; mo.moved = false; mo.downX = p.x; mo.downY = p.y; mo.downIn = mapPointInSheet(p.x, p.y);
      mo.startX = p.x; mo.startY = p.y; mo.startOx = mo.ox; mo.startOy = mo.oy;
    };
    const beginPinch = () => {
      const mo = G.mo, pts = Array.from(mo.pointers.values()); if (!mo || pts.length < 2) return;
      const a = pts[0], b = pts[1];
      mo.dragging = false; stage.classList.remove('is-dragging'); mo.moved = true;
      mo.pinchDist = Math.max(8, Math.hypot(a.x - b.x, a.y - b.y));
      mo.pinchZoom = mo.s; mo.pinchMx = (a.x + b.x) / 2; mo.pinchMy = (a.y + b.y) / 2;
      mo.pinchMapX = (mo.pinchMx - mo.ox) / mo.s; mo.pinchMapY = (mo.pinchMy - mo.oy) / mo.s;
    };
    stage.addEventListener('pointerdown', (e) => {
      const mo = G.mo; if (!G.mapOpen || !mo) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      const p = localPt(e);
      try { stage.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      mo.pointers.set(e.pointerId, p);
      if (mo.pointers.size === 1) beginPan(p);
      else if (mo.pointers.size === 2) beginPinch();
    }, { passive: false });
    stage.addEventListener('pointermove', (e) => {
      const mo = G.mo; if (!G.mapOpen || !mo || !mo.pointers.has(e.pointerId)) return;
      e.preventDefault();
      const p = localPt(e); mo.pointers.set(e.pointerId, p);
      if (mo.pointers.size >= 2) {
        const pts = Array.from(mo.pointers.values()), a = pts[0], b = pts[1];
        const d = Math.max(8, Math.hypot(a.x - b.x, a.y - b.y)), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        const ns = clamp(mo.pinchZoom * d / mo.pinchDist, mo.minS, mo.maxS);
        mo.s = ns; mo.ox = mx - mo.pinchMapX * ns; mo.oy = my - mo.pinchMapY * ns;
        mapClamp(); updateMapZoomUI();
      } else if (mo.dragging) {
        const dx = p.x - mo.startX, dy = p.y - mo.startY;
        if (!mo.moved && Math.hypot(p.x - mo.downX, p.y - mo.downY) > 5) { mo.moved = true; stage.classList.add('is-dragging'); }
        if (mo.moved) { mo.ox = mo.startOx + dx; mo.oy = mo.startOy + dy; mapClamp(); }
      }
    }, { passive: false });
    const endPointer = (e, cancelled) => {
      const mo = G.mo; if (!mo || !mo.pointers.has(e.pointerId)) return;
      const p = mo.pointers.get(e.pointerId), wasSingle = mo.pointers.size === 1;
      mo.pointers.delete(e.pointerId);
      try { stage.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      if (mo.pointers.size === 1) { beginPinchGuard(); }
      else if (mo.pointers.size === 0) {
        mo.dragging = false; stage.classList.remove('is-dragging');
        // A plain tap on the dimmed area outside the map sheet closes the map.
        if (!cancelled && wasSingle && !mo.moved && !mo.downIn && !mapPointInSheet(p.x, p.y)) closeFullMap();
      }
    };
    const beginPinchGuard = () => {
      // One finger lifted after a pinch: continue panning with the remaining finger.
      const mo = G.mo, pts = Array.from(mo.pointers.values()); if (!mo || !pts.length) return;
      const a = pts[0]; beginPan(a); mo.moved = true; mo.downIn = true; stage.classList.add('is-dragging');
    };
    stage.addEventListener('pointerup', (e) => endPointer(e, false));
    stage.addEventListener('pointercancel', (e) => endPointer(e, true));
    stage.addEventListener('lostpointercapture', (e) => { const mo = G.mo; if (mo && mo.pointers.has(e.pointerId)) endPointer(e, true); });
    stage.addEventListener('wheel', (e) => {
      if (!G.mapOpen || !G.mo) return;
      e.preventDefault();
      const dy = clamp(e.deltaY, -240, 240);
      const factor = Math.exp(-dy * (e.ctrlKey ? 0.0075 : 0.0019));
      const p = localPt(e); mapZoomAt(p.x, p.y, factor);
    }, { passive: false });
    stage.addEventListener('dblclick', (e) => {
      const mo = G.mo; if (!G.mapOpen || !mo) return;
      e.preventDefault();
      const p = localPt(e);
      if (mo.s / mo.fit > mo.maxS / mo.fit * 0.92) mapResetView(); else mapZoomAt(p.x, p.y, 1.9);
    });
    // Keep the browser from zooming the page on touch pinches over the overlay.
    stage.addEventListener('touchstart', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
    stage.addEventListener('touchmove', (e) => { if (G.mapOpen) e.preventDefault(); }, { passive: false });
    dom.moClose.addEventListener('click', () => closeFullMap());
    dom.moZoomIn.addEventListener('click', () => mapSetZoom(1.4));
    dom.moZoomOut.addEventListener('click', () => mapSetZoom(1 / 1.4));
    dom.moZoomReset.addEventListener('click', () => { mapResetView(); A.ui(); });
    dom.mapWrap.addEventListener('click', (e) => { e.preventDefault(); openFullMap(); });
    dom.mapWrap.addEventListener('keydown', (e) => {
      if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); e.stopPropagation(); openFullMap(); }
    });
  }

  /* ───────────── Club selection & aim preview ───────────── */
  function pickAutoClub() {
    const h = G.hole, b = G.ball, surf = h.surfaceAt(b.pos.x, -b.pos.z), d = distToPin();
    if (surf === 'green') return 4;
    if (surf === 'sand') return 3;
    if (d < 11 && (surf === 'fairway' || surf === 'tee')) return 4;
    if (d < 8 && surf === 'rough') return 3;
    // Try each full swing and prefer the club that finishes closest to the pin
    // without finding trouble (downhill holes, wind and water all count).
    const baseYaw = Math.atan2(h.pinX - b.pos.x, b.pos.z + h.pinT);
    let best = 3, bestScore = 1e9;
    for (let i = 0; i < 4; i++) {
      const club = CLUBS[i];
      let sim = null;
      try { sim = simulatePreview(club, 100, baseYaw, surf); } catch (err) { sim = null; }
      let score;
      if (sim) {
        const miss = Math.abs(sim.carry - d), over = sim.carry - d;
        score = miss + (sim.hazard ? 400 : 0) + (over > 4 ? over * 0.85 : 0);
        if (!sim.hazard && h.greenDist(sim.landX, sim.landT) < 1.0) score -= 8;
      } else {
        score = Math.abs(club.carry - d) + (i === 0 ? 15 : 0);
      }
      if (score < bestScore) { bestScore = score; best = i; }
    }
    return best;
  }
  function setAutoClub(silent) {
    const idx = pickAutoClub(); G.autoClub = true; G.clubIndex = idx; updateClubHud(); G.previewKey = ''; updatePreview(true);
    if (!silent) A.ui();
  }
  function cycleClub(delta) {
    if (!G.hole || (G.state !== 'aim' && G.state !== 'intro')) return;
    const surf = G.hole.surfaceAt(G.ball.pos.x, -G.ball.pos.z);
    if (surf === 'green') { showToast('Putter is the play on the green', '', 1500); A.ui(); return; }
    G.clubIndex = (G.clubIndex + delta + CLUBS.length) % CLUBS.length;
    G.autoClub = false; updateClubHud(); G.previewKey = ''; updatePreview(true); A.ui();
  }
  function makeLaunch(club, power, yaw, surf) {
    const S = SURFS[surf] || SURFS.rough, base = club.speed * (power / 100) * S.fw;
    const dx = Math.sin(yaw), dz = -Math.cos(yaw);
    if (club.id === 'putter' || !club.loft) return { vx: dx * base, vy: 0, vz: dz * base, putt: true };
    const a = club.loft * Math.PI / 180, c = Math.cos(a);
    return { vx: dx * base * c, vy: base * Math.sin(a), vz: dz * base * c, putt: false };
  }
  function simulatePreview(club, power, yaw, surf) {
    const h = G.hole, b = G.ball, startX = b.pos.x, startZ = b.pos.z, startT = -startZ;
    const launch = makeLaunch(club, power, yaw, surf);
    const pts = []; let x = startX, z = startZ, gy = h.heightAt(startX, startT), y = gy + BALL_R;
    let vx = launch.vx, vy = launch.vy, vz = launch.vz;
    let hazard = false, landX = startX, landT = startT, landY = gy, carry = 0, t = 0, firstLand = false;
    const windAx = h.wind.x * WIND_ACC, windAz = h.wind.z * WIND_ACC;
    const ob = (xx, tt) => (
      xx < -COURSE_SETTINGS.PREVIEW_BOUNDS_X_YARDS ||
      xx > COURSE_SETTINGS.PREVIEW_BOUNDS_X_YARDS ||
      tt < COURSE_SETTINGS.PREVIEW_BOUNDS_BEHIND_TEE_YARDS ||
      tt > h.yards + COURSE_SETTINGS.PREVIEW_BOUNDS_PAST_GREEN_YARDS
    );
    const wet = (xx, tt, yy) => {
      if (ob(xx, tt)) return true;
      if (h.heightAt(xx, tt) < SEA_LEVEL - 0.01 && yy <= SEA_LEVEL + BALL_R * 0.4) return true;
      const wy = h.waterAt(xx, tt); return wy !== null && yy <= wy + BALL_R * 0.4;
    };
    if (launch.putt) {
      const dt = 1 / 50; let sample = 0;
      for (let i = 0; i < 620; i++) {
        const sp = Math.hypot(vx, vz); if (sp < 0.12) break;
        const tt = -z, curSurf = h.surfaceAt(x, tt), S = SURFS[curSurf] || SURFS.rough;
        const e = 0.6, nx = (h.heightAt(x + e, tt) - h.heightAt(x - e, tt)) / (2 * e), nt = (h.heightAt(x, tt + e) - h.heightAt(x, tt - e)) / (2 * e);
        vx += -GRAV * nx * dt; vz += GRAV * nt * dt;
        const s2 = Math.hypot(vx, vz); if (s2 < 0.01) break;
        const dec = S.roll * GRAV * dt; const ns = Math.max(0, s2 - dec); vx *= ns / s2; vz *= ns / s2;
        x += vx * dt; z += vz * dt; t += dt; const g2 = h.heightAt(x, -z); y = g2 + BALL_R;
        if (wet(x, -z, y)) { hazard = true; landX = x; landT = -z; landY = g2; carry = Math.hypot(x - startX, z - startZ); break; }
        if (++sample % 3 === 0) { pts.push(x, y + 0.08, z); landX = x; landT = -z; landY = g2; carry = Math.hypot(x - startX, z - startZ); }
        if (pts.length / 3 >= 90) break;
      }
      landX = x; landT = -z; landY = h.heightAt(x, -z); carry = Math.hypot(x - startX, z - startZ);
      if (pts.length === 0) pts.push(startX, y + 0.1, startZ, x, landY + 0.1, z);
      return { points: pts, landX, landT, landY, carry, hazard, putt: true, time: t };
    }
    const dt = 1 / 60; let sample = 0, tSince = 0;
    for (let i = 0; i < 520; i++) {
      const sp = Math.hypot(vx, vy, vz), k = DRAG * sp;
      vx += (-k * vx + windAx) * dt; vy += (-GRAV - k * vy) * dt; vz += (-k * vz + windAz) * dt;
      // Wind curve in the preview so the aim arc matches the real ball flight.
      const hs = Math.hypot(vx, vz);
      if (hs > 0.01) {
        const tx = vx / hs, tz = vz / hs;
        const rx = -tz, rz = tx;
        const cross = h.wind.x * rx + h.wind.z * rz;
        const curve = WIND_CURVE * cross * hs;
        vx += curve * rx * dt; vz += curve * rz * dt;
      }
      x += vx * dt; y += vy * dt; z += vz * dt; t += dt;
      if (wet(x, -z, y)) { hazard = true; landX = x; landT = -z; landY = h.heightAt(x, -z); carry = Math.hypot(x - startX, z - startZ); break; }
      const g2 = h.heightAt(x, -z);
      if (!firstLand && y - BALL_R <= g2) { firstLand = true; landX = x; landT = -z; landY = g2; carry = Math.hypot(x - startX, z - startZ); }
      sample++;
      if (sample % 4 === 0) { pts.push(x, y, z); if (pts.length / 3 >= 90) break; }
      if (firstLand && i > 4) break;
    }
    if (!firstLand) { landY = h.heightAt(landX, -landT); }
    return { points: pts, landX, landT, landY, carry, hazard, putt: false, time: t };
  }
  function updatePreview(force) {
    if (!G.hole || (G.state !== 'aim' && G.state !== 'charging')) return;
    const club = currentClub(), b = G.ball, surf = G.hole.surfaceAt(b.pos.x, -b.pos.z);
    const power = G.state === 'charging' ? Math.max(G.charge.power, 1) : 100;
    const key = club.id + '|' + Math.round(power * 2) / 2 + '|' + G.aimYaw.toFixed(4) + '|' + b.pos.x.toFixed(3) + '|' + b.pos.z.toFixed(3) + '|' + surf + '|' + G.state;
    if (!force && key === G.previewKey) return; G.previewKey = key;
    const sim = simulatePreview(club, power, G.aimYaw, surf);
    G.preview = sim;
    const aim = G.aim, arr = aim.dotGeo.attributes.position.array, n = Math.min(90, Math.floor(sim.points.length / 3));
    for (let i = 0; i < n * 3; i++) arr[i] = sim.points[i];
    aim.dotGeo.setDrawRange(0, n); aim.dotGeo.attributes.position.needsUpdate = true;
    aim.dots.visible = true; aim.ring.visible = true;
    const danger = !!sim.hazard;
    const col = danger ? 0xff8361 : (club.id === 'putter' ? 0xfff1cf : 0xffe0a0);
    aim.dotMat.color.setHex(danger ? 0xff8361 : 0xffffff);
    aim.ringMat.color.setHex(col); aim.beamMat.color.setHex(col);
    aim.ring.position.set(sim.landX, sim.landY + 0.10, -sim.landT);
    const sc = sim.putt ? 0.55 : clamp(0.95 + sim.carry * 0.0045, 0.95, 2.15);
    aim.ringScale = sc; aim.ring.scale.setScalar(sc);
    aim.dotMat.size = sim.putt ? 0.3 : clamp(0.42 + sim.carry * 0.003, 0.42, 1.05);
    aim.pulse = 0;
  }
  function clearAimVisuals() { if (!G.aim) return; G.aim.dots.visible = false; G.aim.ring.visible = false; }

  /* ───────────── Camera ───────────── */
  function applyCamera() {
    G.camera.position.copy(G.cam.pos); G.camera.lookAt(G.cam.look);
    if (Math.abs(G.camera.fov - G.cam.fov) > 0.01) { G.camera.fov = G.cam.fov; G.camera.updateProjectionMatrix(); }
  }
  function computeAimPose() {
    const h = G.hole, b = G.ball, dir = aimDir(), right = rightOf(dir), club = currentClub();
    const putt = club.id === 'putter', dist = distToPin();
    const extra = G.state === 'charging' ? (G.charge.power / 100) * 1.0 : 0;
    // Scroll-wheel zoom scales the whole camera offset from the golfer's ball, within fixed limits.
    const zoom = clamp(G.cam.zoomCur || 1, G.cam.zoomMin, G.cam.zoomMax);
    const back = ((putt ? 7.4 : (dist < 34 ? 9.8 : 12.0)) + extra) * zoom, side = (putt ? 1.9 : 2.9) * zoom, height = (putt ? 3.6 : 5.3) * zoom;
    const pos = new T.Vector3().copy(b.pos).addScaledVector(dir, -back).addScaledVector(right, side);
    const px = clamp(pos.x, h.xMin + 3, h.xMax - 3), pt = clamp(-pos.z, h.tMin + 4, h.tMax - 4);
    pos.y = Math.max(b.pos.y + height, h.heightAt(px, pt) + 1.55);
    // Aim straight at the ball so it always sits in the centre of the frame.
    const look = new T.Vector3().copy(b.pos);
    return { pos, look, fov: putt ? CAMERA_SETTINGS.PUTTER_FOV_DEGREES : CAMERA_SETTINGS.AIM_FOV_DEGREES };
  }
  function snapAimCamera() {
    G.cam.zoomCur = G.cam.zoomTarget;
    const pose = computeAimPose(); G.cam.pos.copy(pose.pos); G.cam.look.copy(pose.look); G.cam.fov = pose.fov; applyCamera();
  }
  function updateAimCamera(dt) {
    G.cam.zoomCur = damp(G.cam.zoomCur, G.cam.zoomTarget, 9, dt);
    const pose = computeAimPose();
    G.cam.pos.lerp(pose.pos, 1 - Math.exp(-5.5 * dt));
    G.cam.look.lerp(pose.look, 1 - Math.exp(-7.5 * dt));
    G.cam.fov = damp(G.cam.fov, pose.fov, 4.5, dt);
    applyCamera();
  }
  function titleCameraPose(t) {
    const h = G.hole, cx = h.gx, ct = h.gt;
    const a = 1.98 + 0.12 * Math.sin(t * 0.045), r = 43.5 + 1.5 * Math.sin(t * 0.033 + 0.7);
    const pos = new T.Vector3(cx + Math.cos(a) * r, 10.7 + 0.9 * Math.sin(t * 0.06 + 0.4), -ct + Math.sin(a) * r + 2);
    const look = new T.Vector3(cx - 8, 3.0 + 0.3 * Math.sin(t * 0.04), -ct - 7);
    return { pos, look, fov: 43 };
  }
  function updateTitleCamera(dt) {
    G.titleTime += dt;
    if (!G.hole) return;
    const pose = titleCameraPose(G.titleTime);
    G.cam.pos.copy(pose.pos); G.cam.look.copy(pose.look); G.cam.fov = pose.fov; applyCamera();
  }
  function updateFlightCamera(dt) {
    const b = G.ball, vel = b.vel, hs = Math.hypot(vel.x, vel.z);
    if (hs > 1.2) {
      const want = new T.Vector3(vel.x / hs, 0, vel.z / hs);
      G.cam.flyDir.lerp(want, 1 - Math.exp(-3.0 * dt));
      if (G.cam.flyDir.lengthSq() < 0.01) G.cam.flyDir.copy(want); else G.cam.flyDir.normalize();
    }
    // Keyboard orbit, same axis as drag, while the ball is in the air or running.
    let kd = 0; if (G.keys.left) kd -= 1; if (G.keys.right) kd += 1;
    if (kd) { G.cam.orbitYaw += kd * ORBIT_KEY_RATE * dt; G.cam.orbitYaw = Math.atan2(Math.sin(G.cam.orbitYaw), Math.cos(G.cam.orbitYaw)); }
    const fd = G.cam.flyDir, rolling = !b.airborne && hs < 2.2;
    // Rotate the whole chase framing around the vertical axis through the ball by the user's orbit offset.
    const cy = Math.cos(G.cam.orbitYaw), sy = Math.sin(G.cam.orbitYaw);
    const vd = new T.Vector3(fd.x * cy - fd.z * sy, 0, fd.z * cy + fd.x * sy);
    const right = rightOf(vd);
    const back = rolling ? 8.8 : 13.4, side = rolling ? 2.3 : 1.7;
    const hgt = rolling ? 3.3 : (4.5 + clamp(b.pos.y * 0.32, 0, 7.2));
    // Spherical offset from the ball: keep the ball at the same distance and swing camera elevation with vertical drag.
    const radius = Math.hypot(back, side), dist = Math.hypot(radius, hgt);
    const elev = clamp(Math.atan2(hgt, radius) + G.cam.orbitPitch, 0.06, 1.28);
    const horiz = dist * Math.cos(elev) / radius;
    const desOff = new T.Vector3().addScaledVector(vd, -back * horiz).addScaledVector(right, side * horiz);
    desOff.y = dist * Math.sin(elev);
    // Smooth the camera's offset from the ball (not its world position) so it stays locked to the ball
    // at speed and orbits around it cleanly, even while the ball is flying or running.
    if (!G.cam.flyInit) {
      // Start from the current aim offset so the hand-off is seamless, then settle into the chase framing.
      G.cam.flyOff.copy(G.cam.pos).sub(b.pos);
      G.cam.flyInit = true;
    }
    G.cam.flyOff.lerp(desOff, 1 - Math.exp(-(rolling ? 5.2 : 6.2) * dt));
    G.cam.pos.copy(b.pos).add(G.cam.flyOff);
    const camFloor = G.hole.heightAt(clamp(G.cam.pos.x, G.hole.xMin + 3, G.hole.xMax - 3), clamp(-G.cam.pos.z, G.hole.tMin + 4, G.hole.tMax - 4)) + 1.5;
    if (G.cam.pos.y < camFloor) { G.cam.pos.y = camFloor; G.cam.flyOff.y = camFloor - b.pos.y; }
    // Look at a point directly above the ball so the ball sits lower in the frame.
    // The height is set by CAMERA_SETTINGS.BALL_LOOK_HEIGHT_YARDS.
    G.cam.look.copy(b.pos).addScaledVector(T.Object3D.DEFAULT_UP, CAMERA_SETTINGS.BALL_LOOK_HEIGHT_YARDS);
    G.cam.fov = damp(G.cam.fov, rolling ? CAMERA_SETTINGS.ROLLING_FOV_DEGREES : CAMERA_SETTINGS.FLIGHT_FOV_DEGREES, 3.2, dt);
    applyCamera();
  }

  /* ───────────── Hole lifecycle ───────────── */
  function ordinal(n) { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
  function rollWinds() {
    G.winds = HOLES.map((h) => ({
      speed: Math.max(1, Math.round(h.wind.speed + (Math.random() * 2 - 1) * COURSE_SETTINGS.WIND_SPEED_JITTER_MPH)),
      dir: ((h.wind.dir + (Math.random() * 2 - 1) * COURSE_SETTINGS.WIND_DIRECTION_JITTER_DEGREES) % 360 + 360) % 360
    }));
  }
  function isCoarse() { return !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches); }
  function placeTouchControls() {
    if (!dom.touchControls || !dom.hudBottom) return;
    const r = dom.hudBottom.getBoundingClientRect();
    if (!r.height) return;
    const gap = Math.max(14, window.innerHeight - r.top + 14);
    dom.touchControls.style.bottom = Math.round(gap) + 'px';
  }
  function placeBall(x, t) {
    const h = G.hole, b = G.ball; const gy = h.heightAt(x, t);
    b.pos.set(x, gy + BALL_R, -t); b.vel.set(0, 0, 0); b.airborne = false; b.moving = false; b.fallingInCup = false;
    b.mesh.scale.setScalar(1); b.mesh.position.copy(b.pos); b.mesh.visible = true; b.blob.visible = true;
    b.trailTargetOpacity = 0; b.trailPts = []; b.trailDirty = true; b.trailTimer = 0;
  }
  function resetTransient(keepFade) {
    G.land = null;
    if (!keepFade) {
      dom.fade.classList.remove('is-on');
      if (G.fadeTimer) { clearTimeout(G.fadeTimer); G.fadeTimer = 0; }
      if (G.fadeLiftTimer) { clearTimeout(G.fadeLiftTimer); G.fadeLiftTimer = 0; }
    }
    if (G.mapOpen) {
      G.mapOpen = false; G.mo = null;
      dom.moRoot.classList.add('is-hidden'); dom.moStage.classList.remove('is-dragging');
    }
  }
  // Draw a fresh nine-hole layout and swap it into the live HOLES array.
  function freshCourse(seed) {
    const c = setCourse(seed);
    G.course = { seed: c.seed, code: c.code, holes: HOLES };
    return G.course;
  }
  function enterTitle(keepFade) {
    closeModal(true);
    resetTransient(keepFade);
    if (!keepFade) G.exitingToTitle = false;
    freshCourse();
    if (G.hole) { G.hole.dispose(); G.hole = null; }
    G.hole = C.buildHole(HOLES[2], 2, { speed: HOLES[2].wind.speed, dir: HOLES[2].wind.dir });
    G.holeIndex = 2; G.scene.add(G.hole.group);
    G.round.started = false; G.finalInfo = null;
    G.ball.mesh.visible = false; G.ball.blob.visible = false; G.ball.trailTargetOpacity = 0; G.ball.moving = false;
    clearAimVisuals();
    G.state = 'title'; G.stateTime = 0; G.titleTime = 0;
    dom.title.classList.add('is-active');
    dom.hud.classList.remove('is-live'); dom.hud.classList.add('is-hidden'); dom.touchControls.classList.remove('is-live');
    dom.holeIntro.classList.remove('is-show'); dom.toast.classList.remove('is-show'); clearTimeout(G.introTimer);
    const best = readBest(); G.round.best = best;
    dom.titleYardage.textContent = HOLES.reduce((s, h) => s + h.yards, 0).toLocaleString('en-US') + ' yards';
    // Best-round statistics on the title footer.
    if (dom.titleBest) dom.titleBest.textContent = best ? String(best.total) : '—';
    if (dom.titleBestDiff) dom.titleBestDiff.textContent = best ? formatRel(best.diff) : '—';
    if (dom.titleRounds) dom.titleRounds.textContent = String(readRounds());
    updateHoleFromTitleCamera();
  }
  // Smoothly blend the whole scene (sky, ocean, lights, exposure, fog) toward night.
  function applyNight(dt) {
    const target = G.nightTarget;
    G.nightAmount = damp01(G.nightAmount, target, NIGHT_RATE, dt);
    const n = G.nightAmount;
    if (G.hole && G.hole.setNight) G.hole.setNight(n);
    if (G.sky && G.sky.setNight) G.sky.setNight(n, NIGHT_RATE, dt);
    if (G.renderer) G.renderer.toneMappingExposure = 1.05 + (0.82 - 1.05) * n;
    // Hemisphere fill stays on inside the shadow so moonlight shadows look pale, not black.
    G.hemi.intensity = damp(G.hemi.intensity, 1.12 + (COURSE_SETTINGS.MOON_SHADOW_FILL - 1.12) * n, NIGHT_RATE, dt);
    G.hemi.color.copy(G.hemiDaySky).lerp(G.hemiNightSky, n);
    G.hemi.groundColor.copy(G.hemiDayGround).lerp(G.hemiNightGround, n);
    G.nightHemi.intensity = 0.22 * n;
    G.sun.color.copy(G.sunDayColor).lerp(G.moonColor, n);
    G.sun.intensity = damp(G.sun.intensity, 2.35 + (COURSE_SETTINGS.MOON_LIGHT_INTENSITY - 2.35) * n, NIGHT_RATE, dt);
    // These no longer stand in for the sun. The shadow light above is the moonlight.
    G.nightSun.intensity = 0;
    G.nightMoon.intensity = 0;
    G.fill.intensity = damp(G.fill.intensity, 0.38 * (1 - n) + 0.08 * n, NIGHT_RATE, dt);
    G.fill.color.copy(G.fillDayColor).lerp(G.fillNightColor, n);
    G.scene.fog.color.copy(G.fogDayColor).lerp(G.fogNightColor, n);
    // Keep the fog layer wide and light at night so it does not become a heavy black fog.
    G.scene.fog.near = damp(G.scene.fog.near, 230 - 40 * n, NIGHT_RATE, dt);
    G.scene.fog.far = damp(G.scene.fog.far, 1020 - 120 * n, NIGHT_RATE, dt);
    document.body.classList.toggle('is-night', n > 0.5);
  }
  // Flip between day and night; the sun logo morphs into a moon via CSS + sky light.
  function toggleNight() {
    G.nightTarget = G.nightTarget > 0.5 ? 0 : 1;
    if (dom.sunLogo) dom.sunLogo.classList.toggle('is-night', G.nightTarget > 0.5);
    if (G.audio) G.audio.ui();
    updateNightToggle();
  }
  function updateNightToggle() {
    const night = G.nightTarget > 0.5;
    if (dom.sunLogo) dom.sunLogo.setAttribute('aria-label', night ? 'Switch to daytime' : 'Switch to night');
  }
  function updateHoleFromTitleCamera() {
    const pose = titleCameraPose(0); G.cam.pos.copy(pose.pos); G.cam.look.copy(pose.look); G.cam.fov = pose.fov; applyCamera();
  }
  // Black fade out, swap in the title scene behind the black, then fade back in.
  function exitToTitle() {
    if (G.state === 'title' || G.state === 'boot' || G.exitingToTitle) return;
    G.exitingToTitle = true;
    if (G.mapOpen) closeFullMap();
    if (G.fadeTimer) { clearTimeout(G.fadeTimer); G.fadeTimer = 0; }
    if (G.fadeLiftTimer) { clearTimeout(G.fadeLiftTimer); G.fadeLiftTimer = 0; }
    dom.fade.classList.add('is-on');
    // Swap scenes while black, then lift the black on a fixed timeline so a heavy title rebuild
    // can never leave the screen stuck behind the fade.
    G.fadeTimer = setTimeout(() => {
      G.fadeTimer = 0;
      enterTitle(true);
    }, TIMING_AND_FX_SETTINGS.TITLE_EXIT_SWAP_MS);
    G.fadeLiftTimer = setTimeout(() => {
      G.fadeLiftTimer = 0;
      dom.fade.classList.remove('is-on');
      G.exitingToTitle = false;
    }, TIMING_AND_FX_SETTINGS.TITLE_EXIT_FADE_LIFT_MS);
  }
  function startRound(startHole, seed) {
    A.init();
    if (seed !== undefined) freshCourse(seed);
    else if (!G.course) freshCourse();
    G.round = { scores: new Array(HOLES.length).fill(null), started: true, best: readBest() };
    G.finalInfo = null;
    rollWinds();
    if (isCoarse()) requestAnimationFrame(placeTouchControls);
    // Black fade out, reveal the level (camera already at the aim pose, no intro pan), then fade in.
    if (G.state === 'title') {
      G.levelFade = { phase: 'out', t: 0, outMs: TIMING_AND_FX_SETTINGS.TITLE_TO_LEVEL_FADE_OUT_MS, inMs: TIMING_AND_FX_SETTINGS.TITLE_TO_LEVEL_FADE_IN_MS, startHole: startHole || 0 };
      dom.fade.classList.add('is-on');
      return;
    }
    beginLevel(startHole || 0);
  }
  // Load a hole with the camera already framed on the aim pose and the aim state active.
  function beginLevel(startHole) {
    dom.title.classList.remove('is-active');
    dom.hud.classList.remove('is-hidden'); dom.hud.classList.add('is-live');
    dom.touchControls.classList.add('is-live');
    loadHole(startHole);
    // Skip the intro pan: snap straight to the aim framing and hand control to the player.
    G.state = 'aim'; G.stateTime = 0; G.introT = 0;
    const ap = computeAimPose(); G.cam.pos.copy(ap.pos); G.cam.look.copy(ap.look); G.cam.fov = ap.fov; applyCamera();
    clearAimVisuals(); updatePreview(true); setHint('', false);
  }
  // Drive the title->level black fade in the frame loop.
  function updateLevelFade(dt) {
    const f = G.levelFade; if (!f) return;
    if (f.phase === 'out') {
      f.t += dt * 1000;
      if (f.t >= f.outMs) {
        f.phase = 'in'; f.t = 0;
        dom.title.classList.remove('is-active');
        dom.hud.classList.remove('is-hidden'); dom.hud.classList.add('is-live');
        dom.touchControls.classList.add('is-live');
        beginLevel(f.startHole);
        dom.fade.classList.remove('is-on');
      }
    } else {
      f.t += dt * 1000;
      if (f.t >= f.inMs) { G.levelFade = null; dom.fade.classList.remove('is-on'); }
    }
  }
  function loadHole(index) {
    closeModal(true);
    resetTransient();
    if (G.hole) { G.hole.dispose(); G.hole = null; }
    const def = HOLES[index], wind = G.winds[index] || def.wind;
    G.hole = C.buildHole(def, index, wind); G.holeIndex = index; G.scene.add(G.hole.group);
    // New holes inherit the current day/night blend so night ambience is right from the first frame.
    if (G.hole.setNight) G.hole.setNight(G.nightAmount);
    G.finalInfo = null;
    G.round.scores[index] = null; G.holeStrokes = 0; G.pathPts = [{ x: 0, t: 0 }];
    G.ball.lastSafe = { x: 0, t: 0 };
    G.clubIndex = 0; G.autoClub = true; G.aimOffset = 0; G.charge = { power: 0, dir: 1, active: false, pure: false };
    G.cam.zoomCur = 1; G.cam.zoomTarget = 1; G.cam.orbitYaw = 0; G.cam.orbitPitch = 0; G.cam.orbitDrag = null;
    if (dom.canvas) dom.canvas.classList.remove('is-orbiting');
    G.swing.active = false; G.swing.t = 0; G.penaltyTimer = 0; G.holedTimer = 0; G.holedAnim = 0; G.previewKey = ''; G.preview = null;
    G.ball.trailPts = []; G.ball.trailTargetOpacity = 0; G.ball.trailDirty = true;
    // No golfer body: the camera is the only visible character and follows the ball.
    clearAimVisuals(); placeBall(0, 0);
    dom.powerWrap.classList.remove('is-charging', 'is-pure'); dom.holeIntro.classList.remove('is-show'); dom.toast.classList.remove('is-show');
    updateAimBase(); updateHoleHud(); updateLieHud(); renderMinimapBase(); updateWindHud(); updateClubHud(); updatePowerUI(0);
    setHint('Reading the hole…', false);
    if (isCoarse()) requestAnimationFrame(placeTouchControls);
    G.state = 'intro'; G.stateTime = 0; G.introT = 0; G.cam.flyDir.copy(aimDir());
    const ap = computeAimPose(), dir = aimDir(), right = rightOf(dir), b = G.ball, h = G.hole;
    G.cam.introStartPos.copy(ap.pos).addScaledVector(dir, -21).addScaledVector(right, 12); G.cam.introStartPos.y += 17;
    G.cam.introStartPos.y = Math.max(G.cam.introStartPos.y, h.heightAt(clamp(G.cam.introStartPos.x, h.xMin + 3, h.xMax - 3), clamp(-G.cam.introStartPos.z, h.tMin + 4, h.tMax - 4)) + 2.5);
    G.cam.introStartLook.set(lerp(b.pos.x, h.pinX, 0.45), h.pinY + 2.2, lerp(b.pos.z, -h.pinT, 0.5));
    G.cam.pos.copy(G.cam.introStartPos); G.cam.look.copy(G.cam.introStartLook); G.cam.fov = 46; applyCamera();
    // auto club after state is set (preview waits until aim)
    G.clubIndex = pickAutoClub(); updateClubHud();
    showHoleIntro(); drawMinimap();
  }
  function beginAim(resetOffset) {
    clearAimVisuals(); G.state = 'aim'; G.stateTime = 0; G.charge.active = false; G.charge.power = 0; G.charge.dir = 1; G.charge.pure = false;
    G.swing.active = false;
    G.autoClub = true; G.clubIndex = pickAutoClub();
    if (resetOffset !== false) G.aimOffset = 0;
    updateAimBase(); updateClubHud(); updateLieHud(); updatePowerUI(0); updateWindHud();
    dom.powerWrap.classList.remove('is-charging', 'is-pure');
    G.previewKey = ''; updatePreview(true);
    setHint('', false);
    if (isCoarse()) requestAnimationFrame(placeTouchControls);
    G.ball.mesh.visible = true; G.ball.blob.visible = true; G.ball.mesh.scale.setScalar(1);
  }
  function startCharge(source) {
    if (G.state !== 'aim' || !G.hole || G.mapOpen) return;
    if (!G.audio.ctx) { G.audio.init(); updateSoundUI(); }
    G.state = 'charging'; G.stateTime = 0; G.charge = { power: 0, dir: 1, active: true, pure: false, source: source || 'mouse' };
    G.previewKey = ''; dom.powerWrap.classList.add('is-charging'); setHint('Release in the gold window to stripe it', true);
    updatePowerUI(0); updatePreview(true);
    try { G.audio.chargeStart && G.audio.chargeStart(); } catch (e) { /* optional */ }
  }
  function cancelCharge() {
    if (G.state !== 'charging') return;
    G.state = 'aim'; G.stateTime = 0; G.charge.active = false; G.charge.power = 0; G.charge.dir = 1;
    dom.powerWrap.classList.remove('is-charging', 'is-pure'); updatePowerUI(0); G.previewKey = ''; updatePreview(true); setHint('', false);
  }
  function releaseCharge() {
    if (G.state !== 'charging') return;
    const p = G.charge.power; G.charge.active = false;
    dom.powerWrap.classList.remove('is-charging', 'is-pure');
    if (p < PHYSICS_SETTINGS.MIN_SHOT_POWER_PERCENT) { cancelCharge(); showToast('Too soft — no shot taken', '', 1400); return; }
    fireShot(p, p >= SWEET_MIN);
  }

  /* ───────────── Touchdown transition: black fade, then player beside the ball ───────────── */
  function startTransition(opts) {
    opts = opts || {};
    G.state = 'landing'; G.stateTime = 0;
    G.cam.orbitDrag = null; if (dom.canvas) dom.canvas.classList.remove('is-orbiting');
    G.land = {
      t: 0, phase: 'pre', pre: opts.pre || 0, outDur: opts.outDur || 0.42, inDur: opts.inDur || 0.46,
      keepCamera: opts.keepCamera || null, setup: opts.setup || null,
      toast: opts.toast || '', toastType: opts.type || '', toastMs: opts.toastMs || 2200
    };
    clearAimVisuals();
    dom.powerWrap.classList.remove('is-charging', 'is-pure'); updatePowerUI(0);
    setHint(opts.hint || 'Ball at rest', false);
    if (isCoarse()) requestAnimationFrame(placeTouchControls);
    if (G.land.pre <= 0) { G.land.phase = 'out'; dom.fade.classList.add('is-on'); }
  }
  function updateLanding(dt, rdt) {
    const L = G.land; if (!L) { beginAim(true); snapAimCamera(); return; }
    L.t += rdt;
    if (L.phase === 'pre') {
      if (L.keepCamera) L.keepCamera(dt);
      if (L.t >= L.pre) { L.phase = 'out'; L.t = 0; dom.fade.classList.add('is-on'); }
    } else if (L.phase === 'out') {
      if (L.keepCamera) L.keepCamera(dt);
      if (L.t >= L.outDur) {
        // The screen is black now: reset the view with the golfer standing beside the ball.
        if (L.setup) L.setup();
        snapAimCamera();
        G.state = 'landing'; G.stateTime = 0; // keep input locked until the black has lifted
        L.phase = 'in'; L.t = 0;
        updateGolfer(0);
        dom.fade.classList.remove('is-on');
        const msg = typeof L.toast === 'function' ? L.toast() : L.toast;
        if (msg) showToast(msg, L.toastType, L.toastMs);
        if (isCoarse()) requestAnimationFrame(placeTouchControls);
      }
    } else if (L.phase === 'in') {
      // Hold the aim framing while the black fades away.
      const pose = computeAimPose();
      G.cam.pos.lerp(pose.pos, 1 - Math.exp(-9 * dt));
      G.cam.look.lerp(pose.look, 1 - Math.exp(-11 * dt));
      G.cam.fov = damp(G.cam.fov, pose.fov, 7, dt);
      applyCamera();
      if (L.t >= L.inDur) {
        G.state = 'aim'; G.stateTime = 0; G.land = null;
        G.previewKey = ''; updatePreview(true); setHint('', false);
        if (isCoarse()) requestAnimationFrame(placeTouchControls);
      }
    }
  }

  /* ───────────── Shot launch & physics ───────────── */
  function fireShot(power, pure) {
    const h = G.hole, b = G.ball, club = currentClub();
    const surf = h.surfaceAt(b.pos.x, -b.pos.z), S = SURFS[surf] || SURFS.rough;
    const jitter = (pure ? 0.0009 : 0.0075) + (surf === 'rough' ? 0.004 : 0) + (surf === 'sand' ? 0.008 : 0);
    const yaw = G.aimYaw + (Math.random() * 2 - 1) * jitter;
    const launch = makeLaunch(club, power, yaw, surf);
    b.vel.set(launch.vx, launch.vy, launch.vz); b.airborne = !launch.putt; b.moving = true;
    if (!launch.putt) b.pos.y = h.heightAt(b.pos.x, -b.pos.z) + BALL_R;
    G.holeStrokes++; G.shot.time = 0; G.shot.bounces = 0; G.shot.treeCooldown = 0; G.shot.power = power; G.shot.pure = pure; G.shot.clubId = club.id; G.shot.firstBounce = false; G.shot.bounceCount = 0; G.shot.hazardAt = null;
    G.swing.active = true; G.swing.t = 0; G.swing.startAngle = 0; G.swing.dur = club.id === 'putter' ? 0.46 : 0.6;
    G.swing.power = power;
    G.state = 'flight'; G.stateTime = 0; G.charge.power = 0; G.charge.active = false;
    clearAimVisuals(); G.previewKey = ''; G.ball.trailPts = [{ x: b.pos.x, y: b.pos.y, z: b.pos.z }]; G.ball.trailDirty = true; G.ball.trailTimer = 0; G.ball.trailTargetOpacity = 1; G.cam.flyDir.copy(aimDir());
    // Every shot starts with the chase camera square behind the ball; drag to orbit from there.
    G.cam.orbitYaw = 0; G.cam.orbitPitch = 0; G.cam.orbitDrag = null; G.cam.flyInit = false; if (dom.canvas) dom.canvas.classList.remove('is-orbiting');
    updatePowerUI(0); dom.powerWrap.classList.remove('is-charging', 'is-pure');
    setHint(isCoarse() ? 'Ball in flight… drag to orbit' : 'Ball in flight… drag or A / D to orbit', false);
    if (isCoarse()) requestAnimationFrame(placeTouchControls);
    updateLieHud(); updateScoreHud(); dom.hudStrokes.textContent = G.holeStrokes;
    A.hit(club, power, pure);
    if (pure) showToast('Pure strike!', 'good', 1300);
  }

  function checkHazards(x, t, y) {
    const h = G.hole, b = G.ball;
    if (x < -COURSE_SETTINGS.OUT_OF_BOUNDS_X_YARDS || x > COURSE_SETTINGS.OUT_OF_BOUNDS_X_YARDS || t < COURSE_SETTINGS.OUT_OF_BOUNDS_BEHIND_TEE_YARDS || t > h.yards + COURSE_SETTINGS.OUT_OF_BOUNDS_PAST_GREEN_YARDS) return 'out';
    const g = h.heightAt(x, t);
    if (g < SEA_LEVEL - 0.02 && y <= SEA_LEVEL + BALL_R * 0.22) return 'sea';
    const wy = h.waterAt(x, t);
    if (wy !== null && y <= wy + BALL_R * 0.28) return 'water';
    return null;
  }

  function physicsStep(dt) {
    const h = G.hole, b = G.ball, windAx = h.wind.x * WIND_ACC, windAz = h.wind.z * WIND_ACC;
    let t = -b.pos.z;
    G.shot.treeCooldown = Math.max(0, G.shot.treeCooldown - dt);

    // Real 3D cup falling physics: once over the opening at capture speed, gravity pulls
    // the ball down into the recessed cylinder and bounces it gently inside before holing out.
    const cupRadius = PHYSICS_SETTINGS.CUP_RADIUS_YARDS;
    const cupDepth = PHYSICS_SETTINGS.CUP_DEPTH_YARDS;
    const cupFloorY = h.pinY + 0.02 - cupDepth + BALL_R;
    const dxp = b.pos.x - h.pinX, dtp = t - h.pinT, distp = Math.hypot(dxp, dtp);
    const sp3 = Math.hypot(b.vel.x, b.vel.y, b.vel.z);
    if (!b.fallingInCup && b.pos.y < h.pinY + 1.15) {
      const slowEdgeCapture = distp < cupRadius && sp3 < PHYSICS_SETTINGS.CUP_CAPTURE_MAX_SPEED;
      const deadCenterCapture = distp < PHYSICS_SETTINGS.CUP_DEAD_CENTER_RADIUS_YARDS && sp3 < PHYSICS_SETTINGS.CUP_DEAD_CENTER_MAX_SPEED;
      if (slowEdgeCapture || deadCenterCapture) {
        b.fallingInCup = true;
        b.airborne = true;
        // Slow the horizontal carry slightly as the ball drops over the lip
        b.vel.x *= 0.42;
        b.vel.z *= 0.42;
      }
    }
    if (b.fallingInCup) {
      b.vel.y -= GRAV * dt;
      b.pos.x += b.vel.x * dt;
      b.pos.y += b.vel.y * dt;
      b.pos.z += b.vel.z * dt;
      const curDx = b.pos.x - h.pinX, curDt = (-b.pos.z) - h.pinT;
      const curDist = Math.hypot(curDx, curDt);
      const maxInnerR = Math.max(0.05, cupRadius - BALL_R * 0.72);
      if (curDist > maxInnerR && curDist > 0.001) {
        const nx = curDx / curDist, nt = curDt / curDist;
        b.pos.x = h.pinX + nx * maxInnerR;
        b.pos.z = -(h.pinT + nt * maxInnerR);
        const vn = b.vel.x * nx - b.vel.z * nt;
        if (vn > 0) {
          b.vel.x -= 1.35 * vn * nx;
          b.vel.z += 1.35 * vn * nt;
        }
        b.vel.x *= 0.55;
        b.vel.z *= 0.55;
      }
      if (b.pos.y <= cupFloorY) {
        b.pos.y = cupFloorY;
        holeOut();
      }
      return;
    }

    // Flagpole: only collide above the lower clearance near the cup, using the same
    // damped bounce response as trees so the ball never gets flung or clipped.
    if (G.shot.treeCooldown <= 0 && b.moving) {
      const pdx = b.pos.x - h.pinX, pdt = t - h.pinT;
      const pd2 = pdx * pdx + pdt * pdt;
      const poleR = PHYSICS_SETTINGS.FLAGPOLE_RADIUS_YARDS, poleR2 = poleR * poleR;
      const poleBottom = h.pinY + PHYSICS_SETTINGS.FLAGPOLE_COLLISION_MIN_HEIGHT_YARDS;
      const poleTop = h.pinY + PHYSICS_SETTINGS.FLAGPOLE_HEIGHT_YARDS;
      if (pd2 < poleR2 && b.pos.y >= poleBottom && b.pos.y < poleTop) {
        const pd = Math.sqrt(pd2) || 0.01;
        const nx = pdx / pd, nt = pdt / pd, nz = -nt;
        const vn = b.vel.x * nx + b.vel.z * nz;
        if (vn < 0) {
          b.vel.x -= 1.55 * vn * nx;
          b.vel.z -= 1.55 * vn * nz;
          b.vel.x *= 0.56;
          b.vel.z *= 0.56;
          b.vel.y = Math.abs(b.vel.y) * 0.22 + 1.4;
          b.airborne = true;
          b.pos.x += nx * 0.22;
          b.pos.z += nz * 0.22;
          G.shot.treeCooldown = PHYSICS_SETTINGS.TREE_HIT_COOLDOWN_SECONDS;
          spawnParticles(new T.Vector3(b.pos.x, b.pos.y, b.pos.z), 8, { colors: [0xf0bb68, 0xf5f0e2], speed: 2.4, up: 1.8, life: 0.6, grav: 6 });
          A.sand();
          showToast('Flagpole!', 'bad', 1200);
        }
      }
    }

    // Hazard checks
    const hz = checkHazards(b.pos.x, t, b.pos.y);
    if (hz) { handleHazard(hz); return; }

    // Trees
    if (h.trees && h.trees.length && G.shot.treeCooldown <= 0 && b.moving) {
      for (let i = 0; i < h.trees.length; i++) {
        const tr = h.trees[i], dx = b.pos.x - tr.x, dt2 = t - tr.t;
        if (Math.abs(dx) > 3.2 || Math.abs(dt2) > 3.2) continue;
        const d2 = dx * dx + dt2 * dt2; if (d2 > 10.5) continue;
        const s = tr.scale, relY = b.pos.y - tr.y;
        let rad = 0;
        if (relY > 1.55 * s && relY < 8.8 * s) rad = 1.38 * s; else if (relY >= -0.2 && relY <= 1.9 * s) rad = 0.44 * s; else continue;
        if (d2 < rad * rad) {
          const d = Math.sqrt(d2) || 0.01, nx = dx / d, nt = dt2 / d, nz = -nt;
          const vn = b.vel.x * nx + b.vel.z * nz;
          if (vn < 0) {
            b.vel.x -= 1.55 * vn * nx; b.vel.z -= 1.55 * vn * nz;
            b.vel.x *= 0.56; b.vel.z *= 0.56; b.vel.y = Math.abs(b.vel.y) * 0.22 + 1.4; b.airborne = true;
            b.pos.x += nx * 0.22; b.pos.z += nz * 0.22;
            G.shot.treeCooldown = PHYSICS_SETTINGS.TREE_HIT_COOLDOWN_SECONDS;
            spawnParticles(new T.Vector3(b.pos.x, b.pos.y, b.pos.z), 12, { colors: [0x6d9d52, 0x3f7043, 0xa3b56a], speed: 3.2, up: 2.4, life: 0.85, grav: 5 });
            A.tree(); showToast('Tree trouble', 'bad', 1300);
            break;
          }
        }
      }
    }

    if (b.airborne) {
      const sp = Math.hypot(b.vel.x, b.vel.y, b.vel.z), k = DRAG * sp;
      b.vel.x += (-k * b.vel.x + windAx) * dt;
      b.vel.y += (-GRAV - k * b.vel.y) * dt;
      b.vel.z += (-k * b.vel.z + windAz) * dt;
      // Wind curve: push perpendicular to horizontal travel so the ball slices/hooks
      // instead of drifting straight sideways. Stronger at higher speed.
      const hs = Math.hypot(b.vel.x, b.vel.z);
      if (hs > 0.01) {
        const tx = b.vel.x / hs, tz = b.vel.z / hs;
        const rx = -tz, rz = tx; // perpendicular (right) of the travel line
        const cross = h.wind.x * rx + h.wind.z * rz; // wind across the line of travel
        const curve = WIND_CURVE * cross * hs;
        b.vel.x += curve * rx * dt;
        b.vel.z += curve * rz * dt;
      }
      b.pos.x += b.vel.x * dt; b.pos.y += b.vel.y * dt; b.pos.z += b.vel.z * dt;
      t = -b.pos.z;
      const g2 = h.heightAt(b.pos.x, t), floor = g2 + BALL_R;
      if (b.pos.y <= floor) {
        const surf = h.surfaceAt(b.pos.x, t), S = SURFS[surf] || SURFS.rough;
        const e = 0.5;
        const dhdx = (h.heightAt(b.pos.x + e, t) - h.heightAt(b.pos.x - e, t)) / (2 * e);
        const dhdt = (h.heightAt(b.pos.x, t + e) - h.heightAt(b.pos.x, t - e)) / (2 * e);
        const n = new T.Vector3(-dhdx, 1, dhdt).normalize();
        const vn = b.vel.dot(n);
        b.pos.y = floor;
        if (vn < 0) {
          const normalPart = n.clone().multiplyScalar(vn), tang = b.vel.clone().sub(normalPart);
          const tangSpeed = tang.length();
          const steep = Math.min(1.5, Math.atan2(-vn, Math.max(0.01, tangSpeed)) / (Math.PI / 4));
          const tf = S.tan * (1 - 0.12 * Math.min(1, steep));
          tang.multiplyScalar(tf);
          const bounceN = -vn * S.rest;
          if (!G.shot.firstBounce) {
            G.shot.firstBounce = true;
            if (surf === 'sand') {
              spawnParticles(new T.Vector3(b.pos.x, floor, b.pos.z), 18, { colors: [0xf2dfb7, 0xe7cf9f, 0xfff0d2], speed: 3.2, up: 3.0, life: 0.85, grav: 8 });
              A.sand();
            } else if (surf !== 'water') {
              spawnParticles(new T.Vector3(b.pos.x, floor, b.pos.z), 8, { colors: surf === 'green' ? [0xb7d16b, 0x8fb256] : [0x7ba456, 0x9cbb68, 0xc8b77a], speed: 2.4, up: 2.2, life: 0.6, grav: 8 });
              A.bounce(surf, Math.min(1, -vn / 20));
            }
          } else {
            G.shot.bounceCount++;
            if (-vn > 2.0) { A.bounce(surf, Math.min(1, -vn / 18)); if (surf === 'sand' && G.shot.bounceCount < 3) spawnParticles(new T.Vector3(b.pos.x, floor, b.pos.z), 7, { colors: [0xf2dfb7, 0xe7cf9f], speed: 2, up: 2, life: 0.6, grav: 8 }); }
          }
          if (bounceN < PHYSICS_SETTINGS.ROLL_TRANSITION_SPEED_YARDS_PER_SEC) { b.airborne = false; b.vel.set(tang.x, 0, tang.z); b.pos.y = floor; }
          else { b.vel.copy(tang).addScaledVector(n, bounceN); }
        } else if (b.vel.y < 0) { b.vel.y = 0; }
      }
    } else {
      t = -b.pos.z;
      const surf = h.surfaceAt(b.pos.x, t), S = SURFS[surf] || SURFS.rough;
      const e = 0.5;
      const nx = (h.heightAt(b.pos.x + e, t) - h.heightAt(b.pos.x - e, t)) / (2 * e);
      const nt = (h.heightAt(b.pos.x, t + e) - h.heightAt(b.pos.x, t - e)) / (2 * e);
      b.vel.x += -GRAV * nx * dt; b.vel.z += GRAV * nt * dt;
      const sp = Math.hypot(b.vel.x, b.vel.z), dec = S.roll * GRAV * dt;
      if (sp > 0) { const ns = Math.max(0, sp - dec); b.vel.x *= ns / sp; b.vel.z *= ns / sp; }
      b.pos.x += b.vel.x * dt; b.pos.z += b.vel.z * dt;
      const g2 = h.heightAt(b.pos.x, -b.pos.z); b.pos.y = g2 + BALL_R;
      const sp2 = Math.hypot(b.vel.x, b.vel.z);
      if (sp2 < PHYSICS_SETTINGS.STOP_SPEED_YARDS_PER_SEC || G.shot.time > PHYSICS_SETTINGS.MAX_SHOT_DURATION_SECONDS) { b.vel.set(0, 0, 0); b.pos.y = g2 + BALL_R; finishShot(); return; }
    }
  }

  function finishShot() {
    if (G.state !== 'flight') return;
    const h = G.hole, b = G.ball;
    b.airborne = false; b.vel.set(0, 0, 0); b.moving = false;
    b.pos.y = h.heightAt(b.pos.x, -b.pos.z) + BALL_R; b.mesh.position.copy(b.pos);
    const t = -b.pos.z;
    b.lastSafe = { x: b.pos.x, t };
    G.pathPts.push({ x: b.pos.x, t });
    G.ball.trailTargetOpacity = 0;
    // Hold on the resting ball, dip to black, then reveal the golfer standing beside it.
    startTransition({
      pre: TIMING_AND_FX_SETTINGS.TRANSITION_PRE_HOLD_SECONDS,
      outDur: TIMING_AND_FX_SETTINGS.TRANSITION_FADE_OUT_SECONDS,
      inDur: TIMING_AND_FX_SETTINGS.TRANSITION_FADE_IN_SECONDS,
      keepCamera: (dt) => updateFlightCamera(dt),
      hint: 'Ball at rest',
      setup: () => { beginAim(true); }
    });
  }

  function handleHazard(kind) {
    if (G.state !== 'flight') return;
    const b = G.ball, x = b.pos.x, t = -b.pos.z;
    b.moving = false; b.airborne = false; b.vel.set(0, 0, 0);
    G.state = 'penalty'; G.stateTime = 0; G.penaltyTimer = 0; G.penaltyKind = kind;
    G.shot.hazardAt = b.pos.clone();
    if (kind === 'out') {
      A.hazard();
    } else {
      const surfY = kind === 'sea' ? SEA_LEVEL : (G.hole.waterAt(x, t) !== null ? G.hole.waterAt(x, t) : SEA_LEVEL);
      spawnParticles(new T.Vector3(x, Math.max(b.pos.y, surfY + 0.1), -t), 38, { colors: [0xe6f9ff, 0x9edfeb, 0xffffff, 0x76c4d4], speed: 5.6, up: 6.6, life: 1.1, grav: 11 });
      A.splash(); setTimeout(() => A.hazard(), 420);
    }
    b.mesh.visible = false; b.blob.visible = false; b.trailTargetOpacity = 0;
    showToast(kind === 'out' ? 'Out of bounds · penalty stroke' : (kind === 'sea' ? 'Into the sea · penalty stroke' : 'Water hazard · penalty stroke'), 'bad', 2300);
    setHint('Penalty — taking a drop', false);
    dom.mapDistance.textContent = Math.round(distToPin()) + ' yd';
  }
  function updatePenalty(dt) {
    G.penaltyTimer += dt;
    const tgt = G.shot.hazardAt || G.ball.pos;
    const look = new T.Vector3(tgt.x, Math.max(tgt.y, SEA_LEVEL + 0.3), tgt.z);
    G.cam.look.lerp(look, 1 - Math.exp(-4.5 * dt));
    G.cam.fov = damp(G.cam.fov, 53, 3, dt);
    G.cam.pos.y = Math.max(G.cam.pos.y, G.hole.heightAt(clamp(G.cam.pos.x, G.hole.xMin + 3, G.hole.xMax - 3), clamp(-G.cam.pos.z, G.hole.tMin + 4, G.hole.tMax - 4)) + 1.6);
    applyCamera();
    if (G.penaltyTimer > TIMING_AND_FX_SETTINGS.PENALTY_HOLD_SECONDS) {
      G.penaltyTimer = 0;
      // Dip to black while the ball is returned to the last safe spot, then reveal the golfer beside it.
      startTransition({
        pre: 0,
        outDur: TIMING_AND_FX_SETTINGS.TRANSITION_FADE_OUT_SECONDS,
        inDur: TIMING_AND_FX_SETTINGS.TRANSITION_FADE_IN_SECONDS,
        keepCamera: (dt) => {
          const tgt2 = G.shot.hazardAt || G.ball.pos;
          const lk = new T.Vector3(tgt2.x, Math.max(tgt2.y, SEA_LEVEL + 0.3), tgt2.z);
          G.cam.look.lerp(lk, 1 - Math.exp(-4.5 * dt)); applyCamera();
        },
        toast: () => 'Penalty added · +1 stroke · ' + Math.round(distToPin()) + ' yd to pin',
        toastMs: 2300,
        setup: () => {
          G.holeStrokes += 1;
          const safe = G.ball.lastSafe; placeBall(safe.x, safe.t);
          beginAim(true);
        }
      });
    }
  }
  function holeOut() {
    if (G.state !== 'flight') return;
    const h = G.hole, b = G.ball;
    const cupFloorY = h.pinY + 0.02 - PHYSICS_SETTINGS.CUP_DEPTH_YARDS + BALL_R;
    b.moving = false; b.airborne = false; b.fallingInCup = false; b.vel.set(0, 0, 0);
    G.state = 'holed'; G.stateTime = 0; G.holedTimer = 0; G.holedAnim = 0;
    b.pos.set(h.pinX + 0.1, cupFloorY, -h.pinT); b.mesh.position.copy(b.pos); b.mesh.visible = true; b.blob.visible = false; b.trailTargetOpacity = 0;
    G.round.scores[G.holeIndex] = G.holeStrokes;
    G.pathPts.push({ x: h.pinX, t: h.pinT });
    updateScoreHud(); updateLieHud(); dom.hudStrokes.textContent = G.holeStrokes;
    clearAimVisuals(); dom.powerWrap.classList.remove('is-charging', 'is-pure'); updatePowerUI(0);
    setHint('In the hole!', true, false);
    A.cup(); setTimeout(() => { if (G.audio) A.applause(); }, 380);
    spawnConfetti(new T.Vector3(h.pinX, h.pinY + 0.5, -h.pinT));
    const d = G.holeStrokes - h.par, sn = scoreName(G.holeStrokes, h.par);
    showToast(sn + '! ' + G.holeStrokes + ' on the ' + ordinal(h.def.id), d < 0 ? 'good' : (d > 0 ? 'bad' : 'good'), 2700);
    G.cam.flyDir.copy(aimDir());
  }
  function updateHoled(dt) {
    G.holedTimer += dt; G.holedAnim += dt;
    const h = G.hole, b = G.ball;
    // Keep the ball visibly resting inside the real 3D cup at the bottom
    if (b.mesh.visible) {
      const cupFloorY = h.pinY + 0.02 - PHYSICS_SETTINGS.CUP_DEPTH_YARDS + BALL_R;
      b.mesh.position.set(b.pos.x, cupFloorY, b.pos.z);
      b.mesh.scale.setScalar(1);
    }
    // Ease the celebration orbit around the flag: a gentle quarter-turn that keeps slowing as it settles.
    const ta = G.holedAnim;
    const orbit = 0.05 * ta + (0.13 / 0.9) * (1 - Math.exp(-0.9 * ta));
    const a = Math.atan2(h.pinX - b.pos.x, 5.5) + orbit + 0.6;
    const desiredPos = new T.Vector3(h.pinX + Math.sin(a) * 7.4, h.pinY + 3.5, -h.pinT + Math.cos(a) * 7.4);
    desiredPos.y = Math.max(desiredPos.y, h.heightAt(clamp(desiredPos.x, h.xMin + 3, h.xMax - 3), clamp(-desiredPos.z, h.tMin + 4, h.tMax - 4)) + 1.7);
    const desiredLook = new T.Vector3(h.pinX, h.pinY + 0.55, -h.pinT);
    G.cam.pos.lerp(desiredPos, 1 - Math.exp(-2.2 * dt)); G.cam.look.lerp(desiredLook, 1 - Math.exp(-4.5 * dt));
    G.cam.fov = damp(G.cam.fov, 46, 3, dt); applyCamera();
    if (G.holedTimer > TIMING_AND_FX_SETTINGS.HOLED_MODAL_DELAY_SECONDS && !G.modalType) openHoleModal();
  }

  /* ───────────── Ball visuals & per-frame updates ───────────── */
  const trailTangent = new T.Vector3(), trailView = new T.Vector3(), trailSide = new T.Vector3();
  function updateTrailRibbon() {
    const b = G.ball, pts = b.trailPts, n = pts.length;
    if (n < 2) { b.trailTargetOpacity = 0; return; }
    const halfWidth = TIMING_AND_FX_SETTINGS.BALL_TRAIL_WIDTH_YARDS * 0.5;
    const pos = b.trailGeo.attributes.position.array, cam = G.camera.position;
    for (let i = 0; i < n; i++) {
      const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(n - 1, i + 1)], p = pts[i];
      trailTangent.set(next.x - prev.x, next.y - prev.y, next.z - prev.z);
      if (trailTangent.lengthSq() < 1e-8) trailTangent.set(0, 0, 1);
      trailView.set(cam.x - p.x, cam.y - p.y, cam.z - p.z);
      // Billboards the ribbon toward the camera so its width reads clearly from any view angle.
      trailSide.crossVectors(trailTangent, trailView);
      if (trailSide.lengthSq() < 1e-6) trailSide.crossVectors(trailTangent, T.Object3D.DEFAULT_UP);
      if (trailSide.lengthSq() < 1e-6) trailSide.set(1, 0, 0);
      trailSide.normalize().multiplyScalar(halfWidth);
      const o = i * 6;
      pos[o] = p.x + trailSide.x; pos[o + 1] = p.y + trailSide.y; pos[o + 2] = p.z + trailSide.z;
      pos[o + 3] = p.x - trailSide.x; pos[o + 4] = p.y - trailSide.y; pos[o + 5] = p.z - trailSide.z;
    }
    b.trailGeo.attributes.position.needsUpdate = true;
    b.trailGeo.setDrawRange(0, (n - 1) * 6);
  }
  function updateFlightTrail(dt) {
    const b = G.ball; if (!b.moving) return;
    const sp = Math.hypot(b.vel.x, b.vel.y, b.vel.z);
    if (sp >= 2.5) {
      b.trailTimer -= dt;
      if (b.trailTimer <= 0) {
        b.trailTimer = TIMING_AND_FX_SETTINGS.BALL_TRAIL_SAMPLE_INTERVAL_SECONDS;
        b.trailPts.push({ x: b.pos.x, y: b.pos.y, z: b.pos.z });
        if (b.trailPts.length > TIMING_AND_FX_SETTINGS.BALL_TRAIL_MAX_POINTS) b.trailPts.shift();
      }
    }
    if (b.trailPts.length > 1) updateTrailRibbon();
  }
  function updateTrailOpacity(dt) {
    const b = G.ball; if (!b) return;
    b.trailOpacity += (b.trailTargetOpacity - b.trailOpacity) * (1 - Math.exp(-TRAIL_FADE * dt));
    b.trailMat.opacity = b.trailOpacity;
    b.trail.visible = b.trailOpacity > 0.005;
  }
  function syncBallVisuals() {
    const h = G.hole, b = G.ball; if (!h || G.state === 'title') return;
    if (b.mesh.visible) b.mesh.position.copy(b.pos);
    const t = -b.pos.z, gy = h.heightAt(b.pos.x, t);
    const under = gy < SEA_LEVEL - 0.05 || h.waterAt(b.pos.x, Math.max(-44, Math.min(h.yards + 70, t))) !== null;
    b.blob.visible = b.mesh.visible && !under && G.state !== 'holed' && G.state !== 'penalty';
    if (b.blob.visible) {
      b.blob.position.set(b.pos.x, Math.max(gy, SEA_LEVEL) + 0.055, b.pos.z);
      const above = Math.max(0, b.pos.y - gy - BALL_R);
      b.blob.material.opacity = clamp(0.27 - above * 0.012, 0.05, 0.27);
      const sc = clamp(1 + above * 0.035, 1, 2.2); b.blob.scale.set(sc, 1, sc);
    }
  }
  function updateSunAndShadow() {
    let focus;
    if (G.state === 'title' && G.hole) focus = new T.Vector3(G.hole.gx, G.hole.pinY + 2, -G.hole.gt);
    else if (G.hole) {
      const b = G.ball, flying = G.state === 'flight' || G.state === 'penalty' || G.state === 'holed' || (G.state === 'landing' && !(G.land && G.land.phase === 'in'));
      const ahead = flying ? G.cam.flyDir : aimDir();
      focus = new T.Vector3(b.pos.x + ahead.x * 15, b.pos.y, b.pos.z + ahead.z * 15);
    } else focus = new T.Vector3(0, 0, -40);
    G.sun.target.position.copy(focus);
    // Swing the shadow from the sun toward the moon so shadows match the disc in the sky.
    G.lightDir.copy(SUN_DIR).lerp(MOON_DIR, G.nightAmount).normalize();
    G.sun.position.copy(focus).addScaledVector(G.lightDir, 190);
    G.sun.shadow.radius = 1 + (COURSE_SETTINGS.MOON_SHADOW_RADIUS - 1) * G.nightAmount;
    G.sun.target.updateMatrixWorld();
  }

  /* ───────────── Modals ───────────── */
  const ARROW_SVG = '<svg viewBox="0 0 24 24" fill="none"><path d="M4 12h15M13 6l6 6-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const CLOSE_SVG = '<svg viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  function roundTotals() {
    let total = 0, par = 0, played = 0;
    for (let i = 0; i < HOLES.length; i++) { const s = G.round.scores[i]; if (s !== null && s !== undefined) { total += s; par += HOLES[i].par; played++; } }
    return { total, par, diff: total - par, played };
  }
  function roundDiffLabel(diff) {
    if (diff === 0) return 'Level par';
    if (diff < 0) return (-diff) + ' under par';
    return diff + ' over par';
  }
  function modalOpen() { return !dom.modalRoot.classList.contains('is-hidden'); }
  function closeModal(silent) {
    if (!silent && G.modalType === 'guide' && G.guideReturn) {
      const ret = G.guideReturn; G.guideReturn = null; G.guideTab = null;
      if (ret === 'pause') { renderPause(); return; }
      if (ret === 'hole') { renderHoleComplete(); return; }
      if (ret === 'final') { renderFinal(G.finalInfo); return; }
    }
    dom.modalRoot.classList.add('is-hidden'); dom.modalCard.innerHTML = ''; G.modalType = null; G.guideReturn = null; G.guideTab = null;
  }
  function showModal(type, html) {
    G.modalType = type; dom.modalCard.innerHTML = html; dom.modalRoot.classList.remove('is-hidden'); dom.modalCard.scrollTop = 0;
  }
  function miniCardHTML(current) {
    const from = Math.max(0, current - 2), to = Math.min(HOLES.length - 1, current + 2);
    let rows = '';
    for (let i = from; i <= to; i++) {
      const def = HOLES[i], s = G.round.scores[i];
      const cls = i === current ? ' class="is-current"' : (s === null || s === undefined ? ' class="is-future"' : '');
      const d = (s === null || s === undefined) ? null : s - def.par;
      rows += '<tr' + cls + '><td>' + def.id + '</td><td>' + def.name + '</td><td>' + def.par + '</td><td>' + (s === null || s === undefined ? '·' : s) + '</td><td class="' + (d === null ? '' : scoreClass(d)) + '">' + (d === null ? '—' : formatRel(d)) + '</td></tr>';
    }
    const tt = roundTotals();
    return '<table class="mini-card"><thead><tr><th>#</th><th>Hole</th><th>Par</th><th>Score</th><th>To par</th></tr></thead><tbody>' + rows +
      '</tbody><tfoot><tr><td></td><td>Round so far</td><td>' + tt.par + '</td><td>' + tt.total + '</td><td class="' + scoreClass(tt.diff) + '">' + formatRel(tt.diff) + '</td></tr></tfoot></table>';
  }
  function renderHoleComplete() {
    const h = G.hole, def = h.def, s = G.holeStrokes, d = s - h.par, sn = scoreName(s, h.par);
    const tt = roundTotals(), next = HOLES[G.holeIndex + 1];
    showModal('hole',
      '<span class="m-eyebrow">Hole ' + String(def.id).padStart(2, '0') + ' complete · ' + def.name + '</span>' +
      '<div class="result-score result-score-left"><strong>' + s + '</strong><span>' + sn + '</span></div>' +
      '<div class="result-strip"><div><small>Strokes</small><strong>' + s + '</strong></div><div><small>Par</small><strong>' + def.par + '</strong></div>' +
      '<div><small>This hole</small><strong class="' + scoreClass(d) + '">' + formatRel(d) + '</strong></div><div><small>Round</small><strong class="' + scoreClass(tt.diff) + '">' + formatRel(tt.diff) + '</strong></div></div>' +
      miniCardHTML(G.holeIndex) +
      '<div class="m-actions"><button class="btn btn-primary" data-action="next-hole"><span>Next hole · ' + next.name + '</span><span class="btn-orb" aria-hidden="true">' + ARROW_SVG + '</span></button>' +
      '<button class="btn btn-line" data-action="guide" data-tab="features">how to play</button></div>'
    );
  }
  function saveFinal() {
    const tt = roundTotals(), best = readBest();
    let isBest = false;
    if (!best || tt.diff < best.diff || (tt.diff === best.diff && tt.total < best.total)) {
      isBest = true; writeBest({ total: tt.total, diff: tt.diff, par: tt.par, date: new Date().toISOString().slice(0, 10) });
    addRound();
    }
    const prev = G.round.best;
    return { tt, best: readBest(), prev, isBest };
  }
  function renderFinal(saved) {
    const h = G.hole, tt = roundTotals();
    const info = saved || saveFinal();
    const diff = tt.diff, best = info.best;
    let rows = '';
    for (let i = 0; i < HOLES.length; i++) {
      const def = HOLES[i], s = G.round.scores[i] || 0, d = s - def.par;
      rows += '<tr><td>' + def.id + '</td><td>' + def.name + '</td><td>' + def.par + '</td><td>' + s + '</td><td class="' + scoreClass(d) + '">' + formatRel(d) + '</td></tr>';
    }
    const bestLine = (info.isBest || !best) ? 'New personal best' : 'Personal best ' + formatRel(best.diff) + ' (' + best.total + ')';
    showModal('final',
      '<span class="m-eyebrow">Round complete · Pebble Coast Links · Layout #' + G.course.code + '</span>' +
      '<div class="final-total final-total-left"><strong>' + tt.total + '</strong><span>' + roundDiffLabel(diff) + ' · ' + formatRel(diff) + '</span></div>' +
      '<table class="final-card"><thead><tr><th>#</th><th>Hole</th><th>Par</th><th>Score</th><th>+/-</th></tr></thead><tbody>' + rows + '</tbody>' +
      '<tfoot><tr><td></td><td>Total</td><td>' + tt.par + '</td><td>' + tt.total + '</td><td class="' + scoreClass(diff) + '">' + formatRel(diff) + '</td></tr></tfoot></table>' +
      '<div class="final-note"><b>' + bestLine + '</b>' + (info.isBest ? ' — saved to this device.' : ' — ' + roundDiffLabel(Math.max(0, diff - best.diff)) + ' off the pace.') + '</div>' +
      '<div class="m-actions"><button class="btn btn-primary" data-action="play-again"><span>Play again</span><span class="btn-orb" aria-hidden="true">' + ARROW_SVG + '</span></button>' +
      '<button class="btn btn-line" data-action="guide" data-tab="features">how to play</button>' +
      '<button class="btn btn-line" data-action="quit">Title screen</button></div>'
    );
  }
  function renderPause() {
    const h = G.hole, def = h.def;
    showModal('pause',
      '<button class="modal-close" data-action="close-modal" aria-label="Close menu">' + CLOSE_SVG + '</button>' +
      '<span class="m-eyebrow">Paused · Hole ' + String(def.id).padStart(2, '0') + ' of 09</span>' +
      '<div class="menu-list">' +
      '<button data-action="resume"><strong>Resume round</strong><span class="ml-arrow">→</span></button>' +
      '<button data-action="guide" data-tab="features"><strong>how to play</strong><span class="ml-arrow">→</span></button>' +
      '<button data-action="restart"><strong>Restart round</strong><span class="ml-arrow">→</span></button>' +
      '<button data-action="quit"><strong>Quit to title</strong><span class="ml-arrow">→</span></button>' +
      '</div>' +
      '<div class="menu-keys"><span><kbd>Mouse</kbd> aim</span><span><kbd>A</kbd><kbd>D</kbd> fine aim</span><span><kbd>Scroll</kbd> zoom</span><span><kbd>Q</kbd><kbd>E</kbd> change club</span><span><kbd>Space</kbd> hold to charge</span><span><kbd>M</kbd> sound</span><span><kbd>Esc</kbd> pause</span></div>'
    );
  }
  function openPause() {
    if (!G.hole || G.state === 'title' || G.state === 'boot' || G.state === 'landing' || G.mapOpen || modalOpen()) return;
    if (G.state === 'charging') cancelCharge();
    G.pausedState = G.state; G.state = 'paused'; G.keys.left = false; G.keys.right = false;
    renderPause(); A.ui();
  }
  function resumeRound() {
    if (G.modalType !== 'pause') return;
    closeModal(true);
    if (!G.round.started) return;
    G.state = G.pausedState === 'charging' ? 'aim' : (G.pausedState || 'aim');
    if (G.state === 'aim') { G.previewKey = ''; updatePreview(true); }
    A.ui();
  }
  function guideHTML(tab) {
    let body = '';
    if (tab === 'how') {
      body = '<div class="how-grid">' +
        '<div class="how-card"><div class="how-icon">①</div><strong>Aim</strong><p><kbd>Mouse</kbd> move to line up · <kbd>A</kbd>/<kbd>D</kbd> fine-aim · <kbd>Scroll</kbd> zoom. The arc/ring show the landing; coral means trouble.</p></div>' +
        '<div class="how-card"><div class="how-icon">②</div><strong>Swing</strong><p><kbd>Space</kbd> or hold mouse to charge · release in the gold <em>Pure</em> (91–100%) for a clean strike. Under 5% is a waggle.</p></div>' +
        '<div class="how-card"><div class="how-icon">③</div><strong>Club</strong><p><kbd>Q</kbd>/<kbd>E</kbd> or <kbd>1</kbd>–<kbd>5</kbd> cycle clubs. Putter is automatic on the green.</p></div>' +
        '<div class="how-card"><div class="how-icon">④</div><strong>In flight</strong><p><kbd>Drag</kbd> or <kbd>A</kbd>/<kbd>D</kbd> orbit the ball · <kbd>Esc</kbd> pause · <kbd>M</kbd> sound.</p></div>' +
        '</div>' +
        '<div class="tips-line"><span>✦</span><p><b>Penalties.</b> Water or out of bounds = +1 stroke, drop at the last safe spot. Rough/bunkers cost distance. Fewest strokes over nine wins.</p></div>';
    } else {
      body = '<div class="features-grid">' +
        '<div class="feature-card"><div class="feature-icon">✦</div><strong>Wind</strong><p>The wind pill shows the breeze relative to your aim. It pushes the ball in flight — factor it in, especially on the exposed closing stretch. A headwind costs distance; a tailwind gains it.</p></div>' +
        '<div class="feature-card"><div class="feature-icon">≈</div><strong>Water &amp; hazards</strong><p>Landing in water or out of bounds costs a one-stroke penalty and you drop at the last safe spot. Bunkers and rough eat distance off your shot. Watch the map for burns, creeks and sentinel bunkers.</p></div>' +
        '<div class="feature-card"><div class="feature-icon">◎</div><strong>Strokes &amp; scoring</strong><p>Each hole is scored in strokes; fewest over the nine holes wins. Par sets the target per hole, and the scorecard tracks your round. Bogeys, birdies and better are all relative to par.</p></div>' +
        '<div class="feature-card"><div class="feature-icon">◍</div><strong>Flags, cups &amp; greens</strong><p>Put the ball in the cup to hole out. The flag sticks out of the green and the pin is the target — aim past it on long approaches and let the slope guide you.</p></div>' +
        '<div class="feature-card"><div class="feature-icon">⤒</div><strong>Clubs &amp; power</strong><p>Pick a club for the distance you need (<kbd>Q</kbd>/<kbd>E</kbd> or keys <kbd>1</kbd>–<kbd>5</kbd>). Charge the power meter and release in the gold Pure window (91–100%) for a cleaner strike.</p></div>' +
        '<div class="feature-card"><div class="feature-icon">⛭</div><strong>How to play</strong><p>This screen. Use it to learn the controls, penalties and features any time you pause or from the title screen.</p></div>' +
        '</div>';
    }
    return '<button class="modal-close" data-action="close-modal" aria-label="Close guide">' + CLOSE_SVG + '</button>' +
      '<span class="m-eyebrow">Solstice Links · How to play</span>' +
      '<h2>How to <em>play</em>.</h2>' +
      '<div class="m-tabs"><button class="m-tab' + (tab === 'how' ? ' is-active' : '') + '" data-action="guide-tab" data-tab="how">How to play</button><button class="m-tab' + (tab === 'features' ? ' is-active' : '') + '" data-action="guide-tab" data-tab="features">Features</button></div>' +
      '<div style="margin-top:4px">' + body + '</div>';
  }
  function openGuide(tab, returnTo) {
    G.guideReturn = returnTo || null;
    G.guideTab = tab === 'how' ? 'how' : 'features';
    showModal('guide', guideHTML(G.guideTab));
    A.ui();
  }
  function openHoleModal() {
    if (G.modalType) return;
    if (G.holeIndex >= HOLES.length - 1) { G.finalInfo = saveFinal(); renderFinal(G.finalInfo); }
    else renderHoleComplete();
  }
  function nextHole() {
    if (G.modalType !== 'hole') return;
    closeModal(true);
    if (G.holeIndex + 1 < HOLES.length) loadHole(G.holeIndex + 1); else exitToTitle();
  }

  /* ───────────── Club picking & charging controls ───────────── */
  function selectClub(i) {
    if (!G.hole || (G.state !== 'aim' && G.state !== 'intro')) return;
    if (G.hole.surfaceAt(G.ball.pos.x, -G.ball.pos.z) === 'green') { if (i !== 4) { showToast('Putter is the play on the green', '', 1500); A.ui(); } return; }
    if (i === G.clubIndex) return;
    G.clubIndex = i; G.autoClub = false; updateClubHud(); G.previewKey = ''; updatePreview(true); A.ui();
  }
  function wakeAudio() { if (A && !A.ctx) { A.init(); updateSoundUI(); } }
  function handleEscape() {
    if (G.exitingToTitle) return;
    if (G.mapOpen) { closeFullMap(); return; }
    if (modalOpen()) {
      if (G.modalType === 'pause') resumeRound();
      else if (G.modalType === 'guide') closeModal(false);
      else if (G.modalType === 'hole') nextHole();
      else if (G.modalType === 'final') exitToTitle();
      return;
    }
    if (G.hole && (G.state === 'aim' || G.state === 'charging')) openPause();
  }
  function handleModalAction(act, el, e) {
    if (G.exitingToTitle) return;
    switch (act) {
      case 'modal-backdrop': if (G.modalType === 'guide') closeModal(false); else if (G.modalType === 'pause') resumeRound(); break;
      case 'close-modal': if (G.modalType === 'guide') closeModal(false); else if (G.modalType === 'pause') resumeRound(); break;
      case 'resume': resumeRound(); break;
      case 'restart': case 'play-again': closeModal(true); freshCourse(); startRound(0); break;
      case 'quit': exitToTitle(); break;
      case 'next-hole': nextHole(); break;
      case 'guide': {
        const ret = G.modalType === 'pause' ? 'pause' : (G.modalType === 'hole' ? 'hole' : (G.modalType === 'final' ? 'final' : null));
        openGuide(el.getAttribute('data-tab'), ret);
        break;
      }
      case 'guide-tab': {
        const tab = el.getAttribute('data-tab') === 'how' ? 'how' : 'features';
        G.guideTab = tab; G.guideReturn = G.guideReturn || null;
        dom.modalCard.innerHTML = guideHTML(tab); dom.modalCard.scrollTop = 0;
        // keep the return target safe
        break;
      }
    }
  }

  /* ───────────── Input ───────────── */
  function bindInput() {
    // Title screen: the sun logo toggles night/day, and a word in "a golf game" gets knocked over.
    if (dom.sunLogo) {
      dom.sunLogo.addEventListener('click', (e) => { e.preventDefault(); toggleNight(); });
      dom.sunLogo.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleNight(); }
      });
    }
    window.addEventListener('pointermove', (e) => {
      if (G.state !== 'aim' && G.state !== 'charging') return;
      if (G.mapOpen || modalOpen() || dom.title.classList.contains('is-active')) { G.lastPointerX = 0; return; }
      if (e.target && e.target.closest && e.target.closest('.map-panel, .club-panel, .power-wrap, button, .modal, .map-overlay')) { G.lastPointerX = e.clientX; return; }
      if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
      let dx = (typeof e.movementX === 'number') ? e.movementX : 0;
      if (!dx && G.lastPointerX) dx = e.clientX - G.lastPointerX;
      G.lastPointerX = e.clientX;
      dx = clamp(dx, -54, 54);
      if (!dx || Math.abs(dx) > 60) return; // ignore pointer teleports between UI and canvas
      G.aimOffset = clamp(G.aimOffset + dx * PHYSICS_SETTINGS.AIM_POINTER_SENSITIVITY_RAD_PER_PX, -MAX_AIM, MAX_AIM);
      G.aimDirty = true;
    });

    window.addEventListener('pointerdown', (e) => {
      wakeAudio();
      if (G.state !== 'aim' || G.mapOpen || modalOpen() || dom.title.classList.contains('is-active')) return;
      const tgt = e.target;
      const onCanvas = tgt === dom.canvas;
      const onPower = tgt && tgt.closest && tgt.closest('#power-wrap');
      if (!onCanvas && !onPower) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (onCanvas && e.pointerType !== 'mouse') return;
      e.preventDefault();
      startCharge(e.pointerType === 'mouse' ? 'mouse' : 'touch');
    }, { passive: false });
    window.addEventListener('pointerup', (e) => {
      if (G.state === 'charging' && G.charge.source === 'mouse' && e.button === 0) releaseCharge();
    });
    window.addEventListener('pointercancel', () => { if (G.state === 'charging' && G.charge.source === 'mouse') cancelCharge(); });
    // In-flight orbit: drag on the course while the ball is moving to circle the camera around it.
    const endOrbit = (e) => {
      const d = G.cam.orbitDrag; if (!d) return;
      if (e && e.pointerId !== undefined && e.pointerId !== d.id) return;
      G.cam.orbitDrag = null; if (dom.canvas) dom.canvas.classList.remove('is-orbiting');
    };
    window.addEventListener('pointerdown', (e) => {
      if (G.state !== 'flight' || G.mapOpen || modalOpen() || dom.title.classList.contains('is-active')) return;
      if (e.target !== dom.canvas) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      G.cam.orbitDrag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      dom.canvas.classList.add('is-orbiting');
      try { dom.canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    }, { passive: false });
    window.addEventListener('pointermove', (e) => {
      const d = G.cam.orbitDrag; if (!d || e.pointerId !== d.id) return;
      if (G.state !== 'flight' || G.mapOpen || modalOpen()) { endOrbit(e); return; }
      const dx = e.clientX - d.x, dy = e.clientY - d.y; d.x = e.clientX; d.y = e.clientY;
      if (!dx && !dy) return;
      G.cam.orbitYaw = Math.atan2(Math.sin(G.cam.orbitYaw - dx * ORBIT_SENS_X), Math.cos(G.cam.orbitYaw - dx * ORBIT_SENS_X));
      G.cam.orbitPitch = clamp(G.cam.orbitPitch - dy * ORBIT_SENS_Y, ORBIT_PITCH_MIN, ORBIT_PITCH_MAX);
    }, { passive: true });
    window.addEventListener('pointerup', endOrbit);
    window.addEventListener('pointercancel', endOrbit);
    // Scroll wheel dollies the aiming camera in / out from the golfer, clamped so it never gets too close or too far.
    window.addEventListener('wheel', (e) => {
      if (G.state !== 'aim' && G.state !== 'charging') return;
      if (G.mapOpen || modalOpen() || dom.title.classList.contains('is-active')) return;
      if (e.target && e.target.closest && e.target.closest('.modal, .map-overlay, button')) return;
      if (!e.deltaY) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : (e.deltaMode === 2 ? 480 : 1);
      const dy = clamp(e.deltaY * unit, -260, 260);
      G.cam.zoomTarget = clamp(G.cam.zoomTarget * Math.exp(dy * AIM_ZOOM_RATE), G.cam.zoomMin, G.cam.zoomMax);
    }, { passive: false });
    dom.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('keydown', (e) => {
      wakeAudio();
      if (e.code === 'Escape') { e.preventDefault(); handleEscape(); return; }
      if (G.mapOpen) {
        const mo = G.mo;
        if (e.code === 'Equal' || e.code === 'NumpadAdd') { e.preventDefault(); mapSetZoom(1.35); }
        else if (e.code === 'Minus' || e.code === 'NumpadSubtract') { e.preventDefault(); mapSetZoom(1 / 1.35); }
        else if (e.code === 'KeyR' || e.code === 'Digit0') { e.preventDefault(); mapResetView(); }
        else if (mo && (e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.code === 'ArrowUp' || e.code === 'ArrowDown')) {
          e.preventDefault();
          const step = e.shiftKey ? 160 : 70;
          if (e.code === 'ArrowLeft') mo.ox += step; else if (e.code === 'ArrowRight') mo.ox -= step;
          else if (e.code === 'ArrowUp') mo.oy += step; else mo.oy -= step;
          mapClamp();
        }
        return;
      }
      if (e.repeat) { if (e.code === 'Space') e.preventDefault(); return; }
      if (e.code === 'KeyM') { toggleSound(); return; }
      if (e.code === 'KeyA' || e.code === 'ArrowLeft') { G.keys.left = true; if (G.state === 'aim' || G.state === 'charging') e.preventDefault(); return; }
      if (e.code === 'KeyD' || e.code === 'ArrowRight') { G.keys.right = true; if (G.state === 'aim' || G.state === 'charging') e.preventDefault(); return; }
      if (modalOpen() || dom.title.classList.contains('is-active')) return;
      if (e.code === 'Space') { e.preventDefault(); if (G.state === 'aim') startCharge('key'); }
      else if (e.code === 'KeyQ') cycleClub(-1);
      else if (e.code === 'KeyE') cycleClub(1);
      else if (/^Digit[1-5]$/.test(e.code)) selectClub(parseInt(e.code.slice(5), 10) - 1);
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'KeyA' || e.code === 'ArrowLeft') G.keys.left = false;
      if (e.code === 'KeyD' || e.code === 'ArrowRight') G.keys.right = false;
      if (e.code === 'Space' && G.state === 'charging' && G.charge.source === 'key') { e.preventDefault(); releaseCharge(); }
    });
    window.addEventListener('blur', () => {
      G.keys.left = false; G.keys.right = false;
      if (G.state === 'charging') cancelCharge();
    });

    // touch controls
    const holdBtn = (btn, down, up) => {
      if (!btn) return;
      let activeId = null;
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault(); wakeAudio(); activeId = e.pointerId;
        try { btn.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        down(e);
      }, { passive: false });
      const finish = (e, cancelled) => {
        if (activeId !== null && e.pointerId !== undefined && e.pointerId !== activeId) return;
        activeId = null; up(e, cancelled);
      };
      btn.addEventListener('pointerup', (e) => { e.preventDefault(); finish(e, false); });
      btn.addEventListener('pointercancel', (e) => finish(e, true));
      btn.addEventListener('lostpointercapture', (e) => { if (activeId !== null) finish(e, true); });
    };
    holdBtn(dom.touchLeft, () => { G.keys.left = true; }, () => { G.keys.left = false; });
    holdBtn(dom.touchRight, () => { G.keys.right = true; }, () => { G.keys.right = false; });
    holdBtn(dom.touchSwing, () => {
      if (G.state !== 'charging') startCharge('touch');
    }, (e, cancelled) => {
      if (G.state !== 'charging' || G.charge.source !== 'touch') return;
      if (cancelled) cancelCharge(); else releaseCharge();
    });

    dom.btnStart.addEventListener('click', () => { wakeAudio(); startRound(0); });
    dom.btnGuide.addEventListener('click', () => { wakeAudio(); openGuide('features', null); });
    dom.btnMenu.addEventListener('click', () => { wakeAudio(); openPause(); });
    dom.clubPrev.addEventListener('click', () => { wakeAudio(); cycleClub(-1); });
    dom.clubNext.addEventListener('click', () => { wakeAudio(); cycleClub(1); });
    bindFullMapInput();

    document.addEventListener('click', (e) => {
      const el = e.target.closest ? e.target.closest('[data-action]') : null;
      if (!el) return;
      const act = el.getAttribute('data-action');
      if (act === 'sound') { toggleSound(); return; }
      handleModalAction(act, el, e);
    });

    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && G.state === 'charging') cancelCharge();
    });
  }
  function onResize() {
    if (!G.renderer) return;
    const w = window.innerWidth, h = window.innerHeight;
    G.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, CAMERA_SETTINGS.MAX_DEVICE_PIXEL_RATIO));
    G.renderer.setSize(w, h, false);
    G.camera.aspect = w / h; G.camera.updateProjectionMatrix();
    if (G.mapOpen && G.mo) layoutFullMap(true);
    if (isCoarse()) requestAnimationFrame(placeTouchControls);
  }

  /* ───────────── Frame loop ───────────── */
  function updateAimFromKeys(dt, rate) {
    let d = 0; if (G.keys.left) d -= 1; if (G.keys.right) d += 1;
    if (!d) return false;
    G.aimOffset = clamp(G.aimOffset + d * rate * dt, -MAX_AIM, MAX_AIM);
    G.aimDirty = true; return true;
  }
  function applyAimDirty() {
    if (!G.aimDirty) return;
    G.aimDirty = false; updateAimBase(); updateWindHud(); G.previewKey = '';
  }
  function frame(now) {
    requestAnimationFrame(frame);
    const elapsed = Math.max(0.001, (now - G.last) / 1000 || 0.016);
    const dt = Math.min(0.05, elapsed); G.last = now;
    if (!G.hole) return;
    const paused = G.state === 'paused';
    if (!paused) {
      G.time += dt; G.stateTime += dt;
      if (G.hole.update) G.hole.update(G.time, dt);
      if (G.sky) G.sky.material.uniforms.uTime.value = G.time;
      applyNight(dt);
      updateParticles(dt); updateConfetti(dt); updateWindMotes(dt);
      if (A) A.update();
    }
    if (G.levelFade) {
      updateLevelFade(dt);
    } else switch (G.state) {
      case 'title': updateTitleCamera(dt); break;
      case 'intro': {
        G.introT += dt;
        const u = easeInOut(G.introT / G.introDur), pose = computeAimPose();
        G.cam.pos.lerpVectors(G.cam.introStartPos, pose.pos, u);
        G.cam.look.lerpVectors(G.cam.introStartLook, pose.look, u);
        G.cam.fov = lerp(46, pose.fov, u); applyCamera();
        if (G.introT >= G.introDur * 0.9) { clearAimVisuals(); beginAim(true); snapAimCamera(); }
        break;
      }
      case 'aim': {
        updateAimFromKeys(dt, PHYSICS_SETTINGS.AIM_KEY_TURN_RATE_RAD_PER_SEC); applyAimDirty();
        updatePreview(false); updateAimCamera(dt);
        G.aim.ring.rotation.y = G.time * 0.35;
        G.aim.ring.scale.setScalar(G.aim.ringScale * (1 + 0.05 * Math.sin(G.time * 4.2)));
        break;
      }
      case 'charging': {
        const c = G.charge;
        c.power += c.dir * POWER_RATE * Math.min(0.25, elapsed);
        if (c.power >= 100) { c.power = 100; c.dir = -1; }
        else if (c.power <= 0) { c.power = 0; c.dir = 1; }
        updatePowerUI(c.power);
        updateAimFromKeys(dt, PHYSICS_SETTINGS.AIM_KEY_TURN_RATE_CHARGING_RAD_PER_SEC); applyAimDirty();
        updatePreview(false); updateAimCamera(dt);
        G.aim.ring.rotation.y = G.time * 0.5;
        G.aim.ring.scale.setScalar(G.aim.ringScale * (1 + 0.06 * Math.sin(G.time * 6.0)));
        break;
      }
      case 'flight': {
        G.physAcc = (G.physAcc || 0) + dt;
        let steps = 0;
        while (G.state === 'flight' && G.physAcc >= PHYS_DT && steps < PHYSICS_SETTINGS.MAX_PHYSICS_STEPS_PER_FRAME) { G.shot.time += PHYS_DT; physicsStep(PHYS_DT); G.physAcc -= PHYS_DT; steps++; }
        if (G.state !== 'flight' || G.physAcc > 0.25) G.physAcc = 0;
        if (G.state === 'flight') { updateFlightCamera(dt); updateFlightTrail(dt); }
        break;
      }
      case 'penalty': updatePenalty(dt); break;
      case 'landing': updateLanding(dt, Math.min(0.1, elapsed)); break;
      case 'holed': updateHoled(dt); break;
      case 'paused': break;
    }
    if (G.state !== 'title' && G.state !== 'boot' && G.hole) updateGolfer(dt);
    updateSunAndShadow(); syncBallVisuals(); updateTrailOpacity(dt);
    if (G.hole && !dom.hud.classList.contains('is-hidden')) drawMinimap();
    if (G.mapOpen) renderFullMap();
    G.renderer.render(G.scene, G.camera);
  }

  /* ───────────── Boot ───────────── */
  function showBootError(err) {
    if (!dom.bootError) return;
    dom.bootError.classList.remove('is-hidden');
    dom.bootError.textContent = 'Solstice Links could not start its 3D view. Try a recent desktop browser with WebGL enabled, then reload. (' + (err && err.message ? err.message : err) + ')';
    console.error('[Solstice Links]', err);
  }
  function boot() {
    try {
      if (!window.THREE) throw new Error('Three.js failed to load');
      if (!window.GolfConfig) throw new Error('Config module failed to load');
      if (!window.GolfTextures) throw new Error('Texture module failed to load');
      if (!window.GolfData || !window.GolfCourse) throw new Error('Course data failed to load');
      if (!window.GolfAudio) throw new Error('Audio module failed to load');
      window.__solstice = {
        G, startRound, loadHole, enterTitle, beginAim, fireShot, openPause, renderFinal, openGuide,
        nextHole, placeBall, selectClub, cycleClub, currentClub, distToPin, updatePreview, snapAimCamera,
        startCharge, releaseCharge, cancelCharge, renderHoleComplete, updateAimBase,
        openFullMap, closeFullMap, mapZoomAt, mapResetView, freshCourse, exitToTitle,
        get hole() { return G.hole; }, get preview() { return G.preview; }, get holes() { return HOLES; }
      };
      const start = () => {
        if (G.state !== 'boot') return;
        try {
          initScene();
          A = new window.GolfAudio(); G.audio = A;
          // Start the ambient bed at boot, then resume it on the first user gesture (autoplay policy).
          A.init();
          const resumeAudio = () => { if (A && A.ctx && A.ctx.state === 'suspended') A.ctx.resume().catch(() => {}); };
          window.addEventListener('pointerdown', resumeAudio, { once: true });
          window.addEventListener('keydown', resumeAudio, { once: true });
          bindInput(); updateSoundUI();
          updateNightToggle();
          enterTitle();
          G.last = performance.now();
          requestAnimationFrame(frame);
        } catch (err) { showBootError(err); }
      };
      const fonts = (document.fonts && document.fonts.ready) ? document.fonts.ready : Promise.resolve();
      const fontWait = Promise.race([fonts, new Promise((res) => setTimeout(res, TIMING_AND_FX_SETTINGS.FONT_LOAD_TIMEOUT_MS))]);
      // Decode the PNG textures from assets/textures before the first hole is built.
      Promise.all([window.GolfTextures.ready(), fontWait]).then(start, (err) => showBootError(err));
    } catch (err) { showBootError(err); }
  }
  window.addEventListener('error', (e) => { if (G.state === 'boot') showBootError(e.error || e.message); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  /* __BOOT__ */
})();
