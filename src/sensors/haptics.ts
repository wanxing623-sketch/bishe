import type { TelemetryEvent } from '@shared/protocol';

/**
 * Tactile feedback driver:
 * - Uses navigator.vibrate() on Android Chrome / supported browsers
 * - Provides subtle low-frequency Web Audio tactile clicks for iOS Safari where
 *   Vibration API is unavailable.
 */
class HapticsEngine {
  private audioCtx: AudioContext | null = null;
  private enabled = true;
  private lastCurbMs = 0;
  private lastAbsMs = 0;
  private lastRollbackMs = 0;

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public get supportsNativeVibrate(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  }

  public unlockAudio(): void {
    if (typeof window === 'undefined') return;
    if (!this.audioCtx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctor) {
        try {
          this.audioCtx = new Ctor();
        } catch {
          this.audioCtx = null;
        }
      }
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => {});
    }
  }

  public tap(): void {
    if (!this.enabled) return;
    this.vibrate(14);
    this.playThump(170, 0.03, 0.06);
  }

  public calibrateConfirm(): void {
    if (!this.enabled) return;
    this.vibrate([18, 35, 28]);
    this.playThump(340, 0.045, 0.07);
    window.setTimeout(() => this.playThump(510, 0.055, 0.07), 55);
  }

  public triggerEvent(event: TelemetryEvent, intensity = 0.7): void {
    if (!this.enabled) return;
    const now = performance.now();
    switch (event) {
      case 'collision': {
        const strong = Math.round(60 + intensity * 90);
        this.vibrate([strong, 35, Math.round(strong * 0.7)]);
        this.playThump(68, 0.14, 0.14 * Math.max(0.4, intensity));
        break;
      }
      case 'curb': {
        if (now - this.lastCurbMs < 95) return;
        this.lastCurbMs = now;
        this.vibrate(18);
        this.playThump(92, 0.035, 0.045);
        break;
      }
      case 'offtrack': {
        if (now - this.lastCurbMs < 140) return;
        this.lastCurbMs = now;
        this.vibrate(12);
        break;
      }
      case 'shift': {
        this.vibrate(12);
        this.playThump(130, 0.028, 0.04);
        break;
      }
      case 'countdown': {
        this.vibrate(25);
        this.playThump(440, 0.06, 0.05);
        break;
      }
      case 'lap': {
        this.vibrate([25, 35, 25, 35, 50]);
        this.playThump(523, 0.07, 0.06);
        window.setTimeout(() => this.playThump(659, 0.08, 0.06), 70);
        break;
      }
      case 'finish': {
        this.vibrate([40, 40, 40, 40, 120]);
        this.playThump(523, 0.08, 0.07);
        window.setTimeout(() => this.playThump(659, 0.08, 0.07), 85);
        window.setTimeout(() => this.playThump(784, 0.14, 0.08), 170);
        break;
      }
      case 'abs': {
        if (now - this.lastAbsMs < 110) return;
        this.lastAbsMs = now;
        // Crisp 14Hz ABS brake-pedal pulsation
        this.vibrate([16, 22, 16]);
        this.playThump(82, 0.028, 0.048 * Math.max(0.4, intensity));
        break;
      }
      case 'rollback': {
        if (now - this.lastRollbackMs < 360) return;
        this.lastRollbackMs = now;
        this.vibrate([32, 35, 32]);
        this.playThump(195, 0.06, 0.07);
        break;
      }
      case 'penalty': {
        this.vibrate([70, 45, 70]);
        this.playThump(155, 0.11, 0.09);
        window.setTimeout(() => this.playThump(120, 0.14, 0.09), 110);
        break;
      }
      case 'pass': {
        this.vibrate([22, 30, 36]);
        this.playThump(587, 0.06, 0.065);
        window.setTimeout(() => this.playThump(880, 0.09, 0.07), 65);
        break;
      }
    }
  }

  private vibrate(pattern: number | number[]): void {
    if (this.supportsNativeVibrate) {
      try {
        navigator.vibrate(pattern);
      } catch {
        // ignore
      }
    }
  }

  private playThump(freqHz: number, durationSec: number, gainPeak: number): void {
    if (!this.audioCtx || this.audioCtx.state !== 'running') return;
    try {
      const t = this.audioCtx.currentTime;
      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();
      osc.type = freqHz < 150 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freqHz, t);
      if (freqHz < 150) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqHz * 0.45), t + durationSec);
      }
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(gainPeak, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + durationSec);
      osc.connect(gain);
      gain.connect(this.audioCtx.destination);
      osc.start(t);
      osc.stop(t + durationSec + 0.01);
    } catch {
      // ignore
    }
  }
}

export const haptics = new HapticsEngine();
