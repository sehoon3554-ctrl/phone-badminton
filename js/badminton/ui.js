// 화면 UI (js/game3d.js에서 나눔): 상태 정보(H), 체육관 울림, 소리 크기, 전체화면, 메뉴(Esc), 라켓 보정 카드,
//   창이 열리면 경기 멈춤(syncOverlayPause), 창 접근성(포커스, inert, Tab 가두기), 서브 안내, 연결 칩과 상태 정보 글(updateHud)
// makeUi(ctx): ctx는 game3d.js의 상태와 함수. 바뀌는 값은 ctx.이름(getter/setter)으로 그때그때 읽고 씀

import { LABEL_S, LABEL_D, LABEL_H, TECH } from './config.js?v=20261212g5d';
import { resultShown } from './result.js?v=20261214t34';

export function makeUi(ctx) {
  const {
    LS, COLLECT, RECORD, car, LOC2, MYSIDE, room, roomEl, goneEl, emitUi, other, sh, gsEl, updGsHint, escH, PNAME, notice, sndConfig, sndAtRow, timeEl,
    togglePause, keyOf, pairEl, hud, slots, SLOT_NAME, slotOpen, SILENT_S, slotQuiet, rkWait, netLog, quietSides, pairSwapEl, answerSwap, renderPair, send
  } = ctx;
  // 상태 정보(연결 기록·fps·버전 등)는 기본 숨김. 켜고 끈 상태는 기억함
  function toggleHud(on = hud.classList.contains('hidden'), quiet = false) { hud.classList.toggle('hidden', !on); LS.set('pbHud', on ? 'on' : 'off'); if (!quiet) notice(`상태 정보 ${on ? '켜짐' : '꺼짐'}`, '연결, 화면 속도'); }   // 내용은 0.1초마다 updateHud()가 채움
  toggleHud(LS.get('pbHud') === 'on', true);
  // 체육관 울림(E): 타격음·발소리 잔향 켜고 끄기(js/hitsound.js), 폰도 config로 따라감
  function roomRow() { const b = document.querySelector('#helpPanel [data-key="e"] span'); if (b && window.PBHitSound) b.textContent = PBHitSound.roomOn ? '켜짐' : '꺼짐'; }
  function toggleRoom() {
    if (!window.PBHitSound) return;
    PBHitSound.roomOn = !PBHitSound.roomOn; roomRow();
    send(Object.assign({ t: 'config', game: 'badminton', raw: COLLECT, room: PBHitSound.roomOn }, lvConfig()));
    notice(`체육관 울림 ${PBHitSound.roomOn ? '켜짐' : '꺼짐'}`, '타격음과 발소리 잔향');
  }
  roomRow(); sndAtRow();
  // 소리·진동 크기 (12-12 사용자: 신발 소리·폰 진동을 싫어하는 사람도 있으니): 신발 소리·타격음 0 끔·1 작게·2 보통·3 크게, 폰 진동 0 끔·1 약하게·2 보통. 기억하고 폰에도 알림
  const LV_VOL = [0, 0.5, 1, 1.5], LV_NAME = { shoe: ['꺼짐', '작게', '기본', '크게'], hit: ['꺼짐', '작게', '기본', '크게'], vib: ['꺼짐', '약하게', '기본', '강하게'], bgm: ['꺼짐', '작게', '기본', '크게'], voice: ['꺼짐', '작게', '기본', '크게'], crowd: ['꺼짐', '작게', '기본', '크게'] };
  const LV_TITLE = { shoe: '신발 소리', hit: '타격음', vib: '라켓 진동', bgm: '배경음악', voice: '선수 목소리', crowd: '관중 소리' }, LV_KEY = { shoe: 'pbVolShoe', hit: 'pbVolHit', vib: 'pbVib', bgm: 'pbVolBgm', voice: 'pbVolVoice', crowd: 'pbVolCrowd' };
  const lv = {}; for (const k in LV_KEY) lv[k] = Math.min(LV_NAME[k].length - 1, +(LS.get(LV_KEY[k]) ?? 2));
  function lvConfig() { return Object.assign({ hitVol: LV_VOL[lv.hit], vib: lv.vib, bgmVol: LV_VOL[lv.bgm], crowdVol: LV_VOL[lv.crowd], voiceVol: LV_VOL[lv.voice] }, sndConfig()); }   // 소리 나는 곳, 신발 소리 크기도 같이 (라켓에서만일 때 폰이 발소리를 냄)
  function applyLv(k, l, say) {
    lv[k] = l; LS.set(LV_KEY[k], l);
    if (window.PBSqueak) PBSqueak.vol = LV_VOL[lv.shoe];
    if (window.PBHitSound) PBHitSound.vol = LV_VOL[lv.hit];
    if (window.PBBgm) PBBgm.vol = LV_VOL[lv.bgm];
    if (window.PBCrowd) PBCrowd.vol = LV_VOL[lv.crowd];   // 관중 소리 (js/badminton/crowd.js)
    if (window.PBVoice) PBVoice.vol = LV_VOL[lv.voice];   // 선수 목소리 (js/badminton/voices.js)   // 배경음악 (js/badminton/bgm.js)
    document.querySelectorAll(`#helpPanel .lv[data-lv="${k}"] button`).forEach(b => b.classList.toggle('on', +b.dataset.l === l));
    if (say) { send(Object.assign({ t: 'config', game: 'badminton', raw: COLLECT, room: !window.PBHitSound || PBHitSound.roomOn }, lvConfig())); notice(LV_NAME[k][l], LV_TITLE[k]); }
  }
  for (const k in LV_KEY) applyLv(k, lv[k], false);
  document.querySelectorAll('#helpPanel .lv').forEach(row => row.addEventListener('click', e => { const b = e.target.closest('button'); if (b) applyLv(row.dataset.lv, +b.dataset.l, true); }));
  // 전체화면(F·메뉴): 켜 두면(기본) 첫 클릭·키 입력 때 자동으로 전체화면. 브라우저는 사용자 입력 없이는 전체화면을 허락하지 않음.
  //   전체화면 중에도 Esc가 메뉴를 열도록 Esc를 잡아 둠(크롬 Keyboard Lock: Esc를 길게 누르면 빠져나감)
  const isFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  function fullRow() { const b = document.querySelector('#helpPanel [data-key="f"] span'); if (b) b.textContent = LS.get('pbFull') === 'off' ? '꺼짐' : '켜짐'; }
  function enterFull() {
    const el = document.documentElement, req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!req || isFull()) return;
    try { const pr = req.call(el, { navigationUI: 'hide' }); if (pr && pr.then) pr.then(() => { try { navigator.keyboard && navigator.keyboard.lock && navigator.keyboard.lock(['Escape']).catch(() => {}); } catch (e) {} }).catch(() => {}); } catch (e) {}
  }
  function toggleFull() {
    const on = !isFull();
    LS.set('pbFull', on ? 'on' : 'off'); fullRow();
    notice(`전체화면 ${on ? '켜짐' : '꺼짐'}`);
    if (on) enterFull(); else (document.exitFullscreen || document.webkitExitFullscreen || (() => {})).call(document);
  }
  let fullAuto = !COLLECT && LS.get('pbFull') !== 'off';   // 페이지마다 한 번만 자동(직접 빠져나오면 다시 끌어들이지 않음)
  function autoFull(e) {
    if (!fullAuto) return; if (e.type === 'keydown' && (e.key === 'Escape' || keyOf(e) === 'f' || keyOf(e) === 'F')) return;
    if (e.target && e.target.closest && e.target.closest('#helpPanel [data-key="f"]')) return;
    fullAuto = false; enterFull();
  }
  addEventListener('pointerdown', autoFull, true); addEventListener('keydown', autoFull, true);
  fullRow();
  const helpPanel = document.getElementById('helpPanel'), helpBtn = document.getElementById('helpBtn');
  // 메뉴 단축키 줄 오른쪽 글 = 지금 상태 (12-12 사용자: 눌러 보지 않아도 지금 상태를 알 수 있게). 메뉴가 열린 동안 0.3초마다 맞춤
  function updMenuState() {
    if (!helpPanel || helpPanel.classList.contains('hidden')) return;
    const set = (k, t) => { const e = helpPanel.querySelector(`[data-key="${k}"] span`); if (e && e.textContent !== t) e.textContent = t; };
    set('v', ctx.WATCH ? '켜짐' : '꺼짐');
    set('g', ctx.quality.mode === 'auto' ? `자동 (지금 ${ctx.QL[ctx.quality.level] ? ctx.QL[ctx.quality.level].name : '-'})` : ctx.Q_MODE_NAME[ctx.quality.mode]);
    set('h', hud.classList.contains('hidden') ? '꺼짐' : '켜짐');
    set('q', ctx.vsMode === 'on' ? (ctx.ONL ? `방 ${room.code || '…'}` : '방 없음') : LOC2() ? `라켓 ${['me', 'ai'].filter(slotOpen).length} / 2 연결됨` : slotOpen('me') ? '라켓 연결됨' : '연결 안 됨');
  }
  setInterval(updMenuState, 300);
  function toggleHelp(on = helpPanel && helpPanel.classList.contains('hidden')) {
    if (!helpPanel) return;
    if (on && ctx.swapPend && !pairEl.classList.contains('hidden')) return;   // 새 라켓으로 바꿀지 묻는 중이면 그 답이 먼저
    if (ctx.careerUi) { if (on) { const k = ctx.careerUi.ladderOn() ? 'l' : ctx.careerUi.nameOn() ? 'n' : null; if (k) ctx.carHid = k; ctx.careerUi.hideAll(); } else if (ctx.carHid) { const k = ctx.carHid; ctx.carHid = null; if (car.on && ctx.vsMode === '1p') { if (k === 'n') ctx.careerUi.enter(); else ctx.careerUi.showLadder(); } } }   // 스토리 모드 창은 메뉴 동안 감췄다가 닫으면 다시 (대사 창은 메뉴 밑에 그대로)
    if (!on && !helpPanel.classList.contains('hidden')) setTimeout(ctx.rkNudge);   // 메뉴 닫고 계속하기: 라켓이 없으면 QR 창
    if (on) { pairEl.classList.add('hidden'); roomEl.classList.add('hidden'); }   // 메뉴와 QR·방 창은 하나만 (이전: QR 창 위에서 메뉴 버튼을 누르면 QR만 닫히거나 메뉴가 QR 밑에 열림)
    helpPanel.classList.toggle('hidden', !on); if (helpBtn) { helpBtn.classList.toggle('on', !!on); const t = helpBtn.querySelector('span'); if (t) t.textContent = on ? (COLLECT ? '메뉴 닫기' : '닫고 계속하기') : '메뉴'; }
  }
  if (helpBtn) helpBtn.addEventListener('click', () => toggleHelp());
  addEventListener('pointerdown', e => { if (helpPanel && !e.target.closest('#helpPanel, #helpBtn')) toggleHelp(false); });
  // 메뉴·QR 창이 열려 있으면 경기를 멈춤 (이전: Esc로 메뉴를 열어도 뒤에서 랠리가 계속돼 점수를 잃음). 닫으면 바로 계속.
  //   멈춤 자막(타임아웃)은 메뉴를 가리지 않게 숨김(.ov). 탭을 벗어나면(다른 탭·창 최소화) 타임을 걸어 둠
  const calibEl = document.getElementById('calib');
  const calibBy = { me: null, ai: null };   // 폰(선수)별 보정 상태 — 2인은 두 라켓이 따로 보정
  const calibDone = { me: 0, ai: 0 };   // 보정을 끝까지 마친 시각 → '보정 끝, 이제 경기해요'를 잠깐 보여 줌 (12-12 플레이테스트: 끝났는지 몰랐음)
  const CALIB_DONE_MS = 1600;
  function showCalib(m, side = 'me') {
    if (!calibEl) return;
    const was = calibBy[side];
    calibBy[side] = m && m.on && !COLLECT ? m : null;
    calibDone[side] = !calibBy[side] && was && m && m.end === 'done' && !COLLECT ? performance.now() : 0;
    renderCalib();
  }
  // 보정 카드: 2인은 P1·P2 진행을 줄마다 따로 (이전: 합쳐 보여 줘 누가 몇 번 했는지 몰랐음). 노트북에서도 건너뛸 수 있음
  function renderCalib() {
    if (!calibEl) return;
    const now = performance.now(), doneNow = s => calibDone[s] && now - calibDone[s] < CALIB_DONE_MS;
    const sides = ['me', 'ai'].filter(s => calibBy[s] || doneNow(s));
    const on = sides.length > 0 && !COLLECT, busy = sides.filter(s => calibBy[s]), allDone = on && !busy.length;
    clearTimeout(calibEl._t);
    if (on) {
      const two = ctx.MP2 && !ctx.ONL && sides.length > 1, named = !!ctx.ONL || ctx.MP2;
      const nm = s => (ctx.ONL ? SLOT_NAME[MYSIDE()] : ctx.MP2 ? SLOT_NAME[s] : '');
      const t = calibEl.querySelector('.ttl');
      if (t) t.textContent = allDone ? '보정 끝! 이제 경기해요' : (named && !two ? nm(busy[0]) + ' ' : '') + '라켓 화면을 보고 따라 하세요';
      calibEl.classList.toggle('p2', ctx.ONL ? ctx.ONL === 'guest' : ctx.MP2 && !two && sides[0] === 'ai');
      const rows = document.getElementById('calibRows');
      if (rows) rows.innerHTML = sides.map(s => {
        const c = calibBy[s], who = two ? `<b class="nm ${s}">${nm(s)}</b>` : '';
        if (!c) return two ? `<div class="row ${s} ok">${who}<div class="step">보정 끝 ✓</div></div>` : '';   // 1인은 제목이 '보정 끝!'
        const n = c.n[c.i] || 0;
        const prog = c.n.map((k, si) => (si ? '<i class="gap"></i>' : '') + Array.from({ length: c.N }, (_, j) => `<i class="${j < k ? 'on' : ''}"></i>`).join('')).join('');
        return `<div class="row ${s}">${who}<div class="step">${escH(c.steps[c.i] || '')}${c.N > 1 ? ` ${Math.min(n, c.N)} / ${c.N}` : ''}</div><div class="prog">${prog}</div></div>`;
      }).join('');
      calibEl.classList.toggle('done', allDone);
      if (allDone) calibEl._t = setTimeout(renderCalib, CALIB_DONE_MS + 30 - (now - Math.max(...sides.map(s => calibDone[s]))));
      else if (sides.some(doneNow)) calibEl._t = setTimeout(renderCalib, CALIB_DONE_MS + 30);
    }
    calibEl.classList.toggle('hidden', !on);
  }
  // 노트북에서 건너뛰기: 보정 중인 라켓 모두에 알려 폰 화면도 보정 카드를 닫음
  function skipCalib() {
    for (const s of ['me', 'ai']) if (calibBy[s]) { send({ t: 'calSkip' }, s); calibBy[s] = null; calibDone[s] = 0; }
    renderCalib();
  }
  { const b = document.getElementById('calibSkip'); if (b) b.addEventListener('click', skipCalib); }
  function syncOverlayPause() {
    if (COLLECT || RECORD) return;
    const loc = ctx.localHold();   // 이 노트북에서 열린 창: m 메뉴 · q QR · c 보정 · r 온라인 방 창
    if (ctx.ONL === 'guest') { ctx.guestHold(loc); if (ctx.sendPaused) ctx.sendPaused(); return; }   // 손님: 경기는 방장 노트북이 멈춤 → 이유만 보냄
    const open = loc.length > 0 || (ctx.ONL === 'host' && ctx.hostRemoteHold().length > 0);   // 방장: 손님 쪽 이유(창·끊김)도 멈춤
    if (ctx.ONL === 'host') ctx.hostPzSend();
    if (open && sh.state !== 'over') { if (!ctx.paused) togglePause(true); ctx.ovPause = true; }
    else if (!open && ctx.ovPause) { ctx.ovPause = false; if (ctx.paused) togglePause(false); }
    timeEl.classList.toggle('ov', ctx.ovPause);
    // QR 창·라켓 보정·메뉴가 떠 있으면 GAME START를 띄우지 않음: 이미 떠 있으면 거두고, 창이 닫히면 처음부터 다시 띄움
    //   (메뉴: Esc·폰 타임 버튼으로 열면 GAME START 띠가 메뉴를 덮고 난이도 버튼 대신 띠가 눌렸음)
    if (open && (ctx.gsT > 0 || ctx.gsWait)) { emitUi('gshide'); if (ctx.gsKind === 'set') ctx.gsSet = ctx.gsSetShown; if (ctx.gsKind !== 'flash') ctx.gsPend = true; ctx.gsT = 0; ctx.gsWait = false; clearTimeout(gsEl._t); gsEl.classList.remove('on', 'wait', 'out', 'fl', 'gold', 'deu', 'gpt'); }
    if (ctx.sendPaused) ctx.sendPaused();   // 멈춘 이유가 바뀌면 라켓에 바로 (같으면 안 보냄)
  }
  // 라켓 타임 버튼 {t:'pause'} (·수집 모드 T 키): 일반 게임엔 따로 '타임'이 없고 Esc와 같음 — 메뉴를 열면 멈추고, 닫으면 계속 (12-11 사용자)
  //   수집 모드는 메뉴가 경기를 멈추지 않으니 예전처럼 타임 자막으로 멈춤
  //   라켓의 '계속'(멈춘 동안 같은 메시지): 계속으로 풀 수 있는 것(경기장 메뉴, 1인 QR 창, 경기 중 온라인 방 창, 그냥 타임)은 닫고 이어 감.
  //   경기 밖(홈, 연습이나 레슨 고르기, 사다리, 결과 등 = stage 'menu')에서는 메뉴를 열지 않음.
  //   못 풀었으면 곧바로 그 이유(why)를 담은 paused를 다시 보냄 (이전: 홈 연습 화면에서 라켓 '계속'을 눌러도 아무 일도, 아무 말도 없었음)
  function pauseKey(side = 'me') {
    if (COLLECT || RECORD) { if (sh.state !== 'over') togglePause(); return; }
    const tell = () => setTimeout(() => { if (ctx.sendPaused) ctx.sendPaused(true); }, 60);   // 창이 닫힌 뒤(syncOverlayPause) 지금 상태를 다시 알림
    const menuOpen = !!helpPanel && !helpPanel.classList.contains('hidden');
    const pairOpen = !pairEl.classList.contains('hidden') && !ctx.swapPend;   // 라켓을 바꿀지 묻는 중이면 경기장 화면에서 골라야 함
    const roomOpen = !!ctx.ONL && !roomEl.classList.contains('hidden');
    const closeAll = () => { if (menuOpen) toggleHelp(false); if (pairOpen) pairEl.classList.add('hidden'); if (roomOpen) roomEl.classList.add('hidden'); };
    if (sh.state === 'over' || (ctx.stageOf && ctx.stageOf(side) === 'menu')) { tell(); return; }   // 경기 밖: 라켓은 대기 화면
    if (ctx.ONL === 'guest') {   // 손님: 내 쪽 창만 열고 닫음(멈춤은 방장 화면이). 방장 쪽 이유로 멈춘 동안 메뉴를 새로 열지 않음
      if (menuOpen || pairOpen || roomOpen) closeAll(); else if (!ctx.paused) toggleHelp(true);
      tell(); return;
    }
    if (menuOpen || pairOpen || roomOpen || ctx.paused) { closeAll(); if (ctx.paused && !ctx.ovPause) togglePause(false); tell(); }
    else toggleHelp(true);
  }
  for (const el of [helpPanel, pairEl, calibEl, roomEl]) if (el) new MutationObserver(syncOverlayPause).observe(el, { attributes: true, attributeFilter: ['class'] });
  // 바꿀지 묻는 중에 QR 창이 닫히면(닫기·바깥 누르기·Q) '그대로'로 처리 (이전: 창만 사라지고 새 폰은 '묻는 중'에 갇힘)
  new MutationObserver(() => { if (ctx.swapPend && pairEl.classList.contains('hidden')) answerSwap(false); }).observe(pairEl, { attributes: true, attributeFilter: ['class'] });
  // ---- 창 접근성 (디자이너 3순위 #12): QR 창, 온라인 방 창, 메뉴, 방장 끊김 카드, 폰 안내 ----
  //   열면 '닫기'(또는 첫 버튼)에 포커스, 뒤(경기장, 점수판, 자막…)는 inert, Tab은 창 안(과 위에 떠 있는 연결, 메뉴 버튼)에서만 돎, 닫으면 원래 포커스로
  //   #dock(연결, 메뉴 버튼)은 QR, 방 창 위(z 8)에서 눌려야 해서 inert에서 뺌 (12-12 창 겹침 고침을 지킴)
  const dockEl = document.getElementById('dock'), needEl = document.getElementById('needScreen');
  for (const [el, lb] of [[pairEl, 'pair'], [roomEl, 'room']]) { const t = el && el.querySelector('.ttl'); if (!t) continue; t.id ||= lb + 'T'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.removeAttribute('aria-label'); el.setAttribute('aria-labelledby', t.id); }
  if (helpPanel) { helpPanel.setAttribute('role', 'dialog'); helpPanel.setAttribute('aria-modal', 'true'); helpPanel.setAttribute('aria-label', '메뉴'); }
  if (goneEl) goneEl.setAttribute('aria-modal', 'true');
  const shownEl = e => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const focusables = root => root ? [...root.querySelectorAll('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter(e => !e.disabled && shownEl(e)) : [];
  const MODALS = [   // 위에 뜨는 것부터
    { el: goneEl, dock: false, first: () => goneEl.querySelector('.pri') },
    { el: needEl, dock: false, first: () => document.getElementById('nsCopy') },
    { el: roomEl, dock: true, first: () => [roomEl.querySelector('#roomIn'), roomEl.querySelector('[data-r="copy"]'), roomEl.querySelector('[data-r="close"]')].find(shownEl) },
    { el: pairEl, dock: true, first: () => [pairEl.querySelector('#pairSwap:not(.hidden) [data-a="yes"]'), document.getElementById('pairClose')].find(shownEl) || focusables(pairEl)[0] },
    { el: helpPanel, dock: true, first: () => helpBtn, keep: a => a === helpBtn },   // 메뉴: '닫고 계속하기' 버튼이 닫기
  ].filter(m => m.el);
  let modalRet = null, modalAuto = null, modalSwap = false;
  const modalInert = new Set();
  function syncModal() {
    const m = resultShown() ? null : MODALS.find(x => !x.el.classList.contains('hidden')) || null;
    const a = document.activeElement, lost = !a || a === document.body;
    if (m !== ctx.modalCur) {
      const prev = ctx.modalCur; ctx.modalCur = m;
      for (const c of modalInert) c.inert = false; modalInert.clear();
      if (m) for (const c of document.body.children) {
        if (c === m.el || (m.dock && c === dockEl) || /^(SCRIPT|STYLE|LINK)$/.test(c.tagName) || c.id === 'result' || c.matches('[role="status"], [role="alert"], [aria-live]')) continue;
        if (!c.inert) { c.inert = true; modalInert.add(c); }
      }
      if (m && !lost && !m.el.contains(a) && !(prev && prev.el.contains(a))) modalRet = a; else if (m && !prev) modalRet = null;   // 연 버튼(연결, 메뉴)을 기억
      if (m) modalAuto = null;
      if (m && !m.el.contains(a) && !(m.keep && m.keep(a))) { const f = m.first(); if (f) { f.focus({ preventScroll: true }); modalAuto = f; } }
      if (!m && prev) {   // 닫힘: 포커스가 사라졌거나 우리가 옮겨 둔 곳에 그대로면 원래 자리로
        const b = document.activeElement;
        if (!b || b === document.body || b === modalAuto || prev.el.contains(b)) { if (modalRet && modalRet.isConnected && shownEl(modalRet) && !modalRet.closest('[inert]')) modalRet.focus({ preventScroll: true }); else if (b && b !== document.body) b.blur(); }
        modalRet = modalAuto = null;
      }
    } else if (m) {
      const sw = m.el === pairEl && !!ctx.swapPend;   // 새 라켓 묻는 창이 뜨면 '바꾸기'로, 끝나면 '닫기'로
      if (sw !== modalSwap || lost) { const f = m.first(); if (f && f !== a) { f.focus({ preventScroll: true }); modalAuto = f; } }
    }
    modalSwap = !!(m && m.el === pairEl && ctx.swapPend);
  }
  for (const el of [...MODALS.map(m => m.el), pairSwapEl]) if (el) new MutationObserver(syncModal).observe(el, { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(syncModal).observe(document.body, { childList: true });   // 결과 화면이 뜨고 사라질 때
  setTimeout(syncModal);
  document.addEventListener('keydown', e => {   // Tab 가두기
    if (e.key !== 'Tab' || !ctx.modalCur || resultShown()) return;
    const f = [...focusables(ctx.modalCur.el), ...(ctx.modalCur.dock ? focusables(dockEl) : [])]; if (!f.length) return;
    const i = f.indexOf(document.activeElement), n = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : (i < 0 || i === f.length - 1 ? 0 : i + 1);
    e.preventDefault(); f[n].focus();
  }, true);
  setTimeout(syncOverlayPause);
  document.addEventListener('visibilitychange', () => { if (document.hidden && !ctx.paused && !COLLECT && !RECORD && sh.state !== 'over') toggleHelp(true); });   // 탭을 벗어나면 메뉴를 열어 멈춤
  // 처음 하는 사람용 안내(화면 위 가운데): 내 서브 차례인데 아무도 알려 주지 않아 멈춰 있는 것처럼 보였음 → 칠 때까지 띄워 둠.
  //   폰이 없으면 첫 공을 맞힐 때까지 받는 법도 알려 줌
  const serveHintEl = document.createElement('div'); serveHintEl.id = 'serveHint'; document.body.append(serveHintEl);
  let serveHintTxt = '';
  function updServeHint() {
    let t = '';
    // 메뉴가 열린 동안 '일시정지' 자막은 없앰(12-11 사용자): 경기장 화면이 어두워지는 것으로 멈춤을 보여 줌
    const rk = ['me', 'ai'].find(s => rkWait[s] && slotOpen(s)), rkAgain = rk && slots[rk].again;
    const qs = quietSides();
    if (pairEl.classList.contains('hidden') && ctx.rkMiss() && ctx.rkCtx()) t = `<b>${LOC2() ? `라켓 ${['me', 'ai'].filter(slotOpen).length} / 2 연결됨` : '라켓 연결 안 됨'}</b> 경기장을 누르면 QR이 나와요`;   // 라켓 없이 QR 창을 닫음: 경기는 멈춘 채
    else if (pairEl.classList.contains('hidden') && sh.state !== 'over' && (qs.length || (ctx.lostWait && !ctx.conn))) t = qs.length ? `<b${LOC2() ? ` class="${qs[0]}"` : ''}>${LOC2() ? PNAME[qs[0]] + ' ' : ''}라켓 응답 없음</b> 라켓 화면을 켜면 경기가 이어져요` : '<b>라켓 다시 연결하는 중</b> 잠시 기다려 주세요';   // 왜 멈췄는지
    else if (rk && pairEl.classList.contains('hidden') && sh.state !== 'over') t = `<b${ctx.MP2 ? ` class="${rk}"` : ''}>${rkAgain ? '라켓 다시 연결됨' : '새 라켓'}${ctx.MP2 ? ' ' + PNAME[rk] : ''}</b> 라켓 화면에서 시작하기를 누르면 경기가 이어져요`;   // 바꾼 라켓이 준비될 때까지 멈춤
    else if (ctx.ovPause || ctx.gsT > 0 || ctx.gsWait) t = '';   // GAME START 동안도 없앰 ('준비되면 휘두르세요'와 겹침)
    else if (ctx.ONL && !ctx.paused && sh.ready && (sh.state === 'serveMe' || sh.state === 'serveAI')) {   // 온라인: 내 서브면 안내, 친구 서브면 기다림 (손님 화면도 장면이 돌려져 있어 'serveMe' = 내 서브)
      const sd = sh.state === 'serveMe' ? MYSIDE() : other(MYSIDE());
      t = sd === MYSIDE() ? `<b class="${sd}">내 서브</b> ${slotOpen('me') ? '라켓을 휘두르세요' : '라켓을 연결하세요'}` : `<b class="${sd}">친구 서브</b> 받을 준비를 하세요`;
    }
    else if (ctx.MP2 && !ctx.paused && sh.ready && (sh.state === 'serveMe' || sh.state === 'serveAI')) {   // 2인: 누구 서브인지
      const sd = sh.state === 'serveMe' ? 'me' : 'ai';
      t = `<b class="${sd}">${PNAME[sd]} 서브</b> ${slotOpen(sd) ? '라켓을 휘두르세요' : '라켓을 연결하세요'}`;
    }
    else if (!COLLECT && !ctx.WATCH && !ctx.paused && sh.state === 'serveMe' && sh.ready) t = ctx.conn ? '<b>내 서브</b> 라켓을 휘두르세요' : '<b>내 서브</b> 라켓을 연결하세요';
    if (t !== serveHintTxt) { serveHintTxt = t; if (t) serveHintEl.innerHTML = t; serveHintEl.classList.toggle('on', !!t); }
  }
  const connEl = document.getElementById('conn');

  const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN;
  const med = a => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
  // 상태 정보 (출시 전): 보통은 라켓 연결, 응답 시간, 화면 fps만. 개발용 줄(연결 기록, 그래픽 장치, 센서 주기, 스윙 값 등)은 주소에 ?dev가 있을 때만
  const DEV = new URLSearchParams(location.search).has('dev');
  function updateHud() {
    const r = ctx.net.rtts, lines = [];
    const silent = ctx.conn && ctx.conn.open ? (performance.now() - ctx.lastRecv) / 1000 : 0;
    if (!DEV) {
      if (ctx.ONL) lines.push(`온라인 방 ${room.code || '-'}, 친구 ${ctx.onlLinkOk() ? '연결됨' : '연결 끊김'}`);
      const rk = (nm, open, q, rt) => `${nm} ${open ? '연결됨' : '연결 안 됨'}${open && rt.length ? `, 응답 ${med(rt)}ms` : ''}${open && q > 2 ? `, ${q.toFixed(0)}초째 응답 없음` : ''}`;
      lines.push(rk(LOC2() ? 'P1 라켓' : '라켓', !!(ctx.conn && ctx.conn.open), silent, r));
      if (LOC2()) { const s2 = slots.ai; lines.push(rk('P2 라켓', slotOpen('ai'), slotOpen('ai') ? (performance.now() - s2.lastRecv) / 1000 : 0, s2.net.rtts)); }
      lines.push(`화면 ${ctx.fps}fps`);
    } else {
    if (ctx.ONL) lines.push(ctx.onlHudLine());
    lines.push(`연결${LOC2() ? ' P1' : ''}: ${ctx.conn && ctx.conn.open ? '폰 연결됨 (' + ctx.net.ice + ')' + (silent > 2 ? ` ⚠ ${silent.toFixed(0)}초째 응답 없음` : '') : '없음'}`);
    if (LOC2() || slotOpen('ai')) { const s2 = slots.ai, n2 = s2.net, q = slotOpen('ai') ? (performance.now() - s2.lastRecv) / 1000 : 0;
      lines.push(`연결 P2${LOC2() ? '' : '(쉬는 중)'}: ${slotOpen('ai') ? '폰 연결됨 (' + n2.ice + ')' + (q > 2 ? ` ⚠ ${q.toFixed(0)}초째 응답 없음` : '') + (n2.rtts.length ? `, 왕복 ${med(n2.rtts)}ms` : '') : '없음'}`); }
    for (const l of netLog) lines.push('  ' + l);
    lines.push(`화면 ${ctx.fps}fps, 가장 느린 프레임 ${ctx.quality.worstShown}ms, 화질 ${ctx.QL[ctx.quality.level] ? ctx.QL[ctx.quality.level].name : '-'}(${ctx.Q_MODE_NAME[ctx.quality.mode]}, G 키), 공 속도 ×${ctx.SPD.toFixed(1)}`);
    lines.push(`그래픽: ${ctx.quality.gpu}${ctx.quality.soft ? ' ⚠ 하드웨어 가속 꺼짐' : ''}`);
    if (r.length) {
      lines.push(`왕복(RTT): 최근 ${r[r.length - 1]}ms, 중앙 ${med(r)}ms, 최대 ${Math.max(...r)}ms`);
      lines.push(`편도 추정: ~${Math.round(med(r) / 2)}ms`);
    }
    if (ctx.net.swingDelays.length) {
      const d = ctx.net.swingDelays;
      lines.push(`센서→화면: 최근 ${Math.round(d[d.length - 1])}ms, 평균 ${Math.round(avg(d))}ms (n=${d.length})`);
    }
    if (ctx.net.hz) lines.push(`폰 센서 주기: ${ctx.net.hz}Hz`);
    if (ctx.lastSwing) {
      const L = ctx.lastSwing;
      lines.push(`마지막 스윙: ${LABEL_S[L.s]} / ${LABEL_D[L.d]} / ${LABEL_H[L.h]}${L.kb ? ' (키보드)' : ''}${L.result === 'hit' && ctx.lastTech ? ' → ' + TECH[ctx.lastTech].name : ''}`);
      if (L.peak != null) lines.push(`  세기값 ${L.peak.toFixed(1)}, 수직속도 ${(L.vz || 0).toFixed(2)}m/s, 좌우각 ${(L.yaw || 0).toFixed(0)}°, 폰 대기 ${L.detect}ms, 판정 되돌림 ${L.ago}ms`);
    }
    lines.push(`키보드 세기: ${LABEL_S[ctx.kbStrength]}`);
    }
    // 항상 보이는 작은 연결 표시
    if (connEl) {
      // 연결 전(또는 응답 없음)에는 눈에 띄는 '폰 연결하기' 버튼, 연결되면 작은 초록 점. 관전 모드는 폰이 필요 없어 작게
      // 응답 없음: 모든 자리(2인은 P1·P2 둘 다)를 봄 (이전: P1만 봐서 P2 폰을 닫아도 '라켓 2개 연결됨')
      const qs = (LOC2() ? ['me', 'ai'] : ['me']).filter(s => slotQuiet(s) > SILENT_S), qn = qs.length ? Math.floor(Math.max(...qs.map(slotQuiet))) : 0;
      const qtxt = qs.length ? `${LOC2() ? (qs.length === 2 ? 'P1, P2 ' : PNAME[qs[0]] + ' ') : ''}라켓 응답 없음 ${qn}초` : '';
      let on = !!(ctx.conn && ctx.conn.open), txt = on ? qtxt || '라켓 연결됨' : ctx.WATCH ? '라켓 연결 안 됨' : '라켓 연결하기';
      if (ctx.vsMode === 'on') { on = ctx.onlLinkOk(); txt = ctx.ONL ? (on && qtxt ? `내 ${qtxt}` : `온라인 방 ${room.code || '…'}${on ? '' : ', 연결 기다림'}`) : '온라인 방 열기'; }
      else if (ctx.MP2) { const miss = ['me', 'ai'].filter(s => !slotOpen(s)); on = !miss.length; txt = on ? qtxt || '라켓 2개 연결됨' : miss.length === 2 ? '라켓 2개 연결하기' : `${PNAME[miss[0]]} 라켓 연결하기`; }
      connEl.classList.toggle('on', on && !qs.length);
      connEl.classList.toggle('need', !(on && !qs.length) && !ctx.WATCH);
      connEl.classList.toggle('hidden', ctx.WATCH && !on && ctx.vsMode !== 'on');   // 관전 모드: 라켓이 필요 없으니 '라켓 연결 안 됨' 칩을 숨김 (디자이너 #9)
      renderPair();
      if (connEl.lastChild.textContent !== txt) connEl.lastChild.textContent = txt;
    }
    if (!hud.classList.contains('hidden')) hud.textContent = lines.join('\n').replace(/ · /g, ', ');
    ctx.updNetChip(); updGsHint();
  }
  setInterval(updateHud, 100);

  return {
    toggleHud, toggleRoom, LV_VOL, lv, lvConfig, applyLv, toggleFull, helpPanel, toggleHelp, calibEl, calibBy, calibDone, showCalib, syncOverlayPause,
    pauseKey, needEl, MODALS, syncModal, updServeHint, connEl, med
  };
}
