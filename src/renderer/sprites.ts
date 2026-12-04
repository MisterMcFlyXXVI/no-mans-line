// ─────────────────────────────────────────────────────────────────────────────
// Procedural ink drawings for infantry, vehicles and towers.
// Infantry are side-on 3/4 figures; vehicles and gun carriages are drawn in a
// foreshortened plan view so they can rotate freely.
// ─────────────────────────────────────────────────────────────────────────────
import { FACTIONS, PALETTE } from '../data/factions';
import type { EnemyArchetype, FactionId, HeroDef, HeroState, TowerState, Vec2 } from '../types/game';
import { BURLAP, drawSandbag } from './terrain';
import { type Ctx, HAND, INK, SILHOUETTE, boldContour, hatchShade, printPlates, circle, ellipse, hatch, inkFill, inkStroke, rgba, roundRect, shade, silhouette } from './ink';

const SKIN = '#E0C9A6';
const FLASH = '#FFF3D6';
const HELMET: Record<FactionId, string> = { allied: '#59603E', axis: '#4A504B' };
const VEHICLE: Record<FactionId, string> = { allied: '#5E6640', axis: '#A08F5E' };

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
  /** Hit-flash tone: white on impact, crimson as it fades. */
  flashTone?: 'white' | 'crimson';
  /** 0 = standing, 1 = fully slumped casualty. */
  fall?: number;
}

/** Shared grounded contact shadow for soldiers, vehicles and props. */
export const CONTACT_SHADOW = 'rgba(20, 20, 19, 0.35)';

export function contactShadow(ctx: Ctx, x: number, y: number, rx: number, ry: number): void {
  ellipse(ctx, x, y, rx, ry);
  ctx.fillStyle = CONTACT_SHADOW;
  ctx.fill();
}

/** Comic muzzle burst: amber star with a pale-yellow core and two speed lines. */
export function muzzleBurst(ctx: Ctx, x: number, y: number, r: number, seed = 0): void {
  const spikes = 7;
  ctx.beginPath();
  for (let i = 0; i < spikes * 2; i++) {
    const a = (i / (spikes * 2)) * Math.PI * 2 + seed;
    const rr = i % 2 === 0 ? r * (i % 4 === 0 ? 1.25 : 0.95) : r * 0.42;
    ctx.lineTo(x + Math.cos(a) * rr * 1.15, y + Math.sin(a) * rr * 0.8);
  }
  ctx.closePath();
  ctx.fillStyle = '#FFB020';
  ctx.fill();
  ctx.lineWidth = 0.8;
  ctx.strokeStyle = INK;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + seed + 0.3;
    const rr = i % 2 === 0 ? r * 0.62 : r * 0.28;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.75);
  }
  ctx.closePath();
  ctx.fillStyle = '#FFF3B0';
  ctx.fill();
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

  const fall = p.fall ?? 0;
  ctx.save();
  ctx.translate(x, y);
  // Grounded oval contact shadow (stretches out as a casualty slumps).
  contactShadow(ctx, (1.5 - fall * 7 * p.facing) * s, 0.6 * s, (7.5 + fall * 6) * s, (2.6 + fall * 0.8) * s);
  if (fall === 0) {
    if (p.friendly) {
      ellipse(ctx, 0, 0.6, 9.5 * s, 3.4 * s);
      inkStroke(ctx, 1.4, rgba(F.accent, 0.9));
    }
    if (R === 'medic' || R === 'officer') {
      // Inked aura ring: a medic's aid station or an officer's command radius.
      const col = R === 'medic' ? PALETTE.heal : PALETTE.amber;
      ellipse(ctx, 0, 0.6, 12.5 * s, 4.6 * s);
      inkStroke(ctx, 2.4, rgba(INK, 0.55));
      ctx.setLineDash([3.5, 2.5]);
      ellipse(ctx, 0, 0.6, 12.5 * s, 4.6 * s);
      inkStroke(ctx, 1.2, rgba(col, 0.85));
      ctx.setLineDash([]);
    }
  }
  ctx.scale(p.facing * s, s);
  if (fall > 0) {
    // Slump backward about the feet, settling low to the ground.
    ctx.translate(-fall * 2, 0);
    ctx.rotate(-fall * 1.42);
  }

  if (INFANTRY_CACHE.on && !fl) {
    // Quantise the walk/fight cycle into 8 frames and blit a cached bitmap.
    const TAU = Math.PI * 2;
    const animated = p.moving || p.attacking;
    const frame = animated ? Math.floor((((p.anim % TAU) + TAU) % TAU) / TAU * 8) : 0;
    const key = `${p.faction}|${R}|${p.facing}|${frame}|${p.moving ? 1 : 0}|${p.attacking ? 1 : 0}|${HAND.boilOn ? HAND.boil : 0}|${fall > 0 ? 1 : 0}`;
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
const INF_BOX = { x: -16, y: -33, w: 38, h: 36 };
const infantryBitmaps = new Map<string, HTMLCanvasElement>();

/** Paints the figure itself (unit scale, facing already applied). */
function infantryFigure(ctx: Ctx, p: InfantryPose, plates = false): void {
  const F = FACTIONS[p.faction];
  const fl = p.flash;
  const FC = p.flashTone === 'crimson' ? '#D8434B' : FLASH;
  const U = fl ? FC : F.uniform;
  const US = fl ? FC : F.uniformShade;
  const UD = fl ? FC : shade(F.uniformShade, -0.22);
  const H = fl ? FC : HELMET[p.faction];
  const R = p.role;
  const sh = p.facing;
  const weapon = weaponFor(R);
  ctx.save();

  // Animation states: marching (stride, bob, port arms), firing (braced,
  // leaning in, recoil + muzzle burst on shot frames), idle.
  const phase = (((p.anim / (Math.PI * 2)) % 1) + 1) % 1;
  const firing = p.attacking;
  const marching = p.moving && !firing;
  const swing = p.moving ? Math.sin(p.anim) * 3.6 : firing ? 3.1 : 0;
  const lift = p.moving ? Math.max(0, Math.cos(p.anim)) * 1.5 : 0;
  const bob = p.moving ? -Math.abs(Math.cos(p.anim)) * 1.3 : firing ? 0.5 : 0;
  const shotFrame = firing && (phase < 0.125 || (weapon === 'smg' && phase >= 0.5 && phase < 0.625));
  const thrust = firing ? (shotFrame ? -1.3 : Math.max(0, Math.sin(p.anim * 1.6)) * 1.6) : 0;
  const lean = firing ? 0.17 : marching ? 0.06 + Math.sin(p.anim * 2) * 0.02 : 0;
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
    inkFill(ctx, fl ? FC : BOOT[p.faction], 0.9);
  };

  const body = (detail: boolean) => {
    // ── Legs (planted), then the upper body leans about the hips ──
    leg(-1, UD);
    leg(1, US);
    ctx.save();
    ctx.translate(0, -9);
    ctx.rotate(lean);
    ctx.translate(0, 9);
    // ── Back gear ──
    if (R === 'flamer') {
      for (const dx of [-10, -7.2]) {
        roundRect(ctx, dx, -18.5, 3.4, 10.5, 1.7);
        inkFill(ctx, fl ? FC : '#6B6455', 1.1);
        if (detail && !fl) {
          ctx.fillStyle = rgba('#F3EBD3', 0.45);
          ctx.fillRect(dx + 0.6, -17.5, 0.8, 8.4);
        }
      }
    } else if (R !== 'rifleman' && R !== 'soldier' && R !== 'officer' && R !== 'scout') {
      roundRect(ctx, -8.6, -17.6, 4.8, 7.6, 1.2);
      inkFill(ctx, fl ? FC : R === 'medic' ? PALETTE.parchmentDark : shade(WEBBING[p.faction], 0.05), 1.1);
      if (detail && !fl) {
        ctx.fillStyle = rgba('#F3EBD3', 0.25);
        ctx.fillRect(-8.2, -17.2, 4, 1.6);
      }
      if (R === 'para' || R === 'ranger') {
        // Blanket roll on top of the pack.
        roundRect(ctx, -9.2, -19.6, 6, 2.6, 1.3);
        inkFill(ctx, fl ? FC : '#7D7255', 0.9);
      }
    }
    if ((R === 'elite' && p.faction === 'axis') || R === 'pioneer' || R === 'engineer' || R === 'sapper') {
      ctx.beginPath();
      ctx.moveTo(-6.2, -9.5);
      ctx.lineTo(-9.2, -22);
      inkStroke(ctx, 1.4, fl ? FC : WOOD);
      ctx.beginPath();
      ctx.moveTo(-6.6, -10.4);
      ctx.lineTo(-5.4, -7.6);
      inkStroke(ctx, 2.6, fl ? FC : STEEL);
    }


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
    let hx = 5 + gx * 0.7;
    let hy = -13;
    let ex = 2.6 + gx * 0.4;
    let ey = -13.6;
    const port = marching && (weapon === 'rifle' || weapon === 'smg');
    const rally = R === 'officer' && !firing;
    if (port) {
      ex = 3.4;
      ey = -12.2;
      hx = 2.8;
      hy = -14.6;
    }
    if (rally) {
      ex = 3.8;
      ey = -20.4;
      hx = 5.6;
      hy = -24.4;
    }
    if (R === 'medic') {
      ex = 4;
      ey = -18.2;
      hx = 5.8;
      hy = -21.2 + (marching ? Math.sin(p.anim * 2) * 0.6 : 0);
    }
    let muzzle: [number, number] | null = null;
    if (weapon === 'rifle' && port) {
      // Port arms: carried diagonally across the chest.
      ctx.beginPath();
      ctx.moveTo(-2.8, -9.2);
      ctx.lineTo(2.2, -14.4);
      inkStroke(ctx, 2.6, fl ? FC : WOOD);
      ctx.beginPath();
      ctx.moveTo(1.8, -14);
      ctx.lineTo(8.4, -24.4);
      inkStroke(ctx, 1.5, fl ? FC : STEEL);
    } else if (weapon === 'smg' && port) {
      ctx.beginPath();
      ctx.moveTo(-2.2, -10);
      ctx.lineTo(1.6, -13.4);
      inkStroke(ctx, 2.4, fl ? FC : p.faction === 'allied' ? WOOD : STEEL);
      ctx.beginPath();
      ctx.moveTo(1.2, -13);
      ctx.lineTo(6.2, -18.6);
      inkStroke(ctx, 2, fl ? FC : STEEL);
    } else if (weapon === 'rifle') {
      muzzle = [11.4 + gx, firing ? -15 : -16.2];
      ctx.beginPath();
      ctx.moveTo(-4.4 + gx, -10);
      ctx.lineTo(0.6 + gx, -12.2);
      inkStroke(ctx, 2.6, fl ? FC : WOOD);
      ctx.beginPath();
      ctx.moveTo(0.2 + gx, -12);
      ctx.lineTo(11.4 + gx, firing ? -15 : -16.2);
      inkStroke(ctx, 1.5, fl ? FC : STEEL);
      if (detail) {
        ctx.beginPath();
        ctx.moveTo(-3.6 + gx, -10.5);
        ctx.quadraticCurveTo(3 + gx, -10, 7 + gx, -14.4);
        inkStroke(ctx, 0.5, rgba(INK, 0.6));
      }
    } else if (weapon === 'smg') {
      muzzle = [7.6 + gx, -13.8];
      ctx.beginPath();
      ctx.moveTo(-3.4 + gx, -10.4);
      ctx.lineTo(0.4 + gx, -12);
      inkStroke(ctx, 2.4, fl ? FC : p.faction === 'allied' ? WOOD : STEEL);
      ctx.beginPath();
      ctx.moveTo(0 + gx, -12);
      ctx.lineTo(7.6 + gx, -13.8);
      inkStroke(ctx, 2, fl ? FC : STEEL);
      if (p.faction === 'allied') {
        circle(ctx, 3 + gx, -11.2, 1.6);
        inkFill(ctx, fl ? FC : STEEL, 0.6);
      } else {
        ctx.beginPath();
        ctx.moveTo(3 + gx, -12.4);
        ctx.lineTo(3.4 + gx, -9.2);
        inkStroke(ctx, 1.2, fl ? FC : STEEL);
      }
    } else if (weapon === 'flamer') {
      ctx.beginPath();
      ctx.moveTo(-3 + gx, -11);
      ctx.lineTo(10.4 + gx, -13);
      inkStroke(ctx, 2.6, fl ? FC : '#55574F');
      if (detail) {
        circle(ctx, 11.4 + gx, -13, p.attacking ? 2.6 + Math.random() * 2 : 1.3);
        ctx.fillStyle = PALETTE.amber;
        ctx.fill();
      }
    } else if (weapon === 'pistol' && !rally) {
      muzzle = [7.6 + gx, -14.4];
      ctx.beginPath();
      ctx.moveTo(3.4 + gx, -13);
      ctx.lineTo(7.6 + gx, -14.4);
      inkStroke(ctx, 1.8, fl ? FC : STEEL);
    } else if (weapon === 'detector') {
      const sweep = Math.sin(p.anim * 0.8) * 2;
      ctx.beginPath();
      ctx.moveTo(2, -12);
      ctx.lineTo(12 + sweep, -0.4);
      inkStroke(ctx, 1.2, fl ? FC : STEEL);
      ellipse(ctx, 12.6 + sweep, -0.4, 3, 1.2);
      inkFill(ctx, fl ? FC : PALETTE.slateLight, 0.8);
    }

    // ── Arm (sleeve + hand) ──
    ctx.beginPath();
    ctx.moveTo(0.8, -16.6);
    ctx.lineTo(ex, ey);
    ctx.lineTo(hx, hy);
    inkStroke(ctx, 2.9, US);
    circle(ctx, hx + 0.5, hy, 1.2);
    inkFill(ctx, fl ? FC : SKIN, 0.6);
    if (rally) {
      // "Follow me!" — pistol raised high.
      ctx.beginPath();
      ctx.moveTo(hx + 0.4, hy - 0.6);
      ctx.lineTo(hx + 1.8, hy - 4);
      inkStroke(ctx, 1.8, fl ? FC : STEEL);
    }
    if (R === 'medic') {
      // Aid kit held up for the wounded to see.
      roundRect(ctx, hx - 1.4, hy - 4.2, 5, 3.8, 0.8);
      inkFill(ctx, fl ? FC : PALETTE.parchmentDark, 0.8);
      if (detail && !fl) {
        ctx.fillStyle = PALETTE.crimson;
        ctx.fillRect(hx + 0.7, hy - 3.6, 0.9, 2.6);
        ctx.fillRect(hx - 0.2, hy - 2.7, 2.7, 0.8);
      }
    }
    if (muzzle && shotFrame && detail && !fl) muzzleBurst(ctx, muzzle[0] + 3.6, muzzle[1], 4.6, phase * 9);

    // ── Head ──
    circle(ctx, 1.5, -21, 3.3);
    inkFill(ctx, fl ? FC : SKIN, 1);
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
        if (rally) {
          ctx.beginPath();
          ctx.moveTo(4.6, -19.6);
          ctx.lineTo(6.8, -19.2);
          inkStroke(ctx, 1.3, '#D9D2BE');
          ctx.beginPath();
          ctx.moveTo(4.6, -19.4);
          ctx.quadraticCurveTo(3, -16, 1, -15.6);
          inkStroke(ctx, 0.5, rgba(INK, 0.7));
        }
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
    ctx.restore();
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

export interface VehiclePose {
  faction: FactionId;
  heading: number;
  tread: number;
  flash: boolean;
  seed: number;
  /** 0..1 gun recoil kick (barrel slides back on firing). */
  recoil?: number;
}






// ── Towers ──────────────────────────────────────────────────────────────────

/**
 * Rectangular burlap sandbag wall laid in brick courses around an ellipse,
 * seen in 3/4: `back` draws the far wall (its inner face toward us), `front`
 * the near wall (outer face). Each course is offset half a bag (brick bond).
 */
function bagRing(ctx: Ctx, rx: number, ry: number, half: 'back' | 'front', layers = 1, cy = 0, skipFront = 0): void {
  const pad = 22;
  cached(ctx, `bagw:${rx}:${ry}:${half}:${layers}:${cy}:${skipFront}`, -rx - pad, cy - ry - pad - 16, (rx + pad) * 2, (ry + pad) * 2 + 16, (c) =>
    bagRingRaw(c, rx, ry, half, layers, cy, skipFront),
  );
}

const TAU = Math.PI * 2;

function quad(ctx: Ctx, p: readonly (readonly [number, number])[]): void {
  ctx.beginPath();
  ctx.moveTo(p[0][0], p[0][1]);
  for (let i = 1; i < p.length; i++) ctx.lineTo(p[i][0], p[i][1]);
  ctx.closePath();
}

function bagRingRaw(ctx: Ctx, rx: number, ry: number, half: 'back' | 'front', layers: number, cy: number, skipFront: number): void {
  if (half === 'back') {
    // Ambient-occlusion pool and the dark earth the wall is bedded into.
    ellipse(ctx, 0, cy + 3, rx + 10, ry + 8);
    ctx.fillStyle = rgba(INK, 0.22);
    ctx.fill();
    ellipse(ctx, 0, cy + 1.5, rx + 5, ry + 4);
    inkFill(ctx, BURLAP.berm, 1.2);
  }
  const courses = Math.max(1, layers);
  const d = 6.5;
  const hb = 5.4;
  const n = Math.max(12, Math.round((rx + ry) * 0.4));
  const irx = rx - d;
  const iry = ry - (d * ry) / rx;
  const P = (a: number, r: number, rr: number, lift: number) => [Math.cos(a) * r, cy + Math.sin(a) * rr + lift] as const;
  ctx.lineJoin = 'round';
  for (let k = 0; k < courses; k++) {
    const y0 = -k * hb;
    const y1 = y0 - hb;
    const off = (k % 2) * 0.5;
    const topCourse = k === courses - 1;
    for (let i = 0; i < n; i++) {
      const a0 = ((i + off) / n) * TAU + 0.022;
      const a1 = ((i + 1 + off) / n) * TAU - 0.022;
      const am = (a0 + a1) / 2;
      const front = Math.sin(am) > 0;
      if ((half === 'front') !== front) continue;
      if (front && skipFront > 0 && Math.abs(Math.cos(am)) < skipFront) continue;
      const r = front ? rx : irx;
      const rr = front ? ry : iry;
      const lit = Math.cos(am) < -0.25;
      const tone = !front ? '#76664C' : topCourse ? (lit ? '#9C8A6A' : BURLAP.base) : lit ? '#86745A' : '#78684E';
      const face = [P(a0, r, rr, y0 - 0.2), P(a1, r, rr, y0 - 0.2), P(a1, r, rr, y1 + 0.5), P(a0, r, rr, y1 + 0.5)];
      quad(ctx, face);
      ctx.fillStyle = tone;
      ctx.fill();
      if (!SILHOUETTE.on) {
        // Sagging shaded underside of each bag.
        quad(ctx, [P(a0, r, rr, y0 - 1.9), P(a1, r, rr, y0 - 1.9), P(a1, r, rr, y0 - 0.2), P(a0, r, rr, y0 - 0.2)]);
        ctx.fillStyle = BURLAP.shade;
        ctx.fill();
        // Tied ear.
        const at = a1 - (a1 - a0) * 0.16;
        const e0 = P(at, r, rr, y1 + 1.2);
        const e1 = P(at, r, rr, y0 - 1);
        ctx.beginPath();
        ctx.moveTo(e0[0], e0[1]);
        ctx.lineTo(e1[0], e1[1]);
        inkStroke(ctx, 0.8, rgba(INK, 0.7));
      }
      quad(ctx, face);
      inkStroke(ctx, 1.25);
      if (topCourse) {
        const top = [P(a0, rx, ry, y1 + 0.5), P(a1, rx, ry, y1 + 0.5), P(a1, irx, iry, y1 + 0.5), P(a0, irx, iry, y1 + 0.5)];
        quad(ctx, top);
        inkFill(ctx, lit || !front ? BURLAP.top : '#9B8A6C', 1.1);
      }
    }
  }
}

export interface FlagOpts {
  /** Pole height above the ground point. */
  h?: number;
  /** Cloth length (fly) and depth (hoist). */
  w?: number;
  d?: number;
  color: string;
  shape?: 'pennant' | 'flag';
  stripes?: number;
  emblem?: 'star' | 'cross' | null;
  time: number;
  seed?: number;
  /** Sandbag anchor at the foot (otherwise an iron collar). */
  bags?: boolean;
}

const BRASS = '#C9A23A';

/**
 * Hand-inked flagpole + cloth (3-pass): contact shadow and angled pole shadow,
 * two-tone shaft with a brass finial and a collar or sandbag anchor, then a
 * wind-rippled cloth with fold shading, stitched trim, stripes or emblem and
 * a 1.5 px ink outline.
 */
export function drawFlag(ctx: Ctx, x: number, y: number, o: FlagOpts): void {
  const H = o.h ?? 34;
  const W = o.w ?? 19;
  const D = o.d ?? 10;
  const seed = o.seed ?? 0;
  const t = o.time * 4.2 + seed * 1.7;
  const pennantShape = (o.shape ?? 'pennant') === 'pennant';
  // ── Pass 1: grounding ──
  ctx.beginPath();
  ctx.moveTo(x + 1, y + 0.5);
  ctx.lineTo(x + H * 0.55, y + H * 0.2);
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = CONTACT_SHADOW;
  ctx.lineCap = 'round';
  ctx.stroke();
  // Cloth shadow at the end of the pole shadow.
  ellipse(ctx, x + H * 0.55 + W * 0.3, y + H * 0.2 + 1, W * 0.4, 2.2);
  ctx.fillStyle = rgba('#141413', 0.18);
  ctx.fill();
  contactShadow(ctx, x + 1, y + 0.8, 6, 2.4);
  if (o.bags) {
    drawSandbag(ctx, x - 4, y - 1, 7.5, 4.2);
    drawSandbag(ctx, x + 4, y - 0.4, 7.5, 4.2);
  } else {
    ctx.beginPath();
    ctx.rect(x - 2.6, y - 4, 5.2, 4.4);
    inkFill(ctx, '#3E4440', 1.2);
    ctx.fillStyle = rgba('#F3EBD3', 0.35);
    ctx.fillRect(x - 2.2, y - 3.6, 1.4, 3.6);
  }
  // ── Pole: dark shaft with a lit edge ──
  ctx.beginPath();
  ctx.moveTo(x, y - 2);
  ctx.lineTo(x, y - H);
  inkStroke(ctx, 4);
  inkStroke(ctx, 2.2, '#5A4030');
  ctx.beginPath();
  ctx.moveTo(x - 0.6, y - 3);
  ctx.lineTo(x - 0.6, y - H + 1);
  inkStroke(ctx, 0.7, rgba('#C9A877', 0.8));
  // ── Cloth: sampled along the fly, rippling more toward the free end ──
  const n = 8;
  const top: Vec2[] = [];
  const bot: Vec2[] = [];
  const top0 = y - H + 1.5;
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const wave = Math.sin(t - u * 3.4) * 2.6 * u + Math.sin(t * 0.6 + u * 5) * 0.6 * u;
    const droop = u * u * 2.2;
    const depth = pennantShape ? D * (1 - u * 0.92) : D;
    const px = x + u * W * (1 - 0.06 * Math.abs(Math.sin(t - u * 3.4)));
    top.push({ x: px, y: top0 + wave + droop });
    bot.push({ x: px + (pennantShape ? 0 : u * 0.6), y: top0 + depth + wave + droop * 1.2 });
  }
  const clothPath = () => {
    ctx.beginPath();
    ctx.moveTo(top[0].x, top[0].y);
    for (let i = 1; i <= n; i++) ctx.lineTo(top[i].x, top[i].y);
    if (pennantShape) ctx.lineTo((top[n].x + bot[n].x) / 2 + 1.2, (top[n].y + bot[n].y) / 2);
    for (let i = n; i >= 0; i--) ctx.lineTo(bot[i].x, bot[i].y);
    ctx.closePath();
  };
  clothPath();
  ctx.fillStyle = o.color;
  ctx.fill();
  if (!SILHOUETTE.on) {
    ctx.save();
    clothPath();
    ctx.clip();
    // Fold shading: panels turning away from the light go a tone darker.
    for (let i = 0; i < n; i++) {
      const slope = Math.cos(t - ((i + 0.5) / n) * 3.4);
      if (slope > -0.1) continue;
      ctx.beginPath();
      ctx.moveTo(top[i].x, top[i].y - 2);
      ctx.lineTo(top[i + 1].x, top[i + 1].y - 2);
      ctx.lineTo(bot[i + 1].x, bot[i + 1].y + 2);
      ctx.lineTo(bot[i].x, bot[i].y + 2);
      ctx.closePath();
      ctx.fillStyle = rgba('#141413', 0.22 * -slope);
      ctx.fill();
    }
    // Lower edge in shade.
    ctx.beginPath();
    for (let i = 0; i <= n; i++) (i ? ctx.lineTo : ctx.moveTo).call(ctx, bot[i].x, bot[i].y - 1.6);
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = rgba('#141413', 0.25);
    ctx.stroke();
    // Stripes follow the ripple.
    const k = o.stripes ?? 0;
    for (let s = 0; s < k; s++) {
      const i = Math.min(n - 1, 2 + s * 2);
      ctx.beginPath();
      ctx.moveTo((top[i].x + top[i + 1].x) / 2, (top[i].y + top[i + 1].y) / 2 - 1);
      ctx.lineTo((bot[i].x + bot[i + 1].x) / 2, (bot[i].y + bot[i + 1].y) / 2 + 1);
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = PALETTE.parchment;
      ctx.stroke();
    }
    ctx.restore();
    // Emblem near the hoist.
    if (o.emblem) {
      const ex = (top[2].x + bot[2].x) / 2 + 2;
      const ey = (top[3].y + bot[2].y) / 2;
      const r = Math.min(D, W) * 0.3;
      if (o.emblem === 'star') {
        circle(ctx, ex, ey, r + 0.8);
        ctx.fillStyle = PALETTE.parchment;
        ctx.fill();
        star(ctx, ex, ey, r * 0.85);
        ctx.fillStyle = o.color;
        ctx.fill();
      } else balkenkreuz(ctx, ex, ey, r);
    }
    // Stitched trim along the hoist and top edge.
    ctx.setLineDash([1.4, 1.6]);
    ctx.beginPath();
    for (let i = 0; i <= n - 1; i++) (i ? ctx.lineTo : ctx.moveTo).call(ctx, top[i].x + 0.4, top[i].y + 1.3);
    ctx.lineWidth = 0.7;
    ctx.strokeStyle = rgba('#F3EBD3', 0.7);
    ctx.stroke();
    ctx.setLineDash([]);
    // Interior fold creases (1 px ink).
    for (const i of [3, 6]) {
      ctx.beginPath();
      ctx.moveTo(top[i].x, top[i].y + 1);
      ctx.quadraticCurveTo(top[i].x - 1, (top[i].y + bot[i].y) / 2, bot[i].x + 0.5, bot[i].y - 1);
      ctx.lineWidth = 0.8;
      ctx.strokeStyle = rgba('#141413', 0.45);
      ctx.stroke();
    }
  }
  clothPath();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = INK;
  ctx.stroke();
  // Hoist ties.
  for (const yy of [top[0].y + 1, bot[0].y - 1]) {
    ctx.beginPath();
    ctx.moveTo(x - 1.4, yy);
    ctx.lineTo(x + 1.6, yy);
    inkStroke(ctx, 1, '#E6DEC8');
  }
  // ── Brass finial ──
  circle(ctx, x, y - H - 1.4, 2.1);
  inkFill(ctx, BRASS, 1);
  circle(ctx, x - 0.6, y - H - 2, 0.7);
  ctx.fillStyle = '#FFF1C2';
  ctx.fill();
}

function pennant(ctx: Ctx, x: number, y: number, color: string, time: number, stripes: number): void {
  drawFlag(ctx, x, y, { color, time, stripes, seed: x * 0.37 + y, h: 34, w: 19, d: 10, bags: true });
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
  // Long barrels' shadows taper out across the berm in three falloff rings
  // and never spill past the emplacement onto roads or water.
  if (SILHOUETTE.on) {
    silhouette(ctx, 3, 3, GROUND_SHADOW, ground);
    silhouette(ctx, 6, lift + 4, GROUND_SHADOW, raised);
  } else {
    for (const [rx, ry, a] of [[38, 22, 0.5], [26, 15, 0.5]] as const) {
      ctx.save();
      ellipse(ctx, 4, 5, rx, ry);
      ctx.clip();
      ctx.globalAlpha = a;
      silhouette(ctx, 3, 3, GROUND_SHADOW, ground);
      silhouette(ctx, 6, lift + 4, GROUND_SHADOW, raised);
      ctx.restore();
    }
  }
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
    const side = count === 1 ? 0 : count === 3 ? i - 1 : i === 0 ? -1 : 1;
    const back = count === 3 && i === 1 ? 6 : 0;
    const px = -ax * (dist + kick + back) - ay * side * 11;
    const py = -ay * (dist + kick + back) + ax * side * 7 + 3 + lift;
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
  if (t.def.archetype === 'barracks' || t.branch < 0) return null;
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
  const boss = t.defId === 'axis_kingtiger' ? 1.22 : 1;
  ctx.scale(pop * TOWER_SCALE * boss, pop * TOWER_SCALE * boss);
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
      case 'axis_kingtiger':
        kingTiger(ctx, t);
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

// ── Fortification kit: timber, corrugated tin, poured concrete, netting ─────

const TIN = '#7F7C70';
const TIN_LIGHT = '#A3A091';
const TIN_DARK = '#55524A';
const RUST = '#8A5A36';
const TIMBER = '#7A5A3A';
const TIMBER_END = '#C9A877';

/** A peeled log/timber beam with a sawn end-grain cap. */
function log(ctx: Ctx, x1: number, y1: number, x2: number, y2: number, w: number): void {
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  inkStroke(ctx, w + 2.4);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  inkStroke(ctx, w, TIMBER);
  if (!SILHOUETTE.on) {
    const nx = -(y2 - y1);
    const ny = x2 - x1;
    const l = Math.hypot(nx, ny) || 1;
    ctx.beginPath();
    ctx.moveTo(x1 + (nx / l) * w * 0.22, y1 + (ny / l) * w * 0.22 - w * 0.18);
    ctx.lineTo(x2 + (nx / l) * w * 0.22, y2 + (ny / l) * w * 0.22 - w * 0.18);
    inkStroke(ctx, Math.max(0.7, w * 0.25), '#A07A50');
  }
  ctx.lineCap = 'butt';
  circle(ctx, x2, y2, w * 0.55);
  inkFill(ctx, TIMBER_END, 1);
}

/** Tier 1 — a dug pit lined with plank revetment and stakes. */
function timberPit(ctx: Ctx, rx: number, ry: number): void {
  cached(ctx, `timber:${rx}:${ry}`, -rx - 10, -ry - 14, rx * 2 + 20, ry * 2 + 26, (c) => {
    // Spoil heaped around the lip.
    ellipse(c, 0, 3, rx + 9, ry + 7);
    c.fillStyle = rgba(INK, 0.22);
    c.fill();
    ellipse(c, 0, 2, rx + 6, ry + 5);
    inkFill(c, '#5A4836', 1.3);
    floorRaw(c, rx, ry, 2);
    // Plank lining on the back wall.
    for (let k = 0; k < 3; k++) {
      c.beginPath();
      c.ellipse(0, 2 + k * 2.4, rx * 0.97, ry * 0.95, 0, Math.PI * 1.05, Math.PI * 1.95);
      inkStroke(c, 2.8);
      c.beginPath();
      c.ellipse(0, 2 + k * 2.4, rx * 0.97, ry * 0.95, 0, Math.PI * 1.05, Math.PI * 1.95);
      inkStroke(c, 1.7, k === 0 ? '#9A7650' : TIMBER);
    }
    // Stakes driven along the rim, poking above it.
    for (const a of [1.12, 1.3, 1.5, 1.7, 1.88]) {
      const x = Math.cos(a * Math.PI) * rx;
      const y = 2 + Math.sin(a * Math.PI) * ry;
      roundRect(c, x - 1.6, y - 5, 3.2, 10, 1);
      inkFill(c, TIMBER, 1.1);
      ellipse(c, x, y - 5, 1.6, 0.8);
      inkFill(c, TIMBER_END, 0.8);
    }
    // Loose bracing logs on the rim.
    log(c, -rx - 3, 1, -rx + 9, -ry + 1, 2.6);
    log(c, rx + 2, 0, rx - 10, -ry + 2, 2.4);
  });
}

/** Tier 2 — a corrugated-iron lean-to roof on timber posts. */
function tinRoof(ctx: Ctx, x: number, y: number, w: number): void {
  cached(ctx, `tin:${x}:${y}:${w}`, x - 6, y - 26, w + 16, 36, (c) => {
    const back = y - 20;
    const fr = y - 11;
    // Shade cast under the roof.
    quad(c, [[x, back + 2], [x + w, back + 2], [x + w + 3, y + 1], [x + 2, y + 1]]);
    c.fillStyle = rgba(INK, 0.32);
    c.fill();
    // Posts.
    for (const px of [x + 3, x + w + 1]) {
      c.beginPath();
      c.rect(px - 1.3, fr, 2.6, y - fr + 1);
      inkFill(c, TIMBER, 1.1);
    }
    // The sheet, sloping down toward us.
    const sheet: [number, number][] = [[x, back], [x + w, back], [x + w + 3, fr], [x + 2, fr]];
    quad(c, sheet);
    c.fillStyle = TIN;
    c.fill();
    if (!SILHOUETTE.on) {
      c.save();
      quad(c, sheet);
      c.clip();
      for (let i = 0, px = x; px < x + w + 4; i++, px += 2.4) {
        c.beginPath();
        c.moveTo(px, back);
        c.lineTo(px + 2.5, fr);
        c.lineWidth = 1.1;
        c.strokeStyle = i % 2 ? TIN_DARK : TIN_LIGHT;
        c.stroke();
      }
      // Rust streaks running off the low edge.
      c.fillStyle = rgba(RUST, 0.55);
      for (const f of [0.18, 0.47, 0.8]) c.fillRect(x + w * f, fr - 4, 3, 4);
      c.restore();
    }
    quad(c, sheet);
    inkStroke(c, 1.6);
    // Front lip (the sheet's thickness) and a bag holding it down.
    c.beginPath();
    c.moveTo(x + 2, fr + 0.8);
    c.lineTo(x + w + 3, fr + 0.8);
    inkStroke(c, 1.2, TIN_DARK);
    drawSandbag(c, x + w * 0.32, back + 2, 10, 5.5);
  });
}

/** A short corrugated / armour plate standing in front of a weapon, facing `aim`. */
function shieldPlate(ctx: Ctx, aim: number, dist: number, half: number, h: number, color: string, corrugated: boolean): void {
  const ax = Math.cos(aim);
  const ay = Math.sin(aim) * 0.62;
  const px = -Math.sin(aim);
  const py = Math.cos(aim) * 0.62;
  const cx = ax * dist;
  const cy = ay * dist;
  const pts: [number, number][] = [
    [cx - px * half, cy - py * half],
    [cx + px * half, cy + py * half],
    [cx + px * half * 0.8, cy + py * half * 0.8 - h],
    [cx - px * half * 0.8, cy - py * half * 0.8 - h],
  ];
  quad(ctx, pts);
  ctx.fillStyle = color;
  ctx.fill();
  if (!SILHOUETTE.on) {
    ctx.save();
    quad(ctx, pts);
    ctx.clip();
    if (corrugated) {
      for (let i = -6; i <= 6; i++) {
        ctx.beginPath();
        ctx.moveTo(cx + px * i * 1.6, cy + py * i * 1.6 + 2);
        ctx.lineTo(cx + px * i * 1.4, cy + py * i * 1.4 - h - 2);
        ctx.lineWidth = 0.9;
        ctx.strokeStyle = i % 2 ? TIN_DARK : TIN_LIGHT;
        ctx.stroke();
      }
    } else hatchShade(ctx, cx - 12, cy - h, 24, h + 4, 0.35);
    ctx.restore();
  }
  quad(ctx, pts);
  inkStroke(ctx, 1.6);
}

const CONCRETE_TOP = '#C9C3B2';

/**
 * Tier 3 — an octagonal poured-concrete casemate in 3/4. `back` draws the far
 * walls (inner faces) and their slab, `front` the near walls with angled
 * firing slits. `open` leaves the front-centre face out for a gun to traverse;
 * `closed` caps the whole thing with a roof slab (a bunker).
 */
function casemate(ctx: Ctx, rx: number, ry: number, H: number, half: 'back' | 'front', open: boolean, closed = false): void {
  cached(ctx, `cm:${rx}:${ry}:${H}:${half}:${open ? 1 : 0}:${closed ? 1 : 0}`, -rx - 8, -ry - H - 8, rx * 2 + 16, ry * 2 + H + 18, (c) =>
    casemateRaw(c, rx, ry, H, half, open, closed),
  );
}

function casemateRaw(ctx: Ctx, rx: number, ry: number, H: number, half: 'back' | 'front', open: boolean, closed: boolean): void {
  const N = 8;
  const d = 6;
  const O: [number, number][] = [];
  const I: [number, number][] = [];
  for (let i = 0; i < N; i++) {
    const a = ((i + 0.5) / N) * TAU;
    O.push([Math.cos(a) * rx, Math.sin(a) * ry]);
    I.push([Math.cos(a) * (rx - d), Math.sin(a) * (ry - (d * ry) / rx)]);
  }
  const up = (p: [number, number], h: number): [number, number] => [p[0], p[1] - h];
  const base = PALETTE.concrete;
  ctx.lineJoin = 'round';
  const boardForm = (pts: [number, number][], h: number) => {
    if (SILHOUETTE.on) return;
    ctx.save();
    quad(ctx, pts);
    ctx.clip();
    ctx.strokeStyle = rgba(INK, 0.2);
    ctx.lineWidth = 0.8;
    for (let k = 1; k < 4; k++) {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1] - (h * k) / 4);
      ctx.lineTo(pts[1][0], pts[1][1] - (h * k) / 4);
      ctx.stroke();
    }
    ctx.restore();
  };
  if (half === 'back') {
    // Directional shadow swept toward the lower-right.
    ctx.fillStyle = GROUND_SHADOW;
    ctx.beginPath();
    O.forEach((p, i) => (i ? ctx.lineTo(p[0] + H * 0.5, p[1] + H * 0.3) : ctx.moveTo(p[0] + H * 0.5, p[1] + H * 0.3)));
    ctx.closePath();
    ctx.fill();
    ellipse(ctx, 0, 2, rx + 4, ry + 3);
    inkFill(ctx, PALETTE.mud, 1.4);
    if (closed) return;
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      if ((O[i][1] + O[j][1]) / 2 > 0) continue;
      const face: [number, number][] = [I[i], I[j], up(I[j], H), up(I[i], H)];
      quad(ctx, face);
      inkFill(ctx, shade(base, -0.12), 1.6);
      if (!SILHOUETTE.on) {
        ctx.save();
        quad(ctx, face);
        ctx.clip();
        hatchShade(ctx, -rx, -H - ry, rx * 2, H, 0.3);
        ctx.restore();
      }
      boardForm(face, H);
      quad(ctx, [up(O[i], H), up(O[j], H), up(I[j], H), up(I[i], H)]);
      inkFill(ctx, CONCRETE_TOP, 1.8);
    }
    return;
  }
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    const my = (O[i][1] + O[j][1]) / 2;
    if (my <= 0) continue;
    const mx = (O[i][0] + O[j][0]) / 2;
    const frontCentre = Math.abs(mx) < rx * 0.3;
    if (open && frontCentre) {
      // Open gun port: just the wall's sawn ends and a sill of rubble.
      continue;
    }
    const face: [number, number][] = [O[i], O[j], up(O[j], H), up(O[i], H)];
    const tone = mx < -rx * 0.3 ? shade(base, 0.05) : mx > rx * 0.3 ? shade(base, -0.3) : shade(base, -0.14);
    quad(ctx, face);
    inkFill(ctx, tone, 2);
    if (!SILHOUETTE.on) {
      ctx.save();
      quad(ctx, face);
      ctx.clip();
      if (mx > rx * 0.3) hatchShade(ctx, -rx, -H - 4, rx * 2, H + ry + 8, 0.42, true);
      hatchShade(ctx, -rx, my - H * 0.3, rx * 2, H, 0.2);
      ctx.restore();
    }
    boardForm(face, H);
    // Angled embrasure: wide splayed outer opening narrowing to a dark slot.
    const ux = O[j][0] - O[i][0];
    const uy = O[j][1] - O[i][1];
    const cx = mx;
    const cyy = my - H * 0.55;
    const L = 0.3;
    const outer: [number, number][] = [
      [cx - ux * L, cyy - uy * L - 2.8],
      [cx + ux * L, cyy + uy * L - 2.8],
      [cx + ux * L * 0.8, cyy + uy * L * 0.8 + 2.6],
      [cx - ux * L * 0.8, cyy - uy * L * 0.8 + 2.6],
    ];
    quad(ctx, outer);
    inkFill(ctx, shade(base, -0.45), 1.2);
    quad(ctx, [
      [cx - ux * L * 0.55, cyy - uy * L * 0.55 - 1.1],
      [cx + ux * L * 0.55, cyy + uy * L * 0.55 - 1.1],
      [cx + ux * L * 0.5, cyy + uy * L * 0.5 + 1.1],
      [cx - ux * L * 0.5, cyy - uy * L * 0.5 + 1.1],
    ]);
    ctx.fillStyle = INK;
    ctx.fill();
    // Sunlit lower bevel of the embrasure.
    ctx.beginPath();
    ctx.moveTo(outer[3][0], outer[3][1] - 0.6);
    ctx.lineTo(outer[2][0], outer[2][1] - 0.6);
    inkStroke(ctx, 1, rgba('#F1EAD4', 0.6));
    if (!closed) {
      quad(ctx, [up(O[i], H), up(O[j], H), up(I[j], H), up(I[i], H)]);
      inkFill(ctx, CONCRETE_TOP, 1.8);
    }
  }
  if (open) {
    // Sawn wall ends either side of the gun port.
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      const mx = (O[i][0] + O[j][0]) / 2;
      if ((O[i][1] + O[j][1]) / 2 <= 0 || Math.abs(mx) >= rx * 0.3) continue;
      for (const k of [i, j]) {
        quad(ctx, [O[k], I[k], up(I[k], H), up(O[k], H)]);
        inkFill(ctx, shade(base, -0.2), 1.6);
      }
    }
  }
  if (closed) {
    // Roof slab with a thick, bevelled overhang.
    ctx.beginPath();
    O.forEach((p, i) => (i ? ctx.lineTo(p[0] * 1.04, p[1] * 1.04 - H) : ctx.moveTo(p[0] * 1.04, p[1] * 1.04 - H)));
    ctx.closePath();
    inkFill(ctx, CONCRETE_TOP, 2.4);
    if (!SILHOUETTE.on) {
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = rgba(INK, 0.18);
      ctx.lineWidth = 0.9;
      for (let x = -rx; x < rx; x += 6) {
        ctx.beginPath();
        ctx.moveTo(x, -H - ry);
        ctx.lineTo(x + 4, -H + ry);
        ctx.stroke();
      }
      ctx.restore();
      ctx.beginPath();
      ctx.moveTo(O[4][0], O[4][1] - H + 1.5);
      ctx.lineTo(O[5][0], O[5][1] - H + 1.5);
      ctx.lineTo(O[6][0], O[6][1] - H + 1.5);
      inkStroke(ctx, 1.4, rgba('#FBF5E2', 0.6));
    }
  }
}

/** Camouflage netting draped over a corner, with scalloped hem and hanging strands. */
function drapeNet(ctx: Ctx, x: number, y: number, w: number, h: number, seed: number): void {
  const pts: [number, number][] = [];
  const n = 9;
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    pts.push([x + f * w, y + Math.sin(f * Math.PI) * -h * 0.25 + (seeded(seed, i) - 0.5) * 2]);
  }
  for (let i = n; i >= 0; i--) {
    const f = i / n;
    // Scalloped, sagging hem.
    pts.push([x + f * w, y + h * (0.65 + Math.sin(f * Math.PI) * 0.35) + (i % 2 ? 2.2 : 0)]);
  }
  quad(ctx, pts);
  ctx.fillStyle = '#4A5236';
  ctx.fill();
  if (!SILHOUETTE.on) {
    ctx.save();
    quad(ctx, pts);
    ctx.clip();
    ctx.fillStyle = hatch(ctx, '#2C3324', 3, 1.1, true);
    ctx.fillRect(x - 2, y - h, w + 4, h * 2.4);
    const leaves = ['#6C7A48', '#8A7A45', '#2F3A2C', '#7E8C55'];
    for (let i = 0; i < 14; i++) {
      const lx = x + seeded(seed, i + 30) * w;
      const ly = y - h * 0.2 + seeded(seed, i + 50) * h * 1.2;
      ellipse(ctx, lx, ly, 1.8 + seeded(seed, i + 70) * 1.4, 1.1);
      ctx.fillStyle = leaves[i % leaves.length];
      ctx.fill();
    }
    ctx.restore();
  }
  quad(ctx, pts);
  inkStroke(ctx, 1.3);
  // Strands hanging off the hem.
  for (let i = 1; i < 4; i++) {
    const sx = x + (w * i) / 4;
    const sy = y + h * (0.65 + Math.sin((i / 4) * Math.PI) * 0.35);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + 0.8, sy + 4 + seeded(seed, i) * 3);
    inkStroke(ctx, 0.9);
  }
}

/** Spare barrels racked on two timber trestles. */
function barrelRack(ctx: Ctx, x: number, y: number, len: number, count: number, color: string): void {
  for (const tx of [x + 2, x + len - 4]) {
    ctx.beginPath();
    ctx.moveTo(tx - 2.5, y + 1);
    ctx.lineTo(tx, y - 8);
    ctx.lineTo(tx + 2.5, y + 1);
    inkStroke(ctx, 2.6);
    ctx.beginPath();
    ctx.moveTo(tx - 2.5, y + 1);
    ctx.lineTo(tx, y - 8);
    ctx.lineTo(tx + 2.5, y + 1);
    inkStroke(ctx, 1.3, TIMBER);
  }
  for (let i = 0; i < count; i++) {
    const by = y - 6 - i * 2.6;
    tube(ctx, x - 2 + i, by, x + len + 1 + i, by - 1, 2.2, i % 2 ? shade(color, -0.15) : color);
  }
}

/** Ammo boxes stacked two-high. */
function ammoStack(ctx: Ctx, x: number, y: number, color = '#5E6640'): void {
  crate(ctx, x, y, 9, 6, color);
  crate(ctx, x + 1.5, y - 6, 8, 5.5, shade(color, 0.08));
}

interface Emplacement {
  rx?: number;
  ry?: number;
  /** Gap in the front wall for long barrels to traverse (|cos| threshold). */
  gap?: number;
  weapon: (tier: number) => void;
  crew?: { dist: number; lift: number };
  props?: (tier: number) => void;
  barrelColor?: string;
}

/**
 * Shared tier structure for every T1–T3 emplacement:
 *  T1 Field Expedient — dug pit, timber revetment, a single sandbag row, 1 crew.
 *  T2 Reinforced — brick-course sandbag walls, corrugated roof, crates, 2 crew.
 *  T3 Fortified — poured-concrete casemate with embrasures, netting, spare
 *     barrels and a sandbagged perimeter, 3 crew.
 */
function emplacement(ctx: Ctx, t: TowerState, o: Emplacement): void {
  const tier = Math.min(2, t.tier);
  const rx = o.rx ?? 27;
  const ry = o.ry ?? 15;
  const gap = o.gap ?? 0;
  const crewN = o.crew ? Math.min(3, tier + 1) : 0;
  const drawCrew = () => o.crew && crew(ctx, t, crewN, o.crew.dist, o.crew.lift);
  if (tier === 0) {
    timberPit(ctx, rx - 5, ry - 3);
    o.props?.(0);
    drawCrewBehind(t, drawCrew, o.weapon, 0);
    bagRing(ctx, rx - 3, ry - 1.5, 'front', 1, 1, gap);
  } else if (tier === 1) {
    bagRing(ctx, rx, ry, 'back', 2);
    floor(ctx, rx - 7, ry - 4.5);
    tinRoof(ctx, -rx + 3, -ry + 6, Math.round(rx * 0.95));
    o.props?.(1);
    drawCrewBehind(t, drawCrew, o.weapon, 1);
    bagRing(ctx, rx, ry, 'front', 2, 0, gap);
  } else {
    const crx = rx - 1.5;
    const cry = ry - 1;
    bagRing(ctx, crx + 4, cry + 2.5, 'back', 1, 1);
    casemate(ctx, crx, cry, 11, 'back', gap > 0);
    floor(ctx, rx - 7, ry - 4.5);
    barrelRack(ctx, -rx + 6, -ry + 4, 16, 2, o.barrelColor ?? PALETTE.slate);
    o.props?.(2);
    drawCrewBehind(t, drawCrew, o.weapon, 2);
    casemate(ctx, crx, cry, 11, 'front', gap > 0);
    drapeNet(ctx, -crx - 3, -cry - 9, 18, 9, t.id + 1);
    drapeNet(ctx, crx - 13, -2, 16, 10, t.id + 7);
    bagRing(ctx, crx + 4, cry + 2.5, 'front', 1, 1, gap > 0 ? 0.3 : 0);
  }
}

/** Crew who stand behind the weapon (relative to the viewer) draw first. */
function drawCrewBehind(t: TowerState, drawCrew: () => void, weapon: (tier: number) => void, tier: number): void {
  if (Math.sin(t.aim) > 0) {
    drawCrew();
    weapon(tier);
  } else {
    weapon(tier);
    drawCrew();
  }
}

// ── Weapons ──

/** Tripod machine gun: .50 cal (allied) or MG-42 on Lafette (axis). */
function machineGun(ctx: Ctx, t: TowerState, tier: number, axis: boolean): void {
  const k = [0.82, 1, 1.15][tier];
  const ax = Math.cos(t.aim);
  const ay = Math.sin(t.aim);
  const plateFirst = ay < 0;
  const plate = () => tier >= 1 && shieldPlate(ctx, t.aim, 10 * k, 8 * k + tier * 2, 7 + tier * 2, tier === 1 ? TIN : shade(PALETTE.slate, 0.1), tier === 1);
  ctx.save();
  ctx.translate(0, -2);
  if (plateFirst) {
    ctx.save();
    ctx.translate(0, -6);
    plate();
    ctx.restore();
  }
  // Tripod legs.
  ctx.beginPath();
  ctx.moveTo(0, -10 * k);
  ctx.lineTo(-7 * k, 1);
  ctx.moveTo(0, -10 * k);
  ctx.lineTo(7 * k, 1);
  ctx.moveTo(0, -10 * k);
  ctx.lineTo(-ax * 8, 2);
  inkStroke(ctx, 1.8);
  const len = (axis ? 20 : 22) * k + tier * 2 - t.recoil * 3;
  const by = -12 * k;
  const ex = ax * len;
  const ey = by + ay * len * 0.6;
  // Barrel shadow on the floor.
  ctx.beginPath();
  ctx.moveTo(-ax * 5 + 5, -1 - ay * 3);
  ctx.lineTo(ex + 5, ey + 11);
  inkStroke(ctx, 4, GROUND_SHADOW);
  const barrel = (off: number) => {
    const ox = -ay * off;
    const oy = ax * off * 0.6;
    ctx.beginPath();
    ctx.moveTo(-ax * 5 + ox, by - ay * 3 + oy);
    ctx.lineTo(ex + ox, ey + oy);
    inkStroke(ctx, axis ? 5 : 6);
    ctx.beginPath();
    ctx.moveTo(-ax * 5 + ox, by - ay * 3 + oy);
    ctx.lineTo(ex + ox, ey + oy);
    inkStroke(ctx, axis ? 2.6 : 3, PALETTE.slateLight);
    if (axis && !SILHOUETTE.on) {
      // Perforated barrel jacket.
      ctx.setLineDash([1.2, 1.8]);
      ctx.beginPath();
      ctx.moveTo(ax * 4 + ox, by + ay * 2.4 + oy);
      ctx.lineTo(ex - ax * 3 + ox, ey - ay * 1.8 + oy);
      inkStroke(ctx, 1.4, INK);
      ctx.setLineDash([]);
    }
  };
  barrel(0);
  if (tier === 2 && !axis) barrel(4);
  // Receiver + feed.
  ctx.save();
  ctx.translate(0, by);
  ctx.scale(1, 0.6);
  ctx.rotate(t.aim);
  ctx.beginPath();
  ctx.rect(-7 * k, -4 * k, 10 * k, 8 * k);
  inkFill(ctx, PALETTE.slate, 1.6);
  if (axis) {
    // Drum magazine.
    circle(ctx, -2 * k, 6 * k, 3 * k);
    inkFill(ctx, '#3E4440', 1.2);
  } else {
    ctx.beginPath();
    ctx.rect(-4 * k, 4 * k, 4 * k, 5 * k);
    inkFill(ctx, '#5E6640', 1.2);
  }
  ctx.restore();
  if (!plateFirst) {
    ctx.save();
    ctx.translate(0, -6);
    plate();
    ctx.restore();
  }
  ctx.restore();
}

function mortarTube(ctx: Ctx, t: TowerState, tier: number): void {
  const k = [0.8, 1, 1.2][tier];
  const ax = Math.cos(t.aim);
  const ay = Math.sin(t.aim);
  const jump = t.recoil * 3;
  const bx = 4;
  const by = 3;
  const tip = { x: bx + ax * 9 * k, y: by - 27 * k - jump + ay * 4 };
  const w = (6 + tier * 1.5) * k;
  ctx.beginPath();
  ctx.moveTo(bx + 2, by + 2);
  ctx.lineTo(bx + 18 * k + ax * 5, by + 11);
  inkStroke(ctx, w, GROUND_SHADOW);
  drum(ctx, bx, by, 7.5 * k, 3.2 * k, 2.2, PALETTE.slateLight, PALETTE.slate, 1.4);
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(tip.x, tip.y);
  inkStroke(ctx, w + 2.6);
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(tip.x, tip.y);
  inkStroke(ctx, w, PALETTE.slateLight);
  if (!SILHOUETTE.on) {
    ctx.beginPath();
    ctx.moveTo(bx - w * 0.25, by - 2);
    ctx.lineTo(tip.x - w * 0.25, tip.y + 2);
    inkStroke(ctx, 1, rgba('#FFF3D6', 0.5));
  }
  ellipse(ctx, tip.x, tip.y, w * 0.55, w * 0.3);
  inkFill(ctx, INK, 1);
  const mid = { x: (bx + tip.x) / 2, y: (by + tip.y) / 2 };
  ctx.beginPath();
  ctx.moveTo(mid.x, mid.y);
  ctx.lineTo(mid.x + ax * 8 - 4, 6);
  ctx.moveTo(mid.x, mid.y);
  ctx.lineTo(mid.x + ax * 8 + 4, 6);
  inkStroke(ctx, 1.6);
  if (tier === 2) {
    // Traverse wheel of the heavy mortar.
    circle(ctx, mid.x + 3, mid.y + 2, 2.4);
    inkFill(ctx, PALETTE.slate, 1);
  }
}

function fieldGun(ctx: Ctx, t: TowerState, tier: number, color: string, kind: 'howitzer' | 'at' | 'flak'): void {
  const k = [0.8, 1, 1.12][tier];
  ctx.save();
  ctx.translate(0, kind === 'flak' ? -6 : -3);
  ctx.scale(k, k);
  if (kind === 'flak') {
    ctx.save();
    ctx.translate(0, 3);
    ctx.scale(1, 0.62);
    for (const a of [Math.PI / 4, -Math.PI / 4]) {
      ctx.save();
      ctx.rotate(a);
      ctx.beginPath();
      ctx.rect(-26, -3.2, 52, 6.4);
      inkFill(ctx, shade(color, -0.3), 1.8);
      for (const px of [-24, 24]) {
        circle(ctx, px, 0, 4);
        inkFill(ctx, shade(color, -0.45), 1.4);
      }
      ctx.restore();
    }
    ctx.restore();
    drum(ctx, 0, 0, 9, 5.6, 4, shade(color, -0.05), shade(color, -0.4), 1.8);
    ctx.translate(0, -4);
  }
  const spec =
    kind === 'howitzer'
      ? { barrel: [24, 30, 36][tier], shield: [8, 12, 15][tier], trails: true, wheels: true, thick: 4.5 + tier, rings: 0 }
      : kind === 'at'
        ? { barrel: [28, 36, 44][tier], shield: [7, 10, 14][tier], trails: true, wheels: true, thick: 3.6 + tier * 0.8, rings: 0 }
        : { barrel: [38, 44, 50][tier], shield: [9, 13, 16][tier], trails: false, wheels: false, thick: 4.2 + tier * 0.6, rings: tier + 1 };
  gunPlan(ctx, t.aim, t.recoil, color, { ...spec, brake: tier >= 1 || kind === 'flak' });
  ctx.restore();
}

// ── The eight base towers ──

function foxhole(ctx: Ctx, t: TowerState, time: number): void {
  const tier = Math.min(2, t.tier);
  if (tier === 2) {
    bunkerBarracks(ctx, t, time, 'allied');
    return;
  }
  emplacement(ctx, t, {
    weapon: (tr) => {
      if (tr === 0) {
        // Pup tent pitched at the back of the pit.
        ctx.beginPath();
        ctx.moveTo(-20, -2);
        ctx.lineTo(-8, -22);
        ctx.lineTo(4, -2);
        ctx.closePath();
        inkFill(ctx, FACTIONS.allied.uniform, 2);
        ctx.beginPath();
        ctx.moveTo(-8, -22);
        ctx.lineTo(-5, -2);
        inkStroke(ctx, 1.3);
        ctx.beginPath();
        ctx.moveTo(-8, -19);
        ctx.lineTo(-12, -2);
        ctx.lineTo(-4.5, -2);
        ctx.closePath();
        inkFill(ctx, INK, 1);
      }
      helmets(ctx, 'allied', tr === 0 ? [8] : [-8, 6]);
      pennant(ctx, 16, -6, PALETTE.steel, time + t.id, tr + 1);
    },
    props: (tr) => {
      if (tr === 1) {
        ammoStack(ctx, -22, -8);
        crate(ctx, 10, -14, 10, 6);
      } else crate(ctx, 8, -12, 9, 6);
    },
  });
}

function trench(ctx: Ctx, t: TowerState, time: number): void {
  const tier = Math.min(2, t.tier);
  if (tier === 2) {
    bunkerBarracks(ctx, t, time, 'axis');
    return;
  }
  emplacement(ctx, t, {
    weapon: (tr) => {
      if (tr === 0) {
        // Log-roofed dugout entrance.
        for (let i = 0; i < 3; i++) log(ctx, -24 + i * 1.5, -6 - i * 4, -6 - i * 1.5, -6 - i * 4, 3.4);
        ctx.beginPath();
        ctx.rect(-20, -6, 10, 6);
        inkFill(ctx, INK, 1);
      }
      helmets(ctx, 'axis', tr === 0 ? [6] : [-10, 6]);
      pennant(ctx, 18, -6, PALETTE.crimson, time + t.id, tr + 1);
    },
    props: (tr) => {
      if (tr === 1) {
        ammoStack(ctx, 10, -13, '#4F5550');
        crate(ctx, -24, -8, 9, 6, '#4F5550');
      } else crate(ctx, 10, -10, 9, 6, '#4F5550');
    },
  });
}

/** Helmets of men sheltering below the parapet. */
function helmets(ctx: Ctx, faction: FactionId, xs: number[]): void {
  for (const hx of xs) {
    ctx.beginPath();
    ctx.arc(hx, 2, 4, Math.PI, 0);
    ctx.closePath();
    inkFill(ctx, HELMET[faction], 1.3);
    if (!SILHOUETTE.on) {
      ctx.beginPath();
      ctx.arc(hx - 1, 1.2, 2.4, Math.PI * 1.1, Math.PI * 1.5);
      inkStroke(ctx, 0.9, rgba('#FFF3D6', 0.45));
    }
  }
}

/** T3 barracks: a closed concrete bunker with a roof hatch and lookout. */
function bunkerBarracks(ctx: Ctx, t: TowerState, time: number, faction: FactionId): void {
  bagRing(ctx, 29, 16.5, 'back', 1, 1);
  casemate(ctx, 26, 14.5, 14, 'back', false, true);
  casemate(ctx, 26, 14.5, 14, 'front', false, true);
  // Steel door set into the left flank, with steps down.
  quad(ctx, [[-24, 4], [-17, 7.5], [-17, -4], [-24, -7]]);
  inkFill(ctx, '#3E4440', 1.4);
  // Roof hatch with a lookout.
  drum(ctx, 4, -17, 5.5, 3.2, 2, shade(PALETTE.concrete, 0.05), shade(PALETTE.concrete, -0.3), 1.4);
  ctx.beginPath();
  ctx.arc(4, -19, 3.6, Math.PI, 0);
  ctx.closePath();
  inkFill(ctx, HELMET[faction], 1.3);
  // Periscope / vent pipe.
  tube(ctx, -8, -16, -8, -24, 1.8, PALETTE.slate);
  drapeNet(ctx, -30, -24, 20, 10, t.id + 3);
  drapeNet(ctx, 12, -2, 17, 10, t.id + 9);
  pennant(ctx, 18, -16, faction === 'axis' ? PALETTE.crimson : PALETTE.steel, time + t.id, 3);
  bagRing(ctx, 29, 16.5, 'front', 1, 1);
}

function fiftyCal(ctx: Ctx, t: TowerState): void {
  emplacement(ctx, t, {
    weapon: (tr) => machineGun(ctx, t, tr, false),
    crew: { dist: 14, lift: 0 },
    props: (tr) => tr >= 1 && ammoStack(ctx, 12, -12),
  });
}

function pillbox(ctx: Ctx, t: TowerState): void {
  const tier = Math.min(2, t.tier);
  if (tier < 2) {
    emplacement(ctx, t, {
      weapon: (tr) => machineGun(ctx, t, tr, true),
      crew: { dist: 13, lift: 0 },
      props: (tr) => tr >= 1 && ammoStack(ctx, 12, -12, '#4F5550'),
    });
    return;
  }
  bagRing(ctx, 30, 17, 'back', 1, 2);
  pillboxShell(ctx, t);
  drapeNet(ctx, -30, -34, 20, 11, t.id + 2);
  drapeNet(ctx, 14, -10, 16, 11, t.id + 5);
  bagRing(ctx, 30, 17, 'front', 1, 2);
}

function mortarPit(ctx: Ctx, t: TowerState): void {
  emplacement(ctx, t, {
    weapon: (tr) => mortarTube(ctx, t, tr),
    crew: { dist: 15, lift: 1 },
    props: (tr) => {
      ammoStack(ctx, 12, -11);
      if (tr >= 1) crate(ctx, -22, -8, 9, 6, '#5E6640');
    },
  });
}

function howitzer(ctx: Ctx, t: TowerState): void {
  emplacement(ctx, t, {
    rx: 29,
    ry: 16,
    gap: 0.45,
    weapon: (tr) => fieldGun(ctx, t, tr, FACTIONS.axis.uniform, 'howitzer'),
    crew: { dist: 20, lift: 2 },
    props: (tr) => tr >= 1 && ammoStack(ctx, 14, -12, '#5F6660'),
    barrelColor: FACTIONS.axis.uniform,
  });
}

function atGun(ctx: Ctx, t: TowerState): void {
  emplacement(ctx, t, {
    rx: 28,
    ry: 15,
    gap: 0.5,
    weapon: (tr) => fieldGun(ctx, t, tr, FACTIONS.allied.uniform, 'at'),
    crew: { dist: 18, lift: 0 },
    props: (tr) => tr >= 1 && ammoStack(ctx, -24, -10),
    barrelColor: FACTIONS.allied.uniform,
  });
}

function flak88(ctx: Ctx, t: TowerState): void {
  emplacement(ctx, t, {
    rx: 30,
    ry: 16,
    gap: 0.45,
    weapon: (tr) => fieldGun(ctx, t, tr, VEHICLE.axis, 'flak'),
    crew: { dist: 20, lift: 0 },
    props: (tr) => tr >= 1 && ammoStack(ctx, 15, -12, '#5F6660'),
    barrelColor: VEHICLE.axis,
  });
}

/** The T3 / Twin-MG hexagonal concrete pillbox with a Tobruk cupola. */
function pillboxShell(ctx: Ctx, t: TowerState): void {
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

/** Raised earth gun-berm: a ring mound with a shaded front face, pit inside. */
function earthBerm(ctx: Ctx, rx: number, ry: number): void {
  cached(ctx, `berm:${rx}:${ry}`, -rx - 12, -ry - 10, rx * 2 + 24, ry * 2 + 28, (c) => {
    drum(c, 0, 0, rx + 7, ry + 5.5, 7, PALETTE.mudLight, PALETTE.mud, 2.2);
    floorRaw(c, rx - 1, ry - 1.5, 0);
    // Track ruts across the floor, sandbag corners and spent brass.
    c.beginPath();
    c.moveTo(-rx + 4, 3);
    c.quadraticCurveTo(0, -1, rx - 6, 2);
    inkStroke(c, 2.4, rgba('#2E241A', 0.55));
    drawSandbag(c, -rx - 2, -ry + 1, 10, 5.5);
    drawSandbag(c, -rx + 6, -ry - 3, 10, 5.5);
    drawSandbag(c, rx + 1, ry - 2, 10, 5.5);
    for (let i = 0; i < 6; i++) {
      c.save();
      c.translate(-rx * 0.6 + seeded(rx, i) * rx * 1.2, -2 + seeded(ry, i) * ry * 0.9);
      c.rotate(seeded(rx + ry, i) * Math.PI);
      c.beginPath();
      c.rect(-2.2, -0.8, 4.4, 1.6);
      c.fillStyle = '#C9A23A';
      c.fill();
      c.lineWidth = 0.6;
      c.strokeStyle = INK;
      c.stroke();
      c.restore();
    }
  });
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

// ── Bespoke Tier-4 silhouettes ──

const DUNKELGELB = '#B89F6B';

/**
 * Jagdpanther ambush: an upright 3/4 casemate tank destroyer dug into a hide.
 * Dunkelgelb sloped casemate, olive/rust ambush stripes, the long 8.8cm L/71
 * with its double-baffle brake, and a camouflage net over the engine deck.
 */
/**
 * King Tiger boss emplacement: a whitewashed Tiger II dug hull-down in a deep
 * revetment, sandbag walls front and back, the long KwK 43 over the parapet.
 */
function kingTiger(ctx: Ctx, t: TowerState): void {
  vehicleBay(ctx, t.id + 7, 46, 24);
  bagRing(ctx, 46, 23, 'back', 2);
  // Winter whitewash over dunkelgelb: two flat tones per plane.
  const pal: Pal = { top: '#CFCDC2', side: '#97958A' };
  towerVehicle(ctx, t, 9, (v) => {
    vehicleModel(ctx, 'boss', 'axis', v, pal, 0, t.recoil * 5, false);
  });
  bagRing(ctx, 46, 23, 'front', 1, 0, 0.5);
  // Track links slung on the revetment and a bold boss pennant.
  if (!SILHOUETTE.on) {
    for (let i = 0; i < 6; i++) {
      roundRect(ctx, -30 + i * 4.2, 18, 3.6, 2.6, 0.6);
      inkFill(ctx, '#3A3A34', 0.8);
    }
  }
}

function jagdpanther(ctx: Ctx, t: TowerState): void {
  vehicleBay(ctx, t.id + 4, 40, 21);
  bagRing(ctx, 38, 18, 'back', 1);
  const pal: Pal = { top: shade(DUNKELGELB, 0.1), side: shade(DUNKELGELB, -0.16) };
  const casePal: Pal = { top: shade(DUNKELGELB, 0.18), side: shade(DUNKELGELB, -0.1) };
  towerVehicle(ctx, t, 8, (v) => {
    const hw = 11;
    const kick = t.recoil * 4;
    // Running gear.
    trackSide(ctx, v, -25, 25, -hw + 5, -hw, 7, 5, 2.9, 0);
    box(ctx, v, -24, 24, -hw + 5, hw - 5, 1.4, 7, shade(pal.side, -0.28), 1.1);
    trackSide(ctx, v, -25, 25, hw - 5, hw, 7, 5, 2.9, 0);
    // Lower hull with the long Panther glacis.
    hullSlab(ctx, v, [[-25, 7], [22, 7], [27, 10.5], [20, 15], [-25, 15]], hw + 0.4, pal);
    // Casemate: raked 80 mm front plate and a low roof, set back over the engine.
    hullSlab(ctx, v, [[-21, 15], [11, 15], [7, 21.5], [-21, 21.5]], hw - 2.4, casePal);
    sidePlateDetails(ctx, v, 'axis', hw + 0.45, -24, 19, 7, 14.6, -15, false);
    hullFittings(ctx, v, hw - 0.5, -25, 26, 8, 15);
    if (!SILHOUETTE.on) {
      // Olive and red-brown ambush stripes, clipped to the casemate side plate.
      const sideQuad = [
        proj(v, -21, hw - 2.36, 15),
        proj(v, 11, hw - 2.36, 15),
        proj(v, 7, hw - 2.36, 21.5),
        proj(v, -21, hw - 2.36, 21.5),
      ];
      ctx.save();
      quad(ctx, sideQuad);
      ctx.clip();
      ctx.lineCap = 'round';
      const stripes: [string, number][] = [['#5E6B45', -19], ['#7A4A2E', -13], ['#5E6B45', -7], ['#7A4A2E', 0], ['#5E6B45', 5], ['#7A4A2E', 9]];
      for (const [col, sx] of stripes) {
        const [ax, ay] = proj(v, sx, hw - 2.3, 14.6);
        const [bx, by] = proj(v, sx + 5, hw - 2.3, 22);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.quadraticCurveTo((ax + bx) / 2 + 2 * VOL.mirror, (ay + by) / 2, bx, by);
        ctx.lineWidth = 5.6;
        ctx.strokeStyle = rgba(col, 0.85);
        ctx.stroke();
      }
      // Shaded sill under the casemate.
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = hatch(ctx, INK, 3, 1);
      const [sx0, sy0] = proj(v, -21, hw - 2.3, 15);
      ctx.fillRect(sx0, sy0 - 3, 34 * VOL.mirror, 5);
      ctx.globalAlpha = 1;
      ctx.restore();
      // Panel seams, spare track links and the driver's periscope.
      for (const [x0, x1, z] of [[-19, 9, 18], [-19, 4, 20.6]] as const) {
        const [p0, q0] = proj(v, x0, hw - 2.3, z);
        const [p1, q1] = proj(v, x1, hw - 2.3, z);
        ctx.beginPath();
        ctx.moveTo(p0, q0);
        ctx.lineTo(p1, q1);
        inkStroke(ctx, 1, rgba(INK, 0.6));
      }
      for (let i = 0; i < 5; i++) {
        const x = -18 + i * 3.4;
        quad(ctx, [
          proj(v, x, hw - 2.28, 16),
          proj(v, x + 2.6, hw - 2.28, 16),
          proj(v, x + 2.6, hw - 2.28, 17.6),
          proj(v, x, hw - 2.28, 17.6),
        ]);
        inkFill(ctx, '#3A3530', 0.7);
      }
      const [px, py] = proj(v, 3, -3, 22.6);
      roundRect(ctx, px - 2.4, py - 1.6, 4.8, 3.2, 0.8);
      inkFill(ctx, '#2C2A25', 1);
    }
    // Commander's cupola.
    const [cx, cy] = proj(v, -12, -3.5, 22.6);
    drum(ctx, cx, cy, 3, 3 * v.k, 2.4, shade(DUNKELGELB, 0.12), shade(DUNKELGELB, -0.18), 1.2);
    // 8.8cm L/71 with the Saukopf mantlet and double-baffle brake.
    const [mx, my] = proj(v, 9.6, 0, 18.2);
    pipe(ctx, v, [7 - kick, 0, 18.2], [46 - kick, 0, 18.2], 2.4, shade(DUNKELGELB, -0.22));
    pipe(ctx, v, [46 - kick, 0, 18.2], [48.4 - kick, 0, 18.2], 5.2, shade(DUNKELGELB, -0.34));
    pipe(ctx, v, [49.9 - kick, 0, 18.2], [52.2 - kick, 0, 18.2], 5.2, shade(DUNKELGELB, -0.34));
    ellipse(ctx, mx, my, 5.8, 5.2);
    inkFill(ctx, shade(DUNKELGELB, -0.04), 1.8);
    if (!SILHOUETTE.on) {
      const [bx0, by0] = proj(v, 11 - kick, 0, 18.2);
      const [bx1, by1] = proj(v, 44 - kick, 0, 18.2);
      ctx.beginPath();
      ctx.moveTo(bx0, by0 - 0.9);
      ctx.lineTo(bx1, by1 - 0.9);
      inkStroke(ctx, 0.8, rgba('#FFF3D6', 0.5));
    }
    // Camouflage net draped over the rear deck.
    const net = [
      proj(v, -25, -13, 22.5),
      proj(v, -25, 13, 22.5),
      proj(v, -17, 13, 21.2),
      proj(v, -19.5, 6, 20.3),
      proj(v, -16, 0, 21.7),
      proj(v, -19.5, -6, 20.5),
      proj(v, -17, -13, 21.2),
    ];
    quad(ctx, net);
    ctx.fillStyle = rgba('#4A5236', 0.92);
    ctx.fill();
    if (!SILHOUETTE.on) {
      ctx.save();
      quad(ctx, net);
      ctx.clip();
      const xs = net.map((p) => p[0]);
      const ys = net.map((p) => p[1]);
      const nx0 = Math.min(...xs) - 2;
      const ny0 = Math.min(...ys) - 2;
      const nw = Math.max(...xs) - nx0 + 4;
      const nh = Math.max(...ys) - ny0 + 4;
      ctx.fillStyle = hatch(ctx, '#2C3324', 3, 1.1, true);
      ctx.fillRect(nx0, ny0, nw, nh);
      ctx.strokeStyle = rgba('#1F261C', 0.6);
      ctx.lineWidth = 0.7;
      for (let i = 1; i < 5; i++) {
        ctx.beginPath();
        ctx.moveTo(nx0, ny0 + (nh * i) / 5);
        ctx.lineTo(nx0 + nw, ny0 + (nh * i) / 5 - 2);
        ctx.stroke();
      }
      for (let i = 1; i < 7; i++) {
        ctx.beginPath();
        ctx.moveTo(nx0 + (nw * i) / 7, ny0);
        ctx.lineTo(nx0 + (nw * i) / 7 + 2, ny0 + nh);
        ctx.stroke();
      }
      for (let i = 0; i < 9; i++) {
        const rx = nx0 + seeded(t.id, i + 60) * nw;
        const ry = ny0 + seeded(t.id, i + 80) * nh;
        ellipse(ctx, rx, ry, 2.6, 1.5);
        ctx.fillStyle = ['#6C7A48', '#8A7A45', '#2F3A2C'][i % 3];
        ctx.fill();
      }
      ctx.restore();
    }
    quad(ctx, net);
    inkStroke(ctx, 1.4);
    // Net cords pegged to the hull corners.
    for (const [nx, ny] of net) {
      ctx.beginPath();
      ctx.moveTo(nx, ny);
      ctx.lineTo(nx + 3 * VOL.mirror, ny + 4);
      inkStroke(ctx, 0.9, rgba('#C9B48A', 0.6));
    }
  });
  bagRing(ctx, 38, 18, 'front', 1, 0, 0.7);
}

/** Small inked pine used for thickets around hides. */
function pineTree(ctx: Ctx, x: number, y: number, s: number): void {
  ellipse(ctx, x + 6 * s, y + 2, 9 * s, 3.5 * s);
  ctx.fillStyle = rgba('#141413', 0.35);
  ctx.fill();
  ctx.beginPath();
  ctx.rect(x - 1.4 * s, y - 5 * s, 2.8 * s, 6 * s);
  inkFill(ctx, '#5A4030', 1.1);
  for (let i = 0; i < 3; i++) {
    const ty = y - 4 * s - i * 8 * s;
    const w = (11 - i * 3) * s;
    ctx.beginPath();
    ctx.moveTo(x - w, ty);
    ctx.lineTo(x, ty - 13 * s);
    ctx.lineTo(x + w, ty);
    ctx.closePath();
    inkFill(ctx, i === 2 ? '#3F5A3A' : '#33492F', 1.5);
    if (!SILHOUETTE.on) {
      ctx.beginPath();
      ctx.moveTo(x - w * 0.8, ty - 1);
      ctx.lineTo(x - 1, ty - 11 * s);
      inkStroke(ctx, 1.2, rgba('#8FA066', 0.7));
    }
  }
}

/** Scout Sniper Nest: elevated timber-and-sandbag blind in a pine/ghillie thicket. */
function sniperNest(ctx: Ctx, t: TowerState, time: number): void {
  const ax = Math.cos(t.aim);
  const ay = Math.sin(t.aim);
  const deck = -20;
  // Thicket behind.
  pineTree(ctx, -24, -4, 1.05);
  pineTree(ctx, 22, -8, 0.9);
  for (const [bx, by, r] of [[-18, 6, 8], [16, 8, 7], [0, 10, 6]] as const) {
    circle(ctx, bx, by, r + 2);
    ctx.fillStyle = INK;
    ctx.fill();
    circle(ctx, bx, by, r);
    ctx.fillStyle = '#3B4A31';
    ctx.fill();
    circle(ctx, bx - r * 0.3, by - r * 0.35, r * 0.45);
    ctx.fillStyle = rgba(PALETTE.oliveLight, 0.55);
    ctx.fill();
  }
  // Stilts and cross-bracing.
  for (const [lx, ly] of [[-13, -3], [13, -3]] as const) log(ctx, lx, ly, lx + (lx < 0 ? 1 : -1), deck - 6, 2.2);
  for (const [lx, ly] of [[-15, 7], [15, 7]] as const) log(ctx, lx, ly, lx + (lx < 0 ? 2 : -2), deck + 2, 2.6);
  ctx.beginPath();
  ctx.moveTo(-14, 5);
  ctx.lineTo(13, deck + 4);
  ctx.moveTo(14, 5);
  ctx.lineTo(-13, deck + 4);
  inkStroke(ctx, 2.6);
  ctx.beginPath();
  ctx.moveTo(-14, 5);
  ctx.lineTo(13, deck + 4);
  ctx.moveTo(14, 5);
  ctx.lineTo(-13, deck + 4);
  inkStroke(ctx, 1.3, TIMBER);
  // Ladder.
  ctx.beginPath();
  ctx.moveTo(18, 9);
  ctx.lineTo(15, deck + 2);
  ctx.moveTo(23, 9);
  ctx.lineTo(20, deck + 2);
  inkStroke(ctx, 1.4);
  for (let i = 1; i < 5; i++) {
    const f = i / 5;
    ctx.beginPath();
    ctx.moveTo(18 - f * 3, 9 + f * (deck - 7));
    ctx.lineTo(23 - f * 3, 9 + f * (deck - 7));
    inkStroke(ctx, 1);
  }
  // Plank deck in 3/4.
  const top: [number, number][] = [[-17, deck + 2], [17, deck + 2], [14, deck - 8], [-14, deck - 8]];
  quad(ctx, [[-17, deck + 2], [17, deck + 2], [17, deck + 4.5], [-17, deck + 4.5]]);
  inkFill(ctx, shade(TIMBER, -0.3), 1.3);
  quad(ctx, top);
  inkFill(ctx, '#8C6A44', 1.6);
  if (!SILHOUETTE.on) {
    for (let i = 1; i < 6; i++) {
      ctx.beginPath();
      ctx.moveTo(-17 + i * 5.7, deck + 2);
      ctx.lineTo(-14 + i * 4.7, deck - 8);
      inkStroke(ctx, 0.7, rgba(INK, 0.45));
    }
  }
  // Rear sandbag wall on the deck.
  for (let i = 0; i < 4; i++) drawSandbag(ctx, -10.5 + i * 7, deck - 9, 7, 4.2);
  // Branch-thatch roof on two rear posts.
  for (const px of [-13, 13]) log(ctx, px, deck - 8, px, deck - 26, 1.6);
  ctx.beginPath();
  ctx.moveTo(-20, deck - 24);
  ctx.quadraticCurveTo(0, deck - 33, 20, deck - 24);
  ctx.lineTo(16, deck - 20);
  ctx.quadraticCurveTo(0, deck - 26, -16, deck - 20);
  ctx.closePath();
  inkFill(ctx, '#3F4E33', 1.6);
  if (!SILHOUETTE.on) {
    for (let i = 0; i < 12; i++) {
      const fx = -18 + i * 3.3;
      ctx.beginPath();
      ctx.moveTo(fx, deck - 22 - Math.sin((i / 11) * Math.PI) * 5);
      ctx.lineTo(fx + 0.8, deck - 16 - (i % 3) * 1.5 - Math.sin((i / 11) * Math.PI) * 4);
      inkStroke(ctx, 1.1, i % 2 ? '#6C7A48' : '#2F3A2C');
    }
  }
  // Two snipers: the shooter (prone-ready, aiming) and the spotter with binoculars.
  const facing: 1 | -1 = ax >= 0 ? 1 : -1;
  drawInfantry(ctx, -5 * facing, deck - 1, { faction: 'allied', role: 'scout', facing, anim: 0.2, moving: false, attacking: true, flash: false, scale: 0.6 });
  drawInfantry(ctx, 7 * facing, deck - 2, { faction: 'allied', role: 'scout', facing, anim: 1.3, moving: false, attacking: false, flash: false, scale: 0.6 });
  // Spotter's binoculars raised to the eyes.
  const bx = 7 * facing + 4 * facing;
  const by = deck - 15;
  ctx.beginPath();
  ctx.rect(bx - 1.6, by - 1.4, 3.2, 2.8);
  inkFill(ctx, '#2B2A26', 0.9);
  circle(ctx, bx + 1.8 * facing, by - 0.6, 1.1);
  inkFill(ctx, '#2B2A26', 0.8);
  // Long scoped rifle pushed out over the front parapet toward the target.
  const sx = -5 * facing + 3 * facing;
  const sy = deck - 9;
  const ex = sx + ax * 30;
  const ey = sy + ay * 18;
  tube(ctx, sx, sy, ex, ey, 1.6, WOOD);
  tube(ctx, sx + ax * 10, sy + ay * 6, ex, ey, 1.2, STEEL);
  tube(ctx, sx + ax * 4, sy - 2.4 + ay * 2.4, sx + ax * 12, sy - 2.4 + ay * 7.2, 1.6, '#2B2A26');
  if (Math.sin(time * 2.3 + t.id) > 0.9) {
    circle(ctx, sx + ax * 12, sy - 2.4 + ay * 7.2, 2.6);
    ctx.fillStyle = '#FFF3D6';
    ctx.fill();
  }
  // Front parapet: sandbags with a ghillie drape hanging over them.
  for (let i = 0; i < 5; i++) drawSandbag(ctx, -13 + i * 6.5, deck + 1, 6.6, 4);
  const drape: [number, number][] = [[-18, deck - 1], [18, deck - 1], [17, deck + 5], [12, deck + 9], [7, deck + 5], [1, deck + 10], [-5, deck + 6], [-11, deck + 10], [-17, deck + 6]];
  quad(ctx, drape);
  ctx.fillStyle = rgba('#4A5236', 0.85);
  ctx.fill();
  if (!SILHOUETTE.on) {
    ctx.save();
    quad(ctx, drape);
    ctx.clip();
    ctx.fillStyle = hatch(ctx, '#2C3324', 2.6, 1, true);
    ctx.fillRect(-20, deck - 2, 40, 14);
    ctx.restore();
  }
  quad(ctx, drape);
  inkStroke(ctx, 1.2);
  pineTree(ctx, 26, 12, 0.7);
}

// ── 2.5D projector: true 3/4 volumes for vehicles and gun carriages ────────
// Local space: x = forward, y = right, z = up. A View places the origin on
// screen, rotates the plan by `rot` and foreshortens depth by `k`.

export interface View {
  x: number;
  y: number;
  rot: number;
  k: number;
}
export type P3 = readonly [number, number, number];

export function view(x: number, y: number, rot: number, k = 0.7): View {
  return { x, y, rot, k };
}

export function proj(v: View, px: number, py: number, pz = 0): [number, number] {
  const c = Math.cos(v.rot);
  const s = Math.sin(v.rot);
  return [v.x + px * c - py * s, v.y + (px * s + py * c) * v.k - pz];
}

/** Sun from the upper-left and a little behind; returns a lit/shaded tone. */
function lightTone(v: View, base: string, nx: number, ny: number, nz: number): string {
  const c = Math.cos(v.rot);
  const s = Math.sin(v.rot);
  const wx = nx * c - ny * s;
  const wy = nx * s + ny * c;
  const l = Math.hypot(wx, wy, nz) || 1;
  const lam = (wx * VOL.mirror * -0.62 + wy * -0.3 + nz * 0.72) / l;
  return shade(base, (lam - 0.3) * VOL.toneK);
}

export function facing(v: View, nx: number, ny: number, nz: number): boolean {
  const c = Math.cos(v.rot);
  const s = Math.sin(v.rot);
  return (nx * s + ny * c) * 0.71 + nz * 0.7 > 0.02;
}

/** One planar face: drawn only if it faces the camera; toned by its normal. */
export function face(ctx: Ctx, v: View, pts: readonly P3[], n: P3, color: string, lw = 1.5, hatchIt = true): boolean {
  if (!facing(v, n[0], n[1], n[2])) return false;
  const sp = pts.map((p) => proj(v, p[0], p[1], p[2]));
  quad(ctx, sp);
  const tone = lightTone(v, color, n[0], n[1], n[2]);
  ctx.fillStyle = tone;
  ctx.fill();
  if (hatchIt && !SILHOUETTE.on) {
    const c = Math.cos(v.rot);
    const s = Math.sin(v.rot);
    const wx = (n[0] * c - n[1] * s) * VOL.mirror;
    if (wx > 0.35 && n[2] < 0.5) {
      ctx.save();
      quad(ctx, sp);
      ctx.clip();
      ctx.globalAlpha = 0.3;
      ctx.fillStyle = hatch(ctx, INK, 3, 0.9);
      const xs = sp.map((p) => p[0]);
      const ys = sp.map((p) => p[1]);
      ctx.fillRect(Math.min(...xs) - 2, Math.min(...ys) - 2, Math.max(...xs) - Math.min(...xs) + 4, Math.max(...ys) - Math.min(...ys) + 4);
      ctx.restore();
    }
  }
  quad(ctx, sp);
  ctx.lineJoin = 'round';
  ctx.lineWidth = lw;
  ctx.strokeStyle = INK;
  ctx.stroke();
  return true;
}

/** Axis-aligned box in local space. */
export function box(ctx: Ctx, v: View, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: string, lw = 1.5, top?: string): void {
  face(ctx, v, [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]], [-1, 0, 0], color, lw);
  face(ctx, v, [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], [1, 0, 0], color, lw);
  face(ctx, v, [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], color, lw);
  face(ctx, v, [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], [0, 1, 0], color, lw);
  face(ctx, v, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], top ?? color, lw);
}

/** Vertical prism over a convex plan polygon. */
function prism3(ctx: Ctx, v: View, pts: readonly (readonly [number, number])[], z0: number, z1: number, color: string, lw = 1.5, top?: string): void {
  const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
  const cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    let nx = b[1] - a[1];
    let ny = -(b[0] - a[0]);
    if (nx * ((a[0] + b[0]) / 2 - cx) + ny * ((a[1] + b[1]) / 2 - cy) < 0) {
      nx = -nx;
      ny = -ny;
    }
    const l = Math.hypot(nx, ny) || 1;
    face(ctx, v, [[a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]], [nx / l, ny / l, 0], color, lw);
  }
  if (top !== 'none') face(ctx, v, pts.map((p) => [p[0], p[1], z1] as const), [0, 0, 1], top ?? color, lw);
}


/** Barrel/pipe between two 3D points: inked cylinder with a lit edge. */
export function pipe(ctx: Ctx, v: View, a: P3, b: P3, w: number, color: string): void {
  const [ax, ay] = proj(v, a[0], a[1], a[2]);
  const [bx, by] = proj(v, b[0], b[1], b[2]);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  inkStroke(ctx, w + 2.4);
  inkStroke(ctx, w, color);
  if (!SILHOUETTE.on && w > 1.6) {
    ctx.beginPath();
    ctx.moveTo(ax, ay - w * 0.25);
    ctx.lineTo(bx, by - w * 0.25);
    inkStroke(ctx, Math.max(0.6, w * 0.22), rgba('#FFF3D6', 0.45));
  }
  ctx.lineCap = 'butt';
}

/** Run `draw` in the plane of a wheel standing at (x, y, z) (u along x, w up). */
function onWheelPlane(ctx: Ctx, v: View, x: number, y: number, z: number, draw: () => void): void {
  const c = Math.cos(v.rot);
  const s = Math.sin(v.rot);
  const [px, py] = proj(v, x, y, z);
  ctx.save();
  ctx.transform(c, s * v.k, 0, -1, px, py);
  draw();
  ctx.restore();
}

/** Road wheel / bogie: rubber tyre, steel disc, hub and spokes. */
function wheel3(ctx: Ctx, v: View, x: number, y: number, z: number, r: number, spokes = 0, tyre = '#2B2A26', disc = '#59604A', spin = 0): void {
  onWheelPlane(ctx, v, x, y, z, () => {
    ctx.rotate(spin);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = tyre;
    ctx.fill();
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2);
    ctx.fillStyle = disc;
    ctx.fill();
    ctx.lineWidth = 0.8;
    ctx.stroke();
    if (spokes) {
      ctx.beginPath();
      for (let i = 0; i < spokes; i++) {
        const a = (i / spokes) * Math.PI * 2;
        ctx.moveTo(Math.cos(a) * r * 0.2, Math.sin(a) * r * 0.2);
        ctx.lineTo(Math.cos(a) * r * 0.6, Math.sin(a) * r * 0.6);
      }
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.2, 0, Math.PI * 2);
    ctx.fillStyle = '#B8B09A';
    ctx.fill();
    ctx.lineWidth = 0.6;
    ctx.stroke();
  });
}


/** Churned vehicle bay: earth mound, track ruts, sandbag corners, spent brass. */
function vehicleBay(ctx: Ctx, seed: number, rx = 36, ry = 20): void {
  cached(ctx, `vbay:${rx}:${ry}:${seed % 3}`, -rx - 14, -ry - 14, rx * 2 + 28, ry * 2 + 30, (c) => {
    ellipse(c, 6, 6, rx + 6, ry + 5);
    c.fillStyle = CONTACT_SHADOW;
    c.fill();
    // Spoil mound: lit upper-left rim, shaded lower-right.
    ellipse(c, 0, 2, rx + 4, ry + 3.5);
    inkFill(c, '#6A5642', 1.8);
    c.save();
    ellipse(c, 0, 2, rx + 4, ry + 3.5);
    c.clip();
    c.globalAlpha = 0.35;
    c.fillStyle = hatch(c, INK, 3, 0.9);
    c.fillRect(0, 2, rx + 6, ry + 6);
    c.globalAlpha = 1;
    c.restore();
    c.beginPath();
    c.ellipse(0, 2, rx + 2.5, ry + 2.2, 0, Math.PI * 1.05, Math.PI * 1.65);
    inkStroke(c, 1.6, rgba('#C9B48A', 0.7));
    // Scraped floor.
    ellipse(c, 1, 3, rx - 3, ry - 3);
    inkFill(c, '#4C3D2E', 1.2);
    // Tire / track ruts curving in from the rear.
    for (const off of [-6, 6]) {
      c.beginPath();
      c.moveTo(-rx + 2, 4 + off * 0.55);
      c.quadraticCurveTo(-4, off * 0.5 + 2, rx - 8, off * 0.45 - 1);
      inkStroke(c, 3.2, rgba('#2E241A', 0.65));
      c.setLineDash([1, 2.2]);
      c.beginPath();
      c.moveTo(-rx + 2, 4 + off * 0.55);
      c.quadraticCurveTo(-4, off * 0.5 + 2, rx - 8, off * 0.45 - 1);
      inkStroke(c, 3.2, rgba('#7A644D', 0.55));
      c.setLineDash([]);
    }
    // Clods around the lip.
    for (let i = 0; i < 9; i++) {
      const a = seeded(seed, i) * Math.PI * 2;
      circle(c, Math.cos(a) * (rx + 3), 2 + Math.sin(a) * (ry + 2.5), 1.2 + seeded(seed, i + 9) * 1.4);
      inkFill(c, '#5A4836', 0.8);
    }
    // Sandbag corners.
    drawSandbag(c, -rx + 4, -ry + 6, 10, 5.5);
    drawSandbag(c, -rx + 12, -ry + 2.5, 10, 5.5);
    drawSandbag(c, -rx + 7, -ry + 1, 10, 5.5);
    drawSandbag(c, rx - 8, ry - 1, 10, 5.5);
    drawSandbag(c, rx - 16, ry + 2, 10, 5.5);
    // Spent shell casings.
    for (let i = 0; i < 7; i++) {
      const cx = -rx * 0.7 + seeded(seed, i + 20) * rx * 1.4;
      const cy = 6 + seeded(seed, i + 30) * (ry - 6);
      c.save();
      c.translate(cx, cy);
      c.rotate(seeded(seed, i + 40) * Math.PI);
      c.beginPath();
      c.rect(-2.2, -0.8, 4.4, 1.6);
      c.fillStyle = '#C9A23A';
      c.fill();
      c.lineWidth = 0.6;
      c.strokeStyle = INK;
      c.stroke();
      c.restore();
    }
  });
}

// ── Allied Tier-4 armour in true 3/4 ──

const OD = '#4A5440';





// ── Axis Tier-4 emplacements rebuilt ──

/** Flammenwerfer Regelbau: steel cupola on a concrete apron, twin fuel tanks. */
function flammenNest(ctx: Ctx, t: TowerState, time: number): void {
  const v = view(0, 6, 0);
  // Scorched apron ground.
  ellipse(ctx, 4, 10, 36, 18);
  ctx.fillStyle = CONTACT_SHADOW;
  ctx.fill();
  const apron: [number, number][] = [];
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * Math.PI * 2;
    apron.push([Math.cos(a) * 26, Math.sin(a) * 21]);
  }
  prism3(ctx, v, apron, 0, 4.5, PALETTE.concrete, 2, shade(PALETTE.concrete, 0.12));
  const ax = Math.cos(t.aim);
  const ay = Math.sin(t.aim);
  // Soot fan on the apron in the firing direction.
  if (!SILHOUETTE.on) {
    ctx.save();
    ctx.globalAlpha = 0.55;
    for (let i = 0; i < 7; i++) {
      const a = t.aim + (i - 3) * 0.16;
      const [sx, sy] = proj(v, Math.cos(a) * 12, Math.sin(a) * 12, 4.6);
      const [ex, ey] = proj(v, Math.cos(a) * 25, Math.sin(a) * 20, 4.6);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = '#1E1B19';
      ctx.stroke();
    }
    ctx.restore();
  }
  // Fuel tanks strapped on the far-left (drawn before the cupola).
  for (const [fx, fy] of [[-14, -11], [-8, -14]] as const) {
    const [cx, cy] = proj(v, fx, fy, 22);
    drum(ctx, cx, cy, 3.6, 2.4, 17, '#7A7466', '#5A5448', 1.4);
    for (const zz of [9, 17]) {
      ctx.beginPath();
      ctx.ellipse(cx, cy + 22 - zz, 3.6, 2.4, 0, 0, Math.PI);
      inkStroke(ctx, 1.4, '#3E3A33');
    }
    circle(ctx, cx + 1.4, cy + 6, 1.3);
    inkFill(ctx, '#E6DEC8', 0.7);
  }
  // Hoses into the cupola.
  const h0 = proj(v, -11, -12, 8);
  const h1 = proj(v, -6, -4, 10);
  ctx.beginPath();
  ctx.moveTo(h0[0], h0[1]);
  ctx.quadraticCurveTo(h0[0] + 2, h1[1] + 4, h1[0], h1[1]);
  inkStroke(ctx, 2.8);
  inkStroke(ctx, 1.4, '#3E3A33');
  // Steel cupola: vertical armoured wall + low dome, rivet band.
  const [cx, cy] = proj(v, 0, 0, 15);
  drum(ctx, cx, cy, 13, 13 * v.k, 10.5, '#6A6F72', '#4A4F52', 2.2);
  ctx.beginPath();
  ctx.ellipse(cx, cy, 13, 13 * v.k, 0, Math.PI, 0);
  ctx.quadraticCurveTo(cx + 13, cy - 7, cx, cy - 8.5);
  ctx.quadraticCurveTo(cx - 13, cy - 7, cx - 13, cy);
  ctx.closePath();
  inkFill(ctx, '#7C8184', 2);
  if (!SILHOUETTE.on) {
    ctx.beginPath();
    ctx.moveTo(cx - 9, cy - 3);
    ctx.quadraticCurveTo(cx - 6, cy - 7, cx, cy - 7.6);
    inkStroke(ctx, 1.2, rgba('#FFF3D6', 0.5));
    for (let i = 0; i < 12; i++) {
      const a = Math.PI * (i / 11);
      circle(ctx, cx - Math.cos(a) * 12, cy + 4 + Math.sin(a) * 13 * v.k * 0.95, 0.6);
      ctx.fillStyle = INK;
      ctx.fill();
    }
  }
  // Armoured firing slit on the cupola wall, facing the target.
  const visible = Math.sin(t.aim) > -0.35;
  const sx = cx + ax * 12.4;
  const sy = cy + 5 + ay * 12.4 * v.k;
  if (visible) {
    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(Math.max(0.35, Math.abs(ay) + 0.3), 1);
    roundRect(ctx, -4.5, -1.8, 9, 3.6, 1.5);
    inkFill(ctx, '#141413', 1);
    ctx.restore();
    // Soot around the port.
    ctx.globalAlpha = 0.45;
    ellipse(ctx, sx, sy - 3, 6, 3.4);
    ctx.fillStyle = '#1E1B19';
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  // Nozzle and pilot flame.
  const nx = sx + ax * 9;
  const ny = sy + ay * 9 * v.k;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(nx, ny);
  inkStroke(ctx, 4.4);
  inkStroke(ctx, 2.2, PALETTE.slateLight);
  const glow = 2.4 + Math.sin(time * 18 + t.id) * 0.8;
  circle(ctx, nx + ax * 2, ny + ay * 1.4, glow + 3);
  ctx.fillStyle = rgba(PALETTE.amber, 0.35);
  ctx.fill();
  circle(ctx, nx + ax * 2, ny + ay * 1.4, glow);
  ctx.fillStyle = '#FFB020';
  ctx.fill();
  circle(ctx, nx + ax * 2, ny + ay * 1.4, glow * 0.45);
  ctx.fillStyle = '#FFF3B0';
  ctx.fill();
}

/** Nebelwerfer 41: six-barrel rocket launcher on a wheeled split-trail carriage. */
function nebelwerfer(ctx: Ctx, t: TowerState): void {
  vehicleBay(ctx, t.id + 3, 34, 19);
  const v = view(2, 6, t.aim);
  const s = Math.sin(t.aim);
  const c = Math.cos(t.aim);
  // Rocket crates stacked at the back of the bay.
  crate(ctx, -34, -10, 11, 7, '#7A6A4A');
  crate(ctx, -32.5, -17, 10, 6.5, '#8A7A55');
  crate(ctx, 24, 6, 11, 7, '#7A6A4A');
  // Which side is nearer the viewer decides draw order.
  const nearSide = Math.sign(c) || 1;
  const wheelY = 10.5;
  // Split trails with spades.
  for (const side of [-nearSide, nearSide]) {
    if (side === nearSide) continue;
    box(ctx, v, -24, -2, side * 2.5 - 1.2, side * 2.5 + 1.2, 1, 3.2, '#4E5550', 1.3);
  }
  wheel3(ctx, v, 0, -nearSide * wheelY, 6, 6, 8, '#2B2A26', '#5F6660');
  box(ctx, v, -1.2, 1.2, -wheelY, wheelY, 5, 7, '#3E4440', 1.2);
  box(ctx, v, -24, -2, nearSide * 2.5 - 1.2, nearSide * 2.5 + 1.2, 1, 3.2, '#4E5550', 1.3);
  for (const side of [-1, 1]) box(ctx, v, -27, -23, side * 2.5 - 2.5, side * 2.5 + 2.5, 0, 2.6, '#3A3F3B', 1.1);
  // Cradle and blast shield.
  box(ctx, v, -5, 5, -4, 4, 7, 10, '#4E5550', 1.4);
  box(ctx, v, 6, 7.2, -9, 9, 5, 11, '#5A615B', 1.4);
  // Six tubes in a ring, breech low at the back, muzzles raised.
  const tubes = [0, 1, 2, 3, 4, 5].map((i) => {
    const a = (i / 6) * Math.PI * 2;
    return { l: Math.cos(a) * 4.6, z: Math.sin(a) * 4.6 };
  });
  tubes.sort((a, b) => a.l * c - b.l * c || a.z - b.z);
  const back = t.recoil * 2;
  for (const tb of tubes) {
    pipe(ctx, v, [-10 - back, tb.l, 13 + tb.z], [14 - back, tb.l, 19 + tb.z], 3.8, '#5E6B45');
    const [mx, my] = proj(v, 14 - back, tb.l, 19 + tb.z);
    circle(ctx, mx, my, 1.4);
    ctx.fillStyle = INK;
    ctx.fill();
  }
  // Clamp bands around the cluster.
  for (const f of [-4, 8]) {
    const [bx, by] = proj(v, f, 0, 14.5 + f * 0.25);
    ctx.beginPath();
    ctx.ellipse(bx, by, 6.6 * Math.abs(s) + 2, 6, 0, 0, Math.PI * 2);
    inkStroke(ctx, 1.4, '#3E4440');
  }
  wheel3(ctx, v, 0, nearSide * wheelY, 6, 6, 8, '#2B2A26', '#5F6660');
  // Two crewmen loading: one carries a rocket to the breech.
  const crewPos = [proj(v, -16, -7, 0), proj(v, -16, 7, 0)];
  crewPos.sort((a, b) => a[1] - b[1]);
  crewPos.forEach(([x, y], i) => {
    drawInfantry(ctx, x, y + 3, { faction: 'axis', role: 'soldier', facing: c >= 0 ? 1 : -1, anim: 0.3 + i, moving: false, attacking: i === 0, flash: false, scale: 0.7 });
    if (i === 1) {
      const fx = c >= 0 ? 1 : -1;
      ctx.beginPath();
      ctx.moveTo(x + fx * 1, y - 6);
      ctx.lineTo(x + fx * 11, y - 9);
      inkStroke(ctx, 4.2);
      inkStroke(ctx, 2.6, '#5E6B45');
      circle(ctx, x + fx * 11, y - 9, 1.8);
      inkFill(ctx, '#8A8F86', 0.8);
    }
  });
}

/** White Phosphorus battery: two 4.2-inch mortars with crews and WP rounds. */
function wpBattery(ctx: Ctx, t: TowerState, time: number): void {
  bagRing(ctx, 30, 17, 'back', 1);
  floor(ctx, 24, 12);
  const ax = Math.cos(t.aim);
  const ay = Math.sin(t.aim);
  // Aiming stakes out front, red/white banded.
  for (const k of [-1, 1]) {
    const x = 18 + k * 3;
    const y = -12 + k * 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - 14);
    inkStroke(ctx, 2.8);
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(x, y - i * 3.5);
      ctx.lineTo(x, y - i * 3.5 - 3.5);
      inkStroke(ctx, 1.5, i % 2 ? PALETTE.parchment : PALETTE.crimson);
    }
  }
  // WP rounds racked in an open crate: green bodies, yellow bands.
  crate(ctx, -26, -12, 13, 7, '#6B5A3C');
  for (let i = 0; i < 5; i++) {
    const rx = -24 + i * 2.6;
    roundRect(ctx, rx, -20, 2.2, 9, 1);
    inkFill(ctx, '#5E6640', 0.8);
    ctx.fillStyle = '#E2B43A';
    ctx.fillRect(rx, -17, 2.2, 1.4);
    circle(ctx, rx + 1.1, -20, 0.9);
    ctx.fillStyle = '#C9C3B2';
    ctx.fill();
  }
  const mortar = (ox: number, oy: number) => {
    const v = view(ox, oy, t.aim);
    const [bx, by] = proj(v, 0, 0, 1.8);
    drum(ctx, bx, by, 6.4, 6.4 * v.k, 1.8, '#6A6F72', '#4A4F52', 1.4);
    const jump = t.recoil * 2.5;
    const breech: P3 = [0, 0, 3];
    const muzzle: P3 = [8, 0, 27 + jump];
    const mid: P3 = [4.5, 0, 15];
    for (const side of [-1, 1]) pipe(ctx, v, mid, [10, side * 5, 0], 1, '#3E4440');
    pipe(ctx, v, breech, muzzle, 4.6, '#5E6640');
    const [mx, my] = proj(v, ...muzzle);
    ellipse(ctx, mx, my, 2.6, 1.5);
    inkFill(ctx, INK, 0.8);
    // Traverse handwheel.
    const [hx, hy] = proj(v, 4.5, 2.5, 14);
    circle(ctx, hx, hy, 1.8);
    inkStroke(ctx, 1);
  };
  const crewman = (x: number, y: number, i: number) =>
    drawInfantry(ctx, x, y, { faction: 'allied', role: 'soldier', facing: ax >= 0 ? 1 : -1, anim: 0.2 + i, moving: false, attacking: i === 0, flash: false, scale: 0.66 });
  // Back mortar + its loader, then front mortar + its loader.
  mortar(-6, -2);
  crewman(-14 - ax * 4, 0 - ay * 2, 0);
  mortar(8, 6);
  crewman(1 - ax * 4, 9 - ay * 2, 1);
  // The loader's round, held up to the muzzle.
  ctx.beginPath();
  ctx.moveTo(-10, -13);
  ctx.lineTo(-7, -17);
  inkStroke(ctx, 3.8);
  inkStroke(ctx, 2.2, '#5E6640');
  // Drifting phosphorus wisp.
  const w = (time * 0.6 + t.id) % 1;
  ctx.globalAlpha = 0.5 * (1 - w);
  circle(ctx, 10 + w * 8, -32 - w * 16, 4 + w * 6);
  inkFill(ctx, PALETTE.parchment, 1);
  ctx.globalAlpha = 1;
  bagRing(ctx, 30, 17, 'front', 1, 0, 0);
}

// ── Upright 3/4 vehicles ────────────────────────────────────────────────────
// Vehicles are never spun as top-down floorplans. Each is a small 3D model
// seen from one fixed 3/4 camera (side, front glacis and roof visible),
// mirrored for leftward travel and pitched at most ±0.18 rad on slopes.

/** Lighting/mirroring state for the projector while drawing a mirrored model. */
const VOL = { mirror: 1, toneK: 0.42 };
const SIDE_ROT = 0.3;
const SIDE_K = 0.6;

const VCOL: Record<FactionId, { top: string; side: string }> = {
  allied: { top: '#5E6B4E', side: '#3F4934' },
  axis: { top: '#B89F6B', side: '#8F7A4E' },
};

/** Run `draw` in the vertical plane x = const (u along +y, w up). */
function onPlaneX(ctx: Ctx, v: View, x: number, y: number, z: number, draw: () => void): void {
  const c = Math.cos(v.rot);
  const s = Math.sin(v.rot);
  const [px, py] = proj(v, x, y, z);
  ctx.save();
  ctx.transform(-s, c * v.k, 0, -1, px, py);
  draw();
  ctx.restore();
}

interface Pal {
  top: string;
  side: string;
}

/** Hull slab where up-facing strips take the deck colour and walls the side colour. */
function hullSlab(ctx: Ctx, v: View, profile: readonly (readonly [number, number])[], hw: number, pal: Pal, lw = 1.8): void {
  const n = profile.length;
  const cx = profile.reduce((a, p) => a + p[0], 0) / n;
  const cz = profile.reduce((a, p) => a + p[1], 0) / n;
  const strips: { pts: P3[]; nn: P3; col: string }[] = [];
  for (let i = 0; i < n; i++) {
    const a = profile[i];
    const b = profile[(i + 1) % n];
    let nx = b[1] - a[1];
    let nz = -(b[0] - a[0]);
    if (nx * ((a[0] + b[0]) / 2 - cx) + nz * ((a[1] + b[1]) / 2 - cz) < 0) {
      nx = -nx;
      nz = -nz;
    }
    const l = Math.hypot(nx, nz) || 1;
    strips.push({
      pts: [[a[0], -hw, a[1]], [b[0], -hw, b[1]], [b[0], hw, b[1]], [a[0], hw, a[1]]],
      nn: [nx / l, 0, nz / l],
      col: nz / l > 0.55 ? pal.top : nz / l > 0.15 ? shade(pal.top, -0.1) : pal.side,
    });
  }
  for (const st of strips) face(ctx, v, st.pts, st.nn, st.col, lw, false);
  face(ctx, v, profile.map((p) => [p[0], hw, p[1]] as const), [0, 1, 0], pal.side, lw);
}

/** Weld seams, rivets and an insignia stencilled on the near side plate. */
function sidePlateDetails(ctx: Ctx, v: View, faction: FactionId, hw: number, x0: number, x1: number, z0: number, z1: number, insX: number, flash: boolean): void {
  if (SILHOUETTE.on || flash) return;
  onWheelPlane(ctx, v, 0, hw + 0.05, 0, () => {
    ctx.strokeStyle = rgba(INK, 0.55);
    ctx.lineWidth = 0.7;
    for (const f of [0.33, 0.66]) {
      const x = x0 + (x1 - x0) * f;
      ctx.beginPath();
      ctx.moveTo(x, z0 + 0.6);
      ctx.lineTo(x, z1 - 0.6);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(x0 + 1, z1 - 1.2);
    ctx.lineTo(x1 - 1, z1 - 1.2);
    ctx.stroke();
    ctx.fillStyle = rgba(INK, 0.7);
    for (let x = x0 + 2; x < x1 - 1; x += 3.2) {
      ctx.beginPath();
      ctx.arc(x, z1 - 2.2, 0.35, 0, Math.PI * 2);
      ctx.fill();
    }
    // Insignia (the plane flips w, so draw it upright with scale(1,-1)).
    ctx.save();
    ctx.translate(insX, (z0 + z1) / 2);
    ctx.scale(VOL.mirror, -1);
    const r = Math.min(3.2, (z1 - z0) * 0.36);
    if (faction === 'allied') {
      ctx.beginPath();
      ctx.arc(0, 0, r + 0.9, 0, Math.PI * 2);
      ctx.fillStyle = PALETTE.parchment;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, 0, r + 0.2, 0, Math.PI * 2);
      ctx.fillStyle = VCOL.allied.side;
      ctx.fill();
      star(ctx, 0, 0, r);
      ctx.fillStyle = PALETTE.parchment;
      ctx.fill();
    } else balkenkreuz(ctx, 0, 0, r);
    ctx.restore();
  });
}

/** Tow hooks on the nose and an exhaust muffler across the rear deck. */
function hullFittings(ctx: Ctx, v: View, hw: number, x0: number, x1: number, zNose: number, zDeck: number): void {
  for (const yy of [hw - 2, -hw + 2]) {
    const [sx, sy] = proj(v, x1 + 0.4, yy, zNose);
    ctx.beginPath();
    ctx.arc(sx, sy, 1.4, 0, Math.PI * 2);
    inkStroke(ctx, 1.1);
  }
  pipe(ctx, v, [x0 + 1, -hw * 0.55, zDeck + 1.3], [x0 + 1, hw * 0.55, zDeck + 1.3], 2.4, '#3E3A33');
  const [ex, ey] = proj(v, x0 + 1, hw * 0.55, zDeck + 1.3);
  circle(ctx, ex, ey, 0.9);
  ctx.fillStyle = INK;
  ctx.fill();
}

/**
 * Track run in side view: dark box body, rubber-rimmed road wheels with hubs,
 * toothed drive sprocket at the front, idler at the rear, a sagging top
 * return run and tread cleats that crawl with `phase`.
 */
function trackSide(ctx: Ctx, v: View, x0: number, x1: number, yIn: number, yOut: number, h: number, n: number, r: number, phase: number): void {
  const yl = Math.min(yIn, yOut);
  const yh = Math.max(yIn, yOut);
  box(ctx, v, x0, x1, yl, yh, 0.4, h, '#34302B', 1.4, '#46413A');
  const out = Math.sign(yOut - yIn);
  if (!facing(v, 0, out, 0)) return;
  const yf = yOut + out * 0.3;
  const spin = phase * 0.45;
  // Bottom cleats.
  onWheelPlane(ctx, v, 0, yf, 0, () => {
    ctx.strokeStyle = rgba('#8A8475', 0.55);
    ctx.lineWidth = 0.8;
    const off = ((phase % 2.6) + 2.6) % 2.6;
    for (let x = x0 + 1 + off; x < x1 - 1; x += 2.6) {
      ctx.beginPath();
      ctx.moveTo(x, 0.6);
      ctx.lineTo(x, 1.8);
      ctx.stroke();
    }
  });
  // Sprocket and idler.
  wheel3(ctx, v, x1 - r * 0.9, yf, h * 0.62, r * 0.85, 8, '#2B2A26', '#4A4F52', spin);
  wheel3(ctx, v, x0 + r * 0.9, yf, h * 0.55, r * 0.8, 6, '#2B2A26', '#4A4F52', spin);
  for (let i = 0; i < n; i++) {
    const x = x0 + r * 2.2 + ((x1 - x0 - r * 4.4) * i) / Math.max(1, n - 1);
    wheel3(ctx, v, x, yf, r + 0.4, r, 0, '#232120', '#5F6660', spin);
  }
  // Top return run sagging between return rollers.
  onWheelPlane(ctx, v, 0, yf, 0, () => {
    ctx.beginPath();
    const segs = 4;
    for (let i = 0; i <= segs * 6; i++) {
      const f = i / (segs * 6);
      const x = x0 + 2 + (x1 - x0 - 4) * f;
      const z = h - 0.6 - Math.abs(Math.sin(f * segs * Math.PI)) * 1.1;
      if (i) ctx.lineTo(x, z);
      else ctx.moveTo(x, z);
    }
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = '#1A1816';
    ctx.stroke();
  });
}

/** A rubber-tyred road wheel on a wheeled vehicle (with mudguard arc). */
function roadWheel(ctx: Ctx, v: View, x: number, y: number, r: number, phase: number): void {
  wheel3(ctx, v, x, y, r, r, 6, '#232120', '#59604A', phase * 0.5);
}

interface TurretSpec {
  kind: 'round' | 'box' | 'wedge' | 'open' | 'none';
  x: number;
  rx: number;
  ry: number;
  z0: number;
  z1: number;
}

function turretPoly(t: TurretSpec): [number, number][] {
  const pts: [number, number][] = [];
  if (t.kind === 'round' || t.kind === 'open') {
    const m = t.kind === 'open' ? 6 : 10;
    for (let i = 0; i < m; i++) {
      const a = ((i + 0.5) / m) * Math.PI * 2;
      pts.push([t.x + Math.cos(a) * t.rx, Math.sin(a) * t.ry]);
    }
  } else if (t.kind === 'box') {
    pts.push([t.x - t.rx, -t.ry], [t.x + t.rx * 0.7, -t.ry], [t.x + t.rx, -t.ry * 0.6], [t.x + t.rx, t.ry * 0.6], [t.x + t.rx * 0.7, t.ry], [t.x - t.rx, t.ry]);
  } else {
    pts.push([t.x - t.rx, -t.ry], [t.x + t.rx * 0.45, -t.ry], [t.x + t.rx, -t.ry * 0.45], [t.x + t.rx, t.ry * 0.45], [t.x + t.rx * 0.45, t.ry], [t.x - t.rx, t.ry]);
  }
  return pts;
}

/** Turret wall + roof, commander's cupola with hatch, then the gun. */
function drawTurret(ctx: Ctx, v: View, t: TurretSpec, pal: Pal, gun: { len: number; w: number; brake: boolean; kick: number } | null, crew: FactionId | null): void {
  if (t.kind === 'none') return;
  const poly = turretPoly(t);
  if (gun && gun.len > 0) {
    // Gun behind the turret when the barrel is on the far side is never the case here: it points forward (+x).
  }
  prism3(ctx, v, poly, t.z0, t.z1, pal.side, 1.8, t.kind === 'open' ? 'none' : pal.top);
  if (t.kind === 'open') {
    const inner = poly.map(([x, y]) => [t.x + (x - t.x) * 0.8, y * 0.8] as const);
    quad(ctx, poly.map(([x, y]) => proj(v, x, y, t.z1)));
    ctx.fillStyle = shade(pal.top, 0.05);
    ctx.fill();
    inkStroke(ctx, 1.5);
    quad(ctx, inner.map(([x, y]) => proj(v, x, y, t.z1)));
    ctx.fillStyle = '#211E1A';
    ctx.fill();
    inkStroke(ctx, 1);
    if (crew) {
      for (const [dx, dy] of [[-t.rx * 0.3, -t.ry * 0.25], [t.rx * 0.15, t.ry * 0.3]] as const) {
        const [hx, hy] = proj(v, t.x + dx, dy, t.z1 + 0.8);
        ctx.beginPath();
        ctx.arc(hx, hy, 2.3, Math.PI, 0);
        ctx.closePath();
        inkFill(ctx, HELMET[crew], 1);
      }
    }
  } else if (!SILHOUETTE.on) {
    // Commander's cupola with an open hatch lid.
    const [cx, cy] = proj(v, t.x - t.rx * 0.35, -t.ry * 0.2, t.z1 + 2);
    drum(ctx, cx, cy, 2.8, 2.8 * v.k, 2, shade(pal.top, 0.05), pal.side, 1.2);
    ctx.beginPath();
    ctx.ellipse(cx - 1.5 * VOL.mirror, cy - 2.2, 2.6, 1, -0.5 * VOL.mirror, 0, Math.PI * 2);
    inkFill(ctx, shade(pal.top, -0.1), 1);
    // Lit rim on the roof edge.
    const [ax, ay] = proj(v, t.x - t.rx * 0.8, -t.ry * 0.7, t.z1);
    const [bx, by] = proj(v, t.x + t.rx * 0.5, -t.ry * 0.85, t.z1);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    inkStroke(ctx, 1, rgba('#FFF3D6', 0.45));
  }
  if (gun && gun.len > 0) {
    const zb = (t.z0 + t.z1) / 2 + 0.3;
    const x0 = t.x + t.rx * 0.85 - gun.kick;
    // Mantlet.
    const [mx, my] = proj(v, t.x + t.rx * 0.95, 0, zb);
    roundRect(ctx, mx - 2.2, my - gun.w * 1.1, 4.4, gun.w * 2.2, 1.2);
    inkFill(ctx, shade(pal.side, 0.05), 1.3);
    pipe(ctx, v, [x0, 0, zb], [x0 + gun.len, 0, zb], gun.w, shade(pal.side, -0.1));
    if (gun.brake) pipe(ctx, v, [x0 + gun.len - 1.5, 0, zb], [x0 + gun.len + 1.6, 0, zb], gun.w + 1.8, shade(pal.side, -0.25));
  }
}

type VehicleKind = 'tank' | 'halftrack' | 'recon' | 'rocket' | 'heavy' | 'boss';

/** Draw one vehicle model at the origin (local +x = forward). */
function vehicleModel(ctx: Ctx, kind: VehicleKind, faction: FactionId, v: View, pal: Pal, phase: number, kick: number, flash: boolean): void {
  const ax = faction === 'axis';
  if (kind === 'tank' || kind === 'heavy' || kind === 'boss' || (kind === 'rocket' && !ax)) {
    const big = kind === 'boss' ? 1.3 : kind === 'heavy' ? 1.16 : 1;
    const L = 46 * big;
    const hw = 11 * big;
    const tw = 5 * big;
    const gH = 8 * big;
    const hTop = gH + 7 * big;
    const x0 = -L / 2;
    const x1 = L / 2;
    const doubleT = kind === 'boss' && !ax;
    trackSide(ctx, v, x0, x1, -hw + tw, -hw, gH, 5, 2.7 * big, phase);
    box(ctx, v, x0 + 1, x1 - 1, -hw + tw, hw - tw, 1.5, gH, shade(pal.side, -0.2), 1.2);
    trackSide(ctx, v, x0, x1, hw - tw, hw, gH, ax ? 8 : 5, (ax ? 2.2 : 2.7) * big, phase);
    if (doubleT) trackSide(ctx, v, x0 + 2, x1 - 2, hw, hw + tw, gH, 5, 2.7 * big, phase);
    // Upper hull: Panzer/Tiger boxy fronts, Allied/King Tiger sloped glacis.
    const boxy = ax && kind !== 'boss';
    const profile: [number, number][] = boxy
      ? [[x0, gH - 1], [x1 - 1, gH - 1], [x1 + 1, gH + 2.5 * big], [x1 - 3 * big, hTop], [x0, hTop]]
      : [[x0, gH - 1], [x1 - 2, gH - 1], [x1 + 1.5, gH + 1.5 * big], [x1 - 10 * big, hTop], [x0, hTop]];
    hullSlab(ctx, v, profile, hw + (doubleT ? tw : 0.6), pal);
    if (ax && kind === 'tank') {
      // Schürzen side skirts.
      box(ctx, v, x0 + 3, x1 - 5, hw + 0.8, hw + 1.6, 3.5, gH + 0.8, pal.side, 1.3);
      if (!SILHOUETTE.on && !flash) {
        onWheelPlane(ctx, v, 0, hw + 1.65, 0, () => {
          ctx.strokeStyle = rgba(INK, 0.7);
          ctx.lineWidth = 0.8;
          for (let x = x0 + 9; x < x1 - 5; x += 6.5) {
            ctx.beginPath();
            ctx.moveTo(x, 3.6);
            ctx.lineTo(x, gH + 0.7);
            ctx.stroke();
          }
        });
      }
    }
    const sw = hw + (doubleT ? tw : 0.6);
    sidePlateDetails(ctx, v, faction, sw, x0 + 1, x1 - 4, gH, hTop, x0 + L * 0.28, flash);
    hullFittings(ctx, v, sw - 1, x0, x1, gH + 1, hTop);
    if (!SILHOUETTE.on) {
      // Engine deck grille.
      for (let i = 0; i < 4; i++) {
        const [a0, a1] = proj(v, x0 + 3 + i * 2.4, -hw * 0.5, hTop);
        const [b0, b1] = proj(v, x0 + 3 + i * 2.4, hw * 0.5, hTop);
        ctx.beginPath();
        ctx.moveTo(a0, a1);
        ctx.lineTo(b0, b1);
        inkStroke(ctx, 0.8, rgba(INK, 0.75));
      }
    }
    if (kind === 'boss' && !ax) {
      // T28: casemate superstructure with a hull-mounted 105 mm.
      box(ctx, v, x0 + 8, x1 - 14, -hw + 2, hw - 2, hTop, hTop + 8 * big, pal.side, 1.8, pal.top);
      pipe(ctx, v, [x1 - 15 - kick, 0, hTop + 4], [x1 + 20 - kick, 0, hTop + 4], 3.6, shade(pal.side, -0.1));
      return;
    }
    const tSpec: TurretSpec =
      kind === 'boss'
        ? { kind: 'wedge', x: -3, rx: 13, ry: 10, z0: hTop, z1: hTop + 8 }
        : kind === 'heavy'
          ? { kind: ax ? 'box' : 'round', x: -2, rx: 11, ry: 9.5, z0: hTop, z1: hTop + 7.5 }
          : { kind: ax ? 'box' : 'round', x: -2, rx: 9, ry: 8, z0: hTop, z1: hTop + 6.5 };
    const gun = {
      len: kind === 'boss' ? 38 : kind === 'heavy' ? 30 : ax ? 26 : 20,
      w: kind === 'boss' ? 3.6 : kind === 'heavy' ? 3.2 : 2.5,
      brake: ax || kind !== 'tank',
      kick,
    };
    drawTurret(ctx, v, tSpec, pal, gun, null);
    if (kind === 'rocket') {
      // T34 Calliope rack on struts above the turret.
      calliopeRack(ctx, v, tSpec.x, tSpec.z1, 12, 1);
    }
    return;
  }
  if (kind === 'halftrack' || kind === 'rocket') {
    // M3 / Sd.Kfz. 251 (and the Panzerwerfer on a halftrack chassis).
    const L = 44;
    const hw = 9.5;
    const x0 = -22;
    const x1 = 22;
    trackSide(ctx, v, x0, 4, -hw, -hw + 4, 7, 4, 2.4, phase);
    roadWheel(ctx, v, 15, -hw + 0.5, 4.4, phase);
    box(ctx, v, x0 + 1, x1 - 2, -hw + 4, hw - 4, 2, 7, shade(pal.side, -0.2), 1.2);
    trackSide(ctx, v, x0, 4, hw - 4, hw, 7, 4, 2.4, phase);
    // Body: troop compartment + engine hood.
    const body: [number, number][] = ax
      ? [[x0, 6], [10, 6], [x1, 8], [x1 - 1, 11], [9, 13.5], [x0 + 2, 15]]
      : [[x0, 6], [10, 6], [x1, 7], [x1, 12], [9, 13.5], [x0, 15]];
    hullSlab(ctx, v, body, hw, pal);
    // Mudguard and front wheel on the near side.
    box(ctx, v, 10, x1, hw, hw + 2.5, 8.5, 9.4, pal.side, 1.2);
    roadWheel(ctx, v, 15, hw + 2.2, 4.4, phase);
    // Open troop bay with helmets.
    const bay: [number, number][] = [[x0 + 2, -hw + 1.6], [6, -hw + 1.6], [6, hw - 1.6], [x0 + 2, hw - 1.6]];
    quad(ctx, bay.map(([x, y]) => proj(v, x, y, 14.6)));
    ctx.fillStyle = '#211E1A';
    ctx.fill();
    inkStroke(ctx, 1);
    if (kind === 'halftrack') {
      for (const [hx0, hy0] of [[-16, -3], [-10, 3], [-5, -3.5], [0, 2.5]] as const) {
        const [hx, hy] = proj(v, hx0, hy0, 15.6);
        ctx.beginPath();
        ctx.arc(hx, hy, 2.3, Math.PI, 0);
        ctx.closePath();
        inkFill(ctx, flash ? FLASH : HELMET[faction], 1);
      }
      // Pintle MG over the cab.
      pipe(ctx, v, [6, 0, 17], [16, 0, 17.5], 1.4, PALETTE.slate);
    } else {
      // Panzerwerfer: 10-tube launcher box on the rear deck.
      box(ctx, v, -19, -3, -7, 7, 15, 22, '#5E6B45', 1.6, '#6E7B55');
      onPlaneX(ctx, v, -3, 0, 0, () => {
        ctx.fillStyle = INK;
        for (let r = 0; r < 2; r++)
          for (let c = 0; c < 5; c++) {
            ctx.beginPath();
            ctx.arc(-5.6 + c * 2.8, 16.6 + r * 3.2, 1.05, 0, Math.PI * 2);
            ctx.fill();
          }
      });
    }
    // Armoured windshield visor.
    box(ctx, v, 8, 9.4, -hw + 1, hw - 1, 13.5, 17, shade(pal.side, 0.05), 1.3);
    sidePlateDetails(ctx, v, faction, hw, x0 + 1, 9, 7, 13.5, -10, flash);
    hullFittings(ctx, v, hw - 1, x0, x1, 8, 14);
    if (!SILHOUETTE.on) {
      for (let i = 0; i < 3; i++) {
        const [a0, a1] = proj(v, 12 + i * 2.5, -4, ax ? 12.5 - i * 0.6 : 12.2);
        const [b0, b1] = proj(v, 12 + i * 2.5, 4, ax ? 12.5 - i * 0.6 : 12.2);
        ctx.beginPath();
        ctx.moveTo(a0, a1);
        ctx.lineTo(b0, b1);
        inkStroke(ctx, 0.8, rgba(INK, 0.75));
      }
    }
    void L;
    return;
  }
  // Recon cars: M8 Greyhound (6 wheels, round turret) / Sd.Kfz. 222 (4 wheels, open hex turret).
  const hw = 8.5;
  const xs = ax ? [-10, 10] : [-11, 0, 11];
  for (const x of xs) roadWheel(ctx, v, x, -hw - 0.5, 4, phase);
  const body: [number, number][] = ax
    ? [[-19, 4], [17, 4], [21, 8], [12, 12.5], [-14, 12.5], [-20, 8.5]]
    : [[-19, 4], [18, 4], [20, 8], [13, 12], [-19, 12]];
  hullSlab(ctx, v, body, hw, pal);
  for (const x of xs) {
    box(ctx, v, x - 5, x + 5, hw, hw + 2, 8.4, 9.2, pal.side, 1.1);
    roadWheel(ctx, v, x, hw + 1.6, 4, phase);
  }
  sidePlateDetails(ctx, v, faction, hw, -18, 16, 5, 12, -4, flash);
  hullFittings(ctx, v, hw - 1, -19, 19, 6, 12.5);
  const t: TurretSpec = ax ? { kind: 'open', x: -1, rx: 6.5, ry: 6, z0: 12.5, z1: 16 } : { kind: 'round', x: -1, rx: 6.5, ry: 6, z0: 12, z1: 16.5 };
  drawTurret(ctx, v, t, pal, { len: ax ? 11 : 13, w: 1.6, brake: false, kick }, ax ? faction : null);
  if (ax && !SILHOUETTE.on) {
    // Anti-grenade mesh over the open turret.
    const [ax0, ay0] = proj(v, t.x - 6, -6, t.z1 + 2.2);
    const [bx0, by0] = proj(v, t.x + 6, 6, t.z1 + 2.2);
    ctx.save();
    ctx.globalAlpha = 0.7;
    ctx.fillStyle = hatch(ctx, INK, 2.2, 0.6, true);
    ctx.beginPath();
    ctx.ellipse((ax0 + bx0) / 2, (ay0 + by0) / 2, 7, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

/** Calliope rocket rack in side view: tube bundle on struts, open tube ends facing forward. */
function calliopeRack(ctx: Ctx, v: View, tx: number, zTop: number, hw: number, scale: number): void {
  const z0 = zTop + 3.5 * scale;
  const z1 = z0 + 5.5 * scale;
  const xb = tx - 9 * scale;
  const xf = tx + 10 * scale;
  for (const [f, l] of [[-5, -8], [-5, 8], [5, -8], [5, 8]] as const) pipe(ctx, v, [tx + f * 0.5, l * 0.5, zTop], [tx + f, l, z0], 0.9, '#3E4440');
  box(ctx, v, xb, xf, -hw, hw, z0, z1, '#5F6660', 1.5, '#6A716B');
  if (SILHOUETTE.on) return;
  for (let i = 1; i < 15; i++) {
    const l = -hw + (i / 15) * hw * 2;
    const [a0, a1] = proj(v, xb, l, z1);
    const [b0, b1] = proj(v, xf, l, z1);
    ctx.beginPath();
    ctx.moveTo(a0, a1);
    ctx.lineTo(b0, b1);
    inkStroke(ctx, 0.6, rgba(INK, 0.55));
  }
  onPlaneX(ctx, v, xf + 0.05, 0, 0, () => {
    ctx.fillStyle = INK;
    for (let r = 0; r < 4; r++)
      for (let c = 0; c < 15; c++) {
        ctx.beginPath();
        ctx.arc(-hw + ((c + 0.5) / 15) * hw * 2, z0 + ((r + 0.5) / 4) * (z1 - z0), 0.55, 0, Math.PI * 2);
        ctx.fill();
      }
  });
  for (const f of [xb + 4, xf - 4]) {
    const [a0, a1] = proj(v, f, -hw, z1);
    const [b0, b1] = proj(v, f, hw, z1);
    ctx.beginPath();
    ctx.moveTo(a0, a1);
    ctx.lineTo(b0, b1);
    inkStroke(ctx, 1.4, '#3E4440');
  }
}

/** Grounding for an upright vehicle: oval contact shadow + angled cast shadow (never mirrored). */
function vehicleShadow(ctx: Ctx, L: number, W: number): void {
  ctx.beginPath();
  ctx.moveTo(-L / 2 + 6, W * 0.3);
  ctx.lineTo(L / 2 + 6, W * 0.3);
  ctx.lineTo(L / 2 + 16, W * 0.3 + 9);
  ctx.lineTo(-L / 2 + 16, W * 0.3 + 9);
  ctx.closePath();
  ctx.fillStyle = rgba('#141413', 0.2);
  ctx.fill();
  contactShadow(ctx, 2, 1.5, L / 2 + 3, W * 0.42);
}

const VEH_DIMS: Record<VehicleKind, { L: number; W: number; half: number }> = {
  tank: { L: 48, W: 22, half: 42 },
  halftrack: { L: 46, W: 19, half: 36 },
  recon: { L: 42, W: 17, half: 32 },
  rocket: { L: 48, W: 22, half: 46 },
  heavy: { L: 56, W: 26, half: 50 },
  boss: { L: 62, W: 30, half: 60 },
};

/** Pose → upright model: mirror by travel direction, gentle pitch on slopes. */
function drawUprightVehicle(ctx: Ctx, x: number, y: number, v: VehiclePose, kind: VehicleKind): void {
  const m = Math.cos(v.heading) >= 0 ? 1 : -1;
  const tilt = Math.max(-0.18, Math.min(0.18, Math.sin(v.heading) * 0.18)) * m;
  const d = VEH_DIMS[kind];
  const pal: Pal = v.flash ? { top: FLASH, side: '#E6DEC8' } : VCOL[v.faction];
  ctx.save();
  ctx.translate(x, y);
  vehicleShadow(ctx, d.L, d.W);
  ctx.rotate(tilt);
  ctx.scale(m, 1);
  const prevM = VOL.mirror;
  VOL.mirror = m;
  const view0 = view(0, 0, SIDE_ROT, SIDE_K);
  try {
    vehicleModel(ctx, kind, v.faction, view0, pal, v.tread, (v.recoil ?? 0) * 3, v.flash);
  } finally {
    VOL.mirror = prevM;
    ctx.restore();
  }
}

// ── Battlefield wrecks: the real vehicle model, burnt out ─────────────────

const WRECK_PAL: Pal = { top: '#77695A', side: '#56493D' };

/**
 * A knocked-out vehicle as an upright 3/4 model (same ink pipeline as the
 * road vehicles): scorched hull plates with soot hatching and rust blooms,
 * penetration holes, a blown hatch lid on the ground, a thrown track run and
 * a twisted road wheel, a thin smoke wisp, contact and cast shadow.
 * Drawn on the ink plate only (the model inks itself), so two-plate printing
 * never doubles its line art.
 */
export function drawVehicleWreck(ctx: Ctx, kind: 'tank' | 'halftrack' | 'heavy', mirror: 1 | -1, tilt: number, seed: number, smoke = true): void {
  if (HAND.plate === 'color') return;
  const d = VEH_DIMS[kind];
  const r = (i: number) => {
    const x = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453;
    return x - Math.floor(x);
  };
  ctx.save();
  // Pass 1: grounding.
  vehicleShadow(ctx, d.L, d.W);
  // Thrown track: a loose run of links lying on the ground behind the hull.
  const tx0 = -d.L * 0.55 * mirror;
  ctx.beginPath();
  for (let i = 0; i <= 9; i++) {
    const x = tx0 - i * 3.6 * mirror;
    const y = d.W * 0.42 + Math.sin(i * 0.9 + seed) * 2.2 + i * 0.6;
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  }
  inkStroke(ctx, 4.6);
  inkStroke(ctx, 2.6, '#3A3632');
  for (let i = 0; i <= 9; i++) {
    const x = tx0 - i * 3.6 * mirror;
    const y = d.W * 0.42 + Math.sin(i * 0.9 + seed) * 2.2 + i * 0.6;
    ctx.beginPath();
    ctx.moveTo(x, y - 2);
    ctx.lineTo(x, y + 2);
    inkStroke(ctx, 0.8);
  }

  // The hull, rendered to its own small canvas so soot and rust can be laid
  // over its pixels only (source-atop), then stamped back.
  const m = ctx.getTransform();
  const px = Math.max(1, Math.hypot(m.a, m.b));
  const half = d.half + 8;
  const side = Math.ceil(half * 2 * px);
  const off = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (off) {
    off.width = side;
    off.height = side;
    const g = off.getContext('2d')!;
    g.setTransform(px, 0, 0, px, half * px, half * px);
    g.rotate(tilt);
    g.scale(mirror, 1);
    const prevM = VOL.mirror;
    VOL.mirror = mirror;
    try {
      vehicleModel(g, kind, kind === 'halftrack' ? 'allied' : 'axis', view(0, 0, SIDE_ROT, SIDE_K), WRECK_PAL, 0, 0, false);
    } finally {
      VOL.mirror = prevM;
    }
    g.setTransform(px, 0, 0, px, half * px, half * px);
    g.globalCompositeOperation = 'source-atop';
    // Soot hatching over everything, heavier scorch blotches, rust blooms.
    g.globalAlpha = 0.2;
    g.fillStyle = hatch(g, INK, 2.8, 0.8, true);
    g.fillRect(-half, -half, half * 2, half * 2);
    g.globalAlpha = 0.42;
    g.fillStyle = '#141413';
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      g.ellipse((r(i) - 0.5) * d.L * 0.8, -6 - r(i + 9) * 14, 5 + r(i + 3) * 7, 3 + r(i + 5) * 4, r(i + 7), 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 0.55;
    g.fillStyle = '#7C4A2E';
    for (let i = 0; i < 6; i++) {
      g.beginPath();
      g.ellipse((r(i + 20) - 0.5) * d.L * 0.9, -3 - r(i + 30) * 12, 1.5 + r(i + 40) * 3, 1 + r(i + 50) * 1.6, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    ctx.drawImage(off, -half, -half, half * 2, half * 2);
  }

  // Penetration holes in the visible hull side: dark core, lit torn rim.
  ctx.save();
  ctx.rotate(tilt);
  ctx.scale(mirror, 1);
  const v = view(0, 0, SIDE_ROT, SIDE_K);
  const hw = kind === 'halftrack' ? 9 : 11;
  for (let i = 0; i < 2; i++) {
    const [hx, hy] = proj(v, (r(i + 60) - 0.4) * d.L * 0.55, hw, 9 + r(i + 61) * 4);
    ctx.beginPath();
    ctx.arc(hx, hy, 2.1 + i * 0.6, 0, Math.PI * 2);
    inkFill(ctx, '#141413', 1);
    ctx.beginPath();
    ctx.arc(hx, hy, 3 + i * 0.6, Math.PI * 0.9, Math.PI * 1.6);
    inkStroke(ctx, 1, rgba('#C9A877', 0.8));
  }
  ctx.restore();

  // Blown hatch lid thrown onto the ground, and a twisted road wheel.
  const lx = (d.L * 0.3 + r(70) * 8) * mirror;
  const ly = d.W * 0.48;
  ctx.beginPath();
  ctx.ellipse(lx, ly, 4.5, 2.2, 0.4 * mirror, 0, Math.PI * 2);
  inkFill(ctx, '#4E463D', 1.4);
  ctx.beginPath();
  ctx.ellipse(lx - 0.6, ly - 0.6, 2.8, 1.2, 0.4 * mirror, 0, Math.PI * 2);
  inkStroke(ctx, 0.8, rgba('#C9A877', 0.6));
  const wx = (d.L * 0.58) * mirror;
  const wy = d.W * 0.3;
  ctx.beginPath();
  ctx.ellipse(wx, wy, 5, 3.6, 0.5, 0, Math.PI * 2);
  inkFill(ctx, '#3A3632', 1.4);
  ctx.beginPath();
  ctx.ellipse(wx, wy, 2.2, 1.5, 0.5, 0, Math.PI * 2);
  inkFill(ctx, '#5A534A', 1);
  ctx.beginPath();
  ctx.moveTo(wx - 4, wy + 2);
  ctx.lineTo(wx + 3.5, wy - 2.6);
  inkStroke(ctx, 1);

  // A thin smoke wisp still curling from the open hatch: soft stacked puffs
  // with one inked curl, thinning as it rises.
  if (smoke) {
    const sx = -d.L * 0.08 * mirror;
    const sy = -d.half * 0.5;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.bezierCurveTo(sx + 6, sy - 8, sx - 5, sy - 16, sx + 4, sy - 26);
    ctx.bezierCurveTo(sx + 9, sy - 32, sx + 3, sy - 38, sx + 8, sy - 44);
    ctx.lineCap = 'round';
    ctx.lineWidth = 7;
    ctx.strokeStyle = rgba('#6F6A60', 0.28);
    ctx.stroke();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = rgba('#8A847A', 0.35);
    ctx.stroke();
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = rgba('#141413', 0.3);
    ctx.stroke();
  }
  ctx.restore();
}

// ── Vehicle sprite cache ──
const VEH_RES = 2;
const VEH_CAP = 200;
const vehicleBitmaps = new Map<string, HTMLCanvasElement>();

function vehicleCached(ctx: Ctx, kind: VehicleKind, x: number, y: number, v: VehiclePose): void {
  const draw = (c: Ctx, xx: number, yy: number, vv: VehiclePose) => boldContour(c, () => drawUprightVehicle(c, xx, yy, vv, kind), 1.4);
  if (!INFANTRY_CACHE.on || v.flash || SILHOUETTE.on || typeof document === 'undefined') {
    draw(ctx, x, y, v);
    return;
  }
  const m = Math.cos(v.heading) >= 0 ? 1 : -1;
  const sq = Math.max(-4, Math.min(4, Math.round(Math.sin(v.heading) * 4)));
  const tq = Math.floor(((((v.tread % 5) + 5) % 5) / 5) * 3);
  const kq = (v.recoil ?? 0) > 0.3 ? 1 : 0;
  const key = `${kind}|${v.faction}|${m}|${sq}|${tq}|${kq}`;
  const half = VEH_DIMS[kind].half;
  let img = vehicleBitmaps.get(key);
  if (img) {
    vehicleBitmaps.delete(key);
    vehicleBitmaps.set(key, img);
  } else {
    img = document.createElement('canvas');
    img.width = img.height = Math.ceil(half * 2 * VEH_RES);
    const c = img.getContext('2d')!;
    c.setTransform(VEH_RES, 0, 0, VEH_RES, half * VEH_RES, half * VEH_RES);
    const boil = HAND.boil;
    HAND.boil = 0;
    const heading = Math.atan2(sq / 4, m * Math.sqrt(Math.max(0, 1 - (sq / 4) ** 2)));
    draw(c, 0, 0, { ...v, heading, tread: (tq * 5) / 3, recoil: kq });
    HAND.boil = boil;
    vehicleBitmaps.set(key, img);
    if (vehicleBitmaps.size > VEH_CAP) vehicleBitmaps.delete(vehicleBitmaps.keys().next().value!);
  }
  ctx.drawImage(img, x - half, y - half, half * 2, half * 2);
}

export function drawHalftrack(ctx: Ctx, x: number, y: number, v: VehiclePose): void {
  vehicleCached(ctx, 'halftrack', x, y, v);
}
export function drawTank(ctx: Ctx, x: number, y: number, v: VehiclePose): void {
  vehicleCached(ctx, 'tank', x, y, v);
}
export function drawRecon(ctx: Ctx, x: number, y: number, v: VehiclePose): void {
  vehicleCached(ctx, 'recon', x, y, v);
}
export function drawArmor(ctx: Ctx, x: number, y: number, v: VehiclePose, kind: 'rocket' | 'heavy' | 'boss'): void {
  vehicleCached(ctx, kind, x, y, v);
}

// ── Battlefield heroes ──────────────────────────────────────────────────────

/** Which infantry silhouette best matches a hero's kit. */
function heroRole(def: HeroDef): InfantryRole {
  switch (def.id) {
    case 'miller':
      return 'ranger';
    case 'vance':
      return 'scout';
    case 'callahan':
      return 'officer';
    case 'richter':
      return 'officer';
    case 'weber':
      return 'para';
    default:
      return 'elite';
  }
}

/** Rank chevrons floating above a hero's helmet: one per three levels. */
function heroChevrons(ctx: Ctx, x: number, y: number, level: number, color: string, scale: number): void {
  const n = Math.max(1, Math.min(3, Math.ceil(level / 3)));
  for (let i = 0; i < n; i++) {
    const yy = y - i * 4.4 * scale;
    ctx.beginPath();
    ctx.moveTo(x - 5 * scale, yy + 2.2 * scale);
    ctx.lineTo(x, yy);
    ctx.lineTo(x + 5 * scale, yy + 2.2 * scale);
    inkStroke(ctx, 3.4 * scale, rgba(INK, 0.85));
    inkStroke(ctx, 1.7 * scale, color);
  }
}

/** Faction roundel at the hero's feet: star for the Allies, cross for the Axis. */
function heroBaseMark(ctx: Ctx, x: number, y: number, faction: FactionId, accent: string): void {
  const rx = faction === 'allied' ? 17 : 18;
  ellipse(ctx, x, y + 1, rx, 6.2);
  ctx.fillStyle = rgba(accent, 0.16);
  ctx.fill();
  ctx.setLineDash([5, 4]);
  ellipse(ctx, x, y + 1, rx, 6.2);
  inkStroke(ctx, 1.6, rgba(accent, 0.95));
  ctx.setLineDash([]);
  ctx.save();
  ctx.translate(x, y + 1);
  ctx.scale(1, 0.38);
  if (faction === 'allied') {
    // Five-point star stencil.
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
      const r = i % 2 === 0 ? 4.6 : 2;
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    inkFill(ctx, rgba(accent, 0.9), 0.7);
  } else {
    ctx.beginPath();
    ctx.moveTo(-3.6, -1.6);
    ctx.lineTo(3.6, -1.6);
    ctx.moveTo(0, -4);
    ctx.lineTo(0, 1.2);
    inkStroke(ctx, 1.5, rgba(accent, 0.9));
  }
  ctx.restore();
}

/**
 * A battlefield hero, drawn in the same upright 3/4 cel style as the rest of
 * the cast. Foot heroes reuse the hand-inked infantry figure; tank aces are
 * upright command vehicles. Both stand on a faction roundel and wear rank
 * chevrons so they read instantly at a glance.
 */
export function drawHero(ctx: Ctx, hero: HeroState, time: number): void {
  const def = hero.def;
  const F = FACTIONS[def.faction];
  const x = hero.pos.x;
  const y = hero.pos.y;
  const firing = hero.attackTimer > def.attackInterval * (hero.def.chassis === 'foot' ? 0.7 : 0.86);

  ctx.save();
  if (def.chassis === 'foot') {
    // Faction roundel first, so the figure's own contact shadow and boots sit on it.
    heroBaseMark(ctx, x, y, def.faction, F.accent);
    drawInfantry(ctx, x, y, {
      faction: def.faction,
      role: heroRole(def),
      facing: hero.facing,
      anim: firing ? time * 7 + 1.3 : hero.anim,
      moving: hero.moving,
      attacking: firing,
      flash: hero.flash > 0,
      flashTone: hero.flash > 0.07 ? 'white' : 'crimson',
      scale: 1.4,
    });
    // Signature kit: Miller's scarf, Vance's bandolier, Callahan's headset.
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(hero.facing * 1.4, 1.4);
    if (def.id === 'miller') {
      ctx.beginPath();
      ctx.moveTo(-3.2, -18.2);
      ctx.lineTo(2.8, -16.2);
      inkStroke(ctx, 2.2, rgba(PALETTE.crimson, 0.9));
    } else if (def.id === 'vance') {
      ctx.beginPath();
      ctx.moveTo(-4, -17.4);
      ctx.lineTo(3.4, -12.4);
      inkStroke(ctx, 1.8, rgba(INK, 0.75));
      ctx.beginPath();
      ctx.moveTo(-1.2, -16.9);
      ctx.lineTo(-1.8, -14.2);
      ctx.moveTo(0.6, -15.9);
      ctx.lineTo(0, -13.2);
      inkStroke(ctx, 1.1, rgba(PALETTE.amber, 0.9));
    } else if (def.id === 'callahan') {
      ctx.beginPath();
      ctx.moveTo(2.2, -25.2);
      ctx.lineTo(5.4, -23.6);
      inkStroke(ctx, 1.4, rgba(INK, 0.9));
      circle(ctx, 5.6, -23.2, 1.3);
      inkFill(ctx, PALETTE.amber, 0.8);
    } else if (def.id === 'richter') {
      // Iron Cross at the throat.
      ctx.beginPath();
      ctx.moveTo(-1.4, -18.6);
      ctx.lineTo(1.4, -18.6);
      ctx.moveTo(0, -19.8);
      ctx.lineTo(0, -17.4);
      inkStroke(ctx, 1.3, PALETTE.steel);
    } else if (def.id === 'krell') {
      // Peaked cap braid.
      ctx.beginPath();
      ctx.moveTo(-4.6, -25.4);
      ctx.lineTo(4.8, -24.6);
      inkStroke(ctx, 1.3, PALETTE.amber);
    }
    ctx.restore();
    // Rank chevrons stencilled on the shoulder, clear of the height bar.
    heroChevrons(ctx, x + hero.facing * 7, y - 23, hero.level, PALETTE.amber, 0.6);
  } else {
    const kind = def.chassis === 'tiger' ? 'heavy' : 'tank';
    const s = def.chassis === 'tiger' ? 1.34 : 1.3;
    const recoil = hero.attackTimer > def.attackInterval * 0.86 ? 1 : 0;
    heroBaseMark(ctx, x, y, def.faction, F.accent);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    if (kind === 'tank') drawTank(ctx, 0, 0, { faction: def.faction, heading: hero.facing > 0 ? 0 : Math.PI, tread: hero.tread, flash: hero.flash > 0, seed: 3, recoil });
    else drawArmor(ctx, 0, 0, { faction: def.faction, heading: hero.facing > 0 ? 0 : Math.PI, tread: hero.tread, flash: hero.flash > 0, seed: 7, recoil }, 'heavy');
    // Command pennant on the turret antenna.
    const px = hero.facing * 6;
    ctx.beginPath();
    ctx.moveTo(px, -30);
    ctx.lineTo(px, -48);
    inkStroke(ctx, 1.4, INK);
    ctx.beginPath();
    ctx.moveTo(px, -48);
    ctx.quadraticCurveTo(px + 8, -46 + Math.sin(time * 3) * 1.2, px + 12, -43.5);
    ctx.quadraticCurveTo(px + 7, -42, px, -41.5);
    ctx.closePath();
    inkFill(ctx, F.accent, 0.9);
    ctx.restore();
    // Rank chevrons stencilled on the turret flank (the height bar is overhead).
    heroChevrons(ctx, x - hero.facing * 8, y - 25, hero.level, PALETTE.amber, 0.62);
  }
  ctx.restore();
}

/** Portrait bust for the HUD slot: same ink figure, framed for a square tile. */
export function drawHeroIcon(ctx: Ctx, def: HeroDef, level: number, w: number, h: number, time = 0): void {
  // Level is carried by the HUD plate / roster name line; the bust stays clean.
  void level;
  ctx.clearRect(0, 0, w, h);
  const cx = w / 2;
  const baseY = h - 8;
  ctx.save();
  // Printed-paper vignette behind the figure.
  ctx.fillStyle = 'rgba(230, 222, 200, 0.16)';
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.ellipse(cx, h * 0.45, w * 0.46, h * 0.46, 0, 0, Math.PI * 2);
  ctx.clip('evenodd');
  ctx.globalAlpha = 0.3;
  ctx.fillStyle = hatch(ctx, INK, 3, 0.8);
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
  if (def.chassis === 'foot') {
    drawInfantry(ctx, cx, baseY, {
      faction: def.faction,
      role: heroRole(def),
      facing: 1,
      anim: time * 0.6,
      moving: false,
      attacking: false,
      flash: false,
      scale: h / 40,
    });
  } else {
    const s = Math.min(1.5, w / 55);
    ctx.save();
    ctx.translate(cx, baseY - 16);
    ctx.scale(s, s);
    if (def.chassis === 'tiger') drawArmor(ctx, 0, 0, { faction: def.faction, heading: Math.PI, tread: 0, flash: false, seed: 2 }, 'heavy');
    else drawTank(ctx, 0, 0, { faction: def.faction, heading: Math.PI, tread: 0, flash: false, seed: 2 });
    ctx.restore();
  }
  ctx.restore();
}

/** Facing for vehicle towers (toward the nearest road), set by the renderer. */
export const TOWER_FACE = new Map<number, 1 | -1>();
const faceOf = (t: TowerState): 1 | -1 => TOWER_FACE.get(t.id) ?? (Math.cos(t.aim) >= 0 ? 1 : -1);

/** Run an upright model for a tower vehicle: mirrored to face the road, no pitch. */
function towerVehicle(ctx: Ctx, t: TowerState, oy: number, draw: (v: View) => void): void {
  const m = faceOf(t);
  ctx.save();
  ctx.translate(0, oy);
  ctx.scale(m, 1);
  const prevM = VOL.mirror;
  VOL.mirror = m;
  try {
    draw(view(0, 0, SIDE_ROT, SIDE_K));
  } finally {
    VOL.mirror = prevM;
    ctx.restore();
  }
}

/** M16 Quad-50: upright M3 halftrack with the Maxson M45 quad mount in its bay. */
function quad50(ctx: Ctx, t: TowerState): void {
  vehicleBay(ctx, t.id, 38, 20);
  towerVehicle(ctx, t, 6, (v) => {
    const pal = { top: '#56614A', side: OD };
    const hw = 9.5;
    trackSide(ctx, v, -22, 4, -hw, -hw + 4, 7, 4, 2.4, 0);
    roadWheel(ctx, v, 15, -hw + 0.5, 4.4, 0);
    box(ctx, v, -21, 20, -hw + 4, hw - 4, 2, 7, shade(OD, -0.2), 1.2);
    trackSide(ctx, v, -22, 4, hw - 4, hw, 7, 4, 2.4, 0);
    hullSlab(ctx, v, [[-22, 6], [10, 6], [22, 7], [22, 12], [9, 13.5], [-22, 13.5]], hw, pal);
    box(ctx, v, 10, 22, hw, hw + 2.5, 8.5, 9.4, OD, 1.2);
    roadWheel(ctx, v, 15, hw + 2.2, 4.4, 0);
    // Open fighting compartment.
    quad(ctx, [[-20, -hw + 1.5], [6, -hw + 1.5], [6, hw - 1.5], [-20, hw - 1.5]].map(([x, y]) => proj(v, x, y, 13.6)));
    ctx.fillStyle = '#211E1A';
    ctx.fill();
    inkStroke(ctx, 1);
    box(ctx, v, 8, 9.4, -hw + 1, hw - 1, 13.5, 17, shade(OD, 0.05), 1.3);
    // Maxson M45: pedestal, ammo chests, gunner, four .50s raised toward the road.
    const [px, py] = proj(v, -8, 0, 19);
    drum(ctx, px, py, 5.5, 5.5 * v.k, 5.5, '#5F6660', '#3E4440', 1.5);
    const g = proj(v, -14, 0, 13.5);
    drawInfantry(ctx, g[0], g[1], { faction: 'allied', role: 'soldier', facing: 1, anim: 0.4, moving: false, attacking: t.recoil > 0.3, flash: false, scale: 0.6 });
    for (const side of [-1, 1]) {
      const [cx, cy] = proj(v, -7, side * 6, 24);
      drum(ctx, cx, cy, 2.4, 2.4 * v.k, 5, '#6B6455', '#4A453B', 1.1);
    }
    const kick = t.recoil * 2;
    for (const [l, z] of [[-2.2, 24.5], [2.2, 24.5], [-2.2, 21], [2.2, 21]] as const) {
      pipe(ctx, v, [-6 - kick, l, z - 1], [13 - kick, l, z + 4], 2, '#7A8388');
    }
    for (const side of [-1, 1]) box(ctx, v, -4, -3, side * 4.2, side * 8, 18, 26, '#5F6660', 1.1);
    sidePlateDetails(ctx, v, 'allied', hw, -21, 9, 7, 13.5, -10, false);
    hullFittings(ctx, v, hw - 1, -22, 22, 8, 13.5);
  });
}

/** T34 Calliope: upright Sherman in a sandbagged hull-down pit with its rocket rack. */
function calliope(ctx: Ctx, t: TowerState): void {
  vehicleBay(ctx, t.id + 1, 38, 20);
  bagRing(ctx, 38, 20, 'back', 1, 3);
  towerVehicle(ctx, t, 8, (v) => {
    vehicleModel(ctx, 'rocket', 'allied', v, { top: '#56614A', side: OD }, 0, t.recoil * 2, false);
  });
  bagRing(ctx, 38, 20, 'front', 1, 3);
}

/** M18 Hellcat: upright tank destroyer, open-top turret with crew, long 76 mm. */
function hellcat(ctx: Ctx, t: TowerState): void {
  vehicleBay(ctx, t.id + 2, 38, 20);
  crate(ctx, -36, -6, 9, 6, '#5E6640');
  crate(ctx, -34.5, -12, 8, 5.5, '#6B5A3C');
  towerVehicle(ctx, t, 8, (v) => {
    const pal = { top: '#56614A', side: OD };
    const hw = 10.5;
    trackSide(ctx, v, -24, 22, -hw + 4.5, -hw, 7.5, 5, 2.9, 0);
    box(ctx, v, -23, 21, -hw + 4.5, hw - 4.5, 1.5, 7.5, shade(OD, -0.2), 1.2);
    trackSide(ctx, v, -24, 22, hw - 4.5, hw, 7.5, 5, 2.9, 0);
    hullSlab(ctx, v, [[-24, 6.5], [20, 6.5], [24, 9], [15, 13], [-24, 13]], hw + 0.5, pal);
    sidePlateDetails(ctx, v, 'allied', hw + 0.5, -23, 14, 7, 13, -14, false);
    hullFittings(ctx, v, hw - 0.5, -24, 24, 8, 13);
    drawTurret(ctx, v, { kind: 'open', x: -1, rx: 8.5, ry: 8, z0: 13, z1: 19 }, pal, { len: 30, w: 2.3, brake: true, kick: t.recoil * 4 }, 'allied');
  });
  crate(ctx, 28, 10, 9, 6, '#5E6640');
}

export function drawTier4(ctx: Ctx, t: TowerState, time: number): void {
  const b = t.def.branches[t.branch].id;
  const back = t.recoil * 5;
  switch (b) {
    case 'rangers': {
      foxhole(ctx, { ...t, tier: 1 }, time);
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
      trench(ctx, { ...t, tier: 1 }, time);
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
      quad50(ctx, t);
      break;
    }
    case 'suppressor': {
      bagRing(ctx, 29, 16, 'back', 2);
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
      bagRing(ctx, 29, 16, 'front', 2, 0, 0);
      break;
    }
    case 'wp': {
      wpBattery(ctx, t, time);
      break;
    }
    case 'calliope': {
      calliope(ctx, t);
      break;
    }
    case 'hellcat': {
      hellcat(ctx, t);
      break;
    }
    case 'sniper': {
      sniperNest(ctx, t, time);
      break;
    }
    case 'twinmg': {
      pillboxShell(ctx, { ...t, tier: 2 });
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
      flammenNest(ctx, t, time);
      break;
    }
    case 'nebel': {
      nebelwerfer(ctx, t);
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
      jagdpanther(ctx, t);
      break;
    }
  }
}
