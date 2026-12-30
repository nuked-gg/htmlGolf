/* ═══════════════ Solstice Links — course data & shared helpers ═══════════════ */
(function () {
  'use strict';

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const TAU = Math.PI * 2;

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* Smooth 1-D Catmull-Rom style interpolation through [t, value] knots */
  function sampleCurve(knots, t) {
    const n = knots.length;
    if (t <= knots[0][0]) return knots[0][1];
    if (t >= knots[n - 1][0]) return knots[n - 1][1];
    let i = 0;
    while (i < n - 2 && t > knots[i + 1][0]) i++;
    const k0 = knots[i], k1 = knots[i + 1];
    const p1 = k0[1], p2 = k1[1], dt = k1[0] - k0[0], u = (t - k0[0]) / dt;
    const m1 = i > 0 ? (p2 - knots[i - 1][1]) / (k1[0] - knots[i - 1][0]) : (p2 - p1) / dt;
    const m2 = i < n - 2 ? (knots[i + 2][1] - p1) / (knots[i + 2][0] - k0[0]) : (p2 - p1) / dt;
    const u2 = u * u, u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
    return h00 * p1 + h10 * dt * m1 + h01 * p2 + h11 * dt * m2;
  }

  const CLUBS = [
    { id: 'driver', name: 'Driver',     short: 'DR', speed: 88,   loft: 12, carry: 230, total: 262, lie: 'Tee or fairway' },
    { id: 'wood',   name: '5-Wood',     short: '5W', speed: 70,   loft: 16, carry: 196, total: 223, lie: 'Fairway or rough' },
    { id: 'iron',   name: '7-Iron',     short: '7I', speed: 50,   loft: 24, carry: 148, total: 167, lie: 'Approach clubs' },
    { id: 'wedge',  name: 'Sand Wedge', short: 'SW', speed: 36.5, loft: 34, carry: 103, total: 115, lie: 'Greens & bunkers' },
    { id: 'putter', name: 'Putter',     short: 'PT', speed: 12.5, loft: 0,  carry: 0,   total: 43,  lie: 'On the green' }
  ];

  /* Coordinates: x = lateral yards (+ right), t = yards down the hole from the tee.
     World position is (x, y, -t).  wind.dir: 0 = helping, 90 = left→right, 180 = into, 270 = right→left. */
  /* The original handcrafted nine. They remain as a fallback and as a source of
     tuning reference; each round normally gets a fresh layout from course-gen.js. */
  const HANDCRAFTED_HOLES = [
    {
      id: 1, name: 'First Light', par: 4, yards: 372,
      blurb: 'A welcoming opener. Favor the left side to open up the green.',
      teeH: 4.3, greenH: 2.6, undulation: 0.8,
      knots: [[-140, 0], [-40, 2], [0, 0], [110, 2], [230, 9], [372, 10], [500, 10]],
      green: { dx: 0, dt: 0, rx: 13.5, rt: 12, pinDx: 1.2, pinDt: -1.4, tiltX: 0.012, tiltT: 0.01 },
      fwStart: 16, fwKnots: [[0, 20], [40, 28], [170, 30], [300, 25], [372, 19]],
      bunkers: [
        { t: 228, from: 'cx', dx: 23, dt: 0, rx: 7.5, rt: 15 },
        { from: 'green', dx: -16, dt: -4, rx: 8, rt: 10 },
        { from: 'green', dx: 18, dt: 6, rx: 8.5, rt: 10.5 }
      ],
      ponds: [], creeks: [],
      wind: { speed: 4, dir: 20 },
      trees: { count: 150, cypress: 0.16, seed: 11, minD: 9, nearProb: 0.6, tMin: -34, tMax: 426, xMin: -98, xMax: 98 },
      grass: { count: 300, tMin: -34, tMax: 426, xMin: -98, xMax: 98 },
      rocks: true, flowers: 0,
      coast: { front: -46, back: 448, left: -106, right: 106, width: 28 }
    },
    {
      id: 2, name: 'Osprey Reach', par: 4, yards: 398,
      blurb: 'A sweeping dogleg left. Hug the corner, but mind the sentinel bunker.',
      teeH: 4.0, greenH: 2.3, undulation: 1.0,
      knots: [[-140, 0], [-40, 0], [0, 0], [110, 3], [210, -8], [300, -28], [398, -46], [520, -48]],
      green: { dx: 0, dt: 0, rx: 13, rt: 12, pinDx: -1, pinDt: 0.8, tiltX: -0.012, tiltT: 0.01 },
      fwStart: 16, fwKnots: [[0, 19], [45, 25], [150, 27], [260, 24], [398, 18]],
      bunkers: [
        { t: 218, from: 'cx', dx: 21, dt: 0, rx: 9, rt: 15 },
        { t: 252, from: 'cx', dx: -19, dt: 4, rx: 7, rt: 12 },
        { from: 'green', dx: 15, dt: -10, rx: 8, rt: 10 },
        { from: 'green', dx: -17, dt: 4, rx: 8.5, rt: 9.5 }
      ],
      ponds: [], creeks: [],
      wind: { speed: 6, dir: 80 },
      trees: { count: 235, cypress: 0.32, seed: 22, minD: 8, nearProb: 0.58, tMin: -34, tMax: 460, xMin: -100, xMax: 98, rightBias: 1.25 },
      grass: { count: 280, tMin: -34, tMax: 460, xMin: -100, xMax: 98 },
      rocks: true, flowers: 0,
      coast: { front: -46, back: 480, left: -108, right: 106, width: 28 }
    },
    {
      id: 3, name: 'The Island', par: 3, yards: 158,
      blurb: 'The signature hole. One clean strike over the bay to a green held by the sea.',
      teeH: 4.4, greenH: 2.0, undulation: 0,
      knots: [[-90, 0], [0, 0], [100, 0], [158, 0], [300, 0]],
      green: { dx: 0, dt: 0, rx: 15, rt: 14, pinDx: 1.5, pinDt: -1.2, tiltX: 0.015, tiltT: 0.008 },
      noFairway: true, fwStart: 0, fwKnots: [[0, 10], [158, 10]],
      bunkers: [], ponds: [], creeks: [],
      wind: { speed: 5, dir: 285 },
      showcase: true,
      island: { gapStart: 38, gapEnd: 126, backTee: -46, teeLeft: -66, teeRight: 66, rx: 42, rt: 36 },
      trees: { count: 34, cypress: 0.25, seed: 33, minD: 8, nearProb: 0, tMin: -36, tMax: 26, xMin: -56, xMax: 56 },
      grass: { count: 120, tMin: -38, tMax: 34, xMin: -56, xMax: 56 },
      rocks: true, rocksIsland: true, flowers: 0, lighthouse: { x: 36, t: 183, water: true },
      coast: { front: -46, back: 300, left: -106, right: 106, width: 20 }
    },
    {
      id: 4, name: 'Long Dunes', par: 4, yards: 432,
      blurb: 'Wide fairways framed by dunes. A bold drive sets up a short approach over the burn.',
      teeH: 3.6, greenH: 2.4, undulation: 1.4,
      knots: [[-140, 0], [-40, 0], [0, 0], [130, 12], [260, 2], [350, -8], [432, 8], [560, 10]],
      green: { dx: 0, dt: 0, rx: 13, rt: 12, pinDx: 1, pinDt: 1.0, tiltX: 0.01, tiltT: -0.008 },
      fwStart: 16, fwKnots: [[0, 20], [50, 33], [170, 37], [320, 30], [432, 19]],
      bunkers: [
        { t: 196, from: 'cx', dx: 29, dt: 0, rx: 11, rt: 21 },
        { t: 304, from: 'cx', dx: -27, dt: 0, rx: 10, rt: 18 },
        { from: 'green', dx: -17, dt: -3, rx: 8, rt: 10 }
      ],
      ponds: [], creeks: [{ t: 384, w: 4.6, amp: 5, freq: 0.06, phase: 0.4 }],
      wind: { speed: 6, dir: 12 },
      trees: { count: 90, cypress: 0.08, seed: 44, minD: 12, nearProb: 0.38, tMin: -34, tMax: 496, xMin: -98, xMax: 98 },
      grass: { count: 560, tMin: -34, tMax: 496, xMin: -98, xMax: 98 },
      rocks: true, flowers: 60,
      coast: { front: -46, back: 520, left: -108, right: 108, width: 30 }
    },
    {
      id: 5, name: 'Cypress Bend', par: 4, yards: 386,
      blurb: 'A right-hand bend guarded by tall cypress and a glassy pond short of the green.',
      teeH: 3.5, greenH: 2.7, undulation: 0.7,
      knots: [[-140, 0], [-40, 0], [0, 0], [100, 2], [190, 12], [270, 32], [386, 52], [510, 54]],
      green: { dx: 0, dt: 0, rx: 13, rt: 11.5, pinDx: 1, pinDt: 1.0, tiltX: 0.011, tiltT: 0.012 },
      fwStart: 16, fwKnots: [[0, 19], [45, 26], [160, 27], [290, 24], [386, 18]],
      bunkers: [
        { t: 205, from: 'cx', dx: 22, dt: 0, rx: 9, rt: 15 },
        { from: 'green', dx: 18, dt: 2, rx: 8.5, rt: 10 }
      ],
      ponds: [{ from: 'green', dx: -20, dt: -20, rx: 12, rt: 17 }],
      creeks: [],
      wind: { speed: 5, dir: 110 },
      trees: { count: 255, cypress: 0.55, seed: 55, minD: 7.5, nearProb: 0.62, tMin: -34, tMax: 456, xMin: -96, xMax: 104 },
      grass: { count: 220, tMin: -34, tMax: 456, xMin: -96, xMax: 104 },
      rocks: true, flowers: 0,
      coast: { front: -46, back: 476, left: -102, right: 110, width: 28 }
    },
    {
      id: 6, name: 'Postcard', par: 3, yards: 136,
      blurb: 'A downhill short iron with the ocean at your back and a lighthouse on the point.',
      teeH: 9.2, greenH: 1.7, undulation: 0,
      knots: [[-90, 0], [0, 0], [70, 4], [136, 10], [300, 12]],
      green: { dx: 0, dt: 0, rx: 15, rt: 13, pinDx: -1, pinDt: 1.2, tiltX: -0.012, tiltT: 0.008 },
      noFairway: true, fwStart: 0, fwKnots: [[0, 10], [136, 10]],
      bunkers: [
        { from: 'green', dx: -15, dt: -10, rx: 8, rt: 9 },
        { from: 'green', dx: 14, dt: -11, rx: 8, rt: 9.5 }
      ],
      ponds: [], creeks: [],
      wind: { speed: 3, dir: 300 },
      trees: { count: 72, cypress: 0.3, seed: 66, minD: 9, nearProb: 0.45, tMin: -34, tMax: 172, xMin: -82, xMax: 92 },
      grass: { count: 450, tMin: -32, tMax: 176, xMin: -82, xMax: 92 },
      rocks: true, flowers: 180, lighthouse: { x: 46, t: 174, water: true },
      coast: { front: -42, back: 170, left: -86, right: 96, width: 24 }
    },
    {
      id: 7, name: 'Serpent', par: 5, yards: 545,
      blurb: 'The longest hole snakes along the shore. Three honest shots, or a brave second over the burn.',
      teeH: 3.9, greenH: 2.1, undulation: 1.2,
      knots: [[-140, 0], [-40, 0], [0, 0], [80, 3], [150, -18], [230, -10], [320, 18], [420, 10], [480, 0], [545, -10], [660, -10]],
      green: { dx: 0, dt: 0, rx: 12.5, rt: 12, pinDx: 0.8, pinDt: -0.8, tiltX: 0.013, tiltT: 0.006 },
      fwStart: 16, fwKnots: [[0, 19], [50, 27], [170, 27], [340, 28], [470, 24], [545, 18]],
      bunkers: [
        { t: 255, from: 'cx', dx: -23, dt: 0, rx: 9, rt: 15 },
        { t: 372, from: 'cx', dx: 23, dt: 0, rx: 9, rt: 14 },
        { from: 'green', dx: -15, dt: -5, rx: 8, rt: 10 },
        { from: 'green', dx: 15, dt: 3, rx: 8, rt: 10 }
      ],
      ponds: [{ t: 296, from: 'cx', dx: 41, dt: 0, rx: 12, rt: 20 }],
      creeks: [{ t: 488, w: 4.4, amp: 5, freq: 0.055, phase: 1.2 }],
      wind: { speed: 7, dir: 55 },
      trees: { count: 140, cypress: 0.36, seed: 77, minD: 8.5, nearProb: 0.5, tMin: -34, tMax: 612, xMin: -84, xMax: 98 },
      grass: { count: 480, tMin: -34, tMax: 612, xMin: -84, xMax: 98 },
      rocks: true, flowers: 50,
      coast: { front: -46, back: 626, left: -86, right: 100, width: 28 }
    },
    {
      id: 8, name: 'Cathedral', par: 4, yards: 424,
      blurb: 'A narrow aisle of pines. Precision beats power into a testing headwind.',
      teeH: 4.8, greenH: 3.2, undulation: 0.9,
      knots: [[-140, 0], [-40, 0], [0, 0], [130, 5], [280, 2], [360, -5], [424, 0], [540, 0]],
      green: { dx: 0, dt: 0, rx: 12, rt: 11, pinDx: -0.8, pinDt: -0.8, tiltX: -0.014, tiltT: 0.01 },
      fwStart: 16, fwKnots: [[0, 18], [45, 22], [160, 22], [300, 21], [424, 17]],
      bunkers: [
        { t: 236, from: 'cx', dx: -2, dt: 0, rx: 12, rt: 9 },
        { from: 'green', dx: -15, dt: -2, rx: 8, rt: 10 },
        { from: 'green', dx: 15, dt: -2, rx: 8, rt: 10 }
      ],
      ponds: [], creeks: [],
      wind: { speed: 6, dir: 175 },
      trees: { count: 300, cypress: 0.12, seed: 88, minD: 5.5, nearProb: 0.76, tMin: -34, tMax: 482, xMin: -96, xMax: 96 },
      grass: { count: 130, tMin: -34, tMax: 482, xMin: -96, xMax: 96 },
      rocks: false, flowers: 0,
      coast: { front: -46, back: 500, left: -104, right: 104, width: 28 }
    },
    {
      id: 9, name: 'Homeward', par: 5, yards: 530,
      blurb: 'A sweeping finale to the lighthouse. The burn and a guarding pond stand between you and the clubhouse.',
      teeH: 3.7, greenH: 2.3, undulation: 1.1,
      knots: [[-140, 0], [-40, 0], [0, 0], [100, 4], [210, -6], [300, -22], [400, -34], [470, -44], [530, -50], [660, -52]],
      green: { dx: 0, dt: 0, rx: 13, rt: 12, pinDx: 1.2, pinDt: 1.0, tiltX: 0.012, tiltT: 0.008 },
      fwStart: 16, fwKnots: [[0, 19], [50, 26], [160, 28], [330, 26], [460, 24], [530, 18]],
      bunkers: [
        { t: 235, from: 'cx', dx: 24, dt: 0, rx: 9, rt: 15 },
        { from: 'green', dx: -16, dt: -2, rx: 8.5, rt: 10 }
      ],
      ponds: [{ from: 'green', dx: 24, dt: -8, rx: 13, rt: 22 }],
      creeks: [{ t: 436, w: 4.6, amp: 5, freq: 0.06, phase: 2.2 }],
      wind: { speed: 5, dir: 30 },
      trees: { count: 170, cypress: 0.4, seed: 99, minD: 8.5, nearProb: 0.55, tMin: -34, tMax: 620, xMin: -100, xMax: 98 },
      grass: { count: 360, tMin: -34, tMax: 626, xMin: -100, xMax: 98 },
      rocks: true, flowers: 70, lighthouse: { x: -50, t: 594, water: false },
      coast: { front: -46, back: 640, left: -108, right: 100, width: 28 }
    }
  ];

  const HOLES = HANDCRAFTED_HOLES.slice();
  window.GolfData = { HOLES, HANDCRAFTED_HOLES, CLUBS, clamp, lerp, smoothstep, TAU, mulberry32, sampleCurve };
})();
