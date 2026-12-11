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
/** Half a chain link's depth (3711 is 10 LDU deep): its pins ride this far above a tie it lies on. */
export const LINK_HALF = 5;
/** Chain radius round the 16-tooth gear (94925) at each end of a lift. */
export const SPROCKET_R = 20;
/** The gears sit under the track, their tops just below the cross ties (8 LDU below the joint line). */
export const GEAR_DEPTH = 32;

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
    // Top run: up through the foot gap, then lying on each cross tie in turn (straight between
    // them, as a chain pulled up the lift would), to the top gap.
    push(off(footGap.p, footGap.up, firstTies[0][1] + LINK_HALF), footGap.fwd, footGap.up);
    for (const i of r)
      for (const [t, h] of tiesOf(i)) {
        const q = at(i, t);
        push(off(q.p, q.up, h + LINK_HALF), q.fwd, q.up);
      }
    push(off(topGap.p, topGap.up, lastTies[lastTies.length - 1][1] + LINK_HALF), topGap.fwd, topGap.up);
    // At the top: straight down through the gap to a gear under the track, round its far side to
    // its bottom, then back down the lift underneath.
    const gear = (g: { p: Vec3; up: Vec3; fwd: Vec3 }, behind: number) => ({
      centre: off(off(g.p, g.up, -GEAR_DEPTH), g.fwd, behind * SPROCKET_R),
      fwd: g.fwd,
      up: g.up,
      side: normalize(cross(g.fwd, g.up)),
    });
    const top = gear(topGap, -1);
    const bottom = gear(footGap, 1);
    const arc = (g: ReturnType<typeof gear>, from: number, to: number) => {
      for (let j = 0; j <= 8; j++) {
        const a = from + ((to - from) * j) / 8;
        push(off(off(g.centre, g.fwd, SPROCKET_R * Math.cos(a)), g.up, SPROCKET_R * Math.sin(a)), g.fwd, g.up);
      }
    };
    arc(top, 0, -Math.PI / 2);
    // Return run, under the track, following the centreline back down.
    const under = -(GEAR_DEPTH + SPROCKET_R);
    const back: { p: Vec3; up: Vec3; fwd: Vec3 }[] = [];
    for (const i of r) ps[i].points.forEach((_, k, arr) => back.push(at(i, k / (arr.length - 1))));
    const along = (q: Vec3, g: Vec3, f: Vec3) => (q[0] - g[0]) * f[0] + (q[1] - g[1]) * f[1] + (q[2] - g[2]) * f[2];
    for (let k = back.length - 1; k >= 0; k--) {
      const q = back[k];
      // Only between the two gears.
      if (along(q.p, top.centre, top.fwd) >= 0 || along(q.p, bottom.centre, bottom.fwd) <= 0) continue;
      push(off(q.p, q.up, under), q.fwd, q.up);
    }
    // At the foot: round the bottom gear's underside and near side, and up through the first gap.
    arc(bottom, -Math.PI / 2, -Math.PI);
    const cum = [0];
    for (let k = 1; k <= pts.length; k++) cum.push(cum[k - 1] + Math.hypot(...sub(pts[k % pts.length], pts[k - 1])));
    return { pts, sides, cum, length: cum[cum.length - 1], gears: [top, bottom] };
  });
}

/** Link positions round a chain loop: origin, direction of travel and the link's side axis. */
export function chainLinks(loop: ChainLoop, shift = 0, count = Math.max(1, Math.round(loop.length / CHAIN_PITCH))) {
  const out: { p: Vec3; dir: Vec3; side: Vec3 }[] = [];
  let k = 0;
  for (let i = 0; i < count; i++) {
    const d = ((((i * loop.length) / count + shift) % loop.length) + loop.length) % loop.length;
    while (k > 0 && loop.cum[k] > d) k--;
    while (k < loop.pts.length - 1 && loop.cum[k + 1] < d) k++;
    const a = loop.pts[k];
    const b = loop.pts[(k + 1) % loop.pts.length];
    const seg = loop.cum[k + 1] - loop.cum[k] || 1;
    const t = (d - loop.cum[k]) / seg;
    out.push({
      p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
      dir: normalize(sub(b, a)),
      side: loop.sides[k],
    });
  }
  return out;
}
