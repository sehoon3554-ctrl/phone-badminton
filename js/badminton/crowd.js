// 관중 소리 (12-13 사용자가 고른 세 개: assets/sounds/crowd/CREDITS.txt)
//   경기 중에만: 웅성임을 아주 작게 깔고(랠리 중엔 더 작게), 점수가 나면 박수, 긴 랠리나 게임을 따면 큰 환호
//   소리는 경기장의 AudioContext로 냄. 크기는 메뉴의 관중 소리 (js/badminton/ui.js applyLv)
const FILES = { clap: 'applause.mp3', cheer: 'cheer.mp3', murmur: 'murmur.mp3' };
const MUR_IDLE = 0.07, MUR_RALLY = 0.035;   // 12-13 사용자 "웅성임을 아주 작게 깔자"
const CLAP_VOL = 0.5, CLAP_OPP = 0.3, CHEER_VOL = 0.6;

export function makeCrowd(G) {   // G: { ctx() → AudioContext|null, base: URL }
  const buf = {}, loading = {};
  let vol = 1, muted = false, out = null, mur = null, murV = 0, last = 0;
  const ac = () => { const c = G.ctx(); return c && c.state === 'running' ? c : null; };
  function load(c, k) {
    if (buf[k] || loading[k]) return;
    loading[k] = fetch(new URL(FILES[k], G.base)).then(r => r.arrayBuffer()).then(a => c.decodeAudioData(a)).then(b => { buf[k] = b; }).catch(() => {}).finally(() => { loading[k] = null; });
  }
  function master(c) { if (!out || out.context !== c) { out = c.createGain(); out.connect(c.destination); } out.gain.value = muted ? 0 : vol; return out; }
  function murTo(c, v) {
    if (v > 0 && !mur) {
      if (!buf.murmur) { load(c, 'murmur'); return; }
      const s = c.createBufferSource(), g = c.createGain();
      s.buffer = buf.murmur; s.loop = true; s.loopStart = 0.06; s.loopEnd = buf.murmur.duration - 0.06;   // mp3 앞뒤 빈 칸을 건너뜀
      g.gain.value = 0.0001; s.connect(g); g.connect(master(c)); s.start(0, 0.06 + Math.random() * 3);
      mur = { s, g }; murV = 0;
    }
    if (!mur || murV === v) return;
    const t = c.currentTime; mur.g.gain.cancelScheduledValues(t); mur.g.gain.setTargetAtTime(Math.max(0.0001, v), t, v > murV ? 0.8 : 0.5); murV = v;
    if (v === 0) { const m = mur; mur = null; try { m.s.stop(t + 3); } catch (e) {} }
  }
  function one(c, k, v) {
    if (!buf[k]) { load(c, k); return; }
    const s = c.createBufferSource(), g = c.createGain();
    s.buffer = buf[k]; s.playbackRate.value = 0.96 + Math.random() * 0.08; g.gain.value = v; s.connect(g); g.connect(master(c)); s.start();
  }
  return {
    // 매 프레임 비슷하게: 경기 화면인지, 셔틀이 살아 있는지
    tick(on, live) {
      const c = ac(); if (!c) return;
      for (const k in FILES) load(c, k);
      master(c); murTo(c, on ? (live ? MUR_RALLY : MUR_IDLE) : 0);
    },
    // 점수가 남: mine = 내 쪽(또는 2인)이 땀, big = 긴 랠리·게임을 땀
    point(mine, big) {
      const c = ac(); if (!c) return;
      const now = performance.now(); if (now - last < 600) return; last = now;
      if (big) one(c, 'cheer', CHEER_VOL); else one(c, 'clap', mine ? CLAP_VOL : CLAP_OPP);
    },
    get vol() { return vol; }, set vol(v) { vol = v; if (out) out.gain.value = muted ? 0 : v; },
    set muted(b) { muted = !!b; if (out) out.gain.value = muted ? 0 : vol; },   // 소리 나는 곳이 라켓에서만: 화면은 조용히 (12-13 사용자)
  };
}
