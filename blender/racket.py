# 배드민턴 라켓 (현대식 아이소메트릭 헤드) — bpy 절차적 모델링 → assets/models/racket.glb
# 실행: <bpy python> blender/racket.py
#
# 규약(js/athlete.js 와 같음, Three.js 로 읽은 뒤 기준):
#   · 원점 = 손(손목) 잡는 점. 로컬 +Y = 손잡이 → 헤드(샤프트 방향).
#   · 줄 면(스트링 베드) 중심이 y = 0.52 (HEAD_OFF). 줄 면 = 로컬 XY 평면, 면 법선 = ±Z.
#   · Blender 에서는 Z 가 위이므로: 샤프트 = +Z, 줄 면 = XZ 평면, 면 법선 = ±Y 로 모델링한다.
#     (glTF 내보내기: Blender (x, y, z) → Three (x, z, −y))
#   · 전체 길이 670 mm, 헤드 바깥 230 × 200 mm, 샤프트 지름 7 mm.
#   · 재질 "accent" = 프레임 앞뒷면 색(게임에서 선수별 색으로 바꿈).
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Matrix
from equip_util import reset, mesh_obj, principled, image_from_array, sweep, lathe, export_glb, tri_count

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'models', 'racket.glb')
HEAD_OFF = 0.52
TOTAL = 0.670

reset()

# ---------------- 재질
M_ACC = principled('accent', '#ffd60a', rough=0.32, metal=0.0, coat=0.6)
M_FRAME = principled('frame', '#141518', rough=0.28, metal=0.35, coat=0.5)
M_GRIP = principled('grip', '#2c2e33', rough=0.9)
M_PLAST = principled('plastic', '#0c0c0d', rough=0.45)

# ---------------- 헤드 경로 (x, z) — 미터
a, b, ne = 0.0960, 0.1105, 2.75       # 프레임 중심선 반폭/반높이, 초타원 지수(아이소메트릭: 위가 넓고 각짐)
vc = 0.0                               # 임시 헤드 중심(나중에 줄 면 중심이 HEAD_OFF 가 되게 이동)
TH0 = np.radians(-52)                  # 고리가 목(throat) 팔로 갈라지는 각


def se(t):
    c, s = np.cos(t), np.sin(t)
    # 아래쪽은 살짝 좁게(실제 라켓은 아래가 좁아지는 계란형에 가까움)
    shrink = 1.0 - 0.07 * max(0.0, -s) ** 1.5
    return np.array([a * shrink * np.sign(c) * abs(c) ** (2 / ne), vc + b * np.sign(s) * abs(s) ** (2 / ne)])


def se_tan(t, h=1e-4):
    d = se(t + h) - se(t - h)
    return d / np.linalg.norm(d)


NL = 116
loop_t = np.linspace(TH0, np.pi - TH0, NL)
loop = np.array([se(t) for t in loop_t])
Pr, Pl = loop[0], loop[-1]
Tr = se_tan(TH0)                       # 반시계 방향 접선(오른쪽 아래 → 위로)
zS = vc - b - 0.048                    # 두 팔이 샤프트로 합쳐지는 점
S = np.array([0.0, zS])


def bez(p0, p1, p2, p3, n):
    t = np.linspace(0, 1, n)[:, None]
    return (1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t ** 2 * p2 + t ** 3 * p3


NA = 22
armR = bez(S, S + [0.0, 0.03], Pr - Tr * 0.045, Pr, NA)          # S → Pr
# 왼팔: Pl 에서 반시계 접선 방향(아래로) 으로 빠져 S 로
tl = se_tan(np.pi - TH0)
armL = bez(Pl, Pl + tl * 0.045, S + [0.0, 0.03], S, NA)
path = np.vstack([armR[:-1], loop, armL[1:]])
# 단면 배율: 팔 끝(샤프트 쪽)은 가늘게
scale = np.ones(len(path))
for i in range(NA - 1):
    u = i / (NA - 2)
    scale[i] = 0.62 + 0.38 * min(1, u * 1.6)
    scale[-1 - i] = scale[i]

# 프레임 단면 (r = 바깥쪽, d = 면 법선 방향). 폭 7.2 mm, 깊이 10 mm, 바깥면에 줄 홈(그로밋 채널)
W2, D2 = 0.0036, 0.0050
prof = [
    (W2, -0.0014), (W2 - 0.0011, -0.0010), (W2 - 0.0011, 0.0010), (W2, 0.0014),   # 홈
    (W2, D2 - 0.0016), (W2 - 0.0008, D2 - 0.0002),
    (0.0012, D2), (-0.0016, D2),
    (-W2 + 0.0007, D2 - 0.0005), (-W2, D2 - 0.0020),
    (-W2, -D2 + 0.0020), (-W2 + 0.0007, -D2 + 0.0005),
    (-0.0016, -D2), (0.0012, -D2),
    (W2 - 0.0008, -D2 + 0.0002), (W2, -D2 + 0.0016),
]
# 구간별 재질: 앞뒷면(d 가 큰 쪽) = accent
seg_mat = []
for j in range(len(prof)):
    r0, d0 = prof[j]; r1, d1 = prof[(j + 1) % len(prof)]
    seg_mat.append(0 if abs(d0) > D2 * 0.55 and abs(d1) > D2 * 0.55 else 1)

v, f, sg = sweep(path, prof, scale=scale)
frame = mesh_obj('frame', v, f, mats=[M_ACC, M_FRAME], face_mats=[seg_mat[s] for s in sg], angle=40)

# ---------------- T 조인트 (줄 면 아래 경계의 가로대)
# 오른팔의 Pr 보다 조금 아래 높이
zT = Pr[1] - 0.010
xr = np.interp(zT, armR[:, 1], armR[:, 0])
tj_path = np.array([[-xr - 0.001, zT], [-xr * 0.5, zT], [0, zT], [xr * 0.5, zT], [xr + 0.001, zT]])
tj_prof = [(0.0026 * np.cos(t), 0.0042 * np.sin(t)) for t in np.linspace(0, 2 * np.pi, 12, endpoint=False)]
v, f, sg = sweep(tj_path, tj_prof)
tjoint = mesh_obj('tjoint', v, f, mats=[M_FRAME])

# ---------------- 줄 면(스트링 베드)
inner = []
for i in range(len(path)):
    if path[i, 1] >= zT + 0.0015:
        inner.append(i)
# 안쪽으로 2.8 mm 들어간 선 (프레임 속으로 살짝 묻힘)
Pp = path
T = np.zeros_like(Pp); T[1:-1] = Pp[2:] - Pp[:-2]; T[0] = Pp[1] - Pp[0]; T[-1] = Pp[-1] - Pp[-2]
T /= np.linalg.norm(T, axis=1)[:, None]
Nn = np.stack([T[:, 1], -T[:, 0]], 1)
poly = [Pp[i] - Nn[i] * 0.0028 for i in inner]
poly = [np.array([poly[0][0], zT + 0.0022])] + poly + [np.array([poly[-1][0], zT + 0.0022])]
poly = np.array(poly)
xmin, xmax = poly[:, 0].min(), poly[:, 0].max()
zmin, zmax = poly[:, 1].min(), poly[:, 1].max()
bed_cz = (zmin + zmax) / 2

# 줄 텍스처: 세로줄(mains) 22개, 가로줄(crosses) 22개. 실제 위치 기준으로 그려 UV 를 평면 투영
TW, TH = 512, 512
Wb, Hb = xmax - xmin, zmax - zmin
xs = (np.arange(TW) + 0.5) / TW * Wb + xmin
zs = (np.arange(TH) + 0.5) / TH * Hb + zmin
mains = (np.arange(22) - 10.5) * 0.0082
crosses = zmin + 0.0075 + np.arange(22) * ((Hb - 0.0110) / 21)
sw = 0.00072   # 줄 굵기 0.72 mm


def lines(coords, centers):
    d = np.min(np.abs(coords[:, None] - centers[None, :]), 1)
    px = abs(coords[1] - coords[0])
    return np.clip((sw / 2 - d) / px + 0.5, 0, 1)


am = lines(xs, mains)[None, :].repeat(TH, 0)
ac = lines(zs[::-1], crosses)[:, None].repeat(TW, 1)
alpha = np.maximum(am, ac)
# 교차점(엮임) 살짝 밝게, 줄 가장자리 살짝 어둡게
rgb = np.ones((TH, TW, 3)) * 0.93
rgb *= (0.86 + 0.14 * np.maximum(am, ac) ** 0.5)[..., None]
img = image_from_array('strings', np.dstack([rgb, alpha]))
M_STR = principled('strings', '#f2f2ee', rough=0.4, image=img, alpha_from_image=True, double=True)

cen = np.array([0.0, bed_cz])
bv = [(0.0, 0.0, bed_cz)] + [(p[0], 0.0, p[1]) for p in poly]
bf = [(0, i + 1, ((i + 1) % len(poly)) + 1) for i in range(len(poly))]
buv = [((x - xmin) / Wb, (z - zmin) / Hb) for (x, _, z) in bv]
bed = mesh_obj('strings', bv, bf, mats=[M_STR], uvs=buv, smooth=False)

# ---------------- 그로밋(줄이 프레임을 통과하는 구멍의 플라스틱 슬리브) — 바깥 홈 안의 작은 돌기
gv, gf = [], []


def grommet(p, n):
    # p: 경로 위 점 (x, z), n: 바깥 법선. 6각 짧은 기둥
    base = len(gv)
    tx = np.array([-n[1], n[0]])
    for k, rr in enumerate([W2 - 0.0011, W2 + 0.0004]):
        c = p + n * rr
        for q in range(6):
            ang = q * np.pi / 3
            off = tx * np.cos(ang) * 0.0011
            gv.append((c[0] + off[0], np.sin(ang) * 0.0011, c[1] + off[1]))
    for q in range(6):
        q2 = (q + 1) % 6
        gf.append((base + q, base + q2, base + 6 + q2, base + 6 + q))
    gf.append(tuple(base + 6 + q for q in range(6)))


def hit_path(pred):
    # 경로에서 pred 가 0 을 지나가는 곳(선형 보간) 의 점과 법선
    out = []
    vals = np.array([pred(p) for p in path])
    for i in range(len(path) - 1):
        if vals[i] == 0 or vals[i] * vals[i + 1] < 0:
            t = vals[i] / (vals[i] - vals[i + 1])
            p = path[i] * (1 - t) + path[i + 1] * t
            n = Nn[i] * (1 - t) + Nn[i + 1] * t
            if p[1] > zT + 0.002:
                out.append((p, n / np.linalg.norm(n)))
    return out


for mx in mains:
    for p, n in hit_path(lambda q: q[0] - mx):
        if p[1] > bed_cz:
            grommet(p, n)
for cz in crosses:
    for p, n in hit_path(lambda q: q[1] - cz):
        grommet(p, n)
grom = mesh_obj('grommets', gv, gf, mats=[M_PLAST], smooth=False)

# ---------------- 목 덮개(두 팔이 샤프트로 합쳐지는 곳)
cap_prof = [(0.0001, zS - 0.016), (0.0036, zS - 0.016), (0.0040, zS - 0.010), (0.0054, zS + 0.002),
            (0.0050, zS + 0.010), (0.0001, zS + 0.016)]
v, f = lathe(cap_prof, 20)
throat = mesh_obj('throat', v, f, mats=[M_FRAME], angle=60)

# ---------------- 전체를 옮겨 줄 면 중심 = HEAD_OFF
dz = HEAD_OFF - bed_cz
for ob in (frame, tjoint, bed, grom, throat):
    ob.data.transform(Matrix.Translation((0, 0, dz)))
zS += dz
top = b + vc + dz + W2
butt = top - TOTAL
print('head top %.4f  butt %.4f  zS %.4f' % (top, butt, zS))

# ---------------- 손잡이: 8각 + 그립(감은 테이프 계단), 엔드캡, 원뿔 페룰, 샤프트
z_cap1 = butt + 0.012
z_grip1 = butt + 0.200
z_fer1 = butt + 0.232


def octa(phi, A, round_=0.38):
    k = ((phi + np.pi / 8) % (np.pi / 4)) - np.pi / 8
    r = A / np.cos(k)
    return r * (1 - round_) + A * 1.035 * round_


PITCH = 0.026


def grip_r(phi, h, r):
    if h < z_cap1 - 0.0005 or h > z_grip1 + 0.0005:
        return r
    A = 0.0128
    u = (h - z_cap1) / PITCH - phi / (2 * np.pi)
    fr = u - np.floor(u)
    step = 0.00085 * (fr if fr < 0.92 else (1 - fr) / 0.08 * 0.92)   # 겹쳐 감긴 테이프 단차
    fade = min(1, (h - z_cap1) / 0.006, (z_grip1 - h) / 0.004)
    return octa(phi, A) + step * max(0, fade)


gprof = [(0.0001, z_cap1 - 0.0002)] + [(1.0, h) for h in np.linspace(z_cap1, z_grip1, 52)] + [(0.0001, z_grip1 + 0.0002)]
v, f = lathe(gprof, 32, r_fn=grip_r)
grip = mesh_obj('grip', v, f, mats=[M_GRIP])

# 그립 끝 마감 테이프(위쪽)
fin_prof = [(0.0125, z_grip1 - 0.010), (0.01325, z_grip1 - 0.0095), (0.01325, z_grip1 + 0.0035), (0.0115, z_grip1 + 0.005)]
v, f = lathe(fin_prof, 40, r_fn=lambda phi, h, r: octa(phi, r, 0.5))
fin = mesh_obj('grip_finish', v, f, mats=[M_PLAST], angle=50)

# 엔드캡: 살짝 넓어진 8각 + 둥근 끝
cap_p = [(0.0001, butt), (0.0105, butt), (0.0128, butt + 0.0012), (0.0141, butt + 0.0035), (0.0141, butt + 0.0085),
         (0.0133, butt + 0.0120), (0.0128, butt + 0.0128)]
v, f = lathe(cap_p, 40, r_fn=lambda phi, h, r: octa(phi, r, 0.45) if r > 0.001 else r)
endcap = mesh_obj('endcap', v, f, mats=[M_PLAST], angle=40)

# 페룰(손잡이 → 샤프트 원뿔)
fer_p = [(0.0118, z_grip1 + 0.004), (0.0108, z_grip1 + 0.008), (0.0075, z_grip1 + 0.020), (0.0047, z_fer1 - 0.002), (0.0040, z_fer1)]
v, f = lathe(fer_p, 28)
ferrule = mesh_obj('ferrule', v, f, mats=[M_FRAME], angle=60)

# 샤프트 (지름 7 mm → 목 쪽 6.6 mm) + accent 띠
sh_p = [(0.0035, z_fer1 - 0.004), (0.0033, zS - 0.004)]
v, f = lathe(sh_p, 18)
shaft = mesh_obj('shaft', v, f, mats=[M_FRAME])
band_p = [(0.00352, z_fer1 + 0.010), (0.00356, z_fer1 + 0.012), (0.00356, z_fer1 + 0.050), (0.00352, z_fer1 + 0.052)]
v, f = lathe(band_p, 18)
band = mesh_obj('shaft_band', v, f, mats=[M_ACC], angle=60)

# ---------------- 하나의 오브젝트로 합침(재질별 프리미티브로 나뉨) — 드로콜 최소화
objs = [frame, tjoint, bed, grom, throat, grip, fin, endcap, ferrule, shaft, band]
bpy.ops.object.select_all(action='DESELECT')
for o in objs:
    o.select_set(True)
bpy.context.view_layer.objects.active = frame
bpy.ops.object.join()
rk = bpy.context.view_layer.objects.active
rk.name = 'racket'
print('tris', tri_count())
os.makedirs(os.path.dirname(OUT), exist_ok=True)
export_glb(os.path.abspath(OUT), [rk])
print('exported', os.path.abspath(OUT), os.path.getsize(OUT))
