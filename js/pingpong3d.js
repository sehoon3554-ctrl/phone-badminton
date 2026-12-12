// 노트북 쪽 3D 탁구 화면 + PeerJS 호스트
// 좌표(미터): x = 내 쪽 탁구대 끝(0) → AI 쪽 끝(2.74), y = 위(바닥 0), z = 옆 (+z가 화면 오른쪽 = 내 오른손 쪽)
import * as THREE from 'three';

// ---------- 규격·물리 상수 ----------
const L = 2.74, W = 1.525, TOP = 0.76, NET_X = L / 2, NET_H = 0.1525, NET_OVER = 0.1525;
const R = 0.02;                         // 공 반지름(40mm)
const G = 9.81;
const DRAG = 0.14;                      // ½ρCdA/m ≈ 0.14 (2.7g, 40mm, Cd 0.5)
const KM = 0.0045;                      // 마그누스: a = KM·(ω×v)
const E_TABLE = 0.9, MU_TABLE = 0.25, E_FLOOR = 0.6;
const STEP = 1 / 240;

const SPEED = { drive: { weak: 7, mid: 10, strong: 13.5 }, cut: { weak: 5, mid: 6.5, strong: 8 } };
const SPIN = { drive: { weak: 160, mid: 220, strong: 280 }, cut: { weak: -140, mid: -180, strong: -210 } };   // rad/s, +가 탑스핀
const DEPTH = { weak: 0.6, mid: 0.85, strong: 1.12 };         // 네트에서 첫 바운드까지(상대 코트 쪽 거리, 반코트 1.37)
const SERVE_SPEED = { weak: 6.0, mid: 7.5, strong: 9.5 };
const SERVE_SPIN = { drive: 90, cut: -150 };
const LAT_Z = { left: -0.5, center: 0, right: 0.5 };
const EARLY_WIN = 0.16, LATE_WIN = 0.14;
const GRACE = 0.45;   // 내가 받아야 할 공이 두 번 튀어도, 늦게 도착한 스윙을 잠깐 기다림
const ME_HOME = { x: -0.55, z: 0 }, AI_HOME = { x: L + 0.55, z: 0 };
const LABEL_S = { weak: '약', mid: '중', strong: '강' };
const LABEL_D = { up: '드라이브↑', down: '커트↓' };
const LABEL_H = { left: '←왼쪽', center: '가운데', right: '오른쪽→' };
const LABEL_SIDE = { fore: '포핸드', back: '백핸드' };

const DIFF = {
  easy:   { name: '쉬움',   move: 3.0, react: 0.22, miss: 0,    aimErr: 0.06, power: ['weak', 'weak', 'mid'], cut: 0.25, zSpread: 0.25 },
  normal: { name: '보통',   move: 3.5, react: 0.18, miss: 0.05, aimErr: 0.10, power: ['weak', 'mid', 'mid', 'strong'], cut: 0.3, zSpread: 0.45 },
  hard:   { name: '어려움', move: 4.5, react: 0.12, miss: 0.03, aimErr: 0.07, power: ['mid', 'strong', 'strong'], cut: 0.3, zSpread: 0.6 },
};
const DIFF_ORDER = ['easy', 'normal', 'hard'];
let diffKey = (() => { try { const v = localStorage.getItem('ttDiff'); return DIFF[v] ? v : 'easy'; } catch (e) { return 'easy'; } })();   // 저장소가 막혀도 페이지가 뜨게

const rand = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sideOfX = x => (x < NET_X ? 'me' : 'ai');
const other = p => (p === 'me' ? 'ai' : 'me');

// ---------- 공 물리 (한 스텝) ----------
// 돌려주는 사건: {type:'table', side} | {type:'net'} | {type:'floor'} | null
function stepBall(b) {
  const dt = STEP;
  const v = Math.hypot(b.vx, b.vy, b.vz);
  const [wx, wy, wz] = b.w;
  // ω×v
  const mx = wy * b.vz - wz * b.vy, my = wz * b.vx - wx * b.vz, mz = wx * b.vy - wy * b.vx;
  b.vx += (-DRAG * v * b.vx + KM * mx) * dt;
  b.vy += (-G - DRAG * v * b.vy + KM * my) * dt;
  b.vz += (-DRAG * v * b.vz + KM * mz) * dt;
  const px = b.x, py = b.y;
  b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
  let ev = null;

  // 네트 (x = NET_X 평면, 탁구대 위 15.25cm, 옆으로 15.25cm 더)
  if ((px - NET_X) * (b.x - NET_X) <= 0 && px !== b.x && Math.abs(b.z) <= W / 2 + NET_OVER && b.y - R < TOP + NET_H && b.y > TOP - 0.02) {
    if (b.y > TOP + NET_H - R * 0.6) {            // 네트 윗줄을 스침: 속도가 줄고 살짝 뜸
      b.vx *= 0.55; b.vy = Math.abs(b.vy) * 0.4 + 0.4;
    } else {                                      // 네트에 박힘
      b.x = NET_X - Math.sign(b.vx) * (R + 0.002);
      b.vx = -b.vx * 0.12; b.vz *= 0.3; b.vy *= 0.3;
    }
    ev = { type: 'net' };
  }

  // 탁구대 윗면
  if (b.vy < 0 && b.y - R <= TOP && py - R > TOP - 0.005 && b.x >= 0 && b.x <= L && Math.abs(b.z) <= W / 2) {
    b.y = TOP + R;
    const vyIn = -b.vy;
    b.vy = vyIn * E_TABLE;
    // 마찰: 접점 미끄럼 속도 = v + ω×(0,−R,0) = (vx + wz·R, 0, vz − wx·R)
    const sx = b.vx + b.w[2] * R, sz = b.vz - b.w[0] * R, slip = Math.hypot(sx, sz);
    if (slip > 1e-6) {
      // 속이 빈 공(I=⅔mR²)이 미끄럼을 멈추려면 Δv = 0.4·slip, 최대 μ·(1+e)·vy
      const dv = Math.min(0.4 * slip, MU_TABLE * (1 + E_TABLE) * vyIn);
      const jx = -dv * sx / slip, jz = -dv * sz / slip;    // 단위질량 충격
      b.vx += jx; b.vz += jz;
      b.w[0] += 1.5 / R * -jz; b.w[2] += 1.5 / R * jx;
    }
    ev = { type: 'table', side: sideOfX(b.x) };
  }

  // 바닥
  if (b.y - R <= 0 && b.vy < 0) {
    b.y = R; b.vy = -b.vy * E_FLOOR; b.vx *= 0.7; b.vz *= 0.7;
    if (!b.onFloor) { b.onFloor = true; ev = { type: 'floor' }; }
  }
  const decay = Math.exp(-0.3 * dt);
  b.w[0] *= decay; b.w[1] *= decay; b.w[2] *= decay;
  return ev;
}
const copyBall = b => ({ x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, w: [...b.w], onFloor: b.onFloor });

// 공을 쳤을 때 속도·회전 만들기: 수평 방향(hx,hz), 앙각 ang(도), 탑스핀 top(rad/s)
function makeShot(from, hx, hz, speed, angDeg, top) {
  const a = angDeg * Math.PI / 180;
  // 탑스핀 축 = 위 × 진행방향 = (hz, 0, −hx)
  return { x: from.x, y: from.y, z: from.z, vx: speed * Math.cos(a) * hx, vy: speed * Math.sin(a), vz: speed * Math.cos(a) * hz, w: [top * hz, 0, -top * hx], onFloor: false };
}

// 규칙상 이 타구가 거쳐야 하는 바운드 순서: 서브는 [내 쪽, 상대 쪽], 랠리는 [상대 쪽]
const needOf = (hitter, isServe) => (isServe ? [hitter, other(hitter)] : [other(hitter)]);

// 궤적 예측: 정해진 바운드를 다 거쳤는지, 그 뒤 받는 사람이 칠 수 있는 구간
function simulate(b0, hitter, isServe, maxT = 3) {
  const b = copyBall(b0), need = needOf(hitter, isServe);
  const out = { ok: false, bounces: [], net: false, liveT: null, apexT: null, endT: null, pts: [] };
  let t = 0, prevVy = b.vy;
  for (let i = 0; i < maxT / STEP; i++) {
    const ev = stepBall(b); t += STEP;
    out.pts.push({ t, x: b.x, y: b.y, z: b.z });
    if (ev && ev.type === 'net') out.net = true;
    if (ev && ev.type === 'table') {
      const k = out.bounces.length;
      out.bounces.push({ side: ev.side, t, x: b.x, z: b.z });
      if (k < need.length) {
        if (ev.side !== need[k]) return out;              // 폴트
        if (k === need.length - 1) { out.ok = true; out.liveT = t; prevVy = b.vy; continue; }
      } else { out.endT = t; return out; }                // 받는 쪽 투바운스
    }
    if (ev && ev.type === 'floor') { if (out.ok) out.endT = t; return out; }
    if (out.ok && out.apexT === null && prevVy > 0 && b.vy <= 0) out.apexT = t;
    prevVy = b.vy;
  }
  return out;
}

// 목표 지점(x,z)에 맞는 앙각을 훑어서 찾음. 못 맞추면 속도를 바꿔 다시.
function solve(from, target, speed, top, hitter, isServe, angLo = -25, angHi = 45) {
  const dx = target.x - from.x, dz = target.z - from.z, d = Math.hypot(dx, dz) || 1;
  const hx = dx / d, hz = dz / d;
  const need = needOf(hitter, isServe);
  let best = null;
  for (const f of [1, 0.85, 0.7, 1.15, 0.55, 1.3]) {
    for (let ang = angLo; ang <= angHi; ang += 0.5) {
      const s = makeShot(from, hx, hz, speed * f, ang, top);
      const p = simulate(s, hitter, isServe, 2);
      if (!p.ok || p.net) continue;
      const bb = p.bounces[need.length - 1];
      // 네트를 넉넉히 넘기는지(3cm)
      const cross = p.pts.find(q => (q.x - NET_X) * (from.x - NET_X) <= 0);
      if (!cross || cross.y < TOP + NET_H + R + 0.03) continue;
      const err = Math.hypot(bb.x - target.x, bb.z - target.z) + Math.abs(f - 1) * 0.3;
      if (!best || err < best.err) best = { err, ang, f, s };
    }
    if (best && best.err < 0.12) break;
  }
  return best ? { ...best, hx, hz } : null;
}

// ---------- 게임 상태 ----------
const ball = { x: 0, y: TOP + 0.2, z: 0, vx: 0, vy: 0, vz: 0, w: [0, 0, 0], onFloor: false, trail: [], hist: [] };
const rally = { phase: 'dead', timer: 0.8, hitter: null, isServe: false, bounces: 0, netTouch: false, pendingT: 0, serveWho: 'me' };
const me = { x: ME_HOME.x, z: 0, tx: ME_HOME.x, tz: 0, swingT: 1, swingSide: 'fore', swingDir: 'up' };
const ai = { x: AI_HOME.x, z: 0, tx: AI_HOME.x, tz: 0, swingT: 1, swingSide: 'fore', swingDir: 'up', hitAt: null, willHit: false, reactAt: 0, plan: null };
const score = { me: 0, ai: 0, gMe: 0, gAi: 0, firstServer: 'me' };
let myPlan = null;            // 내가 쳐야 할 공: { idealT, liveT, endT, side, x, y, z }
let gameT = 0, realT = 0, lastSwing = null, kbStrength = 'mid';

const toastEl = document.getElementById('toast'), sideEl = document.getElementById('side');
let toastT = 0;
function showToast(text, color) { toastEl.textContent = text; toastEl.style.color = color; toastEl.style.opacity = 1; toastT = 1.5; }

// 서브 순서: 2점마다 교대, 10:10부터는 1점마다
function currentServer() {
  const total = score.me + score.ai;
  const idx = total < 20 ? Math.floor(total / 2) % 2 : (total - 20) % 2;
  return idx === 0 ? score.firstServer : other(score.firstServer);
}
function serveInfo() {
  const total = score.me + score.ai;
  if (total >= 20) return '듀스 — 1개씩';
  return `${total % 2 + 1}/2번째`;
}
function updateScoreEl() {
  document.getElementById('score').textContent = `나 ${score.me} : ${score.ai} AI`;
  document.getElementById('games').textContent = `게임 ${score.gMe} : ${score.gAi} (5게임 중 3게임 먼저) · 서브: ${currentServer() === 'me' ? '나' : 'AI'} ${serveInfo()}`;
  document.getElementById('diff').textContent = `난이도: ${DIFF[diffKey].name}  (D 변경 · R 초기화)`;
}
updateScoreEl();

function setupServe() {
  const s = currentServer();
  rally.serveWho = s; rally.hitter = null; rally.isServe = false; rally.bounces = 0; rally.netTouch = false;
  myPlan = null; ai.hitAt = null; ai.plan = null;
  Object.assign(me, { tx: s === 'me' ? -0.45 : ME_HOME.x, tz: s === 'me' ? 0.1 : 0 });
  Object.assign(ai, { tx: s === 'ai' ? L + 0.45 : AI_HOME.x, tz: s === 'ai' ? -0.1 : 0 });
  ball.trail = []; ball.hist = []; ball.onFloor = false; ball.w = [0, 0, 0]; ball.vx = ball.vy = ball.vz = 0;
  if (s === 'me') { rally.phase = 'serveMe'; showToast('내 서브 — 휘두르세요', '#e9ecef'); }
  else { rally.phase = 'serveAI'; rally.timer = 1.2; }
}

// 타구 시작: 공 상태를 바꾸고, 받는 쪽 계획 세우기
function launch(s, hitter, isServe) {
  Object.assign(ball, { x: s.x, y: s.y, z: s.z, vx: s.vx, vy: s.vy, vz: s.vz, w: [...s.w], onFloor: false, trail: [], hist: [] });
  Object.assign(rally, { phase: 'flight', hitter, isServe, bounces: 0, netTouch: false });
  const p = simulate(ball, hitter, isServe);
  myPlan = null; ai.hitAt = null; ai.plan = null;
  if (hitter === 'ai') {
    ai.tx = AI_HOME.x; ai.tz = 0;
    if (p.ok) {
      const plan = hitPlan(p, 'me');
      if (plan) {
        myPlan = plan;
        // 포핸드는 공이 몸 오른쪽(+z), 백핸드는 몸 앞 약간 왼쪽
        me.tx = clamp(plan.x - 0.35, -1.8, -0.15);
        me.tz = plan.z - (plan.side === 'fore' ? 0.42 : -0.12);
      }
    }
  } else {
    me.tx = ME_HOME.x; me.tz = 0;
    if (p.ok) planAI(p);
  }
}

// 칠 시점: 바운드 뒤 꼭짓점(없으면 바운드와 투바운스 사이), 몸에서 너무 멀면 앞당김
function hitPlan(p, who) {
  const end = p.endT ?? p.liveT + 0.6;
  let idealT = p.apexT !== null && p.apexT < end - 0.03 ? p.apexT : (p.liveT + end) / 2;
  const at = t => p.pts[Math.min(p.pts.length - 1, Math.max(0, Math.round(t / STEP) - 1))];
  let q = at(idealT);
  // 탁구대 끝에서 1.2m 넘게 나가면 그보다 일찍 침
  const lim = who === 'me' ? -1.2 : L + 1.2;
  while (idealT > p.liveT + 0.05 && (who === 'me' ? q.x < lim : q.x > lim)) { idealT -= STEP * 4; q = at(idealT); }
  const side = q.z >= -0.12 ? 'fore' : 'back';   // 오른손잡이: 공이 가운데보다 왼쪽이면 백핸드
  return { liveT: gameT + p.liveT, idealT: gameT + idealT, endT: gameT + end, x: q.x, y: q.y, z: q.z, side };
}

function planAI(p) {
  const d = DIFF[diffKey];
  const plan = hitPlan(p, 'ai');
  if (!plan) return;
  // AI는 오른손잡이: 공이 AI 기준 오른쪽(−z)이면 포핸드
  const fore = plan.z <= 0.12;
  ai.tx = clamp(plan.x + 0.35, L + 0.15, L + 1.8);
  ai.tz = plan.z + (fore ? 0.42 : -0.12);
  ai.plan = plan; ai.swingSide = fore ? 'fore' : 'back';
  ai.reactAt = gameT + d.react;
  const need = Math.hypot(ai.tx - ai.x, ai.tz - ai.z);
  const time = plan.idealT - gameT - d.react;
  ai.willHit = need <= d.move * time + 0.25 && Math.random() >= d.miss;
  ai.hitAt = plan.idealT;
}

function aiShot() {
  const d = DIFF[diffKey];
  const cut = Math.random() < d.cut;   // 커트 비율
  const kind = cut ? 'cut' : 'drive';
  const s = pick(d.power);
  const tx = NET_X - DEPTH[s] + rand(-d.aimErr, d.aimErr) * 2;
  const tz = rand(-d.zSpread, d.zSpread) + rand(-d.aimErr, d.aimErr);
  const from = { x: ball.x, y: ball.y, z: ball.z };
  const sol = solve(from, { x: tx, z: tz }, SPEED[kind][s], SPIN[kind][s], 'ai', false);
  ai.swingT = 0; ai.swingDir = cut ? 'down' : 'up';
  if (!sol) return;   // 못 넘김 → 공은 그냥 흘러감
  // 난이도에 따른 앙각 실수(가끔 네트·아웃)
  const s2 = makeShot(from, sol.hx, sol.hz, SPEED[kind][s] * sol.f, sol.ang + rand(-1, 1) * d.aimErr * 8, SPIN[kind][s]);
  launch(s2, 'ai', false);
}

function aiServe() {
  const d = DIFF[diffKey];
  const kind = Math.random() < 0.5 ? 'cut' : 'drive';
  const s = diffKey === 'easy' ? 'weak' : pick(['weak', 'mid', 'strong']);
  const from = { x: L + 0.15, y: TOP + 0.12, z: ai.z - 0.3 };
  const tz = diffKey === 'easy' ? rand(-0.2, 0.2) : rand(-0.55, 0.55);
  const tx = { weak: 0.95, mid: 0.6, strong: 0.3 }[s];
  const sol = solveServe(from, { x: tx, z: tz }, SERVE_SPEED[s], SERVE_SPIN[kind], 'ai');
  ai.swingT = 0; ai.swingDir = kind === 'cut' ? 'down' : 'up'; ai.swingSide = 'fore';
  if (sol) launch(sol.s, 'ai', true);
  else setupServe();
}

// 서브: 두 번째 바운드(상대 쪽)가 목표에 오도록, 아래로 내리꽂는 각도를 훑음
function solveServe(from, target, speed, top, who) {
  return solve(from, target, speed, top, who, true, -45, 10);
}

// ---------- 점수 ----------
function award(winner, why) {
  rally.phase = 'dead'; rally.timer = 1.4; myPlan = null; ai.hitAt = null;
  score[winner]++;
  let msg = `${why} — ${winner === 'me' ? '내 점수!' : 'AI 점수'}`;
  const a = score.me, b = score.ai;
  if ((a >= 11 || b >= 11) && Math.abs(a - b) >= 2) {
    const gw = a > b ? 'me' : 'ai';
    if (gw === 'me') score.gMe++; else score.gAi++;
    msg = `${gw === 'me' ? '게임 승리!' : '게임 패배'} (${a}:${b})`;
    score.me = score.ai = 0;
    score.firstServer = other(score.firstServer);   // 다음 게임은 첫 서브 교대
    if (score.gMe >= 3 || score.gAi >= 3) {
      msg = score.gMe >= 3 ? `매치 승리! 게임 ${score.gMe}:${score.gAi}` : `매치 패배 — 게임 ${score.gMe}:${score.gAi}`;
      score.gMe = score.gAi = 0; score.firstServer = 'me';
    }
    rally.timer = 2.5;
  }
  updateScoreEl();
  showToast(msg, winner === 'me' ? '#7dd3ff' : '#ff6b6b');
}

// 공 사건 → 규칙 판정
function onBallEvent(ev) {
  if (rally.phase !== 'flight') return;
  const h = rally.hitter, rcv = other(h), need = needOf(h, rally.isServe);
  if (ev.type === 'net') { rally.netTouch = true; return; }
  if (ev.type === 'table') {
    const k = rally.bounces;
    if (k < need.length) {
      if (ev.side !== need[k]) {
        const why = rally.isServe ? (k === 0 ? '서브 폴트(내 쪽에 먼저 튀어야 함)' : '서브 폴트') : (ev.side === h ? (rally.netTouch ? '네트' : '자기 쪽에 떨어짐') : '폴트');
        return award(rcv, why);
      }
      rally.bounces++;
      if (rally.isServe && rally.bounces === need.length && rally.netTouch) {   // 네트 맞고 들어간 서브 = 레트
        showToast('레트 — 서브 다시', '#e9ecef');
        rally.phase = 'dead'; rally.timer = 1.0; myPlan = null; ai.hitAt = null;
      }
      return;
    }
    // 받는 쪽에서 두 번째 바운드
    return rcvFail(rcv, '투바운스');
  }
  if (ev.type === 'floor') {
    if (rally.bounces < need.length) return award(rcv, rally.netTouch && sideOfX(ball.x) === h ? '네트' : '아웃');
    return rcvFail(rcv, '못 받음');
  }
}
function rcvFail(rcv, why) {
  if (rcv === 'me') { rally.phase = 'pending'; rally.pendingT = gameT + GRACE; rally.pendingWhy = why; }
  else award('me', why === '투바운스' ? 'AI 못 받음' : why);
}

// ---------- 내 스윙 ----------
// ago: 실제 스윙(꼭짓점)이 몇 초 전이었는지. 그만큼 되돌려서 판정
function onSwing(s, d, h = 'center', side = null, ago = 0) {
  me.swingT = 0; me.swingDir = d; me.swingSide = side || (myPlan ? myPlan.side : 'fore');
  const kind = d === 'up' ? 'drive' : 'cut';
  const tag = `${side ? LABEL_SIDE[side] + ' ' : ''}${LABEL_S[s]} ${LABEL_D[d]} ${LABEL_H[h]}`;
  if (rally.phase === 'serveMe') {
    const from = { x: -0.12, y: TOP + 0.12, z: me.z + 0.32 };
    const tx = L - { weak: 0.95, mid: 0.6, strong: 0.3 }[s];
    const sol = solveServe(from, { x: tx, z: LAT_Z[h] }, SERVE_SPEED[s], SERVE_SPIN[kind], 'me');
    if (!sol) { showToast('서브 실패 — 다시', '#ff9a5a'); return 'none'; }
    launch(sol.s, 'me', true);
    showToast(`서브: ${tag}`, '#7dff9a');
    return 'hit';
  }
  if (!myPlan || (rally.phase !== 'flight' && rally.phase !== 'pending') || rally.hitter !== 'ai') { showToast('헛스윙 (칠 공 없음)', '#aaa'); return 'none'; }
  const swingT = gameT - ago;
  const dtErr = myPlan.idealT - swingT;                     // +: 이름
  if (swingT < myPlan.liveT + 0.02 || dtErr > EARLY_WIN) { showToast('너무 이름 — 헛스윙', '#ff9a5a'); return 'early'; }
  if (dtErr < -LATE_WIN || swingT > myPlan.endT - 0.01) { showToast('너무 늦음 — 헛스윙', '#ff9a5a'); return 'late'; }

  // 스윙 순간의 공 위치
  let past = null;
  for (const p of ball.hist) if (!past || Math.abs(p.t - swingT) < Math.abs(past.t - swingT)) past = p;
  if (!past || past.x > NET_X) past = { t: gameT, x: ball.x, y: ball.y, z: ball.z };

  const needSide = myPlan.side;   // 아래 빨리 감기에서 myPlan이 바뀔 수 있어 미리 보관
  const q = dtErr / (dtErr > 0 ? EARLY_WIN : LATE_WIN);      // −1(늦음) … +1(이름)
  const wrongSide = side && side !== needSide;
  let speed = SPEED[kind][s], top = SPIN[kind][s];
  const target = { x: NET_X + DEPTH[s], z: LAT_Z[h] };
  // 일찍 치면 당겨지고(포핸드는 왼쪽, 백핸드는 오른쪽), 늦으면 밀림
  const pull = (needSide === 'fore' ? -1 : 1) * q * 0.35;
  target.z += pull;
  if (wrongSide) { speed *= 0.75; top *= 0.5; target.z += rand(-0.3, 0.3); }
  const from = { x: past.x, y: past.y, z: past.z };
  const sol = solve(from, target, speed, top, 'me', false);
  let shot;
  // 타이밍이 어긋날수록 앙각 오차가 커짐 (크면 네트·아웃)
  const angErr = (Math.abs(q) > 0.5 ? (Math.abs(q) - 0.5) * 10 : 0) * (Math.random() < 0.5 ? -1 : 1) + (wrongSide ? rand(-5, 5) : 0);
  if (sol) shot = makeShot(from, sol.hx, sol.hz, speed * sol.f, sol.ang + angErr, top);
  else shot = makeShot(from, 1, 0, speed * 0.6, 8, top);

  launch(shot, 'me', false);
  // 지난 시간만큼 빨리 감기 (사건·규칙 포함)
  const ff = Math.max(0, Math.round((gameT - past.t) / STEP));
  const t0 = gameT; gameT = past.t;
  for (let i = 0; i < ff; i++) fixedStep();
  gameT = t0;

  const ms = Math.round(dtErr * 1000);
  const timing = Math.abs(dtErr) < 0.04 ? '완벽!' : dtErr > 0 ? `조금 이름 (${ms}ms)` : `조금 늦음 (${-ms}ms)`;
  showToast(`${tag} — ${timing}${wrongSide ? ` · ${LABEL_SIDE[needSide]} 차례였어요` : ''}`, wrongSide ? '#ffd166' : '#7dff9a');
  return 'hit';
}

function moveToward(o, speed, dt) {
  const dx = o.tx - o.x, dz = o.tz - o.z, dist = Math.hypot(dx, dz), m = speed * dt;
  if (dist <= m || dist < 1e-9) { o.x = o.tx; o.z = o.tz; } else { o.x += dx / dist * m; o.z += dz / dist * m; }
}

// 고정 간격 한 스텝: 게임 시계, AI 타격, 공 물리, 규칙
function fixedStep() {
  gameT += STEP;
  moveToward(me, 4.5, STEP);
  if (gameT >= ai.reactAt) moveToward(ai, DIFF[diffKey].move, STEP);

  if (rally.phase === 'dead') { rally.timer -= STEP; if (rally.timer <= 0) setupServe(); return; }
  if (rally.phase === 'serveMe' || rally.phase === 'serveAI') {
    const who = rally.phase === 'serveMe' ? me : ai, dir = rally.phase === 'serveMe' ? 1 : -1;
    const toss = Math.abs(Math.sin(gameT * 2.2)) * 0.3;     // 토스(16cm 이상) 흉내
    Object.assign(ball, { x: who.x + dir * 0.33, y: TOP + 0.1 + toss, z: who.z + dir * 0.32 });
    if (rally.phase === 'serveAI') { rally.timer -= STEP; if (rally.timer <= 0 && toss < 0.05) aiServe(); }
    return;
  }

  if (rally.phase === 'flight' && ai.hitAt !== null && gameT >= ai.hitAt) {
    ai.hitAt = null;
    if (ai.willHit && Math.hypot(ai.x - ai.tx, ai.z - ai.tz) < 0.3) { aiShot(); return; }
    ai.swingT = 0;
  }
  if (rally.phase === 'pending' && gameT >= rally.pendingT) { award('ai', rally.pendingWhy); return; }

  const ev = stepBall(ball);
  ball.hist.push({ t: gameT, x: ball.x, y: ball.y, z: ball.z });
  if (ball.hist.length > 240) ball.hist.shift();
  if (ev) onBallEvent(ev);
}

let acc = 0, trailAcc = 0;
function update(dt) {
  realT += dt;
  if (me.swingT < 1) me.swingT = Math.min(1, me.swingT + dt / 0.16);
  if (ai.swingT < 1) ai.swingT = Math.min(1, ai.swingT + dt / 0.16);
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) toastEl.style.opacity = 0; }
  acc += dt;
  while (acc >= STEP) { fixedStep(); acc -= STEP; }
  trailAcc += dt;
  if (trailAcc > 1 / 60) { trailAcc = 0; ball.trail.push({ x: ball.x, y: ball.y, z: ball.z }); if (ball.trail.length > 24) ball.trail.shift(); }
}

// ---------- 3D 장면 ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.setSize(innerWidth, innerHeight);
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#1b1f2a');
scene.fog = new THREE.Fog('#1b1f2a', 9, 22);
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.03, 60);
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
});
scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 1.3));
const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(-2, 6, 3); scene.add(sun);

{
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 20), new THREE.MeshStandardMaterial({ color: '#7a3b2e' }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(L / 2, 0, 0); scene.add(floor);
  // 탁구대 윗면: 캔버스 텍스처(파란 면 + 흰 테두리 2cm + 가운데 줄 3mm)
  const PX = 300, cv = document.createElement('canvas');
  cv.width = Math.round(L * PX); cv.height = Math.round(W * PX);
  const c = cv.getContext('2d');
  c.fillStyle = '#1f4e8c'; c.fillRect(0, 0, cv.width, cv.height);
  c.strokeStyle = '#fff'; c.lineWidth = 0.02 * PX * 2; c.strokeRect(0, 0, cv.width, cv.height);
  c.lineWidth = 0.003 * PX * 2; c.beginPath(); c.moveTo(0, cv.height / 2); c.lineTo(cv.width, cv.height / 2); c.stroke();
  const tex = new THREE.CanvasTexture(cv); tex.anisotropy = 8; tex.colorSpace = THREE.SRGBColorSpace;
  const top = new THREE.Mesh(new THREE.BoxGeometry(L, 0.03, W), [
    new THREE.MeshStandardMaterial({ color: '#173b6b' }), new THREE.MeshStandardMaterial({ color: '#173b6b' }),
    new THREE.MeshStandardMaterial({ map: tex }), new THREE.MeshStandardMaterial({ color: '#173b6b' }),
    new THREE.MeshStandardMaterial({ color: '#173b6b' }), new THREE.MeshStandardMaterial({ color: '#173b6b' }),
  ]);
  top.position.set(L / 2, TOP - 0.015, 0); scene.add(top);
  const legMat = new THREE.MeshStandardMaterial({ color: '#333' });
  for (const x of [0.3, L - 0.3]) for (const z of [-W / 2 + 0.15, W / 2 - 0.15]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, TOP - 0.03, 0.05), legMat);
    leg.position.set(x, (TOP - 0.03) / 2, z); scene.add(leg);
  }
  const netMesh = new THREE.Mesh(new THREE.PlaneGeometry(W + NET_OVER * 2, NET_H),
    new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.3, side: THREE.DoubleSide }));
  netMesh.rotation.y = Math.PI / 2; netMesh.position.set(NET_X, TOP + NET_H / 2, 0); scene.add(netMesh);
  const tape = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.012, W + NET_OVER * 2), new THREE.MeshStandardMaterial({ color: '#ffffff' }));
  tape.position.set(NET_X, TOP + NET_H, 0); scene.add(tape);
  for (const z of [-(W / 2 + NET_OVER), W / 2 + NET_OVER]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, NET_H + 0.03), new THREE.MeshStandardMaterial({ color: '#222' }));
    post.position.set(NET_X, TOP + NET_H / 2, z); scene.add(post);
  }
}

// 선수: +x를 보는 오른손잡이로 만들고 AI는 180° 돌림. 라켓은 어깨 축(pivot)에서 앞으로 뻗음
function makePlayer(color, opacity) {
  const mat = new THREE.MeshStandardMaterial({ color, transparent: opacity < 1, opacity });
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.6, 6, 12), mat); body.position.y = 1.02; g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), mat); head.position.y = 1.58; g.add(head);
  for (const z of [-0.14, 0.14]) { const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.55, 4, 8), mat); leg.position.set(0, 0.36, z); g.add(leg); }
  const pivot = new THREE.Group(); pivot.position.set(0.05, 1.3, 0.22); pivot.rotation.order = 'YZX'; g.add(pivot);
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.5), mat); arm.rotation.z = -Math.PI / 2; arm.position.x = 0.25; pivot.add(arm);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.1), new THREE.MeshStandardMaterial({ color: '#c9a36b' }));
  handle.rotation.z = -Math.PI / 2; handle.position.x = 0.55; pivot.add(handle);
  const bladeMat = new THREE.MeshStandardMaterial({ color: '#c0262d', emissive: '#000000' });
  const blade = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.012, 24), bladeMat);
  blade.scale.set(1.0, 1, 0.92); blade.rotation.x = Math.PI / 2; blade.position.x = 0.68; pivot.add(blade);
  scene.add(g);
  return { g, pivot, bladeMat };
}
const meMesh = makePlayer('#e9ecef', 0.3);
const aiMesh = makePlayer('#ff8f8f', 1); aiMesh.g.rotation.y = Math.PI;

// 포핸드: 오른쪽 뒤 → 왼쪽 앞으로, 백핸드: 왼쪽 → 앞으로. 드라이브는 아래→위, 커트는 위→아래
function pose(P, o) {
  const e = 1 - Math.pow(1 - o.swingT, 3);
  const [y0, y1] = o.swingSide === 'fore' ? [-95, 35] : [95, -5];
  const [z0, z1] = o.swingDir === 'up' ? [-25, 30] : [25, -15];
  const done = o.swingT >= 1;
  P.pivot.rotation.y = (done ? -30 : y0 + (y1 - y0) * e) * Math.PI / 180;
  P.pivot.rotation.z = (done ? -10 : z0 + (z1 - z0) * e) * Math.PI / 180;
  P.bladeMat.emissive.set(done ? '#000000' : '#2f8f4f');
}

const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(0.028, 16, 12), new THREE.MeshStandardMaterial({ color: '#ff9f1c', emissive: '#552200' }));
scene.add(ballMesh);
const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.03, 16), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.5 }));
shadow.rotation.x = -Math.PI / 2; scene.add(shadow);
const TRAIL_N = 24;
const trailGeo = new THREE.BufferGeometry();
const trailPos = new THREE.BufferAttribute(new Float32Array(TRAIL_N * 3), 3);
trailPos.setUsage(THREE.DynamicDrawUsage); trailGeo.setAttribute('position', trailPos);
const trail = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: '#ffd8a8', transparent: true, opacity: 0.45 }));
trail.frustumCulled = false; scene.add(trail);
const ringMat = new THREE.MeshBasicMaterial({ color: '#7dff9a', transparent: true, opacity: 0.85, side: THREE.DoubleSide });
const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 40), ringMat); scene.add(ring);

const camPos = new THREE.Vector3(-2.4, 1.75, 0.2), camLook = new THREE.Vector3(1.9, 0.72, 0);
const tmpV = new THREE.Vector3();
function render(dt) {
  meMesh.g.position.set(me.x, 0, me.z); pose(meMesh, me);
  aiMesh.g.position.set(ai.x, 0, ai.z); pose(aiMesh, ai);
  ballMesh.position.set(ball.x, ball.y, ball.z);
  const onTable = ball.x >= 0 && ball.x <= L && Math.abs(ball.z) <= W / 2 && ball.y >= TOP;
  shadow.position.set(ball.x, onTable ? TOP + 0.002 : 0.005, ball.z);
  ball.trail.forEach((v, i) => trailPos.setXYZ(i, v.x, v.y, v.z));
  trailPos.needsUpdate = true; trailGeo.setDrawRange(0, ball.trail.length);
  trail.visible = ball.trail.length > 1 && rally.phase !== 'serveMe' && rally.phase !== 'serveAI';

  ring.visible = false; sideEl.style.opacity = 0;
  if (myPlan && (rally.phase === 'flight' || rally.phase === 'pending') && rally.hitter === 'ai') {
    const left = myPlan.idealT - gameT;
    sideEl.textContent = myPlan.side === 'fore' ? '포핸드 →' : '← 백핸드';
    sideEl.style.color = myPlan.side === 'fore' ? '#7dd3ff' : '#ffd166';
    sideEl.style.opacity = left < 0.9 && left > -LATE_WIN ? 1 : 0;
    if (left < 0.5 && left > -LATE_WIN) {
      ring.visible = true;
      ring.position.copy(ballMesh.position); ring.quaternion.copy(camera.quaternion);
      const r = 0.04 + Math.max(0, left) * 0.35; ring.scale.set(r, r, r);
      const inWin = left <= EARLY_WIN && gameT >= myPlan.liveT;
      ringMat.color.set(inWin ? '#7dff9a' : '#ffffff'); ringMat.opacity = inWin ? 0.9 : 0.4;
    }
  }
  const k = 1 - Math.exp(-dt * 3);
  // 몸 오른쪽 뒤 위에서: 캐릭터는 화면 왼쪽 아래, 포핸드 쪽과 상대 코트가 잘 보이게
  camPos.lerp(tmpV.set(Math.min(me.x, -0.3) - 1.5, 2.05, me.z * 0.6 + 0.45), k);
  camLook.lerp(tmpV.set(1.7, 0.7, me.z * 0.3), k);
  camera.position.copy(camPos); camera.lookAt(camLook);
  renderer.render(scene, camera);
}

// ---------- 연결 (PeerJS / WebRTC DataChannel) ----------
const pairEl = document.getElementById('pair');
const pairStatus = document.getElementById('pairStatus');
const hud = document.getElementById('hud');
let conn = null;
const net = { rtts: [], offset: null, bestRtt: Infinity, swingDelays: [], hz: null, ice: '-' };
function randId() { return 'tt-' + Math.random().toString(36).slice(2, 8); }
let hostId = sessionStorage.getItem('ttHostId') || randId();
let peer;
function startPeer() {
  peer = new Peer(hostId, { debug: 1 });
  peer.on('open', id => {
    sessionStorage.setItem('ttHostId', id);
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
      send({ t: 'config', game: 'pingpong' });   // 폰을 탁구 모드(포핸드/백핸드 보정)로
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
setInterval(() => send({ t: 'ping', a: Date.now() }), 500);

function onData(m) {
  const now = Date.now();
  if (m.t === 'pong') {
    const rtt = now - m.a;
    net.rtts.push(rtt); if (net.rtts.length > 40) net.rtts.shift();
    if (rtt <= net.bestRtt || net.offset === null || net.rtts.length % 40 === 0) { net.bestRtt = rtt; net.offset = m.b - (m.a + rtt / 2); }
    if (m.hz) net.hz = m.hz;
  } else if (m.t === 'swing') {
    const h = LAT_Z[m.h] !== undefined ? m.h : 'center';
    const side = m.side === 'back' ? 'back' : m.side === 'fore' ? 'fore' : null;
    let delay = null;
    if (net.offset !== null) { delay = now - (m.ts - net.offset); net.swingDelays.push(delay); if (net.swingDelays.length > 20) net.swingDelays.shift(); }
    const agoMs = delay !== null && delay > 0 && delay < 1500 ? delay : (m.lagMs || 0) + (net.rtts.length ? med(net.rtts) / 2 : 0);
    const result = onSwing(m.s, m.d, h, side, agoMs / 1000);
    lastSwing = { s: m.s, d: m.d, h, side, peak: m.peak, yaw: m.yaw, detect: m.detect, delay, ago: Math.round(agoMs), result };
    send({ t: 'result', r: result });
  }
}

// 키보드: ↑ 드라이브 / ↓ 커트, ←·→ 누른 채로 좌우, Shift 누르면 반대 손(일부러 틀려 보기)
const held = new Set();
addEventListener('keyup', e => held.delete(e.key));
addEventListener('keydown', e => {
  held.add(e.key);
  if (e.key === '1') kbStrength = 'weak';
  if (e.key === '2') kbStrength = 'mid';
  if (e.key === '3') kbStrength = 'strong';
  if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.repeat) {
    const d = e.key === 'ArrowUp' ? 'up' : 'down';
    const h = held.has('ArrowLeft') ? 'left' : held.has('ArrowRight') ? 'right' : 'center';
    let side = myPlan ? myPlan.side : 'fore';
    if (e.shiftKey) side = side === 'fore' ? 'back' : 'fore';
    const result = onSwing(kbStrength, d, h, side);
    lastSwing = { s: kbStrength, d, h, side, peak: null, result, kb: true };
  }
  if (e.key.startsWith('Arrow')) e.preventDefault();
  if (e.key === 'q' || e.key === 'Q') pairEl.classList.toggle('hidden');
  if (e.key === 'd' || e.key === 'D') {
    diffKey = DIFF_ORDER[(DIFF_ORDER.indexOf(diffKey) + 1) % DIFF_ORDER.length];
    try { localStorage.setItem('ttDiff', diffKey); } catch (e) {} updateScoreEl();
    showToast(`난이도: ${DIFF[diffKey].name}`, '#e9ecef');
  }
  if (e.key === 'r' || e.key === 'R') {
    Object.assign(score, { me: 0, ai: 0, gMe: 0, gAi: 0, firstServer: 'me' });
    rally.phase = 'dead'; rally.timer = 0.3; myPlan = null; ai.hitAt = null; updateScoreEl();
  }
});

const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN;
const med = a => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
function updateHud() {
  const r = net.rtts, lines = [];
  lines.push(`연결: ${conn && conn.open ? '폰 연결됨 (' + net.ice + ')' : '없음'}`);
  if (r.length) lines.push(`왕복(RTT): 최근 ${r[r.length - 1]}ms · 중앙 ${med(r)}ms · 최대 ${Math.max(...r)}ms`);
  if (net.swingDelays.length) {
    const d = net.swingDelays;
    lines.push(`센서→화면: 최근 ${Math.round(d[d.length - 1])}ms · 평균 ${Math.round(avg(d))}ms (n=${d.length})`);
  }
  if (net.hz) lines.push(`폰 센서 주기: ${net.hz}Hz`);
  if (lastSwing) {
    const S = lastSwing;
    lines.push(`마지막 스윙: ${S.side ? LABEL_SIDE[S.side] + ' / ' : ''}${LABEL_S[S.s]} / ${LABEL_D[S.d]} / ${LABEL_H[S.h]}${S.kb ? ' (키보드)' : ''}`);
    if (S.peak != null) lines.push(`  세기값 ${S.peak.toFixed(1)} · 좌우각 ${(S.yaw || 0).toFixed(0)}° · 폰 대기 ${S.detect}ms · 판정 되돌림 ${S.ago}ms`);
  }
  const v = Math.hypot(ball.vx, ball.vy, ball.vz), rps = Math.hypot(...ball.w) / (2 * Math.PI);
  lines.push(`공: ${v.toFixed(1)} m/s · 회전 ${rps.toFixed(0)} 회/초`);
  lines.push(`키보드 세기: ${LABEL_S[kbStrength]}`);
  hud.textContent = lines.join('\n');
}
setInterval(updateHud, 100);

window.__tt = { net, ball, rally, me, ai, score, onSwing, simulate, solve, makeShot, dbg: { renderer, camera, scene },
  get myPlan() { return myPlan; }, get gameT() { return gameT; }, get conn() { return conn; }, get diff() { return diffKey; },
  setDiff(k) { diffKey = k; updateScoreEl(); } };

let last = performance.now();
function frame(t) {
  const dt = clamp((t - last) / 1000, 0, 0.05); last = t;
  update(dt); render(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
