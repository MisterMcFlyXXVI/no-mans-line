/* Per-pad diagnostics used while authoring: nearest-lane offset, how many
 * distinct road runs each pad's firing ring covers, and per-lane clearance.
 * Run with: npx tsx scripts/layout-diag.ts [stageId]
 */
import { ALL_STAGES } from '../src/data/stages';
import { PathSpline } from '../src/engine/path';

const only = (globalThis as { process?: { argv: string[] } }).process?.argv[2];
const RING = 120;

for (const stage of ALL_STAGES) {
  if (only && stage.id !== only) continue;
  const splines = stage.paths.map((p) => new PathSpline(p));
  const runs = (p: { x: number; y: number }): number => {
    const reps: { x: number; y: number }[] = [];
    for (const sp of splines) {
      let inside = false;
      for (let d = 0; d <= sp.length; d += 8) {
        const s = sp.sample(d);
        const hit = Math.hypot(s.x - p.x, s.y - p.y) <= RING;
        if (hit && !inside && !reps.some((q) => Math.hypot(q.x - s.x, q.y - s.y) < 30)) reps.push({ x: s.x, y: s.y });
        inside = hit;
      }
    }
    return reps.length;
  };
  let leveraged = 0;
  const rows = stage.pads.map((p, i) => {
    const ds = splines.map((sp) => sp.nearest(p).dist);
    const near = Math.min(...ds);
    const r = runs(p);
    if (r >= 2) leveraged++;
    return `  pad ${String(i).padStart(2)} (${p.x},${p.y}) near=${near.toFixed(0)} runs=${r} lanes=[${ds.map((d) => d.toFixed(0)).join(',')}]`;
  });
  console.log(`${stage.id} pads=${stage.pads.length} leveraged=${leveraged} (${((leveraged / stage.pads.length) * 100).toFixed(0)}%)`);
  console.log(rows.join('\n'));
}
