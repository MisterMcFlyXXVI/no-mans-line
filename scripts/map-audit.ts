// ─────────────────────────────────────────────────────────────────────────────
// Level-design audit for every playable stage (npm run mapaudit).
// Checks the level-design rules against the real path splines:
//  - pads 42–68 px from the nearest road centreline, clear of other roads,
//    bluff faces, rivers, bridges, entry structures and each other;
//  - lane topology: lanes share an entry or exit, merge cleanly, and never run
//    as disconnected parallel tracks;
//  - entries/exits start off-screen or inside a declared entry structure;
//  - bridges only where a road crosses a river, roughly square to the bank.
// Prints a report and exits non-zero if any hard rule fails.
// ─────────────────────────────────────────────────────────────────────────────
import { LOGICAL_H, LOGICAL_W, STAGES } from '../src/data/stages';
import { PathSpline } from '../src/engine/path';
import type { StageDef, Vec2 } from '../src/types/game';

const PAD_MIN = 42;
const PAD_MAX = 68;
/** Tower footprint radius on screen (casemate ring ≈ 30 × TOWER_SCALE 1.45 / ~1.5 perspective). */
const PAD_CLEAR = 30;
/** Keep tower footprints off bridge decks and abutments. */
const BRIDGE_CLEAR = 92;

/** Same rule the terrain baker uses: a bridge wherever a lane crosses a river. */
export function bridgePoints(stage: StageDef, paths: PathSpline[]): Vec2[] {
  const out: Vec2[] = [];
  for (const r of stage.relief?.rivers ?? []) {
    for (const p of paths) {
      let start = -1;
      for (let d = 0; d <= p.length; d += 2) {
        const s = p.sample(Math.min(d, p.length));
        const wet = distToPoly(s, r.pts) < r.w / 2 + 10;
        if (wet && start < 0) start = d;
        if ((!wet || d >= p.length) && start >= 0) {
          const mid = p.sample((start + d) / 2);
          if (!out.some((q) => Math.hypot(q.x - mid.x, q.y - mid.y) < 24)) out.push(mid);
          start = -1;
        }
      }
    }
  }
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
    best = Math.min(best, Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t)));
  }
  return best;
}

const onScreen = (p: Vec2, m = 0) => p.x >= -m && p.x <= LOGICAL_W + m && p.y >= -m && p.y <= LOGICAL_H + m;

interface Finding {
  level: 'FAIL' | 'WARN' | 'OK';
  msg: string;
}

export function auditStage(stage: StageDef): Finding[] {
  const out: Finding[] = [];
  const paths = stage.paths.map((p) => new PathSpline(p));
  const rw = stage.roadWidth;
  const rivers = stage.relief?.rivers ?? [];
  const bluffs = stage.relief?.bluffs ?? [];

  const bridges = bridgePoints(stage, paths);

  // ── Pads ──
  stage.pads.forEach((pad, i) => {
    for (const b of bridges) {
      const bd = Math.hypot(b.x - pad.x, b.y - pad.y);
      if (bd < BRIDGE_CLEAR) out.push({ level: 'FAIL', msg: `pad ${i} crowds the bridge at (${b.x.toFixed(0)},${b.y.toFixed(0)}) — ${bd.toFixed(0)}px (min ${BRIDGE_CLEAR})` });
    }
    const near = paths.map((p, li) => ({ li, n: p.nearest(pad) })).sort((a, b) => a.n.dist - b.n.dist);
    const d = near[0].n.dist;
    const lanesInReach = new Set(near.filter((n) => n.n.dist <= 150).map((n) => n.li)).size;
    if (d < PAD_MIN) out.push({ level: 'FAIL', msg: `pad ${i} (${pad.x},${pad.y}) only ${d.toFixed(0)}px from lane ${near[0].li} centreline (min ${PAD_MIN})` });
    else if (d > PAD_MAX) out.push({ level: 'FAIL', msg: `pad ${i} (${pad.x},${pad.y}) ${d.toFixed(0)}px from nearest road (max ${PAD_MAX}) — dead zone` });
    for (const r of rivers) {
      const rd = distToPoly(pad, r.pts) - r.w / 2;
      if (rd < PAD_CLEAR) out.push({ level: 'FAIL', msg: `pad ${i} overlaps river (edge ${rd.toFixed(0)}px)` });
    }
    for (const b of bluffs) {
      const bd = distToPoly(pad, b);
      // Cliff faces fade out within 56 px of a pad; flag pads that sit right on the lip.
      if (bd < 22) out.push({ level: 'WARN', msg: `pad ${i} sits on a bluff edge (${bd.toFixed(0)}px) — cliff is cut away there` });
    }
    stage.pads.forEach((q, j) => {
      if (j > i && Math.hypot(q.x - pad.x, q.y - pad.y) < 2 * PAD_CLEAR + 20) out.push({ level: 'FAIL', msg: `pads ${i} and ${j} too close (${Math.hypot(q.x - pad.x, q.y - pad.y).toFixed(0)}px)` });
    });
    out.push({ level: 'OK', msg: `pad ${i}: ${d.toFixed(0)}px from lane ${near[0].li}, covers ${lanesInReach} lane(s) within 150px` });
  });

  // ── Authored props: never in the water, on a road or on a pad ──
  stage.props.forEach((pr) => {
    const size = 14 * (pr.s ?? 1);
    for (const r of rivers) {
      const rd = distToPoly(pr, r.pts) - r.w / 2;
      if (rd < size) out.push({ level: 'FAIL', msg: `${pr.kind} prop at (${pr.x},${pr.y}) sits in the river (${rd.toFixed(0)}px from the bank)` });
    }
    const road = Math.min(...paths.map((p) => p.nearest(pr).dist));
    if (road < rw + size * 0.6) out.push({ level: 'FAIL', msg: `${pr.kind} prop at (${pr.x},${pr.y}) sits on a road (${road.toFixed(0)}px from centreline)` });
    stage.pads.forEach((pad, i) => {
      const pd = Math.hypot(pad.x - pr.x, pad.y - pr.y);
      if (pd < 44 + size) out.push({ level: 'FAIL', msg: `${pr.kind} prop at (${pr.x},${pr.y}) collides with pad ${i} (${pd.toFixed(0)}px)` });
    });
  });

  // ── Topology ──
  const starts = paths.map((p) => p.sample(0));
  const ends = paths.map((p) => p.sample(p.length));
  paths.forEach((_, i) => {
    const s = starts[i];
    const e = ends[i];
    if (onScreen(s, -4)) out.push({ level: 'FAIL', msg: `lane ${i} spawns on-screen at (${s.x.toFixed(0)},${s.y.toFixed(0)}) with no entry structure` });
    else out.push({ level: 'OK', msg: `lane ${i} enters off-screen at (${s.x.toFixed(0)},${s.y.toFixed(0)})` });
    if (onScreen(e, -4)) out.push({ level: 'FAIL', msg: `lane ${i} exits on-screen at (${e.x.toFixed(0)},${e.y.toFixed(0)})` });
  });
  for (let i = 0; i < paths.length; i++) {
    for (let j = i + 1; j < paths.length; j++) {
      // Classify lane i against lane j: merged (<6 px), alongside (within a
      // road's width of touching) or apart. An "alongside" run that grows out
      // of a merge is a fork/join transition; anything else is a ghost track.
      const state: ('m' | 'n' | 'f')[] = [];
      let merged = 0;
      for (let d = 0; d < paths[i].length; d += 6) {
        const nd = paths[j].nearest(paths[i].sample(d)).dist;
        state.push(nd < 6 ? 'm' : nd < rw * 2 + 14 ? 'n' : 'f');
        if (nd < 6) merged += 6;
      }
      for (let k = 0; k < state.length; ) {
        if (state[k] !== 'n') {
          k++;
          continue;
        }
        let e = k;
        while (e < state.length && state[e] === 'n') e++;
        const len = (e - k) * 6;
        const touchesMerge = (k > 0 && state[k - 1] === 'm') || (e < state.length && state[e] === 'm');
        if (!touchesMerge && len > 60) out.push({ level: 'FAIL', msg: `lanes ${i}/${j} run as a disconnected parallel track for ${len}px near (${paths[i].sample(k * 6).x.toFixed(0)},${paths[i].sample(k * 6).y.toFixed(0)})` });
        else if (touchesMerge && len > 200) out.push({ level: 'WARN', msg: `lanes ${i}/${j}: very long ${len}px fork/join transition near (${paths[i].sample(k * 6).x.toFixed(0)},${paths[i].sample(k * 6).y.toFixed(0)})` });
        k = e;
      }
      const shareStart = Math.hypot(starts[i].x - starts[j].x, starts[i].y - starts[j].y) < 4;
      const shareEnd = Math.hypot(ends[i].x - ends[j].x, ends[i].y - ends[j].y) < 4;
      out.push({ level: 'OK', msg: `lanes ${i}/${j}: shared ${merged}px, start ${shareStart ? 'shared' : 'separate'}, exit ${shareEnd ? 'shared' : 'separate'}` });
    }
  }

  // ── Bridges (auto-placed where a lane crosses a river) ──
  for (const r of rivers) {
    paths.forEach((p, li) => {
      let inside = false;
      for (let d = 0; d <= p.length; d += 2) {
        const s = p.sample(Math.min(d, p.length));
        const wet = distToPoly(s, r.pts) < r.w / 2 + 10;
        if (wet && !inside) {
          // Crossing angle between road and river at this point.
          let k = 0;
          let best = Infinity;
          r.pts.forEach((q, qi) => {
            const dd = Math.hypot(q.x - s.x, q.y - s.y);
            if (dd < best) {
              best = dd;
              k = qi;
            }
          });
          const a = r.pts[Math.max(0, k - 1)];
          const b = r.pts[Math.min(r.pts.length - 1, k + 1)];
          const ra = Math.atan2(b.y - a.y, b.x - a.x);
          let diff = Math.abs(((s.angle - ra) % Math.PI) + Math.PI) % Math.PI;
          diff = Math.min(diff, Math.PI - diff);
          const deg = (diff * 180) / Math.PI;
          out.push({ level: deg < 35 ? 'WARN' : 'OK', msg: `lane ${li} crosses river at (${s.x.toFixed(0)},${s.y.toFixed(0)}), ${deg.toFixed(0)}° to the bank${deg < 35 ? ' — very skewed bridge' : ''}` });
          inside = true;
        } else if (!wet) inside = false;
      }
    });
  }
  return out;
}

const all = [...Object.values(STAGES)];
let fails = 0;
for (const st of all) {
  console.log(`\n▌ ${st.id} — ${st.name} (${st.mode}, ${st.paths.length} lanes, ${st.pads.length} pads)`);
  for (const f of auditStage(st)) {
    if (f.level === 'FAIL') fails++;
    console.log(`  ${f.level === 'OK' ? '·' : f.level === 'WARN' ? '⚠' : '✗'} ${f.msg}`);
  }
}
console.log(`\n${fails ? `✗ ${fails} hard failure(s)` : '✓ all hard rules pass'}`);
// Non-zero exit when a hard rule fails (Node global, untyped in this project).
(globalThis as { process?: { exitCode?: number } }).process!.exitCode = fails ? 1 : 0;
