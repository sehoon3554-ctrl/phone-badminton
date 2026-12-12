// 배드민턴 규칙·코트 치수·기술·이동 모델·난이도 (데이터만, 상태 없음)
// 좌표(미터): x = 내 코트 끝(0) → AI 코트 끝(13.4), y = 위, z = 옆

const G = 9.81, DRAG = 0.21;                 // 셔틀콕 종단속도 ≈ 6.8 m/s
const COURT = 13.4, HALF_W = 3.05, NET_X = 6.7, NET_H = 1.55;
const SPEED = { weak: 14, mid: 22, strong: 32 };
const ANGLE = { up: 50, down: 8 };
const SERVE_ANGLE = { up: 50, down: 15 };
const LAT = { left: -2.2, center: 0, right: 2.2 };   // 내 타구 좌우 목표(z)
const EARLY_WIN0 = 0.20, LATE_WIN0 = 0.16;   // 어려움 기준. 난이도별 배율은 DIFF.win
const ME_HOME = { x: 2.7, z: 0 }, AI_HOME = { x: 10.7, z: 0 };   // 실제 선수 홈: 자기 베이스라인에서 2.7m
const SPD_MIN = 0.5, SPD_MAX = 1.5;
// 공 속도는 난이도와 상관없이 하나 (기본 ×1.0 = 실제 프로 속도, 사용자 요청 12-11). 메뉴 '공 속도' 슬라이더·[ ] 키로 0.5~1.5
const SPD_DEF = 1.0;
const LABEL_S = { weak: '약', mid: '중', strong: '강' };
const LABEL_D = { up: '언더핸드 스윙↑', down: '오버헤드 스윙↓' };
const LABEL_H = { left: '←왼쪽', center: '가운데', right: '오른쪽→' };

// ---------- 기술 ----------
// ang: 치는 각도(도), zone: 상대 코트에서 떨어질 x 범위(내 쪽 기준 좌표), cat: 칠 때 셔틀 높이 구간
// v: 첫 속도(m/s) — 있으면 속도를 고정하고 각도를 찾음(빠른 공). clear: 네트 위 여유(m)
// 실제 경기 영상(셔틀 3D 추적, 공 속도 ×1.0 기준): 스매시 첫 속도 ≈70~90m/s·수비까지 0.35~0.45초,
// 리프트·클리어 꼭대기 3.3~4.3m·받을 때까지 0.8~1.1초, 드라이브·푸시 0.35~0.55초, 네트샷·숏 서브는 네트 위 5~20cm
const TECH = {
  clear:      { name: '클리어', en: 'CLEAR',   ang: 18,  zone: [11.6, 12.7], cat: 'high' },
  drop:       { name: '드롭', en: 'DROP',     ang: -6, clear: 0.1, zone: [8.0, 9.2],   cat: 'high' },
  smash:      { name: '스매시', en: 'SMASH',   ang: -2, v: 80, zone: [11.4, 13.0],  cat: 'high' },
  drive:      { name: '드라이브', en: 'DRIVE', ang: 10, v: 45, clear: 0.08, zone: [11.9, 13.2],  cat: 'mid' },
  push:       { name: '푸시', en: 'PUSH',     ang: 10, v: 30, clear: 0.04, zone: [10.8, 12.2],  cat: 'push' },
  // 헤어핀 ang 40 → 20 (12-12, 네트 여유 clear 그대로). 실전 기록 네트 앞 헤어핀 48개 재계산: 꼭대기 평균 2.09 → 2.05m, 상위10% 2.39 → 2.31m로 효과는 작음
  //   (solveShot이 네트를 못 넘으면 각도를 6°씩 올려서 시작 각도의 영향이 적음). 크게 뜨던 '뒤쪽 헤어핀'은 swing-v2.js에서 드롭으로 바꿈
  hairpin:    { name: '헤어핀', en: 'NET SHOT',   ang: 20, clear: 0.04,  zone: [7.0, 7.8],   cat: 'net' },
  lift:       { name: '리프트', en: 'LIFT',   ang: 36,  zone: [12.2, 13.2], cat: 'net' },
  shortServe: { name: '숏 서브', en: 'SHORT SERVE',  ang: 4, clear: 0.06,  zone: [8.8, 9.4],   cat: 'serve' },
  longServe:  { name: '롱 서브', en: 'LONG SERVE',  ang: 40,  zone: [12.2, 13.1], cat: 'serve' },
  // 네트 킬: 네트 앞에서 뜬 공(느슨한 블록·네트샷)을 위에서 내리꽂음 — 영상 위너 14개 중 7개가 네트 킬·네트샷. 폰 판정(SwingV2)에는 없음, 키보드·관전만
  kill:       { name: '네트 킬', en: 'KILL',    ang: -5, v: 35, clear: 0.06, zone: [8.4, 10.0],  cat: 'push' },
};
// 이 높이 구간에서 치도록 내 캐릭터가 자리를 잡음
const BAND = { high: [1.9, 2.6], mid: [1.2, 1.7], push: [1.25, 1.8], net: [0.3, 1.0] };   // 판정 구간(1.1m/1.9m)과 겹치지 않게 여유
const LABEL_SIDE = { fore: '포핸드', back: '백핸드' };
// 지시 아래 한 줄 동작 설명 (헷갈리는 기술끼리 차이가 보이게)
const GUIDE = {
  clear: '머리 위 공 — 공 던지듯 크게, 라켓 면을 위로 → 높고 깊게 (끝선까지)',
  drop: '머리 위 공 — 크게 휘두르는 척하다 힘을 빼고 살짝 → 네트 앞',
  smash: '머리 위 공 — 위에서 아래로 최대한 세게 내리꽂기 → 빠르게 아래로',
  drive: '어깨나 가슴 높이 공 — 몸 옆에서 크게, 바닥과 평행하게 빠르고 길게 (상대 코트 뒤쪽까지)',
  push: '네트 앞 가슴 높이 공 — 라켓을 앞에 든 채 백스윙 없이 짧게 툭 밀기 → 상대 코트 가운데',
  hairpin: '네트 앞 낮은 공 — 손목만으로 살짝 들어 네트 바로 넘기기',
  lift: '네트 앞 낮은 공 — 아래에서 위로 크게 퍼 올려 → 높고 깊게',
  shortServe: '짧게 툭 — 네트 바로 넘겨 앞쪽에',
  longServe: '아래에서 크게 올려 — 높고 깊게',
};

// 선수 이동 모델 (프로 남자 단식 영상 트래킹 10fps · 랠리 33개로 맞춤, 어려움 = 프로)
//  vF/vB/vS: 앞(네트 쪽)·뒤·옆 최고 속도 m/s (영상 p95: 앞 3.7, 뒤 4.0, 옆 사이드 스텝 2.6)
//  acc/dec: 가속·감속 m/s² (영상 p95 ≈7 / 7.4), vRec: 친 뒤 홈으로 돌아갈 때 최고 속도 (영상 복귀 최고 중앙값 ≈2.5)
//  vMin: 칠 자리로 갈 때 시간이 남아도 이 속도까지는 냄 (영상: 0.6–1.2m 이동도 최고 ≈2.3m/s)
//  react: 상대가 친 뒤 새 방향으로 첫발까지(초), split: 상대가 치기 직전 스플릿 스텝 동안 속도 상한
//  reach: 몸 중심(두 발 가운데) → 타점 최대 수평 거리 [낮은 공 런지, 허리~어깨 높이, 머리 위]
//         (영상: 네트 앞 런지 때 몸 중심이 네트에서 1.9–2.2m → 타점까지 ≈1.5m, 옆 ≈1.2m, 머리 위 ≈0.8m)
//  lunge: 네트 앞 낮은 공은 시간이 남아도 이만큼 떨어져 런지로 침, diveSave: 런지로도 안 닿을 때 몸 던져 받아 낼 확률
//  carry: 움직이면서 침 — 칠 때 아직 달리는 중이고 이 시간 뒤에 멈춤 (영상: 이동 평균 속도 2.5 ≈ 최고 2.6, 도착 후 기다림 0.05초)
const MOVE = {
  // 쉬움(12-12 g2 "초급도 랠리가 어느 정도 이어져야"): 내 헤어핀·드롭·스매시를 너무 못 받아 랠리 평균 6.6타 → 조금 빠르게 (이전 vF 4.0 · vS 2.9 · reach [1.5, 1.3, 1.0] · diveSave 0.45)
  easy:   { vF: 4.7, vB: 4.4, vS: 3.4, acc: 7.5, dec: 8.5, vMin: 2.3, vRec: 2.8, react: 0.08, split: 1.3, reach: [1.6, 1.35, 1.0], lunge: 1.25, diveSave: 0.65, antic: 0.12, carry: 0.15 },
  // 보통(12-12 사용자 "중급자가 너무 쉽다 — 내 헤어핀·드롭·드라이브를 못 받음"): 실전 기록 AI가 내 헤어핀 77%·푸시 76%만 받음 → 앞·옆 속도, 반응, 낮은 공 reach, 다이빙 받기를 올림
  //   (이전 vF 4.3 · vS 3.0 · react 0.09 · reach [1.55, 1.35, 1.05] · diveSave 0.45)
  //   g5d(12-12 "중급도 쉽다 — 헤어핀·드롭으로 점수 다 먹어"): 반응 0.07 → 0.06, 조금 빠르게(이전 vF 4.7 · vS 3.3 · acc 8.0), DIFF.normal 헛스윙 0.006 → 0.004 · 좌우 폭 0.8 → 0.92
  normal: { vF: 4.8, vB: 4.7, vS: 3.4, acc: 8.5, dec: 9.5, vMin: 2.5, vRec: 2.8, react: 0.06, split: 1.3, reach: [1.7, 1.45, 1.1], lunge: 1.3, diveSave: 0.6, antic: 0.15, carry: 0.15 },
  // 어려움: 영상 이동 최고 속도 중앙 2.6·상위10% 4.1m/s, 가속 상위5% 6.9m/s²(10fps 평활값) — 이전 값(앞 4.6·가속 8.5)은 같은 방법으로 재면 2.2·3.2m/s, 5.8m/s²
  hard:   { vF: 5.8, vB: 5.6, vS: 4.0, acc: 12, dec: 13, vMin: 3.0, vRec: 3.0, react: 0.05, split: 1.3, reach: [1.6, 1.4, 1.1], lunge: 1.3, diveSave: 0.45, antic: 0.2, carry: 0.15, yHi: 2.85 },
  me:     { vF: 4.6, vB: 4.8, vS: 3.2, acc: 8.5, dec: 9.5, vMin: 2.7, vRec: 3.0, react: 0.05, split: 1.3, reach: [1.6, 1.4, 1.1], lunge: 1.3, diveSave: 0.7, carry: 0.15 },
};
const MOVE_ME = MOVE.me;   // 내 캐릭터(자동 이동): 프로처럼 움직이되, 더 일찍 끊어 쳐서 스윙할 시간이 줄지 않게 예전 어려움 값 그대로
const DIFF = {
  // win: 타이밍 판정 창 배율(쉬울수록 넓게), miss: AI가 닿는 공도 놓칠 확률(영상엔 이런 헛스윙이 없어 낮춤 — 실점은 네트·아웃 범실로, game3d.js ERR), spread: AI 타구 좌우 폭(쉬울수록 가운데로)
  easy:   { name: '초보자',   miss: 0.01, aimErr: 0,    mv: MOVE.easy,   win: 1.7,  spread: 0.55 },
  normal: { name: '중급자',   miss: 0.004, aimErr: 0.28, mv: MOVE.normal, win: 1.3,  spread: 0.92 },
  hard:   { name: '상급자', miss: 0.004, aimErr: 0.2,  mv: MOVE.hard,   win: 1.0,  spread: 1.0 },
};
const DIFF_ORDER = ['easy', 'normal', 'hard'];
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export { G, DRAG, COURT, HALF_W, NET_X, NET_H, SPEED, ANGLE, SERVE_ANGLE, LAT, EARLY_WIN0, LATE_WIN0, ME_HOME, AI_HOME, SPD_MIN, SPD_MAX, SPD_DEF, LABEL_S, LABEL_D, LABEL_H, TECH, BAND, LABEL_SIDE, GUIDE, MOVE, MOVE_ME, DIFF, DIFF_ORDER, rand, clamp };
