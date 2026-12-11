import { getVariant, type PieceId } from '../engine/pieces';

interface Props {
  piece: PieceId;
  reversed: boolean;
  size?: number;
}

/**
 * Draws a piece from its own geometry: a top view for curves, a side view for everything else,
 * so the icon can never disagree with the piece.
 */
export function PieceIcon({ piece, reversed, size = 40 }: Props) {
  const v = getVariant(piece, reversed, piece === 'elevator' ? 12 : undefined);
  const turns = piece === 'curve90' || piece === 'curveRise';
  // Side view: x along, y up (flip for SVG). Top view: x along, z sideways.
  const pts = v.samples.map((s) => (turns ? [s.p[0], s.p[2]] : [s.p[0], -s.p[1]]));
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const span = Math.max(maxX - minX, maxY - minY, 1);
  const pad = 4;
  const w = size;
  const h = size * 0.75;
  const k = (Math.min(w, h) - pad * 2) / span;
  const ox = (w - (maxX - minX) * k) / 2;
  const oy = (h - (maxY - minY) * k) / 2;
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${(ox + (p[0] - minX) * k).toFixed(1)} ${(oy + (p[1] - minY) * k).toFixed(1)}`).join('');
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" className="piece-icon">
      {!turns && <line x1={2} x2={w - 2} y1={h - 2} y2={h - 2} className="piece-icon-ground" />}
      <path d={d} className="piece-icon-rail" />
      <circle cx={ox + (pts[0][0] - minX) * k} cy={oy + (pts[0][1] - minY) * k} r={2.2} className="piece-icon-start" />
    </svg>
  );
}
