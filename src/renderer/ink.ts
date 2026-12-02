// ─────────────────────────────────────────────────────────────────────────────
// Ink & print helpers: outlines, halftone/crosshatch patterns, paper grain.
// ─────────────────────────────────────────────────────────────────────────────
import { PALETTE } from '../data/factions';
import { Rng } from '../engine/rng';

export type Ctx = CanvasRenderingContext2D;

export const INK = PALETTE.ink;
export const INK_W = 2.5;

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}

export function ctx2d(c: HTMLCanvasElement): Ctx {
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  return ctx;
}

// ── Hand-drawn state ────────────────────────────────────────────────────────

export type Plate = 'both' | 'color' | 'ink';

/**
 * Global hand-drawn controls shared by every ink helper:
 *  - wobble: amplitude of the pen wobble on shapes (0 = perfect geometry)
 *  - boil:   line-boil frame (0..2); changes the wobble seed so outlines shimmer
 *  - plate:  print plate being rendered (two-plate misregistration)
 */
export const HAND = { wobble: 1, boil: 0, boilOn: true, plate: 'both' as Plate };

function hraw(a: number, b: number, c: number, k: number): number {
  let h = Math.imul(Math.round(a * 7.3) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(Math.round(b * 5.1) + c * 131 + k * 977, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return ((h >>> 0) / 4294967295) * 2 - 1;
}

/**
 * Deterministic hash noise in [-1, 1]. Half of it is a fixed pen wobble and
 * half re-rolls on each line-boil frame, so boiling jitter is halved
 * (vertex offsets stay under ~0.6 px) and silhouettes stay crisp on phones.
 */
export function hn(a: number, b: number, c: number): number {
  return hraw(a, b, c, 0) * 0.5 + hraw(a, b, c, HAND.boil + 1) * 0.5;
}

const isInk = (c: unknown): boolean => typeof c === 'string' && (c === INK || c.startsWith('rgba(20,20,19'));

/**
 * Two-plate print: an off-register colour plate (fills only) is laid down
 * first, nudged down-right, then the full drawing prints on top at the true
 * position. Colour bleeding past the ink lines reads as hand-printed comic
 * art, while occlusion between overlapping parts stays correct.
 */
export function printPlates(ctx: Ctx, draw: () => void, dx = 1.1, dy = 0.85): void {
  const prev = HAND.plate;
  ctx.save();
  ctx.translate(dx, dy);
  ctx.globalAlpha = 0.85;
  HAND.plate = 'color';
  try {
    draw();
  } finally {
    ctx.restore();
    HAND.plate = prev;
  }
  draw();
}

const hasCanvas = typeof CanvasRenderingContext2D !== 'undefined';
const protoFill = (hasCanvas ? CanvasRenderingContext2D.prototype.fill : () => undefined) as (this: Ctx) => void;

/**
 * Silhouette pass: while active, inkFill/inkStroke paint every shape in one
 * solid colour (no outlines). Re-running a draw function this way at an offset
 * yields cast shadows (offset down-right onto the ground) and extruded sides
 * (offset straight down, in a dark shade), which is what gives the flat
 * plan-view emplacements real 3/4 depth.
 */
export const SILHOUETTE = { on: false, color: '#241e17', grow: 0 };

export function silhouette(ctx: Ctx, dx: number, dy: number, color: string, draw: () => void, grow = 0): void {
  const prevOn = SILHOUETTE.on;
  const prevColor = SILHOUETTE.color;
  const prevGrow = SILHOUETTE.grow;
  ctx.save();
  ctx.translate(dx, dy);
  SILHOUETTE.on = true;
  SILHOUETTE.color = color;
  SILHOUETTE.grow = grow;
  try {
    draw();
  } finally {
    SILHOUETTE.on = prevOn;
    SILHOUETTE.color = prevColor;
    SILHOUETTE.grow = prevGrow;
    ctx.restore();
  }
}

/**
 * Hand-inked look: a bold outer contour (whole figure drawn once in ink with
 * thicker lines) followed by the coloured drawing with fine interior lines.
 */
export function boldContour(ctx: Ctx, draw: () => void, weight = 2.4): void {
  // Offset contour = line weight that swells on the shadow (lower-right) side.
  silhouette(ctx, 0.45, 0.55, INK, draw, weight);
  draw();
}

/** Fill then ink the current path. */
export function inkFill(ctx: Ctx, fill: string | CanvasPattern | CanvasGradient, lw = INK_W): void {
  if (SILHOUETTE.on) {
    ctx.fillStyle = SILHOUETTE.color;
    ctx.fill();
    ctx.lineWidth = lw + SILHOUETTE.grow;
    ctx.strokeStyle = SILHOUETTE.color;
    ctx.lineJoin = 'round';
    ctx.stroke();
    return;
  }
  if (HAND.plate === 'color') {
    if (isInk(fill)) return; // solid blacks belong to the ink plate
    ctx.fillStyle = fill;
    ctx.fill();
    return;
  }
  if (HAND.plate === 'ink') {
    if (isInk(fill)) {
      ctx.fillStyle = fill;
      protoFill.call(ctx);
    }
  } else {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  ctx.lineWidth = lw;
  ctx.strokeStyle = INK;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();
}

export function inkStroke(ctx: Ctx, lw = INK_W, color: string | CanvasPattern | CanvasGradient = INK): void {
  if (!SILHOUETTE.on && HAND.plate !== 'both' && isInk(color) !== (HAND.plate === 'ink')) return;
  ctx.lineWidth = SILHOUETTE.on ? lw + SILHOUETTE.grow : lw;
  ctx.strokeStyle = SILHOUETTE.on ? SILHOUETTE.color : color;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();
}

/**
 * Hand-drawn ellipse: radius wobbles a little around the loop and the pen
 * overshoots where it closes (left open so the stroke shows the overlap).
 */
export function ellipse(ctx: Ctx, x: number, y: number, rx: number, ry: number, rot = 0): void {
  rx = Math.max(0.1, rx);
  ry = Math.max(0.1, ry);
  ctx.beginPath();
  const size = rx + ry;
  if (HAND.wobble <= 0 || size < 5) {
    ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
    return;
  }
  const n = Math.max(8, Math.min(22, Math.round(size / 2.6)));
  const amp = Math.min(0.05, 1.1 / size) * HAND.wobble;
  const a0 = hn(x, y, 1) * Math.PI;
  // Pen overshoot only reads well on larger loops; tiny shapes stay closed.
  const over = size > 26 ? 0.14 + 0.1 * (hn(x, y, 2) + 1) : 0;
  const cr = Math.cos(rot);
  const sr = Math.sin(rot);
  const steps = n + 1;
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / n;
    const a = a0 + t * (Math.PI * 2) + (i === steps ? over - Math.PI * 2 / n : 0);
    const k = 1 + amp * hn(x + i, y, 3) + (i >= n && over > 0 ? amp * 1.2 : 0);
    const ex = Math.cos(a) * rx * k;
    const ey = Math.sin(a) * ry * k;
    pts.push({ x: x + ex * cr - ey * sr, y: y + ex * sr + ey * cr });
  }
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i].x + pts[i + 1].x) / 2;
    const my = (pts[i].y + pts[i + 1].y) / 2;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
}

export function circle(ctx: Ctx, x: number, y: number, r: number): void {
  ellipse(ctx, x, y, r, r);
}

/** Hand-drawn rounded box: slightly bowed edges, nudged corners, overshoot. */
export function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  r = Math.min(r, w / 2, h / 2);
  if (HAND.wobble <= 0 || w + h < 8) {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  const j = Math.min(0.9, (w + h) * 0.03) * HAND.wobble;
  const c = (i: number) => hn(x * 3 + i, y * 3 - i, 5) * j;
  const x0 = x + c(1);
  const y0 = y + c(2);
  const x1 = x + w + c(3);
  const y1 = y + h + c(4);
  ctx.moveTo(x0 + r - j, y0 + c(9) * 0.5);
  ctx.quadraticCurveTo((x0 + x1) / 2, y0 + c(5), x1 - r, y0);
  ctx.quadraticCurveTo(x1, y0, x1, y0 + r);
  ctx.quadraticCurveTo(x1 + c(6), (y0 + y1) / 2, x1, y1 - r);
  ctx.quadraticCurveTo(x1, y1, x1 - r, y1);
  ctx.quadraticCurveTo((x0 + x1) / 2, y1 + c(7), x0 + r, y1);
  ctx.quadraticCurveTo(x0, y1, x0, y1 - r);
  ctx.quadraticCurveTo(x0 + c(8), (y0 + y1) / 2, x0, y0 + r);
  ctx.quadraticCurveTo(x0, y0, x0 + r, y0);
  // Overshoot past the starting corner.
  ctx.lineTo(x0 + r + Math.min(3, w * 0.2), y0 + c(10) * 0.4);
}

/**
 * Fill part of the current clip with ink hatching (used instead of smooth
 * gradients for form shadows). Call inside ctx.save()/clip()/restore().
 */
export function hatchShade(ctx: Ctx, x: number, y: number, w: number, h: number, alpha = 0.4, cross = false, spacing = 3.2): void {
  if (SILHOUETTE.on || HAND.plate === 'color') return;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = hatch(ctx, INK, spacing, 0.9, cross);
  protoFillRect.call(ctx, x, y, w, h);
  ctx.globalAlpha = 1;
}

const protoFillRect = (hasCanvas ? CanvasRenderingContext2D.prototype.fillRect : () => undefined) as (
  this: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
) => void;

/** A hand-drawn feeling polygon: each vertex nudged by a seeded jitter. */
export function wobblyPoly(ctx: Ctx, pts: { x: number; y: number }[], rng: Rng, jitter = 1.2): void {
  ctx.beginPath();
  pts.forEach((p, i) => {
    const x = p.x + rng.range(-jitter, jitter);
    const y = p.y + rng.range(-jitter, jitter);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
}

/** Blob made of a jittered circle outline. */
export function blob(ctx: Ctx, x: number, y: number, rx: number, ry: number, rng: Rng, jag = 0.18, n = 14): void {
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = 1 + rng.range(-jag, jag);
    const px = x + Math.cos(a) * rx * k;
    const py = y + Math.sin(a) * ry * k;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

// ── Patterns ────────────────────────────────────────────────────────────────

const patternCache = new Map<string, HTMLCanvasElement>();
/** CanvasPattern objects cached per context (creating them every call is costly). */
const patternObjs = new WeakMap<Ctx, Map<string, CanvasPattern>>();

function patternFor(ctx: Ctx, key: string, tile: () => HTMLCanvasElement): CanvasPattern {
  let m = patternObjs.get(ctx);
  if (!m) {
    m = new Map();
    patternObjs.set(ctx, m);
  }
  let pat = m.get(key);
  if (!pat) {
    pat = ctx.createPattern(tile(), 'repeat')!;
    m.set(key, pat);
  }
  return pat;
}

function patternTile(key: string, size: number, draw: (c: Ctx) => void): HTMLCanvasElement {
  let tile = patternCache.get(key);
  if (!tile) {
    tile = makeCanvas(size, size);
    draw(ctx2d(tile));
    patternCache.set(key, tile);
  }
  return tile;
}

/** Classic print halftone dots. */
export function halftone(ctx: Ctx, color: string = INK, spacing = 6, r = 1.3): CanvasPattern {
  return patternFor(ctx, `ht-${color}-${spacing}-${r}`, () => halftoneTile(color, spacing, r));
}

function halftoneTile(color: string, spacing: number, r: number): HTMLCanvasElement {
  return patternTile(`ht-${color}-${spacing}-${r}`, spacing * 2, (c) => {
    c.fillStyle = color;
    for (const [x, y] of [
      [spacing / 2, spacing / 2],
      [spacing * 1.5, spacing * 1.5],
    ]) {
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    }
  });
}

/** Diagonal hatching; `cross` adds the perpendicular pass. */
export function hatch(ctx: Ctx, color: string = INK, spacing = 5, lw = 1, cross = false): CanvasPattern {
  return patternFor(ctx, `hatch-${color}-${spacing}-${lw}-${cross}`, () => hatchTile(color, spacing, lw, cross));
}

function hatchTile(color: string, spacing: number, lw: number, cross: boolean): HTMLCanvasElement {
  const size = spacing * 4;
  return patternTile(`hatch-${color}-${spacing}-${lw}-${cross}`, size, (c) => {
    c.strokeStyle = color;
    c.lineWidth = lw;
    c.beginPath();
    for (let i = -size; i <= size * 2; i += spacing) {
      c.moveTo(i, 0);
      c.lineTo(i + size, size);
      if (cross) {
        c.moveTo(i + size, 0);
        c.lineTo(i, size);
      }
    }
    c.stroke();
  });
  
}

/** Paper grain tile (speckles + fibres) used as a full-screen overlay. */
export function grainTile(): HTMLCanvasElement {
  return patternTile('grain', 256, (c) => {
    const rng = new Rng(7);
    const img = c.createImageData(256, 256);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = rng.next();
      const dark = v < 0.5;
      img.data[i] = dark ? 20 : 240;
      img.data[i + 1] = dark ? 20 : 232;
      img.data[i + 2] = dark ? 19 : 210;
      img.data[i + 3] = Math.floor(Math.abs(v - 0.5) * 2 * 60);
    }
    c.putImageData(img, 0, 0);
    // A few fibres.
    c.strokeStyle = 'rgba(20,20,19,0.18)';
    c.lineWidth = 0.6;
    for (let i = 0; i < 24; i++) {
      const x = rng.range(0, 256);
      const y = rng.range(0, 256);
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo(x + rng.range(-10, 10), y + rng.range(-10, 10), x + rng.range(-18, 18), y + rng.range(-18, 18));
      c.stroke();
    }
  });
}

/** Shade a colour toward black (amt<0) or toward parchment (amt>0). */
export function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255;
  let g = (n >> 8) & 255;
  let b = n & 255;
  if (amt < 0) {
    const k = 1 + amt;
    r *= k;
    g *= k;
    b *= k;
  } else {
    r += (230 - r) * amt;
    g += (222 - g) * amt;
    b += (200 - b) * amt;
  }
  const h = (v: number) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

export function rgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/**
 * Hand-lettered comic text: every glyph gets its own seeded tilt, size and
 * baseline drift, a forward lean, a doubled ink outline that swells on the
 * shadow side, and an off-register colour fill.
 */
export function inkText(
  ctx: Ctx,
  text: string,
  x: number,
  y: number,
  size: number,
  fill: string,
  opts: { align?: CanvasTextAlign; stroke?: number; rotate?: number } = {},
): void {
  ctx.save();
  ctx.translate(x, y);
  if (opts.rotate) ctx.rotate(opts.rotate);
  ctx.transform(1, 0, -0.1, 1, 0, 0); // forward lean
  ctx.font = `${size}px Impact, "Arial Black", "Helvetica Neue", sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const chars = [...text];
  const widths = chars.map((c) => ctx.measureText(c).width * 1.02);
  const total = widths.reduce((a, b) => a + b, 0);
  let cx = opts.align === 'left' ? 0 : opts.align === 'right' ? -total : -total / 2;
  const sw = opts.stroke ?? Math.max(3, size * 0.22);
  const seed = text.length * 13 + size;
  const glyphs = chars.map((c, i) => {
    const g = {
      c,
      x: cx,
      y: hn(seed, i, 11) * size * 0.06,
      r: hn(seed, i, 12) * 0.07,
      k: 1 + hn(seed, i, 13) * 0.06,
    };
    cx += widths[i];
    return g;
  });
  const each = (draw: (c: string) => void) => {
    for (const g of glyphs) {
      ctx.save();
      ctx.translate(g.x + (widths[glyphs.indexOf(g)] / 2), g.y);
      ctx.rotate(g.r);
      ctx.scale(g.k, g.k);
      ctx.translate(-(widths[glyphs.indexOf(g)] / 2), 0);
      draw(g.c);
      ctx.restore();
    }
  };
  // Ink: a heavier offset pass for line-weight swell, then the main outline.
  ctx.strokeStyle = INK;
  ctx.lineWidth = sw;
  ctx.save();
  ctx.translate(size * 0.05, size * 0.06);
  each((c) => ctx.strokeText(c, 0, 0));
  ctx.restore();
  each((c) => ctx.strokeText(c, 0, 0));
  // Colour plate slightly off-register.
  ctx.fillStyle = fill;
  ctx.save();
  ctx.translate(size * 0.035, size * 0.03);
  each((c) => ctx.fillText(c, 0, 0));
  ctx.restore();
  ctx.restore();
}
