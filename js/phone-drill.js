// 라켓 시험 (12-16 dr): 경기장 화면이 보낸 {t:'drill'} 카드를 라켓 화면에도 (공마다 할 일 + 방금 스윙이 맞았는지)
//   받은 값은 netmsg.js의 cleanDrill로 검사하고, 글은 정해진 말(drillText)로만 만들어 textContent로 씀. js/phone.js가 PBDrill.onMsg로 넘겨 줌
(() => {
  'use strict';
  let NM = null;
  const wait = [];
  import(new URL('js/badminton/netmsg.js?v=20261216dr', location.href).href).then(m => { NM = m; wait.splice(0).forEach(on); }).catch(() => {});
  const st = document.createElement('style');
  st.textContent = `
  #drillCard { position: relative; align-self: stretch; padding: 10px 18px 12px 16px; background: var(--panel, #121a2e); border-left: 5px solid var(--me, #3d6fd6); }
  #drillCard .k { display: flex; align-items: center; gap: 8px; font: 800 12px var(--kr, sans-serif); color: var(--dim, #ccd); }
  #drillCard .k b { padding: 1px 10px; background: #fff; color: #0a0e18; }
  #drillCard .k .n { margin-left: auto; font: italic 800 16px var(--num, sans-serif); color: #fff; }
  #drillCard .h { margin-top: 4px; font: italic 900 28px/1.1 var(--kr, sans-serif); letter-spacing: -.04em; color: #fff; }
  #drillCard .h i { display: inline-block; width: 14px; height: 14px; margin-right: 8px; border-radius: 50%; vertical-align: 2px; }
  #drillCard .h i.g { background: #7dff9a; } #drillCard .h i.o { background: #ff8a2a; }
  #drillCard .l { margin-top: 4px; font: 800 17px/1.35 var(--kr, sans-serif); color: #f3f5fa; }
  #drillCard .l small { font-weight: 700; color: var(--dim, #ccd); }
  #drillCard .f { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
  #drillCard .f:empty { display: none; }
  #drillCard .f span { padding: 3px 10px; font: 800 14px var(--kr, sans-serif); background: rgba(255,255,255,.08); }
  #drillCard .f span.y { box-shadow: inset 3px 0 0 #2ad07c; } #drillCard .f span.y em { color: #2ad07c; }
  #drillCard .f span.x { box-shadow: inset 3px 0 0 #ff4d2e; } #drillCard .f span.x em { color: #ff6b4f; }
  #drillCard .f em { font-style: normal; font-weight: 900; margin-left: 4px; }
  @media (max-height: 520px) { #drillCard .h { font-size: 22px; } #drillCard .l { font-size: 15px; } }`;
  document.head.append(st);
  let card = null, fbT = 0;
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  function box() {
    if (card) return card;
    const sw = document.getElementById('swing');
    if (!sw) return null;
    card = mk('div'); card.id = 'drillCard'; card.setAttribute('role', 'status'); card.setAttribute('aria-live', 'polite');
    sw.prepend(card);
    return card;
  }
  function on(d) {
    const m = NM.cleanDrill(d);
    if (!m) return;
    if (m.k === 'off') { if (card) { card.remove(); card = null; } return; }
    const c = box(); if (!c) return;
    const kick = (n) => { const k = mk('div', 'k'); k.append(mk('b', null, '라켓 시험')); if (n) k.append(mk('span', 'n', n)); return k; };
    if (m.k === 'intro' || m.k === 'end') {
      const h = mk('div', 'h', m.k === 'intro' ? '준비되면 휘둘러요' : '시험 끝!');
      const l = mk('div', 'l', m.k === 'intro' ? '공마다 경기장 화면과 여기에 할 일이 떠요' : '결과는 경기장 화면에서 봐요');
      c.replaceChildren(kick(''), h, l, mk('div', 'f'));
      return;
    }
    if (m.k === 'card') {
      const t = NM.drillText(m), h = mk('div', 'h'), dot = mk('i', m.ou === 'over' ? 'g' : 'o');
      h.append(dot, document.createTextNode(t.head));
      const l = mk('div', 'l'); l.append(`${t.how} `, mk('small', null, t.tech), document.createElement('br'), `${t.dir} `, mk('small', null, `${t.when} 치기`));
      c.replaceChildren(kick(`${m.n} / ${m.N}`), h, l, mk('div', 'f'));
      return;
    }
    // fb: 방금 스윙
    const f = c.querySelector('.f'); if (!f) return;
    const ch = (ok, txt) => { const s = mk('span', ok ? 'y' : 'x', txt); s.append(mk('em', null, ok ? '✓' : '✗')); return s; };
    const o = m.ok, kids = [ch(o.hit, m.r === 'hit' ? '맞힘' : m.r === 'early' ? '빨랐어요' : m.r === 'late' ? '늦었어요' : '놓침')];
    if (o.ou !== null) kids.push(ch(o.ou, '오버/언더'));
    if (o.side !== null) kids.push(ch(o.side, '포핸드/백핸드'));
    if (o.dir !== null) kids.push(ch(o.dir, '방향'));
    if (o.pw !== null) kids.push(ch(o.pw, '세기'));
    f.replaceChildren(...kids);
    clearTimeout(fbT); fbT = setTimeout(() => { if (f.isConnected) f.replaceChildren(); }, 1600);
  }
  window.PBDrill = { onMsg(d) { if (!d || d.t !== 'drill') return; if (NM) on(d); else if (wait.length < 8) wait.push(d); } };
})();
