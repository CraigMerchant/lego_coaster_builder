import { describe, expect, it } from 'vitest';
import catalogJson from '../../public/atlas/catalog.json';
import bigOneProfile from '../../public/profiles/blackpool_pleasure_beach_resort__the_big_one.json';
import { bookmarkletCode, coasterLoggerId, heightAt, isProfile, profileFromCoasterLogger, profileFromParam, rideNameFromRecording, type HeightProfile } from './profile';
import { importRide, type AtlasCatalog } from './atlas';

// A small recording in Coaster Logger's shape: 10 s standing, a 60 m lift, a drop, then back.
function fakeRecording() {
  const ts: Record<string, number> = {};
  const z: Record<string, number> = {};
  const cum: Record<string, number> = {};
  for (let i = 0; i < 400; i++) {
    const t = i * 0.5;
    const d = Math.max(0, (t - 10) * 8);
    const h = d < 40 ? 0 : d < 200 ? ((d - 40) / 160) * 60 : d < 300 ? 60 - ((d - 200) / 100) * 60 : 0;
    ts[i] = t;
    z[i] = 3 + h;
    cum[i] = d;
  }
  return {
    results: {
      assimilated_data: { vertical_displacement: { ts, z }, distance: { cum_distance: cum } },
      transient_candidates: { transient_periods_coord: [{ start: 10, end: 150 }] },
      lifthills: { lifthills: [{ ts_from: 15, ts_to: 35, altitude_change: 60 }] },
      launches: { launches: [] },
    },
  };
}

describe('height profiles', () => {
  it('reads recording links', () => {
    expect(coasterLoggerId('https://coasterlogger.app/view/the_big_one-2023-04-15_a70f')).toBe('the_big_one-2023-04-15_a70f');
    expect(coasterLoggerId('https://coasterlogger.app/api/public/view?id=abc-1')).toBe('abc-1');
    expect(coasterLoggerId('https://example.com/view/x')).toBeNull();
  });

  it('turns a Coaster Logger recording into a profile', () => {
    const p = profileFromCoasterLogger(fakeRecording(), 'https://coasterlogger.app/view/x', 'park/ride');
    expect(isProfile(p)).toBe(true);
    expect(p.profile[0]).toEqual([0, 0]);
    expect(p.lengthM).toBeCloseTo(1120, 0);
    expect(p.lifts).toEqual([[40, 200]]);
    expect(heightAt(p, 200)).toBeCloseTo(60, 0);
    expect(heightAt(p, 120)).toBeCloseTo(30, 0);
    // One sample per reading here (4 m apart); real recordings are denser and thinned to 2 m.
    expect(p.profile.length).toBeGreaterThan(250);
  });

  it('the bookmarklet packs a recording into a link the app reads back', async () => {
    const code = decodeURIComponent(bookmarkletCode('https://example.test/app/').slice('javascript:'.length));
    let opened = '';
    const env = {
      location: { pathname: '/view/the_big_one-2023-04-15_abc' },
      fetch: async () => ({ json: async () => fakeRecording() }),
      window: { open: (u: string) => void (opened = u) },
      alert: (m: string) => {
        throw new Error(m);
      },
    };
    // Run it as the browser would, with those globals.
    const run = new Function('location', 'fetch', 'window', 'alert', `return ${code}`);
    await run(env.location, env.fetch, env.window, env.alert);
    expect(opened.startsWith('https://example.test/app/?profile=cl1.')).toBe(true);
    const p = profileFromParam(decodeURIComponent(opened.split('?profile=')[1]))!;
    expect(p.recordingId).toBe('the_big_one-2023-04-15_abc');
    expect(rideNameFromRecording(p.recordingId)).toBe('the big one');
    expect(p.lifts).toEqual([[40, 200]]);
    expect(heightAt({ ...p, atlasId: 'a/b' }, 200)).toBeCloseTo(60, 0);
    expect(heightAt({ ...p, atlasId: 'a/b' }, 120)).toBeCloseTo(30, 0);
  });

  it('rejects data that is not a recording', () => {
    expect(() => profileFromCoasterLogger({ hello: 1 }, '', 'a/b')).toThrow(/Coaster Logger/);
  });

  it('builds The Big One with its recorded heights', () => {
    const catalog = catalogJson as AtlasCatalog;
    const prof = bigOneProfile as unknown as HeightProfile;
    const ride = catalog.rides.find((r) => r.id === prof.atlasId)!;
    const r = importRide(ride, undefined, prof)!;
    expect(r.closed).toBe(true);
    expect(r.collisions).toBe(0);
    expect(r.completes).toBe(true);
    expect(r.profileFit).toBeDefined();
    // The lift is the tallest point, and the track comes well down after it.
    const lego = r.profileFit!.lego;
    const top = lego.reduce((a, b) => (b[1] > a[1] ? b : a));
    expect(top[0]).toBeGreaterThan(120);
    expect(top[0]).toBeLessThan(260);
    const afterDrop = lego.filter(([d]) => d > top[0] && d < top[0] + 150);
    expect(Math.min(...afterDrop.map((p) => p[1]))).toBeLessThan(top[1] * 0.75);
  }, 60000);
});
