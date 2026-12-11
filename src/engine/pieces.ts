// The official LEGO coaster rail pieces.
//
// Connector frames come from the LDraw part library (CC BY 4.0, authors Philippe Hurbain and
// Gerald Lasser). Every piece ends in a small level block, and the 2x1 stud marker on that block
// sits 10 LDU in from the joint, so joints are taken 10 LDU outside each stud marker.
// The path between connectors is a smooth approximation used for drawing and simulation.

import { RAIL_FIX } from './railFix';
import {
  type Transform,
  type Vec3,
  compose,
  frameFrom,
  fromLDraw,
  invert,
  applyPoint,
  applyDir,
  rotY,
  normalize,
  smoothstep,
} from './math';

export type PieceId =
  | 'straight16'
  | 'straight8'
  | 'straight4'
  | 'curve90'
  | 'curveRise'
  | 'rampSmall'
  | 'rampLargeUpper'
  | 'rampLargeLower'
  | 'steep'
  | 'loopQuarter'
  | 'fold'
  | 'dropBend'
  | 'elevator';

export interface PathPoint {
  p: Vec3;
  up: Vec3;
}

export interface PieceDef {
  id: PieceId;
  /** LEGO design ID used by BrickLink / Rebrickable. Null for virtual pieces. */
  partNumber: string | null;
  name: string;
  /** Short name for the palette. */
  label: string;
  /** Entry and exit connector frames in LDraw coordinates (Y down). */
  ldraw: { entry: LDrawFrame; exit: LDrawFrame } | null;
  /** Exit frame relative to the entry frame when not taken from LDraw (estimated pieces). */
  exitOverride?: Transform;
  /** Point on the centreline at u in [0, 1], in the piece's local frame (entry at origin, +X forward, +Y up). */
  path: (u: number) => PathPoint;
  /** Approximate centreline length in LDU, used to choose sample counts. */
  approxLength: number;
  /** True when the geometry is estimated rather than taken from LDraw data. */
  estimated: boolean;
  /** Text for the "reversed" variant, e.g. "right turn" or "climb". */
  forwardLabel: string;
  reversedLabel: string;
  /** Whether a chain lift can run along this piece (pieces that climb). */
  liftCapable: boolean;
  /** Whether drive wheels beside the track can push the train along it (level pieces). */
  wheelCapable?: boolean;
  /** Whether an accelerator fits on it (straights long enough for its towers). */
  launchCapable?: boolean;
  /** Virtual pieces (the elevator) are not counted in the parts list. */
  virtual?: boolean;
  /**
   * Rail pitch at each connector relative to the level connector block, in the direction of travel
   * when used forwards: 0 for level rail, STEEP_PITCH for the 42° descent. Two pieces only join if
   * these match, even though their blocks always fit together.
   */
  railPitch?: [number, number];
  /** How many of partNumber one placed piece uses (the drop bend is two curves). Defaults to 1. */
  partCount?: number;
  /**
   * LEGO parts for export when the piece isn't a single part in the usual position: each is an
   * LDraw transform (rows of r, then t) relative to the entry joint, with +X forward and -Y up.
   */
  subParts?: { part: string; r: number[]; t: Vec3 }[];
}

interface LDrawFrame {
  pos: Vec3;
  fwd: Vec3;
  /** Track 'up' in LDraw coordinates. Defaults to LDraw up (-Y). Only loop pieces need it. */
  up?: Vec3;
}

const LDRAW_UP: Vec3 = [0, -1, 0];
const UP: Vec3 = [0, 1, 0];

const line = (from: Vec3, to: Vec3) => (u: number): PathPoint => ({
  p: [from[0] + (to[0] - from[0]) * u, from[1] + (to[1] - from[1]) * u, from[2] + (to[2] - from[2]) * u],
  up: UP,
});

/**
 * Profile along X with a height function of t in [0, 1]. The rail runs straight through the
 * joints, so the profile spans the full piece length; slopes at each end match the neighbour.
 */
function profile(totalX: number, heightAt: (t: number) => number) {
  return (u: number): PathPoint => ({ p: [u * totalX, heightAt(u), 0], up: UP });
}

// Cubic Hermite basis.
const h01 = (t: number) => -2 * t ** 3 + 3 * t ** 2;
const h10 = (t: number) => t ** 3 - 2 * t ** 2 + t;
const h11 = (t: number) => t ** 3 - t ** 2;

/** Gradient of the steep straight 26561, measured from its sleeper positions in LDraw: about 42°. */
export const STEEP_GRADIENT = 0.9;
/** Pitch label for a steep (descending) rail end. */
export const STEEP_PITCH = -42;

const RADIUS = 240; // 12 studs to the centreline.

/** Quarter-circle left turn from the origin heading +X, ending at (R, 0, -R) heading -Z. */
function arc(rise: (s: number) => number) {
  return (u: number): PathPoint => {
    const a = (u * Math.PI) / 2;
    return { p: [RADIUS * Math.sin(a), rise(u), -RADIUS + RADIUS * Math.cos(a)], up: UP };
  };
}

// Quarter loop 80564, measured from a Studio model of 10303 (Studio's own part, bl_80564): its two
// ends were solved from the neighbouring pieces with zero residual. One end is level, the other
// vertical; between them the track moves 287 LDU forward, 231.6 LDU up and 2 studs sideways.
// A loop alternates the piece's two orientations: level-to-vertical, then vertical-to-level over the top.
const LOOP_LDRAW = {
  entry: { pos: [-20.2, -8, -122] as Vec3, fwd: [0, 0, 1] as Vec3, up: [0, -1, 0] as Vec3 },
  exit: { pos: [19.8, -239.6, 165] as Vec3, fwd: [0, -1, 0] as Vec3, up: [0, 0, -1] as Vec3 },
};
const LOOP_EXIT_LOCAL = compose(
  invert(frameFrom(fromLDraw(LOOP_LDRAW.entry.pos), fromLDraw(LOOP_LDRAW.entry.fwd), fromLDraw(LOOP_LDRAW.entry.up))),
  frameFrom(fromLDraw(LOOP_LDRAW.exit.pos), fromLDraw(LOOP_LDRAW.exit.fwd), fromLDraw(LOOP_LDRAW.exit.up)),
).t;

export const ELEVATOR_DEFAULT_BRICKS = 40;
/** How far the elevator carries the train forwards, in studs (roll on, roll off): long enough for a
 * whole three-car train to sit on the carriage, as in 10303. */
export const ELEVATOR_DEFAULT_REACH = 20;

function elevatorLength(reach: number, h: number): number {
  return reach + h;
}

/**
 * The 10303 lift is a carriage: a level stretch of track the train rolls onto and stops at the end
 * of, which then rises with the train on it until it lines up with the track at the top. As a path
 * that's the roll-on along the carriage, then straight up (the carriage rising). The viewport keeps
 * the whole train on the carriage while it rises; see Train in Viewport.tsx.
 */
function elevatorPath(u: number, reach: number, h: number): PathPoint {
  const d = u * (reach + h);
  if (d <= reach) return { p: [d, 0, 0], up: UP };
  return { p: [reach, d - reach, 0], up: [-1, 0, 0] };
}

/** Virtual vertical lift like the 10303 elevator tower. Height and reach are set per placed piece. */
export function elevatorDef(bricks: number, reachStuds = ELEVATOR_DEFAULT_REACH): PieceDef {
  const h = bricks * 24;
  const reach = reachStuds * 20;
  return {
    id: 'elevator',
    partNumber: null,
    name: `Elevator lift (${Number(bricks.toFixed(2))} bricks)`,
    label: 'Elevator',
    ldraw: null,
    exitOverride: { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [reach, h, 0] },
    path: (u) => elevatorPath(u, reach, h),
    approxLength: elevatorLength(reach, h),
    estimated: false,
    forwardLabel: '',
    reversedLabel: '',
    liftCapable: false,
    virtual: true,
  };
}

// The 10303 joins a ramp's steep end to a second ramp turned on its side: the two connector blocks
// meet at right angles and the rail folds through 90° minus twice the ramp angle (about 6°).
// Measured from the Studio model, where all three folds have exactly this offset.
const FOLD_LDRAW = {
  entry: { pos: [-10, 0, 0] as Vec3, fwd: [-1, 0, 0] as Vec3 },
  exit: { pos: [-42, -32, 0] as Vec3, fwd: [0, -1, 0] as Vec3, up: [1, 0, 0] as Vec3 },
};
const FOLD_ANGLE = Math.atan(STEEP_GRADIENT);

// Two 25061 curves stood on edge, back to back, turn level track into a vertical drop (the top of
// the 10303 drop). Measured from the Studio model: 255.8 LDU forward and 255.1 down, joint to joint.
const DROP = { f: 255.8, d: 255.1 };


export const PIECES: Record<PieceId, PieceDef> = {
  straight16: {
    id: 'straight16',
    partNumber: '25059',
    name: 'Straight 16L',
    label: 'Straight 16',
    ldraw: { entry: { pos: [-160, 0, 0], fwd: [1, 0, 0] }, exit: { pos: [160, 0, 0], fwd: [1, 0, 0] } },
    path: line([0, 0, 0], [320, 0, 0]),
    approxLength: 320,
    estimated: false,
    forwardLabel: '',
    reversedLabel: '',
    liftCapable: false,
    wheelCapable: true,
    launchCapable: true,
  },
  straight8: {
    id: 'straight8',
    partNumber: '26022',
    name: 'Straight 8L',
    label: 'Straight 8',
    ldraw: { entry: { pos: [-80, 0, 0], fwd: [1, 0, 0] }, exit: { pos: [80, 0, 0], fwd: [1, 0, 0] } },
    path: line([0, 0, 0], [160, 0, 0]),
    approxLength: 160,
    estimated: false,
    forwardLabel: '',
    reversedLabel: '',
    liftCapable: false,
    wheelCapable: true,
    launchCapable: true,
  },
  straight4: {
    id: 'straight4',
    partNumber: '80562',
    name: 'Straight 4L',
    label: 'Straight 4',
    ldraw: { entry: { pos: [-40, 0, 0], fwd: [1, 0, 0] }, exit: { pos: [40, 0, 0], fwd: [1, 0, 0] } },
    path: line([0, 0, 0], [80, 0, 0]),
    approxLength: 80,
    estimated: false,
    forwardLabel: '',
    reversedLabel: '',
    liftCapable: false,
    wheelCapable: true,
  },
  curve90: {
    id: 'curve90',
    partNumber: '25061',
    name: 'Curve 90°, radius 12',
    label: 'Curve',
    ldraw: { entry: { pos: [240, 0, 0], fwd: [0, 0, 1] }, exit: { pos: [0, 0, 240], fwd: [-1, 0, 0] } },
    path: arc(() => 0),
    approxLength: (Math.PI / 2) * RADIUS,
    estimated: false,
    forwardLabel: 'left',
    reversedLabel: 'right',
    liftCapable: false,
    // 10261 uses driven wheels to push the train round the curve at the top of its lift.
    wheelCapable: true,
  },
  curveRise: {
    id: 'curveRise',
    partNumber: '80566',
    name: 'Curve 90°, radius 12, rising 3 bricks',
    label: 'Rising curve',
    ldraw: { entry: { pos: [240, 72, 0], fwd: [0, 0, 1] }, exit: { pos: [0, 0, 240], fwd: [-1, 0, 0] } },
    // Height profile fitted to the sleeper positions in the LDraw file: mostly linear with eased ends.
    path: arc((u) => 72 * (0.35 * u + 0.65 * smoothstep(u))),
    approxLength: Math.hypot((Math.PI / 2) * RADIUS, 72),
    estimated: false,
    forwardLabel: 'climb left',
    reversedLabel: 'drop right',
    liftCapable: false,
  },
  rampSmall: {
    id: 'rampSmall',
    partNumber: '34738',
    name: 'Ramp small, S-shape, 3 bricks',
    label: 'Small ramp',
    ldraw: { entry: { pos: [-10, 0, 0], fwd: [1, 0, 0] }, exit: { pos: [310, 72, 0], fwd: [1, 0, 0] } },
    path: profile(320, (t) => (-72 * (1 - Math.cos(Math.PI * t))) / 2),
    approxLength: 330,
    estimated: false,
    forwardLabel: 'down',
    reversedLabel: 'up',
    liftCapable: true,
  },
  rampLargeUpper: {
    id: 'rampLargeUpper',
    partNumber: '26560',
    name: 'Ramp large, upper part, 6 bricks',
    label: 'Ramp top',
    ldraw: { entry: { pos: [-10, 0, 0], fwd: [1, 0, 0] }, exit: { pos: [310, 144, 0], fwd: [1, 0, 0] } },
    // Level at the entry, steep at the exit.
    path: profile(320, (t) => h01(t) * -144 + h11(t) * 320 * -STEEP_GRADIENT),
    approxLength: 360,
    estimated: false,
    railPitch: [0, STEEP_PITCH],
    forwardLabel: 'crest, then down',
    reversedLabel: 'up to crest',
    liftCapable: true,
  },
  rampLargeLower: {
    id: 'rampLargeLower',
    partNumber: '26559',
    name: 'Ramp large, lower part, 6 bricks',
    label: 'Ramp base',
    ldraw: { entry: { pos: [-10, 0, 0], fwd: [1, 0, 0] }, exit: { pos: [310, 144, 0], fwd: [1, 0, 0] } },
    // Steep at the entry, level at the exit.
    path: profile(320, (t) => h10(t) * 320 * -STEEP_GRADIENT + h01(t) * -144),
    approxLength: 360,
    estimated: false,
    railPitch: [STEEP_PITCH, 0],
    forwardLabel: 'down to level',
    reversedLabel: 'level, then up',
    liftCapable: true,
  },
  steep: {
    id: 'steep',
    partNumber: '26561',
    name: 'Ramp straight 4 x 8 x 6 (steep)',
    label: 'Steep',
    ldraw: { entry: { pos: [-10, 0, 0], fwd: [1, 0, 0] }, exit: { pos: [150, 144, 0], fwd: [1, 0, 0] } },
    path: line([0, 0, 0], [160, -144, 0]),
    approxLength: Math.hypot(160, 144),
    railPitch: [STEEP_PITCH, STEEP_PITCH],
    estimated: false,
    forwardLabel: 'down',
    reversedLabel: 'up',
    liftCapable: true,
  },
  loopQuarter: {
    id: 'loopQuarter',
    partNumber: '80564',
    name: 'Loop quarter 4 x 12 x 10',
    label: 'Loop ¼',
    ldraw: LOOP_LDRAW,
    // An elliptical quarter: forward a, up b, with the 2-stud sideways shift eased in.
    path: (u) => {
      const [a, b, side] = LOOP_EXIT_LOCAL;
      const t = (u * Math.PI) / 2;
      const tx = a * Math.cos(t);
      const ty = b * Math.sin(t);
      const n = Math.hypot(tx, ty) || 1;
      return { p: [a * Math.sin(t), b * (1 - Math.cos(t)), side * smoothstep(u)], up: [-ty / n, tx / n, 0] };
    },
    approxLength: (Math.PI / 2) * 260,
    estimated: false,
    forwardLabel: 'level to vertical',
    reversedLabel: 'vertical to level',
    liftCapable: false,
  },
  fold: {
    id: 'fold',
    partNumber: null,
    name: 'Fold onto a ramp on its side',
    label: 'Fold',
    ldraw: FOLD_LDRAW,
    // Rail climbs at the ramp angle, leaves at 90° minus it; the joint frame turns through 90°.
    path: (u) => {
      const L = 45;
      const t0: Vec3 = [Math.cos(FOLD_ANGLE) * L, Math.sin(FOLD_ANGLE) * L, 0];
      const t1: Vec3 = [Math.sin(FOLD_ANGLE) * L, Math.cos(FOLD_ANGLE) * L, 0];
      const e: Vec3 = [32, 32, 0];
      const p: Vec3 = [0, 1, 2].map((k) => h10(u) * t0[k] + h01(u) * e[k] + h11(u) * t1[k]) as Vec3;
      const a = (u * Math.PI) / 2;
      return { p, up: [-Math.sin(a), Math.cos(a), 0] };
    },
    approxLength: 46,
    estimated: false,
    railPitch: [-STEEP_PITCH, STEEP_PITCH],
    forwardLabel: '',
    reversedLabel: '',
    liftCapable: false,
    virtual: true,
  },
  dropBend: {
    id: 'dropBend',
    partNumber: '25061',
    partCount: 2,
    name: 'Drop bend (two curves on edge)',
    label: 'Drop bend',
    ldraw: null,
    exitOverride: { r: [0, 1, 0, -1, 0, 0, 0, 0, 1], t: [DROP.f, -DROP.d, 0] },
    // The rail follows a (nearly circular) quarter ellipse; the joint line sits 14 LDU below it.
    path: (u) => {
      const a = (u * Math.PI) / 2;
      const up: Vec3 = [Math.sin(a), Math.cos(a), 0];
      const rail: Vec3 = [(DROP.f + 14) * Math.sin(a), 14 - (DROP.d + 14) * (1 - Math.cos(a)), 0];
      return { p: [rail[0] - 14 * up[0], rail[1] - 14 * up[1], 0], up };
    },
    approxLength: (Math.PI / 2) * (DROP.f + 14),
    estimated: false,
    forwardLabel: 'level to vertical drop',
    reversedLabel: 'vertical climb to level',
    liftCapable: false,
    subParts: [
      { part: '25061', r: [0, 0, 1, -1, 0, 0, 0, -1, 0], t: [-0.2, 255.1, 15.8] },
      { part: '25061', r: [1, 0, 0, 0, 0, -1, 0, 1, 0], t: [-0.2, 255.1, -16.2] },
    ],
  },
  elevator: elevatorDef(ELEVATOR_DEFAULT_BRICKS),
};

export const PIECE_ORDER: PieceId[] = [
  'straight16',
  'straight8',
  'straight4',
  'curve90',
  'curveRise',
  'rampSmall',
  'rampLargeUpper',
  'steep',
  'rampLargeLower',
  'loopQuarter',
  'fold',
  'dropBend',
  'elevator',
];

const ldrawFrame = (f: LDrawFrame): Transform => frameFrom(fromLDraw(f.pos), fromLDraw(f.fwd), fromLDraw(f.up ?? LDRAW_UP));

/** Transform from the piece's local entry frame to the LDraw part origin (app axes). Null for virtual/estimated parts. */
export function partOriginInLocal(def: PieceDef): Transform | null {
  if (!def.ldraw) return null;
  return invert(ldrawFrame(def.ldraw.entry));
}

/** Exit frame relative to entry frame for the piece used forwards. */
export function forwardExit(def: PieceDef): Transform {
  if (def.exitOverride) return def.exitOverride;
  if (!def.ldraw) throw new Error(`Piece ${def.id} has no geometry`);
  return compose(invert(ldrawFrame(def.ldraw.entry)), ldrawFrame(def.ldraw.exit));
}

const TURN = rotY(Math.PI);

export interface Variant {
  def: PieceDef;
  reversed: boolean;
  /** Exit frame relative to entry frame. */
  exit: Transform;
  /** Transform from forward-local coordinates to this variant's local coordinates. */
  fromForward: Transform;
  /** Centreline samples in variant-local coordinates, entry to exit. */
  samples: PathPoint[];
  /** Centreline length in LDU (sum of sample segments). */
  length: number;
  /** Rail pitch at the entry and exit in the direction of travel (see PieceDef.railPitch). */
  pitch: [number, number];
}

const variantCache = new Map<string, Variant>();

/** A rail correction at a fraction along the piece, from its per-sample table. */
function railFixAt(table: number[], u: number): number {
  const x = u * (table.length - 1);
  const k = Math.min(table.length - 2, Math.floor(x));
  return table[k] + (table[k + 1] - table[k]) * (x - k);
}

/** Sample spacing along a piece, in LDU. */
export const SAMPLE_SPACING = 8;

/**
 * Using a piece in reverse means entering at its exit connector facing backwards.
 * New entry frame = X·R(180°), new exit frame = R(180°), so relative exit = R⁻¹·X⁻¹·R.
 */
export function getVariant(id: PieceId, reversed: boolean, elevatorBricks?: number, elevatorReach?: number): Variant {
  const bricks = id === 'elevator' ? (elevatorBricks ?? ELEVATOR_DEFAULT_BRICKS) : 0;
  const reach = id === 'elevator' ? (elevatorReach ?? ELEVATOR_DEFAULT_REACH) : 0;
  const key = `${id}:${reversed ? 1 : 0}:${bricks}:${reach}`;
  const cached = variantCache.get(key);
  if (cached) return cached;
  const def = id === 'elevator' ? elevatorDef(bricks, reach) : PIECES[id];
  const fwdExit = forwardExit(def);
  const n = Math.max(4, Math.ceil(def.approxLength / SAMPLE_SPACING));
  const raw: PathPoint[] = [];
  const fix = RAIL_FIX[id];
  for (let i = 0; i <= n; i++) {
    const pt = def.path(i / n);
    // Follow the real rails where they stand off the joint-to-joint path (slopes, loops).
    const d = fix ? railFixAt(fix, i / n) : 0;
    raw.push(d ? { p: [pt.p[0] + pt.up[0] * d, pt.p[1] + pt.up[1] * d, pt.p[2] + pt.up[2] * d], up: pt.up } : pt);
  }

  let exit = fwdExit;
  let fromForward: Transform = { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] };
  let samples = raw;
  if (reversed) {
    // New local = (X·R)⁻¹ applied to forward-local points.
    fromForward = invert(compose(fwdExit, TURN));
    exit = compose(fromForward, TURN);
    samples = raw
      .slice()
      .reverse()
      .map((pt) => ({ p: applyPoint(fromForward, pt.p), up: normalize(applyDir(fromForward, pt.up)) }));
  }
  let len = 0;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1].p;
    const b = samples[i].p;
    len += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  const fp = def.railPitch ?? [0, 0];
  // Travelling the other way swaps the ends and turns a descent into a climb.
  const pitch: [number, number] = reversed ? [-fp[1], -fp[0]] : [fp[0], fp[1]];
  const v: Variant = { def, reversed, exit, fromForward, samples, length: len, pitch };
  variantCache.set(key, v);
  return v;
}

/** Variants offered in the palette and the closure search (skips reversals that are identical). */
export function allVariants(includeVirtual = false): Variant[] {
  const out: Variant[] = [];
  for (const id of PIECE_ORDER) {
    const def = PIECES[id];
    if (def.virtual && !includeVirtual) continue;
    out.push(getVariant(id, false));
    if (def.reversedLabel) out.push(getVariant(id, true));
  }
  return out;
}

export function variantLabel(v: Variant): string {
  const dir = v.reversed ? v.def.reversedLabel : v.def.forwardLabel;
  return dir ? `${v.def.label} (${dir})` : v.def.label;
}
