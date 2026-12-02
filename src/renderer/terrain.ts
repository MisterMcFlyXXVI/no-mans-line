// ─────────────────────────────────────────────────────────────────────────────
// Offscreen terrain baker. Draws the static battlefield once per map load
// (and on resolution change): mottled fields, halftone shadows, inked roads
// with ruts and pebbles, build pads and hand-inked environmental props.
// ─────────────────────────────────────────────────────────────────────────────
import { PALETTE } from '../data/factions';
import { COASTLINE } from '../data/stages';
import type { PathSpline } from '../engine/path';
import { Rng } from '../engine/rng';
import type { PropDef, PropKind, StageDef, Vec2 } from '../types/game';
import {
  type Ctx,
  INK,
  SILHOUETTE,
  hatchShade,
  printPlates,
  silhouette,
  INK_W,
  blob,
  circle,
  ctx2d,
  ellipse,
  halftone,
  hatch,
  inkFill,
  inkStroke,
  makeCanvas,
  rgba,
  shade,
  wobblyPoly,
} from './ink';

/** Bleed area beyond the 1280×720 play field, so letterbox bars show terrain. */
export const BLEED = { x: -200, y: -160, w: 1680, h: 1040 };

export function bakeTerrain(stage: StageDef, paths: PathSpline[], scale: number): HTMLCanvasElement {
  const canvas = makeCanvas(BLEED.w * scale, BLEED.h * scale);
  const ctx = ctx2d(canvas);
  ctx.setTransform(scale, 0, 0, scale, -BLEED.x * scale, -BLEED.y * scale);
  const rng = new Rng(stage.seed);

  drawGround(ctx, stage, rng);
  if (stage.theme === 'coast') drawCoast(ctx, rng);
  drawRoads(ctx, stage, paths, rng);
  drawPads(ctx, stage, rng);

  // Props: authored + scattered, depth-sorted.
  const props: PropDef[] = [...stage.props, ...scatterProps(stage, paths, rng)];
  props.sort((a, b) => a.y - b.y);
  // Each prop is printed two-plate (off-register colour under line art), with
  // its own seeded RNG so both plates draw the identical shape.
  for (const p of props) {
    const seed = Math.round(p.x * 31 + p.y * 17) ^ stage.seed;
    printPlates(ctx, () => drawProp(ctx, p, new Rng(seed)), 1.3, 1);
  }

  // Cold-press paper tooth pressed into the whole sheet.
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = ctx.createPattern(paperTooth(), 'repeat')!;
  ctx.fillRect(BLEED.x, BLEED.y, BLEED.w, BLEED.h);
  ctx.restore();

  return canvas;
}

// ── Ground ──────────────────────────────────────────────────────────────────

function drawGround(ctx: Ctx, stage: StageDef, rng: Rng): void {
  const { x, y, w, h } = BLEED;
  ctx.fillStyle = PALETTE.olive;
  ctx.fillRect(x, y, w, h);

  // Patchwork fields: large irregular quads with tinted fills and faint ink hedges.
  const tints = [PALETTE.oliveLight, PALETTE.oliveDark, '#59603F', '#4F5A3E', '#5E5A3E'];
  for (let i = 0; i < 22; i++) {
    const cx = rng.range(x, x + w);
    const cy = rng.range(y, y + h);
    const rw = rng.range(120, 260);
    const rh = rng.range(90, 200);
    const rot = rng.range(-0.4, 0.4);
    const pts: Vec2[] = [
      { x: -rw / 2, y: -rh / 2 },
      { x: rw / 2, y: -rh / 2 + rng.range(-20, 20) },
      { x: rw / 2 + rng.range(-20, 20), y: rh / 2 },
      { x: -rw / 2, y: rh / 2 + rng.range(-20, 20) },
    ].map((p) => ({
      x: cx + p.x * Math.cos(rot) - p.y * Math.sin(rot),
      y: cy + p.x * Math.sin(rot) + p.y * Math.cos(rot),
    }));
    wobblyPoly(ctx, pts, rng, 4);
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = rng.pick(tints);
    ctx.fill();
    ctx.globalAlpha = 0.22;
    inkStroke(ctx, 1.2);
    // Furrows in some fields.
    if (rng.chance(0.45)) {
      ctx.save();
      ctx.clip();
      ctx.globalAlpha = 0.16;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1;
      const ang = rot + (rng.chance(0.5) ? 0 : Math.PI / 2);
      for (let k = -300; k < 300; k += 9) {
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * -300 - Math.sin(ang) * k, cy + Math.sin(ang) * -300 + Math.cos(ang) * k);
        ctx.lineTo(cx + Math.cos(ang) * 300 - Math.sin(ang) * k, cy + Math.sin(ang) * 300 + Math.cos(ang) * k);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  // Mottling blotches with halftone in the darker ones.
  const dots = halftone(ctx, INK, 7, 1.2);
  for (let i = 0; i < 70; i++) {
    const bx = rng.range(x, x + w);
    const by = rng.range(y, y + h);
    const r = rng.range(30, 90);
    blob(ctx, bx, by, r, r * rng.range(0.5, 0.9), rng, 0.25);
    const dark = rng.chance(0.55);
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = dark ? PALETTE.oliveDark : PALETTE.oliveLight;
    ctx.fill();
    if (dark) {
      ctx.globalAlpha = 0.12;
      ctx.fillStyle = dots;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  watercolorWashes(ctx, rng);

  // Rolling ground: broad swells, sunlit on the upper-left, shaded lower-right.
  for (let i = 0; i < 16; i++) {
    const cx = rng.range(x, x + w);
    const cy = rng.range(y, y + h);
    const r = rng.range(90, 210);
    const lit = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.3, 0, cx - r * 0.35, cy - r * 0.3, r);
    lit.addColorStop(0, rgba('#C9D2A0', 0.13));
    lit.addColorStop(1, rgba('#C9D2A0', 0));
    ctx.fillStyle = lit;
    ctx.fillRect(cx - r * 1.4, cy - r * 1.4, r * 2.2, r * 2.2);
    const dark = ctx.createRadialGradient(cx + r * 0.4, cy + r * 0.35, 0, cx + r * 0.4, cy + r * 0.35, r * 0.95);
    dark.addColorStop(0, rgba(INK, 0.13));
    dark.addColorStop(1, rgba(INK, 0));
    ctx.fillStyle = dark;
    ctx.fillRect(cx - r * 0.6, cy - r * 0.6, r * 2.1, r * 2.1);
  }

  // Grass clumps: inked blades with sunlit tips and a tiny contact shadow.
  for (let i = 0; i < 220; i++) {
    const gx = rng.range(x, x + w);
    const gy = rng.range(y, y + h);
    const n = rng.int(3, 5);
    ellipse(ctx, gx + 1.5, gy + 0.6, 4, 1.3);
    ctx.fillStyle = rgba(INK, 0.22);
    ctx.fill();
    for (let k = 0; k < n; k++) {
      const a = -Math.PI / 2 + (k - (n - 1) / 2) * 0.38 + rng.range(-0.1, 0.1);
      const len = rng.range(4, 7.5);
      const tx = gx + Math.cos(a) * len;
      const ty = gy + Math.sin(a) * len;
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.quadraticCurveTo(gx + Math.cos(a) * len * 0.5 + 1, gy + Math.sin(a) * len * 0.5, tx, ty);
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = rgba(INK, 0.55);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(gx + Math.cos(a) * len * 0.55, gy + Math.sin(a) * len * 0.55);
      ctx.lineTo(tx, ty);
      ctx.lineWidth = 0.9;
      ctx.strokeStyle = rgba('#8E9C62', 0.8);
      ctx.stroke();
    }
  }

  // Weathered dirt patches with inked speckle and a broken rim.
  for (let i = 0; i < 26; i++) {
    const dx = rng.range(x, x + w);
    const dy = rng.range(y, y + h);
    const r = rng.range(16, 38);
    const pts = organic(dx, dy, r, r * rng.range(0.45, 0.7), rng, 0.32, 10);
    polyPath(ctx, pts);
    ctx.fillStyle = rgba(PALETTE.mud, 0.55);
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = rgba(PALETTE.mudLight, 0.45);
    for (let k = 0; k < 10; k++) {
      circle(ctx, dx + rng.range(-r, r), dy + rng.range(-r, r) * 0.6, rng.range(1, 3.5));
      ctx.fill();
    }
    ctx.fillStyle = rgba(INK, 0.35);
    for (let k = 0; k < 14; k++) {
      circle(ctx, dx + rng.range(-r, r), dy + rng.range(-r, r) * 0.6, rng.range(0.5, 1.1));
      ctx.fill();
    }
    ctx.restore();
    polyPath(ctx, pts);
    ctx.setLineDash([rng.range(6, 14), rng.range(4, 9)]);
    inkStroke(ctx, 1, rgba(INK, 0.4));
    ctx.setLineDash([]);
  }

  // Grass tufts: small inked "v" flicks.
  ctx.strokeStyle = INK;
  ctx.lineCap = 'round';
  for (let i = 0; i < 760; i++) {
    const tx = rng.range(x, x + w);
    const ty = rng.range(y, y + h);
    const s = rng.range(2.5, 5);
    ctx.globalAlpha = rng.range(0.18, 0.4);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(tx - s, ty - s);
    ctx.lineTo(tx, ty);
    ctx.lineTo(tx + s * 0.8, ty - s * 1.2);
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx + 0.5, ty - s * 1.4);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Light flecks.
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = rgba(PALETTE.parchment, rng.range(0.05, 0.14));
    circle(ctx, rng.range(x, x + w), rng.range(y, y + h), rng.range(0.6, 1.8));
    ctx.fill();
  }
  void stage;
}

function drawCoast(ctx: Ctx, rng: Rng): void {
  const coast = COASTLINE;
  const inland = coast.map((p) => ({ x: p.x - 70, y: p.y - 70 }));

  // Beach sand band.
  ctx.beginPath();
  ctx.moveTo(inland[0].x, inland[0].y);
  inland.forEach((p) => ctx.lineTo(p.x, p.y));
  ctx.lineTo(1800, 2000);
  ctx.lineTo(inland[0].x, 2000);
  ctx.closePath();
  ctx.fillStyle = PALETTE.sand;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.globalAlpha = 0.12;
  ctx.fillStyle = halftone(ctx, PALETTE.mud, 5, 1);
  ctx.fillRect(BLEED.x, BLEED.y, BLEED.w, BLEED.h);
  ctx.globalAlpha = 1;
  ctx.restore();
  ctx.beginPath();
  inland.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  inkStroke(ctx, 2);

  // Sea.
  ctx.beginPath();
  ctx.moveTo(coast[0].x, coast[0].y);
  coast.forEach((p) => ctx.lineTo(p.x + rng.range(-3, 3), p.y + rng.range(-3, 3)));
  ctx.lineTo(1800, 2000);
  ctx.lineTo(coast[0].x, 2000);
  ctx.closePath();
  ctx.fillStyle = PALETTE.sea;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.globalAlpha = 0.25;
  ctx.fillStyle = halftone(ctx, PALETTE.slate, 6, 1.6);
  ctx.fillRect(BLEED.x, BLEED.y, BLEED.w, BLEED.h);
  ctx.globalAlpha = 1;
  // Swell lines parallel to the coast.
  for (let k = 1; k < 9; k++) {
    ctx.beginPath();
    coast.forEach((p, i) => {
      const px = p.x + k * 26 + rng.range(-6, 6);
      const py = p.y + k * 26 + rng.range(-6, 6);
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    });
    ctx.setLineDash([rng.range(20, 50), rng.range(14, 30)]);
    inkStroke(ctx, 1.4, rgba(PALETTE.parchment, 0.35 - k * 0.025));
  }
  ctx.setLineDash([]);
  ctx.restore();
  // Surf foam.
  ctx.beginPath();
  coast.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  inkStroke(ctx, 7, rgba(PALETTE.parchment, 0.75));
  inkStroke(ctx, 2);
}

// ── Roads ───────────────────────────────────────────────────────────────────

function strokePath(ctx: Ctx, pts: Vec2[], offset = 0, dx = 0, dy = 0): void {
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const x = pts[i].x - Math.sin(ang) * offset + dx;
    const y = pts[i].y + Math.cos(ang) * offset + dy;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
}

function drawRoads(ctx: Ctx, stage: StageDef, paths: PathSpline[], rng: Rng): void {
  const W = stage.roadWidth * 2;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Gravel shoulder: worn mud fade + scattered stones blending road into grass.
  for (const p of paths) {
    strokePath(ctx, p.points);
    inkStroke(ctx, W + 30, rgba(PALETTE.mudDark, 0.28));
    strokePath(ctx, p.points);
    inkStroke(ctx, W + 18, rgba(PALETTE.mud, 0.35));
  }
  for (const p of paths) {
    for (let d = 0; d < p.length; d += 5) {
      const smp = p.sample(d);
      for (const side of [-1, 1]) {
        if (!rng.chance(0.6)) continue;
        const off = side * (stage.roadWidth + rng.range(3, 14));
        const gx = smp.x - Math.sin(smp.angle) * off;
        const gy = smp.y + Math.cos(smp.angle) * off;
        ctx.fillStyle = rng.chance(0.5) ? rgba(PALETTE.parchmentDark, 0.55) : rgba(PALETTE.mudDark, 0.7);
        circle(ctx, gx, gy, rng.range(0.6, 1.8));
        ctx.fill();
      }
    }
  }

  // Cast shadow with crosshatching.
  const hp = hatch(ctx, INK, 4, 1);
  for (const p of paths) {
    strokePath(ctx, p.points, 0, 3, 6);
    ctx.globalAlpha = 0.35;
    inkStroke(ctx, W + 8, hp);
    ctx.globalAlpha = 1;
  }
  // Outer ink.
  for (const p of paths) {
    strokePath(ctx, p.points);
    inkStroke(ctx, W + 6);
  }
  // Mud fill.
  for (const p of paths) {
    strokePath(ctx, p.points);
    inkStroke(ctx, W, PALETTE.mud);
  }
  // Inner double border.
  for (const p of paths) {
    strokePath(ctx, p.points);
    ctx.globalAlpha = 0.55;
    inkStroke(ctx, W - 7);
    ctx.globalAlpha = 1;
  }
  for (const p of paths) {
    strokePath(ctx, p.points);
    inkStroke(ctx, W - 9.5, PALETTE.mud);
  }
  // Lighter crown.
  for (const p of paths) {
    strokePath(ctx, p.points);
    ctx.globalAlpha = 0.45;
    inkStroke(ctx, W * 0.45, PALETTE.mudLight);
    ctx.globalAlpha = 1;
  }
  // Tire ruts.
  for (const p of paths) {
    for (const off of [-9, 9]) {
      strokePath(ctx, p.points, off);
      ctx.setLineDash([22, 5, 9, 4]);
      ctx.globalAlpha = 0.55;
      inkStroke(ctx, 2.6, PALETTE.mudDark);
      ctx.setLineDash([]);
      strokePath(ctx, p.points, off + 1.6);
      ctx.globalAlpha = 0.25;
      inkStroke(ctx, 1, PALETTE.parchment);
      ctx.globalAlpha = 1;
    }
  }
  // Halftone grit.
  ctx.save();
  for (const p of paths) {
    strokePath(ctx, p.points);
    ctx.globalAlpha = 0.14;
    inkStroke(ctx, W - 12, halftone(ctx, INK, 5, 0.9));
  }
  ctx.restore();
  ctx.globalAlpha = 1;
  // Pebbles.
  for (const p of paths) {
    for (let d = 0; d < p.length; d += 7) {
      if (!rng.chance(0.55)) continue;
      const s = p.sample(d);
      const off = rng.range(-stage.roadWidth + 5, stage.roadWidth - 5);
      const px = s.x - Math.sin(s.angle) * off;
      const py = s.y + Math.cos(s.angle) * off;
      const r = rng.range(0.8, 2.4);
      ellipse(ctx, px, py, r, r * 0.75, rng.range(0, 3));
      ctx.fillStyle = rng.chance(0.5) ? PALETTE.parchmentDark : PALETTE.mudDark;
      ctx.fill();
      if (r > 1.6) inkStroke(ctx, 0.8);
    }
  }
}

// ── Pads ────────────────────────────────────────────────────────────────────

function drawPads(ctx: Ctx, stage: StageDef, rng: Rng): void {
  // Spent brass and small craters around fortified (attack-mode) bunkers.
  const fortified = new Set((stage.attack?.fortifications ?? []).map((f) => f.pad));
  stage.pads.forEach((p, i) => {
    if (!fortified.has(i)) return;
    for (let k = 0; k < 3; k++) {
      ctx.save();
      const a = rng.range(0, Math.PI * 2);
      ctx.translate(p.x + Math.cos(a) * rng.range(55, 80), p.y + Math.sin(a) * rng.range(36, 50));
      drawCrater(ctx, rng.range(6, 10), rng);
      ctx.restore();
    }
    for (let k = 0; k < 26; k++) {
      const a = rng.range(0, Math.PI * 2);
      const r = rng.range(44, 66);
      ctx.save();
      ctx.translate(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r * 0.62);
      ctx.rotate(rng.range(0, Math.PI));
      ctx.fillStyle = rng.chance(0.7) ? '#B08A3C' : '#7A5E28';
      ctx.fillRect(-2, -0.8, 4, 1.6);
      ctx.fillStyle = rgba(INK, 0.6);
      ctx.fillRect(1.4, -0.8, 0.6, 1.6);
      ctx.restore();
    }
  });
  for (const p of stage.pads) {
    // Hatched shadow.
    ellipse(ctx, p.x + 3, p.y + 5, 44, 28);
    ctx.globalAlpha = 0.4;
    ctx.fillStyle = hatch(ctx, INK, 4, 1);
    ctx.fill();
    ctx.globalAlpha = 1;
    // Packed-earth clearing.
    blob(ctx, p.x, p.y, 42, 27, rng, 0.06, 18);
    inkFill(ctx, PALETTE.mudLight);
    ellipse(ctx, p.x, p.y + 2, 34, 21);
    ctx.fillStyle = rgba(PALETTE.mud, 0.7);
    ctx.fill();
    ctx.globalAlpha = 0.15;
    ctx.fillStyle = halftone(ctx, INK, 4, 0.9);
    ctx.fill();
    ctx.globalAlpha = 1;
    // Survey stakes around the rim.
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const sx = p.x + Math.cos(a) * 38;
      const sy = p.y + Math.sin(a) * 24;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx, sy - 6);
      inkStroke(ctx, 2.2);
      ctx.beginPath();
      ctx.moveTo(sx, sy - 5);
      ctx.lineTo(sx, sy - 6);
      inkStroke(ctx, 1.4, PALETTE.parchment);
    }
  }
}

// ── Props ───────────────────────────────────────────────────────────────────

function scatterProps(stage: StageDef, paths: PathSpline[], rng: Rng): PropDef[] {
  const out: PropDef[] = [];
  const kinds: PropKind[] =
    stage.theme === 'bocage'
      ? ['pine', 'pine', 'pine', 'crater', 'rocks', 'hedgerow', 'pine']
      : ['crater', 'crater', 'rocks', 'pine', 'wire', 'hedgehog'];
  let tries = 0;
  while (out.length < 46 && tries < 1200) {
    tries++;
    const x = rng.range(BLEED.x + 20, BLEED.x + BLEED.w - 20);
    const y = rng.range(BLEED.y + 20, BLEED.y + BLEED.h - 20);
    const p = { x, y };
    if (paths.some((pp) => pp.nearest(p).dist < stage.roadWidth + 26)) continue;
    if (stage.pads.some((pad) => Math.hypot(pad.x - x, pad.y - y) < 62)) continue;
    if ([...stage.props, ...out].some((o) => Math.hypot(o.x - x, o.y - y) < 46)) continue;
    let kind = rng.pick(kinds);
    if (stage.theme === 'coast') {
      const beachy = isSeaward(p, 40);
      if (isSeaward(p, -10)) continue; // nothing in the water
      if (beachy) kind = rng.chance(0.6) ? 'hedgehog' : 'wire';
      else if (kind === 'hedgehog') kind = 'crater';
    }
    out.push({ kind, x, y, r: rng.range(-0.5, 0.5), s: rng.range(0.7, 1.15) });
  }
  return out;
}

/** True if the point lies on the seaward side of the coastline (shifted by margin). */
function isSeaward(p: Vec2, margin: number): boolean {
  for (let i = 0; i < COASTLINE.length - 1; i++) {
    const a = COASTLINE[i];
    const b = COASTLINE[i + 1];
    if (p.x >= a.x && p.x <= b.x) {
      const t = (p.x - a.x) / (b.x - a.x);
      const cy = a.y + (b.y - a.y) * t;
      return p.y > cy - margin;
    }
  }
  return false;
}

/** Grounded shadow: a dark contact pool under the base plus a soft hatched throw to the lower-right. */
function propShadow(ctx: Ctx, x: number, y: number, rx: number, ry: number): void {
  ellipse(ctx, x + rx * 0.28, y + ry * 0.3, rx * 1.05, ry * 0.95);
  ctx.globalAlpha = 0.22;
  ctx.fillStyle = hatch(ctx, INK, 3.5, 1, true);
  ctx.fill();
  ctx.globalAlpha = 1;
  ellipse(ctx, x * 0.4, Math.max(1, y * 0.5), rx * 0.85, ry * 0.55);
  ctx.fillStyle = rgba(INK, 0.34);
  ctx.fill();
}

export function drawProp(ctx: Ctx, p: PropDef, rng: Rng): void {
  const s = p.s ?? 1;
  ctx.save();
  ctx.translate(p.x, p.y);
  switch (p.kind) {
    case 'pine':
      drawPine(ctx, s, rng);
      break;
    case 'hedgerow':
      ctx.rotate(p.r ?? 0);
      drawHedgerow(ctx, s, rng);
      break;
    case 'sandbags':
      ctx.rotate(p.r ?? 0);
      drawSandbagRow(ctx, 5, s, rng);
      break;
    case 'wire':
      ctx.rotate(p.r ?? 0);
      drawWire(ctx, s, rng);
      break;
    case 'crater':
      drawCrater(ctx, 22 * s, rng);
      break;
    case 'ruin':
      ctx.rotate(p.r ?? 0);
      drawRuin(ctx, s, rng);
      break;
    case 'hedgehog':
      drawHedgehog(ctx, s);
      break;
    case 'bunker':
      drawBunker(ctx, s, rng);
      break;
    case 'farmhouse':
      drawFarmhouse(ctx, s, rng);
      break;
    case 'rocks':
      drawRocks(ctx, s, rng);
      break;
  }
  ctx.restore();
}

/** Layered pine with sunlit left flanks, shaded right flanks and a bold contour. */
function drawPine(ctx: Ctx, s: number, rng: Rng): void {
  // Long shadow thrown to the lower-right, plus a contact pool.
  ctx.save();
  ctx.translate(4 * s, 2 * s);
  ctx.rotate(0.35);
  ellipse(ctx, 14 * s, 0, 22 * s, 5.5 * s);
  ctx.fillStyle = rgba(INK, 0.28);
  ctx.fill();
  ctx.restore();
  ellipse(ctx, 1, 1, 7 * s, 2.6 * s);
  ctx.fillStyle = rgba(INK, 0.4);
  ctx.fill();
  const shapes: { pts: Pt[]; w: number; yb: number; yt: number }[] = [];
  for (let i = 0; i < 4; i++) {
    const w = (16 - i * 3.4) * s;
    const yb = (-7 - i * 9.5) * s;
    const yt = yb - 17 * s;
    const pts: Pt[] = [{ x: -w, y: yb }];
    const teeth = 5;
    for (let k = 1; k <= teeth; k++) {
      const f = k / teeth;
      pts.push({ x: -w + w * f * 0.95 + rng.range(-1, 1), y: yb - (yb - yt) * f * 0.92 + (k % 2 ? 2.2 * s : 0) });
    }
    pts.push({ x: rng.range(-0.6, 0.6), y: yt });
    for (let k = teeth; k >= 1; k--) {
      const f = k / teeth;
      pts.push({ x: w - w * f * 0.95 + rng.range(-1, 1), y: yb - (yb - yt) * f * 0.92 + (k % 2 ? 2.2 * s : 0) });
    }
    pts.push({ x: w, y: yb });
    shapes.push({ pts, w, yb, yt });
  }
  const trunk = () => {
    ctx.beginPath();
    ctx.moveTo(-2.4 * s, 0);
    ctx.lineTo(-1.6 * s, -12 * s);
    ctx.lineTo(1.6 * s, -12 * s);
    ctx.lineTo(2.4 * s, 0);
    ctx.closePath();
    inkFill(ctx, '#4A3626', 1.4);
  };
  const crown = () => {
    for (const sh of shapes) {
      ctx.beginPath();
      sh.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.quadraticCurveTo(0, sh.yb + 4 * s, sh.pts[0].x, sh.pts[0].y);
      ctx.closePath();
      inkFill(ctx, '#2B3A29', 1.2);
    }
  };
  silhouette(ctx, 0, 0, INK, () => {
    trunk();
    crown();
  }, 2.2);
  trunk();
  ctx.fillStyle = rgba(INK, 0.4);
  ctx.fillRect(0.4 * s, -12 * s, 1.6 * s, 12 * s);
  crown();
  // Lit left flank + rim; shaded right with hatch strokes.
  for (const sh of shapes) {
    ctx.save();
    ctx.beginPath();
    sh.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.clip();
    ctx.beginPath();
    ctx.moveTo(-sh.w * 1.1, sh.yb + 2);
    ctx.lineTo(0.5, sh.yt);
    ctx.lineTo(-sh.w * 0.05, sh.yb + 2);
    ctx.closePath();
    ctx.fillStyle = '#46593C';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-sh.w * 0.95, sh.yb - 1);
    ctx.lineTo(0, sh.yt + 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#687D52';
    ctx.stroke();
    ctx.strokeStyle = rgba(INK, 0.55);
    ctx.lineWidth = 0.8;
    for (let k = 0; k < 4; k++) {
      const hx = sh.w * (0.2 + k * 0.18);
      ctx.beginPath();
      ctx.moveTo(hx, sh.yb - 1);
      ctx.lineTo(hx - 2.5 * s, sh.yb - 7 * s);
      ctx.stroke();
    }
    ctx.restore();
  }
}

type Pt = { x: number; y: number };

/** Irregular organic polygon (kept as points so it can be drawn in several passes). */
function organic(cx: number, cy: number, rx: number, ry: number, rng: Rng, jag = 0.24, n = 12): Pt[] {
  const pts: Pt[] = [];
  const phase = rng.range(0, Math.PI * 2);
  for (let i = 0; i < n; i++) {
    const a = phase + (i / n) * Math.PI * 2;
    const k = 1 + rng.range(-jag, jag) + (i % 2 ? jag * 0.5 : 0);
    pts.push({ x: cx + Math.cos(a) * rx * k, y: cy + Math.sin(a) * ry * k });
  }
  return pts;
}

function polyPath(ctx: Ctx, pts: Pt[]): void {
  ctx.beginPath();
  // Smooth through midpoints for a hand-cut, leafy silhouette.
  const n = pts.length;
  const mid = (i: number) => ({ x: (pts[i % n].x + pts[(i + 1) % n].x) / 2, y: (pts[i % n].y + pts[(i + 1) % n].y) / 2 });
  const m0 = mid(n - 1);
  ctx.moveTo(m0.x, m0.y);
  for (let i = 0; i < n; i++) {
    const m = mid(i);
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, m.x, m.y);
  }
  ctx.closePath();
}

const BOCAGE = { bank: '#3D3528', bankLight: '#55493A', pine: '#2B3A29', mid: '#46593C', rim: '#687D52' };

/** Normandy bocage: an earth embankment crowned with layered, irregular foliage. */
function drawHedgerow(ctx: Ctx, s: number, rng: Rng): void {
  const len = 120 * s;
  const half = len / 2;
  // Grounded contact shadow directly beneath (no offset drop-shadow).
  ellipse(ctx, 2, 6, half + 10, 9);
  ctx.fillStyle = rgba(INK, 0.42);
  ctx.fill();

  // Earth embankment.
  const bank: Pt[] = [];
  const steps = Math.max(6, Math.round(len / 16));
  for (let i = 0; i <= steps; i++) bank.push({ x: -half - 6 + (i / steps) * (len + 12), y: -7 + rng.range(-2, 2) });
  for (let i = steps; i >= 0; i--) bank.push({ x: -half - 10 + (i / steps) * (len + 20), y: 7 + rng.range(-1.5, 1.5) });
  ctx.beginPath();
  bank.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  inkFill(ctx, BOCAGE.bank, 2.2);
  ctx.save();
  ctx.clip();
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = hatch(ctx, INK, 3.5, 1);
  ctx.fillRect(-half - 12, 0, len + 24, 10);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = rgba(BOCAGE.bankLight, 0.9);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-half - 4, -4);
  ctx.lineTo(half + 2, -5);
  ctx.stroke();
  ctx.restore();

  // Foliage clusters: varied sizes, some taller crowns breaking the line.
  const clusters: { pts: Pt[]; cx: number; cy: number; rx: number; ry: number }[] = [];
  let x = -half + 6;
  while (x < half - 4) {
    const tall = rng.chance(0.22);
    const rx = rng.range(11, 17) * Math.min(1.2, s) * (tall ? 1.25 : 1);
    const ry = rx * rng.range(0.75, 0.95) * (tall ? 1.3 : 1);
    const cy = -10 - ry * 0.55 + rng.range(-2, 2);
    clusters.push({ pts: organic(x, cy, rx, ry, rng, 0.2, 11), cx: x, cy, rx, ry });
    x += rx * rng.range(1.05, 1.45);
  }
  // Pass 1: ink silhouette (merged, so neighbours fuse into one hedge mass).
  ctx.lineJoin = 'round';
  for (const c of clusters) {
    polyPath(ctx, c.pts);
    ctx.lineWidth = 5;
    ctx.strokeStyle = INK;
    ctx.stroke();
  }
  // Pass 2: deep pine base.
  ctx.fillStyle = BOCAGE.pine;
  for (const c of clusters) {
    polyPath(ctx, c.pts);
    ctx.fill();
  }
  // Pass 3: olive mid-tone lobes, shifted up-left (sun from upper-left).
  for (const c of clusters) {
    polyPath(ctx, organic(c.cx - c.rx * 0.15, c.cy - c.ry * 0.18, c.rx * 0.74, c.ry * 0.68, rng, 0.26, 9));
    ctx.fillStyle = BOCAGE.mid;
    ctx.fill();
  }
  // Pass 4: sunlit rim highlights on the upper-left edge.
  for (const c of clusters) {
    ctx.beginPath();
    ctx.ellipse(c.cx - c.rx * 0.12, c.cy - c.ry * 0.1, c.rx * 0.78, c.ry * 0.74, 0, Math.PI * 1.05, Math.PI * 1.55);
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = BOCAGE.rim;
    ctx.stroke();
    polyPath(ctx, organic(c.cx - c.rx * 0.38, c.cy - c.ry * 0.4, c.rx * 0.26, c.ry * 0.2, rng, 0.3, 7));
    ctx.fillStyle = BOCAGE.rim;
    ctx.fill();
  }
  // Pass 5: hand-inked leaf & branch hatching on the shaded lower-right.
  ctx.strokeStyle = rgba(INK, 0.75);
  ctx.lineWidth = 1;
  ctx.lineCap = 'round';
  for (const c of clusters) {
    for (let k = 0; k < 6; k++) {
      const a = rng.range(0.1, 1.4);
      const r = rng.range(0.35, 0.8);
      const px = c.cx + Math.cos(a) * c.rx * r;
      const py = c.cy + Math.sin(a) * c.ry * r;
      ctx.beginPath();
      ctx.moveTo(px - 3, py - 1);
      ctx.quadraticCurveTo(px, py + 1.5, px + 3, py - 1.5);
      ctx.stroke();
    }
    // A branch fork peeking through.
    if (rng.chance(0.5)) {
      const bx = c.cx + rng.range(-c.rx, c.rx) * 0.3;
      const by = c.cy + c.ry * 0.45;
      ctx.beginPath();
      ctx.moveTo(bx, by + 4);
      ctx.lineTo(bx + 1, by - 3);
      ctx.lineTo(bx + 4, by - 6);
      ctx.moveTo(bx + 1, by - 3);
      ctx.lineTo(bx - 2, by - 6);
      ctx.stroke();
    }
  }
  // Rooted grass tufts along the embankment toe.
  ctx.strokeStyle = '#5B6B42';
  ctx.lineWidth = 1.3;
  for (let i = 0; i < len / 7; i++) {
    const tx = -half - 6 + rng.range(0, len + 12);
    const ty = 7 + rng.range(-1, 1.5);
    const h = rng.range(3, 6);
    ctx.beginPath();
    ctx.moveTo(tx - 2, ty - h);
    ctx.lineTo(tx, ty);
    ctx.lineTo(tx + 2, ty - h * 1.1);
    ctx.stroke();
  }
}

/** Burlap palette for sandbags (earthy, never bright cream). */
export const BURLAP = { base: '#8C7B60', shade: '#6E5E47', top: '#A8977A', berm: '#3A3024' };

/** A grounded burlap sandbag with tied end, crease and stitch lines. */
export function drawSandbag(ctx: Ctx, x: number, y: number, w: number, h: number, fill: string = BURLAP.base): void {
  const base = fill === PALETTE.sand ? '#958468' : fill === PALETTE.parchmentDark || fill === PALETTE.parchment ? BURLAP.base : fill;
  ctx.beginPath();
  ctx.ellipse(x, y, w / 2, h / 2, 0, 0, Math.PI * 2);
  ctx.fillStyle = base;
  ctx.fill();
  ctx.save();
  ctx.clip();
  // Shaded underside (light from upper-left).
  ctx.fillStyle = BURLAP.shade;
  ctx.beginPath();
  ctx.ellipse(x + w * 0.1, y + h * 0.32, w * 0.55, h * 0.36, 0, 0, Math.PI * 2);
  ctx.fill();
  // Top highlight.
  ctx.fillStyle = BURLAP.top;
  ctx.beginPath();
  ctx.ellipse(x - w * 0.1, y - h * 0.26, w * 0.34, h * 0.16, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.beginPath();
  ctx.ellipse(x, y, w / 2, h / 2, 0, 0, Math.PI * 2);
  inkStroke(ctx, 1.6);
  // Tied end + stitch line + crease.
  ctx.beginPath();
  ctx.moveTo(x + w * 0.3, y - h * 0.32);
  ctx.quadraticCurveTo(x + w * 0.36, y, x + w * 0.3, y + h * 0.32);
  inkStroke(ctx, 1);
  ctx.setLineDash([1.2, 1.6]);
  ctx.beginPath();
  ctx.moveTo(x - w * 0.3, y - h * 0.02);
  ctx.lineTo(x + w * 0.16, y - h * 0.04);
  inkStroke(ctx, 0.6, rgba(INK, 0.35));
  ctx.setLineDash([]);
}

function drawSandbagRow(ctx: Ctx, count: number, s: number, rng: Rng): void {
  const bw = 15 * s;
  const bh = 9 * s;
  ellipse(ctx, 0, 3, (count * bw) / 2 + 6, 7);
  ctx.fillStyle = BURLAP.berm;
  ctx.fill();
  ellipse(ctx, 0, 4, (count * bw) / 2 + 12, 10);
  ctx.fillStyle = rgba(INK, 0.22);
  ctx.fill();
  for (let row = 0; row < 2; row++) {
    const n = count - row;
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * bw * 0.92;
      const y = -row * bh * 0.75;
      drawSandbag(ctx, x + rng.range(-0.8, 0.8), y, bw, bh, rng.chance(0.3) ? PALETTE.sand : BURLAP.base);
    }
  }
}

function drawWire(ctx: Ctx, s: number, rng: Rng): void {
  const len = 90 * s;
  // Pickets.
  for (let i = -1; i <= 1; i++) {
    const x = (i * len) / 2;
    ctx.beginPath();
    ctx.moveTo(x - 4, 2);
    ctx.lineTo(x + 4, -14);
    ctx.moveTo(x + 4, 2);
    ctx.lineTo(x - 4, -14);
    inkStroke(ctx, 2.4);
  }
  // Concertina coils.
  ctx.lineWidth = 1.1;
  ctx.strokeStyle = INK;
  for (let x = -len / 2; x < len / 2; x += 5) {
    ctx.beginPath();
    ctx.ellipse(x, -6, 4.5, 7 + rng.range(-1, 1), 0.3, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.strokeStyle = rgba(PALETTE.parchment, 0.3);
  ctx.lineWidth = 0.6;
  for (let x = -len / 2; x < len / 2; x += 10) {
    ctx.beginPath();
    ctx.ellipse(x - 1, -7, 4, 6, 0.3, Math.PI, Math.PI * 1.6);
    ctx.stroke();
  }
  // Barbs.
  ctx.fillStyle = INK;
  for (let i = 0; i < 14; i++) {
    circle(ctx, rng.range(-len / 2, len / 2), rng.range(-13, 1), 0.9);
    ctx.fill();
  }
}

export function drawCrater(ctx: Ctx, r: number, rng: Rng, scorched = false): void {
  // Outer rim of thrown earth.
  blob(ctx, 0, 0, r * 1.25, r * 0.8, rng, 0.15, 16);
  ctx.fillStyle = scorched ? rgba(INK, 0.35) : rgba(PALETTE.mudLight, 0.9);
  ctx.fill();
  inkStroke(ctx, 1.8);
  // Bowl.
  blob(ctx, 0, r * 0.06, r * 0.85, r * 0.5, rng, 0.1, 14);
  inkFill(ctx, PALETTE.mudDark, 2);
  ctx.save();
  ctx.clip();
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = hatch(ctx, INK, 3, 1);
  ctx.fillRect(-r * 2, -r * 0.2, r * 4, r * 2);
  ctx.restore();
  // Lit far rim.
  ctx.beginPath();
  ctx.ellipse(0, r * 0.05, r * 0.82, r * 0.47, 0, Math.PI * 1.05, Math.PI * 1.95);
  inkStroke(ctx, 1.5, rgba(PALETTE.parchment, 0.45));
  // Clods.
  for (let i = 0; i < 6; i++) {
    const a = rng.range(0, Math.PI * 2);
    circle(ctx, Math.cos(a) * r * 1.35, Math.sin(a) * r * 0.9, rng.range(1, 2.4));
    inkFill(ctx, PALETTE.mud, 1);
  }
}

function drawRuin(ctx: Ctx, s: number, rng: Rng): void {
  const w = 70 * s;
  const h = 28 * s;
  propShadow(ctx, 6, 3, w / 2 + 6, 9);
  // Wall front face with jagged broken top.
  const pts: Vec2[] = [{ x: -w / 2, y: 0 }];
  const steps = 9;
  for (let i = 0; i <= steps; i++) {
    const x = -w / 2 + (i / steps) * w;
    const top = -h * (0.35 + rng.next() * 0.65) * (i === 0 || i === steps ? 0.6 : 1);
    pts.push({ x, y: top });
  }
  pts.push({ x: w / 2, y: 0 });
  // Wall thickness: the broken top + back face, offset up-right and lit.
  ctx.save();
  ctx.translate(5 * s, -4 * s);
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  inkFill(ctx, shade(PALETTE.concrete, 0.22), 2);
  ctx.restore();
  // Right end face in shade.
  ctx.beginPath();
  ctx.moveTo(w / 2, 0);
  ctx.lineTo(w / 2 + 5 * s, -4 * s);
  ctx.lineTo(w / 2 + 5 * s, pts[pts.length - 2].y - 4 * s);
  ctx.lineTo(w / 2, pts[pts.length - 2].y);
  ctx.closePath();
  inkFill(ctx, shade(PALETTE.concrete, -0.4), 1.6);
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  ctx.fillStyle = PALETTE.concrete;
  ctx.fill();
  ctx.save();
  ctx.clip();
  // Stone courses.
  ctx.strokeStyle = rgba(INK, 0.6);
  ctx.lineWidth = 1;
  for (let y = -4; y > -h; y -= 6) {
    ctx.beginPath();
    ctx.moveTo(-w, y);
    ctx.lineTo(w, y);
    ctx.stroke();
    for (let x = -w / 2 + ((y / 6) % 2) * 6; x < w / 2; x += 12) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + 6);
      ctx.stroke();
    }
  }
  ctx.fillStyle = hatch(ctx, INK, 4, 1);
  ctx.globalAlpha = 0.35;
  ctx.fillRect(w * 0.1, -h, w, h);
  ctx.restore();
  ctx.globalAlpha = 1;
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  inkStroke(ctx, INK_W);
  // Rubble.
  for (let i = 0; i < 9; i++) {
    const rx = rng.range(-w / 2 - 8, w / 2 + 8);
    wobblyPoly(ctx, [
      { x: rx - 4, y: 4 },
      { x: rx, y: -1 },
      { x: rx + 5, y: 3 },
      { x: rx + 2, y: 7 },
    ], rng, 1);
    inkFill(ctx, shade(PALETTE.concrete, rng.range(-0.25, 0.1)), 1.4);
  }
}

/** Czech hedgehog: three riveted steel angle-beams with lit faces, flange depth and rust. */
function drawHedgehog(ctx: Ctx, s: number): void {
  propShadow(ctx, 5, 3, 16 * s, 6 * s);
  const beams: [number, number, number, number][] = [
    [0, 8, 0, -22],
    [-13, 4, 13, -18],
    [13, 4, -13, -18],
  ];
  const beam = (b: [number, number, number, number], lit: boolean) => {
    const [x1, y1, x2, y2] = b.map((v) => v * s) as [number, number, number, number];
    const ang = Math.atan2(y2 - y1, x2 - x1);
    const nx = -Math.sin(ang) * 2.4 * s;
    const ny = Math.cos(ang) * 2.4 * s;
    ctx.beginPath();
    ctx.moveTo(x1 + nx, y1 + ny);
    ctx.lineTo(x2 + nx, y2 + ny);
    ctx.lineTo(x2 + nx * 2, y2 + ny * 2 + 1.5);
    ctx.lineTo(x1 + nx * 2, y1 + ny * 2 + 1.5);
    ctx.closePath();
    inkFill(ctx, '#2F3A44', 1.4);
    ctx.beginPath();
    ctx.moveTo(x1 - nx, y1 - ny);
    ctx.lineTo(x2 - nx, y2 - ny);
    ctx.lineTo(x2 + nx, y2 + ny);
    ctx.lineTo(x1 + nx, y1 + ny);
    ctx.closePath();
    inkFill(ctx, lit ? '#6E8290' : '#56636F', 1.6);
    if (!SILHOUETTE.on) {
      ctx.beginPath();
      ctx.moveTo(x1 - nx * 0.6, y1 - ny * 0.6);
      ctx.lineTo(x2 - nx * 0.6, y2 - ny * 0.6);
      inkStroke(ctx, 0.9, rgba('#E6DEC8', 0.45));
      ctx.fillStyle = rgba('#8A4B2A', 0.7);
      for (let k = 1; k < 4; k++) {
        circle(ctx, x1 + (x2 - x1) * (k / 4), y1 + (y2 - y1) * (k / 4), 1.1);
        ctx.fill();
      }
    }
  };
  silhouette(ctx, 0, 0, INK, () => beams.forEach((b) => beam(b, false)), 1.6);
  beam(beams[1], false);
  beam(beams[0], true);
  beam(beams[2], true);
}

/** Casemate bunker prop with a receding side wall, lit roof slab and earth banked against it. */
function drawBunker(ctx: Ctx, s: number, rng: Rng): void {
  const w = 74 * s;
  const h = 24 * s;
  const sd = 12 * s;
  // Long shadow to the lower-right.
  ctx.beginPath();
  ctx.moveTo(-w / 2, 0);
  ctx.lineTo(w / 2 + sd, -sd * 0.5);
  ctx.lineTo(w / 2 + sd + h * 0.8, -sd * 0.5 + h * 0.45);
  ctx.lineTo(-w / 2 + h * 0.8, h * 0.45);
  ctx.closePath();
  ctx.fillStyle = rgba(INK, 0.3);
  ctx.fill();
  ellipse(ctx, 0, 2, w / 2 + 10, 7);
  inkFill(ctx, PALETTE.mud, 1.6);
  // Side wall (in shadow).
  ctx.beginPath();
  ctx.moveTo(w / 2, 0);
  ctx.lineTo(w / 2 + sd, -sd * 0.6);
  ctx.lineTo(w / 2 + sd, -sd * 0.6 - h);
  ctx.lineTo(w / 2, -h);
  ctx.closePath();
  inkFill(ctx, shade(PALETTE.concrete, -0.42), 2);
  // Front face with vertical light falloff.
  ctx.beginPath();
  ctx.rect(-w / 2, -h, w, h);
  inkFill(ctx, shade(PALETTE.concrete, -0.15), 2.4);
  ctx.save();
  ctx.clip();
  hatchShade(ctx, -w / 2, -h * 0.45, w, h, 0.3);
  ctx.restore();
  // Roof slab (lit).
  ctx.beginPath();
  ctx.moveTo(-w / 2 - 2, -h);
  ctx.lineTo(w / 2 + 2, -h);
  ctx.lineTo(w / 2 + sd + 2, -h - sd * 0.6);
  ctx.lineTo(-w / 2 + sd - 2, -h - sd * 0.6);
  ctx.closePath();
  inkFill(ctx, shade(PALETTE.concrete, 0.15), 2.2);
  ctx.beginPath();
  ctx.moveTo(-w / 2, -h - 1.2);
  ctx.lineTo(w / 2, -h - 1.2);
  inkStroke(ctx, 1.2, rgba('#F3EBD3', 0.5));
  // Deep embrasure.
  ctx.beginPath();
  ctx.rect(-w * 0.28, -h * 0.66, w * 0.56, h * 0.26);
  inkFill(ctx, INK, 1.4);
  ctx.beginPath();
  ctx.moveTo(-w * 0.28, -h * 0.38);
  ctx.lineTo(w * 0.28, -h * 0.38);
  inkStroke(ctx, 1.2, rgba('#E6DEC8', 0.55));
  ctx.strokeStyle = rgba(INK, 0.3);
  ctx.lineWidth = 1;
  for (let x = -w / 2 + 6; x < w / 2; x += 7) {
    ctx.beginPath();
    ctx.moveTo(x, -h + 2);
    ctx.lineTo(x + rng.range(-1, 1), -h * 0.72);
    ctx.stroke();
  }
  for (let i = 0; i < 4; i++) {
    blob(ctx, rng.range(-w / 3, w / 3), -h - sd * 0.3, rng.range(6, 10), 3, rng, 0.3, 8);
    ctx.fillStyle = rgba(PALETTE.olive, 0.75);
    ctx.fill();
  }
}

/** Shell-damaged Norman farmhouse with a receding gable wall, roof volume and deep windows. */
function drawFarmhouse(ctx: Ctx, s: number, rng: Rng): void {
  const w = 86 * s;
  const h = 40 * s;
  const sd = 22 * s;
  const plaster = '#D2C7AA';
  ctx.beginPath();
  ctx.moveTo(-w / 2, 0);
  ctx.lineTo(w / 2 + sd, -sd * 0.45);
  ctx.lineTo(w / 2 + sd + h * 0.9, -sd * 0.45 + h * 0.5);
  ctx.lineTo(-w / 2 + h * 0.9, h * 0.5);
  ctx.closePath();
  ctx.fillStyle = rgba(INK, 0.3);
  ctx.fill();
  // Gable side wall (in shade) with a broken peak.
  ctx.beginPath();
  ctx.moveTo(w / 2, 0);
  ctx.lineTo(w / 2 + sd, -sd * 0.45);
  ctx.lineTo(w / 2 + sd, -sd * 0.45 - h);
  ctx.lineTo(w / 2 + sd * 0.5, -sd * 0.22 - h - 16 * s);
  ctx.lineTo(w / 2, -h);
  ctx.closePath();
  inkFill(ctx, shade(plaster, -0.35), 2.2);
  ctx.beginPath();
  ctx.rect(w / 2 + sd * 0.3, -h * 0.65 - sd * 0.2, 6 * s, 9 * s);
  inkFill(ctx, INK, 1.2);
  // Front wall.
  ctx.beginPath();
  ctx.moveTo(-w / 2, 0);
  ctx.lineTo(w / 2, 0);
  ctx.lineTo(w / 2, -h);
  ctx.lineTo(w * 0.15, -h - 2);
  ctx.lineTo(0, -h + 10);
  ctx.lineTo(-w * 0.2, -h - 4);
  ctx.lineTo(-w / 2, -h);
  ctx.closePath();
  inkFill(ctx, plaster, 2.4);
  ctx.save();
  ctx.clip();
  hatchShade(ctx, -w / 2, -h * 0.35, w, h, 0.22);
  ctx.restore();
  blob(ctx, w * 0.2, -h * 0.4, 14, 9, rng, 0.3, 10);
  ctx.fillStyle = PALETTE.concrete;
  ctx.fill();
  inkStroke(ctx, 1.2);
  ctx.strokeStyle = rgba(INK, 0.45);
  ctx.lineWidth = 0.8;
  for (let k = 0; k < 4; k++) {
    ctx.beginPath();
    ctx.moveTo(w * 0.2 - 10, -h * 0.4 - 5 + k * 3.2);
    ctx.lineTo(w * 0.2 + 10, -h * 0.4 - 5 + k * 3.2);
    ctx.stroke();
  }
  // Remaining slate roof slope with thickness.
  ctx.beginPath();
  ctx.moveTo(-w / 2 - 5, -h + 1);
  ctx.lineTo(-w * 0.2, -h - 4);
  ctx.lineTo(-w * 0.26, -h - 24 * s);
  ctx.lineTo(-w / 2 + 1, -h - 20 * s);
  ctx.closePath();
  inkFill(ctx, PALETTE.slate, 2.2);
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = rgba('#E6DEC8', 0.25);
  ctx.lineWidth = 1;
  for (let k = 0; k < 6; k++) {
    ctx.beginPath();
    ctx.moveTo(-w / 2 - 5, -h - k * 4);
    ctx.lineTo(-w * 0.15, -h - 5 - k * 4);
    ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(-w / 2 - 5, -h + 1);
  ctx.lineTo(-w * 0.2, -h - 4);
  inkStroke(ctx, 3, shade(PALETTE.slate, -0.4));
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(-w * 0.15 + i * 10, -h + 2);
    ctx.lineTo(-w * 0.05 + i * 12, -h - 16 * s);
    inkStroke(ctx, 2.4, '#3A2E22');
  }
  // Deep windows, lit sills, shutters.
  for (const wx of [-w * 0.32, w * 0.3]) {
    ctx.beginPath();
    ctx.rect(wx - 6, -h * 0.72, 12, 12);
    inkFill(ctx, '#1E1A16', 1.6);
    ctx.fillStyle = rgba(PALETTE.concrete, 0.5);
    ctx.fillRect(wx - 6, -h * 0.72, 2.2, 12);
    ctx.beginPath();
    ctx.moveTo(wx - 7, -h * 0.72 + 12.5);
    ctx.lineTo(wx + 7, -h * 0.72 + 12.5);
    inkStroke(ctx, 1.8, '#F3EBD3');
    ctx.beginPath();
    ctx.rect(wx + 6.5, -h * 0.72, 3.5, 12);
    inkFill(ctx, '#4F5A3E', 1);
  }
  ctx.beginPath();
  ctx.rect(-6, -20 * s, 12, 20 * s);
  inkFill(ctx, '#4A3626', 1.8);
  ctx.beginPath();
  ctx.rect(-8, -22 * s, 16, 2.4);
  inkFill(ctx, PALETTE.concrete, 1.2);
  for (let i = 0; i < 6; i++) {
    const rx = rng.range(-w / 2, w / 2);
    wobblyPoly(ctx, [
      { x: rx - 4, y: 4 },
      { x: rx, y: -1 },
      { x: rx + 5, y: 3 },
      { x: rx + 2, y: 6 },
    ], rng, 1);
    inkFill(ctx, shade(PALETTE.concrete, rng.range(-0.3, 0.05)), 1.2);
  }
}

/** Faceted boulders: lit top facet, shaded flank, bold contour. */
function drawRocks(ctx: Ctx, s: number, rng: Rng): void {
  propShadow(ctx, 4, 3, 22 * s, 7 * s);
  const rocks = Array.from({ length: 4 }, () => ({ x: rng.range(-15, 15) * s, r: rng.range(6, 12) * s, k: rng.range(0.8, 1.1) }));
  rocks.sort((a, b) => b.r - a.r);
  for (const { x, r, k } of rocks) {
    const top: Pt[] = [
      { x: x - r, y: 1 },
      { x: x - r * 0.7, y: -r * 0.8 * k },
      { x: x + r * 0.2, y: -r * 1.1 * k },
      { x: x + r, y: -r * 0.3 },
      { x: x + r * 0.9, y: 2 },
    ];
    const outline = () => {
      ctx.beginPath();
      top.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
    };
    outline();
    inkFill(ctx, '#77746A', 2);
    ctx.beginPath();
    ctx.moveTo(top[1].x, top[1].y);
    ctx.lineTo(top[2].x, top[2].y);
    ctx.lineTo(x + r * 0.15, -r * 0.25);
    ctx.lineTo(x - r * 0.6, -r * 0.2);
    ctx.closePath();
    ctx.fillStyle = '#A7A396';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(top[2].x, top[2].y);
    ctx.lineTo(top[3].x, top[3].y);
    ctx.lineTo(top[4].x, top[4].y);
    ctx.lineTo(x + r * 0.15, 1);
    ctx.lineTo(x + r * 0.15, -r * 0.25);
    ctx.closePath();
    ctx.fillStyle = '#56534B';
    ctx.fill();
    outline();
    inkStroke(ctx, 2);
    ctx.beginPath();
    ctx.moveTo(x + r * 0.15, -r * 0.25);
    ctx.lineTo(x + r * 0.15, 1);
    inkStroke(ctx, 0.9, rgba(INK, 0.7));
  }
}

// ── Watercolour & paper ─────────────────────────────────────────────────────

/**
 * Wet-on-dry watercolour washes: translucent pigment blots whose edges dry
 * darker (pigment pools at the rim), granulation speckle, and a few
 * cauliflower "blooms" where water ran back into a drying wash.
 */
function watercolorWashes(ctx: Ctx, rng: Rng): void {
  const { x, y, w, h } = BLEED;
  const pigments = ['#5E6B45', '#3F4A35', '#6E6A42', '#4F5E46', '#7A7048', '#45503B'];
  for (let i = 0; i < 46; i++) {
    const cx = rng.range(x, x + w);
    const cy = rng.range(y, y + h);
    const r = rng.range(40, 150);
    const col = rng.pick(pigments);
    const pts = organic(cx, cy, r, r * rng.range(0.45, 0.8), rng, 0.3, 14);
    polyPath(ctx, pts);
    ctx.fillStyle = rgba(col, 0.16);
    ctx.fill();
    // Dried edge: pigment pooled at the rim.
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = rgba(shade(col, -0.25), 0.28);
    ctx.stroke();
    ctx.lineWidth = 7;
    ctx.strokeStyle = rgba(col, 0.07);
    ctx.stroke();
    // Granulation.
    ctx.save();
    ctx.clip();
    ctx.fillStyle = rgba(shade(col, -0.35), 0.18);
    for (let k = 0; k < r / 3; k++) {
      ctx.fillRect(cx + rng.range(-r, r), cy + rng.range(-r, r) * 0.7, rng.range(0.6, 1.6), rng.range(0.6, 1.6));
    }
    ctx.restore();
  }
  // Blooms: pale back-runs with frilly dark edges.
  for (let i = 0; i < 10; i++) {
    const cx = rng.range(x, x + w);
    const cy = rng.range(y, y + h);
    const r = rng.range(18, 40);
    const pts = organic(cx, cy, r, r * 0.8, rng, 0.45, 18);
    polyPath(ctx, pts);
    ctx.fillStyle = rgba('#C9D2A0', 0.1);
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = rgba('#2F3A2C', 0.3);
    ctx.stroke();
  }
}

let toothTile: HTMLCanvasElement | null = null;

/** Cold-press watercolour paper texture (bright with soft dimples). */
function paperTooth(): HTMLCanvasElement {
  if (toothTile) return toothTile;
  toothTile = makeCanvas(192, 192);
  const c = ctx2d(toothTile);
  c.fillStyle = '#FFFFFF';
  c.fillRect(0, 0, 192, 192);
  const rng = new Rng(77);
  for (let i = 0; i < 900; i++) {
    const v = Math.round(rng.range(200, 245));
    c.fillStyle = `rgb(${v},${v},${v - 6})`;
    c.beginPath();
    c.arc(rng.range(0, 192), rng.range(0, 192), rng.range(0.6, 2.4), 0, Math.PI * 2);
    c.fill();
  }
  c.strokeStyle = 'rgba(150,140,120,0.25)';
  c.lineWidth = 0.6;
  for (let i = 0; i < 30; i++) {
    const x0 = rng.range(0, 192);
    const y0 = rng.range(0, 192);
    c.beginPath();
    c.moveTo(x0, y0);
    c.quadraticCurveTo(x0 + rng.range(-12, 12), y0 + rng.range(-12, 12), x0 + rng.range(-20, 20), y0 + rng.range(-20, 20));
    c.stroke();
  }
  return toothTile;
}
