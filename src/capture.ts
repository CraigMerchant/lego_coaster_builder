// Frame-by-frame clock for recording the landing page's hero video (scripts/make_hero_video.py).
// Only active when the editor is opened with ?capture: the recorder then sets
// window.__capture = { step, dt } and bumps `step` once per frame it wants drawn. Everything that
// moves advances by exactly `dt` once per step, however long a frame takes to render.

import { useRef } from 'react';

interface Capture {
  step: number;
  dt: number;
}

const enabled = typeof location !== 'undefined' && new URLSearchParams(location.search).has('capture');

/** Returns a function that turns this frame's dt into the time to advance: dt itself normally, the
 * recorder's dt once per step when capturing, or null (don't move) between steps. */
export function useFrameClock() {
  const last = useRef(-1);
  return (dt: number, cap = 0.05): number | null => {
    if (!enabled) return Math.min(dt, cap);
    const c = (window as unknown as { __capture?: Capture }).__capture;
    if (!c) return null;
    if (c.step === last.current) return null;
    last.current = c.step;
    return c.dt;
  };
}

/** Lets the recorder read the lap time, to make the video loop seamlessly. */
export function reportLap(seconds: number) {
  if (enabled) (window as unknown as { __lapTime?: number }).__lapTime = seconds;
}
