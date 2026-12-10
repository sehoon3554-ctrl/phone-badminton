# 관중(앉은 자세 5종) + 심판(주심/선심) + 머리 모양 변형 메시를 절차적으로 만들어 people.glb 로 내보낸다.
#
# 실행:  bpyenv/bin/python blender/people.py -- [--render 출력폴더] [--out glb경로]
#
# 만드는 방법
#  1) 몸을 SDF(부호 거리장) 기본 도형(타원체, 둥근 원뿔, 둥근 상자)의 부드러운 합집합(smooth min)으로 정의한다.
#  2) numpy 로 격자에서 SDF 를 계산하고 Surface Nets 로 매끈한 표면 메시를 뽑는다.
#  3) 블렌더 Decimate(Collapse)로 1.5~3k 삼각형까지 줄인다(머리·손은 버텍스 그룹으로 더 촘촘하게 보존).
#  4) 면마다 "부위 번호"(바지/셔츠/피부/머리카락/신발/검정/흰색/포인트)를 가장 가까운 도형으로 정하고,
#     버텍스 컬러 COLOR_0 에 굽는다:  R = 부위번호/7 (면 단위로 일정),  G = SDF 로 구한 앰비언트 오클루전,  B = 0.
#     → Three.js 에서 인스턴스마다 셔츠/바지/피부/머리 색을 바꿔 칠할 수 있다(js/assets/people.js).
#
# 좌표: 아래 코드는 Three.js 좌표(x 오른쪽, y 위, z 앞 = 코트 쪽)로 모델링하고 블렌더 좌표(x, -z, y)로 바꿔 넣는다.
#       glTF 내보내기에서 다시 Y-up 으로 바뀌므로 Three.js 에서 불러오면 사람은 로컬 +Z 를 바라본다.
#       원점 = 의자 앉는 면의 앞쪽 가운데. 앉는 면 높이는 바닥에서 0.45m(발바닥이 y = -0.45).
import sys, math, os
import numpy as np
import bpy, bmesh

ARGV = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
def arg(name, default=None):
    return ARGV[ARGV.index(name) + 1] if name in ARGV else default

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = arg('--out', os.path.join(HERE, '..', 'assets', 'models', 'people.glb'))
RENDER = arg('--render')
ONLY = arg('--only')            # 디버그: 특정 메시만
INV = arg('--inv', '1') == '1'
DF = float(arg('--df', '0'))
RES = float(arg('--res', '0.0055'))

# 부위 번호
PANTS, SHIRT, SKIN, HAIR, SHOE, DARK, WHITE, ACCENT, LIP = range(9)
NCAT = 15.0     # R = 부위번호 / 15

# ---------------------------------------------------------------- 작은 벡터 도우미
def V(*a): return np.array(a, dtype=np.float64)
def norm(v): return v / (np.linalg.norm(v) + 1e-12)
def rotX(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])      # +y 를 +z(앞) 쪽으로 기울임
def rotY(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
def rotZ(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])
def frame_from(zdir, yhint):
    """z 축이 zdir, y 축이 yhint 에 가장 가까운 회전행렬(열 = 로컬 축)."""
    z = norm(zdir); x = norm(np.cross(yhint, z)); y = np.cross(z, x)
    return np.stack([x, y, z], axis=1)

# ---------------------------------------------------------------- SDF 도형
class Prim:
    def __init__(s, label=0, k=0.02, detail=0.0, sub=False, clip=None):
        s.label, s.k, s.detail, s.sub, s.clip = label, k, detail, sub, clip
    def D(s, P):
        d = s.d(P)
        return d if s.clip is None else np.maximum(d, s.clip(P))
    def bbox(s): raise NotImplementedError

class Ellipsoid(Prim):
    def __init__(s, c, r, R=None, **kw):
        super().__init__(**kw); s.c = np.asarray(c, float); s.r = np.asarray(r, float); s.R = np.eye(3) if R is None else R
    def d(s, P):
        q = (P - s.c) @ s.R                 # 로컬 좌표
        k0 = np.linalg.norm(q / s.r, axis=1); k1 = np.linalg.norm(q / (s.r * s.r), axis=1)
        return k0 * (k0 - 1.0) / np.maximum(k1, 1e-9)
    def bbox(s): m = s.r.max(); return s.c - m, s.c + m

class Cone(Prim):                         # 둥근 원뿔(캡슐 반지름이 a→b 로 변함)
    def __init__(s, a, b, r1, r2, **kw):
        super().__init__(**kw); s.a = np.asarray(a, float); s.b = np.asarray(b, float); s.r1, s.r2 = r1, r2
    def d(s, P):
        a, b, r1, r2 = s.a, s.b, s.r1, s.r2
        ba = b - a; l2 = ba @ ba; rr = r1 - r2; a2 = l2 - rr * rr; il2 = 1.0 / l2
        pa = P - a; y = pa @ ba; z = y - l2
        xv = pa * l2 - y[:, None] * ba; x2 = np.einsum('ij,ij->i', xv, xv)
        y2 = y * y * l2; z2 = z * z * l2
        k = np.sign(rr) * rr * rr * x2
        out = (np.sqrt(x2 + z2) * il2 - r2)
        c1 = np.sign(z) * a2 * z2 > k
        c2 = np.sign(y) * a2 * y2 < k
        mid = (np.sqrt(x2 * a2 * il2) + y * rr) * il2 - r1
        res = np.where(c1, out, np.where(c2, np.sqrt(x2 + y2) * il2 - r1, mid))
        return res
    def bbox(s):
        m = max(s.r1, s.r2); return np.minimum(s.a, s.b) - m, np.maximum(s.a, s.b) + m

class RBox(Prim):                         # 둥근 상자
    def __init__(s, c, half, R=None, rad=0.005, **kw):
        super().__init__(**kw); s.c = np.asarray(c, float); s.h = np.asarray(half, float); s.R = np.eye(3) if R is None else R; s.rad = rad
    def d(s, P):
        q = np.abs((P - s.c) @ s.R) - (s.h - s.rad)
        return np.linalg.norm(np.maximum(q, 0), axis=1) + np.minimum(q.max(axis=1), 0) - s.rad
    def bbox(s): m = np.linalg.norm(s.h); return s.c - m, s.c + m

class Paint:                              # 모양은 안 바꾸고 부위 번호만 덮어쓰는 칠(눈, 눈썹 등)
    def __init__(s, prim, label, only=None): s.p, s.label, s.only = prim, label, only

def smin(a, b, k):
    if k <= 0: return np.minimum(a, b)
    h = np.maximum(k - np.abs(a - b), 0.0) / k
    return np.minimum(a, b) - h * h * k * 0.25

class Body:
    def __init__(s): s.prims, s.paints, s.cuts = [], [], []
    def add(s, p): s.prims.append(p); return p
    def sdf(s, P):
        d = None
        for p in s.prims:
            lo, hi = p.bbox(); m = p.k + 0.03       # 도형 상자 밖은 계산 생략(빠르게)
            inb = np.all((P > lo - m) & (P < hi + m), axis=1)
            di = np.ones(len(P))
            if inb.any(): di[inb] = p.D(P[inb])
            if p.sub: d = -smin(-d, di, p.k); continue        # 부드러운 빼기(눈구멍 등)
            d = di if d is None else smin(d, di, p.k)
        for c in s.cuts:                   # 잘라내기(평면 등): max(d, c(P))
            d = np.maximum(d, c(P))
        return d
    def bbox(s):
        lo = np.array([1e9] * 3); hi = -lo
        for p in s.prims:
            a, b = p.bbox(); lo = np.minimum(lo, a); hi = np.maximum(hi, b)
        return lo - 0.03, hi + 0.03

# ---------------------------------------------------------------- Surface Nets
def surface_nets(body, res):
    lo, hi = body.bbox()
    xs = np.arange(lo[0], hi[0] + res, res); ys = np.arange(lo[1], hi[1] + res, res); zs = np.arange(lo[2], hi[2] + res, res)
    nx, ny, nz = len(xs), len(ys), len(zs)
    G = np.stack(np.meshgrid(xs, ys, zs, indexing='ij'), axis=-1).reshape(-1, 3)
    F = np.empty(len(G))
    CH = 400000
    for i in range(0, len(G), CH): F[i:i + CH] = body.sdf(G[i:i + CH])
    F = F.reshape(nx, ny, nz)
    ncell = (nx - 1) * (ny - 1) * (nz - 1)
    acc = np.zeros((ncell, 3)); cnt = np.zeros(ncell)
    def cid(i, j, k): return (i * (ny - 1) + j) * (nz - 1) + k
    quads = []
    org = np.array([xs[0], ys[0], zs[0]])
    for ax in range(3):
        sl0 = [slice(None)] * 3; sl1 = [slice(None)] * 3
        sl0[ax] = slice(0, -1); sl1[ax] = slice(1, None)
        f0 = F[tuple(sl0)]; f1 = F[tuple(sl1)]
        m = (f0 < 0) != (f1 < 0)
        I = np.argwhere(m)
        a0 = f0[m]; a1 = f1[m]
        t = a0 / (a0 - a1)
        pts = org + I * res; pts[:, ax] += t * res
        # 이 모서리를 공유하는 4개 셀
        o = [d for d in range(3) if d != ax]
        offs = [(0, 0), (1, 0), (1, 1), (0, 1)]
        cells = []
        for (du, dv) in offs:
            C = I.copy(); C[:, o[0]] -= du; C[:, o[1]] -= dv
            cells.append(C)
        valid = np.ones(len(I), bool)
        for C in cells:
            valid &= (C[:, 0] >= 0) & (C[:, 1] >= 0) & (C[:, 2] >= 0) & (C[:, 0] < nx - 1) & (C[:, 1] < ny - 1) & (C[:, 2] < nz - 1)
        for C in cells:
            ok = (C[:, 0] >= 0) & (C[:, 1] >= 0) & (C[:, 2] >= 0) & (C[:, 0] < nx - 1) & (C[:, 1] < ny - 1) & (C[:, 2] < nz - 1)
            ids = cid(C[ok, 0], C[ok, 1], C[ok, 2])
            np.add.at(acc, ids, pts[ok]); np.add.at(cnt, ids, 1)
        q = np.stack([cid(C[valid, 0], C[valid, 1], C[valid, 2]) for C in cells], axis=1)
        flip = (a0[valid] < 0)
        q[flip] = q[flip][:, ::-1]
        quads.append(q)
    quads = np.concatenate(quads)
    used = np.unique(quads)
    remap = -np.ones(ncell, np.int64); remap[used] = np.arange(len(used))
    verts = acc[used] / cnt[used][:, None]
    faces = remap[quads]
    # 표면으로 투영(뉴턴 2회)
    for _ in range(2):
        d = body.sdf(verts); g = grad(body, verts)
        verts = verts - d[:, None] * g
    # 면 방향 맞추기(SDF 기울기와 같은 쪽)
    v = verts[faces]
    n = np.cross(v[:, 2] - v[:, 0], v[:, 3] - v[:, 1])
    gc = grad(body, v.mean(axis=1))
    bad = np.einsum('ij,ij->i', n, gc) < 0
    faces[bad] = faces[bad][:, ::-1]
    return verts, faces

def grad(body, P, e=1e-3):
    g = np.zeros_like(P)
    for a in range(3):
        d = np.zeros(3); d[a] = e
        g[:, a] = body.sdf(P + d) - body.sdf(P - d)
    return g / (np.linalg.norm(g, axis=1, keepdims=True) + 1e-12)

def labels_at(body, P):
    best = np.full(len(P), 1e9); lab = np.zeros(len(P), int)
    for p in body.prims:
        if p.sub: continue
        d = p.D(P)
        better = d < best
        best = np.where(better, d, best); lab = np.where(better, p.label, lab)
    for pt in body.paints:
        inside = pt.p.d(P) < 0
        if pt.only is not None: inside &= (lab == pt.only)  # 특정 부위 위에만 칠함(넥타이 위는 X)
        lab = np.where(inside, pt.label, lab)
    return lab

NC = 9
def scores_at(body, P):
    """부위별 점수(작을수록 그 부위). 꼭짓점마다 저장해 두면 셰이더가 픽셀마다 가장 작은 부위를 골라
    경계가 삼각형 안을 가로지르는 매끈한 선이 된다(면 단위 지그재그 없음)."""
    S = np.full((len(P), NC), 0.05)
    for p in body.prims:
        if p.sub: continue
        S[:, p.label] = np.minimum(S[:, p.label], p.D(P))
    for pt in body.paints:
        smin_all = S.min(axis=1)
        d = pt.p.d(P)
        if pt.only is not None: d = np.maximum(d, (S[:, pt.only] - smin_all) * 4 - 0.002)
        S[:, pt.label] = np.minimum(S[:, pt.label], smin_all + d)
    return np.clip(S, -0.05, 0.05)

def detail_at(body, P):
    best = np.full(len(P), 1e9); det = np.zeros(len(P))
    for p in body.prims:
        if p.sub: continue
        d = p.D(P); better = d < best
        best = np.where(better, d, best); det = np.where(better, p.detail, det)
    return det

def ao_at(body, P, N):
    occ = np.zeros(len(P)); w = 1.0
    for h in (0.012, 0.025, 0.045, 0.07, 0.10):
        d = body.sdf(P + N * h)
        occ += w * np.maximum(h - d, 0) / h; w *= 0.6
    return np.clip(1.0 - 0.45 * occ, 0.35, 1.0)

# ---------------------------------------------------------------- 사람 만들기
SEAT_FLOOR = -0.45

def head_parts(b, H, R, hair=True, female=False):
    """머리: 중심 H, 회전 R(열=로컬축). 기본 짧은 머리카락 포함."""
    L = lambda v: H + R @ np.asarray(v, float)
    b.add(Ellipsoid(L((0, 0.012, -0.004)), (0.074, 0.093, 0.094), R, label=SKIN, k=0.0, detail=1))        # 두개골
    for sx in (-1, 1):
        b.add(Ellipsoid(L((sx * 0.034, -0.022, 0.066)), (0.022, 0.018, 0.016), R, label=SKIN, k=0.03, detail=1))   # 광대
    b.add(Ellipsoid(L((0, -0.04, 0.022)), (0.06, 0.05, 0.068), R, label=SKIN, k=0.035, detail=1))      # 턱/뺨
    b.add(Ellipsoid(L((0, -0.072, 0.045)), (0.03, 0.022, 0.03), R, label=SKIN, k=0.03, detail=1))         # 턱끝
    b.add(Cone(L((0, 0.006, 0.086)), L((0, -0.03, 0.106)), 0.011, 0.016, label=SKIN, k=0.012, detail=1))  # 코
    for sx in (-1, 1):
        b.add(Ellipsoid(L((sx * 0.074, -0.006, -0.008)), (0.012, 0.028, 0.019), R, label=SKIN, k=0.01, detail=1))  # 귀
        b.add(Ellipsoid(L((sx * 0.03, 0.022, 0.081)), (0.022, 0.009, 0.012), R, label=SKIN, k=0.02, detail=1))    # 눈두덩
        b.add(Ellipsoid(L((sx * 0.031, 0.006, 0.097)), (0.019, 0.011, 0.014), R, label=SKIN, k=0.014, sub=True))  # 눈구멍
        b.paints.append(Paint(Ellipsoid(L((sx * 0.031, 0.006, 0.09)), (0.0135, 0.0078, 0.03), R), DARK))         # 눈
        b.paints.append(Paint(Ellipsoid(L((sx * 0.032, 0.027, 0.09)), (0.019, 0.0055, 0.03), R), HAIR))          # 눈썹
    b.paints.append(Paint(Ellipsoid(L((0, -0.058, 0.088)), (0.022, 0.0065, 0.03), R), ACCENT_LIP))            # 입
    if hair:
        b.add(Ellipsoid(L((0, 0.034, -0.02)), (0.083, 0.094, 0.102), R, label=HAIR, k=0.008, detail=1))       # 짧은 머리
        b.add(Ellipsoid(L((0, 0.072, 0.045)), (0.07, 0.03, 0.05), R, label=HAIR, k=0.02, detail=1))          # 앞머리 볼륨
        for sx in (-1, 1):
            b.add(Ellipsoid(L((sx * 0.07, 0.0, -0.012)), (0.014, 0.04, 0.03), R, label=HAIR, k=0.012, detail=1))  # 구레나룻
    return H

ACCENT_LIP = LIP

def build_person(pose, outfit='tee'):
    """pose: dict. outfit: 'tee' (관중) | 'suit' (심판)."""
    b = Body()
    a = math.radians(pose.get('lean', -6))          # 상체 앞으로 기울기(음수 = 뒤로 기댐)
    Rs = rotX(a) @ rotY(math.radians(pose.get('twist', 0)))
    pc = V(0, 0.115, -0.205) + V(*pose.get('pelvis_off', (0, 0, 0)))
    S = lambda v: pc + Rs @ np.asarray(v, float)
    suit = outfit == 'suit'
    bulk = 1.04 if suit else 1.0
    # 몸통
    b.add(Ellipsoid(S((0, 0, -0.005)), (0.162, 0.108, 0.128), Rs, label=PANTS, k=0.0))                 # 골반·엉덩이
    b.add(Ellipsoid(S((0, 0.16, 0.0)), (0.143 * bulk, 0.125, 0.112 * bulk), Rs, label=SHIRT, k=0.07))  # 배
    b.add(Ellipsoid(S((0, 0.318, 0.004)), (0.168 * bulk, 0.15, 0.112 * bulk), Rs, label=SHIRT, k=0.07))  # 가슴
    b.add(Ellipsoid(S((0, 0.255, 0.07)), (0.125, 0.09, 0.05), Rs, label=SHIRT, k=0.06))               # 가슴 앞 볼륨
    nb = S((0, 0.452, -0.012))
    sh = [S((sx * 0.183, 0.418, -0.008)) for sx in (-1, 1)]
    for p in sh:
        b.add(Cone(nb, p, 0.058, 0.06 * bulk, label=SHIRT, k=0.05))                                    # 승모근·어깨
        b.add(Ellipsoid(p + Rs @ V(0, -0.01, 0), (0.07 * bulk, 0.065, 0.068), Rs, label=SHIRT, k=0.04))  # 삼각근
    Rh = Rs @ rotX(math.radians(pose.get('head_pitch', 4))) @ rotY(math.radians(pose.get('head_yaw', 0)))
    Rh = rotX(math.radians(pose.get('head_world_pitch', 0))) @ Rh if 'head_world_pitch' in pose else Rh
    neck_top = nb + Rh @ V(0, 0.095, 0.012)
    b.add(Cone(nb + Rs @ V(0, -0.02, 0), neck_top, 0.056, 0.05, label=SKIN, k=0.025, detail=0.6))   # 목
    H = neck_top + Rh @ V(0, 0.085, 0.012)
    head_parts(b, H, Rh)
    if suit:
        b.add(Ellipsoid(S((0, 0.06, 0.0)), (0.17, 0.085, 0.137), Rs, label=SHIRT, k=0.03))           # 재킷 아랫단
        front = 0.118
        b.add(Cone(S((0, 0.45, 0.04)), S((0, 0.43, 0.075)), 0.05, 0.042, label=WHITE, k=0.02, detail=0.7))           # 셔츠 칼라
        b.add(Ellipsoid(S((0, 0.33, front + 0.004)), (0.017, 0.075, 0.01), Rs @ rotZ(0), label=ACCENT, k=0.004, detail=1))  # 넥타이
        b.add(Ellipsoid(S((0, 0.41, front - 0.004)), (0.013, 0.012, 0.012), Rs, label=ACCENT, k=0.003, detail=1))        # 매듭
        # 셔츠가 보이는 V 자(가슴 앞쪽에서 |x| < (y-y0)*0.45 인 곳)
        def vpaint(P, pc=pc, Rs=Rs):
            q = (P - pc) @ Rs
            return np.maximum(np.abs(q[:, 0]) - (q[:, 1] - 0.3) * 0.32, np.maximum(0.06 - q[:, 2], q[:, 1] - 0.47))
        class _F:      # Paint 에 쓰는 함수형 도형
            def __init__(s, f): s.f = f
            def d(s, P): return s.f(P)
        b.paints.insert(0, Paint(_F(vpaint), WHITE, only=SHIRT))
    # 다리
    for i, sx in enumerate((-1, 1)):
        hip = S((sx * 0.088, -0.015, 0.03))
        knee = V(*pose['knee'][i]); ankle = V(*pose['ankle'][i])
        b.add(Cone(hip, knee, 0.09, 0.06, label=PANTS, k=0.04))
        b.add(Ellipsoid(hip + (knee - hip) * 0.35 + V(0, 0.005, 0), (0.088, 0.075, 0.14), frame_from(knee - hip, V(0, 1, 0)), label=PANTS, k=0.04))   # 허벅지 볼륨
        b.add(Cone(knee, ankle, 0.053, 0.037, label=PANTS, k=0.025))
        calf = knee + (ankle - knee) * 0.33 + V(0, 0, -0.018)
        b.add(Ellipsoid(calf, (0.05, 0.085, 0.05), frame_from(V(0, 0, 1), norm(knee - ankle)), label=PANTS, k=0.04))
        fyaw = pose.get('foot_yaw', (0.12, -0.12))[i] * -sx
        Rf = rotY(math.radians(sx * 8))
        toe_dir = Rf @ V(0, 0, 1)
        sc = V(ankle[0] + toe_dir[0] * 0.055, SEAT_FLOOR + 0.04, ankle[2] + toe_dir[2] * 0.055)
        b.add(Ellipsoid(sc, (0.047, 0.04, 0.122), Rf, label=SHOE, k=0.035))
        b.add(Cone(ankle, V(ankle[0], SEAT_FLOOR + 0.05, ankle[2] - 0.02), 0.038, 0.042, label=SHOE, k=0.03))
        b.add(RBox(V(sc[0], SEAT_FLOOR + 0.008, sc[2] + 0.004), (0.045, 0.009, 0.115), Rf, rad=0.008, label=SHOE, k=0.02))  # 밑창
    # 팔
    for i, sx in enumerate((-1, 1)):
        shp = sh[i] + Rs @ V(sx * 0.012, -0.01, 0)
        el = V(*pose['elbow'][i]); wr = V(*pose['wrist'][i]); tip = V(*pose['hand'][i])
        palm = norm(V(*pose.get('palm', [(0, -1, 0), (0, -1, 0)])[i]))
        if suit:
            b.add(Cone(shp, el, 0.058, 0.047, label=SHIRT, k=0.03))
            b.add(Cone(el, wr + norm(el - wr) * 0.012, 0.047, 0.038, label=SHIRT, k=0.02))
            b.add(Cone(wr + norm(el - wr) * 0.02, wr, 0.031, 0.029, label=WHITE, k=0.0))   # 셔츠 소매 끝
        else:
            b.add(Cone(shp, el, 0.049, 0.037, label=SKIN, k=0.03, detail=0.3))
            mid = shp + (el - shp) * 0.5
            b.add(Cone(shp, mid, 0.06, 0.054, label=SHIRT, k=0.006))                        # 반팔 소매
            b.add(Cone(el, wr, 0.037, 0.027, label=SKIN, k=0.025, detail=0.4))
            b.add(Ellipsoid(el + (wr - el) * 0.3, (0.043, 0.04, 0.075), frame_from(wr - el, palm), label=SKIN, k=0.03, detail=0.4))
        d = norm(tip - wr)
        Rhd = frame_from(d, palm)
        b.add(Ellipsoid(wr + d * 0.045, (0.041, 0.019, 0.05), Rhd, label=SKIN, k=0.022, detail=1))      # 손바닥
        curl = pose.get('curl', 0.25)
        for fi, fx in enumerate((-0.024, -0.008, 0.008, 0.023)):                                       # 손가락 4개
            base = wr + d * 0.088 + Rhd[:, 0] * fx
            ln = (0.07, 0.078, 0.074, 0.058)[fi] if sx > 0 else (0.058, 0.074, 0.078, 0.07)[fi]
            tipd = norm(d * math.cos(curl) + Rhd[:, 1] * math.sin(curl))
            b.add(Cone(base, base + tipd * ln * 0.75, 0.0098, 0.0082, label=SKIN, k=0.009, detail=1))
        side = Rhd[:, 0] * (-sx) * pose.get('thumb_side', 1)
        b.add(Cone(wr + d * 0.02 + side * 0.026 + Rhd[:, 1] * 0.006, wr + d * 0.075 + side * 0.046 + Rhd[:, 1] * 0.012, 0.014, 0.01, label=SKIN, k=0.012, detail=1))  # 엄지
    for p in pose.get('props', []):
        b.add(p)
    return b, H, Rh

# ---------------------------------------------------------------- 자세
def mirror(p): return (-p[0], p[1], p[2])
def pair(r): return [mirror(r), r]       # [왼쪽(-x), 오른쪽(+x)]
LEGS = dict(knee=pair((0.105, 0.095, 0.235)), ankle=pair((0.125, -0.36, 0.26)))

POSES = {}
POSES['spectator_sit'] = dict(LEGS, lean=-6, head_pitch=6,
    elbow=pair((0.215, 0.28, -0.13)), wrist=pair((0.155, 0.165, 0.085)), hand=pair((0.14, 0.15, 0.18)),
    palm=pair((0.25, -1, 0.1)))
POSES['spectator_clap'] = dict(LEGS, lean=2, head_pitch=0,
    elbow=pair((0.235, 0.29, -0.06)), wrist=pair((0.05, 0.37, 0.085)), hand=pair((0.018, 0.45, 0.12)),
    palm=[(1, 0, 0), (-1, 0, 0)], thumb_side=-1)
POSES['spectator_cheer'] = dict(LEGS, lean=-2, head_pitch=-12,
    elbow=pair((0.31, 0.76, -0.17)), wrist=pair((0.29, 1.0, -0.12)), hand=pair((0.285, 1.09, -0.11)),
    palm=pair((0, 0, 1)))
POSES['spectator_lean'] = dict(lean=30, head_pitch=-28, pelvis_off=(0, 0, 0.0),
    knee=pair((0.115, 0.12, 0.235)), ankle=pair((0.13, -0.355, 0.235)),
    elbow=pair((0.125, 0.205, 0.215)), wrist=pair((0.04, 0.33, 0.265)), hand=pair((0.0, 0.39, 0.28)),
    palm=[(1, 0, 0.2), (-1, 0, 0.2)], thumb_side=-1)
_phone_R = rotX(math.radians(-12)) @ rotY(math.radians(8))
POSES['spectator_phone'] = dict(LEGS, lean=4, head_pitch=-4,
    elbow=[(-0.215, 0.28, -0.13), (0.2, 0.45, 0.07)], wrist=[(-0.155, 0.165, 0.085), (0.085, 0.6, 0.27)],
    hand=[(-0.14, 0.15, 0.18), (0.06, 0.685, 0.29)],
    palm=[(0.25, -1, 0.1), (-0.3, 0, -1)],
    props=[RBox((0.04, 0.665, 0.315), (0.037, 0.076, 0.0045), _phone_R, rad=0.004, label=DARK, k=0.0, detail=1)])
POSES['official_umpire_sit'] = dict(LEGS, lean=-2, head_pitch=14,
    elbow=pair((0.22, 0.29, -0.09)), wrist=pair((0.135, 0.215, 0.07)), hand=pair((0.12, 0.225, 0.155)),
    palm=[(0.6, -0.8, 0), (-0.6, -0.8, 0)],
    props=[RBox((0, 0.205, 0.115), (0.125, 0.0065, 0.09), rotX(math.radians(-25)), rad=0.006, label=DARK, k=0.0, detail=1)])
POSES['official_judge_sit'] = dict(LEGS, lean=-1, head_pitch=2,
    elbow=pair((0.22, 0.29, -0.06)), wrist=pair((0.13, 0.17, 0.145)), hand=pair((0.115, 0.145, 0.23)),
    palm=pair((0.2, -1, 0.1)))
# 무릎 위 자세(선심): 무릎을 붙인 모양
POSES['official_judge_sit']['knee'] = pair((0.09, 0.115, 0.235))
POSES['official_judge_sit']['ankle'] = pair((0.1, -0.355, 0.255))

# 태블릿 화면(흰/밝은 회색) 칠
def umpire_paints(b):
    b.paints.append(Paint(RBox((0, 0.212, 0.112), (0.112, 0.01, 0.078), rotX(math.radians(-25)), rad=0.002), WHITE))

# ---------------------------------------------------------------- 머리 모양 변형(머리 로컬 좌표, 머리 중심 = 원점)
def hair_variant(name):
    b = Body(); I = np.eye(3)
    face_open = lambda zf, yf: (lambda P: np.minimum(P[:, 2] - zf, yf - P[:, 1]))   # 얼굴 앞(아래쪽) 비우기
    if name == 'hair_long':      # 어깨 위 단발/긴 머리
        fo = face_open(0.035, 0.058)
        b.add(Ellipsoid((0, 0.034, -0.018), (0.087, 0.099, 0.107), I, label=HAIR, k=0.0, detail=1, clip=fo))
        b.add(Ellipsoid((0, -0.05, -0.05), (0.09, 0.1, 0.072), I, label=HAIR, k=0.05, detail=1, clip=fo))
        b.add(Ellipsoid((0, -0.115, -0.055), (0.082, 0.055, 0.058), I, label=HAIR, k=0.05, detail=1, clip=fo))
        for sx in (-1, 1):
            b.add(Ellipsoid((sx * 0.07, -0.05, 0.0), (0.03, 0.085, 0.055), I, label=HAIR, k=0.04, detail=1, clip=fo))
    elif name == 'hair_pony':    # 묶은 머리
        b.add(Ellipsoid((0, 0.036, -0.02), (0.085, 0.096, 0.103), I, label=HAIR, k=0.0, detail=1, clip=face_open(0.02, 0.045)))
        b.add(Ellipsoid((0, 0.025, -0.115), (0.033, 0.03, 0.03), I, label=HAIR, k=0.02, detail=1))
        b.add(Cone((0, 0.005, -0.135), (0, -0.15, -0.145), 0.028, 0.012, label=HAIR, k=0.03, detail=1))
    elif name == 'hair_cap':     # 야구모자(모자 색 = 셔츠 색 채널)
        b.add(Ellipsoid((0, 0.04, -0.012), (0.087, 0.086, 0.103), I, label=SHIRT, k=0.0, detail=1, clip=lambda P: 0.014 - P[:, 1]))
        b.add(Ellipsoid((0, 0.124, -0.012), (0.012, 0.008, 0.012), I, label=SHIRT, k=0.006, detail=1))     # 꼭지 단추
        b.add(Ellipsoid((0, 0.026, 0.095), (0.08, 0.0065, 0.075), rotX(math.radians(-8)), label=SHIRT, k=0.012, detail=1,
                        clip=lambda P: 0.03 - P[:, 2]))                                                    # 챙
    return b

# ---------------------------------------------------------------- 블렌더 메시 만들기
def to_blender(P): return np.stack([P[:, 0], -P[:, 2], P[:, 1]], axis=1)
def from_blender(P): return np.stack([P[:, 0], P[:, 2], -P[:, 1]], axis=1)

def _warp_r(r, R0, s, R1, inv=False):
    # 반지름 방향 구간별 선형 확대(머리·손 주변을 크게 만든 뒤 줄이면, Decimate 가 그 부분에 삼각형을 더 남긴다)
    a, b = (R0, s * R0) if not inv else (s * R0, R0)
    c = R1
    out = np.where(r < a, r * (b / a), np.where(r < c, b + (r - a) * (c - b) / (c - a), r))
    return out

def warp(P, centres, inv=False):
    P = P.copy()
    seq = centres if not inv else centres[::-1]
    for (c, R0, s, R1) in seq:
        d = P - c; r = np.linalg.norm(d, axis=1) + 1e-12
        P = c + d * (_warp_r(r, R0, s, R1, inv) / r)[:, None]
    return P

_NETS = {}
def make_object(name, body, target_tris, res=RES, detail_factor=4.0, warps=()):
    import time; t0 = time.time()
    key = name.replace('_lod1', '')
    if key not in _NETS: _NETS[key] = surface_nets(body, res)     # 같은 몸으로 LOD 여러 개 만들 때 재사용
    verts, faces = _NETS[key]; print('  nets', round(time.time() - t0, 1), flush=True)
    me = bpy.data.meshes.new(name)
    me.from_pydata(to_blender(warp(verts, warps)).tolist(), [], faces.tolist())
    me.update()
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    vg = ob.vertex_groups.new(name='detail')
    det = detail_at(body, verts)
    for i, w in enumerate(det):
        if w > 0: vg.add([i], float(w), 'REPLACE')
    tris0 = len(faces) * 2
    mod = ob.modifiers.new('dec', 'DECIMATE'); mod.decimate_type = 'COLLAPSE'
    mod.ratio = target_tris / tris0
    if DF > 0: mod.vertex_group = 'detail'; mod.vertex_group_factor = DF; mod.invert_vertex_group = INV
    mod.use_collapse_triangulate = True
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.modifier_apply(modifier='dec')
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bmesh.ops.dissolve_degenerate(bm, dist=1e-5, edges=bm.edges[:])
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    if warps:   # 확대했던 것을 되돌리고 표면에 다시 붙이기
        Q = from_blender(np.array([v.co[:] for v in bm.verts]))
        Q = warp(Q, warps, inv=True)
        Q = Q - body.sdf(Q)[:, None] * grad(body, Q)
        for v, q in zip(bm.verts, to_blender(Q)): v.co = q
    bm.to_mesh(me); bm.free()
    ob.vertex_groups.clear()
    me.validate(clean_customdata=False)
    me.shade_smooth() if hasattr(me, 'shade_smooth') else None
    for p in me.polygons: p.use_smooth = True
    # 부위 번호 + AO 굽기
    nv = len(me.vertices)
    co = np.zeros(nv * 3); me.vertices.foreach_get('co', co); co = from_blender(co.reshape(-1, 3))
    nrm = grad(body, co)
    ao = ao_at(body, co, nrm)
    S = scores_at(body, co).astype(np.float32)
    for k in range(3):
        at = me.attributes.new(f'_s{k}', 'FLOAT_VECTOR', 'POINT')
        at.data.foreach_set('vector', S[:, 3 * k:3 * k + 3].ravel())
    at = me.attributes.new('_ao', 'FLOAT', 'POINT'); at.data.foreach_set('value', ao.astype(np.float32))
    print(f'{name}: surface-nets {tris0} tris -> {len(me.polygons)} tris, {nv} verts', flush=True)
    return ob

def mat4_three(H, R):
    M = np.eye(4); M[:3, :3] = R; M[:3, 3] = H
    return [float(x) for x in M.T.ravel()]          # 열 우선(Matrix4.fromArray)

def build_all():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    objs = []
    for name, pose in POSES.items():
        if ONLY and ONLY != name: continue
        suit = name.startswith('official')
        b, H, Rh = build_person(pose, 'suit' if suit else 'tee')
        if name == 'official_umpire_sit': umpire_paints(b)
        ws = [(H, 0.125, 2.0, 0.42)] + [(V(*h) , 0.06, 1.5, 0.16) for h in pose['hand']]
        ob = make_object(name, b, 5000 if suit else 4300, warps=ws)
        ob['headMatrix'] = mat4_three(H, Rh)        # 머리 변형 메시를 붙일 위치(Three.js 좌표)
        objs.append(ob)
        if not suit:   # 멀리 있는 관중용 저해상도(LOD1)
            ws1 = [(H, 0.125, 1.6, 0.42)]
            ob1 = make_object(name + '_lod1', b, 1200, warps=ws1); ob1['headMatrix'] = ob['headMatrix']; objs.append(ob1)
    for hv in ('hair_long', 'hair_pony', 'hair_cap'):
        if ONLY and ONLY != hv: continue
        objs.append(make_object(hv, hair_variant(hv), 400, res=0.004, detail_factor=0))
    return objs

def export(path):
    path = os.path.abspath(path)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_apply=True, export_materials='NONE',
                              export_vertex_color='NONE', export_attributes=True, export_texcoords=False,
                              export_extras=True, export_yup=True, export_normals=True)
    print('exported', path, os.path.getsize(path), 'bytes')

# ---------------------------------------------------------------- 미리보기 렌더(Cycles)
PALETTES = [
    dict(shirt='#c0392b', pants='#2b3442', skin='#e0ac69', hair='#2a1b12'),
    dict(shirt='#f1f1ee', pants='#3a4a6b', skin='#f3cfa8', hair='#6b4423'),
    dict(shirt='#1f4e8c', pants='#1d1d22', skin='#8d5524', hair='#111111'),
    dict(shirt='#2f8f5b', pants='#5b4a3a', skin='#c68642', hair='#0d0d0d'),
    dict(shirt='#f2c14e', pants='#26303d', skin='#ffdbac', hair='#b5884f'),
]
SUIT = dict(shirt='#1b2a4a', pants='#20242c', skin='#e0ac69', hair='#2a2420', accent='#7a1f2b')

def hex2lin(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c] + [1]

def people_material(pal):
    """미리보기 렌더용: 부위 점수(_s0.._s2) 중 가장 작은 부위의 색 × AO (Three.js 셰이더와 같은 규칙)"""
    m = bpy.data.materials.new('pm'); m.use_nodes = True
    nt = m.node_tree; bsdf = nt.nodes['Principled BSDF']; N = nt.nodes; Lk = nt.links.new
    sk = hex2lin(pal['skin'])
    lip = [c * f for c, f in zip(sk[:3], (0.62, 0.38, 0.38))] + [1]
    cols = [hex2lin(pal['pants']), hex2lin(pal['shirt']), sk, hex2lin(pal['hair']), hex2lin('#1c1c1e'), hex2lin('#0e0e10'),
            hex2lin('#e4e4e2'), hex2lin(pal.get('accent', '#7a1f2b')), lip]
    sv = []
    for k in range(3):
        at = N.new('ShaderNodeAttribute'); at.attribute_type = 'GEOMETRY'; at.attribute_name = f'_s{k}'
        sp = N.new('ShaderNodeSeparateXYZ'); Lk(at.outputs['Vector'], sp.inputs[0]); sv += [sp.outputs[i] for i in range(3)]
    best = sv[0]
    rgb = N.new('ShaderNodeRGB'); rgb.outputs[0].default_value = cols[0]; col = rgb.outputs[0]
    for i in range(1, NC):
        lt = N.new('ShaderNodeMath'); lt.operation = 'LESS_THAN'; Lk(sv[i], lt.inputs[0]); Lk(best, lt.inputs[1])
        mn = N.new('ShaderNodeMath'); mn.operation = 'MINIMUM'; Lk(sv[i], mn.inputs[0]); Lk(best, mn.inputs[1]); best = mn.outputs[0]
        rgb = N.new('ShaderNodeRGB'); rgb.outputs[0].default_value = cols[i]
        mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; Lk(lt.outputs[0], mx.inputs[0]); Lk(col, mx.inputs[6]); Lk(rgb.outputs[0], mx.inputs[7])
        col = mx.outputs[2]
    ao = N.new('ShaderNodeAttribute'); ao.attribute_type = 'GEOMETRY'; ao.attribute_name = '_ao'
    mul = N.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs[0].default_value = 1
    Lk(col, mul.inputs[6]); Lk(ao.outputs['Fac'], mul.inputs[7])
    Lk(mul.outputs[2], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.75
    return m

def render(objs, outdir):
    os.makedirs(outdir, exist_ok=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.samples = int(arg('--spp', '24')); sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = 1280, 720
    sc.cycles.device = 'CPU'
    world = bpy.data.worlds.new('w'); sc.world = world; world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[1].default_value = 0.6
    world.node_tree.nodes['Background'].inputs[0].default_value = (0.75, 0.8, 0.9, 1)
    byname = {o.name: o for o in objs}
    people = [n for n in POSES]
    hairs = {'hair_long': 1, 'hair_pony': 4, 'hair_cap': 3}
    from mathutils import Matrix
    for i, n in enumerate(people):
        if n not in byname: continue
        o = byname[n]; o.location.x = (i - (len(people) - 1) / 2) * 0.72
        pal = SUIT if n.startswith('official') else PALETTES[i % len(PALETTES)]
        o.data.materials.append(people_material(pal))
        if n + '_lod1' in byname:   # LOD1 은 뒷줄(1.3m 뒤)에 같은 색으로
            l1 = byname[n + '_lod1']; l1.location = (o.location.x, 1.3, 0); l1.data.materials.append(o.data.materials[0])
    # 머리 모양 변형을 몇 사람 머리에 얹어 보기
    for hv, pi in hairs.items():
        if hv not in byname: continue
        tgt = byname.get(people[pi]); hob = byname[hv]
        hob.data.materials.append(people_material(PALETTES[pi % len(PALETTES)]))
        M = np.array(tgt['headMatrix']).reshape(4, 4).T     # Three 좌표
        C = np.array([[1, 0, 0, 0], [0, 0, -1, 0], [0, 1, 0, 0], [0, 0, 0, 1]], float)   # three→blender
        hob.matrix_world = Matrix((C @ M @ np.linalg.inv(C)).tolist())
        hob.location.x += tgt.location.x
    # 바닥 + 의자 받침(보이지 않는 의자 대신 간단한 상자)
    bpy.ops.mesh.primitive_plane_add(size=30, location=(0, 0, SEAT_FLOOR - 0.0))
    fl = bpy.context.active_object; fm = bpy.data.materials.new('f'); fm.use_nodes = True
    fm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.08, 0.2, 0.13, 1); fl.data.materials.append(fm)
    for i, n in enumerate(people):
        if n not in byname: continue
        bpy.ops.mesh.primitive_cube_add(size=1, location=(byname[n].location.x, 0.22, -0.225 - 0.002))
        c = bpy.context.active_object; c.scale = (0.46, 0.44, 0.45); c.data.materials.append(fm)
    sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 3.0; so = bpy.data.objects.new('sun', sun)
    sc.collection.objects.link(so); so.rotation_euler = (math.radians(50), 0, math.radians(-30))
    area = bpy.data.lights.new('a', 'AREA'); area.energy = 400; area.size = 4
    ao_ = bpy.data.objects.new('a', area); sc.collection.objects.link(ao_); ao_.location = (0, -4, 3); ao_.rotation_euler = (math.radians(55), 0, 0)
    cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
    views = {
        'front': ((0, -6.2, 0.6), (math.radians(88), 0, 0), 32),
        'three_q': ((4.2, -4.6, 1.3), (math.radians(80), 0, math.radians(42)), 40),
        'side': ((6.4, 0.2, 0.4), (math.radians(88), 0, math.radians(90)), 30),
    }
    VIEWS = arg('--views', 'front,three_q,side,face,umpire_close').split(',')
    for vn, (loc, rot, lens) in views.items():
        if vn not in VIEWS: continue
        co.location = loc; co.rotation_euler = rot; cam.lens = lens
        sc.render.filepath = os.path.join(outdir, f'render_{vn}.png')
        bpy.ops.render.render(write_still=True); print('rendered', sc.render.filepath, flush=True)
    # 얼굴 클로즈업 2개
    for n, tag in (('spectator_sit', 'face'), ('official_umpire_sit', 'umpire_close')):
        if n not in byname or tag not in VIEWS: continue
        x = byname[n].location.x
        co.location = (x + 0.35, -1.25, 0.75); co.rotation_euler = (math.radians(86), 0, math.radians(16)); cam.lens = 50
        sc.render.filepath = os.path.join(outdir, f'render_{tag}.png')
        bpy.ops.render.render(write_still=True); print('rendered', sc.render.filepath, flush=True)

if __name__ == '__main__':
    objs = build_all()
    export(OUT) if not ONLY else None
    if RENDER: render(objs, RENDER)
