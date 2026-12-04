// ─────────────────────────────────────────────────────────────────────────────
// 3/4 set pieces built as real volumes: corner ruins and factory shells,
// masonry walls and barricades, multi-ring shell craters.
//
// A tiny plan projector (x right, y toward the camera, z up) foreshortens the
// plan and lifts heights straight up the page, the same 3/4 camera as the
// vehicles. Faces are filled with inkFill so the two print plates register:
// the colour plate prints fills only and the ink plate prints the line art.
//
// Light comes from the upper-left: tops are lit, faces looking down the page
// (+y) sit in mid tone, faces looking right (+x) are shaded and hatched, and
// every volume throws an angled cast shadow down-right plus a crisp contact
// shadow. No gradients: tone changes are flat steps.
// ─────────────────────────────────────────────────────────────────────────────
import type { Rng } from '../engine/rng';
import { type Ctx, INK, blob, ellipse, halftone, hatch, inkFill, inkStroke, rgba, shade } from './ink';

type P3 = readonly [number, number, number];
type P2 = [number, number];

/** Plan rotation and depth foreshortening shared by every set piece here. */
const ROT = 0.42;
const K = 0.56;
const CR = Math.cos(ROT);
const SR = Math.sin(ROT);

export function pr(x: number, y: number, z = 0): P2 {
  return [x * CR - y * SR, (x * SR + y * CR) * K - z];
}
const P = (p: P3): P2 => pr(p[0], p[1], p[2]);

function path2(ctx: Ctx, pts: readonly P2[]): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
}

function fillFace(ctx: Ctx, pts: readonly P3[], color: string, lw = 1): P2[] {
  const sp = pts.map(P);
  path2(ctx, sp);
  inkFill(ctx, color, lw);
  return sp;
}

/** Plain tone overlay clipped to a screen polygon (hatching, soot, stepped shade). */
function overlay(ctx: Ctx, sp: readonly P2[], fill: string | CanvasPattern, alpha: number): void {
  ctx.save();
  path2(ctx, sp);
  ctx.clip();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = fill;
  const xs = sp.map((p) => p[0]);
  const ys = sp.map((p) => p[1]);
  ctx.fillRect(Math.min(...xs) - 2, Math.min(...ys) - 2, Math.max(...xs) - Math.min(...xs) + 4, Math.max(...ys) - Math.min(...ys) + 4);
  ctx.restore();
}

const signedArea = (p: readonly P2[]) => p.reduce((a, q, i) => a + q[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * q[1], 0);

/** Sun direction for cast shadows: a height z throws its top this far down-right. */
const SHX = 0.85;
const SHY = 0.34;

/**
 * Angled cast shadow of a set of vertical edges (plan base + height): the
 * union of per-segment quads, filled once (nonzero winding, same orientation).
 */
function castShadow(ctx: Ctx, runs: { a: P3; b: P3 }[], alpha = 0.24): void {
  ctx.beginPath();
  for (const { a, b } of runs) {
    const ba = pr(a[0], a[1], 0);
    const bb = pr(b[0], b[1], 0);
    let q: P2[] = [ba, bb, [bb[0] + b[2] * SHX, bb[1] + b[2] * SHY], [ba[0] + a[2] * SHX, ba[1] + a[2] * SHY]];
    if (signedArea(q) < 0) q = q.reverse();
    ctx.moveTo(q[0][0], q[0][1]);
    for (let i = 1; i < 4; i++) ctx.lineTo(q[i][0], q[i][1]);
    ctx.closePath();
  }
  ctx.fillStyle = rgba(INK, alpha);
  ctx.fill('nonzero');
}

// ── Walls ───────────────────────────────────────────────────────────────────

export type Courses = 'brick' | 'stone' | 'plaster';
interface WallSpec {
  /** Point on the visible face for wall coordinate u (along) and height z. */
  face: (u: number, z: number) => P3;
  /** Matching point on the opposite face (wall thickness). */
  back: (u: number, z: number) => P3;
  /** Broken top profile, ascending u: [u, z][]. */
  prof: [number, number][];
  color: string;
  /** Tone step of the visible face: +y faces mid, +x faces shaded. */
  tone: 'mid' | 'dark';
  courses: Courses;
  windows?: { u0: number; u1: number; z0: number; z1: number }[];
  ends?: ('start' | 'end')[];
  snow?: boolean;
  soot?: boolean;
}

function profAt(prof: [number, number][], u: number): number {
  for (let i = 1; i < prof.length; i++) {
    const [u0, z0] = prof[i - 1];
    const [u1, z1] = prof[i];
    if (u >= u0 && u <= u1) return u1 === u0 ? Math.min(z0, z1) : z0 + ((u - u0) / (u1 - u0)) * (z1 - z0);
  }
  return 0;
}

/**
 * Broken-top profile from u0 to u1: masonry breaks in steps (level courses
 * with short vertical drops), never in spikes. Height falls from zHi toward
 * zLo along the wall (or the reverse, or stays level-ish).
 */
export function brokenProfile(rng: Rng, u0: number, u1: number, zHi: number, zLo: number, peakAt: 'start' | 'end' | 'mid' | 'none' = 'start'): [number, number][] {
  const out: [number, number][] = [];
  const target = (f: number) => {
    const bias = peakAt === 'start' ? 1 - f : peakAt === 'end' ? f : peakAt === 'mid' ? 1 - Math.abs(f - 0.5) * 2 : 0.7;
    return zLo + (zHi - zLo) * bias;
  };
  let u = u0;
  let z = Math.round(target(0));
  out.push([u, z]);
  while (u < u1) {
    const run = Math.min(u1 - u, rng.range(6, 13));
    u += run;
    out.push([u, z]);
    if (u >= u1) break;
    // Step to the next course: mostly down toward the target, a little noise.
    const want = target((u - u0) / (u1 - u0));
    const nz = Math.max(2, Math.round(want + rng.range(-3, 3)));
    if (Math.abs(nz - z) >= 2) {
      z = nz;
      out.push([u, z]);
    }
  }
  return out;
}

function wall(ctx: Ctx, w: WallSpec, rng: Rng): void {
  const { prof } = w;
  const uA = prof[0][0];
  const uB = prof[prof.length - 1][0];
  const col = w.tone === 'mid' ? w.color : shade(w.color, -0.22);
  const outline: P3[] = [w.face(uA, 0), ...prof.map(([u, z]) => w.face(u, z)), w.face(uB, 0)];
  const sp = fillFace(ctx, outline, col, 1.6);

  // Masonry: staggered courses clipped to the face (1 px interior ink).
  ctx.save();
  path2(ctx, sp);
  ctx.clip();
  const step = w.courses === 'brick' ? 4 : w.courses === 'stone' ? 6 : 0;
  if (step) {
    ctx.globalAlpha = w.courses === 'brick' ? 0.3 : 0.34;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.7;
    const zMax = Math.max(...prof.map((p) => p[1]));
    for (let z = step, row = 0; z < zMax; z += step, row++) {
      const a = P(w.face(uA, z));
      const b = P(w.face(uB, z));
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      const joint = w.courses === 'brick' ? 8 : 11;
      for (let u = uA + (row % 2 ? joint / 2 : 0) + rng.range(0, 2); u < uB; u += joint * rng.range(0.85, 1.15)) {
        const c = P(w.face(u, z));
        const d = P(w.face(u, z - step));
        ctx.moveTo(c[0], c[1]);
        ctx.lineTo(d[0], d[1]);
      }
      ctx.stroke();
    }
  } else {
    // Plaster: flaked patches exposing brick underneath.
    for (let i = 0; i < 4; i++) {
      const u = rng.range(uA + 4, uB - 4);
      const z = rng.range(4, Math.max(6, profAt(prof, u) - 6));
      const c = P(w.face(u, z));
      blob(ctx, c[0], c[1], rng.range(3, 6), rng.range(2, 4), rng, 0.35, 8);
      ctx.fillStyle = shade('#8C4C38', -0.05);
      ctx.globalAlpha = 0.55;
      ctx.fill();
      ctx.globalAlpha = 0.5;
      inkStroke(ctx, 0.7);
    }
  }
  ctx.restore();
  if (w.tone === 'dark') overlay(ctx, sp, hatch(ctx, INK, 3, 0.9), 0.3);
  if (w.soot) {
    // Fire soot licks up from the windows and the broken top.
    overlay(ctx, sp, hatch(ctx, INK, 2.4, 1, true), 0.22);
  }

  // Recessed windows: dark void, lit sill, shaded jamb, a snapped mullion.
  for (const win of w.windows ?? []) {
    const top = Math.min(profAt(prof, win.u0), profAt(prof, win.u1));
    if (top < win.z1 + 3) continue;
    fillFace(ctx, [w.face(win.u0, win.z0), w.face(win.u1, win.z0), w.face(win.u1, win.z1), w.face(win.u0, win.z1)], '#1C1916', 1.2);
    fillFace(ctx, [w.face(win.u0, win.z1), w.face(win.u0, win.z0), w.back(win.u0, win.z0), w.back(win.u0, win.z1)], shade(w.color, -0.12), 0.8);
    fillFace(ctx, [w.face(win.u0, win.z0), w.face(win.u1, win.z0), w.back(win.u1, win.z0), w.back(win.u0, win.z0)], shade(w.color, 0.2), 0.8);
    const mu = (win.u0 + win.u1) / 2;
    const snap = win.z0 + (win.z1 - win.z0) * rng.range(0.35, 0.7);
    const m0 = P(w.face(mu, win.z0));
    const m1 = P(w.face(mu + rng.range(-1.5, 1.5), snap));
    const h0 = P(w.face(win.u0, (win.z0 + win.z1) / 2));
    const h1 = P(w.face(mu + rng.range(0, 3), (win.z0 + win.z1) / 2 + rng.range(-2, 2)));
    ctx.beginPath();
    ctx.moveTo(m0[0], m0[1]);
    ctx.lineTo(m1[0], m1[1]);
    ctx.moveTo(h0[0], h0[1]);
    ctx.lineTo(h1[0], h1[1]);
    inkStroke(ctx, 2.6);
    inkStroke(ctx, 1.3, '#6E5236');
  }

  // Wall-top caps: lit (or snow-capped) strips along the broken profile.
  for (let i = 1; i < prof.length; i++) {
    const [u0, z0] = prof[i - 1];
    const [u1, z1] = prof[i];
    fillFace(ctx, [w.face(u0, z0), w.face(u1, z1), w.back(u1, z1), w.back(u0, z0)], w.snow ? '#EEF2F3' : shade(w.color, 0.2), 1);
  }
  // Broken ends show the wall's thickness.
  for (const e of w.ends ?? []) {
    const u = e === 'start' ? uA : uB;
    const z = e === 'start' ? prof[0][1] : prof[prof.length - 1][1];
    if (z < 1) continue;
    const ep = fillFace(ctx, [w.face(u, 0), w.face(u, z), w.back(u, z), w.back(u, 0)], shade(w.color, -0.1), 1.2);
    overlay(ctx, ep, hatch(ctx, INK, 2.6, 0.8), 0.25);
  }
}

// ── Rubble ──────────────────────────────────────────────────────────────────

/** A small masonry block as a 3/4 box: lit top, mid front, shaded side. */
function block(ctx: Ctx, x: number, y: number, z: number, w: number, d: number, h: number, color: string, snow = false): void {
  fillFace(ctx, [[x + w, y, z], [x + w, y + d, z], [x + w, y + d, z + h], [x + w, y, z + h]], shade(color, -0.25), 0.8);
  fillFace(ctx, [[x, y + d, z], [x + w, y + d, z], [x + w, y + d, z + h], [x, y + d, z + h]], color, 0.8);
  fillFace(ctx, [[x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h]], snow ? '#EEF2F3' : shade(color, 0.2), 0.8);
}

/** Tumbled rubble heap at plan point (x, y): a shaded mound with blocks on it. */
export function rubbleHeap(ctx: Ctx, x: number, y: number, r: number, color: string, rng: Rng, snow = false): void {
  const c = pr(x, y, 0);
  blob(ctx, c[0] + r * 0.25, c[1] + r * 0.12, r * 1.1, r * 0.5, rng, 0.25, 10);
  ctx.fillStyle = rgba(INK, 0.28);
  ctx.fill();
  blob(ctx, c[0], c[1] - r * 0.12, r, r * 0.48, rng, 0.3, 10);
  inkFill(ctx, snow ? '#C9D1D6' : shade(color, -0.32), 1.4);
  const n = Math.round(r * 0.5) + 3;
  const pieces: P3[] = [];
  for (let i = 0; i < n; i++) pieces.push([x + rng.range(-r, r) * 0.75, y + rng.range(-r, r) * 0.6, rng.range(0, r * 0.25)]);
  pieces.sort((a, b) => a[1] - b[1]);
  for (const [bx, by, bz] of pieces) block(ctx, bx, by, bz, rng.range(3, 6), rng.range(2.5, 4.5), rng.range(2, 3.5), shade(color, rng.range(-0.08, 0.06)), snow && rng.chance(0.6));
}

// ── Buildings ───────────────────────────────────────────────────────────────

export interface RuinLook {
  wall: string;
  floor: string;
  courses: Courses;
  snow?: boolean;
  /** Burnt out: soot hatching and charred rafters. */
  burnt?: boolean;
  /** Steel roof trusses and a chimney stack (factory). */
  factory?: boolean;
}

/**
 * Corner ruin: the two far walls stand as an L with recessed windows, the two
 * near walls are knocked down to broken stubs, so the interior floor slab,
 * rubble and fallen rafters are visible. Footprint W×D, wall height H.
 */
export function drawCornerRuin(ctx: Ctx, W: number, D: number, H: number, look: RuinLook, rng: Rng): void {
  ctx.save();
  const t = look.factory ? 6 : 5;
  const ox = -W / 2;
  const oy = -D / 2;
  const X = (x: number) => ox + x;
  const Y = (y: number) => oy + y;
  const rows = H > 50 ? 2 : 1;
  const winH = look.factory ? 13 : 10;

  // Profiles: far corner tallest; near walls are stubs.
  const backProf = brokenProfile(rng, t, W, H, H * 0.38, look.factory ? 'none' : 'start');
  const leftProf = brokenProfile(rng, 0, D, H, H * 0.3, 'start');
  const frontProf = brokenProfile(rng, 0, W, H * 0.4, 3, 'start');
  const rightProf = brokenProfile(rng, 0, D - t, H * 0.55, 3, 'start');

  const backF = (u: number, z: number): P3 => [X(u), Y(t), z];
  const backB = (u: number, z: number): P3 => [X(u), Y(0), z];
  const leftF = (u: number, z: number): P3 => [X(t), Y(u), z];
  const leftB = (u: number, z: number): P3 => [X(0), Y(u), z];
  const frontF = (u: number, z: number): P3 => [X(u), Y(D), z];
  const frontB = (u: number, z: number): P3 => [X(u), Y(D - t), z];
  const rightF = (u: number, z: number): P3 => [X(W), Y(u), z];
  const rightB = (u: number, z: number): P3 => [X(W - t), Y(u), z];

  // Pass 1: grounding — angled cast shadow from every standing top, then a
  // crisp contact shadow around the footprint.
  const runs: { a: P3; b: P3 }[] = [];
  const addRuns = (f: (u: number, z: number) => P3, prof: [number, number][]) => {
    for (let i = 1; i < prof.length; i++) runs.push({ a: f(prof[i - 1][0], prof[i - 1][1]), b: f(prof[i][0], prof[i][1]) });
  };
  addRuns(backB, backProf);
  addRuns(leftB, leftProf);
  addRuns(frontF, frontProf);
  addRuns(rightF, rightProf);
  castShadow(ctx, runs);
  const foot = [pr(X(-3), Y(-3)), pr(X(W + 4), Y(-3)), pr(X(W + 4), Y(D + 4)), pr(X(-3), Y(D + 4))];
  path2(ctx, foot);
  ctx.fillStyle = 'rgba(20, 20, 19, 0.35)';
  ctx.fill();

  // Interior floor slab with boards / flagstones and a stepped shade band in
  // the lee of the standing walls.
  const floor = fillFace(ctx, [[X(t), Y(t), 0.6], [X(W), Y(t), 0.6], [X(W), Y(D), 0.6], [X(t), Y(D), 0.6]], look.snow ? '#DDE2E4' : look.floor, 1.2);
  ctx.save();
  path2(ctx, floor);
  ctx.clip();
  ctx.strokeStyle = INK;
  ctx.globalAlpha = 0.25;
  ctx.lineWidth = 0.7;
  for (let x = t + 6; x < W; x += look.factory ? 10 : 5) {
    const a = pr(X(x), Y(t), 0.6);
    const b = pr(X(x), Y(D), 0.6);
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.3;
  ctx.fillStyle = INK;
  path2(ctx, [pr(X(t), Y(t), 0.6), pr(X(W), Y(t), 0.6), pr(X(W), Y(t + H * 0.25), 0.6), pr(X(t), Y(t + H * 0.25), 0.6)]);
  ctx.fill();
  ctx.restore();

  // Far walls: back (inner face looks down the page, mid tone) then left
  // (inner face looks right, shaded).
  const windowsBack: WallSpec['windows'] = [];
  const windowsLeft: WallSpec['windows'] = [];
  const winW = look.factory ? 9 : 8;
  for (let r = 0; r < rows; r++) {
    const z0 = 8 + r * (H * 0.45);
    for (let u = t + 8; u + winW < W - 4; u += look.factory ? 16 : 20) windowsBack.push({ u0: u, u1: u + winW, z0, z1: z0 + winH });
    for (let u = t + 8; u + winW < D - 6; u += 18) windowsLeft.push({ u0: u, u1: u + winW * 0.8, z0, z1: z0 + winH });
  }
  wall(ctx, { face: backF, back: backB, prof: backProf, color: look.wall, tone: 'mid', courses: look.courses, windows: windowsBack, ends: ['end'], snow: look.snow, soot: look.burnt }, rng);
  wall(ctx, { face: leftF, back: leftB, prof: leftProf, color: look.wall, tone: 'dark', courses: look.courses, windows: windowsLeft, ends: ['end'], snow: look.snow, soot: look.burnt }, rng);

  // Factory: chimney stack rising from the far corner, banded brick.
  if (look.factory) {
    const cx = X(W * 0.72);
    const cy = Y(-6);
    const cw = 9;
    const ch = H * 1.75;
    block(ctx, cx, cy, 0, cw, cw, ch, shade(look.wall, -0.05));
    for (const z of [ch * 0.35, ch * 0.7]) {
      const a = pr(cx, cy + cw, z);
      const b = pr(cx + cw, cy + cw, z);
      const c = pr(cx + cw, cy, z);
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.lineTo(c[0], c[1]);
      inkStroke(ctx, 1.2);
    }
  }

  // Exposed rafters / steel trusses fallen in from the standing walls.
  const beams = look.factory ? 4 : 3;
  for (let i = 0; i < beams; i++) {
    const x = t + 8 + (i + 0.5) * ((W - t - 14) / beams) + rng.range(-3, 3);
    const zTop = profAt(backProf, x) - 1;
    const top = pr(X(x), Y(t + 1), Math.max(6, zTop));
    const foot2 = pr(X(x + rng.range(-8, 8)), Y(t + D * rng.range(0.45, 0.8)), 1);
    ctx.beginPath();
    ctx.moveTo(top[0], top[1]);
    ctx.lineTo(foot2[0], foot2[1]);
    ctx.lineCap = 'round';
    inkStroke(ctx, look.factory ? 4.4 : 4.6);
    inkStroke(ctx, look.factory ? 2.4 : 2.6, look.factory ? '#5C605C' : look.burnt ? '#2A2522' : '#6E5236');
    if (look.factory) {
      // Lattice web on the truss.
      const n = 4;
      ctx.beginPath();
      for (let k = 1; k < n; k++) {
        const fx = top[0] + (foot2[0] - top[0]) * (k / n);
        const fy = top[1] + (foot2[1] - top[1]) * (k / n);
        ctx.moveTo(fx - 3, fy - 2);
        ctx.lineTo(fx + 3, fy + 2);
      }
      inkStroke(ctx, 0.9);
    } else {
      ctx.beginPath();
      ctx.moveTo(top[0] - 0.8, top[1] + 0.5);
      ctx.lineTo(foot2[0] - 0.8, foot2[1] - 0.5);
      inkStroke(ctx, 0.8, rgba('#FFF3D6', 0.35));
    }
  }

  // Interior rubble against the far corner.
  rubbleHeap(ctx, X(t + W * 0.28), Y(t + D * 0.3), Math.min(W, D) * 0.22, look.wall, rng, look.snow);

  // Near stubs: front (mid) and right (shaded), drawn last — closest.
  wall(ctx, { face: rightF, back: rightB, prof: rightProf, color: look.wall, tone: 'dark', courses: look.courses, ends: ['end'], snow: look.snow, soot: look.burnt }, rng);
  wall(ctx, { face: frontF, back: frontB, prof: frontProf, color: look.wall, tone: 'mid', courses: look.courses, snow: look.snow, soot: look.burnt }, rng);

  // Spill: rubble tumbled out where the front wall came down.
  rubbleHeap(ctx, X(W * 0.62), Y(D + 6), Math.min(W, D) * 0.2, look.wall, rng, look.snow);
  if (look.snow) {
    // Drift banked against the front stub.
    const a = pr(X(4), Y(D + 3), 0);
    const b = pr(X(W * 0.45), Y(D + 5), 0);
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.quadraticCurveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 7, b[0], b[1]);
    ctx.quadraticCurveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 4, a[0], a[1]);
    inkFill(ctx, '#EEF2F3', 1.2);
  }
  ctx.restore();
}

// ── Masonry walls and barricades ────────────────────────────────────────────

/**
 * Freestanding 3/4 masonry wall of length L along plan heading `ang`, with
 * capstones, staggered courses, a shell breach, tumbled rubble at the broken
 * ends and an angled cast shadow.
 */
export function drawMasonryWall(ctx: Ctx, L: number, h: number, ang: number, look: { wall: string; courses: Courses; snow?: boolean }, rng: Rng, breach = true): void {
  const ca = Math.cos(ang);
  const sa = Math.sin(ang);
  // Normal pointing toward the camera.
  let nx = -sa;
  let ny = ca;
  if (nx * SR + ny * CR < 0) {
    nx = -nx;
    ny = -ny;
  }
  const t = 6;
  const at = (u: number, off: number, z: number): P3 => [ca * (u - L / 2) + nx * off, sa * (u - L / 2) + ny * off, z];
  const segs: [number, number][] = [];
  let gap = -1;
  if (breach) {
    const g0 = L * rng.range(0.38, 0.5);
    const g1 = g0 + rng.range(10, 16);
    gap = (g0 + g1) / 2;
    segs.push([0, g0], [g1, L]);
  } else segs.push([0, L]);
  // Draw back-to-front along the camera depth.
  const depth = (u: number) => { const p = at(u, 0, 0); return p[0] * SR + p[1] * CR; };
  segs.sort((a, b) => depth((a[0] + a[1]) / 2) - depth((b[0] + b[1]) / 2));

  const runs: { a: P3; b: P3 }[] = [];
  for (const [u0, u1] of segs) runs.push({ a: at(u0, -t / 2, h + 2), b: at(u1, -t / 2, h + 2) });
  castShadow(ctx, runs, 0.22);
  for (const [u0, u1] of segs) {
    const a = pr(...at(u0, 0, 0));
    const b = pr(...at(u1, 0, 0));
    ctx.beginPath();
    ctx.moveTo(a[0], a[1] + 1);
    ctx.lineTo(b[0], b[1] + 1);
    ctx.lineWidth = t * 1.4;
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(20, 20, 19, 0.35)';
    ctx.stroke();
  }

  const towardEnd = (ca * SR + sa * CR) >= 0; // which end face looks at the camera
  for (const [u0, u1] of segs) {
    const prof: [number, number][] = [];
    const n = Math.max(3, Math.round((u1 - u0) / 8));
    for (let i = 0; i <= n; i++) {
      const u = u0 + ((u1 - u0) * i) / n;
      const brokenEnd = (u === u0 && u0 > 0) || (u === u1 && u1 < L);
      prof.push([u, brokenEnd ? h * rng.range(0.35, 0.6) : h + rng.range(-1, 0.5)]);
    }
    const tone: 'mid' | 'dark' = Math.abs(nx) > 0.75 ? 'dark' : 'mid';
    wall(
      ctx,
      {
        face: (u, z) => at(u, t / 2, z),
        back: (u, z) => at(u, -t / 2, z),
        prof,
        color: look.wall,
        tone,
        courses: look.courses,
        ends: [towardEnd ? 'end' : 'start'],
        snow: look.snow,
      },
      rng,
    );
    // Capstones: an overhanging coping course of slabs with gaps where shot away.
    for (let u = u0 + 1; u < u1 - 4; u += 9) {
      if (rng.chance(0.18)) continue;
      const zt = profAt(prof, u + 4);
      if (zt < h - 1.5) continue;
      const pts: P3[] = [at(u, t / 2 + 1.2, zt), at(u + 8, t / 2 + 1.2, zt), at(u + 8, t / 2 + 1.2, zt + 2.2), at(u, t / 2 + 1.2, zt + 2.2)];
      fillFace(ctx, pts, shade(look.wall, 0.06), 0.9);
      fillFace(ctx, [at(u, -t / 2 - 1.2, zt + 2.2), at(u + 8, -t / 2 - 1.2, zt + 2.2), at(u + 8, t / 2 + 1.2, zt + 2.2), at(u, t / 2 + 1.2, zt + 2.2)], look.snow ? '#EEF2F3' : shade(look.wall, 0.24), 0.9);
    }
  }
  // Tumbled rubble at the breach and at one outer end.
  const rub = (u: number) => {
    const p = at(u, t * 0.8, 0);
    rubbleHeap(ctx, p[0], p[1], 7, look.wall, rng, look.snow);
  };
  if (gap > 0) rub(gap);
  rub(rng.chance(0.5) ? 2 : L - 2);
}

// ── Craters ─────────────────────────────────────────────────────────────────

export interface CraterLook {
  ejecta: string;
  lit: string;
  slope: string;
  pit: string;
  clod: string;
}
export const CRATER_EARTH: CraterLook = { ejecta: '#5A4A36', lit: '#A68E68', slope: '#6E5A42', pit: '#2B241D', clod: '#7A6448' };
export const CRATER_SNOW: CraterLook = { ejecta: '#6A5A48', lit: '#EEF2F3', slope: '#9AA8B2', pit: '#2E2A27', clod: '#8B7A64' };
export const CRATER_ASH: CraterLook = { ejecta: '#3A332C', lit: '#9C9080', slope: '#5C5249', pit: '#1E1A17', clod: '#6A5E50' };

function ring(cx: number, cy: number, rx: number, ry: number, rng: Rng, jag: number, n = 16): P2[] {
  const out: P2[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = 1 + rng.range(-jag, jag);
    out.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
  }
  return out;
}

/**
 * Multi-ring shell crater: ejecta skirt with radial ink blast rays, a raised
 * jagged rim (lit up-left, shaded slope down-right), the inner lip lit on the
 * far wall that faces the sun, a dark scorched pit, and thrown rock clods.
 */
export function drawShellCrater(ctx: Ctx, r: number, rng: Rng, look: CraterLook = CRATER_EARTH, scorched = false): void {
  const rx = r * 1.25;
  const ry = r * 0.62;
  // Ejecta skirt.
  const skirt = ring(0, 0, rx * 1.75, ry * 1.8, rng, 0.2, 18);
  path2(ctx, skirt);
  ctx.globalAlpha = 0.42;
  ctx.fillStyle = look.ejecta;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.setLineDash([rng.range(5, 10), rng.range(4, 7)]);
  inkStroke(ctx, 1, rgba(INK, 0.45));
  ctx.setLineDash([]);
  // Radial blast rays (ink wedges).
  const rays = 12 + rng.int(0, 5);
  ctx.fillStyle = rgba(INK, scorched ? 0.6 : 0.42);
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2 + rng.range(-0.15, 0.15);
    const len = rng.range(1.45, 2.2);
    const w = rng.range(0.05, 0.1);
    ctx.beginPath();
    ctx.moveTo(Math.cos(a - w) * rx * 1.05, Math.sin(a - w) * ry * 1.05);
    ctx.lineTo(Math.cos(a) * rx * len, Math.sin(a) * ry * len);
    ctx.lineTo(Math.cos(a + w) * rx * 1.05, Math.sin(a + w) * ry * 1.05);
    ctx.closePath();
    ctx.fill();
  }
  // Cast shadow of the raised rim, down-right.
  ellipse(ctx, rx * 0.12, ry * 0.2, rx * 1.18, ry * 1.2);
  ctx.fillStyle = rgba(INK, 0.22);
  ctx.fill();
  // Raised rim: outer slope in shade, then the lit crest on the upper-left.
  const outer = ring(0, -1.5, rx * 1.12, ry * 1.12, rng, 0.08, 18);
  path2(ctx, outer);
  inkFill(ctx, look.slope, 2);
  ctx.save();
  path2(ctx, outer);
  ctx.clip();
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = hatch(ctx, INK, 3, 0.9);
  ctx.fillRect(0, -ry * 0.2, rx * 1.3, ry * 1.5);
  ctx.globalAlpha = 1;
  ellipse(ctx, -rx * 0.22, -ry * 0.32, rx * 1.05, ry * 0.92);
  ctx.fillStyle = look.lit;
  ctx.fill();
  ctx.restore();
  // Inner bowl: shadowed near wall (faces away from the sun) …
  const inner = ring(0, -1, rx * 0.8, ry * 0.76, rng, 0.07, 16);
  path2(ctx, inner);
  inkFill(ctx, look.pit, 1);
  ctx.save();
  path2(ctx, inner);
  ctx.clip();
  // … lit inner lip on the far-right wall that faces the upper-left sun.
  ellipse(ctx, rx * 0.22, ry * 0.18, rx * 0.72, ry * 0.7);
  ctx.fillStyle = shade(look.slope, 0.12);
  ctx.fill();
  ellipse(ctx, rx * 0.06, ry * 0.04, rx * 0.6, ry * 0.56);
  ctx.fillStyle = look.pit;
  ctx.fill();
  // Scorched floor: halftone and a char core.
  ellipse(ctx, rx * 0.05, ry * 0.1, rx * 0.42, ry * 0.36);
  ctx.fillStyle = scorched ? '#151311' : shade(look.pit, -0.2);
  ctx.fill();
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = halftone(ctx, INK, 4, 1);
  ctx.fillRect(-rx, -ry, rx * 2, ry * 2);
  ctx.globalAlpha = 1;
  ctx.restore();
  path2(ctx, inner);
  inkStroke(ctx, 1);
  // Crest line catching the light on the far rim.
  ctx.beginPath();
  for (let i = 0; i <= 8; i++) {
    const a = Math.PI * (1.05 + i * 0.1);
    const x = Math.cos(a) * rx * 0.96;
    const y = Math.sin(a) * ry * 0.94 - 1.5;
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  }
  inkStroke(ctx, 1, rgba('#FFF3D6', 0.5));
  // Thrown rock clods: two-tone chunks with ink.
  const clods = 7 + rng.int(0, 5);
  for (let i = 0; i < clods; i++) {
    const a = rng.range(0, Math.PI * 2);
    const d = rng.range(1.15, 1.7);
    const x = Math.cos(a) * rx * d;
    const y = Math.sin(a) * ry * d;
    const s = rng.range(1.6, 3.4);
    ctx.beginPath();
    ctx.moveTo(x - s, y + s * 0.3);
    ctx.lineTo(x - s * 0.4, y - s * 0.7);
    ctx.lineTo(x + s * 0.8, y - s * 0.5);
    ctx.lineTo(x + s, y + s * 0.4);
    ctx.closePath();
    inkFill(ctx, look.clod, 0.9);
    ctx.beginPath();
    ctx.moveTo(x + s * 0.8, y - s * 0.5);
    ctx.lineTo(x + s, y + s * 0.4);
    ctx.lineTo(x - s, y + s * 0.3);
    ctx.closePath();
    ctx.fillStyle = shade(look.clod, -0.3);
    ctx.fill();
  }
}
