// Blender 로 만든 장비 모델(라켓·셔틀콕·네트) 불러오기
// 원본 스크립트: blender/racket.py, blender/shuttle.py, blender/net.py → assets/models/*.glb
//
// ── 사용법 ─────────────────────────────────────────────────────
//   import { loadEquipment } from './assets/equipment.js';
//   const eq = await loadEquipment();
//   const r = eq.makeRacket('#ffd60a');  // THREE.Group
//   const s = eq.makeShuttle();          // THREE.Group
//   const n = eq.makeNet({ x: 6.7, halfWidth: 3.05, topY: 1.55 });  // THREE.Group (월드 배치 완료)
//
// ── 규약 ───────────────────────────────────────────────────────
// makeRacket(accentColor = '#ffd60a')
//   · 원점 = 손(손목) 잡는 점(엔드캡 끝에서 약 39 mm). 로컬 +Y = 손잡이 → 헤드.
//   · 줄 면 중심 y = 0.52 (athlete.js 의 HEAD_OFF). 줄 면 = 로컬 XY 평면, 면 법선 = ±Z.
//   · 전체 길이 670 mm (y −0.039 … 0.631), 헤드 바깥 ≈ 200 × 230 mm, 샤프트 지름 7 mm.
//   · 재질 'accent'(프레임 앞뒷면·샤프트 띠)는 라켓마다 복제해 색을 바꾼다. 나머지 재질·지오메트리는 공유.
// makeShuttle()
//   · 원점 = 코르크 밑면 중심, 로컬 +Z = 코르크 끝(z ≈ +0.024), 깃털 열린 끝 z ≈ −0.066.
//   · 실제 크기(지름 66 mm, 길이 90 mm). models.js 의 makeShuttle 과 같은 규약.
// makeNet({ x = 6.7, halfWidth = 3.05, topY = 1.55 })
//   · glb 는 네트 평면 x = 0 에 원점 중심으로 저작됨 → 여기서 position.x = x 로 옮긴다.
//   · halfWidth / topY 가 기본값(3.05 / 1.55)과 다르면 z / y 방향 배율로 맞춘다.
//   · 그물면은 반투명(depthWrite 끔, renderOrder 2), 그림자 없음. 테이프·기둥은 castShadow.
// ────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const url = name => new URL(`../../assets/models/${name}.glb`, import.meta.url).href;

function loadGLB(loader, name) {
  return new Promise((res, rej) => loader.load(url(name), g => res(g.scene), undefined, rej));
}

// 메시 공통 설정 + 재질 보정(glTF 로 넘어오며 빠지는 투명 처리)
function prep(root, fix) {
  root.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach(m => fix && fix(m, o));
  });
  return root;
}

export async function loadEquipment() {
  const loader = new GLTFLoader();
  const [racketSrc, shuttleSrc, netSrc] = await Promise.all(['racket', 'shuttle', 'net'].map(n => loadGLB(loader, n)));

  // ---- 라켓
  prep(racketSrc, (m, o) => {
    if (m.name === 'strings') {
      // 줄: 얇은 선 텍스처 → 밉맵으로 멀리서는 반투명 회색 막처럼 보이게
      m.transparent = true; m.depthWrite = false; m.side = THREE.DoubleSide; m.alphaTest = 0;
      if (m.map) { m.map.anisotropy = 4; m.map.colorSpace = THREE.SRGBColorSpace; }
      o.renderOrder = 1;
      o.castShadow = false;
    }
  });

  // ---- 셔틀
  prep(shuttleSrc, m => {
    if (m.name === 'feather') {
      m.side = THREE.DoubleSide; m.transparent = false; m.alphaTest = 0.4; m.depthWrite = true;
      m.emissive = new THREE.Color('#ffffff'); m.emissiveIntensity = 0.08;     // 빛이 비치는 깃털 느낌
    }
  });

  // ---- 네트
  prep(netSrc, (m, o) => {
    if (m.name === 'net') {
      m.transparent = true; m.depthWrite = false; m.side = THREE.DoubleSide; m.alphaTest = 0;
      if (m.map) m.map.anisotropy = 8;
      o.renderOrder = 2; o.castShadow = false;
    }
    if (m.name === 'tape') m.side = THREE.DoubleSide;
  });
  // 그물면은 다른 재질과 한 메시(멀티 프리미티브 → 자식 메시들)로 들어옴: 재질별로 처리됨

  const accentCache = new Map();
  function makeRacket(accentColor = '#ffd60a') {
    const g = racketSrc.clone(true);       // 지오메트리·재질 공유
    const key = new THREE.Color(accentColor).getHexString();
    let acc = accentCache.get(key);
    g.traverse(o => {
      if (!o.isMesh || o.material.name !== 'accent') return;
      if (!acc) { acc = o.material.clone(); acc.color.set(accentColor); accentCache.set(key, acc); }
      o.material = acc;
    });
    g.name = 'racket';
    return g;
  }

  function makeShuttle() {
    const g = shuttleSrc.clone(true);
    g.name = 'shuttle';
    return g;
  }

  function makeNet({ x = 6.7, halfWidth = 3.05, topY = 1.55 } = {}) {
    const g = new THREE.Group();
    g.name = 'net';
    const inner = netSrc.clone(true);
    inner.scale.set(1, topY / 1.55, halfWidth / 3.05);
    g.add(inner);
    g.position.x = x;
    return g;
  }

  return { makeRacket, makeShuttle, makeNet };
}
