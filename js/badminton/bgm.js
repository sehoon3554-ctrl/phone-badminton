// 배경음악 (12-13 사용자가 고른 곡: assets/bgm/CREDITS.txt). 경기장 화면에서만, 경기 중에는 조용히
//   장면: st1~st3(스토리 모드 선수 화면, 대사: 1~3번 상대 Funked Up, 4~7번 BubbleJuice, 8~10번 Bravery Knight, 12-13 사용자) / home(홈, 메뉴) = 홈 곡 반복 / prac(연습 선택 화면) = 연습 곡 반복 / duel(대전 선택 화면) = 대전 곡 반복 / story(스토리 대사) = 대사 곡 반복 / none(경기 중) = 천천히 꺼짐
//   결과 화면: 이기면 징글(마지막 상대를 이기면 챔피언 징글), 지면 튜바 징글을 한 번 울린 뒤 홈 곡을 작게
//   소리는 경기장의 AudioContext로 냄(클릭 전에는 브라우저가 막으니 막혀 있으면 기다렸다가 시작)
const FILES = { home: 'home.mp3', prac: 'prac.mp3', tut: 'prac.mp3', duel: 'duel.mp3', story: 'story.mp3', st1: 'st1.mp3', st2: 'st2.mp3', st3: 'st3.mp3', win: 'win.mp3', champ: 'champ.mp3', lose: 'lose.mp3' };
const LOOP_VOL = { home: 0.42, prac: 0.42, tut: 0.22, duel: 0.42, story: 0.38, st1: 0.36, st2: 0.36, st3: 0.36, after: 0.26 };   // 효과음(타격음, 목소리)보다 낮게
const JINGLE_VOL = 0.75;

export function makeBgm(G) {   // G: { ctx() → AudioContext|null, base: URL }
  const buf = {}, loading = {};
  let vol = 1, out = null, scene = '', cur = null, jingle = null, afterK = 'home';
  const ac = () => { const c = G.ctx(); return c && c.state === 'running' ? c : null; };
  function load(c, k) {
    if (buf[k] || loading[k]) return;
    loading[k] = fetch(new URL(FILES[k], G.base)).then(r => r.arrayBuffer()).then(a => c.decodeAudioData(a)).then(b => { buf[k] = b; }).catch(() => {}).finally(() => { loading[k] = null; });
  }
  function master(c) { if (!out || out.context !== c) { out = c.createGain(); out.connect(c.destination); } out.gain.value = vol; return out; }
  // 곡 하나: 소스 + 자기 볼륨. 멈출 때는 fade초 동안 줄인 뒤 끔
  function start(c, k, v, loop, fade = 1.2, onEnd) {
    const s = c.createBufferSource(), g = c.createGain(), t = c.currentTime;
    s.buffer = buf[k]; s.loop = loop; s.connect(g); g.connect(master(c));
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + fade);
    s.start(); if (onEnd) s.onended = onEnd;
    return { k, s, g, v };
  }
  function stop(o, fade = 1.2) {
    if (!o) return; const c = o.s.context, t = c.currentTime;
    try { o.s.onended = null; o.g.gain.cancelScheduledValues(t); o.g.gain.setValueAtTime(Math.max(0.0001, o.g.gain.value), t); o.g.gain.exponentialRampToValueAtTime(0.0001, t + fade); o.s.stop(t + fade + 0.05); } catch (e) {}
  }
  function want(c) {   // 지금 장면에 맞는 곡을 틀거나 바꿈
    if (scene === 'story' || scene === 'prac' || scene === 'tut' || scene === 'duel' || /^st[123]$/.test(scene)) {   // 스토리 대사 곡, 연습 선택 화면 곡, 대전 선택 화면 곡
      if (cur && cur.k === scene) return;
      if (!buf[scene]) { load(c, scene); return; }
      stop(cur); cur = start(c, scene, LOOP_VOL[scene], true, 1.5);
    } else if (scene === 'home' || scene === 'after') {
      const v = LOOP_VOL[scene], k = scene === 'after' ? afterK : 'home';   // 결과 화면 뒤: 스토리 모드면 그 단계 곡을 작게
      if (cur && cur.k === k) { if (cur.v !== v) { const t = c.currentTime; cur.g.gain.setTargetAtTime(v, t, 0.4); cur.v = v; } return; }
      if (!buf[k]) { load(c, k); return; }
      stop(cur); cur = start(c, k, v, true, 1.5);
    } else { stop(cur, 1.8); cur = null; }
  }
  let pendJ = null;   // 소리가 막혀 있거나 아직 안 받은 징글
  function playJingle(c, k) {
    stop(cur, 0.4); cur = null; stop(jingle, 0.2);
    const o = start(c, k, JINGLE_VOL, false, 0.02, () => { if (jingle === o) { jingle = null; if (scene === 'res') { scene = 'after'; want(c); } } });
    jingle = o;
  }
  return {
    // 매 프레임: 장면 이름만 알려 주면 됨. res는 result()로 들어감
    tick(sc, after) {
      afterK = FILES[after] ? after : 'home';
      const c = ac(); if (!c) return;
      for (const k in FILES) load(c, k);
      if (sc === 'res') {   // 결과 화면: result()가 정한 징글 → 끝나면 홈 곡을 작게
        if (scene !== 'res' && scene !== 'after') return;
        if (pendJ && buf[pendJ]) { playJingle(c, pendJ); pendJ = null; }
        if (scene === 'res' && !jingle && !pendJ) scene = 'after';
        if (scene === 'after') want(c);
        return;
      }
      if (sc !== scene) { scene = sc; stop(jingle, 0.6); jingle = null; pendJ = null; }
      want(c);
    },
    // 결과 화면이 뜰 때 한 번: win(내가 이김), champ(스토리 마지막 상대를 이김)
    result(win, champ) {
      scene = 'res'; pendJ = win ? (champ ? 'champ' : 'win') : 'lose';
      const c = ac(); if (c && buf[pendJ]) { playJingle(c, pendJ); pendJ = null; } else if (c) { stop(cur, 0.4); cur = null; }
    },
    set vol(v) { vol = v; if (out) out.gain.setTargetAtTime(v, out.context.currentTime, 0.1); },
    get vol() { return vol; },
    get state() { return { scene, cur: cur && cur.k, jingle: jingle && jingle.k }; },
  };
}
