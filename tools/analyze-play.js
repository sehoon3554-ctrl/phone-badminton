// 실전 데이터 수집(collect.html) 기록 분석
//   node tools/analyze-play.js play-data-XXXX.json
// 1) 원본 센서를 js/swing-v2.js 감지기에 다시 넣어 지시(기술·포/백)와 비교
// 2) 좌우: 조준 방향(타점→목표 각도)과 화면 방향의 관계, 방향 센서 기준이 시간에 따라 도는지(드리프트)
const fs = require('fs'), path = require('path');
const SwingV2 = require(path.join(__dirname, '..', 'js', 'swing-v2.js'));
const j = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const DEG = Math.PI / 180, wrap = a => ((a + 540) % 360) - 180;
console.log(`기록: ${j.startedAt} ~ ${j.savedAt} · 손 ${j.hand} · 메모 "${j.note}"`);
console.log(`센서 ${j.motion.length}줄 · 방향 ${j.orient.length}줄 (절대 ${j.orientAbs ? j.orientAbs.length : 0}) · 지시 ${j.prompts.length} · 스윙 ${j.swings.length}`);

const useAbs = j.orientAbs && j.orientAbs.length > j.orient.length * 0.5;
const O = useAbs ? j.orientAbs : j.orient;
const det = new SwingV2({ mode: 'accurate' }); Object.assign(det.calib, (j.phone && j.phone.calib) || {});
const got = []; det.onSwing = d => got.push(d);
let oi = 0;
for (const r of j.motion) {
  while (oi < O.length && O[oi][0] <= r[0]) { det.orient(O[oi][0], O[oi][1], O[oi][2], O[oi][3]); oi++; }
  det.motion(r[0], r[1] == null ? null : [r[1], r[2], r[3]], [r[4], r[5], r[6]], [r[7], r[8], r[9]]);
}
const hits = j.swings.filter(w => w.result === 'hit' && w.prompt && w.from && !w.targetOnly);   // 목표만(실제 속도) 스윙은 기술 정답이 없음
const freeHits = j.swings.filter(w => w.result === 'hit' && w.targetOnly);
if (freeHits.length) console.log(`실제 속도(목표만) 스윙 ${freeHits.length}번 — 기술 정답 없음, 좌우·세기 분포만 참고`);
const others = j.swings.filter(w => w.result !== 'hit');
const near = t => got.find(d => Math.abs(d.peakT - t) < 60);
let found = 0, sideOk = 0, techOk = 0; const conf = {}, lat = [];
for (const w of hits) {
  const d = w.phone && w.phone.peakT ? near(w.phone.peakT) : null; if (!d) continue; found++;
  if (d.side === w.prompt.side) sideOk++;
  const t = SwingV2.badmintonTech(d, w.from.y, /Serve/.test(w.prompt.tech));
  if (t === w.prompt.tech) techOk++;
  (conf[w.prompt.tech] = conf[w.prompt.tech] || {})[t] = (conf[w.prompt.tech][t] || 0) + 1;
  if (d.scrH != null) lat.push({ t: d.peakT, aim: Math.atan2(w.prompt.target.z - w.from.z, w.prompt.target.x - w.from.x) / DEG, scrH: d.scrH });
}
console.log(`\n감지: 맞힌 스윙 ${found}/${hits.length} 다시 찾음 · 헛스윙/제자리 동작 중 아직 감지 ${others.filter(w => w.phone && near(w.phone.peakT)).length}/${others.length}`);
console.log(`포핸드/백핸드: ${sideOk}/${found} (${(sideOk / found * 100).toFixed(0)}%)`);
console.log(`기술: ${techOk}/${found} (${(techOk / found * 100).toFixed(0)}%)  [지시 → 판정]`);
for (const [k, v] of Object.entries(conf)) console.log('  ', k.padEnd(10), JSON.stringify(v));

// 좌우
const corr = (a, b) => { const n = a.length, ma = a.reduce((x, y) => x + y) / n, mb = b.reduce((x, y) => x + y) / n; let s = 0, sa = 0, sb = 0; for (let i = 0; i < n; i++) { s += (a[i] - ma) * (b[i] - mb); sa += (a[i] - ma) ** 2; sb += (b[i] - mb) ** 2; } return s / Math.sqrt(sa * sb); };
if (lat.length > 5) {
  const t0 = lat[0].t, seg = Math.ceil(lat.length / 6);
  const drift = [];
  for (let i = 0; i < lat.length; i += seg) { const a = lat.slice(i, i + seg).map(x => x.scrH); drift.push(`${((lat[i].t - t0) / 60000).toFixed(1)}분:${(Math.atan2(a.reduce((s, x) => s + Math.sin(x * DEG), 0), a.reduce((s, x) => s + Math.cos(x * DEG), 0)) / DEG).toFixed(0)}°`); }
  console.log(`\n좌우: 방향 센서 = ${useAbs ? '절대(나침반)' : '상대'} · 시간대별 평균 화면 방향 ${drift.join(' ')}`);
  console.log(`  (값이 크게 돌면 기준이 흘러가는 것 → 좌우 판정 불가)  조준각–화면방향 상관 ${corr(lat.map(x => x.aim), lat.map(x => x.scrH)).toFixed(2)}`);
}
