// 경기 결과 화면 (3판 2선승이 끝나면): 승자, 판별 점수, 내 기록, 다시 하기
// data: { winner: 'me'|'ai', names: {me, ai}, games: [[me, ai], ...], stats: { hits, misses, longest, maxSpeed, techs: {tech: n} }, techNames: {tech: '이름'} }
const CSS = `
#result { position: fixed; inset: 0; display: grid; place-items: center; z-index: 20; background: rgba(6,9,15,.55); backdrop-filter: blur(3px); -webkit-backdrop-filter: blur(3px);
  opacity: 0; transition: opacity .35s; font-family: system-ui, sans-serif; color: #fff; }
#result.on { opacity: 1; }
#result .card { width: min(560px, 92vw); background: rgba(10,14,22,.94); border-radius: 6px; overflow: hidden; box-shadow: 0 20px 60px rgba(0,0,0,.5);
  transform: translateY(14px); transition: transform .45s cubic-bezier(.2,.8,.2,1); }
#result.on .card { transform: none; }
#result .hd { padding: 9px 18px; font-size: 11px; font-weight: 800; letter-spacing: .14em; background: linear-gradient(90deg, #17327d, #2852c4); }
#result .win { padding: 22px 18px 16px; border-left: 5px solid var(--acc); font-size: 34px; font-weight: 900; letter-spacing: .06em; }
#result .win small { display: block; margin-top: 6px; font-size: 13px; font-weight: 700; letter-spacing: .1em; color: rgba(255,255,255,.6); }
#result table { width: calc(100% - 36px); margin: 4px 18px 16px; border-collapse: collapse; font-variant-numeric: tabular-nums; }
#result th { font-size: 10px; font-weight: 800; letter-spacing: .12em; color: rgba(255,255,255,.5); text-align: center; padding: 6px 0; }
#result th:first-child, #result td:first-child { text-align: left; }
#result td { padding: 8px 0; font-size: 18px; font-weight: 700; text-align: center; border-top: 1px solid rgba(255,255,255,.08); color: rgba(255,255,255,.55); }
#result td.w { color: #fff; }
#result td:first-child { color: #fff; font-size: 15px; }
#result .stats { display: grid; grid-template-columns: repeat(4, 1fr); border-top: 1px solid rgba(255,255,255,.08); }
#result .st { padding: 14px 6px 12px; text-align: center; }
#result .st + .st { border-left: 1px solid rgba(255,255,255,.08); }
#result .st b { display: block; font-size: 22px; font-variant-numeric: tabular-nums; }
#result .st span { font-size: 10px; font-weight: 800; letter-spacing: .12em; color: rgba(255,255,255,.5); }
#result .tech { padding: 12px 18px 4px; border-top: 1px solid rgba(255,255,255,.08); }
#result .tr { display: flex; align-items: center; gap: 10px; font-size: 12px; font-weight: 700; margin-bottom: 7px; }
#result .tr .nm { width: 64px; color: rgba(255,255,255,.75); }
#result .tr .bar { flex: 1; height: 6px; background: rgba(255,255,255,.08); border-radius: 3px; overflow: hidden; }
#result .tr .bar i { display: block; height: 100%; background: #7dd3ff; border-radius: 3px; }
#result .tr .n { width: 24px; text-align: right; font-variant-numeric: tabular-nums; color: rgba(255,255,255,.75); }
#result .ft { display: flex; justify-content: space-between; align-items: center; padding: 14px 18px; border-top: 1px solid rgba(255,255,255,.08); }
#result .ft span { font-size: 12px; color: rgba(255,255,255,.5); }
#result button { font: 800 14px system-ui, sans-serif; letter-spacing: .08em; color: #fff; background: #e85d04; border: 0; border-radius: 4px; padding: 10px 20px; cursor: pointer; }
#result button:hover { background: #ff6d12; }
`;
let root = null;
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function showResult(data, onRestart) {
  if (!document.getElementById('resultCss')) { const st = document.createElement('style'); st.id = 'resultCss'; st.textContent = CSS; document.head.append(st); }
  hideResult();
  const { winner, names, games, stats, techNames } = data;
  const youWin = winner === 'me';
  const won = { me: games.filter(g => g[0] > g[1]).length, ai: games.filter(g => g[1] > g[0]).length };
  const cols = games.map((_, i) => `<th>GAME ${i + 1}</th>`).join('');
  const row = (who, k) => `<tr><td>${esc(names[who])}</td>${games.map(g => `<td class="${g[k] > g[1 - k] ? 'w' : ''}">${g[k]}</td>`).join('')}</tr>`;
  const techs = Object.entries(stats.techs || {}).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const maxN = techs.length ? techs[0][1] : 1;
  root = document.createElement('div'); root.id = 'result';
  root.innerHTML = `<div class="card" style="--acc:${youWin ? '#7dd3ff' : '#ff6b6b'}">
    <div class="hd">PHONE BADMINTON OPEN · 단식 · FINAL</div>
    <div class="win">${youWin ? 'YOU WIN' : `${esc(names.ai)} WINS`}<small>${won.me} – ${won.ai}</small></div>
    <table><tr><th></th>${cols}</tr>${row('me', 0)}${row('ai', 1)}</table>
    <div class="stats">
      <div class="st"><b>${stats.hits}</b><span>맞힌 샷</span></div>
      <div class="st"><b>${stats.misses}</b><span>헛스윙</span></div>
      <div class="st"><b>${stats.longest}</b><span>최장 랠리</span></div>
      <div class="st"><b>${Math.round(stats.maxSpeed)}</b><span>최고 km/h</span></div>
    </div>
    ${techs.length ? `<div class="tech">${techs.map(([k, n]) => `<div class="tr"><span class="nm">${esc(techNames[k] || k)}</span><span class="bar"><i style="width:${Math.round(n / maxN * 100)}%"></i></span><span class="n">${n}</span></div>`).join('')}</div>` : ''}
    <div class="ft"><span>Enter 또는 폰으로 스윙하면 다시 시작</span><button type="button">다시 하기</button></div>
  </div>`;
  document.body.append(root);
  root.querySelector('button').addEventListener('click', () => onRestart());
  requestAnimationFrame(() => requestAnimationFrame(() => root && root.classList.add('on')));
}
export function hideResult() { if (root) { root.remove(); root = null; } }
export const resultShown = () => !!root;
