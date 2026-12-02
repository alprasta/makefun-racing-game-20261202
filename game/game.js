// game.js — Crimson Coast GP: the race itself.
// Game states (title → countdown → race → results, plus pause), the frame
// loop, camera, particles, HUD, minimap, menus and the screenshot staging
// hooks (?shot=title|race|battle|finish). Rendering is all canvas 2D.
(function () {
  'use strict';

  const T = window.CrimsonTrack;
  const Cars = window.CrimsonCars;
  const clamp = Cars.clamp;
  const TOTAL_LAPS = 3;

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const W = 1280;
  const H = 720;

  function resize() {
    const scale = Math.min(window.innerWidth / W, window.innerHeight / H);
    canvas.style.width = Math.floor(W * scale) + 'px';
    canvas.style.height = Math.floor(H * scale) + 'px';
  }
  window.addEventListener('resize', resize);
  resize();

  const audio = new window.CrimsonAudio.RaceAudio();
  const params = new URLSearchParams(window.location.search);
  const shotMode = params.get('shot') || '';
  const seedParam = Number(params.get('seed') || 7);

  // Seeded RNG for shot staging so re-runs look the same.
  const rng = T.mulberry32(1000 + seedParam);

  const state = {
    phase: 'title',           // title | countdown | race | paused | results
    cars: [],
    player: null,
    raceTime: 0,
    countdown: 0,
    countdownStep: 4,
    particles: [],
    camera: { x: T.START.x, y: T.START.y, zoom: 0.85 },
    titlePan: 0,
    results: null,
    playerBestLap: 0,
    message: '',
    messageTimer: 0,
    muted: false,
    hoverButton: null,
    finishedAt: 0,
  };

  const input = { up: false, down: false, left: false, right: false, handbrake: false };

  const KEYMAP = {
    ArrowUp: 'up', KeyW: 'up',
    ArrowDown: 'down', KeyS: 'down',
    ArrowLeft: 'left', KeyA: 'left',
    ArrowRight: 'right', KeyD: 'right',
    Space: 'handbrake',
  };

  // ---- race setup ------------------------------------------------------

  function buildField() {
    state.cars = [];
    for (let i = 0; i < 8; i += 1) {
      const car = new Cars.Car(i, i === 0);
      car.placeAtStart(i === 0 ? 7 : i); // player starts at the back
      car.onLapCross = makeLapHook(car);
      state.cars.push(car);
    }
    state.player = state.cars[0];
    state.player.lapStart = 0;
  }

  function makeLapHook(car) {
    return function () {
      if (state.phase !== 'race' && state.phase !== 'results') return;
      const lapTime = state.raceTime - car.lapStart;
      car.lapStart = state.raceTime;
      if (lapTime > 2 && lapTime < 600) car.lapTimes.push(lapTime);
      if (car.isPlayer) {
        if (lapTime > 2) {
          state.playerBestLap = state.playerBestLap === 0 ? lapTime : Math.min(state.playerBestLap, lapTime);
          audio.lapChime();
        }
        if (car.lap > TOTAL_LAPS) finishPlayer();
        else state.message = 'LAP ' + Math.min(car.lap, TOTAL_LAPS) + ' / ' + TOTAL_LAPS, state.messageTimer = 2;
      }
      if (car.lap > TOTAL_LAPS && !car.finished) {
        car.finished = true;
        car.finishTime = state.raceTime;
      }
    };
  }

  function finishPlayer() {
    const p = state.player;
    if (p.finished) return;
    p.finished = true;
    p.finishTime = state.raceTime;
    state.finishedAt = state.raceTime;
    audio.finishFanfare();
    setTimeout(() => showResults(), 1200);
  }

  function showResults() {
    // Order: finished cars by finish time, then the rest by progress.
    const ordered = [...state.cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalProgress - a.totalProgress;
    });
    state.results = ordered.map((c, i) => ({
      pos: i + 1,
      name: c.isPlayer ? 'YOU' : c.colour.name,
      num: c.colour.num,
      colour: c.colour.body,
      laps: Math.min(c.lap, TOTAL_LAPS),
      time: c.finished ? c.finishTime : null,
      best: c.lapTimes.length ? Math.min(...c.lapTimes) : 0,
      isPlayer: c.isPlayer,
    }));
    state.phase = 'results';
    audio.silence();
  }

  function startCountdown() {
    buildField();
    state.raceTime = 0;
    state.countdown = 3.6;
    state.countdownStep = 4;
    state.particles = [];
    state.results = null;
    state.playerBestLap = 0;
    state.phase = 'countdown';
    audio.ensure();
  }

  function restartRace() { startCountdown(); }

  function fmtTime(t) {
    if (!t || t <= 0) return '--:--.---';
    const m = Math.floor(t / 60);
    const s = t - m * 60;
    return String(m).padStart(2, '0') + ':' + s.toFixed(3).padStart(6, '0');
  }

  function positionOf(car) {
    const ordered = [...state.cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalProgress - a.totalProgress;
    });
    return ordered.indexOf(car) + 1;
  }

  // ---- input -----------------------------------------------------------

  window.addEventListener('keydown', (e) => {
    if (KEYMAP[e.code] !== undefined) {
      input[KEYMAP[e.code]] = true;
      e.preventDefault();
    }
    audio.ensure();
    if (e.code === 'Enter') {
      if (state.phase === 'title') startCountdown();
      else if (state.phase === 'results') restartRace();
    }
    if (e.code === 'Escape') {
      if (state.phase === 'race') { state.phase = 'paused'; audio.silence(); }
      else if (state.phase === 'paused') state.phase = 'race';
    }
    if (e.code === 'KeyR' && (state.phase === 'race' || state.phase === 'paused' || state.phase === 'results')) restartRace();
    if (e.code === 'KeyM') state.muted = audio.toggleMute();
    if (e.code === 'KeyT' && state.phase === 'race') state.player.respawn();
  });
  window.addEventListener('keyup', (e) => {
    if (KEYMAP[e.code] !== undefined) input[KEYMAP[e.code]] = false;
  });

  // Clickable buttons: title start, pause resume/restart, results restart.
  function buttonRects() {
    if (state.phase === 'title') return [{ id: 'start', x: W / 2 - 150, y: 520, w: 300, h: 64 }];
    if (state.phase === 'paused') return [
      { id: 'resume', x: W / 2 - 150, y: 330, w: 300, h: 56 },
      { id: 'restart', x: W / 2 - 150, y: 402, w: 300, h: 56 },
    ];
    if (state.phase === 'results') return [{ id: 'restart', x: W / 2 - 150, y: 612, w: 300, h: 56 }];
    return [];
  }
  canvas.addEventListener('mousemove', (e) => {
    const r = canvas.getBoundingClientRect();
    const mx = (e.clientX - r.left) * (W / r.width);
    const my = (e.clientY - r.top) * (H / r.height);
    state.hoverButton = null;
    for (const b of buttonRects()) {
      if (mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) state.hoverButton = b.id;
    }
  });
  canvas.addEventListener('click', (e) => {
    audio.ensure();
    const r = canvas.getBoundingClientRect();
    const mx = (e.clientX - r.left) * (W / r.width);
    const my = (e.clientY - r.top) * (H / r.height);
    for (const b of buttonRects()) {
      if (mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) {
        if (b.id === 'start') startCountdown();
        else if (b.id === 'resume') state.phase = 'race';
        else if (b.id === 'restart') restartRace();
        return;
      }
    }
  });

  // ---- update ----------------------------------------------------------

  function spawnSmoke(car, n) {
    for (let i = 0; i < n; i += 1) {
      const bx = car.x - Math.cos(car.angle) * 18 + (rng() - 0.5) * 14;
      const by = car.y - Math.sin(car.angle) * 18 + (rng() - 0.5) * 14;
      state.particles.push({
        x: bx, y: by,
        vx: (rng() - 0.5) * 30 - Math.cos(car.angle) * car.speed * 0.15,
        vy: (rng() - 0.5) * 30 - Math.sin(car.angle) * car.speed * 0.15,
        life: 0, maxLife: 0.7 + rng() * 0.5, size: 7 + rng() * 8,
        kind: 'smoke',
      });
    }
  }

  function spawnSparks(car) {
    for (let i = 0; i < 3; i += 1) {
      const a = car.angle + Math.PI + (rng() - 0.5) * 1.2;
      state.particles.push({
        x: car.x, y: car.y,
        vx: Math.cos(a) * (120 + rng() * 160), vy: Math.sin(a) * (120 + rng() * 160),
        life: 0, maxLife: 0.25 + rng() * 0.2, size: 2, kind: 'spark',
      });
    }
  }

  function update(dt) {
    if (state.phase === 'countdown') {
      state.countdown -= dt;
      const step = Math.ceil(state.countdown);
      if (step !== state.countdownStep && step >= 1 && step <= 3) {
        state.countdownStep = step;
        audio.countdownTick();
      }
      if (state.countdown <= 0.6 && state.countdownStep !== 0) {
        state.countdownStep = 0;
        audio.goBeep();
      }
      if (state.countdown <= 0) {
        state.phase = 'race';
        state.raceTime = 0;
        for (const c of state.cars) c.lapStart = 0;
      }
      return;
    }
    if (state.phase !== 'race') return;
    state.raceTime += dt;

    const p = state.player;
    // freezePlayer is only ever set by the ?shot=battle staging, so the
    // posed drift frame holds still for its screenshot; real play never sets it.
    if (!state.freezePlayer) p.drivePlayer(input, dt);
    // Mild rubber-banding: rivals behind the player speed up a touch.
    const playerProg = p.totalProgress;
    for (const c of state.cars) {
      if (c.isPlayer) continue;
      c.rubberBand = clamp((playerProg - c.totalProgress) / 900, -0.05, 0.05);
      c.driveAI(dt, state.raceTime);
    }
    // All finished but the player: keep the world alive until results show.
    if (state.messageTimer > 0) state.messageTimer -= dt;

    // Particles from drifting cars.
    for (const c of state.cars) {
      if (c.drifting && Math.abs(c.speed) > 200) {
        spawnSmoke(c, c.isPlayer ? 3 : 1);
        if (c.skid > 0.7 && rng() < 0.5) spawnSparks(c);
      }
      c.smokeTimer = 0;
    }
    for (let i = state.particles.length - 1; i >= 0; i -= 1) {
      const pt = state.particles[i];
      pt.life += dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      if (pt.life >= pt.maxLife) state.particles.splice(i, 1);
    }
    if (state.particles.length > 400) state.particles.splice(0, state.particles.length - 400);

    // Camera: chase the player with a look-ahead in its direction of travel.
    const cam = state.camera;
    const lookX = p.x + Math.cos(p.angle) * 90;
    const lookY = p.y + Math.sin(p.angle) * 90;
    cam.x += (lookX - cam.x) * Math.min(1, dt * 4);
    cam.y += (lookY - cam.y) * Math.min(1, dt * 4);

    audio.update(clamp(Math.abs(p.speed) / Cars.MAX_SPEED, 0, 1), p.skid);
  }

  // ---- rendering -------------------------------------------------------

  function drawTrackPath() {
    ctx.beginPath();
    const pts = T.samples;
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
  }

  function renderWorld() {
    // Grass base.
    const grass = ctx.createLinearGradient(0, 0, 0, T.WORLD.h);
    grass.addColorStop(0, '#5d9c4a');
    grass.addColorStop(1, '#4a8a3e');
    ctx.fillStyle = grass;
    ctx.fillRect(-200, -200, T.WORLD.w + 400, T.WORLD.h + 400);

    // Sea along the north edge, with a sand strip and the cliff face.
    ctx.fillStyle = '#1d6fb8';
    ctx.fillRect(-200, -200, T.WORLD.w + 400, 300);
    ctx.fillStyle = '#2f8fd0';
    ctx.fillRect(-200, 60, T.WORLD.w + 400, 40);
    for (let x = 0; x < T.WORLD.w; x += 90) {
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.fillRect(x + ((x * 7) % 40), 120 + ((x * 13) % 60), 46, 3);
    }
    ctx.fillStyle = '#e8d8a8';
    ctx.fillRect(-200, 210, T.WORLD.w + 400, 34);
    ctx.fillStyle = '#8a6f4d';
    ctx.fillRect(-200, 244, T.WORLD.w + 400, 26);

    // Run-off gravel, then asphalt, then edge + centre lines.
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    drawTrackPath();
    ctx.strokeStyle = '#b8a88a';
    ctx.lineWidth = (T.HALF_WIDTH + 26) * 2;
    ctx.stroke();
    drawTrackPath();
    ctx.strokeStyle = '#3a3a3f';
    ctx.lineWidth = T.HALF_WIDTH * 2;
    ctx.stroke();
    drawTrackPath();
    ctx.strokeStyle = '#f5f5f0';
    ctx.lineWidth = 5;
    ctx.stroke();
    drawTrackPath();
    ctx.strokeStyle = '#3a3a3f';
    ctx.lineWidth = T.HALF_WIDTH * 2 - 12;
    ctx.stroke();
    // Centre dashes.
    ctx.setLineDash([34, 30]);
    drawTrackPath();
    ctx.strokeStyle = 'rgba(245,245,240,0.75)';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.setLineDash([]);

    // Red/white kerbs on the sharp corners.
    for (let i = 0; i < T.COUNT; i += 8) {
      const s = T.samples[i];
      if (Math.abs(s.curv) < 0.0009) continue;
      const side = s.curv > 0 ? 1 : -1;
      const nx = -Math.sin(s.angle) * side;
      const ny = Math.cos(s.angle) * side;
      const k = Math.floor(i / 8) % 2 === 0;
      ctx.fillStyle = k ? '#d62828' : '#f5f5f0';
      ctx.fillRect(s.x + nx * (T.HALF_WIDTH - 2) - 7, s.y + ny * (T.HALF_WIDTH - 2) - 7, 14, 14);
    }

    // Start/finish: checkered band across the straight at s = 0.
    const st = T.START;
    ctx.save();
    ctx.translate(st.x, st.y);
    ctx.rotate(st.angle);
    const sq = 11;
    for (let r = -3; r < 3; r += 1) {
      for (let c = 0; c < 2; c += 1) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#111111' : '#f5f5f0';
        ctx.fillRect(c * sq - sq, r * sq, sq, sq);
      }
    }
    ctx.restore();

    // Grandstands overlooking the straight.
    for (const g of T.scenery.stands) {
      ctx.fillStyle = '#6c757d';
      ctx.fillRect(g.x, g.y, g.w, g.h);
      for (let r = 0; r < g.rows; r += 1) {
        ctx.fillStyle = r % 2 ? '#adb5bd' : '#495057';
        ctx.fillRect(g.x + 6, g.y + 5 + r * 8, g.w - 12, 5);
      }
      for (let i = 0; i < 40; i += 1) {
        ctx.fillStyle = ['#e63946', '#f4a261', '#4361ee', '#f9c74f'][i % 4];
        ctx.fillRect(g.x + 10 + (i * 9) % (g.w - 20), g.y + 7 + (Math.floor(i / 12) * 9), 5, 5);
      }
    }

    // Trees.
    for (const t of T.scenery.trees) {
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.beginPath(); ctx.ellipse(t.x + 4, t.y + 6, t.r, t.r * 0.6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = t.shade > 0.5 ? '#2d6a2e' : '#3a7d33';
      ctx.beginPath(); ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = t.shade > 0.5 ? '#40913f' : '#57a047';
      ctx.beginPath(); ctx.arc(t.x - t.r * 0.25, t.y - t.r * 0.25, t.r * 0.55, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawCar(car) {
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.angle);
    ctx.fillStyle = 'rgba(0,0,0,0.30)';
    ctx.beginPath(); ctx.ellipse(2, 4, 26, 14, 0, 0, Math.PI * 2); ctx.fill();
    // Body.
    ctx.fillStyle = car.colour.dark;
    roundRect(-24, -13, 48, 26, 7); ctx.fill();
    ctx.fillStyle = car.colour.body;
    roundRect(-24, -12, 48, 24, 7); ctx.fill();
    // Nose stripe + cockpit + spoiler.
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(8, -2, 12, 4);
    ctx.fillStyle = '#1b1b22';
    roundRect(-6, -8, 16, 16, 4); ctx.fill();
    ctx.fillStyle = '#7dd3fc';
    roundRect(-3, -6, 9, 12, 3); ctx.fill();
    ctx.fillStyle = car.colour.dark;
    ctx.fillRect(-26, -13, 5, 26);
    // Wheels.
    ctx.fillStyle = '#111111';
    for (const [wx, wy] of [[-15, -13], [12, -13], [-15, 13], [12, 13]]) {
      roundRect(wx, wy - 3, 10, 6, 2); ctx.fill();
    }
    // Headlights.
    ctx.fillStyle = '#fff7ae';
    ctx.fillRect(22, -9, 3, 5);
    ctx.fillRect(22, 4, 3, 5);
    ctx.restore();

    // Number + YOU tag above the car.
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.font = 'bold 13px Arial';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.lineWidth = 3;
    ctx.strokeText(String(car.colour.num), 0, -20);
    ctx.fillText(String(car.colour.num), 0, -20);
    if (car.isPlayer) {
      ctx.font = 'bold 11px Arial';
      ctx.fillStyle = '#ffd60a';
      ctx.strokeText('YOU', 0, -32);
      ctx.fillText('YOU', 0, -32);
    }
    ctx.restore();
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawParticles() {
    for (const pt of state.particles) {
      const f = 1 - pt.life / pt.maxLife;
      if (pt.kind === 'smoke') {
        ctx.fillStyle = 'rgba(220,220,220,' + (0.55 * f).toFixed(2) + ')';
        ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size * (1 + (1 - f) * 1.6), 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.strokeStyle = 'rgba(255,170,40,' + f.toFixed(2) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(pt.x, pt.y);
        ctx.lineTo(pt.x - pt.vx * 0.03, pt.y - pt.vy * 0.03);
        ctx.stroke();
      }
    }
  }

  function drawSpeedLines() {
    const p = state.player;
    if (!p || Math.abs(p.speed) < 470) return;
    const n = Math.floor((Math.abs(p.speed) - 470) / 22);
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    for (let i = 0; i < n; i += 1) {
      const y = rng() * H;
      const x = rng() < 0.5 ? rng() * 90 : W - rng() * 90;
      const len = 40 + rng() * 90;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (x < W / 2 ? -len : len), y);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ---- HUD + minimap + overlays -----------------------------------------

  function panel(x, y, w, h, alpha) {
    ctx.fillStyle = 'rgba(10,14,20,' + (alpha || 0.62) + ')';
    roundRect(x, y, w, h, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1;
    roundRect(x, y, w, h, 10); ctx.stroke();
  }

  function drawHUD() {
    const p = state.player;
    const pos = positionOf(p);
    ctx.textBaseline = 'alphabetic';

    // Top-left: lap, time, best lap.
    panel(16, 14, 250, 108, 0.62);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffd60a';
    ctx.font = 'bold 30px Arial';
    ctx.fillText('LAP ' + Math.min(p.lap, TOTAL_LAPS) + '/' + TOTAL_LAPS, 32, 50);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 20px Arial';
    ctx.fillText('TIME  ' + fmtTime(state.raceTime), 32, 80);
    ctx.fillStyle = '#9be7ff';
    ctx.font = 'bold 17px Arial';
    ctx.fillText('BEST  ' + fmtTime(state.playerBestLap), 32, 106);

    // Top-right: position, huge.
    panel(W - 216, 14, 200, 108, 0.62);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd60a';
    ctx.font = 'bold 52px Arial';
    ctx.fillText(pos + (pos === 1 ? 'st' : pos === 2 ? 'nd' : pos === 3 ? 'rd' : 'th'), W - 116, 66);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 20px Arial';
    ctx.fillText('POSITION  / 8', W - 116, 100);

    // Bottom-right: speed, huge.
    panel(W - 260, H - 118, 244, 102, 0.62);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 56px Arial';
    ctx.fillText(String(p.kmh()), W - 92, H - 52);
    ctx.fillStyle = '#ffd60a';
    ctx.font = 'bold 22px Arial';
    ctx.fillText('km/h', W - 34, H - 52);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ff8a80';
    ctx.font = 'bold 15px Arial';
    if (p.offTrack) ctx.fillText('OFF TRACK — SLOWING', W - 138, H - 28);
    else if (p.drifting) ctx.fillText('DRIFT!', W - 138, H - 28);

    // Corner name, top-centre.
    const corner = T.cornerNameAt(p.s);
    if (corner && state.phase === 'race') {
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.font = 'bold 18px Arial';
      ctx.fillText(corner.toUpperCase(), W / 2, 40);
    }

    // Transient centre message (LAP 2/3 etc).
    if (state.messageTimer > 0) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd60a';
      ctx.font = 'bold 44px Arial';
      ctx.fillText(state.message, W / 2, 200);
    }

    drawMinimap();
  }

  function drawMinimap() {
    const mw = 230;
    const mh = 132;
    const mx = 16;
    const my = H - mh - 16;
    panel(mx, my, mw, mh, 0.62);
    const scale = Math.min((mw - 24) / T.WORLD.w, (mh - 24) / T.WORLD.h);
    const ox = mx + 12 + (mw - 24 - T.WORLD.w * scale) / 2;
    const oy = my + 12 + (mh - 24 - T.WORLD.h * scale) / 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(mx, my, mw, mh);
    ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    const pts = T.samples;
    ctx.moveTo(ox + pts[0].x * scale, oy + pts[0].y * scale);
    for (let i = 4; i < pts.length; i += 4) ctx.lineTo(ox + pts[i].x * scale, oy + pts[i].y * scale);
    ctx.closePath();
    ctx.stroke();
    for (const c of state.cars) {
      ctx.fillStyle = c.isPlayer ? '#ffd60a' : c.colour.body;
      ctx.beginPath();
      ctx.arc(ox + c.x * scale, oy + c.y * scale, c.isPlayer ? 6 : 4, 0, Math.PI * 2);
      ctx.fill();
      if (c.isPlayer) {
        ctx.strokeStyle = '#111111';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
    ctx.restore();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px Arial';
    ctx.fillText('CRIMSON COAST', mx + 10, my + mh - 8);
  }

  function drawCountdown() {
    const step = state.countdownStep;
    const cy = 250;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(10,14,20,0.55)';
    roundRect(W / 2 - 190, cy - 90, 380, 150, 14); ctx.fill();
    for (let i = 0; i < 3; i += 1) {
      const lit = step === 3 - i || step === 0;
      const isGo = i === 2 && step === 0;
      ctx.fillStyle = lit ? (isGo ? '#37d67a' : '#ff3b30') : '#3a3a3f';
      ctx.beginPath(); ctx.arc(W / 2 - 90 + i * 90, cy - 10, 34, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px Arial';
    ctx.fillText(step === 0 ? 'GO!' : step >= 1 ? String(step) : 'READY', W / 2, cy + 40);
  }

  function drawTitle() {
    ctx.fillStyle = 'rgba(8,12,18,0.45)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#e63946';
    ctx.font = 'bold 84px Arial';
    ctx.fillText('CRIMSON COAST', W / 2, 190);
    ctx.fillStyle = '#ffd60a';
    ctx.font = 'bold 84px Arial';
    ctx.fillText('GRAND PRIX', W / 2, 272);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 24px Arial';
    ctx.fillText('8 cars · 3 laps · one cliffside circuit · no brakes on the straight', W / 2, 322);
    ctx.font = '20px Arial';
    ctx.fillStyle = '#cfe8ff';
    ctx.fillText('↑ / W accelerate    ↓ / S brake    ← → / A D steer    SPACE handbrake drift', W / 2, 380);
    ctx.fillText('ESC pause · R restart · M mute · T respawn on track', W / 2, 412);
    const hover = state.hoverButton === 'start';
    ctx.fillStyle = hover ? '#ffd60a' : '#e63946';
    roundRect(W / 2 - 150, 520, 300, 64, 12); ctx.fill();
    ctx.fillStyle = hover ? '#111111' : '#ffffff';
    ctx.font = 'bold 30px Arial';
    ctx.fillText('START RACE', W / 2, 561);
    ctx.fillStyle = '#ffffff';
    ctx.font = '18px Arial';
    ctx.fillText('or press ENTER', W / 2, 620);
  }

  function drawPaused() {
    ctx.fillStyle = 'rgba(8,12,18,0.6)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 54px Arial';
    ctx.fillText('PAUSED', W / 2, 250);
    for (const b of [{ id: 'resume', y: 330, label: 'RESUME' }, { id: 'restart', y: 402, label: 'RESTART RACE' }]) {
      const hover = state.hoverButton === b.id;
      ctx.fillStyle = hover ? '#ffd60a' : '#e63946';
      roundRect(W / 2 - 150, b.y, 300, 56, 10); ctx.fill();
      ctx.fillStyle = hover ? '#111111' : '#ffffff';
      ctx.font = 'bold 24px Arial';
      ctx.fillText(b.label, W / 2, b.y + 37);
    }
    ctx.fillStyle = '#cfe8ff';
    ctx.font = '18px Arial';
    ctx.fillText('ESC to resume · R to restart', W / 2, 500);
  }

  function drawResults() {
    ctx.fillStyle = 'rgba(8,12,18,0.72)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    const me = state.results.find((r) => r.isPlayer);
    ctx.fillStyle = '#ffd60a';
    ctx.font = 'bold 54px Arial';
    ctx.fillText('RACE COMPLETE', W / 2, 92);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px Arial';
    ctx.fillText('You finished ' + me.pos + (me.pos === 1 ? 'st' : me.pos === 2 ? 'nd' : me.pos === 3 ? 'rd' : 'th') + ' of 8', W / 2, 140);
    ctx.font = '20px Arial';
    ctx.fillStyle = '#9be7ff';
    ctx.fillText('Your best lap: ' + fmtTime(state.playerBestLap) + '   ·   Total: ' + fmtTime(me.time), W / 2, 172);

    // Results table.
    const tx = W / 2 - 330;
    const ty = 200;
    ctx.textAlign = 'left';
    ctx.font = 'bold 19px Arial';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('POS', tx, ty);
    ctx.fillText('DRIVER', tx + 80, ty);
    ctx.fillText('BEST LAP', tx + 330, ty);
    ctx.fillText('TIME', tx + 490, ty);
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.beginPath(); ctx.moveTo(tx, ty + 10); ctx.lineTo(tx + 660, ty + 10); ctx.stroke();
    state.results.forEach((r, i) => {
      const y = ty + 38 + i * 34;
      if (r.isPlayer) {
        ctx.fillStyle = 'rgba(255,214,10,0.18)';
        roundRect(tx - 10, y - 24, 680, 32, 6); ctx.fill();
      }
      ctx.fillStyle = r.colour;
      ctx.fillRect(tx, y - 18, 14, 14);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 19px Arial';
      ctx.fillText(String(r.pos), tx + 28, y);
      ctx.fillText(r.name, tx + 80, y);
      ctx.fillText(fmtTime(r.best), tx + 330, y);
      ctx.fillText(r.time ? fmtTime(r.time) : '—', tx + 490, y);
    });

    const hover = state.hoverButton === 'restart';
    ctx.fillStyle = hover ? '#ffd60a' : '#e63946';
    roundRect(W / 2 - 150, 612, 300, 56, 10); ctx.fill();
    ctx.fillStyle = hover ? '#111111' : '#ffffff';
    ctx.font = 'bold 24px Arial';
    ctx.textAlign = 'center';
    ctx.fillText('RACE AGAIN', W / 2, 649);
  }

  // ---- frame -----------------------------------------------------------

  function render() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#4a8a3e';
    ctx.fillRect(0, 0, W, H);
    const cam = state.camera;
    const zoom = cam.zoom;
    ctx.setTransform(zoom, 0, 0, zoom, W / 2 - cam.x * zoom, H / 2 - cam.y * zoom);
    renderWorld();
    // Cars behind the player first so the player draws on top.
    const sorted = [...state.cars].sort((a, b) => (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0));
    for (const c of sorted) drawCar(c);
    drawParticles();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    drawSpeedLines();
    if (state.phase === 'race' || state.phase === 'countdown' || state.phase === 'paused') drawHUD();
    if (state.phase === 'countdown') drawCountdown();
    if (state.phase === 'title') drawTitle();
    if (state.phase === 'paused') drawPaused();
    if (state.phase === 'results') drawResults();
  }

  let last = performance.now();
  function frame(now) {
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.05) dt = 0.05;
    if (state.phase === 'title') {
      // Slow cinematic pan around the circuit behind the title.
      state.titlePan += dt * 0.06;
      const c = T.sampleAt(state.titlePan * T.LENGTH);
      state.camera.x = c.x;
      state.camera.y = c.y;
      state.camera.zoom = 0.62;
    } else if (state.phase === 'results' || state.phase === 'paused') {
      state.camera.zoom = 0.62;
    } else {
      state.camera.zoom = 0.85;
    }
    update(dt);
    render();
    requestAnimationFrame(frame);
  }

  // ---- screenshot staging ----------------------------------------------
  // ?shot=title  title screen over the track
  // ?shot=race   mid-race, lap 2, player mid-pack at speed
  // ?shot=battle player + two rivals nose-to-tail through the hairpin
  // ?shot=finish results screen, player 2nd with real lap times

  function stageShot(name) {
    if (name === 'title') {
      buildField();
      const c = T.sampleAt(T.LENGTH * 0.06);
      state.camera.x = c.x;
      state.camera.y = c.y;
      state.camera.zoom = 0.62;
      state.phase = 'title';
      window.__shotReady = true;
      return;
    }
    if (name === 'finish') {
      buildField();
      const p = state.player;
      p.lapTimes = [74.812, 73.455, 75.021];
      state.playerBestLap = 73.455;
      p.finished = true;
      p.finishTime = 223.288;
      const rivals = state.cars.slice(1);
      rivals[0].lapTimes = [74.101, 73.902, 73.910];
      rivals[0].finished = true;
      rivals[0].finishTime = 221.913;
      rivals[1].lapTimes = [75.4, 74.9, 74.8];
      rivals[1].finished = true;
      rivals[1].finishTime = 225.1;
      for (let i = 2; i < rivals.length; i += 1) {
        rivals[i].lapTimes = [76 + i, 75 + i, 76 + i];
        rivals[i].finished = false;
        rivals[i].totalProgress = T.LENGTH * 3 - 200 - i * 300;
      }
      state.raceTime = 223.288;
      showResults();
      state.phase = 'results';
      window.__shotReady = true;
      return;
    }
    // race / battle: a live race, pre-rolled so the frame looks alive.
    buildField();
    state.phase = 'race';
    state.raceTime = 0;
    const p = state.player;
    if (name === 'race') {
      p.placeAt(T.LENGTH * 1.35, -20, 560);
      p.lap = 2;
      p.totalProgress = T.LENGTH * 1.35;
      p.lapStart = 0;
      p.lapTimes = [74.812];
      state.playerBestLap = 74.812;
      state.raceTime = 118.4;
      state.cars.forEach((c, i) => {
        if (c.isPlayer) return;
        const ahead = T.LENGTH * 1.35 + (i - 3.5) * 260;
        c.placeAt(ahead, (i % 2 ? -28 : 28), 520 + (i % 3) * 25);
        c.lap = 2;
        c.totalProgress = ahead;
        c.lapStart = 0;
      });
    } else { // battle: hairpin, nose to tail, player drifting
      const hairpinS = T.LENGTH * 0.21;
      p.placeAt(hairpinS - 60, 10, 430);
      p.lap = 2;
      p.totalProgress = T.LENGTH + hairpinS - 60;
      p.lapStart = 0;
      p.lapTimes = [74.812];
      state.playerBestLap = 74.812;
      state.raceTime = 96.2;
      state.cars[1].placeAt(hairpinS + 40, -25, 410);
      state.cars[1].lap = 2;
      state.cars[1].totalProgress = T.LENGTH + hairpinS + 40;
      state.cars[2].placeAt(hairpinS - 160, 25, 440);
      state.cars[2].lap = 2;
      state.cars[2].totalProgress = T.LENGTH + hairpinS - 160;
      for (let i = 3; i < state.cars.length; i += 1) {
        const c = state.cars[i];
        const s = hairpinS - 700 - i * 300;
        c.placeAt(s, (i % 2 ? -30 : 30), 480);
        c.lap = 2;
        c.totalProgress = T.LENGTH + s;
      }
    }
    // Pre-roll the physics so spacing looks natural, steering the player
    // toward a point ahead (and braking for sharp curvature) so it stays
    // on the road while it rolls.
    for (let i = 0; i < 30; i += 1) {
      const ahead = T.sampleAt(p.s + 130);
      const want = Math.atan2(ahead.y - p.y, ahead.x - p.x);
      let diff = want - p.angle;
      while (diff > Math.PI) diff -= 2 * Math.PI;
      while (diff < -Math.PI) diff += 2 * Math.PI;
      input.left = diff < -0.04;
      input.right = diff > 0.04;
      const sharp = Math.abs(T.sampleAt(p.s + 260).curv) > 0.0016;
      input.down = sharp;
      input.up = !sharp;
      update(1 / 30);
    }
    input.left = false;
    input.right = false;
    input.up = false;
    input.down = false;
    if (name === 'battle') {
      // Re-centre on the asphalt, then re-apply the drift pose so the frame
      // shows the slide (with smoke) while the car stays on the road. The
      // player is frozen for this staged frame so the pose holds for the shot.
      const cp = T.sampleAt(p.s);
      p.x = cp.x;
      p.y = cp.y;
      p.angle = cp.angle + 0.18;
      p.slide = 80;
      p.drifting = true;
      p.skid = 0.9;
      p.speed = 360;
      p.offTrack = !T.trackInfo(p.x, p.y, p.sampleIndex).onTrack;
      // Lock the staged order: player 2nd, right on the leader's bumper.
      p.totalProgress = state.cars[1].totalProgress - 60;
      state.particles = [];
      spawnSmoke(p, 10);
      spawnSparks(p);
      state.freezePlayer = true;
    }
    state.camera.x = p.x + Math.cos(p.angle) * 90;
    state.camera.y = p.y + Math.sin(p.angle) * 90;
    window.__shotReady = true;
  }

  // ---- boot ------------------------------------------------------------

  buildField();
  if (shotMode) stageShot(shotMode);
  window.__crimson = {
    state, input, startCountdown, restartRace, stageShot,
    fmtTime, TOTAL_LAPS, TRACK_LENGTH: T.LENGTH,
  };
  window.__shotReady = window.__shotReady || false;
  requestAnimationFrame(frame);
})();
