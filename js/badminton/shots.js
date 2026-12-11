// 스윙 → 기술 판정, 기술 → 떨어질 목표 (기술·위치 인식 작업은 여기서)
import { TECH, LAT } from './config.js?v=20261211pt';

// 폰 판정(세기·위아래)과 타점 높이로 기술 고르기 (기술을 직접 판정하기 전까지의 임시 규칙)
function techFromSwing(s, d, y, x, f = null) {
  // 폰이 보낸 스윙 특징이 있으면 실전 기록으로 만든 규칙(js/swing-v2.js의 badmintonTech)
  if (f && f.vMag != null && window.SwingV2 && SwingV2.badmintonTech) return SwingV2.badmintonTech(f, y, false);
  if (y >= 1.9) return d === 'up' ? 'clear' : s === 'strong' ? 'smash' : 'drop';
  if (y >= 1.45 && x > 4.5 && d === 'down' && s === 'strong') return 'kill';   // 네트 앞(네트에서 2.2m 안) 어깨 높이 공을 세게 내려침 → 네트 킬 (이전: 푸시)
  if (y >= 1.1) return d === 'up' ? 'drive' : 'push';
  if (x > 4.2) return d === 'up' && s !== 'weak' ? 'lift' : 'hairpin';
  return d === 'up' ? 'lift' : 'drive';
}
// fromZ를 주면 '내 위치 기준' 방향(폰 방향 인식): 가운데 = 내 타점에서 똑바로, 왼쪽/오른쪽 = 거기서 옆으로
function techTarget(tech, s, h, fromZ = null) {
  const [a, b] = TECH[tech].zone, k = { weak: 0.4, mid: 0.5, strong: 0.65 }[s];   // 게임: 세기가 약해도 거의 제대로 날아가게 보정
  const z = LAT[h] * (tech === 'hairpin' || tech === 'shortServe' ? 0.8 : 1);
  return { x: a + (b - a) * k, z: fromZ == null ? z : Math.max(-2.6, Math.min(2.6, fromZ + z)) };
}

// 폰 방향 인식 (12-11 기록 342번, 기록 하나씩 빼고 검증 59%: 예전 규칙 37%, 우연 33%. 왼쪽/오른쪽만 보면 80%)
//   특징: dh600·dh100 = 꼭짓점 0.6초·0.1초 전부터 화면 방향이 돈 양(도). 타점 높이 3구간 × 포/백 6그룹마다 점수 b + w1·dh600 + w2·dh100, 가장 큰 쪽
//   라벨은 '내 위치 기준 조준각'(사용자: 내 위치 기준으로 좌우를 정해 침) → 목표는 techTarget(…, fromZ)
const DIR_W = {
  high_fore: { left: [-0.403, -0.0140, -0.0052], center: [0.094, -0.0005, 0.0069], right: [0.309, 0.0144, -0.0018] },
  high_back: { left: [-0.423, -0.0036, 0.0002], center: [0.253, -0.0001, -0.0027], right: [0.170, 0.0037, 0.0024] },
  mid_fore: { left: [0.345, -0.0091, -0.0037], center: [0.111, -0.0058, -0.0018], right: [-0.455, 0.0148, 0.0055] },
  mid_back: { left: [-0.378, -0.0091, -0.0027], center: [-0.065, -0.0054, 0.0044], right: [0.444, 0.0145, -0.0017] },
  low_fore: { left: [0.409, -0.0074, -0.0045], center: [-0.079, 0.0033, 0.0019], right: [-0.330, 0.0041, 0.0027] },
  low_back: { left: [-0.285, -0.0011, -0.0002], center: [0.124, -0.0023, -0.0072], right: [0.161, 0.0034, 0.0073] },
};
function dirFromSwing(f, y) {
  if (!f || f.dh600 == null || f.dh100 == null) return null;
  const W = DIR_W[(y >= 1.9 ? 'high' : y >= 1.1 ? 'mid' : 'low') + '_' + (f.side === 'back' ? 'back' : 'fore')];
  let best = 'center', bs = -Infinity;
  for (const k of ['left', 'center', 'right']) { const [b, w1, w2] = W[k], sc = b + w1 * f.dh600 + w2 * f.dh100; if (sc > bs) { bs = sc; best = k; } }
  return best;
}

export { techFromSwing, techTarget, dirFromSwing };
