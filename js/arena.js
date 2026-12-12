// 국제 대회 경기장: 초록 코트 매트, 광고판(LED), 관중석과 관중, 심판석·선심, 전광판, 조명(그림자)
import * as THREE from 'three';
import { makeNet } from './models.js?v=20261210h';

// V: venue.js의 블렌더 모델(loadVenue 결과). 없으면(불러오기 실패) 예전 코드 모델로 그림
export function buildArena(scene, renderer, C, V = null, P = null, camera = null) {
  const { COURT, HALF_W, NET_X, NET_H } = C;
  const rnd = (a, b) => a + Math.random() * (b - a);
  scene.background = new THREE.Color('#0b0f17');
  scene.fog = new THREE.Fog('#0b0f17', 45, 95);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  // ---- 조명: 어두운 관중석 + 밝은 코트
  scene.add(new THREE.HemisphereLight(0xf2f6ff, 0x24324a, 1.05));
  const key = new THREE.DirectionalLight(0xffffff, 1.7);
  key.position.set(COURT / 2 - 2, 16, 3); key.target.position.set(COURT / 2, 0, 0);
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -11, right: 11, top: 8, bottom: -8, near: 4, far: 30 });
  key.shadow.bias = -0.0005; key.shadow.normalBias = 0.02;
  scene.add(key, key.target);
  for (const x of [1, COURT - 1]) { const s = new THREE.PointLight(0xfff4e0, 25, 18, 1.6); s.position.set(x, 9, 0); scene.add(s); }

  if (V) scene.add(V.court());   // 블렌더: 바닥·경기 구역·매트(결 텍스처)·BWF 라인·빨간 카펫
  else {
  // ---- 바닥: 체육관 바닥 → 경기 구역 초록 매트 → 코트
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 80), new THREE.MeshStandardMaterial({ color: '#1b2c47', roughness: 0.9 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(COURT / 2, -0.01, 0); floor.receiveShadow = true; scene.add(floor);
  const fop = new THREE.Mesh(new THREE.PlaneGeometry(COURT + 8, HALF_W * 2 + 6.5), new THREE.MeshStandardMaterial({ color: '#3f8fcc', roughness: 0.85 }));
  fop.rotation.x = -Math.PI / 2; fop.position.set(COURT / 2, -0.006, 0); fop.receiveShadow = true; scene.add(fop);
  // 코트 매트 테두리(라인 밖 초록 여백)
  const mat = new THREE.Mesh(new THREE.PlaneGeometry(COURT + 1.6, HALF_W * 2 + 1.4), new THREE.MeshStandardMaterial({ color: '#0f9c62', roughness: 0.8 }));
  mat.rotation.x = -Math.PI / 2; mat.position.set(COURT / 2, -0.003, 0); mat.receiveShadow = true; scene.add(mat);
  // 심판석 쪽 빨간 무늬 카펫 (네트 양옆)
  {
    const cc = document.createElement('canvas'); cc.width = 256; cc.height = 128; const g = cc.getContext('2d');
    g.fillStyle = '#e8735f'; g.fillRect(0, 0, 256, 128); g.strokeStyle = '#c94a3d'; g.lineWidth = 5;
    for (let i = 0; i < 6; i++) { g.beginPath(); g.arc(128, 128, 24 + i * 22, Math.PI, 0); g.stroke(); }
    const ct = new THREE.CanvasTexture(cc); ct.colorSpace = THREE.SRGBColorSpace;
    for (const sz of [-1, 1]) {
      const cp = new THREE.Mesh(new THREE.PlaneGeometry(7, 2.2), new THREE.MeshStandardMaterial({ map: ct, roughness: 0.9 }));
      cp.rotation.x = -Math.PI / 2; cp.rotation.z = sz > 0 ? Math.PI : 0; cp.position.set(NET_X, -0.002, sz * (HALF_W + 2.1)); cp.receiveShadow = true; scene.add(cp);
    }
  }

  const PX = 100, cv = document.createElement('canvas');
  cv.width = COURT * PX; cv.height = HALF_W * 2 * PX;
  const c = cv.getContext('2d');
  c.fillStyle = '#12ad6c'; c.fillRect(0, 0, cv.width, cv.height);
  // 매트 이음매(살짝 다른 결)
  for (let i = 1; i < 4; i++) { c.fillStyle = 'rgba(0,0,0,0.05)'; c.fillRect(0, (cv.height / 4) * i - 1, cv.width, 2); }
  c.strokeStyle = '#ffffff'; c.lineWidth = 4;
  const L = (x1, z1, x2, z2) => { c.beginPath(); c.moveTo(x1 * PX, (z1 + HALF_W) * PX); c.lineTo(x2 * PX, (z2 + HALF_W) * PX); c.stroke(); };
  c.strokeRect(2, 2, cv.width - 4, cv.height - 4);                          // 복식 바깥선
  L(0, -2.59, COURT, -2.59); L(0, 2.59, COURT, 2.59);                       // 단식 옆줄
  for (const x of [NET_X - 1.98, NET_X + 1.98, 0.76, COURT - 0.76]) L(x, -HALF_W, x, HALF_W); // 숏/롱 서비스 라인
  L(0, 0, NET_X - 1.98, 0); L(NET_X + 1.98, 0, COURT, 0);                    // 센터 라인
  const tex = new THREE.CanvasTexture(cv); tex.anisotropy = 8; tex.colorSpace = THREE.SRGBColorSpace;
  const court = new THREE.Mesh(new THREE.PlaneGeometry(COURT, HALF_W * 2), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }));
  court.rotation.x = -Math.PI / 2; court.position.set(COURT / 2, 0, 0); court.receiveShadow = true; scene.add(court);
  }

  // ---- 네트: models.js의 BWF 규격 네트(그물·테이프·대회용 기둥)
  scene.add((C.makeNet || makeNet)({ x: NET_X, halfWidth: HALF_W, topY: NET_H }));   // 블렌더 네트(없으면 코드 모델)

  // ---- LED 광고판 (이름은 가상의 대회)
  const boardTexts = ['PHONMINTON OPEN 2026', 'SMASH WORLD TOUR', 'SWING · SENSE · SCORE', 'SHUTTLE LEAGUE', 'NET PLAY ARENA'];
  // 채도를 낮춘 차분한 색(사용자 요청: 원색 광고판이 촌스러움). [바탕, 글자, 포인트 띠]
  const boardColors = [['#1f2d4d', '#f4f4f2', '#e0702e'], ['#ecece8', '#1f2d4d', '#1f2d4d'], ['#5e2f38', '#f1e6e6', '#d9b9a0'], ['#2c3f3b', '#e6eee9', '#9cc3b0'], ['#34353c', '#efefec', '#e0702e']];
  const boards = [];
  function boardTex(len) {
    const bc = document.createElement('canvas'); bc.width = Math.round(len * 64); bc.height = 64;
    const g = bc.getContext('2d'); let x = 0, k = Math.floor(rnd(0, 5));
    while (x < bc.width) {
      const [bg, fg, ac] = boardColors[k % 5], txt = boardTexts[k % 5], w = 420;
      g.fillStyle = bg; g.fillRect(x, 0, w, 64); g.fillStyle = ac; g.fillRect(x, 0, 6, 64);
      g.fillStyle = fg; g.font = '600 20px system-ui, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, x + w / 2 + 3, 34); x += w; k++;
    }
    const t = new THREE.CanvasTexture(bc); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; return t;
  }
  function board(len, x, z, rotY, y = 0.4, h = 0.8) {
    const t = boardTex(len);
    if (V) {   // 블렌더 LED 광고판 하우징(쐐기형) + 화면 재질에 캔버스 텍스처
      const b = V.boardFrame(len, h);
      Object.assign(b.userData.screen, { map: t, emissiveMap: t, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0.38 }); b.userData.screen.needsUpdate = true;
      b.position.set(x, y, z); b.rotation.y = rotY; scene.add(b); boards.push(t); return;
    }
    const m = new THREE.Mesh(new THREE.BoxGeometry(len, h, 0.12), [0, 0, 0, 0, 0, 0].map((_, i) =>
      i === 4 ? new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: '#ffffff', emissiveIntensity: 0.38 }) : new THREE.MeshStandardMaterial({ color: '#111' })));
    m.position.set(x, y, z); m.rotation.y = rotY; scene.add(m); boards.push(t);
  }
  const BX0 = -4.2, BX1 = COURT + 3.8, BZ = HALF_W + 3.2;
  board(BZ * 2, BX1, 0, -Math.PI / 2);                  // 먼 쪽 끝
  board(BZ * 2 + 4, BX1 + 3.5, 0, -Math.PI / 2, 1.45, 0.9);   // 먼 쪽 뒷줄(높게)
  board(BX1 - BX0 - 3, COURT / 2 + 1.5, -BZ, 0);        // 왼쪽 옆
  board(BX1 - BX0 - 3, COURT / 2 + 1.5, BZ, Math.PI);   // 오른쪽 옆

  // ---- 관중석 + 관중 (인스턴스)
  const seats = [];
  function stand(cx, cz, len, rotY, rows, d0) {
    const fwd = new THREE.Vector3(Math.sin(rotY), 0, Math.cos(rotY));      // 관중석 → 코트 방향의 반대(바깥쪽)
    const side = new THREE.Vector3(Math.cos(rotY), 0, -Math.sin(rotY));
    for (let rI = 0; rI < rows; rI++) {
      const dist = d0 + rI * 0.85, h = 1.6 + rI * 0.45;
      const step = new THREE.Mesh(new THREE.BoxGeometry(len, h, 0.85), new THREE.MeshStandardMaterial({ color: rI % 2 ? '#1d4a33' : '#22563b', roughness: 1 }));
      step.position.set(cx + fwd.x * dist, h / 2, cz + fwd.z * dist); step.rotation.y = rotY; scene.add(step);
      for (let s = -len / 2 + 0.3; s < len / 2 - 0.2; s += 0.55) {
        if (Math.random() < 0.55) continue;
        seats.push({ x: cx + fwd.x * (dist + 0.1) + side.x * s, y: h, z: cz + fwd.z * (dist + 0.1) + side.z * s, rot: rotY + Math.PI });
      }
    }
  }
  if (V) {   // 블렌더 관중석(계단·난간·통로) + 초록 접이식 의자(인스턴스), 관중은 의자 위에
    scene.add(V.stands(), V.seats());
    for (const sl of V.seatSlots()) if (Math.random() >= 0.55) seats.push({ x: sl.x, y: sl.y + 0.44, z: sl.z, rot: sl.rot });
  } else {
    stand(COURT / 2, -BZ, BX1 - BX0 + 4, Math.PI, 11, 3.0);     // 왼쪽
    stand(COURT / 2, BZ, BX1 - BX0 + 4, 0, 11, 3.0);            // 오른쪽
    stand(BX1, 0, BZ * 2 + 4, Math.PI / 2, 11, 4.0);            // 먼 쪽 끝
  }
  let people = null, placeCrowd = () => {}, simpleCrowd = [];   // simpleCrowd: 관중 모델이 오기 전 임시 관중(나중에 setPeople로 바꿈)
  if (P) people = P.makeCrowd(scene, seats, { seatFront: V ? 0.24 : 0, camera, lodDistance: 10, seed: 2026 });
  else {
    const n = seats.length;
    const bodyI = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.17, 0.32, 3, 8), new THREE.MeshStandardMaterial({ roughness: 1 }), n);
    const headI = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 10, 8), new THREE.MeshStandardMaterial({ roughness: 1 }), n);
    const shirts = ['#222831', '#f1faee', '#3a506b', '#1d3557', '#8d99ae', '#e9e9e9', '#5c4d3c', '#111', '#b23a48', '#ffffff', '#2b2d42', '#d9d9d9'];
    const skins = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac'];
    const crowd = seats.map(s => ({ ...s, ph: rnd(0, 6.28), excite: 0 }));
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), col = new THREE.Color();
    crowd.forEach((s, i) => {
      bodyI.setColorAt(i, col.set(shirts[i % shirts.length]).offsetHSL(0, 0, rnd(-0.08, 0.08)));
      headI.setColorAt(i, col.set(skins[Math.floor(rnd(0, skins.length))]));
    });
    placeCrowd = function (t, cheer) {
      crowd.forEach((s, i) => {
        const jump = cheer > 0 ? Math.max(0, Math.sin(t * 9 + s.ph)) * 0.18 * cheer : 0;
        const sway = Math.sin(t * 1.3 + s.ph) * 0.015;
        q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, s.rot);
        pos.set(s.x + sway, s.y + 0.33 + jump, s.z); mtx.compose(pos, q, one); bodyI.setMatrixAt(i, mtx);
        pos.y += 0.38; mtx.compose(pos, q, one); headI.setMatrixAt(i, mtx);
      });
      bodyI.instanceMatrix.needsUpdate = headI.instanceMatrix.needsUpdate = true;
    };
    placeCrowd(0, 0); scene.add(bodyI, headI); simpleCrowd = [bodyI, headI];
  }

  // ---- 심판(주심 높은 의자, 서비스 심판, 선심)
  const blazer = new THREE.MeshStandardMaterial({ color: '#1b2a4a' }), pants = new THREE.MeshStandardMaterial({ color: '#222831' }), skin = new THREE.MeshStandardMaterial({ color: '#e0ac69' });
  const offs = [];   // 심판 묶음(관중 모델이 늦게 오면 다시 만듦)
  function official(x, y, z, faceX, faceZ, withChair = true) {
    const g = new THREE.Group(); offs.push(g);
    if (P) {
      const umpire = !withChair;
      const o = P.makeOfficial(umpire ? 'umpire' : 'judge', { seed: Math.round(x * 17 + z * 31) });
      o.rotation.y = Math.PI / 2;
      if (umpire) o.position.set(0.25, 0.45, 0); else o.position.set(0.27, 0.46, 0);
      g.add(o);
      if (V && withChair) { const chair = V.judgeChair(); chair.position.set(0.05, 0, 0); g.add(chair); }
    } else {
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.38, 3, 8), blazer); body.position.y = 0.78; g.add(body);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), skin); head.position.y = 1.2; g.add(head);
      const legs = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.3), pants); legs.position.set(0.18, 0.5, 0); g.add(legs);
      const shins = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.45, 0.28), pants); shins.position.set(0.36, 0.23, 0); g.add(shins);
      if (V) { if (withChair) { const chair = V.judgeChair(); chair.position.set(0.05, 0, 0); g.add(chair); } }
      else { const chair = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.06, 0.45), new THREE.MeshStandardMaterial({ color: '#333' })); chair.position.set(0.05, 0.42, 0); g.add(chair); }
    }
    g.position.set(x, y, z); g.rotation.y = Math.atan2(-faceZ, faceX);
    g.traverse(m => { if (m.isMesh) m.castShadow = true; });
    scene.add(g);
  }
  { // 주심 의자
    const ux = NET_X, uz = -HALF_W - 1.6;
    if (V) scene.add(V.umpireChair(ux, uz));
    else {
      const frame = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.55, 1.7, 4), new THREE.MeshStandardMaterial({ color: '#2346a8' }));
      frame.rotation.y = Math.PI / 4; frame.position.set(ux, 0.85, uz); frame.castShadow = true; scene.add(frame);
    }
  }
  function officials() {
    const ux = NET_X, uz = -HALF_W - 1.6;
    official(ux, 1.7, uz, 0, 1, false);
    official(NET_X, 0, HALF_W + 1.4, 0, -1);                               // 서비스 심판
    for (const [x, z, fx, fz] of [
      [2.4, -HALF_W - 2.5, 0, 1], [COURT - 2.4, -HALF_W - 2.5, 0, 1], [2.4, HALF_W + 2.5, 0, -1], [COURT - 2.4, HALF_W + 2.5, 0, -1]]) official(x, 0, z, fx, fz);
  }
  officials();

  // ---- 전광판 (먼 쪽 끝 위)
  const sc = document.createElement('canvas'); sc.width = 512; sc.height = 192;
  const sctx = sc.getContext('2d');
  const stex = new THREE.CanvasTexture(sc); stex.colorSpace = THREE.SRGBColorSpace;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(8, 3), new THREE.MeshBasicMaterial({ map: stex }));
  screen.position.set(BX1 + 9, 11.5, 0); screen.rotation.y = -Math.PI / 2;   // 화면 위 점수판과 겹쳐서 장면에는 넣지 않음
  function setScore(a, b, labelA = '나', labelB = 'AI') {
    sctx.fillStyle = '#05070c'; sctx.fillRect(0, 0, 512, 192);
    sctx.fillStyle = '#ffd60a'; sctx.font = 'bold 24px system-ui'; sctx.textAlign = 'center'; sctx.fillText('PHONMINTON OPEN', 256, 34);
    sctx.font = 'bold 30px system-ui'; sctx.fillStyle = '#fff';
    sctx.textAlign = 'left'; sctx.fillText(labelA, 30, 100); sctx.fillText(labelB, 30, 160);
    sctx.textAlign = 'right'; sctx.font = 'bold 54px ui-monospace, monospace'; sctx.fillStyle = '#7dff9a';
    sctx.fillText(String(a), 480, 108); sctx.fillText(String(b), 480, 170);
    stex.needsUpdate = true;
  }
  setScore(0, 0);

  let cheer = 0, t = 0, crowdT = 0;
  return {
    setScore,
    // 관중 모델(people.glb)을 늦게 받았을 때: 임시 관중·심판을 빼고 모델로 바꿔 넣음 (game3d.js가 랠리 중이 아닐 때 부름)
    setPeople(np) {
      if (people || !np) return;
      for (const m of simpleCrowd) { scene.remove(m); m.geometry.dispose(); m.material.dispose(); } simpleCrowd = []; placeCrowd = () => {};
      for (const g of offs.splice(0)) scene.remove(g);
      P = np; people = P.makeCrowd(scene, seats, { seatFront: V ? 0.24 : 0, camera, lodDistance: 10, seed: 2026 });
      officials();
    },
    cheer(amount = 1) { cheer = Math.max(cheer, amount); if (people) people.cheer(amount); },
    update(dt) {
      t += dt;
      for (const b of boards) b.offset.x = (b.offset.x + dt * 0.012) % 1;
      if (people) { people.update(dt, t); return; }
      cheer = Math.max(0, cheer - dt * 0.5);
      crowdT += dt;
      if (crowdT > (cheer > 0 ? 0.033 : 0.25)) { crowdT = 0; placeCrowd(t, cheer); }   // 평소엔 가끔만 갱신(가벼움)
    },
  };
}
