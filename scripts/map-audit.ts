// ─────────────────────────────────────────────────────────────────────────────
// Level-design audit for every playable stage (npm run mapaudit).
// Checks the level-design rules against the real path splines:
//  - pads 42–68 px from the nearest road centreline, clear of other roads,
//    bluff faces, rivers, bridges, entry structures and each other;
//  - lane topology: lanes share an entry or exit, merge cleanly, and never run
//    as disconnected parallel tracks;
//  - entries/exits start off-screen or inside a declared entry structure;
//  - bridges only where a road crosses a river, roughly square to the bank;
//  - the spatial clearance contract (src/data/stages.ts CLEAR): pad-to-road,
//    pad-to-pad, prop-to-pad, prop-to-road (authored AND scattered decor),
//    checkpoint flags on the shoulder clear of pads and buildings.
// Prints a report and exits non-zero if any hard rule fails.
// ─────────────────────────────────────────────────────────────────────────────
import { seaDepth } from '../src/data/layouts';
import { ALL_STAGES, CLEAR, ENTRY_CLEAR, FLAT_PROPS, SURFACE, exitSigns, PAD_ENTRY_CLEAR, LOGICAL_H, LOGICAL_W, entryMouths, padMax, padMin, propHitsPad, propPadMin, propPoints, propRadius, propRoadMin, signHitsPad, propOccludesPad, flagNearRiver } from '../src/data/stages';
import { scatterProps } from '../src/renderer/terrain';
import { PathSpline } from '../src/engine/path';
import type { StageDef, Vec2 } from '../src/types/game';

const PAD_MIN = 42;
const PAD_MAX = 72;
/** Tower footprint radius on screen (casemate ring ≈ 30 × TOWER_SCALE 1.45 / ~1.5 perspective). */
const PAD_CLEAR = 30;
/** Centre-to-centre spacing at which two Tier 3 footprints just touch. */
const T3_W = 84;
const T3_H = 46;
/** Props that legitimately sit in water or flat on the road surface. */
const WATER_PROPS = new Set(['marsh', 'reeds']);
const SURFACE_PROPS = new Set(['cobbles', 'crater', 'sunkenlane', 'dropzone']);
/** Same footprint radii the stage solver uses (src/data/stages.ts RAD). */
const RADIUS: Record<string, number> = {
  barricade: 46, bunker: 48, church: 74, facade: 52, farmhouse: 58, burnedhouse: 46, ruin: 50, sunkenlane: 72, hedgerow: 58,
  marsh: 54, pinecluster: 48, rubble: 26, stonewall: 34, wire: 40, sandbags: 34, wreck: 26, crater: 24, hedgehog: 22,
  streetlamp: 7, telegraph: 8, barrels: 16, rocks: 22, cobbles: 34, reeds: 20, dropzone: 38, pine: 16,
};
const BIG_PROPS = new Set(['farmhouse', 'burnedhouse', 'church', 'facade', 'bunker', 'ruin', 'hedgerow', 'pinecluster']);
/** Keep tower footprints off bridge decks and abutments. */
const BRIDGE_CLEAR = 72;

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

/** Strictly beyond the viewport: x < -20, x > 1300, y < -20 or y > 740. */
const offSheet = (p: Vec2) => p.x < -20 || p.x > LOGICAL_W + 20 || p.y < -20 || p.y > LOGICAL_H + 20;
const edgeOf = (p: Vec2): string =>
  p.x < -20 ? 'left' : p.x > LOGICAL_W + 20 ? 'right' : p.y < -20 ? 'top' : p.y > LOGICAL_H + 20 ? 'bottom' : 'on-screen';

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

  // ── Spatial clearance contract ──
  const roadD = (q: Vec2) => Math.min(...paths.map((sp) => sp.nearest(q).dist));
  let clearFails = 0;
  const fail = (msg: string) => {
    clearFails++;
    out.push({ level: 'FAIL', msg });
  };
  stage.pads.forEach((pad, i) => {
    const d = roadD(pad);
    if (d < padMin(rw) - 0.5) fail(`clearance: pad ${i} centre ${d.toFixed(0)}px from a road (min ${padMin(rw)})`);
    if (d > padMax(rw) + 2) fail(`clearance: pad ${i} centre ${d.toFixed(0)}px from the road (max ${padMax(rw)})`);
    stage.pads.forEach((q, j) => {
      if (j <= i) return;
      const dd = Math.hypot(pad.x - q.x, pad.y - q.y);
      if (dd < CLEAR.padPad) fail(`clearance: pads ${i}/${j} only ${dd.toFixed(0)}px apart (min ${CLEAR.padPad})`);
    });
  });
  const scattered = scatterProps(stage, paths);
  const decor = [...stage.props.map((p) => ({ p, src: 'prop' })), ...scattered.map((p) => ({ p, src: 'scatter' }))];
  for (const { p, src } of decor) {
    const s = p.s ?? 1;
    for (const pt of propPoints(p.kind, p, p.r ?? 0, s)) {
      if (!SURFACE.has(p.kind)) {
        const d = roadD(pt);
        const need = propRoadMin(rw, p.kind, s);
        if (d < need - 0.5) fail(`clearance: ${src} ${p.kind} at (${p.x},${p.y}) ${d.toFixed(0)}px from a road (min ${need.toFixed(0)})`);
      }
      stage.pads.forEach((pad, i) => {
        const d = Math.hypot(pad.x - pt.x, pad.y - pt.y);
        const need = propPadMin(p.kind, s);
        if (d < need - 0.5) fail(`clearance: ${src} ${p.kind} at (${p.x},${p.y}) ${d.toFixed(0)}px from pad ${i} (min ${need.toFixed(0)})`);
        if (propOccludesPad(p.kind, s, pt, pad)) fail(`clearance: ${src} ${p.kind} at (${p.x},${p.y}) rises over the tower on pad ${i}`);
      });
    }
  }
  if (stage.attack) {
    const flags = stage.attack.flags ?? [];
    if (flags.length !== stage.attack.checkpoints.length) fail(`clearance: ${flags.length} settled flags for ${stage.attack.checkpoints.length} checkpoints`);
    flags.forEach((f, i) => {
      const d = roadD(f);
      if (flagNearRiver(stage, f)) fail(`clearance: flag ${i} at (${f.x},${f.y}) stands on a river bank or bridgehead`);
      if (d < rw + 10 || d > rw + CLEAR.flagShoulder + 3) fail(`clearance: flag ${i} ${d.toFixed(0)}px from road (shoulder ${rw + CLEAR.flagShoulder})`);
      stage.pads.forEach((pad, j) => {
        const dd = Math.hypot(pad.x - f.x, pad.y - f.y);
        if (dd < CLEAR.flagClear + 30) fail(`clearance: flag ${i} ${dd.toFixed(0)}px from pad ${j} (min ${CLEAR.flagClear + 30})`);
      });
      for (const { p, src } of decor) {
        if (FLAT_PROPS.has(p.kind)) continue;
        const dd = Math.hypot(p.x - f.x, p.y - f.y);
        const need = CLEAR.flagClear + propRadius(p.kind) * (p.s ?? 1) * 0.5;
        if (dd < need - 0.5) fail(`clearance: flag ${i} ${dd.toFixed(0)}px from ${src} ${p.kind} (min ${need.toFixed(0)})`);
      }
    });
  }
  if (!clearFails) out.push({ level: 'OK', msg: `clearance contract: ${stage.pads.length} pads, ${decor.length} props (${scattered.length} scattered), ${stage.attack?.flags?.length ?? 0} flags — all clear` });

  // ── Pads ──
  stage.pads.forEach((pad, i) => {
    for (const e of entryMouths(stage)) {
      const ed = Math.hypot(e.x - pad.x, e.y - pad.y);
      if (ed < PAD_ENTRY_CLEAR) out.push({ level: 'FAIL', msg: `pad ${i} stands on the ${stage.entry} at (${e.x},${e.y}) — ${ed.toFixed(0)}px` });
    }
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
      // Two fully built T3 towers (≈86×48 px footprints incl. sandbag ring) must not overlap.
      const k = Math.hypot((q.x - pad.x) / T3_W, (q.y - pad.y) / T3_H);
      if (j > i && k < 1) out.push({ level: 'FAIL', msg: `pads ${i} and ${j} overlap when built up (dx ${Math.abs(q.x - pad.x)}, dy ${Math.abs(q.y - pad.y)})` });
    });
    out.push({ level: 'OK', msg: `pad ${i}: ${d.toFixed(0)}px from lane ${near[0].li}, covers ${lanesInReach} lane(s) within 150px` });
  });

  // ── Bridges must not overlap each other (two lanes fording side by side) ──
  bridges.forEach((b, i) => bridges.forEach((c, j) => {
    const d = Math.hypot(b.x - c.x, b.y - c.y);
    if (j > i && d < rw * 2 + 70) out.push({ level: 'FAIL', msg: `bridges at (${b.x.toFixed(0)},${b.y.toFixed(0)}) and (${c.x.toFixed(0)},${c.y.toFixed(0)}) overlap (${d.toFixed(0)}px) — merge the lanes before the river` });
  }));

  // ── Authored props: never in the water, on a road or on a pad ──
  stage.props.forEach((pr) => {
    if (WATER_PROPS.has(pr.kind)) return;
    const size = (BIG_PROPS.has(pr.kind) ? 26 : 12) * (pr.s ?? 1);
    for (const r of rivers) {
      const rd = distToPoly(pr, r.pts) - r.w / 2;
      if (rd < size) out.push({ level: 'FAIL', msg: `${pr.kind} prop at (${pr.x},${pr.y}) sits in the river (${rd.toFixed(0)}px from the bank)` });
    }
    const road = Math.min(...paths.map((p) => p.nearest(pr).dist));
    if (!SURFACE_PROPS.has(pr.kind) && road < rw + size * 0.6) out.push({ level: 'FAIL', msg: `${pr.kind} prop at (${pr.x},${pr.y}) sits on a road (${road.toFixed(0)}px from centreline)` });
    for (const e of entryMouths(stage)) {
      const r = RADIUS[pr.kind] ?? 18;
      if (propPoints(pr.kind, pr, pr.r ?? 0, pr.s ?? 1).some((pt) => Math.hypot(pt.x - e.x, pt.y - e.y) < ENTRY_CLEAR + r))
        out.push({ level: 'FAIL', msg: `${pr.kind} prop at (${pr.x},${pr.y}) sits on the ${stage.entry} at (${e.x},${e.y})` });
    }
    stage.pads.forEach((pad, i) => {
      if (SURFACE_PROPS.has(pr.kind)) return;
      const hit = propPoints(pr.kind, pr, pr.r ?? 0, pr.s ?? 1).some((pt) => propHitsPad(pad, pt, RADIUS[pr.kind] ?? 18));
      if (hit) out.push({ level: 'FAIL', msg: `${pr.kind} prop at (${pr.x},${pr.y}) collides with the built tower on pad ${i}` });
    });
  });

  // ── Tower spread (Kingdom Rush cadence): small groups along the route ──
  {
    const P = stage.pads;
    const lab = P.map((_, i) => i);
    const find = (i: number): number => (lab[i] === i ? i : (lab[i] = find(lab[i])));
    P.forEach((p, i) => P.forEach((q, j) => {
      if (j > i && Math.hypot(p.x - q.x, p.y - q.y) < 130) lab[find(i)] = find(j);
    }));
    const sizes = new Map<number, number>();
    P.forEach((_, i) => sizes.set(find(i), (sizes.get(find(i)) ?? 0) + 1));
    const biggest = Math.max(...sizes.values());
    let tot = 0;
    let cov = 0;
    for (const sp of paths)
      for (let d = 0; d < sp.length; d += 8) {
        const s = sp.sample(d);
        if (s.x < 0 || s.x > LOGICAL_W || s.y < 0 || s.y > LOGICAL_H) continue;
        tot += 8;
        if (P.some((p) => Math.hypot(p.x - s.x, p.y - s.y) < 150)) cov += 8;
      }
    const share = tot ? cov / tot : 1;
    out.push({ level: biggest > 3 ? 'FAIL' : 'OK', msg: `tower groups ${[...sizes.values()].sort((a, b) => b - a).join('+')} (largest ${biggest}, max 3)` });
    out.push({ level: share < 0.75 ? 'FAIL' : 'OK', msg: `${(share * 100).toFixed(0)}% of the visible road within reach of a tower (min 75%)` });
  }

  // ── Exits: comparable lengths on multi-exit maps; a sign in view at each ──
  const exitsByEnd = new Map<string, number[]>();
  stage.paths.forEach((p, i) => {
    const end = p[p.length - 1];
    const key = [...exitsByEnd.keys()].find((k) => {
      const [x, y] = k.split(',').map(Number);
      return Math.hypot(x - end.x, y - end.y) < 40;
    }) ?? `${end.x},${end.y}`;
    exitsByEnd.set(key, [...(exitsByEnd.get(key) ?? []), i]);
  });
  if (exitsByEnd.size > 1) {
    const lens = [...exitsByEnd.values()].map((lanes) => Math.max(...lanes.map((l) => paths[l].length)));
    const ratio = Math.max(...lens) / Math.min(...lens);
    out.push({ level: ratio > 1.1 ? 'FAIL' : 'OK', msg: `${exitsByEnd.size} exits, route lengths ${lens.map((l) => l.toFixed(0)).join(' / ')} (spread ${((ratio - 1) * 100).toFixed(0)}%, max 10%)` });
  }
  const signs = exitSigns(stage);
  if (signs.length !== exitsByEnd.size) out.push({ level: 'FAIL', msg: `${exitsByEnd.size} exits but ${signs.length} exit sign(s)` });
  for (const g of signs) {
    stage.pads.forEach((q, i) => {
      if (signHitsPad(g, q)) out.push({ level: 'FAIL', msg: `pad ${i} crowds the exit sign for lane ${g.lane} at (${g.x},${g.y})` });
    });
    if (g.x < 40 || g.x > 1240 || g.y < 100 || g.y > 712) out.push({ level: 'FAIL', msg: `exit sign for lane ${g.lane} out of view at (${g.x},${g.y})` });
    const onRoad = Math.min(...paths.map((p) => p.nearest({ x: g.x, y: g.y - 20 }).dist));
    if (onRoad < rw + 4) out.push({ level: 'FAIL', msg: `exit sign for lane ${g.lane} stands on a road (${onRoad.toFixed(0)}px)` });
  }

  // ── Topology ──
  const starts = paths.map((p) => p.sample(0));
  const ends = paths.map((p) => p.sample(p.length));
  paths.forEach((_, i) => {
    const s = starts[i];
    const e = ends[i];
    const raw = stage.paths[i][0];
    if (offSheet(raw)) out.push({ level: 'OK', msg: `lane ${i} enters off-screen at (${raw.x},${raw.y}) [${edgeOf(raw)}]` });
    else if (stage.entry === 'landing-craft' && stage.coast) {
      // The only on-screen entry: an LCVP ramp on the wet sand at the waterline.
      const depth = seaDepth(stage.coast, raw);
      if (depth < -30 || depth > 2) out.push({ level: 'FAIL', msg: `lane ${i} LCVP at (${raw.x},${raw.y}) is ${(-depth).toFixed(0)}px from the waterline (must sit in the surf, 0–30px)` });
      else out.push({ level: 'OK', msg: `lane ${i} lands from an LCVP at the waterline (${raw.x},${raw.y})` });
    } else out.push({ level: 'FAIL', msg: `lane ${i} starts on-screen at (${raw.x},${raw.y}) — inland roads must enter from beyond the viewport` });
    const rawEnd = stage.paths[i][stage.paths[i].length - 1];
    if (!offSheet(rawEnd)) out.push({ level: 'FAIL', msg: `lane ${i} exits on-screen at (${rawEnd.x},${rawEnd.y})` });
    void s;
    void e;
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

const all = ALL_STAGES;
let fails = 0;

// ── Compass rotation: entry/exit edges per stage; never right→left twice running ──
const flowOf = (st: StageDef): string => {
  const ins = new Set(st.paths.map((p) => (offSheet(p[0]) ? edgeOf(p[0]) : 'coast')));
  const outs = new Set(st.paths.map((p) => edgeOf(p[p.length - 1])));
  return `${[...ins].join('+')}→${[...outs].join('+')}`;
};
const isRL = (st: StageDef) => {
  const f = flowOf(st);
  return /^(right|coast)/.test(f) && f.endsWith('→left') && (st.coast ? st.coast.side === 'east' : true) && !f.includes('+');
};
for (const camp of ['push', 'wall']) {
  const seq = all.filter((st) => st.id.startsWith(camp + '-'));
  console.log(`\n▌ ${camp} compass: ${seq.map((st) => `${st.id.split('-')[1]}:${flowOf(st)}`).join('  ')}`);
  seq.forEach((st, i) => {
    if (i > 0 && isRL(st) && isRL(seq[i - 1])) {
      fails++;
      console.log(`  ✗ ${seq[i - 1].id} and ${st.id} both run right-to-left`);
    }
  });
}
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
