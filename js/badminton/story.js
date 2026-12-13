// 스토리 모드 대사 장면 (js/badminton/story-lines.js): 경기장 화면 아래쪽 대사 상자 + 라켓 화면에 같은 대사
//   넘기기: 라켓 한 번 휘두르기(gate) 또는 화면 누르기. 글이 아직 찍히는 중이면 먼저 끝까지 보여 줌. 넘긴 뒤 0.35초는 스윙을 무시(두 번 넘어가지 않게)
//   '건너뛰기' 버튼(경기장, 라켓 {t:'lineSkip'})은 장면 전체를 넘김. 대사 스윙은 랠리도 GAME START 준비 스윙도 아님 (game3d.js onSwing 맨 앞에서 gate)
//   대사는 모두 textContent로 씀. 라켓에 보내는 모양은 netmsg.js cleanLine
const CSS = `
#story { position: fixed; inset: 0; z-index: 5; display: flex; flex-direction: column; justify-content: flex-end; cursor: pointer; font-family: var(--bc-kr); color: var(--ink);
  background: linear-gradient(0deg, rgba(3,5,10,.92) 0, rgba(3,5,10,.55) 34%, rgba(3,5,10,.05) 62%); }
#story.hidden { display: none; }
#story .wrap { position: relative; box-sizing: border-box; width: min(1180px, 100%); margin: 0 auto; padding: 0 clamp(16px, 3vw, 40px) clamp(18px, 4vh, 40px); display: flex; align-items: flex-end; gap: clamp(14px, 2vw, 26px); }
#story .pf { position: relative; flex: none; width: clamp(130px, 15vw, 210px); aspect-ratio: 4 / 5; overflow: hidden; background: linear-gradient(180deg, #24304f, #121828); box-shadow: inset 0 -6px 0 var(--op); clip-path: polygon(0 0, 100% 0, 100% calc(100% - 20px), calc(100% - 20px) 100%, 0 100%); animation: eaIn .3s cubic-bezier(.2,.8,.2,1); }
#story .pf svg { position: absolute; left: 12%; bottom: 0; width: 76%; fill: rgba(255,255,255,.16); }
#story .pf b { position: absolute; left: 0; right: 0; top: 34%; text-align: center; font: 900 clamp(40px, 5vw, 70px)/1 var(--bc-kr); color: rgba(255,255,255,.85); }
#story .pf img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: center 20%; }
#story .pf img.sil { opacity: .35; object-fit: contain; object-position: center bottom; }
#story .pf.rev img { animation: stRev .7s ease-out both; }
@keyframes stRev { 0% { opacity: 0; filter: brightness(3) saturate(0); transform: scaleX(-1); } 45% { transform: scaleX(.2); } 100% { opacity: 1; filter: none; transform: none; } }
#story.nar .pf, #story.me .pf.op:not(.on), #story .pf.op.none { visibility: hidden; }
#story .pf.mine { box-shadow: inset 0 -6px 0 var(--me); clip-path: polygon(0 0, 100% 0, 100% 100%, 20px 100%, 0 calc(100% - 20px)); }
#story .pf.mine img { transform: scaleX(-1); }
#story .pf.mine.none { display: none; }
#story.me .pf.op.on, #story.op .pf.mine { filter: brightness(.38) saturate(.6); }
#story.me .pf.mine, #story.op .pf.op { filter: none; }
#story .box { position: relative; flex: 1; min-width: 0; min-height: clamp(130px, 19vh, 170px); box-sizing: border-box; padding: 34px clamp(20px, 2.6vw, 36px) 40px; background: linear-gradient(100deg, rgba(8,11,20,.96), rgba(14,22,46,.95)); box-shadow: inset 6px 0 0 var(--op); clip-path: polygon(0 0, 100% 0, 100% calc(100% - 22px), calc(100% - 22px) 100%, 0 100%); }
#story.me .box { box-shadow: inset 6px 0 0 var(--me); }
#story.nar .box { box-shadow: none; background: rgba(8,11,20,.82); text-align: center; }
#story .nm { position: absolute; left: 0; top: 0; padding: 4px 22px 4px 16px; background: var(--op); color: #0f1b33; font: 900 15px var(--bc-kr); letter-spacing: -.02em; clip-path: polygon(0 0, 100% 0, calc(100% - 10px) 100%, 0 100%); }
#story .nm small { margin-left: 8px; font: 700 12px var(--bc-kr); opacity: .7; }
#story.me .nm { background: var(--me); color: #fff; }
#story.nar .nm { display: none; }
#story .tx { margin: 0; font: 800 clamp(20px, 2.1vw, 28px)/1.45 var(--bc-kr); letter-spacing: -.03em; color: #fff; word-break: keep-all; }
#story.nar .tx { font-style: italic; font-weight: 700; color: rgba(236,240,250,.92); }
#story .nx { position: absolute; right: 34px; bottom: 12px; display: flex; align-items: center; gap: 8px; font: 800 13px var(--bc-kr); color: var(--dim); }
#story .nx i { width: 0; height: 0; border-left: 9px solid var(--op); border-top: 6px solid transparent; border-bottom: 6px solid transparent; animation: stNx 1s ease-in-out infinite; }
#story.typing .nx { visibility: hidden; }
#story .cnt { position: absolute; right: 34px; top: 10px; font: italic 800 14px var(--bc-num); color: var(--dim); letter-spacing: .04em; }
#story .sk { position: absolute; right: clamp(16px, 3vw, 40px); top: clamp(70px, 11vh, 110px); z-index: 2; height: 40px; padding: 0 22px; border: 0; background: rgba(8,11,20,.85); color: #fff; font: 800 14px var(--bc-kr); cursor: pointer; clip-path: polygon(10px 0, 100% 0, calc(100% - 10px) 100%, 0 100%); }
#story .sk:hover { background: rgba(40,50,80,.95); }
#story .sk:focus-visible { outline: 3px solid var(--me-hi); outline-offset: -3px; clip-path: none; }
#story .wrap { pointer-events: none; }
@keyframes stNx { 50% { transform: translateX(4px); opacity: .5; } }
@media (max-width: 700px) { #story .pf { width: 96px; } #story .pf.mine { display: none; } }
@media (prefers-reduced-motion: reduce) { #story .pf { animation: none; } #story .nx i { animation: none; } }
`;
const SIL = '<svg viewBox="0 0 60 80" aria-hidden="true"><circle cx="30" cy="27" r="13"/><path d="M6 80c0-17 10-30 24-30s24 13 24 30z"/></svg>';
const CPS = 55, GUARD = 0.35;   // 글자 찍는 속도(초당), 넘긴 뒤 스윙 무시(초)

// G: { send(msg) 라켓으로, now() 초, meImg() 내 그림 주소 또는 null }
export function makeStory(G) {
  if (!document.getElementById('storyCss')) { const st = document.createElement('style'); st.id = 'storyCss'; st.textContent = CSS; document.head.append(st); }
  const el = document.createElement('div'); el.id = 'story'; el.className = 'hidden'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', '이야기');
  el.innerHTML = `<button type="button" class="sk">건너뛰기</button><div class="wrap"><span class="pf op">${SIL}<b></b><img alt=""></span>
    <div class="box"><span class="nm"></span><span class="cnt"></span><p class="tx" aria-live="polite"></p><span class="nx">라켓을 휘두르면 다음<i></i></span></div><span class="pf mine none"><img alt=""></span></div>`;
  document.body.append(el);
  const $ = s => el.querySelector(s), img = $('.pf.op img'), mine = $('.pf.mine'), mineImg = mine.querySelector('img');
  mineImg.addEventListener('error', () => mine.classList.add('none'));
  img.addEventListener('error', () => { img.style.display = 'none'; });
  img.addEventListener('load', () => { img.style.display = ''; });
  let S = null;   // { lines, i, op: {name, n, img, sub}, me, done, shown, full, at }
  let raf = 0;
  const lineText = l => String(l.t).replace(/\{me\}/g, S.me);
  function show() {
    const l = S.lines[S.i], who = l.who === 'op' || l.who === 'me' ? l.who : 'nar';
    // 처음 만나는 상대 (12-13 사용자): 실루엣으로 말하다가 이름을 밝히는 줄(rev, 없으면 두 번째 상대 줄)에서 얼굴이 드러남
    if (S.hid && who === 'op' && (l.rev || (!S.lines.some(x => x.rev) && S.opSeen >= 1))) { S.hid = false; img.classList.remove('sil'); img.src = S.op.img; el.querySelector('.pf.op').classList.add('rev'); }
    if (who === 'op') S.opSeen++;
    S.full = lineText(l); S.shown = 0; S.at = G.now(); S.t0 = performance.now();
    el.classList.remove('op', 'me', 'nar'); el.classList.add(who, 'typing');
    const opName = S.hid ? '???' : S.op.name;
    const nm = $('.nm'); nm.textContent = who === 'op' ? opName : who === 'me' ? S.me : '';
    if (who === 'op' && S.op.sub && !S.hid) { const sm = document.createElement('small'); sm.textContent = S.op.sub; nm.append(sm); }
    $('.cnt').textContent = `${S.i + 1} / ${S.lines.length}`;
    $('.tx').textContent = '';
    G.send({ t: 'line', on: true, who, name: who === 'op' ? opName : who === 'me' ? S.me : '', text: S.full, i: S.i + 1, n: S.lines.length });
    cancelAnimationFrame(raf); raf = requestAnimationFrame(type);
  }
  function type() {
    if (!S) return;
    const n = Math.min(S.full.length, Math.floor((performance.now() - S.t0) / 1000 * CPS) + 1);
    if (n !== S.shown) { S.shown = n; $('.tx').textContent = S.full.slice(0, n); }
    if (n < S.full.length) raf = requestAnimationFrame(type); else el.classList.remove('typing');
  }
  function next() {   // 넘기기: 찍는 중이면 끝까지, 아니면 다음 줄
    if (!S) return;
    S.at = G.now();
    if (S.shown < S.full.length) { cancelAnimationFrame(raf); S.shown = S.full.length; $('.tx').textContent = S.full; el.classList.remove('typing'); return; }
    if (++S.i >= S.lines.length) end(); else show();
  }
  function end() {
    if (!S) return;
    const f = S.done; S = null; cancelAnimationFrame(raf);
    el.classList.add('hidden'); G.send({ t: 'line', on: false });
    if (f) f();
  }
  el.addEventListener('click', e => { if (e.target.closest('.sk')) { end(); return; } next(); });
  return {
    el,
    on: () => !!S,
    // lines: [{who, t, rev}], op: { name, n(초상 번호), img, sub, sil(있으면 처음엔 실루엣) }, me: 내 이름
    play(lines, op, me, done) {
      if (!lines || !lines.length) { if (done) done(); return; }
      S = { lines, i: 0, op: op || { name: '' }, me: me || '나', done, shown: 0, full: '', at: 0, hid: !!(op && op.sil), opSeen: 0 };
      $('.pf.op').classList.remove('rev');
      const pf = $('.pf'); pf.querySelector('b').textContent = (S.op.name || '?')[0];
      const mi = G.meImg && G.meImg();
      mine.classList.toggle('none', !mi); if (mi && mineImg.getAttribute('src') !== mi) mineImg.src = mi;
      $('.pf.op').classList.toggle('none', !S.op.name); $('.pf.op').classList.toggle('on', !!S.op.name);
      const src = S.hid ? S.op.sil : S.op.img; img.classList.toggle('sil', S.hid);
      if (src) { img.style.display = ''; if (img.getAttribute('src') !== src) img.src = src; } else img.style.display = 'none';
      el.classList.remove('hidden'); show();
      setTimeout(() => { const b = $('.sk'); if (S && b) b.focus({ preventScroll: true }); });
    },
    // 라켓 스윙: 대사 중이면 넘기고 true (스윙은 여기서 끝). 넘긴 직후 0.35초는 무시
    gate() { if (!S) return false; if (G.now() - S.at >= GUARD) next(); return true; },
    skip: end,
    cancel() { if (S) { S.done = null; end(); } },   // 닫기만 (이어서 할 일 없음)
    resend() { if (S) G.send({ t: 'line', on: true, who: S.lines[S.i].who, name: S.lines[S.i].who === 'op' ? (S.hid ? '???' : S.op.name) : S.lines[S.i].who === 'me' ? S.me : '', text: S.full, i: S.i + 1, n: S.lines.length }); },
  };
}
