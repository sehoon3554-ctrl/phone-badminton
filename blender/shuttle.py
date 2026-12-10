# 깃털 셔틀콕 (실제 크기) — bpy 절차적 모델링 → assets/models/shuttle.glb
# 실행: <bpy python> blender/shuttle.py
#
# 규약(js/models.js makeShuttle 과 같음, Three.js 로 읽은 뒤 기준):
#   · 원점 = 코르크 밑면(깃털이 꽂히는 면) 중심.
#   · 로컬 +Z = 코르크 끝(비행 방향): 코르크 꼭지 z ≈ +0.024, 깃털 열린 끝 z ≈ −0.066.
#   · 여기서는 Blender +Z 축을 따라 만든 뒤 X 축으로 +90° 돌려 +Z → −Y 로 보낸다.
#     glTF 내보내기((x, y, z) → (x, z, −y)) 후 −Y_blender = +Z_three.
#   · 코르크 지름 26.4 mm, 깃털 16개, 실 2줄, 스커트 열린 끝 지름 ≈ 66 mm, 전체 ≈ 90 mm.
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Matrix
from equip_util import reset, mesh_obj, principled, image_from_array, lathe, export_glb, tri_count

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'models', 'shuttle.glb')
reset()
rng = np.random.default_rng(7)

# ---------------- 텍스처: 깃털 날개(vane) — 둥근 끝, 깃가지(barb) 결, 알파로 윤곽
FW, FH = 128, 256
u = (np.arange(FW) + 0.5) / FW * 2 - 1          # −1 … 1 (폭)
v = (np.arange(FH) + 0.5) / FH                  # 0 = 아래(코르크 쪽) … 1 = 끝
U, Vv = np.meshgrid(u, v[::-1])                 # 행 0 = 위(끝)
# 반폭 윤곽: 아래는 좁고 위로 넓어지다가 끝은 둥글게
hw = 0.34 + 0.66 * np.clip(Vv / 0.55, 0, 1) ** 0.7
tip = np.clip((Vv - 0.80) / 0.20, 0, 1)
hw = hw * np.sqrt(np.clip(1 - tip ** 2, 0, 1))
edge = (hw - np.abs(U)) * FW / 2                 # 가장자리까지 픽셀 거리
alpha = np.clip(edge / 1.5, 0, 1)
# 깃가지 결: 깃대에서 바깥·위쪽으로 비스듬한 줄
barb = 0.5 + 0.5 * np.sin((Vv * 90 - np.abs(U) * 30) * 2 * np.pi / 6)
shade = 0.90 + 0.06 * barb + 0.03 * rng.standard_normal(U.shape)
shade -= 0.05 * np.clip(1 - np.abs(U) / 0.05, 0, 1)            # 깃대 그림자 선
alpha *= 0.93 + 0.07 * barb
alpha[np.abs(U) > hw] = 0
rgb = np.dstack([shade * 0.985, shade * 0.98, shade * 0.955])
fimg = image_from_array('feather', np.dstack([np.clip(rgb, 0, 1), np.clip(alpha, 0, 1)]))

# 코르크 밑면(깃털이 보이는 열린 쪽에서 보임): 코르크 질감
CW = 128
cx = (np.arange(CW) + 0.5) / CW * 2 - 1
CX, CY = np.meshgrid(cx, cx)
cn = rng.random((CW, CW))
cork_rgb = np.dstack([0.62 + 0.18 * cn, 0.47 + 0.14 * cn, 0.31 + 0.10 * cn])
cork_rgb *= (1 - 0.25 * (CX ** 2 + CY ** 2) ** 2)[..., None]
cimg = image_from_array('corkface', np.dstack([np.clip(cork_rgb, 0, 1), np.ones((CW, CW))]))

M_FEATH = principled('feather', '#ffffff', rough=0.8, image=fimg, alpha_from_image=True, double=True, sheen=0.3)
M_QUILL = principled('quill', '#efe8d6', rough=0.45)
M_CORK = principled('cork', '#f7f6f2', rough=0.5, coat=0.2)
M_CFACE = principled('corkface', '#ffffff', rough=0.9, image=cimg)
M_BAND = principled('band', '#1d3f9a', rough=0.4)
M_THREAD = principled('thread', '#2b2f38', rough=0.9)

objs = []
# ---------------- 코르크 (흰 PU 가죽으로 싼 반구 + 원통)
R, CYL, L = 0.0132, 0.011, 0.024
pts = [(0.0001, 0.0006), (R * 0.93, 0.0006), (R * 0.985, 0.0001), (R, 0.0010)]
for h in np.linspace(0.002, CYL, 4):
    pts.append((R, h))
for i in range(1, 9):
    a = i / 8 * np.pi / 2
    pts.append((max(1e-4, R * np.cos(a)), CYL + (L - CYL) * np.sin(a)))
v, f = lathe(pts[1:], 28)
cork = mesh_obj('cork', v, f, mats=[M_CORK], angle=50); objs.append(cork)
# 밑면(코르크 질감 원판, 살짝 오목)
n = 28
cv = [(0, 0, 0.0012)] + [(R * 0.93 * np.cos(2 * np.pi * i / n), R * 0.93 * np.sin(2 * np.pi * i / n), 0.0006) for i in range(n)]
cf = [(0, (i + 1) % n + 1, i + 1) for i in range(n)]
cuv = [(0.5 + x / (2 * R), 0.5 + y / (2 * R)) for (x, y, _) in cv]
cface = mesh_obj('corkface', cv, cf, mats=[M_CFACE], uvs=cuv, smooth=False); objs.append(cface)
# 띠(코르크 아래쪽의 얇은 색 테이프)
bp = [(R + 0.00005, 0.0016), (R + 0.00035, 0.0019), (R + 0.00035, 0.0052), (R + 0.00005, 0.0055)]
v, f = lathe(bp, 28)
band = mesh_obj('band', v, f, mats=[M_BAND]); objs.append(band)

# ---------------- 깃털 16개
NF = 16
QB = np.array([0.0102, -0.0005])      # 깃대 뿌리 (반지름, z)
QT = np.array([0.0290, -0.0660])      # 깃대 끝 (스커트 열린 끝)
S0, S1 = 0.33, 1.0                    # 날개가 붙는 구간(깃대 길이 비율)
VW = 0.0086                           # 날개 최대 반폭
BETA = np.radians(13)                 # 겹침(기와처럼)용 비틀림
NV, NU = 9, 5
fv, ff, fuv = [], [], []
qv, qf = [], []


def quill_point(s, phi):
    r = QB[0] + (QT[0] - QB[0]) * s
    z = QB[1] + (QT[1] - QB[1]) * s
    return np.array([r * np.cos(phi), r * np.sin(phi), z])


for k in range(NF):
    phi = 2 * np.pi * k / NF
    rad = np.array([np.cos(phi), np.sin(phi), 0.0])
    tan = np.array([-np.sin(phi), np.cos(phi), 0.0])
    q0, q1 = quill_point(0, phi), quill_point(1, phi)
    qd = (q1 - q0) / np.linalg.norm(q1 - q0)
    nrm = np.cross(tan, qd); nrm /= np.linalg.norm(nrm)      # 바깥쪽 법선(대략 radial)
    if np.dot(nrm, rad) < 0:
        nrm = -nrm
    wdir = np.cos(BETA) * tan + np.sin(BETA) * nrm
    base = len(fv)
    for i in range(NV):
        s = S0 + (S1 - S0) * i / (NV - 1)
        c = quill_point(s, phi) + nrm * 0.0004
        for j in range(NU):
            x = -1 + 2 * j / (NU - 1)
            cup = 0.0011 * x * x * (0.4 + 0.6 * (i / (NV - 1)))      # 살짝 오목하게(바깥으로 휨)
            p = c + wdir * x * VW + nrm * cup
            # 끝으로 갈수록 바깥으로 아주 살짝 젖혀짐
            p = p + rad * 0.0012 * (i / (NV - 1)) ** 2
            fv.append(tuple(p))
            fuv.append(((x + 1) / 2, i / (NV - 1)))
    for i in range(NV - 1):
        for j in range(NU - 1):
            a0 = base + i * NU + j
            ff.append((a0, a0 + 1, a0 + NU + 1, a0 + NU))
    # 깃대: 가늘어지는 4각 → 둥근 느낌의 6각 관
    qb = len(qv)
    NS = 5
    for i in range(NS):
        s = i / (NS - 1)
        c = quill_point(s * 0.97, phi)
        rr = 0.0009 * (1 - s) + 0.00035 * s
        for m in range(6):
            a = 2 * np.pi * m / 6
            p = c + (np.cos(a) * tan + np.sin(a) * nrm) * rr
            qv.append(tuple(p))
    for i in range(NS - 1):
        for m in range(6):
            m2 = (m + 1) % 6
            qf.append((qb + i * 6 + m, qb + i * 6 + m2, qb + (i + 1) * 6 + m2, qb + (i + 1) * 6 + m))

vanes = mesh_obj('feathers', fv, ff, mats=[M_FEATH], uvs=fuv); objs.append(vanes)
quills = mesh_obj('quills', qv, qf, mats=[M_QUILL]); objs.append(quills)

# ---------------- 실 2줄: 깃대 사이를 안팎으로 엮으며 도는 가는 관
tv, tf = [], []
for s in (0.20, 0.34):
    pts = []
    M = NF * 4
    for i in range(M):
        phi = 2 * np.pi * i / M
        p = quill_point(s, phi)
        rad = np.array([np.cos(phi), np.sin(phi), 0])
        p = p + rad * (0.0008 + 0.0005 * np.cos(phi * NF))      # 깃대 바깥을 감아 지나감
        pts.append(p)
    pts = np.array(pts)
    base = len(tv)
    for i in range(M):
        t = pts[(i + 1) % M] - pts[i - 1]; t /= np.linalg.norm(t)
        up = np.array([0, 0, 1.0])
        sd = np.cross(t, up); sd /= np.linalg.norm(sd)
        for m in range(4):
            a = 2 * np.pi * m / 4 + np.pi / 4
            tv.append(tuple(pts[i] + (np.cos(a) * sd * 0.0006 + np.sin(a) * up * 0.0006)))
    for i in range(M):
        i2 = (i + 1) % M
        for m in range(4):
            m2 = (m + 1) % 4
            tf.append((base + i * 4 + m, base + i2 * 4 + m, base + i2 * 4 + m2, base + i * 4 + m2))
threads = mesh_obj('threads', tv, tf, mats=[M_THREAD]); objs.append(threads)

# ---------------- 축 돌리기(+Z → −Y_blender = +Z_three) 후 하나로 합침
rot = Matrix.Rotation(np.radians(90), 4, 'X')
for o in objs:
    o.data.transform(rot)
bpy.ops.object.select_all(action='DESELECT')
for o in objs:
    o.select_set(True)
bpy.context.view_layer.objects.active = vanes
bpy.ops.object.join()
sh = bpy.context.view_layer.objects.active
sh.name = 'shuttle'
print('tris', tri_count())
os.makedirs(os.path.dirname(OUT), exist_ok=True)
export_glb(os.path.abspath(OUT), [sh])
print('exported', os.path.abspath(OUT), os.path.getsize(OUT))
