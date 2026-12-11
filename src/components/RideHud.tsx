import { useEffect, useRef } from "react";
import { useEditor } from "../store";
import { FULL_SIZE_SCALE, fullSizeSpeed } from "../engine/sim";

/** Written by the train every frame, read by the HUD (kept out of React state on purpose). */
export const rideStats = {
  active: false,
  /** m/s, model scale */
  speed: 0,
  /** Felt force along the rider's up, in g (1 = sitting still). */
  gVertical: 1,
  /** Sideways, in g; positive pushes the rider to the right. */
  gLateral: 0,
  /** Metres above the station. */
  height: 0,
};

/** Slow blue through yellow to fast red. */
export function speedColour(v: number, max: number): string {
  const t = max > 0 ? Math.max(0, Math.min(1, v / max)) : 0;
  const stops: [number, number, number][] = [
    [40, 90, 200],
    [60, 170, 160],
    [245, 200, 40],
    [215, 40, 30],
  ];
  const x = t * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const u = x - i;
  const c = stops[i].map((a, k) => Math.round(a + (stops[i + 1][k] - a) * u));
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}

/** Track colours key: slow to fast, or light to heavy forces. */
export function ColourLegend({ mode, max }: { mode: "speed" | "g"; max: number }) {
  return (
    <div className="speed-legend" aria-label={mode === "speed" ? "Speed colours" : "Force colours"}>
      <span>{mode === "speed" ? "Slow" : "0 g"}</span>
      <span
        className="bar"
        style={{
          background: `linear-gradient(90deg, ${[0, 0.33, 0.66, 1].map((t) => speedColour(t, 1)).join(", ")})`,
        }}
      />
      <span>{mode === "speed" ? `${(max * 3.6).toFixed(1)} km/h` : `${max.toFixed(1)} g`}</span>
    </div>
  );
}

/** Speed and forces while riding along in the front car. */
export function RideHud() {
  const rideAlong = useEditor((s) => s.rideAlong);
  const rideView = useEditor((s) => s.rideView);
  const setRideView = useEditor((s) => s.setRideView);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!rideAlong) return;
    let raf = 0;
    const tick = () => {
      const el = ref.current;
      if (el) {
        const set = (k: string, v: string) => {
          const n = el.querySelector<HTMLElement>(`[data-k="${k}"]`);
          if (n) n.textContent = v;
        };
        set("speed", (rideStats.speed * 3.6).toFixed(1));
        set("full", Math.round(fullSizeSpeed(rideStats.speed) * 3.6).toString());
        set("gv", rideStats.gVertical.toFixed(1));
        set("gl", Math.abs(rideStats.gLateral).toFixed(1));
        set("h", Math.max(0, rideStats.height * 100).toFixed(0));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [rideAlong]);
  if (!rideAlong) return null;
  return (
    <div className="ride-hud" ref={ref} aria-live="off">
      <div>
        <strong data-k="speed">0</strong>
        <span>km/h</span>
      </div>
      <div title={`If the ride were built at full size: LEGO figures are about 1:${FULL_SIZE_SCALE}, and a gravity ride's speed grows with the square root of its size`}>
        <strong data-k="full">0</strong>
        <span>km/h full size</span>
      </div>
      <div>
        <strong data-k="gv">1.0</strong>
        <span>g down</span>
      </div>
      <div>
        <strong data-k="gl">0.0</strong>
        <span>g sideways</span>
      </div>
      <div>
        <strong data-k="h">0</strong>
        <span>cm up</span>
      </div>
      <div className="ride-views" role="group" aria-label="View">
        <button aria-pressed={rideView === "front"} onClick={() => setRideView("front")}>
          Front seat
        </button>
        <button
          aria-pressed={rideView === "facing"}
          onClick={() => setRideView("facing")}
          title="From just in front of the train, looking back at the riders"
        >
          Head-on
        </button>
        <button aria-pressed={rideView === "chase"} onClick={() => setRideView("chase")}>
          Follow
        </button>
        <button
          aria-pressed={rideView === "orbit"}
          onClick={() => setRideView("orbit")}
          title="Follows the train from a distance; drag to look around it, scroll to zoom"
        >
          Third person
        </button>
      </div>
    </div>
  );
}
