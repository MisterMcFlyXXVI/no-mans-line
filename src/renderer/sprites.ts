// ─────────────────────────────────────────────────────────────────────────────
// Procedural ink drawings for infantry, vehicles and towers.
// Infantry are side-on 3/4 figures; vehicles and gun carriages are drawn in a
// foreshortened plan view so they can rotate freely.
// ─────────────────────────────────────────────────────────────────────────────
import { FACTIONS, PALETTE } from '../data/factions';
import type { EnemyArchetype, FactionId, TowerState } from '../types/game';
import { BURLAP, drawSandbag } from './terrain';
import { type Ctx, HAND, INK, SILHOUETTE, boldContour, hatchShade, printPlates, circle, ellipse, hatch, inkFill, inkStroke, rgba, roundRect, shade, silhouette } from './ink';

const SKIN = '#E0C9A6';
const FLASH = '#FFF3D6';
const HELMET: Record<FactionId, string> = { allied: '#59603E', axis: '#4A504B' };
const VEHICLE: Record<FactionId, string> = { allied: '#5E6640', axis: '#A08F5E' };
const VEHICLE_CAMO: Record<FactionId, string> = { allied: '#454B30', axis: '#5E6B45' };

export type InfantryRole = EnemyArchetype | 'soldier' | 'elite' | 'ranger' | 'engineer' | 'sturm' | 'pioneer';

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

const SKIN_SHADE = '#B6977A';
const BOOT: Record<FactionId, string> = { allied: '#4A3626', axis: '#1E1C1A' };
const WEBBING: Record<FactionId, string> = { allied: '#8C8459', axis: '#2C2824' };
const LEGGING = '#B3A47A';
const WOOD = '#7A5230';
const STEEL = '#3A3F45';

type Weapon = 'rifle' | 'smg' | 'flamer' | 'pistol' | 'none' | 'detector';

function weaponFor(r: InfantryRole): Weapon {
  switch (r) {
    case 'assault':
    case 'scout':
    case 'sturm':
    case 'para':
      return 'smg';
    case 'flamer':
      return 'flamer';
    case 'officer':
      return 'pistol';
    case 'medic':
      return 'none';
    case 'sapper':
      return 'detector';
    default:
      return 'rifle';
  }
}

/**
 * Hand-inked, cel-shaded infantry figure (feet at y=0, facing +x locally).
 * Drawn twice: once as a bold ink silhouette for the outer contour, then in
 * colour with fine interior lines. Light comes from the world's upper-left,
 * so the shaded side flips with facing.
 */
export function drawInfantry(ctx: Ctx, x: number, y: number, p: InfantryPose): void {
  const s = p.scale ?? 1;
  const F = FACTIONS[p.faction];
  const fl = p.flash;
  const R = p.role;

  ctx.save();
  ctx.translate(x, y);
  // Grounded contact shadow, cast slightly to the lower-right.
  ellipse(ctx, 2 * s, 0.6 * s, 8.5 * s, 2.7 * s);
  ctx.fillStyle = rgba(INK, 0.36);
  ctx.fill();
  if (p.friendly) {
    ellipse(ctx, 0, 0.6, 9.5 * s, 3.4 * s);
    inkStroke(ctx, 1.4, rgba(F.accent, 0.9));
  }
  ctx.scale(p.facing * s, s);

  if (INFANTRY_CACHE.on && !fl) {
    // Quantise the walk/fight cycle into 8 frames and blit a cached bitmap.
    const TAU = Math.PI * 2;
    const animated = p.moving || p.attacking;
    const frame = animated ? Math.floor((((p.anim % TAU) + TAU) % TAU) / TAU * 8) : 0;
    const key = `${p.faction}|${R}|${p.facing}|${frame}|${p.moving ? 1 : 0}|${p.attacking ? 1 : 0}|${HAND.boilOn ? HAND.boil : 0}`;
    let img = infantryBitmaps.get(key);
    if (!img) {
      img = document.createElement('canvas');
      img.width = INF_BOX.w * INF_RES;
      img.height = INF_BOX.h * INF_RES;
      const c = img.getContext('2d')!;
      c.setTransform(INF_RES, 0, 0, INF_RES, -INF_BOX.x * INF_RES, -INF_BOX.y * INF_RES);
      infantryFigure(c, { ...p, anim: ((frame + 0.5) / 8) * TAU }, true);
      if (infantryBitmaps.size > 1200) infantryBitmaps.delete(infantryBitmaps.keys().next().value!);
      infantryBitmaps.set(key, img);
    }
    ctx.drawImage(img, INF_BOX.x, INF_BOX.y, INF_BOX.w, INF_BOX.h);
    ctx.restore();
    return;
  }
  infantryFigure(ctx, p);
  ctx.restore();
}

/** Battle renderer turns this on so infantry poses are blitted from cache. */
export const INFANTRY_CACHE = { on: false };
const INF_RES = 3;
const INF_BOX = { x: -14, y: -31, w: 32, h: 34 };
const infantryBitmaps = new Map<string, HTMLCanvasElement>();

/** Paints the figure itself (unit scale, facing already applied). */
function infantryFigure(ctx: Ctx, p: InfantryPose, plates = false): void {
  const F = FACTIONS[p.faction];
  const fl = p.flash;
  const U = fl ? FLASH : F.uniform;
  const US = fl ? FLASH : F.uniformShade;
  const UD = fl ? FLASH : shade(F.uniformShade, -0.22);
  const H = fl ? FLASH : HELMET[p.faction];
  const R = p.role;
  const sh = p.facing;
  const weapon = weaponFor(R);
  ctx.save();

  const swing = p.moving ? Math.sin(p.anim) * 3.4 : 0;
  const lift = p.moving ? Math.max(0, Math.cos(p.anim)) * 1.2 : 0;
  const bob = p.moving ? Math.abs(Math.cos(p.anim)) * -0.8 : 0;
  const thrust = p.attacking ? Math.max(0, Math.sin(p.anim * 1.6)) * 3 : 0;
  ctx.translate(0, bob);

  const leg = (k: 1 | -1, col: string) => {
    const fx = swing * k;
    const knee = { x: k * 0.6 + fx * 0.55 + 0.8, y: -4.6 - (k === 1 ? lift : 0) };
    ctx.beginPath();
    ctx.moveTo(k * 1.1, -9.2);
    ctx.lineTo(knee.x, knee.y);
    ctx.lineTo(fx, -1.2);
    inkStroke(ctx, 3.3, col);
    if (p.faction === 'allied' && !fl) {
      // Canvas leggings over the boot.
      ctx.beginPath();
      ctx.moveTo(fx + (knee.x - fx) * 0.15, -1.6);
      ctx.lineTo(fx + (knee.x - fx) * 0.55, -3.4);
      inkStroke(ctx, 3.1, LEGGING);
    }
    // Boot with a forward toe.
    ctx.beginPath();
    ctx.ellipse(fx + 1.1, -0.7, 2.4, 1.3, 0, 0, Math.PI * 2);
    inkFill(ctx, fl ? FLASH : BOOT[p.faction], 0.9);
  };

  const body = (detail: boolean) => {
    // ── Back gear ──
    if (R === 'flamer') {
      for (const dx of [-10, -7.2]) {
        roundRect(ctx, dx, -18.5, 3.4, 10.5, 1.7);
        inkFill(ctx, fl ? FLASH : '#6B6455', 1.1);
        if (detail && !fl) {
          ctx.fillStyle = rgba('#F3EBD3', 0.45);
          ctx.fillRect(dx + 0.6, -17.5, 0.8, 8.4);
        }
      }
    } else if (R !== 'rifleman' && R !== 'soldier' && R !== 'officer' && R !== 'scout') {
      roundRect(ctx, -8.6, -17.6, 4.8, 7.6, 1.2);
      inkFill(ctx, fl ? FLASH : R === 'medic' ? PALETTE.parchmentDark : shade(WEBBING[p.faction], 0.05), 1.1);
      if (detail && !fl) {
        ctx.fillStyle = rgba('#F3EBD3', 0.25);
        ctx.fillRect(-8.2, -17.2, 4, 1.6);
      }
      if (R === 'para' || R === 'ranger') {
        // Blanket roll on top of the pack.
        roundRect(ctx, -9.2, -19.6, 6, 2.6, 1.3);
        inkFill(ctx, fl ? FLASH : '#7D7255', 0.9);
      }
    }
    if ((R === 'elite' && p.faction === 'axis') || R === 'pioneer' || R === 'engineer' || R === 'sapper') {
      ctx.beginPath();
      ctx.moveTo(-6.2, -9.5);
      ctx.lineTo(-9.2, -22);
      inkStroke(ctx, 1.4, fl ? FLASH : WOOD);
      ctx.beginPath();
      ctx.moveTo(-6.6, -10.4);
      ctx.lineTo(-5.4, -7.6);
      inkStroke(ctx, 2.6, fl ? FLASH : STEEL);
    }

    // ── Legs ──
    leg(-1, UD);
    leg(1, US);

    // ── Torso: tunic with cel-shaded far side ──
    roundRect(ctx, -4.9, -18.4, 9.8, 10.2, 2.6);
    inkFill(ctx, U, 1.1);
    if (detail) {
      ctx.save();
      roundRect(ctx, -4.9, -18.4, 9.8, 10.2, 2.6);
      ctx.clip();
      ctx.fillStyle = US;
      ctx.fillRect(sh > 0 ? 1.4 : -6, -19, 4.8, 11);
      ctx.fillRect(-6, -10.6, 12, 3);
      // A few hatch strokes in the shadow.
      ctx.strokeStyle = rgba(INK, 0.35);
      ctx.lineWidth = 0.6;
      for (let i = 0; i < 3; i++) {
        const hx = sh > 0 ? 2.4 + i * 1.2 : -2.4 - i * 1.2;
        ctx.beginPath();
        ctx.moveTo(hx, -16.5);
        ctx.lineTo(hx - sh * 1.4, -12.5);
        ctx.stroke();
      }
      ctx.restore();
      // Collar + pocket flaps.
      ctx.beginPath();
      ctx.moveTo(-1.8, -18.2);
      ctx.lineTo(0.4, -16.4);
      ctx.lineTo(2.6, -18.2);
      inkStroke(ctx, 0.8);
      ctx.beginPath();
      ctx.moveTo(-3.4, -15.2);
      ctx.lineTo(-1.2, -15.2);
      ctx.moveTo(1.4, -15.2);
      ctx.lineTo(3.6, -15.2);
      inkStroke(ctx, 0.7, rgba(INK, 0.7));
    }

    // ── Webbing: belt, pouches, braces ──
    if (!fl) {
      ctx.beginPath();
      ctx.rect(-4.9, -10.6, 9.8, 1.7);
      inkFill(ctx, WEBBING[p.faction], 0.7);
      if (detail) {
        for (const px of [-3.4, 1.8]) {
          ctx.beginPath();
          ctx.rect(px, -10.9, 2.2, 2.4);
          inkFill(ctx, shade(WEBBING[p.faction], 0.12), 0.6);
        }
        ctx.beginPath();
        ctx.moveTo(-2.8, -18);
        ctx.lineTo(-1.4, -10.6);
        ctx.moveTo(2.6, -18);
        ctx.lineTo(1.4, -10.6);
        inkStroke(ctx, 0.9, WEBBING[p.faction]);
        if (p.faction === 'axis' && R !== 'medic') {
          // Gas-mask canister on the hip.
          roundRect(ctx, -5.8, -10.6, 2.4, 4.6, 1.1);
          inkFill(ctx, '#4B524B', 0.6);
        }
      }
    }
    if (R === 'medic' && detail) {
      ctx.fillStyle = PALETTE.parchment;
      ctx.fillRect(-1.8, -16.4, 3.8, 2.8);
      ctx.fillStyle = PALETTE.crimson;
      ctx.fillRect(-0.3, -16.1, 0.9, 2.2);
      ctx.fillRect(-1.1, -15.4, 2.5, 0.8);
    }
    if (R === 'officer' && detail) {
      roundRect(ctx, -6.4, -11.4, 3.6, 3.6, 0.8);
      inkFill(ctx, WOOD, 0.7);
    }

    // ── Weapon ──
    const gx = thrust;
    if (weapon === 'rifle') {
      ctx.beginPath();
      ctx.moveTo(-4.4 + gx, -10);
      ctx.lineTo(0.6 + gx, -12.2);
      inkStroke(ctx, 2.6, fl ? FLASH : WOOD);
      ctx.beginPath();
      ctx.moveTo(0.2 + gx, -12);
      ctx.lineTo(11.4 + gx, p.attacking ? -14 : -16.2);
      inkStroke(ctx, 1.5, fl ? FLASH : STEEL);
      if (detail) {
        ctx.beginPath();
        ctx.moveTo(-3.6 + gx, -10.5);
        ctx.quadraticCurveTo(3 + gx, -10, 7 + gx, -14.4);
        inkStroke(ctx, 0.5, rgba(INK, 0.6));
      }
    } else if (weapon === 'smg') {
      ctx.beginPath();
      ctx.moveTo(-3.4 + gx, -10.4);
      ctx.lineTo(0.4 + gx, -12);
      inkStroke(ctx, 2.4, fl ? FLASH : p.faction === 'allied' ? WOOD : STEEL);
      ctx.beginPath();
      ctx.moveTo(0 + gx, -12);
      ctx.lineTo(7.6 + gx, -13.8);
      inkStroke(ctx, 2, fl ? FLASH : STEEL);
      if (p.faction === 'allied') {
        circle(ctx, 3 + gx, -11.2, 1.6);
        inkFill(ctx, fl ? FLASH : STEEL, 0.6);
      } else {
        ctx.beginPath();
        ctx.moveTo(3 + gx, -12.4);
        ctx.lineTo(3.4 + gx, -9.2);
        inkStroke(ctx, 1.2, fl ? FLASH : STEEL);
      }
    } else if (weapon === 'flamer') {
      ctx.beginPath();
      ctx.moveTo(-3 + gx, -11);
      ctx.lineTo(10.4 + gx, -13);
      inkStroke(ctx, 2.6, fl ? FLASH : '#55574F');
      if (detail) {
        circle(ctx, 11.4 + gx, -13, p.attacking ? 2.6 + Math.random() * 2 : 1.3);
        ctx.fillStyle = PALETTE.amber;
        ctx.fill();
      }
    } else if (weapon === 'pistol') {
      ctx.beginPath();
      ctx.moveTo(3.4 + gx, -13);
      ctx.lineTo(7.6 + gx, -14.4);
      inkStroke(ctx, 1.8, fl ? FLASH : STEEL);
    } else if (weapon === 'detector') {
      const sweep = Math.sin(p.anim * 0.8) * 2;
      ctx.beginPath();
      ctx.moveTo(2, -12);
      ctx.lineTo(12 + sweep, -0.4);
      inkStroke(ctx, 1.2, fl ? FLASH : STEEL);
      ellipse(ctx, 12.6 + sweep, -0.4, 3, 1.2);
      inkFill(ctx, fl ? FLASH : PALETTE.slateLight, 0.8);
    } else if (R === 'medic') {
      // Aid satchel in hand.
      roundRect(ctx, 3.4, -11.6, 3.6, 3, 0.8);
      inkFill(ctx, fl ? FLASH : PALETTE.parchmentDark, 0.7);
    }

    // ── Arm (sleeve + hand) ──
    ctx.beginPath();
    ctx.moveTo(0.8, -16.6);
    ctx.lineTo(2.6 + gx * 0.4, -13.6);
    ctx.lineTo(5 + gx * 0.7, -13);
    inkStroke(ctx, 2.9, US);
    circle(ctx, 5.6 + gx * 0.7, -13, 1.2);
    inkFill(ctx, fl ? FLASH : SKIN, 0.6);

    // ── Head ──
    circle(ctx, 1.5, -21, 3.3);
    inkFill(ctx, fl ? FLASH : SKIN, 1);
    if (detail && !fl) {
      ctx.save();
      circle(ctx, 1.5, -21, 3.3);
      ctx.clip();
      ctx.fillStyle = SKIN_SHADE;
      ctx.fillRect(sh > 0 ? 2 : -3, -24.5, 4, 7);
      // Shadow cast by the brim.
      ctx.fillStyle = rgba(INK, 0.35);
      ctx.fillRect(-2.5, -22.8, 8, 1.4);
      ctx.restore();
      // Eye + nose.
      ctx.fillStyle = INK;
      ctx.fillRect(3.2, -21.4, 0.9, 0.9);
      ctx.beginPath();
      ctx.moveTo(4.7, -21);
      ctx.lineTo(5.2, -19.8);
      ctx.lineTo(4.5, -19.6);
      inkStroke(ctx, 0.5);
    }

    // ── Headgear ──
    const cap = R === 'scout' || R === 'officer';
    ctx.beginPath();
    if (cap) {
      ctx.moveTo(-2.6, -21.6);
      ctx.quadraticCurveTo(1, R === 'officer' ? -27.6 : -25.2, 5, -23);
      ctx.lineTo(R === 'officer' ? 7.8 : 6.8, -21.8);
      ctx.lineTo(-2.8, -21);
      ctx.closePath();
    } else if (p.faction === 'allied') {
      ctx.moveTo(-3.4, -21);
      ctx.bezierCurveTo(-3.6, -27.4, 6.6, -27.4, 6.4, -21.2);
      ctx.lineTo(7.2, -20.8);
      ctx.lineTo(-4.2, -20.5);
      ctx.closePath();
    } else {
      ctx.moveTo(-5, -18);
      ctx.lineTo(-3.4, -21.2);
      ctx.bezierCurveTo(-3.2, -27, 6, -27, 6, -21.6);
      ctx.lineTo(6.4, -20.8);
      ctx.lineTo(-1.8, -20.6);
      ctx.lineTo(-3, -17.8);
      ctx.closePath();
    }
    inkFill(ctx, cap && !fl ? (R === 'officer' ? shade(H, -0.2) : U) : H, 1.2);
    if (detail && !fl) {
      // Dome highlight on the sunlit side + strap.
      ctx.save();
      ctx.clip();
      ctx.fillStyle = shade(H, -0.28);
      ctx.fillRect(sh > 0 ? 2.6 : -4, -28, 5, 8);
      ctx.restore();
      if (!cap) {
        ctx.beginPath();
        ctx.ellipse(sh > 0 ? -0.2 : 3, -24.6, 2.2, 1, -0.4 * sh, 0, Math.PI * 2);
        ctx.fillStyle = rgba('#F3EBD3', 0.45);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(3.8, -20.6);
        ctx.quadraticCurveTo(4.2, -17.8, 2.2, -17.9);
        inkStroke(ctx, 0.6, rgba(INK, 0.8));
      }
      if (R === 'officer') {
        ctx.fillStyle = PALETTE.parchment;
        ctx.fillRect(0.4, -25, 2.4, 1.1);
      }
      if (R === 'scout' && p.faction === 'axis') {
        ctx.beginPath();
        ctx.moveTo(-0.6, -23.4);
        ctx.lineTo(5.4, -23.4);
        inkStroke(ctx, 1.4, PALETTE.amber);
      }
      if (R === 'ranger') {
        ctx.fillStyle = PALETTE.oliveDark;
        for (const [hx, hy] of [[-1.5, -25], [1.5, -26], [4, -24.5], [-3, -23]] as const) {
          circle(ctx, hx, hy, 1.1);
          ctx.fill();
        }
      }
      if (R === 'medic') {
        circle(ctx, 1.2, -23.6, 2);
        ctx.fillStyle = PALETTE.parchment;
        ctx.fill();
        ctx.fillStyle = PALETTE.crimson;
        ctx.fillRect(0.8, -25, 0.8, 2.8);
        ctx.fillRect(-0.2, -24, 2.8, 0.8);
      }
    }
  };

  // Bold contour (weight swells on the shadow side), then the figure —
  // printed two-plate (off-register colour) when rendering into the cache.
  silhouette(ctx, 0.45, 0.55, INK, () => body(false), 1.3);
  if (plates) printPlates(ctx, () => body(true), 0.5, 0.4);
  else body(true);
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
  if (SILHOUETTE.on) return;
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
  if (SILHOUETTE.on) return;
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

/**
 * Light falloff across a rotated vehicle part: bright toward the world's
 * upper-left sun, dark away from it. Fills the current path (call right
 * after inkFill of a hull/turret path).
 */
function sheen(ctx: Ctx, heading: number, r: number, cx = 0, cy = 0): void {
  if (SILHOUETTE.on) return;
  const Lx = -0.7;
  const Ly = -0.7 / 0.78;
  const lx = Math.cos(heading) * Lx + Math.sin(heading) * Ly;
  const ly = -Math.sin(heading) * Lx + Math.cos(heading) * Ly;
  const n = Math.hypot(lx, ly) || 1;
  const ux = lx / n;
  const uy = ly / n;
  // Ink hatching over the half facing away from the sun (no smooth gradient).
  ctx.save();
  ctx.clip();
  const px = -uy;
  const py = ux;
  ctx.beginPath();
  ctx.moveTo(cx - ux * r * 0.15 + px * r * 2, cy - uy * r * 0.15 + py * r * 2);
  ctx.lineTo(cx - ux * r * 0.15 - px * r * 2, cy - uy * r * 0.15 - py * r * 2);
  ctx.lineTo(cx - ux * r * 3 - px * r * 2, cy - uy * r * 3 - py * r * 2);
  ctx.lineTo(cx - ux * r * 3 + px * r * 2, cy - uy * r * 3 + py * r * 2);
  ctx.closePath();
  ctx.clip();
  hatchShade(ctx, cx - r * 2, cy - r * 2, r * 4, r * 4, 0.32);
  ctx.restore();
}

/** Vehicles get the same bold outer contour as infantry. */
export function drawHalftrack(ctx: Ctx, x: number, y: number, v: VehiclePose): void {
  boldContour(ctx, () => drawHalftrackRaw(ctx, x, y, v), 1.4);
}
export function drawTank(ctx: Ctx, x: number, y: number, v: VehiclePose): void {
  boldContour(ctx, () => drawTankRaw(ctx, x, y, v), 1.4);
}
export function drawRecon(ctx: Ctx, x: number, y: number, v: VehiclePose): void {
  boldContour(ctx, () => drawReconRaw(ctx, x, y, v), 1.4);
}

function drawHalftrackRaw(ctx: Ctx, x: number, y: number, v: VehiclePose): void {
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
  sheen(ctx, v.heading, 20);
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

function drawTankRaw(ctx: Ctx, x: number, y: number, v: VehiclePose): void {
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
  // Hull (with extruded side wall).
  const dv = { x: Math.sin(v.heading) * 4 / 0.78, y: Math.cos(v.heading) * 4 / 0.78 };
  silhouette(ctx, dv.x, dv.y, shade(body, -0.55), () => {
    roundRect(ctx, -23, -10, 47, 20, 3);
    inkFill(ctx, body, 2.4);
  });
  roundRect(ctx, -23, -10, 47, 20, 3);
  inkFill(ctx, body, 2.4);
  sheen(ctx, v.heading, 22);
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
    sheen(ctx, v.heading, 11);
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
    sheen(ctx, v.heading, 11);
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
  const pad = 22;
  cached(ctx, `bag:${rx}:${ry}:${half}:${layers}:${cy}:${skipFront}`, -rx - pad, cy - ry - pad - 16, (rx + pad) * 2, (ry + pad) * 2 + 16, (c) =>
    bagRingRaw(c, rx, ry, half, layers, cy, skipFront),
  );
}

function bagRingRaw(ctx: Ctx, rx: number, ry: number, half: 'back' | 'front', layers: number, cy: number, skipFront: number): void {
  const n = 12;
  if (half === 'back') {
    // Dark dirt berm the bags are dug into, with an ambient-occlusion ring.
    const g = ctx.createRadialGradient(0, cy + 2, Math.min(rx, ry) * 0.6, 0, cy + 2, rx + 12);
    g.addColorStop(0, rgba(INK, 0));
    g.addColorStop(0.75, rgba(INK, 0.28));
    g.addColorStop(1, rgba(INK, 0));
    ellipse(ctx, 0, cy + 2, rx + 12, ry + 9);
    ctx.fillStyle = g;
    ctx.fill();
    drum(ctx, 0, cy - 1, rx + 7, ry + 5, 5, '#4A3D2E', BURLAP.berm, 1.6);
  }
  const courses = Math.max(2, layers) + (half === 'front' ? 1 : 0);
  const base = half === 'front' ? 5 : 0;
  for (let layer = 0; layer < courses; layer++) {
    const lift = base - layer * 5.2;
    // Lower courses are in shade; the top course catches the light.
    const tone = layer === courses - 1 ? BURLAP.base : layer === 0 && half === 'front' ? '#6E5E47' : '#7E6E54';
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + (layer % 2) * (Math.PI / n);
      const isBack = Math.sin(a) < 0;
      if ((half === 'back') !== isBack) continue;
      if (half === 'front' && skipFront > 0 && Math.abs(Math.cos(a)) < skipFront) continue;
      drawSandbag(ctx, Math.cos(a) * rx, cy + Math.sin(a) * ry + lift, 13, 8.5, i % 3 === 0 && layer === courses - 1 ? PALETTE.sand : tone);
    }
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

/** Opaque ground-shadow colour for silhouette passes (spot-black comic shadow). */
const GROUND_SHADOW = '#231c15';

// ── Static-part sprite cache ────────────────────────────────────────────────
// Sandbag walls, pits, berms and pillbox shells never change once built, but
// they are the most expensive things to draw. Render each variant once into a
// small offscreen bitmap (4 px per unit, crisp up to ~2.7× zoom) and blit it.
const CACHE_RES = 4;
const spriteCache = new Map<string, HTMLCanvasElement>();

function cached(ctx: Ctx, key: string, x0: number, y0: number, w: number, h: number, draw: (c: Ctx) => void): void {
  if (SILHOUETTE.on || typeof document === 'undefined') {
    draw(ctx);
    return;
  }
  const k = `${key}|b${HAND.boilOn ? HAND.boil : 0}`;
  let img = spriteCache.get(k);
  if (!img) {
    img = document.createElement('canvas');
    img.width = Math.ceil(w * CACHE_RES);
    img.height = Math.ceil(h * CACHE_RES);
    const c = img.getContext('2d')!;
    c.setTransform(CACHE_RES, 0, 0, CACHE_RES, -x0 * CACHE_RES, -y0 * CACHE_RES);
    // Two-plate print: off-register colour under the line art.
    printPlates(c, () => draw(c), 0.45, 0.35);
    spriteCache.set(k, img);
  }
  ctx.drawImage(img, x0, y0, w, h);
}

/**
 * A short vertical cylinder seen in 3/4 view: shaded front wall of height `h`
 * plus a lit elliptical top. Used for berms, gun mounts, cupolas and plates.
 */
function drum(ctx: Ctx, cx: number, cy: number, rx: number, ry: number, h: number, top: string, side: string, lw = 1.8): void {
  ctx.beginPath();
  ctx.moveTo(cx - rx, cy);
  ctx.lineTo(cx - rx, cy + h);
  ctx.ellipse(cx, cy + h, rx, ry, 0, Math.PI, 0, true);
  ctx.lineTo(cx + rx, cy);
  ctx.closePath();
  inkFill(ctx, side, lw);
  if (!SILHOUETTE.on) {
    ctx.save();
    ctx.clip();
    hatchShade(ctx, cx + rx * 0.25, cy - 2, rx, h + ry + 4, 0.42);
    ctx.restore();
  }
  ellipse(ctx, cx, cy, rx, ry);
  inkFill(ctx, top, lw);
  if (!SILHOUETTE.on && HAND.plate !== 'ink') {
    // Sunlit rim on the upper-left of the top.
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx * 0.86, ry * 0.8, 0, Math.PI * 1.05, Math.PI * 1.6);
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = rgba('#FFF3D6', 0.45);
    ctx.stroke();
  }
}

function crate(ctx: Ctx, x: number, y: number, w: number, h: number, color = '#6B5A3C'): void {
  // Right-hand side face for volume.
  ctx.beginPath();
  ctx.moveTo(x + w, y);
  ctx.lineTo(x + w + 3, y - 2.5);
  ctx.lineTo(x + w + 3, y + h - 2.5);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
  inkFill(ctx, shade(color, -0.35), 1.2);
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  inkFill(ctx, color, 1.6);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + 3, y - 2.5);
  ctx.lineTo(x + w + 3, y - 2.5);
  ctx.lineTo(x + w, y);
  ctx.closePath();
  inkFill(ctx, shade(color, 0.25), 1.2);
  ctx.beginPath();
  ctx.moveTo(x + 2, y + h / 2);
  ctx.lineTo(x + w - 2, y + h / 2);
  inkStroke(ctx, 0.8, rgba(PALETTE.parchment, 0.5));
}

/**
 * Gun carriage in foreshortened plan view, rotated toward `aim`, with real
 * depth: trails and wheels sit on the ground, while the barrel, shield and
 * breech ride on a mount above it. They cast an offset shadow onto the floor,
 * get an extruded underside, and use cylinder-shaded barrels.
 */
function gunPlan(
  ctx: Ctx,
  aim: number,
  recoil: number,
  color: string,
  opts: { barrel: number; shield: number; trails: boolean; brake: boolean; wheels: boolean; thick: number; rings?: number; lift?: number },
): void {
  const lift = opts.lift ?? 7;
  const dark = shade(color, -0.3);
  const back = recoil * 5;
  const t = opts.thick;
  const planned = (draw: () => void) => {
    ctx.save();
    ctx.scale(1, 0.62);
    ctx.rotate(aim);
    draw();
    ctx.restore();
  };
  const ground = () =>
    planned(() => {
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
        // Trail spades dug into the dirt.
        for (const sy of [-12, 12]) {
          ctx.beginPath();
          ctx.rect(-30, sy - 3, 5, 6);
          inkFill(ctx, shade(dark, -0.3), 1.2);
        }
      }
      if (opts.wheels) {
        for (const wy of [-15, 10]) {
          roundRect(ctx, -7, wy, 14, 5, 2.5);
          inkFill(ctx, '#2B2A26', 1.5);
          ctx.beginPath();
          ctx.moveTo(-5, wy + 1.5);
          ctx.lineTo(5, wy + 1.5);
          inkStroke(ctx, 0.8, rgba(PALETTE.parchment, 0.35));
        }
      }
    });
  const raised = () =>
    planned(() => {
      // Barrel: cylinder shading across its width.
      ctx.beginPath();
      ctx.rect(-6 - back, -t / 2, opts.barrel, t);
      if (!SILHOUETTE.on) {
        inkFill(ctx, color, 1.8);
        ctx.save();
        ctx.clip();
        hatchShade(ctx, -10 - back, t * 0.05, opts.barrel + 8, t, 0.45, false, 2.4);
        ctx.restore();
        ctx.beginPath();
        ctx.moveTo(-4 - back, -t / 2 + 1);
        ctx.lineTo(opts.barrel - 9 - back, -t / 2 + 1);
        inkStroke(ctx, 0.9, rgba('#FFF3D6', 0.55));
      } else inkFill(ctx, dark, 1.8);
      if (opts.rings && !SILHOUETTE.on) {
        for (let i = 0; i < opts.rings; i++) {
          ctx.fillStyle = PALETTE.parchment;
          ctx.fillRect(4 + i * 3 - back, -t / 2, 1.4, t);
        }
      }
      if (opts.brake) {
        ctx.beginPath();
        ctx.rect(opts.barrel - 8 - back, -t / 2 - 1.5, 5, t + 3);
        inkFill(ctx, dark, 1.4);
        // Muzzle bore.
        if (!SILHOUETTE.on) {
          ctx.beginPath();
          ctx.rect(opts.barrel - 4 - back, -t * 0.2, 1.2, t * 0.4);
          ctx.fillStyle = INK;
          ctx.fill();
        }
      }
      // Gun shield (thick, angled plate).
      ctx.beginPath();
      ctx.moveTo(2, -opts.shield);
      ctx.lineTo(6, -opts.shield * 0.3);
      ctx.lineTo(6, opts.shield * 0.3);
      ctx.lineTo(2, opts.shield);
      ctx.lineTo(-1, opts.shield);
      ctx.lineTo(-1, -opts.shield);
      ctx.closePath();
      inkFill(ctx, color, 2);
      if (!SILHOUETTE.on) {
        ctx.save();
        ctx.clip();
        hatchShade(ctx, -2, 0, 10, opts.shield + 2, 0.4);
        ctx.restore();
      }
      // Breech block + recuperator.
      ctx.beginPath();
      ctx.rect(-10 - back, -t * 0.8, 8, t * 1.6);
      inkFill(ctx, color, 1.6);
      ctx.beginPath();
      ctx.rect(-4 - back, -t / 2 - 2.2, 12, 2);
      inkFill(ctx, dark, 1);
    });

  // Shadows on the ground: carriage close, raised gun further down-right.
  silhouette(ctx, 3, 3, GROUND_SHADOW, ground);
  silhouette(ctx, 6, lift + 4, GROUND_SHADOW, raised);
  ground();
  // Mount / pedestal from the carriage up to the gun.
  drum(ctx, 0, -lift + 2, 5.5, 3.2, lift - 1, shade(color, -0.1), shade(color, -0.45), 1.4);
  ctx.save();
  ctx.translate(0, -lift);
  silhouette(ctx, 0, 2.8, shade(color, -0.6), raised);
  raised();
  ctx.restore();
}

/** Emplacements are drawn ~45% larger than their base geometry so they read on phones. */
export const TOWER_SCALE = 1.45;

/** Directional cast shadow (sun upper-left) + soft ambient-occlusion pool. */
function castShadow(ctx: Ctx): void {
  ellipse(ctx, 9, 9, 33, 18);
  ctx.fillStyle = rgba(INK, 0.3);
  ctx.fill();
  ellipse(ctx, 4, 5, 29, 15);
  ctx.fillStyle = rgba(INK, 0.2);
  ctx.fill();
}

/** One or two small helmeted crew who flinch back with each shot. */
function crew(ctx: Ctx, t: TowerState, count: number, dist: number, lift = 0): void {
  const ax = Math.cos(t.aim);
  const ay = Math.sin(t.aim) * 0.6;
  const kick = t.recoil * 3.5;
  for (let i = 0; i < count; i++) {
    const side = count === 1 ? 0 : i === 0 ? -1 : 1;
    const px = -ax * (dist + kick) - ay * side * 11;
    const py = -ay * (dist + kick) + ax * side * 7 + 3 + lift;
    drawInfantry(ctx, px, py, {
      faction: t.def.faction,
      role: i === 0 ? 'soldier' : 'rifleman',
      facing: ax >= 0 ? 1 : -1,
      anim: 0.4 + i,
      moving: false,
      attacking: t.recoil > 0.4,
      flash: false,
      scale: 0.66,
    });
  }
}

/** Brass-and-steel chevron rank badge tucked into the lower lip of the pad. */
function rankBadge(ctx: Ctx, tier: number, elite: boolean): void {
  const y = 23;
  const w = elite ? 30 : 24;
  const g = '#B8913A';
  ctx.beginPath();
  ctx.moveTo(-w / 2, y - 6);
  ctx.lineTo(w / 2, y - 6);
  ctx.lineTo(w / 2, y + 3);
  ctx.lineTo(0, y + 9);
  ctx.lineTo(-w / 2, y + 3);
  ctx.closePath();
  ctx.fillStyle = g;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = '#E2C36E';
  ctx.fillRect(-w / 2, y - 6, w, 2.6);
  hatchShade(ctx, -w / 2, y + 1, w, 9, 0.35, false, 2.2);
  ctx.restore();
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = '#5A6670';
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.strokeStyle = INK;
  ctx.stroke();
  const n = elite ? 3 : tier + 1;
  for (let i = 0; i < n; i++) {
    const cy = y - 3 + i * 3.2 - (n - 1) * 1.2;
    ctx.beginPath();
    ctx.moveTo(-6, cy);
    ctx.lineTo(0, cy + 3);
    ctx.lineTo(6, cy);
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = '#F3E7C2';
    ctx.stroke();
  }
  if (elite) {
    // Rocker star for Tier IV.
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 === 0 ? 3.4 : 1.4;
      ctx.lineTo(w / 2 - 4 + Math.cos(a) * r, y - 9 + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fillStyle = '#F3E7C2';
    ctx.fill();
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = INK;
    ctx.stroke();
  }
}

/** Which crew to draw (pillboxes, trenches and vehicle-mounted guns carry their own). */
function crewFor(t: TowerState): { count: number; dist: number; lift: number } | null {
  if (t.def.archetype === 'barracks') return null;
  const b = t.branch >= 0 ? t.def.branches[t.branch].id : null;
  if (b === 'twinmg' || b === 'flamm' || b === 'calliope' || b === 'hellcat' || b === 'jagdpanther' || b === 'quad50' || b === 'sniper') return null;
  if (t.defId === 'axis_rapid') return null;
  if (t.def.archetype === 'rapid') return null; // .50 cal / suppressor draw their own gunner
  if (t.def.archetype === 'artillery') return { count: 2, dist: 20, lift: 2 };
  return { count: 2, dist: 18, lift: 0 };
}

export function drawTower(ctx: Ctx, t: TowerState, time: number): void {
  const pop = 1 - t.buildAnim * 0.35;
  ctx.save();
  ctx.translate(t.pos.x, t.pos.y);
  ctx.save();
  ctx.scale(pop * TOWER_SCALE, pop * TOWER_SCALE);
  castShadow(ctx);
  const c = crewFor(t);
  if (t.branch >= 0) {
    drawTier4(ctx, t, time);
  } else {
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
  }
  if (c) crew(ctx, t, c.count, c.dist, c.lift);
  ctx.restore();
  rankBadge(ctx, t.tier, t.branch >= 0);
  ctx.restore();
}

/** A dug pit seen in 3/4: churned lip, sunlit back wall, sunken shadowed floor. */
function floor(ctx: Ctx, rx: number, ry: number, cy = 2): void {
  cached(ctx, `pit:${rx}:${ry}:${cy}`, -rx - 6, cy - ry - 6, rx * 2 + 12, ry * 2 + 12, (c) => floorRaw(c, rx, ry, cy));
}

function floorRaw(ctx: Ctx, rx: number, ry: number, cy: number): void {
  const depth = Math.max(5, ry * 0.6);
  ellipse(ctx, 0, cy, rx + 3.5, ry + 3);
  inkFill(ctx, PALETTE.mud, 1.6);
  ellipse(ctx, 0, cy, rx, ry);
  ctx.save();
  ctx.clip();
  // Back wall (earth face lit by the low sun).
  ctx.fillStyle = '#6A5642';
  ctx.fillRect(-rx, cy - ry, rx * 2, ry * 2);
  hatchShade(ctx, -rx, cy - ry * 0.2, rx * 2, ry, 0.3);
  // Strata lines on the wall.
  ctx.strokeStyle = rgba(INK, 0.35);
  ctx.lineWidth = 0.9;
  for (let k = 1; k <= 2; k++) {
    ctx.beginPath();
    ctx.ellipse(0, cy + k * 2.2, rx * 0.97, ry * 0.97, 0, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();
  }
  // Sunken floor.
  ellipse(ctx, 0, cy + depth, rx, ry);
  ctx.fillStyle = '#3A2D21';
  ctx.fill();
  // Shadow thrown by the near-left rim across the floor.
  ellipse(ctx, rx * 0.2, cy + depth - ry * 0.15, rx * 0.95, ry * 0.75);
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = hatch(ctx, INK, 3.5, 1);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.restore();
  ellipse(ctx, 0, cy, rx, ry);
  inkStroke(ctx, 2);
  // Front lip highlight.
  ctx.beginPath();
  ctx.ellipse(0, cy, rx, ry, 0, Math.PI * 0.15, Math.PI * 0.85);
  inkStroke(ctx, 1.2, rgba('#A8977A', 0.7));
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
  // Static earthworks cached per tier; only the pennant animates.
  cached(ctx, `trench:${t.tier}`, -42, -36, 84, 64, (c) => {
    // Dugout roof of logs.
    for (let i = 0; i < 3 + t.tier; i++) {
      const y = -12 - i * 4.5;
      roundRect(c, -22 + i, y, 26 - i * 2, 5, 2.5);
      inkFill(c, i % 2 ? PALETTE.mud : PALETTE.mudLight, 1.6);
      circle(c, -22 + i, y + 2.5, 2.4);
      inkFill(c, PALETTE.parchmentDark, 1.2);
    }
    // Zig-zag trench.
    const zig = [
      { x: -30, y: 6 }, { x: -16, y: -2 }, { x: -4, y: 8 }, { x: 10, y: 0 }, { x: 24, y: 8 }, { x: 32, y: 2 },
    ];
    const zpath = (dy: number) => {
      c.beginPath();
      zig.forEach((p, i) => (i ? c.lineTo(p.x, p.y + dy) : c.moveTo(p.x, p.y + dy)));
    };
    // Spoil parapet heaped along the front edge (raised, with a shaded face).
    zpath(9);
    inkStroke(c, 12, INK);
    zpath(9);
    inkStroke(c, 8.5, PALETTE.mud);
    zpath(7);
    inkStroke(c, 4, PALETTE.mudLight);
    // The cut: ink rim, sunlit back wall, dark floor.
    zpath(0);
    inkStroke(c, 16);
    zpath(-1.5);
    inkStroke(c, 11, '#6E5A44');
    zpath(2.2);
    inkStroke(c, 7.5, '#33271D');
    // Revetment planks.
    c.beginPath();
    zig.forEach((p, i) => (i ? c.lineTo(p.x, p.y - 4) : c.moveTo(p.x, p.y - 4)));
    inkStroke(c, 2.5, PALETTE.mudLight);
    c.setLineDash([3, 4]);
    c.beginPath();
    zig.forEach((p, i) => (i ? c.lineTo(p.x, p.y - 4) : c.moveTo(p.x, p.y - 4)));
    inkStroke(c, 2.6);
    c.setLineDash([]);
    // Helmets peeking out.
    for (const hx of [-16, 10]) {
      c.beginPath();
      c.arc(hx, 1, 4, Math.PI, 0);
      c.closePath();
      inkFill(c, HELMET.axis, 1.4);
    }
    // Parapet sandbags.
    for (let i = 0; i < 4 + t.tier; i++) drawSandbag(c, -20 + i * 10, 13, 12, 8, i % 2 ? PALETTE.sand : PALETTE.parchmentDark);
    if (t.tier >= 2) for (let i = 0; i < 4; i++) drawSandbag(c, -15 + i * 10, 8, 12, 8);
  });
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
  // Barrel (foreshortened) — its shadow lands on the pit floor below.
  const len = 22 + t.tier * 3 - t.recoil * 3;
  const ex = ax * len;
  const ey = -12 + ay * len * 0.6;
  ctx.beginPath();
  ctx.moveTo(-ax * 5 + 5, -1 - ay * 3);
  ctx.lineTo(ex + 5, ey + 11);
  inkStroke(ctx, 5, GROUND_SHADOW);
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
  const h = 21 + t.tier * 2;
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    pts.push({ x: Math.cos(a) * rx, y: Math.sin(a) * ry });
  }
  // Static concrete shell (cached per tier).
  cached(ctx, `pillbox:${t.tier}`, -rx - 10, -h - ry - 6, rx * 2 + 10 + h * 0.6 + 6, h + ry * 2 + 16 + h * 0.3, (c) => {
    // Long directional shadow swept from the base toward lower-right.
    c.fillStyle = GROUND_SHADOW;
    for (let k = 0; k <= 4; k++) {
      const ox = (k / 4) * h * 0.55;
      const oy = (k / 4) * h * 0.3;
      c.beginPath();
      pts.forEach((p, i) => (i ? c.lineTo(p.x + ox, p.y + oy) : c.moveTo(p.x + ox, p.y + oy)));
      c.closePath();
      c.fill();
    }
    // Earth piled against the base.
    ellipse(c, 0, 3, rx + 7, ry + 5);
    inkFill(c, PALETTE.mud, 1.6);
    // Side faces (front half), lit from the upper-left.
    const side = shade(PALETTE.concrete, -0.22);
    for (let i = 0; i < 6; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % 6];
      if ((a.y + b.y) / 2 <= 0) continue;
      c.beginPath();
      c.moveTo(a.x, a.y - h);
      c.lineTo(b.x, b.y - h);
      c.lineTo(b.x, b.y);
      c.lineTo(a.x, a.y);
      c.closePath();
      const faceTone = i === 0 ? shade(side, -0.28) : i === 1 ? shade(side, -0.1) : shade(side, 0.12);
      inkFill(c, faceTone, 2);
      c.save();
      c.clip();
      if (i === 0) hatchShade(c, -60, -h - 30, 120, h + 60, 0.42, true);
      else if (i === 1) hatchShade(c, -60, -h - 30, 120, h + 60, 0.3);
      hatchShade(c, -60, a.y - h * 0.35, 120, h, 0.2);
      c.restore();
      // Firing slit.
      c.beginPath();
      c.moveTo(a.x * 0.85 + b.x * 0.15, a.y * 0.85 + b.y * 0.15 - h * 0.62);
      c.lineTo(a.x * 0.15 + b.x * 0.85, a.y * 0.15 + b.y * 0.85 - h * 0.62);
      inkStroke(c, 4);
      // Lit lower lip of the embrasure.
      c.beginPath();
      c.moveTo(a.x * 0.85 + b.x * 0.15, a.y * 0.85 + b.y * 0.15 - h * 0.62 + 2.4);
      c.lineTo(a.x * 0.15 + b.x * 0.85, a.y * 0.15 + b.y * 0.85 - h * 0.62 + 2.4);
      inkStroke(c, 1, rgba('#E6DEC8', 0.5));
    }
    // Top face.
    c.beginPath();
    pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y - h) : c.moveTo(p.x, p.y - h)));
    c.closePath();
    inkFill(c, shade(PALETTE.concrete, 0.12), 2.4);
    // Bevel highlight on the sunlit upper-left roof edges.
    c.beginPath();
    c.moveTo(pts[3].x + 2, pts[3].y - h + 1);
    c.lineTo(pts[4].x + 1, pts[4].y - h + 2);
    c.lineTo(pts[5].x - 1, pts[5].y - h + 2);
    inkStroke(c, 1.6, rgba('#F3EBD3', 0.6));
    c.beginPath();
    pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y - h) : c.moveTo(p.x, p.y - h)));
    c.closePath();
    // Board-form lines & camo.
    c.save();
    c.clip();
    c.strokeStyle = rgba(INK, 0.25);
    c.lineWidth = 1;
    for (let x = -rx; x < rx; x += 6) {
      c.beginPath();
      c.moveTo(x, -h - ry);
      c.lineTo(x + 4, -h + ry);
      c.stroke();
    }
    if (t.tier >= 1) {
      c.fillStyle = rgba(PALETTE.olive, 0.7);
      for (const [cx, cy, r] of [[-12, -h - 4, 7], [10, -h + 5, 6], [4, -h - 8, 5]] as const) {
        ellipse(c, cx, cy, r, r * 0.6);
        c.fill();
      }
    }
    c.restore();
  });
  // Tobruk cupola with MG.
  const ax = Math.cos(t.aim);
  const ay = Math.sin(t.aim);
  drum(ctx, 0, -h - 4, 9, 5.5, 4, shade(PALETTE.concrete, 0.05), shade(PALETTE.concrete, -0.3), 2);
  ellipse(ctx, 0, -h - 4, 5.5, 3.2);
  inkFill(ctx, INK, 1);
  // MG barrel shadow across the roof.
  const sl = 20 + t.tier * 2;
  ctx.beginPath();
  ctx.moveTo(3, -h + 2);
  ctx.lineTo(3 + ax * sl, -h + 2 + ay * sl * 0.6);
  inkStroke(ctx, 3.5, rgba(INK, 0.35));
  ctx.beginPath();
  ctx.arc(-ax * 2, -h - 6, 4, Math.PI, 0);
  ctx.closePath();
  inkFill(ctx, HELMET.axis, 1.3);
  const len = 20 + t.tier * 2 - t.recoil * 2.5;
  ctx.beginPath();
  ctx.moveTo(0, -h - 7);
  ctx.lineTo(ax * len, -h - 7 + ay * len * 0.6);
  inkStroke(ctx, 5);
  ctx.beginPath();
  ctx.moveTo(0, -h - 7);
  ctx.lineTo(ax * len, -h - 7 + ay * len * 0.6);
  inkStroke(ctx, 2.4, PALETTE.slateLight);
  if (t.tier >= 2) {
    ctx.beginPath();
    ctx.moveTo(-ay * 3.5, -h - 8 + ax * 2);
    ctx.lineTo(ax * len - ay * 3.5, -h - 8 + ax * 2 + ay * len * 0.6);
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
  // Tube pointing up toward the aim side; it throws a long shadow down-right.
  const ax = Math.cos(t.aim);
  const ay = Math.sin(t.aim);
  const jump = t.recoil * 3;
  const tip = { x: 4 + ax * 9, y: -24 - jump + ay * 4 };
  ctx.beginPath();
  ctx.moveTo(6, 5);
  ctx.lineTo(6 + 18 + ax * 5, 5 + 9);
  inkStroke(ctx, 6 + t.tier, GROUND_SHADOW);
  // Baseplate.
  drum(ctx, 4, 3, 7.5, 3.2, 2.2, PALETTE.slateLight, PALETTE.slate, 1.4);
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

/** Raised earth gun-berm: a ring mound with a shaded front face, pit inside. */
function earthBerm(ctx: Ctx, rx: number, ry: number): void {
  cached(ctx, `berm:${rx}:${ry}`, -rx - 12, -ry - 10, rx * 2 + 24, ry * 2 + 28, (c) => {
    drum(c, 0, 0, rx + 7, ry + 5.5, 7, PALETTE.mudLight, PALETTE.mud, 2.2);
    floorRaw(c, rx - 1, ry - 1.5, 0);
  });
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
  ctx.restore();
  drum(ctx, 0, -3, 10, 6.2, 5, shade(body, -0.05), shade(body, -0.4), 2);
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
  ellipse(ctx, 0, 0, 29 + pulse * 2, 17 + pulse);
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

// ── Phase 2 armour: recon cars, rocket carriers, heavy and super-heavy tanks ─

function seeded(seed: number, n: number): number {
  return ((Math.sin(seed * 12.9898 + n * 78.233) * 43758.5453) % 1 + 1) % 1;
}

function camo(ctx: Ctx, v: VehiclePose, w: number, h: number): void {
  if (v.flash || SILHOUETTE.on) return;
  ctx.fillStyle = rgba(VEHICLE_CAMO[v.faction], v.faction === 'axis' ? 0.75 : 0.45);
  for (let i = 0; i < 6; i++) {
    ellipse(ctx, -w / 2 + seeded(v.seed, i) * w, -h / 2 + seeded(v.seed, i + 9) * h, 3 + seeded(v.seed, i + 3) * 5, 2 + seeded(v.seed, i + 5) * 3, seeded(v.seed, i + 7) * 3);
    ctx.fill();
  }
}

/** Wheeled armoured car (M8 Greyhound / Sd.Kfz. 222). */
function drawReconRaw(ctx: Ctx, x: number, y: number, v: VehiclePose): void {
  const body = v.flash ? FLASH : VEHICLE[v.faction];
  ctx.save();
  ctx.translate(x, y - 4);
  ctx.scale(1, 0.78);
  ctx.rotate(v.heading);
  roundRect(ctx, -17, -9, 38, 22, 5);
  ctx.fillStyle = rgba(INK, 0.35);
  ctx.save();
  ctx.translate(3, 4);
  ctx.fill();
  ctx.restore();
  // Wheels (spin with distance).
  for (const wx of [-12, 0, 12]) {
    for (const wy of [-11, 7.5]) {
      if (v.faction === 'axis' && wx === 0) continue;
      roundRect(ctx, wx - 4, wy, 8, 4, 2);
      inkFill(ctx, '#2B2A26', 1.4);
      ctx.beginPath();
      const ph = (v.tread * 0.5) % 6;
      ctx.moveTo(wx - 3 + ((ph + 6) % 6), wy);
      ctx.lineTo(wx - 3 + ((ph + 6) % 6), wy + 4);
      inkStroke(ctx, 0.8, rgba(PALETTE.parchment, 0.4));
    }
  }
  // Faceted hull.
  ctx.beginPath();
  ctx.moveTo(-17, -7);
  ctx.lineTo(10, -8);
  ctx.lineTo(19, -4);
  ctx.lineTo(19, 4);
  ctx.lineTo(10, 8);
  ctx.lineTo(-17, 7);
  ctx.closePath();
  inkFill(ctx, body, 2.1);
  sheen(ctx, v.heading, 18);
  ctx.save();
  ctx.clip();
  camo(ctx, v, 36, 16);
  ctx.restore();
  // Small turret / open-top hex turret with 20mm.
  if (v.faction === 'allied') {
    circle(ctx, -1, 0, 6.5);
    inkFill(ctx, shade(body, 0.05), 1.8);
    ctx.beginPath();
    ctx.rect(4, -1.3, 14, 2.6);
    inkFill(ctx, shade(body, -0.3), 1.3);
  } else {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) ctx.lineTo(-1 + Math.cos((i / 6) * Math.PI * 2) * 7, Math.sin((i / 6) * Math.PI * 2) * 7);
    ctx.closePath();
    inkFill(ctx, shade(body, -0.45), 1.8);
    ctx.beginPath();
    ctx.rect(4, -1, 12, 2);
    inkFill(ctx, shade(body, -0.3), 1.2);
  }
  insignia(ctx, v.faction, -11, 0, 2.6);
  ctx.restore();
}

interface HullOpts {
  len: number;
  wid: number;
  barrel: number;
  turret: 'round' | 'box' | 'wedge' | 'none';
  turretR: number;
  brake: boolean;
  doubleTracks?: boolean;
  rack?: boolean;
  skirts?: boolean;
}

function drawHull(ctx: Ctx, x: number, y: number, v: VehiclePose, o: HullOpts): void {
  const body = v.flash ? FLASH : VEHICLE[v.faction];
  const dark = shade(body, -0.25);
  const L = o.len;
  const W = o.wid;
  ctx.save();
  ctx.translate(x, y - 6);
  ctx.scale(1, 0.78);
  ctx.rotate(v.heading);
  const tw = o.doubleTracks ? 14 : 8;
  ctx.save();
  ctx.translate(5, 7);
  roundRect(ctx, -L / 2 - 2, -W / 2 - tw, L + 4, W + tw * 2, 6);
  ctx.fillStyle = rgba(INK, 0.38);
  ctx.fill();
  ctx.restore();
  // Tracks.
  if (o.doubleTracks) {
    track(ctx, -L / 2, -W / 2 - 14, L, 7, v.tread);
    track(ctx, -L / 2, -W / 2 - 7, L, 7, v.tread);
    track(ctx, -L / 2, W / 2, L, 7, v.tread);
    track(ctx, -L / 2, W / 2 + 7, L, 7, v.tread);
  } else {
    track(ctx, -L / 2, -W / 2 - 8, L, 8, v.tread);
    track(ctx, -L / 2, W / 2, L, 8, v.tread);
  }
  if (o.skirts) {
    for (const sy of [-W / 2 - 9.5, W / 2 + 5]) {
      ctx.beginPath();
      ctx.rect(-L / 2 + 5, sy, L - 10, 4.5);
      inkFill(ctx, dark, 1.5);
    }
  }
  // Hull side wall (extruded straight down on screen) for real thickness.
  const dv = { x: Math.sin(v.heading) * 4.5 / 0.78, y: Math.cos(v.heading) * 4.5 / 0.78 };
  silhouette(ctx, dv.x, dv.y, shade(body, -0.55), () => {
    roundRect(ctx, -L / 2 + 1, -W / 2, L - 2, W, 3);
    inkFill(ctx, body, 2.6);
  });
  roundRect(ctx, -L / 2 + 1, -W / 2, L - 2, W, 3);
  inkFill(ctx, body, 2.6);
  sheen(ctx, v.heading, L / 2);
  ctx.save();
  ctx.clip();
  camo(ctx, v, L, W);
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = hatch(ctx, INK, 3, 1);
  ctx.fillRect(-L / 2, W / 2 - 6, L, 6);
  ctx.restore();
  // Engine grille.
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    ctx.moveTo(-L / 2 + 4 + i * 2.8, -W / 2 + 4);
    ctx.lineTo(-L / 2 + 4 + i * 2.8, W / 2 - 4);
  }
  inkStroke(ctx, 1);
  // Barrel.
  const bx = o.turret === 'none' ? L / 2 - 6 : 3;
  ctx.beginPath();
  ctx.rect(bx, -2.3, o.barrel, 4.6);
  inkFill(ctx, dark, 1.8);
  if (o.brake) {
    ctx.beginPath();
    ctx.rect(bx + o.barrel - 2, -3.6, 5, 7.2);
    inkFill(ctx, dark, 1.5);
  }
  // Turret / casemate.
  const r = o.turretR;
  if (o.turret === 'round') {
    ellipse(ctx, 0, 0, r * 1.15, r);
    inkFill(ctx, body, 2.4);
    sheen(ctx, v.heading, r * 1.1);
  } else if (o.turret === 'box') {
    roundRect(ctx, -r, -r * 0.9, r * 2, r * 1.8, 2);
    inkFill(ctx, body, 2.4);
    sheen(ctx, v.heading, r * 1.1);
  } else if (o.turret === 'wedge') {
    ctx.beginPath();
    ctx.moveTo(-r * 1.2, -r);
    ctx.lineTo(r * 0.7, -r * 0.8);
    ctx.lineTo(r * 1.1, -r * 0.35);
    ctx.lineTo(r * 1.1, r * 0.35);
    ctx.lineTo(r * 0.7, r * 0.8);
    ctx.lineTo(-r * 1.2, r);
    ctx.closePath();
    inkFill(ctx, body, 2.4);
    sheen(ctx, v.heading, r * 1.1);
  } else {
    // Casemate superstructure.
    ctx.beginPath();
    ctx.moveTo(-L * 0.3, -W * 0.4);
    ctx.lineTo(L * 0.35, -W * 0.3);
    ctx.lineTo(L * 0.42, 0);
    ctx.lineTo(L * 0.35, W * 0.3);
    ctx.lineTo(-L * 0.3, W * 0.4);
    ctx.closePath();
    inkFill(ctx, shade(body, 0.08), 2.2);
    sheen(ctx, v.heading, L * 0.4);
  }
  if (o.turret !== 'none') {
    ctx.beginPath();
    ctx.moveTo(-r * 0.8, -r * 0.6);
    ctx.lineTo(r * 0.5, -r * 0.55);
    inkStroke(ctx, 1.4, rgba(PALETTE.parchment, 0.35));
    circle(ctx, -r * 0.45, -r * 0.2, r * 0.32);
    inkFill(ctx, dark, 1.3);
  }
  if (o.rack) {
    // Rocket rack: grid of tubes over the turret.
    roundRect(ctx, -r * 0.9, -r * 1.5, r * 2.1, r * 3, 1.5);
    inkFill(ctx, shade(body, -0.35), 1.8);
    ctx.fillStyle = INK;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++) {
      circle(ctx, -r * 0.6 + i * r * 0.5, -r * 1.25 + j * r * 0.5, 1.1);
      ctx.fill();
    }
  }
  insignia(ctx, v.faction, -L * 0.22, W * 0.25, 3);
  ctx.restore();
}

export function drawArmor(ctx: Ctx, x: number, y: number, v: VehiclePose, kind: 'rocket' | 'heavy' | 'boss'): void {
  boldContour(ctx, () => drawArmorRaw(ctx, x, y, v, kind), 1.4);
}

function drawArmorRaw(ctx: Ctx, x: number, y: number, v: VehiclePose, kind: 'rocket' | 'heavy' | 'boss'): void {
  const ax = v.faction === 'axis';
  if (kind === 'rocket') {
    drawHull(ctx, x, y, v, { len: 46, wid: 20, barrel: ax ? 0 : 22, turret: ax ? 'box' : 'round', turretR: 9, brake: false, rack: true, skirts: ax });
  } else if (kind === 'heavy') {
    drawHull(ctx, x, y, v, ax
      ? { len: 56, wid: 26, barrel: 40, turret: 'box', turretR: 13, brake: true }
      : { len: 56, wid: 24, barrel: 42, turret: 'round', turretR: 12, brake: true });
  } else {
    drawHull(ctx, x, y, v, ax
      ? { len: 70, wid: 30, barrel: 52, turret: 'wedge', turretR: 15, brake: true, skirts: true }
      : { len: 70, wid: 28, barrel: 36, turret: 'none', turretR: 0, brake: true, doubleTracks: true });
  }
}

// ── Tier-4 tower silhouettes ────────────────────────────────────────────────

function camoNet(ctx: Ctx, rx: number, ry: number, cy: number, seed: number): void {
  ellipse(ctx, 0, cy, rx, ry);
  ctx.save();
  ctx.clip();
  ctx.globalAlpha = 0.7;
  ctx.fillStyle = hatch(ctx, PALETTE.oliveDark, 3, 1.3, true);
  ctx.fillRect(-rx, cy - ry, rx * 2, ry * 2);
  ctx.restore();
  ellipse(ctx, 0, cy, rx, ry);
  inkStroke(ctx, 1.6);
  for (let i = 0; i < 16; i++) {
    const a = seeded(seed, i) * Math.PI * 2;
    const r = Math.sqrt(seeded(seed, i + 20));
    circle(ctx, Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r, 1.6 + seeded(seed, i + 40) * 1.6);
    ctx.fillStyle = i % 3 === 0 ? PALETTE.oliveLight : '#2F3A2C';
    ctx.fill();
  }
}

function plan(ctx: Ctx, cy: number, aim: number, draw: () => void): void {
  ctx.save();
  ctx.translate(0, cy);
  ctx.scale(1, 0.62);
  ctx.rotate(aim);
  draw();
  ctx.restore();
}

function tube(ctx: Ctx, x1: number, y1: number, x2: number, y2: number, w: number, color: string): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  inkStroke(ctx, w + 2.6);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  inkStroke(ctx, w, color);
}

export function drawTier4(ctx: Ctx, t: TowerState, time: number): void {
  const b = t.def.branches[t.branch].id;
  const back = t.recoil * 5;
  switch (b) {
    case 'rangers': {
      foxhole(ctx, t, time);
      camoNet(ctx, 30, 17, -6, t.id + 3);
      break;
    }
    case 'engineers': {
      bagRing(ctx, 30, 17, 'back', 2);
      floor(ctx, 22, 11);
      // Timber A-frame dugout.
      ctx.beginPath();
      ctx.moveTo(-20, -2);
      ctx.lineTo(-6, -24);
      ctx.lineTo(8, -2);
      ctx.closePath();
      inkFill(ctx, PALETTE.mud, 2.2);
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(-17 + i * 3.5, -6 - i * 4.5);
        ctx.lineTo(5 - i * 3.5, -6 - i * 4.5);
        inkStroke(ctx, 1.2, PALETTE.mudLight);
      }
      // Wire spool + mine crate.
      circle(ctx, 14, -6, 6);
      inkFill(ctx, PALETTE.mudDark, 1.6);
      ctx.beginPath();
      ctx.ellipse(14, -6, 4, 4, 0, 0, Math.PI * 2);
      ctx.setLineDash([1.5, 1.5]);
      inkStroke(ctx, 1.2, PALETTE.slateLight);
      ctx.setLineDash([]);
      crate(ctx, -24, -10, 10, 7, '#5E6640');
      ctx.fillStyle = PALETTE.parchment;
      ctx.font = '5px sans-serif';
      ctx.fillText('TNT', -22.5, -5);
      bagRing(ctx, 30, 17, 'front', 2, 0, 0);
      break;
    }
    case 'sturm': {
      trench(ctx, t, time);
      // Grenade crate with stick grenades.
      crate(ctx, -28, -16, 12, 8, '#4F5550');
      for (let i = 0; i < 4; i++) {
        tube(ctx, -25 + i * 3, -16, -26 + i * 3.4, -23, 1.2, PALETTE.mudLight);
        circle(ctx, -26 + i * 3.4, -24, 1.8);
        inkFill(ctx, '#4F5550', 1);
      }
      break;
    }
    case 'sspioneer': {
      // Low concrete dugout.
      ctx.beginPath();
      ctx.moveTo(-26, 4);
      ctx.lineTo(-20, -16);
      ctx.lineTo(18, -16);
      ctx.lineTo(26, 4);
      ctx.closePath();
      inkFill(ctx, PALETTE.concrete, 2.4);
      ctx.beginPath();
      ctx.rect(-12, -9, 24, 6);
      inkFill(ctx, INK, 1.2);
      // Panzerfausts leaning on the wall.
      for (let i = 0; i < 3; i++) {
        tube(ctx, 18 + i * 4, 8, 14 + i * 4, -14, 1.8, '#5F6660');
        ellipse(ctx, 14 + i * 4, -16, 2.6, 3.4);
        inkFill(ctx, '#3D4A3A', 1.2);
      }
      crate(ctx, -26, 4, 11, 7, '#4F5550');
      pennant(ctx, -18, -14, PALETTE.crimson, time + t.id, 4);
      break;
    }
    case 'quad50': {
      drawHalftrack(ctx, 0, 6, { faction: 'allied', heading: -0.15, tread: 0, flash: false, seed: t.id });
      plan(ctx, -8, t.aim, () => {
        circle(ctx, 0, 0, 9);
        inkFill(ctx, PALETTE.slate, 2);
        for (const [dy, dx] of [[-6, 0], [-2, 3], [2, 3], [6, 0]] as const) {
          ctx.beginPath();
          ctx.rect(4 + dx - back * 0.4, dy - 1.4, 22, 2.8);
          inkFill(ctx, PALETTE.slateLight, 1.2);
        }
        roundRect(ctx, -10, -4, 7, 8, 1);
        inkFill(ctx, HELMET.allied, 1.2);
      });
      break;
    }
    case 'suppressor': {
      bagRing(ctx, 29, 16, 'back', 3);
      floor(ctx, 21, 10);
      // Water can + hose.
      roundRect(ctx, -20, -14, 7, 9, 1.5);
      inkFill(ctx, '#5E6640', 1.4);
      const ax = Math.cos(t.aim);
      const ay = Math.sin(t.aim);
      ctx.beginPath();
      ctx.moveTo(-16, -10);
      ctx.quadraticCurveTo(-8, -2, ax * 8, -12 + ay * 5);
      inkStroke(ctx, 1.4, PALETTE.mudDark);
      // Water-jacketed Browning.
      const len = 30 - back * 0.6;
      tube(ctx, -ax * 6, -13 - ay * 3, ax * len, -13 + ay * len * 0.6, 5.5, PALETTE.slate);
      tube(ctx, ax * (len - 4), -13 + ay * (len - 4) * 0.6, ax * (len + 4), -13 + ay * (len + 4) * 0.6, 2, PALETTE.slateLight);
      bagRing(ctx, 29, 16, 'front', 3, 0, 0);
      break;
    }
    case 'wp': {
      bagRing(ctx, 29, 17, 'back', 2);
      floor(ctx, 22, 11);
      // WP shells with white tips.
      for (let i = 0; i < 4; i++) {
        roundRect(ctx, -24 + i * 4, -14, 3.2, 9, 1.4);
        inkFill(ctx, '#5E6640', 1);
        circle(ctx, -22.4 + i * 4, -14, 1.6);
        ctx.fillStyle = PALETTE.parchment;
        ctx.fill();
      }
      const ax = Math.cos(t.aim) * 8;
      for (const ox of [-3, 9]) {
        tube(ctx, ox, 3, ox + ax, -24 - t.recoil * 3, 4.5, PALETTE.slateLight);
      }
      // Drifting phosphorus wisp.
      const w = (time * 0.6 + t.id) % 1;
      ctx.globalAlpha = 0.5 * (1 - w);
      circle(ctx, 6 + w * 8, -30 - w * 16, 4 + w * 6);
      inkFill(ctx, PALETTE.parchment, 1);
      ctx.globalAlpha = 1;
      bagRing(ctx, 29, 17, 'front', 2, 0, 0);
      break;
    }
    case 'calliope': {
      ctx.save();
      ctx.translate(0, 8);
      ctx.scale(0.85, 0.85);
      drawHull(ctx, 0, 0, { faction: 'allied', heading: t.aim, tread: 0, flash: false, seed: t.id }, { len: 46, wid: 20, barrel: 20, turret: 'round', turretR: 9, brake: false, rack: true });
      ctx.restore();
      break;
    }
    case 'hellcat': {
      ctx.save();
      ctx.translate(0, 8);
      ctx.scale(0.82, 0.82);
      drawHull(ctx, 0, 0, { faction: 'allied', heading: t.aim, tread: 0, flash: false, seed: t.id }, { len: 46, wid: 20, barrel: 36 - back, turret: 'round', turretR: 10, brake: true });
      ctx.restore();
      // Open-top turret interior.
      plan(ctx, 2, t.aim, () => {
        ellipse(ctx, -1, 0, 6, 5);
        inkFill(ctx, INK, 1);
      });
      break;
    }
    case 'sniper': {
      // Brush hide.
      for (const [hx, hy, r] of [[-14, -2, 12], [2, -8, 14], [16, -1, 11], [0, 4, 12]] as const) {
        circle(ctx, hx, hy, r + 2.5);
        ctx.fillStyle = INK;
        ctx.fill();
      }
      for (const [hx, hy, r] of [[-14, -2, 12], [2, -8, 14], [16, -1, 11], [0, 4, 12]] as const) {
        circle(ctx, hx, hy, r);
        ctx.fillStyle = '#323C2B';
        ctx.fill();
        circle(ctx, hx - r * 0.3, hy - r * 0.35, r * 0.45);
        ctx.fillStyle = rgba(PALETTE.oliveLight, 0.6);
        ctx.fill();
      }
      const ax = Math.cos(t.aim);
      const ay = Math.sin(t.aim);
      tube(ctx, ax * 4, -6 + ay * 2, ax * 34, -6 + ay * 20, 1.4, PALETTE.mudDark);
      // Scope glint.
      if (Math.sin(time * 2.3 + t.id) > 0.92) {
        circle(ctx, ax * 10, -8 + ay * 6, 3);
        ctx.fillStyle = '#FFF3D6';
        ctx.fill();
      }
      break;
    }
    case 'twinmg': {
      pillbox(ctx, { ...t, tier: 2 });
      // Armoured shield plate.
      ctx.beginPath();
      ctx.moveTo(-22, -14);
      ctx.lineTo(22, -14);
      ctx.lineTo(18, -6);
      ctx.lineTo(-18, -6);
      ctx.closePath();
      inkFill(ctx, shade(PALETTE.concrete, -0.4), 1.8);
      break;
    }
    case 'flamm': {
      // Concrete casemate: a raised drum with a domed cap and a firing port.
      ellipse(ctx, 6, 8, 30, 16);
      ctx.fillStyle = GROUND_SHADOW;
      ctx.fill();
      drum(ctx, 0, -6, 25, 14, 10, PALETTE.concrete, shade(PALETTE.concrete, -0.25), 2.4);
      ctx.beginPath();
      ctx.ellipse(0, -6, 22, 16, 0, Math.PI, 0);
      ctx.closePath();
      inkFill(ctx, shade(PALETTE.concrete, 0.1), 2.2);
      ctx.save();
      ctx.clip();
      hatchShade(ctx, 2, -24, 24, 20, 0.35);
      ctx.restore();
      ctx.beginPath();
      ctx.ellipse(0, -1, 14, 3, 0, 0, Math.PI);
      inkStroke(ctx, 3.5);
      // Fuel tanks.
      for (const fx of [-20, -14]) {
        roundRect(ctx, fx, -16, 5, 14, 2.4);
        inkFill(ctx, '#6B6455', 1.4);
      }
      const ax = Math.cos(t.aim);
      const ay = Math.sin(t.aim);
      tube(ctx, 0, -12, ax * 24, -12 + ay * 14, 3, PALETTE.slateLight);
      // Pilot light.
      const glow = 2.2 + Math.sin(time * 18 + t.id) * 0.8;
      circle(ctx, ax * 27, -12 + ay * 16, glow + 2);
      ctx.fillStyle = rgba(PALETTE.amber, 0.35);
      ctx.fill();
      circle(ctx, ax * 27, -12 + ay * 16, glow);
      ctx.fillStyle = PALETTE.amber;
      ctx.fill();
      break;
    }
    case 'nebel': {
      earthBerm(ctx, 26, 14);
      plan(ctx, -2, t.aim, () => {
        for (const wy of [-13, 9]) {
          roundRect(ctx, -6, wy, 12, 4, 2);
          inkFill(ctx, '#2B2A26', 1.4);
        }
        ctx.beginPath();
        ctx.moveTo(-4, 0);
        ctx.lineTo(-24, 0);
        inkStroke(ctx, 4);
      });
      // Six-barrel cluster raised on its cradle; each tube is a short cylinder.
      const ax = Math.cos(t.aim) * 6;
      const ay = Math.sin(t.aim) * 3.7;
      ellipse(ctx, ax + 9, ay + 4, 15, 8);
      ctx.fillStyle = GROUND_SHADOW;
      ctx.fill();
      drum(ctx, 0, -6, 4, 2.4, 6, '#4F5550', '#2F3430', 1.2);
      const tubes = [0, 1, 2, 3, 4, 5]
        .map((i) => ({ x: ax + Math.cos((i / 6) * Math.PI * 2) * 6.5, y: ay - 12 + Math.sin((i / 6) * Math.PI * 2) * 4 }))
        .sort((a, b) => a.y - b.y);
      for (const tb of tubes) {
        drum(ctx, tb.x, tb.y - t.recoil * 2, 4, 2.6, 7, shade(FACTIONS.axis.uniform, 0.15), shade(FACTIONS.axis.uniform, -0.35), 1.4);
        ellipse(ctx, tb.x, tb.y - t.recoil * 2, 2, 1.2);
        ctx.fillStyle = INK;
        ctx.fill();
      }
      break;
    }
    case 'kanone': {
      earthBerm(ctx, 34, 18);
      ctx.save();
      ctx.translate(0, -4);
      gunPlan(ctx, t.aim, t.recoil, FACTIONS.axis.uniform, { barrel: 66, shield: 9, trails: true, brake: true, wheels: true, thick: 8 });
      ctx.restore();
      break;
    }
    case 'pak43': {
      ctx.save();
      ctx.scale(1, 0.62);
      for (const a of [Math.PI / 4, -Math.PI / 4]) {
        ctx.save();
        ctx.rotate(a);
        ctx.beginPath();
        ctx.rect(-28, -3, 56, 6);
        inkFill(ctx, shade(VEHICLE.axis, -0.3), 2);
        ctx.restore();
      }
      ctx.restore();
      bagRing(ctx, 30, 16, 'back', 1);
      ctx.save();
      ctx.translate(0, -4);
      gunPlan(ctx, t.aim, t.recoil, VEHICLE.axis, { barrel: 60, shield: 16, trails: false, brake: true, wheels: false, thick: 5, rings: 3 });
      ctx.restore();
      bagRing(ctx, 30, 16, 'front', 1, 0, 0.6);
      break;
    }
    case 'jagdpanther': {
      ctx.save();
      ctx.translate(0, 8);
      ctx.scale(0.8, 0.8);
      drawHull(ctx, 0, 0, { faction: 'axis', heading: t.aim, tread: 0, flash: false, seed: t.id }, { len: 54, wid: 24, barrel: 34 - back, turret: 'none', turretR: 0, brake: true, skirts: true });
      ctx.restore();
      camoNet(ctx, 26, 13, 2, t.id);
      break;
    }
  }
}
