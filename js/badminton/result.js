// 경기 결과 화면 (3판 2선승이 끝나면): 큰 기울임 '승리/패배', 게임 수 2–1, 판별 점수표, 기록 카드, 다시 하기
// data: { winner: 'me'|'ai', names: {me, ai}, games: [[me, ai], ...], stats: { hits, misses, longest, maxSpeed, techs: {tech: n} }, techNames: {tech: '이름'} }
//   car: 스토리 모드 (career.js finish) { win, n, of, name, next: { n, name, stage, role, quote, img } | null, last } → 큰 버튼 '다음 상대' / '다시 도전', 옆에 '사다리로'(onLadder)
const CSS = `
#result { position: fixed; inset: 0; z-index: 20; opacity: 0; transition: opacity .35s; font-family: var(--bc-kr, system-ui, sans-serif); color: #f3f5fa; overflow-y: auto; overflow-x: hidden;
  background: radial-gradient(ellipse at 28% 38%, rgba(18,34,80,.55), rgba(3,5,10,.92) 70%), linear-gradient(0deg, rgba(3,5,10,.9), rgba(3,5,10,.3)); }
#result.on { opacity: 1; }
#result .sl { position: fixed; top: -10%; bottom: -10%; transform: skewX(-18deg); pointer-events: none; }
#result .sl.a { left: 54%; width: 9%; background: rgba(61,111,214,.16); }
#result .sl.b { left: 65%; width: 1.2%; background: rgba(61,111,214,.35); }
#result .sl.c { left: 67.4%; width: 3%; opacity: .35; background: repeating-linear-gradient(-60deg, transparent 0 6px, rgba(255,255,255,.22) 6px 8px); }
#result .res { position: relative; box-sizing: border-box; max-width: 1240px; min-height: 100%; margin: 0 auto; padding: clamp(18px, 5vh, 54px) clamp(18px, 4.6vw, 60px) clamp(18px, 4vh, 44px); display: flex; flex-direction: column; gap: clamp(14px, 3.2vh, 30px); }
#result .res > * { transform: translateX(-30px); opacity: 0; transition: transform .55s cubic-bezier(.2,.8,.2,1), opacity .55s; }
#result.on .res > * { transform: none; opacity: 1; }
#result.on .res > :nth-child(2) { transition-delay: .08s; } #result.on .res > :nth-child(3) { transition-delay: .16s; } #result.on .res > :nth-child(4) { transition-delay: .24s; } #result.on .res > :nth-child(5) { transition-delay: .32s; }
#result .num { font-family: var(--bc-num); font-style: italic; font-weight: 800; line-height: 1; letter-spacing: -.01em; font-variant-numeric: tabular-nums; }
#result .top { display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; }
#result .kick { display: flex; align-items: center; gap: 10px; font-size: 13px; font-weight: 800; color: rgba(220,228,245,.62); letter-spacing: .06em; }
#result .kick span + span { padding-left: 10px; border-left: 1px solid rgba(220,228,245,.28); }
#result .kick i { width: 40px; height: 5px; background: #ff4d2e; transform: skewX(-30deg); flex: none; }
#result .win { display: flex; align-items: baseline; flex-wrap: wrap; gap: 6px 22px; margin-top: 10px; }   /* '3게임 접전'을 제목 글자 기준선에 맞춤 */
#result h1 { margin: 0; font: italic 900 clamp(64px, 10vw, 128px)/.95 var(--bc-kr); letter-spacing: -.07em; transform: skewX(-7deg); padding: .06em .3em 4px 4px; margin-right: -.2em;   /* 글자색이 그라데이션(background-clip)이라 박스 밖으로 기운 획은 안 그려짐 → 오른쪽 여백을 넉넉히 (이전: '배'의 오른쪽 위가 잘림) */ background: linear-gradient(180deg, #fff 45%, #9fb7f0); -webkit-background-clip: text; background-clip: text; color: transparent; }
#result.lose h1 { background-image: linear-gradient(180deg, #e9edf5 40%, #7d869a); }
#result .who { display: flex; flex-direction: column; gap: 6px; }
#result .who .tg { align-self: flex-start; padding: 3px 16px 3px 10px; font-weight: 900; font-size: 14px; clip-path: polygon(0 0, 100% 0, calc(100% - 8px) 100%, 0 100%); }
#result .who span:last-child { font-size: 18px; font-weight: 800; color: rgba(220,228,245,.72); }   /* 13px → 18px (디자이너 3순위 #11) */
#result .big { display: flex; align-items: center; flex: none; }
#result .big .side { display: flex; flex-direction: column; align-items: center; gap: 6px; }
#result .big .num { font-size: clamp(84px, 11.5vw, 150px); font-weight: 900; padding-right: .06em; }
#result .big .nm { display: flex; align-items: center; gap: 8px; font-weight: 800; font-size: 15px; }
#result .big .nm i { width: 16px; height: 8px; transform: skewX(-25deg); }
#result .big .dash { width: 44px; height: 12px; background: rgba(255,255,255,.5); transform: skewX(-25deg); margin: 0 clamp(12px, 2vw, 26px) 30px; }
#result .gtab { display: grid; width: min(560px, 100%); }
#result .gtab > div { height: 44px; display: flex; align-items: center; justify-content: center; }
#result .gtab .h { height: 26px; font: italic 700 13px var(--bc-num); color: rgba(220,228,245,.62); letter-spacing: .08em; background: rgba(255,255,255,.06); }
#result .gtab .h:first-child { justify-content: flex-start; padding-left: 16px; font-family: var(--bc-kr); font-style: normal; letter-spacing: 0; }
#result .gtab .p { justify-content: flex-start; gap: 10px; padding-left: 16px; font-weight: 800; font-size: 17px; background: rgba(16,21,36,.86); }
#result .gtab .p i { width: 6px; height: 24px; transform: skewX(-14deg); }
#result .gtab .s { background: rgba(16,21,36,.86); font: italic 800 30px var(--bc-num); color: rgba(255,255,255,.35); }
#result .gtab .s.w { color: #fff; }
#result .gtab .s.w.me { background: linear-gradient(180deg, rgba(61,111,214,.6), rgba(61,111,214,.32)); }
#result .gtab .s.w.ai { background: linear-gradient(180deg, rgba(201,224,58,.34), rgba(201,224,58,.14)); color: #e3f56a; }
#result .gtab .r2 { border-top: 1px solid rgba(255,255,255,.08); }
#result .stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
#result .st { position: relative; min-height: 132px; box-sizing: border-box; padding: 16px 30px 16px 20px; background: rgba(16,21,36,.86); clip-path: polygon(0 0, 100% 0, calc(100% - 20px) 100%, 0 100%); }
#result .st::before { content: ''; position: absolute; left: 0; top: 0; width: 100%; height: 4px; background: #3d6fd6; }
#result .st.hot::before { background: #ff4d2e; }
#result .st .l { font-size: 12px; font-weight: 800; color: rgba(220,228,245,.62); }
#result .st .v { display: flex; align-items: baseline; gap: 6px; margin-top: 8px; }
#result .st .v .num { font-size: clamp(44px, 5vw, 62px); font-weight: 900; padding-right: 4px; }
#result .st .v em { font: italic 700 18px var(--bc-num); color: rgba(220,228,245,.62); }
#result .st .v em.ko { font: 800 16px var(--bc-kr); }
#result .st .ln { display: flex; justify-content: space-between; gap: 8px; margin-top: 10px; font-size: 11px; font-weight: 700; color: rgba(220,228,245,.62); }
#result .st .ln .num { font-size: 14px; color: #fff; }
#result .st .tr { display: flex; height: 6px; gap: 3px; margin-top: 5px; }
#result .st .tr i { display: block; transform: skewX(-30deg); }
#result .tech { display: flex; flex-wrap: wrap; gap: 6px; margin-top: -10px; }
#result .tech span { display: inline-flex; align-items: center; gap: 8px; height: 28px; padding: 0 16px; background: rgba(255,255,255,.06); font-size: 12px; font-weight: 700; color: rgba(220,228,245,.75); clip-path: polygon(8px 0, 100% 0, calc(100% - 8px) 100%, 0 100%); }
#result .tech span b { font: italic 800 16px var(--bc-num); color: #fff; }
#result .again { display: flex; align-items: center; gap: 16px; margin-top: auto; }
#result .go { position: relative; display: flex; align-items: center; gap: 18px; flex: 0 1 520px; min-width: 250px; min-height: 76px; padding: 0 34px 0 30px; border: 0; background: #fff; color: #0a0e18; text-align: left; cursor: pointer; clip-path: polygon(22px 0, 100% 0, calc(100% - 22px) 100%, 0 100%); overflow: hidden; font-family: var(--bc-kr); }
#result .go:hover { background: #eef2fb; }
#result .go.armed { background: #e0412a; color: #fff; animation: resArm .35s cubic-bezier(.2,.8,.2,1); }   /* 폰을 한 번 휘두름: 버튼이 빨갛게 → 한 번 더 휘두르면 다시 시작 */
#result .go.armed small { color: #fff; }
#result .go.armed .ph { background: #fff; }
#result .go.armed .ph svg { color: #e0412a; stroke: #e0412a; }
#result .go.armed .kc { background: #fff; color: #0a0e18; }
#result .go.armed .fill { background: repeating-linear-gradient(-60deg, #fff 0 6px, #ffb3a3 6px 9px); background-size: 18px 100%; animation-duration: .4s; }
@keyframes resArm { 0% { transform: scale(1); } 40% { transform: scale(1.035); } 100% { transform: scale(1); } }
#result .go:focus-visible { outline: 3px solid #6f97ff; outline-offset: -3px; clip-path: none; }
#result .go .ph { width: 46px; height: 46px; flex: none; display: grid; place-items: center; background: #3d6fd6; clip-path: polygon(8px 0, 100% 0, calc(100% - 8px) 100%, 0 100%); }
#result .go .tx { display: flex; flex-direction: column; gap: 3px; line-height: 1.15; }
#result .go b { font: italic 900 26px var(--bc-kr); letter-spacing: -.04em; }
#result .go small { font-size: 12.5px; font-weight: 700; color: #4a5266; }
#result .go .kc { margin-left: auto; padding: 4px 12px; background: #0a0e18; color: #fff; font: 700 14px var(--bc-num); letter-spacing: .06em; clip-path: polygon(4px 0, 100% 0, calc(100% - 4px) 100%, 0 100%); }
#result .go .fill { position: absolute; left: 0; right: 0; bottom: 0; height: 5px; background: repeating-linear-gradient(-60deg, #3d6fd6 0 6px, #6f97ff 6px 9px); background-size: 18px 100%; animation: resStripe 1.2s linear infinite; }
@keyframes resStripe { to { background-position: 18px 0; } }
#result .go::after { content: ''; position: absolute; top: 0; bottom: 0; left: 0; width: 70px; background: linear-gradient(90deg, transparent, rgba(61,111,214,.16), transparent); animation: resSweep 3.4s ease-in-out infinite; }
@keyframes resSweep { 0% { transform: translateX(-120%) skewX(-20deg); } 60%, 100% { transform: translateX(800%) skewX(-20deg); } }
#result .dif { display: flex; flex-direction: column; gap: 7px; flex: none; }
#result .dif .dl { display: flex; align-items: center; gap: 7px; font-size: 12px; font-weight: 800; color: rgba(220,228,245,.62); }
#result .dif .dl em { font-style: normal; font-weight: 700; padding: 1px 8px; background: rgba(255,255,255,.08); }
#result .dif kbd { min-width: 20px; height: 18px; font-size: 11px; }
#result .dif .dl kbd:first-of-type { margin-left: 4px; }
#result .ds { display: flex; gap: 5px; }
#result .ds button { height: 46px; min-width: 86px; padding: 0 16px; border: 0; background: rgba(255,255,255,.08); color: rgba(255,255,255,.75); font: 800 16px var(--bc-kr); cursor: pointer; clip-path: polygon(12px 0, 100% 0, calc(100% - 12px) 100%, 0 100%); }
#result .ds button:hover { background: rgba(255,255,255,.16); }
#result .ds button.on { background: #3d6fd6; color: #fff; }
#result .ds button::after { content: ''; display: inline-block; width: 13px; height: 10px; margin-left: 7px; background: repeating-linear-gradient(90deg, currentColor 0 3px, transparent 3px 5px); opacity: .4; transform: skewX(-20deg); }   /* 난이도 막대 1·2·3 */
#result .ds button[data-d="easy"]::after { width: 3px; } #result .ds button[data-d="normal"]::after { width: 8px; }
#result .ds button.on::after { background: repeating-linear-gradient(90deg, #ff4d2e 0 3px, transparent 3px 5px); opacity: 1; }
#result .ds button:focus-visible { outline: 3px solid #6f97ff; outline-offset: -3px; clip-path: none; }
#result .meta { margin-left: auto; display: flex; flex-direction: column; align-items: flex-end; gap: 4px; font-size: 11.5px; font-weight: 700; color: rgba(220,228,245,.62); }
#result .meta .num { font-size: 24px; color: #fff; }
#result .alt { height: 58px; padding: 0 28px; border: 0; background: rgba(255,255,255,.1); color: #fff; font: 800 16px var(--bc-kr); cursor: pointer; clip-path: polygon(14px 0, 100% 0, calc(100% - 14px) 100%, 0 100%); }
#result .alt:hover { background: rgba(255,255,255,.18); }
#result .alt:focus-visible { outline: 3px solid #6f97ff; outline-offset: -3px; clip-path: none; }
#result .nx { position: relative; display: flex; align-items: center; gap: 18px; flex: 0 1 560px; min-width: 0; align-self: center; padding: 14px 40px 14px 14px; background: linear-gradient(100deg, rgba(16,21,36,.95), rgba(26,36,62,.92)); box-shadow: inset 6px 0 0 #c9e03a; clip-path: polygon(0 0, 100% 0, calc(100% - 22px) 100%, 0 100%); }
#result .nx .fc { position: relative; width: 92px; height: 115px; flex: none; overflow: hidden; background: linear-gradient(180deg, #24304f, #121828); }
#result .nx .fc svg { position: absolute; left: 12%; bottom: 0; width: 76%; fill: rgba(255,255,255,.16); }
#result .nx .fc b { position: absolute; left: 0; right: 0; top: 34%; text-align: center; font: 900 34px/1 var(--bc-kr); color: rgba(255,255,255,.85); }
#result .nx .fc img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: center 20%; }
#result .nx .tx { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
#result .nx .tgx { align-self: flex-start; padding: 3px 16px 3px 10px; background: #ff4d2e; color: #fff; font: 900 13px var(--bc-kr); clip-path: polygon(0 0, 100% 0, calc(100% - 8px) 100%, 0 100%); animation: resNx 1.4s ease-in-out 2; }
#result .nx .nm2 { font: italic 900 34px/1.05 var(--bc-kr); letter-spacing: -.05em; color: #fff; }
#result .nx .rl2 { font: 700 13.5px var(--bc-kr); color: rgba(220,228,245,.72); }
#result .nx q { font: italic 700 15px var(--bc-kr); color: #e3f56a; }
#result .nx.champ { box-shadow: inset 6px 0 0 #ffe27a; } #result .nx.champ .tgx { background: #c99a1a; }
@keyframes resNx { 50% { transform: scale(1.08); } }
@media (min-width: 1600px) and (min-height: 900px) { #result .res { zoom: 1.25; } }
@media (max-width: 700px) { #result .stats { grid-template-columns: repeat(2, 1fr); } }
@media (max-height: 500px) { #result .ds button { height: 40px; min-width: 64px; padding: 0 12px; font-size: 14px; } #result .dif .dl em { display: none; } #result .again { position: sticky; bottom: 0; z-index: 2; margin: 0 -12px; padding: 14px 12px 6px; background: linear-gradient(0deg, rgba(3,5,10,.97) 70%, rgba(3,5,10,0)); } #result .again .meta { display: none; } #result .res { gap: 12px; } #result h1 { font-size: 64px; } #result .big .num { font-size: 84px; } #result .st { min-height: 0; padding-top: 12px; padding-bottom: 12px; } #result .st .v .num { font-size: 40px; } #result .go { min-height: 60px; } #result .gtab > div { height: 36px; } #result .gtab .s { font-size: 24px; } }
@media (max-width: 520px) { #result .top { flex-direction: column; } #result .big { align-self: flex-end; } #result .again { flex-wrap: wrap; } #result .meta { margin-left: 0; align-items: flex-start; } }
@media (pointer: coarse) { #result .kc, #result .dif kbd { display: none; } }
@media (prefers-reduced-motion: reduce) { #result, #result .res > * { transition: none; } #result .go .fill, #result .go::after { animation: none; } }
`;
let root = null;
// 버튼 아래 작은 글: 결과 화면은 직접 고르기 전까지 그대로 있음 (스윙 한 번·시간이 지나도 안 닫힘)
const HINT = '라켓을 두 번 휘둘러도 돼요';
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const PHONE = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><rect x="7" y="2.5" width="10" height="16" rx="2" transform="rotate(-14 12 10.5)"/><path d="M5 21.5h1.5M9 21.5h1.5M13 21.5h1.5"/></svg>';

export function showResult(data, onRestart, onDiff, onLadder) {
  if (!document.getElementById('resultCss')) { const st = document.createElement('style'); st.id = 'resultCss'; st.textContent = CSS; document.head.append(st); }
  hideResult();
  const { winner, names, games, stats, techNames, diff, mp2, onl, car } = data;   // onl: 온라인 대전(머리글 '온라인 대전')   // mp2: 2인 대전 (승리/패배 대신 'P1 승리', 선수별 기록)
  const youWin = winner === 'me' || !!mp2;
  const g1 = games[games.length - 1] || [0, 0];
  const won = car ? { me: g1[0], ai: g1[1] } : { me: games.filter(g => g[0] > g[1]).length, ai: games.filter(g => g[1] > g[0]).length };   // 스토리 모드(1게임): 큰 숫자는 그 게임 점수
  const tot = games.reduce((a, g) => [a[0] + g[0], a[1] + g[1]], [0, 0]);   // 총 득점
  const COL = { me: '#3d6fd6', ai: '#c9e03a' };
  const n = games.length, tries = stats.hits + stats.misses, rate = tries ? Math.round(stats.hits / tries * 100) : 0;
  const head = `<div class="h">선수</div>${games.map((_, i) => `<div class="h">GAME ${i + 1}</div>`).join('')}`;
  const row = (who, k, cls) => `<div class="p${cls}"><i style="background:${COL[who]}"></i>${esc(names[who])}</div>${games.map(g => `<div class="s${cls}${g[k] > g[1 - k] ? ' w ' + who : ''}">${g[k]}</div>`).join('')}`;
  const techs = Object.entries(stats.techs || {}).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const wName = esc(names[winner]);
  const sub = car ? `${car.n}번째 상대${car.win ? ' 통과' : ''}` : n >= 3 ? `${n}게임 접전` : `${n}게임 ${youWin ? '완승' : '완패'}`;   // 승리·패배는 큰 제목에 있으니 여기선 경기 내용만
  const ps = mp2 && stats.p ? stats.p : null, kmh = v => Math.round(v || 0);
  const winSide = winner === 'me' ? 'me' : 'ai';
  root = document.createElement('div'); root.id = 'result'; if (!youWin) root.classList.add('lose');
  root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-labelledby', 'resT');   // 결과 화면은 창: 화면 읽기 프로그램이 제목부터 읽고, 뒤는 건너뜀
  root.innerHTML = `<div class="sl a"></div><div class="sl b"></div><div class="sl c"></div>
  <div class="res">
    <div class="top">
      <div><div class="kick"><i></i>${car ? `<span>스토리 모드</span><span>${car.n} / ${car.of}</span>` : `<span>2026 폰민턴 오픈</span><span>단식${onl ? ' 온라인 대전' : mp2 ? ' 2인 대전' : ''}</span>`}<span>경기 종료</span></div>
        <div class="win"><h1 id="resT"${mp2 ? ` style="color:${COL[winSide]}"` : ''}>${mp2 ? `${wName} 승리` : youWin ? '승리' : '패배'}</h1><div class="who"><span>${sub}</span></div></div></div>
      ${car && car.win ? nextHtml(car) : `<div class="big"><div class="side"><span class="num" style="color:${(mp2 ? winner === 'me' : youWin) ? '#fff' : 'rgba(255,255,255,.4)'}">${won.me}</span><span class="nm"><i style="background:${COL.me}"></i>${esc(names.me)}</span></div><div class="dash"></div>
        <div class="side"><span class="num" style="color:${(mp2 ? winner === 'me' : youWin) ? 'rgba(255,255,255,.4)' : '#fff'}">${won.ai}</span><span class="nm"><i style="background:${COL.ai}"></i>${esc(names.ai)}</span></div></div>`}
    </div>
    <div class="gtab" style="grid-template-columns:minmax(96px,150px) repeat(${Math.max(n, 1)},1fr)">${head}${row('me', 0, '')}${row('ai', 1, ' r2')}</div>
    <div>
      ${ps ? `<div class="stats">
        <div class="st hot"><div class="l">${esc(names.me)} 최고 속도</div><div class="v"><span class="num">${kmh(ps.me.maxSpeed)}</span><em>KM/H</em></div></div>
        <div class="st hot"><div class="l">${esc(names.ai)} 최고 속도</div><div class="v"><span class="num">${kmh(ps.ai.maxSpeed)}</span><em>KM/H</em></div></div>
        <div class="st"><div class="l">최장 랠리</div><div class="v"><span class="num">${stats.longest}</span><em class="ko">타</em></div></div>
        <div class="st"><div class="l">맞힌 샷</div><div class="v"><span class="num">${ps.me.hits}</span><em class="ko">:</em><span class="num">${ps.ai.hits}</span></div><div class="ln"><span>헛스윙 <span class="num">${ps.me.misses}</span> : <span class="num">${ps.ai.misses}</span></span></div></div>
      </div>` : `<div class="stats">
        <div class="st hot"><div class="l">내 최고 속도</div><div class="v"><span class="num">${Math.round(stats.maxSpeed)}</span><em>KM/H</em></div></div>
        <div class="st"><div class="l">최장 랠리</div><div class="v"><span class="num">${stats.longest}</span><em class="ko">타</em></div></div>
        <div class="st"><div class="l">맞힌 샷</div><div class="v"><span class="num">${stats.hits}</span><em class="ko">번</em></div><div class="ln"><span>헛스윙 <span class="num">${stats.misses}</span></span></div></div>
        <div class="st"><div class="l">스윙 성공률</div><div class="v"><span class="num">${rate}</span><em>%</em></div><div class="tr"><i style="flex:${rate};background:#3d6fd6"></i><i style="flex:${100 - rate};background:rgba(255,255,255,.14)"></i></div></div>
      </div>`}
      ${techs.length ? `<div class="tech" style="margin-top:10px">${techs.map(([k, c]) => `<span>${esc(techNames[k] || k)} <b>${c}</b></span>`).join('')}</div>` : ''}
    </div>
    <div class="again">
      <button type="button" class="go"><span class="ph">${PHONE}</span><span class="tx"><b>${car ? (car.next ? '다음 상대' : car.win ? '사다리로' : '다시 도전') : '다시 하기'}</b><small>${esc(HINT)}</small></span><span class="kc">ENTER</span><span class="fill"></span></button>
      ${car && (car.next || !car.win) ? '<button type="button" class="alt">사다리로</button>' : ''}
      ${diff ? `<div class="dif"><div class="dl"><span>${mp2 ? '판정' : '난이도'}</span><em>다음 경기</em><kbd>←</kbd><kbd>→</kbd></div><div class="ds" role="radiogroup" aria-label="다음 경기 난이도">${diff.list.map(([k, nm]) => `<button type="button" role="radio" data-d="${k}" aria-checked="${k === diff.cur}" class="${k === diff.cur ? 'on' : ''}">${esc(nm)}</button>`).join('')}</div></div>` : ''}
      <div class="meta"><span>총 득점</span><span><span class="num">${tot[0]}</span> : <span class="num">${tot[1]}</span></span></div>
    </div>
  </div>`;
  document.body.append(root);
  const btn = root.querySelector('.go'); btn.addEventListener('click', () => onRestart());
  { const a = root.querySelector('.alt'); if (a) a.addEventListener('click', () => onLadder && onLadder()); }
  root.querySelectorAll('.nx img').forEach(im => im.addEventListener('error', () => im.remove(), { once: true }));
  root.querySelectorAll('.dif [data-d]').forEach(b => b.addEventListener('click', () => onDiff && onDiff(b.dataset.d)));
  // 띄우자마자 '다시 하기'에 포커스 (Enter, 스페이스로 바로 누름). Tab은 결과 화면 안에서만 돎
  btn.focus({ preventScroll: true });
  root.addEventListener('keydown', e => {
    if (e.key !== 'Tab') return;
    const f = [...root.querySelectorAll('button')].filter(b => b.offsetParent); if (!f.length) return;
    const i = f.indexOf(document.activeElement), n = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : (i < 0 || i === f.length - 1 ? 0 : i + 1);
    e.preventDefault(); f[n].focus();
  });
  requestAnimationFrame(() => requestAnimationFrame(() => root && root.classList.add('on')));
}
// 스토리 모드: 이기면 '다음 상대 열림' 카드 (마지막 상대를 이기면 '스토리 완료')
const SIL = '<svg viewBox="0 0 60 80" aria-hidden="true"><circle cx="30" cy="27" r="13"/><path d="M6 80c0-17 10-30 24-30s24 13 24 30z"/></svg>';
function nextHtml(c) {
  if (!c.next) return `<div class="nx champ"><div class="tx"><span class="tgx">스토리 완료</span><span class="nm2">${c.of}명을 모두 이겼어요</span><span class="rl2">열린 상대는 사다리에서 언제든 다시 고를 수 있어요</span></div></div>`;
  const x = c.next;
  return `<div class="nx"><span class="fc">${SIL}<b>${esc(x.name[0])}</b><img alt="" src="${esc(x.img)}"></span><div class="tx"><span class="tgx">다음 상대 열림</span><span class="nm2">${esc(x.name)}</span><span class="rl2">${esc(x.stage)}, ${esc(x.role)}</span><q>${esc(x.quote)}</q></div></div>`;
}
export function hideResult() { if (root) { root.remove(); root = null; } }
// 다시 하기 버튼 아래 글 바꾸기 (null이면 기본 안내). 폰 스윙 확인·관전 모드 남은 시간 표시용
export function setResultHint(t) { const el = root && root.querySelector('.go small'); if (el) el.textContent = t || HINT; if (root) root.querySelector('.go').classList.toggle('armed', !!t); }
// 결과 화면의 난이도 표시만 바꿈 (D·←→ 키, 버튼 클릭 뒤 setDiff가 부름)
export function setResultDiff(k) { if (root) root.querySelectorAll('.dif [data-d]').forEach(b => { b.classList.toggle('on', b.dataset.d === k); b.setAttribute('aria-checked', b.dataset.d === k); }); }
export const resultShown = () => !!root;
