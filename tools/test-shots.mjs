#!/usr/bin/env node
// 방향·목표·기술 규칙 확인 (사용: node tools/test-shots.mjs) — 실패하면 종료 코드 1
import { createRequire } from 'module';
import { dirFromSwing, techTarget } from '../js/badminton/shots.js?v=20261212g5d';
const SwingV2 = createRequire(import.meta.url)('../js/swing-v2.js');
let fail = 0;
const ok = (c, msg) => { if (!c) { fail++; console.log('✗', msg); } };

// 1) 방향: 타점 높이 3구간 × 포/백 6그룹 모두 왼쪽·가운데·오른쪽이 다 나와야 함 (예전 규칙은 그룹마다 못 나오는 방향이 있었음)
for (const y of [0.6, 1.5, 2.2]) for (const side of ['fore', 'back']) {
  const seen = new Set();
  for (let a = -180; a <= 180; a += 5) for (let b = -120; b <= 120; b += 5) seen.add(dirFromSwing({ dh600: a, dh100: b, side }, y));
  ok(seen.has('left') && seen.has('center') && seen.has('right'), `y${y} ${side}: ${[...seen]}`);
  ok(dirFromSwing({ dh600: 150, dh100: 60, side }, y) === 'right' && dirFromSwing({ dh600: -100, dh100: -40, side }, y) === 'left' && dirFromSwing({ dh600: 20, dh100: 10, side }, y) === 'center', `y${y} ${side}: 부호`);
}
ok(dirFromSwing({ dh600: null, dh100: 3 }, 1) === null, '값 없으면 null');

// 2) 목표: 코트 기준 — 왼쪽은 늘 상대 코트 왼쪽 1/3(z<−1.02), 오른쪽은 오른쪽 1/3, 코트 안(|z|≤2.6)
for (const tech of ['clear', 'smash', 'drop', 'drive', 'push', 'lift', 'hairpin', 'kill']) for (let z = -2.8; z <= 2.8; z += 0.1) {
  const L = techTarget(tech, 'mid', 'left', z), R = techTarget(tech, 'mid', 'right', z), C = techTarget(tech, 'mid', 'center', z);
  ok(L.z < -1.02 && L.z >= -2.6, `${tech} z${z.toFixed(1)} 왼쪽 ${L.z}`);
  ok(R.z > 1.02 && R.z <= 2.6, `${tech} z${z.toFixed(1)} 오른쪽 ${R.z}`);
  ok(Math.abs(C.z) <= 1.4, `${tech} z${z.toFixed(1)} 가운데 ${C.z}`);
}
ok(techTarget('smash', 'strong', 'left', 2.5).z <= -2.0 && techTarget('drive', 'mid', 'right', -2.5).z >= 2.0, '반대쪽 끝에서 옆줄 가까이 크로스');

// 3) 기술: 빠른 모드 세게 내리친 머리 위 공 = 스매시, 어깨 높이 = 네트 앞 킬 / 뒤 스매시, 뒤쪽 낮은 약한 스윙 = 드롭
const f = o => Object.assign({ peak: 200, vz: -1, vMag: 7, pre: 20, gz: -0.3, gpost: null, pkG: 500, soft: false }, o);
ok(SwingV2.badmintonTech(f({}), 2.2, false, 3) === 'smash', '머리 위 세게 아래 → 스매시');
ok(SwingV2.badmintonTech(f({ peak: 150, vz: 1 }), 2.2, false, 3) === 'clear', '머리 위 중간 세기 위로 → 클리어');
ok(SwingV2.badmintonTech(f({}), 1.8, false, 5.5) === 'kill', '네트 앞 어깨 높이 → 킬');
ok(SwingV2.badmintonTech(f({}), 1.8, false, 2.6) === 'smash', '뒤쪽 어깨 높이 → 스매시');
ok(SwingV2.badmintonTech(f({ peak: 60 }), 0.7, false, 3) === 'drop', '뒤쪽 낮은 약한 스윙 → 드롭');
ok(SwingV2.badmintonTech(f({ peak: 60 }), 0.7, false, 5.5) === 'hairpin', '네트 앞 낮은 약한 스윙 → 헤어핀');
ok(SwingV2.badmintonTech(f({ peak: 60 }), 0.7, false) === 'hairpin', '위치 모르면 헤어핀');

console.log(fail ? `실패 ${fail}` : '모두 통과');
process.exit(fail ? 1 : 0);
