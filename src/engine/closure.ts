import { type Transform, compose, IDENTITY } from './math';
import { allVariants, type Variant } from './pieces';
import { closureOf, CLOSE_ANGLE_TOLERANCE_DEG, CLOSE_POSITION_TOLERANCE, type PlacedPiece } from './layout';

export interface ClosureSuggestion {
  pieces: PlacedPiece[];
  gap: number;
  angleError: number;
}

/**
 * Searches sequences of up to `maxPieces` pieces that would join `end` back to `start`.
 * Loop pieces are excluded (they only make sense in fours). Results are sorted by
 * piece count, then by remaining error.
 */
export function suggestClosures(
  start: Transform,
  end: Transform,
  maxPieces = 3,
  limit = 6,
  /** Rail pitch at the open end and at the station, so suggestions join smoothly at both ends. */
  pitches: { end: number; start: number } = { end: 0, start: 0 },
): ClosureSuggestion[] {
  const variants = allVariants(false).filter((v) => v.def.id !== 'loopQuarter' && v.def.id !== 'fold' && v.def.id !== 'dropBend');
  const results: ClosureSuggestion[] = [];
  const seen = new Set<string>();

  const visit = (frame: Transform, seq: Variant[], pitch: number) => {
    if (seq.length > 0) {
      const c = closureOf(start, frame, 2);
      if (c.gap <= CLOSE_POSITION_TOLERANCE && c.angleError <= CLOSE_ANGLE_TOLERANCE_DEG && pitch === pitches.start) {
        // Treat permutations with the same pieces as the same suggestion.
        const key = seq
          .map((v) => `${v.def.id}${v.reversed ? 'r' : ''}`)
          .sort()
          .join(',');
        if (!seen.has(key)) {
          seen.add(key);
          results.push({
            pieces: seq.map((v) => ({ piece: v.def.id, reversed: v.reversed })),
            gap: c.gap,
            angleError: c.angleError,
          });
        }
        return;
      }
    }
    if (seq.length >= maxPieces) return;
    // Prune: each piece moves at most ~400 LDU, so skip branches that can't reach.
    const remaining = maxPieces - seq.length;
    const dx = start.t[0] - frame.t[0];
    const dy = start.t[1] - frame.t[1];
    const dz = start.t[2] - frame.t[2];
    if (Math.hypot(dx, dy, dz) > remaining * 520) return;
    for (const v of variants) if (v.pitch[0] === pitch) visit(compose(frame, v.exit), [...seq, v], v.pitch[1]);
  };
  visit(end, [], pitches.end);
  results.sort((a, b) => a.pieces.length - b.pieces.length || a.gap - b.gap);
  return results.slice(0, limit);
}

export { IDENTITY };
