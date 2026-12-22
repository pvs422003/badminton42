import { ShotType, TimingGrade } from './constants';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private lastSqueakTime = 0;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        return;
      }
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.72;
      this.masterGain.connect(this.ctx.destination);
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
      this.reverbNode = this.createArenaReverb(this.ctx);
      const wetGain = this.ctx.createGain();
      wetGain.gain.value = 0.24;
      this.reverbNode.connect(wetGain);
      wetGain.connect(this.masterGain);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.72, this.ctx.currentTime, 0.02);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.5);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private createArenaReverb(ctx: AudioContext): ConvolverNode {
    const length = Math.floor(ctx.sampleRate * 0.65);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const decay = Math.pow(1 - i / length, 2.8);
        data[i] = (Math.random() * 2 - 1) * decay * 0.38;
      }
    }
    const convolver = ctx.createConvolver();
    convolver.buffer = impulse;
    return convolver;
  }

  public playShot(shotType: ShotType, speedKmh: number, timing: TimingGrade): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) {
      return;
    }
    const now = this.ctx.currentTime;
    const intensity = Math.max(0.25, Math.min(1.0, speedKmh / 280));
    const isSweet = timing === 'perfect';

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(
      shotType === 'smash' ? 1450 : shotType === 'drop' ? 920 : 1220,
      now
    );
    filter.Q.setValueAtTime(shotType === 'smash' ? 1.8 : 2.6, now);

    const noiseGain = this.ctx.createGain();
    const peak = (shotType === 'smash' ? 0.85 : shotType === 'drop' ? 0.3 : 0.58) * intensity;
    noiseGain.gain.setValueAtTime(0.001, now);
    noiseGain.gain.exponentialRampToValueAtTime(peak, now + 0.005);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + (shotType === 'smash' ? 0.13 : 0.075));

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(this.masterGain);
    if (this.reverbNode && (shotType === 'smash' || shotType === 'clear')) {
      noiseGain.connect(this.reverbNode);
    }

    noise.start(now);
    noise.stop(now + 0.15);

    const osc = this.ctx.createOscillator();
    osc.type = shotType === 'smash' ? 'triangle' : 'sine';
    const startFreq = shotType === 'smash' ? (isSweet ? 520 : 410) : shotType === 'drop' ? 290 : 390;
    const endFreq = shotType === 'smash' ? 105 : 150;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.065);

    const oscGain = this.ctx.createGain();
    oscGain.gain.setValueAtTime(0.001, now);
    oscGain.gain.exponentialRampToValueAtTime(peak * (isSweet ? 0.65 : 0.42), now + 0.004);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);

    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    if (this.reverbNode && shotType === 'smash') {
      oscGain.connect(this.reverbNode);
    }
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playNetHit(isCord: boolean): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) {
      return;
    }
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isCord ? 260 : 140, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.09);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(isCord ? 0.34 : 0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public playShoeSqueak(intensity = 0.6): void {
    if (!this.ctx || !this.masterGain || this.muted) {
      return;
    }
    const now = this.ctx.currentTime;
    if (now - this.lastSqueakTime < 0.24) {
      return;
    }
    this.lastSqueakTime = now;

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    const base = 2400 + Math.random() * 650;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.24, now + 0.055);
    osc.frequency.exponentialRampToValueAtTime(base * 0.92, now + 0.11);

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(base * 1.1, now);
    bp.Q.setValueAtTime(9, now);

    const gain = this.ctx.createGain();
    const vol = Math.min(0.11, 0.04 + intensity * 0.07);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    osc.connect(bp);
    bp.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  public playFloorBounce(): void {
    if (!this.ctx || !this.masterGain || this.muted) {
      return;
    }
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(195, now);
    osc.frequency.exponentialRampToValueAtTime(72, now + 0.05);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  public playPointTone(playerScored: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) {
      return;
    }
    const now = this.ctx.currentTime;
    const notes = playerScored ? [587.33, 880] : [440, 329.63];

    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const start = now + idx * 0.11;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.2, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.22);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.24);
    });
  }

  public playJumpTakeoff(): void {
    if (!this.ctx || !this.masterGain || this.muted) {
      return;
    }
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.085);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public playStaminaWarning(): void {
    if (!this.ctx || !this.masterGain || this.muted) {
      return;
    }
    const now = this.ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const start = now + i * 0.09;
      const osc = this.ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(175, start);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.08, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.065);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.07);
    }
  }
}
