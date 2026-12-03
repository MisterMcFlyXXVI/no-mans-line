/* Geometry guard for authored battlefields.
 * Enforces the Kingdom-Rush layout contract:
 *  - every pad sits 42–68px from the nearest lane centre line;
 *  - at least 40% of pads cover two or more lanes (bends, forks, islands,
 *    switchbacks, crossings) inside a 165px firing ring;
 *  - attack maps field 6–10 pads, defence maps 10–14, grouped in lines;
 *  - lanes are connected (share a merge, split or crossing), never parallel;
 *  - every on-screen entry has a diegetic structure, off-screen entries don't;
 *  - pads and props stay out of water, off lanes and clear of bridge approaches.
 * Run with: npx tsx scripts/layout-audit.ts
 */
import { ALL_STAGES, COASTLINE } from '../src/data/stages';
import { PathSpline } from '../src/engine/path';
import type { PropKind, StageDef, Vec2 } from '../src/types/game';

/** Half-footprint of the tower platform (renderer draws 30×19 around the pad). */
const PAD_HALF_W = 26;
const PLAY_W = 1280;
const PLAY_H = 720;
const HUD_TOP = 64;
const PAD_MIN = 42;
const PAD_MAX = 68;
const LEVERAGE_RING = 120;
const CONNECT = 12;
const STRUCTURAL = new Set(['landing-craft', 'rail-tunnel', 'sally-port', 'forest-trail', 'city-gate', 'factory-bay', 'underpass', 'embankment']);

const PROP_R: Partial<Record<PropKind, number>> = {
  barricade: 46,
  bunker: 48,
  church: 74,
  facade: 52,
  farmhouse: 58,
  burnedhouse: 46,
  ruin: 50,
  sunkenlane: 72,
  hedgerow: 58,
  marsh: 54,
  pinecluster: 48,
  rubble: 26,
  stonewall: 34,
  wire: 40,
  sandbags: 34,
  wreck: 26,
  crater: 24,
  hedgehog: 22,
  streetlamp: 7,
  telegraph: 8,
  barrels: 16,
  rocks: 22,
  cobbles: 34,
  reeds: 20,
  dropzone: 38,
  pine: 16,
};
const WATER_KINDS = new Set<PropKind>(['marsh', 'reeds']);
const SURFACE = new Set<PropKind>(['cobbles', 'crater']);

function distToPoly(p: Vec2, poly: Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length - 1; i++) {
    const a = poly[i];
    const b = poly[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
    best = Math.min(best, Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t)));
  }
  return best;
}

/** Coast stages paint the sea to the south-east of COASTLINE. */
function inSea(p: Vec2): boolean {
  const poly = [...COASTLINE, { x: 1800, y: 2000 }, { x: COASTLINE[0].x, y: 2000 }];
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function nearWater(stage: StageDef, p: Vec2, pad = 0): string | null {
  for (const r of stage.relief?.rivers ?? []) {
    const d = distToPoly(p, r.pts);
    if (d < r.w / 2 + pad) return `river ${d.toFixed(0)}px (half ${(r.w / 2).toFixed(0)})`;
  }
  if ((stage.theme === 'coast' || stage.theme === 'bluff') && inSea(p)) return 'sea';
  return null;
}

function nearestRoad(paths: PathSpline[], p: Vec2): { d: number; path: number } {
  let best = { d: Infinity, path: -1 };
  paths.forEach((path, i) => {
    const n = path.nearest(p);
    if (n.dist < best.d) best = { d: n.dist, path: i };
  });
  return best;
}

/**
 * Distinct runs of road inside a pad's firing ring. A bend, fork, island flank,
 * switchback or crossing shows up as two or more separate runs; a pad beside a
 * straight lane shows one. Runs shared by two merged lanes are counted once.
 */
function roadRunsInRing(paths: PathSpline[], p: Vec2, radius = LEVERAGE_RING): number {
  const reps: Vec2[] = [];
  for (const path of paths) {
    let inside = false;
    for (let d = 0; d <= path.length; d += 8) {
      const s = path.sample(d);
      const hit = Math.hypot(s.x - p.x, s.y - p.y) <= radius;
      if (hit && !inside) {
        if (!reps.some((q) => Math.hypot(q.x - s.x, q.y - s.y) < 30)) reps.push({ x: s.x, y: s.y });
      }
      inside = hit;
    }
  }
  return reps.length;
}

interface RiverCrossing { x: number; y: number; path: number; river: number }

function riverCrossings(stage: StageDef, splines: PathSpline[]): RiverCrossing[] {
  const out: RiverCrossing[] = [];
  splines.forEach((path, pi) => {
    (stage.relief?.rivers ?? []).forEach((r, ri) => {
      let wasOutside = true;
      for (let d = 0; d <= path.length; d += 8) {
        const s = path.sample(d);
        const inside = distToPoly(s, r.pts) < r.w / 2;
        if (inside && wasOutside) out.push({ x: s.x, y: s.y, path: pi, river: ri });
        wasOutside = !inside;
      }
    });
  });
  return out;
}

function pathDynamics(path: PathSpline): { ratio: number; maxDev: number; bends: number } {
  const a = path.points[0];
  const b = path.points[path.points.length - 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const direct = Math.hypot(dx, dy) || 1;
  let maxDev = 0;
  let bends = 0;
  let last = path.sample(0).angle;
  for (let d = 0; d <= path.length; d += 12) {
    const s = path.sample(d);
    maxDev = Math.max(maxDev, Math.abs((s.x - a.x) * dy - (s.y - a.y) * dx) / direct);
    if (Math.abs(Math.atan2(Math.sin(s.angle - last), Math.cos(s.angle - last))) > 0.22) bends++;
    last = s.angle;
  }
  return { ratio: maxDev / direct, maxDev, bends };
}

const onScreen = (p: Vec2) => p.x >= -20 && p.x <= PLAY_W + 20 && p.y >= -20 && p.y <= PLAY_H + 20;

function audit(stage: StageDef): string[] {
  const out: string[] = [];
  const splines = stage.paths.map((p) => new PathSpline(p));
  const crossings = riverCrossings(stage, splines);
  let leveraged = 0;

  // Pads: tactical offset, multi-lane cover, spacing, water and prop clearance.
  stage.pads.forEach((p, i) => {
    const road = nearestRoad(splines, p);
    if (road.d < PAD_MIN) out.push(`pad ${i} (${p.x.toFixed(0)},${p.y.toFixed(0)}) hugs lane ${road.path} at ${road.d.toFixed(0)}px (< ${PAD_MIN})`);
    if (road.d > PAD_MAX) out.push(`pad ${i} (${p.x.toFixed(0)},${p.y.toFixed(0)}) is ${road.d.toFixed(0)}px from lane ${road.path} (> ${PAD_MAX})`);
    if (roadRunsInRing(splines, p) >= 2) leveraged++;
    const wet = nearWater(stage, p, PAD_HALF_W);
    if (wet) out.push(`pad ${i} (${p.x.toFixed(0)},${p.y.toFixed(0)}) in ${wet}`);
    if (road.d < stage.roadWidth + 4) out.push(`pad ${i} sits on the road shoulder (${road.d.toFixed(0)} < ${stage.roadWidth + 4})`);
    if (p.x - PAD_HALF_W < 0 || p.x + PAD_HALF_W > PLAY_W || p.y - PAD_HALF_W < HUD_TOP || p.y + PAD_HALF_W > PLAY_H) {
      out.push(`pad ${i} (${p.x.toFixed(0)},${p.y.toFixed(0)}) outside usable playfield`);
    }
    stage.pads.slice(i + 1).forEach((q, k) => {
      const j = i + 1 + k;
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      // Built Tier 3 footprint is ≈84×46 px (TOWER_SCALE 1.45), not the empty pad marker.
      const sep = Math.hypot((stage.pads[i].x - stage.pads[j].x) / 84, (stage.pads[i].y - stage.pads[j].y) / 46);
      if (sep < 0.99) out.push(`pads ${i}/${j} overlap when built up (${d.toFixed(0)}px apart)`);
    });
    stage.props.forEach((prop, j) => {
      if (SURFACE.has(prop.kind)) return;
      const r = PROP_R[prop.kind] ?? 18;
      const d = Math.hypot(p.x - prop.x, p.y - prop.y);
      if (d < PAD_HALF_W + r * 0.68) out.push(`pad ${i} overlaps prop ${j} ${prop.kind} (${d.toFixed(0)}px)`);
    });
  });

  const share = stage.pads.length ? leveraged / stage.pads.length : 0;
  if (share < 0.4) out.push(`only ${(share * 100).toFixed(0)}% of pads cover 2+ lanes (${leveraged}/${stage.pads.length})`);
  const minPads = stage.mode === 'attack' ? 6 : 10;
  const maxPads = stage.mode === 'attack' ? 10 : 14;
  if (stage.pads.length < minPads || stage.pads.length > maxPads) {
    out.push(`${stage.mode} stage has ${stage.pads.length} pads (expected ${minPads}–${maxPads})`);
  }

  // Entries: on-screen starts need a structure; off-screen starts must be clear.
  stage.paths.forEach((p, i) => {
    const start = p[0];
    if (onScreen(start)) {
      if (!stage.entry || !STRUCTURAL.has(stage.entry)) out.push(`lane ${i} spawns on screen at (${start.x},${start.y}) with no structural entry`);
      if (start.x < 40 || start.x > PLAY_W - 40 || start.y < 70 || start.y > PLAY_H - 30) {
        out.push(`lane ${i} structural entry too close to the edge (${start.x},${start.y})`);
      }
    } else if (stage.entry && STRUCTURAL.has(stage.entry)) {
      out.push(`lane ${i} starts off screen but the stage declares a ${stage.entry} entry`);
    }
  });

  // Props: clearance, water, bridge approaches.
  stage.props.forEach((p, i) => {
    const r = PROP_R[p.kind] ?? 18;
    if (r <= 0) return;
    const road = nearestRoad(splines, p);
    if (!SURFACE.has(p.kind) && road.d < stage.roadWidth + r) out.push(`prop ${i} ${p.kind} (${p.x},${p.y}) blocks lane ${road.path} (${road.d.toFixed(0)} < ${stage.roadWidth + r})`);
    if (WATER_KINDS.has(p.kind)) return;
    const wet = nearWater(stage, p, r);
    if (wet) out.push(`prop ${i} ${p.kind} (${p.x},${p.y}) in ${wet}`);
    for (const c of crossings) {
      const d = Math.hypot(p.x - c.x, p.y - c.y);
      if (d < stage.roadWidth * 2.2 + r * 0.55) {
        out.push(`prop ${i} ${p.kind} (${p.x},${p.y}) crowds bridge approach at (${c.x.toFixed(0)},${c.y.toFixed(0)})`);
      }
    }
  });

  // Lanes must be connected: every pair meets, merges or crosses.
  for (let i = 0; i < splines.length; i++) {
    for (let j = i + 1; j < splines.length; j++) {
      let min = Infinity;
      let at = '';
      for (let d = 0; d < splines[i].length; d += 8) {
        const s = splines[i].sample(d);
        const n = splines[j].nearest(s);
        if (n.dist < min) {
          min = n.dist;
          at = `(${s.x.toFixed(0)},${s.y.toFixed(0)})`;
        }
      }
      if (min > stage.roadWidth * 2 + CONNECT) out.push(`lanes ${i}/${j} never meet: closest ${min.toFixed(0)}px at ${at}`);
    }
  }

  // Lane shape and biome safety.
  stage.paths.forEach((p, i) => {
    const dyn = pathDynamics(splines[i]);
    let waypointBends = 0;
    for (let k = 1; k < p.length - 1; k++) {
      const a0 = Math.atan2(p[k].y - p[k - 1].y, p[k].x - p[k - 1].x);
      const a1 = Math.atan2(p[k + 1].y - p[k].y, p[k + 1].x - p[k].x);
      if (Math.abs(Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0))) > 0.12) waypointBends++;
    }
    if (dyn.ratio < 0.045 && splines[i].length > 300) out.push(`lane ${i} is too straight (deviation ${(dyn.ratio * 100).toFixed(1)}%)`);
    if (waypointBends < 3 && splines[i].length > 500) out.push(`lane ${i} has only ${waypointBends} meaningful bend(s)`);
    if (splines[i].length < 420) out.push(`lane ${i} very short (${splines[i].length.toFixed(0)}px)`);
    if (stage.theme === 'coast' || stage.theme === 'bluff') {
      for (let d = 0; d <= splines[i].length; d += 24) {
        const s = splines[i].sample(d);
        if (inSea(s)) {
          out.push(`lane ${i} runs into the sea at (${s.x.toFixed(0)},${s.y.toFixed(0)})`);
          break;
        }
      }
    }
  });

  // Two on-screen spawns must be distinct set pieces unless they emerge from
  // one shared structural entry (a gate/tunnel whose road forks inside).
  const starts = stage.paths.map((p) => p[0]);
  const sharedGate = !!stage.entry && STRUCTURAL.has(stage.entry);
  for (let i = 0; i < starts.length; i++) {
    for (let j = i + 1; j < starts.length; j++) {
      const d = Math.hypot(starts[i].x - starts[j].x, starts[i].y - starts[j].y);
      if (d < 24 && onScreen(starts[i]) && !sharedGate) out.push(`lanes ${i}/${j} share a visible spawn (${d.toFixed(0)}px)`);
    }
  }
  return out;
}

let total = 0;
for (const stage of ALL_STAGES) {
  const issues = audit(stage);
  total += issues.length;
  console.log(`\n${stage.id} ${stage.name} — ${issues.length} issue(s)`);
  for (const i of issues) console.log(`  - ${i}`);
}
console.log(`\nTOTAL ${total} issue(s)`);
if (total > 0) throw new Error(`${total} layout issue(s)`);
