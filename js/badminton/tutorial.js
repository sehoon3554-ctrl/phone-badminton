// 튜토리얼 (처음 하는 사람): 8단계로 치는 법을 배움. 준비 → 서브 → 클리어 → 드롭 → 스매시 → 헤어핀 → 리프트 → 좌우 방향
//   단계마다 설명 카드(휘두르면 시작) → 원 색 보여 주기(필요한 단계만) → 공 받기. 3번 성공하면 통과, 8번 해도 못 하면 '다음으로'를 띄움
//   공 보내기, 원 색, 판정은 라켓 시험(drill.js)과 같은 것을 씀 (makeFeeder). 게임(js/game3d.js)이 넘겨 준 G로만 경기 상태를 만짐
//   라켓 화면에도 같은 카드와 결과를 보냄 ({t:'tut'}, 모양과 검사는 netmsg.js cleanTut). 라켓의 건너뛰기, 다음으로는 cleanTutUp
//   레슨 (연습 모드의 '레슨'): 같은 엔진으로 기술 하나만 끝없이. 홈이 want(기술, 끝나면 할 일)를 걸어 두고 튜토리얼 시작 길(G.go('tut'))로 들어오면
//   start가 그것을 보고 레슨으로 시작함 (2분 안에만). 설명 카드 → 공 받기 반복, 성공과 시도 수만 셈. '그만하기'로 나감 (라켓에선 skip)
import { TUT_IDS, TUT_L, TUT_ASK, TUT_ASK_SUB, TUT_WHY, cleanTutUp, LES_IDS, lesText } from './netmsg.js?v=20261214t34';
import { makeFeeder, FEED } from './drill.js?v=20261214t34';

// fo: 보내는 공(over 높은 공 = 초록, under 네트 앞 낮은 공 = 주황), tech: 성공으로 치는 기술, asks: 성공할 때마다 바뀌는 지시
const LESSONS = [
  { id: 'ready', need: 2, kind: 'free' },
  { id: 'serve', need: 2, kind: 'serve', asks: ['sshort', 'slong'], les: ['short', 'long', 'fshort', 'flong'] },   // 12-14 사용자: 튜토리얼은 숏, 롱 한 번씩만 (포핸드, 백핸드 한 번씩은 뺌). les: 레슨은 그대로 백핸드 숏, 롱, 포핸드 숏, 롱
  { id: 'clear', need: 3, kind: 'rally', fo: 'over', tech: 'clear', demo: true },
  { id: 'drop', need: 3, kind: 'rally', fo: 'over', tech: 'drop' },
  { id: 'smash', need: 3, kind: 'rally', fo: 'over', tech: 'smash' },
  { id: 'hairpin', need: 3, kind: 'rally', fo: 'under', tech: 'hairpin', demo: true },
  { id: 'lift', need: 3, kind: 'rally', fo: 'under', tech: 'lift' },
  { id: 'dir', need: 3, kind: 'rally', fo: 'over', tech: 'clear', asks: ['cross', 'straight', 'cross'], tgt: true },
];
// 레슨에만 있는 공: 드라이브 (가슴 높이로 빠르게). 피더(drill.js)의 높은 공, 낮은 공과 달리 여기서 직접 고르고 보냄
const LES_EXTRA = { drive: { id: 'drive', need: Infinity, kind: 'rally', fo: 'mid', tech: 'drive' } };
//   [상대 자리 x, 치는 높이, 떨어질 x, 첫 속도]. 홈(2.7, 0)에서 앞으로 나가 1.1~1.5m 높이(주황 원)에서 닿는 것을 차례로 찾음 (12-13 실측 0.6~0.7초)
const MID_TRY = [[10.8, 1.0, 3.0, 14], [10.8, 1.0, 3.4, 12], [10.8, 1.0, 2.6, 14], [9.6, 1.4, 3.0, 12], [9.6, 1.0, 3.4, 10], [8.6, 1.4, 3.0, 10]];
const MID_Y = [1.12, 1.5];
const WANT_MS = 120000;   // 홈에서 고른 레슨을 기다리는 시간 (라켓 연결 QR 창을 거치는 동안)
const MORE_AT = 8;   // 이만큼 해도 통과 못 하면 '다음으로'
const EX_MIN = 1.2, CARD_T = 1.2, CARD_MAX = 4.0, GAP_T = 1.5, PASS_T = 2.2, AFTER_HIT = 1.4, BALL_MAX = 6, SRV_MAX = 3, DONE_MIN = 1.5;
// 바란 기술 → 실제로 나온 기술 → 이유
const WHY_TECH = {
  clear: { smash: 'toSmash', drop: 'toDrop' }, drop: { clear: 'hardClear', smash: 'toSmash' }, smash: { clear: 'softClear', drop: 'toDrop' },
  hairpin: { lift: 'toLift', drop: 'other' }, lift: { hairpin: 'toHairpin' }, drive: { push: 'toPush', kill: 'midDown', smash: 'midDown' },
};
const TECH_NM = { clear: '클리어', drop: '드롭', smash: '스매시', hairpin: '헤어핀', lift: '리프트', drive: '드라이브', shortServe: '숏 서브', longServe: '롱 서브' };

const CSS = `
body.tut #score, body.tut #serveHint { visibility: hidden; }
#tut { position: fixed; inset: 0; z-index: 7; pointer-events: none; word-break: keep-all; font-family: var(--bc-kr, system-ui, sans-serif); color: #f3f5fa; }
#tut .cd { position: absolute; top: 16px; left: 50%; transform: translateX(-50%); box-sizing: border-box; width: min(660px, 66vw); padding: 14px 44px 18px 36px;
  background: linear-gradient(100deg, rgba(8,11,20,.95), rgba(14,22,46,.94)); box-shadow: inset 7px 0 0 #2ad07c, 0 14px 40px rgba(0,0,0,.45); clip-path: polygon(22px 0, 100% 0, calc(100% - 22px) 100%, 0 100%); }
#tut .cd.in { animation: tuIn .35s cubic-bezier(.2,.8,.2,1) both; }
@keyframes tuIn { from { transform: translateX(calc(-50% - 30px)); opacity: 0; } to { transform: translateX(-50%); opacity: 1; } }
#tut .kk { display: flex; align-items: center; gap: 12px; font: 800 15px var(--bc-kr); color: rgba(220,228,245,.8); }
#tut .kk b { color: #fff; }
#tut .kk .n { font: italic 800 18px var(--bc-num, sans-serif); color: #fff; letter-spacing: .02em; }
#tut .kk .pg { display: flex; gap: 3px; flex: 1; height: 6px; max-width: 260px; margin-left: auto; }
#tut .kk .pg i { flex: 1; background: rgba(255,255,255,.14); transform: skewX(-30deg); }
#tut .kk .pg i.d { background: #2ad07c; } #tut .kk .pg i.s { background: rgba(255,209,102,.7); } #tut .kk .pg i.c { background: #fff; }
#tut .hd { margin-top: 6px; font: italic 900 clamp(40px, 4.6vw, 58px)/1.05 var(--bc-kr); letter-spacing: -.04em; }
#tut .hd.ok { color: #2ad07c; }
#tut .ln { margin-top: 8px; font: 800 clamp(20px, 2vw, 25px)/1.4 var(--bc-kr); color: #f3f5fa; }
#tut .rw { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 12px; }
#tut .ch { display: inline-flex; align-items: center; gap: 10px; min-height: 40px; padding: 0 18px; background: rgba(255,255,255,.08); font: 800 19px var(--bc-kr); clip-path: polygon(8px 0, 100% 0, calc(100% - 8px) 100%, 0 100%); }
#tut .ch small { font: 700 15px var(--bc-kr); color: rgba(220,228,245,.75); }
#tut .ch i { width: 16px; height: 16px; border-radius: 50%; flex: none; }
#tut .ch.g i { background: #7dff9a; } #tut .ch.o i { background: #ff8a2a; } #tut .ch.tg i { border: 4px solid #ff2d3d; box-sizing: border-box; }
#tut .ask { display: inline-flex; align-items: baseline; gap: 14px; margin-top: 12px; padding: 6px 22px 8px; background: #fff; color: #0a0e18; font: italic 900 34px var(--bc-kr); letter-spacing: -.03em; clip-path: polygon(12px 0, 100% 0, calc(100% - 12px) 100%, 0 100%); }
#tut .ask small { font: 800 19px var(--bc-kr); font-style: normal; color: #39425a; letter-spacing: 0; }
#tut .pr { display: flex; align-items: center; gap: 10px; margin-top: 14px; font: 800 20px var(--bc-kr); }
#tut .pr i { width: 30px; height: 12px; background: rgba(255,255,255,.16); transform: skewX(-30deg); }
#tut .pr i.on { background: #2ad07c; }
#tut .pr span { margin-left: 6px; } #tut .pr small { margin-left: auto; font: 700 16px var(--bc-kr); color: rgba(220,228,245,.7); }
#tut .lc { display: flex; align-items: baseline; gap: 18px; margin-top: 12px; }
#tut .lc b { font: italic 900 44px/1 var(--bc-num, sans-serif); color: #2ad07c; }
#tut .lc b small { margin-left: 8px; font: 800 18px var(--bc-kr); font-style: normal; color: #f3f5fa; }
#tut .lc span { font: 700 17px var(--bc-kr); color: rgba(220,228,245,.75); }
#tut .ch.m i { background: #ff8a2a; box-shadow: 0 0 0 3px rgba(255,255,255,.35); }
#tut .fb { margin-top: 12px; min-height: 0; }
#tut .fb:empty { display: none; }
#tut .fb b { display: block; font: italic 900 40px/1.1 var(--bc-kr); letter-spacing: -.03em; }
#tut .fb.y b { color: #2ad07c; } #tut .fb.x b { color: #ff6b4f; }
#tut .fb span { display: block; margin-top: 4px; font: 800 22px/1.35 var(--bc-kr); color: #f3f5fa; }
#tut .fb.on { animation: tuIn2 .25s ease both; }
@keyframes tuIn2 { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: none; } }
#tut .go { margin-top: 14px; font: 800 22px var(--bc-kr); color: #ffd166; }
#tut .go::before { content: ''; display: inline-block; width: 28px; height: 7px; margin-right: 12px; vertical-align: middle; background: #2ad07c; transform: skewX(-30deg); }
#tut .nx { display: flex; align-items: center; gap: 14px; margin-top: 14px; }
#tut .nx span { font: 700 17px var(--bc-kr); color: rgba(220,228,245,.8); }
#tut button { pointer-events: auto; border: 0; cursor: pointer; font-family: var(--bc-kr); }
#tut .nx button, #tut .cf button, #tut .dn button { min-height: 52px; padding: 0 28px; background: #fff; color: #0a0e18; font: italic 900 20px var(--bc-kr); clip-path: polygon(12px 0, 100% 0, calc(100% - 12px) 100%, 0 100%); }
#tut .quit { position: absolute; left: 22px; top: 18px; min-height: 48px; padding: 0 24px; background: rgba(8,11,20,.86); color: #f3f5fa; font: 800 16px var(--bc-kr); clip-path: polygon(8px 0, 100% 0, calc(100% - 8px) 100%, 0 100%); }
#tut .quit:hover { background: rgba(40,50,80,.95); }
/* 12-13 사용자: 건너뛰기는 메뉴 아래 하나만 (스토리 대사의 건너뛰기와 같은 자리, 대사가 떠 있으면 그쪽만) */
#tut .quit { left: auto; right: clamp(16px, 3vw, 40px); top: clamp(70px, 11vh, 110px); }
body:has(#story:not(.hidden)) #tut .quit { display: none; }
#tut .cf { position: absolute; inset: 0; display: grid; place-items: center; pointer-events: auto; background: rgba(3,5,10,.6); }
#tut .cf > div { padding: 26px 34px 28px; background: rgba(12,17,32,.97); border-top: 5px solid #ffd166; }
#tut .cf h2 { margin: 0 0 6px; font: italic 900 34px var(--bc-kr); letter-spacing: -.03em; }
#tut .cf p { margin: 0 0 18px; font: 700 18px/1.45 var(--bc-kr); color: rgba(220,228,245,.85); }
#tut .cf .bt, #tut .dn .bt { display: flex; gap: 12px; flex-wrap: wrap; }
#tut button.gh { background: rgba(255,255,255,.12); color: #fff; }
#tut button:hover { filter: brightness(1.12); }
#tut button:focus-visible { outline: 3px solid #6f97ff; outline-offset: -3px; clip-path: none; }
#tut .dn { position: absolute; inset: 0; pointer-events: auto; overflow-y: auto; display: grid; place-items: center; background: radial-gradient(ellipse at 28% 38%, rgba(18,60,50,.62), rgba(3,5,10,.94) 70%); }
#tut .dn .in { box-sizing: border-box; width: min(900px, 92vw); padding: 28px 0; }
#tut .dn h1 { margin: 8px 0 4px; font: italic 900 clamp(48px, 6vw, 78px)/1 var(--bc-kr); letter-spacing: -.05em; }
#tut .dn .sb { font: 800 22px/1.4 var(--bc-kr); color: rgba(220,228,245,.85); }
#tut .dn ol { list-style: none; margin: 22px 0 26px; padding: 0; display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
#tut .dn li { padding: 12px 14px; background: rgba(16,21,36,.9); border-top: 4px solid #2ad07c; font: 800 19px var(--bc-kr); }
#tut .dn li small { display: block; margin-top: 2px; font: 700 14px var(--bc-kr); color: rgba(220,228,245,.65); }
#tut .dn li.s { border-top-color: #ffd166; }
#tut .dn .hint { margin-top: 14px; font: 700 16px var(--bc-kr); color: rgba(220,228,245,.7); }
@media (max-width: 900px) { #tut .dn ol { grid-template-columns: repeat(2, 1fr); } }
@media (min-width: 1600px) { #tut .cd, #tut .dn .in, #tut .cf > div { zoom: 1.25; } }
@media (prefers-reduced-motion: reduce) { #tut .cd.in, #tut .fb.on { animation: none; } }   /* 움직임 줄이기: 카드와 판정 글은 밀려 들어오지 않고 바로 */
#tutGo { display: grid; gap: 3px; width: 100%; min-height: 52px; margin: -8px 0 18px; padding: 8px 14px; box-sizing: border-box; border: 0; border-left: 3px solid #6f97ff; background: rgba(61,111,214,.14); color: #f3f5fa; text-align: left; cursor: pointer; font-family: var(--bc-kr); }
#tutGo b { font: 800 15px var(--bc-kr); }
#tutGo small { font: 600 13px/1.35 var(--bc-kr); color: rgba(220,228,245,.78); }
#tutGo:hover:not(:disabled) { background: rgba(61,111,214,.26); }
#tutGo:disabled { cursor: default; border-left-color: rgba(255,255,255,.2); background: rgba(255,255,255,.04); }
#tutGo:disabled b { color: rgba(243,245,250,.5); }
#tutGo:focus-visible { outline: 2px solid #6f97ff; outline-offset: 2px; }
`;

const el = (tag, cls, text, kids) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; if (kids) e.append(...kids.filter(Boolean)); return e; };
const btn = (t, cls, f) => { const b = el('button', cls, t); b.type = 'button'; b.addEventListener('click', f); return b; };

export function makeTutorial(G) {
  if (!document.getElementById('tutCss')) { const st = document.createElement('style'); st.id = 'tutCss'; st.textContent = CSS; document.head.append(st); }
  const root = el('div', 'hidden'); root.id = 'tut'; root.setAttribute('role', 'region'); root.setAttribute('aria-label', '튜토리얼');
  document.body.append(root);
  const K = makeFeeder(G);
  const S = { on: false, li: 0, phase: null, t: 0, ok: 0, n: 0, more: false, res: [], cur: null, cbDone: null, cbSkip: null, conf: false, fb: null, lo: null, onEnd: null, want: null, mix: null };
  // S.mix (혼합 레슨): { ids 고른 기술들, hist 지난 공 기술, srvN 서브 순서, ask 이번 서브 지시, by {기술: {ok, n}} }. 공마다 S.lo를 그 공의 기술로 바꿈
  let fbEl = null;
  const L = () => S.lo || LESSONS[S.li];   // S.lo: 레슨 중이면 고른 기술 하나
  const ask = () => { const l = L(); if (S.mix && l.kind === 'serve') return S.mix.ask; return l.asks ? l.asks[S.lo ? S.ok % l.asks.length : Math.min(S.ok, l.asks.length - 1)] : null; };
  const loFor = id => { if (LES_EXTRA[id]) return LES_EXTRA[id]; const l = LESSONS.find(x => x.id === id); return { ...l, asks: l.les || l.asks, need: Infinity, demo: false }; };
  // 혼합: 다음 공의 기술 (고른 것 중 무작위, 같은 기술 세 번 연속은 안 함)
  function mixPick() {
    const m = S.mix, h = m.hist, n = h.length;
    const ok = m.ids.filter(id => m.ids.length < 2 || !(n >= 2 && h[n - 1] === id && h[n - 2] === id));
    const id = ok[Math.floor(Math.random() * ok.length)];
    h.push(id); if (h.length > 8) h.shift();
    S.lo = loFor(id);
    if (S.lo.kind === 'serve') m.ask = S.lo.asks[m.srvN++ % S.lo.asks.length];
  }
  const txt = id => (S.lo ? lesText(id) : TUT_L[id]);

  // ---------- 메뉴 입구: '라켓 시험' 바로 아래 (다시 해 볼 수 있게) ----------
  if (!document.getElementById('tutGo')) {   // 메뉴 '연습'에 이미 튜토리얼 버튼이 있으면(스토리 모드, game3d.js) 따로 만들지 않음
  const menuBtn = el('button', null, null, [el('b', null, '튜토리얼'), el('small')]); menuBtn.type = 'button'; menuBtn.id = 'tutGo';
  { const dg = document.getElementById('drillGo'), seg = document.getElementById('vsSeg'), hp = document.getElementById('helpPanel'); if (dg) dg.after(menuBtn); else if (seg) seg.after(menuBtn); else if (hp) hp.prepend(menuBtn); }
  const updMenu = () => {
    const why = G.why(), sm = menuBtn.querySelector('small');
    menuBtn.disabled = !!why;
    const t = why || '처음이면 여기부터. 8단계로 치는 법을 배워요';
    if (sm.textContent !== t) sm.textContent = t;
  };
  updMenu(); setInterval(updMenu, 500);
  menuBtn.addEventListener('click', () => { if (G.why()) return; G.closeMenu(); start(); });
  }

  // ---------- 라켓에 보내기 ----------
  const base = () => (S.lo ? { t: 'tut', ls: S.lo.id, ok: S.ok, n: S.n } : { t: 'tut', l: S.li + 1, L: LESSONS.length, ok: S.ok, need: L().need, n: S.n, more: S.more });
  const sendCard = () => G.send(S.lo ? { ...base(), k: 'card', ph: S.phase === 'ex' ? 'ex' : 'go', ask: S.phase === 'ex' ? null : ask() }
    : { ...base(), k: 'card', ph: S.phase === 'ex' ? 'ex' : S.phase === 'demo' || (S.cur && S.cur.demo) ? 'demo' : S.phase === 'pass' ? 'pass' : 'go', ask: S.phase === 'ex' || S.phase === 'demo' || (S.cur && S.cur.demo) ? null : ask() });

  // ---------- 화면 ----------
  function kick() {
    if (S.mix) return el('div', 'kk', null, [el('b', null, '레슨'), el('span', null, '혼합')]);
    if (S.lo) return el('div', 'kk', null, [el('b', null, '레슨')]);
    const pg = el('div', 'pg');
    for (let i = 0; i < LESSONS.length; i++) pg.append(el('i', S.res[i] === 'pass' ? 'd' : S.res[i] === 'skip' ? 's' : i === S.li ? 'c' : ''));
    return el('div', 'kk', null, [el('b', null, '튜토리얼'), el('span', 'n', `${S.li + 1} / ${LESSONS.length}`), pg]);
  }
  function legend(l) {
    if (l.fo === 'over' && !l.tgt) return el('div', 'rw', null, [el('span', 'ch g', null, [el('i'), document.createTextNode('초록 원'), el('small', null, '머리 위에서 쳐요')])]);
    if (l.fo === 'under') return el('div', 'rw', null, [el('span', 'ch o', null, [el('i'), document.createTextNode('주황 원'), el('small', null, '아래에서 쳐요')])]);
    if (l.tgt) return el('div', 'rw', null, [el('span', 'ch tg', null, [el('i'), document.createTextNode('빨간 원'), el('small', null, '상대 코트 바닥, 보낼 곳')])]);
    if (l.fo === 'mid') return el('div', 'rw', null, [el('span', 'ch m', null, [el('i'), document.createTextNode('주황 원'), el('small', null, '가슴 높이에서 쳐요')])]);
    return null;
  }
  function progress() {
    if (S.lo) return el('div', 'lc', null, [el('b', null, String(S.ok), [el('small', null, '성공')]), el('span', null, `시도 ${S.n}`)]);
    const l = L(), pr = el('div', 'pr');
    for (let i = 0; i < l.need; i++) pr.append(el('i', i < S.ok ? 'on' : ''));
    pr.append(el('span', null, `성공 ${S.ok} / ${l.need}`), el('small', null, `시도 ${S.n}`));
    return pr;
  }
  function render(anim = true) {
    root.replaceChildren(); fbEl = null;
    if (!S.on) return;
    if (S.phase === 'done') { root.append(donePanel()); return; }
    const l = L(), T = txt(l.id), cd = el('div', 'cd' + (anim ? ' in' : '')); cd.setAttribute('role', 'status'); cd.setAttribute('aria-live', 'polite');
    cd.append(kick());
    if (S.phase === 'pass') {
      cd.append(el('div', 'hd ok', `${T.name} 통과!`), el('div', 'ln', S.li + 1 < LESSONS.length ? `다음은 ${TUT_L[LESSONS[S.li + 1].id].name}` : '마지막 단계까지 했어요'));
    } else if (S.phase === 'ex' && S.mix) {   // 혼합: 첫 카드는 고른 기술 목록
      cd.append(el('div', 'hd', '혼합'), el('div', 'ln', `${S.mix.ids.map(id => txt(id).name).join(', ')}. 공마다 이 중 하나가 와요`), el('div', 'go', '준비되면 라켓을 휘두르세요'));
    } else if (S.phase === 'ex') {
      cd.append(...[el('div', 'hd', T.name), el('div', 'ln', T.line), legend(l), el('div', 'go', '준비되면 라켓을 휘두르세요')].filter(Boolean));
    } else if (S.phase === 'demo' || (S.phase === 'card' && S.cur && S.cur.demo)) {
      cd.append(...[el('div', 'hd', T.name), el('div', 'ln', '보기만 하세요. 날아오는 셔틀을 감싼 원 색을 보세요'), legend(l)].filter(Boolean));
    } else {
      cd.append(el('div', 'hd', T.name));
      const a = ask();
      if (a) cd.append(el('div', 'ask', null, [document.createTextNode(TUT_ASK[a]), el('small', null, TUT_ASK_SUB[a])]));
      else cd.append(el('div', 'ln', T.go));
      if (S.mix) { const lg = legend(l); if (lg) cd.append(lg); }   // 혼합: 공마다 원 색이 바뀌니 같이 보여 줌
      cd.append(progress());
      fbEl = el('div', 'fb'); cd.append(fbEl);
      if (S.fb && G.t < S.fb.until) paintFb(false);
      if (S.more) cd.append(el('div', 'nx', null, [btn('다음으로', null, () => nextLesson(true)), el('span', null, '어려우면 넘어가도 돼요')]));
    }
    root.append(cd);
    if (S.lo) { root.append(btn('그만하기', 'quit', () => skip())); return; }   // 레슨: 묻지 않고 바로 나감 (지울 진행이 없음)
    root.append(btn('건너뛰기', 'quit', () => { S.conf = true; render(false); }));
    if (S.conf) {
      const cf = el('div', 'cf', null, [el('div', null, null, [el('h2', null, '튜토리얼을 건너뛸까요?'), el('p', null, '연습 모드와 스토리 모드 화면에서 다시 할 수 있어요'),
        el('div', 'bt', null, [btn('건너뛰기', null, () => skip()), btn('계속하기', 'gh', () => { S.conf = false; render(false); })])])]);
      cf.setAttribute('role', 'dialog'); cf.setAttribute('aria-label', '건너뛰기 확인');
      root.append(cf);
      setTimeout(() => { const b = cf.querySelector('.gh'); if (b) b.focus(); }, 30);
    }
  }
  function paintFb(anim = true) {
    if (!fbEl || !S.fb) return;
    const f = S.fb;
    fbEl.className = 'fb ' + (f.good ? 'y' : 'x');
    fbEl.replaceChildren(el('b', null, f.good ? '좋아요!' : f.soft ? f.title : '다시 한 번'), f.sub ? el('span', null, f.sub) : null);
    if (anim) { void fbEl.offsetWidth; fbEl.classList.add('on'); }
  }
  function donePanel() {
    const pass = S.res.filter(r => r === 'pass').length, wrap = el('div', 'dn'), inn = el('div', 'in');
    wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-label', '튜토리얼 끝');
    const ol = el('ol');
    LESSONS.forEach((l, i) => ol.append(el('li', S.res[i] === 'pass' ? '' : 's', `${i + 1}. ${TUT_L[l.id].name}`, [el('small', null, S.res[i] === 'pass' ? '통과' : '넘어감')])));
    inn.append(el('div', 'kk', null, [el('b', null, '튜토리얼')]), el('h1', null, '튜토리얼 끝!'),
      el('div', 'sb', null, [document.createTextNode(pass === LESSONS.length ? '8단계를 모두 통과했어요. 이제 경기해요' : `${LESSONS.length}단계 중 ${pass}단계를 통과했어요. 이제 경기해요`)]),
      ol, el('div', 'bt', null, [btn((G.doneLabel && G.doneLabel()) || '경기하러 가기', null, () => close())]), el('div', 'hint', '라켓 휘두르기')   /* 12-14 사용자 */);
    wrap.append(inn);
    setTimeout(() => { const b = wrap.querySelector('button'); if (b) b.focus(); }, 50);
    return wrap;
  }
  // 스윙마다: 좋아요 / 다시 한 번 + 이유. soft: 아직 셈하지 않는 알림(빨랐어요, 같은 공을 다시 칠 수 있음)
  function showFb(good, why, soft = false) {
    S.fb = { good, why, soft, title: soft ? '빨랐어요' : '', sub: good ? goodSub() : why ? TUT_WHY[why] : '', until: G.t + GAP_T + 0.6 };
    if (soft) S.fb.sub = '공이 더 오면 한 번 더';
    render(false); paintFb();   // 진행(성공, 시도)도 바로 바뀌게 다시 그림
    if (!soft) G.send({ ...base(), k: 'fb', good, why: good ? null : why });
  }
  const goodSub = () => { const l = L(), c = S.cur; return l.kind === 'free' ? '스윙이 경기장 화면에 들어왔어요' : c && c.tech && TECH_NM[c.tech] ? `${TECH_NM[c.tech]} 성공` : '성공'; };

  // ---------- 진행 ----------
  function start(onDone, onSkip) {
    if (G.why()) return false;
    const w = S.want && Date.now() - S.want.at < WANT_MS ? S.want : null;
    S.want = null;
    G.prep();
    if (w) {   // 레슨: 튜토리얼 끝 콜백(스토리 모드 튜토리얼 표시)은 부르지 않음
      const mix = w.id === 'mix' ? { ids: w.ids, hist: [], srvN: 0, ask: null, by: {} } : null;
      const lo = loFor(mix ? mix.ids[0] : w.id);
      Object.assign(S, { on: true, li: 0, res: [], cbDone: null, cbSkip: null, conf: false, lo, mix, onEnd: w.onEnd });
      document.body.classList.add('tut'); root.classList.remove('hidden'); root.setAttribute('aria-label', '레슨');
      lesson(0);
      G.log({ ev: 'les', k: 'start', id: mix ? 'mix' : lo.id, ...(mix ? { ids: mix.ids.slice() } : {}) });
      return true;
    }
    Object.assign(S, { on: true, li: 0, res: [], cbDone: typeof onDone === 'function' ? onDone : null, cbSkip: typeof onSkip === 'function' ? onSkip : null, conf: false, lo: null, mix: null, onEnd: null });
    document.body.classList.add('tut'); root.classList.remove('hidden'); root.setAttribute('aria-label', '튜토리얼');
    lesson(0);
    G.log({ ev: 'tut', k: 'start' });
    return true;
  }
  // 홈의 레슨 고르기: 다음 start를 이 기술의 레슨으로 (id가 없으면 취소). onEnd: 레슨이 어떻게든 끝나면 (다음 틱에) 부름
  //   id 'mix' (혼합): ids에 고른 기술들 (LES_IDS 안의 것만, 하나도 없으면 취소). 공마다 그중 하나를 무작위로
  function want(id, onEnd, ids) {
    const mixIds = id === 'mix' && Array.isArray(ids) ? [...new Set(ids.filter(k => LES_IDS.includes(k)))] : null;   // 고른 순서 그대로
    const okId = id && (LES_IDS.includes(id) || (mixIds && mixIds.length));
    S.want = okId ? { id, ids: mixIds, onEnd: typeof onEnd === 'function' ? onEnd : null, at: Date.now() } : null;
  }
  function lesson(i) {
    Object.assign(S, { li: i, phase: 'ex', t: 0, ok: 0, n: 0, more: false, cur: null, fb: null });
    K.hold(); placeFor(L());
    render(); sendCard();
  }
  function placeFor(l) {
    if (l.kind === 'serve') { const p = srvSpot(); G.goTo(G.me, p.me.x, p.me.z); G.goTo(G.ai, p.ai.x, p.ai.z); }
    else K.walkHome(l.fo === 'mid' ? midAi() : FEED[l.fo || 'over'].ai);
  }
  // ---- 드라이브 공 (레슨만): 가슴 높이로 빠르게 ----
  const midAi = () => (S.cur && S.cur.feed && S.cur.feed.ai) || { x: MID_TRY[0][0], z: 0 };
  function pickMid(i) {
    const h = K.home(), at = { x: h.x, z: h.z, vx: 0, vz: 0 }, zs = G.lefty() ? -1 : 1;
    for (let k = 0; k < MID_TRY.length; k++) {
      const [ax, fy, tx, v] = MID_TRY[(i + k) % MID_TRY.length], from = { x: ax - 0.4, y: fy, z: 0 }, to = { x: tx, z: zs };
      const shot = G.solveShot(from, to, 20, 0.12, v), p = G.dry(shot, at);
      if (p && p.reachable && p.y >= MID_Y[0] && p.y < MID_Y[1]) return { fo: 'mid', from, to, ang: 20, clr: 0.12, v, ai: { x: ax, z: 0 }, y: +p.y.toFixed(2), t: +p.t.toFixed(3) };
    }
    return null;
  }
  function launchMid(pk) {
    const { sh, me, ai } = G, h = K.home();
    if (!K.near(me, h.x, h.z)) K.put(me, h.x, h.z);
    if (!K.near(ai, pk.ai.x, pk.ai.z)) K.put(ai, pk.ai.x, pk.ai.z);
    Object.assign(ai, { shotKind: 'feed', contactAt: G.t, hitPt: { ...pk.from }, hitKind: 'serve', swingT: 0, swingDir: 'up', lateShot: false, weakShot: false });
    G.launch(G.solveShot(pk.from, pk.to, pk.ang, pk.clr, pk.v));
    G.snd('drive');
    return sh.idealT == null ? 'none' : sh.ouT == null ? 'g' : sh.ouT <= sh.idealT ? 'o' : 'go';
  }
  const atHomeFor = l => { if (l.fo !== 'mid') return K.atHome(l.fo); const h = K.home(), a = midAi(); return K.near(G.me, h.x, h.z) && K.near(G.ai, a.x, a.z); };
  // 서브 자리: 숏 서비스 라인 1m 뒤 (게임의 resetRally와 같은 자리, 오른쪽/왼쪽은 지난 점수대로)
  const srvSpot = () => { const s = G.srvSign || 1; return { me: { x: G.NET_X - 2.98, z: s * 0.48 }, ai: { x: G.NET_X + 3.6, z: -s * 0.64 } }; };
  function holdServe(ready) {
    const { sh, me, ai } = G;
    Object.assign(sh, { state: 'serveMe', ready, x: me.x + 0.45, y: 1.05, z: me.z + 0.05, vx: 0, vy: 0, vz: 0, idealT: null, late: null, lateEnd: null, ouT: null, trail: [], hist: [], netted: false, frozen: false, weak: false, loose: false, isServe: false });
    Object.assign(ai, { hitAt: null, willHit: false, diveAt: null, saveDive: false });
    Object.assign(me, { diveAt: null, saveDive: false, forced: false });
  }
  function nextBall(demo = false) {
    let l = L();
    S.phase = 'card'; S.t = 0;
    if (S.mix && !demo) { mixPick(); l = L(); }   // 혼합: 공마다 기술을 새로 고름
    S.cur = { demo, judged: false, early: false, hitAt: null, t0: null, feed: null, tech: null, want: null, void: false };
    if (l.kind === 'rally') {
      const pk = l.fo === 'mid' ? pickMid(S.n) : K.pick(l.fo, 'fore', S.n + (demo ? 1 : 0));
      S.cur.feed = pk; S.cur.void = !pk;
      S.cur.want = { side: 'fore', ou: l.fo, tech: l.tech, pw: l.tech === 'smash' || l.tech === 'lift' || l.tech === 'drive' ? 'strong' : l.tech === 'clear' ? 'mid' : 'weak', dir: l.tgt ? ask() : 'center' };
    }
    if (l.kind === 'serve') holdServe(false); else K.hold();
    placeFor(l);
    render(); sendCard();
  }
  function launch() {
    const c = S.cur, l = L();
    if (l.kind === 'serve') { holdServe(true); S.phase = 'play'; c.t0 = G.t; return; }
    if (!c.feed) { S.phase = 'gap'; S.t = 0; return; }   // 고를 공이 없음(있을 수 없지만): 다음으로
    const act = c.feed.fo === 'mid' ? launchMid(c.feed) : K.launch(c.feed);
    c.t0 = G.t; c.ring = act;
    K.stance('fore');
    S.phase = c.demo ? 'demo' : 'play';
    S.t = 0;
  }
  function judge(good, why) {
    const c = S.cur; if (!c || c.judged) return;
    c.judged = true; S.n++;
    if (good) { S.ok++; if (G.clap) G.clap(); }   // 12-14 사용자: 연습에서도 잘 치면 박수
    if (S.mix) { const b = S.mix.by[L().id] || (S.mix.by[L().id] = { ok: 0, n: 0 }); b.n++; if (good) b.ok++; }   // 혼합: 기술마다 따로도 셈
    if (!S.lo && !good && S.n >= MORE_AT && S.ok < L().need && !S.more) S.more = true;
    showFb(good, why);   // '다음으로'도 여기서 보임
  }
  function ballEnd() {
    const c = S.cur;
    if (!S.on || !c) return;
    if (S.phase === 'demo') { K.hold(); nextBall(false); return; }
    if (S.phase !== 'play') return;
    if (!c.judged) judge(false, c.early ? 'early' : 'none');
    K.hold(); S.phase = 'gap'; S.t = 0;
  }
  function afterTry() {
    if (!S.lo && S.ok >= L().need) { S.res[S.li] = 'pass'; S.phase = 'pass'; S.t = 0; S.fb = null; K.hold(); render(); sendCard(); return; }
    nextBall(false);
  }
  function nextLesson(moveOn = false) {
    if (!S.on || S.phase === 'done') return;
    if (moveOn) { if (!S.more) return; S.res[S.li] = 'skip'; }
    if (S.li + 1 < LESSONS.length) { lesson(S.li + 1); return; }
    S.phase = 'done'; S.t = 0; S.cur = null; K.hold();
    const pass = S.res.filter(r => r === 'pass').length;
    G.log({ ev: 'tut', k: 'done', pass, res: S.res.slice() });
    render(); G.send({ t: 'tut', k: 'end', done: true, pass });
  }
  function stop(toMatch = true) {
    if (!S.on) return;
    const les = S.lo && (S.mix ? { id: 'mix', by: S.mix.by } : S.lo), end = S.onEnd;
    S.on = false; S.phase = null; S.cur = null; S.conf = false; S.lo = null; S.mix = null; S.onEnd = null;
    document.body.classList.remove('tut'); root.classList.add('hidden'); root.replaceChildren();
    G.send({ t: 'tut', k: 'off' });
    if (toMatch) G.finish();
    if (les) { G.log({ ev: 'les', k: 'end', id: les.id, ok: S.ok, n: S.n, ...(les.by ? { by: les.by } : {}) }); if (end) setTimeout(() => end({ id: les.id, ok: S.ok, n: S.n }), 0); }   // 메뉴 나가기(홈이 연습 화면을 연 뒤)에도 불리게 다음 틱에
  }
  const summary = () => ({ done: S.res.length === LESSONS.length && S.res.every(Boolean), pass: S.res.filter(r => r === 'pass').length, res: LESSONS.map((l, i) => [l.id, S.res[i] || null]) });
  function close() {   // 끝 화면에서 '경기하러 가기' (홈 연습 화면에서 시작했으면 '연습으로', G.doneLabel) (또는 스윙)
    if (!S.on || S.phase !== 'done') return;
    const cb = S.cbDone, r = summary(); stop(); if (cb) cb({ ...r, skipped: false });
  }
  function skip() {
    if (!S.on) return;
    if (S.lo) { stop(); return; }   // 레슨: 그만하기
    const cb = S.cbSkip, r = summary();
    G.log({ ev: 'tut', k: 'skip', at: TUT_IDS[S.li] });
    G.send({ t: 'tut', k: 'end', done: false, pass: r.pass });
    stop(); if (cb) cb({ ...r, skipped: true });
  }

  // ---------- 매 프레임 (game3d update 안, 선수 이동 뒤): true면 그 프레임의 셔틀 진행을 건너뜀 ----------
  function tick(dt) {
    if (!S.on) return false;
    if (!G.modeOk()) { stop(false); return false; }
    S.t += dt;
    const l = L();
    if (S.fb && G.t > S.fb.until && fbEl && fbEl.firstChild) { fbEl.replaceChildren(); fbEl.className = 'fb'; }
    if (S.phase === 'ex' || S.phase === 'done') { if (l.kind === 'serve' && S.phase === 'ex') holdServe(false); else K.hold(); return true; }
    if (S.phase === 'pass') { K.hold(); if (S.t >= PASS_T) nextLesson(); return true; }
    if (S.phase === 'gap') { if (l.kind === 'serve') holdServe(false); else K.hold(); if (S.t >= GAP_T) afterTry(); return true; }
    if (S.phase === 'card') {
      if (l.kind === 'serve') {
        holdServe(false);
        const p = srvSpot(), here = K.near(G.me, p.me.x, p.me.z);
        if (S.t >= CARD_MAX || (S.t >= CARD_T && here)) launch();
        return S.phase !== 'play';
      }
      if (l.kind === 'free') { K.hold(); if (S.t >= 0.3) { S.phase = 'play'; S.t = 0; } return true; }
      K.hold();
      if (S.t >= CARD_MAX || (S.t >= CARD_T && atHomeFor(l))) { launch(); return S.phase !== 'play' && S.phase !== 'demo'; }
      return true;
    }
    // play / demo
    const c = S.cur, { sh, ai } = G;
    if (l.kind === 'free') { K.hold(); return true; }
    if (sh.state === 'toAI') Object.assign(ai, { hitAt: null, willHit: false, diveAt: null });   // 상대는 받아 치지 않음
    if (l.kind === 'serve') {
      if (sh.state === 'serveMe') return false;   // 서브를 기다림 (게임이 서브 자리에 셔틀을 붙잡아 둠)
      if (c.hitAt != null && G.t - c.hitAt > SRV_MAX) { ballEnd(); return true; }
      return false;
    }
    if ((c.hitAt != null && G.t - c.hitAt > AFTER_HIT) || G.t - c.t0 > BALL_MAX) { ballEnd(); return true; }
    return false;
  }
  // 스윙 받기 전(game3d onSwing 맨 앞): 돌려준 값이 있으면 그 결과로 끝(게임 판정 안 함)
  function gate(meta) {
    if (!S.on) return null;
    const soft = !!(meta && meta.soft), l = L();
    if (S.conf) return 'ignored';
    if (S.phase === 'ex') { if (soft || S.t < EX_MIN) return 'ignored'; nextBall(!S.lo && !!l.demo); return 'ready'; }
    if (S.phase === 'done') { if (soft || S.t < DONE_MIN) return 'ignored'; close(); return 'ready'; }
    if (S.phase !== 'play') return 'ignored';
    const c = S.cur;
    if (l.kind === 'free') { if (soft) return 'ignored'; S.cur = { judged: false }; judge(true, null); S.phase = 'gap'; S.t = 0; return 'ready'; }
    if (!c || c.judged) return 'ignored';
    const st = G.sh.state;
    if (l.kind === 'serve') return st === 'serveMe' && G.sh.ready ? null : 'ignored';
    return st === 'toMe' || st === 'landing' ? null : 'ignored';
  }
  // 게임 판정 뒤: 이 단계에서 바란 것과 비교
  function swing(info) {
    const c = S.cur, l = L();
    if (!S.on || S.phase !== 'play' || !c || c.judged) return;
    const r = info.r || {};
    if (r.result === 'hit') {
      c.hitAt = G.t; c.tech = r.tech || null;
      if (l.kind === 'serve') {
        const want = /long$/.test(ask() || '') ? 'longServe' : 'shortServe';
        judge(r.tech === want, r.tech === want ? null : want === 'shortServe' ? 'srvLong' : 'srvShort');
        return;
      }
      if (l.id === 'dir') {
        const a = ask(), d = typeof r.aim === 'number' ? G.aimLabel(r.aim) : 'center';
        judge(d === a, d === a ? null : a === 'cross' ? (d === 'straight' ? 'straightE' : 'centerE') : (d === 'cross' ? 'crossL' : 'centerL'));
        return;
      }
      if (r.weak) { judge(false, l.fo === 'over' ? 'needOver' : l.fo === 'mid' ? 'midDown' : 'needUnder'); return; }
      const good = r.tech === l.tech;
      judge(good, good ? null : (WHY_TECH[l.tech] && WHY_TECH[l.tech][r.tech]) || 'other');
      return;
    }
    if (l.kind === 'serve') return;
    if (r.result === 'early') { c.early = true; showFb(false, 'early', true); return; }
    if (r.result === 'late') judge(false, 'late');
  }
  // 라켓에서: 건너뛰기(라켓에서 이미 한 번 물어봄), 다음으로
  function fromPhone(m) {
    const x = cleanTutUp(m);
    if (!x || !S.on) return;
    if (x.k === 'skip') { if (S.phase === 'done') close(); else skip(); }
    else if (x.k === 'next' && !S.lo) nextLesson(true);
  }

  return {
    get on() { return S.on; }, get phase() { return S.phase === 'play' || S.phase === 'demo' ? 'play' : S.phase === 'card' ? 'card' : S.phase; }, get step() { return S.phase; },
    get li() { return S.li; }, get ok() { return S.ok; }, get n() { return S.n; }, get more() { return S.more; }, get res() { return S.res.slice(); },
    get cur() { return S.on && L().tgt && S.cur && S.cur.feed ? S.cur : null; },   // 빨간 원(game3d updDrillTgt): 좌우 방향 단계만
    get ask() { return S.on ? ask() : null; }, get lesson() { return S.on ? L().id : null; },
    get les() { return S.on && S.lo ? S.lo.id : null; },   // 레슨 중이면 기술 이름 (혼합이면 이번 공의 기술)
    get mix() { return S.on && S.mix ? { ids: S.mix.ids.slice(), hist: S.mix.hist.slice(), by: JSON.parse(JSON.stringify(S.mix.by)) } : null; },
    tick, gate, swing, ballEnd, start, stop, skip, next: () => nextLesson(true), fromPhone, summary, want, LES_IDS, LESSONS,
  };
}
