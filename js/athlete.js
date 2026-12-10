// 관절이 있는 배드민턴 선수 (절차적 애니메이션)
// 모든 관절 위치를 월드 좌표로 계산하고, 팔·다리는 2관절 IK로 맞춤.
// 동작: 준비 자세, 스텝(발을 번갈아 딛기), 런지(라켓 쪽 발을 길게 뻗음) + 미끄러짐(바닥 자국),
//       오버헤드/드라이브/백핸드/언더 스윙, 점프 스매시, 다이빙(넘어짐) 후 일어나기
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const sstep = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const L_TH = 0.45, L_SH = 0.44, L_LEG = L_TH + L_SH;     // 허벅지, 정강이
const L_UA = 0.29, L_FA = 0.27;                          // 위팔, 아래팔
const HEAD_OFF = 0.52;                                    // 손 → 라켓 헤드 중심

// ---- Blender로 만든 선수 모델 (blender/player.py → assets/models/player.glb)
// 한 덩어리 스킨 메시 + 뼈대. 관절 계산은 그대로 두고, 매 프레임 뼈를 관절 선분 위에 놓는다.
const MODEL_URL = new URL('../assets/models/player.glb', import.meta.url).href;
// 사진 기반 텍스처 선수 (blender/player_scan.py → assets/models/player_<kit>.glb): 같은 뼈대, 텍스처 1장
const KIT_URL = k => new URL(`../assets/models/player_${k}.glb`, import.meta.url).href;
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
    return { gltf: g, geo: geos.length === 1 ? geos[0] : mergeGeometries(geos, false), ranges, map };
  }));
  return modelPs.get(url);
}
// 뼈 이름 (부모가 먼저)
const SIDES = ['L', 'R'];   // 게임 배열 인덱스 0 = 왼쪽, 1 = 오른쪽(라켓 손)
const BONE_ORDER = ['hips', 'spine', 'chest', 'neck', 'head',
  ...SIDES.flatMap(s => [`shoulder_${s}`, `upperarm_${s}`, `forearm_${s}`, `forearmtw_${s}`, `hand_${s}`]),
  ...SIDES.flatMap(s => [`thigh_${s}`, `shin_${s}`, `foot_${s}`])];
// player.py와 같은 값: 손잡이 축은 아래팔 축에서 엄지 쪽으로 60도, 주먹 중심 = 손목 + 0.062(손가락 방향) + 0.024(손바닥 쪽)
const GRIP_ANG = Math.PI / 3, GRIP_E1 = 0.062, GRIP_E3 = 0.024;
const GRIP_ON_RACKET = 0.005;  // 라켓 원점(wrist[1], 손잡이 끝에서 39mm)에서 손잡이를 따라 주먹 중심까지
const FA_REST = 0.21;          // 모델의 팔꿈치 → 해부학적 손목 길이 (L_FA .27 은 주먹 중심까지)
const _bm = new THREE.Matrix4(), _bx = V(), _by = V(), _bz = V();
function basisQuat(out, dir, ref) {
  _by.copy(dir).normalize();
  _bx.copy(ref).addScaledVector(_by, -ref.dot(_by));
  if (_bx.lengthSq() < 1e-8) { _bx.set(1, 0, 0).addScaledVector(_by, -_by.x); if (_bx.lengthSq() < 1e-6) _bx.set(0, 0, 1).addScaledVector(_by, -_by.z); }
  _bx.normalize(); _bz.crossVectors(_bx, _by);
  _bm.makeBasis(_bx, _by, _bz); return out.setFromRotationMatrix(_bm);
}

// 2관절 IK: A(어깨/엉덩이)에서 T(손/발목)로, pole 쪽으로 관절(팔꿈치/무릎)을 굽힘
const _d = V(), _n = V();
function ik(A, T, l1, l2, pole, outJ, outT) {
  _d.copy(T).sub(A);
  let len = _d.length();
  if (len < 1e-6) _d.set(0, -1, 0); else _d.divideScalar(len);
  len = clamp(len, Math.abs(l1 - l2) + 0.02, l1 + l2 - 0.002);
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
const KT = [-0.45, -0.12, 0, 0.22, 0.55];
const RECEIVE = { h: [0.12, 1.72, 0.32], d: [0.15, 0.97, 0.1], l: [0.4, 1.3, -0.25] };
const READY = { h: [0.32, 1.12, 0.28], d: [0.35, 0.85, 0.2], l: [0.32, 1.0, -0.28], tw: 0 };
const SW = {
  over: [
    { h: [-0.02, 1.58, 0.32], d: [-0.35, 0.85, 0.35], l: [0.3, 1.5, -0.25], tw: -0.35 },
    { h: [-0.18, 1.72, 0.3], d: [-0.25, -0.92, 0.25], l: [0.42, 1.9, -0.18], tw: -0.75 },
    { h: null, d: [0.3, 0.94, 0.05], l: [0.05, 1.12, -0.3], tw: 0.25 },
    { h: [0.38, 0.95, -0.22], d: [0.3, -0.75, -0.6], l: [-0.1, 1.0, -0.35], tw: 0.6 },
  ],
  drive: [
    { h: [0.15, 1.25, 0.45], d: [-0.1, 0.7, 0.7], l: [0.35, 1.15, -0.3], tw: -0.3 },
    { h: [-0.22, 1.28, 0.55], d: [-0.75, 0.25, 0.6], l: [0.4, 1.2, -0.35], tw: -0.85 },
    { h: null, d: [0.55, 0.2, 0.8], l: [0.0, 1.1, -0.35], tw: 0.15 },
    { h: [0.32, 1.25, -0.2], d: [0.45, 0.3, -0.85], l: [-0.15, 1.05, -0.35], tw: 0.55 },
  ],
  back: [
    { h: [0.25, 1.2, -0.15], d: [0.2, 0.7, -0.65], l: [0.25, 1.0, -0.35], tw: 0.2 },
    { h: [0.05, 1.35, -0.38], d: [-0.55, 0.45, 0.65], l: [0.1, 1.0, -0.4], tw: 0.7 },
    { h: null, d: [0.5, 0.25, -0.83], l: [-0.2, 1.05, -0.35], tw: 0.1 },
    { h: [0.42, 1.45, -0.05], d: [0.6, 0.7, 0.35], l: [-0.25, 1.0, -0.4], tw: -0.25 },
  ],
  serve: [
    { h: [0.36, 0.98, 0.04], d: [0.25, -0.55, -0.8], l: [0.47, 1.03, 0.02], tw: 0.15 },
    { h: [0.3, 0.98, 0.06], d: [0.05, -0.5, -0.86], l: [0.45, 1.02, -0.05], tw: 0.2 },
    { h: null, d: [0.5, -0.2, -0.84], l: [0.3, 1.0, -0.25], tw: 0.1 },
    { h: [0.5, 1.12, 0.02], d: [0.7, 0.3, -0.6], l: [0.2, 0.95, -0.3], tw: 0 },
  ],
  under: [
    { h: [0.38, 1.0, 0.35], d: [0.6, 0.55, 0.3], l: [0.35, 1.0, -0.3], tw: -0.1 },
    { h: [0.12, 0.85, 0.5], d: [-0.45, -0.65, 0.6], l: [0.3, 1.1, -0.4], tw: -0.35 },
    { h: null, d: [0.75, -0.25, 0.3], l: [0.0, 1.05, -0.45], tw: 0.1 },
    { h: [0.45, 1.6, 0.1], d: [0.4, 0.9, 0.0], l: [-0.2, 1.0, -0.4], tw: 0.25 },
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
  const feet = [0, 1].map(() => ({ p: V(), from: V(), to: V(), t: 1, dur: 0.15, slide: V(), slideT: 0, lastSkid: V() }));
  let inited = false, shufW = 0, lungeAmt = 0, airY = 0, splitW = 0, stance = null;
  const P = V(), U = V(), Ft = V(), Rt = V(), chest = V(), headP = V();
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
      const col = new Float32Array(base.geo.attributes.position.count * 3), c = new THREE.Color();
      for (const rg of base.ranges) {
        c.set(kit[rg.name] || '#ff00ff');
        for (let i = rg.start; i < rg.start + rg.count; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
      }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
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
    const rest = { grip: V(), gripC: V(), wa: V() };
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
      } else setK(`hand_${s}`, fa, nA);
      by[`forearmtw_${s}`].axis = fa.clone();
    });
    // 뿌리(뼈대 노드)의 월드 변환 — 고정
    const rootP = by.hips.p, rootWP = rootP.getWorldPosition(V()), rootWQ = rootP.getWorldQuaternion(new THREE.Quaternion());
    skin = { root, mesh, dmesh, bones, by, rest, rootWP, rootWQ };
    // 원시 도형 몸 제거, 보이기 상태는 그대로 이어받음
    const vis = parts.length ? parts[0].visible : true;
    for (const m of parts) m.removeFromParent();
    parts.length = 0; parts.push(mesh, dmesh);
    mesh.visible = dmesh.visible = vis;
    api.setOpacity(curOpacity);
    if (lastD) placeBody(handT[1], handT[0], lastD);
  }).catch(e => console.warn('player.glb 불러오기 실패 — 원시 도형 몸 유지', e));

  // 매 프레임: 계산된 관절에 뼈를 맞춤 (월드 회전 = 목표 기준틀 × K, K = 휴식 기준틀⁻¹ × 휴식 회전)
  const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _qi = new THREE.Quaternion();
  const sv = { a: V(), b: V(), c: V(), hand: V(), fd: V(), ref: V() };
  function setBone(n, pos, dir, ref) {
    const x = skin.by[n]; x.wp.copy(pos);
    basisQuat(x.wq, dir, ref).multiply(x.K);
  }
  function poseSkin(racketDir) {
    const S = skin;
    setBone('hips', P, U, Rt);
    setBone('spine', sv.a.copy(P).addScaledVector(U, 0.10), U, Rt);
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
        basisQuat(hx.wq, racketDir, sv.ref).multiply(hx.K);
        _q.copy(hx.wq).multiply(_qi.copy(hx.rq).invert());           // 손의 휴식→현재 회전
        sv.hand.copy(S.rest.gripC).applyQuaternion(_q);
        hx.wp.copy(wrist[i]).addScaledVector(racketDir, GRIP_ON_RACKET).sub(sv.hand);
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
      const ax = tx.axis, d = _qi.x * ax.x + _qi.y * ax.y + _qi.z * ax.z;
      _qi.set(ax.x * d, ax.y * d, ax.z * d, _qi.w); if (_qi.lengthSq() < 1e-10) _qi.identity(); else _qi.normalize();
      if (_qi.w < 0) { _qi.x = -_qi.x; _qi.y = -_qi.y; _qi.z = -_qi.z; _qi.w = -_qi.w; }
      _q2.identity().slerp(_qi, 0.5);
      tx.wq.copy(_q).multiply(_q2).multiply(tx.rq);
      tx.wp.copy(elbow[i]).addScaledVector(sv.c, 0.5);
      // 다리
      setBone(`thigh_${s}`, hipJ[i], sv.b.copy(knee[i]).sub(hipJ[i]), legN[i]);
      setBone(`shin_${s}`, knee[i], sv.b.copy(ankle[i]).sub(knee[i]), legN[i]);
      // 발: 평소엔 바닥과 평행(발끝 방향), 정강이가 눕으면(다이빙) 발등을 펴서 정강이 방향으로
      sv.b.copy(ankle[i]).sub(knee[i]).normalize();
      const lieW = sstep((sv.b.y + 0.55) / 0.35);
      sv.c.copy(sv.b).setY(0).normalize().setY(-0.35);                 // 누운 발: 정강이 방향 + 발끝이 바닥으로
      sv.fd.copy(toeDir[i]).lerp(sv.c.normalize(), lieW).normalize();
      sv.ref.copy(UP).lerp(legN[i], lieW);
      setBone(`foot_${s}`, ankle[i], sv.fd, sv.ref);
    }
    // 월드 → 부모 기준 로컬
    for (const x of S.bones) {
      if (x.n === 'hips') { _qi.copy(S.rootWQ).invert(); x.b.position.copy(x.wp).sub(S.rootWP).applyQuaternion(_qi); }
      else { const px = S.by[x.p.name]; _qi.copy(px.wq).invert(); x.b.position.copy(x.wp).sub(px.wp).applyQuaternion(_qi); }
      x.b.quaternion.copy(_qi).multiply(x.wq);
    }
  }

  // u 시점의 스윙 키프레임 보간
  function swingPose(kind, u, hit, base, outH, outL, outD) {
    const K = SW[kind] || SW.drive;
    const frames = [K[0], K[1], K[2], K[3], READY];
    let i = 0;
    if (u <= KT[0]) i = -1; else while (i < KT.length - 2 && u > KT[i + 1]) i++;
    const pick = (fr, which, out) => {
      if (which === 'h' && fr.h === null) {      // 타격 순간: 라켓 헤드가 셔틀에 닿도록
        dirWorld(tmp2, fr.d);
        if (hit) return out.copy(hit).addScaledVector(tmp2, -HEAD_OFF);
        return toWorld(out, [0.45, 1.35, 0.4], base);
      }
      return which === 'd' ? dirWorld(out, fr.d) : toWorld(out, fr[which], base);
    };
    const A = i < 0 ? READY : frames[i], B = i < 0 ? K[0] : frames[i + 1];
    const s = i < 0 ? sstep((u + 0.8) / 0.35) : sstep((u - KT[i]) / (KT[i + 1] - KT[i]));
    const a1 = V(), b1 = V();
    pick(A, 'h', a1); pick(B, 'h', b1); outH.lerpVectors(a1, b1, s);
    pick(A, 'l', a1); pick(B, 'l', b1); outL.lerpVectors(a1, b1, s);
    pick(A, 'd', a1); pick(B, 'd', b1); outD.lerpVectors(a1, b1, s).normalize();
    return lerp(A.tw, B.tw, s);
  }

  // 옆 이동(사이드 스텝, chassé): 넓은 기본 자세 → 진행 방향 발이 먼저 벌리고 → 뒷발이 따라붙음.
  // 두 발은 교대로만 딛고 절대 교차하지 않으며, 발은 낮게 끌듯이 옮김.
  function stepFeet(dt, speed, lungeFoot, lungeTarget, airborne) {
    const latV = vel.dot(r), fwdV = vel.dot(f);
    const wantShuf = !lungeTarget && !airborne && Math.abs(latV) > 0.5 && Math.abs(latV) > 1.1 * Math.abs(fwdV) ? 1 : 0;
    shufW += (wantShuf - shufW) * (1 - Math.exp(-dt * 10));
    const lead = latV > 0 ? 1 : 0, sg = latV > 0 ? 1 : -1;
    // 서브·리시브 자세에서는 속도만큼 발을 앞서 딛지 않음 (발이 정확히 자기 자리에 서서 선을 밟지 않게)
    const velLead = stance === 'serve' || stance === 'receive' ? 0 : 1;
    for (let i = 0; i < 2; i++) {
      const ft = feet[i], other = feet[1 - i];
      const fwd = stance === 'receive' ? (i ? -0.32 : 0.3) : stance === 'serve' ? (i ? 0.22 : -0.2) : (i ? 0.06 : -0.04);
      const hw = 0.17 * (1 + splitW) + 0.1 * shufW;   // 이동 중엔 스탠스를 넓게
      const home = tmp.copy(G).addScaledVector(r, i ? hw : -hw).addScaledVector(f, fwd).addScaledVector(vel, 0.13 * velLead);
      if (shufW > 0.5) {   // 앞발은 진행 방향으로 크게, 뒷발은 몸 쪽으로 모음
        home.copy(G).addScaledVector(f, fwd * 0.5).addScaledVector(vel, 0.2)
          .addScaledVector(r, i === lead ? sg * (hw + 0.06) : -sg * hw * 0.35);
      }
      if (i === lungeFoot && lungeTarget) home.copy(lungeTarget);
      else if (lungeTarget) {   // 뒷발: 제자리에 두되 런지가 길면 뒤에서 끌려옴 (뒷다리는 곧게)
        tmp2.copy(lungeTarget).sub(G).setY(0); const L = tmp2.length();
        if (L > 1e-3) home.addScaledVector(tmp2, Math.max(0, L - 1.17) / L);
      }
      home.y = 0;
      if (airborne) {   // 점프 중: 몸을 따라감
        ft.p.lerp(home, 1 - Math.exp(-dt * 20)); ft.t = 1; continue;
      }
      if (ft.t < 1) {   // 발을 옮기는 중
        ft.t = Math.min(1, ft.t + dt / ft.dur);
        if (i === lungeFoot && lungeTarget) ft.to.lerp(home, 0.3);
        ft.p.lerpVectors(ft.from, ft.to, sstep(ft.t));
        if (ft.t >= 1 && speed > 2.6) { ft.slide.copy(vel).multiplyScalar(0.55); ft.slideT = 0.32; ft.lastSkid.copy(ft.p); }   // 빠르게 딛으면 미끄러짐
        continue;
      }
      if (ft.slideT > 0) {   // 미끄러지는 중: 바닥 자국
        ft.slideT -= dt; ft.p.addScaledVector(ft.slide, dt); ft.slide.multiplyScalar(Math.exp(-dt * 7));
        if (ft.p.distanceTo(ft.lastSkid) > 0.05) { skids.add(ft.p.x, ft.p.z, Math.atan2(-ft.slide.z, ft.slide.x)); ft.lastSkid.copy(ft.p); }
      }
      const isLunge = i === lungeFoot && lungeTarget, shuf = shufW > 0.5 && !isLunge;
      const dist = ft.p.distanceTo(home), thr = isLunge ? 0.15 : shuf ? 0.1 : 0.26 + speed * 0.02;
      // 사이드 스텝은 엄격히 교대(다른 발이 완전히 디딘 뒤), 보통 걸음은 약간 겹쳐도 됨
      const otherOk = shuf ? other.t >= 1 && other.slideT <= 0.15 : (other.t >= 1 || other.t > 0.6 || dist > 0.7);
      if (dist > thr && otherOk) {
        ft.from.copy(ft.p); ft.to.copy(home).addScaledVector(vel, (shuf ? 0.05 : 0.1) * velLead); ft.to.y = 0;
        if (!isLunge) {   // 발이 서로 교차하지 않게: 오른발(i=1)은 항상 왼발보다 r 쪽
          const side = i ? 1 : -1, gap = (ft.to.dot(r) - other.p.dot(r)) * side, minGap = shuf ? 0.3 : 0.2;
          if (gap < minGap) ft.to.addScaledVector(r, side * (minGap - gap));
        }
        ft.dur = isLunge ? 0.17 : shuf ? clamp(0.17 - Math.abs(latV) * 0.012, 0.11, 0.17) : clamp(0.24 - speed * 0.02, 0.12, 0.24);
        ft.t = 0; ft.slideT = 0; ft.shuf = shuf;
      }
    }
  }

  function placeBody(handTarget, leftTarget, racketDir) {
    // 어깨·엉덩이
    chest.copy(P).addScaledVector(U, 0.42);
    sh[1].copy(chest).addScaledVector(Rt, 0.19).addScaledVector(U, 0.04);
    sh[0].copy(chest).addScaledVector(Rt, -0.19).addScaledVector(U, 0.04);
    hipJ[1].copy(P).addScaledVector(Rt, 0.1).addScaledVector(U, -0.05);
    hipJ[0].copy(P).addScaledVector(Rt, -0.1).addScaledVector(U, -0.05);
    // 다리
    for (let i = 0; i < 2; i++) {
      if (useLegPole) pole.copy(legPoleOv[i]);
      else pole.copy(f).multiplyScalar(1).addScaledVector(r, (i ? 1 : -1) * (0.3 + 0.25 * shufW));
      ik(hipJ[i], ankle[i], L_TH, L_SH, pole, knee[i], tmp2); ankle[i].copy(tmp2); legN[i].copy(_n);
      placeBetween(thigh[i], hipJ[i], knee[i]);
      tmp.lerpVectors(hipJ[i], knee[i], 0.3); placeBetween(shortLeg[i], hipJ[i], tmp);
      shortLeg[i].position.copy(tmp).add(hipJ[i]).multiplyScalar(0.5);
      placeBetween(shin[i], knee[i], ankle[i]);
      tmp.lerpVectors(knee[i], ankle[i], 0.85); placeBetween(sock[i], tmp, ankle[i]);
    }
    // 팔
    for (let i = 0; i < 2; i++) {
      const T = i ? handTarget : leftTarget;
      pole.copy(U).multiplyScalar(-0.6).addScaledVector(Ft, -0.35).addScaledVector(Rt, i ? 0.45 : -0.45);
      ik(sh[i], T, L_UA, L_FA, pole, elbow[i], wrist[i]); armN[i].copy(_n);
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
      shoe[i].position.copy(ankle[i]).addScaledVector(tmp, 0.06); shoe[i].position.y = Math.max(0.043, ankle[i].y - 0.04);
      shoe[i].rotation.set(0, Math.atan2(-tmp.z, tmp.x), 0);
      toeDir[i].copy(tmp);
    }
    // 라켓
    N.copy(Ft).addScaledVector(racketDir, -Ft.dot(racketDir)); if (N.lengthSq() < 1e-6) N.copy(Rt); N.normalize();
    tmp.copy(racketDir).cross(N);
    orient(racket, tmp, racketDir, N); racket.position.copy(wrist[1]);
    lastD = racketDir;
    if (skin) poseSkin(racketDir);
  }

  const api = {
    parts, racket,
    setOpacity(v) {
      curOpacity = v;
      for (const m of [mShirt, mShorts, mSkin, mHair, mShoe, mSock, skinMat, texMat]) { m.transparent = v < 1; m.opacity = v; m.needsUpdate = true; }
      depthMat.visible = v < 1;
    },
    // inp: { x, z, facing(+1/-1), swing: {u, kind, hit}|null, dive: {t, sx, sz, dx, dz, dist}|null, jump(0~1), t }
    update(dt, inp) {
      skids.update(dt / 2);   // 두 선수가 각각 부르므로 절반씩
      f.set(inp.facing, 0, 0); r.set(0, 0, inp.facing);
      G.set(inp.x, 0, inp.z);
      if (!inited) { prevG.copy(G); feet[0].p.copy(G).addScaledVector(r, -0.17); feet[1].p.copy(G).addScaledVector(r, 0.17); inited = true; }
      if (dt > 0) vel.lerp(tmp.copy(G).sub(prevG).divideScalar(dt), 1 - Math.exp(-dt * 12));
      prevG.copy(G);
      const speed = Math.hypot(vel.x, vel.z);

      // ---- 다이빙: 런지로 뻗기 → 몸을 던져 엎드림(다리는 뒤로 쭉, 바닥에 닿음) → 한쪽 무릎 꿇고 → 일어나기
      //      (참고 영상: 엎드릴 때 두 다리는 곧게 펴서 바닥에 붙고, 발등/발끝이 바닥에 닿는다. 앉거나 다리가 뜨지 않음)
      if (inp.dive) {
        const dv = inp.dive, t = dv.t, dir = V(dv.dx, 0, dv.dz), S = V().crossVectors(dir, UP).normalize();
        const Gs = V(dv.sx, 0, dv.sz), Gd = V(dv.sx, 0, dv.sz).addScaledVector(dir, dv.dist);
        const L1 = Math.min(1.0, dv.dist + 0.6);
        const at = (base, fw, sd, y) => V().copy(base).addScaledVector(dir, fw).addScaledVector(S, sd).setY(y);
        const K = [
          { hip: at(Gs, 0, 0, 0.86), tilt: 0.2, a: [at(Gs, 0, -0.17, 0.08), at(Gs, 0, 0.17, 0.08)],
            pole: [V().copy(dir).addScaledVector(S, -0.3), V().copy(dir).addScaledVector(S, 0.3)],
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
        const TK = [0, 0.22, 0.5, 1.25, 1.5];
        let k = 0; while (k < 3 && t > TK[k + 1]) k++;
        if (t >= 0.5 && t < 1.0) k = 2;
        const w = k === 2 ? sstep((t - 1.0) / 0.25) : sstep((t - TK[k]) / (TK[k + 1] - TK[k]));
        const A = K[k], B = K[k + 1];
        P.lerpVectors(A.hip, B.hip, w);
        if (k === 1) P.y += 0.1 * Math.sin(Math.PI * w);                      // 몸을 던질 때 살짝 뜸
        const tilt = lerp(A.tilt, B.tilt, w);
        U.copy(UP).multiplyScalar(Math.cos(tilt)).addScaledVector(dir, Math.sin(tilt)).normalize();
        Ft.copy(UP).multiplyScalar(-Math.sin(tilt)).addScaledVector(dir, Math.cos(tilt)).normalize();
        Rt.copy(Ft).cross(U).normalize();
        for (let i = 0; i < 2; i++) {
          ankle[i].lerpVectors(A.a[i], B.a[i], w);
          if (k === 0 && i === 1) ankle[i].y += 0.08 * Math.sin(Math.PI * w);  // 앞발 내딛기
          ankle[i].y = Math.max(0.045, ankle[i].y);
          legPoleOv[i].lerpVectors(A.pole[i], B.pole[i], w).normalize();
          feet[i].p.set(ankle[i].x, 0, ankle[i].z); feet[i].t = 1; feet[i].slideT = 0;
        }
        lungeAmt = 0; shufW = 0;
        handT[1].lerpVectors(A.hr, B.hr, w); handT[0].lerpVectors(A.hl, B.hl, w);
        handT[0].y = Math.max(handT[0].y, 0.05); handT[1].y = Math.max(handT[1].y, 0.12);
        D.lerpVectors(A.d, B.d, w).normalize();
        useLegPole = true; placeBody(handT[1], handT[0], D); useLegPole = false;
        return;
      }

      // ---- 스윙 자세
      let tw = 0;
      const base = tmp2.copy(G);
      if (inp.swing) tw = swingPose(inp.swing.kind, inp.swing.u, inp.swing.hit, G, handT[1], handT[0], D);
      else { const R = inp.stance === 'receive' ? RECEIVE : READY; toWorld(handT[1], R.h, G); toWorld(handT[0], R.l, G); dirWorld(D, R.d); }
      // 기다리는 자세에서 살짝 들썩임
      const bob = inp.swing ? 0 : Math.sin(inp.t * 7 + inp.facing) * 0.012 * (speed < 0.3 ? 1 : 0);

      // ---- 런지: 낮거나 옆에 있는 셔틀을 멀리서 칠 때 라켓 쪽 발을 길게 뻗음
      let lungeTarget = null, want = 0;
      const sw = inp.swing;
      if (sw && sw.hit && sw.kind !== 'over' && sw.kind !== 'serve') {
        const h = V(sw.hit.x - G.x, 0, sw.hit.z - G.z), hl = h.length();
        if (hl > 0.45 && sw.u > -0.38 && sw.u < 0.45) {
          want = sw.u < 0.25 ? 1 : 1 - (sw.u - 0.25) / 0.2;
          lungeTarget = V().copy(G).addScaledVector(h.normalize(), clamp(hl * 1.1, 0.7, 1.4));
        }
      }
      lungeAmt += (want - lungeAmt) * (1 - Math.exp(-dt * 14));

      // ---- 점프(점프 스매시)
      stance = inp.stance || null;
      airY = (inp.jump || 0) * 0.42 + (inp.split || 0) * 0.07;
      splitW = (inp.split || 0) * 0.9;

      // ---- 골반
      const lean = 0.2 + Math.min(speed, 5) * 0.035;
      U.copy(UP).addScaledVector(f, lean).addScaledVector(vel, 0.025);
      if (lungeTarget) U.addScaledVector(tmp.copy(lungeTarget).sub(G).setY(0), 0.25 * lungeAmt);
      U.normalize();
      Ft.copy(f).addScaledVector(U, -f.dot(U)).normalize();
      // 비틀기: U축으로 회전
      Ft.applyAxisAngle(U, -tw * 0.6); Rt.copy(Ft).cross(U).normalize();
      // 상체는 비틀고, 다리 쪽 기준은 덜 비틀어진 방향
      P.copy(G).addScaledVector(f, -0.02);
      if (lungeTarget) {   // 런지: 골반은 앞발 뒤 0.45m (앞무릎은 발 위로 굽히고, 뒷다리는 뒤로 곧게 — 참고 영상)
        tmp.copy(lungeTarget).sub(G).setY(0); const L = tmp.length();
        if (L > 1e-3) P.addScaledVector(tmp, lungeAmt * Math.max(0, L - 0.45) / L);
      }
      P.y = (stance === 'receive' ? 0.82 : stance === 'serve' ? 0.9 : 0.86) - Math.min(speed, 5) * 0.012 - shufW * 0.06 + bob + airY;
      stepFeet(dt, speed, 1, lungeAmt > 0.15 ? lungeTarget : null, airY > 0.03);
      for (let i = 0; i < 2; i++) {
        ankle[i].copy(feet[i].p); ankle[i].y = 0.08;
        if (feet[i].t < 1) ankle[i].y += Math.sin(Math.PI * feet[i].t) * (feet[i].shuf ? 0.035 : 0.09 + speed * 0.012);
        if (airY > 0.03) { ankle[i].y = airY * 0.75 + 0.08; if (inp.jump) ankle[i].addScaledVector(f, i ? 0.05 : -0.15); }
      }
      // 다리 길이에 맞춰 골반 높이 제한 (발을 멀리 벌리면 자동으로 낮아짐)
      for (let i = 0; i < 2; i++) {
        tmp.copy(P).addScaledVector(Rt, i ? 0.1 : -0.1);
        const dh = Math.hypot(ankle[i].x - tmp.x, ankle[i].z - tmp.z);
        const maxY = ankle[i].y + Math.sqrt(Math.max(0.01, (L_LEG * 0.985) ** 2 - dh * dh)) + 0.05;
        if (P.y > maxY) P.y = maxY;
      }
      // 런지/점프만큼 손 키프레임도 따라 내려가고 올라감 (타격 순간은 셔틀 위치 그대로)
      const dy = P.y - 0.86;
      if (!(sw && Math.abs(sw.u) < 0.05 && sw.hit)) { handT[1].y += dy * 0.8; handT[0].y += dy * 0.8; }
      placeBody(handT[1], handT[0], D);
    },
  };
  return api;
}
