// ─────────────────────────────────────────────────────────────────────────────
// Offscreen terrain baker. Draws the static battlefield once per map load
// (and on resolution change): mottled fields, halftone shadows, inked roads
// with ruts and pebbles, build pads and hand-inked environmental props.
// ─────────────────────────────────────────────────────────────────────────────
import { PALETTE } from '../data/factions';
import {
  drawBuriedWreck,
  drawCopse,
  drawCrates,
  drawDragonsTeeth,
  drawFarmRuin,
  drawScrub,
  drawSignpost,
  drawSnag,
  drawSnowCrater,
  drawSpruce,
  drawStormPine,
  setDrift,
} from './winterProps';
import { drawFactory, drawGirders, drawRail, drawScorched, drawStreetBarricade, drawYard } from './industrialProps';
import { landward, seaDepth, coastLine } from '../data/layouts';
import { FLAT_PROPS, decorClear } from '../data/stages';
import { type P3, box, face, facing, pipe, proj, view } from './sprites';
import type { PathSpline } from '../engine/path';
import { Rng } from '../engine/rng';
import type { CoastSpec, CrossingKind, PropDef, PropKind, StageDef, StageTheme, Vec2 } from '../types/game';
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
  SNOWY = stage.theme === 'winter';
  ASHEN = stage.theme === 'industrial';
  setDrift(ASHEN ? 'ash' : 'snow');

  // ── Pass 1: ground and biome base (winter light folded in here, under
  // everything, so no wash ever crosses a road, tree or building).
  drawGround(ctx, stage, rng);
  if (ASHEN) drawScorchedGround(ctx, new Rng(stage.seed ^ 0xa5e));
  if (SNOWY) {
    for (const [a, f] of [[0.07, 0.4], [0.05, 0.7], [0.04, 1]] as const) {
      ctx.fillStyle = rgba('#D6E0E6', a);
      ctx.fillRect(BLEED.x, BLEED.y, BLEED.w, BLEED.h * f);
    }
  }
  if (stage.theme === 'night') drawNight(ctx, rng);
  if (stage.coast) {
    drawCoast(ctx, stage.coast, rng);
    drawSurf(ctx, stage.coast, rng);
  }
  // ── Pass 2: relief and water.
  drawBluffs(ctx, stage, paths, rng);
  drawRivers(ctx, stage, rng);
  // ── Pass 3: roads, shoulders, ruts (decals are stamped later, same plane).
  if (SNOWY) drawWinterTracks(ctx, stage, new Rng(stage.seed ^ 0x5eed));
  drawRoads(ctx, stage, paths, rng);
  if (SNOWY) drawWinterEmbankments(ctx, stage, paths, new Rng(stage.seed ^ 0xd21f));
  // ── Pass 4: bridges, landing craft, pads.
  drawBridges(ctx, stage, paths);
  drawEntries(ctx, stage, paths);
  drawEdgeTufts(ctx, stage, paths, rng);
  drawPads(ctx, stage, rng);

  // Ground-plane props only (craters, wire, rails, marsh…). Everything with
  // height is a sprite in the renderer's Y-sorted pass (bakePropSprites).
  const props = stageProps(stage, paths).filter((p) => GROUND_PROPS.has(p.kind));
  for (const p of props) printPlates(ctx, () => drawProp(ctx, p, new Rng(propSeed(stage, p))), 1.3, 1);

  SNOWY = false;
  ASHEN = false;
  setDrift('snow');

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

/** Winter Ardennes palette (lit snow, shaded drifts, deep pockets). */
export const SNOW = { lit: '#DDE2E4', shade: '#9AA8B2', deep: '#6E7E8A', bright: '#EEF2F3' };
/** Set while baking a winter map so shared props (pines, bluff lips) frost over. */
let SNOWY = false;
/** Set while baking a Theater 4 (scorched Rhineland) map. */
let ASHEN = false;

const GROUND_LOOK: Record<StageTheme, { base: string; tints: string[] }> = {
  coast: { base: PALETTE.olive, tints: [PALETTE.oliveLight, PALETTE.oliveDark, '#59603F', '#4F5A3E', '#5E5A3E'] },
  bocage: { base: PALETTE.olive, tints: [PALETTE.oliveLight, PALETTE.oliveDark, '#596A42', '#4F5A3E', '#64704A'] },
  bluff: { base: '#4F5843', tints: ['#67705A', '#414A3A', '#5B5B44', '#47523F', '#6A6750'] },
  town: { base: '#6A675B', tints: ['#7B7667', '#5C5A50', '#6F6958', '#565B4F', '#807969'] },
  forest: { base: '#38452F', tints: ['#46563B', '#2C3827', '#40503A', '#33412D', '#4C5A3D'] },
  river: { base: '#465440', tints: ['#56654B', '#374536', '#4F5C43', '#3D4B39', '#5E6A4B'] },
  marsh: { base: '#475547', tints: ['#586653', '#374638', '#4F604D', '#3C4A3D', '#606E55'] },
  night: { base: '#2E3A34', tints: ['#37453E', '#25312C', '#33413A', '#2A3832', '#3E4B42'] },
  winter: { base: '#C7CFD3', tints: [SNOW.lit, SNOW.bright, '#B6C1C7', SNOW.shade, '#D3DADD'] },
  industrial: { base: '#5A5348', tints: ['#6E665A', '#463F37', '#7A7468', '#6A5648', '#3E3832'] },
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
    // Snowfields merge softly: no hedge ink and no furrows under the snow.
    const soft = SNOWY;
    ctx.globalAlpha = soft ? 0 : 0.22;
    if (!soft) inkStroke(ctx, 1.2);
    // Furrows in some fields.
    if (rng.chance(0.45) && !soft) {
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
    ctx.fillStyle = SNOWY ? (dark ? SNOW.shade : SNOW.bright) : ASHEN ? (dark ? '#2E2924' : '#8A8070') : dark ? PALETTE.oliveDark : PALETTE.oliveLight;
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
      ctx.fillStyle = rgba(SNOWY ? '#FFFFFF' : ASHEN ? '#CFC3A8' : '#C9D2A0', SNOWY ? a * 1.6 : a);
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
  const grassCount = SNOWY ? 60 : ASHEN ? 50 : stage.theme === 'town' ? 70 : stage.theme === 'forest' ? 150 : 220;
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
      ctx.strokeStyle = rgba(SNOWY ? '#9C8F6A' : '#8E9C62', 0.8);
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
    ctx.fillStyle = SNOWY ? rgba(SNOW.deep, 0.32) : rgba(PALETTE.mud, 0.55);
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = SNOWY ? rgba(SNOW.bright, 0.6) : rgba(PALETTE.mudLight, 0.45);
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
    ctx.globalAlpha = rng.range(0.18, 0.4) * (SNOWY ? 0.45 : 1);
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

/**
 * Polygon of everything on the sea side of a polyline shifted `off` px toward
 * the land (off < 0 shifts seaward). The line runs with the sea on its +normal.
 */
function seaSide(line: Vec2[], off: number): Vec2[] {
  const shifted = line.map((p, i) => {
    const a = line[Math.max(0, i - 1)];
    const b = line[Math.min(line.length - 1, i + 1)];
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    return { x: p.x + Math.sin(ang) * off, y: p.y - Math.cos(ang) * off };
  });
  const f = shifted[0];
  const l = shifted[shifted.length - 1];
  const ang0 = Math.atan2(line[1].y - line[0].y, line[1].x - line[0].x);
  const angN = Math.atan2(l.y - line[line.length - 2].y, l.x - line[line.length - 2].x);
  const far = 3000;
  return [
    ...shifted,
    { x: l.x - Math.sin(angN) * far, y: l.y + Math.cos(angN) * far },
    { x: f.x - Math.sin(ang0) * far, y: f.y + Math.cos(ang0) * far },
  ];
}

function polyPathV(ctx: Ctx, pts: Vec2[]): void {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
}

function drawCoast(ctx: Ctx, coast: CoastSpec, rng: Rng): void {
  const line = coastLine(coast);

  // Beach sand band: everything within 72 px landward of the waterline.
  polyPathV(ctx, seaSide(line, 72));
  ctx.fillStyle = PALETTE.sand;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.globalAlpha = 0.12;
  ctx.fillStyle = halftone(ctx, PALETTE.mud, 5, 1);
  ctx.fillRect(BLEED.x, BLEED.y, BLEED.w, BLEED.h);
  ctx.globalAlpha = 1;
  ctx.restore();
  // Ink line where the dune grass meets the sand.
  const dune = seaSide(line, 72).slice(0, line.length);
  ctx.beginPath();
  dune.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  inkStroke(ctx, 2);

  // Sea: flat base, halftone, then swell lines parallel to the waterline.
  const sea = seaSide(line.map((p) => ({ x: p.x + rng.range(-2, 2), y: p.y + rng.range(-2, 2) })), 0);
  polyPathV(ctx, sea);
  ctx.fillStyle = PALETTE.sea;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.globalAlpha = 0.25;
  ctx.fillStyle = halftone(ctx, PALETTE.slate, 6, 1.6);
  ctx.fillRect(BLEED.x, BLEED.y, BLEED.w, BLEED.h);
  ctx.globalAlpha = 1;
  for (let k = 1; k < 9; k++) {
    const swell = seaSide(line, -k * 30).slice(0, line.length);
    ctx.beginPath();
    swell.forEach((p, i) => {
      const px = p.x + rng.range(-5, 5);
      const py = p.y + rng.range(-5, 5);
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    });
    ctx.setLineDash([rng.range(20, 50), rng.range(14, 30)]);
    inkStroke(ctx, 1.4, rgba(PALETTE.parchment, 0.35 - k * 0.025));
  }
  ctx.setLineDash([]);
  ctx.restore();
  // Surf foam on the waterline.
  ctx.beginPath();
  line.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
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
  const cobbled = stage.theme === 'industrial';
  const paved = stage.theme === 'town' || stage.theme === 'night' || cobbled;
  const winter = stage.theme === 'winter';
  const roadBase = winter ? '#5A4B3D' : cobbled ? '#625D54' : paved ? (stage.theme === 'night' ? '#4B463B' : '#726C5E') : PALETTE.mud;
  const roadLight = winter ? '#8C8378' : cobbled ? '#7E786C' : paved ? (stage.theme === 'night' ? '#5B5547' : '#898271') : PALETTE.mudLight;
  const roadDark = winter ? '#3A3028' : cobbled ? '#3E3A34' : paved ? (stage.theme === 'night' ? '#37332C' : '#565247') : PALETTE.mudDark;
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
      for (let d = 0; d < runLength(pts); d += cobbled ? 4 : 13) {
        const smp = sampleRun(pts, d);
        const off = rng.range(-stage.roadWidth + 6, stage.roadWidth - 6);
        const px = smp.x - Math.sin(smp.angle) * off;
        const py = smp.y + Math.cos(smp.angle) * off;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(smp.angle + rng.range(-0.2, 0.2));
        ctx.globalAlpha = cobbled ? 0.32 : 0.2;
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

// ── Entry structures: beached LCVPs only ────────────────────────────────────

/**
 * Inland roads come from beyond the sheet and draw nothing. On a coastal stage
 * every lane that starts on screen starts inside the open ramp of a beached
 * Higgins boat sitting in the surf.
 */
function drawEntries(ctx: Ctx, stage: StageDef, paths: PathSpline[]): void {
  if (stage.entry !== 'landing-craft' || !stage.coast) return;
  const rw = stage.roadWidth;
  const placed: Vec2[] = [];
  for (const p of paths) {
    const s = p.sample(0);
    if (s.x < 0 || s.x > 1280 || s.y < 0 || s.y > 720) continue;
    if (placed.some((q) => Math.hypot(q.x - s.x, q.y - s.y) < rw * 1.6)) continue;
    placed.push(s);
    // The boat lies square to the surf, bow pointing up the beach.
    const lw = landward(stage.coast.side);
    drawLandingCraft(ctx, s.x, s.y, Math.atan2(lw.y, lw.x), (rw / 20) * 1.3);
  }
}

const LCVP_LIT = '#56636F';
const LCVP_DARK = '#3B4652';
const LCVP_WOOD = '#7A5A3A';
const WET_SAND = '#C8B88E';

/**
 * LCVP (Higgins boat) beached at the waterline, drawn through the shared 2.5D
 * projector so the hull has real volume at any beach orientation. Local frame:
 * +x toward the land, +y to starboard, +z up; the origin is the lowered ramp's
 * lip on the wet sand, which is exactly where the lane's first point sits.
 */
function drawLandingCraft(ctx: Ctx, x: number, y: number, heading: number, k: number): void {
  const v = view(x, y, heading, 0.62);
  const S = (n: number) => n * k;
  const HW = S(13);
  const STERN = S(-72);
  const BOW = S(-18);
  const H = S(13);
  const P = (px: number, py: number, pz = 0) => proj(v, px, py, pz);

  // ── Pass 1: grounding — wet sand under the ramp, contact shadow, surf and wake.
  ctx.save();
  const [sx, sy] = P(S(-6), 0);
  ellipse(ctx, sx, sy, S(26), S(12), 0);
  ctx.fillStyle = rgba(shade(WET_SAND, -0.28), 0.55);
  ctx.fill();
  const hullPoly = [P(STERN, -HW - 3), P(BOW, -HW - 3), P(BOW, HW + 3), P(STERN, HW + 3)];
  ctx.beginPath();
  hullPoly.forEach(([px, py], i) => (i ? ctx.lineTo(px + 4, py + 5) : ctx.moveTo(px + 4, py + 5)));
  ctx.closePath();
  ctx.fillStyle = 'rgba(20, 20, 19, 0.35)';
  ctx.fill();
  // White foam wake curling round the transom, and surf lines along both sides.
  for (let i = 0; i < 4; i++) {
    const r = S(16 + i * 7);
    ctx.beginPath();
    for (let a = -1.9; a <= 1.9; a += 0.15) {
      const [px, py] = P(STERN - Math.cos(a) * r * 0.55, Math.sin(a) * (HW + r * 0.5));
      if (a === -1.9) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.lineWidth = 2.4 - i * 0.4;
    ctx.strokeStyle = rgba('#F4EEDB', 0.85 - i * 0.18);
    ctx.stroke();
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = rgba(INK, 0.4 - i * 0.08);
    ctx.stroke();
  }
  for (const side of [-1, 1]) {
    ctx.beginPath();
    const [a0, a1] = P(STERN + S(6), side * (HW + S(4)));
    const [b0, b1] = P(BOW - S(4), side * (HW + S(3)));
    ctx.moveTo(a0, a1);
    ctx.lineTo(b0, b1);
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = rgba('#F4EEDB', 0.7);
    ctx.stroke();
  }
  ctx.restore();

  // ── Hull: floor, far walls, cargo-bay ribs, coxswain shield, near walls.
  const floorZ = S(2);
  const walls = [
    { x0: STERN, x1: STERN + S(3), y0: -HW, y1: HW, n: [-1, 0] as const }, // transom
    { x0: STERN, x1: BOW, y0: -HW, y1: -HW + S(2.4), n: [0, -1] as const }, // port side
    { x0: STERN, x1: BOW, y0: HW - S(2.4), y1: HW, n: [0, 1] as const }, // starboard side
  ];
  const near = (w: (typeof walls)[number]) => facing(v, w.n[0], w.n[1], 0);
  // Outer hull bottom wrap so the far walls sit on something solid.
  box(ctx, v, STERN, BOW, -HW, HW, 0, floorZ, LCVP_DARK, 1.6);
  for (const w of walls.filter((w) => !near(w))) box(ctx, v, w.x0, w.x1, w.y0, w.y1, 0, H, LCVP_LIT, 1.8);
  // Wooden cargo deck with transverse ribs (1 px ink grain).
  const deck: P3[] = [[STERN + S(3), -HW + S(2.4), floorZ], [BOW, -HW + S(2.4), floorZ], [BOW, HW - S(2.4), floorZ], [STERN + S(3), HW - S(2.4), floorZ]];
  face(ctx, v, deck, [0, 0, 1], LCVP_WOOD, 1.2, false);
  if (!SILHOUETTE.on) {
    for (let rx = STERN + S(8); rx < BOW - S(2); rx += S(6)) {
      const [a0, a1] = P(rx, -HW + S(2.6), floorZ);
      const [b0, b1] = P(rx, HW - S(2.6), floorZ);
      ctx.beginPath();
      ctx.moveTo(a0, a1);
      ctx.lineTo(b0, b1);
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = shade(LCVP_WOOD, -0.35);
      ctx.stroke();
      ctx.lineWidth = 0.6;
      ctx.strokeStyle = rgba('#E8C99A', 0.5);
      ctx.beginPath();
      ctx.moveTo(a0 - 1, a1 - 1);
      ctx.lineTo(b0 - 1, b1 - 1);
      ctx.stroke();
    }
  }
  // Coxswain's station: armoured shield at the stern quarter, wheel behind it.
  box(ctx, v, STERN + S(6), STERN + S(9), HW - S(11), HW - S(3), floorZ, H + S(7), LCVP_DARK, 1.5, shade(LCVP_LIT, 0.08));
  pipe(ctx, v, [STERN + S(5), HW - S(7), H + S(1)], [STERN + S(5), HW - S(7), H + S(3)], 1.2, '#2B2A26');
  // .30 cal pintles on the gunwales.
  for (const side of [-1, 1]) pipe(ctx, v, [STERN + S(14), side * (HW - S(1)), H], [STERN + S(24), side * (HW - S(1)), H + S(2)], 1.4, '#2B2A26');
  for (const w of walls.filter(near)) {
    box(ctx, v, w.x0, w.x1, w.y0, w.y1, 0, H, LCVP_LIT, 1.8);
    if (!SILHOUETTE.on && w.n[1] !== 0) {
      // Riveted strake line along the near side.
      const zz = H * 0.55;
      for (let rx = STERN + S(4); rx < BOW; rx += S(5)) {
        const [px, py] = P(rx, w.n[1] * HW, zz);
        ctx.beginPath();
        ctx.arc(px, py, 0.6, 0, Math.PI * 2);
        ctx.fillStyle = rgba(INK, 0.7);
        ctx.fill();
      }
    }
  }
  // Bow frame posts either side of the ramp hinge.
  for (const side of [-1, 1]) box(ctx, v, BOW - S(3), BOW, side * HW - (side > 0 ? S(4) : 0), side * HW + (side < 0 ? S(4) : 0), 0, H + S(1), LCVP_DARK, 1.5);

  // ── Lowered steel ramp resting on the wet sand, cleats across it.
  const ramp: P3[] = [[BOW, -HW + S(1.5), S(4)], [0, -HW + S(2.5), 0], [0, HW - S(2.5), 0], [BOW, HW - S(1.5), S(4)]];
  face(ctx, v, ramp, [0.22, 0, 1], '#4E5A66', 1.8, false);
  if (!SILHOUETTE.on) {
    for (let f = 0.15; f < 0.95; f += 0.14) {
      const rx = BOW + (0 - BOW) * f;
      const rz = S(4) * (1 - f);
      const [a0, a1] = P(rx, -HW + S(3), rz);
      const [b0, b1] = P(rx, HW - S(3), rz);
      ctx.beginPath();
      ctx.moveTo(a0, a1);
      ctx.lineTo(b0, b1);
      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba(INK, 0.6);
      ctx.stroke();
    }
    // Hinge chains up to the bow posts.
    for (const side of [-1, 1]) {
      const [a0, a1] = P(BOW, side * (HW - S(2)), H);
      const [b0, b1] = P(S(-8), side * (HW - S(2.5)), S(2));
      ctx.beginPath();
      ctx.moveTo(a0, a1);
      ctx.quadraticCurveTo((a0 + b0) / 2, Math.max(a1, b1) + 3, b0, b1);
      ctx.setLineDash([1.5, 1.5]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.setLineDash([]);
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

/**
 * Procedural decor for a stage. Seeded from the stage alone (never from the
 * bake's running RNG) so scripts/map-audit.ts reproduces it exactly.
 */
export function scatterProps(stage: StageDef, paths: PathSpline[]): PropDef[] {
  const rng = new Rng(stage.seed ^ 0x5ca7);
  if (stage.theme === 'winter') return winterScatter(stage, paths, rng);
  if (stage.theme === 'industrial') return industrialScatter(stage, paths, rng);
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
    winter: ['pinecluster', 'pine', 'pine', 'rocks', 'crater', 'stonewall'],
    industrial: ['scorched', 'crater', 'rubble'],
  };
  const kinds = KIND_SETS[stage.theme];
  const target = stage.theme === 'forest' ? 56 : stage.theme === 'town' || stage.theme === 'night' ? 30 : 48;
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
    const sc = rng.range(0.7, 1.15);
    if (stage.coast) {
      const depth = seaDepth(stage.coast, p);
      const beachy = depth > -60;
      if (depth > -14) continue; // nothing in the water
      if (beachy) kind = rng.chance(0.6) ? 'hedgehog' : 'wire';
      else if (kind === 'hedgehog') kind = 'crater';
    }
    if (!decorClear(stage, paths, p, kind, sc)) continue;
    out.push({ kind, x, y, r: rng.range(-0.5, 0.5), s: sc });
  }
  return out;
}


// ── Theater 4: scorched Rhineland ground and composed industrial dressing ───

/**
 * Burn scars, brick-dust drifts and shell-pocked ground baked under the
 * roads: stepped flat washes (no gradients) with halftone in the darkest.
 */
function drawScorchedGround(ctx: Ctx, rng: Rng): void {
  const { x, y, w, h } = BLEED;
  const dots = halftone(ctx, INK, 6, 1.1);
  for (let i = 0; i < 26; i++) {
    const cx = rng.range(x, x + w);
    const cy = rng.range(y, y + h);
    const r = rng.range(40, 110);
    blob(ctx, cx, cy, r, r * rng.range(0.45, 0.75), rng, 0.35, 18);
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = '#2A2521';
    ctx.fill();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = dots;
    ctx.fill();
    blob(ctx, cx - r * 0.1, cy - r * 0.08, r * 0.55, r * 0.3, rng, 0.35, 14);
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = '#1E1A17';
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  // Brick-dust drifts blown off the ruins.
  for (let i = 0; i < 14; i++) {
    blob(ctx, rng.range(x, x + w), rng.range(y, y + h), rng.range(50, 120), rng.range(24, 50), rng, 0.3, 16);
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#8C5A44';
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  // Shell pocks: small inked rings with a dark pit.
  for (let i = 0; i < 90; i++) {
    const px = rng.range(x, x + w);
    const py = rng.range(y, y + h);
    const r = rng.range(2.5, 6);
    ellipse(ctx, px, py, r, r * 0.6);
    ctx.fillStyle = rgba('#1E1A17', 0.4);
    ctx.fill();
    ctx.strokeStyle = rgba('#9A9080', 0.45);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(px - 0.6, py - 0.5, r + 1.4, r * 0.6 + 1, 0, Math.PI, Math.PI * 2);
    ctx.stroke();
  }
}

const IND_R: Partial<Record<PropKind, number>> = {
  factory: 64, yard: 56, scorched: 48, girders: 32, rail: 60, crater: 24, rubble: 24, teeth: 30,
  streetbarricade: 38, crates: 20, buriedwreck: 34, bunker: 48, ruin: 50, wire: 38, sandbags: 34,
  cobbles: 30, streetlamp: 8, barrels: 16, hedgerow: 50, rocks: 18,
};

/**
 * Industrial maps are dressed as districts, not confetti: factory blocks and
 * concrete yards hold the borders, scorched stands cluster in the gaps,
 * girder heaps and crates sit by the road, and craters come in strings.
 */
function industrialScatter(stage: StageDef, paths: PathSpline[], rng: Rng): PropDef[] {
  const out: PropDef[] = [];
  const rw = stage.roadWidth;
  const rivers = riverLines(stage);
  const bluffs = (stage.relief?.bluffs ?? []).map((b) => catmull(b, 8));
  const roadDist = (p: Vec2): number => Math.min(...paths.map((pp) => pp.nearest(p).dist));
  const free = (p: Vec2, r: number, roadGap = 20): boolean => {
    if (p.x < BLEED.x + 10 || p.x > BLEED.x + BLEED.w - 10 || p.y < BLEED.y + 10 || p.y > BLEED.y + BLEED.h - 10) return false;
    if (roadDist(p) < rw + roadGap + r * 0.8) return false;
    if (rivers.some((rv) => distToPoly(p, rv.pts) < rv.w / 2 + 20 + r * 0.8)) return false;
    if (bluffs.some((b) => distToPoly(p, b) < 30 + r * 0.5)) return false;
    if (stage.pads.some((pad) => Math.hypot(pad.x - p.x, (pad.y - p.y) * 1.3) < 58 + r)) return false;
    return ![...stage.props, ...out].some((o) => Math.hypot(o.x - p.x, o.y - p.y) < (IND_R[o.kind] ?? 18) + r + 4);
  };
  const add = (kind: PropKind, p: Vec2, r = 0, s = 1, roadGap = 20): boolean => {
    if (!free(p, (IND_R[kind] ?? 18) * s, roadGap)) return false;
    if (!decorClear(stage, paths, p, kind, s)) return false;
    out.push({ kind, x: Math.round(p.x), y: Math.round(p.y), r, s });
    return true;
  };
  const anywhere = (): Vec2 => ({ x: rng.range(-120, 1400), y: rng.range(-90, 810) });
  const border = (): Vec2 => {
    const edge = rng.int(0, 3);
    const depth = rng.range(-80, 70);
    return edge === 0 ? { x: depth, y: rng.range(-60, 780) } : edge === 1 ? { x: 1280 - depth, y: rng.range(-60, 780) } : edge === 2 ? { x: rng.range(-80, 1360), y: depth * 0.8 } : { x: rng.range(-80, 1360), y: 720 - depth * 0.8 };
  };
  const place = (kind: PropKind, count: number, where: () => Vec2, sMin: number, sMax: number, rot = 0): void => {
    let n = 0;
    for (let t = 0; t < 500 && n < count; t++) if (add(kind, where(), rng.range(-rot, rot), rng.range(sMin, sMax))) n++;
  };
  // Districts first (largest footprint), then the in-between ground.
  place('factory', 5, border, 0.85, 1.1);
  place('yard', 5, anywhere, 0.8, 1.05);
  place('rail', 2, anywhere, 0.9, 1.1, 0.25);
  // Roadside vignettes.
  for (const [kind, count, off] of [['girders', 3, 30], ['crates', 2, 26], ['buriedwreck', 1, 40]] as [PropKind, number, number][]) {
    let n = 0;
    for (let tries = 0; tries < 80 && n < count; tries++) {
      const p = rng.pick(paths);
      const smp = p.sample(p.length * rng.range(0.1, 0.9));
      if (smp.x < 30 || smp.x > 1250 || smp.y < 30 || smp.y > 690) continue;
      const side = rng.chance(0.5) ? 1 : -1;
      const off2 = side * (rw + off + rng.range(0, 30));
      if (add(kind, { x: smp.x - Math.sin(smp.angle) * off2, y: smp.y + Math.cos(smp.angle) * off2 }, rng.range(-0.4, 0.4), rng.range(0.9, 1.1))) n++;
    }
  }
  // Scorched stands: always clusters, never lone trees.
  place('scorched', 12, () => (rng.chance(0.5) ? border() : anywhere()), 0.85, 1.2);
  // Crater strings: a stick of bombs walks across the ground.
  for (let k = 0; k < 4; k++) {
    const a = anywhere();
    const ang = rng.range(0, Math.PI * 2);
    for (let i = 0; i < 4; i++) add('crater', { x: a.x + Math.cos(ang) * i * 54, y: a.y + Math.sin(ang) * i * 40 }, 0, rng.range(0.75, 1.1));
  }
  place('rubble', 6, anywhere, 0.8, 1.2);
  return out;
}

// ── Winter: composed set dressing and snowfield texture ─────────────────────

const WINTER_R: Partial<Record<PropKind, number>> = {
  copse: 54, spruce: 14, stormpine: 16, snag: 12, scrub: 14, teeth: 30, buriedwreck: 34, crates: 20,
  signpost: 12, farmruin: 50, crater: 26, rocks: 18, pinecluster: 46, stonewall: 34, burnedhouse: 46,
  wreck: 26, telegraph: 8, barrels: 16, wire: 38, pine: 14,
};

/**
 * Winter maps are dressed as scenes, not confetti: signposts at every fork,
 * dragon's teeth guarding bridge approaches and forks, wrecks and crates by
 * the road, a farm ruin or two, then copses along the borders and the empty
 * ground, with single trees fringing them.
 */
function winterScatter(stage: StageDef, paths: PathSpline[], rng: Rng): PropDef[] {
  const out: PropDef[] = [];
  const rw = stage.roadWidth;
  const rivers = riverLines(stage);
  const placed = (): { x: number; y: number; r: number }[] => [
    ...stage.props.map((o) => ({ x: o.x, y: o.y, r: WINTER_R[o.kind] ?? 18 })),
    ...out.map((o) => ({ x: o.x, y: o.y, r: WINTER_R[o.kind] ?? 18 })),
  ];
  const roadDist = (p: Vec2): number => Math.min(...paths.map((pp) => pp.nearest(p).dist));
  const free = (p: Vec2, r: number, roadGap = 22, padGap = 60): boolean => {
    if (p.x < BLEED.x + 10 || p.x > BLEED.x + BLEED.w - 10 || p.y < BLEED.y + 10 || p.y > BLEED.y + BLEED.h - 10) return false;
    if (roadDist(p) < rw + roadGap + r * 0.8) return false;
    if (rivers.some((rv) => distToPoly(p, rv.pts) < rv.w / 2 + 22 + r * 0.8)) return false;
    if (stage.pads.some((pad) => Math.hypot(pad.x - p.x, (pad.y - p.y) * 1.3) < padGap + r)) return false;
    return !placed().some((o) => Math.hypot(o.x - p.x, o.y - p.y) < o.r + r + 4);
  };
  const add = (kind: PropKind, p: Vec2, r = 0, s = 1): boolean => {
    const small = kind === 'signpost';
    if (!free(p, (WINTER_R[kind] ?? 18) * s, small ? 6 : 22, small ? 44 : 60)) return false;
    if (!decorClear(stage, paths, p, kind, s)) return false;
    out.push({ kind, x: Math.round(p.x), y: Math.round(p.y), r, s });
    return true;
  };
  const beside = (smp: { x: number; y: number; angle: number }, off: number): Vec2 => ({
    x: smp.x - Math.sin(smp.angle) * off,
    y: smp.y + Math.cos(smp.angle) * off,
  });

  // Forks and merges: where one lane parts from (or joins) another.
  const junctions: { x: number; y: number; angle: number; path: number; d: number }[] = [];
  paths.forEach((p, i) => {
    let prev: boolean | null = null;
    for (let d = 0; d <= p.length; d += 6) {
      const s = p.sample(d);
      const shared = paths.some((o, j) => j !== i && o.nearest(s).dist < rw * 0.5);
      if (prev !== null && shared !== prev && s.x > 0 && s.x < 1280 && s.y > 0 && s.y < 720) {
        if (!junctions.some((q) => Math.hypot(q.x - s.x, q.y - s.y) < 70)) junctions.push({ ...s, path: i, d });
      }
      prev = shared;
    }
  });
  for (const j of junctions) {
    let ok = false;
    for (const back of [0, 24, -24, 48, -48]) {
      const smp = paths[j.path].sample(Math.max(0, Math.min(paths[j.path].length, j.d + back)));
      for (const side of [1, -1]) {
        if (add('signpost', beside(smp, side * (rw + 16)), side * (j.x < 640 ? 1 : -1))) {
          ok = true;
          break;
        }
      }
      if (ok) break;
    }
  }

  // Bridge approaches: dragon's teeth staggered beside the road, on the near bank.
  const anchors: { x: number; y: number; angle: number }[] = [];
  paths.forEach((p) => {
    let wet = false;
    for (let d = 0; d <= p.length; d += 6) {
      const s = p.sample(d);
      const now = rivers.some((rv) => distToPoly(s, rv.pts) < rv.w / 2 + 7);
      if (now !== wet) {
        // Both bank approaches: before the span on entry, beyond it on exit.
        for (const gap of [70, 110, 150, 190]) {
          const at = p.sample(Math.max(0, Math.min(p.length, now ? d - gap : d + gap)));
          if (at.x > 20 && at.x < 1260 && at.y > 20 && at.y < 700) anchors.push(at);
        }
      }
      wet = now;
    }
  });
  for (const j of junctions) {
    const p = paths[j.path];
    for (const gap of [90, 140, 190]) anchors.push(p.sample(Math.max(0, j.d - gap)));
  }
  let teeth = 0;
  const lines: Vec2[] = [];
  for (const a of anchors) {
    if (teeth >= 3) break;
    if (lines.some((q) => Math.hypot(q.x - a.x, q.y - a.y) < 160)) continue;
    let ok = false;
    for (const off of [40, 56, 72]) {
      for (const side of rng.chance(0.5) ? [1, -1] : [-1, 1]) {
        if (add('teeth', beside(a, side * (rw + off)), a.angle + rng.range(-0.08, 0.08), rng.range(0.9, 1.05))) {
          ok = true;
          break;
        }
      }
      if (ok) break;
    }
    if (ok) {
      teeth++;
      lines.push(a);
    }
  }

  // Roadside vignettes: buried half-tracks, spilled crates, farmstead ruins.
  const roadside: [PropKind, number, number][] = [['buriedwreck', 2, 40], ['crates', 2, 30], ['farmruin', 1, 64]];
  for (const [kind, count, off] of roadside) {
    let n = 0;
    for (let tries = 0; tries < 60 && n < count; tries++) {
      const p = rng.pick(paths);
      const smp = p.sample(p.length * rng.range(0.12, 0.88));
      if (smp.x < 30 || smp.x > 1250 || smp.y < 30 || smp.y > 690) continue;
      const side = rng.chance(0.5) ? 1 : -1;
      if (add(kind, beside(smp, side * (rw + off + rng.range(0, 30))), rng.range(-0.5, 0.5), rng.range(0.9, 1.1))) n++;
    }
  }

  // Copses: hug the sheet borders and fill the empty ground between roads.
  let copses = 0;
  for (let tries = 0; tries < 900 && copses < 13; tries++) {
    const border = tries % 3 !== 2;
    let x: number;
    let y: number;
    if (border) {
      const edge = rng.int(0, 3);
      const t = rng.range(-80, 1360);
      const depth = rng.range(-90, 90);
      x = edge === 0 ? depth : edge === 1 ? 1280 - depth : t;
      y = edge === 2 ? depth * 0.8 : edge === 3 ? 720 - depth * 0.8 : rng.range(-60, 780);
      if (edge >= 2) x = t;
    } else {
      x = rng.range(40, 1240);
      y = rng.range(40, 680);
    }
    const p = { x, y };
    if (roadDist(p) < 100) continue;
    if (add('copse', p, 0, rng.range(0.85, 1.25))) copses++;
  }

  // Singles: trees and scrub fringing the copses, a few craters and rocks.
  const fringe: PropKind[] = ['spruce', 'spruce', 'stormpine', 'snag', 'scrub', 'scrub'];
  const copseList = out.filter((o) => o.kind === 'copse');
  let singles = 0;
  for (let tries = 0; tries < 1400 && singles < 34; tries++) {
    let p: Vec2;
    if (copseList.length && rng.chance(0.65)) {
      const c = rng.pick(copseList);
      const a = rng.range(0, Math.PI * 2);
      const d = rng.range(62, 96) * (c.s ?? 1);
      p = { x: c.x + Math.cos(a) * d, y: c.y + Math.sin(a) * d * 0.55 };
    } else {
      p = { x: rng.range(BLEED.x + 30, BLEED.x + BLEED.w - 30), y: rng.range(BLEED.y + 30, BLEED.y + BLEED.h - 30) };
    }
    const kind = rng.chance(0.82) ? rng.pick(fringe) : rng.chance(0.5) ? 'rocks' : 'crater';
    if (add(kind, p, rng.range(-0.4, 0.4), kind === 'crater' || kind === 'rocks' ? rng.range(0.7, 1) : rng.range(0.75, 1.35))) singles++;
  }
  return out;
}

/**
 * Snowfield texture under the props: frozen tyre tracks across open ground,
 * wind-drift ridges with lee-side hatching, and drifted road embankments.
 */
function drawWinterTracks(ctx: Ctx, stage: StageDef, rng: Rng): void {
  const rivers = riverLines(stage);
  const dry = (p: Vec2): boolean => !rivers.some((r) => distToPoly(p, r.pts) < r.w / 2 + 14);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Tyre tracks: a pair of ruts with tread ticks, mud showing through.
  for (let k = 0; k < 4; k++) {
    const x0 = rng.range(-100, 1380);
    const y0 = rng.range(-80, 800);
    const a = rng.range(0, Math.PI * 2);
    const ctrl: Vec2[] = [];
    let ang = a;
    let x = x0;
    let y = y0;
    for (let i = 0; i < 5; i++) {
      ctrl.push({ x, y });
      ang += rng.range(-0.5, 0.5);
      x += Math.cos(ang) * 130;
      y += Math.sin(ang) * 130;
    }
    const pts = catmull(ctrl, 6);
    for (const off of [-5.5, 5.5]) {
      for (let i = 1; i < pts.length; i++) {
        const p0 = pts[i - 1];
        const p1 = pts[i];
        if (!dry(p0) || !dry(p1)) continue;
        const ang2 = Math.atan2(p1.y - p0.y, p1.x - p0.x);
        const nx = -Math.sin(ang2) * off;
        const ny = Math.cos(ang2) * off;
        ctx.beginPath();
        ctx.moveTo(p0.x + nx, p0.y + ny);
        ctx.lineTo(p1.x + nx, p1.y + ny);
        ctx.lineWidth = 3.2;
        ctx.strokeStyle = rgba(SNOW.shade, 0.7);
        ctx.stroke();
        if (i % 3 === 0) {
          ctx.beginPath();
          ctx.moveTo(p0.x + nx * 1.25, p0.y + ny * 1.25);
          ctx.lineTo(p0.x + nx * 0.75, p0.y + ny * 0.75);
          ctx.lineWidth = 1;
          ctx.strokeStyle = rgba(INK, 0.45);
          ctx.stroke();
        }
        if (i % 7 === 0) {
          ctx.beginPath();
          ctx.moveTo(p0.x + nx, p0.y + ny);
          ctx.lineTo(p1.x + nx, p1.y + ny);
          ctx.lineWidth = 1.6;
          ctx.strokeStyle = rgba('#5A4B3D', 0.55);
          ctx.stroke();
        }
      }
    }
  }
  // Wind-drift ridges across the open snow: lit crest, ink line, lee hatching.
  for (let k = 0; k < 12; k++) {
    const cx = rng.range(-120, 1400);
    const cy = rng.range(-100, 820);
    const len = rng.range(60, 140);
    const tilt = rng.range(-0.5, 0.5);
    const bow = rng.range(3, 9) * (rng.chance(0.5) ? 1 : -1);
    const P: Vec2[] = [];
    for (let i = 0; i <= 14; i++) {
      const f = i / 14 - 0.5;
      P.push({
        x: cx + Math.cos(tilt) * f * len - Math.sin(tilt) * (-bow * (1 - 4 * f * f)),
        y: cy + Math.sin(tilt) * f * len + Math.cos(tilt) * (-bow * (1 - 4 * f * f)),
      });
    }
    if (!P.every(dry)) continue;
    ctx.beginPath();
    P.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.lineWidth = 3;
    ctx.strokeStyle = rgba(SNOW.bright, 0.9);
    ctx.stroke();
    ctx.beginPath();
    P.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y + 1.6) : ctx.moveTo(p.x, p.y + 1.6)));
    ctx.lineWidth = 0.9;
    ctx.strokeStyle = rgba(INK, 0.45);
    ctx.stroke();
    ctx.strokeStyle = rgba(INK, 0.22);
    ctx.lineWidth = 0.8;
    for (let i = 2; i < P.length - 2; i++) {
      const l = 5 + (1 - Math.abs(i / 14 - 0.5) * 2) * 5;
      ctx.beginPath();
      ctx.moveTo(P[i].x, P[i].y + 3);
      ctx.lineTo(P[i].x - 3, P[i].y + 3 + l);
      ctx.stroke();
      if (i % 2 === 0) {
        ctx.beginPath();
        ctx.moveTo(P[i].x - 4, P[i].y + 4);
        ctx.lineTo(P[i].x + 1, P[i].y + 4 + l * 0.7);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

/** Drifted embankments along the roads: broken snow ridges and lee hatching. */
function drawWinterEmbankments(ctx: Ctx, stage: StageDef, paths: PathSpline[], rng: Rng): void {
  const rw = stage.roadWidth;
  const rivers = riverLines(stage);
  ctx.save();
  ctx.lineCap = 'round';
  for (const pts of uniqueRuns(paths)) {
    const L = runLength(pts);
    for (const side of [-1, 1]) {
      let d = rng.range(0, 30);
      while (d < L) {
        const segLen = rng.range(26, 60);
        const off = side * (rw + rng.range(9, 14));
        const line: Vec2[] = [];
        for (let k = 0; k <= segLen; k += 4) {
          const s = sampleRun(pts, d + k);
          const o = off + Math.sin((d + k) * 0.09) * 1.5;
          line.push({ x: s.x - Math.sin(s.angle) * o, y: s.y + Math.cos(s.angle) * o });
        }
        const wet = line.some((p) => rivers.some((r) => distToPoly(p, r.pts) < r.w / 2 + 16));
        const crossing = line.some((p) => paths.some((pp) => pp.nearest(p).dist < rw + 4));
        if (!wet && !crossing && line.length > 2) {
          ctx.beginPath();
          line.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
          ctx.lineWidth = 2.6;
          ctx.strokeStyle = rgba(SNOW.bright, 0.85);
          ctx.stroke();
          // Lee hatching falls away from the road.
          ctx.strokeStyle = rgba(INK, 0.24);
          ctx.lineWidth = 0.8;
          for (let i = 1; i < line.length - 1; i += 1) {
            const s = sampleRun(pts, d + i * 4);
            const nx = -Math.sin(s.angle) * side;
            const ny = Math.cos(s.angle) * side;
            ctx.beginPath();
            ctx.moveTo(line[i].x + nx * 2, line[i].y + ny * 2);
            ctx.lineTo(line[i].x + nx * 8 - 2, line[i].y + ny * 8 + 2);
            ctx.stroke();
          }
        }
        d += segLen + rng.range(18, 50);
      }
    }
  }
  ctx.restore();
}

/** Grounded shadow: a dark contact pool under the base plus a soft hatched throw to the lower-right. */
/** Props that lie flat on the ground plane: baked straight into the terrain. */
export const GROUND_PROPS = new Set<PropKind>([...FLAT_PROPS, 'scorched']);

/** Authored + scattered props in back-to-front order (same list for terrain and sprites). */
function stageProps(stage: StageDef, paths: PathSpline[]): PropDef[] {
  return [...stage.props, ...scatterProps(stage, paths)].sort((a, b) => a.y - b.y);
}

const propSeed = (stage: StageDef, p: PropDef): number => Math.round(p.x * 31 + p.y * 17) ^ stage.seed;

/** A tall prop pre-printed at bake scale, placed in logical coordinates. */
export interface PropSprite {
  img: HTMLCanvasElement;
  /** Top-left and size in logical px. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Foot line used for Y-sorting against towers, units, flags and signs. */
  foot: number;
}

/** Half-extent (logical px, before scale) reserved around each prop kind. */
const SPRITE_R: Partial<Record<PropKind, number>> = {
  telegraph: 280, hedgerow: 180, church: 170, factory: 170, farmhouse: 160, facade: 160,
  burnedhouse: 150, farmruin: 150, ruin: 140, stonewall: 140, barricade: 130, streetbarricade: 130,
  copse: 140, pinecluster: 130, teeth: 140, sandbags: 110,
};

/**
 * Pass 5 material: every prop with height printed to its own trimmed canvas so
 * the renderer can sort it by its foot line with towers, units and flags. A
 * soldier walking behind a ruin is hidden by it; one in front overlaps it.
 */
export function bakePropSprites(stage: StageDef, paths: PathSpline[], scale: number): PropSprite[] {
  SNOWY = stage.theme === 'winter';
  ASHEN = stage.theme === 'industrial';
  setDrift(ASHEN ? 'ash' : 'snow');
  const out: PropSprite[] = [];
  try {
    for (const p of stageProps(stage, paths)) {
      if (GROUND_PROPS.has(p.kind)) continue;
      let R = (SPRITE_R[p.kind] ?? 110) * Math.max(1, p.s ?? 1);
      for (let attempt = 0; attempt < 3; attempt++, R *= 1.6) {
        const sprite = printSprite(stage, p, R, scale);
        if (sprite) {
          out.push(sprite);
          break;
        }
      }
    }
  } finally {
    SNOWY = false;
    ASHEN = false;
    setDrift('snow');
  }
  return out;
}

/** Prints one prop into a (2R)² box; null if the art touched the box edge. */
function printSprite(stage: StageDef, p: PropDef, R: number, scale: number): PropSprite | null {
  const side = Math.ceil(2 * R * scale);
  const c = makeCanvas(side, side);
  const g = ctx2d(c);
  g.setTransform(scale, 0, 0, scale, (R - p.x) * scale, (R - p.y) * scale);
  printPlates(g, () => drawProp(g, p, new Rng(propSeed(stage, p))), 1.3, 1);
  if (stage.theme === 'night') {
    // Same moon grade the terrain gets, confined to the prop's own pixels.
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = rgba('#0A192B', 0.16);
    g.fillRect(0, 0, side, side);
    g.globalCompositeOperation = 'source-over';
  }
  const data = g.getImageData(0, 0, side, side).data;
  let x0 = side, y0 = side, x1 = -1, y1 = -1;
  for (let y = 0; y < side; y++) {
    const row = y * side * 4;
    for (let x = 0; x < side; x++) {
      if (data[row + x * 4 + 3] > 2) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return { img: makeCanvas(1, 1), x: p.x, y: p.y, w: 0, h: 0, foot: p.y };
  if (x0 === 0 || y0 === 0 || x1 === side - 1 || y1 === side - 1) return null;
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const img = makeCanvas(w, h);
  ctx2d(img).drawImage(c, x0, y0, w, h, 0, 0, w, h);
  return { img, x: p.x - R + x0 / scale, y: p.y - R + y0 / scale, w: w / scale, h: h / scale, foot: p.y };
}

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
      if (SNOWY) drawSnowCrater(ctx, 22 * s, rng);
      else drawCrater(ctx, 22 * s, rng);
      break;
    case 'spruce':
      drawSpruce(ctx, s, rng);
      break;
    case 'stormpine':
      drawStormPine(ctx, s, rng);
      break;
    case 'snag':
      drawSnag(ctx, s, rng);
      break;
    case 'scrub':
      drawScrub(ctx, s, rng);
      break;
    case 'copse':
      drawCopse(ctx, s, rng);
      break;
    case 'teeth':
      ctx.rotate(p.r ?? 0);
      drawDragonsTeeth(ctx, s, rng);
      break;
    case 'buriedwreck':
      ctx.rotate((p.r ?? 0) * 0.3);
      drawBuriedWreck(ctx, s, rng);
      break;
    case 'crates':
      drawCrates(ctx, s, rng);
      break;
    case 'signpost':
      drawSignpost(ctx, s, rng, (p.r ?? 0) >= 0 ? [1, -1] : [-1, 1]);
      break;
    case 'farmruin':
      drawFarmRuin(ctx, s, rng);
      break;
    case 'factory':
      drawFactory(ctx, s, rng);
      break;
    case 'girders':
      drawGirders(ctx, s, rng);
      break;
    case 'streetbarricade':
      drawStreetBarricade(ctx, s, rng);
      break;
    case 'rail':
      ctx.rotate(p.r ?? 0);
      drawRail(ctx, s, rng);
      break;
    case 'scorched':
      drawScorched(ctx, s, rng);
      break;
    case 'yard':
      drawYard(ctx, s, rng);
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
    ctx.fillStyle = SNOWY ? '#34443A' : '#46593C';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-sh.w * 0.95, sh.yb - 1);
    ctx.lineTo(0, sh.yt + 2);
    ctx.lineWidth = SNOWY ? 3.2 : 2;
    ctx.strokeStyle = SNOWY ? SNOW.bright : '#687D52';
    ctx.stroke();
    if (SNOWY) {
      // Snow sitting on each tier: a lit cap with a 1 px ink underside.
      ctx.beginPath();
      ctx.moveTo(-sh.w * 0.9, sh.yb - 1.5);
      ctx.quadraticCurveTo(0, sh.yb - 6 * s, sh.w * 0.7, sh.yb - 1);
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = SNOW.lit;
      ctx.stroke();
      ctx.lineWidth = 0.8;
      ctx.strokeStyle = rgba(INK, 0.5);
      ctx.beginPath();
      ctx.moveTo(-sh.w * 0.85, sh.yb + 0.2);
      ctx.quadraticCurveTo(0, sh.yb - 4.4 * s, sh.w * 0.65, sh.yb + 0.4);
      ctx.stroke();
    }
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
  if (!stage.coast) return;
  // Bleed rectangle minus the sea (even-odd), so relief never runs into the water.
  ctx.beginPath();
  ctx.rect(BLEED.x - 10, BLEED.y - 10, BLEED.w + 20, BLEED.h + 20);
  const sea = seaSide(coastLine(stage.coast), 0);
  sea.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  ctx.clip('evenodd');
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
    inkStroke(ctx, SNOWY ? 3.4 : 2.4, SNOWY ? SNOW.bright : '#6E7D4C');
    for (let i = 0; i < pts.length; i += 2) {
      if (f[i] < 0.3 || !rng.chance(0.55)) continue;
      const p = pts[i];
      ctx.beginPath();
      for (let b = 0; b < 3; b++) {
        ctx.moveTo(p.x + b * 1.6 - 1.6, p.y - 1);
        ctx.lineTo(p.x + b * 1.6 - 1.6 + rng.range(-1.5, 1.5), p.y + rng.range(3, 6.5));
      }
      inkStroke(ctx, 1.1, SNOWY ? SNOW.lit : '#4E5C36');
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

/** Banks, water, shelf ice and cel bands of one river (no random detail). */
function paintRiverBody(ctx: Ctx, r: { pts: Vec2[]; w: number }, frozen: boolean): void {
  const P = r.pts;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  strokePath(ctx, P);
  inkStroke(ctx, r.w + 22, frozen ? rgba(SNOW.deep, 0.45) : rgba('#4A3B2C', 0.55));
  strokePath(ctx, P);
  inkStroke(ctx, r.w + 12, frozen ? SNOW.shade : '#5E4C38');
  strokePath(ctx, P);
  inkStroke(ctx, r.w + 5);
  strokePath(ctx, P);
  inkStroke(ctx, r.w, frozen ? '#5E7A8C' : WATER);
  if (frozen) {
    // Shelf ice along both banks. Narrow streams keep a thin rim so the
    // steel-blue channel still reads as water, not a white stripe.
    const narrow = r.w <= 60;
    const iceW = r.w * (narrow ? 0.13 : 0.26);
    const iceC = narrow ? 0.425 : 0.36;
    const edge = narrow ? 0.36 : 0.22;
    for (const side of [-1, 1]) {
      strokePath(ctx, P, side * r.w * iceC);
      inkStroke(ctx, iceW, '#D5E0E6');
      strokePath(ctx, P, side * r.w * edge);
      ctx.setLineDash([9, 4, 3, 5]);
      inkStroke(ctx, 1, rgba(INK, 0.75));
      ctx.setLineDash([]);
    }
  }
  // Cel bands: shaded under the near bank, sky-lit toward the far one.
  strokePath(ctx, P, r.w * 0.28);
  inkStroke(ctx, r.w * 0.28, rgba('#23383D', 0.45));
  strokePath(ctx, P, -r.w * 0.2);
  inkStroke(ctx, r.w * 0.3, rgba('#9DBDBA', 0.5));
  ctx.restore();
}

function drawRivers(ctx: Ctx, stage: StageDef, rng: Rng): void {
  const rivers = riverLines(stage);
  if (!rivers.length) return;
  ctx.save();
  clipLand(ctx, stage);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const r of rivers) {
    const P = r.pts;
    paintRiverBody(ctx, r, stage.theme === 'winter');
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

// ── Spline bridges: decks that follow the road through the crossing ─────────
//
// A bridge is part of the road, not a sticker laid over it. Wherever a lane
// crosses a river, the deck is built along the lane's own centreline: the same
// width as the inked road, cross-planks square to the local tangent, the wheel
// ruts carried straight across, and abutments seated in both banks. Drawn in
// the terrain bake after the water and the road, before anything that moves.

/** One sample of a deck centreline: position, smoothed heading and its normal. */
interface DeckPt {
  x: number;
  y: number;
  /** Unit tangent. */
  tx: number;
  ty: number;
  /** Unit normal (left of travel). */
  nx: number;
  ny: number;
}

interface BridgeSpan {
  pts: DeckPt[];
  river: { pts: Vec2[]; w: number };
}

const DECK_STEP = 2;
/** How far each abutment reaches past the wet bank onto dry ground. */
const ABUT = 12;

interface BridgeLook {
  deck: string;
  planks: [string, string, string];
  seam: string;
  side: string;
  rail: string;
  railLit: string;
  cap: string;
  stone: string;
  stoneLit: string;
  railH: number;
  postH: number;
}

const BRIDGE_LOOK: Record<CrossingKind, BridgeLook> = {
  timber: {
    deck: '#7A5A3A', planks: ['#8C6A44', '#6E5034', '#7A5A3A'], seam: '#2A1B12', side: '#4C3423',
    rail: '#65462E', railLit: '#A57A4C', cap: '#D9B27B', stone: '#857F70', stoneLit: '#A39C8A', railH: 8, postH: 13,
  },
  stone: {
    deck: '#7D7768', planks: ['#8A8475', '#736D60', '#807A6B'], seam: '#3A362F', side: '#6A6558',
    rail: '#948E7E', railLit: '#C9C2AE', cap: '#DED7C2', stone: '#8E897B', stoneLit: '#ABA593', railH: 7, postH: 12,
  },
  steel: {
    deck: '#5F5C52', planks: ['#5A4633', '#4A3A2B', '#54432F'], seam: '#22201C', side: '#3A3D3A',
    rail: '#4E5451', railLit: '#8E968E', cap: '#A9B0A8', stone: '#8B8A80', stoneLit: '#A6A498', railH: 14, postH: 18,
  },
  pontoon: {
    deck: '#7E5E3C', planks: ['#8B6A44', '#6A4C30', '#7A5A3A'], seam: '#2A1B12', side: '#3E2B1C',
    rail: '#5B4128', railLit: '#C99A62', cap: '#C8B07A', stone: '#7A5A3A', stoneLit: '#8C6A44', railH: 5, postH: 8,
  },
  // Ludendorff-style riveted through-truss: tall arched side frames on stone towers.
  truss: {
    deck: '#56534A', planks: ['#4E4C44', '#45433C', '#5A574E'], seam: '#1E1D1A', side: '#33363A',
    rail: '#4A5052', railLit: '#8A938F', cap: '#A3ABA5', stone: '#6E6558', stoneLit: '#968B7A', railH: 30, postH: 44,
  },
  // Gravity dam: the road runs along a poured-concrete crest.
  dam: {
    deck: '#9A9588', planks: ['#99948A', '#87827A', '#928D82'], seam: '#4A463F', side: '#6A665C',
    rail: '#A6A194', railLit: '#C9C3B4', cap: '#D9D3C4', stone: '#8A8578', stoneLit: '#AAA597', railH: 7, postH: 15,
  },
};

/** Find every place a lane runs over water, as a dense centreline with abutments. */
function bridgeSpans(stage: StageDef, paths: PathSpline[]): BridgeSpan[] {
  const out: BridgeSpan[] = [];
  const mids: Vec2[] = [];
  for (const r of riverLines(stage)) {
    for (const p of paths) {
      let start = -1;
      for (let d = 0; d <= p.length; d += DECK_STEP) {
        const s = p.sample(Math.min(d, p.length));
        const wet = distToPoly(s, r.pts) < r.w / 2 + 7;
        if (wet && start < 0) start = d;
        if ((!wet || d >= p.length) && start >= 0) {
          const mid = p.sample((start + d) / 2);
          if (!mids.some((q) => Math.hypot(q.x - mid.x, q.y - mid.y) < 30)) {
            mids.push(mid);
            const a = Math.max(0, start - ABUT);
            const b = Math.min(p.length, d + ABUT);
            const pts: DeckPt[] = [];
            for (let k = a; k <= b + 0.01; k += DECK_STEP) {
              const c = p.sample(k);
              // Heading from a short chord so the planks turn smoothly.
              const p0 = p.sample(Math.max(0, k - 6));
              const p1 = p.sample(Math.min(p.length, k + 6));
              const l = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1;
              const tx = (p1.x - p0.x) / l;
              const ty = (p1.y - p0.y) / l;
              pts.push({ x: c.x, y: c.y, tx, ty, nx: -ty, ny: tx });
            }
            out.push({ pts, river: r });
          }
          start = -1;
        }
      }
    }
  }
  return out;
}

/** The deck centreline offset `o` px along the normal, then lifted `lift` px. */
function edgeLine(pts: DeckPt[], o: number, lift = 0, from = 0, to = pts.length - 1): Vec2[] {
  const e: Vec2[] = [];
  for (let i = from; i <= to; i++) e.push({ x: pts[i].x + pts[i].nx * o, y: pts[i].y + pts[i].ny * o - lift });
  return e;
}

/** Closed band between two offsets of the centreline (each optionally lifted). */
function bandPath(ctx: Ctx, pts: DeckPt[], o0: number, o1: number, lift0 = 0, lift1 = 0, from = 0, to = pts.length - 1, dx = 0, dy = 0): void {
  const a = edgeLine(pts, o0, lift0, from, to);
  const b = edgeLine(pts, o1, lift1, from, to).reverse();
  ctx.beginPath();
  [...a, ...b].forEach((q, i) => (i ? ctx.lineTo(q.x + dx, q.y + dy) : ctx.moveTo(q.x + dx, q.y + dy)));
  ctx.closePath();
}

function linePath(ctx: Ctx, line: Vec2[]): void {
  ctx.beginPath();
  line.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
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
    case 'winter':
      return 'timber';
    case 'town':
    case 'night':
      return 'stone';
    case 'industrial':
      return 'truss';
    default:
      return 'timber';
  }
}

function drawBridges(ctx: Ctx, stage: StageDef, paths: PathSpline[]): void {
  const spans = bridgeSpans(stage, paths);
  if (!spans.length) return;
  const kind = bridgeKind(stage);
  const H = stage.roadWidth;
  for (const s of spans) drawSplineBridge(ctx, stage, s, kind, H);
}

function drawSplineBridge(ctx: Ctx, stage: StageDef, span: BridgeSpan, kind: CrossingKind, H: number): void {
  const look = BRIDGE_LOOK[kind];
  const P = span.pts;
  const n = P.length;
  if (n < 4) return;
  const r = span.river;
  const frozen = stage.theme === 'winter';
  // Index range over open water (piles, shadow, floats live here).
  const wetIdx = P.map((q) => distToPoly(q, r.pts) < r.w / 2);
  const abutA = Math.round(ABUT / DECK_STEP);
  const abutB = n - 1 - abutA;
  const half = H + 2;
  const T = kind === 'pontoon' ? 3 : kind === 'steel' || kind === 'truss' ? 7 : kind === 'dam' ? 12 : 6;

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // 1 · Give the water back under the span: the road was inked across it.
  ctx.save();
  clipLand(ctx, stage);
  bandPath(ctx, P, -(H + 18), H + 18, 0, 0, 0, n - 1);
  ctx.clip();
  paintRiverBody(ctx, r, frozen);
  // 2 · Contact shadow thrown down-right onto the water/ice.
  bandPath(ctx, P, -half, half, 0, 0, abutA, abutB, 5, 11);
  ctx.fillStyle = rgba(INK, 0.42);
  ctx.fill();
  bandPath(ctx, P, -half - 3, half + 3, 0, 0, abutA, abutB, 7, 14);
  ctx.fillStyle = rgba(INK, 0.16);
  ctx.fill();
  ctx.restore();

  // 3 · Supports in the water: driven piles, steel piers or pontoon floats.
  if (kind === 'dam') drawDamFace(ctx, P, half, abutA, abutB, wetIdx);
  for (let i = abutA + 4; i < abutB - 3; i += kind === 'steel' ? 14 : kind === 'truss' ? 20 : 10) {
    if (kind === 'dam') break;
    if (!wetIdx[i]) continue;
    const q = P[i];
    for (const side of [-1, 1]) {
      const bx = q.x + q.nx * side * (half - 2);
      const by = q.y + q.ny * side * (half - 2);
      if (kind === 'pontoon') {
        ellipse(ctx, bx, by + 5, 11, 4.6, Math.atan2(q.ty, q.tx) + Math.PI / 2);
        inkFill(ctx, '#4C4B43', 1.4);
        ellipse(ctx, bx - 1, by + 3.6, 7, 2, Math.atan2(q.ty, q.tx) + Math.PI / 2);
        ctx.fillStyle = '#8A8878';
        ctx.fill();
        continue;
      }
      const w = kind === 'steel' ? 7 : kind === 'truss' ? 12 : kind === 'stone' ? 9 : 4.6;
      ctx.beginPath();
      ctx.rect(bx - w / 2, by, w, T + 15);
      inkFill(ctx, kind === 'timber' ? '#3A281C' : look.stone, 1.4);
      if (kind === 'truss') {
        // Cutwater cap on the masonry pier.
        ctx.beginPath();
        ctx.rect(bx - w / 2 - 1.5, by - 1, w + 3, 3);
        inkFill(ctx, look.stoneLit, 1);
      }
      ctx.fillStyle = rgba(INK, 0.3);
      ctx.fillRect(bx, by + 1, w / 2 - 0.6, T + 13.5);
      // Waterline: ice collar on frozen streams, foam on open water.
      ellipse(ctx, bx, by + T + 15, w * 0.95, 2.4);
      inkFill(ctx, frozen ? '#E4ECEF' : rgba('#D9E2D6', 0.6), 0.9);
    }
  }

  // 4 · Abutments seated in each bank: cut-stone blocks, a dark face, a lit top.
  for (const [i0, i1] of [[0, abutA + 3], [abutB - 3, n - 1]] as const) {
    const wide = half + 10;
    bandPath(ctx, P, -wide, wide, 0, 0, i0, i1, 0, 10);
    inkFill(ctx, shade(look.stone, -0.32), 2);
    bandPath(ctx, P, -wide, wide, 0, 0, i0, i1);
    inkFill(ctx, look.stone, 2);
    // Block courses: one seam along the middle, staggered joints across.
    ctx.save();
    bandPath(ctx, P, -wide, wide, 0, 0, i0, i1);
    ctx.clip();
    ctx.strokeStyle = rgba(INK, 0.55);
    ctx.lineWidth = 1;
    for (const o of [-wide + 4, wide - 4]) {
      linePath(ctx, edgeLine(P, o, 0, i0, i1));
      ctx.stroke();
    }
    for (let i = i0; i <= i1; i += 3) {
      const q = P[i];
      for (const [o0, o1] of [[-wide, -wide + 4], [wide - 4, wide]] as const) {
        ctx.beginPath();
        ctx.moveTo(q.x + q.nx * o0, q.y + q.ny * o0);
        ctx.lineTo(q.x + q.nx * o1, q.y + q.ny * o1);
        ctx.stroke();
      }
    }
    ctx.restore();
    // Lit coping on the shoulders (two-tone plane, not a gradient).
    for (const o of [-wide + 1.4, wide - 1.4]) {
      linePath(ctx, edgeLine(P, o, 0.8, i0, i1));
      inkStroke(ctx, 1.4, frozen ? SNOW.bright : look.stoneLit);
    }
  }

  // 5 · Deck: thickness face first (extruded down toward the camera), then the top.
  bandPath(ctx, P, -half, half, 0, 0, abutA - 2, abutB + 2, 0, T);
  inkFill(ctx, look.side, 2);
  ctx.save();
  bandPath(ctx, P, -half, half, 0, 0, abutA - 2, abutB + 2, 0, T);
  ctx.clip();
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = hatch(ctx, INK, 3, 0.9);
  ctx.fillRect(BLEED.x, BLEED.y, BLEED.w, BLEED.h);
  ctx.restore();
  bandPath(ctx, P, -half, half);
  inkFill(ctx, look.deck, 2);

  // Planks laid square to the local tangent, staggered in three tones.
  ctx.save();
  bandPath(ctx, P, -half + 1, half - 1);
  ctx.clip();
  const stride = kind === 'stone' ? 3 : kind === 'steel' || kind === 'truss' ? 4 : kind === 'dam' ? 6 : 2;
  for (let i = 0, k = 0; i < n - 1; i += stride, k++) {
    const j = Math.min(n - 1, i + stride);
    const a = P[i];
    const b = P[j];
    const gap = kind === 'steel' || kind === 'truss' ? 0.45 : kind === 'dam' ? 0.97 : 0.85;
    ctx.beginPath();
    ctx.moveTo(a.x + a.nx * half, a.y + a.ny * half);
    ctx.lineTo(a.x - a.nx * half, a.y - a.ny * half);
    ctx.lineTo(a.x + (b.x - a.x) * gap - b.nx * half, a.y + (b.y - a.y) * gap - b.ny * half);
    ctx.lineTo(a.x + (b.x - a.x) * gap + b.nx * half, a.y + (b.y - a.y) * gap + b.ny * half);
    ctx.closePath();
    ctx.fillStyle = look.planks[(k * 7 + (k >> 2)) % 3];
    ctx.fill();
    // Seam on the downstream edge of each plank.
    ctx.beginPath();
    ctx.moveTo(b.x + b.nx * half, b.y + b.ny * half);
    ctx.lineTo(b.x - b.nx * half, b.y - b.ny * half);
    ctx.strokeStyle = rgba(look.seam, kind === 'stone' ? 0.45 : 0.7);
    ctx.lineWidth = kind === 'steel' || kind === 'truss' ? 1.4 : 0.9;
    ctx.stroke();
    // Stone setts: a staggered joint across every course.
    if (kind === 'stone') {
      for (let o = -half + ((k % 2) * 5 + 4); o < half; o += 10) {
        ctx.beginPath();
        ctx.moveTo(a.x + a.nx * o, a.y + a.ny * o);
        ctx.lineTo(b.x + b.nx * o, b.y + b.ny * o);
        ctx.stroke();
      }
    }
  }
  // Steel: two stringers show through the ties.
  if (kind === 'steel' || kind === 'truss') {
    for (const o of [-H * 0.55, H * 0.55]) {
      linePath(ctx, edgeLine(P, o));
      inkStroke(ctx, 2.6, rgba('#3E4240', 0.8));
    }
  }
  // Wheel ruts carried straight over from the road: worn, mud-tracked bands.
  for (const o of [-9, 9]) {
    linePath(ctx, edgeLine(P, o));
    ctx.strokeStyle = rgba(frozen ? '#3A3028' : PALETTE.mudDark, 0.42);
    ctx.lineWidth = 4.2;
    ctx.stroke();
    linePath(ctx, edgeLine(P, o + 1.8));
    ctx.strokeStyle = rgba(PALETTE.parchment, 0.22);
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  // Snow packed against the kerbs on winter maps.
  if (frozen) {
    for (const side of [-1, 1]) {
      linePath(ctx, edgeLine(P, side * (half - 2.5)));
      ctx.strokeStyle = rgba(SNOW.lit, 0.85);
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 6, 4, 8]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  ctx.restore();
  // Threshold beams where the road meets the deck.
  for (const i of [0, n - 1]) {
    const q = P[i];
    ctx.beginPath();
    ctx.moveTo(q.x + q.nx * (half + 1), q.y + q.ny * (half + 1));
    ctx.lineTo(q.x - q.nx * (half + 1), q.y - q.ny * (half + 1));
    inkStroke(ctx, 4.4);
    inkStroke(ctx, 2, kind === 'stone' || kind === 'dam' ? look.railLit : look.side);
  }

  // 6 · Parapets / rails on both edges, the far one first.
  const sides = [-1, 1].sort((a, b) => {
    const ya = P[n >> 1].y + P[n >> 1].ny * a * half;
    const yb = P[n >> 1].y + P[n >> 1].ny * b * half;
    return ya - yb;
  });
  const r0 = abutA - 1;
  const r1 = abutB + 1;
  for (const side of sides) drawParapet(ctx, P, side * (half - 1.5), r0, r1, kind, look, frozen);
  if (kind === 'truss') drawTrussBracing(ctx, P, half - 1.5, r0, r1, look);
  ctx.restore();
}

/**
 * Overhead lateral bracing of a through-truss, seen from above: portal beams
 * at each end and riveted X-braces between the two top chords.
 */
function drawTrussBracing(ctx: Ctx, P: DeckPt[], o: number, i0: number, i1: number, look: BridgeLook): void {
  const face = Math.abs(P[(i0 + i1) >> 1].ny);
  const h = look.railH * face + 6 * (1 - face);
  const span = i1 - i0;
  const top = (i: number, side: number): Vec2 => {
    const f = (i - i0) / Math.max(1, span);
    const l = h * (0.55 + 0.45 * Math.sin(Math.PI * f));
    return { x: P[i].x + P[i].nx * o * side, y: P[i].y + P[i].ny * o * side - l };
  };
  const pitch = 16;
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = i0 + 4; i + pitch <= i1 - 4; i += pitch) {
    const a = top(i, -1);
    const b = top(i + pitch, 1);
    const c = top(i, 1);
    const d = top(i + pitch, -1);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.moveTo(c.x, c.y);
    ctx.lineTo(d.x, d.y);
    inkStroke(ctx, 2.6);
    inkStroke(ctx, 1, look.rail);
    // Strut square across the deck.
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(c.x, c.y);
    inkStroke(ctx, 3);
    inkStroke(ctx, 1.4, look.railLit);
  }
  // Portal beams over each entrance, heavier, with a riveted plate.
  for (const i of [i0 + 2, i1 - 2]) {
    const a = top(i, -1);
    const c = top(i, 1);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(c.x, c.y);
    inkStroke(ctx, 6);
    inkStroke(ctx, 3.4, look.rail);
    ctx.fillStyle = rgba(INK, 0.8);
    for (let k = 1; k < 6; k++) {
      const x = a.x + ((c.x - a.x) * k) / 6;
      const y = a.y + ((c.y - a.y) * k) / 6;
      ctx.fillRect(x - 0.6, y - 0.6, 1.2, 1.2);
    }
  }
  ctx.restore();
}

/** A low parapet standing on the deck edge, raised toward the viewer (3/4). */
function drawParapet(ctx: Ctx, P: DeckPt[], o: number, i0: number, i1: number, kind: CrossingKind, look: BridgeLook, frozen: boolean): void {
  const h = look.railH;
  if (kind === 'truss') {
    drawTrussFrame(ctx, P, o, i0, i1, look);
  } else if (kind === 'stone' || kind === 'dam') {
    // Solid masonry wall: face, block joints, then a pale coping.
    ctx.beginPath();
    const base = edgeLine(P, o, 0, i0, i1);
    const top = edgeLine(P, o, h, i0, i1).reverse();
    [...base, ...top].forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    ctx.closePath();
    inkFill(ctx, look.rail, 1.8);
    ctx.strokeStyle = rgba(INK, 0.45);
    ctx.lineWidth = 0.9;
    linePath(ctx, edgeLine(P, o, h * 0.5, i0, i1));
    ctx.stroke();
    for (let i = i0 + 2; i < i1; i += 4) {
      const q = P[i];
      const lift = (i / 4) % 2 ? h * 0.5 : 0;
      ctx.beginPath();
      ctx.moveTo(q.x + q.nx * o, q.y + q.ny * o - lift);
      ctx.lineTo(q.x + q.nx * o, q.y + q.ny * o - lift - h * 0.5);
      ctx.stroke();
    }
    linePath(ctx, edgeLine(P, o, h, i0, i1));
    inkStroke(ctx, 3.4);
    inkStroke(ctx, 1.8, frozen ? SNOW.bright : look.cap);
  } else {
    // Posts at a steady pitch, then the top rail (and a mid rail).
    const pitch = kind === 'steel' ? 6 : 6;
    for (let i = i0; i <= i1; i += pitch) {
      const q = P[i];
      const x = q.x + q.nx * o;
      const y = q.y + q.ny * o;
      const w = kind === 'steel' ? 2.6 : kind === 'pontoon' ? 1.6 : 2.8;
      ctx.beginPath();
      ctx.rect(x - w / 2, y - h, w, h);
      inkFill(ctx, look.rail, 1);
      if (kind === 'steel' && i + pitch <= i1) {
        // Lattice X between this vertical and the next.
        const b = P[i + pitch];
        const x2 = b.x + b.nx * o;
        const y2 = b.y + b.ny * o;
        ctx.beginPath();
        ctx.moveTo(x, y - 1);
        ctx.lineTo(x2, y2 - h + 1);
        ctx.moveTo(x, y - h + 1);
        ctx.lineTo(x2, y2 - 1);
        ctx.strokeStyle = rgba('#2B302E', 0.9);
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }
    if (kind !== 'pontoon') {
      linePath(ctx, edgeLine(P, o, h * 0.45, i0, i1));
      inkStroke(ctx, 2.6);
      inkStroke(ctx, 1.1, look.rail);
    }
    linePath(ctx, edgeLine(P, o, h, i0, i1));
    inkStroke(ctx, kind === 'pontoon' ? 2.2 : 4);
    inkStroke(ctx, kind === 'pontoon' ? 1 : 2.2, kind === 'pontoon' ? look.cap : look.railLit);
    if (frozen) {
      linePath(ctx, edgeLine(P, o, h + 1.2, i0, i1));
      ctx.strokeStyle = SNOW.bright;
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }
  }
  // End posts rooted on the banks, taller than the rail.
  for (const i of [i0, i1]) {
    const q = P[i];
    const x = q.x + q.nx * o;
    const y = q.y + q.ny * o;
    if (kind === 'truss') {
      drawTrussTower(ctx, x, y, look);
      continue;
    }
    const w = kind === 'stone' || kind === 'dam' ? 7 : kind === 'steel' ? 5 : 4.6;
    const ph = look.postH;
    ctx.beginPath();
    ctx.rect(x - w / 2, y - ph, w, ph + 2);
    inkFill(ctx, kind === 'stone' || kind === 'dam' ? look.rail : shade(look.rail, -0.1), 1.6);
    ctx.fillStyle = rgba(INK, 0.3);
    ctx.fillRect(x, y - ph + 1, w / 2 - 0.6, ph);
    ctx.beginPath();
    ctx.rect(x - w / 2 - 0.8, y - ph - 1.6, w + 1.6, 2.6);
    inkFill(ctx, frozen ? SNOW.bright : look.cap, 1);
  }
}

/**
 * Riveted through-truss side frame: an arched top chord over the deck edge,
 * verticals and alternating diagonals (Pratt), rivet heads on the chords.
 */
function drawTrussFrame(ctx: Ctx, P: DeckPt[], o: number, i0: number, i1: number, look: BridgeLook): void {
  // A side frame only shows its height when it faces the camera: on a
  // north–south span it is seen edge-on and collapses to its chord.
  const face = Math.abs(P[(i0 + i1) >> 1].ny);
  const h = look.railH * face + 6 * (1 - face);
  const span = i1 - i0;
  const lift = (i: number): number => {
    const f = (i - i0) / Math.max(1, span);
    return h * (0.55 + 0.45 * Math.sin(Math.PI * f));
  };
  const at = (i: number, l: number): Vec2 => ({ x: P[i].x + P[i].nx * o, y: P[i].y + P[i].ny * o - l });
  const pitch = 8;
  // Web members first, so the chords ink over their ends.
  for (let i = i0, k = 0; i + pitch <= i1; i += pitch, k++) {
    const j = i + pitch;
    const a0 = at(i, 0);
    const a1 = at(i, lift(i));
    const b0 = at(j, 0);
    const b1 = at(j, lift(j));
    ctx.beginPath();
    ctx.moveTo(a0.x, a0.y);
    ctx.lineTo(a1.x, a1.y);
    inkStroke(ctx, 3.4);
    inkStroke(ctx, 1.6, look.rail);
    ctx.beginPath();
    const left = (i - i0) < span / 2;
    if (left) {
      ctx.moveTo(a1.x, a1.y);
      ctx.lineTo(b0.x, b0.y);
    } else {
      ctx.moveTo(a0.x, a0.y);
      ctx.lineTo(b1.x, b1.y);
    }
    inkStroke(ctx, 2.6);
    inkStroke(ctx, 1.1, k % 2 ? look.rail : look.railLit);
  }
  // Bottom chord on the deck edge and the arched top chord, both riveted.
  const bottom = edgeLine(P, o, 0, i0, i1);
  const top: Vec2[] = [];
  for (let i = i0; i <= i1; i++) top.push(at(i, lift(i)));
  for (const [line, w] of [[bottom, 4.2], [top, 5]] as const) {
    linePath(ctx, line);
    inkStroke(ctx, w);
    inkStroke(ctx, w - 2.4, look.rail);
    linePath(ctx, line.map((q) => ({ x: q.x, y: q.y - 0.9 })));
    inkStroke(ctx, 0.9, look.railLit);
    ctx.fillStyle = rgba(INK, 0.8);
    for (let k = 0; k < line.length; k += 3) ctx.fillRect(line[k].x - 0.5, line[k].y - 0.5, 1, 1);
  }
  // Top lateral bracing toward the far frame (short stubs read as depth).
  for (let i = i0 + pitch; i < i1; i += pitch * 2) {
    const a = at(i, lift(i));
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(a.x - P[i].nx * Math.sign(o) * 8, a.y - P[i].ny * Math.sign(o) * 8);
    inkStroke(ctx, 2.2);
    inkStroke(ctx, 0.9, look.rail);
  }
}

/** Stone bridge-tower at each end of the truss: dark lee face, lit cornice, an arrow slit. */
function drawTrussTower(ctx: Ctx, x: number, y: number, look: BridgeLook): void {
  const w = 14;
  const h = look.postH;
  ctx.beginPath();
  ctx.rect(x - w / 2, y - h, w, h + 3);
  inkFill(ctx, look.stone, 2);
  ctx.fillStyle = rgba(INK, 0.32);
  ctx.fillRect(x + 0.5, y - h + 1, w / 2 - 1.2, h + 1);
  ctx.strokeStyle = rgba(INK, 0.45);
  ctx.lineWidth = 0.8;
  for (let k = y - h + 6; k < y; k += 6) {
    ctx.beginPath();
    ctx.moveTo(x - w / 2, k);
    ctx.lineTo(x + w / 2, k);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.rect(x - 1.2, y - h + 9, 2.4, 8);
  inkFill(ctx, '#1C1916', 0.8);
  // Crenellated cornice.
  for (let k = -1; k <= 1; k++) {
    ctx.beginPath();
    ctx.rect(x + k * 5 - 2, y - h - 5, 4, 5);
    inkFill(ctx, look.stoneLit, 1.1);
  }
  ctx.beginPath();
  ctx.rect(x - w / 2 - 1.5, y - h - 1, w + 3, 2.6);
  inkFill(ctx, look.stoneLit, 1.1);
}

/**
 * The downstream face of a gravity dam: a stepped concrete apron hanging off
 * one side of the crest, spill water combed over it and foam at its foot.
 */
function drawDamFace(ctx: Ctx, P: DeckPt[], half: number, a: number, b: number, wet: boolean[]): void {
  const mid = P[(a + b) >> 1];
  // The face drops toward whichever side reads nearer the viewer (larger y).
  const side = mid.ny >= 0 ? 1 : -1;
  const steps = [10, 20, 30];
  let i0 = a;
  let i1 = b;
  while (i0 < b && !wet[i0]) i0++;
  while (i1 > a && !wet[i1]) i1--;
  if (i1 - i0 < 4) return;
  steps.forEach((d, k) => {
    const o0 = side * (half + (k ? steps[k - 1] : 0));
    const o1 = side * (half + d);
    bandPath(ctx, P, o0, o1, 0, 0, Math.max(a, i0 - 2), Math.min(b, i1 + 2));
    inkFill(ctx, k % 2 ? '#8A8578' : '#A39E91', 1.6);
    // Riser shadow: a darker cel line at each step's foot.
    linePath(ctx, edgeLine(P, o1 - side * 2.5, 0, Math.max(a, i0 - 2), Math.min(b, i1 + 2)));
    inkStroke(ctx, 3, rgba('#4E4A43', 0.75));
  });
  // Spill water combed over the steps (flat pale strokes, not a gradient).
  ctx.save();
  bandPath(ctx, P, side * half, side * (half + 30), 0, 0, i0 + 3, i1 - 3);
  ctx.clip();
  for (let i = i0 + 3; i < i1 - 3; i += 2) {
    const q = P[i];
    ctx.beginPath();
    ctx.moveTo(q.x + q.nx * side * half, q.y + q.ny * side * half);
    ctx.lineTo(q.x + q.nx * side * (half + 30), q.y + q.ny * side * (half + 30));
    ctx.strokeStyle = rgba('#DCE6E2', i % 4 ? 0.35 : 0.6);
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }
  ctx.restore();
  // Foam boiling at the toe: one ragged pale band, ink only on its outer lip,
  // with a few curls breaking downstream.
  const lip: Vec2[] = [];
  const base: Vec2[] = [];
  for (let i = i0 + 1; i <= i1 - 1; i++) {
    const q = P[i];
    const w = 6 + 2.6 * Math.sin(i * 0.42) + 1.4 * Math.sin(i * 0.97 + 1.3);
    lip.push({ x: q.x + q.nx * side * (half + 30 + w), y: q.y + q.ny * side * (half + 30 + w) });
    base.push({ x: q.x + q.nx * side * (half + 29), y: q.y + q.ny * side * (half + 29) });
  }
  ctx.beginPath();
  [...base, ...lip.slice().reverse()].forEach((q, k) => (k ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
  ctx.closePath();
  ctx.fillStyle = '#E4ECE8';
  ctx.fill();
  linePath(ctx, lip);
  inkStroke(ctx, 1.4);
  for (let i = i0 + 5; i < i1 - 4; i += 11) {
    const q = P[i];
    const o = side * (half + 44 + (i % 3) * 3);
    ctx.beginPath();
    ctx.arc(q.x + q.nx * o, q.y + q.ny * o, 2.4, Math.PI * 0.9, Math.PI * 2.1);
    inkStroke(ctx, 1.6, rgba('#E4ECE8', 0.9));
  }
}

// ── Coast surf: inked foam curls and wet sand ───────────────────────────────

function drawSurf(ctx: Ctx, coast: CoastSpec, rng: Rng): void {
  const c = catmull(coastLine(coast), 8);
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
    const lw = landward(coast.side);
    const k = rng.range(1, 6);
    circle(ctx, p.x - lw.x * k + rng.range(-3, 3) * Math.abs(lw.y), p.y - lw.y * k + rng.range(-3, 3) * Math.abs(lw.x), rng.range(0.8, 2));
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
      inkStroke(ctx, 1.1, SNOWY ? (rng.chance(0.5) ? SNOW.bright : '#9C8F6A') : rng.chance(0.3) ? '#8A9A5E' : '#5E6E40');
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
