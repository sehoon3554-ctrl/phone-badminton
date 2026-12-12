// 코트 화면이 경기 중에 꺼지지 않게 (12-12 사용자: 모니터 화면이 자꾸 꺼짐)
// Screen Wake Lock: 탭이 보일 때만 유지되므로 다시 보이면 새로 요청. 처음 클릭/키 입력 때도 한 번 더 요청(일부 브라우저는 사용자 입력 뒤에만 허용)
(() => {
  if (!('wakeLock' in navigator)) return;
  let lock = null, busy = false;
  async function keep() {
    if (busy || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
    busy = true;
    try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch (e) {}
    busy = false;
  }
  document.addEventListener('visibilitychange', keep);
  for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, keep, { passive: true });
  setInterval(keep, 30000);   // 절전, 다른 창 전환 등으로 풀렸을 때 되살림
  keep();
})();
