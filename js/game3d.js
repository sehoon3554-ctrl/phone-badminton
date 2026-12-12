// 노트북 쪽 3D 게임 화면 + PeerJS 호스트
// 좌표(미터): x = 내 코트 끝(0) → AI 코트 끝(13.4), y = 위, z = 옆 (+z가 화면 오른쪽, 내 캐릭터의 오른손 쪽)
import * as THREE from 'three';
import { makeAthlete } from './athlete.js?v=20261216lk';
import { buildArena } from './arena.js?v=20261215qa';
import { loadPeople } from './assets/people.js?v=20261210m';
import { loadVenue } from './assets/venue.js?v=20261210j';
import { makeShuttle } from './models.js?v=20261210h';
import { loadEquipment } from './assets/equipment.js?v=20261210k';
import { G, COURT, HALF_W, NET_X, NET_H, LAT, EARLY_WIN0, LATE_WIN0, ME_HOME, AI_HOME, SPD_MIN, SPD_MAX, SPD_DEF, LABEL_S, LABEL_D, LABEL_H, TECH, BAND, LABEL_SIDE, GUIDE, MOVE, MOVE_ME, DIFF, DIFF_ORDER, rand, clamp } from './badminton/config.js?v=20261212g5d';
import { phys, moveK, accK, step, hitsNet, copy, predictLand, solveShot, planIntercept, vmaxDir, travelTime, planLate, liftShot } from './badminton/physics.js?v=20261215rm';
import { techFromSwing, techTarget, dirFromSwing, lateShot, aimFromTiming, aimFromTimingC, tiltNudge, aimMix, aimSide, aimLabel, aimTarget, AIM_CDEF, AIM_CMIN, AIM_CMAX } from './badminton/shots.js?v=20261216am';
import { showResult, hideResult, resultShown, setResultHint, setResultDiff } from './badminton/result.js?v=20261219hm2';
import * as NM from './badminton/netmsg.js?v=20261217st';
import { makeChat } from './badminton/chat.js?v=20261218u';
import { makeDrill } from './badminton/drill.js?v=20261219r';
import { makeRset } from './badminton/rset.js?v=20261217st';
import { makeCareer, CAREER_N, persona, portrait } from './badminton/career.js?v=20261219hm2';
import { makeHome } from './badminton/home.js?v=20261219hm2';
import { makeStory } from './badminton/story.js?v=20261219me';
import { STORY_INTRO, STORY } from './badminton/story-lines.js?v=20261219sl';
import { makeTutorial } from './badminton/tutorial.js?v=20261219hm2';
import { makeAiReact } from './badminton/aireact.js?v=20261215em';
import { makeOcclude } from './badminton/occlude.js?v=20261219c2';

// ---------- 저장소 (localStorage·sessionStorage) ----------
// 쿠키 차단·사생활 보호 모드·용량 초과면 저장소에 손대기만 해도 오류가 나서 페이지가 아예 안 떴음 → 실패하면 이 탭 메모리에만 둠
function safeStore(kind) {
  let s = null; try { s = window[kind]; s.getItem('pb'); } catch (e) { s = null; }
  const mem = new Map();
  return {
    get(k) { if (mem.has(k)) return mem.get(k); try { return s ? s.getItem(k) : null; } catch (e) { return null; } },
    set(k, v, keep = true) { v = String(v); try { if (s) { s.setItem(k, v); mem.delete(k); return true; } } catch (e) {} if (keep) mem.set(k, v); return false; },   // keep=false: 저장 못 하면 버림(큰 기록)
    remove(k) { mem.delete(k); try { if (s) s.removeItem(k); } catch (e) {} },
  };
}
const LS = safeStore('localStorage'), SS = safeStore('sessionStorage');
window.__pbGameReady = true;

// ---------- 라켓 연결 먼저 (QA: 느린 망에서 QR이 경기장 모델 내려받기에 밀려 16초 넘게 늦게 떴음) ----------
//   모델을 받기 전에 연결 서버에 접속해 QR부터 그림. 그동안 들어온 폰 연결·메시지는 모아 두었다가 아래 연결 코드(startPeer)가 넘겨받음
//   기다리는 동안 폰에 ping을 보내 폰이 '응답 없음'으로 끊고 다시 연결하지 않게 함
function makePeer(id) {
  const p = new Peer(id, { debug: 1 }); p._pbId = id; p._pbQ = []; p._pbH = null;
  for (const e of ['open', 'connection', 'disconnected', 'error']) p.on(e, a => {
    if (p._pbH) { if (p._pbH[e]) p._pbH[e](a); return; }
    if (e === 'open') earlyQR(a);
    if (e === 'connection' && a) { a._pbQ = []; a.on('data', d => { if (!a._pbOn) a._pbQ.push(d); }); a.on('close', () => { a._pbClosed = true; }); }
    p._pbQ.push([e, a]);
  });
  return p;
}
function adoptPeer(p, H) {   // 모아 둔 이벤트를 진짜 처리기로 (닫힌 연결은 건너뜀)
  p._pbH = H;
  for (const [e, a] of p._pbQ.splice(0)) { if (e === 'connection' && a && a._pbClosed) continue; if (H[e]) H[e](a); }
}
function earlyQR(id) {
  try {
    const url = new URL('phone.html', location.href); url.hash = id;
    const qr = qrcode(0, 'M'); qr.addData(url.toString()); qr.make();
    document.getElementById('qr').innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
    document.getElementById('pairUrl').textContent = url.toString();
    document.getElementById('pairStatus').textContent = '라켓 연결 기다리는 중…';
  } catch (e) {}
}
const PRE = { id: SS.get('pbHostId') || randId(), peer: null, adopt: null };
try { if (typeof Peer !== 'undefined') PRE.peer = makePeer(PRE.id); } catch (e) { console.warn('early peer', e); }
const preKeep = setInterval(() => {   // 모델을 받는 동안 먼저 들어온 폰에 ping (폰은 4초 넘게 아무것도 안 오면 다시 연결함)
  const p = PRE.peer; if (!p) { clearInterval(preKeep); return; }
  for (const [e, c] of p._pbQ) if (e === 'connection' && c && c.open && !c._pbClosed) { try { c.send({ t: 'ping', a: Date.now() }); } catch (er) {} }
}, 500);   // index.html이 '필요한 파일을 받지 못했어요' 안내를 띄울지 봄 (three 등 모듈을 못 받으면 이 줄까지 오지 못함)

// ---------- 규칙·물리 상수 ----------
// 셔틀 속도 배율: 물리 시간을 이만큼 빠르게/느리게 (수집 모드는 1)
// ×1.0 = 실제 프로 경기 영상과 같은 속도 (구질별 첫 속도·각도를 영상 셔틀 추적 값에 맞춤: 스매시→수비 ≈0.4초, 리프트·클리어 ≈1초)
// 화면 왼쪽 아래 슬라이더 또는 [ ] 키로 0.5~1.5배. 예전 배율(pbSpd2)은 의미가 달라서 새 키로 처음부터
// 공 속도는 모든 난이도가 같이 씀(새 키 pbSpd5 → 모두 ×1.0부터). 이전: 난이도마다 따로(pbSpd4_난이도, 쉬움 0.8·나머지 1.3)
function loadSpd() { const v = parseFloat(LS.get('pbSpd5')); return v >= SPD_MIN && v <= SPD_MAX ? v : SPD_DEF; }
let SPD = SPD_DEF;
function setSpeed(v) {
  SPD = Math.round(clamp(v, SPD_MIN, SPD_MAX) * 10) / 10; phys.spd = SPD; LS.set('pbSpd5', SPD);
  const sl = document.getElementById('spd'), lb = document.getElementById('spdVal');
  if (sl) { sl.value = SPD; sl.style.setProperty('--p', ((SPD - +sl.min) / (+sl.max - +sl.min) * 100).toFixed(1) + '%'); } if (lb) lb.textContent = `×${SPD.toFixed(1)}`;
}


// ---------- 데이터 수집 모드 (collect.html) ----------
const COLLECT = !!window.PB_COLLECT;
const RECORD = new URLSearchParams(location.search).has('record');   // ?record: 영상 녹화용 (맨 위에 둠: 모델을 불러오는 await 도중 키·탭 핸들러가 먼저 읽어도 오류 없게)
const rec = COLLECT ? { version: 1, game: 'badminton', startedAt: new Date().toISOString(), page: location.pathname, phone: null, hand: 'right', note: '',
  sync: [], motion: [], orient: [], orientAbs: [], focusLog: [], prompts: [], swings: [], points: [] } : null;
let prompt = null;          // 이번에 칠 기술 지시
// 멈춤 모드(수집 기본값): 칠 타이밍에 셔틀콕이 멈춰서 스윙할 때까지 기다림. F 키로 끄고 켬
// 수집 방식 3가지 (F 키로 바꿈): freeze = 기술 지시 + 칠 때 멈춤 / live = 기술 지시 + 실전 속도(멈춤 없음, 게임과 같은 공 속도) / free = 원만 노리기(기술 자유)
const CMODES = ['live', 'freeze', 'free'], CMODE_NAME = { live: '실전 지시', freeze: '멈춤 지시', free: '원만 노리기' };
let collectMode = CMODES.includes(LS.get('pbCMode')) ? LS.get('pbCMode') : 'live';
let freezeOn = COLLECT && collectMode === 'freeze';
let labelOn = COLLECT && collectMode !== 'free';   // 기술 지시를 보여 줌 → 그 스윙의 정답 기술
const promptCounts = {};    // 기술/손별 지시 횟수(골고루 나오게)
// 집중 수집: 헷갈리는 기술만 지시 (서브는 내 서브 차례에만)
const FOCUS = { all: null, confusing: ['drive', 'push', 'clear', 'smash'], drivePush: ['drive', 'push'], clearSmash: ['clear', 'smash'] };
let focusKey = FOCUS[LS.get('pbFocus')] !== undefined ? LS.get('pbFocus') : 'all';
const RALLY_CHOICES = [
  ['clear', 'fore', 3], ['clear', 'back', 1], ['drop', 'fore', 3], ['drop', 'back', 1], ['smash', 'fore', 3],
  ['drive', 'fore', 2], ['drive', 'back', 2], ['push', 'fore', 2], ['push', 'back', 2],
  ['hairpin', 'fore', 2], ['hairpin', 'back', 2], ['lift', 'fore', 2], ['lift', 'back', 2],
];
const SERVE_CHOICES = [['shortServe', 'fore', 1], ['shortServe', 'back', 1], ['longServe', 'fore', 1]];
const LANES = { left: [-2.4, -1.2], center: [-0.6, 0.6], right: [1.2, 2.4] };
function choosePrompt(kind) {
  const focus = FOCUS[focusKey];
  const list = kind === 'serve' ? SERVE_CHOICES : focus ? RALLY_CHOICES.filter(([t]) => focus.includes(t)) : RALLY_CHOICES;
  const w = list.map(([t, sd, wt]) => wt / (1 + (promptCounts[t + '/' + sd] || 0)));
  let r = Math.random() * w.reduce((a, b) => a + b, 0), i = 0;
  while (i < list.length - 1 && (r -= w[i]) > 0) i++;
  const [tech, side] = list[i];
  const h = ['left', 'center', 'right'][Math.floor(Math.random() * 3)];
  const [a, b] = TECH[tech].zone, [l0, l1] = LANES[h];
  const narrow = tech === 'hairpin' || tech === 'shortServe' ? 0.8 : 1;
  // 서브는 규칙대로 대각선 서비스 코트 안을 노림 (serveSign: 서버 쪽 z 부호 → 리시버 코트는 반대)
  const tz = kind === 'serve' ? -serveSign * clamp(1.3 + (h === 'left' ? -0.6 : h === 'right' ? 0.6 : 0) * -serveSign, 0.5, 2.3) : rand(l0, l1) * narrow;
  return { id: rec.prompts.length + 1, tech, side, h, target: { x: rand(a, b), z: tz }, createdAt: Date.now(), shownAt: null, idealAt: null, hit: null };
}
function showPrompt() {
  if (!prompt || prompt.shownAt) return;
  prompt.shownAt = Date.now();
  prompt.techShown = labelOn;   // 실제 속도(목표만)에선 기술·손 지시를 안 보여 줌 → 이 기술은 정답이 아님(AI가 공을 보낸 방식일 뿐)
  promptCounts[prompt.tech + '/' + prompt.side] = (promptCounts[prompt.tech + '/' + prompt.side] || 0) + 1;
  rec.prompts.push(prompt);
  updateCollectPanel();
}
// AI가 다음 지시에 맞는 공을 보내 줌: 하이 기술이면 높고 깊게, 네트 기술이면 짧게, 포핸드면 내 오른쪽으로
function feedShot(from) {
  const P = prompt, zs = P.side === 'fore' ? 1 : -1;
  const cat = TECH[P.tech].cat;
  let tx, tz, ang;
  if (cat === 'high') { tx = rand(1.6, 2.8); tz = zs * rand(0.9, 2.0); ang = 52; }
  else if (cat === 'mid') { tx = rand(2.6, 3.8); tz = zs * rand(1.2, 2.2); ang = 7; }
  else if (cat === 'push') { tx = rand(4.3, 4.9); tz = zs * rand(0.8, 1.8); ang = 18; }   // 낮게 오면 리프트 구간으로 떨어져서 조금 높게
  else { tx = rand(4.9, 5.5); tz = zs * rand(0.6, 1.8); ang = 10; }
  // 네트 바로 앞에서 받아 넘길 때는 높이 띄우고 네트 여유를 작게(헤어핀처럼)
  const nearNet = Math.abs(from.x - NET_X) < 1.3 && from.y < 1.5;
  return solveShot(from, { x: tx, z: tz }, nearNet ? Math.max(ang, 60) : ang, nearNet ? 0.03 : 0.15);
}

// ---------- 대전 모드 (1인: 컴퓨터와 / 2인: 친구와, 한 화면 + 폰 두 대) ----------
// 선수 쪽(side: 'me' = 남색·앞쪽 P1, 'ai' = 라임·먼 쪽 P2)마다 누가 조종하나: 'human'(폰 라켓·키보드, 관전 모드면 자동 스윙) / 'ai'(planAI·aiShot)
//   나중에 온라인 대전은 이 조종자를 'remote'(다른 노트북)로 바꾸는 식으로 붙이면 됨. 지금은 2인 모드에서 라임도 'human'
//   온라인 대전(vsMode 'on'): 노트북 두 대가 PeerJS로 이어짐. 방장(host) = P1 남색, 시뮬레이션 전부(물리·점수·규칙·두 선수 이동·판정)를 돌리고
//   손님(guest) = P2 라임, 라임 쪽 조종자는 'remote' — 손님 노트북이 폰 스윙을 방장에게 넘기고, 방장이 보낸 장면을 그리기만 함
let vsMode = ['2p', 'on'].includes(LS.get('pbVs')) ? LS.get('pbVs') : '1p';
// 스토리 모드 (js/badminton/career.js, 메인 모드): 1인 모드 위에 얹음. car.on = 스토리 모드를 골랐나(저장 pbCar, 처음 온 사람은 스토리 모드), car.p = 지금 상대(null = 아직 안 고름)
//   CAR(): 지금 경기가 스토리 모드 상대와의 경기인가. PM(): 상대 성향(career.js mod) — AI 몇 곳(범실, 이동, 구질 배합, 수비, 빠른 공)에 곱함. 2인, 온라인은 늘 null
const car = { on: LS.get('pbCar') === '1' || (LS.get('pbCar') === null && LS.get('pbVs') === null), p: null };
const CAR = () => !!car.p && !MP2 && !COLLECT && vsMode === '1p';
const PM = () => (CAR() ? car.p.mod : null);
let MP2 = false;   // 사람 두 명이 하는 대전인가 (2인 모드·온라인 방 + 관전·수집 아님) — applyVs()가 정함
let ONL = null;    // 온라인 방 역할: null / 'host'(방장, P1) / 'guest'(손님, P2) — 방을 만들거나 들어가면 정해짐
const LOC2 = () => MP2 && !ONL;   // 한 화면 2인 대전 (폰 두 대가 이 노트북에)
const MYSIDE = () => ONL === 'guest' ? 'ai' : 'me';   // 이 노트북 사람이 조종하는 선수
// 온라인 방 상태 (아래 '온라인 대전' 절에서 씀)
const room = { code: null, peer: null, link: null, linkOpen: false, everLinked: false, stale: false, lastRecv: 0, rtts: [], rttMed: null, remPz: [], remPhone: false,
  hostPz: { on: false, w: [] }, err: '', note: '', rm: { me: false, ai: false }, lag: [], hitN: 0, snaps: [], gT: null, lastN: -1, peerOpen: false, tries: 0, retryT: 0, gid: null,
  sendT: 0, pingT: 0, nqT: 0, pzKey: '', lastRes: null, lastPh: null, joinTimer: 0 };
// 온라인 방 창 · 멈춤 이유 띠 · 핑 표시 (글은 모두 textContent로 채움)
const roomEl = document.createElement('div'); roomEl.id = 'room'; roomEl.className = 'hidden'; roomEl.setAttribute('role', 'dialog'); roomEl.setAttribute('aria-label', '온라인 대전');
roomEl.innerHTML = `<div class="card">
  <div class="ttl"></div><div class="sub"></div>
  <div class="pick">
    <button type="button" class="big" data-r="make"><b>방 만들기</b><small>내가 P1 남색, 친구에게 방 코드나 링크를 보내요</small></button>
    <div class="join"><label for="roomIn">친구가 보낸 방 코드</label><div class="jrow"><input id="roomIn" maxlength="7" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="예: K7M2Q"><button type="button" data-r="join">방 들어가기</button></div><small>들어가면 내가 P2 라임이에요</small></div>
  </div>
  <div class="info">
    <div class="code"><small>방 코드</small><b class="cd"></b><button type="button" data-r="copy">초대 링크 복사</button></div>
    <div class="lnk"></div>
    <div class="sts">
      <div class="st" data-k="link"><i></i><span class="n">친구 노트북</span><span class="v"></span></div>
      <div class="st me" data-k="p1"><i></i><span class="n">방장 라켓</span><span class="v"></span></div>
      <div class="st ai" data-k="p2"><i></i><span class="n">친구 라켓</span><span class="v"></span></div>
      <div class="st" data-k="ping"><i></i><span class="n">핑</span><span class="v"></span></div>
    </div>
    <div class="mine"><div class="q"></div><div><b class="mt"></b><small class="mh">이 화면 전용 QR이에요. 내 휴대폰 카메라로 찍어요</small></div></div>
  </div>
  <div class="msg" role="status" aria-live="polite"></div>
  <div class="btns"><button type="button" data-r="close">닫기</button><button type="button" data-r="leave">1인으로 돌아가기</button></div>
  <div class="foot">두 사람 모두 라켓을 연결하면 이 창이 닫히고 GAME START.<span class="keyonly"> <kbd>Esc</kbd>로 닫고, 오른쪽 위 연결 버튼으로 다시 열어요.</span></div>
</div>`;
document.body.append(roomEl);
const netMsgEl = document.createElement('div'); netMsgEl.id = 'netMsg'; netMsgEl.setAttribute('role', 'status'); netMsgEl.setAttribute('aria-live', 'polite'); document.body.append(netMsgEl);
// 손님: 방장이 사라짐(탭 닫힘 등)·방을 닫음 → 눈에 띄는 카드와 버튼 (12-12 사용자: '다시 연결하는 중'에 끝없이 머묾)
const goneEl = document.createElement('div'); goneEl.id = 'onlGone'; goneEl.className = 'hidden'; goneEl.setAttribute('role', 'alertdialog'); goneEl.setAttribute('aria-label', '방장 연결');
goneEl.innerHTML = '<div class="card"><div class="tg">온라인 대전</div><b class="t"></b><p class="s"></p><div class="bt"><button type="button" class="pri"></button><button type="button" class="sec"></button></div></div>';
document.body.append(goneEl);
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
const netChipEl = document.createElement('div'); netChipEl.id = 'netChip'; (document.getElementById('dock') || document.body).append(netChipEl);   // 메뉴 줄 바로 아래에 붙임: 큰 화면(1.25배)에선 고정 위치라 메뉴 버튼에 가려졌음 (12-12 사용자)
const emitUi = (f, a) => { if (ONL === 'host' && room.linkOpen) sendL({ t: 'ui', f, a }); };   // 방장 → 손님: 화면 이벤트(자막·카드·결과…)
let uiReady = false;   // 화면(3D·연결 UI) 준비 끝 — 그 전엔 applyVs가 DOM 일부만 건드림
const isHuman = side => side === 'me' || MP2;
const P = side => side === 'me' ? me : ai;
const other = side => side === 'me' ? 'ai' : 'me';
const toSt = side => side === 'me' ? 'toMe' : 'toAI', srvSt = side => side === 'me' ? 'serveMe' : 'serveAI';
// 셔틀이 이 선수 쪽으로 오는 중(또는 떨어진 직후 늦은 스윙을 기다리는 중)인가
const incomingTo = side => sh.state === toSt(side) || (sh.state === 'landing' && sh.landSide === side);
// 거울: 먼 쪽(노랑) 선수 자기 기준 좌표 ↔ 코트 좌표 (180° 돌림이라 오른손·왼손 쪽이 그대로)
const mir = (side, p) => side === 'me' ? p : { ...p, x: COURT - p.x, z: -p.z };

let diffKey = DIFF[LS.get('pbDiff')] ? LS.get('pbDiff') : 'easy';
SPD = loadSpd(); phys.spd = SPD;
const winK = () => DIFF[diffKey].win;
// 늦은 쪽 창은 어려움도 보통과 같게(0.16 → 0.21초): 12-12 실전 — 사람 스윙은 평균 50~70ms 늦고, 어려움 늦음 판정 33번 중 11번이 −0.16~−0.21초(보통이면 맞음)
// 12-15 rc: 판정 창 쉬움 ×1.15·상급 ×1.12 — 원 없는 공·못 받는 공을 없애고 AI 수비를 단단하게 한 대신, 랠리가 이어지게 타이밍은 조금 너그럽게 (실전 상급 타이밍 실패 14%/공)
const WIN_RC = { easy: 1.15, normal: 1, hard: 1.12 };
const EW = () => EARLY_WIN0 * winK() * WIN_RC[diffKey], LW = () => LATE_WIN0 * Math.max(winK(), 1.45) * WIN_RC[diffKey];   // g2: 0.21 → 0.23초 (실전 어려움 늦음 판정 대부분 −0.16~−0.35초, 늦은 스윙이 어려움 랠리를 끊는 주원인)
// 늦게 치기(12-12 사용자 "머리 뒤로 넘어가는 공은 뒤로 가서 떨어질 때 칠 수도"): 머리 위로 넘어가는 높은 공은 판정 창이 앞 타점에서 끝나지 않고
//   셔틀이 허리 높이(physics.js LATE_LO)까지 내려오는 동안 이어짐(sh.late). 앞 타점 + LATE_GO초부터 선수가 셔틀을 따라 뒤로 물러나고
//   (LATE_LEAD초 뒤 셔틀 자리로), 앞 타점보다 LATE_SPLIT초 넘게 늦은 스윙은 실제 셔틀 높이에서 친 '늦은 타구'(shots.js lateShot: 낮을수록 약하게).
//   LATE_SPLIT: 사람 스윙은 평균 50~70ms 늦음(12-12 실전) — 그 정도(0.15초 안)는 예전처럼 앞 타점에서 제대로 친 것으로
const LATE_GO = 0.06, LATE_LEAD = 0.12, LATE_GRACE = 0.06, LATE_SPLIT = 0.15;
// 늦은 타구 경계를 부드럽게(12-12 사용자): 0.15초 한 점에서 갑자기 바뀌지 않게, 늦은 정도 LATE_A~LATE_B 사이에서
//   판정 높이를 앞 타점 높이 → 실제 셔틀 높이로 서서히 옮김(스매시 속도도 서서히 줄고, 낮아지면 드롭·클리어로)
const LATE_A = 0.05, LATE_B = 0.35;
const lateW = lateness => { const k = clamp((lateness - LATE_A) / (LATE_B - LATE_A), 0, 1); return k * k * (3 - 2 * k); };
const lateEndT = () => sh.late ? Math.max(sh.idealT + LW(), sh.late.t1 + LATE_GRACE) : sh.idealT + LW();   // 이때까지 안 치면 놓침
// ---- 원 색 = 칠 수 있는 스윙 (12-15 rg 사용자): 초록 = 오버헤드, 주황 = 언더핸드 ----
// 사람 선수에게 오는 모든 공은 앞 타점(idealT)에서 끝나지 않고 셔틀이 바닥 직전(physics.js LATE_ALL_LO 0.35m)까지 내려오는 동안 칠 수 있음(sh.late).
//   판정 높이(앞 타점 높이 → 늦을수록 실제 셔틀 높이, lateW)가 OU_Y 이상이면 오버헤드 구간(초록), 아래면 언더 구간(주황).
//   sh.ouT: 초록 → 주황으로 바뀌는 시각. 원 색과 판정이 이 한 값을 같이 씀. 공마다 셋 중 하나 (12-15 rg 사용자 "처음부터 주황으로 올 수도"):
//     처음부터 주황 = 선수가 제때 닿는 가장 이른 타점(planMove)이 이미 어깨 아래인 공(네트 앞 드롭·헤어핀, 낮은 푸시·드라이브, 스매시 수비) → ouT를 앞 타점보다 한참 전으로
//     끝까지 초록 = 머리 위 타점만 있고 어깨 아래로 내려오기 전에 따라갈 수 없는 공 → null
//     초록 → 주황 = 둘 다 있는 공(높이 떠서 떨어지는 클리어·리프트 등)
const OU_Y = 1.5;
// 색과 다른 스윙은 맞기는 하지만 약하게 높이 떠서 넘어감(상대에게 쉬운 공). 머리 위(MIS_UP_Y 이상)에서 올려 치거나 허리 아래(MIS_DN_Y 미만)에서 내려칠 때만:
//   그 사이(어깨~가슴)는 원래 옆으로 치는 높이(드라이브·푸시)라 어느 쪽 스윙도 정상. 폰이 위아래를 확실히 잰 스윙만(수직 속도 |vz| 기준),
//   반동 없이 민 스윙(soft)·언더 구간의 약한 터치(헤어핀)는 방향이 애매해 그대로 (12-12 실전 기록: 낮은 공 스윙 41%가 '아래로'로 나옴, 대부분 손목 터치)
const MIS_UP_Y = 1.9, MIS_DN_Y = 1.1, MIS_VUP = 1.0, MIS_VDN = 1.5;
// 원 색: 초록은 그대로, 주황은 HUD 주황(#ffa64d)보다 조금 진하게 — 색약이어도 밝기로 구분되게(상대 휘도 0.78 / 0.40)
const RING_OVER = new THREE.Color('#7dff9a'), RING_UNDER = new THREE.Color('#ff8a2a'), RING_WHITE = new THREE.Color('#ffffff'), RING_FADE = 0.12;
const zoneUnderAt = t => sh.ouT != null && t >= sh.ouT;
// 컴퓨터(그리고 관전 모드 남색)가 물러나 칠 확률: 영상 비율. 여유 있게 셔틀 뒤로 들어간 공은 LATE_P_CALM, 몰려서(가위차기로 물러나야 하거나
//   셔틀 앞에 서야 하거나 끝까지 뻗어야 닿는) 공은 LATE_P_PRESS
const LATE_P_CALM = 0.04, LATE_P_PRESS = 0.3;
const lateChance = press => press ? LATE_P_PRESS : LATE_P_CALM;
// 물러나 칠 높이 고르기(영상: 허리~가슴, 1.0~1.45m): 갈 수 있는 점 중 고른 높이에 가장 가까운 점
function latePick(lt) {
  const lo = Math.max(lt.y1, 1.0), hi = Math.max(lo, 1.45), y = lo + Math.random() * (hi - lo);
  let q = lt.pts[lt.pts.length - 1];
  for (const r of lt.pts) if (r.y <= y) { q = r; break; }
  return q;
}
// 물러나며 따라가기(사람 선수, 관전 모드 남색): 셔틀이 LATE_LEAD초 뒤 있을 자리 옆으로. 기다리는 자세(라켓)도 그 점을 봄
function lateFollow(o) {
  const L = sh.late, at = Math.min(gameT + LATE_LEAD, L.t1);
  let q = L.pts[L.pts.length - 1];
  for (const r of L.pts) if (r.t >= at) { q = r; break; }
  o.tx = q.sx; o.tz = q.sz; o.arriveAt = Math.max(q.t, gameT + 0.05); o.pend = null;
  o.hitPt = { x: q.x, y: q.y, z: q.z };
}



// 목표 자리로: at(반응 시각)부터 움직이기 시작, arriveAt(칠 시각)에 맞춰 도착하도록 속도 조절 (null = 홈 복귀 속도)
// 어깨 위 공은 칠 때 이미 셔틀 뒤 자리에 서 있게 칠 시각에 맞춰 도착(뒤로 물러나며 치지 않게). 낮은 공은 런지로 들어가며 치므로 carry만큼 늦게 도착해도 됨
const arriveCarry = (p, P) => p.y >= 1.1 ? 0 : P.carry;
// 머리 위 공을 셔틀 뒤까지 걸어서 못 가면: 타격 LEAP_PRE초 전에 뒤로 뛰어(가위차기) 공중에서 셔틀 뒤(p.leap)로 물러나며 침
const LEAP_PRE = 0.3, LEAP_POST = 0.06;
function setLeap(o, p, at) { o.leap = p && p.leap && isFinite(at) ? { x: p.leap.x, z: p.leap.z, at, from: null } : null; }
function goTo(o, x, z, at = gameT, arriveAt = null) {
  if (at <= gameT) { o.tx = x; o.tz = z; o.arriveAt = arriveAt; o.pend = null; }
  else o.pend = { x, z, at, arriveAt };
}

// ---------- 게임 상태 ----------
const sh = { x: 0, y: 1, z: 0, vx: 0, vy: 0, vz: 0, state: 'dead', timer: 0.5, trail: [], hist: [], lastHitter: null, netted: false, idealT: null, landSide: 'me' };   // idealT: 받는 사람(사람 선수) 칠 시각
const me = { x: ME_HOME.x, z: 0, tx: ME_HOME.x, tz: 0, swingT: 1, swingDir: 'up', swingH: 'center', contactAt: null, hitPt: null, dive: null, diveDone: false };
const ai = { x: AI_HOME.x, z: 0, tx: AI_HOME.x, tz: 0, swingT: 1, swingDir: 'down', swingH: 'center', hitAt: null, willHit: false, pre: null, killAt: null, reactAt: 0, contactAt: null, hitPt: null, dive: null, diveAt: null, diveTo: null, jumpy: false };
let arena = null, serveSign = 1;
// 서브가 떨어져야 하는 곳(단식): 숏 서비스 라인 ~ 뒤 경계선, 센터 라인 ~ 단식 옆줄, 서버의 대각선 쪽
function inServiceCourt(x, z, by) {
  const zs = -serveSign;   // 대각선 = 서버 쪽 z 부호의 반대
  const xOk = by === 'me' ? x >= NET_X + 1.98 && x <= COURT : x <= NET_X - 1.98 && x >= 0;
  return xOk && z * zs >= 0 && Math.abs(z) <= 2.59;
}
// 내가 친 공 자막: 기술 이름(영어) + 첫 속도(km/h). 긴 랠리면 타 수, 경기 최고 속도면 표시
// 상대(AI)만 쓰는 타구 이름 → 자막 기술 (블록은 따로 이름)
const AI_CAP = { net: 'hairpin', shortLift: 'lift', looseBlock: 'block' };
const CAP_EXTRA = { block: { name: '블록', en: 'BLOCK' } };
function hitCaption(tech, who = 'me', late = false, note = null) {
  // 실제 중계처럼 속도는 빠른 공(스매시·드라이브)에만. 나머지는 기술 이름만 짧게. late: 뒤로 물러나 떨어지는 공을 친 타구
  const fast = tech === 'smash' || tech === 'drive';
  const best = fast && sh.best && sh.kmh > 150, sub = best ? '오늘 최고 속도' : note ? note : late ? '물러나 낮은 타점' : mstat.rally >= 8 ? `랠리 ${mstat.rally}타` : '';
  // 큰 비스듬한 속도 자막: 기술 이름(한글) + km/h. 오늘 최고면 빨간 태그 + 이전 최고(이번 공 전까지의 내 최고 속도)
  const T = TECH[tech] || CAP_EXTRA[tech]; if (!T) return;
  if (fast) showToast(String(Math.round(sh.kmh)), null, sub, SHOT_CAP_T, { k: T.en, en: T.en, unit: 'KM/H', who, shot: true, hot: best, prev: best && sh.prevBest > 0 && Math.round(sh.prevBest) < Math.round(sh.kmh) ? Math.round(sh.prevBest) : 0 });
  else showToast(T.en, null, sub, SHOT_CAP_T * 0.6, { k: null, who, shot: true });   // 기술 이름은 영어로 (12-11 사용자)   // 누가 쳤는지는 자막 자리(왼쪽/오른쪽)와 색으로 보여 줌 — 이름 줄은 뺌 (12-11 사용자)
}
const GAME_PTS = 11, GAME_CAP = 15;   // 한 판 점수, 듀스 상한
let GAMES_WIN = 2;   // 이기는 판 수: 3판 2선승, 스토리 모드는 1게임 (새 경기를 시작할 때 matchFmt가 정함)
const matchFmt = () => { GAMES_WIN = CAR() ? 1 : 2; };
const GAMES_N = () => GAMES_WIN * 2 - 1;   // 점수판 'GAME 1 / 3'의 3
// 듀스(12-11 사용자): 10:10부터는 2점 차로 이겨야 함. 14:14면 다음 1점(15점)을 낸 쪽이 이김 (실제 21점·30점 상한을 11점에 맞춤)
const wonGame = (a, b) => a >= GAME_CAP || (a >= GAME_PTS && a - b >= 2);
const score = { me: 0, ai: 0 }, games = { me: 0, ai: 0 };   // games: 이긴 판 수
// 경기 기록(결과 화면용): 판별 점수, 맞힌 샷·헛스윙, 최장 랠리(타 수), 내 최고 타구 속도, 기술별 횟수
const newStats = () => ({ games: [], hits: 0, misses: 0, rally: 0, longest: 0, maxSpeed: 0, techs: {}, p: { me: { hits: 0, misses: 0, maxSpeed: 0 }, ai: { hits: 0, misses: 0, maxSpeed: 0 } } });   // p: 2인 대전 선수별
let mstat = newStats(), overAt = 0, resArm = -1, resMain = null;   // resMain: 결과 화면 큰 버튼(두 번 휘두르기)이 할 일 — 스토리 모드는 다음 상대·다시 도전 (null = 다시 하기)
function restartMatch() {
  resArm = -1; resMain = null; matchFmt(); hideResult(); emitUi('hres'); room.rm = { me: false, ai: false }; games.me = games.ai = 0; score.me = score.ai = 0; mstat = newStats(); resetRally(); updateScoreEl(); gameStart();   // 점수판은 resetRally 뒤에: 그 전엔 sh.state가 아직 'over'라 머리글이 '경기 종료'로 남았음
  syncOverlayPause();   // 결과 화면 동안 열린 QR 창·라켓 보정·메뉴(결과 화면 땐 안 멈춤)가 있으면 이제 멈추고 GAME START는 닫힌 뒤에
}
// GAME START (12-11 사용자): 0:0에서 시작할 때마다(첫 경기, 다시 하기, 다음 게임, 점수 초기화) 화면을 살짝 어둡게 하고
//   'GAME START'가 한 번 싹 지나가며 새로 시작하는 느낌. 그동안(띠가 들어오는 1초 + 준비 스윙을 기다리는 동안) 경기는 멈춤. 메뉴·QR 창이 떠 있으면 닫힌 뒤에 보여 줌
const GS_OFF = COLLECT || new URLSearchParams(location.search).has('record');   // 수집·기록(자동 측정) 모드엔 없음
let gsT = 0, gsPend = !GS_OFF, gsWait = false;
// 게임(세트) 끝 (12-12 사용자): GAME START 전에 'WIN/LOSE 11 : 7' 카드 → 라켓을 한 번 휘두르면 GAME START로 (이 스윙이 준비 신호라 GAME START는 바로 지나감)
let gsKind = 'start', gsSet = null, gsSetShown = null, gsAuto = false, gsFlash = null, gsReady = { me: false, ai: false };   // gsFlash: 듀스·골든 포인트 (스윙 없이 잠깐 보여 주고 지나감)
// GAME START: 띠가 들어온 뒤(1초, 이때 스윙은 무시) '준비되면 라켓을 한 번 휘두르세요'에서 기다림 → 스윙(또는 Space·Enter·클릭)하면 띠가 빠지며 경기 시작
function gameStart() { if (!GS_OFF) gsPend = true; setTimeout(rkNudge); }   // 라켓이 없으면 QR 창 (rkNudge)
const gsEl = document.createElement('div'); gsEl.id = 'gstart'; gsEl.setAttribute('aria-live', 'polite'); document.body.append(gsEl);
function showSetEnd(r) {
  emitUi('set', r);
  const win = r.winner === 'me', n = r.n;
  // 2인: WIN/LOSE 대신 'P1 승' / 'P2 승' (이긴 선수 색), 둘 중 아무나 휘두르면 다음 게임
  gsEl.innerHTML = `<div class="band"><small>GAME ${n} / ${GAMES_N()}<i class="sep"></i>게임 ${r.gme} – ${r.gai}</small><b>${MP2 ? `${PNAME[r.winner]} 승` : win ? 'WIN' : 'LOSE'}</b><div class="sc"><span class="me">${r.me}</span><i>:</i><span class="ai">${r.ai}</span></div><i class="sw"></i></div><div class="rdy"><i></i>${MP2 ? '둘 중 한 사람이 라켓을 휘두르면 다음 게임' : '라켓을 한 번 휘두르면 다음 게임'}</div>`;
  gsEl.classList.remove('on', 'wait', 'out', 'lose', 'fl', 'gold', 'deu', 'p2w', 'gpt'); void gsEl.offsetWidth; gsEl.classList.add('on'); gsEl.classList.toggle('lose', !win && !MP2); gsEl.classList.toggle('p2w', MP2 && !win);
  gsReady = { me: false, ai: false };
  for (const t of TOASTS) if (t.t > 0) { t.t = 0; t.el.style.opacity = 0; }   // POINT 자막이 카드 밑에 남지 않게
  gsKind = 'set'; gsSetShown = r; gsT = 1.0; gsWait = false; clearTimeout(gsEl._t);
}
let deuceTold = false;   // 첫 듀스 설명을 이미 보여 줬는지 (페이지마다 한 번)
const RULE_LINE = '11점 내기, 10:10이면 2점 차까지, 3게임 중 2게임 먼저', RULE_CAR = '11점 1게임, 10:10이면 2점 차까지';
const ruleLine = () => (CAR() ? RULE_CAR : RULE_LINE);   // 경기 규칙 한 줄: 첫 GAME START 띠와 메뉴 (12-12 사용자)
function showFlash(f) {
  if (ONL !== 'guest' && !f.srv) f.srv = server; srvSeen = srvKey();   // 다음 서브를 띠 안에 같이 (따로 서브 띠를 띄우지 않음)
  emitUi('flash', f);
  // 설명 줄은 뺌 (12-12 사용자). 단, 이 화면에서 처음 맞는 10:10 듀스에만 띠 안에 작게 '2점 앞서면 이겨요' (12-12 사용자: 21점인 줄 알던 분이 규칙을 몰라 당황)
  const why = !f.gold && !deuceTold ? '<em class="why">2점 앞서면 이겨요</em>' : ''; if (!f.gold) deuceTold = true;
  if (f.pt) {   // 게임 포인트·매치 포인트: 빨간 띠, 작은 줄에 점수와 포인트를 쥔 사람
    gsEl.innerHTML = `<div class="band"><small>${f.me} : ${f.ai}<i class="sep"></i>${PNAME[f.who] || ''}</small><b>${f.pt === 'mp' ? 'MATCH POINT' : 'GAME POINT'}</b>${srvLine(f)}<i class="sw"></i></div>`;
    gsEl.classList.remove('on', 'wait', 'out', 'lose', 'gold', 'deu', 'p2w', 'gpt'); void gsEl.offsetWidth; gsEl.classList.add('on', 'fl', 'wait', 'gpt');
    gsKind = 'flash'; gsT = 1.5; gsWait = false; clearTimeout(gsEl._t); return;
  }
  gsEl.innerHTML = `<div class="band"><small>${f.me} : ${f.ai}</small><b>${f.gold ? 'GOLDEN POINT' : 'DEUCE'}</b>${why}${srvLine(f)}<i class="sw"></i></div>`;
  gsEl.classList.remove('on', 'wait', 'out', 'lose', 'gold', 'deu', 'p2w', 'gpt'); void gsEl.offsetWidth; gsEl.classList.add('on', 'fl', 'wait'); gsEl.classList.toggle('gold', !!f.gold); gsEl.classList.toggle('deu', !f.gold);   // 듀스는 주황   // 골든 포인트는 금색 (12-12 사용자)
  gsKind = 'flash'; gsT = 1.7; gsWait = false; clearTimeout(gsEl._t);
}
function showGameStart() {
  emitUi('gs', { a: gsAuto });
  const n = Math.min(mstat.games.length + 1, GAMES_N());
  if (gsKind !== 'set') gsReady = { me: false, ai: false };   // 2인: 세트 카드에서 휘두른 사람은 이미 준비됨
  // 2인: 두 사람 모두 한 번씩 휘둘러야 시작. 누가 준비됐는지 칩으로 보여 줌
  const rdy = MP2 ? `<div class="rdy two"><span>두 사람 모두 라켓을 한 번 휘두르면 시작</span><span class="pr me"></span><span class="pr ai"></span></div>`
    : `<div class="rdy"><i></i><span class="t">${gsRdyTxt()}</span></div>`;
  gsEl.innerHTML = `<div class="band"><small>${CAR() ? `${escH(car.p.name)}<i class="sep"></i>` : ''}GAME ${n} / ${GAMES_N()}${MP2 ? (ONL ? '<i class="sep"></i>온라인 대전' : '<i class="sep"></i>2인 대전') : ''}</small><b>GAME START</b>${n === 1 && !mstat.games.length ? `<em class="rule">${ruleLine()}</em>` : ''}<i class="sw"></i></div>${rdy}`;   // 첫 게임에만 규칙 한 줄
  gsEl.classList.remove('on', 'wait', 'out', 'lose', 'fl', 'gold', 'deu', 'p2w', 'gpt'); void gsEl.offsetWidth; gsEl.classList.add('on');
  updReady();
  gsKind = 'start'; gsT = gsAuto ? 1.4 : 1.0; gsWait = false; clearTimeout(gsEl._t);
}
function updReady() {   // 2인 GAME START: 'P1 준비 ✓' 칩
  emitUi('rdy', { me: !!gsReady.me, ai: !!gsReady.ai });
  updGsHint();
}
// GAME START 안내 글: 라켓 화면에서 '시작하기'를 누르기 전이면 휘두르라고 하지 않고 시작하기부터 (12-12 플레이테스트: 폰은 아직 시작 화면인데 노트북은 스윙하라고 함)
//   slots[s].go: 폰이 보정 상태 메시지에 실어 보냄 (false = 아직 시작 전, 옛 폰은 undefined → 시작한 것으로 봄)
function gsRdyTxt() {
  if (ONL || WATCH) return '준비되면 라켓을 한 번 휘두르세요';
  if (!slotOpen('me')) return '라켓을 연결해요';
  return slots.me.go === false ? '라켓 화면에서 시작하기를 눌러요' : '준비되면 라켓을 한 번 휘두르세요';
}
function chipTxt(s) { return gsReady[s] ? '준비 ✓' : ONL ? '기다림' : !slotOpen(s) ? '라켓 연결 기다림' : slots[s].go === false ? '시작하기 기다림' : '기다림'; }
function updGsHint() {   // 화면만 고침 (온라인 손님에게 보내지 않음): 연결·시작 상태가 바뀌면 updateHud에서 불림
  if (gsKind !== 'start' || !gsEl.classList.contains('on')) return;
  for (const s of ['me', 'ai']) { const el = gsEl.querySelector('.pr.' + s); if (el) { el.classList.toggle('on', !!gsReady[s]); const h = `<i></i>${PNAME[s]} ${chipTxt(s)}`; if (el.innerHTML !== h) el.innerHTML = h; } }
  const t = gsEl.querySelector('.rdy .t'); if (t) { const v = gsRdyTxt(); if (t.textContent !== v) t.textContent = v; }
}
// 준비 스윙: 1인은 바로 시작. 2인은 GAME START에서 두 사람 다 휘둘러야(세트 카드는 한 사람이면 됨)
function gsReadySwing(side) {
  if (!MP2 || gsKind !== 'start') { gsReady[side] = true; gsGo(); return 'ready'; }
  gsReady[side] = true; updReady();
  if (gsReady.me && gsReady.ai) gsGo();
  return 'ready';
}
function gsGo() {   // 준비 완료 → 띠가 오른쪽으로 빠지고 경기 계속
  if (!gsWait) return; gsWait = false; gsEl.classList.add('out'); emitUi('go');
  gsAuto = gsKind === 'set' && !MP2;   // 세트 결과 카드에서 휘두름 → 다음 GAME START는 기다리지 않음 (2인은 나머지 한 사람을 기다림)
  clearTimeout(gsEl._t); gsEl._t = setTimeout(() => gsEl.classList.remove('on', 'wait', 'out', 'fl', 'gold', 'deu', 'gpt'), 450);
}
gsEl.addEventListener('pointerdown', () => { if (ONL === 'guest') { if (gsWait) sendL({ t: 'rdy' }); return; } if (ONL === 'host') { if (gsWait && !paused) gsReadySwing('me'); return; } if (MP2 && gsKind === 'start') return; gsGo(); });   // 온라인: 클릭은 내 준비 신호만. 2인: 두 사람이 각자 휘둘러야 시작 (화면 클릭으로 건너뛰지 않음)
let server = 'me', gameT = 0, lastSwing = null, kbStrength = 'mid', lastTech = null;

const toastEl = document.getElementById('toast');
// 자막 칸 두 개 (12-12 사용자): 왼쪽 = 가까운 쪽 선수(나), 오른쪽 = 먼 쪽 선수. 이전엔 칸이 하나라 상대가 빨리 받아치면
//   내 스매시 속도 자막이 바로 상대 자막으로 바뀌어 속도를 볼 수 없었음 → 각자 자기 칸에서 자기 다음 타구까지 남음
const toastElR = document.getElementById('toastR') || (() => { const e = document.createElement('div'); e.id = 'toastR'; toastEl.after(e); return e; })();
const TOASTS = [{ el: toastEl, t: 0 }, { el: toastElR, t: 0 }];
// 중계 자막처럼: 왼쪽 색 띠 + 짧은 키워드(굵게) + 작은 보조 글
const escH = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// 중계 하단 자막: [키] 큰 글자 [보조]. text가 'KEY  값'이면 키·값으로 나눔. opt.who: 선수 색 키
const PCOL = { me: ['#3d6fd6', '#fff'], ai: ['#c9e03a', '#0f1b33'] };
const PNAME = { me: '나', ai: '상대' };   // 2인 대전: P1 · P2, 온라인: 나 · 친구, 관전: 남색 · 라임 (applyVs)
// 온라인 자막의 선수 이름: 방장 화면의 '나'·'친구'는 보낼 때 P1·P2로 바꾸고(이전 손님 버전과 같은 글), 손님은 받은 P1·P2를 자기 이름(나·친구)으로 바꿈
const nameSwap = (t, from, to) => typeof t === 'string' ? t.replace(/^(\S+)(?=\s|$)/, w => w === from.me ? to.me : w === from.ai ? to.ai : w) : t;
const nameWire = t => nameSwap(t, PNAME, { me: 'P1', ai: 'P2' });
// 설정 알림 (12-12 사용자): 메뉴·단축키로 설정을 바꾸면 왼쪽 아래 작은 자막 대신 화면 가운데(메뉴가 열려 있으면 경기장 쪽 가운데)에 큰 띠로 잠깐
const noticeEl = document.createElement('div'); noticeEl.id = 'notice'; noticeEl.setAttribute('aria-live', 'polite'); document.body.append(noticeEl);
function notice(title, sub = '', dur = 1.5) {
  noticeEl.innerHTML = `<div class="band">${sub ? `<small>${escH(sub)}</small>` : ''}<b>${escH(title)}</b></div>`;
  noticeEl.classList.remove('on'); void noticeEl.offsetWidth; noticeEl.style.setProperty('--nd', dur + 's'); noticeEl.classList.add('on');
  clearTimeout(noticeEl._t); noticeEl._t = setTimeout(() => noticeEl.classList.remove('on'), dur * 1000);
}
const SHOT_CAP_T = 5;   // 타구 자막: 같은 선수가 다음 공을 치면 바뀌고, 아니면 5초 동안 남음 (빠른 랠리에서도 속도를 볼 수 있게)
function showToast(text, color, sub, dur = 1.6, opt = {}) {
  if (ONL === 'host' && !opt.loc) emitUi('toast', [nameWire(text), null, nameWire(sub), dur, opt]);   // 온라인: 손님 화면에도 같은 자막 (opt.loc = 이 노트북에서만)
  let k = opt.k, v = text;
  if (k === undefined) { const m = /^(\S+)\s{2,}(.+)$/.exec(text); if (m) { k = m[1]; v = m[2]; } else k = null; }
  const pc = opt.who ? PCOL[opt.who][0] : '#3d6fd6', hot = opt.hot || /^(GAME|MATCH)$/.test(k || '');
  const farSide = !!opt.who && opt.who !== MYSIDE();   // 먼 쪽 선수(라임) 자막은 오른쪽 아래, 가까운 쪽(남색)은 왼쪽 아래
  const slot = TOASTS[farSide ? 1 : 0], toastEl = slot.el;
  // 방금 뜬 타구 자막(특히 끝내기 스매시 속도)이 POINT 같은 다른 자막에 바로 덮이지 않게: 최소 1.6초는 보여 준 뒤에 띄움
  const age = (performance.now() - (slot.at || 0)) / 1000;
  if (!opt.shot && slot.shot && slot.t > 0 && age < 1.6) { clearTimeout(slot.wait); slot.wait = setTimeout(() => showToast(text, color, sub, dur, { ...opt, loc: true }), (1.6 - age) * 1000); return; }
  clearTimeout(slot.wait); slot.shot = !!opt.shot; slot.at = performance.now();
  toastEl.style.setProperty('--pc', pc); toastEl.style.color = '';
  if (k === 'POINT' || k === 'GAME' || k === 'MATCH') { const o = TOASTS[farSide ? 0 : 1]; if (o.t > 1.2) o.t = 1.2; }   // 점수가 나면 반대쪽 타구 자막은 곧 내림
  if (opt.unit) {   // 타구 속도: 큰 비스듬한 숫자 자막 (위 태그 = 오늘 최고 속도·랠리 타 수, 아래 띠 = 이전 최고)
    toastEl.className = 'shot' + (farSide ? ' r' : '') + (opt.who === 'ai' ? ' op' : '');
    toastEl.innerHTML = `${sub ? `<div class="tg${hot ? ' hot' : ''}"><span>${escH(sub)}</span></div>` : ''}<div class="main"><div class="kind"><b>${escH(k)}</b></div><div class="spd"><span class="n">${escH(v)}</span><em>${escH(opt.unit)}</em></div><i class="sheen"></i></div>${opt.prev ? `<div class="low"><b>NEW</b>이전 최고 <span class="n">${opt.prev}</span><em>KM/H</em></div>` : ''}`;
  } else {          // 일반 자막: [키] 큰 글자 [보조]
    toastEl.className = (farSide ? 'r' : '') + (opt.who === 'ai' ? ' op' : '');
    const kr = /[가-힣]/.test(v);
    toastEl.innerHTML = `${k ? `<div class="k${hot ? ' hot' : ''}${/[가-힣]/.test(k) ? ' kr' : ''}"><span>${escH(k)}</span></div>` : '<div class="k bare"></div>'}<div class="v${kr ? ' kr' : ''}"><span>${escH(v)}</span></div>${sub ? `<div class="s"><span>${escH(sub)}</span></div>` : ''}`;
  }
  void toastEl.offsetWidth; toastEl.classList.add('in'); toastEl.style.opacity = 1; slot.t = dur;
}
// 자막 시간: 경기 중엔 update()에서, 멈춤·GAME START 동안엔 frame()에서 셈 (이전: 멈춘 동안 시간이 안 가서 '점수 초기화'·'PHONE LOST' 자막이 GAME START·QR 창 밑에 계속 남음)
function tickToast(dt) { for (const t of TOASTS) if (t.t > 0) { t.t -= dt; if (t.t <= 0) { t.el.style.opacity = 0; t.el.classList.add('out'); } } }
// 서브권 표시: 비스듬히 놓인 작은 셔틀콕 (깃털 치마 + 코르크)
const SHUT_SVG = '<svg viewBox="0 0 16 16"><g transform="rotate(35 8 8)"><path d="M4.2 2.2h7.6L10 9.6H6z" fill="#f3f5fa"/><path d="M5.6 3.2v5.6M8 2.6v6.6M10.4 3.2v5.6" stroke="#0a0e18" stroke-width=".7" opacity=".45"/><rect x="5.6" y="9.4" width="4.8" height="4.2" rx="2.1" fill="#ff4d2e"/></g></svg>';
let lastPts = { me: 0, ai: 0 }, lastTag = { me: '', ai: '' };
// 12-16 체력 막대: 점수판 이름 아래 가는 막대 (지치는 선수만 — 1인 남색·AI. 2인·온라인·라켓 시험엔 없음). 값은 stamTick이 매 프레임 채움
const stmUi = { me: null, ai: null };
const stmCls = v => v < 0.3 ? ' vlow' : v < 0.5 ? ' low' : '';
const stmHtml = who => stmUi[who] === null ? '' : `<i class="stm${stmCls(stmUi[who])}" style="--s:${stmUi[who]}" role="img" aria-label="체력 ${Math.round(stmUi[who] * 100)}"><b></b></i>`;
function updateScoreEl() {
  const done = mstat.games, gIdx = done.length;
  const row = who => {
    const past = COLLECT ? '' : done.map(g => { const mine = who === 'me' ? g[0] : g[1], oth = who === 'me' ? g[1] : g[0]; return `<div class="gm${mine > oth ? ' w' : ''}">${mine}</div>`; }).join('');
    const up = score[who] !== lastPts[who] && score[who] > 0 && sh.newGame !== 'game' ? ' up' : '';
    const pv = sh.newGame === 'game' ? 0 : score[who];   // 게임이 막 끝남: 머리글은 벌써 다음 게임이니 큰 칸은 0, 끝난 게임 점수는 옆 작은 칸에만 (12-12 플레이테스트)
    return `<div class="row ${who}"><div class="cc"></div><div class="sv">${server === who ? SHUT_SVG : ''}</div><div class="nm">${PNAME[who]}${server === who ? '<small>서브</small>' : ''}${stmHtml(who)}</div>${past}<div class="pt${up}"><span>${pv}</span></div>${tag[who] ? `<div class="tag${tag[who] !== lastTag[who] ? ' nw' : ''}"><i></i>${tag[who]}</div>` : ''}</div>`;
  };
  // 게임 포인트 / 매치 포인트: 한 점만 더 따면 판(경기)이 끝나는 쪽이 있을 때 (빨간 태그 + 누구인지)
  // 그 선수 점수 칸 바로 오른쪽에 붙는 빨간 태그 (글자는 GAME POINT / MATCH POINT만)
  const tag = { me: '', ai: '' };
  // 경기가 끝났나: 온라인 손님은 방장이 보낸 값(sc.ov). 손님 sh.state는 장면을 받아야 바뀌어서, 다시 하기 직후엔 아직 'over'일 수 있음
  const ended = ONL === 'guest' ? !!room.hostOv : sh.state === 'over';
  if (!COLLECT && !ended && !sh.newGame && score.me !== score.ai) for (const w of ['me', 'ai'])   // 동점(14:14 골든 포인트)이면 두 줄 다 뜨므로 줄별 태그는 빼고 아래 띠만 (12-12 디자인 검토)
    if (wonGame(score[w] + 1, score[w === 'me' ? 'ai' : 'me'])) tag[w] = games[w] === GAMES_WIN - 1 ? 'MATCH POINT' : 'GAME POINT';
  // 중계 점수판: 위 흰 띠(대회명 + GAME n/3) + 두 줄(선수 색 띠·서브 셔틀·이름·지난 판·현재 점수) + 아래 띠(랠리 타 수·난이도)
  const over = ended || sh.newGame === 'match';
  const deuce = !COLLECT && !over && !sh.newGame && score.me === score.ai && score.me >= GAME_PTS - 1;   // 10:10 이후 동점: 2점 차가 나야 끝남
  const head = COLLECT ? '<div class="tt"><span class="t">폰민턴 실전 데이터 수집</span></div>'
    : `<div class="tt"><span class="t">${CAR() ? '스토리 모드' : '2026 폰민턴 오픈'}</span><span class="ev">${CAR() ? `${car.p.n} / ${CAREER_N}` : '단식'}</span><span class="g">${over ? '경기 종료' : `GAME <b>${Math.min(gIdx + 1, GAMES_N())}</b> / ${GAMES_N()}`}</span></div>`;
  const foot = COLLECT ? '' : `<div class="ft"><div class="bt">랠리 <b class="rl">${mstat.rally}</b><i></i>${MP2 ? `${ONL ? '온라인' : '2인 대전'}<i></i>판정 ${DIFF[diffKey].name}` : CAR() ? `${escH(car.p.stage)} 상대` : `난이도 ${DIFF[diffKey].name}`}${deuce ? `<i></i><b class="du${score.me === GAME_CAP - 1 ? ' gd' : ''}">${score.me === GAME_CAP - 1 ? 'GOLDEN POINT' : 'DEUCE'}</b>` : ''}</div></div>`;
  document.getElementById('score').innerHTML = `${head}<div class="tbl">${ONL === 'guest' ? row('ai') + row('me') : row('me') + row('ai')}</div>${foot}`;   // 손님: 내 줄(라임)이 위
  lastPts = { ...score }; lastTag = tag;
  document.querySelectorAll('#diffSeg button').forEach(b => b.classList.toggle('on', b.dataset.d === diffKey));
  if (arena) arena.setScore(score.me, score.ai);
  emitScore();
}
updateScoreEl();

// 서브할 때 셔틀 위치: 몸 앞 가운데, 허리 높이 (수집 모드는 예전 위치 그대로)
// 오른쪽 코트에서 내가 서브할 때 셔틀을 라켓 면보다 왼쪽(대각선 리시버 쪽)에 듦 (사용자 요청)
const srvShDz = () => (serveSign > 0 ? -0.13 : 0);
function servePt(o, isMe) {
  const f = isMe ? 1 : -1;
  return { x: o.x + 0.45 * f, y: 1.05, z: o.z + 0.05 * f + (isMe ? srvShDz() : 0) };
}
function resetRally() {
  // 규칙: 서버 점수가 짝수면 오른쪽, 홀수면 왼쪽 서비스 코트. 리시버는 대각선 코트
  const sz = (server === 'me' ? (score.me % 2 ? -1 : 1) : (score.ai % 2 ? 1 : -1)) * 0.8;
  serveSign = Math.sign(sz);
  // 서버는 숏 서비스 라인 바로 뒤 센터 가까이, 리시버는 서비스 코트 가운데 (실제 경기 영상)
  const srvX = server === 'me' ? [NET_X - 1.98 - 1.0, NET_X + 3.6] : [NET_X - 3.6, NET_X + 1.98 + 1.0];   // 실제 경기: 서버는 숏 서비스 라인 1m 뒤(라인 안 밟음), 리시버는 베이스라인에서 3.1m
  const zS = sz * 0.6, zR = -sz * 0.8;   // 수집 모드도 실제 규칙대로 대각선   // 리시버는 대각선(서로 오른쪽 코트끼리 → z 부호 반대)
  Object.assign(me, { tx: srvX[0], tz: server === 'me' ? zS : zR, leap: null, contactAt: null, diveDone: false, pend: null, arriveAt: null, saveDive: false, diveAt: null });
  Object.assign(ai, { tx: srvX[1], tz: server === 'me' ? zR : zS, leap: null, hitAt: null, contactAt: null, diveAt: null, jumpy: false, pend: null, arriveAt: null, saveDive: false });
  Object.assign(sh, { trail: [], hist: [], netted: false, vx: 0, vy: 0, vz: 0, idealT: null, frozen: false, late: null, lateEnd: null, ouT: null, weak: false });
  if (COLLECT) { prompt = choosePrompt(server === 'me' ? 'serve' : 'rally'); if (server === 'me') showPrompt(); }
  // 점수가 난 뒤: 두 선수가 서브 자리로 걸어 들어가고, 둘 다 서야 서브 시작 (수집 모드는 바로)
  sh.ready = false; me.walkBack = ai.walkBack = true;
  if (server === 'me') sh.state = 'serveMe';
  else { sh.state = 'serveAI'; sh.timer = 0.9; }   // 둘 다 제자리에 선 뒤 0.9초 (아래 준비 확인에서 다시 맞춤)
}

const FLAT = new Set(['push', 'drive', 'kill']), FLAT_BAND = [1.15, 1.85];
// 빠른 랠리 속도(12-12 사용자 "관전 모드에서 보면 엄청 빠르게 왔다갔다 — 사람은 그렇게 빨리 반응 못 해, 빠른 랠리라도 조금 늦춰야"):
//   실전 기록 어려움 — 상대가 친 뒤 칠 때까지 0.35초가 안 되면 드라이브 44%·푸시 8%·킬 11%만 받음, 0.35~0.45초 80~90%, 0.45초 넘으면 거의 다.
//   영상: 프로 드라이브·푸시 주고받기 0.30~0.50초(중앙 0.35), 국내 일반부 결승은 그보다 느림 → 게임은 그보다 조금 더 느리게.
//   남색(사람)의 드라이브·푸시 첫 속도를 조금 낮춤(config TECH: 드라이브 45 · 푸시 30)
const ME_V = { drive: 40, push: 28 };
const techV = tech => ME_V[tech] || TECH[tech].v || 0;
// 사람이 받는 공: 상대가 친 뒤 칠 때까지 최소 RT_ME초가 되게 (자동 이동이 가능한 한 늦은 타점을 고르고, 컴퓨터의 빠른 공은 그만큼 느리게)
const RT_ME = 0.47, RT_ME_MIN = 0.44;
// 컴퓨터가 납작한 빠른 공(드라이브·푸시·킬)을 받을 때(스매시 수비는 예전대로 — 영상 0.2~0.45초에 받음): 사람처럼 보고 반응(AI_RT초)하고 라켓을 준비해 AI_TMIN초 뒤부터 침.
//   그보다 빨리 닿는 공은 반사적으로 막기만(공격 못 하고 짧게 막거나 올림)
//   프로 영상 0.30~0.50초(중앙 0.35) → 어려움은 그 정도, 쉬울수록 느리게
const AI_RT = { easy: 0.16, normal: 0.14, hard: 0.1 }, AI_TMIN = { easy: 0.42, normal: 0.35, hard: 0.3 };
function launch(s, hitter, isServe = false) {   // isServe: 서브 표시를 먼저 켜야 받는 쪽 계획(planAI)이 서브 리시브로 알아봄
  mstat.rally++; room.hitN++; { const rl = document.querySelector('#score .rl'); if (rl) rl.textContent = mstat.rally; } emitScore();   // 점수판 아래 '랠리 N'
  sh.kmh = Math.hypot(s.vx, s.vy, s.vz) * 3.6;
  kmhOut(hitter);   // 라켓 화면에 타구 속도
  meServeAt = hitter === 'me' && isServe ? gameT : hitter === 'me' ? null : meServeAt;
  if (hitter === 'ai') aiServeAt = isServe ? gameT : null;   // 2인: 노랑(사람)이 서브 뒤 다시 휘두를 준비 시간
  if (hitter === 'me' || MP2) {   // 사람 선수의 최고 속도 (2인은 선수별)
    const st = MP2 ? mstat.p[hitter] : mstat;
    sh.prevBest = st.maxSpeed; sh.best = sh.kmh > st.maxSpeed && st.hits > 3; st.maxSpeed = Math.max(st.maxSpeed, sh.kmh);
    if (MP2) mstat.maxSpeed = Math.max(mstat.maxSpeed, sh.kmh);
  }
  Object.assign(sh, { x: s.x, y: s.y, z: s.z, vx: s.vx, vy: s.vy, vz: s.vz, lastHitter: hitter, netted: false, trail: [], hist: [], frozen: false, isServe, loose: nextLoose && !isServe, nk: !isServe && Math.abs(s.x - NET_X) < NK.d && (P(hitter).shotKind === 'kill' || (FLAT.has(P(hitter).shotKind) && s.vy < -0.3)), late: null, lateEnd: null, ouT: null, weak: !isServe && !!P(hitter).weakShot }); nextLoose = false;
  if (SIMH) simLog.push({ e: 'hit', t: +gameT.toFixed(2), who: hitter, tech: isServe ? 'serve' : P(hitter).weakShot ? 'weak' : P(hitter).shotKind, late: !isServe && !!P(hitter).lateShot, srv: isServe, x: +s.x.toFixed(2), y: +s.y.toFixed(2), z: +s.z.toFixed(2), ax: +ai.x.toFixed(2), az: +ai.z.toFixed(2), mx: +me.x.toFixed(2), mz: +me.z.toFixed(2), kmh: Math.round(sh.kmh) });   // 측정용(g5)
  if (hitter === 'ai') { sh.state = 'toMe'; planHuman('me'); }
  else if (isHuman('ai')) { sh.state = 'toAI'; planHuman('ai'); }   // 2인: 노랑도 사람 — 남색과 같은 자동 이동·타점 계획(거울)
  else {
    sh.state = 'toAI';
    { const h = homeFor('me'); goTo(me, h.x, h.z); }
    planAI();
  }
}
// 사람 선수(폰 라켓)가 받을 공: 자동 이동으로 칠 자리·칠 시각(sh.idealT)을 정함. side = 받는 쪽, elapsed = 폰 스윙이 늦게 와서 셔틀을 앞으로 돌린 시간
//   1인은 남색만, 2인은 노랑도 (좌표는 planIntercept가 쪽마다 처리, 나머지는 거울)
function planHuman(side, elapsed = 0) {
  const o = P(side), os = other(side), opp = P(os);
  // 내 캐릭터는 자동 이동. 수집 모드면 지시한 기술에 맞는 높이·손 쪽에서 치도록
  const want = COLLECT && prompt ? prompt : null;
  // 이동 모델(게임과 같음): 반응 시간 뒤 출발, 칠 시각에 맞춰 도착. 수집 지시가 있으면 그 기술 높이·손 쪽에서 치도록
  const MM = side === 'me' ? meMv() : MOVE_ME, mvB = elapsed > 0 ? { ...MM, react: Math.max(0, MM.react - elapsed) } : MM;   // 12-16: 남색은 지친 만큼
  const mvMe0 = mvAfterDive(o, mvB), sRec = srvRecT(side), mvMe = sRec > 0 ? { ...mvMe0, tMin: Math.max(mvMe0.tMin || 0, sRec) } : mvMe0;
  let p = want ? planIntercept(sh, side, o, mvMe, 0, BAND[TECH[want.tech].cat], want.side === 'back') : null;
  // 끊어 치는 높이 띠에서 제때 못 닿으면(reachable 아님) 그 계획은 버리고 아래 보통 계획으로 (g3a: 서브 뒤 뜬 리턴에 닿지도 못할 킬 높이를
  //   골라 달려가다 놓쳤음 — 실전 보통 2/3·어려움 2/2, 시뮬 4/4 실점)
  const okP = q => q && q.reachable ? q : null;
  if (!p && !COLLECT && sh.loose) p = okP(planIntercept(sh, side, o, mvMe, 0, [NET_H - 0.05, 1.85]));   // 네트 위로 뜬 공: 높을 때 끊어 네트 킬
  if (!p && !COLLECT && FLAT.has(opp.shotKind)) p = okP(planIntercept(sh, side, o, mvMe, 0, FLAT_BAND));   // 12-12 hd: 못 닿는 가슴 높이 점은 버림(이전: 서브 직후만) — 더 늦게 닿는 점이 있는데도 못 닿는 이른 점을 골라 0.2초 만에 휘둘러야 했음   // 상대의 납작한 공: 가슴 높이에서 끊어 받기
  if (p && p.fb && !want) { const q = planIntercept(sh, side, o, mvMe, 0); if (q && q.reachable && !q.fb) p = q; }   // 끊어 칠 높이에선 셔틀 앞에 서게 되면 떨어지길 기다려 셔틀 뒤에서 (m1)
  if (!p) p = planIntercept(sh, side, o, mvMe, 0, null, !!want && want.side === 'back');
  if (sRec > 0 && !(p && p.reachable)) { const q = planIntercept(sh, side, o, mvMe0, 0); if (q && (q.reachable || !p)) p = q; }   // 서브 직후 여유를 둔 타점이 안 되면 원래대로
  // 반응할 시간: 너무 이른 타점(RT_ME초 안)은 닿는 한 더 늦은 타점으로 (빠른 공을 가슴 높이에서 바로 끊으면 사람이 휘두를 틈이 없음)
  //   12-15 rc: RT_ME로 안 되면 RT_ME_MIN·스매시 하한(FT_SMASH)까지 차례로 — AI는 그 안에 닿는 공만 보내므로(reachFix) 너무 이른 타점(0.3초대)을 고르지 않음
  //   12-16: 킬은 킬 하한(FT_KILL)까지. 납작한 공은 더 늦은 타점도 먼저 가슴 높이(FLAT_BAND)에서 찾음 — 이전엔 여기서 허리 높이로 내려가
  //   가슴 높이 공이 리프트로 바뀌어 빠른 주고받기가 끊겼음 (12-16 사용자 "빠르게 왔다갔다 하는 랠리가 많이 줄었다")
  if (p && p.reachable && p.t < RT_ME && !want && !COLLECT) for (const tm of [RT_ME, RT_ME_MIN, opp.shotKind === 'kill' ? FT_KILL[diffKey] : FT_SMASH.hard]) {
    const M = { ...mvMe, tMin: Math.max(mvMe.tMin || 0, tm) }, q = (FLAT.has(opp.shotKind) && okP(planIntercept(sh, side, o, M, 0, FLAT_BAND))) || planIntercept(sh, side, o, M, 0);
    if (q && q.reachable) { p = q; break; }
  }
  if (p && WATCH && !COLLECT) { const L = mir(side, predictLand(sh)); if (L.net || L.x < -0.15 || Math.abs(L.z) > HALF_W + 0.15) p = null; }   // 관전: 네트에 걸리거나 나가는 공은 그냥 둠 (AI와 같음)
  // AI 짧은 공·스매시: 남색 형편(남는 시간·자세)에 따라 겨우 받아 공격 못 함(me.forced). AI 타구에만 (2인 대전은 두 사람 다 자기 스윙 타이밍으로만 승부)
  // 12-15 rc 사용자 "받을 수 없는 공은 그냥 없게": 원을 지우는 '뚫림'(beat)은 없앰 — AI 공은 늘 원이 뜨고(aiShot이 사람이 닿는 공만 보냄),
  //   제때 휘두르면 맞음. 형편이 나쁘면(남는 시간 < 0.2초, 스매시·킬은 < 0) 겨우 받아 공격 못 함(me.forced: 올리거나 네트로 버팀)만 남김
  const beat = false; o.forced = false;
  if (side === 'me' && !MP2 && p && !COLLECT && !sh.isServe && /^(net|drop|block|smash|kill)$/.test(ai.shotKind || '')) {
    const sl = recvSlack(me, mvMe, 1, predictLand(sh), lastTech, me.contactAt);
    const tM = tiredMe();   // 12-16: 지칠수록 '겨우 받음'이 잦음
    if (sl < (ai.shotKind === 'smash' || ai.shotKind === 'kill' ? TIRED.forcedAtk * tM : 0.2 + TIRED.forced * tM)) me.forced = true;
    if (sh.nk) me.forced = true;   // 12-19 네트 바로 앞 킬은 받아도 겨우 (올리거나 네트로 버팀)
  }
  o.leap = null;
  // 12-16 D2: 몰려서 겨우 닿는 먼 공(2.3m 넘게)은 가끔 몸을 던져 받음 (지칠수록 자주). 원·칠 시각은 그대로, 넘어지면 일어나는 동안 빈 곳이 생김
  const diveIt = side === 'me' && !MP2 && !COLLECT && !drillOn() && p && p.reachable && !sh.isServe && me.forced && Math.hypot(p.x - o.x, p.z - o.z) >= ME_DIVE.dist && Math.random() < ME_DIVE.p0 + ME_DIVE.pT * tiredMe();
  if (p) { sh.idealT = beat ? null : gameT + p.t; goTo(o, p.sx, p.sz, gameT + mvMe.react, gameT + p.t + arriveCarry(p, MOVE_ME)); if (!beat) setLeap(o, p, sh.idealT); } else sh.idealT = null;
  if (!p && want) {   // 수집 모드: 칠 지점을 못 찾으면 바닥에 닿기 직전을 칠 시점으로
    const L = predictLand(sh);
    if (!L.net && L.x < NET_X) { sh.idealT = gameT + Math.max(0.2, L.t - 0.12); me.tx = clamp(L.x - 0.6, -1.3, 5.9); me.tz = L.z + (want.side === 'back' ? 0.4 : -0.45); me.hitPt = { x: L.x, y: 0.4, z: L.z }; }
  }
  o.hitPt = p && !beat ? { x: p.x, y: p.y, z: p.z } : null; o.contactAt = null; o.diveDone = false; o.saveDive = false; o.diveAt = null; o.diveMin = 0;
  // 뛰어서는 안 닿는 공: 남색 선수도 몸을 던져 받으러 감 (AI와 같은 방식). 칠 시각은 다이빙 타점, 스윙 타이밍이 맞으면 받아 넘김
  //   관전 모드는 자동 스윙이라 AI와 같은 확률(diveSave)로만 몸을 던짐
  if (diveIt) {
    sh.idealT = gameT + p.t; o.saveDive = true; o.diveDone = true; o.forced = true; o.diveMin = DIVE_SAVE_MIN;
    o.diveAt = Math.max(gameT + mvMe.react, sh.idealT - 0.31); o.diveTo = { x: p.x, z: p.z };
    const dx = o.x - p.x, dz = o.z - p.z, dd = Math.hypot(dx, dz) || 1;
    goTo(o, p.x + dx / dd * 1.9, p.z + dz / dd * 1.9, gameT + mvMe.react, o.diveAt);   // 셔틀 1.9m 앞에서 몸을 던짐
  } else if (!COLLECT && p && !beat && !p.reachable && p.dive && !o.dive && (!watchModel() || Math.random() < MOVE_ME.diveSave)) {
    const q = p.dive;
    sh.idealT = gameT + q.t; o.hitPt = { x: q.x, y: q.y, z: q.z }; o.saveDive = true; o.diveDone = true;
    o.diveAt = Math.max(gameT + mvMe.react, sh.idealT - 0.34); o.diveTo = { x: q.x, z: q.z };
    goTo(o, q.sx, q.sz, gameT + mvMe.react, o.diveAt);
  }
  // 머리 위로 넘어가는 높은 공: 앞 타점 뒤로 늦게 쳐도 되는 구간 (수집 모드·다이빙·못 닿는 공은 없음)
  sh.late = null; sh.lateEnd = null; sh.ouT = null; o.planPt = o.hitPt;
  if (p && !beat && p.reachable && !COLLECT && !o.saveDive) {
    // 12-15 rg: 모든 공에서 바닥 직전까지 (hi: 예전 '늦은 오버헤드' 조건을 채우는 높은 공 — 관전 모드가 일부러 물러나 칠 확률에만 씀)
    const lt = planLate(sh, side, o, mvMe, p, false, { all: true }), ltHi = planLate(sh, side, o, mvMe, p);
    if (lt) { sh.late = { t1: gameT + lt.t1, y1: lt.y1, press: !!(p.leap || p.fb || p.late), hi: !!(ltHi && ltHi.t1 - p.t >= LATE_SPLIT + 0.08), pts: lt.pts.map(q => ({ ...q, t: gameT + q.t })) }; sh.lateEnd = sh.late.t1; }
  }
  if (sh.idealT !== null && !COLLECT) {   // 원 색이 바뀌는 시각(판정과 같은 규칙: 판정 높이 = 앞 타점 높이 → 늦을수록 실제 셔틀 높이)
    const baseY = o.hitPt ? o.hitPt.y : sh.y;
    if (baseY < OU_Y) sh.ouT = sh.idealT - 30;
    else if (sh.late) {
      let pq = { t: sh.idealT, y: baseY };
      for (const q of sh.late.pts) {
        const yE = baseY + (q.y - baseY) * lateW(q.t - sh.idealT);
        if (yE < OU_Y) { const yP = pq.y, k = clamp((yP - OU_Y) / Math.max(1e-3, yP - yE), 0, 1); sh.ouT = pq.t + (q.t - pq.t) * k; break; }
        pq = { t: q.t, y: yE };
      }
    }
  }
  sh.land = predictLand(sh); sh.launchT = gameT;
  if (SIMH && side === 'me') simLog.push({ e: 'in', tech: sh.isServe ? 'serve' : opp.shotKind, ring: sh.idealT !== null, ft: sh.idealT !== null ? +(sh.idealT - gameT).toFixed(2) : null, reach: !!(p && p.reachable), beat, y: p ? +p.y.toFixed(2) : null, rc: sh.idealT === null ? null : sh.ouT === null ? 'g' : sh.ouT <= sh.idealT ? 'o' : 'go' });   // 측정용: 남색 쪽으로 온 공 — 원이 뜨는지, 칠 때까지 시간
  if (want) { showPrompt(); want.idealAt = p ? Date.now() + p.t * 1000 : null; want.hit = p ? { x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2) } : null; }
  { const h = homeFor(os); goTo(opp, h.x, h.z); }
  // 상대가 칠 때 스플릿 스텝: 치기 0.25초 전부터 칠 때까지 속도를 줄임 (영상: 상대 타구 0.15초 전 속도 최소 ≈0.65m/s)
  if (sh.idealT !== null) { opp.splitFrom = sh.idealT - 0.25; opp.splitTo = sh.idealT; }
  // 미리 움직이기(AI만, 영상: 상대가 치기 약 0.2초 전에 첫발): 내 타점·자세를 보고 올 만한 공 쪽으로 먼저 출발.
  //   공의 실제 방향은 모름(내가 휘둘러야 정해짐) — 상황만 보고 짐작하므로 틀리면 손해. 쳐진 뒤엔 planAI가 실제 공으로 다시 계획
  if (!isHuman(os) && sh.idealT !== null && me.hitPt) {
    const lead = aiDiff().mv.antic || 0, hp = me.hitPt, h = homeFor('ai');
    let rx = h.x, rz = h.z;
    if (hp.y > 2.0 && hp.x < NET_X - 2.5) { rx = h.x + 0.35; rz = h.z + hp.z * 0.25; }        // 뒤쪽 높은 공 → 스매시·클리어 대비 뒤로, 직선 쪽
    else if (hp.x > NET_X - 2.2 && hp.y < 1.4) { rx = h.x - 0.7; rz = h.z + hp.z * 0.3; }      // 네트 앞 낮은 공 → 네트샷 대비 앞으로
    else if (hp.x > NET_X - 2.2 && hp.y >= NET_H + 0.2) { rx = h.x + 0.3; rz = h.z; }          // 네트 앞 뜬 공 → 푸시·킬 대비 물러나 낮춤
    else rz = h.z + hp.z * 0.2;                                                                  // 중간: 드라이브 직선 쪽으로 약간
    // g5: 이 상황에서 남색이 늘 앞으로 떨어뜨리면(또는 늘 높고 깊게 치면) 그쪽으로 미리 (읽은 만큼)
    const rd = ai.read = readGuess(readKey(hp, readNow()));
    if (rd) rx += -rd.front * 2.0 + rd.deep * 0.5;
    if (lead > 0) { goTo(ai, clamp(rx, NET_X + 1.2, COURT - 0.6), clamp(rz, -HALF_W + 0.6, HALF_W - 0.6), sh.idealT - lead); ai.splitTo = sh.idealT - lead; ai.splitFrom = Math.min(ai.splitFrom, ai.splitTo - 0.12); }
  }
}

// 홈(기다리는 자리): 영상 트래킹 결과 — 상대가 뒤쪽에서 치면 0.25m 더 뒤, 네트 가까이면 0.15m 앞,
// 좌우는 상대 위치의 0.25배만큼 같은 쪽으로 (직선으로 오는 공 대비)
function homeFor(who) {
  const H = who === 'me' ? ME_HOME : AI_HOME, opp = who === 'me' ? ai : me, sgn = who === 'me' ? 1 : -1;
  const oppD = who === 'me' ? COURT - opp.x : opp.x;   // 상대가 자기 베이스라인에서 얼마나 앞에 있나
  let dd = oppD < 1.8 ? -0.25 : oppD > 4.0 ? 0.15 : 0;
  // 방금 납작하고 빠른 공(드라이브·푸시)을 쳤으면 물러나지 않고 앞에서 다음 공을 노림 (영상: 그런 공 뒤 상대가 칠 때 위치 3.4m, 다른 공 뒤 2.7m)
  //   네트 앞에 짧게 떨어뜨린 공(헤어핀·드롭·블록) 뒤에도 네트 쪽에 남아 다음 네트 싸움을 준비 (영상: 네트샷 → 받아치기 0.3초, 물러날 틈이 없음)
  if (sh.lastHitter === who) {
    const hv = Math.hypot(sh.vx, sh.vz);
    // 남색(사용자 선수, 자동 이동)은 스매시·네트샷 뒤 더 앞으로: 12-12 실전 — 짧게 친 뒤 x≈3.0으로 물러나 AI 헤어핀(어려움 0.86초)을
    //   28% 못 닿았고(닿는 비율: x 3.0 → 49%, 3.5 → 81%, 4.0 이상 → 100%), 스매시 뒤 블록에도 못 닿았음("내가 칠 수밖에 없게 되면 안 돼")
    const hum = isHuman(who);   // 사람 선수(남색, 2인이면 노랑도)는 같은 규칙
    if (hv > 22 && Math.abs(sh.vy) < 0.3 * hv) dd += 0.5;
    else if (hv > 22 && sh.vy < -0.15 * hv) dd += hum ? 1.2 : 0.5;   // 방금 스매시: 블록이 짧게 올 것 → 앞으로 따라 들어가 네트 킬 준비 (영상 스매시 → 블록 → 네트 킬)
    else if (hv < 22) { const L = predictLand(sh); if (!L.net && Math.abs(L.x - NET_X) < 2.3) dd += hum ? 1.7 : diffKey === 'easy' ? 0.9 : 1.3; else if (hum && sh.isServe && Math.abs(L.x - NET_X) < 3.2) dd += 1.3; }   // 숏 서브 뒤엔 앞쪽(네트에서 2.7m)에 서서 리턴을 기다림 (g3a: 홈 2.7m까지 물러나 네트 앞·뜬 리턴에 늦었음)   // AI도 자기 드롭·헤어핀 뒤 0.9m 앞으로(12-12 g2: 0.3m면 뒤에 남아 내 대각 헤어핀에 못 닿음)
  }
  // 12-16: 남색이 네트 위로 뜬 공(뜬 헤어핀·블록)을 보냈으면 앞으로 다가서지 않고 물러나 킬에 대비 — 네트 앞(4.4m)에 서 있으면
  //   빠른 킬은 0.36초 안에 닿아서(FT_KILL) 늘 느려져 왔음 (12-16 사용자 "상대 네트킬이 너무 느리다")
  if (who === 'me' && !MP2 && sh.lastHitter === 'me' && sh.loose) dd = Math.min(dd, KILL_BRACE);
  if (who === 'ai' && !isHuman('ai') && diffKey === 'easy') dd += 0.5;
  // 보통 AI는 자기 클리어·리프트(높고 깊은 공) 뒤 0.3m 더 앞에서 기다림: 남색이 뒤에서 드롭으로 받아칠 것을 내다봄 (g3: 클리어 뒤 내 드롭 득점 62%)
  if (who === 'ai' && !isHuman('ai') && diffKey === 'normal' && sh.lastHitter === 'ai' && (ai.shotKind === 'clear' || ai.shotKind === 'lift')) dd += 0.3;   // 쉬움 AI는 미드 코트 쪽에 서서 짧은 공(드롭·헤어핀)을 덜 놓침 (12-12 g2: 쉬움 랠리 6.6타, 내 헤어핀·드롭 44%가 득점)
  return { x: H.x + sgn * dd, z: clamp(opp.z * 0.25, -0.6, 0.6) };
}

// 12-12 hd: 못 받는 공(원 없음)·사람이 반응 못 할 빠른 공을 줄인 대신, 어려울수록 코스를 더 정확하고 넓게(구석으로)·범실을 조금 덜 (config DIFF 덮어씀)
const AIM_HD = { easy: {}, normal: { aimErr: 0.1, spread: 1.05 }, hard: { aimErr: 0.05, spread: 1.12, miss: 0.002 } };   // 12-15 rc: 어려움 헛스윙 0.004 → 0.002 (AI가 더 많이 받아 냄)
const aiDiff = () => pmDiff({ ...DIFF[diffKey], ...AIM_HD[diffKey] });
// 스토리 모드 상대 성향(PM): 이동 속도·첫발·팔 길이·코스 흩어짐 (mv는 새 객체로, config 표는 그대로)
function pmDiff(d) {
  const m = PM(); if (!m) return d;
  const k = m.spd || 1, mv = d.mv;
  if (mv) d.mv = { ...mv, vF: mv.vF * k, vB: mv.vB * k, vS: mv.vS * k, acc: mv.acc * k, dec: mv.dec * k, vMin: mv.vMin * k, vRec: mv.vRec * k, react: Math.max(0.02, mv.react + (m.rt || 0)), reach: mv.reach.map(r => r + (m.reach || 0)) };
  if (m.aim) { d.aimErr = (d.aimErr || 0) * m.aim + (m.aim > 1 ? 0.25 * (m.aim - 1) : 0); d.spread = d.spread * Math.min(1, 1 / m.aim + 0.1); }
  return d;
}
const pmDef = () => (PM() && PM().def) || 1;   // 못 받을 확률 배율 (내 스매시·헤어핀·드롭)
const NET_EXTRA = { easy: 0.6, normal: 0.5, hard: 0.55 };   // 12-15 rc: 어려움 0.35 → 0.55 (AI가 더 많이 받아 냄 — 랠리를 길게)   // 12-12 hd: 보통 0.4 → 0.5   // g4: 보통 0.25 → 0.4   // 내 헤어핀을 받을 때 AI가 더 뻗는 거리(m, 낮은 공 reach·런지)
// 내 스매시를 AI가 못 받는 확률: 난이도 기본값 × 타이밍(어긋날수록 낮음) × 방향(옆줄 쪽·몸 쪽) × 가파름(네트 가까이서 칠수록)
//   목표(12-12 사용자): 잘 친 스매시가 어려움에서 25~35% 점수(바로 위너 + 받아도 범실), 쉬울수록 더
let smashQ = null;
const SMASH_BEAT = { easy: 0.12, normal: 0.1, hard: 0.035 };   // 12-15 rc: 어려움 0.07 → 0.035 (사람 쪽 원 없는 공을 없앤 만큼 AI 수비를 단단하게)   // 12-12 hd: 보통 0.33 → 0.1, 어려움 0.22 → 0.07 (사람 쪽 못 받는 공을 줄인 만큼 AI도 덜 뚫림)
function smashBeat(q) {
  const tq = clamp(1 - (Math.abs(q.dt) - 0.05) / 0.12, 0.25, 1);
  const place = Math.abs(q.z) >= 1.8 ? 1.2 : Math.abs(q.z - q.aiZ) < 0.5 ? 1.1 : 0.8;
  const steep = q.x >= 3.5 ? 1.15 : q.x < 1.8 ? 0.75 : 1;
  return SMASH_BEAT[diffKey] * pmDef() * tq * place * steep * (q.vK || 1) ** 2;   // 늦은(느린) 스매시는 덜 뚫음
}
// ---- 받는 쪽 형편(12-12 사용자 "헤어핀·드롭 성공률은 상대 위치와 자세에 따라 달라야"): 남는 시간 = 떨어지기 직전까지 − (반응 + 런지 자리까지 이동 + 자세 회복)
//   자세: 다이빙 뒤 일어나는 중이면 그 시간, 방금 스매시·킬을 쳤으면 0.15초(점프 스매시 0.25초) 더 걸림. 뒤로 달리던 중이면 travelTime이 멈추는 시간을 더함
//   남는 시간이 있으면(≥ −0.05초) 늘 받고(0.2초 안이면 겨우 받아 공격 못 함), 모자랄수록 못 받거나(BEAT) 겨우 받아 공격 못 함(올리거나 네트로 버팀)
function recvSlack(o, P, f, land, ownKind, ownAt, jumped = false) {
  const dx = land.x - o.x, dz = land.z - o.z, L = Math.hypot(dx, dz) || 1, r = Math.min(L, P.lunge || P.reach[0]);
  let need = P.react + travelTime(P, f, o, dx - dx / L * r, dz - dz / L * r) + downLeft(o);
  if ((ownKind === 'smash' || ownKind === 'kill') && ownAt != null && gameT - ownAt < 0.9) need += jumped ? 0.25 : 0.15;
  return land.t - 0.08 - need;
}
const TOUCH_BEAT = { easy: 0.12, normal: 0.06, hard: 0.08 };   // 12-15 rc: 어려움 0.3 → 0.08   // 12-12 hd: 쉬움 0.15 → 0.12, 보통 0.2 → 0.06, 어려움 0.65 → 0.3   // g3: 보통 0.4 → 0.3, g4: → 0.2 + 받는 쪽 상태(recvStateK). 실제 경기 분석: 짧은 공 바로 득점 약 11%   // 남는 시간 −0.55초에서 못 받을 확률 (받는 쪽 난이도: AI가 받을 땐 AI 난이도, 남색은 MOVE_ME)
const touchBeat = (sl, k) => clamp((-0.05 - sl) / 0.5, 0, 1) * k;
// g4 받는 쪽 상태(실제 경기 분석: 네트·드롭 위너 14개 모두 받는 쪽이 앞으로 달려들거나 늦었을 때 — 네트 앞에 자리 잡고 선 상대에겐 0개,
//   받아 넘긴 짧은 공의 41%는 뒤쪽에 있던 선수가 받음): 앞에 서 있으면 거의 다 받고, 뒤쪽은 대개 받고, 달려드는 중·물러나는 중·일어나는 중엔 잘 뚫림
function recvStateK(o, land) {
  const vx = o.vx || 0, vz = o.vz || 0, dn = Math.abs(o.x - NET_X), dx = land.x - o.x, dz = land.z - o.z, D = Math.hypot(dx, dz) || 1, tow = (vx * dx + vz * dz) / D;
  if (o.dive || downLeft(o) > 0) return RECV_K.late;
  if (Math.abs(tow) > 0.8) return RECV_K.late;
  if (dn > 4.0) return RECV_K.deep;
  if (dn < 2.3 && Math.hypot(vx, vz) < 1.0) return RECV_K.front;
  return RECV_K.mid;
}
const RECV_K = { front: 0.08, mid: 1.0, late: 1.3, deep: 0.45 };
const touchBeatAt = (sl, k, o, land) => Math.min(0.95, touchBeat(sl, k) * recvStateK(o, land));
// 헤어핀 궤적(12-12 사용자 "헤어핀이 네트 위에서 수직으로 떨어지는 게 많아 — 그냥 못 받음"): 이전엔 네트 0.3~1.1m 너머(남색 0.62m)를 노려
//   테이프 위 0.3~0.8m까지 떠서 네트 바로 너머로 거의 수직 낙하. 이제 보통은 0.8~1.3m 너머로 꼭대기를 낮게(각도 몇 개 중 꼭대기가 가장 낮은 것) → 앞으로 흘러가며 떨어짐.
//   tight(네트에 바짝, 0.4~0.55m): 친 쪽이 자세가 좋고 받는 쪽이 자리를 비웠을 때만
function netShot(from, tz, tight, clr = 0.04) {
  const sx = from.x < NET_X ? 1 : -1, D = tight ? rand(0.4, 0.55) : rand(0.8, 1.3), tgt = { x: NET_X + sx * D, z: tz };
  let best = null, bt = Infinity;
  for (const a of [0, 8, 16, 24, 32]) { const s = solveShot(from, tgt, a, clr), p = predictLand(s); if (p.net) continue; if (p.top < bt) { bt = p.top; best = s; } }
  return best || solveShot(from, tgt, 20, clr);
}
// g5 체력(사용자 "랠리가 이어질수록 체력이 딸리니 멀리 보냈다 가까이 떨어뜨리면 못 쫓아가는 건 이해할 수 있어 — 초반엔 너무 빨리 끝나지 않게"):
//   선수마다 체력 0~1. 달린 거리·전력 질주·앞뒤 방향 바꾸기(옆보다 비쌈)·런지·다이빙으로 줄고, 점수 사이에 회복, 랠리 중 거의 서 있을 때 조금 회복.
//   체력이 낮을수록 최고 속도·가속·반응·홈 복귀가 느리고(갓 시작한 랠리는 조금 더 빠름), 짧은 공(헤어핀·드롭)을 놓치기 쉽고, 몰린 리턴이 뜨거나 범실이 늘어남.
//   12-16 사용자 "내 캐릭터도 같이 지쳐가야 될 거 같아, 느려지거나 범실도 생기고 (안 그러면 1점에 60타씩)": 1인 남색도 지침.
//     AI만 지치면 버티기만 해도 이겨서 랠리가 끝없이 길어졌음. 2인·온라인의 사람, 라켓 시험, 수집 모드는 안 지침
const FATIGUE_SIDES = { me: true, ai: true };
// AI: drain = 같은 움직임에 줄어드는 양 배율(어려움일수록 지구력 좋음), rest = 점수 사이 회복 (12-16: 1·0.9 → 0.6, 체력이 점수를 넘어 이어지게)
const FAT = { easy: { drain: 0.5, rest: 0.6 }, normal: { drain: 0.42, rest: 0.6 }, hard: { drain: 0.32, rest: 0.6 } };
// 남색(12-16 사용자): drain 배율, 칠 때마다(hit), 몰려서 겨우 받거나 몸을 던질 때 더(hard), 공이 살아 있지 않을 때 초당 회복(idle, AI도 같음)
const FAT_ME = { drain: 0.45, hit: 0.015, hard: 0.04 }, FAT_IDLE = 0.06;
// 지친 정도 t = (0.75 − 체력) / 0.5 를 0~1로. 남색이 지치면: 이동 ×(1 − 0.06t), 홈 복귀 ×(1 − 0.3t), 첫발 +0.04t초,
//   '겨우 받음'(몰림) 기준 0.2 + 0.25t초(스매시·킬은 0.15t), 떨어지는 곳 흩어짐 +0.3t m, 리프트·클리어 0.8t m 짧게,
//   범실(네트·아웃) 0.05·t·(0.6 + 0.8·타이밍 어긋남) — 판정 창은 그대로 (12-16 사용자)
const TIRED = { full: 0.75, span: 0.5, mv: 0.06, rec: 0.3, react: 0.04, forced: 0.25, forcedAtk: 0.15, scatter: 0.3, short: 0.8, err: 0.05, errOut: 0.4 };
const AI_TIRED_ERR = 0.8;   // AI 범실 배율 (1 + 0.8·지침) — 이전 0.5
const stam = { me: 1, ai: 1 }, fatRev = { me: 0, ai: 0 };
const lab = () => (drill && drill.on ? drill : tut && tut.on ? tut : null);   // 라켓 시험 또는 튜토리얼 (둘 다 공을 기계처럼 보내고 점수는 없음)
const drillOn = () => !!lab();
const fatOn = side => !!FATIGUE_SIDES[side] && !COLLECT && !drillOn() && (side === 'me' ? !MP2 : !isHuman(side));
const tiredMe = () => fatOn('me') ? clamp((TIRED.full - stam.me) / TIRED.span, 0, 1) : 0;   // 0 쌩쌩 ~ 1 녹초
// 남색 이동 모델: 계획(planHuman), 닿는지 확인(reachFix), 실제 이동 모두 이것 하나 — 지쳐도 AI 공은 늘 원이 뜨고 닿음
function meMv() {
  const t = tiredMe(); if (!t) return MOVE_ME;
  const k = 1 - TIRED.mv * t;
  return { ...MOVE_ME, vF: MOVE_ME.vF * k, vB: MOVE_ME.vB * k, vS: MOVE_ME.vS * k, vRec: MOVE_ME.vRec * (1 - TIRED.rec * t), react: MOVE_ME.react + TIRED.react * t };
}
const stmPair = () => [+stam.me.toFixed(2), +stam.ai.toFixed(2)];   // 경기 기록용 [남색, AI]
function fatMv(side, mv) {   // 체력만큼 이동 능력: 1 → ×1.06(갓 시작), 0.6 → ×0.99, 0.3 → ×0.93
  if (!fatOn(side) || !mv) return mv;
  const st = stam[side], k = 0.88 + 0.18 * st;
  return { ...mv, vF: mv.vF * k, vB: mv.vB * k, vS: mv.vS * k, acc: mv.acc * k, dec: mv.dec * k, vMin: mv.vMin * k, vRec: mv.vRec * (0.7 + 0.35 * st), react: mv.react + (1 - st) * 0.06 };
}
function fatDrain(side, amt) { if (fatOn(side)) stam[side] = Math.max(0.1, stam[side] - amt * (side === 'me' ? FAT_ME.drain : FAT[diffKey].drain * ((PM() && PM().fat) || 1))); }
function fatTick(dt) {
  for (const side of ['me', 'ai']) {
    if (!fatOn(side)) { stam[side] = 1; continue; }
    const o = P(side), v = Math.hypot(o.vx || 0, o.vz || 0), live = sh.state === 'toMe' || sh.state === 'toAI';
    if (!live) { stam[side] = Math.min(1, stam[side] + FAT_IDLE * dt); continue; }   // 12-16: 점수 사이 숨 고르기
    fatDrain(side, (0.012 * v + 0.004 * Math.max(0, v - 3) ** 2) * dt);            // 달린 거리 + 전력 질주
    const fb = Math.abs(o.vx || 0) > 1.2 ? Math.sign(o.vx) : 0;                     // 앞뒤(네트 방향) 방향 바꾸기
    if (fb && fatRev[side] && fb !== fatRev[side]) fatDrain(side, 0.04);
    if (fb) fatRev[side] = fb;
    if (v < 0.4) stam[side] = Math.min(1, stam[side] + 0.015 * dt);                 // 높은 공이 날아가는 동안 서서 숨 고르기
  }
}
const fatRest = () => { for (const side of ['me', 'ai']) { stam[side] = Math.min(1, stam[side] + FAT[diffKey].rest); fatRev[side] = 0; } };   // 점수 사이
// 짧은 공을 못 받을 확률 배율: 갓 시작한 랠리(체력 가득)는 0.3배, 체력 절반 1배, 지치면 1.3배까지
const fatTouch = side => fatOn(side) ? clamp(0.3 + 1.4 * (1 - stam[side]), 0.3, 1.3) : 1;

// g5 AI가 사람의 버릇을 읽음 (사용자 "롱서브 하고 앞에 드롭샷 하면 무조건 이김 — 필승법은 막아야"): 비슷한 상황(내 타점 앞·미드·뒤 × 높이,
//   내 서브 직후 첫 타구는 따로)에서 남색이 고른 구질(앞으로 떨어뜨림·높고 깊게·세게 내리침·납작하게)을 최근일수록 무겁게 기억하고(같은 상황 한 번마다 ×0.8,
//   시간이 지나면 90초에 1/e로 잊음), 같은 구질이 되풀이되면 AI가 미리 그쪽으로 움직이고(planHuman) 그 공을 더 잘 받음(planAI).
//   어려움은 많이, 쉬움은 조금. 섞어 치면 읽히지 않고, 읽힌 쪽 반대로 치면 오히려 빈 곳이 생김. AI 쪽만 (2인·온라인의 사람 노랑에는 안 씀)
const READ_K = { easy: 0.35, normal: 1.0, hard: 1.0 };
const readMem = new Map(); let readAt = 0;
// 상황 = [서브 직후] + 칠 자리(뒤·미드·앞) + 높이 + AI 형편(o: AI가 뒤쪽·뒤로 가는 중·일어나는 중·방금 높고 깊게 침 — 빈 앞을 노리기 좋은 때)
const aiOpen = () => ai.x > NET_X + 4.2 || (ai.vx || 0) > 0.5 || (ai.tx ?? ai.x) - ai.x > 0.8 || downLeft(ai) > 0 || /clear|lift/.test(ai.shotKind || '');   // 뒤로 갈 자리(tx)가 0.8m 넘게 뒤여도
const readKey = (hp, afterSrv) => (afterSrv ? 'S' : '') + (hp.x < NET_X - 3.3 ? 'B' : hp.x > NET_X - 2.2 ? 'F' : 'M') + (hp.y >= 1.9 ? 'h' : hp.y >= 1.1 ? 'm' : 'l') + (aiOpen() ? 'o' : '');
const readCls = t => /drop|hairpin/.test(t) ? 'front' : /clear|lift/.test(t) ? 'deep' : /smash|kill/.test(t) ? 'atk' : 'flat';
function readDecay() { const k = Math.exp(-Math.max(0, gameT - readAt) / 90); readAt = gameT; for (const m of readMem.values()) for (const c in m) m[c] *= k; }
// 기억은 세 단계: 그 상황 그대로(예: 서브 직후·뒤쪽·높은 공) · 칠 자리만(뒤·미드·앞) · 전체 — 좁을수록 무겁게(1 · 0.8 · 0.6)
const readKeys = key => { const o = key.endsWith('o') ? 'o' : ''; return [key, 'Z' + key.replace('S', '')[0] + o, 'A' + o]; };
function readNote(key, tech) {
  readDecay();
  for (const k of readKeys(key)) {
    const m = readMem.get(k) || { front: 0, deep: 0, atk: 0, flat: 0 };
    for (const c in m) m[c] *= 0.8;
    m[readCls(tech)] += 1; readMem.set(k, m);
  }
}
function readGuess(key) {   // { front, deep }: 0(안 읽힘) ~ READ_K(확실히 읽힘)
  readDecay(); const K = READ_K[diffKey], g = { front: 0, deep: 0 };
  readKeys(key).forEach((k, i) => {
    const m = readMem.get(k); if (!m) return;
    const n = m.front + m.deep + m.atk + m.flat, w = [1, 0.8, 0.6][i] * Math.min(1, n / 3);
    for (const c of ['front', 'deep']) g[c] = Math.max(g[c], K * w * clamp(((m[c] + 0.3) / (n + 1.2) - 0.4) / 0.4, 0, 1));
  });
  return g.front > 0 || g.deep > 0 ? g : null;
}
const readNow = () => mstat.rally === 2 && server === 'me';   // 내 서브 → AI 리턴 → 지금 칠 공(서브 직후 첫 타구)
const LIFT_BACK = 3.35;   // 네트 → 하프 라인(앞쪽 하프 끝)
function planAI(elapsed = 0) {
  const d = aiDiff();
  const land = predictLand(sh);
  const ownAt = ai.contactAt, ownJump = ai.jumpy;   // 방금 AI가 친 공(스매시 뒤 자세 회복)
  ai.hitAt = null; ai.contactAt = null; ai.diveAt = null; ai.jumpy = false; ai.pre = null; ai.killAt = null; ai.diveMin = 0; ai.leap = null; ai.saveDive = false; ai.stretch = 0; ai.late = false; ai.reachAdd = 0; ai.lateHit = false;
  if (land.net || land.x < NET_X) return;
  if (!COLLECT && (land.x > COURT + 0.15 || Math.abs(land.z) > HALF_W + 0.15 || (sh.isServe && !inServiceCourt(land.x, land.z, 'me')))) { ai.tx = AI_HOME.x; ai.tz = 0; return; } // 아웃은 그냥 둠 (수집 모드는 계속 받아 줌)
  // elapsed: 폰 스윙이 늦게 도착해 셔틀을 앞으로 돌린 시간 — AI는 실제 타구 순간부터 반응한 것으로 침
  // 내 드롭: 예전엔 대부분(63/78) 아예 못 받아 드롭이 그냥 득점이었음 → 몸을 뻗어 겨우 받게(대개 짧게 뜸) 해서 '드롭 → 짧은 공 → 빈 곳에 스매시' 흐름을 만듦
  // 서브 받기: 상대가 서브를 못 받는 건 말이 안 됨 (12-11 사용자) → 리시브는 손이 더 닿고 놓치지 않음 (자체 대전: 내 서브 69개 중 14개를 못 받음)
  const srvRecv = !COLLECT && sh.isServe; ai.srvRecv = srvRecv;
  // 내 헤어핀도(12-12 실전 보통: AI가 내 헤어핀 77%만 받음, 받지 못한 6개 중 4개는 네트에 바짝 붙은 0.8~1.0초 헤어핀) 난이도별로 손을 더 뻗어 받음
  const netIn = !COLLECT && lastTech === 'hairpin' ? NET_EXTRA[diffKey] : 0;
  const mvB = !COLLECT && (lastTech === 'drop' || srvRecv) && d.mv ? { ...d.mv, reach: d.mv.reach.map(r => r + 0.45), lunge: d.mv.lunge + 0.35, diveSave: 0.6 }
    : netIn && d.mv ? { ...d.mv, reach: d.mv.reach.map((r, i) => i ? r : r + netIn), lunge: d.mv.lunge + netIn * 0.7 } : d.mv;
  // 12-15 rc: 내 리프트·클리어는 셔틀이 내려오는 뒤쪽 하프(네트에서 LIFT_BACK 넘게)에서만 침 — 앞쪽에서 끊는 장면 0 (physics.js planMove의 lb).
  //   짧게 떨어지는 리프트는 떨어지는 곳 0.4m 앞까지
  const liftIn = !COLLECT && !srvRecv && !sh.weak && (lastTech === 'lift' || lastTech === 'clear');   // 색과 다른 스윙으로 약하게 뜬 공(sh.weak)은 쉬운 공 — 앞에서 바로 내리꽂아도 됨
  //   그래도 앞쪽 하프에 떨어지는 짧은 리프트는 머리 아래(1.6m)로 내려온 뒤에만 침 — 앞에서 머리 위로 내리꽂는 장면이 없게
  const lbD = land.x - NET_X - 0.4, mvL = liftIn && mvB ? { ...mvB, lb: Math.max(0.8, Math.min(LIFT_BACK, lbD)), lbY: lbD < LIFT_BACK ? 1.6 : null } : mvB;
  const mv = mvAfterDive(ai, fatMv('ai', mvL && elapsed > 0 ? { ...mvL, react: Math.max(0, mvL.react - elapsed) } : mvL));
  // 납작한 공(푸시·드라이브)은 떨어지기 전에 가슴 높이에서 끊어 받음 → 다시 납작하게 되받는 빠른 주고받기 (자체 대전: 납작→납작 5.6%)
  const flatIn = !COLLECT && FLAT.has(lastTech);
  // 납작한 빠른 공(드라이브·푸시·킬)은 사람처럼 반응(AI_RT)하고 AI_TMIN초 뒤 타점부터. 그 안에만 닿으면 반사적으로 막기만(reflex → 몰린 리턴)
  const fastIn = !COLLECT && !srvRecv && flatIn, mvF = fastIn && mv ? { ...mv, react: Math.max(mv.react, AI_RT[diffKey]), tMin: Math.max(mv.tMin || 0, AI_TMIN[diffKey]) } : mv;
  const hiK = M => { const q = planIntercept(sh, 'ai', ai, M, 0, KILL_BAND); return q && q.reachable ? q : null; };   // 12-16: 뜬 공은 되도록 높을 때 (빠른 킬은 네트보다 꽤 높아야 칠 수 있음)
  const planF = M => (!COLLECT && sh.loose && (hiK(M) || planIntercept(sh, 'ai', ai, M, 0, [NET_H - 0.05, 1.85]))) || (flatIn && planIntercept(sh, 'ai', ai, M, 0, FLAT_BAND)) || planIntercept(sh, 'ai', ai, M);   // 뜬 공: 높을 때 끊어 네트 킬
  let p = planF(mvF), reflex = false;
  if (fastIn && mv && !(p && p.reachable)) { const q = planF({ ...mv, react: Math.max(mv.react, AI_RT[diffKey]) }); if (q && q.reachable) { p = q; reflex = true; } }
  if (p && p.fb && (sh.loose || flatIn)) { const q = planIntercept(sh, 'ai', ai, reflex ? { ...mv, react: Math.max(mv.react, AI_RT[diffKey]) } : mvF); if (q && q.reachable && !q.fb) p = q; }   // 끊어 칠 높이에선 셔틀 앞에 서게 되면 떨어지길 기다려 셔틀 뒤에서 (m1)
  if (SIMH && (lastTech === 'drop' || lastTech === 'hairpin') && (!p || !p.reachable)) simLog.push({ e: 'nr', tech: lastTech, ax: +ai.x.toFixed(2), az: +ai.z.toFixed(2), vx: +(ai.vx || 0).toFixed(2), lx: +land.x.toFixed(2), lz: +land.z.toFixed(2), lt: +land.t.toFixed(2), down: +downLeft(ai).toFixed(2), last: ai.shotKind, dive: !!(p && p.dive) });   // 측정용(g5c)
  // g5 체력: 아직 쌩쌩하면(체력 0.5 이상) 못 닿을 공도 한 발 더 빨리·멀리 몸을 날려 겨우 받아 냄(받은 공은 공격 못 하고 올리거나 네트로 버팀).
  //   랠리 초반에 짧은 공 하나로 끝나지 않게 — 지칠수록 이 여유가 사라져 앞뒤로 흔든 공을 못 쫓아감
  let scr = false; ai.reachAdd = 0;
  if ((!p || !p.reachable) && !srvRecv && fatOn('ai') && mv) {
    const b = clamp((stam.ai - 0.5) / 0.5, 0, 1);
    if (b > 0) {
      const q = planIntercept(sh, 'ai', ai, { ...mv, vF: mv.vF * (1 + 0.15 * b), vB: mv.vB * (1 + 0.15 * b), vS: mv.vS * (1 + 0.15 * b), acc: mv.acc * (1 + 0.2 * b), reach: mv.reach.map(r => r + 0.4 * b), lunge: mv.lunge + 0.4 * b });
      if (q && q.reachable) { p = q; scr = true; ai.reachAdd = 0.4 * b; }
    }
  }
  if (!p && (COLLECT || srvRecv)) {   // 수집 모드: 칠 지점을 못 찾아도 떨어지기 직전에 받아 줌
    ai.hitAt = gameT + Math.max(0.2, land.t - 0.1); ai.tx = clamp(land.x + 0.6, 7.5, 14.7); ai.tz = land.z + 0.45;
    ai.reactAt = gameT; ai.willHit = true; ai.hitPt = { x: land.x, y: 0.4, z: land.z }; return;
  }
  if (!p) { planDive(land); return; }
  if (!p.reachable && p.dive && !ai.dive && (COLLECT || srvRecv || Math.random() < Math.min(0.95, mv.diveSave + AI_DIVE.add))) {   // 수집 모드: 다음 지시 공을 보내야 하니 항상 받아 냄
    // 런지로도 안 닿는 공: 몸을 던져 받아 냄 (영상: 다이빙 리트리브가 타구의 약 4%, 랠리당 0.4회)
    const q = p.dive;
    ai.hitAt = gameT + q.t; ai.willHit = true; ai.saveDive = true; ai.stretch = 2; ai.late = true; ai.hitPt = { x: q.x, y: q.y, z: q.z };
    // 몸을 던진 뒤 0.34초(몸이 거의 수평으로 날아 팔·라켓이 가장 멀리 뻗는 때)에 침. 이전 0.22초: 골반이 0.45m밖에 안 나간 때라 2~3m 떨어진 셔틀에 라켓이 못 미침
    ai.diveAt = Math.max(gameT + mv.react, ai.hitAt - 0.34); ai.diveTo = { x: q.x, z: q.z };
    goTo(ai, q.sx, q.sz, gameT + mv.react, ai.diveAt);
    me.splitFrom = ai.hitAt - 0.25; me.splitTo = ai.hitAt;
    return;
  }
  ai.hitAt = gameT + p.t;
  goTo(ai, p.sx, p.sz, gameT + mv.react, ai.hitAt + arriveCarry(p, mv)); setLeap(ai, p, ai.hitAt); ai.reactAt = 0; ai.stretch = p.reach || 0; ai.late = !!p.late || scr || reflex;
  ai.willHit = COLLECT || (p.reachable && (srvRecv || Math.random() >= d.miss)); ai.whyNo = ai.willHit ? null : p.reachable ? 'miss' : 'far';   // 수집 모드: AI는 놓치지 않음(지시 공을 계속 보내야 함)
  // 내 스매시: 잘 맞은(타이밍) 가파른·옆줄 쪽·몸 쪽 스매시는 AI가 못 받기도 함 (12-12 실전 어려움: AI가 내 스매시를 100% 받아 "스매시가 너무 안 먹힌다")
  if (!COLLECT && !srvRecv && ai.willHit && lastTech === 'smash' && smashQ && Math.random() < smashBeat(smashQ)) { if (Math.random() < AI_DIVE.beat[aiLv()]) aiDiveSave(p); else { ai.willHit = false; ai.whyNo = 'sb'; } }   // 12-16 D3: 뚫린 공 일부는 몸을 던져 겨우
  // 12-19 내 네트 킬: 네트 바로 앞에서 내리꽂은 공은 대개 못 받음. 이미 받을 자리에 서 있었으면 덜, 뚫린 공 일부는 몸을 던져 겨우 (받아도 공격 못 함)
  if (!COLLECT && !srvRecv && ai.willHit && sh.nk && sh.lastHitter === 'me' && !drillOn()) {
    const pre = Math.hypot(p.sx - ai.x, p.sz - ai.z) < NK.pre, b = Math.min(0.85, NK.beat[aiLv()] * Math.sqrt(pmDef()) * (pre ? NK.preK : 1));
    if (Math.random() < b) { if (Math.random() < NK.dive) aiDiveSave(p); else { ai.willHit = false; ai.whyNo = 'nk'; } }
    else ai.late = true;
  }
  // 내 헤어핀·드롭: AI 형편(남는 시간·자세)에 따라 못 받거나, 겨우 받아 공격 못 함(ai.late → 리프트·네트로 버팀)
  if (!COLLECT && !srvRecv && ai.willHit && (lastTech === 'hairpin' || lastTech === 'drop')) {
    const sl = recvSlack(ai, d.mv, -1, land, ai.shotKind, ownAt, ownJump);
    const tb = touchBeatAt(sl, TOUCH_BEAT[diffKey] * pmDef(), ai, land) * (1 - 0.9 * (ai.read ? ai.read.front : 0)) * fatTouch('ai');   // g5: 읽은 앞 공은 잘 받음, 체력
    if (SIMH) simLog.push({ e: 'touch', tech: lastTech, rd: ai.read ? +ai.read.front.toFixed(2) : 0, sl: +sl.toFixed(2), k: recvStateK(ai, land), tb: +tb.toFixed(2), ax: +ai.x.toFixed(2), lx: +land.x.toFixed(2), lt: +land.t.toFixed(2) });   // 측정용(g5)
    if (Math.random() < tb) { if (Math.random() < AI_DIVE.beat[aiLv()]) aiDiveSave(p); else { ai.willHit = false; ai.whyNo = 'tb'; } }
    else if (sl < 0.2) ai.late = true;
  }
  // 12-16 D3: 끝까지 뻗어야 겨우 닿는 낮은 먼 공은 몸을 던져 받기도 (지칠수록 자주) → 일어나는 동안 빈 곳
  if (!COLLECT && !srvRecv && ai.willHit && !ai.saveDive && p.late && p.y < AI_DIVE.lowY && Math.hypot(p.x - ai.x, p.z - ai.z) >= AI_DIVE.dist && Math.random() < AI_DIVE.p0 + AI_DIVE.pS * (1 - stam.ai)) aiDiveSave(p);
  // 머리 위로 넘어가는 높은 공: 영상 비율로 앞에서 끊지 않고 뒤로 물러나 떨어지는 공을 허리~가슴 높이에서 침 (몰렸을수록 자주)
  let hp = p;
  if (!COLLECT && ai.willHit && !scr && !ai.saveDive) {
    const lt = planLate(sh, 'ai', ai, mv, p);
    if (lt && Math.random() < lateChance(!!(p.leap || p.fb || p.late))) {
      hp = latePick(lt); ai.lateHit = true; ai.late = false; ai.stretch = 0; ai.leap = null;
      ai.hitAt = gameT + hp.t; goTo(ai, hp.sx, hp.sz, gameT + mv.react, ai.hitAt);
    }
  }
  if (ai.willHit) { me.splitFrom = ai.hitAt - 0.25; me.splitTo = ai.hitAt; }
  if (SIMH) simLog.push({ e: 'ain', tech: lastTech, ft: +(ai.hitAt - gameT).toFixed(2), x: +hp.x.toFixed(2), y: +hp.y.toFixed(2), will: !!ai.willHit, why: ai.whyNo });   // 측정용: AI가 받을 때까지 시간·타점
  ai.hitPt = { x: hp.x, y: hp.y, z: hp.z };
  ai.jumpy = !ai.lateHit && (p.y > 2.55 || ((diffKey !== 'easy' || PM()?.jump) && p.y > 2.1 && Math.random() < (PM()?.jump ?? (diffKey === 'hard' ? 0.6 : 0.3))));   // 점프 스매시 — 영상: 오버헤드 57개 중 36개가 뒤코트 포함 점프 (이전: 미드 코트에서만)
  if (!ai.willHit) { ai.leap = null; planDive(land); }
}
// 12-16 D3: 닿는 공을 몸을 던져 겨우 받음 (공격 못 하고 올리거나 네트로 버팀, 1.3초 넘어져 있음). 셔틀 1.9m 앞에서 치기 0.34초 전에 던짐
function aiDiveSave(p) {
  ai.saveDive = true; ai.late = true; ai.stretch = 2; ai.diveMin = DIVE_SAVE_MIN;
  ai.diveAt = Math.max(gameT + 0.05, ai.hitAt - 0.34); ai.diveTo = { x: p.x, z: p.z };
  const dx = ai.x - p.x, dz = ai.z - p.z, dd = Math.hypot(dx, dz) || 1, k = Math.min(1.9, dd) / dd;
  goTo(ai, p.x + dx * k, p.z + dz * k, gameT + 0.05, ai.diveAt);
}
// 못 받는 공: 떨어지기 직전에 몸을 던짐 (너무 멀면 포기)
function planDive(land) {
  if (ai.dive || COLLECT || land.x > COURT + 0.3 || Math.abs(land.z) > HALF_W + 0.3) return;
  ai.diveAt = gameT + Math.max(0.05, land.t - 0.42); ai.diveTo = { x: land.x, z: land.z };
}
// 못 받는 공에 대한 반응: 1~3.2m 떨어졌을 때만 30% 확률로 몸을 던지고, 아니면 팔을 뻗어 닿으려다 놓침
function missReach(o, tx, tz, isMe) {
  const d = Math.hypot(tx - o.x, tz - o.z);
  if (d >= DIVE_MIN && d <= 3.2 && Math.random() < (isMe ? AI_DIVE.missMe : AI_DIVE.miss)) { startDive(o, tx, tz); return; }   // 12-19: 0.15 → 더 자주   // 12-11 사용자: 다이빙은 정말 급하고 먼 공일 때만
  o.contactAt = gameT; o.hitPt = { x: tx, y: 0.35, z: tz }; o.hitKind = null; o.missAt = gameT;
  o.tx = o.x + (tx - o.x) * 0.35; o.tz = o.z + (tz - o.z) * 0.35;   // 한 발 더 뻗음
}
// 다이빙 뒤 일어나기: 영상(다이빙 리트리브) 출발 → 다시 선 자세까지 ≈1.25초. 그 전엔 움직이지도 치지도 못함 (사용자 결정:
//   넘어진 채로 다음 공을 바로 치던 것 금지. 상대가 그 틈을 노려도 됨)
const DIVE_T = 1.3;
const DIVE_REACH = 3.1;
// 다이빙 받기 타격 창(몸을 던진 뒤 초): 12-11 사용자 "바닥에 누운 선수가 갑자기 받아 냄" — 던지기 시작(0.2초 전)엔 몸이 아직
//   출발 자리라 라켓이 셔틀에서 0.7~1.0m 떨어져 있었고, 0.45초 뒤엔 이미 바닥에 엎드림. 이 창 밖에서는 못 침(그냥 놓친 공으로 점수)
const DIVE_HIT_MIN = 0.2, DIVE_HIT_MAX = 0.42;
//   몸을 아직 안 던졌으면(던지는 시각이 타격보다 늦음) 보통 타구처럼 팔·런지가 닿는 거리(reach + 0.5m) 안일 때만 침.
//   이전: 이런 '다이빙 받기'가 2~3m 떨어져 선 채로, 또는 몸을 던지기 시작한 순간(라켓이 셔틀에서 0.7~1.0m)에 쳐졌음 (9경기 3분: 다이빙 받기 25개 중 18개)
const diveHitOk = (o, P, at = gameT) => {   // at: 스윙 시각 (온라인 손님 스윙은 늦게 도착하므로 실제 스윙 시각으로)
  if (!o.dive) { const h = o.hitPt; return !!h && Math.hypot(o.x - h.x, o.z - h.z) <= P.reach[h.y < 1.1 ? 0 : h.y < 1.9 ? 1 : 2] + 0.5; }
  const t = at - o.dive.t0; return t >= DIVE_HIT_MIN - 1e-6 && t <= DIVE_HIT_MAX;
};
const DIVE_MIN = 2.1;   // 12-19: 2.4 → 2.1 (다이빙을 조금 더 자주)   // 몸 중심 → 타점이 이보다 가까우면 몸을 던지지 않고 런지로 뻗어 침 (12-11 사용자: 두 선수 다 다이빙이 너무 잦음 — 10분 77랠리에 69번)   // 다이빙으로 받아 낼 수 있는 몸 중심 → 타점 최대 거리 (던진 거리 2m + 팔·라켓)
const downLeft = o => o.dive ? Math.max(0, o.dive.t0 + DIVE_T - gameT) : 0;
// 일어나는 동안: 반응(첫발)을 일어난 뒤로 미루고, 그 전 타점은 고르지 않음
function mvAfterDive(o, mv) { const d = downLeft(o); return d > 0 ? { ...mv, react: Math.max(mv.react, d + 0.05), tMin: d + 0.1 } : mv; }
function startDive(o, tx, tz) {
  const dx = tx - o.x, dz = tz - o.z, d = Math.hypot(dx, dz);
  const dmin = o.diveMin || DIVE_MIN; o.diveMin = 0;   // 12-16 다이빙 받기(D2·D3)는 조금 가까워도 던짐
  if (d < dmin || d > 4.2 || o.dive) return;
  const dist = clamp(d - 0.9, 0.3, 2.0);
  o.dive = { t0: gameT, sx: o.x, sz: o.z, dx: dx / d, dz: dz / d, dist };
  { const who = o === me ? 'me' : 'ai'; glogPush({ ev: 'dive', who, save: !!o.saveDive, stm: stmPair() }); if (SIMH) simLog.push({ e: 'dive', who, t: +gameT.toFixed(2), save: !!o.saveDive, st: +stam.ai.toFixed(2), stm: +stam.me.toFixed(2) }); }   // 12-16 기록
  o.x = o.tx = o.x + dx / d * dist; o.z = o.tz = o.z + dz / d * dist;
  o.vx = o.vz = 0; o.pend = null; o.arriveAt = null;
}

// 칠 순간 몸 중심이 타점에서 팔·런지가 닿는 거리 안에 있나 (움직이면서 치므로 목표 자리와 조금 달라도 됨)
function aiCanReach() {
  const P = aiDiff().mv, h = ai.hitPt; if (!h || ai.saveDive) return Math.hypot(ai.x - ai.tx, ai.z - ai.tz) < 0.3;
  return Math.hypot(ai.x - h.x, ai.z - h.z) <= P.reach[h.y < 1.1 ? 0 : h.y < 1.9 ? 1 : 2] + 0.5 + (ai.reachAdd || 0);
}
// 상대(노란 선수) 타격음: 폰과 같은 기술별 소리(사운드 고르기에서 정한 것)를 노트북 스피커로
const AI_SND = { block: 'drop', looseBlock: 'drop', kill: 'push', net: 'hairpin', shortLift: 'lift' };
const SND_POWER = { smash: 1.0, clear: 0.8, lift: 0.75, longServe: 0.75, drive: 0.55, push: 0.45, drop: 0.2, hairpin: 0.12, shortServe: 0.15 };
let sndCtx = null;
// ---- 소리 나는 곳 (메뉴 O, 12-12 사용자: 이어폰을 폰에 꽂거나 노트북 소리를 못 낼 때) ----
//  split  나눠서(기본): 내 타격음은 내 라켓(폰)에서, 상대 타격음과 발소리는 화면(노트북)에서
//  racket 라켓에서만: 모든 게임 소리를 이 노트북에 연결된 라켓에서 (2인이면 두 라켓 모두, 온라인이면 이 노트북의 라켓). 노트북은 무음
//  screen 화면에서만: 모든 소리를 노트북에서, 라켓은 소리 없음(진동은 그대로)
//  경기장 소리는 모두 여기(sndHit, PBSqueak.route)를 지나며 어디서 낼지 정함. 라켓으로는 {t:'snd'} 메시지 (폰이 같은 소리 파일로 재생)
const SND_AT = ['split', 'racket', 'screen'], SND_AT_NAME = { split: '나눠서', racket: '라켓만', screen: '화면만' };
const SND_AT_SUB = { split: '내 타격음은 라켓, 나머지는 화면에서', racket: '모든 소리를 라켓에서', screen: '모든 소리를 화면에서' };
let sndAtSet = SND_AT.includes(LS.get('pbSndAt')) ? LS.get('pbSndAt') : 'split';
const sndAt = () => COLLECT ? 'split' : sndAtSet;   // 수집 모드는 늘 지금처럼
const sndRackets = () => (LOC2() ? ['me', 'ai'] : ['me']).filter(slotOpen);   // 이 노트북의 라켓 (1인 모드에서 쉬는 두 번째 폰은 뺌)
// 타격음: kind = 기술, own = 이 타구를 친 라켓이 이 노트북에 연결된 자리('me', 'ai')면 그 자리 (그 폰은 판정 결과를 받고 스스로 소리를 냄)
function sndHit(kind, own = null) {
  const tech = AI_SND[kind] || kind, p = (SND_POWER[tech] ?? 0.5) * 0.85, at = sndAt(), rk = sndRackets();
  if (at === 'racket' && rk.length) { for (const s of rk) if (s !== own) send({ t: 'snd', k: 'hit', tech, p: +p.toFixed(2) }, s); return; }   // 라켓이 하나도 없으면 화면에서
  if (at === 'split' && own) return;
  if (!sndCtx || !window.PBHitSound) return;
  PBHitSound.play(p, tech);
}
// 판정 결과를 받아 스스로 타격음을 내는 라켓 자리: 관전 모드(컴퓨터가 침), 온라인 방장의 친구 쪽(친구 폰은 친구 노트북에)은 없음
const sndOwn = side => WATCH || (ONL && side !== 'me') ? null : side;
// 발소리(js/squeak.js): 소리를 내기 직전에 물어봄. false면 화면에선 안 냄
if (window.PBSqueak) PBSqueak.route = (g, pan) => {
  const at = sndAt(), rk = sndRackets();
  if (at === 'racket' && rk.length) { const m = { t: 'snd', k: 'step', g: +g.toFixed(3), pan: +pan.toFixed(2) }; for (const s of rk) send(m, s); return false; }
  return true;
};
function sndConfig() { return { sndAt: sndAt(), sndHere: sndAt() !== 'screen', shoeVol: LV_VOL[lv.shoe] }; }   // 라켓에 알리는 값 (config에 같이)
function sndAtRow() { const b = document.querySelector('#helpPanel [data-key="o"] span'); if (b) b.textContent = SND_AT_NAME[sndAt()]; }
function cycleSndAt() { setSndAt(SND_AT[(SND_AT.indexOf(sndAtSet) + 1) % SND_AT.length]); }
function setSndAt(v) {   // O 키·메뉴는 다음 것으로, 라켓 설정은 고른 것으로
  if (COLLECT || !SND_AT.includes(v)) return;
  sndAtSet = v; LS.set('pbSndAt', sndAtSet); sndAtRow(); updSndOff();
  send(Object.assign({ t: 'config', game: 'badminton', raw: COLLECT, room: !window.PBHitSound || PBHitSound.roomOn }, lvConfig()));
  notice(SND_AT_SUB[sndAtSet], '소리 나는 곳', 2);
}
function unlockSnd() {   // 브라우저는 클릭·키 입력 뒤에만 소리를 허용
  if (RECORD) return;
  try { if (!sndCtx) sndCtx = new (window.AudioContext || window.webkitAudioContext)(); if (sndCtx.state === 'suspended') sndCtx.resume(); window.PBHitSound && PBHitSound.load(sndCtx); } catch (e) {}
}
addEventListener('pointerdown', unlockSnd); addEventListener('keydown', unlockSnd);
let updSndOff = () => {};
// 소리 꺼짐 표시: 소리가 막혀 있는 동안만 (사용자 12-11: 시작 버튼 대신 표시만)
{
  const el = document.getElementById('sndOff');
  const upd = () => { if (el) el.classList.toggle('hidden', RECORD || !!(sndCtx && sndCtx.state === 'running') || sndAt() === 'racket'); };   // 라켓에서만: 노트북은 소리를 안 내니 표시도 없음
  updSndOff = upd;
  if (el) { upd(); addEventListener('pointerdown', () => setTimeout(upd, 50)); addEventListener('keydown', () => setTimeout(upd, 50)); setInterval(upd, 1000); }
}
// ---- 범실 모델 (영상 26점: 위너 54% · 압박받은 리턴 범실 27% · 아웃 19%, 닿는 공을 그냥 놓친 점수 0) ----
//  press: 스매시·킬을 받거나 늦게(다이빙·끝까지 뻗어) 받은 리턴, attack: 스매시·킬·드라이브·푸시, high: 리프트·클리어, touch: 네트샷·드롭·블록
//  AI 타구는 늘, 남색 타구는 관전 모드에서만 (사람이 칠 땐 자기 스윙이 범실을 만듦). 서브는 범실 없음(영상 서비스 폴트 0)
const ERR = { press: { net: 0.065, out: 0.015 }, attack: { net: 0.01, out: 0.018 }, high: { net: 0.003, out: 0.016 }, touch: { net: 0.02, out: 0 } };
const ERR_K = { easy: 1.1, normal: 0.55, hard: 0.22 };   // 12-15 rc: 어려움 0.35 → 0.22 (범실로 끝나는 점수를 줄여 랠리를 길게)   // 12-12 hd: 쉬움 1.25 → 1.1, 보통 1.0 → 0.55, 어려움 0.75 → 0.35   // g4: 범실로 끝나는 점수를 늘림(실제 경기 분석: 위너 63%·범실 31%)   // 어려움은 랠리가 길어 타구당 범실을 낮춤
const LOOSE_P = 0.5;   // 압박받은 블록·네트 리턴이 네트 위로 뜨는 비율 → 상대가 앞으로 들어와 네트 킬 (영상: 스매시 → 블록 → 네트 킬 6/26점)
function errPick(kind, pressed, k = 1) {
  const g = pressed ? 'press' : /smash|kill|drive|push/.test(kind) ? 'attack' : /lift|clear|shortLift/.test(kind) ? 'high' : 'touch';
  const r = Math.random(), e = ERR[g];
  return r < e.net * k ? 'net' : r < (e.net + e.out) * k ? 'out' : null;
}
// 아웃: 목표를 라인 밖으로. high는 길게, 나머지는 옆으로. toMe: AI → 내 코트(끝선 x=0), 아니면 AI 코트(끝선 x=COURT)
function errTarget(tgt, kind, toMe) {
  if (/lift|clear|shortLift/.test(kind)) return { x: toMe ? rand(-0.6, -0.15) : COURT + rand(0.15, 0.6), z: tgt.z };
  return { x: tgt.x, z: (tgt.z >= 0 ? 1 : -1) * (HALF_W + rand(0.15, 0.55)) };
}
// 네트: 제대로 친 공의 속도를 조금씩 줄여 네트에 걸리는 궤적을 찾음 (solveShot은 늘 네트를 넘기므로)
function netErr(s0) {
  for (let k = 0.96; k > 0.3; k -= 0.03) { const s = { ...s0, vx: s0.vx * k, vy: s0.vy * k, vz: s0.vz * k }; if (predictLand(s).net) return s; }
  for (let a = 0.05; a < 0.6; a += 0.05) { const s = { ...s0, vy: s0.vy - a * Math.hypot(s0.vx, s0.vz) }; if (predictLand(s).net) return s; }
  return s0;
}
// g3a: 내 서브 직후(사람이 서브 스윙을 마치고 다시 휘두를 준비가 되기까지) — 실전 기록: 내 서브 → AI 리턴 0.65초, 그 뒤 내 스윙 중앙 0.85초.
//   AI 리턴을 칠 타점은 서브 친 뒤 SRV_REC초 이후로 잡음(닿는 한, 가능한 늦게 = 공이 내려오며 시간을 벎). AI도 그 안에 닿게만 침(빠른 푸시는 늦춤)
let meServeAt = null, aiServeAt = null;   // aiServeAt: 2인 대전에서 노랑(사람)이 서브한 시각
const SRV_REC = [1.4, 1.35, 1.2];   // g4: 어려움 1.3 → 1.2 (서브 직후 실점 1% → 약 10%)
const srvRecT = (side = 'me') => { const at = side === 'me' ? meServeAt : aiServeAt; return at === null || COLLECT ? 0 : Math.max(0, at + SRV_REC[diffKey === 'easy' ? 0 : diffKey === 'normal' ? 1 : 2] - gameT); };
let flatRun = 0;   // 남색 납작한 공 → AI 납작한 공이 이어진 횟수
let nextLoose = false;   // 다음 launch가 네트 위로 뜬 느슨한 공인지 (받는 쪽이 높게 끊어 네트 킬)
// 12-15 rc 사용자 "내가 받을 수 없는 공은 그냥 없게": AI가 보내는 공은 남색이 자동 이동으로 닿고(원이 뜸), 친 뒤 칠 때까지 휘두를 시간
//   (FT_ME초 이상, 빠른 납작한 공 RT_ME_MIN·스매시 FT_SMASH)이 남는 공만. 아니면 남색 쪽으로 코스를 당기고 느리게, 끝까지 안 되면 남색 머리 위로 높게 띄움
const FT_SMASH = { easy: 0.55, normal: 0.47, hard: 0.42 }, FT_ME = 0.5;   // 스매시는 미리 대비하므로 조금 짧아도 됨(실전: 0.35초 안도 80%)
// ---- 12-16 균형 (12-16 사용자 "너무 쉬워졌다, 상대 네트킬이 너무 느리고 계속 스매시만, 드롭을 잘 안 때려, 빠른 랠리가 줄었다,
//      넘어져 있을 때 빈 곳에 때려 점수 내는 쾌감"). 배열은 [쉬움, 보통, 어려움] ----
// 네트 킬: 첫 속도(이전 18·17·17m/s라 실전 킬이 스매시처럼 느리게 옴)와 따로 둔 반응 하한(초, 이전엔 빠른 공 하한 RT_ME_MIN으로 늦춰졌음)
const KILL_V = [20, 23, 26], FT_KILL = { easy: 0.5, normal: 0.42, hard: 0.36 }, KILL_TX = [0.6, 1.8];   // KILL_TX: 떨어질 곳(끝선에서 m)
const KILL_BAND = [NET_H + 0.15, 1.95];   // 킬 타점 높이: 이보다 낮으면 네트를 넘기려고 느려져(1.5m에서 50km/h) 킬 대신 푸시·네트
const KILL_BRACE = 0.3;   // 뜬 공을 보낸 남색이 설 자리: 홈(끝선에서 2.7m)보다 이만큼 앞
const KILL_WARN = 0.25;   // 킬은 치기 이 초 전에 정해 '킬!' 자막과 뛰어드는 준비 자세를 보여 줌
// 뒤쪽 높은 공(이전 어려움 스매시 80 + 점프 40이라 오버헤드 75%가 스매시, 드롭 12%) / 미드 높은 공
const OH_BACK = { smash: [0, 45, 60], jumpy: [0, 15, 20], drop: [30, 35, 30], clear: [70, 20, 12] };
const OH_MID = { smash: [0, 30, 45], drop: [30, 40, 40], clear: [70, 30, 15] };
// 내 드롭에 몰려 겨우 받은 공(어려움): 늘 짧게 뜨던 것(찬스 볼)을 리프트·네트로도 [shortLift, lift, net]
const DROP_FORCED_HARD = [30, 35, 35];
// 빠른 주고받기: 납작한 공이 이어지면 끊는 기준(5번째부터, 이전 3번째·[0.1, 0.35, 0.55]), 미드 낮은 공 드라이브, 네트 높이 공 푸시·네트
const FLAT_BREAK = { n: 5, p: [0.1, 0.3, 0.45] }, MID_DRIVE = [10, 50, 55], NETH_PUSH = [15, 30, 38], NETH_NET = [55, 45, 42];
// 다이빙과 빈 곳: OPEN_SKIP = 남색이 넘어져 있을 때(일어나기까지 0.25초 넘게) 닿게 고치지 않고 반대쪽 빈 곳으로 칠 확률 (이때만 못 받는 공이 있음)
const OPEN_SKIP = [0.45, 0.65, 0.8], DOWN_OPEN = 0.25;   // 12-19: [0.3, 0.5, 0.7] → 올림 (사용자 "넘어져 있을 때 빈 곳으로 공격해서 이기는 게 재밌다")
// 12-19 남색이 넘어져 있으면(DOWN_OPEN초 넘게 남음) AI가 띄우지 않고 공격 구질(스매시·킬·푸시·헤어핀)로 빈 곳을 노리는 확률
const DOWN_ATK = [0.4, 0.7, 0.85];
// 12-19 네트 킬 (사용자 "네트킬을 나도 상대도 너무 잘 받아서 말이 안 된다", 기록: AI 킬 98%·내 킬 90%를 받음)
//   d: 네트에서 이 거리(m) 안에서 아래로 내리꽂은 빠른 공(킬)만. skip: AI 킬이 남색에게 닿게 느리게·몸 쪽으로 고치지 않는 확률
//   (미리 자리 잡았으면 그대로 닿고, 아니면 몸을 던져 가끔 살림), win: 남색 판정 창 배율
//   beat: 남색 킬을 AI가 못 받는 확률(성향 def의 제곱근을 곱함), pre: AI가 이미 받을 자리에서 이 거리(m) 안이면 ×preK, dive: 뚫린 공 중 몸을 던져 겨우 받는 비율
//   z, tx: 고치지 않는 킬이 떨어질 곳 (남색 반대쪽 옆줄에서 m 안쪽이 아니라 가운데에서 z m, 끝선에서 tx m)
const NK = { d: 1.8, skip: [0.35, 0.5, 0.6], z: [1.6, 2.4], tx: [2.6, 4.2], win: 0.7, beat: [0.78, 0.72, 0.65], pre: 0.45, preK: 0.55, dive: 0.25 };
// 남색 다이빙 받기: 몰려서 겨우 닿는 dist m 넘는 공, 확률 p0 + pT·지침
const ME_DIVE = { dist: 2.0, p0: 0.12, pT: 0.25 };   // 12-19: { dist 2.3, p0 0.06, pT 0.2 } → 조금 더 자주 (사용자 "다이빙을 더 많이")
// AI 다이빙 받기: 늦은 낮은 공(lowY 아래, dist m 넘게) 확률 p0 + pS·(1 − 체력) / AI를 뚫은 드롭·헤어핀·스매시 중 몸을 던져 겨우 받는 비율 beat
// 12-19: dist 2.0 → 1.5, p0 0.45 → 0.6, 런지로도 안 닿는 공에 몸을 던지는 확률(MOVE.diveSave)에 add를 더함, 못 받는 공에 그냥 몸을 던지는 확률 miss (사람 쪽 missMe)
const AI_DIVE = { lowY: 1.6, dist: 1.5, p0: 0.6, pS: 0.35, beat: [0.5, 0.45, 0.4], add: 0.2, miss: 0.4, missMe: 0.2 };
const DIVE_SAVE_MIN = 1.6;   // 다이빙 받기는 이 거리부터 몸을 던짐 (보통 다이빙 DIVE_MIN 2.4)
const aiLv = () => diffKey === 'easy' ? 0 : diffKey === 'normal' ? 1 : 2;
function meReachQ(shot, tMin) {
  const m0 = mvAfterDive(me, meMv()), q = planIntercept(shot, 'me', me, { ...m0, tMin: Math.max(m0.tMin || 0, srvRecT('me'), tMin) }, 0);
  return q && q.reachable ? q : null;
}
function reachFix(shot, kind, from, tx, tz, ang, clr, vel) {
  const fast = kind === 'smash' || FLAT.has(kind), short = /^(net|drop|block|looseBlock)$/.test(kind);
  const tMin = kind === 'smash' ? FT_SMASH[diffKey] : kind === 'kill' ? FT_KILL[diffKey] : FLAT.has(kind) ? RT_ME_MIN : FT_ME;
  const L0 = predictLand(shot);
  if (L0.net || L0.x < -0.1 || L0.x > NET_X || Math.abs(L0.z) > HALF_W + 0.1) return shot;   // 아웃·네트 공은 그대로 (범실)
  if (meReachQ(shot, tMin)) return shot;
  const mx = clamp(me.x, 0.6, 5.2);
  for (let k = 1; k <= 10; k++) {
    tz += (clamp(me.z, -2.4, 2.4) - tz) * 0.25;
    if (fast) { vel = (vel || 27) * 0.92; if (kind !== 'smash') ang += 1.5; }
    if (short) tx = kind === 'net' ? NET_X - 0.9 - 0.2 * k : tx - 0.25;
    else tx += (mx - tx) * 0.2;
    if (kind === 'kill') tx = Math.min(tx + 0.2, 4.2);
    const s = kind === 'net' ? solveShot(from, { x: tx, z: tz }, 20, 0.04) : solveShot(from, { x: tx, z: tz }, ang, clr, fast ? vel : 0);
    const L = predictLand(s);
    if (L.net || L.x < 0 || Math.abs(L.z) > HALF_W - 0.1) continue;
    shot = s;
    if (meReachQ(s, tMin)) return s;
  }
  // 끝까지 안 되면(다이빙 뒤 일어나는 중 등): 남색 머리 위로 높게 — 셔틀이 떠 있는 동안 일어나 자리 잡음
  for (const a of [45, 55, 65]) { const s = solveShot(from, { x: clamp(me.x - 0.3, 0.6, 5.0), z: clamp(me.z, -2.4, 2.4) }, a); if (meReachQ(s, tMin)) return s; shot = s; }
  //   네트 바로 앞 바닥 가까이서 친 공 등 solveShot이 못 찾으면: 남색 쪽으로 (각도, 속도)를 훑어 닿는 공 중 가장 낮게 뜨는 공
  { const dx = me.x - from.x, dz = me.z - from.z, dd = Math.hypot(dx, dz) || 1; let best = null, bt = Infinity;
    for (let a = 30; a <= 80; a += 5) for (let sp = 6; sp <= 30; sp += 2) {
      const r = a * Math.PI / 180, s = { ...from, vx: sp * Math.cos(r) * dx / dd, vy: sp * Math.sin(r), vz: sp * Math.cos(r) * dz / dd }, L = predictLand(s);
      if (L.net || L.x < 0.3 || L.x > NET_X - 0.5 || Math.abs(L.z) > HALF_W - 0.2 || L.top >= bt || !meReachQ(s, tMin)) continue;
      bt = L.top; best = s;
    }
    if (best) return best; }
  if (SIMH) simLog.push({ e: 'nofix', kind });
  return shot;
}
// AI 구질 고르기. c = 칠 때의 셔틀 (지금 셔틀, 또는 aiPreKind가 칠 시각까지 미리 움직여 본 셔틀) → { kind, openAim }
//   실제 경기 영상(랠리 33개, 주석 타구 ≈330개 + 트래킹 위치) 분석으로 정한 상황별 구질 배합 (어려움 = 프로)
const mixPick = opts => { const w = PM()?.w; if (w) opts = opts.map(o => [o[0] * (w[o[1]] ?? 1), o[1]]); let r = Math.random() * opts.reduce((t, o) => t + o[0], 0); for (const o of opts) { r -= o[0]; if (r <= 0) return o[1]; } return opts[opts.length - 1][1]; };
// 스토리 모드: 머리 위 공 배합을 상대 성향(oh: [스매시, 드롭, 클리어])으로 (점프 중이면 스매시 조금 더). 구질 무게 w는 mixPick이 곱함
const pmOH = (o, jump = false) => { const h = PM()?.oh; return h ? [[h[0] * (jump ? 1.3 : 1), 'smash'], [h[1], 'drop'], [h[2], 'clear']] : o; };
// 스토리 모드 주무기(career.js mod.fav = [구질, 확률]): 그 구질을 칠 수 있는 상황이면 고른 구질을 확률 p로 주무기로 바꿈
//   (12-19 사용자: 첫 상대(클리어)가 드롭을 자꾸 치고, '빠른 게 좋아요' 상대가 드라이브·푸시를 별로 안 침 — 무게 w만으로는 그 구질이 후보에 없는 상황이 많았음)
//   상황(c = 칠 때 셔틀)마다 주무기 쪽 구질: hi 머리 위 공(뒤·미드), net 네트 앞 낮은 공, up 네트 위로 뜬 공, mid 가슴 높이 공
const FAV_MAP = {
  clear: { hi: 'clear', net: 'lift', mid: 'clear', from: ['drop', 'smash', 'net', 'push', 'drive', 'shortLift'] },
  drop:  { hi: 'drop', net: 'net', from: ['clear', 'smash', 'lift', 'push'] },
  smash: { hi: 'smash', up: 'kill', from: ['clear', 'drop', 'push', 'net', 'lift'] },
  net:   { net: 'net', hi: 'drop', up: 'net', from: ['lift', 'push', 'clear', 'smash'] },
  drive: { mid: 'drive', up: 'push', net: 'push', hi: 'drive', from: ['lift', 'clear', 'drop', 'net', 'block', 'shortLift', 'smash', 'looseBlock'] },
  lift:  { net: 'lift', hi: 'clear', mid: 'lift', from: ['net', 'push', 'drop', 'smash', 'drive', 'kill'] },
};
const favOf = kind => { const f = PM()?.fav, m = f && FAV_MAP[f[0]]; return !!m && (kind === f[0] || Object.values(m).includes(kind)); };
function pmFav(kind, c) {
  const f = PM()?.fav, m = f && FAV_MAP[f[0]]; if (!m || COLLECT || favOf(kind) || !m.from.includes(kind) || Math.random() >= f[1]) return kind;
  const sit = c.x < 9.2 && c.y >= KILL_BAND[0] ? 'up' : c.x < 8.9 && c.y < NET_H + 0.25 ? (c.y >= NET_H - 0.1 ? 'up' : 'net')
    : c.y > 1.8 && c.x >= 8.9 ? 'hi' : c.y >= 0.9 && c.y < 2.1 && c.x >= 8.9 ? 'mid' : null;
  let k = sit && m[sit];
  if (!k) return kind;
  if (k === 'kill' && (c.y < KILL_BAND[0] || aiLv() === 0)) k = 'push';   // 낮으면 킬 대신 푸시, 쉬움은 킬 없음
  if (k === 'push' && c.y < NET_H - 0.1) return kind;   // 네트보다 낮은 공은 밀 수 없음
  if (k === 'drive' && sit === 'hi' && (c.x > 11.2 || c.y > 2.5)) return kind;   // 빠른 공 상대: 미드 코트 어깨 위 공은 납작하게 끊음 (뒤 끝·아주 높은 공은 그대로)
  if (k === 'smash' && (c.isServe || aiLv() === 0 && !PM()?.oh?.[0])) return kind;   // 서브 리턴은 스매시로 바꾸지 않음
  return k;
}
function aiPickKind(c) {
  const mix = mixPick, lv = aiLv();
  // 물러나 늦게 친 높은 공(planAI): 타점 높이로 — 머리 높이면 느린 스매시·드롭·클리어, 어깨~가슴이면 드롭·클리어, 허리 아래면 리프트성 클리어 (shots.js lateShot과 같은 기준)
  const lateY = ai.lateHit ? c.y : null, forced = ai.saveDive || ai.late, inLoose = !!c.loose, spd = Math.hypot(c.vx, c.vy, c.vz);
  let kind;
  if (lateY !== null) kind = lateY >= 1.75 ? mix([[[0, 15, 25][lv], 'smash'], [35, 'drop'], [50, 'clear']]) : lateY >= 1.2 ? mix([[45, 'drop'], [55, 'clear']]) : 'clear';
  else if (inLoose && !forced && c.y >= KILL_BAND[0] && c.x < 9.2) kind = mix([[[40, 85, 90][lv], lv ? 'kill' : 'push'], [[60, 15, 10][lv], 'net']]);   // 네트 위로 뜬 공: 앞으로 들어와 내리꽂음
  else if (inLoose && !forced && c.y >= NET_H - 0.1 && c.x < 9.2) kind = mix([[[40, 70, 75][lv], 'push'], [[60, 30, 25][lv], 'net']]);   // 12-16: 네트 높이쯤이면 킬 대신 빠른 푸시 (낮은 데서 '킬'은 네트를 넘기려 느려져 스매시보다 느렸음)
  else if (forced && lastTech === 'drop') kind = lv === 2 ? mix([[DROP_FORCED_HARD[0], 'shortLift'], [DROP_FORCED_HARD[1], 'lift'], [DROP_FORCED_HARD[2], 'net']]) : mix([[70, 'shortLift'], [30, 'net']]);   // 내 드롭에 몰려서 겨우 받음: 대개 미드 코트로 짧게 뜸 → 스매시 마무리 기회 (어려움은 12-16 DROP_FORCED_HARD)
  else if (forced) kind = c.y < 1.5 ? mix([[55, 'lift'], [45, 'net']]) : mix([[50, 'clear'], [50, 'drop']]);
  // g5: 롱 서브를 뒤 끝에서 받음 — 실제 단식처럼 대개 클리어·드롭으로 받고 스매시는 가끔(이전: 뒤쪽 높은 공과 같아 보통·어려움 절반이 스매시 →
  //   뒤 끝에 남은 채 다음 공을 기다려 롱 서브 + 드롭이 거의 늘 이김)
  else if (c.isServe && c.x > 11.8 && c.y > 1.8) kind = mix([[[0, 20, 25][lv], 'smash'], [[35, 35, 35][lv], 'drop'], [[65, 45, 40][lv], 'clear']]);
  else if (c.x > 10.2 && c.y > 1.8) kind = mix(pmOH([[OH_BACK.smash[lv] + (ai.jumpy ? OH_BACK.jumpy[lv] : 0), 'smash'], [OH_BACK.drop[lv], 'drop'], [OH_BACK.clear[lv], 'clear']], ai.jumpy));
  else if (!forced && (lastTech === 'push' || lastTech === 'drive' || lastTech === 'kill') && c.y >= 0.9 && c.y < 2.1) kind = mix([[[20, 45, 45][lv], 'push'], [[8, 35, 40][lv], 'drive'], [[45, 14, 13][lv], 'lift'], [[27, 8, 7][lv], 'net']]);   // 납작한 공을 받음: 납작하게 되받아 빠른 주고받기 (12-11 사용자: 푸시로 빠르게 오가는 재미가 없음)
  else if (lastTech === 'drop') kind = mix([[[60, 60, 50][lv], 'shortLift'], [[30, 30, 38][lv], 'net'], [[10, 10, 12][lv], 'push']]);   // 내 드롭에 끌려 나옴: 대개 짧게 띄워 줌 → 빈 뒤·옆 공간에 스매시로 마무리할 기회
  else if (lastTech === 'smash' || (spd > 14 && c.vy < 0)) kind = mix([[[40, 60, 66][lv], 'block'], [[50, 25, 22][lv], 'lift'], [[10, 15, 20][lv], 'drive']]);   // 내 스매시를 받음
  else if (c.x >= 8.9 && c.y > 1.9) kind = mix(pmOH([[OH_MID.smash[lv], 'smash'], [OH_MID.drop[lv], 'drop'], [OH_MID.clear[lv], 'clear']]));   // 미드 높은 공 끊어 치기
  // 네트 앞 높은 공만 내리꽂음: 이전 기준(네트 높이 −5cm = 1.5m)은 보통 헤어핀의 꼭대기 근처라 어려움에서 내 헤어핀 80%를 킬 (12-12 실전 "헤어핀을 이렇게 스매시 때리는 게 흔치 않은데")
  else if (c.x < 8.9 && c.y >= Math.max(NET_H + 0.25, KILL_BAND[0])) kind = mix([[[20, 60, 80][lv], lv ? 'kill' : 'push'], [[80, 40, 20][lv], 'net']]);
  else if (c.x < 8.9 && c.y >= NET_H - 0.05) kind = mix([[NETH_PUSH[lv], 'push'], [NETH_NET[lv], 'net'], [[30, 25, 20][lv], 'lift']]);
  // 공격할 기회(12-12 사용자 "때릴 기회를 안 줬어", "푸시할 공을 안 준다"): 리프트·클리어·네트 위로 뜬 공을 조금 더 (실전: 보통 27%·어려움 15% → 30~35%·20% 이상)
  else if (c.x < 8.9) kind = mix([[[47, 42, 42][lv], 'net'], [[48, 34, 38][lv], 'lift'], [[5, 24, 24][lv], 'push'], [[0, 5, 6][lv], 'looseBlock']]);
  else kind = mix([[MID_DRIVE[lv], 'drive'], [[35, 25, 28][lv], 'drop'], [[55, 27, 30][lv], 'clear']]);
  if (!forced && lateY === null) kind = pmFav(kind, c);   // 스토리 모드 주무기
  // 납작한 주고받기(푸시·드라이브)가 길어지면 끊음(12-12 g2 "상급자는 랠리는 길게, 결정구는 날카롭게": 어려움 타구의 절반이 푸시·드라이브라 랠리 17타):
  //   FLAT_BREAK.n번째 이후 AI 차례에 FLAT_BREAK.p 확률 — 높으면 내리꽂고(네트 앞) 아니면 짧게 떨어뜨림(블록·헤어핀)
  flatRun = !forced && FLAT.has(lastTech) && FLAT.has(kind) ? flatRun + 1 : 0;
  let openAim = false;   // 결정구: 남색 반대쪽 빈 곳으로
  if (!COLLECT && flatRun >= FLAT_BREAK.n && Math.random() < FLAT_BREAK.p[lv] * (favOf(kind) ? 0.4 : 1)) { kind = c.y >= KILL_BAND[0] && c.x < 9.5 ? 'kill' : c.x < 8.9 ? 'net' : 'block'; flatRun = 0; openAim = lv === 2 || (lv === 1 && Math.random() < 0.5); }
  return { kind, openAim };
}
// 12-16 K3: 치기 KILL_WARN초 전에 구질을 미리 정함 — 킬이면 '킬!' 자막과 뛰어드는 준비 자세(athleteInput). 셔틀은 칠 시각까지 그대로 날아가므로 미리 움직여 봄
function aiPreKind() {
  const c = copy(sh), n = Math.max(0, Math.round((ai.hitAt - gameT) * 240));
  for (let i = 0; i < n; i++) step(c, 1 / 240);
  ai.pre = aiPickKind({ ...c, isServe: sh.isServe, loose: sh.loose });
  if (ai.pre.kind === 'kill') ai.killAt = ai.hitAt;   // 12-12 사용자: '킬!' 미리 알림 자막은 뺌(준비 자세만)
}
function aiShot() {
  const kind0 = ai.hitPt ? lockedKind(ai, ai.hitPt, -1) : null;
  ai.read = null;   // g5: 읽기는 남색 타구 한 번에만
  fatDrain('ai', 0.015 + 0.03 * clamp(ai.stretch || 0, 0, 1) + (ai.saveDive ? 0.1 : 0));   // g5 체력: 치기(런지로 뻗을수록 더)   // 기다리던 스윙 종류를 타격 순간에도 그대로 (이전: 실제 셔틀 위치로 다시 골라 오버↔백 등이 한 프레임에 바뀜)
  ai.contactAt = gameT; ai.hitPt = { x: sh.x, y: sh.y, z: sh.z }; ai.hitKind = kind0;
  if (COLLECT && prompt) { launch(feedShot({ x: sh.x, y: sh.y, z: sh.z }), 'ai'); ai.swingT = 0; ai.swingDir = 'up'; ai.swingH = 'center'; return; }
  const d = aiDiff();
  let ang, tx, tz = rand(-2.4, 2.4), vel = 0, clr = 0.15;
  // 실제 경기 영상(랠리 33개, 주석 타구 ≈330개 + 트래킹 위치) 분석으로 정한 상황별 구질 배합 (어려움 = 프로)
  //  · 뒤쪽 높은 공: 스매시 ≈85% (후위 타구 45개 중 42개가 스매시 계열, 리프트를 받으면 18/20 스매시), 드롭 ≈10%, 클리어 ≈5%
  //  · 미드 코트 높은 공: 뛰어올라 끊어 치기(인터셉트 스매시) — 미드 타구의 ≈20%
  //  · 네트 아래 낮은 공: 헤어핀 ≈55% / 리프트 ≈25% / 푸시 ≈20%,  네트 위로 뜬 공: 킬·푸시
  //  · 스매시를 받을 때: 짧은 블록 ≈70% / 드라이브 ≈20% / 리프트 ≈10% (스매시 다음 타구 42개 중 36개가 짧은 수비·블록, 리프트 2개)
  //  · 늦어서 몸을 끝까지 뻗었거나 다이빙으로 받을 때: 공격 없이 리프트·네트로 버팀 (전위 리프트 19개 대부분이 몰려서 올린 공)
  //  쉬움은 스매시를 빼고 받기 쉬운 공 위주, 보통은 그 중간 (배합은 aiPickKind, 12-16에 바꾼 값은 위 '12-16 균형' 표)
  const lv = aiLv();
  const spd = Math.hypot(sh.vx, sh.vy, sh.vz);
  const SHOT = {
    // 속도·높이·낙하지점은 영상 셔틀 3D 추적 값 (TECH 표와 같은 기준): vel = 첫 속도 고정, clr = 네트 위 여유
    smash: () => { vel = 80; ang = -2; tx = rand(0.4, 2.0); tz = rand(-2.5, 2.5); },
    drop:  () => { ang = -6; clr = 0.1; tx = rand(4.2, 5.4); },
    clear: () => { ang = rand(16, 20); tx = rand(0.2, 1.4); },
    net:   () => { ang = lv === 2 && sh.y > 1.2 ? 22 : lv === 2 && sh.y > 0.8 ? 28 : lv === 1 && sh.y > 1.2 ? 30 : 40; clr = 0.04; tx = rand(5.6, 6.4); tz = rand(-2.2, 2.2); },   // 어려움: 타점이 높으면 낮고 빠르게 (영상 네트샷 → 받아치기 0.3~0.6초)
    lift:  () => { ang = lv === 2 ? rand(27, 31) : lv === 1 ? rand(31, 35) : rand(34, 38); tx = rand(0.2, 1.2); },   // 어려움: 영상 리프트는 0.8~1.1초 만에 뒤코트 도착(꼭대기 ≈3m)
    shortLift: () => { ang = rand(36, 42); tx = rand(2.2, 3.6); },   // 몰려서 짧게 올린 공: 미드 코트에 높게 떠 스매시하기 좋음
    push:  () => { vel = [28, 27, 27][lv] * (PM()?.fast || 1); ang = 10; clr = 0.04; tx = rand(1.2, 2.6); },   // 12-12 hd: 30 → 27~28 (빠른 랠리 조금 느리게)
    // 킬·드라이브는 사람이 받을 수 있게 조금 느리게(12-12 실전 어려움: 드라이브 중앙 134km/h·0.33초에 42%만 받음, 킬 0.2초에 1/7) — 목표 0.35초·0.45초 이상
    // 12-16: 18·17·17 → KILL_V, 1.0~2.4m → 깊게 (네트 바로 위에서 친 공은 짧게 보낼수록 네트를 넘기려고 느려짐: 2.4m면 60km/h)
    kill:  () => { vel = KILL_V[lv] * (PM()?.fast || 1); ang = -5; clr = 0.06; tx = rand(KILL_TX[0], KILL_TX[1]); },
    drive: () => { vel = [34, 32, 29][lv] * (PM()?.fast || 1); ang = 10; clr = 0.08; tx = rand(0.2, 1.5); },   // 12-12 hd: [40, 38, 32] → 조금 느리게
    block: () => { ang = 10; clr = 0.05; tx = rand(4.6, 5.4); tz = rand(-2.0, 2.0); },
    looseBlock: () => { ang = rand(22, 28); clr = rand(0.3, 0.45); tx = rand(5.3, 5.9); tz = rand(-1.8, 1.8); },   // 압박받아 네트 위로 뜬 블록·네트 리턴
  };
  const forced = ai.saveDive || ai.late;   // 늦음: 팔·런지를 끝까지 뻗어야 닿음 / 다이빙
  const inLoose = !!sh.loose;   // 남색의 뜬 블록·네트 리턴
  const pressed = forced || lastTech === 'smash' || lastTech === 'kill' || (spd > 14 && sh.vy < 0);
  const lateY = ai.lateHit ? sh.y : null;
  // 구질: 킬 준비 자세를 보이느라 미리 정했으면(aiPreKind) 그대로, 아니면 지금
  const pick = ai.pre || aiPickKind(sh); ai.pre = null;
  let kind = pick.kind, openAim = pick.openAim;
  // 12-19 남색이 넘어져 있으면 띄워 주지 않고 공격 구질로 빈 곳을 (사용자 "상대가 넘어져 있을 때 빈 곳으로 공격해서 이기는 게 재밌다, 그렇게 지는 것도 좋다")
  //   (아래 openKill과 같은 판정: 이때만 남색에게 닿게 고치지 않음)
  const downAtk = !COLLECT && !drillOn() && downLeft(me) > DOWN_OPEN && Math.random() < OPEN_SKIP[lv];
  if (downAtk && !forced && Math.random() < DOWN_ATK[lv]) {
    const k2 = sh.x < 9.2 && sh.y >= KILL_BAND[0] ? (lv ? 'kill' : 'push') : sh.x < 9.2 && sh.y >= NET_H - 0.1 ? 'push' : sh.x < 8.9 ? 'net' : sh.y > 1.8 ? (lv ? 'smash' : 'drop') : sh.y >= 0.9 ? 'drive' : null;
    if (k2) { kind = k2; openAim = true; }
  }
  // 남색이 자리를 비운 틈(뒤쪽·다이빙·뒤로 달리는 중·방금 스매시)을 찌름 — 어려울수록 자주: 네트 앞 낮은 공은 헤어핀, 높은 공은 클리어 대신 드롭
  const meOut = !!me.dive || NET_X - me.x > 3.3 || (me.vx || 0) < -1.0 || lastTech === 'smash' || lastTech === 'kill';
  if (!COLLECT && !forced && !inLoose && meOut && !(favOf(kind) && Math.random() < 0.7) && Math.random() < [0.1, 0.55, 0.65][lv]) {
    const oa = lv === 2 || (lv === 1 && Math.random() < 0.5);   // g5d: 보통도 절반은 빈 쪽으로
    if (sh.x < 8.9 && sh.y < NET_H + 0.25 && (kind === 'lift' || kind === 'push')) { kind = 'net'; openAim = oa; }
    else if (sh.y > 1.8 && kind === 'clear') { kind = 'drop'; openAim = oa; }
  }
  const tired = fatOn('ai') ? 1 - stam.ai : 0;   // g5 체력: 지치면 몰린 리턴이 더 뜨고 범실이 늘어남
  if (!COLLECT && pressed && (kind === 'block' || kind === 'net') && Math.random() < LOOSE_P * (1 + tired)) kind = 'looseBlock';
  const err = COLLECT ? null : errPick(kind, pressed, ERR_K[diffKey] * ((PM() && PM().err) || 1) * (1 + AI_TIRED_ERR * tired));
  ai.shotKind = kind;
  glogPush({ ev: 'hit', who: 'ai', tech: kind, err, x: +sh.x.toFixed(2), y: +sh.y.toFixed(2), z: +sh.z.toFixed(2), forced: !!forced, inTech: lastTech, inKmh: Math.round(sh.kmh || 0) });
  sndHit(kind);   // 컴퓨터 타구음: 나눠서면 노트북(화면)에서 (내 타구음은 폰(라켓)에서)
  SHOT[kind]();
  if (lateY !== null) {   // 늦은 타점: 스매시는 느리게(×0.6~1.0), 어깨 높이 클리어는 조금 높고 짧게, 허리 아래는 리프트 궤적
    if (kind === 'smash') vel *= Math.max(0.6, Math.min(1, 0.6 + 0.4 * (lateY - 1.75) / 0.5));
    else if (kind === 'clear' && lateY < 1.2) { ang = [rand(34, 38), rand(31, 35), rand(27, 31)][lv]; tx = rand(0.2, 1.2); }
    else if (kind === 'clear') { ang += 6; tx += 0.4; }
  }
  tx += rand(-d.aimErr, d.aimErr); tz = tz * d.spread + rand(-d.aimErr, d.aimErr);
  // 12-16 D1: 남색이 넘어져 있으면(일어나기까지 DOWN_OPEN초 넘게) 가끔 닿게 고치지 않고 반대쪽 빈 곳으로 — 이때만 못 받는 공이 있음
  const openKill = downAtk && !err;
  if (openKill) openAim = true;
  // 12-19 네트 바로 앞에서 내리꽂는 킬: 가끔 남색에게 닿게 고치지 않음 (미리 자리 잡았으면 닿고, 아니면 몸을 던져 가끔 살림)
  //   이때는 남색이 없는 쪽 미드 코트로 가파르게 (실제 네트 킬처럼. 이전: 늘 깊게 = 물러나 기다리는 남색 쪽)
  const nkHard = !COLLECT && !err && !drillOn() && !sh.isServe && kind === 'kill' && sh.x - NET_X < NK.d && Math.random() < NK.skip[lv];
  if (nkHard) { tz = -(Math.sign(me.z) || (Math.random() < 0.5 ? 1 : -1)) * rand(NK.z[0], NK.z[1]); tx = rand(NK.tx[0], NK.tx[1]); }
  if (openAim) tz = -(Math.sign(me.z) || (Math.random() < 0.5 ? 1 : -1)) * rand(1.4, 2.2) + rand(-d.aimErr, d.aimErr) * 0.5;   // 어려움 결정구는 남색 반대쪽
  if (err === 'out') ({ x: tx, z: tz } = errTarget({ x: tx, z: tz }, kind, true));
  ai.contactAt = gameT; ai.hitPt = { x: sh.x, y: sh.y, z: sh.z }; ai.hitKind = kind0;
  // 헤어핀: 보통은 네트 0.8~1.3m 너머로 낮게, 남색이 자리를 비웠을 때(뒤쪽·다이빙·방금 스매시·뒤로 달리는 중)만 네트에 바짝(어려울수록 자주)
  const meWide = !!me.dive || NET_X - me.x > 3.8 || (me.vx || 0) < -1.5;   // 바짝 붙인 헤어핀은 남색이 정말 멀리 있거나 넘어졌거나 뒤로 달릴 때만
  const tight = kind === 'net' && !forced && Math.random() < (meWide ? [0.2, 0.35, 0.4][lv] : 0.03);
  let shot = kind === 'net' && err !== 'out' ? netShot({ x: sh.x, y: sh.y, z: sh.z }, tz, tight) : solveShot({ x: sh.x, y: sh.y, z: sh.z }, { x: tx, z: tz }, ang, clr, vel);
  // 내 서브를 받아친 리턴: 남색이 서브 뒤 다시 휘두를 수 있는 때(srvRecT) 이후에 닿게 — 빠른 푸시·드라이브·킬은 그만큼 느리고 높게
  //   (g3a 실전: 서브 → 푸시 리턴이 0.6초 만에 바닥 근처(타점 0.35m)라 보통 7/32·어려움 실점)
  if (!COLLECT && sh.isServe && !err && (kind === 'push' || kind === 'drive' || kind === 'kill')) {
    const mvR = { ...mvAfterDive(me, meMv()), tMin: srvRecT() };   // 12-15 rc: 어려움도 덜 봐주지 않음(이전 −0.2초: 서브 스윙을 마치기 전에 오는 공)
    for (let k = 0; k < 5; k++) {
      const q = planIntercept(shot, 'me', me, mvR, 0);
      if (q && q.reachable) break;
      vel = (vel || 30) * 0.85; ang += 3; tx = Math.min(tx + 0.3, 3.4);
      shot = solveShot({ x: sh.x, y: sh.y, z: sh.z }, { x: tx, z: tz }, ang, clr, vel);
    }
  }
  // 빠른 공(푸시·드라이브·킬): 남색이 RT_ME_MIN초(킬은 FT_KILL) 넘게 남는 타점에 닿을 수 있을 때까지 조금씩 느리고 높게 (사람 반응 한계, 12-12 hd)
  if (!COLLECT && !sh.isServe && !err && !openKill && !nkHard && (kind === 'push' || kind === 'drive' || kind === 'kill')) {
    const mvR = { ...mvAfterDive(me, meMv()), tMin: kind === 'kill' ? FT_KILL[diffKey] : RT_ME_MIN };
    // 12-16 킬: 느리게 하기 전에 먼저 남색 몸 쪽으로 (빠른 그대로 받을 수 있게 — 이전엔 느려지고 짧아져 스매시처럼 옴)
    if (kind === 'kill') for (let k = 0; k < 4; k++) {
      const q = planIntercept(shot, 'me', me, mvR, 0);
      if (q && q.reachable) break;
      tz += (clamp(me.z, -2.4, 2.4) - tz) * 0.5; tx += (clamp(me.x - 0.3, KILL_TX[0], 2.2) - tx) * 0.5;
      shot = solveShot({ x: sh.x, y: sh.y, z: sh.z }, { x: tx, z: tz }, ang, clr, vel);
    }
    for (let k = 0; k < 7; k++) {
      const q = planIntercept(shot, 'me', me, mvR, 0);
      if (q && q.reachable) break;
      vel = (vel || 27) * 0.9; ang += 2; if (kind === 'kill') tx = Math.min(tx + 0.35, 4.2);   // 킬은 느려지면 멀리 못 가므로 조금 짧게(solveShot이 목표에 닿게 다시 빠르게 하지 않게)
      shot = solveShot({ x: sh.x, y: sh.y, z: sh.z }, { x: tx, z: tz }, ang, clr, vel);
    }
  }
  // 12-15 rc: 그래도 남색이 자동 이동으로 제때 못 닿는 공이면 닿을 때까지 코스·속도를 바꿈 (모든 기술, 범실 공은 빼고)
  if (!COLLECT && !err && !openKill && !nkHard) shot = reachFix(shot, kind, { x: sh.x, y: sh.y, z: sh.z }, tx, tz, ang, clr, vel);
  if (err === 'net') shot = netErr(shot);
  nextLoose = kind === 'looseBlock' && !err;
  ai.lateShot = lateY !== null;
  launch(shot, 'ai');
  if (!COLLECT && !SIMH) { sh.best = false; hitCaption(AI_CAP[kind] || kind, 'ai', ai.lateShot); }   // 상대 기술 자막도 (12-11 사용자): 라임 쪽 오른쪽 아래. 미리 '킬!'을 띄운 킬은 다시 안 띄움
  ai.swingT = 0; ai.swingDir = ang < 0 ? 'down' : 'up'; ai.swingH = 'center';
}

function aiServe() {
  const sp = servePt(ai, false);
  ai.shotKind = 'serve';
  ai.contactAt = gameT; ai.hitPt = sp; ai.hitKind = 'serve';
  if (COLLECT && prompt) { launch(feedShot(sp), 'ai'); ai.swingT = 0; ai.swingDir = 'up'; return; }
  // 규칙: 대각선 서비스 코트 안. 숏 서브(숏 서비스 라인 바로 앞) 또는 롱 서브(뒤 경계선 근처)
  let ang, tx;
  const short = Math.random() < (diffKey === 'easy' ? 0.75 : diffKey === 'normal' ? 0.9 : 0.97);   // 실제 경기: 서브 28개 전부 숏 서브
  // 숏 서브: 영상처럼 네트 위 5~20cm로 낮게(꼭대기 ≈1.7m), 롱 서브: 꼭대기 ≈4m
  if (short) { ang = rand(2, 6); tx = rand(NET_X - 1.98 - 0.6, NET_X - 1.98 - 0.25); }
  else { ang = rand(38, 42); tx = rand(0.3, diffKey === 'easy' ? 1.6 : 0.9); }
  const tz = -serveSign * rand(0.5, 2.2);
  launch(solveShot(sp, { x: tx, z: tz }, ang, short ? 0.06 : 0.15), 'ai', true);
  sndHit(short ? 'shortServe' : 'longServe');
  ai.swingT = 0; ai.swingDir = 'up';
}

// ago: 실제 스윙(꼭짓점)이 몇 초 전에 있었는지. 폰 감지 대기 + 전송 지연만큼 되돌려 판정함
const GRACE = 0.45;   // 내 코트에 떨어진 뒤에도 늦게 도착한 스윙을 받아 주는 시간(초)
// 타임(일시정지): T 키. 멈춘 동안은 경기 시계가 서고 스윙도 받지 않음
let paused = false;
const timeEl = document.createElement('div'); timeEl.id = 'timeout';
// 일시정지: 중계의 타임아웃 자막처럼. 터치 기기는 화면을 누르면 계속
timeEl.innerHTML = '<div class="cap"><div class="k">타임아웃</div><div class="v"><span class="key">라켓에서 계속을 눌러요</span><span class="touch">누르면 계속</span></div></div>';
timeEl.addEventListener('click', () => { if (paused) togglePause(false); });
document.body.append(timeEl);
// 폰(라켓)에도 알려 줌: 폰의 타임 버튼이 '계속'으로 바뀜. send는 연결이 없으면 아무것도 안 함
function togglePause(on = !paused) { paused = on; if (paused) glogSaveSoon(); document.body.classList.toggle('paused', paused); timeEl.style.display = paused ? 'flex' : 'none'; if (!paused) last = performance.now(); sendPaused(true); }
// 한글 입력 상태에서도 단축키가 되게: e.key는 'ㄹ'이 되므로 물리 키(e.code: KeyF)로 글자를 구함
function keyOf(e) { return e.code && /^Key[A-Z]$/.test(e.code) ? (e.shiftKey ? e.code[3] : e.code[3].toLowerCase()) : e.key; }
// 결과 화면은 사용자가 고르기 전까지 그대로 둠 (이전: 결과가 뜬 뒤 1.5초가 지나면 아무 스윙·방향키 한 번에 바로 새 경기 → 결과를 읽기도 전에 사라짐).
//   폰: 결과가 뜨고 3초 뒤부터 한 번 휘두르면 '한 번 더 휘두르면 다시 시작' 안내, 0.8~5초 안에 다시 휘둘러야 새 경기. 키보드: Enter, 마우스·터치: 버튼
function resultSwing(side = 'me') {
  if (ONL) { if (gameT - overAt < 3) return 'ignored'; rematchVote(side); return 'arm'; }   // 결과 직후 3초 안 스윙은 'ignored'(이전: 'none'을 보내 폰이 헛스윙으로 기록)   // 온라인: 두 사람 다 '다시 하기'를 골라야 새 경기   // 폰에 알려 줄 결과: 'arm'(첫 스윙: 버튼 색 바뀜) / 'restart'(두 번째: 다시 시작) / 'none'(아직 못 받음)
  if (gameT - overAt < 3) return 'ignored';
  if (resArm >= 0 && gameT - resArm > 0.8 && gameT - resArm < 5) { const f = resMain; if (f) f(); else restartMatch(); return 'restart'; }
  if (resArm < 0) { resArm = gameT; setResultHint('한 번 더 휘두르면 다시 시작해요'); return 'arm'; }
  return 'ignored';
}
const WATCH_RESTART = 12;   // 관전 모드만 결과 화면 뒤 자동으로 새 경기 (남은 초를 버튼에 보여 줌)
function resultTick() {
  if (ONL) { updRmHint(); return; }
  if (resArm >= 0 && gameT - resArm >= 5) { resArm = -1; setResultHint(null); }
  if (WATCH && resArm < 0) { const left = WATCH_RESTART - (gameT - overAt); if (left <= 0) restartMatch(); else setResultHint(`관전 모드, ${Math.ceil(left)}초 뒤 다시 시작`); }
  else if (!WATCH && resArm < 0) setResultHint(null);
}
// side: 휘두른 선수 ('me' = 남색 P1, 'ai' = 노랑 P2 — 2인 대전에서만)
function onSwing(s, d, h = 'center', ago = 0, meta = null, side = 'me') {
  if (side === 'me' && story && story.on() && !modalOver()) { if (!(meta && meta.soft)) story.gate(); return 'ready'; }   // 스토리 대사: 휘두르면 다음 줄 (랠리, GAME START로 안 넘어감)
  if (paused) return 'paused';
  if (!isHuman(side)) return 'ignored';   // 1인 모드: 쉬고 있는 두 번째 폰
  if (lab()) { const g = lab().gate(meta); if (g) return g; }   // 라켓 시험, 튜토리얼: 시작 스윙, 공 사이 스윙은 여기서 끝
  if (gsT > 0) return 'ignored';   // GAME START 띠가 들어오는 동안은 스윙 무시
  if (gsWait) { if (meta && meta.soft) return 'ignored'; return gsReadySwing(side); }   // '준비되면 휘두르세요' → 이 스윙은 시작 신호(치는 스윙 아님)
  // 스윽 민 약한 스윙(soft): 칠 공이 판정 창 안이거나 내 서브일 때만 받음. 아니면 손이 흔들린 것으로 보고 조용히 무시
  if (meta && meta.soft) {
    const e = sh.idealT === null ? null : sh.idealT - (gameT - ago);   // +: 이름, -: 늦음
    const inWin = incomingTo(side) && e !== null && e <= EW() && (e >= -LW() || (sh.late && gameT - ago <= sh.late.t1 + LATE_GRACE));
    // 서브: 아주 작은 흔들림(세기<13 또는 회전<400°/s)은 서브로 안 받음 (12-11 실전: 서브 준비 중 손이 움직여 숏 서브가 나간 2번)
    const srvOk = sh.state === srvSt(side) && sh.ready && !(meta.peak != null && meta.peak < 13) && !(meta.gyroPk != null && meta.gyroPk < 400);
    if (!(inWin || srvOk)) return 'ignored';
  }
  if (sh.state === 'over') return meta && (meta.soft || meta.kb) ? 'ignored' : resultSwing(side);   // 결과 화면: 스윙 한 번으론 안 닫힘(두 번 휘둘러야 다시 시작)
  if (sh.state === srvSt(side) && !sh.ready) { showToast('GET READY', '#aaa', MP2 ? PNAME[side] : undefined, 1.6, { who: side }); return 'wait'; }
  // 2인: 칠 차례가 아닌 사람의 스윙(상대가 칠 공·상대 서브)은 화면 자막 없이 헛스윙으로만
  if (MP2 && !incomingTo(side) && sh.state !== srvSt(side)) return 'none';
  const o = P(side), planY = o.hitPt ? +o.hitPt.y.toFixed(2) : null, inTech = sh.state === srvSt(side) ? null : P(other(side)).shotKind || null, inKmh = Math.round(sh.kmh || 0), st0 = sh.state;
  const ltLeft = sh.late && sh.idealT !== null ? +(sh.late.t1 - (gameT - ago)).toFixed(3) : null, inY = o.hitPt ? +o.hitPt.y.toFixed(2) : null;   // 측정용
  const r = swingCore(s, d, h, ago, meta, side);
  if (lab()) lab().swing({ s, d, h, meta, r, at: gameT - ago });   // 라켓 시험, 튜토리얼: 시킨 것과 인식된 것 비교 (판정은 위 그대로)
  if (SIMH && side === 'me') simLog.push({ e: 'sw', lt: ltLeft, inTech, y: inY, r: r.result, dt: r.dtErr == null ? null : +r.dtErr.toFixed(3), tech: r.tech || null, under: !!r.under, weak: !!r.weak, aim: r.aim ?? null });   // 측정용: 남색 스윙 결과
  glogPush({ ev: 'swing', who: side, st: st0, result: r.result, stm: stmPair(), ...(r.terr ? { terr: r.terr } : {}), tech: r.tech || null, techY: r.techY == null ? null : +r.techY.toFixed(2), planY, late: r.late ? 1 : 0, under: r.under ? 1 : 0, weak: r.weak ? 1 : 0, aim: r.aim ?? null, inTech, inKmh, dtErr: r.dtErr == null ? null : Math.round(r.dtErr * 1000), from: r.from || null, det: { s, d, h }, phone: meta, ...(MP2 ? { vs: '2p' } : {}) });
  if (r.result === 'hit' && st0 !== srvSt(side)) gotRecv = true;
  if (r.result === 'hit') { mstat.hits++; mstat.p[side].hits++; if (r.tech) mstat.techs[r.tech] = (mstat.techs[r.tech] || 0) + 1; }
  else if (r.result === 'early' || r.result === 'late') { mstat.misses++; mstat.p[side].misses++; }
  if (COLLECT) {
    const now = Date.now();
    rec.swings.push({ recvAt: now, swingAt: Math.round(now - ago * 1000), ago: Math.round(ago * 1000), promptId: prompt ? prompt.id : null,
      prompt: prompt ? { tech: prompt.tech, side: prompt.side, h: prompt.h, target: prompt.target } : null,
      detected: { s, d, h }, result: r.result,
      // 지시와 비교용: 이 스윙을 일반 게임 규칙으로 판정했다면 어떤 기술이었을지
      predTech: meta && meta.vMag != null && r.from && window.SwingV2 ? SwingV2.badmintonTech(meta, r.techY ?? r.from.y, /Serve/.test(r.tech || '')) : null, frozen: freezeOn, live: collectMode === 'live', targetOnly: !labelOn, frozenWait: r.frozenWait ?? null, dtErr: r.dtErr == null ? null : Math.round(r.dtErr * 1000), tech: r.tech || null, from: r.from || null, phone: meta });
    // 정확도 확인: 지시(정답)와 폰 판정을 바로 비교해서 보여 줌
    const w = rec.swings[rec.swings.length - 1];
    if (r.result === 'hit' && w.predTech && w.targetOnly) {
      showToast(`판정: ${TECH[w.predTech].name}${meta.side ? ' · ' + LABEL_SIDE[meta.side] : ''}`, '#7dd3ff');   // 목표만 모드: 정답 없음
    } else if (r.result === 'hit' && w.prompt && w.predTech) {
      w.techOk = w.predTech === w.prompt.tech;
      w.sideOk = meta.side ? meta.side === w.prompt.side : null;
      const ok = w.techOk && w.sideOk !== false;
      showToast(`판정: ${TECH[w.predTech].name}${meta.side ? ' · ' + LABEL_SIDE[meta.side] : ''}  ${ok ? '✓ 맞음' : `✗ (정답 ${TECH[w.prompt.tech].name} · ${LABEL_SIDE[w.prompt.side]})`}`, ok ? '#7dff9a' : '#ff6b6b');
    }
    if (r.result === 'hit' && sh.lastHitter === 'me') prompt = choosePrompt('rally');   // 다음 지시는 AI가 칠 때 보여 줌
    updateCollectPanel();
  }
  return r.result;
}
// 12-12 '내 타이밍에 자동 맞춤': 선수마다 최근 맞힌 스윙(정타 시각 기준 어긋남 e, +가 늦음) 40개의 가운데값을 정타로. 남색(P1)은 저장
const AIM_N = 40, aimHist = { me: [], ai: [] };
try { const v = LS.get('pbAimHist'); if (v) aimHist.me = JSON.parse(v).filter(x => typeof x === 'number' && Math.abs(x) < 0.25).slice(-AIM_N); } catch (e) { }
function aimCenter(side) {
  const a = aimHist[side] || [];
  if (a.length < 6) return AIM_CDEF;
  const b = [...a].sort((x, y) => x - y), m = b.length >> 1, med = b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
  const w = Math.min(1, (a.length - 5) / 15);   // 적을 땐 기본값 쪽으로
  return clamp(AIM_CDEF + (med - AIM_CDEF) * w, AIM_CMIN, AIM_CMAX);
}
function aimLearn(side, e) {
  if (e == null || Math.abs(e) > 0.2 || !aimHist[side]) return;
  const a = aimHist[side]; a.push(+e.toFixed(3)); if (a.length > AIM_N) a.splice(0, a.length - AIM_N);
  if (side === 'me') LS.set('pbAimHist', JSON.stringify(a));
}
window.__pb = window.__pb || {}; window.__pb.aimCenter = aimCenter;
const FF_HUMAN = 0.06;
function swingCore(s, d, h, ago, meta = null, side = 'me') {
  const o = P(side), opp = P(other(side)), fs = side === 'me' ? 1 : -1;   // fs: 네트 쪽 방향(x 부호)
  const miss = (col, sub) => showToast('MISS', col, MP2 ? (sub ? `${PNAME[side]} ${sub}` : PNAME[side]) : sub, 1.6, { who: side });
  const f = meta && meta.vMag != null ? meta : null;
  const planHit = o.hitPt;   // 기다리던 타점: 타격 순간 스윙 종류를 이걸로 (한 프레임 자세 바뀜 방지)
  const serving = sh.state === srvSt(side);
  if (!serving && ((downLeft(o) > 0 && !o.saveDive) || (o.saveDive && !COLLECT && !diveHitOk(o, MOVE_ME, ONL ? gameT - ago : gameT)))) {   // 다이빙 받기는 몸이 날아가는 창(DIVE_HIT_MIN~MAX)에서만
    const far = o.saveDive && !o.dive; if (o.saveDive && !COLLECT) { o.saveDive = false; o.diveAt = null; }
    miss('#ff9a5a', far ? '안 닿아요' : '넘어져 있어요'); return { result: 'late' }; }   // 넘어져 있는 동안은 못 침 (이전: 치면 바로 일어남)
  o.swingT = 0; o.swingDir = d; o.swingH = h; o.contactAt = gameT; o.hitKind = serving ? 'serve' : null;
  if (serving) {
    const tech = COLLECT && prompt && labelOn ? prompt.tech : f && window.SwingV2 ? SwingV2.badmintonTech(f, 1.1, true) : d === 'up' ? 'longServe' : 'shortServe';
    let target = COLLECT && prompt ? prompt.target : techTarget(tech, s, h);
    if (!COLLECT) {   // 규칙: 대각선 서비스 코트 안 (숏 = 숏 서비스 라인 바로 너머, 롱 = 뒤 경계선 앞). 서버 자기 기준으로 정하고 거울
      const hs = (f && dirFromSwing(f, 1.1)) || h;   // 서브 방향도 랠리와 같은 폰 회전량 규칙(보정값과 무관 — 보정이 +90~110° 밀려 늘 가운데였음)
      const zs = -serveSign * fs, lat = { left: -0.7, center: 0, right: 0.7 }[hs] || 0;
      target = mir(side, { x: tech === 'shortServe' ? NET_X + 1.98 + 0.45 : COURT - 0.5, z: zs * clamp(1.3 + lat * zs, 0.4, 2.3) });
    }
    const from = servePt(o, side === 'me');
    o.hitPt = from;
    launch(solveShot(from, target, TECH[tech].ang, TECH[tech].clear, TECH[tech].v), side, true);
    hitCaption(tech, side);
    lastTech = tech; o.shotKind = tech; o.lateShot = false; o.weakShot = false; onlHit(side, tech); sndHit(tech, sndOwn(side));   // 관전 모드면 폰이 치지 않으니 내 선수 타구음도 노트북에서
    return { result: 'hit', tech, from };
  }
  if (!incomingTo(side) || sh.idealT === null) { miss('#aaa'); return { result: 'none' }; }
  const swingT = gameT - ago;
  // 멈춰 있는 셔틀콕: 멈춘 뒤(또는 멈추기 직전 창 안)에 휘두르면 타이밍 상관없이 그 자리에서 침
  const frozenHit = sh.frozen && swingT >= sh.idealT - EW();
  const frozenWait = frozenHit ? Math.round((swingT - sh.frozenAt) * 1000) : null;
  const dtErr = frozenHit ? 0 : sh.idealT - swingT;
  if (sh.frozen && !frozenHit) { showToast('WAIT', '#ff9a5a', '셔틀이 멈춘 뒤 스윙'); return { result: 'early', dtErr: sh.idealT - swingT }; }
  const nkW = sh.nk && !MP2 && sh.lastHitter !== side && !drillOn() ? NK.win : 1;   // 12-19 네트 바로 앞 킬은 판정 창이 좁음
  if (dtErr > EW() * nkW || (sh.x - NET_X) * fs > 0) { miss('#ff9a5a', '너무 빨라요'); return { result: 'early', dtErr }; }
  // 늦은 타구: 머리 위로 넘어간 높은 공(sh.late)을 앞 타점보다 LATE_SPLIT초 넘게 늦게 침 → 실제 셔틀 높이에서 (보통 창 LW가 지났어도 구간 안이면 침)
  const lateHit = !frozenHit && !!sh.late && swingT > sh.idealT + LATE_A && swingT <= sh.late.t1 + LATE_GRACE;
  const lw = lateHit ? lateW(swingT - sh.idealT) : 0;
  if (dtErr < -LW() * nkW && !lateHit) { miss('#ff9a5a', '너무 늦어요'); return { result: 'late', dtErr }; }
  // 스윙 순간의 셔틀콕 위치에서 쳐 내고, 지난 시간만큼 앞으로 돌려서 지금 위치로
  let past = sh.hist.length ? sh.hist[0] : { t: gameT, x: sh.x, y: sh.y, z: sh.z };
  for (const p of sh.hist) if (Math.abs(p.t - swingT) < Math.abs(past.t - swingT)) past = p;
  if (past.y <= 0.05 || (past.x - NET_X) * fs > 0 || frozenHit) past = { t: gameT, x: sh.x, y: Math.max(sh.y, 0.3), z: sh.z };
  if (lateHit && Math.hypot(o.x - past.x, o.z - past.z) > MOVE_ME.reach[past.y < 1.1 ? 0 : past.y < 1.9 ? 1 : 2] + 0.6) { miss('#ff9a5a', '안 닿아요'); return { result: 'late', dtErr }; }   // 따라가지 못했음
  const pastL = mir(side, past);   // 치는 사람 기준(남색처럼 x=0 쪽에서 네트를 봄)
  // 기술 판정 높이: 실제 스윙 순간 셔틀 높이가 아니라 '칠 자리'(계획한 타점) 높이.
  //   높은 공은 떨어지는 속도가 2~6m/s라 0.1~0.2초만 늦어도 1.9m 아래로 내려가 클리어가 드라이브·푸시로 바뀌었음
  //   (멈춤 모드는 셔틀이 타점에 멈춰 있어 이런 일이 없었음 → 실전에서만 클리어가 안 되던 원인)
  //   늦은 타구: 고른 기술(앞 타점 높이로 판정)을 실제 타점 높이에 맞게 약하게 (스매시 → 느린 스매시·드롭, 허리 아래 → 리프트성 클리어)
  //   (물러나 따라가는 동안 o.hitPt는 따라가는 점이라, 기술은 처음 계획한 앞 타점 o.planPt 높이로 고름)
  const baseY = sh.late && o.planPt ? o.planPt.y : o.hitPt ? o.hitPt.y : past.y, yEff = lateHit ? baseY + (past.y - baseY) * lw : baseY, techY = yEff;
  // 12-15 rg 원 색 = 구간: 초록(오버헤드) 구간은 예전처럼 앞 타점 높이로 고른 기술을 실제 높이에 맞게(lateShot), 주황(언더) 구간에서 늦게 친 공은
  //   그 높이의 언더 기술(리프트·헤어핀·낮은 드라이브·푸시)로. 멈춤 모드(수집)는 앞 타점 그대로
  const under = !frozenHit && !COLLECT && zoneUnderAt(swingT);
  let tech = COLLECT && prompt && labelOn ? prompt.tech : techFromSwing(s, d, under && lateHit ? yEff : baseY, pastL.x, f);
  const lateK = lateHit && !under ? lateShot(tech, yEff) : null;
  if (lateK && lateK.tech === 'smash') lateK.vK = 1 - 0.4 * clamp((baseY - yEff) / Math.max(0.3, baseY - 1.75), 0, 1);   // 앞 타점 높이에서 ×1.0, 1.75m까지 내려오면 ×0.6
  if (lateK) tech = lateK.tech;
  const forcedTech = (o.saveDive || o.forced) && !COLLECT;
  if (forcedTech && tech !== 'lift' && tech !== 'hairpin') tech = s === 'weak' || (f && f.soft) ? 'hairpin' : 'lift';   // 몸을 던져 받은 공·몰려서(남는 시간 < 0.2초) 겨우 받은 공은 공격 못 하고 올리거나 네트로 버팀
  // 색과 다른 스윙(초록에 언더, 주황에 오버): 맞기는 하지만 약하게 높이 뜸. 폰이 위아래를 확실히 잰 스윙만 (MIS_* 설명은 위)
  const vz = f && typeof f.vz === 'number' ? f.vz : f && typeof f.vUp === 'number' ? f.vUp : null, soft = !!(f && f.soft);
  const weakSw = !COLLECT && !forcedTech && !soft && (
    (!under && d === 'up' && yEff >= MIS_UP_Y && (vz === null || vz > MIS_VUP)) ||
    (under && d === 'down' && yEff < MIS_DN_Y && s !== 'weak' && (vz === null || vz < -MIS_VDN)));
  if (weakSw) tech = under ? 'lift' : 'clear';
  // 좌우 = 치는 시점 (12-15 rg): 그 구간(오버/언더)의 정타 시각보다 이르면 크로스, 늦으면 직선. 폰 회전량(m.h)은 안 씀(기록만).
  //   키보드 시험 입력(←/→ 누른 채)과 측정용 고정 전략만 예전처럼 h로
  const hOver = (!f || (meta && meta.kb)) && h !== 'center' ? h : null;
  //   초록 → 주황으로 바뀐 뒤의 언더 구간은 짧아서(0.1~0.3초) 시간 대신 구간 안 위치로: 앞 40% 크로스 쪽, 뒤 40% 직선 쪽 (앞·뒤 20%는 완전히)
  const uSeg = under && sh.late && sh.ouT > sh.idealT ? Math.max(0.05, sh.late.t1 - sh.ouT) : 0, uFr = uSeg ? (swingT - sh.ouT) / uSeg : 0;
  const stroke = planHit ? lockedKind(o, planHit, fs) : strokeKind(o, past, fs), lefty = LS.get('pbHand') === 'left';
  const eAim = swingT - sh.idealT, aimC = aimCenter(side);
  //   12-12: 시점(내 정타 기준 ±25ms 밖) + 애매할 때 라켓 기울기로 거듦. 언더 짧은 구간은 그대로 구간 안 위치
  const aim = frozenHit || COLLECT ? 0 : uSeg ? (uFr < 0.4 ? Math.min(1, (0.4 - uFr) / 0.2) : uFr > 0.6 ? -Math.min(1, (uFr - 0.6) / 0.2) : 0)
    : aimMix(aimFromTimingC(eAim, aimC), meta && meta.kb ? 0 : tiltNudge(f, aimSide(pastL.z, stroke === 'back', lefty)));
  if (!frozenHit && !COLLECT && !uSeg && !lateHit && !weakSw) aimLearn(side, eAim);
  const tgtT = lateK && lateK.lift ? 'lift' : tech;   // 리프트성 클리어는 리프트처럼 높고 깊게
  const tgtL = COLLECT && prompt ? { ...prompt.target } : hOver ? techTarget(tgtT, s, hOver, pastL.z) : aimTarget(tgtT, s, aim, pastL.z, stroke === 'back', lefty);
  if (weakSw) { tgtL.x = NET_X + rand(2.9, 3.9); tgtL.z *= 0.5; }   // 약한 공: 상대 코트 가운데쯤
  if (lateK && lateK.ang) tgtL.x -= 0.4;   // 어깨 높이 클리어: 조금 짧게
  const dtEff = lateHit ? dtErr * (1 - lw) : dtErr;   // 늦을수록 그 타점에 맞춰 친 것으로 (경계에서 이어지게)   // 늦은 타구는 그 타점에 맞춰 친 것 — 타이밍 어긋남으로 흩어지지 않음
  // 타이밍이 어긋날수록 떨어지는 곳이 흩어짐 (수집 모드는 덜)
  // 게임 보정: 판정 창 안의 조금 이르고 늦은 스윙은 잘 맞은 것처럼. 많이 어긋날 때만 조금 흩어지고, 떨어지는 곳은 늘 코트 안쪽으로
  // 12-16 지침(남색): 칠 때마다 체력이 줄고, 지칠수록 더 흩어지고 리프트·클리어가 짧아짐 (판정 창은 그대로)
  const tM = side === 'me' ? tiredMe() : 0;
  if (side === 'me') fatDrain('me', FAT_ME.hit + (o.saveDive || o.forced ? FAT_ME.hard : 0));
  const missK = (weakSw ? 0 : clamp((Math.abs(dtEff) - 0.08 * winK()) / 0.25, 0, 1) * ({ easy: 0.25, normal: 0.45, hard: 0.7 }[diffKey])) + TIRED.scatter * tM;
  if (tM && /lift|clear/.test(tech)) tgtL.x -= TIRED.short * tM;
  tgtL.x += rand(-1, 1) * missK; tgtL.z += rand(-1, 1) * missK;
  tgtL.x = clamp(tgtL.x, NET_X + 0.5, COURT - 0.45); tgtL.z = clamp(tgtL.z, -HALF_W + 0.35, HALF_W - 0.35);
  const tgt = mir(side, tgtL);
  const from = { x: past.x, y: past.y, z: past.z };
  const forcedIn = o.saveDive || o.forced;
  o.hitKind = planHit ? lockedKind(o, planHit, fs) : null; o.saveDive = false;
  o.hitPt = from;
  // 관전 모드만: 남색도 AI와 같은 범실 모델·뜬 리턴 (사람이 칠 땐 자기 스윙이 결과를 만듦)
  const inFast = Math.hypot(sh.vx, sh.vy, sh.vz) > 14 && sh.vy < 0;   // AI와 같은 기준: 빠르게 내려오는 공을 받음
  // 12-16 지쳐서 나는 범실(남색): 0.05·t·(0.6 + 0.8·타이밍 어긋남), 리프트·클리어는 40% 아웃, 나머지는 네트
  const tiredErr = tM > 0 && !COLLECT && Math.random() < TIRED.err * tM * (0.6 + 0.8 * clamp(Math.abs(dtEff) / 0.1, 0, 1)) ? (/lift|clear/.test(tech) && Math.random() < TIRED.errOut ? 'out' : 'net') : null;
  if (tiredErr && SIMH) simLog.push({ e: 'terr', st: +stam.me.toFixed(2) });
  const wErr = tiredErr || (watchModel() && !COLLECT && !weakSw ? errPick(tech, opp.shotKind === 'smash' || opp.shotKind === 'kill' || inFast || Math.abs(dtEff) > 0.12) : null);
  //   사람(관전 모드 아님): 뜬 헤어핀은 타이밍이 0.1초 넘게 어긋난 헤어핀만(스매시·킬을 받을 때 55%, 아니면 35%) — 이전엔 사람에겐 뜬 리턴이 없었지만
  //   AI가 1.5m 넘는 헤어핀을 거의 다 킬해서 같은 결과였음(12-12 실전 "헤어핀을 스매시 때리는 빈도가 너무 높다"). 잘 친 헤어핀은 뜨지 않음
  const pressIn = opp.shotKind === 'smash' || opp.shotKind === 'kill';
  const wLoose = !COLLECT && !wErr && !weakSw && tech === 'hairpin' && (watchModel() ? (pressIn || o.forced) && Math.random() < LOOSE_P : (o.forced || Math.abs(dtEff) > 0.1) && Math.random() < (pressIn || o.forced ? 0.55 : 0.35));
  const tgt2 = wErr === 'out' ? errTarget(tgt, tech, side !== 'me') : tgt;
  // 헤어핀: 보통은 네트 0.8~1.3m 너머로 낮게(netShot), 타이밍이 좋고(0.06초 안) 몰리지 않았는데 상대가 자리를 비웠으면 70% 네트에 바짝
  const oppAway = (opp.x - NET_X) * fs;   // 상대가 네트에서 얼마나 물러나 있나
  const oppOut = !!opp.dive || oppAway > 3.3 || (opp.vx || 0) * fs > 1.0 || opp.shotKind === 'smash' || opp.shotKind === 'kill';
  const tightMe = tech === 'hairpin' && !forcedIn && Math.abs(dtEff) < 0.06 && oppOut && Math.random() < 0.7;
  let mShot = weakSw ? solveShot(from, tgt2, 45, 0.4)   // 약한 공: 느리고 높게 (꼭대기 4~5m, 첫 속도 15~20m/s, 상대 코트 가운데)
    : wLoose ? solveShot(from, { x: NET_X + fs * rand(0.8, 1.4), z: tgt.z }, rand(22, 28), rand(0.3, 0.45))
    : tech === 'hairpin' && wErr !== 'out' && !COLLECT ? netShot(from, tgt2.z, tightMe)
    : lateK && lateK.lift ? liftShot(from, tgt2, TECH.lift.ang, TECH.lift.clear)
    : lateK ? solveShot(from, tgt2, TECH[tech].ang + (lateK.ang || 0), TECH[tech].clear, techV(tech) * (lateK.vK || 1))
    : tech === 'lift' ? liftShot(from, tgt2, TECH.lift.ang, TECH.lift.clear)
    : solveShot(from, tgt2, TECH[tech].ang, TECH[tech].clear, techV(tech));
  if (wErr === 'net') mShot = netErr(mShot);
  nextLoose = wLoose;
  smashQ = side === 'me' && tech === 'smash' ? { dt: dtEff, z: tgt.z, x: from.x, aiZ: ai.z, vK: lateK && lateK.vK || 1 } : null;
  // 바닥 직전 네트 바로 앞에서 퍼 올린 리프트는 깊이 못 감(하프 라인 앞에 떨어짐): 약하게 뜬 공으로 (상대가 앞에서 받아도 '리프트 끊기'가 아님)
  const shortLift = !weakSw && !COLLECT && tech === 'lift' && (() => { const L = predictLand(mShot); return !L.net && (L.x - NET_X) * fs > 0 && (L.x - NET_X) * fs < 3.5; })();
  o.shotKind = tech; o.lateShot = lateHit && lw >= 0.5 && !under; o.weakShot = weakSw || shortLift;
  launch(mShot, side);
  // 12-12 사용자(온라인 친구전 "갑자기 공이 날아와서 낮은 공은 못 받음"): 늦게 도착한 스윙(손님 0.3~0.5초)만큼 셔틀을 앞으로 돌리면
  //   받는 사람의 반응 시간이 그만큼 사라짐 → 받는 쪽이 사람이면 앞으로 돌리는 건 FF_HUMAN초까지만 (판정은 그대로 되돌린 시각으로)
  const ff = Math.min(Math.max(0, gameT - past.t), isHuman(other(side)) ? FF_HUMAN : 1);
  for (let t = 0; t < ff; t += 1 / 240) { const px = sh.x; step(sh, 1 / 240); if (!sh.netted && hitsNet(px, sh)) { sh.netted = true; sh.vx = sh.vz = 0; sh.vy = Math.min(sh.vy, 0); } if (sh.y <= 0) { sh.y = 0.01; break; } }
  if (side === 'me' && !isHuman('ai') && !COLLECT) readNote(readKey(from, mstat.rally === 3 && server === 'me'), tech);   // g5: 버릇 기억 (launch 뒤라 랠리 수 +1)
  lastTech = tech;   // planAI가 이번 타구 종류를 보게 먼저 (이전: 지난 타구로 판단 → 드롭·납작한 공 대응이 한 박자 늦음)
  if (isHuman(other(side))) planHuman(other(side), ff); else planAI(ff);   // 받는 쪽은 실제 타구 시각부터 반응
  // 중계 자막: 기술 이름 + 타구 속도. 아래 줄: 약하게 넘어간 공 > 크로스·직선 > 물러나 친 공 (정타는 아무것도 안 붙임)
  const al = hOver || COLLECT ? 'center' : aimLabel(aim);
  hitCaption(tech, side, lateHit && lw >= 0.5 && !under, tiredErr ? (tiredErr === 'net' ? '지쳐서 네트에 걸림' : '지쳐서 길게 나감') : weakSw ? (under ? '오버 스윙이라 약하게' : '언더 스윙이라 약하게') : shortLift ? '바닥 직전이라 짧게' : al === 'cross' ? '크로스' : al === 'straight' ? '직선' : null);
  lastTech = tech; onlHit(side, tech); sndHit(tech, sndOwn(side));
  return { result: 'hit', dtErr, tech, techY, frozenWait, terr: tiredErr, late: lateHit && lw >= 0.5, under, weak: weakSw, short: shortLift, aim: +aim.toFixed(2), aimC: Math.round(aimC * 1000), stroke, tgtZ: +tgtL.z.toFixed(2), from: { x: +from.x.toFixed(2), y: +from.y.toFixed(2), z: +from.z.toFixed(2) } };
}

function resolvePoint() {
  if (lab()) { lab().ballEnd(); return; }   // 라켓 시험, 튜토리얼: 점수 없이 다음 공으로
  const h = sh.lastHitter, other = h === 'me' ? 'ai' : 'me';
  const [lo, hi] = h === 'me' ? [NET_X, COURT] : [0, NET_X];
  let winner, why;
  if (sh.netted) { winner = other; why = 'NET'; }
  else if (sh.isServe && !inServiceCourt(sh.x, sh.z, h)) { winner = other; why = 'SERVICE FAULT'; }
  else if (sh.x >= lo && sh.x <= hi && Math.abs(sh.z) <= HALF_W) { winner = h; why = h === 'me' ? 'WINNER' : 'MISS'; }
  else { winner = other; why = 'OUT'; }
  score[winner]++; server = winner; updateScoreEl(); mstat.lastWhy = why;
  if (SIMH) simLog.push({ e: 'pt', winner, why, rally: mstat.rally, diff: diffKey, st: +stam.ai.toFixed(2), stm: +stam.me.toFixed(2) });   // 측정용(g5)
  const ptStm = stmPair();   // 12-16 기록: 점수가 난 때의 체력 [남색, AI] (회복 전)
  fatRest();
  const rallyN = mstat.rally; mstat.longest = Math.max(mstat.longest, mstat.rally); mstat.rally = 0;
  if (arena) arena.cheer(winner === 'me' || MP2 ? 1 : 0.5); emitUi('cheer', winner === 'me' || MP2 ? 1 : 0.5);
  glogPush({ ev: 'point', winner, why, by: h, last: h === 'me' ? lastTech : ai.shotKind, rally: rallyN, score: [score.me, score.ai], games: [games.me, games.ai], stm: ptStm });
  const WHY = { NET: '네트에 걸림', OUT: '아웃', 'SERVICE FAULT': '서비스 폴트' };
  const rl = mstat.longest === rallyN && rallyN >= 12 ? `랠리 ${rallyN}타, 오늘 최장` : rallyN >= 10 ? `랠리 ${rallyN}타` : '';
  showToast(PNAME[winner], null, WHY[why] || rl, 1.6, { k: 'POINT', who: winner });   // 아웃·네트·폴트면 이유, 아니면 긴 랠리 타 수
  // 듀스 알림 (12-12 사용자): 10:10부터 동점이 되면 DEUCE(2점 앞서야 이김), 14:14면 GOLDEN POINT(듀스 없이 다음 1점이 이김, 15점 상한)
  //   GAME START처럼 화면 가운데 크게, 스윙 없이 1.7초 보여 주고 지나감
  if (!COLLECT && !GS_OFF && score.me === score.ai && score.me >= GAME_PTS - 1) gsFlash = { me: score.me, ai: score.ai, gold: score.me === GAME_CAP - 1 };
  // 게임 포인트·매치 포인트 알림 (12-12 사용자: 듀스처럼 화면 가운데 빨간 띠로). 누가 포인트를 쥐었는지가 바뀔 때만 (10:5 → 10:6처럼 같은 사람이 계속 쥐면 다시 안 띄움)
  else if (!COLLECT && !GS_OFF && !wonGame(score[winner], score[winner === 'me' ? 'ai' : 'me'])) {
    const hold = (a, b) => { for (const w of ['me', 'ai']) { const s0 = w === 'me' ? a : b, s1 = w === 'me' ? b : a; if (wonGame(s0 + 1, s1)) return w + (games[w] === GAMES_WIN - 1 ? ':mp' : ':gp'); } return ''; };
    const now = hold(score.me, score.ai), before = hold(score.me - (winner === 'me' ? 1 : 0), score.ai - (winner === 'ai' ? 1 : 0));
    if (now && now !== before) { const [who, pt] = now.split(':'); gsFlash = { me: score.me, ai: score.ai, gold: false, pt, who }; }
  }  const scEl = document.getElementById('score'); scEl.classList.remove('pulse'); void scEl.offsetWidth; scEl.classList.add('pulse');
  sh.state = 'dead'; sh.timer = 1.4;
  // 한 판 11점, 10:10부터 듀스(2점 차), 15점 상한: 판 끝. 잠깐 보여 주고 0:0으로 새 판, 이긴 쪽이 먼저 서브
  // 3판 2선승(사용자 요청): 2판 먼저 이기면 경기 끝 → MATCH 자막 뒤 판 수·점수 모두 0으로 새 경기
  if (!COLLECT && wonGame(score[winner], score[winner === 'me' ? 'ai' : 'me'])) {
    games[winner]++; mstat.games.push([score.me, score.ai]);
    if (games[winner] >= GAMES_WIN) { sh.timer = 2.6; sh.newGame = 'match'; sh.matchWinner = winner; showToast(`${PNAME[winner]} 승리`, null, `게임 ${games.me}–${games.ai}`, 2.6, { k: 'MATCH', who: winner }); }
    else if (GS_OFF) { sh.timer = 3.4; sh.newGame = 'game'; showToast(`${PNAME[winner]} ${score[winner]}–${score[winner === 'me' ? 'ai' : 'me']}`, null, `게임 ${games.me}–${games.ai}`, 3.2, { k: 'GAME', who: winner }); }
    else { sh.timer = 1.2; sh.newGame = 'game'; gsSet = { winner, me: score.me, ai: score.ai, gme: games.me, gai: games.ai, n: mstat.games.length }; }   // 세트 결과 카드(WIN/LOSE)는 공이 떨어지고 1.2초 뒤
    arena && arena.cheer(1); emitUi('cheer', 1); updateScoreEl();
  }
  if (COLLECT) { rec.points.push({ at: Date.now(), winner, why, lastHitter: h, promptId: prompt ? prompt.id : null }); prompt = null; promptEl.style.opacity = 0; }
}

function moveToward(o, speed, dt) {
  if (typeof speed === 'object') return moveModel(o, speed, dt);
  if (o.walkBack) speed = Math.min(speed, 1.5);   // 점수 뒤 서브 자리로 걸어감
  const dx = o.tx - o.x, dz = o.tz - o.z, dist = Math.hypot(dx, dz), m = speed * dt;
  if (dist <= m || dist < 1e-9) { o.x = o.tx; o.z = o.tz; } else { o.x += dx / dist * m; o.z += dz / dist * m; }
}
// 이동 모델(영상 트래킹): 가속·감속 한계, 방향별 최고 속도, 칠 시각에 맞춘 속도, 홈 복귀는 느긋하게, 스플릿 스텝 때 감속
function moveModel(o, P, dt) {
  if (o.vx === undefined) { o.vx = 0; o.vz = 0; }
  const f = o === me ? 1 : -1, K2 = accK();
  const lp = o.leap, leapOn = lp && !o.dive && gameT >= lp.at - LEAP_PRE && gameT < lp.at + LEAP_POST;
  if (lp && gameT >= lp.at + 0.25) o.leap = null;
  if (leapOn) { if (!lp.from) lp.from = { x: o.x, z: o.z }; o.tx = lp.x; o.tz = lp.z; o.arriveAt = lp.at; }   // 공중: 셔틀 뒤로
  const dx = o.tx - o.x, dz = o.tz - o.z, dist = Math.hypot(dx, dz);
  let wx = 0, wz = 0;
  if (dist > 0.004) {
    const ux = dx / dist, uz = dz / dist;
    let cap = vmaxDir(P, f, ux, uz);
    const T = o.arriveAt != null ? o.arriveAt - gameT : null;
    if (T === null) cap = Math.min(cap, P.vRec * moveK());
    if (o.walkBack) cap = Math.min(cap, 1.5);   // 점수 뒤 서브 자리로: 걷는 속도 (영상: 랠리 사이 1.2~1.6m/s)
    else if (T > 0.05) {   // 이 시간 안에 멈춰 서려면 필요한 최고 속도 (가속·감속 포함) — 시간이 남아도 vMin 이상으로는 달림
      const k = 1 / (2 * P.acc * K2) + 1 / (2 * P.dec * K2), disc = T * T - 4 * k * dist;
      if (disc > 0) cap = Math.min(cap, Math.max(P.vMin * moveK(), 1.12 * (T - Math.sqrt(disc)) / (2 * k)));
    }
    if (o.splitFrom != null && gameT >= o.splitFrom && gameT < o.splitTo) cap = Math.min(cap, P.split);
    if (leapOn) cap = Math.max(cap, dist / Math.max(0.12, lp.at - gameT) * 1.15);   // 뛰어 물러남: 공중에서 남은 거리를 타격 시각까지
    const v = Math.min(cap, Math.sqrt(2 * (o.walkBack ? 1.6 : P.dec * K2) * dist));   // 걸어 돌아올 땐 마지막 0.7m쯤에 걸쳐 천천히 섬(r9: 1.5m/s 그대로 와서 딱 서며 몸만 네트로 돌아 다리가 옆으로 쏠렸음)
    wx = ux * v; wz = uz * v;
  }
  let ex = wx - o.vx, ez = wz - o.vz; const e = Math.hypot(ex, ez);
  const lim = (Math.hypot(wx, wz) > Math.hypot(o.vx, o.vz) ? (o.walkBack ? 2.5 / K2 : P.acc) : P.dec) * K2 * dt * (leapOn ? 2.5 : 1);   // 걸어 돌아갈 땐 0.6초쯤에 걸쳐 걸음을 붙임(r9: 0.15초 만에 1.5m/s → 돌아서기도 전에 몸이 옆으로 끌려가 다리가 한쪽으로 쏠렸음)
  if (e > lim) { ex *= lim / e; ez *= lim / e; }
  o.vx += ex; o.vz += ez;
  o.x += o.vx * dt; o.z += o.vz * dt;
  if (dist < 0.01 && Math.hypot(o.vx, o.vz) < 0.08) { o.x = o.tx; o.z = o.tz; o.vx = o.vz = 0; }
}

// ---------- 관전 모드 (?watch 또는 V 키): 남색 선수도 컴퓨터가 쳐서 두 선수 움직임을 구경 ----------
// 관전은 저장하지 않음: ?watch 주소는 그 페이지에서만, 메뉴(V)로 켠 것도 새로 열면 꺼짐 (QA: 한 번 켜면 일반 주소에서도 QR 창 없이 관전으로 열리고 이유도 안 보였음)
const WATCH_URL = new URLSearchParams(location.search).has('watch');
let WATCH = !COLLECT && WATCH_URL;
LS.remove('pbWatch');   // 예전 버전이 남긴 값 정리
// 측정용(?watch&simhuman[&late=초]): 관전 모드 남색을 '사람처럼' 침 — 관전 전용 범실·뜬 리턴을 안 쓰고(사람 규칙 그대로), 안 닿는 공은 늘 몸을 던지고,
//   스윙은 평균 late초 늦게(기본 0.05: 실전 기록 타이밍 중앙 보통 -66ms·어려움 -46ms) ± 표준편차 약 0.07초. 일반 관전·게임에는 영향 없음
const SIMH = WATCH && new URLSearchParams(location.search).has('simhuman'), SIMH_LATE = +(new URLSearchParams(location.search).get('late') ?? 0.05), SIMH_SD = +(new URLSearchParams(location.search).get('sd') ?? 0.07), SIMH_REC = +(new URLSearchParams(location.search).get('rec') ?? 0);   // sd: 스윙 타이밍 흔들림(초, 대략 표준편차), rec: 내 스윙 사이 최소 간격(초, 실전: 내 서브 → 다음 스윙 1.3~1.5초)
const SIMH_LATEP = +(new URLSearchParams(location.search).get('latep') ?? 0);
// 측정용(?watch&car=번호): 관전 모드에서 스토리 모드 상대 성향으로 (화면 없이 PM만)
{ const n = +new URLSearchParams(location.search).get('car'); if (WATCH && persona(n)) { car.p = persona(n); diffKey = car.p.diff; } }
// 측정용(12-15 rg): underp = 초록 → 주황으로 바뀌는 공을 일부러 늦게(주황 구간에서) 언더로 칠 확률, mis = 원 색과 반대 방향으로 휘두를 확률 (둘 다 기본 0)
const SIMH_UNDERP = +(new URLSearchParams(location.search).get('underp') ?? 0), SIMH_MIS = +(new URLSearchParams(location.search).get('mis') ?? 0);
// 측정용(?simhuman&rt): 사람 반응 한계 — 상대가 친 뒤 칠 때까지 시간(ft)이 짧으면 못 휘두름. 12-12 실전 기록(어려움): 0.35초 안 드라이브 44%·푸시 8%·킬 11%, 0.35~0.45초 80~90%, 0.45초 넘으면 거의 다 (스매시는 미리 대비해 0.35초 안도 80%)
const SIMH_RT = SIMH && new URLSearchParams(location.search).has('rt');
const rtSucc = (ft, tech) => clamp((tech === 'smash' ? 0.55 : 0.1) + (ft - 0.25) * (tech === 'smash' ? 2.5 : 4.5), 0.05, 1);   // simhuman 남색이 물러나 늦게 치는 비율 배율 (0 = 안 함)
const watchModel = () => WATCH && !SIMH;   // 남색이 관전 전용 모델(범실·뜬 리턴·다이빙 확률)로 치나
let autoPlan = null;
const watchEl = document.createElement('div'); watchEl.id = 'watchChip'; watchEl.textContent = '관전 모드, 화면을 누르면 소리가 나요';
addEventListener('pointerdown', () => { watchEl.textContent = '관전 모드'; }, { once: true }); document.body.append(watchEl);
// 경기 기록(일반 게임, 관전 모드 제외): 내 스윙(폰 센서 특징 포함)·상대 타구·득점을 이 브라우저에만 모아 두고, 메뉴의 '경기 기록 저장'(L)으로 파일로 받음
const GLOG_KEY = 'pbGameLog';
// 저장(문자열로 바꿔 localStorage에 씀)은 수천 개면 메인 스레드를 100ms 넘게 막음 → 랠리 중엔 안 하고, 득점 직후·멈춤·탭 숨김·페이지 닫힘 때만
//   상한 3000개(이전 6000): 저장 한 번에 걸리는 시간을 반으로. 기록 파일 저장(L)은 메모리의 glog를 그대로 씀
const GLOG_MAX = 3000;
let glog = []; try { const g = JSON.parse(LS.get(GLOG_KEY) || '[]'); glog = Array.isArray(g) ? g.filter(e => e && typeof e === 'object' && !Array.isArray(e)).slice(-GLOG_MAX) : []; } catch (e) { glog = []; }   // null·객체가 들어 있어도 페이지가 뜨게
let glogDirty = false, glogT = 0;
function glogPush(e) {
  if (COLLECT || WATCH) return;
  glog.push({ at: Date.now(), diff: diffKey, ...e });
  if (glog.length > GLOG_MAX) glog.splice(0, glog.length - GLOG_MAX);
  glogDirty = true;
  if (e.ev === 'point') glogSaveSoon();   // 득점 직후: 다음 서브까지 선수들이 걸어 돌아가는 동안
  updLogRow();
}
function glogSave() {
  clearTimeout(glogT); glogT = 0;
  if (!glogDirty) return; glogDirty = false;
  if (!LS.set(GLOG_KEY, JSON.stringify(glog), false)) {   // 용량 초과: 오래된 절반을 버리고 한 번 더, 그래도 안 되면 조용히 넘어감
    const half = glog.slice(-Math.floor(glog.length / 2));
    LS.set(GLOG_KEY, JSON.stringify(half), false);
  }
}
function glogSaveSoon() { if (!glogT) glogT = setTimeout(glogSave, 400); }
addEventListener('visibilitychange', () => { if (document.hidden) glogSave(); });
addEventListener('pagehide', glogSave);
function updLogRow() { const el = document.querySelector('#helpPanel [data-key="l"] span'); if (el) el.textContent = glog.length ? `${glog.filter(e => e.ev === 'swing').length}번 스윙, ${glog.filter(e => e.ev === 'point').length}점 기록됨` : '아직 기록 없음'; }
function saveGameLog() {
  if (!glog.length) { notice('경기 기록이 아직 없어요', '경기 기록 저장'); return; }
  const d = new Date(), pad = n => String(n).padStart(2, '0');
  const name = `phonminton-game-log-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`;
  saveJson(name, { kind: 'phonminton-game-log', v: 1, savedAt: d.toISOString(), n: glog.length, entries: glog }, '경기 기록 저장');
}
// JSON 파일로 내려받기 (경기 기록, 라켓 시험 결과): 이 브라우저에서 바로 파일로, 어디에도 보내지 않음
function saveJson(name, obj, title) {
  const blob = new Blob([JSON.stringify(obj)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  notice(title, name, 2.2);
}
// 관전을 끄면 주소의 ?watch도 지움: 새로 고침해도 다시 관전으로 열리지 않게
function unWatchUrl() { try { if (!WATCH_URL || !new URLSearchParams(location.search).has('watch')) return; const q = location.search.slice(1).split('&').filter(x => x && decodeURIComponent(x.split('=')[0]) !== 'watch').join('&'); history.replaceState(history.state, '', location.pathname + (q ? '?' + q : '') + location.hash); } catch (e) {} }
function setWatch(on) {
  WATCH = on && !COLLECT; watchEl.style.display = WATCH ? 'block' : 'none'; autoPlan = null;
  if (WATCH && uiReady) for (const sd of ['me', 'ai']) showCalib(null, sd);   // 관전엔 보정 창을 띄우지 않음
  if (!WATCH) unWatchUrl();
  if (uiReady && WATCH && vsMode !== '1p') { setVs('1p', false); return; }   // 관전 모드를 켜면 1인 모드로 (2인 대전과 함께 쓸 수 없음)
  applyVs();
}
setWatch(WATCH);
// 대전 모드 적용: 이름(나/상대 ↔ P1/P2)·카메라·메뉴·QR 창·폰 자리 표시
function applyVs() {
  const was = MP2;
  MP2 = (vsMode === '2p' || (vsMode === 'on' && !!ONL)) && !WATCH && !COLLECT;
  // 온라인: 각자 화면에서 내 선수 = '나', 상대 = '친구' (12-12 사용자: P1·P2로는 누가 나인지 모름). 한 화면 2인은 P1·P2(색), 관전은 선수 색 이름
  if (MP2 && ONL) { PNAME[MYSIDE()] = '나'; PNAME[other(MYSIDE())] = '친구'; }
  else { PNAME.me = MP2 ? 'P1' : WATCH ? '남색' : CAR() && careerUi ? careerUi.myName() : '나'; PNAME.ai = MP2 ? 'P2' : CAR() ? car.p.name : WATCH ? '라임' : '상대'; }
  document.body.classList.toggle('mp2', MP2); document.body.classList.toggle('car', vsShown() === 'car');
  { const r = document.querySelector('#helpPanel p.rule'); if (r) r.innerHTML = `<b>경기 규칙</b>${vsShown() === 'car' ? RULE_CAR : RULE_LINE}`; }
  document.body.classList.toggle('onl', !!ONL); document.body.classList.toggle('guest', ONL === 'guest');
  document.querySelectorAll('#helpPanel [data-vs]').forEach(b => b.classList.toggle('on', b.dataset.vs === vsShown()));
  { const h = document.getElementById('diffHd'); if (h) h.firstChild.textContent = ONL === 'guest' ? '판정 난이도 (방장이 정해요) ' : MP2 ? '판정 난이도 (두 사람 같음) ' : '난이도 '; }
  { const sl = document.getElementById('spd'); if (sl) sl.disabled = ONL === 'guest'; }   // 공 속도도 방장 것
  updateScoreEl();
  if (!uiReady) return;
  applyCamMode(); renderPair(); updServeHint(); tintRackets();
  if (was !== MP2 || ONL) for (const s of ['me', 'ai']) send(slotMsg(s), s);
}
function vsShown() { return WATCH || COLLECT ? '1p' : vsMode === '1p' && car.on ? 'car' : vsMode; }
function newMatch() {   // 0:0 새 경기 (대전 모드를 바꿀 때·온라인 친구가 처음 들어왔을 때)
  resMain = null; matchFmt(); hideResult(); emitUi('hres'); score.me = score.ai = 0; games.me = games.ai = 0; mstat = newStats(); sh.newGame = false; server = 'me'; sh.state = 'dead'; sh.timer = 0.3; pairLost = null;
  room.rm = { me: false, ai: false };
  for (const s of ['me', 'ai']) { calibBy[s] = null; calibDone[s] = 0; } showCalib(null, 'me');
  updateScoreEl(); gameStart();
}
// 대전 모드 바꾸기: 0:0 새 경기. 2인인데 라켓이 다 안 붙었으면 QR 창(자리 두 개)을 띄움
function setVs(v, say = true) {
  if (COLLECT) return;
  if (v === 'car' || v === '1p') carMode(v === 'car');   // 스토리 모드 ↔ 1인 자유 경기 (둘 다 1인 모드)
  else { carMode(false, true); }
  vsMode = ['2p', 'on'].includes(v) ? v : '1p'; LS.set('pbVs', vsMode);
  if (vsMode !== '1p' && WATCH) { WATCH = false; watchEl.style.display = 'none'; autoPlan = null; unWatchUrl(); }
  if (vsMode !== 'on' && ONL) onlLeave(false);   // 온라인 방에서 나감
  applyVs();
  newMatch();
  if (LOC2() && !bothOpen()) { pairKey = ''; renderPair(); pairEl.classList.remove('hidden'); }
  if (vsMode === 'on') { pairEl.classList.add('hidden'); openRoom(); }
  if (car.on && vsMode === '1p' && !WATCH) { if (careerUi) careerUi.enter(); return; }   // 스토리 모드: (처음이면 이름, 첫 이야기) 사다리에서 상대를 고름
  if (say) notice(vsMode === 'on' ? '온라인 대전' : MP2 ? '한 화면 대전' : '연습', vsMode === 'on' ? '방을 만들거나 코드로 들어가요' : MP2 ? '한 화면에서 0 : 0부터' : '컴퓨터와 0 : 0부터');
}
// 스토리 모드 켜고 끄기: 끄면 상대 성향, 이름, 모습, 난이도를 1인 자유 경기 것으로 (keepPick: 2인, 온라인으로 갈 때 저장 값은 그대로 둠)
function carMode(on, keepPick = false) {
  if (!keepPick) { car.on = on; LS.set('pbCar', on ? '1' : '0'); }
  if (car.p) { car.p = null; diffKey = DIFF[LS.get('pbDiff')] ? LS.get('pbDiff') : 'easy'; carLook(); carSend(); }
  if (!on && careerUi) { careerUi.hideAll(); carHid = null; }
  if (story) story.cancel();   // 대사 중에 모드를 바꾸면 대사는 그냥 닫음
}
const pick = a => a[Math.random() * a.length | 0];
let simSwAt = -9, simSwSrv = false, simRally = 0, simAlt = 0;
const simLog = window.__simLog = [];   // 측정용(g5): 타구·점수 기록 (simhuman일 때만 채움)
// 측정용 고정 전략(?simhuman&strat=이름): 필승법 찾기 (g5). 게임·관전에는 영향 없음. 반환 [세기, 위아래, 좌우] 또는 null(기본 섞어 치기)
const SIMH_ST = SIMH ? new URLSearchParams(location.search).get('strat') : null;
const SIM_SERVE = { lsdrop: 'long', lsfront: 'long', lsonly: 'long', sspush: 'short', ssonly: 'short' };
function simStrat(k, y, h) {
  const hi = y >= 1.9, mid = y >= 1.1 && !hi, front = me.hitPt && me.hitPt.x > NET_X - 2.2;
  const soft = ['weak', 'down', h];   // 앞쪽으로 떨어뜨리기: 높으면 드롭, 낮으면 헤어핀(중간 높이는 푸시)
  switch (k) {
    case 'lsdrop': return simRally === 1 ? soft : null;                    // 롱 서브 → 받은 리턴을 앞으로 떨어뜨림, 그 뒤는 보통
    case 'lsfront': case 'hairpin': return soft;                            // (롱 서브 +) 늘 앞으로
    case 'sspush': return mid || front && y >= NET_H ? ['mid', 'down', h] : ['strong', 'up', h];   // 숏 서브 → 늘 뒤로 밀기(푸시·리프트·클리어)
    case 'smash': return hi ? ['strong', 'down', h] : null;                 // 어깨 위 공은 다 스매시
    case 'clear': return ['strong', 'up', 'left'];                          // 늘 같은 구석으로 높게(클리어·리프트·드라이브)
    case 'altcd': return (simAlt++ % 2) ? ['strong', 'up', h] : soft;       // 클리어 ↔ 드롭 번갈아
    case 'kill': return ['strong', 'down', h];                              // 늘 세게 내리침(스매시·킬·푸시)
    case 'drive': return mid ? ['mid', 'up', h] : null;                     // 중간 높이는 늘 드라이브
    case 'netatk': {   // g5c 네트 공격형: AI가 뒤쪽·뒤로 가는 중·일어나는 중·방금 높고 깊게 친 뒤면 AI 반대쪽 앞으로 떨어뜨림(높으면 드롭, 낮으면 헤어핀)
      const away = ai.z > 0.4 ? 'left' : ai.z < -0.4 ? 'right' : pick(['left', 'right']);
      const open = ai.x > 10.9 || (ai.vx || 0) > 0.5 || downLeft(ai) > 0 || /clear|lift/.test(ai.shotKind || '');
      return open && (hi || y < 1.1 || front) ? ['weak', 'down', away] : null;
    }
  }
  return null;
}
const simH = h => SIMH_ST === 'cross' ? (me.z > 0.3 ? 'left' : me.z < -0.3 ? 'right' : pick(['left', 'right'])) : SIMH_ST === 'body' ? (ai.z > 1.1 ? 'right' : ai.z < -1.1 ? 'left' : 'center') : h;   // 관전 simhuman: 남색이 마지막으로 휘두른 시각
function autoPlay() {
  if (!WATCH || paused) return;
  if (sh.state === 'over') return;   // 결과 화면 → resultTick
  if (sh.state === 'serveMe' && sh.ready) {
    if (!autoPlan || !autoPlan.serve) autoPlan = { serve: true, at: gameT + rand(0.7, 1.3) };
    if (gameT >= autoPlan.at) { autoPlan = null; simSwAt = gameT; simSwSrv = true; simRally = 0;
      const sv = SIMH_ST && SIM_SERVE[SIMH_ST]; const long = sv === 'long' ? true : sv === 'short' ? false : Math.random() >= 0.6;
      if (!long) onSwing('weak', 'down', 'center'); else onSwing('strong', 'up', pick(['left', 'center', 'right'])); }
    return;
  }
  if ((sh.state === 'toMe' || sh.state === 'landing') && sh.idealT !== null) {
    // 일부러 늦게 휘두르지 않음(이전 7%) — 영상엔 닿는 공을 놓친 점수가 없음. 랠리는 대신 네트·아웃 범실로 끝남(ERR)
    if (!autoPlan || autoPlan.idealT !== sh.idealT) {
      autoPlan = { idealT: sh.idealT, at: sh.idealT + (SIMH ? SIMH_LATE + (rand(-1, 1) + rand(-1, 1) + rand(-1, 1)) * SIMH_SD : rand(-0.04, 0.03)) };
      if (SIMH_RT && !sh.isServe) { const ft = sh.idealT - (sh.launchT ?? gameT); if (Math.random() > rtSucc(ft, ai.shotKind)) { autoPlan.at = Infinity; simLog.push({ e: 'rtfail', ft: +ft.toFixed(2), tech: ai.shotKind }); } }
      // 머리 위로 넘어가는 높은 공: 컴퓨터(AI)와 같은 비율로 물러나 늦게 침 (simhuman 측정은 latep 배율, 기본 0 — 예전과 같게)
      if (sh.late && sh.late.hi && Math.random() < lateChance(sh.late.press) * (SIMH ? SIMH_LATEP : 1)) { const q = latePick({ y1: sh.late.y1, pts: sh.late.pts }); autoPlan.at = q.t; autoPlan.late = true; }
      if (SIMH && SIMH_UNDERP && sh.late && sh.ouT !== null && sh.ouT > sh.idealT && sh.late.t1 - sh.ouT > 0.08 && Math.random() < SIMH_UNDERP) { autoPlan.at = rand(sh.ouT + 0.03, sh.late.t1 - 0.03); autoPlan.late = true; }
    }
    if (SIMH && SIMH_REC && simSwSrv && autoPlan.at < simSwAt + SIMH_REC) autoPlan.at = simSwAt + SIMH_REC;
    if (gameT >= autoPlan.at) {
      autoPlan.at = Infinity; simSwAt = gameT; simSwSrv = false;
      // 12-15 rg: 휘두르는 순간 원 색을 보고 스윙 방향을 고름 — 주황(언더 구간)이면 지금 셔틀 높이로 언더 기술, 초록이면 처음 계획한(앞) 타점 높이로.
      //   좌우는 치는 시점이 정함(h = 가운데 → 게임이 시점으로). mis 확률로 색과 반대 방향
      const und = zoneUnderAt(gameT), y = und ? (me.hitPt ? me.hitPt.y : sh.y) : me.planPt && sh.late ? me.planPt.y : me.hitPt ? me.hitPt.y : sh.y, r = Math.random(), h = SIMH ? simH('center') : pick(['left', 'center', 'right']);   // 일반 관전: 예전처럼 좌우를 골라 줌(자동 스윙은 시점이 거의 정타라)
      simRally++;
      const flip = SIMH_MIS && Math.random() < SIMH_MIS, sw = (a, dd, hh) => onSwing(a, flip ? (dd === 'up' ? 'down' : 'up') : dd, hh);
      const st = SIMH_ST && simStrat(SIMH_ST, y, h);
      if (st) onSwing(...st);
      else if (sh.loose && y >= NET_H - 0.1 && y < 1.9 && me.hitPt && me.hitPt.x > NET_X - 2.2) sw('strong', 'down', h);   // 뜬 블록·네트 리턴 → 네트 킬
      else if (y >= 1.9 && !und) r < 0.6 ? sw('strong', 'down', h) : r < 0.8 ? sw('weak', 'down', h) : sw('mid', 'down', h);        // 스매시 60%·드롭·클리어
      else if (y >= 1.1) r < 0.5 ? sw('mid', 'up', h) : sw('mid', 'down', h);                                                 // 드라이브·푸시
      else r < 0.55 ? sw('strong', 'up', h) : sw('weak', 'down', h);                                                           // 리프트·헤어핀
    }
  } else if (!(sh.state === 'serveMe')) autoPlan = null;
}

function update(dt) {
  gameT += dt;
  if (me.swingT < 1) me.swingT = Math.min(1, me.swingT + dt / 0.18);
  if (ai.swingT < 1) ai.swingT = Math.min(1, ai.swingT + dt / 0.18);
  tickToast(dt);

  for (const o of [me, ai]) if (o.dive && gameT - o.dive.t0 > DIVE_T) o.dive = null;
  fatTick(dt);
  for (const o of [me, ai]) if (o.pend && gameT >= o.pend.at) goTo(o, o.pend.x, o.pend.z, gameT, o.pend.arriveAt);   // 반응 시간이 지나면 출발
  if (!me.dive) moveToward(me, meMv(), dt);   // 12-16: 지친 만큼 (2인·온라인·라켓 시험은 meMv() = MOVE_ME)
  if (!ai.dive) moveToward(ai, isHuman('ai') ? MOVE_ME : fatMv('ai', aiDiff().mv), dt);   // 2인: 노랑도 남색과 같은 사람 선수 이동
  if (!isHuman('ai') && ai.diveAt !== null && gameT >= ai.diveAt) {
    ai.diveAt = null;
    // 몸을 던져도 못 닿는 거리(골반이 2m 날아가도 라켓 헤드가 셔틀까지 못 감: 3.1m 넘게 떨어짐)면 받아 내지 못하고 놓침.
    //   이전: 3.7m 떨어진 데서 던져도 쳐 내 라켓이 셔틀에서 1.3~1.9m 떨어진 채 공이 넘어감
    if (ai.saveDive && !COLLECT && Math.hypot(ai.diveTo.x - ai.x, ai.diveTo.z - ai.z) > DIVE_REACH) { ai.saveDive = false; ai.willHit = false; }
    if (sh.state === 'toAI') { if (ai.saveDive) startDive(ai, ai.diveTo.x, ai.diveTo.z); else missReach(ai, ai.diveTo.x + 0.3, ai.diveTo.z, false); }
  }
  for (const side of ['me', 'ai']) {   // 사람 선수(남색, 2인이면 노랑도)
    if (!isHuman(side)) continue;
    const o = P(side), fs = side === 'me' ? 1 : -1;
    if (o.diveAt !== null && o.diveAt !== undefined && gameT >= o.diveAt) {   // 다이빙 받기: 몸 던지는 순간
      o.diveAt = null;
      if (sh.state !== toSt(side)) o.saveDive = false;
      else if (Math.hypot(o.diveTo.x - o.x, o.diveTo.z - o.z) > DIVE_REACH) { o.saveDive = false; sh.idealT = null; if (SIMH) simLog.push({ e: 'divefail' }); missReach(o, o.diveTo.x - 0.3 * fs, o.diveTo.z, true); }   // 던져도 못 닿음
      else startDive(o, o.diveTo.x, o.diveTo.z);
    }
    // 머리 위로 넘어간 높은 공: 앞 타점에서 안 쳤으면 셔틀을 따라 뒤로 물러나 늦게 쳐도 닿는 자리로
    if (sh.late && sh.state === toSt(side) && sh.idealT !== null && gameT >= sh.idealT + LATE_GO && gameT <= sh.late.t1 && !o.dive && !o.saveDive) lateFollow(o);
    // 내가 못 친 공: 늦으면 몸을 던짐 (멈춤 모드에선 셔틀이 기다려 주니 안 함)
    if (sh.state === toSt(side) && !o.diveDone && !(COLLECT && freezeOn) && sh.land && !sh.land.net && (sh.land.x - NET_X) * fs < 0 &&
        (sh.idealT !== null ? gameT > lateEndT() + extraLag(side) : gameT > sh.launchT + sh.land.t - 0.42 + extraLag(side))) {   // 온라인 손님: 스윙이 늦게 도착하는 만큼 더 기다림
      o.diveDone = true; missReach(o, sh.land.x - 0.3 * fs, sh.land.z, true);
    }
  }

  if (window.PBSqueak) PBSqueak.tick(dt, gameT, me, ai, sh, sndCtx);   // 운동화 끽끽 소리 (js/squeak.js)
  if ((sh.state === 'serveMe' || sh.state === 'serveAI') && !sh.ready) {
    const near = o => Math.hypot(o.x - o.tx, o.z - o.tz) < 0.1 && Math.hypot(o.vx || 0, o.vz || 0) < 0.25;
    if (near(me) && near(ai)) {   // 둘 다 제자리에 섰음 → 서브 준비
      sh.ready = true; me.walkBack = ai.walkBack = false;
      // 위쪽 서브 안내가 뜨는 서브(2인·온라인 전부, 1인 내 서브)는 같은 말이 겹치니 SERVE 자막을 띄우지 않음
      if (!MP2 && (sh.state === 'serveAI' || WATCH || COLLECT) && (GS_OFF || drillOn())) showToast(sh.state === 'serveMe' ? (WATCH ? '남색 선수 서브' : '내 서브') : (WATCH ? '라임 선수 서브' : '상대 서브'), null, '', 1.4, { k: 'SERVE', who: sh.state === 'serveMe' ? 'me' : 'ai' });   // 서브하는 선수 쪽 아래 모서리 (12-11 사용자: 상대 서브도 표시)
      if (sh.state === 'serveAI') sh.timer = WATCH || GS_OFF || drillOn() ? 0.9 : 1.2;   // 12-19: 서브 안내 띠를 본 뒤에 서브 (이 순간 띠가 뜸)
    }
  }
  autoPlay();
  updServeHint();
  updDrillTgt();
  if ((drill && drill.tick(dt)) || (tut && tut.tick(dt))) return;   // 라켓 시험, 튜토리얼: 카드, 공 사이엔 셔틀을 멈춰 둠
  if (sh.state === 'over') { resultTick(); return; }   // 결과 화면
  if (sh.state === 'dead') { sh.timer -= dt; if (sh.timer <= 0) { if (sh.newGame === 'match') {   // 경기 끝 → 결과 화면, 다시 하기 전까지 멈춤
      sh.newGame = false; sh.state = 'over'; overAt = gameT;
      updateScoreEl(); room.lastRes = { winner: sh.matchWinner, games: mstat.games, stats: mstat }; emitUi('res', room.lastRes); room.rm = { me: false, ai: false };
      const cr = CAR() && careerUi ? careerUi.finish(car.p.n, sh.matchWinner === 'me') : null;   // 스토리 모드: 이기면 다음 상대가 열림 (저장)
      if (cr) resMain = cr.next ? () => carPick(persona(cr.next.n)) : cr.win ? () => { hideResult(); careerUi.showLadder(); } : () => carPick(car.p);   // 다음 상대, 다시 도전 = 대사부터
      const showR = () => showResult({ winner: sh.matchWinner, names: { ...PNAME }, mp2: MP2, onl: !!ONL, games: mstat.games, stats: mstat, techNames: Object.fromEntries(Object.entries(TECH).map(([k, v]) => [k, v.name])), car: cr, up: cr ? null : MP2 ? '대전으로' : '연습으로', diff: cr ? null : { cur: diffKey, list: DIFF_ORDER.map(k => [k, DIFF[k].name]) } }, () => ONL ? rematchVote('me') : resMain ? resMain() : restartMatch(), k => setDiff(k), () => homeExit());   // 결과 화면에서 다음 경기 난이도를 고름 (스토리 모드: 다음 상대·다시 도전 / 사다리로)
      if (cr && story) carLines(car.p, cr.win ? 'win' : 'lose', showR); else showR();   // 스토리 모드: 경기 뒤 대사 → 결과 화면
      return;
    }
    if (sh.newGame) { sh.newGame = false; score.me = score.ai = 0; updateScoreEl(); gameStart(); } resetRally(); } return; }
  if (sh.state === 'serveMe') { Object.assign(sh, servePt(me, true)); return; }
  if (sh.state === 'landing') { sh.timer -= dt; if (sh.timer <= 0) resolvePoint(); return; }
  if (sh.state === 'serveAI') { Object.assign(sh, servePt(ai, false)); if (isHuman('ai')) return; if (sh.ready) sh.timer -= dt; if (sh.timer <= 0) aiServe(); return; }   // 2인: P2 폰 스윙을 기다림

  if (sh.state === 'toAI' && !isHuman('ai') && !COLLECT && ai.hitAt !== null && ai.willHit && !ai.pre && gameT >= ai.hitAt - KILL_WARN) aiPreKind();   // 12-16 K3
  if (sh.state === 'toAI' && ai.hitAt !== null && gameT >= ai.hitAt) {
    ai.hitAt = null;
    if (ai.willHit && (COLLECT || ai.srvRecv || aiCanReach()) && !sh.netted && !(ai.dive && !ai.saveDive) && (COLLECT || !ai.saveDive || diveHitOk(ai, aiDiff().mv))) aiShot();   // 넘어져 있으면 못 침
    else { ai.swingT = 0; ai.swingDir = 'up'; ai.willHit = false; ai.saveDive = false; ai.pre = null; ai.killAt = null; }   // 못 받은 다이빙 받기: 나중에 몸을 던져도 치는 것처럼 보이지 않게
  }

  if (freezeOn && sh.state === 'toMe' && sh.idealT !== null && gameT >= sh.idealT) {
    if (!sh.frozen) {
      // 이번 프레임에서 정확히 칠 지점까지만 움직이고 멈춤
      const rem = sh.idealT - (gameT - dt);
      for (let t = 0; t < rem - 1e-6; t += 1 / 240) step(sh, Math.min(1 / 240, rem - t));
      sh.hist.push({ t: sh.idealT, x: sh.x, y: sh.y, z: sh.z });
      sh.frozen = true; sh.frozenAt = sh.idealT; if (prompt) prompt.frozenAt = Date.now(); showToast('HIT NOW', '#7dff9a');
    }
    return;   // 스윙할 때까지 셔틀콕 정지
  }
  // 예측(1/240초 간격)과 같은 간격으로 움직이고, 네트도 매 간격마다 확인 (느린 화면에서 네트에 걸리던 문제)
  const nSub = Math.max(1, Math.round(dt * 240));
  for (let i = 0; i < nSub; i++) {
    const px = sh.x; step(sh, dt / nSub);
    if (!sh.netted && hitsNet(px, sh)) { sh.netted = true; sh.x = NET_X + (sh.vx > 0 ? -0.05 : 0.05); sh.vx = 0; sh.vz = 0; sh.vy = Math.min(sh.vy, 0); }
    if (sh.y <= 0) break;
  }
  sh.trail.push({ x: sh.x, y: sh.y, z: sh.z }); if (sh.trail.length > 40) sh.trail.shift();
  sh.hist.push({ t: gameT, x: sh.x, y: sh.y, z: sh.z }); while (sh.hist.length && gameT - sh.hist[0].t > 1.0) sh.hist.shift();
  if (sh.y <= 0) {
    sh.y = 0;
    if (!sh.netted && (sh.state === 'toMe' || (sh.state === 'toAI' && isHuman('ai')))) { sh.landSide = sh.state === 'toMe' ? 'me' : 'ai'; sh.state = 'landing'; sh.timer = GRACE + extraLag(sh.landSide); }   // 늦게 도착하는 스윙을 잠깐 기다림
    else resolvePoint();
  }
}

// ---------- 3D 장면 ----------
// 소프트웨어 렌더링(하드웨어 가속 꺼짐)이거나 화질을 낮음 이하로 고른 경우 계단 현상 보정(MSAA)을 끔: 픽셀 계산이 크게 줄어듦
const SOFT_GL = (() => { try { const g = document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl'); const e = g && g.getExtension('WEBGL_debug_renderer_info'); return /swiftshader|llvmpipe|software|basic render/i.test(g ? g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER) : ''); } catch (e) { return false; } })();
const renderer = new THREE.WebGLRenderer({ antialias: !SOFT_GL && !(+LS.get('pbQual') >= 3), powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.setSize(innerWidth, innerHeight);
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.05, 120);
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
});
// 블렌더로 만든 경기장 모델(assets/models/*.glb). 못 불러오면 예전 코드 모델로
//   장비·경기장은 함께 받고(이전: 하나씩 차례로), 관중(people.glb 1.5MB)은 경기에 꼭 필요하지 않아서 그 뒤에 받아 나중에 바꿔 넣음 (느린 망에서 경기 화면이 빨리 준비되게)
//   ?record(영상 녹화)는 처음부터 관중이 있어야 해서 기다림
let venue = null, equip = null, people = null;
[equip, venue] = await Promise.all([
  loadEquipment().catch(e => { console.warn('장비 모델 불러오기 실패 → 기본 모델', e); return null; }),
  loadVenue({ COURT, HALF_W, NET_X }).catch(e => { console.warn('경기장 모델 불러오기 실패 → 기본 모델', e); return null; }),
]);
const peopleP = loadPeople().catch(e => { console.warn('관중 모델 불러오기 실패 → 기본 모델', e); return null; });
if (RECORD) people = await peopleP;
arena = buildArena(scene, renderer, { COURT, HALF_W, NET_X, NET_H, makeNet: equip && equip.makeNet }, venue, people, camera);
let peopleLate = null;   // 늦게 받은 관중: 랠리 중이 아닐 때 넣음(셰이더 준비로 한 프레임이 끊길 수 있어서)
if (!people) peopleP.then(P => { peopleLate = P; });
function placePeopleLate() {
  if (!peopleLate || !arena.setPeople) return;
  if (!paused && (sh.state === 'toMe' || sh.state === 'toAI' || sh.state === 'landing')) return;
  const P = peopleLate; peopleLate = null; arena.setPeople(P);
  if (QL[quality.level] && !QL[quality.level].crowd) scene.traverse(o => { if (/^crowd_/.test(o.name)) o.layers.set(1); });   // 화질 '낮음' 이하면 관중을 안 그리는 층으로
}
updateScoreEl();

// 선수: 나(카메라가 뒤에 있어서 반투명), AI
const meAth = makeAthlete(scene, { model: 'navy', shirt: '#1b3a5c', shorts: '#6cc3c1', skin: '#e3b48c', hair: '#151515', racket: '#ffd60a' });
const aiAth = makeAthlete(scene, { shirt: '#d7f04a', shorts: '#141414', skin: '#e0ac7e', hair: '#0f0f0f', racket: '#3a86ff' });
// 라켓 모양을 블렌더 라켓으로 교체 (손 위치·축 규칙 동일: 샤프트 +y, 헤드 중심 y=0.52)
if (equip) for (const [ath, col] of [[meAth, '#ffd60a'], [aiAth, '#3a86ff']]) {
  const r = ath.racket; for (const c of [...r.children]) r.remove(c);
  if (r.isMesh) r.material.visible = false;
  r.add(equip.makeRacket(col));
}
// 온라인: 1인칭에 보이는 내 라켓을 내 선수 색으로 (12-12 사용자: 손님(라임)인데 내 라켓이 파랑). 남색 선수 = 파랑 라켓, 라임 선수 = 라임 라켓.
//   1인·2인은 원래 색(남색 선수 노랑 라켓, 라임 선수 파랑 라켓) 그대로
function tintRackets() {
  for (const [ath, base, onl] of [[meAth, '#ffd60a', '#3a86ff'], [aiAth, '#3a86ff', '#c9e03a']]) {
    const col = ONL ? onl : base;
    ath.racket.traverse(o => {
      if (!o.isMesh || !(o.material.name === 'accent' || o.geometry.type === 'TorusGeometry')) return;
      if (!o.userData.ownMat) { o.material = o.material.clone(); o.userData.ownMat = true; }
      o.material.color.set(col);
    });
  }
}
// 타격 자세 종류: 높으면 오버헤드, 몸 반대쪽이면 백핸드, 낮으면 언더
const OVER_BH = 0.6, OVER_Y = 1.6;   // 머리 위 공을 백핸드로 치는 왼쪽 거리(m)
function strokeKind(o, pt, facing) {
  const rel = (pt.z - o.z) * facing;
  // 머리 위 공: 몸 왼쪽(백핸드 쪽)이라도 머리 위·왼어깨 위까지는 돌아 들어가는 포핸드 오버헤드(라운드 더 헤드)로 (m2 실제 경기 영상: 라켓 손목이
  //   어깨 위인 타구의 57~75%가 왼팔을 든 포핸드 오버헤드, 이전 게임 22~26% — 셔틀이 몸 중심에서 0.15m만 왼쪽이어도 백핸드였음)
  if (pt.y >= 1.8) return rel < -OVER_BH ? 'back' : 'over';
  // m3: 머리 높이(1.6m 이상)의 백핸드 쪽 공도 왼쪽으로 OVER_BH 안이면 돌아 들어가는 오버헤드 (높은 백핸드에서 팔이 몸통을 지나던 것도 줄어듦)
  if (pt.y >= OVER_Y) return rel < -OVER_BH ? 'back' : rel < 0 ? 'over' : 'drive';
  if (pt.y >= 1.0) return rel < 0 ? 'back' : 'drive';
  return rel < -0.05 ? 'back' : 'under';
}
// 한 스윙의 종류는 그 타점에 대해 한 번만 정함(가 있을 자리 o.tx/o.tz 기준): 이전엔 매 프레임 지금 몸 위치로 다시 골라, 셔틀 쪽으로
//   옆으로 달려가는 동안 백핸드 ↔ 오버헤드·포핸드가 스윙 도중 바뀌어 팔이 한 프레임에 뒤집혔음 (타격 순간 종류도 이 값)
function lockedKind(o, pt, facing) {
  if (o._kindPt !== pt) { o._kindPt = pt; o._kind = strokeKind({ x: o.tx ?? o.x, z: o.tz ?? o.z }, pt, facing); }
  return o._kind;
}
const MISS_LAG = 0.2;
function athleteInput(o, isMe) {
  const facing = isMe ? 1 : -1;
  let u = null, hit = o.hitPt, kind = 'drive';
  // m4: 못 받는 공에 팔 뻗기(missReach)는 타격 시각 = 지금이라 첫 프레임에 라켓이 1~1.7m 순간이동했음 → 보이는 스윙만 MISS_LAG초 늦게(짧게 압축된 스윙으로 뻗음)
  const lag = o.contactAt !== null && o.missAt === o.contactAt && !o.hitKind ? MISS_LAG : 0;
  if (o.contactAt !== null && gameT - o.contactAt < 0.6 + lag) u = gameT - o.contactAt - lag;
  // 스윙을 기다리는 동안: 앞으로 휘두르기 시작한 자리(-0.05)까지 그대로 나아가 기다림 (이전 -0.12에서 멈췄다가 타격 순간 0으로 한 프레임에 건너뜀)
  // 관전 모드: 자동 스윙 시각(autoPlan.at)을 미리 알므로 그 시각 기준으로 휘두름 → -0.05에서 멈춰 기다리다 타격 프레임에 라켓이 0.2~0.4m 건너뛰지 않음
  else if (isMe && WATCH && sh.state === 'toMe' && autoPlan && autoPlan.idealT === sh.idealT && isFinite(autoPlan.at) && o.hitPt) u = Math.min(gameT - autoPlan.at, -1 / 240);
  else if (isHuman(isMe ? 'me' : 'ai') && sh.state === (isMe ? 'toMe' : 'toAI') && sh.idealT !== null && o.hitPt) u = Math.min(gameT - sh.idealT, -0.05);   // 사람 선수(2인이면 노랑도): 스윙을 기다림
  else if (isMe && sh.state === 'serveMe' && sh.ready) { u = -0.01; hit = { x: sh.x, y: sh.y, z: sh.z - srvShDz(), serveR: serveSign > 0 }; }   // 서브 준비: 라켓 면을 셔틀 바로 뒤에 대고 기다림(백핸드 숏 서브)
  else if (!isMe && !MP2 && sh.state === 'toAI' && ai.hitAt !== null && ai.willHit && o.hitPt) u = Math.min(gameT - ai.hitAt, 0);   // AI는 정확히 hitAt에 침 → 멈춤 없이 이어서
  else if (!isMe && sh.state === 'serveAI' && sh.ready) { u = -0.01; hit = { x: sh.x, y: sh.y, z: sh.z }; }
  if (u !== null) {
    const serving = (isMe && sh.state === 'serveMe') || (!isMe && sh.state === 'serveAI');
    kind = serving ? 'serve' : o.contactAt !== null && o.hitKind ? o.hitKind : hit ? lockedKind(o, hit, facing) : 'drive';
  }
  // 점프: AI 점프 스매시, 수집 모드에서 스매시 지시
  const jumpOn = (kind === 'over' || (kind === 'back' && hit && hit.y > 2.55)) && u !== null && (isMe ? false : ai.jumpy);
  let jump = jumpOn && u > -0.3 && u < 0.25 ? Math.sin(Math.PI * (u + 0.3) / 0.55) : 0;
  // 내 선수: 뒤코트 높은 공은 낮게 뛰어 가위차기로 침 (영상: 뒤코트 오버헤드 대부분 발이 뜸). 스윙을 기다리는 동안 공중에 멈추지 않게 실제 시각 기준
  const hSt = isMe ? 'toMe' : 'toAI';   // 사람 선수에게 오는 공 상태 (2인이면 노랑도)
  //   물러나 따라가는 동안(늦게 치기)엔 타점이 내려가도 처음 계획한 타점(planPt) 기준으로 뛴 점프를 끝까지 (도중에 바닥으로 뚝 떨어지지 않게)
  const jPt = sh.late && o.planPt && sh.state === hSt ? o.planPt : hit, jKind = jPt === hit ? kind : strokeKind(o, jPt, facing);
  if (isHuman(isMe ? 'me' : 'ai') && jKind === 'over' && jPt && jPt.y > 2.3 && (isMe ? o.x < 3.4 : o.x > COURT - 3.4) && sh.idealT !== null && (sh.state === hSt || u >= 0)) {   // u=0(타격 프레임)도 공중 (이전: 타격 한 프레임만 바닥으로 떨어졌다 다시 뜸)
    const tj = sh.state === hSt ? gameT - sh.idealT : u;
    if (tj > -0.3 && tj < 0.25) jump = 0.55 * Math.sin(Math.PI * (tj + 0.3) / 0.55);
  }
  // 뛰어 물러나며 치기(가위차기, setLeap): 타격 0.3초 전 뛰어 0.25초 뒤 내려옴
  if (o.leap && hit && (kind === 'over' || kind === 'back') && !o.dive) {
    const tj = gameT - o.leap.at;
    if (tj > -0.3 && tj < 0.25) jump = Math.max(jump, 0.55 * Math.sin(Math.PI * (tj + 0.3) / 0.55));
  }
  // 12-16 K3 네트 킬 준비: '킬!' 자막과 함께 치기 0.25초 전부터 앞으로 뛰어들며 내리꽂음
  if (!isMe && ai.killAt !== null && !o.dive) { const tk = gameT - ai.killAt; if (tk > -KILL_WARN && tk < 0.2) jump = Math.max(jump, 0.5 * Math.sin(Math.PI * (tk + KILL_WARN) / (KILL_WARN + 0.2))); }
  const dive = o.dive ? { t: gameT - o.dive.t0, sx: o.dive.sx, sz: o.dive.sz, dx: o.dive.dx, dz: o.dive.dz, dist: o.dive.dist } : null;
  // 상대가 치기 직전(0.18초 전~0.06초 후) 스플릿 스텝
  const oppT = isMe ? (MP2 ? (sh.state === 'toAI' ? sh.idealT : null) : sh.state === 'toAI' && ai.willHit ? ai.hitAt : null) : (sh.state === 'toMe' && !sh.frozen ? sh.idealT : null);   // 2인: 노랑의 칠 시각도 sh.idealT
  const sp = oppT !== null && u === null ? (gameT - oppT + 0.18) / 0.24 : -1;
  const split = sp > 0 && sp < 1 ? Math.sin(Math.PI * sp) : 0;
  // 상대가 서브하려고 기다리는 동안은 리시브 자세
  const stance = u === null && sh.ready && ((isMe && sh.state === 'serveAI') || (!isMe && sh.state === 'serveMe')) ? 'receive' : u !== null && kind === 'serve' ? 'serve' : null;
  return { x: o.x, z: o.z, tx: o.tx, tz: o.tz, facing, walk: !!o.walkBack, t: gameT, swing: u === null ? null : { u, kind, hit }, jump, dive, split, stance };
}

// 셔틀콕: models.js의 실제 모양 깃털 셔틀(로컬 +z = 코르크) — 중계 화면에서 잘 보이게 1.5배
const shMesh = equip ? equip.makeShuttle() : makeShuttle(); shMesh.scale.setScalar(1.5); scene.add(shMesh);   // 블렌더 셔틀콕(실제 크기) ×1.5
// 셔틀 그림자: 가장자리가 부드럽게 퍼지는 점 (공이 어디 떨어질지 읽는 단서)
const shadowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,.75)'); gr.addColorStop(0.45, 'rgba(0,0,0,.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
// 12-19 떨어진 자리 표시: 점수가 난 뒤 셔틀이 바닥에 있는 동안 둘레에 고리 (코트 안 흰색, 밖 빨강)
const landRing = new THREE.Mesh(new THREE.RingGeometry(0.17, 0.24, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
landRing.rotation.x = -Math.PI / 2; landRing.visible = false; landRing.renderOrder = 2; scene.add(landRing);
let landRingT = 0;
function landRingTick(dt) {
  const on = sh.state === 'dead' && sh.y < 0.05 && !sh.netted;   // 늦은 스윙을 기다리는 동안(landing)은 아직 점수 전이라 안 띄움
  if (!on) { landRing.visible = false; landRingT = 0; return; }
  if (!landRing.visible) { landRing.visible = true; landRingT = 0; landRing.material.color.set(sh.x < -0.02 || sh.x > COURT + 0.02 || Math.abs(sh.z) > HALF_W + 0.02 ? 0xff5a5a : 0xffffff); }
  landRingT += dt; const k = (landRingT % 0.9) / 0.9;
  landRing.position.set(sh.x, 0.012, sh.z); landRing.scale.setScalar(1 + 0.7 * k); landRing.material.opacity = Math.min(1, landRingT / 0.15) * (0.95 - 0.6 * k);
}
const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
shadow.rotation.x = -Math.PI / 2; scene.add(shadow);
const TRAIL_N = 40;
const trailGeo = new THREE.BufferGeometry();
const trailPos = new THREE.BufferAttribute(new Float32Array(TRAIL_N * 3), 3);
trailPos.setUsage(THREE.DynamicDrawUsage);
trailGeo.setAttribute('position', trailPos);
const trail = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.35 }));
trail.frustumCulled = false; scene.add(trail);
// 수집 모드: 노려야 할 지점(상대 코트 바닥의 원)
const targetMesh = new THREE.Group();
{
  const m = new THREE.MeshBasicMaterial({ color: '#ff9f1c', transparent: true, opacity: 0.9, side: THREE.DoubleSide });
  const r1 = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.6, 40), m); r1.rotation.x = -Math.PI / 2; targetMesh.add(r1);
  const r2 = new THREE.Mesh(new THREE.CircleGeometry(0.12, 20), m); r2.rotation.x = -Math.PI / 2; targetMesh.add(r2);
  targetMesh.position.y = 0.02; targetMesh.visible = false; scene.add(targetMesh);
}
const promptEl = document.getElementById('prompt');
function renderPrompt() {
  if (!COLLECT || !promptEl) return;
  const on = prompt && prompt.shownAt && (sh.state === 'serveMe' || sh.state === 'toMe' || sh.state === 'landing');
  targetMesh.visible = !!on;
  promptEl.style.opacity = on ? 1 : 0;
  if (!on) return;
  targetMesh.position.x = prompt.target.x; targetMesh.position.z = prompt.target.z;
  targetMesh.scale.setScalar(1 + 0.08 * Math.sin(gameT * 6));
  const txt = labelOn ? `${collectMode}:${TECH[prompt.tech].name} · ${LABEL_SIDE[prompt.side]}` : 'target-only';
  if (promptEl.dataset.t !== txt) {
    promptEl.dataset.t = txt;
    promptEl.innerHTML = !labelOn ? `<b>원을 노리세요</b><div style="font-size:15px;font-weight:400;color:#e9ecef">기술은 자유 — 폰이 판정한 기술로 날아가요</div>` : `<b>${TECH[prompt.tech].name}</b> · <span style="color:${prompt.side === 'fore' ? '#7dd3ff' : '#ffd166'}">${LABEL_SIDE[prompt.side]}</span><div style="font-size:16px;font-weight:400;color:#e9ecef">${GUIDE[prompt.tech]}</div><div style="font-size:13px;font-weight:400;color:#c3cad5">주황 원을 노려서 치세요</div>`;
  }
}
// 타이밍 표시: 셔틀콕 깃털 16개를 닮은 고리. 깃털 고리가 조여 들어와 가운데 코르크 고리와 겹칠 때가 칠 때
function reticleTex(draw) { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); g.translate(128, 128); draw(g); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
const featherTex = reticleTex(g => {
  for (let i = 0; i < 16; i++) {   // 깃털: 바깥이 넓고 안쪽이 가는 쐐기, 끝은 살짝 둥글게
    g.save(); g.rotate(i * Math.PI / 8);
    g.beginPath(); g.moveTo(-3, -86); g.lineTo(-9, -118); g.quadraticCurveTo(0, -125, 9, -118); g.lineTo(3, -86); g.closePath();
    g.lineWidth = 4; g.strokeStyle = 'rgba(10,20,40,.35)'; g.stroke(); g.fillStyle = '#fff'; g.fill(); g.restore();
  }
  g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.arc(0, 0, 112, 0, Math.PI * 2); g.stroke();   // 깃털을 묶는 실
});
const corkTex = reticleTex(g => {
  g.lineWidth = 7; g.strokeStyle = '#fff'; g.beginPath(); g.arc(0, 0, 100, 0, Math.PI * 2); g.stroke();
  for (let i = 0; i < 4; i++) { g.save(); g.rotate(i * Math.PI / 2 + Math.PI / 4); g.fillStyle = '#fff'; g.fillRect(-3, -122, 6, 16); g.restore(); }   // 바깥 눈금 4개
});
const mkRet = tex => { const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, color: '#7dff9a' })); m.renderOrder = 10; m.visible = false; scene.add(m); return m; };
const ring = mkRet(featherTex), cork = mkRet(corkTex), ringMat = ring.material;
const RET_IN = 0.13;   // 코르크 고리(칠 때 깃털 고리가 맞춰질 크기)
const ringCol = new THREE.Color(), ringTmp = new THREE.Color();

const camPos = new THREE.Vector3(-2.6, 3.3, 0.55), camLook = new THREE.Vector3(9.5, 0.6, 0.3);
// 중계 카메라: 실제 경기 중계 화면에서 코트 선 위치로 맞춘 값 (베이스라인 뒤 약 26m, 높이 7.4m, 망원)
// 카메라 모드: 중계(전체) → 중계 확대(공을 따라 망원 줌) → 1인칭(내 눈높이) → 선수 뒤
const CAM_MODES = ['tv', 'zoom', 'fp', 'behind'];
const CAM_NAME = { tv: '중계 화면', zoom: '중계 확대', fp: '1인칭', behind: '선수 뒤' };
// 12-11 사용자: 1인칭이 더 재밌어서 기본을 1인칭으로. 예전에 저장된 선택(pbCam)은 무시하고 새 키(pbCam2)로 다시 시작 (관전 모드는 중계 화면)
let camMode = CAM_MODES.includes(LS.get('pbCam2')) ? LS.get('pbCam2') : (WATCH_URL ? 'tv' : 'fp');
// 2인 대전: 1인칭·선수 뒤는 한 사람 시점이라 안 맞음 → 중계 화면(또는 중계 확대)만. 1인 카메라(camMode)는 그대로 두었다가 2인을 끄면 돌아감
const CAM_2P = ['tv', 'zoom'];
let cam2p = CAM_2P.includes(LS.get('pbCam2p')) ? LS.get('pbCam2p') : 'tv';
// 온라인: 노트북마다 혼자 보는 화면이라 1인 카메라 그대로(1인칭 포함). 손님 화면은 장면을 코트 가운데로 180° 돌려 받아서(applySnaps)
//   자기 라임 선수가 앞쪽(남색 자리)에 옴 → 카메라·경기장은 그대로, 앞쪽 선수 모델만 라임(nearAth)
const camEff = () => ONL ? camMode : MP2 ? cam2p : camMode;
const nearAth = () => ONL === 'guest' ? aiAth : meAth, farAth = () => ONL === 'guest' ? meAth : aiAth;
const zoomLook = new THREE.Vector3(6.7, 0.9, 0);
function applyCamMode() {
  const cm = camEff();
  const na = nearAth(), fa = farAth();   // 앞쪽(카메라 쪽) 선수 — 손님이면 노랑
  na.setOpacity(cm === 'tv' || cm === 'zoom' ? 1 : 0.55); fa.setOpacity(1);
  for (const m of na.parts) m.visible = cm !== 'fp';   // 1인칭: 내 몸은 숨기고 라켓만
  for (const m of fa.parts) m.visible = true;
  const help = document.getElementById('camMode'); if (help) help.textContent = CAM_NAME[cm] + (LOC2() ? ' (2인은 중계만)' : '');
}
applyCamMode();
addEventListener('keydown', e => {
  if (e.target && e.target.closest && e.target.closest('input, textarea, select')) return;   // 메모 입력 중엔 단축키 안 씀
  if ((e.key === 'Enter' || e.key === ' ') && gsWait && !paused) { e.preventDefault(); if (ONL === 'guest') sendL({ t: 'rdy' }); else if (ONL === 'host') gsReadySwing('me'); else gsGo(); return; }
  if ((e.key === 'Enter' || e.key === ' ') && sh.state === 'over') { if (document.activeElement && document.activeElement.closest('#result .dif, #result .alt')) return; e.preventDefault(); if (ONL) onlRematchKey(); else if (gameT - overAt > 1 && resultShown()) (resMain || restartMatch)(); return; }   // 스토리 모드: 다음 상대·다시 도전, 사다리 화면에선 안 함   // 난이도 버튼에 포커스면 그 버튼만 누름
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && sh.state === 'over' && resultShown()) { const i = DIFF_ORDER.indexOf(diffKey) + (e.key === 'ArrowRight' ? 1 : -1); if (i >= 0 && i < DIFF_ORDER.length) setDiff(DIFF_ORDER[i]); return; }
  if (keyOf(e) === 'v' && !COLLECT && ONL) { notice('온라인 대전 중', '관전 모드는 방을 나간 뒤에 쓸 수 있어요'); return; }
  if (keyOf(e) === 'v' && !COLLECT) { setWatch(!WATCH); notice(WATCH ? '관전 모드' : '직접 치기', WATCH ? '두 선수 모두 자동' : '내가 남색 선수'); return; }
  if ((keyOf(e) === 'c' || keyOf(e) === 'C') && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) {
    setCam(LOC2() ? CAM_2P[(CAM_2P.indexOf(cam2p) + 1) % CAM_2P.length] : CAM_MODES[(CAM_MODES.indexOf(camMode) + 1) % CAM_MODES.length]);
  }
});
// 카메라 정하기 (C 키·메뉴는 다음 것으로, 라켓 설정은 고른 것으로). 2인 대전은 중계 화면 둘 중에서만
function setCam(v) {
  if (LOC2()) { if (!CAM_2P.includes(v)) return; cam2p = v; LS.set('pbCam2p', cam2p); applyCamMode(); notice(CAM_NAME[cam2p], '카메라 (2인 대전은 중계 화면만)'); return; }
  if (!CAM_MODES.includes(v)) return;
  camMode = v; LS.set('pbCam2', camMode); applyCamMode(); notice(CAM_NAME[camMode], '카메라');
}
const tmpV = new THREE.Vector3();

// ---------- 1인칭 카메라 ----------
// 12-11 사용자: 공이 갑자기 뒤로 가서 시야에서 사라지면 칠 수가 없음 → 칠 때까지 셔틀이 화면 안에 있게.
//   1) 눈 위치: 칠 자리(hitPt)·셔틀이 눈보다 뒤로 가려 하면 눈을 뒤로(최대 1.6m) 물려서 공이 늘 앞에 오게 ("뒷걸음 카메라")
//   2) 시선: 셔틀을 조금 앞서(예측) 바라보고 부드럽게 돌림. 대신 셔틀이 안전 틀(화면의 78%) 밖으로 나가려 하면 그만큼은 즉시 돌려 붙잡음
//   3) 고개를 너무 젖히지 않게 위아래 각도 제한, 랠리 사이에는 천천히 돌림(휙 도는 화면 방지)
const fpDir = new THREE.Vector3(1, 0, 0), fpPrev = new THREE.Vector3(1, 0, 0), fpEye = new THREE.Vector3(0, 1.62, 0), fpTmp = new THREE.Vector3(), fpS = new THREE.Vector3(), fpR = new THREE.Vector3(), fpU = new THREE.Vector3();
let fpBack = 0, fpLastSt = null, fpHitAt = -9;
const FP_UP = new THREE.Vector3(0, 1, 0);
function fpInFrame(dir, s, tx, ty) {   // 셔틀 방향 s가 시선 dir 기준으로 tan 범위 tx·ty 안에 있는지
  fpR.crossVectors(dir, FP_UP).normalize(); fpU.crossVectors(fpR, dir);
  const z = s.dot(dir); if (z <= 0.05) return false;
  return Math.abs(s.dot(fpR) / z) <= tx && Math.abs(s.dot(fpU) / z) <= ty;
}
function fpClampPitch(d) {   // 위로 80°, 아래로 75°까지만 (바로 위·아래를 보면 화면이 뒤집힘)
  const h = Math.hypot(d.x, d.z) || 1e-6, el = clamp(Math.atan2(d.y, h), -75 * Math.PI / 180, 80 * Math.PI / 180);
  const c = Math.cos(el) / h; d.set(d.x * c, Math.sin(el), d.z * c); return d;
}
function fpCam(dt) {
  const setFov = v => { if (Math.abs(camera.fov - v) > 0.01) { camera.fov = v; camera.updateProjectionMatrix(); } };
  const live = sh.state === 'toMe' || sh.state === 'landing' || sh.state === 'toAI';
  const incoming = sh.state === 'toMe' || sh.state === 'landing';
  // 1) 눈 위치: 기본은 내 선수 머리(약간 뒤). 공이 올 때 칠 자리·셔틀보다 최소 0.85m 뒤에 있게 물림
  const baseX = me.x - 0.25;
  let want = 0;
  if (incoming && sh.x < NET_X + 0.5) {
    let ref = sh.x - 0.7;   // 셔틀이 내 쪽으로 오면 셔틀보다 뒤
    if (me.hitPt && sh.idealT !== null && sh.idealT - gameT < 1.2) ref = Math.min(ref, me.hitPt.x - 0.85);
    want = clamp(baseX - ref, 0, 1.6);
  } else if (incoming && me.hitPt && sh.idealT !== null && sh.idealT - gameT < 1.2) want = clamp(baseX - (me.hitPt.x - 0.85), 0, 1.6);
  // 물러날 때는 빠르게(공을 놓치지 않게), 돌아올 때는 천천히(멀미 방지)
  fpBack += (want - fpBack) * (1 - Math.exp(-dt * (want > fpBack ? 9 : 2.5)));
  fpEye.set(baseX - fpBack, 1.62 + fpBack * 0.15, me.z);
  // 다이빙: 몸 중심(me.x)은 던진 자리로 한 번에 옮겨지므로(최대 2m) 눈은 실제 머리 위치를 따라감 — 화면이 순간이동하지 않고 같이 넘어짐
  if (me.dive && nearAth().joints) {
    const j = nearAth().joints(), hx = j.chest[0] + j.U[0] * 0.3, hy = j.chest[1] + j.U[1] * 0.3, hz = j.chest[2] + j.U[2] * 0.3;
    fpEye.set(hx - 0.1 - fpBack, Math.max(0.45, hy + 0.05) + fpBack * 0.15, hz);
  }
  camPos.lerp(fpEye, 1 - Math.exp(-dt * 12));
  // 2) 시선 목표
  const sY = Math.max(sh.y, 0.03);
  let rate = 9, safe = live ? 0.78 : 0;
  if (live) {
    const la = incoming ? 0.08 : 0.18;   // 조금 앞서 봄: 따라가며 생기는 지연을 없앰. 내가 친 공은 더 앞서 봐서 눈앞에서 휙 도는 것을 줄임
    fpTmp.set(sh.x + sh.vx * la, sY + sh.vy * la - 4.9 * la * la, sh.z + sh.vz * la);
    // 칠 때가 가까우면 시선을 칠 자리(hitPt)에 미리 고정: 셔틀이 그 자리로 들어오는 게 보이고, 눈앞에서 화면이 휙 돌지 않음
    if (incoming && me.hitPt && sh.idealT !== null) { const w = 0.75 * clamp(1 - (sh.idealT - gameT) / 0.45, 0, 1); if (w > 0) fpTmp.lerp(fpS.set(me.hitPt.x, me.hitPt.y, me.hitPt.z), w); }
    if (sh.state === 'toAI') { rate = 6; safe = 0.92; }
  } else if (sh.state === 'serveMe') {   // 내 서브: 대각선의 리시버 쪽을 보며, 손의 셔틀·라켓이 화면 아래에 보이게 시선을 낮춤
    const dx = ai.x - camPos.x, dz = ai.z - camPos.z, d = Math.hypot(dx, dz) || 1;
    fpTmp.set(camPos.x + dx / d * 4, 0.6, camPos.z + dz / d * 4); rate = 5;
  } else if (sh.state === 'dead' && sh.timer < 0.5) { fpTmp.set(11, 1.1, ai.z * 0.4); rate = 3; }   // 다음 랠리 준비: 상대 쪽으로 천천히
  else { fpTmp.set(sh.x, sY, sh.z); rate = sh.state === 'dead' ? 4 : 6; }
  fpTmp.sub(camPos); if (fpTmp.lengthSq() < 1e-4) fpTmp.copy(fpDir);
  fpTmp.normalize();
  if (fpTmp.x < -0.2 && live) fpTmp.x = -0.2;   // 셔틀이 거의 옆·뒤면 목을 뒤로 꺾지 않음(눈을 물려서 이런 일은 드묾)
  fpTmp.normalize();
  if (live && fpTmp.y > 0) {   // 높은 공: 셔틀을 화면 위쪽(가운데보다 위)에 두고 시선은 덜 들어 코트·상대가 화면 아래에 남게
    const h = Math.hypot(fpTmp.x, fpTmp.z) || 1e-6, el = Math.atan2(fpTmp.y, h), el2 = el - Math.min(el * 0.5, 0.33), c = Math.cos(el2) / h;
    fpTmp.set(fpTmp.x * c, Math.sin(el2), fpTmp.z * c);
  }
  fpClampPitch(fpTmp);
  fpDir.lerp(fpTmp, 1 - Math.exp(-dt * rate)).normalize();
  // 3) 안전 틀: 셔틀(지금 위치)이 화면 가장자리 밖으로 나가려 하면 필요한 만큼만 바로 돌림
  setFov(78);
  if (safe > 0 && sh.x > camPos.x - 0.3) {
    fpS.set(sh.x, sY, sh.z).sub(camPos).normalize();
    const ty = Math.tan(camera.fov * Math.PI / 360) * safe, tx = ty * camera.aspect;
    if (!fpInFrame(fpDir, fpS, tx, ty)) {
      const d0 = fpDir.clone(); let lo = 0, hi = 1;
      for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; fpTmp.copy(d0).lerp(fpS, m).normalize(); fpClampPitch(fpTmp); if (fpInFrame(fpTmp, fpS, tx, ty)) hi = m; else lo = m; }
      fpDir.copy(d0).lerp(fpS, hi).normalize(); fpClampPitch(fpDir);
    }
  }
  // 회전 속도 상한: 칠 공이 올 때·막 친 직후 720°/s, 그 밖엔 400°/s (셔틀이 순간 이동하거나 내 몸이 옮겨져도 화면이 한 프레임에 휙 돌지 않게)
  if (sh.state === 'toAI' && fpLastSt !== 'toAI') fpHitAt = gameT; fpLastSt = sh.state;   // 방금 친 공은 0.35초 동안 빠르게 따라감
  const maxA = (incoming || gameT - fpHitAt < 0.35 ? 720 : 400) * Math.PI / 180 * dt, ang = fpPrev.angleTo(fpDir);
  if (ang > maxA) { fpS.copy(fpDir); fpDir.copy(fpPrev).lerp(fpS, maxA / ang).normalize(); }
  fpPrev.copy(fpDir);
  camLook.copy(camPos).add(fpDir);
}

function render(dt, draw = true) {
  nearAth().update(dt, athleteInput(me, true));   // 손님: 앞쪽 = 노랑 모델
  farAth().update(dt, athleteInput(ai, false));
  arena.update(dt);

  shMesh.position.set(sh.x, Math.max(sh.y, 0.03), sh.z);
  if (sh.state === 'serveMe' || sh.state === 'serveAI') {
    // 서브 준비: 깃털 끝을 손가락으로 잡고, 코르크는 아래로 + 라켓 면 쪽으로 살짝 기울임. 라켓 면보다 조금 네트 쪽
    const f = sh.state === 'serveMe' ? 1 : -1;
    shMesh.position.set(sh.x + 0.07 * f, sh.y + 0.03, sh.z);
    // 서버의 왼손에 쥠(사용자 요청: 공중에 떠 있으면 이상함). 1인칭 내 서브는 손이 안 보여서 예전처럼 라켓 앞에
    const srvAth = f > 0 ? nearAth() : farAth();
    if (!(f > 0 && camEff() === 'fp') && srvAth.joints) {
      const hp = srvAth.shuttleHold && srvAth.shuttleHold(tmpV.set(0.45 * f, 1, 0));   // 엄지·검지로 깃털 끝 둘레를 집음(셔틀 축 = 아래 lookAt 의 반대)
      if (hp) shMesh.position.set(hp[0], hp[1], hp[2]);
      else {
        const j = srvAth.joints(), w = j.wrist[0], e = j.elbow[0];
        const ex = w[0] - e[0], ey = w[1] - e[1], ez = w[2] - e[2], el = Math.hypot(ex, ey, ez) || 1;
        shMesh.position.set(w[0] + ex / el * 0.07, w[1] + ey / el * 0.07 - 0.05, w[2] + ez / el * 0.07);   // 손바닥 끝에서 깃털을 집고 코르크는 아래로
      }
    }
    shMesh.lookAt(tmpV.set(shMesh.position.x - 0.45 * f, shMesh.position.y - 1, shMesh.position.z));
  } else if (sh.vx || sh.vy || sh.vz) shMesh.lookAt(tmpV.set(sh.x + sh.vx, sh.y + sh.vy, sh.z + sh.vz));
  else shMesh.lookAt(tmpV.set(sh.x, sh.y - 1, sh.z));   // 바닥에 멈춘 셔틀: 코르크가 아래
  shadow.position.set(sh.x, 0.01, sh.z); landRingTick(dt);
  const sc = clamp(1 - sh.y * 0.08, 0.5, 1); shadow.scale.set(sc, sc, 1);
  sh.trail.forEach((v, i) => trailPos.setXYZ(i, v.x, v.y, v.z));
  trailPos.needsUpdate = true; trailGeo.setDrawRange(0, sh.trail.length);
  trail.visible = sh.trail.length > 1;

  renderPrompt();
  ring.visible = cork.visible = false;
  if ((sh.state === 'toMe' || (LOC2() && sh.state === 'toAI')) && sh.idealT !== null) {   // 2인: 노랑이 칠 공에도 (온라인 손님은 장면이 돌려져 있어 자기 공도 'toMe')   // 2인: 노랑이 칠 공에도 타이밍 고리
    const left = sh.idealT - gameT, now = sh.frozen || left <= EW();
    // 앞 타점이 지난 뒤에도 칠 수 있는 공(sh.lateEnd: 12-15 rg부터 모든 공, 바닥 직전까지): 고리가 셔틀을 따라 남고 끝날수록 조금 옅어짐.
    //   색 = 지금 칠 수 있는 스윙: 초록 오버헤드, 주황 언더핸드(sh.ouT에서 RING_FADE초 동안 부드럽게 바뀜). 손님 화면은 방장이 보낸 lateEnd·ouT
    const lateEnd = sh.lateEnd ?? null, lateNow = lateEnd !== null && !sh.frozen && left < -LATE_SPLIT && gameT <= lateEnd;
    let r = null;
    if (sh.frozen) r = RET_IN * (1.45 + 0.08 * Math.sin(gameT * 8));
    else if (lateNow) r = RET_IN * 1.45;
    else if (left < 0.6 && left > -LW()) r = RET_IN * 1.45 + Math.max(0, left) * 0.75;
    if (r !== null) {
      for (const m of [ring, cork]) { m.visible = true; m.position.copy(shMesh.position); m.quaternion.copy(camera.quaternion); }
      ring.rotateZ(Math.max(0, left) * 2.2);   // 조여 들며 살짝 돌다가 칠 때 멈춤
      ring.scale.setScalar(r); cork.scale.setScalar(RET_IN);
      const u = sh.ouT == null || sh.frozen ? 0 : clamp((gameT - sh.ouT) / RING_FADE + 0.5, 0, 1), uu = u * u * (3 - 2 * u);
      ringCol.copy(RING_OVER).lerp(RING_UNDER, uu);
      if (lateNow) {   // 앞 타점이 지난 구간: 끝날수록 조금 옅게 (마지막 기회까지 보이게)
        const k = clamp((lateEnd - gameT) / Math.max(0.1, lateEnd - (sh.idealT + LATE_SPLIT)), 0, 1);
        ringMat.color.copy(ringCol); ringMat.opacity = 0.5 + 0.45 * k; cork.material.color.copy(ringCol); cork.material.opacity = 0.45 + 0.45 * k;
      } else {   // 다가올 때: 흰색이 섞인 옅은 색 → 칠 때(now) 진한 색
        ringMat.color.copy(now ? ringCol : ringTmp.copy(ringCol).lerp(RING_WHITE, 0.3)); ringMat.opacity = now ? 0.95 : 0.55 + 0.4 * (1 - Math.min(1, left / 0.6));
        cork.material.color.copy(ringCol); cork.material.opacity = now ? 0.95 : 0.6;
      }
    }
  }

  // 카메라: 내 캐릭터 뒤 위쪽에서 네트 너머를 봄 (부드럽게 따라감)
  const k = 1 - Math.exp(-dt * 4);
  const setFov = v => { if (Math.abs(camera.fov - v) > 0.01) { camera.fov = v; camera.updateProjectionMatrix(); } };
  const cm = camEff();
  if (cm === 'tv') {
    // 가로 화각을 고정해서 창 비율이 달라도 코트 폭이 다 보이게
    setFov(2 * Math.atan(0.183 / Math.min(camera.aspect, 1.786)) * 180 / Math.PI);
    camPos.set(-25.7, 7.4, 0); camLook.set(8.0, 0.77, 0);
  } else if (cm === 'zoom') {
    // 같은 중계 위치에서 망원으로 당겨 공·선수 쪽을 따라감 (작은 화면용)
    setFov(2 * Math.atan(0.112 / Math.min(camera.aspect, 1.786)) * 180 / Math.PI);
    const live = sh.state !== 'dead' || sh.timer > 0.5;   // 12-19: 점수가 난 뒤에도 잠깐은 떨어진 셔틀 쪽을 봄
    const fx = live ? sh.x * 0.6 + (me.x + ai.x) * 0.2 : (me.x + ai.x) / 2;
    const fz = live ? sh.z * 0.5 + (me.z + ai.z) * 0.25 : (me.z + ai.z) / 2;
    zoomLook.lerp(tmpV.set(clamp(fx, 2.6, 10.6), 0.9, clamp(fz * 0.7, -1.6, 1.6)), 1 - Math.exp(-dt * 2.2));
    camPos.set(-25.7, 7.4, zoomLook.z * 0.3); camLook.copy(zoomLook);
  } else if (cm === 'fp') {
    // 1인칭: 내 선수 눈높이에서 상대 코트를 보고, 셔틀이 날아오면 시선이 따라감 (fpCam 참고)
    fpCam(dt);
  } else {
    setFov(60);
    // 캐릭터를 화면 왼쪽 아래로 비켜서, 라켓 쪽(오른쪽) 타점과 상대 코트가 잘 보이게
    camPos.lerp(tmpV.set(me.x - 4.6, 3.3, me.z * 0.7 + 0.55), k);
    camLook.lerp(tmpV.set(me.x + 7.5, 0.6, me.z * 0.3 + 0.3), k);
  }
  if (cm === 'fp') { camera.position.copy(camPos); camera.lookAt(tmpV.copy(camPos).add(fpDir)); }
  else { camera.position.copy(camPos); camera.lookAt(camLook); }
  if (draw) renderer.render(scene, camera);
}

// ---------- 연결 (PeerJS / WebRTC DataChannel) ----------
const pairEl = document.getElementById('pair');
const pairStatus = document.getElementById('pairStatus');
const hud = document.getElementById('hud');
// 폰 자리(slot): 'me' = P1 남색, 'ai' = P2 라임. 1인 모드는 P1 자리만 쓰고, 2인 때 붙었던 두 번째 폰은 쉬는 자리(스윙 무시)로 남음
//   폰마다 자기 id(pid, 폰 localStorage)를 연결 metadata로 보냄 → 끊겼다 다시 붙어도 같은 자리
const newNet = () => ({ rtts: [], offset: null, bestRtt: Infinity, swingDelays: [], hz: null, ice: '-' });
const slots = { me: { conn: null, pid: null, lastPid: null, everLive: false, net: newNet(), lastRecv: 0 }, ai: { conn: null, pid: null, lastPid: null, everLive: false, net: newNet(), lastRecv: 0 } };
const SLOT_NAME = { me: 'P1 남색', ai: 'P2 라임' };
const slotOpen = side => !!(slots[side].conn && slots[side].conn.open);
// 무응답 감지 (12-12 사용자: P2 폰을 닫아도 1분 넘게 '라켓 2개 연결됨'): 폰은 0.5초마다 오는 ping에 답함(pong).
//   SILENT_S초 넘게 아무것도 안 오면 '응답 없음' 표시만(화면 잠금처럼 잠깐일 수 있음), DEAD_S초 넘으면 끊긴 것으로 보고 자리를 비움(같은 폰은 다시 오면 그 자리)
const SILENT_S = 3, DEAD_S = 12;
const slotQuiet = side => slotOpen(side) ? (performance.now() - slots[side].lastRecv) / 1000 : 0;
// 새 라켓 준비 기다림 (12-12 사용자: '바꾸기' 직후 경기가 바로 이어져 새 폰이 시작하기·보정 전에 점수를 잃음)
//   라켓이 바뀌면(다른 폰, 또는 다시 연 폰) 그 폰에서 시작하기·보정·첫 스윙이 올 때까지 경기를 멈춰 둠
const rkWait = { me: false, ai: false };
function setRkWait(side, on) {
  if (on && (COLLECT || RECORD || WATCH)) return;   // 수집·기록·관전 모드는 경기를 멈추지 않음
  if (rkWait[side] === on) return; rkWait[side] = on;
  if (on) nlog(`${SLOT_NAME[side]} 새 라켓 준비 기다림`); else slots[side].everLive = true;
  setTimeout(syncOverlayPause);
}
const bothOpen = () => slotOpen('me') && slotOpen('ai');
let conn = null;   // P1 연결 (slots.me.conn과 같음 — 1인 모드·수집 모드 코드용)
let net = slots.me.net;
let pairLost = null;   // 2인: 경기 중 연결이 끊긴 선수 → QR 창 제목

function randId() { return 'pb-' + Math.random().toString(36).slice(2, 8); }
{ // 스윙 데이터 기록 페이지 QR (작게)
  const q = qrcode(0, 'M'); q.addData(new URL('record.html', location.href).toString()); q.make();
  const el = document.getElementById('qrRec'); if (el) el.innerHTML = q.createSvgTag({ cellSize: 3, margin: 1, scalable: true });
}
let hostId = PRE.id;
const NET_ERR = ['network', 'server-error', 'socket-error', 'socket-closed'];
let netRetry = 0, netRetryT = 0;
let peer, everOpen = false, lastRecv = 0, overlayTimer = null, peerOpenId = null, idRetry = 0, lostWait = false;   // lostWait: 1인 라켓이 끊겨 다시 연결을 기다리는 6초(경기 멈춤)
// 끊김 원인 확인용: 최근 연결 이벤트 (HUD에 표시)
const netLog = [];
function nlog(t) { netLog.push(`${new Date().toTimeString().slice(0, 8)} ${t}`); if (netLog.length > 4) netLog.shift(); }

// 새 폰이 들어올 자리. 1인: 쉬던 두 번째 폰이면 그 자리, 아니면 늘 P1(이전처럼 새 연결이 옛 연결을 대신).
//   2인: 같은 폰(pid)이면 원래 자리 → QR로 고른 자리가 비었으면 그 자리 → 아무도 안 쓴 자리 → 끊긴 자리. 다 차 있으면 null
function pickSlot(pid, want) {
  if (!LOC2()) return pid && slots.ai.pid === pid && slots.me.pid !== pid ? 'ai' : 'me';   // 1인·온라인: 이 노트북의 라켓은 한 대
  for (const s of ['me', 'ai']) if (pid && slots[s].pid === pid) return s;
  const free = s => !slotOpen(s);
  if (want && free(want)) return want;
  for (const s of ['me', 'ai']) if (!slots[s].pid && free(s)) return s;
  for (const s of ['me', 'ai']) if (free(s)) return s;
  return null;
}
function slotMsg(side) {
  if (ONL) return { t: 'slot', p: side === 'me' ? (ONL === 'guest' ? 2 : 1) : 0, mp2: true, name: side === 'me' ? SLOT_NAME[MYSIDE()] : '쉬는 중' };   // 온라인: 이 노트북 라켓 = 내 선수
  return { t: 'slot', p: MP2 ? (side === 'me' ? 1 : 2) : side === 'me' ? 1 : 0, mp2: MP2, name: MP2 ? SLOT_NAME[side] : side === 'me' ? '' : '쉬는 중' }; }

function startPeer() {
  const pre = PRE.peer; PRE.peer = null;
  peer = pre && !pre.destroyed && pre._pbId === hostId ? pre : makePeer(hostId);   // 맨 위에서 먼저 연 연결(QR)을 넘겨받음
  const H = {}, on = (e, f) => { H[e] = f; };
  on('open', id => {
    everOpen = true; nlog('중계 서버 접속'); peerOpenId = id; netRetry = 0;
    SS.set('pbHostId', id);
    const url = new URL('phone.html', location.href); url.hash = id;
    const qr = qrcode(0, 'M'); qr.addData(url.toString()); qr.make();
    document.getElementById('qr').innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
    document.getElementById('pairUrl').textContent = url.toString();
    pairStatus.textContent = '라켓 연결 기다리는 중…';
    renderPairQR(); renderPair();
  });
  on('connection', c => {
    const md = c.metadata || {}, pid = typeof md.pid === 'string' ? md.pid.slice(0, 40) : null, want = md.p == 1 ? 'me' : md.p == 2 ? 'ai' : null;
    let side = pickSlot(pid, want);
    if (!side && LOC2()) {   // 2인: 자리가 다 찼지만 응답 없는 자리가 있으면 그 자리로 받음 (이전: 닫힌 폰 자리 때문에 '이미 2개 연결'로 거절)
      const q = ['me', 'ai'].filter(s => slotQuiet(s) > SILENT_S).sort((a, b) => (b === want) - (a === want) || slotQuiet(b) - slotQuiet(a));
      if (q.length) { side = q[0]; nlog(`${SLOT_NAME[side]} 응답 없는 자리에 새 폰을 받음`); }
    }
    if (!side) {   // 2인: 자리가 다 참
      nlog('자리 없음 — 새 폰 거절'); const full = () => { try { c.send({ t: 'full' }); } catch (e) {} setTimeout(() => { try { c.close(); } catch (e) {} }, 400); }; if (c.open) full(); else c.on('open', full); return;
    }
    // 1인·온라인: 라켓이 이미 연결돼 있는데 다른 폰이 같은 QR을 찍음 → 바로 뺏지 않고 경기장 화면에서 바꿀지 물음 (12-12 사용자)
    //   이전: 두 폰이 끊길 때마다 다시 붙으며 1초마다 서로 자리를 뺏었음
    //   지금 라켓이 응답 없으면(닫힌 폰 등) 묻지 않고 바로 받음
    if (!LOC2() && side === 'me' && slotOpen('me') && pid && slots.me.pid && slots.me.pid !== pid && slotQuiet('me') <= SILENT_S) { askSwap(c, pid); return; }
    attachRacket(c, side, pid);
  });
  // 중계 서버와의 연결만 끊긴 것: 게임 연결(폰↔노트북)은 그대로 살아 있음. 같은 ID로 다시 접속
  on('disconnected', () => { nlog('중계 서버 끊김(게임 연결은 유지)'); setTimeout(() => { try { if (!peer.destroyed && peer.disconnected) peer.reconnect(); } catch (e) {} }, 1000); });
  on('error', err => {
    console.warn('peer error', err.type, err); nlog('오류: ' + err.type);
    if (err.type === 'unavailable-id') {
      // 예전: 바로 새 ID로 바꾸면서 폰 연결까지 끊었음. 이미 쓰던 ID면 서버가 정리할 때까지 기다렸다 다시 시도
      if (everOpen) { setTimeout(() => { try { if (peer.disconnected && !peer.destroyed) peer.reconnect(); } catch (e) {} }, 3000); return; }
      // 새로 고침 직후: 서버가 옛 접속을 아직 못 지웠을 수 있음 → 같은 ID로 몇 번 더 (그래야 폰이 QR을 다시 찍지 않고 저절로 붙음)
      if (idRetry++ < 3) { nlog('같은 연결 ID로 다시 시도'); const p0 = peer; setTimeout(() => { if (peer !== p0) return; try { p0.destroy(); } catch (e) {} startPeer(); }, 1500); return; }
      hostId = randId(); peer.destroy(); startPeer();
    } else if (NET_ERR.includes(err.type)) {   // 연결 서버(시그널링)에 못 감: 쉬운 말로 알리고 2, 4, 8, 16, 30초 간격으로 저절로 다시 시도
      if (!conn) pairStatus.textContent = '연결 서버에 닿지 못했어요. 다시 시도하는 중… 계속 안 되면 인터넷을 확인하고 새로고침해 주세요';
      const p0 = peer, wait = Math.min(30000, 2000 * 2 ** netRetry++);
      clearTimeout(netRetryT); netRetryT = setTimeout(() => {
        if (peer !== p0 || p0.destroyed) return;
        if (everOpen && p0.disconnected) { try { p0.reconnect(); } catch (e) {} }   // 한 번 열렸던 ID: 같은 ID로 다시(폰 연결은 그대로)
        else if (!everOpen) { try { p0.destroy(); } catch (e) {} startPeer(); }
      }, wait);
    } else if (err.type === 'browser-incompatible') pairStatus.textContent = '이 브라우저는 라켓 연결(WebRTC)을 지원하지 않아요. 크롬이나 사파리 최신 버전으로 열어 주세요';
    else if (!conn) pairStatus.textContent = '연결 오류: ' + err.type;
  });
  if (uiReady) adoptPeer(peer, H); else PRE.adopt = [peer, H];   // 처음엔 화면(메뉴·보정 카드 등) 코드가 다 준비된 맨 끝에서 넘겨받음
}

// 라켓(폰) 연결을 자리에 붙임. 바꾸기로 넘어온 연결은 이미 열려 있어서 바로 붙임
function attachRacket(c, side, pid) {
  {
    const sl = slots[side];
    // 이전 연결은 닫기 전에 bye: 같은 폰(pid)이면 'dup'(같은 폰의 다른 탭, QA: 두 탭이 서로 다시 연결하며 자리를 뺏었음), 다른 폰이면 'swap'. 폰은 bye를 받으면 다시 연결하지 않음
    if (sl.conn && sl.conn !== c) { const old = sl.conn; nlog(`${SLOT_NAME[side]}: 새 연결이 와서 이전 연결 닫음`); sl.conn = null; sayBye(old, pid && sl.pid === pid ? 'dup' : 'swap'); }
    if (pid && sl.lastPid && sl.lastPid !== pid) setRkWait(side, true);   // 다른 폰으로 바뀜 → 그 폰이 준비될 때까지 멈춤 (새 폰은 'hello'로도 알려 줌)
    sl.again = !!pid && sl.lastPid === pid;   // 같은 폰이 다시 연결됨(노트북에서 끊은 뒤 등) → '새 라켓' 대신 '라켓 다시 연결됨'
    sl.conn = c; sl.pid = pid; sl.bye = false; if (side === 'me') conn = c;
    if (pid) sl.lastPid = pid;
    if (pid && slots[other(side)].pid === pid) slots[other(side)].pid = null;   // 같은 폰이 다른 자리에 남아 있으면 지움
    const onOpen = () => {
      if (sl.conn !== c) return;
      nlog(`${MP2 ? SLOT_NAME[side] : side === 'me' ? '폰' : '두 번째 폰(쉬는 중)'} 연결됨`); sl.lastRecv = performance.now(); if (side === 'me') { lastRecv = sl.lastRecv; clearTimeout(overlayTimer); if (lostWait) { lostWait = false; setTimeout(syncOverlayPause); } if (/끊겼어요/.test(pairStatus.textContent)) pairStatus.textContent = '라켓 연결 기다리는 중…'; }
      // 1인: 연결되면 QR 창 닫음. 2인: 두 라켓이 다 붙어야 닫음 (경기 중 끊겼다 다시 붙은 경우도)
      //   바꿀지 묻는 중이면 닫지 않음 (이전: 원래 라켓이 다시 붙으면 묻는 창까지 숨어 새 폰이 '묻는 중'에 갇힘)
      if (!LOC2() ? side === 'me' : bothOpen()) { if (!swapPend) pairEl.classList.add('hidden'); pairLost = null; }
      if (rkWait[side]) notice(sl.again ? '라켓이 다시 연결됐어요' : '새 라켓으로 바꿨어요', `${MP2 ? SLOT_NAME[side] + ' ' : ''}${sl.again ? '라켓' : '새 라켓'} 화면에서 시작하기를 누르면 경기가 이어져요`, 4);
      if (ONL && side === 'me') { onlPhone(); try { SS.set('pbRk', '1'); } catch (e) {} }   // 온라인: 상대 노트북에 내 라켓 상태 알림 (pbRk: 이 탭에서 라켓을 쓴 적 있음, 새로 고침 뒤 '다시 찍어 주세요' 안내용)
      sl.net = newNet(); if (side === 'me') net = sl.net;
      send(Object.assign({ t: 'config', game: 'badminton', raw: COLLECT && side === 'me', room: !window.PBHitSound || PBHitSound.roomOn }, lvConfig()), side);   // 수집 모드면 폰이 센서 원본을 실시간으로 보냄
      send(slotMsg(side), side);   // 폰 화면에 'P1 남색' / 'P2 라임' 표시
      if (side === 'me' && CAR()) send(carMsg(), side);   // 스토리 모드: 라켓 위쪽에 'vs 박만석 1/10'
      if (side === 'me' && story) story.resend();   // 대사 중이면 라켓에도 지금 줄
      if (overSent) send({ t: 'over', on: true }, side);   // 결과 화면 중에 연결된 라켓
      pzSent[side] = null; sendPaused();   // 다시 붙은 폰에 타임 상태(와 멈춘 이유) 알려 줌
      setTimeout(() => readIceType(side), 1500);
      renderPair();
    };
    if (c.open) onOpen(); else c.on('open', onOpen);
    const onD = d => { if (sl.conn !== c) return; sl.lastRecv = performance.now(); if (side === 'me') lastRecv = sl.lastRecv; onData(d, side); };   // 닫은 옛 연결에서 늦게 온 메시지는 무시
    c.on('data', onD);
    if (c._pbQ && !c._pbOn) { c._pbOn = true; for (const d of c._pbQ.splice(0)) if (!(d && d.t === 'pong')) onD(d); }   // 화면 준비 전에 온 메시지(hello·보정 등). 그때 pong은 왕복 시간이 길게 잡혀서 버림
    c.on('close', () => racketClosed(c, side));
    c.on('error', e => { nlog('연결 오류: ' + (e && e.type || e)); console.warn('conn error', e); });
  }
}
// 라켓 연결이 닫힘 (datachannel close, 또는 무응답으로 끊은 것으로 봄)
function racketClosed(c, side, dead = false) {
  const sl = slots[side];
  if (sl.conn !== c) return;
  sl.conn = null; if (side === 'me') conn = null; showCalib(null, side); if (rkWait[side]) { rkWait[side] = false; setTimeout(syncOverlayPause); } renderPair();
  nlog(`${MP2 ? SLOT_NAME[side] : '폰'} 연결 닫힘`);
  if (sl.bye) {   // 일부러 끊음(노트북·폰의 '라켓 연결 끊기', 바꾸기): 끊김 알림 없이 QR 창을 바로 띄움
    sl.bye = false; sl.pid = null; if (ONL && side === 'me') onlPhone();
    if (sh.state !== 'over' && !resultShown()) { pairKey = ''; renderPair(); pairEl.classList.remove('hidden'); }
    return;
  }
  if (ONL && side === 'me') {   // 온라인: 내 라켓이 끊김 → 바로 내 QR 창(멈춤, 상대 노트북도 같이 멈춤). 다시 붙으면 저절로 닫히고 계속
    onlPhone();
    if (sh.state !== 'over') { pairEl.classList.remove('hidden'); pairStatus.textContent = '라켓 연결이 끊겼어요. 라켓 화면을 켜거나 QR을 다시 찍어요'; }
    showToast('RACKET LOST', '#ff9a5a', '내 라켓 다시 연결하는 중…', 2.4, { who: MYSIDE(), loc: true });
    return;
  }
  if (LOC2()) {   // 2인: 상대가 혼자 계속 치지 않게 바로 멈추고, 누구 라켓이 끊겼는지 + QR
    if (sh.state !== 'over') { pairLost = side; renderPair(); pairEl.classList.remove('hidden'); }
    showToast('RACKET LOST', '#ff9a5a', `${SLOT_NAME[side]} 라켓 다시 연결하는 중…`, 2.4, { who: side });
    return;
  }
  if (side !== 'me') return;   // 1인: 쉬던 두 번째 폰
  const lostTxt = '라켓 연결이 끊겼어요. 라켓 화면을 켜거나 QR을 다시 찍으세요';
  clearTimeout(overlayTimer);
  if (dead) {   // 무응답으로 끊김(탭이 닫힘 등): 벌써 12초를 기다렸으니 바로 QR 창 (QA: 응답 없음 4초 + 끊김 12초 + 6초 = 약 19초 동안 경기가 안 멈췄음)
    lostWait = false;
    if (sh.state !== 'over' && !resultShown()) { pairKey = ''; renderPair(); pairEl.classList.remove('hidden'); pairStatus.textContent = lostTxt; }
    showToast('RACKET LOST', '#ff9a5a', '라켓 연결이 끊겼어요', 2.4);
    return;
  }
  // 라켓이 몇 초 안에 스스로 다시 연결되는 경우가 많아서, 바로 QR 화면을 띄우지 않고 6초 기다림. 그동안 경기는 멈춤(상대가 혼자 점수를 내지 않게)
  showToast('RACKET LOST', '#ff9a5a', '라켓 다시 연결하는 중…');
  lostWait = sh.state !== 'over'; setTimeout(syncOverlayPause);
  overlayTimer = setTimeout(() => { lostWait = false; if (!conn && !MP2) { pairEl.classList.remove('hidden'); pairStatus.textContent = lostTxt; } setTimeout(syncOverlayPause); }, 6000);
}
// 무응답 감지: DEAD_S초 넘게 아무것도 안 오면 끊긴 것으로 봄 → 자리를 비우고(같은 폰은 다시 오면 그 자리) 끊김 안내·QR 창
// 응답 없음(SILENT_S초) 단계부터 경기를 멈춤: 랠리 중 라켓이 조용해지면 상대가 혼자 점수를 냄. 다시 응답이 오면 저절로 이어짐
let quietKey = '';
const quietSides = () => COLLECT || RECORD || WATCH ? [] : (LOC2() ? ['me', 'ai'] : ['me']).filter(s => slotQuiet(s) > SILENT_S);
// 결과 화면이 뜨고 닫힐 때 이 노트북의 라켓(폰)에 알림 {t:'over', on} (폰이 나중에 쓸 수 있게. 폰은 모르는 t를 무시함). 온라인은 각 노트북이 자기 라켓에
let overSent = false;
setInterval(() => { const on = !!resultShown(); if (on !== overSent) { overSent = on; send({ t: 'over', on }); } }, 250);
setInterval(() => { const k = quietSides().join(); if (k !== quietKey) { quietKey = k; nlog(k ? '라켓 응답 없음 → 멈춤' : '라켓 응답 다시 옴'); syncOverlayPause(); updServeHint(); } }, 250);
setInterval(() => {
  for (const s of ['me', 'ai']) {
    if (!slotOpen(s) || slotQuiet(s) <= DEAD_S) continue;
    const c = slots[s].conn; nlog(`${SLOT_NAME[s]} ${DEAD_S}초 넘게 응답 없음 → 끊긴 것으로 봄`);
    racketClosed(c, s, true);   // 먼저 자리를 비움(아래 close가 동기로 close 이벤트를 부르면 6초 기다리는 길로 빠지지 않게)
    try { c.close(); } catch (e) {}
  }
}, 500);
// ---- 라켓 바꾸기·끊기 (12-12 사용자: 폰을 바꿀 수도 있으니) ----
//   bye: 폰에 '다시 붙지 마' 알림 (why: swap = 다른 라켓으로 바뀜, no = 바꾸기 거절, drop = 노트북에서 끊음). 보내고 잠깐 뒤 닫음
function sayBye(c, why) { if (!c) return; for (const d of [0, 120]) setTimeout(() => { try { c.open && c.send({ t: 'bye', why }); } catch (e) {} }, d); setTimeout(() => { try { c.close(); } catch (e) {} }, 450); }
let swapPend = null;   // { c, pid }: 바꿀지 묻는 중인 새 라켓
const pairSwapEl = document.getElementById('pairSwap'), pairDropEl = document.getElementById('pairDrop');
function askSwap(c, pid) {
  if (swapPend && swapPend.c !== c) sayBye(swapPend.c, 'no');
  swapPend = { c, pid }; nlog('새 라켓 들어옴 — 바꿀지 물음');
  const tell = () => { try { c.send({ t: 'pending' }); } catch (e) {} };
  if (c.open) tell(); else c.on('open', tell);
  c.on('close', () => { if (swapPend && swapPend.c === c) { swapPend = null; pairKey = ''; renderPair(); } });
  pairKey = ''; renderPair(); pairEl.classList.remove('hidden');
}
function answerSwap(yes) {
  if (!swapPend) return; const { c, pid } = swapPend; swapPend = null;
  if (!yes) {   // 그대로: 묻는 창과 함께 QR 창도 닫고 경기 계속 (원래 라켓이 붙어 있을 때)
    sayBye(c, 'no'); nlog('새 라켓 거절');
    if (slotOpen('me')) pairEl.classList.add('hidden');
  } else {   // 바꾸기: 새 폰이 준비될 때까지(시작하기·보정·첫 스윙) 경기는 멈춘 채로 (rkWait)
    const old = slots.me.conn; slots.me.conn = null; conn = null; sayBye(old, 'swap'); nlog('새 라켓으로 바꿈');
    setRkWait('me', true);
    attachRacket(c, 'me', pid);
    if (c.open) pairEl.classList.add('hidden');
  }
  pairKey = ''; renderPair();
}
function dropRacket(side) {
  const sl = slots[side]; if (!sl.conn) return;
  sl.bye = true; sayBye(sl.conn, 'drop'); nlog(`${MP2 ? SLOT_NAME[side] : '라켓'} 연결 끊음`);
}
if (pairSwapEl) pairSwapEl.addEventListener('click', e => { const b = e.target.closest('button[data-a]'); if (b) answerSwap(b.dataset.a === 'yes'); });
if (pairDropEl) pairDropEl.addEventListener('click', () => dropRacket('me'));
{ const p2 = document.getElementById('pair2'); if (p2) p2.addEventListener('click', e => { const b = e.target.closest('button.drop'); if (b) dropRacket(b.closest('.slot').classList.contains('ai') ? 'ai' : 'me'); }); }

// ---- QR 창: 1인은 QR 하나, 2인은 자리별 QR 두 개(P1 남색 · P2 노랑)와 연결 상태 ----
const pair2El = document.getElementById('pair2');
const PAIR_TXT = { ttl: (document.querySelector('#pair .ttl') || {}).textContent, sub: (document.querySelector('#pair .sub') || {}).textContent, foot: (document.querySelector('#pair .foot') || {}).innerHTML };
function renderPairQR() {
  if (!pair2El || !peerOpenId) return;
  for (const [side, n] of [['me', 1], ['ai', 2]]) {
    const url = new URL('phone.html', location.href); url.search = '?p=' + n; url.hash = peerOpenId;
    const q = qrcode(0, 'M'); q.addData(url.toString()); q.make();
    const el = pair2El.querySelector(`.slot.${side} .q`); if (el) el.innerHTML = q.createSvgTag({ cellSize: 5, margin: 2, scalable: true });
  }
}
let pairKey = '';
function renderPair() {
  if (!pairEl) return;
  const st = side => slotOpen(side) ? (slotQuiet(side) > SILENT_S ? 'quiet' : 'on') : slots[side].pid ? 'lost' : 'wait';
  const key = [MP2, ONL, st('me'), st('ai'), pairLost, !!peerOpenId, !!swapPend].join();
  if (key === pairKey) return; pairKey = key;
  if (pairSwapEl) pairSwapEl.classList.toggle('hidden', !swapPend);
  pairEl.classList.toggle('swap', !!swapPend);
  pairEl.classList.toggle('linked', !LOC2() && slotOpen('me'));
  if (pairDropEl) pairDropEl.classList.toggle('hidden', LOC2() || !slotOpen('me') || !!swapPend);
  if (pair2El) for (const sd of ['me', 'ai']) { const d = pair2El.querySelector(`.slot.${sd} .drop`); if (d) d.classList.toggle('hidden', !slotOpen(sd)); }
  pairEl.classList.toggle('mp2', LOC2());
  if (pair2El) pair2El.classList.toggle('hidden', !LOC2());
  const ttl = pairEl.querySelector('.ttl'), sub = pairEl.querySelector('.sub'), foot = pairEl.querySelector('.foot');
  if (swapPend) { if (ttl) ttl.textContent = '새 라켓이 들어왔어요'; if (sub) sub.textContent = '방금 다른 휴대폰이 QR을 찍었어요'; return; }   // 묻는 동안 제목은 하나만 (이전: '라켓 연결됨' + '새 라켓이 들어왔어요')
  if (ONL) { if (ttl) ttl.textContent = `QR을 찍어 내 라켓(${SLOT_NAME[MYSIDE()]})을 연결해요`; if (sub) sub.textContent = '이 화면에는 내 라켓 하나만 연결해요'; if (foot && PAIR_TXT.foot != null) foot.innerHTML = PAIR_TXT.foot; return; }
  if (!MP2) { const on = slotOpen('me'), qt = st('me') === 'quiet'; if (ttl) ttl.textContent = qt ? '라켓 응답 없음' : on ? '라켓 연결됨' : PAIR_TXT.ttl; if (sub) sub.textContent = qt ? '라켓 화면을 켜 주세요. 다른 휴대폰으로 QR을 찍으면 그 휴대폰이 라켓이 돼요' : on ? '라켓을 바꾸려면 다른 휴대폰으로 QR을 찍어요' : PAIR_TXT.sub; if (foot && PAIR_TXT.foot != null) foot.innerHTML = PAIR_TXT.foot; return; }
  if (foot) foot.innerHTML = '이 창이 떠 있는 동안 경기는 멈춰 있어요.';
  if (ttl) ttl.textContent = pairLost ? `${SLOT_NAME[pairLost]} 라켓 연결이 끊겼어요` : '각자 자기 QR을 찍어 라켓을 연결해요';
  if (sub) sub.textContent = pairLost ? '라켓 화면을 다시 켜면 저절로 다시 연결돼요. 안 되면 아래 자기 QR을 다시 찍으세요. 그동안 경기는 멈춰요.' : 'P1은 앞쪽 남색, P2는 먼 쪽 라임 선수예요. 둘 다 연결되면 창이 닫혀요.';
  for (const side of ['me', 'ai']) {
    const el = pair2El && pair2El.querySelector(`.slot.${side}`); if (!el) continue;
    const s = st(side); el.dataset.st = s; el.classList.toggle('lost', pairLost === side);
    el.querySelector('.st').textContent = s === 'on' ? '연결됨' : s === 'quiet' ? '응답 없음, 라켓 화면을 켜 주세요' : s === 'lost' ? '끊김, 다시 연결 기다리는 중' : peerOpenId ? '기다리는 중' : '연결 서버 접속 중…';
  }
}

startPeer();

async function readIceType(side = 'me') {
  try {
    const c = slots[side].conn, pc = c && c.peerConnection; if (!pc) return;
    const st = await pc.getStats();
    let pair = null;
    st.forEach(r => { if (r.type === 'candidate-pair' && r.state === 'succeeded' && (r.nominated || r.selected)) pair = r; });
    if (!pair) return;
    const loc = st.get(pair.localCandidateId), rem = st.get(pair.remoteCandidateId);
    slots[side].net.ice = `${loc ? loc.candidateType : '?'}↔${rem ? rem.candidateType : '?'}`;
  } catch (e) {}
}

// side를 주면 그 폰에만, 안 주면 연결된 폰 모두에
function send(o, side) {
  for (const s of side ? [side] : ['me', 'ai']) { const c = slots[s].conn; if (c && c.open) c.send(o); }
}
setInterval(() => send({ t: 'ping', a: Date.now() }), 500);
// 폰에 타임 상태 + 멈춘 이유 (12-12 사용자: 손님 폰에 'PAUSED 타임아웃, 눌러서 계속해요'가 떴지만 실은 방장 라켓을 기다리는 중이었음)
//   why가 있으면 폰은 '눌러서 계속' 대신 그 이유를 보여 줌. 이유가 바뀌면 다시 보냄
const pzSent = { me: null, ai: null };
function phoneWhy(side) {
  if (ONL === 'guest') {
    if (room.everLinked && !onlLinkOk()) return '방장 노트북 연결을 기다리는 중';
    const w = room.hostPz.on ? room.hostPz.w : [];
    return w.includes('q1') ? '방장 라켓 연결을 기다리는 중' : w.includes('c1') ? '방장이 라켓을 보정하는 중' : w.includes('m1') ? '방장이 메뉴를 열었어요' : w.includes('r1') ? '방장이 방 창을 보고 있어요' : '';
  }
  if (ONL === 'host') {
    const w = hostRemoteHold();
    return w.includes('b2') ? '친구가 방을 나갔어요' : w.some(c => c === 'l2' || c === 'w2') ? '친구 노트북 연결을 기다리는 중' : w.some(c => /^[qpnx]2$/.test(c)) ? '친구 라켓 연결을 기다리는 중' : w.includes('c2') ? '친구가 라켓을 보정하는 중' : w.includes('m2') ? '친구가 메뉴를 열었어요' : w.includes('r2') ? '친구가 방 창을 보고 있어요' : '';
  }
  if (LOC2()) { const o = other(side); if (!slotOpen(o) || rkWait[o]) return `${PNAME[o]} 라켓 연결을 기다리는 중`; if (calibBy[o]) return `${PNAME[o]} 라켓 보정 중`; }
  return '';
}
function sendPaused(force) {
  for (const s of ['me', 'ai']) {
    if (!slotOpen(s)) { pzSent[s] = null; continue; }
    const why = paused && !COLLECT ? phoneWhy(s) : '', k = paused + '|' + why;
    if (!force && pzSent[s] === k) continue;
    pzSent[s] = k; send(why ? { t: 'paused', on: paused, why } : { t: 'paused', on: paused }, s);
  }
}
setInterval(() => { if (paused) sendPaused(); }, 300);

// 폰에서 온 메시지 다듬기: 모양이 이상하면(깨진 메시지·다른 버전) 버림 (QA: 객체가 아니거나 보정 단계 목록이 없으면 오류가 났음)
const fin = v => typeof v === 'number' && Number.isFinite(v);
let watchCalTold = false;
function cleanCalib(m) {
  if (!m.on) return { t: 'calib', on: false, go: !!m.go, end: m.end === 'done' || m.end === 'skip' ? m.end : null };
  if (!Array.isArray(m.n) || !Array.isArray(m.steps) || !m.steps.length) return null;
  const N = fin(m.N) ? clamp(Math.round(m.N), 1, 20) : 0; if (!N) return null;
  const steps = m.steps.slice(0, 8).map(x => String(x).slice(0, 24)), n = steps.map((_, i) => fin(m.n[i]) ? clamp(Math.round(m.n[i]), 0, 99) : 0);
  return { t: 'calib', on: true, i: fin(m.i) ? clamp(Math.round(m.i), 0, steps.length - 1) : 0, N, steps, n, go: !!m.go };
}
function onData(m, side = 'me') {
  if (!m || typeof m !== 'object' || Array.isArray(m) || typeof m.t !== 'string') return;
  if (m.t === 'calib') { m = cleanCalib(m); if (!m) return; }
  if (m.t === 'pong' && !(fin(m.a) && fin(m.b))) return;
  if (m.t === 'swing') { if (!(LABEL_S[m.s] && LABEL_D[m.d])) return; for (const k of ['peak', 'vz', 'yaw', 'detect', 'lagMs', 'ts']) if (m[k] != null && !fin(m[k])) m[k] = null; }
  if (m.t === 'chat') { if (chat) chat.fromPhone(m, side); return; }   // 라켓에서 보낸 채팅 (온라인·AI 대전은 내 라켓만, 한 화면 2인은 두 라켓. 검사는 chat.js → netmsg.js)
  if (m.t === 'tut') { if (tut && side === 'me') tut.fromPhone(m); return; }   // 튜토리얼: 라켓의 건너뛰기, 다음으로 (검사는 netmsg.js cleanTutUp)   // 라켓 타임 화면의 설정 (검사는 rset.js → netmsg.js)
  if (m.t === 'lineSkip') { if (side === 'me' && story && NM.cleanLineSkip(m)) story.skip(); return; }   // 라켓의 대사 '건너뛰기'
  if (m.t === 'cfgSet') { if (rset) rset.fromPhone(m, side); return; }   // 라켓 타임 화면의 설정 (검사는 rset.js → netmsg.js)
  const now = Date.now(), nt = slots[side].net;
  if (m.t === 'bye') { slots[side].bye = true; nlog('폰에서 라켓 연결을 끊음'); return; }   // 폰의 '연결 끊기': 곧 닫힘 → 끊김 알림 없이 QR 창
  // 새 라켓 준비: 폰이 연결되자마자 'hello'(시작했는지), 시작하기를 누르면 'live'. 보정을 시작하거나 한 번 휘둘러도 준비된 것으로 봄
  if (m.t === 'hello') { if (m.live) setRkWait(side, false); else if (slots[side].everLive && sh.state !== 'over') setRkWait(side, true); return; }
  if (m.t === 'live' || (m.t === 'calib' && m.on) || m.t === 'swing') { if (rkWait[side]) setRkWait(side, false); else slots[side].everLive = true; }
  if (m.t === 'pong') {
    const rtt = now - m.a;
    nt.rtts.push(rtt); if (nt.rtts.length > 40) nt.rtts.shift();
    if (rtt <= nt.bestRtt || nt.offset === null || nt.rtts.length % 40 === 0) { nt.bestRtt = rtt; nt.offset = m.b - (m.a + rtt / 2); }
    if (fin(m.hz)) nt.hz = m.hz;
    if (COLLECT && side === 'me') rec.sync.push([now, rtt, Math.round(m.b - (m.a + rtt / 2))]);   // [노트북 ms, 왕복, 폰시계−노트북시계]
  } else if (m.t === 'calib') {   // 폰 정면 보정 중 → '라켓 보정 중' 카드 + 경기 멈춤
    slots[side].go = m.go;   // 라켓 화면에서 '시작하기'를 눌렀는지 (GAME START 안내 글)
    if (WATCH) { if (m.on && !watchCalTold) { watchCalTold = true; notice('관전 중이에요', '메뉴에서 관전 모드를 끄면 라켓으로 경기해요', 4); } }   // 관전 경기를 멈추지 않음(보정 창 안 띄움)
    else if (isHuman(side)) showCalib(m, side);
  } else if (m.t === 'pause') {   // 폰의 타임 버튼 (Esc와 같음: 메뉴 열고 멈춤 / 닫고 계속)
    if (isHuman(side)) pauseKey();
  } else if (m.t === 'raw') {
    if (COLLECT && side === 'me') { for (const r of m.m || []) rec.motion.push(r); for (const r of m.o || []) rec.orient.push(r); for (const r of m.oa || []) rec.orientAbs.push(r); }
  } else if (m.t === 'info') {
    if (COLLECT && side === 'me') { rec.phone = m; updateCollectPanel(); }
  } else if (m.t === 'voice') {
    if (side !== 'me') return;
    // 음성 피드백: 폰 시계 시각(at)을 노트북 시각으로도 적어 둠(스윙 기록과 맞추기용). 글은 확인용으로 화면에 잠깐
    const e = { ev: 'voice', kind: m.kind, text: m.text || null, conf: m.conf ?? null, err: m.err || null, phoneAt: m.at, lapAt: nt.offset !== null ? Math.round(m.at - nt.offset) : now, offset: nt.offset !== null ? Math.round(nt.offset) : null };
    if (COLLECT) { (rec.voice = rec.voice || []).push({ ...e, at: now }); updateCollectPanel(); } else glogPush(e);
    if (m.kind === 'text' && m.text) showToast(m.text, null, '', 2.4, { k: '들은 말' });
    else if (m.kind === 'recStart') showToast('음성 피드백 녹음 시작', null, '', 1.6, { k: '음성' });
    else if (m.kind === 'recStop') showToast('음성 피드백 녹음 끝', null, '폰에 녹음 파일이 저장돼요', 2, { k: '음성' });
  } else if (m.t === 'swing') {
    const h = LAT[m.h] !== undefined ? m.h : 'center';
    if (ONL && side !== 'me') return;   // 온라인: 이 노트북 라켓은 한 대
    let delay = null;
    if (nt.offset !== null && fin(m.ts)) { delay = now - (m.ts - nt.offset); nt.swingDelays.push(delay); if (nt.swingDelays.length > 20) nt.swingDelays.shift(); }
    // 되돌릴 시간: 시계 보정이 있으면 실제 측정값, 없으면 폰 대기 + 왕복/2 (폰마다 따로)
    const agoMs = delay !== null && delay > 0 && delay < 1500 ? delay : (fin(m.lagMs) ? m.lagMs : 0) + (nt.rtts.length ? med(nt.rtts) / 2 : 0);
    if (ONL === 'guest') {   // 손님: 판정은 방장 노트북. '내 화면이 그때 보여 주던 경기 시각'(vg)을 같이 보냄 → 방장이 그 시각으로 되돌려 판정
      guestSwing({ s: m.s, d: m.d, h, vg: gameT - agoMs / 1000, m });
      lastSwing = { s: m.s, d: m.d, h, peak: m.peak, vz: m.vz, yaw: m.yaw, detect: m.detect, delay, ago: Math.round(agoMs), result: '→ 방장', side };
      return;
    }
    const result = onSwing(m.s, m.d, h, agoMs / 1000, m, side);
    if (result === 'ignored' || result === 'arm' || result === 'restart' || result === 'ready') { send({ t: 'result', r: result }, side); return; }   // 결과 화면 스윙(arm·restart) → 폰 '휙'+진동, 무시한 스윙 → 폰 화면을 그 전 스윙으로 되돌림
    lastSwing = { s: m.s, d: m.d, h, peak: m.peak, vz: m.vz, yaw: m.yaw, detect: m.detect, delay, ago: Math.round(agoMs), result, side };
    send({ t: 'result', r: result, tech: result === 'hit' ? lastTech : null }, side);   // 폰이 기술별로 진동·소리 세기를 다르게 (휘두른 폰에만)
  }
}

// 키보드 테스트: ←/→ 누른 채로 ↑/↓
const held = new Set();
addEventListener('keyup', e => held.delete(e.key));
addEventListener('keydown', e => {
  if (e.target && e.target.closest && e.target.closest('input, textarea, select')) return;   // 메모 입력 중엔 단축키 안 씀
  held.add(e.key);
  if (e.key === '1') kbStrength = 'weak';
  if (e.key === '2') kbStrength = 'mid';
  if (e.key === '3') kbStrength = 'strong';
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    const d = e.key === 'ArrowUp' ? 'up' : 'down';
    const h = held.has('ArrowLeft') ? 'left' : held.has('ArrowRight') ? 'right' : 'center';
    if (ONL === 'guest') { guestSwing({ s: kbStrength, d, h, vg: gameT, kb: true, m: {} }); lastSwing = { s: kbStrength, d, h, peak: null, result: '→ 방장', kb: true }; e.preventDefault(); return; }   // 손님: 방장 노트북이 판정
    const result = onSwing(kbStrength, d, h, 0, { kb: true });
    lastSwing = { s: kbStrength, d, h, peak: null, result, kb: true };
  }
  // 2인 대전: P2(노랑)도 키보드로 칠 수 있게 W(언더핸드 ↑) · S(오버헤드 ↓) — 폰이 한 대뿐일 때 시험용
  if (LOC2() && (keyOf(e) === 'w' || keyOf(e) === 's')) {
    const d = keyOf(e) === 'w' ? 'up' : 'down';
    lastSwing = { s: kbStrength, d, h: 'center', peak: null, result: onSwing(kbStrength, d, 'center', 0, { kb: true }, 'ai'), kb: true, side: 'ai' };
  }
  if (e.key.startsWith('Arrow')) e.preventDefault();
  if (keyOf(e) === 'q' || keyOf(e) === 'Q') pairEl.classList.toggle('hidden');
  if (COLLECT && (keyOf(e) === 's' || keyOf(e) === 'S')) saveRecording();
  if (COLLECT && (keyOf(e) === 'f' || keyOf(e) === 'F')) {
    collectMode = CMODES[(CMODES.indexOf(collectMode) + 1) % CMODES.length]; LS.set('pbCMode', collectMode);
    freezeOn = collectMode === 'freeze'; labelOn = collectMode !== 'free'; sh.frozen = false;
    showToast({ live: '실전 지시 — 기술 지시 + 실제 게임 속도(멈춤 없음)', freeze: '멈춤 지시 — 기술·손 지시 + 칠 때 멈춤', free: '원만 노리기 — 기술은 자유' }[collectMode], '#e9ecef');
    updateCollectPanel();
  }
  if ((keyOf(e) === 'd' || keyOf(e) === 'D') && ONL === 'guest') guestOnly();
  else if (keyOf(e) === 'd' || keyOf(e) === 'D') setDiff(DIFF_ORDER[(DIFF_ORDER.indexOf(diffKey) + 1) % DIFF_ORDER.length]);
  if ((e.key === '[' || e.key === ']') && ONL === 'guest') guestOnly();
  else if (e.key === '[' || e.key === ']') {
    setSpeed(SPD + (e.key === ']' ? 0.1 : -0.1));
    notice(`공 속도 ×${SPD.toFixed(1)}`, SPD === 1 ? '실제 프로 경기 속도' : SPD < 1 ? '실제보다 느리게' : '실제보다 빠르게');
  }
  if ((keyOf(e) === 'r' || keyOf(e) === 'R') && ONL === 'guest') guestOnly();
  else if ((keyOf(e) === 'r' || keyOf(e) === 'R') && !resultShown() && resetArm()) resetScore();
  if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
  if (keyOf(e) === 'h' || keyOf(e) === 'H') toggleHud();
  if (keyOf(e) === 'e' || keyOf(e) === 'E') toggleRoom();
  if (keyOf(e) === 'o' || keyOf(e) === 'O') cycleSndAt();
  if (!COLLECT && (keyOf(e) === 'f' || keyOf(e) === 'F')) toggleFull();
  if (!COLLECT && (keyOf(e) === 'l' || keyOf(e) === 'L')) saveGameLog();
  if (COLLECT && (keyOf(e) === 't' || keyOf(e) === 'T')) pauseKey();   // 일반 게임은 Esc가 타임(메뉴)
  if (e.key === '?' || e.key === '/') toggleHelp();
  if (swapPend && !pairEl.classList.contains('hidden') && (e.key === 'Enter' || e.key === 'Escape')) { e.preventDefault(); answerSwap(e.key === 'Enter'); return; }   // 새 라켓: Enter 바꾸기 · Esc 그대로
  if (e.key === 'Escape' && !roomEl.classList.contains('hidden')) { roomEl.classList.add('hidden'); return; }   // 온라인 방 창 닫기
  if (e.key === 'Escape' && !resultShown()) { if (!pairEl.classList.contains('hidden')) pairEl.classList.add('hidden'); else toggleHelp(); }   // Esc: QR 창이 떠 있으면 닫기, 아니면 메뉴(열면 멈춤, 닫으면 계속)
});

// 점수 초기화(R·메뉴 줄)는 한 번 더 눌러야: 첫 번째는 3초 동안 '한 번 더 누르면…' 안내, 다른 키·다른 곳을 누르면 취소 (실수로 경기가 날아가던 것)
let rArmT = 0;
const rRow = () => document.querySelector('#helpPanel [data-key="r"]');
function resetScore() { hideResult(); score.me = score.ai = 0; games.me = games.ai = 0; mstat = newStats(); sh.newGame = false; server = 'me'; sh.state = 'dead'; sh.timer = 0.3; updateScoreEl(); showToast('점수 초기화', null, '0 : 0부터 다시 해요', 1.8, { k: 'R' }); notice('0 : 0부터 다시 해요', '점수 초기화', 1.8); gameStart(); }   // 가운데 띠도 바꿈 (이전: '한 번 더 누르면 초기화'가 3초 동안 남음)
function resetCancel() {
  if (!rArmT) return; clearTimeout(rArmT); rArmT = 0;
  const b = rRow(); if (b) { b.classList.remove('arm'); const sp = b.querySelector('span.cf'); if (sp) sp.remove(); }
}
function resetArm() {   // true면 지금 초기화
  if (rArmT) { resetCancel(); return true; }
  rArmT = setTimeout(resetCancel, 3000);
  const b = rRow(); if (b) { b.classList.add('arm'); if (!b.querySelector('span.cf')) b.insertAdjacentHTML('beforeend', '<span class="cf">한 번 더 누르면 점수를 초기화해요</span>'); }
  notice('한 번 더 누르면 초기화', '점수 초기화', 3);
  return false;
}
addEventListener('keydown', e => { if (rArmT && keyOf(e) !== 'r' && keyOf(e) !== 'R') resetCancel(); }, true);
addEventListener('pointerdown', e => { if (rArmT && !(e.target.closest && e.target.closest('#helpPanel [data-key="r"]'))) resetCancel(); }, true);
function setDiff(k) {
  if (ONL === 'guest') { guestOnly(); return; }
  if (CAR()) { notice('상대마다 정해져 있어요', '스토리 모드 난이도'); return; }   // 스토리 모드: 난이도는 상대가 정함
  diffKey = k; LS.set('pbDiff', diffKey); updateScoreEl(); setResultDiff(diffKey);
  notice(DIFF[diffKey].name, '난이도');
}
document.querySelectorAll('#diffSeg button').forEach(b => b.addEventListener('click', () => setDiff(b.dataset.d)));
document.querySelectorAll('#helpPanel [data-vs]').forEach(b => b.addEventListener('click', () => { if (b.dataset.vs === 'car' && vsShown() === 'car') { carHid = null; toggleHelp(false); if (careerUi) careerUi.showLadder(); } else if (b.dataset.vs === 'car') { toggleHelp(false); setVs('car'); } else if (b.dataset.vs === 'on' && vsShown() === 'on') { toggleHelp(false); openRoom(); } else if (b.dataset.vs !== vsShown()) { if (b.dataset.vs !== '1p') toggleHelp(false); setVs(b.dataset.vs); } }));   // 2인·온라인: 메뉴를 닫고 QR·방 창을 엶 (이전: QR 창이 메뉴 위에 떠서 Esc 한 번에 QR만 닫히고 메뉴가 남음)
// 메뉴의 설정 줄: 누르면 그 단축키를 누른 것과 같음 (터치 기기에서도 카메라·관전 모드 등을 바꿀 수 있게)
updLogRow();
document.querySelectorAll('#helpPanel button[data-key]').forEach(b => b.addEventListener('click', () => {
  const k = b.dataset.key; dispatchEvent(new KeyboardEvent('keydown', { key: k, code: 'Key' + k.toUpperCase() }));
}));
// ---------- 화면 UI: 상태 정보(H), 메뉴(Esc) ----------
// 상태 정보(연결 기록·fps·버전 등)는 기본 숨김. 켜고 끈 상태는 기억함
function toggleHud(on = hud.classList.contains('hidden'), quiet = false) { hud.classList.toggle('hidden', !on); LS.set('pbHud', on ? 'on' : 'off'); if (!quiet) notice(`상태 정보 ${on ? '켜짐' : '꺼짐'}`, '연결, 화면 속도'); }   // 내용은 0.1초마다 updateHud()가 채움
toggleHud(LS.get('pbHud') === 'on', true);
// 체육관 울림(E): 타격음·발소리 잔향 켜고 끄기(js/hitsound.js), 폰도 config로 따라감
function roomRow() { const b = document.querySelector('#helpPanel [data-key="e"] span'); if (b && window.PBHitSound) b.textContent = PBHitSound.roomOn ? '켬' : '끔'; }
function toggleRoom() {
  if (!window.PBHitSound) return;
  PBHitSound.roomOn = !PBHitSound.roomOn; roomRow();
  send(Object.assign({ t: 'config', game: 'badminton', raw: COLLECT, room: PBHitSound.roomOn }, lvConfig()));
  notice(`체육관 울림 ${PBHitSound.roomOn ? '켜짐' : '꺼짐'}`, '타격음과 발소리 잔향');
}
roomRow(); sndAtRow();
// 소리·진동 크기 (12-12 사용자: 신발 소리·폰 진동을 싫어하는 사람도 있으니): 신발 소리·타격음 0 끔·1 작게·2 보통·3 크게, 폰 진동 0 끔·1 약하게·2 보통. 기억하고 폰에도 알림
const LV_VOL = [0, 0.5, 1, 1.5], LV_NAME = { shoe: ['끔', '작게', '보통', '크게'], hit: ['끔', '작게', '보통', '크게'], vib: ['끔', '약하게', '보통', '강하게'] };
const LV_TITLE = { shoe: '신발 소리', hit: '타격음', vib: '라켓 진동' }, LV_KEY = { shoe: 'pbVolShoe', hit: 'pbVolHit', vib: 'pbVib' };
const lv = {}; for (const k in LV_KEY) lv[k] = Math.min(LV_NAME[k].length - 1, +(LS.get(LV_KEY[k]) ?? 2));
function lvConfig() { return Object.assign({ hitVol: LV_VOL[lv.hit], vib: lv.vib }, sndConfig()); }   // 소리 나는 곳, 신발 소리 크기도 같이 (라켓에서만일 때 폰이 발소리를 냄)
function applyLv(k, l, say) {
  lv[k] = l; LS.set(LV_KEY[k], l);
  if (window.PBSqueak) PBSqueak.vol = LV_VOL[lv.shoe];
  if (window.PBHitSound) PBHitSound.vol = LV_VOL[lv.hit];
  document.querySelectorAll(`#helpPanel .lv[data-lv="${k}"] button`).forEach(b => b.classList.toggle('on', +b.dataset.l === l));
  if (say) { send(Object.assign({ t: 'config', game: 'badminton', raw: COLLECT, room: !window.PBHitSound || PBHitSound.roomOn }, lvConfig())); notice(LV_NAME[k][l], LV_TITLE[k]); }
}
for (const k in LV_KEY) applyLv(k, lv[k], false);
document.querySelectorAll('#helpPanel .lv').forEach(row => row.addEventListener('click', e => { const b = e.target.closest('button'); if (b) applyLv(row.dataset.lv, +b.dataset.l, true); }));
// 전체화면(F·메뉴): 켜 두면(기본) 첫 클릭·키 입력 때 자동으로 전체화면. 브라우저는 사용자 입력 없이는 전체화면을 허락하지 않음.
//   전체화면 중에도 Esc가 메뉴를 열도록 Esc를 잡아 둠(크롬 Keyboard Lock: Esc를 길게 누르면 빠져나감)
const isFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
function fullRow() { const b = document.querySelector('#helpPanel [data-key="f"] span'); if (b) b.textContent = LS.get('pbFull') === 'off' ? '끔' : '켬'; }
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
  set('v', WATCH ? '켬' : '끔');
  set('g', quality.mode === 'auto' ? `자동 (지금 ${QL[quality.level] ? QL[quality.level].name : '-'})` : Q_MODE_NAME[quality.mode]);
  set('h', hud.classList.contains('hidden') ? '끔' : '켬');
  set('q', vsMode === 'on' ? (ONL ? `방 ${room.code || '…'}` : '방 없음') : LOC2() ? `라켓 ${['me', 'ai'].filter(slotOpen).length} / 2 연결됨` : slotOpen('me') ? '라켓 연결됨' : '연결 안 됨');
}
setInterval(updMenuState, 300);
function toggleHelp(on = helpPanel && helpPanel.classList.contains('hidden')) {
  if (!helpPanel) return;
  if (on && swapPend && !pairEl.classList.contains('hidden')) return;   // 새 라켓으로 바꿀지 묻는 중이면 그 답이 먼저
  if (careerUi) { if (on) { const k = careerUi.ladderOn() ? 'l' : careerUi.nameOn() ? 'n' : null; if (k) carHid = k; careerUi.hideAll(); } else if (carHid) { const k = carHid; carHid = null; if (car.on && vsMode === '1p') { if (k === 'n') careerUi.enter(); else careerUi.showLadder(); } } }   // 스토리 모드 창은 메뉴 동안 감췄다가 닫으면 다시 (대사 창은 메뉴 밑에 그대로)
  if (!on && !helpPanel.classList.contains('hidden')) setTimeout(rkNudge);   // 메뉴 닫고 계속하기: 라켓이 없으면 QR 창
  if (on) { pairEl.classList.add('hidden'); roomEl.classList.add('hidden'); }   // 메뉴와 QR·방 창은 하나만 (이전: QR 창 위에서 메뉴 버튼을 누르면 QR만 닫히거나 메뉴가 QR 밑에 열림)
  helpPanel.classList.toggle('hidden', !on); if (helpBtn) { helpBtn.classList.toggle('on', !!on); const t = helpBtn.querySelector('span'); if (t) t.textContent = on ? (COLLECT ? '메뉴 닫기' : '닫고 계속하기') : '메뉴'; }
}
if (helpBtn) helpBtn.addEventListener('click', () => toggleHelp());
addEventListener('pointerdown', e => { if (helpPanel && !e.target.closest('#helpPanel, #helpBtn')) toggleHelp(false); });
// 메뉴·QR 창이 열려 있으면 경기를 멈춤 (이전: Esc로 메뉴를 열어도 뒤에서 랠리가 계속돼 점수를 잃음). 닫으면 바로 계속.
//   멈춤 자막(타임아웃)은 메뉴를 가리지 않게 숨김(.ov). 탭을 벗어나면(다른 탭·창 최소화) 타임을 걸어 둠
let ovPause = false;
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
    const two = MP2 && !ONL && sides.length > 1, named = !!ONL || MP2;
    const nm = s => (ONL ? SLOT_NAME[MYSIDE()] : MP2 ? SLOT_NAME[s] : '');
    const t = calibEl.querySelector('.ttl');
    if (t) t.textContent = allDone ? '보정 끝! 이제 경기해요' : (named && !two ? nm(busy[0]) + ' ' : '') + '라켓 화면을 보고 따라 해요';
    calibEl.classList.toggle('p2', ONL ? ONL === 'guest' : MP2 && !two && sides[0] === 'ai');
    const rows = document.getElementById('calibRows');
    if (rows) rows.innerHTML = sides.map(s => {
      const c = calibBy[s], who = two ? `<b class="nm ${s}">${nm(s)}</b>` : '';
      if (!c) return two ? `<div class="row ${s} ok">${who}<div class="step">보정 끝 ✓</div></div>` : '';   // 1인은 제목이 '보정 끝!'
      const n = c.n[c.i] || 0;
      const prog = c.n.map((k, si) => (si ? '<i class="gap"></i>' : '') + Array.from({ length: c.N }, (_, j) => `<i class="${j < k ? 'on' : ''}"></i>`).join('')).join('');
      return `<div class="row ${s}">${who}<div class="step">${escH(c.steps[c.i] || '')} ${Math.min(n, c.N)} / ${c.N}</div><div class="prog">${prog}</div></div>`;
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
  const loc = localHold();   // 이 노트북에서 열린 창: m 메뉴 · q QR · c 보정 · r 온라인 방 창
  if (ONL === 'guest') { guestHold(loc); return; }   // 손님: 경기는 방장 노트북이 멈춤 → 이유만 보냄
  const open = loc.length > 0 || (ONL === 'host' && hostRemoteHold().length > 0);   // 방장: 손님 쪽 이유(창·끊김)도 멈춤
  if (ONL === 'host') hostPzSend();
  if (open && sh.state !== 'over') { if (!paused) togglePause(true); ovPause = true; }
  else if (!open && ovPause) { ovPause = false; if (paused) togglePause(false); }
  timeEl.classList.toggle('ov', ovPause);
  // QR 창·라켓 보정·메뉴가 떠 있으면 GAME START를 띄우지 않음: 이미 떠 있으면 거두고, 창이 닫히면 처음부터 다시 띄움
  //   (메뉴: Esc·폰 타임 버튼으로 열면 GAME START 띠가 메뉴를 덮고 난이도 버튼 대신 띠가 눌렸음)
  if (open && (gsT > 0 || gsWait)) { emitUi('gshide'); if (gsKind === 'set') gsSet = gsSetShown; if (gsKind !== 'flash') gsPend = true; gsT = 0; gsWait = false; clearTimeout(gsEl._t); gsEl.classList.remove('on', 'wait', 'out', 'fl', 'gold', 'deu', 'gpt'); }
}
// 폰 타임 버튼(·수집 모드 T 키): 일반 게임엔 따로 '타임'이 없고 Esc와 같음 — 메뉴를 열면 멈추고, 닫으면 계속 (12-11 사용자)
//   수집 모드는 메뉴가 경기를 멈추지 않으니 예전처럼 타임 자막으로 멈춤. 결과 화면에선 무시
function pauseKey() {
  if (sh.state === 'over') return;
  if (COLLECT || RECORD) { togglePause(); return; }
  const open = (helpPanel && !helpPanel.classList.contains('hidden')) || !pairEl.classList.contains('hidden');
  if (ONL === 'guest') { if (open) { toggleHelp(false); pairEl.classList.add('hidden'); } else toggleHelp(true); return; }   // 손님: 메뉴만 열고 닫음(멈춤은 방장 노트북이)
  if (open || paused) { toggleHelp(false); pairEl.classList.add('hidden'); if (paused && !ovPause) togglePause(false); }
  else toggleHelp(true);
}
for (const el of [helpPanel, pairEl, calibEl, roomEl]) if (el) new MutationObserver(syncOverlayPause).observe(el, { attributes: true, attributeFilter: ['class'] });
// 바꿀지 묻는 중에 QR 창이 닫히면(닫기·바깥 누르기·Q) '그대로'로 처리 (이전: 창만 사라지고 새 폰은 '묻는 중'에 갇힘)
new MutationObserver(() => { if (swapPend && pairEl.classList.contains('hidden')) answerSwap(false); }).observe(pairEl, { attributes: true, attributeFilter: ['class'] });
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
let modalCur = null, modalRet = null, modalAuto = null, modalSwap = false;
const modalInert = new Set();
function syncModal() {
  const m = resultShown() ? null : MODALS.find(x => !x.el.classList.contains('hidden')) || null;
  const a = document.activeElement, lost = !a || a === document.body;
  if (m !== modalCur) {
    const prev = modalCur; modalCur = m;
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
    const sw = m.el === pairEl && !!swapPend;   // 새 라켓 묻는 창이 뜨면 '바꾸기'로, 끝나면 '닫기'로
    if (sw !== modalSwap || lost) { const f = m.first(); if (f && f !== a) { f.focus({ preventScroll: true }); modalAuto = f; } }
  }
  modalSwap = !!(m && m.el === pairEl && swapPend);
}
for (const el of [...MODALS.map(m => m.el), pairSwapEl]) if (el) new MutationObserver(syncModal).observe(el, { attributes: true, attributeFilter: ['class'] });
new MutationObserver(syncModal).observe(document.body, { childList: true });   // 결과 화면이 뜨고 사라질 때
setTimeout(syncModal);
document.addEventListener('keydown', e => {   // Tab 가두기
  if (e.key !== 'Tab' || !modalCur || resultShown()) return;
  const f = [...focusables(modalCur.el), ...(modalCur.dock ? focusables(dockEl) : [])]; if (!f.length) return;
  const i = f.indexOf(document.activeElement), n = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : (i < 0 || i === f.length - 1 ? 0 : i + 1);
  e.preventDefault(); f[n].focus();
}, true);
setTimeout(syncOverlayPause);
document.addEventListener('visibilitychange', () => { if (document.hidden && !paused && !COLLECT && !RECORD && sh.state !== 'over') toggleHelp(true); });   // 탭을 벗어나면 메뉴를 열어 멈춤
// 처음 하는 사람용 안내(화면 위 가운데): 내 서브 차례인데 아무도 알려 주지 않아 멈춰 있는 것처럼 보였음 → 칠 때까지 띄워 둠.
//   폰이 없으면 첫 공을 맞힐 때까지 받는 법도 알려 줌
const serveHintEl = document.createElement('div'); serveHintEl.id = 'serveHint'; document.body.append(serveHintEl);
let serveHintTxt = '', gotRecv = false;   // gotRecv: 서브 말고 날아온 공을 한 번이라도 맞혔는지
function updServeHint() {
  let t = '';
  // 메뉴가 열린 동안 '일시정지' 자막은 없앰(12-11 사용자): 경기장 화면이 어두워지는 것으로 멈춤을 보여 줌
  const rk = ['me', 'ai'].find(s => rkWait[s] && slotOpen(s)), rkAgain = rk && slots[rk].again;
  const qs = quietSides();
  if (pairEl.classList.contains('hidden') && rkMiss() && rkCtx()) t = `<b>${LOC2() ? `라켓 ${['me', 'ai'].filter(slotOpen).length} / 2 연결됨` : '라켓 연결 안 됨'}</b> 경기장을 누르면 QR이 나와요`;   // 라켓 없이 QR 창을 닫음: 경기는 멈춘 채
  else if (pairEl.classList.contains('hidden') && sh.state !== 'over' && (qs.length || (lostWait && !conn))) t = qs.length ? `<b${LOC2() ? ` class="${qs[0]}"` : ''}>${LOC2() ? PNAME[qs[0]] + ' ' : ''}라켓 응답 없음</b> 라켓 화면을 켜면 경기가 이어져요` : '<b>라켓 다시 연결하는 중</b> 잠시 기다려 주세요';   // 왜 멈췄는지
  else if (rk && pairEl.classList.contains('hidden') && sh.state !== 'over') t = `<b${MP2 ? ` class="${rk}"` : ''}>${rkAgain ? '라켓 다시 연결됨' : '새 라켓'}${MP2 ? ' ' + PNAME[rk] : ''}</b> 라켓 화면에서 시작하기를 누르면 경기가 이어져요`;   // 바꾼 라켓이 준비될 때까지 멈춤
  else if (ovPause || gsT > 0 || gsWait) t = '';   // GAME START 동안도 없앰 ('준비되면 휘두르세요'와 겹침)
  else if (ONL && !paused && sh.ready && (sh.state === 'serveMe' || sh.state === 'serveAI')) {   // 온라인: 내 서브면 안내, 친구 서브면 기다림 (손님 화면도 장면이 돌려져 있어 'serveMe' = 내 서브)
    const sd = sh.state === 'serveMe' ? MYSIDE() : other(MYSIDE());
    t = sd === MYSIDE() ? `<b class="${sd}">내 서브</b> ${slotOpen('me') ? '라켓을 휘둘러요' : '라켓을 연결해요'}` : `<b class="${sd}">친구 서브</b> 받을 준비를 해요`;
  }
  else if (MP2 && !paused && sh.ready && (sh.state === 'serveMe' || sh.state === 'serveAI')) {   // 2인: 누구 서브인지
    const sd = sh.state === 'serveMe' ? 'me' : 'ai';
    t = `<b class="${sd}">${PNAME[sd]} 서브</b> ${slotOpen(sd) ? '라켓을 휘둘러요' : '라켓을 연결해요'}`;
  }
  else if (!COLLECT && !WATCH && !paused && sh.state === 'serveMe' && sh.ready) t = conn ? '<b>내 서브</b> 라켓을 휘둘러요' : '<b>내 서브</b> 라켓을 연결해요';
  if (t !== serveHintTxt) { serveHintTxt = t; if (t) serveHintEl.innerHTML = t; serveHintEl.classList.toggle('on', !!t); }
}
const connEl = document.getElementById('conn');

const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN;
const med = a => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
function updateHud() {
  const r = net.rtts, lines = [];
  const silent = conn && conn.open ? (performance.now() - lastRecv) / 1000 : 0;
  if (ONL) lines.push(onlHudLine());
  lines.push(`연결${LOC2() ? ' P1' : ''}: ${conn && conn.open ? '폰 연결됨 (' + net.ice + ')' + (silent > 2 ? ` ⚠ ${silent.toFixed(0)}초째 응답 없음` : '') : '없음'}`);
  if (LOC2() || slotOpen('ai')) { const s2 = slots.ai, n2 = s2.net, q = slotOpen('ai') ? (performance.now() - s2.lastRecv) / 1000 : 0;
    lines.push(`연결 P2${LOC2() ? '' : '(쉬는 중)'}: ${slotOpen('ai') ? '폰 연결됨 (' + n2.ice + ')' + (q > 2 ? ` ⚠ ${q.toFixed(0)}초째 응답 없음` : '') + (n2.rtts.length ? ` · 왕복 ${med(n2.rtts)}ms` : '') : '없음'}`); }
  for (const l of netLog) lines.push('  ' + l);
  lines.push(`화면 ${fps}fps · 가장 느린 프레임 ${quality.worstShown}ms · 화질 ${QL[quality.level] ? QL[quality.level].name : '-'}(${Q_MODE_NAME[quality.mode]}, G 키) · 공 속도 ×${SPD.toFixed(1)}`);
  lines.push(`그래픽: ${quality.gpu}${quality.soft ? ' ⚠ 하드웨어 가속 꺼짐' : ''}`);
  if (r.length) {
    lines.push(`왕복(RTT): 최근 ${r[r.length - 1]}ms · 중앙 ${med(r)}ms · 최대 ${Math.max(...r)}ms`);
    lines.push(`편도 추정: ~${Math.round(med(r) / 2)}ms`);
  }
  if (net.swingDelays.length) {
    const d = net.swingDelays;
    lines.push(`센서→화면: 최근 ${Math.round(d[d.length - 1])}ms · 평균 ${Math.round(avg(d))}ms (n=${d.length})`);
  }
  if (net.hz) lines.push(`폰 센서 주기: ${net.hz}Hz`);
  if (lastSwing) {
    const L = lastSwing;
    lines.push(`마지막 스윙: ${LABEL_S[L.s]} / ${LABEL_D[L.d]} / ${LABEL_H[L.h]}${L.kb ? ' (키보드)' : ''}${L.result === 'hit' && lastTech ? ' → ' + TECH[lastTech].name : ''}`);
    if (L.peak != null) lines.push(`  세기값 ${L.peak.toFixed(1)} · 수직속도 ${(L.vz || 0).toFixed(2)}m/s · 좌우각 ${(L.yaw || 0).toFixed(0)}° · 폰 대기 ${L.detect}ms · 판정 되돌림 ${L.ago}ms`);
  }
  lines.push(`키보드 세기: ${LABEL_S[kbStrength]}`);
  // 항상 보이는 작은 연결 표시
  if (connEl) {
    // 연결 전(또는 응답 없음)에는 눈에 띄는 '폰 연결하기' 버튼, 연결되면 작은 초록 점. 관전 모드는 폰이 필요 없어 작게
    // 응답 없음: 모든 자리(2인은 P1·P2 둘 다)를 봄 (이전: P1만 봐서 P2 폰을 닫아도 '라켓 2개 연결됨')
    const qs = (LOC2() ? ['me', 'ai'] : ['me']).filter(s => slotQuiet(s) > SILENT_S), qn = qs.length ? Math.floor(Math.max(...qs.map(slotQuiet))) : 0;
    const qtxt = qs.length ? `${LOC2() ? (qs.length === 2 ? 'P1, P2 ' : PNAME[qs[0]] + ' ') : ''}라켓 응답 없음 ${qn}초` : '';
    let on = !!(conn && conn.open), txt = on ? qtxt || '라켓 연결됨' : WATCH ? '라켓 연결 안 됨' : '라켓 연결하기';
    if (vsMode === 'on') { on = onlLinkOk(); txt = ONL ? (on && qtxt ? `내 ${qtxt}` : `온라인 방 ${room.code || '…'}${on ? '' : ', 연결 기다림'}`) : '온라인 방 열기'; }
    else if (MP2) { const miss = ['me', 'ai'].filter(s => !slotOpen(s)); on = !miss.length; txt = on ? qtxt || '라켓 2개 연결됨' : miss.length === 2 ? '라켓 2개 연결하기' : `${PNAME[miss[0]]} 라켓 연결하기`; }
    connEl.classList.toggle('on', on && !qs.length);
    connEl.classList.toggle('need', !(on && !qs.length) && !WATCH);
    connEl.classList.toggle('hidden', WATCH && !on && vsMode !== 'on');   // 관전 모드: 라켓이 필요 없으니 '라켓 연결 안 됨' 칩을 숨김 (디자이너 #9)
    renderPair();
    if (connEl.lastChild.textContent !== txt) connEl.lastChild.textContent = txt;
  }
  if (!hud.classList.contains('hidden')) hud.textContent = lines.join('\n');
  updNetChip(); updGsHint();
}
setInterval(updateHud, 100);

// ---------- 수집 패널: 진행 상황, 저장 ----------
let savedCount = 0;
function updateCollectPanel() {
  if (!COLLECT) return;
  const el = document.getElementById('collectStats'); if (!el) return;
  const hits = rec.swings.filter(w => w.result === 'hit').length;
  const by = {};
  for (const w of rec.swings) if (w.prompt && !w.targetOnly) {
    const k = w.prompt.tech; by[k] = by[k] || { fore: 0, back: 0, ok: 0, n: 0 }; by[k][w.prompt.side]++;
    if (w.techOk != null) { by[k].n++; if (w.techOk) by[k].ok++; }
  }
  const rows = Object.keys(TECH).filter(k => k !== 'kill').map(k => { const b = by[k] || {}; return `${TECH[k].name.padEnd(5, '　')} 포 ${b.fore || 0}  백 ${b.back || 0}${b.n ? `   판정 ${b.ok}/${b.n}` : ''}`; });
  // 판정 정확도 (멈춤 모드 / 실제 속도 따로)
  const acc = [];
  for (const [label, fr] of [['멈춤', true], ['실전', false]]) {
    const a = rec.swings.filter(w => w.techOk != null && !!w.frozen === fr); if (!a.length) continue;
    const t = a.filter(w => w.techOk).length, sd = a.filter(w => w.sideOk != null), so = sd.filter(w => w.sideOk).length;
    acc.push(`${label}: 기술 ${t}/${a.length} (${Math.round(t / a.length * 100)}%) · 포/백 ${so}/${sd.length} (${sd.length ? Math.round(so / sd.length * 100) : 0}%)`);
  }
  const free = rec.swings.filter(w => w.targetOnly && w.predTech);
  if (free.length) {
    const c = {}; for (const w of free) c[w.predTech] = (c[w.predTech] || 0) + 1;
    acc.push(`실제 속도(목표만) ${free.length}번: ` + Object.entries(c).map(([k, n]) => `${TECH[k].name} ${n}`).join(' · '));
  }
  if (acc.length) rows.unshift('판정 정확도 — ' + acc.join(' | '));
  const mins = ((Date.now() - Date.parse(rec.startedAt)) / 60000).toFixed(1);
  { const mini = document.getElementById('collectMini'); if (mini) { const done = Object.keys(TECH).filter(k => k !== 'kill' && by[k] && by[k].fore + by[k].back >= 20).length; mini.textContent = `${CMODE_NAME[collectMode]} · 스윙 ${rec.swings.length} · 20번 채운 기술 ${done}/9`; } }
  el.textContent = `[${CMODE_NAME[collectMode]} (F → ${CMODE_NAME[CMODES[(CMODES.indexOf(collectMode) + 1) % CMODES.length]]}) · 공 속도 ×${SPD.toFixed(1)} · 기술마다 20번 이상이 목표]\n스윙 ${rec.swings.length}번 (맞힘 ${hits}) · ${mins}분 · 센서 ${rec.motion.length}줄${rec.phone ? '' : ' · 폰 정보 없음'}\n` + rows.join('\n');
}
if (COLLECT) {
  setInterval(updateCollectPanel, 1000);
  // 수집 패널 접기: 1인칭 라켓을 가리지 않게 (상태 기억)
  { const box = document.getElementById('collect'), fb = document.getElementById('collectFold');
    const setFold = on => { box.classList.toggle('mini', on); fb.textContent = on ? '펴기 ▴' : '접기 ▾'; LS.set('pbCollectMini', on ? '1' : '0'); };
    if (fb) { setFold(LS.get('pbCollectMini') === '1'); fb.addEventListener('click', () => { setFold(!box.classList.contains('mini')); fb.blur(); }); } }
  const hand = document.getElementById('hand'), note = document.getElementById('note');
  const focusSel = document.getElementById('focus');
  if (focusSel) { focusSel.value = focusKey; focusSel.addEventListener('change', () => { focusKey = focusSel.value; LS.set('pbFocus', focusKey); rec.focusLog.push([Date.now(), focusKey]); }); }
  hand.value = LS.get('pbHand') || 'right'; note.value = LS.get('pbNote') || '';
  hand.addEventListener('change', () => LS.set('pbHand', hand.value));
  note.addEventListener('input', () => LS.set('pbNote', note.value));
  document.getElementById('saveBtn').addEventListener('click', saveRecording);
  addEventListener('beforeunload', e => { if (rec.swings.length > savedCount) { e.preventDefault(); e.returnValue = ''; } });
}
function saveRecording() {
  rec.hand = document.getElementById('hand').value; rec.note = document.getElementById('note').value;
  rec.savedAt = new Date().toISOString(); rec.diffNote = 'collect';
  const d = new Date(), pad = n => String(n).padStart(2, '0');
  const name = `play-data-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`;
  const blob = new Blob([JSON.stringify(rec)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  savedCount = rec.swings.length;
  showToast(`저장: ${name}`, '#7dd3ff');
}

// ---------- 온라인 대전 (노트북 두 대, PeerJS) ----------
// 방장(host, P1 남색): 방 코드로 정해진 PeerJS ID를 열고 기다림. 시뮬레이션을 전부 돌리고 장면(셔틀·두 선수·상태)을 초당 30장 보냄.
// 손님(guest, P2 라임): 코드로 방장에 붙음. 자기 폰 스윙을 방장에게 넘기고(그때 화면이 보여 주던 경기 시각 vg와 함께), 받은 장면을 100ms 늦춰 이어 그림.
// 판정: 방장이 vg 시각으로 되돌려 판정 = 손님 폰→노트북 지연 + 노트북→방장 편도 + 화면 버퍼를 모두 보정 (손님이 '본 그대로' 맞힘)
const BUF = 0.1;   // 손님 화면 버퍼(초): 장면 두 장 사이를 이어 그림
const HOST_GONE_MS = 25000;   // 손님: 방장 노트북이 이만큼 안 보이면 '방장이 나갔을 수 있어요' 카드
const PZ_TXT = {   // 띠는 상대 노트북에만 뜸 → 상대는 늘 '친구' (12-12 사용자: P1·P2로는 누가 나인지 모름)
  m1: '친구가 메뉴를 열어 잠시 멈췄어요', m2: '친구가 메뉴를 열어 잠시 멈췄어요',
  q1: '친구 라켓 연결을 기다리는 중이에요', q2: '친구 라켓 연결을 기다리는 중이에요',
  c1: '친구가 라켓을 보정하는 중이에요', c2: '친구가 라켓을 보정하는 중이에요',
  r1: '친구가 온라인 방 창을 보고 있어요', r2: '친구가 온라인 방 창을 보고 있어요',
  w2: '친구가 방에 들어오기를 기다리는 중이에요',
  // 친구 라켓이 안 붙음 (12-12 사용자: 손님 노트북 탭이 새로 열리면 방장 화면엔 엉뚱한 이유만 보였음)
  p2: '친구 라켓 연결을 기다리는 중, 친구가 QR을 찍어야 해요', n2: '친구 라켓 연결을 기다리는 중, 연결이 안 되면 친구가 QR을 다시 찍어야 해요', x2: '친구 라켓 연결이 끊겼어요, 다시 연결을 기다리는 중', l2: '친구 노트북 연결이 끊겼어요, 다시 연결을 기다리는 중', b2: '친구가 방을 나갔어요', l1: '방장 노트북 연결이 끊겼어요, 다시 연결하는 중',
};
const PZ_CODES = Object.keys(PZ_TXT);
function localHold() {
  const w = [];
  if ((helpPanel && !helpPanel.classList.contains('hidden')) || (home && home.on())) w.push('m');   // 홈 화면도 메뉴처럼 멈춤 (온라인 상대에겐 '메뉴')
  if (!pairEl.classList.contains('hidden') || rkWait.me || rkWait.ai || lostWait || quietSides().length || (uiReady && rkMiss())) w.push('q');   // QR 창, 새 라켓이 준비되길 기다림, 라켓 응답 없음·다시 연결 기다림, 라켓 없음
  if (calibEl && !calibEl.classList.contains('hidden')) w.push('c');
  if (!roomEl.classList.contains('hidden')) w.push('r');
  if (careerUi && (careerUi.ladderOn() || careerUi.nameOn() || (story && story.on()))) w.push('k');   // 스토리 모드 사다리, 이름, 대사
  return w;
}
const onlLinkOk = () => !!ONL && room.linkOpen && !room.stale;
function hostRemoteHold() {   // 방장 쪽에서 본 손님 쪽 멈춤 이유
  if (ONL !== 'host') return [];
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
  ovPause = loc.length > 0; timeEl.classList.add('ov');
  const lost = !onlLinkOk() && room.everLinked;
  const on = room.hostPz.on || ovPause || lost;
  if (on !== paused) { togglePause(on); timeEl.style.display = 'none'; }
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
const extraLag = side => (ONL === 'host' && side === 'ai' ? remLag() : 0);
function remLag() {   // 손님 스윙이 늦게 도착하는 시간(초) 추정: 편도 + 화면 버퍼 + 폰 지연, 실제 스윙에서 잰 값이 더 크면 그것
  const base = (room.rttMed ?? 120) / 2000 + BUF + 0.04;
  return clamp(Math.max(base, room.lag.length ? med(room.lag) : 0), 0, 0.7);
}
function onlHit(side, tech) {   // 손님 노트북에 방장 타구음을 알림 (소리는 sndHit)
  if (ONL !== 'host') return;
  emitUi('hit', [side, tech]);
}
function emitScore() {
  if (ONL !== 'host' || !room.linkOpen) return;
  sendL({ t: 'sc', s: [score.me, score.ai], gm: [games.me, games.ai], sv: server, mg: mstat.games, r: mstat.rally, ng: sh.newGame || false, ov: sh.state === 'over', df: diffKey });
}
function sendL(o) { const c = room.link; if (c && c.open) { try { c.send(o); } catch (e) {} } }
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
function onlRematchKey() { if (ONL === 'guest') guestRematch(); else if (gameT - overAt > 1) rematchVote('me'); }
function guestRematch() { if (!resultShown()) return; room.rm.ai = true; room._rmk = ''; updRmHint(); sendL({ t: 'rm' }); }

// ---- 방 창 ----
const ROOM_GID_KEY = 'pbGid';
room.gid = SS.get(ROOM_GID_KEY) || ('g' + Math.random().toString(36).slice(2, 10)); SS.set(ROOM_GID_KEY, room.gid);
const inviteUrl = () => { const u = new URL('index.html', location.href); u.search = '?join=' + room.code; return u.toString(); };
function openRoom() { renderRoom(); roomEl.classList.remove('hidden'); if (!ONL) setTimeout(() => { const i = roomEl.querySelector('#roomIn'); if (i && !document.activeElement.closest('#room')) i.focus(); }, 50); }
let roomQrKey = '';
function renderRoom() {
  const q = sel => roomEl.querySelector(sel);
  roomEl.classList.toggle('picking', !ONL); roomEl.classList.toggle('guest', ONL === 'guest');
  const lk = onlLinkOk(), finding = ONL === 'guest' && !room.everLinked;   // 손님: 방장에 처음 붙기 전 = 방 찾는 중
  q('.ttl').textContent = !ONL ? '온라인 대전' : ONL === 'host' ? '방을 만들었어요' : finding ? '방 찾는 중…' : '방에 들어왔어요';
  q('.sub').textContent = !ONL ? '멀리 있는 친구와 화면 두 개로 1 대 1, 각자 자기 라켓으로 쳐요' : ONL === 'host' ? '친구에게 방 코드나 초대 링크를 보내 주세요. 나는 P1 남색이에요' : finding ? `방 코드 ${room.code}로 방장 노트북을 찾고 있어요. 들어가면 나는 P2 라임이에요` : '나는 P2 라임이에요. 방장이 경기를 진행해요';
  q('[data-r="leave"]').textContent = ONL ? '방 나가기' : '1인으로 돌아가기';   // 방에 들어가기 전엔 나갈 방이 없음
  q('.cd').textContent = room.code || '—';
  q('.lnk').textContent = ONL === 'host' && room.code ? inviteUrl() : '';
  q('[data-r="copy"]').classList.toggle('hidden', ONL !== 'host');
  const setSt = (k, st, v, nm) => { const e = q(`.st[data-k="${k}"]`); e.dataset.st = st; e.querySelector('.v').textContent = v; if (nm) e.querySelector('.n').textContent = nm; };
  // 줄 이름도 내 쪽 기준 (12-12 사용자: 손님 화면 첫 줄이 '친구 노트북'인데 값은 '방장 노트북 연결됨'). 방장 = P1 남색, 손님 = P2 라임
  const hostWait = ONL === 'host' && !lk && !room.everLinked && room.peerOpen;   // 방장: 친구가 들어오길 기다림 (점 애니메이션)
  q('.st[data-k="link"]').classList.toggle('dots', hostWait || (finding && !room.err));
  if (ONL === 'host') setSt('link', lk ? 'on' : room.everLinked ? 'lost' : 'wait', lk ? '연결됨 (P2 라임)' : room.left ? '친구가 나갔어요, 다른 친구를 기다리는 중' : room.everLinked ? '끊김, 다시 연결 기다리는 중' : room.peerOpen ? '친구를 기다리는 중' : '연결 서버 접속 중…', '친구 노트북');
  else setSt('link', lk ? 'on' : room.everLinked ? 'lost' : 'wait', lk ? '연결됨 (P1 남색)' : room.everLinked ? '끊김, 다시 연결하는 중' : '방 찾는 중', '방장 노트북');
  const mine = slotOpen('me'), remote = lk && room.remPhone;
  const p1 = ONL === 'guest' ? remote : mine, p2 = ONL === 'guest' ? mine : remote;
  setSt('p1', p1 ? 'on' : 'wait', p1 ? '연결됨' : ONL === 'host' ? '내 휴대폰으로 아래 QR을 찍어요' : '방장이 라켓을 연결하는 중', ONL === 'guest' ? '방장 라켓' : '내 라켓');
  setSt('p2', p2 ? 'on' : 'wait', p2 ? '연결됨' : ONL === 'guest' ? '내 휴대폰으로 아래 QR을 찍어요' : lk ? '친구가 라켓을 연결하는 중' : '친구가 들어오면 연결해요', ONL === 'guest' ? '내 라켓' : '친구 라켓');
  const rtt = room.rttMed; setSt('ping', !lk ? 'wait' : rtt > 300 ? 'lost' : 'on', !lk || rtt == null ? '-' : `${Math.round(rtt)}ms 왕복${rtt / 2 > 150 ? ', 늦어서 타이밍이 어긋날 수 있어요' : ''}`);
  // 내 라켓이 안 붙어 있으면 QR을 크게 + 다시 찍으라는 안내 (새로 연 탭·끊긴 라켓)
  const again = !mine && ONL && (slots.me.lastPid || SS.get('pbRk') === '1');
  // 내 라켓이 붙으면 다음 할 일(기다리기)만 한 줄로, '폰 카메라로 찍으세요'는 숨김 (12-12 사용자: 붙인 뒤 할 일을 몰랐음)
  const oth = ONL === 'guest' ? '방장' : '친구';
  q('.mt').textContent = mine ? (remote ? '내 라켓 연결됨, 곧 시작해요' : `내 라켓 연결됨, ${oth} 라켓을 기다리는 중이에요`) : again ? `내 라켓(${SLOT_NAME[MYSIDE()]})이 연결되지 않았어요. 이 QR을 다시 찍어 주세요` : `내 라켓 연결 (${SLOT_NAME[MYSIDE()]})`;
  q('.mine .mh').textContent = mine ? (remote ? '두 라켓이 모두 연결됐어요' : '이제 기다리면 돼요') : '이 화면 전용 QR이에요. 내 휴대폰 카메라로 찍어요';
  q('.mine').classList.toggle('need', !mine && !!ONL && !!room.everLinked);
  const qk = (ONL || '') + peerOpenId;
  if (ONL && peerOpenId && qk !== roomQrKey) {
    roomQrKey = qk;
    const url = new URL('phone.html', location.href); url.search = '?p=' + (ONL === 'guest' ? 2 : 1); url.hash = peerOpenId;
    const qr = qrcode(0, 'M'); qr.addData(url.toString()); qr.make(); q('.mine .q').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  }
  q('.mine').classList.toggle('done', mine);
  const msg = q('.msg'); msg.textContent = room.err || room.note || ''; msg.classList.toggle('err', !!room.err);
}
function maybeCloseRoom() { if (!roomEl.classList.contains('hidden') && onlLinkOk() && slotOpen('me') && room.remPhone) roomEl.classList.add('hidden'); }
roomEl.addEventListener('click', e => {
  const b = e.target.closest('[data-r]'); if (!b) { if (e.target === roomEl && ONL) roomEl.classList.add('hidden'); return; }
  unlockSnd();
  const r = b.dataset.r;
  if (r === 'make') startHost(null);
  else if (r === 'join') joinFromInput();
  else if (r === 'close') roomEl.classList.add('hidden');
  else if (r === 'leave') { if (ONL) { onlLeave(true); renderRoom(); } else setVs('1p'); }
  else if (r === 'copy') {
    const t = inviteUrl();
    // 눌렀다는 표시를 버튼 글자로 1.5초 (12-12 사용자: 알림이 방 창 뒤에 깔려 반응이 없어 보였음)
    const say = txt => { b.textContent = txt; b.classList.add('done'); clearTimeout(b._t); b._t = setTimeout(() => { b.textContent = '초대 링크 복사'; b.classList.remove('done'); }, 1500); };
    (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => { say('복사했어요'); notice('초대 링크를 복사했어요', '친구에게 보내 주세요'); }, () => { const sel = getSelection(), rg = document.createRange(); rg.selectNodeContents(roomEl.querySelector('.lnk')); sel.removeAllRanges(); sel.addRange(rg); say('링크를 골라 뒀어요'); notice('링크를 골라 두었어요', 'Ctrl+C로 복사하세요'); });
  }
});
roomEl.querySelector('#roomIn').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); joinFromInput(); } if (e.key === 'Escape') { e.preventDefault(); roomEl.classList.add('hidden'); } e.stopPropagation(); });   // Esc: 입력칸에서도 창 닫기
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
if (connEl) connEl.addEventListener('click', () => { if (vsMode === 'on' && !WATCH && !COLLECT) { pairEl.classList.add('hidden'); if (roomEl.classList.contains('hidden')) openRoom(); else roomEl.classList.add('hidden'); } });

// ---- 방 만들기 · 들어가기 · 나가기 ----
function saveOnl() { if (ONL) SS.set('pbOnl', JSON.stringify({ role: ONL, code: room.code })); else SS.remove('pbOnl'); }
function dropPeer(later = 0) {   // 지금 방 연결을 닫음 (later: 'bye'가 나갈 시간을 주고)
  clearTimeout(room.retryT); clearTimeout(room.joinTimer);
  const c = room.link, p = room.peer; room.link = null; room.linkOpen = false; room.peer = null; room.peerOpen = false;
  setTimeout(() => { if (c) { try { c.close(); } catch (e) {} } if (p) { try { p.destroy(); } catch (e) {} } }, later);
}
function resetRoomState() {
  Object.assign(room, { left: false, hostOv: false, everLinked: false, stale: false, rtts: [], rttMed: null, remPz: [], remPhone: false, remPhoneEver: false, remFresh: false, lostAt: 0, goneShown: false, hostPz: { on: false, w: [] }, err: '', note: '', rm: { me: false, ai: false }, lag: [], snaps: [], gT: null, lastN: -1, tries: 0, pzKey: '', lastRes: null, lastPh: null });
}
function startHost(code) {
  if (ONL) onlLeave(false);
  resetRoomState();
  ONL = 'host'; room.code = code || NM.makeCode(); saveOnl();
  applyVs(); newMatch(); renderRoom(); roomEl.classList.remove('hidden');
  openHostPeer(!!code);
}
function openHostPeer(resumed) {   // 방 코드 ID로 PeerJS를 엶 (실패하면 같은 코드로 다시, 코드가 겹치면 새 코드)
  dropPeer();
  const p = room.peer = new Peer(NM.roomPeerId(room.code), { debug: 1 });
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
      if (room.peerOpen) return;
      if (resumed && room.tries < 3) { room.tries++; room.note = `방 코드 ${room.code}를 다시 여는 중…`; renderRoom(); room.retryT = setTimeout(() => { if (ONL === 'host' && room.peer === p) openHostPeer(true); }, 2500); return; }
      const old = room.code; room.code = NM.makeCode(); saveOnl(); room.tries = 0;
      room.note = ''; room.err = `방 코드 ${old}는 이미 쓰이고 있어서 새 코드 ${room.code}로 바꿨어요`; renderRoom();
      openHostPeer(false); return;
    }
    if (['network', 'server-error', 'socket-error', 'socket-closed', 'browser-incompatible', 'ssl-unavailable'].includes(t)) {
      room.err = t === 'browser-incompatible' ? '이 브라우저는 온라인 대전(WebRTC)을 지원하지 않아요' : '연결 서버에 접속하지 못했어요. 인터넷이나 방화벽을 확인해 주세요 (다시 시도하는 중)';
      renderRoom();
      if (t !== 'browser-incompatible') room.retryT = setTimeout(() => { if (ONL === 'host' && room.peer === p && !room.peerOpen) openHostPeer(resumed); }, 4000);
    }
  });
}
function startGuest(code) {
  if (ONL) onlLeave(false);
  resetRoomState();
  ONL = 'guest'; room.code = code; saveOnl();
  if (vsMode !== 'on') vsMode = 'on';   // 저장은 메뉴에서 고를 때만(setVs). 초대 링크(?join)로 들어온 것은 이 페이지에서만
  applyVs(); newMatch(); hideResult(); gsEl.classList.remove('on', 'wait', 'out', 'fl', 'gold', 'deu', 'gpt'); gsT = 0; gsWait = false; gsPend = false; gsSet = null; gsFlash = null;
  room.note = `방 ${code} 찾는 중…`; renderRoom(); roomEl.classList.remove('hidden');
  dropPeer();
  const p = room.peer = new Peer({ debug: 1 });
  p.on('open', () => { if (room.peer !== p) return; room.peerOpen = true; connectHost(); });
  p.on('disconnected', () => { setTimeout(() => { try { if (room.peer === p && !p.destroyed && p.disconnected) p.reconnect(); } catch (e) {} }, 1500); });
  p.on('error', err => {
    if (room.peer !== p) return;
    const t = err && err.type; nlog('방 오류: ' + t);
    if (t === 'peer-unavailable') {
      if (room.everLinked) { room.note = '방장 노트북을 다시 찾는 중…'; renderRoom(); retryHost(3000); return; }
      room.note = ''; room.err = `${code} 방을 찾지 못했어요. 코드를 다시 확인하거나, 방을 만든 친구의 게임 화면이 켜져 있는지 확인해 주세요`;
      const e2 = room.err; onlLeave(false); room.err = e2; renderRoom(); return;
    }
    if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(t)) { room.err = '연결 서버에 접속하지 못했어요. 인터넷이나 방화벽을 확인해 주세요 (다시 시도하는 중)'; renderRoom(); retryHost(4000); }
    if (t === 'browser-incompatible') { room.err = '이 브라우저는 온라인 대전(WebRTC)을 지원하지 않아요'; renderRoom(); }
  });
}
function retryHost(ms) { clearTimeout(room.retryT); room.retryT = setTimeout(() => { if (ONL === 'guest' && room.peer && !room.linkOpen) { if (room.peerOpen && !room.peer.disconnected) connectHost(); else retryHost(ms); } }, ms); }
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
    try { c.close(); } catch (e) {}
    if (!room.everLinked) { room.err = `${room.code} 방은 있는데 연결이 안 돼요. 다시 시도하는 중… (회사나 학교 망, 방화벽이 막으면 안 될 수 있어요)`; renderRoom(); }
    retryHost(1000);
  }, 10000);
}
function onlLeave(say) {
  if (!ONL) return;
  sendL({ t: 'bye' });
  const was = ONL;
  dropPeer(150);   // 'bye'가 나간 뒤 닫음
  ONL = null; room.code = null; saveOnl(); resetRoomState(); setNetMsg([]);
  if (paused && was === 'guest') togglePause(false);
  applyVs(); newMatch(); syncOverlayPause();
  if (say) notice('방에서 나왔어요', '온라인 대전');
}
function linkOpened(c) {
  if (room.link !== c) return;
  clearTimeout(room.joinTimer);
  const first = !room.everLinked;
  room.linkOpen = true; room.everLinked = true; room.stale = false; room.lastRecv = performance.now(); room.err = ''; room.pzKey = ''; room.lastPh = null;
  nlog(first ? '친구 노트북 연결됨' : '친구 노트북 다시 연결됨');
  if (ONL === 'host') {
    room.note = '';
    if (first || room.left) { room.left = false; newMatch(); }   // 나간 친구 대신 새 친구: 0:0부터
    sendL({ t: 'hi', v: 1, code: room.code, df: diffKey });
    emitScore();
    // 다시 붙은 손님 화면: 지금 떠 있는 카드·결과를 다시 보냄
    if (resultShown() && room.lastRes) { emitUi('res', room.lastRes); sendL({ t: 'rm', me: room.rm.me, ai: room.rm.ai }); }
    else if (gsT > 0 || gsWait) { if (gsKind === 'set' && gsSetShown) emitUi('set', gsSetShown); else if (gsKind === 'flash') {} else { emitUi('gs', { a: gsAuto }); emitUi('rdy', { me: !!gsReady.me, ai: !!gsReady.ai }); if (gsWait) emitUi('wait'); } }
    showToast('친구 연결됨', null, '친구는 P2 라임', 1.8, { k: '온라인', who: 'ai', loc: true });
  } else {
    room.note = ''; room.snaps = []; room.gT = null;
    showToast('방장과 연결됨', null, '나는 P2 라임', 1.8, { k: '온라인', who: 'ai' });
  }
  onlPhone(); syncOverlayPause(); renderRoom();
}
function linkClosed(c) {
  if (room.link !== c) return;
  room.linkOpen = false; nlog('친구 노트북 연결 끊김');
  if (ONL === 'guest' && room.everLinked) { retryHost(2000); }
  syncOverlayPause(); renderRoom();
}
function onlPhone() {
  const on = slotOpen('me');
  if (room.linkOpen && on !== room.lastPh) { room.lastPh = on; sendL({ t: 'ph', on, fresh: !slots.me.lastPid }); }   // fresh: 이 탭에서 아직 라켓이 한 번도 안 붙음(새로 연 탭)
  renderRoom(); maybeCloseRoom();
}
function onlHudLine() {
  return `온라인 ${ONL === 'host' ? '방장(P1)' : '손님(P2)'} · 방 ${room.code} · ${onlLinkOk() ? '연결됨' : '끊김'} · 왕복 ${room.rttMed == null ? '-' : Math.round(room.rttMed) + 'ms'}${ONL === 'host' ? ` · 손님 스윙 되돌림 ${Math.round(remLag() * 1000)}ms` : ` · 화면 버퍼 ${BUF * 1000}ms`}`;
}

// ---- 받은 메시지 ----
function onLink(c, d) {
  if (room.link !== c || !d || typeof d !== 'object' || Array.isArray(d) || typeof d.t !== 'string') return;
  room.lastRecv = performance.now();
  if (room.stale) { room.stale = false; syncOverlayPause(); renderRoom(); }
  if (ONL === 'host') hostRecv(d); else if (ONL === 'guest') guestRecv(d);
}
function hostRecv(d) {
  switch (d.t) {
    case 'po': { const rtt = performance.now() - NM.num(d.a, 0, 1e12, 0); if (rtt >= 0 && rtt < 10000) { room.rtts.push(rtt); if (room.rtts.length > 20) room.rtts.shift(); room.rttMed = med(room.rtts); } break; }
    case 'sw': {
      const w = NM.cleanSwing(d);
      let ago = w.vg === null ? remLag() : gameT - w.vg;   // 손님 화면이 그 스윙 때 보여 주던 시각으로 되돌림
      ago = clamp(ago, 0, 0.8);
      if (w.vg !== null && sh.state !== 'over' && !paused) { room.lag.push(ago); if (room.lag.length > 15) room.lag.shift(); }
      const meta = w.kb ? { ...w.m, kb: true } : w.m;
      const result = onSwing(w.s, w.d, w.h, ago, meta, 'ai');
      lastSwing = { s: w.s, d: w.d, h: w.h, peak: typeof meta.peak === 'number' ? meta.peak : null, vz: meta.vz, yaw: meta.yaw, detect: meta.detect, ago: Math.round(ago * 1000), result, side: 'ai', kb: w.kb };
      sendL({ t: 'res', r: result, tech: result === 'hit' ? lastTech : null });
      break;
    }
    case 'rdy': if (gsWait && !paused) gsReadySwing('ai'); break;
    case 'pz': room.remPz = Array.isArray(d.w) ? d.w.filter(c => ['m', 'q', 'c', 'r'].includes(c)).slice(0, 4) : []; syncOverlayPause(); break;
    case 'ph': room.remPhone = NM.bool(d.on); room.remFresh = NM.bool(d.fresh); if (room.remPhone) room.remPhoneEver = true; renderRoom(); maybeCloseRoom(); syncOverlayPause(); break;
    case 'rm': rematchVote('ai'); break;
    case 'chat': if (chat) chat.fromPeer(d); break;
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
    case 'hi': { const df = NM.oneOf(d.df, DIFF_ORDER, null); if (df) diffKey = df; updateScoreEl(); break; }
    case 's': { const sn = viewSnap(NM.cleanSnap(d)); sn.rt = performance.now(); const S = room.snaps; if (S.length && sn.g < S[S.length - 1].g - 0.5) S.length = 0; if (!S.length || sn.g >= S[S.length - 1].g) S.push(sn); if (S.length > 90) S.splice(0, S.length - 90); break; }
    case 'sc': {
      const c = NM.cleanScore(d, DIFF_ORDER);
      score.me = c.s[0]; score.ai = c.s[1]; games.me = c.gm[0]; games.ai = c.gm[1]; server = c.sv; mstat.games = c.mg; mstat.rally = c.r; sh.newGame = c.ng; room.hostOv = c.ov; if (c.df) diffKey = c.df;
      updateScoreEl(); break;
    }
    case 'ui': guestUi(NM.str(d.f, 12), d.a); break;
    case 'pz': room.hostPz = { on: NM.bool(d.on), w: Array.isArray(d.w) ? d.w.filter(c => PZ_CODES.includes(c)).slice(0, 12) : [] }; syncOverlayPause(); break;
    case 'res': {   // 내 스윙 판정 → 내 폰에 (진동·소리)
      const r = NM.oneOf(d.r, ['hit', 'early', 'late', 'none', 'ignored', 'arm', 'restart', 'ready', 'wait', 'paused'], 'none');
      send({ t: 'result', r, tech: r === 'hit' && TECH[d.tech] ? d.tech : null }, 'me');
      if (lastSwing) lastSwing.result = r;
      if (r === 'hit' && TECH[d.tech]) { lastTech = d.tech; sndHit(d.tech, 'me'); }   // 내 타구음: 화면에서만이면 내 노트북에서 (아니면 내 폰이 냄)
      break;
    }
    case 'rm': room.rm = { me: NM.bool(d.me), ai: NM.bool(d.ai) }; room._rmk = ''; updRmHint(); break;
    case 'chat': if (chat) chat.fromPeer(d); break;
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
    case 'set': { const r = NM.cleanSet(a); if (r) { showSetEnd(r); gsSet = null; } break; }
    case 'flash': { const x = NM.cleanFlash(a); if (x) { showFlash(x); gsFlash = null; } break; }
    case 'srv': { const x = NM.cleanFlash(a); if (x && x.srv) showServe(x); break; }   // 다음 서브 띠
    case 'gs': gsAuto = !!(a && a.a); gsKind = 'x'; showGameStart(); gsPend = false; break;
    case 'rdy': gsReady = { me: !!(a && a.me), ai: !!(a && a.ai) }; updReady(); break;
    case 'wait': gsT = 0; gsWait = true; gsEl.classList.add('wait'); break;
    case 'go': gsWait = true; gsGo(); break;
    case 'gshide': gsT = 0; gsWait = false; clearTimeout(gsEl._t); gsEl.classList.remove('on', 'wait', 'out', 'fl', 'gold', 'deu', 'gpt'); break;
    case 'res': {
      const r = NM.cleanResult(a, Object.keys(TECH)); if (!r) break;
      room.rm = { me: false, ai: false }; room._rmk = '';
      showResult({ ...r, names: { ...PNAME }, mp2: true, onl: true, up: '대전으로', techNames: Object.fromEntries(Object.entries(TECH).map(([k, v]) => [k, v.name])), diff: { cur: diffKey, list: DIFF_ORDER.map(k => [k, DIFF[k].name]) } }, () => guestRematch(), () => guestOnly(), () => homeExit('duel'));
      break;
    }
    case 'hres': hideResult(); room.hostOv = false; if (sh.state === 'over') sh.state = 'dead'; updateScoreEl(); break;   // 다시 하기: 점수판 머리글('경기 종료' → GAME 1 / 3)을 바로 다시 그림
    case 'cheer': if (arena) arena.cheer(NM.num(a, 0, 1, 0.5)); break;
    case 'hit': if (Array.isArray(a) && a[0] === 'me' && TECH[a[1]]) sndHit(a[1]); break;   // 친구(P1) 타구음: 소리 나는 곳에 따라 내 노트북이나 내 라켓에서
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
  const run = !paused && !(gsT > 0 || gsWait);   // 방장 경기 시각이 흐르는 중
  return { t: 's', g: r3(gameT), n: room.hitN, st: sh.state, run, pz: paused, sh: [r3(sh.x), r3(sh.y), r3(sh.z), r3(sh.vx), r3(sh.vy), r3(sh.vz)], id: sh.idealT == null ? null : r3(sh.idealT), le: sh.lateEnd == null ? null : r3(sh.lateEnd), ou: sh.ouT == null ? null : r3(Math.max(sh.ouT, gameT - 5)), rd: sh.ready ? 1 : 0, ls: sh.landSide, ss: serveSign, me: poseOf(me), ai: poseOf(ai) };
}
function onlTick(dt) {
  if (!ONL) return;
  const now = performance.now();
  if (room.linkOpen && !room.stale && now - room.lastRecv > 3000) { room.stale = true; nlog('친구 노트북 응답 없음'); syncOverlayPause(); renderRoom(); }   // 3초 동안 아무것도 안 오면 끊긴 것으로 보고 멈춤
  if (ONL === 'guest' && room.everLinked) {   // 손님: 방장이 25초 넘게 안 보이면 나갔을 수 있다고 묻기
    if (onlLinkOk()) { room.lostAt = 0; room.goneShown = false; if (goneKind === 'wait') hideGone(); }
    else if (!room.lostAt) room.lostAt = now;
    else if (!room.goneShown && now - room.lostAt > HOST_GONE_MS) { room.goneShown = true; nlog('방장 노트북이 오래 안 보임'); showGone('wait', `${Math.round((now - room.lostAt) / 1000)}초 넘게 방장 노트북과 연결이 안 돼요. 방장이 게임 화면을 닫았을 수 있어요.`); }
  }
  if (ONL !== 'host' || !room.linkOpen) return;
  if (now - room.pingT > 500) { room.pingT = now; sendL({ t: 'pi', a: Math.round(now * 10) / 10 }); }
  if (now - room.nqT > 1000) { room.nqT = now; if (room.rttMed != null) sendL({ t: 'nq', r: Math.round(room.rttMed) }); renderRoom(); }
  const iv = paused || gsT > 0 || gsWait || sh.state === 'over' ? 200 : 33;   // 경기 중 초당 30장, 멈춤·카드 중 5장
  if (now - room.sendT >= iv - 2) { room.sendT = now; sendL(hostSnap()); }
}

// ---- 손님: 받은 장면을 이어 그림 ----
// 손님 화면은 장면을 코트 가운데로 180° 돌리고(x → 13.4−x, z → −z) 두 선수를 바꿔 넣음: 내 라임 선수가 앞쪽('me' 자리)에 와서
//   카메라 4가지(1인칭 포함)·경기장 모습·타이밍 고리가 방장 화면과 똑같이 동작. 점수·이름(P1·P2)은 그대로
const SWAP_ST = { toMe: 'toAI', toAI: 'toMe', serveMe: 'serveAI', serveAI: 'serveMe' };
function viewSnap(sn) {
  const m = p => ({ ...p, x: COURT - p.x, z: -p.z, tx: COURT - p.tx, tz: -p.tz, h: p.h ? { x: COURT - p.h.x, y: p.h.y, z: -p.h.z } : null, d: p.d ? { ...p.d, sx: COURT - p.d.sx, sz: -p.d.sz, dx: -p.d.dx, dz: -p.d.dz } : null });
  const S = sn.sh;
  return { ...sn, st: SWAP_ST[sn.st] || sn.st, ls: other(sn.ls), ss: -sn.ss, sh: { x: COURT - S.x, y: S.y, z: -S.z, vx: -S.vx, vy: S.vy, vz: -S.vz }, me: m(sn.ai), ai: m(sn.me) };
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
  gameT = t;
  // 셔틀: 두 장 사이를 이음. 그 사이에 누가 쳤으면(n이 다름) 가까운 쪽 장면에서 속도로 앞뒤로
  const A = a.sh, B = b ? b.sh : null;
  let src = a, x, y, z, vx = A.vx, vy = A.vy, vz = A.vz;
  if (B && b.n === a.n && b.st === a.st) { x = A.x + (B.x - A.x) * f; y = A.y + (B.y - A.y) * f; z = A.z + (B.z - A.z) * f; vx = A.vx + (B.vx - A.vx) * f; vy = A.vy + (B.vy - A.vy) * f; vz = A.vz + (B.vz - A.vz) * f; }
  else if (B && f >= 0.5) { const e = t - b.g; src = b; x = B.x + B.vx * e; y = B.y + B.vy * e - 0.5 * G * e * e; z = B.z + B.vz * e; vx = B.vx; vy = B.vy; vz = B.vz; }
  else { const fly = a.st === 'toMe' || a.st === 'toAI', e = fly ? Math.min(t - a.g, B ? 1 : 0.15) : 0; x = A.x + A.vx * e; y = A.y + A.vy * e - (fly ? 0.5 * G * e * e : 0); z = A.z + A.vz * e; }
  Object.assign(sh, { x, y: Math.max(y, 0), z, vx, vy, vz, state: src.st, idealT: src.id, lateEnd: src.le, ouT: src.ou, ready: !!src.rd, landSide: src.ls, frozen: false });
  serveSign = src.ss;
  if (src.n !== room.lastN) { sh.trail = []; room.lastN = src.n; }   // 새 타구: 꼬리 새로
  if (sh.state === 'toMe' || sh.state === 'toAI' || sh.state === 'landing') { sh.trail.push({ x: sh.x, y: sh.y, z: sh.z }); if (sh.trail.length > 40) sh.trail.shift(); }
  else if (sh.state !== 'dead') sh.trail = [];
  applyPose(me, src.me, src === a && b ? b.me : null, src === a ? f : 0, dt);
  applyPose(ai, src.ai, src === a && b ? b.ai : null, src === a ? f : 0, dt);
}
function guestFrame(dt) {
  tickToast(dt);
  if (gsT > 0 && (gsT -= dt) <= 0) { gsWait = true; if (gsKind !== 'flash') gsEl.classList.add('wait'); }
  onlTick(dt);
  applySnaps(dt);
  if (window.PBSqueak && !paused && room.snaps.length) PBSqueak.tick(dt, gameT, me, ai, sh, sndCtx);
  updServeHint();
  render(dt);
}

// ---- 시작: ?join=코드 링크, 새로 고침이면 같은 방으로 ----
function onlBoot() {
  if (COLLECT || RECORD || WATCH) return;
  const q = new URLSearchParams(location.search).get('join');
  if (q !== null) {
    const code = NM.normCode(q);
    if (vsMode !== 'on') { vsMode = 'on'; applyVs(); }   // 초대 링크: 저장하지 않음 (QA: 한 번 열면 다음에 일반 주소에서도 온라인 방 창이 먼저 떴음)
    pairEl.classList.add('hidden');
    if (code) startGuest(code); else { room.err = '초대 링크의 방 코드가 이상해요. 코드를 직접 입력해 주세요'; openRoom(); }
    return;
  }
  if (vsMode !== 'on' || (home && home.on())) return;
  pairEl.classList.add('hidden');
  let sv = null; try { sv = JSON.parse(SS.get('pbOnl') || 'null'); } catch (e) {}
  const code = sv && NM.normCode(sv.code);
  if (sv && code && sv.role === 'host') startHost(code);
  else if (sv && code && sv.role === 'guest') startGuest(code);
  else openRoom();
}
function updNetChip() {   // 핑 표시 (편도 150ms 넘으면 경고)
  const r = room.rttMed, on = !!ONL && onlLinkOk() && r != null;
  netChipEl.classList.toggle('on', on);
  if (!on) return;
  const warn = r / 2 > 150, t = `핑 ${Math.round(r)}ms${warn ? ', 늦어서 타이밍이 어긋날 수 있어요' : ''}`;
  netChipEl.classList.toggle('warn', warn);
  if (netChipEl.textContent !== t) netChipEl.textContent = t;
}

window.__pb = { get lastTech() { return lastTech; }, test: { launch, swingCore: (...a) => swingCore(...a), hostSnap: () => hostSnap() }, startDive, resetRally, get net() { return net; }, slots, setVs: v => setVs(v), get MP2() { return MP2; }, get ONL() { return ONL; }, room, get glog() { return glog; }, startHost, startGuest, onlLeave, remLag, sh, me, ai, score, games, setWatch, mstat: () => mstat, onSwing, rec, TECH, predictLand, solveShot, planIntercept, MOVE, get prompt() { return prompt; }, saveRecording, dbg: { renderer, camera, scene }, get gameT() { return gameT; }, get conn() { return conn; } };

let last = performance.now(), fps = 0, fpsAcc = 0, fpsN = 0;
// ?record: 영상 녹화용 — 실시간 대신 __pb.tick(dt)로 정해진 간격만큼씩 진행
{
  const sl = document.getElementById('spd');
  if (sl) { sl.min = SPD_MIN; sl.max = SPD_MAX; sl.step = 0.1; sl.addEventListener('input', () => setSpeed(+sl.value)); sl.addEventListener('keydown', e => e.stopPropagation()); }
  setSpeed(SPD);
}
window.__pb.tick = (dt, n = 1, draw = true) => { for (let i = 0; i < n; i++) update(dt); render(dt * n, draw); };   // draw=false: 상태만 진행(GPU 그리기 생략)
// 화질 단계: 0 최고 → 4 최저. 자동이면 프레임이 모자랄 때 한 단계씩 낮추고(해상도 → 그림자 → 관중), 여유가 오래 이어지면 다시 올림
// G 키: 자동 → 높음 → 중간 → 낮음 → 최저
const PR_MAX = Math.min(devicePixelRatio || 1, 2);
const QL = [
  { name: '최고', pr: Math.min(PR_MAX, 1.5), shadow: 'soft', crowd: true },
  { name: '높음', pr: Math.min(PR_MAX, 1.0), shadow: 'soft', crowd: true },
  { name: '중간', pr: 0.75, shadow: 'basic', crowd: true },
  { name: '낮음', pr: 0.75, shadow: 'off', crowd: false },
  { name: '최저', pr: 0.4, shadow: 'off', crowd: false },
];
const Q_MODES = ['auto', 1, 2, 3, 4], Q_MODE_NAME = { auto: '자동', 1: '높음', 2: '중간', 3: '낮음', 4: '최저' };
const quality = { level: -1, mode: Q_MODES.includes(LS.get('pbQual')) ? LS.get('pbQual') : 'auto', bad: new Set(), lowFor: 0, goodFor: 0, worst: 0, worstShown: 0, pr: 1, gpu: '-', soft: false };
if (Q_MODES.includes(+LS.get('pbQual'))) quality.mode = +LS.get('pbQual');
{ // 그래픽 칩 이름: 소프트웨어 렌더링이면(하드웨어 가속 꺼짐) 아무리 낮춰도 느림 → 알려 줌
  const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
  quality.gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  quality.soft = /swiftshader|llvmpipe|software|basic render/i.test(quality.gpu);
}
function setQuality(lv) {
  lv = clamp(lv, 0, QL.length - 1); if (lv === quality.level) return; const q = QL[lv], prev = QL[quality.level] || {};
  quality.level = lv; quality.pr = q.pr; renderer.setPixelRatio(q.pr); renderer.setSize(innerWidth, innerHeight);
  if (q.shadow !== prev.shadow) {
    renderer.shadowMap.enabled = q.shadow !== 'off'; renderer.shadowMap.type = q.shadow === 'basic' ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;
    renderer.shadowMap.needsUpdate = true; scene.traverse(o => { if (o.material) [].concat(o.material).forEach(m => m.needsUpdate = true); });
  }
  if (q.crowd !== prev.crowd) scene.traverse(o => { if (/^crowd_/.test(o.name)) o.layers.set(q.crowd ? 0 : 1); });   // 관중을 카메라가 안 보는 층으로
  quality.lowFor = quality.goodFor = 0;
}
if (!RECORD) setQuality(quality.mode === 'auto' ? (quality.soft ? 3 : 0) : quality.mode);
if (!RECORD && quality.soft) setTimeout(function warn() { if (!pairEl.classList.contains('hidden')) return setTimeout(warn, 1000); showToast('그래픽 가속이 꺼져 있어 느려요', '#ffd166', '브라우저 설정에서 하드웨어 가속을 켜 주세요', 6); }, 2500);   // QR 창 뒤에 1.6초만 떴다 사라지던 것 → 창을 닫은 뒤 6초
addEventListener('keydown', e => {
  if (e.target && e.target.closest && e.target.closest('input, textarea, select')) return;   // 메모 입력 중엔 단축키 안 씀
  if ((keyOf(e) === 'g' || keyOf(e) === 'G') && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) {
    setQualMode(Q_MODES[(Q_MODES.indexOf(quality.mode) + 1) % Q_MODES.length]);
  }
});
// 화질 정하기 (G 키·메뉴는 다음 것으로, 라켓 설정은 고른 것으로)
function setQualMode(m) {
  if (!Q_MODES.includes(m)) return;
  quality.mode = m; LS.set('pbQual', quality.mode); quality.bad.clear();
  if (quality.mode !== 'auto') setQuality(quality.mode);
  notice(Q_MODE_NAME[quality.mode], '화질');
}
function adaptQuality(curFps) {
  if (quality.mode !== 'auto') return;
  if (curFps < 45) { quality.lowFor++; quality.goodFor = 0; } else if (curFps >= 58) { quality.goodFor++; quality.lowFor = 0; } else quality.lowFor = quality.goodFor = 0;
  if (quality.lowFor >= 2 && quality.level < QL.length - 1) { quality.bad.add(quality.level); setQuality(quality.level + 1); }
  else if (quality.goodFor >= 10 && quality.level > 0 && !quality.bad.has(quality.level - 1)) setQuality(quality.level - 1);
}
function frame(t) {
  if (RECORD) return;
  const dt = clamp((t - last) / 1000, 0, 0.1); last = t; fpsAcc += dt; fpsN++; quality.worst = Math.max(quality.worst, dt);
  if (fpsAcc > 1) { fps = Math.round(fpsN / fpsAcc); fpsAcc = fpsN = 0; quality.worstShown = Math.round(quality.worst * 1000); quality.worst = 0; if (t > 4000) adaptQuality(fps); }   // 첫 프레임엔 음수가 나올 수 있음. 로딩 직후 4초는 건너뜀
  placePeopleLate();
  if (ONL === 'guest') { guestFrame(dt); requestAnimationFrame(frame); return; }   // 온라인 손님: 시뮬레이션 없이 방장 장면만 그림
  if (paused) { tickToast(dt); updServeHint(); render(0); }
  else if (gsT > 0 || gsWait) {   // GAME START: 준비 스윙까지 경기를 멈춘 채 보여 줌
    if (gsT > 0 && (gsT -= dt) <= 0) { gsWait = true; if (gsKind === 'flash') gsGo(); else if (!WATCH && !(gsAuto && gsKind === 'start')) gsEl.classList.add('wait'); }
    if (gsWait && (WATCH || (gsAuto && gsKind === 'start'))) { gsGo(); gsAuto = false; }   // 세트 카드에서 이미 휘둘렀으면 GAME START는 그대로 지나감   // 관전 모드: 휘두를 사람이 없으니 띠만 지나가고 바로 시작 (이전: '준비되면 휘두르세요'에서 영영 멈춤)
    tickToast(dt); updServeHint(); render(0);
  }
  else if (gsFlash && srvReadyNow() && !resultShown() && sh.state !== 'over' && !gsEl.classList.contains('out')) { const f = gsFlash; gsFlash = null; showFlash(f); render(0); }
  else if (gsSet && !resultShown() && sh.state !== 'over' && !gsEl.classList.contains('out')) { const r = gsSet; gsSet = null; showSetEnd(r); render(0); }
  else if (gsPend && !resultShown() && sh.state !== 'over' && !gsEl.classList.contains('out')) { gsPend = false; showGameStart(); render(0); }
  else { update(dt); render(dt); }
  if (ONL === 'host') onlTick(dt);   // 온라인 방장: 장면·핑 보내기
  requestAnimationFrame(frame);
}
// ---- 라켓에 타구 속도: 판정({t:'result'}) 바로 뒤에 {t:'kmh', v} (온라인 손님 선수 타구는 손님 노트북을 거쳐 손님 라켓으로) ----
function kmhOut(side) {
  const v = NM.kmhOf(sh.kmh); if (v == null || WATCH) return;
  queueMicrotask(() => {   // 스윙 판정 메시지를 보낸 다음에 나가게
    if (ONL === 'host') { if (side === 'ai') sendL({ t: 'kmh', v }); else send({ t: 'kmh', v }, 'me'); }
    else if (!ONL && isHuman(side)) send({ t: 'kmh', v }, side);
  });
}
// ---- 온라인 대전 글자 채팅 (js/badminton/chat.js) ----
var chat = null;
if (!COLLECT && !RECORD) chat = makeChat({
  THREE, camera,
  // 온라인: 잠깐 응답이 늦는 것(stale)으로는 닫지 않음. 연결이 닫히면 숨김. AI 대전·한 화면 2인도 같은 글 채팅 (12-12 사용자)
  mode: () => ONL ? (MP2 && room.linkOpen ? 'onl' : null) : WATCH || COLLECT || vsMode === 'on' ? null : MP2 ? '2p' : 'ai',
  mySide: MYSIDE,
  name: sd => PNAME[sd],
  lift: who => srvLift(who),
  onSay: (who, c) => { if (who === 'mine' && aiReact && chat && chat.mode === 'ai') aiReact.reply(c); },   // AI가 가끔 답함
  head: who => { const ob = who === 'mine' ? me : ai; return { x: ob.x, y: 2.02, z: ob.z }; },   // 이 화면에서 내 선수 = me(앞쪽), 상대 = ai
  shuttle: () => (sh.state === 'toMe' || sh.state === 'toAI' || sh.state === 'landing' ? sh : null),
  canKey: () => !gsWait && !resultShown() && sh.state !== 'over' && !modalCur && !swapPend,
  modalOpen: () => !!modalCur,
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
const drillModeOk = () => !COLLECT && !RECORD && !WATCH && !ONL && !MP2 && vsMode === '1p' && !car.on;   // 메뉴 '연습'에서만
var drillG = null;
if (!COLLECT && !RECORD) drill = makeDrill(drillG = {
  sh, me, ai, get t() { return gameT; }, ME_HOME, OU_Y, solveShot, aimLabel, aimCenter,
  dry: (shot, who) => planIntercept(shot, 'me', who, MOVE_ME, 0),   // planHuman과 같은 첫 계획(홈에서 출발): 원 색을 미리 알려고
  launch: s => launch(s, 'ai'), snd: k => sndHit(k), goTo: (o, x, z) => goTo(o, x, z),
  send: m => send(m, 'me'), lefty: () => LS.get('pbHand') === 'left',
  modeOk: drillModeOk,
  why: () => !drillModeOk() ? '연습에서 할 수 있어요' : '',   // 라켓이 없으면 누를 때 QR 창 (need)
  need: f => rkNeed(f),
  prep: () => {   // GAME START, 세트 카드, 결과 화면을 거둠
    hideResult(); gsPend = false; gsT = 0; gsWait = false; gsSet = null; gsSetShown = null; gsFlash = null; sh.newGame = false;
    clearTimeout(gsEl._t); gsEl.classList.remove('on', 'wait', 'out', 'fl', 'gold', 'deu', 'gpt');
  },
  finish: () => { newMatch(); if (labHome && home && !car.on) home.open('prac'); labHome = false; },   // 끝내기: 보통 1인 경기 0 : 0부터. 홈 연습 화면에서 시작했으면 그 화면으로
  closeMenu: () => toggleHelp(false),
  log: e => glogPush(e), saveJson,
  env: () => ({ diff: diffKey, spd: SPD, hand: LS.get('pbHand') === 'left' ? 'left' : 'right', cam: camMode }),
});
window.__pb.drill = drill;
// ---- 튜토리얼 (js/badminton/tutorial.js): 라켓 시험과 같은 G에 서브 자리만 더함. 메뉴 '튜토리얼', 끝나거나 건너뛰면 cb ----
// 튜토리얼은 스토리 모드에서도 (처음 한 번 필수): 라켓 시험과 달리 car.on을 따지지 않음. 시작하면 고른 상대를 비움
const tutMode = () => !(COLLECT || RECORD || WATCH || ONL || MP2 || vsMode !== '1p');
const tutWhy = () => !tutMode() ? '1인 경기에서 할 수 있어요' : !slotOpen('me') ? '라켓을 연결하면 할 수 있어요' : '';
var tut = drill && makeTutorial({ __proto__: drillG, NET_X, get srvSign() { return serveSign; }, why: tutWhy, modeOk: tutMode, doneLabel: () => (labHome && !car.on ? '연습으로' : null) });   // 끝 화면 버튼: 홈 연습 화면에서 시작했으면 그리로
window.__pb.tut = tut; window.__pb.startTutorial = cb => (tut ? tut.start(cb, cb) : false);
// ---- 라켓 먼저 (12-19 사용자: 라켓 없이 QR 창을 닫았더니 스토리 모드가 대사, 경기로 넘어가 갇힘) ----
//   대사, 경기, 튜토리얼, 라켓 시험을 시작하는 길은 rkNeed(할 일)를 거침: 라켓이 없으면 QR 창을 띄우고 true, 연결되면 그 일을 이어서 함
//   경기 중 라켓이 없으면 멈춘 채로 둠 (localHold 'q'). QR 창은 닫아도 되지만 경기를 이어 가려 하면(메뉴 닫기, 새 경기, 경기장 누르기) 다시 띄움
//   한 화면 2인은 라켓 두 개, 온라인은 이 화면의 내 라켓. 수집, 기록, 관전은 따지지 않음
function rkMiss() { return !(COLLECT || RECORD || WATCH) && (LOC2() ? !bothOpen() : !slotOpen('me')); }
let rkThen = null;   // 라켓이 연결되면 이어서 할 일 (QR 창을 라켓 없이 닫으면 버림)
function rkShow() { pairKey = ''; renderPair(); pairEl.classList.remove('hidden'); }
function rkNeed(fn) { if (!rkMiss()) return false; rkThen = fn; rkShow(); return true; }
// 경기 화면인지: 사다리, 이름, 대사, 결과, 메뉴, 방 창, 폰 안내가 없음
function rkCtx() { return uiReady && !(home && home.on()) && !resultShown() && sh.state !== 'over' && !(careerUi && (careerUi.ladderOn() || careerUi.nameOn())) && !(story && story.on()) && roomEl.classList.contains('hidden') && helpPanel.classList.contains('hidden') && (!needEl || needEl.classList.contains('hidden')); }
function rkNudge() { if (uiReady && rkMiss() && rkCtx() && pairEl.classList.contains('hidden')) rkShow(); }
{ let k0 = null;
  setInterval(() => { const k = rkMiss(); if (k === k0) return; k0 = k; syncOverlayPause(); updServeHint(); if (!k && rkThen) { const f = rkThen; rkThen = null; f(); } }, 250);
  new MutationObserver(() => { if (pairEl.classList.contains('hidden') && rkMiss()) rkThen = null; }).observe(pairEl, { attributes: true, attributeFilter: ['class'] });
  addEventListener('pointerdown', e => { if (e.target === renderer.domElement && helpPanel.classList.contains('hidden')) setTimeout(rkNudge); }, true); }
// ---- 스토리 모드 (js/badminton/career.js): 사다리 화면, 경기 전 상대 소개, 결과 → 다음 상대. 1인 모드에서만 (2인, 온라인, 관전, 수집, 라켓 시험엔 없음) ----
var careerUi = null, carHid = null, story = null;   // carHid: 메뉴를 여느라 감춘 스토리 모드 창 ('l' 사다리 / 'n' 이름). story: 대사 창 (js/badminton/story.js)
function carLook() { if (aiAth.setLook) aiAth.setLook(CAR() ? car.p.look : null); }   // 상대 모습 (athlete.js setLook, null = 기본 라임 선수)
function carMsg() { return CAR() ? { t: 'opp', on: true, n: car.p.n, of: CAREER_N, name: car.p.name } : { t: 'opp', on: false }; }
function carSend() { if (slotOpen('me')) send(carMsg(), 'me'); }
const modalOver = () => !pairEl.classList.contains('hidden') || (helpPanel && !helpPanel.classList.contains('hidden'));
// 대사 한 장면 (k: pre / again / win / lose) → done
function carLines(p, k, done) {
  const L = STORY[p.n - 1] && STORY[p.n - 1][k];
  if (!story || !L) { done(); return; }
  story.play(L, { name: p.name, img: portrait(p.n), sub: p.stage }, careerUi.myName(), done);
}
function carPick(p) {   // 상대를 고름 → 0 : 0 새 경기를 준비하고 경기 전 대사(처음 pre / 진 적 있으면 again) → GAME START
  if (!p) return;
  if (drill && drill.on) return;
  if (careerUi && rkNeed(() => careerUi.pick(p))) { hideResult(); careerUi.showLadder(); return; }   // 라켓 없음: 사다리 위 QR 창, 연결되면 이 상대 (결과 화면 다음 상대, 다시 도전도)
  car.on = true; car.p = p; diffKey = p.diff; readMem.clear(); stam.me = stam.ai = 1;
  carLook(); applyVs(); carSend();
  resMain = null; matchFmt(); hideResult(); resArm = -1; gsSet = null; gsFlash = null;
  score.me = score.ai = 0; games.me = games.ai = 0; mstat = newStats(); sh.newGame = false; server = 'me'; sh.state = 'dead'; sh.timer = 0.3;
  updateScoreEl();
  carLines(p, careerUi && careerUi.lostTo(p.n) ? 'again' : 'pre', () => { if (CAR() && car.p === p) gameStart(); });
}
if (!COLLECT && !RECORD) {
  story = makeStory({ send: m => { if (slotOpen('me')) send(m, 'me'); }, now: () => performance.now() / 1000, meImg: () => careerUi && careerUi.meImg() });
  careerUi = makeCareer({ LS, onPick: carPick, onFree: () => { if (home) home.open('main'); else setVs('1p'); }, clean: v => NM.chatText(v) || '',
    onName: () => applyVs(), need: f => rkNeed(f),
    playIntro: done => story.play(STORY_INTRO, { name: '' }, careerUi.myName(), done),
    startTutorial: (done, skip) => { const f = window.__pb && window.__pb.startTutorial; if (typeof f !== 'function') return false; if (rkNeed(() => careerUi.act('tut'))) { careerUi.showLadder(); return true; } car.p = null; carLook(); carSend(); return !!f(done, skip); } });   // 튜토리얼(js/badminton/tutorial.js)이 붙으면 __pb.startTutorial
}
if (careerUi) for (const el of [careerUi.ladderEl, careerUi.nameEl, story.el]) { new MutationObserver(syncOverlayPause).observe(el, { attributes: true, attributeFilter: ['class'] }); MODALS.splice(MODALS.length - 1, 0, { el, dock: true, first: () => el.querySelector('input, .btn.pri, .cd:not([disabled]), .sk') }); new MutationObserver(syncModal).observe(el, { attributes: true, attributeFilter: ['class'] }); }
if (CAR()) carLook();   // 측정용 ?watch&car=번호
window.__pb.career = { get car() { return car; }, ui: careerUi, persona, story };
// 메뉴 '연습'의 튜토리얼 (js/badminton/tutorial.js가 붙으면 __pb.startTutorial). 마치거나 건너뛰면 스토리 모드 1번이 열림
{ const b = document.getElementById('tutGo');
  const tutOk = () => typeof (window.__pb && window.__pb.startTutorial) === 'function' && tutMode();   // 라켓이 없으면 누를 때 QR 창
  const upd = () => { if (!b) return; b.disabled = !tutOk(); const sm = b.querySelector('small'), t = typeof (window.__pb && window.__pb.startTutorial) !== 'function' ? '준비 중이에요' : tutOk() ? '라켓 휘두르는 법을 짧게 익혀요' : '연습에서 할 수 있어요'; if (sm && sm.textContent !== t) sm.textContent = t; };
  const go = () => { if (!tutOk()) return; carHid = null; toggleHelp(false); careerUi.hideAll(); const d = () => careerUi.tutMark(); car.p = null; carLook(); carSend(); window.__pb.startTutorial(d, d); };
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
  drillTgt.position.x = clamp(t.x, NET_X + 0.5, COURT - 0.45); drillTgt.position.z = clamp(t.z, -HALF_W + 0.35, HALF_W - 0.35);
  const k = 1 + 0.06 * Math.sin(gameT * 6); drillTgt.scale.set(k, 1, k); drillTgt.visible = true;
}

// ---- 라켓 설정 (js/badminton/rset.js, 12-16 사용자): 라켓 타임 화면에서 메뉴의 설정 대부분을 바꿈. 메뉴 버튼과 같은 함수를 부름 ----
//   QR 코드, 대전 모드, 관전 모드, 전체화면, 경기 기록 저장은 경기장 화면에만. 온라인은 난이도, 공 속도(방장 것), 점수 초기화가 없음
var rset = null;
if (!COLLECT && !RECORD) rset = makeRset({
  sides: () => (LOC2() ? ['me', 'ai'] : ['me']),
  keys: () => {
    const k = ['cam', 'qual', 'hud', 'shoe', 'hit', 'vib', 'sndAt'];
    if (window.PBHitSound) k.push('room');
    if (!ONL) { if (!CAR()) k.push('diff'); k.push('spd'); if (!resultShown() && sh.state !== 'over') k.push('reset'); }
    return k;
  },
  state: () => ({ diff: diffKey, spd: SPD, cam: camEff(), camOpts: LOC2() ? CAM_2P : CAM_MODES, qual: quality.mode, hud: !hud.classList.contains('hidden'),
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
// ---- 다음 서브 알림 (12-15 사용자 "누구 서브인지 몰라서 계속 헷갈렸어"): 점수가 날 때마다 가운데 큰 띠 + 서브하는 선수 머리 위 '서브' ----
//   띠는 #gstart를 빌려 쓰지만 경기를 멈추지 않음 (gsT·gsWait 안 씀). 듀스·게임 포인트 띠가 뜨는 점수엔 그 띠 안에 서브 줄(srvLine)
var srvSeen = '';   // 서브 알림을 이미 보여 준 점수 (게임-점수-서버)
function srvKey() { return `${games.me}-${games.ai}-${score.me}-${score.ai}-${server}`; }
function srvName(sd) { return PNAME[sd] === '나' ? '내 서브' : `${PNAME[sd]} 서브`; }
function srvLine(f) { return f && f.srv ? `<em class="srvl ${f.srv}">${escH(srvName(f.srv))}</em>` : ''; }
function showServe(f) {
  if (gsEl.classList.contains('on') && gsKind !== 'srv') return false;   // 다른 띠(GAME START·세트 카드·점수 알림)가 떠 있으면 안 띄움
  emitUi('srv', { me: f.me, ai: f.ai, srv: f.srv });
  const col = LOC2() ? `<i class="sep"></i>${f.srv === 'me' ? '남색' : '라임'}` : '';   // 한 화면 2인: P1·P2가 어느 색인지
  const a = MYSIDE(), o2 = other(a);   // 점수는 이 화면 점수판 순서(내 선수 먼저)로: 온라인 손님은 거꾸로
  // 12-19 사용자 "점수 안내가 너무 작아서 잘 안 보여": 점수를 '누구 서브'보다 크게, 한 줄에 (좁은 화면은 두 줄)
  gsEl.innerHTML = `<div class="band srvb ${f.srv}">${col ? `<small>${col.replace('<i class="sep"></i>', '')}</small>` : ''}<div class="sl"><span class="ssc" aria-label="점수 ${f[a]} 대 ${f[o2]}">${f[a]}<i>:</i>${f[o2]}</span><b>${escH(srvName(f.srv))}</b></div><i class="sw"></i></div>`;
  gsEl.classList.remove('on', 'wait', 'out', 'lose', 'gold', 'deu', 'p2w', 'gpt'); void gsEl.offsetWidth; gsEl.classList.add('on', 'fl');
  gsKind = 'srv'; clearTimeout(gsEl._t);   // 다른 띠가 뜨면 그쪽이 이 타이머를 지움
  gsEl._t = setTimeout(() => { if (gsKind !== 'srv') return; gsEl.classList.add('out'); gsEl._t = setTimeout(() => { if (gsKind === 'srv') gsEl.classList.remove('on', 'out', 'fl'); }, 450); }, 1100);
  return true;
}
// 듀스·게임 포인트 띠(안에 다음 서브 줄)도 서브 준비가 끝난 뒤에 (12-19: 이전엔 공이 떨어진 다음 프레임에 떠서 떨어진 자리를 못 봄)
function srvReadyNow() { return ONL === 'guest' || ((sh.state === 'serveMe' || sh.state === 'serveAI') && sh.ready) || (sh.state !== 'dead' && sh.state !== 'landing' && sh.state !== 'serveMe' && sh.state !== 'serveAI'); }
function srvTick() {   // 방장·혼자: 서브 자리가 잡히면 한 번 (온라인 손님은 방장이 보낸 'srv'로)
  // 12-19 사용자 "서브 안내는 서브 넣을 준비가 다 되고": 두 선수가 서브 자리에 서고 셔틀이 서버 손에 있을 때(sh.ready)에만 (그 전엔 떨어진 자리를 봄)
  if (ONL === 'guest' || GS_OFF || (sh.state !== 'serveMe' && sh.state !== 'serveAI') || !sh.ready || drillOn()) return;   // 라켓 시험, 튜토리얼 중엔 서브 띠가 없음
  const k = srvKey(); if (k === srvSeen) return;
  if (paused || resultShown() || gsPend || gsFlash || gsSet || gsT > 0 || gsWait || (gsEl.classList.contains('on') && gsKind !== 'srv')) return;
  srvSeen = k; showServe({ me: score.me, ai: score.ai, srv: server });
}
const srvMarkEl = document.createElement('div'); srvMarkEl.id = 'srvMark'; srvMarkEl.setAttribute('aria-hidden', 'true'); srvMarkEl.innerHTML = '<span>서브</span><i></i>'; document.body.append(srvMarkEl);
const srvV = new THREE.Vector3();
let srvMk = { on: false, ob: null, h: 0, fb: false };
function srvMarkTick() {   // 서브 자리가 잡힌 때부터 서브를 칠 때까지 서브하는 선수 머리 위에
  const st = sh.state, on = !COLLECT && (st === 'serveMe' || st === 'serveAI') && !resultShown();
  if (!on) { if (srvMk.on) { srvMk.on = false; srvMarkEl.classList.remove('on'); } return; }
  const ob = st === 'serveMe' ? me : ai, sd = st === 'serveMe' ? MYSIDE() : other(MYSIDE());   // 온라인 손님 장면도 'serveMe' = 이 화면 앞쪽 선수
  if (!srvMk.on || srvMarkEl.dataset.sd !== sd) { srvMarkEl.dataset.sd = sd; srvMarkEl.className = 'on ' + sd; }
  srvMk.on = true; srvMk.ob = ob;
  const W = innerWidth, H = innerHeight, w = srvMarkEl.offsetWidth || 80, h = srvMarkEl.offsetHeight || 50; srvMk.h = h;
  srvV.set(ob.x, 1.98, ob.z).applyMatrix4(camera.matrixWorldInverse);
  let x, y; srvMk.fb = -srvV.z < 0.4;
  if (srvMk.fb) { x = W * 0.2; y = H - 112; }   // 1인칭 내 머리처럼 카메라 뒤: 왼쪽 아래 (가운데 라켓과 셔틀, 채팅 말풍선 자리를 비킴)
  else { srvV.applyMatrix4(camera.projectionMatrix); x = (srvV.x + 1) / 2 * W; y = (1 - srvV.y) / 2 * H; }
  x = Math.min(W - 8 - w / 2, Math.max(8 + w / 2, x)); y = Math.min(H - 8, Math.max(8 + h, y));
  srvMarkEl.style.transform = `translate(${Math.round(x - w / 2)}px, ${Math.round(y - h)}px)`;
}
// 12-16 체력 막대 갱신 (값이 바뀔 때만 DOM을 건드림. 보이고 숨는 것만 점수판을 다시 그림)
function stamTick() {
  for (const w of ['me', 'ai']) {
    const v = fatOn(w) && !ONL ? Math.round(stam[w] * 100) / 100 : null;
    if (v === stmUi[w]) continue;
    const was = stmUi[w]; stmUi[w] = v;
    const el = v !== null && was !== null && document.querySelector(`#score .row.${w} .stm`);
    if (!el) { updateScoreEl(); continue; }
    el.style.setProperty('--s', v); el.className = 'stm' + stmCls(v); el.setAttribute('aria-label', `체력 ${Math.round(v * 100)}`);
  }
}
// 12-16 D3 '빈 곳!': AI가 몸을 던져 넘어져 있는 동안 AI 코트에서 AI와 가장 먼 곳을 가리킴 (넘어진 틈에 빈 곳으로 득점하는 재미)
const openEl = document.createElement('div'); openEl.id = 'openMark'; openEl.setAttribute('aria-hidden', 'true'); openEl.innerHTML = '<span>빈 곳!</span><i></i>'; document.body.append(openEl);
const openV = new THREE.Vector3();
let openOn = false;
function openMarkTick() {
  const on = !COLLECT && !MP2 && !drillOn() && !resultShown() && downLeft(ai) > 0.2 && (sh.state === 'toAI' || sh.state === 'toMe');
  if (on !== openOn) { openOn = on; openEl.classList.toggle('on', on); }
  if (!on) return;
  let best = null, bd = -1;
  for (const x of [NET_X + 1.6, NET_X + 4.9]) for (const z of [-2.0, 2.0]) { const d = Math.hypot(x - ai.x, z - ai.z); if (d > bd) { bd = d; best = { x, z }; } }
  openV.set(best.x, 0.05, best.z).applyMatrix4(camera.matrixWorldInverse);
  if (-openV.z < 0.4) { openEl.classList.remove('on'); openOn = false; return; }
  openV.applyMatrix4(camera.projectionMatrix);
  const W = innerWidth, H = innerHeight, w = openEl.offsetWidth || 90, h = openEl.offsetHeight || 50;
  const x = Math.min(W - 8 - w / 2, Math.max(8 + w / 2, (openV.x + 1) / 2 * W)), y = Math.min(H - 8, Math.max(8 + h, (1 - openV.y) / 2 * H));
  openEl.style.transform = `translate(${Math.round(x - w / 2)}px, ${Math.round(y - h)}px)`;
}
function srvLift(who) { return srvMk.on && !srvMk.fb && (who === 'mine' ? me : ai) === srvMk.ob ? srvMk.h + 6 : 0; }   // 채팅 말풍선을 '서브' 위로
// ---- AI 대전: 컴퓨터가 가끔 반응 (js/badminton/aireact.js) ----
var aiReact = chat ? makeAiReact({ say: c => chat.say('op', c), canShow: () => !paused && !['toMe', 'toAI', 'landing'].includes(sh.state) }) : null;
let aiPrev = null;
function aiReactTick() {
  if (!aiReact) return;
  const cur = { me: score.me, ai: score.ai, gm: games.me, ga: games.ai };
  if (chat.mode !== 'ai') { aiPrev = cur; aiReact.reset(); return; }
  if (aiPrev) {
    const w = cur.me === aiPrev.me + 1 && cur.ai === aiPrev.ai ? 'me' : cur.ai === aiPrev.ai + 1 && cur.me === aiPrev.me ? 'ai' : null;
    if (w) {   // 방금 점수 (점수 초기화·새 게임 0:0은 건너뜀)
      const lp = glog[glog.length - 1], pt = lp && lp.ev === 'point' && lp.winner === w ? lp : null;
      const setEnd = cur.gm + cur.ga > aiPrev.gm + aiPrev.ga ? w : null;
      const fl = gsFlash || (gsKind === 'flash' && gsEl.classList.contains('on') ? { pt: null } : null);
      aiReact.point({ winner: w, why: pt ? pt.why : mstat.lastWhy, rally: pt ? pt.rally : 0, aiTech: pt && pt.by === 'ai' ? pt.last : null, meTech: pt && pt.by === 'me' ? pt.last : null, kmh: sh.kmh || 0,
        flash: fl, setEnd, matchEnd: setEnd && games[w] >= GAMES_WIN ? w : null });
    }
  }
  aiPrev = cur;
  aiReact.tick();
}
window.__pb.aiReact = aiReact;
if (!RECORD) requestAnimationFrame(function fxLoop() { try { srvTick(); aiReactTick(); stamTick();   /* 12-12 사용자: 머리 위 '서브', '빈 곳!' 표시는 끔 (srvMarkTick, openMarkTick) */ } catch (e) { console.warn(e); } requestAnimationFrame(fxLoop); });
uiReady = true; applyVs();
// ---- 홈 화면 (js/badminton/home.js, 12-19 사용자): 처음 열면 늘 홈. 관전, 수집, 기록, 초대 링크(?join), 온라인 방 새로 고침(같은 탭)은 건너뜀 ----
//   계층: 홈 → 모드 화면(스토리 사다리, 연습, 대전) → 경기. 나가기(메뉴 맨 위, 결과 화면)는 한 단계 위로
var home = null, labHome = false;   // labHome: 튜토리얼, 라켓 시험을 홈 연습 화면에서 시작함 (끝나면 그 화면으로)
function homeWhere() { return carHid || (careerUi && (careerUi.ladderOn() || careerUi.nameOn())) ? 'ladder' : vsMode !== '1p' ? 'duel' : car.on ? 'car' : 'prac'; }   // 튜토리얼도 사다리에서 시작했으면(car.on) 사다리로
function homeExit(to = homeWhere()) {   // 한 단계 위로: 스토리 경기 → 사다리, 연습 경기 → 연습 화면, 대전 → 대전 화면, 사다리 → 홈
  if (!home) { hideResult(); if (careerUi && to === 'car') careerUi.showLadder(); return; }
  const live = !resultShown() && sh.state !== 'over' && !drillOn() && !(story && story.on()) && to !== 'ladder';
  if (drill && drill.on) drill.stop(false); if (tut && tut.on) tut.stop(false);
  hideResult(); if (story) story.cancel(); carHid = null; labHome = false;
  toggleHelp(false); pairEl.classList.add('hidden'); roomEl.classList.add('hidden');
  if (to === 'car' && careerUi) { home.close(); careerUi.showLadder(); return; }
  if (careerUi) careerUi.hideAll();
  home.open(to === 'ladder' ? 'main' : to, { resume: live });
}
function homeGo(k) {   // 홈에서 고름: 라켓이 없으면 QR 창(홈 위), 연결되면 이어서
  const one = k === 'car' || k === '1p' || k === 'tut' || k === 'drill';
  labHome = false;
  if (one && (vsMode !== '1p' || ONL)) setVs('1p', false);
  if (one && rkNeed(() => homeGo(k))) return;
  if (k === 'car') { home.close(); setVs('car'); return; }
  if (k === '1p') { home.close(); setVs('1p', false); const d = LS.get('pbDiff'); if (DIFF[d] && d !== diffKey) { diffKey = d; updateScoreEl(); } notice('컴퓨터와 경기', '0 : 0부터'); return; }
  if (k === 'tut' || k === 'drill') {
    if (car.on) setVs('1p', false);
    home.close(); careerUi && careerUi.hideAll(); car.p = null; carLook(); carSend(); labHome = true;
    if (k === 'drill') { if (drill) drill.start(); }
    else { const d = () => careerUi && careerUi.tutMark(); window.__pb.startTutorial(d, d); }
    return;
  }
  if (k === '2p') { setVs('2p'); if (rkNeed(() => home.close())) return; home.close(); return; }
  if (k === 'on') { home.close(); if (vsMode === 'on' && ONL) openRoom(); else setVs('on'); }
}
if (!COLLECT && !RECORD) {
  home = makeHome({ LS, menuEl: helpPanel, prog: () => careerUi ? careerUi.prog : null, DIFF, DIFF_ORDER, SPD_MIN, SPD_MAX,
    diff: () => (DIFF[LS.get('pbDiff')] ? LS.get('pbDiff') : diffKey), setDiff: k => { if (!DIFF[k]) return; LS.set('pbDiff', k); if (!CAR() && ONL !== 'guest') { diffKey = k; updateScoreEl(); } },
    spd: () => SPD, setSpd: v => { if (ONL !== 'guest') setSpeed(v); }, go: homeGo, where: homeWhere, exit: () => homeExit(),
    menuState: () => ({ car: CAR(), guest: ONL === 'guest', mp2: MP2 }), onlCode: () => (ONL ? room.code : null) });
  for (const f of [syncOverlayPause, syncModal]) new MutationObserver(f).observe(home.el, { attributes: true, attributeFilter: ['class'] });
  MODALS.push({ el: home.el, dock: true, first: () => home.el.querySelector('.mc[data-go], [data-go]') });   // 메뉴, QR 창, 사다리보다 아래
  window.__pb.home = { el: home.el, get view() { return home.view; }, on: home.on, open: home.open, close: home.close, go: homeGo, exit: homeExit, where: homeWhere };
}
{ let skip = !home || WATCH || new URLSearchParams(location.search).has('join');
  if (!skip && vsMode === 'on') { try { const sv = JSON.parse(SS.get('pbOnl') || 'null'); if (sv && NM.normCode(sv.code)) skip = true; } catch (e) {} }   // 온라인 방 새로 고침: 같은 방으로
  if (!skip) { pairEl.classList.add('hidden'); home.open('main'); }
  else {
    if (LOC2() && !bothOpen() && !RECORD) pairEl.classList.remove('hidden');
    if (careerUi && car.on && vsMode === '1p' && !WATCH && !ONL) careerUi.enter();   // 스토리 모드: 처음엔 이름, 첫 이야기, 사다리 (QR 창이 떠 있으면 그 밑에)
  } }   // 스토리 모드: 처음엔 이름, 첫 이야기, 사다리 (QR 창이 떠 있으면 그 밑에)
if (PRE.adopt) { const [pp, H] = PRE.adopt; PRE.adopt = null; adoptPeer(pp, H); }   // 모델을 받는 동안 들어온 연결·메시지
onlBoot();
requestAnimationFrame(frame);
