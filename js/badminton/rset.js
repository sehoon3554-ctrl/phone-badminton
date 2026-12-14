// 라켓 설정 (12-16 사용자: 라켓 타임 화면에서 소리, 난이도, 카메라 등을 바꿈). 경기장 화면 쪽
//   - 라켓이 연결되면, 어느 쪽에서든 값이 바뀌면, 대전 모드가 바뀌면 {t:'cfg'}를 그 라켓에 보냄 (값이 바뀐 것은 0.25초마다 비교해서 알아냄)
//   - 라켓이 보낸 {t:'cfgSet', k, v}는 netmsg.js에서 검사하고, 이 라켓·이 모드에서 바꿀 수 있는 키인지 한 번 더 본 뒤 메뉴 버튼과 같은 함수로 적용
//   - 1인: 내 라켓만. 한 화면 2인: 두 라켓 모두. 온라인: 각 노트북의 내 라켓이 그 노트북 화면만 (난이도, 공 속도, 점수 초기화는 없음)
import { cleanCfgSet, makeLimiter } from './netmsg.js?v=20261214t34';

// o: { sides() 이 노트북에서 설정을 바꿀 수 있는 라켓 자리 목록, keys(side) 그 라켓이 바꿀 수 있는 키, state() 지금 값,
//      apply(k, v, side) 적용, conn(side) 지금 연결 객체(열려 있을 때만), send(m, side) }
export function makeRset(o) {
  const sent = { me: { c: null, k: '' }, ai: { c: null, k: '' } };
  const lim = { me: makeLimiter(0, 10, 2000), ai: makeLimiter(0, 10, 2000) };   // 2초에 10개까지 (사이 간격은 안 봄: 망이 늦으면 두 번 누른 것이 한꺼번에 오기도 함)
  function msgFor(side) {
    if (!o.sides().includes(side)) return { t: 'cfg', on: false };
    return Object.assign({ t: 'cfg', on: true, keys: o.keys(side) }, o.state(side));
  }
  // force: 같은 값이어도 다시 보냄 (거절된 cfgSet 뒤: 라켓 화면을 경기장 값으로 되돌림)
  function sync(force = false) {
    for (const side of ['me', 'ai']) {
      const c = o.conn(side), s = sent[side];
      if (!c) { s.c = null; s.k = ''; continue; }
      const m = msgFor(side), k = JSON.stringify(m);
      if (!force && s.c === c && s.k === k) continue;
      s.c = c; s.k = k; o.send(m, side);
    }
  }
  function fromPhone(m, side) {
    if (!lim[side].ok()) { sent[side].k = ''; return false; }   // 너무 잦음: 버리고 다음 비교 때 지금 값을 다시 보냄
    const c = cleanCfgSet(m);
    const okKey = c && o.sides().includes(side) && o.keys(side).includes(c.k);
    if (okKey) o.apply(c.k, c.v, side);
    sync(true);
    return !!okKey;
  }
  setInterval(() => sync(false), 250);
  return { sync, fromPhone, msgFor };
}
