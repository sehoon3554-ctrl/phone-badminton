// 경기 결과 화면 (3판 2선승이 끝나면): 승자, 판별 점수, 내 기록, 다시 하기
// data: { winner: 'me'|'ai', names: {me, ai}, games: [[me, ai], ...], stats: { hits, misses, longest, maxSpeed, techs: {tech: n} }, techNames: {tech: '이름'} }
const CSS = `
#result { position: fixed; inset: 0; display: flex; z-index: 20; background: rgba(6,9,15,.55); opacity: 0; transition: opacity .35s; font-family: var(--bc-kr, system-ui, sans-serif); color: var(--bc-ink, #1c1c22); overflow-y: auto; padding: 12px 0; box-sizing: border-box; }
#result.on { opacity: 1; }
#result .card { margin: auto; width: min(520px, 92vw); background: #fff; border-radius: 4px; overflow: hidden; box-shadow: 0 20px 60px rgba(0,0,0,.5); transform: translateY(14px); transition: transform .45s cubic-bezier(.2,.8,.2,1); }
#result.on .card { transform: none; }
#result .hd { margin: 16px 18px 0; padding-left: 10px; border-left: 3px solid var(--bc-or, #e0702e); font: 600 13px var(--bc-kr); color: var(--bc-mut, #6d6d73); }
#result .win { display: flex; align-items: baseline; gap: 12px; padding: 18px 18px 12px; font: 700 30px var(--bc-kr); letter-spacing: -.02em; }
#result .win small { font: 700 20px var(--bc-num); color: var(--bc-mut, #6d6d73); }
#result .bug { margin: 0 18px 16px; border-radius: 4px; overflow: hidden; border: 1px solid var(--bc-ln, #e4e4e0); }
#result .bug .r { display: flex; align-items: stretch; height: 34px; background: var(--bc-lt); }
#result .bug .r + .r { border-top: 1px solid var(--bc-ln, #cfcfca); }
#result .bug .hr { height: 24px; background: #f3f3f0; font: 600 11px var(--bc-kr); color: var(--bc-mut); }
#result .bug .cc { width: 18px; height: 12px; align-self: center; margin: 0 9px 0 12px; border: 1px solid rgba(0,0,0,.25); box-sizing: border-box; }
#result .bug .hr .cc { visibility: hidden; }
#result .bug .nm { flex: 1; display: flex; align-items: center; font: 700 16px var(--bc-kr); }
#result .bug .g { width: 56px; display: grid; place-items: center; font: 700 19px var(--bc-num); font-variant-numeric: tabular-nums; color: var(--bc-mut); border-left: 1px solid var(--bc-ln); background: #fff; }
#result .bug .hr .g { background: none; font: 600 11px var(--bc-kr); }
#result .bug .g.w { background: var(--bc-or); color: #fff; }
#result .stats { display: grid; grid-template-columns: repeat(4, 1fr); margin: 0 18px; border-top: 1px solid var(--bc-ln); border-bottom: 1px solid var(--bc-ln); }
#result .st { padding: 12px 4px 10px; text-align: center; }
#result .st + .st { border-left: 1px solid var(--bc-ln); }
#result .st b { display: block; font: 700 24px var(--bc-num); font-variant-numeric: tabular-nums; }
#result .st span { font-size: 12px; font-weight: 600; color: var(--bc-mut); }
#result .tech { padding: 14px 18px 4px; }
#result .tr { display: flex; align-items: center; gap: 10px; font-size: 13px; font-weight: 600; margin-bottom: 7px; }
#result .tr .nm { width: 64px; }
#result .tr .bar { flex: 1; height: 8px; background: #eeeeea; border-radius: 2px; overflow: hidden; }
#result .tr .bar i { display: block; height: 100%; background: var(--bc-or); }
#result .tr .n { width: 24px; text-align: right; font: 700 14px var(--bc-num); font-variant-numeric: tabular-nums; }
#result .ft { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 18px 16px; }
#result .ft span { font-size: 12px; color: var(--bc-mut); }
#result button { font: 700 15px var(--bc-kr); color: #fff; background: var(--bc-or); border: 0; border-radius: 5px; min-height: 44px; padding: 0 22px; cursor: pointer; flex: none; }
#result button:hover { filter: brightness(1.06); }
#result button:focus-visible { outline: 2px solid var(--bc-or); outline-offset: 2px; }
@media (pointer: coarse) { #result .ft .key { display: none; } }
`;
let root = null;
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function showResult(data, onRestart) {
  if (!document.getElementById('resultCss')) { const st = document.createElement('style'); st.id = 'resultCss'; st.textContent = CSS; document.head.append(st); }
  hideResult();
  const { winner, names, games, stats, techNames } = data;
  const youWin = winner === 'me';
  const won = { me: games.filter(g => g[0] > g[1]).length, ai: games.filter(g => g[1] > g[0]).length };
  const COL = { me: '#3d6fd6', ai: '#c9e03a' };
  const hdr = `<div class="r hr"><span class="cc"></span><span class="nm"></span>${games.map((_, i) => `<span class="g">${i + 1}게임</span>`).join('')}</div>`;
  const row = (who, k) => `<div class="r"><span class="cc" style="background:${COL[who]}"></span><span class="nm">${esc(names[who])}</span>${games.map(g => `<span class="g${g[k] > g[1 - k] ? ' w' : ''}">${g[k]}</span>`).join('')}</div>`;
  const techs = Object.entries(stats.techs || {}).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const maxN = techs.length ? techs[0][1] : 1;
  root = document.createElement('div'); root.id = 'result';
  root.innerHTML = `<div class="card">
    <div class="hd">2026 폰민턴 오픈 단식 경기 결과</div>
    <div class="win">${youWin ? `${esc(names.me)} 승리` : `${esc(names.ai)} 승리`}<small>${won.me}–${won.ai}</small></div>
    <div class="bug">${hdr}${row('me', 0)}${row('ai', 1)}</div>
    <div class="stats">
      <div class="st"><b>${stats.hits}</b><span>맞힌 샷</span></div>
      <div class="st"><b>${stats.misses}</b><span>헛스윙</span></div>
      <div class="st"><b>${stats.longest}</b><span>최장 랠리</span></div>
      <div class="st"><b>${Math.round(stats.maxSpeed)}</b><span>최고 km/h</span></div>
    </div>
    ${techs.length ? `<div class="tech">${techs.map(([k, n]) => `<div class="tr"><span class="nm">${esc(techNames[k] || k)}</span><span class="bar"><i style="width:${Math.round(n / maxN * 100)}%"></i></span><span class="n">${n}</span></div>`).join('')}</div>` : ''}
    <div class="ft"><span><span class="key">Enter를 누르거나 </span>폰으로 스윙하면 다시 시작해요</span><button type="button">다시 하기</button></div>
  </div>`;
  document.body.append(root);
  root.querySelector('button').addEventListener('click', () => onRestart());
  requestAnimationFrame(() => requestAnimationFrame(() => root && root.classList.add('on')));
}
export function hideResult() { if (root) { root.remove(); root = null; } }
export const resultShown = () => !!root;
