// AI 대전: 컴퓨터 선수가 가끔 이모지나 짧은 말로 반응 (12-15 사용자 "AI도 가끔 반응")
//   - 긴 랠리, 스매시로 득점, 좋은 샷에 실점, 게임·매치 포인트, 게임·경기 끝, 사람이 보낸 이모지에 답
//   - 가끔만: 반응 사이 최소 MIN_GAP_MS, 득점 반응은 MIN_PTS점 이상 지나야, 확률도 섞음. 랠리 중에는 띄우지 않고 점수 사이에만
//   - 말은 채팅 이모지와 빠른 말, 그리고 몇 가지 친절한 말만 (놀리는 말 없음)
const MIN_GAP_MS = 12000, MIN_PTS = 3, DELAY = [700, 1300], TTL_MS = 5000;
const E = { good: 0, bad: 1, smile: 2, sad: 3, angry: 4, wow: 5 };
const emo = i => ({ k: 'emo', v: i }), txt = v => ({ k: 'text', v });
const LINES = {
  long: [emo(E.wow), txt('긴 랠리였어요'), txt('나이스!')],
  aiSmash: [emo(E.smile), txt('좋았어!')],
  greatShot: [txt('나이스!'), emo(E.good), emo(E.wow)],
  aiHolds: [txt('집중!'), emo(E.smile)],
  meHolds: [txt('한 번 더!'), emo(E.wow)],
  deuce: [emo(E.wow), txt('집중!')],
  setWon: [emo(E.smile), txt('좋았어!')],
  setLost: [txt('아깝다'), txt('한 번 더!'), emo(E.sad)],
  matchWon: [txt('좋은 경기!'), emo(E.good)],
  matchLost: [txt('좋은 경기!'), txt('나이스!'), emo(E.good)],
  reply: { [E.good]: [emo(E.good), txt('나이스!')], [E.bad]: [txt('한 번 더!'), emo(E.smile)], [E.smile]: [emo(E.smile)], [E.sad]: [txt('한 번 더!'), emo(E.good)], [E.angry]: [emo(E.smile), txt('한 판 더?')], [E.wow]: [emo(E.smile), emo(E.wow)] },
};

// say(c): 머리 위 말풍선 + 채팅창. canShow(): 지금 띄워도 되는지 (랠리 중이 아님)
export function makeAiReact({ say, canShow, rnd = Math.random, now = () => performance.now() }) {
  let lastAt = -1e9, ptsSince = 99, pend = null;
  const log = [];   // 테스트용: 띄운 시각과 말
  const pick = a => a[Math.floor(rnd() * a.length) % a.length];
  function queue(lines, p, force = false) {
    const t = now();
    if (pend || t - lastAt < MIN_GAP_MS || (!force && ptsSince < MIN_PTS) || rnd() >= p) return false;
    pend = { c: pick(lines), at: t + DELAY[0] + rnd() * (DELAY[1] - DELAY[0]), until: t + TTL_MS };
    return true;
  }
  // info: { winner 'me'|'ai', why, rally, aiTech, meTech, kmh, flash: null | { pt:'gp'|'mp'|null, who, gold }, setEnd: 'me'|'ai'|null, matchEnd: 'me'|'ai'|null }
  function point(i) {
    ptsSince++;
    if (i.matchEnd) return queue(i.matchEnd === 'ai' ? LINES.matchWon : LINES.matchLost, 0.8, true);
    if (i.setEnd) return queue(i.setEnd === 'ai' ? LINES.setWon : LINES.setLost, 0.6, true);
    if (i.flash && i.flash.pt) return queue(i.flash.who === 'ai' ? LINES.aiHolds : LINES.meHolds, 0.45);
    if (i.flash) return queue(LINES.deuce, 0.4);
    if (i.winner === 'ai' && /^(smash|kill)$/.test(i.aiTech || '')) return queue(LINES.aiSmash, 0.45);
    if (i.winner === 'me' && i.why === 'WINNER' && (/^(smash|kill)$/.test(i.meTech || '') || (i.kmh || 0) >= 200 || i.rally >= 8)) return queue(LINES.greatShot, 0.45);
    if (i.rally >= 10) return queue(LINES.long, 0.5);
    return false;
  }
  function reply(c) {   // 사람이 보낸 이모지에 가끔 답
    if (!c || c.k !== 'emo' || !LINES.reply[c.v]) return false;
    return queue(LINES.reply[c.v], 0.4, true);
  }
  function tick() {
    if (!pend) return;
    const t = now();
    if (t > pend.until) { pend = null; return; }
    if (t < pend.at || !canShow()) return;
    const c = pend.c; pend = null;
    if (say(c)) { lastAt = t; ptsSince = 0; log.push({ t: Math.round(t), c }); if (log.length > 50) log.shift(); }
  }
  function reset() { pend = null; }
  return { point, reply, tick, reset, log, MIN_GAP_MS, MIN_PTS };
}
