// 스윙 → 기술 판정, 기술 → 떨어질 목표 (기술·위치 인식 작업은 여기서)
import { TECH, LAT } from './config.js?v=20261211a';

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
  const [a, b] = TECH[tech].zone, k = { weak: 0.4, mid: 0.5, strong: 0.65 }[s];   // 게임: 세기가 약해도 거의 제대로 날아가게 보정
  return { x: a + (b - a) * k, z: LAT[h] * (tech === 'hairpin' || tech === 'shortServe' ? 0.8 : 1) };
}

export { techFromSwing, techTarget };
