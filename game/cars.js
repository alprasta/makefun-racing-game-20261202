// cars.js — Crimson Coast GP: the cars.
// One Car class drives both the player and the AI field. Player physics is
// arcade: throttle, brake, handbrake drift, off-track slowdown. AI cars
// follow the centreline with a lookahead, braking for curvature, each with
// its own skill and racing line offset so the pack spreads out.
(function () {
  'use strict';

  const T = window.CrimsonTrack;

  // Display speed: world pixels/second * this factor reads as km/h.
  const KMH = 0.42;
  const MAX_SPEED = 640;      // px/s on asphalt (~269 km/h)
  const OFFTRACK_MAX = 250;   // px/s on grass/gravel
  const ACCEL = 560;          // px/s^2
  const BRAKE = 980;
  const DRAG = 0.25;          // per-second drag at full speed

  const PALETTE = [
    { body: '#e63946', dark: '#9d1b28', name: 'YOU', num: 7 },   // player: crimson
    { body: '#f4a261', dark: '#b06a2c', name: 'MARLOWE', num: 12 },
    { body: '#2a9d8f', dark: '#1a6b61', name: 'OKAFOR', num: 23 },
    { body: '#4361ee', dark: '#2b3d9e', name: 'SATO', num: 31 },
    { body: '#f9c74f', dark: '#b08a1e', name: 'LINDQVIST', num: 44 },
    { body: '#90be6d', dark: '#5d8142', name: 'PETROV', num: 58 },
    { body: '#b5179e', dark: '#7a0e6b', name: 'DUARTE', num: 66 },
    { body: '#e0e1dd', dark: '#9a9b97', name: 'KOWALSKI', num: 88 },
  ];

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  class Car {
    constructor(index, isPlayer) {
      this.index = index;
      this.isPlayer = isPlayer;
      this.colour = PALETTE[index % PALETTE.length];
      this.x = 0; this.y = 0;
      this.angle = 0;
      this.speed = 0;          // forward speed, px/s
      this.slide = 0;          // lateral drift velocity, px/s
      this.s = 0;              // arc length along the track
      this.sampleIndex = 0;
      this.lap = 1;
      this.totalProgress = 0;  // lap * LENGTH + s, for ranking
      this.lapStart = 0;       // race clock at the start of this lap
      this.lapTimes = [];
      this.finished = false;
      this.finishTime = 0;
      this.offTrack = false;
      this.drifting = false;
      this.smokeTimer = 0;
      this.skid = 0;           // 0..1 skid intensity (sound + sparks)
      // AI tuning: each rival has its own pace and racing line.
      this.skill = isPlayer ? 1 : 0.90 + (index * 0.013) % 0.09;
      this.lineOffset = isPlayer ? 0 : (index % 2 === 0 ? 1 : -1) * (12 + (index * 7) % 26);
      this.aiTargetSpeed = 0;
      this.wobble = 0;
    }

    placeAtStart(slot) {
      // Staggered 2-wide grid behind the line, player at the back (slot 7).
      const row = Math.floor(slot / 2);
      const side = slot % 2 === 0 ? -1 : 1;
      const back = 46 + row * 62;
      const p = T.sampleAt(-back);
      const lat = side * 30;
      this.x = p.x - Math.sin(p.angle) * lat;
      this.y = p.y + Math.cos(p.angle) * lat;
      this.angle = p.angle;
      this.s = ((p.s % T.LENGTH) + T.LENGTH) % T.LENGTH;
      this.sampleIndex = p.index;
      this.speed = 0;
      this.slide = 0;
      this.lap = 1;
      this.totalProgress = this.s;
    }

    placeAt(s, lat, speed) {
      const p = T.sampleAt(s);
      this.x = p.x - Math.sin(p.angle) * lat;
      this.y = p.y + Math.cos(p.angle) * lat;
      this.angle = p.angle;
      this.s = ((p.s % T.LENGTH) + T.LENGTH) % T.LENGTH;
      this.sampleIndex = p.index;
      this.speed = speed;
      this.slide = 0;
      this.lap = 1;
      this.totalProgress = this.s;
    }

    kmh() { return Math.round(Math.abs(this.speed) * KMH); }

    // ---- player physics: throttle/brake/steer from the input state ----
    drivePlayer(input, dt) {
      const info = T.trackInfo(this.x, this.y, this.sampleIndex);
      this.sampleIndex = info.index;
      this.offTrack = !info.onTrack;
      const grip = this.offTrack ? 0.55 : 1;
      const top = this.offTrack ? OFFTRACK_MAX : MAX_SPEED;

      let steer = 0;
      if (input.left) steer -= 1;
      if (input.right) steer += 1;
      const steerAuthority = clamp(1.15 - Math.abs(this.speed) / 900, 0.42, 1.15);
      const handbrake = input.handbrake;
      const turnRate = steer * steerAuthority * (handbrake ? 3.4 : 2.5) * grip;
      this.angle += turnRate * dt * (this.speed >= 0 ? 1 : -1) * clamp(Math.abs(this.speed) / 140, 0, 1);

      if (input.up) this.speed += ACCEL * grip * dt;
      if (input.down) this.speed -= BRAKE * dt;
      if (handbrake) this.speed -= this.speed * 0.9 * dt;
      // Drag + rolling resistance.
      this.speed -= this.speed * DRAG * dt * (this.offTrack ? 2.4 : 1);
      if (!input.up && !input.down) this.speed -= this.speed * 0.35 * dt;
      this.speed = clamp(this.speed, -160, top);

      // Drift: hard steering at speed breaks the rear loose; the car keeps
      // its heading while sliding sideways, shedding speed and smoking.
      const wantDrift = Math.abs(steer) > 0 && Math.abs(this.speed) > 260 && (handbrake || Math.abs(this.speed) > 520);
      this.drifting = wantDrift;
      const targetSlide = wantDrift ? steer * Math.abs(this.speed) * 0.18 : 0;
      this.slide += (targetSlide - this.slide) * Math.min(1, dt * (wantDrift ? 6 : 4));
      if (wantDrift) this.speed -= Math.abs(this.speed) * 0.12 * dt;
      this.skid = clamp(Math.abs(this.slide) / 220 + (handbrake && Math.abs(this.speed) > 120 ? 0.5 : 0), 0, 1);

      const fx = Math.cos(this.angle);
      const fy = Math.sin(this.angle);
      const lx = -fy;
      const ly = fx;
      this.x += (fx * this.speed + lx * this.slide) * dt;
      this.y += (fy * this.speed + ly * this.slide) * dt;
      this.updateProgress(info);
    }

    // ---- AI: chase a point ahead on the centreline, brake for corners ----
    driveAI(dt, raceTime) {
      const look = 90 + Math.abs(this.speed) * 0.55;
      const ahead = T.sampleAt(this.s + look);
      const targetX = ahead.x - Math.sin(ahead.angle) * this.lineOffset;
      const targetY = ahead.y + Math.cos(ahead.angle) * this.lineOffset;
      const dx = targetX - this.x;
      const dy = targetY - this.y;
      const want = Math.atan2(dy, dx);
      let diff = want - this.angle;
      while (diff > Math.PI) diff -= 2 * Math.PI;
      while (diff < -Math.PI) diff += 2 * Math.PI;
      const steer = clamp(diff * 2.2, -1, 1);
      this.angle += steer * clamp(1.3 - Math.abs(this.speed) / 1100, 0.5, 1.3) * 2.4 * dt * clamp(Math.abs(this.speed) / 120, 0, 1);

      // Target speed from the sharpest curvature in the next stretch.
      let worst = 0;
      for (let d = 40; d < 420; d += 40) {
        worst = Math.max(worst, Math.abs(T.sampleAt(this.s + d).curv));
      }
      const cornerSpeed = worst > 0.0004 ? clamp(1 / (worst * 3.4), 210, MAX_SPEED) : MAX_SPEED;
      // Gentle rubber-banding keeps the field close for a whole race.
      const rubber = clamp(1 + (this.rubberBand || 0), 0.94, 1.06);
      this.aiTargetSpeed = cornerSpeed * this.skill * rubber;
      if (this.speed < this.aiTargetSpeed) this.speed += ACCEL * 0.92 * dt;
      else this.speed -= BRAKE * 0.55 * dt;
      this.speed = clamp(this.speed, 0, MAX_SPEED);
      const info = T.trackInfo(this.x, this.y, this.sampleIndex);
      this.sampleIndex = info.index;
      this.offTrack = !info.onTrack;
      if (this.offTrack) this.speed = Math.min(this.speed, OFFTRACK_MAX);
      this.drifting = Math.abs(steer) > 0.85 && this.speed > 420;
      this.skid = this.drifting ? 0.6 : 0;
      this.slide *= 0.8;
      this.x += Math.cos(this.angle) * this.speed * dt;
      this.y += Math.sin(this.angle) * this.speed * dt;
      this.updateProgress(info);
    }

    // Advance the car's arc-length position and count laps at the line.
    updateProgress(info) {
      const prevS = this.s;
      const s = info.s;
      let ds = s - prevS;
      if (ds < -T.LENGTH / 2) ds += T.LENGTH;
      if (ds > T.LENGTH / 2) ds -= T.LENGTH;
      // Ignore wild jumps (a teleport or a bad hint) rather than counting a lap.
      if (Math.abs(ds) > 400) ds = 0;
      this.s = s;
      this.totalProgress += ds;
      const lapsDone = Math.floor(this.totalProgress / T.LENGTH);
      if (lapsDone >= this.lap && !this.finished) {
        this.lap = lapsDone + 1;
        this.onLapCross();
      }
    }

    // Hook the race fills in: record lap times, finish the race at lap 3.
    onLapCross() { /* replaced by game.js */ }

    // Respawn on the centreline if the car ends up far off the track.
    respawn() {
      const p = T.sampleAt(this.s);
      this.x = p.x;
      this.y = p.y;
      this.angle = p.angle;
      this.speed = Math.min(this.speed, 120);
      this.slide = 0;
    }
  }

  window.CrimsonCars = { Car, PALETTE, MAX_SPEED, KMH, clamp };
})();
