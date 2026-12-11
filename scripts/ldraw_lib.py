"""Fetch LDraw library parts (CC BY 4.0) on demand and flatten them into triangles.

Parts come from the LDraw library mirror on GitHub (gkjohnson/ldraw-parts-library) and are cached
in ~/.cache/ldraw, so a model only needs part numbers to be built.
"""
import os, urllib.request
import numpy as np

BASE = 'https://raw.githubusercontent.com/gkjohnson/ldraw-parts-library/master/complete/ldraw/'
CACHE = os.path.expanduser(os.environ.get('LDRAW_CACHE', '~/.cache/ldraw'))
FOLDERS = ['parts/', 'p/', 'parts/s/', 'p/48/', 'p/8/']

# LDraw colour codes to hex (the ones these models use).
LDRAW = {0: '#1B2A34', 1: '#1E5AA8', 2: '#00852B', 4: '#B40000', 7: '#8A928D', 8: '#545955',
         14: '#FAC80A', 15: '#F4F4F4', 19: '#D7BA8C', 25: '#D67923', 71: '#969696', 72: '#646464',
         256: '#212121', 80: '#8A928D', 383: '#E0E0E0', 135: '#A0A0A0', 179: '#898788', 47: '#EEEEEE'}


def _get(rel):
    path = os.path.join(CACHE, rel.replace('/', os.sep))
    if os.path.exists(path):
        return open(path, encoding='utf-8', errors='replace').read()
    try:
        with urllib.request.urlopen(BASE + rel, timeout=30) as r:
            text = r.read().decode('utf-8', 'replace')
    except Exception:
        return None
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(text)
    return text


_memo = {}


def lookup(name):
    name = name.lower().replace('\\', '/')
    if name in _memo:
        return _memo[name]
    text = None
    for folder in FOLDERS:
        if '/' in name and not name.startswith(('s/', '48/', '8/')):
            break
        text = _get(folder + name)
        if text is not None:
            break
    if text is None and name.startswith('s/'):
        text = _get('parts/' + name)
    if text is None and name.startswith(('48/', '8/')):
        text = _get('p/' + name)
    lines = text.splitlines() if text is not None else None
    # Follow '~Moved to' stubs.
    if lines and lines[0].startswith('0 ~Moved to'):
        lines = lookup(lines[0].split()[-1] + '.dat')
    _memo[name] = lines
    return lines


def mat(tok):
    x, y, z, a, b, c, d, e, f, g, h, i = map(float, tok)
    m = np.eye(4)
    m[:3, :3] = [[a, b, c], [d, e, f], [g, h, i]]
    m[:3, 3] = [x, y, z]
    return m


def flatten(name, m, colour, tris, edges, missing, invert=False, lines=None):
    """Triangles (by hex colour, or 'main') and edge lines of a part or model, as build_models does."""
    lines = lines if lines is not None else lookup(name)
    if lines is None:
        missing.add(name)
        return
    flip = invert != (np.linalg.det(m[:3, :3]) < 0)
    invert_next = False
    cw = False  # a file can declare its faces clockwise (0 BFC CERTIFY CW, or 0 BFC CW)
    for ln in lines:
        t = ln.split()
        if not t:
            continue
        kind = t[0]
        if kind == '0':
            if len(t) >= 3 and t[1] == 'BFC':
                words = t[2:]
                if 'INVERTNEXT' in words:
                    invert_next = True
                if 'CW' in words:
                    cw = True
                elif 'CCW' in words:
                    cw = False
            continue
        if kind in '12345' and len(t) > 1:
            code = int(t[1])
            c = colour if code in (16, -1) else LDRAW.get(code, '#8A928D')
        if kind == '1' and len(t) >= 15:
            flatten(' '.join(t[14:]), m @ mat(t[2:14]), c, tris, edges, missing, invert != invert_next)
            invert_next = False
        elif kind in ('3', '4'):
            n = int(kind)
            p = np.array(list(map(float, t[2:2 + 3 * n]))).reshape(n, 3)
            p = (m[:3, :3] @ p.T).T + m[:3, 3]
            if flip != cw:
                p = p[::-1]
            tris.setdefault(c, []).append(p[[0, 1, 2]])
            if n == 4:
                tris[c].append(p[[0, 2, 3]])
        elif kind == '2':
            p = np.array(list(map(float, t[2:8]))).reshape(2, 3)
            edges.append((m[:3, :3] @ p.T).T + m[:3, 3])
