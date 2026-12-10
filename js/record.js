// 스윙 데이터 기록용 (폰 단독). 케이스별로 원시 센서값 + 신호 시각 + 현재 감지기 결과를 모아 JSON으로 저장.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const show = id => document.querySelectorAll('.screen').forEach(s => s.classList.toggle('on', s.id === id));

  const READY_MS = 3000, CUE_GAP_MS = 2500, TAIL_MS = 2000;
  const LS = { weak: '약', mid: '중', strong: '강' }, LD = { up: '올려치기 ↑', down: '내려치기 ↓' }, LH = { left: '← 왼쪽', center: '가운데', right: '오른쪽 →' };
  const DESC = {
    up: '아래에서 위로 걷어올리듯 (높이 띄우는 공)',
    down: '위에서 아래로 내려찍듯 (낮고 빠른 공)',
    left: '왼쪽으로 보내려는 느낌으로', center: '정면으로 똑바로', right: '오른쪽으로 보내려는 느낌으로',
    weak: '살살', mid: '보통 세기', strong: '세게',
  };
  // 앞의 두 개는 '정면 보정'(좌우 판정 기준) — 게임 시작 때와 같은 절차
  const CASES = [
    { id: 'calib-up', strength: 'mid', vertical: 'up', lateral: 'center', calib: true },
    { id: 'calib-down', strength: 'mid', vertical: 'down', lateral: 'center', calib: true },
  ];
  for (const v of ['up', 'down']) for (const h of ['left', 'center', 'right']) for (const s of ['weak', 'mid', 'strong'])
    CASES.push({ id: `${s}-${v}-${h}`, strength: s, vertical: v, lateral: h });

  const data = {
    format: 'phone-badminton-swing-data', version: 1,
    createdAt: new Date().toISOString(),
    device: { ua: navigator.userAgent, screen: [screen.width, screen.height], dpr: devicePixelRatio },
    settings: {},
    motionCols: ['t', 'ax', 'ay', 'az', 'gx', 'gy', 'gz', 'rx', 'ry', 'rz'],
    motionNote: 'a=중력 뺀 가속도(m/s², 기기가 안 주면 null), g=중력 포함 가속도, r=회전속도(도/초) x=beta y=gamma z=alpha. t=녹화 시작 기준 ms',
    orientCols: ['t', 'alpha', 'beta', 'gamma'],
    detector: 'v2 (js/swing-v2.js, 정확 모드). detections의 trigT=꼭짓점 시각, vz=지구 기준 수직속도, yaw=보정 기준 좌우각',
    calib: null,
    cases: [],
  };

  // ---------- 시작 ----------
  let audio = null, wakeLock = null;
  $('startBtn').addEventListener('click', async () => {
    try {
      if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
        const r = await DeviceMotionEvent.requestPermission();
        if (r === 'denied') { $('msg').textContent = '동작 센서 권한이 거부됐어요. 설정에서 허용 후 새로고침하세요.'; return; }
      }
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        try { await DeviceOrientationEvent.requestPermission(); } catch (e) {}
      }
    } catch (e) { console.warn(e); }
    try { audio = new (window.AudioContext || window.webkitAudioContext)(); await audio.resume(); } catch (e) {}
    addEventListener('devicemotion', onMotion);
    addEventListener('deviceorientation', onOrient);
    keepAwake();
    data.settings = { hand: $('hand').value, note: $('note').value, reps: +$('reps').value, sens: 1.4,
      readyMs: READY_MS, cueGapMs: CUE_GAP_MS, tailMs: TAIL_MS };
    setTimeout(() => {
      if (!motionCount) { $('msg').textContent = '센서 값이 안 들어와요. HTTPS 주소인지, 폰 브라우저인지 확인하세요.'; return; }
      show('s2'); showCase();
    }, 700);
  });

  async function keepAwake() {
    try { if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {}
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && wakeLock) keepAwake(); });

  function beep() {
    if (navigator.vibrate) navigator.vibrate(60);
    if (!audio) return;
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = 1000; g.gain.value = 0.25;
    o.connect(g); g.connect(audio.destination);
    o.start(); o.stop(audio.currentTime + 0.08);
  }
  function flash(col) { document.body.style.background = col; setTimeout(() => { document.body.style.background = '#1d2330'; }, 150); }

  // ---------- 센서 수신 ----------
  let motionCount = 0, rec = null;   // rec: 녹화 중인 케이스
  const r3 = v => v == null ? null : Math.round(v * 1000) / 1000;

  function onMotion(e) {
    motionCount++;
    const now = performance.now();
    const la = e.acceleration || {}, g = e.accelerationIncludingGravity || {}, rr = e.rotationRate || {};
    const sample = { now, ax: la.x, ay: la.y, az: la.z, gx: g.x || 0, gy: g.y || 0, gz: g.z || 0, rx: rr.beta || 0, ry: rr.gamma || 0, rz: rr.alpha || 0 };
    if (rec) {
      rec.motion.push([Math.round((now - rec.t0) * 10) / 10, r3(la.x), r3(la.y), r3(la.z), r3(sample.gx), r3(sample.gy), r3(sample.gz), r3(sample.rx), r3(sample.ry), r3(sample.rz)]);
      if (e.interval) rec.interval = e.interval;
    }
    det.motion(now, la.x != null ? [la.x, la.y, la.z] : null, [sample.gx, sample.gy, sample.gz], [sample.rx, sample.ry, sample.rz]);
  }
  function onOrient(e) {
    det.orient(performance.now(), e.alpha, e.beta, e.gamma);
    if (rec) rec.orient.push([Math.round((performance.now() - rec.t0) * 10) / 10, r3(e.alpha), r3(e.beta), r3(e.gamma)]);
  }

  // ---------- 감지기 v2 (게임과 같은 js/swing-v2.js) ----------
  const det = new SwingV2({ mode: 'accurate' });
  det.onSwing = d => {
    if (!rec) return;
    rec.detections.push({ s: d.s, d: d.d, h: d.h, peak: r3(d.peak), vz: r3(d.vUp), yaw: d.lat == null ? null : r3(d.lat), scrH: d.scrH == null ? null : r3(d.scrH),
      trigT: Math.round(d.peakT - rec.t0), fireT: Math.round(d.fireT - rec.t0), lagMs: d.lagMs });
    flash('#2b3a55');
  };

  // ---------- 케이스 진행 ----------
  let idx = 0;
  const done = new Set();
  function showCase() {
    const c = CASES[idx];
    $('progress').textContent = `케이스 ${idx + 1} / ${CASES.length} · 완료 ${done.size}`;
    $('caseName').textContent = c.calib ? `정면 보정 · ${LD[c.vertical]}` : `${LS[c.strength]} · ${LD[c.vertical]} · ${LH[c.lateral]}`;
    $('caseDesc').textContent = `${DESC[c.strength]}, ${DESC[c.vertical]}, ${DESC[c.lateral]}`;
    $('cue').textContent = ''; $('cueSub').textContent = c.calib ? '정면 보정: 노트북 쪽 정면으로 3번 (좌우 기준)' : `${data.settings.reps}번 휘두릅니다`;
    $('recBtn').disabled = false; $('redoBtn').disabled = true; $('nextBtn').disabled = true;
    $('result').textContent = '녹화하면 여기 현재 감지 결과가 나옵니다.';
  }

  $('recBtn').addEventListener('click', () => {
    const c = CASES[idx], reps = c.calib ? 3 : data.settings.reps;
    $('recBtn').disabled = true; $('skipBtn').disabled = true; $('saveNowBtn').disabled = true;
    rec = { ...c, recordedAt: new Date().toISOString(), t0: performance.now(), cues: [], motion: [], orient: [], detections: [], interval: null };
    const timers = [];
    const at = (ms, fn) => timers.push(setTimeout(fn, ms));
    $('cue').textContent = '가만히'; $('cueSub').textContent = '준비 자세로 멈춰 있기';
    for (let k = 1; k <= 3; k++) at(READY_MS - k * 1000, () => { $('cue').textContent = String(k); });
    for (let i = 0; i < reps; i++) {
      at(READY_MS + i * CUE_GAP_MS, () => {
        rec.cues.push(Math.round(performance.now() - rec.t0));
        beep(); flash('#3d6b4a');
        $('cue').textContent = '휘둘러!'; $('cueSub').textContent = `${i + 1} / ${reps}`;
      });
      at(READY_MS + i * CUE_GAP_MS + 700, () => { $('cue').textContent = '·'; });
    }
    at(READY_MS + (reps - 1) * CUE_GAP_MS + TAIL_MS, finishCase);
  });

  function finishCase() {
    const r = rec; rec = null;
    delete r.t0;
    r.durationMs = r.motion.length ? r.motion[r.motion.length - 1][0] : 0;
    r.sampleHz = r.durationMs ? Math.round(r.motion.length / (r.durationMs / 1000)) : 0;
    const i = data.cases.findIndex(x => x.id === r.id);
    if (i >= 0) data.cases[i] = r; else data.cases.push(r);
    done.add(r.id);
    if (r.calib) {
      const hs = r.cues.map(cue => r.detections.find(d => d.trigT >= cue - 200 && d.trigT <= cue + 1500 && d.d === r.vertical && d.scrH != null)).filter(Boolean).map(d => d.scrH);
      if (hs.length) { det.calib[r.vertical] = SwingV2.circMean(hs); data.calib = Object.assign({}, det.calib); }
    }
    $('cue').textContent = '끝'; $('cueSub').textContent = '';
    $('result').textContent = summarize(r);
    $('progress').textContent = `케이스 ${idx + 1} / ${CASES.length} · 완료 ${done.size}`;
    $('redoBtn').disabled = false; $('nextBtn').disabled = false; $('skipBtn').disabled = false; $('saveNowBtn').disabled = false;
    try { localStorage.setItem('pbSwingBackupMeta', JSON.stringify({ at: Date.now(), done: [...done] })); } catch (e) {}
  }

  // 녹화 직후 요약: 신호별로 가장 가까운 감지, 신호와 무관한 감지(= 중복/오감지)
  function summarize(r) {
    const lines = [`감지 ${r.detections.length}번 / 휘두른 횟수 ${r.cues.length}번 · 센서 ${r.sampleHz}Hz`];
    const used = new Set();
    r.cues.forEach((cue, k) => {
      const cands = r.detections.map((d, j) => ({ d, j })).filter(({ d }) => d.trigT >= cue - 200 && d.trigT <= cue + 1500);
      if (!cands.length) { lines.push(`${k + 1}번: 감지 안 됨`); return; }
      const first = cands[0]; used.add(first.j);
      const d = first.d;
      const ok = r.calib ? (d.d === r.vertical ? '위아래○' : '위아래×') : (d.s === r.strength ? '○' : '×') + (d.d === r.vertical ? '○' : '×') + (d.yaw == null ? '-' : d.h === r.lateral ? '○' : '×');
      lines.push(`${k + 1}번: ${LS[d.s]}·${d.d === 'up' ? '올려' : '내려'}·${{ left: '왼', center: '가운데', right: '오른' }[d.h]}  [세기/위아래/좌우 ${ok}]  세기값 ${d.peak.toFixed(0)} 좌우각 ${d.yaw == null ? '-' : d.yaw.toFixed(0) + '°'}`);
      cands.slice(1).forEach(({ d: e, j }) => { used.add(j); lines.push(`   ↳ 중복 감지 +${e.trigT - d.trigT}ms (세기값 ${e.peak.toFixed(0)})`); });
    });
    const stray = r.detections.filter((_, j) => !used.has(j));
    if (stray.length) lines.push(`신호와 상관없는 감지 ${stray.length}번`);
    return lines.join('\n');
  }

  $('redoBtn').addEventListener('click', showCase);
  $('nextBtn').addEventListener('click', nextCase);
  $('skipBtn').addEventListener('click', nextCase);
  function nextCase() {
    for (let k = 1; k <= CASES.length; k++) {
      const j = (idx + k) % CASES.length;
      if (!done.has(CASES[j].id)) { idx = j; showCase(); return; }
    }
    finishAll();
  }
  function finishAll() {
    show('s3');
    const n = data.cases.reduce((a, c) => a + c.cues.length, 0), m = data.cases.reduce((a, c) => a + c.detections.length, 0);
    $('summary').textContent = `케이스 ${data.cases.length}개 · 휘두른 횟수 ${n}번 · 감지 ${m}번`;
  }

  // ---------- 저장 ----------
  function fileName() {
    const d = new Date(), p = n => String(n).padStart(2, '0');
    return `swing-data-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;
  }
  function makeBlob() { data.savedAt = new Date().toISOString(); return new Blob([JSON.stringify(data)], { type: 'application/json' }); }
  function download() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(makeBlob()); a.download = fileName();
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  $('saveBtn').addEventListener('click', download);
  $('saveNowBtn').addEventListener('click', download);
  $('shareBtn').addEventListener('click', async () => {
    const file = new File([makeBlob()], fileName(), { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: '스윙 데이터' }); } catch (e) {}
    } else { alert('이 브라우저는 파일 공유를 지원하지 않아요. 「파일 저장」을 써 주세요.'); }
  });
  addEventListener('beforeunload', e => { if (data.cases.length) { e.preventDefault(); e.returnValue = ''; } });

  window.__rec = { data, CASES };
})();
