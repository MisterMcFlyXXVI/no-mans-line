// ─────────────────────────────────────────────────────────────────────────────
// GraphicNovelRenderer — draws a Simulation onto a canvas in hand-inked comic
// style. Static terrain is baked offscreen; scorch marks and craters are
// stamped onto a persistent decal layer; everything else is drawn per frame.
//
// ART STYLE CONTRACT — every world-space element (fortification, vehicle,
// soldier, prop, flag, sign, crate, painted marking) follows the same
// three-pass pipeline. Nothing ships as a bare flat primitive.
//
//  1. BASE & CEL-SHADING
//     At least two tone planes: a lit top/left face and a shaded
//     bottom/right face (or fold/hatch shading for cloth and paint), plus a
//     grounded oval contact shadow, CONTACT_SHADOW = rgba(20, 20, 19, 0.35).
//     Tall things (poles, stakes) also throw an angled shadow lower-right.
//  2. INK CONTOURS & INTERNAL DETAIL
//     A hand-inked outer contour (~2 px #141413; 1.5 px on cloth) and 1 px
//     interior ink: folds, seams, stitching, wood grain, rivets, hatching.
//  3. NO BARE PRIMITIVES
//     No flat single-colour triangles, unshaded rectangles or rigid vector
//     arrows. Flags ripple (drawFlag), signs are staked canvas
//     (drawFieldSign), road markings are worn stencil paint pressed into the
//     dirt (stencilArrow), and long gun shadows taper onto their berm.
//
// HUD chrome (bars, rings, targeting reticles) is UI, not world art, and is
// exempt — but still uses ink outlines and the shared palette.
// ─────────────────────────────────────────────────────────────────────────────
import { FACTIONS, PALETTE } from '../data/factions';
import { type ExitSign, LOGICAL_H, LOGICAL_W, exitSigns } from '../data/stages';
import { Rng } from '../engine/rng';
import type { Simulation } from '../engine/Simulation';
import type { EnemyArchetype, EnemyState, FactionId, SimEvent, SoldierUnit, TowerArchetype, TowerState, Vec2 } from '../types/game';
import { ASSAULT, towersFor } from '../data/factions';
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
  roundRect,
  rgba,
} from './ink';
import { HAND } from './ink';
import { CONTACT_SHADOW, INFANTRY_CACHE, TOWER_FACE, type InfantryRole, drawArmor, drawFlag, drawHalftrack, drawHero, drawInfantry, drawPadMarker, drawParachute, drawRecon, drawTank, drawTower } from './sprites';
import { heroAbilityPower, heroAbilityRange } from '../data/heroes';
import { branchOf, towerRange } from '../engine/Simulation';
import { BLEED, type PropSprite, bakePropSprites, bakeTerrain, drawCrater } from './terrain';
import { hatch, hn } from './ink';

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
  /** Hero selected: shows the command ring and move order. */
  heroSelected: boolean;
  /** Hero ability is being aimed at the pointer. */
  heroTargeting: boolean;
  /** Attack mode: placing the hold flare. */
  flareTargeting?: boolean;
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
/** Shaded underside tones for cel-shaded smoke / dust puffs. */
const SMOKE_SHADE = '#6E6A60';
const DUST_SHADE = '#8E8268';
const MAX_DECALS = 160;
const ONOMATOPOEIA = ['BOOM!', 'KRUMP!', 'BLAM!', 'WHUMP!'];

export class GraphicNovelRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: Ctx;
  private sim: Simulation;
  private layout: Layout = computeLayout(1280, 720, 1);
  private bakeScale = 0;
  private terrain: HTMLCanvasElement | null = null;
  private decalCtx: Ctx | null = null;
  private decals: Decal[] = [];
  private particles: Particle[] = [];
  private flyovers: Flyover[] = [];
  private burners: { x: number; y: number; life: number; acc: number }[] = [];
  /** Per-vehicle gun timers, to detect shots and kick the barrel back. */
  private gunTimers = new Map<number, { f: number; a: number; at: number }>();
  /** Fallen infantry: slump, lie still, then fade out cleanly. */
  private casualties: { x: number; y: number; faction: FactionId; role: InfantryRole; facing: 1 | -1; t: number; scale: number }[] = [];
  private shake = 0;
  private time = 0;
  private rng = new Rng(4242);
  private overlay: HTMLCanvasElement | null = null;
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
    TOWER_FACE.clear();
    this.gunTimers.clear();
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
    // Bake at exactly the device-pixel scale so the per-frame blit is a 1:1 copy
    // (no resampling). Decals are stamped straight into the same canvas.
    const desired = Math.min(2, Math.max(0.5, layout.scale * layout.dpr));
    if (Math.abs(desired - this.bakeScale) > 1e-3 || !this.terrain) {
      this.bakeScale = desired;
      this.terrain = bakeTerrain(this.sim.stage, this.sim.paths, desired);
      this.propSprites = bakePropSprites(this.sim.stage, this.sim.paths, desired);
      this.decalCtx = ctx2d(this.terrain);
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
            this.addCasualty(e.x, e.y, e.faction, e.archetype, e.archetype === 'officer' ? 1.3 : 1.16);
            for (let i = 0; i < 3; i++) this.add('dust', e.x, e.y, r.range(-25, 25), r.range(-25, -5), 0.5, r.range(3, 5), PALETTE.parchmentDark);
          }
          break;
        case 'soldierDown':
          this.addCasualty(e.x, e.y, this.sim.towerFaction, 'soldier', 1.16);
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
        case 'towerDestroyed':
          this.addDecal({ kind: 'crater', x: e.x, y: e.y + 4, r: 20, seed: r.next(), faction: 'axis' });
          for (let i = 0; i < 18; i++) this.add('debris', e.x, e.y - 10, r.range(-160, 160), r.range(-320, -120), r.range(0.7, 1.2), r.range(3, 6), r.chance(0.5) ? PALETTE.concrete : PALETTE.mudDark);
          this.burners.push({ x: e.x, y: e.y - 4, life: 6, acc: 0 });
          this.shake = Math.max(this.shake, 8);
          break;
        case 'checkpoint':
          for (let i = 0; i < 10; i++) this.add('spark', e.x, e.y - 20, r.range(-90, 90), r.range(-160, -40), 0.5, 2, PALETTE.amber);
          break;
        case 'deploy':
          for (let i = 0; i < 6; i++) this.add('dust', e.x + r.range(-14, 14), e.y + r.range(-6, 6), r.range(-20, 20), r.range(-20, -5), 0.7, r.range(4, 6), PALETTE.sand);
          break;
        case 'strafeStart':
          this.flyovers.push({ from: e.from, to: e.to, duration: e.duration, t: 0 });
          break;
        case 'flame': {
          // Gout of fire along the cone.
          for (let i = 0; i < 5; i++) {
            const a = e.angle + r.range(-e.cone, e.cone) * 0.8;
            const sp = e.range * r.range(1.6, 2.4);
            this.add('flash', e.x + Math.cos(a) * 18, e.y + Math.sin(a) * 10, Math.cos(a) * sp, Math.sin(a) * sp * 0.62, r.range(0.25, 0.4), r.range(5, 9), i % 2 ? PALETTE.amber : '#FF7A1A', r.range(0, 6));
          }
          if (r.chance(0.4)) this.add('smoke', e.x + Math.cos(e.angle) * e.range * 0.8, e.y + Math.sin(e.angle) * e.range * 0.5, 0, -20, 1, 6, '#3A3733');
          break;
        }
        case 'mine':
          this.addText(e.x, e.y - 50, 'KA-THUNK!', PALETTE.amber, true);
          for (let i = 0; i < 8; i++) this.add('debris', e.x, e.y, r.range(-80, 80), r.range(-300, -150), 0.9, r.range(2.5, 4), PALETTE.mudDark);
          break;
        case 'smoke':
          for (let i = 0; i < 10; i++) this.add('smoke', e.x + r.range(-e.radius, e.radius) * 0.7, e.y + r.range(-e.radius, e.radius) * 0.4, r.range(-10, 10), r.range(-12, -2), r.range(2.5, 4), r.range(10, 16), '#C9C4B6');
          break;
        case 'branch':
          this.addText(e.x, e.y - 58, e.name.toUpperCase(), PALETTE.amber, true);
          for (let i = 0; i < 14; i++) this.add('spark', e.x, e.y - 10, r.range(-120, 120), r.range(-200, -60), 0.6, 2, PALETTE.amber);
          break;
        case 'skill':
          this.addText(e.x, e.y - 52, `${e.name} ${'I'.repeat(e.rank)}`, PALETTE.parchment, false);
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
    } else if (e.kind === 'sniper') {
      this.add('flash', e.x, e.y, 0, 0, 0.06, 5, PALETTE.amber, e.angle);
      const p = this.add('tracer', e.x, e.y, 0, 0, 0.12, 1, '#FFF3D6');
      if (p) {
        p.x2 = e.tx;
        p.y2 = e.ty;
      }
    } else if (e.kind === 'rocket' || e.kind === 'nebel' || e.kind === 'bazooka') {
      this.add('flash', e.x, e.y, 0, 0, 0.08, 7, PALETTE.amber, e.angle);
      const back = e.angle + Math.PI;
      for (let i = 0; i < 2; i++) this.add('smoke', e.x + Math.cos(back) * 10, e.y + Math.sin(back) * 6, Math.cos(back) * 30 + r.range(-10, 10), r.range(-20, -5), 1, r.range(4, 7), '#B8B2A4');
    } else if (e.kind === 'tankgun') {
      this.add('flash', e.x, e.y, 0, 0, 0.12, 14, PALETTE.amber, e.angle);
      for (let i = 0; i < 3; i++) this.add('smoke', e.x, e.y, Math.cos(e.angle) * 25 + r.range(-15, 15), r.range(-25, -5), 0.8, r.range(5, 7), PALETTE.parchmentDark);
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

  /**
   * Floating comic callout. Always near-horizontal (≤ ±6°), fans out from
   * nearby callouts instead of stacking, lives 0.65s, capped per cluster.
   */
  private addText(x: number, y: number, text: string, color: string, big: boolean): void {
    let near = 0;
    for (const q of this.particles) {
      if (q.kind !== 'text' || q.max - q.life > 0.35) continue;
      if (Math.abs(q.x - x) < 56 && Math.abs(q.y - y) < 40) near++;
    }
    if (near >= (big ? 4 : 3)) return; // cluster cap
    const side = near % 2 === 0 ? 1 : -1;
    const ox = near === 0 ? 0 : side * 16 * Math.ceil(near / 2);
    const oy = -15 * near;
    const tilt = this.rng.range(-0.1, 0.1);
    const p = this.add('text', x + ox, y + oy, ox * 0.6, -70, 0.65, big ? 20 : 15, color, tilt);
    if (p) {
      p.vr = 0;
      p.text = text;
      p.big = big;
    }
  }

  /** Attack-mode squads advance firing at any fortification in range. */
  private engaging(e: EnemyState): boolean {
    const sim = this.sim;
    if (sim.mode !== 'attack') return false;
    const prof = ASSAULT[e.archetype];
    if (!prof) return false;
    const r = prof.range + 24;
    for (const t of sim.towers) {
      const dx = t.pos.x - e.pos.x;
      const dy = t.pos.y - e.pos.y;
      if (dx * dx + dy * dy < r * r) return true;
    }
    return false;
  }

  private addCasualty(x: number, y: number, faction: FactionId, role: InfantryRole, scale: number): void {
    this.casualties.push({ x, y, faction, role, facing: this.rng.chance(0.5) ? 1 : -1, t: 0, scale });
    if (this.casualties.length > 60) this.casualties.shift();
  }

  private drawCasualty(c: { x: number; y: number; faction: FactionId; role: InfantryRole; facing: 1 | -1; t: number; scale: number }): void {
    const { ctx } = this;
    const k = Math.min(1, c.t / 0.35);
    const fall = 1 - (1 - k) * (1 - k);
    const alpha = c.t < 3.6 ? 1 : Math.max(0, 1 - (c.t - 3.6) / 2.2);
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (fall >= 1) {
      // Dropped rifle lying beside the body.
      ctx.beginPath();
      ctx.moveTo(c.x + c.facing * 3, c.y + 3.5);
      ctx.lineTo(c.x + c.facing * 15, c.y + 1.5);
      inkStroke(ctx, 2.6);
      ctx.beginPath();
      ctx.moveTo(c.x + c.facing * 3, c.y + 3.5);
      ctx.lineTo(c.x + c.facing * 15, c.y + 1.5);
      inkStroke(ctx, 1.3, '#7A5230');
    }
    drawInfantry(ctx, c.x, c.y, {
      faction: c.faction,
      role: c.role,
      facing: c.facing,
      anim: 0,
      moving: false,
      attacking: false,
      flash: c.t < 0.14,
      flashTone: 'crimson',
      fall,
      scale: c.scale,
    });
    ctx.restore();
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
        // Scorch in stepped bands: cross-hatched halo, ink core (no gradients).
        ellipse(ctx, 0, 0, d.r, d.r * 0.62);
        ctx.save();
        ctx.globalAlpha = 0.45;
        ctx.fillStyle = hatch(ctx, INK, 3, 1, true);
        ctx.fill();
        ctx.restore();
        ellipse(ctx, 0, 0, d.r * 0.6, d.r * 0.37);
        ctx.fillStyle = rgba(INK, 0.38);
        ctx.fill();
        ellipse(ctx, 0, 0, d.r * 0.3, d.r * 0.19);
        ctx.fillStyle = rgba(INK, 0.3);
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
        ellipse(ctx, 0, 0, 38, 22);
        ctx.save();
        ctx.globalAlpha = 0.5;
        ctx.fillStyle = hatch(ctx, INK, 3, 1, true);
        ctx.fill();
        ctx.restore();
        ellipse(ctx, 0, 0, 24, 13);
        ctx.fillStyle = rgba(INK, 0.4);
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

  /** Dev-only per-phase timings (ms, exponentially smoothed). */
  readonly prof: Record<string, number> = {};
  private mark(name: string, t0: number): number {
    const now = performance.now();
    this.prof[name] = (this.prof[name] ?? 0) * 0.9 + (now - t0) * 0.1;
    return now;
  }

  /** Tall props (buildings, trees, wrecks, teeth, poles…) sorted with units. */
  private propSprites: PropSprite[] = [];

  render(ui: RenderUi, realDt: number): void {
    const { ctx, layout: L, sim } = this;
    let t0 = performance.now();
    INFANTRY_CACHE.on = true;
    // Line boil: outlines re-drawn on 3 frames cycling at ~8 fps.
    HAND.boil = HAND.boilOn ? Math.floor(this.time * 8) % 3 : 0;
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

    if (this.terrain) {
      const ox = (L.offX + sx * L.scale) * dpr + BLEED.x * this.bakeScale;
      const oy = (L.offY + sy * L.scale) * dpr + BLEED.y * this.bakeScale;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (Math.abs(this.bakeScale - k) < 1e-3) {
        // Copy only the visible window, pixel-aligned.
        const sxp = Math.max(0, Math.round(-ox));
        const syp = Math.max(0, Math.round(-oy));
        const w = Math.min(this.terrain.width - sxp, this.canvas.width);
        const h = Math.min(this.terrain.height - syp, this.canvas.height);
        if (w > 0 && h > 0) ctx.drawImage(this.terrain, sxp, syp, w, h, Math.max(0, Math.round(ox)), Math.max(0, Math.round(oy)), w, h);
      } else {
        ctx.drawImage(this.terrain, ox, oy, BLEED.w * k, BLEED.h * k);
      }
      ctx.setTransform(k, 0, 0, k, (L.offX + sx * L.scale) * dpr, (L.offY + sy * L.scale) * dpr);
    }
    t0 = this.mark('terrain', t0);

    // Pass 4 (ground level, under everything upright): smoke bases, wire and
    // mines, stencil arrows, pad markers and range rings.
    // Pass 5: one Y-sorted list by foot line — tall props, towers, flags,
    // signs, hero, units and casualties.
    type Drawable = { y: number; draw: () => void };
    const list: Drawable[] = [];
    const defer = (y: number, draw: () => void) => list.push({ y, draw });
    this.drawBurnerSmokeBase();
    this.drawHazards();
    if (sim.mode === 'attack') this.drawObjectives(ui, defer);
    else this.drawGoalMarkers(defer);
    this.drawPadsAndRanges(ui);
    this.drawHeroGround(ui);

    for (const sp of this.propSprites) {
      if (sp.w > 0) list.push({ y: sp.foot, draw: () => ctx.drawImage(sp.img, sp.x, sp.y, sp.w, sp.h) });
    }
    for (const t of sim.towers) {
      // Vehicle towers sit side-on, facing the nearest road lane.
      if (!TOWER_FACE.has(t.id)) {
        const road = sim.nearestRoad(t.pos);
        TOWER_FACE.set(t.id, road.x >= t.pos.x ? 1 : -1);
      }
      list.push({ y: t.pos.y, draw: () => drawTower(ctx, t, this.time) });
    }
    for (const e of sim.enemies) list.push({ y: e.pos.y, draw: () => this.drawEnemy(e) });
    for (const s of sim.soldiers) if (s.state !== 'dead') list.push({ y: s.pos.y, draw: () => this.drawSoldier(s) });
    const hero = sim.hero;
    if (hero?.alive) {
      list.push({
        y: hero.pos.y,
        draw: () => {
          const fade = hero.def.camo && hero.camoTimer <= 0 && !hero.moving;
          if (fade) ctx.globalAlpha = 0.74;
          drawHero(ctx, hero, this.time);
          ctx.globalAlpha = 1;
        },
      });
    }
    for (const c of this.casualties) list.push({ y: c.y - 0.5, draw: () => this.drawCasualty(c) });
    list.sort((a, b) => a.y - b.y);
    for (const d of list) d.draw();
    t0 = this.mark('entities', t0);

    this.drawProjectiles();
    this.drawParticles(false);
    this.drawHealthBars();
    this.drawParticles(true);
    this.drawTargeting(ui);
    this.drawFlyovers();
    if (sim.stage.theme === 'winter') this.drawSnowfall();
    t0 = this.mark('fx', t0);

    // Dim the non-playable bleed so the field edge reads clearly.
    ctx.fillStyle = rgba(INK, 0.28);
    ctx.fillRect(BLEED.x, BLEED.y, BLEED.w, -BLEED.y);
    ctx.fillRect(BLEED.x, LOGICAL_H, BLEED.w, BLEED.h + BLEED.y - LOGICAL_H);
    ctx.fillRect(BLEED.x, 0, -BLEED.x, LOGICAL_H);
    ctx.fillRect(LOGICAL_W, 0, BLEED.w + BLEED.x - LOGICAL_W, LOGICAL_H);

    // Screen-space: paper grain + vignette.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawPaper();
    this.mark("paper", t0);
    INFANTRY_CACHE.on = false;
    HAND.boil = 0;
  }

  private updateFx(dt: number): void {
    this.shake = Math.max(0, this.shake - dt * 18);
    for (const c of this.casualties) c.t += dt;
    if (this.casualties.length && this.casualties[0].t > 6) this.casualties = this.casualties.filter((c) => c.t <= 6);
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
          p.vy *= 1 - dt * 5;
          p.vx *= 1 - dt * 6;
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

  /** Hero selection ring, move order, death marker and ability aim circle. */
  private drawHeroGround(ui: RenderUi): void {
    const { ctx, sim } = this;
    const h = sim.hero;
    if (!h) return;
    const accent = FACTIONS[sim.faction].accent;

    if (!h.alive) {
      // Tombstone / medevac marker on the spot where the hero fell.
      const x = h.pos.x;
      const y = h.pos.y;
      ellipse(ctx, x, y + 1, 13, 4.6);
      ctx.fillStyle = CONTACT_SHADOW;
      ctx.fill();
      roundRect(ctx, x - 6, y - 14, 12, 15, 3.5);
      inkFill(ctx, '#8E8778', 1.6);
      ctx.beginPath();
      ctx.moveTo(x - 1.5, y - 10);
      ctx.lineTo(x + 1.5, y - 10);
      ctx.moveTo(x, y - 11.5);
      ctx.lineTo(x, y - 5);
      inkStroke(ctx, 1.4, rgba(INK, 0.8));
      // Helmet resting on the grave cross.
      ellipse(ctx, x + 7, y + 0.5, 5.2, 2.6);
      inkFill(ctx, PALETTE.slate, 1.1);
      inkText(ctx, `${Math.ceil(h.respawnTimer)}s`, x, y - 24, 13, PALETTE.amber);
      const spawn = sim.heroSpawnPoint();
      ctx.setLineDash([3, 4]);
      ellipse(ctx, spawn.x, spawn.y + 1, 20, 7.2);
      inkStroke(ctx, 1.4, rgba(PALETTE.heal, 0.7));
      ctx.setLineDash([]);
      inkText(ctx, 'MEDEVAC', spawn.x, spawn.y + 18, 10, PALETTE.heal);
      return;
    }

    if (ui.heroSelected) {
      const pulse = 0.7 + 0.3 * Math.sin(this.time * 5);
      ellipse(ctx, h.pos.x, h.pos.y + 1, 24, 9);
      ctx.fillStyle = rgba(accent, 0.14);
      ctx.fill();
      ctx.setLineDash([6, 4]);
      ctx.lineDashOffset = -this.time * 14;
      ellipse(ctx, h.pos.x, h.pos.y + 1, 24, 9);
      inkStroke(ctx, 3.4 * pulse);
      inkStroke(ctx, 1.7, PALETTE.amber);
      ctx.setLineDash([]);
      // Four corner ticks.
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        ctx.beginPath();
        ctx.moveTo(h.pos.x + Math.cos(a) * 22, h.pos.y + 1 + Math.sin(a) * 8);
        ctx.lineTo(h.pos.x + Math.cos(a) * 28, h.pos.y + 1 + Math.sin(a) * 11);
        inkStroke(ctx, 2, PALETTE.amber);
      }
    }

    if (h.move) {
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.moveTo(h.pos.x, h.pos.y);
      ctx.lineTo(h.move.x, h.move.y);
      inkStroke(ctx, 1.4, rgba(PALETTE.parchment, 0.55));
      ctx.setLineDash([]);
      ellipse(ctx, h.move.x, h.move.y, 9, 4.4);
      inkStroke(ctx, 1.8, rgba(PALETTE.parchment, 0.8));
      ctx.beginPath();
      ctx.moveTo(h.move.x - 4, h.move.y - 3);
      ctx.lineTo(h.move.x, h.move.y);
      ctx.lineTo(h.move.x + 4, h.move.y - 3);
      inkStroke(ctx, 1.6, PALETTE.parchment);
    }

    if (ui.heroTargeting && ui.pointer) {
      const p = ui.pointer;
      const range = heroAbilityRange(h.def.ability.kind);
      if (range > 0 && Number.isFinite(range)) {
        ctx.setLineDash([4, 7]);
        ctx.lineDashOffset = this.time * 10;
        ellipse(ctx, h.pos.x, h.pos.y + 1, range, range * 0.62);
        inkStroke(ctx, 1.2, rgba(PALETTE.parchment, 0.32));
        ctx.setLineDash([]);
      }
      const r = heroAbilityPower(h).radius;
      ellipse(ctx, p.x, p.y, r, r * 0.62);
      ctx.fillStyle = rgba(PALETTE.amber, 0.1);
      ctx.fill();
      ctx.setLineDash([9, 6]);
      ctx.lineDashOffset = -this.time * 20;
      ellipse(ctx, p.x, p.y, r, r * 0.62);
      inkStroke(ctx, 3.4);
      inkStroke(ctx, 1.8, PALETTE.amber);
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(p.x - 12, p.y);
      ctx.lineTo(p.x + 12, p.y);
      ctx.moveTo(p.x, p.y - 8);
      ctx.lineTo(p.x, p.y + 8);
      inkStroke(ctx, 2.2, PALETTE.amber);
    }
  }

  private drawPadsAndRanges(ui: RenderUi): void {
    const { ctx, sim } = this;
    const accent = FACTIONS[sim.faction].accent;
    sim.stage.pads.forEach((p, i) => {
      if (sim.mode === 'defend' && sim.padTower[i] === -1) drawPadMarker(ctx, p.x, p.y, this.time + i * 0.7, ui.selectedPad === i, accent);
    });

    // Range ring: selected tower or build preview.
    let ring: { at: Vec2; r: number; barracks: boolean } | null = null;
    const sel = ui.selectedTowerId >= 0 ? sim.towerById(ui.selectedTowerId) : undefined;
    if (sel) ring = { at: sel.pos, r: towerRange(sel), barracks: sel.def.archetype === 'barracks' };
    else if (ui.selectedPad >= 0 && ui.previewArchetype) {
      const def = towersFor(sim.faction).find((t) => t.archetype === ui.previewArchetype)!;
      ring = { at: sim.stage.pads[ui.selectedPad], r: def.tiers[0].range, barracks: def.archetype === 'barracks' };
    }
    const rallyT = ui.rallyTowerId >= 0 ? sim.towerById(ui.rallyTowerId) : undefined;
    if (rallyT) ring = { at: rallyT.pos, r: towerRange(rallyT), barracks: true };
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

  /** Attack mode: checkpoint flags, the exit objective and the hold flare. */
  private drawObjectives(ui: RenderUi, defer: (y: number, draw: () => void) => void): void {
    const { ctx, sim } = this;
    const cfg = sim.stage.attack;
    if (!cfg) return;
    // Painted stencil arrows on every exit road (any heading), and the two
    // route choices at the fork.
    for (const sign of this.exits) {
      const path = sim.paths[sign.lane];
      const d = path.nearest({ x: sign.roadX, y: sign.roadY }).d;
      for (let k = 1; k <= 2; k++) {
        const a = path.sample(Math.max(0, d - k * 70));
        stencilArrow(ctx, a.x, a.y, a.angle, PALETTE.parchment, 0.62, k * 7.3 + sign.lane, 1);
      }
    }
    if (cfg.fork) {
      sim.paths.slice(0, 2).forEach((path, i) => {
        const n = path.nearest(cfg.fork!);
        const s = path.sample(n.d + 58);
        const on = sim.route === i;
        const pulse = on ? 0.78 + Math.sin(this.time * 5) * 0.14 : 0.42;
        stencilArrow(ctx, s.x, s.y, s.angle, on ? '#FFB020' : PALETTE.parchment, pulse, 31 + i * 5, 1.45);
      });
    }
    // Checkpoints: German pennant until captured, then the Allied flag.
    cfg.checkpoints.forEach((cp, i) => {
      const path = sim.paths[cp.path];
      const at = path.sample(cp.frac * path.length);
      const spot = cfg.flags?.[i] ?? { x: at.x - Math.sin(at.angle) * 30, y: at.y + Math.cos(at.angle) * 30 };
      const { x, y } = spot;
      const taken = sim.checkpointsHit.has(i);
      defer(y, () => {
        drawFlag(ctx, x, y, {
          h: 36,
          w: taken ? 22 : 26,
          d: taken ? 14 : 13,
          shape: taken ? 'flag' : 'pennant',
          color: taken ? PALETTE.steel : PALETTE.crimson,
          emblem: taken ? 'star' : 'cross',
          time: this.time,
          seed: i * 3.1,
          bags: true,
        });
        if (!taken) inkText(ctx, `+${cp.bonus}`, x + 6, y - 46, 13, PALETTE.amber);
      });
    });
    // Exit objectives: a canvas field sign staked beside each exit road.
    for (const sign of this.exits) defer(sign.y, () => this.drawFieldSign(sign.x, sign.y, 'OBJECTIVE'));
    // Hold flare.
    if (sim.flare) {
      const { x, y } = sim.flare.pos;
      const g = 10 + Math.sin(this.time * 14) * 3;
      circle(ctx, x, y - 4, g + 8);
      ctx.fillStyle = rgba(PALETTE.crimson, 0.18);
      ctx.fill();
      ellipse(ctx, x + 1, y + 0.6, 5, 2);
      ctx.fillStyle = CONTACT_SHADOW;
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x - 2, y);
      ctx.lineTo(x + 1, y - 12);
      inkStroke(ctx, 4.5);
      inkStroke(ctx, 2.5, PALETTE.crimson);
      ctx.beginPath();
      ctx.moveTo(x - 2.4, y - 1);
      ctx.lineTo(x + 0.4, y - 11);
      inkStroke(ctx, 0.8, rgba('#FFD2C8', 0.7));
      circle(ctx, x + 1, y - 13, 3.5);
      ctx.fillStyle = '#FFF3D6';
      ctx.fill();
      if (this.rng.chance(0.3)) this.add('smoke', x + 1, y - 14, this.rng.range(-6, 6), -26, 1.6, 4, '#D9877E');
      inkText(ctx, 'HOLD', x, y - 34, 13, PALETTE.crimson);
    }
    if (ui.flareTargeting && ui.pointer) {
      const road = sim.nearestRoad(ui.pointer);
      const ok = road.dist <= 60;
      ellipse(ctx, road.x, road.y, 20, 11);
      ctx.setLineDash([5, 4]);
      inkStroke(ctx, 2.5, ok ? PALETTE.crimson : PALETTE.parchmentDark);
      ctx.setLineDash([]);
    }
  }

  /** A canvas tactical sign on two timber stakes: frayed hem, grommets, stencil lettering. */
  /**
   * Light falling snow for winter maps. Stateless (positions are a function of
   * time), 90 flakes in three depth layers: far flakes are small soft dots,
   * near flakes get a 1 px ink rim so they read against lit snow.
   */
  private drawSnowfall(): void {
    const { ctx } = this;
    const t = this.time;
    ctx.save();
    for (let i = 0; i < 90; i++) {
      const layer = i % 3;
      const speed = 18 + layer * 14;
      const r = 0.9 + layer * 0.7;
      const sx = (i * 137.5) % 1340;
      const sy = (i * 71.3) % 780;
      const y = ((sy + t * speed) % 780) - 30;
      const x = ((sx + Math.sin(t * 0.7 + i) * (6 + layer * 4) + t * (4 + layer * 3)) % 1340) - 30;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = layer === 0 ? 'rgba(238, 242, 243, 0.55)' : '#F4F7F8';
      ctx.fill();
      if (layer === 2) {
        ctx.lineWidth = 0.8;
        ctx.strokeStyle = 'rgba(20, 20, 19, 0.55)';
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /** Defend mode: the Axis rear line at every exit the Allies are driving for. */
  private drawGoalMarkers(defer: (y: number, draw: () => void) => void): void {
    for (const sign of this.exits) defer(sign.y, () => this.drawFieldSign(sign.x, sign.y, 'HQ'));
  }

  /** Exit signs for the current stage (one per distinct exit road), cached. */
  private exitCache: { id: string; signs: ExitSign[] } | null = null;
  private get exits(): ExitSign[] {
    if (!this.exitCache || this.exitCache.id !== this.sim.stage.id) this.exitCache = { id: this.sim.stage.id, signs: exitSigns(this.sim.stage) };
    return this.exitCache.signs;
  }

  private drawFieldSign(x: number, y: number, text: string): void {
    const { ctx } = this;
    const W = 92;
    const H = 24;
    const top = y - 46;
    const sway = Math.sin(this.time * 2.2) * 1.2;
    // Pass 1: grounding — contact shadows and long stake shadows.
    for (const px of [x - W / 2 - 2, x + W / 2 + 2]) {
      ctx.beginPath();
      ctx.moveTo(px + 1, y + 0.5);
      ctx.lineTo(px + 26, y + 10);
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.strokeStyle = CONTACT_SHADOW;
      ctx.stroke();
      ellipse(ctx, px + 1, y + 1, 6, 2.4);
      ctx.fillStyle = CONTACT_SHADOW;
      ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(x - W / 2 + 26, y + 10);
    ctx.lineTo(x + W / 2 + 26, y + 10);
    ctx.lineTo(x + W / 2 + 20, y + 5);
    ctx.lineTo(x - W / 2 + 20, y + 5);
    ctx.closePath();
    ctx.fillStyle = rgba('#141413', 0.16);
    ctx.fill();
    // Timber stakes with pointed, lit tops.
    for (const px of [x - W / 2 - 2, x + W / 2 + 2]) {
      ctx.beginPath();
      ctx.moveTo(px - 2.6, y);
      ctx.lineTo(px - 2.6, top - 4);
      ctx.lineTo(px, top - 8);
      ctx.lineTo(px + 2.6, top - 4);
      ctx.lineTo(px + 2.6, y);
      ctx.closePath();
      inkFill(ctx, '#6A4E36', 2);
      ctx.fillStyle = '#4A3626';
      ctx.fillRect(px + 0.4, top - 4, 2, y - top + 4);
      ctx.beginPath();
      ctx.moveTo(px - 1.6, top - 3);
      ctx.lineTo(px - 1.6, y - 2);
      inkStroke(ctx, 0.8, rgba('#C9A877', 0.8));
      for (const gy of [top + 10, top + 28]) {
        ctx.beginPath();
        ctx.moveTo(px - 2.6, gy);
        ctx.quadraticCurveTo(px, gy + 1.5, px + 2.6, gy - 0.5);
        inkStroke(ctx, 0.7, rgba(INK, 0.6));
      }
    }
    // The canvas: sagging top, frayed bottom hem, rippling in the wind.
    const n = 12;
    const T: Vec2[] = [];
    const B: Vec2[] = [];
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const xx = x - W / 2 + 1 + u * (W - 2);
      const sag = Math.sin(u * Math.PI) * 2.6;
      const rip = Math.sin(this.time * 3 + u * 6) * 0.8 * Math.sin(u * Math.PI);
      T.push({ x: xx, y: top + sag + rip });
      B.push({ x: xx + sway * Math.sin(u * Math.PI), y: top + H + sag * 1.4 + rip + (i % 2 ? 1.6 : -0.4) });
    }
    const cloth = () => {
      ctx.beginPath();
      T.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      for (let i = n; i >= 0; i--) ctx.lineTo(B[i].x, B[i].y);
      ctx.closePath();
    };
    cloth();
    ctx.fillStyle = '#D9CBA3';
    ctx.fill();
    ctx.save();
    cloth();
    ctx.clip();
    // Two tone planes: sunlit upper canvas, shaded sagging belly.
    ctx.fillStyle = '#BCAC86';
    ctx.fillRect(x - W / 2, top + H * 0.62, W, H);
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = hatch(ctx, INK, 3, 0.8);
    ctx.fillRect(x - W / 2, top + H * 0.72, W, H);
    ctx.globalAlpha = 1;
    // Weather stains.
    for (let i = 0; i < 5; i++) {
      ellipse(ctx, x - W / 2 + 8 + i * 19 + hn(i, 3, 61) * 4, top + 6 + hn(i, 5, 62) * 6, 5, 2.4);
      ctx.fillStyle = rgba('#8A7550', 0.22);
      ctx.fill();
    }
    // Stencil lettering in olive-drab paint, with stencil bridges.
    ctx.font = `bold 16px Impact, "Arial Black", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#2B3620';
    ctx.save();
    ctx.translate(x, top + H / 2 + 1);
    ctx.rotate(-0.02);
    ctx.fillText(text, 0, 0);
    ctx.strokeStyle = '#D0C29A';
    ctx.lineWidth = 0.9;
    const tw = ctx.measureText(text).width;
    for (let i = 0; i < text.length; i++) {
      const bx = -tw / 2 + ((i + 0.5) / text.length) * tw;
      ctx.beginPath();
      ctx.moveTo(bx, -1.5);
      ctx.lineTo(bx, 1.5);
      ctx.stroke();
    }
    ctx.restore();
    // Fold creases (1 px ink).
    for (const f of [0.27, 0.63, 0.86]) {
      const i = Math.round(f * n);
      ctx.beginPath();
      ctx.moveTo(T[i].x, T[i].y + 1);
      ctx.quadraticCurveTo(T[i].x - 1.5, (T[i].y + B[i].y) / 2, B[i].x, B[i].y - 1);
      ctx.lineWidth = 0.8;
      ctx.strokeStyle = rgba(INK, 0.4);
      ctx.stroke();
    }
    ctx.restore();
    // Stitched hem along the top.
    ctx.setLineDash([1.6, 1.8]);
    ctx.beginPath();
    T.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y + 2.2) : ctx.moveTo(p.x, p.y + 2.2)));
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = rgba(INK, 0.55);
    ctx.stroke();
    ctx.setLineDash([]);
    // Outer 2 px ink contour, then frayed threads off the hem.
    cloth();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke();
    for (let i = 1; i < n; i += 2) {
      ctx.beginPath();
      ctx.moveTo(B[i].x, B[i].y);
      ctx.lineTo(B[i].x + hn(i, 9, 63) * 1.5, B[i].y + 2.5 + hn(i, 8, 64) * 1.2);
      ctx.lineWidth = 0.8;
      ctx.strokeStyle = rgba(INK, 0.8);
      ctx.stroke();
    }
    // Corner grommets with rope ties to the stakes.
    for (const [g, px] of [[T[0], x - W / 2 - 2], [T[n], x + W / 2 + 2], [B[0], x - W / 2 - 2], [B[n], x + W / 2 + 2]] as const) {
      ctx.beginPath();
      ctx.moveTo(g.x + (px < x ? 2.5 : -2.5), g.y + (g === T[0] || g === T[n] ? 2.5 : -2.5));
      ctx.lineTo(px, g.y + (g === T[0] || g === T[n] ? 2 : -2));
      inkStroke(ctx, 1.1, '#B8A77E');
      circle(ctx, g.x + (px < x ? 2.5 : -2.5), g.y + (g === T[0] || g === T[n] ? 2.5 : -2.5), 1.6);
      inkFill(ctx, BRASS_RING, 0.9);
    }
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
    drawFlag(ctx, x, y, {
      h: 28,
      w: 16,
      d: 11,
      shape: 'flag',
      color: FACTIONS[this.sim.faction].accent,
      emblem: this.sim.faction === 'allied' ? 'star' : 'cross',
      time: this.time,
      seed: 5,
    });
  }

  private drawEnemy(e: EnemyState): void {
    const { ctx, sim } = this;
    const flash = e.flash > 0;
    const st = e.status;
    if (e.def.armorClass !== 'infantry') {
      let g = this.gunTimers.get(e.id);
      if (!g) {
        g = { f: e.fireTimer, a: e.abilityTimer, at: -9 };
        this.gunTimers.set(e.id, g);
      }
      if (e.fireTimer - g.f > 0.4 || (e.abilityTimer - g.a > 0.6 && e.abilityTimer > 0.6)) g.at = this.time;
      g.f = e.fireTimer;
      g.a = e.abilityTimer;
      const recoil = Math.max(0, 1 - (this.time - g.at) / 0.2);
      const v = { faction: sim.enemyFaction, heading: e.heading, tread: -e.dist * 0.9, flash, seed: e.id, recoil };
      switch (e.archetype) {
        case 'tank':
          drawTank(ctx, e.pos.x, e.pos.y, v);
          break;
        case 'halftrack':
          drawHalftrack(ctx, e.pos.x, e.pos.y, v);
          break;
        case 'recon':
          drawRecon(ctx, e.pos.x, e.pos.y, v);
          break;
        case 'rocket':
        case 'heavy':
        case 'boss':
          drawArmor(ctx, e.pos.x, e.pos.y, v, e.archetype);
          break;
        default:
          drawTank(ctx, e.pos.x, e.pos.y, v);
      }
      // Exhaust (rate-limited for perf).
      if (this.rng.chance(e.archetype === 'boss' ? 0.2 : 0.07)) {
        this.add('smoke', e.pos.x - Math.cos(e.heading) * e.def.radius, e.pos.y - 6 - Math.sin(e.heading) * e.def.radius * 0.7, this.rng.range(-5, 5), -18, 0.9, 3.5, '#6F6A60');
      }
      if (st.smoke > 0 && this.rng.chance(0.5)) {
        this.add('smoke', e.pos.x + this.rng.range(-50, 50), e.pos.y + this.rng.range(-30, 20), this.rng.range(-8, 8), -6, 1.6, this.rng.range(10, 16), '#9A958A');
      }
      if (st.burn > 0 && this.rng.chance(0.3)) this.add('flash', e.pos.x + this.rng.range(-12, 12), e.pos.y - 8, 0, -16, 0.15, 5, PALETTE.amber, this.rng.range(0, 6));
      return;
    }
    let facing: 1 | -1 = Math.cos(e.heading) >= 0 ? 1 : -1;
    const blocked = e.blockerId >= 0;
    if (blocked) {
      const s = sim.soldiers.find((x) => x.id === e.blockerId);
      if (s) facing = s.pos.x >= e.pos.x ? 1 : -1;
    }
    let y = e.pos.y;
    if (e.dropTimer > 0) {
      const h = e.dropTimer / 1.4;
      drawParachute(ctx, e.pos.x, e.pos.y, h, sim.enemyFaction);
      y -= h * 120;
    }
    const stunned = st.stun > 0;
    drawInfantry(ctx, e.pos.x, y, {
      faction: sim.enemyFaction,
      role: e.archetype,
      facing,
      anim: blocked ? this.time * 7 + e.id : e.anim,
      moving: !blocked && !stunned && e.dropTimer <= 0,
      attacking: blocked || this.engaging(e),
      flash,
      flashTone: e.flash > 0.06 ? 'white' : 'crimson',
      scale: e.archetype === 'officer' ? 1.3 : e.archetype === 'scout' ? 1.08 : 1.16,
      friendly: sim.mode === 'attack',
    });
    if (e.def.heal) {
      const pulse = (this.time * 0.8 + e.id * 0.3) % 1;
      ellipse(ctx, e.pos.x, e.pos.y, e.def.heal.radius * pulse, e.def.heal.radius * pulse * 0.6);
      inkStroke(ctx, 1.2, rgba(PALETTE.heal, 0.35 * (1 - pulse)));
    }
    if (e.def.traits.aura) {
      ellipse(ctx, e.pos.x, e.pos.y, e.def.traits.aura.radius, e.def.traits.aura.radius * 0.6);
      ctx.setLineDash([4, 6]);
      inkStroke(ctx, 1.2, rgba(PALETTE.crimson, 0.35));
      ctx.setLineDash([]);
    }
    if (st.burn > 0 && this.rng.chance(0.25)) this.add('flash', e.pos.x + this.rng.range(-4, 4), e.pos.y - 14, 0, -24, 0.14, 4, PALETTE.amber, this.rng.range(0, 6));
  }

  /** Comic status glyphs above an enemy: burn, mark, suppression, heal, stun, buff. */
  private drawStatusIcons(e: EnemyState): void {
    const { ctx } = this;
    const st = e.status;
    const icons: ((x: number, y: number) => void)[] = [];
    if (st.burn > 0)
      icons.push((x, y) => {
        ctx.beginPath();
        ctx.moveTo(x, y - 6);
        ctx.quadraticCurveTo(x + 5, y - 1, x + 3, y + 3);
        ctx.quadraticCurveTo(x, y + 5, x - 3, y + 3);
        ctx.quadraticCurveTo(x - 5, y - 1, x, y - 6);
        inkFill(ctx, '#FF7A1A', 1.4);
        circle(ctx, x, y + 1.5, 1.6);
        ctx.fillStyle = PALETTE.amber;
        ctx.fill();
      });
    if (st.mark > 0)
      icons.push((x, y) => {
        circle(ctx, x, y, 4.5);
        inkStroke(ctx, 3.4);
        inkStroke(ctx, 1.6, '#5AB0FF');
        ctx.beginPath();
        ctx.moveTo(x - 7, y);
        ctx.lineTo(x + 7, y);
        ctx.moveTo(x, y - 7);
        ctx.lineTo(x, y + 7);
        inkStroke(ctx, 1.3, '#5AB0FF');
      });
    if (st.suppress > 0.04)
      icons.push((x, y) => {
        const n = st.suppress > 0.3 ? 3 : st.suppress > 0.15 ? 2 : 1;
        for (let i = 0; i < n; i++) {
          ctx.beginPath();
          ctx.moveTo(x - 4, y - 4 + i * 3.5);
          ctx.lineTo(x, y - 1 + i * 3.5);
          ctx.lineTo(x + 4, y - 4 + i * 3.5);
          inkStroke(ctx, 3.4);
          inkStroke(ctx, 1.6, PALETTE.steel);
        }
      });
    if (st.healed < 0.8)
      icons.push((x, y) => {
        const pz = 1 + 0.25 * Math.sin(this.time * 14);
        ctx.fillStyle = INK;
        ctx.fillRect(x - 4.5 * pz, y - 1.8 * pz, 9 * pz, 3.6 * pz);
        ctx.fillRect(x - 1.8 * pz, y - 4.5 * pz, 3.6 * pz, 9 * pz);
        ctx.fillStyle = PALETTE.heal;
        ctx.fillRect(x - 3.4 * pz, y - 0.9 * pz, 6.8 * pz, 1.8 * pz);
        ctx.fillRect(x - 0.9 * pz, y - 3.4 * pz, 1.8 * pz, 6.8 * pz);
      });
    if (st.stun > 0)
      icons.push((x, y) => {
        for (let i = 0; i < 3; i++) {
          const a = this.time * 6 + (i * Math.PI * 2) / 3;
          circle(ctx, x + Math.cos(a) * 6, y + Math.sin(a) * 2.5, 1.6);
          inkFill(ctx, PALETTE.amber, 0.8);
        }
      });
    if (st.buffed && e.archetype !== 'officer')
      icons.push((x, y) => {
        ctx.beginPath();
        ctx.moveTo(x - 4, y + 3);
        ctx.lineTo(x, y - 2);
        ctx.lineTo(x + 4, y + 3);
        inkStroke(ctx, 3.4);
        inkStroke(ctx, 1.6, PALETTE.crimson);
      });
    if (!icons.length) return;
    const top = e.pos.y - (e.def.armorClass === 'infantry' ? 47 : e.def.radius * 1.6 + 18) - (e.dropTimer > 0 ? 999 : 0);
    if (top < -500) return;
    const start = e.pos.x - ((icons.length - 1) * 12) / 2;
    icons.forEach((draw, i) => draw(start + i * 12, top));
  }

  private soldierRole(s: SoldierUnit): InfantryRole {
    if (s.towerId < 0) return 'elite';
    const t = this.sim.towerById(s.towerId);
    switch (t ? branchOf(t) : null) {
      case 'rangers':
        return 'ranger';
      case 'engineers':
        return 'engineer';
      case 'sturm':
        return 'sturm';
      case 'sspioneer':
        return 'pioneer';
      default:
        return 'soldier';
    }
  }

  private drawSoldier(s: SoldierUnit): void {
    const { ctx, sim } = this;
    const reinforcement = s.towerId < 0;
    let y = s.pos.y;
    if (s.state === 'dropping') {
      const h = Math.max(0, s.dropTimer / 0.9);
      if (sim.towerFaction === 'allied') {
        drawParachute(ctx, s.pos.x, s.pos.y, h, sim.towerFaction);
        y = s.pos.y - h * 120;
      } else {
        ctx.save();
        ctx.globalAlpha = 1 - h;
        drawInfantry(ctx, s.pos.x - h * 30, y, { faction: sim.towerFaction, role: 'elite', facing: 1, anim: this.time * 9, moving: true, attacking: false, flash: false, friendly: sim.mode === 'defend', scale: 1.16 });
        ctx.restore();
        return;
      }
    }
    if (reinforcement && s.lifetime < 3 && Math.floor(this.time * 8) % 2 === 0) ctx.globalAlpha = 0.55;
    if (sim.isCamouflaged(s)) ctx.globalAlpha = 0.55;
    if (s.evasion > 0 && this.rng.chance(0.04)) this.add('smoke', s.pos.x + this.rng.range(-10, 10), s.pos.y - 6, 0, -8, 1.2, 6, '#A8A397');
    drawInfantry(ctx, s.pos.x, y, {
      faction: sim.towerFaction,
      role: this.soldierRole(s),
      facing: s.facing,
      anim: s.state === 'fighting' ? this.time * 7 + s.id : s.anim,
      moving: s.state === 'moving',
      attacking: s.state === 'fighting',
      flash: s.flash > 0,
      flashTone: s.flash > 0.06 ? 'white' : 'crimson',
      friendly: sim.mode === 'defend',
      scale: 1.16,
    });
    ctx.globalAlpha = 1;
  }

  private drawHazards(): void {
    const { ctx, sim } = this;
    for (const h of sim.hazards) {
      const { x, y } = h.pos;
      switch (h.kind) {
        case 'mine': {
          ellipse(ctx, x, y, 7, 3.5);
          inkFill(ctx, PALETTE.mudDark, 1.4);
          ellipse(ctx, x, y - 1, 4, 2);
          inkFill(ctx, h.arm > 0 ? PALETTE.slate : '#5E6640', 1.2);
          if (Math.floor(this.time * 2 + h.id) % 3 === 0) {
            circle(ctx, x, y - 1.5, 1);
            ctx.fillStyle = PALETTE.crimson;
            ctx.fill();
          }
          break;
        }
        case 'wire': {
          ellipse(ctx, x, y, h.radius, h.radius * 0.55);
          ctx.fillStyle = rgba(INK, 0.12);
          ctx.fill();
          ctx.strokeStyle = INK;
          ctx.lineWidth = 1.1;
          for (let i = 0; i < 18; i++) {
            const a = (i / 18) * Math.PI * 2;
            ctx.beginPath();
            ctx.ellipse(x + Math.cos(a) * h.radius * 0.85, y + Math.sin(a) * h.radius * 0.47, 4.5, 6, a, 0, Math.PI * 2);
            ctx.stroke();
          }
          break;
        }
        case 'fire': {
          const k = Math.min(1, h.life / 1.2);
          ellipse(ctx, x, y, h.radius, h.radius * 0.55);
          ctx.fillStyle = rgba('#FF7A1A', 0.22 * k);
          ctx.fill();
          for (let i = 0; i < 7; i++) {
            const a = (i / 7) * Math.PI * 2 + h.id;
            const r = h.radius * (0.25 + 0.55 * ((i * 37) % 10) / 10);
            const fx = x + Math.cos(a) * r;
            const fy = y + Math.sin(a) * r * 0.55;
            const fl = 5 + 3 * Math.sin(this.time * 12 + i);
            ctx.globalAlpha = k;
            ctx.beginPath();
            ctx.moveTo(fx - 3, fy);
            ctx.quadraticCurveTo(fx, fy - fl * 2.4, fx + 3, fy);
            inkFill(ctx, i % 2 ? PALETTE.amber : '#FF7A1A', 1);
          }
          ctx.globalAlpha = 1;
          break;
        }
        case 'smoke':
        case 'screen': {
          const k = Math.min(1, h.life / 1.2);
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2 + this.time * 0.3;
            ctx.globalAlpha = 0.45 * k;
            circle(ctx, x + Math.cos(a) * h.radius * 0.45, y + Math.sin(a) * h.radius * 0.25 - 6, h.radius * 0.42);
            inkFill(ctx, '#C9C4B6', 1.2);
          }
          ctx.globalAlpha = 1;
          break;
        }
      }
    }
  }

  private drawHealthBars(): void {
    const { ctx, sim } = this;
    // Slim 3px bars with a 1px ink border; hidden at full health.
    const bar = (x: number, y: number, w: number, frac: number, color: string, segments = 1) => {
      const x0 = Math.round(x - w / 2);
      const y0 = Math.round(y);
      ctx.fillStyle = INK;
      ctx.fillRect(x0 - 1, y0 - 1, w + 2, 5);
      ctx.fillStyle = 'rgba(230,222,200,0.55)';
      ctx.fillRect(x0, y0, w, 3);
      ctx.fillStyle = color;
      ctx.fillRect(x0, y0, w * Math.max(0, Math.min(1, frac)), 3);
      ctx.fillStyle = INK;
      for (let i = 1; i < segments; i++) ctx.fillRect(x0 + (w * i) / segments - 0.5, y0, 1, 3);
    };
    const unitColor = sim.mode === 'attack' ? FACTIONS[sim.faction].accent : PALETTE.crimson;
    for (const e of sim.enemies) {
      if (e.dropTimer > 0) continue;
      const bars = e.def.traits.bars ?? 1;
      if (e.hp >= e.maxHp) continue;
      if (bars > 1) {
        // Boss: one bar per segment, stacked.
        const per = e.maxHp / bars;
        for (let i = 0; i < bars; i++) {
          const frac = Math.max(0, Math.min(1, (e.hp - per * i) / per));
          bar(e.pos.x, e.pos.y - e.def.radius * 1.6 - 14 - i * 6, 60, frac, i === bars - 1 ? unitColor : PALETTE.amber);
        }
        continue;
      }
      const vehicle = e.def.armorClass !== 'infantry';
      const w = e.def.armorClass === 'heavy' ? 44 : vehicle ? 34 : 18;
      bar(e.pos.x, e.pos.y - (vehicle ? e.def.radius * 1.4 + 10 : 37), w, e.hp / e.maxHp, unitColor);
    }
    for (const s of sim.soldiers) {
      if (s.state === 'dead' || s.state === 'dropping' || s.hp >= s.maxHp) continue;
      bar(s.pos.x, s.pos.y - 37, 16, s.hp / s.maxHp, sim.mode === 'attack' ? PALETTE.crimson : FACTIONS[sim.faction].accent);
    }
    // Attack mode: fortification integrity + pinned marker.
    for (const t of sim.towers) {
      if (sim.mode !== 'attack') break;
      if (t.hp < t.maxHp) bar(t.pos.x, t.pos.y - 62, 48, t.hp / t.maxHp, PALETTE.crimson);
      if (t.suppressed > 0) {
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.moveTo(t.pos.x - 6, t.pos.y - 78 + i * 4);
          ctx.lineTo(t.pos.x, t.pos.y - 74 + i * 4);
          ctx.lineTo(t.pos.x + 6, t.pos.y - 78 + i * 4);
          inkStroke(ctx, 3.4);
          inkStroke(ctx, 1.6, PALETTE.steel);
        }
      }
    }
    const hero = sim.hero;
    if (hero?.alive) {
      const w = hero.def.chassis === 'foot' ? 32 : 48;
      bar(hero.pos.x, hero.pos.y - (hero.def.chassis === 'foot' ? 56 : 64), w, hero.hp / hero.maxHp, FACTIONS[hero.def.faction].accent);
      inkText(ctx, `${hero.def.name} Lv.${hero.level}`, hero.pos.x, hero.pos.y - (hero.def.chassis === 'foot' ? 68 : 78), 10, PALETTE.parchment);
      if (hero.castFlash > 0) {
        ctx.setLineDash([3, 3]);
        ellipse(ctx, hero.pos.x, hero.pos.y + 1, 30 + hero.castFlash * 20, 11 + hero.castFlash * 7);
        inkStroke(ctx, 2, rgba(PALETTE.amber, hero.castFlash * 2));
        ctx.setLineDash([]);
      }
    }
    for (const e of sim.enemies) this.drawStatusIcons(e);
  }

  private drawProjectiles(): void {
    const { ctx, sim } = this;
    for (const p of sim.projectiles) {
      if (p.kind === 'rocket') {
        const dx = p.to.x - p.from.x;
        const dy = p.to.y - p.from.y - p.arc * 4 * (1 - 2 * p.t);
        const ang = Math.atan2(dy, dx);
        if (this.rng.chance(0.5)) this.add('smoke', p.pos.x - Math.cos(ang) * 8, p.pos.y - Math.sin(ang) * 8, 0, -4, 0.6, 3, '#B8B2A4');
        ctx.save();
        ctx.translate(p.pos.x, p.pos.y);
        ctx.rotate(ang);
        roundRect(ctx, -7, -1.8, 12, 3.6, 1.8);
        inkFill(ctx, p.hostile ? PALETTE.crimson : PALETTE.slateLight, 1.2);
        circle(ctx, -8, 0, 2.4);
        ctx.fillStyle = PALETTE.amber;
        ctx.fill();
        ctx.restore();
      } else if (p.kind === 'shell') {
        const gx = p.from.x + (p.to.x - p.from.x) * p.t;
        const gy = p.from.y + (p.to.y - p.from.y) * p.t;
        if (p.hostile) {
          ellipse(ctx, p.to.x, p.to.y, p.splash * 0.6, p.splash * 0.32);
          ctx.setLineDash([3, 3]);
          inkStroke(ctx, 1.4, rgba(PALETTE.crimson, 0.7));
          ctx.setLineDash([]);
        }
        if (!p.heavy) {
          ellipse(ctx, gx, gy, 4, 1.8);
          ctx.fillStyle = rgba(INK, 0.3);
          ctx.fill();
        } else {
          ellipse(ctx, p.to.x, p.to.y, 18 * p.t + 4, (18 * p.t + 4) * 0.5);
          inkStroke(ctx, 1.5, rgba(PALETTE.crimson, 0.6));
          ctx.beginPath();
          ctx.moveTo(p.pos.x, p.pos.y);
          ctx.lineTo(p.pos.x - (p.to.x - p.from.x) * 0.06, p.pos.y - (p.to.y - p.from.y) * 0.06);
          inkStroke(ctx, 2, rgba(PALETTE.parchment, 0.6));
        }
        ellipse(ctx, p.pos.x, p.pos.y, p.effect === 'wp' ? 3.6 : 3.2, 2.4);
        inkFill(ctx, p.effect === 'wp' ? PALETTE.parchment : PALETTE.slate, 1.4);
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
    // Drifting puffs don't need pen wobble — use native arcs (much cheaper).
    HAND.wobble = 0;
    try {
      this.drawParticlesInner(ctx, textPass);
    } finally {
      HAND.wobble = 1;
    }
  }

  private drawParticlesInner(ctx: Ctx, textPass: boolean): void {
    for (const p of this.particles) {
      const isText = p.kind === 'text';
      if (isText !== textPass) continue;
      const k = p.life / p.max;
      switch (p.kind) {
        case 'smoke':
        case 'dust': {
          // Cel-shaded puff: shaded base, sunlit cap toward the upper-left, ink rim.
          ctx.globalAlpha = Math.min(1, k * 1.6) * (p.kind === 'dust' ? 0.7 : 0.88);
          circle(ctx, p.x, p.y, p.size);
          ctx.fillStyle = p.kind === 'dust' ? DUST_SHADE : SMOKE_SHADE;
          ctx.fill();
          inkStroke(ctx, 1.2);
          circle(ctx, p.x - p.size * 0.22, p.y - p.size * 0.24, p.size * 0.72);
          ctx.fillStyle = p.color;
          ctx.fill();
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
          const age = (1 - k) * p.max;
          const pop = age < 0.07 ? 0.55 + (age / 0.07) * 0.6 : age < 0.13 ? 1.15 - ((age - 0.07) / 0.06) * 0.15 : 1;
          ctx.globalAlpha = Math.min(1, k * 2.5);
          inkText(ctx, p.text, p.x, p.y, Math.round(p.size * pop), p.color, { rotate: p.rot });
          ctx.globalAlpha = 1;
          break;
        }
      }
    }
  }

  private drawTargeting(ui: RenderUi): void {
    // Hero ability aim ring is drawn in the ground pass; nothing else here.
    if (ui.heroTargeting) return;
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

  /** Paper grain + vignette, pre-baked at device resolution and blitted 1:1. */
  private drawPaper(): void {
    const { ctx, layout: L } = this;
    const key = `${this.canvas.width}x${this.canvas.height}`;
    if (key !== this.vignetteKey || !this.overlay) {
      const c = makeCanvas(this.canvas.width, this.canvas.height);
      const o = ctx2d(c);
      o.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
      const grain = o.createPattern(grainTile(), 'repeat');
      if (grain) {
        o.globalAlpha = 0.5;
        o.fillStyle = grain;
        o.fillRect(0, 0, L.cssW, L.cssH);
        o.globalAlpha = 1;
      }
      const m = Math.max(L.cssW, L.cssH);
      // Printed vignette: three stepped halftone rings darkening toward the
      // corners (even-odd clip between ellipses), no smooth gradient.
      const dots = halftone(o, INK, 5, 2.2);
      for (const [k, a] of [[0.5, 0.22], [0.62, 0.22], [0.76, 0.28]] as const) {
        o.save();
        o.beginPath();
        o.rect(0, 0, L.cssW, L.cssH);
        o.ellipse(L.cssW / 2, L.cssH / 2, m * k, m * k * (L.cssH / L.cssW) * 1.25, 0, 0, Math.PI * 2);
        o.clip('evenodd');
        o.globalAlpha = a;
        o.fillStyle = dots;
        o.fillRect(0, 0, L.cssW, L.cssH);
        o.restore();
      }
      this.overlay = c;
      this.vignetteKey = key;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.overlay, 0, 0);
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

const BRASS_RING = '#C9A23A';

/**
 * A weathered stencil arrow brushed onto the dirt road: soaked-in paint with
 * worn patches, tread scuffs, stencil bridges and a ragged brushed edge, so
 * it sits in the road surface rather than floating above it.
 */
function stencilArrow(ctx: Ctx, x: number, y: number, ang: number, paint: string, alpha: number, seed: number, scale: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.scale(scale, scale);
  const P: [number, number][] = [[-16, -4.6], [2.5, -5], [2.5, -11], [17, 0], [2.5, 11], [2.5, 5], [-16, 4.6]];
  const shape = () => {
    ctx.beginPath();
    P.forEach(([px, py], i) => {
      const jx = px + hn(seed, i, 71) * 0.6;
      const jy = py + hn(seed, i, 72) * 0.6;
      if (i) ctx.lineTo(jx, jy);
      else ctx.moveTo(jx, jy);
    });
    ctx.closePath();
  };
  ctx.globalAlpha = alpha;
  shape();
  ctx.fillStyle = paint;
  ctx.fill();
  ctx.save();
  shape();
  ctx.clip();
  // Lit and shaded paint planes (ruts catch shadow along the lower half).
  ctx.fillStyle = rgba('#141413', 0.16);
  ctx.fillRect(-18, 1.5, 38, 12);
  ctx.globalAlpha = alpha * 0.9;
  // Worn patches where mud shows through.
  for (let i = 0; i < 16; i++) {
    ellipse(ctx, hn(seed, i, 73) * 16, hn(seed, i, 74) * 9, 1 + Math.abs(hn(seed, i, 75)) * 2.6, 0.8 + Math.abs(hn(seed, i, 76)) * 1.6);
    ctx.fillStyle = rgba(PALETTE.mud, 0.8);
    ctx.fill();
  }
  // Tread scuffs across the paint.
  ctx.strokeStyle = rgba(PALETTE.mudDark, 0.55);
  ctx.lineWidth = 1;
  for (let k = -14; k < 18; k += 3) {
    ctx.beginPath();
    ctx.moveTo(k, -7.5);
    ctx.lineTo(k + 0.6, -4.5);
    ctx.stroke();
  }
  // Stencil bridges.
  ctx.strokeStyle = rgba(PALETTE.mud, 0.95);
  ctx.lineWidth = 1.2;
  for (const bx of [-9, -2]) {
    ctx.beginPath();
    ctx.moveTo(bx, -6);
    ctx.lineTo(bx, 6);
    ctx.stroke();
  }
  ctx.restore();
  // Ragged brushed edge and overspray specks.
  ctx.globalAlpha = alpha * 0.75;
  shape();
  ctx.setLineDash([4, 1.5, 1.5, 2.5]);
  ctx.lineWidth = 1.3;
  ctx.strokeStyle = paint;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = alpha * 0.5;
  ctx.fillStyle = paint;
  for (let i = 0; i < 10; i++) {
    circle(ctx, hn(seed, i, 77) * 20, hn(seed, i, 78) * 13, 0.5 + Math.abs(hn(seed, i, 79)) * 0.7);
    ctx.fill();
  }
  // Thin 1 px ink-grit along the paint's lower edge so it reads as pressed in.
  ctx.globalAlpha = alpha * 0.55;
  ctx.beginPath();
  ctx.moveTo(-16, 4.9);
  ctx.lineTo(2.5, 5.3);
  ctx.lineTo(2.5, 11.3);
  ctx.lineTo(17, 0.3);
  ctx.lineWidth = 0.9;
  ctx.strokeStyle = rgba(INK, 0.7);
  ctx.stroke();
  ctx.restore();
}
