// 실제 배드민턴 타격음 샘플 재생 (Freesound CC0 녹음에서 잘라낸 것: assets/sounds/CREDITS.txt)
// 세기별 묶음: strong(스매시·클리어·리프트·롱서브) / mid(드라이브·푸시) / soft(드롭·헤어핀·숏서브)
// 같은 소리만 반복되지 않게 묶음 안에서 무작위로 고르고, 재생 속도·볼륨을 살짝 흔든다.
window.PBHitSound = (() => {
  const base = new URL('../assets/sounds/', document.currentScript ? document.currentScript.src : location.href);
  let ctx = null, bank = null, loading = null;
  function load(actx) {
    ctx = actx;
    if (loading) return loading;
    loading = fetch(new URL('manifest.json', base)).then(r => r.json()).then(async man => {
      const out = {};
      for (const [cat, files] of Object.entries(man)) {
        out[cat] = (await Promise.all(files.map(f => fetch(new URL(f, base)).then(r => r.arrayBuffer())
          .then(b => new Promise((ok, no) => ctx.decodeAudioData(b, ok, no))).catch(() => null)))).filter(Boolean);
      }
      bank = out;
    }).catch(() => { loading = null; });
    return loading;
  }
  // p: 0(아주 약하게) ~ 1(스매시). 샘플이 아직 없으면 false를 돌려줘서 합성음으로 대신함
  function play(p) {
    if (!ctx || !bank) return false;
    const cat = p >= 0.7 ? 'strong' : p >= 0.4 ? 'mid' : 'soft';
    const list = bank[cat] && bank[cat].length ? bank[cat] : bank.strong;
    if (!list || !list.length) return false;
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = list[Math.floor(Math.random() * list.length)];
    src.playbackRate.value = (p >= 0.95 ? 1.06 : 1) * (0.96 + Math.random() * 0.08);
    g.gain.value = Math.min(1, 0.55 + 0.45 * p) * (0.9 + Math.random() * 0.1);
    src.connect(g).connect(ctx.destination); src.start();
    return true;
  }
  return { load, play };
})();
