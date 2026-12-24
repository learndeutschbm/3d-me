"""Builds public/models/head.bin from the ICT-FaceKit neutral head (MIT licence).
usage: build-template.py generic_neutral_mesh.obj corr.json out.bin
corr.json: face landmarks ray-cast on to renders of the same mesh at several angles."""
import sys, json, struct
import numpy as np
obj, corr, out = sys.argv[1:4]
V, UV, F = [], [], []
for line in open(obj):
    p = line.split()
    if not p: continue
    if p[0] == 'v': V.append([float(x) for x in p[1:4]])
    elif p[0] == 'vt': UV.append([float(x) for x in p[1:3]])
    elif p[0] == 'f': F.append([tuple(int(y) - 1 for y in c.split('/')[:2]) for c in p[1:]])
V, UV = np.array(V), np.array(UV)

# Landmark positions on the template: average over views, trusting head-on hits most.
acc, wt = np.zeros((478, 3)), np.zeros(478)
views = {int(k): v for k, v in json.load(open(corr)).items()}
for yaw, hits in views.items():
    for i, h in enumerate(hits):
        if not h or not h[4].startswith('skin') or h[3] < .2: continue
        x = views[0][i][0] if views[0][i] else h[0]
        if yaw * x > abs(yaw) * 1.0: continue      # this side is turned away, so the point is a guess
        w = h[3] ** 3; acc[i] += np.array(h[:3]) * w; wt[i] += w
ok = wt > 0
L = np.where(ok[:, None], acc / np.maximum(wt, 1e-9)[:, None], 0)

# Skin only, triangulated. Corner = (position, uv).
T = [t for f in F[:11144] for t in ([f[0], f[1], f[2]], [f[0], f[2], f[3]])]
P = [tuple(v) for v in V]; U = [tuple(u) for u in UV]

def edges(tris):
    d = {}
    for t in tris:
        for a, b in ((0, 1), (1, 2), (2, 0)): d[(t[a][0], t[b][0])] = (t[a], t[b])
    return d

def loops(tris):
    e = edges(tris); nx = {a: b for (a, b) in e if (b, a) not in e}; r = []
    while nx:
        s = next(iter(nx)); l = []
        while s in nx: l.append(s); s = nx.pop(s)
        r.append(l)
    return r

# Cut the bust below the neck with a tilted plane.
n = np.array([0, 1, .42]); n /= np.linalg.norm(n); d0 = n @ np.array([0, -12.2, 1.0])
def side(i): return n @ np.array(P[i]) - d0
cache = {}
def cut(a, b):
    k = tuple(sorted((a, b)))
    sa, sb = side(k[0][0]), side(k[1][0]); t = sa / (sa - sb)
    pk = ('p', *sorted((a[0], b[0])))
    if pk not in cache:
        q = sorted((a[0], b[0])); s0, s1 = side(q[0]), side(q[1]); r = s0 / (s0 - s1)
        P.append(tuple(np.array(P[q[0]]) * (1 - r) + np.array(P[q[1]]) * r)); cache[pk] = len(P) - 1
    if k not in cache: U.append(tuple(np.array(U[k[0][1]]) * (1 - t) + np.array(U[k[1][1]]) * t)); cache[k] = len(U) - 1
    return (cache[pk], cache[k])
N = []
for t in T:
    s = [side(c[0]) > 0 for c in t]
    if all(s): N.append(t); continue
    if not any(s): continue
    poly = []
    for i in range(3):
        a, b = t[i], t[(i + 1) % 3]
        if s[i]: poly.append(a)
        if s[i] != s[(i + 1) % 3]: poly.append(cut(a, b))
    for i in range(1, len(poly) - 1): N.append([poly[0], poly[i], poly[i + 1]])
T = N
bottom = max(loops(T), key=lambda l: -np.mean([P[i][1] for i in l]))

# Refine the scalp and neck, where hair volume needs more points than the original has.
def split(tris, want):
    mark = {}
    for t in tris:
        for a, b in ((0, 1), (1, 2), (2, 0)):
            k = tuple(sorted((t[a][0], t[b][0])))
            if want(np.array(P[k[0]]), np.array(P[k[1]])): mark.setdefault(k, None)
    vn = np.zeros((len(P), 3)); A = np.array(P)
    for t in tris:
        i = [c[0] for c in t]; c = np.cross(A[i[1]] - A[i[0]], A[i[2]] - A[i[0]]); vn[i] += c
    vn /= np.maximum(np.linalg.norm(vn, axis=1), 1e-9)[:, None]
    for k in mark:
        a, b = A[k[0]], A[k[1]]; m = (a + b) / 2
        q = (m - ((m - a) @ vn[k[0]]) * vn[k[0]] + m - ((m - b) @ vn[k[1]]) * vn[k[1]]) / 2
        P.append(tuple(m * .35 + q * .65)); mark[k] = len(P) - 1
    um = {}
    def mid(a, b):
        k = tuple(sorted((a[1], b[1])))
        if k not in um: U.append(tuple((np.array(U[k[0]]) + np.array(U[k[1]])) / 2)); um[k] = len(U) - 1
        return (mark[tuple(sorted((a[0], b[0])))], um[k])
    r = []
    for t in tris:
        m = [mid(t[i], t[(i + 1) % 3]) if tuple(sorted((t[i][0], t[(i + 1) % 3][0]))) in mark else None for i in range(3)]
        c = sum(x is not None for x in m)
        if c == 0: r.append(t)
        elif c == 3: r += [[t[0], m[0], m[2]], [m[0], t[1], m[1]], [m[2], m[1], t[2]], [m[0], m[1], m[2]]]
        else:
            i = next(i for i in range(3) if m[i] is not None and (c == 1 or m[(i + 1) % 3] is not None))
            a, b, d = t[i], t[(i + 1) % 3], t[(i + 2) % 3]; x = m[i]
            if c == 1: r += [[a, x, d], [x, b, d]]
            else: y = m[(i + 1) % 3]; r += [[x, b, y], [a, x, y], [a, y, d]]
    return r
long = lambda a, b: np.linalg.norm(a - b) > .62
for _ in range(3): T = split(T, long)

# Close eyes and mouth with gently domed patches, and the bottom with a flat cap.
patch = []
for l in loops(T):
    c = np.mean([P[i] for i in l], 0)
    l = l[::-1]
    if l[0] in bottom or c[1] < -9:
        P.append(tuple(c)); U.append((2.02, .02)); m = (len(P) - 1, len(U) - 1)
        T += [[(l[i], m[1]), (l[(i + 1) % len(l)], m[1]), m] for i in range(len(l))]; print('cap', len(l)); continue
    print('patch', len(l), c.round(2))
    x = [P[i][0] for i in l]; s = int(np.argmin(x)); l = l[s:] + l[:s]
    row = 0 if abs(c[0]) < 1 else (1 if c[0] > 0 else 2)
    span = max(x) - min(x)
    def uvp(p): return (2.05 + .9 * (p[0] - min(x)) / span, .05 + row * .32 + .13 + (p[1] - c[1]) / span * .5)
    hi = int(np.argmax([P[i][0] for i in l])); lo = l[:hi + 1]; up = [l[0]] + l[:hi - 1:-1]
    def along(ch, t):                       # point at fraction t of the x-range
        q = np.array([P[i] for i in ch]); return np.array([np.interp(t, (q[:, 0] - q[0, 0]) / (q[-1, 0] - q[0, 0]), q[:, k]) for k in range(3)])
    # Fan of rings shrinking to a centre line keeps the outline exact.
    prev = []
    for i in l: U.append(uvp(P[i])); prev.append((i, len(U) - 1))
    for f in (.7, .4, .12):
        ring = []
        for i in l:
            p = np.array(P[i]); t = (p[0] - min(x)) / span; m = (along(lo, t) + along(up, t)) / 2
            q = m + (p - m) * f; q[0] = c[0] + (p[0] - c[0]) * (1 - (1 - f) * .15)
            q[2] += (1 - f * f) * (.28 if row else -.12) * (1 - (2 * t - 1) ** 2)
            P.append(tuple(q)); U.append(uvp(q)); ring.append((len(P) - 1, len(U) - 1))
        for i in range(len(l)):
            j = (i + 1) % len(l); T += [[prev[i], prev[j], ring[j]], [prev[i], ring[j], ring[i]]]
        prev = ring
    a, b = 1, len(l) - 1; T.append([prev[0], prev[1], prev[-1]])
    while a + 1 < b:
        T.append([prev[a], prev[a + 1], prev[b]]); a += 1
        if a < b - 0 and a + 1 <= b - 1: T.append([prev[a], prev[b - 1], prev[b]]); b -= 1

# Reindex corners to render vertices, each pointing at its shared position.
pid, cid, Q, R, I = {}, {}, [], [], []
for t in T:
    if len({c[0] for c in t}) < 3: continue
    for c in t:
        if c[0] not in pid: pid[c[0]] = len(Q); Q.append(P[c[0]])
        k = (c[0], c[1])
        if k not in cid: cid[k] = len(R); R.append((pid[c[0]], *U[c[1]]))
        I.append(cid[k])
Q = np.array(Q, 'f4'); I = np.array(I, 'u4')
print('positions', len(Q), 'corners', len(R), 'triangles', len(I) // 3, 'landmarks', ok.sum())
e = edges([[(R[i][0], 0) for i in I[k:k + 3]] for k in range(0, len(I), 3)])
print('open edges', sum((b, a) not in e for a, b in e), 'dup', len(I) - len(e))
for k in (93, 323, 58, 288, 21, 251, 10, 151, 9, 152, 234, 454, 127, 356, 1, 33, 13, 14): print(k, L[k].round(2))
uv = np.array([r[1:] for r in R])
# Atlas: face | scalp and neck | eyes and mouth
uv[:, 0] = np.where(uv[:, 0] <= 1, uv[:, 0] * 4, np.where(uv[:, 0] < 2, 4 + (uv[:, 0] - 1) * 4, 8 + (uv[:, 0] - 2))) / 9
q16 = lambda a, lo, hi: np.round((a - lo) / (hi - lo) * 65535).clip(0, 65535).astype('<u2')
uv[:, 1] = 1 - uv[:, 1]
L[~ok] = 1e6
with open(out, 'wb') as f:
    f.write(struct.pack('<4I', len(Q), len(R), len(I), 478))
    f.write(I.astype('<u4').tobytes() + L.astype('<f4').tobytes() + Q.astype('<f4').tobytes())
    f.write(np.array([r[0] for r in R], '<u4').tobytes() + uv.astype('<f4').tobytes())
import trimesh
trimesh.Trimesh(Q, [[R[i][0] for i in I[k:k + 3]] for k in range(0, len(I), 3)], process=False).export('/tmp/tpl.glb')
