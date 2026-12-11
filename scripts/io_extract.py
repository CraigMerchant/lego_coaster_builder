"""Extract coaster rail pieces with world transforms from a Studio .io / LDraw MPD file."""
import sys, json, zipfile, io
import numpy as np
RAILS = {'25059','26022','25061','34738','26559','26560','26561','80562','80564','80566'}
def load(path):
    if path.endswith('.io'):
        z = zipfile.ZipFile(path); return z.read('model.ldr', pwd=b'soho0909').decode('utf-8-sig', 'replace')
    return open(path, encoding='utf-8-sig').read()
def parse(text):
    files, cur, order = {}, None, []
    for line in text.splitlines():
        s = line.strip()
        if s.startswith('0 FILE '):
            cur = s[7:].strip().lower(); files[cur] = []; order.append(cur); continue
        if cur is None:
            cur = 'main'; files[cur] = []; order.append(cur)
        if s.startswith('1 '):
            tok = s.split()
            nums = list(map(float, tok[2:14])); name = ' '.join(tok[14:]).lower()
            M = np.eye(4); M[:3, 3] = nums[0:3]; M[:3, :3] = np.array(nums[3:12]).reshape(3, 3)
            files[cur].append((name, M, tok[1]))
    return files, order
def flatten(files, name, M, out):
    for sub, L, col in files.get(name, []):
        W = M @ L
        if sub in files: flatten(files, sub, W, out)
        else:
            # Studio uses its own definitions (bl_ prefix) for parts missing from LDraw.
            base = sub.replace('.dat', '')
            studio = base.startswith('bl_')
            base = base[3:] if studio else base
            if base in RAILS: out.append({'part': base, 'm': W.tolist(), 'color': col, 'studio': studio})
text = load(sys.argv[1]); files, order = parse(text)
out = []; flatten(files, order[0], np.eye(4), out)
json.dump(out, open(sys.argv[2], 'w')); print(len(out), 'rail pieces')
from collections import Counter; print(Counter(p['part'] for p in out))
