"""Build the accelerator (launch) meshes from src/engine/accelerator.ldr.

Usage: python3 scripts/build_accelerator.py public/models

Writes accelframe.bin (everything but the tyres, in the piece's LDraw frame) and acceltyre.bin (one
wheel and tyre centred on its axle, axle along LDraw y, so the app can spin it), and adds them to
manifest.json. Parts are fetched from the LDraw library (CC BY 4.0) by ldraw_lib.
"""
import json, os, sys
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
import ldraw_lib as L
from build_models import pack

TYRE_PARTS = {'2994.dat', '6578.dat'}


def main(outdir):
    here = os.path.dirname(__file__)
    lines = open(os.path.join(here, '..', 'src', 'engine', 'accelerator.ldr')).read().splitlines()
    frame_lines = [ln for ln in lines if not (ln.startswith('1 ') and ln.split()[-1].lower() in TYRE_PARTS)]
    manifest_path = os.path.join(outdir, 'manifest.json')
    manifest = json.load(open(manifest_path))
    missing = set()

    def emit(name, tris, edges):
        blob, groups, edge_group = pack(tris, edges)
        with open(os.path.join(outdir, f'{name}.bin'), 'wb') as f:
            f.write(blob)
        manifest['models'][name] = {'file': f'{name}.bin', 'groups': groups, 'edges': edge_group}
        print(name, sum(g['indices'][1] // 3 for g in groups), 'triangles', len(blob) // 1024, 'KB')

    tris, edges = {}, []
    L.flatten('accelerator', np.eye(4), '#8A928D', tris, edges, missing, lines=frame_lines)
    emit('accelframe', tris, edges)

    # One tyre, centred, its axle along y (as placed in the model).
    tyre = np.eye(4)
    tyre[:3, :3] = [[1, 0, 0], [0, 0, 1], [0, -1, 0]]
    tris, edges = {}, []
    L.flatten('2994.dat', tyre, L.LDRAW[71], tris, edges, missing)
    L.flatten('6578.dat', tyre, L.LDRAW[0], tris, edges, missing)
    emit('acceltyre', tris, edges)

    if missing:
        print('missing', sorted(missing))
    with open(manifest_path, 'w') as f:
        json.dump(manifest, f, indent=1)


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'public/models')
