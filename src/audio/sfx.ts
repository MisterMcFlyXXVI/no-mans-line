// ─────────────────────────────────────────────────────────────────────────────
// Procedural SFX recipes. Every sound is synthesised from oscillators and a
// shared white-noise buffer — zero audio assets.
// ─────────────────────────────────────────────────────────────────────────────

export interface SfxContext {
  ctx: AudioContext;
  out: AudioNode;
  noise: AudioBuffer;
  /** Start time (ctx.currentTime). */
  t: number;
  /** 0..1 loudness scaler. */
  intensity: number;
  /** Optional duration hint (e.g. shell flight time for whistles). */
  duration: number;
}

export type SfxName =
  | 'rifle'
  | 'mg'
  | 'mortar'
  | 'howitzer'
  | 'whistle'
  | 'explosion'
  | 'bigExplosion'
  | 'cannon'
  | 'impactMetal'
  | 'click'
  | 'squelch'
  | 'siren'
  | 'horn'
  | 'build'
  | 'upgrade'
  | 'sell'
  | 'coin'
  | 'lifeLost'
  | 'plane'
  | 'drop'
  | 'melee'
  | 'victory'
  | 'defeat'
  | 'nebel'
  | 'rocket'
  | 'flame'
  | 'sniper'
  | 'landmine'
  | 'parachute'
  | 'grenade';

// ── building blocks ─────────────────────────────────────────────────────────

interface NoiseOpts {
  dur: number;
  type: BiquadFilterType;
  freq: number;
  freqEnd?: number;
  q?: number;
  gain: number;
  attack?: number;
  delay?: number;
}

function noise(s: SfxContext, o: NoiseOpts): void {
  const { ctx, out } = s;
  const t0 = s.t + (o.delay ?? 0);
  const src = ctx.createBufferSource();
  src.buffer = s.noise;
  src.loop = true;
  // Random offset so consecutive bursts differ.
  const offset = Math.random() * (s.noise.duration - 0.5);
  const f = ctx.createBiquadFilter();
  f.type = o.type;
  f.frequency.setValueAtTime(o.freq, t0);
  if (o.freqEnd) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqEnd), t0 + o.dur);
  f.Q.value = o.q ?? 0.7;
  const g = ctx.createGain();
  const peak = o.gain * s.intensity;
  const atk = o.attack ?? 0.002;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + atk);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
  src.connect(f).connect(g).connect(out);
  src.start(t0, offset);
  src.stop(t0 + o.dur + 0.05);
}

interface ToneOpts {
  type: OscillatorType;
  freq: number;
  freqEnd?: number;
  dur: number;
  gain: number;
  attack?: number;
  delay?: number;
  /** Hold at peak for this long before decaying. */
  hold?: number;
  lowpass?: number;
}

function tone(s: SfxContext, o: ToneOpts): void {
  const { ctx, out } = s;
  const t0 = s.t + (o.delay ?? 0);
  const osc = ctx.createOscillator();
  osc.type = o.type;
  osc.frequency.setValueAtTime(o.freq, t0);
  if (o.freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(10, o.freqEnd), t0 + o.dur);
  const g = ctx.createGain();
  const peak = o.gain * s.intensity;
  const atk = o.attack ?? 0.004;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + atk);
  if (o.hold) g.gain.setValueAtTime(Math.max(0.0002, peak), t0 + atk + o.hold);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
  let node: AudioNode = osc;
  if (o.lowpass) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = o.lowpass;
    node = osc.connect(f);
  }
  node.connect(g).connect(out);
  osc.start(t0);
  osc.stop(t0 + o.dur + 0.05);
}

// ── recipes ─────────────────────────────────────────────────────────────────

export const RECIPES: Record<SfxName, (s: SfxContext) => void> = {
  rifle(s) {
    noise(s, { dur: 0.09, type: 'bandpass', freq: 1900, q: 0.9, gain: 0.55 });
    noise(s, { dur: 0.22, type: 'lowpass', freq: 700, freqEnd: 200, gain: 0.25, delay: 0.01 });
    tone(s, { type: 'sine', freq: 160, freqEnd: 55, dur: 0.08, gain: 0.35 });
  },
  mg(s) {
    noise(s, { dur: 0.055, type: 'bandpass', freq: 1500 + Math.random() * 400, q: 1.1, gain: 0.45 });
    tone(s, { type: 'square', freq: 120, freqEnd: 60, dur: 0.04, gain: 0.12, lowpass: 900 });
  },
  mortar(s) {
    tone(s, { type: 'sine', freq: 130, freqEnd: 38, dur: 0.22, gain: 0.85 });
    noise(s, { dur: 0.2, type: 'lowpass', freq: 500, freqEnd: 120, gain: 0.45 });
    noise(s, { dur: 0.05, type: 'bandpass', freq: 2400, gain: 0.12 });
  },
  howitzer(s) {
    tone(s, { type: 'sine', freq: 95, freqEnd: 28, dur: 0.42, gain: 1.0 });
    noise(s, { dur: 0.45, type: 'lowpass', freq: 900, freqEnd: 140, gain: 0.6 });
    noise(s, { dur: 0.06, type: 'highpass', freq: 2200, gain: 0.2 });
  },
  whistle(s) {
    const d = Math.max(0.5, Math.min(2.2, s.duration));
    // Descending whistle that fades in as the shell approaches.
    tone(s, { type: 'sine', freq: 1900, freqEnd: 520, dur: d, gain: 0.07, attack: d * 0.6, lowpass: 3000 });
    tone(s, { type: 'sine', freq: 1915, freqEnd: 540, dur: d, gain: 0.035, attack: d * 0.6 });
  },
  explosion(s) {
    noise(s, { dur: 0.65, type: 'lowpass', freq: 1100, freqEnd: 160, gain: 0.85 });
    tone(s, { type: 'sine', freq: 75, freqEnd: 28, dur: 0.55, gain: 0.9 });
    noise(s, { dur: 0.08, type: 'highpass', freq: 1800, gain: 0.25 });
  },
  bigExplosion(s) {
    noise(s, { dur: 1.3, type: 'lowpass', freq: 900, freqEnd: 90, gain: 1.0, attack: 0.01 });
    tone(s, { type: 'sine', freq: 60, freqEnd: 22, dur: 1.1, gain: 1.0 });
    noise(s, { dur: 0.5, type: 'bandpass', freq: 500, freqEnd: 150, gain: 0.4, delay: 0.12 });
    noise(s, { dur: 0.1, type: 'highpass', freq: 1500, gain: 0.3 });
  },
  cannon(s) {
    // Heavy metallic crack: sharp transient, ringing breech, low boom.
    noise(s, { dur: 0.05, type: 'highpass', freq: 2600, gain: 0.8 });
    tone(s, { type: 'square', freq: 240, freqEnd: 70, dur: 0.14, gain: 0.25, lowpass: 1600 });
    tone(s, { type: 'triangle', freq: 910, dur: 0.28, gain: 0.09 });
    tone(s, { type: 'triangle', freq: 1370, dur: 0.22, gain: 0.06 });
    tone(s, { type: 'sine', freq: 95, freqEnd: 35, dur: 0.4, gain: 0.85 });
    noise(s, { dur: 0.5, type: 'lowpass', freq: 800, freqEnd: 120, gain: 0.4, delay: 0.02 });
  },
  impactMetal(s) {
    tone(s, { type: 'triangle', freq: 1500 + Math.random() * 300, dur: 0.1, gain: 0.08 });
    tone(s, { type: 'triangle', freq: 2350, dur: 0.07, gain: 0.05 });
    noise(s, { dur: 0.04, type: 'highpass', freq: 3000, gain: 0.12 });
  },
  click(s) {
    // Mechanical radio-squelch click.
    tone(s, { type: 'square', freq: 1400, freqEnd: 900, dur: 0.025, gain: 0.12, lowpass: 3000 });
    noise(s, { dur: 0.09, type: 'bandpass', freq: 2300, q: 3, gain: 0.12, delay: 0.015 });
    tone(s, { type: 'square', freq: 700, dur: 0.02, gain: 0.08, delay: 0.09, lowpass: 2500 });
  },
  squelch(s) {
    noise(s, { dur: 0.22, type: 'bandpass', freq: 1800, freqEnd: 2600, q: 4, gain: 0.16 });
    tone(s, { type: 'square', freq: 520, dur: 0.03, gain: 0.07, delay: 0.2, lowpass: 2000 });
  },
  siren(s) {
    // Air-raid siren pulse: rise, hold, fall.
    const { ctx, out, t } = s;
    for (const detune of [0, 7]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.detune.value = detune * 10;
      osc.frequency.setValueAtTime(260, t);
      osc.frequency.exponentialRampToValueAtTime(640, t + 0.9);
      osc.frequency.setValueAtTime(640, t + 1.3);
      osc.frequency.exponentialRampToValueAtTime(300, t + 2.3);
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 1400;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.09 * s.intensity, t + 0.5);
      g.gain.setValueAtTime(0.09 * s.intensity, t + 1.6);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
      osc.connect(f).connect(g).connect(out);
      osc.start(t);
      osc.stop(t + 2.5);
    }
  },
  horn(s) {
    tone(s, { type: 'sawtooth', freq: 110, dur: 1.2, gain: 0.16, attack: 0.15, hold: 0.7, lowpass: 900 });
    tone(s, { type: 'sawtooth', freq: 165, dur: 1.2, gain: 0.12, attack: 0.15, hold: 0.7, lowpass: 900 });
    tone(s, { type: 'sawtooth', freq: 220.8, dur: 1.2, gain: 0.06, attack: 0.15, hold: 0.7, lowpass: 900 });
  },
  build(s) {
    noise(s, { dur: 0.18, type: 'lowpass', freq: 380, gain: 0.7 });
    tone(s, { type: 'sine', freq: 90, freqEnd: 50, dur: 0.16, gain: 0.5 });
    noise(s, { dur: 0.16, type: 'lowpass', freq: 420, gain: 0.5, delay: 0.14 });
    tone(s, { type: 'square', freq: 1200, dur: 0.02, gain: 0.08, delay: 0.3, lowpass: 3000 });
  },
  upgrade(s) {
    RECIPES.build(s);
    tone(s, { type: 'triangle', freq: 520, dur: 0.14, gain: 0.12, delay: 0.1 });
    tone(s, { type: 'triangle', freq: 780, dur: 0.22, gain: 0.12, delay: 0.22 });
  },
  sell(s) {
    tone(s, { type: 'triangle', freq: 1320, dur: 0.12, gain: 0.1 });
    tone(s, { type: 'triangle', freq: 1760, dur: 0.18, gain: 0.1, delay: 0.07 });
    noise(s, { dur: 0.15, type: 'lowpass', freq: 400, gain: 0.3 });
  },
  coin(s) {
    tone(s, { type: 'triangle', freq: 1560 + Math.random() * 120, dur: 0.08, gain: 0.05 });
  },
  lifeLost(s) {
    tone(s, { type: 'square', freq: 196, freqEnd: 120, dur: 0.35, gain: 0.12, lowpass: 900 });
    tone(s, { type: 'square', freq: 147, freqEnd: 98, dur: 0.4, gain: 0.1, delay: 0.12, lowpass: 900 });
  },
  plane(s) {
    const d = Math.max(0.8, s.duration + 0.6);
    noise(s, { dur: d, type: 'bandpass', freq: 500, freqEnd: 1500, q: 1.5, gain: 0.35, attack: d * 0.45 });
    tone(s, { type: 'sawtooth', freq: 110, freqEnd: 70, dur: d, gain: 0.14, attack: d * 0.45, lowpass: 700 });
    tone(s, { type: 'sawtooth', freq: 113, freqEnd: 68, dur: d, gain: 0.1, attack: d * 0.45, lowpass: 600 });
  },
  drop(s) {
    noise(s, { dur: 0.55, type: 'bandpass', freq: 350, freqEnd: 1400, q: 1.2, gain: 0.25, attack: 0.2 });
    noise(s, { dur: 0.18, type: 'lowpass', freq: 300, gain: 0.5, delay: 0.7 });
  },
  melee(s) {
    noise(s, { dur: 0.05, type: 'bandpass', freq: 900 + Math.random() * 500, q: 1.4, gain: 0.18 });
    tone(s, { type: 'sine', freq: 180, freqEnd: 90, dur: 0.05, gain: 0.12 });
  },
  nebel(s) {
    // "Screaming Mimi": a rising, detuned shriek over a roaring launch.
    const { ctx, out, t } = s;
    for (const det of [0, 23, -17]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(380 + det, t);
      osc.frequency.exponentialRampToValueAtTime(1350 + det * 3, t + 0.9);
      osc.frequency.exponentialRampToValueAtTime(900 + det, t + 1.4);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1400;
      bp.Q.value = 2.5;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.05 * s.intensity, t + 0.25);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.45);
      osc.connect(bp).connect(g).connect(out);
      osc.start(t);
      osc.stop(t + 1.5);
    }
    noise(s, { dur: 0.6, type: 'lowpass', freq: 1200, freqEnd: 300, gain: 0.45 });
  },
  rocket(s) {
    noise(s, { dur: 0.45, type: 'bandpass', freq: 600, freqEnd: 2400, q: 1.2, gain: 0.35, attack: 0.02 });
    tone(s, { type: 'sine', freq: 140, freqEnd: 60, dur: 0.15, gain: 0.35 });
  },
  flame(s) {
    // Pressurised hiss + low roar.
    noise(s, { dur: 0.32, type: 'highpass', freq: 2500, gain: 0.22, attack: 0.03 });
    noise(s, { dur: 0.35, type: 'lowpass', freq: 420, gain: 0.4, attack: 0.04 });
  },
  sniper(s) {
    // Supersonic crack with a long valley echo.
    noise(s, { dur: 0.04, type: 'highpass', freq: 3200, gain: 0.9 });
    tone(s, { type: 'square', freq: 900, freqEnd: 200, dur: 0.05, gain: 0.15, lowpass: 4000 });
    noise(s, { dur: 0.9, type: 'bandpass', freq: 700, freqEnd: 250, q: 0.8, gain: 0.25, delay: 0.05, attack: 0.05 });
    noise(s, { dur: 0.5, type: 'bandpass', freq: 500, q: 1, gain: 0.12, delay: 0.38, attack: 0.04 });
  },
  landmine(s) {
    tone(s, { type: 'square', freq: 1800, dur: 0.03, gain: 0.08, lowpass: 4000 });
    tone(s, { type: 'sine', freq: 55, freqEnd: 20, dur: 1.2, gain: 1.0, delay: 0.04 });
    noise(s, { dur: 1.1, type: 'lowpass', freq: 700, freqEnd: 70, gain: 1.0, delay: 0.04, attack: 0.01 });
    noise(s, { dur: 0.6, type: 'bandpass', freq: 2200, freqEnd: 600, gain: 0.25, delay: 0.25 });
  },
  parachute(s) {
    // Canopy deployment: whoosh and a silk "pop".
    noise(s, { dur: 0.7, type: 'bandpass', freq: 300, freqEnd: 1600, q: 1.4, gain: 0.3, attack: 0.3 });
    noise(s, { dur: 0.12, type: 'lowpass', freq: 900, gain: 0.45, delay: 0.62 });
    for (let i = 0; i < 4; i++) noise(s, { dur: 0.05, type: 'bandpass', freq: 1100, q: 3, gain: 0.1, delay: 0.75 + i * 0.08 });
  },
  grenade(s) {
    tone(s, { type: 'triangle', freq: 2600, dur: 0.04, gain: 0.05 });
    noise(s, { dur: 0.12, type: 'bandpass', freq: 500, gain: 0.15, delay: 0.05 });
  },
  victory(s) {
    // Bugle call.
    const notes = [392, 523.25, 659.25, 783.99, 659.25, 783.99];
    const times = [0, 0.18, 0.36, 0.54, 0.86, 1.04];
    notes.forEach((f, i) =>
      tone(s, { type: 'sawtooth', freq: f, dur: i === notes.length - 1 ? 0.9 : 0.2, gain: 0.1, delay: times[i], lowpass: 2200, attack: 0.02 }),
    );
  },
  defeat(s) {
    const notes = [392, 349.23, 311.13, 261.63];
    notes.forEach((f, i) => tone(s, { type: 'sawtooth', freq: f, dur: 0.5, gain: 0.1, delay: i * 0.38, lowpass: 1400, attack: 0.03 }));
    RECIPES.explosion({ ...s, t: s.t + 1.5, intensity: s.intensity * 0.6 });
  },
};

/** Minimum seconds between repeats of the same sound (prevents mush on 2×). */
export const THROTTLE: Partial<Record<SfxName, number>> = {
  rifle: 0.07,
  mg: 0.065,
  impactMetal: 0.08,
  melee: 0.09,
  coin: 0.05,
  explosion: 0.06,
  whistle: 0.25,
  mortar: 0.08,
  howitzer: 0.1,
  cannon: 0.08,
  click: 0.04,
  flame: 0.28,
  rocket: 0.09,
  nebel: 0.5,
  sniper: 0.1,
  parachute: 0.3,
  grenade: 0.2,
  landmine: 0.1,
};
