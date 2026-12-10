// 관중·심판 모델(blender/people.py → assets/models/people.glb)을 불러와 인스턴스 관중과 심판 Object3D 를 만드는 모듈
//
// 모델 규칙
//  - 원점 = 의자 앉는 면(방석 윗면)의 "앞쪽 가운데", 발바닥은 y = -0.45, 사람은 로컬 +Z 를 바라본다(Three.js 기준).
//    → seat.rotY 로 Y축 회전하면 (sin rotY, 0, cos rotY) 방향을 본다. venue.seatSlots() 의 rot 와 같은 규칙.
//  - 꼭짓점 속성 _s0/_s1/_s2 = 부위 9개의 점수(부위까지의 거리, 작을수록 그 부위):
//    0 바지, 1 셔츠/재킷/모자, 2 피부, 3 머리카락, 4 신발, 5 검정(눈·폰·태블릿), 6 흰색(셔츠 깃), 7 포인트(넥타이), 8 입술
//    _ao = 미리 구운 앰비언트 오클루전. 셰이더가 픽셀마다 가장 작은 점수의 부위를 골라 인스턴스별 색(셔츠/바지/피부/머리)으로 칠한다.
//  - 머리 모양 변형(hair_long / hair_pony / hair_cap)은 머리 로컬 좌표 메시. 자세 메시의 userData.headMatrix 로 머리에 붙인다.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const POSES = ['spectator_sit', 'spectator_clap', 'spectator_cheer', 'spectator_phone', 'spectator_lean'];
const HAIRS = ['hair_long', 'hair_pony', 'hair_cap'];
const OFFICIALS = { umpire: 'official_umpire_sit', judge: 'official_judge_sit' };

// 색 팔레트(sRGB)
const SHIRTS = ['#1d3557', '#e63946', '#f1faee', '#ffffff', '#2b2d42', '#3a86ff', '#ffbe0b', '#2a9d8f', '#8d99ae', '#111111',
  '#b23a48', '#6a4c93', '#f4a261', '#264653', '#d9d9d9', '#ff006e', '#06d6a0', '#5c4d3c', '#457b9d', '#e9c46a'];
const PANTS = ['#1f2430', '#2b3442', '#3a4a6b', '#23262b', '#4a3f35', '#5a5f66', '#101215', '#34495e', '#c8b89a', '#283c5c'];
const SKINS = ['#f6d2b0', '#eac09a', '#e0ac69', '#c68642', '#a56a3a', '#8d5524', '#5c3a1e', '#ffdbac'];
const HAIRC = ['#0d0b0a', '#1c1410', '#2a1b12', '#4a3222', '#6b4423', '#8a6a45', '#b5884f', '#5a5a5a', '#9a9a9a', '#151515'];

// 머리 위 가발/모자를 붙일 때 쓰는 셰이더 공통 재질
function makeMaterial(accent = '#7a1f2b') {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0 });
  const uAccent = { value: new THREE.Color(accent) };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uAccent = uAccent;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec3 _s0; attribute vec3 _s1; attribute vec3 _s2; attribute float _ao;
attribute vec3 aShirt; attribute vec3 aPants; attribute vec3 aSkin; attribute vec3 aHair;
varying vec3 vS0; varying vec3 vS1; varying vec3 vS2; varying float vAO;
varying vec3 vShirt; varying vec3 vPants; varying vec3 vSkin; varying vec3 vHair;`)
      .replace('#include <color_vertex>', `#include <color_vertex>
vS0 = _s0; vS1 = _s1; vS2 = _s2; vAO = _ao; vShirt = aShirt; vPants = aPants; vSkin = aSkin; vHair = aHair;`);
    // 픽셀마다 점수가 가장 작은 부위의 색을 고름 → 부위 경계가 삼각형 안을 매끈하게 지나감
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform vec3 uAccent;
varying vec3 vS0; varying vec3 vS1; varying vec3 vS2; varying float vAO;
varying vec3 vShirt; varying vec3 vPants; varying vec3 vSkin; varying vec3 vHair;
vec3 peopleColor() {
  float s[9]; s[0] = vS0.x; s[1] = vS0.y; s[2] = vS0.z; s[3] = vS1.x; s[4] = vS1.y; s[5] = vS1.z; s[6] = vS2.x; s[7] = vS2.y; s[8] = vS2.z;
  int b = 0; float v = s[0];
  for (int i = 1; i < 9; i++) if (s[i] < v) { v = s[i]; b = i; }
  vec3 c;
  if (b == 0) c = vPants; else if (b == 1) c = vShirt; else if (b == 2) c = vSkin; else if (b == 3) c = vHair;
  else if (b == 4) c = vec3(0.012); else if (b == 5) c = vec3(0.005); else if (b == 6) c = vec3(0.76);
  else if (b == 7) c = uAccent; else c = vSkin * vec3(0.62, 0.38, 0.38);
  return c * vAO;
}`)
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse * peopleColor(), opacity );');
  };
  m.customProgramCacheKey = () => 'people-v2';
  return m;
}

// 인스턴스별 색 속성 붙이기(같은 position/normal/aMask 를 공유하는 얕은 복제 기하)
function instGeometry(src, n) {
  const g = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', '_s0', '_s1', '_s2', '_ao']) g.setAttribute(k, src.getAttribute(k));
  g.setIndex(src.index);
  g.boundingSphere = src.boundingSphere; g.boundingBox = src.boundingBox;
  for (const k of ['aShirt', 'aPants', 'aSkin', 'aHair']) {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a);
  }
  return g;
}

// 간단한 시드 난수(같은 좌석 배치면 같은 관중)
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

export async function loadPeople(opts = {}) {
  const url = opts.url || new URL('../../assets/models/people.glb', import.meta.url).href;
  const gltf = await new GLTFLoader().loadAsync(url);
  gltf.scene.updateMatrixWorld(true);
  const geos = {}, headM = {};
  gltf.scene.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld);
    g.computeBoundingSphere(); g.computeBoundingBox();
    geos[o.name] = g;
    if (o.userData.headMatrix) headM[o.name] = new THREE.Matrix4().fromArray(o.userData.headMatrix);
  });
  const mat = makeMaterial();
  const col = new THREE.Color();
  const setCol = (attr, i, hex, jitter = 0, r = Math.random) => {
    col.set(hex); if (jitter) col.offsetHSL(0, 0, (r() - 0.5) * jitter);
    attr.setXYZ(i, col.r, col.g, col.b);
  };

  /** 관중. seats: [{x, y(앉는 면 높이), z, rotY 또는 rot}] (원점 = 앉는 면 앞 가운데).
   *  opts: { seed, seatFront: 좌석 기준점에서 앉는 면 앞 모서리까지 앞(+z) 거리(기본 0),
   *          camera: 거리별 LOD 에 쓸 카메라, lodDistance: 이보다 멀면 저해상도(기본 13m),
   *          lod: 'auto'(camera 있을 때 기본) | 'high' | 'low', poses: 평소 자세 비율, castShadow(false), receiveShadow(false) }
   *  그리기 호출 = 몸(자세 5 × LOD 2) + 머리 변형 3 = 최대 13회 (관중 수와 무관, 빈 InstancedMesh 는 그리지 않음) */
  function makeCrowd(scene, seats, o = {}) {
    const r = rng(o.seed ?? 12345), N = seats.length;
    const W = o.poses || { spectator_sit: 0.52, spectator_lean: 0.2, spectator_phone: 0.07, spectator_clap: 0.17, spectator_cheer: 0.04 };
    const pick = (w) => { let x = r() * Object.values(w).reduce((a, b) => a + b, 0); for (const k in w) { x -= w[k]; if (x <= 0) return k; } return Object.keys(w)[0]; };
    const people = seats.map((s) => {
      const rot = s.rotY ?? s.rot ?? 0, f = o.seatFront || 0;
      return {
        x: s.x + Math.sin(rot) * f, y: s.y, z: s.z + Math.cos(rot) * f, rot,
        base: POSES.indexOf(pick(W)),
        cheerPose: POSES.indexOf(r() < 0.55 ? 'spectator_clap' : 'spectator_cheer'),
        th: 0.05 + r() * 0.9,                             // 응원 세기가 이 값보다 크면 응원 자세로
        hair: (() => { const h = r(); return h < 0.42 ? -1 : h < 0.64 ? 0 : h < 0.78 ? 1 : 2; })(),
        shirt: SHIRTS[Math.floor(r() * SHIRTS.length)], pants: PANTS[Math.floor(r() * PANTS.length)],
        skin: SKINS[Math.floor(r() * SKINS.length)], hairC: HAIRC[Math.floor(r() * HAIRC.length)],
        sc: 0.93 + r() * 0.13, wide: 0.94 + r() * 0.14, yaw: (r() - 0.5) * 0.22, ph: r() * 6.283, jr: r(),
        pose: -1, slot: -1,
      };
    });
    const mk = (name) => {
      const im = new THREE.InstancedMesh(instGeometry(geos[name], N), mat, N);
      im.count = 0; im.frustumCulled = false; im.castShadow = !!o.castShadow; im.receiveShadow = !!o.receiveShadow;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.name = 'crowd_' + name; scene.add(im); return im;
    };
    // 몸: [LOD0 자세 5개, LOD1 자세 5개], 머리 변형 3개 → 최대 13 그리기
    const lodMode = o.lod || (o.camera ? 'auto' : (N > 300 ? 'low' : 'high'));
    const useLow = lodMode !== 'high', useHigh = lodMode !== 'low';
    const bodyIM = [...POSES.map(n => useHigh ? mk(n) : null), ...POSES.map(n => useLow ? mk(geos[n + '_lod1'] ? n + '_lod1' : n) : null)];
    const hairIM = HAIRS.map(mk);
    const LOD_D2 = (o.lodDistance ?? 13) ** 2;
    const camPos = new THREE.Vector3();
    for (const p of people) p.lod = useHigh ? 0 : 1;

    // 자세/LOD 별로 칸(slot)을 다시 나누고 색을 다시 쓴다(바뀐 사람이 있을 때만)
    function reassign(cheer) {
      let changed = false;
      if (lodMode === 'auto') o.camera.getWorldPosition(camPos);
      for (const p of people) {
        const np = cheer > p.th ? p.cheerPose : p.base;
        if (np !== p.pose) { p.pose = np; changed = true; }
        if (lodMode === 'auto') {
          const d2 = (p.x - camPos.x) ** 2 + (p.y - camPos.y) ** 2 + (p.z - camPos.z) ** 2;
          const nl = d2 > LOD_D2 * (p.lod ? 0.85 : 1) ? 1 : 0;              // 경계에서 깜빡임 방지(히스테리시스)
          if (nl !== p.lod) { p.lod = nl; changed = true; }
        }
      }
      if (!changed) return;
      const cnt = bodyIM.map(() => 0), hcnt = HAIRS.map(() => 0);
      for (const p of people) {
        p.b = p.lod * POSES.length + p.pose;
        const im = bodyIM[p.b], i = cnt[p.b]++; p.slot = i;
        const g = im.geometry.attributes;
        setCol(g.aShirt, i, p.shirt); setCol(g.aPants, i, p.pants); setCol(g.aSkin, i, p.skin); setCol(g.aHair, i, p.hairC);
        if (p.hair >= 0) {
          const hm = hairIM[p.hair], j = hcnt[p.hair]++; p.hslot = j; const h = hm.geometry.attributes;
          setCol(h.aShirt, j, p.shirt); setCol(h.aPants, j, p.pants); setCol(h.aSkin, j, p.skin); setCol(h.aHair, j, p.hairC);
        }
      }
      const flush = (im, c) => { if (!im) return; im.count = c; im.visible = c > 0; for (const a of ['aShirt', 'aPants', 'aSkin', 'aHair']) im.geometry.attributes[a].needsUpdate = true; };
      bodyIM.forEach((im, k) => flush(im, cnt[k])); hairIM.forEach((im, k) => flush(im, hcnt[k]));
    }

    const M = new THREE.Matrix4(), H = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3();
    function place(t, cheer) {
      for (const p of people) {
        const cheering = p.pose === p.cheerPose && cheer > p.th;
        const bob = cheering ? Math.max(0, Math.sin(t * (p.pose === 2 ? 7.5 : 11) + p.ph)) * (p.pose === 2 ? 0.07 : 0.025) * Math.min(1, cheer * 1.5) : 0;
        const look = Math.sin(t * 0.23 + p.ph) * 0.06 + Math.sin(t * 0.071 + p.ph * 2) * 0.05;     // 천천히 두리번
        const breath = 1 + Math.sin(t * 1.7 + p.ph) * 0.006;
        e.set(cheering ? -0.05 : Math.sin(t * 0.5 + p.ph) * 0.012, p.rot + p.yaw + look, 0);
        q.setFromEuler(e);
        P.set(p.x, p.y + bob, p.z); S.set(p.sc * p.wide, p.sc * breath, p.sc);
        M.compose(P, q, S);
        bodyIM[p.b].setMatrixAt(p.slot, M);
        if (p.hair >= 0) hairIM[p.hair].setMatrixAt(p.hslot, H.multiplyMatrices(M, headM[POSES[p.pose]]));
      }
      for (const im of bodyIM) if (im) im.instanceMatrix.needsUpdate = true;
      for (const im of hairIM) im.instanceMatrix.needsUpdate = true;
    }
    const allIM = [...bodyIM.filter(Boolean), ...hairIM];

    let amt = 0, t = 0, acc = 1;
    reassign(0); place(0, 0);
    return {
      meshes: allIM,
      count: N,
      /** 매 프레임 호출. 평소엔 0.25초마다, 응원 중엔 30fps 로만 행렬 갱신(가벼움) */
      update(dt, time) {
        t = time ?? t + dt; amt = Math.max(0, amt - dt * 0.35);
        acc += dt;
        if (acc < (amt > 0.01 ? 1 / 30 : 0.25)) return;
        acc = 0; reassign(amt); place(t, amt);
      },
      /** 카메라를 크게 옮긴 직후 바로 LOD 를 다시 고르게 할 때 */
      refresh() { acc = 1; },
      /** 응원 시작: amount 0..1 → 그 비율만큼 박수/만세 자세로 바뀌고 들썩이다가 몇 초에 걸쳐 가라앉음 */
      cheer(amount = 1) { amt = Math.max(amt, Math.min(1, amount)); acc = 1; },
      dispose() { for (const im of allIM) { scene.remove(im); im.geometry.dispose(); } },
    };
  }

  /** 심판 1명(Object3D). kind: 'umpire'(태블릿 든 주심) | 'judge'(무릎에 손 올린 선심/서비스 심판).
   *  원점 = 앉는 면 앞 가운데, 발바닥 y=-0.45, 로컬 +Z 를 봄. opts: { skin, hair, jacket, pants, hairStyle: 'long'|'pony'|'cap'|null } */
  function makeOfficial(kind = 'judge', oo = {}) {
    const name = OFFICIALS[kind] || kind;
    const g = new THREE.Group(); g.name = name;
    const r = rng(oo.seed ?? (Math.random() * 1e9) | 0);
    const add = (geoName, M) => {
      const im = new THREE.InstancedMesh(instGeometry(geos[geoName], 1), mat, 1);
      const a = im.geometry.attributes;
      setCol(a.aShirt, 0, oo.jacket || '#1b2a4a'); setCol(a.aPants, 0, oo.pants || '#20242c');
      setCol(a.aSkin, 0, oo.skin || SKINS[Math.floor(r() * 5)]); setCol(a.aHair, 0, oo.hair || HAIRC[Math.floor(r() * 6)]);
      im.setMatrixAt(0, M || new THREE.Matrix4()); im.castShadow = true; im.receiveShadow = true; im.name = geoName;
      g.add(im);
    };
    add(name);
    if (oo.hairStyle) add('hair_' + oo.hairStyle, headM[name]);
    return g;
  }

  return { makeCrowd, makeOfficial, geometries: geos, headMatrices: headM, material: mat, POSES, HAIRS };
}
