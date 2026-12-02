import type { Vec2 } from '../types/game';

export interface PathSample {
  x: number;
  y: number;
  /** Tangent angle (radians). */
  angle: number;
}

/**
 * A waypoint lane smoothed with a Catmull-Rom spline and resampled into a dense
 * polyline with cumulative arc length, so units can be placed by distance.
 */
export class PathSpline {
  readonly points: Vec2[];
  readonly cum: number[];
  readonly length: number;

  constructor(raw: Vec2[], samplesPerSegment = 14) {
    const pts: Vec2[] = [];
    for (let i = 0; i < raw.length - 1; i++) {
      const p0 = raw[Math.max(0, i - 1)];
      const p1 = raw[i];
      const p2 = raw[i + 1];
      const p3 = raw[Math.min(raw.length - 1, i + 2)];
      for (let s = 0; s < samplesPerSegment; s++) {
        const t = s / samplesPerSegment;
        pts.push(catmullRom(p0, p1, p2, p3, t));
      }
    }
    pts.push({ ...raw[raw.length - 1] });
    this.points = pts;
    this.cum = [0];
    for (let i = 1; i < pts.length; i++) {
      this.cum.push(this.cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    }
    this.length = this.cum[this.cum.length - 1];
  }

  sample(d: number): PathSample {
    const { points, cum } = this;
    if (d <= 0) return { ...points[0], angle: angleOf(points[0], points[1]) };
    if (d >= this.length) {
      const n = points.length;
      return { ...points[n - 1], angle: angleOf(points[n - 2], points[n - 1]) };
    }
    let lo = 0;
    let hi = cum.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= d) lo = mid;
      else hi = mid;
    }
    const a = points[lo];
    const b = points[hi];
    const seg = cum[hi] - cum[lo] || 1;
    const t = (d - cum[lo]) / seg;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, angle: angleOf(a, b) };
  }

  /** Closest point on the lane to p. */
  nearest(p: Vec2): { d: number; dist: number; x: number; y: number; angle: number } {
    let best = { d: 0, dist: Infinity, x: 0, y: 0, angle: 0 };
    const { points, cum } = this;
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const abx = b.x - a.x;
      const aby = b.y - a.y;
      const len2 = abx * abx + aby * aby || 1;
      let t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2;
      t = Math.max(0, Math.min(1, t));
      const x = a.x + abx * t;
      const y = a.y + aby * t;
      const dist = Math.hypot(p.x - x, p.y - y);
      if (dist < best.dist) {
        best = { d: cum[i] + Math.sqrt(len2) * t, dist, x, y, angle: Math.atan2(aby, abx) };
      }
    }
    return best;
  }
}

function catmullRom(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, t: number): Vec2 {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
  };
}

const angleOf = (a: Vec2, b: Vec2) => Math.atan2(b.y - a.y, b.x - a.x);

export const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);
