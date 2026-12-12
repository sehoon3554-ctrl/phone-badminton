// 선수 모델 불러오기 (js/athlete.js에서 나눔): Blender로 만든 glb를 받아 그리기 한 번에 맞게 합치고, 스캔 모델의 팔·손목 스킨을 다듬음
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const sstep = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const SIDES = ['L', 'R'];   // 게임 배열 인덱스 0 = 왼쪽, 1 = 오른쪽(라켓 손)

// ---- Blender로 만든 선수 모델 (blender/player.py → assets/models/player.glb)
// 한 덩어리 스킨 메시 + 뼈대. 관절 계산은 그대로 두고, 매 프레임 뼈를 관절 선분 위에 놓는다.
const MODEL_URL = new URL('../assets/models/player.glb?v=20261214h2', import.meta.url).href;
// 텍스처 선수 (blender/player_scan.py → assets/models/player_<kit>.glb, 텍스처는 tools/paint_navy_kit.py 로 직접 칠함): 같은 뼈대, 텍스처 1장
export const KIT_URL = k => new URL(`../assets/models/player_${k}.glb?v=20261214h2`, import.meta.url).href;
const modelPs = new Map();
export function loadModel(url = MODEL_URL) {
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
