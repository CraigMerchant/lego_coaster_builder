// Where the moving parts go: drive wheels beside wheel track and the chain loop round each chain
// lift with its gears. Shared by the 3D view and the LDraw export.

import type { ComputedLayout } from './layout';
import { cross, normalize, sub, type Vec3 } from './math';
import { TIE_TOPS } from './tieTops';

/** Spacing of drive wheels along a run of wheel track, in LDU, as at the top of the 10261 lift. */
export const WHEEL_SPACING = 300;
/** Tyre centre: level with the car chassis, beside the car (a car is 4 studs wide, the tyre 3 across). */
export const WHEEL_HEIGHT = 47;
export const WHEEL_SIDE = 72;

/** Technic chain (3711): one link every 16 LDU. */
export const CHAIN_PITCH = 16;
/** Half a chain link's depth (3711 is 10 LDU deep), plus a hair: its pins ride this far above a
 * tie it lies on, so the link sits on the tie instead of sharing its top face. */
export const LINK_HALF = 6;
/** Chain radius round the 16-tooth gear (94925) at each end of a lift. */
export const SPROCKET_R = 20;
/** The gears sit under the gaps at the ends of the lift, their tops just below the cross ties. */
export const GEAR_DEPTH = 32;
/** Spacing of the points along a chain's wrap round a gear, radians. */
const ARC_STEP = 0.08;

export interface WheelPlacement {
  /** Tyre centre (app coordinates, LDU). */
  p: Vec3;
  fwd: Vec3;
  up: Vec3;
}

/** Runs of consecutive pieces that pass a test; on a closed circuit a run can wrap past the station. */
function runsOf(computed: ComputedLayout, on: (i: number) => boolean, wrap: boolean): number[][] {
  const ps = computed.pieces;
  const runs: number[][] = [];
  let cur: number[] = [];
  ps.forEach((_, i) => {
    if (on(i)) cur.push(i);
    else if (cur.length) {
      runs.push(cur);
      cur = [];
    }
  });
  if (cur.length) {
    if (wrap && computed.closure.closed && runs.length && runs[0][0] === 0 && cur[cur.length - 1] === ps.length - 1)
      runs[0] = [...cur, ...runs[0]];
    else runs.push(cur);
  }
  return runs;
}

/** The centreline points (and track ups) of a run of pieces, joints shared. */
function centreline(computed: ComputedLayout, run: number[]) {
  const pts: Vec3[] = [];
  const ups: Vec3[] = [];
  for (const i of run)
    computed.pieces[i].points.forEach((p, k) => {
      if (k === 0 && pts.length) return;
      pts.push(p);
      ups.push(computed.pieces[i].ups[k]);
    });
  return { pts, ups };
}

/**
 * Drive wheels as in the sets: a few horizontal tyres beside each stretch of wheel track, spaced so
 * one is always against a car (a three-car train is about 380 LDU long), on the outside of curves.
 */
export function driveWheels(computed: ComputedLayout): WheelPlacement[] {
  const ps = computed.pieces;
  const out: WheelPlacement[] = [];
  for (const r of runsOf(computed, (i) => !!ps[i].placed.wheels && !!ps[i].variant.def.wheelCapable, true)) {
    const { pts, ups } = centreline(computed, r);
    const cum = [0];
    for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(...sub(pts[k], pts[k - 1])));
    const L = cum[cum.length - 1];
    const n = Math.max(1, Math.round(L / WHEEL_SPACING));
    for (let w = 0; w < n; w++) {
      const target = ((w + 0.5) * L) / n;
      let k = 1;
      while (k < pts.length - 1 && cum[k] < target) k++;
      const p = pts[k];
      const up = ups[k];
      const fwd = normalize(sub(pts[Math.min(pts.length - 1, k + 1)], pts[Math.max(0, k - 1)]));
      const side = normalize(cross(fwd, up));
      // Outside of the curve: a left turn bends towards -side, so the wheel goes on +side.
      const a = normalize(sub(pts[k], pts[Math.max(0, k - 3)]));
      const b = normalize(sub(pts[Math.min(pts.length - 1, k + 3)], pts[k]));
      const turn = cross(a, b);
      const sign = turn[0] * up[0] + turn[1] * up[1] + turn[2] * up[2] < -1e-3 ? -1 : 1;
      out.push({
        p: [
          p[0] + up[0] * WHEEL_HEIGHT + side[0] * sign * WHEEL_SIDE,
          p[1] + up[1] * WHEEL_HEIGHT + side[1] * sign * WHEEL_SIDE,
          p[2] + up[2] * WHEEL_HEIGHT + side[2] * sign * WHEEL_SIDE,
        ],
        fwd,
        up,
      });
    }
  }
  return out;
}

export interface ChainLoop {
  pts: Vec3[];
  sides: Vec3[];
  cum: number[];
  length: number;
  gears: { centre: Vec3; fwd: Vec3; up: Vec3; side: Vec3 }[];
}

/**
 * The chain lift as in 10261: a loop of Technic chain that runs up the middle of the lift track,
 * over a 16-tooth gear between two pulleys at the top, back down underneath the track and round
 * another gear at the foot.
 */
export function chainLoops(computed: ComputedLayout): ChainLoop[] {
  const ps = computed.pieces;
  return runsOf(computed, (i) => !!ps[i].placed.lift && ps[i].variant.def.liftCapable, false).map((r) => {
    const off = (p: Vec3, d: Vec3, k: number): Vec3 => [p[0] + d[0] * k, p[1] + d[1] * k, p[2] + d[2] * k];
    // A point on a piece's centreline at a fraction of the way along, with the track's up and forward.
    const at = (i: number, t: number) => {
      const pts = ps[i].points;
      const ups = ps[i].ups;
      const x = Math.max(0, Math.min(pts.length - 1, t * (pts.length - 1)));
      const k = Math.min(pts.length - 2, Math.floor(x));
      const u = x - k;
      const lerp = (a: Vec3, b: Vec3): Vec3 => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
      return { p: lerp(pts[k], pts[k + 1]), up: normalize(lerp(ups[k], ups[k + 1])), fwd: normalize(sub(pts[k + 1], pts[k])) };
    };
    const tiesOf = (i: number) => {
      const wp = ps[i];
      const key = wp.placed.piece + (wp.placed.reversed ? '~' : '');
      return TIE_TOPS[key] ?? [0.25, 0.5, 0.75].map((t) => [t, 10] as [number, number]);
    };
    const pts: Vec3[] = [];
    const sides: Vec3[] = [];
    const push = (p: Vec3, fwd: Vec3, up: Vec3) => {
      pts.push(p);
      sides.push(normalize(cross(fwd, up)));
    };
    // The gaps the chain passes through: between the end block and the first (or last) cross tie.
    const first = r[0];
    const last = r[r.length - 1];
    const firstTies = tiesOf(first);
    const lastTies = tiesOf(last);
    const footGap = at(first, firstTies[0][0] / 2);
    const topGap = at(last, (lastTies[lastTies.length - 1][0] + 1) / 2);
    // Top run: lying on each cross tie in turn (straight between them, as a chain pulled up the
    // lift would).
    for (const i of r)
      for (const [t, h] of tiesOf(i)) {
        const q = at(i, t);
        push(off(q.p, q.up, h + LINK_HALF), q.fwd, q.up);
      }
    // At each end the chain comes off the last tie it lies on in a straight line, tangent to a gear
    // under the gap, and wraps round the gear's far side to its bottom, where the return run starts
    // underneath the track. At the foot the same in reverse. Both wraps go clockwise seen from +side
    // (forward to the right, up at the top).
    const gear = (g: { p: Vec3; up: Vec3; fwd: Vec3 }) => ({
      centre: off(g.p, g.up, -GEAR_DEPTH),
      fwd: g.fwd,
      up: g.up,
      side: normalize(cross(g.fwd, g.up)),
    });
    const top = gear(topGap);
    const bottom = gear(footGap);
    type Gear = ReturnType<typeof gear>;
    const onGear = (g: Gear, a: number): Vec3 => off(off(g.centre, g.fwd, SPROCKET_R * Math.cos(a)), g.up, SPROCKET_R * Math.sin(a));
    const inPlane = (g: Gear, q: Vec3) => {
      const d = sub(q, g.centre);
      return [d[0] * g.fwd[0] + d[1] * g.fwd[1] + d[2] * g.fwd[2], d[0] * g.up[0] + d[1] * g.up[1] + d[2] * g.up[2]];
    };
    /** The angle where a straight chain to (or from) q meets the gear going clockwise. */
    const tangent = (g: Gear, q: Vec3, arriving: boolean) => {
      const [x, y] = inPlane(g, q);
      const dist = Math.max(SPROCKET_R + 1e-6, Math.hypot(x, y));
      const alpha = Math.atan2(y, x);
      const beta = Math.acos(SPROCKET_R / dist);
      // Clockwise travel at angle a heads along (sin a, -cos a). Arriving from q, that must point
      // away from q; leaving towards q, towards it.
      for (const a of [alpha + beta, alpha - beta]) {
        const tx = SPROCKET_R * Math.cos(a) - x;
        const ty = SPROCKET_R * Math.sin(a) - y;
        const along = tx * Math.sin(a) - ty * Math.cos(a);
        if (arriving ? along > 0 : along < 0) return a;
      }
      return alpha;
    };
    const wrap = (g: Gear, from: number, to: number) => {
      // Clockwise: the angle only goes down.
      while (to > from) to -= 2 * Math.PI;
      const n = Math.max(1, Math.ceil((from - to) / ARC_STEP));
      for (let j = 0; j <= n; j++) push(onGear(g, from + ((to - from) * j) / n), g.fwd, g.up);
    };
    wrap(top, tangent(top, pts[pts.length - 1], true), -Math.PI / 2);
    // Return run, under the track, following the centreline back down between the two gears.
    const under = -(GEAR_DEPTH + SPROCKET_R);
    const back: { p: Vec3; up: Vec3; fwd: Vec3 }[] = [];
    for (const i of r) ps[i].points.forEach((_, k, arr) => back.push(at(i, k / (arr.length - 1))));
    const along = (q: Vec3, g: Vec3, f: Vec3) => (q[0] - g[0]) * f[0] + (q[1] - g[1]) * f[1] + (q[2] - g[2]) * f[2];
    for (let k = back.length - 1; k >= 0; k--) {
      const q = back[k];
      if (along(q.p, top.centre, top.fwd) >= -2 || along(q.p, bottom.centre, bottom.fwd) <= 2) continue;
      push(off(q.p, q.up, under), q.fwd, q.up);
    }
    // At the foot: round the bottom gear's underside and back, then straight up to the first tie.
    wrap(bottom, -Math.PI / 2, tangent(bottom, pts[0], false));
    const cum = [0];
    for (let k = 1; k <= pts.length; k++) cum.push(cum[k - 1] + Math.hypot(...sub(pts[k % pts.length], pts[k - 1])));
    return { pts, sides, cum, length: cum[cum.length - 1], gears: [top, bottom] };
  });
}

/** Link positions round a chain loop: the link's rear pin, the direction to its front pin (one pitch
 * further round the loop, so links cut corners as a real chain does) and the link's side axis. */
export function chainLinks(loop: ChainLoop, shift = 0, count = Math.max(1, Math.round(loop.length / CHAIN_PITCH))) {
  const n = loop.pts.length;
  const L = loop.length;
  const pitch = L / count;
  const find = (d: number) => {
    // Largest k with cum[k] <= d.
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (loop.cum[mid] <= d) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  const pointAt = (d: number): { p: Vec3; k: number } => {
    d = ((d % L) + L) % L;
    const k = find(d);
    const a = loop.pts[k];
    const b = loop.pts[(k + 1) % n];
    const t = (d - loop.cum[k]) / (loop.cum[k + 1] - loop.cum[k] || 1);
    return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], k };
  };
  const out: { p: Vec3; dir: Vec3; side: Vec3 }[] = [];
  for (let i = 0; i < count; i++) {
    const d = i * pitch + shift;
    const a = pointAt(d);
    const b = pointAt(d + pitch);
    out.push({ p: a.p, dir: normalize(sub(b.p, a.p)), side: loop.sides[a.k] });
  }
  return out;
}

/** An accelerator (after Masao Hidaka's design): its frame sits at the middle of a straight piece. */
export interface AcceleratorPlacement {
  index: number;
  /** Middle of the piece on the joint line (app coordinates, LDU). */
  p: Vec3;
  fwd: Vec3;
  up: Vec3;
}

/** Tyre centres in the accelerator's own LDraw frame (x along, y down, z across): one each side. */
export const LAUNCH_TYRES: Vec3[] = [
  [0, -47, 76],
  [0, -47, -76],
];

export function accelerators(computed: ComputedLayout): AcceleratorPlacement[] {
  return computed.pieces
    .filter((wp) => !!wp.placed.launch && !!wp.variant.def.launchCapable)
    .map((wp) => {
      const a = wp.points[0];
      const b = wp.points[wp.points.length - 1];
      const mid = Math.floor((wp.ups.length - 1) / 2);
      return {
        index: wp.index,
        p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2] as Vec3,
        fwd: normalize(sub(b, a)),
        up: wp.ups[mid],
      };
    });
}
