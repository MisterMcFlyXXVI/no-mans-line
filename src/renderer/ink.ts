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
  silhouette(ctx, 0, 0, INK, draw, weight);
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
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = lw;
  ctx.strokeStyle = INK;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();
}

export function inkStroke(ctx: Ctx, lw = INK_W, color: string | CanvasPattern | CanvasGradient = INK): void {
  ctx.lineWidth = SILHOUETTE.on ? lw + SILHOUETTE.grow : lw;
  ctx.strokeStyle = SILHOUETTE.on ? SILHOUETTE.color : color;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();
}

export function ellipse(ctx: Ctx, x: number, y: number, rx: number, ry: number, rot = 0): void {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, Math.PI * 2);
}

export function circle(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0.1, r), 0, Math.PI * 2);
}

export function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}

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
  const tile = patternTile(`ht-${color}-${spacing}-${r}`, spacing * 2, (c) => {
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
  return ctx.createPattern(tile, 'repeat')!;
}

/** Diagonal hatching; `cross` adds the perpendicular pass. */
export function hatch(ctx: Ctx, color: string = INK, spacing = 5, lw = 1, cross = false): CanvasPattern {
  const size = spacing * 4;
  const tile = patternTile(`hatch-${color}-${spacing}-${lw}-${cross}`, size, (c) => {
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
  return ctx.createPattern(tile, 'repeat')!;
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

/** Comic lettering with a thick ink outline. */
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
  ctx.font = `${size}px Impact, "Arial Black", "Helvetica Neue", sans-serif`;
  ctx.textAlign = opts.align ?? 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = opts.stroke ?? Math.max(3, size * 0.22);
  ctx.strokeStyle = INK;
  ctx.strokeText(text, 0, 0);
  ctx.fillStyle = fill;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}
