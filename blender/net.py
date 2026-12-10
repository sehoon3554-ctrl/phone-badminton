# BWF 규격 대회용 네트 + 기둥 — bpy 절차적 모델링 → assets/models/net.glb
# 실행: <bpy python> blender/net.py
#
# 규약(Three.js 로 읽은 뒤 기준):
#   · 네트 평면 = x = 0 인 YZ 평면(원점 중심으로 저작). 로더(js/assets/equipment.js makeNet)가 x 를 옮긴다.
#   · y = 위, z = 코트 폭 방향. 기둥 중심 z = ±3.05(복식 사이드라인), 기둥 꼭대기 y = 1.55.
#   · 그물 위 끝(코드) 높이: 기둥 1.55 → 가운데 1.524 (포물선 처짐). 그물 깊이 0.76 m, 구멍 19 mm.
#   · 위 테이프: 흰색 75 mm, 코드 위로 접힘. 양옆 흰 세로 테이프. 아래 짙은 코드 테이프.
#   · 노란 대회용 기둥 + 무게 받침(코트 바깥쪽으로 뻗음), 윈치(줄 당김 장치)와 손잡이.
#   · Blender 좌표에서는 (x, y_b, z_b) = (x, −z, y). 좌우 대칭이라 y_b 부호 뒤집힘은 상관없다.
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Matrix
from equip_util import reset, mesh_obj, principled, image_from_array, sweep, lathe, export_glb, tri_count

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'models', 'net.glb')
reset()
rng = np.random.default_rng(3)

HW = 3.05            # 기둥 중심 (반폭)
TOP = 1.55           # 기둥 위 코드 높이
CTOP = 1.524         # 가운데 코드 높이
DEPTH = 0.76
CELL = 0.019
POST_R = 0.026
SAG = TOP - CTOP
hw_net = HW - POST_R - 0.006


def ytop(w):
    return TOP - SAG * (1 - (w / HW) ** 2)


# ---------------- 텍스처: 그물 (4×4 칸 타일, 매듭 포함)
TS, CELLS = 256, 4
cpx = TS / CELLS
yy, xx = np.mgrid[0:TS, 0:TS] + 0.5
dx = np.abs(((xx + cpx / 2) % cpx) - cpx / 2)        # 가장 가까운 세로 줄까지 거리(px)
dy = np.abs(((yy + cpx / 2) % cpx) - cpx / 2)
CORD = 2.6                                            # 반굵기 px (≈ 1.5 mm 지름)
a_v = np.clip(CORD - dx + 0.5, 0, 1)
a_h = np.clip(CORD - dy + 0.5, 0, 1)
knot = np.clip(4.2 - np.sqrt(dx ** 2 + dy ** 2) + 0.5, 0, 1)
na = np.maximum(np.maximum(a_v, a_h), knot)
shade = 0.055 + 0.03 * np.maximum(a_v, a_h) * (0.5 + 0.5 * np.sin(xx * 0.9 + yy * 0.7))   # 꼰 줄 느낌
nimg = image_from_array('netmesh', np.dstack([shade, shade, shade * 1.05, na]))

# 위 테이프 텍스처: 직물 결 + 아랫단 박음질
TW, THh = 256, 128
ty, tx = np.mgrid[0:THh, 0:TW] + 0.5
weave = 0.965 + 0.02 * np.sin(tx * 1.7) * np.sin(ty * 1.9) + 0.01 * rng.standard_normal((THh, TW))
v_ = 1 - ty / THh                                         # v (0 = 앞면 아랫단, 1 = 뒷면 아랫단)
stitch = np.zeros_like(weave)
for vs in (0.075, 0.925):
    on = (np.abs(v_ - vs) < 0.012) & ((tx % 16) < 10)
    stitch[on] = 1
tcol = weave * (1 - 0.35 * stitch)
timg = image_from_array('tape', np.dstack([tcol, tcol, tcol * 0.985, np.ones_like(tcol)]))

M_NET = principled('net', '#ffffff', rough=0.9, image=nimg, alpha_from_image=True, double=True)
M_TAPE = principled('tape', '#ffffff', rough=0.7, image=timg, double=True, sheen=0.3)
M_CORD = principled('cord', '#141416', rough=0.8)
M_POST = principled('post', '#f3c300', rough=0.35, metal=0.1, coat=0.4)
M_RUB = principled('rubber', '#121214', rough=0.75)
M_MET = principled('metal', '#b9bec6', rough=0.25, metal=1.0)

objs = []
# ---------------- 그물면: 처지는 위 끝을 따라 매달린 격자. UV 는 실제 칸 크기 기준 반복
NZ, ROWS = 48, 3
tile = CELL * CELLS
v, f, uv = [], [], []
ws = np.linspace(-hw_net, hw_net, NZ + 1)
for w in ws:
    y0 = ytop(w) - 0.004
    for r in range(ROWS + 1):
        d = (DEPTH - 0.008) * r / ROWS
        v.append((0.0, w, y0 - d))
        uv.append(((w + hw_net) / tile, (DEPTH - d) / tile))
for j in range(NZ):
    for r in range(ROWS):
        a = j * (ROWS + 1) + r
        f.append((a, a + 1, a + ROWS + 2, a + ROWS + 1))
objs.append(mesh_obj('netmesh', v, f, mats=[M_NET], uvs=uv, smooth=False))

# ---------------- 위 테이프: 코드(지름 6 mm) 를 감싸고 양쪽으로 75 mm 내려옴
TAPE_H = 0.075
prof = []   # (x, dz) 단면 — 앞면 아래 → 위(코드 둘레) → 뒷면 아래
for t in np.linspace(0, 1, 4):
    prof.append((0.0016 + 0.0020 * t ** 1.5, -TAPE_H + (TAPE_H - 0.0035) * t))
for a in np.linspace(0, np.pi, 9)[1:-1]:
    prof.append((0.0037 * np.cos(a), -0.0035 + 0.0040 * np.sin(a)))
for t in np.linspace(1, 0, 4):
    prof.append((-(0.0016 + 0.0020 * t ** 1.5), -TAPE_H + (TAPE_H - 0.0035) * t))
# 단면 v 좌표(둘레 길이 비율)
seg = np.r_[0, np.cumsum([np.hypot(prof[i + 1][0] - prof[i][0], prof[i + 1][1] - prof[i][1]) for i in range(len(prof) - 1)])]
pv = seg / seg[-1]
NT = 64
tw = np.linspace(-hw_net - 0.002, hw_net + 0.002, NT + 1)
v, f, uv = [], [], []
m = len(prof)
for w in tw:
    yt = ytop(w)
    for k, (x, dz) in enumerate(prof):
        v.append((x, w, yt + dz))
        uv.append((w / 0.25, pv[k]))
for i in range(NT):
    for k in range(m - 1):
        a = i * m + k
        f.append((a, a + m, a + m + 1, a + 1))
# 아랫단(앞·뒤 테이프 끝 사이) 닫기
for i in range(NT):
    a, b = i * m, i * m + m - 1
    f.append((a, b, b + m, a + m))
objs.append(mesh_obj('toptape', v, f, mats=[M_TAPE], uvs=uv, angle=50))

# ---------------- 아래 코드 테이프(짙은 색, 20 mm)
v, f = [], []
for i, w in enumerate(tw):
    yb = ytop(w) - DEPTH
    for (x, dz) in [(0.0018, 0.0), (0.0018, 0.020), (-0.0018, 0.020), (-0.0018, 0.0)]:
        v.append((x, w, yb + dz))
for i in range(NT):
    for k in range(4):
        a = i * 4 + k; b = i * 4 + (k + 1) % 4
        f.append((a, a + 4, b + 4, b))
objs.append(mesh_obj('bottomtape', v, f, mats=[M_CORD], smooth=False))

# ---------------- 옆 세로 테이프(흰색, 그물 양끝을 감쌈) + 기둥에 묶는 끈
v, f, uv = [], [], []
for sg in (-1, 1):
    w0 = sg * (hw_net - 0.016)
    base = len(v)
    y_hi, y_lo = TOP - 0.070, TOP - DEPTH - 0.002
    box = [(0.0022, -0.016), (0.0022, 0.016), (-0.0022, 0.016), (-0.0022, -0.016)]
    for yv in (y_lo, y_hi):
        for (x, dw) in box:
            v.append((x, w0 + dw, yv)); uv.append((0.5 + dw * 4, yv / 0.2))
    for k in range(4):
        k2 = (k + 1) % 4
        f.append((base + k, base + k2, base + 4 + k2, base + 4 + k))
    f.append((base + 4, base + 5, base + 6, base + 7)); f.append((base + 3, base + 2, base + 1, base))
objs.append(mesh_obj('sidetapes', v, f, mats=[M_TAPE], uvs=uv, smooth=False))

# 끈: 옆 테이프 → 기둥 (가는 관 4군데)
v, f = [], []
for sg in (-1, 1):
    for yv in (TOP - 0.10, TOP - 0.32, TOP - 0.54, TOP - DEPTH + 0.03):
        a0 = np.array([0.0, sg * (hw_net - 0.004), yv]); a1 = np.array([0.0, sg * (HW - POST_R * 0.2), yv + 0.004])
        base = len(v)
        for p in (a0, a1):
            for k in range(4):
                an = 2 * np.pi * k / 4
                v.append(tuple(p + np.array([np.cos(an) * 0.0016, 0, np.sin(an) * 0.0016])))
        for k in range(4):
            k2 = (k + 1) % 4
            f.append((base + k, base + k2, base + 4 + k2, base + 4 + k))
        # 기둥을 감는 고리
        base = len(v)
        ring = []
        for k in range(14):
            an = 2 * np.pi * k / 14
            c = np.array([np.cos(an) * (POST_R + 0.0015), sg * HW + np.sin(an) * (POST_R + 0.0015), yv + 0.004])
            for q in range(4):
                bq = 2 * np.pi * q / 4
                rd = np.array([np.cos(an), np.sin(an), 0])
                v.append(tuple(c + rd * np.cos(bq) * 0.0016 + np.array([0, 0, np.sin(bq) * 0.0016])))
        for k in range(14):
            k2 = (k + 1) % 14
            for q in range(4):
                q2 = (q + 1) % 4
                f.append((base + k * 4 + q, base + k2 * 4 + q, base + k2 * 4 + q2, base + k * 4 + q2))
objs.append(mesh_obj('ties', v, f, mats=[M_CORD]))

# ---------------- 기둥 + 받침 + 윈치 (양쪽)
BASE_L, BASE_W = 0.80, 0.44          # 받침 길이(코트 바깥쪽으로), 폭(x)


def base_mesh(sg):
    """받침: 옆에서 본 단면(높이가 기둥 쪽 0.15 → 바깥 끝 0.10, 둥근 모서리)을 x 로 돌출. 베벨 모디파이어로 둥글게."""
    y_in = sg * (HW - 0.10)            # 기둥보다 코트 쪽으로 10 cm
    y_out = sg * (HW + BASE_L - 0.10)
    sec = [(y_in, 0.012), (y_out, 0.012), (y_out, 0.105), (y_in + (y_out - y_in) * 0.55, 0.150), (y_in, 0.155)]
    v = []
    for x in (-BASE_W / 2, BASE_W / 2):
        for (yb, zb) in sec:
            v.append((x, yb, zb))
    n = len(sec)
    f = [tuple(range(n))[::-1] if sg > 0 else tuple(range(n)), tuple(range(n, 2 * n)) if sg > 0 else tuple(range(n, 2 * n))[::-1]]
    for k in range(n):
        k2 = (k + 1) % n
        f.append((k, k2, n + k2, n + k) if sg > 0 else (k, n + k, n + k2, k2))
    ob = mesh_obj('base', v, f, mats=[M_POST], smooth=False)
    bv = ob.modifiers.new('bevel', 'BEVEL'); bv.width = 0.022; bv.segments = 4; bv.limit_method = 'ANGLE'
    ob.modifiers.new('wn', 'WEIGHTED_NORMAL').keep_sharp = True
    return ob


def cyl(r, z0, z1, segs, cx=0.0, cy=0.0, mat=None, name='cyl', caps=True):
    v, f = lathe([(0.0001, z0), (r, z0), (r, z1), (0.0001, z1)] if caps else [(r, z0), (r, z1)], segs)
    v = [(x + cx, y + cy, z) for (x, y, z) in v]
    return mesh_obj(name, v, f, mats=[mat], angle=45)


for sg in (-1, 1):
    py = sg * HW
    objs.append(base_mesh(sg))
    # 고무 바닥판
    v, f = [], []
    y_in, y_out = sg * (HW - 0.10) , sg * (HW + BASE_L - 0.10)
    for (x, yb) in [(-BASE_W / 2 + 0.01, y_in + sg * 0.01), (BASE_W / 2 - 0.01, y_in + sg * 0.01), (BASE_W / 2 - 0.01, y_out - sg * 0.01), (-BASE_W / 2 + 0.01, y_out - sg * 0.01)]:
        v.append((x, yb, 0.0)); v.append((x, yb, 0.014))
    f = [(0, 2, 4, 6), (1, 7, 5, 3), (0, 1, 3, 2), (2, 3, 5, 4), (4, 5, 7, 6), (6, 7, 1, 0)]
    if sg < 0:
        f = [t[::-1] for t in f]
    objs.append(mesh_obj('pad', v, f, mats=[M_RUB], smooth=False))
    # 바깥 끝 바퀴 2개(옮길 때 쓰는 바퀴)
    for x in (-BASE_W / 2 + 0.06, BASE_W / 2 - 0.06):
        v, f = lathe([(0.0001, -0.018), (0.032, -0.018), (0.038, -0.010), (0.038, 0.010), (0.032, 0.018), (0.0001, 0.018)], 18)
        rot = Matrix.Rotation(np.pi / 2, 4, 'Y')
        v = [tuple(rot @ __import__('mathutils').Vector(p)) for p in v]
        v = [(p[0] + x + np.sign(x) * 0.012, p[1] + sg * (HW + BASE_L - 0.16), p[2] + 0.040) for p in v]
        objs.append(mesh_obj('wheel', v, f, mats=[M_RUB], angle=45))
    # 기둥 칼라(받침 위)
    v, f = lathe([(0.052, 0.150), (0.050, 0.175), (0.036, 0.215), (0.030, 0.235), (0.0001, 0.236)], 28)
    objs.append(mesh_obj('collar', [(x, y + py, z) for (x, y, z) in v], f, mats=[M_POST], angle=40))
    # 기둥
    objs.append(cyl(POST_R, 0.20, TOP - 0.004, 28, cy=py, mat=M_POST, name='post', caps=False))
    # 위 캡(검정) + 코드 도르래 홈
    v, f = lathe([(POST_R + 0.0015, TOP - 0.030), (POST_R + 0.0025, TOP - 0.026), (POST_R + 0.0025, TOP + 0.010),
                  (POST_R - 0.002, TOP + 0.018), (0.0001, TOP + 0.020)], 28)
    objs.append(mesh_obj('postcap', [(x, y + py, z) for (x, y, z) in v], f, mats=[M_RUB], angle=40))
    # 코드: 그물 위 끝 → 기둥 꼭대기 → 기둥 바깥면 따라 윈치로
    v, f = [], []
    path = [np.array([0.0, sg * (hw_net + 0.002), ytop(hw_net)]), np.array([0.0, py - sg * 0.004, TOP + 0.006]),
            np.array([0.0, py + sg * (POST_R + 0.004), TOP - 0.03]), np.array([0.0, py + sg * (POST_R + 0.004), 1.02])]
    for p in path:
        for k in range(5):
            an = 2 * np.pi * k / 5
            v.append(tuple(p + np.array([np.cos(an) * 0.002, sg * 0, np.sin(an) * 0.002]) + np.array([0, np.sin(an) * 0.0, 0])))
    for i in range(len(path) - 1):
        for k in range(5):
            k2 = (k + 1) % 5
            f.append((i * 5 + k, i * 5 + k2, (i + 1) * 5 + k2, (i + 1) * 5 + k))
    objs.append(mesh_obj('cable', v, f, mats=[M_CORD]))
    # 윈치: 기둥 바깥쪽 상자 + 드럼 + 크랭크 손잡이
    wy = py + sg * (POST_R + 0.020)
    v, f = [], []
    bx = [(-0.024, -0.020, 0.94), (0.024, -0.020, 0.94), (0.024, 0.020, 0.94), (-0.024, 0.020, 0.94),
          (-0.024, -0.020, 1.06), (0.024, -0.020, 1.06), (0.024, 0.020, 1.06), (-0.024, 0.020, 1.06)]
    v = [(x, wy + y, z) for (x, y, z) in bx]
    f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    wb = mesh_obj('winchbox', v, f, mats=[M_RUB], smooth=False)
    bv = wb.modifiers.new('bevel', 'BEVEL'); bv.width = 0.006; bv.segments = 2
    objs.append(wb)
    # 드럼 축(앞으로 튀어나옴) + 크랭크 팔 + 손잡이
    rotY = Matrix.Rotation(np.pi / 2, 4, 'Y')
    import mathutils
    def xcyl(r, x0, x1, cy_, cz, segs, mat, name):
        vv, ff = lathe([(0.0001, x0), (r, x0), (r, x1), (0.0001, x1)], segs)
        vv = [tuple(rotY @ mathutils.Vector((p[0], p[1], p[2]))) for p in vv]
        vv = [(p[0], p[1] + cy_, p[2] + cz) for p in vv]
        return mesh_obj(name, vv, ff, mats=[mat], angle=45)
    objs.append(xcyl(0.012, -0.040, 0.040, wy, 1.00, 16, M_MET, 'drum'))
    # 크랭크 팔(앞쪽 +x 면에서)
    v = [(0.041, wy - 0.005, 1.00 - 0.005), (0.041, wy + 0.005, 1.00 - 0.005), (0.041, wy + 0.005, 0.94),
         (0.041, wy - 0.005, 0.94), (0.047, wy - 0.005, 1.00 - 0.005), (0.047, wy + 0.005, 1.00 - 0.005),
         (0.047, wy + 0.005, 0.94), (0.047, wy - 0.005, 0.94)]
    v = [(x, y, z + 0.005) for (x, y, z) in v]
    f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    objs.append(mesh_obj('crank', v, f, mats=[M_MET], smooth=False))
    objs.append(xcyl(0.006, 0.047, 0.085, wy, 0.948, 12, M_RUB, 'knob'))

# ---------------- 하나로 합침
bpy.ops.object.select_all(action='DESELECT')
for o in objs:
    o.select_set(True)
bpy.context.view_layer.objects.active = objs[0]
# 모디파이어 먼저 적용(합치면 사라지므로)
for o in objs:
    if o.modifiers:
        bpy.context.view_layer.objects.active = o
        for md in list(o.modifiers):
            bpy.ops.object.modifier_apply(modifier=md.name)
bpy.context.view_layer.objects.active = objs[0]
bpy.ops.object.join()
net = bpy.context.view_layer.objects.active
net.name = 'net'
# 면 방향 정리(바깥을 향하게)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.normals_make_consistent(inside=False)
bpy.ops.object.mode_set(mode='OBJECT')
print('tris', tri_count())
os.makedirs(os.path.dirname(OUT), exist_ok=True)
export_glb(os.path.abspath(OUT), [net])
print('exported', os.path.abspath(OUT), os.path.getsize(OUT))
