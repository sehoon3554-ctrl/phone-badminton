// 노트북 쪽: 게임 화면 + PeerJS 호스트
// 단위: 미터, 초. 원점 = 내 쪽 코트 끝 바닥. x는 오른쪽(AI 쪽)으로 증가, y는 위로 증가.
(() => {
  'use strict';

  // ---------- 물리 상수 ----------
  const G = 9.81;
  const DRAG = 0.21;            // 셔틀콕 종단속도 ≈ 6.8 m/s 가 되도록 맞춘 이차 항력 계수
  const COURT = 13.4, NET_X = 6.7, NET_H = 1.55;
  const SPEED = { weak: 14, mid: 22, strong: 32 };      // 내 타구 초속(m/s)
  const ANGLE = { up: 50, down: 8 };                     // 내 타구 각도(도)
  const SERVE_ANGLE = { up: 50, down: 15 };
  const EARLY_WIN = 0.20, LATE_WIN = 0.16;               // 타이밍 허용 범위(초)
  const ME_HOME = 2.0, AI_HOME = 11.4;
  const LABEL_S = { weak: '약', mid: '중', strong: '강' };
  const LABEL_D = { up: '올려치기 ↑', down: '내려치기 ↓' };

  // 난이도: 이동속도(m/s), 반응시간(초), 일부러 놓칠 확률, 조준 오차(m)
  const DIFF = {
    easy:   { name: '쉬움',   move: 6.0, react: 0.15, miss: 0,    aimErr: 0 },
    normal: { name: '보통',   move: 4.5, react: 0.25, miss: 0.05, aimErr: 0.35 },
    hard:   { name: '어려움', move: 5.5, react: 0.10, miss: 0.03, aimErr: 0.2 },
  };
  const DIFF_ORDER = ['easy', 'normal', 'hard'];
  let diffKey = (() => { try { const v = localStorage.getItem('pbDiff'); return DIFF[v] ? v : 'easy'; } catch (e) { return 'easy'; } })();   // 저장소가 막혀도 페이지가 뜨게

  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function step(b, dt) {
    const v = Math.hypot(b.vx, b.vy);
    b.vx += -DRAG * v * b.vx * dt;
    b.vy += (-G - DRAG * v * b.vy) * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
  }

  // 궤적 미리 계산: pred를 처음 만족하는 지점(hit)과 떨어지는 지점(land)
  function predict(b0, pred) {
    const b = { x: b0.x, y: b0.y, vx: b0.vx, vy: b0.vy };
    let t = 0, hit = null;
    for (let i = 0; i < 2400; i++) {
      const px = b.x;
      step(b, 1 / 240); t += 1 / 240;
      if ((px - NET_X) * (b.x - NET_X) <= 0 && b.y < NET_H) return { hit, land: { x: NET_X, t, net: true } };
      if (!hit && pred && pred(b)) hit = { t, x: b.x, y: b.y };
      if (b.y <= 0) return { hit, land: { x: b.x, t } };
    }
    return { hit, land: { x: b.x, t } };
  }

  // 칠 지점 고르기: 자기 코트(side) 안에서 칠 수 있는 높이에 있는 궤적 점 중
  // 제시간에 도착할 수 있는 가장 이른 점. 없으면 마지막 점(아마 놓침).
  // offset: 몸 기준 타점 위치(나 -0.6 → 몸은 타점보다 0.6m 뒤), 반환 { t, x, y, standX, reachable }
  function planIntercept(b0, side, who, speed, react) {
    const b = { x: b0.x, y: b0.y, vx: b0.vx, vy: b0.vy };
    const off = side === 'me' ? -0.6 : 0.6;
    const [lo, hi] = side === 'me' ? [0.3, 5.9] : [7.4, 13.3];
    let t = 0, lastPt = null;
    for (let i = 0; i < 2400; i++) {
      const px = b.x;
      step(b, 1 / 240); t += 1 / 240;
      if ((px - NET_X) * (b.x - NET_X) <= 0 && b.y < NET_H) return null;   // 네트에 걸릴 공
      if (b.y <= 0.3) break;
      const mine = side === 'me' ? b.x <= 6.3 : b.x >= 7.1;
      if (!mine || b.y > 2.5) continue;
      const standX = clamp(b.x + off, lo, hi);
      const pt = { t, x: b.x, y: b.y, standX };
      if (react + Math.abs(standX - who.x) / speed <= t && Math.abs(standX - (b.x + off)) < 0.5) return { ...pt, reachable: true };
      lastPt = pt;
    }
    return lastPt ? { ...lastPt, reachable: false } : null;
  }

  // from에서 dir(+1 오른쪽 / -1 왼쪽) 방향, 각도 ang(도)로 쳐서 targetX에 떨어지게 하는 속도
  function solveShot(from, dir, ang, targetX) {
    for (let tries = 0; tries < 8; tries++) {
      const a = ang * Math.PI / 180;
      const want = Math.abs(targetX - from.x);
      const mk = v => ({ x: from.x, y: from.y, vx: dir * v * Math.cos(a), vy: v * Math.sin(a) });
      const dist = v => { const p = predict(mk(v)).land; return p.net ? -1 : (p.x - from.x) * dir; };
      let lo = 2, hi = 70;
      for (let i = 0; i < 26; i++) { const m = (lo + hi) / 2; if (dist(m) < want) lo = m; else hi = m; }
      const s = mk(hi);
      if (!predict(s).land.net) return s;
      ang += 6;   // 네트에 걸리면 각도를 높여서 다시
    }
    const a = 45 * Math.PI / 180;
    return { x: from.x, y: from.y, vx: dir * 12 * Math.cos(a), vy: 12 * Math.sin(a) };
  }

  // ---------- 게임 상태 ----------
  // sh.state: serveMe(내 서브 대기) / serveAI / toMe(나에게 오는 중) / toAI / dead(점수 처리 후 대기)
  const sh = { x: 0, y: 0, vx: 0, vy: 0, state: 'dead', timer: 0.5, trail: [], lastHitter: null, netted: false, idealT: null };
  const me = { x: ME_HOME, tx: ME_HOME, swingT: 1, swingDir: 'up' };
  const ai = { x: AI_HOME, tx: AI_HOME, swingT: 1, swingDir: 'down', hitAt: null, willHit: false, reactAt: 0 };
  const score = { me: 0, ai: 0 };
  let server = 'me';
  let gameT = 0;
  let toast = null;            // { text, color, t }
  let lastSwing = null;        // HUD용
  let kbStrength = 'mid';

  function showToast(text, color) { toast = { text, color, t: 1.4 }; }

  function resetRally() {
    me.x = me.tx = ME_HOME; ai.x = ai.tx = AI_HOME; ai.hitAt = null;
    sh.trail = []; sh.netted = false; sh.vx = sh.vy = 0; sh.idealT = null;
    if (server === 'me') { sh.state = 'serveMe'; showToast('내 서브 — 휘두르세요', '#ced4da'); }
    else { sh.state = 'serveAI'; sh.timer = 1.0; }
  }

  function launch(s, hitter) {
    Object.assign(sh, { x: s.x, y: s.y, vx: s.vx, vy: s.vy, lastHitter: hitter, netted: false, trail: [] });
    if (hitter === 'ai') {
      sh.state = 'toMe';
      // 내 캐릭터는 자동으로 타점까지 이동 (손맛 테스트라 발놀림은 자동)
      const p = planIntercept(sh, 'me', me, 7, 0);
      if (p) { sh.idealT = gameT + p.t; me.tx = p.standX; }
      else { sh.idealT = null; }
      ai.tx = AI_HOME - 0.6;
    } else {
      sh.state = 'toAI';
      me.tx = ME_HOME;
      planAI();
    }
  }

  function planAI() {
    const d = DIFF[diffKey];
    const land = predict(sh).land;
    ai.hitAt = null;
    if (land.net || land.x < NET_X) return;                          // 안 넘어오는 공
    if (land.x > COURT + 0.15) { ai.tx = AI_HOME; return; }           // 아웃될 공은 그냥 둠
    const p = planIntercept(sh, 'ai', ai, d.move, d.react);
    if (!p) return;
    ai.hitAt = gameT + p.t;
    ai.tx = p.standX;
    ai.reactAt = gameT + d.react;
    ai.willHit = p.reachable && Math.random() >= d.miss;
  }

  function aiShot() {
    const d = DIFF[diffKey];
    let ang, target;
    if (diffKey === 'easy') { ang = rand(42, 52); target = rand(1.6, 3.6); }
    else if (diffKey === 'normal') {
      if (Math.random() < 0.6) { ang = rand(38, 55); target = rand(1.0, 4.2); }
      else { ang = rand(12, 22); target = rand(2.0, 4.8); }
    } else {
      const r = Math.random();
      if (sh.y > 1.9 && sh.x < 10.8 && r < 0.5) { ang = rand(-12, -4); target = rand(2.0, 5.0); }  // 스매시
      else if (r < 0.7) { ang = rand(18, 30); target = rand(4.6, 5.9); }                            // 드롭
      else { ang = rand(45, 55); target = rand(0.6, 1.6); }                                          // 깊은 클리어
    }
    target += rand(-d.aimErr, d.aimErr);
    launch(solveShot({ x: sh.x, y: sh.y }, -1, ang, target), 'ai');
    ai.swingT = 0; ai.swingDir = ang < 0 ? 'down' : 'up';
  }

  function aiServe() {
    let ang, target;
    if (diffKey === 'hard' && Math.random() < 0.4) { ang = rand(18, 24); target = rand(4.6, 5.4); }
    else if (diffKey === 'easy') { ang = 45; target = rand(2.2, 3.4); }
    else { ang = rand(40, 55); target = rand(1.0, 3.5); }
    launch(solveShot({ x: ai.x - 0.5, y: 1.1 }, -1, ang, target), 'ai');
    ai.swingT = 0; ai.swingDir = 'up';
  }

  function onSwing(s, d) {
    me.swingT = 0; me.swingDir = d;
    if (sh.state === 'serveMe') {
      const a = SERVE_ANGLE[d] * Math.PI / 180, v = SPEED[s] * 0.85;
      launch({ x: me.x + 0.5, y: 1.1, vx: v * Math.cos(a), vy: v * Math.sin(a) }, 'me');
      showToast(`서브: ${LABEL_S[s]} ${LABEL_D[d]}`, '#7dff9a');
      return 'hit';
    }
    if (sh.state !== 'toMe' || sh.idealT === null) { showToast('헛스윙 (칠 공 없음)', '#aaa'); return 'none'; }
    const dtErr = sh.idealT - gameT;      // +면 이름, -면 늦음
    if (dtErr > EARLY_WIN || sh.x > NET_X) { showToast('너무 이름 — 헛스윙', '#ff9a5a'); return 'early'; }
    if (dtErr < -LATE_WIN) { showToast('너무 늦음 — 헛스윙', '#ff9a5a'); return 'late'; }
    const quality = 1 - 0.3 * Math.min(1, Math.abs(dtErr) / 0.2);
    const sp = SPEED[s] * quality, a = ANGLE[d] * Math.PI / 180;
    launch({ x: sh.x, y: sh.y, vx: sp * Math.cos(a), vy: sp * Math.sin(a) }, 'me');
    const ms = Math.round(dtErr * 1000);
    const timing = Math.abs(dtErr) < 0.05 ? '완벽!' : dtErr > 0 ? `조금 이름 (${ms}ms)` : `조금 늦음 (${-ms}ms)`;
    showToast(`${LABEL_S[s]} ${LABEL_D[d]} — ${timing}`, '#7dff9a');
    return 'hit';
  }

  // 셔틀콕이 바닥에 닿았을 때 점수 처리
  function resolvePoint() {
    const h = sh.lastHitter, other = h === 'me' ? 'ai' : 'me';
    const [lo, hi] = h === 'me' ? [NET_X, COURT] : [0, NET_X];
    let winner, why;
    if (sh.netted) { winner = other; why = '네트'; }
    else if (sh.x >= lo && sh.x <= hi) { winner = h; why = h === 'me' ? '들어감' : '놓침'; }
    else { winner = other; why = '아웃'; }
    score[winner]++;
    server = winner;
    showToast(`${why} — ${winner === 'me' ? '내 점수!' : 'AI 점수'}`, winner === 'me' ? '#7dd3ff' : '#ff6b6b');
    sh.state = 'dead'; sh.timer = 1.4;
  }

  function moveToward(o, speed, dt) {
    const dx = o.tx - o.x, m = speed * dt;
    o.x += Math.abs(dx) <= m ? dx : Math.sign(dx) * m;
  }

  function update(dt) {
    gameT += dt;
    if (me.swingT < 1) me.swingT = Math.min(1, me.swingT + dt / 0.18);
    if (ai.swingT < 1) ai.swingT = Math.min(1, ai.swingT + dt / 0.18);
    if (toast) { toast.t -= dt; if (toast.t <= 0) toast = null; }

    moveToward(me, 7, dt);
    if (gameT >= ai.reactAt) moveToward(ai, DIFF[diffKey].move, dt);

    if (sh.state === 'dead') { sh.timer -= dt; if (sh.timer <= 0) resetRally(); return; }
    if (sh.state === 'serveMe') { sh.x = me.x + 0.5; sh.y = 1.1; return; }
    if (sh.state === 'serveAI') { sh.x = ai.x - 0.5; sh.y = 1.1; sh.timer -= dt; if (sh.timer <= 0) aiServe(); return; }

    // AI 타격 시점
    if (sh.state === 'toAI' && ai.hitAt !== null && gameT >= ai.hitAt) {
      ai.hitAt = null;
      if (ai.willHit && Math.abs(ai.x - ai.tx) < 0.2 && !sh.netted) aiShot();
      else { ai.swingT = 0; ai.swingDir = 'up'; ai.willHit = false; }
    }

    const px = sh.x;
    for (let i = 0; i < 4; i++) step(sh, dt / 4);
    sh.trail.push([sh.x, sh.y]); if (sh.trail.length > 40) sh.trail.shift();

    if (!sh.netted && (px - NET_X) * (sh.x - NET_X) <= 0 && sh.y < NET_H) {
      sh.netted = true; sh.x = NET_X + (sh.vx > 0 ? -0.05 : 0.05); sh.vx = 0; sh.vy = Math.min(sh.vy, 0);
    }
    if (sh.y <= 0) { sh.y = 0; resolvePoint(); }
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
    ctx.fillStyle = '#2d6a4f'; ctx.fillRect(X(0), Y(0), COURT * S, 6);
    ctx.fillStyle = '#243041'; ctx.fillRect(0, Y(0) + 6, W, H);
    // 네트
    ctx.strokeStyle = '#ddd'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(X(NET_X), Y(0)); ctx.lineTo(X(NET_X), Y(NET_H)); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.fillRect(X(NET_X) - 4, Y(NET_H) - 3, 8, 6);
    // 내 타이밍 표시: 이상적 타점 직전에 링이 줄어듦
    if (sh.state === 'toMe' && sh.idealT !== null) {
      const left = sh.idealT - gameT;
      if (left < 0.6 && left > -LATE_WIN) {
        const ok = left <= EARLY_WIN;
        ctx.strokeStyle = ok ? 'rgba(125,255,154,0.8)' : 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(X(sh.x), Y(sh.y), (0.15 + Math.max(0, left) * 1.2) * S, 0, 7); ctx.stroke();
      }
    }
    drawFigure(me.x, 1, me.swingT, me.swingDir, '#e9ecef');
    drawFigure(ai.x, -1, ai.swingT, ai.swingDir, '#ff9f9f');
    // 셔틀콕
    if (sh.state !== 'dead' || sh.trail.length) {
      ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 2; ctx.beginPath();
      sh.trail.forEach(([x, y], i) => i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y)));
      ctx.stroke();
      const a = (sh.vx || sh.vy) ? Math.atan2(-sh.vy, sh.vx) : -Math.PI / 2;
      ctx.save(); ctx.translate(X(sh.x), Y(sh.y)); ctx.rotate(a);
      ctx.fillStyle = '#f1f1f1';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-0.22 * S, -0.09 * S); ctx.lineTo(-0.22 * S, 0.09 * S); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffb703'; ctx.beginPath(); ctx.arc(0, 0, 0.045 * S + 2, 0, 7); ctx.fill();
      ctx.restore();
    }
    // 점수
    ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
    ctx.font = `bold ${Math.round(S * 0.6)}px system-ui`;
    ctx.fillText(`나 ${score.me}  :  ${score.ai} AI`, W / 2, Math.round(S * 0.9));
    ctx.font = `${Math.round(S * 0.25)}px system-ui`; ctx.fillStyle = '#9aa5b5';
    ctx.fillText(`난이도: ${DIFF[diffKey].name}  (D 변경 · R 점수 초기화)`, W / 2, Math.round(S * 1.3));
    // 판정 문구
    if (toast) {
      ctx.globalAlpha = Math.min(1, toast.t * 2);
      ctx.fillStyle = toast.color; ctx.font = `bold ${Math.round(S * 0.42)}px system-ui`;
      ctx.fillText(toast.text, X(3.4), Y(5.2));
      ctx.globalAlpha = 1;
    }
  }

  // facing: +1 오른쪽을 봄(나), -1 왼쪽을 봄(AI)
  function drawFigure(x, facing, swingT, dir, color) {
    const px = X(x);
    ctx.strokeStyle = color; ctx.lineWidth = 0.08 * S; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(px - 0.25 * S, Y(0)); ctx.lineTo(px, Y(0.85)); ctx.lineTo(px + 0.25 * S, Y(0));
    ctx.moveTo(px, Y(0.85)); ctx.lineTo(px, Y(1.5));
    ctx.stroke();
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc(px, Y(1.68), 0.15 * S, 0, 7); ctx.fill();
    const e = 1 - Math.pow(1 - swingT, 3);
    const [a0, a1] = dir === 'up' ? [-70, 75] : [115, -15];
    let deg = swingT >= 1 ? 60 : a0 + (a1 - a0) * e;
    if (facing < 0) deg = 180 - deg;
    const r = deg * Math.PI / 180;
    const sx = px, sy = Y(1.42);
    const hx = sx + Math.cos(r) * 0.55 * S, hy = sy - Math.sin(r) * 0.55 * S;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(hx, hy); ctx.stroke();
    const tx = hx + Math.cos(r) * 0.45 * S, ty = hy - Math.sin(r) * 0.45 * S;
    ctx.strokeStyle = '#adb5bd'; ctx.lineWidth = 0.03 * S;
    ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(tx, ty); ctx.stroke();
    ctx.strokeStyle = swingT < 1 ? '#7dff9a' : '#ced4da'; ctx.lineWidth = 0.04 * S;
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
    if (e.key === 'd' || e.key === 'D') {
      diffKey = DIFF_ORDER[(DIFF_ORDER.indexOf(diffKey) + 1) % DIFF_ORDER.length];
      try { localStorage.setItem('pbDiff', diffKey); } catch (e) {}
      showToast(`난이도: ${DIFF[diffKey].name}`, '#ced4da');
    }
    if (e.key === 'r' || e.key === 'R') { score.me = score.ai = 0; server = 'me'; sh.state = 'dead'; sh.timer = 0.3; }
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
  window.__pb = { net, sh, me, ai, score, onSwing, get gameT() { return gameT; }, get conn() { return conn; } };

  let last = performance.now();
  function frame(t) {
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    update(dt); draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
