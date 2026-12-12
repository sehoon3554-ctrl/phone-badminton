# 배드민턴 선수 모델 (한 덩어리 스킨 메시 + 뼈대) — bpy 절차적 모델링
# 실행: <bpy python> blender/player.py -- [out.glb] [render_prefix]
# 캐릭터 좌표(x=오른쪽, y=앞, z=위, 미터)로 만들고 블렌더 좌표 (-x, -y, z)로 바꿔 넣는다.
#   → glTF(Y 위)에서는 앞 = +Z, 오른쪽 = -X, 위 = +Y.
# 뼈 위치는 게임(js/athlete.js)의 관절 배치와 똑같이 맞춘다:
#   P(골반)=1.02, 엉덩이 관절 = P ± 0.10R - 0.05U, 허벅지 .45, 정강이 .44,
#   가슴 = P + 0.42U, 어깨 = 가슴 ± 0.19R + 0.04U, 위팔 .29, 아래팔 .27(주먹 중심까지)
# 옷(셔츠·반바지·양말·신발)은 몸과 같은 메시 안의 껍질로 만들고, 재질 이름으로 색을 바꾼다.
import bpy, bmesh, math, sys, random
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if len(argv) > 0 else '/home/user/phone-badminton/assets/models/player.glb'
RENDER = argv[1] if len(argv) > 1 else None
POSE = argv[2] if len(argv) > 2 else None

bpy.ops.wm.read_factory_settings(use_empty=True)
random.seed(7)

V3 = lambda x, y, z: Vector((x, y, z))
def sstep(a, b, x):
    t = 0.0 if b == a else max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)
def lerp(a, b, t): return a + (b - a) * t

# ---------------------------------------------------------------- 관절 (휴식 자세)
P = V3(0, 0, 1.02)
CHEST = P + V3(0, 0, 0.42)
ARM_A = math.radians(47)                       # A 자세: 수직에서 47도 벌림
D_ARM = V3(math.sin(ARM_A), 0, -math.cos(ARM_A))
SH = V3(0.19, 0, 1.48)
ELB = SH + D_ARM * 0.29
WR_A = SH + D_ARM * 0.50                       # 해부학적 손목 (주먹 중심은 0.56)
HIP = V3(0.10, 0, 0.97)
ANK = V3(0.17, 0, 0.97 - math.sqrt(0.89 ** 2 - 0.07 ** 2))
D_LEG = (ANK - HIP).normalized()
KNEE = HIP + D_LEG * 0.45
FRONT = V3(0, 1, 0)
# 손 좌표계 (오른손): e1 = 손가락 방향, e2 = 엄지 쪽(앞), e3 = 라켓 주먹의 손바닥 쪽 = e1 x e2 (휴식 자세에서 위·바깥. 12-12 확인:
#   주석은 원래 "아래·안쪽"이었으나 아래 식은 위·바깥 → (E1, E2, E3) 틀이 왼손 모양. 빈손은 fingers() 에서 -E3 을 손바닥으로 씀)
E1 = D_ARM.copy(); E2 = FRONT.copy(); E3 = E2.cross(E1).normalized() * -1
# 오른손 손바닥 쪽 = -E3 (휴식 자세에서 아래·안쪽). 12-12: 빈손·주먹 모두 이 방향을 손바닥으로 씀 (이전 주먹은 +E3 → 왼손 모양)
PALM = -E3
# 라켓 손잡이 축 (손바닥을 대각선으로 가로지름): 아래팔 축에서 60도
GRIP_AX = (E2 * math.sin(math.radians(60)) + E1 * math.cos(math.radians(60))).normalized()
GRIP_C = WR_A + E1 * 0.062 + PALM * 0.024      # 손잡이 중심(주먹 가운데, 손바닥 쪽). js/athlete.js GRIP_E3 = -0.024 와 같음
GRIP_R = 0.0145


def cr(vals, u):
    """Catmull-Rom 보간 (vals: float 또는 Vector 목록, u: 0..len-1)"""
    n = len(vals)
    u = max(0.0, min(n - 1.0, u))
    i = min(int(u), n - 2); t = u - i
    p0 = vals[max(i - 1, 0)]; p1 = vals[i]; p2 = vals[i + 1]; p3 = vals[min(i + 2, n - 1)]
    t2, t3 = t * t, t * t * t
    return (p1 * 2 + (p2 - p0) * t + (p0 * 2 - p1 * 5 + p2 * 4 - p3) * t2 + (p1 * 3 - p0 - p2 * 3 + p3) * t3) * 0.5


class Part:
    """한 조각(껍질)의 정점/면/재질 + 가중치 영역"""
    def __init__(self, region, side=0):
        self.v = []; self.f = []; self.m = []; self.region = region; self.side = side; self.sharp = []

    def add(self, other):
        o = len(self.v); self.v += other.v; self.f += [[i + o for i in f] for f in other.f]; self.m += other.m
        return self

    def mirrored(self):
        q = Part(self.region, -self.side)
        q.v = [V3(-p.x, p.y, p.z) for p in self.v]; q.f = [list(reversed(f)) for f in self.f]; q.m = list(self.m)
        return q


def prof(th, wo, wi, dp, dn, n):
    c, s = math.cos(th), math.sin(th)
    e = 2.0 / n
    x = (wo if c >= 0 else wi) * math.copysign(abs(c) ** e, c)
    y = (dp if s >= 0 else dn) * math.copysign(abs(s) ** e, s)
    return x, y


def loft(st, X0, N, M, mat='skin', bump=None, dens=None, cap0=False, cap1=False, lip0=0.0, lip1=0.0,
         region='torso', th0=0.0, matf=None, tip0=None, tip1=None):
    """단면 스테이션을 이어 관 모양 껍질을 만든다.
    st: [(중심, wo(+X), wi(-X), dp(+Y), dn(-Y), n)] ; Y = 접선 × X
    bump(u, th) -> 반지름 방향 추가 ; dens(u) -> 링 밀도 가중 ; lip: 끝단 안쪽 접힘 길이(옷단)"""
    S = len(st)
    C = [s[0] for s in st]; prm = [[s[k] for s in st] for k in range(1, 6)]
    def at(u):
        return cr(C, u), [cr(p, u) for p in prm]
    # 호 길이(+모양 변화) 기준 재표본
    K = 600; us = [i * (S - 1) / K for i in range(K + 1)]
    acc = [0.0]; prev = at(0)
    for u in us[1:]:
        cur = at(u)
        d = (cur[0] - prev[0]).length + sum(abs(a - b) for a, b in zip(cur[1][:4], prev[1][:4])) * 0.8
        acc.append(acc[-1] + d * (dens(u) if dens else 1.0)); prev = cur
    U = []
    for k in range(M):
        tgt = acc[-1] * k / (M - 1); j = 0
        while j < K - 1 and acc[j + 1] < tgt: j += 1
        a = (tgt - acc[j]) / max(1e-9, acc[j + 1] - acc[j]); U.append(lerp(us[j], us[j + 1], min(1, max(0, a))))
    part = Part(region)
    rings = []
    Xp = None
    for k, u in enumerate(U):
        c, (wo, wi, dp, dn, n) = at(u)
        h = 1e-3
        T = (cr(C, min(S - 1, u + h)) - cr(C, max(0, u - h)))
        T = T.normalized() if T.length > 1e-9 else V3(0, 0, 1)
        X = (X0 - T * X0.dot(T)).normalized(); Y = T.cross(X)
        ring = []
        for j in range(N):
            th = th0 + 2 * math.pi * j / N
            x, y = prof(th, wo, wi, dp, dn, n)
            rr = math.hypot(x, y)
            if bump and rr > 1e-9:
                b = bump(u, th)
                x += x / rr * b; y += y / rr * b
            ring.append(len(part.v)); part.v.append(c + X * x + Y * y)
        rings.append((ring, c, T, X, Y))
    for k in range(M - 1):
        r0, r1 = rings[k][0], rings[k + 1][0]
        for j in range(N):
            j1 = (j + 1) % N
            part.f.append([r0[j], r0[j1], r1[j1], r1[j]])
            th = th0 + 2 * math.pi * (j + 0.5) / N
            part.m.append(matf(0.5 * (U[k] + U[k + 1]), th) if matf else mat)
    def cap(ring, c, T, flip, tip):
        ci = len(part.v); part.v.append(c + T * (tip or 0.0))
        for j in range(N):
            j1 = (j + 1) % N
            part.f.append([ring[j1], ring[j], ci] if not flip else [ring[j], ring[j1], ci])
            part.m.append(matf(U[0] if not flip else U[-1], th0 + 2 * math.pi * (j + .5) / N) if matf else mat)
    def lip(rk, depth, sign):
        ring, c, T, X, Y = rk
        t = 0.0035
        inner = []
        for j in range(N):
            p = part.v[ring[j]]; d = (p - c); d = d - T * d.dot(T); dl = d.length
            q = p - d / max(dl, 1e-6) * t
            inner.append(len(part.v)); part.v.append(q.copy())
        deep = []
        for j in range(N):
            p = part.v[inner[j]]; deep.append(len(part.v)); part.v.append(p - T * depth * sign)
        for a_r, b_r in ((ring, inner), (inner, deep)):
            for j in range(N):
                j1 = (j + 1) % N
                q = [a_r[j], a_r[j1], b_r[j1], b_r[j]]
                part.f.append(q if sign > 0 else q[::-1])
                part.m.append(matf(U[-1] if sign > 0 else U[0], th0 + 2 * math.pi * (j + .5) / N) if matf else mat)
    if cap0: cap(rings[0][0], rings[0][1], rings[0][2] * -1, False, tip0)
    if cap1: cap(rings[-1][0], rings[-1][1], rings[-1][2], True, tip1)
    if lip0: lip(rings[0], lip0, -1)
    if lip1: lip(rings[-1], lip1, 1)
    part.rings = rings
    return part


def gauss(x, mu, s): return math.exp(-((x - mu) / s) ** 2)
def adiff(a, b):
    d = (a - b) % (2 * math.pi)
    return d - 2 * math.pi if d > math.pi else d
def ga(th, mu, s): return math.exp(-(adiff(th, mu) / s) ** 2)


def tube_path(pts, radii, N, M, mat='skin', region='hand', cap0=True, cap1=True, X0=None, flat=1.0):
    """점 목록을 따라가는 둥근 관(손가락 등). 끝은 둥글게 닫음."""
    st = []
    for p, r in zip(pts, radii):
        st.append((p, r, r, r * flat, r * flat, 2.0))
    if X0 is None:
        t = (pts[-1] - pts[0]).normalized(); X0 = t.orthogonal().normalized()
    rr = radii
    return loft(st, X0, N, M, mat=mat, region=region, cap0=cap0, cap1=cap1, tip0=rr[0] * 0.7, tip1=rr[-1] * 0.85)


# ================================================================ 몸 조각들
parts = []

# ---- 셔츠 몸통 (밑단 → 목둘레). θ=0 오른쪽, 90° 앞
def shirt_body():
    S = [  # 중심, 오른쪽폭, 왼쪽폭, 앞, 뒤, 각짐
        (V3(0, 0.000, 0.930), .190, .190, .126, .126, 2.3),
        (V3(0, 0.000, 1.000), .181, .181, .118, .118, 2.3),
        (V3(0, 0.002, 1.090), .160, .160, .104, .106, 2.4),
        (V3(0, 0.004, 1.190), .160, .160, .108, .108, 2.4),
        (V3(0, 0.008, 1.290), .172, .172, .118, .110, 2.5),
        (V3(0, 0.006, 1.370), .181, .181, .118, .112, 2.6),
        (V3(0, 0.000, 1.440), .186, .186, .104, .112, 2.6),
        (V3(0, -0.004, 1.492), .172, .172, .084, .094, 2.3),
        (V3(0, -0.004, 1.528), .118, .118, .072, .080, 2.1),
        (V3(0, -0.002, 1.548), .074, .074, .070, .068, 2.0),
    ]
    def bump(u, th):
        b = 0.0
        # 가슴(대흉근)과 견갑골, 옷 주름 약간
        b += 0.008 * gauss(u, 4.6, 0.9) * (ga(th, math.radians(62), 0.45) + ga(th, math.radians(118), 0.45))
        b += 0.007 * gauss(u, 5.6, 0.9) * (ga(th, math.radians(-60), 0.5) + ga(th, math.radians(-120), 0.5))
        b -= 0.005 * gauss(u, 6.2, 0.6) * ga(th, math.radians(-90), 0.3)     # 등 가운데 골
        b += 0.003 * math.sin(th * 7 + u * 2.0) * gauss(u, 0.4, 1.0)          # 밑단 쪽 천 주름
        return b
    def matf(u, th):
        a = abs(adiff(th, 0)) if abs(adiff(th, 0)) < math.pi / 2 else abs(adiff(th, math.pi))
        if u < 6.0 and a < math.radians(15): return 'shirt_trim'   # 옆판
        return 'shirt'
    p = loft(S, V3(1, 0, 0), 36, 27, bump=bump, matf=matf, lip0=0.03, region='torso',
             dens=lambda u: 1.6 if u > 6.5 else 1.0)
    return p
parts.append(shirt_body())

# ---- 칼라 (세운 깃 + 접힌 깃)
def collar():
    st = [(V3(0, -0.002, 1.535), .0745, .0745, .071, .069, 2.0),
          (V3(0, -0.004, 1.556), .0725, .0725, .069, .067, 2.0),
          (V3(0, -0.006, 1.577), .0705, .0705, .067, .066, 2.0)]
    band = loft(st, V3(1, 0, 0), 32, 4, mat='shirt_trim', region='torso')
    # 접힌 깃: 위에서 바깥 아래로
    fl = [(V3(0, -0.006, 1.580), .0715, .0715, .0685, .067, 2.0),
          (V3(0, -0.006, 1.566), .081, .081, .079, .075, 2.0),
          (V3(0, -0.004, 1.548), .093, .093, .088, .085, 2.1)]
    def bump(u, th):   # 앞쪽은 V로 벌어짐
        return -0.02 * ga(th, math.pi / 2, 0.22) * (u / 2)
    flap = loft(fl, V3(1, 0, 0), 32, 4, mat='shirt_trim', region='torso', bump=bump)
    # 접힌 깃 안쪽면(뒤집어서) 보이도록 같은 링 반대 방향
    inner = Part('torso'); inner.v = [p.copy() for p in flap.v]; inner.f = [f[::-1] for f in flap.f]; inner.m = list(flap.m)
    for i, p in enumerate(inner.v):
        c = V3(0, -0.006, p.z); d = p - c; d.z = 0
        inner.v[i] = p - d.normalized() * 0.002 if d.length > 1e-6 else p
    out = Part('torso'); out.add(band); out.add(flap); out.add(inner)
    return out
parts.append(collar())

# ---- 소매 (어깨 안쪽에서 시작)
def sleeve():
    st = []
    for s, r, rf in ((-0.115, .016, .016), (-0.075, .040, .042), (-0.035, .053, .055), (0.0, .061, .062), (0.05, .064, .064),
                     (0.10, .060, .060), (0.135, .059, .058)):
        st.append((SH + D_ARM * s - V3(0, 0, 0.026) * (1 - sstep(-0.07, 0.03, s)), r, r * 0.92, rf, rf * 0.98, 2.0))
    def matf(u, th):
        return 'shirt_trim' if u > 5.2 else 'shirt'
    return loft(st, FRONT, 24, 12, matf=matf, lip1=0.025, region='arm', cap0=True)
parts.append(sleeve())

# ---- 팔 + 손바닥 (소매 안쪽에서 손가락 뿌리까지 한 관)
def arm(relaxed):
    # X = 엄지쪽(E2), Y = 접선×X = E1×E2 = +E3
    st = []
    def A(s, wo, wi, dp, dn, n=2.0, off=None):
        c = SH + D_ARM * s
        if off is not None: c = c + off
        st.append((c, wo, wi, dp, dn, n))
    A(0.05, .049, .049, .050, .050)
    A(0.12, .047, .045, .047, .046)          # 이두/삼두
    A(0.20, .043, .042, .044, .042)
    A(0.27, .037, .037, .038, .037)          # 팔꿈치
    A(0.33, .042, .039, .040, .037)          # 아래팔 근육
    A(0.40, .036, .032, .032, .030)
    A(0.47, .029, .026, .022, .021)
    A(0.50, .029, .027, .018, .019, 2.2)      # 손목 (납작)
    A(0.535, .041, .037, .017, .016, 2.6, off=-E3 * 0.001)   # 손바닥
    A(0.575, .044, .040, .016, .014, 2.8, off=-E3 * 0.002)
    A(0.590, .040, .036, .014, .012, 2.6, off=-E3 * 0.002)   # 손가락 뿌리 (막힘)
    def bump(u, th):
        b = 0.0
        b += 0.004 * gauss(u, 3.0, 0.5) * ga(th, math.pi, 0.6)              # 팔꿈치 뼈 (뒤)
        b += 0.003 * gauss(u, 6.0, 0.4) * (ga(th, 0, 0.5) + ga(th, math.pi, 0.5))  # 손목 뼈
        return b
    p = loft(st, E2, 14, 27, bump=bump, cap1=True, tip1=0.004, region='arm',
             dens=lambda u: 1.7 if u > 6.5 else 1.0)
    return p


def fingers(relaxed):
    """손가락·엄지. 오른손 좌표 (E1, E2, P3 = 손바닥 쪽)"""
    # 12-12: E3 는 위 정의(E2 x E1 에 -1)대로면 '손바닥 아래·안쪽'이라는 주석과 반대로 위·바깥을 가리킴 →
    #   (손가락 E1, 엄지 E2, 손바닥 E3)가 왼손 모양이 되어, 이 손을 거울로 뒤집어 만든 왼팔 끝에는 오른손 모양이 붙었음
    #   (엄지가 앞이면 손바닥이 바깥·위: 사람 왼손으로는 어떻게 돌려도 나올 수 없는 모양 → 게임에서 늘 '뒤집힌 손'으로 보임).
    #   빈손(relaxed, 왼팔로 거울 복사됨)은 손바닥을 주석대로 아래·안쪽(-E3)으로 만들어 진짜 왼손이 되게 함.
    #   12-12 (2): 라켓 손 주먹도 같은 까닭으로 왼손 모양이었음(손가락 조각 (손가락 x 엄지)·손바닥 = +1) → 손바닥을 PALM(-E3)으로,
    #   손잡이 중심 GRIP_C 도 PALM 쪽으로 옮겨 주먹 전체가 (E1, E2) 평면에 대해 거울된 진짜 오른손이 되게 함 (athlete.js GRIP_E3 부호도 함께)
    P3 = PALM
    out = Part('hand')
    knuck = [(0.026, 0.086, .0092, 0.090), (0.009, 0.089, .0096, 0.099), (-0.009, 0.086, .0090, 0.093), (-0.025, 0.079, .0080, 0.074)]
    for k, (o2, o1, r, L) in enumerate(knuck):
        K = WR_A + E1 * o1 + E2 * o2 + P3 * 0.002
        pts = []
        if relaxed:
            # 살짝 굽힌 손가락: 마디마다 22~30도
            ang = [0.0, math.radians(20 + 4 * k), math.radians(48 + 6 * k), math.radians(75 + 8 * k)]
            segs = [L * 0.45, L * 0.30, L * 0.25]
            p = K - E1 * 0.012; pts.append(p.copy()); p = K.copy(); pts.append(p.copy())
            for i in range(3):
                a = (ang[i] + ang[i + 1]) / 2
                d = E1 * math.cos(a) + P3 * math.sin(a)
                for t in (0.5, 1.0):
                    pts.append(p + d * segs[i] * t)
                p = p + d * segs[i]
        else:
            # 손잡이를 감싸 쥔 손가락: 손잡이 축 둘레 원호
            Cc = GRIP_C + GRIP_AX * (K - GRIP_C).dot(GRIP_AX)
            r0 = K - Cc; rad = r0.length; e_a = r0.normalized(); e_b = GRIP_AX.cross(e_a)
            if e_b.dot(P3) < 0: e_b = -e_b
            rad_t = GRIP_R + r + 0.001
            sweep = L / ((rad + rad_t) / 2)
            pts.append(K - E1 * 0.014)
            n = 9
            for i in range(n + 1):
                t = i / n; a = sweep * t
                rr = lerp(rad, rad_t, sstep(0, 0.45, t))
                pts.append(Cc + (e_a * math.cos(a) + e_b * math.sin(a)) * rr)
        rads = [r * 1.05] + [r * lerp(1.0, 0.82, i / (len(pts) - 2)) for i in range(len(pts) - 1)]
        out.add(tube_path(pts, rads, 7, len(pts) + 1, X0=E2, flat=0.92))
    # 엄지
    if relaxed:
        tp = [WR_A + E1 * 0.012 + E2 * 0.018 + P3 * 0.006, WR_A + E1 * 0.035 + E2 * 0.034 + P3 * 0.014,
              WR_A + E1 * 0.062 + E2 * 0.044 + P3 * 0.024, WR_A + E1 * 0.085 + E2 * 0.046 + P3 * 0.032,
              WR_A + E1 * 0.102 + E2 * 0.044 + P3 * 0.036]
    else:
        # 손잡이 위를 감싸 가운데손가락 쪽으로
        g = lambda t: GRIP_C + GRIP_AX * t
        tp = [WR_A + E1 * 0.012 + E2 * 0.018 + P3 * 0.006, WR_A + E1 * 0.034 + E2 * 0.036 + P3 * 0.016,
              g(0.026) + P3 * 0.016 + E2 * 0.004, g(0.030) + P3 * 0.023 - E2 * 0.004 + E1 * 0.004,
              g(0.026) + P3 * 0.025 - E2 * 0.016 + E1 * 0.012]
    tr = [0.012, 0.0125, 0.0108, 0.0095, 0.0085]
    out.add(tube_path(tp, tr, 7, 8, X0=P3, flat=0.9))
    return out


def arm_all(relaxed):
    a = arm(relaxed); a.region = 'arm'
    h = fingers(relaxed)
    out = Part('arm'); out.add(a); out.add(h)
    return out

ARM_R = arm_all(False); ARM_R.side = 1
SLEEVE_R = parts.pop(); SLEEVE_R.side = 1
ARM_L = arm_all(True).mirrored(); ARM_L.side = -1
SLEEVE_L = SLEEVE_R.mirrored(); SLEEVE_L.side = -1

# ---- 반바지 몸통
def shorts_body():
    st = [(V3(0, 0.0, 0.872), .050, .050, .035, .040, 2.0),
          (V3(0, 0.0, 0.892), .118, .118, .076, .084, 2.2),
          (V3(0, -0.004, 0.925), .155, .155, .098, .106, 2.3),
          (V3(0, -0.004, 0.965), .160, .160, .100, .106, 2.3),
          (V3(0, 0.000, 1.020), .150, .150, .096, .100, 2.3),
          (V3(0, 0.002, 1.075), .143, .143, .093, .096, 2.3)]
    def bump(u, th):
        return 0.005 * gauss(u, 2.3, 0.8) * (ga(th, math.radians(-60), 0.5) + ga(th, math.radians(-120), 0.5))  # 엉덩이
    return loft(st, V3(1, 0, 0), 32, 10, mat='shorts', bump=bump, cap0=True, region='torso')
parts.append(shorts_body())

# ---- 반바지 다리 (엉덩이 관절에서 밑단까지)
def shorts_leg():
    st = []
    for s, wo, wi, dp, dn in ((-0.02, .070, .066, .076, .074), (0.04, .086, .079, .090, .088),
                              (0.12, .088, .082, .090, .089), (0.22, .086, .081, .087, .086),
                              (0.30, .085, .080, .086, .085)):
        st.append((HIP + D_LEG * s, wo, wi, dp, dn, 2.1))
    def bump(u, th):   # 아래로 갈수록 살짝 주름
        return 0.003 * math.sin(th * 5 + 1.0) * sstep(1.5, 4, u)
    return loft(st, V3(1, 0, 0), 28, 10, mat='shorts', bump=bump, lip1=0.025, region='leg')
SHORTS_R = shorts_leg(); SHORTS_R.side = 1
SHORTS_L = SHORTS_R.mirrored(); SHORTS_L.side = -1

# ---- 다리 (반바지 안 → 신발 안). X = 바깥, Y = 접선×X = 뒤
def leg():
    st = []
    def L(s, wo, wi, back, front, n=2.0):
        st.append((HIP + D_LEG * s, wo, wi, back, front, n))
    L(0.10, .080, .074, .080, .084)
    L(0.20, .074, .066, .072, .080)
    L(0.31, .064, .057, .063, .069)
    L(0.40, .053, .050, .054, .057)
    L(0.45, .049, .047, .050, .051)     # 무릎
    L(0.51, .047, .046, .056, .046)
    L(0.59, .051, .049, .066, .044)     # 종아리
    L(0.68, .044, .041, .054, .039)
    L(0.77, .034, .032, .036, .033)
    L(0.84, .030, .028, .030, .030)     # 발목
    L(0.93, .033, .030, .036, .036)
    def bump(u, th):
        b = 0.0
        b += 0.008 * gauss(u, 4.1, 0.45) * ga(th, math.radians(-90), 0.45)     # 무릎뼈 (앞=-Y)
        b += 0.006 * gauss(u, 1.6, 1.0) * ga(th, math.radians(-75), 0.5)      # 대퇴사두
        b += 0.005 * gauss(u, 6.0, 0.8) * ga(th, math.radians(60), 0.45)      # 종아리 안/바깥 갈래
        b += 0.004 * gauss(u, 9.0, 0.35) * (ga(th, 0, 0.4) + ga(th, math.pi, 0.4))   # 복사뼈
        return b
    return loft(st, V3(1, 0, 0), 16, 27, bump=bump, region='leg')
LEG_R = leg(); LEG_R.side = 1
LEG_L = LEG_R.mirrored(); LEG_L.side = -1

# ---- 발목 양말
def sock():
    st = []
    for s, r, rb in ((0.79, .036, .038), (0.84, .033, .034), (0.89, .036, .040), (0.94, .038, .044)):
        st.append((HIP + D_LEG * s, r, r * 0.95, rb, r, 2.0))
    return loft(st, V3(1, 0, 0), 18, 7, mat='socks', lip0=0.015, region='leg')
SOCK_R = sock(); SOCK_R.side = 1
SOCK_L = SOCK_R.mirrored(); SOCK_L.side = -1

# ---- 신발 (발 앞쪽 = +y). 갑피 + 밑창, 둘 다 발 길이 방향 로프트
def shoe():
    ax = ANK.x + 0.004
    # y, 반폭(바깥), 윗높이
    prof_y = [(-0.084, .026, .080), (-0.074, .036, .098), (-0.045, .041, .112), (0.000, .043, .108),
              (0.040, .045, .094), (0.080, .049, .078), (0.120, .051, .064), (0.160, .047, .052),
              (0.188, .037, .043), (0.202, .020, .034)]
    zb = 0.022
    st = []
    for y, w, top in prof_y:
        zc = (top + zb) / 2; h = (top - zb) / 2
        # Y(=접선×X) = 아래쪽. 바깥(+X)이 조금 더 넓음
        st.append((V3(ax, y, zc), w, w * 0.92, h, h, 2.6))
    def bump(u, th):   # 발등 끈 자리 살짝 들어감
        return -0.003 * gauss(u, 4.5, 1.2) * ga(th, -math.pi / 2, 0.35)
    up = loft(st, V3(1, 0, 0), 20, 15, mat='shoes', bump=bump, cap0=True, cap1=True, tip0=0.003, tip1=0.004, region='shoe')
    # 밑창: 갑피보다 조금 넓은 납작한 판, 앞코는 살짝 들림
    sst = []
    for y, w, top in prof_y:
        lift = 0.010 * sstep(0.13, 0.205, y)
        sst.append((V3(ax, y + (0.004 if y > 0.15 else 0) - (0.004 if y < -0.07 else 0), 0.0135 + lift), w + 0.005, (w + 0.005) * 0.93, 0.0135, 0.0135, 5.0))
    so = loft(sst, V3(1, 0, 0), 20, 9, mat='sole', cap0=True, cap1=True, region='shoe')
    out = Part('shoe'); out.add(up); out.add(so)
    return out, so
SHOE_R, _so = shoe(); SHOE_R.side = 1
SHOE_L = SHOE_R.mirrored(); SHOE_L.side = -1

# ---- 목
def neck():
    st = [(V3(0, -0.012, 1.47), .060, .060, .056, .062, 2.0),
          (V3(0, -0.010, 1.54), .057, .057, .056, .060, 2.0),
          (V3(0, -0.004, 1.60), .053, .053, .052, .056, 2.0),
          (V3(0, 0.000, 1.655), .050, .050, .045, .055, 2.0)]
    def bump(u, th):  # 목 앞 근육
        return 0.004 * gauss(u, 1.6, 0.8) * (ga(th, math.radians(65), 0.3) + ga(th, math.radians(115), 0.3))
    return loft(st, V3(1, 0, 0), 24, 10, bump=bump, region='neck')
parts.append(neck())

# ---- 머리 (턱 아래 → 정수리). 로컬 원점 HC
HC = V3(0, 0.012, 1.68)
def head():
    # zz, 반폭, 앞, 뒤
    H = [(-0.120, .016, .045, .028), (-0.112, .034, .066, .044), (-0.097, .046, .084, .058),
         (-0.076, .060, .090, .074), (-0.048, .071, .092, .090), (-0.015, .077, .093, .099),
         (0.020, .079, .094, .102), (0.055, .076, .090, .100), (0.085, .066, .078, .088),
         (0.108, .048, .058, .066), (0.122, .024, .030, .036)]
    # 아래(턱)쪽은 각지게
    st = [(HC + V3(0, -0.004 * (z > 0) * z / 0.12, z), w, w, f, b, 2.15 + 0.5 * sstep(-0.03, -0.09, z)) for z, w, f, b in H]
    zs = [h[0] for h in H]
    def zz_of(u): return cr(zs, u)
    FR = math.pi / 2
    def bump(u, th):
        z = zz_of(u); b = 0.0
        # 코: 콧등에서 코끝으로
        nose_h = 0.027 * sstep(0.014, -0.036, z) * (1 - sstep(-0.040, -0.052, z))
        b += nose_h * ga(th, FR, 0.12 + 0.08 * sstep(-0.02, -0.046, z))
        b += 0.005 * gauss(z, -0.045, 0.006) * (ga(th, FR - 0.24, 0.10) + ga(th, FR + 0.24, 0.10))   # 콧방울
        # 눈두덩이 들어감, 눈썹뼈
        b -= 0.010 * gauss(z, -0.004, 0.012) * (ga(th, FR - 0.42, 0.2) + ga(th, FR + 0.42, 0.2))
        b += 0.005 * gauss(z, 0.018, 0.010) * (ga(th, FR - 0.40, 0.33) + ga(th, FR + 0.40, 0.33))
        # 광대
        b += 0.004 * gauss(z, -0.030, 0.014) * (ga(th, FR - 0.75, 0.25) + ga(th, FR + 0.75, 0.25))
        # 입술, 입 선, 턱끝
        b += 0.004 * gauss(z, -0.064, 0.006) * ga(th, FR, 0.30)
        b += 0.003 * gauss(z, -0.076, 0.005) * ga(th, FR, 0.26)
        b -= 0.0035 * gauss(z, -0.070, 0.0025) * ga(th, FR, 0.32)
        b -= 0.004 * gauss(z, -0.086, 0.006) * ga(th, FR, 0.3)
        b += 0.007 * gauss(z, -0.100, 0.008) * ga(th, FR, 0.30)
        # 턱 모서리
        b += 0.004 * gauss(z, -0.092, 0.010) * (ga(th, 0.3, 0.25) + ga(th, math.pi - 0.3, 0.25))
        # 관자놀이 살짝 들어감
        b -= 0.003 * gauss(z, 0.03, 0.02) * (ga(th, 0.25, 0.3) + ga(th, math.pi - 0.25, 0.3))
        return b
    def dens(u):
        z = zz_of(u)
        return 1.0 + 1.6 * gauss(z, -0.03, 0.05)
    hd = loft(st, V3(1, 0, 0), 32, 27, bump=bump, cap0=True, cap1=True, tip0=-0.004, tip1=0.002, region='head', dens=dens)
    return hd, st, bump, zz_of
HEAD, HEAD_ST, HEAD_BUMP, HEAD_ZZ = head()
parts.append(HEAD)

# ---- 머리카락: 머리 껍질을 바깥으로 부풀림. 머리선 아래는 머리 속으로 들어가 매끈한 경계가 생김
def hair():
    S = [(c, wo, wi, dp, dn, n) for (c, wo, wi, dp, dn, n) in HEAD_ST]
    FR = math.pi / 2
    def hairline(th):
        a = adiff(th, FR)
        ca = math.cos(a)
        if ca > 0:   # 앞: 이마 0.050, 관자놀이 살짝 M자, 옆(귀 위) -0.012
            w = sstep(0.0, 1.0, ca) ** 0.6
            return lerp(-0.012, 0.050 + 0.004 * math.cos(4 * a), w) + 0.010 * gauss(a, 0.75, 0.18) + 0.010 * gauss(a, -0.75, 0.18)
        w = sstep(0.0, 1.0, -ca) ** 0.8   # 뒤: 목덜미 -0.068
        return lerp(-0.012, -0.068, w)
    def off(u, th):
        z = HEAD_ZZ(u); hl = hairline(th)
        t = sstep(hl - 0.006, hl + 0.022, z)
        top = 0.011 + 0.007 * gauss(z, 0.10, 0.035)
        tex = 0.0022 * math.sin(th * 23 + z * 140) * math.sin(th * 7 - z * 90)
        return (top + tex) * t - 0.003 * (1 - t)
    def bump(u, th): return HEAD_BUMP(u, th) + off(u, th)
    hp = loft(S, V3(1, 0, 0), 32, 27, mat='hair', bump=bump, cap1=True, tip1=0.018, region='head',
              dens=lambda u: 1.0 + 1.6 * gauss(HEAD_ZZ(u), -0.03, 0.05))
    # 완전히 머리 속에 묻힌 면은 삭제
    keep_f, keep_m = [], []
    for f, m in zip(hp.f, hp.m):
        ok = False
        for i in f:
            d = hp.v[i] - HC
            if d.z > hairline(math.atan2(d.y, d.x)) - 0.012: ok = True; break
        if ok: keep_f.append(f); keep_m.append(m)
    hp.f, hp.m = keep_f, keep_m
    return hp
parts.append(hair())

# ---- 귀
def ear():
    c = HC + V3(0.077, -0.012, -0.018)
    st = []
    out = Part('head')
    # 납작한 타원체 (세로 .058, 앞뒤 .032, 두께 .016), 바깥면을 오목하게
    nu, nv = 8, 12
    idx = {}
    for i in range(nu + 1):
        a = math.pi * i / nu
        for j in range(nv):
            b = 2 * math.pi * j / nv
            x = math.sin(a) * math.cos(b); y = math.sin(a) * math.sin(b); z = math.cos(a)
            px = 0.008 * x; py = 0.017 * y; pz = 0.029 * z
            if x > 0: px -= 0.006 * math.sin(a) ** 2 * (1 - abs(y)) * 0.8   # 귓바퀴 안쪽 오목
            p = V3(px, py, pz)
            # 귀 기울기: 뒤로 약간 젖힘, 머리에서 바깥으로 18도 열림
            p = Matrix.Rotation(math.radians(-14), 3, 'X') @ p
            p = Matrix.Rotation(math.radians(-18), 3, 'Z') @ p
            idx[(i, j)] = len(out.v); out.v.append(c + p + V3(0.006, 0, 0))
    for i in range(nu):
        for j in range(nv):
            j1 = (j + 1) % nv
            out.f.append([idx[(i, j)], idx[(i + 1, j)], idx[(i + 1, j1)], idx[(i, j1)]]); out.m.append('skin')
    return out
EAR = ear(); parts.append(EAR); parts.append(EAR.mirrored())

# ---- 눈 (흰자 + 홍채) + 윗눈꺼풀, 눈썹
def sphere_part(c, r, nu, nv, matf, region='head', axis=None):
    out = Part(region); idx = {}
    for i in range(nu + 1):
        a = math.pi * i / nu
        for j in range(nv):
            b = 2 * math.pi * j / nv
            d = V3(math.sin(a) * math.cos(b), math.cos(a), math.sin(a) * math.sin(b))  # +y 극
            if axis is not None: d = axis @ d
            idx[(i, j)] = len(out.v); out.v.append(c + d * r)
    for i in range(nu):
        for j in range(nv):
            j1 = (j + 1) % nv
            out.f.append([idx[(i, j)], idx[(i, j1)], idx[(i + 1, j1)], idx[(i + 1, j)]]); out.m.append(matf(i, j))
    return out

def eyes():
    out = Part('head')
    for sgn in (1, -1):
        c = HC + V3(sgn * 0.031, 0.069, -0.005)
        r = 0.0112
        # 시선이 살짝 바깥·아래가 아니라 정면: 홍채는 앞쪽 극
        out.add(sphere_part(c, r, 8, 10, lambda i, j: 'eyes' if i < 2 else 'eye_white'))
        # 윗눈꺼풀: 눈 위쪽 절반을 덮는 피부 껍질 (앞으로 기울임)
        lid = Part('head'); nu, nv = 4, 10
        idx = {}
        for i in range(nu + 1):
            a = math.radians(24) + math.radians(70) * i / nu     # 눈 위쪽 1/3만 덮음
            for j in range(nv + 1):
                b = math.radians(-75) + math.radians(150) * j / nv
                d = V3(math.sin(b) * math.cos(a) * 1.0, math.cos(b) * math.cos(a), math.sin(a))
                d = V3(d.x * 1.15, d.y, d.z)
                idx[(i, j)] = len(lid.v); lid.v.append(c + d * (r * 1.12) + V3(0, -0.001, 0.001))
        for i in range(nu):
            for j in range(nv):
                lid.f.append([idx[(i, j)], idx[(i + 1, j)], idx[(i + 1, j + 1)], idx[(i, j + 1)]]); lid.m.append('skin')
        out.add(lid)
        # 눈썹: 납작한 띠
        bp = [HC + V3(sgn * x, 0.085 - 0.10 * (x - 0.03) ** 2 * 10, 0.019 + 0.005 * math.sin((x - 0.012) / 0.044 * math.pi))
              for x in (0.013, 0.026, 0.040, 0.053)]
        br = tube_path(bp, [0.0030, 0.0036, 0.0032, 0.0022], 6, 7, mat='hair', region='head', X0=V3(0, 0, 1), flat=0.45)
        out.add(br)
    return out
parts.append(eyes())

# ================================================================ 합치기
ALL = parts + [ARM_R, ARM_L, SLEEVE_R, SLEEVE_L, SHORTS_R, SHORTS_L, LEG_R, LEG_L, SOCK_R, SOCK_L, SHOE_R, SHOE_L]

# ---------------------------------------------------------------- 뼈대 (캐릭터 좌표)
BONES = {}   # name: (head, tail, parent)
def bone(n, h, t, par): BONES[n] = (h.copy(), t.copy(), par)
bone('hips', P, P + V3(0, 0, 0.10), None)
bone('spine', P + V3(0, 0, 0.10), P + V3(0, 0, 0.26), 'hips')
bone('chest', P + V3(0, 0, 0.26), CHEST + V3(0, 0, 0.06), 'spine')
bone('neck', CHEST + V3(0, 0, 0.06), CHEST + V3(0, 0, 0.15), 'chest')
bone('head', CHEST + V3(0, 0, 0.15), CHEST + V3(0, 0, 0.38), 'neck')
for sgn, sd in ((1, 'R'), (-1, 'L')):
    M_ = lambda v: V3(v.x * sgn, v.y, v.z)
    bone('shoulder_' + sd, M_(CHEST + V3(0.03, 0, 0.02)), M_(SH), 'chest')
    bone('upperarm_' + sd, M_(SH), M_(ELB), 'shoulder_' + sd)
    mid = ELB + (WR_A - ELB) * 0.5
    bone('forearm_' + sd, M_(ELB), M_(mid), 'upperarm_' + sd)
    bone('forearmtw_' + sd, M_(mid), M_(WR_A), 'forearm_' + sd)
    bone('hand_' + sd, M_(WR_A), M_(WR_A + D_ARM * 0.09), 'forearmtw_' + sd)
    bone('thigh_' + sd, M_(HIP), M_(KNEE), 'hips')
    bone('shin_' + sd, M_(KNEE), M_(ANK), 'thigh_' + sd)
    bone('foot_' + sd, M_(ANK), M_(V3(ANK.x, 0.14, 0.02)), 'shin_' + sd)

# ---------------------------------------------------------------- 가중치
def spine_w(z):
    w = {}
    a = sstep(1.075, 1.165, z); b = sstep(1.22, 1.34, z); c = sstep(1.50, 1.545, z); d = sstep(1.60, 1.64, z)
    w['hips'] = 1 - a; w['spine'] = a * (1 - b); w['chest'] = a * b * (1 - c); w['neck'] = a * b * c * (1 - d); w['head'] = a * b * c * d
    return w

def arm_w(p, sd, sgn):
    q = V3(p.x * sgn, p.y, p.z)
    s = (q - SH).dot(D_ARM)
    w = {}
    u = sstep(-0.10, 0.10, s)        # 위팔 비율 (넓게 섞어 어깨가 덜 불룩)
    e = sstep(0.255, 0.325, s)       # 팔꿈치
    t = sstep(0.31, 0.47, s)         # 아래팔 비틀림 분배
    h = sstep(0.485, 0.525, s)       # 손목
    w['chest'] = 1 - u
    w['upperarm_' + sd] = u * (1 - e)
    fa = u * e * (1 - h)
    w['forearm_' + sd] = fa * (1 - t); w['forearmtw_' + sd] = fa * t
    w['hand_' + sd] = u * e * h
    return w

def leg_w(p, sd, sgn):
    q = V3(p.x * sgn, p.y, p.z)
    s = (q - HIP).dot(D_LEG)
    w = {}
    u = sstep(-0.02, 0.15, s)
    k = sstep(0.41, 0.49, s)
    a = sstep(0.875, 0.91, s)
    w['hips'] = 1 - u
    w['thigh_' + sd] = u * (1 - k)
    w['shin_' + sd] = u * k * (1 - a)
    w['foot_' + sd] = u * k * a
    return w

def mix(*pairs):
    out = {}
    for wt, d in pairs:
        for k, v in d.items():
            out[k] = out.get(k, 0) + v * wt
    return out

def weights(p, region, side):
    if region == 'head':
        z = p.z
        if z < 1.60 and p.y < 0.03:   # 머리 아래 뒤쪽(목덜미)은 목과 섞음
            return mix((1, spine_w(z)))
        return {'head': 1.0}
    if region in ('arm', 'hand'):
        sd = 'R' if side > 0 else 'L'
        return arm_w(p, sd, side)
    if region == 'leg':
        sd = 'R' if side > 0 else 'L'
        return leg_w(p, sd, side)
    if region == 'shoe':
        sd = 'R' if side > 0 else 'L'
        w = {'foot_' + sd: 1.0}
        if p.z > 0.085 and p.y < 0.03:   # 신발 목 윗부분은 정강이와 살짝 섞음
            k = sstep(0.085, 0.112, p.z) * 0.5
            w = {'foot_' + sd: 1 - k, 'shin_' + sd: k}
        return w
    # 몸통·목·반바지 몸통: 높이 기준 + 어깨/엉덩이 근처는 팔/다리와 섞음
    w = spine_w(p.z)
    for sgn, sd in ((1, 'R'), (-1, 'L')):
        shp = V3(SH.x * sgn, SH.y, SH.z)
        dsh = (p - shp).length
        a = 1 - sstep(0.07, 0.17, dsh)
        if a > 0 and p.x * sgn > 0.02:
            w = mix((1 - a, w), (a, arm_w(p, sd, sgn)))
        hp = V3(HIP.x * sgn, HIP.y, HIP.z)
        q = p - hp
        dh = q.length
        # 엉덩이 관절 아래/옆은 허벅지를 따라감 (가랑이·엉덩이 아래)
        a = (1 - sstep(0.06, 0.16, dh)) * sstep(0.925, 0.87, p.z)   # 셔츠 밑단(0.93) 위는 몸통만 따라감
        if a > 0 and p.x * sgn > -0.01:
            w = mix((1 - a, w), (a, leg_w(p, sd, sgn)))
    return w

# ---------------------------------------------------------------- 블렌더 오브젝트
def hexlin(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]

MATS = {  # 이름: (색, 거칠기, sheen)
    'skin': ('#e3b48c', 0.55, 0.0), 'shirt': ('#1b3a5c', 0.8, 0.3), 'shirt_trim': ('#6cc3c1', 0.8, 0.3),
    'shorts': ('#6cc3c1', 0.75, 0.3), 'socks': ('#f4f4f4', 0.9, 0.3), 'shoes': ('#f1f3f5', 0.55, 0.0),
    'sole': ('#c9ccd1', 0.7, 0.0), 'hair': ('#151515', 0.6, 0.0), 'eyes': ('#2a1a12', 0.2, 0.0), 'eye_white': ('#e8e2dc', 0.3, 0.0),
}
mat_objs = {}
for n, (c, ro, sh) in MATS.items():
    m = bpy.data.materials.new(n); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*hexlin(c), 1); b.inputs['Roughness'].default_value = ro
    if sh: b.inputs['Sheen Weight'].default_value = sh
    if n == 'skin':
        b.inputs['Subsurface Weight'].default_value = 0.15
        b.inputs['Subsurface Radius'].default_value = (0.01, 0.004, 0.002)
    m.diffuse_color = (*hexlin(c), 1)
    mat_objs[n] = m
MAT_ORDER = list(MATS.keys())

def Bv(p): return (-p.x, -p.y, p.z)

def check_normals(part, name):
    cen = sum(part.v, V3(0, 0, 0)) / max(1, len(part.v)); good = 0
    for f in part.f:
        a, b, c = part.v[f[0]], part.v[f[1]], part.v[f[2]]
        n = (b - a).cross(c - a); fc = (a + b + c) / 3
        good += 1 if n.dot(fc - cen) > 0 else 0
    print('NORMALS', name, round(good / max(1, len(part.f)), 2))
for k, pt in enumerate(ALL): check_normals(pt, k); print('TRIS', k, pt.region, sum(len(f) - 2 for f in pt.f))

verts, faces, fmat, vw = [], [], [], []
for part in ALL:
    o = len(verts)
    for p in part.v:
        verts.append(Bv(p)); vw.append(weights(p, part.region, part.side))
    for f, m in zip(part.f, part.m):
        faces.append([i + o for i in f]); fmat.append(MAT_ORDER.index(m))

me = bpy.data.meshes.new('player_body')
me.from_pydata(verts, [], faces)
for n in MAT_ORDER: me.materials.append(mat_objs[n])
me.polygons.foreach_set('material_index', fmat)
me.validate(); me.update()
body = bpy.data.objects.new('player_body', me)
bpy.context.scene.collection.objects.link(body)
# 겹친 정점 병합(손가락 끝 등 극점) + 매끈한 음영
bm = bmesh.new(); bm.from_mesh(me)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
bm.to_mesh(me); bm.free()
me.shade_smooth()
ntri = sum(len(p.vertices) - 2 for p in me.polygons)
print('PLAYER tris', ntri, 'verts', len(me.vertices))

# 뼈대
arm_d = bpy.data.armatures.new('rig'); rig = bpy.data.objects.new('rig', arm_d)
bpy.context.scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
eb = {}
for n, (h, t, par) in BONES.items():
    b = arm_d.edit_bones.new(n); b.head = Bv(h); b.tail = Bv(t); b.roll = 0
    eb[n] = b
for n, (h, t, par) in BONES.items():
    if par: eb[n].parent = eb[par]; eb[n].use_connect = False
bpy.ops.object.mode_set(mode='OBJECT')

# 정점 그룹 (최대 4개, 정규화)
groups = {n: body.vertex_groups.new(name=n) for n in BONES}
# remove_doubles 뒤 정점 순서가 바뀌므로 위치로 다시 계산: 원래 정점 → 가중치 사전
from mathutils import kdtree
kd = kdtree.KDTree(len(verts))
for i, v in enumerate(verts): kd.insert(v, i)
kd.balance()
for v in me.vertices:
    _, i, _ = kd.find(v.co)
    w = vw[i]
    items = sorted(((k, x) for k, x in w.items() if x > 1e-3), key=lambda kv: -kv[1])[:4]
    s = sum(x for _, x in items) or 1
    for k, x in items:
        groups[k].add([v.index], x / s, 'REPLACE')
body.parent = rig
mod = body.modifiers.new('rig', 'ARMATURE'); mod.object = rig

# ---------------------------------------------------------------- 내보내기
bpy.ops.object.select_all(action='DESELECT')
body.select_set(True); rig.select_set(True)
bpy.context.view_layer.objects.active = rig
if OUT and OUT != '-':
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_skins=True,
                              export_animations=False, export_morph=False, export_yup=True, export_apply=False,
                              export_materials='EXPORT', export_normals=True, export_texcoords=False)
    import os; print('PLAYER glb', os.path.getsize(OUT))

# ---------------------------------------------------------------- 미리보기 렌더 (Cycles)
if RENDER:
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.samples = int(__import__('os').environ.get('SPP', '32')); sc.cycles.use_denoising = True
    sc.render.resolution_x = int(__import__('os').environ.get('RESX', '960')); sc.render.resolution_y = sc.render.resolution_x * 9 // 16
    sc.view_settings.view_transform = 'AgX'
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (0.42, 0.45, 0.5, 1)
    w.node_tree.nodes['Background'].inputs[1].default_value = 0.6
    fl = bpy.data.meshes.new('floor'); fl.from_pydata([(-6, -6, 0), (6, -6, 0), (6, 6, 0), (-6, 6, 0)], [], [(0, 1, 2, 3)])
    fo = bpy.data.objects.new('floor', fl); sc.collection.objects.link(fo)
    fm = bpy.data.materials.new('floor'); fm.use_nodes = True
    fm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.12, 0.28, 0.2, 1); fl.materials.append(fm)
    def light(name, typ, loc, energy, size=1.0):
        ld = bpy.data.lights.new(name, typ); ld.energy = energy
        if typ == 'AREA': ld.size = size
        lo = bpy.data.objects.new(name, ld); sc.collection.objects.link(lo); lo.location = loc
        d = V3(0, 0, 1.0) - V3(*loc); lo.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    light('key', 'AREA', (-2.5, -3.0, 3.5), 900, 2.5)
    light('fill', 'AREA', (3.0, -2.5, 2.0), 300, 3.0)
    light('rim', 'AREA', (0.5, 3.5, 3.0), 600, 2.0)
    cd = bpy.data.cameras.new('cam'); co = bpy.data.objects.new('cam', cd); sc.collection.objects.link(co); sc.camera = co
    if POSE:
        exec(open(POSE).read())
    views = [('front', (0.0, -6.2, 1.0), (0, 0, 0.92), 50), ('side', (6.2, -0.8, 1.0), (0, 0, 0.92), 50),
             ('back', (-2.0, 5.9, 1.2), (0, 0, 0.92), 50),
             ('face', (-0.32, -0.95, 1.72), (0, 0.02, 1.665), 85), ('hands', (-0.9, -1.0, 1.2), (-0.5, 0, 1.08), 70),
             ('feet', (-0.6, -1.1, 0.35), (0, 0.03, 0.1), 60), ('shoulder', (-1.4, -1.3, 1.75), (-0.1, 0, 1.35), 60)]
    sel = __import__('os').environ.get('VIEWS')
    if sel: views = [v for v in views if v[0] in sel.split(',')]
    for nm, pos, look, lens in views:
        cd.lens = lens; co.location = pos
        d = V3(*look) - V3(*pos); co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = RENDER + nm + '.png'
        bpy.ops.render.render(write_still=True)
