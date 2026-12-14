// 홈 화면 (12-19 사용자): 처음 열면 스토리 모드 / 연습 모드 / 대전 모드 세 카드. 연습, 대전은 고르는 화면이 하나 더 있음
//   계층: 홈 → 모드 화면(스토리 사다리, 연습 고르기, 대전 고르기) → 경기. 나가기는 늘 한 단계 위로 (메뉴의 나가기 버튼, 결과 화면, 사다리의 '홈')
//   3D 경기장은 뒤에 어둡게 깔림(경기는 멈춤: game3d.js localHold). 모드를 실제로 바꾸는 일은 game3d.js가 G.go(k)로 함
//   메뉴(#helpPanel)의 나가기 버튼(#menuExit)과 '지금 경기' 설정 묶음(#matchSet)도 여기서 맞춤
//   연습 화면: 컴퓨터와 경기 + 튜토리얼, 레슨(기술 고르기 화면 → 그 공만 계속, js/badminton/tutorial.js want), 라켓 시험, 관전 모드(두 선수 모두 컴퓨터)
//   관전 모드는 홈이 다시 열리면(메뉴 나가기, 결과 화면) 꺼짐
// G: { LS, prog() 스토리 진행|null, diff(), setDiff(k), DIFF, DIFF_ORDER, spd(), setSpd(v), SPD_MIN, SPD_MAX,
//      go(k) k = car | 1p | tut | drill | 2p | on, where() 'car'|'prac'|'duel'|'ladder', exit() 메뉴 나가기, menuState() { car, guest, mp2 }, onlCode(),
//      watch(on)?, watching()? (있으면 씀. 없으면 window.__pb.setWatch와 관전 표시(#watchChip)로) }
import { CAREER_N, persona, portrait, meImg } from './career.js?v=20261214t34';

const CSS = `
#home { position: fixed; inset: 0; z-index: 4; overflow-y: auto; overflow-x: hidden; font-family: var(--bc-kr); color: var(--ink);
  background: radial-gradient(ellipse at 28% 30%, rgba(22,40,92,.72), rgba(4,6,12,.9) 70%); }
#home .sl { position: fixed; top: -10%; bottom: -10%; transform: skewX(-18deg); pointer-events: none; }
#home .sl.a { left: 58%; width: 9%; background: rgba(61,111,214,.13); } #home .sl.b { left: 69%; width: 1.2%; background: rgba(61,111,214,.3); }
#home .sl.c { left: 71.4%; width: 3%; opacity: .35; background: repeating-linear-gradient(-60deg, transparent 0 6px, rgba(255,255,255,.22) 6px 8px); }
#home .in { position: relative; box-sizing: border-box; max-width: 1400px; min-height: 100%; margin: 0 auto; padding: clamp(70px, 9vh, 96px) clamp(18px, 3.6vw, 56px) clamp(84px, 12vh, 110px); display: flex; flex-direction: column; gap: clamp(14px, 2.6vh, 26px); animation: eaIn .4s cubic-bezier(.2,.8,.2,1); }
#home h2 { margin: 6px 0 0; font: italic 900 clamp(46px, 6.4vw, 84px)/.95 var(--bc-kr); letter-spacing: -.06em; transform: skewX(-7deg); padding: .04em .2em 4px 2px; color: #fff; }
#home .in.sub h2 { font-size: clamp(40px, 4.8vw, 66px); }
#home .hrow { display: flex; align-items: flex-end; justify-content: space-between; gap: 14px 18px; flex-wrap: wrap; }
/* 큰 카드 (사다리 카드 모양: 위 색 막대, 오른쪽 아래 잘린 모서리, 이름표) */
#home .cards { display: grid; grid-template-columns: 1.3fr 1fr 1fr; gap: 14px; }
#home .mc { position: relative; display: flex; flex-direction: column; min-width: 0; min-height: clamp(300px, 50vh, 500px); padding: 0; border: 0; background: rgba(16,21,36,.9); color: #fff; text-align: left; font-family: var(--bc-kr); overflow: hidden;
  clip-path: polygon(0 0, 100% 0, 100% calc(100% - 18px), calc(100% - 18px) 100%, 0 100%); transition: transform .15s, background .15s; }
#home button.mc { cursor: pointer; }
#home .mc::before { content: ''; position: absolute; left: 0; right: 0; top: 0; height: 5px; background: var(--me); z-index: 3; }
#home .mc.story::before { background: var(--hot); }
#home .mc.duo::before { background: linear-gradient(90deg, var(--me) 50%, var(--op) 50%); }
#home button.mc:hover, #home button.mc:not(.af):focus-visible { transform: translateY(-3px); background: rgba(30,40,66,.95); }
#home button.mc:focus-visible { outline: none; }
#home button.mc:not(.af):focus-visible::after { content: ''; position: absolute; inset: 0; z-index: 4; box-shadow: inset 0 0 0 3px var(--me-hi); pointer-events: none; }
#home .mc .tg { position: absolute; left: 0; top: 18px; z-index: 3; padding: 5px 22px 5px 16px; background: #fff; color: #0a0e18; font: 900 13px var(--bc-kr); clip-path: polygon(0 0, 100% 0, calc(100% - 10px) 100%, 0 100%); }
#home .mc .art { position: relative; flex: 1 1 auto; min-height: 140px; overflow: hidden; background: linear-gradient(180deg, #24304f, #121828); }
#home .mc .art::after { content: ''; position: absolute; inset: 0; background: linear-gradient(180deg, transparent 55%, rgba(16,21,36,.95)); pointer-events: none; }
#home .mc .art img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: center 20%; }
#home .mc.prac .art { background: radial-gradient(ellipse at 60% 40%, rgba(61,111,214,.55), #121828 70%); }
#home .mc.prac .art::before, #home .mc.duo .art::before { content: ''; position: absolute; inset: 0; background: repeating-linear-gradient(-60deg, transparent 0 10px, rgba(255,255,255,.05) 10px 12px); }
#home .mc.prac .art img { inset: 8% 10% 4%; width: 80%; height: 88%; object-fit: contain; object-position: center; filter: drop-shadow(0 14px 22px rgba(0,0,0,.5)); }
/* 두 사람 카드 (12-13 사용자): 사선(.vb)을 경계로 왼쪽 그림은 .hl, 오른쪽 그림은 .hr 안에서만 보임 (서로 넘어가지 않음).
   오른쪽 사람은 좌우로 뒤집어 마주 보게 하고, 얼굴이 사선에 안 걸리게 오른쪽 아래로 내림. --a 사선 위 끝, --b 아래 끝, --w 사선 굵기 */
#home .mc.story .art { --a: 47%; --b: 35%; --w: 3%; }
#home .mc.duo .art { --a: 55%; --b: 43%; --w: 3%; }
#home .mc .art .hl, #home .mc .art .hr { position: absolute; inset: 0; }
#home .mc .art .hl { clip-path: polygon(0 0, var(--a) 0, var(--b) 100%, 0 100%); z-index: 1; }
#home .mc .art .hr { clip-path: polygon(calc(var(--a) + var(--w)) 0, 100% 0, 100% 100%, calc(var(--b) + var(--w)) 100%); }
#home .mc .art .vb { position: absolute; inset: 0; z-index: 2; clip-path: polygon(var(--a) 0, calc(var(--a) + var(--w)) 0, calc(var(--b) + var(--w)) 100%, var(--b) 100%); }
#home .mc.story .art .vb { background: var(--hot); opacity: .9; }
#home .mc.duo .art .vb { background: var(--op); }
#home .mc.duo .art .vb::before { content: ''; position: absolute; inset: 0; background: var(--me); clip-path: polygon(var(--a) 0, calc(var(--a) + var(--w) / 2) 0, calc(var(--b) + var(--w) / 2) 100%, var(--b) 100%); }
#home .mc.story .art img.mi { width: 56%; object-position: center 15%; }
#home .mc.story .art img.op { left: auto; right: 0; width: 72%; transform: translate(15%, 8%) scale(-1.14, 1.14); }
#home .mc.story .art img.op.solo { width: 100%; transform: none; }
#home .mc.duo .art img.l { width: 60%; transform: translateX(-4%) scale(1.06); }
#home .mc.duo .art img.r { left: auto; right: 0; width: 60%; transform: translate(22%, 6%) scale(-1.14, 1.14); }
#home .mc .tx { position: relative; z-index: 2; display: flex; flex-direction: column; gap: 6px; padding: 14px 22px 26px; }
#home .mc .tx > b { font: italic 900 clamp(30px, 3.2vw, 48px)/1 var(--bc-kr); letter-spacing: -.05em; transform: skewX(-7deg); padding-right: .2em; }
#home .mc .tx > small { font: 700 16px/1.4 var(--bc-kr); color: var(--dim); }
#home .mc .tx .pg { display: flex; align-items: baseline; gap: 8px; margin-top: 2px; font: 800 15px var(--bc-kr); color: var(--dim); }
#home .mc .tx .pg b { font: italic 900 34px/1 var(--bc-num); color: #fff; } #home .mc .tx .pg em { font: italic 800 20px var(--bc-num); color: var(--dim); font-style: italic; }
#home .mc .tx .nx { align-self: flex-start; padding: 2px 14px 2px 10px; background: var(--op); color: #0f1b33; font: 900 14px var(--bc-kr); clip-path: polygon(0 0, 100% 0, calc(100% - 8px) 100%, 0 100%); }
#home .mc .fill { position: absolute; left: 0; right: 0; bottom: 0; height: 5px; z-index: 3; background: repeating-linear-gradient(-60deg, var(--me) 0 6px, var(--me-hi) 6px 9px); background-size: 18px 100%; }
#home .mc.story .fill { background: repeating-linear-gradient(-60deg, var(--hot) 0 6px, #ff8a6e 6px 9px); background-size: 18px 100%; animation: eaStripe 1.2s linear infinite; }
#home .cards .mc.prac .fill, #home .cards .mc.duo .fill { animation: eaStripe 1.2s linear infinite; }   /* 12-13 사용자: 연습, 대전 카드도 파란 막대가 움직임 */
#home button.mc:hover .fill, #home button.mc:not(.af):focus-visible .fill { animation: eaStripe 1.2s linear infinite; }
/* 버튼 (사다리와 같은 모양) */
#home .btn { display: inline-flex; align-items: center; justify-content: center; gap: 10px; min-height: 48px; padding: 0 26px; border: 0; background: rgba(255,255,255,.12); color: #fff; font: 800 16px var(--bc-kr); cursor: pointer; clip-path: polygon(12px 0, 100% 0, calc(100% - 12px) 100%, 0 100%); }
#home .btn:hover { background: rgba(255,255,255,.18); }
#home .btn.pri { min-height: 64px; padding: 0 36px 0 30px; background: #fff; color: #0a0e18; font: italic 900 24px var(--bc-kr); letter-spacing: -.04em; clip-path: polygon(18px 0, 100% 0, calc(100% - 18px) 100%, 0 100%); }
#home .btn.pri:hover { background: #eef2fb; }
#home .btn:focus-visible { outline: 3px solid var(--me-hi); outline-offset: -3px; clip-path: none; }
/* 뒤로, 홈으로: 모든 화면에서 왼쪽 아래 같은 자리, 같은 모양 (스토리 모드 선수 화면의 '홈으로'와 같음, career.js) */
#home .btn.back { position: absolute; left: 32px; bottom: 26px; z-index: 3; min-height: 60px; padding: 0 32px 0 24px; gap: 10px; background: rgba(255,255,255,.18); font: italic 900 22px var(--bc-kr); letter-spacing: -.03em; }
#home .btn.back .ic { width: 24px; height: 24px; flex: none; }
#home .btn.back:hover { background: rgba(255,255,255,.28); }
#home .in.sub { padding-bottom: 112px; }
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
#home .side { display: grid; grid-auto-rows: 1fr; gap: 10px; }
#home .mc.row { flex-direction: row; align-items: stretch; min-height: 104px; }
#home .mc.row .art { flex: 0 0 26%; min-height: 0; }
#home .mc.row.wt::before { background: linear-gradient(90deg, var(--me) 50%, var(--op) 50%); }
/* 레슨: 기술 고르기 */
#home .ls { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
#home .mc.lt { min-height: clamp(130px, 22vh, 200px); justify-content: flex-end; }
#home .mc.lt::before { background: #7dff9a; } #home .mc.lt.o::before { background: #ff8a2a; } #home .mc.lt.s::before, #home .mc.lt.x::before { background: #fff; }
#home .mc.lt .tx { padding: 18px 20px 22px; }
#home .mc.lt .rg { display: inline-flex; align-items: center; gap: 8px; font: 800 14px var(--bc-kr); color: var(--dim); }
#home .mc.lt .rg i { width: 14px; height: 14px; border-radius: 50%; background: #7dff9a; } #home .mc.lt.o .rg i { background: #ff8a2a; }
/* 혼합: 섞을 기술 고르기 (켜고 끄는 큰 칸, 기본은 모두) */
#home .mx { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
#home .mx button { display: flex; align-items: center; gap: 14px; min-height: 64px; padding: 0 18px; border: 0; background: rgba(16,21,36,.9); color: rgba(255,255,255,.7); font: italic 900 22px var(--bc-kr); letter-spacing: -.03em; text-align: left; cursor: pointer; clip-path: polygon(10px 0, 100% 0, calc(100% - 10px) 100%, 0 100%); }
#home .mx button i { display: grid; place-items: center; width: 26px; height: 26px; flex: none; box-sizing: border-box; border: 3px solid rgba(255,255,255,.45); font: normal 900 17px/1 var(--bc-kr); color: var(--me); }
#home .mx button:hover { background: rgba(30,40,66,.95); color: #fff; }
#home .mx button[aria-checked="true"] { background: var(--me); color: #fff; }
#home .mx button[aria-checked="true"] i { background: #fff; border-color: #fff; } #home .mx button[aria-checked="true"] i::after { content: '✓'; }
#home .mx button:focus-visible { outline: 3px solid var(--me-hi); outline-offset: -3px; clip-path: none; }
#home .mxf { display: flex; align-items: center; gap: 12px 18px; flex-wrap: wrap; }
#home .mxf .hint { font: 700 15px var(--bc-kr); color: var(--dim); }
#home .btn.pri[aria-disabled="true"] { background: rgba(255,255,255,.14); color: rgba(255,255,255,.45); cursor: not-allowed; }
#home .mc.lt .tx > b { font-size: clamp(28px, 2.8vw, 40px); }
#home .mc.row .art::after { background: linear-gradient(90deg, transparent 55%, rgba(16,21,36,.95)); }
#home .mc.row .tx { justify-content: center; gap: 4px; padding: 14px 20px 18px 16px; }
#home .mc.row .tx > b { font-size: clamp(24px, 2.3vw, 34px); }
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
/* 홈 첫 화면 제목 (12-13 사용자: 작은 태그를 없애고 큰 제목을 '2026 폰민턴 오픈'으로) */
#home h2.ttl span { display: inline-block; white-space: nowrap; padding: .12em .2em .1em .06em; margin: -.12em -.2em -.1em -.06em; } #home h2.ttl .yr { color: var(--hot); margin-right: .02em; }   /* 기울인 글자 끝(특히 2026의 6)과 위아래가 그라데이션 글자 칠(background-clip) 상자 밖으로 나가 잘렸음 → 칠하는 상자를 넓히고 바깥 여백으로 자리는 그대로 */
/* 12-13 사용자: 제목 시안 2의 금속 글씨 그라데이션만 (흰 은빛, 2026은 빨간 금속) */
#home h2.ttl { filter: drop-shadow(0 3px 0 #0b1020) drop-shadow(0 10px 20px rgba(0,0,0,.55)); text-shadow: none; }
#home h2.ttl span:last-child { background: linear-gradient(180deg, #ffffff 0%, #eef2fa 30%, #9aa6bd 49%, #4b566e 51%, #c6cfdf 70%, #ffffff 100%); -webkit-background-clip: text; background-clip: text; color: transparent; }
#home h2.ttl .yr { background: linear-gradient(180deg, #ffb39e 0%, #ff6a47 45%, #c22a12 51%, #ff4d2e 75%, #ff9a7e 100%); -webkit-background-clip: text; background-clip: text; color: transparent; }
/* 대전 카드 위 i 버튼 + 안내 창 */
#home .dw { position: relative; display: flex; min-width: 0; } #home .dw > .mc { flex: 1 1 auto; }
#home .ib { position: absolute; right: 0; bottom: calc(100% + 12px); z-index: 5; display: grid; place-items: center; width: 48px; height: 48px; padding: 0; border: 2px solid rgba(255,255,255,.7); border-radius: 50%; background: rgba(16,21,36,.92); color: #fff; font: italic 900 24px/1 Georgia, "Times New Roman", serif; cursor: pointer; transition: background .15s, transform .15s; }
#home .ib:hover { background: var(--me); transform: scale(1.06); }
#home .ib:focus-visible { outline: 3px solid var(--me-hi); outline-offset: 3px; }
#home .ib.pulse { animation: hiPulse 1.8s ease-out .7s 1 both; }
@keyframes hiPulse { 0% { box-shadow: 0 0 0 0 rgba(111,151,255,.9); background: rgba(16,21,36,.92); } 20% { background: var(--me); } 45% { box-shadow: 0 0 0 18px rgba(111,151,255,0); } 50% { box-shadow: 0 0 0 0 rgba(111,151,255,.9); } 70% { background: var(--me); } 95%, 100% { box-shadow: 0 0 0 18px rgba(111,151,255,0); background: rgba(16,21,36,.92); } }
@media (min-width: 1001px) { #home .hrow.ih { padding-right: 64px; } }
/* 좁은 화면(휴대폰, 태블릿 세로): i 버튼을 대전 모드 카드 위에 겹치지 않고 카드 바로 아래 오른쪽에 (12-14 사용자) */
@media (max-width: 1000px) { #home .dw { display: contents; } #home .ib { position: static; grid-column: -2 / -1; justify-self: end; width: 44px; height: 44px; font-size: 22px; } }
@media (min-width: 601px) and (max-width: 1000px) { #home .cards .mc:not(.story) { min-height: clamp(240px, 40vh, 420px); } }   /* 태블릿 세로: 카드 아래 i 버튼이 첫 화면에 보이게 */
@media (max-height: 560px) and (min-width: 601px) and (max-width: 1000px) { #home .ib { justify-self: start; } }   /* 가로로 낮은 화면: 오른쪽 아래 소리 켜기 표시와 겹치지 않게 카드 아래 왼쪽 */
#home .hib { position: fixed; inset: 0; z-index: 20; display: grid; place-items: center; padding: 16px; background: rgba(3,5,10,.72); }
#home .hib[hidden] { display: none; }
body:has(#home:not(.hidden) .hib:not([hidden])) #dock { visibility: hidden; }
#home .hi { position: relative; box-sizing: border-box; display: flex; flex-direction: column; width: min(620px, 100%); min-height: min(530px, calc(100vh - 32px)); max-height: calc(100vh - 32px); max-height: calc(100dvh - 32px); overflow-y: auto; padding: 22px 28px 24px; background: #101524; color: #fff; word-break: keep-all;
  clip-path: polygon(0 0, 100% 0, 100% calc(100% - 22px), calc(100% - 22px) 100%, 0 100%); animation: eaIn .25s cubic-bezier(.2,.8,.2,1); }
#home .hi::before { content: ''; position: absolute; left: 0; right: 0; top: 0; height: 5px; background: var(--me); }
#home .hi .hc { flex: 1 0 auto; }
#home .hi .ht { display: flex; align-items: center; gap: 12px; }
#home .hi .dots { display: flex; gap: 5px; flex: 1; }
#home .hi .dots i { width: 26px; height: 6px; background: rgba(255,255,255,.16); transform: skewX(-30deg); } #home .hi .dots i.on { background: var(--me-hi); }
#home .hi .btn.sk { min-height: 44px; padding: 0 18px; font-size: 15px; background: none; color: var(--dim); }
#home .hi .btn.sk:hover { color: #fff; background: rgba(255,255,255,.08); }
#home .hi h3 { margin: 10px 0 0; font: italic 900 clamp(30px, 4.4vw, 40px)/1.1 var(--bc-kr); letter-spacing: -.05em; transform: skewX(-7deg); padding-right: .2em; }
#home .hi .lead { margin: 8px 0 0; font: 700 17px/1.5 var(--bc-kr); color: rgba(220,228,245,.85); }
#home .hi .pic { display: flex; align-items: center; justify-content: center; height: 220px; margin: 16px 0 4px; background: radial-gradient(ellipse at 50% 55%, rgba(61,111,214,.32), rgba(16,21,36,0) 70%); }
#home .hi .pic svg { display: block; height: 100%; width: 100%; overflow: visible; }
#home .hi .lst { display: grid; gap: 10px; margin: 16px 0 0; padding: 0; list-style: none; }
#home .hi .lst li { display: grid; grid-template-columns: 96px 1fr; align-items: center; gap: 4px 16px; padding: 12px 14px; background: rgba(255,255,255,.05); border-left: 4px solid var(--me); }
#home .hi .lst li.st { border-color: var(--hot); } #home .hi .lst li.du { border-color: var(--op); }
#home .hi .lst b { font: italic 900 22px/1.1 var(--bc-kr); letter-spacing: -.03em; }
#home .hi .lst span { font: 700 15px/1.45 var(--bc-kr); color: rgba(220,228,245,.85); }
#home .hi .lst .ic { grid-row: span 2; display: flex; align-items: center; justify-content: center; height: 64px; }
#home .hi .lst .ic svg { display: block; width: 100%; height: 100%; overflow: visible; }
#home .hi .lst.k3 li { grid-template-columns: 96px 1fr; }
#home .hi .lst.md li { grid-template-columns: 1fr; }
#home .hi .ft { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 20px; }
#home .hi .ft .btn.pri { min-height: 56px; font-size: 21px; margin-left: auto; }
#home .hi .ft .btn.prev::before { content: ''; width: 0; height: 0; border-right: 9px solid currentColor; border-top: 6px solid transparent; border-bottom: 6px solid transparent; }
#home .hi .btn:focus-visible { outline: 3px solid var(--me-hi); outline-offset: -3px; clip-path: none; }
/* 그림: 휘두르기, 세기, 링, 체력 */
#home .hi .sw { transform-origin: 120px 150px; animation: hiSwing 1.8s cubic-bezier(.5,0,.3,1) infinite; }
@keyframes hiSwing { 0%, 12% { transform: rotate(-70deg); } 42% { transform: rotate(38deg); } 56%, 100% { transform: rotate(-70deg); } }
#home .hi .trail { stroke-dasharray: 210; animation: hiTrail 1.8s cubic-bezier(.5,0,.3,1) infinite; }
@keyframes hiTrail { 0%, 12% { stroke-dashoffset: 210; opacity: 0; } 20% { opacity: .9; } 42% { stroke-dashoffset: 0; opacity: .9; } 60%, 100% { stroke-dashoffset: 0; opacity: 0; } }
#home .hi .shu { animation: hiShu 1.8s cubic-bezier(.4,0,.6,1) infinite; }
@keyframes hiShu { 0% { transform: translate(-90px, -40px); opacity: 0; } 10% { opacity: 1; } 40% { transform: translate(0, 0); } 44% { transform: translate(0, 0); opacity: 1; } 70% { transform: translate(80px, -46px); opacity: 0; } 100% { transform: translate(80px, -46px); opacity: 0; } }
#home .hi .rg { transform-box: fill-box; transform-origin: center; animation: hiRing 1.6s ease-in infinite; }
@keyframes hiRing { 0% { transform: scale(2.2); opacity: 0; } 15% { opacity: .9; } 70% { transform: scale(1); opacity: 1; } 80%, 100% { transform: scale(1); opacity: 0; } }
#home .hi .sb { animation: hiStm 3.2s ease-in-out infinite; transform-box: fill-box; transform-origin: left center; }
@keyframes hiStm { 0%, 10% { transform: scaleX(1); } 55% { transform: scaleX(.3); fill: var(--hot); } 70% { transform: scaleX(.3); fill: var(--hot); } 100% { transform: scaleX(1); } }
#home .hi .pw rect { animation: eaPulse 1.6s infinite; } #home .hi .pw rect:nth-child(2) { animation-delay: .2s; } #home .hi .pw rect:nth-child(3) { animation-delay: .4s; }
#home .hi .wv { animation: eaPulse 1.2s infinite; } #home .hi .wv + .wv { animation-delay: .3s; }
@media (max-width: 600px) { #home .hi { padding: 18px 18px 20px; } #home .hi .pic { height: 150px; } #home .hi .lead { font-size: 16px; } #home .hi .lst li { grid-template-columns: 72px 1fr; padding: 10px; gap: 2px 12px; } #home .hi .lst .ic { height: 54px; } #home .hi .lst b { font-size: 20px; } #home .hi .lst span { font-size: 14px; } }
@media (max-height: 600px) { #home .hi .pic { height: 120px; margin-top: 10px; } #home .hi .lst .ic { height: 48px; } #home .hi .lst li { padding: 8px 12px; } }
/* 라켓 연결 말풍선은 뺌 (출시 전: 옆 '라켓 연결하기' 버튼과 같은 말이라 겹침) */
/* 홈이 떠 있는 동안 점수판, 서브 안내, 자막은 감춤 (뒤 경기장만 어둡게) */
body:has(#home:not(.hidden)) :is(#score, #serveHint, #toast, #toastR, #watchChip, #netMsg, #rotate, #chat, #chatOpen, #chatHeads, #gstart) { visibility: hidden; }
@media (max-width: 1000px) { #home .cards { grid-template-columns: 1fr 1fr; } #home .mc.story { grid-column: 1 / -1; min-height: 300px; } #home .pr { grid-template-columns: 1fr; } #home .ls { grid-template-columns: repeat(4, 1fr); } #home .mx { grid-template-columns: repeat(3, 1fr); } }
@media (max-width: 600px) {
  #home .in { padding-top: 132px; }
  #home .mc.box .set { grid-template-columns: 1fr; }
  #home .cards, #home .du { grid-template-columns: 1fr; }
  #home .ls, #home .mx { grid-template-columns: 1fr 1fr; } #home .mc.lt { flex-direction: column; min-height: 110px; }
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
@media (max-height: 560px) and (min-width: 601px) { #home .cards { grid-template-columns: 1.3fr 1fr 1fr; } #home .mc.story { grid-column: auto; } #home .mc .tx { padding: 10px 14px 18px; } #home .mc .tx > b { font-size: 28px; } #home .mc .tx > small { font-size: 14px; } #home .in { padding-top: 56px; gap: 12px; } #home h2 { font-size: 40px; } #home .hd p, #home .hd .kick { display: none; } #home .mc { min-height: 0; } #home .mc .art { flex: none; height: clamp(70px, 24vh, 130px); min-height: 0; } #home .mc.box .art { height: 80px; } #home .mc.row { min-height: 78px; } #home .mc.row .tx > small { display: none; } }
@media (orientation: portrait) and (pointer: coarse) and (max-width: 700px) { #home .in { padding-top: 84px; } }   /* 폰 세로: 홈에선 연결, 메뉴 줄이 맨 위(20px)라 그 아래부터 (css/game-ui.css) */
@media (min-width: 1600px) and (min-height: 900px) { #home .in { zoom: 1.15; } }
@media (prefers-reduced-motion: reduce) { #home .in { animation: none; } #home .mc { transition: none; } #home .mc .fill, #home .lnk, #home .ib, #home .hi, #home .hi * { animation: none !important; } }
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
const GL_LES = '<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="40" fill="none" stroke="#7dff9a" stroke-width="7"/><path d="M60 30 L60 74 M44 60 L60 78 L76 60" fill="none" stroke="#fff" stroke-width="8" stroke-linejoin="round" stroke-linecap="round"/></svg>';
// 관전 모드: 화면 틀 안에서 두 선수(남색, 라임)가 셔틀을 주고받는 것을 봄 (출시 전: skewX로 사각형이 밀려 깨져 보였음 → 기울기는 좌표로 직접)
const GL_WATCH = '<svg viewBox="0 0 120 120" aria-hidden="true"><rect x="12" y="20" width="96" height="72" rx="9" fill="none" stroke="#fff" stroke-width="7"/><path d="M44 106 H76" stroke="#fff" stroke-width="7" stroke-linecap="round"/>'
  + '<path d="M42 52 Q60 18 78 52" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-dasharray="1 8" opacity=".85"/><circle cx="60" cy="35" r="6" fill="#fff"/>'
  + '<circle cx="35" cy="55" r="7.5" fill="#3d6fd6"/><path d="M24 86 L31 66 H44 L39 86 Z" fill="#3d6fd6"/><circle cx="85" cy="55" r="7.5" fill="#c9e03a"/><path d="M96 86 L89 66 H76 L81 86 Z" fill="#c9e03a"/></svg>';
// 레슨 기술 (js/badminton/tutorial.js LES_IDS와 같은 이름): [기술, 이름, 원 색 g 초록 | o 주황 | s 없음(서브), 한 줄]
// 출시 전 (사용자): 서브부터, 마지막 칸은 혼합(고른 기술을 섞어서) → 4개씩 두 줄. c: g 초록 원 | o 주황 원 | s 없음(서브) | x 없음(혼합, 12-14 사용자: '여러 색' 표시 뺌)
const LES_PICK = [['serve', '서브', 's', '숏 서브와 롱 서브를 번갈아 넣어요'], ['clear', '클리어', 'g', '멀리 높게 보내요'], ['drop', '드롭', 'g', '네트 앞에 떨어뜨려요'], ['smash', '스매시', 'g', '세게 내리쳐요'],
  ['hairpin', '헤어핀', 'o', '네트 앞 공을 살짝 넘겨요'], ['lift', '리프트', 'o', '아래에서 크게 퍼 올려요'], ['drive', '드라이브', 'o', '가슴 높이 공을 빠르게 밀어요'], ['mix', '혼합', 'x', '고른 기술을 섞어서 받아요']];
const MIX_IDS = LES_PICK.filter(r => r[0] !== 'mix').map(r => r[0]), MIX_KEY = 'pbLesMix';   // 혼합에서 고를 수 있는 기술, 고른 것 기억
const GL_DRILL = '<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="42" fill="none" stroke="#ff4d2e" stroke-width="7"/><circle cx="60" cy="60" r="24" fill="none" stroke="#ff4d2e" stroke-width="5" opacity=".6"/><circle cx="60" cy="60" r="8" fill="#ff4d2e"/><path d="M60 8v18M60 94v18M8 60h18M94 60h18" stroke="#fff" stroke-width="5"/></svg>';
const INFO_KEY = 'pbHomeInfo';   // 홈 i 버튼을 한 번 반짝였는지
const C_ME = '#3d6fd6', C_HI = '#6f97ff', C_HOT = '#ff4d2e', C_OP = '#c9e03a', C_OK = '#2ad07c', C_RING = '#ffd166';
// 휴대폰이 라켓, 이 화면이 경기장
const PIC_LINK = `<svg viewBox="0 0 320 190"><rect x="14" y="26" width="208" height="128" rx="6" fill="#0a0e18" stroke="#fff" stroke-width="5"/>
  <path d="M44 134 L76 50 H160 L192 134 Z" fill="${C_ME}" opacity=".35"/><path d="M44 134 L76 50 H160 L192 134 Z M118 50 V134 M60 92 H176" fill="none" stroke="#fff" stroke-width="2.5" opacity=".7"/>
  <rect x="98" y="154" width="40" height="10" fill="#fff"/><rect x="78" y="164" width="80" height="6" fill="#fff"/>
  <path class="wv" d="M232 72 q12 18 0 36" fill="none" stroke="${C_HI}" stroke-width="5" stroke-linecap="round"/><path class="wv" d="M244 62 q20 28 0 56" fill="none" stroke="${C_HI}" stroke-width="5" stroke-linecap="round"/>
  <rect x="262" y="48" width="46" height="86" rx="8" fill="#0a0e18" stroke="#fff" stroke-width="5"/><rect x="270" y="58" width="30" height="58" rx="2" fill="${C_ME}"/><circle cx="285" cy="125" r="3.5" fill="#fff"/></svg>`;
// 휘두르기: 손에 쥔 휴대폰이 호를 그리며 휘둘리고 공이 맞고 날아감
const PIC_SWING = `<svg viewBox="28 8 204 156"><path class="trail" d="M40 121 A85 85 0 0 1 172 83" fill="none" stroke="${C_HI}" stroke-width="10" stroke-linecap="round" opacity=".9"/>
  <g transform="translate(150 60)"><g class="shu"><path d="M-3 -2 L-16 -14 L-6 -18 L3 -6 Z" fill="#fff" opacity=".85"/><circle cx="0" cy="0" r="6" fill="${C_RING}"/></g></g>
  <g class="sw"><rect x="107" y="58" width="26" height="80" rx="6" fill="#0a0e18" stroke="#fff" stroke-width="5"/><rect x="113" y="66" width="14" height="54" rx="2" fill="${C_ME}"/>
    <path d="M104 128 h32 a8 8 0 0 1 0 16 h-32 a8 8 0 0 1 0 -16 Z" fill="#f2c9a6"/><path d="M106 136 h28" stroke="#c99878" stroke-width="2"/></g>
  <circle cx="120" cy="150" r="3" fill="#fff" opacity=".5"/></svg>`;
const IC_POW = `<svg viewBox="0 0 96 64"><g class="pw"><rect x="8" y="34" width="20" height="16" fill="${C_HI}" transform="skewX(-12)"/><rect x="38" y="22" width="20" height="28" fill="${C_HI}" transform="skewX(-12)"/><rect x="68" y="6" width="20" height="44" fill="${C_HOT}" transform="skewX(-12)"/></g>
  <g fill="#fff" font-size="12" font-weight="800" text-anchor="middle" font-family="sans-serif"><text x="12" y="63">약</text><text x="42" y="63">중</text><text x="72" y="63">강</text></g></svg>`;
const IC_RING = `<svg viewBox="0 0 96 64"><circle cx="48" cy="32" r="22" fill="none" stroke="${C_RING}" stroke-width="3" opacity=".35"/><circle class="rg" cx="48" cy="32" r="22" fill="none" stroke="${C_RING}" stroke-width="4"/><circle cx="48" cy="32" r="6" fill="#fff"/></svg>`;
const IC_STM = `<svg viewBox="0 0 96 64"><rect x="6" y="22" width="84" height="20" fill="none" stroke="#fff" stroke-width="3" transform="skewX(-14)"/><rect class="sb" x="11" y="27" width="74" height="10" fill="${C_OK}"/></svg>`;
const INFO = [
  { t: '휴대폰은 라켓, 이 화면은 경기장', lead: '휴대폰으로 QR을 찍어 라켓을 연결하세요. 경기는 이 화면에서 보세요.', pic: PIC_LINK },
  { t: '라켓을 휘두르세요', lead: '라켓을 손에 쥐고 진짜 배드민턴처럼 휘두르세요. 휘두른 대로 공이 날아가요.', pic: PIC_SWING },
  { t: '세 가지를 보세요', cls: 'k3', list: [
    { ic: IC_POW, b: '세기', s: '살살 휘두르면 약, 세게 휘두르면 강. 세기에 따라 샷이 달라져요.' },
    { ic: IC_RING, b: '타이밍', s: '공이 원 안에 들어올 때 휘두르세요.' },
    { ic: IC_STM, b: '체력', s: '많이 뛰고 세게 치면 지쳐요. 점수 사이에 다시 차요.' }] },
  { t: '모드를 고르세요', cls: 'md', list: [
    { c: 'st', b: '스토리 모드', s: `가상 선수 ${CAREER_N}명을 차례로 이기세요.` },
    { c: 'pr', b: '연습 모드', s: '컴퓨터와 경기하거나 레슨으로 기술을 익히세요.' },
    { c: 'du', b: '대전 모드', s: '친구와 한 화면이나 온라인으로 겨루세요.' }] },
];
const IC_BACK = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4l-8 8 8 8" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';   // career.js 선수 화면 '홈으로'와 같은 그림
const UP = { les: 'prac', mix: 'les', prac: 'main', duel: 'main' };   // 뒤로, Esc: 한 단계 위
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
    const mi = pr && meImg(pr.ch);
    return `<button type="button" class="mc story" data-go="car">
      <span class="tg">메인 모드</span>
      <span class="art">${mi ? `<span class="hl"><img class="mi" alt="" src="${esc(mi)}"></span><i class="vb"></i><span class="hr"><img class="op" alt="" src="${esc(portrait(p.n))}"></span>` : `<img class="op solo" alt="" src="${esc(portrait(p.n))}">`}</span>
      <span class="tx"><b>스토리 모드</b>
        ${first ? '' : `<span class="pg"><span>이긴 상대</span><b>${won}</b><em>/ ${CAREER_N}</em></span>`}</span>
      <span class="fill"></span></button>`;
  }
  function renderMain() {
    // 12-13 사용자: 처음 오면 i 버튼이 한 번 반짝임 (한 번 보여 주면 기억)
    let pulse = false; try { pulse = !G.LS.get(INFO_KEY); if (pulse) G.LS.set(INFO_KEY, '1'); } catch (e) {}
    root.innerHTML = `<div class="sl a"></div><div class="sl b"></div><div class="sl c"></div><div class="in">
      <div class="hrow ih"><div class="hd"><h2 id="homeT" class="ttl"><span class="yr">2026</span> <span>폰민턴 오픈</span></h2></div>
        ${resume ? '<button type="button" class="btn res" data-a="resume">하던 경기로</button>' : ''}</div>
      <div class="cards" role="group" aria-label="모드">
        ${storyCard()}
        <button type="button" class="mc prac" data-go="prac"><span class="tg">혼자</span><span class="art"><img alt="" src="assets/img/hero_racket.webp?v=2"></span>
          <span class="tx"><b>연습 모드</b></span><span class="fill"></span></button>
        <div class="dw"><button type="button" class="mc duo" data-go="duel"><span class="tg">둘이서</span><span class="art"><span class="hl"><img class="l" alt="" src="assets/img/me/m.webp"></span><i class="vb"></i><span class="hr"><img class="r" alt="" src="assets/img/me/f.webp"></span></span>
          <span class="tx"><b>대전 모드</b></span><span class="fill"></span></button>
          <button type="button" class="ib${pulse ? ' pulse' : ''}" data-a="info" aria-label="폰민턴 하는 법 보기" aria-haspopup="dialog">i</button></div>
      </div></div>`;
  }
  // 하위 화면 머리글 (출시 전 사용자): 화면 이름 큰 제목 한 줄만. 작은 윗줄, 질문 제목, 설명 줄은 뺌
  function head(title) {
    return `<div class="hrow"><div class="hd"><h2 id="homeT">${title}</h2></div>
      <div class="hb">${resume ? '<button type="button" class="btn res" data-a="resume">하던 경기로</button> ' : ''}</div></div>`;
  }
  function renderPrac() {
    const pr = G.prog(), d = G.diff(), s = G.spd();
    root.innerHTML = `<div class="sl a"></div><div class="sl b"></div><div class="sl c"></div><div class="in sub">
      ${head('연습 모드')}
      <div class="pr">
        <div class="mc box prac" role="group" aria-labelledby="hmVsT"><span class="tg">컴퓨터와</span><span class="art"><img alt="" src="assets/img/hero_racket.webp?v=2"></span>
          <span class="tx"><b id="hmVsT">컴퓨터와 경기</b><small>11점, 3판 2선승</small></span>
          <div class="set">
            <div class="f"><h4 id="hmDiffL">난이도</h4>
            <div class="seg" role="radiogroup" aria-labelledby="hmDiffL">${G.DIFF_ORDER.map(k => `<button type="button" role="radio" data-d="${k}" aria-checked="${k === d}" class="${k === d ? 'on' : ''}">${esc(G.DIFF[k].name)}</button>`).join('')}</div>
            </div><div class="f"><h4>공 속도</h4>
            <label class="hspd"><input type="range" min="${G.SPD_MIN}" max="${G.SPD_MAX}" step="0.1" value="${s}" aria-label="공 속도"><b>×${s.toFixed(1)}</b></label>
            <span class="hint">×1.0 실제 프로 속도</span></div>
            <button type="button" class="btn pri" data-go="1p">경기 시작</button>
          </div><span class="fill"></span></div>
        <div class="side">
          <button type="button" class="mc row" data-go="tut"><span class="art"><span class="gl">${GL_TUT}</span></span>
            <span class="tx">${pr && !pr.tutDone ? '<span class="nx">처음이면 여기부터</span>' : ''}<b>튜토리얼</b><small>라켓 휘두르는 법을 8단계로 익혀요</small></span><span class="fill"></span></button>
          <button type="button" class="mc row" data-a="les"><span class="art"><span class="gl">${GL_LES}</span></span>
            <span class="tx"><b>레슨</b><small>기술 하나를 골라 계속 받아요</small></span><span class="fill"></span></button>
          <button type="button" class="mc row" data-go="drill"><span class="art"><span class="gl">${GL_DRILL}</span></span>
            <span class="tx"><b>라켓 시험</b><small>공 24개로 내 스윙이 뜻대로 인식되는지 재요</small></span><span class="fill"></span></button>
          <button type="button" class="mc row wt" data-a="watch"><span class="art"><span class="gl">${GL_WATCH}</span></span>
            <span class="tx"><b>관전 모드</b><small>컴퓨터끼리 하는 경기를 보며 배워요</small></span><span class="fill"></span></button>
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
      ${head('대전 모드')}
      <div class="du" role="group" aria-label="대전">
        <button type="button" class="mc duo" data-go="2p"><span class="tg">한 화면 대전</span><span class="art"><span class="hl"><img class="l" alt="" src="assets/img/me/m.webp"></span><i class="vb"></i><span class="hr"><img class="r" alt="" src="assets/img/me/f.webp"></span></span>
          <span class="tx"><b>한 화면 대전</b><small>이 화면 하나로 둘이 같이 봐요</small><span class="rk"><span><i></i>P1 남색 라켓</span><span><i class="o"></i>P2 라임 라켓</span></span></span><span class="fill"></span></button>
        <button type="button" class="mc duo onl" data-go="on"><span class="tg">온라인</span><span class="art"><i class="scr l"></i><i class="lnk"></i><i class="scr r"></i></span>
          <span class="tx"><b>온라인</b><small>${code ? `방 ${esc(code)}로 돌아가요` : '멀리 있는 친구와 방 코드로 만나요'}</small><span class="rk"><span><i></i>화면과 라켓 하나씩</span></span></span><span class="fill"></span></button>
      </div></div>`;
  }
  function renderLes() {
    root.innerHTML = `<div class="sl a"></div><div class="sl b"></div><div class="sl c"></div><div class="in sub">
      ${head('레슨')}
      <div class="ls" role="group" aria-label="기술">
        ${LES_PICK.map(([id, nm, c, ln]) => `<button type="button" class="mc lt ${c}" data-les="${id}"><span class="tx">${c === 's' || c === 'x' ? '' : `<span class="rg"><i></i>${c === 'g' ? '초록 원' : '주황 원'}</span>`}<b>${nm}</b><small>${ln}</small></span><span class="fill"></span></button>`).join('')}
      </div></div>`;
  }
  // 혼합: 섞을 기술 고르기. 고른 것은 기억 (처음엔 모두)
  const mixGet = () => { let a = null; try { a = JSON.parse(G.LS.get(MIX_KEY) || 'null'); } catch (e) {} return Array.isArray(a) ? MIX_IDS.filter(k => a.includes(k)) : MIX_IDS.slice(); };
  const mixSet = a => { try { G.LS.set(MIX_KEY, JSON.stringify(a)); } catch (e) {} };
  function renderMix() {
    const sel = mixGet();
    root.innerHTML = `<div class="sl a"></div><div class="sl b"></div><div class="sl c"></div><div class="in sub">
      ${head('혼합')}
      <div class="mx" role="group" aria-label="섞을 기술">
        ${LES_PICK.filter(r => r[0] !== 'mix').map(([id, nm]) => `<button type="button" role="checkbox" data-mx="${id}" aria-checked="${sel.includes(id)}"><i aria-hidden="true"></i>${nm}</button>`).join('')}
      </div>
      <div class="mxf"><button type="button" class="btn pri" data-a="mixgo">시작</button><span class="hint" aria-live="polite"></span></div></div>`;
    updMix();
  }
  function updMix() {
    const sel = [...root.querySelectorAll('[data-mx][aria-checked="true"]')].map(b => b.dataset.mx), go = root.querySelector('[data-a="mixgo"]'), h = root.querySelector('.mxf .hint');
    if (!go) return sel;
    go.setAttribute('aria-disabled', String(!sel.length)); h.textContent = sel.length ? `${sel.length}개 기술` : '하나 이상 고르세요';
    return sel;
  }
  function render() {
    if (view === 'prac') renderPrac(); else if (view === 'duel') renderDuel(); else if (view === 'les') renderLes(); else if (view === 'mix') renderMix(); else renderMain();
    const sub = root.querySelector('.in.sub');   // 한 단계 아래(연습, 대전)는 '홈으로', 더 깊은 곳(레슨, 혼합)은 '뒤로'
    if (sub) sub.insertAdjacentHTML('beforeend', `<button type="button" class="btn back" data-a="back">${IC_BACK}${UP[view] === 'main' ? '홈으로' : '뒤로'}</button>`);
    root.querySelectorAll('img').forEach(im => im.addEventListener('error', () => im.remove(), { once: true }));
    root.append(hib); if (!hib.hidden) closeInfo(false);
  }

  // ---- 하는 법 안내 창 (12-13 사용자): i 버튼 → 가운데 창, 뒤는 어둡게. 이전, 다음, 건너뛰기, Esc 닫기 ----
  const hib = el('div', 'hib'); hib.hidden = true;
  hib.innerHTML = `<div class="hi" role="dialog" aria-modal="true" aria-labelledby="hiT">
    <div class="ht"><div class="dots" aria-hidden="true">${INFO.map(() => '<i></i>').join('')}</div><button type="button" class="btn sk" data-a="hskip">건너뛰기</button></div>
    <div class="hc" aria-live="polite"></div>
    <div class="ft"><button type="button" class="btn prev" data-a="hprev">이전</button><button type="button" class="btn pri hn" data-a="hnext">다음</button></div></div>`;
  let ip = 0;
  function paintInfo() {
    const P = INFO[ip], last = ip === INFO.length - 1;
    hib.querySelector('.hc').innerHTML = `<h3 id="hiT">${P.t}</h3>${P.lead ? `<p class="lead">${P.lead}</p>` : ''}${P.pic ? `<div class="pic" aria-hidden="true">${P.pic}</div>` : ''}${P.list ? `<ul class="lst ${P.cls}">${P.list.map(r => `<li class="${r.c || ''}">${r.ic ? `<span class="ic" aria-hidden="true">${r.ic}</span>` : ''}<b>${r.b}</b><span>${r.s}</span></li>`).join('')}</ul>` : ''}`;
    hib.querySelectorAll('.dots i').forEach((d, i) => d.classList.toggle('on', i <= ip));
    const pv = hib.querySelector('[data-a="hprev"]'), nx = hib.querySelector('.hn');
    pv.style.visibility = ip ? '' : 'hidden';
    nx.textContent = last ? '시작하기' : '다음'; nx.dataset.a = last ? 'hstart' : 'hnext';
    hib.querySelector('[data-a="hskip"]').style.visibility = last ? 'hidden' : '';
    hib.querySelector('.hi').scrollTop = 0;
  }
  function openInfo() {
    ip = 0; paintInfo(); hib.hidden = false;
    const ib = root.querySelector('.ib'); if (ib) ib.classList.remove('pulse');
    hib.querySelector('.btn.pri').focus({ preventScroll: true });
  }
  function closeInfo(back = true) {
    if (hib.hidden) return;
    hib.hidden = true;
    if (back) { const ib = root.querySelector('.ib'); if (ib) ib.focus({ preventScroll: true }); }
  }
  function infoDone() {   // 시작하기: 라켓이 없으면 라켓 연결(QR 창)로 이어 줌
    closeInfo();
    if (!rkNeedConn()) return;
    if (typeof G.pair === 'function') G.pair(); else { const c = document.getElementById('conn'); if (c) c.click(); }
  }
  // 시작하기를 누를 때 라켓이 필요한지: ui.js가 #conn에 다는 클래스로 봄 (need = 연결 필요)
  function rkNeedConn() { const c = document.getElementById('conn'); return !!c && c.classList.contains('need') && !c.classList.contains('hidden') && /라켓/.test(c.textContent); }
  function show(v, focus = true) {
    view = v; render(); root.scrollTop = 0;
    if (focus) setTimeout(() => { const f = root.querySelector('.mc[data-go], [data-go], [data-les], [data-mx]'); if (f && !root.classList.contains('hidden') && !root.inert) f.classList.add('af'); f.focus({ preventScroll: true }); }, 30);   // 12-13 사용자: 처음 들어왔을 때 첫 카드에 파란 테두리가 안 보이게 (키를 누르면 다시 보임)
  }
  const clearAf = () => root.querySelectorAll('.af').forEach(e => e.classList.remove('af'));
  addEventListener('keydown', clearAf, true); root.addEventListener('focusout', e => e.target.classList && e.target.classList.remove('af'));
  root.addEventListener('click', e => {
    if (e.target === hib) { closeInfo(); return; }   // 어두운 바깥을 누르면 닫힘
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.a === 'info') { openInfo(); return; }
    if (b.dataset.a === 'hskip') { closeInfo(); return; }
    if (b.dataset.a === 'hprev') { if (ip > 0) { ip--; paintInfo(); } return; }
    if (b.dataset.a === 'hnext') { if (ip < INFO.length - 1) { ip++; paintInfo(); } if (!hib.querySelector('.hi').contains(document.activeElement)) b.focus(); return; }
    if (b.dataset.a === 'hstart') { infoDone(); return; }
    if (b.dataset.d) { G.setDiff(b.dataset.d); root.querySelectorAll('[data-d]').forEach(x => { const on = x.dataset.d === b.dataset.d; x.classList.toggle('on', on); x.setAttribute('aria-checked', String(on)); }); return; }
    if (b.dataset.les === 'mix') { show('mix'); return; }
    if (b.dataset.les) { startLes(b.dataset.les); return; }
    if (b.dataset.mx) { b.setAttribute('aria-checked', String(b.getAttribute('aria-checked') !== 'true')); mixSet(updMix()); return; }
    if (b.dataset.a === 'mixgo') { const sel = updMix(); if (!sel.length) { root.querySelector('[data-mx]').focus(); return; } startLes('mix', sel); return; }
    if (b.dataset.a === 'back') { show(UP[view] || 'main'); return; }
    if (b.dataset.a === 'resume') { close(); return; }
    if (b.dataset.a === 'les') { show('les'); return; }
    if (b.dataset.a === 'watch') { startWatch(); return; }
    const g = b.dataset.go; if (!g) return;
    lesWant(null);
    if (g === 'prac' || g === 'duel') { show(g); return; }
    G.go(g);
  });
  // 안내 창: Esc 닫기, Tab은 창 안에서만 돎 (ui.js의 Tab 가두기보다 먼저)
  addEventListener('keydown', e => {
    if (hib.hidden || !on()) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeInfo(); return; }
    if (e.key === 'Tab') {
      const f = [...hib.querySelectorAll('button')].filter(b => b.style.visibility !== 'hidden'); if (!f.length) return;
      const i = f.indexOf(document.activeElement), n = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : (i < 0 || i === f.length - 1 ? 0 : i + 1);
      e.preventDefault(); e.stopImmediatePropagation(); f[n].focus();
    }
  }, true);
  // Esc: 연습, 대전 화면이면 뒤로 (홈 첫 화면이면 메뉴가 열림). 레슨 기술 고르기는 연습 화면으로
  addEventListener('keydown', e => { if (e.key === 'Escape' && on() && view !== 'main' && G.menuEl && G.menuEl.classList.contains('hidden') && !document.querySelector('#pair:not(.hidden), #room:not(.hidden)')) { e.preventDefault(); e.stopImmediatePropagation(); show(UP[view] || 'main'); } }, true);
  // ---- 레슨: 튜토리얼 엔진(window.__pb.tut)에 기술을 걸어 두고 튜토리얼 시작 길로 (라켓이 없으면 QR 창, 연결되면 이어서) ----
  const tutApi = () => { const t = window.__pb && window.__pb.tut; return t && typeof t.want === 'function' ? t : null; };
  function lesWant(id, ids) { const t = tutApi(); if (t) t.want(id, id ? lesEnd : null, ids); }
  function lesEnd() { if (on() && view === 'prac') show('les'); }   // 그만하면 기술 고르기로 (홈이 연습 화면을 연 뒤)
  function startLes(id, ids) {
    const t = tutApi(); if (!t) return;
    lesWant(id, ids); G.go('tut');
    if (t.on) return;
    // QR 창을 거침: 라켓 없이 닫으면 걸어 둔 레슨을 지움 (다음 튜토리얼이 레슨으로 열리지 않게)
    const pr = document.getElementById('pair'); if (!pr) return;
    const mo = new MutationObserver(() => { if (!pr.classList.contains('hidden')) return; mo.disconnect(); setTimeout(() => { if (!t.on) lesWant(null); }, 400); });
    mo.observe(pr, { attributes: true, attributeFilter: ['class'] });
  }
  // ---- 관전 모드: 두 선수 모두 컴퓨터로 새 경기. 홈이 다시 열리면 끔 ----
  const watchChip = () => document.getElementById('watchChip');
  const watching = () => (typeof G.watching === 'function' ? !!G.watching() : !!watchChip() && watchChip().style.display === 'block');
  function setWatchOn(v) { if (typeof G.watch === 'function') { G.watch(v); return true; } const pb = window.__pb; if (pb && typeof pb.setWatch === 'function') { pb.setWatch(v); return true; } return false; }
  function startWatch() {
    lesWant(null);
    if (typeof G.watch === 'function') { G.watch(true); return; }
    if (!setWatchOn(true)) return;
    G.go('1p');   // 관전 중에는 라켓 없이도 바로: 1인 모드 0 : 0 새 경기, 홈 닫기
  }
  function open(v = 'main', opt = {}) {
    if (watching() && setWatchOn(false)) opt = { ...opt, resume: false };   // 관전을 끄면 하던 경기는 이어 가지 않음
    resume = !!opt.resume; root.classList.remove('hidden'); show(v);
  }
  function close() { closeInfo(false); root.classList.add('hidden'); resume = false; }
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
