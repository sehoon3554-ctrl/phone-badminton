# 스캔 텍스처를 유니폼별로 다시 칠하기 (일반 python: numpy + scipy + pillow)
# ※ 예전 방식 기록용. 처음엔 사진 기반 스캔 텍스처(base.png)의 옷 부분만 다시 칠했으나, 사진 속 얼굴·피부가 남아서 교체함.
#    지금 player_navy.glb 텍스처는 사진 입력 없이 tools/paint_navy_kit.py 로 전부 새로 칠한 것 (이 스크립트는 쓰지 않음)
# 실행: python blender/player_kit_tex.py <scan.glb.mesh.npz> <base.png> <kit: navy|lime> <out.png> [size]
#  - player_scan.py 가 남긴 휴식 자세 메시(정점·삼각형·UV)로 텍스처 각 텍셀의 3D 위치/법선을 구함
#  - 옷 텍셀(원래 색이 남색/민트 계열)을 3D 위치로 영역 분류: 셔츠 몸판 / 옆판 / 소매 / 칼라 / 반바지
#    옆판 경계는 앞면(스캔에서 보인 쪽)의 실제 색 경계를 높이별로 재서 등·옆에도 똑같이 적용 (처음엔 사진 기반이라 등은 추측값이었음)
#  - 각 영역을 유니폼 색으로 바꾸되 원래 밝기 변화(주름·그늘)는 유지
#  - UV 섬 바깥은 가장 가까운 칠해진 텍셀로 채워 이음매 번짐 방지
import sys
import numpy as np
from PIL import Image
from scipy import ndimage

npz, base_png, kit, out_png = sys.argv[1:5]
SIZE = int(sys.argv[5]) if len(sys.argv) > 5 else 2048

# 유니폼 색 (처음엔 사진 기반으로 잰 값, 지금 tools/paint_navy_kit.py 도 같은 값 사용) — 영역 중앙값이 이 색이 되게 맞춤
KITS = {
    'navy': {'main': (33, 41, 80), 'panel': (110, 186, 166), 'shorts': (114, 196, 175), 'collar': (35, 44, 82)},
    'lime': {'main': (194, 238, 40), 'panel': (32, 32, 31), 'shorts': (32, 32, 32), 'collar': (34, 34, 33)},
}
K = KITS[kit]

d = np.load(npz)
co, tv, tuv = d['co'], d['tri_v'], d['tri_uv']
base = Image.open(base_png).convert('RGB').resize((SIZE, SIZE), Image.BICUBIC)
img = np.asarray(base).astype(np.float32) / 255.0
H = W = SIZE

# ---------------------------------------------------------------- 텍셀 → 3D 위치/법선 (래스터화)
pos = np.zeros((H, W, 3), np.float32); nrm = np.zeros((H, W, 3), np.float32)
cov = np.zeros((H, W), bool)
P = co[tv]                                     # (T,3,3)
FN = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0])
FN /= np.maximum(np.linalg.norm(FN, axis=1, keepdims=True), 1e-12)
UV = tuv * np.array([W, H]); UV[..., 1] = H - UV[..., 1]   # 픽셀 좌표 (y 아래로)
for t in range(len(tv)):
    a, b, c = UV[t]
    x0, y0 = np.floor(np.minimum(np.minimum(a, b), c)).astype(int)
    x1, y1 = np.ceil(np.maximum(np.maximum(a, b), c)).astype(int)
    x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, W - 1), min(y1, H - 1)
    if x1 < x0 or y1 < y0: continue
    xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
    v0, v1 = b - a, c - a
    den = v0[0] * v1[1] - v1[0] * v0[1]
    if abs(den) < 1e-12: continue
    px, py = xs - a[0], ys - a[1]
    l1 = (px * v1[1] - v1[0] * py) / den; l2 = (v0[0] * py - px * v0[1]) / den; l0 = 1 - l1 - l2
    m = (l0 >= -1e-3) & (l1 >= -1e-3) & (l2 >= -1e-3)
    if not m.any(): continue
    iy, ix = (ys[m] - 0.5).astype(int), (xs[m] - 0.5).astype(int)
    pos[iy, ix] = l0[m, None] * P[t, 0] + l1[m, None] * P[t, 1] + l2[m, None] * P[t, 2]
    nrm[iy, ix] = FN[t]; cov[iy, ix] = True
print('covered texels', cov.mean().round(3))

# ---------------------------------------------------------------- 원래 색으로 옷 텍셀 찾기
mx = img.max(2); mn = img.min(2); sat = (mx - mn) / np.maximum(mx, 1e-4)
r, g, b = img[..., 0], img[..., 1], img[..., 2]
hue = np.degrees(np.arctan2(np.sqrt(3) * (g - b), 2 * r - g - b)) % 360
L = 0.2126 * r + 0.7152 * g + 0.0722 * b
x, y, z = pos[..., 0], pos[..., 1], pos[..., 2]
ax = np.abs(x)
cloth_col = (hue > 120) & (hue < 250) & (sat > 0.25)
dark_navy = cloth_col & (L < 0.3) & (hue > 175)
mint = cloth_col & (L >= 0.3) & (hue < 190)
# 팔(소매 아래 피부/손)·머리·신발 영역은 제외, 옷이 있을 수 있는 높이만
garment = cov & cloth_col & (z > 0.45) & (z < 1.62)
# 셔츠 밑단 높이: 앞 가운데(남색)의 가장 낮은 곳
fr = cov & (nrm[..., 1] < -0.5) & (ax < 0.07)
hem = np.percentile(z[fr & dark_navy], 1.5)
print('hem z', round(float(hem), 3))
shorts = garment & (z < hem)
shirt = garment & (z >= hem)
# 소매: 몸통 옆으로 벗어난 팔 부분 (A 자세 47도: 어깨 x=0.19, z=1.48)
SH = np.array([0.19, 0, 1.48]); D = np.array([np.sin(np.radians(47)), 0, -np.cos(np.radians(47))])
q = np.stack([ax, y, z], -1) - SH
s_ = q @ D
perp = np.linalg.norm(q - s_[..., None] * D, axis=-1)
sleeve = shirt & (s_ > -0.01) & (perp < 0.09) & (ax > 0.175)
# 색 판정에서 빠진 셔츠 부분(어깨 위 갈색 얼룩 등)을 위치로 보충: 몸통 + 소매 길이 안쪽은 모두 셔츠
#  단, 앞 목 V 자 트임의 살색은 남김
sl_end = np.percentile(s_[sleeve], 97) if sleeve.any() else 0.13
skin_col = (hue < 60) | (hue > 330)
torso_geo = cov & (z >= hem) & (z < 1.49) & (ax < 0.24) & ~((s_ > 0.02) & (perp < 0.09) & (s_ > sl_end))
sleeve_geo = cov & (s_ > -0.01) & (s_ < sl_end) & (perp < 0.09) & (ax > 0.175)
vneck = (y < 0) & (z > 1.40) & (ax < 0.055) & skin_col
extra = (torso_geo | sleeve_geo) & ~garment & ~vneck & (z > hem + 0.01)
shirt = shirt | extra
sleeve = sleeve | (extra & sleeve_geo)
print('extra shirt texels', int(extra.sum()), 'sleeve end', round(float(sl_end), 3))
collar = shirt & (z > 1.495) & (np.hypot(x, y + 0.005) < 0.115)
body = shirt & ~sleeve & ~collar
# 몸판 반폭 (높이별): 몸판 텍셀 |x| 최대
zb = np.clip(((z - hem) / 0.02).astype(int), 0, 40)
hw = np.zeros(41)
for k in range(41):
    sel = body & (zb == k)
    hw[k] = np.percentile(ax[sel], 98) if sel.sum() > 20 else np.nan
idx = np.arange(41); ok = ~np.isnan(hw)
hw = np.interp(idx, idx[ok], hw[ok])
u = ax / np.maximum(hw[zb], 0.05)
# 앞면에서 높이별 옆판 시작 u (민트가 시작하는 곳)
front_body = body & (nrm[..., 1] < -0.35)
u0 = np.full(41, np.nan)
for k in range(41):
    sel = front_body & (zb == k)
    if sel.sum() < 30: continue
    us, isp = u[sel], mint[sel]
    # u 구간별 민트 비율이 0.5 를 넘는 가장 작은 u
    bins = np.linspace(0.3, 1.0, 15)
    for j in range(len(bins) - 1):
        bm = (us >= bins[j]) & (us < bins[j + 1])
        if bm.sum() > 5 and isp[bm].mean() > 0.5: u0[k] = bins[j]; break
ok = ~np.isnan(u0)
u0 = np.interp(idx, idx[ok], u0[ok]) if ok.any() else np.full(41, 0.8)
u0 = ndimage.uniform_filter1d(u0, 7, mode='nearest')
print('panel u0', np.round(u0[::4], 2))
# 계단 무늬가 생기지 않게 높이에 대해 연속 보간 (반폭도 마찬가지), 옆판은 겨드랑이(z≈1.37) 아래까지만
zc = (z - hem) / 0.02
hwc = np.interp(zc, idx, hw); u = ax / np.maximum(hwc, 0.05)
u0c = np.interp(zc, idx, u0)
panel = body & (u > u0c) & (z < 1.37)
main = body & ~panel

# ---------------------------------------------------------------- 다시 칠하기 (밝기 변화 유지)
out = img.copy()
Ls = ndimage.gaussian_filter(L, 0.8)
for name, msk in (('main', main), ('panel', panel), ('shorts', shorts), ('collar', collar), ('main', sleeve)):
    if not msk.any(): continue
    tgt = np.array(K[name], np.float32) / 255.0
    # 원래 색 계열별(남색/민트) 밝기 기준으로 음영 비율
    shade = np.ones_like(L)
    for cls in (dark_navy, ~dark_navy):
        sel = msk & cls
        if sel.sum() > 50: shade[sel] = Ls[sel] / max(np.median(Ls[sel]), 1e-3)
    shade = np.clip(shade, 0.55, 1.3)
    shade[msk & extra] = 1.0
    out[msk] = tgt * shade[msk, None]
print('areas', {n: int(m.sum()) for n, m in (('main', main), ('panel', panel), ('shorts', shorts), ('collar', collar), ('sleeve', sleeve))})

# 옷 경계 텍셀(남색/민트 판정에서 빠진 반쯤 섞인 색) 정리: 옷 사이 작은 틈은 가까운 옷 색으로
lab = np.zeros((H, W), np.int8)
for k, m in enumerate((main | sleeve, panel, shorts, collar), 1): lab[m] = k
cloth_any = cov & (z > 0.45) & (z < 1.62) & (sat > 0.12) & (hue > 100) & (hue < 260)
gap = cloth_any & (lab == 0)
if gap.any():
    _, (iy, ix) = ndimage.distance_transform_edt(lab == 0, return_indices=True)
    near = (ndimage.distance_transform_edt(lab == 0) < 6) & gap
    out[near] = out[iy[near], ix[near]]

# ---------------------------------------------------------------- UV 섬 바깥 채우기
_, (iy, ix) = ndimage.distance_transform_edt(~cov, return_indices=True)
out = out[iy, ix]
# 주먹 살색 칸 (player_scan.py 가 오른쪽 아래 구석에 칠한 12x12 칸 — UV 가 한 점이라 래스터화 안 됨) 원래 색 유지
pk = SIZE * 16 // 1024
out[H - pk:, W - pk:] = img[H - pk:, W - pk:]
Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8)).save(out_png)
# 확인용 영역 지도
dbg = np.zeros((H, W, 3), np.uint8)
for col, m in (((255, 0, 0), main), ((0, 255, 0), panel), ((0, 0, 255), shorts), ((255, 255, 0), collar), ((255, 0, 255), sleeve)):
    dbg[m] = col
Image.fromarray(dbg).resize((1024, 1024)).save(out_png.replace('.png', '_regions.png'))
print('saved', out_png)
