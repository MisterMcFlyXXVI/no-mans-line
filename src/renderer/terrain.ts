// ─────────────────────────────────────────────────────────────────────────────
// Offscreen terrain baker. Draws the static battlefield once per map load
// (and on resolution change): mottled fields, halftone shadows, inked roads
// with ruts and pebbles, build pads and hand-inked environmental props.
// ─────────────────────────────────────────────────────────────────────────────
import { PALETTE } from '../data/factions';
import { COASTLINE } from '../data/stages';
import type { PathSpline } from '../engine/path';
import { Rng } from '../engine/rng';
import type { CrossingKind, EntryKind, PropDef, PropKind, StageDef, StageTheme, Vec2 } from '../types/game';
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
  roundRect,
  hn,
} from './ink';

/** Bleed area beyond the 1280×720 play field, so letterbox bars show terrain. */
export const BLEED = { x: -200, y: -160, w: 1680, h: 1040 };

export function bakeTerrain(stage: StageDef, paths: PathSpline[], scale: number): HTMLCanvasElement {
  const canvas = makeCanvas(BLEED.w * scale, BLEED.h * scale);
  const ctx = ctx2d(canvas);
  ctx.setTransform(scale, 0, 0, scale, -BLEED.x * scale, -BLEED.y * scale);
  const rng = new Rng(stage.seed);

  drawGround(ctx, stage, rng);
  if (stage.theme === 'night') drawNight(ctx, rng);
  if (stage.theme === 'coast' || stage.theme === 'bluff') {
    drawCoast(ctx, rng);
    drawSurf(ctx, rng);
  }
  drawBluffs(ctx, stage, paths, rng);
  drawRivers(ctx, stage, rng);
  drawRoads(ctx, stage, paths, rng);
  drawBridges(ctx, stage, paths);
  drawEntries(ctx, stage, paths);
  drawEdgeTufts(ctx, stage, paths, rng);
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

  // Final moon grade over road metal and stone facades, not just the fields.
  if (stage.theme === 'night') {
    ctx.fillStyle = rgba('#0A192B', 0.16);
    ctx.fillRect(BLEED.x, BLEED.y, BLEED.w, BLEED.h);
    // Moonlight as stepped cel pools (Art Style Contract: no smooth gradients).
    for (const [r, a] of [[620, 0.025], [420, 0.025], [240, 0.025]] as const) {
      ellipse(ctx, 980, 240, r, r * 0.7);
      ctx.fillStyle = rgba('#DCE7E6', a);
      ctx.fill();
    }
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

const GROUND_LOOK: Record<StageTheme, { base: string; tints: string[] }> = {
  coast: { base: PALETTE.olive, tints: [PALETTE.oliveLight, PALETTE.oliveDark, '#59603F', '#4F5A3E', '#5E5A3E'] },
  bocage: { base: PALETTE.olive, tints: [PALETTE.oliveLight, PALETTE.oliveDark, '#596A42', '#4F5A3E', '#64704A'] },
  bluff: { base: '#4F5843', tints: ['#67705A', '#414A3A', '#5B5B44', '#47523F', '#6A6750'] },
  town: { base: '#6A675B', tints: ['#7B7667', '#5C5A50', '#6F6958', '#565B4F', '#807969'] },
  forest: { base: '#38452F', tints: ['#46563B', '#2C3827', '#40503A', '#33412D', '#4C5A3D'] },
  river: { base: '#465440', tints: ['#56654B', '#374536', '#4F5C43', '#3D4B39', '#5E6A4B'] },
  marsh: { base: '#475547', tints: ['#586653', '#374638', '#4F604D', '#3C4A3D', '#606E55'] },
  night: { base: '#2E3A34', tints: ['#37453E', '#25312C', '#33413A', '#2A3832', '#3E4B42'] },
};

function drawGround(ctx: Ctx, stage: StageDef, rng: Rng): void {
  const { x, y, w, h } = BLEED;
  const look = GROUND_LOOK[stage.theme];
  ctx.fillStyle = look.base;
  ctx.fillRect(x, y, w, h);

  // Patchwork fields: large irregular quads with tinted fills and faint ink hedges.
  const tints = look.tints;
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
    // Stepped cel bands instead of smooth gradients: two lit washes up-left,
    // a hatched shade band down-right.
    for (const [k, a] of [[1, 0.06], [0.6, 0.07]] as const) {
      ellipse(ctx, cx - r * 0.35, cy - r * 0.3, r * k, r * k * 0.72);
      ctx.fillStyle = rgba('#C9D2A0', a);
      ctx.fill();
    }
    ellipse(ctx, cx + r * 0.4, cy + r * 0.35, r * 0.8, r * 0.56);
    ctx.save();
    ctx.globalAlpha = 0.07;
    ctx.fillStyle = hatch(ctx, INK, 4, 1);
    ctx.fill();
    ctx.restore();
  }

  // Grass clumps: inked blades with sunlit tips and a tiny contact shadow.
  const grassCount = stage.theme === 'town' ? 70 : stage.theme === 'forest' ? 150 : 220;
  for (let i = 0; i < grassCount; i++) {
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
}

/** Dusk/night grade: a cold moonlit wash laid down before roads and props. */
function drawNight(ctx: Ctx, rng: Rng): void {
  const { x, y, w, h } = BLEED;
  ctx.fillStyle = rgba('#0C1B2C', 0.32);
  ctx.fillRect(x, y, w, h);
  // Moon pool in three cel steps, the inner rings dotted like a print screen.
  for (const [r, a, c] of [[540, 0.04, '#AFC5C7'], [330, 0.05, '#AFC5C7'], [170, 0.08, '#DCE7E6']] as const) {
    ellipse(ctx, 1030, 110, r, r * 0.72);
    ctx.fillStyle = rgba(c, a);
    ctx.fill();
  }
  ellipse(ctx, 1030, 110, 330, 238);
  ctx.save();
  ctx.globalAlpha = 0.06;
  ctx.fillStyle = halftone(ctx, '#DCE7E6', 6, 1.6);
  ctx.fill();
  ctx.restore();
  // Cold mist pooling in the low ground.
  for (let i = 0; i < 7; i++) {
    blob(ctx, rng.range(x, x + w), rng.range(y + 80, y + h), rng.range(120, 280), rng.range(18, 42), rng, 0.3);
    ctx.fillStyle = rgba('#B8CAC6', 0.055);
    ctx.fill();
  }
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

/**
 * Two lanes may share an identical tail where they merge into one road. Drawing
 * that tail twice doubles the alpha of the shadow, borders and grit, leaving a
 * darker stripe. This collapses coincident points so every stretch is inked
 * exactly once, returning one polyline per contiguous run.
 */
function uniqueRuns(paths: PathSpline[]): Vec2[][] {
  const CELL = 4;
  const grid = new Map<string, Vec2[]>();
  const seen = (p: Vec2): boolean => {
    const gx = Math.floor(p.x / CELL);
    const gy = Math.floor(p.y / CELL);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const bucket = grid.get(`${gx + i},${gy + j}`);
        if (bucket && bucket.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 1.7)) return true;
      }
    }
    return false;
  };
  const out: Vec2[][] = [];
  for (const path of paths) {
    let run: Vec2[] = [];
    for (const p of path.points) {
      if (seen(p)) {
        if (run.length > 1) out.push(run);
        run = [];
        continue;
      }
      const q = { x: p.x, y: p.y };
      run.push(q);
      const key = `${Math.floor(p.x / CELL)},${Math.floor(p.y / CELL)}`;
      const bucket = grid.get(key);
      if (bucket) bucket.push(q);
      else grid.set(key, [q]);
    }
    if (run.length > 1) out.push(run);
  }
  return out;
}

function runLength(pts: Vec2[]): number {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return total;
}

function sampleRun(pts: Vec2[], d: number): { x: number; y: number; angle: number } {
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const seg = Math.hypot(b.x - a.x, b.y - a.y) || 0.0001;
    if (acc + seg >= d || i === pts.length - 2) {
      const t = Math.max(0, Math.min(1, (d - acc) / seg));
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, angle: Math.atan2(b.y - a.y, b.x - a.x) };
    }
    acc += seg;
  }
  const p = pts[0] ?? { x: 0, y: 0 };
  return { x: p.x, y: p.y, angle: 0 };
}

function drawRoads(ctx: Ctx, stage: StageDef, paths: PathSpline[], rng: Rng): void {
  const W = stage.roadWidth * 2;
  const paved = stage.theme === 'town' || stage.theme === 'night';
  const roadBase = paved ? (stage.theme === 'night' ? '#4B463B' : '#726C5E') : PALETTE.mud;
  const roadLight = paved ? (stage.theme === 'night' ? '#5B5547' : '#898271') : PALETTE.mudLight;
  const roadDark = paved ? (stage.theme === 'night' ? '#37332C' : '#565247') : PALETTE.mudDark;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Merged lanes share one tail: ink it once so the merge reads as a single road.
  const runs = uniqueRuns(paths);
  // Ragged gravel/mud shoulders blending the road into the grass.
  drawShoulders(ctx, stage, paths, rng);
  for (const pts of runs) {
    for (let d = 0; d < runLength(pts); d += 5) {
      const smp = sampleRun(pts, d);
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
  for (const pts of runs) {
    strokePath(ctx, pts, 0, 3, 6);
    ctx.globalAlpha = 0.35;
    inkStroke(ctx, W + 8, hp);
    ctx.globalAlpha = 1;
  }
  // Outer ink.
  for (const pts of runs) {
    strokePath(ctx, pts);
    inkStroke(ctx, W + 6);
  }
  // Mud / cobbled fill.
  for (const pts of runs) {
    strokePath(ctx, pts);
    inkStroke(ctx, W, roadBase);
  }
  // Inner double border.
  for (const pts of runs) {
    strokePath(ctx, pts);
    ctx.globalAlpha = 0.55;
    inkStroke(ctx, W - 7);
    ctx.globalAlpha = 1;
  }
  for (const pts of runs) {
    strokePath(ctx, pts);
    inkStroke(ctx, W - 9.5, roadBase);
  }
  // Lighter crown.
  for (const pts of runs) {
    strokePath(ctx, pts);
    ctx.globalAlpha = 0.45;
    inkStroke(ctx, W * 0.45, roadLight);
    ctx.globalAlpha = 1;
  }
  // Town streets: faint stone courses beneath the ruts.
  if (paved) {
    for (const pts of runs) {
      for (let d = 0; d < runLength(pts); d += 13) {
        const smp = sampleRun(pts, d);
        const off = rng.range(-stage.roadWidth + 6, stage.roadWidth - 6);
        const px = smp.x - Math.sin(smp.angle) * off;
        const py = smp.y + Math.cos(smp.angle) * off;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(smp.angle + rng.range(-0.2, 0.2));
        ctx.globalAlpha = 0.2;
        ctx.strokeStyle = roadDark;
        ctx.lineWidth = 0.9;
        ctx.strokeRect(-3.2, -1.2, 6.4, 2.4);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
  }
  // Tire ruts.
  for (const pts of runs) {
    for (const off of [-9, 9]) {
      strokePath(ctx, pts, off);
      ctx.setLineDash([22, 5, 9, 4]);
      ctx.globalAlpha = 0.55;
      inkStroke(ctx, 2.6, roadDark);
      ctx.setLineDash([]);
      strokePath(ctx, pts, off + 1.6);
      ctx.globalAlpha = 0.25;
      inkStroke(ctx, 1, PALETTE.parchment);
      ctx.globalAlpha = 1;
    }
  }
  drawTreadTracks(ctx, stage, paths, rng);
  // Halftone grit.
  ctx.save();
  for (const pts of runs) {
    strokePath(ctx, pts);
    ctx.globalAlpha = 0.14;
    inkStroke(ctx, W - 12, halftone(ctx, INK, 5, 0.9));
  }
  ctx.restore();
  ctx.globalAlpha = 1;
  // Pebbles.
  for (const pts of runs) {
    for (let d = 0; d < runLength(pts); d += 7) {
      if (!rng.chance(0.55)) continue;
      const s = sampleRun(pts, d);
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

// ── Entry structures: the road must come from somewhere ────────────────────

/**
 * Diegetic entry points. Every lane that starts on screen gets the structure
 * its biome calls for, so units walk out of a boat ramp, tunnel or gate rather
 * than materialising on bare grass. Lanes that start off screen draw nothing.
 */
function drawEntries(ctx: Ctx, stage: StageDef, paths: PathSpline[]): void {
  const kind = stage.entry;
  if (!kind || kind === 'offmap') return;
  const rw = stage.roadWidth;
  const rng = new Rng((stage.seed ^ 0x5f356495) >>> 0);
  const placed: Vec2[] = [];
  for (const p of paths) {
    const s = p.sample(0);
    if (s.x < 0 || s.x > 1280 || s.y < 52 || s.y > 726) continue;
    if (placed.some((q) => Math.hypot(q.x - s.x, q.y - s.y) < rw * 1.6)) continue;
    placed.push(s);
    const nxt = p.sample(Math.min(14, p.length));
    const ang = Math.atan2(nxt.y - s.y, nxt.x - s.x);
    if (kind === 'landing-craft') drawLandingCraft(ctx, s.x, s.y, ang, rw, rng);
    else if (kind === 'forest-trail') drawForestTrail(ctx, s.x, s.y, ang, rw, rng);
    else if (kind === 'embankment') drawEmbankment(ctx, s.x, s.y, ang, rw, rng);
    else drawPortal(ctx, s.x, s.y, ang, rw, kind, rng);
  }
}

/** Beached LCVP: 3/4 olive hull, bow ramp down onto the sand, the lane inside it. */
function drawLandingCraft(ctx: Ctx, x: number, y: number, ang: number, rw: number, rng: Rng): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  // Grounded contact shadow and wet sand ring.
  ellipse(ctx, 3, 9, rw * 2.6, rw * 1.05);
  ctx.fillStyle = rgba(INK, 0.34);
  ctx.fill();
  ellipse(ctx, 0, 4, rw * 2.9, rw * 1.2);
  ctx.strokeStyle = rgba('#C8B486', 0.4);
  ctx.lineWidth = 3;
  ctx.stroke();
  // Wake and foam around the stern.
  for (let i = 0; i < 5; i++) {
    const rad = rw * (1.9 + i * 0.22);
    ctx.beginPath();
    ctx.arc(-rw * 1.4, 0, rad, Math.PI * 1.06, Math.PI * 1.94);
    ctx.strokeStyle = rgba('#EFE8D2', 0.32 - i * 0.05);
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }
  // Hull: dark waterline block under a lit freeboard.
  roundRect(ctx, -rw * 2.7, -rw * 1.04, rw * 2.25, rw * 2.08, 7);
  inkFill(ctx, '#3C4234', 2.2);
  roundRect(ctx, -rw * 2.64, -rw * 0.98, rw * 2.14, rw * 1.96, 7);
  inkFill(ctx, '#5E6549', 2);
  // Vertical hull ribs and a riveted seam, drawn as one band.
  ctx.save();
  roundRect(ctx, -rw * 2.64, -rw * 0.98, rw * 2.14, rw * 1.96, 7);
  ctx.clip();
  for (let px = -rw * 2.5; px < -rw * 0.5; px += 7) {
    ctx.beginPath();
    ctx.moveTo(px, -rw);
    ctx.lineTo(px, rw);
    ctx.strokeStyle = rgba('#2F352A', 0.28);
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(-rw * 2.6, rw * 0.1);
  ctx.lineTo(-rw * 0.5, rw * 0.1);
  ctx.strokeStyle = rgba('#C9CFAF', 0.22);
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.restore();
  // Open troop well between the ribs.
  roundRect(ctx, -rw * 2.25, -rw * 0.62, rw * 1.42, rw * 1.24, 3);
  inkFill(ctx, '#3A3226', 1.6);
  for (let px = -rw * 2.1; px < -rw * 0.95; px += rw * 0.26) {
    ctx.beginPath();
    ctx.moveTo(px, -rw * 0.58);
    ctx.lineTo(px, rw * 0.58);
    ctx.strokeStyle = rgba('#8A7A5C', 0.5);
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  // Coxswain's armour shield at the stern.
  roundRect(ctx, -rw * 2.62, -rw * 0.26, 9, rw * 0.52, 2);
  inkFill(ctx, '#4A5039', 1.2);
  ctx.beginPath();
  ctx.moveTo(-rw * 2.58, -rw * 0.06);
  ctx.lineTo(-rw * 2.58 + 5, -rw * 0.06);
  ctx.strokeStyle = rgba('#111', 0.7);
  ctx.lineWidth = 1.8;
  ctx.stroke();
  // Bow ramp: corrugated steel dropped flat, carrying the road out of the hull.
  ctx.beginPath();
  ctx.moveTo(-rw * 0.62, -rw * 0.8);
  ctx.lineTo(rw * 0.92, -rw * 1.02);
  ctx.lineTo(rw * 0.92, rw * 1.02);
  ctx.lineTo(-rw * 0.62, rw * 0.8);
  ctx.closePath();
  inkFill(ctx, '#6D7058', 2.2);
  ctx.save();
  ctx.clip();
  for (let px = -rw * 0.6; px < rw * 0.95; px += 4.5) {
    ctx.beginPath();
    ctx.moveTo(px, -rw * 1.1);
    ctx.lineTo(px, rw * 1.1);
    ctx.strokeStyle = rgba('#3C4032', 0.5);
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  // Mud and tread scuffs where the ramp meets the beach.
  for (let i = 0; i < 14; i++) {
    const px = rng.range(-rw * 0.5, rw * 0.9);
    const py = rng.range(-rw * 0.8, rw * 0.8);
    ellipse(ctx, px, py, rng.range(2, 5), rng.range(1, 2.2), ang);
    ctx.fillStyle = rgba('#6E5E47', 0.35);
    ctx.fill();
  }
  ctx.restore();
  // Ramp hinges and side rails.
  ctx.beginPath();
  ctx.moveTo(-rw * 0.62, -rw * 0.8);
  ctx.lineTo(-rw * 0.62, rw * 0.8);
  inkStroke(ctx, 2.6, '#33372B');
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(-rw * 0.62, side * rw * 0.8);
    ctx.lineTo(rw * 0.92, side * rw * 1.02);
    inkStroke(ctx, 2, '#3D4133');
  }
  ctx.restore();
}

/** Log-reinforced forest trailhead: a cut notch through the treeline. */
function drawForestTrail(ctx: Ctx, x: number, y: number, ang: number, rw: number, rng: Rng): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  // Churned mud apron.
  blob(ctx, 0, 2, rw * 1.9, rw * 1.15, rng, 0.1, 12);
  inkFill(ctx, '#5E4F3A', 1.6);
  for (let i = 0; i < 16; i++) {
    ellipse(ctx, rng.range(-rw * 1.4, rw * 1.4), rng.range(-rw * 0.9, rw * 0.9), rng.range(2, 6), rng.range(1, 2.4), ang);
    ctx.fillStyle = rgba('#3F3427', 0.5);
    ctx.fill();
  }
  // Stacked trimmed logs on both verges, end grain toward the road.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const ly = side * (rw + 6 + i * 7);
      roundRect(ctx, -rw * 0.5 + i * 3, ly - 3, rw * 1.7 - i * 4, 6, 3);
      inkFill(ctx, i % 2 ? '#6B4E32' : '#7C5B3B', 1.3);
      ellipse(ctx, -rw * 0.5 + i * 3, ly, 2.6, 2.6);
      inkFill(ctx, '#C8A972', 0.9);
      ellipse(ctx, -rw * 0.5 + i * 3, ly, 1.1, 1.1);
      ctx.fillStyle = rgba('#6B4E32', 0.9);
      ctx.fill();
    }
  }
  // Ferns and leaf litter crowding the notch.
  for (let i = 0; i < 10; i++) {
    const side = rng.chance(0.5) ? -1 : 1;
    const fx = rng.range(-rw * 0.4, rw * 1.3);
    const fy = side * rng.range(rw + 4, rw * 1.5);
    for (let b = 0; b < 3; b++) {
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.quadraticCurveTo(fx + b * 3 - 3, fy - 5, fx + b * 4 - 4, fy - 9);
      ctx.strokeStyle = rgba('#4E6B3C', 0.9);
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Earth causeway head with gabion baskets, rising out of flooded ground. */
function drawEmbankment(ctx: Ctx, x: number, y: number, ang: number, rw: number, rng: Rng): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  for (const side of [-1, 1]) {
    // Silted water lap.
    ellipse(ctx, rw * 0.4, side * rw * 1.35, rw * 0.95, rw * 0.5, ang);
    ctx.fillStyle = rgba('#8FA79A', 0.3);
    ctx.fill();
    // Three gabion baskets stepping up to the road.
    for (let i = 0; i < 3; i++) {
      const bx = -rw * 0.15 + i * rw * 0.42;
      const by = side * (rw * 0.92 + i * 4.5);
      roundRect(ctx, bx, by - 5, rw * 0.42, 10, 1.6);
      inkFill(ctx, i % 2 ? '#8B8570' : '#989179', 1.3);
      ctx.save();
      roundRect(ctx, bx, by - 5, rw * 0.42, 10, 1.6);
      ctx.clip();
      for (let gx = bx; gx < bx + rw * 0.42; gx += 3.4) {
        ctx.beginPath();
        ctx.moveTo(gx, by - 6);
        ctx.lineTo(gx + 3, by + 6);
        ctx.strokeStyle = rgba('#4C4638', 0.5);
        ctx.lineWidth = 0.8;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(gx, by + 6);
        ctx.lineTo(gx + 3, by - 6);
        ctx.strokeStyle = rgba('#4C4638', 0.35);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
  // Silt and weed flushed against the baskets.
  for (let i = 0; i < 10; i++) {
    const side = rng.chance(0.5) ? -1 : 1;
    ellipse(ctx, rng.range(-rw * 0.3, rw), side * rng.range(rw * 1.3, rw * 1.9), rng.range(2, 5), rng.range(1, 2), ang);
    ctx.fillStyle = rgba('#6E7D4C', 0.35);
    ctx.fill();
  }
  // Timber edging holding the causeway earth.
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(-rw * 0.5, side * rw * 0.9);
    ctx.lineTo(rw * 1.1, side * rw * 0.9);
    inkStroke(ctx, 3, '#4C3722');
    ctx.beginPath();
    ctx.moveTo(-rw * 0.5, side * rw * 0.9 - 1.6);
    ctx.lineTo(rw * 1.1, side * rw * 0.9 - 1.6);
    ctx.strokeStyle = rgba('#C99A62', 0.5);
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.restore();
}

/** Masonry, brick, concrete or steel portal: the road emerges from a cut throat. */
function drawPortal(ctx: Ctx, x: number, y: number, ang: number, rw: number, kind: EntryKind, rng: Rng): void {
  const ux = Math.cos(ang);
  const uy = Math.sin(ang);
  // Sit the face just behind the spawn so the lane starts inside the throat.
  const cx = x - ux * rw * 0.35;
  const cy = y - uy * rw * 0.35;
  const hw = rw * 1.55;
  const h = 66;
  const openW = rw * 0.95;
  const spring = cy - h * 0.52;
  const palette =
    kind === 'city-gate'
      ? { face: '#8E5F4A', faceLit: '#A2705A', block: '#7A5040', interior: '#1C1713' }
      : kind === 'factory-bay'
        ? { face: '#6C7069', faceLit: '#7F847B', block: '#565B54', interior: '#191B18' }
        : kind === 'underpass'
          ? { face: '#8A8A80', faceLit: '#9C9C90', block: '#70716A', interior: '#161715' }
          : { face: '#8E8879', faceLit: '#A29B89', block: '#726C5D', interior: '#171613' };
  // Contact shadow and gravel apron in front of the portal.
  ellipse(ctx, cx + ux * 4, cy + 9, hw * 1.25, 20);
  ctx.fillStyle = rgba(INK, 0.3);
  ctx.fill();
  ellipse(ctx, cx + ux * 6, cy + 3, hw * 1.05, 16);
  ctx.fillStyle = rgba(PALETTE.mudDark, 0.4);
  ctx.fill();
  // Throat: a dark wedge receding behind the face.
  ctx.beginPath();
  ctx.moveTo(cx - openW, cy + 4);
  ctx.lineTo(cx + openW, cy + 4);
  ctx.lineTo(cx - ux * 34 + openW * 0.7, cy - uy * 34 + 4);
  ctx.lineTo(cx - ux * 34 - openW * 0.7, cy - uy * 34 + 4);
  ctx.closePath();
  ctx.fillStyle = palette.interior;
  ctx.fill();
  // Face wall, drawn as coursed blocks either side of the arch.
  const blockRows = 5;
  for (let row = 0; row < blockRows; row++) {
    const ry = cy - h + (row * h) / blockRows;
    const rh = h / blockRows - 0.8;
    for (let col = 0; col < 6; col++) {
      const bx = cx - hw + (col * hw * 2) / 6;
      const bw = (hw * 2) / 6 - 0.9;
      // Leave the arched opening clear.
      const midX = bx + bw / 2;
      const insideArch = Math.abs(midX - cx) < openW - 1 && ry + rh > spring - openW * 0.2;
      if (insideArch) continue;
      roundRect(ctx, bx, ry, bw, rh, 1.2);
      inkFill(ctx, (row + col) % 2 ? palette.face : palette.faceLit, 1.1);
    }
  }
  // Arch ring and keystone.
  ctx.beginPath();
  ctx.moveTo(cx - openW, cy + 2);
  ctx.lineTo(cx - openW, spring);
  ctx.arc(cx, spring, openW, Math.PI, 0, true);
  ctx.lineTo(cx + openW, cy + 2);
  ctx.closePath();
  ctx.fillStyle = palette.interior;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, spring, openW + 3, Math.PI, 0, true);
  inkStroke(ctx, 4.5, palette.block);
  ctx.beginPath();
  ctx.arc(cx, spring, openW + 1.4, Math.PI, 0, true);
  ctx.strokeStyle = rgba('#D8CFB6', 0.55);
  ctx.lineWidth = 1.4;
  ctx.stroke();
  // Voussoir joints around the arch.
  for (let i = 0; i <= 8; i++) {
    const a = Math.PI + (i / 8) * Math.PI;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (openW + 1), spring + Math.sin(a) * (openW + 1));
    ctx.lineTo(cx + Math.cos(a) * (openW + 5), spring + Math.sin(a) * (openW + 5));
    ctx.strokeStyle = rgba('#2E2A22', 0.55);
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  // Keystone.
  roundRect(ctx, cx - 4, spring - openW - 6, 8, 11, 1.2);
  inkFill(ctx, palette.faceLit, 1.3);
  // Timber shoring inside the throat.
  for (const side of [-0.72, 0.72]) {
    ctx.beginPath();
    ctx.moveTo(cx + side * openW, cy + 2);
    ctx.lineTo(cx + side * openW, spring + 4);
    inkStroke(ctx, 3.2, '#4A3520');
  }
  ctx.beginPath();
  ctx.moveTo(cx - openW * 0.78, spring + 5);
  ctx.lineTo(cx + openW * 0.78, spring + 5);
  inkStroke(ctx, 3.6, '#3E2C1B');
  // Soot-stained brow and weathering streaks.
  ctx.beginPath();
  ctx.arc(cx, spring - openW * 0.1, openW + 2, Math.PI * 1.1, Math.PI * 1.9);
  ctx.strokeStyle = rgba('#141310', 0.35);
  ctx.lineWidth = 7;
  ctx.stroke();
  for (let i = 0; i < 5; i++) {
    const sx = cx + rng.range(-hw * 0.9, hw * 0.9);
    if (Math.abs(sx - cx) < openW + 3) continue;
    ctx.beginPath();
    ctx.moveTo(sx, cy - h + rng.range(2, 10));
    ctx.lineTo(sx + rng.range(-2, 2), cy - rng.range(6, 24));
    ctx.strokeStyle = rgba('#37322A', 0.35);
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  // Wing walls angled away from the mouth.
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + side * hw, cy - h * 0.62);
    ctx.lineTo(cx + side * (hw + 16), cy - h * 0.36);
    ctx.lineTo(cx + side * (hw + 16), cy + 3);
    ctx.lineTo(cx + side * hw, cy + 3);
    ctx.closePath();
    inkFill(ctx, palette.block, 1.6);
    ctx.save();
    ctx.clip();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = hatch(ctx, INK, 4, 0.9);
    ctx.fillRect(cx + (side > 0 ? hw : -hw - 18), cy - h, 22, h + 6);
    ctx.restore();
  }
  // Kind-specific dressing.
  if (kind === 'rail-tunnel') {
    // Gravel railbed with sleeper ends running out of the mouth.
    ctx.beginPath();
    ctx.rect(cx - openW * 0.9, cy - 2, openW * 1.8, 10);
    inkFill(ctx, '#7E7864', 1.2);
    for (let px = cx - openW * 0.85; px < cx + openW * 0.85; px += 7) {
      ctx.beginPath();
      ctx.moveTo(px, cy + 1);
      ctx.lineTo(px, cy + 7);
      inkStroke(ctx, 2.2, '#4A3A28');
    }
    for (const off of [-openW * 0.42, openW * 0.42]) {
      ctx.beginPath();
      ctx.moveTo(cx + off - 2, cy + 8);
      ctx.lineTo(cx + off + 2, cy - 6);
      inkStroke(ctx, 1.8, '#9AA0A0');
    }
  } else if (kind === 'city-gate') {
    // Blown top and rubble spilling from the jambs.
    ctx.beginPath();
    ctx.moveTo(cx - hw, cy - h);
    for (let px = cx - hw; px < cx + hw; px += 9) {
      ctx.lineTo(px + 4, cy - h - rng.range(0, 9));
      ctx.lineTo(px + 9, cy - h);
    }
    ctx.lineTo(cx + hw, cy - h + 2);
    ctx.lineTo(cx - hw, cy - h + 2);
    ctx.closePath();
    ctx.fillStyle = rgba('#15130F', 0.25);
    ctx.fill();
    for (const side of [-1, 1]) {
      for (let i = 0; i < 7; i++) {
        const rx = cx + side * (openW + rng.range(2, hw - openW));
        const ry = cy + rng.range(-6, 10);
        roundRect(ctx, rx, ry, rng.range(5, 11), rng.range(3, 6), 1);
        inkFill(ctx, rng.chance(0.5) ? '#8E5F4A' : '#6E6257', 0.9);
      }
    }
  } else if (kind === 'factory-bay') {
    // Corrugated sheeting above a half-raised roller shutter.
    ctx.save();
    ctx.beginPath();
    ctx.rect(cx - hw, cy - h, hw * 2, h * 0.55);
    ctx.clip();
    for (let px = cx - hw; px < cx + hw; px += 5) {
      ctx.beginPath();
      ctx.moveTo(px, cy - h);
      ctx.lineTo(px, cy - h * 0.4);
      ctx.strokeStyle = rgba('#2E332F', 0.4);
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    ctx.restore();
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.rect(cx - openW, cy - h * 0.42 + i * 5, openW * 2, 2.6);
      inkFill(ctx, '#8B8E84', 1);
    }
    ellipse(ctx, cx + rng.range(-hw, hw), cy + 6, 14, 4, 0);
    ctx.fillStyle = rgba('#1C1B16', 0.35);
    ctx.fill();
  } else if (kind === 'underpass') {
    // Riveted steel beams bridging the abutments.
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.rect(cx - hw - 6, cy - h - 2 + i * 7, hw * 2 + 12, 5);
      inkFill(ctx, '#4E5451', 1.3);
      ctx.beginPath();
      ctx.moveTo(cx - hw - 5, cy - h - 1 + i * 7);
      ctx.lineTo(cx + hw + 5, cy - h - 1 + i * 7);
      ctx.strokeStyle = rgba('#C0C4B6', 0.3);
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.rect(cx + side * (openW + 2) - 1.5, cy - h, 3, h);
      ctx.strokeStyle = rgba('#3A3E3A', 0.6);
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  } else if (kind === 'sally-port') {
    // Blast wall angled across the approach and a narrow steel door.
    ctx.beginPath();
    ctx.moveTo(cx - hw * 0.7, cy + 12);
    ctx.lineTo(cx + hw * 0.55, cy + 4);
    ctx.lineTo(cx + hw * 0.55, cy - 14);
    ctx.lineTo(cx - hw * 0.7, cy - 6);
    ctx.closePath();
    inkFill(ctx, '#8E8B7E', 1.8);
    ctx.save();
    ctx.clip();
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = hatch(ctx, INK, 4, 0.9);
    ctx.fillRect(cx - hw, cy - 20, hw * 2, 40);
    ctx.restore();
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
      ctx.translate(p.x + Math.cos(a) * rng.range(38, 56), p.y + Math.sin(a) * rng.range(24, 36));
      drawCrater(ctx, rng.range(5, 8), rng);
      ctx.restore();
    }
    for (let k = 0; k < 26; k++) {
      const a = rng.range(0, Math.PI * 2);
      const r = rng.range(30, 46);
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
    // Hatched shadow. Pads hug the lane at 42–68px, so the platform stays
    // compact enough to clear the road shoulder.
    ellipse(ctx, p.x + 3, p.y + 4, 30, 19);
    ctx.globalAlpha = 0.4;
    ctx.fillStyle = hatch(ctx, INK, 4, 1);
    ctx.fill();
    ctx.globalAlpha = 1;
    // Packed-earth clearing.
    blob(ctx, p.x, p.y, 29, 18, rng, 0.06, 18);
    inkFill(ctx, PALETTE.mudLight);
    ellipse(ctx, p.x, p.y + 1.5, 24, 14);
    ctx.fillStyle = rgba(PALETTE.mud, 0.7);
    ctx.fill();
    ctx.globalAlpha = 0.15;
    ctx.fillStyle = halftone(ctx, INK, 4, 0.9);
    ctx.fill();
    ctx.globalAlpha = 1;
    // Survey stakes around the rim.
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const sx = p.x + Math.cos(a) * 26;
      const sy = p.y + Math.sin(a) * 16;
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
  const KIND_SETS: Record<StageTheme, PropKind[]> = {
    coast: ['crater', 'crater', 'rocks', 'pine', 'wire', 'hedgehog'],
    bocage: ['pine', 'pine', 'hedgerow', 'hedgerow', 'sunkenlane', 'crater', 'rocks'],
    bluff: ['rocks', 'rocks', 'crater', 'wire', 'pine', 'hedgehog'],
    town: ['rubble', 'rubble', 'cobbles', 'streetlamp', 'burnedhouse', 'rocks'],
    forest: ['pinecluster', 'pinecluster', 'pine', 'pine', 'rocks', 'crater'],
    river: ['pine', 'reeds', 'reeds', 'marsh', 'rocks', 'pinecluster'],
    marsh: ['marsh', 'marsh', 'reeds', 'reeds', 'rocks', 'pine'],
    night: ['rubble', 'cobbles', 'streetlamp', 'rubble', 'burnedhouse'],
  };
  const kinds = KIND_SETS[stage.theme];
  const target = stage.theme === 'forest' ? 62 : stage.theme === 'town' || stage.theme === 'night' ? 30 : 48;
  const rivers = riverLines(stage);
  const bluffs = (stage.relief?.bluffs ?? []).map((b) => catmull(b, 8));
  let tries = 0;
  while (out.length < target && tries < 1600) {
    tries++;
    const x = rng.range(BLEED.x + 20, BLEED.x + BLEED.w - 20);
    const y = rng.range(BLEED.y + 20, BLEED.y + BLEED.h - 20);
    const p = { x, y };
    if (paths.some((pp) => pp.nearest(p).dist < stage.roadWidth + 26)) continue;
    if (rivers.some((r) => distToPoly(p, r.pts) < r.w / 2 + 30)) continue;
    if (bluffs.some((b) => distToPoly(p, b) < 34)) continue;
    if (stage.pads.some((pad) => Math.hypot(pad.x - x, pad.y - y) < 62)) continue;
    if ([...stage.props, ...out].some((o) => Math.hypot(o.x - x, o.y - y) < 46)) continue;
    let kind = rng.pick(kinds);
    const coastal = stage.theme === 'coast' || stage.theme === 'bluff';
    if (coastal) {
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
  // Crisp oval contact shadow so nothing floats.
  ellipse(ctx, x * 0.4, Math.max(1, y * 0.5), rx * 0.85, ry * 0.55);
  ctx.fillStyle = 'rgba(20, 20, 19, 0.35)';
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
    case 'wreck':
      ctx.rotate((p.r ?? 0) * 0.4);
      drawWreckProp(ctx, s, rng);
      break;
    case 'burnedhouse':
      drawBurnedHouse(ctx, s, rng);
      break;
    case 'stonewall':
      ctx.rotate(p.r ?? 0);
      drawStoneWall(ctx, s, rng);
      break;
    case 'telegraph':
      drawTelegraph(ctx, s, p.r ?? 0, rng);
      break;
    case 'barrels':
      drawBarrels(ctx, s, rng);
      break;
    case 'sunkenlane':
      ctx.rotate(p.r ?? 0);
      drawSunkenLane(ctx, s, rng);
      break;
    case 'cobbles':
      ctx.rotate((p.r ?? 0) * 0.25);
      drawCobbles(ctx, s, rng);
      break;
    case 'facade':
      drawFacade(ctx, s, rng);
      break;
    case 'streetlamp':
      drawStreetlamp(ctx, s, rng);
      break;
    case 'rubble':
      ctx.rotate(p.r ?? 0);
      drawRubble(ctx, s, rng);
      break;
    case 'marsh':
      drawMarsh(ctx, s, rng);
      break;
    case 'reeds':
      ctx.rotate(p.r ?? 0);
      drawReeds(ctx, s, rng);
      break;
    case 'pinecluster':
      drawPineCluster(ctx, s, rng);
      break;
    case 'church':
      drawChurch(ctx, s, rng);
      break;
    case 'dropzone':
      ctx.rotate(p.r ?? 0);
      drawDropzone(ctx, s, rng);
      break;
    case 'barricade':
      ctx.rotate(p.r ?? 0);
      drawBarricade(ctx, s, rng);
      break;
  }
  ctx.restore();
}

/** A sunken bocage lane: two high earth banks with a dark, rutted ditch between them. */
function drawSunkenLane(ctx: Ctx, s: number, rng: Rng): void {
  const half = 64 * s;
  const depth = 13 * s;
  // Contact shadow fills the lane floor.
  ellipse(ctx, 2, 2, half + 8, depth + 5);
  ctx.fillStyle = rgba(INK, 0.45);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-half - 5, -depth);
  ctx.lineTo(half + 5, -depth + rng.range(-1, 1));
  ctx.lineTo(half - 8, depth);
  ctx.lineTo(-half + 8, depth);
  ctx.closePath();
  inkFill(ctx, '#4A4234', 2.2);
  ctx.save();
  ctx.clip();
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = hatch(ctx, INK, 3.4, 1);
  ctx.fillRect(-half, -depth, half * 2, depth * 2);
  ctx.globalAlpha = 1;
  for (const off of [-5, 7]) {
    ctx.beginPath();
    ctx.moveTo(-half + 10, off);
    ctx.lineTo(half - 10, off + rng.range(-1, 1));
    ctx.strokeStyle = rgba('#8A7455', 0.6);
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  ctx.restore();
  // Banks: lit crowns toward the sun, dark faces falling into the lane.
  for (const side of [-1, 1] as const) {
    const baseY = side * depth;
    const topY = side * (depth + 12 * s);
    ctx.beginPath();
    ctx.moveTo(-half - 4, baseY);
    ctx.lineTo(-half + 2, topY);
    ctx.lineTo(half - 2, topY + rng.range(-1.5, 1.5));
    ctx.lineTo(half + 4, baseY);
    ctx.closePath();
    inkFill(ctx, side < 0 ? '#5C513D' : '#6A5D45', 1.8);
    ctx.save();
    ctx.clip();
    ctx.fillStyle = side < 0 ? rgba('#A08A62', 0.55) : rgba(INK, 0.28);
    ctx.fillRect(-half - 6, Math.min(baseY, topY), half * 2 + 12, 6 * s);
    ctx.restore();
    // Hedgerow crowns along the lip.
    let x = -half + 3;
    while (x < half - 2) {
      const rx = rng.range(9, 15) * s;
      const ry = rx * rng.range(0.6, 0.9);
      const pts = organic(x, topY - ry * 0.4, rx, ry, rng, 0.24, 9);
      polyPath(ctx, pts);
      ctx.fillStyle = rng.chance(0.5) ? BOCAGE.pine : BOCAGE.mid;
      ctx.fill();
      ctx.strokeStyle = rgba(INK, 0.65);
      ctx.lineWidth = 1.2;
      ctx.stroke();
      if (rng.chance(0.55)) {
        ctx.beginPath();
        ctx.moveTo(x - rx * 0.4, topY - ry * 0.8);
        ctx.lineTo(x - rx * 0.15, topY - ry * 1.15);
        ctx.strokeStyle = BOCAGE.rim;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      x += rx * 1.15;
    }
  }
  // Scattered stones in the lane.
  for (let i = 0; i < 8; i++) {
    ellipse(ctx, rng.range(-half + 10, half - 10), rng.range(-depth + 4, depth - 4), rng.range(1, 2.8), rng.range(1, 2), rng.range(0, 3));
    ctx.fillStyle = rng.chance(0.5) ? '#8A806B' : '#6B6252';
    ctx.fill();
  }
}

/** A worn cobblestone apron, laid in staggered courses. */
function drawCobbles(ctx: Ctx, s: number, rng: Rng): void {
  const pts = organic(0, 0, 38 * s, 21 * s, rng, 0.18, 11);
  polyPath(ctx, pts);
  ctx.fillStyle = rgba('#8D8777', 0.42);
  ctx.fill();
  ctx.strokeStyle = rgba(INK, 0.25);
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.save();
  polyPath(ctx, pts);
  ctx.clip();
  for (let y = -22 * s; y < 22 * s; y += 4.6 * s) {
    for (let x = -40 * s + (Math.round(y / (4.6 * s)) % 2 ? 3 : 0); x < 40 * s; x += 6.2 * s) {
      if (!rng.chance(0.78)) continue;
      const rx = rng.range(1.7, 2.7) * s;
      ctx.beginPath();
      ctx.ellipse(x + rng.range(-0.8, 0.8), y + rng.range(-0.8, 0.8), rx, rx * 0.7, rng.range(-0.2, 0.2), 0, Math.PI * 2);
      ctx.fillStyle = rng.chance(0.4) ? '#9B9483' : rng.chance(0.5) ? '#837D6F' : '#736E63';
      ctx.fill();
      ctx.strokeStyle = rgba(INK, 0.35);
      ctx.lineWidth = 0.6;
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** A bombed French townhouse: three storeys of stone, a torn roofline and a rubble skirt. */
function drawFacade(ctx: Ctx, s: number, rng: Rng): void {
  const w = 58 * s;
  const h = 104 * s;
  const depth = 15 * s;
  const wall = rng.chance(0.5) ? '#A89C82' : '#9C927C';
  // Long thrown shadow to the lower-right.
  ctx.beginPath();
  ctx.moveTo(-w / 2, 0);
  ctx.lineTo(w / 2 + depth, -4);
  ctx.lineTo(w / 2 + depth + 28 * s, 10 * s);
  ctx.lineTo(-w / 2 + 18 * s, 14 * s);
  ctx.closePath();
  ctx.fillStyle = rgba(INK, 0.24);
  ctx.fill();
  // Side return (depth face), shaded.
  ctx.beginPath();
  ctx.moveTo(w / 2, -h * 0.78);
  ctx.lineTo(w / 2 + depth, -h * 0.68);
  ctx.lineTo(w / 2 + depth, 0);
  ctx.lineTo(w / 2, 0);
  ctx.closePath();
  inkFill(ctx, '#756C5C', 1.8);
  // Front wall with a shattered roofline.
  ctx.beginPath();
  ctx.moveTo(-w / 2, 0);
  ctx.lineTo(-w / 2, -h * 0.86);
  ctx.lineTo(-w * 0.28, -h * 0.94);
  ctx.lineTo(-w * 0.08, -h * 0.76);
  ctx.lineTo(w * 0.06, -h * 0.9);
  ctx.lineTo(w * 0.3, -h * (rng.chance(0.5) ? 0.72 : 0.98));
  ctx.lineTo(w * 0.48, -h * 0.83);
  ctx.lineTo(w / 2, -h * 0.62);
  ctx.lineTo(w / 2, 0);
  ctx.closePath();
  inkFill(ctx, wall, 2.4);
  // Stone courses and soot streaks.
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = rgba('#5F5748', 0.4);
  ctx.lineWidth = 0.8;
  for (let y = -h; y < 0; y += 8.5 * s) {
    ctx.beginPath();
    ctx.moveTo(-w / 2, y);
    ctx.lineTo(w / 2, y + rng.range(-0.6, 0.6));
    ctx.stroke();
    for (let x = -w / 2 + (Math.round(y / (8.5 * s)) % 2 ? 6 : 0); x < w / 2; x += 13 * s) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + 8.5 * s);
      ctx.stroke();
    }
  }
  ctx.fillStyle = rgba('#4A4338', 0.18);
  ctx.fillRect(-w * 0.18, -h, w * 0.34, h);
  // Exposed upper floor: a dark, torn room with beams.
  ctx.beginPath();
  ctx.moveTo(-w * 0.44, -h * 0.56);
  ctx.lineTo(w * 0.02, -h * (rng.chance(0.5) ? 0.62 : 0.48));
  ctx.lineTo(w * 0.12, -h * 0.7);
  ctx.lineTo(-w * 0.34, -h * 0.74);
  ctx.closePath();
  inkFill(ctx, '#3B352D', 1.6);
  ctx.strokeStyle = '#5B4935';
  ctx.lineWidth = 2.2;
  for (let k = 0; k < 3; k++) {
    ctx.beginPath();
    ctx.moveTo(-w * 0.36 + k * w * 0.12, -h * (0.54 + k * 0.035));
    ctx.lineTo(-w * 0.3 + k * w * 0.12, -h * 0.73);
    ctx.stroke();
  }
  ctx.restore();
  // Windows: six bays, some blind, some boarded, glass catching the sky.
  for (let floor = 0; floor < 3; floor++) {
    for (let bay = 0; bay < 2; bay++) {
      const wx = -w * 0.28 + bay * w * 0.34;
      const wy = -h * (0.24 + floor * 0.23);
      const ww = 9 * s;
      const wh = 14 * s;
      if (rng.chance(0.16)) continue;
      ctx.fillStyle = '#2E312E';
      ctx.fillRect(wx - ww / 2, wy - wh, ww, wh);
      ctx.strokeStyle = '#5A5244';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(wx - ww / 2, wy - wh, ww, wh);
      if (rng.chance(0.36)) {
        ctx.strokeStyle = '#7C6547';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(wx - ww / 2, wy - wh);
        ctx.lineTo(wx + ww / 2, wy);
        ctx.stroke();
      } else if (rng.chance(0.45)) {
        ctx.fillStyle = rgba('#A9BCC0', 0.45);
        ctx.beginPath();
        ctx.moveTo(wx - ww / 2 + 1, wy - wh + 1);
        ctx.lineTo(wx + ww / 2 - 1, wy - wh + 1);
        ctx.lineTo(wx - ww / 2 + 2, wy - 2);
        ctx.closePath();
        ctx.fill();
      }
      // Sill and lintel.
      ctx.fillStyle = '#C1B394';
      ctx.fillRect(wx - ww / 2 - 1.5, wy, ww + 3, 2.2);
      ctx.fillRect(wx - ww / 2 - 1.5, wy - wh - 2.2, ww + 3, 1.8);
    }
  }
  // Doorway and rubble skirt.
  ctx.fillStyle = '#332F27';
  ctx.fillRect(-w * 0.16, -22 * s, 12 * s, 22 * s);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(-w * 0.16, -22 * s, 12 * s, 22 * s);
  for (let i = 0; i < 9; i++) {
    const rx = rng.range(-w / 2 - 4, w / 2 + 4);
    const ry = rng.range(-3, 5) * s;
    const pts = organic(rx, ry, rng.range(2.5, 6) * s, rng.range(1.8, 4) * s, rng, 0.3, 7);
    polyPath(ctx, pts);
    inkFill(ctx, rng.chance(0.5) ? '#9D927D' : '#7D7464', 0.9);
  }
  // Roof slab remnant, cocked at the broken edge.
  if (rng.chance(0.65)) {
    ctx.save();
    ctx.translate(w * 0.2, -h * 0.8);
    ctx.rotate(rng.range(-0.28, 0.15));
    ctx.beginPath();
    ctx.rect(-w * 0.2, -4 * s, w * 0.38, 7 * s);
    inkFill(ctx, '#655D50', 1.2);
    ctx.restore();
  }
}

/** Wrought-iron streetlamp with a warm halo; folds naturally into night stages. */
function drawStreetlamp(ctx: Ctx, s: number, rng: Rng): void {
  const h = 72 * s;
  ellipse(ctx, 2, 2, 11 * s, 3.4 * s);
  ctx.fillStyle = rgba(INK, 0.4);
  ctx.fill();
  // Halo behind the lantern.
  const lampX = 8 * s;
  const lampY = -h;
  // Lantern halo in three hard cel rings (no gradient), inked ray ticks.
  for (const [r, a, c] of [[34, 0.12, '#FFC45C'], [21, 0.2, '#FFC45C'], [10, 0.45, '#FFD889']] as const) {
    ctx.beginPath();
    ctx.arc(lampX, lampY, r * s, 0, Math.PI * 2);
    ctx.fillStyle = rgba(c, a);
    ctx.fill();
  }
  ctx.strokeStyle = rgba('#FFD889', 0.55);
  ctx.lineWidth = 1;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(lampX + Math.cos(a) * 13 * s, lampY + Math.sin(a) * 13 * s);
    ctx.lineTo(lampX + Math.cos(a) * 19 * s, lampY + Math.sin(a) * 19 * s);
    ctx.stroke();
  }
  // Base and fluted pole.
  roundRect(ctx, -5 * s, -7 * s, 10 * s, 7 * s, 1.5);
  inkFill(ctx, '#4B4C45', 1.4);
  ctx.beginPath();
  ctx.moveTo(-2.2 * s, -6 * s);
  ctx.lineTo(-1.4 * s, -h + 4 * s);
  ctx.lineTo(1.4 * s, -h + 4 * s);
  ctx.lineTo(2.2 * s, -6 * s);
  ctx.closePath();
  inkFill(ctx, '#3A3C37', 1.8);
  ctx.strokeStyle = rgba('#8E9184', 0.6);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-0.7 * s, -8 * s);
  ctx.lineTo(-0.9 * s, -h + 6 * s);
  ctx.stroke();
  // Scrolled arm.
  ctx.beginPath();
  ctx.moveTo(0, -h + 6 * s);
  ctx.quadraticCurveTo(5 * s, -h - 1 * s, lampX, lampY + 5 * s);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.4;
  ctx.stroke();
  ctx.strokeStyle = '#3A3C37';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  // Lantern.
  ctx.beginPath();
  ctx.moveTo(lampX - 5 * s, lampY + 5 * s);
  ctx.lineTo(lampX - 3.4 * s, lampY + 13 * s);
  ctx.lineTo(lampX + 3.4 * s, lampY + 13 * s);
  ctx.lineTo(lampX + 5 * s, lampY + 5 * s);
  ctx.closePath();
  inkFill(ctx, '#FFE3A0', 1.6);
  ctx.fillStyle = rgba('#FFF4C9', 0.8);
  ctx.fillRect(lampX - 2.2 * s, lampY + 6 * s, 4.4 * s, 5 * s);
  ctx.beginPath();
  ctx.moveTo(lampX - 6 * s, lampY + 4 * s);
  ctx.lineTo(lampX + 6 * s, lampY + 4 * s);
  ctx.lineTo(lampX + 3 * s, lampY + 1 * s);
  ctx.closePath();
  inkFill(ctx, '#3A3C37', 1.2);
  // A moth or two, inked.
  if (rng.chance(0.5)) {
    ctx.fillStyle = INK;
    ctx.fillRect(lampX + rng.range(-7, 7) * s, lampY + rng.range(4, 12) * s, 1.2, 1.2);
  }
}

/** Shell rubble: broken masonry, dust and twisted rebar. */
function drawRubble(ctx: Ctx, s: number, rng: Rng): void {
  ellipse(ctx, 1, 3, 25 * s, 8 * s);
  ctx.fillStyle = rgba('#B4A98E', 0.2);
  ctx.fill();
  for (let i = 0; i < 13; i++) {
    const x = rng.range(-23, 23) * s;
    const y = rng.range(-7, 6) * s;
    const pts = organic(x, y, rng.range(2.5, 7) * s, rng.range(1.5, 4.4) * s, rng, 0.34, 7);
    polyPath(ctx, pts);
    inkFill(ctx, rng.chance(0.35) ? '#B0A48A' : rng.chance(0.5) ? '#8B8271' : '#6E685C', 1);
  }
  ctx.strokeStyle = '#4C4235';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 3; i++) {
    const x = rng.range(-16, 16) * s;
    const y = rng.range(-2, 4) * s;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + rng.range(-8, 8) * s, y - rng.range(8, 15) * s, x + rng.range(-13, 13) * s, y - rng.range(14, 21) * s);
    ctx.stroke();
  }
  // Dust flecks.
  for (let i = 0; i < 8; i++) {
    circle(ctx, rng.range(-26, 26) * s, rng.range(-10, 8) * s, rng.range(0.6, 1.6));
    ctx.fillStyle = rgba('#C6BCA4', 0.35);
    ctx.fill();
  }
}

/** A flooded marsh pool with a reedy fringe. */
function drawMarsh(ctx: Ctx, s: number, rng: Rng): void {
  const pts = organic(0, 0, 34 * s, 18 * s, rng, 0.2, 13);
  polyPath(ctx, pts);
  ctx.fillStyle = '#536B62';
  ctx.fill();
  ctx.strokeStyle = rgba(INK, 0.6);
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.save();
  polyPath(ctx, pts);
  ctx.clip();
  ctx.fillStyle = rgba('#8FAEA2', 0.15);
  ctx.beginPath();
  ctx.ellipse(-8 * s, -5 * s, 20 * s, 7 * s, -0.2, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 5; i++) {
    const y = rng.range(-15, 14) * s;
    ctx.beginPath();
    ctx.moveTo(-24 * s, y);
    ctx.quadraticCurveTo(0, y + rng.range(-2, 2) * s, 25 * s, y + rng.range(-2, 2) * s);
    ctx.strokeStyle = rgba('#B7CEC2', 0.35);
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
  ctx.restore();
  drawReeds(ctx, s * 0.85, rng);
}

/** Cattail reeds, a darker clump against marsh water. */
function drawReeds(ctx: Ctx, s: number, rng: Rng): void {
  for (let i = 0; i < 9; i++) {
    const x = rng.range(-15, 15) * s;
    const h = rng.range(16, 34) * s;
    const lean = rng.range(-5, 5) * s;
    ctx.beginPath();
    ctx.moveTo(x, 3);
    ctx.quadraticCurveTo(x + lean * 0.4, -h * 0.6, x + lean, -h);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.1;
    ctx.stroke();
    ctx.strokeStyle = rng.chance(0.5) ? '#6F7A4A' : '#8A8A55';
    ctx.lineWidth = 1;
    ctx.stroke();
    if (rng.chance(0.55)) {
      roundRect(ctx, x + lean - 1.4 * s, -h - 4 * s, 2.8 * s, 7 * s, 1.2);
      inkFill(ctx, '#5A4533', 0.8);
    }
  }
}

/** A tight stand of three pines, used to mass the Hurtgen forest. */
function drawPineCluster(ctx: Ctx, s: number, rng: Rng): void {
  const offsets = [
    { x: -13 * s, y: 1 * s, k: 0.8 },
    { x: 12 * s, y: 2 * s, k: 0.72 },
    { x: 1 * s, y: -3 * s, k: 1.04 },
  ];
  for (const o of offsets) {
    ctx.save();
    ctx.translate(o.x, o.y);
    drawPine(ctx, s * o.k, rng);
    ctx.restore();
  }
}

/** A ruined Norman church: square tower, broken nave roof and a stone cross. */
function drawChurch(ctx: Ctx, s: number, rng: Rng): void {
  const naveW = 48 * s;
  const naveH = 58 * s;
  const towerW = 24 * s;
  const towerH = 96 * s;
  // Long thrown shadow and rubble skirt.
  ctx.beginPath();
  ctx.moveTo(-naveW / 2, 0);
  ctx.lineTo(naveW / 2 + 14 * s, 0);
  ctx.lineTo(naveW / 2 + 42 * s, 12 * s);
  ctx.lineTo(-naveW / 2 + 22 * s, 13 * s);
  ctx.closePath();
  ctx.fillStyle = rgba(INK, 0.25);
  ctx.fill();
  // Nave with a torn gable.
  ctx.beginPath();
  ctx.moveTo(-naveW / 2, 0);
  ctx.lineTo(-naveW / 2, -naveH * 0.78);
  ctx.lineTo(-naveW * 0.2, -naveH);
  ctx.lineTo(0, -naveH * 0.86);
  ctx.lineTo(naveW * 0.18, -naveH * 0.98);
  ctx.lineTo(naveW / 2, -naveH * 0.72);
  ctx.lineTo(naveW / 2, 0);
  ctx.closePath();
  inkFill(ctx, '#A79C83', 2.4);
  ctx.save();
  ctx.clip();
  ctx.fillStyle = rgba('#5A5347', 0.22);
  ctx.fillRect(4 * s, -naveH, naveW, naveH);
  ctx.strokeStyle = rgba('#655C4C', 0.38);
  ctx.lineWidth = 0.8;
  for (let y = -naveH; y < 0; y += 7.5 * s) {
    ctx.beginPath();
    ctx.moveTo(-naveW / 2, y);
    ctx.lineTo(naveW / 2, y);
    ctx.stroke();
  }
  ctx.restore();
  // Exposed roof beams at the broken edge.
  ctx.strokeStyle = '#5A4632';
  ctx.lineWidth = 2 * s;
  for (let k = 0; k < 3; k++) {
    ctx.beginPath();
    ctx.moveTo(-naveW * 0.16 + k * 8 * s, -naveH * 0.85);
    ctx.lineTo(-naveW * 0.05 + k * 8 * s, -naveH * 1.08);
    ctx.stroke();
  }
  // Tower: lit face, shaded return, belfry and broken spire.
  ctx.beginPath();
  ctx.rect(-towerW / 2 - 4 * s, -towerH, towerW, towerH);
  inkFill(ctx, '#B7AB8F', 2);
  ctx.beginPath();
  ctx.moveTo(towerW / 2 - 4 * s, -towerH + 3 * s);
  ctx.lineTo(towerW / 2 + 10 * s, -towerH + 10 * s);
  ctx.lineTo(towerW / 2 + 10 * s, -5 * s);
  ctx.lineTo(towerW / 2 - 4 * s, 0);
  ctx.closePath();
  inkFill(ctx, '#8E836E', 1.6);
  ctx.beginPath();
  ctx.moveTo(-towerW / 2 - 5 * s, -towerH);
  ctx.lineTo(-towerW / 2 + 2 * s, -towerH - 22 * s);
  ctx.lineTo(towerW / 2 + 2 * s, -towerH - 14 * s);
  ctx.lineTo(towerW / 2 + 7 * s, -towerH - 2 * s);
  ctx.closePath();
  inkFill(ctx, '#6C6456', 1.8);
  // Belfry arches and clock face.
  for (const bx of [-6 * s, 6 * s]) {
    ctx.beginPath();
    ctx.moveTo(bx - 3 * s, -towerH + 18 * s);
    ctx.lineTo(bx - 3 * s, -towerH + 8 * s);
    ctx.arc(bx, -towerH + 8 * s, 3 * s, Math.PI, 0);
    ctx.lineTo(bx + 3 * s, -towerH + 18 * s);
    ctx.closePath();
    inkFill(ctx, '#2E312E', 1);
  }
  circle(ctx, 1 * s, -towerH + 37 * s, 5 * s);
  ctx.fillStyle = '#D8CDB1';
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(1 * s, -towerH + 37 * s);
  ctx.lineTo(1 * s, -towerH + 34 * s);
  ctx.moveTo(1 * s, -towerH + 37 * s);
  ctx.lineTo(3.4 * s, -towerH + 37 * s);
  ctx.stroke();
  // Cross, slightly bent.
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.2 * s;
  ctx.beginPath();
  ctx.moveTo(1 * s, -towerH - 14 * s);
  ctx.lineTo(1 * s, -towerH - 29 * s);
  ctx.moveTo(-4 * s, -towerH - 24 * s);
  ctx.lineTo(6 * s, -towerH - 23 * s);
  ctx.stroke();
  // Arched door and windows with warm glass.
  ctx.beginPath();
  ctx.moveTo(-6 * s, 0);
  ctx.lineTo(-6 * s, -13 * s);
  ctx.arc(0, -13 * s, 6 * s, Math.PI, 0);
  ctx.lineTo(6 * s, 0);
  ctx.closePath();
  inkFill(ctx, '#3A3128', 1.2);
  for (const wx of [-naveW * 0.28, naveW * 0.26]) {
    roundRect(ctx, wx - 3 * s, -naveH * 0.55, 6 * s, 13 * s, 3 * s);
    inkFill(ctx, '#43545A', 1);
  }
  // Rubble around the nave.
  for (let i = 0; i < 6; i++) {
    const pts = organic(rng.range(-naveW / 2, naveW / 2), rng.range(0, 5) * s, rng.range(2, 4) * s, rng.range(1.4, 3) * s, rng, 0.3, 6);
    polyPath(ctx, pts);
    inkFill(ctx, '#8B8170', 0.8);
  }
}

/** A marked drop zone: collapsed silk, pathfinder sticks and supply crates. */
function drawDropzone(ctx: Ctx, s: number, rng: Rng): void {
  ellipse(ctx, 0, 2, 34 * s, 15 * s);
  ctx.fillStyle = rgba('#C7D0B0', 0.12);
  ctx.fill();
  // Chalk arcs and a landing arrow on the grass.
  ctx.strokeStyle = rgba('#E6DEC8', 0.55);
  ctx.lineWidth = 1.3;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.ellipse(0, 0, 31 * s, 14 * s, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(-12 * s, 2 * s);
  ctx.lineTo(5 * s, 2 * s);
  ctx.lineTo(1 * s, -2 * s);
  ctx.moveTo(5 * s, 2 * s);
  ctx.lineTo(1 * s, 6 * s);
  ctx.stroke();
  // Collapsed canopy: panels of olive silk pulled over the grass.
  ctx.beginPath();
  ctx.ellipse(-10 * s, -1 * s, 17 * s, 9 * s, -0.2, Math.PI * 0.05, Math.PI * 1.65);
  ctx.closePath();
  inkFill(ctx, '#8D966E', 1.5);
  ctx.save();
  ctx.clip();
  for (let k = 0; k < 5; k++) {
    ctx.beginPath();
    ctx.moveTo(-27 * s + k * 6 * s, -9 * s);
    ctx.lineTo(-8 * s + k * 2 * s, 7 * s);
    ctx.strokeStyle = rgba('#4F5942', 0.7);
    ctx.lineWidth = 0.9;
    ctx.stroke();
  }
  ctx.restore();
  // Cords and harness.
  ctx.strokeStyle = rgba('#D9D2BA', 0.8);
  ctx.lineWidth = 0.9;
  for (let k = 0; k < 4; k++) {
    ctx.beginPath();
    ctx.moveTo(-16 * s + k * 3 * s, -4 * s);
    ctx.quadraticCurveTo(4 * s, rng.range(-2, 4) * s, 12 * s, 6 * s);
    ctx.stroke();
  }
  ctx.fillStyle = '#3C3529';
  ctx.fillRect(9 * s, 5 * s, 6 * s, 4 * s);
  ctx.strokeStyle = INK;
  ctx.strokeRect(9 * s, 5 * s, 6 * s, 4 * s);
  // Pathfinder sticks with amber lamps.
  for (const [sx, sy] of [[-26, 6], [25, -4]] as const) {
    ctx.beginPath();
    ctx.moveTo(sx * s, sy * s);
    ctx.lineTo(sx * s, (sy - 18) * s);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    circle(ctx, sx * s, (sy - 19) * s, 2 * s);
    ctx.fillStyle = '#FFC45C';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
  // Supply crate.
  ctx.save();
  ctx.translate(21 * s, 8 * s);
  ctx.rotate(-0.15);
  ctx.fillStyle = '#6C573C';
  ctx.fillRect(-5 * s, -5 * s, 10 * s, 7 * s);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.2;
  ctx.strokeRect(-5 * s, -5 * s, 10 * s, 7 * s);
  ctx.beginPath();
  ctx.moveTo(-5 * s, -2 * s);
  ctx.lineTo(5 * s, -2 * s);
  ctx.stroke();
  ctx.restore();
}

/** A street barricade of paving stones, sandbags and timber. */
function drawBarricade(ctx: Ctx, s: number, rng: Rng): void {
  ellipse(ctx, 0, 4, 28 * s, 6 * s);
  ctx.fillStyle = rgba(INK, 0.35);
  ctx.fill();
  // Timber beams behind the pile.
  for (let i = 0; i < 3; i++) {
    ctx.save();
    ctx.translate(rng.range(-8, 8) * s, -i * 4 * s);
    ctx.rotate(rng.range(-0.2, 0.2));
    ctx.fillStyle = '#6B5238';
    ctx.fillRect(-21 * s, -2.4 * s, 42 * s, 4.4 * s);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1;
    ctx.strokeRect(-21 * s, -2.4 * s, 42 * s, 4.4 * s);
    ctx.restore();
  }
  // Paving stones and sandbags, stacked into a low wall.
  for (let i = 0; i < 14; i++) {
    const x = rng.range(-22, 22) * s;
    const y = rng.range(-8, 2) * s;
    const pts = organic(x, y, rng.range(3, 6) * s, rng.range(1.6, 3.2) * s, rng, 0.28, 6);
    polyPath(ctx, pts);
    inkFill(ctx, i % 3 === 0 ? '#B0A48A' : i % 3 === 1 ? '#8B8271' : '#6F685A', 0.9);
  }
  for (let i = 0; i < 4; i++) {
    roundRect(ctx, -18 * s + i * 9 * s, -10 * s, 10 * s, 5 * s, 2.5 * s);
    inkFill(ctx, '#B7A47D', 0.9);
  }
  // A defiant rag on a rifle barrel.
  ctx.beginPath();
  ctx.moveTo(15 * s, -4 * s);
  ctx.lineTo(23 * s, -26 * s);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(23 * s, -26 * s);
  ctx.lineTo(16 * s, -23 * s);
  ctx.lineTo(20 * s, -20 * s);
  ctx.closePath();
  inkFill(ctx, '#C83228', 0.7);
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

/**
 * A crisp, brick-like burlap sandbag: a pillowed rectangle with a sunlit top
 * face, shaded lower band, stitched seam and tied ear. Laid in brick courses.
 */
export function drawSandbag(ctx: Ctx, x: number, y: number, w: number, h: number, fill: string = BURLAP.base): void {
  const base = fill === PALETTE.sand ? '#958468' : fill === PALETTE.parchmentDark || fill === PALETTE.parchment ? BURLAP.base : fill;
  const x0 = x - w / 2;
  const y0 = y - h / 2;
  roundRect(ctx, x0, y0, w, h, Math.min(2.2, h * 0.28));
  ctx.fillStyle = base;
  ctx.fill();
  ctx.save();
  ctx.clip();
  // Sunlit top face.
  ctx.fillStyle = BURLAP.top;
  ctx.fillRect(x0, y0, w, h * 0.34);
  // Shaded lower band (the bag sags and turns away from the light).
  ctx.fillStyle = BURLAP.shade;
  ctx.fillRect(x0, y0 + h * 0.72, w, h * 0.3);
  ctx.fillRect(x0 + w * 0.88, y0, w * 0.14, h);
  ctx.restore();
  // Edge between top face and front face.
  ctx.beginPath();
  ctx.moveTo(x0 + 1.2, y0 + h * 0.34);
  ctx.lineTo(x0 + w - 1.2, y0 + h * 0.34);
  inkStroke(ctx, 0.7, rgba(INK, 0.45));
  roundRect(ctx, x0, y0, w, h, Math.min(2.2, h * 0.28));
  inkStroke(ctx, 1.4);
  // Tied ear + stitched seam.
  ctx.beginPath();
  ctx.moveTo(x0 + w * 0.84, y0 + h * 0.36);
  ctx.lineTo(x0 + w * 0.84, y0 + h - 1);
  inkStroke(ctx, 0.9);
  ctx.setLineDash([1.2, 1.6]);
  ctx.beginPath();
  ctx.moveTo(x0 + w * 0.12, y0 + h * 0.58);
  ctx.lineTo(x0 + w * 0.7, y0 + h * 0.58);
  inkStroke(ctx, 0.6, rgba(INK, 0.4));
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
      const x = (i - (n - 1) / 2) * bw;
      const y = -row * bh * 0.82;
      drawSandbag(ctx, x, y, bw - 0.6, bh, rng.chance(0.3) ? PALETTE.sand : BURLAP.base);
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

// ── Relief: geometry helpers ────────────────────────────────────────────────

/** Catmull-Rom resample of a control polyline into points ~`step` apart. */
function catmull(ctrl: Vec2[], step: number): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < ctrl.length - 1; i++) {
    const p0 = ctrl[Math.max(0, i - 1)];
    const p1 = ctrl[i];
    const p2 = ctrl[i + 1];
    const p3 = ctrl[Math.min(ctrl.length - 1, i + 2)];
    const n = Math.max(2, Math.ceil(Math.hypot(p2.x - p1.x, p2.y - p1.y) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), y: f(p0.y, p1.y, p2.y, p3.y) });
    }
  }
  out.push(ctrl[ctrl.length - 1]);
  return out;
}

function distToPoly(p: Vec2, pts: Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
    const d = Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
    if (d < best) best = d;
  }
  return best;
}

const smooth01 = (x: number) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

/** Clip to dry land (everything inland of the coastline) for coast stages. */
function clipLand(ctx: Ctx, stage: StageDef): void {
  if (stage.theme !== 'coast') return;
  ctx.beginPath();
  ctx.moveTo(BLEED.x - 10, BLEED.y + BLEED.h + 10);
  ctx.lineTo(BLEED.x - 10, BLEED.y - 10);
  ctx.lineTo(BLEED.x + BLEED.w + 10, BLEED.y - 10);
  const c = COASTLINE;
  ctx.lineTo(BLEED.x + BLEED.w + 10, c[c.length - 1].y);
  for (let i = c.length - 1; i >= 0; i--) ctx.lineTo(c[i].x, c[i].y);
  ctx.lineTo(c[0].x, BLEED.y + BLEED.h + 10);
  ctx.closePath();
  ctx.clip();
}

function riverLines(stage: StageDef): { pts: Vec2[]; w: number }[] {
  return (stage.relief?.rivers ?? []).map((r) => ({ pts: catmull(r.pts, 6), w: r.w }));
}

// ── Bluffs: hand-inked escarpments separating high ground from the low road ─

const ROCK = '#8C7D64';

function drawBluffs(ctx: Ctx, stage: StageDef, paths: PathSpline[], rng: Rng): void {
  const lines = stage.relief?.bluffs;
  if (!lines?.length) return;
  const rivers = riverLines(stage);
  ctx.save();
  clipLand(ctx, stage);
  for (const ctrl of lines) {
    const pts = catmull(ctrl, 5);
    // Height fades to nothing where a road climbs through a draw or a stream cuts a gully.
    const f = pts.map((p) => {
      let clear = Infinity;
      for (const pp of paths) clear = Math.min(clear, pp.nearest(p).dist - (stage.roadWidth + 10));
      for (const r of rivers) clear = Math.min(clear, distToPoly(p, r.pts) - (r.w / 2 + 10));
      for (const pad of stage.pads) clear = Math.min(clear, Math.hypot(pad.x - p.x, pad.y - p.y) - 56);
      // A crisp notch rather than a blurry fade where the road cuts through.
      return smooth01(clear / 17);
    });
    const H = 30;
    const bottom = pts.map((p, i) => ({ x: p.x, y: p.y + H * f[i] + hn(p.x, p.y, 41) * 2.2 * f[i] }));

    // 1. High ground: a sunlit terrace wash above the edge.
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    pts.forEach((p) => ctx.lineTo(p.x, p.y));
    ctx.lineTo(pts[pts.length - 1].x, BLEED.y - 10);
    ctx.lineTo(pts[0].x, BLEED.y - 10);
    ctx.closePath();
    ctx.fillStyle = rgba('#F1E6C2', 0.07);
    ctx.fill();
    // 2. Shadow pooled at the cliff foot on the low ground.
    for (let i = 0; i < pts.length - 1; i++) {
      if (f[i] < 0.05 && f[i + 1] < 0.05) continue;
      const a = bottom[i];
      const b = bottom[i + 1];
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(b.x + 6, b.y + 16 * f[i + 1]);
      ctx.lineTo(a.x + 6, a.y + 16 * f[i]);
      ctx.closePath();
      ctx.fillStyle = rgba('#141413', 0.22);
      ctx.fill();
    }
    // 3. Cliff faces, toned by which way each facet looks (sun upper-left).
    for (let i = 0; i < pts.length - 1; i++) {
      if (f[i] < 0.03 && f[i + 1] < 0.03) continue;
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const l = Math.hypot(dx, dy) || 1;
      // Outward normal of the face on the low (south) side.
      let nx = -dy / l;
      let ny = dx / l;
      if (ny < 0) {
        nx = -nx;
        ny = -ny;
      }
      const lit = -(nx * 0.75 + ny * 0.2);
      const facet = hn(a.x, a.y, 43) * 0.06;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(bottom[i + 1].x, bottom[i + 1].y);
      ctx.lineTo(bottom[i].x, bottom[i].y);
      ctx.closePath();
      ctx.fillStyle = shade(ROCK, lit * 0.3 - 0.08 + facet);
      ctx.fill();
      if (lit < -0.05) {
        ctx.save();
        ctx.clip();
        ctx.globalAlpha = 0.3;
        ctx.fillStyle = hatch(ctx, INK, 3, 0.9);
        ctx.fillRect(Math.min(a.x, b.x) - 2, a.y - 4, Math.abs(dx) + 4, H + 12);
        ctx.restore();
      }
    }
    // 4. Rock facets: cracks running down the face and two strata lines.
    ctx.lineCap = 'round';
    for (let i = 2; i < pts.length - 2; i += 3) {
      if (f[i] < 0.25) continue;
      const p = pts[i];
      const h = (bottom[i].y - p.y) * rng.range(0.5, 0.95);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y + 1.5);
      ctx.lineTo(p.x + rng.range(-3, 3), p.y + h * 0.5);
      ctx.lineTo(p.x + rng.range(-2, 4), p.y + h);
      inkStroke(ctx, rng.range(0.8, 1.4), rgba(INK, 0.75));
    }
    for (const k of [0.38, 0.7]) {
      ctx.beginPath();
      let on = false;
      for (let i = 0; i < pts.length; i++) {
        if (f[i] < 0.3) {
          on = false;
          continue;
        }
        const y = pts[i].y + (bottom[i].y - pts[i].y) * k + hn(pts[i].x, k, 44) * 1.2;
        if (on) ctx.lineTo(pts[i].x, y);
        else ctx.moveTo(pts[i].x, y);
        on = true;
      }
      ctx.setLineDash([14, 6, 5, 7]);
      inkStroke(ctx, 0.9, rgba(INK, 0.4));
      ctx.setLineDash([]);
    }
    // 5. Ink: foot line and the bolder lip, only where the cliff stands.
    const runs = (draw: (i: number, first: boolean) => void) => {
      let first = true;
      for (let i = 0; i < pts.length; i++) {
        if (f[i] < 0.04) {
          first = true;
          continue;
        }
        draw(i, first);
        first = false;
      }
    };
    ctx.beginPath();
    runs((i, first) => (first ? ctx.moveTo(bottom[i].x, bottom[i].y) : ctx.lineTo(bottom[i].x, bottom[i].y)));
    inkStroke(ctx, 1.6);
    ctx.beginPath();
    runs((i, first) => (first ? ctx.moveTo(pts[i].x, pts[i].y) : ctx.lineTo(pts[i].x, pts[i].y)));
    inkStroke(ctx, 2.6);
    // 6. Grassy lip curling over the edge, with tufts hanging down the face.
    ctx.beginPath();
    runs((i, first) => (first ? ctx.moveTo(pts[i].x, pts[i].y - 1.6) : ctx.lineTo(pts[i].x, pts[i].y - 1.6)));
    inkStroke(ctx, 2.4, '#6E7D4C');
    for (let i = 0; i < pts.length; i += 2) {
      if (f[i] < 0.3 || !rng.chance(0.55)) continue;
      const p = pts[i];
      ctx.beginPath();
      for (let b = 0; b < 3; b++) {
        ctx.moveTo(p.x + b * 1.6 - 1.6, p.y - 1);
        ctx.lineTo(p.x + b * 1.6 - 1.6 + rng.range(-1.5, 1.5), p.y + rng.range(3, 6.5));
      }
      inkStroke(ctx, 1.1, '#4E5C36');
    }
    // 7. Boulders tumbled to the foot.
    for (let i = 3; i < pts.length - 3; i += 5) {
      if (f[i] < 0.5 || !rng.chance(0.4)) continue;
      const bx = bottom[i].x + rng.range(-4, 8);
      const by = bottom[i].y + rng.range(3, 9);
      const r = rng.range(2.5, 5);
      ellipse(ctx, bx + 2, by + 1.5, r * 1.1, r * 0.5);
      ctx.fillStyle = 'rgba(20, 20, 19, 0.35)';
      ctx.fill();
      ellipse(ctx, bx, by, r, r * 0.72);
      inkFill(ctx, shade(ROCK, 0.05), 1.2);
      ellipse(ctx, bx - r * 0.3, by - r * 0.3, r * 0.4, r * 0.22);
      ctx.fillStyle = rgba('#F1E6C2', 0.4);
      ctx.fill();
    }
    // 8. Road breaches read as a terraced cut: timber-cribbed retaining walls
    //    stepped down each jamb, with gravel spill caught at the foot.
    for (let i = 0; i < pts.length - 1; i++) {
      const breach = (f[i] > 0.5) !== (f[i + 1] > 0.5);
      if (!breach) continue;
      const edge = f[i] > 0.5 ? pts[i] : pts[i + 1];
      const foot = f[i] > 0.5 ? bottom[i] : bottom[i + 1];
      const drop = foot.y - edge.y;
      if (drop < 5) continue;
      const courses = Math.max(2, Math.ceil(drop / 7));
      for (let k = 0; k < courses; k++) {
        const ry = edge.y + (drop * (k + 0.6)) / courses;
        roundRect(ctx, edge.x - 8, ry - 1.5, 16, 3.6, 1.2);
        inkFill(ctx, k % 2 ? '#6B4E32' : '#7C5B3B', 1.2);
        circle(ctx, edge.x - 8, ry + 0.2, 1.2);
        ctx.fillStyle = rgba('#C8A972', 0.7);
        ctx.fill();
        // Staggered crib ties running back into the bank.
        ctx.beginPath();
        ctx.moveTo(edge.x + 7, ry);
        ctx.lineTo(edge.x + 13, ry + 1.4);
        ctx.strokeStyle = rgba('#3E2C1B', 0.6);
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(edge.x - 7, foot.y - 1);
      ctx.lineTo(edge.x + 10, foot.y + 1.4);
      ctx.strokeStyle = rgba('#B7A98C', 0.55);
      ctx.lineWidth = 2.6;
      ctx.stroke();
    }
  }
  ctx.restore();
}

// ── Rivers & bridges ────────────────────────────────────────────────────────

const WATER = '#4F6E74';

function drawRivers(ctx: Ctx, stage: StageDef, rng: Rng): void {
  const rivers = riverLines(stage);
  if (!rivers.length) return;
  ctx.save();
  clipLand(ctx, stage);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const r of rivers) {
    const P = r.pts;
    // Muddy banks, ink edge, water.
    strokePath(ctx, P);
    inkStroke(ctx, r.w + 22, rgba('#4A3B2C', 0.55));
    strokePath(ctx, P);
    inkStroke(ctx, r.w + 12, '#5E4C38');
    strokePath(ctx, P);
    inkStroke(ctx, r.w + 5);
    strokePath(ctx, P);
    inkStroke(ctx, r.w, WATER);
    // Cel bands: shaded under the near bank, sky-lit toward the far one.
    strokePath(ctx, P, r.w * 0.28);
    inkStroke(ctx, r.w * 0.28, rgba('#23383D', 0.45));
    strokePath(ctx, P, -r.w * 0.2);
    inkStroke(ctx, r.w * 0.3, rgba('#9DBDBA', 0.5));
    // Ripples: short parallel strokes and downstream chevrons.
    for (let i = 2; i < P.length - 2; i += 2) {
      if (!rng.chance(0.6)) continue;
      const a = P[i];
      const b = P[i + 1];
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const off = rng.range(-r.w * 0.3, r.w * 0.3);
      const x = a.x - Math.sin(ang) * off;
      const y = a.y + Math.cos(ang) * off;
      const l = rng.range(3, 7);
      ctx.beginPath();
      if (rng.chance(0.7)) {
        ctx.moveTo(x - Math.cos(ang) * l, y - Math.sin(ang) * l);
        ctx.quadraticCurveTo(x - Math.sin(ang) * 1.5, y + Math.cos(ang) * 1.5, x + Math.cos(ang) * l, y + Math.sin(ang) * l);
      } else {
        const px = -Math.sin(ang) * 3;
        const py = Math.cos(ang) * 3;
        ctx.moveTo(x + px - Math.cos(ang) * 3, y + py - Math.sin(ang) * 3);
        ctx.lineTo(x, y);
        ctx.lineTo(x - px - Math.cos(ang) * 3, y - py - Math.sin(ang) * 3);
      }
      inkStroke(ctx, 1.1, rgba('#E8E2CC', 0.7));
    }
    // Reeds and bank stones.
    for (let i = 1; i < P.length - 1; i++) {
      if (!rng.chance(0.35)) continue;
      const a = P[i];
      const b = P[i + 1];
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const side = rng.chance(0.5) ? 1 : -1;
      const off = side * (r.w / 2 + rng.range(3, 8));
      const x = a.x - Math.sin(ang) * off;
      const y = a.y + Math.cos(ang) * off;
      if (rng.chance(0.65)) {
        ctx.beginPath();
        for (let k = 0; k < 4; k++) {
          ctx.moveTo(x + k * 1.6 - 2.4, y + 1);
          ctx.lineTo(x + k * 1.6 - 2.4 + rng.range(-2, 2), y - rng.range(5, 10));
        }
        inkStroke(ctx, 2.2);
        inkStroke(ctx, 1, '#6E7D4C');
        if (rng.chance(0.5)) {
          ellipse(ctx, x + 1, y - 9, 0.9, 2.2);
          inkFill(ctx, '#5A4030', 0.6);
        }
      } else {
        const rr = rng.range(1.8, 3.4);
        ellipse(ctx, x, y, rr, rr * 0.7);
        inkFill(ctx, '#8A8472', 0.9);
      }
    }
  }
  ctx.restore();
}

/** Bridge family for a map: explicit data first, then a biome fallback. */
function bridgeKind(stage: StageDef): CrossingKind {
  if (stage.crossing) return stage.crossing;
  switch (stage.theme) {
    case 'marsh':
      return 'pontoon';
    case 'river':
      return 'steel';
    case 'forest':
      return 'timber';
    case 'town':
    case 'night':
      return 'stone';
    default:
      return 'timber';
  }
}

/** A bespoke crossing wherever a road crosses a stream, sized from the lane. */
function drawBridges(ctx: Ctx, stage: StageDef, paths: PathSpline[]): void {
  const rivers = riverLines(stage);
  if (!rivers.length) return;
  const kind = bridgeKind(stage);
  const done: Vec2[] = [];
  for (const r of rivers) {
    for (const p of paths) {
      let start = -1;
      for (let d = 0; d <= p.length; d += 2) {
        const s = p.sample(Math.min(d, p.length));
        const wet = distToPoly(s, r.pts) < r.w / 2 + 10;
        if (wet && start < 0) start = d;
        if ((!wet || d >= p.length) && start >= 0) {
          const mid = p.sample((start + d) / 2);
          if (!done.some((q) => Math.hypot(q.x - mid.x, q.y - mid.y) < 24)) {
            done.push(mid);
            drawBridge(ctx, mid.x, mid.y, mid.angle, d - start + 24, stage.roadWidth * 2 + 10, kind);
          }
          start = -1;
        }
      }
    }
  }
}

function drawBridge(ctx: Ctx, x: number, y: number, ang: number, len: number, W: number, kind: CrossingKind): void {
  ctx.save();
  ctx.translate(x, y);
  // Shadow on the water, thrown down-right.
  ctx.save();
  ctx.translate(4, 9);
  ctx.rotate(ang);
  ctx.fillStyle = rgba('#141413', 0.4);
  ctx.fillRect(-len / 2, -W / 2, len, W);
  ctx.restore();
  ctx.rotate(ang);
  // The camera is low and south-facing: the side of the bridge that lies
  // toward screen-bottom carries the visible masonry/trestle face.
  const near = Math.cos(ang) >= 0 ? 1 : -1;
  const far = -near;
  // Bank seats: cut stone, poured concrete or driven timber piles by family.
  const seatA = kind === 'stone' ? '#8E897B' : kind === 'steel' ? '#8B8A80' : '#7A5A3A';
  const seatB = kind === 'stone' ? '#9E998A' : kind === 'steel' ? '#9C9A8D' : '#8C6A44';
  for (const ex of [-len / 2 - 4, len / 2 - 6]) {
    for (let k = 0; k < 4; k++) {
      roundRect(ctx, ex, -W / 2 - 4 + k * ((W + 8) / 4), 10, (W + 8) / 4 - 0.8, 1.5);
      inkFill(ctx, k % 2 ? seatA : seatB, 1.2);
    }
  }
  if (kind === 'stone') {
    drawStoneBridgeDeck(ctx, len, W, near);
    ctx.restore();
    drawStoneBridgeRail(ctx, x, y, ang, len, W, near);
    return;
  }
  if (kind === 'steel') {
    drawSteelBridgeDeck(ctx, len, W);
    ctx.restore();
    drawSteelBridgeGirders(ctx, x, y, ang, len, W, near);
    return;
  }
  if (kind === 'pontoon') {
    drawPontoonDeck(ctx, len, W);
    ctx.restore();
    drawPontoonFittings(ctx, x, y, ang, len, W, near);
    return;
  }
  // Deck planks.
  ctx.beginPath();
  ctx.rect(-len / 2 + 3, -W / 2, len - 6, W);
  inkFill(ctx, '#7A5A3A', 2.2);
  ctx.save();
  ctx.clip();
  for (let px = -len / 2 + 3, i = 0; px < len / 2; px += 4.2, i++) {
    ctx.fillStyle = i % 3 === 0 ? '#8C6A44' : i % 3 === 1 ? '#6E5034' : '#7A5A3A';
    ctx.fillRect(px, -W / 2, 3.6, W);
  }
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = PALETTE.mudDark;
  ctx.fillRect(-len / 2, -11, len, 3);
  ctx.fillRect(-len / 2, 8, len, 3);
  ctx.globalAlpha = 1;
  ctx.restore();
  // Near trestle face: a deep timber skirt with driven piles and cross-braces.
  const edge = near * (W / 2 - 1);
  const outer = near * (W / 2 + 27);
  const skirtTop = Math.min(edge, outer);
  ctx.beginPath();
  ctx.rect(-len / 2 + 4, skirtTop, len - 8, 28);
  inkFill(ctx, '#65462E', 2);
  // Sunlit cap under the deck lip and a deep shadow at the waterline.
  ctx.beginPath();
  ctx.rect(-len / 2 + 5, near < 0 ? skirtTop + 24 : skirtTop + 1, len - 10, 4);
  ctx.fillStyle = rgba('#2A1B12', 0.58);
  ctx.fill();
  ctx.beginPath();
  ctx.rect(-len / 2 + 5, near < 0 ? skirtTop + 1 : skirtTop + 4, len - 10, 3);
  ctx.fillStyle = rgba('#C99A62', 0.65);
  ctx.fill();
  for (let px = -len / 2 + 12; px < len / 2 - 8; px += 26) {
    // Heavy driven piles with pale cut ends catch the light.
    ctx.beginPath();
    ctx.rect(px - 3.2, Math.min(edge, outer), 6.4, 26);
    inkFill(ctx, '#3A281C', 1.2);
    ctx.beginPath();
    ctx.rect(px - 4.2, outer + near * 1, 8.4, 3);
    inkFill(ctx, '#B98A55', 0.9);
    // Cross-bracing between the piles.
    ctx.beginPath();
    ctx.moveTo(px - 12, edge + near * 3);
    ctx.lineTo(px + 4, outer - near * 3);
    ctx.moveTo(px + 12, edge + near * 3);
    ctx.lineTo(px - 4, outer - near * 3);
    ctx.strokeStyle = rgba('#2A1B12', 0.8);
    ctx.lineWidth = 1.4;
    ctx.stroke();
    // Waterline stain and foam at each pile.
    ctx.beginPath();
    ctx.ellipse(px, outer + near * 1.5, 8, 2.2, 0, 0, Math.PI * 2);
    ctx.fillStyle = rgba('#D9E2D6', 0.3);
    ctx.fill();
  }
  // A continuous bottom beam ties the trestle together.
  ctx.beginPath();
  ctx.moveTo(-len / 2 + 6, outer + near * 1);
  ctx.lineTo(len / 2 - 6, outer + near * 1);
  inkStroke(ctx, 4.2, '#4C3423');
  // Deck edge lip, then a raised far railing so the span reads above the road.
  ctx.beginPath();
  ctx.moveTo(-len / 2 + 3, edge);
  ctx.lineTo(len / 2 - 3, edge);
  inkStroke(ctx, 2.4, '#352316');
  const railBase = far * (W / 2 - 1);
  for (let px = -len / 2 + 7; px < len / 2 - 4; px += 13) {
    const postTop = Math.min(railBase, railBase + far * 13);
    ctx.beginPath();
    ctx.rect(px - 1.8, postTop, 3.6, 13);
    inkFill(ctx, '#65462E', 1.2);
    ctx.beginPath();
    ctx.rect(px - 2.6, postTop - 1.4, 5.2, 2.6);
    inkFill(ctx, '#D9B27B', 0.8);
  }
  ctx.beginPath();
  ctx.moveTo(-len / 2 + 4, railBase + far * 9);
  ctx.lineTo(len / 2 - 4, railBase + far * 9);
  inkStroke(ctx, 4.4, '#3E2A1B');
  inkStroke(ctx, 2.4, '#9B7047');
  // Low near kerb: a flat cap, not a second rail, so the road stays readable.
  ctx.beginPath();
  ctx.moveTo(-len / 2 + 4, edge - near * 1.5);
  ctx.lineTo(len / 2 - 4, edge - near * 1.5);
  inkStroke(ctx, 3.8, '#3F2B1C');
  ctx.restore();
}

// ── Steel: riveted plate-girder crossing for major rivers ───────────────────

/** Deck of steel ties over stringers; kept translucent enough to read as road. */
function drawSteelBridgeDeck(ctx: Ctx, len: number, W: number): void {
  ctx.beginPath();
  ctx.rect(-len / 2 + 2, -W / 2 + 1, len - 4, W - 2);
  inkFill(ctx, '#6E6A5C', 2.2);
  // Two steel stringers run the span under the ties.
  for (const off of [-W * 0.28, W * 0.28]) {
    ctx.beginPath();
    ctx.moveTo(-len / 2 + 3, off);
    ctx.lineTo(len / 2 - 3, off);
    ctx.strokeStyle = rgba('#3E4240', 0.55);
    ctx.lineWidth = 2.6;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-len / 2 + 3, off - 1.2);
    ctx.lineTo(len / 2 - 3, off - 1.2);
    ctx.strokeStyle = rgba('#B7AE93', 0.28);
    ctx.lineWidth = 0.9;
    ctx.stroke();
  }
  // Cross ties with gaps of road showing between them.
  for (let px = -len / 2 + 5, i = 0; px < len / 2 - 4; px += 8.5, i++) {
    ctx.fillStyle = rgba(i % 2 ? '#4A3A2B' : '#5A4633', 0.62);
    ctx.fillRect(px, -W / 2 + 2, 4.2, W - 4);
    ctx.fillStyle = rgba('#2C2219', 0.35);
    ctx.fillRect(px + 3.6, -W / 2 + 2, 0.9, W - 4);
  }
  // Kerb edges keep the span a touch above the approaches.
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(-len / 2 + 2, side * (W / 2 - 1));
    ctx.lineTo(len / 2 - 2, side * (W / 2 - 1));
    inkStroke(ctx, 2.6, '#3A3D3A');
  }
}

/** Screen-space riveted girder walls, so the truss reads at any crossing angle. */
function drawSteelBridgeGirders(ctx: Ctx, x: number, y: number, ang: number, len: number, W: number, near: number): void {
  const half = W / 2;
  const ux = Math.cos(ang);
  const uy = Math.sin(ang);
  const px = -uy;
  const py = ux;
  const trim = 9;
  const drawWall = (side: number, height: number): void => {
    const ex = x + px * side * half;
    const ey = y + py * side * half;
    const ax = ex - ux * (len / 2 - trim);
    const ay = ey - uy * (len / 2 - trim);
    const bx = ex + ux * (len / 2 - trim);
    const by = ey + uy * (len / 2 - trim);
    // Web plate.
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.lineTo(bx, by - height);
    ctx.lineTo(ax, ay - height);
    ctx.closePath();
    inkFill(ctx, side === near ? '#4E5451' : '#5C625D', 2);
    // Shade so the wall turns away from the light on one end.
    ctx.save();
    ctx.clip();
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = hatch(ctx, INK, 3, 0.9);
    ctx.fillRect(Math.min(ax, bx) - 2, Math.min(ay, by) - height - 2, Math.abs(bx - ax) + 4, height + 8);
    ctx.restore();
    const span = Math.hypot(bx - ax, by - ay);
    const bays = Math.max(2, Math.round(span / 26));
    // Verticals.
    for (let i = 0; i <= bays; i++) {
      const t = i / bays;
      const vx = ax + (bx - ax) * t;
      const vy = ay + (by - ay) * t;
      ctx.beginPath();
      ctx.moveTo(vx, vy - 1);
      ctx.lineTo(vx, vy - height + 1);
      ctx.strokeStyle = rgba('#2B302E', 0.9);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(vx + 0.8, vy - 1);
      ctx.lineTo(vx + 0.8, vy - height + 1);
      ctx.strokeStyle = rgba('#8E968E', 0.4);
      ctx.lineWidth = 0.6;
      ctx.stroke();
    }
    // Lattice X bracing between verticals.
    for (let i = 0; i < bays; i++) {
      const t0 = i / bays;
      const t1 = (i + 1) / bays;
      const x0 = ax + (bx - ax) * t0;
      const y0 = ay + (by - ay) * t0;
      const x1 = ax + (bx - ax) * t1;
      const y1 = ay + (by - ay) * t1;
      ctx.beginPath();
      ctx.moveTo(x0, y0 - 1);
      ctx.lineTo(x1, y1 - height + 1);
      ctx.moveTo(x0, y0 - height + 1);
      ctx.lineTo(x1, y1 - 1);
      ctx.strokeStyle = rgba('#313634', 0.75);
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    // Top and bottom chords with rivet rows.
    for (const [dy, col] of [[0, '#3C413E'], [-height, '#59605B']] as const) {
      ctx.beginPath();
      ctx.moveTo(ax, ay + dy);
      ctx.lineTo(bx, by + dy);
      inkStroke(ctx, 3.4, col);
      ctx.beginPath();
      ctx.moveTo(ax, ay + dy - 1.2);
      ctx.lineTo(bx, by + dy - 1.2);
      ctx.strokeStyle = rgba('#C2C7B8', 0.35);
      ctx.lineWidth = 0.9;
      ctx.stroke();
      for (let i = 0; i <= bays; i += 1) {
        const t = i / bays;
        circle(ctx, ax + (bx - ax) * t, ay + (by - ay) * t + dy, 0.9);
        ctx.fillStyle = rgba('#B9BDAB', 0.55);
        ctx.fill();
      }
    }
    // Battle scars: scorched patches and a repair plate.
    if (side === near) {
      for (const [t, rr] of [[0.22, 0.5], [0.68, 0.33]] as const) {
        const cx = ax + (bx - ax) * t;
        const cy = ay + (by - ay) * t - height * 0.5;
        ellipse(ctx, cx, cy, rr * 16, rr * 7, ang);
        ctx.fillStyle = rgba('#1B1A16', 0.45);
        ctx.fill();
        ellipse(ctx, cx - 2, cy - 2, rr * 9, rr * 3.4, ang);
        ctx.fillStyle = rgba('#6B6353', 0.5);
        ctx.fill();
      }
    }
  };
  drawWall(-near, 10);
  drawWall(near, 17);
  // Deck shadow thrown onto the water below the near girder.
  const ex = x + px * near * (half + 2);
  const ey = y + py * near * (half + 2);
  ctx.beginPath();
  ctx.moveTo(ex - ux * (len / 2 - 6), ey - uy * (len / 2 - 6));
  ctx.lineTo(ex + ux * (len / 2 - 6), ey + uy * (len / 2 - 6));
  ctx.strokeStyle = rgba('#141413', 0.3);
  ctx.lineWidth = 8;
  ctx.stroke();
}

// ── Pontoon: military treadway lashed over half-submerged floats ────────────

function drawPontoonDeck(ctx: Ctx, len: number, W: number): void {
  ctx.beginPath();
  ctx.rect(-len / 2 + 2, -W / 2 + 1, len - 4, W - 2);
  inkFill(ctx, '#7E5E3C', 2);
  ctx.save();
  ctx.clip();
  // Mud-tracked treadway planks laid across the span.
  for (let px = -len / 2 + 3, i = 0; px < len / 2 - 2; px += 6, i++) {
    ctx.fillStyle = i % 4 === 0 ? '#6A4C30' : i % 4 === 2 ? '#8B6A44' : '#7A5A3A';
    ctx.fillRect(px, -W / 2, 5.4, W);
    ctx.fillStyle = rgba('#2A1B12', 0.35);
    ctx.fillRect(px + 5, -W / 2, 0.9, W);
  }
  // Two muddy wheel runs stain the planks.
  for (const off of [-W * 0.24, W * 0.24]) {
    ctx.fillStyle = rgba('#3A2A1C', 0.3);
    ctx.fillRect(-len / 2 + 3, off - 3.5, len - 6, 7);
  }
  ctx.restore();
  // Wheel-guide curbs on both edges, bolted down.
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.rect(-len / 2 + 3, side * (W / 2 - 3) - (side > 0 ? 2.4 : 0), len - 6, 2.4);
    inkFill(ctx, '#5B4128', 1.1);
  }
}

function drawPontoonFittings(ctx: Ctx, x: number, y: number, ang: number, len: number, W: number, near: number): void {
  const half = W / 2;
  const ux = Math.cos(ang);
  const uy = Math.sin(ang);
  const px = -uy;
  const py = ux;
  // Half-submerged floats under the near edge, each roped to the deck.
  const floats = Math.max(3, Math.round(len / 34));
  for (let i = 0; i < floats; i++) {
    const t = (i + 0.5) / floats;
    const fx = x - ux * len / 2 + ux * len * t + px * near * (half + 9);
    const fy = y - uy * len / 2 + uy * len * t + py * near * (half + 9);
    // Waterline foam collar.
    ellipse(ctx, fx, fy + 3, 15, 5.2, ang);
    ctx.fillStyle = rgba('#D9E2D6', 0.28);
    ctx.fill();
    // Rubber/steel pontoon body.
    ellipse(ctx, fx, fy, 13, 5.6, ang);
    inkFill(ctx, '#4C4B43', 1.2);
    ellipse(ctx, fx - 1, fy - 1.6, 9, 2.6, ang);
    ctx.fillStyle = rgba('#8A8878', 0.55);
    ctx.fill();
    // Rope lashing up to the deck edge.
    ctx.beginPath();
    ctx.moveTo(fx, fy - 2);
    ctx.lineTo(fx - px * near * 7, fy - py * near * 7 - 1);
    ctx.strokeStyle = rgba('#C8B07A', 0.85);
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }
  // Low screen-space kerb so the treadway sits just above the water.
  const ex = x + px * near * half;
  const ey = y + py * near * half;
  ctx.beginPath();
  ctx.moveTo(ex - ux * (len / 2 - 4), ey - uy * (len / 2 - 4));
  ctx.lineTo(ex + ux * (len / 2 - 4), ey + uy * (len / 2 - 4));
  inkStroke(ctx, 3, '#3E2B1C');
  ctx.beginPath();
  ctx.moveTo(ex - ux * (len / 2 - 4), ey - uy * (len / 2 - 4) - 2.6);
  ctx.lineTo(ex + ux * (len / 2 - 4), ey + uy * (len / 2 - 4) - 2.6);
  ctx.strokeStyle = rgba('#C99A62', 0.55);
  ctx.lineWidth = 1;
  ctx.stroke();
}

/** A masonry bridge seen from the low 3/4 camera: a raised deck with a real
 *  side wall, cutwaters and barrel arches, then coping and worn road metal. */
function drawStoneBridgeDeck(ctx: Ctx, len: number, W: number, near: number): void {
  const half = W / 2;
  const face = 17;
  const left = -len / 2 + 5;
  const right = len / 2 - 5;

  // Side walls are the dimension of the bridge. Draw both faces before the
  // deck so the deck edge sits over them.
  for (const side of [-1, 1] as const) {
    const inner = side * half;
    const outer = side * (half + face);
    const top = Math.min(inner, outer);
    if (side !== near) {
      // The far wall is hidden by the deck; only a thin coping edge shows.
      ctx.beginPath();
      ctx.rect(left, inner, right - left, 3.2);
      inkFill(ctx, '#827D6E', 1.2);
      ctx.beginPath();
      ctx.moveTo(left + 1, inner + side * 1.2);
      ctx.lineTo(right - 1, inner + side * 1.2);
      ctx.strokeStyle = rgba('#D8D0BA', 0.4);
      ctx.lineWidth = 1;
      ctx.stroke();
      continue;
    }
    ctx.beginPath();
    ctx.rect(left, top, right - left, face);
    inkFill(ctx, side < 0 ? '#716D60' : '#7E796A', 1.8);
    ctx.save();
    ctx.clip();
    // Deep shadow where the deck overhangs the wall.
    ctx.fillStyle = rgba(INK, 0.44);
    ctx.fillRect(left, Math.min(inner, inner + side * 4), right - left, 4);
    // Staggered ashlar courses on the visible face.
    for (let row = 0, y = top; y < top + face; y += 5, row++) {
      ctx.fillStyle = row % 2 ? 'rgba(160,154,136,0.32)' : 'rgba(116,111,98,0.22)';
      ctx.fillRect(left, y, right - left, 4.3);
      ctx.strokeStyle = rgba('#3D3A32', 0.6);
      ctx.lineWidth = 0.55;
      ctx.beginPath();
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
      ctx.stroke();
      for (let x = left + (row % 2 ? 9 : 0); x < right; x += 15) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + 4.3);
        ctx.stroke();
      }
    }
    ctx.restore();
    // Barrel arches: dark openings springing from the water, with voussoirs.
    const step = 27;
    const archXs: number[] = [];
    const span = right - left;
    if (span < 108) {
      // Short spans would otherwise have their only bay hidden by the end piers.
      archXs.push((left + right) / 2);
    } else {
      for (let px = left + 22; px < right - 13; px += step) archXs.push(px);
      if (!archXs.length) archXs.push((left + right) / 2);
    }
    for (const px of archXs) {
      const spring = inner + side * 10;
      const bottom = outer + side * 1;
      const ccw = side < 0;
      ctx.beginPath();
      ctx.moveTo(px - 5.2, bottom);
      ctx.lineTo(px - 5.2, spring);
      ctx.arc(px, spring, 5.2, Math.PI, 0, ccw);
      ctx.lineTo(px + 5.2, bottom);
      ctx.closePath();
      ctx.fillStyle = '#2F4546';
      ctx.fill();
      ctx.strokeStyle = rgba(INK, 0.9);
      ctx.lineWidth = 1.1;
      ctx.stroke();
      // Light catching the arch ring and keystone.
      ctx.beginPath();
      ctx.arc(px, spring, 6.2, Math.PI, 0, ccw);
      ctx.strokeStyle = rgba('#D3C7AA', 0.55);
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(px, spring - side * 6.2);
      ctx.lineTo(px, spring - side * 3);
      ctx.strokeStyle = rgba(INK, 0.55);
      ctx.lineWidth = 0.9;
      ctx.stroke();
      // Waterline shadow and a little foam at each pier.
      ctx.beginPath();
      ctx.ellipse(px, bottom - 1, 6.6, 1.8, 0, 0, Math.PI * 2);
      ctx.fillStyle = rgba('#D7E1D5', 0.24);
      ctx.fill();
    }
    // Piers between the arches: small squared footings, not sawtooth teeth.
    for (let px = left + 38; px < right - 18; px += step) {
      ctx.beginPath();
      ctx.rect(px - 2.2, Math.min(outer, outer + side * 2.8), 4.4, 2.8);
      inkFill(ctx, '#736E60', 0.9);
      ctx.beginPath();
      ctx.ellipse(px, outer + side * 2.2, 3.2, 1.2, 0, 0, Math.PI * 2);
      ctx.fillStyle = rgba('#D7E1D5', 0.22);
      ctx.fill();
    }
  }

  // The raised deck itself, seated over the side walls.
  ctx.beginPath();
  ctx.rect(left + 1, -half, len - 12, W);
  inkFill(ctx, '#7E725E', 2.6);
  ctx.save();
  ctx.clip();
  const course = 6.2;
  for (let row = 0, y = -half; y < half; y += course, row++) {
    ctx.fillStyle = row % 2 ? '#8A7D67' : '#746853';
    ctx.fillRect(left, y, len - 10, course - 0.7);
    ctx.strokeStyle = rgba('#4C483E', 0.48);
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    for (let x = left + (row % 2 ? 6 : 0); x < right; x += 13) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + course - 0.7);
      ctx.stroke();
    }
  }
  // The road's dirt tracks carry across the stone deck, tying it to the lane.
  for (const off of [-W * 0.22, W * 0.22]) {
    ctx.fillStyle = rgba('#493525', 0.6);
    ctx.fillRect(left, off - 2.8, len - 10, 5.6);
  }
  ctx.fillStyle = rgba('#54402C', 0.5);
  ctx.fillRect(left, -W * 0.13, len - 10, W * 0.26);
  for (let px = left + 6; px < right - 4; px += 19) {
    ctx.fillStyle = rgba('#4D3B2B', 0.16);
    ctx.fillRect(px, -half + 2, 1.2, W - 4);
  }
  ctx.fillStyle = rgba('#D8D1BE', 0.2);
  ctx.fillRect(left, -1.2, len - 10, 2.4);
  // Scuffs and loose grit at the ends.
  for (let i = 0; i < 10; i++) {
    ctx.fillStyle = rgba(INK, 0.18);
    ctx.fillRect(left + 4 + ((i * 37) % (len - 22)), -half + 4 + ((i * 19) % (W - 8)), 2, 1.2);
  }
  ctx.restore();

  // End piers: broad abutment blocks with caps, wing walls and an ink outline.
  for (const ex of [left, right] as const) {
    const bw = 9;
    ctx.beginPath();
    ctx.rect(ex - bw / 2, -half - 4, bw, W + 8);
    inkFill(ctx, '#847F70', 2);
    ctx.beginPath();
    ctx.rect(ex - bw / 2 - 1.5, -half - 6, bw + 3, 3);
    inkFill(ctx, '#A9A391', 1.2);
    for (let y = -half - 2; y < half + 2; y += 5) {
      ctx.beginPath();
      ctx.moveTo(ex - bw / 2 + 1, y);
      ctx.lineTo(ex + bw / 2 - 1, y);
      ctx.strokeStyle = rgba(INK, 0.35);
      ctx.lineWidth = 0.6;
      ctx.stroke();
    }
  }
}

/** Camera-facing bridge rails, drawn in screen space after the rotated deck so
 *  a raised parapet keeps its height on vertical as well as horizontal spans. */
function drawStoneBridgeRail(ctx: Ctx, x: number, y: number, ang: number, len: number, W: number, near: number): void {
  const half = W / 2;
  const ux = Math.cos(ang);
  const uy = Math.sin(ang);
  const px = -uy;
  const py = ux;
  const trim = 8;
  const nearX = x + px * near * half;
  const nearY = y + py * near * half;
  const ax = nearX - ux * (len / 2 - trim);
  const ay = nearY - uy * (len / 2 - trim);
  const bx = nearX + ux * (len / 2 - trim);
  const by = nearY + uy * (len / 2 - trim);
  const railH = 13;
  // Shadow falls inward over the road, independent of the bridge angle.
  const sx = -px * near * 7;
  const sy = -py * near * 7;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.lineTo(bx + sx, by + sy);
  ctx.lineTo(ax + sx, ay + sy);
  ctx.closePath();
  ctx.fillStyle = rgba(INK, 0.44);
  ctx.fill();
  // Near face: a vertical screen-space face with a lit coping lip.
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.lineTo(bx, by + railH);
  ctx.lineTo(ax, ay + railH);
  ctx.closePath();
  inkFill(ctx, '#6A6456', 2.1);
  const faceLen = Math.hypot(bx - ax, by - ay);
  const bays = Math.max(1, Math.round(faceLen / 40));
  const bayW = faceLen / bays;
  const r = Math.min(5.2, bayW * 0.27);
  // The masonry face carries its arches in screen space, so vertical spans
  // show the same bays as horizontal ones.
  for (let i = 0; i < bays; i++) {
    const t = (i + 0.5) / bays;
    const cx = ax + (bx - ax) * t;
    const bottom = ay + (by - ay) * t + railH - 1;
    const spring = bottom - r * 1.25;
    ctx.beginPath();
    ctx.moveTo(cx - r, bottom);
    ctx.lineTo(cx - r, spring);
    ctx.arc(cx, spring, r, Math.PI, 0, true);
    ctx.lineTo(cx + r, bottom);
    ctx.closePath();
    ctx.fillStyle = '#2F4546';
    ctx.fill();
    ctx.strokeStyle = rgba(INK, 0.9);
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, spring, r + 1.1, Math.PI, 0, true);
    ctx.strokeStyle = rgba('#D3C7AA', 0.55);
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }
  // Sparse vertical joints between the bays.
  for (let i = 1; i < bays; i++) {
    const t = i / bays;
    const jx = ax + (bx - ax) * t;
    const jy = ay + (by - ay) * t;
    ctx.beginPath();
    ctx.moveTo(jx, jy + 1);
    ctx.lineTo(jx, jy + railH - 1);
    ctx.strokeStyle = rgba('#2E2B24', 0.46);
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
  // Lit coping along the deck edge, dark water lip on the outer face.
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.strokeStyle = rgba('#E9E0C9', 0.9);
  ctx.lineWidth = 2.3;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(ax, ay + railH + 1.2);
  ctx.lineTo(bx, by + railH + 1.2);
  ctx.strokeStyle = rgba(INK, 0.75);
  ctx.lineWidth = 1.1;
  ctx.stroke();
  // Far coping clears the deck on the opposite edge.
  const farX = x - px * near * half;
  const farY = y - py * near * half;
  const fax = farX - ux * (len / 2 - trim);
  const fay = farY - uy * (len / 2 - trim);
  const fbx = farX + ux * (len / 2 - trim);
  const fby = farY + uy * (len / 2 - trim);
  ctx.beginPath();
  ctx.moveTo(fax, fay);
  ctx.lineTo(fbx, fby);
  ctx.lineTo(fbx, fby - 5);
  ctx.lineTo(fax, fay - 5);
  ctx.closePath();
  inkFill(ctx, '#B5AD97', 1.2);
  ctx.beginPath();
  ctx.moveTo(fax, fay - 4.2);
  ctx.lineTo(fbx, fby - 4.2);
  ctx.strokeStyle = rgba('#F0E8D2', 0.6);
  ctx.lineWidth = 1.3;
  ctx.stroke();
}

// ── Coast surf: inked foam curls and wet sand ───────────────────────────────

function drawSurf(ctx: Ctx, rng: Rng): void {
  const c = catmull(COASTLINE, 8);
  // Wet sand darkening just above the waterline.
  strokePath(ctx, c, -9);
  inkStroke(ctx, 16, rgba('#6E5E47', 0.28));
  // Scalloped foam lines rolling in, each a chain of little curls.
  for (const [off, alpha] of [[8, 0.85], [19, 0.6], [32, 0.4]] as const) {
    for (let i = 1; i < c.length - 1; i++) {
      if (!rng.chance(0.75)) continue;
      const a = c[i];
      const b = c[i + 1];
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const nx = -Math.sin(ang);
      const ny = Math.cos(ang);
      const o = off + hn(a.x, a.y, 47) * 3;
      const x0 = a.x + nx * o;
      const y0 = a.y + ny * o;
      const x1 = b.x + nx * o;
      const y1 = b.y + ny * o;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo((x0 + x1) / 2 - nx * 4, (y0 + y1) / 2 - ny * 4, x1, y1);
      inkStroke(ctx, 2.2, rgba('#F4EEDB', alpha));
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo((x0 + x1) / 2 - nx * 4, (y0 + y1) / 2 - ny * 4, x1, y1);
      inkStroke(ctx, 0.8, rgba(INK, alpha * 0.6));
      // Curl at the crest.
      if (off === 8 && rng.chance(0.4)) {
        ctx.beginPath();
        ctx.arc(x1, y1 - 1.5, 2, Math.PI * 0.2, Math.PI * 1.4);
        inkStroke(ctx, 1, rgba(INK, 0.7));
      }
    }
  }
  // Froth flecks along the waterline.
  for (let i = 0; i < c.length; i++) {
    if (!rng.chance(0.5)) continue;
    const p = c[i];
    circle(ctx, p.x + rng.range(-3, 3), p.y + rng.range(1, 6), rng.range(0.8, 2));
    ctx.fillStyle = rgba('#F4EEDB', 0.85);
    ctx.fill();
  }
}

// ── Road edges: ragged shoulders, tank tracks, overhanging grass ────────────

function drawShoulders(ctx: Ctx, stage: StageDef, paths: PathSpline[], rng: Rng): void {
  const rw = stage.roadWidth;
  const runs = uniqueRuns(paths);
  for (const pts of runs) {
    strokePath(ctx, pts);
    inkStroke(ctx, rw * 2 + 22, rgba(PALETTE.mudDark, 0.16));
  }
  const tones = [rgba(PALETTE.mud, 0.5), rgba(PALETTE.mudDark, 0.38), rgba('#7A6A52', 0.48), rgba('#6A5A44', 0.4)];
  for (const pts of runs) {
    for (let d = 0; d < runLength(pts); d += 7) {
      const s = sampleRun(pts, d);
      for (const side of [-1, 1]) {
        if (!rng.chance(0.7)) continue;
        const off = side * (rw + rng.range(0, 11));
        const x = s.x - Math.sin(s.angle) * off;
        const y = s.y + Math.cos(s.angle) * off;
        ellipse(ctx, x, y, rng.range(5, 13), rng.range(2.5, 6), s.angle + rng.range(-0.3, 0.3));
        ctx.fillStyle = rng.pick(tones);
        ctx.fill();
        if (rng.chance(0.04)) {
          // Rain puddle in a rut.
          ellipse(ctx, x, y, rng.range(5, 8), rng.range(2, 3.4), s.angle);
          inkFill(ctx, '#56625E', 0.9);
          ellipse(ctx, x - 1.5, y - 0.8, 2.4, 0.8, s.angle);
          ctx.fillStyle = rgba('#C9D3C8', 0.6);
          ctx.fill();
        }
      }
    }
  }
}

function drawTreadTracks(ctx: Ctx, stage: StageDef, paths: PathSpline[], rng: Rng): void {
  const rw = stage.roadWidth;
  uniqueRuns(paths).forEach((run, pi) => {
    const side = pi % 2 ? -1 : 1;
    const phase = rng.range(0, 10);
    for (const lane of [-5.5, 5.5]) {
      const pts: Vec2[] = [];
      for (let d = 0; d < runLength(run); d += 3) {
        const s = sampleRun(run, d);
        // Drifts across the road and now and then veers out onto the shoulder.
        const veer = Math.max(0, Math.sin(d / 210 + phase) - 0.75) * 4 * 15;
        const off = side * (rw * 0.4 + Math.sin(d / 80 + phase) * 6 + veer) + lane;
        pts.push({ x: s.x - Math.sin(s.angle) * off, y: s.y + Math.cos(s.angle) * off });
      }
      ctx.beginPath();
      pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      inkStroke(ctx, 3.6, rgba(PALETTE.mudDark, 0.32));
      // Track-link cleats.
      ctx.beginPath();
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        const nx = -Math.sin(ang) * 1.9;
        const ny = Math.cos(ang) * 1.9;
        ctx.moveTo(a.x - nx, a.y - ny);
        ctx.lineTo(a.x + nx, a.y + ny);
      }
      inkStroke(ctx, 1, rgba(INK, 0.32));
    }
  });
}

function drawEdgeTufts(ctx: Ctx, stage: StageDef, paths: PathSpline[], rng: Rng): void {
  const rw = stage.roadWidth;
  const rivers = riverLines(stage);
  ctx.lineCap = 'round';
  for (const p of paths) {
    for (let d = 0; d < p.length; d += 6) {
      if (!rng.chance(0.5)) continue;
      const s = p.sample(d);
      if (rivers.some((r) => distToPoly(s, r.pts) < r.w / 2 + 18)) continue;
      const side = rng.chance(0.5) ? 1 : -1;
      const off = side * (rw + 3 + rng.range(-1.5, 2));
      const bx = s.x - Math.sin(s.angle) * off;
      const by = s.y + Math.cos(s.angle) * off;
      if (paths.some((o) => o !== p && o.nearest({ x: bx, y: by }).dist < rw - 2)) continue;
      // Blades lean in over the road edge.
      const lx = Math.sin(s.angle) * side;
      const ly = -Math.cos(s.angle) * side;
      ctx.beginPath();
      for (let b = 0; b < 4; b++) {
        const l = rng.range(4, 8);
        const sx = bx + Math.cos(s.angle) * (b - 1.5) * 1.6;
        const sy = by + Math.sin(s.angle) * (b - 1.5) * 1.6;
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(sx + lx * l * 0.4, sy + ly * l * 0.4 - l * 0.5, sx + lx * l + rng.range(-1, 1), sy + ly * l - l * 0.35);
      }
      inkStroke(ctx, 2.2, rgba(INK, 0.85));
      inkStroke(ctx, 1.1, rng.chance(0.3) ? '#8A9A5E' : '#5E6E40');
    }
  }
}

// ── Vignette props ──────────────────────────────────────────────────────────

/** A burned-out halftrack: charred hull, rusted plate, a thrown wheel. */
function drawWreckProp(ctx: Ctx, s: number, rng: Rng): void {
  ctx.scale(s, s);
  // Scorched ground.
  ellipse(ctx, 2, 4, 42, 20);
  ctx.globalAlpha = 0.4;
  ctx.fillStyle = hatch(ctx, INK, 3, 1, true);
  ctx.fill();
  ctx.globalAlpha = 1;
  ellipse(ctx, 3, 4, 30, 9);
  ctx.fillStyle = 'rgba(20, 20, 19, 0.35)';
  ctx.fill();
  // Rear track run with road wheels.
  roundRect(ctx, -26, -4, 32, 8, 3.5);
  inkFill(ctx, '#2B2724', 1.6);
  for (let i = 0; i < 4; i++) {
    circle(ctx, -21 + i * 7.5, 0, 3);
    inkFill(ctx, '#4A4541', 1);
  }
  // Hull side.
  ctx.beginPath();
  ctx.moveTo(-26, -14);
  ctx.lineTo(16, -14);
  ctx.lineTo(24, -8);
  ctx.lineTo(24, -1);
  ctx.lineTo(6, -1);
  ctx.lineTo(-26, -3);
  ctx.closePath();
  inkFill(ctx, '#3E3833', 2);
  ctx.save();
  ctx.clip();
  ctx.fillStyle = rgba('#7A4A2E', 0.75);
  for (let i = 0; i < 5; i++) {
    ellipse(ctx, rng.range(-24, 20), rng.range(-12, -3), rng.range(3, 7), rng.range(1.5, 3));
    ctx.fill();
  }
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = hatch(ctx, INK, 2.6, 1);
  ctx.fillRect(-30, -8, 60, 10);
  ctx.globalAlpha = 1;
  ctx.restore();
  // Open, gutted troop compartment.
  ctx.beginPath();
  ctx.moveTo(-26, -14);
  ctx.lineTo(16, -14);
  ctx.lineTo(13, -21);
  ctx.lineTo(-23, -21);
  ctx.closePath();
  inkFill(ctx, '#57514A', 1.8);
  ctx.beginPath();
  ctx.rect(-20, -20, 26, 5);
  inkFill(ctx, INK, 1);
  // Buckled armour plate sprung upward.
  ctx.beginPath();
  ctx.moveTo(8, -21);
  ctx.lineTo(13, -30);
  ctx.lineTo(18, -27);
  ctx.lineTo(15, -19);
  ctx.closePath();
  inkFill(ctx, '#6A5B4A', 1.4);
  // Soot streaks above the cab.
  ctx.globalAlpha = 0.45;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(-10 + i * 7, -20);
    ctx.quadraticCurveTo(-12 + i * 7, -28, -7 + i * 7, -34);
    inkStroke(ctx, 2.2, '#2B2724');
  }
  ctx.globalAlpha = 1;
  // Front wheel blown off and lying in the grass.
  ellipse(ctx, 32, 8, 6, 3.6);
  inkFill(ctx, '#2B2724', 1.4);
  ellipse(ctx, 32, 8, 2.4, 1.4);
  inkFill(ctx, '#6A6258', 0.8);
  // Scattered debris.
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    const dx = rng.range(-36, 36);
    const dy = rng.range(4, 14);
    ctx.rect(dx, dy, rng.range(2, 4), rng.range(1.2, 2.2));
    inkFill(ctx, '#4A4541', 0.7);
  }
}

/** Burned-out farmhouse: blackened walls, a chimney and the old tiled floor. */
function drawBurnedHouse(ctx: Ctx, s: number, rng: Rng): void {
  ctx.scale(s, s);
  const x0 = -34;
  const x1 = 34;
  const yb = -30;
  const yf = -2;
  propShadow(ctx, 6, 2, 44, 12);
  // Tiled floor (terracotta & cream checker), partly buried in ash.
  ctx.beginPath();
  ctx.rect(x0, yb, x1 - x0, yf - yb);
  ctx.fillStyle = '#D8C7A0';
  ctx.fill();
  ctx.save();
  ctx.clip();
  for (let ty = yb, r = 0; ty < yf; ty += 5.6, r++) {
    for (let tx = x0, c = 0; tx < x1; tx += 6.8, c++) {
      if ((r + c) % 2) continue;
      ctx.fillStyle = '#B85C3C';
      ctx.fillRect(tx, ty, 6.8, 5.6);
    }
  }
  ctx.strokeStyle = rgba(INK, 0.3);
  ctx.lineWidth = 0.6;
  for (let tx = x0; tx < x1; tx += 6.8) {
    ctx.beginPath();
    ctx.moveTo(tx, yb);
    ctx.lineTo(tx, yf);
    ctx.stroke();
  }
  for (let i = 0; i < 7; i++) {
    ellipse(ctx, rng.range(x0, x1), rng.range(yb, yf), rng.range(5, 11), rng.range(2.5, 5));
    ctx.fillStyle = rgba(i % 2 ? '#3A3431' : '#5E564E', 0.8);
    ctx.fill();
  }
  ctx.restore();
  ctx.beginPath();
  ctx.rect(x0, yb, x1 - x0, yf - yb);
  inkStroke(ctx, 1.4);
  // Back wall with a jagged burned top and two gutted windows.
  const H = 34;
  const top: [number, number][] = [];
  for (let i = 0; i <= 12; i++) {
    const x = x0 + ((x1 - x0) * i) / 12;
    const h = H * (i < 4 ? 1 : i < 8 ? 0.55 + rng.range(0, 0.25) : 0.85) + rng.range(-4, 3);
    top.push([x, yb - h]);
  }
  ctx.beginPath();
  ctx.moveTo(x0, yb);
  top.forEach(([x, y]) => ctx.lineTo(x, y));
  ctx.lineTo(x1, yb);
  ctx.closePath();
  inkFill(ctx, '#CFC3A6', 2);
  ctx.save();
  ctx.clip();
  ctx.globalAlpha = 0.25;
  ctx.fillStyle = hatch(ctx, INK, 3, 0.9);
  ctx.fillRect(x0, yb - H, x1 - x0, H);
  ctx.globalAlpha = 1;
  for (const wx of [-22, 8]) {
    ctx.beginPath();
    ctx.rect(wx, yb - 24, 10, 12);
    inkFill(ctx, '#1E1B19', 1.2);
    // Soot licking up from the window.
    ctx.beginPath();
    ctx.moveTo(wx - 1, yb - 24);
    ctx.quadraticCurveTo(wx + 5, yb - 40, wx + 12, yb - 24);
    ctx.fillStyle = rgba('#1E1B19', 0.55);
    ctx.fill();
  }
  ctx.restore();
  // Chimney stack.
  ctx.beginPath();
  ctx.rect(x1 - 12, yb - H - 12, 8, H + 12);
  inkFill(ctx, '#9E8E78', 1.6);
  // Left gable wall, broken down toward the front.
  ctx.beginPath();
  ctx.moveTo(x0, yb);
  ctx.lineTo(x0, yb - H * 0.9);
  ctx.lineTo(x0 - 5, yb - H * 0.6 + 6);
  ctx.lineTo(x0 - 5, yf - 8);
  ctx.lineTo(x0 - 5, yf + 3);
  ctx.lineTo(x0, yf);
  ctx.closePath();
  inkFill(ctx, '#A89C82', 1.8);
  // Charred roof beams fallen across the floor.
  for (const [a, b, c, d] of [[-26, -24, 10, -6], [-8, -28, 26, -12], [4, -22, 30, -26]] as const) {
    ctx.beginPath();
    ctx.moveTo(a, b);
    ctx.lineTo(c, d);
    inkStroke(ctx, 4.6);
    inkStroke(ctx, 2.6, '#3A2E27');
  }
  // Front wall stubs with a doorway gap.
  for (const [a, b] of [[x0, -10], [4, x1]] as const) {
    ctx.beginPath();
    ctx.rect(a, yf - 6, b - a, 6);
    inkFill(ctx, '#BFB397', 1.6);
  }
  // Rubble heaps.
  for (let i = 0; i < 8; i++) {
    const rx = rng.range(x0 - 6, x1 + 6);
    const ry = rng.range(yf - 1, yf + 7);
    ellipse(ctx, rx, ry, rng.range(1.8, 3.6), rng.range(1.2, 2.2));
    inkFill(ctx, rng.chance(0.5) ? '#A89C82' : '#8A6A55', 0.8);
  }
}

/** Dry-stone field wall laid in rough courses with a mossy cap. */
function drawStoneWall(ctx: Ctx, s: number, rng: Rng): void {
  ctx.scale(s, s);
  const L = 92;
  ellipse(ctx, 4, 3, L / 2 + 4, 5);
  ctx.fillStyle = 'rgba(20, 20, 19, 0.35)';
  ctx.fill();
  const gap = rng.range(-18, 18);
  for (let row = 0; row < 3; row++) {
    let x = -L / 2 + (row % 2) * 4;
    while (x < L / 2 - 2) {
      const w = rng.range(7, 12);
      const ww = Math.min(w, L / 2 - x);
      if (row === 2 && Math.abs(x - gap) < 8) {
        x += ww;
        continue;
      }
      roundRect(ctx, x, -row * 5.2 - 5, ww - 0.6, 5, 1.8);
      inkFill(ctx, shade('#8E8A7E', rng.range(-0.15, 0.12)), 1.2);
      x += ww;
    }
  }
  // Cap stones with moss.
  for (let x = -L / 2 + 3; x < L / 2 - 3; x += rng.range(6, 10)) {
    if (Math.abs(x - gap) < 10) continue;
    ellipse(ctx, x, -15.8, rng.range(3, 4.5), 1.6);
    inkFill(ctx, '#A39E8E', 1);
    if (rng.chance(0.45)) {
      ellipse(ctx, x - 0.5, -16.6, 2, 0.8);
      ctx.fillStyle = '#6E7D4C';
      ctx.fill();
    }
  }
  // Fallen stones from the breach.
  for (let i = 0; i < 3; i++) {
    roundRect(ctx, gap + rng.range(-6, 8), rng.range(1, 5), rng.range(4, 7), 3.6, 1.4);
    inkFill(ctx, '#8E8A7E', 1);
  }
}

/** A line of telegraph poles with sagging wires; the last pole leans, wire snapped. */
function drawTelegraph(ctx: Ctx, s: number, rot: number, rng: Rng): void {
  const dx = Math.cos(rot) * 96 * s;
  const dy = Math.sin(rot) * 96 * s;
  const H = 54 * s;
  const poles = [0, 1, 2].map((i) => {
    const lean = i === 2 ? 0.28 : rng.range(-0.04, 0.04);
    return { bx: dx * i, by: dy * i, tx: dx * i + Math.sin(lean) * H, ty: dy * i - Math.cos(lean) * H };
  });
  for (const p of poles) {
    // Long shadow to the lower-right.
    ctx.beginPath();
    ctx.moveTo(p.bx, p.by);
    ctx.lineTo(p.bx + H * 0.5, p.by + H * 0.22);
    inkStroke(ctx, 2.2, rgba('#141413', 0.3));
    ellipse(ctx, p.bx + 1, p.by + 1, 4, 1.6);
    ctx.fillStyle = 'rgba(20, 20, 19, 0.35)';
    ctx.fill();
  }
  const ins = (p: (typeof poles)[number], k: number) => ({ x: p.tx + k * 7 * s, y: p.ty + 3 * s });
  // Wires sag between insulators.
  for (let i = 0; i < 2; i++) {
    for (const k of [-1, 1]) {
      const a = ins(poles[i], k);
      const b = ins(poles[i + 1], k);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      if (i === 1 && k === 1) {
        // Snapped: dangles from the first pole.
        ctx.quadraticCurveTo(a.x + dx * 0.25, a.y + 22 * s, a.x + dx * 0.3, a.y + 40 * s);
      } else ctx.quadraticCurveTo((a.x + b.x) / 2, (a.y + b.y) / 2 + 12 * s, b.x, b.y);
      inkStroke(ctx, 1);
    }
  }
  for (const p of poles) {
    ctx.beginPath();
    ctx.moveTo(p.bx, p.by);
    ctx.lineTo(p.tx, p.ty);
    inkStroke(ctx, 4.4);
    inkStroke(ctx, 2.6, '#6A4E36');
    // Crossarm and glass insulators.
    ctx.beginPath();
    ctx.moveTo(p.tx - 9 * s, p.ty + 4 * s);
    ctx.lineTo(p.tx + 9 * s, p.ty + 2 * s);
    inkStroke(ctx, 3.2);
    inkStroke(ctx, 1.6, '#6A4E36');
    for (const k of [-1, 1]) {
      const q = ins(p, k);
      circle(ctx, q.x, q.y - 1, 1.4);
      inkFill(ctx, '#9DBDBA', 0.7);
    }
  }
}

/** Stacked supply drums and a crate, one drum rolled on its side. */
function drawBarrels(ctx: Ctx, s: number, rng: Rng): void {
  ctx.scale(s, s);
  ellipse(ctx, 3, 3, 24, 7);
  ctx.fillStyle = 'rgba(20, 20, 19, 0.35)';
  ctx.fill();
  const cols = ['#5E6640', '#7A4A2E', '#4F5550', '#5E6640'];
  const drumAt = (x: number, y: number, col: string) => {
    const rx = 5;
    const ry = 2.2;
    const h = 11;
    ctx.beginPath();
    ctx.moveTo(x - rx, y - h);
    ctx.lineTo(x - rx, y);
    ctx.ellipse(x, y, rx, ry, 0, Math.PI, 0, true);
    ctx.lineTo(x + rx, y - h);
    ctx.closePath();
    inkFill(ctx, col, 1.3);
    ctx.fillStyle = rgba('#141413', 0.25);
    ctx.fillRect(x + 1.5, y - h, rx - 1.5, h + 1);
    for (const k of [0.33, 0.66]) {
      ctx.beginPath();
      ctx.ellipse(x, y - h * k, rx, ry, 0, 0, Math.PI);
      inkStroke(ctx, 0.8);
    }
    ellipse(ctx, x, y - h, rx, ry);
    inkFill(ctx, shade(col, 0.2), 1.2);
    circle(ctx, x + 1.8, y - h, 0.8);
    ctx.fillStyle = INK;
    ctx.fill();
  };
  // Back row on a pallet, then front row.
  ctx.beginPath();
  ctx.rect(-16, -6, 26, 3);
  inkFill(ctx, '#7A5A3A', 1);
  drumAt(-11, -6, cols[0]);
  drumAt(-1, -6, cols[1]);
  drumAt(9, -6, cols[2]);
  drumAt(-6, 2, cols[3]);
  drumAt(4, 2, rng.pick(cols));
  // A crate.
  ctx.beginPath();
  ctx.rect(13, -4, 9, 7);
  inkFill(ctx, '#6B5A3C', 1.3);
  ctx.beginPath();
  ctx.moveTo(13, -4);
  ctx.lineTo(16, -7);
  ctx.lineTo(25, -7);
  ctx.lineTo(22, -4);
  ctx.closePath();
  inkFill(ctx, '#8A7550', 1.1);
  // Drum rolled on its side.
  ctx.save();
  ctx.translate(-20, 6);
  ctx.beginPath();
  ctx.rect(-6, -4.6, 12, 9.2);
  inkFill(ctx, '#4F5550', 1.3);
  ellipse(ctx, 6, 0, 2.2, 4.6);
  inkFill(ctx, '#6A706A', 1.1);
  ctx.restore();
}
