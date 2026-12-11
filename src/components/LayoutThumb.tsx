import { useMemo } from "react";
import { computeLayout, type Layout } from "../engine/layout";

/** A small top-down drawing of a layout, darker where the track is higher. */
export function LayoutThumb({ layout, size = 96 }: { layout: Layout; size?: number }) {
  const drawing = useMemo(() => {
    const c = computeLayout(layout);
    const pts = c.pieces.flatMap((wp) => wp.points.map((p) => ({ x: p[0], z: p[2], y: p[1] })));
    if (pts.length < 2) return null;
    const xs = pts.map((p) => p.x);
    const zs = pts.map((p) => p.z);
    const ys = pts.map((p) => p.y);
    const minX = Math.min(...xs);
    const minZ = Math.min(...zs);
    const span = Math.max(Math.max(...xs) - minX, Math.max(...zs) - minZ, 1);
    const lowY = Math.min(...ys);
    const highY = Math.max(...ys, lowY + 1);
    const pad = 6;
    const k = (size - 2 * pad) / span;
    const ox = pad + (size - 2 * pad - (Math.max(...xs) - minX) * k) / 2;
    const oz = pad + (size - 2 * pad - (Math.max(...zs) - minZ) * k) / 2;
    // One short segment per pair of points, shaded by height.
    const segs: { d: string; shade: number }[] = [];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      segs.push({
        d: `M${(ox + (a.x - minX) * k).toFixed(1)},${(oz + (a.z - minZ) * k).toFixed(1)}L${(ox + (b.x - minX) * k).toFixed(1)},${(oz + (b.z - minZ) * k).toFixed(1)}`,
        shade: ((a.y + b.y) / 2 - lowY) / (highY - lowY),
      });
    }
    // Draw low track first, so high track crosses over it.
    segs.sort((p, q) => p.shade - q.shade);
    return segs;
  }, [layout, size]);
  return (
    <svg className="layout-thumb" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <rect width={size} height={size} rx={6} className="layout-thumb-bg" />
      {drawing?.map((s, i) => (
        <path
          key={i}
          d={s.d}
          stroke={`hsl(36 ${70 + s.shade * 25}% ${68 - s.shade * 38}%)`}
          strokeWidth={2.2}
          strokeLinecap="round"
          fill="none"
        />
      ))}
    </svg>
  );
}
