#!/usr/bin/env node
// 기록 데이터를 js/swing-v2.js 감지기에 그대로 다시 흘려 넣어 정답률을 확인
// 사용: node tools/replay-v2.js <swing-data.json> [accurate|fast]
'use strict';
const fs = require('fs');
const path = require('path');
const SwingV2 = require(path.join(__dirname, '../js/swing-v2.js'));
const D = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const mode = process.argv[3] || 'accurate';

function runCase(c, calib) {
  const det = new SwingV2({ mode }); if (calib) det.calib = calib;
  const out = []; det.onSwing = d => out.push(d);
  // 두 스트림을 시간순으로 합침
  const ev = c.motion.map(r => ['m', r]).concat(c.orient.map(o => ['o', o])).sort((a, b) => a[1][0] - b[1][0]);
  for (const [k, r] of ev) {
    if (k === 'o') det.orient(r[0], r[1], r[2], r[3]);
    else det.motion(r[0], r[1] == null ? null : [r[1], r[2], r[3]], [r[4], r[5], r[6]], [r[7], r[8], r[9]]);
  }
  det.motion(c.durationMs + 2000, [0, 0, 0], [0, 0, 9.8], [0, 0, 0]); // 남은 대기분 내보내기
  return out;
}
function match(c, dets) {
  return c.cues.map((cue, k) => {
    const end = k + 1 < c.cues.length ? c.cues[k + 1] - 300 : cue + 2200;
    const ds = dets.filter(d => d.peakT >= cue - 200 && d.peakT <= end);
    return { cue, ds };
  });
}

// 1) 보정: 가운데 케이스들의 '각 케이스 처음 3번'만 사용 (게임의 보정 단계와 같은 방식)
const refs = { up: [], down: [] };
for (const c of D.cases.filter(c => c.lateral === 'center')) {
  match(c, runCase(c, null)).slice(0, 3).forEach(m => { if (m.ds[0] && m.ds[0].scrH != null) refs[m.ds[0].d].push(m.ds[0].scrH); });
}
const calib = { up: SwingV2.circMean(refs.up), down: SwingV2.circMean(refs.down) };
console.log(`모드: ${mode} · 보정값: 올려 ${calib.up.toFixed(0)}° (n=${refs.up.length}), 내려 ${calib.down.toFixed(0)}° (n=${refs.down.length})`);

// 2) 전체 평가
let n = 0, one = 0, none = 0, extra = 0, okS = 0, okD = 0, okH = 0, all3 = 0; const lags = [];
const conf = {};
for (const c of D.cases) {
  let line = `  ${c.id.padEnd(18)}`;
  for (const m of match(c, runCase(c, calib))) {
    n++;
    if (!m.ds.length) { none++; line += ' [없음]'; continue; }
    if (m.ds.length === 1) one++; else extra += m.ds.length - 1;
    const d = m.ds[0]; lags.push(d.lagMs);
    const s = d.s === c.strength, v = d.d === c.vertical, h = d.h === c.lateral;
    okS += s; okD += v; okH += h; all3 += s && v && h;
    const key = `${c.vertical}:${c.lateral}->${d.h}`; conf[key] = (conf[key] || 0) + 1;
    line += ` [${s ? '○' : '×'}${v ? '○' : '×'}${h ? '○' : '×'}]${m.ds.length > 1 ? '+' + (m.ds.length - 1) : ''}`;
  }
  console.log(line);
}
const p = x => `${Math.round(x / n * 100)}%`;
console.log(`\n휘두름 ${n} · 정확히 1번 감지 ${p(one)} · 감지 못함 ${none} · 중복 ${extra}`);
console.log(`세기 ${p(okS)} · 위아래 ${p(okD)} · 좌우 ${p(okH)} · 셋 다 맞음 ${p(all3)}`);
lags.sort((a, b) => a - b);
console.log(`꼭짓점→발동 지연: 중앙 ${lags[lags.length >> 1]}ms · 90% ${lags[Math.floor(lags.length * 0.9)]}ms`);
console.log('좌우 혼동표:', JSON.stringify(conf));
