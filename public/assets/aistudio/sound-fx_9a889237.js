/**
 * Zero-dependency Web Audio API Sound Effects Synthesizer (100% offline).
 */

import { getLocal, setLocal } from './storage-adapter.js';

class SoundFX {
  constructor() {
    this.ctx = null;
    this.muted = getLocal('muted', false) === true;
  }

  _ensureCtx() {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  toggleMute() {
    this.muted = !this.muted;
    setLocal('muted', this.muted);
    if (!this.muted) this.playTick();
    return this.muted;
  }

  _tone(freq, durationSec, type = 'sine', volume = 0.08, delaySec = 0) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  playSelect() {
    this._tone(520, 0.07, 'triangle', 0.09, 0);
    this._tone(680, 0.08, 'sine', 0.07, 0.03);
  }

  playXpChime() {
    this._tone(660, 0.07, 'sine', 0.07, 0);
    this._tone(880, 0.09, 'triangle', 0.08, 0.05);
  }

  playComboUp() {
    [587.33, 739.99, 880].forEach((f, i) => this._tone(f, 0.09, 'triangle', 0.08, i * 0.05));
  }

  playMilestone() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this._tone(f, 0.13, 'triangle', 0.09, i * 0.07));
  }

  playTick() {
    this._tone(420, 0.04, 'sine', 0.05, 0);
  }

  playMark() {
    this._tone(440, 0.08, 'triangle', 0.07, 0);
    this._tone(554, 0.1, 'triangle', 0.07, 0.06);
  }

  playWarning() {
    this._tone(240, 0.14, 'sawtooth', 0.06, 0);
    this._tone(180, 0.18, 'sawtooth', 0.06, 0.15);
  }

  playStart() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this._tone(f, 0.14, 'triangle', 0.08, i * 0.07));
  }

  playSubmit() {
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) =>
      this._tone(f, 0.22, 'triangle', 0.09, i * 0.085)
    );
  }
}

export const sfx = new SoundFX();
