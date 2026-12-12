// 스윙 → 기술 판정, 기술 → 떨어질 목표 (기술·위치 인식 작업은 여기서)
import { TECH, LAT } from './config.js?v=20261212g5d';

// 폰 판정(세기·위아래)과 타점 높이로 기술 고르기 (기술을 직접 판정하기 전까지의 임시 규칙)
function techFromSwing(s, d, y, x, f = null) {
  // 폰이 보낸 스윙 특징이 있으면 실전 기록으로 만든 규칙(js/swing-v2.js의 badmintonTech)
  if (f && f.vMag != null && window.SwingV2 && SwingV2.badmintonTech) return SwingV2.badmintonTech(f, y, false, x);
  if (y >= 1.9) return d === 'up' ? 'clear' : s === 'strong' ? 'smash' : 'drop';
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
  const n = tech === 'hairpin' || tech === 'shortServe' ? 0.8 : 1, lim = n < 1 ? 2.3 : 2.6;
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

export { techFromSwing, techTarget, dirFromSwing, lateShot, DIR_C, DIR_T };
