// AI 대전: 컴퓨터 선수가 가끔 이모지나 짧은 말로 반응 (12-15 사용자 "AI도 가끔 반응")
//   - 긴 랠리, 스매시로 득점, 좋은 샷에 실점, 게임·매치 포인트, 게임·경기 끝, 사람이 보낸 이모지에 답
//   - 가끔만: 반응 사이 최소 MIN_GAP_MS, 득점 반응은 MIN_PTS점 이상 지나야, 확률도 섞음. 랠리 중에는 띄우지 않고 점수 사이에만
//   - 말은 채팅 이모지와 빠른 말, 그리고 몇 가지 친절한 말만 (놀리는 말 없음)
const MIN_GAP_MS = 7000, MIN_PTS = 2,   // 12-13 사용자: 더 자주, 더 다양하게 ('한 번 더'만 자꾸 나오던 것)
  DELAY = [700, 1300], TTL_MS = 5000;
const E = { good: 0, bad: 1, smile: 2, sad: 3, angry: 4, wow: 5 };
const emo = i => ({ k: 'emo', v: i }), txt = v => ({ k: 'text', v });
const LINES = {
  long: [emo(E.wow), txt('긴 랠리였어요'), txt('나이스!'), txt('헉헉'), txt('대단한데?')],
  aiSmash: [emo(E.smile), txt('좋았어!'), txt('들어갔다!'), txt('이거지!')],
  greatShot: [txt('나이스!'), emo(E.good), emo(E.wow), txt('와, 잘 쳤다'), txt('못 따라가겠네')],
  aiErr: [txt('아까비!'), txt('아차'), emo(E.sad), txt('이런…'), txt('손이 미끄러졌네')],   // 컴퓨터가 아웃이나 네트로 실점
  meErr: [txt('아웃 아까비!'), txt('파이팅!'), emo(E.smile), txt('아깝다')],   // 사람이 아웃이나 네트로 실점
  any: [txt('파이팅!'), emo(E.smile), txt('좋아, 좋아'), txt('집중!')],
  aiHolds: [txt('집중!'), emo(E.smile), txt('하나만 더')],
  meHolds: [txt('아직 안 끝났어'), emo(E.wow), txt('버텨야 해')],
  deuce: [emo(E.wow), txt('집중!'), txt('쫄깃하네')],
  setWon: [emo(E.smile), txt('좋았어!'), txt('한 게임 가져간다')],
  setLost: [txt('아깝다'), txt('다음 게임은 내 거야'), emo(E.sad)],
  matchWon: [txt('좋은 경기!'), emo(E.good), txt('재밌었어요')],
  matchLost: [txt('좋은 경기!'), txt('나이스!'), emo(E.good), txt('졌다, 인정!')],
  reply: { [E.good]: [emo(E.good), txt('나이스!')], [E.bad]: [txt('미안!'), emo(E.smile)], [E.smile]: [emo(E.smile), txt('ㅋㅋㅋ')], [E.sad]: [txt('파이팅!'), emo(E.good)], [E.angry]: [emo(E.smile), txt('진정해요')], [E.wow]: [emo(E.smile), emo(E.wow)] },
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
    if (i.winner === 'me' && /^(OUT|NET|SERVICE FAULT)$/.test(i.why || '')) return queue(LINES.aiErr, 0.45);
    if (i.winner === 'ai' && /^(OUT|NET|SERVICE FAULT)$/.test(i.why || '')) return queue(LINES.meErr, 0.35);
    return queue(LINES.any, 0.15);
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
