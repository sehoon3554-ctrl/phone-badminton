// 라켓 설정 (12-16 사용자: "핸드폰으로도 화면 메뉴의 설정을 할 수 있으면"). 라켓(phone.html) 타임 화면 안의 '설정'
//   경기장 화면이 {t:'cfg'}로 지금 값과 이 라켓이 바꿀 수 있는 것(keys)을 알려 주면 그림. 누르면 {t:'cfgSet', k, v}를 보내고, 경기장이 적용한 값을 다시 보내 줌
//   QR 코드, 대전 모드, 관전 모드, 전체화면, 경기 기록 저장은 경기장 화면에만 있음. 받은 값 검사는 netmsg.js (경기장과 같은 규칙)
import { cleanCfg, CFG_SPD, cleanOpp, cleanLine } from './badminton/netmsg.js?v=20261213t5';

const $ = id => document.getElementById(id);
const rows = $('rsetRows'), note = $('rsetNote');
const send = m => { if (window.PBPhoneOpen && window.PBPhoneOpen() && window.PBPhoneSend) { window.PBPhoneSend(m); return true; } return false; };

// [키, 제목, [값, 이름]...] : 경기장 화면 메뉴와 같은 이름 (진동은 '라켓 진동')
// 12-13 사용자 (설정 단순하게): 자주 바꾸는 4개(난이도, 공 속도, 타격음, 라켓 진동)만 바로 보이고, 나머지는 '더 보기' 안에.
//   지운 기능은 없음. 정면 보정 다시는 설정 아래 버튼 줄(#timeTools)에 그대로
const MAIN = ['diff', 'spd', 'hit', 'vib'];
const SEG = [
  ['diff', '난이도', [['easy', '초보자'], ['normal', '중급자'], ['hard', '상급자']]],
  ['spd', '공 속도', null],
  ['hit', '타격음', [[0, '끔'], [1, '작게'], [2, '기본'], [3, '크게']]],
  ['vib', '라켓 진동', [[0, '끔'], [1, '약하게'], [2, '기본'], [3, '강하게']]],
  ['cam', '카메라', [['tv', '중계 화면'], ['zoom', '중계 확대'], ['fp', '1인칭'], ['behind', '선수 뒤']]],
  ['qual', '화질', [['auto', '자동'], [1, '높음'], [2, '중간'], [3, '낮음'], [4, '최저']]],
  ['hud', '상태 정보', [[false, '끔'], [true, '켬']]],
  ['shoe', '신발 소리', [[0, '끔'], [1, '작게'], [2, '기본'], [3, '크게']]],
  ['room', '체육관 울림', [[false, '끔'], [true, '켬']]],
  ['sndAt', '소리 나는 곳', [['split', '나눠서'], ['racket', '라켓만'], ['screen', '화면만']]],
];
let cfg = null;   // 경기장이 마지막으로 알려 준 값 (cleanCfg를 거친 것)
const row = {};   // 키 → 줄 요소

function sayNote(t) { note.textContent = t; clearTimeout(note._t); note._t = setTimeout(() => { note.textContent = ''; }, 2500); }
function set(k, v) {
  if (!cfg || !cfg.keys.includes(k)) return;
  if (!send({ t: 'cfgSet', k, v })) { sayNote('경기장 화면과 연결돼야 바꿀 수 있어요'); return; }
  if (k !== 'reset') { cfg[k] = v; draw(); }   // 먼저 바꿔 보여 줌. 경기장이 적용한 값이 오면 그 값으로 다시 그림
}
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
// 더 보기: 누르면 아래 칸(moreBox)이 펼쳐짐
const moreBtn = el('button', null, '더 보기'), moreBox = el('div', 'mbox hidden');
moreBtn.id = 'rsetMore'; moreBtn.type = 'button'; moreBox.id = 'rsetMoreBox'; moreBtn.setAttribute('aria-expanded', 'false'); moreBtn.setAttribute('aria-controls', 'rsetMoreBox');
const moreOn = on => { moreBox.classList.toggle('hidden', !on); moreBtn.setAttribute('aria-expanded', on); moreBtn.textContent = on ? '접기' : '더 보기'; };
moreBtn.addEventListener('click', () => moreOn(moreBox.classList.contains('hidden')));
for (const [k, title, opts] of SEG) {
  const r = el('div', 'rw'); r.dataset.k = k; r.append(el('b', null, title));
  if (opts) {
    const g = el('div', 'sg'); g.setAttribute('role', 'group'); g.setAttribute('aria-label', title);
    for (const [v, name] of opts) { const b = el('button', null, name); b.type = 'button'; b._v = v; b.addEventListener('click', () => set(k, v)); g.append(b); }
    r.append(g);
  } else {   // 공 속도: − ×1.0 + (0.1씩)
    const s = el('div', 'spd'), dn = el('button', null, '−'), up = el('button', null, '+'), out = el('output');
    dn.type = up.type = 'button'; dn.setAttribute('aria-label', '공 속도 느리게'); up.setAttribute('aria-label', '공 속도 빠르게');
    const step = d => { if (cfg && typeof cfg.spd === 'number') { const v = Math.round((cfg.spd + d) * 10) / 10; if (v >= CFG_SPD[0] && v <= CFG_SPD[1]) set('spd', v); } };
    dn.addEventListener('click', () => step(-0.1)); up.addEventListener('click', () => step(0.1));
    s.append(dn, out, up); r.append(s);
  }
  row[k] = r; (MAIN.includes(k) ? rows : moreBox).append(r);
}
rows.append(moreBtn, moreBox);
// 점수 초기화: 한 번 더 물어봄 (다시하기 / 취소)
const rst = el('div', 'rw rst'); rst.dataset.k = 'reset';
const rstBtn = el('button', null, '점수 초기화'); rstBtn.type = 'button';
const cf = el('div', 'cf hidden'); cf.setAttribute('role', 'alertdialog'); cf.setAttribute('aria-label', '점수 초기화');
const cfGo = el('button', 'go', '다시하기'), cfNo = el('button', 'ghost', '취소'); cfGo.type = cfNo.type = 'button';
{ const bt = el('div', 'bt'); bt.append(cfGo, cfNo); cf.append(el('p', null, '점수를 처음부터 다시 할까요?'), bt); }
rst.append(rstBtn, cf); row.reset = rst; moreBox.append(rst);
const confirmOn = on => { cf.classList.toggle('hidden', !on); rstBtn.classList.toggle('hidden', on); if (on) cfNo.focus({ preventScroll: true }); };
rstBtn.addEventListener('click', () => { if (cfg && cfg.keys.includes('reset')) confirmOn(true); });
cfNo.addEventListener('click', () => confirmOn(false));
cfGo.addEventListener('click', () => { confirmOn(false); set('reset', true); if (cfg && cfg.keys.includes('reset')) sayNote('0 : 0부터 다시 해요'); });
// 개발자 모드 (12-13 사용자: 플레이하면서 피드백할 버튼): 이 라켓에만 저장. 켜면 음성 피드백 버튼이 라켓 화면 아래에 나오고 (phone.html PBDev)
//   짧은 경기 (끔, 1점, 3점) 줄이 나옴. 짧은 경기를 켜면 스토리, 연습, 대전 모두 한 게임 3점이면 끝남 (phone.html PBDevShort → 경기장 {t:'dev'})
const devRow = el('div', 'rw'), shortRow = el('div', 'rw');
const onOff = (r, title, get, set, opts = [[false, '끔'], [true, '켬']]) => {
  r.append(el('b', null, title)); const g = el('div', 'sg'); g.setAttribute('role', 'group'); g.setAttribute('aria-label', title);
  for (const [v, name] of opts) { const b = el('button', null, name); b.type = 'button'; b._v = v; b.addEventListener('click', () => set(v)); g.append(b); }
  r.append(g); r._get = get;
};
onOff(devRow, '개발자 모드', () => !!(window.PBDev && window.PBDev()), v => { if (window.PBDev) window.PBDev(v); drawDev(); if (v) sayNote('아래에 음성 피드백 버튼이 나와요'); });
onOff(shortRow, '짧은 경기', () => (window.PBDevShort ? window.PBDevShort() : 0), v => { if (window.PBDevShort) window.PBDevShort(v); drawDev(); sayNote(v ? `한 게임 ${v}점이면 끝나요` : '원래 규칙으로 해요'); }, [[0, '끔'], [1, '1점'], [3, '3점']]);
moreBox.append(devRow, shortRow);
function drawDev() {
  for (const r of [devRow, shortRow]) { const on = r._get(); for (const b of r.querySelectorAll('button')) { b.classList.toggle('on', b._v === on); b.setAttribute('aria-pressed', b._v === on); } }
  shortRow.classList.toggle('hidden', !devRow._get());
}
drawDev();

function draw() {
  const on = !!(cfg && cfg.on && cfg.keys.length);
  document.body.classList.toggle('rset', on);
  if (!on) { confirmOn(false); return; }
  for (const k in row) row[k].classList.toggle('hidden', !cfg.keys.includes(k));
  if (!cfg.keys.includes('reset')) confirmOn(false);
  for (const [k, , opts] of SEG) {
    if (!opts || !cfg.keys.includes(k)) continue;
    for (const b of row[k].querySelectorAll('.sg button')) {
      const sel = b._v === cfg[k];
      b.classList.toggle('on', sel); b.setAttribute('aria-pressed', sel);
      if (k === 'cam') b.classList.toggle('hidden', !cfg.camOpts.includes(b._v));
    }
  }
  if (cfg.keys.includes('spd')) {
    const [dn, out, up] = row.spd.querySelector('.spd').children, v = cfg.spd;
    out.replaceChildren(document.createTextNode('×' + v.toFixed(1)), el('small', null, v === 1 ? '실제 프로' : v < 1 ? '실제보다 느리게' : '실제보다 빠르게'));
    dn.disabled = v <= CFG_SPD[0]; up.disabled = v >= CFG_SPD[1];
  }
}
function onCfg(m) { const c = cleanCfg(m); if (!c) return; cfg = c; draw(); }
window.PBRset = onCfg;
if (window.__pbCfg) onCfg(window.__pbCfg);   // 이 모듈이 뜨기 전에 온 값
// 연결이 끊기면 숨김 (다시 연결되면 경기장 화면이 다시 보내 줌), 타임이 끝나면 확인 창 닫음
setInterval(() => {
  if (cfg && !(window.PBPhoneOpen && window.PBPhoneOpen())) { cfg = null; window.__pbCfg = null; draw(); }
  if (!document.body.classList.contains('paused') && !cf.classList.contains('hidden')) confirmOn(false);
  if (!document.body.classList.contains('paused') && !moreBox.classList.contains('hidden')) moreOn(false);   // 다음 타임에는 다시 짧게
}, 500);
draw();

// 스토리 모드 상대 (경기장 {t:'opp'}): 위쪽 막대 아래 한 줄에 '스토리 | 상대 박만석 ... 1/10' (시안 2). 검사는 netmsg.js cleanOpp, 글은 textContent로만. js/phone.js가 PBOpp로 넘겨 줌
//   경기장 화면의 'vs 박만석 (1/10)'(netmsg.js oppText)은 그대로 두고, 라켓에서만 한글로 씀. 모양은 phone.html #oppTag
{
  const tag = document.createElement('div'); tag.id = 'oppTag'; tag.className = 'hidden'; tag.setAttribute('role', 'status');
  const em = document.createElement('em'), nm = document.createElement('b'), no = document.createElement('i');
  em.textContent = '스토리'; tag.append(em, nm, no);
  const top = document.getElementById('top');
  if (top) top.after(tag); else document.body.prepend(tag);
  window.PBOpp = d => {
    const o = cleanOpp(d), on = !!(o && o.on);
    tag.classList.toggle('hidden', !on);
    nm.textContent = on ? `상대 ${o.name}` : ''; no.textContent = on ? `${o.n}/${o.of}` : '';
    tag.setAttribute('aria-label', on ? `스토리 상대 ${o.name}, ${o.of}명 중 ${o.n}번째` : '');
  };
  if (window.__pbOpp) window.PBOpp(window.__pbOpp);
}

// 스토리 대사 (경기장 {t:'line'}): 지금 줄을 크게 + '스윙하면 다음' + 건너뛰기({t:'lineSkip'}). 검사는 netmsg.js cleanLine, 글은 textContent로만. js/phone.js가 PBLine으로 넘겨 줌
{
  const st = document.createElement('style');
  st.textContent = `#lineCard { position: fixed; left: 12px; right: 12px; bottom: calc(16px + env(safe-area-inset-bottom)); z-index: 30; padding: 14px 16px 14px; color: #fff; font-family: var(--kr, sans-serif); word-break: keep-all;
    background: repeating-linear-gradient(-60deg, transparent 0 7px, rgba(255,255,255,.025) 7px 9px), #0f1426; border-bottom: 3px solid var(--ic, #3fa6ff); box-shadow: 0 10px 40px rgba(0,0,0,.6); }
  #lineCard.hidden { display: none; }
  #lineCard .cl { display: block; margin-bottom: 8px; font: 900 12px var(--kr, sans-serif); color: var(--icl, #cfeeff); }
  #lineCard .who { display: inline-block; padding: 2px 10px; border: 1px solid var(--op, #c9e03a); color: var(--op, #c9e03a); font: 900 14px var(--kr, sans-serif); }
  #lineCard.me .who { border-color: var(--ic, #3fa6ff); color: var(--icl, #cfeeff); } #lineCard.nar .who { display: none; }
  #lineCard .cnt { float: right; font: italic 800 17px var(--num, sans-serif); color: rgba(255,255,255,.55); }
  #lineCard p { margin: 10px 0 12px; font: italic 900 22px/1.4 var(--kr, sans-serif); letter-spacing: -.03em; transform: skewX(-4deg); transform-origin: left; }
  #lineCard.nar p { font-weight: 700; color: rgba(255,255,255,.85); text-align: center; transform: none; }
  #lineCard .ft { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  #lineCard .ft span { font: 700 14px var(--kr, sans-serif); color: var(--dim, rgba(220,228,245,.7)); }
  #lineCard button { min-height: 44px; padding: 0 18px; border: 1px solid rgba(63,166,255,.6); background: transparent; color: #e2f4ff; font: 800 15px var(--kr, sans-serif); }
  #lineCard button:active { background: rgba(63,166,255,.2); }`;
  document.head.append(st);
  const card = document.createElement('div'); card.id = 'lineCard'; card.className = 'hidden'; card.setAttribute('role', 'status'); card.setAttribute('aria-live', 'polite');
  card.innerHTML = '<span class="cl">스토리</span><span class="who"></span><span class="cnt"></span><p></p><div class="ft"><span>휘두르면 다음</span><button type="button">건너뛰기</button></div>';
  document.body.append(card);
  card.querySelector('button').addEventListener('click', () => { send({ t: 'lineSkip' }); card.classList.add('hidden'); });
  window.PBLine = d => {
    const l = cleanLine(d);
    if (!l || !l.on) { card.classList.add('hidden'); return; }
    card.classList.remove('op', 'me', 'nar', 'hidden'); card.classList.add(l.who);
    card.querySelector('.who').textContent = l.name || (l.who === 'me' ? '나' : '');
    card.querySelector('.cnt').textContent = `${l.i}/${l.n}`;
    card.querySelector('p').textContent = l.text;
  };
  if (window.__pbLine) window.PBLine(window.__pbLine);
  setInterval(() => { if (!card.classList.contains('hidden') && !(window.PBPhoneOpen && window.PBPhoneOpen())) { card.classList.add('hidden'); window.__pbLine = null; } }, 700);   // 연결이 끊기면 닫음
}
