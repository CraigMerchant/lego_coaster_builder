import { useMemo, useState } from 'react';
import type { SimResult } from '../engine/sim';

interface Props {
  result: SimResult;
  onPickPiece: (index: number) => void;
}

const W = 320;
const H = 132;
const PAD = { l: 30, r: 8, t: 10, b: 20 };

/** Height profile (shaded) with the train's speed drawn over it. */
export function SpeedGraph({ result, onPickPiece }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const { samples, speeds } = result;
  const geo = useMemo(() => {
    if (samples.length < 2) return null;
    const total = samples[samples.length - 1].s;
    const yMin = Math.min(...samples.map((s) => s.y));
    const yMax = Math.max(...samples.map((s) => s.y));
    const vMax = Math.max(0.5, ...speeds);
    const iw = W - PAD.l - PAD.r;
    const ih = H - PAD.t - PAD.b;
    const X = (s: number) => PAD.l + (s / total) * iw;
    const Yh = (y: number) => PAD.t + ih - ((y - yMin) / Math.max(0.01, yMax - yMin)) * ih;
    const Yv = (v: number) => PAD.t + ih - (v / vMax) * ih;
    const height = `M${X(0)} ${PAD.t + ih}` + samples.map((s) => `L${X(s.s).toFixed(1)} ${Yh(s.y).toFixed(1)}`).join('') + `L${X(total)} ${PAD.t + ih}Z`;
    let speed = '';
    let drawing = false;
    samples.forEach((s, i) => {
      if (i > 0 && speeds[i] <= 0 && !drawing) return;
      speed += `${drawing ? 'L' : 'M'}${X(s.s).toFixed(1)} ${Yv(speeds[i]).toFixed(1)}`;
      drawing = speeds[i] > 0;
    });
    const bands = (key: 'lift' | 'wheels' | 'launch') => {
      const out: { x0: number; x1: number }[] = [];
      samples.forEach((s, i) => {
        if (!s[key]) return;
        const last = out[out.length - 1];
        const x = X(s.s);
        if (last && i > 0 && samples[i - 1][key]) last.x1 = x;
        else out.push({ x0: x, x1: x });
      });
      return out;
    };
    const lifts = bands('lift');
    const wheels = bands('wheels');
    const launches = bands('launch');
    const ticks = [0, vMax / 2, vMax].map((v) => ({ v, y: Yv(v) }));
    return { total, X, height, speed, lifts, wheels, launches, ticks, iw, ih };
  }, [samples, speeds]);

  if (!geo) return null;
  const stallX = result.stallAt !== null ? geo.X(result.stallAt) : null;
  const hoverIdx = hover;

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * W;
    const s = ((x - PAD.l) / geo.iw) * geo.total;
    let best = 0;
    for (let i = 0; i < samples.length; i++) if (Math.abs(samples[i].s - s) < Math.abs(samples[best].s - s)) best = i;
    setHover(best);
  };

  return (
    <figure className="speed-graph">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Train speed and track height along the circuit"
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
        onClick={() => hoverIdx !== null && onPickPiece(samples[hoverIdx].piece)}
      >
        <defs>
          <pattern id="sg-stripes" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="2" height="4" fill="rgba(28, 43, 63, 0.14)" />
          </pattern>
        </defs>
        {geo.lifts.map((l, i) => (
          <rect key={i} x={l.x0} y={PAD.t} width={Math.max(1, l.x1 - l.x0)} height={geo.ih} className="sg-lift" />
        ))}
        {geo.wheels.map((l, i) => (
          <rect key={`w${i}`} x={l.x0} y={PAD.t} width={Math.max(1, l.x1 - l.x0)} height={geo.ih} className="sg-wheels" />
        ))}
        {geo.launches.map((l, i) => (
          <rect key={`a${i}`} x={l.x0} y={PAD.t} width={Math.max(1, l.x1 - l.x0)} height={geo.ih} className="sg-launch" />
        ))}
        <path d={geo.height} className="sg-height" />
        {geo.ticks.map((t) => (
          <g key={t.v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={t.y} y2={t.y} className="sg-grid" />
            <text x={PAD.l - 4} y={t.y + 3} className="sg-tick" textAnchor="end">
              {t.v.toFixed(1)}
            </text>
          </g>
        ))}
        <path d={geo.speed} className="sg-speed" />
        {stallX !== null && <line x1={stallX} x2={stallX} y1={PAD.t} y2={PAD.t + geo.ih} className="sg-stall" />}
        {hoverIdx !== null && (
          <line x1={geo.X(samples[hoverIdx].s)} x2={geo.X(samples[hoverIdx].s)} y1={PAD.t} y2={PAD.t + geo.ih} className="sg-hover" />
        )}
        <text x={PAD.l} y={H - 5} className="sg-tick">
          0 m
        </text>
        <text x={W - PAD.r} y={H - 5} className="sg-tick" textAnchor="end">
          {geo.total.toFixed(1)} m
        </text>
      </svg>
      <figcaption>
        {hoverIdx !== null
          ? `Piece ${samples[hoverIdx].piece + 1}: ${speeds[hoverIdx].toFixed(2)} m/s, ${(samples[hoverIdx].y * 100).toFixed(0)} cm up`
          : 'Speed in m/s over the track height. Grey columns are lifts, striped columns are drive wheels, bronze ones accelerators. Click to select that piece.'}
      </figcaption>
    </figure>
  );
}
