// audio.js — Crimson Coast GP: generated sound, no audio files.
// A WebAudio engine hum (two detuned oscillators whose pitch follows speed),
// a filtered-noise skid, and short beeps for the countdown and lap chimes.
// Everything is synthesised at run time; nothing is fetched.
(function () {
  'use strict';

  class RaceAudio {
    constructor() {
      this.ctx = null;
      this.engineOsc1 = null;
      this.engineOsc2 = null;
      this.engineGain = null;
      this.skidGain = null;
      this.muted = false;
      this.started = false;
    }

    // Must be called from a user gesture (key/click) the first time.
    ensure() {
      if (this.started) {
        if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
        return;
      }
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.started = true;

        // Engine: sawtooth + square an octave up, through a low-pass.
        this.engineOsc1 = this.ctx.createOscillator();
        this.engineOsc1.type = 'sawtooth';
        this.engineOsc1.frequency.value = 60;
        this.engineOsc2 = this.ctx.createOscillator();
        this.engineOsc2.type = 'square';
        this.engineOsc2.frequency.value = 120;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 900;
        this.engineGain = this.ctx.createGain();
        this.engineGain.gain.value = 0;
        this.engineOsc1.connect(filter);
        this.engineOsc2.connect(filter);
        filter.connect(this.engineGain);
        this.engineGain.connect(this.ctx.destination);
        this.engineOsc1.start();
        this.engineOsc2.start();

        // Skid: looped white noise through a band-pass, gain driven by drift.
        const noiseLen = this.ctx.sampleRate;
        const noiseBuf = this.ctx.createBuffer(1, noiseLen, this.ctx.sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let i = 0; i < noiseLen; i += 1) data[i] = Math.random() * 2 - 1;
        const noise = this.ctx.createBufferSource();
        noise.buffer = noiseBuf;
        noise.loop = true;
        const band = this.ctx.createBiquadFilter();
        band.type = 'bandpass';
        band.frequency.value = 1100;
        band.Q.value = 1.2;
        this.skidGain = this.ctx.createGain();
        this.skidGain.gain.value = 0;
        noise.connect(band);
        band.connect(this.skidGain);
        this.skidGain.connect(this.ctx.destination);
        noise.start();
      } catch (e) {
        this.ctx = null;
      }
    }

    // Called every frame while racing: speed 0..1, skid 0..1.
    update(speedNorm, skid) {
      if (!this.ctx || !this.engineOsc1) return;
      const t = this.ctx.currentTime;
      const rpm = 55 + speedNorm * 165;
      this.engineOsc1.frequency.setTargetAtTime(rpm, t, 0.06);
      this.engineOsc2.frequency.setTargetAtTime(rpm * 2.02, t, 0.06);
      const vol = this.muted ? 0 : 0.035 + speedNorm * 0.05;
      this.engineGain.gain.setTargetAtTime(vol, t, 0.08);
      this.skidGain.gain.setTargetAtTime(this.muted ? 0 : skid * 0.12, t, 0.05);
    }

    // Short beep: countdown ticks (low) and the GO / lap chime (high).
    beep(freq, dur, vol) {
      if (!this.ctx || this.muted) return;
      try {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(vol || 0.12, this.ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + dur);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start();
        osc.stop(this.ctx.currentTime + dur + 0.02);
      } catch (e) { /* audio is cosmetic */ }
    }

    countdownTick() { this.beep(440, 0.12, 0.14); }
    goBeep() { this.beep(880, 0.35, 0.16); }
    lapChime() { this.beep(660, 0.12, 0.12); this.beep(990, 0.2, 0.1); }
    finishFanfare() {
      const notes = [523, 659, 784, 1047];
      notes.forEach((n, i) => setTimeout(() => this.beep(n, 0.22, 0.13), i * 140));
    }

    toggleMute() {
      this.muted = !this.muted;
      return this.muted;
    }

    silence() {
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      if (this.engineGain) this.engineGain.gain.setTargetAtTime(0, t, 0.05);
      if (this.skidGain) this.skidGain.gain.setTargetAtTime(0, t, 0.05);
    }
  }

  window.CrimsonAudio = { RaceAudio };
})();
