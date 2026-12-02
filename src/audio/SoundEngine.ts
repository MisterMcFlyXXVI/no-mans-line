// ─────────────────────────────────────────────────────────────────────────────
// Web Audio sound engine. Lazily creates its AudioContext on the first user
// gesture (required by iOS Safari), routes everything through a master
// compressor, and maps simulation events to synthesised SFX.
// ─────────────────────────────────────────────────────────────────────────────
import { LOGICAL_W } from '../data/stages';
import type { SimEvent } from '../types/game';
import { RECIPES, THROTTLE, type SfxName } from './sfx';

type WebkitWindow = Window & { webkitAudioContext?: typeof AudioContext };

const MAX_VOICES = 28;

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private last = new Map<SfxName, number>();
  private voices: number[] = [];
  private _muted = false;
  private listeners = new Set<(muted: boolean) => void>();

  get muted(): boolean {
    return this._muted;
  }

  get unlocked(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }

  /** Must be called from inside a user gesture handler. Safe to call repeatedly. */
  unlock(): void {
    try {
      if (!this.ctx) {
        const Ctor = window.AudioContext ?? (window as WebkitWindow).webkitAudioContext;
        if (!Ctor) return;
        const ctx = new Ctor({ latencyHint: 'interactive' });
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.knee.value = 12;
        comp.ratio.value = 5;
        comp.attack.value = 0.003;
        comp.release.value = 0.18;
        const master = ctx.createGain();
        master.gain.value = this._muted ? 0 : 0.8;
        master.connect(comp).connect(ctx.destination);
        // 2 s of white noise shared by every recipe.
        const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        this.ctx = ctx;
        this.master = master;
        this.noise = buf;
        // iOS: play a silent blip inside the gesture to fully unlock output.
        const blip = ctx.createBufferSource();
        blip.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
        blip.connect(ctx.destination);
        blip.start(0);
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
    } catch {
      /* audio unavailable — game continues silently */
    }
  }

  /** Pause output when the page is hidden. */
  suspend(): void {
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend();
  }

  resume(): void {
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setMuted(m: boolean): void {
    this._muted = m;
    if (this.master && this.ctx) {
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.03);
    }
    this.listeners.forEach((l) => l(m));
  }

  toggleMute(): boolean {
    this.setMuted(!this._muted);
    return this._muted;
  }

  onMuteChange(fn: (muted: boolean) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  play(name: SfxName, opts: { x?: number; intensity?: number; duration?: number } = {}): void {
    const { ctx, master, noise } = this;
    if (!ctx || !master || !noise || this._muted || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const gap = THROTTLE[name];
    if (gap !== undefined) {
      const last = this.last.get(name) ?? -1;
      if (now - last < gap) return;
    }
    this.voices = this.voices.filter((v) => v > now);
    if (this.voices.length >= MAX_VOICES) return;
    this.last.set(name, now);
    this.voices.push(now + 0.6);

    let out: AudioNode = master;
    if (opts.x !== undefined && typeof ctx.createStereoPanner === 'function') {
      const pan = ctx.createStereoPanner();
      pan.pan.value = Math.max(-1, Math.min(1, (opts.x / LOGICAL_W) * 2 - 1)) * 0.55;
      pan.connect(master);
      out = pan;
    }
    RECIPES[name]({ ctx, out, noise, t: now + 0.005, intensity: opts.intensity ?? 1, duration: opts.duration ?? 1 });
  }

  /** Translate a batch of simulation events into sound. */
  handleEvents(events: readonly SimEvent[]): void {
    if (!this.ctx || this._muted) return;
    for (const e of events) {
      switch (e.type) {
        case 'shot':
          if (e.kind === 'mg') this.play('mg', { x: e.x });
          else if (e.kind === 'rifle') this.play('rifle', { x: e.x });
          else if (e.kind === 'cannon') this.play('cannon', { x: e.x });
          else if (e.kind === 'mortar') this.play('mortar', { x: e.x });
          else if (e.kind === 'howitzer') this.play('howitzer', { x: e.x });
          else if (e.kind === 'strafe') this.play('mg', { x: e.x, intensity: 1.2 });
          else if (e.kind === 'sniper') this.play('sniper', { x: e.x });
          else if (e.kind === 'nebel') this.play('nebel', { x: e.x });
          else if (e.kind === 'rocket' || e.kind === 'bazooka') this.play('rocket', { x: e.x });
          else if (e.kind === 'tankgun') this.play('cannon', { x: e.x, intensity: 0.8 });
          else if (e.kind === 'grenade') this.play('grenade', { x: e.x });
          break;
        case 'whistle':
          this.play('whistle', { x: e.x, duration: e.duration });
          break;
        case 'explosion':
          this.play(e.heavy ? 'bigExplosion' : 'explosion', { x: e.x, intensity: e.heavy ? 1 : 0.85 });
          break;
        case 'impact':
          if (e.armored) this.play('impactMetal', { x: e.x });
          break;
        case 'melee':
          this.play('melee', { x: e.x });
          break;
        case 'waveStart':
          this.play(e.wave === 1 ? 'siren' : 'horn');
          break;
        case 'lifeLost':
          this.play('lifeLost', { x: e.x });
          break;
        case 'build':
          this.play('build', { x: e.x });
          break;
        case 'upgrade':
          this.play('upgrade', { x: e.x });
          break;
        case 'sell':
          this.play('sell', { x: e.x });
          break;
        case 'death':
          this.play('coin', { x: e.x });
          break;
        case 'strafeStart':
          this.play('plane', { x: (e.from.x + e.to.x) / 2, duration: e.duration });
          break;
        case 'drop':
          this.play('drop', { x: e.x });
          break;
        case 'breakthrough':
          this.play('horn', { intensity: 0.6 });
          break;
        case 'checkpoint':
          this.play('sell', { x: e.x });
          break;
        case 'towerDestroyed':
          this.play('landmine', { x: e.x, intensity: 0.8 });
          break;
        case 'parachute':
          this.play('parachute', { x: e.x });
          break;
        case 'flame':
          this.play('flame', { x: e.x });
          break;
        case 'mine':
          this.play('landmine', { x: e.x });
          break;
        case 'branch':
          this.play('upgrade', { x: e.x });
          this.play('horn', { intensity: 0.5 });
          break;
        case 'skill':
          this.play('upgrade', { x: e.x, intensity: 0.7 });
          break;
        case 'victory':
          this.play('victory');
          break;
        case 'defeat':
          this.play('defeat');
          break;
        default:
          break;
      }
    }
  }
}

export const sound = new SoundEngine();
