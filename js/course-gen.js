/* ═══════════════ Solstice Links — random links generator ═══════════════
   Every round draws a fresh nine-hole course from a seed. The card is always
   par 36 and 3,381 yards: hole 3 is the island par 3, plus one more par 3,
   two par 5s and five par 4s. Par 4s and 5s are shaped as doglegs, S-bends,
   double doglegs and serpents so no two rounds ask the same questions. */
(function () {
  'use strict';
  const GD = window.GolfData;
  const { COURSE_SETTINGS, FLOWER_FIELD_SETTINGS, HOLE_NAME_POOLS } = window.GolfConfig;
  const { HOLES, clamp, lerp, TAU, mulberry32, sampleCurve } = GD;

  const TOTAL_YARDS = COURSE_SETTINGS.TOTAL_YARDS;
  const NAME_POOLS = HOLE_NAME_POOLS;

  const rand = (rng, a, b) => a + (b - a) * rng();
  const randInt = (rng, a, b) => Math.floor(rand(rng, a, b + 1));
  const r2 = (v) => Math.round(v * 100) / 100;
  const r1 = (v) => Math.round(v * 10) / 10;

  function shuffle(rng, list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function randomSeed() {
    try {
      const a = new Uint32Array(1);
      if (window.crypto && window.crypto.getRandomValues) { window.crypto.getRandomValues(a); return a[0] >>> 0; }
    } catch (e) { /* fall through */ }
    return ((Date.now() & 0xffffffff) ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
  }

  function courseCode(seed) {
    return ('0000' + (seed >>> 0).toString(36).toUpperCase()).slice(-4);
  }

  /* Turn a handful of key points into dense, well-behaved [t, x] knots.
     Smoothstep easing between anchors keeps fairways flat at the tee and green
     and bounds the steepest part of every bend. */
  function anchorsToKnots(L, anchors) {
    const A = anchors.slice().sort((a, b) => a.t - b.t);
    const evalX = (t) => {
      if (t <= A[0].t) return A[0].x;
      if (t >= A[A.length - 1].t) return A[A.length - 1].x;
      let i = 0;
      while (i < A.length - 2 && t > A[i + 1].t) i++;
      const a = A[i], b = A[i + 1];
      const u = clamp((t - a.t) / (b.t - a.t), 0, 1);
      return lerp(a.x, b.x, u * u * (3 - 2 * u));
    };
    const times = [];
    for (let i = 1; i <= 18; i++) times.push(r2(L * i / 18));
    A.forEach((a) => { if (a.t > 0.5 && a.t < L - 2) times.push(r2(a.t)); });
    times.sort((a, b) => a - b);
    const knots = [[-140, 0], [-50, 0], [0, 0]];
    let lastT = 0;
    for (const t of times) {
      if (t >= L - 1.5 || t - lastT < 2.5) continue;
      knots.push([r1(t), r2(evalX(t))]);
      lastT = t;
    }
    const endX = r2(evalX(L));
    knots.push([r1(L), endX], [r1(L + 70), endX], [r1(L + 150), endX]);
    return { knots, endX };
  }

  /* Shape the centreline. side +1 bends right (positive x), -1 bends left. */
  function shapePath(rng, par, L, shape, side) {
    const info = { shape, side };
    let anchors;
    if (shape === 'gentle') {
      info.amp = side * (par === 3 ? rand(rng, 4, 11) : rand(rng, 7, 16));
      anchors = [{ t: 0, x: 0 }, { t: L * 0.28, x: 0 }, { t: L * 0.74, x: info.amp }, { t: L, x: info.amp }];
    } else if (shape === 'dogleg') {
      const t1 = L * rand(rng, 0.30, 0.37), t2 = L * rand(rng, 0.57, 0.64);
      const cap = 0.45 * (t2 - t1);
      info.t1 = t1; info.t2 = t2;
      info.amp = side * Math.min(rand(rng, par === 4 ? 34 : 36, par === 4 ? 46 : 50), cap);
      anchors = [{ t: 0, x: 0 }, { t: t1, x: 0 }, { t: t2, x: info.amp }, { t: L, x: info.amp }];
    } else if (shape === 's-bend') {
      const t1 = L * rand(rng, 0.12, 0.17), t2 = L * rand(rng, 0.38, 0.43), t3 = L * rand(rng, 0.70, 0.76);
      const cap = 0.42 * (t3 - t2);
      let a = rand(rng, 18, 30), b = rand(rng, 14, 26);
      if (a + b > cap) { const k = cap / (a + b); a *= k; b *= k; }
      info.a = a; info.b = b; info.t1 = t1; info.t2 = t2; info.t3 = t3;
      anchors = [{ t: 0, x: 0 }, { t: t1, x: 0 }, { t: t2, x: side * a }, { t: t3, x: -side * b }, { t: L, x: -side * b }];
    } else if (shape === 'double') {
      const t1 = L * rand(rng, 0.12, 0.16), t2 = L * rand(rng, 0.34, 0.39), t3 = L * rand(rng, 0.66, 0.72);
      const cap = 0.42 * (t3 - t2);
      let a = rand(rng, 28, 38), b = rand(rng, 18, 30);
      if (a + b > cap) { const k = cap / (a + b); a *= k; b *= k; }
      info.a = a; info.b = b; info.t1 = t1; info.t2 = t2; info.t3 = t3;
      anchors = [{ t: 0, x: 0 }, { t: t1, x: 0 }, { t: t2, x: side * a }, { t: t3, x: -side * b }, { t: L, x: -side * b }];
    } else if (shape === 'serpent') {
      const t1 = L * rand(rng, 0.12, 0.16), t2 = L * rand(rng, 0.33, 0.37), t3 = L * rand(rng, 0.54, 0.58), t4 = L * rand(rng, 0.76, 0.80);
      const cap1 = 0.42 * (t3 - t2), cap2 = 0.42 * (t4 - t3);
      let a = rand(rng, 14, 25), b = rand(rng, 14, 25), c = rand(rng, 14, 25);
      if (a + b > cap1) { const k = cap1 / (a + b); a *= k; b *= k; }
      if (b + c > cap2) { const k = cap2 / (b + c); b *= k; c *= k; }
      info.a = a; info.b = b; info.c = c; info.t1 = t1; info.t2 = t2; info.t3 = t3; info.t4 = t4;
      anchors = [{ t: 0, x: 0 }, { t: t1, x: 0 }, { t: t2, x: side * a }, { t: t3, x: -side * b }, { t: t4, x: side * c }, { t: L, x: side * c }];
    } else {
      info.amp = side * rand(rng, 3, 10);
      anchors = [{ t: 0, x: 0 }, { t: L * 0.35, x: 0 }, { t: L * 0.8, x: info.amp }, { t: L, x: info.amp }];
    }
    const p = anchorsToKnots(L, anchors);
    info.knots = p.knots; info.endX = p.endX;
    return info;
  }

  function makePars(rng) {
    const pars = new Array(9).fill(4);
    pars[2] = 3; // the island third is a fixture of the links
    const slots = shuffle(rng, [0, 1, 4, 5, 6, 7, 8]);
    pars[slots[0]] = 3;
    pars[slots[1]] = 5;
    pars[slots[2]] = 5;
    return pars;
  }

  function makeYardages(rng, pars) {
    const base = (p) => p === 3 ? 150 : (p === 4 ? 407 : 531);
    const wig = (p) => p === 3 ? 10 : (p === 4 ? 22 : 19);
    const lo = (p) => p === 3 ? 126 : (p === 4 ? 350 : 486);
    const hi = (p) => p === 3 ? 170 : (p === 4 ? 460 : 568);
    const yards = pars.map((p) => clamp(Math.round(base(p) + rand(rng, -wig(p), wig(p))), lo(p), hi(p)));
    let diff = TOTAL_YARDS - yards.reduce((a, b) => a + b, 0);
    const order = shuffle(rng, [0, 1, 2, 3, 4, 5, 6, 7, 8]);
    let guard = 0;
    while (diff !== 0 && guard++ < 400) {
      let progress = false;
      for (const i of order) {
        const p = pars[i];
        if (diff > 0 && yards[i] < hi(p)) { const step = Math.min(diff, hi(p) - yards[i], 5); yards[i] += step; diff -= step; progress = true; }
        else if (diff < 0 && yards[i] > lo(p)) { const step = Math.min(-diff, yards[i] - lo(p), 5); yards[i] -= step; diff += step; progress = true; }
        if (diff === 0) break;
      }
      if (!progress) break;
    }
    return yards;
  }

  function pickShape(rng, par) {
    if (par === 3) return rng() < 0.5 ? 'straight' : 'gentle';
    if (par === 4) { const r = rng(); return r < 0.12 ? 'gentle' : (r < 0.60 ? 'dogleg' : 's-bend'); }
    const r = rng(); return r < 0.34 ? 'dogleg' : (r < 0.67 ? 'double' : 'serpent');
  }

  function chooseName(rng, shape, par, used) {
    const order = shape === 'island' ? ['island'] : shape === 'serpent' ? ['serpent', 'sBend'] : (shape === 's-bend' || shape === 'double') ? ['sBend', 'serpent'] : (shape === 'dogleg' || shape === 'gentle') && par > 3 ? ['dogleg', 'sBend'] : ['par3', 'dogleg'];
    for (const key of order) {
      const pool = shuffle(rng, NAME_POOLS[key]);
      for (const name of pool) if (!used.has(name)) { used.add(name); return name; }
    }
    let name = 'Links ' + (used.size + 1);
    used.add(name); return name;
  }

  function makeBlurb(def, shape, side, features) {
    const tw = (s) => s > 0 ? 'right' : 'left';
    const hasWater = features.ponds || features.creeks;
    if (shape === 'island') {
      const islShape = def.island && def.island.shape;
      if (islShape === 's-shape') return 'The signature hole. One clean strike over the bay to an S-shaped island green that snakes back into the sea.';
      if (islShape === 'l-shape') return 'The signature hole. One clean strike over the bay to an L-shaped island, with an arm of rough curling behind the green.';
      if (islShape === 'kidney') return 'The signature hole. One clean strike over the bay to a kidney-shaped island green pinched by the sea.';
      return 'The signature hole. One clean strike over the bay to a green held by the sea.';
    }
    if (shape === 'serpent') return 'A twisting three-shot serpent that bends from side to side. Position beats power on the way home.';
    if (shape === 'double') return 'A double dogleg that swings ' + tw(side) + ' and then ' + tw(-side) + '. Two well-placed swings unlock the green.';
    if (shape === 's-bend') return 'An S-bend that first bends ' + tw(side) + ', then snaps back ' + tw(-side) + '. Stay on the short grass and leave yourself the right angle.';
    if (shape === 'dogleg') return 'A sweeping ' + tw(side) + '-hand dogleg. Hug the corner, but mind the ' + (hasWater ? 'water' : 'sentinel bunkers') + ' on the inside.';
    if (def.par === 3) {
      if (hasWater) return 'A short iron over water to a green ringed by sand. Commit to the carry and trust the club.';
      return 'A short iron with a gentle ' + tw(side) + '-hand tilt. ' + (features.bunkers ? 'The green is pinched by guarding bunkers.' : 'Take dead aim and use the sea breeze.');
    }
    return 'A gentler ' + tw(side) + '-hand bend with a look at the green in two. ' + (hasWater ? 'Water waits for the loose approach.' : 'Bunkers guard the short grass off the tee.');
  }

  /* Build the signature island from overlapping elliptical lobes. That lets the
     shoreline read as a classic oval, a snaking S, an L or a kidney/peanut.
     Lobe offsets are stored relative to the green centre so course.js and the
     minimap only need (gx, gt) to rebuild the exact coastline. */
  function makeIslandShape(rng, gt) {
    const roll = rng();
    const flip = rng() < 0.5 ? -1 : 1;
    let shape, shapeLabel, lobes;
    if (roll < 0.34) {
      shape = 'oval'; shapeLabel = 'Oval';
      lobes = [{ dx: 0, dt: 0, rx: r2(rand(rng, 40, 44)), rt: r2(rand(rng, 33, 36.5)) }];
    } else if (roll < 0.59) {
      shape = 's-shape'; shapeLabel = 'S-shaped';
      lobes = [
        { dx: 0, dt: 0, rx: r2(rand(rng, 24.5, 26.5)), rt: r2(rand(rng, 23.5, 25.5)) },
        { dx: r2(flip * rand(rng, 20, 22)), dt: r2(rand(rng, -10, -8)), rx: r2(rand(rng, 19, 21)), rt: r2(rand(rng, 16.5, 18.5)) },
        { dx: r2(-flip * rand(rng, 1, 3)), dt: r2(rand(rng, -26, -24)), rx: r2(rand(rng, 18, 20)), rt: r2(rand(rng, 15.5, 17.5)) },
        { dx: r2(flip * rand(rng, 14, 16)), dt: r2(rand(rng, -37, -35)), rx: r2(rand(rng, 15.5, 17.5)), rt: r2(rand(rng, 13.5, 15.5)) }
      ];
    } else if (roll < 0.84) {
      shape = 'l-shape'; shapeLabel = 'L-shaped';
      lobes = [
        { dx: 0, dt: 0, rx: r2(rand(rng, 24.5, 26.5)), rt: r2(rand(rng, 23.5, 25.5)) },
        { dx: r2(flip * rand(rng, 26, 28)), dt: r2(rand(rng, -4, -1)), rx: r2(rand(rng, 19, 21)), rt: r2(rand(rng, 14.5, 16.5)) },
        { dx: r2(flip * rand(rng, 1, 3)), dt: r2(rand(rng, -28, -26)), rx: r2(rand(rng, 14.5, 16.5)), rt: r2(rand(rng, 19, 21)) }
      ];
    } else {
      shape = 'kidney'; shapeLabel = 'Kidney';
      lobes = [
        { dx: 0, dt: 0, rx: r2(rand(rng, 24.5, 26.5)), rt: r2(rand(rng, 23.5, 25.5)) },
        { dx: r2(flip * rand(rng, 12, 14)), dt: r2(rand(rng, -14, -12)), rx: r2(rand(rng, 11.5, 13)), rt: r2(rand(rng, 11.5, 13)) },
        { dx: r2(flip * rand(rng, 22, 24)), dt: r2(rand(rng, -26, -24)), rx: r2(rand(rng, 18, 20)), rt: r2(rand(rng, 16.5, 18.5)) }
      ];
    }
    let minDt = Infinity, maxDt = -Infinity, maxAbsX = 0;
    for (const l of lobes) {
      minDt = Math.min(minDt, l.dt - l.rt);
      maxDt = Math.max(maxDt, l.dt + l.rt);
      maxAbsX = Math.max(maxAbsX, Math.abs(l.dx) + l.rx);
    }
    return {
      shape, shapeLabel, lobes,
      rx: r2(maxAbsX), rt: r2((maxDt - minDt) / 2),
      bounds: { minDt: r2(minDt), maxDt: r2(maxDt) },
      gapStart: randInt(rng, 34, 40), gapEnd: r2(gt + minDt + 4),
      backTee: -46, teeLeft: -66, teeRight: 66
    };
  }

  function buildHole(index, par, yards, shape, rng, usedNames) {
    const L = yards, gt = L;
    const islandShape = shape === 'island';
    const side = rng() < 0.5 ? -1 : 1;
    const pathInfo = islandShape
      ? Object.assign(anchorsToKnots(L, [{ t: 0, x: 0 }, { t: L, x: 0 }]), { shape, side: 1 })
      : shapePath(rng, par, L, shape, side);
    const knots = pathInfo.knots;
    const centerAt = (t) => sampleCurve(knots, t);

    /* Green complex */
    const greenDx = islandShape ? r2(rand(rng, -2.5, 2.5)) : 0;
    const gx = pathInfo.endX + greenDx;
    let rx, rt;
    if (par === 3) { rx = islandShape ? rand(rng, 14.2, 16.2) : rand(rng, 11.8, 14.6); rt = islandShape ? rand(rng, 13.0, 15.0) : rand(rng, 10.8, 13.0); }
    else if (par === 4) { rx = rand(rng, 11.4, 13.4); rt = rand(rng, 10.4, 12.4); }
    else { rx = rand(rng, 11.8, 13.8); rt = rand(rng, 10.5, 12.8); }
    const green = {
      dx: greenDx, dt: 0, rx: r2(rx), rt: r2(rt),
      pinDx: r2(rand(rng, -0.22, 0.22) * rx), pinDt: r2(rand(rng, -0.2, 0.2) * rt),
      tiltX: r2(rand(rng, -0.016, 0.016)), tiltT: r2(rand(rng, -0.014, 0.014))
    };

    const island = islandShape ? makeIslandShape(rng, gt) : null;
    const islandFieldAt = (x, t) => {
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

    /* Fairway width profile (full width in yards) */
    const fwStart = randInt(rng, 14, 18);
    const noFairway = par === 3;
    let fwKnots;
    if (noFairway) fwKnots = [[0, 10], [r1(L), 10]];
    else {
      const twist = shape === 's-bend' || shape === 'double' || shape === 'serpent';
      const base = shape === 'gentle' ? 31 : (twist ? 26 : 27);
      const widths = [rand(rng, 17, 21), rand(rng, base - 1.5, base + 3), rand(rng, base - 2, base + 3.5), rand(rng, base - 2.5, base + 2.5), rand(rng, 16, 20)];
      fwKnots = widths.map((w, i) => [r1(L * i / 4), r1(clamp(w, 16, 33))]);
    }
    const fwHalfLocal = (t) => noFairway ? 6.5 : sampleCurve(fwKnots, clamp(t, fwStart, gt)) * 0.5;

    /* Hazard stores: absolute-space copies for collision tests, def-space for course.js */
    const absCreeks = [], defCreeks = [];
    const ponds = [], defPonds = [];
    const bunkers = [], defBunkers = [];

    /* Creeks — a diagonal-ish burn across the fairway short of the green */
    if (!islandShape && par >= 4 && rng() < 0.44) {
      const cw = rand(rng, 3.6, 5.2), camp = rand(rng, 3.5, 6.2), chw = cw / 2;
      const maxT = L - rt - 13 - camp - chw - 1.5;
      const minT = Math.max(115, L * (par === 5 ? 0.50 : 0.60));
      if (maxT > minT + 6) {
        const ct = rand(rng, minT, Math.min(maxT, L * (par === 5 ? 0.78 : 0.74)));
        const c = { t: ct, hw: chw, amp: camp };
        absCreeks.push(c);
        defCreeks.push({ t: r1(ct), w: r2(cw), amp: r2(camp), freq: +rand(rng, 0.045, 0.065).toFixed(3), phase: r2(rand(rng, 0, TAU)) });
      }
    }

    const pondFits = (p) => {
      if (Math.abs(p.x) + p.rx > 82) return false;
      if (p.t - p.rt < 74) return false;
      if (p.t + p.rt > L + 34) return false;
      if (Math.pow(p.x / (5.2 + p.rx + 4), 2) + Math.pow(p.t / (8.5 + p.rt + 4), 2) < 1) return false;
      const dx = p.x - gx, dt = p.t - gt;
      if (Math.pow(dx / (p.rx + rx + 4), 2) + Math.pow(dt / (p.rt + rt + 4), 2) < 1) return false;
      for (const c of absCreeks) if (Math.abs(p.t - c.t) < p.rt + c.amp + c.hw + 10) return false;
      for (const q of ponds) if (Math.pow((p.x - q.x) / (p.rx + q.rx + 4.5), 2) + Math.pow((p.t - q.t) / (p.rt + q.rt + 4.5), 2) < 1) return false;
      if (island) {
        // Island ponds are never generated today; keep any future ones well inside solid land.
        for (let k = 0; k < 8; k++) {
          const a = k / 8 * TAU;
          if (islandFieldAt(p.x + Math.cos(a) * p.rx, p.t + Math.sin(a) * p.rt) > 0.88) return false;
        }
      }
      return true;
    };
    const pushPond = (p, greenRel) => {
      const b = { x: p.x, t: p.t, rx: r2(p.rx), rt: r2(p.rt) };
      if (greenRel) {
        defPonds.push({ from: 'green', dx: r2(b.x - gx), dt: r2(b.t - gt), rx: b.rx, rt: b.rt });
        b.x = gx + r2(b.x - gx); b.t = gt + r2(b.t - gt);
      } else {
        const tr = r1(b.t), dx = r2(b.x - centerAt(tr));
        defPonds.push({ t: tr, dx, rx: b.rx, rt: b.rt });
        b.t = tr; b.x = centerAt(tr) + dx;
      }
      ponds.push(b);
    };

    if (!islandShape && par === 3) {
      /* A front carry pond on roughly half of the non-island short holes */
      if (rng() < 0.5) {
        for (let k = 0; k < 5; k++) {
          const p = { rx: rand(rng, 11.5, 16.5), rt: rand(rng, 7.5, 10.5) };
          p.x = gx + side * rand(rng, -4, 4);
          p.t = gt - rt - p.rt - rand(rng, 6, 11);
          if (pondFits(p)) { pushPond(p, true); break; }
        }
      }
    } else if (!islandShape) {
      if (rng() < 0.64) {
        for (let k = 0; k < 6; k++) {
          const sp = k < 2 ? (k === 0 ? side : -side) : (rng() < 0.5 ? -1 : 1);
          const p = { rx: rand(rng, 8.5, 12.8), rt: rand(rng, 12, 16.5) };
          p.x = gx + sp * (rx + p.rx + rand(rng, 2.5, 6.5));
          p.t = gt + rand(rng, -9, 2) - p.rt * 0.18;
          if (pondFits(p)) { pushPond(p, true); break; }
        }
      }
      if (rng() < (par === 5 ? 0.40 : 0.24)) {
        for (let k = 0; k < 8; k++) {
          const t = L * (par === 5 ? rand(rng, 0.38, 0.58) : rand(rng, 0.44, 0.62));
          const half = fwHalfLocal(t), sp = rng() < 0.5 ? -1 : 1;
          const p = { rx: rand(rng, 8, 11.5), rt: rand(rng, 12, 16.5) };
          p.x = centerAt(t) + sp * (half * rand(rng, 0.58, 0.88) + p.rx * 0.62);
          p.t = t;
          if (pondFits(p)) { pushPond(p, false); break; }
        }
      }
    }

    /* Bunkers */
    const bunkerFits = (b, greenRel) => {
      if (Math.abs(b.x) + b.rx > 82) return false;
      if (b.t - b.rt < 20 || b.t + b.rt > L + 38) return false;
      if (!greenRel) {
        const dx = b.x - gx, dt = b.t - gt;
        if (Math.pow(dx / (rx + b.rx + 3.5), 2) + Math.pow(dt / (rt + b.rt + 3.5), 2) < 1) return false;
      }
      for (const p of ponds) if (Math.pow((b.x - p.x) / (b.rx + p.rx + 3.5), 2) + Math.pow((b.t - p.t) / (b.rt + p.rt + 3.5), 2) < 1) return false;
      for (const c of absCreeks) if (Math.abs(b.t - c.t) < b.rt + c.amp + c.hw + 6) return false;
      for (const q of bunkers) if (Math.pow((b.x - q.x) / (b.rx + q.rx + 2.6), 2) + Math.pow((b.t - q.t) / (b.rt + q.rt + 2.6), 2) < 1) return false;
      if (island) {
        if (islandFieldAt(b.x, b.t) > 0.84) return false;
        for (let k = 0; k < 48; k++) {
          const a = k / 48 * TAU;
          if (islandFieldAt(b.x + Math.cos(a) * b.rx, b.t + Math.sin(a) * b.rt) > 0.87) return false;
        }
      }
      return true;
    };
    const pushBunker = (b, greenRel) => {
      const rxb = r2(b.rx), rtb = r2(b.rt), depth = r2(b.depth);
      if (greenRel) {
        const dx = r2(b.x - gx), dt = r2(b.t - gt);
        defBunkers.push({ from: 'green', dx, dt, rx: rxb, rt: rtb, depth });
        bunkers.push({ x: gx + dx, t: gt + dt, rx: rxb, rt: rtb });
      } else {
        const tr = r1(b.t), dx = r2(b.x - centerAt(tr));
        defBunkers.push({ t: tr, dx, rx: rxb, rt: rtb, depth });
        bunkers.push({ x: centerAt(tr) + dx, t: tr, rx: rxb, rt: rtb });
      }
    };
    const tryGreenBunker = (sideSign, mode) => {
      for (let k = 0; k < 6; k++) {
        const b = { rx: rand(rng, 6.2, 8.8), rt: rand(rng, 7.6, 10.8), depth: rand(rng, 0.34, 0.48) };
        if (island) { b.rx = rand(rng, 5.8, 7.6); b.rt = rand(rng, 7.0, 9.2); }
        if (mode === 'front') {
          b.x = gx + sideSign * (rx * 0.82 + b.rx * 0.62 + rand(rng, 2.2, 3.6));
          b.t = gt - (rt * 0.9 + b.rt * 0.62 + rand(rng, 2.2, 4.2));
        } else {
          const gap = island ? rand(rng, 2.4, 3.4) : rand(rng, 3.0, 5.2);
          b.x = gx + sideSign * (rx + b.rx + gap);
          b.t = gt + rand(rng, -rt * 0.25, rt * 0.3);
        }
        if (bunkerFits(b, true)) return b;
      }
      return null;
    };

    const tryIslandBunker = (angle) => {
      for (let k = 0; k < 6; k++) {
        const b = { rx: rand(rng, 5.4, 7.2), rt: rand(rng, 6.2, 8.4), depth: rand(rng, 0.34, 0.48) };
        const gap = rand(rng, 2.6, 4.0);
        b.x = gx + Math.cos(angle) * (rx * 1.05 + b.rx + gap);
        b.t = gt + Math.sin(angle) * (rt * 1.05 + b.rt + gap);
        if (bunkerFits(b, true)) return b;
      }
      return null;
    };
    if (island) {
      // Walk around the green and tuck one or two bunkers into whichever island arm fits them.
      const wanted = rng() < 0.74 ? (rng() < 0.34 ? 2 : 1) : 0;
      const startAngle = rng() * TAU;
      const angles = [];
      for (let k = 0; k < 12; k++) angles.push(startAngle + k * TAU / 12);
      for (let k = angles.length - 1; k > 0; k--) { const j = Math.floor(rng() * (k + 1)); const tmp = angles[k]; angles[k] = angles[j]; angles[j] = tmp; }
      let placedIslandBunkers = 0;
      for (const angle of angles) {
        if (placedIslandBunkers >= wanted) break;
        const b = tryIslandBunker(angle);
        if (b) { pushBunker(b, true); placedIslandBunkers++; }
      }
    } else {
      const s0 = rng() < 0.5 ? -1 : 1;
      const b1 = tryGreenBunker(s0, 'front'); if (b1) pushBunker(b1, true);
      const b2 = tryGreenBunker(-s0, 'front'); if (b2) pushBunker(b2, true);
      const third = par === 3 ? rng() < 0.25 : rng() < 0.34;
      if (third) {
        const b3 = tryGreenBunker(s0, 'side') || tryGreenBunker(-s0, 'side');
        if (b3) pushBunker(b3, true);
      }
      for (let k = 0; k < 5 && bunkers.length < 2; k++) {
        const bk = tryGreenBunker(k % 2 ? -s0 : s0, 'side');
        if (bk) pushBunker(bk, true);
      }
    }

    /* Fairway bunkers — one guards the corner of a dogleg, the rest pinch landing zones */
    const fwWanted = par === 4 ? 1 + (rng() < 0.5 ? 1 : 0) : (par === 5 ? 2 + (rng() < 0.35 ? 1 : 0) : 0);
    for (let n = 0; n < fwWanted; n++) {
      let placed = false;
      for (let k = 0; k < 20 && !placed; k++) {
        let t, bs;
        if (shape === 'dogleg' && n === 0) {
          t = rand(rng, pathInfo.t1 + (pathInfo.t2 - pathInfo.t1) * 0.5, pathInfo.t2 - 5); bs = side;
        } else {
          t = par === 4 ? rand(rng, L * 0.38, L * 0.70) : (n === 0 ? rand(rng, L * 0.34, L * 0.55) : rand(rng, L * 0.60, L * 0.79));
          bs = rng() < 0.5 ? -1 : 1;
        }
        const half = fwHalfLocal(t);
        if (half < 10.5) continue;
        const b = { rx: rand(rng, 6.2, 8.6), rt: rand(rng, 11.2, 16), depth: rand(rng, 0.34, 0.48) };
        b.t = t; b.x = centerAt(t) + bs * half * rand(rng, 0.58, 0.9);
        if (b.t < 72 || b.t > L - rt - 20) continue;
        if (!bunkerFits(b, false)) continue;
        pushBunker(b, false); placed = true;
      }
    }

    /* Ocean, scenery, and the finishing touches */
    const lighthouse = island
      ? { x: r1((rng() < 0.5 ? -1 : 1) * rand(rng, 30, 40)), t: r1(gt + island.bounds.maxDt + rand(rng, 10, 15)), water: true }
      : (rng() < 0.22 ? { x: r1(side * rand(rng, 96, 101)), t: r1(L + rand(rng, 26, 42)), water: true } : null);

    const treeCount = island ? randInt(rng, 26, 42) : (par === 3 ? randInt(rng, 55, 110) : (par === 5 ? randInt(rng, 112, 190) : randInt(rng, 140, 235)));
    const trees = island
      ? { count: treeCount, cypress: r2(rand(rng, 0.18, 0.34)), seed: randInt(rng, 1, 999999999), minD: 8, nearProb: 0, tMin: -36, tMax: 26, xMin: -56, xMax: 56 }
      : { count: treeCount, cypress: r2(rand(rng, 0.08, 0.52)), seed: randInt(rng, 1, 999999999), minD: r2(rand(rng, 6.4, 9.0)), nearProb: r2(rand(rng, 0.44, 0.7)), tMin: -34, tMax: L + 56, xMin: -98, xMax: 98, rightBias: rng() < 0.28 ? r2(rand(rng, 1.06, 1.28)) : 1 };
    const grass = island
      ? { count: randInt(rng, 170, 230), tMin: -38, tMax: Math.round(L + 36), xMin: -56, xMax: 56 }
      : { count: randInt(rng, par === 3 ? 260 : 170, par === 3 ? 480 : 540), tMin: -34, tMax: L + 66, xMin: -98, xMax: 98 };
    const flowers = island ? 0 : (par === 3 ? (rng() < 0.65 ? randInt(rng, 80, 180) : 0) : (rng() < 0.35 ? randInt(rng, 40, 110) : 0));

    /* Optional flower field meadow in the rough beside the fairway */
    let flowerField = null;
    if (!islandShape && rng() < FLOWER_FIELD_SETTINGS.SPAWN_CHANCE) {
      for (let attempt = 0; attempt < 16; attempt++) {
        const fieldRx = r2(rand(rng, FLOWER_FIELD_SETTINGS.MIN_RADIUS_X_YARDS, FLOWER_FIELD_SETTINGS.MAX_RADIUS_X_YARDS));
        const fieldRt = r2(rand(rng, FLOWER_FIELD_SETTINGS.MIN_RADIUS_T_YARDS, FLOWER_FIELD_SETTINGS.MAX_RADIUS_T_YARDS));
        const minFieldT = Math.max(32, fieldRt + 12);
        const maxFieldT = L - fieldRt - 10;
        if (maxFieldT <= minFieldT) break;
        const fieldT = r1(rand(rng, minFieldT, maxFieldT));
        const fieldSide = rng() < 0.5 ? -1 : 1;
        const halfWidth = fwHalfLocal(fieldT);
        const fieldX = r2(centerAt(fieldT) + fieldSide * (halfWidth + FLOWER_FIELD_SETTINGS.FAIRWAY_EDGE_GAP_YARDS + fieldRx * 0.75));
        if (Math.abs(fieldX) + fieldRx > 90) continue;
        // Skip placements that collide with the green or any water/sand hazard
        const greenDxCheck = (fieldX - gx) / (rx + fieldRx + 4);
        const greenDtCheck = (fieldT - gt) / (rt + fieldRt + 4);
        if (greenDxCheck * greenDxCheck + greenDtCheck * greenDtCheck < 1) continue;
        const overlapsPond = ponds.some((pond) => {
          const dx = (fieldX - pond.x) / (pond.rx + fieldRx + 3);
          const dt = (fieldT - pond.t) / (pond.rt + fieldRt + 3);
          return dx * dx + dt * dt < 1;
        });
        if (overlapsPond) continue;
        const overlapsCreek = absCreeks.some((creek) => Math.abs(fieldT - creek.t) < fieldRt + creek.amp + creek.hw + 4);
        if (overlapsCreek) continue;
        const overlapsBunker = bunkers.some((bunker) => {
          const dx = (fieldX - bunker.x) / (bunker.rx + fieldRx + 2);
          const dt = (fieldT - bunker.t) / (bunker.rt + fieldRt + 2);
          return dx * dx + dt * dt < 1;
        });
        if (overlapsBunker) continue;
        flowerField = {
          x: fieldX,
          t: fieldT,
          rx: fieldRx,
          rt: fieldRt,
          count: randInt(rng, FLOWER_FIELD_SETTINGS.MIN_BLOSSOM_COUNT, FLOWER_FIELD_SETTINGS.MAX_BLOSSOM_COUNT),
          seed: randInt(rng, 1, 999999999)
        };
        break;
      }
    }
    const undulation = island ? 0 : r2(rand(rng, 0.55, 1.6));
    const teeH = island ? r2(rand(rng, 4.0, 4.8)) : r2(rand(rng, 3.2, 8.6));
    const greenH = island ? r2(rand(rng, 1.8, 2.4)) : (par === 3 && rng() < 0.24 ? r2(rand(rng, 6.2, 8.8)) : r2(rand(rng, 1.6, 3.5)));
    const wind = { speed: randInt(rng, COURSE_SETTINGS.MIN_WIND_SPEED_MPH, COURSE_SETTINGS.MAX_WIND_SPEED_MPH), dir: randInt(rng, 0, 359) };
    const coast = {
      front: -46, back: Math.round(L + 96 + rand(rng, 0, 14)),
      left: -Math.round(rand(rng, 106, 108)), right: Math.round(rand(rng, 106, 108)), width: r2(rand(rng, 26, 32))
    };

    const name = chooseName(rng, shape, par, usedNames);
    const def = {
      id: index + 1, name, par, yards: L, blurb: '',
      teeH, greenH, undulation,
      knots, green, fwStart, fwKnots,
      bunkers: defBunkers, ponds: defPonds, creeks: defCreeks,
      wind, trees, grass,
      rocks: rng() < 0.76, flowers, coast
    };
    if (noFairway) def.noFairway = true;
    if (island) { def.island = island; def.rocksIsland = true; def.showcase = true; }
    if (lighthouse) def.lighthouse = lighthouse;
    if (flowerField) def.flowerField = flowerField;
    def.shape = shape;
    def.blurb = makeBlurb(def, shape, side, { ponds: ponds.length > 0, creeks: defCreeks.length > 0, bunkers: bunkers.length > 0 });
    return def;
  }

  /* Build a complete nine-hole course for a numeric seed. Pure: does not touch HOLES. */
  function generateCourse(seed) {
    let s = (seed === undefined || seed === null) ? randomSeed() : (seed >>> 0);
    const rng = mulberry32((s ^ 0x9e3779b9) >>> 0);
    const pars = makePars(rng);
    const yards = makeYardages(rng, pars);
    const usedNames = new Set();
    const holes = [];
    for (let i = 0; i < COURSE_SETTINGS.HOLE_COUNT; i++) {
      const shape = i === COURSE_SETTINGS.ISLAND_HOLE_INDEX ? 'island' : pickShape(rng, pars[i]);
      holes.push(buildHole(i, pars[i], yards[i], shape, rng, usedNames));
    }
    return { seed: s, holes };
  }

  /* Generate and swap the active course into GolfData.HOLES (kept live for course.js & game.js). */
  function setCourse(seed) {
    const c = generateCourse(seed);
    HOLES.length = 0;
    for (const h of c.holes) HOLES.push(h);
    return { seed: c.seed, code: courseCode(c.seed), holes: HOLES };
  }

  GD.generateCourse = generateCourse;
  GD.setCourse = setCourse;
  GD.randomSeed = randomSeed;
  GD.courseCode = courseCode;
  GD.TOTAL_YARDS = TOTAL_YARDS;
})();
