// 선수 겉모습 바꾸기 (athlete.setLook 이 씀): 체격(휴식 자세 정점 옮김), 머리 모양·소품(뼈대에 붙는 스킨 메시), 머리·피부 색 손질
//   모든 좌표는 player.glb 휴식 자세(모델 공간: 위 +Y, 앞 +Z, 선수 오른쪽 -X). 키(크기)는 athlete.js 가 뼈에 줌
//   그리기 전용: 관절 계산·경기 판정과 무관
import * as THREE from 'three';

export const MODEL_H = 1.82;   // player.glb 휴식 자세 키(정수리 머리카락 끝까지, m)
export const SKIN_TONES = { light: '#efc6a2', medium: '#d9a57b', olive: '#b88b61' };

// 체격: 뼈별 굵기 배율. 몸통은 [좌우, 앞, 뒤], 팔다리·목은 뼈 축 둘레 반지름
const BUILDS = {
  slim: { hips: [0.93, 0.92, 0.94], spine: [0.9, 0.88, 0.92], chest: [0.92, 0.9, 0.93], neck: 0.93, shoulder: 0.94, upperarm: 0.86, forearm: 0.9, thigh: 0.88, shin: 0.9 },
  heavy: { hips: [1.16, 1.4, 1.14], spine: [1.2, 1.6, 1.14], chest: [1.12, 1.3, 1.1], neck: 1.16, shoulder: 1.06, upperarm: 1.14, forearm: 1.08, thigh: 1.16, shin: 1.08 },
  muscle: { hips: [1.0, 1.0, 1.02], spine: [1.0, 1.02, 1.02], chest: [1.1, 1.14, 1.06], neck: 1.12, shoulder: 1.14, upperarm: 1.2, forearm: 1.12, thigh: 1.12, shin: 1.08 },
  big: { hips: [1.08, 1.12, 1.08], spine: [1.1, 1.16, 1.08], chest: [1.12, 1.12, 1.08], neck: 1.12, shoulder: 1.1, upperarm: 1.14, forearm: 1.08, thigh: 1.13, shin: 1.08 },
};
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// 모델별(base) 한 번만: 뼈 휴식 위치, 머리 둘레 반지름 함수
const infoCache = new WeakMap();
function info(base, skeleton) {
  let I = infoCache.get(base);
  if (I) return I;
  const bp = {}, bi = {};
  skeleton.bones.forEach((b, i) => { bp[b.name] = V().setFromMatrixPosition(skeleton.boneInverses[i].clone().invert()); bi[b.name] = i; });
  const pos = base.geo.attributes.position;
  // 머리 정점(턱 위): 방향별 받침 거리(그 방향으로 가장 멀리 나온 정점의 투영, 37° 안쪽) = 머리(+기본 머리카락)를 감싸는 매끈한 겉면
  const C = V(0, bp.head.y + 0.1, -0.005), hv = [];
  for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); if (y > bp.head.y + 0.01 && Math.abs(pos.getX(i)) < 0.14) hv.push(V(pos.getX(i), y, pos.getZ(i)).sub(C)); }
  const hl = hv.map(v => v.length()), memo = new Map();
  const R = dir => {
    const key = `${Math.round(dir.x * 60)},${Math.round(dir.y * 60)},${Math.round(dir.z * 60)}`;
    let r = memo.get(key);
    if (r === undefined) {
      r = 0;
      for (let k = 0; k < hv.length; k++) { const d = hv[k].dot(dir); if (d > 0.8 * hl[k] && d > r) r = d; }
      if (!r) r = 0.095;
      memo.set(key, r);
    }
    return r;
  };
  I = { bp, bi, C, R };
  infoCache.set(base, I);
  return I;
}

// ---- 체격: 휴식 자세 정점을 뼈 축에서 굵게/가늘게 (스킨 가중치로 섞어 이음매 없음)
export function deformBody(base, skeleton, build) {
  const B = BUILDS[build];
  if (!B) return null;
  const I = info(base, skeleton), { bp } = I;
  const src = base.geo.attributes.position, si = base.geo.attributes.skinIndex, sw = base.geo.attributes.skinWeight;
  const out = new Float32Array(src.array.length);
  // 뼈 번호 → 변환 [종류, 축 시작, 축 방향, 배율]
  const T = skeleton.bones.map(b => {
    const n = b.name, side = n.slice(-2) === '_L' || n.slice(-2) === '_R', kind = side ? n.slice(0, -2) : n;
    if (kind === 'hips' || kind === 'spine' || kind === 'chest') return ['torso', null, null, B[kind]];
    const child = { neck: 'head', shoulder: 'upperarm', upperarm: 'forearm', forearm: 'hand', forearmtw: 'hand', thigh: 'shin', shin: 'foot' }[kind];
    const k = kind === 'forearmtw' ? B.forearm : B[kind];
    if (!child || !k) return null;
    const a = bp[n], c = bp[side ? child + n.slice(-2) : child];
    return ['limb', a, c.clone().sub(a).normalize(), k];
  });
  const v = V(), d = V(), acc = V(), p = V();
  for (let i = 0; i < src.count; i++) {
    v.fromBufferAttribute(src, i); acc.set(0, 0, 0); let wsum = 0;
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(i, k); if (w <= 0) continue;
      const t = T[si.getComponent(i, k)];
      p.copy(v);
      if (t && t[0] === 'torso') {
        // 몸통: 세로축(x=0, z=0) 둘레 좌우·앞·뒤. 어깨 끝(|x| > 0.14)은 팔 뼈와 이어지게 덜
        const [kx, kf, kb] = t[3], fall = 1 - 0.6 * sstep(0.12, 0.2, Math.abs(v.x));
        p.x = v.x * (1 + (kx - 1) * fall);
        p.z = v.z * (1 + ((v.z > 0 ? kf : kb) - 1) * fall);
      } else if (t) {
        d.copy(v).sub(t[1]); const along = d.dot(t[2]);
        d.addScaledVector(t[2], -along);                 // 축에서 정점까지(수직 성분)
        p.copy(t[1]).addScaledVector(t[2], along).addScaledVector(d, t[3]);
      }
      acc.addScaledVector(p, w); wsum += w;
    }
    if (wsum > 0) acc.divideScalar(wsum); else acc.copy(v);
    out[i * 3] = acc.x; out[i * 3 + 1] = acc.y; out[i * 3 + 2] = acc.z;
  }
  return out;
}

// ---- 머리 모양
// 머리 껍질 좌표: th = 앞(+Z)에서 왼쪽(+X)으로 도는 각, s = 0(정수리) ~ 1(머리 가운데 높이), 1 넘으면 0.1m 단위로 아래로 늘어뜨림
function shellPt(I, th, s, off, out = V()) {
  if (s <= 1) {
    const ph = (1 - s) * Math.PI / 2, dir = V(Math.sin(th) * Math.cos(ph), Math.sin(ph), Math.cos(th) * Math.cos(ph));
    return out.copy(I.C).addScaledVector(dir, I.R(dir) + off);
  }
  const dir = V(Math.sin(th), 0, Math.cos(th)), r = I.R(dir) + off, k = 1 - 0.06 * Math.min(1, s - 1);   // 아래로 갈수록 살짝 안쪽
  return out.set(I.C.x + dir.x * r * k, I.C.y - (s - 1) * 0.1, I.C.z + dir.z * r * k);
}
const wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));
// 앞(0)~옆(π/2)~뒤(π) 사이를 이어 주는 값
const around = (th, front, side, back, a0 = 0.45, a1 = 1.35) => { const a = Math.abs(wrapA(th)); return a < Math.PI / 2 ? front + (side - front) * sstep(a0, a1, a) : side + (back - side) * sstep(1.8, 2.8, a); };

// 머리 모양별: bot(th) = 껍질 아래 끝 s, thick(th, s) = 머리(기본 머리카락 포함) 겉면에서 두께, part = 가르마
const STYLES = {
  crew: { bot: () => 0.58, thick: (th, s) => 0.01 * (1 - sstep(0.35, 0.58, s)) },
  fringe: {
    bot: th => around(th, 0.9, 0.8, 1.02) + (Math.abs(wrapA(th)) < 1.1 ? 0.07 * Math.abs(Math.sin(th * 13)) : 0),
    thick: (th, s) => 0.012 + 0.008 * sstep(0.5, 0.9, s) * (Math.abs(wrapA(th)) < 1.2 ? 1 : 0),
  },
  undercut: {
    bot: th => around(th, 0.6, 0.5, 0.52),
    thick: (th, s) => (0.014 + 0.012 * Math.max(0, Math.cos(th)) * sstep(0.05, 0.35, s)) * (1 - sstep(0.3, 0.6, s)) + 0.004,
  },
  bob: { bot: th => around(th, 0.7, 1.85, 1.95, 0.8, 1.45), thick: (th, s) => 0.007 + 0.022 * sstep(0.7, 1.8, s) },
  middle_part: {
    bot: th => { const a = Math.abs(wrapA(th)); return a < 0.5 ? 0.62 + 0.2 * sstep(0, 0.45, a) : around(th, 0.82, 2.35, 2.6, 0.85, 1.45); },
    thick: (th, s) => 0.011 + 0.014 * sstep(0.6, 2.2, s), part: true,
  },
  ponytail: { bot: th => around(th, 0.7, 1.02, 1.2), thick: () => 0.007, tail: 'low' },
  high_ponytail: { bot: th => around(th, 0.68, 0.98, 1.08), thick: () => 0.007, tail: 'high' },
  curly: { bot: th => around(th, 0.74, 0.86, 1.0), thick: () => 0.014, curls: true },
};
const NOSHELL = { bot: () => 0, thick: () => 0 };

// 기본 머리카락(정점 색 'hair') 색 손질: 짧게 친 머리는 피부가 비치게, 정수리 숱 적음, 옆을 짧게 친 머리
const _root = new THREE.Color('#463a30'), _ma = new THREE.Color(), _mb = new THREE.Color();
// 색 섞기는 화면(sRGB) 값으로: 선형 값으로 섞으면 검은 머리에 피부를 조금만 섞어도 갈색으로 밝아짐
function mixS(a, b, k, out) {
  _ma.copy(a).convertLinearToSRGB(); _mb.copy(b).convertLinearToSRGB();
  return out.copy(_ma.lerp(_mb, k)).convertSRGBToLinear();
}
export function capColor(style, x, y, z, hair, skin, out) {
  // 눈썹(머리카락과 같은 'hair' 부위): 밝은(탈색) 머리여도 눈썹은 어둡게
  if (z > 0.075 && y < 1.715) return hair.r + hair.g + hair.b > 1.8 ? mixS(hair, _root, 0.7, out) : out.copy(hair);
  let k = 0;
  if (style === 'buzz') k = 0.3;
  else if (style === 'crew') k = 0.25 * (1 - sstep(1.7, 1.74, y));
  else if (style === 'thin_short') { const r = Math.hypot(x, (z + 0.015) * 0.8); k = 0.38 * (1 - sstep(0.02, 0.055, r)) * sstep(1.77, 1.8, y); }
  else if (style === 'undercut') {   // 옆·뒤를 짧게 친 자리: 밝은(탈색) 머리라도 뿌리 색이 비치게
    k = 0.5 * (1 - sstep(1.71, 1.76, y)) * (1 - sstep(0.03, 0.07, z));
    if (k > 0) return mixS(skin, hair.r + hair.g + hair.b > 1.8 ? _root : hair, 0.62 + 0.38 * (1 - k / 0.5), out);
  }
  return mixS(hair, skin, k, out);
}

// 삼각형 목록 만들기 도우미 (위치·색, 인덱스 없음)
class Builder {
  constructor() { this.p = []; this.c = []; }
  tri(a, b, c, ca, cb = ca, cc = ca) { this.p.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z); for (const k of [ca, cb, cc]) this.c.push(k.r, k.g, k.b); }
  quad(a, b, c, d, ca, cb = ca, cc = ca, cd = ca) { this.tri(a, b, c, ca, cb, cc); this.tri(a, c, d, ca, cc, cd); }
  geo(smooth = true) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    if (smooth) { const m = mergeVerts(g); m.computeVertexNormals(); return m; }
    g.computeVertexNormals(); return g;
  }
}
// 같은 자리 정점을 하나로 (부드러운 음영)
function mergeVerts(g) {
  const p = g.attributes.position, c = g.attributes.color, map = new Map(), P = [], Cc = [], idx = [];
  for (let i = 0; i < p.count; i++) {
    const key = `${Math.round(p.getX(i) * 1e4)},${Math.round(p.getY(i) * 1e4)},${Math.round(p.getZ(i) * 1e4)},${Math.round(c.getX(i) * 50)}`;
    let j = map.get(key);
    if (j === undefined) { j = P.length / 3; map.set(key, j); P.push(p.getX(i), p.getY(i), p.getZ(i)); Cc.push(c.getX(i), c.getY(i), c.getZ(i)); }
    idx.push(j);
  }
  const m = new THREE.BufferGeometry();
  m.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); m.setAttribute('color', new THREE.Float32BufferAttribute(Cc, 3)); m.setIndex(idx);
  return m;
}

function hairShell(I, st, hair, skin, b) {
  const NC = 48, NR = 18, rows = [];
  const partC = mixS(hair, skin, 0.55, new THREE.Color());
  for (let j = 0; j < NC; j++) {
    const th = -Math.PI + 2 * Math.PI * j / NC, sb = st.bot(th), col = [];
    for (let i = 0; i <= NR; i++) { const s = sb * i / NR; col.push([shellPt(I, th, s, st.thick(th, s)), st.part && j === NC / 2 && s > 0.05 && s < 0.6 ? partC : hair]); }
    rows.push(col);
  }
  for (let j = 0; j < NC; j++) {
    const A = rows[j], Bc = rows[(j + 1) % NC];
    for (let i = 0; i < NR; i++) b.quad(A[i][0], A[i + 1][0], Bc[i + 1][0], Bc[i][0], A[i][1], A[i + 1][1], Bc[i + 1][1], Bc[i][1]);
  }
}
// 굵기가 변하는 관(꽁지머리): 점들, 반지름들
function taperTube(b, pts, radii, col, seg = 9) {
  const rings = [], up = V(0, 1, 0), t = V(), n1 = V(), n2 = V();
  for (let i = 0; i < pts.length; i++) {
    t.copy(pts[Math.min(i + 1, pts.length - 1)]).sub(pts[Math.max(i - 1, 0)]).normalize();
    n1.copy(Math.abs(t.y) > 0.9 ? V(1, 0, 0) : up).cross(t).normalize(); n2.crossVectors(t, n1);
    const ring = [];
    for (let k = 0; k < seg; k++) { const a = 2 * Math.PI * k / seg; ring.push(pts[i].clone().addScaledVector(n1, Math.cos(a) * radii[i]).addScaledVector(n2, Math.sin(a) * radii[i])); }
    rings.push(ring);
  }
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < seg; k++) { const k2 = (k + 1) % seg; b.quad(rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k], col); }
  const tip = pts[pts.length - 1].clone().addScaledVector(t, radii[radii.length - 1] * 1.5), last = rings[rings.length - 1];
  for (let k = 0; k < seg; k++) b.tri(last[k], last[(k + 1) % seg], tip, col);
}
const curve = (pts, n) => new THREE.CatmullRomCurve3(pts).getPoints(n);

function hairGeo(I, style, hair, skin) {
  const st = STYLES[style];
  if (!st) return null;
  const b = new Builder();
  hairShell(I, st, hair, skin, b);
  if (st.tail) {   // 묶은 자리(고무줄) + 꽁지
    const hi = st.tail === 'high', tie = shellPt(I, Math.PI, hi ? 0.32 : 0.95, 0.012);
    const P = hi
      ? [tie, tie.clone().add(V(0, 0.03, -0.045)), tie.clone().add(V(0, -0.03, -0.085)), tie.clone().add(V(0, -0.13, -0.085)), tie.clone().add(V(0, -0.24, -0.06))]
      : [tie, tie.clone().add(V(0, -0.035, -0.04)), tie.clone().add(V(0, -0.12, -0.05)), tie.clone().add(V(0, -0.22, -0.035))];
    const pts = curve(P, 14), radii = pts.map((_, i) => { const u = i / (pts.length - 1); return (hi ? 0.036 : 0.034) * (0.8 + 0.4 * Math.sin(Math.PI * Math.min(1, u * 1.6 + 0.15))) * (1 - 0.55 * u * u); });
    taperTube(b, pts, radii, hair);
    const band = new THREE.Color(hi ? '#e0306a' : '#2b2b2b'), tdir = pts[1].clone().sub(pts[0]).normalize();
    taperTube(b, [pts[0].clone().addScaledVector(tdir, -0.006), pts[0].clone().addScaledVector(tdir, 0.012)], [radii[0] * 0.9, radii[0] * 0.9], band, 10);
  }
  let g = b.geo();
  if (st.curls) {   // 곱슬: 작은 덩어리를 껍질 위에 고르게
    const c = new Builder(), ico = new THREE.IcosahedronGeometry(1, 1), ip = ico.attributes.position, N = 260, ga = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < N; i++) {
      const y = 1 - (i + 0.5) / N * 1.15, rr = Math.sqrt(Math.max(0, 1 - y * y)), th = wrapA(i * ga);
      const s = 1 - Math.asin(Math.max(-1, Math.min(1, y))) / (Math.PI / 2);
      if (s > st.bot(th) - 0.04) continue;
      const ctr = shellPt(I, th, s, 0.008), rad = 0.015 + 0.005 * ((i * 7) % 5) / 4, q = new THREE.Quaternion().setFromAxisAngle(V(rr, y, 0.3).normalize(), i);
      for (let k = 0; k < ip.count; k += 3) {
        const a = V().fromBufferAttribute(ip, k).applyQuaternion(q).multiplyScalar(rad).add(ctr), bb = V().fromBufferAttribute(ip, k + 1).applyQuaternion(q).multiplyScalar(rad).add(ctr), cc = V().fromBufferAttribute(ip, k + 2).applyQuaternion(q).multiplyScalar(rad).add(ctr);
        c.tri(a, bb, cc, hair);
      }
    }
    g = mergeGeos([g, c.geo(false)]);
  }
  return g;
}
function mergeGeos(list) {
  const out = new Builder();
  for (const g0 of list) {
    const g = g0.index ? g0.toNonIndexed() : g0, p = g.attributes.position, c = g.attributes.color, n = g.attributes.normal;
    out.p.push(...p.array); out.c.push(...c.array); (out.n ||= []).push(...n.array);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out.p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(out.c, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(out.n, 3));
  return g;
}

// ---- 소품
// 머리띠: 이마~뒤통수 띠. 머리 모양 껍질 위에
function headbandGeo(I, style, col) {
  const st = STYLES[style] || NOSHELL, b = new Builder(), NC = 48, rows = [];
  for (let j = 0; j < NC; j++) {
    const th = -Math.PI + 2 * Math.PI * j / NC, sc = around(th, 0.76, 0.78, 0.84), w = 0.075, ring = [];
    for (const s of [sc - w, sc - w * 0.6, sc + w * 0.6, sc + w]) {
      const edge = Math.abs(s - sc) > w * 0.9 ? 0.004 : 0.009, h = s < st.bot(th) ? st.thick(th, s) : 0;
      ring.push(shellPt(I, th, s, h + edge));
    }
    rows.push(ring);
  }
  for (let j = 0; j < NC; j++) { const A = rows[j], B = rows[(j + 1) % NC]; for (let i = 0; i < 3; i++) b.quad(A[i], A[i + 1], B[i + 1], B[i], col); }
  return b.geo();
}
// 머리핀: 왼쪽 옆머리 위 작은 막대 두 개
function hairpinGeo(I, style, col) {
  const st = STYLES[style] || NOSHELL, g = [];
  for (const [th, s] of [[1.0, 0.56], [1.12, 0.6]]) {
    const h = s < st.bot(th) ? st.thick(th, s) : 0, p = shellPt(I, th, s, h + 0.003), p2 = shellPt(I, th + 0.25, s - 0.04, h + 0.003);
    const box = new THREE.BoxGeometry(0.008, 0.005, p.distanceTo(p2) + 0.01), m = new THREE.Matrix4().lookAt(p2, p, V(0, 1, 0));
    m.setPosition(p.clone().add(p2).multiplyScalar(0.5)); box.applyMatrix4(m);
    const c = new Float32Array(box.attributes.position.count * 3); for (let i = 0; i < c.length; i += 3) { c[i] = col.r; c[i + 1] = col.g; c[i + 2] = col.b; }
    box.setAttribute('color', new THREE.BufferAttribute(c, 3)); box.deleteAttribute('uv'); g.push(box);
  }
  return mergeGeos(g);
}
// 팔·다리 띠 (손목 밴드, 무릎 보호대): 뼈 축 a→c 의 t 자리, 길이 len, 살 위 두께 th. pad: 앞쪽(+Z)을 더 두껍게
function sleeveGeo(pos, a, c, t, len, th, col, pad = 0) {
  const ax = c.clone().sub(a), L = ax.length(); ax.divideScalar(L);
  const ctr = a.clone().addScaledVector(ax, L * t);
  // 그 자리 살 반지름 (축 둘레 방향별 최대): 16 방향
  const n1 = V(0, 0, 1).addScaledVector(ax, -ax.z).normalize(), n2 = V().crossVectors(ax, n1), NS = 16, rad = new Array(NS).fill(0), v = V();
  for (let i = 0; i < pos.length; i += 3) {
    v.set(pos[i], pos[i + 1], pos[i + 2]).sub(ctr); const al = v.dot(ax);
    if (Math.abs(al) > len * 0.6) continue;
    v.addScaledVector(ax, -al); const r = v.length(); if (r > 0.12) continue;
    const k = ((Math.round(Math.atan2(v.dot(n2), v.dot(n1)) / (2 * Math.PI) * NS) % NS) + NS) % NS;
    rad[k] = Math.max(rad[k], r);
  }
  const rs = rad.map((r, k) => Math.max(r, (rad[(k + 1) % NS] + rad[(k + NS - 1) % NS]) / 2) || 0.04);
  const b = new Builder(), prof = [[-0.5, 0.35], [-0.42, 1], [0.42, 1], [0.5, 0.35]], rings = prof.map(([u, e]) => rs.map((r, k) => {
    const a2 = 2 * Math.PI * k / NS, cs = Math.cos(a2), sn = Math.sin(a2), extra = th * e + pad * e * Math.max(0, cs) ** 2;
    return ctr.clone().addScaledVector(ax, u * len).addScaledVector(n1, cs * (r + extra)).addScaledVector(n2, sn * (r + extra));
  }));
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < NS; k++) { const k2 = (k + 1) % NS; b.quad(rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k], col); }
  return b.geo();
}

// 모든 가중치를 한 뼈에
function rigid(g, bone) {
  const n = g.attributes.position.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { si[i * 4] = bone; sw[i * 4] = 1; }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  return g;
}
// 가장 가까운 몸 정점의 가중치를 그대로 (관절에서 살과 같이 굽고 비틀림)
function nearestSkin(g, base, pos, near) {
  const p = g.attributes.position, n = p.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  const bsi = base.geo.attributes.skinIndex, bsw = base.geo.attributes.skinWeight, cand = [];
  for (let i = 0; i < pos.length; i += 3) { const dx = pos[i] - near.x, dy = pos[i + 1] - near.y, dz = pos[i + 2] - near.z; if (dx * dx + dy * dy + dz * dz < 0.04) cand.push(i / 3); }
  for (let i = 0; i < n; i++) {
    let best = cand[0], bd = Infinity;
    for (const j of cand) { const dx = pos[j * 3] - p.getX(i), dy = pos[j * 3 + 1] - p.getY(i), dz = pos[j * 3 + 2] - p.getZ(i), d = dx * dx + dy * dy + dz * dz; if (d < bd) { bd = d; best = j; } }
    for (let k = 0; k < 4; k++) { si[i * 4 + k] = bsi.getComponent(best, k); sw[i * 4 + k] = bsw.getComponent(best, k); }
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  return g;
}

// 덧붙일 스킨 메시 목록: [{ geo, kind: 'hair'|'acc'|'gold' }]
//   pos: 체격을 바꾼 휴식 자세 정점(없으면 원래), hair/skin: THREE.Color
export function lookParts(base, skeleton, look, pos, hair, skin) {
  const I = info(base, skeleton), out = [], P = pos || base.geo.attributes.position.array, acc = look.acc || [];
  const hg = hairGeo(I, look.hair, hair, skin);
  if (hg) out.push({ geo: rigid(hg, I.bi.head), kind: 'hair' });
  if (acc.includes('headband')) out.push({ geo: rigid(headbandGeo(I, look.hair, new THREE.Color('#f2f2f2')), I.bi.head), kind: 'acc' });
  if (acc.includes('hairpin')) out.push({ geo: rigid(hairpinGeo(I, look.hair, new THREE.Color('#ffc93c')), I.bi.head), kind: 'acc' });
  for (const [name, kind, col] of [['wristband', 'acc', '#f2f2f2'], ['gold_wristband', 'gold', '#d4a63a']]) {
    if (!acc.includes(name)) continue;
    const a = I.bp.forearm_R, c = I.bp.hand_R, g = sleeveGeo(P, a, c, 0.8, 0.05, 0.008, new THREE.Color(col));
    out.push({ geo: nearestSkin(g, base, P, a.clone().lerp(c, 0.8)), kind });
  }
  if (acc.includes('kneepad')) for (const s of ['L', 'R']) {
    const a = I.bp[`thigh_${s}`], c = I.bp[`shin_${s}`], g = sleeveGeo(P, a, c, 0.98, 0.12, 0.007, new THREE.Color('#25272d'), 0.014);
    out.push({ geo: nearestSkin(g, base, P, c), kind: 'acc' });
  }
  return out;
}
