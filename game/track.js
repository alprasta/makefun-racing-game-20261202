// track.js — Crimson Coast GP: the coastal cliff circuit.
// Owns the track centreline (a closed Catmull-Rom spline), its sampled
// geometry, curvature, off-track tests and the scenery anchors (sea, cliff,
// grandstands, trees). Nothing here knows about cars or rendering.
(function () {
  'use strict';

  // Control points of the centreline, clockwise. The long straight along the
  // top (y ~ 380) runs beside the sea; the right end has the hairpin, the
  // bottom run has the S-curves, the left side climbs back up the cliff.
  const CONTROL = [
    [520, 420], [1250, 380], [2050, 370], [2850, 390], [3350, 470],
    [3680, 720], [3790, 1080], [3660, 1390], [3300, 1520], [2850, 1420],
    [2450, 1650], [2050, 1980], [1550, 2050], [1080, 1880], [760, 1560],
    [520, 1180], [380, 800],
  ];
  const HALF_WIDTH = 62;          // half the asphalt width, in world pixels
  const SAMPLES_PER_SEGMENT = 48; // spline samples per control segment
  const WORLD = { w: 4200, h: 2500 };

  // Catmull-Rom interpolation of four control points at parameter t in [0,1).
  function catmullRom(p0, p1, p2, p3, t) {
    const t2 = t * t;
    const t3 = t2 * t;
    return [
      0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
      0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
    ];
  }

  // Build the sampled centreline: dense points with heading, cumulative
  // distance and curvature, so cars and the renderer can walk the track.
  function buildSamples() {
    const n = CONTROL.length;
    const raw = [];
    for (let i = 0; i < n; i += 1) {
      const p0 = CONTROL[(i - 1 + n) % n];
      const p1 = CONTROL[i];
      const p2 = CONTROL[(i + 1) % n];
      const p3 = CONTROL[(i + 2) % n];
      for (let k = 0; k < SAMPLES_PER_SEGMENT; k += 1) {
        raw.push(catmullRom(p0, p1, p2, p3, k / SAMPLES_PER_SEGMENT));
      }
    }
    const samples = [];
    let length = 0;
    for (let i = 0; i < raw.length; i += 1) {
      const a = raw[i];
      const b = raw[(i + 1) % raw.length];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const seg = Math.hypot(dx, dy);
      samples.push({ x: a[0], y: a[1], angle: Math.atan2(dy, dx), s: length, seg });
      length += seg;
    }
    // Curvature per sample from the heading change over a small window.
    const window = 6;
    for (let i = 0; i < samples.length; i += 1) {
      const a = samples[(i - window + samples.length) % samples.length];
      const b = samples[(i + window) % samples.length];
      let d = b.angle - a.angle;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      const ds = Math.max(1, (b.s - a.s + length) % length || length);
      samples[i].curv = d / ds;
    }
    return { samples, length };
  }

  const built = buildSamples();
  const SAMPLES = built.samples;
  const LENGTH = built.length;
  const COUNT = SAMPLES.length;

  // Sample at arc length s (wraps around the loop).
  function sampleAt(s) {
    const wrapped = ((s % LENGTH) + LENGTH) % LENGTH;
    let lo = 0;
    let hi = COUNT - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (SAMPLES[mid].s <= wrapped) lo = mid; else hi = mid - 1;
    }
    const a = SAMPLES[lo];
    const b = SAMPLES[(lo + 1) % COUNT];
    const span = (b.s - a.s + LENGTH) % LENGTH || LENGTH;
    const f = span === 0 ? 0 : Math.min(1, (wrapped - a.s) / span);
    return {
      x: a.x + (b.x - a.x) * f,
      y: a.y + (b.y - a.y) * f,
      angle: a.angle,
      curv: a.curv,
      s: wrapped,
      index: lo,
    };
  }

  // Nearest centreline arc length to a world point, searching a window
  // around a hint index (cars move continuously, so the hint stays close).
  function nearestS(x, y, hintIndex) {
    const hint = hintIndex === undefined ? 0 : hintIndex;
    const WINDOW = 90;
    let best = hint;
    let bestD = Infinity;
    for (let k = -WINDOW; k <= WINDOW; k += 1) {
      const i = (hint + k + COUNT) % COUNT;
      const p = SAMPLES[i];
      const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
      if (d < bestD) { bestD = d; best = i; }
    }
    return { s: SAMPLES[best].s, index: best, dist: Math.sqrt(bestD) };
  }

  // Full-track nearest search (used once at spawn / after a teleport).
  function nearestSFull(x, y) {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < COUNT; i += 1) {
      const p = SAMPLES[i];
      const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
      if (d < bestD) { bestD = d; best = i; }
    }
    return { s: SAMPLES[best].s, index: best, dist: Math.sqrt(bestD) };
  }

  // Signed lateral offset from the centreline at arc length s.
  function lateralOffset(x, y, s) {
    const p = sampleAt(s);
    const dx = x - p.x;
    const dy = y - p.y;
    return -dx * Math.sin(p.angle) + dy * Math.cos(p.angle);
  }

  // Is a world point on the asphalt? Returns { onTrack, dist, s, index }.
  function trackInfo(x, y, hintIndex) {
    const near = nearestS(x, y, hintIndex);
    return { onTrack: near.dist <= HALF_WIDTH + 4, dist: near.dist, s: near.s, index: near.index };
  }

  // Deterministic scenery: trees on the grass, grandstands by the straight,
  // all placed from a fixed seed so every run looks the same.
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function buildScenery() {
    const rnd = mulberry32(20261202);
    const trees = [];
    let guard = 0;
    while (trees.length < 240 && guard < 4000) {
      guard += 1;
      const x = 120 + rnd() * (WORLD.w - 240);
      const y = 120 + rnd() * (WORLD.h - 240);
      const near = nearestSFull(x, y);
      if (near.dist < HALF_WIDTH + 90) continue; // keep the road clear
      if (y < 300 && x > 300 && x < 3600) continue; // the cliff strip stays bare
      trees.push({ x, y, r: 14 + rnd() * 16, shade: rnd() });
    }
    // Grandstands: two blocks overlooking the start/finish straight.
    const stands = [
      { x: 1500, y: 560, w: 420, h: 46, rows: 5 },
      { x: 2150, y: 560, w: 380, h: 46, rows: 5 },
    ];
    return { trees, stands };
  }

  const scenery = buildScenery();

  // Start/finish line sits at s = 0 on the long coastal straight. Corner
  // names give the HUD and results screen something to talk about.
  const START = sampleAt(0);
  const CORNERS = [
    { name: 'Cliff Bend', s: LENGTH * 0.13 },
    { name: 'Hairpin', s: LENGTH * 0.21 },
    { name: 'S Curves', s: LENGTH * 0.47 },
    { name: 'Harbour Dip', s: LENGTH * 0.72 },
    { name: 'Last Corner', s: LENGTH * 0.93 },
  ];
  function cornerNameAt(s) {
    let best = CORNERS[0];
    let bestD = Infinity;
    for (const c of CORNERS) {
      const d = Math.abs(((s - c.s + LENGTH * 1.5) % LENGTH) - LENGTH / 2);
      if (d < bestD) { bestD = d; best = c; }
    }
    return bestD < LENGTH * 0.06 ? best.name : '';
  }

  window.CrimsonTrack = {
    CONTROL, HALF_WIDTH, WORLD, LENGTH, COUNT,
    samples: SAMPLES, START, CORNERS,
    sampleAt, nearestS, nearestSFull, lateralOffset, trackInfo, cornerNameAt,
    scenery, mulberry32,
  };
})();
