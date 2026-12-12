# 남색 선수(assets/models/player_navy.glb) 텍스처를 사진 없이 새로 칠해서 GLB 안의 이미지만 바꿔 끼움
# 실행: python3 tools/paint_navy_kit.py [in.glb] [out.glb] [--png 미리보기.png]
#       (기본: assets/models/player_navy.glb 를 제자리에서 고침. 필요: numpy, scipy, pillow)
#
# 처음 player_navy.glb 는 사진 → 3D 스캔(blender/player_scan.py) 텍스처에 유니폼 색만 다시 칠한 것이었는데,
# 사진 속 얼굴·머리카락·피부가 그대로 남아 있어서 이 스크립트로 텍스처 전체를 새로 칠한 것으로 바꿈.
#  - 입력은 GLB 의 메시(휴식 자세 정점·법선·UV·뼈 가중치)뿐. 기존 텍스처는 읽지 않음 (몇 번을 돌려도 같은 결과)
#  - 텍스처 각 텍셀의 3D 위치/법선/팔 가중치를 UV 래스터화로 구하고, 영역(피부·머리카락·셔츠·옆판·반바지·양말·신발)을
#    3D 위치 규칙으로 정함. 색도 3D 위치의 함수(단색 + 아주 약한 음영·노이즈)라서 UV 섬 경계에서 색이 끊기지 않음
#  - 경계 높이/각도(밑단·소매 끝·옆판·목둘레·머리선)는 기존 모델의 옷 모양에 맞춘 숫자. 얼굴은 단순한 눈 점 두 개만
#  - 형상·뼈대·가중치·애니메이션 관련 데이터는 손대지 않고 이미지 bufferView 만 교체
import io, json, struct, sys
import numpy as np
from PIL import Image
from scipy import ndimage

args = [a for a in sys.argv[1:]]
PNG = None
if '--png' in args:
    k = args.index('--png'); PNG = args[k + 1]; del args[k:k + 2]
SRC = args[0] if args else 'assets/models/player_navy.glb'
DST = args[1] if len(args) > 1 else SRC
S = 2048
JPEG_Q = 90

# ---------------------------------------------------------------- 색 (sRGB 0..255)
C = {
    'skin':   (224, 172, 128),   # 노란 선수 피부(#e0ac7e)와 비슷하게
    'hair':   (30, 24, 21),      # 짙은 갈색에 가까운 검정
    'eye':    (48, 34, 28),
    'shirt':  (33, 41, 80),      # 남색 셔츠
    'panel':  (110, 186, 166),   # 셔츠 옆판·겨드랑이 (청록)
    'shorts': (114, 196, 175),   # 청록 반바지
    'sock':   (236, 236, 233),
    'shoe':   (241, 243, 246),
    'sole':   (196, 200, 206),
}
C = {k: np.array(v, np.float32) / 255.0 for k, v in C.items()}

# ---------------------------------------------------------------- GLB 읽기
CT = {5126: np.float32, 5123: np.uint16, 5121: np.uint8, 5125: np.uint32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
raw = open(SRC, 'rb').read()
jl = struct.unpack('<I', raw[12:16])[0]
J = json.loads(raw[20:20 + jl])
o = 20 + jl; bl = struct.unpack('<I', raw[o:o + 4])[0]
BIN = raw[o + 8:o + 8 + bl]

def acc(i):
    a = J['accessors'][i]; bv = J['bufferViews'][a['bufferView']]
    n = NC[a['type']]; off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    arr = np.frombuffer(BIN, CT[a['componentType']], a['count'] * n, off).astype(np.float64 if CT[a['componentType']] == np.float32 else np.int64)
    if a.get('normalized'): arr = arr / np.iinfo(CT[a['componentType']]).max
    return arr.reshape(a['count'], n) if n > 1 else arr

prim = J['meshes'][0]['primitives'][0]; A = prim['attributes']
P = acc(A['POSITION']); N = acc(A['NORMAL']); UV = acc(A['TEXCOORD_0'])
JI = acc(A['JOINTS_0']); JW = acc(A['WEIGHTS_0']); IDX = acc(prim['indices'])
jnames = [J['nodes'][k]['name'] for k in J['skins'][0]['joints']]
# 팔 가중치 (어깨~손, 좌우)
ARM = {n for n in jnames if n.split('_')[0] in ('shoulder', 'upperarm', 'forearm', 'forearmtw', 'hand')}
armj = np.array([n in ARM for n in jnames])
warm = (JW * armj[JI]).sum(1)
# UV 이음매에서 갈라진 정점들의 법선을 위치별로 평균 (이음매 양쪽 음영이 같게)
key = np.round(P * 1e5).astype(np.int64)
_, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.ravel()
Ns = np.zeros((inv.max() + 1, 3)); np.add.at(Ns, inv, N)
N = Ns[inv]; N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)

# ---------------------------------------------------------------- 텍셀 → 3D (래스터화)
tri = IDX.reshape(-1, 3)
tid = np.full((S, S), -1, np.int32); bc = np.zeros((S, S, 3), np.float32)
Q = UV[tri] * S                                   # glTF UV: v 는 위에서 아래
for t in range(len(tri)):
    a, b, c = Q[t]
    x0, y0 = np.floor(np.minimum(np.minimum(a, b), c)).astype(int)
    x1, y1 = np.ceil(np.maximum(np.maximum(a, b), c)).astype(int)
    x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, S - 1), min(y1, S - 1)
    if x1 < x0 or y1 < y0: continue
    v0, v1 = b - a, c - a
    den = v0[0] * v1[1] - v1[0] * v0[1]
    if abs(den) < 1e-9: continue
    xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
    px, py = xs - a[0], ys - a[1]
    l1 = (px * v1[1] - v1[0] * py) / den; l2 = (v0[0] * py - px * v0[1]) / den; l0 = 1 - l1 - l2
    m = (l0 >= -0.02) & (l1 >= -0.02) & (l2 >= -0.02)   # 살짝 넓게: 섬 가장자리 텍셀까지 칠함
    if not m.any(): continue
    iy, ix = (ys[m] - 0.5).astype(int), (xs[m] - 0.5).astype(int)
    inside = (l0[m] >= 0) & (l1[m] >= 0) & (l2[m] >= 0)
    # 안쪽 판정이 우선 (이미 다른 삼각형 안쪽으로 칠해진 텍셀은 가장자리 판정으로 덮지 않음)
    keep = inside | (tid[iy, ix] < 0)
    iy, ix = iy[keep], ix[keep]
    tid[iy, ix] = t
    bc[iy, ix] = np.stack([l0[m][keep], l1[m][keep], l2[m][keep]], -1)
cov = tid >= 0
ti = tid[cov]; w3 = bc[cov].astype(np.float64)
w3 = np.clip(w3, 0, None); w3 /= w3.sum(1, keepdims=True)
def interp(attr):
    return np.einsum('nk,nkc->nc', w3, attr[tri[ti]]) if attr.ndim == 2 else np.einsum('nk,nk->n', w3, attr[tri[ti]])
pos = interp(P); nrm = interp(N); nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-9)
wa = interp(warm)
x, y, z = pos.T
print('covered texels %.3f' % cov.mean())

# ---------------------------------------------------------------- 도우미
def sm(d, w=0.003):                        # 부드러운 계단 (d>0 → 1), 폭 w 미터
    return np.clip(0.5 + d / w, 0, 1)
def lerp_tab(v, xs, ys):
    return np.interp(v, xs, ys)
def vnoise(p, f, seed):                    # 3D 값 노이즈 (-1..1), 위치의 함수라 이음매와 무관
    q = p * f + seed * 17.13
    i0 = np.floor(q).astype(np.int64); fr = q - i0
    u = fr * fr * (3 - 2 * fr)
    def h(ix, iy, iz):
        n = (ix * 73856093) ^ (iy * 19349663) ^ (iz * 83492791) ^ (seed * 2654435761)
        n = (n ^ (n >> 13)) * 1274126177
        return ((n ^ (n >> 16)) & 0xffff) / 32767.5 - 1.0
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                wgt = (u[:, 0] if dx else 1 - u[:, 0]) * (u[:, 1] if dy else 1 - u[:, 1]) * (u[:, 2] if dz else 1 - u[:, 2])
                out = out + wgt * h(i0[:, 0] + dx, i0[:, 1] + dy, i0[:, 2] + dz)
    return out
def paint(col, base, a):
    a = np.clip(a, 0, 1)[:, None]
    return base * (1 - a) + C[col][None] * a

n_tex = len(x)
col = np.repeat(C['skin'][None], n_tex, 0)

# ---------------------------------------------------------------- 몸통·다리 (팔이 아닌 쪽)
HEM_SHORTS = 0.650      # 반바지 밑단
HEM_SHIRT = 0.935       # 셔츠 밑단
SOCK_TOP = 0.165        # 양말 윗단
SHOE_TOP = 0.100        # 신발 윗단
SOLE_TOP = 0.022        # 밑창
ZC = 0.02               # 몸통 중심 z
th = np.degrees(np.arctan2(x, z - ZC))          # 0 = 앞, +90 = 왼쪽(+x)
ath = np.abs(th)
r_neck = np.hypot(x, z - ZC)
# 목둘레 (셔츠 윗단) 높이: 앞 V 자 → 옆 → 뒤
col_top = lerp_tab(ath, [0, 15, 45, 75, 105, 135, 180], [1.452, 1.458, 1.478, 1.505, 1.538, 1.550, 1.552])
# 목 둘레 밖(어깨 윗면)은 목둘레 높이보다 높아도 셔츠. 머리(턱 아래 1.56 m 위)는 제외
shirt_a = sm(y - HEM_SHIRT) * np.maximum(sm(col_top - y, 0.0015), sm(np.abs(x) - 0.085, 0.01) * sm(1.56 - y, 0.006))
shorts_a = sm(y - HEM_SHORTS) * sm(HEM_SHIRT + 0.02 - y) * (1 - shirt_a)
# 옆판: 옆구리 각도 띠 (아래는 폭 30도, 겨드랑이 쪽으로 좁아짐)
pc = 89 + (y - HEM_SHIRT) * 20
phw = np.where(y < 1.25, 30.0, 30.0 * np.clip((1.31 - y) / 0.06, 0, 1))
panel_a = shirt_a * sm(phw - np.abs(ath - pc), 2.0) * sm(1.31 - y)
sock_a = sm(SOCK_TOP - y)
shoe_a = sm(SHOE_TOP - y)
sole_a = sm(SOLE_TOP - y, 0.002)
body = col.copy()
body = paint('shorts', body, shorts_a)
body = paint('shirt', body, shirt_a)
body = paint('panel', body, panel_a)
body = paint('sock', body, sock_a)
body = paint('shoe', body, shoe_a)
body = paint('sole', body, sole_a)
# 머리카락: 머리 중심 둘레 각도별 머리선 높이 (앞 이마 → 귀 위 → 뒤통수)
HX, HZ = -0.004, 0.061
tha = np.abs(np.degrees(np.arctan2(x - HX, z - HZ)))
hair_line = lerp_tab(tha, [0, 40, 70, 100, 130, 160, 180], [1.705, 1.700, 1.675, 1.665, 1.620, 1.595, 1.590])
hair_line = hair_line + 0.004 * vnoise(pos, 90.0, 3)          # 머리선을 살짝 불규칙하게
head = (y > 1.54) & (r_neck < 0.24)
hair_a = head * sm(y - hair_line, 0.004)
body = paint('hair', body, hair_a)
# 눈: 단순한 작은 타원 두 개 (앞을 보는 면만)
eye_a = np.zeros(n_tex)
for ex in (-0.032, 0.032):
    d = ((x - ex) / 0.0075) ** 2 + ((y - 1.676) / 0.0050) ** 2
    eye_a = np.maximum(eye_a, sm(1 - d, 0.35) * (z > 0.10) * (nrm[:, 2] > 0.3))
body = paint('eye', body, eye_a * (1 - hair_a))

# ---------------------------------------------------------------- 팔 (A 자세 47도: 어깨 |x|=0.19, y=1.48)
ANG = np.radians(47)
D = np.array([np.sin(ANG), -np.cos(ANG)]); N1 = np.array([np.cos(ANG), np.sin(ANG)])
qx, qy = np.abs(x) - 0.19, y - 1.48
s = qx * D[0] + qy * D[1]                           # 어깨에서 팔 따라 거리
phi = np.degrees(np.arctan2(z, qx * N1[0] + qy * N1[1]))   # 팔 둘레 각 (0 = 위/바깥, 90 = 앞, ±180 = 몸 쪽)
SLEEVE_END = 0.200
arm = col.copy()
sleeve_a = sm(SLEEVE_END - s)
arm = paint('shirt', arm, sleeve_a)
under_a = sleeve_a * sm(30 - np.abs(phi + 140), 3.0) * sm(s - 0.085) * sm(0.185 - s)
arm = paint('panel', arm, under_a)

aw = np.clip((wa - 0.4) / 0.2, 0, 1)[:, None]
col = body * (1 - aw) + arm * aw
is_hair = hair_a * (1 - aw[:, 0])

# ---------------------------------------------------------------- 아주 약한 음영 + 노이즈
shade = 1 + 0.045 * nrm[:, 1] + 0.035 * np.clip((y - 0.9) / 0.9, -1, 1)
shade = shade + 0.012 * vnoise(pos, 25.0, 1) + 0.006 * vnoise(pos, 120.0, 2)
# 머리카락: 결 느낌의 약한 노이즈 (세로로 늘인 노이즈)
hn = vnoise(pos * np.array([1.0, 0.25, 1.0]), 260.0, 4) * 0.5 + vnoise(pos, 60.0, 5) * 0.5
shade = shade + is_hair * 0.10 * hn
col = np.clip(col * shade[:, None], 0, 1)

# ---------------------------------------------------------------- 텍스처 만들기 + 섬 바깥 채우기
img = np.zeros((S, S, 3), np.float32)
img[cov] = col
_, (iy, ix) = ndimage.distance_transform_edt(~cov, return_indices=True)
img = img[iy, ix]
# 오른손 주먹(player.glb 에서 가져온 조각)은 UV 가 한 점(오른쪽 아래 구석)에 모여 있음 → 그 구석을 피부색으로
pk = 24
corner = ~cov[S - pk:, S - pk:]
img[S - pk:, S - pk:][corner] = C['skin']
out8 = (np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8)
im = Image.fromarray(out8)
if PNG: im.save(PNG)
buf = io.BytesIO(); im.save(buf, 'JPEG', quality=JPEG_Q, optimize=True)
jpg = buf.getvalue()
print('jpeg bytes', len(jpg))

# ---------------------------------------------------------------- GLB 다시 쓰기 (이미지 bufferView 만 교체)
ibv = J['images'][0]['bufferView']
J['images'][0]['mimeType'] = 'image/jpeg'
chunks = []
for i, bv in enumerate(J['bufferViews']):
    data = jpg if i == ibv else BIN[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]
    chunks.append(data)
newbin = b''
for bv, data in zip(J['bufferViews'], chunks):
    newbin += b'\0' * ((-len(newbin)) % 4)
    bv['byteOffset'] = len(newbin); bv['byteLength'] = len(data)
    newbin += data
newbin += b'\0' * ((-len(newbin)) % 4)
J['buffers'][0]['byteLength'] = len(newbin)
js = json.dumps(J, separators=(',', ':')).encode()
js += b' ' * ((-len(js)) % 4)
total = 12 + 8 + len(js) + 8 + len(newbin)
out = struct.pack('<III', 0x46546C67, 2, total) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(newbin), 0x004E4942) + newbin
open(DST, 'wb').write(out)
print('wrote', DST, len(out), 'bytes')
