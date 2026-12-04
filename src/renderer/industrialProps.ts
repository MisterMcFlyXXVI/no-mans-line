// ─────────────────────────────────────────────────────────────────────────────
// Theater 4 (Rhineland / Ruhr / Berlin) set dressing, hand-inked in the house
// style: bombed multi-storey brick factory walls with broken window frames,
// steel girder rubble, sandbagged street barricades, rail track sections,
// clustered scorched trees and scrub, and cracked concrete factory yards.
//
// Every drawer works at the origin, at scale `s`, and draws its geometry from
// `rng` only, so the two print plates (colour, then line art) match exactly.
// Two flat tone planes per surface, ink contours, contact shadows, no
// gradients. Light comes from the upper-left; lee faces carry hatching.
// ─────────────────────────────────────────────────────────────────────────────
import type { Rng } from '../engine/rng';
import { type Ctx, INK, blob, ellipse, inkFill, inkStroke, rgba } from './ink';

const BRICK = '#8C4C38';
const BRICK_DARK = '#4A2820';
const SLAB = '#A29C90';
const SLAB_SHADE = '#6E695F';
const STEEL = '#5C605C';
const STEEL_LIT = '#858A84';
const RUST = '#7C4A2E';
const TIMBER = '#6E5236';
const TIMBER_LIT = '#9A7650';
const CHAR = '#2A2522';
const CHAR_LIT = '#4E443C';
const SCRUB = '#5E5040';
const SCRUB_LIT = '#80705A';

type Pt = { x: number; y: number };

function poly(ctx: Ctx, pts: Pt[]): void {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
}

/** Loose rubble: brick and concrete chunks, each a lit top over a dark face. */
function rubblePile(ctx: Ctx, cx: number, cy: number, w: number, s: number, rng: Rng): void {
  blob(ctx, cx, cy + 2 * s, w * 0.55, 7 * s, rng, 0.2, 14);
  ctx.fillStyle = rgba('#5A5048', 0.85);
  ctx.fill();
  inkStroke(ctx, 1.2);
  const n = Math.round(w / (5 * s));
  for (let i = 0; i < n; i++) {
    const x = cx + rng.range(-0.48, 0.48) * w;
    const y = cy + rng.range(-4, 4) * s;
    const r = rng.range(2.2, 4.4) * s;
    const brick = rng.chance(0.55);
    poly(ctx, [{ x: x - r, y }, { x: x - r * 0.3, y: y - r * 0.9 }, { x: x + r, y: y - r * 0.5 }, { x: x + r * 0.8, y: y + r * 0.4 }]);
    inkFill(ctx, brick ? BRICK : SLAB, 1);
    poly(ctx, [{ x: x - r, y }, { x: x + r * 0.8, y: y + r * 0.4 }, { x: x + r * 0.4, y: y + r * 0.9 }, { x: x - r * 0.7, y: y + r * 0.6 }]);
    inkFill(ctx, brick ? BRICK_DARK : SLAB_SHADE, 1);
  }
}

// ── Bombed factory wall ─────────────────────────────────────────────────────

// ── Steel girder rubble ─────────────────────────────────────────────────────

/** One I-beam lying at angle `a`: lit flange top, shaded web, riveted, rust-bloomed. */
function girder(ctx: Ctx, x: number, y: number, len: number, a: number, s: number, rng: Rng): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  const h = 4.4 * s;
  const d = 3.4 * s;
  ctx.beginPath();
  ctx.rect(-len / 2, -h / 2, len, h);
  inkFill(ctx, STEEL, 1.6);
  ctx.beginPath();
  ctx.rect(-len / 2, -h / 2 - d, len, d);
  inkFill(ctx, STEEL_LIT, 1.6);
  // Web line and rivets.
  ctx.strokeStyle = rgba(INK, 0.55);
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(-len / 2, 0);
  ctx.lineTo(len / 2, 0);
  ctx.stroke();
  ctx.fillStyle = rgba(INK, 0.75);
  for (let r = -len / 2 + 3 * s; r < len / 2 - 2 * s; r += 4.5 * s) ctx.fillRect(r, -h / 2 - d * 0.55, 0.9 * s, 0.9 * s);
  // Rust blooms.
  for (let i = 0; i < 2; i++) {
    ellipse(ctx, rng.range(-0.4, 0.4) * len, rng.range(-1, 1) * s, rng.range(2, 4) * s, 1.4 * s);
    ctx.fillStyle = rgba(RUST, 0.85);
    ctx.fill();
  }
  // Torn end.
  ctx.beginPath();
  ctx.moveTo(len / 2, -h / 2 - d);
  ctx.lineTo(len / 2 + 2 * s, -h / 2);
  ctx.lineTo(len / 2 - 1 * s, h / 2);
  inkStroke(ctx, 1.4);
  ctx.restore();
}

export function drawGirders(ctx: Ctx, s: number, rng: Rng): void {
  ellipse(ctx, 4 * s, 4 * s, 34 * s, 9 * s);
  ctx.fillStyle = rgba(INK, 0.3);
  ctx.fill();
  rubblePile(ctx, 0, 2 * s, 46 * s, s, rng);
  const n = rng.int(3, 4);
  for (let i = 0; i < n; i++) {
    girder(ctx, rng.range(-10, 10) * s, rng.range(-6, 2) * s - i * 3 * s, rng.range(36, 54) * s, rng.range(-0.5, 0.5), s, rng);
  }
  // One beam reared up on the pile, end-on toward the light.
  girder(ctx, rng.range(-6, 6) * s, -8 * s, 30 * s, rng.chance(0.5) ? -0.9 : 0.9, s, rng);
}

// ── Sandbagged street barricade ─────────────────────────────────────────────

// ── Rail track section ──────────────────────────────────────────────────────

/** Ballast bed, timber sleepers and two rails, with a buffer stop at one end. */
export function drawRail(ctx: Ctx, s: number, rng: Rng): void {
  const len = 120 * s;
  const g = 8 * s; // half gauge
  // Ballast bed: lit top plane and a shaded shoulder toward the viewer.
  poly(ctx, [{ x: -len / 2, y: -g - 6 * s }, { x: len / 2, y: -g - 6 * s }, { x: len / 2, y: g + 6 * s }, { x: -len / 2, y: g + 6 * s }]);
  inkFill(ctx, '#7A7266', 1.4);
  ctx.fillStyle = '#5A5349';
  ctx.fillRect(-len / 2, g + 3 * s, len, 3 * s);
  ctx.fillStyle = rgba(INK, 0.35);
  for (let i = 0; i < 70; i++) ctx.fillRect(rng.range(-len / 2, len / 2), rng.range(-g - 5, g + 5) * 1, 1.2 * s, 1 * s);
  // Sleepers.
  for (let x = -len / 2 + 4 * s; x < len / 2 - 2 * s; x += 7 * s) {
    if (rng.chance(0.06)) continue; // a few blown out
    const tilt = rng.range(-0.05, 0.05);
    ctx.save();
    ctx.translate(x, 0);
    ctx.rotate(tilt);
    ctx.beginPath();
    ctx.rect(-1.8 * s, -g - 4 * s, 3.6 * s, 2 * g + 8 * s);
    inkFill(ctx, TIMBER, 0.9);
    ctx.fillStyle = rgba(TIMBER_LIT, 0.8);
    ctx.fillRect(-1.8 * s, -g - 4 * s, 1.2 * s, 2 * g + 8 * s);
    ctx.restore();
  }
  // Rails: dark web, bright worn head.
  for (const y of [-g, g]) {
    ctx.beginPath();
    ctx.moveTo(-len / 2, y);
    ctx.lineTo(len / 2, y);
    inkStroke(ctx, 3.4);
    inkStroke(ctx, 1.4, '#B9BDB4');
  }
  // One rail torn up and bent skyward by a shell.
  if (rng.chance(0.6)) {
    const bx = rng.range(-0.3, 0.3) * len;
    ctx.beginPath();
    ctx.moveTo(bx - 10 * s, -g);
    ctx.quadraticCurveTo(bx, -g - 2 * s, bx + 10 * s, -g - 14 * s);
    inkStroke(ctx, 3.6);
    inkStroke(ctx, 1.4, STEEL_LIT);
    ellipse(ctx, bx, 0, 10 * s, 6 * s);
    inkFill(ctx, '#3E3832', 1.2);
  }
  // Buffer stop: timber beam on a steel frame.
  const ex = len / 2 - 4 * s;
  ctx.beginPath();
  ctx.rect(ex - 3 * s, -g - 6 * s, 6 * s, 2 * g + 12 * s);
  inkFill(ctx, STEEL, 1.4);
  ctx.beginPath();
  ctx.rect(ex - 5 * s, -g - 6 * s, 3 * s, 2 * g + 12 * s);
  inkFill(ctx, '#9C3A2C', 1.2);
}

// ── Scorched tree clusters ──────────────────────────────────────────────────

/** A charred trunk: two tone planes, stub limbs snapped at odd angles. */
function charredTree(ctx: Ctx, x: number, y: number, h: number, lean: number, s: number, rng: Rng): void {
  const top = { x: x + lean * h, y: y - h };
  const w = 2.6 * s + h * 0.05;
  poly(ctx, [{ x: x - w, y }, { x: top.x - w * 0.35, y: top.y }, { x: top.x + w * 0.35, y: top.y + 1 }, { x: x + w, y }]);
  inkFill(ctx, CHAR, 1.6);
  poly(ctx, [{ x: x - w, y }, { x: top.x - w * 0.35, y: top.y }, { x: top.x, y: top.y + 1 }, { x: x - w * 0.1, y }]);
  ctx.fillStyle = CHAR_LIT;
  ctx.fill();
  const limbs = rng.int(2, 4);
  for (let i = 0; i < limbs; i++) {
    const f = rng.range(0.35, 0.9);
    const bx = x + (top.x - x) * f;
    const by = y + (top.y - y) * f;
    const dir = rng.chance(0.5) ? 1 : -1;
    const l = rng.range(6, 13) * s * (1.1 - f * 0.4);
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + dir * l, by - l * rng.range(0.3, 0.9));
    inkStroke(ctx, 2.4);
    inkStroke(ctx, 0.9, CHAR_LIT);
  }
  // Splintered crown.
  ctx.beginPath();
  ctx.moveTo(top.x - w * 0.5, top.y + 2);
  ctx.lineTo(top.x - w * 0.2, top.y - 4 * s);
  ctx.lineTo(top.x + w * 0.1, top.y);
  ctx.lineTo(top.x + w * 0.5, top.y - 3 * s);
  inkStroke(ctx, 1.4);
}

function scrubTuft(ctx: Ctx, x: number, y: number, r: number, rng: Rng): void {
  blob(ctx, x, y - r * 0.4, r, r * 0.6, rng, 0.3, 12);
  inkFill(ctx, SCRUB, 1.4);
  blob(ctx, x - r * 0.25, y - r * 0.6, r * 0.6, r * 0.34, rng, 0.3, 10);
  ctx.fillStyle = SCRUB_LIT;
  ctx.fill();
  ctx.strokeStyle = rgba(INK, 0.8);
  ctx.lineWidth = 0.8;
  for (let i = 0; i < 4; i++) {
    const a = -Math.PI / 2 + rng.range(-1, 1);
    ctx.beginPath();
    ctx.moveTo(x, y - r * 0.4);
    ctx.lineTo(x + Math.cos(a) * r * 1.3, y - r * 0.4 + Math.sin(a) * r * 1.3);
    ctx.stroke();
  }
}

/**
 * A stand of shelled woodland: three to six charred trunks of differing
 * height and lean over dry scrub, one shared contact shadow and ash ground.
 */
export function drawScorched(ctx: Ctx, s: number, rng: Rng): void {
  blob(ctx, 4 * s, 3 * s, 40 * s, 13 * s, rng, 0.2, 16);
  ctx.fillStyle = rgba('#3A332C', 0.55);
  ctx.fill();
  ctx.save();
  ctx.translate(8 * s, 4 * s);
  ctx.rotate(0.3);
  ellipse(ctx, 22 * s, 0, 40 * s, 8 * s);
  ctx.fillStyle = rgba(INK, 0.22);
  ctx.fill();
  ctx.restore();
  const n = rng.int(3, 6);
  const trees: { x: number; y: number; h: number; lean: number }[] = [];
  for (let i = 0; i < n; i++) {
    trees.push({
      x: rng.range(-30, 30) * s,
      y: rng.range(-8, 8) * s,
      h: rng.range(20, 46) * s,
      lean: rng.range(-0.22, 0.22),
    });
  }
  const tufts: { x: number; y: number; r: number }[] = [];
  for (let i = 0; i < rng.int(3, 5); i++) tufts.push({ x: rng.range(-36, 36) * s, y: rng.range(-4, 10) * s, r: rng.range(5, 9) * s });
  const all = [...trees.map((t) => ({ ...t, r: 0, k: 0 })), ...tufts.map((t) => ({ ...t, h: 0, lean: 0, k: 1 }))].sort((a, b) => a.y - b.y);
  for (const o of all) {
    if (o.k === 0) {
      ellipse(ctx, o.x + 2 * s, o.y + 1, 5 * s, 1.8 * s);
      ctx.fillStyle = rgba(INK, 0.45);
      ctx.fill();
      charredTree(ctx, o.x, o.y, o.h, o.lean, s, rng);
    } else {
      scrubTuft(ctx, o.x, o.y, o.r, rng);
    }
  }
}

// ── Cracked concrete factory yard ───────────────────────────────────────────

/** A poured slab with expansion joints, shell cracks, oil stains and weeds. */
export function drawYard(ctx: Ctx, s: number, rng: Rng): void {
  const w = 96 * s;
  const h = 58 * s;
  const sk = rng.range(-8, 8) * s;
  // Broken slab outline: straight poured edges chewed by shellfire.
  const corners: Pt[] = [
    { x: -w / 2 + sk, y: -h / 2 },
    { x: w / 2 + sk, y: -h / 2 + rng.range(-3, 3) * s },
    { x: w / 2, y: h / 2 },
    { x: -w / 2, y: h / 2 + rng.range(-3, 3) * s },
  ];
  const top: Pt[] = [];
  corners.forEach((c, i) => {
    const n = corners[(i + 1) % 4];
    for (let k = 0; k < 6; k++) {
      const f = k / 6;
      const bite = rng.chance(0.3) ? rng.range(3, 8) * s : rng.range(0, 1.5) * s;
      const mx = c.x + (n.x - c.x) * f;
      const my = c.y + (n.y - c.y) * f;
      const cx0 = -mx;
      const cy0 = -my;
      const l = Math.hypot(cx0, cy0) || 1;
      top.push({ x: mx + (cx0 / l) * bite, y: my + (cy0 / l) * bite });
    }
  });
  // Slab edge face toward the viewer (lower run of the outline, dropped 3 px).
  const lower = top.filter((p) => p.y > h * 0.2);
  poly(ctx, [...lower, ...lower.slice().reverse().map((p) => ({ x: p.x, y: p.y + 3 * s }))]);
  inkFill(ctx, SLAB_SHADE, 1.4);
  poly(ctx, top);
  inkFill(ctx, '#7C776C', 1.8);
  ctx.save();
  poly(ctx, top);
  ctx.clip();
  // Shade plane on the lower-right half of the slab.
  ctx.fillStyle = rgba('#5E594F', 0.35);
  ctx.beginPath();
  ctx.moveTo(w, -h);
  ctx.lineTo(w, h);
  ctx.lineTo(-w * 0.1, h);
  ctx.closePath();
  ctx.fill();
  // Expansion joints.
  ctx.strokeStyle = rgba(INK, 0.5);
  ctx.lineWidth = 1;
  for (let x = -w / 2 + 24 * s; x < w / 2; x += 24 * s) {
    ctx.beginPath();
    ctx.moveTo(x + sk, -h / 2);
    ctx.lineTo(x, h / 2);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(-w / 2, 0);
  ctx.lineTo(w / 2, 0);
  ctx.stroke();
  // Shell cracks radiating from a strike point.
  const cx = rng.range(-0.3, 0.3) * w;
  const cy = rng.range(-0.25, 0.25) * h;
  ctx.lineWidth = 0.9;
  for (let i = 0; i < 6; i++) {
    let x = cx;
    let y = cy;
    const a = rng.range(0, Math.PI * 2);
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 4; k++) {
      x += Math.cos(a + rng.range(-0.6, 0.6)) * rng.range(5, 11) * s;
      y += Math.sin(a + rng.range(-0.6, 0.6)) * rng.range(4, 8) * s;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ellipse(ctx, cx, cy, 6 * s, 3.6 * s);
  inkFill(ctx, '#3C3731', 1);
  // Oil stains (flat, two-step).
  for (let i = 0; i < 2; i++) {
    const ox = rng.range(-0.4, 0.4) * w;
    const oy = rng.range(-0.3, 0.3) * h;
    blob(ctx, ox, oy, 9 * s, 5 * s, rng, 0.3, 10);
    ctx.fillStyle = rgba('#2E2A26', 0.35);
    ctx.fill();
    blob(ctx, ox, oy, 5 * s, 3 * s, rng, 0.3, 8);
    ctx.fillStyle = rgba('#2E2A26', 0.35);
    ctx.fill();
  }
  // Weeds pushing through the joints.
  ctx.strokeStyle = '#5E6A44';
  ctx.lineWidth = 1;
  for (let i = 0; i < 8; i++) {
    const x = rng.range(-0.45, 0.45) * w;
    const y = rng.range(-0.4, 0.45) * h;
    for (let k = -1; k <= 1; k++) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + k * 2 * s, y - 4 * s);
      ctx.stroke();
    }
  }
  ctx.restore();
  // Broken-off chunks lying at the slab edges.
  rubblePile(ctx, -w * 0.38, h * 0.48, 22 * s, s, rng);
  rubblePile(ctx, w * 0.4, -h * 0.3, 16 * s, s, rng);
}
