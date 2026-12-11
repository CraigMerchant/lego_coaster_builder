// Real height profiles for imported rides.
//
// Maps only give a ride's plan, so on their own the importer has to guess the heights. Coaster
// Logger (coasterlogger.app) records rides with a phone's sensors and works out the height for every
// metre of track and where the lift hills are. A recording turned into a HeightProfile lets the
// importer follow the real hills and drops.

export interface HeightProfile {
  /** ThemePark Atlas ride id, "<park>/<ride>". */
  atlasId: string;
  source: string;
  /** Link to the recording, for credit. */
  url: string;
  recorded?: string | null;
  /** Track length covered by the recording, metres. */
  lengthM: number;
  /** [from, to] distances of the lift hills, metres along the track. */
  lifts: [number, number][];
  launches?: [number, number][];
  /** [distance along the track, height above the station] in metres. */
  profile: [number, number][];
}

type Series = number[] | Record<string, number>;

const series = (s: Series): number[] =>
  Array.isArray(s) ? s : Object.keys(s).map((_, i) => (s as Record<string, number>)[String(i)]);

/** Coaster Logger's public view link → the id its API takes. */
export function coasterLoggerId(link: string): string | null {
  const m = link.trim().match(/coasterlogger\.app\/(?:view\/|api\/public\/view\?id=)([^/?#&\s]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

export const coasterLoggerApiUrl = (id: string) =>
  `https://coasterlogger.app/api/public/view?id=${encodeURIComponent(id)}`;

/**
 * Turns the JSON Coaster Logger's API returns for a recording into a profile: the ride only (the
 * recording runs on either side of it), one sample every 2 m, heights relative to the start.
 */
export function profileFromCoasterLogger(data: unknown, url: string, atlasId: string): HeightProfile {
  const d = data as {
    results?: {
      assimilated_data?: {
        vertical_displacement?: { ts: Series; z: Series };
        distance?: { cum_distance: Series };
      };
      transient_candidates?: { transient_periods_coord?: { start: number; end: number }[] };
      lifthills?: { lifthills?: { ts_from: number; ts_to: number }[] };
      launches?: { launches?: { ts_from: number; ts_to: number; accelerating?: boolean; is_certain?: boolean }[] };
    };
    recording_metadata?: { recording_start?: string };
  };
  const a = d.results?.assimilated_data;
  if (!a?.vertical_displacement || !a.distance)
    throw new Error('That doesn’t look like a Coaster Logger recording: it has no height data.');
  const ts = series(a.vertical_displacement.ts);
  const z = series(a.vertical_displacement.z);
  const dist = series(a.distance.cum_distance);
  if (ts.length < 10 || z.length !== ts.length || dist.length !== ts.length)
    throw new Error('The recording’s height data is incomplete.');
  const period = d.results?.transient_candidates?.transient_periods_coord?.[0];
  const t0 = period?.start ?? ts[0];
  const t1 = period?.end ?? ts[ts.length - 1];
  const indexAt = (t: number) => {
    let lo = 0;
    let hi = ts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ts[mid] < t) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const i0 = indexAt(t0);
  const i1 = indexAt(t1);
  const d0 = dist[i0];
  const z0 = z[i0];
  const round = (v: number, k: number) => Math.round(v * k) / k;
  const profile: [number, number][] = [];
  let last = -Infinity;
  for (let i = i0; i <= i1; i++) {
    if (dist[i] - last >= 2 || i === i1) {
      profile.push([round(dist[i] - d0, 10), round(z[i] - z0, 100)]);
      last = dist[i];
    }
  }
  const at = (t: number) => round(dist[indexAt(t)] - d0, 10);
  const lifts = (d.results?.lifthills?.lifthills ?? []).map((l) => [at(l.ts_from), at(l.ts_to)] as [number, number]);
  const launches = (d.results?.launches?.launches ?? [])
    .filter((l) => l.accelerating && l.is_certain)
    .map((l) => [at(l.ts_from), at(l.ts_to)] as [number, number]);
  return {
    atlasId,
    source: 'Coaster Logger',
    url,
    recorded: d.recording_metadata?.recording_start ?? null,
    lengthM: profile[profile.length - 1][0],
    lifts,
    launches,
    profile,
  };
}

/** Checks a profile read from a file or storage. */
export function isProfile(p: unknown): p is HeightProfile {
  const q = p as HeightProfile;
  return (
    !!q &&
    typeof q.atlasId === 'string' &&
    Array.isArray(q.profile) &&
    q.profile.length > 5 &&
    Array.isArray(q.lifts) &&
    typeof q.lengthM === 'number'
  );
}

/** Height at a distance, by straight-line interpolation. */
export function heightAt(p: HeightProfile, d: number): number {
  const pr = p.profile;
  if (d <= pr[0][0]) return pr[0][1];
  if (d >= pr[pr.length - 1][0]) return pr[pr.length - 1][1];
  let lo = 0;
  let hi = pr.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (pr[mid][0] <= d) lo = mid;
    else hi = mid;
  }
  const [da, ha] = pr[lo];
  const [db, hb] = pr[hi];
  return db === da ? ha : ha + ((hb - ha) * (d - da)) / (db - da);
}

// ---------- Where profiles live ----------------------------------------------------------------------

const STORE_KEY = 'brick-coaster-lab:profiles';

/** Profiles added in this browser, by ride id. */
export function savedProfiles(): Record<string, HeightProfile> {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, HeightProfile>) : {};
  } catch {
    return {};
  }
}

export function saveProfile(p: HeightProfile) {
  try {
    const all = savedProfiles();
    all[p.atlasId] = p;
    localStorage.setItem(STORE_KEY, JSON.stringify(all));
  } catch {
    // Storage full or blocked: the profile still applies until the page is closed.
  }
}

export function forgetProfile(atlasId: string) {
  try {
    const all = savedProfiles();
    delete all[atlasId];
    localStorage.setItem(STORE_KEY, JSON.stringify(all));
  } catch {
    // Nothing to do.
  }
}

let indexPromise: Promise<Record<string, string>> | null = null;

/** Profiles that ship with the app (public/profiles), by ride id. */
function shippedIndex(): Promise<Record<string, string>> {
  indexPromise ??= fetch(`${import.meta.env.BASE_URL}profiles/index.json`)
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({}));
  return indexPromise;
}

/** The profile to use for a ride: one added in this browser first, then one shipped with the app. */
export async function findProfile(atlasId: string): Promise<HeightProfile | null> {
  const mine = savedProfiles()[atlasId];
  if (isProfile(mine)) return mine;
  const index = await shippedIndex();
  const file = index[atlasId];
  if (!file) return null;
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}profiles/${file}`);
    const p = r.ok ? await r.json() : null;
    return isProfile(p) ? p : null;
  } catch {
    return null;
  }
}

export async function hasShippedProfile(atlasId: string): Promise<boolean> {
  return atlasId in (await shippedIndex());
}

// ---------- One-click import from coasterlogger.app ------------------------------------------------
//
// Coaster Logger doesn't let other sites read its recordings, but a bookmarklet clicked on one of its
// pages runs there and can. It reads the recording, packs the heights into a short text (one height
// every 4 m, in decimetres, as differences) and opens this app with it as ?profile=.

/** Packed form: cl1.<recording id>.<lift from-to, joined by _>.<height differences, joined by ,> */
export function profileFromParam(text: string): Omit<HeightProfile, 'atlasId'> & { recordingId: string } | null {
  const parts = text.split('.');
  if (parts.length < 4 || parts[0] !== 'cl1') return null;
  const data = parts[parts.length - 1];
  const liftText = parts[parts.length - 2];
  const recordingId = parts.slice(1, -2).join('.');
  const steps = data.split(',').map(Number);
  if (steps.length < 10 || steps.some((n) => !Number.isFinite(n))) return null;
  let h = 0;
  const profile: [number, number][] = steps.map((dh, k) => {
    h += dh;
    return [k * 4, h / 10];
  });
  const lifts = liftText
    ? liftText.split('_').map((r) => r.split('-').map(Number) as [number, number])
    : [];
  if (lifts.some((l) => l.length !== 2 || !l.every(Number.isFinite))) return null;
  return {
    recordingId,
    source: 'Coaster Logger',
    url: `https://coasterlogger.app/view/${recordingId}`,
    lengthM: profile[profile.length - 1][0],
    lifts,
    launches: [],
    profile,
  };
}

/** A ride name guessed from a recording id, e.g. "the_big_one-2023-04-15_…" → "the big one". */
export const rideNameFromRecording = (id: string) => id.split('-')[0].replace(/_/g, ' ').trim();

/** The bookmarklet's code, opening this app at `appUrl`. */
export function bookmarkletCode(appUrl: string): string {
  const js = `(async()=>{try{
var m=location.pathname.match(/\\/view\\/([^/?#]+)/);if(!m){alert('Open a Coaster Logger recording first, then click this again.');return}
var id=decodeURIComponent(m[1]);
var r=await fetch('/api/public/view?id='+encodeURIComponent(id));var d=await r.json();
var R=d.results,a=R.assimilated_data;var S=function(o){return Array.isArray(o)?o:Object.keys(o).map(function(_,i){return o[i]})};
var ts=S(a.vertical_displacement.ts),z=S(a.vertical_displacement.z),cd=S(a.distance.cum_distance);
var P=((R.transient_candidates||{}).transient_periods_coord||[])[0]||{start:ts[0],end:ts[ts.length-1]};
var ix=function(t){var i=0;while(i<ts.length-1&&ts[i]<t)i++;return i};
var i0=ix(P.start),i1=ix(P.end),d0=cd[i0],z0=z[i0],out=[],prev=0,j=i0;
for(var k=0;k<5000;k++){var dd=d0+k*4;while(j<i1&&cd[j]<dd)j++;if(cd[j]<dd)break;var h=Math.round((z[j]-z0)*10);out.push(h-prev);prev=h;if(j>=i1)break}
var ls=((R.lifthills||{}).lifthills||[]).concat(((R.launches||{}).launches||[]).filter(function(l){return l.accelerating&&l.is_certain}));
var L=ls.map(function(l){return Math.round(cd[ix(l.ts_from)]-d0)+'-'+Math.round(cd[ix(l.ts_to)]-d0)}).join('_');
window.open(${JSON.stringify(appUrl)}+'?profile='+encodeURIComponent('cl1.'+id+'.'+L+'.'+out.join(',')),'_blank');
}catch(e){alert('CoasterBrickBuilder could not read this recording: '+e.message)}})()`;
  return 'javascript:' + encodeURIComponent(js.replace(/\n/g, ''));
}
