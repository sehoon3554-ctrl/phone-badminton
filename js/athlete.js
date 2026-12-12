// 관절이 있는 배드민턴 선수 (절차적 애니메이션)
// 모든 관절 위치를 월드 좌표로 계산하고, 팔·다리는 2관절 IK로 맞춤.
// 동작: 준비 자세, 스텝(발을 번갈아 딛기), 런지(라켓 쪽 발을 길게 뻗음) + 미끄러짐(바닥 자국),
//       오버헤드/드라이브/백핸드/언더 스윙, 점프 스매시, 다이빙(넘어짐) 후 일어나기
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MODEL_H, SKIN_TONES, deformBody, capColor, lookParts } from './athlete-look.js?v=20261216lk';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const sstep = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const L_TH = 0.45, L_SH = 0.44, L_LEG = L_TH + L_SH;     // 허벅지, 정강이
const L_UA = 0.29, L_FA = 0.27;                          // 위팔, 아래팔
const HEAD_OFF = 0.52;                                    // 손 → 라켓 헤드 중심
// 런지 (영상 측정, 게임 다리 길이 0.89m 기준으로 환산)
//   [앞(네트) 방향, 옆 방향]: 골반-앞발 0.45/0.60m, 보폭 0.85/1.2m; 골반 0.72m = 골반비 0.70
// m4: 실제 경기 영상(중계 화면 2D, 다리 길이로 나눔) 런지 타격 ±0.15초: 보폭 최대 1.17·덜 굽힌 무릎 148°·골반비 0.86, 게임 0.97·127°·0.80
//   → 앞발을 0.08m 더 내딛고(골반 자리는 그대로) 뒷발을 더 뒤에(이미 디딘 뒷발도 앞발에서 0.88m 안이면 뒤로 옮겨 디딤), 골반을 높게:
//   다리를 길게 벌리고 무릎은 덜 굽힘 (같은 경기로 다시 재면 보폭 최대 1.17, 무릎 150°, 골반비 0.87)
//   이전: LUNGE_FOOT_TO_HIT 0.55, LUNGE_HIP_BACK [0.45, 0.6], LUNGE_HIP_Y 0.72, LUNGE_STANCE [0.85, 1.2], 뒷발 쓸 만한 자리 0.55~1.35m
const LUNGE_FOOT_TO_HIT = 0.47, LUNGE_HIP_BACK = [0.53, 0.68], LUNGE_HIP_Y = 0.86, LUNGE_STANCE = [1.0, 1.3], LUNGE_BACK_OK = [0.88, 1.4];
const P_MIN = 0.64;   // 골반 중심 최저 높이 (고관절 0.59 = 다리 편 높이의 0.62배, 영상 런지 최저값)
const HIP_TWIST = 0.8, CROSS_TURN = 0.6, HIP_UNCROSS = [1.2, 1.7, 0.35];   // HIP_UNCROSS: [골반 오른쪽 축과 두 발 방향이 이 각(rad, 69°)을 넘으면 골반을 돌림, 최대 회전, 상체가 따라 도는 비율]   // 골반 회전 / 어깨 회전 (영상 오버헤드: 백스윙 0.8~0.9, 타격 0.6)
// m4 튐 막기: 걸음 중 발 최대 속도(m/s, 타격 직전 걸음을 앞당겨 끝낼 때도), 빈손 목표 최대 속도(골반 기준 m/s), 상체 비틀기(tw) 최대 빠르기(/s)
const FOOT_VMAX = 7, LH_VMAX = 6, TW_VMAX = 30;
const FOOT_MIN = 0.17;   // rv: 걸음 끝 두 발 중심 최소 간격(m)
const TORSO_E = [0.125, 0.175];   // 라켓 팔이 피할 몸통 타원(앞뒤·좌우 반지름, m) — 측정 기준(0.115·0.165)보다 1cm 넉넉히
const ARM_MAX = 0.545;   // 어깨→손목 최대 거리 = 팔꿈치 약 153° (영상 타격 순간 팔꿈치 139~154°, 이전 게임 170°로 곧게 폄)
const ARM_MIN = 0.15;    // 어깨→손목 최소 거리 = 팔꿈치 최대 굽힘 약 150° (사람 한계 145~150°)
const OVER_RISE = 0.08, OVER_SIDE_LEAN = 0.32;
// 타점 쪽으로 몸 돌리기(12-11 사용자: "갑자기 뒤로 치는 상황"): 스윙 종류별로 몸(네트 방향) 기준 타점이 있어야 할 수평 각 범위(rad, +는 라켓 쪽).
//   타점이 이 범위 밖(옆·뒤)이면 넘친 만큼 몸 전체(발 디딤·골반·어깨·스윙 키프레임 기준틀)를 타점 쪽으로 돌림(최대 HIT_YAW_MAX).
//   이전: 몸은 늘 네트를 보고 타점만 옆·뒤에 있어, 타격 순간 타점이 가슴 뒤(몸통 앞 방향과 90° 넘음)인 타구가 13%였음
//   실제 선수: 뒤 백핸드 코너는 등을 네트로 돌려 앞에서 치고, 옆 드라이브·런지는 라켓 쪽으로 몸을 열어 몸 앞~옆에서 침
const BH_HI = [1.6, 0.5];   // 머리 위 백핸드 백스윙으로 섞는 타점 높이 시작·폭
// 머리 위 백핸드 손 자리(몸 기준 앞·위·오른쪽): 팔꿈치를 어깨 위로 들어 셔틀 쪽을 가리키고 아래팔은 왼가슴 앞(몸통 밖 0.28m)으로 늘어뜨림
const BH_K0 = [0.3, 1.25, -0.05], BH_K1 = [0.32, 1.33, -0.2];
// m4: 머리 위 백핸드 빈손(왼팔): 실제 경기 영상은 머리 높이 위 타구 57~75%에서 왼손목이 어깨 위인데, 게임은 백핸드 쪽 공에서 0%
//   (왼손이 허리 높이 0.85~1.0m) → 머리 위 백핸드는 왼팔을 몸 왼쪽 옆·위로 들어 균형(백스윙~타격), 팔로스루에서 내림.
//   [시작 높이(m), 폭(m)], 키프레임별 손 자리(몸 기준 앞·위·오른쪽)와 섞는 비율
const BH_LH = [1.9, 0.3], BH_L = [[0.22, 1.38, -0.52, 0.7], [0.12, 1.5, -0.6, 1], [0.08, 1.48, -0.64, 1], [0.05, 1.2, -0.5, 0.35]];
const HIT_ARC = { over: [-0.3, 0.7], drive: [0.2, 0.85], under: [-0.2, 0.75], back: [-1.1, -0.2] }, HIT_YAW_MAX = 2.0;
const DIVE_LEAD = 0.25;   // 골반 스프링이 뒤처지는 만큼 다이빙 몸 내밀기 목표를 앞으로(m)
const DIVE_REACH = 1.3;   // 다이빙으로 받아 낼 때 몸통을 셔틀 쪽으로 더 내미는 최대(m) — 타격 0.45초 전부터 서서히
const DIVE_FAST = [0.27, 15, 0.7];   // 몸을 던진 뒤 이 시간(초) 안에 치는 다이빙 받기: 골반 속도 상한(m/s)을 올리고 스프링 뒤처짐 보정(DIVE_LEAD 대신, m)을 늘려 몸이 셔틀까지 따라오게 (m1: 0.2초에 친 2m 다이빙이 0.19m 모자랐음)
const DIVE_TL = 0.7;   // 다이빙 시간표 앞당기기 계산에 쓰는 몸통 내밀기 몫(m)
const BH_HOP = [0, 0.22, 0.8, 0.5];   // 머리 위 백핸드: [뛰기 시작 여유(m), 최대 뜀(m), 뜀/모자란 거리, 골반 옮김 최대(m)]
const REACH_LEN = 1.0, REACH_SHIFT = 0.3, REACH_TILT = 0.4;   // 어깨→라켓 헤드 닿는 거리, 먼 타점으로 골반 옮김·상체 기울임 최대   // 오버헤드 타격 때 골반 올림(m), 라켓 반대쪽 옆 기울임(≈18°)

// ---- Blender로 만든 선수 모델 (blender/player.py → assets/models/player.glb)
// 한 덩어리 스킨 메시 + 뼈대. 관절 계산은 그대로 두고, 매 프레임 뼈를 관절 선분 위에 놓는다.
const MODEL_URL = new URL('../assets/models/player.glb?v=20261214h2', import.meta.url).href;
// 텍스처 선수 (blender/player_scan.py → assets/models/player_<kit>.glb, 텍스처는 tools/paint_navy_kit.py 로 직접 칠함): 같은 뼈대, 텍스처 1장
const KIT_URL = k => new URL(`../assets/models/player_${k}.glb?v=20261214h2`, import.meta.url).href;
const modelPs = new Map();
function loadModel(url = MODEL_URL) {
  if (!modelPs.has(url)) modelPs.set(url, new GLTFLoader().loadAsync(url).then(g => {
    // 재질(프리미티브)별로 나뉜 메시를 하나로 합쳐 그리기 호출 1번으로 (색은 정점 색으로)
    const list = [];
    g.scene.updateMatrixWorld(true);
    g.scene.traverse(o => { if (o.isSkinnedMesh) list.push(o); });
    // 텍스처 모델: 메시 1개 + map → UV 까지 그대로 사용
    const map = url !== MODEL_URL && list.length === 1 ? list[0].material.map : null;
    const geos = [], ranges = [];
    let n = 0;
    for (const m of list) {
      const geo = m.geometry.index ? m.geometry : m.geometry.setIndex([...Array(m.geometry.attributes.position.count).keys()]);
      const keep = new THREE.BufferGeometry();
      for (const k of ['position', 'normal', 'skinIndex', 'skinWeight', ...(map ? ['uv'] : [])]) keep.setAttribute(k, geo.getAttribute(k));
      keep.setIndex(geo.index);
      geos.push(keep);
      const c = geo.attributes.position.count;
      ranges.push({ name: m.material.name, start: n, count: c }); n += c;
    }
    if (map) map.colorSpace = THREE.SRGBColorSpace;
    const geo = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    centerArmSkin(geo, list[0]);
    smoothWristWeights(geo, list[0]);
    return { gltf: g, geo, ranges, map };
  }));
  return modelPs.get(url);
}
// 팔 살을 뼈 축에 맞춤: 사진 스캔 선수는 위팔 아래쪽~아래팔 살이 뼈 축보다 4~5cm 뒤에 붙어 있어(정점 색 모델은 0.1cm),
//   아래팔이 비틀릴 때(엎침·뒤침) 살이 뼈 축 둘레로 크게 돌아 손목 끝이 손에서 4~6cm 떨어져 찢어진 듯 보였음.
//   팔 구간별 단면 중심이 뼈 축에서 벗어난 만큼 정점을 옮겨 축에 맞춤(어깨 쪽은 점점 0으로, 손 조각은 그대로)
function centerArmSkin(geo, sm) {
  const sk = sm && sm.skeleton; if (!sk || !geo.index) return;
  const idx = {}; sk.bones.forEach((b, i) => { idx[b.name] = i; });
  const pos = geo.attributes.position, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, n = pos.count;
  const ix = geo.index.array, m = new THREE.Matrix4(), bind = sm.bindMatrix, bindI = bind.clone().invert();
  const rp = b => V().setFromMatrixPosition(m.copy(sk.boneInverses[b]).invert());
  // 같은 자리 정점 묶기 + 조각(연결 성분)
  const key = new Map(), node = new Int32Array(n); let nn = 0; const p = V();
  for (let v = 0; v < n; v++) { p.fromBufferAttribute(pos, v); const k = `${Math.round(p.x * 1e4)},${Math.round(p.y * 1e4)},${Math.round(p.z * 1e4)}`; let id = key.get(k); if (id === undefined) { id = nn++; key.set(k, id); } node[v] = id; }
  const par = new Int32Array(nn).map((_, i) => i), fd = x => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  for (let i = 0; i < ix.length; i += 3) { const a = fd(node[ix[i]]); par[fd(node[ix[i + 1]])] = a; par[fd(node[ix[i + 2]])] = a; }
  const wOf = (v, b) => { let w = 0; for (let j = 0; j < 4; j++) if (si.getComponent(v, j) === b) w += sw.getComponent(v, j); return w; };
  const bp = []; for (let v = 0; v < n; v++) bp.push(V().fromBufferAttribute(pos, v).applyMatrix4(bind));
  for (const s of SIDES) {
    const U = idx[`upperarm_${s}`], F = idx[`forearm_${s}`], T = idx[`forearmtw_${s}`], H = idx[`hand_${s}`];
    if ([U, F, T, H].some(x => x === undefined)) continue;
    const Ps = rp(U), Pe = rp(F), Pw = rp(H);
    const seg = [[Ps, Pe], [Pe, Pw]].map(([a, b]) => { const ax = b.clone().sub(a), L = ax.length(); return { a, ax: ax.normalize(), L, sum: Array.from({ length: 12 }, () => [V(), 0]), c: [] }; });
    const perp = (S, q, out) => { const d = out.copy(q).sub(S.a), t = d.dot(S.ax) / S.L; d.addScaledVector(S.ax, -d.dot(S.ax)); return t; };
    // 조각별 손 가중치 평균: 손 조각(상자 손·손가락)은 옮기지 않음
    const hs = new Map();
    for (let v = 0; v < n; v++) { const r = fd(node[v]), h = wOf(v, H), x = hs.get(r) || [0, 0]; x[0] += h; x[1]++; hs.set(r, x); }
    const W = [], d = V();
    for (let v = 0; v < n; v++) {
      const wu = wOf(v, U), wf = wOf(v, F) + wOf(v, T), wh = wOf(v, H); W.push([wu, wf, wh]);
      for (const [k, w] of [[0, wu], [1, wf]]) {
        if (w < 0.6 || wh > 0.3) continue;
        const t = perp(seg[k], bp[v], d); if (t < -0.05 || t > 1.05) continue;
        const b = clamp(Math.round(t * 10), 0, 10), x = seg[k].sum[b]; x[0].add(d); x[1]++;
      }
    }
    for (const S of seg) for (let b = 0; b <= 10; b++) { const x = S.sum[b]; S.c[b] = x[1] > 3 ? x[0].clone().divideScalar(x[1]) : null; }
    // 아래팔 가운데(0.2~0.8) 평균 어긋남이 2cm 안이면 손대지 않음
    let off = 0, no = 0; for (let b = 2; b <= 8; b++) if (seg[1].c[b]) { off += seg[1].c[b].length(); no++; }
    if (!no || off / no < 0.02) continue;
    for (const S of seg) {   // 빈 칸 채우고 이웃 평균으로 부드럽게
      for (let b = 0; b <= 10; b++) if (!S.c[b]) { let j = 1; while (j < 11 && !S.c[b - j] && !S.c[b + j]) j++; S.c[b] = (S.c[b - j] || S.c[b + j] || V()).clone(); }
      S.c = S.c.map((c, b) => c.clone().add(S.c[Math.max(0, b - 1)]).add(S.c[Math.min(10, b + 1)]).divideScalar(3));
    }
    const at = (S, t) => { const x = clamp(t, 0, 1) * 10, b = Math.min(9, Math.floor(x)); return V().lerpVectors(S.c[b], S.c[b + 1], x - b); };
    const Q = new Map(); let tEnd = 0;
    for (let v = 0; v < n; v++) {
      const [wu, wf, wh] = W[v], arm = wu + wf + wh; if (arm < 0.05) continue;
      const hh = hs.get(fd(node[v])); if (hh[0] / hh[1] > 0.8) continue;   // 손 조각
      const sh = V();
      if (wu > 0) { const t = perp(seg[0], bp[v], d); sh.addScaledVector(at(seg[0], t), wu * sstep((t - 0.15) / 0.3)); }
      if (wf + wh > 0) { const t = perp(seg[1], bp[v], d); sh.addScaledVector(at(seg[1], t), wf + wh); }
      const q = bp[v].clone().sub(sh); Q.set(v, q);
      if (wf + wh > 0.9) tEnd = Math.max(tEnd, perp(seg[1], q, d));
    }
    // 스캔 아래팔 끝(손목)은 들쭉날쭉하게 잘린 열린 관이고 상자 손보다 굵어, 손이 조금만 꺾이거나 비틀려도 잘린 가장자리가 손 둘레로
    //   드러났음 → 끝을 가늘게 오므려 상자 손 안쪽(아래팔 길이 1.16)까지 밀어 넣고, 밀려 들어간 끝은 손 뼈를 따르게
    //   12-12: 끝 오므리기는 손이 따로 끼운 조각(라켓 손 주먹)일 때만. 스캔 왼손은 아래팔과 이어진 한 덩어리라 손목 너머가 곧 손
    //   (손가락 끝까지 아래팔 길이 2.0배)인데, 이 오므리기가 손 전체를 손목 앞 1.16까지 반지름 1.6~3cm 원뿔로 눌러 넣어
    //   남색 선수 왼손이 손목 끝 작은 혹처럼 보였음(= "왼손이 안 보임")
    const sepHand = [...hs.values()].some(x => x[1] > 20 && x[0] / x[1] > 0.8);
    const T0 = 0.88, T1 = 1.16, S = seg[1];
    for (const [v, q] of Q) {
      const [, wf, wh] = W[v];
      if (sepHand && wf + wh > 0.9 && tEnd > T0 + 0.05) {
        const t = perp(S, q, d), r = d.length();
        if (t > T0 && r > 1e-4) {
          const u = clamp((t - T0) / (tEnd - T0), 0, 1), tt = T0 + u * (T1 - T0), cap = 0.03 - 0.014 * sstep(u);
          q.copy(S.a).addScaledVector(S.ax, tt * S.L).addScaledVector(d, Math.min(1, cap / r));
          const h = sstep((u - 0.3) / 0.7), t0 = wOf(v, T), f0 = wOf(v, F), rr = t0 + f0 || 1;   // 손 뼈 몫을 끝으로 갈수록 1까지
          const ws = [[H, h], [T, (1 - h) * (t0 || (f0 ? 0 : 1)) / rr], [F, (1 - h) * f0 / rr]];
          for (let j = 0; j < 4; j++) { si.setComponent(v, j, j < 3 ? ws[j][0] : 0); sw.setComponent(v, j, j < 3 ? ws[j][1] : 0); }
        }
      }
      q.applyMatrix4(bindI);
      pos.setXYZ(v, q.x, q.y, q.z);
    }
    si.needsUpdate = sw.needsUpdate = true;
    pos.needsUpdate = true;
    for (let v = 0; v < n; v++) bp[v].fromBufferAttribute(pos, v).applyMatrix4(bind);
  }
}
// 손목 스킨 가중치 다듬기: 사진 스캔 선수는 손목에서 손 뼈 가중치가 이웃 정점끼리 1.00 ↔ 0.12 로 계단처럼 끊겨,
//   손이 아래팔에 대해 조금만 비틀리거나 꺾여도 그 사이 삼각형이 4~8배 늘어나 손목 살이 톱니처럼 찢어져 보였음.
//   손목 둘레(아래팔 길이 0.80~1.15 구간) 정점의 손 뼈 가중치를 이웃 평균으로 몇 번 고르게 펴서 이어지게 함
//   (같은 자리 정점(UV 이음매)은 하나로 묶어 계산, 나머지 몫은 원래 아래팔/비틀림 뼈 비율대로)
// PIN_T: 손목(1.0) 너머 상자 손 속에 든 아래팔 끝(축 방향 PIN_T 넘음)은 손에 붙임(손 가중치 1) → 손목이 크게 꺾여도
//   그 끝이 손을 따라가 상자 손 밖으로 가시처럼 삐져나오지 않음(이전: 손 가중치 0.45 정점이 손과 아래팔 사이에 끌려 나옴)
const PIN_T = 1.06;
function smoothWristWeights(geo, sm) {
  const sk = sm && sm.skeleton; if (!sk) return;
  const idx = {}; sk.bones.forEach((b, i) => { idx[b.name] = i; });
  const pos = geo.attributes.position, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, n = pos.count;
  if (!geo.index || !si || !sw) return;
  const ix = geo.index.array, p = V(), m = new THREE.Matrix4();
  for (const s of SIDES) {
    const H = idx[`hand_${s}`], T = idx[`forearmtw_${s}`], F = idx[`forearm_${s}`];
    if (H === undefined || T === undefined || F === undefined) continue;
    const E = V().setFromMatrixPosition(m.copy(sk.boneInverses[F]).invert()), Wp = V().setFromMatrixPosition(m.copy(sk.boneInverses[H]).invert());
    const ax = Wp.clone().sub(E), L = ax.length(); ax.normalize();
    // 같은 자리 정점 묶기
    const key = new Map(), node = new Int32Array(n);
    let nn = 0;
    for (let v = 0; v < n; v++) { p.fromBufferAttribute(pos, v); const k = `${Math.round(p.x * 1e4)},${Math.round(p.y * 1e4)},${Math.round(p.z * 1e4)}`; let id = key.get(k); if (id === undefined) { id = nn++; key.set(k, id); } node[v] = id; }
    const hw = new Float32Array(nn), cnt = new Uint16Array(nn), free = new Uint8Array(nn), pin = new Uint8Array(nn);
    const wOf = (v, b) => { let w = 0; for (let j = 0; j < 4; j++) if (si.getComponent(v, j) === b) w += sw.getComponent(v, j); return w; };
    for (let v = 0; v < n; v++) {
      const h = wOf(v, H), arm = h + wOf(v, T) + wOf(v, F), id = node[v];
      hw[id] += h; cnt[id]++;
      p.fromBufferAttribute(pos, v).applyMatrix4(sm.bindMatrix);
      const t = p.sub(E).dot(ax) / L;
      free[id] = arm > 0.98 && t > 0.8 && t < 1.15 && (cnt[id] === 1 || free[id]) ? 1 : 0;
      if (free[id] && t > PIN_T) { free[id] = 0; pin[id] = 1; }
    }
    for (let i = 0; i < nn; i++) { if (cnt[i]) hw[i] /= cnt[i]; if (pin[i]) hw[i] = 1; }
    const nb = Array.from({ length: nn }, () => []);
    for (let f = 0; f < ix.length; f += 3) for (let e = 0; e < 3; e++) {
      const a = node[ix[f + e]], b = node[ix[f + (e + 1) % 3]];
      if (a !== b && (free[a] || free[b] || pin[a] || pin[b])) { nb[a].push(b); nb[b].push(a); }
    }
    let cur = hw, nxt = new Float32Array(nn);
    for (let it = 0; it < 12; it++) {
      for (let i = 0; i < nn; i++) {
        if (!free[i] || !nb[i].length) { nxt[i] = cur[i]; continue; }
        let sum = cur[i]; for (const j of nb[i]) sum += cur[j];
        nxt[i] = sum / (nb[i].length + 1);
      }
      [cur, nxt] = [nxt, cur];
    }
    for (let v = 0; v < n; v++) {
      const id = node[v]; if (!free[id] && !pin[id]) continue;
      const h = pin[id] ? 1 : clamp(cur[id], 0, 1), t0 = wOf(v, T), f0 = wOf(v, F), r = t0 + f0;
      const wt = r > 1e-4 ? (1 - h) * t0 / r : 1 - h, wf = r > 1e-4 ? (1 - h) * f0 / r : 0;
      const ws = [[H, h], [T, wt], [F, wf]].filter(x => x[1] > 1e-4);
      for (let j = 0; j < 4; j++) { si.setComponent(v, j, j < ws.length ? ws[j][0] : 0); sw.setComponent(v, j, j < ws.length ? ws[j][1] : 0); }
    }
    si.needsUpdate = sw.needsUpdate = true;
  }
}
// 뼈 이름 (부모가 먼저)
const SIDES = ['L', 'R'];   // 게임 배열 인덱스 0 = 왼쪽, 1 = 오른쪽(라켓 손)
const BONE_ORDER = ['hips', 'spine', 'chest', 'neck', 'head',
  ...SIDES.flatMap(s => [`shoulder_${s}`, `upperarm_${s}`, `forearm_${s}`, `forearmtw_${s}`, `hand_${s}`]),
  ...SIDES.flatMap(s => [`thigh_${s}`, `shin_${s}`, `foot_${s}`])];
// player.py와 같은 값: 손잡이 축은 아래팔 축에서 엄지 쪽으로 60도, 주먹 중심 = 손목 + 0.062(손가락 방향) + 0.024(손바닥 쪽)
//   e3 = -(앞 x 아래팔) 은 휴식 자세에서 위·바깥(손등 쪽). 12-12: 주먹 메시가 왼손 모양(거울)이던 것을 오른손으로 바로잡으며
//   손바닥이 -e3 쪽이 되어 GRIP_E3 부호를 바꿈(이전 +0.024: 손잡이가 손등 쪽 주먹 = 왼손 모양 주먹에 맞춘 값)
const GRIP_ANG = Math.PI / 3, GRIP_E1 = 0.062, GRIP_E3 = -0.024;
const GRIP_ON_RACKET = 0.005;  // 라켓 원점(wrist[1], 손잡이 끝에서 39mm)에서 손잡이를 따라 주먹 중심까지
// 빈손(왼손)은 아래팔 기준틀을 그대로 따름(추가 굴림·굽힘 없음). 12-12: 예전 보정 LH_ROLL/LH_FLEX(r10)·LH_PROC(m3, 노랑만 90° 더 돌림)는
//   모델 쪽 원인 두 가지를 손 회전으로 덮던 것이라 원인을 고치며 뺌:
//   · 노랑(player.glb): 왼팔 끝 손 메시가 오른손 모양(거울)이었음 → blender/player.py fingers() 손바닥 방향을 고치고, player.glb 의 왼손 손가락·엄지를 같은 결과가 되게 거울 반사
//   · 남색(player_navy.glb): centerArmSkin 이 스캔 왼손 전체를 손목 원뿔로 눌러 넣었음 → 따로 끼운 손 조각이 있는 쪽만 오므림
// 셔틀(game3d.js 에서 ×1.5): 원점(깃털 뿌리)에서 축 방향 0.085m 높이의 깃털 둘레 반지름 약 0.046m — 이 둘레를 엄지·검지로 집음
const SH_PINCH_H = 0.085, SH_PINCH_R = 0.046;
// 빈손(왼손) 휴식 자세에서 엄지 끝·검지 끝 가운데 점(p)과 손 가운데(mid), 손목 기준. 모델마다 손 메시에서 잼:
//   엄지 끝 = 손목 너머 손 정점 중 가장 앞(엄지 쪽 = 휴식 자세 앞 F0), 검지 끝 = 손가락 끝 쪽(손 길이 70% 넘음) 정점 중 가장 앞
function restPinch(geo, sm, bone, waP, fa, F0) {
  const sk = sm.skeleton, h = sk.bones.indexOf(bone), pos = geo.attributes.position, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
  if (h < 0) return null;
  const pts = [], p = V();
  for (let v = 0; v < pos.count; v++) {
    let w = 0; for (let k = 0; k < 4; k++) if (si.getComponent(v, k) === h) w += sw.getComponent(v, k);
    if (w < 0.5) continue;
    p.fromBufferAttribute(pos, v).applyMatrix4(sm.bindMatrix).sub(waP);
    const t = p.dot(fa); if (t > 0.02 && t < 0.3 && p.length() < 0.3) pts.push([p.clone(), t, p.dot(F0)]);
  }
  if (pts.length < 20) return null;
  const L = Math.max(...pts.map(x => x[1]));
  const best = arr => arr.reduce((a, b) => (b[2] > a[2] ? b : a));
  const th = best(pts), ix = best(pts.filter(x => x[1] > 0.7 * L));
  const mid = V(); pts.forEach(x => mid.add(x[0])); mid.divideScalar(pts.length);
  return { p: th[0].clone().add(ix[0]).multiplyScalar(0.5), mid, L };
}
const FA_REST = 0.21;          // 모델의 팔꿈치 → 해부학적 손목 길이 (L_FA .27 은 주먹 중심까지)
const _bm = new THREE.Matrix4(), _bx = V(), _by = V(), _bz = V();
function basisQuat(out, dir, ref) {
  _by.copy(dir).normalize();
  _bx.copy(ref).addScaledVector(_by, -ref.dot(_by));
  if (_bx.lengthSq() < 1e-8) { _bx.set(1, 0, 0).addScaledVector(_by, -_by.x); if (_bx.lengthSq() < 1e-6) _bx.set(0, 0, 1).addScaledVector(_by, -_by.z); }
  _bx.normalize(); _bz.crossVectors(_bx, _by);
  _bm.makeBasis(_bx, _by, _bz); return out.setFromRotationMatrix(_bm);
}

// basisQuat 과 같은 기준틀(y = dir, x = ref 의 수직 성분, z = x × y)을 벡터 3개로
function shBasis(dir, ref) {
  const y = dir.clone().normalize(), x = ref.clone().addScaledVector(y, -ref.dot(y)).normalize();
  return [x, y, new THREE.Vector3().crossVectors(x, y)];
}

// 2관절 IK: A(어깨/엉덩이)에서 T(손/발목)로, pole 쪽으로 관절(팔꿈치/무릎)을 굽힘
const _d = V(), _n = V();
// minLen: 관절을 이보다 더 접지 않음 (팔꿈치 최대 굽힘 ≈ 150°: 어깨-손목 0.15m. 이전: 손이 어깨에 붙도록 172°까지 접힘)
function ik(A, T, l1, l2, pole, outJ, outT, maxLen = l1 + l2 - 0.002, minLen = Math.abs(l1 - l2) + 0.02) {
  _d.copy(T).sub(A);
  let len = _d.length();
  if (len < 1e-6) _d.set(0, -1, 0); else _d.divideScalar(len);
  len = clamp(len, minLen, maxLen);
  const ca = (l1 * l1 + len * len - l2 * l2) / (2 * l1 * len), sa = Math.sqrt(Math.max(0, 1 - ca * ca));
  _n.copy(pole).addScaledVector(_d, -pole.dot(_d));
  if (_n.lengthSq() < 1e-8) _n.set(0, 1, 0).addScaledVector(_d, -_d.y);
  _n.normalize();
  outJ.copy(A).addScaledVector(_d, l1 * ca).addScaledVector(_n, l1 * sa);
  outT.copy(A).addScaledVector(_d, len);
}

const _t = V();
function placeBetween(m, a, b) {
  m.position.copy(a).add(b).multiplyScalar(0.5);
  _t.copy(b).sub(a);
  const l = _t.length();
  if (l > 1e-6) m.quaternion.setFromUnitVectors(UP, _t.divideScalar(l));
}
const _m4 = new THREE.Matrix4();
function orient(m, X, Y, Z) { _m4.makeBasis(X, Y, Z); m.quaternion.setFromRotationMatrix(_m4); }

// 스윙 키프레임: 몸 기준 (앞, 위, 오른쪽) 위치, 라켓 방향(손잡이→헤드), 상체 비틀기(+면 오른 어깨가 앞으로)
//   u(초): 타격 순간 0 기준. -0.45 준비, -0.12 백스윙 끝, 0 타격, 0.22 팔로스루, 0.55 복귀
// m2(실제 경기 영상, 중계 화면 2D): 타격 뒤 라켓 손목은 0.1~0.2초 만에 어깨보다 다리 길이의 0.3~0.45배 아래로 내려옴(오버헤드·드라이브·네트 모두).
//   이전 게임: +0.2초에도 어깨 위(+0.1~+0.3)·+0.4초에야 어깨 높이 → 팔로스루 끝 손 높이 FT_Y, 오버헤드 팔로스루 시각 0.3 → FT_OVER초
const FT_Y = 0.92, FT_OVER = 0.22;
const KT_ALL = [-0.45, -0.12, 0, 0.22, 0.55];
// 종류별 시각: 오버헤드 팔로스루는 영상에서 타격 후 0.43초까지 이어짐 (이전 0.22초에 팔로스루 끝)
const KT_KIND = { over: [-0.45, -0.12, 0, FT_OVER, 0.56] };
// 받기(서브 리시브) 자세: 라켓은 머리 위, 헤드는 뒤·왼쪽(몸 안쪽)으로 약 50° 기울임. 팔꿈치가 바깥으로 들린 이 팔 모양에서
//   라켓이 아래팔에서 팔꿈치 반대쪽(안쪽)으로 꺾여야 손이 아래팔을 크게 비틀지 않고 쥠. 이전: 라켓을 거의 수직(d 0.15,0.97,0.1)으로
//   세워 아래팔이 준비 자세 기준 110° 한계까지 비틀린 채(손목 메시 94° 꼬임) 받기 내내 머물렀음
// r6: 손을 머리 위(1.72m)·몸 바로 위에 두고 라켓을 머리 뒤로 눕히던 자세는 뒤(중계 카메라)에서 보면 팔꿈치가 접혀 꺾인 듯 보였음(사용자 지적).
//   단식 리시브처럼 손은 얼굴 높이·몸 앞(0.4m), 라켓은 거의 세우고 머리 살짝 안쪽 → 팔꿈치 약 95°, 아래팔 비틀림 29° → 2°
const RECEIVE = { h: [0.4, 1.42, 0.33], d: [0.1, 0.88, -0.45], l: [0.4, 1.15, -0.25] };
// 준비 자세 라켓 손: 영상(상대가 칠 때) 손목 높이 1.07m·어깨→손목 고도 -18° → 몸 앞으로 더 내밂 (x 0.32 → 0.45)
const READY = { h: [0.5, 0.95, 0.28], d: [0.35, 0.85, 0.2], l: [0.32, 1.0, -0.28], tw: 0 };
// 왼팔(l): 영상 런지·수비 타격 때 왼팔은 뒤·아래로 뻗어 균형(어깨→손목 고도 -45~-49°), 준비 자세 -55°,
//   오버헤드는 백스윙 때 어깨보다 약간(0.15m) 위로 들었다가 타격 후 0.4초에 허리 아래로 내림
// e: 팔꿈치 방향(몸통 기준 앞·위·오른쪽). 라켓 방향(d)과 함께 정해 아래팔 엎침·뒤침이 준비 자세 기준 ±70° 안팎에 머물게 함.
//   이전: 백스윙·팔로스루마다 팔꿈치가 늘 아래·뒤·바깥이라 라켓 방향을 맞추느라 아래팔이 110° 한계까지 비틀려 손목이 가늘어 보였음
//   (드라이브 백스윙은 라켓을 세워 뒤로 젖힘, 오버헤드 라켓 떨굼은 팔꿈치를 높이, 팔로스루는 라켓이 몸 왼쪽 아래로)
const SW = {
  // 상체 비틀기 tw(×0.6 rad): 영상 오버헤드 어깨선은 준비 50~60°, 백스윙 70~77°(옆으로 섬), 타격 뒤 0.4초에 30°;
  //   네트(언더) 런지는 라켓 어깨가 앞으로 30~45° 돌아간 채 타격
  over: [
    // 영상: 준비~백스윙 동안 라켓 손목은 어깨 높이(어깨-손목 높이차 0±0.05m), 머리 뒤(어깨 중심에서 옆으로 0.13~0.23m)에서
    //   라켓을 등 뒤로 떨어뜨렸다가, 타격 0.2초 뒤에도 손목이 어깨보다 0.13m 위, 0.3초에 어깨 높이로 천천히 내려옴
    //   왼손목은 백스윙 내내 어깨보다 0.05~0.1m 위, 타격 0.2초 뒤까지 유지; 팔로스루에서 어깨선이 반대로 50~60° 돌아감
    { h: [-0.05, 1.35, 0.28], d: [-0.35, 0.85, 0.35], l: [0.55, 1.5, -0.2], tw: -1.4 },
    { h: [-0.22, 1.36, 0.15], d: [-0.25, -0.92, 0.25], l: [0.65, 1.6, -0.1], tw: -2.2, e: [0.6, 0.8, 0] },
    { h: null, d: [0.3, 0.94, 0.05], l: [0.4, 1.42, -0.18], tw: -0.8 },
    { h: [0.4, FT_Y, -0.3], d: [0.1, -0.5, -0.85], l: [-0.05, 0.92, -0.3], tw: 1.6, e: [-0.3, 0, 1] },
  ],
  drive: [
    { h: [0.15, 1.25, 0.45], d: [-0.1, 0.7, 0.7], l: [0.2, 1.0, -0.35], tw: -0.3, e: [0, -0.5, 1] },
    { h: [-0.22, 1.28, 0.55], d: [-0.2, 0.9, 0.4], l: [0.1, 1.0, -0.4], tw: -0.85, e: [0.3, -0.6, 1] },
    { h: null, d: [0.5, 0.4, 0.75], l: [-0.25, 0.82, -0.4], tw: 0.15, e: [0, -0.5, 1] },
    { h: [0.35, FT_Y, -0.25], d: [0.3, 0.75, -0.6], l: [-0.25, 0.9, -0.35], tw: 0.55 },
  ],
  back: [
    // 백스윙 손을 몸 앞으로 0.1m 더(0.05 → 0.15): 몸을 가로지른 위팔이 가슴 속을 지나던 것(팔이 몸통을 뚫은 프레임 36 → 18)
    { h: [0.25, 1.2, -0.15], d: [0.2, 0.7, -0.65], l: [0.25, 1.0, -0.35], tw: 0.2, e: [0, -0.5, 1] },
    // 백스윙 끝: 라켓 헤드를 왼쪽 뒤로 젖힘(팔꿈치는 앞·셔틀 쪽). 이전 d(-0.3,0.8,0.5)는 헤드가 머리 위·오른쪽 뒤라 타격 직전 헤드가
    //   위→왼쪽 아래로 움직여, 타격 순간 라켓 헤드가 친 공 방향과 거의 직각(또는 반대)으로 지나갔음(AI 백핸드 168/291이 친 방향 반대)
    { h: [0.15, 1.3, -0.36], d: [-0.55, 0.45, -0.7], l: [0.1, 1.0, -0.4], tw: 0.7, e: [1, 0.3, -0.3] },
    // 왼팔: 뒤·아래로 뻗되 몸통 면 뒤로 50° 넘게 빠지지 않게(런지로 상체가 숙여지면 같은 손 자리도 몸통 기준 더 뒤가 됨) x -0.3/-0.25 → -0.2/-0.15
    { h: null, d: [0.5, 0.25, -0.83], l: [-0.2, 0.85, -0.34], tw: 0.1, e: [1, 0, 0] },
    { h: [0.42, FT_Y + 0.1, 0.0], d: [0.6, 0.7, 0.35], l: [-0.15, 0.97, -0.42], tw: -0.25, e: [1, 0, 0] },
  ],
  serve: [
    { h: [0.36, 0.98, 0.04], d: [0.25, -0.55, -0.8], l: [0.47, 1.03, 0.02], tw: 0.15 },
    { h: [0.3, 0.98, 0.06], d: [0.05, -0.5, -0.86], l: [0.45, 1.02, -0.05], tw: 0.2 },
    { h: null, d: [0.5, -0.2, -0.84], l: [0.3, 1.0, -0.25], tw: 0.1 },
    { h: [0.5, 1.12, 0.02], d: [0.7, 0.3, -0.6], l: [0.2, 0.95, -0.3], tw: 0 },
  ],
  // 오른쪽 코트 서브 준비(사용자 요청): 기본 서브 자세의 라켓을 수직축으로 왼쪽 45° 돌림 → 치는 면이 대각선 리시버 쪽을 봄 (면 방향은 faceAim)
  serveR: [
    { h: [0.36, 0.98, 0.04], d: [-0.39, -0.55, -0.74], l: [0.47, 1.03, 0.02], tw: 0.15 },
    { h: [0.3, 0.98, 0.06], d: [-0.57, -0.5, -0.64], l: [0.45, 1.02, -0.05], tw: 0.2 },
    { h: null, d: [-0.24, -0.2, -0.95], l: [0.3, 1.0, -0.25], tw: 0.1 },
    { h: [0.5, 1.12, 0.02], d: [0.7, 0.3, -0.6], l: [0.2, 0.95, -0.3], tw: 0 },
  ],
  under: [
    { h: [0.38, 1.0, 0.35], d: [0.6, 0.55, 0.3], l: [0.2, 0.95, -0.35], tw: 0.9, e: [0, -1, 0.5] },
    { h: [0.12, 0.85, 0.5], d: [-0.2, -0.6, 0.8], l: [0.0, 0.95, -0.45], tw: 0.9, e: [0, -1, 0.5] },
    { h: null, d: [0.8, 0, 0.5], l: [-0.3, 0.8, -0.4], tw: 0.9, e: [0, -1, 0.5] },
    // 영상 네트·리프트: 타격 0.2초 뒤에도 라켓 손목은 어깨 높이 아래(어깨-손목 -0.07~-0.25m) → 팔로스루를 낮게
    { h: [0.45, FT_Y, 0.05], d: [0.4, 0.9, 0.0], l: [-0.3, 0.9, -0.38], tw: 1.3, e: [0, -1, 0.5] },
  ],
};

// 바닥 미끄럼 자국 (모든 선수 공용)
let skidPool = null;
function skidMarks(scene) {
  if (skidPool) return skidPool;
  const geo = new THREE.PlaneGeometry(0.11, 0.07); geo.rotateX(-Math.PI / 2);
  const list = [];
  for (let i = 0; i < 160; i++) {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: '#0d1a12', transparent: true, opacity: 0, depthWrite: false }));
    m.position.y = 0.006; m.visible = false; scene.add(m); list.push({ m, age: 99 });
  }
  let k = 0;
  skidPool = {
    add(x, z, yaw) { const s = list[k++ % list.length]; s.m.position.x = x; s.m.position.z = z; s.m.rotation.y = yaw; s.age = 0; s.m.visible = true; },
    update(dt) { for (const s of list) if (s.m.visible) { s.age += dt; s.m.material.opacity = 0.35 * Math.max(0, 1 - s.age / 9); if (s.age > 9) s.m.visible = false; } },
  };
  return skidPool;
}

export function makeAthlete(scene, o = {}) {
  const op = o.opacity ?? 1, tr = op < 1;
  const M = c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.75, transparent: tr, opacity: op });
  const mShirt = M(o.shirt || '#2b6cb0'), mShorts = M(o.shorts || '#1a202c'), mSkin = M(o.skin || '#d9a57b'),
    mHair = M(o.hair || '#1a1a1a'), mShoe = M(o.shoe || '#f1f3f5'), mSock = M('#f8f9fa');
  const parts = [];
  const add = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; scene.add(m); parts.push(m); return m; };
  const cap = (r, len, mat) => add(new THREE.CapsuleGeometry(r, len, 4, 10), mat);

  const torso = cap(0.155, 0.3, mShirt); torso.scale.set(0.72, 1, 1.15);       // x=앞뒤, z=좌우 (orient 후)
  const hips = cap(0.14, 0.1, mShorts); hips.scale.set(0.8, 1, 1.25);
  const neck = cap(0.05, 0.06, mSkin);
  const head = add(new THREE.SphereGeometry(0.105, 18, 14), mSkin);
  const hair = add(new THREE.SphereGeometry(0.112, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), mHair);
  const sleeve = [cap(0.062, 0.1, mShirt), cap(0.062, 0.1, mShirt)];
  const uArm = [cap(0.048, L_UA - 0.04, mSkin), cap(0.048, L_UA - 0.04, mSkin)];
  const fArm = [cap(0.04, L_FA - 0.03, mSkin), cap(0.04, L_FA - 0.03, mSkin)];
  const hand = [add(new THREE.SphereGeometry(0.045, 10, 8), mSkin), add(new THREE.SphereGeometry(0.045, 10, 8), mSkin)];
  const thigh = [cap(0.08, L_TH - 0.06, mSkin), cap(0.08, L_TH - 0.06, mSkin)];
  const shortLeg = [cap(0.088, 0.16, mShorts), cap(0.088, 0.16, mShorts)];
  const shin = [cap(0.058, L_SH - 0.05, mSkin), cap(0.058, L_SH - 0.05, mSkin)];
  const sock = [cap(0.052, 0.08, mSock), cap(0.052, 0.08, mSock)];
  const shoe = [add(new THREE.BoxGeometry(0.27, 0.085, 0.1), mShoe), add(new THREE.BoxGeometry(0.27, 0.085, 0.1), mShoe)];

  // 라켓: 로컬 +y = 손잡이→헤드, +z = 면의 법선
  const racket = new THREE.Group(); scene.add(racket);
  {
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.014, 0.22), new THREE.MeshStandardMaterial({ color: o.grip || '#222' }));
    grip.position.y = 0.05; racket.add(grip);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.26), new THREE.MeshStandardMaterial({ color: '#9aa4ae', metalness: 0.6 }));
    shaft.position.y = 0.29; racket.add(shaft);
    const frame = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.009, 6, 28), new THREE.MeshStandardMaterial({ color: o.racket || '#e63946', metalness: 0.3 }));
    frame.scale.set(1, 1.3, 1); frame.position.y = HEAD_OFF; racket.add(frame);
    const strings = new THREE.Mesh(new THREE.CircleGeometry(0.098, 20), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }));
    strings.scale.set(1, 1.3, 1); strings.position.y = HEAD_OFF; racket.add(strings);
    racket.traverse(m => { if (m.isMesh) m.castShadow = true; });
  }
  const skids = skidMarks(scene);

  // 상태
  const G = V(), prevG = V(), vel = V(), f = V(), r = V();
  const feet = [0, 1].map(() => ({ p: V(), from: V(), to: V(), t: 1, dur: 0.15, slide: V(), slideT: 0, lastSkid: V(), cross: false, bulge: V() }));
  const LUNGE_W = 13;
  let diveOn = false, lungeV = 0; const dv0P = new THREE.Vector3(), dv0A = [new THREE.Vector3(), new THREE.Vector3()];
  let inited = false, shufW = 0, lungeAmt = 0, airY = 0, splitW = 0, stance = null;
  const reachSh = V(), reachLn = V(), _rsT = V(), _rlT = V();   // 먼 타점으로 몸을 옮기고 기울이는 양 (부드럽게 따라감)
  // 걷기(점수 뒤 서브 자리로): 몸 방향(yaw), 걸음 시계, 발끝 방향·기울기
  let walkW = 0, walkLin = 0, walkYawV = 0, walkArm = 0, walkYaw = 0, walkTurn = false, walkClock = 9, walkLast = 0, wasWalk = false;
  const footPitch = [0, 0], footF = [V(1, 0, 0), V(1, 0, 0)], wTo = V(), wA = V(), wB = V();
  const P = V(), U = V(), Ft = V(), Rt = V(), chest = V(), headP = V();
  const Rh = V(), Rm = V();   // 골반 오른쪽 축(어깨보다 덜 비틀림), 허리(중간)
  const sh = [V(), V()], hipJ = [V(), V()], knee = [V(), V()], ankle = [V(), V()], elbow = [V(), V()], wrist = [V(), V()];
  const handT = [V(), V()], D = V(), N = V(), tmp = V(), tmp2 = V(), pole = V();
  const legPoleOv = [V(), V()]; let useLegPole = false;
  const legN = [V(), V()], armN = [V(), V()], toeDir = [V(1, 0, 0), V(1, 0, 0)];   // 무릎/팔꿈치가 향하는 쪽, 발끝 방향

  const toWorld = (out, a, base) => out.copy(base).addScaledVector(f, a[0]).addScaledVector(UP, a[1]).addScaledVector(r, a[2]);
  const dirWorld = (out, a) => out.set(0, 0, 0).addScaledVector(f, a[0]).addScaledVector(UP, a[1]).addScaledVector(r, a[2]).normalize();

  // ---- 스킨 메시 모델: 불러오면 원시 도형 몸을 숨기고 바꿔 끼움
  const kit = {
    shirt: o.shirt || '#2b6cb0', shirt_trim: o.trim || o.shorts || '#1a202c', shorts: o.shorts || '#1a202c',
    skin: o.skin || '#d9a57b', hair: o.hair || '#1a1a1a', socks: o.sock || '#f4f4f4', shoes: o.shoe || '#f1f3f5',
    sole: '#c3c7cc', eyes: '#24170f', eye_white: '#e6e0da',
  };
  let skin = null, curOpacity = op, lastD = null;
  // 정점 색 모델: 부위(재질 이름)별 색. look 이 있으면 유니폼·피부·머리 색과 머리카락 손질(capColor)을 덮어씀
  function paintKit(geo, base, look) {
    const K = look ? { ...kit, shirt: look.shirt || kit.shirt, shirt_trim: look.trim || look.shorts || kit.shirt_trim, shorts: look.shorts || kit.shorts,
      skin: SKIN_TONES[look.skin] || look.skin || kit.skin, hair: look.hairColor || kit.hair } : kit;
    const col = geo.attributes.color.array, pos = base.geo.attributes.position, c = new THREE.Color(), hc = new THREE.Color(K.hair), sc = new THREE.Color(K.skin);
    for (const rg of base.ranges) {
      c.set(K[rg.name] || '#ff00ff');
      for (let i = rg.start; i < rg.start + rg.count; i++) {
        if (look && rg.name === 'hair') capColor(look.hair, pos.getX(i), pos.getY(i), pos.getZ(i), hc, sc, c);
        col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
      }
    }
    geo.attributes.color.needsUpdate = true;
    return K;
  }
  const skinMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0, transparent: tr, opacity: op });
  const depthMat = new THREE.MeshBasicMaterial({ colorWrite: false });   // 반투명일 때 앞면만 보이게 깊이 먼저 기록
  depthMat.visible = tr;
  // o.model: false = 원시 도형 몸, 'navy' | 'lime' = 텍스처 선수 (실패하면 정점 색 player.glb), 그 밖 = player.glb
  const texMat = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0, transparent: tr, opacity: op });
  const modelP = typeof o.model === 'string'
    ? loadModel(KIT_URL(o.model)).catch(e => { console.warn(`player_${o.model}.glb 불러오기 실패 — player.glb 사용`, e); return loadModel(); })
    : loadModel();
  if (o.model !== false) modelP.then(base => {
    const root = SkeletonUtils.clone(base.gltf.scene);
    const olds = [];
    root.traverse(m => { if (m.isSkinnedMesh) olds.push(m); });
    const sk0 = olds[0];
    const geo = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'skinIndex', 'skinWeight']) geo.setAttribute(k, base.geo.getAttribute(k));
    geo.setIndex(base.geo.index);
    let mat = skinMat;
    if (base.map) {   // 텍스처 선수: UV + 색 텍스처
      geo.setAttribute('uv', base.geo.getAttribute('uv'));
      texMat.map = base.map; texMat.needsUpdate = true; mat = texMat;
    } else {
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(base.geo.attributes.position.count * 3), 3));
      paintKit(geo, base, null);
    }
    const mesh = new THREE.SkinnedMesh(geo, mat), dmesh = new THREE.SkinnedMesh(geo, depthMat);
    for (const m of [mesh, dmesh]) { m.bind(sk0.skeleton, sk0.bindMatrix); m.frustumCulled = false; sk0.parent.add(m); }
    mesh.castShadow = true;
    for (const m of olds) m.removeFromParent();
    scene.add(root); root.updateMatrixWorld(true);
    // 휴식 자세(모델 공간: 위 +Y, 앞 +Z, 오른쪽 -X)의 뼈 월드 위치/회전과 기준 방향
    const B = {};
    for (const b of sk0.skeleton.bones) B[b.name] = b;
    const U0 = V(0, 1, 0), F0 = V(0, 0, 1), R0 = V(-1, 0, 0);
    const rp = n => B[n].getWorldPosition(V()), rq = n => B[n].getWorldQuaternion(new THREE.Quaternion());
    const bones = BONE_ORDER.map(n => ({ n, b: B[n], p: B[n].parent, rq: rq(n), wp: V(), wq: new THREE.Quaternion(), K: new THREE.Quaternion() }));
    const by = Object.fromEntries(bones.map(x => [x.n, x]));
    const setK = (n, dir, ref) => { const x = by[n]; basisQuat(x.K, dir, ref).invert().multiply(x.rq); };
    for (const n of ['hips', 'spine', 'chest', 'neck', 'head']) setK(n, U0, R0);
    const rest = { grip: V(), gripC: V(), wa: V(), faLen: FA_REST };
    SIDES.forEach((s, i) => {
      const sg = i ? 1 : -1;
      const shP = rp(`upperarm_${s}`), elP = rp(`forearm_${s}`), waP = rp(`hand_${s}`);
      const hipP = rp(`thigh_${s}`), knP = rp(`shin_${s}`), anP = rp(`foot_${s}`);
      const fa = waP.clone().sub(elP).normalize();
      const poleA = V().addScaledVector(U0, -0.6).addScaledVector(F0, -0.35).addScaledVector(R0, sg * 0.45);
      const nA = poleA.clone().addScaledVector(fa, -poleA.dot(fa)).normalize();
      const poleL = F0.clone().addScaledVector(R0, sg * 0.3), ld = anP.clone().sub(hipP).normalize();
      const nL = poleL.clone().addScaledVector(ld, -poleL.dot(ld)).normalize();
      setK(`shoulder_${s}`, shP.clone().sub(rp(`shoulder_${s}`)), F0);
      setK(`upperarm_${s}`, elP.clone().sub(shP), nA);
      {   // 휴식 자세의 위팔 방향·팔꿈치 굽힘 방향을 어깨뼈 기준틀(shBasis) 성분으로 기억: 위팔 비틀림 제한(limitHumTwist)에 씀
        const ud = elP.clone().sub(shP).normalize(), un = nA.clone().addScaledVector(ud, -nA.dot(ud)).normalize();
        const [bx, by, bz] = shBasis(shP.clone().sub(rp(`shoulder_${s}`)), F0);
        (rest.ua ||= [])[i] = { d: [ud.dot(bx), ud.dot(by), ud.dot(bz)], n: [un.dot(bx), un.dot(by), un.dot(bz)] };
      }
      setK(`forearm_${s}`, fa, nA);
      setK(`forearmtw_${s}`, fa, nA);
      setK(`thigh_${s}`, knP.clone().sub(hipP), nL);
      setK(`shin_${s}`, anP.clone().sub(knP), nL);
      setK(`foot_${s}`, F0, U0);
      if (i) {   // 라켓 손: 손잡이 축 기준
        const e3 = F0.clone().cross(fa).negate();
        rest.grip.copy(F0).multiplyScalar(Math.sin(GRIP_ANG)).addScaledVector(fa, Math.cos(GRIP_ANG)).normalize();
        rest.gripC.copy(waP).addScaledVector(fa, GRIP_E1).addScaledVector(e3, GRIP_E3).sub(waP);   // 손목 기준 주먹 중심
        setK(`hand_${s}`, rest.grip, fa.clone().addScaledVector(nA, -0.15));
        rest.faLen = waP.distanceTo(elP);   // 모델의 팔꿈치→손 뼈 길이
      } else {
        setK(`hand_${s}`, fa, nA);
        rest.pinch = restPinch(base.geo, sk0, B[`hand_${s}`], waP, fa, F0);   // 서브 때 셔틀 깃털을 집는 엄지·검지 끝 (손목 기준)
      }
      by[`forearmtw_${s}`].axis = fa.clone();
    });
    // 뿌리(뼈대 노드)의 월드 변환 — 고정
    const rootP = by.hips.p, rootWP = rootP.getWorldPosition(V()), rootWQ = rootP.getWorldQuaternion(new THREE.Quaternion());
    skin = { root, mesh, dmesh, bones, by, rest, rootWP, rootWQ, base, sk: sk0.skeleton, bindM: sk0.bindMatrix };
    // 원시 도형 몸 제거, 보이기 상태는 그대로 이어받음
    const vis = parts.length ? parts[0].visible : true;
    for (const m of parts) m.removeFromParent();
    parts.length = 0; parts.push(mesh, dmesh);
    mesh.visible = dmesh.visible = vis;
    if (look) applyLook();
    api.setOpacity(curOpacity);
    if (lastD) placeBody(handT[1], handT[0], lastD);
  }).catch(e => console.warn('player.glb 불러오기 실패 — 원시 도형 몸 유지', e));

  // ---- 겉모습(setLook): 키 = 뼈대 전체 크기 lookS(바닥 기준), 체격 = 휴식 자세 정점, 머리 모양·소품 = 뼈에 붙는 스킨 메시
  //   그리기 전용: 관절(joints)·라켓 위치는 그대로라 경기 판정과 무관. 라켓 손은 라켓 손잡이를 그대로 쥐게 팔을 다시 맞춤(scaleSkin)
  let look = null, lookS = 1, lookObjs = [], lookLift = 0, lookMiss = 0;
  const lookMats = [];
  function applyLook() {
    const S = skin, base = S.base, geo = S.mesh.geometry;
    for (const m of lookObjs) { m.removeFromParent(); m.geometry.dispose(); }
    lookObjs = []; for (const m of lookMats) m.dispose(); lookMats.length = 0;
    lookS = look && look.height ? clamp(look.height, 1.5, 2.0) / MODEL_H : 1;
    const pos = look ? deformBody(base, S.sk, look.build) : null;
    geo.setAttribute('position', pos ? new THREE.BufferAttribute(pos, 3) : base.geo.getAttribute('position'));
    let K = kit;
    if (!base.map) K = paintKit(geo, base, look);
    if (!look) return;
    const hair = new THREE.Color(look.hairColor || K.hair), sk = new THREE.Color(SKIN_TONES[look.skin] || look.skin || K.skin);
    for (const p of lookParts(base, S.sk, look, pos, hair, sk)) {
      const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: p.kind === 'gold' ? 0.35 : p.kind === 'hair' ? 0.8 : 0.7, metalness: p.kind === 'gold' ? 0.75 : 0,
        side: p.kind === 'hair' ? THREE.DoubleSide : THREE.FrontSide, flatShading: false });
      const sm = new THREE.SkinnedMesh(p.geo, m);
      sm.bind(S.sk, S.bindM); sm.frustumCulled = false; sm.castShadow = true;
      S.mesh.add(sm);   // 몸 메시의 자식: 보이기(visible)를 같이 따름
      lookObjs.push(sm); lookMats.push(m);
    }
    api.setOpacity(curOpacity);
  }
  // 키 크기 lookS 를 뼈 월드 자리에 줌: 두 발목 가운데 바닥 점을 기준으로 늘이고 줄임(발은 바닥에 그대로).
  //   라켓 손은 원래 자리(라켓 손잡이)를 쥐도록 어깨에서 팔을 다시 IK. 작은 선수가 팔이 모자라면 팔을 원래 길이까지(최대 12%) 늘리고, 그래도 높은 공이면
  //   몸을 위로 띄움(작은 선수가 더 뜀), 그래도 모자라면 라켓을 손을 따라 옮김(보이는 라켓만)
  const _lk = { piv: V(), sh0: V(), el0: V(), hd0: V(), want: V(), d: V(), el: V(), hd: V(), pole: V(), q: new THREE.Quaternion() };
  function scaleSkin() {
    const S = skin, s = lookS, by = S.by, L = _lk;
    const ua = by.upperarm_R, fa = by.forearm_R, tw = by.forearmtw_R, hd = by.hand_R;
    L.sh0.copy(ua.wp); L.el0.copy(fa.wp); L.hd0.copy(hd.wp);
    _q.copy(hd.wq).multiply(_qi.copy(hd.rq).invert());
    L.want.copy(S.rest.gripC).applyQuaternion(_q).multiplyScalar(1 - s).add(L.hd0);   // 주먹 중심(라켓 손잡이)은 그대로
    const lu = L.sh0.distanceTo(L.el0) * s, lf = L.el0.distanceTo(L.hd0) * s;
    L.piv.set((ankle[0].x + ankle[1].x) / 2, 0, (ankle[0].z + ankle[1].z) / 2);
    for (const x of S.bones) x.wp.sub(L.piv).multiplyScalar(s).add(L.piv);
    const maxL = (lu + lf) * (s < 1 ? Math.min(1 / s, 1.12) : 1) * 0.998;
    L.d.copy(L.want).sub(ua.wp);
    let dist = L.d.length(), lift = 0; lookLift = 0;
    if (dist > maxL && useLegPole) {   // 다이빙(바닥에 엎드림): 띄우지 않고 몸을 바닥에서 셔틀 쪽으로 조금 밀어 줌
      const ex = L.d.x * (1 - maxL / dist), ez = L.d.z * (1 - maxL / dist), el = Math.hypot(ex, ez), k = el > 0.2 ? 0.2 / el : 1;
      for (const x of S.bones) { x.wp.x += ex * k; x.wp.z += ez * k; }
      L.d.x -= ex * k; L.d.z -= ez * k; dist = L.d.length();
    } else if (dist > maxL && L.d.y > 0.3 * dist) {   // 머리 위 공: 몸을 띄움(더 뜀). 공이 낮아질수록 덜(끊기지 않게)
      const disc = L.d.y * L.d.y - dist * dist + maxL * maxL;
      lift = Math.min(0.3, disc >= 0 ? L.d.y - Math.sqrt(disc) : L.d.y) * sstep((L.d.y / dist - 0.3) / 0.3);
      for (const x of S.bones) x.wp.y += lift;
      lookLift = lift;
      L.d.y -= lift; dist = L.d.length();
    }
    const k = dist > lu + lf ? Math.min(dist, maxL) / (lu + lf) : 1;
    L.pole.copy(L.sh0).add(L.hd0).multiplyScalar(-0.5).add(L.el0);   // 원래 팔꿈치가 굽은 쪽
    ik(ua.wp, L.want, lu * k, lf * k, L.pole, L.el, L.hd, (lu + lf) * k - 1e-4);
    // 위팔·아래팔 뼈를 새 방향으로 (손 회전은 그대로 = 라켓을 쥔 그대로)
    L.q.setFromUnitVectors(_t.copy(L.el0).sub(L.sh0).normalize(), sv.c.copy(L.el).sub(ua.wp).normalize());
    ua.wq.premultiply(L.q);
    L.q.setFromUnitVectors(_t.copy(L.hd0).sub(L.el0).normalize(), sv.c.copy(L.hd).sub(L.el).normalize());
    fa.wq.premultiply(L.q); tw.wq.premultiply(L.q);
    fa.wp.copy(L.el); tw.wp.copy(L.el).lerp(L.hd, 0.5); hd.wp.copy(L.hd);
    racket.position.add(L.d.copy(L.hd).sub(L.want));   // 손이 닿지 못한 만큼만 (보통 0)
    lookMiss = L.d.length();
  }

  // 매 프레임: 계산된 관절에 뼈를 맞춤 (월드 회전 = 목표 기준틀 × K, K = 휴식 기준틀⁻¹ × 휴식 회전)
  const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _qi = new THREE.Quaternion(), _qf = new THREE.Quaternion(), _qh = new THREE.Quaternion();
  const sv = { a: V(), b: V(), c: V(), hand: V(), fd: V(), ref: V() };
  const twPrev = [null, null], TW_N = [0, 1.36], TW_LIM = 110 * Math.PI / 180;   // twPrev: 아래팔 비틀림 각(rad, 이어지게 푼 값), TW_N: 준비 자세에서 손-아래팔 비틀림(rad)
  let wbLast = 0; const twShown = [null, null], TW_RATE = 1800 * Math.PI / 180;   // twShown: 지난 프레임에 보인(한계·빠르기 제한 뒤) 비틀림
  const rollPrev = V(), _rR = V(), _r0 = V(), _r1 = V(), ROLL_RATE = 2400 * Math.PI / 180; let rollInit = false;   // 라켓 손 굴림 기준(지난 프레임)
  const TW_SPLIT = [0.33, 0.72];   // 손 비틀림 중 아래팔 뼈(팔꿈치 쪽)·비틀림 뼈(아래팔 가운데)가 나눠 가지는 몫
  const armT = V(), _pa = V(), _pb = V(), _pc = V();   // 팔 IK 목표(손 목표를 다듬은 것)
  function setBone(n, pos, dir, ref) {
    const x = skin.by[n]; x.wp.copy(pos);
    basisQuat(x.wq, dir, ref).multiply(x.K);
  }
  function poseSkin(racketDir) {
    const S = skin;
    setBone('hips', P, U, Rh);
    setBone('spine', sv.a.copy(P).addScaledVector(U, 0.10), U, Rm);
    setBone('chest', sv.a.copy(P).addScaledVector(U, 0.26), U, Rt);
    setBone('neck', sv.a.copy(chest).addScaledVector(U, 0.06), U, Rt);
    setBone('head', sv.a.copy(chest).addScaledVector(U, 0.15), U, Rt);
    for (let i = 0; i < 2; i++) {
      const s = SIDES[i];
      sv.a.copy(chest).addScaledVector(U, 0.02).addScaledVector(Rt, i ? 0.03 : -0.03);
      setBone(`shoulder_${s}`, sv.a, sv.b.copy(sh[i]).sub(sv.a), Ft);
      setBone(`upperarm_${s}`, sh[i], sv.b.copy(elbow[i]).sub(sh[i]), armN[i]);
      const fd = sv.fd.copy(wrist[i]).sub(elbow[i]).normalize();
      const hx = S.by[`hand_${s}`];
      if (i) {   // 라켓 손: 손잡이 축 = 라켓 방향, 손 축은 아래팔에 가장 가깝게
        sv.ref.copy(fd).addScaledVector(armN[i], -0.15);
        // 손잡이 축 둘레 손 굴림의 빠르기 제한(초당 ROLL_RATE): 라켓이 아래팔과 거의 나란해지는 순간(타격 앞뒤) 손 기준 방향이
        //   손잡이 축 둘레로 한 프레임에 60~180° 돌아 손이 튀었음(손 회전 튐의 2/3). 라켓 방향·위치는 그대로라 타점에는 영향 없음
        _rR.copy(racketDir).normalize();
        sv.ref.addScaledVector(_rR, -sv.ref.dot(_rR));
        if (sv.ref.lengthSq() > 1e-8) {
          sv.ref.normalize();
          // 라켓이 아래팔과 거의 나란하면(40° 안쪽, 반대 방향 포함) 손잡이 축 둘레 손 굴림은 손목 꺾임에 거의 영향이 없고
          //   아래팔 비틀림만 바꿈 → 비틀림이 준비 자세에 가깝게 되는 굴림을 고름(사람은 이때 손목을 젖혀/꺾어 라켓 방향을 맞춤).
          //   이전: 나란한 라켓(오버헤드 백스윙·팔로스루, 포핸드 팔로스루)에서 굴림이 아래팔 방향만으로 정해져 비틀림이 110° 한계에 붙었음
          const cp = _rR.dot(fd), wp = sstep((Math.abs(cp) - 0.62) / 0.3);
          if (wp > 0) {
            const fx = S.by[`forearm_${s}`], tx = S.by[`forearmtw_${s}`];
            basisQuat(_qf, fd, armN[i]).multiply(fx.K); _q.copy(_qf).multiply(_qi.copy(fx.rq).invert()).invert();
            _r1.crossVectors(_rR, sv.ref);
            const ax = tx.axis, _hv = sv.c;
            const at = psi => {   // 굴림 psi 일 때 [준비 자세 기준 비틀림, 손목 꺾임]
              _r0.copy(sv.ref).multiplyScalar(Math.cos(psi)).addScaledVector(_r1, Math.sin(psi));
              basisQuat(_qh, racketDir, _r0).multiply(hx.K); _q2.copy(_qh).multiply(_qi.copy(hx.rq).invert());
              _qi.copy(_q).multiply(_q2);
              const t = 2 * Math.atan2(_qi.x * ax.x + _qi.y * ax.y + _qi.z * ax.z, _qi.w) - TW_N[i];
              _hv.copy(ax).applyQuaternion(_qi);
              return [Math.atan2(Math.sin(t), Math.cos(t)), Math.acos(clamp(_hv.dot(ax), -1, 1))];
            };
            // 비용: 비틀림이 60° 넘는 만큼 + 손목 꺾임이 (70° 또는 원래 꺾임) 넘는 만큼(더 무겁게) + 굴림 크기 조금
            const TWK = 60 * Math.PI / 180, [e0, b0] = at(0), BK = Math.max(70 * Math.PI / 180, b0);
            if (Math.abs(e0) > TWK) {
              const cost = psi => { const [e, b] = at(psi), oe = Math.max(0, Math.abs(e) - TWK) * wp, ob = Math.max(0, b - BK); return oe * oe + 2 * ob * ob + 0.02 * psi * psi; };
              let best = 0, bc = cost(0);
              for (let k = -12; k <= 12; k++) { const ps = k * Math.PI / 12, c = cost(ps); if (c < bc) { bc = c; best = ps; } }
              for (let st = Math.PI / 24; st > 0.01; st /= 2) for (const ps of [best - st, best + st]) { const c = cost(ps); if (c < bc) { bc = c; best = ps; } }
              _r0.copy(sv.ref).multiplyScalar(Math.cos(best)).addScaledVector(_r1, Math.sin(best)); sv.ref.copy(_r0).normalize();
            }
          }
          if (rollInit && poseDt > 0) {
            _r0.copy(rollPrev).addScaledVector(_rR, -rollPrev.dot(_rR));
            if (_r0.lengthSq() > 0.01) {
              _r0.normalize();
              const ph = Math.atan2(_r1.crossVectors(_r0, sv.ref).dot(_rR), _r0.dot(sv.ref)), lim = ROLL_RATE * poseDt;
              if (Math.abs(ph) > lim) { const a = Math.sign(ph) * lim; _r1.crossVectors(_rR, _r0); sv.ref.copy(_r0).multiplyScalar(Math.cos(a)).addScaledVector(_r1, Math.sin(a)); }
            }
          }
          rollPrev.copy(sv.ref); rollInit = true;
        }
        basisQuat(hx.wq, racketDir, sv.ref).multiply(hx.K);
        _q.copy(hx.wq).multiply(_qi.copy(hx.rq).invert());           // 손의 휴식→현재 회전
        sv.hand.copy(S.rest.gripC).applyQuaternion(_q);
        hx.wp.copy(wrist[i]).addScaledVector(racketDir, GRIP_ON_RACKET).sub(sv.hand);
        // 손 뼈(해부학적 손목)는 팔꿈치에서 아래팔 길이 ±6% 안에: 손이 크게 꺾이면 주먹 중심 기준으로 놓은 손목이 아래팔 선에서 벗어나
        //   아래팔 메시가 최대 40% 늘어나 고무처럼 보였음. 손이 라켓 손잡이에서 몇 cm 벗어나는 쪽을 택함
        sv.c.copy(hx.wp).sub(elbow[i]);
        const fl = sv.c.length(), fr = S.rest.faLen;
        if (fl > 1e-4 && (fl > fr * 1.06 || fl < fr * 0.94)) hx.wp.copy(elbow[i]).addScaledVector(sv.c, clamp(fl, fr * 0.94, fr * 1.06) / fl);
      } else {
        hx.wp.copy(elbow[i]).addScaledVector(fd, FA_REST);
        basisQuat(hx.wq, fd, armN[i]).multiply(hx.K);
      }
      sv.c.copy(hx.wp).sub(elbow[i]);
      setBone(`forearm_${s}`, elbow[i], sv.c, armN[i]);
      // 아래팔 비틀림 절반을 forearmtw 뼈로: 손과 아래팔의 상대 회전에서 아래팔 축 둘레 성분만
      const fx = S.by[`forearm_${s}`], tx = S.by[`forearmtw_${s}`];
      _q.copy(fx.wq).multiply(_qi.copy(fx.rq).invert());               // 아래팔 휴식→현재
      _q2.copy(hx.wq).multiply(_qi.copy(hx.rq).invert());              // 손 휴식→현재
      _qi.copy(_q).invert().multiply(_q2);                             // 휴식 공간에서 손의 상대 회전
      // 비틀림 각을 직전 프레임에 이어지게 풀어서(unwrap) 절반만 줌. 이전: 비틀림이 ±180°를 넘는 순간 최단 경로가 바뀌어
      //   아래팔이 한 프레임에 180° 뒤집혔음 (forearmtw 프레임 간 회전 160~180°)
      const ax = tx.axis, d = _qi.x * ax.x + _qi.y * ax.y + _qi.z * ax.z;
      let th = 2 * Math.atan2(d, _qi.w);
      th = Math.atan2(Math.sin(th), Math.cos(th));
      if (twPrev[i] !== null) th += 2 * Math.PI * Math.round((twPrev[i] - th) / (2 * Math.PI));
      // 계속 감기지 않게: 준비 자세의 비틀림(TW_N) 기준 ±(180°+30°)를 넘을 때만 한 바퀴 되돌림 (이전 판의 ±225° 고정은
      //   한번 걸리면 그 자리에 붙어 아래팔이 112°까지 꼬인 채 남았음)
      // 사람 아래팔은 준비 자세 기준 ±110° 넘게 돌지 않음(엎침·뒤침 한계) → 그 너머는 손을 한계에서 멈춤.
      //   이전: ±210°에서 한 바퀴 되돌려 forearmtw 뼈가 한 프레임에 180° 뒤집힘(오버헤드 스윙마다, 손목 메시가 꼬였다 풀림)
      //   twPrev 는 실제(제한 전) 각을 이어서 기억 — 한계에서 멈춘 손이 다시 움직일 때도 튀지 않음
      if (th - TW_N[i] > 3 * Math.PI) th -= 2 * Math.PI; else if (th - TW_N[i] < -3 * Math.PI) th += 2 * Math.PI;
      // 한 바퀴 감긴 채 한계 밖에 머무르지 않게: 한 바퀴 되돌린 값이 한계를 20° 넘게 덜 벗어나면 그쪽으로.
      //   이전: 스윙 뒤 손이 한 바퀴 감긴 상태(-282° = 준비 자세 78° - 360°)가 남아, 받기·준비 자세에서도 비틀림이 한계(-32°)에
      //   붙은 채 몇 초씩 손이 라켓에서 110° 돌아가 손목 메시가 찢어져 보였음(두 선수 모두)
      {
        const over = v => Math.max(0, Math.abs(v - TW_N[i]) - TW_LIM), o0 = over(th);
        if (o0 > 0) for (const d of [-2 * Math.PI, 2 * Math.PI]) if (over(th + d) < o0 - 0.35) { th += d; break; }
      }
      twPrev[i] = th;
      if (i) wbLast = Math.acos(clamp(sv.b.copy(ax).applyQuaternion(_qi).dot(ax), -1, 1));   // 손목 꺾임(측정용)
      let thc = clamp(th, TW_N[i] - TW_LIM, TW_N[i] + TW_LIM);
      // 보이는 비틀림의 빠르기 제한(초당 1800°): 위처럼 한 바퀴 되돌리거나 손 목표가 한 프레임에 크게 바뀌어도 손목이 한 프레임에 뒤집히지 않음
      if (twShown[i] !== null && poseDt > 0) thc = twShown[i] + clamp(thc - twShown[i], -TW_RATE * poseDt, TW_RATE * poseDt);
      twShown[i] = thc;
      if (thc !== th) {   // 손 회전에서 넘친 비틀림만큼 아래팔 축 둘레로 되돌림
        _qi.multiply(_q2.setFromAxisAngle(ax, thc - th));
        hx.wq.copy(_q).multiply(_qi).multiply(hx.rq);
        th = thc;
      }
      // 비틀림을 아래팔 전체에 나눠 줌: 팔꿈치 쪽(아래팔 뼈) TW_SPLIT[0], 가운데(비틀림 뼈) TW_SPLIT[1], 나머지는 손목.
      //   이전: 비틀림 뼈에 절반만 줘 손목 한 곳이 최대 94° 비틀려(사진 선수 손목 살이 꼬여 찢어진 듯 보임) — 사람도 노뼈가
      //   팔꿈치부터 손목까지 돌며 살이 아래팔 전체에서 나눠 꼬임
      _q2.setFromAxisAngle(ax, th * TW_SPLIT[0]);
      fx.wq.copy(_q).multiply(_q2).multiply(fx.rq);
      _q2.setFromAxisAngle(ax, th * TW_SPLIT[1]);
      tx.wq.copy(_q).multiply(_q2).multiply(tx.rq);
      tx.wp.copy(elbow[i]).addScaledVector(sv.c, 0.5);
      // 다리
      setBone(`thigh_${s}`, hipJ[i], sv.b.copy(knee[i]).sub(hipJ[i]), legN[i]);
      setBone(`shin_${s}`, knee[i], sv.b.copy(ankle[i]).sub(knee[i]), legN[i]);
      // 발: 평소엔 바닥과 평행(발끝 방향), 정강이가 눕으면(다이빙) 발등을 펴서 정강이 방향으로
      sv.b.copy(ankle[i]).sub(knee[i]).normalize();
      const lieW = sstep((sv.b.y + 0.55) / 0.35);
      sv.c.copy(sv.b).setY(0).normalize().setY(-0.35);                 // 누운 발: 정강이 방향 + 발끝이 바닥으로
      if (useLegPole) { sv.fd.copy(toeDir[i]).lerp(sv.c.normalize(), lieW).normalize(); sv.ref.copy(UP).lerp(legN[i], lieW); }
      else {   // 선 채로 정강이가 누우면(깊은 런지·무릎 굽힌 뒷다리): 발끝 방향은 그대로 두고 뒤꿈치를 들어 발끝을 바닥으로.
        //   이전: 다이빙처럼 발끝을 정강이 방향(뒤쪽)으로 돌려, 정강이가 눕기 시작하는 순간 발이 바닥에서 한두 프레임에 180° 돎
        const p0 = Math.asin(clamp(toeDir[i].y, -1, 1)) - 0.7 * lieW, hh = Math.hypot(toeDir[i].x, toeDir[i].z) || 1;
        sv.fd.set(toeDir[i].x / hh * Math.cos(p0), Math.sin(p0), toeDir[i].z / hh * Math.cos(p0)); sv.ref.copy(UP);
      }
      setBone(`foot_${s}`, ankle[i], sv.fd, sv.ref);
    }
    if (lookS !== 1) scaleSkin();
    // 월드 → 부모 기준 로컬 (키 크기: 뿌리 뼈만 lookS 배, 나머지 뼈 자리는 부모 크기만큼 나눔)
    for (const x of S.bones) {
      if (x.n === 'hips') { _qi.copy(S.rootWQ).invert(); x.b.position.copy(x.wp).sub(S.rootWP).applyQuaternion(_qi); x.b.scale.setScalar(lookS); }
      else { const px = S.by[x.p.name]; _qi.copy(px.wq).invert(); x.b.position.copy(x.wp).sub(px.wp).applyQuaternion(_qi); if (lookS !== 1) x.b.position.divideScalar(lookS); }
      x.b.quaternion.copy(_qi).multiply(x.wq);
    }
  }

  // u 시점의 스윙 키프레임 보간
  function swingPose(kind, u, hit, base, outH, outL, outD) {
    const K = (kind === 'serve' && hit && hit.serveR && SW.serveR) || SW[kind] || SW.drive;
    const frames = [K[0], K[1], K[2], K[3], READY];
    const KT = KT_KIND[kind] || KT_ALL;
    let i = 0;
    if (u <= KT[0]) i = -1; else while (i < KT.length - 2 && u > KT[i + 1]) i++;
    const pick = (fr, which, out) => {
      if (which === 'h' && fr.h === null) {      // 타격 순간: 라켓 헤드가 셔틀에 닿도록
        dirWorld(tmp2, fr.d);
        // 허리 아래 공을 옆에서 받을 때(스매시 수비)는 라켓 헤드가 손보다 아래: 손목이 셔틀 쪽으로 더 나가 팔이 펴짐
        //   (영상 수비·측면 런지 손목-골반 수평거리 = 다리 길이의 0.80~0.87배, 이전 게임 0.41~0.52배)
        if (hit && (kind === 'drive' || kind === 'back') && hit.y < 1.15) { tmp2.y -= 1.1 * clamp((1.15 - hit.y) / 0.35, 0, 1); tmp2.normalize(); }
        if (hit) return out.copy(hit).addScaledVector(tmp2, -HEAD_OFF);
        return toWorld(out, [0.45, 1.35, 0.4], base);
      }
      if (which === 'd') {
        dirWorld(out, fr.d);
        if (fr.h === null && hit && (kind === 'drive' || kind === 'back') && hit.y < 1.15) { out.y -= 1.1 * clamp((1.15 - hit.y) / 0.35, 0, 1); out.normalize(); }
        return out;
      }
      toWorld(out, fr[which], base);
      // 낮은 백핸드(네트·수비 런지)는 백스윙을 낮고 작게: 영상 네트·리프트·수비 타격 -0.2~-0.1초 라켓 손목은 어깨보다 몸통 길이의
      //   0.5~1.0배 아래, 팔꿈치도 어깨 아래(0.2~0.6배). 이전: 타점 높이와 상관없이 손이 얼굴 높이(1.35m)·팔꿈치는 머리 옆까지 올라가
      //   위팔이 어깨에 대해 150° 넘게 꼬였음
      if (which === 'h' && kind === 'back' && hit && (fr === K[0] || fr === K[1])) { const lw = clamp((1.5 - hit.y) / 0.6, 0, 1); out.y -= 0.25 * lw; out.addScaledVector(f, 0.15 * lw); }   // 내린 만큼 몸통 앞으로(팔이 몸통을 뚫지 않게)
      // 머리 위 백핸드(m1): 백스윙 손을 왼어깨 높이로 들고(팔꿈치는 위·셔틀 쪽) 그 자리에서 위로 채 올림. 이전: 손이 가슴 높이(1.3m)에
      //   있다가 머리 위 타점으로 올라가며 아래팔이 가슴 앞을 가로질러 지나감(머리 위 백핸드 235개 중 227개, 스윙마다 약 8프레임 팔이 몸통 안)
      if (which === 'h' && kind === 'back' && hit && (fr === K[0] || fr === K[1])) { const hw = clamp((hit.y - BH_HI[0]) / BH_HI[1], 0, 1); if (hw > 0) { const q = fr === K[1] ? BH_K1 : BH_K0; toWorld(_bhW, q, base); out.lerp(_bhW, hw); } }
      if (which === 'l' && kind === 'back' && hit) { const k = K.indexOf(fr), hw = k < 0 ? 0 : clamp((hit.y - BH_LH[0]) / BH_LH[1], 0, 1) * BH_L[k][3]; if (hw > 0) { toWorld(_bhW, BH_L[k], base); out.lerp(_bhW, hw); } }
      return out;
    };
    const A = i < 0 ? READY : frames[i], B = i < 0 ? K[0] : frames[i + 1];
    // 타격 직전 구간은 점점 빨라지고(x²), 타격 직후 구간은 가장 빠르게 시작해 느려짐: 영상에서 라켓은 타격 0.1초 뒤 이미 어깨 아래
    //   (이전: 양 끝이 느린 보간이라 타격 0.1초 뒤에도 팔이 머리 위에 곧게 서 있었음)
    const x = i < 0 ? 0 : clamp((u - KT[i]) / (KT[i + 1] - KT[i]), 0, 1);
    const s = i < 0 ? sstep((u - KT[0] + 0.35) / 0.35) : i === 1 ? x * x : i === 2 ? 1 - (1 - x) ** 2.4 : sstep(x);
    const a1 = V(), b1 = V();
    pick(A, 'h', a1); pick(B, 'h', b1); outH.lerpVectors(a1, b1, s);
    pick(A, 'l', a1); pick(B, 'l', b1); outL.lerpVectors(a1, b1, kind === 'over' && i === 2 ? x * x * x : s);   // 영상 오버헤드: 왼손은 타격 0.2초 뒤까지 어깨 높이, 0.4초에 내려옴
    pick(A, 'd', a1); pick(B, 'd', b1); outD.lerpVectors(a1, b1, s).normalize();
    // 팔꿈치 방향(e, 몸통 기준 앞·위·오른쪽): 있는 키프레임 쪽으로 기본 방향(아래·뒤·바깥)에서 섞음
    const eA = A.e || B.e, eB = B.e || A.e;
    elbW = eA ? lerp(A.e ? 1 : 0, B.e ? 1 : 0, s) : 0;
    if (eA) elbE.set(lerp(eA[0], eB[0], s), lerp(eA[1], eB[1], s), lerp(eA[2], eB[2], s));
    if (kind === 'back' && hit && eA) { const hw = clamp((hit.y - BH_HI[0]) / BH_HI[1], 0, 1) * (A === K[1] ? 1 - s : B === K[1] ? s : 0); if (hw > 0) elbE.lerp(_bhE, hw); }   // 머리 위 백핸드 백스윙: 팔꿈치를 위로
    return lerp(A.tw, B.tw, s);
  }

  // 옆 이동(사이드 스텝, chassé): 넓은 기본 자세 → 진행 방향 발이 먼저 벌리고 → 뒷발이 따라붙음.
  // 두 발은 교대로만 딛고 절대 교차하지 않으며, 발은 낮게 끌듯이 옮김.
  // faLead: 오른발(라켓 쪽)이 앞(+)/뒤(-)로 나가 있는 정도. 영상: 네트 앞에서 오른발이 0.55–0.67m 앞,
  //   뒤로 갈 땐 오른발이 뒤(최대 0.9m), 가운데에선 약 0.25m 앞. 앞뒤로 움직인 방향을 천천히(약 0.6초) 기억.
  let faLead = 0.45;
  let hitYaw = 0;   // 타점 쪽으로 몸을 돌린 각(rad, + = 라켓 쪽), 부드럽게 따라감
  // 점프 스매시 가위차기(scissor kick): 영상 뒤코트 오버헤드 — 오른발을 뒤에 두고 뛰어, 공중에서 다리를 바꿔
  //   왼발이 먼저 뒤쪽(약 1.3m 뒤)에 착지하고 오른발은 앞에 내림(착지 직후 오른발이 1.0–1.4m 앞). jumpT: 공중 시간(초).
  let jumpT = 0;
  // 크로스오버 스텝: 영상(가까운 선수 30fps) 발 교차 29회 중 19회가 백핸드 쪽 뒤 코너로(뒤·왼쪽) 빠르게 갈 때
  //   (몸 속도 중앙값 3.5m/s), 교차 깊이 약 0.4m, 교차 유지 약 0.2초, 그 걸음 길이 약 1.3m. 짧거나 느린 옆 이동은 chassé.
  //   크로스오버 중엔 몸이 진행 방향으로 돌아 뛰듯 발을 번갈아 내딛고(발이 서로 앞질러 교차), 끝나면 다음 걸음에 풀림.
  const lungeFix = V(), lungeHit = V(); let lungeHeld = false;
  let diveTc = null;   // 다이빙 받아 내기: 다이빙 시간표에서 치는 순간(초)
  const lungeSm = V(), lungeDirSm = V(1, 0, 0); let lungeSmOn = false, lungeLatSm = 0;   // 골반이 따라가는(연속인) 런지 목표
  // lungeFix: 한 번 디딘 런지 앞발 자리(몸이 더 움직여도 발은 끌려가지 않게)
  let crossSm = 0, crossSg = 1, swingSoon = false;   // 크로스오버 때 골반·상체를 가는 쪽으로 여는 정도(부드럽게)와 방향
  let crossW = 0, lastFoot = -1, overSw = false, remD = Infinity;   // remD: 멈출 자리까지 남은 거리(m)   // lastFoot: 마지막으로 내디딘 발 (크로스오버는 엄격히 번갈아)
  const crossRd = V(), homes = [V(), V()], homeD = [0, 0];
  //   발 바꾸기는 공중 후반(점프 시간 50%→95%)에 빠르게: 영상은 착지 0.1초 전까지 오른발 1.0m 뒤 → 착지 때 1.2m 앞.
  const SCISSOR = { R: [-0.5, 0.55], L: [0.5, -0.65], T: 0.55 };
  // 런지 한 걸음 시간: 멀수록 길게 (영상 런지 앞발 0.8~1.1m를 약 0.25~0.3초). 이전: 거리와 상관없이 0.17초 → 1.5m를 디디면 발목 12m/s 넘음
  // 사이드 스텝(chassé) 빠르기: 영상 걸음 간격 0.20~0.23초, 옆 이동 평균 1.5·최대 2.7m/s. 이전: 걸음 시간이 빠를수록 길어지고
  //   (2.2m/s에서 0.36초) 두 발이 엄격히 번갈아 한 바퀴 0.72초 → 몸이 1.6m 가는 동안 발은 0.8m씩만 따라와 두 발이 모두 몸 뒤로
  //   처지고 뒷다리가 옆으로 수평으로 들렸음. dur: [기본, 옆 속도당 줄임, 최소, 최대], vel: 목표를 속도×만큼 앞,
  //   lead: 걸음 시간×만큼 더 앞(걸음 동안 몸이 가는 거리), ov: 앞 발이 이만큼 내려오면 뒷발 출발(chassé 의 짧은 공중), far: 처진 발 거리(m)
  let legLean = 0, inited2 = false, hipFix = 0; const LEG_LEAN = [0.35, 0.15];   // [골반 옆 벗어남(m)당 상체 옆 기울임, 최대(≈8.5°)]
  // r7 (사용자: "옆으로 갈 때 다리 한쪽이 끌려감, 배드민턴 스텝을 찾아봐"): 사이드 스텝(chassé)은 앞발이 옆으로 나가고 뒷발이 밀어
  //   앞발 옆으로 모으며(두 발이 교차하지 않음) 짧게 두 발이 다 뜨는 '스킵' 리듬. 이전: 뒷발이 앞발이 75% 내려올 때까지 바닥에 남아
  //   몸이 지나가는 동안 몸 뒤로 처졌고, 발을 겨우 0.045m 들어 바닥을 끄는 것처럼 보였음 → ov 0.75 → 0.6(뒷발이 더 일찍 밀고 모음),
  //   lift: [앞발, 모으는 발] 드는 높이(m)
  const SHUF = { dur: [0.25, 0.025, 0.17, 0.24], vel: 0.12, lead: 0.8, ov: 0.6, far: 0.7, lift: [0.085, 0.065] };
  const lungeStepDur = d => clamp(0.11 + 0.15 * d, 0.17, 0.32);
  // 타격 때 발 디딤: swU = 이번 프레임 스윙 시각(u, 서브 빼고). 타격 0.25초 전부터 옮기던 발은 타격 0.02초 전까지 내려오게 걸음을 당기고,
  //   타격 0.1초 전~0.04초 뒤에는 (멀리 처진 발이 아니면) 새 걸음을 시작하지 않음. 이전: 점프가 아닌 타구의 8.5%가 두 발 모두 뜬 채,
  //   68%가 한 발이 뜬 채 쳤고 런지 타구 104개는 런지 발이 아직 공중(실제 선수는 런지 발이 닿는 순간 또는 그 전에 침)
  let swU = null;
  function stepFeet(dt, speed, lungeFoot, lungeTarget, airborne) {
    const latV = vel.dot(r), fwdV = vel.dot(f);
    const wantShuf = !lungeTarget && !airborne && Math.abs(latV) > 0.5 && Math.abs(latV) > 1.1 * Math.abs(fwdV) ? 1 : 0;
    shufW += (wantShuf - shufW) * (1 - Math.exp(-dt * 10));
    if (jumpT > 0.3) faLead = 0.3;   // 가위차기 착지 뒤: 앞에 내린 오른발을 0.4초 안에 다시 끌어옴 (영상 착지 +0.4초 앞뒤 간격 0–0.3m)
    else if (Math.abs(fwdV) > 1) faLead += (Math.sign(fwdV) - faLead) * (1 - Math.exp(-dt * 3));
    else faLead += (0.45 - faLead) * (1 - Math.exp(-dt * 0.5));
    // 오버헤드 스윙 중엔 옆으로 선 자세: 오른발 뒤 (영상 오버헤드 스탠스 폭 ÷ 다리 길이 0.95, 이전 게임 0.65)
    const fa = stance ? 0 : overSw && !airborne ? -0.4 : faLead * 0.42 * (1 - lungeAmt);
    const lead = latV > 0 ? 1 : 0, sg = latV > 0 ? 1 : -1;
    // rv: 멈출 자리까지 0.9m 안이면 새 크로스오버 걸음을 떼지 않음 — 이전: 멈추기 직전 건넌 발로 서서 두 다리가 X자로 꼬인 채 0.3초 섰다가 풂
    if (lungeTarget || airborne || stance || swingSoon || speed < 1.2 || fwdV > -0.3 || latV > -0.25 || remD < 0.9) crossW = 0;
    else if (speed > 1.6 && fwdV < -0.5 && latV < -0.5) crossW = 1;
    if (crossW) crossRd.set(-vel.z, 0, vel.x).normalize();   // 진행 방향의 오른쪽
    crossSm += (crossW - crossSm) * (1 - Math.exp(-dt * 8)); crossSg = latV < 0 ? 1 : -1;
    const crossedNow = feet[1].p.dot(r) - feet[0].p.dot(r) < 0.05;   // 오른발이 왼발보다 왼쪽(교차 상태)
    // 서브·리시브 자세에서는 속도만큼 발을 앞서 딛지 않음 (발이 정확히 자기 자리에 서서 선을 밟지 않게)
    const velLead = stance === 'serve' || stance === 'receive' ? 0 : 1;
    // 두 발의 목표 자리를 먼저 구함 (어느 발이 먼저 디딜지 고르는 데 씀)
    for (let i = 0; i < 2; i++) {
      const fwd = stance === 'receive' ? (i ? -0.32 : 0.3) : stance === 'serve' ? (i ? 0.22 : -0.2) : (i ? 0.06 : -0.04);
      // 기다리는 자세 폭: 영상 준비 자세 두 발 폭 ÷ 다리 길이 0.85 (이전 게임 0.38) → 기본 반폭 0.17 → 0.26 (서브·리시브 자세는 그대로)
      const hw = ((stance ? 0.17 : 0.26) + 0.17 * splitW + 0.1 * shufW) * (1 - (overSw ? 0.2 : 0.35 * Math.abs(faLead)) * (stance ? 0 : 1));   // 이동 중엔 스탠스를 넓게, 앞뒤로 벌리면 좌우는 좁게
      const fo = fwd + (i ? fa : -fa);
      const home = homes[i].copy(G).addScaledVector(r, i ? hw : -hw).addScaledVector(f, fo).addScaledVector(vel, 0.13 * velLead);
      if (shufW > 0.5) {   // 앞발은 진행 방향으로 크게, 뒷발은 몸 쪽으로 모음
        home.copy(G).addScaledVector(f, fo * 0.5).addScaledVector(vel, SHUF.vel)
          .addScaledVector(r, i === lead ? sg * (hw + 0.06) : sg * hw * 0.05);   // 뒷발은 몸 중심 너머까지 붙임 (영상: 두 발이 거의 닿을 만큼 모음)
      }
      if (crossW) home.copy(G).addScaledVector(vel, 0.15).addScaledVector(crossRd, i ? 0.1 : -0.1);   // 크로스오버: 진행선 양옆으로 번갈아 (거의 한 줄로 뛰듯). 0.06 → 0.1: 무릎이 서로 붙는 안짱다리처럼 보였음
      if (i === lungeFoot && lungeTarget) home.copy(lungeTarget);
      else if (lungeTarget) {   // 뒷발: 제자리에 두되 런지가 길면 뒤에서 끌려옴 (뒷다리는 곧게)
        tmp2.copy(lungeTarget).sub(G).setY(0); const L = tmp2.length();
        if (L > 1e-3) home.addScaledVector(tmp2, Math.max(0, L - 1.17) / L);
      }
      home.y = 0;
      homeD[i] = Math.hypot(feet[i].p.x - home.x, feet[i].p.z - home.z);
    }
    // 두 발이 다 디뎌 있고 둘 다 옮겨야 하면, 목표에서 훨씬(0.25m 넘게) 먼 발이 먼저 (런지에서 돌아올 때 뻗었던 발부터 거둠).
    //   이전: 늘 왼발부터 → 백핸드 쪽 런지(오른발이 왼발 너머로 나감) 뒤 왼발이 먼저 떠서, 발 교차 금지 규칙에 밀려 몸이 가는
    //   반대쪽으로 1m 넘게 디디고 다리가 옆으로 수평으로 들려 "다리가 날아오는" 모양이 됨
    const first = feet[0].t >= 1 && feet[1].t >= 1 && homeD[1] > homeD[0] + 0.25 ? 1 : 0;
    for (let n = 0; n < 2; n++) {
      const i = n ? 1 - first : first;
      const ft = feet[i], other = feet[1 - i];
      const home = tmp.copy(homes[i]);
      if (airborne) {   // 점프 중: 몸을 따라감 (점프 스매시면 가위차기로 앞뒤 발을 바꿈)
        if (jumpT > 0) {
          const sc = sstep((jumpT / SCISSOR.T - 0.5) / 0.45), S = i ? SCISSOR.R : SCISSOR.L;
          home.copy(G).addScaledVector(r, i ? 0.17 : -0.17).addScaledVector(f, lerp(S[0], S[1], sc)).addScaledVector(vel, 0.1);
        }
        // rv: 공중 발 속도도 제한(초당 몸 속도+4m, 최소 FOOT_VMAX): 스플릿 스텝(0.1초 0.07m 뜀) 첫 프레임에 발이 0.35m(초속 20m) 건너뛰었음
        tmp2.copy(home).sub(ft.p).setY(0).multiplyScalar(1 - Math.exp(-dt * 20));
        { const l = tmp2.length(), mx = Math.max(FOOT_VMAX, speed + 4) * dt; if (l > mx) tmp2.multiplyScalar(mx / l); }
        ft.p.add(tmp2); ft.t = 1; ft.slideT = 0; continue;
      }
      if (ft.t < 1) {   // 발을 옮기는 중
        let adv = dt / ft.dur;
        if (swU !== null && swU < -0.02 && swU > -0.25) {   // 타격 전에 내려옴
          // m4: 단, 발 속도는 초당 FOOT_VMAX(m)까지: 타격 0.04초 전에 시작한 런지 걸음이 한두 프레임에 끝나 발이 1.3m 순간이동하던 것
          const sl = Math.hypot(ft.to.x - ft.from.x, ft.to.z - ft.from.z);
          adv = Math.max(adv, Math.min((1 - ft.t) * dt / Math.max(dt, -swU - 0.02), FOOT_VMAX * dt / Math.max(sl, 1e-3) / 1.5));   // sstep 최대 기울기 1.5
        }
        ft.t = Math.min(1, ft.t + adv);
        // 런지 발 목표가 걸음 중간에 바뀌면 따라가되, 걸음 끝 무렵엔 거의 못 바꿈 (발이 다 내려온 뒤라 목표를 옮기면 발이 그만큼
        //   한 프레임에 미끄러짐 — 이전: 매 프레임 30%씩, 런지 시작 순간 발목 0.4m/프레임). 남은 차이는 다음 걸음이 메움
        // 런지가 시작됐는데 런지 발이 아직 걸음 앞부분(t<0.6)이고 그 걸음이 런지 자리에서 0.35m 넘게 먼 곳(방향을 바꾸기 전 달리던 쪽)으로
        //   가고 있으면, 지금 발 자리·높이에서 런지 자리로 걸음을 다시 잡음. 이전: 걸음 끝 무렵 조금씩만 고쳐 발이 런지 자리에서 1~1.5m 떨어진
        //   곳에 내려앉고 골반이 그 발을 따라가, 몸이 셔틀 반대쪽에 선 채 라켓 헤드가 셔틀에서 1m 넘게 떨어져 침 (노란 선수 백핸드)
        if (i === lungeFoot && lungeTarget && ft.t < 0.6 && tmp2.copy(home).sub(ft.to).setY(0).length() > 0.35) {
          const t2 = Math.min(ft.t, 0.45), s2 = sstep(t2), d2 = Math.hypot(home.x - ft.p.x, home.z - ft.p.z);
          if (ft.cross) ft.p.addScaledVector(ft.bulge, Math.sin(Math.PI * ft.t));
          ft.cross = false; ft.to.copy(home); ft.to.y = 0;
          ft.from.copy(ft.p).addScaledVector(ft.to, -s2).multiplyScalar(1 / (1 - s2)); ft.from.y = 0;
          ft.t = t2; ft.dur = Math.max(ft.dur, lungeStepDur(d2 / (1 - s2)));
        }
        if (i === lungeFoot && lungeTarget) { tmp2.copy(home).sub(ft.to).setY(0); const dl = tmp2.length(), mx = dt * 8 * (1 - ft.t); if (dl > 1e-6) ft.to.addScaledVector(tmp2, Math.min(0.3 * dl, mx) / dl); }
        ft.p.lerpVectors(ft.from, ft.to, sstep(ft.t));
        if (ft.cross) ft.p.addScaledVector(ft.bulge, Math.sin(Math.PI * ft.t));   // 교차하는 발은 다른 발 옆으로 비켜 지나감
        // 빠르게 딛으면 미끄러짐: 네트 쪽으로 달려 들어가며 멈출 때만(앞발 뒤꿈치 미끄러짐). 뒤·옆으로 갈 때 디딘 발이 0.1m 안팎
        //   천천히 밀려가던 것은 발 미끄러짐(스케이트)처럼 보여 뺌 (이전: 2.6m/s 넘는 모든 걸음, 속도×0.55로 0.32초)
        if (ft.t >= 1 && fwdV > 2.6) { ft.slide.copy(vel).multiplyScalar(0.4); ft.slideT = 0.25; ft.lastSkid.copy(ft.p); }
        continue;
      }
      if (ft.slideT > 0) {   // 미끄러지는 중: 바닥 자국
        ft.slideT -= dt; ft.p.addScaledVector(ft.slide, dt); ft.slide.multiplyScalar(Math.exp(-dt * 7));
        if (ft.p.distanceTo(ft.lastSkid) > 0.05) { skids.add(ft.p.x, ft.p.z, Math.atan2(-ft.slide.z, ft.slide.x)); ft.lastSkid.copy(ft.p); }
      }
      const isLunge = i === lungeFoot && lungeTarget, shuf = shufW > 0.5 && !isLunge;
      // 걸음 시작 거리: 빠를수록 크게 (영상: 1–3m/s에서 걸음 간격 0.2초, 게임 이전 0.167초로 너무 잦음)
      // 크로스오버가 끝났는데 발이 교차돼 있으면 바로 다음 걸음으로 풂 (서 있거나 칠 때 교차 금지)
      const dist = ft.p.distanceTo(home), thr = isLunge ? 0.15 : shuf ? 0.1 : !crossW && crossedNow ? 0 : Math.min(0.26 + speed * 0.05, 0.14 + speed * 0.12);   // 거의 멈췄을 땐 작은 발 고쳐 딛기도 함
      // 사이드 스텝은 엄격히 교대(다른 발이 완전히 디딘 뒤), 보통 걸음은 약간 겹쳐도 됨
      // 크로스오버는 건넌 발이 디딘 뒤에 다른 발이 출발 (영상: 교차한 채 약 0.2초 디딤)
      // 한 발만 계속 내딛고 다른 발은 제자리에 남아 몸에서 1.5~2m 뒤처지던 문제(골반이 바닥까지 주저앉음) 방지:
      //   다른 발이 몸에서 0.7m 넘게 처져 있으면 같은 발을 연달아 딛지 않고, 처진 발은 미끄럼·착지를 기다리지 않고 바로 따라옴
      const otherLag = other.t >= 1 && lastFoot === i && Math.hypot(other.p.x - G.x, other.p.z - G.z) > 0.7;
      const otherOk = crossW ? (other.t >= 1 || (other.t > 0.45 && dist > 0.9)) && lastFoot !== i
        : shuf ? other.t >= SHUF.ov && (other.slideT <= 0.15 || dist > 0.7) : (other.t >= 1 || other.t > 0.7 || dist > 0.8);
      // 달릴 때(1.5m/s 이상): 디딘 발이 몸 뒤 0.45m를 넘으면 다른 발이 아직 공중이어도 떼어 냄 (두 발이 함께 뜨는 달리기 — 영상 걸음 시간 0.4초·초당 4걸음)
      const behind = speed > 1.5 && !isLunge && !shuf ? -((ft.p.x - G.x) * vel.x + (ft.p.z - G.z) * vel.z) / speed : 0;
      // 디딘 발이 몸에서 너무 멀면(0.7m 넘게, 다리가 50° 넘게 눕음) 다른 발을 기다리지 않고 바로 따라옴. 이전: 교대 규칙 때문에
      //   빠른 옆·뒤 이동에서 처진 발이 몸에서 0.9m까지 떨어져, 닿지 않는 다리가 곧게 펴진 채 옆으로 수평으로 들려 끌려옴
      const far = !isLunge && !stance && dist > 0.4 && Math.hypot(ft.p.x - G.x, ft.p.z - G.z) > SHUF.far;
      const hitHold = swU !== null && swU > (lungeTarget && !isLunge ? -0.05 : -0.1) && swU < 0.04 && !far && dist < 0.6;   // 런지 뒷발은 더 늦게까지 따라 디딤(묶어 두면 바닥에 끌림)   // 타격 직전·직후엔 새 걸음 안 뗌
      if (dist > thr && (otherOk || behind > 0.45 || far) && !(otherLag && !isLunge) && !hitHold) {
        // 한 걸음 시간: 영상은 빠를수록 길게 딛는다 (걸음 시간 0.5m/s 0.17초 → 1.5 0.27 → 2.5 0.37 → 3.5 0.40초,
        //   이전 게임은 속도와 상관없이 약 0.23초). 옆 스텝도 0.3초 안팎.
        ft.dur = isLunge ? lungeStepDur(dist) : shuf ? clamp(SHUF.dur[0] - Math.abs(latV) * SHUF.dur[1], SHUF.dur[2], SHUF.dur[3]) : clamp(0.1 + speed * 0.11, 0.17, 0.45);
        // 발은 걸음이 끝날 때 몸보다 조금 앞에 닿아야 함: 걸음 시간의 0.85배만큼 앞 (이전 0.5배 → 달릴 때 두 발이 몸 뒤 0.9~1.4m에 끌려
        //   골반이 바닥(0.64m)까지 주저앉음: 전체 프레임의 33%). 곧 멈출 거면 멈출 자리 0.25m 너머까지만.
        const leadT = (shuf ? ft.dur * SHUF.lead : Math.max(0.1, ft.dur * 0.85)) * velLead, leadMax = Math.max(0, remD + 0.25 - speed * 0.13);
        ft.from.copy(ft.p); ft.to.copy(home).addScaledVector(vel, speed * leadT > leadMax ? leadMax / Math.max(speed, 1e-3) : leadT); ft.to.y = 0;
        ft.cross = !!crossW && !isLunge;
        if (ft.cross) {   // 크로스오버: 오른발이 왼발 너머(왼쪽)로 건너 딛고(깊이 최대 0.45m, 영상 중앙값 0.4m), 왼발은 다시 그 너머로 나가 풂
          if (i) ft.to.addScaledVector(r, -0.4);
          const side = i ? 1 : -1, gap = (ft.to.dot(r) - other.p.dot(r)) * side;
          if (gap < (i ? -0.45 : 0.15)) ft.to.addScaledVector(r, side * ((i ? -0.45 : 0.15) - gap));
          ft.bulge.copy(crossRd).multiplyScalar(i ? 0.08 : -0.08);
        } else if (!isLunge) {   // 발이 서로 교차하지 않게: 오른발(i=1)은 항상 왼발보다 r 쪽
          // 영상 사이드 스텝: 뒷발이 붙을 때 두 발 중심 좌우 간격 하위 10% 0.05m(신발이 거의 닿음) → 최소 간격 0.12m
          // 달릴 때(1.2m/s 넘게, 사이드 스텝 아님)는 다른 발의 지금 자리가 아니라 발이 닿을 때의 몸 중심선 기준(제 쪽으로 0.08m):
          //   다른 발도 곧 앞으로 나가므로. 이전: 대각선 뒤로 달릴 때 진행 쪽으로 앞서 디뎌야 할 발이 아직 뒤에 남은 다른 발 바깥으로
          //   밀려, 한쪽 발이 몸 옆 0.8m에 계속 남아 다리가 옆으로 뻗은 채 끌려옴(1120프레임 "하체가 날아옴")
          const run = !shuf && speed > 1.2, side = i ? 1 : -1;
          const ref = run ? tmp2.copy(G).addScaledVector(vel, leadT).dot(r) : other.p.dot(r);
          const gap = (ft.to.dot(r) - ref) * side, minGap = run ? 0.08 : shuf ? 0.12 : 0.2;
          // 밀어내는 양은 0.2m까지만: 다른 발이 런지 등으로 멀리 건너가 있으면 그 발이 다음 걸음에 풂.
          //   이전: 끝없이 밀어 몸이 가는 반대쪽으로 1m 넘게 디뎌 다리가 옆으로 수평으로 뻗었음
          if (gap < minGap) ft.to.addScaledVector(r, side * Math.min(minGap - gap, 0.2));
          // m4: 달릴 때도 다른 발이 디딜(또는 디딘) 자리를 넘어 교차해 딛지는 않음: 서브 뒤 대각선 뒤로 물러날 때 두 발이 거의 같이 떠
          //   서로 엇갈린 자리(오른발이 왼발보다 0.1m 왼쪽)에 내려앉아, 멈춘 채 다리를 꼰 자세로 0.3초 넘게 서 있었음
          if (run) { const og = (ft.to.dot(r) - (other.t < 1 ? other.to : other.p).dot(r)) * side; if (og < 0.06) ft.to.addScaledVector(r, side * Math.min(0.06 - og, 0.2)); }
        }
        if (!isLunge) {   // rv: 두 발이 같은 자리에 내려앉지 않게(발 중심 간격 FOOT_MIN 이상). 서브 뒤 대각선 뒤로 물러나는 크로스오버에서 건넌 오른발이
          //   왼발이 디딜 자리와 같은 곳(간격 0.01m)에 내려 0.2초 동안 두 신발이 겹쳐 한 발처럼 보였음 → 이 발의 쪽(크로스오버면 건너는 쪽)으로 비켜 딛음
          const oT = other.t < 1 ? other.to : other.p, ddx = ft.to.x - oT.x, ddz = ft.to.z - oT.z, dd = Math.hypot(ddx, ddz);
          const fm = shuf ? 0.13 : FOOT_MIN;
          if (dd < fm) {
            const sd = (i ? 1 : -1) * (ft.cross ? -1 : 1);
            if (dd > 0.03) tmp2.set(ddx / dd, 0, ddz / dd); else tmp2.copy(r).multiplyScalar(sd);
            ft.to.addScaledVector(tmp2, fm - dd);
          }
        }
        ft.t = 0; ft.slideT = 0; ft.shuf = shuf ? (i === lead ? 1 : 2) : 0; lastFoot = i;
      }
    }
  }

  // ---- 걷기: 점수가 난 뒤 서브 자리로 돌아갈 때 (inp.walk). 랠리 중 움직임(stepFeet)과는 완전히 따로.
  //   몸을 가는 쪽으로 돌리고(먼 거리만), 발을 번갈아 뒤꿈치부터 딛고, 팔은 다리와 반대로 흔들고, 끝 0.6m에서 다시 네트를 봄
  const WALK_T = 0.5, WALK_SW = 0.38, WALK_HW = 0.09, WALK_YAW_A = 40;   // 한 걸음 주기(1초에 2걸음), 발이 떠 있는 시간, 걸을 때 발 반폭
  function walkPose(dt, inp, speed) {
    const faceYaw = inp.facing > 0 ? 0 : Math.PI;
    if (!wasWalk) { wasWalk = true; walkTurn = false; walkClock = 9; walkYawV = 0; for (let i = 0; i < 2; i++) { feet[i].t = 1; feet[i].slideT = 0; feet[i].p.y = 0; footF[i].copy(toeDir[i]).setY(0).normalize(); footPitch[i] = 0; } }
    if (remD === Infinity) walkTurn = false; else if (remD > 1.0) walkTurn = true; else if (remD < 0.6) walkTurn = false;   // 1m 넘게 갈 때만 돌아서 걷고, 짧으면 네트를 본 채 옮겨 딛음
    const wantYaw = walkTurn ? Math.atan2(inp.tz - inp.z, inp.tx - inp.x) : faceYaw;
    let dy = wantYaw - walkYaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    const mt = (walkTurn ? 5 + 4 * clamp(1 - speed / 1.2, 0, 1) : 8);   // 걷기 시작(느릴 때)엔 제자리에서 빨리 돌아섬 (rad/s)
    // rv: 도는 빠르기를 가속 제한(초당 WALK_YAW_A)으로 올리고 내림: 이전엔 점수 뒤 첫 프레임부터 초당 8~9rad로 홱 돌아 라켓 헤드가 정지에서 바로 7m/s로 몸 앞을 쓸고 지나감
    { const want = clamp(dy * 12, -mt, mt), a = WALK_YAW_A * dt; walkYawV += clamp(want - walkYawV, -a, a); }
    walkYaw += clamp(walkYawV * dt, -Math.abs(dy), Math.abs(dy));
    // 몸은 디딘 발이 향한 쪽에서 45°까지만 먼저 돎(r9: 이전엔 0.3초 만에 90° 돌아 발은 예전 자리 그대로 → 다리가 꼬이거나 한쪽으로 쏠린 채 옆으로 미끄러지듯 걸음).
    //   발을 디딜 때마다 발끝이 몸 쪽으로 돌아 있으니 두세 걸음에 걸쳐 돌아섬. 몸에서 크게 벗어난 발은 박자를 앞당겨 먼저 옮김
    { const fy = Math.atan2(footF[0].z + footF[1].z, footF[0].x + footF[1].x); let e = walkYaw - fy; e = Math.atan2(Math.sin(e), Math.cos(e)); walkYaw = fy + clamp(e, -9, 9); }
    f.set(Math.cos(walkYaw), 0, Math.sin(walkYaw)); r.set(-f.z, 0, f.x);
    // rv: 걷기 자세로 들어가는 비율은 부드러운 S자(0.4초): 이전 지수(초당 6)는 첫 프레임부터 최고 빠르기라 점수 뒤 라켓이 몸 앞을 홱 가로질렀음(헤드 7m/s)
    walkLin = Math.min(1, walkLin + dt / 0.4); walkW = sstep(walkLin);
    const endW = remD === Infinity ? 0 : 1 - sstep((remD - 0.08) / 0.45);   // 다 와서는 평소 서 있는 자세로
    const w = walkW * (1 - endW);
    // 팔은 다 와서 서 있어도 걷는 자세(라켓을 앞-아래로 편하게 듦)를 유지: 상대가 아직 걸어오는 동안(최대 약 2초) 준비 자세로
    //   라켓을 머리 옆에 세우고 기다리던 것(사용자 지적 821프레임 "서브 자세를 안 하고 위로 들고 있음"). 둘 다 서면 서브·리시브 자세로
    const wa = walkW * (1 - 0.15 * endW); walkArm = wa;
    shufW *= Math.exp(-dt * 10); splitW = 0; airY = 0; lungeAmt *= Math.exp(-dt * 14); stance = null; lungeHeld = false;

    // 발
    walkClock += dt;
    const facingGo = Math.cos(dy) > 0.5 && walkTurn;   // 가는 쪽을 보고 걷는 중(아니면 옮겨 딛기: 걸음을 짧고 잦게)
    const WT = facingGo ? WALK_T : 0.36, WS = facingGo ? WALK_SW : 0.27;
    const vd = wA.copy(vel).setY(0); if (speed > 1e-3) vd.multiplyScalar(1 / speed);
    // 걷기 시작(아직 느릴 때)엔 갈 자리 쪽·곧 낼 걸음 빠르기로 디딜 자리를 잡음(r9: 첫걸음이 속도 0 기준이라 앞에 있던 발이 골반 쪽으로 뒷걸음질했음)
    let spd = speed;
    if (remD !== Infinity && remD > 0.3 && speed < 0.9) { wB.set(inp.tx - G.x, 0, inp.tz - G.z).normalize(); vd.lerp(wB, 1 - speed / 0.9); if (vd.lengthSq() < 0.04) vd.copy(wB); vd.normalize(); spd = Math.max(speed, Math.min(0.9, remD)); }
    const target = i => {   // 이 발이 다음에 디딜 자리
      const side = i ? 1 : -1, ft = feet[i];
      const adv = (spd * WS * (ft.t < 1 ? 1 - ft.t : 1) + 0.5 * spd * WT) * (ft.t < 1 ? ft.k : 1);   // 첫걸음은 짧게
      if (remD === Infinity || adv < remD - 0.05) wTo.copy(G).addScaledVector(vd, adv).addScaledVector(r, side * WALK_HW * (walkTurn ? 1 : 2));
      else wTo.set(inp.tx + inp.facing * side * 0.04, 0, inp.tz + inp.facing * side * 0.2);
      // 디딜 자리는 다른 발보다 늘 제 쪽(왼발은 왼쪽)에: 옆으로 옮겨 딛거나 돌아설 때 발이 다른 발 앞을 가로질러 꼬이지 않게 (r9)
      // 단, 몸(골반)에서 바깥으로 0.25m 넘게는 안 디딤: 다른 발이 옆으로 처져 있으면 그 발이 다음 걸음에 풂(밀어내다 두 발이 다 한쪽으로 쏠렸음)
      const out = ((wTo.x - G.x) * r.x + (wTo.z - G.z) * r.z) * side;
      if (out > 0.25) wTo.addScaledVector(r, -side * (out - 0.25));
      // rv: 다른 발과의 간격은 바깥 0.25m 제한보다 먼저 지킴(다른 발 쪽 간격 규칙을 뒤에 적용). 이전: 돌아서 걷기 시작할 때 다른 발이 몸 반대쪽에
      //   처져 있으면 두 규칙이 부딪혀 바깥 제한이 이겨, 왼발이 오른발 바로 위(간격 0.02m)에 내려앉아 신발이 겹쳤음
      const oF = feet[1 - i], oP = oF.t < 1 ? oF.to : oF.p;
      const gap = (wTo.x - oP.x) * r.x + (wTo.z - oP.z) * r.z, minGap = walkTurn ? 0.13 : 0.16;   // rv: 돌아서 걸을 때 0.1 → 0.13 (신발 폭 0.1m라 0.1이면 두 신발이 맞닿음)
      if (gap * side < minGap) wTo.addScaledVector(r, side * Math.min(minGap - gap * side, 0.3));
      return wTo;
    };
    for (let i = 0; i < 2; i++) {
      const ft = feet[i];
      if (ft.t >= 1) { footPitch[i] *= Math.exp(-dt * 22); continue; }   // 디딘 발: 그 자리에 고정, 발바닥이 내려앉음
      if (ft.t < 0.75) ft.to.copy(target(i));
      ft.t = Math.min(1, ft.t + dt / WS);
      ft.p.lerpVectors(ft.from, ft.to, sstep(ft.t));
      // 떠 있는 발은 가려는 쪽(몸보다 최대 50° 앞서)으로 발끝을 돌려 디딤 → 몸이 그 뒤를 따라 돎 (r9)
      { let e = wantYaw - walkYaw; e = Math.atan2(Math.sin(e), Math.cos(e)); const y = walkYaw + clamp(e, -0.87, 0.87); tmp.set(Math.cos(y), 0, Math.sin(y)); }
      tmp.addScaledVector(r, i ? 0.1 : -0.1).normalize(); footF[i].lerp(tmp, sstep(ft.t)).normalize();
      footPitch[i] = lerp(-0.5, 0.32, sstep(ft.t * 1.15)) * ft.amp;   // 뒤꿈치가 먼저 떨어져 나가고, 발끝을 들어 뒤꿈치부터 닿음
    }
    // 뒤에 남은 발이 너무 멀어지면(걷기 시작할 때) 앞발이 닿기 조금 전에 먼저 뗌
    const lagging = i => feet[i].t >= 1 && feet[1 - i].t > 0.7 && walkLast !== i && G.dot(vd) - feet[i].p.dot(vd) > (facingGo ? 0.5 : 0.38);
    if ((feet[0].t >= 1 && feet[1].t >= 1) || lagging(0) || lagging(1)) {
      const early = feet[0].t < 1 || feet[1].t < 1;
      const need = i => { const d = target(i).distanceTo(feet[i].p); return d > 0.1 || (endW > 0.9 && footF[i].dot(f) < 0.93) ? d + 0.05 : 0; };
      const n0 = need(0), n1 = need(1);
      // 번갈아 딛되, 첫걸음은 더 뒤처진 발부터
      // 몸(골반)에서 옆으로 크게 벗어났거나 발끝이 몸과 크게 어긋난 발: 박자를 앞당겨 그 발부터 옮김(r9: 다리가 한쪽으로 쏠린 채 끌려오던 것)
      const off = i => { const side = i ? 1 : -1, l = (feet[i].p.x - G.x) * r.x + (feet[i].p.z - G.z) * r.z - side * WALK_HW; return Math.max(Math.abs(l) - 0.14, 0) / 0.2 + Math.max(0.82 - footF[i].dot(f), 0) / 0.3; };
      const o0 = off(0), o1 = off(1), urgent = !early && Math.max(o0, o1) > 0.5;
      let i = early ? (feet[0].t >= 1 ? 0 : 1) : urgent ? (o1 > o0 ? 1 : 0) : walkClock > 1 ? (feet[1].p.dot(vd) < feet[0].p.dot(vd) ? 1 : 0) : 1 - walkLast;
      if (!(i ? n1 : n0) && !early) i = 1 - i;
      const n = i ? n1 : n0;
      if (n && (early || walkClock >= (urgent ? 0.2 : speed < 0.4 ? 0.3 : WT))) {
        const ft = feet[i]; ft.from.copy(ft.p); ft.to.copy(target(i)); ft.k = walkClock > 1 ? 0.55 : 1; ft.t = 0; ft.amp = clamp(n / 0.55, 0.15, 1); walkLast = i; walkClock = 0;
      }
    }

    // 골반·상체: 거의 곧게 서고 한 걸음마다 살짝 오르내림
    const sp = clamp((feet[1].p.dot(f) - feet[0].p.dot(f)) / 0.7, -1, 1);   // 오른발이 앞이면 +
    const sw = feet[0].t < 1 ? feet[0] : feet[1].t < 1 ? feet[1] : null;
    U.copy(UP).addScaledVector(f, lerp(0.2 + Math.min(speed, 5) * 0.035, 0.05, w)).addScaledVector(vel, 0.025 * (1 - w)).normalize();
    Ft.copy(f).addScaledVector(U, -f.dot(U)).normalize();
    Ft.applyAxisAngle(U, -0.07 * sp * w);   // 어깨는 팔 따라 조금 돌아감
    Rt.copy(Ft).cross(U).normalize();
    tmp.copy(f).addScaledVector(U, -f.dot(U)).normalize().applyAxisAngle(U, 0.07 * sp * w); Rh.copy(tmp).cross(U).normalize();
    P.copy(G).addScaledVector(f, -0.02);
    P.y = lerp(0.86 - Math.min(speed, 5) * 0.012, 0.905 + (sw ? 0.022 * Math.sin(Math.PI * sw.t) - 0.008 : -0.008), w);
    for (let i = 0; i < 2; i++) {
      const ft = feet[i], other = feet[1 - i];
      ankle[i].copy(ft.p); ankle[i].y = 0.08;
      if (ft.t < 1) ankle[i].y += Math.sin(Math.PI * Math.min(1, ft.t * 1.1)) * (0.035 + 0.045 * ft.amp) + Math.max(0, -footPitch[i]) * 0.09;
      else if (other.t < 1 && other.t > 0.45) {   // 뒤에 남은 발: 다음 걸음 전에 뒤꿈치가 들림
        const k = clamp((G.dot(vd) - ft.p.dot(vd) - 0.12) / 0.25, 0, 1) * sstep((other.t - 0.45) / 0.4) * other.amp;
        footPitch[i] = -0.45 * k; ankle[i].y += 0.055 * k;
      }
      tmp.copy(P).addScaledVector(Rt, i ? 0.1 : -0.1);
      const dh = Math.hypot(ankle[i].x - tmp.x, ankle[i].z - tmp.z);
      P.y = Math.min(P.y, ankle[i].y + Math.sqrt(Math.max(0.01, (L_LEG * 0.985) ** 2 - dh * dh)) + 0.05);
    }
    P.y = Math.max(P.y, 0.76);
    // 손: 평소 자세 ↔ 걷는 자세(팔을 내려 다리와 반대로 흔듦, 라켓은 앞-아래로 편하게)
    toWorld(handT[1], READY.h, G); toWorld(handT[0], READY.l, G); dirWorld(D, READY.d);
    tmp.copy(G).addScaledVector(r, 0.25).addScaledVector(f, 0.1 - 0.13 * sp); tmp.y = P.y - 0.05 + Math.abs(sp) * 0.02; handT[1].lerp(tmp, wa);
    tmp.copy(G).addScaledVector(r, -0.26).addScaledVector(f, 0.03 + 0.2 * sp); tmp.y = P.y - 0.07 + Math.max(0, sp) * 0.04; handT[0].lerp(tmp, wa);
    tmp.copy(f).multiplyScalar(0.8).addScaledVector(UP, -0.5).addScaledVector(r, -0.12).normalize(); D.lerp(tmp, wa).normalize();
    placeBody(handT[1], handT[0], D);
  }

  // ---- 끊김 없애기(inertialization): 입력 자세가 한 프레임에 크게 건너뛰면(스윙 종류가 포핸드↔백핸드로 바뀜, 기다리던 백스윙에서
  //   바로 타격 자세로, 서브 준비 시작, 걷기·다이빙이 끝남 등) 그 차이를 오프셋으로 흡수해 약 0.05초에 걸쳐 따라가게 함.
  //   이전: 몸통·머리가 한 프레임에 50~70°, 라켓 손이 160~180° 뒤집혀 "몸과 얼굴이 반대로 돌아가는" 장면이 생김.
  //   보통 움직임(속도가 한계 아래)은 그대로 통과.
  let swU0 = null, swPrevU = null, swKind = null, swNew = false;   // 이번 스윙이 시작된 u, 직전 u·종류 (늦게 시작한 스윙 압축), 이번 프레임에 새 스윙 시작
  let stepDt = 0, poseDt = 0, exactHit = false;   // poseDt: 이번 placeBody 의 시간 간격(poseSkin 에서 씀), exactHit: 이번 프레임이 타격 순간(라켓 헤드를 셔틀에 정확히)
  const _bq = new THREE.Quaternion(), _bq2 = new THREE.Quaternion(), _bm2 = new THREE.Matrix4(), _QI = new THREE.Quaternion();
  const sm = {
    on: false, rH: V(), rL: V(), rD: V(), rB: new THREE.Quaternion(), rHip: 0,   // 직전 프레임 원래 입력
    oH: V(), oL: V(), oD: new THREE.Quaternion(), oB: new THREE.Quaternion(), oHip: 0,   // 오프셋
    vH: V(), vL: V(), vD: V(), vB: V(), vHip: 0, rvD: V(), rvB: V(),   // rv: 오프셋 줄어드는 속도(임계 감쇠), 회전 오프셋의 회전 벡터
  };
  // rv: 오프셋을 지수(1차)로 줄이면 건너뛴 첫 프레임에 손이 0에서 바로 최고 속도(걷기 끝 손목 9m/s, 라켓 헤드 9m/s)로 튀어 나감 →
  //   임계 감쇠(2차)로 줄임: 시작 속도 0에서 부드럽게 가속, 0.1초에 87% 줄어 이전(0.1초 86%)과 같은 빠르기
  //   걷기가 끝나 서브·리시브 자세로 바뀌는 순간(팔이 0.4m 옮겨감)은 0.45초 동안 더 느리게(ω 13): 손 가속 튐 없이 약 0.35초에 걸쳐 자리 잡음
  const SM_W0 = 35, SM_WSLOW = 13; let SM_W = SM_W0, smSlowT = 0;
  const cdV = (o, v, dt) => { const e = Math.exp(-SM_W * dt); tmp2.copy(v).addScaledVector(o, SM_W); o.addScaledVector(tmp2, dt).multiplyScalar(e); v.addScaledVector(tmp2, -SM_W * dt).multiplyScalar(e); };
  const q2rv = (q, out) => { if (q.w < 0) { q.x = -q.x; q.y = -q.y; q.z = -q.z; q.w = -q.w; } const sn = Math.hypot(q.x, q.y, q.z), a = 2 * Math.atan2(sn, q.w); return sn < 1e-9 ? out.set(0, 0, 0) : out.set(q.x, q.y, q.z).multiplyScalar(a / sn); };
  const rv2q = (rv, q) => { const a = rv.length(); if (a < 1e-9) return q.identity(); return q.setFromAxisAngle(tmp2.copy(rv).divideScalar(a), a); };
  const cdQ = (q, rv, v, dt) => { q2rv(q, rv); cdV(rv, v, dt); rv2q(rv, q); };
  const hipAng = () => { tmp.copy(Rt).cross(Rh); return Math.atan2(tmp.dot(U), Rt.dot(Rh)); };   // Rt → Rh, U축 둘레
  function smoothPose(dt, hT, lT, Dv, exact) {
    _bm2.makeBasis(Ft, U, Rt); _bq.setFromRotationMatrix(_bm2);
    const hip = hipAng();
    if (!sm.on || dt > 0.25) {   // 처음 또는 오래 멈췄다 다시 시작: 그대로
      sm.on = true; sm.oH.set(0, 0, 0); sm.oL.set(0, 0, 0); sm.oD.identity(); sm.oB.identity(); sm.oHip = 0;
      sm.vH.set(0, 0, 0); sm.vL.set(0, 0, 0); sm.vD.set(0, 0, 0); sm.vB.set(0, 0, 0); sm.vHip = 0;
    } else {
      SM_W = smSlowT > 0 ? SM_WSLOW : SM_W0; smSlowT -= dt;
      cdV(sm.oH, sm.vH, dt); cdV(sm.oL, sm.vL, dt);
      { const e = Math.exp(-SM_W * dt), j = sm.vHip + SM_W * sm.oHip; sm.oHip = (sm.oHip + j * dt) * e; sm.vHip = (sm.vHip - j * SM_W * dt) * e; }
      cdQ(sm.oD, sm.rvD, sm.vD, dt); cdQ(sm.oB, sm.rvB, sm.vB, dt);
      // 문턱은 실제 스윙의 가장 빠른 구간(타격 직전 손 약 20m/s, 라켓 약 45rad/s, 몸통 약 14rad/s)보다 높게
      const thrP = 0.05 + 30 * dt;   // 손: 30m/s 넘게 건너뛰면 끊김
      if (exact) { sm.oH.set(0, 0, 0); sm.oD.identity(); sm.vH.set(0, 0, 0); sm.vD.set(0, 0, 0); }   // 타격 순간: 라켓은 정확히 셔틀에 (내 선수가 백스윙에서 기다리다 바로 치는 경우)
      else {
        // 새 스윙이 시작되는 프레임(앞 스윙의 팔로스루 도중 다음 스윙 등): 손·라켓 목표가 건너뛰면 문턱 없이 흡수해 이어지게.
        //   이전: 팔로스루(u 0.25)에서 다음 스윙 준비 자세로 손이 한 프레임에 0.4m(24m/s) 건너뜀
        const nw = swNew && sm.rH.distanceTo(hT) > 0.05 + 8 * dt;
        if (nw || sm.rH.distanceTo(hT) > thrP) sm.oH.add(sm.rH).sub(hT);
        if ((swNew && sm.rD.angleTo(Dv) > 0.1 + 15 * dt) || sm.rD.angleTo(Dv) > 0.1 + 70 * dt) sm.oD.multiply(_bq2.setFromUnitVectors(Dv, sm.rD)).normalize();   // 라켓 방향: 70rad/s
      }
      // 왼손: 라켓 손만큼 빠를 일이 없어 문턱을 낮춤(14m/s). 이전: 걷기가 끝나고 리시브·서브 자세로 바뀌는 프레임에 왼손이 0.3m 건너뜀(매 랠리 시작)
      if (sm.rL.distanceTo(lT) > 0.04 + 12 * dt) sm.oL.add(sm.rL).sub(lT);
      const thrB = 0.05 + 25 * dt;   // 몸통 방향: 25rad/s
      if (sm.rB.angleTo(_bq) > thrB) sm.oB.multiply(sm.rB).multiply(_bq2.copy(_bq).invert()).normalize();
      if (Math.abs(hip - sm.rHip) > thrB) sm.oHip += sm.rHip - hip;
    }
    sm.rH.copy(hT); sm.rL.copy(lT); sm.rD.copy(Dv); sm.rB.copy(_bq); sm.rHip = hip;
    hT.add(sm.oH); lT.add(sm.oL);
    Dv.applyQuaternion(sm.oD).normalize();
    _bq2.copy(sm.oB).multiply(_bq);
    Ft.set(1, 0, 0).applyQuaternion(_bq2); U.set(0, 1, 0).applyQuaternion(_bq2); Rt.set(0, 0, 1).applyQuaternion(_bq2);
    Rh.copy(Rt).applyAxisAngle(U, hip + sm.oHip);
  }

  let faceAim = null; const faceAimV = new THREE.Vector3();
  // 골반 위치 부드럽게: 몸 중심(G)에 대한 골반 오프셋을 임계 감쇠 스프링으로 따라감 (런지 발 제한·다리 길이 제한·자세 전환에서
  //   골반이 한 프레임에 0.1~0.3m 건너뛰던 것 — 골반 8m/s 넘는 프레임). G가 순간이동하면(다이빙 시작) 월드 위치는 이어지게 오프셋을 옮김
  const pOff = V(), pOffV = V(), pPrevG = V(), pPrevW = V(); let pOn = false;
  const P_W = 30, P_VMAX = 7.5;
  function smoothPelvis(dt, pw = P_W, pv = P_VMAX) {
    tmp.copy(P).sub(G);
    if (!pOn || dt > 0.25) { pOn = true; pOff.copy(tmp); pOffV.set(0, 0, 0); pPrevG.copy(G); pPrevW.copy(P); return; }
    if (pPrevG.distanceTo(G) > 0.3) pOff.sub(tmp2.copy(G).sub(pPrevG));
    pPrevG.copy(G);
    for (let n = Math.ceil(dt * 240) || 1, sd = dt / n, j = 0; j < n; j++) {
      pOffV.addScaledVector(tmp2.copy(tmp).sub(pOff), pw * pw * sd).addScaledVector(pOffV, -2 * pw * sd);
      pOff.addScaledVector(pOffV, sd);
    }
    P.copy(G).add(pOff);
    // 골반 수평 속도 상한(가장 빠른 달리기보다 조금 위): 빠르게 달리며 런지할 때 몸 중심 속도 + 런지 오프셋이 더해져 12m/s까지 나왔음
    tmp.copy(P).sub(pPrevW).setY(0); const dh = tmp.length(), mx = pv * dt;
    if (dh > mx) { P.addScaledVector(tmp, mx / dh - 1); pOff.copy(P).sub(G); }
    pPrevW.copy(P);
  }
  // 위팔 비틀림 제한: 팔꿈치 방향(pole)을 어깨-손 축 둘레로 돌려, 위팔이 어깨뼈 기준으로 휴식 자세에서 ±HUM_LIM 넘게 꼬이지 않게.
  //   팔꿈치는 경첩이라 위팔의 감김(roll)은 팔꿈치가 향하는 쪽으로 정해짐 → 백핸드 백스윙(팔꿈치를 앞·위로)·백핸드 뒤 왼팔에서
  //   위팔이 어깨에 대해 150~180° 꼬여 어깨·위팔 메시가 사탕 껍질처럼 비틀렸음(사람 위팔 안쪽·바깥 돌림은 합쳐 약 160°)
  const HUM_LIM = 85 * Math.PI / 180, _hb = [V(), V(), V()], _he1 = V(), _he2 = V(), _hn = V(), _hdu = V(), _hrf = V(), _hr0 = V(), _hn0 = V(), _hm = V(), _hc = V(), _hq = new THREE.Quaternion();
  function humTwistAt(a, phi, ca, sa) {
    _hn.copy(_he1).multiplyScalar(Math.cos(phi)).addScaledVector(_he2, Math.sin(phi));   // 팔꿈치가 나가는 방향
    _hdu.copy(a).multiplyScalar(ca).addScaledVector(_hn, sa);                            // 위팔 방향
    _hrf.copy(_hn).addScaledVector(_hdu, -_hn.dot(_hdu)).normalize();                    // 위팔 뼈 기준(ref)
    _hq.setFromUnitVectors(_hr0, _hdu); _hm.copy(_hn0).applyQuaternion(_hq);             // 비틀림 없이 옮긴 휴식 굽힘 방향
    return Math.atan2(_hc.crossVectors(_hm, _hrf).dot(_hdu), _hm.dot(_hrf));
  }
  // 팔꿈치 방향 정하기(+ 빠르기 제한까지): 돌려준 값이 true 면 뒤의 일반 빠르기 제한을 건너뜀
  function limitHumTwist(i, a, pole, tl, fdt) {
    const R = skin && skin.rest.ua && skin.rest.ua[i];
    if (!R || !(armN[i].lengthSq() > 0.5)) return false;
    _hc.copy(chest).addScaledVector(U, 0.02).addScaledVector(Rt, i ? 0.03 : -0.03);   // poseSkin 의 어깨뼈와 같은 기준틀
    _hb[1].copy(sh[i]).sub(_hc).normalize(); _hb[0].copy(Ft).addScaledVector(_hb[1], -Ft.dot(_hb[1])).normalize(); _hb[2].crossVectors(_hb[0], _hb[1]);
    _hr0.set(0, 0, 0); _hn0.set(0, 0, 0);
    for (let j = 0; j < 3; j++) { _hr0.addScaledVector(_hb[j], R.d[j]); _hn0.addScaledVector(_hb[j], R.n[j]); }
    _he1.copy(pole).addScaledVector(a, -pole.dot(a));
    if (_he1.lengthSq() < 1e-8) return false;
    _he1.normalize(); _he2.crossVectors(a, _he1);
    const len = clamp(tl, ARM_MIN, ARM_MAX), ca = clamp((L_UA * L_UA + len * len - L_FA * L_FA) / (2 * L_UA * len), -1, 1), sa = Math.sqrt(1 - ca * ca);
    // 위팔이 휴식 방향의 거의 반대(어깨뼈 기준 150° 넘게 돎)면 비틀림 값이 뜻이 없어(어느 쪽이든 메시가 접힘) 한계 밖으로 봄
    const ok = phi => Math.abs(humTwistAt(a, phi, ca, sa)) <= HUM_LIM && _hq.w > 0.26;
    const wrapA = x => Math.atan2(Math.sin(x), Math.cos(x));
    const phiP = Math.atan2(armN[i].dot(_he2), armN[i].dot(_he1));   // 직전 프레임 팔꿈치 방향 (원래 방향 φ=0 기준)
    const st = 2.5 * Math.PI / 180;
    // 1) 목표: 원래 방향이 한계 안이면 그대로, 아니면 한계 안 방향 중 원래 방향에 가깝고(직전 방향에도 조금) 경계는 이분법으로 다듬음.
    //    한계 안이 하나도 없으면 전체 회전이 가장 작은 쪽(어깨뼈→위팔 회전 사원수 w 최대)
    let tgt = 0;
    if (!ok(0)) {
      let bestC = Infinity, okN = 0, fbW = -Infinity, fb = 0;
      for (let k = -71; k <= 72; k++) {
        const phi = k * st;
        if (ok(phi)) { okN++; const c = Math.abs(phi) + 0.5 * Math.abs(wrapA(phi - phiP)); if (c < bestC) { bestC = c; tgt = phi; } }
        else { const w = _hq.w * Math.cos(humTwistAt(a, phi, ca, sa) / 2) - 0.08 * Math.abs(wrapA(phi - phiP)); if (w > fbW) { fbW = w; fb = phi; } }
      }
      if (!okN) tgt = fb;
      else { const sg = -Math.sign(tgt); if (sg && !ok(tgt + sg * st)) { let lo = tgt + sg * st, hi = tgt; for (let j = 0; j < 5; j++) { const m = (lo + hi) / 2; if (ok(m)) hi = m; else lo = m; } tgt = hi; } }
    }
    // 2) 빠르기 제한(22rad/s): 직전 방향에서 목표로 돌되, 짧은 쪽 길에 한계 밖 구간이 있으면 한계 안으로만 이어진 먼 쪽 길로 돎
    //    (이전: 일반 제한이 늘 짧은 쪽으로 돌아 그 사이 꼬인 구간을 지나며 몇 프레임 동안 위팔이 150~180° 비틀림).
    //    직전 방향이 이미 한계 밖이면(손 목표가 한 프레임에 크게 바뀐 타격 순간 등) 조금 빠르게(30rad/s) 짧은 쪽으로 빠져나옴
    let phi = tgt;
    if (fdt > 0) {
      const okP = ok(phiP), lim = (okP ? 22 : 30) * fdt, d0 = wrapA(tgt - phiP);
      const clear = (from, d) => { for (let n = Math.ceil(Math.abs(d) / st), j = 1; j <= n; j++) if (!ok(from + d * j / n)) return false; return true; };
      let d = d0;
      if (okP && Math.abs(d0) > lim && !clear(phiP, d0)) { const d1 = d0 - Math.sign(d0) * 2 * Math.PI; if (clear(phiP, d1)) d = d1; }
      phi = Math.abs(d) > lim ? phiP + Math.sign(d) * lim * 0.999 : phiP + d;
    }
    pole.copy(_he1).multiplyScalar(Math.cos(phi)).addScaledVector(_he2, Math.sin(phi));
    return true;
  }
  const reachHit = V(), _rd = V(), _rv = V(), _rh = V(), reachKD = V(), reachKH = V(), _rq = new THREE.Quaternion(), _rq0 = new THREE.Quaternion(); let reachW = 0, reachPath = false;
  const lhRel = V(), _lhD = V(), _lhE = V(), _tq = V(); let lhT = null, twSm = 0, twT = null;   // 빈손 목표(골반 기준) 속도 제한
  const elbE = V(), _eh = V(), _bhE = V(0.5, 0.85, -0.1), _bhW = V(); let elbW = 0;   // 스윙 키프레임의 팔꿈치 방향(몸통 기준)과 섞는 비율
  const footYaw = [V(1, 0, 0), V(1, 0, 0)], footYawOn = [false, false], FOOT_PIVOT = 100 * Math.PI / 180;
  function placeBody(handTarget, leftTarget, racketDir) {
    const fdt = stepDt;
    poseDt = fdt;
    if (fdt) {   // 손 목표도 골반이 부드럽게 옮겨진 만큼 같이 (라켓 손은 타격 순간엔 셔틀에 그대로). 이전: 런지가 풀리는 순간(lungeAmt 0.3)
      //   원래 골반 목표가 0.45m 건너뛰어 두 손이 한 프레임에 0.45m 튐
      // 다이빙 중엔 골반이 몸 던지는 시간표를 더 바짝 따라감(스프링 ω 30 → 100, 속도 상한 7.5 → 10.5m/s). 이전: 6m/s로 몸을 던질 때 스프링이 0.3~0.4m 뒤처짐
      _rh.copy(P); if (diveOn) { const fast = diveTc !== null && diveTc < DIVE_FAST[0]; smoothPelvis(fdt, 100, fast ? DIVE_FAST[1] : 10.5); } else smoothPelvis(fdt); _rh.subVectors(P, _rh);
      handTarget.addScaledVector(_rh, 1 - reachW); leftTarget.add(_rh);
    }
    if (stepDt) { smoothPose(stepDt, handTarget, leftTarget, racketDir, exactHit); stepDt = 0; }
    // 어깨·엉덩이
    chest.copy(P).addScaledVector(U, 0.42);
    sh[1].copy(chest).addScaledVector(Rt, 0.19).addScaledVector(U, 0.04);
    sh[0].copy(chest).addScaledVector(Rt, -0.19).addScaledVector(U, 0.04);
    // 골반은 어깨보다 덜 비틀림 (Rh): 영상 오버헤드 백스윙 어깨선 ≈70°, 골반선 ≈50~60°
    Rm.copy(Rt).add(Rh).normalize();
    hipJ[1].copy(P).addScaledVector(Rh, 0.1).addScaledVector(U, -0.05);
    hipJ[0].copy(P).addScaledVector(Rh, -0.1).addScaledVector(U, -0.05);
    // 다리
    for (let i = 0; i < 2; i++) {
      if (useLegPole) pole.copy(legPoleOv[i]);
      else pole.copy(f).multiplyScalar(1).addScaledVector(r, (i ? 1 : -1) * (0.3 + 0.25 * shufW) * (1 - 0.65 * walkW));
      ik(hipJ[i], ankle[i], L_TH, L_SH, pole, knee[i], tmp2); ankle[i].copy(tmp2); legN[i].copy(_n);
      placeBetween(thigh[i], hipJ[i], knee[i]);
      tmp.lerpVectors(hipJ[i], knee[i], 0.3); placeBetween(shortLeg[i], hipJ[i], tmp);
      shortLeg[i].position.copy(tmp).add(hipJ[i]).multiplyScalar(0.5);
      placeBetween(shin[i], knee[i], ankle[i]);
      tmp.lerpVectors(knee[i], ankle[i], 0.85); placeBetween(sock[i], tmp, ankle[i]);
    }
    // 타격 순간 라켓이 셔틀에 닿게: 키프레임 라켓 방향대로면 손이 어깨에서 팔 길이보다 멀 때, 라켓을 어깨→셔틀 쪽으로 필요한 만큼만
    //   돌려 팔과 라켓이 이어 뻗게 함 (타격 ±0.12초에 걸쳐 서서히). 이전: 라켓 헤드가 셔틀에서 중앙 0.25~0.4m, 상위 5% 1m 떨어진 채 침
    if (reachW > 0) {
      _rd.copy(reachHit).sub(sh[1]); const dl = _rd.length();
      if (dl > 1e-3) {
        _rd.divideScalar(dl);
        // reachPath(일반 스윙): 타격 순간 키프레임(reachKH·reachKD)에서 필요한 고침(손 옮김·라켓 돌림)을 구해 스윙 경로 전체에 reachW 만큼 더함.
        //   이전: 손 목표를 고정된 '닿는 자리'로 끌어당겨(lerp) 라켓 헤드가 타격 0.05~0.08초 전에 셔틀 자리에 도착해 멈춰 기다렸다가
        //   타격 뒤에도 0.03초 멈춤 → 타격 순간 라켓 헤드 속도 중앙값 4.6m/s(실제 선수 스윙은 타격 순간이 가장 빠름)
        const D0 = reachPath ? reachKD : racketDir;
        const reachOk = t => { _rv.copy(D0).lerp(_rd, t).normalize(); return _rh.copy(reachHit).addScaledVector(_rv, -HEAD_OFF).distanceTo(sh[1]) <= ARM_MAX; };
        let tt = 0;
        if (!reachOk(0)) { let lo = 0, hi = 1; if (reachOk(1)) { for (let j = 0; j < 7; j++) { const m = (lo + hi) / 2; if (reachOk(m)) hi = m; else lo = m; } } tt = hi; }
        if (tt > 0 && reachPath) {
          _rv.copy(D0).lerp(_rd, tt).normalize();
          handTarget.addScaledVector(_rh.copy(reachHit).addScaledVector(_rv, -HEAD_OFF).sub(reachKH), reachW);
          _rq.setFromUnitVectors(reachKD, _rv); _rq0.identity().slerp(_rq, reachW); racketDir.applyQuaternion(_rq0).normalize();
        } else if (tt > 0) {
          _rv.copy(racketDir).lerp(_rd, tt * reachW).normalize();
          handTarget.lerp(_rh.copy(reachHit).addScaledVector(_rv, -HEAD_OFF), reachW); racketDir.copy(_rv);
        }
      }
    }
    // 팔
    for (let i = 0; i < 2; i++) {
      const T = i ? handTarget : leftTarget;
      const side = i ? 1 : -1;
      pole.copy(U).multiplyScalar(-0.6).addScaledVector(Ft, -0.35).addScaledVector(Rt, side * 0.45 * (1 - 0.8 * walkArm));   // 걸을 땐 팔꿈치가 옆이 아니라 뒤로
      // 손 목표가 어깨에 너무 가까우면(0.4m 안) 어깨→손 방향이 조금만 흔들려도 팔 전체가 뒤집힘 → 몸 앞쪽으로 살짝 끌어 방향을 안정시킴
      // 손 목표가 몸통 속이면(골반~가슴 타원 기둥: 앞뒤 0.17, 좌우 0.22m) 몸통 밖으로 밀어냄. 이전: 몸 뒤에서 늦게 친 언더 스윙의
      //   팔로스루가 몸통을 그대로 관통해 팔·라켓이 몸 속으로 들어갔음
      armT.copy(T).sub(P);
      {
        const rf = armT.dot(Ft), rr = armT.dot(Rt), e = Math.hypot(rf / 0.17, rr / 0.22);
        if (e < 1 && armT.dot(U) > -0.15 && armT.dot(U) < 0.65) {
          if (e < 1e-3) armT.addScaledVector(Rt, side * 0.22);
          else armT.addScaledVector(Ft, rf * (1 / e - 1)).addScaledVector(Rt, rr * (1 / e - 1));
        }
      }
      tmp.copy(armT).add(P).sub(sh[i]);
      //   (스윙 경로가 어깨 바로 위·옆을 지날 때도) → 바깥·앞으로 밀어 팔이 몸 옆으로 돌아 나가게 함
      const near = 1 - sstep((tmp.length() - 0.15) / 0.25);
      if (near > 0) tmp.addScaledVector(Rt, side * 0.16 * near).addScaledVector(Ft, 0.12 * near);
      // 어깨 높이 아래에서는 팔이 몸통 면 뒤로 40° 넘게 뻗지 않음 (사람 어깨 신전 한계 ≈ 45~60°).
      //   이전: 드라이브 백스윙(손 목표가 G 기준 뒤)에 상체가 앞으로 숙여져 있어, 곧게 편 팔이 몸통 뒤로 70° 넘게 꺾이고
      //   타격 때 손이 어깨 위를 지나며 팔꿈치가 한 프레임에 뒤집혔음. 머리 위(오버헤드 백스윙)는 그대로
      {
        //   왼팔(균형 잡는 팔)은 30° 까지: 런지로 상체가 숙여지면 "뒤·아래"가 몸통 기준으로는 곧장 뒤가 되어 위팔이 70° 넘게 뒤로 꺾였음
        const L = tmp.length(), back = -tmp.dot(Ft), upw = 1 - sstep((tmp.dot(U) / Math.max(L, 1e-6) - 0.3) / 0.4), lim = (i ? 0.64 : 0.5) * L;
        if (L > 1e-4 && back > lim && upw > 0) tmp.addScaledVector(Ft, (back - lim) * upw);
      }
      // 런지 중 왼팔(균형 팔)은 뒤·아래로 거의 곧게 뻗음 (영상 런지·수비: 왼팔 고도 -45~-49°로 뻗은 팔). 이전: 손 목표가 어깨에 가까워
      //   팔꿈치를 크게 굽혀야 했고, 그 팔꿈치가 몸통 뒤로 70° 넘게 빠졌음
      if (!i && lungeAmt > 0.05 && !useLegPole) { const L = tmp.length(), mn = lerp(ARM_MIN, 0.53, clamp(lungeAmt, 0, 1)); if (L > 1e-4 && L < mn) tmp.multiplyScalar(mn / L); }
      // 왼팔을 어깨 높이 위로 들 때(오버헤드 준비·받기 자세)는 셔틀 쪽으로 거의 곧게 뻗음(어깨→손 0.53m, 팔꿈치 약 150°) (r10: 손 목표가
      //   어깨에 가까워 아래팔만 머리 옆으로 세워 접혔고, 중계 화면 뒤에서 보면 손이 아래팔 끝에 가려 잘린 듯 보였음)
      if (!i && !useLegPole) { const L = tmp.length(), k = sstep((tmp.dot(U) / Math.max(L, 1e-6) + 0.15) / 0.35); if (L > 1e-4 && k > 0 && L < 0.53) tmp.multiplyScalar(lerp(L, 0.53, k) / L); }
      armT.copy(sh[i]).add(tmp);
      const tl = tmp.length();
      if (tl > 1e-4) {
        const acr = -tmp.dot(Rt) * side / Math.max(tl, 0.3);   // 가까운 목표에서 방향이 요동치지 않게 0.3m로 나눔
        tmp.divideScalar(tl);
        // 손이 몸 반대쪽으로 넘어가면(백핸드: 라켓 손이 왼쪽) 팔꿈치는 셔틀 쪽(앞·위)을 향해 이끔.
        //   이전: 팔꿈치 방향이 늘 아래·뒤·바깥이라, 몸 앞을 가로지른 팔의 팔꿈치가 몸통 뒤로 빠지고 아래팔이 거꾸로 꺾여 보였음
        const across = sstep((acr - 0.1) / 0.5);
        if (across > 0) pole.addScaledVector(Ft, 1.3 * across).addScaledVector(U, 0.1 * across);
        if (i && elbW > 0) { _eh.set(0, 0, 0).addScaledVector(Ft, elbE.x).addScaledVector(U, elbE.y).addScaledVector(Rt, elbE.z).normalize(); pole.lerp(_eh.multiplyScalar(pole.length()), elbW); }
        // 팔이 pole 방향과 거의 나란하면(예: 왼팔을 뒤·아래로 뻗어 균형) 팔꿈치 방향이 한 프레임에 뒤집힘 → 그때는 팔꿈치를 바깥(옆)으로
        const pl = pole.length(), along = pole.dot(tmp) / Math.max(pl, 1e-6), perp = Math.sqrt(Math.max(0, 1 - along * along));
        if (perp < 0.6) pole.addScaledVector(Rt, side * pl * 1.2 * (1 - perp / 0.6));
        // 팔꿈치가 어깨-손 축 둘레로 도는 빠르기 제한(22rad/s): 손 목표가 어깨 근처를 빠르게 지나가도(스윙 직후 팔로스루 등)
        //   팔꿈치가 한 프레임에 반대편으로 튀지 않고 돌아 넘어감. 이전: 위팔·아래팔이 한 프레임에 120~180° 뒤집힘
        //   (메시 모델이 있으면 위팔 비틀림 제한과 함께 limitHumTwist 가 맡음)
        if (!limitHumTwist(i, tmp, pole, tl, fdt) && fdt > 0 && armN[i].lengthSq() > 0.5) {
          _pa.copy(pole).addScaledVector(tmp, -pole.dot(tmp)); _pb.copy(armN[i]).addScaledVector(tmp, -armN[i].dot(tmp));
          if (_pa.lengthSq() > 1e-8 && _pb.lengthSq() > 1e-8) {
            _pa.normalize(); _pb.normalize();
            const ang = Math.atan2(_pc.crossVectors(_pb, _pa).dot(tmp), _pb.dot(_pa)), lim = 22 * fdt;
            if (Math.abs(ang) > lim) pole.copy(_pb.applyAxisAngle(tmp, Math.sign(ang) * lim));
          }
        }
      }
      ik(sh[i], armT, L_UA, L_FA, pole, elbow[i], wrist[i], ARM_MAX, ARM_MIN); armN[i].copy(_n);
      // m4: 라켓 팔(위팔 바깥쪽·아래팔)이 몸통(골반~가슴 타원 기둥) 속을 지나면 그만큼 손 목표를 몸통 앞(또는 뒤)으로 옮겨 다시 IK.
      //   손 목표만 몸통 밖으로 밀던 이전 규칙으로는 손이 몸 앞에 있어도 아래팔·팔꿈치가 배·가슴 속을 지나는 프레임이 1.3% 남았음
      //   (백핸드 백스윙·낮은 공 팔로스루). 타격 순간 근처(reachW)는 셔틀에 닿는 자리를 지키려고 덜 고침
      if (i && !useLegPole) for (let it = 0; it < 2; it++) {
        let need = 0, sg = 1, kk = 0;
        for (let k = 0; k < 9; k++) {
          const q = k < 4 ? _tq.lerpVectors(sh[i], elbow[i], 0.4 + 0.2 * k) : _tq.lerpVectors(elbow[i], wrist[i], 0.25 * (k - 4));
          _tq.sub(P); const u = _tq.dot(U); if (u < 0.02 || u > 0.55) continue;
          const fq = _tq.dot(Ft), rq = _tq.dot(Rt) / TORSO_E[1]; if (rq * rq >= 1) continue;
          const n = TORSO_E[0] * Math.sqrt(1 - rq * rq) - Math.abs(fq); if (n > need) { need = n; sg = fq >= -0.02 ? 1 : -1; kk = k; }
        }
        if (need < 0.003) break;
        // 팔꿈치 쪽(위팔·아래팔 앞부분)이 몸통 뒤쪽 절반 속이면 손은 두고 팔꿈치를 앞으로(사람 팔꿈치는 가슴을 뚫고 뒤로 가지 않음)
        if (sg < 0 && kk < 6) pole.addScaledVector(Ft, 1.5 * pole.length()).addScaledVector(U, 0.3 * pole.length());
        else armT.addScaledVector(Ft, sg * (need + 0.01) * (1 - reachW));
        ik(sh[i], armT, L_UA, L_FA, pole, elbow[i], wrist[i], ARM_MAX, ARM_MIN); armN[i].copy(_n);
      }
      placeBetween(uArm[i], sh[i], elbow[i]);
      tmp.lerpVectors(sh[i], elbow[i], 0.35); placeBetween(sleeve[i], sh[i], tmp);
      placeBetween(fArm[i], elbow[i], wrist[i]);
      hand[i].position.copy(wrist[i]);
    }
    // 몸통, 머리
    orient(torso, Ft, U, Rt); torso.position.copy(P).addScaledVector(U, 0.27);
    orient(hips, Ft, U, Rt); hips.position.copy(P).addScaledVector(U, -0.02);
    tmp.copy(chest).addScaledVector(U, 0.1); tmp2.copy(chest).addScaledVector(U, 0.2); placeBetween(neck, tmp, tmp2);
    headP.copy(chest).addScaledVector(U, 0.3).addScaledVector(Ft, 0.02);
    head.position.copy(headP); hair.position.copy(headP).addScaledVector(Ft, -0.012); orient(hair, Ft, U, Rt);
    // 발(신발): 발끝은 몸 앞쪽
    for (let i = 0; i < 2; i++) {
      tmp.copy(f).addScaledVector(r, (i ? 1 : -1) * (0.22 + 0.18 * shufW)).addScaledVector(Ft, 0.4); tmp.y = 0; tmp.normalize();
      if (i === 1 && lungeAmt > 0.2) tmp.lerp(tmp2.copy(feet[1].p).sub(G).setY(0).normalize(), lungeAmt * 0.7).normalize();
      if (wasWalk) tmp.copy(footF[i]);   // 걷는 중: 디딘 발은 몸이 돌아도 바닥에서 돌지 않음
      // 디딘 발(바닥에 붙은 발)은 몸통·런지 방향이 바뀌어도 발끝이 바닥에서 빙글 돌지 않게: 초당 100°까지만(앞꿈치로 비비는 정도).
      //   이전: 신발 방향이 매 프레임 몸통 방향을 따라 런지에서 돌아올 때 디딘 발이 초당 300~700°로 돌았음
      else if (fdt > 0 && !useLegPole && feet[i].t >= 1 && ankle[i].y < 0.1 && airY <= 0.03 && footYawOn[i]) {   // 다이빙(useLegPole) 중엔 그대로
        const a0 = Math.atan2(footYaw[i].z, footYaw[i].x), a1 = Math.atan2(tmp.z, tmp.x);
        const da = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0)), lim = FOOT_PIVOT * fdt;
        if (Math.abs(da) > lim) { const a2 = a0 + Math.sign(da) * lim; tmp.set(Math.cos(a2), 0, Math.sin(a2)); }
      }
      footYaw[i].copy(tmp); footYawOn[i] = true;
      shoe[i].position.copy(ankle[i]).addScaledVector(tmp, 0.06); shoe[i].position.y = Math.max(0.043, ankle[i].y - 0.04);
      shoe[i].rotation.set(0, Math.atan2(-tmp.z, tmp.x), wasWalk ? footPitch[i] : 0);
      toeDir[i].copy(tmp);
      if (wasWalk && footPitch[i]) { toeDir[i].multiplyScalar(Math.cos(footPitch[i])).y = Math.sin(footPitch[i]); shoe[i].position.y = Math.max(0.043, shoe[i].position.y + 0.06 * Math.sin(footPitch[i])); }
    }
    // 라켓
    const Fn = faceAim || Ft;   // 오른쪽 코트 서브 준비: 치는 면이 앞-왼쪽 45°(대각선 리시버 쪽)를 봄 (사용자 요청)
    N.copy(Fn).addScaledVector(racketDir, -Fn.dot(racketDir)); if (N.lengthSq() < 1e-6) N.copy(Rt); N.normalize();
    tmp.copy(racketDir).cross(N);
    orient(racket, tmp, racketDir, N); racket.position.copy(wrist[1]);
    lastD = racketDir;
    if (skin) poseSkin(racketDir);
  }

  const api = {
    parts, racket,
    setOpacity(v) {
      curOpacity = v;
      for (const m of [mShirt, mShorts, mSkin, mHair, mShoe, mSock, skinMat, texMat, ...lookMats]) { m.transparent = v < 1; m.opacity = v; m.needsUpdate = true; }
      depthMat.visible = v < 1;
    },
    // 겉모습 바꾸기 (커리어 상대 등, js/badminton/looks.js 의 LOOKS 형식). null = 기본 모습. 모델을 불러오기 전에 불러도 됨
    setLook(l) {
      look = l || null;
      if (skin) { applyLook(); if (lastD) placeBody(handT[1], handT[0], lastD); }
    },
    // inp: { x, z, facing(+1/-1), swing: {u, kind, hit}|null, dive: {t, sx, sz, dx, dz, dist}|null, jump(0~1), t }
    update(dt, inp) {
      elbW = 0;
      skids.update(dt / 2);   // 두 선수가 각각 부르므로 절반씩
      stepDt = dt;   // 이번 프레임 placeBody에서 끊김 없애기
      exactHit = !!(inp.swing && inp.swing.hit && inp.swing.u >= 0 && inp.swing.u < 0.02);
      f.set(inp.facing, 0, 0); r.set(0, 0, inp.facing);
      {   // 타점 쪽으로 몸 돌리기 (HIT_ARC): 스윙 0.55초 전부터 돌기 시작, 타격 0.08초 뒤부터 0.35초에 걸쳐 네트 쪽으로 돌아옴
        let want = 0; const sw0 = inp.swing;
        if (sw0 && sw0.hit && HIT_ARC[sw0.kind] && !inp.dive && !inp.walk) {
          const dx = sw0.hit.x - inp.x, dz = sw0.hit.z - inp.z, dl = Math.hypot(dx, dz);
          if (dl > 0.3) {
            let a = Math.atan2(dx * r.x + dz * r.z, dx * f.x + dz * f.z);
            if (sw0.kind === 'back' && a > 1.75) a -= 2 * Math.PI;          // 백핸드: 뒤쪽 공은 왼쪽으로 돌아(등을 네트로) 침
            else if (sw0.kind !== 'back' && a < -1.75) a += 2 * Math.PI;   // 포핸드: 오른쪽으로 돌아 침
            const [lo, hi] = HIT_ARC[sw0.kind], u = sw0.u;
            want = clamp(a - clamp(a, lo, hi), -HIT_YAW_MAX, HIT_YAW_MAX) * sstep((dl - 0.3) / 0.3) * sstep((u + 0.55) / 0.35) * (1 - sstep((u - 0.08) / 0.35));
          }
        }
        const d = want - hitYaw, mx = 9 * dt;
        hitYaw += clamp(d * (1 - Math.exp(-dt * 14)), -mx, mx);
        if (Math.abs(hitYaw) > 1e-4) { const c = Math.cos(hitYaw), sn = Math.sin(hitYaw); f.set(inp.facing * c, 0, inp.facing * sn); r.set(-inp.facing * sn, 0, inp.facing * c); }
      }
      faceAim = inp.swing && inp.swing.hit && inp.swing.hit.serveR ? faceAimV.copy(f).sub(r).normalize() : null;
      G.set(inp.x, 0, inp.z);
      remD = inp.tx === undefined ? Infinity : Math.hypot(inp.tx - inp.x, inp.tz - inp.z);
      if (!inited) { prevG.copy(G); feet[0].p.copy(G).addScaledVector(r, -0.22); feet[1].p.copy(G).addScaledVector(r, 0.22); inited = true; }
      if (dt > 0) vel.lerp(tmp.copy(G).sub(prevG).divideScalar(dt), 1 - Math.exp(-dt * 12));
      prevG.copy(G);
      const speed = Math.hypot(vel.x, vel.z);

      // ---- 다이빙: 런지로 뻗기 → 몸을 던져 엎드림(다리는 뒤로 쭉, 바닥에 닿음) → 한쪽 무릎 꿇고 → 일어나기
      //      (참고 영상: 엎드릴 때 두 다리는 곧게 펴서 바닥에 붙고, 발등/발끝이 바닥에 닿는다. 앉거나 다리가 뜨지 않음)
      if (!inp.dive) diveOn = false;
      else if (!diveOn) { diveOn = true; diveTc = null; dv0P.copy(P); dv0A[0].copy(ankle[0]); dv0A[1].copy(ankle[1]); }
      if (inp.dive) {
        // 다이빙 받아 내기 시각 맞추기: 다이빙 시작 뒤 빨리(0.36초 전) 치면, 치는 순간 몸을 던져 가장 길게 뻗은 자세(시간표 0.36초)에
        //   가깝게 오도록 그때까지 시간표를 앞당기고(최대 1.8배), 친 뒤 0.6초까지 원래 시간표로 되돌림. 이전: 0.15~0.35초에 쳐 몸이
        //   아직 출발 자리 근처(골반이 다이빙 거리의 30~45%)라 라켓 헤드가 셔틀에서 0.3~1.0m 떨어진 채 침
        if (inp.swing && inp.swing.hit && inp.dive.t - inp.swing.u >= 0) diveTc = inp.dive.t - inp.swing.u;
        const t0 = inp.dive.t, tc = diveTc;
        let tS = null;
        if (tc !== null && tc < 0.36) {   // 앞당길 만큼: 셔틀이 다이빙 방향으로 골반보다 0.9m(어깨·팔·라켓) + 몸통 내밀기(DIVE_TL) 넘게 앞이면 그만큼 시간표를 당김
          const L1d = Math.min(1.0, inp.dive.dist + 0.6), need = (inp.swing && inp.swing.hit ? (inp.swing.hit.x - inp.dive.sx) * inp.dive.dx + (inp.swing.hit.z - inp.dive.sz) * inp.dive.dz : 0) - 0.9 - DIVE_TL;
          const hipAt = q => q <= 0.2 ? L1d * 0.45 * sstep(q / 0.2) : lerp(L1d * 0.45, inp.dive.dist + 0.1, sstep((q - 0.2) / 0.25));
          if (hipAt(tc) < need) { tS = Math.min(0.36, tc * 1.8); for (let q = tc; q <= tS; q += 0.01) if (hipAt(q) >= need) { tS = q; break; } }
        }
        const tw0 = tS === null ? t0 : t0 <= tc ? (tc > 1e-3 ? t0 * tS / tc : tS) : t0 < 0.6 ? tS + (t0 - tc) * (0.6 - tS) / (0.6 - tc) : t0;
        const dv = inp.dive, t = tw0, dir = V(dv.dx, 0, dv.dz), S = V().crossVectors(dir, UP).normalize();
        const Gs = V(dv.sx, 0, dv.sz), Gd = V(dv.sx, 0, dv.sz).addScaledVector(dir, dv.dist);
        const L1 = Math.min(1.0, dv.dist + 0.6);
        const at = (base, fw, sd, y) => V().copy(base).addScaledVector(dir, fw).addScaledVector(S, sd).setY(y);
        const K = [
          { hip: at(Gs, 0, 0, 0.86), tilt: 0.2, a: [at(Gs, 0, -0.17, 0.08), at(Gs, 0, 0.17, 0.08)],
            pole: [V().copy(f).addScaledVector(r, -0.3), V().copy(f).addScaledVector(r, 0.3)],   // 시작: 아직 네트 쪽을 보고 선 다리
            hr: toWorld(V(), READY.h, Gs), hl: toWorld(V(), READY.l, Gs), d: dirWorld(V(), READY.d) },
          { hip: at(Gs, L1 * 0.45, 0, 0.62), tilt: 0.55, a: [at(Gs, -0.15, -0.16, 0.08), at(Gs, L1, 0.1, 0.08)],
            pole: [V().copy(dir).addScaledVector(UP, -0.5), V().copy(dir).addScaledVector(UP, 0.2)],
            hr: at(Gs, L1 * 0.45 + 0.85, 0.15, 0.55), hl: at(Gs, L1 * 0.45 - 0.35, -0.3, 0.85), d: V().copy(dir).addScaledVector(UP, 0.4) },
          { hip: at(Gd, 0.1, 0, 0.17), tilt: 1.3, a: [at(Gd, 0.1 - 0.84, -0.12, 0.045), at(Gd, 0.1 - 0.84, 0.12, 0.045)],
            pole: [V(0, -1, 0).addScaledVector(dir, 0.15), V(0, -1, 0).addScaledVector(dir, 0.15)],
            hr: at(Gd, 1.2, 0.15, 0.2), hl: at(Gd, 0.55, -0.3, 0.05), d: V().copy(dir).addScaledVector(UP, 0.15) },
          { hip: at(Gd, -0.05, 0, 0.52), tilt: 0.25, a: [at(Gd, -0.52, -0.1, 0.07), at(Gd, 0.38, 0.12, 0.08)],
            pole: [V().copy(dir).addScaledVector(UP, -0.6), V().copy(dir).addScaledVector(UP, 0.3)],
            hr: at(Gd, 0.4, 0.28, 0.8), hl: at(Gd, 0.3, -0.05, 0.5), d: V().copy(UP).addScaledVector(dir, 0.5) },
          { hip: at(Gd, 0, 0, 0.86), tilt: 0.2, a: [at(Gd, 0, -0.17, 0.08), at(Gd, 0, 0.17, 0.08)],
            pole: [V().copy(f).addScaledVector(r, -0.3), V().copy(f).addScaledVector(r, 0.3)],
            hr: toWorld(V(), READY.h, Gd), hl: toWorld(V(), READY.l, Gd), d: dirWorld(V(), READY.d) },
        ];
        // 다이빙 받아 내기: 몸을 던지는 순간(K1) 라켓 손을 실제 타점 쪽으로 (이전: 늘 정해진 자리라 셔틀과 떨어진 곳을 휘두름)
        if (inp.swing && inp.swing.hit && t < 0.5) { const h = inp.swing.hit; K[1].hr.set(h.x, Math.max(0.15, h.y), h.z); }
        // 시간표 (영상 다이빙 리트리브: 출발 → 가장 낮은 자세 ≈0.65초, 다시 선 자세 ≈1.25초) — 이전 1.5초(엎드림 0.5~1.0초)
        const TK = [0, 0.2, 0.45, 1.0, 1.3];
        let k = 0; while (k < 3 && t > TK[k + 1]) k++;
        if (t >= 0.45 && t < 1.0) k = 2;
        const w = k === 2 ? sstep((t - 0.75) / 0.25) : sstep((t - TK[k]) / (TK[k + 1] - TK[k]));
        const A = K[k], B = K[k + 1];
        P.lerpVectors(A.hip, B.hip, w);
        if (k === 1) P.y += 0.1 * Math.sin(Math.PI * w);                      // 몸을 던질 때 살짝 뜸
        const tilt = lerp(A.tilt, B.tilt, w);
        // 몸이 보는 방향: 다이빙 첫 구간에 네트 방향(f) → 다이빙 방향으로 돌고, 일어나는 마지막 구간에 다시 f로 돎.
        //   이전: 시작·끝 프레임에 몸통·머리가 최대 180° 한 번에 돌았고(뒤로 다이빙할 때), 일어서는 동안 몸은 다이빙 방향인데
        //   무릎·손은 f 기준이라 무릎이 뒤로 꺾이고 팔이 등 뒤로 감
        const yF = Math.atan2(f.z, f.x), yD = Math.atan2(dir.z, dir.x), dYaw = Math.atan2(Math.sin(yD - yF), Math.cos(yD - yF));
        const yB = yF + dYaw * (k === 0 ? w : k === 3 ? 1 - w : 1), bd = V(Math.cos(yB), 0, Math.sin(yB));
        U.copy(UP).multiplyScalar(Math.cos(tilt)).addScaledVector(bd, Math.sin(tilt)).normalize();
        Ft.copy(UP).multiplyScalar(-Math.sin(tilt)).addScaledVector(bd, Math.cos(tilt)).normalize();
        Rt.copy(Ft).cross(U).normalize(); Rh.copy(Rt);
        for (let i = 0; i < 2; i++) {
          ankle[i].lerpVectors(A.a[i], B.a[i], w);
          if (k === 0 && i === 1) ankle[i].y += 0.08 * Math.sin(Math.PI * w);  // 앞발 내딛기
          // 옮기는 발은 들어서 옮김 (이전: 몸을 던지고 일어나는 동안 두 발이 바닥에 붙은 채 0.3~2m 끌려감 = 미끄러짐)
          else { const mv = Math.hypot(B.a[i].x - A.a[i].x, B.a[i].z - A.a[i].z); ankle[i].y += Math.min(k === 1 ? 0.2 : 0.12, 0.3 * mv) * Math.sin(Math.PI * w); }
          ankle[i].y = Math.max(0.045, ankle[i].y);
          legPoleOv[i].lerpVectors(A.pole[i], B.pole[i], w).normalize();
          feet[i].p.set(ankle[i].x, 0, ankle[i].z); feet[i].t = 1; feet[i].slideT = 0;
        }
        // 다이빙 시작: 직전 자세(런지·달리기 등)에서 0.18초에 걸쳐 넘어옴 (이전: 첫 프레임에 골반·발이 선 자세로 순간이동, 발목 최대 80m/s)
        const wb = 1 - sstep(t0 / (tS === null ? 0.18 : clamp(tc * 0.4, 0.06, 0.18)));   // 일찍 치는 다이빙은 시작 넘어오기도 짧게(골반 속도 상한이 순간이동은 막음)
        if (wb > 0) { P.lerp(dv0P, wb); for (let i = 0; i < 2; i++) { ankle[i].lerp(dv0A[i], wb); feet[i].p.set(ankle[i].x, 0, ankle[i].z); } }
        lungeAmt = 0; lungeV = 0; shufW = 0;
        handT[1].lerpVectors(A.hr, B.hr, w); handT[0].lerpVectors(A.hl, B.hl, w);
        handT[0].y = Math.max(handT[0].y, 0.05); handT[1].y = Math.max(handT[1].y, 0.12);
        D.lerpVectors(A.d, B.d, w).normalize();
        // r8: 타격 순간 라켓 헤드-셔틀 거리 중앙 0.35m(0.2~0.7) → 0: 몸통 내밀기를 0.45초 전부터 서서히, 골반 스프링이 뒤처지는 만큼(DIVE_LEAD) 더 앞으로,
        //   손은 셔틀에서 라켓 길이만큼 앞에. 이전엔 타격 0.18초 전에 0.7m를 한꺼번에 내밀어 골반 속도 상한에 걸려 몸이 못 따라옴
        // 몸을 던지며 받아 내는 순간(타격 ±0.18초): 라켓 헤드가 셔틀에 닿게 손·라켓을 셔틀 쪽으로 (일반 스윙과 같은 닿기 처리).
        //   이전: 손 목표만 셔틀 자리라 라켓 헤드가 셔틀 너머·옆으로 0.5~1.9m 빗나간 채 침
        if (inp.swing && inp.swing.hit && Math.abs(inp.swing.u) < 0.45) {
          reachW = 1 - sstep(Math.abs(inp.swing.u) / 0.18); reachHit.copy(inp.swing.hit);
          const wP = sstep(1 - Math.abs(inp.swing.u) / 0.45);   // 몸통 내밀기는 타격 0.45초 전부터 서서히(골반 속도 상한 안에서 따라오게)
          D.lerp(tmp.copy(reachHit).sub(P).normalize(), reachW).normalize();
          handT[1].lerp(tmp.copy(reachHit).addScaledVector(D, -HEAD_OFF), reachW);   // 손은 셔틀에서 라켓 길이만큼 앞(이전: 손이 셔틀 자리라 헤드가 셔틀을 지나침)
          // 어깨에서 셔틀이 팔+라켓보다 멀면 몸통을 셔틀 쪽으로 더 내밂(최대 DIVE_REACH). 이전: 몸이 거의 바닥에 엎어진 채
          //   1.0~1.4m 높이 셔틀을 쳐 라켓 헤드가 0.6~1.5m 떨어졌음
          tmp.copy(P).addScaledVector(U, 0.46).addScaledVector(Rt, 0.19).sub(reachHit).negate();
          const dl = tmp.length(), short = dl - (ARM_MAX + HEAD_OFF - 0.05 - (diveTc !== null && diveTc < DIVE_FAST[0] ? DIVE_FAST[2] : DIVE_LEAD));
          if (short > 0 && dl > 1e-3) {
            const sh0 = tmp.multiplyScalar(Math.min(DIVE_REACH, short) * wP / dl);
            P.add(sh0); handT[0].add(sh0);
          }
        }
        useLegPole = true; placeBody(handT[1], handT[0], D); useLegPole = false; reachW = 0;
        return;
      }

      // ---- 걷기 (점수 뒤 서브 자리로)
      if (inp.walk && !inp.swing) { walkPose(dt, inp, speed); return; }
      if (wasWalk) { wasWalk = false; walkW = 0; walkLin = 0; walkArm = 0; smSlowT = 0.45; footPitch[0] = footPitch[1] = 0; }
      walkYaw = inp.facing > 0 ? 0 : Math.PI;

      // ---- 스윙 자세
      let tw = 0;
      const base = tmp2.copy(G);
      // 스윙이 늦게 시작되면(빠른 공: 준비 → 백스윙 앞부분에 쓸 시간 0.8초가 없음) 남은 시간에 맞춰 앞부분을 압축해서 재생.
      //   이전: u=-0.4 처럼 중간에서 시작하면 첫 프레임에 손이 준비 자세에서 백스윙 자리로 0.3~0.5m 건너뛰고 팔꿈치가 따라 튐
      //   (타격 직전 마지막 0.12초는 그대로 → 타격 순간 시각·자세는 같음)
      swNew = false;
      if (inp.swing) {
        const u = inp.swing.u;
        if (swU0 === null || swPrevU === null || u < swPrevU - 0.02 || inp.swing.kind !== swKind) { swU0 = u; swNew = true; }
        swPrevU = u; swKind = inp.swing.kind;
      } else { swU0 = null; swPrevU = null; }
      let uPose = inp.swing ? inp.swing.u : 0;
      // 서브는 빼고: 서브 준비(u=-0.01에서 기다림)가 "늦게 시작한 스윙"으로 잡혀 u=-0.8(준비 자세 = 라켓을 위로 세움)로 바뀌어,
      //   서브를 기다리는 내내 라켓을 머리 옆에 들고 있었음 (두 선수 모두). 이제 라켓 면을 셔틀 바로 뒤에 낮게 댄 서브 자세
      if (inp.swing && inp.swing.kind !== 'serve' && swU0 < -0.0 && swU0 > -0.8 && uPose < 0) {
        const keep = Math.min(0.12, -swU0 * 0.5);
        if (uPose < -keep) uPose = -0.8 + (uPose - swU0) * (0.8 - keep) / (-keep - swU0);
      }
      if (inp.swing) tw = swingPose(inp.swing.kind, uPose, inp.swing.hit, G, handT[1], handT[0], D);
      else { const R = inp.stance === 'receive' ? RECEIVE : READY; toWorld(handT[1], R.h, G); toWorld(handT[0], R.l, G); dirWorld(D, R.d); }
      // m4: 상체 비틀기 빠르기 제한(tw 초당 TW_VMAX, 보이는 회전 ×0.6 = 초당 약 1000°): 오버헤드 팔로스루 도중 새 스윙이 시작되면
      //   비틀기가 팔로스루(+1.6)에서 준비 자세(0)로 한 프레임에 건너뛰어 상체가 2~3프레임에 90° 넘게 홱 돌았음
      if (twT !== null && inp.t > twT && inp.t - twT < 0.1) { const mx = TW_VMAX * (inp.t - twT); tw = twSm + clamp(tw - twSm, -mx, mx); }
      twSm = tw; twT = inp.t;
      // 기다리는 자세에서 살짝 들썩임
      const bob = inp.swing ? 0 : Math.sin(inp.t * 7 + inp.facing) * 0.012 * (speed < 0.3 ? 1 : 0);

      // ---- 런지: 낮거나 옆에 있는 셔틀을 멀리서 칠 때 라켓 쪽 발을 길게 뻗음
      //   영상(네트·측면 런지 타격 순간): 손목은 골반보다 0.6~0.7m 앞(라켓 헤드는 그보다 0.45m 더), 앞발은 셔틀 아래가 아니라
      //   셔틀보다 약 0.55m 뒤, 골반은 앞발 뒤 0.5m, 보폭(앞발~뒷발) 네트 0.77m·측면 1.1m
      let lungeTarget = null, want = 0, lungeDir = null, lungeLat = 0;
      const sw = inp.swing;
      if (sw && sw.hit && sw.kind !== 'over' && sw.kind !== 'serve') {
        const h = V(sw.hit.x - G.x, 0, sw.hit.z - G.z), hl = h.length();
        if (hl > 0.45 && sw.u > -0.38 && sw.u < 0.45) {
          want = sw.u < 0.1 ? 1 : Math.max(0, 1 - (sw.u - 0.1) / 0.22);   // 영상: 타격 0.2~0.3초 뒤엔 이미 일어나 돌아감 (이전: 0.25초까지 런지 유지)
          // 머리 위 높은 공(백핸드 오버헤드 등)·점프 중에는 런지하지 않음. 이전: 높이 2.6m 백핸드에서 골반을 0.64m까지 낮춘 런지와
          //   점프가 겹쳐, 점프가 시작되는 프레임에 골반이 0.75m 순간이동하고 두 팔·다리가 한꺼번에 뒤집혔음
          want *= 1 - sstep((sw.hit.y - 1.8) / 0.4);
          if ((inp.jump || 0) > 0.02) want = 0;
          lungeDir = h.normalize(); lungeLat = Math.abs(lungeDir.dot(r));
          lungeTarget = V().copy(G).addScaledVector(lungeDir, clamp(hl - LUNGE_FOOT_TO_HIT, 0.5, 1.35));
          // 런지 발을 디딘 뒤에는 그 자리에 고정 (이전: 몸이 움직이는 만큼 디딘 앞발·뒷발이 바닥에서 같이 끌려감 = 디딘 발 미끄러짐의 대부분)
          if (lungeHeld && lungeHit.distanceToSquared(sw.hit) < 0.16 && lungeFix.distanceTo(G) < 1.5) lungeTarget.copy(lungeFix);
          else if (lungeAmt > 0.6 && feet[1].t >= 1 && tmp.copy(feet[1].p).setY(0).distanceTo(lungeTarget) < 0.2) { lungeFix.copy(feet[1].p).setY(0); lungeHit.copy(sw.hit); lungeHeld = true; lungeTarget.copy(lungeFix); }
          else lungeHeld = false;   // 목표에 0.2m 넘게 못 미친 발은 고정하지 않음 (한 걸음 더 디뎌 맞춤)
        }
      }
      if (!lungeTarget) lungeHeld = false;
      // 골반·뒷발이 따라가는 런지 목표는 연속으로: 고정 발 자리 ↔ 새 목표로 바뀌거나 런지가 끝나도 순간이동하지 않음
      //   (이전: lungeTarget 이 바뀌거나 null 이 되는 프레임에 골반이 lungeAmt × 최대 1m 만큼 건너뜀)
      if (lungeTarget) {
        if (!lungeSmOn) { lungeSm.copy(lungeTarget); lungeDirSm.copy(lungeDir); lungeLatSm = lungeLat; lungeSmOn = true; }
        else {
          tmp.copy(lungeTarget).sub(lungeSm); const dl = tmp.length(), mx = 5 * dt;
          lungeSm.addScaledVector(tmp, dl > mx ? mx / dl : 1);
          lungeDirSm.lerp(lungeDir, 1 - Math.exp(-dt * 25)).normalize(); lungeLatSm = Math.abs(lungeDirSm.dot(r));
        }
      } else if (lungeAmt < 0.01) lungeSmOn = false;
      const LT = lungeSmOn ? lungeSm : null, LD = lungeDirSm, LL = lungeLatSm;
      // 런지 들어가기·빠지기: 속도가 이어지는 2차(임계 감쇠) 스프링. 이전 1차 지수(14/s)는 런지 첫 프레임에 골반이
      //   0.2m를 건너뛰어 골반 속도가 2.4 → 11m/s로 튐(골반 8m/s 넘는 프레임의 대부분). 0.38초 뒤 96% 도달은 같음
      for (let h = dt, n = Math.ceil(dt * 120) || 1, sd = h / n, j = 0; j < n; j++) {
        lungeV += (LUNGE_W * LUNGE_W * (want - lungeAmt) - 2 * LUNGE_W * lungeV) * sd; lungeAmt += lungeV * sd;
      }
      if (lungeAmt < 0) { lungeAmt = 0; lungeV = Math.max(0, lungeV); } else if (lungeAmt > 1) { lungeAmt = 1; lungeV = Math.min(0, lungeV); }

      // ---- 점프(점프 스매시)
      stance = inp.stance || null;
      // 곧 칠 때(타격 0.35초 전부터 타격 0.1초 뒤까지)는 크로스오버를 시작하지 않고 교차된 발은 다음 걸음에 풂 → 타격 때 두 발이 교차하지 않음
      swingSoon = !!(inp.swing && inp.swing.kind !== 'serve' && inp.swing.u > -0.35 && inp.swing.u < 0.1);
      // 서브를 친 뒤(팔로스루 중) 0.1초 뒤부터는 서브 자세(발 고정·앞뒤 벌림)를 풂. 이전: 서브 뒤 0.6초 동안 2m/s로 물러나는데도
      //   서브 자세라 발이 몸보다 앞서 딛지 않아 두 발이 몸 앞 0.5~0.7m에 남고, 둘 다 공중에 뜬 채 다리가 앞으로 뻗어 끌려옴
      if (stance === 'serve' && inp.swing && inp.swing.u > 0.1) stance = null;
      airY = (inp.jump || 0) * 0.42 + (inp.split || 0) * 0.07;
      // 머리 위 백핸드(타점 2.1m 넘음)가 어깨에서 멀면 타격 ±0.25초에 작게 뛰어오르며 뻗음(최대 0.18m, 영상 머리 위 백핸드도 발이 뜸).
      //   이전: 몸이 타점에서 0.75~1.0m 떨어진 채 제자리에서 쳐, 라켓 헤드가 셔틀에서 0.3~0.4m 떨어졌음
      if (sw && sw.hit && sw.kind === 'back' && sw.hit.y > 2.1 && Math.abs(sw.u) < 0.25 && !inp.dive && !(inp.jump > 0)) {
        tmp.copy(P).addScaledVector(Rt, 0.19); tmp.y = P.y + 0.46;
        const d = tmp.distanceTo(sw.hit) - REACH_LEN - BH_HOP[0];
        if (d > 0) airY += Math.min(BH_HOP[1], d * BH_HOP[2]) * (1 - sstep(Math.abs(sw.u) / 0.25));
      }
      // 스플릿 스텝: 공중에서 발을 벌려 넓게 착지하고 그 폭을 잠시 유지 (영상: 상대 타구 순간 두 발 사이 0.85–0.9m,
      //   착지 뒤에도 0.5초 이상 넓게 버티다 출발). 줄어드는 시간 약 0.7초.
      splitW = Math.max((inp.split || 0) * 1.6, splitW * Math.exp(-dt * (inp.swing || speed > 1.8 ? 6 : 1.5)));   // 치거나 달릴 땐 넓은 폭을 오래 끌지 않음

      // ---- 골반
      const lean = 0.2 + Math.min(speed, 5) * 0.035;
      U.copy(UP).addScaledVector(f, lean).addScaledVector(vel, 0.025);
      // 골반이 두 발 가운데에서 옆으로 벗어나 다리가 한쪽으로 기울면 상체도 그 기울기를 조금(약 1/3) 이어받음 (사용자 지적: 하체는
      //   쏠렸는데 상체만 똑바로 서 있어 어색함). 한 프레임 전 골반·발목으로 구하고 부드럽게(0.1초). 런지·공중은 따로 기울이므로 뺌
      {
        const mx = (ankle[0].x + ankle[1].x) / 2, mz = (ankle[0].z + ankle[1].z) / 2;
        const off = inited2 ? ((P.x - mx) * r.x + (P.z - mz) * r.z) : 0;
        const want = clamp(off * LEG_LEAN[0], -LEG_LEAN[1], LEG_LEAN[1]) * (1 - clamp(lungeAmt * 2, 0, 1)) * (airY > 0.03 ? 0 : 1);
        legLean += (want - legLean) * (1 - Math.exp(-dt * 10)); inited2 = true;
        U.addScaledVector(r, legLean);
      }
      // 런지 숙임: 영상 네트 런지 상체 기울기 18°, 측면 24° (이전: 런지 길이에 비례해 29°까지)
      if (LT) U.addScaledVector(LD, lerp(0.1, 0.42, LL) * lungeAmt);   // 옆 런지는 셔틀 쪽으로 더 기울여 어깨가 나감 (0.22 → 0.42: 손목-골반 거리 0.61 → 영상 0.8배 쪽으로)
      // 오버헤드 타격 전후: 다리를 펴며 골반을 올리고 상체를 라켓 반대쪽으로 옆 기울임 (영상 골반비 0.91, 무릎 146~148°, 옆 기울기 20~24°)
      const overW = sw && sw.kind === 'over' ? sstep((sw.u + 0.3) / 0.25) * (1 - sstep((sw.u - 0.15) / 0.3)) : 0;
      if (overW > 0) U.addScaledVector(r, -OVER_SIDE_LEAN * overW);
      U.add(reachLn);   // 먼 타점 쪽으로 상체 기울임 (아래 골반 단계에서 구한 값, 한 프레임 전)
      U.normalize();
      Ft.copy(f).addScaledVector(U, -f.dot(U)).normalize();
      // 비틀기: U축으로 회전
      //   부호: tw > 0 이면 오른(라켓) 어깨가 앞(네트 쪽)으로 = 위에서 볼 때 U축 +방향 회전 (키프레임 주석과 같음).
      //   이전: -tw 로 돌려 모든 스윙에서 상체가 반대로 돌았음 — 오버헤드·드라이브 백스윙에 라켓 어깨가 네트 쪽으로 나오고
      //   가슴이 반대편을 봄(노란 선수 하이볼 때 몸이 거꾸로 돎), 라켓 손은 몸 뒤에 있으니 팔이 몸통 뒤로 꺾여 보임
      // 크로스오버(뒤 백핸드 코너로 갈 때): 골반을 가는 쪽으로 약 35°, 상체는 그 절반 엶. 이전: 몸이 네트를 똑바로 본 채 발만
      //   교차해 두 무릎이 붙고 다리가 꼬인 것처럼 보였음 (실제 선수는 디딤발을 축으로 몸을 돌리고 건너 딛음)
      const crY = crossSm * CROSS_TURN * crossSg;
      // 골반 기준으로 두 다리가 X자로 교차하지 않게: 오른발이 골반 오른쪽 축(Rh)에서 69°를 넘어 왼쪽으로 돌아가 있으면 그만큼 골반을
      //   발 쪽으로 돌림(상체는 일부). 이전: 골반이 네트를 똑바로 본 채 백핸드 쪽 런지로 오른발이 왼발 너머로 나가, 두 다리가 X자로
      //   교차한 채 침(사용자: "다리가 크로스된 상태에서 말이 안 되게 침"). 실제 선수는 라켓 발 쪽으로 몸을 돌려 디딤.
      //   한 프레임 전 발목으로 구하고 부드럽게(약 0.04초). 공중·다이빙은 그대로
      {
        tmp.copy(Ft).applyAxisAngle(U, tw * 0.6 * HIP_TWIST + crY); tmp2.copy(tmp).cross(U).setY(0).normalize();   // 고치기 전 골반 오른쪽 축
        const dx = ankle[1].x - ankle[0].x, dz = ankle[1].z - ankle[0].z, dl = Math.hypot(dx, dz);
        let want = 0;
        if (inited2 && airY <= 0.03 && dl > 0.12) {
          const a = Math.atan2(tmp2.z * dx - tmp2.x * dz, tmp2.x * dx + tmp2.z * dz);   // 오른쪽 축 → 두 발 방향, 위(U)축 둘레 각
          if (Math.abs(a) > HIP_UNCROSS[0]) want = clamp(a - Math.sign(a) * HIP_UNCROSS[0], -HIP_UNCROSS[1], HIP_UNCROSS[1]) * sstep((dl - 0.12) / 0.2);
        }
        hipFix += (want - hipFix) * (1 - Math.exp(-dt * 25));
      }
      tmp.copy(Ft).applyAxisAngle(U, tw * 0.6 * HIP_TWIST + crY + hipFix); Rh.copy(tmp).cross(U).normalize();
      Ft.applyAxisAngle(U, tw * 0.6 + crY * 0.5 + hipFix * HIP_UNCROSS[2]); Rt.copy(Ft).cross(U).normalize();
      // 상체는 비틀고, 골반(Rh)은 HIP_TWIST 만큼만
      P.copy(G).addScaledVector(f, -0.02);
      if (LT) {   // 런지: 골반은 앞발 뒤 0.5m (G 뒤로 갈 수도 있음 — 몸이 셔틀에서 영상만큼 떨어짐)
        tmp.copy(LT).addScaledVector(LD, -lerp(LUNGE_HIP_BACK[0], LUNGE_HIP_BACK[1], LL)).sub(P).setY(0);
        P.addScaledVector(tmp, lungeAmt);
      }
      P.y = (stance === 'receive' ? 0.82 : stance === 'serve' ? 0.9 : 0.86) - Math.min(speed, 5) * 0.012 - shufW * 0.06 + bob + airY;
      if (LT) P.y = lerp(P.y, LUNGE_HIP_Y, lungeAmt);   // m4: 골반 목표는 거의 선 높이 — 실제 높이는 벌린 다리 길이 제한(아래)이 정함 (중계 화면 골반비 0.88, 영상 0.86~0.88)
      P.y += OVER_RISE * overW * (1 - (inp.jump || 0));
      // 타점이 어깨에서 팔+라켓 길이(약 1.0m)보다 멀면 타격 ±0.3초 동안 골반을 셔틀 쪽으로 옮기고(체중 이동) 상체를 기울여
      //   어깨를 내밂. 이전: 머리 위 백핸드·옆 공에서 몸이 타점에서 0.9~1.5m 떨어진 채 라켓만 휘둘러, 라켓 헤드가 셔틀에서
      //   0.5~1.9m 떨어진 채로 쳤음 (노란 선수 상위 5% 0.65~0.86m)
      _rsT.set(0, 0, 0); _rlT.set(0, 0, 0);
      if (sw && sw.hit && sw.kind !== 'serve' && Math.abs(sw.u) < 0.3) {
        const w = 1 - sstep(Math.abs(sw.u) / 0.3);
        tmp.copy(P).addScaledVector(Rt, 0.19); tmp.y = P.y + 0.46;
        tmp.subVectors(sw.hit, tmp); const d = tmp.length() - REACH_LEN; tmp.y = 0; const hl = tmp.length();
        if (d > 0 && hl > 0.05) {
          tmp.divideScalar(hl);
          _rsT.copy(tmp).multiplyScalar(Math.min(sw.kind === 'back' && sw.hit.y > 2.1 ? BH_HOP[3] : REACH_SHIFT, d * 0.6) * w);   // 머리 위 백핸드는 더 많이(몸을 돌려 등지며 뻗음)
          _rlT.copy(tmp).multiplyScalar(Math.min(REACH_TILT, d * 0.9) * w);
        }
      }
      { const k = 1 - Math.exp(-dt * 18); reachSh.lerp(_rsT, k); reachLn.lerp(_rlT, k); }
      P.add(reachSh);
      jumpT = (inp.jump || 0) > 0.02 ? jumpT + dt : 0;
      overSw = !!(inp.swing && inp.swing.kind === 'over');
      swU = inp.swing && inp.swing.kind !== 'serve' ? inp.swing.u : null;
      stepFeet(dt, speed, 1, lungeAmt > 0.15 ? lungeTarget : null, airY > 0.03);
      for (let i = 0; i < 2; i++) {
        ankle[i].copy(feet[i].p); ankle[i].y = 0.08;
        // 발 드는 높이: 영상 걸음 중 발 최고 높이 중앙값 옆 0.06 / 앞 0.08 / 뒤 0.07m (이전 게임 0.10–0.11m)
        if (feet[i].t < 1) ankle[i].y += Math.sin(Math.PI * feet[i].t) * (feet[i].shuf ? SHUF.lift[feet[i].shuf - 1] : 0.05 + speed * 0.012 + (feet[i].cross ? 0.04 : 0));   // 교차하는 발은 조금 더 듦
        if (airY > 0.03) {
          ankle[i].y = airY * 0.75 + 0.08;
          if (jumpT > 0) {   // 가위차기: 앞으로 넘어오는 오른다리는 무릎을 들어 발이 더 높이, 왼발이 먼저 내려옴
            const sc = jumpT / SCISSOR.T;
            if (i) ankle[i].y += 0.12 * Math.sin(Math.PI * clamp((sc - 0.3) / 0.7, 0, 1));
            else ankle[i].y = 0.08 + (ankle[i].y - 0.08) * (1 - 0.5 * sstep((sc - 0.6) / 0.25));
          }
        }
      }
      // 런지 뒷발: 앞발에서 보폭(네트 0.77m ~ 측면 1.1m)만큼 뒤, 라켓 반대쪽으로 0.12m 이상 (발 교차 없음).
      //   발 상태(feet)는 그대로 두고 그리는 발목만 lungeAmt 만큼 옮김 → 런지가 끝나면 원래 자리로 미끄러져 돌아옴
      if (LT && lungeAmt > 0.01 && airY <= 0.03) {
        tmp.copy(feet[1].p).addScaledVector(LD, -lerp(LUNGE_STANCE[0], LUNGE_STANCE[1], LL));
        {   // 뒷발이 이미 쓸 만한 자리(앞발 뒤 LUNGE_BACK_OK 0.88~1.4m, 런지 선에서 옆으로 0.45m 안)면 그 자리에 둠: 정해진 보폭 자리로 끌어오면 디딘 뒷발이
          //   바닥을 미끄러져 옴(이전: 런지 뒷발 미끄러짐이 발 미끄러짐 거리의 절반). 벗어난 만큼만 가장 가까운 쓸 만한 자리로
          tmp2.copy(feet[0].p).sub(feet[1].p).setY(0);
          const al = -tmp2.dot(LD), la = tmp2.x * -LD.z + tmp2.z * LD.x, al2 = clamp(al, LUNGE_BACK_OK[0], LUNGE_BACK_OK[1]), la2 = clamp(la, -0.45, 0.45);
          tmp.copy(feet[1].p).addScaledVector(LD, -al2).add(tmp2.set(-LD.z, 0, LD.x).multiplyScalar(la2)); tmp.y = 0;
        }
        const gap = (feet[1].p.dot(r) - tmp.dot(r));
        // 포핸드·앞쪽 런지만 뒷발을 라켓 반대쪽에 둠. 백핸드 쪽 런지(라켓 발이 몸 앞을 가로질러 나감)는 뒷발을 런지 반대편에 그대로 둬야 함
        //   (이전: 이 규칙이 뒷발을 앞발 바로 옆으로 끌어와 두 발이 모두 골반보다 셔틀 쪽에 놓이고 몸이 널빤지처럼 기울었음)
        if (gap < 0.12 && LD.dot(r) > -0.3) tmp.addScaledVector(r, -(0.12 - gap));
        tmp.y = ankle[0].y; ankle[0].lerp(tmp, lungeAmt);
        ankle[0].y += 0.07 * Math.sin(Math.PI * lungeAmt);   // 뒷발은 바닥을 미끄러지지 않고 들어서 옮김
      }
      // 다리 길이에 맞춰 골반 높이 제한 (발을 멀리 벌리면 자동으로 낮아짐)
      for (let i = 0; i < 2; i++) {
        tmp.copy(P).addScaledVector(Rt, i ? 0.1 : -0.1);
        const dh = Math.hypot(ankle[i].x - tmp.x, ankle[i].z - tmp.z);
        const maxY = ankle[i].y + Math.sqrt(Math.max(0.01, (L_LEG * 0.985) ** 2 - dh * dh)) + 0.05;
        // 공중(점프 스매시)에서는 다리가 골반을 끌어내리지 않고 발이 따라 올라감 (이전: 가위차기로 벌린 발 때문에 점프 높이가 0.42m → 0.16m로 깎임)
        if (P.y > maxY) {
          if (airY > 0.03) {   // 발을 조금(최대 0.15m) 들고, 그래도 안 닿으면 발을 골반 아래로 모음 (다리가 옆으로 수평으로 들리지 않게)
            ankle[i].y += Math.min(0.15, P.y - maxY);
            const reach = Math.sqrt(Math.max(0.01, (L_LEG * 0.985) ** 2 - (P.y - 0.05 - ankle[i].y) ** 2));
            if (dh > reach) { ankle[i].x += (tmp.x - ankle[i].x) * (dh - reach) / dh; ankle[i].z += (tmp.z - ankle[i].z) * (dh - reach) / dh; }
          } else P.y = maxY;
        }
      }
      // 골반 하한: 영상 런지·수비에서 골반 높이는 선 자세의 0.62배 아래로 내려가지 않음 (무릎이 바닥에 닿는 주저앉음 방지).
      // 발이 너무 멀면 골반을 낮추는 대신 그 발 쪽으로 몸을 옮김
      // 런지가 아닐 때(달리기·기다리기)는 0.76m(골반비 0.74) 아래로 주저앉지 않음: 뒤에 남은 발은 뒤꿈치를 들고 끌려옴
      //   (이전: 달리는 동안 전체 프레임의 1/3에서 골반이 0.64m 바닥에 붙어 다리를 찢은 자세가 됨. 영상은 이동 중 골반비 0.8~0.9)
      const pMin = lerp(0.76, P_MIN, Math.min(1, lungeAmt * 1.5));
      if (airY <= 0.03 && P.y < pMin) {
        P.y = pMin;
        for (let i = 0; i < 2 && lungeAmt < 0.3; i++) {   // 뒤꿈치 들기: 발끝은 제자리에 두고 발목을 올리며 몸 쪽으로 당김
          tmp.copy(P).addScaledVector(Rt, i ? 0.1 : -0.1);
          const dx = ankle[i].x - tmp.x, dz = ankle[i].z - tmp.z, dh = Math.hypot(dx, dz);
          const reach = Math.sqrt(Math.max(0.01, (L_LEG * 0.985) ** 2 - (P.y - 0.05 - ankle[i].y) ** 2));
          if (dh > reach) { const k = Math.min(1, (dh - reach) / 0.25); ankle[i].y += 0.13 * k; ankle[i].x -= dx / dh * 0.14 * k; ankle[i].z -= dz / dh * 0.14 * k; }
        }
        for (let it = 0; it < 2 && lungeAmt >= 0.3; it++) for (let i = 0; i < 2; i++) {
          tmp.copy(P).addScaledVector(Rt, i ? 0.1 : -0.1);
          const dx = ankle[i].x - tmp.x, dz = ankle[i].z - tmp.z, dh = Math.hypot(dx, dz);
          const reach = Math.sqrt(Math.max(0.01, (L_LEG * 0.985) ** 2 - (P.y - 0.05 - ankle[i].y) ** 2));
          if (dh > reach) { P.x += dx * (dh - reach) / dh; P.z += dz * (dh - reach) / dh; }
        }
      }
      // 런지/점프만큼 손 키프레임도 따라 내려가고 올라감 (타격 순간은 셔틀 위치 그대로)
      const dy = P.y - 0.86;
      handT[1].y += dy * 0.8 * (sw && sw.hit ? sstep(Math.abs(sw.u) / 0.12) : 1);   // 타격 ±0.12초에 걸쳐 부드럽게 (이전: |u|=0.05에서 손이 한 프레임에 런지 깊이×0.8만큼 건너뜀)
      handT[0].y += dy * 0.8;   // 왼팔은 타격 순간에도 몸을 따라 내려감
      // 런지로 골반이 G에서 옆·앞으로 옮겨 가면 손 키프레임(G 기준)도 몸을 따라감 (타격 순간에 가까울수록 셔틀 위치 그대로).
      //   이전: 백핸드 쪽 런지에서 몸통이 손 목표 위로 미끄러져 와, 손 목표가 어깨 바로 옆·몸통 뒤에 놓이고
      //   팔이 접힌 채 팔꿈치 방향이 한 프레임에 뒤집혀 "팔이 뒤로 꺾인" 자세가 됨 (노란 선수 백핸드)
      tmp.copy(P).sub(G).addScaledVector(f, 0.02).addScaledVector(reachLn, 0.45).setY(0);   // 먼 타점 쪽 상체 기울임만큼 어깨도 나감
      if (tmp.lengthSq() > 1e-6) {
        const wHit = sw && sw.hit ? clamp(Math.abs(sw.u) / 0.12, 0, 1) : 1;
        handT[1].addScaledVector(tmp, wHit); handT[0].add(tmp);
      }
      reachW = sw && sw.hit && sw.kind !== 'serve' ? 1 - sstep(Math.abs(sw.u) / 0.12) : 0;
      if (reachW > 0) {   // 타격 순간의 키프레임 손·라켓 방향 (swingPose 의 h:null 프레임과 같은 계산)
        reachHit.copy(sw.hit); reachPath = true;
        const K = SW[sw.kind] || SW.drive; dirWorld(reachKD, K[2].d);
        if ((sw.kind === 'drive' || sw.kind === 'back') && sw.hit.y < 1.15) { reachKD.y -= 1.1 * clamp((1.15 - sw.hit.y) / 0.35, 0, 1); reachKD.normalize(); }
        reachKH.copy(sw.hit).addScaledVector(reachKD, -HEAD_OFF);
      }
      // m4: 빈손 목표는 골반 기준 초당 LH_VMAX(m)까지만 옮김: 늦게 시작한 스윙은 백스윙 키프레임을 한두 프레임에 압축해 지나가
      //   왼손이 한 프레임에 0.5m 넘게 건너뛰었음(머리 위 백핸드에서 왼팔을 들게 한 뒤 더 잦아짐)
      _lhD.copy(handT[0]).sub(P);
      if (lhT !== null && inp.t - lhT < 0.1 && inp.t > lhT) { _lhE.copy(_lhD).sub(lhRel); const d = _lhE.length(), mx = LH_VMAX * (inp.t - lhT); if (d > mx) _lhD.copy(lhRel).addScaledVector(_lhE, mx / d); }
      lhRel.copy(_lhD); lhT = inp.t; handT[0].copy(P).add(_lhD);
      placeBody(handT[1], handT[0], D);
      reachW = 0; reachPath = false;
    },
  };
  // 서브 준비 때 왼손에 쥔 셔틀의 보이는 위치(셔틀 원점 = 코르크 쪽 깃털 뿌리). axis: 셔틀 축(코르크 → 깃털 끝, 단위 벡터).
  //   엄지·검지 끝(모델에서 잰 점)이 깃털 끝 가까운 둘레를 집은 것처럼. 그리기 전용(경기 판정과 무관).
  //   12-12: 이전에는 game3d.js 가 손목(주먹 중심) + 아래팔 방향 7cm 에 셔틀 원점을 둬 깃털이 손바닥·손가락 속에 겹쳐 보였음
  api.shuttleHold = axis => {
    const S = skin; if (!S || !S.rest.pinch) return null;
    const x = S.by.hand_L, a = sv.a.copy(axis).normalize();
    _qh.copy(x.wq).multiply(_qi.copy(x.rq).invert());
    const pin = sv.b.copy(S.rest.pinch.p).multiplyScalar(lookS).applyQuaternion(_qh).add(x.wp);
    // 셔틀 몸통은 손가락 끝에서 앞·바깥(몸 반대쪽)으로: 손 쪽으로 두면 내린 손 옆 허벅지에 깃털이 파묻혔음
    const u = sv.c.copy(Ft).multiplyScalar(0.8).addScaledVector(Rt, -0.6);
    u.addScaledVector(a, -u.dot(a)); if (u.lengthSq() < 1e-8) u.copy(Ft); u.normalize();
    pin.addScaledVector(a, -SH_PINCH_H).addScaledVector(u, SH_PINCH_R);
    return pin.toArray();
  };
  // 측정·테스트용: 관절 월드 좌표 복사본 (게임 동작에는 영향 없음)
  api.joints = () => {
    const c = a => a.map(v => v.toArray());
    return { P: P.toArray(), U: U.toArray(), chest: chest.toArray(), sh: c(sh), hip: c(hipJ), knee: c(knee), ankle: c(ankle), elbow: c(elbow), wrist: c(wrist), lunge: lungeAmt, air: airY, ft: [feet[0].t, feet[1].t],
      tw: twPrev[1] === null ? null : [twPrev[1] - TW_N[1], twShown[1] - TW_N[1], wbLast],
      Ft: Ft.toArray(), Rt: Rt.toArray(), Rh: Rh.toArray(), legN: c(legN), look: [lookS, lookLift, lookMiss], toe: c(toeDir), rd: lastD ? lastD.toArray() : null };   // 라켓 손 아래팔 비틀림(rad, 준비 자세 기준): 한계 전 / 보인 값
  };
  (globalThis.__athletes ||= []).push(api);
  return api;
}
