import {
  type Transform,
  type Vec3,
  IDENTITY,
  angleBetween,
  applyDir,
  applyPoint,
  compose,
  forwardOf,
  invert,
  length,
  sub,
  upOf,
  rotZ,
  LDU_PER_PLATE,
  LDU_PER_STUD,
} from './math';
import type { TrackStyle } from './style';
import { type PieceId, getVariant, type Variant, PIECES } from './pieces';

export interface PlacedPiece {
  piece: PieceId;
  reversed: boolean;
  /** Chain lift on this piece (climbing pieces). */
  lift?: boolean;
  /** Drive wheels beside this piece that push the train at wheel speed (level pieces). */
  wheels?: boolean;
  /** An accelerator on this piece: a tyre either side squeezes the car and fires it out at launch
   * speed (straight 8 and straight 16). */
  launch?: boolean;
  /** Colour id for rendering and export (LDraw colour code). */
  color?: number;
  /** Elevator height in bricks (elevator only). */
  height?: number;
  /** How far the elevator carries the train forwards, in studs (elevator only). */
  reach?: number;
  /**
   * Tilt in degrees at this piece's entry joint, nose up positive, carried on by the pieces after
   * it. The 10303 station leans about 3° so the train rolls into the tower; the tower levels it again.
   */
  tilt?: number;
}

export interface Layout {
  name: string;
  pieces: PlacedPiece[];
  /** Which set the layout looks like (track, column and car colours). Defaults to 10303. */
  style?: TrackStyle;
}

export interface WorldPiece {
  index: number;
  placed: PlacedPiece;
  variant: Variant;
  /** Entry frame in world coordinates. */
  entry: Transform;
  /** Exit frame in world coordinates. */
  exit: Transform;
  /** Centreline samples in world coordinates. */
  points: Vec3[];
  ups: Vec3[];
}

export interface BadJoint {
  /** Index of the piece whose entry doesn't match the previous piece's exit. */
  index: number;
  previous: number;
}

export interface ComputedLayout {
  pieces: WorldPiece[];
  /** Joints where the rails meet at different angles (steep into level). */
  badJoints: BadJoint[];
  start: Transform;
  end: Transform;
  closure: ClosureResult;
  bounds: { min: Vec3; max: Vec3 };
  totalLength: number;
}

export interface ClosureResult {
  closed: boolean;
  /** Position gap between the last exit and the start, in LDU. */
  gap: number;
  /** Station position relative to the track end: forward, up, side (LDU). */
  gapLocal: Vec3;
  /** Heading error in degrees. */
  angleError: number;
  /** Plain-English description. */
  description: string;
}

/** A joint counts as closed within this tolerance. Real rail joints have about a plate of play. */
export const CLOSE_POSITION_TOLERANCE = 4;
export const CLOSE_ANGLE_TOLERANCE_DEG = 2;

export function computeLayout(layout: Layout, start: Transform = IDENTITY): ComputedLayout {
  const pieces: WorldPiece[] = [];
  let frame = start;
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  let totalLength = 0;
  layout.pieces.forEach((placed, index) => {
    const variant = getVariant(placed.piece, placed.reversed, placed.height, placed.reach);
    const entry = placed.tilt ? compose(frame, rotZ((placed.tilt * Math.PI) / 180)) : frame;
    const exit = compose(entry, variant.exit);
    const points = variant.samples.map((s) => applyPoint(entry, s.p));
    const ups = variant.samples.map((s) => applyDir(entry, s.up));
    for (const p of points)
      for (let k = 0; k < 3; k++) {
        if (p[k] < min[k]) min[k] = p[k];
        if (p[k] > max[k]) max[k] = p[k];
      }
    totalLength += variant.length;
    pieces.push({ index, placed, variant, entry, exit, points, ups });
    frame = exit;
  });
  bridgeFolds(pieces);
  if (!pieces.length) {
    min.splice(0, 3, 0, 0, 0);
    max.splice(0, 3, 0, 0, 0);
  }
  const closure = closureOf(start, frame, pieces.length);
  const badJoints: BadJoint[] = [];
  for (let i = 1; i < pieces.length; i++)
    if (pieces[i - 1].variant.pitch[1] !== pieces[i].variant.pitch[0]) badJoints.push({ index: i, previous: i - 1 });
  if (closure.closed && pieces.length > 1 && pieces[pieces.length - 1].variant.pitch[1] !== pieces[0].variant.pitch[0])
    badJoints.push({ index: 0, previous: pieces.length - 1 });
  return { pieces, badJoints, start, end: frame, closure, bounds: { min, max }, totalLength };
}

/**
 * A fold has no part of its own: it joins two ramps whose rails stand off the joint (see RAIL_FIX).
 * Its path is redrawn as a smooth curve from the end of one ramp's rails to the start of the next,
 * so the train's path has no jump there.
 */
function bridgeFolds(pieces: WorldPiece[]) {
  pieces.forEach((wp, i) => {
    if (wp.placed.piece !== 'fold' || i === 0 || i === pieces.length - 1) return;
    const a = pieces[i - 1];
    const b = pieces[i + 1];
    const p0 = a.points[a.points.length - 1];
    const p1 = b.points[0];
    const span = length(sub(p1, p0));
    const dir = (u: Vec3, v: Vec3) => {
      const d = sub(v, u);
      const l = length(d) || 1;
      return [(d[0] / l) * span, (d[1] / l) * span, (d[2] / l) * span] as Vec3;
    };
    const t0 = dir(a.points[a.points.length - 2], p0);
    const t1 = dir(p1, b.points[1]);
    const u0 = a.ups[a.ups.length - 1];
    const u1 = b.ups[0];
    const n = wp.points.length - 1;
    for (let k = 0; k <= n; k++) {
      const u = k / n;
      const h00 = 2 * u ** 3 - 3 * u ** 2 + 1;
      const h10 = u ** 3 - 2 * u ** 2 + u;
      const h01 = -2 * u ** 3 + 3 * u ** 2;
      const h11 = u ** 3 - u ** 2;
      wp.points[k] = [0, 1, 2].map((c) => h00 * p0[c] + h10 * t0[c] + h01 * p1[c] + h11 * t1[c]) as Vec3;
      const up: Vec3 = [0, 1, 2].map((c) => u0[c] * (1 - u) + u1[c] * u) as Vec3;
      const l = length(up) || 1;
      wp.ups[k] = [up[0] / l, up[1] / l, up[2] / l];
    }
  });
}

export function closureOf(start: Transform, end: Transform, count: number): ClosureResult {
  const delta = sub(start.t, end.t);
  const gap = length(delta);
  // Where the station is, seen from the open end of the track.
  const local = applyDir(invert(end), delta);
  const fwdErr = angleBetween(forwardOf(end), forwardOf(start));
  const upErr = angleBetween(upOf(end), upOf(start));
  const angleError = (Math.max(fwdErr, upErr) * 180) / Math.PI;
  const closed = count > 1 && gap <= CLOSE_POSITION_TOLERANCE && angleError <= CLOSE_ANGLE_TOLERANCE_DEG;
  return { closed, gap, gapLocal: local, angleError, description: describeGap(closed, local, angleError, count) };
}

function describeGap(closed: boolean, local: Vec3, angleErr: number, count: number): string {
  if (count === 0) return 'Add a piece to start.';
  if (closed) return 'Circuit closed.';
  const parts: string[] = [];
  const studs = (v: number) => `${Math.abs(v / LDU_PER_STUD).toFixed(1)} studs`;
  const plates = (v: number) => `${Math.abs(v / LDU_PER_PLATE).toFixed(1)} plates`;
  // local: [forward, up, side] in the track end's frame, pointing from the end to the station.
  if (Math.abs(local[0]) > 1) parts.push(`${studs(local[0])} ${local[0] > 0 ? 'ahead' : 'behind'}`);
  if (Math.abs(local[2]) > 1) parts.push(`${studs(local[2])} to the ${local[2] > 0 ? 'right' : 'left'}`);
  if (Math.abs(local[1]) > 1) parts.push(`${plates(local[1])} ${local[1] > 0 ? 'higher' : 'lower'}`);
  const where = parts.length ? `The station is ${parts.join(', ')}` : 'The track end is at the station';
  const turn = angleErr > CLOSE_ANGLE_TOLERANCE_DEG ? `, facing ${Math.round(angleErr)}° off` : '';
  return `Open. ${where}${turn}.`;
}

export interface Collision {
  a: number;
  b: number;
  point: Vec3;
}

/** Track centrelines closer than this horizontally collide (rail width 60 LDU plus car overhang). */
export const CLEARANCE_SIDE = 70;
/** And closer than this vertically: train plus riders is about 5 bricks. */
export const CLEARANCE_HEIGHT = 120;

/**
 * Finds pieces whose centrelines pass too close to each other. Pieces next to each other (and
 * the first and last pieces of a closed circuit) are skipped because they always touch.
 * Uses a spatial hash so long layouts stay fast.
 */
const collisionCache = new WeakMap<ComputedLayout, Collision[]>();

export function findCollisions(computed: ComputedLayout): Collision[] {
  const cached = collisionCache.get(computed);
  if (cached) return cached;
  const result = collisionsOf(computed);
  collisionCache.set(computed, result);
  return result;
}

function collisionsOf(computed: ComputedLayout): Collision[] {
  const cell = CLEARANCE_HEIGHT;
  const grid = new Map<number, { piece: number; p: Vec3 }[]>();
  // Numeric cell keys (much faster than strings); layouts stay well inside ±1000 cells.
  const keyOf = (x: number, y: number, z: number) => ((x + 1024) * 2048 + (y + 1024)) * 2048 + (z + 1024);
  const n = computed.pieces.length;
  for (const wp of computed.pieces)
    for (const p of wp.points) {
      const k = keyOf(Math.floor(p[0] / cell), Math.floor(p[1] / cell), Math.floor(p[2] / cell));
      let bucket = grid.get(k);
      if (!bucket) grid.set(k, (bucket = []));
      bucket.push({ piece: wp.index, p });
    }
  const closed = computed.closure.closed;
  const adjacent = (a: number, b: number) => {
    const d = Math.abs(a - b);
    if (d <= 1 || (closed && d === n - 1)) return true;
    // A fold is only a joint: the ramps either side of it touch.
    return d === 2 && computed.pieces[Math.min(a, b) + 1].variant.def.id === 'fold';
  };
  const found = new Map<string, Collision>();
  for (const wp of computed.pieces) {
    // Skip the ends of each piece where it meets its neighbours.
    const pts = wp.points.slice(2, -2);
    for (const p of pts) {
      const cx = Math.floor(p[0] / cell);
      const cy = Math.floor(p[1] / cell);
      const cz = Math.floor(p[2] / cell);
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++)
          for (let dz = -1; dz <= 1; dz++) {
            const bucket = grid.get(keyOf(cx + dx, cy + dy, cz + dz));
            if (!bucket) continue;
            for (const other of bucket) {
              if (other.piece <= wp.index || adjacent(other.piece, wp.index)) continue;
              const horiz = Math.hypot(other.p[0] - p[0], other.p[2] - p[2]);
              const vert = Math.abs(other.p[1] - p[1]);
              if (horiz < CLEARANCE_SIDE && vert < CLEARANCE_HEIGHT) {
                const key = `${wp.index}:${other.piece}`;
                if (!found.has(key)) found.set(key, { a: wp.index, b: other.piece, point: p });
              }
            }
          }
    }
  }
  return [...found.values()];
}

/** Count rail pieces by part number. Virtual pieces are excluded. */
export function partsCount(layout: Layout): { partNumber: string; name: string; quantity: number }[] {
  const counts = new Map<string, { partNumber: string; name: string; quantity: number }>();
  for (const p of layout.pieces) {
    const def = PIECES[p.piece];
    if (!def.partNumber) continue;
    // Pieces built from several parts (the drop bend) list the part under its own name.
    const name = def.subParts ? (Object.values(PIECES).find((d) => d.partNumber === def.partNumber && !d.subParts)?.name ?? def.name) : def.name;
    const entry = counts.get(def.partNumber) ?? { partNumber: def.partNumber, name, quantity: 0 };
    entry.quantity += def.partCount ?? 1;
    counts.set(def.partNumber, entry);
  }
  return [...counts.values()].sort((a, b) => b.quantity - a.quantity);
}

/** Rough support estimate: one column under each joint, height from the lowest point of the layout. */
export function supportEstimate(computed: ComputedLayout): { columns: number; totalBricks: number; tallestBricks: number } {
  const ground = computed.bounds.min[1];
  let total = 0;
  let tallest = 0;
  let columns = 0;
  for (const wp of computed.pieces) {
    if (wp.variant.def.virtual) continue;
    const h = (wp.entry.t[1] - ground) / 24;
    if (h > 0.5) {
      columns += 1;
      total += h;
      tallest = Math.max(tallest, h);
    }
  }
  return { columns, totalBricks: Math.round(total), tallestBricks: Math.round(tallest) };
}
