// 폰 쪽: 라켓. 센서로 스윙을 감지해서 노트북으로 보냄.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const statusEl = $('status'), startBtn = $('start'), live = $('live'), big = $('big'), bar = $('bar'), info = $('info');
  const hero = $('hero'), headline = $('headline'), sub = $('sub'), warnEl = $('warn');

  // ---------- 화면: 확대·스크롤 막기 ----------
  // iOS는 user-scalable=no를 무시하므로 핀치·두 번 탭 확대를 직접 막음. 진단 패널 안에서만 스크롤 허용
  document.addEventListener('gesturestart', e => e.preventDefault());
  document.addEventListener('dblclick', e => e.preventDefault());
  document.addEventListener('touchmove', e => { if (e.touches.length > 1 || !e.target.closest('#sheet')) e.preventDefault(); }, { passive: false });

  // 안내·오류 띠 (예전 #msg). 빈 문자열이면 숨김
  const msg = {
    set textContent(t) { warnEl.textContent = t; warnEl.classList.toggle('hidden', !t); },
    get textContent() { return warnEl.textContent; },
  };

  // 연결 상태 표시: 위쪽 알약 + 시작 전 큰 제목
  function setConn(state) {
    const S = {
      wait: { cls: 'busy', tag: 'PHONE RACKET', pill: '연결 중', head: '연결 중…', sub: '' },
      ok:   { cls: 'ok', tag: 'READY', pill: '연결됨', head: '연결됨', sub: '폰을 라켓처럼 쥐고 시작하세요' },
      lost: { cls: 'lost busy', tag: 'PHONE RACKET', pill: '다시 연결 중', head: '다시 연결 중…', sub: '' },
      off:  { cls: 'lost', tag: 'PHONE RACKET', pill: '연결 끊김', head: '연결 끊김', sub: '' },
      noid: { cls: 'lost', tag: 'NO LINK', pill: '연결 안 됨', head: 'QR 코드로 접속하세요', sub: '경기장 화면의 QR 코드를 폰 카메라로 찍어 주세요' },
      // 경기장 화면을 못 찾음 (12-12 사용자: 제목은 '연결 중…', 버튼은 회색 '시작하기'로 어긋났음)
      nohost: { cls: 'lost', tag: 'NO SIGNAL', pill: '못 찾음', head: '경기장 화면을 못 찾았어요', sub: '노트북의 경기장 화면이 켜져 있는지 확인하고 다시 연결을 눌러 주세요. 그동안 계속 찾고 있어요.' },
    }[state];
    // 연결 상태 클래스만 바꿈 (live·paused 같은 다른 상태는 그대로)
    document.body.classList.remove('busy', 'ok', 'lost'); document.body.classList.add(...S.cls.split(' '));
    statusEl.textContent = S.pill + (state === 'ok' && slotName ? ' ' + slotName : ''); headline.textContent = S.head + (state === 'ok' && slotName ? ' ' + slotName : ''); sub.textContent = S.sub; $('heroTag').textContent = S.tag;
    // 시작 전 버튼: 못 찾으면 '다시 연결'(누를 수 있음), 찾는 중이면 회색 '연결 중', 연결되면 '시작하기'
    if (state === 'nohost') { startBtn.disabled = false; startBtn.dataset.retry = '1'; startBtn.textContent = '다시 연결'; }
    else if (state !== 'ok') { delete startBtn.dataset.retry; startBtn.disabled = true; startBtn.textContent = state === 'noid' ? '시작하기' : '연결 중'; }
    else { delete startBtn.dataset.retry; startBtn.disabled = false; startBtn.textContent = '시작하기'; }
    // 경기 중 끊김: 큰 글씨 대신 '연결 끊김, 다시 붙는 중' + 경고 띠 (body.lost.live, CSS)
    if ((state === 'lost' || state === 'nohost') && started) msg.textContent = state === 'nohost' ? '경기장 화면을 못 찾았어요. 노트북의 게임 화면이 켜져 있는지 확인해 주세요.' : '경기장 화면과 연결이 끊겼어요. 폰 화면을 켠 채로 기다리면 저절로 다시 연결돼요.';
  }

  const hostId = location.hash.slice(1);
  if (!hostId) { setConn('noid'); startBtn.classList.add('hidden'); return; }
  // 2인 대전: 폰마다 고유 id(이 폰 localStorage)를 연결할 때 보냄 → 끊겼다 다시 붙어도 같은 자리(P1/P2). ?p=1·2는 QR로 고른 자리
  let pid = null; try { pid = localStorage.getItem('pbPid'); if (!pid) { pid = 'ph-' + Math.random().toString(36).slice(2, 10); localStorage.setItem('pbPid', pid); } } catch (e) {}
  const wantSlot = +(new URLSearchParams(location.search).get('p') || 0);
  let slotName = '';   // 'P1 남색' / 'P2 라임' (2인), '쉬는 중'(1인 모드의 두 번째 폰)

  // ---------- 연결 ----------
  // 끊김 원인 확인용 기록: 진단 패널에 최근 연결 이벤트 표시
  const netLog = [];
  function nlog(t) { const d = new Date(); netLog.push(`${d.toTimeString().slice(0, 8)} ${t}`); if (netLog.length > 30) netLog.shift(); $('netlog').textContent = netLog.join('\n'); }
  document.addEventListener('visibilitychange', () => nlog(document.visibilityState === 'visible' ? '화면 다시 보임' : '화면 가려짐(다른 앱/잠금) — 연결이 끊길 수 있음'));

  let peer, conn = null, started = false, lastRecv = 0, tries = 0;
  let stopped = false, pendingSwap = false;   // stopped: 끊김·바뀜 → 다시 붙지 않음, pendingSwap: 경기장 화면이 바꿀지 묻는 중
  const isOpen = () => conn && conn.open;
  function connect() {
    if (isOpen()) return;                       // 이미 연결돼 있으면 새로 만들지 않음 (예전: 오류마다 새 연결 → 노트북이 옛 연결을 끊어서 깜빡임)
    if (!peer || peer.destroyed) {
      peer = new Peer({ debug: 1 });
      peer.on('open', () => { nlog('중계 서버 접속'); openConn(); });
      peer.on('error', err => {
        nlog('오류: ' + err.type);
        if (!isOpen() && !stopped) {
          if (err.type === 'peer-unavailable') { setConn('nohost'); if (!started) msg.textContent = ''; }
          else msg.textContent = '연결 오류: ' + err.type;
          retry();
        }
      });
      peer.on('disconnected', () => { nlog('중계 서버 끊김(게임 연결은 유지)'); setTimeout(() => { try { if (!peer.destroyed && peer.disconnected) peer.reconnect(); } catch (e) {} }, 1000); });
    } else if (!peer.disconnected) openConn();
    else { try { peer.reconnect(); } catch (e) {} retry(); }
  }
  function openConn() {
    if (isOpen() || stopped) return;
    const c = peer.connect(hostId, { serialization: 'json', reliable: false, metadata: { pid, p: wantSlot } });
    conn = c;
    c.on('open', () => {
      tries = 0; lastRecv = performance.now(); nlog('경기장 화면과 연결됨');
      msg.textContent = '';
      setConn('ok');
      send({ t: 'hello', live: started });   // 경기장 화면에 이 폰이 이미 시작했는지 알림 (새 라켓이면 시작할 때까지 경기 멈춤)
      calSent = null; sendCal();   // 다시 붙으면 보정 상태 다시 알림
      if (started) startBtn.style.display = 'none';
    });
    c.on('data', d => { lastRecv = performance.now(); onData(d); });
    c.on('close', () => { if (conn === c) { conn = null; nlog('연결 닫힘'); if (stopped) return; setConn('lost'); retry(); } });
    c.on('error', e => nlog('연결 오류: ' + (e && e.type || e)));
  }
  let retryTimer = null;
  function retry() {   // 1, 2, 4, 8초 간격으로 다시 시도
    clearTimeout(retryTimer); const wait = Math.min(8000, 1000 * 2 ** tries++);
    retryTimer = setTimeout(connect, wait);
  }
  // 노트북은 0.5초마다 ping을 보냄. 4초 넘게 아무것도 안 오면 연결이 멈춘 것 → 닫고 다시 연결
  setInterval(() => {
    if (isOpen() && !pendingSwap && performance.now() - lastRecv > 4000) { nlog('4초간 응답 없음 → 다시 연결'); const c = conn; conn = null; setConn('lost'); try { c.close(); } catch (e) {} retry(); }
  }, 1000);
  // ---- 라켓 바꾸기·끊기 (12-12 사용자) ----
  //   결과 중심 문구 (12-12 사용자): 이 폰이 지금 어떤 상태인지 + 다음 할 일
  const GATE = {
    wait: ['바꿀지 묻는 중', "경기장 화면에서 '바꾸기'를 누르면 이 폰이 라켓이 돼요"],
    swap: ['다른 폰이 라켓이 됐어요', '이 폰은 쉬어도 돼요. 다시 쓰려면 다시 연결을 누르세요.'],
    no: ['원래 라켓을 계속 써요', '이 폰은 연결 안 됐어요. 바꾸려면 다시 연결을 누른 뒤 경기장 화면에서 바꾸기를 고르세요.'],
    drop: ['경기장 화면에서 연결을 끊었어요', '다시 쓰려면 다시 연결을 누르세요.'],
    self: ['라켓 연결을 끊었어요', '다시 쓰려면 다시 연결을 누르세요.'],
    full: ['라켓 자리가 다 찼어요', '경기장에 라켓 2개가 이미 연결돼 있어요. 한 사람이 연결을 끊은 뒤 다시 연결을 누르세요.'],
  };
  function gate(k) {
    const g = $('gate'); g.classList.toggle('hidden', !k); if (!k) return;
    const [h, t] = GATE[k] || GATE.self; $('gateHead').textContent = h; $('gateSub').textContent = t;
    g.classList.toggle('wait', k === 'wait'); $('gateBtn').classList.toggle('hidden', k === 'wait');
  }
  function stopLink(why) {   // 다시 붙지 않음 (이전: 끊기면 1초 뒤 다시 붙어 다른 폰과 자리를 뺏고 뺏겼음)
    stopped = true; pendingSwap = false; clearTimeout(retryTimer); nlog('연결 끝: ' + (why || 'self'));
    const c = conn; conn = null; setTimeout(() => { try { c && c.close(); } catch (e) {} }, 300);
    setConn('off'); gate(why || 'self'); pillMenu(false);
  }
  const pillEl = $('pill');
  function pillMenu(on) { const was = !$('pillMenu').classList.contains('hidden'); $('pillMenu').classList.toggle('hidden', !on); pillEl.setAttribute('aria-expanded', on); if (on && !was) $('dropBtn').focus({ preventScroll: true }); }   // 열면 '라켓 연결 끊기'에 포커스
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('pillMenu').classList.contains('hidden')) { pillMenu(false); pillEl.focus(); } });   // Esc로 닫고 알약으로
  pillEl.addEventListener('click', e => { e.stopPropagation(); pillMenu(isOpen() && !pendingSwap && $('pillMenu').classList.contains('hidden')); });
  document.addEventListener('click', e => { if (!e.target.closest('#pillMenu, #pill')) pillMenu(false); });
  $('dropBtn').addEventListener('click', () => { send({ t: 'bye' }); stopLink('self'); });
  $('gateBtn').addEventListener('click', () => location.reload());
  setConn('wait');
  connect();

  // ---- 손맛: 기술별 진동 + 타구음 ----
  // 세게(스매시·클리어·리프트·롱서브) → 길고 큰 진동 + 큰 '팡' 소리, 약하게(드롭·헤어핀·숏서브) → 짧고 작은 '톡'
  const POWER = { smash: 1.0, clear: 0.8, lift: 0.75, longServe: 0.75, drive: 0.55, push: 0.45, drop: 0.2, hairpin: 0.12, shortServe: 0.15 };
  let actx = null;
  function unlockAudio() {
    try { if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); window.PBHitSound && PBHitSound.load(actx); } catch (e) {}
  }
  addEventListener('touchstart', unlockAudio, { passive: true }); addEventListener('click', unlockAudio);
  function hitSound(p) {
    if (!actx) return;
    const t = actx.currentTime, out = actx.createGain();
    out.gain.value = (window.PBHitSound ? PBHitSound.vol : 1) * (0.12 + 0.88 * p); out.connect(actx.destination);
    // 줄에 맞는 순간: 짧은 잡음 터짐 (세게 칠수록 밝고 날카롭게)
    const len = 0.03 + 0.05 * p, buf = actx.createBuffer(1, Math.ceil(actx.sampleRate * len), actx.sampleRate), ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / ch.length, 3);
    const n = actx.createBufferSource(); n.buffer = buf;
    const bp = actx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1400 + 2600 * p; bp.Q.value = 0.9;
    n.connect(bp).connect(out); n.start(t);
    // 줄 울림 '팅' (높은음, 짧게)
    const o = actx.createOscillator(), og = actx.createGain();
    o.type = 'triangle'; o.frequency.setValueAtTime(900 + 700 * p, t); o.frequency.exponentialRampToValueAtTime(500 + 300 * p, t + 0.08);
    og.gain.setValueAtTime(0.35, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.06 + 0.08 * p);
    o.connect(og).connect(out); o.start(t); o.stop(t + 0.2);
    // 세게 칠 때만: 묵직한 저음 '퍽'
    if (p > 0.5) {
      const b = actx.createOscillator(), bg = actx.createGain();
      b.type = 'sine'; b.frequency.setValueAtTime(180, t); b.frequency.exponentialRampToValueAtTime(60, t + 0.1);
      bg.gain.setValueAtTime(0.9 * (p - 0.4), t); bg.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      b.connect(bg).connect(out); b.start(t); b.stop(t + 0.16);
    }
  }
  // 기술별 진동 세기 0~100 (assets/sounds/manifest.json의 "vib", 타격음·진동 고르기 페이지에서 정함)
  // 폰 진동은 세기(진폭)를 못 바꿔서 길이(최대 260ms)로 세기를 냄. 타구는 항상 한 번만 울림. 값이 없으면 기술 세기로 기본값
  let VIB = {};
  // 진동 세기 (경기장 화면 메뉴 '진동'을 따라감): 0 끔 · 1 약하게(시간 절반) · 2 보통. 브라우저는 세기를 못 바꿔서 길이로 조절
  let vibLv = +(localStorage.getItem('pbVib') ?? 2);
  // 아이폰: Safari는 진동 API(navigator.vibrate)가 없음 → iOS 18부터 생긴 스위치 체크박스(<input switch>)를 누를 때 나는 '톡' 햅틱을 대신 씀
  //   (실험적: 화면을 직접 누르지 않은 때에도 나는지는 iOS 버전마다 다를 수 있음. 길게는 못 울리고 짧은 톡을 1~2번)
  const IOS_HAP = !navigator.vibrate && /iP(hone|od|ad)/.test(navigator.userAgent);
  let hapLbl = null;
  const hapTick = () => {
    if (!hapLbl) {
      const l = document.createElement('label'), i = document.createElement('input');
      i.type = 'checkbox'; i.setAttribute('switch', ''); i.tabIndex = -1; l.setAttribute('aria-hidden', 'true');
      l.style.cssText = 'position:fixed;left:-200px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden';
      l.addEventListener('click', e => e.stopPropagation()); l.appendChild(i); document.body.appendChild(l); hapLbl = l;
    }
    try { hapLbl.click(); } catch (e) {}
  };
  const hapPat = pat => { let t = 0; (Array.isArray(pat) ? pat : [pat]).forEach((x, k) => { if (k % 2 === 0) { const n = vibLv > 2 ? (x >= 150 ? 3 : 2) : vibLv > 1 && x >= 150 ? 2 : 1; for (let m = 0; m < n; m++) setTimeout(hapTick, t + m * 80); } t += x; }); };   // 켜짐 구간마다 톡, 긴 진동(센 기술)은 톡톡
  const buzz = pat => { if (!vibLv) return; if (!navigator.vibrate) { if (IOS_HAP) hapPat(pat); return; } const f = [0, 0.5, 1, 1.6][vibLv] || 1; navigator.vibrate(f === 1 ? pat : Array.isArray(pat) ? pat.map((x, i) => i % 2 ? x : Math.max(5, Math.round(x * f))) : Math.max(5, Math.round(pat * f))); };   // 진동 세기 4단계 (12-12 사용자): 끔·약하게·보통·강하게
  fetch('assets/sounds/manifest.json?v=20261210x3').then(r => r.json()).then(m => { VIB = m.vib || {}; }).catch(() => {});
  function vib(p, tech) {
    if ((!navigator.vibrate && !IOS_HAP) || !vibLv) return;
    const v = VIB[tech] ?? Math.round(p * 70 + 10);
    if (v <= 0) return;
    buzz(Math.round(10 + 2.5 * v));   // 실제 라켓처럼 맞는 순간 한 번만 (센 기술은 더 길게)
  }
  // 헛스윙 '휙': 잡음에 대역 필터를 빠르게 쓸어 올렸다 내림 (파일 없이 합성 → 라이선스 걱정 없음)
  function whoosh() {
    if (!actx) return;
    const t = actx.currentTime, len = 0.26, buf = actx.createBuffer(1, Math.ceil(actx.sampleRate * len), actx.sampleRate), ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
    const n = actx.createBufferSource(); n.buffer = buf;
    const bp = actx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.6;
    bp.frequency.setValueAtTime(500, t); bp.frequency.exponentialRampToValueAtTime(2600, t + 0.11); bp.frequency.exponentialRampToValueAtTime(800, t + len);
    const g = actx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.55, t + 0.09); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    n.connect(bp).connect(g).connect(actx.destination); n.start(t); n.stop(t + len);
  }
  function hitFeedback(r, tech) {
    if (r === 'hit') {
      if (window.PBHitSound && PBHitSound.alias) tech = PBHitSound.alias(tech);   // 네트 킬 → 푸시 소리·세기·진동
      const p = POWER[tech] ?? 0.5;
      vib(p, tech);
      if (!(window.PBHitSound && PBHitSound.play(p, tech))) { hitSound(p); if (window.PBHitSound) PBHitSound.last = PBHitSound.ready ? '합성음' : '합성음(소리 파일 아직 못 불러옴)'; }   // 실제 타구음 샘플(기술별), 없으면 합성음
    } else { buzz(8); whoosh(); }   // 헛스윙(결과 화면에서 다시 시작하려고 휘두른 것 포함): 짧은 진동 + 바람 가르는 '휙' 소리
  }

  function send(o) { if (conn && conn.open) conn.send(o); }
  window.PBPhoneSend = send;   // 음성 피드백(js/voice.js)이 노트북에 보낼 때

  // ---------- 타임(일시정지): 배드민턴만. 노트북이 멈춤/계속을 정하고 {t:'paused', on}으로 알려 줌 ----------
  const pauseBtn = $('pauseBtn');
  let paused = false, pauseWhy = '';
  const capK = $('pauseCap').querySelector('.k'), capV = $('pauseCap').querySelector('.v');
  function setPaused(on, why = '') {
    paused = !!on; pauseWhy = paused ? why : '';
    // 멈춘 이유가 있으면(상대 라켓·노트북을 기다림) '눌러서 계속해요' 대신 이유 (눌러도 안 풀리니까)
    capK.lastChild.textContent = pauseWhy ? '잠깐 멈춤' : '타임아웃'; capV.textContent = pauseWhy || '눌러서 계속해요';
    $('pauseCap').classList.toggle('why', !!pauseWhy);
    document.body.classList.toggle('paused', paused);
    pauseBtn.classList.toggle('on', paused); pauseBtn.setAttribute('aria-pressed', paused);
    pauseBtn.firstElementChild.textContent = paused ? '계속' : '타임';
  }
  const calDoneOn = () => !!calDoneAt && performance.now() - calDoneAt < CAL_DONE_MS;
  function showPauseBtn() { pauseBtn.classList.toggle('hidden', !started || game !== 'badminton' || !!cal || calDoneOn()); if (game !== 'badminton') setPaused(false); }   // 보정 중엔 숨김: 눌러도 경기장 화면이 보정 때문에 멈춰 있어 아무 일도 없었음 (12-12 플레이테스트)
  const askPause = () => { send({ t: 'pause' }); buzz(20); };
  pauseBtn.addEventListener('click', askPause);
  $('pauseCap').addEventListener('click', () => { if (paused && !pauseWhy) askPause(); });

  // 노트북 판정 결과 (맞힘·빠름·늦음·헛스윙): 화면 색 번쩍 + 결과 표시
  const TECH_NAME = { clear: '클리어', drop: '드롭', smash: '스매시', drive: '드라이브', push: '푸시', kill: '네트 킬', hairpin: '헤어핀', lift: '리프트', shortServe: '숏 서브', longServe: '롱 서브' };
  let lastResult = null;   // { r, tech }
  const hist = [];   // 최근 스윙(판정 받은 것)들, [0]이 방금 것
  let prevShown = null;
  const flashEl = $('flash');
  function onData(m) {
    if (m.t === 'config') {
      if (pendingSwap) { pendingSwap = false; gate(null); }   // 경기장 화면에서 '바꾸기' → 이 폰이 라켓
      if (m.game && m.game !== game) setGame(m.game);
      rawOn = !!m.raw;
      if (window.PBHitSound && m.room !== undefined) PBHitSound.roomOn = m.room;
      if (window.PBHitSound && m.hitVol !== undefined) PBHitSound.vol = m.hitVol;   // 타격음 크기: 경기장 화면 메뉴를 따라감
      if (m.vib !== undefined) { vibLv = m.vib; localStorage.setItem('pbVib', vibLv); }   // 체육관 울림: 경기장 화면 메뉴(E)를 따라감
      if (rawOn) send({ t: 'info', ua: navigator.userAgent, game, mode: det.o.mode, calib: det.calib, hz, orientSrc, screen: [screen.width, screen.height] });
    }
    else if (m.t === 'paused') setPaused(m.on, typeof m.why === 'string' ? m.why.slice(0, 40) : '');
    else if (m.t === 'calSkip') { if (cal) endCal('skip'); }   // 경기장 화면에서 '건너뛰고 경기하기'
    else if (m.t === 'slot') {   // 경기장 화면이 정해 준 자리: 2인이면 P1 남색 / P2 라임
      slotName = m.name || ''; document.body.classList.toggle('slot2', m.p === 2); document.body.classList.toggle('slot1', m.p === 1 && !!m.mp2);
      if (isOpen()) setConn('ok');
    }
    else if (m.t === 'pending') { pendingSwap = true; gate('wait'); }
    else if (m.t === 'bye') stopLink(m.why);
    else if (m.t === 'full') stopLink('full');   // 거절: 연결됨·시작하기를 감추고 이유와 다음 할 일만 (이전: 'READY 연결됨'과 '이미 2개'가 같이 떴음)
    else if (m.t === 'ping') send({ t: 'pong', a: m.a, b: Date.now(), hz });
    else if (m.t === 'result' && (m.r === 'arm' || m.r === 'restart' || m.r === 'ready')) {   // ready: GAME START 준비 스윙
      // 결과 화면에서 다시 시작하려고 휘두름: 두 번 다 '휙' + 길게 진동 (두 번째는 두 번 울려 다시 시작을 알림). 스윙 기록에는 안 넣음
      whoosh(); buzz(m.r === 'restart' ? [160, 70, 220] : 140);
      if (prevShown) { last = prevShown.last; lastResult = prevShown.lastResult; }
      draw();
    }
    else if (m.t === 'result' && m.r === 'ignored') {
      // 경기장 화면이 무시한 스윙(손 흔들림·치고 난 뒤 따라 나온 약한 동작): 화면을 그 전 스윙으로 되돌림
      //   (이전: 서브 직후 이런 동작이 오면 큰 글씨가 그 동작으로 바뀌고 판정이 비어서, 방금 친 서브가 안 보였음)
      if (prevShown) { last = prevShown.last; lastResult = prevShown.lastResult; }
      draw();
    }
    else if (m.t === 'result') {
      hitFeedback(m.r, m.tech);
      lastResult = { r: m.r, tech: m.tech };
      if (last && !cal) {   // 같은 스윙에 판정이 또 오면 새 줄을 만들지 않고 고침
        const e = { sw: last, r: m.r, tech: m.tech, d: last.d, side: last.side, h: last.h, s: last.s };
        if (hist[0] && hist[0].sw === last) hist[0] = e; else { hist.unshift(e); if (hist.length > 6) hist.pop(); }
      }
      flashEl.style.background = { hit: document.body.classList.contains('slot2') ? '#a8bd1e' : '#3d6fd6', early: '#b8321c', late: '#b8321c', none: '#2a3350' }[m.r] || '#2a3350';
      flashEl.classList.add('go');
      setTimeout(() => flashEl.classList.remove('go'), 60);
      draw();
    }
  }

  // ---------- 시작: 센서 권한(iOS), 화면 꺼짐 방지 ----------
  // 전체 화면(12-11 사용자: 폰 자동 전체 화면): 브라우저는 터치할 때만 허용 → '시작하기'를 누를 때 바로 켜고,
  //   나중에 풀리면(앱 전환·뒤로 가기) 화면을 다시 누를 때 다시 켬. 휘두르다 화면이 돌아가지 않게 세로로 고정(안드로이드 크롬)
  //   iPhone Safari는 웹페이지 전체 화면을 지원하지 않아 그냥 넘어감
  function goFull() {
    const el = document.documentElement, req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!req || document.fullscreenElement || document.webkitFullscreenElement) return;
    try { const pr = req.call(el, { navigationUI: 'hide' }); if (pr && pr.then) pr.then(() => { try { screen.orientation && screen.orientation.lock && screen.orientation.lock('portrait').catch(() => {}); } catch (e) {} }).catch(() => {}); } catch (e) {}
  }
  addEventListener('pointerdown', () => { if (started) goFull(); }, { passive: true });
  startBtn.addEventListener('click', async () => {
    if (startBtn.dataset.retry) { nlog('다시 연결 누름'); clearTimeout(retryTimer); tries = 0; setConn('wait'); connect(); return; }   // 경기장 화면을 못 찾았을 때
    goFull();
    try {
      if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
        const r = await DeviceMotionEvent.requestPermission();
        // iOS는 'granted'/'denied'. 최신 크롬은 이 함수가 있지만 'prompt' 등을 돌려줄 수 있어 'denied'만 실패로 봄
        if (r === 'denied') { msg.textContent = '동작 센서 권한이 거부됐어요. Safari 설정에서 허용한 뒤 새로고침하세요.'; return; }
      }
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') { try { await DeviceOrientationEvent.requestPermission(); } catch (e) {} }
    } catch (e) { console.warn('requestPermission', e); /* 실패해도 일단 진행 — 값이 안 들어오면 아래에서 안내 */ }
    window.addEventListener('devicemotion', onMotion);
    if (window.__pbStartHook) window.__pbStartHook();
    started = true; send({ t: 'live' });   // 경기장 화면: 새 라켓이 준비됨 → 멈춘 경기 이어 감
    document.body.classList.add('live'); showPauseBtn(); draw();   // draw: 시작했다는 것(go)을 경기장 화면에 바로 알림
    hero.classList.add('hidden'); live.classList.remove('hidden');
    keepAwake();
    setTimeout(() => { if (!samples) msg.textContent = '센서 값이 안 들어와요. HTTPS 주소인지, 폰 브라우저인지 확인하세요.'; }, 1500);
  });

  let wakeLock = null;
  async function keepAwake() {
    try { if ('wakeLock' in navigator) { wakeLock = await navigator.wakeLock.request('screen'); } }
    catch (e) { nlog('화면 꺼짐 방지 실패: ' + e.name); msg.textContent = '화면이 꺼지지 않게 자동 잠금 시간을 늘려 주세요'; }
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && started) keepAwake(); });

  // ---------- 스윙 감지 (v2: js/swing-v2.js) ----------
  const det = new SwingV2({ mode: localStorage.getItem('pbMode') === 'fast' ? 'fast' : 'accurate' });
  // 실전 데이터 수집: 노트북이 raw를 켜면 센서 원본을 0.1초마다 묶어서 보냄. 시각은 폰 Date.now() 기준 ms
  let rawOn = false, rawM = [], rawO = [], rawOA = [];
  const epoch = t => Math.round(performance.timeOrigin + t);
  setInterval(() => {
    if (!rawOn || (!rawM.length && !rawO.length && !rawOA.length)) return;
    send({ t: 'raw', m: rawM, o: rawO, oa: rawOA }); rawM = []; rawO = []; rawOA = [];
  }, 100);
  const r3 = v => Math.round(v * 1000) / 1000;
  let samples = 0, hz = null, hzCount = 0, hzT = performance.now(), orientCount = 0;
  let last = null;

  function onMotion(e) {
    samples++; hzCount++;
    const now = performance.now();
    if (now - hzT >= 1000) { hz = Math.round(hzCount * 1000 / (now - hzT)); hzCount = 0; hzT = now; }
    const la = e.acceleration, g = e.accelerationIncludingGravity || {}, rr = e.rotationRate || {};
    const a = la && la.x != null ? [la.x, la.y, la.z] : null;
    det.motion(now, a, [g.x || 0, g.y || 0, g.z || 0], [rr.beta || 0, rr.gamma || 0, rr.alpha || 0]);
    if (rawOn) rawM.push([epoch(now), ...(a || [null, null, null]).map(v => v == null ? null : r3(v)), r3(g.x || 0), r3(g.y || 0), r3(g.z || 0), r3(rr.beta || 0), r3(rr.gamma || 0), r3(rr.alpha || 0)]);
    const mag = a ? Math.hypot(a[0], a[1], a[2]) : 0;
    bar.style.width = Math.min(100, mag / 200 * 100) + '%';
  }
  // 방향: 안드로이드 크롬의 deviceorientation(상대)은 시간이 지나면 좌우 기준이 돌아감(실전 기록에서 8분에 약 360°).
  // deviceorientationabsolute(나침반 기준)가 오면 그걸 판정에 쓰고, 기록에는 둘 다 남김
  let lastAbs = -1e9, orientSrc = 'relative';
  function onOrient(e) {
    orientCount++; const now = performance.now();
    if (now - lastAbs > 500) { det.orient(now, e.alpha, e.beta, e.gamma); orientSrc = 'relative'; }
    if (rawOn) rawO.push([epoch(now), r3(e.alpha || 0), r3(e.beta || 0), r3(e.gamma || 0)]);
  }
  function onOrientAbs(e) {
    if (e.alpha == null) return;
    const now = performance.now(); lastAbs = now; orientSrc = 'absolute';
    det.orient(now, e.alpha, e.beta, e.gamma);
    if (rawOn) rawOA.push([epoch(now), r3(e.alpha), r3(e.beta || 0), r3(e.gamma || 0)]);
  }

  // ---------- 정면 보정 ----------
  // 배드민턴: 올려치기 3번 → 내려치기 3번 (방향은 위/아래로 구분)
  // 탁구: 포핸드 3번 → 백핸드 3번 (손목 회전 방향으로 구분) — 노트북이 {t:'config', game:'pingpong'}을 보내면 전환
  const CAL_N = 3;
  const GAMES = {
    badminton: { steps: ['up', 'down'], key: 'pbCalib', of: d => d.d, name: { up: '언더핸드 스윙', down: '오버헤드 스윙' } },
    pingpong: { steps: ['fore', 'back'], key: 'ttCalib', of: d => d.side, name: { fore: '포핸드', back: '백핸드' } },
  };
  let game = 'badminton', G = GAMES[game];
  let cal = null;   // { i: 단계번호, got: { 키: [] } } — 보정 중일 때만
  function loadCalib() {
    const saved = JSON.parse(sessionStorage.getItem(G.key) || 'null');
    det.calib = Object.assign({ up: null, down: null, fore: null, back: null }, saved || {});
  }
  loadCalib();
  function calibrated() { return G.steps.every(k => det.calib[k] != null); }
  function setGame(g) {
    if (!GAMES[g]) return;
    game = g; G = GAMES[g]; det.o.game = g; loadCalib();
    document.title = g === 'pingpong' ? '폰 탁구 — 라켓' : '폰 배드민턴 — 라켓';
    showPauseBtn();   // 탁구 게임에는 타임이 없음
    if (started && !calibrated()) startCalib(); else draw();
  }
  // calEnd: 마지막 보정이 어떻게 끝났는지('done' 끝까지 · 'skip' 건너뜀) → 경기장 화면이 '보정 끝' 확인을 보여 줄지 정함
  let calEnd = null, calDoneAt = 0;
  function startCalib() { cal = { i: 0, got: Object.fromEntries(G.steps.map(k => [k, []])) }; calEnd = null; calDoneAt = 0; showPauseBtn(); draw(); }
  function endCal(how) { cal = null; calEnd = how; last = null; lastResult = null;   // 보정 스윙이 큰 글씨에 남지 않게
    calDoneAt = how === 'done' ? performance.now() : 0; showPauseBtn(); draw(); if (how === 'done') setTimeout(draw, CAL_DONE_MS + 50); }
  const CAL_DONE_MS = 2200;   // '보정 끝, 이제 경기해요'를 보여 주는 시간
  $('calBtn').addEventListener('click', startCalib);
  $('calSkip').addEventListener('click', () => endCal('skip'));

  // ---------- 스윙 힘 자동 적응 (사용자 12-11: 기준이 힘센 남자 한 명 기록이라 힘이 약한 사람은 스매시가 안 나올까 걱정 → 플레이하며 자동으로) ----------
  //   기술·세기 기준(세기값 73·117·183 등)은 기준 선수의 센 스윙(상위 15% 세기 ≈ 206, 네트 플레이가 많은 구간도 버티게 195로 둠)에 맞춘 값.
  //   이 폰으로 친 최근 스윙 80개(살짝 민 것 빼고)의 상위 15% 세기가 그보다 낮으면 세기값을 그 비율만큼 키워서 보냄.
  //   힘센 사람은 그대로(키우기만, 줄이지 않음). 최대 1/0.6배. 처음 몇 번은 조금만 적용(표본 12개에서 전부).
  //   폰마다 저장(localStorage) → 다음에 같은 폰으로 하면 바로 맞음. 탁구는 해당 없음
  const POW_REF = 195, POW_MIN = 0.6, POW_N = 80;
  let powHist = []; try { powHist = JSON.parse(localStorage.getItem('pbPow') || '[]').filter(Number.isFinite).slice(-POW_N); } catch (e) {}
  const powK = () => {
    if (powHist.length < 4) return 1;
    const a = powHist.slice().sort((x, y) => x - y), p85 = a[Math.min(a.length - 1, Math.floor(0.85 * (a.length - 1) + 0.5))];
    const raw = Math.max(POW_MIN, Math.min(1, p85 / POW_REF));
    return 1 - (1 - raw) * Math.min(1, powHist.length / 12);
  };
  function powAdapt(d) {
    if (game === 'pingpong' || d.peak == null) return;
    if (!d.soft && d.peak >= 40) { powHist.push(d.peak); if (powHist.length > POW_N) powHist.shift(); try { localStorage.setItem('pbPow', JSON.stringify(powHist.map(v => Math.round(v)))); } catch (e) {} }
    const k = powK();
    d.peakRaw = d.peak; d.powK = +k.toFixed(3);
    if (k >= 0.999) return;
    d.peak = d.peak / k; if (d.vMag != null) d.vMag = d.vMag / k;
    const o = det.o.strength; d.s = d.peak < o[0] ? 'weak' : d.peak < o[1] ? 'mid' : 'strong';
  }
  det.onSwing = d => {
    if (d.soft && cal) return;   // 보정은 제대로 휘두른 스윙만
    // 진동·소리는 노트북이 판정한 결과(기술)를 받은 뒤 hitFeedback()에서 세기별로 냄
    if (cal) {
      const step = G.steps[cal.i];
      if (G.of(d) !== step || d.scrH == null) { buzz([30, 60, 30]); last = Object.assign({ calNote: `지금은 ${G.name[step]} 차례예요` }, d); draw(); return; }
      cal.got[step].push(d.scrH);
      // 한 번 인식될 때마다 진동 (단계 끝은 두 번, 보정 끝은 길게)
      const nDone = cal.got[step].length, lastStep = cal.i === G.steps.length - 1;
      buzz(nDone < CAL_N ? 60 : lastStep ? [120, 80, 120, 80, 250] : [80, 60, 80]);
      { const ce = $('cal'); ce.classList.remove('ok'); void ce.offsetWidth; ce.classList.add('ok'); }
      if (cal.got[step].length >= CAL_N) {
        if (cal.i < G.steps.length - 1) cal.i++;
        else {
          const c = {};
          for (const k of G.steps) c[k] = SwingV2.circMean(cal.got[k]);
          Object.assign(det.calib, c);
          sessionStorage.setItem(G.key, JSON.stringify(c));
          endCal('done');
          if (rawOn) send({ t: 'info', ua: navigator.userAgent, game, mode: det.o.mode, calib: det.calib, hz, orientSrc, screen: [screen.width, screen.height] });
        }
      }
      last = d; draw(); return;
    }
    powAdapt(d);   // 사람마다 다른 힘: 이 폰 주인의 센 스윙 세기에 맞춰 세기값을 키움 (약한 사람도 스매시가 나오게)
    const ts = Date.now() - (performance.now() - d.peakT);   // 꼭짓점 순간의 시각(노트북 시계 비교용)
    send({ t: 'swing', s: d.s, d: d.d, h: d.h, side: d.side, gz: d.gz, pre: d.pre, dur: d.dur, vMag: d.vMag, gyroPk: d.gyroPk, pkG: d.pkG, gpost: d.gpost, soft: d.soft, peakRaw: d.peakRaw, powK: d.powK, dh600: d.dh600, dh100: d.dh100, orientSrc, scrH: d.scrH, lat: d.lat, peakT: epoch(d.peakT), fireT: epoch(d.fireT), mode: det.o.mode, peak: d.peak, vz: d.vUp, yaw: d.lat == null ? 0 : d.lat, ts, detect: d.lagMs, lagMs: d.lagMs });
    prevShown = { last, lastResult };   // 이 스윙이 무시되면 되돌릴 화면
    last = d; lastResult = null; draw();
  };

  // 모드: 정확(250ms 기다려 가장 큰 꼭짓점) / 빠름 — 진단 패널 안
  function setMode(m) {
    det.o.mode = m; localStorage.setItem('pbMode', m);
    document.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
    draw();
  }
  document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));

  // 진단 패널 (기본 접힘): 센서 값·연결 기록·기기 정보
  const diagEl = $('diag');
  $('diagBtn').addEventListener('click', () => { diagEl.classList.remove('hidden'); draw(); });
  $('diagClose').addEventListener('click', () => diagEl.classList.add('hidden'));
  diagEl.addEventListener('click', e => { if (e.target === diagEl) diagEl.classList.add('hidden'); });

  const LSIDE = { fore: '포핸드', back: '백핸드' };
  const LS = { weak: '약', mid: '중', strong: '강' }, LD = { up: '언더핸드 ↑', down: '오버헤드 ↓' }, LH = { left: '← 왼쪽', center: '가운데', right: '오른쪽 →' };
  const LR = { paused: '타임 중 (멈춤)', wait: '제자리로 가는 중', early: '빨랐어요', late: '늦었어요', none: '헛스윙' };
  const strEls = [...document.querySelectorAll('#str > div')];
  // 보정 상태를 경기장 화면에도 알림 → 경기장 화면에 '라켓 보정 중' 카드가 뜨고 경기가 멈춤 (바뀔 때만 보냄)
  let calSent = null;
  function sendCal() {
    // go: '시작하기'를 눌렀는지 (경기장 화면 GAME START가 '라켓 화면에서 시작하기를 눌러요'를 보여 줄지), end: 보정이 끝까지 됐는지·건너뛰었는지
    const st = cal ? { t: 'calib', on: true, i: cal.i, N: CAL_N, steps: G.steps.map(k => G.name[k]), n: G.steps.map(k => cal.got[k].length), go: started } : { t: 'calib', on: false, go: started, end: calEnd };
    const k = JSON.stringify(st); if (k === calSent || !(conn && conn.open)) return;
    calSent = k; send(st);
  }
  function draw() {
    sendCal();
    // 정면 보정 카드: 단계 + 진행 막대
    const calEl = $('cal');
    calEl.classList.toggle('hidden', !cal);
    $('calDone').classList.toggle('hidden', !!cal || !calDoneOn()); showPauseBtn();
    if (cal) {
      const step = G.steps[cal.i];
      $('calStep').textContent = `정면 보정 ${cal.i + 1} / ${G.steps.length}단계`;
      $('calText').textContent = `${G.name[step]} ${CAL_N}번`;
      // 동작 애니메이션 (배드민턴만): 올려치기 = 아래에서 위로, 내려치기 = 머리 위에서 아래로
      const an = $('calAnim');
      if (an) {
        an.style.display = game === 'badminton' ? '' : 'none';
        an.className = step === 'down' ? 'down' : 'up';
        an.setAttribute('aria-label', `뒤에서 본 ${G.name[step]} 동작`);
        $('calTip').innerHTML = step === 'down' ? '폰을 라켓처럼 쥐고 <b style="color:#8fb0ff">머리 위에서 <span class="nw">앞-아래로</span></b> 휘두르세요' : '폰을 라켓처럼 쥐고 <b style="color:#e3f56a">허리 아래에서 <span class="nw">앞-위로</span></b> 휘두르세요';
      }
      $('calProg').innerHTML = G.steps.map((k, si) => Array.from({ length: CAL_N }, (_, j) => {
        const n = cal.got[k].length;
        return `<i class="${si < cal.i || j < n ? 'done' : si === cal.i && j === n ? 'now' : ''}"></i>`;
      }).join('')).join('<b></b>');
      $('calNote').textContent = last && last.calNote ? last.calNote : '';
    }
    // 마지막 스윙: 노트북 판정 결과 + 방향 + 포/백·좌우 + 세기
    const res = $('result');
    if (!cal && last && lastResult) {
      const r = lastResult.r;
      res.className = r === 'hit' ? 'hit' : r === 'none' ? 'none' : 'miss';
      res.textContent = r === 'hit' ? (game === 'pingpong' && TECH_NAME[lastResult.tech] ? '맞힘 ' + TECH_NAME[lastResult.tech] : '맞힘') : LR[r] || r;   // 배드민턴은 기술 이름을 아래 큰 글씨로
      if (r === 'hit' && /[?&]dev\b/.test(location.search) && window.PBHitSound && PBHitSound.last) res.textContent += ' · 🔊' + PBHitSound.last + (PBHitSound.failed.length ? ` · 실패 ${PBHitSound.failed.length}` : '');
    } else res.className = 'wait';
    big.className = last ? '' : 'idle';
    // 12-11 사용자: '방금 뭘로 인식됐는지 라켓(폰)에서도 보고 싶다' → 맞히면 큰 글씨가 기술 이름(스매시·헤어핀…), 스윙 방향은 아래 칩으로
    const hitTech = game !== 'pingpong' && !cal && last && lastResult && lastResult.r === 'hit' && TECH_NAME[lastResult.tech];
    big.textContent = !last ? '휘둘러 보세요' : hitTech ? hitTech : game === 'pingpong' ? LSIDE[last.side] || '-' : LD[last.d] || '-';
    const chips = [];
    if (last) {
      if (game === 'pingpong') chips.push(`<span>${last.d === 'up' ? '드라이브 ↑' : '커트 ↓'}</span>`);
      else { if (hitTech && LD[last.d]) chips.push(`<span>${LD[last.d]}</span>`); }
      if (game !== 'pingpong' && LSIDE[last.side]) chips.push(`<span class="${last.side}">${LSIDE[last.side]}</span>`);
      if (LH[last.h]) chips.push(`<span>${LH[last.h]}</span>`);
    }
    $('chips').innerHTML = chips.join('');
    // 이전 스윙 목록: 방금 것([0])은 위 큰 글씨에 있으니 그 앞의 것들만 (최대 5개)
    const prev = game === 'pingpong' || cal ? [] : hist.filter(e => e.sw !== last).slice(0, 5);   // 위 큰 글씨에 나온 스윙만 뺌
    $('hist').classList.toggle('hidden', !prev.length);
    $('histList').innerHTML = prev.map(e => {
      const name = e.r === 'hit' ? (TECH_NAME[e.tech] || '맞힘') : (LR[e.r] || e.r);
      const det = [LD[e.d], LSIDE[e.side], LH[e.h], LS[e.s]].filter(Boolean).map(x => x.replace(/ ?[↑↓←→] ?/g, '')).join(', ');
      return `<li class="${e.r === 'hit' ? 'hit' : 'miss'}"><b>${name}</b><span>${det}</span></li>`;
    }).join('');
    strEls.forEach((el, i) => el.classList.toggle('on', !!last && ['weak', 'mid', 'strong'].indexOf(last.s) >= i));

    // 진단 (열려 있을 때만 갱신)
    if (diagEl.classList.contains('hidden')) return;
    const c = det.calib;
    $('calState').textContent = !calibrated() ? '보정 안 됨 → 좌우는 항상 가운데' :
      `보정됨: ${G.steps.map(k => G.name[k] + ' ' + c[k].toFixed(0) + '°').join(', ')}`;
    info.textContent = (!last || last.peak == null ? '아직 스윙 없음\n' :
      `세기 ${LS[last.s] || '-'} · 세기값 ${last.peak.toFixed(0)}${last.powK && last.powK < 0.999 ? ` (실제 ${last.peakRaw.toFixed(0)} × 힘 보정 ${(1 / last.powK).toFixed(2)})` : ''}  (기준 ${det.o.strength[0]} / ${det.o.strength[1]})\n` +
      `수직속도 ${last.vUp.toFixed(2)} m/s   회전z ${last.side === 'fore' ? '+' : '−'}   좌우각 ${last.lat == null ? '-' : last.lat.toFixed(0) + '°'}\n` +
      `꼭짓점→전송 ${last.lagMs}ms\n`) +
      `센서 ${hz || '-'}Hz (${samples}개)   방향센서 ${orientCount ? '○ ' + orientSrc : '× (좌우 판정 불가)'}`;
    $('dev').textContent = `경기장 ID  ${hostId}\n내 ID      ${peer && peer.id || '-'}\n연결       ${isOpen() ? '열림' : '닫힘'}\n게임       ${game} · 판정 ${det.o.mode}\n화면       ${screen.width}×${screen.height} @${devicePixelRatio}\n${navigator.userAgent}`;
  }
  setMode(det.o.mode);
  setInterval(draw, 500);

  // 시작 버튼이 센서를 켠 뒤 처음이면 보정부터
  window.__pbStartHook = () => { addEventListener('deviceorientation', onOrient); if ('ondeviceorientationabsolute' in window) addEventListener('deviceorientationabsolute', onOrientAbs); if (!calibrated()) startCalib(); else draw(); };
})();
