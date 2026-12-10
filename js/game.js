// 노트북 쪽: 게임 화면 + PeerJS 호스트
// 단위: 미터, 초. 원점 = 내 쪽 코트 끝 바닥. x는 오른쪽(상대 쪽)으로 증가, y는 위로 증가.
(() => {
  'use strict';

  // ---------- 물리 상수 ----------
  const G = 9.81;
  const DRAG = 0.21;            // 셔틀콕 종단속도 ≈ 6.8 m/s 가 되도록 맞춘 이차 항력 계수
  const COURT = 13.4, NET_X = 6.7, NET_H = 1.55;
  const PLAYER_X = 1.8;
  const ZONE = { x0: 1.1, x1: 3.7, y0: 0.4, y1: 3.3 }; // 칠 수 있는 범위
  const IDEAL_X = 2.4;                                  // 가장 좋은 타점
  const MACHINE = { x: 12.6, y: 2.6 };
  const SPEED = { weak: 14, mid: 22, strong: 32 };      // 타구 초속(m/s)
  const ANGLE = { up: 50, down: 8 };                     // 타구 각도(도)
  const LABEL_S = { weak: '약', mid: '중', strong: '강' };
  const LABEL_D = { up: '올려치기 ↑', down: '내려치기 ↓' };

  function step(b, dt) {
    const v = Math.hypot(b.vx, b.vy);
    b.vx += -DRAG * v * b.vx * dt;
    b.vy += (-G - DRAG * v * b.vy) * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
  }

  // 기계가 쏠 때: 각도를 정하고, IDEAL_X 지점에서 목표 높이가 되도록 속도를 이분 탐색
  function heightAtIdeal(v, ang) {
    const b = { x: MACHINE.x, y: MACHINE.y, vx: -v * Math.cos(ang), vy: v * Math.sin(ang) };
    for (let i = 0; i < 2000; i++) {
      step(b, 1 / 240);
      if (b.y < 0) return -10;
      if (b.x <= IDEAL_X) return b.y;
    }
    return -10;
  }
  function solveServe() {
    const ang = (12 + Math.random() * 28) * Math.PI / 180;
    const targetY = 1.4 + Math.random() * 1.0;
    let lo = 4, hi = 80;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (heightAtIdeal(mid, ang) < targetY) lo = mid; else hi = mid;
    }
    return { vx: -hi * Math.cos(ang), vy: hi * Math.sin(ang) };
  }

  // ---------- 게임 상태 ----------
  const shuttle = { x: MACHINE.x, y: MACHINE.y, vx: 0, vy: 0, state: 'wait', timer: 1.5, trail: [] };
  const swingAnim = { t: 1, dir: 'up' };   // t: 0→1 진행
  let toast = null;                          // { text, color, t }
  let lastSwing = null;                      // HUD용
  let kbStrength = 'mid';

  function serve() {
    const v = solveServe();
    Object.assign(shuttle, { x: MACHINE.x, y: MACHINE.y, vx: v.vx, vy: v.vy, state: 'incoming', trail: [] });
  }

  function showToast(text, color) { toast = { text, color, t: 1.4 }; }

  function onSwing(s, d) {
    swingAnim.t = 0; swingAnim.dir = d;
    const b = shuttle;
    if (b.state !== 'incoming') { showToast('헛스윙 (셔틀콕 없음)', '#aaa'); return 'none'; }
    const inZone = b.x >= ZONE.x0 && b.x <= ZONE.x1 && b.y >= ZONE.y0 && b.y <= ZONE.y1;
    if (!inZone) {
      if (b.x > ZONE.x1) { showToast('너무 이름 — 헛스윙', '#ff9a5a'); return 'early'; }
      showToast('너무 늦음 — 헛스윙', '#ff9a5a'); return 'late';
    }
    // 타이밍 오차(초): +면 이른 것, -면 늦은 것
    const dtErr = (b.x - IDEAL_X) / Math.max(1, Math.abs(b.vx));
    const quality = 1 - 0.3 * Math.min(1, Math.abs(dtErr) / 0.2);
    const sp = SPEED[s] * quality;
    const ang = ANGLE[d] * Math.PI / 180;
    b.vx = sp * Math.cos(ang); b.vy = sp * Math.sin(ang);
    b.state = 'outgoing';
    const ms = Math.round(dtErr * 1000);
    const timing = Math.abs(dtErr) < 0.05 ? '완벽!' : dtErr > 0 ? `조금 이름 (${ms}ms)` : `조금 늦음 (${-ms}ms)`;
    showToast(`${LABEL_S[s]} ${LABEL_D[d]} — ${timing}`, '#7dff9a');
    return 'hit';
  }

  function update(dt) {
    const b = shuttle;
    if (swingAnim.t < 1) swingAnim.t = Math.min(1, swingAnim.t + dt / 0.18);
    if (toast) { toast.t -= dt; if (toast.t <= 0) toast = null; }

    if (b.state === 'wait') { b.timer -= dt; if (b.timer <= 0) serve(); return; }
    if (b.state === 'dead') { b.timer -= dt; if (b.timer <= 0) { b.state = 'wait'; b.timer = 0.6; } return; }

    const px = b.x;
    const n = 4;
    for (let i = 0; i < n; i++) step(b, dt / n);
    b.trail.push([b.x, b.y]); if (b.trail.length > 40) b.trail.shift();

    // 네트에 걸림
    if ((px - NET_X) * (b.x - NET_X) <= 0 && b.y < NET_H) {
      b.x = NET_X + (b.vx > 0 ? -0.05 : 0.05); b.vx = 0; b.vy = Math.min(b.vy, 0);
      if (b.state === 'outgoing') showToast('네트에 걸림', '#ffd45a');
    }
    if (b.y <= 0) {
      b.y = 0;
      if (b.state === 'incoming') showToast('놓침', '#ff6b6b');
      else if (b.state === 'outgoing' && b.x > NET_X) showToast(b.x > COURT ? '아웃' : `들어감 (${b.x.toFixed(1)}m 지점)`, b.x > COURT ? '#ffd45a' : '#7dd3ff');
      b.state = 'dead'; b.timer = 0.9;
    }
    if (b.x < -2 || b.x > COURT + 4) { b.state = 'dead'; b.timer = 0.6; }
  }

  // ---------- 그리기 ----------
  const cv = document.getElementById('c');
  const ctx = cv.getContext('2d');
  let W, H, S, OX, OY;
  function resize() {
    const dpr = window.devicePixelRatio || 1;
    W = innerWidth; H = innerHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    S = Math.min(W / 15.5, H / 9.5);
    OX = (W - COURT * S) / 2; OY = H * 0.88;
  }
  addEventListener('resize', resize); resize();
  const X = x => OX + x * S, Y = y => OY - y * S;

  function draw() {
    ctx.fillStyle = '#1d2330'; ctx.fillRect(0, 0, W, H);
    // 바닥·코트
    ctx.fillStyle = '#2d6a4f'; ctx.fillRect(X(0), Y(0), COURT * S, 6);
    ctx.fillStyle = '#243041'; ctx.fillRect(0, Y(0) + 6, W, H);
    // 타격 범위(옅게)
    ctx.fillStyle = 'rgba(125,255,154,0.06)';
    ctx.fillRect(X(ZONE.x0), Y(ZONE.y1), (ZONE.x1 - ZONE.x0) * S, (ZONE.y1 - ZONE.y0) * S);
    // 네트
    ctx.strokeStyle = '#ddd'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(X(NET_X), Y(0)); ctx.lineTo(X(NET_X), Y(NET_H)); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.fillRect(X(NET_X) - 4, Y(NET_H) - 3, 8, 6);
    // 기계
    ctx.fillStyle = '#5c677d'; ctx.fillRect(X(MACHINE.x - 0.3), Y(MACHINE.y - 0.1), 0.9 * S, (MACHINE.y - 0.1) * S);
    ctx.fillStyle = '#8d99ae'; ctx.fillRect(X(MACHINE.x - 0.5), Y(MACHINE.y + 0.1), 0.5 * S, 0.2 * S);
    // 캐릭터
    drawPlayer();
    // 셔틀콕
    const b = shuttle;
    if (b.state !== 'wait') {
      ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 2; ctx.beginPath();
      b.trail.forEach(([x, y], i) => i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y)));
      ctx.stroke();
      const a = Math.atan2(-b.vy, b.vx);
      ctx.save(); ctx.translate(X(b.x), Y(b.y)); ctx.rotate(a);
      ctx.fillStyle = '#f1f1f1';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-0.22 * S, -0.09 * S); ctx.lineTo(-0.22 * S, 0.09 * S); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffb703'; ctx.beginPath(); ctx.arc(0, 0, 0.045 * S + 2, 0, 7); ctx.fill();
      ctx.restore();
    }
    // 판정 문구
    if (toast) {
      ctx.globalAlpha = Math.min(1, toast.t * 2);
      ctx.fillStyle = toast.color; ctx.font = `bold ${Math.round(S * 0.42)}px system-ui`; ctx.textAlign = 'center';
      ctx.fillText(toast.text, X(PLAYER_X + 1.5), Y(4.1));
      ctx.globalAlpha = 1;
    }
  }

  function drawPlayer() {
    const px = X(PLAYER_X);
    ctx.strokeStyle = '#e9ecef'; ctx.lineWidth = 0.08 * S; ctx.lineCap = 'round';
    // 다리, 몸통, 머리
    ctx.beginPath();
    ctx.moveTo(px - 0.25 * S, Y(0)); ctx.lineTo(px, Y(0.85)); ctx.lineTo(px + 0.25 * S, Y(0));
    ctx.moveTo(px, Y(0.85)); ctx.lineTo(px, Y(1.5));
    ctx.stroke();
    ctx.fillStyle = '#e9ecef'; ctx.beginPath(); ctx.arc(px, Y(1.68), 0.15 * S, 0, 7); ctx.fill();
    // 팔 + 라켓 (각도: 수평 오른쪽 기준, 위가 +)
    const e = 1 - Math.pow(1 - swingAnim.t, 3);
    const [a0, a1] = swingAnim.dir === 'up' ? [-70, 75] : [115, -15];
    const rest = 60;
    const deg = swingAnim.t >= 1 ? rest : a0 + (a1 - a0) * e;
    const r = deg * Math.PI / 180;
    const sx = px, sy = Y(1.42);
    const hx = sx + Math.cos(r) * 0.55 * S, hy = sy - Math.sin(r) * 0.55 * S;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(hx, hy); ctx.stroke();
    const tx = hx + Math.cos(r) * 0.45 * S, ty = hy - Math.sin(r) * 0.45 * S;
    ctx.strokeStyle = '#adb5bd'; ctx.lineWidth = 0.03 * S;
    ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(tx, ty); ctx.stroke();
    ctx.strokeStyle = swingAnim.t < 1 ? '#7dff9a' : '#ced4da'; ctx.lineWidth = 0.04 * S;
    ctx.beginPath(); ctx.ellipse(tx + Math.cos(r) * 0.14 * S, ty - Math.sin(r) * 0.14 * S, 0.16 * S, 0.11 * S, -r, 0, 7); ctx.stroke();
  }

  // ---------- 연결 (PeerJS / WebRTC DataChannel) ----------
  const pairEl = document.getElementById('pair');
  const pairStatus = document.getElementById('pairStatus');
  const hud = document.getElementById('hud');
  let conn = null;
  const net = { rtts: [], offset: null, bestRtt: Infinity, swingDelays: [], hz: null, ice: '-' };

  function randId() { return 'pb-' + Math.random().toString(36).slice(2, 8); }
  let hostId = sessionStorage.getItem('pbHostId') || randId();
  let peer;

  function startPeer() {
    peer = new Peer(hostId, { debug: 1 });
    peer.on('open', id => {
      sessionStorage.setItem('pbHostId', id);
      const url = new URL('phone.html', location.href); url.hash = id;
      const qr = qrcode(0, 'M'); qr.addData(url.toString()); qr.make();
      document.getElementById('qr').innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
      document.getElementById('pairUrl').textContent = url.toString();
      pairStatus.textContent = '폰 연결 기다리는 중…';
    });
    peer.on('connection', c => {
      if (conn) try { conn.close(); } catch (e) {}
      conn = c;
      c.on('open', () => {
        pairEl.classList.add('hidden');
        net.rtts = []; net.offset = null; net.bestRtt = Infinity;
        setTimeout(readIceType, 1500);
      });
      c.on('data', onData);
      c.on('close', () => { if (conn === c) { conn = null; pairEl.classList.remove('hidden'); pairStatus.textContent = '연결 끊김 — 폰에서 다시 접속하세요'; } });
      c.on('error', e => console.warn('conn error', e));
    });
    peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) {} });
    peer.on('error', err => {
      console.warn('peer error', err.type, err);
      if (err.type === 'unavailable-id') { hostId = randId(); peer.destroy(); startPeer(); }
      else pairStatus.textContent = '연결 오류: ' + err.type;
    });
  }
  startPeer();

  // 실제로 P2P(host/srflx)인지 TURN 중계(relay)인지 확인
  async function readIceType() {
    try {
      const pc = conn && conn.peerConnection; if (!pc) return;
      const st = await pc.getStats();
      let pair = null;
      st.forEach(r => { if (r.type === 'candidate-pair' && r.state === 'succeeded' && (r.nominated || r.selected)) pair = r; });
      if (!pair) return;
      const loc = st.get(pair.localCandidateId), rem = st.get(pair.remoteCandidateId);
      net.ice = `${loc ? loc.candidateType : '?'}↔${rem ? rem.candidateType : '?'}`;
    } catch (e) {}
  }

  function send(o) { if (conn && conn.open) conn.send(o); }

  // 0.5초마다 핑 → RTT와 시계 차이(폰시계 - 노트북시계) 추정
  setInterval(() => send({ t: 'ping', a: Date.now() }), 500);

  function onData(m) {
    const now = Date.now();
    if (m.t === 'pong') {
      const rtt = now - m.a;
      net.rtts.push(rtt); if (net.rtts.length > 40) net.rtts.shift();
      // 가장 RTT가 작았던 표본의 시계 차이를 사용 (NTP 방식)
      if (rtt <= net.bestRtt || net.offset === null || net.rtts.length % 40 === 0) {
        net.bestRtt = rtt; net.offset = m.b - (m.a + rtt / 2);
      }
      if (m.hz) net.hz = m.hz;
    } else if (m.t === 'swing') {
      const result = onSwing(m.s, m.d);
      let delay = null;
      if (net.offset !== null) {
        delay = now - (m.ts - net.offset);
        net.swingDelays.push(delay); if (net.swingDelays.length > 20) net.swingDelays.shift();
      }
      lastSwing = { s: m.s, d: m.d, peak: m.peak, vz: m.vz, detect: m.detect, delay, result };
      send({ t: 'result', r: result });
    }
  }

  // 키보드 테스트
  addEventListener('keydown', e => {
    if (e.key === '1') kbStrength = 'weak';
    if (e.key === '2') kbStrength = 'mid';
    if (e.key === '3') kbStrength = 'strong';
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const d = e.key === 'ArrowUp' ? 'up' : 'down';
      const result = onSwing(kbStrength, d);
      lastSwing = { s: kbStrength, d, peak: null, delay: null, result, kb: true };
      e.preventDefault();
    }
    if (e.key === 'q' || e.key === 'Q') pairEl.classList.toggle('hidden');
  });

  const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN;
  const med = a => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
  function updateHud() {
    const r = net.rtts;
    const lines = [];
    lines.push(`연결: ${conn && conn.open ? '폰 연결됨 (' + net.ice + ')' : '없음'}`);
    if (r.length) {
      lines.push(`왕복(RTT): 최근 ${r[r.length - 1]}ms · 중앙 ${med(r)}ms · 최대 ${Math.max(...r)}ms`);
      lines.push(`편도 추정: ~${Math.round(med(r) / 2)}ms`);
    }
    if (net.swingDelays.length) {
      const d = net.swingDelays;
      lines.push(`센서→화면: 최근 ${Math.round(d[d.length - 1])}ms · 평균 ${Math.round(avg(d))}ms (n=${d.length})`);
    }
    if (net.hz) lines.push(`폰 센서 주기: ${net.hz}Hz`);
    if (lastSwing) {
      const L = lastSwing;
      lines.push(`마지막 스윙: ${LABEL_S[L.s]} / ${LABEL_D[L.d]}${L.kb ? ' (키보드)' : ''}`);
      if (L.peak != null) lines.push(`  세기값 ${L.peak.toFixed(1)} · 수직속도 ${L.vz.toFixed(2)}m/s · 폰 감지 ${L.detect}ms`);
    }
    lines.push(`키보드 세기: ${LABEL_S[kbStrength]}`);
    hud.textContent = lines.join('\n');
  }
  setInterval(updateHud, 100);

  // 디버그/자동 테스트용
  window.__pb = { net, shuttle, onSwing, get conn() { return conn; } };

  let last = performance.now();
  function frame(t) {
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    update(dt); draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
