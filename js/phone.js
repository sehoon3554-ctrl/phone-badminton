// 폰 쪽: 라켓. 센서로 스윙을 감지해서 노트북으로 보냄.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const statusEl = $('status'), startBtn = $('start'), live = $('live'), big = $('big'), bar = $('bar'), info = $('info');
  const hero = $('hero'), headline = $('headline'), sub = $('sub'), warnEl = $('warn');

  // 저장소: 사생활 보호 모드·차단 설정에서는 localStorage·sessionStorage에 손대기만 해도 오류가 나서 페이지 전체가 멈췄음 (12-12 QA) → 실패하면 조용히 넘어감
  const store = kind => ({
    get(k) { try { return window[kind].getItem(k); } catch (e) { return null; } },
    set(k, v) { try { window[kind].setItem(k, v); } catch (e) {} },
    json(k, d) { try { const v = JSON.parse(window[kind].getItem(k)); return v == null ? d : v; } catch (e) { return d; } },
  });
  const LS = store('localStorage'), SS = store('sessionStorage');

  // ---------- 화면: 확대·스크롤 막기 ----------
  // iOS는 user-scalable=no를 무시하므로 핀치·두 번 탭 확대를 직접 막음. 진단 패널·보정 카드·안내 화면 안에서만 스크롤 허용
  //   (보정 카드: 글씨·화면을 크게 키우면 카드가 화면보다 길어짐, 12-12 QA)
  document.addEventListener('gesturestart', e => e.preventDefault());
  document.addEventListener('dblclick', e => e.preventDefault());
  document.addEventListener('touchmove', e => { if (e.touches.length > 1 || !e.target.closest('#sheet, #cal, #gate, #pauseCap, #histList')) e.preventDefault(); }, { passive: false });

  // 안내·오류 띠 (예전 #msg). 빈 문자열이면 숨김
  const msg = {
    set textContent(t) { warnEl.textContent = t; warnEl.classList.toggle('hidden', !t); },
    get textContent() { return warnEl.textContent; },
  };

  // 연결 상태 표시: 위쪽 알약 + 시작 전 큰 제목
  function setConn(state) {
    const S = {
      wait: { cls: 'busy', tag: '라켓', pill: '연결 중', head: '연결 중…', sub: '' },
      ok:   { cls: 'ok', tag: '준비 끝', pill: '연결됨', head: '연결됨', sub: '라켓을 쥐고 시작해요' },
      lost: { cls: 'lost busy', tag: '라켓', pill: '다시 연결 중', head: '다시 연결 중…', sub: '' },
      off:  { cls: 'lost', tag: '라켓', pill: '연결 끊김', head: '연결 끊김', sub: '' },
      noid: { cls: 'lost', tag: '연결 안 됨', pill: '연결 안 됨', head: '경기장 QR을 찍어 주세요', sub: '노트북이나 TV에 뜬 QR 코드를 카메라로 찍으면 연결돼요' },
      // 경기장 화면을 못 찾음 (12-12 사용자: 제목은 '연결 중…', 버튼은 회색 '시작하기'로 어긋났음)
      nohost: { cls: 'lost', tag: '못 찾음', pill: '못 찾음', head: '경기장 화면을 못 찾았어요', sub: '경기장 화면이 켜져 있는지 확인하고 다시 연결을 눌러 주세요. 그동안 계속 찾고 있어요.' },
      // 연결 서버(PeerJS)에 못 닿음 (12-12 QA: '연결 오류: network'처럼 영어 오류 이름이 그대로 보였음)
      neterr: { cls: 'lost', tag: '연결 안 됨', pill: '연결 안 됨', head: '연결 서버에 닿지 못했어요', sub: '인터넷 연결을 확인하고 다시 연결을 눌러 주세요. 그동안 계속 시도하고 있어요.' },
      // 연결에 필요한 파일(peerjs)을 못 받음: 다시 시도해도 소용없으니 새로고침
      nofile: { cls: 'lost', tag: '연결 안 됨', pill: '연결 안 됨', head: '필요한 파일을 받지 못했어요', sub: '인터넷 연결을 확인하고 새로고침을 눌러 주세요.' },
    }[state];
    // 연결 상태 클래스만 바꿈 (live·paused 같은 다른 상태는 그대로)
    document.body.classList.remove('busy', 'ok', 'lost'); document.body.classList.add(...S.cls.split(' '));
    statusEl.textContent = S.pill + (state === 'ok' && slotName ? ' ' + slotName : ''); headline.textContent = S.head + (state === 'ok' && slotName ? ' ' + slotName : ''); sub.textContent = S.sub; $('heroTag').textContent = S.tag;
    // 시작 전 버튼: 못 찾으면 '다시 연결'(누를 수 있음), 찾는 중이면 회색 '연결 중', 연결되면 '시작하기'
    delete startBtn.dataset.retry; delete startBtn.dataset.reload;
    if (state === 'nohost' || state === 'neterr') { startBtn.disabled = false; startBtn.dataset.retry = '1'; startBtn.textContent = '다시 연결'; }
    else if (state === 'nofile') { startBtn.disabled = false; startBtn.dataset.reload = '1'; startBtn.textContent = '새로고침'; }
    else if (state !== 'ok') { startBtn.disabled = true; startBtn.textContent = state === 'noid' ? '시작하기' : '연결 중'; }
    else { startBtn.disabled = false; startBtn.textContent = '시작하기'; }
    // 경기 중 끊김: 큰 글씨 대신 '연결 끊김, 다시 연결 중' + 경고 띠 (body.lost.live, CSS)
    try { updLock(); } catch (e) {}   // 끊기면 터치 잠금을 바로 풂 (아래 터치 잠금)
    if ((state === 'lost' || state === 'nohost' || state === 'neterr') && started) msg.textContent = state === 'nohost' ? '경기장 화면을 못 찾았어요. 경기장 화면이 켜져 있는지 확인해 주세요.' : state === 'neterr' ? '연결 서버에 닿지 못했어요. 인터넷 연결을 확인해 주세요. 계속 다시 시도하고 있어요.' : '경기장 화면과 연결이 끊겼어요. 이 화면을 켠 채로 기다리면 저절로 다시 연결돼요.';
  }

  const hostId = location.hash.slice(1).split(/[?&]/)[0];   // 해시 뒤에 개발용 표시(#ID?dev·#ID&dev)가 붙어도 경기장 ID만
  if (!hostId) { setConn('noid'); startBtn.classList.add('hidden'); return; }
  // 2인 대전: 폰마다 고유 id(이 폰 localStorage)를 연결할 때 보냄 → 끊겼다 다시 붙어도 같은 자리(P1/P2). ?p=1·2는 QR로 고른 자리
  let pid = LS.get('pbPid'); if (!pid) { pid = 'ph-' + Math.random().toString(36).slice(2, 10); LS.set('pbPid', pid); }
  const wantSlot = +(new URLSearchParams(location.search).get('p') || 0);
  let slotName = '';   // 'P1 남색' / 'P2 라임' (2인), '쉬는 중'(1인 모드의 두 번째 폰)

  // ---------- 연결 ----------
  // 끊김 원인 확인용 기록: 진단 패널에 최근 연결 이벤트 표시
  const netLog = [];
  function nlog(t) { const d = new Date(); netLog.push(`${d.toTimeString().slice(0, 8)} ${t}`); if (netLog.length > 30) netLog.shift(); $('netlog').textContent = netLog.join('\n'); }
  document.addEventListener('visibilitychange', () => nlog(document.visibilityState === 'visible' ? '화면 다시 보임' : '화면 가려짐(다른 앱/잠금) — 연결이 끊길 수 있음'));

  let peer, conn = null, started = false, lastRecv = 0, tries = 0;
  // 연결이 오래 안 될 때 (12-13 출시 전): 약 20초 동안 2번 넘게 다시 시도해도 안 열리면 라켓을 데이터로 바꾸라고 안내 (12-14: 라켓 폰으로 켠 핫스팟은 연결이 막혀서 다른 폰 핫스팟으로 안내)
  //   '연결 중' 표시는 그대로, 연결되면 사라짐 (body.nethelp, phone.html .nethint)
  let downAt = performance.now(), downFails = 0;
  const NET_HELP_MS = 20000, NET_HELP_N = 2;
  function updNetHelp() {
    const on = !isOpen() && !stopped && !!downAt && downFails >= NET_HELP_N && performance.now() - downAt >= NET_HELP_MS;
    document.body.classList.toggle('nethelp', on);
  }
  setInterval(updNetHelp, 1000);
  let stopped = false, pendingSwap = false;   // stopped: 끊김·바뀜 → 다시 붙지 않음, pendingSwap: 경기장 화면이 바꿀지 묻는 중
  const isOpen = () => conn && conn.open;
  function connect() {
    if (isOpen() || stopped) return;            // 이미 연결돼 있으면 새로 만들지 않음 (예전: 오류마다 새 연결 → 노트북이 옛 연결을 끊어서 깜빡임)
    if (typeof Peer === 'undefined') { nlog('peerjs 못 받음'); setConn('nofile'); if (started) msg.textContent = '연결에 필요한 파일을 받지 못했어요. 인터넷 연결을 확인하고 새로고침해 주세요.'; return; }
    if (!peer || peer.destroyed) {
      peer = new Peer(window.PB_PEER_OPT ? PB_PEER_OPT() : { debug: 1 });
      peer.on('open', () => { nlog('중계 서버 접속'); openConn(); });
      peer.on('error', err => {
        nlog('오류: ' + err.type);
        if (!isOpen() && !stopped) {
          if (err.type === 'peer-unavailable') { setConn('nohost'); if (!started) msg.textContent = ''; }
          else if (err.type === 'browser-incompatible') msg.textContent = '이 브라우저로는 라켓을 연결할 수 없어요. 크롬이나 사파리로 QR 코드를 다시 열어 주세요.';
          else { setConn('neterr'); if (!started) msg.textContent = ''; }
          retry();
        }
      });
      peer.on('disconnected', () => { nlog('중계 서버 끊김(게임 연결은 유지)'); setTimeout(() => { try { if (!peer.destroyed && peer.disconnected) peer.reconnect(); } catch (e) {} }, 1000); });
    } else if (!peer.disconnected) openConn();
    else { try { peer.reconnect(); } catch (e) {} retry(); }
  }
  function freshPeer() { try { peer && peer.destroy(); } catch (e) {} peer = null; nlog('중계 연결을 새로 만듦'); }   // 반쯤 끊긴 중계 연결(폰이 잠들었다 깸 등)을 버림
  function openConn() {
    if (isOpen() || stopped) return;
    const c = peer.connect(hostId, { serialization: 'json', reliable: false, metadata: { pid, p: wantSlot } });
    conn = c;
    // 12-13 사용자 "끊긴 뒤 '여기서 쓰기'를 눌렀는데 연결이 안 됨": 연결 시도가 열리지도 닫히지도 않으면 영원히 기다렸음 → 8초 안에 안 열리면 닫고 다시 시도
    // 12-14: 중계 서버를 거치는 연결은 10초 넘게 걸릴 수 있음 → 처음 두 번은 8초(잠깐 끊긴 것 빨리 복구), 그 뒤로는 20초 기다림 (이전: 늘 8초라 중계가 필요한 인터넷에선 열리기 전에 끊고 다시 하기를 반복)
    const openMs = tries < 2 ? 8000 : 20000;
    setTimeout(() => { if (conn === c && !c.open && !stopped) { nlog(`${openMs / 1000}초 동안 연결 안 됨 → 다시 시도`); conn = null; const fresh = tries >= 3; iceWhy(c).finally(() => { try { c.close(); } catch (e) {} if (fresh && !isOpen()) freshPeer(); }); setConn(started ? 'lost' : 'wait'); retry(); } }, openMs);
    c.on('open', () => {
      tries = 0; lastRecv = performance.now(); nlog('경기장 화면과 연결됨');
      downAt = 0; downFails = 0; updNetHelp();
      msg.textContent = '';
      setConn('ok');
      send({ t: 'hello', live: started });   // 경기장 화면에 이 폰이 이미 시작했는지 알림 (새 라켓이면 시작할 때까지 경기 멈춤)
      if (window.PBDevSend) window.PBDevSend();   // 개발자 모드의 짧은 경기 (3점)를 경기장에 알림 (phone.html)
      calSent = null; sendCal();   // 다시 붙으면 보정 상태 다시 알림
      if (started) startBtn.style.display = 'none';
    });
    c.on('data', d => { lastRecv = performance.now(); onData(d); extData(d); });
    c.on('close', () => { if (conn === c) { conn = null; nlog('연결 닫힘'); if (stopped) return; if (!downAt) downAt = performance.now(); setConn('lost'); retry(); } });
    c.on('error', e => nlog('연결 오류: ' + (e && e.type || e)));
  }
  // 12-14 사용자 "연결 문제가 계속 생김": 안 열린 연결의 이 라켓 쪽 연결 후보를 보고 원인을 기록·안내 (닫기 전에 읽음)
  //   바깥 주소(srflx)와 중계(relay) 후보가 모두 없음 = 이 라켓의 인터넷이 바깥 길을 막음 (relay만 없으면 무료 중계 서버 쪽 문제일 수 있어 단정 안 함) → 안내 문구를 '이 라켓의 인터넷' 쪽으로
  function iceWhy(c) {
    const pc = c && c.peerConnection; if (!pc || !pc.getStats) return Promise.resolve();
    return Promise.race([pc.getStats(), new Promise((_, no) => setTimeout(no, 1500))]).then(st => {
      const ty = new Set(); st.forEach(r => { if (r.type === 'local-candidate' && r.candidateType) ty.add(r.candidateType); });
      const t = [...ty].sort().join(',');
      nlog(`연결 후보 ${t || '없음'}, ${pc.iceConnectionState}`);
      const msg = !/srflx|relay/.test(t) ? '이 라켓의 인터넷이 연결을 막고 있어요. 라켓을 휴대폰 데이터로 바꿔 보세요. 핫스팟은 라켓이 아닌 다른 폰으로 켜세요' : '라켓을 휴대폰 데이터로 바꿔 보세요. 핫스팟은 라켓이 아닌 다른 폰으로 켜세요';
      document.querySelectorAll('.nethint').forEach(e => { e.textContent = msg; });
    }).catch(() => {});
  }
  let retryTimer = null;
  function retry() {   // 1, 2, 4, 8초 간격으로 다시 시도
    clearTimeout(retryTimer); const wait = Math.min(8000, 1000 * 2 ** tries++);
    if (!downAt) downAt = performance.now(); downFails++; updNetHelp();
    retryTimer = setTimeout(connect, wait);
  }
  // 노트북은 0.5초마다 ping을 보냄. 4초 넘게 아무것도 안 오면 연결이 멈춘 것 → 닫고 다시 연결
  setInterval(() => {
    if (isOpen() && !pendingSwap && performance.now() - lastRecv > 4000) { nlog('4초간 응답 없음 → 다시 연결'); const c = conn; conn = null; downAt = performance.now(); setConn('lost'); try { c.close(); } catch (e) {} retry(); }
  }, 1000);
  // ---- 라켓 바꾸기·끊기 (12-12 사용자) ----
  //   결과 중심 문구 (12-12 사용자): 이 폰이 지금 어떤 상태인지 + 다음 할 일
  const GATE = {
    wait: ['바꿀지 묻는 중', "경기장 화면에서 '바꾸기'를 누르면 이 휴대폰이 라켓이 돼요"],
    swap: ['다른 휴대폰이 라켓이 됐어요', '이제 쉬어도 돼요. 다시 쓰려면 다시 연결을 눌러요.'],
    no: ['원래 라켓을 계속 써요', '이 휴대폰은 연결되지 않았어요. 바꾸려면 다시 연결을 누른 뒤 경기장 화면에서 바꾸기를 골라요.'],
    drop: ['경기장 화면에서 연결을 끊었어요', '다시 쓰려면 다시 연결을 누르세요.'],
    self: ['라켓 연결을 끊었어요', '다시 쓰려면 다시 연결을 누르세요.'],
    full: ['라켓 자리가 다 찼어요', '경기장에 라켓 2개가 이미 연결돼 있어요. 한 사람이 연결을 끊은 뒤 다시 연결을 누르세요.'],
    // 같은 폰에서 라켓 화면을 두 탭에 열면 경기장이 옛 연결을 닫고({t:'bye', why:'dup'}), 닫힌 탭이 다시 연결하면 또 다른 탭을 밀어내 끝없이 주고받았음 (12-12 QA)
    dup: ['다른 탭에서 이 라켓을 쓰고 있어요', '이 탭에서 쓰려면 아래 버튼을 누르세요. 다른 탭은 연결이 끊겨요.'],
  };
  let gateKey = null;
  function gate(k) {
    const g = $('gate'); gateKey = k || null; g.classList.toggle('hidden', !k); try { updLock(); } catch (e) {} if (!k) return;
    const [h, t] = GATE[k] || GATE.self; $('gateHead').textContent = h; $('gateSub').textContent = t;
    g.classList.toggle('wait', k === 'wait'); $('gateBtn').classList.toggle('hidden', k === 'wait');
    $('gateBtn').textContent = k === 'dup' ? '여기서 쓰기' : '다시 연결';
  }
  // 같은 브라우저의 다른 라켓 탭: 연결을 시작하는 탭이 알리면 나머지 탭은 물러남 (뒤에 열었거나 '여기서 쓰기'를 누른 탭만 씀)
  const tabId = Math.random().toString(36).slice(2, 10);
  let bc = null; try { bc = new BroadcastChannel('pb-racket'); } catch (e) {}
  const claim = () => { try { bc && bc.postMessage({ t: 'claim', tab: tabId, host: hostId, pid }); } catch (e) {} };
  if (bc) bc.onmessage = e => { const m = e.data; if (m && m.t === 'claim' && m.tab !== tabId && m.host === hostId && m.pid === pid && !(stopped && gateKey === 'dup')) { nlog('다른 탭이 이 라켓을 씀'); stopLink('dup'); } };
  function useHere() {   // '여기서 쓰기': 이 탭에서 다시 연결 (보정·시작 상태는 그대로)
    nlog('여기서 쓰기 누름'); claim(); stopped = false; gate(null); clearTimeout(retryTimer); tries = 0; setConn(started ? 'lost' : 'wait'); const c0 = conn; conn = null; try { c0 && c0.close(); } catch (e) {} freshPeer(); connect();   // 처음부터 새로 연결
  }
  function stopLink(why) {   // 다시 연결하지 않음 (이전: 끊기면 1초 뒤 다시 연결해 다른 폰과 자리를 뺏고 뺏겼음)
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
  $('gateBtn').addEventListener('click', () => { if (gateKey === 'dup') useHere(); else location.reload(); });
  setConn('wait');
  claim();
  connect();

  // ---- 손맛: 기술별 진동 + 타구음 ----
  // 세게(스매시·클리어·리프트·롱서브) → 길고 큰 진동 + 큰 '팡' 소리, 약하게(드롭·헤어핀·숏서브) → 짧고 작은 '톡'
  const POWER = { smash: 1.0, clear: 0.8, lift: 0.75, longServe: 0.75, drive: 0.55, push: 0.45, drop: 0.2, hairpin: 0.12, shortServe: 0.15 };
  let actx = null;
  function unlockAudio() {
    try { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; } catch (e) {}   // iOS: 무음 모드여도 소리 나게
    try { if (!actx) { actx = new (window.AudioContext || window.webkitAudioContext)(); actx.onstatechange = updSndLock; } if (actx.state !== 'running') { actx.resume(); const b = actx.createBufferSource(); b.buffer = actx.createBuffer(1, 1, 22050); b.connect(actx.destination); b.start(0); } window.PBHitSound && PBHitSound.load(actx); window.PBSqueak && PBSqueak.load(actx); } catch (e) {}
    setTimeout(updSndLock, 100);
  }
  addEventListener('touchstart', unlockAudio, { passive: true }); addEventListener('touchend', unlockAudio, { passive: true }); addEventListener('click', unlockAudio);
  // 소리 나는 곳(경기장 메뉴, config로 받음): split 나눠서(내 타격음만) / racket 라켓에서만(경기장 소리도 {t:'snd'}로 받아서) / screen 화면에서만(소리 없음, 진동은 그대로)
  let sndAt = 'split', sndHere = true;
  // 라켓에서만인데 소리가 잠겨 있으면(iOS 등은 화면을 눌러야 소리가 남) 안내
  function updSndLock() { document.body.classList.toggle('sndLock', started && sndAt === 'racket' && !(actx && actx.state === 'running')); }
  setInterval(updSndLock, 1000);
  const SND_TECH = Object.keys(POWER);
  function playSnd(m) {   // 경기장이 보낸 소리 (상대 타격음, 발소리)
    if (!sndHere) return;
    if (m.k === 'hit') {
      const tech = SND_TECH.includes(m.tech) ? m.tech : null, p = num(m.p, 0, 1); if (!tech || p == null) return;
      if (!(window.PBHitSound && PBHitSound.play(p, tech))) hitSound(p);
    } else if (m.k === 'step') {
      const g = num(m.g, 0, 1), pan = num(m.pan, -0.5, 0.5); if (g == null) return;
      if (window.PBSqueak) PBSqueak.out(g, pan || 0);
    } else rmtSnd(m);
  }
  // 12-13 사용자 "라켓만이면 관중 소리도 화면에서 나면 안 돼": 라켓에서만일 때 배경음악, 관중 소리, 선수 목소리도 여기서 냄.
  //   경기장은 장면만 알려 줌(bgm: 장면 바뀔 때, crowd: 경기 중인지, res: 결과 징글, pt: 점수 박수, voice: 목소리 한 번). 경기장과 같은 모듈을 씀
  const BGM_SC = ['none', 'res', 'home', 'prac', 'tut', 'duel', 'story', 'st1', 'st2', 'st3'], VSET = /^[MF]\d{1,2}$/;
  const rs = { mods: null, loading: false, sc: 'none', after: 'home', cOn: false, cLive: false, vol: { bgm: 1, crowd: 1, voice: 1 }, muted: false };
  function rMods() {   // 처음 필요할 때 불러옴 (라켓에서만을 안 쓰면 받지 않음)
    if (rs.mods || rs.loading) return rs.mods;
    rs.loading = true;
    const ctx = () => actx, base = k => new URL('assets/' + k + '/', location.href);
    Promise.all([import('./badminton/bgm.js?v=20261213t27'), import('./badminton/crowd.js?v=20261213t27'), import('./badminton/voices.js?v=20261213t27')]).then(([b, c, v]) => {
      rs.mods = { bgm: b.makeBgm({ ctx, base: base('bgm') }), crowd: c.makeCrowd({ ctx, base: base('sounds/crowd') }), voices: v.makeVoices({ ctx, base: base('voice') }) };
      rApply();
    }).catch(() => {}).finally(() => { rs.loading = false; });
    return null;
  }
  function rApply() { const M = rs.mods; if (!M) return; M.bgm.vol = rs.vol.bgm; M.crowd.vol = rs.vol.crowd; M.voices.vol = rs.vol.voice; M.bgm.muted = M.crowd.muted = M.voices.muted = rs.muted; }
  function rmtSnd(m) {
    if (m.k === 'off') { rs.muted = true; rApply(); return; }
    const M = rMods(); rs.muted = false;
    if (m.k === 'bgm') { if (BGM_SC.includes(m.sc)) rs.sc = m.sc; if (BGM_SC.includes(m.after)) rs.after = m.after; }
    else if (m.k === 'crowd') { rs.cOn = m.on === true; rs.cLive = m.live === true; }
    if (!M) return;
    rApply();
    if (m.k === 'res') { rs.sc = 'res'; M.bgm.result(m.win === true, m.champ === true); }
    else if (m.k === 'pt') M.crowd.point(m.mine === true, m.big === true);
    else if (m.k === 'voice') {
      const who = m.who === 'ai' ? 'ai' : 'me', kind = m.kind === 'dive' || m.kind === 'kiai' ? m.kind : null, v = Array.isArray(m.v) && VSET.test(m.v[0]) ? [m.v[0], num(m.v[1], 0.5, 1.5) || 1] : null;
      if (kind && v) M.voices.play(who, v, kind, num(m.amt, 0, 1.5) ?? 1);
    } else if (m.k === 'vpre' && Array.isArray(m.sets)) M.voices.preload(m.sets.filter(x => VSET.test(x)).slice(0, 4));
  }
  setInterval(() => { const M = rs.mods; if (!M || rs.muted || sndAt !== 'racket') return; try { M.bgm.tick(rs.sc, rs.after); M.crowd.tick(rs.cOn, rs.cLive); } catch (e) {} }, 200);
  function hitSound(p) {
    if (!actx || !sndHere) return;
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
  const vibOf = v => { v = Math.round(+v); return Number.isFinite(v) ? Math.max(0, Math.min(3, v)) : 2; };
  let vibLv = vibOf(LS.get('pbVib') ?? 2);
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
    if (!actx || !sndHere) return;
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
      if (sndHere && !(window.PBHitSound && PBHitSound.play(p, tech))) { hitSound(p); if (window.PBHitSound) PBHitSound.last = PBHitSound.ready ? '합성음' : '합성음(소리 파일 아직 못 불러옴)'; }   // 실제 타구음 샘플(기술별), 없으면 합성음
    } else { buzz(8); whoosh(); }   // 헛스윙(결과 화면에서 다시 시작하려고 휘두른 것 포함): 짧은 진동 + 바람 가르는 '휙' 소리
  }

  function send(o) { if (conn && conn.open) conn.send(o); }
  window.PBPhoneSend = send;   // 음성 피드백(js/voice.js)이 노트북에 보낼 때
  window.PBPhoneOpen = () => !!isOpen();   // 라켓 설정(js/racket-settings.js)이 연결됐는지 볼 때

  // ---------- 타임(일시정지): 배드민턴만. 노트북이 멈춤/계속을 정하고 {t:'paused', on}으로 알려 줌 ----------
  const pauseBtn = $('pauseBtn');
  let paused = false, pauseWhy = '', goT = 0;
  // 경기장 화면이 지금 경기 중인지 (12-13 출시 전, 경기장 {t:'stage', v:'match'|'menu'}). null: 아직 못 받음 (예전 경기장) → 예전처럼
  //   menu(홈, 메뉴, 스토리 사다리, 닉네임, 결과 화면 등 경기 밖): 타임아웃 화면과 타임 버튼 대신 '준비 완료' 대기 화면 (paused가 와도 menu가 이김)
  let stage = null;
  const inMenu = () => stage === 'menu';
  const capK = $('pauseCap').querySelector('.k'), capV = $('pauseCap').querySelector('.v');
  function setPaused(on, why = '') {
    paused = !!on; pauseWhy = paused ? why : ''; goReset();
    // 멈춘 이유가 있으면(상대 라켓·노트북을 기다림) '눌러서 계속해요' 대신 이유 (눌러도 안 풀리니까)
    capV.textContent = pauseWhy; capK.textContent = pauseWhy ? '잠시 멈춤' : '타임아웃';   // 타임아웃은 위 버튼(작은 '타임아웃' + '계속')이 알림. 눌러도 안 풀리는 멈춤만 이유를 보여 줌
    $('pauseCap').classList.toggle('why', !!pauseWhy);
    document.body.classList.toggle('paused', paused && !inMenu());
    pauseBtn.classList.toggle('on', paused); pauseBtn.setAttribute('aria-pressed', paused);
    pauseBtn.querySelector('b').textContent = paused ? '계속' : '타임'; pauseBtn.setAttribute('aria-label', paused ? '타임아웃 중, 계속' : '타임');
    if (!paused) $('pauseCap').scrollTop = 0;
    else if (!inMenu()) rsetFold(true);   // 12-13 사용자: 타임마다 설정이 펼쳐져 있으면 볼 게 많음 → 접어 둠
    try { updLock(); } catch (e) {}   // 타임 화면은 눌러야 하는 화면 → 터치 잠금을 잠깐 풂
  }
  // 설정 (12-13 사용자): '설정'을 누르면 아래에 펼침. 타임마다 접힌 채로 시작. shut: true 닫기, false 열기, 없으면 바꾸기
  //   경기 밖 대기 화면의 '설정'도 같은 페이지 (body.mset: 타임이 아니어도 #pauseCap을 보임)
  function rsetFold(shut) { const t = $('tmSet'), open = shut === true ? false : shut === false ? true : t.getAttribute('aria-expanded') !== 'true'; t.setAttribute('aria-expanded', open); $('menuSet').setAttribute('aria-expanded', open && inMenu()); $('tmSetBox').classList.toggle('hidden', !open); $('pauseCap').classList.toggle('set', open); $('pauseCap').scrollTop = 0;
    document.body.classList.toggle('mset', open && inMenu()); try { updLock(); } catch (e) {}
    const mb = $('rsetMore'); if (mb && (mb.getAttribute('aria-expanded') === 'true') !== open) mb.click();   // 12-13 사용자: 설정 페이지에서는 전부 펼쳐 보이기
    if (open) $('setBack').focus({ preventScroll: true }); }
  $('setBack').addEventListener('click', () => { const m = inMenu(); rsetFold(true); $(m ? 'menuSet' : 'tmSet').focus({ preventScroll: true }); });
  $('menuSet').addEventListener('click', () => rsetFold(false));
  function setStage(v) {
    if (v === stage) return;
    const wasSet = $('tmSet').getAttribute('aria-expanded') === 'true';
    stage = v; document.body.classList.toggle('menu', v === 'menu');
    if (wasSet) rsetFold(true);   // 경기 밖 ↔ 경기: 열려 있던 설정 페이지는 닫음
    setPaused(paused, pauseWhy);   // menu면 타임아웃 화면을 감춤, match로 돌아오면 받은 대로
    showPauseBtn(); draw();
  }
  $('tmSet').addEventListener('click', () => rsetFold());
  // 12-13 사용자: 계속을 눌러도 변화가 없으면 답답함 → 누르면 바로 '계속하는 중…', 1.5초 안에 안 풀리면 이유 안내 (경기장이 why를 보내면 그쪽이 우선)
  function goReset() { clearTimeout(goT); goT = 0; const b = $('tmGo'); b.classList.remove('wait'); b.textContent = '계속'; $('pauseCap').classList.remove('stuck'); }
  $('tmGo').addEventListener('click', () => {
    if (!paused || pauseWhy || goT) return;
    askPause(); const b = $('tmGo'); b.classList.add('wait'); b.textContent = '계속하는 중…';
    goT = setTimeout(() => { goT = 0; const b2 = $('tmGo'); b2.classList.remove('wait'); b2.textContent = '계속'; if (paused && !pauseWhy) { capV.textContent = '경기장 화면을 확인해 주세요'; $('pauseCap').classList.add('stuck'); } }, 1500);
  });
  const calDoneOn = () => !!calDoneAt && performance.now() - calDoneAt < CAL_DONE_MS;
  function showPauseBtn() { pauseBtn.classList.toggle('hidden', !started || game !== 'badminton' || !!cal || calDoneOn() || inMenu()); if (game !== 'badminton') setPaused(false); }   // 보정 중엔 숨김: 눌러도 경기장 화면이 보정 때문에 멈춰 있어 아무 일도 없었음 (12-12 플레이테스트)
  const askPause = () => { send({ t: 'pause' }); buzz(20); };
  pauseBtn.addEventListener('click', askPause);
  // 타임 화면에는 채팅, 정면 보정 다시가 같이 있어서 화면 아무 데나 누르면 계속되던 것을 '계속' 버튼으로만

  // 노트북 판정 결과 (맞힘·빠름·늦음·헛스윙): 화면 색 번쩍 + 결과 표시
  const TECH_NAME = { clear: '클리어', drop: '드롭', smash: '스매시', drive: '드라이브', push: '푸시', kill: '네트 킬', hairpin: '헤어핀', lift: '리프트', shortServe: '숏 서브', longServe: '롱 서브' };
  let lastResult = null;   // { r, tech }
  const hist = [], HIST_N = 50;   // 최근 스윙(판정 받은 것)들, [0]이 방금 것. 이번 접속 동안 50개까지 (12-15 사용자: 스크롤해서 더 보기)
  let histSeq = 0;
  let prevShown = null;
  const flashEl = $('flash');
  // 받은 값은 믿지 않음 (12-12 QA: 판정 이름 m.r이 그대로 스윙 기록 innerHTML에 들어갔음) → 정해진 값·타입·범위만 받음
  const has = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);
  const RESULTS = ['hit', 'early', 'late', 'none', 'ignored', 'arm', 'restart', 'ready', 'wait', 'paused'];
  const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : null;
  let overHint = null;   // 경기 끝 결과 화면 안내 { text, until }
  function onData(m) {
    if (!m || typeof m !== 'object' || typeof m.t !== 'string') return;
    if (m.t === 'config') {
      if (pendingSwap) { pendingSwap = false; gate(null); }   // 경기장 화면에서 '바꾸기' → 이 폰이 라켓
      if (has(GAMES, m.game) && m.game !== game) setGame(m.game);
      rawOn = m.raw === true;
      if (window.PBHitSound && typeof m.room === 'boolean') PBHitSound.roomOn = m.room;
      const hv = num(m.hitVol, 0, 2); if (window.PBHitSound && hv != null) PBHitSound.vol = hv;   // 타격음 크기: 경기장 화면 메뉴를 따라감 (0~1.5)
      if (num(m.vib, 0, 3) != null) { vibLv = vibOf(m.vib); LS.set('pbVib', vibLv); }   // 진동 세기: 경기장 화면 메뉴를 따라감 (0 끔 ~ 3 강하게)
      const sv = num(m.shoeVol, 0, 2); if (window.PBSqueak && sv != null) PBSqueak.vol = sv;   // 신발 소리 크기 (라켓에서만일 때 발소리를 여기서 냄)
      if (['split', 'racket', 'screen'].includes(m.sndAt)) sndAt = m.sndAt;
      for (const [k, f] of [['bgm', 'bgmVol'], ['crowd', 'crowdVol'], ['voice', 'voiceVol']]) { const x = num(m[f], 0, 2); if (x != null) rs.vol[k] = x; }   // 음악, 관중, 목소리 크기 (라켓에서만일 때)
      if (sndAt !== 'racket') rs.muted = true; rApply();
      sndHere = m.sndHere !== false; updSndLock();   // 화면에서만이면 이 폰은 소리를 안 냄 (예전 경기장은 이 값을 안 보냄 → 지금처럼 소리 냄)
      if (rawOn) send({ t: 'info', ua: navigator.userAgent, game, mode: det.o.mode, calib: det.calib, hz, orientSrc, screen: [screen.width, screen.height] });
    }
    else if (m.t === 'paused') setPaused(m.on === true, typeof m.why === 'string' ? m.why.slice(0, 40) : '');
    else if (m.t === 'calSkip') { if (cal) endCal('skip'); }   // 경기장 화면에서 '건너뛰고 경기하기'
    else if (m.t === 'slot') {   // 경기장 화면이 정해 준 자리: 2인이면 P1 남색 / P2 라임
      slotName = typeof m.name === 'string' ? m.name.slice(0, 16) : ''; document.body.classList.toggle('slot2', m.p === 2); document.body.classList.toggle('slot1', m.p === 1 && m.mp2 === true);
      if (isOpen()) setConn('ok');
    }
    else if (m.t === 'pending') { pendingSwap = true; gate('wait'); }
    else if (m.t === 'bye') stopLink(has(GATE, m.why) && m.why !== 'wait' ? m.why : 'drop');   // why: swap·no·drop·dup (모르는 값이면 '경기장 화면에서 끊었어요')
    else if (m.t === 'full') stopLink('full');   // 거절: 연결됨·시작하기를 감추고 이유와 다음 할 일만 (이전: 'READY 연결됨'과 '이미 2개'가 같이 떴음)
    else if (m.t === 'snd') playSnd(m);   // 소리 나는 곳이 라켓에서만: 경기장 소리
    else if (m.t === 'ping') send({ t: 'pong', a: num(m.a, -1e15, 1e15), b: Date.now(), hz });
    else if (m.t !== 'result') return;
    else if (!RESULTS.includes(m.r)) return;
    else if (m.r === 'arm' || m.r === 'restart' || m.r === 'ready') {   // ready: GAME START 준비 스윙
      // 결과 화면에서 다시 시작하려고 휘두름: 두 번 다 '휙' + 길게 진동 (두 번째는 두 번 울려 다시 시작을 알림). 스윙 기록에는 안 넣음
      whoosh(); buzz(m.r === 'restart' ? [160, 70, 220] : 140);
      if (prevShown) { last = prevShown.last; lastResult = prevShown.lastResult; }
      // 경기장이 따로 '결과 화면' 상태를 보내지 않아서, 결과 화면 스윙 판정(arm·restart)을 받았을 때만 안내 (arm은 5초 안에 한 번 더 휘둘러야 다시 시작)
      overHint = m.r === 'arm' ? { text: '경기 끝! 한 번 더 휘두르면 다시 시작해요', until: performance.now() + 5000 } : m.r === 'restart' ? { text: '새 경기 시작!', until: performance.now() + 2500 } : null;
      draw(); if (overHint) setTimeout(draw, overHint.until - performance.now() + 50);
    }
    else if (m.t === 'result' && m.r === 'ignored') {
      // 경기장 화면이 무시한 스윙(손 흔들림·치고 난 뒤 따라 나온 약한 동작): 화면을 그 전 스윙으로 되돌림
      //   (이전: 서브 직후 이런 동작이 오면 큰 글씨가 그 동작으로 바뀌고 판정이 비어서, 방금 친 서브가 안 보였음)
      if (prevShown) { last = prevShown.last; lastResult = prevShown.lastResult; }
      draw();
    }
    else {
      const tech = m.r === 'hit' && has(TECH_NAME, m.tech) ? m.tech : null;
      overHint = null;
      hitFeedback(m.r, tech);
      lastResult = { r: m.r, tech };
      // 'none'(헛스윙·결과 화면에서 아직 못 받는 스윙·2인에서 내 차례 아님)은 기록에 쌓지 않음 (12-12 QA: 결과 화면 스윙이 헛스윙으로 쌓였음)
      if (last && !cal && m.r !== 'none') {   // 같은 스윙에 판정이 또 오면 새 줄을 만들지 않고 고침
        const e = { id: ++histSeq, sw: last, r: m.r, tech, d: last.d, side: last.side, h: last.h, s: last.s };
        if (hist[0] && hist[0].sw === last) hist[0] = e; else { hist.unshift(e); if (hist.length > HIST_N) hist.pop(); }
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
    if (startBtn.dataset.reload) { location.reload(); return; }   // 필요한 파일을 못 받았을 때
    if (startBtn.dataset.retry) { nlog('다시 연결 누름'); clearTimeout(retryTimer); tries = 0; downAt = performance.now(); downFails = 0; updNetHelp(); setConn('wait'); claim(); connect(); return; }   // 경기장 화면·연결 서버를 못 찾았을 때
    // 아이폰, 아이패드 (12-13 출시 전): 센서 권한은 누른 순간 바로 물어야 함 → 권한 요청을 맨 먼저 (둘 다 기다리기 전에 부름), 전체 화면은 그 뒤에
    const ask = E => { try { return typeof E !== 'undefined' && typeof E.requestPermission === 'function' ? Promise.resolve(E.requestPermission()) : null; } catch (e) { return Promise.reject(e); } };
    const pMotion = ask(window.DeviceMotionEvent), pOrient = ask(window.DeviceOrientationEvent);
    if (pOrient) pOrient.catch(() => {});   // 방향 센서 권한은 없어도 진행 (좌우 판정만 못 함)
    const IOS = /iP(hone|od|ad)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (pMotion) {
      let r;
      try { r = await pMotion; }
      catch (e) {   // 권한 요청 자체가 실패 (누른 순간이 아니라고 보는 등): 거부와 같게 시작 버튼과 안내를 남겨 다시 누를 수 있게
        console.warn('requestPermission', e); nlog('센서 권한 요청 실패: ' + (e && e.name || e));
        msg.textContent = '동작 센서 권한을 받지 못했어요. 시작하기를 다시 눌러 허용을 골라 주세요.';
        return;
      }
      // iOS는 'granted'/'denied'. 최신 크롬은 이 함수가 있지만 'prompt' 등을 돌려줄 수 있어 'denied'만 실패로 봄
      if (r === 'denied') {   // 브라우저마다 다시 허용하는 곳이 다름 (12-12 QA: 안드로이드에도 Safari 설정이라고 나왔음)
        msg.textContent = IOS
          ? '동작 센서 권한이 거부됐어요. 이 탭을 닫고 QR 코드로 다시 열어 허용을 눌러 주세요. 다시 묻지 않으면 설정 앱 > Safari > 고급 > 웹 사이트 데이터에서 이 사이트를 지워 주세요.'
          : '동작 센서 권한이 거부됐어요. 주소창 옆 사이트 설정에서 동작 센서를 허용한 뒤 새로고침해 주세요.';
        return;
      }
    }
    if (pOrient) { try { await pOrient; } catch (e) {} }
    if (/센서 권한/.test(msg.textContent)) msg.textContent = '';   // 다시 눌러 허용됨
    goFull();
    window.addEventListener('devicemotion', onMotion);
    if (window.__pbStartHook) window.__pbStartHook();
    started = true; updSndLock(); send({ t: 'live' });   // 경기장 화면: 새 라켓이 준비됨 → 멈춘 경기 이어 감
    document.body.classList.add('live'); showPauseBtn(); draw();   // draw: 시작했다는 것(go)을 경기장 화면에 바로 알림
    hero.classList.add('hidden'); live.classList.remove('hidden');
    keepAwake();
    setTimeout(() => { if (!samples) msg.textContent = '센서 값이 안 들어와요. HTTPS 주소인지, 휴대폰 브라우저인지 확인하세요.'; }, 1500);
  });

  let wakeLock = null;
  async function keepAwake() {
    try { if ('wakeLock' in navigator) { wakeLock = await navigator.wakeLock.request('screen'); } }
    catch (e) { nlog('화면 꺼짐 방지 실패: ' + e.name); msg.textContent = '화면이 꺼지지 않게 자동 잠금 시간을 늘려 주세요'; }
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && started) keepAwake(); });

  // ---------- 스윙 감지 (v2: js/swing-v2.js) ----------
  const det = new SwingV2({ mode: LS.get('pbMode2') === 'accurate' ? 'accurate' : 'fast' });   // 12-12: 기본 '빠름' (정확 모드는 스윙마다 0.25초 늦게 보내 온라인에서 공이 튐). 예전 pbMode는 시작할 때 늘 저장돼 무시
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
    // 12-14 사용자: 포핸드 세게, 약하게, 백핸드 세게, 약하게 한 번씩 → 라켓이 세기를 잘 알아보는지 확인하고, 센 스윙으로 사람마다 세기 기준을 맞춤.
    //   정면 방향(up/down)은 이 4번 스윙의 화면 방향으로 채움 (경기 좌우는 타이밍과 손목 돌림으로 정해서 정면값은 기록용)
    badminton: { steps: ['fs', 'fw', 'bs', 'bw'], n: 2, pow: true, need: ['up', 'down'], key: 'pbCalib', want: k => k[0] === 'f' ? 'fore' : 'back',
      name: { fs: '포핸드 세게', fw: '포핸드 약하게', bs: '백핸드 세게', bw: '백핸드 약하게' } },
    pingpong: { steps: ['fore', 'back'], n: CAL_N, need: ['fore', 'back'], key: 'ttCalib', want: k => k, name: { fore: '포핸드', back: '백핸드' } },
  };
  let game = 'badminton', G = GAMES[game];
  let cal = null;   // { i: 단계번호, got: { 키: [] } } — 보정 중일 때만
  function loadCalib() {
    const saved = SS.json(G.key, null);
    det.calib = Object.assign({ up: null, down: null, fore: null, back: null }, saved || {});
  }
  loadCalib();
  function calibrated() { return G.need.every(k => det.calib[k] != null); }
  function setGame(g) {
    if (!has(GAMES, g)) return;
    game = g; G = GAMES[g]; det.o.game = g; loadCalib();
    document.title = g === 'pingpong' ? '폰 탁구 라켓' : '폰민턴 라켓';
    showPauseBtn();   // 탁구 게임에는 타임이 없음
    if (started && !calibrated()) startCalib(); else draw();
  }
  // calEnd: 마지막 보정이 어떻게 끝났는지('done' 끝까지 · 'skip' 건너뜀) → 경기장 화면이 '보정 끝' 확인을 보여 줄지 정함
  let calEnd = null, calDoneAt = 0;
  function startCalib() { cal = { i: 0, got: Object.fromEntries(G.steps.map(k => [k, []])), pk: {}, face: { up: [], down: [] }, bad: 0, miss: 0 }; calEnd = null; calDoneAt = 0; showPauseBtn(); draw(); }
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
  // 12-13 친구 아이폰: 세게 휘둘러도 '강'이 거의 안 나옴 → iOS 웹은 가속도 값이 약 8g에서 잘리고 초당 60번이라 정점을 놓침(세기값이 100 안팎에서 막힘).
  //   iOS는 최대 1/0.4배까지 키우고, 표본이 적을 때도 0.55배(약 1.8배 키움)에서 시작. 다른 폰도 최대 1/0.5배(이전 1/0.6)
  const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const POW_REF = 195, POW_MIN = IOS ? 0.4 : 0.5, POW_N = 80, POW_START = IOS ? 0.55 : 1;
  let powHist = []; { const v = LS.json('pbPow', []); if (Array.isArray(v)) powHist = v.filter(Number.isFinite).slice(-POW_N); }
  // 12-14: 보정의 센 스윙 두 번(포핸드, 백핸드) 평균으로 시작값을 정함 → 첫 경기부터 이 사람 힘에 맞음. 그 뒤엔 경기 스윙으로 다듬음
  let powCal = +LS.get('pbPowCal') || 0;
  const powStart = () => powCal > 0 ? Math.max(POW_MIN, Math.min(1, powCal / POW_REF)) : POW_START;
  const powK = () => {
    const POW_START = powStart();
    if (powHist.length < 4) return POW_START;
    const a = powHist.slice().sort((x, y) => x - y), p85 = a[Math.min(a.length - 1, Math.floor(0.85 * (a.length - 1) + 0.5))];
    const raw = Math.max(POW_MIN, Math.min(1, p85 / POW_REF));
    return POW_START - (POW_START - raw) * Math.min(1, powHist.length / 12);
  };
  function powAdapt(d) {
    if (game === 'pingpong' || d.peak == null) return;
    if (!d.soft && d.peak >= 40) { powHist.push(d.peak); if (powHist.length > POW_N) powHist.shift(); LS.set('pbPow', JSON.stringify(powHist.map(v => Math.round(v)))); }
    const k = powK();
    d.peakRaw = d.peak; d.powK = +k.toFixed(3);
    if (k >= 0.999) return;
    d.peak = d.peak / k; if (d.vMag != null) d.vMag = d.vMag / k;
    const o = det.o.strength; d.s = d.peak < o[0] ? 'weak' : d.peak < o[1] ? 'mid' : 'strong';
  }
  // 보정 스윙 하나 처리
  //   방향(포/백)이 3번 연속 다르게 잡히면 그냥 받음 (쥐는 법에 따라 포/백 구분이 뒤집히는 폰이 있어도 막히지 않게)
  //   약하게: 같은 쪽 센 스윙의 1/CAL_RATIO보다 세면 다시. 두 번 연속이면 센 스윙이 실수로 약했던 것으로 보고 그 쪽을 '세게'부터 다시
  const CAL_RATIO = 1.4, CAL_STRONG_MIN = 50;
  function calNote(d, msg, pat = [30, 60, 30]) { buzz(pat); last = Object.assign({ calNote: msg }, d); draw(); }
  function calSwing(d) {
    const step = G.steps[cal.i], weakStep = !!G.pow && step[1] === 'w';
    if (d.soft && !weakStep) return;   // 센 스윙 보정은 제대로 휘두른 스윙만
    if (d.side !== G.want(step) && ++cal.miss < 3) return calNote(d, `지금은 ${G.name[step]} 차례예요`);
    if (!G.pow && d.scrH == null) return calNote(d, `지금은 ${G.name[step]} 차례예요`);
    if (G.pow) {
      if (!weakStep && d.peak < CAL_STRONG_MIN) return calNote(d, '조금 더 세게 휘두르세요');
      if (weakStep) {
        const sg = cal.got[step[0] + 's'], strong = sg.length ? sg.reduce((x, y) => x + y, 0) / sg.length : 0;   // 12-14: 단계마다 2번 → 센 스윙 평균과 비교
        if (strong && d.peak * CAL_RATIO > strong) {
          if (++cal.bad >= 2) {   // 약하게를 두 번 못 함 → 센 스윙부터 다시
            cal.bad = 0; cal.miss = 0; cal.got[step] = []; cal.i--; cal.got[G.steps[cal.i]] = [];
            return calNote(d, '세게부터 다시 해요. 힘껏 휘두르세요', [30, 60, 30, 60, 30]);
          }
          return calNote(d, '더 약하게, 살살 휘두르세요');
        }
      }
      cal.pk[step] = d.peak;
      if (d.scrH != null && cal.face[d.d]) cal.face[d.d].push(d.scrH);
    }
    cal.got[step].push(G.pow ? d.peak : d.scrH); cal.bad = 0; cal.miss = 0;
    // 한 번 인식될 때마다 진동 (단계 끝은 두 번, 보정 끝은 길게)
    const nDone = cal.got[step].length, lastStep = cal.i === G.steps.length - 1;
    buzz(nDone < G.n ? 60 : lastStep ? [120, 80, 120, 80, 250] : [80, 60, 80]);
    { const ce = $('cal'); ce.classList.remove('ok'); void ce.offsetWidth; ce.classList.add('ok'); }
    if (nDone >= G.n) {
      if (!lastStep) cal.i++;
      else {
        const c = {};
        if (G.pow) {
          const all = cal.face.up.concat(cal.face.down), m = a => a.length ? SwingV2.circMean(a) : null;
          c.up = m(cal.face.up) ?? m(all) ?? 0; c.down = m(cal.face.down) ?? m(all) ?? 0;
          // 사람마다 힘: 센 스윙 둘의 평균을 시작값으로, 예전 사람의 경기 기록은 비움 (같은 폰을 다른 사람이 쓸 수 있음)
          const avg = a => a.reduce((x, y) => x + y, 0) / a.length; powCal = (avg(cal.got.fs) + avg(cal.got.bs)) / 2; LS.set('pbPowCal', String(Math.round(powCal)));
          powHist = []; LS.set('pbPow', '[]');
        } else for (const k of G.steps) c[k] = SwingV2.circMean(cal.got[k]);
        Object.assign(det.calib, c);
        SS.set(G.key, JSON.stringify(c));
        endCal('done');   // 마지막 보정 스윙은 큰 글씨에 남기지 않음
        if (rawOn) send({ t: 'info', ua: navigator.userAgent, game, mode: det.o.mode, calib: det.calib, powCal: Math.round(powCal), hz, orientSrc, screen: [screen.width, screen.height] });
        return;
      }
    }
    last = d; draw();
  }
  det.onSwing = d => {
    if (cal) { if (!(window.__pbTyping && window.__pbTyping())) calSwing(d); return; }
    if (window.__pbTyping && window.__pbTyping()) return;   // 타임 화면에서 글을 적는 중(+ 놓은 뒤 잠깐)·말로 입력 중: 흔들림을 스윙으로 보내지 않음
    // 진동·소리는 노트북이 판정한 결과(기술)를 받은 뒤 hitFeedback()에서 세기별로 냄
    powAdapt(d);   // 사람마다 다른 힘: 이 폰 주인의 센 스윙 세기에 맞춰 세기값을 키움 (약한 사람도 스매시가 나오게)
    const ts = Date.now() - (performance.now() - d.peakT);   // 꼭짓점 순간의 시각(노트북 시계 비교용)
    send({ t: 'swing', s: d.s, d: d.d, h: d.h, side: d.side, gz: d.gz, pre: d.pre, dur: d.dur, vMag: d.vMag, gyroPk: d.gyroPk, pkG: d.pkG, gpost: d.gpost, soft: d.soft, peakRaw: d.peakRaw, powK: d.powK, dh600: d.dh600, dh100: d.dh100, orientSrc, scrH: d.scrH, lat: d.lat, peakT: epoch(d.peakT), fireT: epoch(d.fireT), mode: det.o.mode, peak: d.peak, vz: d.vUp, yaw: d.lat == null ? 0 : d.lat, ts, detect: d.lagMs, lagMs: d.lagMs });
    prevShown = { last, lastResult };   // 이 스윙이 무시되면 되돌릴 화면
    last = d; lastResult = null; draw();
  };

  // 모드: 정확(250ms 기다려 가장 큰 꼭짓점) / 빠름 — 진단 패널 안
  function setMode(m) {
    det.o.mode = m; LS.set('pbMode2', m);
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
  const LSTR = { weak: '약', mid: '중', strong: '강' }, LD = { up: '언더핸드', down: '오버헤드' }, LH = { left: '← 왼쪽', center: '가운데', right: '오른쪽 →' };
  const LR = { paused: '타임 중 (멈춤)', wait: '제자리로 가는 중', early: '빨랐어요', late: '늦었어요', none: '헛스윙' };
  const strEls = [...document.querySelectorAll('#str > div')];
  const DIR_PATH = { right: 'M4 12h15M13 6l6 6-6 6', left: 'M20 12H5M11 6l-6 6 6 6', center: 'M12 20V5M6 11l6-6 6 6' };   // 방향 칩 화살표
  const HJ = { hit: '맞힘', early: '빠름', late: '늦음', wait: '이동 중', paused: '타임' };   // 스윙 기록의 판정 칩
  // ---------- 파워 게이지 (시안 2): 사선 막대 12개가 세기만큼 차오름. 약 1~4칸, 중 5~8칸, 강 9~12칸 (세기값으로 칸 안에서 더 나눔) ----------
  const gaugeEl = $('gauge'), gBars = [...gaugeEl.querySelectorAll('.fl rect')];
  let gaugeSw = null;
  function barsOf(d) {
    const o = det.o.strength, p = d.peak, lv = ['weak', 'mid', 'strong'].indexOf(d.s);
    if (lv < 0) return 0;
    if (typeof p !== 'number' || !Number.isFinite(p)) return (lv + 1) * 4;
    const f = lv === 0 ? p / o[0] : lv === 1 ? (p - o[0]) / (o[1] - o[0]) : (p - o[1]) / (o[1] * 0.4);
    return lv * 4 + 1 + Math.max(0, Math.min(3, Math.floor(f * 4)));
  }
  function drawPower(hitNow) {
    const show = !!last && !cal && game !== 'pingpong' ? last : null;
    const n = show ? barsOf(show) : 0;
    gBars.forEach((r, i) => r.classList.toggle('on', i < n));
    gaugeEl.classList.toggle('hot', hitNow && n > 0);
    gaugeEl.setAttribute('aria-label', show && has(LSTR, show.s) ? `세기 ${LSTR[show.s]}` : '세기');
    if (show !== gaugeSw) { gaugeSw = show; gaugeEl.classList.remove('go'); if (n) { void gaugeEl.offsetWidth; gaugeEl.classList.add('go'); } }
    document.body.classList.toggle('hitOn', hitNow);
    // 타구 속도: 맞혔고 속도가 왔으면 큰 숫자, 아니면 윤곽만 있는 000. 옆에는 직전에 맞힌 속도
    const kb = $('kmhBox'), kn = $('kmhNum'), kv = hitNow && lastResult.kmh != null ? lastResult.kmh : null;
    kb.classList.toggle('hidden', game === 'pingpong');
    if (kb.classList.contains('on') !== (kv != null) || kn.textContent !== (kv != null ? String(kv) : '000')) { kb.classList.toggle('on', kv != null); kn.textContent = kv != null ? String(kv) : '000'; }
    const pk = hist.find(e => e.sw !== last && e.kmh != null), lastTxt = pk ? String(pk.kmh) : '';
    const lb = $('kmhLast'); if (lb.dataset.v !== lastTxt) { lb.dataset.v = lastTxt; lb.replaceChildren(...(pk ? [document.createTextNode('직전'), Object.assign(document.createElement('b'), { textContent: lastTxt })] : [])); }
    const fk = kb.className + '|' + kn.textContent + '|' + lastTxt; if (fk !== kmhFitKey) { kmhFitKey = fk; fitKmh(); }
  }
  // 12-16 사용자: 큰 속도 숫자(298)가 커서 옆의 'km/h'가 화면 밖으로 잘렸음 → 숫자 + km/h + 직전 기록이 한 줄 폭에 들어가게 숫자 글자를 줄임
  //   (CSS 크기에서 시작해 넘칠 때만 줄임. 글꼴이 늦게 오거나 화면 크기, 방향이 바뀌어도 다시 맞춤)
  let kmhFitKey = '';
  function fitKmh() {
    const kb = $('kmhBox'), kn = $('kmhNum');
    kn.style.fontSize = '';
    const avail = kb.clientWidth; if (!avail || !kn.offsetWidth) return;   // 숨겨져 있음
    const gap = parseFloat(getComputedStyle(kb).columnGap) || 0, fs = parseFloat(getComputedStyle(kn).fontSize) || 0;
    let other = 0;
    for (const el of kb.children) if (el !== kn && el.offsetWidth) other += el.offsetWidth + gap;
    const room = avail - other - fs * .08;   // 기울임(skew, 이탤릭)으로 오른쪽에 조금 더 튀어나오는 만큼 여유
    if (kn.offsetWidth > room && room > 0) kn.style.fontSize = Math.max(36, Math.floor(fs * room / kn.offsetWidth)) + 'px';
  }
  if (window.ResizeObserver) new ResizeObserver(() => fitKmh()).observe($('kmhBox'));
  if (document.fonts) { document.fonts.addEventListener && document.fonts.addEventListener('loadingdone', () => fitKmh()); document.fonts.ready.then(() => fitKmh()).catch(() => {}); }
  // 보정 상태를 경기장 화면에도 알림 → 경기장 화면에 '라켓 보정 중' 카드가 뜨고 경기가 멈춤 (바뀔 때만 보냄)
  let calSent = null;
  function sendCal() {
    // go: '시작하기'를 눌렀는지 (경기장 화면 GAME START가 '라켓 화면에서 시작하기를 눌러요'를 보여 줄지), end: 보정이 끝까지 됐는지·건너뛰었는지
    const st = cal ? { t: 'calib', on: true, i: cal.i, N: G.n, steps: G.steps.map(k => G.name[k]), n: G.steps.map(k => cal.got[k].length), go: started } : { t: 'calib', on: false, go: started, end: calEnd };
    const k = JSON.stringify(st); if (k === calSent || !(conn && conn.open)) return;
    calSent = k; send(st);
  }
  let histShown = null, histTop = 0;
  // 아래에 더 있으면 목록 끝을 흐리게 (스크롤할 수 있다는 표시)
  function histMore() { const l = $('histList'); l.classList.toggle('more', l.scrollHeight - l.scrollTop - l.clientHeight > 4); }
  $('histList').addEventListener('scroll', histMore, { passive: true });
  addEventListener('resize', () => setTimeout(histMore, 50));
  function draw() {
    sendCal();
    updLock();
    // 정면 보정 카드: 단계 + 진행 막대
    const calEl = $('cal');
    calEl.classList.toggle('hidden', !cal);
    $('calDone').classList.toggle('hidden', !!cal || !calDoneOn()); showPauseBtn();
    if (cal) {
      const step = G.steps[cal.i];
      $('calStep').textContent = `라켓 보정 ${cal.i + 1} / ${G.steps.length}단계`;
      $('calText').textContent = G.n > 1 ? `${G.name[step]} ${G.n}번` : G.name[step];
      // 동작 애니메이션 (배드민턴만): 올려치기 = 아래에서 위로, 내려치기 = 머리 위에서 아래로
      const an = $('calAnim');
      if (an) {
        an.style.display = game === 'badminton' ? '' : 'none';
        an.className = 'up nost';   // 4단계 보정은 그림 없이 글로 (그림은 언더, 오버헤드 동작뿐)
        an.setAttribute('aria-label', G.name[step]);
        const hand = step[0] === 'f' ? '포핸드' : '백핸드';
        $('calTip').innerHTML = step[1] === 's' ? `경기장 화면 쪽으로 <b class="hl">${hand}</b>를 <b class="hl">힘껏 세게</b> 휘두르세요`
          : `같은 ${hand}를 <b class="hl">살살 약하게</b> 휘두르세요`;
      }
      $('calProg').innerHTML = G.steps.map((k, si) => Array.from({ length: G.n }, (_, j) => {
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
      res.textContent = r === 'hit' ? (game === 'pingpong' && has(TECH_NAME, lastResult.tech) ? '맞힘 ' + TECH_NAME[lastResult.tech] : '맞힘') : has(LR, r) ? LR[r] : '헛스윙';   // 배드민턴은 기술 이름을 아래 큰 글씨로
      if (r === 'hit' && /[?&]dev\b/.test(location.search) && window.PBHitSound && PBHitSound.last) res.textContent += ', 🔊' + PBHitSound.last + (PBHitSound.failed.length ? `, 실패 ${PBHitSound.failed.length}` : '');
      if (r === 'hit' && lastResult.kmh != null && game !== 'pingpong') { const k = document.createElement('span'), u = document.createElement('em'); k.className = 'kmh'; u.textContent = 'km/h'; k.append(String(lastResult.kmh), u); res.append(k); }   // 타구 속도
    } else res.className = 'wait';
    if (overHint && performance.now() < overHint.until && !cal) { res.className = 'none'; res.textContent = overHint.text; }   // 경기 끝 결과 화면
    { const ms = $('menuSub'), t = overHint && performance.now() < overHint.until ? overHint.text : '경기장 화면에서 골라 주세요'; if (ms.textContent !== t) ms.textContent = t; }   // 경기 밖 대기 화면 안내
    const hitNow = !cal && !!last && !!lastResult && lastResult.r === 'hit' && !(overHint && performance.now() < overHint.until);
    // 12-11 사용자: '방금 뭘로 인식됐는지 라켓(폰)에서도 보고 싶다' → 맞히면 큰 글씨가 기술 이름(스매시·헤어핀…), 스윙 방향은 아래 칩으로
    const hitTech = game !== 'pingpong' && !cal && last && lastResult && lastResult.r === 'hit' && has(TECH_NAME, lastResult.tech) && TECH_NAME[lastResult.tech];
    big.textContent = !last ? '휘둘러 보세요' : hitTech ? hitTech : game === 'pingpong' ? LSIDE[last.side] || '-' : LD[last.d] || '-';
    big.className = !last ? 'idle' : hitTech ? 'tech' : '';
    drawPower(hitNow);
    // 칩·기록은 DOM으로 만들고 글자는 textContent로만 넣음 (innerHTML에 값을 넣지 않음)
    const el = (tag, text, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const chips = [];
    if (last) {
      if (game === 'pingpong') chips.push(el('span', last.d === 'up' ? '드라이브 ↑' : '커트 ↓'));
      else { if (hitTech && has(LD, last.d)) chips.push(el('span', LD[last.d])); }
      if (game !== 'pingpong' && has(LSIDE, last.side)) chips.push(el('span', LSIDE[last.side], last.side));
      if (has(LH, last.h)) {   // 방향: 글자 대신 화살표 (오른쪽 →, 왼쪽 ←, 가운데 ↑ 앞으로). 화면 읽기용 이름은 aria-label
        const d = el('span', null, 'dir'), name = LH[last.h].replace(/ ?[←→] ?/g, '');
        d.setAttribute('role', 'img'); d.setAttribute('aria-label', name); d.title = name;
        const NS = 'http://www.w3.org/2000/svg', sv = document.createElementNS(NS, 'svg'), pa = document.createElementNS(NS, 'path');
        sv.setAttribute('viewBox', '0 0 24 24'); sv.setAttribute('aria-hidden', 'true');
        pa.setAttribute('d', DIR_PATH[last.h]); pa.setAttribute('fill', 'none'); pa.setAttribute('stroke', 'currentColor'); pa.setAttribute('stroke-width', '3'); pa.setAttribute('stroke-linecap', 'round'); pa.setAttribute('stroke-linejoin', 'round');
        sv.append(pa); d.append(sv); chips.push(d);
      }
    }
    $('chips').replaceChildren(...chips);
    // 이전 스윙 목록: 방금 것([0])은 위 큰 글씨에 있으니 그 앞의 것들만. 목록 칸 안에서 스크롤
    const prev = game === 'pingpong' || cal ? [] : hist.filter(e => e.sw !== last);   // 위 큰 글씨에 나온 스윙만 뺌
    $('hist').classList.toggle('hidden', !prev.length);
    // 0.5초마다 다시 그리므로, 바뀐 게 있을 때만 목록을 새로 만듦 (스크롤하는 중에 목록이 갈리면 관성 스크롤이 끊김)
    const histKey = prev.map(e => e.id + e.r + (e.kmh ?? '')).join(',');
    if (histKey !== histShown) {
    const histList = $('histList'), newTop = prev.length && prev[0].id !== histTop;
    histShown = histKey; histTop = prev.length ? prev[0].id : 0;
    $('histN').textContent = prev.length > 1 ? prev.length : '';
    histList.replaceChildren(...prev.map(e => {
      // 판정 칩(맞힘, 빠름, 늦음) + 이름(맞힌 기술, 못 맞히면 스윙 방향) + 어떻게 인식됐는지 + 타구 속도
      const dirName = has(LD, e.d) ? LD[e.d].replace(/ ?[↑↓←→] ?/g, '') : '-';
      const name = e.r === 'hit' ? (has(TECH_NAME, e.tech) ? TECH_NAME[e.tech] : '맞힘') : (e.r === 'early' || e.r === 'late') ? dirName : has(LR, e.r) ? LR[e.r] : '헛스윙';
      const how = [[e.r === 'hit' ? LD : {}, e.d], [LSIDE, e.side], [LH, e.h], [LSTR, e.s]].filter(([o, k]) => has(o, k)).map(([o, k]) => o[k].replace(/ ?[↑↓←→] ?/g, '')).join(', ');
      const li = el('li', null, e.r === 'hit' ? 'hit' : 'miss');
      li.append(el('i', HJ[e.r] || '헛스윙', 'j'), el('b', name), el('span', how));
      if (e.kmh != null) { const k = el('em', String(e.kmh)); k.append(el('small', 'km/h')); li.append(k); }
      return li;
    }));
    if (newTop) histList.scrollTop = 0;   // 새 스윙이 들어오면 맨 위(최신)로
    histMore();
    }
    strEls.forEach((el, i) => el.classList.toggle('on', !!last && ['weak', 'mid', 'strong'].indexOf(last.s) >= i));

    // 진단 (열려 있을 때만 갱신)
    if (diagEl.classList.contains('hidden')) return;
    const c = det.calib;
    $('calState').textContent = !calibrated() ? '보정 안 됨 → 좌우는 항상 가운데' :
      `보정됨: ${G.steps.map(k => G.name[k] + ' ' + c[k].toFixed(0) + '°').join(', ')}`;
    info.textContent = (!last || last.peak == null ? '아직 스윙 없음\n' :
      `세기 ${LSTR[last.s] || '-'}, 세기값 ${last.peak.toFixed(0)}${last.powK && last.powK < 0.999 ? ` (실제 ${last.peakRaw.toFixed(0)} × 힘 보정 ${(1 / last.powK).toFixed(2)})` : ''}  (기준 ${det.o.strength[0]} / ${det.o.strength[1]})\n` +
      `수직속도 ${last.vUp.toFixed(2)} m/s   회전z ${last.side === 'fore' ? '+' : '−'}   좌우각 ${last.lat == null ? '-' : last.lat.toFixed(0) + '°'}\n` +
      `꼭짓점→전송 ${last.lagMs}ms\n`) +
      `센서 ${hz || '-'}Hz (${samples}개)   방향센서 ${orientCount ? '○ ' + orientSrc : '× (좌우 판정 불가)'}`;
    $('dev').textContent = `경기장 ID  ${hostId}\n내 ID      ${peer && peer.id || '-'}\n연결       ${isOpen() ? '열림' : '닫힘'}\n게임       ${game}, 판정 ${det.o.mode}\n화면       ${screen.width}×${screen.height} @${devicePixelRatio}\n${navigator.userAgent}`;
  }
  // ---------- 터치 잠금 (12-15 사용자: 치다가 라켓 화면이 눌리지 않게) ----------
  //   잠그면 화면 터치(버튼, 메뉴, 채팅, 스크롤, 확대, 길게 누르기)를 다 무시함. 센서(스윙 감지)는 그대로.
  //   풀기: 자물쇠를 1초 길게 누름 (둘레가 차오름). 짧게 누르면 '길게 눌러 풀기' 안내만.
  //   고른 것은 이 탭(sessionStorage)에 기억 → 다시 연결(새로고침) 뒤 시작하면 다시 잠김.
  //   경기 중이고 연결돼 있고 보정·안내 화면이 없을 때만 잠김 (끊기거나 눌러야 할 화면이 뜨면 저절로 풀려서 갇히지 않게, 돌아오면 다시 잠김)
  const lockBtn = $('lockBtn'), lockHint = $('lockHint'), LOCK_KEY = 'pbTouchLock', LOCK_HOLD = 1000;
  let lockWant = SS.get(LOCK_KEY) === '1', locked = false, lockHoldT = null, lockPress = false;
  const canLock = () => started && isOpen() && !stopped && !pendingSwap && !gateKey && !cal && !(paused && !inMenu()) && !document.body.classList.contains('mset');
  function hint(t, ms = 1800) {
    lockHint.textContent = t; lockHint.classList.add('on');
    clearTimeout(lockHint._t); lockHint._t = setTimeout(() => lockHint.classList.remove('on'), ms);
  }
  function updLock() {
    const can = canLock(), on = lockWant && can;
    lockBtn.classList.toggle('hidden', !can);
    if (on === locked) return;
    locked = on; document.body.classList.toggle('tlock', on);
    lockBtn.setAttribute('aria-pressed', on); lockBtn.setAttribute('aria-label', on ? '터치 잠금 켜짐, 길게 눌러 풀기' : '터치 잠금');
    if (on) { pillMenu(false); voxStop(); diagEl.classList.add('hidden'); if (!wakeLock || wakeLock.released) keepAwake(); }
    else { lockHoldEnd(false); if (lockWant) hint('눌러야 할 화면이라 잠금을 잠깐 풀었어요', 2500); }
  }
  function setLock(on) { lockWant = on; SS.set(LOCK_KEY, on ? '1' : '0'); updLock(); }
  function lockHoldEnd(done) {
    clearTimeout(lockHoldT); lockHoldT = null; lockBtn.classList.remove('hold');
    if (done) { setLock(false); buzz([40, 60, 40]); hint('터치 잠금 꺼짐', 1200); }
  }
  // 잠긴 동안: 자물쇠를 빼고 모든 터치·클릭을 가장 먼저(window, 캡처 단계) 받아서 버림. 화면이 직접 만든 클릭(아이폰 진동용 hapTick)은 그대로
  const LOCK_EV = ['touchstart', 'touchmove', 'touchend', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'selectstart', 'gesturestart', 'wheel'];
  let lockNagAt = 0;
  LOCK_EV.forEach(t => addEventListener(t, e => {
    if (!locked || !e.isTrusted) return;
    const onBtn = e.target && e.target.closest && e.target.closest('#lockBtn');
    if (e.cancelable && (!onBtn || t.startsWith('touch') || t === 'contextmenu' || t === 'selectstart')) e.preventDefault();   // 자물쇠 위에서도 길게 누르기 메뉴·선택은 막음
    if (onBtn) return;
    e.stopPropagation();
    if (t === 'touchend' || t === 'mouseup') unlockAudio();   // 소리 잠금 풀기는 그대로 (라켓에서만 소리)
    if (t === 'touchstart' || t === 'mousedown') { const now = performance.now(); if (now - lockNagAt > 2500) { lockNagAt = now; hint('터치 잠김, 스크롤도 막혀요. 자물쇠를 길게 눌러 풀기'); } }
  }, { capture: true, passive: false }));
  lockBtn.addEventListener('pointerdown', e => {
    lockPress = locked; if (!locked) return;   // 잠긴 채 누른 것: 손을 뗄 때 오는 클릭으로 다시 잠그지 않게
    lockBtn.classList.remove('hold'); void lockBtn.offsetWidth; lockBtn.classList.add('hold');
    clearTimeout(lockHoldT); lockHoldT = setTimeout(() => lockHoldEnd(true), LOCK_HOLD);
    try { lockBtn.setPointerCapture(e.pointerId); } catch (er) {}
  });
  const lockUp = () => { if (!lockHoldT) return; lockHoldEnd(false); hint('길게 눌러 풀기'); };
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => lockBtn.addEventListener(t, lockUp));
  lockBtn.addEventListener('click', e => {
    if (locked || lockPress) { lockPress = false; return; }   // 잠김은 길게 눌러야 풀림
    setLock(true); buzz(30); hint('터치 잠금 켜짐. 풀려면 자물쇠를 길게 누르세요', 2200);
  });
  lockBtn.addEventListener('keydown', e => { if (locked && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); if (!e.repeat) hint('길게 눌러 풀기'); } });

  setMode(det.o.mode);
  setInterval(draw, 500);

  // ---------- 온라인 대전 채팅 (12-12 사용자) ----------
  //   경기장 화면(노트북)이 {t:'chatOn', on, mode}로 켬/끔. mode: 'onl' 온라인 대전 · 'ai' 컴퓨터와 · '2p' 한 화면 2인 (없으면 'onl', 예전 경기장)
  //   12-13 사용자: 맨 아래 한 줄(입력칸 + 가 + 이모지 + 마이크)을 경기 중과 타임 모두. 가, 이모지는 위로 고르는 창을 열고 한 번 누르면 감. 마이크는 들은 말을 바로 보냄
  //   보내기: {t:'chat', k:'text', v:'글'} · {t:'chat', k:'emo', v: 번호}. 받기: 친구가 보낸 말 {t:'chat', k, v} → 아래 한 줄
  //   말로 보내기: Web Speech API(구글·애플 서버에서 글자로 바꿈). 처음 한 번 동의를 받고 기억함. 녹음 파일은 만들지 않음 (개발용 voice.js와 별개)
  const CHAT_EMO = ['👍', '👎', '😄', '😢', '😠', '😮'], CHAT_EMO_NAME = ['좋아요', '별로예요', '웃음', '슬픔', '화남', '놀람'];
  const CHAT_QUICK = ['좋은 경기!', '파이팅!', '나이스!', '아깝다', '미안!', 'ㅋㅋㅋ', '잠깐만', '한 판 더?'];
  // 이모지 줄: [글자, 화면 읽기 이름]. 경기장 목록(netmsg.js CHAT_EMO)에 있는 것은 번호(k:'emo')로 보내 크게 뜨고,
  //   없는 것은 글(k:'text')로 보냄 (netmsg.js chatText가 그대로 통과시킴, 경기장에서는 글 말풍선으로 뜸)
  const CHAT_EMO_ROW = [['👍', '좋아요'], ['😂', '빵 터짐'], ['🔥', '불타요'], ['👏', '박수'], ['🎉', '축하'], ['😎', '여유'], ['💩', '똥'], ['😵', '어질어질'], ['😭', '엉엉'], ['😤', '씩씩'], ['🙏', '부탁해요'], ['😮', '놀람']];
  const EMO_ONLY = /^(\p{Extended_Pictographic}|️|‍)+$/u;   // 받은 글이 이모지 하나뿐이면 크게
  const CHAT_MODES = ['onl', 'ai', '2p'];
  // 제어문자·방향 바꾸는 보이지 않는 문자 빼고 40자까지 (경기장 화면 netmsg.js chatText와 같은 규칙)
  const CHAT_BAD = new RegExp('[' + [[0, 31], [127, 159], [0x200b, 0x200f], [0x2028, 0x202e], [0x2060, 0x2069], [0xfeff, 0xfeff], [0xfff9, 0xfffb]].map(([a, b]) => String.fromCharCode(a) + '-' + String.fromCharCode(b)).join('') + ']', 'g');
  const chatClean = v => typeof v === 'string' ? Array.from(v.slice(0, 400).replace(CHAT_BAD, ' ').replace(/\s+/g, ' ').trim()).slice(0, 40).join('').trim() : '';
  const chatAt = [];   // 보낸 시각: 1초에 1개, 10초에 5개까지
  const chatLimOk = () => { const now = Date.now(); while (chatAt.length && now - chatAt[0] > 10000) chatAt.shift(); if ((chatAt.length && now - chatAt[chatAt.length - 1] < 1000) || chatAt.length >= 5) return false; chatAt.push(now); return true; };
  const chatLine = $('chatLine'), chatNoteEl = $('chatNote');
  let chatOn = false, chatMode = 'onl';
  function setChatOn(on, mode = 'onl') {
    chatOn = !!on; chatMode = mode; document.body.classList.toggle('chat', chatOn);
    chatPop(null);
    voxStop(); vox(null);   // 말로 보내기: 모든 모드 (12-12 사용자)
    if (!chatOn) { chatLine.replaceChildren(); const ci = $('chatIn'); if (ci) { if (document.activeElement === ci) ci.blur(); ci.value = ''; ci.dispatchEvent(new Event('input')); } }
  }
  function chatShow(who, k, v) {
    const b = document.createElement('b'), s = document.createElement('span');
    b.textContent = who === 'op' ? '친구' : '나'; if (who === 'op') b.className = 'op';
    if (k === 'emo') { s.className = 'emo'; s.textContent = CHAT_EMO[v]; s.setAttribute('aria-label', CHAT_EMO_NAME[v]); } else { s.textContent = v; if (EMO_ONLY.test(v)) s.className = 'emo'; }
    chatLine.replaceChildren(b, s); chatLine.classList.remove('dim');
    clearTimeout(chatLine._t); chatLine._t = setTimeout(() => chatLine.classList.add('dim'), 9000);
  }
  // 안내: 입력 줄 바로 위
  function chatNote(t) { chatNoteEl.textContent = t; clearTimeout(chatNoteEl._t); chatNoteEl._t = setTimeout(() => { chatNoteEl.textContent = ''; }, 2500); }
  const chatFlash = b => { if (!b) return; b.classList.remove('sent'); void b.offsetWidth; b.classList.add('sent'); clearTimeout(b._t); b._t = setTimeout(() => b.classList.remove('sent'), 500); };
  function chatSend(k, v) {
    if (!chatOn || !isOpen()) { chatNote('경기장 화면과 연결돼야 보낼 수 있어요'); return false; }
    if (k === 'text') { v = chatClean(v); if (!v) return false; } else if (!(Number.isInteger(v) && v >= 0 && v < CHAT_EMO.length)) return false;
    if (!chatLimOk()) { chatNote('너무 빨라요. 잠깐 뒤에 보내요'); return false; }
    send({ t: 'chat', k, v }); buzz(12); chatShow('me', k, v);
    return true;
  }
  const chatBtnMk = (box, text, label, fn) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; if (label) b.setAttribute('aria-label', label); b.addEventListener('click', () => { if (fn()) { chatFlash(b); setTimeout(() => chatPop(null), 180); } }); $(box).append(b); };
  // 고르는 창: 'qk' 짧은 말, 'emo' 이모지, null 닫기. 같은 버튼을 다시 누르거나 바깥을 누르면 닫힘
  let popK = null;
  function chatPop(k) {
    popK = k; const pop = $('chatPop');
    pop.classList.toggle('hidden', !k); pop.className = k ? k : 'hidden';
    $('chatQk').setAttribute('aria-expanded', k === 'qk'); $('chatEmo').setAttribute('aria-expanded', k === 'emo');
  }
  $('chatQk').addEventListener('click', () => { voxStop(); chatPop(popK === 'qk' ? null : 'qk'); });
  $('chatEmo').addEventListener('click', () => { voxStop(); chatPop(popK === 'emo' ? null : 'emo'); });
  document.addEventListener('pointerdown', e => { if (popK && !e.target.closest('#chatPop, #chatQk, #chatEmo')) chatPop(null); }, true);
  CHAT_QUICK.forEach(t => chatBtnMk('chatQuickP', t, null, () => chatSend('text', t)));
  CHAT_EMO_ROW.forEach(([g, name]) => { const i = CHAT_EMO.indexOf(g); chatBtnMk('chatEmoP', g, name + ' 보내기', () => i >= 0 ? chatSend('emo', i) : chatSend('text', g)); });
  setInterval(() => { if (chatOn && !conn) setChatOn(false); }, 1000);   // 연결이 닫히면 끔 (다시 연결되면 경기장 화면이 다시 켬)

  // ---------- 글로 보내기: 맨 아래 입력칸 (12-13 사용자: 경기 중에도). 글이 있으면 마이크 자리에 보내기, 또는 휴대폰 자판의 보내기(Enter) ----------
  //   보내는 길은 빠른 말과 같은 {t:'chat', k:'text', v} (경기장 화면이 netmsg.js chatText로 다시 검사, 빈도 제한도 같음)
  //   입력칸을 쓰는 동안(+ 놓은 뒤 잠깐)은 스윙을 보내지 않음: 글자를 치며 흔들린 휴대폰이 스윙으로 읽히지 않게 (det.onSwing 맨 앞)
  const chatIn = $('chatIn'), chatSendBtn = $('chatSend'), chatMic = $('chatMic');
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  let typeOffAt = 0;
  const TYPE_QUIET = 900;   // 입력칸을 놓은 뒤 스윙을 무시하는 시간(ms)
  window.__pbTyping = () => document.activeElement === chatIn || !!rec || performance.now() - typeOffAt < TYPE_QUIET;
  const updSendBtn = () => { const has = !!chatClean(chatIn.value); chatSendBtn.classList.toggle('hidden', !has && !!SpeechRec); chatSendBtn.setAttribute('aria-disabled', !has); chatMic.classList.toggle('hidden', has || !SpeechRec); };
  function typedSend() {
    const v = chatClean(chatIn.value);
    if (!v) { chatNote('보낼 말을 적어 주세요'); return; }
    if (chatSend('text', v)) { chatIn.value = ''; updSendBtn(); chatFlash(chatSendBtn); }
  }
  chatIn.addEventListener('input', updSendBtn);
  chatIn.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    if (e.isComposing || e.keyCode === 229) return;   // 한글 조합 중 Enter는 글자 확정 (안드로이드 자판은 Enter도 229로 올 때가 있어 아래 submit이 받음)
    e.preventDefault(); typedSend();
  });
  $('chatType').addEventListener('submit', e => { e.preventDefault(); typedSend(); });   // 휴대폰 자판의 보내기 키
  // 보내기, 마이크를 누를 때 입력칸 포커스를 그대로: 자판이 닫히며 화면이 움직여 누른 자리가 어긋나지 않게 (보내기는 이어서 더 보낼 수 있게)
  for (const b of [chatSendBtn, chatMic, $('chatQk'), $('chatEmo')]) b.addEventListener('pointerdown', e => { if (document.activeElement === chatIn) e.preventDefault(); });
  chatSendBtn.addEventListener('click', typedSend);
  chatIn.addEventListener('focus', () => { document.body.classList.add('typing'); chatPop(null); voxStop(); if (voxState === 'ask' || voxState === 'err') vox(null); });
  chatIn.addEventListener('blur', () => { document.body.classList.remove('typing'); typeOffAt = performance.now(); kbSoon(); });
  // 자판에 가리지 않게 (12-16 사용자: 입력칸을 누르면 자판이 올라와 친 글이 안 보였음)
  //   아이폰 사파리, 안드로이드 크롬(108부터)은 자판이 올라와도 화면 틀(body, position: fixed)은 그대로고 보이는 영역(visualViewport)만 줄어듦
  //   → 입력칸을 쓰는 동안 body를 보이는 영역의 위치와 높이에 맞춤: 맨 아래 입력 줄이 자판 바로 위로 옴 (body.kb)
  //   안드로이드는 viewport의 interactive-widget=resizes-content로 화면 틀 자체가 줄어들기도 함 (그땐 차이가 없어 그대로 둠)
  let kbRaf = 0, kbBase = 0;   // kbBase: 자판 없을 때의 화면 높이 (안드로이드 resizes-content는 화면 틀 자체가 줄어서 이것과 비교)
  function kbFit() {
    kbRaf = 0;
    const b = document.body, v = window.visualViewport, typing = document.activeElement === chatIn;
    const layoutH = document.documentElement.clientHeight || window.innerHeight;
    if (!typing) kbBase = layoutH;
    const vh = v ? v.height : layoutH, off = v ? v.offsetTop : 0;
    const on = typing && (layoutH - vh > 80 || off > 1 || (kbBase && kbBase - vh > 80));
    if (on) {
      b.classList.add('kb');
      if (layoutH - vh > 1 || off > 1) { b.style.top = Math.round(off) + 'px'; b.style.bottom = 'auto'; b.style.height = Math.round(vh) + 'px'; }
      else b.style.top = b.style.bottom = b.style.height = '';   // 화면 틀이 이미 자판 위까지로 줄었음
    } else if (b.classList.contains('kb')) {
      b.classList.remove('kb'); b.style.top = b.style.bottom = b.style.height = '';
      if (document.activeElement !== chatIn) { try { window.scrollTo(0, 0); } catch (e) {} }   // 아이폰: 자판이 닫힌 뒤 화면이 위로 밀린 채 남지 않게
    }
  }
  const kbSoon = () => { if (!kbRaf) kbRaf = requestAnimationFrame(kbFit); };
  if (window.visualViewport) { visualViewport.addEventListener('resize', kbSoon); visualViewport.addEventListener('scroll', kbSoon); }
  addEventListener('resize', kbSoon); kbFit();
  chatIn.addEventListener('focus', () => { kbSoon(); setTimeout(kbSoon, 300); setTimeout(kbSoon, 700); });   // 자판이 올라오는 동안 몇 번 더 맞춤 (resize가 늦거나 안 오는 기기)

  // 말로 보내기 (12-13 사용자: 누르고 말하면 바로 보냄). 듣고(ko-KR) 글자로 바뀐 것을 그대로 보냄. 듣는 동안 위 칸에 들은 말이 보이고 '취소'로 멈출 수 있음
  const STT_OK = 'pbSttOk';
  let rec = null, voxText = '', voxState = null, voxPrev = '';
  const VOX = {
    ask: ['말한 소리는 글자로 바꾸기 위해 구글이나 애플 서버로 전송돼요. 녹음 파일은 이 라켓에 저장하지 않아요.', '동의하고 말하기', '안 할래요'],
    listen: ['듣고 있어요. 말하면 바로 보내요', '지금 보내기', '취소'],
    err: ['', '다시 말하기', '닫기'],
  };
  function vox(state, text) {
    voxState = state;
    $('chatVox').classList.toggle('hidden', !state);
    updSendBtn();
    chatMic.setAttribute('aria-pressed', state === 'listen'); chatMic.setAttribute('aria-label', state === 'listen' ? '지금 보내기' : '말로 보내기');
    if (!state) return;
    const [t, a, b] = VOX[state];
    $('chatVox').className = state;
    $('chatVoxText').textContent = text || t;
    $('chatVoxA').textContent = a; $('chatVoxB').textContent = b;
  }
  function voxStop() { if (rec) { const r = rec; rec = null; r._quit = true; typeOffAt = performance.now(); try { r.abort(); } catch (e) {} } if (voxState === 'listen') vox(null); }
  function voxStart() {
    voxStop(); chatPop(null); voxText = ''; voxPrev = chatIn.value;
    if (document.activeElement === chatIn) chatIn.blur();   // 듣는 동안 자판은 닫음
    let r; try { r = new SpeechRec(); } catch (e) { vox('err', '이 브라우저에서는 말로 입력할 수 없어요'); return; }
    rec = r; r.lang = 'ko-KR'; r.interimResults = true; r.maxAlternatives = 1; r.continuous = false;
    r.onresult = e => { if (r._quit) return; let t = ''; for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript; voxText = chatClean(t); vox('listen', voxText); };
    r.onerror = e => { r._err = e && e.error; };
    r.onend = () => {
      if (r._quit) return; if (rec === r) rec = null; typeOffAt = performance.now();
      if (voxText) { vox(null); if (chatSend('text', voxText)) chatFlash(chatMic); }   // 들은 말을 바로 보냄
      else vox('err', r._err === 'not-allowed' || r._err === 'service-not-allowed' ? '마이크를 쓸 수 없어요. 브라우저 설정에서 마이크를 허용해 주세요' : r._err === 'network' ? '글자로 바꾸는 서버에 닿지 못했어요' : '말소리를 못 들었어요. 다시 말해 보세요');
    };
    vox('listen');
    try { r.start(); } catch (e) { rec = null; vox('err', '말로 입력을 시작하지 못했어요'); }
  }
  const voxEnd = () => { if (rec) try { rec.stop(); } catch (e) {} };   // 지금까지 들은 것으로 끝냄 → 칸에 들어감
  vox(null);
  chatMic.addEventListener('click', () => {
    if (voxState === 'listen') { voxEnd(); return; }
    if (LS.get(STT_OK) === '1') voxStart(); else vox('ask');
  });
  $('chatVoxA').addEventListener('click', () => {
    if (voxState === 'ask') { LS.set(STT_OK, '1'); voxStart(); }
    else if (voxState === 'listen') voxEnd();
    else voxStart();
  });
  $('chatVoxB').addEventListener('click', () => { if (voxState === 'listen') { voxStop(); chatIn.value = voxPrev; updSendBtn(); } vox(null); });

  // ---------- 타구 속도 (12-12 사용자): 노트북이 판정 바로 뒤에 {t:'kmh', v}를 보냄 → 방금 맞힌 기록에 붙여 '312 km/h' ----------
  let resHitAt = 0, pendKmh = null;
  const kmhOf = v => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 500 ? Math.round(v) : null);
  function kmhPut(v) {
    if (!lastResult || lastResult.r !== 'hit' || lastResult.kmh != null) return false;
    lastResult.kmh = v;
    const e = hist[0]; if (e && e.r === 'hit' && e.sw === last && e.kmh == null) e.kmh = v;
    draw(); return true;
  }
  // 받은 메시지 중 채팅·타구 속도 (onData 다음에 불림)
  function extData(d) {
    if (!d || typeof d !== 'object' || typeof d.t !== 'string') return;
    const now = performance.now();
    // 라켓으로 화면 조종({t:'nav'})은 12-13 출시 전에 뺌: 예전 경기장이 보내도 무시
    if (d.t === 'stage') { if (d.v === 'menu' || d.v === 'match') setStage(d.v); return; }   // 경기 중인지, 경기 밖인지
    if (d.t === 'chatOn') {   // mode는 정해진 값만 (없으면 예전 경기장 = 온라인), 모르는 값이면 메시지를 버림
      const mode = d.mode === undefined ? 'onl' : CHAT_MODES.includes(d.mode) ? d.mode : null;
      if (mode) setChatOn(d.on === true, mode);
    }
    else if (d.t === 'chat') {
      if (!chatOn) return;
      if (d.k === 'emo' && Number.isInteger(d.v) && d.v >= 0 && d.v < CHAT_EMO.length) chatShow('op', 'emo', d.v);
      else if (d.k === 'text') { const v = chatClean(d.v); if (v) chatShow('op', 'text', v); }
    } else if (d.t === 'result') {
      if (d.r !== 'hit') { pendKmh = null; return; }
      resHitAt = now;
      if (pendKmh && now - pendKmh.at < 800) kmhPut(pendKmh.v);   // 속도가 판정보다 먼저 도착한 경우
      pendKmh = null;
    } else if (d.t === 'drill') { if (window.PBDrill) PBDrill.onMsg(d); }   // 라켓 시험 카드 (js/phone-drill.js, 검사는 netmsg.js)
    else if (d.t === 'tut') { if (window.PBTut) PBTut(d); else { const q = window.__pbTutQ = window.__pbTutQ || []; if (q.length < 8) q.push(d); } }   // 튜토리얼 카드 (js/phone-tut.js, 모듈이라 늦게 뜨면 맡겨 둠)
    else if (d.t === 'opp') { window.__pbOpp = d; if (window.PBOpp) window.PBOpp(d); }
    // 스토리 대사 {t:'line'}: 라켓에는 띄우지 않음 (12-13 출시 전: 대사 카드가 채팅 입력을 가렸음). 대사는 경기장 화면에서, 넘기기는 평소처럼 스윙
    else if (d.t === 'cfg') {   // 라켓 설정 (타임 화면): 검사와 그리기는 js/racket-settings.js (모듈이라 늦게 뜨면 마지막 것을 맡겨 둠)
      window.__pbCfg = d; if (window.PBRset) window.PBRset(d);
    } else if (d.t === 'kmh') {
      const v = kmhOf(d.v); if (v == null) return;
      if (!(now - resHitAt < 800 && kmhPut(v))) pendKmh = { v, at: now };
    }
  }

  // 시작 버튼이 센서를 켠 뒤 처음이면 보정부터
  window.__pbStartHook = () => { addEventListener('deviceorientation', onOrient); if ('ondeviceorientationabsolute' in window) addEventListener('deviceorientationabsolute', onOrientAbs); if (!calibrated()) startCalib(); else draw(); };
})();
