// One-dimensional run simulation: the train is treated as a point moving along the centreline.
// Speed comes from energy: height lost becomes speed, minus rolling resistance that grows with
// the load on the wheels (gravity plus the extra load in curves, dips and loops).
// Friction is calibrated against filmed runs of the real sets (docs/CALIBRATION.md): a fixed-camera
// video of 10261 and a handheld one of 10303. Straight-track rolling resistance is low (the 10303
// station rolls out on a 2% slope); most of the loss is flange rubbing in flat curves.

import type { ComputedLayout } from './layout';
import { METRES_PER_LDU, type Vec3 } from './math';

export const G = 9.81;

export interface SimParams {
  /** Rolling resistance coefficient (dimensionless). */
  rolling: number;
  /** Extra friction per unit of sideways/centripetal load, from wheel flanges rubbing in curves. */
  curveDrag: number;
  /** Chain lift and elevator speed, m/s. Hand cranking is about 0.06; the Power Functions/Powered Up
   * motor runs the 10261 chain and the 10303 elevator at about 0.12. */
  liftSpeed: number;
  /** Surface speed of the drive wheels, m/s. The wheels speed up a slow train and brake a fast one. */
  wheelSpeed: number;
  /** Speed an accelerator fires the train out at, m/s. */
  launchSpeed?: number;
  /** Speed the elevator carriage's spinning tyre pushes the train off at the top, m/s. */
  elevatorPush?: number;
  /** Speed leaving the station when the first piece is not a lift, m/s. */
  startSpeed: number;
  /** Cars in the train. The run follows the whole train: its weight is spread over its length. */
  cars?: number;
  /** Distance between car centres, LDU. */
  carSpacing?: number;
}

export const DEFAULT_PARAMS: SimParams = {
  rolling: 0.02,
  curveDrag: 0.3,
  liftSpeed: 0.06,
  wheelSpeed: 0.25,
  // Masao Hidaka's accelerator: a Power Functions XL motor geared up 9 times on 30.4 mm tyres. Filmed,
  // the train crosses the frame in about a tenth of a second: roughly 2.5 m/s.
  launchSpeed: 2.5,
  elevatorPush: 0.5,
  startSpeed: 0.12,
  cars: 3,
  carSpacing: 120,
};

export interface TrackSample {
  /** On an elevator (lift carriage), which moves the train at lift speed like a chain lift. */
  elevator?: boolean;
  /** Distance along the track, metres. */
  s: number;
  /** Height, metres. */
  y: number;
  piece: number;
  /** Driven by a chain lift or the elevator. */
  lift: boolean;
  /** Driven by drive wheels. */
  wheels: boolean;
  /** Between an accelerator's tyres. */
  launch?: boolean;
  /** Curvature, 1/m. */
  curvature: number;
  /** Unit "up" of the track at this point (for loops). */
  up: Vec3;
  /** Normal (towards the centre of curvature) times curvature, 1/m — used for wheel load. */
  curveVec: Vec3;
  /** Sideways part of the curvature (across the track, in the plane of the rails), 1/m. */
  lateral: number;
  /** World position, LDU. */
  p: Vec3;
}

export interface SimResult {
  completed: boolean;
  /** Piece where the train stalls and rolls back, if it does. */
  stallPiece: number | null;
  /** Distance where it stalls, metres. */
  stallAt: number | null;
  /** Speed at each track sample, m/s (0 after a stall). */
  speeds: number[];
  samples: TrackSample[];
  /** Seconds from the start to the end of the track (or to the stall). */
  time: number;
  maxSpeed: number;
  /** Lowest speed over a crest after the lift, m/s; the closest call. */
  minCrestSpeed: number | null;
  minCrestPiece: number | null;
  /** Highest load on riders, in g. */
  maxG: number;
  /** Largest friction multiplier at which the run still completes (1 = default friction). */
  frictionMargin: number | null;
}

export function buildTrack(computed: ComputedLayout): TrackSample[] {
  const pts: { p: Vec3; up: Vec3; piece: number; lift: boolean; wheels: boolean; elevator: boolean; launch: boolean }[] = [];
  for (const wp of computed.pieces) {
    const def = wp.variant.def;
    const lift = (!!wp.placed.lift && def.liftCapable) || def.id === 'elevator';
    const wheels = !!wp.placed.wheels && !!def.wheelCapable;
    const launch = !!wp.placed.launch && !!def.launchCapable;
    wp.points.forEach((p, i) => {
      if (i === 0 && pts.length) return; // shared joint point
      pts.push({ p, up: wp.ups[i], piece: wp.index, lift, wheels, elevator: def.id === 'elevator', launch });
    });
  }
  const samples: TrackSample[] = [];
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    if (i > 0) {
      const a = pts[i - 1].p;
      const b = pts[i].p;
      s += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * METRES_PER_LDU;
    }
    let curveVec: Vec3 = [0, 0, 0];
    let curvature = 0;
    if (i > 0 && i < pts.length - 1) {
      const a = pts[i - 1].p;
      const b = pts[i].p;
      const c = pts[i + 1].p;
      // Discrete curvature vector: second difference over squared spacing.
      const d1 = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const d2 = Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2]);
      if (d1 > 1e-6 && d2 > 1e-6) {
        const t1: Vec3 = [(b[0] - a[0]) / d1, (b[1] - a[1]) / d1, (b[2] - a[2]) / d1];
        const t2: Vec3 = [(c[0] - b[0]) / d2, (c[1] - b[1]) / d2, (c[2] - b[2]) / d2];
        const ds = ((d1 + d2) / 2) * METRES_PER_LDU;
        curveVec = [(t2[0] - t1[0]) / ds, (t2[1] - t1[1]) / ds, (t2[2] - t1[2]) / ds];
        curvature = Math.hypot(...curveVec);
      }
    }
    samples.push({
      s,
      y: pts[i].p[1] * METRES_PER_LDU,
      piece: pts[i].piece,
      lift: pts[i].lift,
      elevator: pts[i].elevator,
      wheels: pts[i].wheels,
      launch: pts[i].launch,
      curvature,
      up: pts[i].up,
      curveVec,
      lateral: 0,
      p: pts[i].p,
    });
  }
  // The elevator's corners are sharp by construction; they're not real curvature.
  for (const smp of samples) if (smp.lift) {
    smp.curvature = 0;
    smp.curveVec = [0, 0, 0];
  }
  const smoothed = smoothCurvature(samples);
  // Sideways curvature: the part of the curvature vector across the track, along tangent × up.
  for (let i = 0; i < smoothed.length; i++) {
    const a = smoothed[Math.max(0, i - 1)].p;
    const b = smoothed[Math.min(smoothed.length - 1, i + 1)].p;
    const t: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const u = smoothed[i].up;
    const side: Vec3 = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]];
    const len = Math.hypot(...side);
    const c = smoothed[i].curveVec;
    smoothed[i].lateral = len > 1e-9 ? Math.abs((c[0] * side[0] + c[1] * side[1] + c[2] * side[2]) / len) : 0;
  }
  return smoothed;
}

/** Joints between pieces create kinks that read as huge curvature; average over a short window. */
function smoothCurvature(samples: TrackSample[]): TrackSample[] {
  const w = 2;
  return samples.map((smp, i) => {
    let sum: Vec3 = [0, 0, 0];
    let n = 0;
    for (let k = Math.max(0, i - w); k <= Math.min(samples.length - 1, i + w); k++) {
      sum = [sum[0] + samples[k].curveVec[0], sum[1] + samples[k].curveVec[1], sum[2] + samples[k].curveVec[2]];
      n++;
    }
    const v: Vec3 = [sum[0] / n, sum[1] / n, sum[2] / n];
    return { ...smp, curveVec: v, curvature: Math.hypot(...v) };
  });
}

interface RunOutcome {
  completed: boolean;
  stallIndex: number | null;
  speeds: number[];
  time: number;
  maxG: number;
}

/**
 * What the whole train is doing with its front at each sample: the height of its centre of mass
 * (the cars' average), and whether any car is held by a chain/lift carriage or by drive wheels.
 * A chain keeps hold of the train until its last car is off, and a train pulled over a crest by its
 * front cars, or held back by its tail, is what makes long trains behave differently from one car.
 */
function trainView(samples: TrackSample[], params: SimParams) {
  const cars = Math.max(1, params.cars ?? 1);
  const spacing = (params.carSpacing ?? 0) * METRES_PER_LDU;
  const offsets = Array.from({ length: cars }, (_, k) => (k + 0.5) * spacing);
  const n = samples.length;
  const y = new Float64Array(n);
  const lift: boolean[] = [];
  const wheels: boolean[] = [];
  const elevator: boolean[] = [];
  const launch: boolean[] = [];
  let j = 0; // index of the sample just before a car's position, per car (they only move forward)
  const idx = offsets.map(() => 0);
  // On a closed circuit the cars behind the front at the start are on the last pieces, not piled up
  // at the start point.
  const first = samples[0]?.p;
  const last = samples[n - 1]?.p;
  const total = n ? samples[n - 1].s - samples[0].s : 0;
  const closed = n > 2 && total > 0 && Math.hypot(first[0] - last[0], first[1] - last[1], first[2] - last[2]) < 8;
  const wrapIdx = offsets.map(() => 0);
  const atWrapped = (k: number, s: number) => {
    let w = wrapIdx[k];
    while (w < n - 2 && samples[w + 1].s <= s) w++;
    wrapIdx[k] = w;
    const a = samples[w];
    const b = samples[w + 1];
    const u = (s - a.s) / (b.s - a.s || 1);
    return { y: a.y + (b.y - a.y) * u, a };
  };
  for (let i = 0; i < n; i++) {
    const s0 = samples[i].s;
    let sumY = 0;
    let onLift = samples[i].lift || !!samples[i].elevator;
    let onWheels = samples[i].wheels;
    let onLaunch = !!samples[i].launch;
    let onElevator = !!samples[i].elevator;
    for (let k = 0; k < cars; k++) {
      const s = s0 - offsets[k];
      if (s <= samples[0].s && closed && s + total > samples[0].s) {
        const w = atWrapped(k, s + total);
        sumY += w.y;
        onLift ||= w.a.lift || !!w.a.elevator;
        onWheels ||= w.a.wheels;
        onLaunch ||= !!w.a.launch;
        onElevator ||= !!w.a.elevator;
        continue;
      }
      if (s <= samples[0].s) {
        sumY += samples[0].y;
        onLift ||= samples[0].lift || !!samples[0].elevator;
        onWheels ||= samples[0].wheels;
        onLaunch ||= !!samples[0].launch;
        onElevator ||= !!samples[0].elevator;
        continue;
      }
      j = idx[k];
      while (j < n - 2 && samples[j + 1].s <= s) j++;
      idx[k] = j;
      const a = samples[j];
      const b = samples[j + 1];
      const u = (s - a.s) / (b.s - a.s || 1);
      sumY += a.y + (b.y - a.y) * u;
      onLift ||= a.lift || !!a.elevator;
      onWheels ||= a.wheels;
      onLaunch ||= !!a.launch;
      onElevator ||= !!a.elevator;
    }
    y[i] = sumY / cars;
    lift.push(onLift);
    // An accelerator wins over drive wheels: it grips the car it squeezes and fires the train out.
    launch.push(!onLift && onLaunch);
    wheels.push(!onLift && !onLaunch && onWheels);
    elevator.push(onElevator);
  }
  return { y, lift, wheels, elevator, launch };
}

function run(samples: TrackSample[], params: SimParams, frictionScale: number): RunOutcome {
  const speeds: number[] = Array.from({ length: samples.length }, () => 0);
  if (!samples.length) return { completed: false, stallIndex: null, speeds, time: 0, maxG: 0 };
  const train = trainView(samples, params);
  let v = train.lift[0]
    ? params.liftSpeed
    : train.launch[0]
      ? (params.launchSpeed ?? DEFAULT_PARAMS.launchSpeed!)
      : train.wheels[0]
        ? params.wheelSpeed
        : params.startSpeed;
  speeds[0] = v;
  let time = 0;
  let maxG = 1;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1];
    const b = samples[i];
    const ds = b.s - a.s;
    if (ds <= 0) {
      speeds[i] = v;
      continue;
    }
    if (train.lift[i]) {
      // The chain (or the lift carriage) grabs the train and moves it at the motor's speed, whatever
      // speed it arrived at. It can't coast up faster. At the top of an elevator the carriage's tyre
      // shoves the train off: once the front has left the carriage, the rest follows at push speed.
      const pushed = train.elevator[i] && !b.elevator && !b.lift;
      const vNew = pushed ? Math.max(params.liftSpeed, params.elevatorPush ?? params.liftSpeed) : params.liftSpeed;
      time += ds / Math.max(1e-6, (v + vNew) / 2);
      v = vNew;
      speeds[i] = v;
      continue;
    }
    if (train.launch[i]) {
      // The accelerator's tyres turn much faster than the train arrives: they bring it up to their
      // own surface speed while any car is between them.
      const vNew = params.launchSpeed ?? DEFAULT_PARAMS.launchSpeed!;
      time += ds / Math.max(1e-6, (v + vNew) / 2);
      v = vNew;
      speeds[i] = v;
      continue;
    }
    if (train.wheels[i]) {
      // Friction wheels grip the train and bring it to their own surface speed, either way.
      const vNew = params.wheelSpeed;
      time += ds / Math.max(1e-6, (v + vNew) / 2);
      v = vNew;
      speeds[i] = v;
      continue;
    }
    // Load on the wheels in g: the component of (gravity + centripetal need) along the track's up axis,
    // taken as a magnitude because the wheels clamp the rail from both sides.
    const curveLoad = (v * v * a.curvature) / G;
    const gravLoad = Math.abs(a.up[1]);
    const load = Math.hypot(gravLoad, curveLoad);
    maxG = Math.max(maxG, load);
    const mu = params.rolling * frictionScale;
    // Flange rubbing comes from sideways load only: in a loop or dip the curve pushes the wheels
    // onto the rail (already counted in the rolling load), not into the flanges.
    const extra = params.curveDrag * frictionScale * ((v * v * a.lateral) / G);
    const dy = train.y[i] - train.y[i - 1];
    const v2 = v * v - 2 * G * dy - 2 * G * (mu * load + extra) * ds;
    if (v2 <= 0) {
      speeds.fill(0, i);
      return { completed: false, stallIndex: i, speeds, time, maxG };
    }
    const vNew = Math.sqrt(v2);
    time += ds / ((v + vNew) / 2);
    v = vNew;
    speeds[i] = v;
  }
  return { completed: true, stallIndex: null, speeds, time, maxG };
}

export function simulate(
  computed: ComputedLayout,
  params: SimParams = DEFAULT_PARAMS,
  /** Skip the friction margin search (about 20 more runs): for repair loops that only ask "does it get round?". */
  opts: { quick?: boolean } = {},
): SimResult {
  const samples = buildTrack(computed);
  const base = run(samples, params, 1);
  const maxSpeed = Math.max(0, ...base.speeds);

  // Crests: local height maxima outside lifts. The slowest one is the closest call.
  let minCrestSpeed: number | null = null;
  let minCrestPiece: number | null = null;
  for (let i = 1; i < samples.length - 1; i++) {
    const smp = samples[i];
    if (smp.lift || samples[i - 1].lift || smp.wheels || samples[i - 1].wheels || smp.launch) continue;
    if (smp.y >= samples[i - 1].y && smp.y > samples[i + 1].y + 1e-6) {
      const sp = base.speeds[i];
      if (sp > 0 && (minCrestSpeed === null || sp < minCrestSpeed)) {
        minCrestSpeed = sp;
        minCrestPiece = smp.piece;
      }
    }
  }

  // Friction margin: how much more friction the layout tolerates before stalling.
  let frictionMargin: number | null = null;
  if (base.completed && samples.length > 1 && !opts.quick) {
    let lo = 1;
    let hi = 1;
    while (hi < 20 && run(samples, params, hi * 2).completed) hi *= 2;
    hi = Math.min(hi * 2, 40);
    for (let k = 0; k < 18; k++) {
      const mid = (lo + hi) / 2;
      if (run(samples, params, mid).completed) lo = mid;
      else hi = mid;
    }
    frictionMargin = lo;
  }

  return {
    completed: base.completed,
    stallPiece: base.stallIndex === null ? null : samples[base.stallIndex].piece,
    stallAt: base.stallIndex === null ? null : samples[base.stallIndex].s,
    speeds: base.speeds,
    samples,
    time: base.time,
    maxSpeed,
    minCrestSpeed,
    minCrestPiece,
    maxG: base.maxG,
    frictionMargin,
  };
}

/** Distance along the track (m) at time t (s), by replaying the speeds. */
export function distanceAtTime(result: SimResult, t: number): number {
  const { samples, speeds } = result;
  let elapsed = 0;
  for (let i = 1; i < samples.length; i++) {
    const ds = samples[i].s - samples[i - 1].s;
    const vAvg = (speeds[i] + speeds[i - 1]) / 2;
    if (vAvg <= 0) return samples[i - 1].s;
    const dt = ds / vAvg;
    if (elapsed + dt >= t) return samples[i - 1].s + (ds * (t - elapsed)) / dt;
    elapsed += dt;
  }
  return samples.length ? samples[samples.length - 1].s : 0;
}

/** World position, forward and up at distance s along the track (s clamped to the track). */
export function poseAtDistance(samples: TrackSample[], s: number): { p: Vec3; fwd: Vec3; up: Vec3 } {
  if (!samples.length) return { p: [0, 0, 0], fwd: [1, 0, 0], up: [0, 1, 0] };
  let lo = 0;
  let hi = samples.length - 1;
  if (s <= samples[0].s) hi = 1;
  else if (s >= samples[hi].s) lo = hi - 1;
  else
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (samples[mid].s <= s) lo = mid;
      else hi = mid;
    }
  hi = Math.min(hi, samples.length - 1);
  lo = Math.max(0, Math.min(lo, hi - 1));
  const a = samples[lo];
  const b = samples[hi];
  const span = b.s - a.s || 1;
  const u = Math.max(0, Math.min(1, (s - a.s) / span));
  const p: Vec3 = [a.p[0] + (b.p[0] - a.p[0]) * u, a.p[1] + (b.p[1] - a.p[1]) * u, a.p[2] + (b.p[2] - a.p[2]) * u];
  const d: Vec3 = [b.p[0] - a.p[0], b.p[1] - a.p[1], b.p[2] - a.p[2]];
  const len = Math.hypot(...d) || 1;
  const up: Vec3 = [a.up[0] + (b.up[0] - a.up[0]) * u, a.up[1] + (b.up[1] - a.up[1]) * u, a.up[2] + (b.up[2] - a.up[2]) * u];
  return { p, fwd: [d[0] / len, d[1] / len, d[2] / len], up };
}

/** Position along the track at time t, by replaying speeds. Returns sample index and fraction. */
export function positionAtTime(result: SimResult, t: number): { index: number; frac: number } {
  const { samples, speeds } = result;
  let elapsed = 0;
  for (let i = 1; i < samples.length; i++) {
    const ds = samples[i].s - samples[i - 1].s;
    const vAvg = (speeds[i] + speeds[i - 1]) / 2;
    if (vAvg <= 0) return { index: i - 1, frac: 0 };
    const dt = ds / vAvg;
    if (elapsed + dt >= t) return { index: i - 1, frac: (t - elapsed) / dt };
    elapsed += dt;
  }
  return { index: Math.max(0, samples.length - 1), frac: 0 };
}

/** Speed (m/s) at distance s along the track. */
export function speedAtDistance(result: SimResult, s: number): number {
  const { samples, speeds } = result;
  if (samples.length < 2) return 0;
  let lo = 0;
  let hi = samples.length - 1;
  if (s <= samples[0].s) return speeds[0];
  if (s >= samples[hi].s) return speeds[hi];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].s <= s) lo = mid;
    else hi = mid;
  }
  const u = (s - samples[lo].s) / (samples[hi].s - samples[lo].s || 1);
  return speeds[lo] + (speeds[hi] - speeds[lo]) * u;
}

/** Fastest speed on each piece, m/s (pieces the train never reaches are 0). */
export function pieceSpeeds(result: SimResult, pieceCount: number): number[] {
  const out = Array.from({ length: pieceCount }, () => 0);
  result.samples.forEach((smp, i) => {
    if (smp.piece < pieceCount) out[smp.piece] = Math.max(out[smp.piece], result.speeds[i] ?? 0);
  });
  return out;
}

/**
 * What a rider feels at distance s, in g: along their "up" (1 = sitting still, more = pressed into
 * the seat, below 0 = lifted out of it) and sideways (positive pushes them to the right). Worked out
 * from the speed and the track's curvature, averaged over a car's length so joints don't spike it.
 */
export function forcesAtDistance(result: SimResult, s: number, window = 0.05): { vertical: number; lateral: number } {
  const { samples } = result;
  if (samples.length < 3) return { vertical: 1, lateral: 0 };
  let vSum = 0;
  let lSum = 0;
  let n = 0;
  for (let k = -2; k <= 2; k++) {
    const at = s + (k * window) / 2;
    const pose = poseAtDistance(samples, at);
    const v = speedAtDistance(result, at);
    // Nearest sample's curvature vector (1/m).
    let lo = 0;
    let hi = samples.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (samples[mid].s <= at) lo = mid;
      else hi = mid;
    }
    const c = samples[lo].lift || samples[lo].elevator ? [0, 0, 0] : samples[lo].curveVec;
    // Felt = centripetal acceleration minus gravity (gravity is -G on y).
    const felt: Vec3 = [v * v * c[0], v * v * c[1] + G, v * v * c[2]];
    const up = pose.up;
    const f = pose.fwd;
    const right: Vec3 = [f[1] * up[2] - f[2] * up[1], f[2] * up[0] - f[0] * up[2], f[0] * up[1] - f[1] * up[0]];
    vSum += (felt[0] * up[0] + felt[1] * up[1] + felt[2] * up[2]) / G;
    lSum += (felt[0] * right[0] + felt[1] * right[1] + felt[2] * right[2]) / G;
    n++;
  }
  return { vertical: vSum / n, lateral: lSum / n };
}

/** LEGO minifigure scale: about 1:42. Gravity rides scale their speed with the square root of size. */
export const FULL_SIZE_SCALE = 42;
export const fullSizeSpeed = (v: number) => v * Math.sqrt(FULL_SIZE_SCALE);
