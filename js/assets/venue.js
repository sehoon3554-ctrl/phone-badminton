// 경기장 구조물 glb(blender/venue.py 로 만듦)를 불러와 게임 좌표의 Object3D 로 돌려주는 모듈
// 좌표: x = 코트 길이(0→13.4, 네트 x=6.7), y = 위, z = 코트 폭(±3.05), 미터
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const DEF = { COURT: 13.4, HALF_W: 3.05, NET_X: 6.7 };

// 관중석 배치 — blender/venue.py 의 STANDS 와 반드시 같아야 함 (arena.js 의 stand() 호출과 같은 값)
function standDefs({ COURT, HALF_W }) {
  const BX0 = -4.2, BX1 = COURT + 3.8, BZ = HALF_W + 3.2;
  return [
    { cx: COURT / 2, cz: -BZ, len: BX1 - BX0 + 4, rotY: Math.PI, rows: 11, d0: 3.0, aisles: [-6.5, 6.5] },   // 왼쪽(주심 쪽)
    { cx: COURT / 2, cz: BZ, len: BX1 - BX0 + 4, rotY: 0, rows: 11, d0: 3.0, aisles: [-6.5, 6.5] },          // 오른쪽
    { cx: BX1, cz: 0, len: BZ * 2 + 4, rotY: Math.PI / 2, rows: 11, d0: 4.0, aisles: [-4.5, 4.5] },          // 먼 쪽 끝
  ];
}
const AISLE_W = 1.2, ROW_D = 0.85, ROW_H = 0.45, ROW_H0 = 1.6, SEAT_PITCH = 0.55;

export async function loadVenue(opts = {}) {
  const C = { ...DEF, ...opts };
  const base = opts.base || new URL('../../assets/models/', import.meta.url).href;
  const loader = new GLTFLoader();
  const names = ['court', 'umpire_chair', 'judge_chair', 'seat', 'stands', 'board_frame'];
  const g = Object.fromEntries(await Promise.all(names.map(async n => [n, (await loader.loadAsync(base + n + '.glb')).scene])));
  const meshes = root => { const a = []; root.traverse(o => { if (o.isMesh) a.push(o); }); return a; };

  // ---- 코트 재질 손보기: 라인은 매트 위 3mm → 깊이 싸움 방지 polygonOffset, 매트 텍스처 이방성 필터
  for (const m of meshes(g.court)) {
    m.receiveShadow = true;
    const mat = m.material;
    if (mat.map) { mat.map.anisotropy = 8; mat.map.colorSpace = THREE.SRGBColorSpace; }
    if (m.name.includes('line')) Object.assign(mat, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  }
  for (const k of ['umpire_chair', 'judge_chair']) for (const m of meshes(g[k])) { m.castShadow = true; m.receiveShadow = true; }

  // 좌석 하나의 기하·재질(인스턴스용). 원점 = 계단 바닥, 앞(코트 쪽) = +z, 앉는 면 윗면 y≈0.44
  const seatMesh = meshes(g.seat)[0];
  const seatGeometry = seatMesh.geometry, seatMaterial = seatMesh.material;

  // 광고판 하우징: 기준 2m x 1m 모델의 끝 꼭짓점만 밀어서 늘림 (가운데엔 꼭짓점이 없음)
  const boardParts = meshes(g.board_frame).map(m => ({ geo: m.geometry, mat: m.material, screen: m.material.name === 'screen' }));
  const boardCache = new Map();
  function boardGeo(geo, w, h, screen) {
    const key = geo.uuid + w.toFixed(3) + 'x' + h.toFixed(3);
    if (!boardCache.has(key)) {
      const gg = geo.clone(), p = gg.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i);
        p.setXY(i, x + Math.sign(x) * (w - 2) / 2, y + Math.sign(y) * (h - 1) / 2);
      }
      // glTF UV 는 v 가 아래로 → CanvasTexture(flipY=true)를 그대로 쓰도록 화면 UV 의 v 를 뒤집음 (BoxGeometry 와 같은 방향)
      if (screen) { const uv = gg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i)); }
      gg.computeBoundingBox(); gg.computeBoundingSphere(); boardCache.set(key, gg);
    }
    return boardCache.get(key);
  }

  function seatSlots() {
    const out = [];
    for (const s of standDefs(C)) {
      const fx = Math.sin(s.rotY), fz = Math.cos(s.rotY), sx = Math.cos(s.rotY), sz = -Math.sin(s.rotY);
      for (let r = 0; r < s.rows; r++) {
        const d = s.d0 + r * ROW_D + 0.1, h = ROW_H0 + r * ROW_H;
        for (let t = -s.len / 2 + 0.3; t < s.len / 2 - 0.2; t += SEAT_PITCH) {
          if (s.aisles.some(a => Math.abs(t - a) <= AISLE_W / 2 + 0.05)) continue;
          out.push({ x: s.cx + fx * d + sx * t, y: h, z: s.cz + fz * d + sz * t, rot: s.rotY + Math.PI, row: r });
        }
      }
    }
    return out;
  }

  return {
    C,
    /** 바닥(어두운 체육관 바닥 120x80) + 하늘색 경기 구역 + 초록 매트(라인 포함) + 네트 양옆 빨간 카펫. 게임 좌표 그대로, 그림자 받음.
     *  매트 윗면 y=0, 라인 y=+0.003, 경기 구역 y=-0.006, 카펫 y=-0.002, 바닥 y=-0.02 */
    court() { return g.court.clone(); },
    /** 주심 의자. 기본 위치 (NET_X, 0, -HALF_W-1.6), 코트(+z) 쪽을 봄.
     *  userData.feetY = 1.70 (발판 윗면 — 주심 모델의 바닥 기준), userData.seatY = 2.15 (방석 윗면), 방석 중심 z = 위치 +0.05 */
    umpireChair(x = C.NET_X, z = -C.HALF_W - 1.6) {
      const o = g.umpire_chair.clone(); o.position.set(x, 0, z);
      Object.assign(o.userData, { feetY: 1.70, seatY: 2.15 }); return o;
    },
    /** 서비스 심판/선심 의자(로컬 좌표). 원점 = 방석 중심 아래 바닥, 앉은 사람이 로컬 +x 를 봄, 방석 윗면 y=0.46.
     *  arena.js 의 official() 그룹 안에 넣으면 됨: chair.position.set(0.05, 0, 0) */
    judgeChair() { const o = g.judge_chair.clone(); o.userData.seatY = 0.46; return o; },
    /** 관중석 3개(계단·앞벽·난간·통로 계단·뒤벽, 좌석 없음). 게임 좌표 그대로. userData.seatSlots = seatSlots() */
    stands() { const o = g.stands.clone(); o.userData.seatSlots = seatSlots(); return o; },
    /** 모든 좌석 자리: {x, y(계단 윗면), z, rot(y축 회전; 좌석·관중이 코트를 보게), row}. 통로 제외, 약 1200개 */
    seatSlots,
    seatGeometry, seatMaterial,
    /** 좌석 전체를 InstancedMesh 하나로 (그리기 1회). slots 생략 시 전체 자리 */
    seats(slots = seatSlots()) {
      const im = new THREE.InstancedMesh(seatGeometry, seatMaterial, slots.length);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
      slots.forEach((s, i) => { q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, s.rot); im.setMatrixAt(i, m.compose(p.set(s.x, s.y, s.z), q, one)); });
      im.receiveShadow = false; im.castShadow = false; return im;
    },
    /** LED 광고판 하우징. 원점 = 화면 박스 중심(arena.js 의 BoxGeometry 와 같음), 화면은 로컬 +z 를 봄, 뒤로 쐐기형 몸통(깊이 ~0.36).
     *  userData.screen = 이 광고판 전용 화면 재질(MeshStandardMaterial, UV 0..1) — map/emissiveMap 을 넣어 쓰면 됨 */
    boardFrame(widthM, heightM = 0.8) {
      const grp = new THREE.Group();
      for (const part of boardParts) {
        const mat = part.screen ? new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4, metalness: 0, name: 'screen' }) : part.mat;
        const m = new THREE.Mesh(boardGeo(part.geo, widthM, heightM, part.screen), mat);
        if (part.screen) grp.userData.screen = mat; else m.castShadow = true;
        grp.add(m);
      }
      return grp;
    },
  };
}
