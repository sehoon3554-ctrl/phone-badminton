// 스윙 → 기술 판정, 기술 → 떨어질 목표 (기술·위치 인식 작업은 여기서)
import { TECH, LAT } from './config.js?v=20261212g5d';

// 폰 판정(세기·위아래)과 타점 높이로 기술 고르기 (기술을 직접 판정하기 전까지의 임시 규칙)
function techFromSwing(s, d, y, x, f = null) {
  // 폰이 보낸 스윙 특징이 있으면 실전 기록으로 만든 규칙(js/swing-v2.js의 badmintonTech)
  if (f && f.vMag != null && window.SwingV2 && SwingV2.badmintonTech) return SwingV2.badmintonTech(f, y, false, x);
  // 머리 위: 오버헤드(아래로) 스윙으로 세게 = 스매시, 중간 = 클리어, 약하게 = 드롭 (12-15 rg: 올려 치는 스윙은 언더라 약한 공 — game3d.js 스윙 방향 판정. 이전: 올려 치면 클리어)
  if (y >= 1.9) return d === 'up' ? 'clear' : s === 'strong' ? 'smash' : s === 'mid' ? 'clear' : 'drop';
  if (y >= 1.45 && x > 4.5 && d === 'down' && s === 'strong') return 'kill';   // 네트 앞(네트에서 2.2m 안) 어깨 높이 공을 세게 내려침 → 네트 킬 (이전: 푸시)
  if (y >= 1.1) return d === 'up' ? 'drive' : 'push';
  if (x > 4.2) return d === 'up' && s !== 'weak' ? 'lift' : 'hairpin';
  return d === 'up' ? 'lift' : 'drive';
}
// 좌우 목표는 '코트 기준'(사용자 선택 12-12): 왼쪽 = 늘 상대 코트 왼쪽 1/3, 오른쪽 = 오른쪽 1/3, 가운데 = 내 타점과 코트 가운데 사이.
//   z: 화면에서 오른쪽이 +. 오른쪽 끝(z≈2.5)에서도 왼쪽을 고르면 크로스로 옆줄 가까이(−2.1 이하, 헤어핀 −1.7)까지 감.
//   내가 이미 그쪽에 있으면 거기서 2.2m 더 옆(직선 공), 코트 안 ±2.6m(헤어핀·숏 서브는 0.8배 폭, ±2.3m)
function techTarget(tech, s, h, fromZ = null) {
  const [a, b] = TECH[tech].zone, k = { weak: 0.4, mid: 0.5, strong: 0.65 }[s];   // 게임: 세기가 약해도 거의 제대로 날아가게 보정
  const n = tech === 'hairpin' || tech === 'shortServe' ? 0.8 : 1, lim = n < 1 ? 2.1 : 2.3;   // 단식 옆 안쪽 선(2.59) 안 (12-13: 이전 2.3, 2.6은 옆 바깥 선 기준)
  let z;
  if (fromZ == null) z = LAT[h] * n;
  else if (h === 'left') z = Math.min(fromZ - 2.2 * n, -2.1 * n);   // 반대쪽 끝에서 쳐도 옆줄 가까이까지 꺾음(12-12 사용자 "오른쪽에서 왼쪽을 확 꺾고 싶은데 안 됨": 이전 −1.5m)
  else if (h === 'right') z = Math.max(fromZ + 2.2 * n, 2.1 * n);
  else z = fromZ * 0.5;
  return { x: a + (b - a) * k, z: Math.max(-lim, Math.min(lim, z)) };
}

// 폰 방향 인식 (12-12 다시 만듦): 꼭짓점 0.6초 전부터(dh600) + 0.1초 전부터(dh100) 화면 방향이 돈 양(도)을 더한 값 하나로.
//   이전 규칙(타점 높이 3구간 × 포/백 6그룹 점수)은 그룹마다 못 나오는 방향이 있었음 (낮은 포핸드 → 오른쪽 1%, 중간 포핸드 → 가운데 0% …)
//   → 실전에서 포핸드 = 왼쪽·가운데, 백핸드 = 오른쪽뿐. 이제 모든 스윙이 같은 규칙이라 어느 그룹이든 세 방향 다 나옴.
//   시계 방향(+)으로 더 돌리면 오른쪽. 기준 DIR_C·폭 DIR_T: 12-11 실전 기록(268번)에서 왼/가운데/오른쪽이 약 1/3씩 나오게,
//   수집 기록 342번(정답 있음)에서 조준각 3구간 60%(이전 6그룹 규칙 59%)
const DIR_C = 30, DIR_T = 40;
function dirFromSwing(f, y) {
  if (!f || f.dh600 == null || f.dh100 == null) return null;
  const sc = f.dh600 + f.dh100 - DIR_C;
  return sc > DIR_T ? 'right' : sc < -DIR_T ? 'left' : 'center';
}

// ---- 좌우는 치는 시점으로 (12-15 rg 사용자 "좌우가 내 맘대로 안 됨" — 폰 회전량 기록: 오버헤드 103번 중 64번이 오른쪽) ----
// 실제 배드민턴처럼 일찍(몸 앞에서) 맞히면 크로스(대각선), 늦게(몸 옆·뒤에서) 맞히면 직선. e = 스윙 시각 − 그 구간의 이상 타점 시각(초, +가 늦음)
// 돌려줌: +1 크로스 … 0 정타 … −1 직선
// ---- 12-12 사용자 선택: 가운데 범위를 좁히고 '내 타이밍에 자동 맞춤' + '라켓 기울기로 거들기' ----
//   사람마다 버릇이 달라(앉은 시험 24번: 가운데 +30ms) 고정 범위 대신 최근 맞힌 스윙의 가운데값 c를 정타로 보고 ±AIM_HW만 정타
//   기울기: 폰 회전량 sc = dh600 + dh100 − DIR_C. 라켓 쪽(ss)으로 돌리면 직선, 반대로 돌리면 크로스 (같은 시험: 크로스·직선 16번 중 13번 부호 맞음)
//   타이밍이 확실할수록(|aim|→1) 기울기 몫은 줄어듦 → 애매할 때만 거듦
const AIM_HW = 0.025, AIM_RAMP2 = 0.05, AIM_CDEF = 0.03, AIM_CMIN = -0.03, AIM_CMAX = 0.1, TILT_DEAD = 100, TILT_FULL = 60, TILT_MAX = 1, TILT_W = 1.5;
// 12-14 실전 기록 7818번: 그냥 휘둘러도 회전량이 크고(포핸드 가운데 −15°, 백핸드 +60°, 10~90% 폭 ±125°) → 면별 가운데를 빼고 100° 넘게 더 돌릴 때만 반영 (자연 스윙의 약 15%)
const TILT_C = { fore: -15, back: 60 };
function aimFromTimingC(e, c = AIM_CDEF) {
  const x = e - c;
  if (x < -AIM_HW) return Math.min(1, (-AIM_HW - x) / AIM_RAMP2);
  if (x > AIM_HW) return -Math.min(1, (x - AIM_HW) / AIM_RAMP2);
  return 0;
}
function tiltNudge(f, ss) {
  if (!f || f.dh600 == null || f.dh100 == null || !ss) return 0;
  const sc = f.dh600 + f.dh100 - DIR_C - (TILT_C[f.side] || 0), m = Math.max(0, Math.min(1, (Math.abs(sc) - TILT_DEAD) / TILT_FULL)) * TILT_MAX;
  return (sc * ss > 0 ? -1 : 1) * m;
}
// 타이밍 aim에 손목 기울기를 더함 (12-14 사용자 선택 '타이밍 + 손목': 실제처럼 늦게 쳐도 손목을 돌리면 크로스로)
//   이전: 기울기를 (1 − |aim|)만큼만 섞어서 타이밍이 확실하면 손목이 아무 소용 없었음
//   지금: 기울기를 TILT_W배로 더함 → 많이 늦은 직선(−1)도 손목을 끝까지 돌리면(+1) +0.5 = 크로스. 평소만큼만 돌리면(100° 아래) 타이밍 그대로
const aimMix = (a, t) => Math.max(-1, Math.min(1, a + t * TILT_W));
// 치는 사람이 선 쪽: aimTarget과 같은 규칙
const aimSide = (fromZ, back = false, lefty = false) => { const rs = lefty ? -1 : 1; return Math.abs(fromZ) > 0.5 ? Math.sign(fromZ) : back ? -rs : rs; };
const aimLabel = a => a >= 0.5 ? 'cross' : a <= -0.5 ? 'straight' : 'center';
// 시점(aim)으로 떨어질 곳: 치는 사람 기준 좌표(fromZ: + = 오른쪽). 직선 = 내가 선 쪽 옆줄과 나란히, 크로스 = 반대쪽 옆줄.
//   코트 가운데(±0.5m 안)에서 치면 직선 쪽은 포핸드면 라켓 쪽(오른손 = 오른쪽), 백핸드면 반대쪽. 정타는 가운데에서 약간 크로스
function aimTarget(tech, s, aim, fromZ, back = false, lefty = false) {
  const [a, b] = TECH[tech].zone, k = { weak: 0.4, mid: 0.5, strong: 0.65 }[s] ?? 0.5;
  const n = tech === 'hairpin' || tech === 'shortServe' ? 0.8 : 1, lim = n < 1 ? 2.1 : 2.3;   // 단식 옆 안쪽 선(2.59) 안 (12-13: 이전 2.3, 2.6은 옆 바깥 선 기준)
  const rs = lefty ? -1 : 1, ss = Math.abs(fromZ) > 0.5 ? Math.sign(fromZ) : back ? -rs : rs;
  const zS = ss * Math.max(1.6, Math.min(2.2, Math.abs(fromZ) + 0.5)) * n, zX = -ss * 2.2 * n, zC = -ss * 0.45 * n;
  const z = aim >= 0 ? zC + (zX - zC) * aim : zC + (zS - zC) * -aim;
  return { x: a + (b - a) * k, z: Math.max(-lim, Math.min(lim, z)), side: ss };
}

// 늦게 친 높은 공(뒤로 물러나 떨어지는 공을 침): 원래 고른 기술(앞 타점 높이로 판정)을 실제 타점 높이 y에 맞게 바꿈.
//   y ≥ 1.75(머리 높이): 스매시는 되지만 위에서 내리꽂지 못해 느림(1.75m ×0.6 ~ 2.25m 이상 ×1.0, 하프 스매시), 나머지는 그대로
//   1.2 ≤ y < 1.75(어깨~가슴): 스매시 못 함 → 내리는 스윙은 드롭, 올리는 스윙은 클리어(조금 더 높고 짧게)
//   y < 1.2(허리 아래): 무엇을 휘둘러도 아래에서 퍼 올리는 리프트성 클리어 (영상: 물러나 걷어 올린 공)
// 돌려줌: { tech, vK(스매시 속도 배율), ang(각도 덧셈), lift(리프트 궤적으로) }
const LATE_SMASH_Y = 1.75, LATE_LIFT_Y = 1.2;
function lateShot(tech, y) {
  if (y >= LATE_SMASH_Y) return tech === 'smash' ? { tech, vK: Math.max(0.6, Math.min(1, 0.6 + 0.4 * (y - LATE_SMASH_Y) / 0.5)) } : { tech };
  if (y >= LATE_LIFT_Y) {
    const down = tech === 'smash' || tech === 'drop' || tech === 'kill' || tech === 'push' || tech === 'hairpin';
    return down ? { tech: 'drop' } : { tech: 'clear', ang: 6 };
  }
  return { tech: 'clear', lift: true };
}

export { techFromSwing, techTarget, dirFromSwing, lateShot, aimFromTimingC, tiltNudge, aimMix, aimSide, aimLabel, aimTarget, DIR_C, DIR_T, AIM_HW, AIM_CDEF, AIM_CMIN, AIM_CMAX };
