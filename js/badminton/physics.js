// 셔틀콕 물리 + 칠 공 궤적 계산 + 선수 이동 계획 (게임 상태와 무관한 계산만)
import { G, DRAG, COURT, HALF_W, NET_X, NET_H, clamp } from './config.js?v=20261212g5d';

// 공 속도 배율(게임 슬라이더): game3d.js가 바꿈
const phys = { spd: 1.3 };
function step(b, dt) {
  dt *= phys.spd;
  const v = Math.hypot(b.vx, b.vy, b.vz);
  b.vx += -DRAG * v * b.vx * dt;
  b.vy += (-G - DRAG * v * b.vy) * dt;
  b.vz += -DRAG * v * b.vz * dt;
  b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
}
const SGL_W = 2.59;   // 단식 옆 안쪽 선 (game3d.js와 같음)
const hitsNet = (px, b) => (px - NET_X) * (b.x - NET_X) <= 0 && b.y < NET_H && Math.abs(b.z) <= HALF_W + 0.3;
const copy = b => ({ x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz });

function predictLand(b0) {
  const b = copy(b0);
  let crossY = Infinity, top = b.y;   // 네트 지날 때 높이, 가장 높은 곳
  for (let i = 0, t = 0; i < 2400; i++) {
    const px = b.x; step(b, 1 / 240); t += 1 / 240; top = Math.max(top, b.y);
    if ((px - NET_X) * (b.x - NET_X) <= 0) crossY = Math.min(crossY, b.y);
    if (hitsNet(px, b)) return { x: NET_X, z: b.z, t, net: true, crossY, top };
    if (b.y <= 0) return { x: b.x, z: b.z, t, crossY, top };
  }
  return { x: b.x, z: b.z, t: 10, crossY, top };
}

// from에서 target(x,z)에 떨어지도록, 각도 ang(도)로 칠 때의 속도
// v(m/s)를 주면 그 첫 속도로 고정하고 각도를 찾음(스매시·드라이브·푸시처럼 빠른 공: 영상에서 잰 첫 속도). 이때 ang은 각도 위쪽 한계
function solveShot(from, target, ang, clear = 0.15, v = 0) {
  if (from.y < NET_H && ang < 0) ang = 0;   // 네트보다 낮은 데서 아래로 치면 절대 못 넘음 (0.3m에서 드롭(−6°) → 내 코트에 떨어지는 공을 답으로 냈음)
  const dx = target.x - from.x, dz = target.z - from.z;
  let d = Math.hypot(dx, dz) || 1;
  const hx = dx / d, hz = dz / d;
  const mkA = (sp, deg) => { const a = deg * Math.PI / 180; return { x: from.x, y: from.y, z: from.z, vx: sp * Math.cos(a) * hx, vy: sp * Math.sin(a), vz: sp * Math.cos(a) * hz }; };
  const along = p => (p.x - from.x) * hx + (p.z - from.z) * hz;
  if (v > 0) {
    for (let tries = 0; tries < 12; tries++) {
      const dist = deg => { const p = predictLand(mkA(v, deg)); return p.net ? -1 : along(p); };
      let lo = -35, hi = Math.max(ang, -30);
      if (dist(hi) < d && !predictLand(mkA(v, hi)).net) { v *= 1.12; continue; }   // 이 속도로는 못 미침
      for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (dist(m) < d) lo = m; else hi = m; }
      const s = mkA(v, hi), p = predictLand(s);
      if (!p.net && p.crossY >= NET_H + clear && Math.abs(along(p) - d) < 0.4) return s;
      v *= 0.88;   // 네트에 걸리거나 너무 멀리 감 → 조금 느리게, 조금 더 띄워서
    }
  }
  const ang0 = ang; let ok = null;
  for (let tries = 0; tries < 16; tries++) {
    const mk = sp => mkA(sp, ang);
    const dist = sp => { const p = predictLand(mk(sp)); return p.net ? -1 : along(p); };
    let lo = 2, hi = 70;
    for (let i = 0; i < 26; i++) { const m = (lo + hi) / 2; if (dist(m) < d) lo = m; else hi = m; }
    const s = mk(hi), p = predictLand(s);
    if (!p.net && p.crossY >= NET_H + clear) {   // 프레임 간격 오차로 걸리지 않게 여유(기본 15cm)
      // 영상: 가장 높은 리프트·클리어도 꼭대기 ≈4.5m. 네트 바로 앞 낮은 공이라 너무 높이 떠야 하면 조금 짧게 보냄
      if (p.top <= 5.2) return s;
      if (!ok || p.top < predictLand(ok).top) ok = s;
      if (d < 3) break;   // 짧게 해도 너무 높음 → 아래에서 낮게 넘기는 공 찾기
      d -= 0.7; ang = ang0; continue;
    }
    if (ang >= 84) break;
    ang = Math.min(84, ang + 6);
  }
  if (ok && predictLand(ok).top <= 5.2) return ok;
  // 네트 바로 앞 낮은 공(네트 높이 아래에서 0.2m 앞 등): 각도만 올리면 꼭대기 9~10m까지 떴음.
  //   네트 여유를 조금 줄이고 (각도, 속도) 중 꼭대기 4.5m 이하로 넘어가는 공을 찾아 목표와 가장 가까운 곳으로. 없으면 가장 낮게 뜨는 공
  const clr2 = Math.min(clear, 0.05), sideX = from.x < NET_X ? 1 : -1;
  let best = null, bestS = Infinity;
  for (let a = 20; a <= 88; a += 2) for (let sp = 3; sp <= 30; sp += 0.5) {
    const s = mkA(sp, a), p = predictLand(s);
    if (p.net || !(p.crossY >= NET_H + clr2)) continue;
    const inX = sideX > 0 ? p.x > NET_X + 0.3 && p.x < COURT - 0.2 : p.x < NET_X - 0.3 && p.x > 0.2;
    if (!inX || Math.abs(p.z) > SGL_W - 0.2) continue;
    const sc = Math.abs(along(p) - d) + 3 * Math.max(0, p.top - 4.5);
    if (sc < bestS) { bestS = sc; best = s; }
  }
  return best || ok || { ...from, vx: 8 * hx, vy: 8, vz: 8 * hz };
}

// 칠 지점: 자기 코트 안, 칠 수 있는 높이의 궤적 점 중 제시간에 도착 가능한 가장 이른 점
function planIntercept(b0, side, who, speed, react, band = null, backhand = false) {
  if (typeof speed === 'object') return planMove(b0, side, who, speed, band, backhand);   // 이동 모델(MOVE) — 수집 모드는 아래 예전 방식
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
    const mine = side === 'me' ? b.x <= 6.58 : b.x >= 6.82;
    if (!mine || b.y > yHi || b.y < yLo || Math.abs(b.z) > HALF_W + 1.0) continue;
    const sx = clamp(b.x + offX, lo, hi), sz = clamp(b.z + offZ, -4.2, 4.2);
    const pt = { t, x: b.x, y: b.y, z: b.z, sx, sz };
    if (react + Math.hypot(sx - who.x, sz - who.z) / speed <= t && Math.abs(sx - (b.x + offX)) < 0.5) return { ...pt, reachable: true };
    lastPt = pt;
  }
  return lastPt ? { ...lastPt, reachable: false } : null;
}

// ---- 이동 모델 (MOVE) ----
// 방향별 최고 속도: 앞(네트 쪽)·뒤·옆을 방향 코사인²로 섞음 (f: 내 쪽 +1, AI 쪽 -1)
function vmaxDir(P, f, ux, uz) { const c2 = ux * ux; return ((ux * f >= 0 ? P.vF : P.vB) * c2 + P.vS * (1 - c2)) * moveK(); }
const accK = () => moveK() * moveK();
// L만큼 가서 멈추는 시간(가속 → 최고 속도 → 감속). 지금 반대 방향으로 달리는 중이면 멈추는 시간을 더함
function travelTime(P, f, who, dx, dz) {
  const L = Math.hypot(dx, dz); if (L < 1e-3) return 0;
  const ux = dx / L, uz = dz / L, vmax = vmaxDir(P, f, ux, uz);
  const a = P.acc * accK(), d = P.dec * accK(), k = 1 / (2 * a) + 1 / (2 * d);
  const back = Math.max(0, -((who.vx || 0) * ux + (who.vz || 0) * uz)) / d;
  if (L <= vmax * vmax * k) { const vp = Math.sqrt(L / k); return back + vp / a + vp / d; }
  return back + vmax / a + vmax / d + (L - vmax * vmax * k) / vmax;
}
// 칠 지점과 몸이 설 자리: 편한 자리(타점 0.75m 뒤·옆)에 제때 못 가면 팔·런지를 뻗어(reach) 더 멀리서 침.
// 네트 앞 낮은 공은 프로처럼 늘 런지 거리(lunge)에서 침. 런지로도 안 되면 다이빙으로 닿는 점(dive)을 같이 돌려줌
const RISE_Y = 2.2, RISE_T = 0.6, RISE_D = 2.6;
const HIGH_Y = 1.5, MID_Y = 1.1, LEAP_Y = 1.75, LEAP_D = 0.6;   // 머리 위 공은 몸이 셔틀보다 뒤(셔틀→몸 방향의 네트 쪽 성분 ≤ -0.45), 어깨~가슴 높이는 셔틀과 거의 같은 선이거나 뒤(≤ -0.1)
function planMove(b0, side, who, P, band = null, backhand = false) {
  const b = copy(b0), f = side === 'me' ? 1 : -1;
  const offX = -0.6 * f, offZ = -0.45 * f * (backhand ? -0.9 : 1);
  // yHi: 점프해서 치는 높이까지(어려움 AI 2.85m — 영상 점프 스매시 타점, 리프트를 0.65초 만에 받아침. 이전 2.5m면 1.2초)
  const yLo = band ? band[0] : 0.3, yHi = band ? band[1] : (P.yHi || 2.5);
  const [lo, hi] = side === 'me' ? [-1.3, 5.9] : [7.5, 14.7];
  // 스매시(빠르게 내리꽂히는 공)는 앞으로 마중 나가지 않고 제자리에서 받음 (영상: 수비 위치 네트에서 3.4~4.6m, 이전 게임 2.5~3.5m)
  const smash = Math.hypot(b0.vx, b0.vy, b0.vz) > 45 && b0.vy < 0;
  let t = 0, lastPt = null, dive = null, best = null, tFirst = null;
  for (let i = 0; i < 2400; i++) {
    const px = b.x; step(b, 1 / 240); t += 1 / 240;
    if (hitsNet(px, b)) return null;
    if (b.y <= 0.3) break;
    if (best && t > tFirst + (best.fb ? 0.35 : 0.15)) break;   // 가장 이른 점에서 0.15초 안이면 덜 뻗고 치는 점을 고름(셔틀 앞에 서야 하는 높은 공은 0.35초까지 셔틀 뒤 자리를 찾음)
    const mine = side === 'me' ? b.x <= 6.58 : b.x >= 6.82;
    if (!mine || b.y > yHi || b.y < yLo || Math.abs(b.z) > HALF_W + 1.0) continue;
    if (smash && (b.x - who.x) * f > 0.7) continue;
    if (P.tMin && t < P.tMin) continue;   // 다이빙 뒤 일어나는 중: 그 전 타점은 못 침
    // 아직 올라가는 높은 공(리프트·클리어 초반)은 머리 위에서 못 끊음 (12-12 사용자 "내 리프트를 네트 앞에서 푸시로 막는 건 각도상 말이 안 돼"):
    //   실전 기록 어려움 — 내 리프트 536개 중 38개를 AI가 네트 2.5m 안에서 2.6~2.8m 높이로 끊음(16개 킬). 영상 두 개: 리프트는 모두 미드~뒤 코트 머리 위에서 받음(0.65~1.5초 뒤)
    //   → 셔틀이 올라가는 중이고 RISE_Y보다 높으면, 친 뒤 RISE_T초 안이거나 네트에서 RISE_D 안에선 칠 수 없음(뛰어올라 끊을 준비 시간·각도)
    if (b.vy > 0.3 && b.y > RISE_Y && (t < RISE_T || Math.abs(b.x - NET_X) < RISE_D)) continue;
    // 12-15 rc 사용자 "내 리프트를 네트 앞에서 끊는 건 완전히 없애": 상대 리프트·클리어(P.lb: 네트에서 떨어진 최소 거리)는
    //   셔틀이 내려오는 중이고 네트에서 lb 넘게 떨어진 곳에서만 침 (올라가는 중·앞쪽에선 못 끊음)
    if (P.lb != null && (b.vy > 0 || Math.abs(b.x - NET_X) < P.lb || (P.lbY != null && b.y > P.lbY))) continue;   // lbY: 짧게 떨어지는 리프트는 머리 아래로 내려온 뒤에만
    const pt = { t, x: b.x, y: b.y, z: b.z };
    const tAv = Math.max(0, t - P.react), R = P.reach[b.y < 1.1 ? 0 : b.y < 1.9 ? 1 : 2];
    const lowNet = b.y < 1.1 && Math.abs(b.x - NET_X) < 1.6;
    let gx = who.x - b.x, gz = who.z - b.z; const gl = Math.hypot(gx, gz) || 1; gx /= gl; gz /= gl;
    const comfort = { x: clamp(b.x + offX, lo, hi), z: clamp(b.z + offZ, -4.2, 4.2) };
    const at = r => gl <= r ? (gl < 0.7 ? comfort : { x: who.x, z: who.z }) : { x: clamp(b.x + gx * r, lo, hi), z: b.z + gz * r };
    const cands = lowNet ? [] : [comfort];
    // 머리 위 높은 공: 셔틀 뒤로 들어가 몸 앞·라켓 쪽에서 침(실제 선수). 몸이 셔틀보다 네트 쪽에 서는 자리는 뒤로 미룸(시간이 없을 때만)
    const high = !smash && b.y >= MID_Y && !lowNet, BN = b.y >= HIGH_Y ? -0.45 : -0.1;
    let nH = 0;
    let hx = gx, hz = gz, hOk = true;
    if (high && gx * f > BN) {
      const sz = Math.abs(gz) > 0.05 ? Math.sign(gz) : -f * (backhand ? -1 : 1);
      hx = BN * f; hz = sz * Math.sqrt(1 - BN * BN); hOk = false;
    }
    const atH = r => { const d = Math.min(r, Math.max(gl, 0.7)); return { x: clamp(b.x + hx * d, lo, hi), z: b.z + hz * d }; };
    // 뛰어 물러나며 치기(가위차기): 머리 위(≥LEAP_Y) 공에 셔틀 뒤 자리까지 걸어서는 못 가면 LEAP_D 앞까지만 달려가고 나머지는 점프로 뒤로 물러나며 침
    //   (m1: 머리 위 공 661개 중 36개를 셔틀보다 0.1~1.1m 앞에 선 채 몸만 돌려 침). leap: 점프로 갈 자리
    const leapOk = high && !hOk && b.y >= LEAP_Y;
    const toLeap = B => { const lx = who.x - B.x, lz = who.z - B.z, ll = Math.hypot(lx, lz), k = ll > 1e-6 ? Math.min(LEAP_D, ll) / ll : 0; return { x: B.x + lx * k, z: B.z + lz * k, leap: B }; };
    if (high && !hOk) for (let r = 0.75; r < R + 0.07; r += 0.15) { cands.push(atH(Math.min(r, R))); nH = cands.length; }
    if (leapOk) for (let r = 0.75; r < R + 0.07; r += 0.15) { cands.push(toLeap(atH(Math.min(r, R)))); nH = cands.length; }
    const fbFrom = high && !hOk ? nH : Infinity;   // 이 번호부터는 셔틀 앞에 서는 자리(시간 없을 때만)
    for (let r = lowNet ? Math.min(P.lunge, R) : 0.9; r < R + 0.07; r += 0.15) cands.push(at(Math.min(r, R)));
    for (let ci = 0; ci < cands.length && (!best || ci < best.ci); ci++) {
      const B = cands[ci];
      const fb = ci >= fbFrom;
      if (travelTime(P, f, who, B.x - who.x, B.z - who.z) <= tAv + P.carry) {
        const reach = Math.hypot((B.leap || B).x - b.x, (B.leap || B).z - b.z);
        best = { ...pt, sx: B.x, sz: B.z, reachable: true, reach, ci, fb, late: ci > 0 && reach > R - 0.1 };   // late: 끝까지 뻗어야 닿음
        if (B.leap) best.leap = { x: B.leap.x, z: B.leap.z };
        else if (fb && leapOk) { const L = toLeap(atH(0.75)), lx = L.leap.x - B.x, lz = L.leap.z - B.z, ll = Math.hypot(lx, lz), k = ll > LEAP_D ? LEAP_D / ll : 1; best.leap = { x: B.x + lx * k, z: B.z + lz * k }; }   // 그래도 셔틀 앞: 점프로 갈 수 있는 만큼 뒤로
        if (tFirst === null) tFirst = t;
        break;
      }
    }
    if (best && best.ci === 0) break;
    if (best) continue;
    if (!dive) { const B = at(R + 1.2); if (travelTime(P, f, who, B.x - who.x, B.z - who.z) <= tAv + P.carry) dive = { ...pt, sx: B.x, sz: B.z }; }
    lastPt = { ...pt, sx: comfort.x, sz: comfort.z };
  }
  if (best) return best;
  return lastPt ? { ...lastPt, reachable: false, dive } : null;
}
const moveK = () => 0.5 + 0.5 * phys.spd;   // 공이 빨라진 만큼 선수도 빠르게

// 리프트: 정해진 각도(TECH.lift.ang)로 치면 타점이 높고 멀수록(미드 코트 허리 높이) 꼭대기가 2.8~3.3m로 납작해져 상대가 네트 근처에서 끊기 쉬웠음.
//   영상 리프트 꼭대기 3.3~4.3m → 꼭대기가 LIFT_TOP 이상이 될 때까지 각도를 올림(같은 목표 지점)
const LIFT_TOP = 3.5, LIFT_MIN_D = 3.8, LIFT_TOP_MAX = 8.5;
function liftShot(from, target, ang, clear = 0.15) {
  let s = solveShot(from, target, ang, clear);
  for (let a = ang + 6; a <= 62 && predictLand(s).top < LIFT_TOP; a += 6) { const q = solveShot(from, target, a, clear), p = predictLand(q); if (!p.net && p.top <= 5.2) s = q; }
  // 12-15 rc: 네트에 바짝 붙어 낮게 친 리프트는 꼭대기 5.2m 안으로는 깊이 못 가 상대 앞쪽(네트 3m 안)에 떨어졌고, 상대가 그걸 앞에서 내리꽂았음
  //   → 상대 코트 하프 라인 너머(네트에서 LIFT_MIN_D)까지는 가게 더 높이 띄움(꼭대기 LIFT_TOP_MAX까지, 가장 낮게 뜨는 공)
  const sx = target.x > NET_X ? 1 : -1, p0 = predictLand(s);
  if (!p0.net && (p0.x - NET_X) * sx >= LIFT_MIN_D) return s;
  const dx = target.x - from.x, dz = target.z - from.z, d = Math.hypot(dx, dz) || 1, hx = dx / d, hz = dz / d;
  let best = null, bt = Infinity;
  for (let a = 40; a <= 80; a += 2) for (let sp = 8; sp <= 36; sp += 0.5) {
    const r = a * Math.PI / 180, q = { x: from.x, y: from.y, z: from.z, vx: sp * Math.cos(r) * hx, vy: sp * Math.sin(r), vz: sp * Math.cos(r) * hz }, p = predictLand(q);
    if (p.net || !(p.crossY >= NET_H + 0.1) || (p.x - NET_X) * sx < LIFT_MIN_D || (p.x - NET_X) * sx > COURT / 2 - 0.3 || Math.abs(p.z) > SGL_W - 0.2 || p.top > LIFT_TOP_MAX) continue;
    if (p.top < bt) { bt = p.top; best = q; }
  }
  return best || s;
}

// ---- 늦게 치기: 머리 위로 넘어가는 높은 공을 앞에서 끊지 않고, 뒤로 물러나 떨어지는 공을 낮은 타점에서 침 (12-12 사용자) ----
// 영상(2026 코리아 오픈 남자 단식 16강, 선수 위치 추적으로 뒤로 물러난 장면을 모두 골라 프레임 확인): 높은 공(리프트·클리어·머리 넘기는 푸시)
//   대부분은 머리 위 앞에서 점프·가위차기로 침. 물러나 떨어질 때 친 공은 네트 앞에 있다가 머리 위로 넘어간 공을 쫓아 돌아선 채
//   옆걸음(사이드 스텝)·뒤로 크게 디뎌 끝선 근처에서 허리~가슴 높이(≈1.0~1.3m)로 걷어 올림(리프트성 클리어)
// LATE_LO: 늦은 타점 하한(셔틀이 이 높이까지 내려오면 끝), LATE_TOP: 이렇게 높이 뜬 공(꼭대기)만, LATE_Y0: 앞 타점이 이 높이 이상인 공만
const LATE_LO = 0.95, LATE_TOP = 3.0, LATE_Y0 = 1.75;
// 늦은 타점에서 몸이 설 자리: 앞 타점처럼 셔틀 뒤(높을 때 0.6m → 허리 높이 0.45m), 라켓 쪽 옆 0.55m — 떨어지는 셔틀을 따라 뒤로 물러나
//   몸 옆·앞에서 걷어 올림 (영상: 돌아선 채 뒤로 디뎌 라켓 쪽 옆에서 침)
function lateSpot(b, f, backhand) {
  const k = clamp((b.y - LATE_LO) / (1.9 - LATE_LO), 0, 1), ox = -f * (0.45 + 0.15 * k), oz = -0.55 * f * (backhand ? -0.9 : 1);
  const [lo, hi] = f > 0 ? [-1.3, 5.9] : [7.5, 14.7];
  return { x: clamp(b.x + ox, lo, hi), z: clamp(b.z + oz, -4.2, 4.2) };
}
// p(앞 타점 계획) 뒤로 이어지는 '늦게 쳐도 되는 구간': 앞 타점 → 셔틀이 LATE_LO까지 내려오는 곳. 제때 갈 수 있는 점까지만
//   돌려줌: { t1(끝 시각, 지금부터 초), y1, pts: [{ t, x, y, z, sx, sz }] (1/30초 간격) } 또는 null
// opt.all(12-15 rg, 사람 선수): 높은 공만이 아니라 모든 공에서, 셔틀이 opt.lo(바닥 직전 높이)까지 내려오는 동안 이어짐.
//   몸이 설 자리는 lateSpot(셔틀 뒤·라켓 쪽 옆)이 제때 안 되면 처음 칠 자리(p.sx, p.sz)에서 셔틀 쪽으로 팔·런지가 닿는 만큼만(reach) 다가간 자리
//   (네트 앞 낮은 공은 런지 거리에서 치므로 셔틀 바로 옆까지는 못 감)
const LATE_ALL_LO = 0.35;
function planLate(b0, side, who, P, p, backhand = false, opt = null) {
  const all = !!(opt && opt.all), lo = all ? (opt.lo ?? LATE_ALL_LO) : LATE_LO;
  if (!p || !p.reachable || typeof P !== 'object') return null;
  if (!all && (p.y < LATE_Y0 || predictLand(b0).top < LATE_TOP)) return null;   // 납작한 공(드라이브·푸시·스매시)은 아님
  const b = copy(b0), f = side === 'me' ? 1 : -1, pts = [];
  const [xlo, xhi] = f > 0 ? [-1.3, 5.9] : [7.5, 14.7];
  let t = 0, next = p.t + 1 / 30;
  for (let i = 0; i < 2400; i++) {
    const px = b.x; step(b, 1 / 240); t += 1 / 240;
    if (hitsNet(px, b)) return null;
    if (t <= p.t) continue;
    if ((b.vx * f) > 0.5) return null;   // 앞 타점 뒤엔 내 코트 뒤쪽으로 떨어지는 공이어야 함
    if (b.vy >= 0) { if (all) continue; return null; }
    if (b.y < lo) break;
    if (t < next) continue;
    next += 1 / 30;
    const tAv = Math.max(0, t - P.react) + P.carry, can = B => travelTime(P, f, who, B.x - who.x, B.z - who.z) <= tAv;
    let B = lateSpot(b, f, backhand);
    if (!can(B)) {
      if (!all || p.sx == null) break;   // 여기부턴 못 따라감
      const R = P.reach[b.y < 1.1 ? 0 : b.y < 1.9 ? 1 : 2] - 0.1, gx = p.sx - b.x, gz = p.sz - b.z, gl = Math.hypot(gx, gz) || 1, r = Math.min(gl, R);
      B = { x: clamp(b.x + gx / gl * r, xlo, xhi), z: clamp(b.z + gz / gl * r, -4.2, 4.2) };
      if (!can(B)) break;
    }
    pts.push({ t, x: b.x, y: b.y, z: b.z, sx: B.x, sz: B.z });
  }
  if (pts.length < 4) return null;   // 0.12초도 안 되면 앞에서 치는 것과 같음
  const L = pts[pts.length - 1];
  return { t1: L.t, y1: L.y, pts };
}

export { liftShot, phys, moveK, accK, step, hitsNet, copy, predictLand, solveShot, planIntercept, vmaxDir, travelTime, planMove, planLate, lateSpot, LATE_LO, LATE_ALL_LO };
