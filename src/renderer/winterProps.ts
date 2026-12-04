// ─────────────────────────────────────────────────────────────────────────────
// Ardennes winter set dressing, hand-inked in the house style: four tree
// silhouettes (crooked spruce, storm-bent pine, dead snag, snow-laden scrub),
// clustered copses with one shared contact shadow, and battlefield vignettes —
// dragon's teeth, half-buried wrecks and crates, a fork signpost, a farmstead
// ruin and snow-filled shell craters.
//
// Every drawer works at the origin, at scale `s`, and draws its geometry from
// `rng` only, so the two print plates (colour, then line art) match exactly.
// Two flat tone planes per surface, ink contours, contact shadows, no
// gradients. Snow always sits on the upper-left (lit, windward) faces.
// ─────────────────────────────────────────────────────────────────────────────
import type { Rng } from '../engine/rng';
import { type Ctx, INK, blob, ellipse, hatch, inkFill, inkStroke, rgba, silhouette } from './ink';

let SNOW_LIT = '#DDE2E4';
let SNOW_BRIGHT = '#EEF2F3';
let SNOW_SHADE = '#9AA8B2';

/**
 * Shared vignettes (dragon's teeth, wrecks, crates, craters) are reused on the
 * scorched Rhineland maps: there their drifts become banked earth and ash.
 */
export function setDrift(kind: 'snow' | 'ash'): void {
  if (kind === 'ash') {
    SNOW_LIT = '#7E7464';
    SNOW_BRIGHT = '#958A78';
    SNOW_SHADE = '#544B40';
  } else {
    SNOW_LIT = '#DDE2E4';
    SNOW_BRIGHT = '#EEF2F3';
    SNOW_SHADE = '#9AA8B2';
  }
}
const NEEDLE = '#26352A';
const NEEDLE_LIT = '#3A4C3D';
const BARK = '#4A3626';
const DEAD = '#6E5E4C';
const DEAD_SHADE = '#45392D';
const CONCRETE = '#B3AE9F';
const CONCRETE_SHADE = '#7A766C';

type Pt = { x: number; y: number };

function poly(ctx: Ctx, pts: Pt[]): void {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
}

/** Contact pool under the base plus a long hatched throw to the lower-right. */
/**
 * Grove controls: `frost` scales conifer snow caps (0 off the winter maps) and
 * `ownShadow` lets a grove lay one shared shadow instead of one per tree.
 */
export const TREE = { frost: 1, ownShadow: true };

export function treeShadow(ctx: Ctx, s: number, len = 24): void {
  if (!TREE.ownShadow) return;
  ctx.save();
  ctx.translate(4 * s, 2 * s);
  ctx.rotate(0.35);
  ellipse(ctx, len * 0.6 * s, 0, len * s, 6 * s);
  ctx.fillStyle = rgba(INK, 0.26);
  ctx.fill();
  ctx.restore();
  ellipse(ctx, 1, 1, 8 * s, 2.8 * s);
  ctx.fillStyle = rgba(INK, 0.42);
  ctx.fill();
}

// ── Conifer tiers ───────────────────────────────────────────────────────────

interface Tier {
  pts: Pt[];
  /** Left bough tip, apex and right bough tip (for lighting and snow). */
  l: Pt;
  top: Pt;
  r: Pt;
}

/**
 * One whorl of boughs: a jagged triangle whose tips droop, with a scalloped
 * underside. `lean` shifts the apex; `wl`/`wr` let the crown grow lopsided.
 */
function tier(cx: number, yb: number, wl: number, wr: number, h: number, droop: number, lean: number, rng: Rng): Tier {
  const l = { x: cx - wl, y: yb + droop };
  const r = { x: cx + wr, y: yb + droop * 0.8 };
  const top = { x: cx + lean, y: yb - h };
  const pts: Pt[] = [l];
  const teeth = 4;
  for (let k = 1; k < teeth; k++) {
    const f = k / teeth;
    pts.push({ x: l.x + (top.x - l.x) * f + rng.range(-0.8, 0.8), y: l.y + (top.y - l.y) * f + (k % 2 ? 2.4 : -0.4) });
  }
  pts.push(top);
  for (let k = 1; k < teeth; k++) {
    const f = k / teeth;
    pts.push({ x: top.x + (r.x - top.x) * f + rng.range(-0.8, 0.8), y: top.y + (r.y - top.y) * f + (k % 2 ? -0.4 : 2.4) });
  }
  pts.push(r);
  // Scalloped underside: a few hanging bough ends.
  const n = 4;
  for (let k = 1; k < n; k++) {
    const f = 1 - k / n;
    const x = l.x + (r.x - l.x) * f;
    const y = yb + (k % 2 ? droop * 0.2 + 2 : droop * 0.6) + rng.range(-0.6, 0.6);
    pts.push({ x, y });
  }
  return { pts, l, top, r };
}

function paintConifer(ctx: Ctx, s: number, tiers: Tier[], trunk: Pt[], snow: number): void {
  snow *= TREE.frost;
  const draw = (): void => {
    poly(ctx, trunk);
    inkFill(ctx, BARK, 1.4);
    for (const t of tiers) {
      poly(ctx, t.pts);
      inkFill(ctx, NEEDLE, 1.2);
    }
  };
  silhouette(ctx, 0, 0, INK, draw, 2.2);
  draw();
  // Shade half of the trunk.
  ctx.save();
  poly(ctx, trunk);
  ctx.clip();
  ctx.fillStyle = rgba(INK, 0.4);
  ctx.fillRect(0, -200, 40, 220);
  ctx.restore();
  for (const t of tiers) {
    ctx.save();
    poly(ctx, t.pts);
    ctx.clip();
    // Lit plane: the windward (left) half of each whorl.
    ctx.beginPath();
    ctx.moveTo(t.l.x - 4, t.l.y + 4);
    ctx.lineTo(t.top.x, t.top.y - 2);
    ctx.lineTo(t.top.x - (t.top.x - t.l.x) * 0.1, t.l.y + 6);
    ctx.closePath();
    ctx.fillStyle = NEEDLE_LIT;
    ctx.fill();
    // Needle hatching on the lee side.
    ctx.strokeStyle = rgba(INK, 0.55);
    ctx.lineWidth = 0.8;
    for (let k = 0; k < 4; k++) {
      const f = 0.25 + k * 0.17;
      const hx = t.top.x + (t.r.x - t.top.x) * f;
      const hy = t.top.y + (t.r.y - t.top.y) * f;
      ctx.beginPath();
      ctx.moveTo(hx, hy + 1);
      ctx.lineTo(hx - 2.4 * s, hy + 6 * s);
      ctx.stroke();
    }
    ctx.restore();
    if (snow <= 0) continue;
    // Snow cap on the upper-left bough only: a lit lump with a 1 px ink belly.
    const mx = (t.l.x + t.top.x) / 2;
    const my = (t.l.y + t.top.y) / 2;
    const ax = t.l.x + (t.top.x - t.l.x) * 0.12;
    const ay = t.l.y + (t.top.y - t.l.y) * 0.12 - 1;
    const bx = t.top.x - 0.5;
    const by = t.top.y + 1.5;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.quadraticCurveTo(mx - 2.5 * s * snow, my - 3 * s * snow, bx, by);
    ctx.quadraticCurveTo(mx + 1.5 * s, my + 2.5 * s * snow, ax, ay);
    ctx.closePath();
    ctx.fillStyle = SNOW_LIT;
    ctx.fill();
    ctx.lineWidth = 0.9;
    ctx.strokeStyle = rgba(INK, 0.7);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.quadraticCurveTo(mx + 1.5 * s, my + 2.5 * s * snow, bx, by);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(ax + 1, ay - 0.6);
    ctx.quadraticCurveTo(mx - 2 * s * snow, my - 2.4 * s * snow, bx - 1, by - 0.6);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = SNOW_BRIGHT;
    ctx.stroke();
  }
}

/** Tall, narrow, slightly crooked Norway spruce with drooping boughs. */
export function drawSpruce(ctx: Ctx, s: number, rng: Rng): void {
  treeShadow(ctx, s, 30);
  const lean = rng.range(-2.5, 2.5) * s;
  const n = 6;
  const tiers: Tier[] = [];
  for (let i = 0; i < n; i++) {
    const f = i / (n - 1);
    const w = (14 - f * 10) * s * rng.range(0.9, 1.1);
    const yb = (-9 - i * 8.6) * s;
    const cx = lean * f + rng.range(-1, 1) * s;
    tiers.push(tier(cx, yb, w * rng.range(0.9, 1.1), w * rng.range(0.85, 1.05), 15 * s, 3.2 * s * (1 - f * 0.5), lean * 0.15, rng));
  }
  const trunk = [{ x: -2.2 * s, y: 0 }, { x: -1.4 * s, y: -12 * s }, { x: 1.4 * s, y: -12 * s }, { x: 2.2 * s, y: 0 }];
  paintConifer(ctx, s, tiers, trunk, 1);
}

/** Storm-bent pine: trunk bowed to the lee, boughs streaming one way, flat top. */
export function drawStormPine(ctx: Ctx, s: number, rng: Rng): void {
  treeShadow(ctx, s, 26);
  const bend = rng.range(5, 9) * s;
  const tiers: Tier[] = [];
  const n = 4;
  for (let i = 0; i < n; i++) {
    const f = i / (n - 1);
    const cx = bend * f * f;
    const yb = (-12 - i * 9) * s;
    const wl = (8 - f * 3) * s;
    const wr = (17 - f * 6) * s;
    tiers.push(tier(cx, yb, wl, wr, (f > 0.9 ? 9 : 13) * s, 2 * s, wr * 0.25, rng));
  }
  const trunk = [
    { x: -2.4 * s, y: 0 },
    { x: -1.6 * s + bend * 0.15, y: -14 * s },
    { x: bend * 0.55, y: -26 * s },
    { x: bend * 0.55 + 2.4 * s, y: -26 * s },
    { x: 1.4 * s + bend * 0.15, y: -14 * s },
    { x: 2.4 * s, y: 0 },
  ];
  paintConifer(ctx, s, tiers, trunk, 0.8);
}

/** Dead snow-snag: a shattered trunk with bare forked branches, snow on top. */
export function drawSnag(ctx: Ctx, s: number, rng: Rng): void {
  treeShadow(ctx, s, 22);
  const h = rng.range(38, 50) * s;
  const lean = rng.range(-3, 3) * s;
  // Geometry first so both passes match.
  type Br = { a: Pt; b: Pt; w: number };
  const branches: Br[] = [];
  const grow = (x: number, y: number, ang: number, len: number, w: number, depth: number): void => {
    const b = { x: x + Math.cos(ang) * len, y: y + Math.sin(ang) * len };
    branches.push({ a: { x, y }, b, w });
    if (depth <= 0) return;
    const forks = depth > 1 ? 2 : rng.int(1, 2);
    for (let k = 0; k < forks; k++) {
      const da = (k ? 1 : -1) * rng.range(0.35, 0.7);
      grow(b.x, b.y, ang + da, len * rng.range(0.55, 0.72), Math.max(0.9, w * 0.62), depth - 1);
    }
  };
  for (let i = 0; i < 4; i++) {
    const f = 0.35 + i * 0.16;
    const side = i % 2 ? 1 : -1;
    grow(lean * f, -h * f, -Math.PI / 2 + side * rng.range(0.6, 1.05), rng.range(9, 14) * s, 2.2 * s, 2);
  }
  const top = { x: lean, y: -h };
  const trunk = [
    { x: -3 * s, y: 0 },
    { x: lean - 1.4 * s, y: -h + 2 * s },
    { x: lean - 0.2 * s, y: -h - 3 * s },
    { x: lean + 0.8 * s, y: -h + 1 * s },
    { x: lean + 1.6 * s, y: -h - 1.5 * s },
    { x: lean + 1.8 * s, y: -h + 3 * s },
    { x: 3 * s, y: 0 },
  ];
  const draw = (): void => {
    for (const br of branches) {
      ctx.beginPath();
      ctx.moveTo(br.a.x, br.a.y);
      ctx.lineTo(br.b.x, br.b.y);
      inkStroke(ctx, br.w + 1.8);
    }
    poly(ctx, trunk);
    inkFill(ctx, DEAD, 1.6);
  };
  silhouette(ctx, 0, 0, INK, draw, 1.4);
  draw();
  for (const br of branches) {
    ctx.beginPath();
    ctx.moveTo(br.a.x, br.a.y);
    ctx.lineTo(br.b.x, br.b.y);
    inkStroke(ctx, br.w, DEAD);
  }
  // Shade plane down the lee side, with bark splits.
  ctx.save();
  poly(ctx, trunk);
  ctx.clip();
  ctx.fillStyle = DEAD_SHADE;
  ctx.beginPath();
  ctx.moveTo(0.4 * s, 0);
  ctx.lineTo(lean + 0.6 * s, -h - 4 * s);
  ctx.lineTo(lean + 10 * s, -h);
  ctx.lineTo(10 * s, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = rgba(INK, 0.55);
  ctx.lineWidth = 0.8;
  for (let k = 0; k < 3; k++) {
    const y0 = -h * rng.range(0.15, 0.8);
    ctx.beginPath();
    ctx.moveTo(lean * (-y0 / h) - 1 * s, y0);
    ctx.lineTo(lean * (-y0 / h) - 0.6 * s, y0 - rng.range(5, 9) * s);
    ctx.stroke();
  }
  ctx.restore();
  // Snow lying along the tops of branches that reach up-left, and the crown.
  ctx.lineCap = 'round';
  for (const br of branches) {
    if (br.b.x > br.a.x + 1) continue;
    ctx.beginPath();
    ctx.moveTo(br.a.x, br.a.y - br.w * 0.6);
    ctx.lineTo(br.b.x + (br.a.x - br.b.x) * 0.25, br.b.y + (br.a.y - br.b.y) * 0.25 - br.w * 0.6);
    ctx.lineWidth = Math.max(1, br.w * 0.7);
    ctx.strokeStyle = SNOW_BRIGHT;
    ctx.stroke();
  }
  ellipse(ctx, top.x - 0.4 * s, top.y + 1.2 * s, 2.6 * s, 1.3 * s);
  inkFill(ctx, SNOW_LIT, 0.8);
  // Drift banked against the windward foot.
  blob(ctx, -3 * s, -0.5 * s, 6 * s, 2.6 * s, rng, 0.2, 10);
  inkFill(ctx, SNOW_LIT, 1);
}

/** Low snow-laden scrub: overlapping mounds, each capped, twigs poking through. */
export function drawScrub(ctx: Ctx, s: number, rng: Rng): void {
  ellipse(ctx, 3 * s, 2 * s, 16 * s, 5 * s);
  ctx.fillStyle = rgba(INK, 0.3);
  ctx.fill();
  const mounds = Array.from({ length: rng.int(3, 5) }, (_, i) => ({
    x: (i - 2) * 6 * s + rng.range(-2, 2) * s,
    y: -rng.range(2, 6) * s,
    rx: rng.range(6, 9) * s,
    ry: rng.range(4.5, 6.5) * s,
    seed: rng.range(0, 1000),
  }));
  mounds.sort((a, b) => a.y - b.y);
  const twigs = Array.from({ length: 6 }, () => ({
    x: rng.range(-12, 12) * s,
    y: -rng.range(4, 9) * s,
    a: -Math.PI / 2 + rng.range(-0.9, 0.9),
    l: rng.range(4, 8) * s,
  }));
  for (const tw of twigs) {
    ctx.beginPath();
    ctx.moveTo(tw.x, tw.y);
    ctx.lineTo(tw.x + Math.cos(tw.a) * tw.l, tw.y + Math.sin(tw.a) * tw.l);
    inkStroke(ctx, 2);
    inkStroke(ctx, 0.9, DEAD);
  }
  for (const m of mounds) {
    ellipse(ctx, m.x, m.y, m.rx, m.ry);
    inkFill(ctx, '#33402F', 1.6);
    // Lit plane, then the snow lying on the upper-left of each mound.
    ctx.save();
    ellipse(ctx, m.x, m.y, m.rx, m.ry);
    ctx.clip();
    ellipse(ctx, m.x - m.rx * 0.35, m.y - m.ry * 0.25, m.rx * 0.7, m.ry * 0.6);
    ctx.fillStyle = '#46553F';
    ctx.fill();
    ellipse(ctx, m.x - m.rx * 0.2, m.y - m.ry * 0.62, m.rx * 1.05, m.ry * 0.72);
    ctx.fillStyle = SNOW_LIT;
    ctx.fill();
    ellipse(ctx, m.x - m.rx * 0.42, m.y - m.ry * 0.8, m.rx * 0.5, m.ry * 0.3);
    ctx.fillStyle = SNOW_BRIGHT;
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.ellipse(m.x - m.rx * 0.2, m.y - m.ry * 0.62, m.rx * 1.05, m.ry * 0.72, 0, Math.PI * 0.08, Math.PI * 0.92);
    inkStroke(ctx, 0.9, rgba(INK, 0.65));
  }
}

/** An organic copse: mixed trees and scrub sharing one contact shadow. */
export function drawCopse(ctx: Ctx, s: number, rng: Rng): void {
  const rx = 44 * s;
  const ry = 20 * s;
  // Shared shadow: a hatched throw and a solid pool under the whole stand.
  blob(ctx, 10 * s, 6 * s, rx * 1.15, ry * 1.1, rng, 0.16, 16);
  ctx.globalAlpha = 0.3;
  ctx.fillStyle = hatch(ctx, INK, 3.5, 1, true);
  ctx.fill();
  ctx.globalAlpha = 1;
  blob(ctx, 2 * s, 2 * s, rx * 0.95, ry * 0.85, rng, 0.14, 16);
  ctx.fillStyle = rgba(INK, 0.24);
  ctx.fill();
  // Trampled snow inside the stand, a shade plane under the canopy.
  blob(ctx, 0, 0, rx * 0.85, ry * 0.72, rng, 0.12, 14);
  ctx.fillStyle = rgba(SNOW_SHADE, 0.55);
  ctx.fill();
  const count = rng.int(5, 8);
  const members: { x: number; y: number; k: number; kind: number }[] = [];
  for (let i = 0; i < count * 3 && members.length < count; i++) {
    const a = rng.range(0, Math.PI * 2);
    const d = Math.sqrt(rng.next());
    const x = Math.cos(a) * rx * 0.8 * d;
    const y = Math.sin(a) * ry * 0.8 * d;
    if (members.some((m) => Math.hypot(m.x - x, (m.y - y) * 2) < 13 * s)) continue;
    const roll = rng.next();
    // Scrub fringes the front; snags are rare; spruce dominates.
    const kind = y > ry * 0.35 && roll < 0.5 ? 3 : roll < 0.55 ? 0 : roll < 0.78 ? 1 : roll < 0.9 ? 2 : 3;
    members.push({ x, y, k: rng.range(0.75, 1.35), kind });
  }
  members.sort((a, b) => a.y - b.y);
  for (const m of members) {
    ctx.save();
    ctx.translate(m.x, m.y);
    const k = s * m.k;
    if (m.kind === 0) drawSpruce(ctx, k, rng);
    else if (m.kind === 1) drawStormPine(ctx, k, rng);
    else if (m.kind === 2) drawSnag(ctx, k * 0.9, rng);
    else drawScrub(ctx, k, rng);
    ctx.restore();
  }
}

// ── Battlefield vignettes ───────────────────────────────────────────────────

/** Staggered lines of concrete anti-tank pyramids half buried in drift. */
export function drawDragonsTeeth(ctx: Ctx, s: number, rng: Rng): void {
  const per = rng.int(4, 5);
  const pitch = 12 * s;
  const teeth: { x: number; y: number; k: number }[] = [];
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i < per - row; i++) {
      teeth.push({
        x: (i - (per - 1) / 2) * pitch + row * pitch * 0.5 + rng.range(-1, 1),
        y: row * 9 * s - 4 * s + rng.range(-0.8, 0.8),
        k: rng.range(0.85, 1.12),
      });
    }
  }
  teeth.sort((a, b) => a.y - b.y);
  // Drift running along the line, windward side.
  blob(ctx, -2 * s, 4 * s, per * pitch * 0.62, 10 * s, rng, 0.12, 18);
  ctx.fillStyle = rgba(SNOW_SHADE, 0.45);
  ctx.fill();
  for (const t of teeth) {
    const b = 5.6 * s * t.k;
    const h = 11 * s * t.k;
    ellipse(ctx, t.x + 3 * s, t.y + 2 * s, b * 1.4, b * 0.5);
    ctx.fillStyle = rgba(INK, 0.35);
    ctx.fill();
    const L = { x: t.x - b, y: t.y };
    const F = { x: t.x + b * 0.15, y: t.y + b * 0.55 };
    const R = { x: t.x + b, y: t.y - b * 0.1 };
    const A = { x: t.x + b * 0.05, y: t.y - h };
    // Lit face to the left, shade face to the right, both ink-bounded.
    poly(ctx, [L, F, A]);
    inkFill(ctx, CONCRETE, 1.4);
    poly(ctx, [F, R, A]);
    inkFill(ctx, CONCRETE_SHADE, 1.4);
    ctx.save();
    poly(ctx, [F, R, A]);
    ctx.clip();
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = hatch(ctx, INK, 2.6, 0.8);
    ctx.fillRect(t.x - b, t.y - h, b * 2.4, h + b);
    ctx.restore();
    // Snow cap on the tip and a drift wedge banked on the windward face.
    poly(ctx, [{ x: A.x - 2.2 * s, y: A.y + 4 * s }, A, { x: A.x + 1.2 * s, y: A.y + 2.6 * s }]);
    ctx.fillStyle = SNOW_BRIGHT;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(L.x - 2 * s, L.y + 1 * s);
    ctx.quadraticCurveTo(L.x + b * 0.2, L.y - h * 0.42, F.x, F.y + 0.6 * s);
    ctx.closePath();
    inkFill(ctx, SNOW_LIT, 1);
  }
}

/** Supply crates spilled from a wrecked truck, banked with drift. */
export function drawCrates(ctx: Ctx, s: number, rng: Rng): void {
  ellipse(ctx, 4 * s, 4 * s, 22 * s, 7 * s);
  ctx.fillStyle = rgba(INK, 0.3);
  ctx.fill();
  const crates = [
    { x: -8, y: 0, w: 14, d: 7, h: 9 },
    { x: 7, y: 1, w: 12, d: 6, h: 8 },
    { x: -1, y: -8, w: 12, d: 6, h: 8 },
    { x: 14, y: -5, w: 8, d: 5, h: 6 },
  ].slice(0, rng.int(3, 4));
  crates.sort((a, b) => a.y - b.y);
  for (const c of crates) {
    const x = c.x * s + rng.range(-1, 1) * s;
    const y = c.y * s;
    const w = c.w * s;
    const d = c.d * s;
    const h = c.h * s;
    // Front, top and end faces: three planes, two tones on the wood.
    poly(ctx, [{ x: x - w / 2, y }, { x: x + w / 2, y }, { x: x + w / 2, y: y - h }, { x: x - w / 2, y: y - h }]);
    inkFill(ctx, '#7E6440', 1.4);
    poly(ctx, [{ x: x - w / 2, y: y - h }, { x: x + w / 2, y: y - h }, { x: x + w / 2 + d * 0.5, y: y - h - d }, { x: x - w / 2 + d * 0.5, y: y - h - d }]);
    inkFill(ctx, '#A88A5C', 1.4);
    poly(ctx, [{ x: x + w / 2, y }, { x: x + w / 2 + d * 0.5, y: y - d }, { x: x + w / 2 + d * 0.5, y: y - h - d }, { x: x + w / 2, y: y - h }]);
    inkFill(ctx, '#5A462C', 1.4);
    // Battens and a stencil bar.
    ctx.strokeStyle = rgba(INK, 0.6);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(x - w / 2 + 1.5 * s, y - h / 2);
    ctx.lineTo(x + w / 2 - 1.5 * s, y - h / 2);
    ctx.stroke();
    ctx.fillStyle = rgba('#E8DFC8', 0.7);
    ctx.fillRect(x - w * 0.25, y - h * 0.8, w * 0.5, 1.4 * s);
    // Snow on the lid.
    poly(ctx, [{ x: x - w / 2 + 0.6, y: y - h - 0.4 }, { x: x + w * 0.2, y: y - h - 0.4 }, { x: x + w * 0.2 + d * 0.5, y: y - h - d + 0.4 }, { x: x - w / 2 + d * 0.5 + 0.6, y: y - h - d + 0.4 }]);
    ctx.fillStyle = SNOW_BRIGHT;
    ctx.fill();
  }
  // Drift against the windward side.
  ctx.beginPath();
  ctx.moveTo(-26 * s, 3 * s);
  ctx.quadraticCurveTo(-18 * s, -10 * s, -8 * s, 3 * s);
  ctx.closePath();
  inkFill(ctx, SNOW_LIT, 1.2);
}

/** A wooden fork signpost: two arrow boards with scratched names, snow-capped. */
export function drawSignpost(ctx: Ctx, s: number, rng: Rng, dirs: [number, number] = [1, -1]): void {
  ellipse(ctx, 6 * s, 2 * s, 12 * s, 3 * s);
  ctx.fillStyle = rgba(INK, 0.3);
  ctx.fill();
  blob(ctx, 0, 0, 6 * s, 2.4 * s, rng, 0.2, 10);
  inkFill(ctx, SNOW_LIT, 1);
  ctx.beginPath();
  ctx.rect(-1.6 * s, -34 * s, 3.2 * s, 34 * s);
  inkFill(ctx, '#6E5034', 1.4);
  ctx.fillStyle = rgba(INK, 0.35);
  ctx.fillRect(0, -33 * s, 1.4 * s, 33 * s);
  dirs.forEach((dir, i) => {
    const y = -30 * s + i * 8 * s;
    const L = 20 * s;
    const pts: Pt[] = dir > 0
      ? [{ x: -3 * s, y }, { x: L - 4 * s, y }, { x: L, y: y + 3 * s }, { x: L - 4 * s, y: y + 6 * s }, { x: -3 * s, y: y + 6 * s }]
      : [{ x: 3 * s, y }, { x: -L + 4 * s, y }, { x: -L, y: y + 3 * s }, { x: -L + 4 * s, y: y + 6 * s }, { x: 3 * s, y: y + 6 * s }];
    poly(ctx, pts);
    inkFill(ctx, i ? '#9A7A4E' : '#B08C58', 1.4);
    // Scratched lettering.
    ctx.strokeStyle = rgba(INK, 0.75);
    ctx.lineWidth = 0.9;
    for (let k = 0; k < 4; k++) {
      const x0 = dir > 0 ? (1 + k * 3.6) * s : (-4 - k * 3.6) * s;
      ctx.beginPath();
      ctx.moveTo(x0, y + 1.6 * s);
      ctx.lineTo(x0 + rng.range(1, 2.4) * s * dir, y + 4.4 * s);
      ctx.stroke();
    }
    // Snow along the top edge.
    ctx.beginPath();
    ctx.moveTo(pts[0].x, y - 0.4);
    ctx.lineTo(pts[1].x, y - 0.4);
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = SNOW_BRIGHT;
    ctx.stroke();
  });
  ellipse(ctx, 0, -34.5 * s, 2.6 * s, 1.2 * s);
  inkFill(ctx, SNOW_BRIGHT, 0.8);
}

