// ─────────────────────────────────────────────────────────────────────────────
// Procedural ink drawings for infantry, vehicles and towers.
// Infantry are side-on 3/4 figures; vehicles and gun carriages are drawn in a
// foreshortened plan view so they can rotate freely.
// ─────────────────────────────────────────────────────────────────────────────
import { FACTIONS, PALETTE } from '../data/factions';
import type { EnemyArchetype, FactionId, TowerState } from '../types/game';
import { drawSandbag } from './terrain';
import { type Ctx, INK, circle, ellipse, hatch, inkFill, inkStroke, rgba, roundRect, shade } from './ink';

const SKIN = '#E0C9A6';
const FLASH = '#FFF3D6';
const HELMET: Record<FactionId, string> = { allied: '#59603E', axis: '#4A504B' };
const VEHICLE: Record<FactionId, string> = { allied: '#5E6640', axis: '#A08F5E' };
const VEHICLE_CAMO: Record<FactionId, string> = { allied: '#454B30', axis: '#5E6B45' };

export type InfantryRole = EnemyArchetype | 'soldier' | 'elite';

export interface InfantryPose {
  faction: FactionId;
  role: InfantryRole;
  facing: 1 | -1;
  anim: number;
  moving: boolean;
  attacking: boolean;
  flash: boolean;
  /** Player-owned units get a coloured ground ring. */
  friendly?: boolean;
  scale?: number;
}

// ── Infantry ────────────────────────────────────────────────────────────────

export function drawInfantry(ctx: Ctx, x: number, y: number, p: InfantryPose): void {
  const s = p.scale ?? 1;
  const f = FACTIONS[p.faction];
  const U = p.flash ? FLASH : f.uniform;
  const US = p.flash ? FLASH : f.uniformShade;
  const H = p.flash ? FLASH : HELMET[p.faction];

  ctx.save();
  ctx.translate(x, y);
  // Ground shadow + friendly ring.
  ellipse(ctx, 0, 0, 7.5 * s, 2.8 * s);
  ctx.fillStyle = rgba(INK, 0.35);
  ctx.fill();
  if (p.friendly) {
    ellipse(ctx, 0, 0.5, 9 * s, 3.4 * s);
    inkStroke(ctx, 1.6, rgba(f.accent, 0.9));
  }
  ctx.scale(p.facing * s, s);

  const swing = p.moving ? Math.sin(p.anim) * 3.6 : 0;
  const bob = p.moving ? Math.abs(Math.cos(p.anim)) * -0.8 : 0;
  ctx.translate(0, bob);

  // Legs (back then front).
  for (const [k, col] of [[-1, US], [1, U]] as const) {
    ctx.beginPath();
    ctx.moveTo(k * 0.8, -9);
    ctx.lineTo(swing * k, 0);
    inkStroke(ctx, 4.2);
    ctx.beginPath();
    ctx.moveTo(k * 0.8, -9);
    ctx.lineTo(swing * k, -0.6);
    inkStroke(ctx, 2.2, col);
    ellipse(ctx, swing * k + 1, -0.4, 2.2, 1.2);
    ctx.fillStyle = INK;
    ctx.fill();
  }

  // Back gear.
  if (p.role === 'fast' || p.role === 'medic' || p.role === 'elite') {
    roundRect(ctx, -8, -17, 4.5, 7, 1);
    inkFill(ctx, p.flash ? FLASH : p.role === 'medic' ? PALETTE.parchmentDark : PALETTE.mud, 1.3);
  }
  if (p.role === 'elite' && p.faction === 'axis') {
    // Pioneer's entrenching shovel.
    ctx.beginPath();
    ctx.moveTo(-6, -10);
    ctx.lineTo(-9, -22);
    inkStroke(ctx, 1.6, PALETTE.mudDark);
  }

  // Torso.
  roundRect(ctx, -4.6, -17.5, 9.2, 9.8, 2);
  inkFill(ctx, U, 1.6);
  ctx.beginPath();
  ctx.moveTo(-4.6, -10);
  ctx.lineTo(4.6, -10);
  inkStroke(ctx, 1.3);

  // Medic armband.
  if (p.role === 'medic') {
    ctx.fillStyle = PALETTE.parchment;
    ctx.fillRect(-1.6, -16, 3.6, 3);
    ctx.fillStyle = PALETTE.crimson;
    ctx.fillRect(-0.2, -15.7, 0.9, 2.4);
    ctx.fillRect(-1, -14.9, 2.5, 0.8);
  }

  // Weapon.
  const thrust = p.attacking ? Math.max(0, Math.sin(p.anim * 1.6)) * 3 : 0;
  const isSmg = p.role === 'fast';
  const gx = thrust;
  if (p.role !== 'medic') {
    ctx.beginPath();
    ctx.moveTo(-4 + gx, -10.5);
    ctx.lineTo((isSmg ? 6 : 10) + gx, p.attacking ? -13 : -15.5);
    inkStroke(ctx, 2.6);
    ctx.beginPath();
    ctx.moveTo(-4 + gx, -10.5);
    ctx.lineTo(-1 + gx, -11.6);
    inkStroke(ctx, 2.2, PALETTE.mudLight);
  }
  // Arm.
  ctx.beginPath();
  ctx.moveTo(0.5, -16);
  ctx.lineTo(4.5 + gx * 0.7, -12.8);
  inkStroke(ctx, 3.4);
  ctx.beginPath();
  ctx.moveTo(0.5, -16);
  ctx.lineTo(4.2 + gx * 0.7, -12.9);
  inkStroke(ctx, 1.6, U);

  // Head.
  circle(ctx, 1.2, -20, 3.1);
  inkFill(ctx, p.flash ? FLASH : SKIN, 1.3);

  // Helmet.
  ctx.beginPath();
  if (p.faction === 'allied') {
    // M1 pot: round dome with a slight brim.
    ctx.moveTo(-3.8, -20.3);
    ctx.bezierCurveTo(-3.8, -26.2, 5.8, -26.2, 5.8, -20.6);
    ctx.lineTo(6.6, -20.2);
    ctx.lineTo(-4.6, -19.9);
    ctx.closePath();
  } else {
    // Stahlhelm: dome with flared neck skirt behind.
    ctx.moveTo(-5.4, -17.6);
    ctx.lineTo(-3.8, -20.6);
    ctx.bezierCurveTo(-3.6, -26, 5.4, -26, 5.4, -21);
    ctx.lineTo(5.8, -20.2);
    ctx.lineTo(-2.4, -20);
    ctx.lineTo(-3.4, -17.4);
    ctx.closePath();
  }
  inkFill(ctx, H, 1.5);
  if (p.role === 'medic') {
    circle(ctx, 1, -22.6, 2);
    ctx.fillStyle = PALETTE.parchment;
    ctx.fill();
    ctx.fillStyle = PALETTE.crimson;
    ctx.fillRect(0.6, -24, 0.8, 2.8);
    ctx.fillRect(-0.4, -23, 2.8, 0.8);
  } else {
    // Cel highlight.
    ctx.beginPath();
    ctx.moveTo(-1.5, -24.2);
    ctx.quadraticCurveTo(1, -25.4, 3.2, -24.2);
    inkStroke(ctx, 1, rgba(PALETTE.parchment, 0.5));
  }
  ctx.restore();
}

/** Paratrooper canopy for drop-in animation (0 = landed, 1 = high). */
export function drawParachute(ctx: Ctx, x: number, y: number, h: number, faction: FactionId): void {
  if (h <= 0) return;
  const top = y - 30 - h * 120;
  ctx.save();
  // Shroud lines.
  ctx.beginPath();
  for (const dx of [-16, -6, 6, 16]) {
    ctx.moveTo(x + dx, top + 4);
    ctx.lineTo(x, y - 20 - h * 120);
  }
  inkStroke(ctx, 0.8);
  ctx.beginPath();
  ctx.moveTo(x - 20, top + 4);
  ctx.quadraticCurveTo(x, top - 26, x + 20, top + 4);
  ctx.quadraticCurveTo(x + 10, top - 2, x, top + 4);
  ctx.quadraticCurveTo(x - 10, top - 2, x - 20, top + 4);
  inkFill(ctx, faction === 'allied' ? PALETTE.parchment : PALETTE.oliveLight, 2);
  ctx.restore();
}

// ── Vehicles ────────────────────────────────────────────────────────────────

function star(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : r * 0.42;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
}

function balkenkreuz(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.fillStyle = PALETTE.parchment;
  ctx.fillRect(x - r, y - r * 0.38, r * 2, r * 0.76);
  ctx.fillRect(x - r * 0.38, y - r, r * 0.76, r * 2);
  ctx.fillStyle = INK;
  ctx.fillRect(x - r * 0.8, y - r * 0.2, r * 1.6, r * 0.4);
  ctx.fillRect(x - r * 0.2, y - r * 0.8, r * 0.4, r * 1.6);
}

function insignia(ctx: Ctx, faction: FactionId, x: number, y: number, r: number): void {
  if (faction === 'allied') {
    circle(ctx, x, y, r * 1.15);
    inkStroke(ctx, 1.2, PALETTE.parchment);
    star(ctx, x, y, r);
    ctx.fillStyle = PALETTE.parchment;
    ctx.fill();
  } else {
    balkenkreuz(ctx, x, y, r);
  }
}

function track(ctx: Ctx, x: number, y: number, len: number, w: number, phase: number): void {
  roundRect(ctx, x, y, len, w, w / 2);
  inkFill(ctx, '#2B2A26', 1.8);
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = rgba(PALETTE.parchment, 0.3);
  ctx.lineWidth = 1;
  const off = ((phase % 5) + 5) % 5;
  for (let i = x - 5 + off; i < x + len + 5; i += 5) {
    ctx.beginPath();
    ctx.moveTo(i, y);
    ctx.lineTo(i, y + w);
    ctx.stroke();
  }
  ctx.restore();
}

export interface VehiclePose {
  faction: FactionId;
  heading: number;
  tread: number;
  flash: boolean;
  seed: number;
}

export function drawHalftrack(ctx: Ctx, x: number, y: number, v: VehiclePose): void {
  const body = v.flash ? FLASH : VEHICLE[v.faction];
  ctx.save();
  ctx.translate(x, y - 4);
  ctx.scale(1, 0.78);
  ctx.rotate(v.heading);
  // Shadow.
  roundRect(ctx, -20, -9, 42, 22, 5);
  ctx.fillStyle = rgba(INK, 0.35);
  ctx.save();
  ctx.translate(3, 5);
  ctx.fill();
  ctx.restore();
  // Rear tracks + front wheels.
  track(ctx, -21, -11.5, 24, 5, v.tread);
  track(ctx, -21, 6.5, 24, 5, v.tread);
  for (const wy of [-11, 7]) {
    roundRect(ctx, 11, wy, 9, 4.5, 2);
    inkFill(ctx, '#2B2A26', 1.5);
  }
  // Hull.
  ctx.beginPath();
  ctx.moveTo(-20, -8.5);
  ctx.lineTo(9, -8.5);
  ctx.lineTo(22, -5);
  ctx.lineTo(22, 5);
  ctx.lineTo(9, 8.5);
  ctx.lineTo(-20, 8.5);
  ctx.closePath();
  inkFill(ctx, body, 2.2);
  // Open troop bay.
  roundRect(ctx, -17, -6, 22, 12, 2);
  inkFill(ctx, shade(body, -0.55), 1.5);
  for (let i = 0; i < 4; i++) {
    circle(ctx, -13 + i * 5.2, i % 2 ? -2.4 : 2.2, 2.2);
    inkFill(ctx, v.flash ? FLASH : HELMET[v.faction], 1);
  }
  // Hood louvers.
  ctx.beginPath();
  for (let i = 0; i < 3; i++) {
    ctx.moveTo(10 + i * 3.5, -4);
    ctx.lineTo(10 + i * 3.5, 4);
  }
  inkStroke(ctx, 1);
  // Pintle MG.
  ctx.beginPath();
  ctx.moveTo(4, 0);
  ctx.lineTo(13, 0);
  inkStroke(ctx, 2.2);
  insignia(ctx, v.faction, -6, 0, 3.6);
  ctx.restore();
}

export function drawTank(ctx: Ctx, x: number, y: number, v: VehiclePose): void {
  const body = v.flash ? FLASH : VEHICLE[v.faction];
  const dark = shade(body, -0.25);
  ctx.save();
  ctx.translate(x, y - 6);
  ctx.scale(1, 0.78);
  ctx.rotate(v.heading);
  // Shadow.
  ctx.save();
  ctx.translate(4, 6);
  roundRect(ctx, -25, -16, 52, 32, 5);
  ctx.fillStyle = rgba(INK, 0.38);
  ctx.fill();
  ctx.restore();
  // Tracks.
  track(ctx, -25, -16, 50, 8, v.tread);
  track(ctx, -25, 8, 50, 8, v.tread);
  // Side skirts on Panzer IV.
  if (v.faction === 'axis') {
    for (const sy of [-17.5, 13]) {
      ctx.beginPath();
      ctx.rect(-20, sy, 38, 4.5);
      inkFill(ctx, dark, 1.5);
      ctx.beginPath();
      for (let i = -20 + 9.5; i < 18; i += 9.5) {
        ctx.moveTo(i, sy);
        ctx.lineTo(i, sy + 4.5);
      }
      inkStroke(ctx, 1);
    }
  }
  // Hull.
  roundRect(ctx, -23, -10, 47, 20, 3);
  inkFill(ctx, body, 2.4);
  // Camo blotches.
  if (!v.flash) {
    ctx.save();
    ctx.clip();
    ctx.fillStyle = rgba(VEHICLE_CAMO[v.faction], v.faction === 'axis' ? 0.75 : 0.45);
    const r = (n: number) => ((Math.sin(v.seed * 12.9898 + n * 78.233) * 43758.5453) % 1 + 1) % 1;
    for (let i = 0; i < 5; i++) {
      ellipse(ctx, -20 + r(i) * 42, -8 + r(i + 9) * 16, 4 + r(i + 3) * 5, 2.5 + r(i + 5) * 3, r(i + 7) * 3);
      ctx.fill();
    }
    ctx.restore();
  }
  // Engine deck grille.
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    ctx.moveTo(-20 + i * 2.8, -6);
    ctx.lineTo(-20 + i * 2.8, 6);
  }
  inkStroke(ctx, 1);
  // Hull hatch line + crosshatch shade on lee side.
  ctx.save();
  ctx.beginPath();
  ctx.rect(-23, 4, 47, 6);
  ctx.clip();
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = hatch(ctx, INK, 3, 1);
  ctx.fillRect(-30, 0, 60, 12);
  ctx.restore();

  // Barrel.
  const long = v.faction === 'axis';
  const bl = long ? 34 : 29;
  ctx.beginPath();
  ctx.rect(4, -2, bl, 4);
  inkFill(ctx, dark, 1.8);
  if (long) {
    ctx.beginPath();
    ctx.rect(4 + bl - 2, -3.2, 5, 6.4);
    inkFill(ctx, dark, 1.5);
  }
  // Turret.
  if (v.faction === 'allied') {
    ellipse(ctx, 0, 0, 11.5, 10);
    inkFill(ctx, body, 2.2);
    ellipse(ctx, -1.5, -1.5, 7, 5.5);
    ctx.fillStyle = rgba(PALETTE.parchment, 0.18);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(-11, -9);
    ctx.lineTo(7, -8);
    ctx.lineTo(11, -4);
    ctx.lineTo(11, 4);
    ctx.lineTo(7, 8);
    ctx.lineTo(-11, 9);
    ctx.closePath();
    inkFill(ctx, body, 2.2);
    ctx.beginPath();
    ctx.moveTo(-9, -7);
    ctx.lineTo(6, -6.5);
    inkStroke(ctx, 1.3, rgba(PALETTE.parchment, 0.35));
  }
  // Commander's cupola.
  circle(ctx, -5, -2, 3.4);
  inkFill(ctx, dark, 1.4);
  insignia(ctx, v.faction, -1, v.faction === 'allied' ? 5.5 : 6, 3);
  ctx.restore();
}

// ── Towers ──────────────────────────────────────────────────────────────────

/** Draw sandbags around an ellipse; `half` selects back (top) or front (bottom). */
function bagRing(ctx: Ctx, rx: number, ry: number, half: 'back' | 'front', layers = 1, cy = 0, skipFront = 0): void {
  const n = 12;
  for (let layer = 0; layer < layers; layer++) {
    const lift = -layer * 5.5;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + (layer % 2) * (Math.PI / n);
      const isBack = Math.sin(a) < 0;
      if ((half === 'back') !== isBack) continue;
      if (half === 'front' && skipFront > 0 && Math.abs(Math.cos(a)) < skipFront) continue;
      drawSandbag(ctx, Math.cos(a) * rx, cy + Math.sin(a) * ry + lift, 13, 8.5, i % 3 === 0 ? PALETTE.sand : PALETTE.parchmentDark);
    }
  }
}

function tierPips(ctx: Ctx, tier: number, accent: string): void {
  const n = tier + 1;
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * 9;
    ctx.beginPath();
    ctx.moveTo(x - 4, 25);
    ctx.lineTo(x, 21.5);
    ctx.lineTo(x + 4, 25);
    inkStroke(ctx, 4);
    ctx.beginPath();
    ctx.moveTo(x - 4, 25);
    ctx.lineTo(x, 21.5);
    ctx.lineTo(x + 4, 25);
    inkStroke(ctx, 2, i === 2 ? accent : PALETTE.parchment);
  }
}

function pennant(ctx: Ctx, x: number, y: number, color: string, time: number, stripes: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - 34);
  inkStroke(ctx, 2.2);
  const wave = Math.sin(time * 5) * 2;
  ctx.beginPath();
  ctx.moveTo(x, y - 34);
  ctx.quadraticCurveTo(x + 9, y - 33 + wave, x + 18, y - 29 + wave);
  ctx.quadraticCurveTo(x + 9, y - 27 - wave * 0.5, x, y - 24);
  ctx.closePath();
  inkFill(ctx, color, 1.6);
  for (let i = 0; i < stripes; i++) {
    ctx.beginPath();
    ctx.moveTo(x + 3 + i * 4, y - 32.5 + wave * 0.3);
    ctx.lineTo(x + 3 + i * 4, y - 25.8 - wave * 0.2);
    inkStroke(ctx, 1.4, PALETTE.parchment);
  }
}

function crate(ctx: Ctx, x: number, y: number, w: number, h: number, color = '#6B5A3C'): void {
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  inkFill(ctx, color, 1.6);
  ctx.beginPath();
  ctx.rect(x, y - 3, w, 3);
  inkFill(ctx, shade(color, 0.2), 1.2);
  ctx.beginPath();
  ctx.moveTo(x + 2, y + h / 2);
  ctx.lineTo(x + w - 2, y + h / 2);
  inkStroke(ctx, 0.8, rgba(PALETTE.parchment, 0.5));
}

/** Gun carriage seen in foreshortened plan view, rotated toward `aim`. */
function gunPlan(
  ctx: Ctx,
  aim: number,
  recoil: number,
  color: string,
  opts: { barrel: number; shield: number; trails: boolean; brake: boolean; wheels: boolean; thick: number; rings?: number },
): void {
  ctx.save();
  ctx.scale(1, 0.62);
  ctx.rotate(aim);
  const dark = shade(color, -0.3);
  if (opts.trails) {
    ctx.beginPath();
    ctx.moveTo(-2, -3);
    ctx.lineTo(-26, -12);
    ctx.moveTo(-2, 3);
    ctx.lineTo(-26, 12);
    inkStroke(ctx, 5.5);
    ctx.beginPath();
    ctx.moveTo(-2, -3);
    ctx.lineTo(-25, -11.5);
    ctx.moveTo(-2, 3);
    ctx.lineTo(-25, 11.5);
    inkStroke(ctx, 2.8, dark);
  }
  if (opts.wheels) {
    for (const wy of [-14, 10]) {
      roundRect(ctx, -6, wy, 12, 4.5, 2);
      inkFill(ctx, '#2B2A26', 1.5);
    }
  }
  // Barrel (recoils back).
  const back = recoil * 5;
  const t = opts.thick;
  ctx.beginPath();
  ctx.rect(-6 - back, -t / 2, opts.barrel, t);
  inkFill(ctx, dark, 1.8);
  ctx.beginPath();
  ctx.moveTo(-4 - back, -t / 2 + 1);
  ctx.lineTo(opts.barrel - 8 - back, -t / 2 + 1);
  inkStroke(ctx, 0.9, rgba(PALETTE.parchment, 0.45));
  if (opts.rings) {
    for (let i = 0; i < opts.rings; i++) {
      ctx.fillStyle = PALETTE.parchment;
      ctx.fillRect(4 + i * 3 - back, -t / 2, 1.4, t);
    }
  }
  if (opts.brake) {
    ctx.beginPath();
    ctx.rect(opts.barrel - 8 - back, -t / 2 - 1.5, 5, t + 3);
    inkFill(ctx, dark, 1.4);
  }
  // Shield.
  ctx.beginPath();
  ctx.moveTo(2, -opts.shield);
  ctx.lineTo(6, -opts.shield * 0.3);
  ctx.lineTo(6, opts.shield * 0.3);
  ctx.lineTo(2, opts.shield);
  ctx.lineTo(-1, opts.shield);
  ctx.lineTo(-1, -opts.shield);
  ctx.closePath();
  inkFill(ctx, color, 2);
  // Breech block.
  ctx.beginPath();
  ctx.rect(-10 - back, -t * 0.8, 8, t * 1.6);
  inkFill(ctx, color, 1.6);
  ctx.restore();
}

export function drawTower(ctx: Ctx, t: TowerState, time: number): void {
  const f = FACTIONS[t.def.faction];
  const pop = 1 - t.buildAnim * 0.35;
  ctx.save();
  ctx.translate(t.pos.x, t.pos.y);
  ctx.scale(pop, pop);
  switch (t.defId) {
    case 'allied_barracks':
      foxhole(ctx, t, time);
      break;
    case 'axis_barracks':
      trench(ctx, t, time);
      break;
    case 'allied_rapid':
      fiftyCal(ctx, t);
      break;
    case 'axis_rapid':
      pillbox(ctx, t);
      break;
    case 'allied_artillery':
      mortarPit(ctx, t);
      break;
    case 'axis_artillery':
      howitzer(ctx, t);
      break;
    case 'allied_antitank':
      atGun(ctx, t);
      break;
    case 'axis_antitank':
      flak88(ctx, t);
      break;
  }
  tierPips(ctx, t.tier, f.accent);
  ctx.restore();
}

function floor(ctx: Ctx, rx: number, ry: number, cy = 2): void {
  ellipse(ctx, 0, cy, rx, ry);
  inkFill(ctx, PALETTE.mudDark, 2);
  ctx.save();
  ctx.clip();
  ctx.globalAlpha = 0.4;
  ctx.fillStyle = hatch(ctx, INK, 3.5, 1);
  ctx.fillRect(-rx, cy - ry, rx * 2, ry * 2);
  ctx.restore();
}

function foxhole(ctx: Ctx, t: TowerState, time: number): void {
  const camo = t.tier >= 2;
  bagRing(ctx, 28, 16, 'back', t.tier >= 1 ? 2 : 1);
  floor(ctx, 21, 11);
  // Pup tent behind.
  ctx.beginPath();
  ctx.moveTo(-22, -4);
  ctx.lineTo(-9, -27);
  ctx.lineTo(5, -4);
  ctx.closePath();
  inkFill(ctx, FACTIONS.allied.uniform, 2.2);
  ctx.beginPath();
  ctx.moveTo(-9, -27);
  ctx.lineTo(-6, -4);
  inkStroke(ctx, 1.4);
  ctx.beginPath();
  ctx.moveTo(-9, -24);
  ctx.lineTo(-13, -4);
  ctx.lineTo(-5, -4);
  ctx.closePath();
  inkFill(ctx, INK, 1);
  if (camo) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-24, -3);
    ctx.lineTo(-9, -30);
    ctx.lineTo(7, -3);
    ctx.closePath();
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = hatch(ctx, PALETTE.oliveDark, 3, 1.2, true);
    ctx.fill();
    ctx.restore();
  }
  crate(ctx, 9, -12, 11, 8);
  pennant(ctx, 18, -8, PALETTE.steel, time + t.id, t.tier + 1);
  bagRing(ctx, 28, 16, 'front', t.tier >= 1 ? 2 : 1, 0, 0);
}

function trench(ctx: Ctx, t: TowerState, time: number): void {
  // Dugout roof of logs.
  for (let i = 0; i < 3 + t.tier; i++) {
    const y = -12 - i * 4.5;
    roundRect(ctx, -22 + i, y, 26 - i * 2, 5, 2.5);
    inkFill(ctx, i % 2 ? PALETTE.mud : PALETTE.mudLight, 1.6);
    circle(ctx, -22 + i, y + 2.5, 2.4);
    inkFill(ctx, PALETTE.parchmentDark, 1.2);
  }
  // Zig-zag trench.
  const zig = [
    { x: -30, y: 6 }, { x: -16, y: -2 }, { x: -4, y: 8 }, { x: 10, y: 0 }, { x: 24, y: 8 }, { x: 32, y: 2 },
  ];
  ctx.beginPath();
  zig.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  inkStroke(ctx, 15);
  ctx.beginPath();
  zig.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  inkStroke(ctx, 11, PALETTE.mudDark);
  // Revetment planks.
  ctx.beginPath();
  zig.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y - 4) : ctx.moveTo(p.x, p.y - 4)));
  inkStroke(ctx, 2.5, PALETTE.mudLight);
  ctx.setLineDash([3, 4]);
  ctx.beginPath();
  zig.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y - 4) : ctx.moveTo(p.x, p.y - 4)));
  inkStroke(ctx, 2.6);
  ctx.setLineDash([]);
  // Helmets peeking out.
  for (const hx of [-16, 10]) {
    ctx.beginPath();
    ctx.arc(hx, 1, 4, Math.PI, 0);
    ctx.closePath();
    inkFill(ctx, HELMET.axis, 1.4);
  }
  // Parapet sandbags.
  for (let i = 0; i < 4 + t.tier; i++) drawSandbag(ctx, -20 + i * 10, 13, 12, 8, i % 2 ? PALETTE.sand : PALETTE.parchmentDark);
  if (t.tier >= 2) for (let i = 0; i < 4; i++) drawSandbag(ctx, -15 + i * 10, 8, 12, 8);
  pennant(ctx, 22, -6, PALETTE.crimson, time + t.id, t.tier + 1);
}

function fiftyCal(ctx: Ctx, t: TowerState): void {
  bagRing(ctx, 27, 15, 'back', 1 + Math.min(1, t.tier));
  floor(ctx, 20, 10);
  if (t.tier >= 1) crate(ctx, -20, -10, 9, 7);
  // Gunner (behind gun).
  const ax = Math.cos(t.aim);
  const ay = Math.sin(t.aim);
  const gx = -ax * 6;
  const gy = -6 - ay * 3;
  ellipse(ctx, gx, gy + 2, 5, 4);
  inkFill(ctx, FACTIONS.allied.uniform, 1.4);
  ctx.beginPath();
  ctx.arc(gx, gy - 3, 4.6, Math.PI, 0);
  ctx.closePath();
  inkFill(ctx, HELMET.allied, 1.4);
  // Tripod.
  ctx.beginPath();
  ctx.moveTo(0, -10);
  ctx.lineTo(-7, 0);
  ctx.moveTo(0, -10);
  ctx.lineTo(7, 0);
  ctx.moveTo(0, -10);
  ctx.lineTo(0, 3);
  inkStroke(ctx, 1.8);
  // Barrel (foreshortened).
  const len = 22 + t.tier * 3 - t.recoil * 3;
  const ex = ax * len;
  const ey = -12 + ay * len * 0.6;
  ctx.beginPath();
  ctx.moveTo(-ax * 5, -12 - ay * 3);
  ctx.lineTo(ex, ey);
  inkStroke(ctx, 6);
  ctx.beginPath();
  ctx.moveTo(-ax * 5, -12 - ay * 3);
  ctx.lineTo(ex, ey);
  inkStroke(ctx, 3, PALETTE.slateLight);
  // Receiver.
  ctx.save();
  ctx.translate(0, -12);
  ctx.scale(1, 0.6);
  ctx.rotate(t.aim);
  ctx.beginPath();
  ctx.rect(-7, -4, 10, 8);
  inkFill(ctx, PALETTE.slate, 1.6);
  ctx.restore();
  if (t.tier >= 2) {
    // Second barrel on T3.
    ctx.beginPath();
    ctx.moveTo(-ay * 4, -12 + ax * 2);
    ctx.lineTo(ex - ay * 4, ey + ax * 2);
    inkStroke(ctx, 4.2);
  }
  bagRing(ctx, 27, 15, 'front', 1 + Math.min(1, t.tier), 0, 0);
}

function pillbox(ctx: Ctx, t: TowerState): void {
  const rx = 26;
  const ry = 14;
  const h = 15 + t.tier * 2;
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    pts.push({ x: Math.cos(a) * rx, y: Math.sin(a) * ry });
  }
  // Shadow.
  ellipse(ctx, 4, 6, rx + 2, ry + 3);
  ctx.fillStyle = rgba(INK, 0.35);
  ctx.fill();
  // Side faces (front half).
  const side = shade(PALETTE.concrete, -0.28);
  for (let i = 0; i < 6; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % 6];
    if ((a.y + b.y) / 2 <= 0) continue;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y - h);
    ctx.lineTo(b.x, b.y - h);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(a.x, a.y);
    ctx.closePath();
    inkFill(ctx, i === 1 ? shade(side, -0.15) : side, 2);
    // Firing slit.
    ctx.beginPath();
    ctx.moveTo(a.x * 0.85 + b.x * 0.15, a.y * 0.85 + b.y * 0.15 - h * 0.62);
    ctx.lineTo(a.x * 0.15 + b.x * 0.85, a.y * 0.15 + b.y * 0.85 - h * 0.62);
    inkStroke(ctx, 3.2);
  }
  // Top face.
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y - h) : ctx.moveTo(p.x, p.y - h)));
  ctx.closePath();
  inkFill(ctx, PALETTE.concrete, 2.4);
  // Board-form lines & camo.
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = rgba(INK, 0.25);
  ctx.lineWidth = 1;
  for (let x = -rx; x < rx; x += 6) {
    ctx.beginPath();
    ctx.moveTo(x, -h - ry);
    ctx.lineTo(x + 4, -h + ry);
    ctx.stroke();
  }
  if (t.tier >= 1) {
    ctx.fillStyle = rgba(PALETTE.olive, 0.7);
    for (const [cx, cy, r] of [[-12, -h - 4, 7], [10, -h + 5, 6], [4, -h - 8, 5]] as const) {
      ellipse(ctx, cx, cy, r, r * 0.6);
      ctx.fill();
    }
  }
  ctx.restore();
  // Tobruk cupola with MG.
  const ax = Math.cos(t.aim);
  const ay = Math.sin(t.aim);
  ellipse(ctx, 0, -h - 1, 9, 5.5);
  inkFill(ctx, shade(PALETTE.concrete, -0.15), 2);
  ellipse(ctx, 0, -h - 1, 5.5, 3.2);
  inkFill(ctx, INK, 1);
  ctx.beginPath();
  ctx.arc(-ax * 2, -h - 3, 4, Math.PI, 0);
  ctx.closePath();
  inkFill(ctx, HELMET.axis, 1.3);
  const len = 20 + t.tier * 2 - t.recoil * 2.5;
  ctx.beginPath();
  ctx.moveTo(0, -h - 4);
  ctx.lineTo(ax * len, -h - 4 + ay * len * 0.6);
  inkStroke(ctx, 5);
  ctx.beginPath();
  ctx.moveTo(0, -h - 4);
  ctx.lineTo(ax * len, -h - 4 + ay * len * 0.6);
  inkStroke(ctx, 2.4, PALETTE.slateLight);
  if (t.tier >= 2) {
    ctx.beginPath();
    ctx.moveTo(-ay * 3.5, -h - 5 + ax * 2);
    ctx.lineTo(ax * len - ay * 3.5, -h - 5 + ax * 2 + ay * len * 0.6);
    inkStroke(ctx, 3.6);
  }
}

function mortarPit(ctx: Ctx, t: TowerState): void {
  bagRing(ctx, 28, 16, 'back', 1 + Math.min(1, t.tier));
  floor(ctx, 21, 11);
  crate(ctx, -20, -6, 10, 7);
  crate(ctx, -18, -13, 9, 6, '#5E6640');
  if (t.tier >= 2) crate(ctx, 12, -10, 9, 6);
  // Crew.
  ellipse(ctx, -6, 2, 5, 4);
  inkFill(ctx, FACTIONS.allied.uniform, 1.4);
  ctx.beginPath();
  ctx.arc(-6, -3, 4.4, Math.PI, 0);
  ctx.closePath();
  inkFill(ctx, HELMET.allied, 1.4);
  // Baseplate.
  ellipse(ctx, 4, 4, 7, 3);
  inkFill(ctx, PALETTE.slate, 1.5);
  // Tube pointing up toward the aim side.
  const ax = Math.cos(t.aim);
  const ay = Math.sin(t.aim);
  const jump = t.recoil * 3;
  const tip = { x: 4 + ax * 9, y: -24 - jump + ay * 4 };
  ctx.beginPath();
  ctx.moveTo(4, 3);
  ctx.lineTo(tip.x, tip.y);
  inkStroke(ctx, 7 + t.tier);
  ctx.beginPath();
  ctx.moveTo(4, 3);
  ctx.lineTo(tip.x, tip.y);
  inkStroke(ctx, 3.8 + t.tier, PALETTE.slateLight);
  ellipse(ctx, tip.x, tip.y, 3.4 + t.tier * 0.5, 2);
  inkFill(ctx, INK, 1);
  // Bipod.
  const mid = { x: (4 + tip.x) / 2, y: (3 + tip.y) / 2 };
  ctx.beginPath();
  ctx.moveTo(mid.x, mid.y);
  ctx.lineTo(mid.x + ax * 8 - 4, 6);
  ctx.moveTo(mid.x, mid.y);
  ctx.lineTo(mid.x + ax * 8 + 4, 6);
  inkStroke(ctx, 1.6);
  bagRing(ctx, 28, 16, 'front', 1 + Math.min(1, t.tier), 0, 0);
}

function earthBerm(ctx: Ctx, rx: number, ry: number): void {
  ellipse(ctx, 0, 2, rx + 6, ry + 5);
  inkFill(ctx, PALETTE.mudLight, 2.2);
  ellipse(ctx, 0, 2, rx - 2, ry - 2);
  inkFill(ctx, PALETTE.mudDark, 1.8);
  ctx.save();
  ctx.clip();
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = hatch(ctx, INK, 3.5, 1);
  ctx.fillRect(-rx, -ry, rx * 2, ry * 2 + 4);
  ctx.restore();
}

function howitzer(ctx: Ctx, t: TowerState): void {
  earthBerm(ctx, 28, 15);
  crate(ctx, 14, -12, 10, 7, '#5F6660');
  if (t.tier >= 1) crate(ctx, -24, -8, 9, 6, '#5F6660');
  ctx.save();
  ctx.translate(0, -4);
  gunPlan(ctx, t.aim, t.recoil, FACTIONS.axis.uniform, {
    barrel: 30 + t.tier * 3, shield: 12, trails: true, brake: t.tier >= 1, wheels: true, thick: 5 + t.tier,
  });
  ctx.restore();
  if (t.tier >= 2) for (let i = 0; i < 3; i++) drawSandbag(ctx, -12 + i * 12, 17, 12, 8);
}

function atGun(ctx: Ctx, t: TowerState): void {
  bagRing(ctx, 28, 15, 'back', 1);
  floor(ctx, 22, 11);
  crate(ctx, -22, -12, 9, 6);
  ctx.save();
  ctx.translate(0, -3);
  gunPlan(ctx, t.aim, t.recoil, FACTIONS.allied.uniform, {
    barrel: 36 + t.tier * 4, shield: 10, trails: true, brake: true, wheels: true, thick: 4 + t.tier * 0.8,
  });
  ctx.restore();
  bagRing(ctx, 28, 15, 'front', 1 + Math.min(1, t.tier), 0, 0.55);
}

function flak88(ctx: Ctx, t: TowerState): void {
  const body = VEHICLE.axis;
  // Cruciform outriggers.
  ctx.save();
  ctx.scale(1, 0.62);
  for (const a of [Math.PI / 4, -Math.PI / 4]) {
    ctx.save();
    ctx.rotate(a);
    ctx.beginPath();
    ctx.rect(-30, -3.5, 60, 7);
    inkFill(ctx, shade(body, -0.3), 2);
    for (const px of [-28, 28]) {
      circle(ctx, px, 0, 4.5);
      inkFill(ctx, shade(body, -0.45), 1.5);
    }
    ctx.restore();
  }
  circle(ctx, 0, 0, 10);
  inkFill(ctx, shade(body, -0.15), 2);
  ctx.restore();
  ctx.save();
  ctx.translate(0, -7);
  gunPlan(ctx, t.aim, t.recoil, body, {
    barrel: 44 + t.tier * 3, shield: 13, trails: false, brake: true, wheels: false, thick: 4.4 + t.tier * 0.6, rings: t.tier + 1,
  });
  ctx.restore();
}

/** Small empty-pad stencil marker. */
export function drawPadMarker(ctx: Ctx, x: number, y: number, time: number, selected: boolean, accent: string): void {
  const pulse = 0.5 + 0.5 * Math.sin(time * 3);
  ctx.save();
  ctx.translate(x, y);
  ellipse(ctx, 0, 0, 22 + pulse * 2, 13 + pulse);
  ctx.setLineDash([5, 4]);
  inkStroke(ctx, selected ? 3 : 2, selected ? PALETTE.amber : rgba(PALETTE.parchment, 0.75));
  ctx.setLineDash([]);
  // Stencil chevron "build" mark.
  ctx.beginPath();
  ctx.moveTo(-7, 2);
  ctx.lineTo(0, -4);
  ctx.lineTo(7, 2);
  inkStroke(ctx, 5);
  ctx.beginPath();
  ctx.moveTo(-7, 2);
  ctx.lineTo(0, -4);
  ctx.lineTo(7, 2);
  inkStroke(ctx, 2.6, selected ? PALETTE.amber : accent);
  ctx.restore();
}
