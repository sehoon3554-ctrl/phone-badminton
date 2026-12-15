// 온라인 대전 (노트북 두 대, PeerJS): js/game3d.js에서 나눔
// 방장(host, P1 남색): 방 코드로 정해진 PeerJS ID를 열고 기다림. 시뮬레이션을 전부 돌리고 장면(셔틀·두 선수·상태)을 초당 30장 보냄.
// 손님(guest, P2 라임): 코드로 방장에 붙음. 자기 폰 스윙을 방장에게 넘기고(그때 화면이 보여 주던 경기 시각 vg와 함께), 받은 장면을 100ms 늦춰 이어 그림.
// 판정: 방장이 vg 시각으로 되돌려 판정 = 손님 폰→노트북 지연 + 노트북→방장 편도 + 화면 버퍼를 모두 보정 (손님이 '본 그대로' 맞힘)
// makeOnline(ctx): ctx는 game3d.js의 상태와 함수. 바뀌는 값(ONL, gameT, gs… 등)은 ctx.이름(getter/setter)으로 그때그때 읽고 씀
//   방 상태(room)와 방 창, 멈춤 띠, 핑 칩 DOM은 game3d.js가 만들어 넘김

import { G, COURT, TECH, DIFF, DIFF_ORDER, clamp } from './config.js?v=20261212g5d';
import { showResult, hideResult, resultShown, setResultHint } from './result.js?v=20261214t34';
import * as NM from './netmsg.js?v=20261214t34';

export function makeOnline(ctx) {
  const {
    SS, COLLECT, RECORD, MYSIDE, room, roomEl, netMsgEl, goneEl, netChipEl, emitUi, emitScore, sendL, other, sh, me, ai, score, games, restartMatch, gsEl,
    showSetEnd, showFlash, showGameStart, updReady, gsReadySwing, gsGo, PNAME, nameSwap, notice, showToast, tickToast, updateScoreEl, sndHit, unlockSnd,
    timeEl, togglePause, onSwing, applyVs, newMatch, setVs, render, pairEl, slots, SLOT_NAME, slotOpen, rkWait, nlog, quietSides, send, helpPanel, calibEl,
    syncOverlayPause, updServeHint, connEl, med, homeExit, stam
  } = ctx;
  // 손님: 방장이 사라짐(탭 닫힘 등)·방을 닫음 → 눈에 띄는 카드와 버튼
  let goneKind = null;   // 'wait' = 방장이 안 보임 / 'closed' = 방장이 방을 닫음
  function showGone(kind, sub) {
    goneKind = kind;
    const q = c => goneEl.querySelector(c);
    q('.t').textContent = kind === 'wait' ? '방장이 나갔을 수 있어요' : '방장이 방을 닫았어요';
    q('.s').textContent = sub || '';
    q('.pri').textContent = kind === 'wait' ? '방 나가기' : '다른 방 들어가기';
    q('.sec').textContent = kind === 'wait' ? '계속 기다리기' : '혼자 하기';
    goneEl.classList.remove('hidden'); pairEl.classList.add('hidden'); roomEl.classList.add('hidden');
    setTimeout(() => { const b = q('.pri'); if (b) b.focus(); }, 30);
  }
  function hideGone() { goneKind = null; goneEl.classList.add('hidden'); }
  goneEl.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const pri = b.classList.contains('pri'), k = goneKind; hideGone();
    if (k === 'wait') { if (pri) { onlLeave(true); openRoom(); } else { room.lostAt = performance.now(); room.goneShown = false; } }   // 계속 기다리기: 25초 뒤 다시 물음
    else if (pri) openRoom(); else setVs('1p');
  });

  const BUF = 0.1;   // 손님 화면 버퍼(초): 장면 두 장 사이를 이어 그림
  const HOST_GONE_MS = 25000;   // 손님: 방장 노트북이 이만큼 안 보이면 '방장이 나갔을 수 있어요' 카드
  const PZ_TXT = {   // 띠는 상대 노트북에만 뜸 → 상대는 늘 '친구' (12-12 사용자: P1·P2로는 누가 나인지 모름)
    m1: '친구가 메뉴를 열어 잠시 멈췄어요', m2: '친구가 메뉴를 열어 잠시 멈췄어요',
    q1: '친구 라켓 연결을 기다리는 중이에요', q2: '친구 라켓 연결을 기다리는 중이에요',
    c1: '친구가 라켓을 보정하는 중이에요', c2: '친구가 라켓을 보정하는 중이에요',
    r1: '친구가 온라인 방 창을 보고 있어요', r2: '친구가 온라인 방 창을 보고 있어요',
    w2: '친구가 방에 들어오기를 기다리는 중이에요',
    // 친구 라켓이 안 붙음 (12-12 사용자: 손님 노트북 탭이 새로 열리면 방장 화면엔 엉뚱한 이유만 보였음)
    p2: '친구 라켓 연결을 기다리는 중, 친구가 QR을 찍어야 해요', n2: '친구 라켓 연결을 기다리는 중, 연결이 안 되면 친구가 QR을 다시 찍어야 해요', x2: '친구 라켓 연결이 끊겼어요, 다시 연결을 기다리는 중', l2: '친구 화면 연결이 끊겼어요, 다시 연결을 기다리는 중', b2: '친구가 방을 나갔어요', l1: '방장 화면 연결이 끊겼어요, 다시 연결하는 중',
  };
  const PZ_CODES = Object.keys(PZ_TXT);
  function localHold() {
    const w = [];
    if ((helpPanel && !helpPanel.classList.contains('hidden')) || (ctx.home && ctx.home.on())) w.push('m');   // 홈 화면도 메뉴처럼 멈춤 (온라인 상대에겐 '메뉴')
    if (!pairEl.classList.contains('hidden') || rkWait.me || rkWait.ai || ctx.lostWait || quietSides().length || (ctx.uiReady && ctx.rkMiss())) w.push('q');   // QR 창, 새 라켓이 준비되길 기다림, 라켓 응답 없음·다시 연결 기다림, 라켓 없음
    if (calibEl && !calibEl.classList.contains('hidden')) w.push('c');
    if (!roomEl.classList.contains('hidden')) w.push('r');
    if (ctx.careerUi && (ctx.careerUi.ladderOn() || ctx.careerUi.nameOn() || (ctx.story && ctx.story.on()))) w.push('k');   // 스토리 모드 사다리, 이름, 대사
    return w;
  }
  const onlLinkOk = () => !!ctx.ONL && room.linkOpen && !room.stale;
  function hostRemoteHold() {   // 방장 쪽에서 본 손님 쪽 멈춤 이유
    if (ctx.ONL !== 'host') return [];
    if (!room.everLinked) return ['w2'];
    if (!onlLinkOk()) return [room.left ? 'b2' : 'l2'];   // b2: 손님이 '방 나가기'를 누름 (끊김과 구분, QA: 나갔는데 '다시 연결을 기다리는 중'이 떴음)
    let w = room.remPz.map(c => c + '2');
    if (!room.remPhone) { w = w.filter(c => c !== 'q2' && c !== 'r2'); w.unshift(!room.remPhoneEver ? 'p2' : room.remFresh ? 'n2' : 'x2'); }   // 진짜 이유를 앞에, 경기도 멈춤
    return w;
  }
  function hostPzSend() {
    const w = [...localHold().map(c => c + '1'), ...hostRemoteHold()], on = w.length > 0 && sh.state !== 'over';
    const key = on + w.join();
    setNetMsg(hostRemoteHold());
    if (key === room.pzKey) return; room.pzKey = key;
    sendL({ t: 'pz', on, w });
  }
  function guestHold(loc) {
    const key = loc.join();
    if (key !== room.pzKey) { room.pzKey = key; sendL({ t: 'pz', w: loc }); }
    ctx.ovPause = loc.length > 0; timeEl.classList.add('ov');
    const lost = !onlLinkOk() && room.everLinked;
    const on = room.hostPz.on || ctx.ovPause || lost;
    if (on !== ctx.paused) { togglePause(on); timeEl.style.display = 'none'; }
    setNetMsg(lost ? ['l1'] : room.hostPz.on ? room.hostPz.w.filter(c => /1$/.test(c)) : []);
  }
  // 멈춤 이유 띠 (상대 쪽 이유만: 내 쪽 창은 화면에 보이니까)
  function setNetMsg(codes) {
    const t = codes.filter(c => PZ_TXT[c]).map(c => PZ_TXT[c]);
    const key = t.join('|'); if (netMsgEl._k === key) return; netMsgEl._k = key;
    netMsgEl.replaceChildren();
    if (t.length) {
      const b = document.createElement('b'); b.textContent = '잠시 멈춤'; netMsgEl.append(b);
      for (const x of t) { const d = document.createElement('div'); d.textContent = x; netMsgEl.append(d); }
      if (codes.includes('b2') && room.code) { const d = document.createElement('small'); d.textContent = `방 코드 ${room.code}로 다른 친구가 들어오면 0 : 0부터 새로 시작해요`; netMsgEl.append(d); }
      else if (codes.some(c => c[0] === 'l' || c === 'w2') && room.code) { const d = document.createElement('small'); d.textContent = `방 코드 ${room.code}, 다시 연결되면 저절로 이어져요`; netMsgEl.append(d); }
    }
    netMsgEl.classList.toggle('on', t.length > 0);
  }
  const extraLag = side => (ctx.ONL === 'host' && side === 'ai' ? remLag() : 0);
  function remLag() {   // 손님 스윙이 늦게 도착하는 시간(초) 추정: 편도 + 화면 버퍼 + 폰 지연, 실제 스윙에서 잰 값이 더 크면 그것
    const base = (room.rttMed ?? 120) / 2000 + BUF + 0.04;
    return clamp(Math.max(base, room.lag.length ? med(room.lag) : 0), 0, 0.7);
  }
  function onlHit(side, tech) {   // 손님 노트북에 방장 타구음을 알림 (소리는 sndHit)
    if (ctx.ONL !== 'host') return;
    emitUi('hit', [side, tech]);
  }
  const guestOnly = () => notice('방장(P1)만 바꿀 수 있어요', '온라인 대전');

  // ---- 다시 하기: 두 사람 다 골라야 ----
  function rematchVote(side) {
    if (sh.state !== 'over') return;
    room.rm[side] = true; sendL({ t: 'rm', me: room.rm.me, ai: room.rm.ai }); updRmHint();
    if (room.rm.me && room.rm.ai) restartMatch();
  }
  function updRmHint() {
    if (!resultShown()) return;
    const mine = MYSIDE(), oth = other(mine), k = room.rm[mine] + ',' + room.rm[oth];
    if (room._rmk === k && resultShown() === room._rmr) return; room._rmk = k; room._rmr = resultShown();
    const iga = n => n + (/1$/.test(n) ? '이' : '가');   // P1이 · P2가
    setResultHint(room.rm[mine] ? `${PNAME[oth]}도 다시 하기를 고르면 시작해요` : room.rm[oth] ? `${iga(PNAME[oth])} 한 판 더 원해요. 다시 하기를 고르세요` : null);
  }
  function onlRematchKey() { if (ctx.ONL === 'guest') guestRematch(); else if (ctx.gameT - ctx.overAt > 1) rematchVote('me'); }
  function guestRematch() { if (!resultShown()) return; room.rm.ai = true; room._rmk = ''; updRmHint(); sendL({ t: 'rm' }); }

  // ---- 방 창 ----
  const ROOM_GID_KEY = 'pbGid';
  room.gid = SS.get(ROOM_GID_KEY) || ('g' + Math.random().toString(36).slice(2, 10)); SS.set(ROOM_GID_KEY, room.gid);
  const inviteUrl = () => { const u = new URL('index.html', location.href); u.search = '?join=' + room.code; return u.toString(); };
  function openRoom() { renderRoom(); roomEl.classList.remove('hidden'); if (!ctx.ONL) setTimeout(() => { const i = roomEl.querySelector('#roomIn'); if (i && !document.activeElement.closest('#room')) i.focus(); }, 50); }
  let roomQrKey = '';
  function renderRoom() {
    const q = sel => roomEl.querySelector(sel);
    roomEl.classList.toggle('picking', !ctx.ONL); roomEl.classList.toggle('guest', ctx.ONL === 'guest');
    const lk = onlLinkOk(), finding = ctx.ONL === 'guest' && !room.everLinked;   // 손님: 방장에 처음 붙기 전 = 방 찾는 중
    q('.ttl').textContent = !ctx.ONL ? '온라인 대전' : ctx.ONL === 'host' ? '방을 만들었어요' : finding ? '방 찾는 중…' : '방에 들어왔어요';
    q('.sub').textContent = !ctx.ONL ? '멀리 있는 친구와 화면 두 개로 1 : 1, 각자 자기 라켓으로 쳐요' : ctx.ONL === 'host' ? '친구에게 방 코드나 초대 링크를 보내 주세요. 나는 P1 남색이에요' : finding ? `방 코드 ${room.code}로 방장 화면을 찾고 있어요. 들어가면 나는 P2 라임이에요` : '나는 P2 라임이에요. 방장이 경기를 진행해요';
    q('[data-r="leave"]').textContent = ctx.ONL ? '방 나가기' : '대전으로';   // 방에 들어가기 전엔 나갈 방이 없음: 홈의 대전 화면으로
    q('.cd').textContent = room.code || '—';
    q('.lnk').textContent = ctx.ONL === 'host' && room.code ? inviteUrl() : '';
    q('[data-r="copy"]').classList.toggle('hidden', ctx.ONL !== 'host');
    const setSt = (k, st, v, nm) => { const e = q(`.st[data-k="${k}"]`); e.dataset.st = st; e.querySelector('.v').textContent = v; if (nm) e.querySelector('.n').textContent = nm; };
    // 줄 이름도 내 쪽 기준 (12-12 사용자: 손님 화면 첫 줄이 '친구 노트북'인데 값은 '방장 노트북 연결됨'). 방장 = P1 남색, 손님 = P2 라임
    const hostWait = ctx.ONL === 'host' && !lk && !room.everLinked && room.peerOpen;   // 방장: 친구가 들어오길 기다림 (점 애니메이션)
    q('.st[data-k="link"]').classList.toggle('dots', hostWait || (finding && !room.err));
    if (ctx.ONL === 'host') setSt('link', lk ? 'on' : room.everLinked ? 'lost' : 'wait', lk ? '연결됨 (P2 라임)' : room.left ? '친구가 나갔어요, 다른 친구를 기다리는 중' : room.everLinked ? '끊김, 다시 연결 기다리는 중' : room.peerOpen ? '친구를 기다리는 중' : '연결 서버 접속 중…', '친구 화면');
    else setSt('link', lk ? 'on' : room.everLinked ? 'lost' : 'wait', lk ? '연결됨 (P1 남색)' : room.everLinked ? '끊김, 다시 연결하는 중' : '방 찾는 중', '방장 화면');
    const mine = slotOpen('me'), remote = lk && room.remPhone;
    const p1 = ctx.ONL === 'guest' ? remote : mine, p2 = ctx.ONL === 'guest' ? mine : remote;
    setSt('p1', p1 ? 'on' : 'wait', p1 ? '연결됨' : ctx.ONL === 'host' ? '내 휴대폰으로 아래 QR을 찍어요' : '방장이 라켓을 연결하는 중', ctx.ONL === 'guest' ? '방장 라켓' : '내 라켓');
    setSt('p2', p2 ? 'on' : 'wait', p2 ? '연결됨' : ctx.ONL === 'guest' ? '내 휴대폰으로 아래 QR을 찍어요' : lk ? '친구가 라켓을 연결하는 중' : '친구가 들어오면 연결해요', ctx.ONL === 'guest' ? '내 라켓' : '친구 라켓');
    const rtt = room.rttMed; setSt('ping', !lk ? 'wait' : rtt > 300 ? 'lost' : 'on', !lk || rtt == null ? '-' : `${Math.round(rtt)}ms 왕복${rtt / 2 > 150 ? ', 늦어서 타이밍이 어긋날 수 있어요' : ''}`);
    // 내 라켓이 안 붙어 있으면 QR을 크게 + 다시 찍으라는 안내 (새로 연 탭·끊긴 라켓)
    const again = !mine && ctx.ONL && (slots.me.lastPid || SS.get('pbRk') === '1');
    // 내 라켓이 붙으면 다음 할 일(기다리기)만 한 줄로, '폰 카메라로 찍으세요'는 숨김 (12-12 사용자: 붙인 뒤 할 일을 몰랐음)
    const oth = ctx.ONL === 'guest' ? '방장' : '친구';
    q('.mt').textContent = mine ? (remote ? '내 라켓 연결됨, 곧 시작해요' : `내 라켓 연결됨, ${oth} 라켓을 기다리는 중이에요`) : again ? `내 라켓(${SLOT_NAME[MYSIDE()]})이 연결되지 않았어요. 이 QR을 다시 찍어 주세요` : `내 라켓 연결 (${SLOT_NAME[MYSIDE()]})`;
    q('.mine .mh').textContent = mine ? (remote ? '두 라켓이 모두 연결됐어요' : '이제 기다리면 돼요') : '이 화면 전용 QR이에요. 내 휴대폰 카메라로 찍어요';
    q('.mine').classList.toggle('need', !mine && !!ctx.ONL && !!room.everLinked);
    const qk = (ctx.ONL || '') + ctx.peerOpenId;
    if (ctx.ONL && ctx.peerOpenId && qk !== roomQrKey) {
      roomQrKey = qk;
      const url = new URL('phone.html', location.href); url.search = '?p=' + (ctx.ONL === 'guest' ? 2 : 1); url.hash = ctx.peerOpenId;
      const qr = qrcode(0, 'M'); qr.addData(url.toString()); qr.make(); q('.mine .q').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    }
    q('.mine').classList.toggle('done', mine);
    const msg = q('.msg'); msg.textContent = room.err || room.note || ''; msg.classList.toggle('err', !!room.err);
  }
  // 방 창 닫기: 방에 들어가기 전이면 컴퓨터와 경기로 빠지지 않고 홈의 대전 화면으로 (방에 있으면 창만 닫음)
  function closeRoom() {
    roomEl.classList.add('hidden');
    if (ctx.ONL) return;
    if (ctx.home) ctx.home.open('duel'); else setVs('1p');
  }
  function maybeCloseRoom() { if (!roomEl.classList.contains('hidden') && onlLinkOk() && slotOpen('me') && room.remPhone) roomEl.classList.add('hidden'); }
  roomEl.addEventListener('click', e => {
    const b = e.target.closest('[data-r]'); if (!b) { if (e.target === roomEl) closeRoom(); return; }
    unlockSnd();
    const r = b.dataset.r;
    if (r === 'make') startHost(null);
    else if (r === 'join') joinFromInput();
    else if (r === 'close') closeRoom();
    else if (r === 'leave') { if (ctx.ONL) { onlLeave(true); renderRoom(); } else closeRoom(); }
    else if (r === 'copy') {
      const t = inviteUrl();
      // 눌렀다는 표시를 버튼 글자로 1.5초 (12-12 사용자: 알림이 방 창 뒤에 깔려 반응이 없어 보였음)
      const say = txt => { b.textContent = txt; b.classList.add('done'); clearTimeout(b._t); b._t = setTimeout(() => { b.textContent = '초대 링크 복사'; b.classList.remove('done'); }, 1500); };
      (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => { say('복사했어요'); notice('초대 링크를 복사했어요', '친구에게 보내 주세요'); }, () => { const sel = getSelection(), rg = document.createRange(); rg.selectNodeContents(roomEl.querySelector('.lnk')); sel.removeAllRanges(); sel.addRange(rg); say('링크를 골라 뒀어요'); notice('링크를 골라 두었어요', 'Ctrl+C로 복사하세요'); });
    }
  });
  roomEl.querySelector('#roomIn').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); joinFromInput(); } if (e.key === 'Escape') { e.preventDefault(); closeRoom(); } e.stopPropagation(); });   // Esc: 입력칸에서도 창 닫기
  function joinFromInput() {
    const code = NM.normCode(roomEl.querySelector('#roomIn').value);
    if (!code) {   // 글자 수가 맞는데 방 코드에 안 쓰는 글자가 섞였으면 그것을 알려 줌 (12-12 사용자: 오류 문구가 한 가지뿐)
      const t = roomEl.querySelector('#roomIn').value.toUpperCase().replace(/[\s-]/g, ''), bad = [...new Set([...t].filter(c => !NM.ROOM_ALPHA.includes(c)))];
      room.err = !t ? `친구가 보낸 방 코드 ${NM.ROOM_LEN}글자를 넣어 주세요 (예: K7M2Q)`
        : t.length === NM.ROOM_LEN && bad.length && bad.every(c => /[A-Z0-9]/.test(c)) ? '방 코드에는 O, 0, I, 1, L이 없어요. 친구가 보낸 코드를 다시 확인해 주세요'
        : t.length === NM.ROOM_LEN && bad.length ? '방 코드는 영어 대문자와 숫자로만 되어 있어요. 다시 확인해 주세요'
        : `방 코드는 ${NM.ROOM_LEN}글자예요 (지금 ${t.length}글자, 예: K7M2Q). 다시 확인해 주세요`;
      renderRoom(); return;
    }
    startGuest(code);
  }
  if (connEl) connEl.addEventListener('click', () => { if (ctx.vsMode === 'on' && !ctx.WATCH && !COLLECT) { pairEl.classList.add('hidden'); if (roomEl.classList.contains('hidden')) openRoom(); else closeRoom(); } });

  // ---- 방 만들기 · 들어가기 · 나가기 ----
  function saveOnl() { if (ctx.ONL) SS.set('pbOnl', JSON.stringify({ role: ctx.ONL, code: room.code })); else SS.remove('pbOnl'); }
  function dropPeer(later = 0) {   // 지금 방 연결을 닫음 (later: 'bye'가 나갈 시간을 주고)
    clearTimeout(room.retryT); clearTimeout(room.joinTimer);
    const c = room.link, p = room.peer; room.link = null; room.linkOpen = false; room.peer = null; room.peerOpen = false;
    setTimeout(() => { if (c) { try { c.close(); } catch (e) {} } if (p) { try { p.destroy(); } catch (e) {} } }, later);
  }
  function resetRoomState() {
    Object.assign(room, { left: false, hostOv: false, everLinked: false, stale: false, rtts: [], rttMed: null, remPz: [], remPhone: false, remPhoneEver: false, remFresh: false, lostAt: 0, goneShown: false, hostPz: { on: false, w: [] }, err: '', note: '', rm: { me: false, ai: false }, lag: [], snaps: [], gT: null, lastN: -1, tries: 0, pzKey: '', lastRes: null, lastPh: null });
  }
  function startHost(code) {
    if (ctx.ONL) onlLeave(false);
    resetRoomState();
    ctx.ONL = 'host'; room.code = code || NM.makeCode(); saveOnl();
    applyVs(); newMatch(); renderRoom(); roomEl.classList.remove('hidden');
    openHostPeer(!!code);
  }
  function openHostPeer(resumed) {   // 방 코드 ID로 PeerJS를 엶 (실패하면 같은 코드로 다시, 코드가 겹치면 새 코드)
    dropPeer();
    const p = room.peer = new Peer(NM.roomPeerId(room.code), window.PB_PEER_OPT ? PB_PEER_OPT() : { debug: 1 });
    p.on('open', () => { if (room.peer !== p) return; room.peerOpen = true; room.note = room.err ? '' : '친구에게 방 코드나 초대 링크를 보내 주세요. 링크를 받은 친구가 열면 10초쯤 걸려요'; if (!/새 코드/.test(room.err)) room.err = ''; nlog(`온라인 방 ${room.code} 열림`); renderRoom(); });
    p.on('connection', c => {
      const md = c.metadata || {}, gid = NM.str(md.gid, 24);
      if (room.link && room.linkOpen && !room.stale && room.gid2 && gid !== room.gid2) {   // 이미 다른 친구가 있음
        c.on('open', () => { try { c.send({ t: 'full' }); } catch (e) {} setTimeout(() => { try { c.close(); } catch (e) {} }, 400); }); return;
      }
      if (room.link && room.link !== c) { const o = room.link; room.link = null; try { o.close(); } catch (e) {} }
      room.link = c; room.gid2 = gid;
      c.on('open', () => linkOpened(c));
      c.on('data', d => onLink(c, d));
      c.on('close', () => linkClosed(c));
      c.on('error', e => nlog('방 연결 오류: ' + (e && e.type || e)));
    });
    p.on('disconnected', () => { setTimeout(() => { try { if (room.peer === p && !p.destroyed && p.disconnected) p.reconnect(); } catch (e) {} }, 1500); });
    p.on('error', err => {
      if (room.peer !== p) return;
      const t = err && err.type; nlog('방 오류: ' + t);
      if (t === 'unavailable-id') {   // 코드가 이미 쓰이는 중: 새로 고침 직후면 서버가 옛 연결을 정리할 때까지 잠깐 기다렸다 같은 코드로, 아니면 새 코드
        if (room.peerOpen) { if (p.disconnected || p.destroyed) { room.peerOpen = false; room.retryT = setTimeout(() => { if (ctx.ONL === 'host' && room.peer === p) openHostPeer(true); }, 2500); } return; }   // 12-14: 다시 연결 중 코드가 아직 서버에 남아 있음 → 잠시 뒤 같은 코드로
        if (resumed && room.tries < 3) { room.tries++; room.note = `방 코드 ${room.code}를 다시 여는 중…`; renderRoom(); room.retryT = setTimeout(() => { if (ctx.ONL === 'host' && room.peer === p) openHostPeer(true); }, 2500); return; }
        const old = room.code; room.code = NM.makeCode(); saveOnl(); room.tries = 0;
        room.note = ''; room.err = `방 코드 ${old}는 이미 쓰이고 있어서 새 코드 ${room.code}로 바꿨어요`; renderRoom();
        openHostPeer(false); return;
      }
      if (['network', 'server-error', 'socket-error', 'socket-closed', 'browser-incompatible', 'ssl-unavailable'].includes(t)) {
        room.err = t === 'browser-incompatible' ? '이 브라우저는 온라인 대전(WebRTC)을 지원하지 않아요' : '연결 서버에 접속하지 못했어요. 인터넷이나 방화벽을 확인해 주세요 (다시 시도하는 중)';
        renderRoom();
        if (t !== 'browser-incompatible') room.retryT = setTimeout(() => { if (ctx.ONL === 'host' && room.peer === p && !room.peerOpen) openHostPeer(resumed); }, 4000);
      }
    });
  }
  // 12-14 사용자 "친구가 방을 만들면 내가 못 들어감": 아이패드, 아이폰 방장이 코드를 보내려고 다른 앱으로 가면 사파리가 연결 서버와의 연결을 끊음.
  //   돌아왔을 때 방이 닫혀 있으면 같은 코드로 다시 엶 (손님도 끊겼으면 다시 연결)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !ctx.ONL) return;
    const p = room.peer;
    if (ctx.ONL === 'host') {
      if (!p || p.destroyed) { room.peerOpen = false; openHostPeer(true); }
      else if (p.disconnected) { try { p.reconnect(); } catch (e) { room.peerOpen = false; openHostPeer(true); } }
    } else if (p && !p.destroyed && p.disconnected) { try { p.reconnect(); } catch (e) {} }
  });
  function startGuest(code) {
    if (ctx.ONL) onlLeave(false);
    resetRoomState();
    ctx.ONL = 'guest'; room.code = code; saveOnl();
    if (ctx.vsMode !== 'on') ctx.vsMode = 'on';   // 저장은 메뉴에서 고를 때만(setVs). 초대 링크(?join)로 들어온 것은 이 페이지에서만
    applyVs(); newMatch(); hideResult(); gsEl.classList.remove('on', 'wait', 'out', 'fl', 'gold', 'deu', 'gpt'); ctx.gsT = 0; ctx.gsWait = false; ctx.gsPend = false; ctx.gsSet = null; ctx.gsFlash = null;
    room.note = `방 ${code} 찾는 중…`; renderRoom(); roomEl.classList.remove('hidden');
    dropPeer();
    const p = room.peer = new Peer(window.PB_PEER_OPT ? PB_PEER_OPT() : { debug: 1 });
    p.on('open', () => { if (room.peer !== p) return; room.peerOpen = true; connectHost(); });
    p.on('disconnected', () => { setTimeout(() => { try { if (room.peer === p && !p.destroyed && p.disconnected) p.reconnect(); } catch (e) {} }, 1500); });
    p.on('error', err => {
      if (room.peer !== p) return;
      const t = err && err.type; nlog('방 오류: ' + t);
      if (t === 'peer-unavailable') {
        if (room.everLinked) { room.note = '방장 화면을 다시 찾는 중…'; renderRoom(); retryHost(3000); return; }
        room.note = ''; room.err = `${code} 방을 찾지 못했어요. 코드를 다시 확인하거나, 방을 만든 친구의 게임 화면이 켜져 있는지 확인해 주세요`;
        const e2 = room.err; onlLeave(false); room.err = e2; renderRoom(); return;
      }
      if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(t)) { room.err = '연결 서버에 접속하지 못했어요. 인터넷이나 방화벽을 확인해 주세요 (다시 시도하는 중)'; renderRoom(); retryHost(4000); }
      if (t === 'browser-incompatible') { room.err = '이 브라우저는 온라인 대전(WebRTC)을 지원하지 않아요'; renderRoom(); }
    });
  }
  function retryHost(ms) { clearTimeout(room.retryT); room.retryT = setTimeout(() => { if (ctx.ONL === 'guest' && room.peer && !room.linkOpen) { if (room.peerOpen && !room.peer.disconnected) connectHost(); else retryHost(ms); } }, ms); }
  function connectHost() {
    const p = room.peer; if (!p) return;
    const c = p.connect(NM.roomPeerId(room.code), { reliable: true, metadata: { gid: room.gid, v: 1 } });
    if (room.link && room.link !== c) { try { room.link.close(); } catch (e) {} }
    room.link = c;
    c.on('open', () => linkOpened(c));
    c.on('data', d => onLink(c, d));
    c.on('close', () => linkClosed(c));
    c.on('error', e => nlog('방 연결 오류: ' + (e && e.type || e)));
    clearTimeout(room.joinTimer);   // 열리지 않으면(방화벽·NAT 등) 다시 시도
    room.joinTimer = setTimeout(() => {
      if (room.link !== c || room.linkOpen) return;
      // 12-14 사용자 (카페 와이파이 태블릿 → 친구 방 실패): 왜 안 됐는지 이 기기 쪽 연결 후보를 보고 알려 줌
      //   바깥 주소(srflx)와 중계(relay) 후보가 모두 없음 = 이 인터넷이 바깥 길을 막음 → 다른 인터넷으로 / 있음 = 상대 쪽이 막혔을 가능성 (relay만 없으면 무료 중계 서버 문제일 수 있어 단정 안 함)
      const pc = c.peerConnection, why = room.everLinked ? Promise.resolve(null) : (pc && pc.getStats ? pc.getStats().then(st => {
        const ty = new Set(); st.forEach(r => { if (r.type === 'local-candidate' && r.candidateType) ty.add(r.candidateType); });
        return { ty: [...ty].sort().join(','), ice: pc.iceConnectionState };
      }).catch(() => null) : Promise.resolve(null));
      why.then(w => {
        try { c.close(); } catch (e) {}
        if (!room.everLinked) {
          if (w) nlog(`방 연결 실패: 후보 ${w.ty || '없음'}, ${w.ice}`);
          room.err = !w ? `${room.code} 방은 있는데 연결이 안 돼요. 다시 시도하는 중…`
            : !/srflx|relay/.test(w.ty) ? `${room.code} 방은 있는데 이 기기의 인터넷(카페, 회사, 학교 와이파이 등)이 연결을 막고 있어요. 휴대폰 데이터나 다른 와이파이로 바꿔 보거나, 이 기기에서 방을 만들어 보세요 (다시 시도하는 중)`
            : `${room.code} 방은 있는데 연결이 안 돼요. 방을 만든 친구 쪽 인터넷이 막혀 있을 수 있어요. 친구가 다른 인터넷으로 바꾸거나, 이 기기에서 방을 만들어 보세요 (다시 시도하는 중)`;
          renderRoom();
        }
        retryHost(1000);
      });
    }, room.everLinked ? 10000 : 25000);   // 12-14 사용자 "친구 방엔 '방은 있는데 연결이 안 돼요'": 중계 서버를 거치는 연결은 10초 넘게 걸릴 수 있어 처음엔 25초까지 기다림 (10초에 끊고 다시 하면 영영 안 이어졌음)
  }
  function onlLeave(say) {
    if (!ctx.ONL) return;
    sendL({ t: 'bye' });
    const was = ctx.ONL;
    dropPeer(150);   // 'bye'가 나간 뒤 닫음
    ctx.ONL = null; room.code = null; saveOnl(); resetRoomState(); setNetMsg([]);
    if (ctx.paused && was === 'guest') togglePause(false);
    applyVs(); newMatch(); syncOverlayPause();
    if (say) notice('방에서 나왔어요', '온라인 대전');
  }
  function linkOpened(c) {
    if (room.link !== c) return;
    clearTimeout(room.joinTimer);
    const first = !room.everLinked;
    room.linkOpen = true; room.everLinked = true; room.stale = false; room.lastRecv = performance.now(); room.err = ''; room.pzKey = ''; room.lastPh = null;
    nlog(first ? '친구 화면 연결됨' : '친구 화면 다시 연결됨');
    if (ctx.ONL === 'host') {
      room.note = '';
      if (first || room.left) { room.left = false; newMatch(); }   // 나간 친구 대신 새 친구: 0:0부터
      sendL({ t: 'hi', v: 1, code: room.code, df: ctx.diffKey });
      emitScore();
      // 다시 붙은 손님 화면: 지금 떠 있는 카드·결과를 다시 보냄
      if (resultShown() && room.lastRes) { emitUi('res', room.lastRes); sendL({ t: 'rm', me: room.rm.me, ai: room.rm.ai }); }
      else if (ctx.gsT > 0 || ctx.gsWait) { if (ctx.gsKind === 'set' && ctx.gsSetShown) emitUi('set', ctx.gsSetShown); else if (ctx.gsKind === 'flash') {} else { emitUi('gs', { a: ctx.gsAuto }); emitUi('rdy', { me: !!ctx.gsReady.me, ai: !!ctx.gsReady.ai }); if (ctx.gsWait) emitUi('wait'); } }
      showToast('친구 연결됨', null, '친구는 P2 라임', 1.8, { k: '온라인', who: 'ai', loc: true });
    } else {
      room.note = ''; room.snaps = []; room.gT = null;
      showToast('방장과 연결됨', null, '나는 P2 라임', 1.8, { k: '온라인', who: 'ai' });
    }
    onlPhone(); syncOverlayPause(); renderRoom();
  }
  function linkClosed(c) {
    if (room.link !== c) return;
    room.linkOpen = false; nlog('친구 화면 연결 끊김');
    if (ctx.ONL === 'guest' && room.everLinked) { retryHost(2000); }
    syncOverlayPause(); renderRoom();
  }
  function onlPhone() {
    const on = slotOpen('me');
    if (room.linkOpen && on !== room.lastPh) { room.lastPh = on; sendL({ t: 'ph', on, fresh: !slots.me.lastPid }); }   // fresh: 이 탭에서 아직 라켓이 한 번도 안 붙음(새로 연 탭)
    renderRoom(); maybeCloseRoom();
  }
  function onlHudLine() {
    return `온라인 ${ctx.ONL === 'host' ? '방장(P1)' : '손님(P2)'} · 방 ${room.code} · ${onlLinkOk() ? '연결됨' : '끊김'} · 왕복 ${room.rttMed == null ? '-' : Math.round(room.rttMed) + 'ms'}${ctx.ONL === 'host' ? ` · 손님 스윙 되돌림 ${Math.round(remLag() * 1000)}ms` : ` · 화면 버퍼 ${BUF * 1000}ms`}`;
  }

  // ---- 받은 메시지 ----
  function onLink(c, d) {
    if (room.link !== c || !d || typeof d !== 'object' || Array.isArray(d) || typeof d.t !== 'string') return;
    room.lastRecv = performance.now();
    if (room.stale) { room.stale = false; syncOverlayPause(); renderRoom(); }
    if (ctx.ONL === 'host') hostRecv(d); else if (ctx.ONL === 'guest') guestRecv(d);
  }
  function hostRecv(d) {
    switch (d.t) {
      case 'po': { const rtt = performance.now() - NM.num(d.a, 0, 1e12, 0); if (rtt >= 0 && rtt < 10000) { room.rtts.push(rtt); if (room.rtts.length > 20) room.rtts.shift(); room.rttMed = med(room.rtts); } break; }
      case 'sw': {
        const w = NM.cleanSwing(d);
        let ago = w.vg === null ? remLag() : ctx.gameT - w.vg;   // 손님 화면이 그 스윙 때 보여 주던 시각으로 되돌림
        ago = clamp(ago, 0, 0.8);
        if (w.vg !== null && sh.state !== 'over' && !ctx.paused) { room.lag.push(ago); if (room.lag.length > 15) room.lag.shift(); }
        const meta = w.kb ? { ...w.m, kb: true } : w.m;
        const result = onSwing(w.s, w.d, w.h, ago, meta, 'ai');
        ctx.lastSwing = { s: w.s, d: w.d, h: w.h, peak: typeof meta.peak === 'number' ? meta.peak : null, vz: meta.vz, yaw: meta.yaw, detect: meta.detect, ago: Math.round(ago * 1000), result, side: 'ai', kb: w.kb };
        sendL({ t: 'res', r: result, tech: result === 'hit' ? ctx.lastTech : null });
        break;
      }
      case 'rdy': if (ctx.gsWait && !ctx.paused) gsReadySwing('ai'); break;
      case 'pz': room.remPz = Array.isArray(d.w) ? d.w.filter(c => ['m', 'q', 'c', 'r'].includes(c)).slice(0, 4) : []; syncOverlayPause(); break;
      case 'ph': room.remPhone = NM.bool(d.on); room.remFresh = NM.bool(d.fresh); if (room.remPhone) room.remPhoneEver = true; renderRoom(); maybeCloseRoom(); syncOverlayPause(); break;
      case 'rm': rematchVote('ai'); break;
      case 'chat': if (ctx.chat) ctx.chat.fromPeer(d); break;
      case 'bye':   // 손님이 '방 나가기': 끊김이 아니라 나간 것 → 방 창(같은 코드로 다른 친구를 받을 수 있음)과 알림
        room.note = '친구가 방을 나갔어요. 다른 친구도 같은 코드로 들어올 수 있어요'; room.remPhone = false; room.left = true; room.remPhoneEver = false;
        { const c = room.link; room.link = null; room.linkOpen = false; try { c && c.close(); } catch (e) {} }
        nlog('친구가 방을 나감'); showToast('친구가 방을 나갔어요', '#ff9a5a', `방 코드 ${room.code}`, 3, { k: '온라인', loc: true });
        syncOverlayPause(); renderRoom(); if (!resultShown()) roomEl.classList.remove('hidden'); break;
    }
  }
  function guestRecv(d) {
    switch (d.t) {
      case 'pi': sendL({ t: 'po', a: NM.num(d.a, 0, 1e12, 0) }); break;
      case 'nq': room.rttMed = NM.numOrNull(d.r, 0, 60000); if (!roomEl.classList.contains('hidden')) renderRoom(); break;   // 방 창의 핑 줄도 갱신
      case 'ph': room.remPhone = NM.bool(d.on); renderRoom(); maybeCloseRoom(); break;
      case 'hi': { const df = NM.oneOf(d.df, DIFF_ORDER, null); if (df) ctx.diffKey = df; updateScoreEl(); break; }
      case 's': { const sn = viewSnap(NM.cleanSnap(d)); sn.rt = performance.now(); const S = room.snaps; if (S.length && sn.g < S[S.length - 1].g - 0.5) S.length = 0; if (!S.length || sn.g >= S[S.length - 1].g) S.push(sn); if (S.length > 90) S.splice(0, S.length - 90); if (sn.fa) { stam.me = sn.fa[0]; stam.ai = sn.fa[1]; } break; }
      case 'sc': {
        const c = NM.cleanScore(d, DIFF_ORDER);
        const wasNg = sh.newGame;
        score.me = c.s[0]; score.ai = c.s[1]; games.me = c.gm[0]; games.ai = c.gm[1]; ctx.server = c.sv; ctx.mstat.games = c.mg; ctx.mstat.rally = c.r; sh.newGame = c.ng;
        if (c.ng === 'match' && wasNg !== 'match' && ctx.matchCard) ctx.matchCard(games.me > games.ai ? 'me' : 'ai', score.me, score.ai);   // 12-14: 손님 화면에도 가운데 WIN/LOSE 카드 room.hostOv = c.ov; if (c.df) ctx.diffKey = c.df;
        updateScoreEl(); break;
      }
      case 'ui': guestUi(NM.str(d.f, 12), d.a); break;
      case 'pz': room.hostPz = { on: NM.bool(d.on), w: Array.isArray(d.w) ? d.w.filter(c => PZ_CODES.includes(c)).slice(0, 12) : [] }; syncOverlayPause(); break;
      case 'res': {   // 내 스윙 판정 → 내 폰에 (진동·소리)
        const r = NM.oneOf(d.r, ['hit', 'early', 'late', 'none', 'ignored', 'arm', 'restart', 'ready', 'wait', 'paused'], 'none');
        send({ t: 'result', r, tech: r === 'hit' && Object.hasOwn(TECH, d.tech) ? d.tech : null }, 'me');
        if (ctx.lastSwing) ctx.lastSwing.result = r;
        if (r === 'hit' && Object.hasOwn(TECH, d.tech)) { ctx.lastTech = d.tech; sndHit(d.tech, 'me'); }   // 내 타구음: 화면에서만이면 내 노트북에서 (아니면 내 폰이 냄)
        break;
      }
      case 'rm': room.rm = { me: NM.bool(d.me), ai: NM.bool(d.ai) }; room._rmk = ''; updRmHint(); break;
      case 'chat': if (ctx.chat) ctx.chat.fromPeer(d); break;
      case 'kmh': { const v = NM.kmhOf(d.v); if (v != null) send({ t: 'kmh', v }, 'me'); break; }   // 내 타구 속도 → 내 라켓
      case 'full': room.err = '이 방에는 이미 다른 친구가 들어와 있어요'; { const e2 = room.err; onlLeave(false); room.err = e2; } renderRoom(); roomEl.classList.remove('hidden'); break;
      case 'bye': {   // 방장이 방을 닫음: 어디서 끝났는지와 다음 할 일을 카드로 (이전: 방 창 아래 작은 글씨뿐)
        const ended = sh.state === 'over' || resultShown(), g = games.me + games.ai > 0 ? `게임 ${games.me}:${games.ai}, ` : '';
        const sub = ended ? '경기가 끝난 뒤 방이 닫혔어요.' : `${g}점수 ${score.me}:${score.ai}에서 끝났어요. 이 경기는 이어서 할 수 없어요.`;
        room.note = '방장이 방을 닫았어요'; { const n = room.note; onlLeave(false); room.note = n; } renderRoom();
        showGone('closed', sub); break;
      }
    }
  }
  function guestUi(f, a) {
    switch (f) {
      case 'toast': { const x = NM.cleanToast(a); if (x) { const w = { me: 'P1', ai: 'P2' }; x[0] = nameSwap(x[0], w, PNAME); x[2] = nameSwap(x[2], w, PNAME); showToast(...x); } break; }
      case 'set': { const r = NM.cleanSet(a); if (r) { showSetEnd(r); ctx.gsSet = null; } break; }
      case 'flash': { const x = NM.cleanFlash(a); if (x) { showFlash(x); ctx.gsFlash = null; } break; }
      case 'pt': { const x = NM.cleanPt(a); if (x) ctx.showPoint(x); break; }   // 득점 카드
      case 'srv': { const x = NM.cleanFlash(a); if (x && x.srv) ctx.showServe(x); break; }   // 다음 서브 띠
      case 'gs': ctx.gsAuto = !!(a && a.a); ctx.gsKind = 'x'; showGameStart(); ctx.gsPend = false; break;
      case 'rdy': ctx.gsReady = { me: !!(a && a.me), ai: !!(a && a.ai) }; updReady(); break;
      case 'wait': ctx.gsT = 0; ctx.gsWait = true; gsEl.classList.add('wait'); break;
      case 'go': ctx.gsWait = true; gsGo(); break;
      case 'gshide': ctx.gsT = 0; ctx.gsWait = false; clearTimeout(gsEl._t); gsEl.classList.remove('on', 'wait', 'out', 'fl', 'gold', 'deu', 'gpt'); break;
      case 'res': {
        const r = NM.cleanResult(a, Object.keys(TECH)); if (!r) break;
        room.rm = { me: false, ai: false }; room._rmk = '';
        showResult({ ...r, names: { ...PNAME }, mp2: true, onl: true, up: '대전으로', techNames: Object.fromEntries(Object.entries(TECH).map(([k, v]) => [k, v.name])), diff: { cur: ctx.diffKey, list: DIFF_ORDER.map(k => [k, DIFF[k].name]) } }, () => guestRematch(), () => guestOnly(), () => homeExit('duel'));
        break;
      }
      case 'hres': hideResult(); room.hostOv = false; if (sh.state === 'over') sh.state = 'dead'; updateScoreEl(); break;   // 다시 하기: 점수판 머리글('경기 종료' → GAME 1 / 3)을 바로 다시 그림
      case 'cheer': if (ctx.arena) ctx.arena.cheer(NM.num(a, 0, 1, 0.5)); break;
      case 'nt': if (Array.isArray(a)) notice(NM.str(a[0], 40), NM.str(a[1], 60) ? '방장이 바꿈: ' + NM.str(a[1], 60) : '방장이 바꿈', NM.num(a[2], 0.5, 5, 1.5)); break;   // 12-14: 방장이 바꾼 설정 알림
      case 'clap': if (a && ctx.crowdPoint) ctx.crowdPoint(a.w === ctx.MYSIDE(), a.b === true); break;   // 12-14: 손님 화면에도 박수 (내가 딴 점수면 크게)
      case 'hit': if (Array.isArray(a) && a[0] === 'me' && Object.hasOwn(TECH, a[1])) sndHit(a[1]); break;   // 친구(P1) 타구음: 소리 나는 곳에 따라 내 노트북이나 내 라켓에서
    }
  }
  function guestSwing(w) { if (onlLinkOk()) sendL({ t: 'sw', s: w.s, d: w.d, h: w.h, vg: +w.vg.toFixed(3), kb: !!w.kb, m: NM.cleanMeta(w.m) }); }

  // ---- 방장: 장면 보내기 · 핑 ----
  const r3 = v => Math.round(v * 1000) / 1000;
  function poseOf(o) {
    return { x: r3(o.x), z: r3(o.z), tx: r3(o.tx ?? o.x), tz: r3(o.tz ?? o.z), w: o.walkBack ? 1 : 0, c: o.contactAt == null ? null : r3(o.contactAt), k: o.hitKind || null,
      h: o.hitPt ? [r3(o.hitPt.x), r3(o.hitPt.y), r3(o.hitPt.z)] : null, d: o.dive ? [r3(o.dive.t0), r3(o.dive.sx), r3(o.dive.sz), r3(o.dive.dx), r3(o.dive.dz), r3(o.dive.dist)] : null, l: o.leap ? r3(o.leap.at) : null };
  }
  function hostSnap() {
    const run = !ctx.paused && !(ctx.gsT > 0 || ctx.gsWait);   // 방장 경기 시각이 흐르는 중
    return { t: 's', g: r3(ctx.gameT), n: room.hitN, st: sh.state, run, pz: ctx.paused, sh: [r3(sh.x), r3(sh.y), r3(sh.z), r3(sh.vx), r3(sh.vy), r3(sh.vz)], id: sh.idealT == null ? null : r3(sh.idealT), le: sh.lateEnd == null ? null : r3(sh.lateEnd), ou: sh.ouT == null ? null : r3(Math.max(sh.ouT, ctx.gameT - 5)), rd: sh.ready ? 1 : 0, ls: sh.landSide, ss: ctx.serveSign, me: poseOf(me), ai: poseOf(ai), fa: [r3(stam.me), r3(stam.ai)] };   // fa: 체력 [방장, 손님]
  }
  function onlTick(dt) {
    if (!ctx.ONL) return;
    const now = performance.now();
    if (room.linkOpen && !room.stale && now - room.lastRecv > 3000) { room.stale = true; nlog('친구 화면 응답 없음'); syncOverlayPause(); renderRoom(); }   // 3초 동안 아무것도 안 오면 끊긴 것으로 보고 멈춤
    if (ctx.ONL === 'guest' && room.everLinked) {   // 손님: 방장이 25초 넘게 안 보이면 나갔을 수 있다고 묻기
      if (onlLinkOk()) { room.lostAt = 0; room.goneShown = false; if (goneKind === 'wait') hideGone(); }
      else if (!room.lostAt) room.lostAt = now;
      else if (!room.goneShown && now - room.lostAt > HOST_GONE_MS) { room.goneShown = true; nlog('방장 화면이 오래 안 보임'); showGone('wait', `${Math.round((now - room.lostAt) / 1000)}초 넘게 방장 화면과 연결이 안 돼요. 방장이 게임 화면을 닫았을 수 있어요.`); }
    }
    if (ctx.ONL !== 'host' || !room.linkOpen) return;
    if (now - room.pingT > 500) { room.pingT = now; sendL({ t: 'pi', a: Math.round(now * 10) / 10 }); }
    if (now - room.nqT > 1000) { room.nqT = now; if (room.rttMed != null) sendL({ t: 'nq', r: Math.round(room.rttMed) }); renderRoom(); }
    const iv = ctx.paused || ctx.gsT > 0 || ctx.gsWait || sh.state === 'over' ? 200 : 33;   // 경기 중 초당 30장, 멈춤·카드 중 5장
    if (now - room.sendT >= iv - 2) { room.sendT = now; sendL(hostSnap()); }
  }

  // ---- 손님: 받은 장면을 이어 그림 ----
  // 손님 화면은 장면을 코트 가운데로 180° 돌리고(x → 13.4−x, z → −z) 두 선수를 바꿔 넣음: 내 라임 선수가 앞쪽('me' 자리)에 와서
  //   카메라 4가지(1인칭 포함)·경기장 모습·타이밍 고리가 방장 화면과 똑같이 동작. 점수·이름(P1·P2)은 그대로
  const SWAP_ST = { toMe: 'toAI', toAI: 'toMe', serveMe: 'serveAI', serveAI: 'serveMe' };
  function viewSnap(sn) {
    const m = p => ({ ...p, x: COURT - p.x, z: -p.z, tx: COURT - p.tx, tz: -p.tz, h: p.h ? { x: COURT - p.h.x, y: p.h.y, z: -p.h.z } : null, d: p.d ? { ...p.d, sx: COURT - p.d.sx, sz: -p.d.sz, dx: -p.d.dx, dz: -p.d.dz } : null });
    const S = sn.sh;
    return { ...sn, st: SWAP_ST[sn.st] || sn.st, ls: other(sn.ls), ss: -sn.ss, sh: { x: COURT - S.x, y: S.y, z: -S.z, vx: -S.vx, vy: S.vy, vz: -S.vz }, me: m(sn.ai), ai: m(sn.me), fa: sn.fa ? [sn.fa[1], sn.fa[0]] : null };
  }
  function setPt(o, h) { if (!h) { o.hitPt = null; return; } if (!o.hitPt || o.hitPt.x !== h.x || o.hitPt.y !== h.y || o.hitPt.z !== h.z) o.hitPt = h; }   // 같은 타점이면 같은 객체(스윙 종류를 한 번만 정함)
  function applyPose(o, pa, pb, f, dt) {
    const px = o.x, pz = o.z;
    o.x = pb ? pa.x + (pb.x - pa.x) * f : pa.x; o.z = pb ? pa.z + (pb.z - pa.z) * f : pa.z;
    if (dt > 0) { const k = 1 - Math.exp(-dt * 12); o.vx = (o.vx || 0) + ((o.x - px) / dt - (o.vx || 0)) * k; o.vz = (o.vz || 0) + ((o.z - pz) / dt - (o.vz || 0)) * k; }
    o.tx = pa.tx; o.tz = pa.tz; o.walkBack = pa.w; o.contactAt = pa.c; o.hitKind = pa.k; setPt(o, pa.h);
    if (pa.d) { if (!o.dive || o.dive.t0 !== pa.d.t0) o.dive = { ...pa.d }; } else o.dive = null;
    o.leap = pa.l == null ? null : { at: pa.l };
  }
  function applySnaps(dt) {
    const S = room.snaps; if (!S.length) return;
    const nw = S[S.length - 1], el = (performance.now() - nw.rt) / 1000;
    const target = nw.run ? nw.g + Math.min(el, 0.25) - BUF : nw.g;
    if (room.gT === null || Math.abs(target - room.gT) > 0.6) room.gT = target;
    else if (nw.run) room.gT += dt * (1 + clamp((target - room.gT) * 2, -0.5, 0.5));   // 늦거나 빠르면 ±50% 안에서 천천히 맞춤
    else room.gT += (target - room.gT) * Math.min(1, dt * 6);
    room.gT = Math.min(room.gT, nw.g);
    const t = room.gT;
    let i = S.length - 1; while (i > 0 && S[i].g > t) i--;
    if (i > 3) { S.splice(0, i - 3); i = 3; }
    const a = S[i], b = S[i + 1] && S[i + 1].g > a.g ? S[i + 1] : null, f = b ? clamp((t - a.g) / (b.g - a.g), 0, 1) : 0;
    ctx.gameT = t;
    // 셔틀: 두 장 사이를 이음. 그 사이에 누가 쳤으면(n이 다름) 가까운 쪽 장면에서 속도로 앞뒤로
    const A = a.sh, B = b ? b.sh : null;
    let src = a, x, y, z, vx = A.vx, vy = A.vy, vz = A.vz;
    if (B && b.n === a.n && b.st === a.st) { x = A.x + (B.x - A.x) * f; y = A.y + (B.y - A.y) * f; z = A.z + (B.z - A.z) * f; vx = A.vx + (B.vx - A.vx) * f; vy = A.vy + (B.vy - A.vy) * f; vz = A.vz + (B.vz - A.vz) * f; }
    else if (B && f >= 0.5) { const e = t - b.g; src = b; x = B.x + B.vx * e; y = B.y + B.vy * e - 0.5 * G * e * e; z = B.z + B.vz * e; vx = B.vx; vy = B.vy; vz = B.vz; }
    else { const fly = a.st === 'toMe' || a.st === 'toAI', e = fly ? Math.min(t - a.g, B ? 1 : 0.15) : 0; x = A.x + A.vx * e; y = A.y + A.vy * e - (fly ? 0.5 * G * e * e : 0); z = A.z + A.vz * e; }
    Object.assign(sh, { x, y: Math.max(y, 0), z, vx, vy, vz, state: src.st, idealT: src.id, lateEnd: src.le, ouT: src.ou, ready: !!src.rd, landSide: src.ls, frozen: false });
    ctx.serveSign = src.ss;
    if (src.n !== room.lastN) { sh.trail = []; room.lastN = src.n; }   // 새 타구: 꼬리 새로
    if (sh.state === 'toMe' || sh.state === 'toAI' || sh.state === 'landing') { sh.trail.push({ x: sh.x, y: sh.y, z: sh.z }); if (sh.trail.length > 40) sh.trail.shift(); }
    else if (sh.state !== 'dead') sh.trail = [];
    applyPose(me, src.me, src === a && b ? b.me : null, src === a ? f : 0, dt);
    applyPose(ai, src.ai, src === a && b ? b.ai : null, src === a ? f : 0, dt);
  }
  function guestFrame(dt) {
    tickToast(dt);
    if (ctx.gsT > 0 && (ctx.gsT -= dt) <= 0) { ctx.gsWait = true; if (ctx.gsKind !== 'flash') gsEl.classList.add('wait'); }
    onlTick(dt);
    applySnaps(dt);
    if (window.PBSqueak && !ctx.paused && room.snaps.length) PBSqueak.tick(dt, ctx.gameT, me, ai, sh, ctx.sndCtx);
    updServeHint();
    render(dt);
  }

  // ---- 시작: ?join=코드 링크, 새로 고침이면 같은 방으로 ----
  function onlBoot() {
    if (COLLECT || RECORD || ctx.WATCH) return;
    const q = new URLSearchParams(location.search).get('join');
    if (q !== null) {
      const code = NM.normCode(q);
      if (ctx.vsMode !== 'on') { ctx.vsMode = 'on'; applyVs(); }   // 초대 링크: 저장하지 않음 (QA: 한 번 열면 다음에 일반 주소에서도 온라인 방 창이 먼저 떴음)
      pairEl.classList.add('hidden');
      if (code) startGuest(code); else { room.err = '초대 링크의 방 코드가 이상해요. 코드를 직접 입력해 주세요'; openRoom(); }
      return;
    }
    if (ctx.vsMode !== 'on' || (ctx.home && ctx.home.on())) return;
    pairEl.classList.add('hidden');
    let sv = null; try { sv = JSON.parse(SS.get('pbOnl') || 'null'); } catch (e) {}
    const code = sv && NM.normCode(sv.code);
    if (sv && code && sv.role === 'host') startHost(code);
    else if (sv && code && sv.role === 'guest') startGuest(code);
    else openRoom();
  }
  function updNetChip() {   // 핑 표시 (편도 150ms 넘으면 경고)
    const r = room.rttMed, on = !!ctx.ONL && onlLinkOk() && r != null;
    netChipEl.classList.toggle('on', on);
    if (!on) return;
    const warn = r / 2 > 150, t = `핑 ${Math.round(r)}ms${warn ? ', 늦어서 타이밍이 어긋날 수 있어요' : ''}`;
    netChipEl.classList.toggle('warn', warn);
    if (netChipEl.textContent !== t) netChipEl.textContent = t;
  }

  return {
    localHold, onlLinkOk, hostRemoteHold, hostPzSend, guestHold, extraLag, remLag, onlHit, guestOnly, rematchVote, updRmHint, onlRematchKey, openRoom, closeRoom,
    startHost, startGuest, onlLeave, onlPhone, onlHudLine, guestSwing, hostSnap, onlTick, guestFrame, onlBoot, updNetChip
  };
}
