// 운동화 바닥 끽끽 소리 (판단은 경기장 화면, 소리는 경기장 또는 라켓: 메뉴 '소리 나는 곳'). 실제 녹음: Freesound CC0 (assets/sounds/CREDITS.txt)
// game3d.js의 update()가 매 프레임 PBSqueak.tick(dt, gameT, me, ai, sh, sndCtx)를 부름. 선수 속도(vx, vz)만 보고 판단:
//   stop: 빠르게 달리다(최고 속도 ≥ STOP_V) 짧은 시간 안에 거의 멈춤 → 네트 앞 런지·급정지
//   cut : 빠르게 달리던 방향(≥ CUT_V)과 반대쪽으로 다시 달려 나감 → 급한 방향 전환
//   dive: 몸을 던지는 순간(디딤발)
// 실제 경기처럼 랠리마다 가장 거친 몇 번만: 선수별 쿨다운 + 세기에 따른 확률 + 둘 사이 최소 간격.
// 소리는 타격음(hitsound.js)과 같은 AudioContext·같은 체육관 울림(켜져 있을 때). 컨텍스트가 없으면(녹화 모드 등, 타격음도 안 나는 곳) 판단만 하고 소리는 안 냄.
window.PBSqueak = (() => {
  const base = new URL('../assets/sounds/', document.currentScript ? document.currentScript.src : location.href);
  const FILES = Array.from({ length: 10 }, (_, i) => `squeak_${String(i + 1).padStart(2, '0')}.mp3?v=20261211sq`);
  // 12-11 사용자 플레이: '끽 소리가 좀 더 자주 나야겠다' → 문턱 속도·쿨다운·감쇠를 풀어 약 2배로
  const CFG = {
    STOP_V: 2.6,      // 이 속도(m/s) 이상으로 달리다 멈춰야 급정지
    STOP_END: 0.9,    // 최고 속도에서 이만큼 아래로 떨어지면 멈춘 것으로 봄
    STOP_WIN: 0.55,   // 최고 속도 → 멈춤까지 걸린 시간(초) 한도 (천천히 서는 건 소리 없음)
    CUT_V: 2.2,       // 방향 전환: 먼저 달리던 속도
    CUT_V2: 1.6,      // 방향 전환: 반대쪽으로 다시 붙은 속도
    CUT_DOT: -0.35,   // 두 방향의 코사인(이보다 작으면 꺾음, -1 = 정반대)
    CUT_WIN: 0.7,     // 먼저 달린 때부터 이 시간 안에 꺾어야 함
    COOL: 1.1,        // 선수별 쿨다운(초)
    GAP: 0.3,         // 두 선수 소리 사이 최소 간격
    DECAY: 0.72,       // 한 랠리에서 이미 난 횟수만큼 확률을 이 비율로 줄임 (긴 랠리에도 몇 번만)
    GAIN: 0.2,
    STOP_P: 0.5,      // 급정지·방향 전환 소리 확률 배율 (12-12 사용자: 많아서 절반으로)
    // 발 디딜 때마다(12-11 사용자: '사뿐사뿐 걷는 게 아니면 발 닿을 때마다 다 소리 나게'):
    STEP_V: 1.3,      // 최근 0.3초 최고 속도가 이 이상인 채로 발을 디디면 끽 (그보다 느리면 사뿐 → 소리 없음)
    STEP_P: 0.22,     // 그때 날 확률 (12-12 사용자: 너무 많아 절반으로 ×2번 → 0.9 → 0.45 → 0.22)
    STEP_GAP: 0.14,   // 같은 선수 발소리 최소 간격(초)
    STEP_GAIN: 0.65,  // 보통 발 디딤은 급정지·방향 전환보다 조금 작게 (빠를수록 커짐)        // 가까운 선수 기본 볼륨 (타격음 0.6~1.0보다 확실히 작게)
  };
  let ctx = null, bank = null, loading = null, lastAny = -9, nRally = 0;
  const st = new Map();   // 선수 객체 → 상태
  const log = [];         // 판단 기록(검증용): { t, who, kind, v, p, played }
  function load(actx) {
    ctx = actx;
    if (loading) return loading;
    loading = Promise.all(FILES.map(f => fetch(new URL(f, base)).then(r => r.arrayBuffer())
      .then(b => new Promise((ok, no) => { const pr = ctx.decodeAudioData(b, ok, no); if (pr && pr.catch) pr.catch(() => {}); })).catch(() => null)))
      .then(a => { bank = a.filter(Boolean); }).catch(() => { loading = null; });
    return loading;
  }
  function play(o, isMe, p, gm = 1) {
    if (!api.vol) return false;   // 설정에서 '끔'이면 소리 없음
    // 거리: 카메라(내 코트 뒤, x≈-2.6)에서 멀수록 작게. 상대 선수는 대략 절반
    const d = Math.hypot(o.x + 2.6, 3.3), far = Math.min(1, 6 / d);
    const gain = CFG.GAIN * gm * far * (0.7 + 0.3 * p) * (0.8 + Math.random() * 0.25);
    const pan = Math.max(-0.5, Math.min(0.5, (o.z || 0) / 3.05 * 0.45));   // +z = 화면 오른쪽
    if (api.route && api.route(gain, pan) === false) return 'racket';   // 소리 나는 곳(game3d.js): 라켓에서만이면 라켓으로 보내고 화면에선 안 냄
    return api.out(gain, pan);   // api.out: 시험에서 감쌀 수 있게
  }
  // 실제 재생: gain(크기 설정 곱하기 전), pan(-0.5~0.5). 라켓(phone.js)도 경기장이 보낸 {t:'snd', k:'step'}을 받아 이걸 부름
  function out(gain, pan = 0) {
    if (!ctx || !bank || !bank.length || ctx.state !== 'running' || !api.vol) return false;
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = bank[Math.floor(Math.random() * bank.length)];
    src.playbackRate.value = 0.92 + Math.random() * 0.16;   // ±8%
    g.gain.value = api.vol * gain;
    let node = src.connect(g);
    if (ctx.createStereoPanner && pan) { const pn = ctx.createStereoPanner(); pn.pan.value = pan; node = node.connect(pn); }
    node.connect(ctx.destination);
    if (window.PBHitSound && PBHitSound.roomSend) PBHitSound.roomSend(ctx, node, 0.7);   // 같은 체육관 울림, 타격음보다 조금 덜
    src.start();
    return true;
  }
  function fire(o, isMe, kind, v, p, t) {
    const s = st.get(o);
    if (t - s.last < CFG.COOL || t - lastAny < CFG.GAP || t - (s.lastStep || -9) < 0.08) return;   // 방금 발 디딤 소리와 겹치지 않게
    const ok = Math.random() < CFG.STOP_P * p * Math.pow(CFG.DECAY, nRally);
    if (!ok) { s.last = t - CFG.COOL * 0.5; return; }   // 안 난 것도 짧게 쉼 (같은 동작에서 다시 시도 안 함)
    s.last = t; lastAny = t; nRally++;
    const played = play(o, isMe, p);
    log.push({ t: +t.toFixed(3), who: isMe ? 'me' : 'ai', kind, v: +v.toFixed(2), p: +p.toFixed(2), played });
    if (log.length > 500) log.shift();
  }
  function track(o, isMe, dt, t, live) {
    let s = st.get(o);
    if (!s) st.set(o, s = { last: -9, pk: null, run: null, dive: null });
    if (o.dive && o.dive !== s.dive) {   // 몸을 던지는 순간
      s.dive = o.dive;
      if (live) fire(o, isMe, 'dive', 0, 0.6, t);
    }
    if (!o.dive) s.dive = null;
    const vx = o.vx || 0, vz = o.vz || 0, v = Math.hypot(vx, vz);
    if (!live || o.walkBack || o.dive) { s.pk = s.run = null; return; }
    // 급정지: 최근 최고 속도와 그 시각
    if (!s.pk || v >= s.pk.v || t - s.pk.t > CFG.STOP_WIN) s.pk = { v, t, ux: v > 0 ? vx / v : 0, uz: v > 0 ? vz / v : 0 };   // 너무 천천히 줄어든 건 버림
    if (s.pk.v >= CFG.STOP_V && v < CFG.STOP_END && t - s.pk.t <= CFG.STOP_WIN) {
      const p = Math.min(0.85, 0.25 + 0.3 * (s.pk.v - CFG.STOP_V));
      const gx = o.tx - o.x, gz = o.tz - o.z, gd = Math.hypot(gx, gz);   // 멈추고 반대로 다시 가는 중이면 방향 전환으로 기록
      fire(o, isMe, gd > 0.3 && (gx * s.pk.ux + gz * s.pk.uz) / gd < CFG.CUT_DOT ? 'cut' : 'stop', s.pk.v, p, t); s.pk = null; s.run = null;
    }
    // 방향 전환: 먼저 빠르게 달린 방향(run) 기억 → 반대쪽 속도가 붙으면
    if (v >= CFG.CUT_V && (!s.run || v >= s.run.v * 0.9 && (vx * s.run.ux + vz * s.run.uz) / v > 0.7)) s.run = { v, t, ux: vx / v, uz: vz / v };
    if (s.run && t - s.run.t > CFG.CUT_WIN) s.run = null;
    if (s.run && v >= CFG.CUT_V2 && (vx * s.run.ux + vz * s.run.uz) / v < CFG.CUT_DOT) {
      const p = Math.min(0.85, 0.3 + 0.25 * (s.run.v - CFG.CUT_V) + 0.15 * (v - CFG.CUT_V2));
      fire(o, isMe, 'cut', s.run.v, p, t); s.run = null;
    }
  }
  // 발 디딤: 선수 모델(athlete.js)의 발 진행도 ft[i]가 1 미만 → 1이 되는 순간 = 발이 바닥에 닿음
  function steps(o, isMe, ath, t, live) {
    const s = st.get(o); if (!s || !ath || !ath.joints) return;
    const v = Math.hypot(o.vx || 0, o.vz || 0);
    s.vMax = (s.vMax || []).filter(x => t - x[0] < 0.3); s.vMax.push([t, v]);
    const vm = Math.max(...s.vMax.map(x => x[1]));
    const ft = ath.joints().ft, prev = s.ft || ft; s.ft = ft.slice();
    if (!live || o.walkBack || o.dive) return;
    for (let i = 0; i < 2; i++) {
      if (!(prev[i] < 1 && ft[i] >= 1)) continue;
      if (vm < CFG.STEP_V || t - (s.lastStep || -9) < CFG.STEP_GAP || t - s.last < 0.12) continue;
      s.lastStep = t;
      if (Math.random() > CFG.STEP_P) continue;
      const p = Math.min(1, 0.35 + 0.3 * (vm - CFG.STEP_V));
      const played = play(o, isMe, p, CFG.STEP_GAIN * (0.75 + 0.25 * p));
      log.push({ t: +t.toFixed(3), who: isMe ? 'me' : 'ai', kind: 'step', v: +vm.toFixed(2), p: +p.toFixed(2), played });
      if (log.length > 500) log.shift();
    }
  }
  function tick(dt, t, me, ai, sh, actx) {
    if (actx && actx !== ctx) load(actx);
    if (!(dt > 0)) return;
    const live = !!sh && /^(toAI|toMe|landing|dead)$/.test(sh.state);   // 서브 준비·결과 화면에선 안 남
    if (!live) nRally = 0;
    track(me, true, dt, t, live); track(ai, false, dt, t, live);
    const A = globalThis.__athletes || [];   // [0] 남색(나), [1] 노랑(상대): game3d.js에서 만든 순서
    steps(me, true, A[0], t, live); steps(ai, false, A[1], t, live);
  }
  const api = { tick, load, out, log, CFG, vol: 1, route: null, get ready() { return !!bank; } };   // route: 경기장이 정하는 '소리 나는 곳'   // vol: 메뉴 '신발 소리' (0 끔 · 0.5 작게 · 1 보통 · 1.5 크게)
  return api;
})();
