// 홈 화면 (12-19 사용자): 처음 열면 스토리 모드 / 연습 모드 / 대전 모드 세 카드. 연습, 대전은 고르는 화면이 하나 더 있음
//   계층: 홈 → 모드 화면(스토리 사다리, 연습 고르기, 대전 고르기) → 경기. 나가기는 늘 한 단계 위로 (메뉴의 나가기 버튼, 결과 화면, 사다리의 '홈')
//   3D 경기장은 뒤에 어둡게 깔림(경기는 멈춤: game3d.js localHold). 모드를 실제로 바꾸는 일은 game3d.js가 G.go(k)로 함
//   메뉴(#helpPanel)의 나가기 버튼(#menuExit)과 '지금 경기' 설정 묶음(#matchSet)도 여기서 맞춤
// G: { LS, prog() 스토리 진행|null, diff(), setDiff(k), DIFF, DIFF_ORDER, spd(), setSpd(v), SPD_MIN, SPD_MAX,
//      go(k) k = car | 1p | tut | drill | 2p | on, where() 'car'|'prac'|'duel'|'ladder', exit() 메뉴 나가기, menuState() { car, guest, mp2 }, onlCode() }
import { CAREER_N, persona, portrait, meImg } from './career.js?v=20261219hm2';

const CSS = `
#home { position: fixed; inset: 0; z-index: 4; overflow-y: auto; overflow-x: hidden; font-family: var(--bc-kr); color: var(--ink);
  background: radial-gradient(ellipse at 28% 30%, rgba(22,40,92,.72), rgba(4,6,12,.9) 70%); }
#home .sl { position: fixed; top: -10%; bottom: -10%; transform: skewX(-18deg); pointer-events: none; }
#home .sl.a { left: 58%; width: 9%; background: rgba(61,111,214,.13); } #home .sl.b { left: 69%; width: 1.2%; background: rgba(61,111,214,.3); }
#home .sl.c { left: 71.4%; width: 3%; opacity: .35; background: repeating-linear-gradient(-60deg, transparent 0 6px, rgba(255,255,255,.22) 6px 8px); }
#home .in { position: relative; box-sizing: border-box; max-width: 1400px; min-height: 100%; margin: 0 auto; padding: clamp(70px, 9vh, 96px) clamp(18px, 3.6vw, 56px) clamp(84px, 12vh, 110px); display: flex; flex-direction: column; gap: clamp(14px, 2.6vh, 26px); animation: eaIn .4s cubic-bezier(.2,.8,.2,1); }
#home .kick { display: flex; align-items: center; gap: 10px; font: 800 15px var(--bc-kr); color: var(--dim); }
#home .kick i { width: 40px; height: 5px; background: var(--hot); transform: skewX(-30deg); flex: none; }
#home h2 { margin: 6px 0 0; font: italic 900 clamp(46px, 6.4vw, 84px)/.95 var(--bc-kr); letter-spacing: -.06em; transform: skewX(-7deg); padding: .04em .2em 4px 2px; color: #fff; }
#home .in.sub h2 { font-size: clamp(40px, 4.8vw, 66px); }
#home .hd p { margin: 8px 0 0; font: 700 17px/1.45 var(--bc-kr); color: var(--dim); }
#home .hrow { display: flex; align-items: flex-end; justify-content: space-between; gap: 14px 18px; flex-wrap: wrap; }
/* 큰 카드 (사다리 카드 모양: 위 색 막대, 오른쪽 아래 잘린 모서리, 이름표) */
#home .cards { display: grid; grid-template-columns: 1.3fr 1fr 1fr; gap: 14px; }
#home .mc { position: relative; display: flex; flex-direction: column; min-width: 0; min-height: clamp(300px, 50vh, 500px); padding: 0; border: 0; background: rgba(16,21,36,.9); color: #fff; text-align: left; font-family: var(--bc-kr); overflow: hidden;
  clip-path: polygon(0 0, 100% 0, 100% calc(100% - 18px), calc(100% - 18px) 100%, 0 100%); transition: transform .15s, background .15s; }
#home button.mc { cursor: pointer; }
#home .mc::before { content: ''; position: absolute; left: 0; right: 0; top: 0; height: 5px; background: var(--me); z-index: 3; }
#home .mc.story::before { background: var(--hot); }
#home .mc.duo::before { background: linear-gradient(90deg, var(--me) 50%, var(--op) 50%); }
#home button.mc:hover, #home button.mc:focus-visible { transform: translateY(-3px); background: rgba(30,40,66,.95); }
#home button.mc:focus-visible { outline: none; }
#home button.mc:focus-visible::after { content: ''; position: absolute; inset: 0; z-index: 4; box-shadow: inset 0 0 0 3px var(--me-hi); pointer-events: none; }
#home .mc .tg { position: absolute; left: 0; top: 18px; z-index: 3; padding: 5px 22px 5px 16px; background: #fff; color: #0a0e18; font: 900 13px var(--bc-kr); clip-path: polygon(0 0, 100% 0, calc(100% - 10px) 100%, 0 100%); }
#home .mc .art { position: relative; flex: 1 1 auto; min-height: 140px; overflow: hidden; background: linear-gradient(180deg, #24304f, #121828); }
#home .mc .art::after { content: ''; position: absolute; inset: 0; background: linear-gradient(180deg, transparent 55%, rgba(16,21,36,.95)); pointer-events: none; }
#home .mc .art img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: center 20%; }
#home .mc.story .art img.op { left: auto; width: 78%; }
#home .mc.story .art img.mi { width: 46%; object-position: center 15%; clip-path: polygon(0 0, 100% 0, 82% 100%, 0 100%); z-index: 1; }
#home .mc.story .art .vb { position: absolute; left: 38.5%; top: -10%; bottom: -10%; width: 3%; transform: skewX(-18deg); background: var(--hot); z-index: 2; opacity: .9; }
#home .mc.prac .art { background: radial-gradient(ellipse at 60% 40%, rgba(61,111,214,.55), #121828 70%); }
#home .mc.prac .art::before, #home .mc.duo .art::before { content: ''; position: absolute; inset: 0; background: repeating-linear-gradient(-60deg, transparent 0 10px, rgba(255,255,255,.05) 10px 12px); }
#home .mc.prac .art img { inset: 8% 10% 4%; width: 80%; height: 88%; object-fit: contain; object-position: center; filter: drop-shadow(0 14px 22px rgba(0,0,0,.5)); }
#home .mc.duo .art img { width: 56%; } #home .mc.duo .art img.r { left: auto; right: 0; }
#home .mc.duo .art img.l { clip-path: polygon(0 0, 100% 0, 82% 100%, 0 100%); z-index: 1; }
#home .mc.duo .art .vb { position: absolute; left: 47%; top: -10%; bottom: -10%; width: 3%; transform: skewX(-18deg); background: linear-gradient(90deg, var(--me) 50%, var(--op) 50%); z-index: 2; }
#home .mc .tx { position: relative; z-index: 2; display: flex; flex-direction: column; gap: 6px; padding: 14px 22px 26px; }
#home .mc .tx > b { font: italic 900 clamp(30px, 3.2vw, 48px)/1 var(--bc-kr); letter-spacing: -.05em; transform: skewX(-7deg); padding-right: .2em; }
#home .mc .tx > small { font: 700 16px/1.4 var(--bc-kr); color: var(--dim); }
#home .mc .tx .pg { display: flex; align-items: baseline; gap: 8px; margin-top: 2px; font: 800 15px var(--bc-kr); color: var(--dim); }
#home .mc .tx .pg b { font: italic 900 34px/1 var(--bc-num); color: #fff; } #home .mc .tx .pg em { font: italic 800 20px var(--bc-num); color: var(--dim); font-style: italic; }
#home .mc .tx .nx { align-self: flex-start; padding: 2px 14px 2px 10px; background: var(--op); color: #0f1b33; font: 900 14px var(--bc-kr); clip-path: polygon(0 0, 100% 0, calc(100% - 8px) 100%, 0 100%); }
#home .mc .fill { position: absolute; left: 0; right: 0; bottom: 0; height: 5px; z-index: 3; background: repeating-linear-gradient(-60deg, var(--me) 0 6px, var(--me-hi) 6px 9px); background-size: 18px 100%; }
#home .mc.story .fill { background: repeating-linear-gradient(-60deg, var(--hot) 0 6px, #ff8a6e 6px 9px); background-size: 18px 100%; animation: eaStripe 1.2s linear infinite; }
#home button.mc:hover .fill, #home button.mc:focus-visible .fill { animation: eaStripe 1.2s linear infinite; }
/* 버튼 (사다리와 같은 모양) */
#home .btn { display: inline-flex; align-items: center; justify-content: center; gap: 10px; min-height: 48px; padding: 0 26px; border: 0; background: rgba(255,255,255,.12); color: #fff; font: 800 16px var(--bc-kr); cursor: pointer; clip-path: polygon(12px 0, 100% 0, calc(100% - 12px) 100%, 0 100%); }
#home .btn:hover { background: rgba(255,255,255,.18); }
#home .btn.pri { min-height: 64px; padding: 0 36px 0 30px; background: #fff; color: #0a0e18; font: italic 900 24px var(--bc-kr); letter-spacing: -.04em; clip-path: polygon(18px 0, 100% 0, calc(100% - 18px) 100%, 0 100%); }
#home .btn.pri:hover { background: #eef2fb; }
#home .btn:focus-visible { outline: 3px solid var(--me-hi); outline-offset: -3px; clip-path: none; }
#home .btn.back::before { content: ''; width: 0; height: 0; border-right: 10px solid currentColor; border-top: 7px solid transparent; border-bottom: 7px solid transparent; }
#home .btn.res { background: var(--me); }
#home .btn.res:hover { filter: brightness(1.12); background: var(--me); }
#home .btn.res::before { content: ''; width: 0; height: 0; border-left: 10px solid currentColor; border-top: 7px solid transparent; border-bottom: 7px solid transparent; }
/* 연습: 컴퓨터와 경기(설정이 든 큰 판) + 튜토리얼, 라켓 시험 */
#home .pr { display: grid; grid-template-columns: 1.25fr 1fr; gap: 14px; align-items: stretch; }
#home .mc.box { min-height: 0; }
#home .mc.box .art { flex: 0 0 auto; height: clamp(84px, 15vh, 180px); }
#home .mc.box .tx { padding-bottom: 8px; }
#home .mc.box .set { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 22px; padding: 6px 22px 28px; }
#home .mc.box .set .f { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
#home .mc.box .set .btn.pri { grid-column: 1 / -1; }
#home .mc.box h4 { display: flex; align-items: center; gap: 8px; margin: 6px 0 0; font: 800 14px var(--bc-kr); color: var(--dim); }
#home .mc.box h4::before { content: ''; flex: none; width: 12px; height: 4px; background: var(--me); transform: skewX(-30deg); }
#home .mc.box .seg { margin: 0; }
#home .mc.box .seg button { height: 48px; font-size: 16px; }
#home .mc.box .seg button:focus-visible { outline: 3px solid var(--me-hi); outline-offset: -3px; clip-path: none; }
#home .hspd { display: flex; align-items: center; gap: 16px; }
#home .hspd input { flex: 1; min-width: 0; height: 44px; margin: 0; background: none; -webkit-appearance: none; appearance: none; cursor: pointer; }
#home .hspd input::-webkit-slider-runnable-track { height: 14px; background: linear-gradient(90deg, transparent 0 var(--p, 50%), #232a3d var(--p, 50%)), repeating-linear-gradient(-60deg, var(--me) 0 6px, var(--me-hi) 6px 9px); clip-path: polygon(6px 0, 100% 0, calc(100% - 6px) 100%, 0 100%); }
#home .hspd input::-webkit-slider-thumb { -webkit-appearance: none; width: 12px; height: 14px; background: #fff; border: 0; }
#home .hspd input::-moz-range-track { height: 14px; background: rgba(255,255,255,.09); }
#home .hspd input::-moz-range-progress { height: 14px; background: var(--me); }
#home .hspd input::-moz-range-thumb { width: 12px; height: 14px; border: 0; border-radius: 0; background: #fff; }
#home .hspd input:focus-visible { outline: 2px solid var(--me-hi); outline-offset: 2px; }
#home .hspd b { min-width: 62px; text-align: right; font: italic 900 32px/1 var(--bc-num); color: #fff; font-variant-numeric: tabular-nums; }
#home .mc.box .hint { font: 600 13px/1.4 var(--bc-kr); color: var(--dim); }
#home .mc.box .btn.pri { justify-self: start; margin-top: 6px; }
#home .side { display: grid; grid-template-rows: 1fr 1fr; gap: 14px; }
#home .mc.row { flex-direction: row; align-items: stretch; min-height: 150px; }
#home .mc.row .art { flex: 0 0 34%; min-height: 0; }
#home .mc.row .art::after { background: linear-gradient(90deg, transparent 55%, rgba(16,21,36,.95)); }
#home .mc.row .tx { justify-content: center; padding: 22px 22px 26px 18px; }
#home .mc.row .tx > b { font-size: clamp(26px, 2.6vw, 38px); }
#home .mc .art .gl { position: absolute; inset: 0; display: grid; place-items: center; z-index: 1; }
#home .mc .art .gl svg { width: 62%; max-width: 140px; height: auto; }
#home .mc[aria-disabled="true"] { cursor: default; } #home .mc[aria-disabled="true"] .tx > b { color: rgba(255,255,255,.55); }
/* 대전: 한 화면 / 온라인 */
#home .du { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
#home .mc .rk { display: flex; gap: 6px; margin-top: 4px; }
#home .mc .rk span { display: inline-flex; align-items: center; gap: 6px; padding: 2px 12px 2px 8px; background: rgba(255,255,255,.08); font: 800 13px var(--bc-kr); color: #fff; clip-path: polygon(0 0, 100% 0, calc(100% - 7px) 100%, 0 100%); }
#home .mc .rk i { width: 10px; height: 10px; transform: skewX(-18deg); background: var(--me); } #home .mc .rk i.o { background: var(--op); }
#home .mc.onl .art { background: radial-gradient(ellipse at 50% 50%, rgba(61,111,214,.35), #121828 70%); }
#home .scr { position: absolute; top: 26%; width: 30%; height: 38%; background: linear-gradient(90deg, transparent 49%, rgba(255,255,255,.3) 49% 51%, transparent 51%), repeating-linear-gradient(-60deg, transparent 0 6px, rgba(255,255,255,.05) 6px 8px), rgba(8,11,20,.9); box-shadow: inset 0 -6px 0 var(--me); clip-path: polygon(10% 0, 100% 0, 90% 100%, 0 100%); z-index: 1; }
#home .scr.l { left: 12%; } #home .scr.r { right: 12%; box-shadow: inset 0 -6px 0 var(--op); }
#home .lnk { position: absolute; left: 40%; right: 40%; top: 45%; height: 6px; z-index: 1; background: repeating-linear-gradient(90deg, #fff 0 8px, transparent 8px 14px); opacity: .7; background-size: 28px 100%; animation: eaStripe 1.2s linear infinite; }
/* 홈이 떠 있는 동안 점수판, 서브 안내, 자막은 감춤 (뒤 경기장만 어둡게) */
body:has(#home:not(.hidden)) :is(#score, #serveHint, #toast, #toastR, #watchChip, #netMsg, #srvMark, #openMark, #rotate, #chat, #chatOpen, #chatHeads, #gstart) { visibility: hidden; }
@media (max-width: 1000px) { #home .cards { grid-template-columns: 1fr 1fr; } #home .mc.story { grid-column: 1 / -1; min-height: 300px; } #home .pr { grid-template-columns: 1fr; } }
@media (max-width: 600px) {
  #home .in { padding-top: 132px; }
  #home .mc.box .set { grid-template-columns: 1fr; }
  #home .cards, #home .du { grid-template-columns: 1fr; }
  #home .mc, #home .mc.story { flex-direction: row; min-height: 132px; }
  #home .mc .art { flex: 0 0 38%; min-height: 0; }
  #home .mc .art::after { background: linear-gradient(90deg, transparent 55%, rgba(16,21,36,.95)); }
  #home .mc .tx { justify-content: center; padding: 30px 16px 20px 12px; } #home .mc .tx > b { font-size: 28px; } #home .mc .tx > small { font-size: 14px; }
  #home .mc .tg { top: 10px; font-size: 12px; padding: 3px 16px 3px 10px; }
  #home .mc.box { flex-direction: column; } #home .mc.box .art { height: 90px; flex: 0 0 auto; }
  #home .mc.box .seg button { font-size: 14px; }
  #home .side { grid-template-rows: none; }
  #home h2 { font-size: 44px; }
}
@media (max-height: 560px) and (min-width: 601px) { #home .cards { grid-template-columns: 1.3fr 1fr 1fr; } #home .mc.story { grid-column: auto; } #home .mc .tx { padding: 10px 14px 18px; } #home .mc .tx > b { font-size: 28px; } #home .mc .tx > small { font-size: 14px; } #home .in { padding-top: 56px; gap: 12px; } #home h2 { font-size: 40px; } #home .hd p, #home .hd .kick { display: none; } #home .mc { min-height: 0; } #home .mc .art { flex: none; height: clamp(70px, 24vh, 130px); min-height: 0; } #home .mc.box .art { height: 80px; } #home .mc.row { min-height: 110px; } }
@media (orientation: portrait) and (pointer: coarse) and (max-width: 700px) { #home .in { padding-top: 206px; } }   /* 폰 세로: 연결 버튼이 점수판 자리 아래로 내려감 */
@media (min-width: 1600px) and (min-height: 900px) { #home .in { zoom: 1.15; } }
@media (prefers-reduced-motion: reduce) { #home .in { animation: none; } #home .mc { transition: none; } #home .mc .fill, #home .lnk { animation: none !important; } }
/* 메뉴: 나가기 줄(맨 위) */
#menuExit { position: relative; display: grid; grid-template-columns: auto 1fr; align-items: center; column-gap: 12px; row-gap: 2px; width: 100%; min-height: 56px; margin: 0 0 20px; padding: 8px 14px; box-sizing: border-box; border: 0; border-left: 3px solid var(--me-hi); background: rgba(61,111,214,.14); color: var(--ink); text-align: left; cursor: pointer; font-family: var(--bc-kr); }
#menuExit i { grid-row: 1 / span 2; width: 0; height: 0; border-right: 11px solid #fff; border-top: 8px solid transparent; border-bottom: 8px solid transparent; }
#menuExit b { font: 800 16px var(--bc-kr); color: #fff; } #menuExit small { grid-column: 2; font: 600 13px/1.35 var(--bc-kr); color: rgba(220,228,245,.78); }
#menuExit:hover { background: rgba(61,111,214,.26); }
#matchSet p.rule { margin: 14px 0 18px; }
#menuExit:focus-visible { outline: 2px solid var(--me-hi); outline-offset: 2px; }
`;

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const GL_TUT = '<svg viewBox="0 0 120 120" aria-hidden="true"><path d="M20 96 L62 20 L104 96 Z" fill="none" stroke="#fff" stroke-width="7" stroke-linejoin="round" opacity=".18"/><g fill="#fff"><rect x="22" y="78" width="20" height="10" transform="skewX(-20)"/><rect x="46" y="62" width="20" height="26" transform="skewX(-20)" opacity=".8"/><rect x="70" y="44" width="20" height="44" transform="skewX(-20)" fill="#6f97ff"/></g></svg>';
const GL_DRILL = '<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="42" fill="none" stroke="#ff4d2e" stroke-width="7"/><circle cx="60" cy="60" r="24" fill="none" stroke="#ff4d2e" stroke-width="5" opacity=".6"/><circle cx="60" cy="60" r="8" fill="#ff4d2e"/><path d="M60 8v18M60 94v18M8 60h18M94 60h18" stroke="#fff" stroke-width="5"/></svg>';
const EXIT = { car: ['스토리 모드로 나가기', '사다리에서 상대를 다시 골라요'], prac: ['연습으로 나가기', '연습 고르는 화면으로 가요'], duel: ['대전으로 나가기', '대전 고르는 화면으로 가요'], ladder: ['홈으로', '스토리 모드, 연습 모드, 대전 모드를 골라요'] };

export function makeHome(G) {
  if (!document.getElementById('homeCss')) { const st = document.createElement('style'); st.id = 'homeCss'; st.textContent = CSS; document.head.append(st); }
  const root = el('div', 'hidden'); root.id = 'home';
  root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-labelledby', 'homeT');
  // 메뉴(#helpPanel, z 4)보다 앞에 둠: 같은 층이라 메뉴가 홈 위에 뜸
  const hp = G.menuEl; if (hp && hp.parentNode) hp.before(root); else document.body.append(root);
  let view = 'main', resume = false;

  function storyCard() {
    const pr = G.prog(), won = pr ? pr.beaten.length : 0;
    const nextN = !pr ? 1 : Math.min(CAREER_N, Math.max(1, [...Array(CAREER_N)].map((_, i) => i + 1).find(n => n <= pr.unlocked && !pr.beaten.includes(n)) || pr.unlocked || 1));
    const p = persona(nextN), first = !pr || pr.name === null, all = won >= CAREER_N;
    const mi = pr && meImg(pr.look);
    const sub = first ? '이름과 그림을 정하고 가상 선수 10명에게 차례로 도전해요' : all ? '10명을 모두 이겼어요. 다시 겨뤄 볼 수 있어요' : '가상 선수 10명을 차례로 이겨요';
    return `<button type="button" class="mc story" data-go="car">
      <span class="tg">메인 모드</span>
      <span class="art"><img class="op" alt="" src="${esc(portrait(p.n))}">${mi ? `<img class="mi" alt="" src="${esc(mi)}"><i class="vb"></i>` : ''}</span>
      <span class="tx"><b>스토리 모드</b><small>${sub}</small>
        ${first ? '' : `<span class="pg"><span>이긴 상대</span><b>${won}</b><em>/ ${CAREER_N}</em></span>`}
        ${!first && !all ? `<span class="nx">다음 상대 ${esc(p.name)}</span>` : ''}</span>
      <span class="fill"></span></button>`;
  }
  function renderMain() {
    root.innerHTML = `<div class="sl a"></div><div class="sl b"></div><div class="sl c"></div><div class="in">
      <div class="hrow"><div class="hd"><div class="kick"><i></i><span>2026 폰민턴 오픈</span></div><h2 id="homeT">폰민턴</h2>
        <p>휴대폰이 라켓, 이 화면이 경기장이에요. 무엇을 할까요?</p></div>
        ${resume ? '<button type="button" class="btn res" data-a="resume">하던 경기로</button>' : ''}</div>
      <div class="cards" role="group" aria-label="모드">
        ${storyCard()}
        <button type="button" class="mc prac" data-go="prac"><span class="tg">혼자</span><span class="art"><img alt="" src="assets/img/hero_racket.webp"></span>
          <span class="tx"><b>연습 모드</b><small>컴퓨터와 경기, 튜토리얼, 라켓 시험</small></span><span class="fill"></span></button>
        <button type="button" class="mc duo" data-go="duel"><span class="tg">둘이서</span><span class="art"><img class="l" alt="" src="assets/img/me/m.webp"><i class="vb"></i><img class="r" alt="" src="assets/img/me/f.webp"></span>
          <span class="tx"><b>대전 모드</b><small>한 화면에서 또는 온라인으로 친구와</small></span><span class="fill"></span></button>
      </div></div>`;
  }
  function head(kick, title, sub) {
    return `<div class="hrow"><div class="hd"><div class="kick"><i></i><span>${kick}</span></div><h2 id="homeT">${title}</h2><p>${sub}</p></div>
      <div class="hb">${resume ? '<button type="button" class="btn res" data-a="resume">하던 경기로</button> ' : ''}<button type="button" class="btn back" data-a="back">뒤로</button></div></div>`;
  }
  function renderPrac() {
    const pr = G.prog(), d = G.diff(), s = G.spd();
    root.innerHTML = `<div class="sl a"></div><div class="sl b"></div><div class="sl c"></div><div class="in sub">
      ${head('연습 모드', '무엇을 연습할까요?', '혼자서 라켓 하나로 해요')}
      <div class="pr">
        <div class="mc box prac" role="group" aria-labelledby="hmVsT"><span class="tg">컴퓨터와</span><span class="art"><img alt="" src="assets/img/hero_racket.webp"></span>
          <span class="tx"><b id="hmVsT">컴퓨터와 경기</b><small>11점 내기, 3게임 중 2게임 먼저</small></span>
          <div class="set">
            <div class="f"><h4 id="hmDiffL">난이도</h4>
            <div class="seg" role="radiogroup" aria-labelledby="hmDiffL">${G.DIFF_ORDER.map(k => `<button type="button" role="radio" data-d="${k}" aria-checked="${k === d}" class="${k === d ? 'on' : ''}">${esc(G.DIFF[k].name)}</button>`).join('')}</div>
            </div><div class="f"><h4>공 속도</h4>
            <label class="hspd"><input type="range" min="${G.SPD_MIN}" max="${G.SPD_MAX}" step="0.1" value="${s}" aria-label="공 속도"><b>×${s.toFixed(1)}</b></label>
            <span class="hint">×1.0이 실제 프로 경기 속도예요</span></div>
            <button type="button" class="btn pri" data-go="1p">경기 시작</button>
          </div><span class="fill"></span></div>
        <div class="side">
          <button type="button" class="mc row" data-go="tut"><span class="art"><span class="gl">${GL_TUT}</span></span>
            <span class="tx">${pr && !pr.tutDone ? '<span class="nx">처음이면 여기부터</span>' : ''}<b>튜토리얼</b><small>라켓 휘두르는 법을 8단계로 익혀요</small></span><span class="fill"></span></button>
          <button type="button" class="mc row" data-go="drill"><span class="art"><span class="gl">${GL_DRILL}</span></span>
            <span class="tx"><b>라켓 시험</b><small>공 24개로 내 스윙이 뜻대로 인식되는지 재요</small></span><span class="fill"></span></button>
        </div>
      </div></div>`;
    const sl = root.querySelector('.hspd input'), lb = root.querySelector('.hspd b');
    const paint = () => { sl.style.setProperty('--p', ((+sl.value - G.SPD_MIN) / (G.SPD_MAX - G.SPD_MIN) * 100).toFixed(1) + '%'); lb.textContent = `×${(+sl.value).toFixed(1)}`; };
    paint();
    sl.addEventListener('input', () => { G.setSpd(+sl.value); paint(); });
    sl.addEventListener('keydown', e => e.stopPropagation());
  }
  function renderDuel() {
    const code = G.onlCode();
    root.innerHTML = `<div class="sl a"></div><div class="sl b"></div><div class="sl c"></div><div class="in sub">
      ${head('대전 모드', '누구와 겨룰까요?', '친구와 1 : 1로 겨뤄요')}
      <div class="du" role="group" aria-label="대전">
        <button type="button" class="mc duo" data-go="2p"><span class="tg">한 화면</span><span class="art"><img class="l" alt="" src="assets/img/me/m.webp"><i class="vb"></i><img class="r" alt="" src="assets/img/me/f.webp"></span>
          <span class="tx"><b>한 화면에서</b><small>이 화면 하나로 둘이 같이 봐요</small><span class="rk"><span><i></i>P1 남색 라켓</span><span><i class="o"></i>P2 라임 라켓</span></span></span><span class="fill"></span></button>
        <button type="button" class="mc duo onl" data-go="on"><span class="tg">온라인</span><span class="art"><i class="scr l"></i><i class="lnk"></i><i class="scr r"></i></span>
          <span class="tx"><b>온라인</b><small>${code ? `방 ${esc(code)}로 돌아가요` : '멀리 있는 친구와 방 코드로 만나요'}</small><span class="rk"><span><i></i>화면과 라켓 하나씩</span></span></span><span class="fill"></span></button>
      </div></div>`;
  }
  function render() {
    if (view === 'prac') renderPrac(); else if (view === 'duel') renderDuel(); else renderMain();
    root.querySelectorAll('img').forEach(im => im.addEventListener('error', () => im.remove(), { once: true }));
  }
  function show(v, focus = true) {
    view = v; render(); root.scrollTop = 0;
    if (focus) setTimeout(() => { const f = root.querySelector('.mc[data-go], [data-go]'); if (f && !root.classList.contains('hidden') && !root.inert) f.focus({ preventScroll: true }); }, 30);
  }
  root.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.d) { G.setDiff(b.dataset.d); root.querySelectorAll('[data-d]').forEach(x => { const on = x.dataset.d === b.dataset.d; x.classList.toggle('on', on); x.setAttribute('aria-checked', String(on)); }); return; }
    if (b.dataset.a === 'back') { show('main'); return; }
    if (b.dataset.a === 'resume') { close(); return; }
    const g = b.dataset.go; if (!g) return;
    if (g === 'prac' || g === 'duel') { show(g); return; }
    G.go(g);
  });
  // Esc: 연습, 대전 화면이면 뒤로 (홈 첫 화면이면 메뉴가 열림)
  addEventListener('keydown', e => { if (e.key === 'Escape' && on() && view !== 'main' && G.menuEl && G.menuEl.classList.contains('hidden') && !document.querySelector('#pair:not(.hidden), #room:not(.hidden)')) { e.preventDefault(); e.stopImmediatePropagation(); show('main'); } }, true);
  function open(v = 'main', opt = {}) { resume = !!opt.resume; root.classList.remove('hidden'); show(v); }
  function close() { root.classList.add('hidden'); resume = false; }
  const on = () => !root.classList.contains('hidden');

  // ---- 메뉴: 맨 위 나가기 줄, 지금 경기 설정 묶음 ----
  const exitB = document.getElementById('menuExit'), setEl = document.getElementById('matchSet');
  function syncMenu() {
    if (!G.menuEl || G.menuEl.classList.contains('hidden')) return;
    const w = on() ? null : G.where(), st = G.menuState();
    if (exitB) { exitB.classList.toggle('hidden', !w); if (w) { exitB.querySelector('b').textContent = EXIT[w][0]; exitB.querySelector('small').textContent = EXIT[w][1]; } }
    if (setEl) {
      setEl.classList.toggle('hidden', on() || w === 'ladder');
      const dh = document.getElementById('diffHd'), ds = document.getElementById('diffSeg');
      for (const x of [dh, ds]) if (x) x.classList.toggle('hidden', !!st.car);   // 스토리 모드: 난이도는 상대가 정함
    }
  }
  if (exitB) exitB.addEventListener('click', () => G.exit());
  if (G.menuEl) new MutationObserver(syncMenu).observe(G.menuEl, { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(syncMenu).observe(root, { attributes: true, attributeFilter: ['class'] });

  return { el: root, open, close, on, show, get view() { return view; }, syncMenu };
}
