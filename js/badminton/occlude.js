// 공이 화면 위 카드에 가리지 않게 (12-19 사용자: 튜토리얼 '클리어' 카드가 높이 뜬 셔틀과 타이밍 고리를 덮었음)
//   매 프레임 셔틀(+ 타이밍 고리) 자리를 화면 좌표로 옮겨, 그 자리에 겹친 카드만 흐리게(filter: opacity). 셔틀이 벗어나면 잠깐 뒤 되돌림
//   카드 자리(getBoundingClientRect)는 0.2초마다, 화면 크기가 바뀔 때 다시 잼. 셔틀이 없으면(점수 난 뒤, 메뉴) 아무것도 흐리게 하지 않음
//   카드의 opacity·transition은 건드리지 않음 (토스트처럼 opacity로 나타났다 사라지는 것과 섞이지 않게 filter만 씀)
const CSS = `
.pbThru { filter: opacity(.15) !important; }
#tut .cd, #drill .cd, #story .box, #story .pf, #serveHint, #netMsg, #netChip, #score, #hud { transition: filter .15s; }
:is(#toast, #toastR) { transition: opacity .25s, transform .3s ease-in, translate .25s ease, filter .15s; }
#chatLog { transition: opacity .8s, filter .15s; }
#chatLog.dim { transition: opacity 1.2s, filter .15s; }
@media (prefers-reduced-motion: reduce) { .pbThru { transition: none !important; } }
`;
// 경기 중 화면 위에 뜨는 카드들 (전체를 덮는 창(메뉴, 연결, 결과)은 경기가 멈춘 때라 뺌)
export const OCC_SEL = ['#tut .cd', '#drill .cd', '#story .box', '#story .pf', '#toast', '#toastR', '#chatLog', '#score', '#serveHint', '#netMsg', '#netChip', '#hud'];
const RECT_MS = 200, HOLD_MS = 280, PAD = 10, MIN_R = 16;

// o: { THREE, camera, shuttle() {x,y,z}|null (보이는 셔틀, 날고 있거나 서브 직전), ringR() 고리 반지름(m, 없으면 0), sel?: [] }
export function makeOcclude(o) {
  if (!document.getElementById('occCss')) { const st = document.createElement('style'); st.id = 'occCss'; st.textContent = CSS; document.head.append(st); }
  const sel = o.sel || OCC_SEL;
  const V = new o.THREE.Vector3(), R = new o.THREE.Vector3();
  let rects = [], rectAt = -1e9;   // [{ el, l, t, r, b }]
  const off = new Map();           // 흐리게 한 카드 → 마지막으로 겹친 시각
  const S = { x: 0, y: 0, r: 0, on: false };
  addEventListener('resize', () => { rectAt = -1e9; });

  function measure(now) {
    rectAt = now; rects = [];
    for (const q of sel) for (const el of document.querySelectorAll(q)) {
      const b = el.getBoundingClientRect();
      if (b.width < 2 || b.height < 2) continue;   // 숨김(display: none)
      rects.push({ el, l: b.left, t: b.top, r: b.right, b: b.bottom });
    }
  }
  // 셔틀 중심과 화면에서의 반지름(px): 고리가 있으면 고리 크기까지
  function project() {
    const p = o.shuttle();
    if (!p) { S.on = false; return S; }
    const cam = o.camera;
    V.set(p.x, p.y, p.z).applyMatrix4(cam.matrixWorldInverse);
    if (-V.z < 0.05) { S.on = false; return S; }   // 카메라 뒤
    const rw = Math.max(0.12, (o.ringR && o.ringR()) || 0);
    R.copy(V); R.x += rw; R.applyMatrix4(cam.projectionMatrix);
    V.applyMatrix4(cam.projectionMatrix);
    const W = innerWidth, H = innerHeight;
    S.x = (V.x + 1) / 2 * W; S.y = (1 - V.y) / 2 * H;
    S.r = Math.max(MIN_R, Math.abs(R.x - V.x) / 2 * W);
    S.on = S.x > -S.r && S.x < W + S.r && S.y > -S.r && S.y < H + S.r;
    return S;
  }
  function tick() {
    requestAnimationFrame(tick);
    const now = performance.now();
    if (now - rectAt > RECT_MS) measure(now);
    const s = project(), m = s.r + PAD;
    if (s.on) for (const c of rects) {
      // 원과 사각형이 겹치는지 (가장 가까운 점까지 거리)
      const dx = s.x - Math.max(c.l, Math.min(s.x, c.r)), dy = s.y - Math.max(c.t, Math.min(s.y, c.b));
      if (dx * dx + dy * dy <= m * m) { if (!off.has(c.el)) c.el.classList.add('pbThru'); off.set(c.el, now); }
    }
    for (const [el, t] of off) if (now - t > HOLD_MS || !el.isConnected) { el.classList.remove('pbThru'); off.delete(el); }
  }
  requestAnimationFrame(tick);
  return { get faded() { return [...off.keys()]; }, state: S, remeasure: () => { rectAt = -1e9; } };
}
