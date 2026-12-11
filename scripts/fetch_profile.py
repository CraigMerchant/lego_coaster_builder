"""Save a ride's real height profile from a Coaster Logger recording into the app.

Coaster Logger (coasterlogger.app) turns a phone's sensors into a ride's track: height and
position for every metre, and where the lift hills and launches are. The app can't fetch it
itself (the site doesn't allow other sites to), so run this on your own computer:

    python3 scripts/fetch_profile.py <coaster logger link> <ThemePark Atlas ride id>

e.g.

    python3 scripts/fetch_profile.py \\
      https://coasterlogger.app/view/the_big_one-2023-04-15_11-09-49_a70f9178-73c4-4108-b719-11d7ef2feeec \\
      blackpool_pleasure_beach_resort/the_big_one

The ride id is "<park>/<ride>" from the ThemePark Atlas URL (themeparkatlas.app/parks/<park>/rides/<ride>).
It writes public/profiles/<park>__<ride>.json and adds it to public/profiles/index.json.
Recordings belong to the people who made them: credit Coaster Logger and keep the link.
"""
import json
import os
import sys
import urllib.request

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.path.join(ROOT, 'public', 'profiles')
STEP = 2.0  # metres between profile samples


def recording_id(link):
    return link.rstrip('/').split('/view/')[-1].split('?')[0]


def fetch(rec_id):
    url = f'https://coasterlogger.app/api/public/view?id={rec_id}'
    req = urllib.request.Request(url, headers={'User-Agent': 'CoasterBrickBuilder-profile-import'})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def series(obj):
    """Coaster Logger stores series as {"0": v, "1": v, ...}."""
    if isinstance(obj, list):
        return obj
    return [obj[str(i)] for i in range(len(obj))]


def profile_from(data, link, atlas_id):
    res = data['results']
    a = res['assimilated_data']
    ts = series(a['vertical_displacement']['ts'])
    z = series(a['vertical_displacement']['z'])
    dist = series(a['distance']['cum_distance'])
    x = series(a['horizontal_displacement']['x'])
    y = series(a['horizontal_displacement']['y'])
    # The ride itself: the moving period Coaster Logger found (the recording runs longer).
    periods = (res.get('transient_candidates') or {}).get('transient_periods_coord') or []
    t0, t1 = (periods[0]['start'], periods[0]['end']) if periods else (ts[0], ts[-1])

    def index_at(t):
        lo, hi = 0, len(ts) - 1
        while lo < hi:
            mid = (lo + hi) // 2
            if ts[mid] < t:
                lo = mid + 1
            else:
                hi = mid
        return lo

    i0, i1 = index_at(t0), index_at(t1)
    d0, z0 = dist[i0], z[i0]
    dist_at = lambda t: round(dist[index_at(t)] - d0, 1)
    samples, plan = [], []
    last = -1e9
    for i in range(i0, i1 + 1):
        if dist[i] - last >= STEP or i == i1:
            samples.append([round(dist[i] - d0, 1), round(z[i] - z0, 2)])
            plan.append([round(x[i], 1), round(y[i], 1)])
            last = dist[i]
    lifts = [[dist_at(l['ts_from']), dist_at(l['ts_to'])] for l in (res.get('lifthills') or {}).get('lifthills', [])]
    launches = [
        [dist_at(l['ts_from']), dist_at(l['ts_to'])]
        for l in (res.get('launches') or {}).get('launches', [])
        if l.get('accelerating') and l.get('is_certain')
    ]
    stats = res.get('ride_statistics') or {}
    return {
        'atlasId': atlas_id,
        'source': 'Coaster Logger',
        'url': link,
        'recorded': (data.get('recording_metadata') or {}).get('recording_start'),
        'lengthM': samples[-1][0],
        'maxHeightM': stats.get('max_height'),
        'lifts': lifts,
        'launches': launches,
        'profile': samples,
        'plan': plan,
    }


def main():
    if len(sys.argv) != 3:
        print(__doc__)
        sys.exit(1)
    link, atlas_id = sys.argv[1], sys.argv[2]
    prof = profile_from(fetch(recording_id(link)), link, atlas_id)
    os.makedirs(OUT, exist_ok=True)
    name = atlas_id.replace('/', '__') + '.json'
    with open(os.path.join(OUT, name), 'w') as f:
        json.dump(prof, f, separators=(',', ':'))
    index_path = os.path.join(OUT, 'index.json')
    index = json.load(open(index_path)) if os.path.exists(index_path) else {}
    index[atlas_id] = name
    with open(index_path, 'w') as f:
        json.dump(index, f, indent=1, sort_keys=True)
    print(f"Saved {name}: {prof['lengthM']:.0f} m of track, {len(prof['lifts'])} lift(s), "
          f"highest point {max(p[1] for p in prof['profile']):.1f} m above the station.")


if __name__ == '__main__':
    main()
