// ─────────────────────────────────────────────────────────────────────────────
// GraphicNovelRenderer — draws a Simulation onto a canvas in hand-inked comic
// style. Static terrain is baked offscreen; scorch marks and craters are
// stamped onto a persistent decal layer; everything else is drawn per frame.
// ─────────────────────────────────────────────────────────────────────────────
import { FACTIONS, PALETTE } from '../data/factions';
import { LOGICAL_H, LOGICAL_W } from '../data/stages';
import { Rng } from '../engine/rng';
import type { Simulation } from '../engine/Simulation';
import type { EnemyArchetype, EnemyState, FactionId, SimEvent, SoldierUnit, TowerArchetype, TowerState, Vec2 } from '../types/game';
import { towersFor } from '../data/factions';
import {
  type Ctx,
  INK,
  circle,
  ctx2d,
  ellipse,
  grainTile,
  halftone,
  inkFill,
  inkStroke,
  inkText,
  makeCanvas,
  rgba,
} from './ink';
import { drawHalftrack, drawInfantry, drawPadMarker, drawParachute, drawTank, drawTower } from './sprites';
import { BLEED, bakeTerrain, drawCrater } from './terrain';

// ── Layout ──────────────────────────────────────────────────────────────────

export interface Layout {
  cssW: number;
  cssH: number;
  dpr: number;
  /** CSS px per logical unit. */
  scale: number;
  offX: number;
  offY: number;
}

export const MAX_DPR = 2;

export function computeLayout(cssW: number, cssH: number, rawDpr: number): Layout {
  const dpr = Math.min(MAX_DPR, Math.max(1, rawDpr || 1));
  const scale = Math.min(cssW / LOGICAL_W, cssH / LOGICAL_H);
  return { cssW, cssH, dpr, scale, offX: (cssW - LOGICAL_W * scale) / 2, offY: (cssH - LOGICAL_H * scale) / 2 };
}

export const toScreen = (l: Layout, p: Vec2): Vec2 => ({ x: l.offX + p.x * l.scale, y: l.offY + p.y * l.scale });
export const toWorld = (l: Layout, p: Vec2): Vec2 => ({ x: (p.x - l.offX) / l.scale, y: (p.y - l.offY) / l.scale });

// ── UI state the renderer visualises ────────────────────────────────────────

export interface RenderUi {
  selectedTowerId: number;
  selectedPad: number;
  previewArchetype: TowerArchetype | null;
  rallyTowerId: number;
  abilityTargeting: number;
  pointer: Vec2 | null;
}

// ── FX types ────────────────────────────────────────────────────────────────

type PKind = 'smoke' | 'flash' | 'spark' | 'debris' | 'dust' | 'tracer' | 'ring' | 'heal' | 'text' | 'splat';

interface Particle {
  kind: PKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  rot: number;
  vr: number;
  color: string;
  x2: number;
  y2: number;
  text: string;
  big: boolean;
}

type DecalKind = 'scorch' | 'crater' | 'wreck' | 'helmet';
interface Decal {
  kind: DecalKind;
  x: number;
  y: number;
  r: number;
  seed: number;
  faction: FactionId;
  archetype?: EnemyArchetype;
  heading?: number;
}

interface Flyover {
  from: Vec2;
  to: Vec2;
  duration: number;
  t: number;
}

const MAX_PARTICLES = 600;
const MAX_DECALS = 160;
const ONOMATOPOEIA = ['BOOM!', 'KRUMP!', 'BLAM!', 'WHUMP!'];

export class GraphicNovelRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: Ctx;
  private sim: Simulation;
  private layout: Layout = computeLayout(1280, 720, 1);
  private bakeScale = 0;
  private terrain: HTMLCanvasElement | null = null;
  private decalCanvas: HTMLCanvasElement | null = null;
  private decalCtx: Ctx | null = null;
  private decals: Decal[] = [];
  private particles: Particle[] = [];
  private flyovers: Flyover[] = [];
  private burners: { x: number; y: number; life: number; acc: number }[] = [];
  private shake = 0;
  private time = 0;
  private rng = new Rng(4242);
  private grain: CanvasPattern | null = null;
  private vignette: CanvasGradient | null = null;
  private vignetteKey = '';

  constructor(canvas: HTMLCanvasElement, sim: Simulation) {
    this.canvas = canvas;
    this.ctx = ctx2d(canvas);
    this.sim = sim;
  }

  /** Swap to a new simulation (restart) — rebakes terrain and clears FX. */
  setSimulation(sim: Simulation): void {
    const sameStage = sim.stage.id === this.sim.stage.id;
    this.sim = sim;
    this.particles = [];
    this.flyovers = [];
    this.burners = [];
    this.decals = [];
    if (!sameStage) this.terrain = null;
    this.bakeScale = 0;
    this.resize(this.layout);
  }

  resize(layout: Layout): void {
    this.layout = layout;
    const w = Math.round(layout.cssW * layout.dpr);
    const h = Math.round(layout.cssH * layout.dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    // Bake at the effective pixel density, clamped for mobile memory.
    const desired = Math.min(2, Math.max(0.75, Math.round(layout.scale * layout.dpr * 4) / 4));
    if (desired !== this.bakeScale || !this.terrain) {
      this.bakeScale = desired;
      this.terrain = bakeTerrain(this.sim.stage, this.sim.paths, desired);
      this.decalCanvas = makeCanvas(BLEED.w * desired, BLEED.h * desired);
      this.decalCtx = ctx2d(this.decalCanvas);
      this.decalCtx.setTransform(desired, 0, 0, desired, -BLEED.x * desired, -BLEED.y * desired);
      for (const d of this.decals) this.stampDecal(d);
    }
    this.vignetteKey = '';
  }

  // ── Event intake ──────────────────────────────────────────────────────────

  consume(events: readonly SimEvent[]): void {
    const r = this.rng;
    for (const e of events) {
      switch (e.type) {
        case 'shot':
          this.onShot(e);
          break;
        case 'explosion': {
          this.explosion(e.x, e.y, e.radius, e.heavy);
          break;
        }
        case 'impact':
          if (e.armored) {
            for (let i = 0; i < 4; i++) this.add('spark', e.x, e.y, r.range(-90, 90), r.range(-120, -20), 0.25, 1.6, PALETTE.amber);
          } else {
            this.add('dust', e.x, e.y + 4, r.range(-10, 10), r.range(-20, -5), 0.35, r.range(2, 4), PALETTE.parchmentDark);
          }
          break;
        case 'death':
          if (e.armored) {
            this.addDecal({ kind: 'wreck', x: e.x, y: e.y, r: 1, seed: r.next(), faction: e.faction, archetype: e.archetype });
            this.burners.push({ x: e.x, y: e.y - 6, life: 7, acc: 0 });
            this.addText(e.x, e.y - 40, e.archetype === 'tank' ? 'KRAAK!' : 'KA-BLAM!', PALETTE.amber, true);
            this.shake = Math.max(this.shake, e.archetype === 'tank' ? 7 : 4);
          } else {
            this.addDecal({ kind: 'helmet', x: e.x + r.range(-3, 3), y: e.y + r.range(-2, 2), r: 1, seed: r.next(), faction: e.faction });
            for (let i = 0; i < 3; i++) this.add('dust', e.x, e.y, r.range(-25, 25), r.range(-25, -5), 0.5, r.range(3, 5), PALETTE.parchmentDark);
          }
          break;
        case 'soldierDown':
          this.addDecal({ kind: 'helmet', x: e.x, y: e.y, r: 1, seed: r.next(), faction: this.sim.faction });
          for (let i = 0; i < 3; i++) this.add('dust', e.x, e.y, r.range(-25, 25), r.range(-25, -5), 0.5, r.range(3, 5), PALETTE.parchmentDark);
          break;
        case 'heal':
          this.add('heal', e.x + r.range(-5, 5), e.y - 12, 0, -22, 0.7, 4, PALETTE.heal);
          break;
        case 'melee':
          if (r.chance(0.5)) this.add('spark', e.x, e.y, r.range(-50, 50), r.range(-60, -10), 0.15, 1.4, PALETTE.parchment);
          if (r.chance(0.06)) this.addText(e.x, e.y - 20, r.pick(['WHAM!', 'THUD!', 'POW!']), PALETTE.parchment, false);
          break;
        case 'callout':
          this.addText(e.x, e.y, e.text, e.color, !!e.big);
          break;
        case 'lifeLost':
          this.addText(Math.max(40, Math.min(LOGICAL_W - 40, e.x)), Math.max(40, Math.min(LOGICAL_H - 40, e.y)) - 20, '-LIFE', PALETTE.crimson, true);
          this.shake = Math.max(this.shake, 3);
          break;
        case 'build':
        case 'upgrade':
        case 'sell':
          for (let i = 0; i < 12; i++) {
            const a = (i / 12) * Math.PI * 2;
            this.add('dust', e.x + Math.cos(a) * 20, e.y + Math.sin(a) * 12, Math.cos(a) * 40, Math.sin(a) * 18 - 10, 0.6, r.range(4, 7), PALETTE.parchmentDark);
          }
          for (let i = 0; i < 6; i++) this.add('debris', e.x, e.y - 6, r.range(-60, 60), r.range(-140, -60), 0.6, r.range(2, 3.5), PALETTE.mud);
          if (e.type === 'upgrade') this.addText(e.x, e.y - 50, 'UPGRADED!', PALETTE.parchment, true);
          break;
        case 'drop':
          for (let i = 0; i < 10; i++) this.add('dust', e.x + r.range(-20, 20), e.y + r.range(-6, 10), r.range(-30, 30), r.range(-20, -5), 0.9, r.range(4, 7), PALETTE.parchmentDark);
          break;
        case 'strafeStart':
          this.flyovers.push({ from: e.from, to: e.to, duration: e.duration, t: 0 });
          break;
        default:
          break;
      }
    }
  }

  private onShot(e: Extract<SimEvent, { type: 'shot' }>): void {
    const r = this.rng;
    if (e.kind === 'mg' || e.kind === 'rifle') {
      this.add('flash', e.x, e.y, 0, 0, 0.07, 6, PALETTE.amber, e.angle);
      const p = this.add('tracer', e.x, e.y, 0, 0, 0.07, 1.6, PALETTE.amber);
      if (p) {
        p.x2 = e.tx + r.range(-3, 3);
        p.y2 = e.ty + r.range(-3, 3);
      }
      if (r.chance(0.3)) this.add('smoke', e.x, e.y, r.range(-6, 6), -14, 0.5, 3, PALETTE.parchmentDark);
    } else if (e.kind === 'cannon') {
      this.add('flash', e.x, e.y, 0, 0, 0.12, 16, PALETTE.amber, e.angle);
      for (let i = 0; i < 4; i++) this.add('smoke', e.x + Math.cos(e.angle) * 6, e.y + Math.sin(e.angle) * 4, Math.cos(e.angle) * 30 + r.range(-20, 20), r.range(-30, -5), 0.9, r.range(5, 8), PALETTE.parchmentDark);
      this.add('ring', e.x, e.y + 10, 0, 0, 0.3, 24, PALETTE.parchment);
      this.shake = Math.max(this.shake, 1.5);
    } else if (e.kind === 'mortar' || e.kind === 'howitzer') {
      this.add('flash', e.x, e.y - 6, 0, 0, 0.1, e.kind === 'howitzer' ? 14 : 10, PALETTE.amber, -Math.PI / 2);
      for (let i = 0; i < 4; i++) this.add('smoke', e.x, e.y - 8, r.range(-15, 15), r.range(-45, -20), 1.1, r.range(5, 8), PALETTE.parchmentDark);
    }
  }

  private explosion(x: number, y: number, radius: number, heavy: boolean): void {
    const r = this.rng;
    this.add('flash', x, y - 6, 0, 0, 0.16, radius * 0.75, PALETTE.amber, r.range(0, 6));
    this.add('flash', x, y - 6, 0, 0, 0.1, radius * 0.4, PALETTE.crimson, r.range(0, 6));
    this.add('ring', x, y, 0, 0, 0.35, radius, PALETTE.parchment);
    for (let i = 0; i < 9; i++) this.add('debris', x, y - 4, r.range(-110, 110), r.range(-240, -90), r.range(0.5, 0.9), r.range(2, 4), r.chance(0.5) ? PALETTE.mud : INK);
    for (let i = 0; i < 7; i++) this.add('smoke', x + r.range(-radius, radius) * 0.4, y + r.range(-8, 4), r.range(-20, 20), r.range(-45, -15), r.range(1.2, 2), r.range(8, 14) * (heavy ? 1.3 : 1), i % 2 ? PALETTE.parchmentDark : '#8C8676');
    for (let i = 0; i < 6; i++) this.add('splat', x + r.range(-radius, radius) * 0.8, y + r.range(-radius, radius) * 0.4, 0, 0, 0.8, r.range(1.5, 3), INK);
    this.addDecal({ kind: 'scorch', x, y, r: radius * 0.75, seed: r.next(), faction: 'allied' });
    if (heavy || r.chance(0.35)) this.addDecal({ kind: 'crater', x: x + r.range(-4, 4), y: y + r.range(-3, 3), r: heavy ? 14 : 9, seed: r.next(), faction: 'allied' });
    if (heavy ? r.chance(0.5) : r.chance(0.12)) this.addText(x + r.range(-10, 10), y - radius * 0.7 - 10, r.pick(ONOMATOPOEIA), PALETTE.amber, true);
    this.shake = Math.max(this.shake, heavy ? 5 : 2);
  }

  private add(kind: PKind, x: number, y: number, vx: number, vy: number, life: number, size: number, color: string, rot = 0): Particle | null {
    if (this.particles.length >= MAX_PARTICLES) {
      // Recycle the oldest smoke to keep the budget.
      const idx = this.particles.findIndex((p) => p.kind === 'smoke' || p.kind === 'dust');
      if (idx < 0) return null;
      this.particles.splice(idx, 1);
    }
    const p: Particle = { kind, x, y, vx, vy, life, max: life, size, rot, vr: this.rng.range(-3, 3), color, x2: x, y2: y, text: '', big: false };
    this.particles.push(p);
    return p;
  }

  private addText(x: number, y: number, text: string, color: string, big: boolean): void {
    const p = this.add('text', x, y, 0, -34, big ? 1.2 : 0.95, big ? 22 : 16, color, this.rng.range(-0.12, 0.12));
    if (p) {
      p.text = text;
      p.big = big;
    }
  }

  // ── Decals ────────────────────────────────────────────────────────────────

  private addDecal(d: Decal): void {
    this.decals.push(d);
    if (this.decals.length > MAX_DECALS) this.decals.shift();
    this.stampDecal(d);
  }

  private stampDecal(d: Decal): void {
    const ctx = this.decalCtx;
    if (!ctx) return;
    const rng = new Rng(Math.floor(d.seed * 1e9));
    ctx.save();
    ctx.translate(d.x, d.y);
    switch (d.kind) {
      case 'scorch': {
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, d.r);
        g.addColorStop(0, rgba(INK, 0.55));
        g.addColorStop(0.6, rgba(INK, 0.25));
        g.addColorStop(1, rgba(INK, 0));
        ctx.fillStyle = g;
        ellipse(ctx, 0, 0, d.r, d.r * 0.62);
        ctx.fill();
        // Radial ink streaks.
        ctx.strokeStyle = rgba(INK, 0.45);
        ctx.lineCap = 'round';
        for (let i = 0; i < 9; i++) {
          const a = rng.range(0, Math.PI * 2);
          const l = rng.range(0.5, 1.05) * d.r;
          ctx.lineWidth = rng.range(1, 2.4);
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * d.r * 0.25, Math.sin(a) * d.r * 0.16);
          ctx.lineTo(Math.cos(a) * l, Math.sin(a) * l * 0.62);
          ctx.stroke();
        }
        ctx.fillStyle = rgba(INK, 0.5);
        for (let i = 0; i < 6; i++) {
          circle(ctx, rng.range(-d.r, d.r), rng.range(-d.r, d.r) * 0.6, rng.range(0.8, 2.2));
          ctx.fill();
        }
        break;
      }
      case 'crater':
        drawCrater(ctx, d.r, rng, true);
        break;
      case 'helmet': {
        ellipse(ctx, 0, 1, 5, 2);
        ctx.fillStyle = rgba(INK, 0.3);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(0, 0, 4, Math.PI, 0);
        ctx.closePath();
        inkFill(ctx, d.faction === 'allied' ? '#59603E' : '#4A504B', 1.3);
        break;
      }
      case 'wreck': {
        ctx.globalAlpha = 0.9;
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 36);
        g.addColorStop(0, rgba(INK, 0.6));
        g.addColorStop(1, rgba(INK, 0));
        ctx.fillStyle = g;
        ellipse(ctx, 0, 0, 38, 22);
        ctx.fill();
        const v = { faction: d.faction, heading: rng.range(-0.5, 0.5) + (rng.chance(0.5) ? Math.PI : 0), tread: 0, flash: false, seed: d.seed };
        ctx.translate(-d.x, -d.y);
        ctx.filter = 'brightness(0.45) saturate(0.4)';
        if (d.archetype === 'tank') drawTank(ctx, d.x, d.y, v);
        else drawHalftrack(ctx, d.x, d.y, v);
        ctx.filter = 'none';
        break;
      }
    }
    ctx.restore();
  }

  // ── Frame ─────────────────────────────────────────────────────────────────

  render(ui: RenderUi, realDt: number): void {
    const { ctx, layout: L, sim } = this;
    this.time += realDt;
    this.updateFx(realDt);

    const dpr = L.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = INK;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    const sx = this.shake > 0.05 ? this.rng.range(-this.shake, this.shake) : 0;
    const sy = this.shake > 0.05 ? this.rng.range(-this.shake, this.shake) : 0;
    const k = L.scale * dpr;
    ctx.setTransform(k, 0, 0, k, (L.offX + sx * L.scale) * dpr, (L.offY + sy * L.scale) * dpr);

    if (this.terrain) ctx.drawImage(this.terrain, BLEED.x, BLEED.y, BLEED.w, BLEED.h);
    if (this.decalCanvas) ctx.drawImage(this.decalCanvas, BLEED.x, BLEED.y, BLEED.w, BLEED.h);

    this.drawBurnerSmokeBase();
    this.drawPadsAndRanges(ui);

    // Depth-sorted entities.
    type Drawable = { y: number; draw: () => void };
    const list: Drawable[] = [];
    for (const t of sim.towers) list.push({ y: t.pos.y, draw: () => drawTower(ctx, t, this.time) });
    for (const e of sim.enemies) list.push({ y: e.pos.y, draw: () => this.drawEnemy(e) });
    for (const s of sim.soldiers) if (s.state !== 'dead') list.push({ y: s.pos.y, draw: () => this.drawSoldier(s) });
    list.sort((a, b) => a.y - b.y);
    for (const d of list) d.draw();

    this.drawProjectiles();
    this.drawParticles(false);
    this.drawHealthBars();
    this.drawParticles(true);
    this.drawTargeting(ui);
    this.drawFlyovers();

    // Dim the non-playable bleed so the field edge reads clearly.
    ctx.fillStyle = rgba(INK, 0.28);
    ctx.fillRect(BLEED.x, BLEED.y, BLEED.w, -BLEED.y);
    ctx.fillRect(BLEED.x, LOGICAL_H, BLEED.w, BLEED.h + BLEED.y - LOGICAL_H);
    ctx.fillRect(BLEED.x, 0, -BLEED.x, LOGICAL_H);
    ctx.fillRect(LOGICAL_W, 0, BLEED.w + BLEED.x - LOGICAL_W, LOGICAL_H);

    // Screen-space: paper grain + vignette.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawPaper();
  }

  private updateFx(dt: number): void {
    this.shake = Math.max(0, this.shake - dt * 18);
    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      switch (p.kind) {
        case 'debris':
          p.vy += 520 * dt;
          break;
        case 'spark':
          p.vy += 300 * dt;
          break;
        case 'smoke':
        case 'dust':
          p.vx *= 1 - dt * 1.5;
          p.vy *= 1 - dt * 1.2;
          p.size += dt * (p.kind === 'smoke' ? 9 : 6);
          break;
        case 'text':
          p.vy *= 1 - dt * 2.5;
          break;
        default:
          break;
      }
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const b of this.burners) {
      b.life -= dt;
      b.acc += dt;
      while (b.acc > 0.12) {
        b.acc -= 0.12;
        this.add('smoke', b.x + this.rng.range(-6, 6), b.y, this.rng.range(-6, 10), this.rng.range(-40, -25), 1.8, this.rng.range(5, 8), b.life > 4 ? '#3A3733' : '#6F6A60');
        if (this.rng.chance(0.25) && b.life > 3) this.add('flash', b.x + this.rng.range(-8, 8), b.y + 2, 0, -10, 0.12, 5, PALETTE.amber, this.rng.range(0, 6));
      }
    }
    this.burners = this.burners.filter((b) => b.life > 0);
    for (const f of this.flyovers) f.t += dt / (f.duration * 1.8);
    this.flyovers = this.flyovers.filter((f) => f.t < 1);
  }

  private drawBurnerSmokeBase(): void {
    // Embers glow under burning wrecks.
    const { ctx } = this;
    for (const b of this.burners) {
      const a = Math.min(1, b.life / 3) * (0.5 + 0.3 * Math.sin(this.time * 20 + b.x));
      ellipse(ctx, b.x, b.y + 6, 12, 5);
      ctx.fillStyle = rgba(PALETTE.amber, a * 0.5);
      ctx.fill();
    }
  }

  private drawPadsAndRanges(ui: RenderUi): void {
    const { ctx, sim } = this;
    const accent = FACTIONS[sim.faction].accent;
    sim.stage.pads.forEach((p, i) => {
      if (sim.padTower[i] === -1) drawPadMarker(ctx, p.x, p.y, this.time + i * 0.7, ui.selectedPad === i, accent);
    });

    // Range ring: selected tower or build preview.
    let ring: { at: Vec2; r: number; barracks: boolean } | null = null;
    const sel = ui.selectedTowerId >= 0 ? sim.towerById(ui.selectedTowerId) : undefined;
    if (sel) ring = { at: sel.pos, r: sel.def.tiers[sel.tier].range, barracks: sel.def.archetype === 'barracks' };
    else if (ui.selectedPad >= 0 && ui.previewArchetype) {
      const def = towersFor(sim.faction).find((t) => t.archetype === ui.previewArchetype)!;
      ring = { at: sim.stage.pads[ui.selectedPad], r: def.tiers[0].range, barracks: def.archetype === 'barracks' };
    }
    const rallyT = ui.rallyTowerId >= 0 ? sim.towerById(ui.rallyTowerId) : undefined;
    if (rallyT) ring = { at: rallyT.pos, r: rallyT.def.tiers[rallyT.tier].range, barracks: true };
    if (ring) {
      ellipse(ctx, ring.at.x, ring.at.y, ring.r, ring.r * 0.92);
      ctx.fillStyle = rgba(rallyT ? PALETTE.amber : PALETTE.parchment, 0.1);
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.globalAlpha = 0.18;
      ctx.fillStyle = halftone(ctx, PALETTE.parchment, 8, 1.4);
      ctx.fillRect(ring.at.x - ring.r, ring.at.y - ring.r, ring.r * 2, ring.r * 2);
      ctx.restore();
      ellipse(ctx, ring.at.x, ring.at.y, ring.r, ring.r * 0.92);
      ctx.setLineDash([10, 7]);
      ctx.lineDashOffset = -this.time * 20;
      inkStroke(ctx, 4.5);
      inkStroke(ctx, 2, rallyT ? PALETTE.amber : PALETTE.parchment);
      ctx.setLineDash([]);
    }
    // Rally flags for selected barracks.
    const flagT = rallyT ?? (sel && sel.def.archetype === 'barracks' ? sel : undefined);
    if (flagT) this.drawRallyFlag(flagT);
  }

  private drawRallyFlag(t: TowerState): void {
    const { ctx } = this;
    const { x, y } = t.rally;
    ctx.beginPath();
    ctx.moveTo(t.pos.x, t.pos.y);
    ctx.lineTo(x, y);
    ctx.setLineDash([3, 5]);
    inkStroke(ctx, 1.5, rgba(PALETTE.parchment, 0.7));
    ctx.setLineDash([]);
    ellipse(ctx, x, y, 6, 2.5);
    ctx.fillStyle = rgba(INK, 0.4);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - 26);
    inkStroke(ctx, 2.2);
    const wave = Math.sin(this.time * 6) * 2;
    ctx.beginPath();
    ctx.moveTo(x, y - 26);
    ctx.lineTo(x + 15, y - 22 + wave);
    ctx.lineTo(x, y - 16);
    ctx.closePath();
    inkFill(ctx, FACTIONS[this.sim.faction].accent, 1.6);
  }

  private drawEnemy(e: EnemyState): void {
    const { ctx, sim } = this;
    const flash = e.flash > 0;
    if (e.archetype === 'tank' || e.archetype === 'halftrack') {
      const v = { faction: sim.enemyFaction, heading: e.heading, tread: -e.dist * 0.9, flash, seed: e.id };
      if (e.archetype === 'tank') drawTank(ctx, e.pos.x, e.pos.y, v);
      else drawHalftrack(ctx, e.pos.x, e.pos.y, v);
      // Exhaust.
      if (this.rng.chance(0.08)) {
        this.add('smoke', e.pos.x - Math.cos(e.heading) * 22, e.pos.y - 6 - Math.sin(e.heading) * 14, this.rng.range(-5, 5), -18, 0.9, 3.5, '#6F6A60');
      }
      return;
    }
    let facing: 1 | -1 = Math.cos(e.heading) >= 0 ? 1 : -1;
    const blocked = e.blockerId >= 0;
    if (blocked) {
      const s = sim.soldiers.find((x) => x.id === e.blockerId);
      if (s) facing = s.pos.x >= e.pos.x ? 1 : -1;
    }
    drawInfantry(ctx, e.pos.x, e.pos.y, {
      faction: sim.enemyFaction,
      role: e.archetype,
      facing,
      anim: blocked ? this.time * 7 + e.id : e.anim,
      moving: !blocked,
      attacking: blocked,
      flash,
      scale: e.archetype === 'fast' ? 1.22 : 1.16,
    });
    if (e.def.heal) {
      // Medic aura shimmer.
      const pulse = (this.time * 0.8 + e.id * 0.3) % 1;
      ellipse(ctx, e.pos.x, e.pos.y, e.def.heal.radius * pulse, e.def.heal.radius * pulse * 0.6);
      inkStroke(ctx, 1.2, rgba(PALETTE.heal, 0.35 * (1 - pulse)));
    }
  }

  private drawSoldier(s: SoldierUnit): void {
    const { ctx, sim } = this;
    const reinforcement = s.towerId < 0;
    let y = s.pos.y;
    if (s.state === 'dropping') {
      const h = Math.max(0, s.dropTimer / 0.9);
      if (sim.faction === 'allied') {
        drawParachute(ctx, s.pos.x, s.pos.y, h, sim.faction);
        y = s.pos.y - h * 120;
      } else {
        ctx.save();
        ctx.globalAlpha = 1 - h;
        drawInfantry(ctx, s.pos.x - h * 30, y, { faction: sim.faction, role: 'elite', facing: 1, anim: this.time * 9, moving: true, attacking: false, flash: false, friendly: true, scale: 1.16 });
        ctx.restore();
        return;
      }
    }
    if (reinforcement && s.lifetime < 3 && Math.floor(this.time * 8) % 2 === 0) ctx.globalAlpha = 0.55;
    drawInfantry(ctx, s.pos.x, y, {
      faction: sim.faction,
      role: reinforcement ? 'elite' : 'soldier',
      facing: s.facing,
      anim: s.state === 'fighting' ? this.time * 7 + s.id : s.anim,
      moving: s.state === 'moving',
      attacking: s.state === 'fighting',
      flash: s.flash > 0,
      friendly: true,
      scale: 1.16,
    });
    ctx.globalAlpha = 1;
  }

  private drawHealthBars(): void {
    const { ctx, sim } = this;
    const bar = (x: number, y: number, w: number, frac: number, color: string) => {
      ctx.fillStyle = INK;
      ctx.fillRect(x - w / 2 - 1.5, y - 1.5, w + 3, 6);
      ctx.fillStyle = PALETTE.parchmentDark;
      ctx.fillRect(x - w / 2, y, w, 3);
      ctx.fillStyle = color;
      ctx.fillRect(x - w / 2, y, w * Math.max(0, frac), 3);
    };
    for (const e of sim.enemies) {
      if (e.hp >= e.maxHp) continue;
      const vehicle = e.def.armorClass !== 'infantry';
      bar(e.pos.x, e.pos.y - (e.archetype === 'tank' ? 40 : vehicle ? 30 : 37), vehicle ? 34 : 18, e.hp / e.maxHp, PALETTE.crimson);
    }
    for (const s of sim.soldiers) {
      if (s.state === 'dead' || s.state === 'dropping' || s.hp >= s.maxHp) continue;
      bar(s.pos.x, s.pos.y - 37, 16, s.hp / s.maxHp, FACTIONS[sim.faction].accent);
    }
  }

  private drawProjectiles(): void {
    const { ctx, sim } = this;
    for (const p of sim.projectiles) {
      if (p.kind === 'shell') {
        // Ground shadow tracks the straight-line position.
        const gx = p.from.x + (p.to.x - p.from.x) * p.t;
        const gy = p.from.y + (p.to.y - p.from.y) * p.t;
        if (!p.heavy) {
          ellipse(ctx, gx, gy, 4, 1.8);
          ctx.fillStyle = rgba(INK, 0.3);
          ctx.fill();
        } else {
          // Incoming heavy shell: growing target marker.
          ellipse(ctx, p.to.x, p.to.y, 18 * p.t + 4, (18 * p.t + 4) * 0.5);
          inkStroke(ctx, 1.5, rgba(PALETTE.crimson, 0.6));
          ctx.beginPath();
          ctx.moveTo(p.pos.x, p.pos.y);
          ctx.lineTo(p.pos.x - (p.to.x - p.from.x) * 0.06, p.pos.y - (p.to.y - p.from.y) * 0.06);
          inkStroke(ctx, 2, rgba(PALETTE.parchment, 0.6));
        }
        ellipse(ctx, p.pos.x, p.pos.y, 3.2, 2.4);
        inkFill(ctx, PALETTE.slate, 1.4);
      } else {
        const dx = p.to.x - p.from.x;
        const dy = p.to.y - p.from.y;
        const l = Math.hypot(dx, dy) || 1;
        ctx.beginPath();
        ctx.moveTo(p.pos.x - (dx / l) * 26, p.pos.y - (dy / l) * 26);
        ctx.lineTo(p.pos.x, p.pos.y);
        inkStroke(ctx, 5);
        inkStroke(ctx, 2.6, PALETTE.amber);
        circle(ctx, p.pos.x, p.pos.y, 2);
        ctx.fillStyle = PALETTE.parchment;
        ctx.fill();
      }
    }
  }

  private drawParticles(textPass: boolean): void {
    const { ctx } = this;
    for (const p of this.particles) {
      const isText = p.kind === 'text';
      if (isText !== textPass) continue;
      const k = p.life / p.max;
      switch (p.kind) {
        case 'smoke':
        case 'dust': {
          ctx.globalAlpha = Math.min(1, k * 1.6) * (p.kind === 'dust' ? 0.65 : 0.85);
          circle(ctx, p.x, p.y, p.size);
          inkFill(ctx, p.color, 1.3);
          ctx.globalAlpha = 1;
          break;
        }
        case 'flash': {
          const r = p.size * (0.6 + 0.4 * k);
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.beginPath();
          const spikes = 7;
          for (let i = 0; i < spikes * 2; i++) {
            const a = (i / (spikes * 2)) * Math.PI * 2;
            const rr = i % 2 === 0 ? r : r * 0.45;
            ctx.lineTo(Math.cos(a) * rr * (i === 0 ? 1.5 : 1), Math.sin(a) * rr);
          }
          ctx.closePath();
          inkFill(ctx, p.color, 1.6);
          circle(ctx, 0, 0, r * 0.3);
          ctx.fillStyle = '#FFF3D6';
          ctx.fill();
          ctx.restore();
          break;
        }
        case 'tracer': {
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x2, p.y2);
          ctx.globalAlpha = k;
          inkStroke(ctx, 3);
          inkStroke(ctx, 1.4, p.color);
          ctx.globalAlpha = 1;
          break;
        }
        case 'ring': {
          const r = p.size * (1 - k * 0.8);
          ellipse(ctx, p.x, p.y, r, r * 0.55);
          ctx.globalAlpha = k;
          inkStroke(ctx, 3.5);
          inkStroke(ctx, 1.5, p.color);
          ctx.globalAlpha = 1;
          break;
        }
        case 'debris':
        case 'spark': {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.globalAlpha = Math.min(1, k * 2);
          if (p.kind === 'spark') {
            ctx.beginPath();
            ctx.moveTo(-p.size * 1.5, 0);
            ctx.lineTo(p.size * 1.5, 0);
            inkStroke(ctx, 1.4, p.color);
          } else {
            ctx.beginPath();
            ctx.rect(-p.size / 2, -p.size / 2, p.size, p.size * 0.8);
            inkFill(ctx, p.color, 1);
          }
          ctx.restore();
          ctx.globalAlpha = 1;
          break;
        }
        case 'splat': {
          ctx.globalAlpha = Math.min(1, k * 3);
          circle(ctx, p.x, p.y, p.size);
          ctx.fillStyle = p.color;
          ctx.fill();
          ctx.globalAlpha = 1;
          break;
        }
        case 'heal': {
          ctx.globalAlpha = Math.min(1, k * 2);
          ctx.fillStyle = INK;
          ctx.fillRect(p.x - 4, p.y - 1.8, 8, 3.6);
          ctx.fillRect(p.x - 1.8, p.y - 4, 3.6, 8);
          ctx.fillStyle = p.color;
          ctx.fillRect(p.x - 3, p.y - 0.9, 6, 1.8);
          ctx.fillRect(p.x - 0.9, p.y - 3, 1.8, 6);
          ctx.globalAlpha = 1;
          break;
        }
        case 'text': {
          const age = 1 - k;
          const pop = age < 0.12 ? 0.6 + (age / 0.12) * 0.5 : age < 0.2 ? 1.1 - ((age - 0.12) / 0.08) * 0.1 : 1;
          ctx.globalAlpha = Math.min(1, k * 3);
          inkText(ctx, p.text, p.x, p.y, Math.round(p.size * pop), p.color, { rotate: p.rot });
          ctx.globalAlpha = 1;
          break;
        }
      }
    }
  }

  private drawTargeting(ui: RenderUi): void {
    const { ctx, sim } = this;
    if (ui.abilityTargeting < 0 || !ui.pointer) return;
    const a = sim.abilities[ui.abilityTargeting];
    if (!a) return;
    const p = ui.pointer;
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 8);
    const r = a.def.kind === 'barrage' ? a.def.radius : a.def.kind === 'strafe' ? a.def.radius * 1.5 : 26;
    if (a.def.kind === 'strafe') {
      const road = sim.nearestRoad(p);
      const ang = road.dist < 120 ? road.angle : 0;
      const half = (a.def.length ?? 320) / 2;
      ctx.beginPath();
      ctx.moveTo(p.x - Math.cos(ang) * half, p.y - Math.sin(ang) * half);
      ctx.lineTo(p.x + Math.cos(ang) * half, p.y + Math.sin(ang) * half);
      ctx.setLineDash([12, 8]);
      inkStroke(ctx, 7);
      inkStroke(ctx, 3, PALETTE.amber);
      ctx.setLineDash([]);
    }
    ellipse(ctx, p.x, p.y, r, r * 0.6);
    ctx.fillStyle = rgba(PALETTE.crimson, 0.12 + pulse * 0.08);
    ctx.fill();
    inkStroke(ctx, 4);
    inkStroke(ctx, 2, PALETTE.crimson);
    ctx.beginPath();
    ctx.moveTo(p.x - 14, p.y);
    ctx.lineTo(p.x + 14, p.y);
    ctx.moveTo(p.x, p.y - 10);
    ctx.lineTo(p.x, p.y + 10);
    inkStroke(ctx, 2.5);
    if (a.def.kind === 'reinforce') {
      const road = sim.nearestRoad(p);
      if (road.dist <= 90) {
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(road.x, road.y);
        ctx.setLineDash([4, 4]);
        inkStroke(ctx, 2, PALETTE.parchment);
        ctx.setLineDash([]);
      }
    }
  }

  private drawFlyovers(): void {
    const { ctx } = this;
    for (const f of this.flyovers) {
      const u = -0.4 + f.t * 1.8;
      const ang = Math.atan2(f.to.y - f.from.y, f.to.x - f.from.x);
      const x = f.from.x + (f.to.x - f.from.x) * u;
      const y = f.from.y + (f.to.y - f.from.y) * u;
      // Shadow on the ground.
      ctx.save();
      ctx.translate(x + 30, y + 40);
      ctx.rotate(ang);
      ctx.globalAlpha = 0.3;
      planeShape(ctx, 1.1, INK, false);
      ctx.restore();
      // Aircraft (higher up, so offset upward).
      ctx.save();
      ctx.translate(x, y - 50);
      ctx.rotate(ang);
      planeShape(ctx, 1.25, '#5F6754', true);
      ctx.restore();
      if (u > 0 && u < 1) {
        // Wing guns rake the ground just ahead of the aircraft's shadow.
        const c = Math.cos(ang);
        const s = Math.sin(ang);
        for (const wy of [-22, 22]) {
          const wx = x + c * 12 - s * wy;
          const wyy = y - 50 + s * 12 + c * wy;
          const gx = x + c * (26 + Math.random() * 30) - s * wy * 0.5;
          const gy = y + s * (26 + Math.random() * 30) + c * wy * 0.5;
          ctx.beginPath();
          ctx.moveTo(wx, wyy);
          ctx.lineTo(gx, gy);
          inkStroke(ctx, 3.2, rgba(INK, 0.6));
          inkStroke(ctx, 1.6, rgba(PALETTE.amber, 0.9));
        }
      }
    }
  }

  private drawPaper(): void {
    const { ctx, layout: L } = this;
    if (!this.grain) this.grain = ctx.createPattern(grainTile(), 'repeat');
    if (this.grain) {
      ctx.save();
      const ox = Math.floor(this.time * 12) % 3;
      ctx.translate(-ox * 37, -ox * 23);
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = this.grain;
      ctx.fillRect(0, 0, L.cssW + 120, L.cssH + 80);
      ctx.restore();
    }
    const key = `${L.cssW}x${L.cssH}`;
    if (key !== this.vignetteKey) {
      const m = Math.max(L.cssW, L.cssH);
      const g = ctx.createRadialGradient(L.cssW / 2, L.cssH / 2, m * 0.32, L.cssW / 2, L.cssH / 2, m * 0.78);
      g.addColorStop(0, rgba(INK, 0));
      g.addColorStop(1, rgba(INK, 0.48));
      this.vignette = g;
      this.vignetteKey = key;
    }
    if (this.vignette) {
      ctx.fillStyle = this.vignette;
      ctx.fillRect(0, 0, L.cssW, L.cssH);
    }
  }
}

/** Top-down P-47 Thunderbolt silhouette (nose along +x). */
function planeShape(ctx: Ctx, s: number, color: string, detail: boolean): void {
  ctx.scale(s, s);
  ctx.beginPath();
  // Fuselage.
  ctx.moveTo(30, 0);
  ctx.quadraticCurveTo(28, -6, 16, -6);
  ctx.lineTo(-24, -3);
  ctx.lineTo(-30, -2);
  ctx.lineTo(-30, 2);
  ctx.lineTo(-24, 3);
  ctx.lineTo(16, 6);
  ctx.quadraticCurveTo(28, 6, 30, 0);
  ctx.closePath();
  if (detail) inkFill(ctx, color, 2);
  else {
    ctx.fillStyle = color;
    ctx.fill();
  }
  // Wings (elliptical).
  ctx.beginPath();
  ctx.moveTo(14, -5);
  ctx.quadraticCurveTo(12, -34, 2, -36);
  ctx.lineTo(-4, -34);
  ctx.lineTo(0, -5);
  ctx.moveTo(14, 5);
  ctx.quadraticCurveTo(12, 34, 2, 36);
  ctx.lineTo(-4, 34);
  ctx.lineTo(0, 5);
  if (detail) inkFill(ctx, color, 2);
  else ctx.fill();
  // Tailplane.
  ctx.beginPath();
  ctx.moveTo(-22, -2);
  ctx.lineTo(-28, -12);
  ctx.lineTo(-31, -12);
  ctx.lineTo(-30, 12);
  ctx.lineTo(-28, 12);
  ctx.lineTo(-22, 2);
  ctx.closePath();
  if (detail) inkFill(ctx, color, 1.8);
  else ctx.fill();
  if (!detail) return;
  // Invasion stripes.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = i % 2 === 0 ? PALETTE.parchment : INK;
      ctx.beginPath();
      ctx.moveTo(10 - i * 2.2, side * 8);
      ctx.lineTo(8.6 - i * 2.2, side * 30);
      ctx.lineTo(6.4 - i * 2.2, side * 30);
      ctx.lineTo(7.8 - i * 2.2, side * 8);
      ctx.closePath();
      ctx.fill();
    }
  }
  // Cowling + prop blur.
  circle(ctx, 29, 0, 6);
  inkFill(ctx, INK, 1);
  ellipse(ctx, 32, 0, 2.5, 12);
  ctx.fillStyle = rgba(PALETTE.parchment, 0.35);
  ctx.fill();
  // Canopy.
  ellipse(ctx, 8, 0, 5, 3);
  inkFill(ctx, PALETTE.steel, 1.2);
  // Roundel.
  for (const side of [-1, 1]) {
    circle(ctx, 0, side * 22, 4.5);
    inkFill(ctx, PALETTE.slate, 1);
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 === 0 ? 3.6 : 1.5;
      ctx.lineTo(Math.cos(a) * rr, side * 22 + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fillStyle = PALETTE.parchment;
    ctx.fill();
  }
}

