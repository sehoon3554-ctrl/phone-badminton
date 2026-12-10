// 국제 대회 경기장: 초록 코트 매트, 광고판(LED), 관중석과 관중, 심판석·선심, 전광판, 조명(그림자)
import * as THREE from 'three';

export function buildArena(scene, renderer, C) {
  const { COURT, HALF_W, NET_X, NET_H } = C;
  const rnd = (a, b) => a + Math.random() * (b - a);
  scene.background = new THREE.Color('#0a0d14');
  scene.fog = new THREE.Fog('#0a0d14', 30, 70);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  // ---- 조명: 어두운 관중석 + 밝은 코트
  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x1a1f2a, 0.55));
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(COURT / 2 - 2, 16, 3); key.target.position.set(COURT / 2, 0, 0);
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -11, right: 11, top: 8, bottom: -8, near: 4, far: 30 });
  key.shadow.bias = -0.0005; key.shadow.normalBias = 0.02;
  scene.add(key, key.target);
  for (const x of [1, COURT - 1]) { const s = new THREE.PointLight(0xfff4e0, 25, 18, 1.6); s.position.set(x, 9, 0); scene.add(s); }

  // ---- 바닥: 체육관 바닥 → 경기 구역 초록 매트 → 코트
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(90, 60), new THREE.MeshStandardMaterial({ color: '#16243a', roughness: 0.9 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(COURT / 2, -0.01, 0); floor.receiveShadow = true; scene.add(floor);
  const fop = new THREE.Mesh(new THREE.PlaneGeometry(COURT + 7, HALF_W * 2 + 5), new THREE.MeshStandardMaterial({ color: '#1f6a45', roughness: 0.85 }));
  fop.rotation.x = -Math.PI / 2; fop.position.set(COURT / 2, -0.004, 0); fop.receiveShadow = true; scene.add(fop);

  const PX = 100, cv = document.createElement('canvas');
  cv.width = COURT * PX; cv.height = HALF_W * 2 * PX;
  const c = cv.getContext('2d');
  c.fillStyle = '#26804f'; c.fillRect(0, 0, cv.width, cv.height);
  // 매트 이음매(살짝 다른 결)
  for (let i = 1; i < 4; i++) { c.fillStyle = 'rgba(0,0,0,0.05)'; c.fillRect(0, (cv.height / 4) * i - 1, cv.width, 2); }
  c.strokeStyle = '#f4f6f5'; c.lineWidth = 4;
  const L = (x1, z1, x2, z2) => { c.beginPath(); c.moveTo(x1 * PX, (z1 + HALF_W) * PX); c.lineTo(x2 * PX, (z2 + HALF_W) * PX); c.stroke(); };
  c.strokeRect(2, 2, cv.width - 4, cv.height - 4);                          // 복식 바깥선
  L(0, -2.59, COURT, -2.59); L(0, 2.59, COURT, 2.59);                       // 단식 옆줄
  for (const x of [NET_X - 1.98, NET_X + 1.98, 0.76, COURT - 0.76]) L(x, -HALF_W, x, HALF_W); // 숏/롱 서비스 라인
  L(0, 0, NET_X - 1.98, 0); L(NET_X + 1.98, 0, COURT, 0);                    // 센터 라인
  const tex = new THREE.CanvasTexture(cv); tex.anisotropy = 8; tex.colorSpace = THREE.SRGBColorSpace;
  const court = new THREE.Mesh(new THREE.PlaneGeometry(COURT, HALF_W * 2), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }));
  court.rotation.x = -Math.PI / 2; court.position.set(COURT / 2, 0, 0); court.receiveShadow = true; scene.add(court);

  // ---- 네트: 그물 텍스처 + 흰 테이프 + 기둥
  {
    const nc = document.createElement('canvas'); nc.width = 64; nc.height = 64;
    const g = nc.getContext('2d'); g.strokeStyle = 'rgba(20,20,20,0.95)'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(0, 1); g.lineTo(64, 1); g.moveTo(1, 0); g.lineTo(1, 64); g.stroke();
    const nt = new THREE.CanvasTexture(nc); nt.wrapS = nt.wrapT = THREE.RepeatWrapping; nt.repeat.set((HALF_W * 2 + 0.1) / 0.02 / 1.6, 0.76 / 0.02 / 1.6);
    const net = new THREE.Mesh(new THREE.PlaneGeometry(HALF_W * 2 + 0.1, 0.72),
      new THREE.MeshBasicMaterial({ map: nt, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    net.rotation.y = Math.PI / 2; net.position.set(NET_X, NET_H - 0.4, 0); scene.add(net);
    const tape = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.075, HALF_W * 2 + 0.1), new THREE.MeshStandardMaterial({ color: '#ffffff' }));
    tape.position.set(NET_X, NET_H - 0.035, 0); scene.add(tape);
    for (const z of [-HALF_W, HALF_W]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, NET_H), new THREE.MeshStandardMaterial({ color: '#1c5c3a' }));
      post.position.set(NET_X, NET_H / 2, z); post.castShadow = true; scene.add(post);
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.3), new THREE.MeshStandardMaterial({ color: '#16492e' }));
      base.position.set(NET_X, 0.04, z + Math.sign(z) * 0.18); scene.add(base);
    }
  }

  // ---- LED 광고판 (이름은 가상의 대회)
  const boardTexts = ['PHONE BADMINTON OPEN 2026', 'SMASH WORLD TOUR', 'SWING · SENSE · SCORE', 'SHUTTLE LEAGUE', 'NET PLAY ARENA'];
  const boardColors = [['#0b3d91', '#ffffff'], ['#e85d04', '#ffffff'], ['#111111', '#ffd60a'], ['#00897b', '#ffffff'], ['#6a1b9a', '#ffffff']];
  const boards = [];
  function boardTex(len) {
    const bc = document.createElement('canvas'); bc.width = Math.round(len * 64); bc.height = 64;
    const g = bc.getContext('2d'); let x = 0, k = Math.floor(rnd(0, 5));
    while (x < bc.width) {
      const [bg, fg] = boardColors[k % 5], txt = boardTexts[k % 5], w = 640;
      g.fillStyle = bg; g.fillRect(x, 0, w, 64); g.fillStyle = fg; g.font = 'bold 34px system-ui, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, x + w / 2, 34); x += w; k++;
    }
    const t = new THREE.CanvasTexture(bc); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; return t;
  }
  function board(len, x, z, rotY) {
    const t = boardTex(len);
    const m = new THREE.Mesh(new THREE.BoxGeometry(len, 0.8, 0.12), [0, 0, 0, 0, 0, 0].map((_, i) =>
      i === 4 ? new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: '#ffffff', emissiveIntensity: 0.55 }) : new THREE.MeshStandardMaterial({ color: '#111' })));
    m.position.set(x, 0.4, z); m.rotation.y = rotY; scene.add(m); boards.push(t);
  }
  const BX0 = -3.6, BX1 = COURT + 3.6, BZ = HALF_W + 2.9;
  board(BZ * 2, BX1, 0, -Math.PI / 2);                  // 먼 쪽 끝
  board(BZ * 2, BX0, 0, Math.PI / 2);                   // 내 쪽 끝 (카메라 뒤)
  board(BX1 - BX0, COURT / 2, -BZ, 0);                  // 왼쪽 옆
  board(BX1 - BX0, COURT / 2, BZ, Math.PI);             // 오른쪽 옆

  // ---- 관중석 + 관중 (인스턴스)
  const seats = [];
  function stand(cx, cz, len, rotY, rows, d0) {
    const fwd = new THREE.Vector3(Math.sin(rotY), 0, Math.cos(rotY));      // 관중석 → 코트 방향의 반대(바깥쪽)
    const side = new THREE.Vector3(Math.cos(rotY), 0, -Math.sin(rotY));
    for (let rI = 0; rI < rows; rI++) {
      const dist = d0 + rI * 0.85, h = 0.5 + rI * 0.45;
      const step = new THREE.Mesh(new THREE.BoxGeometry(len, h, 0.85), new THREE.MeshStandardMaterial({ color: rI % 2 ? '#1b2230' : '#202838', roughness: 1 }));
      step.position.set(cx + fwd.x * dist, h / 2, cz + fwd.z * dist); step.rotation.y = rotY; scene.add(step);
      for (let s = -len / 2 + 0.3; s < len / 2 - 0.2; s += 0.55) {
        if (Math.random() < 0.18) continue;
        seats.push({ x: cx + fwd.x * (dist + 0.1) + side.x * s, y: h, z: cz + fwd.z * (dist + 0.1) + side.z * s, rot: rotY + Math.PI });
      }
    }
  }
  stand(COURT / 2, -BZ, BX1 - BX0 + 4, Math.PI, 11, 2.2);     // 왼쪽
  stand(COURT / 2, BZ, BX1 - BX0 + 4, 0, 11, 2.2);            // 오른쪽
  stand(BX1, 0, BZ * 2 + 4, Math.PI / 2, 11, 2.6);            // 먼 쪽 끝
  const n = seats.length;
  const bodyI = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.17, 0.32, 3, 8), new THREE.MeshStandardMaterial({ roughness: 1 }), n);
  const headI = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 10, 8), new THREE.MeshStandardMaterial({ roughness: 1 }), n);
  const shirts = ['#e63946', '#f1faee', '#457b9d', '#1d3557', '#ffb703', '#2a9d8f', '#e76f51', '#8d99ae', '#222', '#c1121f', '#ffffff', '#0077b6'];
  const skins = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac'];
  const crowd = seats.map(s => ({ ...s, ph: rnd(0, 6.28), excite: 0 }));
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), col = new THREE.Color();
  crowd.forEach((s, i) => {
    bodyI.setColorAt(i, col.set(shirts[i % shirts.length]).offsetHSL(0, 0, rnd(-0.08, 0.08)));
    headI.setColorAt(i, col.set(skins[Math.floor(rnd(0, skins.length))]));
  });
  function placeCrowd(t, cheer) {
    crowd.forEach((s, i) => {
      const jump = cheer > 0 ? Math.max(0, Math.sin(t * 9 + s.ph)) * 0.18 * cheer : 0;
      const sway = Math.sin(t * 1.3 + s.ph) * 0.015;
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, s.rot);
      pos.set(s.x + sway, s.y + 0.33 + jump, s.z); mtx.compose(pos, q, one); bodyI.setMatrixAt(i, mtx);
      pos.y += 0.38; mtx.compose(pos, q, one); headI.setMatrixAt(i, mtx);
    });
    bodyI.instanceMatrix.needsUpdate = headI.instanceMatrix.needsUpdate = true;
  }
  placeCrowd(0, 0); scene.add(bodyI, headI);

  // ---- 심판(주심 높은 의자, 서비스 심판, 선심)
  const blazer = new THREE.MeshStandardMaterial({ color: '#1b2a4a' }), pants = new THREE.MeshStandardMaterial({ color: '#222831' }), skin = new THREE.MeshStandardMaterial({ color: '#e0ac69' });
  function official(x, y, z, faceX, faceZ) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.38, 3, 8), blazer); body.position.y = 0.78; g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), skin); head.position.y = 1.2; g.add(head);
    const legs = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.3), pants); legs.position.set(0.18, 0.5, 0); g.add(legs);
    const shins = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.45, 0.28), pants); shins.position.set(0.36, 0.23, 0); g.add(shins);
    const chair = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.06, 0.45), new THREE.MeshStandardMaterial({ color: '#333' })); chair.position.set(0.05, 0.42, 0); g.add(chair);
    g.position.set(x, y, z); g.rotation.y = Math.atan2(-faceZ, faceX);
    g.traverse(m => { if (m.isMesh) m.castShadow = true; });
    scene.add(g);
  }
  { // 주심 의자
    const ux = NET_X, uz = HALF_W + 1.5;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.7, 0.7), new THREE.MeshStandardMaterial({ color: '#2b2d42' }));
    frame.position.set(ux, 0.85, uz); frame.castShadow = true; scene.add(frame);
    official(ux, 1.7, uz, 0, -1);
    official(NET_X, 0, -HALF_W - 1.2, 0, 1);                               // 서비스 심판
  }
  for (const [x, z, fx, fz] of [[COURT + 1.6, -1.6, -1, 0], [COURT + 1.6, 1.6, -1, 0], [-1.6, -1.6, 1, 0], [-1.6, 1.6, 1, 0],
    [2.6, -HALF_W - 1.6, 0, 1], [COURT - 2.6, -HALF_W - 1.6, 0, 1], [2.6, HALF_W + 1.6, 0, -1], [COURT - 2.6, HALF_W + 1.6, 0, -1]]) official(x, 0, z, fx, fz);

  // ---- 전광판 (먼 쪽 끝 위)
  const sc = document.createElement('canvas'); sc.width = 512; sc.height = 192;
  const sctx = sc.getContext('2d');
  const stex = new THREE.CanvasTexture(sc); stex.colorSpace = THREE.SRGBColorSpace;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(8, 3), new THREE.MeshBasicMaterial({ map: stex }));
  screen.position.set(BX1 + 9, 11.5, 0); screen.rotation.y = -Math.PI / 2;   // 화면 위 점수판과 겹쳐서 장면에는 넣지 않음
  function setScore(a, b, labelA = '나', labelB = 'AI') {
    sctx.fillStyle = '#05070c'; sctx.fillRect(0, 0, 512, 192);
    sctx.fillStyle = '#ffd60a'; sctx.font = 'bold 24px system-ui'; sctx.textAlign = 'center'; sctx.fillText('PHONE BADMINTON OPEN', 256, 34);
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
    cheer(amount = 1) { cheer = Math.max(cheer, amount); },
    update(dt) {
      t += dt;
      for (const b of boards) b.offset.x = (b.offset.x + dt * 0.012) % 1;
      cheer = Math.max(0, cheer - dt * 0.5);
      crowdT += dt;
      if (crowdT > (cheer > 0 ? 0.033 : 0.25)) { crowdT = 0; placeCrowd(t, cheer); }   // 평소엔 가끔만 갱신(가벼움)
    },
  };
}
