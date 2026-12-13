// 튜토리얼 (라켓 화면): 경기장 화면이 보낸 {t:'tut'} 카드를 라켓에도 (지금 단계, 한 줄 설명, 진행, 방금 스윙이 좋았는지와 이유)
//   튜토리얼 중에는 평소 스윙 결과(큰 글씨, 세기 막대, 이전 스윙)를 숨겨 카드 결과와 섞이지 않게 함 (body.tut)
//   받은 값은 netmsg.js의 cleanTut로 검사하고, 글은 정해진 말(TUT_L, TUT_WHY)로만 만들어 textContent로 씀. js/phone.js가 PBTut로 넘겨 줌
//   라켓에서 '건너뛰기'(한 번 더 물어봄), '다음으로'(8번 넘게 못 했을 때만 보임)를 누르면 {t:'tut', k:'skip'|'next'}를 보냄
//   레슨(메시지에 ls): 기술 이름, 한 줄, 성공과 시도 수. '그만하기'(한 번 더 물어봄)는 {t:'tut', k:'skip'}
import { cleanTut, TUT_IDS, TUT_L, TUT_ASK, TUT_ASK_SUB, TUT_WHY, lesText } from './badminton/netmsg.js?v=20261213t23';

const st = document.createElement('style');
st.textContent = `
#tutCard { position: relative; align-self: stretch; flex-shrink: 0; margin-top: 14px; word-break: keep-all; padding: 12px 14px 14px;
  background: repeating-linear-gradient(-60deg, transparent 0 7px, rgba(255,255,255,.025) 7px 9px), #0f1426; border-bottom: 3px solid var(--ic, #3fa6ff); }
#tutCard .k { display: flex; align-items: center; gap: 8px; font: 900 12px var(--kr, sans-serif); color: var(--icl, #cfeeff); }
#tutCard .k b { color: var(--icl, #cfeeff); }
#tutCard .k .n { font: italic 800 20px var(--num, sans-serif); color: #fff; }
#tutCard .k .pg { display: flex; gap: 3px; flex: 1; height: 5px; margin-left: 6px; }
#tutCard .k .pg i { flex: 1; background: rgba(255,255,255,.15); }
#tutCard .k .pg i.d { background: var(--icb, #2f62e0); } #tutCard .k .pg i.c { background: #5fe0ff; }
#tutCard .h { display: inline-block; margin-top: 8px; padding-right: .12em; font: italic 900 32px/1.1 var(--kr, sans-serif); letter-spacing: -.04em; color: #fff; transform: skewX(-4deg); transform-origin: left; }
#tutCard .h.ok { color: var(--ok, #2ad07c); }
#tutCard .l { margin-top: 6px; font: 700 17px/1.4 var(--kr, sans-serif); color: var(--dim, rgba(220,228,245,.7)); }
#tutCard .a { display: inline-block; margin-top: 8px; padding: 4px 14px 5px; background: var(--icb, #2f62e0); color: #fff; font: italic 900 24px var(--kr, sans-serif); letter-spacing: -.03em; }
#tutCard .a small { margin-left: 8px; font: 800 15px var(--kr, sans-serif); font-style: normal; color: #dbe8ff; letter-spacing: 0; }
#tutCard .p { display: flex; align-items: center; gap: 7px; margin-top: 10px; font: 800 17px var(--kr, sans-serif); }
#tutCard .p i { width: 14px; height: 14px; border-radius: 50%; border: 2px solid rgba(255,255,255,.35); }
#tutCard .p i.on { background: var(--icb, #2f62e0); border-color: #4f9bff; }
#tutCard .p span { margin-left: 6px; } #tutCard .p small { margin-left: auto; font: 700 14px var(--kr, sans-serif); color: var(--dim, #ccd); }
#tutCard .f { margin-top: 10px; }
#tutCard .f:empty { display: none; }
#tutCard .f b { display: inline-block; padding-right: .12em; font: italic 900 34px/1.1 var(--kr, sans-serif); letter-spacing: -.04em; transform: skewX(-4deg); }
#tutCard .f.y b { color: var(--ok, #2ad07c); } #tutCard .f.x b { color: #ff6b4f; }
#tutCard .f span { display: block; margin-top: 3px; font: 800 17px/1.35 var(--kr, sans-serif); color: #f3f5fa; }
#tutCard .g { margin-top: 10px; font: 800 17px var(--kr, sans-serif); color: #5fe0ff; }
#tutCard .bt { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; align-items: center; }
#tutCard .bt button { min-height: 46px; padding: 0 18px; border: 1px solid rgba(63,166,255,.6); background: transparent; color: #e2f4ff; font: 800 16px var(--kr, sans-serif); }
#tutCard .bt button.pri { background: var(--icb, #2f62e0); border-color: transparent; color: #fff; font-weight: 900; }
#tutCard .bt .q { flex-basis: 100%; font: 800 17px var(--kr, sans-serif); }
#tutCard .lc { display: flex; align-items: baseline; gap: 14px; margin-top: 10px; }
#tutCard .lc b { font: italic 900 40px/1 var(--num, sans-serif); color: #5fe0ff; }
#tutCard .lc b small { margin-left: 6px; font: 800 16px var(--kr, sans-serif); font-style: normal; color: #f3f5fa; }
#tutCard .lc span { font: 700 15px var(--kr, sans-serif); color: var(--dim, #ccd); }
#tutCard .bt button:focus-visible { outline: 3px solid var(--me-hi, #6f97ff); outline-offset: -3px; }
body.tut #result, body.tut #big, body.tut #chips, body.tut #str, body.tut #meter, body.tut #hist, body.tut #head, body.tut #kmhBox, body.tut #gauge, body.tut #mvRow { display: none !important; }
@media (max-height: 560px) { #tutCard .h { font-size: 24px; } #tutCard .l { font-size: 15px; } #tutCard .f b { font-size: 26px; } }`;
document.head.append(st);

let card = null, last = null, conf = false, fbT = 0;
const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const bt = (t, cls, f) => { const b = mk('button', cls, t); b.type = 'button'; b.addEventListener('click', f); return b; };
const send = m => (window.PBPhoneOpen && window.PBPhoneOpen() && window.PBPhoneSend ? (window.PBPhoneSend(m), true) : false);
function box() {
  if (card && card.isConnected) return card;
  const sw = document.getElementById('swing');
  if (!sw) return null;
  card = mk('div'); card.id = 'tutCard'; card.setAttribute('role', 'status'); card.setAttribute('aria-live', 'polite');
  sw.prepend(card); document.body.classList.add('tut');
  return card;
}
function kick(m) {
  const k = mk('div', 'k'); k.append(mk('b', null, m && m.ls ? '레슨' : '튜토리얼'));
  if (m && m.l) {
    k.append(mk('span', 'n', `${m.l} / ${m.L}`));
    const pg = mk('div', 'pg'); for (let i = 1; i <= m.L; i++) pg.append(mk('i', i < m.l ? 'd' : i === m.l ? 'c' : '')); k.append(pg);
  }
  return k;
}
// 아래 버튼 줄: 다음으로(받을 때만) + 건너뛰기 (누르면 한 번 더 물어봄)
function buttons(m) {
  const row = mk('div', 'bt');
  if (m.ls) {   // 레슨: 그만하기 (한 번 더 물어봄)
    if (conf) row.append(mk('span', 'q', '레슨을 그만할까요?'), bt('그만하기', 'pri', () => { conf = false; send({ t: 'tut', k: 'skip' }); }), bt('계속하기', null, () => { conf = false; draw(); }));
    else row.append(bt('그만하기', null, () => { conf = true; draw(); }));
    return row;
  }
  if (conf) {
    row.append(mk('span', 'q', '튜토리얼을 건너뛸까요?'), bt('건너뛰기', 'pri', () => { conf = false; send({ t: 'tut', k: 'skip' }); }), bt('계속하기', null, () => { conf = false; draw(); }));
  } else {
    if (m.more) row.append(bt('다음으로', 'pri', () => send({ t: 'tut', k: 'next' })));
    row.append(bt('건너뛰기', null, () => { conf = true; draw(); }));
  }
  return row;
}
function draw(fb) {
  const m = last; if (!m) return;
  const c = box(); if (!c) return;
  if (m.k === 'end') {
    c.replaceChildren(kick(null), mk('div', 'h ok', '튜토리얼 끝!'), mk('div', 'l', '한 번 휘두르면 경기하러 가요'));
    return;
  }
  if (m.ls) { drawLes(c, m, fb); return; }
  const T = TUT_L[TUT_IDS[m.l - 1]], kids = [kick(m)];
  if (m.ph === 'pass') kids.push(mk('div', 'h ok', `${T.name} 통과!`), mk('div', 'l', m.l < m.L ? `다음은 ${TUT_L[TUT_IDS[m.l]].name}` : '마지막 단계까지 했어요'));
  else if (m.ph === 'ex') kids.push(mk('div', 'h', T.name), mk('div', 'l', T.line), mk('div', 'g', '준비되면 라켓을 휘둘러요'));
  else if (m.ph === 'demo') kids.push(mk('div', 'h', T.name), mk('div', 'l', '보기만 하세요. 경기장 화면에서 셔틀을 감싼 원 색을 봐요'));
  else {
    kids.push(mk('div', 'h', T.name));
    if (m.ask) { const a = mk('div', 'a', TUT_ASK[m.ask]); a.append(mk('small', null, TUT_ASK_SUB[m.ask])); kids.push(a); }
    else kids.push(mk('div', 'l', T.go));
    const p = mk('div', 'p'); for (let i = 0; i < m.need; i++) p.append(mk('i', i < m.ok ? 'on' : ''));
    p.append(mk('span', null, `성공 ${m.ok} / ${m.need}`), mk('small', null, `시도 ${m.n}`)); kids.push(p);
    const f = mk('div', 'f');
    if (fb) { f.className = 'f ' + (fb.good ? 'y' : 'x'); f.append(mk('b', null, fb.good ? '좋아요!' : '다시 한 번')); const s = fb.good ? '' : fb.why ? TUT_WHY[fb.why] : ''; if (s) f.append(mk('span', null, s)); }
    kids.push(f);
  }
  kids.push(buttons(m));
  c.replaceChildren(...kids);
}
function fbBox(fb) {
  const f = mk('div', 'f');
  if (fb) { f.className = 'f ' + (fb.good ? 'y' : 'x'); f.append(mk('b', null, fb.good ? '좋아요!' : '다시 한 번')); const s = fb.good ? '' : fb.why ? TUT_WHY[fb.why] : ''; if (s) f.append(mk('span', null, s)); }
  return f;
}
// 레슨 카드: 기술 이름, 한 줄(서브는 지금 넣을 서브), 성공 수와 시도 수, 방금 결과
function drawLes(c, m, fb) {
  const T = lesText(m.ls), kids = [kick(m), mk('div', 'h', T.name)];
  if (m.ph === 'ex') kids.push(mk('div', 'l', T.line), mk('div', 'g', '준비되면 라켓을 휘둘러요'));
  else {
    if (m.ask) { const a = mk('div', 'a', TUT_ASK[m.ask]); a.append(mk('small', null, TUT_ASK_SUB[m.ask])); kids.push(a); }
    else kids.push(mk('div', 'l', T.go));
    const n = mk('b', null, String(m.ok)); n.append(mk('small', null, '성공'));
    const lc = mk('div', 'lc'); lc.append(n, mk('span', null, `시도 ${m.n}`)); kids.push(lc, fbBox(fb));
  }
  kids.push(buttons(m));
  c.replaceChildren(...kids);
}
const key = m => (m.ls ? 'ls:' + m.ls : m.l);   // 같은 단계(레슨이면 같은 기술)인지
function on(d) {
  const m = cleanTut(d);
  if (!m) return;
  if (m.k === 'off') { if (card) card.remove(); card = null; document.body.classList.remove('tut'); last = null; conf = false; return; }
  if (m.k === 'fb') {   // 진행 숫자를 바꾸고 결과를 크게 (다음 카드가 오면 사라짐)
    if (last && last.k === 'card' && key(last) === key(m)) { last = { ...last, ok: m.ok, n: m.n, more: m.more }; draw(m); clearTimeout(fbT); fbT = setTimeout(() => { if (last && last.k === 'card') draw(); }, 2200); }
    return;
  }
  if (m.k === 'card' && last && last.k === 'card' && key(last) === key(m) && m.ph === 'go' && last.ph === 'go' && card && card.querySelector('.f:not(:empty)')) {
    last = m; return;   // 같은 단계의 다음 공: 방금 결과를 조금 더 보여 줌 (타이머가 지우며 다시 그림)
  }
  if (m.k === 'card' && (!last || key(last) !== key(m))) conf = false;
  last = m; clearTimeout(fbT); draw();
}
window.PBTut = d => { if (d && d.t === 'tut') on(d); };
(window.__pbTutQ || []).splice(0).forEach(on);
