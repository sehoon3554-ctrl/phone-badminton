# 경기장 구조물(코트·심판석·선심 의자·관중석·좌석·LED 광고판 틀)을 절차적으로 만드는 Blender 스크립트
# 실행: bpyenv/bin/python blender/venue.py -- [--render]
# 모든 형상은 "게임 좌표"(x=코트 길이, y=위, z=코트 폭, 미터)로 만든 뒤 마지막에 Blender 좌표(x, -z, y)로 바꿔서 내보냄
# (glTF 내보내기가 Blender Z-up → glTF Y-up 으로 바꾸므로 결과 glb 는 게임 좌표와 같아짐)
import bpy, bmesh, math, os, sys
import numpy as np
from mathutils import Vector, Matrix

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets', 'models')
SCRATCH = os.environ.get('VENUE_SCRATCH', '/tmp/claude-0/s/907011827503/scratchpad/venue')
os.makedirs(OUT, exist_ok=True); os.makedirs(SCRATCH, exist_ok=True)
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []

# 게임 상수 (game3d.js / arena.js 와 같음)
COURT, HALF_W, NET_X = 13.4, 3.05, 6.7
BX0, BX1, BZ = -4.2, COURT + 3.8, HALF_W + 3.2

bpy.ops.wm.read_factory_settings(use_empty=True)
rng = np.random.default_rng(7)


def lin(h):  # sRGB hex → 선형 RGBA
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1.0,)


G2B = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))  # 게임(x,y,z) → Blender(x,-z,y)


def roty(a, t=(0, 0, 0)):  # 게임 좌표의 y축 회전(three.js rotation.y 와 같은 방향) + 이동
    c, s = math.cos(a), math.sin(a)
    return Matrix(((c, 0, s, t[0]), (0, 1, 0, t[1]), (-s, 0, c, t[2]), (0, 0, 0, 1)))


def rotx(a, pivot=(0, 0, 0)):
    p = Vector(pivot)
    return Matrix.Translation(p) @ Matrix.Rotation(a, 4, 'X') @ Matrix.Translation(-p)


class MB:
    """게임 좌표로 조립하는 메시 빌더(면마다 꼭짓점 색, 재질 번호)"""

    def __init__(s, name):
        s.name = name; s.bm = bmesh.new()
        s.cl = s.bm.loops.layers.float_color.new('Color'); s.uv = s.bm.loops.layers.uv.new('UVMap')

    def _new(s, before):
        return [f for f in s.bm.faces if f not in before]

    def _fin(s, faces, color, mat=0, smooth=False, M=None):
        if M is not None:
            vs = list({v for f in faces for v in f.verts})
            bmesh.ops.transform(s.bm, matrix=M, verts=vs)
        for f in faces:
            f.smooth = smooth; f.material_index = mat
            for l in f.loops: l[s.cl] = color
        return faces

    def _bevel(s, faces, bev, seg):
        if bev <= 0: return
        es = list({e for f in faces for e in f.edges})
        bmesh.ops.bevel(s.bm, geom=es, offset=bev, segments=seg, profile=0.5, affect='EDGES', clamp_overlap=True)

    def hexa(s, P, color, bev=0, seg=1, M=None, mat=0, smooth=False):
        """P: 8점 [아래 4점(반시계, 위에서 봄), 위 4점] — 볼록 육면체"""
        before = set(s.bm.faces)
        v = [s.bm.verts.new(p) for p in P]
        for idx in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
            s.bm.faces.new([v[i] for i in idx])
        nf = s._new(before)
        bmesh.ops.recalc_face_normals(s.bm, faces=nf)
        s._bevel(nf, bev, seg)
        return s._fin(s._new(before), color, mat, smooth, M)

    def box(s, x0, x1, y0, y1, z0, z1, color, bev=0, seg=1, M=None, mat=0):
        return s.hexa([(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1),
                       (x0, y1, z0), (x1, y1, z0), (x1, y1, z1), (x0, y1, z1)], color, bev, seg, M, mat)

    def beam(s, p0, p1, w, h, color, up=(0, 1, 0), bev=0, M=None, mat=0):
        """p0→p1 방향 사각 단면 막대 (w: 옆 폭, h: up 방향 두께)"""
        p0, p1 = Vector(p0), Vector(p1); d = (p1 - p0).normalized()
        side = d.cross(Vector(up)).normalized(); u = side.cross(d).normalized()
        P = []
        for base in (p0, p1):
            for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                P.append(base + side * (a * w / 2) + u * (b * h / 2))
        before = set(s.bm.faces)
        v = [s.bm.verts.new(p) for p in P]
        for idx in ((0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)):
            s.bm.faces.new([v[i] for i in idx])
        nf = s._new(before); bmesh.ops.recalc_face_normals(s.bm, faces=nf)
        s._bevel(nf, bev, 1)
        return s._fin(s._new(before), color, mat, False, M)

    def tube(s, p0, p1, r, color, seg=10, M=None, mat=0, caps=True):
        p0, p1 = Vector(p0), Vector(p1); d = p1 - p0
        rot = d.to_track_quat('Z', 'Y').to_matrix().to_4x4()
        T = Matrix.Translation((p0 + p1) / 2) @ rot
        before = set(s.bm.faces)
        bmesh.ops.create_cone(s.bm, cap_ends=caps, segments=seg, radius1=r, radius2=r, depth=d.length, matrix=T)
        nf = s._new(before)
        for f in nf:  # 옆면만 부드럽게
            f.smooth = len(f.verts) == 4
        res = s._fin(nf, color, mat, False, M)
        for f in nf: f.smooth = len(f.verts) == 4
        return res

    def quad(s, P, color, normal, uv=None, M=None, mat=0):
        before = set(s.bm.faces)
        v = [s.bm.verts.new(p) for p in P]
        f = s.bm.faces.new(v); f.normal_update()
        if f.normal.dot(Vector(normal)) < 0:
            f.normal_flip(); uv = uv[::-1] if uv else None; v = v[::-1]
        if uv:
            for l in f.loops:
                l[s.uv].uv = uv[v.index(l.vert)]
        return s._fin([f], color, mat, False, M)

    def obj(s, mats):
        bmesh.ops.remove_doubles(s.bm, verts=s.bm.verts, dist=0.0)  # 같은 점만 (모양 그대로)
        bmesh.ops.transform(s.bm, matrix=G2B, verts=s.bm.verts)
        me = bpy.data.meshes.new(s.name); s.bm.to_mesh(me); s.bm.free()
        for m in mats: me.materials.append(m)
        if 'Color' in me.color_attributes:
            me.color_attributes.active_color = me.color_attributes['Color']
        o = bpy.data.objects.new(s.name, me); bpy.context.scene.collection.objects.link(o)
        return o


def material(name, rough=0.6, metal=0.0, color=None, image=None, vcol=False, emit=None, spec=0.5):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes['Principled BSDF']
    b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if 'Specular IOR Level' in b.inputs: b.inputs['Specular IOR Level'].default_value = spec
    if color: b.inputs['Base Color'].default_value = lin(color)
    if image:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = image
        nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
        if emit:
            nt.links.new(t.outputs['Color'], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = emit
    elif vcol:
        a = nt.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'Color'
        nt.links.new(a.outputs['Color'], b.inputs['Base Color'])
    return m


def save_image(name, arr, path, quality=88):
    """arr: (h, w, 3) sRGB 0..1, 행 0 = 아래(v=0)"""
    h, w, _ = arr.shape
    img = bpy.data.images.new(name, w, h, alpha=False)
    rgba = np.concatenate([np.clip(arr, 0, 1), np.ones((h, w, 1))], axis=2).astype(np.float32)
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = path; img.file_format = 'JPEG' if path.endswith('.jpg') else 'PNG'
    img.save(filepath=path, quality=quality)
    img2 = bpy.data.images.load(path); bpy.data.images.remove(img)
    return img2


def hex3(h): h = h.lstrip('#'); return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])


def blur(a, k):
    for ax in (0, 1):
        a = sum(np.roll(a, i, axis=ax) for i in range(-k, k + 1)) / (2 * k + 1)
    return a


# =====================================================================================
# 1) 코트: 체육관 바닥 + 경기 구역(하늘색) + 초록 코트 매트(무늬) + 라인(4cm 기하) + 빨간 카펫
# =====================================================================================
def build_court():
    objs = []
    MX0, MX1, MZ = -0.8, COURT + 0.8, HALF_W + 0.7   # 매트 15 x 7.5 m
    # 매트 텍스처: 길이 방향 띠(폭 1.5m)마다 살짝 다른 결 + 이음매 + 미세한 알갱이
    W, H = 1024, 512
    base = hex3('#12ad6c')
    v = (np.arange(H) + 0.5) / H; zz = MZ * 2 * v - MZ
    strip = np.floor((zz + MZ) / 1.5).astype(int)
    shade = np.array([1.0, 0.975, 1.012, 0.985, 1.005, 0.99])[strip % 6]
    noise = blur(rng.normal(0, 1, (H, W)), 1) * 0.018 + blur(rng.normal(0, 1, (H, W)), 12) * 0.05
    tex = base[None, None, :] * (shade[:, None, None] + noise[:, :, None])
    seamz = np.array([-2.25, -0.75, 0.75, 2.25]); pz = (seamz + MZ) / (2 * MZ) * H
    for p in pz:
        i = int(round(p)); tex[i - 1:i + 1] *= 0.86; tex[i + 1:i + 2] *= 1.05
    # 매트 끝단 테두리(살짝 어두운 마감)
    edge = np.minimum.outer(np.minimum(np.arange(H), H - 1 - np.arange(H)), np.minimum(np.arange(W), W - 1 - np.arange(W)))
    tex *= np.where(edge < 3, 0.8, 1.0)[:, :, None]
    mat_img = save_image('court_mat', tex, os.path.join(SCRATCH, 'court_mat.jpg'), 85)

    # 카펫 텍스처: 코트 쪽 가운데를 중심으로 퍼지는 동심 호 + 테두리
    CW, CH = 512, 160; cl, cd = hex3('#e8735f'), hex3('#c94a3d')
    u = (np.arange(CW) + 0.5) / CW * 7.0; vv = (np.arange(CH) + 0.5) / CH * 2.2
    X, Y = np.meshgrid(u, vv)
    r = np.hypot(X - 3.5, Y + 0.05)
    ring = np.abs(((r - 0.1) / 0.24) % 1.0 - 0.5)                 # 0..0.5
    band = np.clip((0.16 - ring) / 0.03 + 0.5, 0, 1)
    fine = np.clip((0.035 - np.abs(((r) / 0.24) % 1.0 - 0.5 + 0.0)) / 0.01, 0, 1) * 0.0
    t = cl[None, None] * (1 - band[..., None] * 0.9) + cd[None, None] * band[..., None] * 0.9
    db = np.minimum.reduce([X, 7.0 - X, Y, 2.2 - Y])
    t = np.where((db < 0.09)[..., None], cd * 0.92, t)
    t = np.where(((db > 0.12) & (db < 0.14))[..., None], cd, t)
    t *= (1 + blur(rng.normal(0, 1, (CH, CW)), 1) * 0.04)[..., None]
    carpet_img = save_image('carpet', t, os.path.join(SCRATCH, 'carpet.jpg'), 85)

    m_floor = material('hall_floor', 0.85, color='#1b2c47')
    m_fop = material('fop_mat', 0.7, color='#3f8fcc', spec=0.4)
    m_court = material('court_mat', 0.42, image=mat_img, spec=0.55)
    m_line = material('court_lines', 0.45, color='#f4f6f1')
    m_carpet = material('carpet', 0.95, image=carpet_img, spec=0.2)

    b = MB('hall_floor'); w = (1, 1, 1, 1)
    b.quad([(COURT / 2 - 60, -0.02, -40), (COURT / 2 + 60, -0.02, -40), (COURT / 2 + 60, -0.02, 40), (COURT / 2 - 60, -0.02, 40)], w, (0, 1, 0))
    objs.append(b.obj([m_floor]))

    b = MB('fop'); fx0, fx1, fz = COURT / 2 - (COURT + 8) / 2, COURT / 2 + (COURT + 8) / 2, HALF_W + 3.25
    b.box(fx0, fx1, -0.012, -0.006, -fz, fz, w, bev=0.003)
    objs.append(b.obj([m_fop]))

    b = MB('court_mat')
    y0, y1 = -0.006, 0.0
    UV = lambda x, z: ((x - MX0) / (MX1 - MX0), (z + MZ) / (2 * MZ))
    P = [(MX0, y1, -MZ), (MX1, y1, -MZ), (MX1, y1, MZ), (MX0, y1, MZ)]
    b.quad(P, w, (0, 1, 0), uv=[UV(p[0], p[2]) for p in P])
    for (xa, za, xb, zb, n) in ((MX0, -MZ, MX1, -MZ, (0, 0, -1)), (MX1, -MZ, MX1, MZ, (1, 0, 0)), (MX1, MZ, MX0, MZ, (0, 0, 1)), (MX0, MZ, MX0, -MZ, (-1, 0, 0))):
        Q = [(xa, y0, za), (xb, y0, zb), (xb, y1, zb), (xa, y1, za)]
        b.quad(Q, w, n, uv=[(0.001, 0.001)] * 4)
    objs.append(b.obj([m_court]))

    # BWF 라인 (폭 40mm, 바깥 모서리 = 규격 치수; 라인은 그 라인이 정하는 구역에 포함)
    b = MB('court_lines'); LW, LY = 0.04, 0.003
    R = []
    R += [(0, LW, -HALF_W, HALF_W), (COURT - LW, COURT, -HALF_W, HALF_W)]                       # 베이스라인
    R += [(0, COURT, -HALF_W, -HALF_W + LW), (0, COURT, HALF_W - LW, HALF_W)]                     # 복식 옆줄
    R += [(0, COURT, -2.59, -2.59 + LW), (0, COURT, 2.59 - LW, 2.59)]                             # 단식 옆줄
    R += [(NET_X - 1.98, NET_X - 1.98 + LW, -HALF_W, HALF_W), (NET_X + 1.98 - LW, NET_X + 1.98, -HALF_W, HALF_W)]  # 숏 서비스
    R += [(0.76 - LW, 0.76, -HALF_W, HALF_W), (COURT - 0.76, COURT - 0.76 + LW, -HALF_W, HALF_W)]   # 복식 롱 서비스
    R += [(0, NET_X - 1.98, -LW / 2, LW / 2), (NET_X + 1.98, COURT, -LW / 2, LW / 2)]               # 센터 라인
    for x0, x1, z0, z1 in R:
        b.quad([(x0, LY, z0), (x1, LY, z0), (x1, LY, z1), (x0, LY, z1)], w, (0, 1, 0))
    objs.append(b.obj([m_line]))

    # 카펫: 네트 양옆(주심/서비스 심판 쪽) 7 x 2.2 m, 두께 4mm, v=0 이 코트 쪽
    b = MB('carpets')
    for sz in (-1, 1):
        zc0 = sz * (HALF_W + 1.0); zc1 = sz * (HALF_W + 3.2)
        x0, x1 = NET_X - 3.5, NET_X + 3.5; yt = -0.002
        P = [(x0, yt, zc0), (x1, yt, zc0), (x1, yt, zc1), (x0, yt, zc1)]
        b.quad(P, w, (0, 1, 0), uv=[(0, 0), (1, 0), (1, 1), (0, 1)])
        for (pa, pb) in ((P[0], P[1]), (P[1], P[2]), (P[2], P[3]), (P[3], P[0])):
            mid = Vector(((pa[0] + pb[0]) / 2 - NET_X, 0, (pa[2] + pb[2]) / 2 - sz * (HALF_W + 2.1)))
            b.quad([(pa[0], -0.0065, pa[2]), (pb[0], -0.0065, pb[2]), (pb[0], yt, pb[2]), (pa[0], yt, pa[2])], w, mid, uv=[(0.01, 0.01)] * 4)
    objs.append(b.obj([m_carpet]))
    return objs


# =====================================================================================
# 2) 주심 의자: 원점 = 기둥 바닥 중심, 코트(+z) 쪽을 봄. 발판 윗면 y=1.70, 방석 윗면 y=2.15
# =====================================================================================
BLUE, BLUE2, DARK, BLACK, METAL, LIGHT, WHITE = lin('#2346a8'), lin('#2c56c4'), lin('#2a2e35'), lin('#16181d'), lin('#9aa0a8'), lin('#cfd3d8'), lin('#eef1f5')


def build_umpire_chair():
    b = MB('umpire_chair')
    b.box(-0.47, 0.47, 0, 0.05, -0.47, 0.47, DARK, bev=0.012)                         # 받침
    def col(y0, y1, k0, k1, c, bev=0.025, grow=0.0):
        return b.hexa([(-k0 - grow, y0, -k0 - grow), (k0 + grow, y0, -k0 - grow), (k0 + grow, y0, k0 + grow), (-k0 - grow, y0, k0 + grow),
                       (-k1 - grow, y1, -k1 - grow), (k1 + grow, y1, -k1 - grow), (k1 + grow, y1, k1 + grow), (-k1 - grow, y1, k1 + grow)], c, bev=bev, seg=2)
    kk = lambda y: 0.42 + (0.32 - 0.42) * (y - 0.05) / (1.62 - 0.05)
    col(0.05, 1.62, 0.42, 0.32, BLUE)                                                   # 몸통(위로 좁아짐)
    for ya, yb in ((0.14, 0.18), (1.44, 1.50)):                                         # 흰 띠
        col(ya, yb, kk(ya), kk(yb), WHITE, bev=0.004, grow=0.006)
    # 앞면 장식 패널(조금 밝은 파랑)
    za, zb = kk(0.35) + 0.004, kk(1.30) + 0.004
    b.hexa([(-0.27, 0.35, za - 0.01), (0.27, 0.35, za - 0.01), (0.27, 0.35, za), (-0.27, 0.35, za),
            (-0.21, 1.30, zb - 0.01), (0.21, 1.30, zb - 0.01), (0.21, 1.30, zb), (-0.21, 1.30, zb)], BLUE2, bev=0.003)
    b.box(-0.52, 0.52, 1.62, 1.70, -0.45, 0.58, DARK, bev=0.015, seg=2)                # 발판
    for x in (-0.3, 0.3): b.tube((x, 1.70, 0.52), (x, 1.82, 0.52), 0.016, METAL)
    b.tube((-0.32, 1.82, 0.52), (0.32, 1.82, 0.52), 0.02, METAL, seg=12)                # 발 받침대
    b.box(-0.26, 0.26, 1.70, 2.06, -0.26, 0.14, BLUE, bev=0.02, seg=2)                 # 좌석 받침
    b.box(-0.27, 0.27, 2.06, 2.15, -0.24, 0.27, BLACK, bev=0.03, seg=3)                # 방석
    M = rotx(math.radians(-9), (0, 2.15, -0.26))
    b.box(-0.27, 0.27, 2.12, 2.80, -0.33, -0.28, BLUE, bev=0.015, seg=2, M=M)           # 등받이 껍데기
    b.box(-0.25, 0.25, 2.20, 2.77, -0.285, -0.22, BLACK, bev=0.025, seg=3, M=M)         # 등받이 쿠션
    for x in (-1, 1):                                                                    # 팔걸이
        b.box(x * 0.29 - 0.025, x * 0.29 + 0.025, 2.15, 2.33, 0.08, 0.13, BLUE, bev=0.01)
        b.box(x * 0.29 - 0.035, x * 0.29 + 0.035, 2.33, 2.38, -0.27, 0.20, BLACK, bev=0.015, seg=2)
    # 작은 책상(주심의 오른손 쪽 = -x, 카메라 쪽)
    Md = Matrix.Translation((-0.50, 2.40, 0.10)) @ Matrix.Rotation(math.radians(-10), 4, 'Z')
    b.box(-0.17, 0.17, -0.012, 0.012, -0.16, 0.16, LIGHT, bev=0.006, M=Md)
    b.box(-0.17, 0.17, 0.0, 0.035, -0.16, -0.14, DARK, bev=0.004, M=Md)                 # 펜 턱
    b.tube((-0.33, 2.12, 0.10), (-0.48, 2.385, 0.10), 0.014, METAL)
    b.tube((-0.33, 2.30, -0.05), (-0.48, 2.385, 0.02), 0.012, METAL)
    # 뒤쪽 계단(사다리) + 손잡이
    zb0, zt = -1.18, -0.45
    for x in (-0.31, 0.31):
        b.beam((x, 0.0, zb0), (x, 1.66, zt), 0.04, 0.09, DARK, up=(0, 1, 0), bev=0.006)
    for i in range(1, 5):
        y = 0.336 * i; z = zb0 + (zt - zb0) * y / 1.66
        b.box(-0.29, 0.29, y - 0.03, y, z - 0.11, z + 0.11, METAL, bev=0.008)
        b.box(-0.29, 0.29, y - 0.004, y + 0.002, z + 0.09, z + 0.11, lin('#e0b400'))   # 계단 앞 모서리(노란 미끄럼 방지)
    for x in (-0.37, 0.37):
        b.tube((x, 0.0, zb0), (x, 0.95, zb0), 0.017, METAL)
        b.tube((x, 0.95, zb0), (x, 2.55, zt + 0.05), 0.017, METAL)
        b.tube((x, 1.70, zt + 0.05), (x, 2.55, zt + 0.05), 0.017, METAL)
        b.tube((x, 2.55, zt + 0.05), (x * 0.82, 2.55, -0.27), 0.017, METAL)
    return b.obj([material('umpire_chair', 0.5, vcol=True)])


# =====================================================================================
# 3) 선심/서비스 심판 의자: 원점 = 방석 중심 아래 바닥, 앉은 사람이 +x 를 봄, 방석 윗면 y=0.46
# =====================================================================================
def build_judge_chair():
    b = MB('judge_chair'); F, P = lin('#2b2e33'), lin('#1b1d22')
    for x, z in ((0.19, 0.19), (0.19, -0.19), (-0.19, 0.19), (-0.19, -0.19)):
        b.tube((x * 1.08, 0.0, z * 1.08), (x, 0.40, z), 0.012, F, seg=8)
        b.tube((x * 1.08, 0.0, z * 1.08), (x * 1.08, 0.008, z * 1.08), 0.018, BLACK, seg=8)   # 발 고무
    for z in (-0.19, 0.19): b.tube((0.19, 0.40, z), (-0.19, 0.40, z), 0.012, F, seg=8)
    for x in (-0.19, 0.19): b.tube((x, 0.40, -0.19), (x, 0.40, 0.19), 0.012, F, seg=8)
    b.box(-0.22, 0.22, 0.405, 0.46, -0.22, 0.22, P, bev=0.022, seg=3)                       # 방석
    for z in (-0.19, 0.19): b.tube((-0.19, 0.40, z), (-0.25, 0.88, z), 0.012, F, seg=8)      # 뒤 기둥
    M = Matrix.Translation((-0.235, 0.74, 0)) @ Matrix.Rotation(math.radians(-8), 4, 'Z')
    b.box(-0.025, 0.025, -0.14, 0.14, -0.21, 0.21, P, bev=0.02, seg=3, M=M)                 # 등받이
    return b.obj([material('judge_chair', 0.55, vcol=True)])


# =====================================================================================
# 4) 관중석 좌석 1개(인스턴스용): 원점 = 계단 바닥(좌석 자리), 앞(코트 쪽) = +z, 앉는 면 y≈0.44
# =====================================================================================
SEAT_G, SEAT_D = lin('#1f8a4c'), lin('#33373d')


def build_seat():
    b = MB('stadium_seat')
    for x in (-0.235, 0.235):                                                                  # 옆 지지대(앞뒤로 좁아짐)
        b.hexa([(x - 0.012, 0, -0.24), (x + 0.012, 0, -0.24), (x + 0.012, 0, 0.06), (x - 0.012, 0, 0.06),
                (x - 0.012, 0.56, -0.27), (x + 0.012, 0.56, -0.27), (x + 0.012, 0.56, -0.17), (x - 0.012, 0.56, -0.17)], SEAT_D)
    b.box(-0.22, 0.22, 0.375, 0.405, -0.20, -0.16, SEAT_D)                                     # 앉는 판 축
    Mp = rotx(math.radians(4), (0, 0.42, -0.18))
    b.box(-0.205, 0.205, 0.405, 0.44, -0.17, 0.24, SEAT_G, bev=0.014, M=Mp)                   # 앉는 판
    # 등판: 평면에서 살짝 감싼 곡면(5조각), 뒤로 기울어짐
    Mb = rotx(math.radians(-13), (0, 0.46, -0.20))
    n = 5; R = 0.7; w = 0.41; t = 0.022
    pts = []
    for i in range(n + 1):
        a = (i / n - 0.5) * (w / R)
        pts.append((R * math.sin(a), -0.20 - (R - R * math.cos(a))))
    before = set(b.bm.faces)
    bot, top = 0.46, 0.84
    ring = []
    for (x, z) in pts:
        ring.append([b.bm.verts.new((x, y, z + dz)) for y in (bot, top) for dz in (0, -t)])  # [front-bot, back-bot, front-top, back-top]
    for i in range(n):
        A, B = ring[i], ring[i + 1]
        b.bm.faces.new([A[0], B[0], B[2], A[2]])   # 앞
        b.bm.faces.new([A[1], A[3], B[3], B[1]])   # 뒤
        b.bm.faces.new([A[2], B[2], B[3], A[3]])   # 위
        b.bm.faces.new([A[0], A[1], B[1], B[0]])   # 아래
    b.bm.faces.new([ring[0][0], ring[0][2], ring[0][3], ring[0][1]])
    b.bm.faces.new([ring[-1][0], ring[-1][1], ring[-1][3], ring[-1][2]])
    nf = b._new(before); bmesh.ops.recalc_face_normals(b.bm, faces=nf)
    tope = [e for e in {e for f in nf for e in f.edges} if all(v.co.y > top - 1e-4 for v in e.verts) and abs(e.verts[0].co.x - e.verts[1].co.x) > 1e-4]
    bmesh.ops.bevel(b.bm, geom=tope, offset=0.01, segments=1, profile=0.5, affect='EDGES', clamp_overlap=True)
    b._fin(b._new(before), SEAT_G, M=Mb)
    return b.obj([material('seat', 0.38, vcol=True, spec=0.6)])


# =====================================================================================
# 5) 관중석 구조(좌석 제외): arena.js 의 stand(cx, cz, len, rotY, rows, d0) 와 같은 배치
#    행 r: 중심 거리 d0+0.85r, 깊이 0.85, 높이 1.6+0.45r. 통로(계단) 위치 AISLES(s 좌표) — venue.js 와 같아야 함
# =====================================================================================
STANDS = [  # cx, cz, len, rotY, rows, d0, aisles
    (COURT / 2, -BZ, BX1 - BX0 + 4, math.pi, 11, 3.0, (-6.5, 6.5)),
    (COURT / 2, BZ, BX1 - BX0 + 4, 0.0, 11, 3.0, (-6.5, 6.5)),
    (BX1, 0.0, BZ * 2 + 4, math.pi / 2, 11, 4.0, (-4.5, 4.5)),
]
AISLE_W = 1.2


def build_stands():
    b = MB('stands'); rail = MB('stand_rails')
    TREAD, TREAD2, RISER, FASCIA, NOSE, AIS, WALL = lin('#2b3a33'), lin('#27352f'), lin('#1c2622'), lin('#18223a'), lin('#56635c'), lin('#4a5550'), lin('#121821')
    YEL = lin('#c9a227')
    for (cx, cz, L, ry, rows, d0, aisles) in STANDS:
        M = roty(ry, (cx, 0, cz)); hl = L / 2
        D = [d0 + 0.85 * r for r in range(rows)]; Hh = [1.6 + 0.45 * r for r in range(rows)]
        for r in range(rows):
            z0, z1, h = D[r] - 0.425, D[r] + 0.425, Hh[r]; hp = Hh[r - 1] if r else 0.0
            tc = TREAD if r % 2 == 0 else TREAD2
            b.quad([(-hl, h, z0 + 0.05), (hl, h, z0 + 0.05), (hl, h, z1), (-hl, h, z1)], tc, (0, 1, 0), M=M)
            b.quad([(-hl, h, z0), (hl, h, z0), (hl, h, z0 + 0.05), (-hl, h, z0 + 0.05)], NOSE, (0, 1, 0), M=M)
            if r == 0:  # 앞 벽: 짙은 남색 + 위쪽 초록 띠 + 금속 덮개
                b.quad([(-hl, 0, z0), (hl, 0, z0), (hl, h - 0.16, z0), (-hl, h - 0.16, z0)], FASCIA, (0, 0, -1), M=M)
                b.quad([(-hl, h - 0.16, z0), (hl, h - 0.16, z0), (hl, h - 0.10, z0), (-hl, h - 0.10, z0)], lin('#1f8a4c'), (0, 0, -1), M=M)
                b.quad([(-hl, h - 0.10, z0), (hl, h - 0.10, z0), (hl, h, z0), (-hl, h, z0)], FASCIA, (0, 0, -1), M=M)
                b.box(-hl, hl, h - 0.02, h + 0.015, z0 - 0.03, z0 + 0.06, lin('#6b737c'), M=M)
            else:
                b.quad([(-hl, hp, z0), (hl, hp, z0), (hl, h, z0), (-hl, h, z0)], RISER, (0, 0, -1), M=M)
            for sx in (-1, 1):
                b.quad([(sx * hl, 0, z0), (sx * hl, 0, z1), (sx * hl, h, z1), (sx * hl, h, z0)], RISER, (sx, 0, 0), M=M)
            for a in aisles:  # 통로 중간 계단 + 노란 모서리
                if r < rows - 1:
                    b.box(a - AISLE_W / 2, a + AISLE_W / 2, h, h + 0.225, D[r], z1, AIS, M=M)
                    b.box(a - AISLE_W / 2, a + AISLE_W / 2, h + 0.225, h + 0.229, D[r], D[r] + 0.04, YEL, M=M)
                b.box(a - AISLE_W / 2, a + AISLE_W / 2, h, h + 0.004, z0, z0 + 0.04, YEL, M=M)
        # 뒤 벽(맨 윗줄 뒤로 2.4m 더 올라감)
        zb = D[-1] + 0.425; ht = Hh[-1] + 2.4
        b.box(-hl, hl, 0, ht, zb, zb + 0.25, WALL, M=M)
        # 맨 앞 난간(앞 벽 위) + 통로 가운데 손잡이
        zr = D[0] - 0.425 + 0.05; yr = Hh[0]
        nposts = int(L / 1.6)
        for i in range(nposts + 1):
            x = -hl + 0.05 + (L - 0.1) * i / nposts
            rail.box(x - 0.02, x + 0.02, yr, yr + 0.95, zr - 0.02, zr + 0.02, METAL, M=M)
        rail.tube((-hl, yr + 0.95, zr), (hl, yr + 0.95, zr), 0.028, METAL, seg=10, M=M)
        rail.tube((-hl, yr + 0.5, zr), (hl, yr + 0.5, zr), 0.015, METAL, seg=8, M=M)
        for a in aisles:
            p0 = (a, Hh[0] + 0.9, D[0]); p1 = (a, Hh[-1] + 0.9, D[-1])
            rail.tube(p0, p1, 0.022, METAL, seg=8, M=M)
            for r in range(0, rows, 3):
                rail.tube((a, Hh[r] + (0.225 if r < rows - 1 else 0), D[r] + 0.2), (a, Hh[r] + 0.9 + 0.45 * 0.2 / 0.85, D[r] + 0.2), 0.018, METAL, seg=8, M=M)
    return [b.obj([material('stand', 0.92, vcol=True, spec=0.3)]), rail.obj([material('stand_rail', 0.35, metal=0.8, vcol=True)])]


# =====================================================================================
# 6) LED 광고판 하우징: 기준 크기 폭 2m x 높이 1m (원점 = 화면 박스 중심, 화면 = +z 면)
#    venue.js 가 |x|, |y| 끝 꼭짓점을 밀어서 원하는 폭·높이로 늘림(가운데엔 꼭짓점 없음)
# =====================================================================================
def build_board():
    b = MB('board_frame'); body, bez, foot = lin('#1a1c21'), lin('#0b0c0f'), lin('#2a2d33')
    hw, hh = 1.0, 0.5; zf = 0.06
    # 단면(y-z): 앞면 수직, 뒤는 아래로 갈수록 깊어지는 쐐기
    prof = [(-hh, zf), (hh, zf), (hh, -0.07), (-hh, -0.30)]
    before = set(b.bm.faces)
    L = [b.bm.verts.new((-hw, y, z)) for y, z in prof]; Rr = [b.bm.verts.new((hw, y, z)) for y, z in prof]
    for i in range(4):
        j = (i + 1) % 4; b.bm.faces.new([L[i], L[j], Rr[j], Rr[i]])
    b.bm.faces.new(L[::-1]); b.bm.faces.new(Rr)
    nf = b._new(before); bmesh.ops.recalc_face_normals(b.bm, faces=nf)
    es = list({e for f in nf for e in f.edges})
    bmesh.ops.bevel(b.bm, geom=es, offset=0.012, segments=2, profile=0.5, affect='EDGES', clamp_overlap=True)
    b._fin(b._new(before), body)
    # 화면 테두리(베젤) — 앞면에서 살짝 튀어나온 프레임 4개
    bw, zb = 0.025, zf + 0.008
    for (x0, x1, y0, y1) in ((-hw + 0.01, hw - 0.01, hh - 0.01 - bw, hh - 0.01), (-hw + 0.01, hw - 0.01, -hh + 0.01, -hh + 0.01 + bw),
                             (-hw + 0.01, -hw + 0.01 + bw, -hh + 0.01, hh - 0.01), (hw - 0.01 - bw, hw - 0.01, -hh + 0.01, hh - 0.01)):
        b.box(x0, x1, y0, y1, zf - 0.002, zb, bez, bev=0.003)
    # 아래 받침 레일(바닥 고무)
    b.box(-hw + 0.02, hw - 0.02, -hh - 0.0, -hh + 0.02, -0.33, -0.18, foot, bev=0.005)
    # 화면(재질 'screen', UV 0..1)
    sx, sy = hw - 0.01 - bw, hh - 0.01 - bw
    b.quad([(-sx, -sy, zf + 0.002), (sx, -sy, zf + 0.002), (sx, sy, zf + 0.002), (-sx, sy, zf + 0.002)], (1, 1, 1, 1), (0, 0, 1),
           uv=[(0, 0), (1, 0), (1, 1), (0, 1)], mat=1)
    scr = material('screen', 0.35, color='#000000')
    return b.obj([material('board_frame', 0.55, vcol=True), scr])


def export(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    path = os.path.join(OUT, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                              export_vertex_color='MATERIAL', export_image_format='AUTO', export_cameras=False, export_lights=False)
    print('exported', path, os.path.getsize(path))


court = build_court(); export(court, 'court')
uc = build_umpire_chair(); export([uc], 'umpire_chair')
jc = build_judge_chair(); export([jc], 'judge_chair')
seat = build_seat(); export([seat], 'seat')
stands = build_stands(); export(stands, 'stands')
board = build_board(); export([board], 'board_frame')

if '--render' not in ARGS:
    sys.exit(0)

# =====================================================================================
# Cycles 미리보기: 배치해서 중계 카메라 + 근접 컷
# =====================================================================================
def place(src, gx, gy, gz, rot=0.0, name=None):
    o = bpy.data.objects.new(name or src.name + '_i', src.data); bpy.context.scene.collection.objects.link(o)
    o.location = (gx, -gz, gy); o.rotation_euler = (0, 0, rot); return o


def roty_world(o, rot): o.rotation_euler = (0, 0, rot)


for o in (uc, jc, seat, board): o.hide_render = True
place(uc, NET_X, 0, -HALF_W - 1.6)
import json
for (x, z, fx, fz) in [(NET_X, HALF_W + 1.4, 0, -1), (2.4, -HALF_W - 2.5, 0, 1), (COURT - 2.4, -HALF_W - 2.5, 0, 1), (2.4, HALF_W + 2.5, 0, -1), (COURT - 2.4, HALF_W + 2.5, 0, -1)]:
    a = math.atan2(-fz, fx); place(jc, x + 0.05 * math.cos(a), 0, z - 0.05 * math.sin(a), a)
for (cx, cz, L, ry, rows, d0, aisles) in STANDS:
    fwd = (math.sin(ry), math.cos(ry)); side = (math.cos(ry), -math.sin(ry))
    for r in range(rows):
        d = d0 + 0.85 * r; h = 1.6 + 0.45 * r; s = -L / 2 + 0.3
        while s < L / 2 - 0.2:
            if all(abs(s - a) > AISLE_W / 2 + 0.05 for a in aisles):
                place(seat, cx + fwd[0] * (d + 0.1) + side[0] * s, h, cz + fwd[1] * (d + 0.1) + side[1] * s, ry + math.pi)
            s += 0.55
# 광고판: 하우징을 원하는 크기로 늘린 사본 + 색 블록 화면
def board_inst(Wd, Hd, x, y, z, ry):
    me = board.data.copy()
    for v in me.vertices:
        gx, gy = v.co.x, v.co.z
        v.co.x = gx + math.copysign((Wd - 2) / 2, gx); v.co.z = gy + math.copysign((Hd - 1) / 2, gy)
    o = bpy.data.objects.new('board_i', me); bpy.context.scene.collection.objects.link(o)
    o.location = (x, -z, y); o.rotation_euler = (0, 0, ry)
    bw = int(Wd * 64); arr = np.zeros((64, bw, 3)); cols = [hex3('#1d3f9a'), hex3('#d7263d'), hex3('#c9a227')]
    for i in range(bw): arr[:, i] = cols[(i // 420) % 3]
    for i in range(bw):
        k = i % 420
        if 70 < k < 350 and (k // 14) % 2 == 0: arr[26:38, i] = 1.0
    img = save_image('bt', arr, os.path.join(SCRATCH, 'bt_%d.png' % bw))
    m = material('screen_i', 0.4, image=img, emit=1.2); me.materials[1] = m
board_inst(BZ * 2, 0.8, BX1, 0.4, 0, -math.pi / 2)
board_inst(BZ * 2 + 4, 0.9, BX1 + 3.5, 1.45, 0, -math.pi / 2)
board_inst(BX1 - BX0 - 3, 0.8, COURT / 2 + 1.5, 0.4, -BZ, 0)
board_inst(BX1 - BX0 - 3, 0.8, COURT / 2 + 1.5, 0.4, BZ, math.pi)

sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = int(os.environ.get('SAMPLES', 48)); sc.cycles.use_denoising = True
sc.render.resolution_x, sc.render.resolution_y = 1280, 720
sc.view_settings.view_transform = 'Standard'
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.012, 0.016, 0.026, 1); w.node_tree.nodes['Background'].inputs['Strength'].default_value = 1.0
for (x, z) in ((COURT / 2, 0),):
    ld = bpy.data.lights.new('area', 'AREA'); ld.energy = 9000; ld.size = 16; ld.size_y = 9; ld.shape = 'RECTANGLE'
    lo = bpy.data.objects.new('area', ld); lo.location = (x, -z, 15); sc.collection.objects.link(lo)
sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 0.8; so = bpy.data.objects.new('sun', sun); so.rotation_euler = (math.radians(30), 0, math.radians(200)); sc.collection.objects.link(so)
for x in (-2, 15):
    for z in (-10, 10):
        ld = bpy.data.lights.new('fill', 'POINT'); ld.energy = 2500; lo = bpy.data.objects.new('fill', ld); lo.location = (x, -z, 12); sc.collection.objects.link(lo)
cam = bpy.data.cameras.new('cam'); co = bpy.data.objects.new('cam', cam); sc.collection.objects.link(co); sc.camera = co
cam.sensor_fit = 'VERTICAL'


def shoot(name, pos, look, vfov):
    co.location = (pos[0], -pos[2], pos[1])
    d = Vector((look[0], -look[2], look[1])) - co.location
    co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    cam.angle_y = math.radians(vfov); cam.clip_start = 0.05; cam.clip_end = 300
    sc.render.filepath = os.path.join(SCRATCH, 'cy_' + name + '.png'); bpy.ops.render.render(write_still=True)
    print('render', sc.render.filepath)


shots = {
    'broadcast': ((-25.7, 7.4, 0), (8.0, 0.77, 0), 11.75),
    'umpire': ((2.5, 2.4, -1.0), (NET_X, 1.4, -HALF_W - 1.6), 40),
    'stand': ((4.0, 3.2, 1.0), (BX1 + 6, 3.5, -4), 45),
    'judge': ((1.2, 1.1, -2.0), (2.4, 0.4, -HALF_W - 2.5), 45),
    'net': ((NET_X - 3, 1.2, 1.5), (NET_X + 1.5, 0, -HALF_W - 1.5), 55),
}
want = os.environ.get('SHOTS', ','.join(shots)).split(',')
for k in want: shoot(k, *shots[k])
