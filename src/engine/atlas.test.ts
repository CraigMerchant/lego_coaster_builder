import { describe, expect, it } from "vitest";
import catalogJson from "../../public/atlas/catalog.json";
import {
  decodePolyline,
  importRide,
  rideCircuit,
  type AtlasCatalog,
} from "./atlas";
import { computeLayout, findCollisions } from "./layout";
import { simulate } from "./sim";

const catalog = catalogJson as AtlasCatalog;
const ride = (id: string) => catalog.rides.find((r) => r.id === id)!;

describe("ThemePark Atlas import", () => {
  it("decodes polyline6", () => {
    // A 9 m piece of The Big One's track: two points.
    const pts = decodePolyline("ul`reBbimyD@nG");
    expect(pts).toHaveLength(2);
    expect(pts[0][0]).toBeCloseTo(53.789403, 5);
    expect(pts[0][1]).toBeCloseTo(-3.054754, 5);
  });

  it("joins a ride’s lines into one circuit, dropping spurs", () => {
    const c = rideCircuit(ride("blackpool_pleasure_beach_resort/the_big_one"))!;
    let length = 0;
    for (let i = 0; i < c.pts.length; i++) {
      const a = c.pts[i];
      const b = c.pts[(i + 1) % c.pts.length];
      length += Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    // The mapped plan is about 1.57 km (the real track, with its hills, is 1.68 km).
    expect(length).toBeGreaterThan(1450);
    expect(length).toBeLessThan(1700);
  });

  // Rides with marked lifts and stations, and ones without, that should all come out buildable.
  for (const id of [
    "disneyland_park/big_thunder_mountain",
    "canadas_wonderland/behemoth",
    "alton_towers/bluey_the_ride_here_come_the_grannies",
    "blackpool_pleasure_beach_resort/the_big_one",
    "busch_gardens_williamsburg/alpengeist",
  ])
    it(`${id} closes, has no clashes and the train gets round`, () => {
      const r = importRide(ride(id))!;
      expect(r).not.toBeNull();
      const comp = computeLayout(r.layout);
      expect(comp.closure.closed, comp.closure.description).toBe(true);
      expect(findCollisions(comp)).toHaveLength(0);
      expect(simulate(comp).completed).toBe(true);
      expect(r.layout.pieces.some((p) => p.lift)).toBe(true);
    }, 30000);
});
