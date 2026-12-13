// 라켓 시험 (12-16 dr): 정해진 공 24개를 보내고, 공마다 '이렇게 쳐 보세요' 카드를 띄운 뒤 실제로 인식된 스윙과 비교해
//   속성(오버/언더, 포핸드/백핸드, 치는 시점 = 크로스/가운데/직선, 세기)별로 얼마나 뜻대로 인식되는지 잼. 가장 안 맞는 것부터 고치려고.
//   재기만 함: 판정, 물리, AI 규칙은 그대로. 게임(js/game3d.js)이 넘겨 준 G로만 경기 상태를 만지고, 매 프레임 tick이 진행을 맡음
//   라켓 화면에도 같은 카드와 스윙 결과를 보냄 ({t:'drill'}, 모양과 검사는 netmsg.js cleanDrill)
import { DRILL_NAME as NAME, drillText } from './netmsg.js?v=20261213t23';

// ---- 공 순서 (늘 같음: 다시 해도 같은 순서라 전과 비교할 수 있음) ----
//   [오버/언더, 포/백, 기술, 방향]. 세기는 기술로 정함. 처음 6개는 모두 '가운데(제때)'로 손을 풀고, 뒤로 갈수록 크로스(일찍)·직선(늦게)
//   오버 12(포 10, 백 2: 스매시 4, 클리어 4, 드롭 4), 언더 12(포 6, 백 6: 리프트 6, 헤어핀 6), 방향 가운데 10, 크로스 7, 직선 7
const SEQ = [
  ['over', 'fore', 'clear', 'center'], ['under', 'fore', 'lift', 'center'], ['over', 'fore', 'smash', 'center'], ['under', 'back', 'hairpin', 'center'],
  ['over', 'fore', 'drop', 'center'], ['under', 'back', 'lift', 'center'], ['over', 'fore', 'smash', 'cross'], ['under', 'fore', 'hairpin', 'cross'],
  ['over', 'back', 'clear', 'center'], ['under', 'fore', 'lift', 'straight'], ['over', 'fore', 'clear', 'straight'], ['under', 'back', 'hairpin', 'straight'],
  ['over', 'fore', 'drop', 'cross'], ['under', 'back', 'lift', 'cross'], ['over', 'fore', 'smash', 'straight'], ['under', 'fore', 'hairpin', 'center'],
  ['over', 'back', 'drop', 'center'], ['under', 'back', 'lift', 'straight'], ['over', 'fore', 'clear', 'cross'], ['under', 'fore', 'lift', 'cross'],
  ['over', 'fore', 'smash', 'center'], ['under', 'back', 'hairpin', 'cross'], ['over', 'fore', 'drop', 'straight'], ['under', 'fore', 'hairpin', 'straight'],
];
const PW = { smash: 'strong', clear: 'mid', drop: 'weak', lift: 'strong', hairpin: 'weak' };
const OVER_BY_PW = { strong: 'smash', mid: 'clear', weak: 'drop' }, UNDER_BY_PW = { strong: 'lift', mid: 'lift', weak: 'hairpin' };
// 공 보내기(기계처럼 같은 자리에서): 높은 공 = 뒤에서 높이 띄워 내 코트 뒤쪽으로(앞 타점 2.5m, 초록 0.24초 뒤 주황),
//   낮은 공 = 네트 앞에서 살짝 넘겨 내 네트 앞으로(타점 0.9~1.0m, 처음부터 주황). 12-16 실측: 둘 다 홈(2.7, 0)에서 제때 닿음
export const FEED = {
  over: { ai: { x: 11.9, z: 0 }, from: { x: 11.5, y: 1.0 }, x: [0.6, 0.75, 0.9], z: [1.0, 1.1, 1.2], ang: [38, 40, 39], clr: 0.15, snd: 'clear' },
  under: { ai: { x: 8.6, z: 0 }, from: { x: 8.2, y: 0.95 }, x: [5.45, 5.55, 5.4], z: [0.9, 1.0, 1.1], ang: [32, 34, 30], clr: 0.12, snd: 'drop' },
};
const CARD_T = 2.0, CARD_MAX = 4.0, FB_T = 1.1, GAP_T = 0.9, AFTER_HIT = 1.4, BALL_MAX = 6;   // 카드가 두 단어로 짧아져 다시 2초 (12-12 사용자: 7초는 너무 김)
const OVER_LATE_MIN = 0.16;   // 오버에 '직선(늦게)'를 시키려면 초록 구간이 정타 뒤로 이만큼(초)은 남아야 함

const CSS = `
body.drill #score, body.drill #serveHint { visibility: hidden; }
#drill { position: fixed; inset: 0; z-index: 7; pointer-events: none; font-family: var(--bc-kr, system-ui, sans-serif); color: #f3f5fa; }
#drill .cd { position: absolute; top: 16px; left: 50%; transform: translateX(-50%); box-sizing: border-box; min-width: 460px; max-width: min(760px, 86vw); padding: 12px 46px 16px 36px;
  background: linear-gradient(100deg, rgba(8,11,20,.95), rgba(14,22,46,.94)); box-shadow: inset 7px 0 0 #3d6fd6, 0 14px 40px rgba(0,0,0,.45); clip-path: polygon(22px 0, 100% 0, calc(100% - 22px) 100%, 0 100%); }
#drill .cd.in { animation: drIn .35s cubic-bezier(.2,.8,.2,1) both; }
@keyframes drIn { from { transform: translateX(calc(-50% - 30px)); opacity: 0; } to { transform: translateX(-50%); opacity: 1; } }
#drill .kk { display: flex; align-items: center; gap: 10px; font: 800 14px var(--bc-kr); color: rgba(220,228,245,.8); }
#drill .kk b { color: #fff; }
#drill .kk .n { font: italic 800 16px var(--bc-num, sans-serif); color: #fff; letter-spacing: .02em; }
#drill .hd { margin-top: 6px; font: italic 900 clamp(34px, 4.4vw, 52px)/1.05 var(--bc-kr); letter-spacing: -.04em; }
#drill .ch.tg i { width: 16px; height: 16px; border-radius: 50%; border: 4px solid #ff2d3d; box-sizing: border-box; }
#drill .rw { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
#drill .ch { display: inline-flex; align-items: center; gap: 8px; height: 34px; padding: 0 16px; background: rgba(255,255,255,.08); font: 800 17px var(--bc-kr); clip-path: polygon(8px 0, 100% 0, calc(100% - 8px) 100%, 0 100%); }
#drill .ch small { font: 700 13px var(--bc-kr); color: rgba(220,228,245,.7); }
#drill .ch i { width: 12px; height: 12px; border-radius: 50%; flex: none; }
#drill .ch.g i { background: #7dff9a; } #drill .ch.o i { background: #ff8a2a; }
#drill .ch.adj { box-shadow: inset 0 -3px 0 #ffd166; }
#drill .sub { margin-top: 8px; font: 700 15px/1.45 var(--bc-kr); color: rgba(220,228,245,.82); max-width: 600px; }
#drill .go { margin-top: 10px; font: 800 20px var(--bc-kr); color: #ffd166; }
#drill .go::before { content: ''; display: inline-block; width: 26px; height: 6px; margin-right: 10px; vertical-align: middle; background: #ff4d2e; transform: skewX(-30deg); }
#drill .pg { display: flex; gap: 3px; margin-top: 12px; height: 5px; }
#drill .pg i { flex: 1; background: rgba(255,255,255,.14); transform: skewX(-30deg); }
#drill .pg i.d { background: #6f97ff; } #drill .pg i.c { background: #fff; }
#drill .fb { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; min-height: 34px; }
#drill .fb .ch { height: 34px; font-size: 16px; }
#drill .fb .ch.y { background: rgba(42,208,124,.22); box-shadow: inset 4px 0 0 #2ad07c; } #drill .fb .ch.y em { color: #2ad07c; }
#drill .fb .ch.x { background: rgba(255,77,46,.22); box-shadow: inset 4px 0 0 #ff4d2e; } #drill .fb .ch.x em { color: #ff6b4f; }
#drill .fb .ch em { font-style: normal; font-weight: 900; font-size: 19px; }
#drill .fb.on { animation: drIn2 .25s ease both; }
@keyframes drIn2 { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: none; } }
#drill .quit { position: absolute; left: 22px; top: 18px; pointer-events: auto; min-height: 44px; padding: 0 22px; border: 0; background: rgba(8,11,20,.86); color: #f3f5fa; font: 800 14px var(--bc-kr); cursor: pointer; clip-path: polygon(8px 0, 100% 0, calc(100% - 8px) 100%, 0 100%); }
#drill .quit:hover { background: rgba(40,50,80,.95); }
#drill .rp { position: absolute; inset: 0; pointer-events: auto; overflow-y: auto; background: radial-gradient(ellipse at 28% 38%, rgba(18,34,80,.6), rgba(3,5,10,.94) 70%); }
#drill .rp .in { box-sizing: border-box; max-width: 1180px; margin: 0 auto; padding: clamp(18px, 4vh, 44px) clamp(18px, 4vw, 54px); display: grid; grid-template-columns: 1.15fr 1fr; gap: 18px 30px; }
#drill .rp .tp { grid-column: 1 / -1; display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; flex-wrap: wrap; }
#drill .rp h1 { margin: 6px 0 0; font: italic 900 clamp(40px, 5.4vw, 70px)/1 var(--bc-kr); letter-spacing: -.05em; }
#drill .rp h1 .num { margin-left: .25em; font-family: var(--bc-num, sans-serif); font-weight: 800; }
#drill .rp h1 small { margin-left: 12px; font: 800 18px var(--bc-kr); color: rgba(220,228,245,.7); letter-spacing: 0; }
#drill .rp .bx { padding: 16px 22px 18px; background: rgba(16,21,36,.88); border-top: 4px solid #3d6fd6; }
#drill .rp .bx.hot { border-top-color: #ff4d2e; }
#drill .rp h3 { margin: 0 0 12px; font: 800 13px var(--bc-kr); color: rgba(220,228,245,.7); letter-spacing: .04em; }
#drill .rp .at { display: grid; grid-template-columns: 9.5em 1fr 3.6em 3.6em; align-items: center; gap: 8px 12px; }
#drill .rp .at .nm { font: 800 15px var(--bc-kr); }
#drill .rp .at .nm small { display: block; font: 600 11.5px var(--bc-kr); color: rgba(220,228,245,.6); }
#drill .rp .at .br { height: 12px; background: rgba(255,255,255,.08); transform: skewX(-20deg); overflow: hidden; }
#drill .rp .at .br i { display: block; height: 100%; background: #6f97ff; }
#drill .rp .at .br i.w { background: #ff4d2e; }
#drill .rp .at .pc { font: italic 800 24px var(--bc-num, sans-serif); text-align: right; }
#drill .rp .at .ct { font: 700 12.5px var(--bc-num, sans-serif); color: rgba(220,228,245,.6); text-align: right; }
#drill .rp table { border-collapse: collapse; width: 100%; font: 700 14px var(--bc-kr); }
#drill .rp th, #drill .rp td { padding: 7px 10px; text-align: center; border-bottom: 1px solid rgba(255,255,255,.07); }
#drill .rp th { font-size: 12px; color: rgba(220,228,245,.65); font-weight: 800; }
#drill .rp td.k { text-align: left; font-weight: 800; }
#drill .rp td.ok { color: #2ad07c; font-weight: 900; } #drill .rp td.no { color: #ff8a6f; font-weight: 900; } #drill .rp td.z { color: rgba(220,228,245,.3); }
#drill .rp .tm { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
#drill .rp .tm b { font: italic 800 40px var(--bc-num, sans-serif); }
#drill .rp .tm span { font: 700 15px var(--bc-kr); color: rgba(220,228,245,.8); }
#drill .rp .tl { margin-top: 10px; display: flex; gap: 8px; flex-wrap: wrap; }
#drill .rp .note { margin-top: 10px; font: 600 12.5px/1.5 var(--bc-kr); color: rgba(220,228,245,.62); }
#drill .rp .bt { grid-column: 1 / -1; display: flex; gap: 12px; flex-wrap: wrap; }
#drill .rp .bt button { min-height: 60px; padding: 0 34px; border: 0; background: rgba(255,255,255,.1); color: #fff; font: italic 900 21px var(--bc-kr); cursor: pointer; clip-path: polygon(16px 0, 100% 0, calc(100% - 16px) 100%, 0 100%); }
#drill .rp .bt button.pri { background: #fff; color: #0a0e18; }
#drill .rp .bt button:hover { filter: brightness(1.12); }
#drill .rp .bt button:focus-visible, #drill .quit:focus-visible { outline: 3px solid #6f97ff; outline-offset: -3px; clip-path: none; }
#drill .rp .bt .sv { margin-left: auto; }
#drill .rp .saved { align-self: center; font: 700 13px var(--bc-kr); color: rgba(220,228,245,.7); }
@media (max-width: 900px) { #drill .rp .in { grid-template-columns: 1fr; } #drill .cd { min-width: 0; } }
@media (min-width: 1600px) { #drill .cd, #drill .rp .in { zoom: 1.25; } }
@media (prefers-reduced-motion: reduce) { #drill .cd.in, #drill .fb.on { animation: none; } }   /* 움직임 줄이기: 카드와 판정 글은 밀려 들어오지 않고 바로 */
#drillGo { display: grid; gap: 3px; width: 100%; min-height: 52px; margin: -8px 0 18px; padding: 8px 14px; box-sizing: border-box; border: 0; border-left: 3px solid #6f97ff; background: rgba(61,111,214,.14); color: #f3f5fa; text-align: left; cursor: pointer; font-family: var(--bc-kr); }
#drillGo b { font: 800 15px var(--bc-kr); }
#drillGo small { font: 600 13px/1.35 var(--bc-kr); color: rgba(220,228,245,.78); }
#drillGo:hover:not(:disabled) { background: rgba(61,111,214,.26); }
#drillGo:disabled { cursor: default; border-left-color: rgba(255,255,255,.2); background: rgba(255,255,255,.04); }
#drillGo:disabled b { color: rgba(243,245,250,.5); }
#drillGo:focus-visible { outline: 2px solid #6f97ff; outline-offset: 2px; }
`;

const el = (tag, cls, text, kids) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; if (kids) e.append(...kids.filter(Boolean)); return e; };
const fx = (v, d = 3) => (typeof v === 'number' && Number.isFinite(v) ? +v.toFixed(d) : null);
const LBL = {   // 혼동표·피드백 이름
  ou: { over: '오버', under: '언더' }, side: { fore: '포핸드', back: '백핸드', none: '모름' },
  dir: { cross: '크로스', center: '가운데', straight: '직선' }, pw: { weak: '약', mid: '중', strong: '강' },
  tech: { smash: '스매시', clear: '클리어', drop: '드롭', lift: '리프트', hairpin: '헤어핀', drive: '드라이브', push: '푸시', kill: '네트 킬', none: '없음' },
};
const ATTR = [
  ['ou', '오버/언더', '원 색에 맞춰 위아래'], ['side', '포핸드/백핸드', ''], ['dir', '방향', '치는 시점, 맞힌 공만'], ['pw', '세기', '약 중 강'], ['tech', '기술', '참고, 맞힌 공만'],
];
const MAIN4 = ['ou', 'side', 'dir', 'pw'];

// ---- 공 보내는 기계 (라켓 시험과 튜토리얼(tutorial.js)이 같이 씀): 상대가 공을 들고 기다리기, 제자리로 걷기, 공 고르기, 보내기 ----
export function makeFeeder(G) {
  const home = () => ({ x: G.ME_HOME.x, z: G.ME_HOME.z || 0 });
  const near = (o, x, z) => Math.hypot(o.x - x, o.z - z) < 0.15;
  const put = (o, x, z) => Object.assign(o, { x, z, tx: x, tz: z, vx: 0, vz: 0, pend: null, arriveAt: null });
  const sideZ = side => (side === 'fore' ? 1 : -1) * (G.lefty() ? -1 : 1);   // 오른손잡이 포핸드 = 내 오른쪽(+z)
  // 공을 기계(상대) 손에 들고 있게: 다음 공까지 경기 시계만 돌고 셔틀은 멈춤
  function hold() {
    const { sh, ai, me } = G;
    Object.assign(sh, { state: 'serveAI', ready: true, x: ai.x - 0.45, y: 1.05, z: ai.z - 0.05, vx: 0, vy: 0, vz: 0, idealT: null, late: null, lateEnd: null, ouT: null, trail: [], hist: [], netted: false, frozen: false, weak: false, loose: false, isServe: false });
    Object.assign(ai, { hitAt: null, willHit: false, diveAt: null, saveDive: false });
    Object.assign(me, { diveAt: null, saveDive: false, forced: false });
  }
  function walkHome(aiAt) { const h = home(); G.goTo(G.me, h.x, h.z); G.goTo(G.ai, aiAt.x, aiAt.z); }
  const atHome = fo => { const h = home(), F = FEED[fo] || FEED.over; return near(G.me, h.x, h.z) && near(G.ai, F.ai.x, F.ai.z); };
  // 공 고르기: 정한 자리에서 보낸 공이 홈에서 제때 닿고, 앞 타점 높이가 지시(초록 = 1.5m 이상, 주황 = 아래)와 맞는 것. 못 찾으면 반대 종류로, 그래도 없으면 null
  function pick(ou0, side, i) {
    const h = home(), at = { x: h.x, z: h.z, vx: 0, vz: 0 }, zs = sideZ(side);
    for (const fo of [ou0, ou0 === 'over' ? 'under' : 'over']) {
      const F = FEED[fo];
      for (let k = 0; k < 3; k++) {
        const j = (i + k) % 3, from = { x: F.from.x, y: F.from.y, z: F.ai.z }, to = { x: F.x[j], z: zs * F.z[j] };
        const shot = G.solveShot(from, to, F.ang[j], F.clr), p = G.dry(shot, at);
        if (p && p.reachable && (fo === 'over') === (p.y >= G.OU_Y)) return { fo, from, to, ang: F.ang[j], clr: F.clr, y: fx(p.y, 2), t: fx(p.t) };
      }
    }
    return null;
  }
  // 보내기: 실제로 뜬 원(게임이 정한 값) g 끝까지 초록 / go 초록 → 주황 / o 처음부터 주황 / none 원 없음
  function launch(pk) {
    const { sh, me, ai } = G, F = FEED[pk.fo], h = home();
    if (!near(me, h.x, h.z)) put(me, h.x, h.z);
    if (!near(ai, F.ai.x, F.ai.z)) put(ai, F.ai.x, F.ai.z);
    Object.assign(ai, { shotKind: 'feed', contactAt: G.t, hitPt: { ...pk.from }, hitKind: 'serve', swingT: 0, swingDir: 'up', lateShot: false, weakShot: false });
    G.launch(G.solveShot(pk.from, pk.to, pk.ang, pk.clr));
    G.snd(F.snd);
    return sh.idealT == null ? 'none' : sh.ouT == null ? 'g' : sh.ouT <= sh.idealT ? 'o' : 'go';
  }
  // 자리: 포핸드는 게임이 정한 그대로(공이 라켓 쪽), 백핸드는 공 반대쪽에 서서 백핸드로 치는 모습 (판정과는 상관없음)
  function stance(side) {
    const { me } = G;
    if (!me.hitPt) return;
    const rs = G.lefty() ? -1 : 1, back = side === 'back', d = back ? (me.hitPt.y >= 1.6 ? 0.75 : 0.45) : 0.45;
    const z = me.hitPt.z - rs * d * (back ? -1 : 1);
    if (me.pend) me.pend.z = z; else me.tz = z;
  }
  return { home, near, put, hold, walkHome, atHome, pick, launch, stance };
}

export function makeDrill(G) {
  if (!document.getElementById('drillCss')) { const st = document.createElement('style'); st.id = 'drillCss'; st.textContent = CSS; document.head.append(st); }
  const root = el('div', 'hidden'); root.id = 'drill'; root.setAttribute('role', 'region'); root.setAttribute('aria-label', '라켓 시험');
  document.body.append(root);
  const S = { on: false, phase: null, t: 0, i: -1, balls: [], cur: null, fbUntil: 0, startedAt: null, endedAt: null, saved: false };
  let cardEl = null, fbEl = null;
  const K = makeFeeder(G), { hold, walkHome, near } = K;

  // ---------- 메뉴 입구: '대전 모드' 바로 아래. 1인 플레이 + 라켓 연결일 때만 ----------
  const menuBtn = el('button', null, null, [el('b', null, '라켓 시험'), el('small')]); menuBtn.type = 'button'; menuBtn.id = 'drillGo';
  { const pt = document.getElementById('pracTools'), seg = document.getElementById('vsSeg'), hp = document.getElementById('helpPanel'); if (pt) pt.append(menuBtn); else if (seg) seg.after(menuBtn); else if (hp) hp.prepend(menuBtn); }   // 메뉴 '연습' 아래
  const updMenu = () => {
    const why = G.why(), sm = menuBtn.querySelector('small');
    menuBtn.disabled = !!why;
    const t = why || '공 24개로 내 스윙이 뜻대로 인식되는지 재요';
    if (sm.textContent !== t) sm.textContent = t;
  };
  updMenu(); setInterval(updMenu, 500);
  menuBtn.addEventListener('click', () => { if (G.why()) return; G.closeMenu(); if (G.need && G.need(() => { if (!G.why() && !S.on) start(); })) return; start(); });   // 라켓이 없으면 QR 창, 연결되면 시작

  // ---------- 카드 (경기장 위쪽 가운데) ----------
  function kick(label, n) {
    const k = el('div', 'kk', null, [el('b', null, '라켓 시험'), label ? el('span', null, label) : null, n ? el('span', 'n', n) : null]);
    return k;
  }
  function progress() {
    const pg = el('div', 'pg');
    for (let i = 0; i < SEQ.length; i++) pg.append(el('i', i < S.i || (i === S.i && S.cur && S.cur.done) ? 'd' : i === S.i ? 'c' : ''));
    return pg;
  }
  function render(anim = true) {
    root.replaceChildren();
    if (!S.on) return;
    if (S.phase === 'report') { root.append(report()); return; }
    const cd = el('div', 'cd' + (anim ? ' in' : '')); cd.setAttribute('role', 'status'); cd.setAttribute('aria-live', 'polite');
    if (S.phase === 'intro') {
      cd.append(kick('', `공 ${SEQ.length}개`), el('div', 'hd', '카드대로 쳐 보세요'),
        el('div', 'sub', '공마다 칠 기술이 떠요. 빨간 원 쪽으로 보내 보세요. 일찍 치면 크로스, 늦게 치면 직선으로 가요.'),
        el('div', 'go', '준비되면 라켓을 휘두르세요'));
    } else if (S.cur) {
      // 카드는 한눈에: 포핸드/백핸드 + 기술 이름만. 어디로 보낼지는 상대 코트 바닥의 빨간 원 (12-12 사용자: 다 못 읽고 치게 됨)
      const w = S.cur.want, tx = drillText(w);
      cd.append(kick(S.cur.void ? '이 공은 건너뛰어요' : '', `${S.i + 1} / ${SEQ.length}`), el('div', 'hd', `${NAME.side[w.side]} ${tx.tech}`),
        el('div', 'rw', null, [el('span', 'ch tg', null, [el('i'), document.createTextNode('빨간 원으로')])]));
      fbEl = el('div', 'fb'); cd.append(fbEl);
      cd.append(progress());
    }
    cardEl = cd; root.append(cd);
    const q = el('button', 'quit', '끝내기'); q.type = 'button'; q.addEventListener('click', () => stop()); root.append(q);
  }
  // 스윙마다 짧게: 속성마다 ✓/✗ (인식된 값을 이름으로)
  function showFb(rec, m) {
    S.fbUntil = G.t + FB_T;
    if (!fbEl) return;
    const c = (ok, txt) => el('span', 'ch ' + (ok ? 'y' : 'x'), null, [document.createTextNode(txt), el('em', null, ok ? '✓' : '✗')]);
    const kids = [];
    if (!rec) kids.push(c(false, '놓침'));
    else {
      kids.push(c(m.hit, m.hit ? '맞힘' : rec.r === 'early' ? '빨랐어요' : rec.r === 'late' ? '늦었어요' : '헛스윙'));
      if (m.ou !== null) kids.push(c(m.ou, LBL.ou[rec.ou]));
      if (m.side !== null) kids.push(c(m.side, LBL.side[rec.side]));
      if (m.dir !== null) kids.push(c(m.dir, LBL.dir[rec.dir]));
      if (m.pw !== null) kids.push(c(m.pw, '세기 ' + LBL.pw[rec.s]));
    }
    fbEl.replaceChildren(...kids); fbEl.classList.remove('on'); void fbEl.offsetWidth; fbEl.classList.add('on');
    G.send({ t: 'drill', k: 'fb', n: S.i + 1, N: SEQ.length, r: !rec ? 'miss' : ['hit', 'early', 'late'].includes(rec.r) ? rec.r : 'miss', ok: m ? { hit: m.hit, ou: m.ou, side: m.side, dir: m.dir, pw: m.pw } : { hit: false, ou: null, side: null, dir: null, pw: null } });
  }
  const clearFb = () => { if (fbEl) fbEl.replaceChildren(); };

  // ---------- 진행 ----------
  function start() {
    G.prep();
    Object.assign(S, { on: true, phase: 'intro', t: 0, i: -1, balls: [], cur: null, fbUntil: 0, startedAt: new Date().toISOString(), endedAt: null, saved: false });
    document.body.classList.add('drill'); root.classList.remove('hidden');
    hold(); walkHome(FEED.over.ai);
    render(); G.send({ t: 'drill', k: 'intro' });
  }
  function stop(toMatch = true) {
    if (!S.on) return;
    S.on = false; S.phase = null; S.cur = null;
    document.body.classList.remove('drill'); root.classList.add('hidden'); root.replaceChildren();
    G.send({ t: 'drill', k: 'off' });
    if (toMatch) G.finish();
  }
  function plan(i) {
    const [ou0, side, tech0, dir0] = SEQ[i], adj = [];
    let want = { side, ou: ou0, tech: tech0, pw: PW[tech0], dir: dir0 };
    const pick = K.pick(ou0, side, i);
    if (pick && pick.fo !== want.ou) { want = flipOu(want); adj.push('ou'); }
    return { n: i + 1, want, asked: { ou: ou0, tech: tech0, dir: dir0 }, adj, feed: pick, void: !pick, swings: [], done: false, t0: null, hitAt: null, ring: null, win: null };
  }
  function flipOu(w) { const ou = w.ou === 'over' ? 'under' : 'over'; return { ...w, ou, tech: (ou === 'over' ? OVER_BY_PW : UNDER_BY_PW)[w.pw], pw: ou === 'under' && w.pw === 'mid' ? 'strong' : w.pw }; }
  function sendCard() { const w = S.cur.want; G.send({ t: 'drill', k: 'card', n: S.i + 1, N: SEQ.length, side: w.side, ou: w.ou, pw: w.pw, tech: w.tech, dir: w.dir }); }
  function nextBall() {
    S.i++;
    if (S.i >= SEQ.length) { finish(); return; }
    S.cur = plan(S.i); S.balls.push(S.cur); S.phase = 'card'; S.t = 0;
    hold(); walkHome(S.cur.feed ? FEED[S.cur.feed.fo].ai : FEED.over.ai);
    render(); sendCard();
  }
  function feed() {
    const c = S.cur, { sh, me } = G;
    if (c.void) { c.done = true; S.phase = 'gap'; S.t = 0; return; }
    const act = K.launch(c.feed);
    c.t0 = G.t;
    c.ring = act;
    c.win = { ideal: fx(sh.idealT == null ? null : sh.idealT - c.t0), ou: fx(sh.ouT == null || sh.ouT < c.t0 ? null : sh.ouT - c.t0), end: fx(sh.late ? sh.late.t1 - c.t0 : null), y: me.hitPt ? fx(me.hitPt.y, 2) : null };
    let changed = false;
    if (act === 'none') { c.void = true; changed = true; }
    else if ((c.want.ou === 'over') !== (act !== 'o')) { c.want = flipOu(c.want); c.adj.push('ou'); changed = true; }   // 원 색과 다른 지시는 절대 안 냄
    if (!c.void && c.want.ou === 'over' && c.want.dir === 'straight' && act === 'go' && sh.ouT - sh.idealT < OVER_LATE_MIN) { c.want = { ...c.want, dir: 'cross' }; c.adj.push('dir'); changed = true; }
    if (!c.void) K.stance(c.want.side);
    S.phase = 'play'; S.t = 0;
    if (changed) { render(false); sendCard(); }
  }
  function ballEnd() {
    const c = S.cur;
    if (!c || c.done) return;
    c.done = true;
    if (!c.void && !c.swings.length) showFb(null, null);
    hold(); S.phase = 'gap'; S.t = 0;
    if (cardEl) { const pg = cardEl.querySelector('.pg'); if (pg) pg.replaceWith(progress()); }
  }
  function finish() {
    S.phase = 'report'; S.cur = null; S.endedAt = new Date().toISOString(); hold();
    const sm = summary();
    G.log({ ev: 'drill', n: sm.n, hit: sm.hit, attrs: Object.fromEntries(MAIN4.concat('tech').map(k => [k, sm.attrs[k]])), worst: sm.worst, eMs: sm.timing.mean, sdMs: sm.timing.sd });
    render(); G.send({ t: 'drill', k: 'end' });
    setTimeout(() => { const b = root.querySelector('.rp .bt button'); if (b) b.focus(); }, 50);
  }

  // ---------- 매 프레임 (game3d update 안, 선수 이동 뒤): true면 그 프레임의 셔틀 진행을 건너뜀 ----------
  function tick(dt) {
    if (!S.on) return false;
    if (!G.modeOk()) { stop(false); return false; }   // 2인, 온라인, 관전으로 바뀜: 조용히 닫음 (그쪽이 새 경기를 시작함)
    S.t += dt;
    if (S.fbUntil && G.t > S.fbUntil) { S.fbUntil = 0; if (S.phase === 'play' || S.phase === 'gap') clearFb(); }
    if (S.phase === 'intro' || S.phase === 'report') { hold(); return true; }
    if (S.phase === 'card') {
      hold();
      const F = S.cur.feed ? FEED[S.cur.feed.fo] : FEED.over;
      if (S.t >= CARD_MAX || (S.t >= CARD_T && near(G.me, G.ME_HOME.x, G.ME_HOME.z || 0) && near(G.ai, F.ai.x, F.ai.z))) { feed(); return S.phase !== 'play'; }
      return true;
    }
    if (S.phase === 'gap') {
      hold();
      if (S.t >= GAP_T && G.t >= S.fbUntil) nextBall();
      return true;
    }
    // play: 공이 날아가는 동안은 게임 그대로. 상대 코트로 넘어간 공은 받아 치지 않음
    const c = S.cur, { sh, ai } = G;
    if (sh.state === 'toAI') Object.assign(ai, { hitAt: null, willHit: false, diveAt: null });
    if ((c.hitAt != null && G.t - c.hitAt > AFTER_HIT) || G.t - c.t0 > BALL_MAX) { ballEnd(); return true; }
    return false;
  }
  // 스윙 받기 전(game3d onSwing 맨 앞): 돌려준 값이 있으면 그 결과로 끝(게임 판정 안 함)
  function gate(meta) {
    if (!S.on) return null;
    if (S.phase === 'intro') { if (meta && meta.soft) return 'ignored'; nextBall(); return 'ready'; }
    if (S.phase !== 'play') return 'ignored';
    const st = G.sh.state;
    return st === 'toMe' || st === 'landing' ? null : 'ignored';
  }
  // 게임 판정 뒤: 지시와 비교해 기록
  function swing(info) {
    const c = S.cur;
    if (!S.on || S.phase !== 'play' || !c || c.done) return;
    const r = info.r || {}, m = info.meta && typeof info.meta === 'object' ? info.meta : {}, hit = r.result === 'hit';
    const raw = {}; for (const k of Object.keys(m)) { const v = m[k]; if (k !== 't' && (typeof v === 'number' || typeof v === 'boolean' || v === null || (typeof v === 'string' && v.length <= 24))) raw[k] = v; }
    const rec = {
      at: fx(info.at - c.t0), r: r.result || null, d: info.d || null, ou: info.d === 'down' ? 'over' : info.d === 'up' ? 'under' : null, s: info.s || null,
      side: m.side === 'fore' || m.side === 'back' ? m.side : null, h: info.h || null, vz: fx(typeof m.vz === 'number' ? m.vz : null, 2),
      e: r.dtErr == null ? null : fx(-r.dtErr),   // + 늦음, − 이름 (초): 그 공의 앞 타점(정타) 시각 기준
      aim: hit && typeof r.aim === 'number' ? r.aim : null, dir: hit && typeof r.aim === 'number' ? G.aimLabel(r.aim) : null,
      tech: r.tech || null, zone: hit ? (r.under ? 'under' : 'over') : null, weak: !!r.weak, late: !!r.late, short: !!r.short, techY: fx(r.techY, 2), raw,
    };
    rec.match = match(c.want, rec);
    c.swings.push(rec);
    if (hit && c.hitAt == null) c.hitAt = G.t;
    showFb(rec, rec.match);
  }
  function match(w, rec) {
    const hit = rec.r === 'hit';
    return { hit, ou: rec.ou ? rec.ou === w.ou : null, side: rec.side ? rec.side === w.side : null, dir: hit && rec.dir ? rec.dir === w.dir : null, pw: rec.s ? rec.s === w.pw : null, tech: hit && rec.tech ? rec.tech === w.tech : null };
  }

  // ---------- 결과 ----------
  const mainOf = b => (b.swings.find(s => s.r === 'hit') || b.swings[0] || null);   // 공마다 하나: 맞힌 스윙, 없으면 첫 스윙
  function summary() {
    const bs = S.balls.filter(b => b.done && !b.void), mains = bs.map(mainOf);
    const attrs = {};
    for (const [k] of ATTR) { let ok = 0, n = 0; for (let i = 0; i < bs.length; i++) { const m = mains[i] && mains[i].match[k]; if (m === true || m === false) { n++; if (m) ok++; } } attrs[k] = { ok, n, p: n ? Math.round(ok / n * 100) : null }; }
    const hit = mains.filter(m => m && m.r === 'hit').length;
    let worst = null; for (const k of MAIN4) if (attrs[k].n && (worst === null || attrs[k].ok / attrs[k].n < attrs[worst].ok / attrs[worst].n)) worst = k;
    // 혼동표: 줄 = 시킨 것, 칸 = 인식된 것
    const conf = {};
    if (worst) {
      const want = b => b.want[worst], got = m => worst === 'ou' ? m.ou : worst === 'side' ? (m.side || 'none') : worst === 'dir' ? m.dir : m.s;
      for (let i = 0; i < bs.length; i++) { const m = mains[i]; if (!m || m.match[worst] === null) continue; const a = want(bs[i]), g = got(m); (conf[a] = conf[a] || {})[g] = (conf[a][g] || 0) + 1; }
    }
    const es = mains.filter(m => m && m.r === 'hit' && m.e != null).map(m => m.e * 1000);   // 맞힌 스윙만 (헛스윙의 큰 어긋남이 평균을 흔들지 않게)
    const mean = es.length ? es.reduce((a, b) => a + b, 0) / es.length : null, sd = es.length > 1 ? Math.sqrt(es.reduce((a, b) => a + (b - mean) ** 2, 0) / (es.length - 1)) : null;
    const byDir = {};
    for (const d of ['cross', 'center', 'straight']) { const v = bs.map((b, i) => b.want.dir === d && mains[i] && mains[i].r === 'hit' && mains[i].e != null ? mains[i].e * 1000 : null).filter(x => x != null); byDir[d] = { n: v.length, mean: v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null }; }
    return { n: bs.length, skipped: S.balls.filter(b => b.void).length, hit, swung: mains.filter(Boolean).length, attrs, worst, conf, weak: mains.filter(m => m && m.weak).length,
      timing: { n: es.length, mean: mean == null ? null : Math.round(mean), sd: sd == null ? null : Math.round(sd), byDir } };
  }
  const sgn = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v);
  function report() {
    const sm = summary(), wrap = el('div', 'rp'), inn = el('div', 'in'); wrap.append(inn);
    wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-label', '라켓 시험 결과');
    const pct = sm.n ? Math.round(sm.hit / sm.n * 100) : 0;
    inn.append(el('div', 'tp', null, [el('div', null, null, [kick('결과', ''), el('h1', null, null, [document.createTextNode('맞힌 공 '), el('span', 'num', `${sm.hit} / ${sm.n}`), el('small', null, `${pct}%${sm.skipped ? `, 건너뛴 공 ${sm.skipped}개` : ''}`)])])]));
    // 속성별 맞은 비율
    const at = el('div', 'at');
    for (const [k, nm, sub] of ATTR) {
      const a = sm.attrs[k], w = k === sm.worst;
      const bar = el('div', 'br', null, [el('i', w ? 'w' : '')]); bar.firstChild.style.width = (a.p ?? 0) + '%';
      at.append(el('div', 'nm', nm, [sub ? el('small', null, sub) : null]), bar, el('div', 'pc', a.p == null ? '-' : a.p + '%'), el('div', 'ct', `${a.ok}/${a.n}`));
    }
    inn.append(el('div', 'bx', null, [el('h3', null, '뜻대로 인식된 비율'), at,
      el('div', 'note', `맞힘은 공에 닿은 비율이에요. 나머지는 공마다 한 스윙(맞힌 스윙, 없으면 첫 스윙)으로 셌어요.${sm.weak ? ` 원 색과 다른 스윙으로 약하게 넘어간 공 ${sm.weak}개.` : ''}`)]));
    // 가장 안 맞는 속성의 혼동표
    const right = el('div', null, null, []); right.style.display = 'grid'; right.style.gap = '18px'; right.style.alignContent = 'start';
    if (sm.worst) {
      const k = sm.worst, L = LBL[k], cols = k === 'side' ? ['fore', 'back', 'none'] : Object.keys(L), rows = Object.keys(L).filter(r => r !== 'none' && sm.conf[r]);
      const tb = el('table'), hr = el('tr', null, null, [el('th', null, '시킨 것 → 인식')]);
      for (const c of cols) hr.append(el('th', null, L[c]));
      tb.append(hr);
      for (const r of rows) { const tr = el('tr', null, null, [el('td', 'k', L[r])]); for (const c of cols) { const v = (sm.conf[r] || {})[c] || 0; tr.append(el('td', !v ? 'z' : c === r ? 'ok' : 'no', String(v))); } tb.append(tr); }
      right.append(el('div', 'bx hot', null, [el('h3', null, `가장 안 맞는 것: ${ATTR.find(a => a[0] === k)[1]} (${sm.attrs[k].p}%)`), tb]));
    }
    // 치는 시점
    const T = sm.timing, tmBox = el('div', 'bx', null, [el('h3', null, '치는 시점 (정타 기준, + 늦음)')]);
    if (T.n) {
      tmBox.append(el('div', 'tm', null, [el('b', null, `${sgn(T.mean)}ms`), el('span', null, T.sd != null ? `평균, 흩어짐 ±${T.sd}ms (맞힌 공 ${T.n}개)` : `평균 (맞힌 공 ${T.n}개)`)]));
      const tl = el('div', 'tl');
      for (const d of ['cross', 'center', 'straight']) { const b = T.byDir[d]; if (b.n) tl.append(el('span', 'ch', null, [el('small', null, `${NAME.when[d]} 치라고 할 때`), document.createTextNode(`${sgn(b.mean)}ms`)])); }
      const c = G.aimCenter ? Math.round(G.aimCenter('me') * 1000) : 30;
      tmBox.append(tl, el('div', 'note', `내 정타 시점은 ${sgn(c)}ms예요(최근 스윙으로 자동 맞춤). ${sgn(c - 25)} ~ ${sgn(c + 25)}ms는 가운데, 그보다 이르면 크로스, 늦으면 직선이에요. 애매할 때는 라켓을 내 쪽으로 틀면 직선, 반대로 틀면 크로스로 거들어요.`));
    } else tmBox.append(el('div', 'note', '잰 스윙이 없어요.'));
    right.append(tmBox);
    inn.append(right);
    // 버튼
    const b = (t, cls, f) => { const x = el('button', cls, t); x.type = 'button'; x.addEventListener('click', f); return x; };
    const saved = el('span', 'saved', S.saved ? '저장했어요' : '');
    inn.append(el('div', 'bt', null, [b('다시', 'pri', () => start()), b('끝내기', '', () => stop()), b('결과 저장', 'sv', () => { save(); saved.textContent = '저장했어요'; }), saved]));
    return wrap;
  }
  function data() {
    return {
      kind: 'phonminton-drill', v: 1, startedAt: S.startedAt, endedAt: S.endedAt, savedAt: new Date().toISOString(), env: G.env(), seq: SEQ.map(s => s.join('/')),
      summary: summary(),
      balls: S.balls.map(b => ({ n: b.n, want: b.want, asked: b.asked, adj: b.adj, void: b.void, ring: b.ring, win: b.win, feed: b.feed, main: b.swings.indexOf(mainOf(b)), swings: b.swings })),
    };
  }
  function save() {
    const d = new Date(), pad = n => String(n).padStart(2, '0');
    G.saveJson(`phonminton-drill-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`, data(), '라켓 시험 결과 저장');
    S.saved = true;
  }

  return { get on() { return S.on; }, get phase() { return S.phase; }, get i() { return S.i; }, get cur() { return S.cur; }, tick, gate, swing, ballEnd, start, stop, summary, data, SEQ };
}
