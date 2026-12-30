/* ═══════════════ Solstice Links — procedural ambient audio & sound effects ═══════════════ */
(function () {
  'use strict';

  const { AUDIO_SETTINGS } = window.GolfConfig;

  class GolfAudio {
    constructor() {
      this.ctx = null; this.master = null; this.sfx = null; this.amb = null; this.pad = null;
      this.noiseBuf = null; this.muted = false; this.ready = false;
      this.chordIndex = 0; this.nextChordTime = 0; this.nextBirdTime = 0;
      this.chords = AUDIO_SETTINGS.CHORDS_HZ;
    }

    init() {
      if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        const ctx = new AC();
        this.ctx = ctx;
        this.master = ctx.createGain(); this.master.gain.value = this.muted ? 0 : AUDIO_SETTINGS.MASTER_VOLUME;
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -16; comp.knee.value = 16; comp.ratio.value = 3; comp.attack.value = 0.008; comp.release.value = 0.25;
        this.master.connect(comp); comp.connect(ctx.destination);

        this.sfx = ctx.createGain(); this.sfx.gain.value = AUDIO_SETTINGS.SFX_VOLUME; this.sfx.connect(this.master);
        this.amb = ctx.createGain(); this.amb.gain.value = AUDIO_SETTINGS.AMBIENT_VOLUME; this.amb.connect(this.master);
        const padFilter = ctx.createBiquadFilter(); padFilter.type = 'lowpass'; padFilter.frequency.value = AUDIO_SETTINGS.PAD_FILTER_HZ; padFilter.Q.value = 0.4;
        this.pad = ctx.createGain(); this.pad.gain.value = AUDIO_SETTINGS.PAD_VOLUME; this.pad.connect(padFilter); padFilter.connect(this.master);

        // Brown-ish noise bed
        const len = Math.floor(ctx.sampleRate * 4);
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = buf.getChannelData(0); let last = 0;
        for (let i = 0; i < len; i++) {
          const w = Math.random() * 2 - 1; last = (last + 0.025 * w) / 1.025; data[i] = last * 4.2 + w * 0.12;
        }
        this.noiseBuf = buf;

        // Gentle surf
        const surfSrc = ctx.createBufferSource(); surfSrc.buffer = buf; surfSrc.loop = true;
        const surfLP = ctx.createBiquadFilter(); surfLP.type = 'lowpass'; surfLP.frequency.value = AUDIO_SETTINGS.SURF_FILTER_HZ; surfLP.Q.value = 0.25;
        const surfGain = ctx.createGain(); surfGain.gain.value = AUDIO_SETTINGS.SURF_GAIN;
        const surfLfo = ctx.createOscillator(); surfLfo.frequency.value = 0.085;
        const surfLfoGain = ctx.createGain(); surfLfoGain.gain.value = 0.032;
        surfLfo.connect(surfLfoGain); surfLfoGain.connect(surfGain.gain); surfLfo.start();
        surfSrc.connect(surfLP); surfLP.connect(surfGain); surfGain.connect(this.amb); surfSrc.start();

        // Breeze
        const windSrc = ctx.createBufferSource(); windSrc.buffer = buf; windSrc.loop = true;
        const windBP = ctx.createBiquadFilter(); windBP.type = 'bandpass'; windBP.frequency.value = AUDIO_SETTINGS.WIND_FILTER_HZ; windBP.Q.value = 0.55;
        const windGain = ctx.createGain(); windGain.gain.value = AUDIO_SETTINGS.WIND_GAIN;
        const windLfo = ctx.createOscillator(); windLfo.frequency.value = 0.11; const windLfoGain = ctx.createGain(); windLfoGain.gain.value = 0.011;
        windLfo.connect(windLfoGain); windLfoGain.connect(windGain.gain); windLfo.start();
        windSrc.connect(windBP); windBP.connect(windGain); windGain.connect(this.amb); windSrc.start();

        this.ready = true;
        this.nextChordTime = ctx.currentTime + AUDIO_SETTINGS.INITIAL_CHORD_DELAY_SECONDS;
        this.nextBirdTime = ctx.currentTime + AUDIO_SETTINGS.FIRST_BIRD_DELAY_SECONDS;
        this.chordIndex = 0;
      } catch (err) { console.warn('Audio unavailable', err); }
    }

    setMuted(m) {
      this.muted = !!m;
      if (this.master && this.ctx) {
        const t = this.ctx.currentTime;
        this.master.gain.cancelScheduledValues(t);
        this.master.gain.setTargetAtTime(this.muted ? 0 : AUDIO_SETTINGS.MASTER_VOLUME, t, 0.06);
      }
    }
    toggleMute() { this.setMuted(!this.muted); return this.muted; }

    update() {
      if (!this.ready || !this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      if (now >= this.nextChordTime - 0.15) {
        this.scheduleChord(this.nextChordTime, this.chords[this.chordIndex]);
        this.chordIndex = (this.chordIndex + 1) % this.chords.length;
        this.nextChordTime += AUDIO_SETTINGS.CHORD_INTERVAL_SECONDS;
      }
      if (now >= this.nextBirdTime && !this.muted) {
        this.chirpBurst(now + 0.05);
        this.nextBirdTime = now + AUDIO_SETTINGS.BIRD_INTERVAL_MIN_SECONDS + Math.random() * AUDIO_SETTINGS.BIRD_INTERVAL_RANDOM_SECONDS;
      }
    }

    scheduleChord(t0, freqs) {
      const ctx = this.ctx, dur = AUDIO_SETTINGS.CHORD_DURATION_SECONDS;
      freqs.forEach((f, i) => {
        const g = ctx.createGain(); g.gain.value = 0;
        const attack = 1.7 + i * 0.08;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(0.036, t0 + attack);
        g.gain.setValueAtTime(0.036, t0 + 2.6);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        g.connect(this.pad);
        const o1 = ctx.createOscillator(); o1.type = 'triangle'; o1.frequency.value = f;
        const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = f * 2.002; o2.detune.value = 4;
        const g2 = ctx.createGain(); g2.gain.value = 0.22;
        o1.connect(g); o2.connect(g2); g2.connect(g);
        o1.start(t0); o2.start(t0); o1.stop(t0 + dur + 0.1); o2.stop(t0 + dur + 0.1);
      });
    }

    chirpBurst(t0) {
      const ctx = this.ctx, n = 2 + Math.floor(Math.random() * 3);
      const base = 2200 + Math.random() * 900;
      for (let i = 0; i < n; i++) {
        const t = t0 + i * (0.12 + Math.random() * 0.07);
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(base + Math.random() * 300, t);
        o.frequency.exponentialRampToValueAtTime(base + 650 + Math.random() * 350, t + 0.06);
        o.frequency.exponentialRampToValueAtTime(base + 100, t + 0.14);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.028, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
        o.connect(g); g.connect(this.amb); o.start(t); o.stop(t + 0.2);
      }
    }

    /* low-level synths */
    _tone(opt) {
      if (!this.ctx) return;
      const ctx = this.ctx, t = (opt.when || 0) + ctx.currentTime;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = opt.type || 'sine';
      o.frequency.setValueAtTime(opt.freq, t);
      if (opt.endFreq) o.frequency.exponentialRampToValueAtTime(Math.max(20, opt.endFreq), t + opt.dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, opt.gain || 0.1), t + (opt.attack || 0.008));
      g.gain.exponentialRampToValueAtTime(0.0001, t + opt.dur);
      o.connect(g); g.connect(opt.bus || this.sfx); o.start(t); o.stop(t + opt.dur + 0.04);
    }
    _noise(opt) {
      if (!this.ctx || !this.noiseBuf) return;
      const ctx = this.ctx, t = (opt.when || 0) + ctx.currentTime;
      const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = opt.type || 'bandpass';
      f.frequency.setValueAtTime(opt.freq || 800, t); f.Q.value = opt.q || 0.8;
      if (opt.endFreq) f.frequency.exponentialRampToValueAtTime(Math.max(40, opt.endFreq), t + opt.dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, opt.gain || 0.15), t + (opt.attack || 0.007));
      g.gain.exponentialRampToValueAtTime(0.0001, t + opt.dur);
      src.connect(f); f.connect(g); g.connect(this.sfx);
      src.start(t, Math.random() * 2.5); src.stop(t + opt.dur + 0.05);
    }

    /* public effects */
    ui() { this._tone({ freq: 720, endFreq: 920, dur: 0.06, gain: 0.055, type: 'sine' }); }
    click() { this.ui(); }
    hit(club, power, pure) {
      const p = Math.max(0.25, power / 100);
      if (club.id === 'putter') {
        this._tone({ freq: 1500, endFreq: 780, dur: 0.055, gain: 0.16 * p, type: 'triangle' });
        this._noise({ freq: 2400, dur: 0.045, gain: 0.13 * p, q: 1.2, type: 'bandpass' });
        this._tone({ freq: 260, endFreq: 150, dur: 0.09, gain: 0.1 * p });
      } else {
        this._tone({ freq: 155, endFreq: 58, dur: 0.17, gain: 0.34 * p, type: 'sine' });
        this._noise({ freq: 850, endFreq: 380, dur: 0.11, gain: 0.25 * p, q: 0.7, type: 'bandpass' });
        this._noise({ freq: 4200, endFreq: 2600, dur: 0.035, gain: 0.14 * p, q: 1.5, type: 'bandpass' });
      }
      if (pure) {
        this._tone({ freq: 880, dur: 0.22, gain: 0.06, type: 'sine', when: 0.045 });
        this._tone({ freq: 1318.5, dur: 0.3, gain: 0.045, type: 'sine', when: 0.095 });
      }
    }
    bounce(surface, strength) {
      const s = Math.min(1, Math.max(0.15, strength));
      if (surface === 'sand') { this._noise({ freq: 420, endFreq: 180, dur: 0.16, gain: 0.22 * s, q: 0.6, type: 'lowpass' }); return; }
      if (surface === 'water') { this.splash(); return; }
      this._tone({ freq: 190, endFreq: 85, dur: 0.1, gain: 0.17 * s, type: 'sine' });
      this._noise({ freq: 1200, endFreq: 500, dur: 0.07, gain: 0.11 * s, q: 0.8, type: 'bandpass' });
      if (surface === 'green') this._noise({ freq: 2600, dur: 0.035, gain: 0.055 * s, q: 1.2 });
    }
    splash() {
      this._noise({ freq: 1500, endFreq: 240, dur: 0.55, gain: 0.34, q: 0.7, type: 'bandpass', attack: 0.02 });
      this._noise({ freq: 4800, endFreq: 1600, dur: 0.3, gain: 0.1, q: 1.0 });
      this._tone({ freq: 190, endFreq: 65, dur: 0.3, gain: 0.16, type: 'sine', when: 0.02 });
    }
    tree() {
      this._noise({ freq: 1900, endFreq: 700, dur: 0.28, gain: 0.2, q: 0.5, type: 'bandpass' });
      this._noise({ freq: 3400, dur: 0.14, gain: 0.09, q: 1.0, when: 0.05 });
      this._tone({ freq: 240, endFreq: 110, dur: 0.13, gain: 0.15, type: 'sine' });
    }
    sand() { this._noise({ freq: 700, endFreq: 280, dur: 0.22, gain: 0.22, q: 0.5, type: 'bandpass' }); }
    pure() {
      [880, 1108.7, 1318.5].forEach((f, i) => this._tone({ freq: f, dur: 0.35, gain: 0.055, type: 'sine', when: i * 0.055 }));
    }
    hazard() {
      this._tone({ freq: 392, endFreq: 293.7, dur: 0.24, gain: 0.09, type: 'triangle' });
      this._tone({ freq: 293.7, endFreq: 220, dur: 0.34, gain: 0.08, type: 'triangle', when: 0.16 });
    }
    cup() {
      this._tone({ freq: 520, endFreq: 260, dur: 0.08, gain: 0.16, type: 'triangle' });
      this._tone({ freq: 760, endFreq: 480, dur: 0.06, gain: 0.1, type: 'triangle', when: 0.07 });
      this._tone({ freq: 180, endFreq: 95, dur: 0.12, gain: 0.16, type: 'sine', when: 0.04 });
    }
    applause() {
      for (let i = 0; i < 22; i++) {
        this._noise({ freq: 700 + Math.random() * 1700, dur: 0.05 + Math.random() * 0.05, gain: 0.035 + Math.random() * 0.045, q: 1.3, when: 0.1 + Math.random() * 1.6, type: 'bandpass' });
      }
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this._tone({ freq: f, dur: 0.6, gain: 0.08, type: 'sine', when: 0.15 + i * 0.11 }));
      this._tone({ freq: 261.63, dur: 1.1, gain: 0.06, type: 'triangle', when: 0.15 });
    }
  }

  window.GolfAudio = GolfAudio;
})();
