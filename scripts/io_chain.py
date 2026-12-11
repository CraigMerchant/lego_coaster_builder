"""Chain rail pieces by matching connector positions; print the ride sequence."""
import sys, json
import numpy as np
CONN = {  # entry, exit in LDraw part coordinates (from src/engine/pieces.ts)
 '25059': ((-160,0,0),(160,0,0)), '26022': ((-80,0,0),(80,0,0)), '80562': ((-40,0,0),(40,0,0)),
 '25061': ((240,0,0),(0,0,240)), '80566': ((240,72,0),(0,0,240)),
 '34738': ((-10,0,0),(310,72,0)), '26559': ((-10,0,0),(310,144,0)), '26560': ((-10,0,0),(310,144,0)),
 '26561': ((-10,0,0),(150,144,0)),
}
# Studio's own versions of parts missing from LDraw, measured from the 10303 model:
# the quarter loop's ends were solved from the pieces around it (zero residual), and
# bl_80566 is the LDraw rising curve translated by (-136.8, -80, -420.8).
STUDIO_CONN = {
 '80564': ((-20.2,-8.0,-122.0),(19.8,-239.6,165.0)),
 '80566': ((103.2,-8.0,-420.8),(-136.8,-80.0,-180.8)),
}
ID = {'80564':'loopQuarter','25059':'straight16','26022':'straight8','80562':'straight4','25061':'curve90','80566':'curveRise','34738':'rampSmall','26559':'rampLargeLower','26560':'rampLargeUpper','26561':'steep'}
pieces = json.load(open(sys.argv[1]))
# Joints are matched at the rail centreline, 14 LDU above the connector block (LDraw -y), so that
# pieces mounted sideways (SNOT) still meet their neighbours. For the quarter loop the 'up' at each
# end differs: -y at the level end, -z at the vertical end.
RAIL_OFFSET = {'80564': ((0,-14,0),(0,0,-14))}
def rail_point(part, studio, e, c):
    off = RAIL_OFFSET.get(part, ((0,-14,0),(0,-14,0)))[e]
    return (c[0]+off[0], c[1]+off[1], c[2]+off[2])
ends = []  # (piece index, end 0/1, world pos)
for i,p in enumerate(pieces):
    M = np.array(p['m'])
    conn = STUDIO_CONN[p['part']] if p.get('studio') else CONN[p['part']]
    for e,c in enumerate(conn):
        rp = rail_point(p['part'], p.get('studio'), e, c)
        ends.append((i, e, (M @ np.array([*rp,1.0]))[:3]))
# match ends
links = {}; worst = 0; unmatched = []
for a in range(len(ends)):
    best=None
    for b in range(len(ends)):
        if ends[b][0]==ends[a][0]: continue
        d=np.linalg.norm(ends[a][2]-ends[b][2])
        if best is None or d<best[0]: best=(d,b)
    if best[0] < 8: links[(ends[a][0],ends[a][1])]=(ends[best[1]][0],ends[best[1]][1]); worst=max(worst,best[0])
    else: unmatched.append((ends[a][0],ends[a][1],round(best[0],1)))
print('matched ends', len(links), 'worst joint gap LDU', round(worst,2))
print('unmatched ends', unmatched)
# Folds (10303): a ramp's steep end clipped at right angles to a ramp on its side. The part
# origins are related by this fixed transform, the same for all three folds in the model.
FOLD = np.array([[0,-1,0,-42],[-1,0,0,-42],[0,0,-1,0],[0,0,0,1.]])
STEEP_END = {'26559','26561'}
for a in range(len(pieces)):
    for b in range(len(pieces)):
        if a == b or pieces[a]['part'] not in STEEP_END or pieces[b]['part'] not in STEEP_END: continue
        rel = np.linalg.inv(np.array(pieces[a]['m'])) @ np.array(pieces[b]['m'])
        if np.abs(rel - FOLD).max() < 0.1:
            links[(a,0)] = (b,0); print('fold between pieces', a, b)
# find cycle(s)
seen=set(); cycles=[]
for start in range(len(pieces)):
    if start in seen: continue
    seq=[]; i,e=start,1  # leave via exit
    cur=(start,0)  # entered at end 0 => traversed forward
    order=[]
    i,entered=start,0
    while True:
        if i in seen: break
        seen.add(i); order.append((i, entered==1))  # reversed if entered at exit
        out=(i, 1-entered)
        if out not in links: order.append(('OPEN',None)); break
        j,ej=links[out]; i,entered=j,ej
    cycles.append(order)
for c in cycles:
    print('chain', len(c), ' '.join((ID[pieces[i]['part']]+('~' if r else '')) if i!='OPEN' else 'OPEN' for i,r in c))
json.dump({'cycles':[[ [i,r] for i,r in c if i!='OPEN'] for c in cycles]}, open(sys.argv[2],'w'))
