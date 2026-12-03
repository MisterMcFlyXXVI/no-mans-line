// ─────────────────────────────────────────────────────────────────────────────
// Campaign battlefields. Logical space is 1280 × 720.
// Every map is built on one of five tactical archetypes:
//   Y-Funnel · Fortified Island · Crossroads · Double Hairpin · Dual-Fork Gauntlet
// Lanes always converge on a shared spine (or cross at a junction), never running
// as disconnected parallel roads. Tower pads and roadside props are derived from
// the smoothed lane splines at authoring time, so their tactical offset is exact:
// 42–68px pads grouped into forward / killbox / goal-line lines, and props that
// can never sit on a road.
// HUD-safe zones (avoid pads): top-left, top-right strip, bottom-left corner.
// ─────────────────────────────────────────────────────────────────────────────
import type {
  EnemyArchetype,
  FactionId,
  FortificationDef,
  PropDef,
  PropKind,
  SpawnGroup,
  StageDef,
  Vec2,
  WaveDef,
} from '../types/game';
import { PathSpline } from '../engine/path';
import { AXIS_STAGE1_WAVES } from './factions';

export const LOGICAL_W = 1280;
export const LOGICAL_H = 720;

type XY = [number, number];

const route = (...pts: XY[]): Vec2[] => pts.map(([x, y]) => ({ x, y }));
const pr = (kind: PropKind, x: number, y: number, r = 0, s = 1): PropDef => ({ kind, x, y, r, s });
const F = (pad: number, defId: string, tier: number, branch?: number, skills?: [number, number]): FortificationDef => ({
  pad,
  defId,
  tier,
  ...(branch === undefined ? {} : { branch }),
  ...(skills === undefined ? {} : { skills }),
});
const H = (kind: 'mine' | 'wire', x: number, y: number, value = kind === 'mine' ? 120 : 8) => ({ kind, x, y, value });
const CP = (path: number, frac: number, bonus: number) => ({ path, frac, bonus });
const CI = (x: number, y: number, path: number) => ({ x, y, path });
const WG = (enemy: EnemyArchetype, count: number, interval: number, delay: number, path: number): SpawnGroup => ({
  enemy,
  count,
  interval,
  delay,
  path,
});

/** Footprint radii used to keep decor off the lanes (mirrors the audit table). */
const RAD: Partial<Record<PropKind, number>> = {
  barricade: 46, bunker: 48, church: 74, facade: 52, farmhouse: 58, burnedhouse: 46, ruin: 50,
  sunkenlane: 72, hedgerow: 58, marsh: 54, pinecluster: 48, rubble: 26, stonewall: 34, wire: 40,
  sandbags: 34, wreck: 26, crater: 24, hedgehog: 22, streetlamp: 7, telegraph: 8, barrels: 16,
  rocks: 22, cobbles: 34, reeds: 20, dropzone: 38, pine: 16,
};

/**
 * A tower node authored relative to the lane it guards. `p`/`t`/`side` resolve
 * off the smoothed spline (side +1 = right of travel), `x`/`y` place a node on a
 * designed island or peninsula that fires across two road legs at once.
 */
type PadRef = { p: number; t: number; side: 1 | -1; off?: number } | { x: number; y: number };

const PAD_OFF = 55;
const PAD_MIN = 46;
const PAD_MAX = 64;
/**
 * A fully built Tier 3 tower (casemate + sandbag ring at TOWER_SCALE 1.45) is
 * ≈84×46 px on screen, so neighbouring pads need elliptical clearance: wide
 * side-by-side, tighter when stacked up/down the 3/4 view.
 */
const SEP_W = 84;
const SEP_H = 46;
/** 0..1 = footprints overlap; ≥1 = clear. */
const sepK = (a: Vec2, b: Vec2) => Math.hypot((a.x - b.x) / SEP_W, (a.y - b.y) / SEP_H);

/** Clearance around a structural entry (portal, gate, landing craft) kept free of decor. */
export const ENTRY_CLEAR = 66;
/** A built tower must not stand on a landing craft, portal or gate. */
export const PAD_ENTRY_CLEAR = 84;

/** On-screen lane starts that carry a drawn entry structure. */
export function entryMouths(stage: StageDef): Vec2[] {
  if (!stage.entry || stage.entry === 'offmap') return [];
  return stage.paths
    .map((p) => p[0])
    .filter((p) => p.x >= 0 && p.x <= 1280 && p.y >= 0 && p.y <= 720);
}

/** True when a prop of radius r at q would touch a fully built tower on `pad`. */
export function propHitsPad(pad: Vec2, q: Vec2, r: number): boolean {
  // Built-tower ellipse, never tighter than the marker circle (26 + 0.68r) used by layout-audit.
  const ring = 28 + r * 0.68;
  return Math.hypot((q.x - pad.x) / Math.max(ring, SEP_W / 2 + r * 0.8), (q.y - pad.y) / Math.max(ring, SEP_H / 2 + r * 0.55)) < 1;
}

/** Ground points a prop actually occupies (telegraph lines span three poles). */
export function propPoints(kind: PropKind, q: Vec2, rot: number, s: number): Vec2[] {
  if (kind !== 'telegraph') return [q];
  const dx = Math.cos(rot) * 96 * s;
  const dy = Math.sin(rot) * 96 * s;
  return [0, 0.5, 1, 1.5, 2].map((k) => ({ x: q.x + dx * k, y: q.y + dy * k }));
}

/**
 * Attack maps plant the OBJECTIVE field sign beside lane 0, 110px before the
 * exit (see GraphicNovelRenderer.drawObjectives). Pads must keep a built tower
 * clear of the banner and its stakes.
 */
function blocksObjective(stage: StageDef, q: Vec2): boolean {
  if (stage.mode !== 'attack' || !stage.paths[0]) return false;
  const sp = new PathSpline(stage.paths[0]);
  const e = sp.sample(Math.max(0, sp.length - 110));
  const sx = Math.max(72, e.x);
  const sy = e.y - 22 - 30;
  return Math.abs(q.x - sx) < 50 + SEP_W / 2 && Math.abs(q.y - sy) < 36 + SEP_H / 2;
}

interface LaneHit { d: number; x: number; y: number; lane: number }

function nearestLane(splines: PathSpline[], p: Vec2): LaneHit {
  let best: LaneHit = { d: Infinity, x: 0, y: 0, lane: -1 };
  splines.forEach((sp, i) => {
    const n = sp.nearest(p);
    if (n.dist < best.d) best = { d: n.dist, x: n.x, y: n.y, lane: i };
  });
  return best;
}

function clampField(x: number, y: number): Vec2 {
  return { x: Math.max(72, Math.min(1208, x)), y: Math.max(96, Math.min(636, y)) };
}

/**
 * Solve a pad to the tactical contract: 46–64px off the nearest lane centre
 * line, 58px clear of its neighbours and inside the playfield. The authored
 * intent (which lane, which t, which flank, or which island node) is fixed;
 * only the last few pixels of offset are solved.
 */
function solvePad(splines: PathSpline[], seed: Vec2, placed: Vec2[]): Vec2 {
  let p = clampField(seed.x, seed.y);
  for (let it = 0; it < 48; it++) {
    const near = nearestLane(splines, p);
    let dx = 0;
    let dy = 0;
    if (near.d < PAD_MIN) {
      const len = near.d || 1;
      dx += ((p.x - near.x) / len) * (PAD_MIN - near.d + 1.2);
      dy += ((p.y - near.y) / len) * (PAD_MIN - near.d + 1.2);
    } else if (near.d > PAD_MAX) {
      const len = near.d || 1;
      dx -= ((p.x - near.x) / len) * (near.d - PAD_MAX + 1.2);
      dy -= ((p.y - near.y) / len) * (near.d - PAD_MAX + 1.2);
    }
    for (const q of placed) {
      const k = sepK(p, q);
      if (k < 1.02 && k > 0.001) {
        // Slide out along the separation axis until the footprints just clear.
        dx += (p.x - q.x) * (1.02 / k - 1);
        dy += (p.y - q.y) * (1.02 / k - 1);
      }
    }
    if (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05) break;
    p = clampField(p.x + dx * 0.85, p.y + dy * 0.85);
  }
  return { x: Math.round(p.x), y: Math.round(p.y) };
}

function resolvePads(paths: Vec2[][], refs: PadRef[]): Vec2[] {
  const splines = paths.map((p) => new PathSpline(p));
  const placed: Vec2[] = [];
  for (const ref of refs) {
    let seed: Vec2;
    if ('x' in ref) {
      seed = { x: ref.x, y: ref.y };
    } else {
      const sp = splines[ref.p];
      if (!sp) throw new Error(`pad ref to missing lane ${ref.p}`);
      const s = sp.sample(ref.t * sp.length);
      const off = (ref.off ?? PAD_OFF) * ref.side;
      seed = { x: s.x - Math.sin(s.angle) * off, y: s.y + Math.cos(s.angle) * off };
    }
    placed.push(solvePad(splines, seed, placed));
  }
  return placed;
}

/** Roadside decor solved from a lane sample so nothing can land on the road. */
type PropRef = { k: PropKind; p: number; t: number; side: 1 | -1; gap?: number; r?: number; s?: number };

function inWater(stage: StageDef, p: Vec2, pad: number): boolean {
  for (const r of stage.relief?.rivers ?? []) {
    let d = Infinity;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const a = r.pts[i];
      const b = r.pts[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
      d = Math.min(d, Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t)));
    }
    if (d < r.w / 2 + pad) return true;
  }
  return false;
}

const SURFACE = new Set<PropKind>(['cobbles', 'crater']);
const WATER_KINDS = new Set<PropKind>(['marsh', 'reeds']);

/** Seed decor from a lane sample; settleProps() then enforces every clearance. */
function beside(paths: Vec2[][], roadWidth: number, refs: PropRef[]): PropDef[] {
  const splines = paths.map((p) => new PathSpline(p));
  return refs.map((ref) => {
    const sp = splines[ref.p];
    if (!sp) throw new Error(`prop ref to missing lane ${ref.p}`);
    const s = sp.sample(ref.t * sp.length);
    const r = RAD[ref.k] ?? 18;
    const off = (roadWidth + r + (ref.gap ?? 12) + 4) * ref.side;
    return pr(
      ref.k,
      Math.round(s.x - Math.sin(s.angle) * off),
      Math.round(s.y + Math.cos(s.angle) * off),
      ref.r ?? 0,
      ref.s ?? 1,
    );
  });
}

/**
 * Place decor by searching outward along the lane normal for the nearest spot
 * that clears every lane, river, tower pad and bridge mouth. Deterministic, and
 * it cannot leave a prop wedged inside a hairpin.
 */
function solveProp(
  stage: StageDef,
  splines: PathSpline[],
  crossings: Vec2[],
  prop: PropDef,
): Vec2 {
  const r = RAD[prop.kind] ?? 18;
  const onRoadOk = SURFACE.has(prop.kind);
  const wetOk = WATER_KINDS.has(prop.kind);
  const anchor = nearestLane(splines, prop);
  const base = splines[anchor.lane]?.nearest(prop) ?? { x: prop.x, y: prop.y, angle: 0 };
  const nx = -Math.sin(base.angle);
  const ny = Math.cos(base.angle);
  const seededSide = nx * (prop.x - base.x) + ny * (prop.y - base.y) >= 0 ? 1 : -1;

  const valid = (q: Vec2): number => {
    let score = 0;
    if (!onRoadOk) {
      const near = nearestLane(splines, q);
      const need = stage.roadWidth + r + 3;
      if (near.d < need) return -Infinity;
      score += Math.min(60, near.d - need);
    }
    if (!wetOk && inWater(stage, q, r * 1.2)) return -Infinity;
    for (const pad of stage.pads) {
      for (const pt of propPoints(prop.kind, q, prop.r ?? 0, prop.s ?? 1)) if (propHitsPad(pad, pt, r)) return -Infinity;
    }
    for (const c of crossings) {
      if (Math.hypot(q.x - c.x, q.y - c.y) < stage.roadWidth * 2.2 + r * 0.55 + 2) return -Infinity;
    }
    for (const e of entryMouths(stage)) {
      for (const pt of propPoints(prop.kind, q, prop.r ?? 0, prop.s ?? 1)) if (Math.hypot(pt.x - e.x, pt.y - e.y) < ENTRY_CLEAR + r) return -Infinity;
    }
    return score;
  };

  const dirs: [number, number][] = [
    [nx * seededSide, ny * seededSide],
    [-nx * seededSide, -ny * seededSide],
    [Math.cos(base.angle), Math.sin(base.angle)],
    [-Math.cos(base.angle), -Math.sin(base.angle)],
  ];
  for (const [dx, dy] of dirs) {
    for (let k = stage.roadWidth + r + 6; k <= 620; k += 7) {
      // Round before validating, so the stored position is the one that was checked.
      const c = clampField(base.x + dx * k, base.y + dy * k);
      const q = { x: Math.round(c.x), y: Math.round(c.y) };
      if (valid(q) !== -Infinity) return q;
    }
  }
  let best: Vec2 | null = null;
  let bestD = Infinity;
  for (let y = 110; y <= 620; y += 18) {
    for (let x = 90; x <= 1190; x += 18) {
      const q = { x, y };
      if (valid(q) === -Infinity) continue;
      const d = Math.hypot(x - prop.x, y - prop.y);
      if (d < bestD) {
        bestD = d;
        best = q;
      }
    }
  }
  return best ?? { x: prop.x, y: prop.y };
}

/** Re-seat pads that sit in water or outside their tactical offset band. */
function settlePads(stage: StageDef): void {
  const splines = stage.paths.map((p) => new PathSpline(p));
  stage.pads.forEach((pad, i) => {
    const off = nearestLane(splines, pad);
    const wet = inWater(stage, pad, 40);
    const adrift = off.d < PAD_MIN + 2 || off.d > PAD_MAX - 2;
    const nearEntry = (q: Vec2) => entryMouths(stage).some((e) => Math.hypot(q.x - e.x, q.y - e.y) < PAD_ENTRY_CLEAR);
    const crowded = stage.pads.some((o, j) => j < i && sepK(o, pad) < 1) || blocksObjective(stage, pad) || nearEntry(pad);
    if (!wet && !adrift && !crowded) return;
    const sp = splines[off.lane];
    if (!sp) return;
    const d0 = sp.nearest(pad).d;
    const free = (q: Vec2) =>
      !inWater(stage, q, 40) &&
      nearestLane(splines, q).d >= PAD_MIN + 2 &&
      nearestLane(splines, q).d <= PAD_MAX - 2 &&
      !stage.pads.some((o, j) => j !== i && sepK(o, q) < 1) &&
      !blocksObjective(stage, q) &&
      !nearEntry(q);
    for (let u = 0; u <= 300; u += 20) {
      for (const dir of u === 0 ? [0] : [1, -1]) {
        const at = sp.sample(Math.max(0, Math.min(sp.length, d0 + dir * u)));
        for (let k = PAD_MIN + 2; k <= PAD_MAX - 2; k += 4) {
          for (const side of [1, -1]) {
            const q = clampField(at.x - Math.sin(at.angle) * side * k, at.y + Math.cos(at.angle) * side * k);
            if (!free(q)) continue;
            pad.x = Math.round(q.x);
            pad.y = Math.round(q.y);
            return;
          }
        }
      }
    }
  });
}

function settleProps(stage: StageDef): void {
  const splines = stage.paths.map((p) => new PathSpline(p));
  const crossings: Vec2[] = [];
  for (const path of splines) {
    for (const river of stage.relief?.rivers ?? []) {
      let outside = true;
      for (let d = 0; d <= path.length; d += 8) {
        const s = path.sample(d);
        const inside = distToRiver(river, s) < river.w / 2;
        if (inside && outside) crossings.push({ x: s.x, y: s.y });
        outside = !inside;
      }
    }
  }
  for (const prop of stage.props) {
    const pos = solveProp(stage, splines, crossings, prop);
    prop.x = pos.x;
    prop.y = pos.y;
  }
}

function distToRiver(river: { pts: Vec2[] }, p: Vec2): number {
  let best = Infinity;
  for (let i = 0; i < river.pts.length - 1; i++) {
    const a = river.pts[i];
    const b = river.pts[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
    best = Math.min(best, Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t)));
  }
  return best;
}

/** Junction marker for attack-mode route routing, taken from a lane sample. */
function junction(paths: Vec2[][], p: number, t: number): Vec2 {
  const sp = new PathSpline(paths[p]);
  const s = sp.sample(t * sp.length);
  return { x: Math.round(s.x), y: Math.round(s.y) };
}

/** Two flanks sweeping in to one shared spine: the Y-Funnel killbox. */
function yFunnel(a: XY[], b: XY[], merge: XY, tail: XY[]): Vec2[][] {
  return [route(...a, merge, ...tail), route(...b, merge, ...tail)];
}

/** Fraction along each flank where the two lanes meet. */
function mergeT(paths: Vec2[][], merge: Vec2): [number, number] {
  const ts = paths.map((p) => {
    const sp = new PathSpline(p);
    return sp.nearest(merge).d / sp.length;
  });
  return [ts[0], ts[1]];
}

/**
 * Tower line for a Y-Funnel. Four nodes flank each approach just short of the
 * merge (their rings cover the branch and the shared trunk), two sit on the
 * trunk killbox and the remainder hold the goal line.
 */
function yPads(paths: Vec2[][], merge: Vec2, attack: boolean): PadRef[] {
  const [ta, tb] = mergeT(paths, merge);
  const pads: PadRef[] = [
    { x: merge.x, y: merge.y - 74 },
    { x: merge.x, y: merge.y + 74 },
    { x: merge.x + 46, y: merge.y - 74 },
    { x: merge.x + 46, y: merge.y + 74 },
    { p: 0, t: ta - 0.4, side: 1 },
    { p: 1, t: tb - 0.4, side: -1 },
  ];
  if (attack) {
    pads.push({ p: 0, t: 0.82, side: 1 });
    pads.push({ p: 1, t: 0.82, side: -1 });
    return pads;
  }
  pads.push({ x: merge.x + 96, y: merge.y - 76 });
  pads.push({ x: merge.x + 96, y: merge.y + 76 });
  pads.push({ p: 0, t: 0.76, side: 1 });
  pads.push({ p: 0, t: 0.76, side: -1 });
  pads.push({ x: merge.x + 150, y: merge.y - 74 });
  return pads;
}

/** Seeds around the point where two lanes come closest: an X or a merge. */
function crossPads(paths: Vec2[][], n: number): PadRef[] {
  const a = new PathSpline(paths[0]);
  const b = new PathSpline(paths[1]);
  let best = { d: Infinity, x: 0, y: 0 };
  for (let d = 0; d <= a.length; d += 6) {
    const s = a.sample(d);
    const hit = b.nearest(s);
    if (hit.dist < best.d) best = { d: hit.dist, x: s.x, y: s.y };
  }
  const offs: [number, number][] = [[64, -64], [-64, -64], [64, 64], [-64, 64], [104, 0], [-104, 0]];
  return offs.slice(0, n).map(([dx, dy]) => ({ x: Math.round(best.x + dx), y: Math.round(best.y + dy) }));
}

/** Midline nodes on a diamond island, evenly spaced through its parallel span. */
function islandNodes(fork: Vec2, rejoin: Vec2, count = 3): Vec2[] {
  const cy = fork.y;
  const x0 = fork.x - 128;
  const x1 = rejoin.x + 96;
  return Array.from({ length: count }, (_, i) => ({
    x: Math.round(x0 + ((x1 - x0) * (i + 0.5)) / count),
    y: cy,
  }));
}

/**
 * Split around a central island and rejoin into one spine. Both flanks hold a
 * 110px separation through the middle so the midline tower nodes cover them.
 */
function islandLanes(entry: XY[], fork: XY, cx: number, cy: number, rejoin: XY, tail: XY[]): Vec2[][] {
  const x0 = fork[0] - 70;
  const x1 = rejoin[0] + 70;
  const north: XY[] = [
    [fork[0] - 34, cy - 34], [x0, cy - 55], [x1, cy - 55], [rejoin[0] + 34, cy - 34],
  ];
  const south: XY[] = [
    [fork[0] - 34, cy + 34], [x0, cy + 62], [x1 - 30, cy + 48], [x1, cy + 58], [rejoin[0] + 34, cy + 34],
  ];
  void cx;
  return [
    route(...entry, fork, ...north, rejoin, ...tail),
    route(...entry, fork, ...south, rejoin, ...tail),
  ];
}

/** Island line: midline nodes (cover both flanks), split guards, killbox, goal. */
function islandPads(fork: Vec2, rejoin: Vec2, attack: boolean): PadRef[] {
  const pads: PadRef[] = islandNodes(fork, rejoin).map((n) => ({ x: n.x, y: n.y }));
  pads.push({ x: rejoin.x + 10, y: rejoin.y - 76 });
  pads.push({ x: rejoin.x + 10, y: rejoin.y + 76 });
  if (attack) {
    pads.push({ p: 0, t: 0.84, side: 1 });
    pads.push({ p: 0, t: 0.9, side: -1 });
    pads.push({ p: 0, t: 0.96, side: 1 });
    return pads;
  }
  pads.push({ p: 0, t: 0.72, side: 1 });
  pads.push({ p: 0, t: 0.72, side: -1 });
  pads.push({ p: 0, t: 0.8, side: 1 });
  pads.push({ p: 0, t: 0.8, side: -1 });
  pads.push({ p: 0, t: 0.88, side: 1 });
  pads.push({ p: 0, t: 0.88, side: -1 });
  return pads;
}

/** Serpentine with two switchbacks; lane B feeds the last leg from its own cut. */
function doubleHairpin(a: XY[], b: XY[]): Vec2[][] {
  // Lane B joins lane A where its last point meets A's route; it must then
  // follow A to the exit, or its units would score a breakthrough mid-map.
  const end = b[b.length - 1];
  const at = a.findIndex(([x, y]) => x === end[0] && y === end[1]);
  if (at < 0) throw new Error('doubleHairpin: lane B must end on a lane A waypoint');
  return [route(...a), route(...b, ...a.slice(at + 1))];
}

/**
 * Shared escalation script for the Axis campaign. All fourteen Allied classes
 * enter the roster across the ten stages: rockets from Stage 5, heavies from
 * Stage 7, T28 bosses at the two theater finales.
 */
function defenseWaves(
  level: number,
  lanes: number,
  opts: { boss?: boolean; airborne?: boolean; armor?: boolean; heavy?: boolean } = {},
): WaveDef[] {
  const at = (i: number) => i % lanes;
  const k = 1 + (level - 1) * 0.07;
  const n = (base: number) => Math.max(1, Math.round(base * k));
  const wave = (prep: number, ...groups: SpawnGroup[]): WaveDef => ({ prepTime: prep, groups });
  const w7: SpawnGroup[] = [
    WG('tank', n(opts.armor ? 3 : 2), 8, 0, at(0)),
    WG('halftrack', n(2), 6, 4, at(1)),
    WG('assault', n(8), 0.9, 6, at(1)),
    WG('medic', n(2), 4, 8, at(0)),
    WG('recon', n(2), 4, 14, at(1)),
  ];
  if (level >= 5) w7.push(WG('rocket', n(2), 2.6, 14, at(0)));
  const w8: SpawnGroup[] = [
    WG('rifleman', n(15), 0.8, 0, at(0)),
    WG('assault', n(9), 0.9, 4, at(1)),
    WG('officer', n(2), 5, 8, at(0)),
    WG('tank', n(opts.armor ? 3 : 2), 7, 10, at(1)),
  ];
  if (level >= 5) w8.push(WG('rocket', n(3), 2.2, 12, at(2)));
  if (opts.airborne) w8.push(WG('para', n(9), 0.5, 3, at(2)));
  if (opts.heavy) w8.push(WG('heavy', n(1), 3, 14, at(1)));
  if (opts.boss) w8.push(WG('boss', 1, 1, 20, at(1)));

  return [
    wave(Infinity, WG('rifleman', n(7), 1.4, 0, at(0)), WG('scout', n(4), 1.1, 6, at(1))),
    wave(20, WG('rifleman', n(7), 1.2, 0, at(1)), WG('rifleman', n(5), 1.3, 2, at(0)), WG('medic', n(2), 4, 5, at(1)), WG('assault', n(4), 1.5, 8, at(0))),
    wave(21, WG('rifleman', n(8), 1.2, 0, at(0)), WG('sapper', n(3), 2, 3, at(1)), WG('officer', 1, 1, 6, at(1)), WG('scout', n(6), 0.8, 10, at(0)), WG('recon', 1, 1, 14, at(1))),
    wave(22, WG('para', n(opts.airborne ? 10 : 6), opts.airborne ? 0.4 : 0.5, 2, at(2)), WG('rifleman', n(10), 1, 0, at(1)), WG('flamer', n(2), 3, 8, at(0)), WG('halftrack', 1, 1, 12, at(1))),
    wave(23, WG('assault', n(8), 1, 0, at(0)), WG('officer', n(2), 5, 3, at(1)), WG('medic', n(2), 4, 4, at(1)), WG('halftrack', n(opts.armor ? 3 : 2), 6, 10, at(0)), WG('recon', n(2), 4, 14, at(1))),
    wave(24, WG('tank', n(opts.armor ? 2 : 1), 1, 0, at(0)), WG('flamer', n(3), 3, 4, at(1)), WG('sapper', n(3), 2, 6, at(1)), WG('scout', n(8), 0.6, 10, at(0)), WG('recon', n(2), 4, 16, at(1))),
    wave(26, ...w7),
    wave(30, ...w8),
  ];
}

// ─────────────────────────────────────────────────────────────────────────────
// CAMPAIGN I — THE PUSH
// ─────────────────────────────────────────────────────────────────────────────

/** Stage 1. Omaha — Y-Funnel: two Higgins craft merge into one bluff road. */
const ALLIED_STAGE_1: StageDef = (() => {
  const paths = yFunnel(
    [[1120, 612], [1010, 560], [900, 512], [800, 480], [700, 466]],
    [[960, 688], [880, 650], [790, 606], [700, 546], [640, 500]],
    [560, 440],
    [[440, 414], [352, 396], [300, 424], [236, 400], [190, 386], [-90, 374]],
  );
  return {
    id: 'push-1',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 1 — Omaha Beachhead Breakout',
    subtitle: 'Normandy, June 1944. Two waves come ashore; the bluff road is the only way off the sand.',
    theme: 'coast',
    roadWidth: 20,
    entry: 'landing-craft',
    crossing: 'timber',
    relief: {
      bluffs: [[
        { x: 500, y: 900 }, { x: 580, y: 792 }, { x: 700, y: 742 }, { x: 830, y: 700 }, { x: 960, y: 664 },
        { x: 1090, y: 616 }, { x: 1188, y: 520 }, { x: 1248, y: 412 }, { x: 1300, y: 322 }, { x: 1520, y: 258 },
      ], [
        { x: -220, y: 96 }, { x: 140, y: 78 }, { x: 400, y: 62 }, { x: 560, y: 48 }, { x: 760, y: 66 },
        { x: 960, y: 78 }, { x: 1100, y: 72 }, { x: 1300, y: 66 }, { x: 1520, y: 88 },
      ]],
      rivers: [{
        w: 52,
        // West of the funnel: one bridge on the merged bluff road; the stream
        // runs in from beyond the top of the sheet.
        pts: [{ x: 510, y: -180 }, { x: 496, y: 120 }, { x: 508, y: 290 }, { x: 494, y: 440 }, { x: 506, y: 600 }, { x: 498, y: 780 }],
      }],
    },
    paths,
    pads: resolvePads(paths, yPads(paths, { x: 560, y: 440 }, true)),
    callIcons: [CI(1060, 596, 0), CI(916, 672, 1)],
    props: beside(paths, 20, [
      { k: 'hedgerow', p: 0, t: 0.1, side: -1, gap: 26, s: 1.4 },
      { k: 'hedgerow', p: 0, t: 0.34, side: -1, gap: 22, s: 1.1 },
      { k: 'bunker', p: 0, t: 0.5, side: -1, gap: 18 },
      { k: 'wire', p: 0, t: 0.58, side: -1, gap: 6 },
      { k: 'stonewall', p: 0, t: 0.74, side: -1, gap: 8 },
      { k: 'crater', p: 0, t: 0.86, side: 1, gap: 12 },
      { k: 'telegraph', p: 0, t: 0.94, side: -1, gap: 10 },
      { k: 'wreck', p: 1, t: 0.5, side: 1, gap: 10 },
      { k: 'barrels', p: 1, t: 0.66, side: 1, gap: 8 },
      { k: 'sandbags', p: 1, t: 0.34, side: 1, gap: 10 },
      { k: 'hedgehog', p: 0, t: 0.06, side: 1, gap: 30 },
    ]),
    waves: [],
    startGold: 350,
    startLives: 1,
    seed: 1406,
    attack: {
      startSupplies: 350,
      income: 18,       target: 15,
      timeLimit: 560,       fortifications: [
        F(0, 'axis_rapid', 1),
        F(1, 'axis_barracks', 1),
        F(2, 'axis_rapid', 1),
        F(3, 'axis_antitank', 1),
        F(4, 'axis_artillery', 2, 0, [1, 0]),
        F(5, 'axis_barracks', 2),
        F(6, 'axis_antitank', 2),
      ],
      hazards: [
        H('mine', 962, 520), H('mine', 860, 470), H('mine', 736, 610), H('mine', 470, 300), H('wire', 596, 350),
      ],
      checkpoints: [CP(0, 0.42, 45), CP(0, 0.8, 70), CP(1, 0.4, 45), CP(1, 0.78, 70)],
      fork: { ...junction(paths, 0, 0.58), labels: ['Bluff Road', 'Dune Track'] },
    },
  };
})();

/** Stage 2. Pointe du Hoc — Double Hairpin cut into the cliff tunnels. */
const ALLIED_STAGE_2: StageDef = (() => {
  const paths = doubleHairpin(
    [[1128, 214], [1010, 224], [900, 250], [790, 232], [640, 238], [470, 248], [360, 262], [318, 318], [352, 366], [470, 358], [620, 356], [780, 362], [900, 366], [966, 400], [978, 458], [930, 488], [780, 492], [620, 496], [460, 500], [300, 504], [140, 504], [-90, 498]],
    [[1176, 556], [1112, 588], [1010, 610], [880, 600], [740, 588], [600, 576], [470, 562], [376, 540], [330, 480], [326, 414], [352, 366]],
  );
  return {
    id: 'push-2',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 2 — Pointe du Hoc Cliffs',
    subtitle: 'Rangers climb the cliff ladders at dawn. The casemates sit above the switchbacks.',
    theme: 'bluff',
    roadWidth: 19,
    entry: 'rail-tunnel',
    crossing: 'stone',
    relief: {
      bluffs: [
        [
          { x: -220, y: 128 }, { x: 160, y: 112 }, { x: 420, y: 100 }, { x: 690, y: 116 }, { x: 960, y: 100 },
          { x: 1210, y: 110 }, { x: 1520, y: 96 },
        ],
        [
          { x: 460, y: 920 }, { x: 560, y: 800 }, { x: 700, y: 748 }, { x: 850, y: 716 }, { x: 1000, y: 676 },
          { x: 1140, y: 610 }, { x: 1250, y: 508 }, { x: 1320, y: 396 }, { x: 1520, y: 330 },
        ],
      ],
      rivers: [{
        // East of both switchbacks: each lane crosses once, just out of its tunnel.
        w: 46,
        pts: [{ x: 1048, y: 140 }, { x: 1066, y: 270 }, { x: 1056, y: 400 }, { x: 1070, y: 540 }, { x: 1052, y: 740 }],
      }],
    },
    paths,
    pads: resolvePads(paths, [
      { p: 0, t: 0.1, side: 1 },
      { x: 700, y: 300 }, // peninsula between the top two legs
      { x: 340, y: 300 }, // inside the first switchback
      { x: 700, y: 428 }, // peninsula between the lower legs
      { x: 986, y: 428 }, // inside the second switchback
      { p: 1, t: 0.44, side: 1 },
      { p: 0, t: 0.82, side: 1 },
    ]),
    callIcons: [CI(1078, 228, 0), CI(1150, 548, 1)],
    props: beside(paths, 19, [
      { k: 'bunker', p: 0, t: 0.2, side: -1, gap: 22, s: 1.1 },
      { k: 'bunker', p: 0, t: 0.42, side: -1, gap: 22 },
      { k: 'sandbags', p: 0, t: 0.3, side: -1, gap: 8 },
      { k: 'wire', p: 0, t: 0.5, side: -1, gap: 6 },
      { k: 'rocks', p: 0, t: 0.68, side: -1, gap: 12 },
      { k: 'crater', p: 0, t: 0.76, side: 1, gap: 10 },
      { k: 'pine', p: 0, t: 0.9, side: -1, gap: 14 },
      { k: 'hedgehog', p: 1, t: 0.2, side: -1, gap: 10 },
      { k: 'telegraph', p: 1, t: 0.7, side: 1, gap: 10 },
      { k: 'burnedhouse', p: 0, t: 0.06, side: -1, gap: 30 },
    ]),
    waves: [],
    startGold: 360,
    startLives: 1,
    seed: 2064,
    attack: {
      startSupplies: 380,
      income: 12,
      target: 16,
      timeLimit: 600,      fortifications: [
        F(0, 'axis_rapid', 1),
        F(1, 'axis_artillery', 2, 0, [1, 0]),
        F(2, 'axis_rapid', 2),
        F(3, 'axis_antitank', 2),
        F(4, 'axis_barracks', 2),
        F(5, 'axis_rapid', 2, 1, [0, 1]),
        F(6, 'axis_antitank', 2),
      ],
      hazards: [
        H('mine', 900, 286), H('mine', 760, 404), H('mine', 560, 438), H('mine', 400, 418),
        H('wire', 660, 278), H('wire', 280, 448),
      ],
      checkpoints: [CP(0, 0.34, 45), CP(0, 0.72, 80), CP(1, 0.42, 40)],
      fork: { ...junction(paths, 0, 0.2), labels: ['Cliff Ladders', 'Casemate Road'] },
    },
  };
})();

/** Stage 3. Sainte-Mère-Église — Fortified Island around the church square. */
const ALLIED_STAGE_3: StageDef = (() => {
  const paths = islandLanes(
    [[1160, 400], [1080, 400]],
    [1010, 400],
    780,
    400,
    [612, 400],
    [[500, 402], [400, 420], [300, 400], [210, 414], [-90, 408]],
  );
  return {
    id: 'push-3',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 3 — Sainte-Mère-Église Night Drop',
    subtitle: 'A scattered night drop. Take the church square, then the causeway beyond it.',
    theme: 'night',
    roadWidth: 20,
    entry: 'forest-trail',
    crossing: 'stone',
    relief: {
      bluffs: [
        [
          { x: -220, y: 132 }, { x: 120, y: 120 }, { x: 360, y: 150 }, { x: 620, y: 132 }, { x: 900, y: 140 },
          { x: 1160, y: 120 }, { x: 1520, y: 135 },
        ],
        [
          { x: 360, y: 900 }, { x: 470, y: 790 }, { x: 610, y: 730 }, { x: 780, y: 700 }, { x: 960, y: 690 },
          { x: 1140, y: 650 }, { x: 1320, y: 570 }, { x: 1520, y: 540 },
        ],
      ],
      rivers: [{
        w: 44,
        pts: [{ x: 466, y: 160 }, { x: 448, y: 300 }, { x: 466, y: 430 }, { x: 444, y: 570 }, { x: 458, y: 720 }],
      }],
    },
    paths,
    pads: resolvePads(paths, islandPads({ x: 1010, y: 400 }, { x: 612, y: 400 }, true)),
    callIcons: [CI(1128, 386, 0)],
    props: beside(paths, 20, [
      { k: 'church', p: 0, t: 0.3, side: -1, gap: 16, s: 1.05 },
      { k: 'facade', p: 0, t: 0.46, side: -1, gap: 12 },
      { k: 'facade', p: 0, t: 0.62, side: -1, gap: 12 },
      { k: 'facade', p: 1, t: 0.46, side: 1, gap: 12 },
      { k: 'streetlamp', p: 0, t: 0.5, side: -1, gap: 22 },
      { k: 'streetlamp', p: 1, t: 0.5, side: 1, gap: 22 },
      { k: 'cobbles', p: 0, t: 0.56, side: 1, gap: 4, s: 1.4 },
      { k: 'rubble', p: 1, t: 0.56, side: -1, gap: 6 },
      { k: 'wreck', p: 0, t: 0.74, side: 1, gap: 10 },
      { k: 'sandbags', p: 0, t: 0.2, side: 1, gap: 10 },
      { k: 'wire', p: 1, t: 0.2, side: -1, gap: 8 },
      { k: 'dropzone', p: 0, t: 0.04, side: 1, gap: 28 },
    ]),
    waves: [],
    startGold: 380,
    startLives: 1,
    seed: 6303,
    attack: {
      startSupplies: 400,
      income: 18,       target: 17,
      timeLimit: 560,       fortifications: [
        F(0, 'axis_rapid', 1),
        F(1, 'axis_artillery', 2, 0, [0, 1]),
        F(2, 'axis_barracks', 2),
        F(3, 'axis_antitank', 2),
        F(4, 'axis_rapid', 2),
        F(5, 'axis_barracks', 1),
        F(6, 'axis_antitank', 2),
        F(7, 'axis_artillery', 1),
      ],
      hazards: [
        H('mine', 900, 400), H('mine', 800, 400), H('mine', 700, 400), H('mine', 560, 340),
        H('wire', 480, 460), H('wire', 660, 300),
      ],
      checkpoints: [CP(0, 0.4, 50), CP(0, 0.72, 80), CP(1, 0.4, 50)],
      fork: { ...junction(paths, 0, 0.14), labels: ['Church Square', 'Orchard Cut'] },
    },
  };
})();

/** Stage 4. Bocage — Crossroads: two sunken lanes cross at the orchard square. */
const ALLIED_STAGE_4: StageDef = (() => {
  const paths = [
    route([1180, 272], [1060, 284], [930, 316], [830, 348], [720, 380], [600, 398], [470, 392], [330, 400], [180, 404], [-90, 398]),
    route([1180, 596], [1070, 590], [950, 566], [850, 520], [790, 458], [726, 384], [668, 310], [586, 258], [470, 234], [330, 232], [180, 236], [-90, 228]),
  ];
  return {
    id: 'push-4',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 4 — Bocage Hedgerow Ambush',
    subtitle: 'Sunken lanes cross at an orchard. Whoever holds the crossing holds the bocage.',
    theme: 'bocage',
    roadWidth: 20,
    entry: 'sally-port',
    crossing: 'stone',
    relief: {
      bluffs: [
        [
          { x: -220, y: 150 }, { x: 100, y: 132 }, { x: 380, y: 160 }, { x: 650, y: 138 }, { x: 930, y: 150 }, { x: 1200, y: 130 }, { x: 1520, y: 145 },
        ],
        [
          { x: 520, y: 900 }, { x: 640, y: 790 }, { x: 760, y: 745 }, { x: 900, y: 720 }, { x: 1080, y: 700 }, { x: 1260, y: 640 }, { x: 1520, y: 600 },
        ],
      ],
      rivers: [{
        w: 40,
        pts: [{ x: 980, y: 160 }, { x: 960, y: 300 }, { x: 972, y: 440 }, { x: 952, y: 580 }, { x: 964, y: 720 }],
      }],
    },
    paths,
    pads: resolvePads(paths, [...crossPads(paths, 4), { p: 0, t: 0.14, side: -1 }, { p: 1, t: 0.16, side: 1 }, { p: 0, t: 0.84, side: 1 }, { p: 1, t: 0.86, side: -1 }]),
    callIcons: [CI(1128, 276, 0), CI(1128, 590, 1)],
    props: beside(paths, 20, [
      { k: 'sunkenlane', p: 0, t: 0.18, side: -1, gap: 20, s: 1.1 },
      { k: 'sunkenlane', p: 1, t: 0.2, side: 1, gap: 20, s: 1.1 },
      { k: 'bunker', p: 0, t: 0.3, side: -1, gap: 14 },
      { k: 'bunker', p: 1, t: 0.3, side: 1, gap: 14 },
      { k: 'hedgerow', p: 0, t: 0.62, side: 1, gap: 26, s: 1.4 },
      { k: 'hedgerow', p: 1, t: 0.64, side: -1, gap: 26, s: 1.3 },
      { k: 'farmhouse', p: 0, t: 0.86, side: -1, gap: 18 },
      { k: 'wreck', p: 1, t: 0.74, side: 1, gap: 10 },
      { k: 'crater', p: 0, t: 0.72, side: -1, gap: 10 },
      { k: 'stonewall', p: 1, t: 0.9, side: 1, gap: 12 },
      { k: 'telegraph', p: 0, t: 0.06, side: 1, gap: 26 },
    ]),
    waves: [],
    startGold: 400,
    startLives: 1,
    seed: 4404,
    attack: {
      startSupplies: 430,
      income: 18,       target: 18,
      timeLimit: 560,       fortifications: [
        F(0, 'axis_rapid', 2, 0, [1, 0]),
        F(1, 'axis_barracks', 2),
        F(2, 'axis_rapid', 2, 1, [0, 1]),
        F(3, 'axis_antitank', 2),
        F(4, 'axis_barracks', 2, 1, [1, 1]),
        F(5, 'axis_artillery', 2, 0, [1, 0]),
        F(6, 'axis_antitank', 2),
        F(7, 'axis_rapid', 2),
      ],
      hazards: [
        H('mine', 900, 330), H('mine', 800, 400), H('mine', 700, 420), H('mine', 620, 340),
        H('mine', 480, 300), H('wire', 840, 500), H('wire', 620, 300),
      ],
      checkpoints: [CP(0, 0.3, 50), CP(0, 0.68, 80), CP(1, 0.34, 55), CP(1, 0.72, 85)],
      fork: { ...junction(paths, 0, 0.52), labels: ['Sunken Lane', 'Hedgerow Cut'] },
    },
  };
})();

/** Stage 5. Carentan — Y-Funnel of two causeways over the flooded marsh. */
const ALLIED_STAGE_5: StageDef = (() => {
  const paths = yFunnel(
    [[1160, 306], [1062, 322], [960, 356], [860, 390], [770, 424]],
    [[1160, 600], [1064, 588], [962, 556], [866, 520], [780, 486]],
    [666, 452],
    [[540, 430], [452, 412], [396, 438], [330, 418], [240, 420], [-90, 412]],
  );
  return {
    id: 'push-5',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 5 — Carentan Causeway',
    subtitle: 'Two causeways over one flooded marsh. Both end at the same stone bridge.',
    theme: 'marsh',
    roadWidth: 19,
    entry: 'embankment',
    crossing: 'pontoon',
    relief: {
      bluffs: [
        [
          { x: 420, y: 900 }, { x: 540, y: 780 }, { x: 690, y: 730 }, { x: 840, y: 700 }, { x: 1000, y: 690 }, { x: 1180, y: 640 }, { x: 1520, y: 590 },
        ],
        [
          { x: -220, y: 500 }, { x: 60, y: 488 }, { x: 270, y: 452 }, { x: 420, y: 380 }, { x: 520, y: 270 }, { x: 560, y: 110 },
        ],
      ],
      rivers: [{
        w: 92,
        pts: [{ x: 900, y: 170 }, { x: 872, y: 300 }, { x: 900, y: 440 }, { x: 872, y: 580 }, { x: 896, y: 720 }],
      }],
    },
    paths,
    pads: resolvePads(paths, yPads(paths, { x: 666, y: 452 }, true)),
    callIcons: [CI(1118, 300, 0), CI(1118, 588, 1)],
    props: beside(paths, 19, [
      { k: 'marsh', p: 0, t: 0.34, side: -1, gap: 24, s: 1.2 },
      { k: 'marsh', p: 1, t: 0.3, side: 1, gap: 24, s: 1.2 },
      { k: 'reeds', p: 0, t: 0.56, side: -1, gap: 10 },
      { k: 'reeds', p: 1, t: 0.62, side: 1, gap: 10 },
      { k: 'bunker', p: 0, t: 0.72, side: -1, gap: 14 },
      { k: 'wire', p: 1, t: 0.74, side: 1, gap: 8 },
      { k: 'wreck', p: 0, t: 0.9, side: 1, gap: 12 },
      { k: 'farmhouse', p: 1, t: 0.88, side: 1, gap: 18 },
      { k: 'sandbags', p: 1, t: 0.4, side: 1, gap: 10 },
      { k: 'pine', p: 1, t: 0.06, side: -1, gap: 22 },
      { k: 'telegraph', p: 0, t: 0.08, side: 1, gap: 24 },
    ]),
    waves: [],
    startGold: 430,
    startLives: 1,
    seed: 5505,
    attack: {
      startSupplies: 460,
      income: 18,       target: 19,
      timeLimit: 560,       fortifications: [
        F(0, 'axis_rapid', 1),
        F(1, 'axis_barracks', 1),
        F(2, 'axis_rapid', 2),
        F(3, 'axis_antitank', 2),
        F(4, 'axis_artillery', 2, 0, [1, 1]),
        F(5, 'axis_barracks', 2, 0, [1, 1]),
        F(6, 'axis_antitank', 1),
        F(7, 'axis_rapid', 2),
      ],
      hazards: [
        H('mine', 980, 380), H('mine', 860, 440), H('mine', 740, 360), H('mine', 620, 400),
        H('mine', 460, 340), H('wire', 840, 560), H('wire', 520, 300),
      ],
      checkpoints: [CP(0, 0.3, 55), CP(0, 0.72, 90), CP(1, 0.34, 55), CP(1, 0.74, 90)],
      fork: { ...junction(paths, 0, 0.56), labels: ['Causeway', 'Marsh Track'] },
    },
  };
})();

/** Stage 6. Saint-Lô — Fortified Island in the ruined boulevard. */
const ALLIED_STAGE_6: StageDef = (() => {
  const paths = islandLanes(
    [[1180, 404], [1100, 404]],
    [1024, 404],
    800,
    404,
    [632, 404],
    [[520, 404], [420, 420], [316, 402], [220, 416], [-90, 410]],
  );
  return {
    id: 'push-6',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 6 — Saint-Lô Ruins',
    subtitle: 'A city in rubble. The boulevard splits around a cratered plaza and rejoins at the river.',
    theme: 'town',
    roadWidth: 22,
    entry: 'city-gate',
    crossing: 'stone',
    relief: {
      bluffs: [
        [
          { x: -220, y: 155 }, { x: 140, y: 140 }, { x: 400, y: 155 }, { x: 680, y: 138 }, { x: 960, y: 150 }, { x: 1240, y: 135 }, { x: 1520, y: 150 },
        ],
        [
          { x: 620, y: 900 }, { x: 700, y: 800 }, { x: 820, y: 770 }, { x: 980, y: 760 }, { x: 1140, y: 735 }, { x: 1300, y: 690 }, { x: 1520, y: 660 },
        ],
      ],
      rivers: [{
        w: 36,
        pts: [{ x: 470, y: 160 }, { x: 452, y: 300 }, { x: 470, y: 440 }, { x: 450, y: 580 }, { x: 462, y: 720 }],
      }],
    },
    paths,
    pads: resolvePads(paths, islandPads({ x: 1024, y: 404 }, { x: 632, y: 404 }, true)),
    callIcons: [CI(1142, 390, 0)],
    props: beside(paths, 22, [
      { k: 'facade', p: 0, t: 0.28, side: -1, gap: 14, s: 1.1 },
      { k: 'facade', p: 0, t: 0.46, side: -1, gap: 14 },
      { k: 'facade', p: 1, t: 0.46, side: 1, gap: 14 },
      { k: 'facade', p: 1, t: 0.62, side: 1, gap: 14 },
      { k: 'rubble', p: 0, t: 0.6, side: -1, gap: 6, s: 1.2 },
      { k: 'streetlamp', p: 1, t: 0.36, side: 1, gap: 20 },
      { k: 'cobbles', p: 0, t: 0.54, side: 1, gap: 4, s: 1.5 },
      { k: 'wreck', p: 0, t: 0.9, side: 1, gap: 10 },
      { k: 'sandbags', p: 0, t: 0.2, side: 1, gap: 10 },
      { k: 'wire', p: 1, t: 0.24, side: -1, gap: 8 },
      { k: 'telegraph', p: 0, t: 0.04, side: -1, gap: 26 },
    ]),
    waves: [],
    startGold: 470,
    startLives: 1,
    seed: 6606,
    attack: {
      startSupplies: 500,
      income: 18,       target: 20,
      timeLimit: 560,       fortifications: [
        F(0, 'axis_rapid', 2, 0, [1, 1]),
        F(1, 'axis_artillery', 2, 0, [0, 1]),
        F(2, 'axis_barracks', 2),
        F(3, 'axis_antitank', 2),
        F(4, 'axis_rapid', 2),
        F(5, 'axis_barracks', 2, 1, [1, 1]),
        F(6, 'axis_antitank', 2),
        F(7, 'axis_artillery', 2, 0, [1, 1]),
      ],
      hazards: [
        H('mine', 960, 404), H('mine', 860, 404), H('mine', 760, 404), H('mine', 620, 340),
        H('mine', 520, 470), H('wire', 500, 360), H('wire', 700, 300),
      ],
      checkpoints: [CP(0, 0.4, 60), CP(0, 0.72, 100), CP(1, 0.4, 60), CP(1, 0.74, 100)],
      fork: { ...junction(paths, 0, 0.16), labels: ['Boulevard', 'Rubble Cut'] },
    },
  };
})();

/** Stage 7. Falaise — Crossroads, two sally-ports crossing at the orchard X. */
const ALLIED_STAGE_7: StageDef = (() => {
  const paths = [
    route([1180, 238], [1060, 254], [930, 292], [846, 318], [786, 356], [724, 380], [652, 414], [566, 440], [470, 438], [360, 412], [286, 424], [180, 440], [-90, 432]),
    route([1180, 606], [1070, 596], [950, 566], [858, 518], [790, 448], [730, 386], [676, 314], [600, 258], [480, 228], [330, 220], [180, 224], [-90, 218]),
  ];
  return {
    id: 'push-7',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 7 — Falaise Pocket',
    subtitle: 'The pocket is closing. Two tracks cross in the orchard; the Panzers are waiting on the far side.',
    theme: 'bocage',
    roadWidth: 22,
    entry: 'sally-port',
    crossing: 'stone',
    relief: {
      bluffs: [
        [
          { x: -220, y: 140 }, { x: 120, y: 125 }, { x: 380, y: 145 }, { x: 660, y: 130 }, { x: 950, y: 145 }, { x: 1240, y: 120 }, { x: 1520, y: 140 },
        ],
        [
          { x: 450, y: 900 }, { x: 560, y: 790 }, { x: 700, y: 740 }, { x: 860, y: 710 }, { x: 1040, y: 690 }, { x: 1240, y: 650 }, { x: 1520, y: 610 },
        ],
      ],
      rivers: [{
        w: 52,
        pts: [{ x: 1000, y: 150 }, { x: 978, y: 290 }, { x: 998, y: 430 }, { x: 974, y: 570 }, { x: 986, y: 720 }],
      }],
    },
    paths,
    pads: resolvePads(paths, [...crossPads(paths, 6), { p: 0, t: 0.84, side: 1 }, { p: 1, t: 0.86, side: -1 }]),
    callIcons: [CI(1128, 244, 0), CI(1128, 600, 1)],
    props: beside(paths, 22, [
      { k: 'sunkenlane', p: 0, t: 0.2, side: -1, gap: 18, s: 1.1 },
      { k: 'sunkenlane', p: 1, t: 0.2, side: 1, gap: 18, s: 1.1 },
      { k: 'farmhouse', p: 0, t: 0.32, side: -1, gap: 16 },
      { k: 'farmhouse', p: 1, t: 0.32, side: 1, gap: 16 },
      { k: 'hedgerow', p: 0, t: 0.62, side: 1, gap: 26, s: 1.4 },
      { k: 'hedgerow', p: 1, t: 0.64, side: -1, gap: 26, s: 1.3 },
      { k: 'bunker', p: 0, t: 0.74, side: -1, gap: 14 },
      { k: 'wreck', p: 1, t: 0.74, side: 1, gap: 10 },
      { k: 'crater', p: 0, t: 0.44, side: 1, gap: 10 },
      { k: 'pine', p: 1, t: 0.9, side: 1, gap: 14 },
      { k: 'telegraph', p: 0, t: 0.06, side: 1, gap: 24 },
    ]),
    waves: [],
    startGold: 500,
    startLives: 1,
    seed: 7707,
    attack: {
      startSupplies: 530,
      income: 18,       target: 21,
      timeLimit: 560,       fortifications: [
        F(0, 'axis_antitank', 2, 1, [1, 1]),
        F(1, 'axis_rapid', 2, 0, [1, 1]),
        F(2, 'axis_antitank', 2, 1, [1, 1]),
        F(3, 'axis_artillery', 2, 0, [1, 1]),
        F(4, 'axis_barracks', 2, 1, [1, 1]),
        F(5, 'axis_rapid', 2, 1, [0, 1]),
        F(6, 'axis_antitank', 2, 1, [0, 1]),
        F(7, 'axis_artillery', 2, 0, [0, 1]),
      ],
      hazards: [
        H('mine', 940, 330), H('mine', 840, 380), H('mine', 740, 420), H('mine', 640, 320),
        H('mine', 520, 280), H('wire', 880, 500), H('wire', 660, 280),
      ],
      checkpoints: [CP(0, 0.32, 65), CP(0, 0.7, 105), CP(1, 0.34, 65), CP(1, 0.72, 105)],
      fork: { ...junction(paths, 0, 0.5), labels: ['Crossroads', 'Orchard Cut'] },
    },
  };
})();

/** Stage 8. Seine — Dual-Fork Gauntlet: two steel bridges, a merge, a bunker island. */
const ALLIED_STAGE_8: StageDef = (() => {
  const paths = [
    route([1214, 176], [1120, 200], [1020, 236], [944, 274], [884, 316], [836, 356], [790, 392], [716, 402], [666, 398], [616, 392], [572, 384], [516, 344], [448, 322], [374, 324], [306, 356], [260, 386], [208, 384], [144, 396], [-90, 400]),
    route([1214, 626], [1120, 604], [1020, 566], [944, 528], [884, 488], [836, 448], [790, 414], [716, 402], [666, 398], [616, 392], [572, 384], [516, 424], [448, 444], [374, 442], [306, 410], [260, 386], [208, 384], [144, 396], [-90, 400]),
  ];
  return {
    id: 'push-8',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 8 — Seine River Crossing',
    subtitle: 'Two riveted steel spans, one far bank, and a bunker complex between them. Get the armour across.',
    theme: 'river',
    roadWidth: 22,
    entry: 'city-gate',
    crossing: 'steel',
    relief: {
      bluffs: [
        [
          { x: -220, y: 108 }, { x: 160, y: 90 }, { x: 440, y: 112 }, { x: 720, y: 92 }, { x: 1000, y: 108 }, { x: 1280, y: 92 }, { x: 1520, y: 108 },
        ],
        [
          { x: 420, y: 900 }, { x: 540, y: 800 }, { x: 680, y: 762 }, { x: 840, y: 742 }, { x: 1020, y: 714 }, { x: 1220, y: 674 }, { x: 1520, y: 636 },
        ],
      ],
      rivers: [{
        w: 148,
        pts: [
          { x: 900, y: -180 }, { x: 876, y: 60 }, { x: 900, y: 200 }, { x: 878, y: 340 },
          { x: 902, y: 480 }, { x: 878, y: 620 }, { x: 898, y: 900 },
        ],
      }],
    },
    paths,
    pads: resolvePads(paths, [...crossPads(paths, 4), { x: 498, y: 352 }, { x: 410, y: 352 }, { x: 454, y: 398 }, { p: 0, t: 0.8, side: 1 }, { p: 0, t: 0.86, side: -1 }, { p: 0, t: 0.92, side: 1 }]),
    callIcons: [CI(1152, 190, 0), CI(1152, 612, 1)],
    props: beside(paths, 22, [
      { k: 'facade', p: 0, t: 0.08, side: -1, gap: 18 },
      { k: 'facade', p: 1, t: 0.08, side: 1, gap: 18 },
      { k: 'streetlamp', p: 0, t: 0.32, side: -1, gap: 22 },
      { k: 'streetlamp', p: 1, t: 0.32, side: 1, gap: 22 },
      { k: 'rubble', p: 0, t: 0.46, side: -1, gap: 6 },
      { k: 'sandbags', p: 0, t: 0.66, side: 1, gap: 10 },
      { k: 'wire', p: 1, t: 0.66, side: -1, gap: 8 },
      { k: 'wreck', p: 0, t: 0.9, side: -1, gap: 10 },
      { k: 'marsh', p: 1, t: 0.9, side: 1, gap: 16, s: 1.2 },
      { k: 'pine', p: 0, t: 0.04, side: -1, gap: 24 },
      { k: 'barrels', p: 1, t: 0.5, side: 1, gap: 8 },
      { k: 'telegraph', p: 0, t: 0.5, side: -1, gap: 8 },
    ]),
    waves: [],
    startGold: 530,
    startLives: 1,
    seed: 8808,
    attack: {
      startSupplies: 560,
      income: 18,       target: 22,
      timeLimit: 560,       fortifications: [
        F(0, 'axis_rapid', 2, 1, [1, 1]),
        F(1, 'axis_antitank', 2, 1, [1, 1]),
        F(2, 'axis_artillery', 2, 0, [1, 1]),
        F(3, 'axis_barracks', 2, 0, [1, 1]),
        F(4, 'axis_rapid', 2, 0, [1, 1]),
        F(5, 'axis_antitank', 2, 1, [0, 1]),
        F(6, 'axis_artillery', 2, 1, [1, 1]),
        F(7, 'axis_barracks', 2, 1, [1, 1]),
      ],
      hazards: [
        H('mine', 900, 330), H('mine', 860, 470), H('mine', 760, 402), H('mine', 680, 398),
        H('mine', 600, 336), H('wire', 780, 306), H('wire', 560, 470),
      ],
      checkpoints: [CP(0, 0.26, 70), CP(0, 0.68, 110), CP(1, 0.26, 70), CP(1, 0.7, 110)],
      fork: { ...junction(paths, 0, 0.6), labels: ['North Span', 'South Span'] },
    },
  };
})();

/** Stage 9. Paris — Crossroads through a bombed underpass and a canal bridge. */
const ALLIED_STAGE_9: StageDef = (() => {
  const paths = [
    route([1212, 292], [1108, 292], [1006, 322], [922, 372], [862, 426], [782, 456], [702, 438], [642, 394], [560, 380], [470, 406], [386, 432], [300, 424], [190, 420], [-90, 412]),
    route([1212, 612], [1110, 600], [1000, 570], [900, 528], [820, 470], [760, 400], [700, 330], [620, 272], [500, 244], [350, 236], [190, 230], [-90, 224]),
  ];
  return {
    id: 'push-9',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 9 — Outskirts of Paris',
    subtitle: 'Boulevards barricaded street by street. Break the belt before the city rises.',
    theme: 'town',
    roadWidth: 24,
    entry: 'underpass',
    crossing: 'steel',
    relief: {
      bluffs: [
        [
          { x: -220, y: 160 }, { x: 140, y: 145 }, { x: 400, y: 160 }, { x: 680, y: 140 }, { x: 960, y: 155 }, { x: 1240, y: 135 }, { x: 1520, y: 155 },
        ],
        [
          { x: 560, y: 900 }, { x: 660, y: 790 }, { x: 800, y: 750 }, { x: 960, y: 730 }, { x: 1120, y: 700 }, { x: 1300, y: 650 }, { x: 1520, y: 620 },
        ],
      ],
      rivers: [{
        w: 76,
        pts: [{ x: 1006, y: 150 }, { x: 984, y: 300 }, { x: 1004, y: 450 }, { x: 980, y: 600 }, { x: 992, y: 760 }],
      }],
    },
    paths,
    pads: resolvePads(paths, [...crossPads(paths, 6), { p: 0, t: 0.84, side: 1 }, { p: 1, t: 0.86, side: -1 }]),
    callIcons: [CI(1146, 300, 0), CI(1146, 606, 1)],
    props: beside(paths, 24, [
      { k: 'facade', p: 0, t: 0.2, side: -1, gap: 14, s: 1.1 },
      { k: 'facade', p: 0, t: 0.3, side: -1, gap: 14 },
      { k: 'facade', p: 1, t: 0.26, side: 1, gap: 14 },
      { k: 'facade', p: 1, t: 0.4, side: 1, gap: 14 },
      { k: 'barricade', p: 0, t: 0.44, side: -1, gap: 8 },
      { k: 'barricade', p: 1, t: 0.44, side: 1, gap: 8 },
      { k: 'streetlamp', p: 0, t: 0.62, side: -1, gap: 20 },
      { k: 'cobbles', p: 1, t: 0.6, side: 1, gap: 4, s: 1.5 },
      { k: 'rubble', p: 0, t: 0.72, side: 1, gap: 6 },
      { k: 'wreck', p: 1, t: 0.9, side: 1, gap: 10 },
      { k: 'burnedhouse', p: 0, t: 0.06, side: -1, gap: 20 },
      { k: 'wire', p: 1, t: 0.08, side: -1, gap: 8 },
    ]),
    waves: [],
    startGold: 560,
    startLives: 1,
    seed: 9909,
    attack: {
      startSupplies: 590,
      income: 18,       target: 23,
      timeLimit: 560,       fortifications: [
        F(0, 'axis_rapid', 2, 1, [1, 1]),
        F(1, 'axis_barracks', 2, 1, [1, 1]),
        F(2, 'axis_antitank', 2, 0, [1, 1]),
        F(3, 'axis_artillery', 2, 0, [1, 1]),
        F(4, 'axis_rapid', 2, 0, [1, 1]),
        F(5, 'axis_barracks', 2, 0, [1, 1]),
        F(6, 'axis_antitank', 2, 1, [1, 1]),
        F(7, 'axis_artillery', 2, 1, [0, 1]),
      ],
      hazards: [
        H('mine', 950, 348), H('mine', 850, 386), H('mine', 750, 412), H('mine', 650, 330),
        H('mine', 530, 280), H('wire', 880, 500), H('wire', 660, 290),
      ],
      checkpoints: [CP(0, 0.3, 70), CP(0, 0.68, 115), CP(1, 0.34, 70), CP(1, 0.7, 115)],
      fork: { ...junction(paths, 0, 0.5), labels: ['Boulevard', 'Side Street'] },
    },
  };
})();

/** Stage 10. Hürtgen — Double Hairpin through the forest tunnels. */
const ALLIED_STAGE_10: StageDef = (() => {
  const paths = doubleHairpin(
    [[1132, 212], [1016, 220], [906, 248], [798, 230], [648, 236], [478, 246], [366, 262], [322, 320], [356, 368], [474, 360], [624, 358], [784, 364], [904, 368], [970, 402], [982, 460], [934, 490], [784, 494], [624, 498], [464, 502], [304, 506], [144, 506], [-90, 500]],
    [[1206, 584], [1120, 596], [1010, 610], [880, 596], [740, 580], [600, 566], [470, 550], [380, 524], [336, 466], [330, 404], [322, 320]],
  );
  return {
    id: 'push-10',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 10 — Hürtgen Forest Edge',
    subtitle: 'The trees close in. Two logging cuts double back to the same bunker line.',
    theme: 'forest',
    roadWidth: 19,
    entry: 'rail-tunnel',
    crossing: 'timber',
    relief: {
      bluffs: [
        [
          { x: -220, y: 118 }, { x: 120, y: 96 }, { x: 380, y: 120 }, { x: 660, y: 100 }, { x: 940, y: 120 }, { x: 1220, y: 96 }, { x: 1520, y: 116 },
        ],
        [
          { x: 430, y: 900 }, { x: 540, y: 790 }, { x: 680, y: 740 }, { x: 850, y: 710 }, { x: 1030, y: 680 }, { x: 1220, y: 640 }, { x: 1520, y: 600 },
        ],
      ],
      rivers: [{
        // East of both switchbacks: each lane crosses once, just out of its tunnel.
        w: 50,
        pts: [{ x: 1052, y: 140 }, { x: 1072, y: 270 }, { x: 1060, y: 400 }, { x: 1074, y: 540 }, { x: 1056, y: 720 }],
      }],
    },
    paths,
    pads: resolvePads(paths, [
      { p: 0, t: 0.1, side: 1 },
      { x: 700, y: 298 },
      { x: 340, y: 314 },
      { x: 700, y: 426 },
      { x: 988, y: 426 },
      { p: 1, t: 0.44, side: 1 },
      { p: 0, t: 0.82, side: 1 },
      { p: 0, t: 0.86, side: -1 },
    ]),
    callIcons: [CI(1082, 226, 0), CI(1154, 552, 1)],
    props: beside(paths, 19, [
      { k: 'pinecluster', p: 0, t: 0.18, side: -1, gap: 22, s: 1.2 },
      { k: 'pinecluster', p: 0, t: 0.4, side: -1, gap: 22 },
      { k: 'pinecluster', p: 0, t: 0.62, side: 1, gap: 22 },
      { k: 'pinecluster', p: 0, t: 0.74, side: 1, gap: 22 },
      { k: 'bunker', p: 0, t: 0.5, side: -1, gap: 16 },
      { k: 'hedgehog', p: 1, t: 0.6, side: 1, gap: 10 },
      { k: 'wire', p: 0, t: 0.56, side: 1, gap: 8 },
      { k: 'crater', p: 0, t: 0.66, side: -1, gap: 10 },
      { k: 'wreck', p: 0, t: 0.9, side: 1, gap: 10 },
      { k: 'rocks', p: 1, t: 0.2, side: 1, gap: 14 },
      { k: 'barrels', p: 0, t: 0.92, side: -1, gap: 8 },
      { k: 'pine', p: 0, t: 0.06, side: -1, gap: 26 },
    ]),
    waves: [],
    startGold: 600,
    startLives: 1,
    seed: 10110,
    attack: {
      startSupplies: 540,       income: 18,       target: 25,
      timeLimit: 620,       fortifications: [
        F(0, 'axis_rapid', 2, 1, [1, 1]),
        F(1, 'axis_barracks', 2, 1, [1, 1]),
        F(2, 'axis_antitank', 2, 1, [1, 1]),
        F(3, 'axis_artillery', 2, 0, [1, 1]),
        F(4, 'axis_rapid', 2, 0, [1, 1]),
        F(5, 'axis_barracks', 2, 0, [1, 1]),
        F(6, 'axis_antitank', 2, 0, [1, 1]),
        F(7, 'axis_artillery', 2, 1, [1, 1]),
      ],
      hazards: [
        H('mine', 920, 274), H('mine', 800, 408), H('mine', 700, 438), H('mine', 600, 418),
        H('mine', 520, 348), H('wire', 880, 438), H('wire', 660, 318),
      ],
      checkpoints: [CP(0, 0.3, 75), CP(0, 0.68, 120), CP(1, 0.4, 60), CP(1, 0.8, 100)],
      fork: { ...junction(paths, 0, 0.2), labels: ['Timber Road', 'Bunker Trail'] },
    },
  };
})();

// ─────────────────────────────────────────────────────────────────────────────
// CAMPAIGN II — THE WALL
// ─────────────────────────────────────────────────────────────────────────────

/** Stage 1. Atlantic Wall — Y-Funnel: two landing waves, one bluff road. */
const AXIS_STAGE_1: StageDef = (() => {
  const paths = yFunnel(
    [[1116, 610], [1006, 566], [896, 524], [796, 492], [700, 472]],
    [[960, 686], [878, 646], [786, 604], [700, 552], [638, 506]],
    [556, 446],
    [[436, 420], [348, 402], [296, 430], [232, 406], [186, 392], [-90, 380]],
  );
  return {
    id: 'wall-1',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 1 — Atlantic Wall Sector 4',
    subtitle: 'Calvados coast, June 1944. Landing craft hit the beach at dawn.',
    theme: 'coast',
    roadWidth: 20,
    entry: 'landing-craft',
    crossing: 'timber',
    relief: {
      bluffs: [[
        { x: 460, y: 900 }, { x: 560, y: 790 }, { x: 690, y: 760 }, { x: 790, y: 730 }, { x: 900, y: 668 },
        { x: 1010, y: 615 }, { x: 1110, y: 565 }, { x: 1190, y: 505 }, { x: 1280, y: 472 }, { x: 1340, y: 400 }, { x: 1520, y: 330 },
      ], [
        { x: -220, y: 98 }, { x: 150, y: 84 }, { x: 330, y: 64 }, { x: 500, y: 70 }, { x: 700, y: 58 },
        { x: 900, y: 92 }, { x: 1100, y: 82 }, { x: 1300, y: 76 }, { x: 1520, y: 104 },
      ]],
      rivers: [{
        w: 48,
        // West of the funnel: the merged road crosses once on a single bridge,
        // and the stream runs in from beyond the top of the sheet.
        pts: [{ x: 506, y: -180 }, { x: 492, y: 120 }, { x: 504, y: 290 }, { x: 490, y: 440 }, { x: 502, y: 600 }, { x: 494, y: 780 }],
      }],
    },
    paths,
    pads: resolvePads(paths, yPads(paths, { x: 556, y: 446 }, false)),
    callIcons: [CI(1056, 590, 0), CI(914, 668, 1)],
    props: beside(paths, 20, [
      { k: 'bunker', p: 0, t: 0.3, side: -1, gap: 20 },
      { k: 'hedgehog', p: 0, t: 0.06, side: 1, gap: 26 },
      { k: 'hedgehog', p: 1, t: 0.06, side: 1, gap: 26 },
      { k: 'wire', p: 0, t: 0.52, side: -1, gap: 8 },
      { k: 'sandbags', p: 0, t: 0.72, side: 1, gap: 8 },
      { k: 'crater', p: 0, t: 0.76, side: -1, gap: 10 },
      { k: 'ruin', p: 0, t: 0.9, side: -1, gap: 16 },
      { k: 'hedgerow', p: 1, t: 0.3, side: 1, gap: 24, s: 1.3 },
      { k: 'wreck', p: 1, t: 0.6, side: 1, gap: 10 },
      { k: 'burnedhouse', p: 1, t: 0.84, side: 1, gap: 18 },
      { k: 'barrels', p: 1, t: 0.14, side: -1, gap: 10 },
      { k: 'telegraph', p: 0, t: 0.14, side: 1, gap: 22 },
    ]),
    waves: AXIS_STAGE1_WAVES,
    startGold: 300,
    startLives: 20,
    seed: 1940,
  };
})();

/** Stage 2. Cherbourg — Fortified Island around the port bastion. */
const AXIS_STAGE_2: StageDef = (() => {
  const paths = islandLanes(
    [[1176, 522], [1096, 470]],
    [1020, 428],
    790,
    428,
    [622, 428],
    [[510, 426], [410, 442], [306, 424], [210, 438], [-90, 432]],
  );
  return {
    id: 'wall-2',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 2 — Cherbourg Peninsula',
    subtitle: 'The port is the last deep-water harbor. Hold both approaches until the charges are set.',
    theme: 'coast',
    roadWidth: 21,
    entry: 'landing-craft',
    crossing: 'stone',
    relief: {
      bluffs: [
        [
          { x: 380, y: 900 }, { x: 500, y: 790 }, { x: 650, y: 750 }, { x: 810, y: 720 }, { x: 980, y: 680 }, { x: 1160, y: 630 }, { x: 1520, y: 580 },
        ],
        [
          { x: -220, y: 520 }, { x: 40, y: 500 }, { x: 230, y: 460 }, { x: 360, y: 390 }, { x: 470, y: 280 }, { x: 520, y: 120 },
        ],
        [
          { x: -220, y: 100 }, { x: 120, y: 86 }, { x: 350, y: 105 }, { x: 620, y: 88 }, { x: 900, y: 100 }, { x: 1200, y: 84 }, { x: 1520, y: 100 },
        ],
      ],
      rivers: [{
        w: 44,
        pts: [{ x: 470, y: 150 }, { x: 452, y: 300 }, { x: 470, y: 440 }, { x: 450, y: 580 }, { x: 462, y: 720 }],
      }],
    },
    paths,
    pads: resolvePads(paths, islandPads({ x: 1020, y: 428 }, { x: 622, y: 428 }, false)),
    callIcons: [CI(1136, 506, 0)],
    props: beside(paths, 21, [
      { k: 'bunker', p: 0, t: 0.3, side: -1, gap: 14 },
      { k: 'bunker', p: 1, t: 0.3, side: 1, gap: 14 },
      { k: 'bunker', p: 0, t: 0.86, side: -1, gap: 16 },
      { k: 'hedgehog', p: 1, t: 0.06, side: -1, gap: 24 },
      { k: 'wire', p: 1, t: 0.5, side: 1, gap: 8 },
      { k: 'wire', p: 0, t: 0.5, side: -1, gap: 8 },
      { k: 'sandbags', p: 0, t: 0.2, side: 1, gap: 10 },
      { k: 'crater', p: 1, t: 0.7, side: 1, gap: 10 },
      { k: 'ruin', p: 1, t: 0.88, side: 1, gap: 16 },
      { k: 'wreck', p: 1, t: 0.24, side: 1, gap: 10 },
      { k: 'telegraph', p: 0, t: 0.04, side: -1, gap: 24 },
      { k: 'barrels', p: 1, t: 0.14, side: 1, gap: 10 },
    ]),
    waves: defenseWaves(2, 2),
    startGold: 350,
    startLives: 22,
    seed: 2212,
  };
})();

/** Stage 3. Caen — Crossroads: two armoured roads cross at the ring. */
const AXIS_STAGE_3: StageDef = (() => {
  const paths = [
    route([1340, 212], [1220, 234], [1100, 250], [990, 262], [880, 306], [806, 350], [742, 328], [664, 372], [570, 396], [478, 372], [400, 392], [300, 386], [170, 382], [-90, 376]),
    route([1340, 596], [1220, 592], [1100, 604], [990, 586], [880, 540], [788, 476], [726, 398], [664, 336], [580, 292], [460, 272], [320, 266], [170, 268], [-90, 262]),
  ];
  return {
    id: 'wall-3',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 3 — Caen Defensive Arc',
    subtitle: 'Open ground, long fields of fire, and a British armoured corps on two converging roads.',
    theme: 'bocage',
    roadWidth: 22,
    entry: 'offmap',
    crossing: 'stone',
    relief: {
      bluffs: [
        [
          { x: -220, y: 150 }, { x: 140, y: 130 }, { x: 420, y: 155 }, { x: 700, y: 135 }, { x: 980, y: 150 }, { x: 1260, y: 130 }, { x: 1520, y: 145 },
        ],
        [
          { x: 500, y: 900 }, { x: 600, y: 800 }, { x: 740, y: 770 }, { x: 900, y: 750 }, { x: 1080, y: 720 }, { x: 1280, y: 670 }, { x: 1520, y: 640 },
        ],
      ],
      rivers: [{
        w: 58,
        pts: [{ x: 1046, y: 150 }, { x: 1024, y: 290 }, { x: 1048, y: 430 }, { x: 1022, y: 570 }, { x: 1036, y: 720 }],
      }],
    },
    paths,
    pads: resolvePads(paths, [...crossPads(paths, 4), { p: 0, t: 0.14, side: -1 }, { p: 1, t: 0.16, side: 1 }, { p: 0, t: 0.26, side: -1 }, { p: 1, t: 0.28, side: 1 }, { p: 0, t: 0.84, side: 1 }, { p: 1, t: 0.86, side: -1 }]),
    callIcons: [CI(1276, 220, 0), CI(1276, 596, 1)],
    props: beside(paths, 22, [
      { k: 'hedgerow', p: 0, t: 0.2, side: -1, gap: 22, s: 1.4 },
      { k: 'hedgerow', p: 1, t: 0.24, side: 1, gap: 22, s: 1.3 },
      { k: 'farmhouse', p: 0, t: 0.46, side: -1, gap: 16 },
      { k: 'farmhouse', p: 1, t: 0.46, side: 1, gap: 16 },
      { k: 'bunker', p: 0, t: 0.66, side: 1, gap: 14 },
      { k: 'bunker', p: 1, t: 0.66, side: -1, gap: 14 },
      { k: 'wreck', p: 0, t: 0.58, side: -1, gap: 10 },
      { k: 'wreck', p: 1, t: 0.58, side: 1, gap: 10 },
      { k: 'sandbags', p: 0, t: 0.78, side: 1, gap: 8 },
      { k: 'wire', p: 1, t: 0.8, side: -1, gap: 8 },
      { k: 'pine', p: 0, t: 0.88, side: -1, gap: 14 },
      { k: 'telegraph', p: 0, t: 0.06, side: 1, gap: 24 },
    ]),
    waves: defenseWaves(3, 2, { armor: true }),
    startGold: 450,
    startLives: 24,
    seed: 3313,
  };
})();

/** Stage 4. Villers-Bocage — Double Hairpin: one village road doubling back twice. */
const AXIS_STAGE_4: StageDef = (() => {
  const paths = doubleHairpin(
    [[1364, 202], [1268, 206], [1120, 218], [1022, 242], [906, 224], [752, 230], [590, 240], [470, 256], [420, 314], [456, 362], [578, 354], [726, 352], [882, 358], [1002, 364], [1062, 398], [1074, 456], [1022, 486], [872, 490], [712, 494], [552, 498], [392, 502], [230, 504], [-90, 498]],
    [[1500, 700], [1396, 668], [1288, 634], [1184, 606], [1100, 570], [1076, 512], [1048, 484], [1022, 486], [872, 490], [712, 494], [552, 498], [392, 502], [230, 504], [-90, 498]],
  );
  return {
    id: 'wall-4',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 4 — Villers-Bocage Chokepoint',
    subtitle: 'One road through the village, doubling back on itself. Make the armour pay for every metre.',
    theme: 'town',
    roadWidth: 20,
    entry: 'offmap',
    crossing: 'stone',
    relief: {
      bluffs: [
        [
          { x: -220, y: 160 }, { x: 140, y: 145 }, { x: 400, y: 160 }, { x: 680, y: 145 }, { x: 960, y: 155 }, { x: 1240, y: 140 }, { x: 1520, y: 155 },
        ],
        [
          { x: 560, y: 900 }, { x: 660, y: 800 }, { x: 800, y: 760 }, { x: 960, y: 740 }, { x: 1120, y: 710 }, { x: 1300, y: 670 }, { x: 1520, y: 640 },
        ],
      ],
      rivers: [{
        w: 34,
        pts: [{ x: 330, y: 160 }, { x: 312, y: 300 }, { x: 332, y: 440 }, { x: 310, y: 580 }, { x: 322, y: 720 }],
      }],
    },
    paths,
    pads: resolvePads(paths, [
      { x: 250, y: 440 }, { x: 250, y: 556 },
      { x: 404, y: 442 }, { x: 404, y: 556 },
      { x: 616, y: 446 }, { x: 616, y: 556 },
      { x: 700, y: 294 }, { x: 700, y: 424 },
      { x: 1032, y: 438 }, { x: 1040, y: 570 },
    ]),
    callIcons: [CI(1196, 214, 0), CI(1204, 590, 1)],
    props: beside(paths, 20, [
      { k: 'facade', p: 0, t: 0.22, side: -1, gap: 14, s: 1.1 },
      { k: 'facade', p: 0, t: 0.34, side: -1, gap: 14 },
      { k: 'facade', p: 0, t: 0.5, side: 1, gap: 14 },
      { k: 'facade', p: 0, t: 0.6, side: 1, gap: 14 },
      { k: 'facade', p: 0, t: 0.72, side: -1, gap: 14 },
      { k: 'cobbles', p: 0, t: 0.56, side: 1, gap: 4, s: 1.4 },
      { k: 'streetlamp', p: 0, t: 0.44, side: -1, gap: 18 },
      { k: 'rubble', p: 0, t: 0.64, side: -1, gap: 6 },
      { k: 'wreck', p: 0, t: 0.78, side: 1, gap: 10 },
      { k: 'sandbags', p: 1, t: 0.6, side: 1, gap: 10 },
      { k: 'wire', p: 1, t: 0.2, side: 1, gap: 8 },
      { k: 'telegraph', p: 0, t: 0.04, side: 1, gap: 22 },
    ]),
    waves: defenseWaves(4, 2, { armor: true }),
    startGold: 420,
    startLives: 22,
    seed: 4414,
  };
})();

/** Stage 5. Calais — Y-Funnel under the coastal battery. Theater 1 finale. */
const AXIS_STAGE_5: StageDef = (() => {
  const paths = yFunnel(
    [[1150, 300], [1054, 308], [952, 330], [856, 360], [766, 396]],
    [[1150, 606], [1056, 602], [956, 568], [864, 530], [780, 488]],
    [664, 440],
    [[540, 424], [452, 406], [396, 432], [330, 412], [240, 414], [-90, 406]],
  );
  return {
    id: 'wall-5',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 5 — Calais Coastal Battery',
    subtitle: 'The heaviest fortifications in the west, and a super-heavy breakthrough tank. Hold the battery.',
    theme: 'coast',
    roadWidth: 22,
    entry: 'landing-craft',
    crossing: 'pontoon',
    relief: {
      bluffs: [
        [
          { x: 420, y: 900 }, { x: 540, y: 790 }, { x: 700, y: 750 }, { x: 860, y: 730 }, { x: 1040, y: 700 }, { x: 1220, y: 650 }, { x: 1520, y: 610 },
        ],
        [
          { x: -220, y: 540 }, { x: 60, y: 520 }, { x: 250, y: 480 }, { x: 390, y: 410 }, { x: 500, y: 300 }, { x: 550, y: 140 },
        ],
        [
          { x: -220, y: 100 }, { x: 120, y: 86 }, { x: 380, y: 100 }, { x: 680, y: 84 }, { x: 980, y: 100 }, { x: 1260, y: 82 }, { x: 1520, y: 100 },
        ],
      ],
      rivers: [{
        w: 86,
        pts: [{ x: 900, y: 160 }, { x: 872, y: 300 }, { x: 900, y: 440 }, { x: 872, y: 580 }, { x: 894, y: 720 }],
      }],
    },
    paths,
    pads: resolvePads(paths, yPads(paths, { x: 664, y: 440 }, false)),
    callIcons: [CI(1108, 296, 0), CI(1108, 598, 1)],
    props: beside(paths, 22, [
      { k: 'bunker', p: 0, t: 0.3, side: -1, gap: 16 },
      { k: 'bunker', p: 1, t: 0.3, side: 1, gap: 16 },
      { k: 'bunker', p: 0, t: 0.86, side: -1, gap: 16 },
      { k: 'hedgehog', p: 1, t: 0.06, side: 1, gap: 24 },
      { k: 'hedgehog', p: 0, t: 0.06, side: -1, gap: 24 },
      { k: 'wire', p: 0, t: 0.5, side: -1, gap: 8 },
      { k: 'wire', p: 1, t: 0.54, side: 1, gap: 8 },
      { k: 'sandbags', p: 0, t: 0.72, side: 1, gap: 8 },
      { k: 'crater', p: 1, t: 0.72, side: -1, gap: 10 },
      { k: 'wreck', p: 1, t: 0.4, side: 1, gap: 10 },
      { k: 'pine', p: 0, t: 0.94, side: 1, gap: 14 },
      { k: 'barrels', p: 1, t: 0.16, side: -1, gap: 10 },
      { k: 'telegraph', p: 0, t: 0.1, side: 1, gap: 22 },
    ]),
    waves: defenseWaves(5, 2, { boss: true, armor: true }),
    startGold: 750,
    startLives: 28,
    seed: 5515,
  };
})();

/** Stage 6. Arnhem — Dual-Fork Gauntlet: merge, steel bridge, bunker island. */
const AXIS_STAGE_6: StageDef = (() => {
  const paths = [
    // Both approaches meet on the east-bank ramp, then cross the Rhine on one bridge.
    route([1340, 180], [1250, 206], [1160, 250], [1080, 320], [1030, 384], [1004, 414], [940, 414], [860, 414], [794, 414], [716, 414], [666, 410], [616, 404], [572, 396], [516, 356], [448, 334], [374, 336], [306, 368], [260, 398], [208, 396], [144, 408], [-90, 412]),
    route([1340, 628], [1250, 602], [1160, 560], [1080, 492], [1030, 440], [1004, 414], [940, 414], [860, 414], [794, 414], [716, 414], [666, 410], [616, 404], [572, 396], [516, 438], [448, 460], [374, 458], [306, 426], [260, 398], [208, 396], [144, 408], [-90, 412]),
  ];
  return {
    id: 'wall-6',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 6 — Arnhem Bridgehead',
    subtitle: 'Paratroopers are dropping on both banks. Two roads merge at the ramp and the bridge must stay closed.',
    theme: 'river',
    roadWidth: 22,
    entry: 'offmap',
    crossing: 'steel',
    relief: {
      bluffs: [
        [
          { x: -220, y: 520 }, { x: 60, y: 500 }, { x: 250, y: 450 }, { x: 380, y: 360 }, { x: 470, y: 220 }, { x: 510, y: 80 },
        ],
        [
          { x: 920, y: 900 }, { x: 950, y: 760 }, { x: 1010, y: 650 }, { x: 1100, y: 560 }, { x: 1220, y: 500 }, { x: 1520, y: 450 },
        ],
      ],
      rivers: [{
        w: 132,
        pts: [
          { x: 880, y: -180 }, { x: 856, y: 60 }, { x: 880, y: 200 }, { x: 856, y: 340 },
          { x: 882, y: 480 }, { x: 858, y: 620 }, { x: 878, y: 900 },
        ],
      }],
    },
    paths,
    pads: resolvePads(paths, [...crossPads(paths, 4), { x: 520, y: 414 }, { x: 462, y: 414 }, { x: 404, y: 414 }, { x: 346, y: 414 }, { x: 292, y: 414 }, { p: 0, t: 0.78, side: 1 }, { p: 0, t: 0.78, side: -1 }, { p: 0, t: 0.86, side: 1 }, { p: 0, t: 0.86, side: -1 }]),
    callIcons: [CI(1276, 192, 0), CI(1276, 618, 1)],
    props: beside(paths, 22, [
      { k: 'facade', p: 0, t: 0.3, side: -1, gap: 16 },
      { k: 'facade', p: 1, t: 0.3, side: 1, gap: 16 },
      { k: 'dropzone', p: 0, t: 0.08, side: -1, gap: 20 },
      { k: 'streetlamp', p: 0, t: 0.58, side: 1, gap: 18 },
      { k: 'cobbles', p: 1, t: 0.58, side: -1, gap: 4, s: 1.4 },
      { k: 'rubble', p: 0, t: 0.72, side: 1, gap: 6 },
      { k: 'sandbags', p: 0, t: 0.66, side: -1, gap: 8 },
      { k: 'wire', p: 1, t: 0.66, side: 1, gap: 8 },
      { k: 'wreck', p: 1, t: 0.84, side: -1, gap: 10 },
      { k: 'marsh', p: 1, t: 0.06, side: -1, gap: 18, s: 1.1 },
      { k: 'reeds', p: 1, t: 0.14, side: -1, gap: 8 },
      { k: 'telegraph', p: 0, t: 0.2, side: 1, gap: 22 },
    ]),
    waves: defenseWaves(6, 2, { airborne: true, armor: true }),
    startGold: 700,
    startLives: 26,
    seed: 6616,
  };
})();

/** Stage 7. Nijmegen — Crossroads over the Waal: two spans, one crossing. */
const AXIS_STAGE_7: StageDef = (() => {
  const paths = [
    route([1340, 232], [1220, 250], [1100, 268], [992, 288], [884, 322], [790, 356], [702, 388], [598, 404], [470, 408], [330, 406], [180, 402], [-90, 396]),
    route([1340, 590], [1220, 600], [1100, 584], [992, 556], [884, 522], [800, 494], [742, 448], [706, 400], [650, 340], [576, 292], [456, 268], [320, 262], [180, 266], [-90, 260]),
  ];
  return {
    id: 'wall-7',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 7 — Nijmegen Corridor',
    subtitle: 'Two lanes, one bridge, and a column that cannot be allowed to reach the far bank.',
    theme: 'river',
    roadWidth: 23,
    entry: 'offmap',
    crossing: 'steel',
    relief: {
      bluffs: [
        [
          { x: -220, y: 120 }, { x: 160, y: 100 }, { x: 440, y: 120 }, { x: 720, y: 100 }, { x: 1000, y: 118 }, { x: 1280, y: 100 }, { x: 1520, y: 118 },
        ],
        [
          { x: 560, y: 900 }, { x: 660, y: 790 }, { x: 800, y: 750 }, { x: 960, y: 730 }, { x: 1120, y: 700 }, { x: 1300, y: 660 }, { x: 1520, y: 630 },
        ],
      ],
      rivers: [{
        w: 122,
        pts: [
          { x: 880, y: -180 }, { x: 858, y: 60 }, { x: 882, y: 200 }, { x: 858, y: 340 },
          { x: 884, y: 480 }, { x: 860, y: 620 }, { x: 880, y: 900 },
        ],
      }],
    },
    paths,
    pads: resolvePads(paths, [...crossPads(paths, 4), { p: 0, t: 0.14, side: -1 }, { p: 1, t: 0.16, side: 1 }, { p: 0, t: 0.26, side: -1 }, { p: 1, t: 0.28, side: 1 }, { p: 0, t: 0.84, side: 1 }, { p: 1, t: 0.86, side: -1 }]),
    callIcons: [CI(1276, 240, 0), CI(1276, 592, 1)],
    props: beside(paths, 23, [
      { k: 'facade', p: 0, t: 0.24, side: -1, gap: 14 },
      { k: 'facade', p: 0, t: 0.38, side: -1, gap: 14 },
      { k: 'facade', p: 1, t: 0.26, side: 1, gap: 14 },
      { k: 'streetlamp', p: 0, t: 0.6, side: -1, gap: 18 },
      { k: 'streetlamp', p: 1, t: 0.6, side: 1, gap: 18 },
      { k: 'cobbles', p: 0, t: 0.56, side: 1, gap: 4, s: 1.4 },
      { k: 'rubble', p: 1, t: 0.56, side: -1, gap: 6 },
      { k: 'sandbags', p: 0, t: 0.74, side: 1, gap: 8 },
      { k: 'wire', p: 1, t: 0.74, side: -1, gap: 8 },
      { k: 'wreck', p: 1, t: 0.86, side: 1, gap: 10 },
      { k: 'reeds', p: 0, t: 0.06, side: -1, gap: 10 },
      { k: 'telegraph', p: 0, t: 0.16, side: 1, gap: 22 },
    ]),
    waves: defenseWaves(7, 2, { airborne: true, armor: true, heavy: true }),
    startGold: 850,
    startLives: 30,
    seed: 7717,
  };
})();

/** Stage 8. Oosterbeek — Fortified Island: the shrinking perimeter around the crossroads. */
const AXIS_STAGE_8: StageDef = (() => {
  const paths = islandLanes(
    [[1172, 500], [1092, 452]],
    [1016, 412],
    786,
    412,
    [618, 412],
    [[506, 410], [406, 426], [302, 408], [206, 422], [-90, 416]],
  );
  return {
    id: 'wall-8',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 8 — Oosterbeek Perimeter',
    subtitle: 'The drop zones have collapsed into a shrinking perimeter. Every treeline is a firing step.',
    theme: 'forest',
    roadWidth: 20,
    entry: 'forest-trail',
    crossing: 'stone',
    relief: {
      bluffs: [
        [
          { x: -220, y: 110 }, { x: 160, y: 95 }, { x: 440, y: 115 }, { x: 720, y: 95 }, { x: 1000, y: 110 }, { x: 1280, y: 95 }, { x: 1520, y: 110 },
        ],
        [
          { x: 460, y: 900 }, { x: 580, y: 800 }, { x: 720, y: 760 }, { x: 880, y: 740 }, { x: 1060, y: 710 }, { x: 1260, y: 670 }, { x: 1520, y: 630 },
        ],
      ],
      rivers: [{
        w: 40,
        pts: [{ x: 470, y: 150 }, { x: 452, y: 300 }, { x: 470, y: 440 }, { x: 450, y: 580 }, { x: 462, y: 720 }],
      }],
    },
    paths,
    pads: resolvePads(paths, islandPads({ x: 1016, y: 412 }, { x: 618, y: 412 }, false)),
    callIcons: [CI(1132, 486, 0)],
    props: beside(paths, 20, [
      { k: 'pinecluster', p: 0, t: 0.28, side: -1, gap: 20, s: 1.2 },
      { k: 'pinecluster', p: 1, t: 0.28, side: 1, gap: 20, s: 1.1 },
      { k: 'bunker', p: 0, t: 0.5, side: -1, gap: 14 },
      { k: 'bunker', p: 1, t: 0.5, side: 1, gap: 14 },
      { k: 'sandbags', p: 0, t: 0.6, side: -1, gap: 8 },
      { k: 'wire', p: 1, t: 0.6, side: 1, gap: 8 },
      { k: 'dropzone', p: 0, t: 0.04, side: 1, gap: 26 },
      { k: 'crater', p: 0, t: 0.86, side: -1, gap: 10 },
      { k: 'wreck', p: 0, t: 0.76, side: 1, gap: 10 },
      { k: 'hedgehog', p: 1, t: 0.86, side: 1, gap: 10 },
      { k: 'pine', p: 0, t: 0.94, side: -1, gap: 14 },
      { k: 'pinecluster', p: 1, t: 0.06, side: -1, gap: 22, s: 1.1 },
    ]),
    waves: defenseWaves(8, 2, { airborne: true, heavy: true }),
    startGold: 750,
    startLives: 28,
    seed: 8818,
  };
})();

/** Stage 9. Scheldt — Y-Funnel across the flooded polders, two dikes one bridge. */
const AXIS_STAGE_9: StageDef = (() => {
  const paths = yFunnel(
    [[1146, 304], [1050, 312], [948, 334], [852, 362], [762, 398]],
    [[1146, 602], [1052, 598], [952, 564], [860, 526], [776, 486]],
    [660, 440],
    [[536, 424], [448, 406], [392, 432], [326, 412], [236, 414], [-90, 406]],
  );
  return {
    id: 'wall-9',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 9 — Scheldt Estuary Floodlands',
    subtitle: 'The polders are under water. Two dikes, one pontoon bridge, and the Canadians know the way.',
    theme: 'marsh',
    roadWidth: 19,
    entry: 'embankment',
    crossing: 'pontoon',
    relief: {
      bluffs: [
        [
          { x: 380, y: 900 }, { x: 500, y: 790 }, { x: 650, y: 750 }, { x: 810, y: 720 }, { x: 990, y: 690 }, { x: 1180, y: 650 }, { x: 1520, y: 610 },
        ],
        [
          { x: -220, y: 500 }, { x: 60, y: 480 }, { x: 250, y: 440 }, { x: 390, y: 370 }, { x: 500, y: 260 }, { x: 550, y: 100 },
        ],
      ],
      rivers: [
        {
          w: 74,
          pts: [{ x: 900, y: 160 }, { x: 878, y: 300 }, { x: 902, y: 440 }, { x: 878, y: 580 }, { x: 898, y: 720 }],
        },
        {
          w: 56,
          pts: [{ x: 380, y: 150 }, { x: 360, y: 300 }, { x: 382, y: 440 }, { x: 358, y: 580 }, { x: 374, y: 720 }],
        },
      ],
    },
    paths,
    pads: resolvePads(paths, yPads(paths, { x: 660, y: 440 }, false)),
    callIcons: [CI(1104, 304, 0), CI(1104, 594, 1)],
    props: beside(paths, 19, [
      { k: 'marsh', p: 0, t: 0.3, side: -1, gap: 22, s: 1.3 },
      { k: 'marsh', p: 1, t: 0.3, side: 1, gap: 22, s: 1.2 },
      { k: 'reeds', p: 0, t: 0.5, side: -1, gap: 8 },
      { k: 'reeds', p: 1, t: 0.52, side: 1, gap: 8 },
      { k: 'bunker', p: 0, t: 0.72, side: -1, gap: 14 },
      { k: 'bunker', p: 1, t: 0.72, side: 1, gap: 14 },
      { k: 'wire', p: 0, t: 0.84, side: 1, gap: 8 },
      { k: 'sandbags', p: 1, t: 0.84, side: -1, gap: 8 },
      { k: 'wreck', p: 1, t: 0.6, side: 1, gap: 10 },
      { k: 'farmhouse', p: 0, t: 0.9, side: -1, gap: 16 },
      { k: 'pine', p: 1, t: 0.06, side: -1, gap: 20 },
      { k: 'telegraph', p: 0, t: 0.1, side: 1, gap: 22 },
      { k: 'barrels', p: 1, t: 0.14, side: 1, gap: 10 },
    ]),
    waves: defenseWaves(9, 2, { airborne: true, heavy: true }),
    startGold: 900,
    startLives: 30,
    seed: 9919,
  };
})();

/** Stage 10. Eindhoven — Dual-Fork Gauntlet on the highway. Theater 2 finale. */
const AXIS_STAGE_10: StageDef = (() => {
  const paths = [
    route([1212, 180], [1110, 204], [1000, 238], [884, 282], [804, 328], [744, 374], [694, 406], [620, 418], [570, 414], [520, 408], [476, 400], [420, 360], [352, 338], [278, 340], [210, 372], [164, 402], [112, 400], [48, 412], [-90, 416]),
    route([1212, 628], [1110, 606], [1000, 572], [884, 528], [804, 482], [744, 436], [694, 420], [620, 418], [570, 414], [520, 408], [476, 400], [420, 442], [352, 464], [278, 462], [210, 430], [164, 402], [112, 400], [48, 412], [-90, 416]),
  ];
  return {
    id: 'wall-10',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 10 — Eindhoven Highway',
    subtitle: 'The road to Eindhoven is open and the whole Guards Armoured Division is coming down it.',
    theme: 'town',
    roadWidth: 24,
    entry: 'city-gate',
    crossing: 'steel',
    relief: {
      bluffs: [
        [
          { x: -220, y: 150 }, { x: 140, y: 135 }, { x: 420, y: 150 }, { x: 700, y: 135 }, { x: 980, y: 150 }, { x: 1260, y: 135 }, { x: 1520, y: 150 },
        ],
        [
          { x: 560, y: 900 }, { x: 660, y: 790 }, { x: 800, y: 750 }, { x: 960, y: 730 }, { x: 1120, y: 700 }, { x: 1300, y: 660 }, { x: 1520, y: 630 },
        ],
      ],
      rivers: [{
        w: 96,
        pts: [
          { x: 900, y: -180 }, { x: 876, y: 60 }, { x: 900, y: 200 }, { x: 876, y: 340 },
          { x: 902, y: 480 }, { x: 878, y: 620 }, { x: 898, y: 900 },
        ],
      }],
    },
    paths,
    pads: resolvePads(paths, [...crossPads(paths, 4), { x: 404, y: 418 }, { x: 462, y: 418 }, { x: 520, y: 418 }, { x: 300, y: 418 }, { x: 244, y: 418 }, { p: 0, t: 0.78, side: 1 }, { p: 0, t: 0.78, side: -1 }, { p: 0, t: 0.86, side: 1 }, { p: 0, t: 0.86, side: -1 }, { p: 0, t: 0.92, side: 1 }]),
    callIcons: [CI(1146, 192, 0), CI(1146, 616, 1)],
    props: beside(paths, 24, [
      { k: 'facade', p: 0, t: 0.28, side: -1, gap: 16, s: 1.1 },
      { k: 'facade', p: 1, t: 0.28, side: 1, gap: 16 },
      { k: 'facade', p: 0, t: 0.5, side: 1, gap: 14 },
      { k: 'barricade', p: 1, t: 0.5, side: -1, gap: 10 },
      { k: 'streetlamp', p: 0, t: 0.6, side: -1, gap: 18 },
      { k: 'cobbles', p: 1, t: 0.6, side: 1, gap: 4, s: 1.4 },
      { k: 'rubble', p: 0, t: 0.74, side: 1, gap: 6 },
      { k: 'wreck', p: 0, t: 0.86, side: 1, gap: 10 },
      { k: 'wreck', p: 1, t: 0.9, side: -1, gap: 10 },
      { k: 'sandbags', p: 0, t: 0.68, side: -1, gap: 8 },
      { k: 'wire', p: 1, t: 0.68, side: 1, gap: 8 },
      { k: 'hedgehog', p: 1, t: 0.12, side: 1, gap: 10 },
      { k: 'telegraph', p: 0, t: 0.1, side: 1, gap: 22 },
    ]),
    waves: defenseWaves(10, 2, { boss: true, armor: true, heavy: true, airborne: true }),
    startGold: 1250,
    startLives: 40,
    seed: 10120,
  };
})();

export const ALLIED_STAGES: StageDef[] = [
  ALLIED_STAGE_1, ALLIED_STAGE_2, ALLIED_STAGE_3, ALLIED_STAGE_4, ALLIED_STAGE_5,
  ALLIED_STAGE_6, ALLIED_STAGE_7, ALLIED_STAGE_8, ALLIED_STAGE_9, ALLIED_STAGE_10,
];

export const AXIS_STAGES: StageDef[] = [
  AXIS_STAGE_1, AXIS_STAGE_2, AXIS_STAGE_3, AXIS_STAGE_4, AXIS_STAGE_5,
  AXIS_STAGE_6, AXIS_STAGE_7, AXIS_STAGE_8, AXIS_STAGE_9, AXIS_STAGE_10,
];

export const ALL_STAGES: StageDef[] = [...ALLIED_STAGES, ...AXIS_STAGES];

// Every prop is settled against the finished lanes, pads and rivers so decor can
// never sit on a road, in water, on a tower node or in a bridge mouth.
ALL_STAGES.forEach(settlePads);
ALL_STAGES.forEach(settleProps);

/** First-stage fallback used by title/deployment paths that predate the roster. */
export const STAGES: Record<FactionId, StageDef> = {
  allied: ALLIED_STAGE_1,
  axis: AXIS_STAGE_1,
};

export const stageById = (id: string): StageDef | undefined =>
  ALL_STAGES.find((s) => s.id === id);

/** Coastline polyline for coastal themes (sea lies to the south-east). */
export const COASTLINE = [
  { x: 640, y: 820 }, { x: 760, y: 760 }, { x: 900, y: 720 }, { x: 1040, y: 690 },
  { x: 1150, y: 620 }, { x: 1240, y: 520 }, { x: 1300, y: 420 }, { x: 1360, y: 330 },
  { x: 1600, y: 280 },
];
