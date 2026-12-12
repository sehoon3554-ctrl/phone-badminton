# 이미지→3D 선수 스캔을 게임용 스킨 메시로 정리 — bpy
# ※ 처음엔 사진 기반 스캔(텍스처 포함)이었으나 텍스처는 교체함: 지금 player_navy.glb 텍스처는 사진 없이
#    tools/paint_navy_kit.py 로 새로 칠한 것 (KITTEX 로 그 결과를 넣거나, 내보낸 뒤 그 스크립트를 GLB 에 돌리면 됨)
# 실행: <bpy python> blender/player_scan.py -- scan.glb out.glb [render_prefix]
#  1) 스캔(TRELLIS 등에서 받은 텍스처 GLB)을 불러와 Z 위 / 앞 -Y 로 맞추고 키 1.80 m로 맞춤
#  2) 스캔에서 관절 위치(어깨·팔꿈치·손목·엉덩이·무릎·발목)를 찾아 같은 이름의 뼈대를 만들고 자동 가중치
#  3) 각 뼈를 게임 휴식 자세(blender/player.py 와 같은 관절 배치, 팔 47도 A 자세)로 옮겨 메시를 변형 (LBS)
#  4) 오른손(라켓 손)은 기존 player.glb 의 주먹으로 바꿔 끼움
#  5) player.glb 의 뼈대(이름·계층·휴식 자세 동일)에 붙여 GLB(텍스처 JPEG)로 내보냄
import bpy, bmesh, sys, os, math
import numpy as np
from mathutils import Vector, Matrix, Quaternion

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
SCAN, OUT = argv[0], argv[1]
RENDER = argv[2] if len(argv) > 2 else None
OLD = '/home/user/phone-badminton/assets/models/player.glb'
H_TARGET = 1.80                     # 머리카락 꼭대기 높이
TRI_TARGET = int(os.environ.get('TRIS', '22000'))
TEX = int(os.environ.get('TEXSIZE', '2048'))
HUE = os.environ.get('TINT')        # 셔츠 색 보정 (선택)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene

# ---------------------------------------------------------------- 1) 기존 뼈대/주먹 불러오기
bpy.ops.import_scene.gltf(filepath=OLD)
rig = bpy.data.objects['rig']; old = bpy.data.objects['player_body']
for o in list(bpy.data.objects):
    if o not in (rig, old): bpy.data.objects.remove(o)
RB = {b.name: (b.head_local.copy(), b.tail_local.copy()) for b in rig.data.bones}
BONES = [b.name for b in rig.data.bones]
PARENT = {b.name: (b.parent.name if b.parent else None) for b in rig.data.bones}
# 뼈 끝(tail) 은 glTF 가져오기에서 임의로 정해지므로, 게임 관절로 다시 정의 (player.py 와 같은 값)
ARM_A = math.radians(47)
def tgt_joints():
    J = {}
    P = Vector((0, 0, 1.02)); CH = P + Vector((0, 0, 0.42))
    J['P'] = P; J['CH'] = CH
    for sgn, sd in ((-1, 'R'), (1, 'L')):      # 블렌더 좌표: 오른쪽 = -X
        D = Vector((sgn * math.sin(ARM_A), 0, -math.cos(ARM_A)))
        SH = Vector((sgn * 0.19, 0, 1.48)); J['SH' + sd] = SH
        J['EL' + sd] = SH + D * 0.29; J['WR' + sd] = SH + D * 0.50; J['D' + sd] = D
        HIP = Vector((sgn * 0.10, 0, 0.97)); ANK = Vector((sgn * 0.17, 0, 0.97 - math.sqrt(0.89 ** 2 - 0.07 ** 2)))
        J['HIP' + sd] = HIP; J['KN' + sd] = HIP + (ANK - HIP).normalized() * 0.45; J['AN' + sd] = ANK
    return J
TJ = tgt_joints()
for n in BONES:   # 확인: 가져온 뼈 머리 위치 == 계산 관절
    pass

# 기존 몸에서 오른손 주먹 조각 (hand_R 가중치가 큰 정점들) 추출
def extract_fist():
    me = old.data
    g = old.vertex_groups['hand_R'].index
    hw = np.zeros(len(me.vertices))
    W = [dict() for _ in me.vertices]
    for v in me.vertices:
        for ge in v.groups:
            W[v.index][old.vertex_groups[ge.group].name] = ge.weight
            if ge.group == g: hw[v.index] = ge.weight
    keep = [p for p in me.polygons if all(hw[i] > 0.5 for i in p.vertices)]
    return me, keep, W
fist_me, fist_polys, fist_W = extract_fist()

# ---------------------------------------------------------------- 2) 스캔 불러오기·정리
pre = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=SCAN)
scan_objs = [o for o in bpy.data.objects if o not in pre and o.type == 'MESH']
for o in bpy.data.objects:
    o.select_set(False)
for o in scan_objs: o.select_set(True)
bpy.context.view_layer.objects.active = scan_objs[0]
if len(scan_objs) > 1: bpy.ops.object.join()
scan = bpy.context.view_layer.objects.active
for o in [o for o in bpy.data.objects if o not in pre and o != scan]: bpy.data.objects.remove(o)
scan.parent = None
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
scan.name = 'player_body'
me = scan.data

def coords():
    a = np.zeros(len(me.vertices) * 3); me.vertices.foreach_get('co', a); return a.reshape(-1, 3)
def set_coords(c):
    me.vertices.foreach_set('co', c.reshape(-1)); me.update()

c = coords()
ext = c.max(0) - c.min(0)
if ext[1] > ext[2]:   # Y 가 위면 Z 위로 회전
    c = c[:, [0, 2, 1]] * np.array([1, -1, 1])
# 앞 방향: 코/신발 앞코가 -Y 쪽 (기본 TRELLIS 출력은 앞 = -Y). 신발 앞코 쪽 확인
low = c[c[:, 2] < c[:, 2].min() + 0.03 * ext.max()]
if low[:, 1].mean() - np.median(c[:, 1]) > 0:   # 발끝이 +Y 쪽이면 180도 회전
    c = c * np.array([-1, -1, 1])
s = H_TARGET / (c[:, 2].max() - c[:, 2].min())
c = (c - np.array([0, 0, c[:, 2].min()])) * s
mid = c[(c[:, 2] > 0.95) & (c[:, 2] < 1.3)]
mid = mid[np.abs(mid[:, 0] - np.median(mid[:, 0])) < 0.22]
# 좌우 중심: A 자세는 거의 대칭이므로 전체 상자 중심 (정점 밀도 치우침 방지)
c[:, 0] -= 0.5 * (c[:, 0].min() + c[:, 0].max()); c[:, 1] -= np.median(mid[:, 1])
set_coords(c)
print('NORM bbox', c.min(0).round(3), c.max(0).round(3), 'mid n', len(mid))

# 겹친 정점 병합 + 떨어진 작은 조각 제거
bm = bmesh.new(); bm.from_mesh(me)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
bm.verts.ensure_lookup_table()
seen = set(); islands = []
for v in bm.verts:
    if v.index in seen: continue
    st = [v]; isl = []; seen.add(v.index)
    while st:
        x = st.pop(); isl.append(x)
        for e in x.link_edges:
            y = e.other_vert(x)
            if y.index not in seen: seen.add(y.index); st.append(y)
    islands.append(isl)
islands.sort(key=len, reverse=True)
rm = [v for isl in islands[1:] if len(isl) < 0.02 * len(bm.verts) for v in isl]
print('SCAN islands', [len(i) for i in islands[:6]], 'removed verts', len(rm))
bmesh.ops.delete(bm, geom=rm, context='VERTS')
bm.to_mesh(me); bm.free()

# 감축
ntri = sum(len(p.vertices) - 2 for p in me.polygons)
print('SCAN tris', ntri)
if ntri > TRI_TARGET * 1.05:
    md = scan.modifiers.new('dec', 'DECIMATE'); md.ratio = TRI_TARGET / ntri
    md.use_collapse_triangulate = True
    bpy.context.view_layer.objects.active = scan
    bpy.ops.object.modifier_apply(modifier='dec')
# 스캔이 거칠면(삼각형 < 12k) 한 번 매끈하게 나눈 뒤 목표 수로 다시 줄임 (각진 실루엣 완화)
ntri = sum(len(p.vertices) - 2 for p in me.polygons)
if ntri < 12000 and os.environ.get('SUBDIV', '1') == '1':
    md = scan.modifiers.new('sub', 'SUBSURF'); md.levels = 1; md.render_levels = 1
    md.uv_smooth = 'PRESERVE_BOUNDARIES'
    bpy.context.view_layer.objects.active = scan
    bpy.ops.object.modifier_apply(modifier='sub')
    ntri = sum(len(p.vertices) - 2 for p in me.polygons)
    if ntri > TRI_TARGET:
        md = scan.modifiers.new('dec', 'DECIMATE'); md.ratio = TRI_TARGET / ntri; md.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier='dec')
    print('SUBDIV tris', sum(len(p.vertices) - 2 for p in me.polygons))
c = coords()

# ---------------------------------------------------------------- 3) 스캔 관절 찾기
k = H_TARGET / 1.82      # 기존 모델(머리 끝 1.82) 대비 높이 비율
SJ = {}
SJ['P'] = Vector((0, 0, 1.02 * k)); SJ['CH'] = Vector((0, 0, 1.44 * k))
def slice_c(z, sgn, dz=0.012, xmin=0.0, xmax=0.4):
    m = (np.abs(c[:, 2] - z) < dz) & (c[:, 0] * sgn > xmin) & (c[:, 0] * sgn < xmax)
    return c[m].mean(0) if m.sum() > 3 else None
for sgn, sd in ((-1, 'R'), (1, 'L')):
    an = slice_c(0.083 * k, sgn, xmin=0.03, xmax=0.35)
    kn = slice_c(0.52 * k, sgn, xmin=0.02, xmax=0.30)
    th = slice_c(0.80 * k, sgn, xmin=0.015, xmax=0.26)
    SJ['AN' + sd] = Vector((an[0], 0, 0.083 * k)) if an is not None else Vector((sgn * 0.17, 0, 0.083))
    SJ['KN' + sd] = Vector((kn[0], kn[1] * 0.5, 0.52 * k)) if kn is not None else Vector((sgn * 0.13, 0, 0.52))
    hx = th[0] * 0.9 if th is not None else sgn * 0.10
    SJ['HIP' + sd] = Vector((hx, 0, 0.97 * k))
    # 팔: 몸통 바깥 정점으로 주축(PCA)
    m = (c[:, 0] * sgn > 0.24) & (c[:, 2] < 1.40 * k) & (c[:, 2] > 0.55)
    A = c[m]
    mu = A.mean(0); u, sv, vt = np.linalg.svd(A - mu, full_matrices=False); d = vt[0]
    if d[2] > 0: d = -d
    shz = 1.48 * k
    t = (shz - mu[2]) / d[2]
    SH = mu + d * t
    proj = (A - SH) @ d
    L = proj.max()                               # 어깨 → 손가락 끝
    D = Vector(d).normalized()
    SHv = Vector(SH); SHv.y = 0.0
    SJ['SH' + sd] = SHv; SJ['D' + sd] = D; SJ['L' + sd] = L
    SJ['EL' + sd] = SHv + D * (0.42 * L); SJ['WR' + sd] = SHv + D * (0.725 * L)
    print('ARM', sd, 'angle', round(math.degrees(math.acos(-D.z)), 1), 'len', round(L, 3), 'sh', [round(x, 3) for x in SHv])
for kk in sorted(SJ):
    if not kk.startswith(('D', 'L')) or kk in ('D',): print('SJ', kk, [round(x, 3) for x in SJ[kk]] if hasattr(SJ[kk], 'x') else SJ[kk])

def chain(J):
    """관절 사전 → 뼈 (머리, 꼬리)"""
    B = {}
    P, CH = J['P'], J['CH']
    up = Vector((0, 0, 1))
    B['hips'] = (P, P + up * 0.10 * (CH.z - P.z) / 0.42)
    q = (CH.z - P.z) / 0.42
    B['spine'] = (P + up * 0.10 * q, P + up * 0.26 * q)
    B['chest'] = (P + up * 0.26 * q, CH + up * 0.06 * q)
    B['neck'] = (CH + up * 0.06 * q, CH + up * 0.15 * q)
    B['head'] = (CH + up * 0.15 * q, CH + up * 0.38 * q)
    for sd in 'RL':
        sgn = -1 if sd == 'R' else 1
        B['shoulder_' + sd] = (CH + Vector((sgn * 0.03, 0, 0.02 * q)), J['SH' + sd])
        B['upperarm_' + sd] = (J['SH' + sd], J['EL' + sd])
        mid = (J['EL' + sd] + J['WR' + sd]) * 0.5
        B['forearm_' + sd] = (J['EL' + sd], mid)
        B['forearmtw_' + sd] = (mid, J['WR' + sd])
        B['hand_' + sd] = (J['WR' + sd], J['WR' + sd] + J['D' + sd] * 0.09)
        B['thigh_' + sd] = (J['HIP' + sd], J['KN' + sd])
        B['shin_' + sd] = (J['KN' + sd], J['AN' + sd])
        B['foot_' + sd] = (J['AN' + sd], J['AN' + sd] + Vector((0, -0.14, -0.06)))
    return B
SB, TB = chain(SJ), chain(TJ)
# 게임 뼈 위치와 일치 확인
for n in BONES:
    if (RB[n][0] - TB[n][0]).length > 2e-3: print('WARN head mismatch', n, RB[n][0], TB[n][0])

# ---------------------------------------------------------------- 4) 스캔 뼈대 + 자동 가중치
ad = bpy.data.armatures.new('scanrig'); srig = bpy.data.objects.new('scanrig', ad); sc.collection.objects.link(srig)
bpy.context.view_layer.objects.active = srig
for o in bpy.data.objects: o.select_set(False)
srig.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
eb = {}
for n in BONES:
    b = ad.edit_bones.new(n); b.head, b.tail = SB[n]; eb[n] = b
for n in BONES:
    if PARENT[n]: eb[n].parent = eb[PARENT[n]]
bpy.ops.object.mode_set(mode='OBJECT')
# 팔-몸통 붙음 방지용: 자동 가중치는 열 확산이 실패할 수 있어 결과 확인
for o in bpy.data.objects: o.select_set(False)
scan.select_set(True); srig.select_set(True); bpy.context.view_layer.objects.active = srig
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
W = np.zeros((len(me.vertices), len(BONES)))
gi = {scan.vertex_groups[n].index: j for j, n in enumerate(BONES) if n in scan.vertex_groups}
for v in me.vertices:
    for ge in v.groups:
        if ge.group in gi: W[v.index, gi[ge.group]] = ge.weight
zero = (W.sum(1) < 1e-4)
print('WEIGHTS zero verts', int(zero.sum()), 'of', len(W))

# 기하 기반 보정 가중치: 가장 가까운 뼈 선분 (자동 가중치 실패 정점 + 섞기)
def seg_dist(p, a, b):
    ab = b - a; t = np.clip(((p - a) @ ab) / max(ab @ ab, 1e-9), 0, 1)
    return np.linalg.norm(p - (a + t[:, None] * ab), axis=1)
DIST = np.stack([seg_dist(c, np.array(SB[n][0]), np.array(SB[n][1])) for n in BONES], 1)
# 몸통 뼈(shoulder 제외)는 X 거리가 크면 불리하게: 팔/다리가 몸통에 붙지 않게
Wg = np.exp(-(DIST / 0.035) ** 2) + 1e-12
# 팔 영역은 팔 뼈만, 다리 영역은 다리 뼈만 (스캔 관절 기준 면 분할)
Wg /= Wg.sum(1, keepdims=True)
W[zero] = Wg[zero]
# 얼굴·머리는 머리뼈에 단단히 (자동 가중치가 어깨로 새는 것 방지)
hb = BONES.index('head'); nb = BONES.index('neck')
headm = c[:, 2] > SB['head'][0].z + 0.04
W[headm] = 0; W[headm, hb] = 1
# 오른손·왼손: 손목 너머는 손뼈 100%
for sd in 'RL':
    D = np.array(SJ['D' + sd]); s_ = (c - np.array(SJ['SH' + sd])) @ D
    sgn = -1 if sd == 'R' else 1
    perp = np.linalg.norm((c - np.array(SJ['SH' + sd])) - s_[:, None] * D, axis=1)
    arm = (c[:, 0] * sgn > 0.2) & (s_ > 0.725 * SJ['L' + sd] + 0.01) & (perp < 0.10) & (c[:, 2] > 0.6)
    W[arm] = 0; W[arm, BONES.index('hand_' + sd)] = 1
# 신발은 발뼈
for sd in 'RL':
    sgn = -1 if sd == 'R' else 1
    fm = (c[:, 2] < 0.06) & (c[:, 0] * sgn > 0)
    W[fm] = 0; W[fm, BONES.index('foot_' + sd)] = 1
# 상위 4개만, 정규화
idx = np.argsort(-W, 1)[:, 4:]
np.put_along_axis(W, idx, 0, 1)
W /= np.maximum(W.sum(1, keepdims=True), 1e-9)

# ---------------------------------------------------------------- 5) 게임 휴식 자세로 변형 (LBS)
def bone_mat(sh, st, th, tt, stretch=True):
    """스캔 뼈 (sh→st) 를 목표 뼈 (th→tt) 로 보내는 4x4 (축 방향만 늘림)"""
    a = (st - sh); b = (tt - th)
    la, lb = a.length, b.length
    R = a.normalized().rotation_difference(b.normalized()).to_matrix().to_4x4() if la > 1e-6 and lb > 1e-6 else Matrix.Identity(4)
    S = Matrix.Identity(4)
    if stretch and la > 0.05:
        f = lb / la; u = a.normalized()
        S3 = Matrix.Identity(3) + (f - 1) * Matrix(((u.x * u.x, u.x * u.y, u.x * u.z), (u.y * u.x, u.y * u.y, u.y * u.z), (u.z * u.x, u.z * u.y, u.z * u.z)))
        S = S3.to_4x4()
    return Matrix.Translation(th) @ R @ S @ Matrix.Translation(-sh)
MATS = []
for n in BONES:
    st = n not in ('shoulder_R', 'shoulder_L', 'hand_R', 'hand_L', 'foot_R', 'foot_L', 'head')
    MATS.append(np.array(bone_mat(SB[n][0], SB[n][1], TB[n][0], TB[n][1], st)))
MATS = np.stack(MATS)
ch = np.c_[c, np.ones(len(c))]
newc = np.einsum('vb,bij,vj->vi', W, MATS, ch)[:, :3]
set_coords(newc); c = newc
scan.parent = None
for m in list(scan.modifiers): scan.modifiers.remove(m)

# ---------------------------------------------------------------- 6) 오른손을 주먹으로 교체
uvl = me.uv_layers.active
mat0 = me.materials[0]
img = None
for n in mat0.node_tree.nodes:
    if n.type == 'TEX_IMAGE' and n.image: img = n.image
# 텍스처에 살색 칸 만들기 (오른쪽 아래 구석 16x16 픽셀) — 주먹 UV 를 여기로
iw, ih = img.size
px = np.array(img.pixels[:]).reshape(ih, iw, 4)
# 아래팔 살색 표본: 오른쪽 아래팔 정점들의 UV 에서 색
bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table(); bm.faces.ensure_lookup_table()
uvb = bm.loops.layers.uv.active
WR = TJ['WRR']; D = TJ['DR']
cols = []
for f in bm.faces:
    for l in f.loops:
        p = l.vert.co; s_ = (p - TJ['SHR']).dot(D)
        if 0.33 < s_ < 0.46 and p.x < -0.2:
            u, v = l[uvb].uv; cols.append(px[min(ih - 1, int(v * ih)), min(iw - 1, int(u * iw)), :3])
skin = np.median(np.array(cols), 0) if cols else np.array([0.6, 0.4, 0.3])
print('SKIN sample', skin.round(3), len(cols))
PATCH = 12
px[0:PATCH, iw - PATCH:iw, :3] = skin; px[0:PATCH, iw - PATCH:iw, 3] = 1
img.pixels[:] = px.reshape(-1)
puv = ((iw - PATCH / 2) / iw, (PATCH / 2) / ih)
# 손목 너머(주먹 자리) 스캔 손 지우기
def _perp(p):
    q = p - TJ['SHR']; return (q - D * q.dot(D)).length
rmv = [v for v in bm.verts if (v.co - TJ['SHR']).dot(D) > 0.50 + 0.012 and v.co.x < -0.25 and v.co.z > 0.6 and _perp(v.co) < 0.12]
bmesh.ops.delete(bm, geom=rmv, context='VERTS')
# 주먹 붙이기 (기존 모델 좌표: 같은 휴식 자세)
vmap = {}
fist_vw = {}
for p in fist_polys:
    vs = []
    for i in p.vertices:
        if i not in vmap:
            nv = bm.verts.new(fist_me.vertices[i].co); vmap[i] = nv
        vs.append(vmap[i])
    try:
        f = bm.faces.new(vs)
        for l in f.loops: l[uvb].uv = puv
    except ValueError:
        pass
bm.verts.index_update()
fist_ids = {vmap[i].index: i for i in vmap}
print('FIST verts', len(vmap), 'faces', len(fist_polys), 'removed hand verts', len(rmv))
bm.to_mesh(me); bm.free()
# 주먹 정점 가중치: hand_R 100%
for g in list(scan.vertex_groups): pass

# ---------------------------------------------------------------- 7) 최종 가중치: 목표 자세에서 다시 계산 (자동 + 보정)
c = coords()
for g in list(scan.vertex_groups): scan.vertex_groups.remove(g)
for o in bpy.data.objects: o.select_set(False)
scan.select_set(True); rig.select_set(True); bpy.context.view_layer.objects.active = rig
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
W = np.zeros((len(me.vertices), len(BONES)))
gi = {scan.vertex_groups[n].index: j for j, n in enumerate(BONES) if n in scan.vertex_groups}
for v in me.vertices:
    for ge in v.groups:
        if ge.group in gi: W[v.index, gi[ge.group]] = ge.weight
zero = (W.sum(1) < 1e-4)
print('WEIGHTS2 zero verts', int(zero.sum()))
DIST = np.stack([seg_dist(c, np.array(TB[n][0]), np.array(TB[n][1])) for n in BONES], 1)
Wg = np.exp(-(DIST / 0.035) ** 2) + 1e-12; Wg /= Wg.sum(1, keepdims=True)
W[zero] = Wg[zero]
headm = c[:, 2] > TB['head'][0].z + 0.04
W[headm] = 0; W[headm, hb] = 1
for sd in 'RL':
    D = np.array(TJ['D' + sd]); s_ = (c - np.array(TJ['SH' + sd])) @ D
    sgn = -1 if sd == 'R' else 1
    perp = np.linalg.norm((c - np.array(TJ['SH' + sd])) - s_[:, None] * D, axis=1)
    arm = (c[:, 0] * sgn > 0.2) & (s_ > 0.50 + 0.005) & (perp < 0.10) & (c[:, 2] > 0.6)
    W[arm] = 0; W[arm, BONES.index('hand_' + sd)] = 1
    fm = (c[:, 2] < 0.06) & (c[:, 0] * sgn > 0)
    W[fm] = 0; W[fm, BONES.index('foot_' + sd)] = 1
idx = np.argsort(-W, 1)[:, 4:]
np.put_along_axis(W, idx, 0, 1)
W /= np.maximum(W.sum(1, keepdims=True), 1e-9)
for g in list(scan.vertex_groups): scan.vertex_groups.remove(g)
G = [scan.vertex_groups.new(name=n) for n in BONES]
for j, g in enumerate(G):
    nz = np.nonzero(W[:, j] > 1e-4)[0]
    for i in nz: g.add([int(i)], float(W[i, j]), 'REPLACE')
np.save(OUT + '.weights.npy', W)

# ---------------------------------------------------------------- 8) 재질 (텍스처 하나) + 내보내기
for p in me.polygons: p.material_index = 0
while len(me.materials) > 1: me.materials.pop()
mat0.name = 'kit'
# 텍스처 다시 칠하기용 자료: 휴식 자세 정점·삼각형·UV + 원본 텍스처 (예전 blender/player_kit_tex.py 가 읽음 — 지금은 안 씀)
me.calc_loop_triangles()
tri = np.array([[lt.loops[k] for k in range(3)] for lt in me.loop_triangles])
lv = np.zeros(len(me.loops), dtype=np.int64); me.loops.foreach_get('vertex_index', lv)
luv = np.zeros(len(me.loops) * 2); me.uv_layers.active.data.foreach_get('uv', luv)
np.savez(OUT + '.mesh.npz', co=coords(), tri_v=lv[tri], tri_uv=luv.reshape(-1, 2)[tri])
img.filepath_raw = OUT + '.base.png'; img.file_format = 'PNG'; img.save()
KITTEX = os.environ.get('KITTEX')
if KITTEX:   # 다시 칠한 유니폼 텍스처로 교체
    nimg = bpy.data.images.load(KITTEX)
    for n in mat0.node_tree.nodes:
        if n.type == 'TEX_IMAGE': n.image = nimg
    img = nimg
if img.size[0] > TEX: img.scale(TEX, TEX)
img.pack()
# 거칠기: 천/피부 모두 무광에 가깝게
bs = [n for n in mat0.node_tree.nodes if n.type == 'BSDF_PRINCIPLED']
if bs:
    for k in ('Metallic',):
        bs[0].inputs[k].default_value = 0.0
    if not bs[0].inputs['Roughness'].is_linked: bs[0].inputs['Roughness'].default_value = 0.8
bpy.data.objects.remove(old)
scan.name = 'player_body'; me.name = 'player_body'
bpy.data.objects.remove(srig)
me.shade_smooth()
for o in bpy.data.objects: o.select_set(False)
scan.select_set(True); rig.select_set(True); bpy.context.view_layer.objects.active = rig
ntri = sum(len(p.vertices) - 2 for p in me.polygons)
print('FINAL tris', ntri, 'verts', len(me.vertices))
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_skins=True,
                          export_animations=False, export_morph=False, export_yup=True, export_apply=False,
                          export_materials='EXPORT', export_normals=True, export_texcoords=True,
                          export_image_format='JPEG', export_jpeg_quality=88)
print('GLB size', os.path.getsize(OUT))
