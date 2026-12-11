"""Build public/atlas/catalog.json: real roller coaster track layouts from ThemePark Atlas.

ThemePark Atlas keeps each park in cached_data/<park>.json, with track layouts traced from
OpenStreetMap under map.tracks (polyline6 lines, plus sections, layers and crossings). Only
layouts whose review check is "ok" are included.

Usage: python3 scripts/build_atlas_catalog.py ~/webdev/themeparkatlas/themepark_api public/atlas/catalog.json

Track data © OpenStreetMap contributors, ODbL 1.0.
"""
import glob
import json
import os
import sys


def build(api_dir, out):
    rides = []
    for path in sorted(glob.glob(os.path.join(api_dir, 'cached_data', '*.json'))):
        try:
            park = json.load(open(path))
        except (OSError, ValueError):
            continue
        tracks = (park.get('map') or {}).get('tracks') or []
        if not tracks:
            continue
        by_id = {r.get('ride_id'): r for r in park.get('rides') or []}
        for t in tracks:
            if t.get('check') != 'ok' or t.get('encoding') != 'polyline6':
                continue
            r = by_id.get(t['ride_id'])
            if not r:
                continue
            rides.append({
                'id': f"{park.get('slug')}/{r.get('slug')}",
                'name': r.get('name'),
                'park': park.get('name'),
                'country': park.get('country'),
                'heightM': r.get('ride_height_m'),
                'dropM': r.get('maximum_drop_m'),
                'lengthM': r.get('track_length_m'),
                'inversions': r.get('inversions'),
                'type': (r.get('classification') or {}).get('design') or r.get('ride_type'),
                'multiTrack': bool(t.get('multi_track')),
                'lines': t.get('lines') or [],
                'sections': t.get('sections') or [],
                'layers': t.get('layers') or [],
            })
    rides.sort(key=lambda r: (r['name'] or '').lower())
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'w') as f:
        json.dump({'source': 'ThemePark Atlas (themeparkatlas.app)', 'attribution': '© OpenStreetMap contributors, ODbL 1.0', 'rides': rides}, f, separators=(',', ':'))
    print(len(rides), 'rides', os.path.getsize(out) // 1024, 'KB')


if __name__ == '__main__':
    build(os.path.expanduser(sys.argv[1]), sys.argv[2])
