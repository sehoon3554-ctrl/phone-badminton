// 폰 쪽: 라켓. 센서로 스윙을 감지해서 노트북으로 보냄.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const statusEl = $('status'), startBtn = $('start'), live = $('live'), big = $('big'), bar = $('bar'), info = $('info'), msg = $('msg');

  const hostId = location.hash.slice(1);
  if (!hostId) { statusEl.textContent = '노트북 화면의 QR 코드로 접속하세요'; return; }

  // ---------- 연결 ----------
  let peer, conn = null, started = false;
  function connect() {
    if (!peer || peer.destroyed) {
      peer = new Peer({ debug: 1 });
      peer.on('open', openConn);
      peer.on('error', err => { msg.textContent = '연결 오류: ' + err.type; retry(); });
      peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) {} });
    } else openConn();
  }
  function openConn() {
    const c = peer.connect(hostId, { serialization: 'json', reliable: false });
    conn = c;
    c.on('open', () => {
      msg.textContent = '';
      statusEl.textContent = '연결됨'; statusEl.className = 'ok';
      startBtn.disabled = false;
      if (started) startBtn.style.display = 'none';
    });
    c.on('data', onData);
    c.on('close', () => { if (conn === c) { conn = null; statusEl.textContent = '연결 끊김 — 다시 연결 중…'; statusEl.className = ''; retry(); } });
  }
  let retryTimer = null;
  function retry() { clearTimeout(retryTimer); retryTimer = setTimeout(connect, 2000); }
  connect();

  function send(o) { if (conn && conn.open) conn.send(o); }

  function onData(m) {
    if (m.t === 'ping') send({ t: 'pong', a: m.a, b: Date.now(), hz });
    else if (m.t === 'result') {
      const col = { hit: '#1f5f3a', early: '#5f3a1f', late: '#5f3a1f', none: '#333a48' }[m.r] || '#1d2330';
      document.body.style.background = col;
      setTimeout(() => { document.body.style.background = '#1d2330'; }, 180);
    }
  }

  // ---------- 시작: 센서 권한(iOS), 화면 꺼짐 방지 ----------
  startBtn.addEventListener('click', async () => {
    try {
      if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
        const r = await DeviceMotionEvent.requestPermission();
        // iOS는 'granted'/'denied'. 최신 크롬은 이 함수가 있지만 'prompt' 등을 돌려줄 수 있어 'denied'만 실패로 봄
        if (r === 'denied') { msg.textContent = '동작 센서 권한이 거부됐어요. Safari 설정에서 허용 후 새로고침하세요.'; return; }
      }
    } catch (e) { console.warn('requestPermission', e); /* 실패해도 일단 진행 — 값이 안 들어오면 아래에서 안내 */ }
    window.addEventListener('devicemotion', onMotion);
    started = true;
    startBtn.style.display = 'none'; live.style.display = 'block';
    keepAwake();
    setTimeout(() => { if (!samples) msg.textContent = '센서 값이 안 들어와요. HTTPS 주소인지, 폰 브라우저인지 확인하세요.'; }, 1500);
  });

  let wakeLock = null;
  async function keepAwake() {
    try { if ('wakeLock' in navigator) { wakeLock = await navigator.wakeLock.request('screen'); } }
    catch (e) { msg.textContent = '화면 꺼짐 방지 실패(' + e.name + ') — 화면 자동 잠금을 늘려 주세요'; }
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && started) keepAwake(); });

  // ---------- 스윙 감지 ----------
  // 기준(m/s², 중력 뺀 가속도 크기). 감도 버튼으로 전체 배율 조정.
  const BASE = { trigger: 13, mid: 22, strong: 34 };
  let sens = 1.4, flip = false;   // 기본값: 둔하게 (첫 실기기 테스트에서 가장 잘 맞았음)
  document.querySelectorAll('[data-sens]').forEach(b => b.addEventListener('click', () => {
    sens = +b.dataset.sens; draw();
    document.querySelectorAll('[data-sens]').forEach(x => x.classList.toggle('on', x === b));
  }));
  $('flip').addEventListener('click', () => { flip = !flip; $('flip').textContent = '위/아래 반전: ' + (flip ? '켬' : '끔'); });
  // 좌우: 스윙 동안 '위' 축 기준 회전(요) 각도를 적분. 이 각도보다 작으면 가운데.
  const YAW_T = 25;
  let flipH = false;
  $('flipH').addEventListener('click', () => { flipH = !flipH; $('flipH').textContent = '좌/우 반전: ' + (flipH ? '켬' : '끔'); });

  let samples = 0, hz = null, hzCount = 0, hzT = performance.now();
  const grav = { x: 0, y: 0, z: 9.8 }; let gravInit = false;
  const buf = [];                 // 최근 0.3초 표본 [t, ax, ay, az, rx, ry, rz]
  let state = 'idle', trigT = 0, trigDate = 0, peak = 0, upAtTrig = null, cooldownUntil = 0;
  let last = { peak: 0, s: '-', d: '-', h: 'center', vz: 0, yaw: 0, detect: 0 };

  function onMotion(e) {
    samples++; hzCount++;
    const now = performance.now();
    if (now - hzT >= 1000) { hz = Math.round(hzCount * 1000 / (now - hzT)); hzCount = 0; hzT = now; }

    const g = e.accelerationIncludingGravity || { x: 0, y: 0, z: 0 };
    const gx = g.x || 0, gy = g.y || 0, gz = g.z || 0;
    // 중력 방향: 저역통과 (스윙 중에는 갱신 멈춤)
    if (!gravInit) { grav.x = gx; grav.y = gy; grav.z = gz; gravInit = true; }
    else if (state === 'idle') { const k = 0.08; grav.x += (gx - grav.x) * k; grav.y += (gy - grav.y) * k; grav.z += (gz - grav.z) * k; }

    // 중력 뺀 가속도 (기기가 주면 그걸 사용)
    let ax, ay, az;
    const la = e.acceleration;
    if (la && la.x != null) { ax = la.x; ay = la.y; az = la.z; }
    else { ax = gx - grav.x; ay = gy - grav.y; az = gz - grav.z; }
    const mag = Math.hypot(ax, ay, az);

    // 회전속도(도/초): alpha=z축, beta=x축, gamma=y축
    const rr = e.rotationRate || {};
    buf.push([now, ax, ay, az, rr.beta || 0, rr.gamma || 0, rr.alpha || 0]);
    while (buf.length && now - buf[0][0] > 300) buf.shift();

    bar.style.width = Math.min(100, mag / (BASE.strong * sens * 1.3) * 100) + '%';

    if (state === 'idle') {
      if (now > cooldownUntil && mag > BASE.trigger * sens) {
        state = 'rising'; trigT = now; trigDate = Date.now(); peak = mag;
        const gl = Math.hypot(grav.x, grav.y, grav.z) || 1;
        upAtTrig = { x: grav.x / gl, y: grav.y / gl, z: grav.z / gl }; // accelerationIncludingGravity는 정지 시 '위'를 가리킴
      }
    } else if (state === 'rising') {
      if (mag > peak) peak = mag;
      // 꼭짓점을 지나 떨어지기 시작했거나 120ms 지나면 확정
      if (mag < peak * 0.75 || now - trigT > 120) fire(now);
    }
  }

  function fire(now) {
    // 트리거 100ms 전부터 지금까지 '위' 방향 가속도를 적분 → 수직 속도 부호로 올려/내려 판정
    let vz = 0, yaw = 0;
    const U = upAtTrig;
    for (let i = 1; i < buf.length; i++) {
      const [t, ax, ay, az, rx, ry, rz] = buf[i];
      if (t < trigT - 150) continue;
      const dt = (t - buf[i - 1][0]) / 1000;
      if (t >= trigT - 100) vz += (ax * U.x + ay * U.y + az * U.z) * dt;
      yaw += (rx * U.x + ry * U.y + rz * U.z) * dt;   // +: 위에서 봤을 때 반시계 = 왼쪽으로 돎
    }
    if (flip) vz = -vz;
    if (flipH) yaw = -yaw;
    const d = vz >= 0 ? 'up' : 'down';
    const h = yaw > YAW_T ? 'left' : yaw < -YAW_T ? 'right' : 'center';
    const s = peak >= BASE.strong * sens ? 'strong' : peak >= BASE.mid * sens ? 'mid' : 'weak';
    const detect = Math.round(now - trigT);
    send({ t: 'swing', s, d, h, peak, vz, yaw, ts: trigDate, detect });
    if (navigator.vibrate) navigator.vibrate({ weak: 20, mid: 35, strong: 60 }[s]);
    last = { peak, s, d, h, vz, yaw, detect };
    state = 'idle'; cooldownUntil = now + 350;
    draw();
  }

  const LS = { weak: '약', mid: '중', strong: '강', '-': '-' }, LD = { up: '올려치기 ↑', down: '내려치기 ↓', '-': '' }, LH = { left: '← 왼쪽', center: '가운데', right: '오른쪽 →' };
  function draw() {
    big.textContent = last.s === '-' ? '휘둘러 보세요' : `${LS[last.s]} · ${LD[last.d]} · ${LH[last.h]}`;
    info.textContent =
      `세기값 ${last.peak.toFixed(1)}  (기준: 감지 ${(BASE.trigger * sens).toFixed(0)} / 중 ${(BASE.mid * sens).toFixed(0)} / 강 ${(BASE.strong * sens).toFixed(0)})\n` +
      `수직속도 ${last.vz.toFixed(2)} m/s   회전 ${last.yaw.toFixed(0)}° (좌우 기준 ±${YAW_T}°)\n감지 소요 ${last.detect}ms\n` +
      `센서 주기 ${hz || '-'}Hz   진동 ${navigator.vibrate ? '지원' : '미지원'}   화면유지 ${wakeLock ? '켬' : '-'}`;
  }
  setInterval(draw, 500);
})();
