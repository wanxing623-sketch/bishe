import type { TelemetryEvent } from '@shared/protocol';
import { clamp } from '@shared/protocol';

/**
 * Procedural Web Audio synthesizer for GT engine harmonics, tire screech,
 * curb rumble, gear-shift pop, collisions, and race start beeps.
 * Zero external MP3 assets required -> instant offline LAN loading.
 */
export class RaceAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private oscPrimary: OscillatorNode | null = null;
  private oscHarmonic: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;

  private screechGain: GainNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;
  private rumbleGain: GainNode | null = null;
  private rumbleOsc: OscillatorNode | null = null;

  private muted = false;
  private initialized = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.34, this.ctx.currentTime, 0.04);
    }
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.initialized) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      try {
        const ctx = new Ctor();
        this.ctx = ctx;

        const master = ctx.createGain();
        master.gain.value = this.muted ? 0 : 0.34;
        master.connect(ctx.destination);
        this.masterGain = master;

        // Engine stack: sawtooth primary + triangle 1.5x fifth harmonic + sub sine
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 320;
        filter.Q.value = 2.1;

        const engGain = ctx.createGain();
        engGain.gain.value = 0.0001;
        filter.connect(engGain);
        engGain.connect(master);

        const osc1 = ctx.createOscillator();
        osc1.type = 'sawtooth';
        osc1.frequency.value = 55;
        const g1 = ctx.createGain();
        g1.gain.value = 0.42;
        osc1.connect(g1).connect(filter);

        const osc2 = ctx.createOscillator();
        osc2.type = 'triangle';
        osc2.frequency.value = 110;
        const g2 = ctx.createGain();
        g2.gain.value = 0.36;
        osc2.connect(g2).connect(filter);

        const oscSub = ctx.createOscillator();
        oscSub.type = 'sine';
        oscSub.frequency.value = 27.5;
        const gSub = ctx.createGain();
        gSub.gain.value = 0.45;
        oscSub.connect(gSub).connect(filter);

        osc1.start();
        osc2.start();
        oscSub.start();

        this.engineFilter = filter;
        this.engineGain = engGain;
        this.oscPrimary = osc1;
        this.oscHarmonic = osc2;
        this.oscSub = oscSub;

        // Tire screech noise loop
        const bufferLen = ctx.sampleRate * 2;
        const noiseBuf = ctx.createBuffer(1, bufferLen, ctx.sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let i = 0; i < bufferLen; i++) {
          data[i] = Math.random() * 2 - 1;
        }
        const noise = ctx.createBufferSource();
        noise.buffer = noiseBuf;
        noise.loop = true;

        const scFilter = ctx.createBiquadFilter();
        scFilter.type = 'bandpass';
        scFilter.frequency.value = 1480;
        scFilter.Q.value = 6.5;

        const scGain = ctx.createGain();
        scGain.gain.value = 0.0001;
        noise.connect(scFilter).connect(scGain).connect(master);
        noise.start();

        this.screechFilter = scFilter;
        this.screechGain = scGain;

        // Curb / offtrack rumble oscillator
        const rOsc = ctx.createOscillator();
        rOsc.type = 'square';
        rOsc.frequency.value = 34;
        const rFilter = ctx.createBiquadFilter();
        rFilter.type = 'lowpass';
        rFilter.frequency.value = 110;
        const rGain = ctx.createGain();
        rGain.gain.value = 0.0001;
        rOsc.connect(rFilter).connect(rGain).connect(master);
        rOsc.start();

        this.rumbleOsc = rOsc;
        this.rumbleGain = rGain;

        this.initialized = true;
      } catch {
        this.initialized = false;
      }
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  public update(params: {
    rpm: number;
    maxRpm: number;
    throttle: number;
    speedKmh: number;
    slipRatio: number;
    surface: 'asphalt' | 'curb' | 'runoff';
    active: boolean;
  }): void {
    if (!this.initialized || !this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;

    const rpmNorm = clamp(params.rpm / Math.max(1000, params.maxRpm), 0.1, 1.05);
    const baseFreq = 36 + rpmNorm * 165;

    this.oscPrimary?.frequency.setTargetAtTime(baseFreq, t, 0.03);
    this.oscHarmonic?.frequency.setTargetAtTime(baseFreq * 1.5, t, 0.03);
    this.oscSub?.frequency.setTargetAtTime(baseFreq * 0.5, t, 0.03);

    const cutoff = 180 + rpmNorm * 1150 + params.throttle * 650;
    this.engineFilter?.frequency.setTargetAtTime(cutoff, t, 0.04);

    const targetEngGain = params.active
      ? 0.07 + params.throttle * 0.11 + rpmNorm * 0.09
      : 0.035;
    this.engineGain?.gain.setTargetAtTime(targetEngGain, t, 0.06);

    // Tire screech
    const screech =
      params.active && params.surface === 'asphalt' ? clamp((params.slipRatio - 0.18) * 0.18, 0, 0.14) : 0;
    this.screechGain?.gain.setTargetAtTime(screech, t, 0.05);
    this.screechFilter?.frequency.setTargetAtTime(1250 + params.slipRatio * 550, t, 0.06);

    // Curb / grass / high-speed asphalt texture / ABS pedal rumble
    const spdFactor = clamp(params.speedKmh / 100, 0, 1.5);
    const roadVib =
      params.active && params.surface === 'asphalt' && params.speedKmh > 60
        ? clamp(((params.speedKmh - 60) / 180) * 0.026, 0, 0.026)
        : 0;
    const rumbleLevel =
      params.active && params.speedKmh > 10 && params.surface !== 'asphalt'
        ? (params.surface === 'curb' ? 0.15 : 0.09) * Math.min(1.1, spdFactor)
        : roadVib;
    this.rumbleGain?.gain.setTargetAtTime(rumbleLevel, t, 0.035);
    this.rumbleOsc?.frequency.setTargetAtTime(
      params.surface === 'curb'
        ? 28 + spdFactor * 38
        : params.surface === 'runoff'
          ? 19 + spdFactor * 18
          : 44 + spdFactor * 28,
      t,
      0.04
    );
  }

  public playEvent(event: TelemetryEvent, intensity = 0.7): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    if (this.muted) return;
    const t = this.ctx.currentTime;

    if (event === 'collision') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(125, t);
      osc.frequency.exponentialRampToValueAtTime(28, t + 0.22);
      g.gain.setValueAtTime(0.42 * clamp(intensity, 0.25, 1), t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
      osc.connect(g).connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.25);
    } else if (event === 'shift') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(160, t);
      osc.frequency.exponentialRampToValueAtTime(70, t + 0.06);
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.065);
      osc.connect(g).connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.07);
    } else if (event === 'countdown') {
      const isGo = intensity >= 0.9;
      this.playTone(isGo ? 880 : 440, isGo ? 0.34 : 0.14, isGo ? 0.24 : 0.16, 'sine', 0);
    } else if (event === 'lap') {
      this.playTone(587.3, 0.11, 0.18, 'triangle', 0);
      this.playTone(880, 0.22, 0.18, 'triangle', 0.11);
    } else if (event === 'finish') {
      this.playTone(523.3, 0.12, 0.2, 'triangle', 0);
      this.playTone(659.3, 0.12, 0.2, 'triangle', 0.11);
      this.playTone(784.0, 0.14, 0.2, 'triangle', 0.22);
      this.playTone(1046.5, 0.36, 0.22, 'triangle', 0.34);
    } else if (event === 'abs') {
      this.playTone(95, 0.032, 0.09 * clamp(intensity, 0.3, 1), 'sawtooth', 0);
    } else if (event === 'rollback') {
      this.playTone(320, 0.09, 0.16, 'square', 0);
      this.playTone(260, 0.12, 0.16, 'square', 0.1);
    } else if (event === 'penalty') {
      this.playTone(280, 0.12, 0.2, 'sawtooth', 0);
      this.playTone(210, 0.22, 0.2, 'sawtooth', 0.13);
    } else if (event === 'pass') {
      this.playTone(659.3, 0.09, 0.18, 'sine', 0);
      this.playTone(987.8, 0.18, 0.18, 'sine', 0.09);
    }
  }

  private playTone(
    freq: number,
    dur: number,
    peak: number,
    type: OscillatorType,
    delay: number
  ): void {
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.masterGain);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.initialized = false;
  }
}
