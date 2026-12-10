#!/usr/bin/env node
// 스윙 데이터(record.html이 저장한 JSON) 1차 분석
// 사용: node tools/analyze-swings.js swing-data-XXXX.json
// 출력: ① 그립(준비 자세의 중력 방향) 일관성 ② 현재 감지기(v1) 정답률 ③ 중복 감지 패턴 ④ 라벨별 특징값 분포
'use strict';
const fs = require('fs');
const file = process.argv[2];
if (!file) { console.error('사용: node tools/analyze-swings.js <파일.json>'); process.exit(1); }
const D = JSON.parse(fs.readFileSync(file, 'utf8'));
const col = Object.fromEntries(D.motionCols.map((c, i) => [c, i]));
const LS = { weak: '약', mid: '중', strong: '강' }, LV = { up: '올려', down: '내려' }, LH = { left: '왼', center: '가운데', right: '오른' };
const f1 = v => (v >= 0 ? ' ' : '') + v.toFixed(1);
const mean = a => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const sd = a => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))); };
const norm = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * 180 / Math.PI;

console.log(`파일: ${file}`);
console.log(`기기: ${D.device.ua}`);
console.log(`설정: ${JSON.stringify(D.settings)}`);
console.log(`케이스 ${D.cases.length}개\n`);

// ① 그립: 각 케이스 준비 구간(첫 신호 1초 전~0.2초 전)의 중력 방향(기기 좌표)
console.log('① 준비 자세의 중력 방향 (기기 좌표 단위벡터: x=화면 오른쪽, y=폰 윗부분, z=화면 바깥)');
const grips = [];
for (const c of D.cases) {
  const c0 = c.cues[0] || 3000;
  const rows = c.motion.filter(r => r[0] > c0 - 1000 && r[0] < c0 - 200);
  if (!rows.length) continue;
  const g = norm([mean(rows.map(r => r[col.gx])), mean(rows.map(r => r[col.gy])), mean(rows.map(r => r[col.gz]))]);
  const still = sd(rows.map(r => Math.hypot(r[col.rx], r[col.ry], r[col.rz])));
  grips.push({ id: c.id, g, still });
}
const gMean = norm([0, 1, 2].map(i => mean(grips.map(x => x.g[i]))));
grips.forEach(x => console.log(`  ${x.id.padEnd(18)} g=(${x.g.map(f1).join(',')})  평균과 차이 ${angle(x.g, gMean).toFixed(0)}°  흔들림 ${x.still.toFixed(0)}°/s`));
console.log(`  → 평균 중력 방향 (${gMean.map(f1).join(',')}). 케이스 간 차이가 크면(>20°) 그립/준비 자세가 일정하지 않은 것\n`);

// ② 감지 정답률 + ③ 중복
console.log('② 현재 감지기(v1) 결과: 신호마다 첫 감지 / ③ 중복 감지');
let tot = 0, miss = 0, okS = 0, okV = 0, okH = 0, dup = 0, stray = 0;
const dupGaps = [], feats = [];
for (const c of D.cases.filter(c => !c.calib)) {
  const used = new Set();
  let line = `  ${(LS[c.strength] + LV[c.vertical] + LH[c.lateral]).padEnd(8)} `;
  c.cues.forEach(cue => {
    tot++;
    const cands = c.detections.map((d, j) => ({ d, j })).filter(({ d }) => d.trigT >= cue - 200 && d.trigT <= cue + 1500);
    if (!cands.length) { miss++; line += ' [없음]'; return; }
    const d = cands[0].d; used.add(cands[0].j);
    const s = d.s === c.strength, v = d.d === c.vertical, h = d.yaw !== null && d.h === c.lateral;
    okS += s; okV += v; okH += h;
    line += ` [${s ? '○' : '×'}${v ? '○' : '×'}${h ? '○' : '×'}]`;
    feats.push({ c, d, cue });
    cands.slice(1).forEach(({ d: e, j }) => { used.add(j); dup++; dupGaps.push({ gap: e.trigT - d.trigT, peak: e.peak, firstPeak: d.peak, sameDir: e.d === d.d }); });
  });
  stray += c.detections.filter((_, j) => !used.has(j)).length;
  console.log(line);
}
const pct = n => tot ? `${Math.round(n / tot * 100)}%` : '-';
console.log(`  휘두름 ${tot}번 · 감지 못함 ${miss} · 세기 정답 ${pct(okS)} · 위아래 정답 ${pct(okV)} · 좌우 정답 ${pct(okH)}`);
console.log(`  중복 감지 ${dup}번, 신호와 무관한 감지 ${stray}번`);
if (dupGaps.length) {
  const g = dupGaps.map(x => x.gap);
  console.log(`  중복 간격 ms: 최소 ${Math.min(...g)} · 평균 ${Math.round(mean(g))} · 최대 ${Math.max(...g)}  (지금 쿨다운 350ms)`);
  console.log(`  중복의 세기값/첫 스윙 세기값 평균 ${(mean(dupGaps.map(x => x.peak / x.firstPeak)) * 100).toFixed(0)}% · 첫 스윙과 위아래 반대 ${dupGaps.filter(x => !x.sameDir).length}/${dupGaps.length}`);
}
console.log('');

// ④ 라벨별 특징값 (현재 감지기가 쓰는 값)
console.log('④ 의도(라벨)별 특징값 평균±표준편차 — 겹치면 그 기준으로는 구분 불가');
const group = (key, field) => {
  const by = {};
  feats.forEach(({ c, d }) => { if (d[field] != null) (by[c[key]] = by[c[key]] || []).push(d[field]); });
  return Object.entries(by).map(([k, a]) => `${k} ${mean(a).toFixed(1)}±${sd(a).toFixed(1)} (n=${a.length})`).join('  |  ');
};
console.log(`  세기값(peak)  by 세기:  ${group('strength', 'peak')}`);
console.log(`  수직속도(vz)  by 위아래: ${group('vertical', 'vz')}`);
console.log(`  좌우각(yaw)   by 좌우:  ${group('lateral', 'yaw')}`);
if (D.calib) console.log(`  보정값: ${JSON.stringify(D.calib)}`);
console.log('\n원시 파형 분석(축별 피크 시점, 그립 기준 좌표 변환 등)은 이 결과를 보고 이어서 진행.');
