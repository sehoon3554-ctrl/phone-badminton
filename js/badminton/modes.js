// 게임 모드와 곁들이 기능 연결 (js/game3d.js에서 나눔): 글자 채팅, 공 가림(occlude), 라켓 시험(drill), 튜토리얼, 라켓 먼저(rkNeed),
//   스토리 모드(career, story), 라켓 설정(rset), 다음 서브 띠, 체력 막대, AI 반응. 각 기능 모듈을 만들고 game3d.js의 상태와 함수에 이어 줌
// makeModes(ctx): ctx는 game3d.js의 상태와 함수. 바뀌는 값은 ctx.이름(getter/setter)으로 그때그때 읽고 씀

import * as THREE from 'three';
import { COURT, HALF_W, NET_X, ME_HOME, MOVE_ME, clamp } from './config.js?v=20261212g5d';
import { solveShot, planIntercept } from './physics.js?v=20261213t1';
import { aimLabel, aimTarget } from './shots.js?v=20261214t34';
import { hideResult, resultShown } from './result.js?v=20261214t34';
import * as NM from './netmsg.js?v=20261214t34';
import { makeChat } from './chat.js?v=20261214t34';
import { makeDrill } from './drill.js?v=20261214t34';
import { makeRset } from './rset.js?v=20261214t34';
import { makeCareer, CAREER_N, persona, portrait, silhouette } from './career.js?v=20261214t34';
import { makeStory } from './story.js?v=20261214t33';
import { STORY_INTRO, STORY } from './story-lines.js?v=20261214t33';
import { makeTutorial } from './tutorial.js?v=20261215t38';
import { makeAiReact } from './aireact.js?v=20261213t2';
import { makeOcclude } from './occlude.js?v=20261219c2';

export function makeModes(ctx) {
  const {
    LS, setSpeed, COLLECT, RECORD, car, CAR, LOC2, MYSIDE, room, roomEl, emitUi, other, OU_Y, goTo, sh, me, ai, matchFmt, score, games, newStats, GS_OFF,
    gameStart, gsEl, escH, PNAME, stmUi, stmCls, updateScoreEl, launch, stam, lab, drillOn, fatOn, readMem, sndAt, sndHit, setSndAt, aimCenter, glogPush,
    saveJson, applyVs, newMatch, setVs, renderer, scene, camera, aiAth, shMesh, ring, CAM_MODES, CAM_2P, camEff, setCam, pairEl, hud, slots, slotOpen,
    bothOpen, renderPair, send, resetScore, resetCancel, setDiff, toggleHud, toggleRoom, lv, applyLv, helpPanel, toggleHelp, syncOverlayPause, needEl,
    MODALS, syncModal, updServeHint, sendL, quality, setQualMode
  } = ctx;
  // ---- 온라인 대전 글자 채팅 (js/badminton/chat.js) ----
  var chat = null;
  if (!COLLECT && !RECORD) chat = makeChat({
    THREE, camera,
    // 온라인: 잠깐 응답이 늦는 것(stale)으로는 닫지 않음. 연결이 닫히면 숨김. AI 대전·한 화면 2인도 같은 글 채팅 (12-12 사용자)
    mode: () => ctx.ONL ? (ctx.MP2 && room.linkOpen ? 'onl' : null) : ctx.WATCH || COLLECT || ctx.vsMode === 'on' ? null : ctx.MP2 ? '2p' : 'ai',
    mySide: MYSIDE,
    name: sd => PNAME[sd],
    onSay: (who, c) => { if (who === 'mine' && aiReact && chat && chat.mode === 'ai') aiReact.reply(c); },   // AI가 가끔 답함
    head: who => { const ob = who === 'mine' ? me : ai; return { x: ob.x, y: 2.02, z: ob.z }; },   // 이 화면에서 내 선수 = me(앞쪽), 상대 = ai
    shuttle: () => (sh.state === 'toMe' || sh.state === 'toAI' || sh.state === 'landing' ? sh : null),
    canKey: () => !ctx.gsWait && !resultShown() && sh.state !== 'over' && !ctx.modalCur && !ctx.swapPend,
    modalOpen: () => !!ctx.modalCur,
    phoneConn: sd => slots[sd].conn,
    sendPeer: sendL,
    sendPhone: m => send(m, 'me'),
    menuEl: helpPanel,
  });
  window.__pb.chat = chat;
  // ---- 공이 화면 위 카드(튜토리얼, 라켓 시험, 자막, 채팅, 점수판)에 가리지 않게: 겹친 카드만 흐리게 (js/badminton/occlude.js) ----
  if (!COLLECT && !RECORD) window.__pb.occ = makeOcclude({ THREE, camera, shuttle: () => (shMesh.visible && sh.state !== 'dead' && sh.state !== 'over' ? shMesh.position : null), ringR: () => (ring.visible ? ring.scale.x : 0) });
  // ---- 라켓 시험 (js/badminton/drill.js): 메뉴 '라켓 시험'. 1인 플레이 + 라켓 연결일 때만. 판정, 물리, AI는 그대로 쓰고 재기만 함 ----
  var drill = null;
  const drillModeOk = () => !COLLECT && !RECORD && !ctx.WATCH && !ctx.ONL && !ctx.MP2 && ctx.vsMode === '1p' && !car.on;   // 메뉴 '연습'에서만
  var drillG = null;
  if (!COLLECT && !RECORD) drill = makeDrill(drillG = { clap: () => ctx.crowdPoint && ctx.crowdPoint(true, false),
    sh, me, ai, get t() { return ctx.gameT; }, ME_HOME, OU_Y, solveShot, aimLabel, aimCenter,
    dry: (shot, who) => planIntercept(shot, 'me', who, MOVE_ME, 0),   // planHuman과 같은 첫 계획(홈에서 출발): 원 색을 미리 알려고
    launch: s => launch(s, 'ai'), snd: k => sndHit(k), goTo: (o, x, z) => goTo(o, x, z),
    send: m => send(m, 'me'), lefty: () => LS.get('pbHand') === 'left',
    modeOk: drillModeOk,
    why: () => !drillModeOk() ? '연습에서 할 수 있어요' : '',   // 라켓이 없으면 누를 때 QR 창 (need)
    need: f => rkNeed(f),
    prep: () => {   // GAME START, 세트 카드, 결과 화면을 거둠
      hideResult(); ctx.gsPend = false; ctx.gsT = 0; ctx.gsWait = false; ctx.gsSet = null; ctx.gsSetShown = null; ctx.gsFlash = null; sh.newGame = false;
      clearTimeout(gsEl._t); gsEl.classList.remove('on', 'wait', 'out', 'fl', 'gold', 'deu', 'gpt');
    },
    finish: () => { newMatch(); if (ctx.labHome && ctx.home && !car.on) ctx.home.open('prac'); ctx.labHome = false; },   // 끝내기: 보통 1인 경기 0 : 0부터. 홈 연습 화면에서 시작했으면 그 화면으로
    closeMenu: () => toggleHelp(false),
    log: e => glogPush(e), saveJson,
    env: () => ({ diff: ctx.diffKey, spd: ctx.SPD, hand: LS.get('pbHand') === 'left' ? 'left' : 'right', cam: ctx.camMode }),
  });
  window.__pb.drill = drill;
  // ---- 튜토리얼 (js/badminton/tutorial.js): 라켓 시험과 같은 G에 서브 자리만 더함. 메뉴 '튜토리얼', 끝나거나 건너뛰면 cb ----
  // 튜토리얼은 스토리 모드에서도 (처음 한 번 필수): 라켓 시험과 달리 car.on을 따지지 않음. 시작하면 고른 상대를 비움
  const tutMode = () => !(COLLECT || RECORD || ctx.WATCH || ctx.ONL || ctx.MP2 || ctx.vsMode !== '1p');
  const tutWhy = () => !tutMode() ? '1인 경기에서 할 수 있어요' : !slotOpen('me') ? '라켓을 연결하면 할 수 있어요' : '';
  var tut = drill && makeTutorial({ __proto__: drillG, NET_X, get srvSign() { return ctx.serveSign; }, why: tutWhy, modeOk: tutMode, doneLabel: () => (ctx.labHome && !car.on ? '연습으로' : null) });   // 끝 화면 버튼: 홈 연습 화면에서 시작했으면 그리로
  window.__pb.tut = tut; window.__pb.startTutorial = cb => (tut ? tut.start(cb, cb) : false);
  // ---- 라켓 먼저 (12-19 사용자: 라켓 없이 QR 창을 닫았더니 스토리 모드가 대사, 경기로 넘어가 갇힘) ----
  //   대사, 경기, 튜토리얼, 라켓 시험을 시작하는 길은 rkNeed(할 일)를 거침: 라켓이 없으면 QR 창을 띄우고 true, 연결되면 그 일을 이어서 함
  //   경기 중 라켓이 없으면 멈춘 채로 둠 (localHold 'q'). QR 창은 닫아도 되지만 경기를 이어 가려 하면(메뉴 닫기, 새 경기, 경기장 누르기) 다시 띄움
  //   한 화면 2인은 라켓 두 개, 온라인은 이 화면의 내 라켓. 수집, 기록, 관전은 따지지 않음
  function rkMiss() { return !(COLLECT || RECORD || ctx.WATCH) && (LOC2() ? !bothOpen() : !slotOpen('me')); }
  let rkThen = null;   // 라켓이 연결되면 이어서 할 일 (QR 창을 라켓 없이 닫으면 버림)
  function rkShow() { ctx.pairKey = ''; renderPair(); pairEl.classList.remove('hidden'); }
  function rkNeed(fn) { if (!rkMiss()) return false; rkThen = fn; rkShow(); return true; }
  // 경기 화면인지: 사다리, 이름, 대사, 결과, 메뉴, 방 창, 폰 안내가 없음
  function rkCtx() { return ctx.uiReady && !(ctx.home && ctx.home.on()) && !resultShown() && sh.state !== 'over' && !(careerUi && (careerUi.ladderOn() || careerUi.nameOn())) && !(story && story.on()) && roomEl.classList.contains('hidden') && helpPanel.classList.contains('hidden') && (!needEl || needEl.classList.contains('hidden')); }
  function rkNudge() { if (ctx.uiReady && rkMiss() && rkCtx() && pairEl.classList.contains('hidden')) rkShow(); }
  { let k0 = null;
    setInterval(() => { const k = rkMiss(); if (k === k0) return; k0 = k; syncOverlayPause(); updServeHint(); if (!k && rkThen) { const f = rkThen; rkThen = null; f(); } }, 250);
    new MutationObserver(() => { if (pairEl.classList.contains('hidden') && rkMiss()) rkThen = null; }).observe(pairEl, { attributes: true, attributeFilter: ['class'] });
    addEventListener('pointerdown', e => { if (e.target === renderer.domElement && helpPanel.classList.contains('hidden')) setTimeout(rkNudge); }, true); }
  // ---- 스토리 모드 (js/badminton/career.js): 사다리 화면, 경기 전 상대 소개, 결과 → 다음 상대. 1인 모드에서만 (2인, 온라인, 관전, 수집, 라켓 시험엔 없음) ----
  var careerUi = null, story = null;   // story: 대사 창 (js/badminton/story.js)
  function carLook() { if (aiAth.setLook) aiAth.setLook(CAR() ? car.p.look : null); }   // 상대 모습 (athlete.js setLook, null = 기본 라임 선수)
  function carMsg() { return CAR() ? { t: 'opp', on: true, n: car.p.n, of: CAREER_N, name: car.p.name } : { t: 'opp', on: false }; }
  function carSend() { if (slotOpen('me')) send(carMsg(), 'me'); }
  const modalOver = () => !pairEl.classList.contains('hidden') || (helpPanel && !helpPanel.classList.contains('hidden'));
  // 대사 한 장면 (k: pre / again / win / lose) → done
  function carLines(p, k, done) {
    const L = STORY[p.n - 1] && STORY[p.n - 1][k];
    if (!story || !L) { done(); return; }
    const first = k === 'pre' && careerUi && !careerUi.met(p.n);   // 처음 만남: 실루엣으로 시작해 얼굴 공개 (12-13 사용자)
    story.play(L, { name: p.name, img: portrait(p.n), sub: p.rank, sil: first ? silhouette(p.n) : null }, careerUi.myName(), done);
  }
  function carPick(p) {   // 상대를 고름 → 0 : 0 새 경기를 준비하고 경기 전 대사(처음 pre / 진 적 있으면 again) → GAME START
    if (!p) return;
    if (drill && drill.on) return;
    if (careerUi && rkNeed(() => careerUi.pick(p))) { hideResult(); careerUi.showLadder(); return; }   // 라켓 없음: 사다리 위 QR 창, 연결되면 이 상대 (결과 화면 다음 상대, 다시 도전도)
    car.on = true; car.p = p; ctx.diffKey = p.diff; readMem.clear(); stam.me = stam.ai = 1;
    carLook(); applyVs(); carSend();
    ctx.resMain = null; matchFmt(); hideResult(); ctx.resArm = -1; ctx.gsSet = null; ctx.gsFlash = null;
    score.me = score.ai = 0; games.me = games.ai = 0; ctx.mstat = newStats(); sh.newGame = false; ctx.server = 'me'; sh.state = 'dead'; sh.timer = 0.3;
    updateScoreEl();
    carLines(p, careerUi && careerUi.lostTo(p.n) ? 'again' : 'pre', () => { if (CAR() && car.p === p) gameStart(); });
  }
  // 장면 그림 주소 (assets/img/story). s10~s14는 내 캐릭터 그림이 들어가서 캐릭터마다 따로 (sNN_m1 … sNN_f3)
  function storyCg(id) {
    if (!/^s\d\d$/.test(String(id))) return null;
    const ch = careerUi && careerUi.prog && careerUi.prog.ch, c = /^[mf][1-3]$/.test(ch) ? ch : 'm1';
    return `assets/img/story/${/^s1[0-4]$/.test(id) ? id + '_' + c : id}.webp?v=20261214t33`;
  }
  if (!COLLECT && !RECORD) {
    story = makeStory({ send: m => { if (slotOpen('me')) send(m, 'me'); }, now: () => performance.now() / 1000, meImg: () => careerUi && careerUi.meImg(), onName: () => updateScoreEl(), cg: storyCg });
    careerUi = makeCareer({ LS, onPick: carPick, onFree: () => { if (ctx.home) ctx.home.open('main'); else setVs('1p'); }, clean: v => NM.chatText(v) || '',
      onName: () => applyVs(), need: f => rkNeed(f), now: () => performance.now() / 1000,
      playIntro: done => story.play(STORY_INTRO, { name: '' }, careerUi.myName(), done),
      startTutorial: (done, skip) => { const f = window.__pb && window.__pb.startTutorial; if (typeof f !== 'function') return false; if (rkNeed(() => careerUi.act('tut'))) { careerUi.showLadder(); return true; } car.p = null; carLook(); carSend(); return !!f(done, skip); } });   // 튜토리얼(js/badminton/tutorial.js)이 붙으면 __pb.startTutorial
  }
  if (careerUi) for (const el of [careerUi.ladderEl, careerUi.nameEl, story.el]) { new MutationObserver(syncOverlayPause).observe(el, { attributes: true, attributeFilter: ['class'] }); { const hi = MODALS.findIndex(m => m.el === helpPanel); MODALS.splice(hi < 0 ? MODALS.length : hi + 1, 0, {   // 12-14 사용자: 메뉴보다 아래 (전엔 메뉴 앞에 들어가 스토리 중 메뉴 버튼이 안 눌리고 대사가 넘어감)
     el, dock: true, first: () => el.querySelector('input, .btn.pri, .cd:not([disabled]), .sk') }); } new MutationObserver(syncModal).observe(el, { attributes: true, attributeFilter: ['class'] }); }
  if (CAR()) carLook();   // 측정용 ?watch&car=번호
  window.__pb.career = { get car() { return car; }, ui: careerUi, persona, story };
  // 메뉴 '연습'의 튜토리얼 (js/badminton/tutorial.js가 붙으면 __pb.startTutorial). 마치거나 건너뛰면 스토리 모드 1번이 열림
  { const b = document.getElementById('tutGo');
    const tutOk = () => typeof (window.__pb && window.__pb.startTutorial) === 'function' && tutMode();   // 라켓이 없으면 누를 때 QR 창
    const upd = () => { if (!b) return; b.disabled = !tutOk(); const sm = b.querySelector('small'), t = typeof (window.__pb && window.__pb.startTutorial) !== 'function' ? '준비 중이에요' : tutOk() ? '라켓 휘두르는 법을 짧게 익혀요' : '연습에서 할 수 있어요'; if (sm && sm.textContent !== t) sm.textContent = t; };
    const go = () => { if (!tutOk()) return; ctx.carHid = null; toggleHelp(false); careerUi.hideAll(); const d = () => careerUi.tutMark(); car.p = null; carLook(); carSend(); window.__pb.startTutorial(d, d); };
    if (b && careerUi) { upd(); setInterval(upd, 500); b.addEventListener('click', () => { if (!tutOk()) return; if (rkMiss()) { toggleHelp(false); rkNeed(go); return; } go(); }); } }
  // 라켓 시험: 노려야 할 곳을 상대 코트 바닥에 빨간 원으로 (12-12 사용자). 카드의 기술, 세기, 방향을 실제 판정(aimTarget)과 같은 식으로 계산
  const drillTgt = new THREE.Group();
  {
    // 멀리(상대 코트)라도 잘 보이게: 큰 고리 + 옅은 원판 + 위로 솟는 빛기둥, 선수에 가려도 보이게 depthTest 끔
    const m = new THREE.MeshBasicMaterial({ color: '#ff2d3d', transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false, depthTest: false });
    const mf = new THREE.MeshBasicMaterial({ color: '#ff2d3d', transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false, depthTest: false });
    const mb = new THREE.MeshBasicMaterial({ color: '#ff4d5a', transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false });
    const r1 = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.82, 56), m); r1.rotation.x = -Math.PI / 2; drillTgt.add(r1);
    const r0 = new THREE.Mesh(new THREE.CircleGeometry(0.62, 48), mf); r0.rotation.x = -Math.PI / 2; drillTgt.add(r0);
    const r2 = new THREE.Mesh(new THREE.CircleGeometry(0.16, 24), m); r2.rotation.x = -Math.PI / 2; drillTgt.add(r2);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 2.4, 40, 1, true), mb); beam.position.y = 1.2; drillTgt.add(beam);
    drillTgt.renderOrder = 5; drillTgt.children.forEach(c => { c.renderOrder = 5; });
    drillTgt.position.y = 0.02; drillTgt.visible = false; scene.add(drillTgt);
  }
  const DRILL_AIM = { cross: 1, center: 0, straight: -1 };
  function updDrillTgt() {
    const D = lab(), c = D && (D.phase === 'card' || D.phase === 'play') ? D.cur : null, w = c && c.want;
    if (!w || c.void || !c.feed) { drillTgt.visible = false; return; }
    const fromZ = c.feed.to ? c.feed.to.z : 0;
    const t = aimTarget(w.tech, w.pw, DRILL_AIM[w.dir] ?? 0, fromZ, w.side === 'back', LS.get('pbHand') === 'left');
    drillTgt.position.x = clamp(t.x, NET_X + 0.5, COURT - 0.45); drillTgt.position.z = clamp(t.z, -2.59 + 0.3, 2.59 - 0.3);   // 단식 안쪽 선 안
    const k = 1 + 0.06 * Math.sin(ctx.gameT * 6); drillTgt.scale.set(k, 1, k); drillTgt.visible = true;
  }

  // ---- 라켓 설정 (js/badminton/rset.js, 12-16 사용자): 라켓 타임 화면에서 메뉴의 설정 대부분을 바꿈. 메뉴 버튼과 같은 함수를 부름 ----
  //   QR 코드, 대전 모드, 관전 모드, 전체화면, 경기 기록 저장은 경기장 화면에만. 온라인은 난이도, 공 속도(방장 것), 점수 초기화가 없음
  var rset = null;
  if (!COLLECT && !RECORD) rset = makeRset({
    sides: () => (LOC2() ? ['me', 'ai'] : ['me']),
    keys: () => {
      const k = ['cam', 'qual', 'hud', 'shoe', 'hit', 'vib', 'sndAt'];
      if (window.PBHitSound) k.push('room');
      if (!ctx.ONL) { if (!CAR()) k.push('diff'); k.push('spd'); if (!resultShown() && sh.state !== 'over') k.push('reset'); }
      return k;
    },
    state: () => ({ diff: ctx.diffKey, spd: ctx.SPD, cam: camEff(), camOpts: LOC2() ? CAM_2P : CAM_MODES, qual: quality.mode, hud: !hud.classList.contains('hidden'),
      shoe: lv.shoe, hit: lv.hit, vib: lv.vib, room: !window.PBHitSound || PBHitSound.roomOn, sndAt: sndAt() }),
    apply: (k, v) => {
      if (k === 'diff') setDiff(v);
      else if (k === 'spd') setSpeed(v);   // 메뉴의 공 속도 막대와 같음
      else if (k === 'cam') setCam(v);
      else if (k === 'qual') setQualMode(v);
      else if (k === 'hud') toggleHud(v);
      else if (k === 'shoe' || k === 'hit' || k === 'vib') applyLv(k, v, true);
      else if (k === 'room') { if (PBHitSound.roomOn !== v) toggleRoom(); }
      else if (k === 'sndAt') setSndAt(v);
      else if (k === 'reset' && !resultShown()) { resetCancel(); resetScore(); }   // 라켓에서 '다시하기'를 한 번 더 눌러 확인한 뒤에만 옴
    },
    conn: side => (slotOpen(side) ? slots[side].conn : null),
    send: (m, side) => send(m, side),
  });
  window.__pb.rset = rset;
  // ---- 다음 서브 알림 (12-15 사용자 "누구 서브인지 몰라서 계속 헷갈렸어"): 점수가 날 때마다 가운데 큰 띠 ----
  //   띠는 #gstart를 빌려 쓰지만 경기를 멈추지 않음 (gsT·gsWait 안 씀). 듀스·게임 포인트 띠가 뜨는 점수엔 그 띠 안에 서브 줄(srvLine)
  function srvKey() { return `${games.me}-${games.ai}-${score.me}-${score.ai}-${ctx.server}`; }
  function srvName(sd) { return PNAME[sd] === '나' ? '내 서브' : `${PNAME[sd]} 서브`; }
  function srvLine(f) { return f && f.srv ? `<em class="srvl ${f.srv}">${escH(srvName(f.srv))}</em>` : ''; }
  function showServe(f) {
    if (gsEl.classList.contains('on') && ctx.gsKind !== 'srv') return false;   // 다른 띠(GAME START·세트 카드·점수 알림)가 떠 있으면 안 띄움
    emitUi('srv', { me: f.me, ai: f.ai, srv: f.srv });
    const col = LOC2() ? `<i class="sep"></i>${f.srv === 'me' ? '남색' : '라임'}` : '';   // 한 화면 2인: P1·P2가 어느 색인지
    // 12-13 사용자: 점수는 득점 때 띄우니 서브 띠에는 '누구 서브'만
    gsEl.innerHTML = `<div class="band srvb ${f.srv}">${col ? `<small>${col.replace('<i class="sep"></i>', '')}</small>` : ''}<div class="sl"><b>${escH(srvName(f.srv))}</b></div><i class="sw"></i></div>`;
    gsEl.classList.remove('on', 'wait', 'out', 'lose', 'gold', 'deu', 'p2w', 'gpt'); void gsEl.offsetWidth; gsEl.classList.add('on', 'fl');
    ctx.gsKind = 'srv'; clearTimeout(gsEl._t);   // 다른 띠가 뜨면 그쪽이 이 타이머를 지움
    gsEl._t = setTimeout(() => { if (ctx.gsKind !== 'srv') return; gsEl.classList.add('out'); gsEl._t = setTimeout(() => { if (ctx.gsKind === 'srv') gsEl.classList.remove('on', 'out', 'fl'); }, 450); }, 1100);
    return true;
  }
  // 듀스·게임 포인트 띠(안에 다음 서브 줄)도 서브 준비가 끝난 뒤에 (12-19: 이전엔 공이 떨어진 다음 프레임에 떠서 떨어진 자리를 못 봄)
  function srvReadyNow() { return ctx.ONL === 'guest' || ((sh.state === 'serveMe' || sh.state === 'serveAI') && sh.ready) || (sh.state !== 'dead' && sh.state !== 'landing' && sh.state !== 'serveMe' && sh.state !== 'serveAI'); }
  function srvTick() {   // 방장·혼자: 서브 자리가 잡히면 한 번 (온라인 손님은 방장이 보낸 'srv'로)
    // 12-19 사용자 "서브 안내는 서브 넣을 준비가 다 되고": 두 선수가 서브 자리에 서고 셔틀이 서버 손에 있을 때(sh.ready)에만 (그 전엔 떨어진 자리를 봄)
    if (ctx.ONL === 'guest' || GS_OFF || (sh.state !== 'serveMe' && sh.state !== 'serveAI') || !sh.ready || drillOn()) return;   // 라켓 시험, 튜토리얼 중엔 서브 띠가 없음
    const k = srvKey(); if (k === ctx.srvSeen) return;
    if (ctx.paused || resultShown() || ctx.gsPend || ctx.gsFlash || ctx.gsSet || ctx.gsT > 0 || ctx.gsWait || (gsEl.classList.contains('on') && ctx.gsKind !== 'srv')) return;
    ctx.srvSeen = k; showServe({ me: score.me, ai: score.ai, srv: ctx.server });
  }
  // 12-16 체력 막대 갱신 (값이 바뀔 때만 DOM을 건드림. 보이고 숨는 것만 점수판을 다시 그림)
  function stamTick() {
    for (const w of ['me', 'ai']) {
      const v = fatOn(w) ? Math.round(stam[w] * 100) / 100 : null;
      if (v === stmUi[w]) continue;
      const was = stmUi[w]; stmUi[w] = v;
      const el = v !== null && was !== null && document.querySelector(`#score .row.${w} .stm`);
      if (!el) { updateScoreEl(); continue; }
      el.style.setProperty('--s', v); el.className = 'stm' + stmCls(v); el.setAttribute('aria-label', `체력 ${Math.round(v * 100)}`);
    }
  }
  // ---- AI 대전: 컴퓨터가 가끔 반응 (js/badminton/aireact.js) ----
  var aiReact = chat ? makeAiReact({ say: c => chat.say('op', c), canShow: () => !ctx.paused && !['toMe', 'toAI', 'landing'].includes(sh.state) }) : null;
  let aiPrev = null;
  function aiReactTick() {
    if (!aiReact) return;
    const cur = { me: score.me, ai: score.ai, gm: games.me, ga: games.ai };
    if (chat.mode !== 'ai') { aiPrev = cur; aiReact.reset(); return; }
    if (aiPrev) {
      const w = cur.me === aiPrev.me + 1 && cur.ai === aiPrev.ai ? 'me' : cur.ai === aiPrev.ai + 1 && cur.me === aiPrev.me ? 'ai' : null;
      if (w) {   // 방금 점수 (점수 초기화·새 게임 0:0은 건너뜀)
        const lp = ctx.glog[ctx.glog.length - 1], pt = lp && lp.ev === 'point' && lp.winner === w ? lp : null;
        const setEnd = cur.gm + cur.ga > aiPrev.gm + aiPrev.ga ? w : null;
        const fl = ctx.gsFlash || (ctx.gsKind === 'flash' && gsEl.classList.contains('on') ? { pt: null } : null);
        aiReact.point({ winner: w, why: pt ? pt.why : ctx.mstat.lastWhy, rally: pt ? pt.rally : 0, aiTech: pt && pt.by === 'ai' ? pt.last : null, meTech: pt && pt.by === 'me' ? pt.last : null, kmh: sh.kmh || 0,
          flash: fl, setEnd, matchEnd: setEnd && games[w] >= ctx.GAMES_WIN ? w : null });
      }
    }
    aiPrev = cur;
    aiReact.tick();
  }
  window.__pb.aiReact = aiReact;
  if (!RECORD) requestAnimationFrame(function fxLoop() { try { srvTick(); aiReactTick(); stamTick(); } catch (e) { console.warn(e); } requestAnimationFrame(fxLoop); });

  return {
    chat, drill, tut, rkMiss, rkNeed, rkCtx, rkNudge, careerUi, story, carLook, carMsg, carSend, modalOver, carLines, carPick, updDrillTgt, rset, srvKey,
    srvLine, showServe, srvReadyNow
  };
}
