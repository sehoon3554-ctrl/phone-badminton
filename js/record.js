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
  const CASES = [];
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
    detector: 'v1 (게임 phone.js와 같은 로직): 가속도 크기>13×감도 시작, 꼭짓점 확정, 세기 22/34×감도, 위아래=수직속도 부호, 좌우=요 회전 ±25°, 쿨다운 350ms',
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
    detect(sample);
  }
  function onOrient(e) {
    if (rec) rec.orient.push([Math.round((performance.now() - rec.t0) * 10) / 10, r3(e.alpha), r3(e.beta), r3(e.gamma)]);
  }

  // ---------- 현재 감지기(v1) — 게임과 같은 로직, 결과만 기록 ----------
  const BASE = { trigger: 13, mid: 22, strong: 34 }, SENS = 1.4, YAW_T = 25;
  const grav = { x: 0, y: 0, z: 9.8 }; let gravInit = false;
  const buf = [];
  let st = 'idle', trigT = 0, peak = 0, up = null, cooldownUntil = 0;
  function detect(s) {
    const { now, gx, gy, gz } = s;
    if (!gravInit) { grav.x = gx; grav.y = gy; grav.z = gz; gravInit = true; }
    else if (st === 'idle') { const k = 0.08; grav.x += (gx - grav.x) * k; grav.y += (gy - grav.y) * k; grav.z += (gz - grav.z) * k; }
    let ax, ay, az;
    if (s.ax != null) { ax = s.ax; ay = s.ay; az = s.az; } else { ax = gx - grav.x; ay = gy - grav.y; az = gz - grav.z; }
    const mag = Math.hypot(ax, ay, az);
    buf.push([now, ax, ay, az, s.rx, s.ry, s.rz]);
    while (buf.length && now - buf[0][0] > 300) buf.shift();
    if (st === 'idle') {
      if (now > cooldownUntil && mag > BASE.trigger * SENS) {
        st = 'rising'; trigT = now; peak = mag;
        const gl = Math.hypot(grav.x, grav.y, grav.z) || 1;
        up = { x: grav.x / gl, y: grav.y / gl, z: grav.z / gl };
      }
    } else if (st === 'rising') {
      if (mag > peak) peak = mag;
      if (mag < peak * 0.75 || now - trigT > 120) fire(now);
    }
  }
  function fire(now) {
    let vz = 0, yaw = 0;
    for (let i = 1; i < buf.length; i++) {
      const [t, ax, ay, az, rx, ry, rz] = buf[i];
      if (t < trigT - 150) continue;
      const dt = (t - buf[i - 1][0]) / 1000;
      if (t >= trigT - 100) vz += (ax * up.x + ay * up.y + az * up.z) * dt;
      yaw += (rx * up.x + ry * up.y + rz * up.z) * dt;
    }
    const det = {
      s: peak >= BASE.strong * SENS ? 'strong' : peak >= BASE.mid * SENS ? 'mid' : 'weak',
      d: vz >= 0 ? 'up' : 'down',
      h: yaw > YAW_T ? 'left' : yaw < -YAW_T ? 'right' : 'center',
      peak: r3(peak), vz: r3(vz), yaw: r3(yaw),
      up: [r3(up.x), r3(up.y), r3(up.z)],
    };
    if (rec) {
      det.trigT = Math.round(trigT - rec.t0); det.fireT = Math.round(now - rec.t0);
      rec.detections.push(det);
      flash('#2b3a55');
    }
    st = 'idle'; cooldownUntil = now + 350;
  }

  // ---------- 케이스 진행 ----------
  let idx = 0;
  const done = new Set();
  function showCase() {
    const c = CASES[idx];
    $('progress').textContent = `케이스 ${idx + 1} / ${CASES.length} · 완료 ${done.size}`;
    $('caseName').textContent = `${LS[c.strength]} · ${LD[c.vertical]} · ${LH[c.lateral]}`;
    $('caseDesc').textContent = `${DESC[c.strength]}, ${DESC[c.vertical]}, ${DESC[c.lateral]}`;
    $('cue').textContent = ''; $('cueSub').textContent = `${data.settings.reps}번 휘두릅니다`;
    $('recBtn').disabled = false; $('redoBtn').disabled = true; $('nextBtn').disabled = true;
    $('result').textContent = '녹화하면 여기 현재 감지 결과가 나옵니다.';
  }

  $('recBtn').addEventListener('click', () => {
    const c = CASES[idx], reps = data.settings.reps;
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
      const ok = (d.s === r.strength ? '○' : '×') + (d.d === r.vertical ? '○' : '×') + (d.h === r.lateral ? '○' : '×');
      lines.push(`${k + 1}번: ${LS[d.s]}·${d.d === 'up' ? '올려' : '내려'}·${{ left: '왼', center: '가운데', right: '오른' }[d.h]}  [세기/위아래/좌우 ${ok}]  세기값 ${d.peak.toFixed(0)} 회전 ${d.yaw.toFixed(0)}°`);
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
