"""Build the 3D models the viewport uses from the Studio models of 10261 and 10303.

A Studio .io file is a zip (password soho0909). Besides model.ldr it holds model2.ldr, the same model
with every part's geometry inlined, which is where the meshes come from. Part geometry is from the
LDraw library (CC BY 4.0) except the quarter loop and rising curve, which are Studio's own parts.

Usage: python3 scripts/build_models.py "docs/instructions/10261 Roller Coaster.io" \
           docs/instructions/10303-Loop-Coaster.io public/models

Writes one .bin per model and manifest.json describing its groups. Each group is one colour: either
'main' (takes the track colour in the app) or a fixed hex colour. Positions are int16 in 1/16 LDU,
indices uint16 or uint32, and edge lines (the black outlines of LDraw parts) are int16 pairs.
"""
import json, struct, sys, zipfile
import numpy as np

PASSWORD = b'soho0909'

# LDraw colour codes used where model.ldr places parts.
LDRAW = {0: '#1B2A34', 1: '#1E5AA8', 2: '#00852B', 4: '#B40000', 7: '#8A928D', 8: '#545955', 14: '#FAC80A',
         15: '#F4F4F4', 19: '#D7BA8C', 25: '#D67923', 36: '#C91A09', 46: '#F5CD2F', 70: '#5F3109',
         71: '#969696', 72: '#646464', 191: '#FCAC00', 272: '#19325A', 320: '#720012', 321: '#1E73BE',
         322: '#68C3E2', 47: '#EEEEEE', 34: '#84B68D', 33: '#0020A0', 182: '#E76318', 256: '#212121',
         29: '#E4ADC8'}
# BrickLink colour IDs, which model2.ldr uses for colours fixed inside a part.
BRICKLINK = {1: '#F4F4F4', 11: '#1B2A34', 5: '#B40000', 86: '#969696', 85: '#646464', 63: '#19325A',
             153: '#1E73BE', 156: '#68C3E2', 17: '#C91A09', 19: '#F5CD2F', 110: '#FCAC00', 2: '#D7BA8C',
             3: '#FAC80A', 12: '#EEEEEE', 7: '#1E5AA8', 4: '#D67923', 104: '#E4ADC8'}


def read_io(path):
    z = zipfile.ZipFile(path)
    return (z.read('model.ldr', pwd=PASSWORD).decode('utf-8-sig', 'replace'),
            z.read('model2.ldr', pwd=PASSWORD).decode('utf-8-sig', 'replace'))


def split_mpd(text):
    files, cur = {}, None
    for line in text.splitlines():
        if line.startswith('0 FILE '):
            cur = line[7:].strip().lower()
            files[cur] = []
        elif line.startswith('0 NOFILE'):
            cur = None
        elif cur is not None:
            files[cur].append(line)
    return files


def mat(tok):
    x, y, z, a, b, c, d, e, f, g, h, i = map(float, tok)
    m = np.eye(4)
    m[:3, :3] = [[a, b, c], [d, e, f], [g, h, i]]
    m[:3, 3] = [x, y, z]
    return m


class Geometry:
    """Flattens parts from model2.ldr into triangles and edge lines grouped by colour."""

    def __init__(self, files):
        self.files = files
        self.missing = set()

    def lookup(self, name):
        key = name.lower().replace('\\', '/')
        for k in (key, key.split('/')[-1], 's/' + key, 'p/' + key, key.removeprefix('bl_')):
            if k in self.files:
                return self.files[k]
        self.missing.add(key)
        return None

    def add(self, name, m, colour, tris, edges, depth=0, invert=False):
        """colour is 'main' or a hex string; inherited colour (16 or -1) keeps it.

        Faces are written counter-clockwise as seen from outside, following LDraw's back-face rules:
        a 0 BFC INVERTNEXT before a subfile, or a mirroring matrix, turns its faces round. (The
        viewer only draws front faces, so a face the wrong way round shows as a hole.)
        """
        lines = self.lookup(name)
        if lines is None:
            return
        flip = invert != (np.linalg.det(m[:3, :3]) < 0)
        invert_next = False
        for ln in lines:
            t = ln.split()
            if not t:
                continue
            kind = t[0]
            if kind == '0':
                if len(t) >= 3 and t[1] == 'BFC' and t[2] == 'INVERTNEXT':
                    invert_next = True
                continue
            if kind in '12345' and len(t) > 1:
                code = int(t[1])
                c = colour if code in (16, -1) else BRICKLINK.get(code, '#8A928D')
            if kind == '1' and len(t) >= 15:
                self.add(' '.join(t[14:]), m @ mat(t[2:14]), c, tris, edges, depth + 1, invert != invert_next)
                invert_next = False
            elif kind in ('3', '4'):
                n = int(kind)
                try:
                    p = np.array(list(map(float, t[2:2 + 3 * n]))).reshape(n, 3)
                except ValueError:
                    continue
                p = (m[:3, :3] @ p.T).T + m[:3, 3]
                if flip:
                    p = p[::-1]
                tris.setdefault(c, []).append(p[[0, 1, 2]])
                if n == 4:
                    tris[c].append(p[[0, 2, 3]])
            elif kind == '2':
                try:
                    p = np.array(list(map(float, t[2:8]))).reshape(2, 3)
                except ValueError:
                    continue
                edges.append((m[:3, :3] @ p.T).T + m[:3, 3])


SCALE = 16


def pack(tris, edges, transform=np.eye(4)):
    """Returns (bytes, groups) with positions in the model's own frame."""
    blob = bytearray()
    groups = []
    R, T = transform[:3, :3], transform[:3, 3]

    def align():
        while len(blob) % 4:
            blob.append(0)

    for colour, faces in sorted(tris.items()):
        p = np.array(faces).reshape(-1, 3) @ R.T + T
        q = np.round(p * SCALE).astype(np.int32)
        assert np.abs(q).max() < 32767, 'model too large for int16'
        uniq, inv = np.unique(q, axis=0, return_inverse=True)
        idx = inv.astype(np.uint32 if len(uniq) > 65535 else np.uint16)
        align()
        pos_off = len(blob)
        blob += uniq.astype(np.int16).tobytes()
        align()
        idx_off = len(blob)
        blob += idx.tobytes()
        groups.append({'colour': colour, 'positions': [pos_off, len(uniq)], 'indices': [idx_off, len(idx), 32 if idx.dtype == np.uint32 else 16]})
    edge_group = None
    if edges:
        e = np.array(edges).reshape(-1, 3) @ R.T + T
        q = np.round(e * SCALE).astype(np.int16)
        align()
        edge_group = [len(blob), len(q)]
        blob += q.tobytes()
    return bytes(blob), groups, edge_group


def walk(files, name, m, out):
    """Part placements (name, LDraw colour, matrix) under a submodel of model.ldr."""
    for ln in files.get(name.lower(), []):
        t = ln.split()
        if len(t) >= 15 and t[0] == '1':
            sub = ' '.join(t[14:]).lower()
            sm = m @ mat(t[2:14])
            if sub in files:
                walk(files, sub, sm, out)
            else:
                out.append((sub, int(t[1]), sm))
    return out


ROT180 = np.diag([-1.0, 1.0, -1.0, 1.0])

# Rail parts and any offset from Studio's origin to the LDraw part origin (see io_chain.py).
RAILS = {
    '25059': None, '26022': None, '80562': None, '25061': None, '34738': None,
    '26559': None, '26560': None, '26561': None,
    '80564': None,  # the app uses Studio's own frame for the quarter loop
    '80566': (136.8, 80.0, 420.8),  # Studio's rising curve sits this far from the LDraw origin
}
# Supports, and the gear and pulleys the chain lift runs over (main colour: the gear is grey, pulleys black).
SUPPORT_PARTS = ['3022', '3068b', '94925', '4185']


def build(io_10261, io_10303, outdir):
    import os
    os.makedirs(outdir, exist_ok=True)
    m1, g1 = read_io(io_10261)
    m3, g3 = read_io(io_10303)
    geo = Geometry({**split_mpd(g1), **split_mpd(g3)})
    manifest = {}

    def emit(name, tris, edges, transform=np.eye(4), extra=None):
        blob, groups, edge_group = pack(tris, edges, transform)
        with open(f'{outdir}/{name}.bin', 'wb') as f:
            f.write(blob)
        manifest[name] = {'file': f'{name}.bin', 'groups': groups, 'edges': edge_group, **(extra or {})}
        print(name, sum(g['indices'][1] // 3 for g in groups), 'triangles', len(blob) // 1024, 'KB')

    for part, offset in [*RAILS.items(), *[(p, None) for p in SUPPORT_PARTS]]:
        tris, edges = {}, []
        geo.add(f'{part}.dat', np.eye(4), 'main', tris, edges)
        t = np.eye(4)
        if offset:
            t[:3, 3] = offset
        emit(part, tris, edges, t)

    # Cars: frame is the chassis origin, +X forwards, LDraw axes (-Y up).
    files1 = split_mpd(m1)
    train1 = walk(files1, 'train 1', np.eye(4), [])
    chassis = sorted(m[0, 3] for p, c, m in train1 if p == '26021c01.dat')
    for k, cx in enumerate(chassis):  # 10261 cars face -X, so the first is the front car
        tris, edges = {}, []
        for p, c, m in train1:
            if np.argmin([abs(m[0, 3] - x) for x in chassis]) == k:
                geo.add(p, m, LDRAW.get(c, '#8A928D'), tris, edges)
        t = ROT180 @ np.array([[1, 0, 0, -cx], [0, 1, 0, 44], [0, 0, 1, 0], [0, 0, 0, 1.0]])
        emit(f'car10261_{k}', tris, edges, t)
    files3 = split_mpd(m3)
    car3 = walk(files3, 'submodel group 16', np.eye(4), [])
    cx3 = next(m[0, 3] for p, c, m in car3 if p == '26021.dat')
    tris, edges = {}, []
    for p, c, m in car3:
        geo.add(p, m, LDRAW.get(c, '#8A928D'), tris, edges)
    car_frame = np.array([[1, 0, 0, -cx3], [0, 1, 0, 44], [0, 0, 1, 0], [0, 0, 0, 1.0]])
    emit('car10303', tris, edges, car_frame)

    # A rider: the seated minifigure with its arms up that sits in a 10303 car (submodel group 3),
    # in the car's own frame, so the app places it with the front car.
    top = files3[next(iter(files3))]
    def placement(name):
        for ln in top:
            t = ln.split()
            if len(t) >= 15 and t[0] == '1' and ' '.join(t[14:]).lower() == name:
                return mat(t[2:14])
        raise KeyError(name)
    rel = np.linalg.inv(placement('submodel group 16')) @ placement('submodel group 3')
    # model2.ldr has the same submodel with BrickLink part numbers and colours, all geometry included.
    tris, edges = {}, []
    geo.add('submodel group 3', rel, '#8A928D', tris, edges)
    emit('rider', tris, edges, car_frame)

    # Drive wheel from the top of the 10261 lift: tyre 30648 on rim 55982 with a red 13971 below,
    # turning about a vertical axis. Frame: tyre centre at the origin, LDraw axes (-Y up).
    sec = walk(files1, 'section 2', np.eye(4), [])
    tyre = min((m for p, c, m in sec if p == '30648.dat'), key=lambda m: m[0, 3])
    centre = tyre[:3, 3].copy()
    tris, edges = {}, []
    for p, c, m in sec:
        if p in ('30648.dat', '55982.dat', '13971.dat') and np.linalg.norm(m[[0, 2], 3] - centre[[0, 2]]) < 1:
            geo.add(p, m, LDRAW.get(c, '#8A928D'), tris, edges)
    t = np.eye(4)
    t[:3, 3] = -centre
    emit('drivewheel', tris, edges, t)

    if geo.missing:
        print('missing', sorted(geo.missing))
    with open(f'{outdir}/manifest.json', 'w') as f:
        json.dump({'scale': SCALE, 'models': manifest}, f, indent=1)


if __name__ == '__main__':
    build(*sys.argv[1:4])
