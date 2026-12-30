/**
 * Procedural Web Audio engine for Aether Rift:
 * - Master DynamicsCompressor + synthetic stereo Convolver reverb bus
 * - Distinct 3-Stage Adaptive BGM (Dynamic BPM + Scale + Instrumentation):
 *     Stage 1 (96 BPM, D Dorian): Ethereal choir-like detuned pads + soft crystal harp arps
 *     Stage 2 (118 BPM, D Dorian): Driving saw bassline + tight kick/hi-hat + tempest pulse
 *     Stage 3 (138 BPM, D Harmonic Minor): Urgent Boss Anthem — double-time string/brass lead,
 *       pounding 4-on-the-floor kick, offbeat snare, dramatic brass stabs & octave bass
 * - Multi-layered elemental SFX (Frost, Storm, Solar, Bolt, Shatter, Shield Hit, Rift Jump)
 */

const STAGE12_CHORDS = [
  // D Dorian mystical-heroic cycle: Dm9 -> Bbmaj7 -> C6 -> Am7
  { root: 73.42, pad: [146.83, 220.00, 261.63, 329.63], arp: [293.66, 349.23, 440.00, 523.25, 659.25, 523.25, 440.00, 349.23] },
  { root: 58.27, pad: [116.54, 174.61, 220.00, 293.66], arp: [233.08, 293.66, 349.23, 440.00, 587.33, 440.00, 349.23, 293.66] },
  { root: 65.41, pad: [130.81, 196.00, 220.00, 261.63], arp: [261.63, 329.63, 392.00, 440.00, 523.25, 440.00, 392.00, 329.63] },
  { root: 55.00, pad: [110.00, 164.81, 196.00, 261.63], arp: [220.00, 261.63, 329.63, 392.00, 493.88, 392.00, 329.63, 261.63] },
];

const STAGE3_BOSS_CHORDS = [
  // D Harmonic Minor dramatic boss progression: Dm -> Bb -> Gm -> A7 (with C# leading tone!)
  {
    root: 73.42,
    brass: [146.83, 220.00, 293.66, 349.23],
    lead: [587.33, 659.25, 698.46, 880.00, 830.61, 698.46, 659.25, 587.33],
    arp:  [293.66, 349.23, 440.00, 587.33, 440.00, 349.23, 293.66, 440.00],
  },
  {
    root: 58.27,
    brass: [116.54, 174.61, 233.08, 293.66],
    lead: [466.16, 587.33, 698.46, 783.99, 698.46, 587.33, 523.25, 466.16],
    arp:  [233.08, 293.66, 349.23, 466.16, 349.23, 293.66, 233.08, 349.23],
  },
  {
    root: 49.00,
    brass: [98.00, 146.83, 196.00, 233.08],
    lead: [392.00, 466.16, 587.33, 698.46, 587.33, 466.16, 440.00, 392.00],
    arp:  [196.00, 233.08, 293.66, 392.00, 293.66, 233.08, 196.00, 293.66],
  },
  {
    root: 55.00,
    brass: [110.00, 164.81, 220.00, 277.18], // A major with C#4!
    lead: [440.00, 554.37, 659.25, 880.00, 830.61, 659.25, 554.37, 659.25],
    arp:  [220.00, 277.18, 329.63, 440.00, 329.63, 277.18, 220.00, 329.63],
  },
];

const STAGE_STEP_MS = { 1: 312, 2: 254, 3: 217 }; // 96 BPM -> 118 BPM -> 138 BPM (eighth-note steps)

export class ArcaneAudio {
  constructor() {
    this.context = null;
    this.master = null;
    this.compressor = null;
    this.reverb = null;
    this.reverbGain = null;
    this.bgmGain = null;
    this.sfxGain = null;
    this.noiseBuffer = null;

    this.muted = false;
    this.paused = false;
    this.stage = 1;
    this.combo = 0;

    this.bgmTimer = null;
    this.stepIndex = 0;
    this.bgmStarted = false;
    this.customBgmEl = null;
    this.masterVolume = 0.44;
    this.bgmBaseVolume = 0.36;
  }

  _buildImpulseResponse(ctx, seconds = 2.3, decay = 2.7) {
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * seconds);
    const impulse = ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch += 1) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i += 1) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
      }
    }
    return impulse;
  }

  _buildNoiseBuffer(ctx, seconds = 2.0) {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  enable() {
    if (!this.context) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.context = new AudioCtx();

      this.compressor = this.context.createDynamicsCompressor();
      this.compressor.threshold.value = -15;
      this.compressor.knee.value = 16;
      this.compressor.ratio.value = 6;
      this.compressor.attack.value = 0.004;
      this.compressor.release.value = 0.16;

      this.master = this.context.createGain();
      this.master.gain.value = this.muted ? 0 : this.masterVolume;

      this.bgmGain = this.context.createGain();
      this.bgmGain.gain.value = this.paused ? 0.04 : this.bgmBaseVolume;

      this.sfxGain = this.context.createGain();
      this.sfxGain.gain.value = 0.94;

      this.reverb = this.context.createConvolver();
      this.reverb.buffer = this._buildImpulseResponse(this.context, 2.2, 2.7);
      this.reverbGain = this.context.createGain();
      this.reverbGain.gain.value = 0.34;

      this.noiseBuffer = this._buildNoiseBuffer(this.context, 2.0);

      this.bgmGain.connect(this.compressor);
      this.sfxGain.connect(this.compressor);
      this.reverb.connect(this.reverbGain);
      this.reverbGain.connect(this.compressor);
      this.compressor.connect(this.master);
      this.master.connect(this.context.destination);
    }

    if (this.context.state === 'suspended') {
      this.context.resume().catch(() => {});
    }
    if (!this.bgmStarted) {
      this.startBgm();
    }
  }

  toggle() {
    this.muted = !this.muted;
    if (this.context && this.master) {
      const now = this.context.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.masterVolume, now, 0.04);
    }
    return this.muted;
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
    if (this.context && this.bgmGain) {
      const now = this.context.currentTime;
      this.bgmGain.gain.cancelScheduledValues(now);
      this.bgmGain.gain.setTargetAtTime(this.paused ? 0.04 : this.bgmBaseVolume, now, 0.12);
    }
    this.pauseCue(this.paused);
  }

  setStage(stageNum) {
    const next = Math.max(1, Math.min(3, Number(stageNum) || 1));
    if (next !== this.stage) {
      this.stage = next;
      // Reset phrase start on stage transition so the new tempo & theme kick in immediately!
      this.stepIndex = 0;
      if (this.context && !this.muted) {
        this.stageCue(next);
      }
    }
  }

  startBgm() {
    if (!this.context || this.bgmStarted) return;
    this.bgmStarted = true;
    this.stepIndex = 0;
    const scheduleNext = () => {
      if (!this.bgmStarted) return;
      const stepMs = STAGE_STEP_MS[this.stage] || 278;
      if (this.context && this.context.state === 'running' && !this.muted && !this.paused) {
        this._bgmStep(this.stepIndex, stepMs / 1000);
        this.stepIndex = (this.stepIndex + 1) % 64;
      }
      this.bgmTimer = window.setTimeout(scheduleNext, stepMs);
    };
    scheduleNext();
  }

  _playKick(now, gainVal = 0.24) {
    const ctx = this.context;
    const kick = ctx.createOscillator();
    const kEnv = ctx.createGain();
    kick.type = 'sine';
    kick.frequency.setValueAtTime(145, now);
    kick.frequency.exponentialRampToValueAtTime(38, now + 0.13);
    kEnv.gain.setValueAtTime(gainVal, now);
    kEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    kick.connect(kEnv).connect(this.bgmGain);
    kick.start(now);
    kick.stop(now + 0.20);
  }

  _playSnare(now, gainVal = 0.16) {
    if (!this.noiseBuffer) return;
    const ctx = this.context;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bpf = ctx.createBiquadFilter();
    bpf.type = 'bandpass';
    bpf.frequency.value = 1850;
    bpf.Q.value = 0.8;
    const env = ctx.createGain();
    env.gain.setValueAtTime(gainVal, now);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    src.connect(bpf).connect(env);
    env.connect(this.bgmGain);
    env.connect(this.reverb);
    src.start(now);
    src.stop(now + 0.16);

    const body = ctx.createOscillator();
    const bEnv = ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(220, now);
    body.frequency.exponentialRampToValueAtTime(115, now + 0.08);
    bEnv.gain.setValueAtTime(gainVal * 0.75, now);
    bEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    body.connect(bEnv).connect(this.bgmGain);
    body.start(now);
    body.stop(now + 0.10);
  }

  _playHat(now, gainVal = 0.04) {
    if (!this.noiseBuffer) return;
    const ctx = this.context;
    const hat = ctx.createBufferSource();
    hat.buffer = this.noiseBuffer;
    const hpf = ctx.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.value = 8200;
    const hEnv = ctx.createGain();
    hEnv.gain.setValueAtTime(gainVal, now);
    hEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.048);
    hat.connect(hpf).connect(hEnv).connect(this.bgmGain);
    hat.start(now);
    hat.stop(now + 0.055);
  }

  _bgmStep(step, stepSec) {
    const ctx = this.context;
    const now = ctx.currentTime + 0.02;

    if (this.stage === 3) {
      this._bgmStepBoss(step, stepSec, now);
      return;
    }

    const chordIdx = Math.floor(step / 16) % STAGE12_CHORDS.length;
    const stepInChord = step % 16;
    const chord = STAGE12_CHORDS[chordIdx];

    // 1. Ethereal warm pad (Stage 1 serene & airy, Stage 2 brighter tempest swell)
    if (stepInChord === 0) {
      const padDur = stepSec * 16.4;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      const baseCut = this.stage === 2 ? 1350 : 880;
      filter.frequency.setValueAtTime(baseCut * 0.65, now);
      filter.frequency.exponentialRampToValueAtTime(baseCut * 1.4, now + padDur * 0.45);
      filter.frequency.exponentialRampToValueAtTime(baseCut * 0.7, now + padDur);
      filter.Q.value = 1.2;

      const padGain = ctx.createGain();
      padGain.gain.setValueAtTime(0.0001, now);
      padGain.gain.linearRampToValueAtTime(0.11, now + 1.0);
      padGain.gain.setValueAtTime(0.10, now + padDur - 1.2);
      padGain.gain.exponentialRampToValueAtTime(0.0001, now + padDur);

      filter.connect(padGain);
      padGain.connect(this.bgmGain);
      padGain.connect(this.reverb);

      chord.pad.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        osc.type = this.stage === 1 ? 'triangle' : (idx % 2 === 0 ? 'sawtooth' : 'triangle');
        osc.frequency.setValueAtTime(freq, now);
        osc.detune.setValueAtTime((idx - 1.5) * 6.0, now);
        osc.connect(filter);
        osc.start(now);
        osc.stop(now + padDur + 0.05);
      });
    }

    // 2. Arpeggio plucks: Stage 1 sparse crystalline bells, Stage 2 driving eighth-note synth
    if (this.stage === 2 || stepInChord % 2 === 0) {
      const note = chord.arp[stepInChord % chord.arp.length];
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      const lpf = ctx.createBiquadFilter();
      osc.type = this.stage === 2 ? 'sawtooth' : 'sine';
      osc.frequency.setValueAtTime(note, now);
      lpf.type = 'lowpass';
      lpf.frequency.setValueAtTime(this.stage === 2 ? 2300 : 1800, now);
      lpf.frequency.exponentialRampToValueAtTime(600, now + stepSec * 1.4);

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(this.stage === 2 ? 0.085 : 0.068, now + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, now + stepSec * 1.6);

      osc.connect(lpf).connect(env);
      env.connect(this.bgmGain);
      env.connect(this.reverb);
      osc.start(now);
      osc.stop(now + stepSec * 1.7);
    }

    // 3. Bass & percussion
    if (this.stage === 1) {
      if (stepInChord === 0 || stepInChord === 8) {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(chord.root, now);
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(0.14, now + 0.08);
        env.gain.exponentialRampToValueAtTime(0.0001, now + stepSec * 4.5);
        osc.connect(env).connect(this.bgmGain);
        osc.start(now);
        osc.stop(now + stepSec * 4.7);
      }
    } else {
      // Stage 2: rhythmic storm bass + kick + hi-hats
      const osc = ctx.createOscillator();
      const subFilter = ctx.createBiquadFilter();
      const env = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(chord.root * (stepInChord % 4 === 3 ? 1.5 : 1.0), now);
      subFilter.type = 'lowpass';
      subFilter.frequency.setValueAtTime(340, now);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(stepInChord % 2 === 0 ? 0.19 : 0.11, now + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, now + stepSec * 0.85);
      osc.connect(subFilter).connect(env).connect(this.bgmGain);
      osc.start(now);
      osc.stop(now + stepSec * 0.9);

      if (stepInChord % 4 === 0) this._playKick(now, 0.21);
      if (stepInChord % 8 === 4) this._playSnare(now, 0.10);
      if (stepInChord % 2 === 1) this._playHat(now, 0.036);
    }
  }

  _bgmStepBoss(step, stepSec, now) {
    // Stage 3 Boss Anthem: 138 BPM D Harmonic Minor — epic brass stabs, double-time ostinato, heroic lead, heavy drums!
    const ctx = this.context;
    const chordIdx = Math.floor(step / 8) % STAGE3_BOSS_CHORDS.length;
    const s = step % 8;
    const chord = STAGE3_BOSS_CHORDS[chordIdx];

    // 1. Epic orchestral brass power chord stabs on beat 0 and syncopated beat 3 & 6
    if (s === 0 || s === 3 || s === 6) {
      const stabDur = s === 0 ? stepSec * 2.6 : stepSec * 1.4;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(650, now);
      filter.frequency.exponentialRampToValueAtTime(2800, now + 0.07);
      filter.frequency.exponentialRampToValueAtTime(1100, now + stabDur);
      filter.Q.value = 2.0;

      const bGain = ctx.createGain();
      bGain.gain.setValueAtTime(0.0001, now);
      bGain.gain.linearRampToValueAtTime(0.15, now + 0.025);
      bGain.gain.exponentialRampToValueAtTime(0.0001, now + stabDur);

      filter.connect(bGain);
      bGain.connect(this.bgmGain);
      bGain.connect(this.reverb);

      chord.brass.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now);
        osc.detune.setValueAtTime((idx - 1.5) * 9.0, now);
        osc.connect(filter);
        osc.start(now);
        osc.stop(now + stabDur + 0.04);
      });
    }

    // 2. Urgent 16th-note double-time string ostinato (2 notes per eighth-note step!)
    for (let sub = 0; sub < 2; sub += 1) {
      const t = now + sub * (stepSec * 0.5);
      const note = chord.arp[(s * 2 + sub) % chord.arp.length];
      const osc = ctx.createOscillator();
      const lpf = ctx.createBiquadFilter();
      const env = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(note, t);
      lpf.type = 'lowpass';
      lpf.frequency.setValueAtTime(3400, t);
      lpf.frequency.exponentialRampToValueAtTime(900, t + stepSec * 0.45);
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(sub === 0 ? 0.09 : 0.065, t + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0001, t + stepSec * 0.48);
      osc.connect(lpf).connect(env).connect(this.bgmGain);
      osc.start(t);
      osc.stop(t + stepSec * 0.52);
    }

    // 3. Soaring heroic boss melody lead (every 2 steps on a resonant dual-osc lead)
    if (s % 2 === 0) {
      const leadNote = chord.lead[s % chord.lead.length];
      const leadFilter = ctx.createBiquadFilter();
      leadFilter.type = 'lowpass';
      leadFilter.frequency.setValueAtTime(4200, now);
      const lEnv = ctx.createGain();
      lEnv.gain.setValueAtTime(0.0001, now);
      lEnv.gain.linearRampToValueAtTime(0.095, now + 0.018);
      lEnv.gain.exponentialRampToValueAtTime(0.0001, now + stepSec * 1.85);
      leadFilter.connect(lEnv);
      lEnv.connect(this.bgmGain);
      lEnv.connect(this.reverb);

      [-5, 5].forEach((det) => {
        const osc = ctx.createOscillator();
        osc.type = 'square';
        osc.frequency.setValueAtTime(leadNote, now);
        osc.detune.setValueAtTime(det, now);
        osc.connect(leadFilter);
        osc.start(now);
        osc.stop(now + stepSec * 1.9);
      });
    }

    // 4. Driving octave bassline
    const bassFreq = chord.root * (s % 2 === 1 ? 2.0 : 1.0);
    const bOsc = ctx.createOscillator();
    const bLpf = ctx.createBiquadFilter();
    const bEnv = ctx.createGain();
    bOsc.type = 'sawtooth';
    bOsc.frequency.setValueAtTime(bassFreq, now);
    bLpf.type = 'lowpass';
    bLpf.frequency.setValueAtTime(520, now);
    bEnv.gain.setValueAtTime(0.0001, now);
    bEnv.gain.linearRampToValueAtTime(0.22, now + 0.01);
    bEnv.gain.exponentialRampToValueAtTime(0.0001, now + stepSec * 0.88);
    bOsc.connect(bLpf).connect(bEnv).connect(this.bgmGain);
    bOsc.start(now);
    bOsc.stop(now + stepSec * 0.92);

    // 5. Heavy Boss Drums: 4-on-the-floor kick + punchy backbeat snare + rapid 16th hi-hats
    if (s % 2 === 0) this._playKick(now, 0.28);
    if (s === 2 || s === 6) this._playSnare(now, 0.18);
    this._playHat(now, 0.048);
    this._playHat(now + stepSec * 0.5, 0.032);
  }

  _playNoiseBurst({ duration = 0.3, filterType = 'bandpass', freqStart = 1200, freqEnd = 400, q = 1.2, gain = 0.22, wet = true, delay = 0 } = {}) {
    if (!this.context || !this.noiseBuffer || this.muted) return;
    const ctx = this.context;
    const now = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(40, freqStart), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain, now + Math.min(0.025, duration * 0.15));
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    src.connect(filter).connect(env);
    env.connect(this.sfxGain);
    if (wet) env.connect(this.reverb);
    src.start(now);
    src.stop(now + duration + 0.03);
  }

  _playSweep({ fStart = 440, fEnd = 220, duration = 0.22, type = 'triangle', gain = 0.2, wet = true, delay = 0 } = {}) {
    if (!this.context || this.muted) return;
    const ctx = this.context;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, fStart), now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, fEnd), now + duration);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain, now + Math.min(0.015, duration * 0.15));
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(env);
    env.connect(this.sfxGain);
    if (wet) env.connect(this.reverb);
    osc.start(now);
    osc.stop(now + duration + 0.03);
  }

  tone(frequency, duration = 0.16, type = 'sine', gain = 0.18) {
    this._playSweep({ fStart: frequency, fEnd: frequency * 0.96, duration, type, gain });
  }

  spell(type = 0) {
    this.enable();
    if (!this.context || this.muted) return;
    if (type === 0) {
      this._playSweep({ fStart: 920, fEnd: 280, duration: 0.13, type: 'triangle', gain: 0.20, wet: false });
      this._playSweep({ fStart: 1440, fEnd: 620, duration: 0.09, type: 'sine', gain: 0.12, wet: true });
      this._playNoiseBurst({ duration: 0.08, filterType: 'highpass', freqStart: 3200, freqEnd: 1400, gain: 0.08, wet: false });
      return;
    }
    if (type === 1) {
      this._playNoiseBurst({ duration: 0.55, filterType: 'bandpass', freqStart: 4200, freqEnd: 1100, q: 2.2, gain: 0.24, wet: true });
      this._playSweep({ fStart: 1320, fEnd: 660, duration: 0.42, type: 'sine', gain: 0.18, wet: true });
      this._playSweep({ fStart: 1760, fEnd: 2349, duration: 0.34, type: 'triangle', gain: 0.13, wet: true, delay: 0.06 });
      this._playSweep({ fStart: 220, fEnd: 88, duration: 0.38, type: 'sine', gain: 0.16, wet: false });
      return;
    }
    if (type === 2) {
      this._playNoiseBurst({ duration: 0.48, filterType: 'lowpass', freqStart: 1800, freqEnd: 120, q: 0.8, gain: 0.32, wet: true });
      this._playSweep({ fStart: 140, fEnd: 46, duration: 0.45, type: 'sawtooth', gain: 0.20, wet: true });
      [0, 0.055, 0.115, 0.18].forEach((d, idx) => {
        this._playSweep({ fStart: 920 + idx * 240, fEnd: 190, duration: 0.075, type: 'sawtooth', gain: 0.13, wet: true, delay: d });
      });
      return;
    }
    this._playSweep({ fStart: 110, fEnd: 38, duration: 0.65, type: 'sawtooth', gain: 0.26, wet: true });
    this._playNoiseBurst({ duration: 0.60, filterType: 'bandpass', freqStart: 1600, freqEnd: 240, q: 1.0, gain: 0.28, wet: true });
    [293.66, 440.00, 587.33, 880.00].forEach((freq, idx) => {
      this._playSweep({ fStart: freq * 0.85, fEnd: freq * 1.05, duration: 0.62, type: 'triangle', gain: 0.13, wet: true, delay: idx * 0.035 });
    });
  }

  hit() {
    this.enable();
    if (!this.context || this.muted) return;
    this._playSweep({ fStart: 1180, fEnd: 740, duration: 0.09, type: 'triangle', gain: 0.16, wet: false });
    this._playNoiseBurst({ duration: 0.06, filterType: 'highpass', freqStart: 2400, freqEnd: 1200, gain: 0.08, wet: false });
  }

  destroy() {
    this.enable();
    if (!this.context || this.muted) return;
    this._playSweep({ fStart: 190, fEnd: 42, duration: 0.42, type: 'sawtooth', gain: 0.28, wet: true });
    this._playNoiseBurst({ duration: 0.36, filterType: 'bandpass', freqStart: 2800, freqEnd: 320, q: 1.4, gain: 0.24, wet: true });
    [587.33, 880.00, 1174.66].forEach((f, idx) => {
      this._playSweep({ fStart: f, fEnd: f * 1.02, duration: 0.26, type: 'triangle', gain: 0.15, wet: true, delay: 0.05 + idx * 0.055 });
    });
  }

  stageClear() {
    this.enable();
    if (!this.context || this.muted) return;
    this._playNoiseBurst({ duration: 0.50, filterType: 'bandpass', freqStart: 500, freqEnd: 3600, q: 1.8, gain: 0.24, wet: true });
    [293.66, 440.00, 587.33, 880.00].forEach((f, idx) => {
      this._playSweep({ fStart: f, fEnd: f * 1.04, duration: 0.42, type: 'triangle', gain: 0.16, wet: true, delay: idx * 0.065 });
    });
  }

  stageCue(stageNum) {
    if (!this.context || this.muted) return;
    const notes = stageNum === 3
      ? [293.66, 349.23, 440.00, 554.37, 587.33, 880.00]
      : [293.66, 349.23, 440.00, 587.33];
    notes.forEach((f, idx) => {
      this._playSweep({ fStart: f, fEnd: f, duration: 0.40, type: stageNum === 3 ? 'sawtooth' : 'triangle', gain: 0.15, wet: true, delay: idx * 0.07 });
    });
  }

  warning() {
    this.enable();
    if (!this.context || this.muted) return;
    this._playSweep({ fStart: 150, fEnd: 52, duration: 0.28, type: 'sawtooth', gain: 0.26, wet: false });
    this._playSweep({ fStart: 210, fEnd: 120, duration: 0.22, type: 'square', gain: 0.14, wet: true, delay: 0.04 });
    this._playNoiseBurst({ duration: 0.18, filterType: 'lowpass', freqStart: 900, freqEnd: 180, gain: 0.22, wet: false });
  }

  pauseCue(isPaused) {
    if (!this.context || this.muted) return;
    this._playSweep({
      fStart: isPaused ? 520 : 340,
      fEnd: isPaused ? 300 : 620,
      duration: 0.15,
      type: 'sine',
      gain: 0.12,
      wet: true,
    });
  }

  victory() {
    this.enable();
    if (!this.context || this.muted) return;
    const fanfare = [293.66, 369.99, 440.00, 587.33, 739.99, 880.00];
    fanfare.forEach((freq, idx) => {
      this._playSweep({ fStart: freq, fEnd: freq * 1.005, duration: 0.65, type: 'triangle', gain: 0.16, wet: true, delay: idx * 0.095 });
    });
  }

  defeat() {
    this.enable();
    if (!this.context || this.muted) return;
    [293.66, 261.63, 220.00, 146.83].forEach((freq, idx) => {
      this._playSweep({ fStart: freq, fEnd: freq * 0.94, duration: 0.55, type: 'sawtooth', gain: 0.12, wet: true, delay: idx * 0.14 });
    });
  }
}

export const audio = new ArcaneAudio();
