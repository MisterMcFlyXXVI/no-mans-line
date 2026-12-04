// ─────────────────────────────────────────────────────────────────────────────
// Campaign battlefields. Logical space is 1280 × 720.
// Lane geometry, coastlines and relief live in ./layouts.ts (compass flow,
// LCVP-only entries, dual exits). Everything else here is derived from those
// lanes: tower pads (autoPads), exit signs, call icons, route fork, hazards,
// and roadside props that can never sit on a road, in water or on a tower.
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
import { LAYOUTS, type LayoutDef, seaDepth } from './layouts';

export const LOGICAL_W = 1280;
export const LOGICAL_H = 720;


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
  sunkenlane: 72, hedgerow: 58, marsh: 54, pinecluster: 48, rubble: 26, stonewall: 38, wire: 40,
  sandbags: 34, wreck: 34, crater: 24, hedgehog: 22, streetlamp: 7, telegraph: 8, barrels: 16,
  rocks: 22, cobbles: 34, reeds: 20, dropzone: 38, pine: 28,
  factory: 64, girders: 30, streetbarricade: 38, rail: 46, scorched: 52, yard: 56,
  spruce: 28, stormpine: 28, snag: 26, scrub: 24, copse: 54, teeth: 40, buriedwreck: 38, crates: 20, signpost: 12, farmruin: 50,
};


/**
 * Spatial clearance contract, shared by the generators below and asserted by
 * scripts/map-audit.ts. `roadWidth` on a stage is the road's half-width, so
 * "half the road + N" is `roadWidth + N`.
 */
export const CLEAR = {
  /** Pad centre to every road centreline: half the road + 34 px. */
  padRoad: 34,
  /** Pad centre to pad centre. */
  padPad: 78,
  /** Pad centre to any standing prop's footprint edge (r · 0.5). */
  propPad: 58,
  /** Road edge to any prop's footprint edge (r · 0.75). */
  propRoad: 18,
  /** Checkpoint flags stand on the outer shoulder, half the road + 16 px out. */
  flagShoulder: 16,
  /** Flag to pads and buildings. */
  flagClear: 48,
  /** Exit field sign to any prop footprint. */
  signClear: 52,
} as const;

/** Nearest legal pad distance from a road centreline, and the outer limit of the band. */
export const padMin = (rw: number): number => rw + CLEAR.padRoad;
export const padMax = (rw: number): number => rw + 48;
/**
 * Firing ring used to score a pad's leverage (separate road runs inside it):
 * the base range of the shortest-reaching tower, so every tower bought on a
 * leveraged pad really covers both runs.
 */
export const LEVERAGE_RING = 150;

/** Footprint radius of a prop kind (decor clearance; mirrors the audit table). */
export const propRadius = (k: PropKind): number => RAD[k] ?? 18;

/** Ground decals that may lie on the road surface. */
export const SURFACE = new Set<PropKind>(['cobbles', 'crater']);

/** Minimum centre distance from a road centreline for a prop of kind k at scale s. */
export const propRoadMin = (rw: number, k: PropKind, s = 1): number => rw + CLEAR.propRoad + propRadius(k) * s * 0.75;

/** Minimum centre distance from a pad centre for a prop of kind k at scale s. */
export const propPadMin = (k: PropKind, s = 1): number => CLEAR.propPad + propRadius(k) * s * 0.5;

/** Two pads are too close when their built footprints touch or their centres are < 78 px apart. */
/**
 * A pad too close to a field sign: the 92 px board plus the tower's own
 * footprint and gun reach (≈62 px) sideways, and the board height vertically.
 */
export const signHitsPad = (g: Vec2, q: Vec2): boolean =>
  Math.abs(q.x - g.x) < 46 + 62 && q.y - g.y > -62 - SEP_H / 2 && q.y - g.y < 8 + SEP_H / 2;
const padsClash = (a: Vec2, b: Vec2, k = 1): boolean => sepK(a, b) < k || Math.hypot(a.x - b.x, a.y - b.y) < CLEAR.padPad;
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

/** Screen height (px at s = 1) of props tall enough to hide a tower standing behind them. */
const PROP_HEIGHT: Partial<Record<PropKind, number>> = {
  factory: 104, church: 96, facade: 72, farmhouse: 54, burnedhouse: 48, ruin: 42, farmruin: 42, copse: 96, telegraph: 60, streetlamp: 50,
  pine: 60, spruce: 74, stormpine: 58, snag: 56, pinecluster: 66,
};

/**
 * A tall prop standing in front of a pad (larger y) whose silhouette rises
 * over the tower: the building's width plus a tower half-width sideways, and
 * its height plus a tower's height up the page.
 */
export function propOccludesPad(kind: PropKind, s: number, q: Vec2, pad: Vec2): boolean {
  const h = PROP_HEIGHT[kind];
  if (!h) return false;
  const up = q.y - pad.y;
  return up > 0 && up < h * s + 34 && Math.abs(q.x - pad.x) < propRadius(kind) * s * 0.9 + 40;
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
  return exitSigns(stage).some((g) => Math.abs(q.x - g.x) < 50 + SEP_W / 2 && q.y - g.y > -62 - SEP_H / 2 && q.y - g.y < 8 + SEP_H / 2);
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



/** Roadside decor solved from a lane sample so nothing can land on the road. */
type PropRef = { k: PropKind; p: number; t: number; side: 1 | -1; gap?: number; r?: number; s?: number };

/**
 * A dry-land chokepoint flanking lane `p` at fraction `t`: the cover that
 * stands in for the streams the inland maps no longer carry.
 */
type ChokeStyle = 'ruin' | 'hedge' | 'crater' | 'trench' | 'teeth';
function choke(p: number, t: number, style: ChokeStyle): PropRef[] {
  switch (style) {
    case 'ruin':
      return [
        { k: 'ruin', p, t, side: -1, gap: 8, s: 1.1 },
        { k: 'rubble', p, t: t + 0.02, side: 1, gap: 6, s: 1.2 },
        { k: 'crater', p, t: t + 0.05, side: 1, gap: 14 },
      ];
    case 'hedge':
      return [
        { k: 'hedgerow', p, t, side: -1, gap: 6, s: 1.15 },
        { k: 'hedgerow', p, t: t + 0.03, side: 1, gap: 6, s: 1.15 },
        { k: 'sandbags', p, t: t + 0.06, side: -1, gap: 8 },
      ];
    case 'crater':
      return [
        { k: 'crater', p, t: t - 0.03, side: -1, gap: 8, s: 1.2 },
        { k: 'crater', p, t, side: 1, gap: 8 },
        { k: 'crater', p, t: t + 0.04, side: -1, gap: 12, s: 0.9 },
        { k: 'rocks', p, t: t + 0.02, side: 1, gap: 22 },
      ];
    case 'trench':
      return [
        { k: 'sandbags', p, t, side: -1, gap: 6, s: 1.2 },
        { k: 'sandbags', p, t: t + 0.02, side: 1, gap: 6, s: 1.2 },
        { k: 'wire', p, t: t - 0.03, side: 1, gap: 10 },
        { k: 'crater', p, t: t + 0.05, side: -1, gap: 12 },
      ];
    case 'teeth':
      return [
        { k: 'teeth', p, t, side: -1, gap: 6 },
        { k: 'teeth', p, t: t + 0.02, side: 1, gap: 6 },
        { k: 'wire', p, t: t + 0.05, side: -1, gap: 10 },
      ];
  }
}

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

const WATER_KINDS = new Set<PropKind>(['marsh', 'reeds']);

/** Index of the pad closest to `at`. */
function nearestPad(pads: Vec2[], at: Vec2): number {
  let best = 0;
  pads.forEach((p, i) => {
    if (Math.hypot(p.x - at.x, p.y - at.y) < Math.hypot(pads[best].x - at.x, pads[best].y - at.y)) best = i;
  });
  return best;
}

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
  signs: ExitSign[] = [],
  placedProps: PropDef[] = [],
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
      const need = Math.max(stage.roadWidth + r + 3, propRoadMin(stage.roadWidth, prop.kind, prop.s ?? 1));
      if (near.d < need) return -Infinity;
      for (const pt of propPoints(prop.kind, q, prop.r ?? 0, prop.s ?? 1)) {
        if (nearestLane(splines, pt).d < propRoadMin(stage.roadWidth, prop.kind, prop.s ?? 1)) return -Infinity;
      }
      score += Math.min(60, near.d - need);
    }
    if (!wetOk && propPoints(prop.kind, q, prop.r ?? 0, prop.s ?? 1).some((pt) => inWater(stage, pt, Math.max(16, r * 1.2)))) return -Infinity;
    for (const pad of stage.pads) {
      for (const pt of propPoints(prop.kind, q, prop.r ?? 0, prop.s ?? 1)) {
        if (propHitsPad(pad, pt, r)) return -Infinity;
        if (Math.hypot(pt.x - pad.x, pt.y - pad.y) < propPadMin(prop.kind, prop.s ?? 1)) return -Infinity;
        if (propOccludesPad(prop.kind, prop.s ?? 1, pt, pad)) return -Infinity;
      }
    }
    for (const g of signs) {
      if (Math.hypot(q.x - g.x, q.y - 28 - g.y) < CLEAR.signClear + r * 0.5) return -Infinity;
    }
    for (const o of placedProps) {
      if (Math.hypot(q.x - o.x, q.y - o.y) < (r + propRadius(o.kind) * (o.s ?? 1)) * 0.55) return -Infinity;
    }
    for (const c of crossings) {
      if (Math.hypot(q.x - c.x, q.y - c.y) < stage.roadWidth * 2.2 + r * 0.55 + 2) return -Infinity;
    }
    for (const e of entryMouths(stage)) {
      for (const pt of propPoints(prop.kind, q, prop.r ?? 0, prop.s ?? 1)) if (Math.hypot(pt.x - e.x, pt.y - e.y) < ENTRY_CLEAR + r) return -Infinity;
    }
    // Nothing stands in the surf or the sea (hedgehogs and wire may sit on the sand).
    if (stage.coast) {
      const beachOk = prop.kind === 'hedgehog' || prop.kind === 'wire';
      for (const pt of propPoints(prop.kind, q, prop.r ?? 0, prop.s ?? 1)) if (seaDepth(stage.coast, pt) > (beachOk ? -14 : -72)) return -Infinity;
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
    const lo = padMin(stage.roadWidth) + 2;
    const hi = padMax(stage.roadWidth) - 2;
    const roadD = (q: Vec2) => nearestLane(splines, q).d;
    const adrift = off.d < lo || off.d > hi;
    const nearEntry = (q: Vec2) => entryMouths(stage).some((e) => Math.hypot(q.x - e.x, q.y - e.y) < PAD_ENTRY_CLEAR);
    const crowded = stage.pads.some((o, j) => j < i && padsClash(o, pad)) || blocksObjective(stage, pad) || nearEntry(pad);
    if (!wet && !adrift && !crowded) return;
    const sp = splines[off.lane];
    if (!sp) return;
    const d0 = sp.nearest(pad).d;
    const free = (q: Vec2) =>
      !inWater(stage, q, 40) &&
      roadD(q) >= lo &&
      roadD(q) <= hi &&
      !stage.pads.some((o, j) => j !== i && padsClash(o, q)) &&
      !blocksObjective(stage, q) &&
      !nearEntry(q);
    for (let u = 0; u <= 300; u += 20) {
      for (const dir of u === 0 ? [0] : [1, -1]) {
        const at = sp.sample(Math.max(0, Math.min(sp.length, d0 + dir * u)));
        for (let k = lo; k <= hi; k += 4) {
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

/** Props tall enough to clip a flag or a tower (everything but ground decals). */
export const FLAT_PROPS = new Set<PropKind>(['cobbles', 'crater', 'wire', 'yard', 'rail', 'marsh', 'reeds', 'dropzone', 'sunkenlane']);

/**
 * Checkpoint flags stand on the outer road shoulder (half the road + 16 px)
 * and slide along the lane until they clear every pad, building and road.
 */
/** A flag spot on a river bank or a bridgehead (the abutments stand within ~40 px of the water). */
export function flagNearRiver(stage: StageDef, q: Vec2): boolean {
  return (stage.relief?.rivers ?? []).some((r) => distToRiver(r, q) < r.w / 2 + 40);
}

function settleFlags(stage: StageDef): void {
  const cfg = stage.attack;
  if (!cfg) return;
  const sps = stage.paths.map((p) => new PathSpline(p));
  const rw = stage.roadWidth;
  const off = rw + CLEAR.flagShoulder;
  const flags: Vec2[] = [];
  const ok = (q: Vec2): boolean => {
    if (q.x < 40 || q.x > 1240 || q.y < 120 || q.y > 690) return false;
    if (sps.some((sp) => sp.nearest(q).dist < rw + 10)) return false;
    if (stage.pads.some((p) => Math.hypot(p.x - q.x, p.y - q.y) < CLEAR.flagClear + 30)) return false;
    if (stage.props.some((o) => !FLAT_PROPS.has(o.kind) && Math.hypot(o.x - q.x, o.y - q.y) < CLEAR.flagClear + propRadius(o.kind) * (o.s ?? 1) * 0.5)) return false;
    if (exitSigns(stage).some((g) => Math.hypot(g.x - q.x, g.y - 28 - q.y) < 70)) return false;
    // Off the water and clear of bridge abutments.
    if (flagNearRiver(stage, q)) return false;
    return !flags.some((f) => Math.hypot(f.x - q.x, f.y - q.y) < 60);
  };
  for (const cp of cfg.checkpoints) {
    const sp = sps[cp.path];
    const d0 = cp.frac * sp.length;
    let pick: Vec2 | null = null;
    for (let u = 0; u <= 700 && !pick; u += 8) {
      for (const dir of u ? [1, -1] : [1]) {
        const at = sp.sample(Math.max(0, Math.min(sp.length, d0 + dir * u)));
        for (const side of [1, -1]) {
          const q = { x: Math.round(at.x - Math.sin(at.angle) * side * off), y: Math.round(at.y + Math.cos(at.angle) * side * off) };
          if (ok(q)) {
            pick = q;
            break;
          }
        }
        if (pick) break;
      }
    }
    const at = sp.sample(d0);
    const f = pick ?? { x: Math.round(at.x - Math.sin(at.angle) * off), y: Math.round(at.y + Math.cos(at.angle) * off) };
    flags.push(f);
    // The capture point follows its flag, so the bonus pays out where the flag stands.
    cp.frac = Math.round((sp.nearest(f).d / sp.length) * 1000) / 1000;
  }
  cfg.flags = flags;
}

/**
 * The decor clearance contract for one prop (authored or scattered): off
 * every road, clear of every pad, flag and exit sign. Shared by the terrain
 * scatterers and scripts/map-audit.ts.
 */
export function decorClear(stage: StageDef, splines: PathSpline[], q: Vec2, kind: PropKind, s = 1): boolean {
  const r = propRadius(kind) * s;
  if (!SURFACE.has(kind) && splines.some((sp) => sp.nearest(q).dist < propRoadMin(stage.roadWidth, kind, s))) return false;
  for (const pad of stage.pads) {
    if (Math.hypot(pad.x - q.x, pad.y - q.y) < propPadMin(kind, s) || propHitsPad(pad, q, r) || propOccludesPad(kind, s, q, pad)) return false;
  }
  if (!FLAT_PROPS.has(kind)) {
    for (const f of stage.attack?.flags ?? []) if (Math.hypot(f.x - q.x, f.y - q.y) < CLEAR.flagClear + r * 0.5) return false;
  }
  for (const g of exitSigns(stage)) if (Math.hypot(g.x - q.x, g.y - 28 - q.y) < CLEAR.signClear + r * 0.5) return false;
  return true;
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
  const signs = exitSigns(stage);
  const placed: PropDef[] = [];
  for (const prop of stage.props) {
    const pos = solveProp(stage, splines, crossings, prop, signs, placed);
    prop.x = pos.x;
    prop.y = pos.y;
    placed.push(prop);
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

// ── Layout plumbing: everything below is derived from LAYOUTS lanes ───────

const lanesOf = (l: LayoutDef): Vec2[][] => l.lanes.map((ln) => ln.map(([x, y]) => ({ x, y })));

const reliefOf = (l: LayoutDef): NonNullable<StageDef['relief']> => ({
  bluffs: (l.bluffs ?? []).map((b) => b.map(([x, y]) => ({ x, y }))),
  rivers: (l.rivers ?? []).map((r) => ({ w: r.w, pts: r.pts.map(([x, y]) => ({ x, y })) })),
});

const inView = (p: Vec2, m = 0) => p.x >= m && p.x <= LOGICAL_W - m && p.y >= m && p.y <= LOGICAL_H - m;

/** Distance along a lane where it last leaves the visible sheet (its exit gate). */
function exitD(sp: PathSpline): number {
  let last = sp.length;
  for (let d = sp.length; d >= 0; d -= 4) {
    if (inView(sp.sample(d), 2)) {
      last = d;
      break;
    }
  }
  return last;
}

/** Distance along a lane where it first becomes visible (its entry gate). */
function entryD(sp: PathSpline): number {
  for (let d = 0; d <= sp.length; d += 4) if (inView(sp.sample(d), 2)) return d;
  return 0;
}

export interface ExitSign {
  lane: number;
  /** Ground point of the sign (stake feet). */
  x: number;
  y: number;
  /** Road point beside the sign and the road heading there. */
  roadX: number;
  roadY: number;
  angle: number;
}

/**
 * One field sign per distinct exit, planted beside the road just inside the
 * sheet, on whichever side keeps it in view — works for any road heading.
 */
export function exitSigns(stage: Pick<StageDef, 'paths' | 'roadWidth'>): ExitSign[] {
  const sps = stage.paths.map((p) => new PathSpline(p));
  const out: ExitSign[] = [];
  const seen: Vec2[] = [];
  sps.forEach((sp, lane) => {
    const end = sp.sample(sp.length);
    if (seen.some((q) => Math.hypot(q.x - end.x, q.y - end.y) < 40)) return;
    seen.push(end);
    // Search back from the exit gate, both sides, for a spot whose whole
    // banner (92 px wide, 56 px tall above its stakes) is in view and off every road.
    const clear = (q: Vec2) => {
      if (q.x < 64 || q.x > LOGICAL_W - 64 || q.y < 120 || q.y > LOGICAL_H - 14) return false;
      for (const fx of [-46, 0, 46])
        for (const fy of [0, -28, -56]) {
          const pt = { x: q.x + fx, y: q.y + fy };
          if (Math.min(...sps.map((o) => o.nearest(pt).dist)) < stage.roadWidth + 6) return false;
        }
      return true;
    };
    let pick: { q: Vec2; s: ReturnType<PathSpline['sample']> } | null = null;
    for (const back of [96, 130, 170, 210, 260, 320]) {
      const s = sp.sample(Math.max(0, exitD(sp) - back));
      const nx = -Math.sin(s.angle);
      const ny = Math.cos(s.angle);
      for (const k of ny > 0 ? [-1, 1] : [1, -1]) {
        for (const off of [30, 46, 62, 80, 100]) {
          const q = { x: Math.round(s.x + nx * k * (stage.roadWidth + off)), y: Math.round(s.y + ny * k * (stage.roadWidth + off) + (k * ny > 0 ? 56 : 0)) };
          if (clear(q)) {
            pick = { q, s };
            break;
          }
        }
        if (pick) break;
      }
      if (pick) break;
    }
    const s = pick?.s ?? sp.sample(Math.max(0, exitD(sp) - 96));
    const best = pick?.q ?? { x: s.x, y: s.y - stage.roadWidth - 20 };
    out.push({
      lane,
      x: best.x,
      y: best.y,
      roadX: s.x,
      roadY: s.y,
      angle: s.angle,
    });
  });
  return out;
}

/** Early-call icons sit on each distinct entry road just inside the sheet. */
function entryIcons(paths: Vec2[][]): { x: number; y: number; path: number }[] {
  const out: { x: number; y: number; path: number }[] = [];
  paths.forEach((p, i) => {
    const sp = new PathSpline(p);
    const s = sp.sample(Math.min(sp.length, entryD(sp) + 46));
    if (out.some((q) => Math.hypot(q.x - s.x, q.y - s.y) < 60)) return;
    out.push({ x: Math.round(s.x), y: Math.round(s.y), path: i });
  });
  return out;
}

/**
 * Route marker for attack mode: where shared lanes diverge, or where separate
 * lanes first come closest (a crossing or a merge).
 */
function forkPoint(paths: Vec2[][]): Vec2 {
  const a = new PathSpline(paths[0]);
  const b = new PathSpline(paths[1]);
  const start0 = a.sample(0);
  const start1 = b.sample(0);
  if (Math.hypot(start0.x - start1.x, start0.y - start1.y) < 4) {
    let last = a.sample(0);
    for (let d = 0; d <= a.length; d += 4) {
      const s = a.sample(d);
      if (b.nearest(s).dist > 4) break;
      last = s;
    }
    return { x: Math.round(last.x), y: Math.round(last.y) };
  }
  // Separate landings / entries: the marker sits between the two entry roads.
  const e0 = a.sample(entryD(a) + 70);
  const e1 = b.sample(entryD(b) + 70);
  return { x: Math.round((e0.x + e1.x) / 2), y: Math.round((e0.y + e1.y) / 2) };
}

/** Attack-mode minefields and wire, laid on the road itself. */
function laneHazards(paths: Vec2[][]): AttackHazard[] {
  const sps = paths.map((p) => new PathSpline(p));
  const at = (lane: number, f: number) => {
    const sp = sps[lane];
    const d0 = entryD(sp);
    const d1 = exitD(sp);
    return sp.sample(d0 + (d1 - d0) * f);
  };
  const pts = [at(0, 0.3), at(1, 0.34), at(0, 0.62), at(1, 0.66)];
  const out: AttackHazard[] = pts.map((p) => H('mine', Math.round(p.x), Math.round(p.y)));
  const w = at(0, 0.48);
  out.push(H('wire', Math.round(w.x), Math.round(w.y)));
  return out;
}

type AttackHazard = ReturnType<typeof H>;

/**
 * Automatic tower line. Candidates sit 50–62 px off every road; each is scored
 * by how many separate road runs pass inside its 120 px firing ring (bends,
 * forks, switchbacks and crossings score 2+), then placed greedily with the
 * built-tower footprint, HUD zones, water, bridges, landings and exit signs
 * all kept clear. Deterministic.
 */
function autoPads(paths: Vec2[][], l: LayoutDef, n: number, attack: boolean, roadWidth: number): Vec2[] {
  const sps = paths.map((p) => new PathSpline(p));
  const rivers = reliefOf(l).rivers ?? [];
  const nearestD = (q: Vec2) => Math.min(...sps.map((sp) => sp.nearest(q).dist));
  const runs = (q: Vec2) => {
    const reps: Vec2[] = [];
    for (const sp of sps) {
      let inside = false;
      for (let d = 0; d <= sp.length; d += 8) {
        const s = sp.sample(d);
        const hit = Math.hypot(s.x - q.x, s.y - q.y) <= LEVERAGE_RING;
        if (hit && !inside && !reps.some((r) => Math.hypot(r.x - s.x, r.y - s.y) < 30)) reps.push(s);
        inside = hit;
      }
    }
    return reps.length;
  };
  const crossings: Vec2[] = [];
  for (const sp of sps)
    for (const r of rivers) {
      let wasOut = true;
      for (let d = 0; d <= sp.length; d += 8) {
        const s = sp.sample(d);
        const inside = distToRiver(r, s) < r.w / 2;
        if (inside && wasOut && !crossings.some((c) => Math.hypot(c.x - s.x, c.y - s.y) < 40)) crossings.push(s);
        wasOut = !inside;
      }
    }
  const landings = paths.map((p) => p[0]).filter((p) => inView(p));
  const signs = exitSigns({ paths, roadWidth });
  const hud = (q: Vec2) =>
    q.x < 72 || q.x > 1208 || q.y < 104 || q.y > 632 ||
    (q.x < 500 && q.y < 128) || (q.x > 1010 && q.y < 132) || (q.x < 270 && q.y > 560) ||
    (attack && q.x > 140 && q.x < 680 && q.y > 586);
  const legal = (q: Vec2) => {
    if (hud(q)) return false;
    const nd = nearestD(q);
    if (nd < padMin(roadWidth) + 2 || nd > padMax(roadWidth) - 2) return false;
    if (rivers.some((r) => distToRiver(r, q) < r.w / 2 + 40)) return false;
    if (l.coast && seaDepth(l.coast, q) > -76) return false;
    if (crossings.some((c) => Math.hypot(c.x - q.x, c.y - q.y) < 96)) return false;
    if (landings.some((e) => Math.hypot(e.x - q.x, e.y - q.y) < PAD_ENTRY_CLEAR + 30)) return false;
    if (signs.some((g) => signHitsPad(g, q))) return false;
    return true;
  };
  const cands: { q: Vec2; runs: number; mid: number }[] = [];
  sps.forEach((sp) => {
    const d0 = entryD(sp);
    const d1 = exitD(sp);
    for (let d = d0; d <= d1; d += 10) {
      const s = sp.sample(d);
      for (const side of [1, -1])
        for (const off of [roadWidth + 38, roadWidth + 44]) {
          const q = { x: Math.round(s.x - Math.sin(s.angle) * side * off), y: Math.round(s.y + Math.cos(s.angle) * side * off) };
          if (!legal(q)) continue;
          cands.push({ q, runs: runs(q), mid: Math.min(d - d0, d1 - d) });
        }
    }
  });
  // Route samples (visible road only) used to reward covering new ground.
  const route: Vec2[] = [];
  for (const sp of sps) for (let d = entryD(sp); d <= exitD(sp); d += 10) route.push(sp.sample(d));
  const covered = new Array(route.length).fill(false);
  const REACH = 150;
  /** Pads within POD px of each other count as one tower group. */
  const POD = 130;
  const podSize = (q: Vec2) => {
    // Size of the group q would join (single-link), including q itself.
    const seen = new Set<number>();
    const stack = placed.map((p, i) => [p, i] as const).filter(([p]) => Math.hypot(p.x - q.x, p.y - q.y) < POD).map(([, i]) => i);
    while (stack.length) {
      const i = stack.pop()!;
      if (seen.has(i)) continue;
      seen.add(i);
      placed.forEach((p, j) => {
        if (!seen.has(j) && Math.hypot(p.x - placed[i].x, p.y - placed[i].y) < POD) stack.push(j);
      });
    }
    return seen.size + 1;
  };

  const placed: Vec2[] = [];
  let cap = 3;
  while (placed.length < n) {
    let best: (typeof cands)[number] | null = null;
    let bestScore = -Infinity;
    for (const c of cands) {
      if (placed.some((p) => padsClash(p, c.q, 1.02))) continue;
      // Kingdom Rush cadence: towers come in pairs or trios at several points
      // along the route, with open ground between groups — never one clump.
      const pod = podSize(c.q);
      if (pod > cap) continue;
      let gain = 0;
      route.forEach((r, k) => {
        if (!covered[k] && Math.hypot(r.x - c.q.x, r.y - c.q.y) < REACH) gain++;
      });
      const partner = placed.some((p) => {
        const d = Math.hypot(p.x - c.q.x, p.y - c.q.y);
        return d > 80 && d < POD;
      });
      const score =
        (c.runs >= 2 ? 10 : 0) + Math.min(c.runs, 3) * 2 + // bends, forks, parallel legs
        gain * 0.5 + // uncovered road (≈5 per 100 px)
        (partner && pod === 2 ? 6 : 0) - // pair up a lone tower
        (pod === 3 ? 4 : 0) + // trios allowed, pairs preferred
        Math.min(c.mid, 300) / 100;
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (!best && cap < 6) {
      // Cramped map: let one group grow rather than fail.
      cap++;
      continue;
    }
    if (!best) throw new Error(`autoPads: only ${placed.length}/${n} legal pads`);
    placed.push(best.q);
    route.forEach((r, k) => {
      if (Math.hypot(r.x - best!.q.x, r.y - best!.q.y) < REACH) covered[k] = true;
    });
  }
  return placed;
}










/**
 * Shared escalation script for the Axis campaign. All fourteen Allied classes
 * enter the roster across the ten stages: rockets from Stage 5, heavies from
 * Stage 7, T28 bosses at the two theater finales.
 */
function defenseWaves(
  level: number,
  lanes: number,
  opts: { boss?: boolean; bosses?: number; airborne?: boolean; armor?: boolean; heavy?: boolean; late?: number } = {},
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
  // Extra super-heavies (Berlin finale) roll in behind the first, alternating lanes.
  for (let b = 1; b < (opts.bosses ?? 1); b++) w8.push(WG('boss', 1, 1, 20 + b * 16, at(b + 1)));
  // Late-wave pressure (Ardennes finale): extra armour and assault infantry
  // stacked on both lanes, so a static Tier 3 line breaks without upgrades.
  const late = opts.late ?? 0;
  const lp = (base: number) => Math.round(base * late * k);
  const w6: SpawnGroup[] = [];
  if (late > 0) {
    w6.push(WG('tank', Math.max(1, lp(1.5)), 6, 12, at(1)), WG('assault', lp(6), 0.8, 8, at(1)));
    w7.push(WG('heavy', Math.max(1, lp(1.2)), 6, 16, at(0)), WG('assault', lp(8), 0.7, 10, at(0)), WG('tank', lp(2), 5, 20, at(1)));
    w8.push(WG('heavy', Math.max(1, lp(1.4)), 5, 18, at(0)), WG('tank', lp(3), 4, 14, at(0)), WG('rifleman', lp(14), 0.5, 16, at(1)), WG('flamer', lp(4), 2, 20, at(1)));
  }
  const keep = (g: SpawnGroup[]) => g.filter((x) => x.count > 0);

  return [
    wave(Infinity, WG('rifleman', n(7), 1.4, 0, at(0)), WG('scout', n(4), 1.1, 6, at(1))),
    wave(20, WG('rifleman', n(7), 1.2, 0, at(1)), WG('rifleman', n(5), 1.3, 2, at(0)), WG('medic', n(2), 4, 5, at(1)), WG('assault', n(4), 1.5, 8, at(0))),
    wave(21, WG('rifleman', n(8), 1.2, 0, at(0)), WG('sapper', n(3), 2, 3, at(1)), WG('officer', 1, 1, 6, at(1)), WG('scout', n(6), 0.8, 10, at(0)), WG('recon', 1, 1, 14, at(1))),
    wave(22, WG('para', n(opts.airborne ? 10 : 6), opts.airborne ? 0.4 : 0.5, 2, at(2)), WG('rifleman', n(10), 1, 0, at(1)), WG('flamer', n(2), 3, 8, at(0)), WG('halftrack', 1, 1, 12, at(1))),
    wave(23, WG('assault', n(8), 1, 0, at(0)), WG('officer', n(2), 5, 3, at(1)), WG('medic', n(2), 4, 4, at(1)), WG('halftrack', n(opts.armor ? 3 : 2), 6, 10, at(0)), WG('recon', n(2), 4, 14, at(1))),
    wave(24, WG('tank', n(opts.armor ? 2 : 1), 1, 0, at(0)), WG('flamer', n(3), 3, 4, at(1)), WG('sapper', n(3), 2, 6, at(1)), WG('scout', n(8), 0.6, 10, at(0)), WG('recon', n(2), 4, 16, at(1)), ...keep(w6)),
    wave(26, ...keep(w7)),
    wave(30, ...keep(w8)),
  ];
}

// ─────────────────────────────────────────────────────────────────────────────
// CAMPAIGN I — THE PUSH
// ─────────────────────────────────────────────────────────────────────────────

/** Stage 1. Omaha — Y-Funnel: two Higgins craft merge into one bluff road. */
const ALLIED_STAGE_1: StageDef = (() => {
  const L = LAYOUTS['push-1'];
  const paths = lanesOf(L);
  return {
    id: 'push-1',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 1 — Omaha Beachhead Breakout',
    subtitle: 'Normandy, June 1944. Two waves come ashore; the bluff road is the only way off the sand.',
    theme: 'coast',
    roadWidth: 20,
    entry: L.coast ? 'landing-craft' : 'offmap',
    coast: L.coast,
    crossing: 'timber',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 8, true, 20),
    callIcons: entryIcons(paths),
    props: beside(paths, 20, [
      ...choke(0, 0.55, 'trench'),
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
      hazards: laneHazards(paths),
      checkpoints: [CP(0, 0.42, 45), CP(0, 0.8, 70), CP(1, 0.4, 45), CP(1, 0.78, 70)],
      fork: { ...forkPoint(paths), labels: ['Bluff Road', 'Dune Track'] },
    },
  };
})();

/** Stage 2. Pointe du Hoc — Double Hairpin cut into the cliff tunnels. */
const ALLIED_STAGE_2: StageDef = (() => {
  const L = LAYOUTS['push-2'];
  const paths = lanesOf(L);
  return {
    id: 'push-2',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 2 — Pointe du Hoc Cliffs',
    subtitle: 'Rangers climb the cliff ladders at dawn. The casemates sit above the switchbacks.',
    theme: 'bluff',
    roadWidth: 19,
    entry: L.coast ? 'landing-craft' : 'offmap',
    coast: L.coast,
    crossing: 'stone',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 7, true, 19),
    callIcons: entryIcons(paths),
    props: beside(paths, 19, [
      ...choke(0, 0.5, 'crater'),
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
      hazards: laneHazards(paths),
      checkpoints: [CP(0, 0.34, 45), CP(0, 0.72, 80), CP(1, 0.42, 40)],
      fork: { ...forkPoint(paths), labels: ['Cliff Ladders', 'Casemate Road'] },
    },
  };
})();

/** Stage 3. Sainte-Mère-Église — Fortified Island around the church square. */
const ALLIED_STAGE_3: StageDef = (() => {
  const L = LAYOUTS['push-3'];
  const paths = lanesOf(L);
  return {
    id: 'push-3',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 3 — Sainte-Mère-Église Night Drop',
    subtitle: 'A scattered night drop. Take the church square, then the causeway beyond it.',
    theme: 'night',
    roadWidth: 20,
    entry: L.coast ? 'landing-craft' : 'offmap',
    coast: L.coast,
    crossing: 'stone',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 8, true, 20),
    callIcons: entryIcons(paths),
    props: beside(paths, 20, [
      ...choke(0, 0.3, 'ruin'),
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
      hazards: laneHazards(paths),
      checkpoints: [CP(0, 0.4, 50), CP(0, 0.72, 80), CP(1, 0.4, 50)],
      fork: { ...forkPoint(paths), labels: ['Church Square', 'Orchard Cut'] },
    },
  };
})();

/** Stage 4. Bocage — Crossroads: two sunken lanes cross at the orchard square. */
const ALLIED_STAGE_4: StageDef = (() => {
  const L = LAYOUTS['push-4'];
  const paths = lanesOf(L);
  return {
    id: 'push-4',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 4 — Bocage Hedgerow Ambush',
    subtitle: 'Sunken lanes cross at an orchard. Whoever holds the crossing holds the bocage.',
    theme: 'bocage',
    roadWidth: 20,
    entry: L.coast ? 'landing-craft' : 'offmap',
    coast: L.coast,
    crossing: 'stone',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 8, true, 20),
    callIcons: entryIcons(paths),
    props: beside(paths, 20, [
      ...choke(0, 0.22, 'hedge'),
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
      hazards: laneHazards(paths),
      checkpoints: [CP(0, 0.3, 50), CP(0, 0.68, 80), CP(1, 0.34, 55), CP(1, 0.72, 85)],
      fork: { ...forkPoint(paths), labels: ['Sunken Lane', 'Hedgerow Cut'] },
    },
  };
})();

/** Stage 5. Carentan — Y-Funnel of two causeways over the flooded marsh. */
const ALLIED_STAGE_5: StageDef = (() => {
  const L = LAYOUTS['push-5'];
  const paths = lanesOf(L);
  return {
    id: 'push-5',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 5 — Carentan Causeway',
    subtitle: 'Two causeways over one flooded marsh. Both end at the same stone bridge.',
    theme: 'marsh',
    roadWidth: 19,
    entry: L.coast ? 'landing-craft' : 'offmap',
    coast: L.coast,
    crossing: 'pontoon',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 8, true, 19),
    callIcons: entryIcons(paths),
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
      hazards: laneHazards(paths),
      checkpoints: [CP(0, 0.3, 55), CP(0, 0.72, 90), CP(1, 0.34, 55), CP(1, 0.74, 90)],
      fork: { ...forkPoint(paths), labels: ['Causeway', 'Marsh Track'] },
    },
  };
})();

/** Stage 6. Saint-Lô — Fortified Island in the ruined boulevard. */
const ALLIED_STAGE_6: StageDef = (() => {
  const L = LAYOUTS['push-6'];
  const paths = lanesOf(L);
  return {
    id: 'push-6',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 6 — Saint-Lô Ruins',
    subtitle: 'A city in rubble. The boulevard splits around a cratered plaza and rejoins at the cathedral block.',
    theme: 'town',
    roadWidth: 22,
    entry: L.coast ? 'landing-craft' : 'offmap',
    coast: L.coast,
    crossing: 'stone',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 8, true, 22),
    callIcons: entryIcons(paths),
    props: beside(paths, 22, [
      ...choke(0, 0.7, 'ruin'),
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
      hazards: laneHazards(paths),
      checkpoints: [CP(0, 0.4, 60), CP(0, 0.72, 100), CP(1, 0.4, 60), CP(1, 0.74, 100)],
      fork: { ...forkPoint(paths), labels: ['Boulevard', 'Rubble Cut'] },
    },
  };
})();

/** Stage 7. Falaise — Crossroads, two sally-ports crossing at the orchard X. */
const ALLIED_STAGE_7: StageDef = (() => {
  const L = LAYOUTS['push-7'];
  const paths = lanesOf(L);
  return {
    id: 'push-7',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 7 — Falaise Pocket',
    subtitle: 'The pocket is closing. Two tracks cross in the orchard; the Panzers are waiting on the far side.',
    theme: 'bocage',
    roadWidth: 22,
    entry: L.coast ? 'landing-craft' : 'offmap',
    coast: L.coast,
    crossing: 'stone',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 8, true, 22),
    callIcons: entryIcons(paths),
    props: beside(paths, 22, [
      ...choke(1, 0.5, 'crater'),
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
      hazards: laneHazards(paths),
      checkpoints: [CP(0, 0.32, 65), CP(0, 0.7, 105), CP(1, 0.34, 65), CP(1, 0.72, 105)],
      fork: { ...forkPoint(paths), labels: ['Crossroads', 'Orchard Cut'] },
    },
  };
})();

/** Stage 8. Seine — Dual-Fork Gauntlet: two steel bridges, a merge, a bunker island. */
const ALLIED_STAGE_8: StageDef = (() => {
  const L = LAYOUTS['push-8'];
  const paths = lanesOf(L);
  return {
    id: 'push-8',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 8 — Seine River Crossing',
    subtitle: 'Two riveted steel spans, one far bank, and a bunker complex between them. Get the armour across.',
    theme: 'river',
    roadWidth: 22,
    entry: L.coast ? 'landing-craft' : 'offmap',
    coast: L.coast,
    crossing: 'steel',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 10, true, 22),
    callIcons: entryIcons(paths),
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
      hazards: laneHazards(paths),
      checkpoints: [CP(0, 0.26, 70), CP(0, 0.68, 110), CP(1, 0.26, 70), CP(1, 0.7, 110)],
      fork: { ...forkPoint(paths), labels: ['North Span', 'South Span'] },
    },
  };
})();

/** Stage 9. Paris — Crossroads through a bombed underpass and a canal bridge. */
const ALLIED_STAGE_9: StageDef = (() => {
  const L = LAYOUTS['push-9'];
  const paths = lanesOf(L);
  return {
    id: 'push-9',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 9 — Outskirts of Paris',
    subtitle: 'Boulevards barricaded street by street. Break the belt before the city rises.',
    theme: 'town',
    roadWidth: 24,
    entry: L.coast ? 'landing-craft' : 'offmap',
    coast: L.coast,
    crossing: 'steel',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 9, true, 24),
    callIcons: entryIcons(paths),
    props: beside(paths, 24, [
      ...choke(1, 0.6, 'ruin'),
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
      hazards: laneHazards(paths),
      checkpoints: [CP(0, 0.3, 70), CP(0, 0.68, 115), CP(1, 0.34, 70), CP(1, 0.7, 115)],
      fork: { ...forkPoint(paths), labels: ['Boulevard', 'Side Street'] },
    },
  };
})();

/** Stage 10. Hürtgen — Double Hairpin through the forest tunnels. */
const ALLIED_STAGE_10: StageDef = (() => {
  const L = LAYOUTS['push-10'];
  const paths = lanesOf(L);
  return {
    id: 'push-10',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 10 — Hürtgen Forest Edge',
    subtitle: 'The trees close in. Two logging cuts double back to the same bunker line.',
    theme: 'forest',
    roadWidth: 19,
    entry: L.coast ? 'landing-craft' : 'offmap',
    coast: L.coast,
    crossing: 'timber',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 8, true, 19),
    callIcons: entryIcons(paths),
    props: beside(paths, 19, [
      ...choke(0, 0.4, 'trench'),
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
      hazards: laneHazards(paths),
      checkpoints: [CP(0, 0.3, 75), CP(0, 0.68, 120), CP(1, 0.4, 60), CP(1, 0.8, 100)],
      fork: { ...forkPoint(paths), labels: ['Timber Road', 'Bunker Trail'] },
    },
  };
})();

// ─────────────────────────────────────────────────────────────────────────────
// CAMPAIGN II — THE WALL
// ─────────────────────────────────────────────────────────────────────────────

/** Stage 1. Atlantic Wall — Y-Funnel: two landing waves, one bluff road. */
const AXIS_STAGE_1: StageDef = (() => {
  const L = LAYOUTS['wall-1'];
  const paths = lanesOf(L);
  return {
    id: 'wall-1',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 1 — Atlantic Wall Sector 4',
    subtitle: 'Calvados coast, June 1944. Landing craft hit the beach at dawn.',
    theme: 'coast',
    roadWidth: 20,
    entry: L.coast ? 'landing-craft' : 'offmap',
    coast: L.coast,
    crossing: 'timber',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 11, false, 20),
    callIcons: entryIcons(paths),
    props: beside(paths, 20, [
      ...choke(1, 0.45, 'trench'),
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
  const L = LAYOUTS['wall-2'];
  const paths = lanesOf(L);
  return {
    id: 'wall-2',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 2 — Cherbourg Peninsula',
    subtitle: 'The port is the last deep-water harbor. Hold both approaches until the charges are set.',
    theme: 'coast',
    roadWidth: 21,
    entry: L.coast ? 'landing-craft' : 'offmap',
    coast: L.coast,
    crossing: 'stone',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 10, false, 21),
    callIcons: entryIcons(paths),
    props: beside(paths, 21, [
      ...choke(0, 0.6, 'ruin'),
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
  const L = LAYOUTS['wall-3'];
  const paths = lanesOf(L);
  return {
    id: 'wall-3',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 3 — Caen Defensive Arc',
    subtitle: 'Open ground, long fields of fire, and a British armoured corps on two converging roads.',
    theme: 'bocage',
    roadWidth: 22,
    entry: L.coast ? 'landing-craft' : 'offmap',
    coast: L.coast,
    crossing: 'stone',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 10, false, 22),
    callIcons: entryIcons(paths),
    props: beside(paths, 22, [
      ...choke(1, 0.7, 'ruin'),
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
  const L = LAYOUTS['wall-4'];
  const paths = lanesOf(L);
  return {
    id: 'wall-4',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 4 — Villers-Bocage Chokepoint',
    subtitle: 'One road through the village, doubling back on itself. Make the armour pay for every metre.',
    theme: 'town',
    roadWidth: 20,
    entry: L.coast ? 'landing-craft' : 'offmap',
    coast: L.coast,
    crossing: 'stone',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 10, false, 20),
    callIcons: entryIcons(paths),
    props: beside(paths, 20, [
      ...choke(0, 0.6, 'hedge'),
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
  const L = LAYOUTS['wall-5'];
  const paths = lanesOf(L);
  return {
    id: 'wall-5',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 5 — Calais Coastal Battery',
    subtitle: 'The heaviest fortifications in the west, and a super-heavy breakthrough tank. Hold the battery.',
    theme: 'coast',
    roadWidth: 22,
    entry: L.coast ? 'landing-craft' : 'offmap',
    coast: L.coast,
    crossing: 'pontoon',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 11, false, 22),
    callIcons: entryIcons(paths),
    props: beside(paths, 22, [
      ...choke(0, 0.55, 'trench'),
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
  const L = LAYOUTS['wall-6'];
  const paths = lanesOf(L);
  return {
    id: 'wall-6',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 6 — Arnhem Bridgehead',
    subtitle: 'Paratroopers are dropping on both banks. Two roads merge at the ramp and the bridge must stay closed.',
    theme: 'river',
    roadWidth: 22,
    entry: L.coast ? 'landing-craft' : 'offmap',
    coast: L.coast,
    crossing: 'steel',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 12, false, 22),
    callIcons: entryIcons(paths),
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
  const L = LAYOUTS['wall-7'];
  const paths = lanesOf(L);
  return {
    id: 'wall-7',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 7 — Nijmegen Corridor',
    subtitle: 'Two lanes, one bridge, and a column that cannot be allowed to reach the far bank.',
    theme: 'river',
    roadWidth: 23,
    entry: L.coast ? 'landing-craft' : 'offmap',
    coast: L.coast,
    crossing: 'steel',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 10, false, 23),
    callIcons: entryIcons(paths),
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
  const L = LAYOUTS['wall-8'];
  const paths = lanesOf(L);
  return {
    id: 'wall-8',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 8 — Oosterbeek Perimeter',
    subtitle: 'The drop zones have collapsed into a shrinking perimeter. Every treeline is a firing step.',
    theme: 'forest',
    roadWidth: 20,
    entry: L.coast ? 'landing-craft' : 'offmap',
    coast: L.coast,
    crossing: 'stone',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 11, false, 20),
    callIcons: entryIcons(paths),
    props: beside(paths, 20, [
      ...choke(0, 0.85, 'crater'),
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
  const L = LAYOUTS['wall-9'];
  const paths = lanesOf(L);
  return {
    id: 'wall-9',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 9 — Scheldt Estuary Floodlands',
    subtitle: 'The polders are under water. Two dikes, one pontoon bridge, and the Canadians know the way.',
    theme: 'marsh',
    roadWidth: 19,
    entry: L.coast ? 'landing-craft' : 'offmap',
    coast: L.coast,
    crossing: 'pontoon',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 10, false, 19),
    callIcons: entryIcons(paths),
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
  const L = LAYOUTS['wall-10'];
  const paths = lanesOf(L);
  return {
    id: 'wall-10',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 10 — Eindhoven Highway',
    subtitle: 'The road to Eindhoven is open and the whole Guards Armoured Division is coming down it.',
    theme: 'town',
    roadWidth: 24,
    entry: L.coast ? 'landing-craft' : 'offmap',
    coast: L.coast,
    crossing: 'steel',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 12, false, 24),
    callIcons: entryIcons(paths),
    props: beside(paths, 24, [
      ...choke(0, 0.62, 'ruin'),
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

// ── THEATER 3 — THE ARDENNES (winter) ─────────────────────────────────────

const ALLIED_STAGE_11: StageDef = (() => {
  const L = LAYOUTS['push-11'];
  const paths = lanesOf(L);
  return {
    id: 'push-11',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 11 — Bastogne Perimeter',
    subtitle: 'The ring is broken from the south. Punch north to Houffalize or east to the relief column.',
    theme: 'winter',
    roadWidth: 20,
    entry: 'offmap',
    crossing: 'timber',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 8, true, 20),
    callIcons: entryIcons(paths),
    props: beside(paths, 20, [
      ...choke(0, 0.5, 'trench'),
      { k: 'copse', p: 0, t: 0.16, side: -1, gap: 22, s: 1.1 },
      { k: 'copse', p: 1, t: 0.7, side: 1, gap: 22 },
      { k: 'spruce', p: 0, t: 0.4, side: 1, gap: 20 },
      { k: 'farmruin', p: 0, t: 0.3, side: 1, gap: 10 },
      { k: 'buriedwreck', p: 1, t: 0.5, side: -1, gap: 10 },
      { k: 'crater', p: 0, t: 0.62, side: -1, gap: 10 },
      { k: 'wire', p: 1, t: 0.36, side: 1, gap: 8 },
      { k: 'burnedhouse', p: 0, t: 0.82, side: -1, gap: 16 },
      { k: 'barrels', p: 1, t: 0.86, side: 1, gap: 8 },
      { k: 'rocks', p: 0, t: 0.08, side: 1, gap: 14 },
      { k: 'telegraph', p: 1, t: 0.2, side: -1, gap: 22 },
    ]),
    waves: [],
    startGold: 560,
    startLives: 1,
    seed: 10211,
    attack: {
      startSupplies: 560,
      income: 19,
      target: 26,
      timeLimit: 640,
      fortifications: [
        F(0, 'axis_barracks', 2, 0, [1, 1]),
        F(1, 'axis_rapid', 2, 1, [1, 1]),
        F(2, 'axis_antitank', 2, 0, [1, 1]),
        F(3, 'axis_artillery', 2, 0, [1, 1]),
        F(4, 'axis_rapid', 2, 0, [1, 1]),
        F(5, 'axis_barracks', 2, 1, [1, 1]),
        F(6, 'axis_antitank', 2, 1, [1, 1]),
        F(7, 'axis_artillery', 2, 1, [1, 1]),
      ],
      hazards: laneHazards(paths),
      checkpoints: [CP(0, 0.32, 80), CP(0, 0.7, 120), CP(1, 0.38, 70), CP(1, 0.78, 110)],
      fork: { ...forkPoint(paths), labels: ['Houffalize Road', 'Relief Column'] },
    },
  };
})();

const ALLIED_STAGE_12: StageDef = (() => {
  const L = LAYOUTS['push-12'];
  const paths = lanesOf(L);
  return {
    id: 'push-12',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 12 — Foy Snowfields',
    subtitle: 'Two snow tracks cross the open fields to the frozen creek. The tree line is full of guns.',
    theme: 'winter',
    roadWidth: 20,
    entry: 'offmap',
    crossing: 'timber',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 8, true, 20),
    callIcons: entryIcons(paths),
    props: beside(paths, 20, [
      { k: 'copse', p: 0, t: 0.16, side: -1, gap: 22, s: 1.1 },
      { k: 'copse', p: 1, t: 0.7, side: 1, gap: 22 },
      { k: 'spruce', p: 0, t: 0.4, side: 1, gap: 20 },
      { k: 'farmruin', p: 0, t: 0.3, side: 1, gap: 10 },
      { k: 'buriedwreck', p: 1, t: 0.5, side: -1, gap: 10 },
      { k: 'crater', p: 0, t: 0.62, side: -1, gap: 10 },
      { k: 'wire', p: 1, t: 0.36, side: 1, gap: 8 },
      { k: 'burnedhouse', p: 0, t: 0.82, side: -1, gap: 16 },
      { k: 'barrels', p: 1, t: 0.86, side: 1, gap: 8 },
      { k: 'rocks', p: 0, t: 0.08, side: 1, gap: 14 },
      { k: 'telegraph', p: 1, t: 0.2, side: -1, gap: 22 },
    ]),
    waves: [],
    startGold: 580,
    startLives: 1,
    seed: 10212,
    attack: {
      startSupplies: 580,
      income: 19,
      target: 27,
      timeLimit: 650,
      fortifications: [
        F(0, 'axis_rapid', 2, 1, [1, 1]),
        F(1, 'axis_antitank', 2, 0, [1, 1]),
        F(2, 'axis_barracks', 2, 0, [1, 1]),
        F(3, 'axis_artillery', 2, 1, [1, 1]),
        F(4, 'axis_rapid', 2, 0, [1, 1]),
        F(5, 'axis_antitank', 2, 1, [1, 1]),
        F(6, 'axis_barracks', 2, 1, [1, 1]),
        F(7, 'axis_artillery', 2, 0, [1, 1]),
      ],
      hazards: laneHazards(paths),
      checkpoints: [CP(0, 0.32, 80), CP(0, 0.7, 120), CP(1, 0.38, 70), CP(1, 0.78, 110)],
      fork: { ...forkPoint(paths), labels: ['North Track', 'South Track'] },
    },
  };
})();

const ALLIED_STAGE_13: StageDef = (() => {
  const L = LAYOUTS['push-13'];
  const paths = lanesOf(L);
  return {
    id: 'push-13',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 13 — Elsenborn Ridge',
    subtitle: 'Two forest roads meet on the crest. Take the switchbacks down the terraced bluffs.',
    theme: 'winter',
    roadWidth: 19,
    entry: 'offmap',
    crossing: 'timber',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 8, true, 19),
    callIcons: entryIcons(paths),
    props: beside(paths, 19, [
      ...choke(0, 0.75, 'crater'),
      { k: 'copse', p: 0, t: 0.16, side: -1, gap: 22, s: 1.1 },
      { k: 'copse', p: 1, t: 0.7, side: 1, gap: 22 },
      { k: 'spruce', p: 0, t: 0.4, side: 1, gap: 20 },
      { k: 'farmruin', p: 0, t: 0.3, side: 1, gap: 10 },
      { k: 'buriedwreck', p: 1, t: 0.5, side: -1, gap: 10 },
      { k: 'crater', p: 0, t: 0.62, side: -1, gap: 10 },
      { k: 'wire', p: 1, t: 0.36, side: 1, gap: 8 },
      { k: 'burnedhouse', p: 0, t: 0.82, side: -1, gap: 16 },
      { k: 'barrels', p: 1, t: 0.86, side: 1, gap: 8 },
      { k: 'rocks', p: 0, t: 0.08, side: 1, gap: 14 },
      { k: 'telegraph', p: 1, t: 0.2, side: -1, gap: 22 },
    ]),
    waves: [],
    startGold: 600,
    startLives: 1,
    seed: 10213,
    attack: {
      startSupplies: 600,
      income: 19,
      target: 28,
      timeLimit: 660,
      fortifications: [
        F(0, 'axis_artillery', 2, 0, [1, 1]),
        F(1, 'axis_rapid', 2, 1, [1, 1]),
        F(2, 'axis_antitank', 2, 1, [1, 1]),
        F(3, 'axis_barracks', 2, 0, [1, 1]),
        F(4, 'axis_rapid', 2, 0, [1, 1]),
        F(5, 'axis_antitank', 2, 0, [1, 1]),
        F(6, 'axis_artillery', 2, 1, [1, 1]),
        F(7, 'axis_barracks', 2, 1, [1, 1]),
      ],
      hazards: laneHazards(paths),
      checkpoints: [CP(0, 0.32, 80), CP(0, 0.7, 120), CP(1, 0.38, 70), CP(1, 0.78, 110)],
      fork: { ...forkPoint(paths), labels: ['Bütgenbach Road', 'Krinkelt Road'] },
    },
  };
})();

const ALLIED_STAGE_14: StageDef = (() => {
  const L = LAYOUTS['push-14'];
  const paths = lanesOf(L);
  return {
    id: 'push-14',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 14 — St. Vith Crossroads',
    subtitle: 'The town junction splits the advance — west to Vielsalm, south to Beho.',
    theme: 'winter',
    roadWidth: 22,
    entry: 'offmap',
    crossing: 'timber',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 8, true, 22),
    callIcons: entryIcons(paths),
    props: beside(paths, 22, [
      ...choke(0, 0.2, 'ruin'),
      { k: 'copse', p: 0, t: 0.16, side: -1, gap: 22, s: 1.1 },
      { k: 'copse', p: 1, t: 0.7, side: 1, gap: 22 },
      { k: 'spruce', p: 0, t: 0.4, side: 1, gap: 20 },
      { k: 'farmruin', p: 0, t: 0.3, side: 1, gap: 10 },
      { k: 'buriedwreck', p: 1, t: 0.5, side: -1, gap: 10 },
      { k: 'crater', p: 0, t: 0.62, side: -1, gap: 10 },
      { k: 'wire', p: 1, t: 0.36, side: 1, gap: 8 },
      { k: 'burnedhouse', p: 0, t: 0.82, side: -1, gap: 16 },
      { k: 'barrels', p: 1, t: 0.86, side: 1, gap: 8 },
      { k: 'rocks', p: 0, t: 0.08, side: 1, gap: 14 },
      { k: 'telegraph', p: 1, t: 0.2, side: -1, gap: 22 },
    ]),
    waves: [],
    startGold: 620,
    startLives: 1,
    seed: 10214,
    attack: {
      startSupplies: 620,
      income: 20,
      target: 29,
      timeLimit: 680,
      fortifications: [
        F(0, 'axis_rapid', 2, 1, [2, 1]),
        F(1, 'axis_barracks', 2, 1, [1, 2]),
        F(2, 'axis_antitank', 2, 0, [2, 1]),
        F(3, 'axis_artillery', 2, 0, [1, 2]),
        F(4, 'axis_rapid', 2, 0, [2, 1]),
        F(5, 'axis_antitank', 2, 1, [1, 2]),
        F(6, 'axis_artillery', 2, 1, [2, 1]),
        F(7, 'axis_barracks', 2, 0, [1, 2]),
      ],
      hazards: laneHazards(paths),
      checkpoints: [CP(0, 0.32, 80), CP(0, 0.7, 120), CP(1, 0.38, 70), CP(1, 0.78, 110)],
      fork: { ...forkPoint(paths), labels: ['Vielsalm Road', 'Beho Road'] },
    },
  };
})();

const ALLIED_STAGE_15: StageDef = (() => {
  const L = LAYOUTS['push-15'];
  const paths = lanesOf(L);
  const pads = autoPads(paths, L, 8, true, 22);
  // The boss sits on the far bank, covering the bridge exit and the climb north.
  const boss = nearestPad(pads, { x: 930, y: 330 });
  const others = pads.map((_, i) => i).filter((i) => i !== boss);
  const ring: [string, number][] = [['axis_rapid', 1], ['axis_artillery', 0], ['axis_barracks', 1], ['axis_antitank', 1], ['axis_rapid', 0], ['axis_artillery', 1], ['axis_barracks', 0]];
  return {
    id: 'push-15',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 15 — Meuse River Bridge',
    subtitle: 'Theater finale. Storm the Dinant bridge, then break the dug-in King Tiger holding the climb out of the valley.',
    theme: 'winter',
    roadWidth: 22,
    entry: 'offmap',
    crossing: 'timber',
    relief: reliefOf(L),
    paths,
    pads,
    callIcons: entryIcons(paths),
    props: beside(paths, 22, [
      { k: 'copse', p: 0, t: 0.16, side: -1, gap: 22, s: 1.1 },
      { k: 'copse', p: 1, t: 0.7, side: 1, gap: 22 },
      { k: 'spruce', p: 0, t: 0.4, side: 1, gap: 20 },
      { k: 'farmruin', p: 0, t: 0.3, side: 1, gap: 10 },
      { k: 'buriedwreck', p: 1, t: 0.5, side: -1, gap: 10 },
      { k: 'crater', p: 0, t: 0.62, side: -1, gap: 10 },
      { k: 'wire', p: 1, t: 0.36, side: 1, gap: 8 },
      { k: 'burnedhouse', p: 0, t: 0.82, side: -1, gap: 16 },
      { k: 'barrels', p: 1, t: 0.86, side: 1, gap: 8 },
      { k: 'rocks', p: 0, t: 0.08, side: 1, gap: 14 },
      { k: 'telegraph', p: 1, t: 0.2, side: -1, gap: 22 },
    ]),
    waves: [],
    startGold: 640,
    startLives: 1,
    seed: 10215,
    attack: {
      startSupplies: 640,
      income: 20,
      target: 30,
      timeLimit: 700,
      fortifications: [
        F(boss, 'axis_kingtiger', 2),
        ...others.map((pad, i) => F(pad, ring[i % ring.length][0], 2, ring[i % ring.length][1], [2, 2])),
      ],
      hazards: laneHazards(paths),
      checkpoints: [CP(0, 0.32, 80), CP(0, 0.7, 120), CP(1, 0.38, 70), CP(1, 0.78, 110)],
      fork: { ...forkPoint(paths), labels: ['South Road', 'West Road'] },
    },
  };
})();

const AXIS_STAGE_11: StageDef = (() => {
  const L = LAYOUTS['wall-11'];
  const paths = lanesOf(L);
  return {
    id: 'wall-11',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 11 — Schnee Eifel Breakthrough',
    subtitle: 'The Americans pour down from the Eifel heights. Hold both roads — west and south.',
    theme: 'winter',
    roadWidth: 22,
    entry: 'offmap',
    crossing: 'timber',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 11, false, 22),
    callIcons: entryIcons(paths),
    props: beside(paths, 22, [
      ...choke(0, 0.2, 'teeth'),
      { k: 'copse', p: 0, t: 0.16, side: -1, gap: 22, s: 1.1 },
      { k: 'copse', p: 1, t: 0.7, side: 1, gap: 22 },
      { k: 'spruce', p: 0, t: 0.4, side: 1, gap: 20 },
      { k: 'farmruin', p: 0, t: 0.3, side: 1, gap: 10 },
      { k: 'buriedwreck', p: 1, t: 0.5, side: -1, gap: 10 },
      { k: 'crater', p: 0, t: 0.62, side: -1, gap: 10 },
      { k: 'wire', p: 1, t: 0.36, side: 1, gap: 8 },
      { k: 'burnedhouse', p: 0, t: 0.82, side: -1, gap: 16 },
      { k: 'barrels', p: 1, t: 0.86, side: 1, gap: 8 },
      { k: 'rocks', p: 0, t: 0.08, side: 1, gap: 14 },
      { k: 'telegraph', p: 1, t: 0.2, side: -1, gap: 22 },
    ]),
    waves: defenseWaves(11, 2, { armor: true, airborne: true, late: 0.4 }),
    startGold: 1300,
    startLives: 22,
    seed: 10311,
  };
})();

const AXIS_STAGE_12: StageDef = (() => {
  const L = LAYOUTS['wall-12'];
  const paths = lanesOf(L);
  return {
    id: 'wall-12',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 12 — Losheim Gap',
    subtitle: 'The armoured corridor between the ridges. Stop the column before it reaches the far side.',
    theme: 'winter',
    roadWidth: 21,
    entry: 'offmap',
    crossing: 'timber',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 12, false, 21),
    callIcons: entryIcons(paths),
    props: beside(paths, 21, [
      ...choke(0, 0.55, 'teeth'),
      { k: 'copse', p: 0, t: 0.16, side: -1, gap: 22, s: 1.1 },
      { k: 'copse', p: 1, t: 0.7, side: 1, gap: 22 },
      { k: 'spruce', p: 0, t: 0.4, side: 1, gap: 20 },
      { k: 'farmruin', p: 0, t: 0.3, side: 1, gap: 10 },
      { k: 'buriedwreck', p: 1, t: 0.5, side: -1, gap: 10 },
      { k: 'crater', p: 0, t: 0.62, side: -1, gap: 10 },
      { k: 'wire', p: 1, t: 0.36, side: 1, gap: 8 },
      { k: 'burnedhouse', p: 0, t: 0.82, side: -1, gap: 16 },
      { k: 'barrels', p: 1, t: 0.86, side: 1, gap: 8 },
      { k: 'rocks', p: 0, t: 0.08, side: 1, gap: 14 },
      { k: 'telegraph', p: 1, t: 0.2, side: -1, gap: 22 },
    ]),
    waves: defenseWaves(12, 2, { armor: true, heavy: true, late: 0.6 }),
    startGold: 1340,
    startLives: 22,
    seed: 10312,
  };
})();

const AXIS_STAGE_13: StageDef = (() => {
  const L = LAYOUTS['wall-13'];
  const paths = lanesOf(L);
  return {
    id: 'wall-13',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 13 — Malmedy Crossroads',
    subtitle: 'Two winter lanes climb from the south and cross at the junction.',
    theme: 'winter',
    roadWidth: 20,
    entry: 'offmap',
    crossing: 'timber',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 10, false, 20),
    callIcons: entryIcons(paths),
    props: beside(paths, 20, [
      ...choke(0, 0.25, 'crater'),
      { k: 'copse', p: 0, t: 0.16, side: -1, gap: 22, s: 1.1 },
      { k: 'copse', p: 1, t: 0.7, side: 1, gap: 22 },
      { k: 'spruce', p: 0, t: 0.4, side: 1, gap: 20 },
      { k: 'farmruin', p: 0, t: 0.3, side: 1, gap: 10 },
      { k: 'buriedwreck', p: 1, t: 0.5, side: -1, gap: 10 },
      { k: 'crater', p: 0, t: 0.62, side: -1, gap: 10 },
      { k: 'wire', p: 1, t: 0.36, side: 1, gap: 8 },
      { k: 'burnedhouse', p: 0, t: 0.82, side: -1, gap: 16 },
      { k: 'barrels', p: 1, t: 0.86, side: 1, gap: 8 },
      { k: 'rocks', p: 0, t: 0.08, side: 1, gap: 14 },
      { k: 'telegraph', p: 1, t: 0.2, side: -1, gap: 22 },
    ]),
    waves: defenseWaves(13, 2, { armor: true, airborne: true, late: 0.8 }),
    startGold: 1380,
    startLives: 22,
    seed: 10313,
  };
})();

const AXIS_STAGE_14: StageDef = (() => {
  const L = LAYOUTS['wall-14'];
  const paths = lanesOf(L);
  return {
    id: 'wall-14',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 14 — Houffalize Ridge',
    subtitle: 'The Allies switch back down the ridge from the east. Every turn is a killing ground.',
    theme: 'winter',
    roadWidth: 21,
    entry: 'offmap',
    crossing: 'timber',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 11, false, 21),
    callIcons: entryIcons(paths),
    props: beside(paths, 21, [
      ...choke(0, 0.8, 'trench'),
      { k: 'copse', p: 0, t: 0.16, side: -1, gap: 22, s: 1.1 },
      { k: 'copse', p: 1, t: 0.7, side: 1, gap: 22 },
      { k: 'spruce', p: 0, t: 0.4, side: 1, gap: 20 },
      { k: 'farmruin', p: 0, t: 0.3, side: 1, gap: 10 },
      { k: 'buriedwreck', p: 1, t: 0.5, side: -1, gap: 10 },
      { k: 'crater', p: 0, t: 0.62, side: -1, gap: 10 },
      { k: 'wire', p: 1, t: 0.36, side: 1, gap: 8 },
      { k: 'burnedhouse', p: 0, t: 0.82, side: -1, gap: 16 },
      { k: 'barrels', p: 1, t: 0.86, side: 1, gap: 8 },
      { k: 'rocks', p: 0, t: 0.08, side: 1, gap: 14 },
      { k: 'telegraph', p: 1, t: 0.2, side: -1, gap: 22 },
    ]),
    waves: defenseWaves(14, 2, { armor: true, heavy: true, late: 1.9 }),
    startGold: 1420,
    startLives: 22,
    seed: 10314,
  };
})();

const AXIS_STAGE_15: StageDef = (() => {
  const L = LAYOUTS['wall-15'];
  const paths = lanesOf(L);
  return {
    id: 'wall-15',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 15 — Ardennes Retreat Line',
    subtitle: 'Theater finale. Heavy armour and a T28 drive for Wiltz and the Our crossings.',
    theme: 'winter',
    roadWidth: 22,
    entry: 'offmap',
    crossing: 'timber',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 12, false, 22),
    callIcons: entryIcons(paths),
    props: beside(paths, 22, [
      ...choke(1, 0.5, 'crater'),
      { k: 'copse', p: 0, t: 0.16, side: -1, gap: 22, s: 1.1 },
      { k: 'copse', p: 1, t: 0.7, side: 1, gap: 22 },
      { k: 'spruce', p: 0, t: 0.4, side: 1, gap: 20 },
      { k: 'farmruin', p: 0, t: 0.3, side: 1, gap: 10 },
      { k: 'buriedwreck', p: 1, t: 0.5, side: -1, gap: 10 },
      { k: 'crater', p: 0, t: 0.62, side: -1, gap: 10 },
      { k: 'wire', p: 1, t: 0.36, side: 1, gap: 8 },
      { k: 'burnedhouse', p: 0, t: 0.82, side: -1, gap: 16 },
      { k: 'barrels', p: 1, t: 0.86, side: 1, gap: 8 },
      { k: 'rocks', p: 0, t: 0.08, side: 1, gap: 14 },
      { k: 'telegraph', p: 1, t: 0.2, side: -1, gap: 22 },
    ]),
    waves: defenseWaves(15, 2, { boss: true, armor: true, heavy: true, airborne: true, late: 1.7 }),
    startGold: 1500,
    startLives: 22,
    seed: 10315,
  };
})();

// ── THEATER 4 — THE RHINE (industrial; Remagen and the Roer are the only water) ──

/** Fortification ring helper for the Theater 4 attack stages: every pad at Tier 4. */
function ringOf(pads: Vec2[], skip: number[], ring: [string, number][], skills: [number, number]) {
  return pads
    .map((_, i) => i)
    .filter((i) => !skip.includes(i))
    .map((pad, i) => F(pad, ring[i % ring.length][0], 2, ring[i % ring.length][1], skills));
}

const ALLIED_STAGE_16: StageDef = (() => {
  const L = LAYOUTS['push-16'];
  const paths = lanesOf(L);
  const pads = autoPads(paths, L, 8, true, 20);
  return {
    id: 'push-16',
    faction: 'allied',
    mode: 'attack',
    name: "Stage 16 — Siegfried Dragon's Teeth",
    subtitle: 'The Westwall at last. Two lanes climb through the teeth belt into the pillbox line. Col. Callahan takes command.',
    theme: 'industrial',
    roadWidth: 20,
    entry: 'offmap',
    relief: reliefOf(L),
    paths,
    pads,
    callIcons: entryIcons(paths),
    props: beside(paths, 20, [
      ...choke(0, 0.42, 'teeth'),
      ...choke(1, 0.42, 'teeth'),
      { k: 'teeth', p: 0, t: 0.62, side: -1, gap: 8 },
      { k: 'teeth', p: 0, t: 0.66, side: 1, gap: 8 },
      { k: 'bunker', p: 0, t: 0.8, side: -1, gap: 18 },
      { k: 'scorched', p: 0, t: 0.14, side: -1, gap: 20, s: 1.1 },
      { k: 'scorched', p: 1, t: 0.2, side: 1, gap: 20 },
      { k: 'crater', p: 1, t: 0.3, side: -1, gap: 10 },
      { k: 'girders', p: 0, t: 0.9, side: 1, gap: 10 },
      { k: 'wire', p: 1, t: 0.6, side: 1, gap: 8 },
      { k: 'buriedwreck', p: 0, t: 0.24, side: 1, gap: 10 },
    ]),
    waves: [],
    startGold: 660,
    startLives: 1,
    seed: 11616,
    attack: {
      startSupplies: 660,
      income: 20,
      target: 30,
      timeLimit: 700,
      fortifications: ringOf(pads, [], [['axis_rapid', 0], ['axis_antitank', 1], ['axis_barracks', 0], ['axis_artillery', 1], ['axis_rapid', 1], ['axis_antitank', 0], ['axis_artillery', 0], ['axis_barracks', 1]], [2, 2]),
      hazards: laneHazards(paths),
      checkpoints: [CP(0, 0.32, 80), CP(0, 0.7, 120), CP(1, 0.36, 80), CP(1, 0.74, 120)],
      fork: { ...forkPoint(paths), labels: ['West Lane', 'East Lane'] },
    },
  };
})();

const ALLIED_STAGE_17: StageDef = (() => {
  const L = LAYOUTS['push-17'];
  const paths = lanesOf(L);
  const pads = autoPads(paths, L, 9, true, 22);
  return {
    id: 'push-17',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 17 — Aachen Urban Siege',
    subtitle: 'The first German city. Clear the old town, then break out east to Würselen or south to the station.',
    theme: 'industrial',
    roadWidth: 22,
    entry: 'offmap',
    relief: reliefOf(L),
    paths,
    pads,
    callIcons: entryIcons(paths),
    props: beside(paths, 22, [
      ...choke(0, 0.3, 'ruin'),
      { k: 'factory', p: 0, t: 0.16, side: -1, gap: 14, s: 1.05 },
      { k: 'factory', p: 0, t: 0.62, side: -1, gap: 14 },
      { k: 'factory', p: 1, t: 0.64, side: 1, gap: 14 },
      { k: 'streetbarricade', p: 0, t: 0.5, side: 1, gap: 8 },
      { k: 'streetbarricade', p: 1, t: 0.78, side: -1, gap: 8 },
      { k: 'girders', p: 0, t: 0.8, side: 1, gap: 10 },
      { k: 'cobbles', p: 0, t: 0.1, side: 1, gap: 4, s: 1.4 },
      { k: 'streetlamp', p: 0, t: 0.44, side: -1, gap: 18 },
      { k: 'scorched', p: 1, t: 0.9, side: 1, gap: 20 },
      { k: 'rubble', p: 1, t: 0.5, side: -1, gap: 6 },
      { k: 'crates', p: 0, t: 0.9, side: -1, gap: 10 },
    ]),
    waves: [],
    startGold: 680,
    startLives: 1,
    seed: 11717,
    attack: {
      startSupplies: 680,
      income: 21,
      target: 30,
      timeLimit: 720,
      fortifications: ringOf(pads, [], [['axis_barracks', 1], ['axis_rapid', 0], ['axis_antitank', 0], ['axis_artillery', 1], ['axis_rapid', 1], ['axis_barracks', 0], ['axis_antitank', 1], ['axis_artillery', 0]], [2, 2]),
      hazards: laneHazards(paths),
      checkpoints: [CP(0, 0.34, 80), CP(0, 0.72, 120), CP(1, 0.4, 80), CP(1, 0.78, 120)],
      fork: { ...forkPoint(paths), labels: ['Würselen Road', 'Station Road'] },
    },
  };
})();

const ALLIED_STAGE_18: StageDef = (() => {
  const L = LAYOUTS['push-18'];
  const paths = lanesOf(L);
  const pads = autoPads(paths, L, 9, true, 22);
  // Heavy flak and Pak 43 batteries hold the far (south) bank above the bridge exit.
  const flak = nearestPad(pads, { x: 760, y: 520 });
  return {
    id: 'push-18',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 18 — Remagen Ludendorff Bridge',
    subtitle: 'The last bridge over the Rhine still stands. Rush the steel truss before the charges blow.',
    theme: 'industrial',
    roadWidth: 22,
    entry: 'offmap',
    crossing: 'truss',
    relief: reliefOf(L),
    paths,
    pads,
    callIcons: entryIcons(paths),
    props: beside(paths, 22, [
      { k: 'factory', p: 0, t: 0.1, side: -1, gap: 14 },
      { k: 'scorched', p: 1, t: 0.12, side: 1, gap: 20, s: 1.1 },
      { k: 'rail', p: 0, t: 0.26, side: -1, gap: 14 },
      { k: 'girders', p: 1, t: 0.28, side: 1, gap: 10 },
      { k: 'sandbags', p: 0, t: 0.66, side: 1, gap: 8 },
      { k: 'streetbarricade', p: 0, t: 0.72, side: -1, gap: 10 },
      { k: 'crater', p: 0, t: 0.8, side: 1, gap: 12 },
      { k: 'scorched', p: 0, t: 0.9, side: -1, gap: 20 },
      { k: 'crates', p: 1, t: 0.86, side: 1, gap: 10 },
    ]),
    waves: [],
    startGold: 700,
    startLives: 1,
    seed: 11818,
    attack: {
      startSupplies: 700,
      income: 21,
      target: 30,
      timeLimit: 720,
      fortifications: [
        F(flak, 'axis_antitank', 2, 0, [2, 2]),
        ...ringOf(pads, [flak], [['axis_antitank', 0], ['axis_rapid', 1], ['axis_artillery', 0], ['axis_barracks', 1], ['axis_antitank', 1], ['axis_rapid', 0], ['axis_artillery', 1], ['axis_barracks', 0]], [2, 2]),
      ],
      hazards: laneHazards(paths),
      checkpoints: [CP(0, 0.3, 80), CP(0, 0.56, 120), CP(1, 0.3, 80), CP(1, 0.78, 120)],
      fork: { ...forkPoint(paths), labels: ['Erpel Road', 'Rail Approach'] },
    },
  };
})();

const ALLIED_STAGE_19: StageDef = (() => {
  const L = LAYOUTS['push-19'];
  const paths = lanesOf(L);
  const pads = autoPads(paths, L, 9, true, 22);
  return {
    id: 'push-19',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 19 — Ruhr Industrial Pocket',
    subtitle: 'Army Group B is trapped among its own factories. Fight west through the rail sidings and the rubble.',
    theme: 'industrial',
    roadWidth: 22,
    entry: 'offmap',
    relief: reliefOf(L),
    paths,
    pads,
    callIcons: entryIcons(paths),
    props: beside(paths, 22, [
      ...choke(0, 0.6, 'ruin'),
      { k: 'rail', p: 0, t: 0.18, side: 1, gap: 12 },
      { k: 'rail', p: 1, t: 0.18, side: -1, gap: 12 },
      { k: 'factory', p: 0, t: 0.38, side: -1, gap: 14, s: 1.1 },
      { k: 'factory', p: 1, t: 0.42, side: 1, gap: 14 },
      { k: 'girders', p: 0, t: 0.74, side: 1, gap: 10 },
      { k: 'streetbarricade', p: 0, t: 0.86, side: -1, gap: 8 },
      { k: 'crates', p: 1, t: 0.3, side: 1, gap: 10 },
      { k: 'scorched', p: 0, t: 0.94, side: 1, gap: 20 },
      { k: 'barrels', p: 1, t: 0.66, side: 1, gap: 8 },
    ]),
    waves: [],
    startGold: 720,
    startLives: 1,
    seed: 11919,
    attack: {
      startSupplies: 720,
      income: 22,
      target: 32,
      timeLimit: 740,
      fortifications: ringOf(pads, [], [['axis_artillery', 0], ['axis_rapid', 1], ['axis_barracks', 0], ['axis_antitank', 1], ['axis_rapid', 0], ['axis_artillery', 1], ['axis_antitank', 0], ['axis_barracks', 1]], [2, 3]),
      hazards: laneHazards(paths),
      checkpoints: [CP(0, 0.32, 80), CP(0, 0.7, 120), CP(1, 0.36, 80), CP(1, 0.74, 120)],
      fork: { ...forkPoint(paths), labels: ['Rail Yard', 'Foundry Road'] },
    },
  };
})();

const ALLIED_STAGE_20: StageDef = (() => {
  const L = LAYOUTS['push-20'];
  const paths = lanesOf(L);
  const pads = autoPads(paths, L, 10, true, 22);
  // The King Tiger II command post sits at the fork, covering both exits.
  const boss = nearestPad(pads, { x: 700, y: 400 });
  return {
    id: 'push-20',
    faction: 'allied',
    mode: 'attack',
    name: 'Stage 20 — The Final Stronghold',
    subtitle: 'Campaign finale. Every gun left is dug in here, around a King Tiger II command post.',
    theme: 'industrial',
    roadWidth: 22,
    entry: 'offmap',
    relief: reliefOf(L),
    paths,
    pads,
    callIcons: entryIcons(paths),
    props: beside(paths, 22, [
      ...choke(0, 0.2, 'teeth'),
      ...choke(1, 0.8, 'trench'),
      { k: 'factory', p: 0, t: 0.3, side: -1, gap: 14, s: 1.1 },
      { k: 'factory', p: 0, t: 0.74, side: -1, gap: 14 },
      { k: 'bunker', p: 1, t: 0.6, side: 1, gap: 18 },
      { k: 'streetbarricade', p: 0, t: 0.52, side: 1, gap: 8 },
      { k: 'girders', p: 1, t: 0.7, side: -1, gap: 10 },
      { k: 'scorched', p: 0, t: 0.08, side: 1, gap: 20 },
      { k: 'scorched', p: 0, t: 0.92, side: 1, gap: 20 },
      { k: 'rail', p: 1, t: 0.9, side: -1, gap: 14 },
    ]),
    waves: [],
    startGold: 780,
    startLives: 1,
    seed: 12020,
    attack: {
      startSupplies: 780,
      income: 23,
      target: 34,
      timeLimit: 780,
      fortifications: [
        F(boss, 'axis_kingtiger', 2, 0, [2, 2]),
        ...ringOf(pads, [boss], [['axis_rapid', 1], ['axis_artillery', 0], ['axis_antitank', 1], ['axis_barracks', 0], ['axis_rapid', 0], ['axis_artillery', 1], ['axis_antitank', 0], ['axis_barracks', 1]], [3, 3]),
      ],
      hazards: laneHazards(paths),
      checkpoints: [CP(0, 0.3, 90), CP(0, 0.72, 130), CP(1, 0.36, 90), CP(1, 0.78, 130)],
      fork: { ...forkPoint(paths), labels: ['Bunker Road', 'Station Road'] },
    },
  };
})();

const AXIS_STAGE_16: StageDef = (() => {
  const L = LAYOUTS['wall-16'];
  const paths = lanesOf(L);
  return {
    id: 'wall-16',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 16 — Hürtgen Bunker Complex',
    subtitle: 'Generalfeldmarschall Krell takes the casemate line. Two forest roads, one killing field.',
    theme: 'industrial',
    roadWidth: 22,
    entry: 'offmap',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 12, false, 22),
    callIcons: entryIcons(paths),
    props: beside(paths, 22, [
      ...choke(0, 0.7, 'trench'),
      { k: 'scorched', p: 0, t: 0.12, side: -1, gap: 20, s: 1.1 },
      { k: 'scorched', p: 1, t: 0.14, side: 1, gap: 20 },
      { k: 'scorched', p: 0, t: 0.86, side: 1, gap: 20 },
      { k: 'bunker', p: 0, t: 0.5, side: 1, gap: 18 },
      { k: 'teeth', p: 1, t: 0.4, side: -1, gap: 8 },
      { k: 'crater', p: 1, t: 0.6, side: 1, gap: 10 },
      { k: 'girders', p: 0, t: 0.94, side: -1, gap: 10 },
      { k: 'crates', p: 1, t: 0.3, side: 1, gap: 10 },
    ]),
    waves: defenseWaves(16, 2, { armor: true, heavy: true, late: 1.2 }),
    startGold: 1550,
    startLives: 22,
    seed: 11616,
  };
})();

const AXIS_STAGE_17: StageDef = (() => {
  const L = LAYOUTS['wall-17'];
  const paths = lanesOf(L);
  return {
    id: 'wall-17',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 17 — Roer River Dam',
    subtitle: 'The Americans cross the dam crest. Hold the west road to Schmidt and the south road to Düren.',
    theme: 'industrial',
    roadWidth: 22,
    entry: 'offmap',
    crossing: 'dam',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 10, false, 22),
    callIcons: entryIcons(paths),
    props: beside(paths, 22, [
      { k: 'scorched', p: 0, t: 0.04, side: -1, gap: 20 },
      { k: 'sandbags', p: 0, t: 0.34, side: 1, gap: 8 },
      { k: 'factory', p: 0, t: 0.56, side: 1, gap: 14 },
      { k: 'streetbarricade', p: 0, t: 0.74, side: -1, gap: 8 },
      { k: 'crater', p: 1, t: 0.56, side: 1, gap: 10 },
      { k: 'girders', p: 1, t: 0.7, side: -1, gap: 10 },
      { k: 'scorched', p: 1, t: 0.86, side: 1, gap: 20, s: 1.1 },
      { k: 'crates', p: 0, t: 0.9, side: 1, gap: 10 },
    ]),
    waves: defenseWaves(17, 2, { armor: true, heavy: true, airborne: true, late: 1.3 }),
    startGold: 1580,
    startLives: 22,
    seed: 11717,
  };
})();

const AXIS_STAGE_18: StageDef = (() => {
  const L = LAYOUTS['wall-18'];
  const paths = lanesOf(L);
  return {
    id: 'wall-18',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 18 — Westwall Fortifications',
    subtitle: 'Dragon’s teeth below, bunkers on the bluff. Two lanes climb from the south into the line.',
    theme: 'industrial',
    roadWidth: 22,
    entry: 'offmap',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 12, false, 22),
    callIcons: entryIcons(paths),
    props: beside(paths, 22, [
      ...choke(0, 0.3, 'teeth'),
      ...choke(1, 0.3, 'teeth'),
      { k: 'teeth', p: 0, t: 0.5, side: -1, gap: 8 },
      { k: 'teeth', p: 1, t: 0.5, side: 1, gap: 8 },
      { k: 'bunker', p: 0, t: 0.68, side: 1, gap: 18 },
      { k: 'scorched', p: 0, t: 0.86, side: -1, gap: 20 },
      { k: 'scorched', p: 1, t: 0.1, side: 1, gap: 20 },
      { k: 'crater', p: 0, t: 0.14, side: 1, gap: 10 },
    ]),
    waves: defenseWaves(18, 2, { boss: true, armor: true, heavy: true, late: 1.4 }),
    startGold: 1620,
    startLives: 22,
    seed: 11818,
  };
})();

const AXIS_STAGE_19: StageDef = (() => {
  const L = LAYOUTS['wall-19'];
  const paths = lanesOf(L);
  return {
    id: 'wall-19',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 19 — Seelow Heights Line',
    subtitle: 'Massed armour comes up the terraces from the east. Every ridge is a firing step.',
    theme: 'industrial',
    roadWidth: 22,
    entry: 'offmap',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 12, false, 22),
    callIcons: entryIcons(paths),
    props: beside(paths, 22, [
      ...choke(0, 0.62, 'trench'),
      ...choke(1, 0.3, 'crater'),
      { k: 'scorched', p: 0, t: 0.12, side: -1, gap: 20, s: 1.1 },
      { k: 'scorched', p: 1, t: 0.14, side: 1, gap: 20 },
      { k: 'buriedwreck', p: 0, t: 0.4, side: 1, gap: 10 },
      { k: 'buriedwreck', p: 1, t: 0.46, side: -1, gap: 10 },
      { k: 'teeth', p: 0, t: 0.8, side: -1, gap: 8 },
      { k: 'girders', p: 0, t: 0.92, side: 1, gap: 10 },
    ]),
    waves: defenseWaves(19, 2, { boss: true, armor: true, heavy: true, airborne: true, late: 2.4 }),
    startGold: 1500,
    startLives: 22,
    seed: 11919,
  };
})();

const AXIS_STAGE_20: StageDef = (() => {
  const L = LAYOUTS['wall-20'];
  const paths = lanesOf(L);
  return {
    id: 'wall-20',
    faction: 'axis',
    mode: 'defend',
    name: 'Stage 20 — Berlin Inner Ring',
    subtitle: 'Campaign finale. Eight waves through the ruins, and the T28 super-heavies come last.',
    theme: 'industrial',
    roadWidth: 22,
    entry: 'offmap',
    relief: reliefOf(L),
    paths,
    pads: autoPads(paths, L, 13, false, 22),
    callIcons: entryIcons(paths),
    props: beside(paths, 22, [
      ...choke(0, 0.56, 'ruin'),
      ...choke(1, 0.7, 'ruin'),
      { k: 'factory', p: 0, t: 0.2, side: -1, gap: 14, s: 1.1 },
      { k: 'factory', p: 1, t: 0.84, side: 1, gap: 14 },
      { k: 'streetbarricade', p: 0, t: 0.4, side: 1, gap: 8 },
      { k: 'streetbarricade', p: 1, t: 0.5, side: -1, gap: 8 },
      { k: 'girders', p: 0, t: 0.8, side: -1, gap: 10 },
      { k: 'cobbles', p: 0, t: 0.12, side: 1, gap: 4, s: 1.4 },
      { k: 'streetlamp', p: 1, t: 0.6, side: 1, gap: 18 },
      { k: 'scorched', p: 0, t: 0.92, side: 1, gap: 20 },
    ]),
    waves: defenseWaves(18, 2, { boss: true, bosses: 3, armor: true, heavy: true, airborne: true, late: 2.0 }),
    startGold: 1800,
    startLives: 30,
    seed: 12020,
  };
})();

export const ALLIED_STAGES: StageDef[] = [
  ALLIED_STAGE_1, ALLIED_STAGE_2, ALLIED_STAGE_3, ALLIED_STAGE_4, ALLIED_STAGE_5,
  ALLIED_STAGE_6, ALLIED_STAGE_7, ALLIED_STAGE_8, ALLIED_STAGE_9, ALLIED_STAGE_10,
  ALLIED_STAGE_11, ALLIED_STAGE_12, ALLIED_STAGE_13, ALLIED_STAGE_14, ALLIED_STAGE_15,
  ALLIED_STAGE_16, ALLIED_STAGE_17, ALLIED_STAGE_18, ALLIED_STAGE_19, ALLIED_STAGE_20,
];

export const AXIS_STAGES: StageDef[] = [
  AXIS_STAGE_1, AXIS_STAGE_2, AXIS_STAGE_3, AXIS_STAGE_4, AXIS_STAGE_5,
  AXIS_STAGE_6, AXIS_STAGE_7, AXIS_STAGE_8, AXIS_STAGE_9, AXIS_STAGE_10,
  AXIS_STAGE_11, AXIS_STAGE_12, AXIS_STAGE_13, AXIS_STAGE_14, AXIS_STAGE_15,
  AXIS_STAGE_16, AXIS_STAGE_17, AXIS_STAGE_18, AXIS_STAGE_19, AXIS_STAGE_20,
];

export const ALL_STAGES: StageDef[] = [...ALLIED_STAGES, ...AXIS_STAGES];

// Every prop is settled against the finished lanes, pads and rivers so decor can
// never sit on a road, in water, on a tower node or in a bridge mouth.
ALL_STAGES.forEach(settlePads);
ALL_STAGES.forEach(settleProps);
ALL_STAGES.forEach(settleFlags);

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
