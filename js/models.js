// 절차적(코드 생성) 3D 모델: 실제 크기의 깃털 셔틀콕, BWF 규격 대회용 네트
// 외부 에셋 없이 캔버스 텍스처와 BufferGeometry로만 만든다. 단위는 미터.
//
// ── 내보내는 함수 ─────────────────────────────────────────────
// makeShuttle(opts?) → THREE.Group
//   opts = { tapeColor = '#1d3f9a', threadColor = '#2b2f38', castShadow = true }
//   · 원점 = 코르크 밑면(깃털이 꽂히는 면)의 중심. 무게중심(코르크 쪽)과 가깝다.
//   · 로컬 +Z = 코르크 끝(비행 방향). 코르크 꼭지 z ≈ +0.024, 깃털 끝(열린 쪽) z ≈ −0.066.
//     → 게임에서 group.lookAt(위치 + 속도) 하면 코르크가 앞을 향한다.
//   · 코르크 지름 26.4 mm, 스커트 열린 쪽 지름 ≈ 66 mm, 깃털 노출 길이 ≈ 70 mm, 전체 길이 ≈ 90 mm.
//   · 삼각형 ≈ 2.1k, 메시 7개(그리기 호출 7회). 지오메트리·재질·텍스처는 모든 셔틀이 공유(여러 개 만들어도 가벼움).
//
// makeNet(opts?) → THREE.Group (월드 좌표 그대로 배치됨: x = 코트 길이 방향, z = 코트 폭, y = 위)
//   opts = { x = 6.7, halfWidth = 3.05, topY = 1.55, centerTopY = 1.524, depth = 0.76,
//            cell = 0.019, postColor = '#f3c300', castShadow = true }
//   · 그물은 x 위치의 YZ 평면, 기둥은 z = ±halfWidth(복식 사이드라인) 위, 높이 topY.
//   · 위 테이프: 흰색 75 mm, 코드(줄) 위로 접힘. 가운데 처짐 topY − centerTopY(기본 2.6 cm).
//   · 그물: 짙은 검정, 정사각 구멍 cell(기본 19 mm). 반투명 캔버스 텍스처 + 밉맵 → 멀리서도 '얇은 검은 망'으로 보임.
//   · group.userData = { mesh, tapes, posts } (필요하면 개별 조정용)
//   · 삼각형 ≈ 3.2k (대부분 기둥 받침), 메시 27개. 그물면은 transparent + depthWrite:false, renderOrder 2.
//   · 그물면은 그림자를 드리우지 않음(테이프·기둥만 castShadow).
// ────────────────────────────────────────────────────────────
import * as THREE from 'three';

const TAU = Math.PI * 2;
// 시드 고정 난수(텍스처가 매번 같게)
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// ================================================================
// 셔틀콕
// ================================================================
const SH = {
  N: 16,               // 깃털 수
  corkR: 0.0132,       // 코르크 반지름 (지름 26.4 mm)
  corkLen: 0.024,      // 코르크 길이(밑면→꼭지)
  baseR: 0.0105,       // 깃털이 꽂히는 원의 반지름
  baseZ: 0.002,        // 깃털 뿌리(코르크 안쪽)
  topR: 0.033,         // 열린 쪽 반지름 (지름 66 mm)
  topZ: -0.066,        // 열린 쪽 z
  vane0: 0.27,         // 깃(날개면)이 시작되는 위치 (깃털 길이 비율)
  overlap: 1.45,       // 깃 폭 / 깃털 간격 (1 초과분만큼 이웃과 겹침)
  shingle: 0.08,       // 기와처럼 겹치도록 깃을 비트는 정도 (반지름 오프셋 / 호 길이)
};
const lerp = (a, b, t) => a + (b - a) * t;
// 깃털 길이 비율 t에서 원뿔 반지름·z (끝으로 갈수록 살짝 볼록하게 벌어짐)
const skirtR = t => lerp(SH.baseR, SH.topR, t) + 0.0011 * Math.sin(Math.PI * t);
const skirtZ = t => lerp(SH.baseZ, SH.topZ, t);

// 거위 깃털 한 장 텍스처 (알파 = 깃 윤곽)
function featherTexture() {
  const W = 128, H = 256, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  // v(0=깃 시작, 1=끝) 에서의 깃 반폭(0~0.5, 캔버스 폭 비율)
  const halfW = v => {
    const s = Math.min(1, v / 0.4), base = 0.05 + 0.45 * Math.sqrt(s * s * (3 - 2 * s));   // 아래는 깃대로 가늘게 모임
    const cap = v > 0.8 ? Math.sqrt(Math.max(0, 1 - ((v - 0.8) / 0.2) ** 2)) : 1;   // 둥글게 다듬은 끝
    return base * (0.35 + 0.65 * cap) * (v > 0.995 ? 0 : 1);
  };
  const path = new Path2D();
  const steps = 64;
  for (let i = 0; i <= steps; i++) { const v = i / steps; path[i ? 'lineTo' : 'moveTo'](W * (0.5 - halfW(v)), H * (1 - v)); }
  for (let i = steps; i >= 0; i--) { const v = i / steps; path.lineTo(W * (0.5 + halfW(v)), H * (1 - v)); }
  path.closePath();
  // 바탕: 아주 옅은 상아색 → 끝으로 갈수록 순백
  const grad = g.createLinearGradient(0, H, 0, 0);
  grad.addColorStop(0, '#e9e6de'); grad.addColorStop(0.35, '#f7f6f2'); grad.addColorStop(1, '#ffffff');
  g.fillStyle = grad; g.fill(path);
  g.save(); g.clip(path);
  // 깃가지(barb): 깃대에서 바깥·위쪽으로 비스듬한 가는 결
  g.lineWidth = 1;
  for (let y = -40; y < H + 40; y += 3) {
    const a = 0.05 + 0.06 * Math.random();
    g.strokeStyle = `rgba(150,150,140,${a})`;
    g.beginPath(); g.moveTo(W / 2, y); g.lineTo(0, y - 26); g.moveTo(W / 2, y); g.lineTo(W, y - 26); g.stroke();
  }
  g.restore();
  // 가장자리 깃가지가 갈라진 자국(작은 홈)
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 5; i++) {
    const v = 0.15 + Math.random() * 0.75, side = Math.random() < 0.5 ? -1 : 1;
    const x = W * (0.5 + side * halfW(v)), y = H * (1 - v);
    g.beginPath(); g.moveTo(x, y); g.lineTo(x - side * (3 + Math.random() * 4), y + 4); g.lineTo(x, y + 2); g.fill();
  }
  // 깃 아랫부분 알파를 살짝 낮춰 비침 효과
  const fade = g.createLinearGradient(0, H, 0, H * 0.82);
  fade.addColorStop(0, 'rgba(0,0,0,0.45)'); fade.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = fade; g.fillRect(0, H * 0.8, W, H * 0.2);
  g.globalCompositeOperation = 'source-over';
  // 깃대(rachis): 가운데 상아색 줄, 끝으로 갈수록 가늘게
  g.fillStyle = 'rgba(214,206,186,0.9)';
  g.beginPath(); g.moveTo(W / 2 - 2.2, H); g.lineTo(W / 2 + 2.2, H); g.lineTo(W / 2 + 0.5, H * 0.03); g.lineTo(W / 2 - 0.5, H * 0.03); g.fill();
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// 코르크 밑면(스커트 안쪽에서 보이는 면) 텍스처
function corkFaceTexture() {
  const S = 128, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d');
  g.fillStyle = '#d8c6a2'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 900; i++) {   // 코르크 알갱이
    g.fillStyle = `rgba(${90 + Math.random() * 60 | 0},${70 + Math.random() * 40 | 0},40,${0.12 + Math.random() * 0.2})`;
    g.fillRect(Math.random() * S, Math.random() * S, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
  g.fillStyle = 'rgba(245,243,236,0.85)'; g.beginPath(); g.arc(S / 2, S / 2, S * 0.17, 0, TAU); g.fill();   // 가운데 둥근 스티커
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// 16장의 깃(날개면)을 하나의 지오메트리로: 원뿔 둘레를 따라 휘고, 이웃과 기와처럼 겹침
function vaneGeometry() {
  const { N, overlap, shingle, vane0 } = SH, NU = 5, NV = 7;
  const dTh = TAU / N, half = dTh * overlap / 2;
  const pos = [], uv = [], idx = [];
  for (let f = 0; f < N; f++) {
    const th0 = f * dTh, start = pos.length / 3;
    for (let j = 0; j <= NV; j++) {
      const v = j / NV, t = lerp(vane0, 1, v), R = skirtR(t), z = skirtZ(t);
      for (let i = 0; i <= NU; i++) {
        const u = i / NU, a = (u * 2 - 1) * half, s = a * R;          // s = 깃 가운데에서의 호 길이
        const r = R + shingle * s + 0.00025;                            // 한쪽 가장자리는 바깥, 반대쪽은 안쪽 → 겹침
        const th = th0 + a;
        pos.push(r * Math.cos(th), r * Math.sin(th), z); uv.push(u, v);
      }
    }
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
      const a = start + j * (NU + 1) + i, b = a + 1, c = a + NU + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx); geo.computeVertexNormals();
  return geo;
}

// 깃대(quill) 16개: 코르크에서 바깥으로 뻗는 가는 사각기둥(끝으로 갈수록 가늘게)
function quillGeometry() {
  const { N } = SH, pos = [], idx = [], SEG = 3;
  for (let f = 0; f < N; f++) {
    const th = f * TAU / N, c = Math.cos(th), s = Math.sin(th), start = pos.length / 3;
    for (let j = 0; j <= SEG; j++) {
      const t = lerp(0, 0.985, j / SEG), R = skirtR(t) - 0.0006, z = skirtZ(t);
      const w = lerp(0.0007, 0.00025, j / SEG), d = lerp(0.0006, 0.0002, j / SEG);
      // 단면(마름모): 접선 방향 ±w, 반지름 방향 ±d
      for (const [tw, rd] of [[w, 0], [0, d], [-w, 0], [0, -d]]) {
        const r = R + rd;
        pos.push(r * c - tw * s, r * s + tw * c, z);
      }
    }
    for (let j = 0; j < SEG; j++) for (let k = 0; k < 4; k++) {
      const a = start + j * 4 + k, b = start + j * 4 + (k + 1) % 4, a2 = a + 4, b2 = b + 4;
      idx.push(a, b, a2, b, b2, a2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx); geo.computeVertexNormals();
  return geo;
}

// 깃털을 묶는 실 한 줄: 겹친 깃의 바깥면(톱니 모양)을 따라 도는 얇은 띠
function threadGeometry(t) {
  const { N, overlap, shingle } = SH, dTh = TAU / N, R = skirtR(t), z = skirtZ(t);
  const hi = overlap / 2, lo = hi - 1;   // 깃 하나가 맨 위로 드러나는 구간(간격 단위)
  const pts = [];
  for (let f = 0; f < N; f++) for (const k of [lo, lo * 0.5 + hi * 0.5, hi]) {
    const a = k * dTh, r = R + shingle * a * R + 0.0007;
    pts.push([r, f * dTh + a]);
  }
  const W = 0.00022, slope = (SH.topR - SH.baseR) / (SH.baseZ - SH.topZ);   // 원뿔 경사를 따라 띠 폭을 둠
  const pos = [], idx = [];
  pts.forEach(([r, th], i) => {
    for (const sg of [-1, 1]) {
      const rr = r - sg * W * slope, zz = z + sg * W;
      pos.push(rr * Math.cos(th), rr * Math.sin(th), zz);
    }
    const n = pts.length, a = i * 2, b = ((i + 1) % n) * 2;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx); geo.computeVertexNormals();
  return geo;
}

// 코르크: 평평한 밑면 → 원통 → 살짝 납작한 반구 (흰 PU 가죽으로 감싼 모양)
function corkGeometry() {
  const { corkR: R, corkLen: L } = SH, cyl = 0.011, pts = [];
  pts.push(new THREE.Vector2(R * 0.96, -0.001), new THREE.Vector2(R, 0.0003), new THREE.Vector2(R, cyl));
  for (let i = 1; i <= 7; i++) { const a = (i / 7) * Math.PI / 2; pts.push(new THREE.Vector2(Math.max(1e-4, R * Math.cos(a)), cyl + (L - cyl) * Math.sin(a))); }
  const geo = new THREE.LatheGeometry(pts, 20);
  geo.rotateX(Math.PI / 2);          // 레이스 축(Y) → Z
  return geo;
}

let SHARED = null;
function shuttleShared() {
  if (SHARED) return SHARED;
  const ftex = featherTexture();
  SHARED = {
    vane: vaneGeometry(),
    quill: quillGeometry(),
    threads: [threadGeometry(0.36), threadGeometry(0.6)],
    cork: corkGeometry(),
    corkFace: new THREE.CircleGeometry(SH.corkR * 0.95, 20).rotateY(Math.PI).translate(0, 0, -0.001),
    tape: new THREE.CylinderGeometry(SH.corkR + 0.0003, SH.corkR + 0.0003, 0.0032, 24, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.0012),
    // 깃: 살짝 비치는 흰색, 양면. 뒤쪽 빛이 비치는 느낌을 위해 약한 자체발광
    featherMat: new THREE.MeshStandardMaterial({
      map: ftex, color: '#ffffff', roughness: 0.78, metalness: 0, side: THREE.DoubleSide,
      transparent: true, opacity: 0.94, alphaTest: 0.35, emissive: '#ffffff', emissiveIntensity: 0.1,
    }),
    quillMat: new THREE.MeshStandardMaterial({ color: '#efe9da', roughness: 0.5 }),
    corkMat: new THREE.MeshStandardMaterial({ color: '#f6f6f3', roughness: 0.55 }),
    corkFaceMat: new THREE.MeshStandardMaterial({ map: corkFaceTexture(), roughness: 0.9 }),
    tapeMats: new Map(), threadMats: new Map(),
  };
  return SHARED;
}
const cachedMat = (map, color, make) => { if (!map.has(color)) map.set(color, make(color)); return map.get(color); };

export function makeShuttle(opts = {}) {
  const { tapeColor = '#1d3f9a', threadColor = '#2b2f38', castShadow = true } = opts;
  const S = shuttleShared();
  const g = new THREE.Group();
  g.name = 'shuttle';
  const add = (geo, mat, ro = 0) => { const m = new THREE.Mesh(geo, mat); m.castShadow = castShadow; m.renderOrder = ro; g.add(m); return m; };
  add(S.cork, S.corkMat);
  add(S.corkFace, S.corkFaceMat);
  add(S.tape, cachedMat(S.tapeMats, tapeColor, c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.4, side: THREE.DoubleSide })));
  add(S.quill, S.quillMat);
  const tm = cachedMat(S.threadMats, threadColor, c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, side: THREE.DoubleSide }));
  for (const tg of S.threads) add(tg, tm);
  add(S.vane, S.featherMat, 1);
  return g;
}

// ================================================================
// 네트 (BWF 규격: 깊이 760 mm, 구멍 15~20 mm, 위 테이프 75 mm, 기둥 1.55 m)
// ================================================================

// 그물 타일 텍스처: 4×4 칸, 매듭 포함. 밉맵을 직접 만들어 멀리서도 선 덮임 비율(어두운 정도)이 유지되게 한다.
function netTexture() {
  const CELLS = 4, levels = [];
  const draw = (S, cordPx) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = S;
    const g = cv.getContext('2d'), c = S / CELLS;
    g.clearRect(0, 0, S, S);
    if (S <= CELLS) {   // 아주 작은 밉: 평균 색(어두운 반투명)
      g.fillStyle = `rgba(16,16,18,${Math.min(1, cordPx)})`; g.fillRect(0, 0, S, S); return cv;
    }
    g.fillStyle = 'rgba(18,18,20,1)';
    for (let k = 0; k < CELLS; k++) {
      const p = k * c;
      g.fillRect(p - cordPx / 2, 0, cordPx, S); g.fillRect(0, p - cordPx / 2, S, cordPx);
      if (p === 0) { g.fillRect(S - cordPx / 2, 0, cordPx, S); g.fillRect(0, S - cordPx / 2, S, cordPx); }
    }
    if (S >= 64) {
      // 가장 큰 단계: 줄을 칸마다 살짝 흔들어 그려 손으로 짠 그물 느낌 + 매듭
      g.clearRect(0, 0, S, S);
      const rnd = mulberry(7), jit = () => (rnd() - 0.5) * cordPx * 0.35;
      const knots = [];
      for (let i = 0; i <= CELLS; i++) { knots[i] = []; for (let j = 0; j <= CELLS; j++) knots[i][j] = [i * c + (i % CELLS ? jit() : 0), j * c + (j % CELLS ? jit() : 0)]; }
      const seg = (a, b, w, col) => {
        g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round';
        const mx = (a[0] + b[0]) / 2 + jit() * 0.6, my = (a[1] + b[1]) / 2 + jit() * 0.6;
        g.beginPath(); g.moveTo(a[0], a[1]); g.quadraticCurveTo(mx, my, b[0], b[1]); g.stroke();
      };
      for (const [w, col] of [[cordPx, 'rgb(20,20,22)'], [cordPx * 0.3, 'rgb(62,62,68)']]) {   // 줄 + 꼬임 하이라이트
        for (let i = 0; i <= CELLS; i++) for (let j = 0; j < CELLS; j++) seg(knots[i][j], knots[i][j + 1], w * (0.9 + rnd() * 0.2), col);
        for (let j = 0; j <= CELLS; j++) for (let i = 0; i < CELLS; i++) seg(knots[i][j], knots[i + 1][j], w * (0.9 + rnd() * 0.2), col);
      }
      g.fillStyle = 'rgb(12,12,14)';
      for (let i = 0; i <= CELLS; i++) for (let j = 0; j <= CELLS; j++) {
        const [kx, ky] = knots[i][j];
        g.save(); g.translate(kx, ky); g.rotate(0.6 + rnd() * 0.3);
        g.beginPath(); g.ellipse(0, 0, cordPx * 1.25, cordPx * 0.9, 0, 0, TAU); g.fill(); g.restore();
      }
    }
    return cv;
  };
  // 0단계: 256px(칸당 64px, 줄 굵기 ≈ 2 mm). 작아질수록 줄을 상대적으로 굵게 → 평균 덮임 ≈ 30% 유지
  let S = 256, cord = 4.6;
  while (S >= 1) {
    if (S <= 4) levels.push(draw(S, 0.26));
    else levels.push(draw(S, Math.max(cord, (S / CELLS) * 0.12)));
    S /= 2; cord /= 2;
  }
  const t = new THREE.CanvasTexture(levels[0]);
  t.mipmaps = levels; t.generateMipmaps = false;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace;
  t.userData.tileCells = CELLS;
  return t;
}

// 테이프 천 텍스처: 옅은 직물 결 + 아랫단 박음질 (u = 단면 방향 0~1, v = 길이 0.1 m 반복)
function tapeTexture(base, stitch) {
  const W = 128, H = 64, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'), rnd = mulberry(3);
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(0,0,0,${0.02 + rnd() * 0.03})`; g.fillRect(rnd() * W, rnd() * H, 1, 2 + rnd() * 3); }
  g.strokeStyle = stitch; g.lineWidth = 1; g.setLineDash([3, 2]);
  // 테이프 아랫단에서 약 8 mm 위 박음질
  for (const u of [0.05, 0.95]) { g.beginPath(); g.moveTo(u * W, 0); g.lineTo(u * W, H); g.stroke(); }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// 줄(코드) 위로 접힌 테이프: z 방향으로 뻗고, 단면은 U자. yAt(z) = 그 지점의 테이프 꼭대기 높이
function foldedTape(zs, yAt, h, rr, flip) {
  const prof = [];   // 단면 (x, y): 꼭대기 기준
  prof.push([rr, -h], [rr, -rr]);
  for (let i = 1; i < 6; i++) { const a = (i / 6) * Math.PI; prof.push([rr * Math.cos(a), -rr + rr * Math.sin(a)]); }
  prof.push([-rr, -rr], [-rr, -h]);
  const pos = [], uv = [], idx = [], P = prof.length;
  // u = 단면을 따라 잰 길이 비율(박음질 위치를 실제 mm로 맞추기 위함)
  const acc = [0];
  for (let i = 1; i < P; i++) acc.push(acc[i - 1] + Math.hypot(prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]));
  const total = acc[P - 1];
  zs.forEach((z, j) => {
    const y0 = yAt(z);
    prof.forEach(([x, y], i) => { pos.push(x, flip ? y0 - y : y0 + y, z); uv.push(acc[i] / total, z / 0.1); });
  });
  for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < P - 1; i++) {
    const a = j * P + i, b = a + 1, c = a + P, d = c + 1;
    if (flip) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx); geo.computeVertexNormals();
  return geo;
}

// 기둥 받침(무게추가 든 상자): 둥근 모서리 사각형을 위로 돌출
function postBaseGeometry(lenZ, widX, h) {
  const r = 0.05, s = new THREE.Shape(), x0 = -widX / 2, x1 = widX / 2, z0 = -lenZ / 2, z1 = lenZ / 2;
  s.moveTo(x0 + r, z0); s.lineTo(x1 - r, z0); s.quadraticCurveTo(x1, z0, x1, z0 + r); s.lineTo(x1, z1 - r);
  s.quadraticCurveTo(x1, z1, x1 - r, z1); s.lineTo(x0 + r, z1); s.quadraticCurveTo(x0, z1, x0, z1 - r);
  s.lineTo(x0, z0 + r); s.quadraticCurveTo(x0, z0, x0 + r, z0);
  const geo = new THREE.ExtrudeGeometry(s, { depth: h - 0.02, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.012, bevelSegments: 2, curveSegments: 3 });
  geo.rotateX(-Math.PI / 2);   // 셰이프 평면(XY) → XZ, 돌출 방향 → +Y
  geo.translate(0, 0.01, 0);
  return geo;
}

export function makeNet(opts = {}) {
  const {
    x = 6.7, halfWidth = 3.05, topY = 1.55, centerTopY = 1.524, depth = 0.76, cell = 0.019,
    postColor = '#f3c300', castShadow = true,
  } = opts;
  const g = new THREE.Group(); g.name = 'net';
  const postR = 0.024, hw = halfWidth - postR - 0.004;   // 그물은 기둥 안쪽면까지
  const sag = topY - centerTopY;
  const yTop = z => topY - sag * (1 - (z / halfWidth) ** 2);   // 포물선 처짐
  const NZ = 40, zs = Array.from({ length: NZ + 1 }, (_, i) => -hw + (2 * hw * i) / NZ);

  // ---- 그물면
  const tex = netTexture(), tile = cell * tex.userData.tileCells;
  {
    const pos = [], uv = [], idx = [], ROWS = 2;
    zs.forEach(z => {
      const y0 = yTop(z) - 0.068;   // 위 테이프 아랫단 바로 위에서 시작
      for (let r = 0; r <= ROWS; r++) {
        const d = (r / ROWS) * (depth - 0.068 - 0.01), y = y0 - d;
        pos.push(0, y, z); uv.push((z + hw) / tile, (depth - 0.068 - d) / tile);
      }
    });
    for (let j = 0; j < NZ; j++) for (let r = 0; r < ROWS; r++) {
      const a = j * (ROWS + 1) + r, b = a + 1, c = a + ROWS + 1, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx); geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.9, metalness: 0,
    }));
    mesh.position.x = x; mesh.renderOrder = 2; g.add(mesh); g.userData.mesh = mesh;
  }

  // ---- 테이프: 위(흰색 75 mm, 코드 위로 접힘), 아래(짙은 색 얇은 테이프), 양옆(흰색 세로 테이프)
  const white = new THREE.MeshStandardMaterial({ map: tapeTexture('#fafaf7', 'rgba(160,160,160,0.45)'), roughness: 0.65, side: THREE.DoubleSide });
  const dark = new THREE.MeshStandardMaterial({ color: '#1a1a1d', roughness: 0.8, side: THREE.DoubleSide });
  const tapes = [];
  const top = new THREE.Mesh(foldedTape(zs, yTop, 0.075, 0.0045), white);
  const bottom = new THREE.Mesh(foldedTape(zs, z => yTop(z) - depth, 0.02, 0.003, true), dark);
  for (const m of [top, bottom]) { m.position.x = x; m.castShadow = castShadow; g.add(m); tapes.push(m); }
  for (const sz of [-1, 1]) {
    const side = new THREE.Mesh(new THREE.BoxGeometry(0.007, depth - 0.07, 0.03), white);
    side.position.set(x, topY - 0.07 - (depth - 0.07) / 2, sz * (hw - 0.015)); side.castShadow = castShadow;
    g.add(side); tapes.push(side);
  }
  g.userData.tapes = tapes;

  // ---- 기둥 + 무게 받침 (대회용: 노란 기둥, 노란 받침 상자)
  const postMat = new THREE.MeshStandardMaterial({ color: postColor, roughness: 0.42, metalness: 0.15 });
  const blackMat = new THREE.MeshStandardMaterial({ color: '#16171a', roughness: 0.6 });
  const cableMat = new THREE.MeshStandardMaterial({ color: '#2a2a2e', roughness: 0.4, metalness: 0.6 });
  const baseH = 0.14, baseLen = 0.82, baseW = 0.46;
  const baseGeo = postBaseGeometry(baseLen, baseW, baseH);
  const posts = [];
  for (const sz of [-1, 1]) {
    const p = new THREE.Group(); p.position.set(x, 0, sz * halfWidth); g.add(p); posts.push(p);
    const add = (geo, mat, px, py, pz) => { const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); m.castShadow = castShadow; m.receiveShadow = true; p.add(m); return m; };
    // 받침: 기둥이 코트 쪽 끝에 서고 상자는 코트 바깥으로 뻗음
    add(baseGeo, postMat, 0, 0, sz * (baseLen / 2 - 0.08));
    add(new THREE.BoxGeometry(baseW - 0.02, 0.012, baseLen - 0.02), blackMat, 0, 0.006, sz * (baseLen / 2 - 0.08));   // 고무 바닥
    add(new THREE.CylinderGeometry(0.036, 0.05, 0.09, 20), postMat, 0, baseH + 0.045, 0);                              // 기둥 칼라
    add(new THREE.CylinderGeometry(postR, postR, topY - baseH, 20), postMat, 0, baseH + (topY - baseH) / 2, 0);        // 기둥
    add(new THREE.CylinderGeometry(postR + 0.003, postR + 0.003, 0.03, 20), blackMat, 0, topY + 0.005, 0);             // 위 캡
    // 줄 당김 장치(바깥쪽 윈치)와 고정 줄
    add(new THREE.BoxGeometry(0.035, 0.07, 0.03), blackMat, 0, 1.0, sz * (postR + 0.012));
    add(new THREE.CylinderGeometry(0.004, 0.004, 0.06, 8).rotateX(Math.PI / 2), blackMat, 0, 1.0, sz * (postR + 0.045));
    const cab = add(new THREE.CylinderGeometry(0.0022, 0.0022, topY - 1.0, 6), cableMat, 0, (topY + 1.0) / 2, sz * (postR + 0.004));
    cab.castShadow = false;
    // 그물 옆 끝을 기둥에 묶는 끈(3군데)
    for (const yy of [topY - 0.25, topY - 0.5, topY - depth + 0.02]) add(new THREE.TorusGeometry(postR + 0.004, 0.0025, 4, 16).rotateX(Math.PI / 2), dark, 0, yy, 0);
  }
  g.userData.posts = posts;
  return g;
}
