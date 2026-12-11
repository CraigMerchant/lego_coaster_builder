// Supports as in the official sets: where two pieces meet on level track, the end blocks sit on a
// 2x2 plate (3022) on a column of 2x2 round bricks (3941), and a 2x2 tile (3068b) covers the studs.
// Round 2x2 plates (4032) make up heights that aren't whole bricks, as in the Studio models of the
// sets. Where a column would come down on lower track, it becomes a bridge: a 2x10 plate under the
// joint, on two columns standing either side of the lower track.
// Shared by the 3D view, the LDraw export and the parts lists.

import type { ComputedLayout } from './layout';
import { upOf, type Transform, type Vec3 } from './math';

/** A column standing on the floor, its top `top` (app coordinates, LDU). */
export interface Column {
  x: number;
  z: number;
  top: number;
  bricks: number;
  /** Round 2x2 plates under the bricks, to make up the height exactly. */
  plates: number;
}

export interface SupportColumn {
  /** The joint the support holds up (app coordinates, LDU). */
  joint: Transform;
  /** The piece starting at this joint (the last piece's index + 1 for an open end). */
  piece: number;
  /** Round bricks straight under the joint (0 when it's a bridge). */
  bricks: number;
  /** The columns: one under the joint, or two either side of the lower track for a bridge. */
  columns: Column[];
  /** A bridge: the 2x10 plate across, centred under the joint, along `dir` (unit, x-z). */
  bridge?: { dir: [number, number]; over: number };
  /** Still lands on track (no room for a bridge either). */
  blocked?: number;
}

export const SUPPORT_PARTS = {
  brick: { partNumber: '3941', name: 'Brick, round 2x2' },
  roundPlate: { partNumber: '4032', name: 'Plate, round 2x2' },
  plate: { partNumber: '3022', name: 'Plate 2x2' },
  tile: { partNumber: '3068b', name: 'Tile 2x2' },
  beam: { partNumber: '3832', name: 'Plate 2x10' },
};

/** The floor: 2 plates under the lowest track. */
export const floorOf = (computed: ComputedLayout) => (computed.pieces.length ? computed.bounds.min[1] : 0) - 16;

/** Bridge columns stand this far either side of the joint (4 studs), clear of the lower track. */
const BRIDGE_HALF = 80;

const columnTo = (x: number, z: number, top: number, floor: number): Column => {
  const h = Math.max(0, top - floor);
  const bricks = Math.floor(h / 24 + 1e-6);
  return { x, z, top, bricks, plates: Math.round((h - bricks * 24) / 8) };
};

/** The first lower piece that a column at (x, z) under height y would pass through, or null. */
function trackBelow(computed: ComputedLayout, x: number, z: number, y: number, skip: (i: number) => boolean) {
  for (const wp of computed.pieces) {
    if (skip(wp.index) || wp.variant.def.virtual) continue;
    const k = wp.points.findIndex((p) => p[1] < y - 40 && Math.hypot(p[0] - x, p[2] - z) < 56);
    if (k >= 0) return { piece: wp.index, at: k, wp };
  }
  return null;
}

let cache: WeakMap<ComputedLayout, SupportColumn[]> = new WeakMap();

export function supportColumns(computed: ComputedLayout): SupportColumn[] {
  const hit = cache.get(computed);
  if (hit) return hit;
  const joints: { j: Transform; piece: number }[] = [];
  const ps = computed.pieces;
  const n = ps.length;
  ps.forEach((wp, i) => {
    const prev = i > 0 ? ps[i - 1] : computed.closure.closed ? ps[n - 1] : null;
    if (wp.variant.def.virtual || (prev && prev.variant.def.virtual)) return;
    joints.push({ j: wp.entry, piece: i });
  });
  if (n && !computed.closure.closed && !ps[n - 1].variant.def.virtual) joints.push({ j: ps[n - 1].exit, piece: n });
  const floor = floorOf(computed);
  const out = joints
    .filter(({ j }) => upOf(j)[1] > 0.95)
    .map(({ j, piece }): SupportColumn => {
      const [x, y, z] = j.t;
      const own = (i: number) => i === piece || i === (piece - 1 + n) % n;
      const below = y - 16 - floor >= 12 ? trackBelow(computed, x, z, y, own) : null;
      if (!below) {
        const col = columnTo(x, z, y - 16, floor);
        return { joint: j, piece, bricks: col.bricks, columns: col.bricks || col.plates ? [col] : [] };
      }
      // Bridge across the lower track: columns either side of it, square to its direction there.
      const pts = below.wp.points;
      const a: Vec3 = pts[Math.max(0, below.at - 1)];
      const b: Vec3 = pts[Math.min(pts.length - 1, below.at + 1)];
      const len = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
      const across: [number, number] = [-(b[2] - a[2]) / len, (b[0] - a[0]) / len];
      const top = y - 24; // under the joint's plate and the bridge plate
      const columns = [1, -1].map((s) => columnTo(x + across[0] * BRIDGE_HALF * s, z + across[1] * BRIDGE_HALF * s, top, floor));
      const stillBlocked = columns
        .map((c) => trackBelow(computed, c.x, c.z, top + 16, own))
        .find((t) => t !== null);
      return {
        joint: j,
        piece,
        bricks: 0,
        columns,
        bridge: { dir: across, over: below.piece },
        ...(stillBlocked ? { blocked: stillBlocked.piece } : {}),
      };
    });
  cache.set(computed, out);
  return out;
}

/** Parts the supports need. */
export function supportParts(computed: ComputedLayout): { partNumber: string; name: string; quantity: number }[] {
  const sups = supportColumns(computed);
  if (!sups.length) return [];
  const cols = sups.flatMap((s) => s.columns);
  const bricks = cols.reduce((a, c) => a + c.bricks, 0);
  const plates = cols.reduce((a, c) => a + c.plates, 0);
  const bridges = sups.filter((s) => s.bridge).length;
  return [
    ...(bricks ? [{ ...SUPPORT_PARTS.brick, quantity: bricks }] : []),
    ...(plates ? [{ ...SUPPORT_PARTS.roundPlate, quantity: plates }] : []),
    { ...SUPPORT_PARTS.plate, quantity: sups.length },
    { ...SUPPORT_PARTS.tile, quantity: sups.length },
    ...(bridges ? [{ ...SUPPORT_PARTS.beam, quantity: bridges }] : []),
  ];
}

export interface SupportClash {
  /** The support's joint: the start of this piece. */
  piece: number;
  /** The lower piece it stands over. */
  through: number;
  /** Built as a bridge over it (false: there wasn't room either side, so it needs a hand-built fix). */
  bridged: boolean;
}

/** Supports over lower track: bridged automatically where there's room, or still in the way. */
export function supportClashes(computed: ComputedLayout): SupportClash[] {
  return supportColumns(computed)
    .filter((s) => s.bridge)
    .map((s) => ({ piece: s.piece, through: s.bridge!.over, bridged: s.blocked === undefined }));
}

/** For tests: forget cached supports. */
export function resetSupportCache() {
  cache = new WeakMap();
}
