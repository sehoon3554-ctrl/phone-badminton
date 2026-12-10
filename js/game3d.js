// 노트북 쪽 3D 게임 화면 + PeerJS 호스트
// 좌표(미터): x = 내 코트 끝(0) → AI 코트 끝(13.4), y = 위, z = 옆 (+z가 화면 오른쪽, 내 캐릭터의 오른손 쪽)
import * as THREE from 'three';
import { makeAthlete } from './athlete.js?v=20261210p';
import { buildArena } from './arena.js?v=20261210m';
import { loadPeople } from './assets/people.js?v=20261210m';
import { loadVenue } from './assets/venue.js?v=20261210j';
import { makeShuttle } from './models.js?v=20261210h';
import { loadEquipment } from './assets/equipment.js?v=20261210k';

// ---------- 규칙·물리 상수 ----------
const G = 9.81, DRAG = 0.21;                 // 셔틀콕 종단속도 ≈ 6.8 m/s
const COURT = 13.4, HALF_W = 3.05, NET_X = 6.7, NET_H = 1.55;
const SPEED = { weak: 14, mid: 22, strong: 32 };
const ANGLE = { up: 50, down: 8 };
const SERVE_ANGLE = { up: 50, down: 15 };
const LAT = { left: -2.2, center: 0, right: 2.2 };   // 내 타구 좌우 목표(z)
const EARLY_WIN = 0.20, LATE_WIN = 0.16;
const ME_HOME = window.PB_COLLECT ? { x: 2.0, z: 0 } : { x: 2.7, z: 0 }, AI_HOME = window.PB_COLLECT ? { x: 11.4, z: 0 } : { x: 10.7, z: 0 };   // 실제 선수 홈: 자기 베이스라인에서 2.7m
// 셔틀 속도 배율: 실제 경기 영상에서 클리어 ≈1.4초, 스매시 ≈0.45초 → 물리 시간을 이만큼 빠르게 (V 키, 수집 모드는 1)
// 화면 왼쪽 아래 슬라이더 또는 [ ] 키로 0.6~1.8배 (실제 프로 경기 ≈1.6)
const SPD_MIN = 0.6, SPD_MAX = 1.8;
const savedSpd = parseFloat(localStorage.getItem('pbSpd2'));
let SPD = window.PB_COLLECT ? 1 : (savedSpd >= SPD_MIN && savedSpd <= SPD_MAX ? savedSpd : 1.1);
function setSpeed(v) {
  SPD = Math.round(clamp(v, SPD_MIN, SPD_MAX) * 10) / 10; localStorage.setItem('pbSpd2', SPD);
  const sl = document.getElementById('spd'), lb = document.getElementById('spdVal');
  if (sl) sl.value = SPD; if (lb) lb.textContent = `×${SPD.toFixed(1)}`;
}
const moveK = () => 0.5 + 0.5 * SPD;   // 공이 빨라진 만큼 선수도 빠르게
const LABEL_S = { weak: '약', mid: '중', strong: '강' };
const LABEL_D = { up: '올려치기↑', down: '내려치기↓' };
const LABEL_H = { left: '←왼쪽', center: '가운데', right: '오른쪽→' };

// ---------- 기술 ----------
// ang: 치는 각도(도), zone: 상대 코트에서 떨어질 x 범위(내 쪽 기준 좌표), cat: 칠 때 셔틀 높이 구간
const TECH = {
  clear:      { name: '클리어',   ang: 48,  zone: [11.4, 12.9], cat: 'high' },
  drop:       { name: '드롭',     ang: 4,   zone: [7.3, 8.5],   cat: 'high' },
  smash:      { name: '스매시',   ang: -11, zone: [8.8, 11.0],  cat: 'high' },
  drive:      { name: '드라이브', ang: 3,   zone: [9.6, 11.8],  cat: 'mid' },
  push:       { name: '푸시',     ang: -3,  zone: [8.6, 10.0],  cat: 'push' },
  hairpin:    { name: '헤어핀',   ang: 62, clear: 0.03,  zone: [6.9, 7.5],   cat: 'net' },
  lift:       { name: '리프트',   ang: 58,  zone: [11.3, 12.9], cat: 'net' },
  shortServe: { name: '숏 서브',  ang: 18,  zone: [8.7, 9.3],   cat: 'serve' },
  longServe:  { name: '롱 서브',  ang: 55,  zone: [12.1, 12.9], cat: 'serve' },
};
// 이 높이 구간에서 치도록 내 캐릭터가 자리를 잡음
const BAND = { high: [1.9, 2.6], mid: [1.2, 1.7], push: [1.25, 1.8], net: [0.3, 1.0] };   // 판정 구간(1.1m/1.9m)과 겹치지 않게 여유
const LABEL_SIDE = { fore: '포핸드', back: '백핸드' };
// 지시 아래 한 줄 동작 설명 (헷갈리는 기술끼리 차이가 보이게)
const GUIDE = {
  clear: '머리 위 공 — 공 던지듯 크게, 라켓 면을 위로 → 높고 깊게 (끝선까지)',
  drop: '머리 위 공 — 크게 휘두르는 척하다 힘을 빼고 살짝 → 네트 앞',
  smash: '머리 위 공 — 위에서 아래로 최대한 세게 내리꽂기 → 빠르게 아래로',
  drive: '어깨·가슴 높이 공 — 몸 옆에서 크게, 바닥과 평행하게 빠르고 길게 (상대 코트 뒤쪽까지)',
  push: '네트 앞 가슴 높이 공 — 라켓을 앞에 든 채 백스윙 없이 짧게 툭 밀기 → 상대 코트 가운데',
  hairpin: '네트 앞 낮은 공 — 손목만으로 살짝 들어 네트 바로 넘기기',
  lift: '네트 앞 낮은 공 — 아래에서 위로 크게 퍼 올려 → 높고 깊게',
  shortServe: '짧게 툭 — 네트 바로 넘겨 앞쪽에',
  longServe: '아래에서 크게 올려 — 높고 깊게',
};

// 폰 판정(세기·위아래)과 타점 높이로 기술 고르기 (기술을 직접 판정하기 전까지의 임시 규칙)
function techFromSwing(s, d, y, x, f = null) {
  // 폰이 보낸 스윙 특징이 있으면 실전 기록으로 만든 규칙(js/swing-v2.js의 badmintonTech)
  if (f && f.vMag != null && window.SwingV2 && SwingV2.badmintonTech) return SwingV2.badmintonTech(f, y, false);
  if (y >= 1.9) return d === 'up' ? 'clear' : s === 'strong' ? 'smash' : 'drop';
  if (y >= 1.1) return d === 'up' ? 'drive' : 'push';
  if (x > 4.2) return d === 'up' && s !== 'weak' ? 'lift' : 'hairpin';
  return d === 'up' ? 'lift' : 'drive';
}
function techTarget(tech, s, h) {
  const [a, b] = TECH[tech].zone, k = { weak: 0.2, mid: 0.5, strong: 0.8 }[s];
  return { x: a + (b - a) * k, z: LAT[h] * (tech === 'hairpin' || tech === 'shortServe' ? 0.8 : 1) };
}

// ---------- 데이터 수집 모드 (collect.html) ----------
const COLLECT = !!window.PB_COLLECT;
const rec = COLLECT ? { version: 1, game: 'badminton', startedAt: new Date().toISOString(), page: location.pathname, phone: null, hand: 'right', note: '',
  sync: [], motion: [], orient: [], orientAbs: [], focusLog: [], prompts: [], swings: [], points: [] } : null;
let prompt = null;          // 이번에 칠 기술 지시
// 멈춤 모드(수집 기본값): 칠 타이밍에 셔틀콕이 멈춰서 스윙할 때까지 기다림. F 키로 끄고 켬
let freezeOn = COLLECT && localStorage.getItem('pbFreeze') !== 'off';
const promptCounts = {};    // 기술/손별 지시 횟수(골고루 나오게)
// 집중 수집: 헷갈리는 기술만 지시 (서브는 내 서브 차례에만)
const FOCUS = { all: null, confusing: ['drive', 'push', 'clear', 'smash'], drivePush: ['drive', 'push'], clearSmash: ['clear', 'smash'] };
let focusKey = FOCUS[localStorage.getItem('pbFocus')] !== undefined ? localStorage.getItem('pbFocus') : 'all';
const RALLY_CHOICES = [
  ['clear', 'fore', 3], ['clear', 'back', 1], ['drop', 'fore', 3], ['drop', 'back', 1], ['smash', 'fore', 3],
  ['drive', 'fore', 2], ['drive', 'back', 2], ['push', 'fore', 2], ['push', 'back', 2],
  ['hairpin', 'fore', 2], ['hairpin', 'back', 2], ['lift', 'fore', 2], ['lift', 'back', 2],
];
const SERVE_CHOICES = [['shortServe', 'fore', 1], ['shortServe', 'back', 1], ['longServe', 'fore', 1]];
const LANES = { left: [-2.4, -1.2], center: [-0.6, 0.6], right: [1.2, 2.4] };
function choosePrompt(kind) {
  const focus = FOCUS[focusKey];
  const list = kind === 'serve' ? SERVE_CHOICES : focus ? RALLY_CHOICES.filter(([t]) => focus.includes(t)) : RALLY_CHOICES;
  const w = list.map(([t, sd, wt]) => wt / (1 + (promptCounts[t + '/' + sd] || 0)));
  let r = Math.random() * w.reduce((a, b) => a + b, 0), i = 0;
  while (i < list.length - 1 && (r -= w[i]) > 0) i++;
  const [tech, side] = list[i];
  const h = ['left', 'center', 'right'][Math.floor(Math.random() * 3)];
  const [a, b] = TECH[tech].zone, [l0, l1] = LANES[h];
  const narrow = tech === 'hairpin' || tech === 'shortServe' ? 0.8 : 1;
  return { id: rec.prompts.length + 1, tech, side, h, target: { x: rand(a, b), z: rand(l0, l1) * narrow }, createdAt: Date.now(), shownAt: null, idealAt: null, hit: null };
}
function showPrompt() {
  if (!prompt || prompt.shownAt) return;
  prompt.shownAt = Date.now();
  prompt.techShown = freezeOn;   // 실제 속도(목표만)에선 기술·손 지시를 안 보여 줌 → 이 기술은 정답이 아님(AI가 공을 보낸 방식일 뿐)
  promptCounts[prompt.tech + '/' + prompt.side] = (promptCounts[prompt.tech + '/' + prompt.side] || 0) + 1;
  rec.prompts.push(prompt);
  updateCollectPanel();
}
// AI가 다음 지시에 맞는 공을 보내 줌: 하이 기술이면 높고 깊게, 네트 기술이면 짧게, 포핸드면 내 오른쪽으로
function feedShot(from) {
  const P = prompt, zs = P.side === 'fore' ? 1 : -1;
  const cat = TECH[P.tech].cat;
  let tx, tz, ang;
  if (cat === 'high') { tx = rand(1.6, 2.8); tz = zs * rand(0.9, 2.0); ang = 52; }
  else if (cat === 'mid') { tx = rand(2.6, 3.8); tz = zs * rand(1.2, 2.2); ang = 7; }
  else if (cat === 'push') { tx = rand(4.3, 4.9); tz = zs * rand(0.8, 1.8); ang = 18; }   // 낮게 오면 리프트 구간으로 떨어져서 조금 높게
  else { tx = rand(4.9, 5.5); tz = zs * rand(0.6, 1.8); ang = 10; }
  // 네트 바로 앞에서 받아 넘길 때는 높이 띄우고 네트 여유를 작게(헤어핀처럼)
  const nearNet = Math.abs(from.x - NET_X) < 1.3 && from.y < 1.5;
  return solveShot(from, { x: tx, z: tz }, nearNet ? Math.max(ang, 60) : ang, nearNet ? 0.03 : 0.15);
}

const DIFF = {
  easy:   { name: '쉬움',   move: 6.0, react: 0.15, miss: 0,    aimErr: 0 },
  normal: { name: '보통',   move: 4.5, react: 0.25, miss: 0.05, aimErr: 0.35 },
  hard:   { name: '어려움', move: 5.5, react: 0.10, miss: 0.03, aimErr: 0.2 },
};
const DIFF_ORDER = ['easy', 'normal', 'hard'];
let diffKey = DIFF[localStorage.getItem('pbDiff')] ? localStorage.getItem('pbDiff') : 'easy';

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function step(b, dt) {
  dt *= SPD;
  const v = Math.hypot(b.vx, b.vy, b.vz);
  b.vx += -DRAG * v * b.vx * dt;
  b.vy += (-G - DRAG * v * b.vy) * dt;
  b.vz += -DRAG * v * b.vz * dt;
  b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
}
const hitsNet = (px, b) => (px - NET_X) * (b.x - NET_X) <= 0 && b.y < NET_H && Math.abs(b.z) <= HALF_W + 0.3;
const copy = b => ({ x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz });

function predictLand(b0) {
  const b = copy(b0);
  let crossY = Infinity;   // 네트 지날 때 높이
  for (let i = 0, t = 0; i < 2400; i++) {
    const px = b.x; step(b, 1 / 240); t += 1 / 240;
    if ((px - NET_X) * (b.x - NET_X) <= 0) crossY = Math.min(crossY, b.y);
    if (hitsNet(px, b)) return { x: NET_X, z: b.z, t, net: true, crossY };
    if (b.y <= 0) return { x: b.x, z: b.z, t, crossY };
  }
  return { x: b.x, z: b.z, t: 10, crossY };
}

// from에서 target(x,z)에 떨어지도록, 각도 ang(도)로 칠 때의 속도
function solveShot(from, target, ang, clear = 0.15) {
  const dx = target.x - from.x, dz = target.z - from.z, d = Math.hypot(dx, dz) || 1;
  const hx = dx / d, hz = dz / d;
  for (let tries = 0; tries < 8; tries++) {
    const a = ang * Math.PI / 180;
    const mk = v => ({ x: from.x, y: from.y, z: from.z, vx: v * Math.cos(a) * hx, vy: v * Math.sin(a), vz: v * Math.cos(a) * hz });
    const dist = v => { const p = predictLand(mk(v)); return p.net ? -1 : (p.x - from.x) * hx + (p.z - from.z) * hz; };
    let lo = 2, hi = 70;
    for (let i = 0; i < 26; i++) { const m = (lo + hi) / 2; if (dist(m) < d) lo = m; else hi = m; }
    const s = mk(hi), p = predictLand(s);
    if (!p.net && p.crossY >= NET_H + clear) return s;   // 프레임 간격 오차로 걸리지 않게 여유(기본 15cm)
    ang = Math.min(84, ang + 6);
  }
  return { ...from, vx: 8 * hx, vy: 8, vz: 8 * hz };
}

// 칠 지점: 자기 코트 안, 칠 수 있는 높이의 궤적 점 중 제시간에 도착 가능한 가장 이른 점
function planIntercept(b0, side, who, speed, react, band = null, backhand = false) {
  const b = copy(b0);
  // 라켓 든 손이 공 쪽으로: 포핸드면 몸이 공 왼쪽, 백핸드면 오른쪽
  const offX = side === 'me' ? -0.6 : 0.6, offZ = (side === 'me' ? -0.45 : 0.45) * (backhand ? -0.9 : 1);
  const yLo = band ? band[0] : 0.3, yHi = band ? band[1] : 2.5;
  const [lo, hi] = side === 'me' ? [-1.3, 5.9] : [7.5, 14.7];   // 깊은 공은 라인 밖에서도 침
  let t = 0, lastPt = null;
  for (let i = 0; i < 2400; i++) {
    const px = b.x; step(b, 1 / 240); t += 1 / 240;
    if (hitsNet(px, b)) return null;
    if (b.y <= 0.3) break;
    const mine = side === 'me' ? b.x <= 6.3 : b.x >= 7.1;
    if (!mine || b.y > yHi || b.y < yLo || Math.abs(b.z) > HALF_W + 1.0) continue;
    const sx = clamp(b.x + offX, lo, hi), sz = clamp(b.z + offZ, -4.2, 4.2);
    const pt = { t, x: b.x, y: b.y, z: b.z, sx, sz };
    if (react + Math.hypot(sx - who.x, sz - who.z) / speed <= t && Math.abs(sx - (b.x + offX)) < 0.5) return { ...pt, reachable: true };
    lastPt = pt;
  }
  return lastPt ? { ...lastPt, reachable: false } : null;
}

// ---------- 게임 상태 ----------
const sh = { x: 0, y: 1, z: 0, vx: 0, vy: 0, vz: 0, state: 'dead', timer: 0.5, trail: [], hist: [], lastHitter: null, netted: false, idealT: null };
const me = { x: ME_HOME.x, z: 0, tx: ME_HOME.x, tz: 0, swingT: 1, swingDir: 'up', swingH: 'center', contactAt: null, hitPt: null, dive: null, diveDone: false };
const ai = { x: AI_HOME.x, z: 0, tx: AI_HOME.x, tz: 0, swingT: 1, swingDir: 'down', swingH: 'center', hitAt: null, willHit: false, reactAt: 0, contactAt: null, hitPt: null, dive: null, diveAt: null, diveTo: null, jumpy: false };
let arena = null, serveSign = 1;
// 서브가 떨어져야 하는 곳(단식): 숏 서비스 라인 ~ 뒤 경계선, 센터 라인 ~ 단식 옆줄, 서버의 대각선 쪽
function inServiceCourt(x, z, by) {
  const zs = -serveSign;   // 대각선 = 서버 쪽 z 부호의 반대
  const xOk = by === 'me' ? x >= NET_X + 1.98 && x <= COURT : x <= NET_X - 1.98 && x >= 0;
  return xOk && z * zs >= 0 && Math.abs(z) <= 2.59;
}
const score = { me: 0, ai: 0 };
let server = 'me', gameT = 0, lastSwing = null, kbStrength = 'mid', lastTech = null;

const toastEl = document.getElementById('toast');
let toastT = 0;
function showToast(text, color) { toastEl.textContent = text; toastEl.style.color = color; toastEl.style.opacity = 1; toastT = 1.4; }
function updateScoreEl() {
  const row = (name, pts, who) => `<div class="r"><div class="n"><span class="sv${server === who ? ' on' : ''}"></span>${name}</div><div class="p">${pts}</div></div>`;
  document.getElementById('score').innerHTML = `<div class="t">PHONE BADMINTON OPEN · 단식</div>${row('나', score.me, 'me')}${row('AI', score.ai, 'ai')}`;
  document.getElementById('diff').textContent = `난이도 · ${DIFF[diffKey].name}`;
  if (arena) arena.setScore(score.me, score.ai);
}
updateScoreEl();

// 서브할 때 셔틀 위치: 몸 앞 가운데, 허리 높이 (수집 모드는 예전 위치 그대로)
function servePt(o, isMe) {
  const f = isMe ? 1 : -1;
  return COLLECT ? { x: o.x + 0.5 * f, y: 1.1, z: o.z + 0.45 * f } : { x: o.x + 0.45 * f, y: 1.05, z: o.z + 0.05 * f };
}
function resetRally() {
  // 규칙: 서버 점수가 짝수면 오른쪽, 홀수면 왼쪽 서비스 코트. 리시버는 대각선 코트
  const sz = (server === 'me' ? (score.me % 2 ? -1 : 1) : (score.ai % 2 ? 1 : -1)) * 0.8;
  serveSign = Math.sign(sz);
  // 서버는 숏 서비스 라인 바로 뒤 센터 가까이, 리시버는 서비스 코트 가운데 (실제 경기 영상)
  const srvX = COLLECT ? [ME_HOME.x, AI_HOME.x] : server === 'me' ? [NET_X - 1.98 - 1.0, NET_X + 3.6] : [NET_X - 3.6, NET_X + 1.98 + 1.0];   // 실제 경기: 서버는 숏 서비스 라인 1m 뒤(라인 안 밟음), 리시버는 베이스라인에서 3.1m
  const zS = COLLECT ? sz : sz * 0.6, zR = COLLECT ? sz : -sz * 0.8;   // 리시버는 대각선(서로 오른쪽 코트끼리 → z 부호 반대)
  Object.assign(me, { tx: srvX[0], tz: server === 'me' ? zS : zR, contactAt: null, diveDone: false });
  Object.assign(ai, { tx: srvX[1], tz: server === 'me' ? zR : zS, hitAt: null, contactAt: null, diveAt: null, jumpy: false });
  Object.assign(sh, { trail: [], hist: [], netted: false, vx: 0, vy: 0, vz: 0, idealT: null, frozen: false });
  if (COLLECT) { prompt = choosePrompt(server === 'me' ? 'serve' : 'rally'); if (server === 'me') showPrompt(); }
  if (server === 'me') { sh.state = 'serveMe'; showToast('내 서브 — 휘두르세요', '#e9ecef'); }
  else { sh.state = 'serveAI'; sh.timer = Math.max(COLLECT ? 1.6 : 1.0, Math.hypot(ai.x - ai.tx, ai.z - ai.tz) / (aiDiff().move * moveK()) + 0.4 + (ai.dive ? 1.5 : 0)); }
}

function launch(s, hitter) {
  Object.assign(sh, { x: s.x, y: s.y, z: s.z, vx: s.vx, vy: s.vy, vz: s.vz, lastHitter: hitter, netted: false, trail: [], hist: [], frozen: false, isServe: false });
  if (hitter === 'ai') {
    sh.state = 'toMe';
    // 내 캐릭터는 자동 이동. 수집 모드면 지시한 기술에 맞는 높이·손 쪽에서 치도록
    const want = COLLECT && prompt ? prompt : null;
    let p = want ? planIntercept(sh, 'me', me, 7 * moveK(), 0, BAND[TECH[want.tech].cat], want.side === 'back') : null;
    if (!p) p = planIntercept(sh, 'me', me, 7 * moveK(), 0, null, !!want && want.side === 'back');
    if (p) { sh.idealT = gameT + p.t; me.tx = p.sx; me.tz = p.sz; } else sh.idealT = null;
    if (!p && want) {   // 수집 모드: 칠 지점을 못 찾으면 바닥에 닿기 직전을 칠 시점으로
      const L = predictLand(sh);
      if (!L.net && L.x < NET_X) { sh.idealT = gameT + Math.max(0.2, L.t - 0.12); me.tx = clamp(L.x - 0.6, -1.3, 5.9); me.tz = L.z + (want.side === 'back' ? 0.4 : -0.45); me.hitPt = { x: L.x, y: 0.4, z: L.z }; }
    }
    me.hitPt = p ? { x: p.x, y: p.y, z: p.z } : null; me.contactAt = null; me.diveDone = false;
    sh.land = predictLand(sh); sh.launchT = gameT;
    if (want) { showPrompt(); want.idealAt = p ? Date.now() + p.t * 1000 : null; want.hit = p ? { x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2) } : null; }
    ({ x: ai.tx, z: ai.tz } = homeFor('ai'));
  } else {
    sh.state = 'toAI';
    ({ x: me.tx, z: me.tz } = homeFor('me'));
    planAI();
  }
}

// 홈(기다리는 자리): 영상 트래킹 결과 — 상대가 뒤쪽에서 치면 0.25m 더 뒤, 네트 가까이면 0.15m 앞,
// 좌우는 상대 위치의 0.25배만큼 같은 쪽으로 (직선으로 오는 공 대비)
function homeFor(who) {
  if (COLLECT) return who === 'me' ? { ...ME_HOME } : { ...AI_HOME };
  const H = who === 'me' ? ME_HOME : AI_HOME, opp = who === 'me' ? ai : me, sgn = who === 'me' ? 1 : -1;
  const oppD = who === 'me' ? COURT - opp.x : opp.x;   // 상대가 자기 베이스라인에서 얼마나 앞에 있나
  const dd = oppD < 1.8 ? -0.25 : oppD > 4.0 ? 0.15 : 0;
  return { x: H.x + sgn * dd, z: clamp(opp.z * 0.25, -0.6, 0.6) };
}

const COLLECT_AI = { move: 9, react: 0.05, miss: 0, aimErr: 0 };
const aiDiff = () => (COLLECT ? COLLECT_AI : DIFF[diffKey]);
function planAI() {
  const d = aiDiff();
  const land = predictLand(sh);
  ai.hitAt = null; ai.contactAt = null; ai.diveAt = null; ai.jumpy = false;
  if (land.net || land.x < NET_X) return;
  if (!COLLECT && (land.x > COURT + 0.15 || Math.abs(land.z) > HALF_W + 0.15 || (sh.isServe && !inServiceCourt(land.x, land.z, 'me')))) { ai.tx = AI_HOME.x; ai.tz = 0; return; } // 아웃은 그냥 둠 (수집 모드는 계속 받아 줌)
  const p = planIntercept(sh, 'ai', ai, d.move * moveK(), d.react);
  if (!p && COLLECT) {   // 수집 모드: 칠 지점을 못 찾아도 떨어지기 직전에 받아 줌
    ai.hitAt = gameT + Math.max(0.2, land.t - 0.1); ai.tx = clamp(land.x + 0.6, 7.5, 14.7); ai.tz = land.z + 0.45;
    ai.reactAt = gameT; ai.willHit = true; ai.hitPt = { x: land.x, y: 0.4, z: land.z }; return;
  }
  if (!p) { planDive(land); return; }
  ai.hitAt = gameT + p.t; ai.tx = p.sx; ai.tz = p.sz;
  ai.reactAt = gameT + d.react;
  ai.willHit = COLLECT || (p.reachable && Math.random() >= d.miss);
  ai.hitPt = { x: p.x, y: p.y, z: p.z };
  ai.jumpy = !COLLECT && diffKey === 'hard' && p.y > 1.9 && p.x < 10.8 && Math.random() < 0.5;   // 점프 스매시
  if (!ai.willHit) planDive(land);
}
// 못 받는 공: 떨어지기 직전에 몸을 던짐 (너무 멀면 포기)
function planDive(land) {
  if (COLLECT || land.x > COURT + 0.3 || Math.abs(land.z) > HALF_W + 0.3) return;
  ai.diveAt = gameT + Math.max(0.05, land.t - 0.42); ai.diveTo = { x: land.x, z: land.z };
}
// 못 받는 공에 대한 반응: 1~3.2m 떨어졌을 때만 30% 확률로 몸을 던지고, 아니면 팔을 뻗어 닿으려다 놓침
function missReach(o, tx, tz, isMe) {
  const d = Math.hypot(tx - o.x, tz - o.z);
  if (d >= 1.0 && d <= 3.2 && Math.random() < 0.3) { startDive(o, tx, tz); return; }
  o.contactAt = gameT; o.hitPt = { x: tx, y: 0.35, z: tz }; o.hitKind = null;
  o.tx = o.x + (tx - o.x) * 0.35; o.tz = o.z + (tz - o.z) * 0.35;   // 한 발 더 뻗음
}
function startDive(o, tx, tz) {
  const dx = tx - o.x, dz = tz - o.z, d = Math.hypot(dx, dz);
  if (d < 0.5 || d > 4.2 || o.dive) return;
  const dist = clamp(d - 0.9, 0.3, 2.0);
  o.dive = { t0: gameT, sx: o.x, sz: o.z, dx: dx / d, dz: dz / d, dist };
  o.x = o.tx = o.x + dx / d * dist; o.z = o.tz = o.z + dz / d * dist;
}

function aiShot() {
  ai.contactAt = gameT; ai.hitPt = { x: sh.x, y: sh.y, z: sh.z }; ai.hitKind = null;
  if (COLLECT && prompt) { launch(feedShot({ x: sh.x, y: sh.y, z: sh.z }), 'ai'); ai.swingT = 0; ai.swingDir = 'up'; ai.swingH = 'center'; return; }
  const d = DIFF[diffKey];
  let ang, tx, tz = rand(-2.4, 2.4);
  // 실제 경기 영상(랠리 32개) 분석으로 정한 상황별 구질 배합
  //  · 뒤쪽 높은 공: 스매시 70% / 드롭 15% / 클리어 15% (클리어는 드묾)
  //  · 네트 아래 낮은 공: 헤어핀 55% / 리프트 30% / 푸시 15%,  네트 위로 뜬 공: 킬·푸시 80%
  //  · 스매시를 받을 때: 짧은 블록 60% / 리프트 30% / 드라이브 10%
  //  쉬움은 스매시를 빼고 받기 쉬운 공 위주, 보통은 그 중간
  const mix = (opts) => { let r = Math.random() * opts.reduce((t, o) => t + o[0], 0); for (const o of opts) { r -= o[0]; if (r <= 0) return o[1]; } return opts[opts.length - 1][1]; };
  const lv = diffKey === 'easy' ? 0 : diffKey === 'normal' ? 1 : 2;
  const spd = Math.hypot(sh.vx, sh.vy, sh.vz);
  const SHOT = {
    smash: () => { ang = rand(-13, -5); tx = rand(1.8, 4.8); tz = rand(-2.5, 2.5); },
    drop:  () => { ang = rand(14, 26); tx = rand(4.6, 5.8); },
    clear: () => { ang = rand(45, 55); tx = rand(0.5, 1.6); },
    net:   () => { ang = rand(58, 66); tx = rand(5.1, 6.1); tz = rand(-2.2, 2.2); },
    lift:  () => { ang = rand(54, 60); tx = rand(0.5, 1.6); },
    push:  () => { ang = rand(-4, 4); tx = rand(2.6, 4.4); },
    kill:  () => { ang = rand(-16, -7); tx = rand(3.2, 5.2); },
    drive: () => { ang = rand(2, 7); tx = rand(1.2, 3.2); },
    block: () => { ang = rand(10, 20); tx = rand(4.9, 6.0); tz = rand(-2.0, 2.0); },
  };
  let kind;
  if (sh.x > 10.2 && sh.y > 1.8) kind = mix([[[0, 45, 70][lv] + (ai.jumpy ? 40 : 0), 'smash'], [[30, 25, 15][lv], 'drop'], [[70, 30, 15][lv], 'clear']]);
  else if (sh.x < 8.9 && sh.y >= NET_H - 0.05) kind = mix([[[20, 60, 80][lv], lv ? 'kill' : 'push'], [[80, 40, 20][lv], 'net']]);
  else if (sh.x < 8.9) kind = mix([[55, 'net'], [30, 'lift'], [[5, 15, 15][lv], 'push']]);
  else if (spd > 14 && sh.vy < 0) kind = mix([[60, 'block'], [30, 'lift'], [10, 'drive']]);   // 내 스매시를 받음
  else kind = mix([[[20, 40, 40][lv], 'drive'], [30, 'drop'], [[50, 30, 30][lv], 'clear']]);
  SHOT[kind]();
  tx += rand(-d.aimErr, d.aimErr); tz += rand(-d.aimErr, d.aimErr);
  ai.contactAt = gameT; ai.hitPt = { x: sh.x, y: sh.y, z: sh.z };
  launch(solveShot({ x: sh.x, y: sh.y, z: sh.z }, { x: tx, z: tz }, ang), 'ai');
  ai.swingT = 0; ai.swingDir = ang < 0 ? 'down' : 'up'; ai.swingH = 'center';
}

function aiServe() {
  const sp = servePt(ai, false);
  ai.contactAt = gameT; ai.hitPt = sp; ai.hitKind = 'serve';
  if (COLLECT && prompt) { launch(feedShot(sp), 'ai'); ai.swingT = 0; ai.swingDir = 'up'; return; }
  // 규칙: 대각선 서비스 코트 안. 숏 서브(숏 서비스 라인 바로 앞) 또는 롱 서브(뒤 경계선 근처)
  let ang, tx;
  const short = Math.random() < (diffKey === 'easy' ? 0.75 : diffKey === 'normal' ? 0.9 : 0.95);   // 실제 경기: 거의 전부 숏 서브
  if (short) { ang = rand(16, 22); tx = rand(NET_X - 1.98 - 0.6, NET_X - 1.98 - 0.25); }
  else { ang = rand(48, 56); tx = rand(0.3, diffKey === 'easy' ? 1.6 : 0.9); }
  const tz = -serveSign * rand(0.5, 2.2);
  launch(solveShot(sp, { x: tx, z: tz }, ang), 'ai'); sh.isServe = true;
  ai.swingT = 0; ai.swingDir = 'up';
}

// ago: 실제 스윙(꼭짓점)이 몇 초 전에 있었는지. 폰 감지 대기 + 전송 지연만큼 되돌려 판정함
const GRACE = 0.45;   // 내 코트에 떨어진 뒤에도 늦게 도착한 스윙을 받아 주는 시간(초)
function onSwing(s, d, h = 'center', ago = 0, meta = null) {
  const r = swingCore(s, d, h, ago, meta);
  if (COLLECT) {
    const now = Date.now();
    rec.swings.push({ recvAt: now, swingAt: Math.round(now - ago * 1000), ago: Math.round(ago * 1000), promptId: prompt ? prompt.id : null,
      prompt: prompt ? { tech: prompt.tech, side: prompt.side, h: prompt.h, target: prompt.target } : null,
      detected: { s, d, h }, result: r.result,
      // 지시와 비교용: 이 스윙을 일반 게임 규칙으로 판정했다면 어떤 기술이었을지
      predTech: meta && meta.vMag != null && r.from && window.SwingV2 ? SwingV2.badmintonTech(meta, r.from.y, /Serve/.test(r.tech || '')) : null, frozen: freezeOn, targetOnly: !freezeOn, frozenWait: r.frozenWait ?? null, dtErr: r.dtErr == null ? null : Math.round(r.dtErr * 1000), tech: r.tech || null, from: r.from || null, phone: meta });
    // 정확도 확인: 지시(정답)와 폰 판정을 바로 비교해서 보여 줌
    const w = rec.swings[rec.swings.length - 1];
    if (r.result === 'hit' && w.predTech && w.targetOnly) {
      showToast(`판정: ${TECH[w.predTech].name}${meta.side ? ' · ' + LABEL_SIDE[meta.side] : ''}`, '#7dd3ff');   // 목표만 모드: 정답 없음
    } else if (r.result === 'hit' && w.prompt && w.predTech) {
      w.techOk = w.predTech === w.prompt.tech;
      w.sideOk = meta.side ? meta.side === w.prompt.side : null;
      const ok = w.techOk && w.sideOk !== false;
      showToast(`판정: ${TECH[w.predTech].name}${meta.side ? ' · ' + LABEL_SIDE[meta.side] : ''}  ${ok ? '✓ 맞음' : `✗ (정답 ${TECH[w.prompt.tech].name} · ${LABEL_SIDE[w.prompt.side]})`}`, ok ? '#7dff9a' : '#ff6b6b');
    }
    if (r.result === 'hit' && sh.lastHitter === 'me') prompt = choosePrompt('rally');   // 다음 지시는 AI가 칠 때 보여 줌
    updateCollectPanel();
  }
  return r.result;
}
function swingCore(s, d, h, ago, meta = null) {
  const f = meta && meta.vMag != null ? meta : null;
  if (me.dive && gameT - me.dive.t0 < 1.0) me.dive.t0 = gameT - 1.0;   // 넘어진 채로 쳤으면 바로 일어남
  me.swingT = 0; me.swingDir = d; me.swingH = h; me.contactAt = gameT; me.hitKind = sh.state === 'serveMe' ? 'serve' : null;
  if (sh.state === 'serveMe') {
    const tech = COLLECT && prompt && freezeOn ? prompt.tech : f && window.SwingV2 ? SwingV2.badmintonTech(f, 1.1, true) : d === 'up' ? 'longServe' : 'shortServe';
    let target = COLLECT && prompt ? prompt.target : techTarget(tech, s, h);
    if (!COLLECT) {   // 규칙: 대각선 서비스 코트 안 (숏 = 숏 서비스 라인 바로 너머, 롱 = 뒤 경계선 앞)
      const zs = -serveSign, lat = { left: -0.7, center: 0, right: 0.7 }[h] || 0;
      target = { x: tech === 'shortServe' ? NET_X + 1.98 + 0.45 : COURT - 0.5, z: zs * clamp(1.3 + lat * zs, 0.4, 2.3) };
    }
    const from = servePt(me, true);
    me.hitPt = from;
    launch(solveShot(from, target, TECH[tech].ang, TECH[tech].clear), 'me'); sh.isServe = true;
    showToast(`${TECH[tech].name}${COLLECT ? '' : ` (${LABEL_S[s]} ${LABEL_H[h]})`}`, '#7dff9a');
    lastTech = tech;
    return { result: 'hit', tech, from };
  }
  if ((sh.state !== 'toMe' && sh.state !== 'landing') || sh.idealT === null) { showToast('헛스윙 (칠 공 없음)', '#aaa'); return { result: 'none' }; }
  const swingT = gameT - ago;
  // 멈춰 있는 셔틀콕: 멈춘 뒤(또는 멈추기 직전 창 안)에 휘두르면 타이밍 상관없이 그 자리에서 침
  const frozenHit = sh.frozen && swingT >= sh.idealT - EARLY_WIN;
  const frozenWait = frozenHit ? Math.round((swingT - sh.frozenAt) * 1000) : null;
  const dtErr = frozenHit ? 0 : sh.idealT - swingT;
  if (sh.frozen && !frozenHit) { showToast('셔틀이 멈춘 뒤에 치세요', '#ff9a5a'); return { result: 'early', dtErr: sh.idealT - swingT }; }
  if (dtErr > EARLY_WIN || sh.x > NET_X) { showToast('너무 이름 — 헛스윙', '#ff9a5a'); return { result: 'early', dtErr }; }
  if (dtErr < -LATE_WIN) { showToast('너무 늦음 — 헛스윙', '#ff9a5a'); return { result: 'late', dtErr }; }
  // 스윙 순간의 셔틀콕 위치에서 쳐 내고, 지난 시간만큼 앞으로 돌려서 지금 위치로
  let past = sh.hist.length ? sh.hist[0] : { t: gameT, x: sh.x, y: sh.y, z: sh.z };
  for (const p of sh.hist) if (Math.abs(p.t - swingT) < Math.abs(past.t - swingT)) past = p;
  if (past.y <= 0.05 || past.x > NET_X || frozenHit) past = { t: gameT, x: sh.x, y: Math.max(sh.y, 0.3), z: sh.z };
  const tech = COLLECT && prompt && freezeOn ? prompt.tech : techFromSwing(s, d, past.y, past.x, f);
  const tgt = COLLECT && prompt ? { ...prompt.target } : techTarget(tech, s, h);
  // 타이밍이 어긋날수록 떨어지는 곳이 흩어짐 (수집 모드는 덜)
  const miss = Math.min(1, Math.abs(dtErr) / 0.2) * (COLLECT ? 0.4 : 1.0);
  tgt.x += rand(-1, 1) * miss; tgt.z += rand(-1, 1) * miss;
  const from = { x: past.x, y: past.y, z: past.z };
  me.hitPt = from;
  launch(solveShot(from, tgt, TECH[tech].ang, TECH[tech].clear), 'me');
  const ff = Math.max(0, gameT - past.t);
  for (let t = 0; t < ff; t += 1 / 240) { const px = sh.x; step(sh, 1 / 240); if (!sh.netted && hitsNet(px, sh)) { sh.netted = true; sh.vx = sh.vz = 0; sh.vy = Math.min(sh.vy, 0); } if (sh.y <= 0) { sh.y = 0.01; break; } }
  planAI();
  const ms = Math.round(dtErr * 1000);
  const timing = Math.abs(dtErr) < 0.05 ? '완벽!' : dtErr > 0 ? `조금 이름 (${ms}ms)` : `조금 늦음 (${-ms}ms)`;
  showToast(`${f && f.side ? LABEL_SIDE[f.side] + ' ' : ''}${TECH[tech].name} — ${timing}`, '#7dff9a');
  lastTech = tech;
  return { result: 'hit', dtErr, tech, frozenWait, from: { x: +from.x.toFixed(2), y: +from.y.toFixed(2), z: +from.z.toFixed(2) } };
}

function resolvePoint() {
  const h = sh.lastHitter, other = h === 'me' ? 'ai' : 'me';
  const [lo, hi] = h === 'me' ? [NET_X, COURT] : [0, NET_X];
  let winner, why;
  if (sh.netted) { winner = other; why = '네트'; }
  else if (sh.isServe && !COLLECT && !inServiceCourt(sh.x, sh.z, h)) { winner = other; why = '서브 폴트(대각선 서비스 코트 밖)'; }
  else if (sh.x >= lo && sh.x <= hi && Math.abs(sh.z) <= HALF_W) { winner = h; why = h === 'me' ? '들어감' : '놓침'; }
  else { winner = other; why = '아웃'; }
  score[winner]++; server = winner; updateScoreEl();
  if (arena) arena.cheer(winner === 'me' ? 1 : 0.5);
  showToast(`${why} — ${winner === 'me' ? '내 점수!' : 'AI 점수'}`, winner === 'me' ? '#7dd3ff' : '#ff6b6b');
  sh.state = 'dead'; sh.timer = 1.4;
  if (COLLECT) { rec.points.push({ at: Date.now(), winner, why, lastHitter: h, promptId: prompt ? prompt.id : null }); prompt = null; promptEl.style.opacity = 0; }
}

function moveToward(o, speed, dt) {
  const dx = o.tx - o.x, dz = o.tz - o.z, dist = Math.hypot(dx, dz), m = speed * dt;
  if (dist <= m || dist < 1e-9) { o.x = o.tx; o.z = o.tz; } else { o.x += dx / dist * m; o.z += dz / dist * m; }
}

function update(dt) {
  gameT += dt;
  if (me.swingT < 1) me.swingT = Math.min(1, me.swingT + dt / 0.18);
  if (ai.swingT < 1) ai.swingT = Math.min(1, ai.swingT + dt / 0.18);
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) toastEl.style.opacity = 0; }

  for (const o of [me, ai]) if (o.dive && gameT - o.dive.t0 > 1.5) o.dive = null;
  if (!me.dive) moveToward(me, 7 * moveK(), dt);
  if (!ai.dive && gameT >= ai.reactAt) moveToward(ai, aiDiff().move * moveK(), dt);
  if (ai.diveAt !== null && gameT >= ai.diveAt) { ai.diveAt = null; if (sh.state === 'toAI') missReach(ai, ai.diveTo.x + 0.3, ai.diveTo.z, false); }
  // 내가 못 친 공: 늦으면 몸을 던짐 (멈춤 모드에선 셔틀이 기다려 주니 안 함)
  if (sh.state === 'toMe' && !me.diveDone && !(COLLECT && freezeOn) && sh.land && !sh.land.net && sh.land.x < NET_X &&
      (sh.idealT !== null ? gameT > sh.idealT + LATE_WIN : gameT > sh.launchT + sh.land.t - 0.42)) {
    me.diveDone = true; missReach(me, sh.land.x - 0.3, sh.land.z, true);
  }

  if (sh.state === 'dead') { sh.timer -= dt; if (sh.timer <= 0) resetRally(); return; }
  if (sh.state === 'serveMe') { Object.assign(sh, servePt(me, true)); return; }
  if (sh.state === 'landing') { sh.timer -= dt; if (sh.timer <= 0) resolvePoint(); return; }
  if (sh.state === 'serveAI') { Object.assign(sh, servePt(ai, false)); sh.timer -= dt; if (sh.timer <= 0) aiServe(); return; }

  if (sh.state === 'toAI' && ai.hitAt !== null && gameT >= ai.hitAt) {
    ai.hitAt = null;
    if (ai.willHit && (COLLECT || Math.hypot(ai.x - ai.tx, ai.z - ai.tz) < 0.2) && !sh.netted) aiShot();
    else { ai.swingT = 0; ai.swingDir = 'up'; ai.willHit = false; }
  }

  if (freezeOn && sh.state === 'toMe' && sh.idealT !== null && gameT >= sh.idealT) {
    if (!sh.frozen) {
      // 이번 프레임에서 정확히 칠 지점까지만 움직이고 멈춤
      const rem = sh.idealT - (gameT - dt);
      for (let t = 0; t < rem - 1e-6; t += 1 / 240) step(sh, Math.min(1 / 240, rem - t));
      sh.hist.push({ t: sh.idealT, x: sh.x, y: sh.y, z: sh.z });
      sh.frozen = true; sh.frozenAt = sh.idealT; if (prompt) prompt.frozenAt = Date.now(); showToast('지금 치세요!', '#7dff9a');
    }
    return;   // 스윙할 때까지 셔틀콕 정지
  }
  // 예측(1/240초 간격)과 같은 간격으로 움직이고, 네트도 매 간격마다 확인 (느린 화면에서 네트에 걸리던 문제)
  const nSub = Math.max(1, Math.round(dt * 240));
  for (let i = 0; i < nSub; i++) {
    const px = sh.x; step(sh, dt / nSub);
    if (!sh.netted && hitsNet(px, sh)) { sh.netted = true; sh.x = NET_X + (sh.vx > 0 ? -0.05 : 0.05); sh.vx = 0; sh.vz = 0; sh.vy = Math.min(sh.vy, 0); }
    if (sh.y <= 0) break;
  }
  sh.trail.push({ x: sh.x, y: sh.y, z: sh.z }); if (sh.trail.length > 40) sh.trail.shift();
  sh.hist.push({ t: gameT, x: sh.x, y: sh.y, z: sh.z }); while (sh.hist.length && gameT - sh.hist[0].t > 1.0) sh.hist.shift();
  if (sh.y <= 0) {
    sh.y = 0;
    if (sh.state === 'toMe' && !sh.netted) { sh.state = 'landing'; sh.timer = GRACE; }   // 늦게 도착하는 스윙을 잠깐 기다림
    else resolvePoint();
  }
}

// ---------- 3D 장면 ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.setSize(innerWidth, innerHeight);
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.05, 120);
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
});
// 블렌더로 만든 경기장 모델(assets/models/*.glb). 못 불러오면 예전 코드 모델로
let venue = null, equip = null;
try { equip = await loadEquipment(); } catch (e) { console.warn('장비 모델 불러오기 실패 → 기본 모델', e); }
try { venue = await loadVenue({ COURT, HALF_W, NET_X }); } catch (e) { console.warn('경기장 모델 불러오기 실패 → 기본 모델', e); }
let people = null;
try { people = await loadPeople(); } catch (e) { console.warn('관중 모델 불러오기 실패 → 기본 모델', e); }
arena = buildArena(scene, renderer, { COURT, HALF_W, NET_X, NET_H, makeNet: equip && equip.makeNet }, venue, people, camera);
updateScoreEl();

// 선수: 나(카메라가 뒤에 있어서 반투명), AI
const meAth = makeAthlete(scene, { model: 'navy', shirt: '#1b3a5c', shorts: '#6cc3c1', skin: '#e3b48c', hair: '#151515', racket: '#ffd60a' });
const aiAth = makeAthlete(scene, { shirt: '#d7f04a', shorts: '#141414', skin: '#e0ac7e', hair: '#0f0f0f', racket: '#3a86ff' });
// 라켓 모양을 블렌더 라켓으로 교체 (손 위치·축 규칙 동일: 샤프트 +y, 헤드 중심 y=0.52)
if (equip) for (const [ath, col] of [[meAth, '#ffd60a'], [aiAth, '#3a86ff']]) {
  const r = ath.racket; for (const c of [...r.children]) r.remove(c);
  if (r.isMesh) r.material.visible = false;
  r.add(equip.makeRacket(col));
}
// 타격 자세 종류: 높으면 오버헤드, 몸 반대쪽이면 백핸드, 낮으면 언더
function strokeKind(o, pt, facing) {
  const rel = (pt.z - o.z) * facing;
  if (pt.y >= 1.8) return rel < -0.15 ? 'back' : 'over';
  if (pt.y >= 1.0) return rel < 0 ? 'back' : 'drive';
  return rel < -0.05 ? 'back' : 'under';
}
function athleteInput(o, isMe) {
  const facing = isMe ? 1 : -1;
  let u = null, hit = o.hitPt, kind = 'drive';
  if (o.contactAt !== null && gameT - o.contactAt < 0.6) u = gameT - o.contactAt;
  else if (isMe && sh.state === 'toMe' && sh.idealT !== null && o.hitPt) u = Math.min(gameT - sh.idealT, -0.12);   // 백스윙에서 기다림
  else if (isMe && sh.state === 'serveMe') { u = -0.45; hit = { x: sh.x, y: sh.y, z: sh.z }; }
  else if (!isMe && sh.state === 'toAI' && ai.hitAt !== null && ai.willHit && o.hitPt) u = Math.min(gameT - ai.hitAt, -0.12);
  else if (!isMe && sh.state === 'serveAI') { u = sh.timer > 0.2 ? -0.45 : Math.min(-sh.timer, -0.12); hit = { x: sh.x, y: sh.y, z: sh.z }; }
  if (u !== null) {
    const serving = (isMe && sh.state === 'serveMe') || (!isMe && sh.state === 'serveAI');
    kind = serving ? 'serve' : o.contactAt !== null && o.hitKind ? o.hitKind : hit ? strokeKind(o, hit, facing) : 'drive';
  }
  // 점프: AI 점프 스매시, 수집 모드에서 스매시 지시
  const jumpOn = kind === 'over' && u !== null && (isMe ? COLLECT && prompt && prompt.tech === 'smash' : ai.jumpy);
  const jump = jumpOn && u > -0.3 && u < 0.25 ? Math.sin(Math.PI * (u + 0.3) / 0.55) : 0;
  const dive = o.dive ? { t: gameT - o.dive.t0, sx: o.dive.sx, sz: o.dive.sz, dx: o.dive.dx, dz: o.dive.dz, dist: o.dive.dist } : null;
  // 상대가 치기 직전(0.18초 전~0.06초 후) 스플릿 스텝
  const oppT = isMe ? (sh.state === 'toAI' && ai.willHit ? ai.hitAt : null) : (sh.state === 'toMe' && !sh.frozen ? sh.idealT : null);
  const sp = oppT !== null && u === null ? (gameT - oppT + 0.18) / 0.24 : -1;
  const split = sp > 0 && sp < 1 ? Math.sin(Math.PI * sp) : 0;
  // 상대가 서브하려고 기다리는 동안은 리시브 자세
  const stance = u === null && ((isMe && sh.state === 'serveAI') || (!isMe && sh.state === 'serveMe')) ? 'receive' : u !== null && kind === 'serve' ? 'serve' : null;
  return { x: o.x, z: o.z, facing, t: gameT, swing: u === null ? null : { u, kind, hit }, jump, dive, split, stance };
}

// 셔틀콕: models.js의 실제 모양 깃털 셔틀(로컬 +z = 코르크) — 중계 화면에서 잘 보이게 1.5배
const shMesh = equip ? equip.makeShuttle() : makeShuttle(); shMesh.scale.setScalar(1.5); scene.add(shMesh);   // 블렌더 셔틀콕(실제 크기) ×1.5
const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.12, 20), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.5 }));
shadow.rotation.x = -Math.PI / 2; scene.add(shadow);
const TRAIL_N = 40;
const trailGeo = new THREE.BufferGeometry();
const trailPos = new THREE.BufferAttribute(new Float32Array(TRAIL_N * 3), 3);
trailPos.setUsage(THREE.DynamicDrawUsage);
trailGeo.setAttribute('position', trailPos);
const trail = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.35 }));
trail.frustumCulled = false; scene.add(trail);
// 수집 모드: 노려야 할 지점(상대 코트 바닥의 원)
const targetMesh = new THREE.Group();
{
  const m = new THREE.MeshBasicMaterial({ color: '#ff9f1c', transparent: true, opacity: 0.9, side: THREE.DoubleSide });
  const r1 = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.6, 40), m); r1.rotation.x = -Math.PI / 2; targetMesh.add(r1);
  const r2 = new THREE.Mesh(new THREE.CircleGeometry(0.12, 20), m); r2.rotation.x = -Math.PI / 2; targetMesh.add(r2);
  targetMesh.position.y = 0.02; targetMesh.visible = false; scene.add(targetMesh);
}
const promptEl = document.getElementById('prompt');
function renderPrompt() {
  if (!COLLECT || !promptEl) return;
  const on = prompt && prompt.shownAt && (sh.state === 'serveMe' || sh.state === 'toMe' || sh.state === 'landing');
  targetMesh.visible = !!on;
  promptEl.style.opacity = on ? 1 : 0;
  if (!on) return;
  targetMesh.position.x = prompt.target.x; targetMesh.position.z = prompt.target.z;
  targetMesh.scale.setScalar(1 + 0.08 * Math.sin(gameT * 6));
  const txt = freezeOn ? `${TECH[prompt.tech].name} · ${LABEL_SIDE[prompt.side]}` : 'target-only';
  if (promptEl.dataset.t !== txt) {
    promptEl.dataset.t = txt;
    promptEl.innerHTML = !freezeOn ? `<b>원을 노리세요</b><div style="font-size:15px;font-weight:400;color:#e9ecef">기술은 자유 — 폰이 판정한 기술로 날아가요</div>` : `<b>${TECH[prompt.tech].name}</b> · <span style="color:${prompt.side === 'fore' ? '#7dd3ff' : '#ffd166'}">${LABEL_SIDE[prompt.side]}</span><div style="font-size:16px;font-weight:400;color:#e9ecef">${GUIDE[prompt.tech]}</div><div style="font-size:13px;font-weight:400;color:#c3cad5">주황 원을 노려서 치세요</div>`;
  }
}
const ringMat = new THREE.MeshBasicMaterial({ color: '#7dff9a', transparent: true, opacity: 0.85, side: THREE.DoubleSide });
const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 40), ringMat); scene.add(ring);

const camPos = new THREE.Vector3(-2.6, 3.3, 0.55), camLook = new THREE.Vector3(9.5, 0.6, 0.3);
// 중계 카메라: 실제 경기 중계 화면에서 코트 선 위치로 맞춘 값 (베이스라인 뒤 약 26m, 높이 7.4m, 망원)
// 카메라 모드: 중계(전체) → 중계 확대(공을 따라 망원 줌) → 1인칭(내 눈높이) → 선수 뒤
const CAM_MODES = ['tv', 'zoom', 'fp', 'behind'];
const CAM_NAME = { tv: '중계 화면', zoom: '중계 확대', fp: '1인칭', behind: '선수 뒤' };
let camMode = CAM_MODES.includes(localStorage.getItem('pbCam')) ? localStorage.getItem('pbCam') : 'tv';
const zoomLook = new THREE.Vector3(6.7, 0.9, 0);
function applyCamMode() {
  meAth.setOpacity(camMode === 'tv' || camMode === 'zoom' ? 1 : 0.55);
  for (const m of meAth.parts) m.visible = camMode !== 'fp';   // 1인칭: 내 몸은 숨기고 라켓만
  const help = document.getElementById('camMode'); if (help) help.textContent = CAM_NAME[camMode];
}
applyCamMode();
addEventListener('keydown', e => {
  if ((e.key === 'c' || e.key === 'C') && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) {
    camMode = CAM_MODES[(CAM_MODES.indexOf(camMode) + 1) % CAM_MODES.length]; localStorage.setItem('pbCam', camMode); applyCamMode(); showToast(`카메라 · ${CAM_NAME[camMode]}`, '#e9ecef');
  }
});
const tmpV = new THREE.Vector3();

function render(dt, draw = true) {
  meAth.update(dt, athleteInput(me, true));
  aiAth.update(dt, athleteInput(ai, false));
  arena.update(dt);

  shMesh.position.set(sh.x, Math.max(sh.y, 0.03), sh.z);
  if (sh.vx || sh.vy || sh.vz) shMesh.lookAt(tmpV.set(sh.x + sh.vx, sh.y + sh.vy, sh.z + sh.vz));
  else shMesh.lookAt(tmpV.set(sh.x, sh.y + 1, sh.z));
  shadow.position.set(sh.x, 0.01, sh.z);
  const sc = clamp(1 - sh.y * 0.08, 0.5, 1); shadow.scale.set(sc, sc, 1);
  sh.trail.forEach((v, i) => trailPos.setXYZ(i, v.x, v.y, v.z));
  trailPos.needsUpdate = true; trailGeo.setDrawRange(0, sh.trail.length);
  trail.visible = sh.trail.length > 1;

  renderPrompt();
  ring.visible = false;
  if (sh.state === 'toMe' && sh.idealT !== null) {
    const left = sh.idealT - gameT;
    if (sh.frozen) {
      ring.visible = true;
      ring.position.copy(shMesh.position); ring.quaternion.copy(camera.quaternion);
      const r = 0.2 + 0.04 * Math.sin(gameT * 8); ring.scale.set(r, r, r);
      ringMat.color.set('#7dff9a'); ringMat.opacity = 0.9;
    } else if (left < 0.6 && left > -LATE_WIN) {
      ring.visible = true;
      ring.position.copy(shMesh.position); ring.quaternion.copy(camera.quaternion);
      const r = 0.15 + Math.max(0, left) * 1.0; ring.scale.set(r, r, r);
      ringMat.color.set(left <= EARLY_WIN ? '#7dff9a' : '#ffffff'); ringMat.opacity = left <= EARLY_WIN ? 0.9 : 0.4;
    }
  }

  // 카메라: 내 캐릭터 뒤 위쪽에서 네트 너머를 봄 (부드럽게 따라감)
  const k = 1 - Math.exp(-dt * 4);
  const setFov = v => { if (Math.abs(camera.fov - v) > 0.01) { camera.fov = v; camera.updateProjectionMatrix(); } };
  if (camMode === 'tv') {
    // 가로 화각을 고정해서 창 비율이 달라도 코트 폭이 다 보이게
    setFov(2 * Math.atan(0.183 / Math.min(camera.aspect, 1.786)) * 180 / Math.PI);
    camPos.set(-25.7, 7.4, 0); camLook.set(8.0, 0.77, 0);
  } else if (camMode === 'zoom') {
    // 같은 중계 위치에서 망원으로 당겨 공·선수 쪽을 따라감 (작은 화면용)
    setFov(2 * Math.atan(0.112 / Math.min(camera.aspect, 1.786)) * 180 / Math.PI);
    const live = sh.state === 'fly' || /serve/.test(sh.state);
    const fx = live ? sh.x * 0.6 + (me.x + ai.x) * 0.2 : (me.x + ai.x) / 2;
    const fz = live ? sh.z * 0.5 + (me.z + ai.z) * 0.25 : (me.z + ai.z) / 2;
    zoomLook.lerp(tmpV.set(clamp(fx, 2.6, 10.6), 0.9, clamp(fz * 0.7, -1.6, 1.6)), 1 - Math.exp(-dt * 2.2));
    camPos.set(-25.7, 7.4, zoomLook.z * 0.3); camLook.copy(zoomLook);
  } else if (camMode === 'fp') {
    // 1인칭: 내 선수 눈높이에서 상대 코트를 보고, 셔틀이 날아오면 시선이 따라감
    setFov(72);
    camPos.lerp(tmpV.set(me.x - 0.25, 1.62, me.z), 1 - Math.exp(-dt * 10));
    const live = sh.state === 'fly';
    const lx = live ? Math.max(sh.x, me.x + 2.5) : 11, ly = live ? clamp(sh.y, 0.6, 3.5) * 0.6 + 0.6 : 1.1, lz = live ? sh.z * 0.7 : ai.z * 0.4;
    camLook.lerp(tmpV.set(lx, ly, lz), 1 - Math.exp(-dt * 5));
  } else {
    setFov(60);
    // 캐릭터를 화면 왼쪽 아래로 비켜서, 라켓 쪽(오른쪽) 타점과 상대 코트가 잘 보이게
    camPos.lerp(tmpV.set(me.x - 4.6, 3.3, me.z * 0.7 + 0.55), k);
    camLook.lerp(tmpV.set(me.x + 7.5, 0.6, me.z * 0.3 + 0.3), k);
  }
  camera.position.copy(camPos); camera.lookAt(camLook);
  if (draw) renderer.render(scene, camera);
}

// ---------- 연결 (PeerJS / WebRTC DataChannel) ----------
const pairEl = document.getElementById('pair');
const pairStatus = document.getElementById('pairStatus');
const hud = document.getElementById('hud');
let conn = null;
const net = { rtts: [], offset: null, bestRtt: Infinity, swingDelays: [], hz: null, ice: '-' };

function randId() { return 'pb-' + Math.random().toString(36).slice(2, 8); }
{ // 스윙 데이터 기록 페이지 QR (작게)
  const q = qrcode(0, 'M'); q.addData(new URL('record.html', location.href).toString()); q.make();
  const el = document.getElementById('qrRec'); if (el) el.innerHTML = q.createSvgTag({ cellSize: 3, margin: 1, scalable: true });
}
let hostId = sessionStorage.getItem('pbHostId') || randId();
let peer, everOpen = false, lastRecv = 0, overlayTimer = null;
// 끊김 원인 확인용: 최근 연결 이벤트 (HUD에 표시)
const netLog = [];
function nlog(t) { netLog.push(`${new Date().toTimeString().slice(0, 8)} ${t}`); if (netLog.length > 4) netLog.shift(); }

function startPeer() {
  peer = new Peer(hostId, { debug: 1 });
  peer.on('open', id => {
    everOpen = true; nlog('중계 서버 접속');
    sessionStorage.setItem('pbHostId', id);
    const url = new URL('phone.html', location.href); url.hash = id;
    const qr = qrcode(0, 'M'); qr.addData(url.toString()); qr.make();
    document.getElementById('qr').innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
    document.getElementById('pairUrl').textContent = url.toString();
    pairStatus.textContent = '폰 연결 기다리는 중…';
  });
  peer.on('connection', c => {
    if (conn && conn !== c) { nlog('새 연결이 와서 이전 연결 닫음'); try { conn.close(); } catch (e) {} }
    conn = c;
    c.on('open', () => {
      nlog('폰 연결됨'); lastRecv = performance.now(); clearTimeout(overlayTimer);
      pairEl.classList.add('hidden');
      net.rtts = []; net.offset = null; net.bestRtt = Infinity;
      send({ t: 'config', game: 'badminton', raw: COLLECT });   // 수집 모드면 폰이 센서 원본을 실시간으로 보냄
      setTimeout(readIceType, 1500);
    });
    c.on('data', d => { lastRecv = performance.now(); onData(d); });
    c.on('close', () => {
      if (conn !== c) return;
      conn = null; nlog('폰 연결 닫힘');
      // 폰이 몇 초 안에 스스로 다시 붙는 경우가 많아서, 바로 QR 화면을 띄우지 않고 6초 기다림
      showToast('폰 연결 끊김 — 다시 연결 중…', '#ff9a5a');
      clearTimeout(overlayTimer);
      overlayTimer = setTimeout(() => { if (!conn) { pairEl.classList.remove('hidden'); pairStatus.textContent = '연결 끊김 — 폰 화면을 켜거나 QR로 다시 접속하세요'; } }, 6000);
    });
    c.on('error', e => { nlog('연결 오류: ' + (e && e.type || e)); console.warn('conn error', e); });
  });
  // 중계 서버와의 연결만 끊긴 것: 게임 연결(폰↔노트북)은 그대로 살아 있음. 같은 ID로 다시 접속
  peer.on('disconnected', () => { nlog('중계 서버 끊김(게임 연결은 유지)'); setTimeout(() => { try { if (!peer.destroyed && peer.disconnected) peer.reconnect(); } catch (e) {} }, 1000); });
  peer.on('error', err => {
    console.warn('peer error', err.type, err); nlog('오류: ' + err.type);
    if (err.type === 'unavailable-id') {
      // 예전: 바로 새 ID로 바꾸면서 폰 연결까지 끊었음. 이미 쓰던 ID면 서버가 정리할 때까지 기다렸다 다시 시도
      if (everOpen) { setTimeout(() => { try { if (peer.disconnected && !peer.destroyed) peer.reconnect(); } catch (e) {} }, 3000); return; }
      hostId = randId(); peer.destroy(); startPeer();
    } else if (!conn) pairStatus.textContent = '연결 오류: ' + err.type;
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
    if (COLLECT) rec.sync.push([now, rtt, Math.round(m.b - (m.a + rtt / 2))]);   // [노트북 ms, 왕복, 폰시계−노트북시계]
  } else if (m.t === 'raw') {
    if (COLLECT) { for (const r of m.m || []) rec.motion.push(r); for (const r of m.o || []) rec.orient.push(r); for (const r of m.oa || []) rec.orientAbs.push(r); }
  } else if (m.t === 'info') {
    if (COLLECT) { rec.phone = m; updateCollectPanel(); }
  } else if (m.t === 'swing') {
    const h = LAT[m.h] !== undefined ? m.h : 'center';
    let delay = null;
    if (net.offset !== null) { delay = now - (m.ts - net.offset); net.swingDelays.push(delay); if (net.swingDelays.length > 20) net.swingDelays.shift(); }
    // 되돌릴 시간: 시계 보정이 있으면 실제 측정값, 없으면 폰 대기 + 왕복/2
    const agoMs = delay !== null && delay > 0 && delay < 1500 ? delay : (m.lagMs || 0) + (net.rtts.length ? med(net.rtts) / 2 : 0);
    const result = onSwing(m.s, m.d, h, agoMs / 1000, m);
    lastSwing = { s: m.s, d: m.d, h, peak: m.peak, vz: m.vz, yaw: m.yaw, detect: m.detect, delay, ago: Math.round(agoMs), result };
    send({ t: 'result', r: result, tech: result === 'hit' ? lastTech : null });   // 폰이 기술별로 진동·소리 세기를 다르게
  }
}

// 키보드 테스트: ←/→ 누른 채로 ↑/↓
const held = new Set();
addEventListener('keyup', e => held.delete(e.key));
addEventListener('keydown', e => {
  held.add(e.key);
  if (e.key === '1') kbStrength = 'weak';
  if (e.key === '2') kbStrength = 'mid';
  if (e.key === '3') kbStrength = 'strong';
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    const d = e.key === 'ArrowUp' ? 'up' : 'down';
    const h = held.has('ArrowLeft') ? 'left' : held.has('ArrowRight') ? 'right' : 'center';
    const result = onSwing(kbStrength, d, h, 0, { kb: true });
    lastSwing = { s: kbStrength, d, h, peak: null, result, kb: true };
  }
  if (e.key.startsWith('Arrow')) e.preventDefault();
  if (e.key === 'q' || e.key === 'Q') pairEl.classList.toggle('hidden');
  if (COLLECT && (e.key === 's' || e.key === 'S')) saveRecording();
  if (COLLECT && (e.key === 'f' || e.key === 'F')) {
    freezeOn = !freezeOn; localStorage.setItem('pbFreeze', freezeOn ? 'on' : 'off'); sh.frozen = false;
    showToast(freezeOn ? '멈춤 모드 — 기술·손 지시 + 칠 때 멈춤' : '실제 속도 — 원만 보고 치세요 (기술은 자유)', '#e9ecef');
    updateCollectPanel();
  }
  if (e.key === 'd' || e.key === 'D') {
    diffKey = DIFF_ORDER[(DIFF_ORDER.indexOf(diffKey) + 1) % DIFF_ORDER.length];
    localStorage.setItem('pbDiff', diffKey); updateScoreEl();
    showToast(`난이도 · ${DIFF[diffKey].name}`, '#e9ecef');
  }
  if (!COLLECT && (e.key === '[' || e.key === ']')) {
    setSpeed(SPD + (e.key === ']' ? 0.1 : -0.1));
    showToast(`공 속도 ×${SPD.toFixed(1)}${SPD >= 1.6 ? ' (실제 프로 경기 수준)' : ''}`, '#e9ecef');
  }
  if (e.key === 'r' || e.key === 'R') { score.me = score.ai = 0; server = 'me'; sh.state = 'dead'; sh.timer = 0.3; updateScoreEl(); }
  if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
  if (e.key === 'h' || e.key === 'H') toggleHud();
  if (e.key === '?' || e.key === '/') toggleHelp();
  if (e.key === 'Escape') toggleHelp(false);
});

// ---------- 화면 UI: 상태 정보(H), 도움말(?) ----------
// 상태 정보(연결 기록·fps·버전 등)는 기본 숨김. 켜고 끈 상태는 기억함
function toggleHud(on = hud.classList.contains('hidden')) { hud.classList.toggle('hidden', !on); localStorage.setItem('pbHud', on ? 'on' : 'off'); }   // 내용은 0.1초마다 updateHud()가 채움
toggleHud(localStorage.getItem('pbHud') === 'on');
const helpPanel = document.getElementById('helpPanel'), helpBtn = document.getElementById('helpBtn');
function toggleHelp(on = helpPanel && helpPanel.classList.contains('hidden')) {
  if (!helpPanel) return;
  helpPanel.classList.toggle('hidden', !on); if (helpBtn) helpBtn.classList.toggle('on', !!on);
}
if (helpBtn) helpBtn.addEventListener('click', e => { toggleHelp(); helpBtn.blur(); });
addEventListener('pointerdown', e => { if (helpPanel && !e.target.closest('#helpPanel, #helpBtn')) toggleHelp(false); });
const connEl = document.getElementById('conn');

const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN;
const med = a => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
function updateHud() {
  const r = net.rtts, lines = [];
  const silent = conn && conn.open ? (performance.now() - lastRecv) / 1000 : 0;
  lines.push(`연결: ${conn && conn.open ? '폰 연결됨 (' + net.ice + ')' + (silent > 2 ? ` ⚠ ${silent.toFixed(0)}초째 응답 없음` : '') : '없음'}`);
  for (const l of netLog) lines.push('  ' + l);
  lines.push(`화면 ${fps}fps · 공 속도 ×${SPD.toFixed(1)} · v20261210h`);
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
    lines.push(`마지막 스윙: ${LABEL_S[L.s]} / ${LABEL_D[L.d]} / ${LABEL_H[L.h]}${L.kb ? ' (키보드)' : ''}${L.result === 'hit' && lastTech ? ' → ' + TECH[lastTech].name : ''}`);
    if (L.peak != null) lines.push(`  세기값 ${L.peak.toFixed(1)} · 수직속도 ${(L.vz || 0).toFixed(2)}m/s · 좌우각 ${(L.yaw || 0).toFixed(0)}° · 폰 대기 ${L.detect}ms · 판정 되돌림 ${L.ago}ms`);
  }
  lines.push(`키보드 세기: ${LABEL_S[kbStrength]}`);
  // 항상 보이는 작은 연결 표시
  if (connEl) {
    const on = !!(conn && conn.open), txt = on ? (silent > 2 ? `폰 응답 없음 ${silent.toFixed(0)}초` : '폰 연결됨') : '폰 연결 안 됨';
    connEl.classList.toggle('on', on && silent <= 2);
    if (connEl.lastChild.textContent !== txt) connEl.lastChild.textContent = txt;
  }
  if (!hud.classList.contains('hidden')) hud.textContent = lines.join('\n');
}
setInterval(updateHud, 100);

// ---------- 수집 패널: 진행 상황, 저장 ----------
let savedCount = 0;
function updateCollectPanel() {
  if (!COLLECT) return;
  const el = document.getElementById('collectStats'); if (!el) return;
  const hits = rec.swings.filter(w => w.result === 'hit').length;
  const by = {};
  for (const w of rec.swings) if (w.prompt && !w.targetOnly) {
    const k = w.prompt.tech; by[k] = by[k] || { fore: 0, back: 0, ok: 0, n: 0 }; by[k][w.prompt.side]++;
    if (w.techOk != null) { by[k].n++; if (w.techOk) by[k].ok++; }
  }
  const rows = Object.keys(TECH).map(k => { const b = by[k] || {}; return `${TECH[k].name.padEnd(5, '　')} 포 ${b.fore || 0}  백 ${b.back || 0}${b.n ? `   판정 ${b.ok}/${b.n}` : ''}`; });
  // 판정 정확도 (멈춤 모드 / 실제 속도 따로)
  const acc = [];
  for (const [label, fr] of [['멈춤', true], ['실제 속도', false]]) {
    const a = rec.swings.filter(w => w.techOk != null && !!w.frozen === fr); if (!a.length) continue;
    const t = a.filter(w => w.techOk).length, sd = a.filter(w => w.sideOk != null), so = sd.filter(w => w.sideOk).length;
    acc.push(`${label}: 기술 ${t}/${a.length} (${Math.round(t / a.length * 100)}%) · 포/백 ${so}/${sd.length} (${sd.length ? Math.round(so / sd.length * 100) : 0}%)`);
  }
  const free = rec.swings.filter(w => w.targetOnly && w.predTech);
  if (free.length) {
    const c = {}; for (const w of free) c[w.predTech] = (c[w.predTech] || 0) + 1;
    acc.push(`실제 속도(목표만) ${free.length}번: ` + Object.entries(c).map(([k, n]) => `${TECH[k].name} ${n}`).join(' · '));
  }
  if (acc.length) rows.unshift('판정 정확도 — ' + acc.join(' | '));
  const mins = ((Date.now() - Date.parse(rec.startedAt)) / 60000).toFixed(1);
  el.textContent = `[${freezeOn ? '멈춤 모드: 기술·손 지시 (F → 실제 속도)' : '실제 속도: 원만 노리기 (F → 멈춤 모드)'}]\n스윙 ${rec.swings.length}번 (맞힘 ${hits}) · ${mins}분 · 센서 ${rec.motion.length}줄${rec.phone ? '' : ' · 폰 정보 없음'}\n` + rows.join('\n');
}
if (COLLECT) {
  setInterval(updateCollectPanel, 1000);
  const hand = document.getElementById('hand'), note = document.getElementById('note');
  const focusSel = document.getElementById('focus');
  if (focusSel) { focusSel.value = focusKey; focusSel.addEventListener('change', () => { focusKey = focusSel.value; localStorage.setItem('pbFocus', focusKey); rec.focusLog.push([Date.now(), focusKey]); }); }
  hand.value = localStorage.getItem('pbHand') || 'right'; note.value = localStorage.getItem('pbNote') || '';
  hand.addEventListener('change', () => localStorage.setItem('pbHand', hand.value));
  note.addEventListener('input', () => localStorage.setItem('pbNote', note.value));
  document.getElementById('saveBtn').addEventListener('click', saveRecording);
  addEventListener('beforeunload', e => { if (rec.swings.length > savedCount) { e.preventDefault(); e.returnValue = ''; } });
}
function saveRecording() {
  rec.hand = document.getElementById('hand').value; rec.note = document.getElementById('note').value;
  rec.savedAt = new Date().toISOString(); rec.diffNote = 'collect';
  const d = new Date(), pad = n => String(n).padStart(2, '0');
  const name = `play-data-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`;
  const blob = new Blob([JSON.stringify(rec)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  savedCount = rec.swings.length;
  showToast(`저장: ${name}`, '#7dd3ff');
}

window.__pb = { startDive, net, sh, me, ai, score, onSwing, rec, TECH, predictLand, solveShot, get prompt() { return prompt; }, saveRecording, dbg: { renderer, camera, scene }, get gameT() { return gameT; }, get conn() { return conn; } };

let last = performance.now(), fps = 0, fpsAcc = 0, fpsN = 0;
// ?record: 영상 녹화용 — 실시간 대신 __pb.tick(dt)로 정해진 간격만큼씩 진행
const RECORD = new URLSearchParams(location.search).has('record');
{
  const sl = document.getElementById('spd');
  if (sl) { sl.min = SPD_MIN; sl.max = SPD_MAX; sl.step = 0.1; sl.addEventListener('input', () => setSpeed(+sl.value)); sl.addEventListener('keydown', e => e.stopPropagation()); }
  setSpeed(SPD);
}
window.__pb.tick = (dt, n = 1, draw = true) => { for (let i = 0; i < n; i++) update(dt); render(dt * n, draw); };   // draw=false: 상태만 진행(GPU 그리기 생략)
function frame(t) {
  if (RECORD) return;
  const dt = clamp((t - last) / 1000, 0, 0.1); last = t; fpsAcc += dt; fpsN++; if (fpsAcc > 1) { fps = Math.round(fpsN / fpsAcc); fpsAcc = fpsN = 0; }   // 첫 프레임엔 음수가 나올 수 있음
  update(dt); render(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
