// 스토리 모드 (메인 모드, 코드 이름 career): 가상 선수 10명을 차례로 이기는 사다리. 모두 가상의 인물 (실존 선수, 유명인, 팀, 브랜드와 겹치지 않게)
//   데이터(PERSONAS) + 진행 저장(localStorage 'pbCareer', game3d.js의 LS 감싸개로만) + 사다리 화면 + 경기 전 소개 카드
//   난이도: 상대마다 기본 난이도(diff) + 성향(mod). game3d.js는 PM()으로 mod를 읽어 몇 곳(범실, 이동, 구질 배합, 수비, 빠른 공)에만 곱함
//   mod 값: err 범실 배율, spd 이동 속도 배율, rt 첫발 반응 더하기(초), reach 팔 길이 더하기(m), def 못 받을 확률 배율(작을수록 수비가 단단),
//     w 구질 무게 배율 {구질: 배}, oh 머리 위 공 배합 [스매시, 드롭, 클리어] (난이도 표 대신), jump 점프 스매시 확률, fast 빠른 공(킬, 푸시, 드라이브) 속도 배율,
//     aim 코스 흩어짐 배율(작을수록 정확), fat 지치는 정도 배율
//     fav 주무기 [구질, 확률]: 그 구질을 칠 수 있는 상황이면 고른 구질을 이 확률로 주무기로 바꿈 (game3d.js pmFav, 12-19 사용자 "상대들이 주무기를 더 자주")
//       clear 머리 위 공은 클리어, 낮은 공은 리프트 / drop 머리 위 공은 드롭, 네트 앞 낮은 공은 헤어핀 / smash 머리 위 공은 스매시, 네트 위로 뜬 공은 킬
//       net 네트 앞 낮은 공은 헤어핀, 머리 위 공은 드롭 / drive 가슴 높이 공과 미드 코트 어깨 위 공은 드라이브, 네트 앞 공은 푸시 / lift 낮은 공은 리프트, 머리 위 공은 클리어
export const CAREER_N = 10, CAREER_PTS = 11;
const STAGE = ['동네', '전국', '세계'];
const P = (n, name, age, stage, role, quote, style, diff, mod, look) => ({ n, id: n, name, age, stage: STAGE[stage], role, quote, style, diff, mod, look });
export const PERSONAS = [
  P(1, '박만석', 58, 0, '동네 새벽 클럽 회장', '새벽 6시 체육관 열쇠는 내가 갖고 있지', ['높고 긴 클리어', '발이 느림', '범실 많음'], 'easy',
    { err: 1.15, spd: 0.9, rt: 0.05, reach: -0.1, def: 1.4, oh: [0, 4, 96], w: { clear: 2.5, lift: 1.8, drop: 0.25, net: 0.5, push: 0.5, drive: 0.5 }, aim: 1.4, fav: ['clear', 0.6] },
    { height: 1.68, build: 'heavy', hair: 'thin_short', hairColor: '#4a4a4a', skin: 'medium', shirt: '#e8772e', trim: '#ffffff', shorts: '#2a3550', acc: ['headband'] }),
  P(2, '한유진', 21, 0, '대학 배드민턴 동아리 에이스', '드롭 하나는 자신 있어요', ['드롭', '짧은 공'], 'easy',
    { err: 1.25, spd: 0.92, rt: 0.04, def: 1.25, oh: [0, 70, 30], w: { drop: 2.2, net: 1.8, lift: 0.7 }, fav: ['drop', 0.55] },
    { height: 1.63, build: 'slim', hair: 'ponytail', hairColor: '#6b4226', skin: 'light', shirt: '#59b7e8', trim: '#ffffff', shorts: '#eeeeee', acc: [] }),
  P(3, '오태풍', 34, 0, '직장인 리그 스매시 맨', '올라오면 무조건 때린다', ['스매시 많음', '수비 약함'], 'easy',
    { err: 0.6, spd: 1.05, def: 0.8, oh: [72, 6, 22], jump: 0.25, w: { kill: 1.5, push: 1.3, block: 0.7 }, fav: ['smash', 0.55] },
    { height: 1.80, build: 'muscle', hair: 'buzz', hairColor: '#111111', skin: 'medium', shirt: '#d9363e', trim: '#1c1c22', shorts: '#1c1c22', acc: ['wristband'] }),
  P(4, '서하늘', 27, 1, '구청장배 대회 우승자', '네트 앞은 내 구역', ['헤어핀', '네트 플레이', '짧게 끊음'], 'normal',
    { err: 3.0, spd: 0.9, def: 2.6, oh: [15, 55, 30], w: { net: 2.4, drop: 1.6, lift: 0.6, clear: 0.7 }, fav: ['net', 0.7] },
    { height: 1.66, build: 'avg', hair: 'bob', hairColor: '#111111', skin: 'light', shirt: '#3cc7a6', trim: '#ffffff', shorts: '#eeeeee', acc: ['hairpin'] }),
  P(5, '강철민', 31, 1, '시 대표 선수', '한 번 더 넘기면 돼', ['수비 벽', '긴 랠리'], 'normal',
    { err: 1.3, def: 1.05, reach: 0.05, fat: 0.8, oh: [18, 27, 55], w: { lift: 1.5, clear: 1.4, block: 1.3, kill: 0.7 }, fav: ['lift', 0.45] },
    { height: 1.85, build: 'big', hair: 'crew', hairColor: '#111111', skin: 'medium', shirt: '#8a93a3', trim: '#1c1c22', shorts: '#1c1c22', acc: ['kneepad'] }),
  P(6, '윤미르', 24, 1, '실업팀 신인', '빠른 게 좋아요', ['빠른 드라이브', '푸시', '납작한 랠리'], 'normal',
    { err: 1.05, spd: 1.04, fast: 1.08, def: 0.95, oh: [20, 25, 55], w: { drive: 2.4, push: 2.0, kill: 1.3, lift: 0.6, clear: 0.7, drop: 0.6 }, fav: ['drive', 0.75] },
    { height: 1.74, build: 'slim', hair: 'fringe', hairColor: '#e6cf8f', skin: 'light', shirt: '#d8f03a', trim: '#1c1c22', shorts: '#1c1c22', acc: [] }),
  P(7, '최다온', 29, 1, '전국체전 금메달', '빈 곳은 꼭 찾아요', ['올라운더', '빈 곳 공략'], 'hard',
    { err: 3.4, spd: 0.92, def: 2.8, aim: 0.9 },
    { height: 1.70, build: 'avg', hair: 'high_ponytail', hairColor: '#111111', skin: 'medium', shirt: '#7a4fd6', trim: '#ffffff', shorts: '#eeeeee', acc: ['headband'] }),
  P(8, '마테오 리바스', 26, 2, '국제 오픈 대회 단골', '점프는 높을수록 좋지', ['점프 스매시', '강한 공격'], 'hard',
    { err: 2.2, def: 1.7, oh: [75, 15, 10], jump: 0.85, fast: 1.05, w: { kill: 1.4, push: 1.2 }, fav: ['smash', 0.5] },
    { height: 1.83, build: 'muscle', hair: 'curly', hairColor: '#3b2416', skin: 'olive', shirt: '#ffffff', trim: '#c8283a', shorts: '#c8283a', acc: ['wristband'] }),
  P(9, '타카세 린', 23, 2, '아시아 투어 신성', '다 받아 낼게요', ['빠른 발', '수비 뒤 역습'], 'hard',
    { err: 1.05, spd: 1.06, rt: -0.01, def: 0.85, reach: 0.05, w: { lift: 1.3, block: 1.2 }, fav: ['lift', 0.3] },
    { height: 1.72, build: 'slim', hair: 'middle_part', hairColor: '#111111', skin: 'light', shirt: '#1f3f8f', trim: '#ffffff', shorts: '#eeeeee', acc: [] }),
  P(10, '빅토르 헤일', 31, 2, '세계 랭킹 1위 챔피언', '마지막 문이다', ['약점 없음', '범실 아주 적음'], 'hard',
    { err: 0.7, spd: 1.08, rt: -0.01, def: 0.8, aim: 0.7, fat: 0.8 },
    { height: 1.88, build: 'big', hair: 'undercut', hairColor: '#ece3c8', skin: 'light', shirt: '#15161c', trim: '#d4a63a', shorts: '#15161c', acc: ['gold_wristband'] }),
];
export const persona = n => PERSONAS[n - 1] || null;
// 받침이 있으면 '을', 없으면 '를' (한글이 아닌 끝 글자는 '을(를)')
export const eul = name => { const c = String(name).charCodeAt(String(name).length - 1) - 0xAC00; return c >= 0 && c < 11172 ? (c % 28 ? '을' : '를') : '을(를)'; };
export const portrait = n => `assets/img/opp/${String(n).padStart(2, '0')}.webp`;
// 잠긴 카드: 초상화와 같은 자세의 실루엣 (흰색 투명 그림, CSS에서 흐리게)
export const meImg = look => look === 'm' || look === 'f' ? `assets/img/me/${look}.webp` : null;   // 스토리 모드 내 그림 (이름 정할 때 고름)
const silhouette = n => `assets/img/opp/sil${String(n).padStart(2, '0')}.webp`;

// ---- 진행 저장: { unlocked: 열린 마지막 번호(0 = 튜토리얼 전), beaten: [이긴 번호], lost: [진 적 있는 번호], tutDone, introSeen 첫 이야기, name 내 이름, look 내 그림 'm' | 'f' | null } ----
const KEY = 'pbCareer';
export function loadProg(LS) {
  let o = null; try { o = JSON.parse(LS.get(KEY) || 'null'); } catch (e) { o = null; }
  const ok = o && typeof o === 'object' && !Array.isArray(o);
  const beaten = ok && Array.isArray(o.beaten) ? [...new Set(o.beaten.filter(n => Number.isInteger(n) && n >= 1 && n <= CAREER_N))].sort((a, b) => a - b) : [];
  const tutDone = !!(ok && o.tutDone);
  let unlocked = ok && Number.isInteger(o.unlocked) ? Math.min(CAREER_N, Math.max(0, o.unlocked)) : 0;
  unlocked = Math.max(unlocked, tutDone ? 1 : 0, ...beaten.map(n => Math.min(CAREER_N, n + 1)));
  const lost = ok && Array.isArray(o.lost) ? [...new Set(o.lost.filter(n => Number.isInteger(n) && n >= 1 && n <= CAREER_N))] : [];
  const name = ok && typeof o.name === 'string' ? o.name.slice(0, NAME_MAX) : null;
  const look = ok && (o.look === 'm' || o.look === 'f') ? o.look : null;
  return { unlocked, beaten, lost, tutDone, introSeen: !!(ok && o.introSeen), name, look };
}
export const saveProg = (LS, p) => LS.set(KEY, JSON.stringify({ unlocked: p.unlocked, beaten: p.beaten, lost: p.lost, tutDone: p.tutDone, introSeen: p.introSeen, name: p.name, look: p.look }));
export const NAME_MAX = 8;

const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// 초상: 그림(assets/img/opp/NN.webp)이 없으면 실루엣 + 이름 첫 글자
const SIL = '<svg class="sil" viewBox="0 0 60 80" aria-hidden="true"><circle cx="30" cy="27" r="13"/><path d="M6 80c0-17 10-30 24-30s24 13 24 30z"/></svg>';
export function faceHtml(p, locked = false) {
  return locked ? `<span class="face lk"><img class="sh" alt="" src="${silhouette(p.n)}" loading="lazy"><b class="ini">?</b></span>`
    : `<span class="face">${SIL}<b class="ini">${esc(p.name[0])}</b><img alt="" src="${portrait(p.n)}" loading="lazy"></span>`;
}
// 그림을 받으면 실루엣 위에 덮고, 못 받으면 그대로 둠
export function wireFaces(root) { root.querySelectorAll('.face img').forEach(im => { const on = () => im.classList.add('vis'); if (im.complete && im.naturalWidth) on(); else { im.addEventListener('load', on, { once: true }); im.addEventListener('error', () => im.remove(), { once: true }); } }); }

const CSS = `
div.car { position: fixed; inset: 0; z-index: 5; overflow-y: auto; overflow-x: hidden; font-family: var(--bc-kr); color: var(--ink);
  background: radial-gradient(ellipse at 28% 30%, rgba(22,40,92,.92), rgba(4,6,12,.97) 70%); }
div.car .sl { position: fixed; top: -10%; bottom: -10%; transform: skewX(-18deg); pointer-events: none; }
div.car .sl.a { left: 58%; width: 9%; background: rgba(61,111,214,.13); } div.car .sl.b { left: 69%; width: 1.2%; background: rgba(61,111,214,.3); }
div.car .in { position: relative; box-sizing: border-box; max-width: 1400px; min-height: 100%; margin: 0 auto; padding: clamp(70px, 9vh, 96px) clamp(18px, 3.6vw, 56px) clamp(18px, 4vh, 40px); display: flex; flex-direction: column; gap: clamp(12px, 2.4vh, 24px); animation: eaIn .4s cubic-bezier(.2,.8,.2,1); }
div.car .kick { display: flex; align-items: center; gap: 10px; font: 800 15px var(--bc-kr); color: var(--dim); }
div.car .kick i { width: 40px; height: 5px; background: var(--hot); transform: skewX(-30deg); flex: none; }
div.car h2 { margin: 6px 0 0; font: italic 900 clamp(46px, 6.4vw, 84px)/.95 var(--bc-kr); letter-spacing: -.06em; transform: skewX(-7deg); padding: .04em .2em 4px 2px; color: #fff; }
div.car .hd { display: flex; align-items: flex-end; justify-content: space-between; gap: 18px; flex-wrap: wrap; }
div.car .hd p { margin: 8px 0 0; font: 700 17px/1.45 var(--bc-kr); color: var(--dim); }
div.car .prog { display: flex; align-items: baseline; gap: 8px; font-weight: 800; color: var(--dim); font-size: 15px; }
div.car .prog b { font: italic 900 46px/1 var(--bc-num); color: #fff; } div.car .prog em { font: italic 800 24px var(--bc-num); color: var(--dim); }
div.car .tut { display: flex; align-items: center; gap: 14px 18px; flex-wrap: wrap; padding: 14px 18px 14px 22px; background: rgba(16,21,36,.9); border-left: 5px solid var(--op); }
div.car .tut .tx { flex: 1 1 260px; } div.car .tut .tx b { display: block; font: italic 900 22px var(--bc-kr); letter-spacing: -.03em; color: #fff; } div.car .tut .tx small { font: 700 15px var(--bc-kr); color: var(--dim); }
div.car .grp { display: grid; grid-template-columns: 3fr 4fr 3fr; gap: 14px; }
div.car .grp > div { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
div.car .row { display: grid; gap: 8px; }
div.car .cd { position: relative; display: flex; flex-direction: column; min-width: 0; padding: 0 0 10px; border: 0; background: rgba(16,21,36,.9); color: #fff; text-align: left; font-family: var(--bc-kr); cursor: pointer; clip-path: polygon(0 0, 100% 0, 100% calc(100% - 14px), calc(100% - 14px) 100%, 0 100%); transition: transform .15s, background .15s; }
div.car .cd::before { content: ''; position: absolute; left: 0; right: 0; top: 0; height: 4px; background: var(--me); z-index: 2; }
div.car .cd:not([disabled]):hover, div.car .cd:focus-visible { transform: translateY(-3px); background: rgba(30,40,66,.95); }
div.car .cd:focus-visible { outline: 3px solid var(--me-hi); outline-offset: -3px; }
div.car .cd[disabled] { cursor: default; background: rgba(10,13,22,.8); color: rgba(255,255,255,.5); }
div.car .cd .no { position: absolute; left: 8px; top: 10px; z-index: 2; font: italic 900 22px/1 var(--bc-num); color: #fff; text-shadow: 0 2px 8px rgba(0,0,0,.6); }
div.car .cd[disabled]::before { background: rgba(255,255,255,.15); }
div.car .cd.won::before { background: var(--op); }
div.car .cd .ok { position: absolute; left: 8px; bottom: 8px; z-index: 2; display: flex; align-items: center; gap: 4px; padding: 2px 9px 2px 7px; background: var(--op); color: #0f1b33; font: 900 12px var(--bc-kr); clip-path: polygon(4px 0, 100% 0, calc(100% - 4px) 100%, 0 100%); }
div.car .face { position: relative; display: block; aspect-ratio: 4 / 5; overflow: hidden; background: linear-gradient(180deg, #24304f, #121828); }
div.car .face .sil { position: absolute; left: 12%; right: 12%; bottom: 0; width: 76%; fill: rgba(255,255,255,.16); }
div.car .face .ini { position: absolute; left: 0; right: 0; top: 38%; text-align: center; font: 900 clamp(24px, 2.6vw, 38px)/1 var(--bc-kr); color: rgba(255,255,255,.85); }
div.car .face img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: center 20%; opacity: 0; transition: opacity .3s; }
div.car .face img.vis { opacity: 1; }
div.car .face.lk { background: repeating-linear-gradient(-60deg, rgba(255,255,255,.04) 0 6px, transparent 6px 12px), #0d111c; }
div.car .face.lk .ini { color: rgba(255,255,255,.3); }
div.car .face img.sh.vis { opacity: .22; }
div.car .cd .nm { margin: 9px 10px 0; font: 900 clamp(14px, 1.25vw, 18px)/1.15 var(--bc-kr); letter-spacing: -.03em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
div.car .cd .rl { margin: 3px 10px 0; font: 700 13px/1.3 var(--bc-kr); color: var(--dim); min-height: 2.6em; }
div.car .ft { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: auto; padding-top: 6px; }
div.car .btn { display: inline-flex; align-items: center; gap: 10px; min-height: 48px; padding: 0 26px; border: 0; background: rgba(255,255,255,.12); color: #fff; font: 800 16px var(--bc-kr); cursor: pointer; clip-path: polygon(12px 0, 100% 0, calc(100% - 12px) 100%, 0 100%); }
div.car .btn:hover { background: rgba(255,255,255,.18); }
div.car .btn.pri { min-height: 64px; padding: 0 36px 0 30px; background: #fff; color: #0a0e18; font: italic 900 24px var(--bc-kr); letter-spacing: -.04em; clip-path: polygon(18px 0, 100% 0, calc(100% - 18px) 100%, 0 100%); }
div.car .btn.pri:hover { background: #eef2fb; }
div.car .btn.sm { min-height: 44px; }
div.car .btn:focus-visible { outline: 3px solid var(--me-hi); outline-offset: -3px; clip-path: none; }
/* 내 이름 정하기 */
#carName .in { justify-content: center; max-width: 760px; }
#carName label { display: block; margin-top: 18px; font: 700 16px var(--bc-kr); color: var(--dim); }
#carName input { display: block; width: 100%; box-sizing: border-box; margin-top: 8px; height: 72px; padding: 0 22px; border: 0; border-left: 6px solid var(--me); background: rgba(16,21,36,.95); color: #fff; font: italic 900 36px var(--bc-kr); letter-spacing: -.03em; outline: none; }
#carName input:focus { border-left-color: var(--op); box-shadow: inset 0 -3px 0 var(--me-hi); }
#carName .ft { margin-top: 22px; }
#carName .lkq { margin: 18px 0 0; font: 700 16px var(--bc-kr); color: var(--dim); }
#carName .lk { display: flex; gap: 14px; margin-top: 8px; }
#carName .lk button { position: relative; width: 120px; aspect-ratio: 1; padding: 0; border: 0; background: #121828; cursor: pointer; overflow: hidden; opacity: .5; box-shadow: inset 0 0 0 3px transparent; clip-path: polygon(0 0, 100% 0, 100% calc(100% - 14px), calc(100% - 14px) 100%, 0 100%); transition: opacity .15s; }
#carName .lk button img { width: 100%; height: 100%; object-fit: cover; object-position: center 15%; display: block; }
#carName .lk button:hover { opacity: .8; }
#carName .lk button[aria-checked="true"] { opacity: 1; }
#carName .lk button[aria-checked="true"]::after { content: ''; position: absolute; inset: 0; box-shadow: inset 0 -6px 0 var(--op); }
#carName .lk button:focus-visible { outline: 3px solid var(--me-hi); outline-offset: -3px; }
div.car .me2 { display: flex; align-items: center; gap: 10px; margin-top: 12px; font: 700 15px var(--bc-kr); color: var(--dim); }
div.car .me2 b { padding: 2px 14px 2px 10px; background: var(--me); color: #fff; font: 900 15px var(--bc-kr); clip-path: polygon(0 0, 100% 0, calc(100% - 8px) 100%, 0 100%); }
div.car .me2 button { min-height: 36px; padding: 0 16px; border: 0; background: rgba(255,255,255,.12); color: #fff; font: 800 14px var(--bc-kr); cursor: pointer; clip-path: polygon(8px 0, 100% 0, calc(100% - 8px) 100%, 0 100%); }
div.car .me2 button:hover { background: rgba(255,255,255,.18); }
div.car .me2 button:focus-visible { outline: 3px solid var(--me-hi); outline-offset: -3px; clip-path: none; }
@media (max-width: 900px) { div.car .grp { grid-template-columns: 1fr; } div.car .row { grid-template-columns: repeat(5, minmax(0, 1fr)) !important; } }
@media (max-height: 760px) and (min-width: 901px) { div.car .in { padding-top: 64px; gap: 12px; } div.car h2 { font-size: 52px; } div.car .face { aspect-ratio: 1 / 1; } div.car .cd .rl { min-height: 0; } }
@media (min-width: 1600px) and (min-height: 900px) { div.car .in { zoom: 1.15; } }
@media (prefers-reduced-motion: reduce) { div.car .in { animation: none; } div.car .cd { transition: none; } }
`;

// G: { LS, onPick(p) 이 상대와 경기(대사부터), onFree() 홈으로, startTutorial(done, skip) 있으면 튜토리얼, playIntro(done) 첫 이야기, clean(글) 이름 다듬기 }
export function makeCareer(G) {
  if (!document.getElementById('carCss')) { const st = document.createElement('style'); st.id = 'carCss'; st.textContent = CSS; document.head.append(st); }
  let prog = loadProg(G.LS);
  const save = () => saveProg(G.LS, prog);
  const mk = (id, label) => { const e = document.createElement('div'); e.id = id; e.className = 'car hidden'; e.setAttribute('role', 'dialog'); e.setAttribute('aria-modal', 'true'); e.setAttribute('aria-label', label); document.body.append(e); return e; };
  const ladder = mk('carLadder', '스토리 모드'), nameEl = mk('carName', '내 이름');
  const isBeaten = n => prog.beaten.includes(n), isOpen = n => n <= prog.unlocked;
  const myName = () => prog.name || '나';

  function renderLadder() {
    const won = prog.beaten.length;
    const card = p => {
      const open = isOpen(p.n), b = isBeaten(p.n);
      return `<button type="button" class="cd${b ? ' won' : ''}" data-n="${p.n}"${open ? '' : ' disabled'} aria-label="${open ? `${p.n}번 ${esc(p.name)}${b ? ', 완료' : ''}` : `${p.n}번 잠김`}">
        <span class="no">${p.n}</span>${b ? faceHtml(p, false).replace(/<\/span>$/, '<span class="ok">✓ 완료</span></span>') : faceHtml(p, !open)}
        <span class="nm">${open ? esc(p.name) : '??'}</span><span class="rl">${open ? esc(p.role) : '잠김'}</span></button>`;
    };
    const grp = (s, a, b) => `<div role="group" aria-label="${s}"><div class="row" style="grid-template-columns:repeat(${b - a + 1},minmax(0,1fr))">${PERSONAS.slice(a - 1, b).map(card).join('')}</div></div>`;
    ladder.innerHTML = `<div class="sl a"></div><div class="sl b"></div><div class="in">
      <div class="hd"><div><h2>스토리 모드</h2>
        <p>가상 선수 10명을 차례로 이겨요. 상대마다 11점 1게임이에요.</p>
        <div class="me2"><span>내 이름</span><b></b><button type="button" data-a="name">이름 바꾸기</button></div></div>
        <div class="prog"><span>이긴 상대</span><b>${won}</b><em>/ ${CAREER_N}</em></div></div>
      ${prog.tutDone ? '' : `<div class="tut"><div class="tx"><b>처음이라면 튜토리얼부터</b><small>라켓 휘두르는 법을 익혀요</small></div>
        <button type="button" class="btn pri" data-a="tut">튜토리얼 시작</button><button type="button" class="btn sm" data-a="skip">건너뛰기</button></div>`}
      <div class="grp">${grp('동네', 1, 3)}${grp('전국', 4, 7)}${grp('세계', 8, 10)}</div>
      <div class="ft"><button type="button" class="btn sm" data-a="free">홈으로</button></div></div>`;
    ladder.querySelector('.me2 b').textContent = myName();
    wireFaces(ladder);
  }
  ladder.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    act(b.dataset.n ? +b.dataset.n : b.dataset.a);
  });
  // 사다리 버튼 (번호 = 그 상대). 경기, 튜토리얼로 가는 것은 라켓부터: 없으면 QR 창(G.need), 연결되면 이어서
  function act(a) {
    if (a !== 'free' && a !== 'name' && G.need && G.need(() => { if (!ladder.classList.contains('hidden')) act(a); })) return;
    if (typeof a === 'number') { pick(persona(a)); return; }
    if (a === 'tut') { hideLadder(); if (!(G.startTutorial && G.startTutorial(tutDone, tutDone))) tutDone(); }   // 튜토리얼이 아직 없으면 끝낸 것으로
    else if (a === 'skip') tutDone();
    else if (a === 'free') { hideLadder(); G.onFree(); }
    else if (a === 'name') showName(showLadder);
  }
  function tutDone() {   // 튜토리얼을 마치거나 건너뜀 → 1번 열림, 바로 1번
    prog.tutDone = true; prog.unlocked = Math.max(prog.unlocked, 1); save();
    pick(persona(1));
  }
  function showLadder() { prog = loadProg(G.LS); renderLadder(); nameEl.classList.add('hidden'); ladder.classList.remove('hidden'); ladder.scrollTop = 0; }
  function hideLadder() { ladder.classList.add('hidden'); }
  // 스토리 모드로 들어옴: 이름이 없으면 이름부터, 처음이면 첫 이야기, 그다음 사다리
  function enter() {
    prog = loadProg(G.LS);
    if (prog.name === null) showName(enter);
    else if (!prog.introSeen) {   // 첫 이야기도 라켓부터: 없으면 이름 카드 위에 QR 창, 연결되면 이어서
      if (G.need && G.need(enter)) { if (nameEl.classList.contains('hidden')) showName(enter); return; }
      prog.introSeen = true; save(); hideAll(); G.playIntro(showLadder);
    }
    else showLadder();
  }
  // 내 이름 (최대 8자, 채팅과 같은 글 다듬기). 비우면 '나'
  function showName(then) {
    nameEl.innerHTML = `<div class="sl a"></div><div class="sl b"></div><div class="in"><div class="kick"><i></i><span>스토리 모드</span></div><h2>이름이 뭐예요?</h2>
      <label for="carNameIn">대사와 점수판에 나와요. ${NAME_MAX}자까지 돼요</label><input id="carNameIn" maxlength="${NAME_MAX * 2}" autocomplete="off" spellcheck="false" placeholder="나">
      <p class="lkq" id="carLkQ">대사에 나올 내 그림을 골라요</p><div class="lk" role="radiogroup" aria-labelledby="carLkQ">${['m', 'f'].map(k => `<button type="button" role="radio" data-k="${k}" aria-label="${k === 'm' ? '남자' : '여자'}"><img alt="" src="${meImg(k)}"></button>`).join('')}</div>
      <div class="ft"><button type="button" class="btn pri" data-a="ok">이 이름으로</button></div></div>`;
    const inp = nameEl.querySelector('input'); inp.value = prog.name || '나';
    let look = prog.look;
    const okBtn = nameEl.querySelector('[data-a="ok"]');
    const marks = () => { nameEl.querySelectorAll('.lk button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.k === look))); okBtn.disabled = !look; };
    nameEl.querySelectorAll('.lk button').forEach(b => b.addEventListener('click', () => { look = b.dataset.k; marks(); })); marks();
    const ok = () => { if (!look) return; const v = Array.from(G.clean(inp.value)).slice(0, NAME_MAX).join('').trim(); prog.name = v || '나'; prog.look = look; save(); G.onName && G.onName(prog.name); then(); };   // 이름 카드는 then이 닫음 (라켓이 없으면 QR 창 밑에 남음)
    nameEl.querySelector('[data-a="ok"]').addEventListener('click', ok);
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ok(); } });
    ladder.classList.add('hidden'); nameEl.classList.remove('hidden');
    setTimeout(() => { inp.focus(); inp.select(); }, 30);
  }
  function pick(p) {
    if (!p || !isOpen(p.n)) { showLadder(); return; }
    hideAll(); G.onPick(p);
  }
  function hideAll() { ladder.classList.add('hidden'); nameEl.classList.add('hidden'); }

  // 경기가 끝남: 이기면 저장하고 다음 상대를 엶, 지면 '진 적 있음'(다음엔 again 대사). 결과 화면에 넘길 정보
  function finish(n, win) {
    const p = persona(n), nx = persona(n + 1);
    const fresh = win && !isBeaten(n);
    if (win) { if (!prog.beaten.includes(n)) prog.beaten.push(n); prog.beaten.sort((a, b) => a - b); prog.unlocked = Math.max(prog.unlocked, Math.min(CAREER_N, n + 1)); }
    else if (!prog.lost.includes(n)) prog.lost.push(n);
    save();
    return { win, n, of: CAREER_N, name: p.name, next: win && nx ? { n: nx.n, name: nx.name, stage: nx.stage, role: nx.role, quote: nx.quote, img: portrait(nx.n), fresh } : null, last: win && !nx, all: prog.beaten.length };
  }
  return {
    get prog() { return prog; }, myName, meImg: () => meImg(prog.look), enter, showLadder, hideLadder, showName, pick, finish, hideAll, act,
    tutMark: () => { prog.tutDone = true; prog.unlocked = Math.max(prog.unlocked, 1); save(); },
    lostTo: n => prog.lost.includes(n) && !isBeaten(n),
    ladderEl: ladder, nameEl,
    ladderOn: () => !ladder.classList.contains('hidden'), nameOn: () => !nameEl.classList.contains('hidden'),
    reload: () => { prog = loadProg(G.LS); },
  };
}
