// 경기장 화면(노트북) 채팅. 온라인 대전은 글자 채팅, AI 대전·한 화면 2인은 글 입력 없이 이모지와 빠른 말만 (12-15 사용자). 관전·수집에서는 보이지 않음 (mode()가 null)
//   - 머리 위 말풍선: 보낸 선수 머리 위(3D 점을 화면 좌표로 옮긴 DOM)에 3~4초. 이모지는 크게 튀어 오름. 화면 밖이면 화면 끝에 맞춰 붙임
//   - 위쪽 채팅창: 점수판 아래 최근 3줄, 몇 초 뒤 사라짐. 메뉴를 열면 최근 대화 30개
//   - 키보드: Enter로 입력칸 열기(경기는 계속), Enter 보내기, Esc 닫기. 입력칸에 있는 동안 게임 단축키는 먹지 않음
//   - 받은 글은 textContent로만 씀. 글·이모지 검사와 빈도 제한은 netmsg.js
import { CHAT_EMO, CHAT_EMO_NAME, CHAT_MAX, CHAT_QUICK, cleanChat, cleanQuick, chatText, makeLimiter } from './netmsg.js?v=20261216dr';

const TEXT_MS = 3800, EMO_MS = 2600, LOG_SHOW_MS = 7000, HIST_MAX = 30;

// o: { THREE, camera, mode() 'onl'|'ai'|'2p'|null, mySide() 'me'|'ai', name(side), head(who) {x,y,z}, shuttle() {x,y,z}|null, canKey(), modalOpen(), phoneConn(side), sendPeer(m), sendPhone(m), menuEl, lift(who) px, onSay(who, c) }
//   who: 'mine'(이 노트북 사람, 2인은 P1) | 'op'(상대: 온라인 친구, AI, 2인 P2)
//   라켓: 온라인·AI 대전은 이 노트북의 내 라켓('me' 자리)만, 한 화면 2인은 두 라켓 모두 ('ai' 자리 라켓 = P2 = 'op')
export function makeChat(o) {
  const active = () => !!o.mode(), onl = () => o.mode() === 'onl';
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const sideOf = who => (who === 'mine' ? o.mySide() : o.mySide() === 'me' ? 'ai' : 'me');
  const pcls = who => (sideOf(who) === 'me' ? 'p1' : 'p2');   // 색: P1 남색 · P2 라임
  const NAME = { mine: '나', op: '친구' };
  const nameOf = who => (o.name ? o.name(sideOf(who)) : NAME[who]) || NAME[who];

  // ---- 머리 위 말풍선 ----
  const heads = el('div'); heads.id = 'chatHeads'; heads.setAttribute('aria-hidden', 'true');
  const bub = { mine: el('div', 'cb'), op: el('div', 'cb') };
  for (const b of Object.values(bub)) { b.append(el('span', 'tx'), el('i', 'tl')); b._until = 0; heads.append(b); }

  // ---- 채팅창 + 입력칸 ----
  const box = el('div', 'hidden'); box.id = 'chat';
  const log = el('div'); log.id = 'chatLog'; log.setAttribute('role', 'log'); log.setAttribute('aria-live', 'polite'); log.setAttribute('aria-label', '채팅');
  const bar = el('div', 'hidden'); bar.id = 'chatBar';
  const inp = el('input'); inp.id = 'chatIn'; inp.type = 'text'; inp.maxLength = CHAT_MAX; inp.placeholder = '메시지 보내기'; inp.autocomplete = 'off'; inp.spellcheck = false;
  inp.setAttribute('enterkeyhint', 'send'); inp.setAttribute('aria-label', '메시지 보내기');
  const emoRow = el('div', 'emo');
  CHAT_EMO.forEach((g, i) => {
    const b = el('button', null, g); b.type = 'button'; b.title = CHAT_EMO_NAME[i]; b.setAttribute('aria-label', CHAT_EMO_NAME[i] + ' 보내기');
    b.addEventListener('pointerdown', e => e.preventDefault());   // 입력칸 포커스를 그대로 (누르자마자 입력칸이 닫히지 않게)
    b.addEventListener('click', () => { const sent = sendMine({ k: 'emo', v: i }, 'key'); if (!barOpen) return; if (onl()) inp.focus({ preventScroll: true }); else if (sent) closeBar(); });
    emoRow.append(b);
  });
  const quickRow = el('div', 'quick');   // 빠른 말 (AI 대전·한 화면 2인: 글 입력칸 대신)
  CHAT_QUICK.forEach(t => {
    const b = el('button', null, t); b.type = 'button'; b.setAttribute('aria-label', t + ' 보내기');
    b.addEventListener('click', () => { if (sendMine({ k: 'text', v: t }, 'key')) closeBar(); });
    quickRow.append(b);
  });
  const row = el('div', 'row'); row.append(inp, emoRow);
  const hint = el('div', 'hint'), keys = el('span', 'keyonly'), note = el('span', 'note');
  keys.append(el('kbd', null, 'Enter'), ' 보내기  ', el('kbd', null, 'Esc'), ' 닫기');
  hint.append(keys, note);
  bar.append(quickRow, row, hint);
  const openBtn = el('button'); openBtn.id = 'chatOpen'; openBtn.type = 'button';
  openBtn.append(el('span', null, '채팅'), el('kbd', 'keyonly', 'Enter'));
  openBtn.addEventListener('click', () => openBar());
  box.append(log, bar, openBtn);
  document.body.append(heads, box);

  // ---- 메뉴 속 최근 대화 ----
  let menuSec = null, menuList = null, menuNone = null;
  if (o.menuEl) {
    menuSec = el('div', 'more hidden'); menuSec.id = 'chatMore';
    menuList = el('ol'); menuList.id = 'chatHist'; menuNone = el('p', 'none', '아직 주고받은 말이 없어요. 경기 중에 화면의 채팅 버튼이나 라켓 화면의 채팅으로 보내요.');
    menuSec.append(el('h4', null, '최근 대화'), menuList, menuNone);
    const anchor = o.menuEl.querySelector('.rule');
    if (anchor) anchor.after(menuSec); else o.menuEl.append(menuSec);
  }

  const hist = [];   // { who, k, v }
  // 빈도 제한: 1초에 1개, 10초에 5개는 보내는 기기(키보드, 라켓)에서 지킴. 중간 노트북·받는 쪽은 네트워크로 몰려 오는 것만큼 조금 봐줌
  const outLim = makeLimiter(1000, 5, 10000);   // 이 노트북 키보드
  const phoneLim = makeLimiter(500, 6, 10000);  // 내 라켓에서 온 것 (라켓이 이미 1초에 1개로 막음)
  const phoneLim2 = makeLimiter(500, 6, 10000); // 한 화면 2인: P2 라켓
  const inLim = makeLimiter(400, 7, 10000);     // 친구 노트북에서 온 것
  let barOpen = false, logT = 0, noteT = 0;

  function makeLine(h, tag) {
    const ln = el(tag, 'ln ' + h.cls);
    ln.append(el('b', null, h.nm || NAME[h.who]));
    if (h.k === 'emo') { const s = el('span', 'emo', CHAT_EMO[h.v]); s.title = CHAT_EMO_NAME[h.v]; ln.append(s); }
    else ln.append(el('span', null, h.v));
    return ln;
  }
  function renderLog() {
    log.replaceChildren(...hist.slice(barOpen ? -6 : -3).map(h => makeLine(h, 'div')));
  }
  function renderMenu() {
    if (!menuList) return;
    menuList.replaceChildren(...hist.map(h => makeLine(h, 'li')));
    menuNone.classList.toggle('hidden', hist.length > 0);
    menuList.scrollTop = menuList.scrollHeight;
  }
  function wakeLog() {
    log.classList.remove('dim'); clearTimeout(logT);
    logT = setTimeout(() => { if (!barOpen) log.classList.add('dim'); }, LOG_SHOW_MS);
  }
  function showNote(t) { note.textContent = t; clearTimeout(noteT); noteT = setTimeout(() => { note.textContent = ''; }, 1800); }

  function show(who, c) {
    const h = { who, cls: pcls(who), k: c.k, v: c.v, nm: nameOf(who) };
    hist.push(h); if (hist.length > HIST_MAX) hist.shift();
    renderLog(); renderMenu(); wakeLog();
    // 말풍선: 같은 사람의 새 말이 오면 바꿈
    const b = bub[who], tx = b.firstChild, emo = c.k === 'emo';
    tx.textContent = emo ? CHAT_EMO[c.v] : c.v;
    b.className = 'cb ' + h.cls + (emo ? ' emo' : '');
    void b.offsetWidth; b.classList.add('on');
    b._w = b.offsetWidth; b._h = b.offsetHeight; b._until = performance.now() + (emo ? EMO_MS : TEXT_MS);
    loop();
    if (o.onSay) try { o.onSay(who, c); } catch (e) {}
  }

  // src: 'key'(이 노트북 화면) | 'phone'(내 라켓) | 'phone2'(한 화면 2인 P2 라켓 → 'op')
  function sendMine(m, src) {
    if (!active()) return false;
    const c = onl() ? cleanChat(m) : cleanQuick(m); if (!c) return false;   // 글 입력 없는 모드: 이모지와 빠른 말만
    if (!(src === 'phone' ? phoneLim : src === 'phone2' ? phoneLim2 : outLim).ok()) { if (src === 'key') showNote('너무 빨라요. 잠깐 뒤에 보내요'); return false; }
    if (onl()) o.sendPeer({ t: 'chat', k: c.k, v: c.v });
    show(src === 'phone2' ? 'op' : 'mine', c);
    return true;
  }
  function fromPhone(m, side = 'me') {
    if (side === 'me') return sendMine(m, 'phone');
    if (side === 'ai' && o.mode() === '2p') return sendMine(m, 'phone2');
    return false;
  }
  // AI 대전: 컴퓨터 선수의 말 (빈도는 부르는 쪽 aireact.js가 정함)
  function say(who, m) {
    if (o.mode() !== 'ai') return false;
    const c = cleanChat(m); if (!c) return false;
    show(who, c); return true;
  }
  function fromPeer(d) {
    if (!onl()) return;
    const c = cleanChat(d); if (!c || !inLim.ok()) return;
    show('op', c);
    o.sendPhone({ t: 'chat', k: c.k, v: c.v });   // 내 라켓 화면 아래에도 한 줄 (이어폰 끼고 라켓만 보는 경우)
  }

  let idleT = 0;
  function openBar() {
    if (barOpen || !active() || o.modalOpen()) return;
    barOpen = true; bar.classList.remove('hidden'); openBtn.classList.add('hidden'); box.classList.add('open');
    inp.value = ''; note.textContent = ''; renderLog(); log.classList.remove('dim'); clearTimeout(logT);
    if (onl()) inp.focus({ preventScroll: true });
    else { clearTimeout(idleT); idleT = setTimeout(closeBar, 8000); }   // 글 입력 없는 모드: 아무것도 안 누르면 8초 뒤 닫힘
  }
  function closeBar() {
    clearTimeout(idleT);
    if (!barOpen) return;
    barOpen = false; bar.classList.add('hidden'); openBtn.classList.remove('hidden'); box.classList.remove('open');
    if (document.activeElement === inp) inp.blur();
    renderLog(); wakeLog();
  }
  inp.addEventListener('keydown', e => {
    e.stopPropagation();   // 게임 단축키(Esc 메뉴, Q, R, 화살표…)로 가지 않게
    if (e.isComposing || e.keyCode === 229) return;   // 한글 조합 중 Enter는 글자 확정
    if (e.key === 'Enter') { e.preventDefault(); const t = chatText(inp.value); if (t && !sendMine({ k: 'text', v: t }, 'key')) return; closeBar(); }
    else if (e.key === 'Escape') { e.preventDefault(); closeBar(); }
  });
  inp.addEventListener('blur', () => setTimeout(() => { if (barOpen && !box.contains(document.activeElement)) closeBar(); }, 150));
  addEventListener('pointerdown', e => { if (barOpen && !onl() && !box.contains(e.target)) closeBar(); }, true);   // 글 입력 없는 모드: 바깥을 누르면 닫힘
  addEventListener('keydown', e => {   // 온라인 경기 중 Enter: 입력칸 열기 (GAME START 준비·결과 화면의 Enter는 그쪽이 먼저)
    if (e.key !== 'Enter' || e.repeat || e.isComposing || barOpen || !onl() || !o.canKey()) return;
    if (e.target && e.target.closest && e.target.closest('input, textarea, select, button, a')) return;
    e.preventDefault(); openBar();
  });

  // ---- 말풍선 자리: 머리 위 3D 점 → 화면 좌표 ----
  const V = new o.THREE.Vector3();
  let raf = 0;
  function proj(p, out) {   // { x, y, z(카메라 앞 거리) }
    V.set(p.x, p.y, p.z).applyMatrix4(o.camera.matrixWorldInverse);
    out.d = -V.z; out.cx = V.x; out.len = V.length();
    V.applyMatrix4(o.camera.projectionMatrix);
    out.x = (V.x + 1) / 2 * innerWidth; out.y = (1 - V.y) / 2 * innerHeight;
    return out;
  }
  const P = {}, S = {};
  function place(who, now) {
    const b = bub[who];
    if (now > b._until) { if (b.classList.contains('on')) b.classList.remove('on'); if (now > b._until + 500) return false; }
    const W = innerWidth, H = innerHeight, m = 8, w = b._w || 40, h = b._h || 30;
    const p = o.head(who); if (!p) return true;
    proj(p, P);
    let x = P.x, y = P.y - (o.lift ? o.lift(who) || 0 : 0);   // 머리 위 '서브' 표시가 떠 있으면 그 위로
    if (P.d < 0.4) {   // 카메라 뒤·바로 앞(1인칭의 내 머리): 화면 아래쪽 끝에
      x = P.len < 1 ? W * 0.36 : P.cx >= 0 ? W * 0.78 : W * 0.22; y = H - 150;   // 1인칭 내 말: 가운데(셔틀·라켓 자리)를 비켜 왼쪽
    }
    x = Math.min(W - m - w / 2, Math.max(m + w / 2, x));
    y = Math.min(H - m, Math.max(m + h, y));
    b.style.transform = `translate(${Math.round(x - w / 2)}px, ${Math.round(y - h)}px)`;
    // 공을 가리지 않게: 셔틀이 말풍선 근처면 흐리게
    const s = o.shuttle(); let thru = false;
    if (s) { proj(s, S); thru = S.d > 0 && S.x > x - w / 2 - 24 && S.x < x + w / 2 + 24 && S.y > y - h - 24 && S.y < y + 24; }
    b.classList.toggle('thru', thru);
    return true;
  }
  function loop() {
    if (raf) return;
    const step = () => {
      raf = 0;
      const now = performance.now();
      const a = place('mine', now), b = place('op', now);
      if ((a || b) && active()) raf = requestAnimationFrame(step);
      else for (const x of Object.values(bub)) { x.classList.remove('on'); x._until = 0; }
    };
    raf = requestAnimationFrame(step);
  }

  // ---- 상태 맞춤: 채팅 없는 모드면 숨김, 연결이 끊기면 입력칸 닫기, 라켓 화면에 채팅 영역 켬/끔 ----
  let shown = null, shownMode = null;
  setInterval(() => {
    const md = o.mode() || null, on = !!md;
    if (md !== shownMode) {   // 모드가 바뀜: 온라인만 글 입력칸, 나머지는 빠른 말 줄
      shownMode = md; closeBar();
      box.classList.toggle('loc', on && md !== 'onl'); inp.classList.toggle('hidden', md !== 'onl'); keys.classList.toggle('hidden', md !== 'onl');
      quickRow.classList.toggle('hidden', md === 'onl');
      openBtn.querySelector('kbd').classList.toggle('hidden', md !== 'onl');   // 키보드 안내는 온라인 글 입력에만
    }
    if (on !== shown) {
      shown = on; box.classList.toggle('hidden', !on); heads.classList.toggle('hidden', !on);
      if (menuSec) menuSec.classList.toggle('hidden', !on);
      if (!on) { closeBar(); for (const x of Object.values(bub)) { x.classList.remove('on'); x._until = 0; } }
    }
    if (barOpen && o.modalOpen()) closeBar();
    const now = performance.now();   // 바뀔 때 + 켜져 있으면 5초마다 다시 (라켓이 늦게 열린 경우)
    for (const sd of ['me', 'ai']) {   // 'ai' 자리 라켓은 한 화면 2인일 때만 켬
      const c = o.phoneConn(sd), rOn = on && (sd === 'me' || md === '2p'), k = rOn ? md : '';
      if (c && c.open && ((c._pbChat || '') !== k || (rOn && now - (c._pbChatT || 0) > 5000))) { c._pbChat = k; c._pbChatT = now; try { c.send(rOn ? { t: 'chatOn', on: true, mode: md } : { t: 'chatOn', on: false, mode: 'onl' }); } catch (e) {} }
    }
  }, 300);

  return { fromPhone, fromPeer, say, open: openBar, close: closeBar, get typing() { return barOpen; }, get mode() { return o.mode(); }, hist };
}
