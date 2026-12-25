"""Builds public/models/body.bin: a clothed standing man in several builds and poses, without a head.
Source: MakeHuman base mesh, targets and rig (CC0), https://github.com/makehumancommunity/makehuman
Usage: python3 build-body.py <makehuman>/makehuman/data <out.bin>"""
import json, sys, struct
import numpy as np
from collections import defaultdict
D, OUT = sys.argv[1], sys.argv[2]
V, F, g = [], [], ''
for l in open(f'{D}/3dobjs/base.obj'):
    t = l.split()
    if not t: continue
    if t[0] == 'v': V.append([float(x) for x in t[1:4]])
    elif t[0] == 'g': g = t[1]
    elif t[0] == 'f' and g == 'body': F.append([int(x.split('/')[0]) - 1 for x in t[1:]])
V = np.array(V)
def target(name):
    o = np.zeros_like(V)
    for l in open(f'{D}/targets/macrodetails/{name}.target'):
        if l[0] != '#' and l.strip(): a = l.split(); o[int(a[0])] += [float(x) for x in a[1:4]]
    return o
def shape(sex, m, w):
    k = f'{sex}-young-{m}-{w}'
    return target(f'universal-{k}') + 0.3 * target(f'proportions/{k}-idealproportions')
A, M, avg = 'averagemuscle', 'maxmuscle', 'averageweight'
BUILDS = []                                                                         # adult man, then adult woman: slim, normal, strong, heavy
for sex in ('male', 'female'):
    base = sum(target(f'{e}-{sex}-young') for e in ('african', 'asian', 'caucasian')) / 3; normal, strong = shape(sex, A, avg), shape(sex, M, avg)
    for b in (0.55 * shape(sex, A, 'minweight') + 0.45 * normal, 0.7 * normal + 0.3 * strong, strong, shape(sex, A, 'maxweight') * 0.8 + 0.2 * normal): BUILDS.append(V + base + normal + 1.9 * (b - normal))
rig, W = json.load(open(f'{D}/rigs/default.mhskel')), json.load(open(f'{D}/rigs/default_weights.mhw'))['weights']
bones = rig['bones']; names = list(bones); N = {n: i for i, n in enumerate(names)}
w = np.zeros((len(V), len(names)))
for n, l in W.items():
    for i, x in l: w[int(i), N[n]] += x
w /= np.maximum(w.sum(1, keepdims=True), 1e-9)
def group(*keys): return w[:, [i for n, i in N.items() if any(n.startswith(k) for k in keys)]].sum(1)
kids = defaultdict(list)
for n, b in bones.items():
    if b['parent']: kids[b['parent']].append(n)
def below(n): return [n] + [x for k in kids[n] for x in below(k)]

used = sorted({i for f in F for i in f}); near = defaultdict(set)
for f in F:
    for a, b in zip(f, f[1:] + f[:1]): near[a].add(b); near[b].add(a)
def smooth(x, mask, times, k=0.5):
    ids = np.array([i for i in used if mask[i] > 0.01]); wid = max(len(near[i]) for i in ids)
    nb = np.array([list(near[i]) + [i] * (wid - len(near[i])) for i in ids]); cnt = np.array([len(near[i]) for i in ids])[:, None]
    x = x.copy(); s = mask[ids][:, None] * k
    for _ in range(times):
        m = (x[nb].sum(1) - x[ids] * (wid - cnt)) / cnt; x[ids] += (m - x[ids]) * s
    return x
def normals(x, faces):
    n = np.zeros_like(x)
    for f in faces: 
        c = np.cross(x[f[2]] - x[f[0]], x[f[3 % len(f)]] - x[f[1]]) if len(f) == 4 else np.cross(x[f[1]] - x[f[0]], x[f[2]] - x[f[0]])
        for i in f: n[i] += c
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
def step(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def turn(a, b):
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b); v, c = np.cross(a, b), a @ b; K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K / (1 + c)
def about(axis, ang):
    x, y, z = axis / np.linalg.norm(axis); K = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]]); return np.eye(3) + np.sin(ang) * K + (1 - np.cos(ang)) * K @ K

def shade(x, faces):
    """How hollow the surface is at every point, from 0 (open) to 1 (deep fold)."""
    n = normals(x, faces); o = np.zeros(len(x)); a = x.copy(); every = np.ones(len(x))
    for times, k in ((3, 5), (12, 2.4), (40, 1.0)): a = smooth(a, every, times, 0.9); o += np.clip(((a - x) * n).sum(1) * k, 0, 0.5)
    return np.clip(smooth(np.repeat(o[:, None], 3, 1), every, 1)[:, 0], 0, 1)

def pose(x, arms):
    J = {k: x[v].mean(0) for k, v in rig['joints'].items()}
    T = {n: (np.eye(3), np.zeros(3)) for n in names}
    head = lambda n: T[n][0] @ J[bones[n]['head']] + T[n][1] if n in bones else None
    def spin(n, R):
        o = head(n)
        for k in below(n): r, t = T[k]; T[k] = (R @ r, R @ (t - o) + o)
    def aim(n, end, d): spin(n, turn(head(end) - head(n), np.array(d, float)))
    for s, q in (('L', 1), ('R', -1)):
        up, low, hand, curl, lift = arms[s]; f = lambda d: (d[0] * q, d[1], d[2])
        spin(f'clavicle.{s}', about(np.array([0, 0, 1.]), q * lift))
        aim(f'upperarm01.{s}', f'lowerarm01.{s}', f(up)); aim(f'lowerarm01.{s}', f'wrist.{s}', f(low)); aim(f'wrist.{s}', f'finger3-1.{s}', f(hand[:3]))
        fore = head(f'finger3-1.{s}') - head(f'wrist.{s}'); spin(f'wrist.{s}', about(fore, q * hand[3]))
        across = head(f'finger5-1.{s}') - head(f'finger2-1.{s}')
        for k in (2, 3, 4, 5):
            for j in (1, 2, 3): spin(f'finger{k}-{j}.{s}', about(across, q * curl * (0.8 + 0.12 * k)))
        # Legs closer together, feet flat and pointing slightly outwards.
        ease = s == 'R'; aim(f'upperleg01.{s}', f'lowerleg01.{s}', (q * (0.075 if ease else 0.02), -1, 0.13 if ease else 0.0)); aim(f'lowerleg01.{s}', f'foot.{s}', (q * (0.07 if ease else 0.015), -1, -0.09 if ease else -0.045))
        r, _ = T[f'foot.{s}']; spin(f'foot.{s}', about(np.array([0, 1., 0]), q * (0.3 if ease else 0.1)) @ r.T)
    R = np.stack([T[n][0] for n in names]); t = np.stack([T[n][1] for n in names])
    return np.einsum('ij,jkl,il->ik', w, R, x) + w @ t, J

DOWN = ((0.17, -1, -0.09), (0.07, -1, 0.26), (-0.04, -1, 0.2, 0.0), 0.26, -0.09)
HIP = ((0.86, -0.86, -0.42), (-0.86, -0.42, 0.58), (-0.75, -0.35, 0.3, 0.2), 0.16, 0.03)
WAVE = ((0.9, -0.12, 0.3), (0.12, 1, 0.22), (0.08, 1, 0.06, 0.0), 0.05, 0.12)
POSES = [dict(L=DOWN, R=DOWN), dict(L=HIP, R=HIP), dict(L=DOWN, R=WAVE)]

arm = group('wrist', 'finger', 'metacarpal', 'lowerarm')
def shoe(heel, toe, ankle, floor):
    """A plain closed shoe around the line heel to toe; flat sole."""
    d = toe - heel; d[1] = 0; long = np.linalg.norm(d); d /= long; side = np.array([d[2], 0, -d[0]]); P, T, A, B = [], [], 30, 36
    q = np.linspace(0, 1, A + 1); u = 0.5 - 0.5 * np.cos(np.pi * q)                    # denser at both ends
    half = np.interp(u, [0, .06, .2, .45, .68, .85, .95, 1], [.18, .3, .37, .4, .5, .47, .32, .14])
    high = np.interp(u, [0, .06, .2, .33, .5, .7, .88, .96, 1], [.62, .9, 1.02, .98, .74, .54, .44, .36, .22])
    k = np.array([.25, .5, .25]); half[1:-1], high[1:-1] = np.convolve(half, k, 'valid'), np.convolve(high, k, 'valid')
    for a in range(A + 1):
        for b in range(B):
            t = 2 * np.pi * b / B; cx, cy = np.cos(t), np.sin(t); e = 0.72 if cy < 0 else 0.92
            X, Y = np.sign(cx) * abs(cx) ** e, np.sign(cy) * abs(cy) ** e
            m = 0.24; h = floor + (m + Y * (high[a] - m) if Y > 0 else m + Y * m)
            P.append(heel * [1, 0, 1] + d * u[a] * long + side * X * half[a] * (1 - 0.32 * max(Y, 0) ** 2) + [0, h, 0])
    for a in range(A):
        for b in range(B): p, r, c = a * B + b, a * B + (b + 1) % B, p + B if False else a * B + b + B; e = (a + 1) * B + (b + 1) % B; T += [[p, c, r], [r, c, e]]
    n = len(P); P += [np.mean(P[:B], 0), np.mean(P[A * B:n], 0)]
    for b in range(B): T += [[n, b, (b + 1) % B], [n + 1, A * B + (b + 1) % B, A * B + b]]
    P, T = np.array(P), np.array(T); v = np.einsum('ij,ij->', P[T[:, 0]], np.cross(P[T[:, 1]], P[T[:, 2]]))
    return P, T if v > 0 else T[:, ::-1]
out = []
for d in BUILDS:
    for arms in POSES:
        r = d; j = lambda n: r[rig['joints'][n + '____head']].mean(0)
        neckY, ankle, waist = j('neck01')[1], j('foot.L')[1], j('spine05')[1] + 0.1
        if not out:
            neckY, ankle, waist = j('neck01')[1], j('foot.L')[1], j('spine05')[1] - 0.05
            # Where one piece of clothing ends and the next begins: signed distances, so edges stay straight between points.
            m = r.copy(); m[:, 0] = np.abs(m[:, 0]); wr, el, sh = j('wrist.L'), j('lowerarm01.L'), j('upperarm01.L'); low, up = (wr - el) / np.linalg.norm(wr - el), (el - sh) / np.linalg.norm(el - sh)
            fore, whole = group('wrist', 'finger', 'metacarpal', 'lowerarm'), group('wrist', 'finger', 'metacarpal', 'lowerarm', 'upperarm')
            fw = step(0.15, 0.85, fore / np.maximum(whole, 1e-6)); along = fw * ((m - wr) @ low - 0.05) + (1 - fw) * ((m - el) @ up - np.linalg.norm(wr - el) - 0.05)
            limb = group('upperleg', 'lowerleg', 'foot', 'toe')
            FIELD = np.stack([r[:, 1] - waist, np.where(whole > 0.1, along, -9), np.where(np.abs(r[:, 0]) < 1.5, r[:, 1] - 0.42 * (j('neck01')[2] - r[:, 2]) - neckY + 0.12, -9), np.where(limb > 0.35, r[:, 1] - ankle, 9), whole], 1)
            REST = r.copy()
            keep = [f for f in F if max(r[i, 1] + 0.55 * (r[i, 2] - j('neck01')[2]) for i in f) < neckY + 0.42]
            print('waist', waist, 'neck', neckY, 'ankle', ankle, 'faces', len(keep))
        x, J = pose(r, arms); j = lambda n: J[n + '____head']
        skin = np.maximum(step(-0.04, 0.04, FIELD[:, 1]), step(-0.04, 0.04, FIELD[:, 2]))
        body = x.copy()                                                                     # the skin, with all its anatomy
        shirt = step(-0.08, 0.04, FIELD[:, 0]) * (1 - skin); trousers = (1 - step(-0.08, 0.04, FIELD[:, 0])) * (1 - skin)
        crotch = trousers * step(1.6, 0.6, np.abs(r[:, 0])) * step(-3.0, -1.4, r[:, 1] - waist)
        x = smooth(x, shirt * 0.9, 7); x = smooth(x, shirt * group('breast') * 0.9, 14) if len(out) >= 12 else x; x = smooth(x, trousers * 0.9, 9); x = smooth(x, crotch, 30); x = smooth(x, (1 - skin) * step(waist + 1.5, waist + 0.7, r[:, 1]) * step(waist - 1.5, waist - 0.8, r[:, 1]) * step(1.5, 0.9, np.abs(r[:, 0])), 30)
        # Cloth hangs: below the chest a shirt does not follow the waist, and it falls straight from the shoulder blades.
        trunkish = shirt * step(0.45, 0.1, FIELD[:, 4]); man = len(out) < 12; ys = np.linspace(waist - 0.3, j('upperarm01.L')[1] - 0.6, 26); sel = (trunkish > 0.6)
        def edge(v, y): m = sel & (np.abs(x[:, 1] - y) < 0.35); return np.max(v[m]) if m.any() else 0
        zc = j('spine02')[2]; W = np.array([edge(np.abs(x[:, 0]), y) for y in ys]); Bk = np.array([edge(zc - x[:, 2], y) for y in ys]); Fr = np.array([edge(x[:, 2] - zc, y) for y in ys])
        def even(a):
            for _ in range(3): a = np.convolve(np.pad(a, 2, 'edge'), [.1, .2, .4, .2, .1], 'valid')
            return a
        W, Bk, Fr = even(W), even(Bk), even(Fr)
        def hang(a, keepk): 
            o = a.copy()
            for i in range(len(a) - 2, -1, -1): o[i] = max(a[i], o[i + 1] * keepk)
            return np.convolve(np.pad(o, 2, 'edge'), [.1, .2, .4, .2, .1], 'valid')
        k = 0.99 if man else 0.972; Wk, Bkk, Frk = hang(W, k) / np.maximum(W, .1), hang(Bk, 0.985) / np.maximum(Bk, .1), hang(Fr, 0.99 if man else 0.982) / np.maximum(Fr, .1)
        f = lambda a: np.interp(x[:, 1], ys, a); low = step(j('upperarm01.L')[1] - 0.5, j('upperarm01.L')[1] - 1.5, x[:, 1]) * trunkish
        x[:, 0] *= 1 + (f(Wk) - 1) * low; dz = x[:, 2] - zc; x[:, 2] = zc + dz * (1 + (np.where(dz < 0, f(Bkk), f(Frk)) - 1) * low)
        n = normals(x, keep)
        hem = step(waist + 1.6, waist, r[:, 1]); cuff = step(ankle + 2.5, ankle + 0.3, r[:, 1])
        fold = np.sin(r[:, 1] * 9 + np.sin(r[:, 0] * 5) * 1.5 + r[:, 2] * 4)
        hipY, crotchY = x[rig['joints']['upperleg01.L____head']].mean(0)[1], x[(np.abs(r[:, 0]) < 0.12) & (r[:, 1] < waist) & (np.isin(np.arange(len(V)), used)) & (r[:, 1] > ankle + 3)][:, 1].min(); shX, shY = j('upperarm01.L')[0], j('upperarm01.L')[1]; ankY, kneeY = j('foot.L')[1], j('lowerleg01.L')[1]
        elbow = np.exp(-((x - j('lowerarm01.L')) ** 2).sum(1) / 0.5) + np.exp(-((x - j('lowerarm01.R')) ** 2).sum(1) / 0.5)
        knee = np.exp(-((x[:, 1] - j('lowerleg01.L')[1]) ** 2) / 0.5) + 0.8 * cuff
        amount = (shirt * 0.13 + trousers * (0.13 + 0.2 * cuff)) if not out else amount
        x += n * (shirt * (0.085 + 0.05 * step(neckY - 0.6, neckY - 2, r[:, 1]) + 0.07 * hem) + trousers * (0.13 + 0.2 * cuff))[:, None]
        # Feet disappear in shoes.
        extra = []
        for q in (1, -1):
            me = np.where((r[:, 1] < ankle + 0.05) & (np.sign(r[:, 0]) == q))[0]; p = body[me]; f0 = p[:, 1].min(); back, front = p[p[:, 2].argmin()], p[p[:, 2].argmax()]
            near_ankle = np.where((np.abs(r[:, 1] - ankle) < 0.25) & (np.sign(r[:, 0]) == q))[0]; top = body[near_ankle].mean(0)
            p = body[me]; back, front = p[np.argsort(p[:, 2])[:25]].mean(0), p[np.argsort(p[:, 2])[-25:]].mean(0); dirn = front - back; dirn[1] = 0; long = np.linalg.norm(dirn); dirn /= long
            heel = back * [1, 0, 1] - dirn * 0.06; toe = heel + dirn * (long + 0.2)
            extra.append(shoe(heel, toe, top, f0 - 0.05))
            t = np.clip((p[:, 2] - heel[2]) / (toe[2] - heel[2]), 0.1, 0.8); core = heel + dirn * (t * (toe[2] - heel[2]))[:, None]; core[:, 1] = f0 + 0.22
            pass
        floor = min(extra[0][0][:, 1].min(), extra[1][0][:, 1].min()); x[:, 1] -= floor; body[:, 1] -= floor
        for e in extra: e[0][:, 1] -= floor
        out.append((x, np.array([j('neck01')[0], j('neck01')[1] - floor, j('neck01')[2], shX, shY - floor, hipY - floor, crotchY - floor, kneeY - floor, ankY - floor]), extra, body))
        if len(out) == 1: hollow = shade(body, keep)

ids = sorted({i for f in keep for i in f}); at = {i: k for k, i in enumerate(ids)}
quads = [[at[i] for i in f] for f in keep]
# Close the neck hole.
edges = {(f[k], f[(k + 1) % len(f)]) for f in quads for k in range(len(f))}; rim = {a: b for a, b in edges if (b, a) not in edges}
loops = []
while rim:
    a = next(iter(rim)); L = [a]; b = rim.pop(a)
    while b != a and b in rim: L.append(b); b = rim.pop(b)
    loops.append(L)
print('open loops', [len(l) for l in loops])
tris = [t for f in quads for t in ([f[0], f[1], f[2]], [f[0], f[2], f[3]])[:len(f) - 2]]
P = [x[ids] * 10 for x, _, _, _ in out]                                                  # centimetres
S = [o[3][ids] * 10 for o in out]; RP = REST[ids]; HO = [float(hollow[i]) for i in ids]
L = [[*FIELD[i], 1, amount[i]] for i in ids]                                      # then: not a shoe, thickness of the cloth
for l in loops:
    c = len(L); L.append(list(np.mean([L[i] for i in l], 0))); P = [np.vstack([p, p[l].mean(0)]) for p in P]; S = [np.vstack([p, p[l].mean(0)]) for p in S]; RP = np.vstack([RP, RP[l].mean(0)])
    tris += [[l[(k + 1) % len(l)], l[k], c] for k in range(len(l))]
for q in (0, 1):
    a = len(L); L += [[-9, -9, -9, 9, 0, -1, 0]] * len(out[0][2][q][0]); tris += (out[0][2][q][1] + a).tolist()
    P = [np.vstack([p, o[2][q][0] * 10]) for p, o in zip(P, out)]; S = [np.vstack([p, o[2][q][0] * 10]) for p, o in zip(S, out)]; RP = np.vstack([RP, out[0][2][q][0]])
tris = np.array(tris, np.uint16); n = len(L)
with open(OUT, 'wb') as f:
    f.write(struct.pack('<4I', n, len(tris) * 3, len(BUILDS), len(POSES)))
    f.write(np.array([o * 10 for _, o, _, _ in out], '<f4').tobytes()); f.write(tris.astype('<u2').tobytes())
    for p in P: f.write(np.round(p * 100).astype('<i2').tobytes())
    for p in S: f.write(np.round(p * 100).astype('<i2').tobytes())
    HO += [0.0] * (n - len(HO)); L = [[*l, h, *rp] for l, h, rp in zip(L, HO, RP)]
    f.write(np.round(np.array(L) * 1000).astype('<i2').tobytes())
print('points', n, 'triangles', len(tris), 'height', P[0][:, 1].max(), 'neck', out[0][1] * 10)
