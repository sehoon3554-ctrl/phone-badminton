// 실제 배드민턴 타격음 샘플 재생 (Freesound CC0 녹음에서 잘라낸 것: assets/sounds/CREDITS.txt)
// 세기별 묶음: strong(스매시·클리어·리프트·롱서브) / mid(드라이브·푸시) / soft(드롭·헤어핀·숏서브)
// 같은 소리만 반복되지 않게 묶음 안에서 무작위로 고르고, 재생 속도·볼륨을 살짝 흔든다.
window.PBHitSound = (() => {
  const base = new URL('../assets/sounds/', document.currentScript ? document.currentScript.src : location.href);
  let ctx = null, bank = null, loading = null;
  function load(actx) {
    ctx = actx;
    if (loading) return loading;
    loading = fetch(new URL('manifest.json?v=20261210x3', base)).then(r => r.json()).then(async man => {
      const get = files => Promise.all(files.map(f => fetch(new URL(f, base)).then(r => r.arrayBuffer())
          .then(b => new Promise((ok, no) => { const pr = ctx.decodeAudioData(b, ok, no); if (pr && pr.catch) pr.catch(() => {}); })).then(buf => { buf.__f = f; return buf; }).catch(() => { api.failed.push(f); return null; }))).then(a => a.filter(Boolean));
      const out = { tech: {} };
      for (const [cat, files] of Object.entries(man)) if (Array.isArray(files)) out[cat] = await get(files);
      // 기술별 소리(사운드 고르기 페이지에서 정한 것): { "tech": { "smash": ["a.mp3", ...], ... } }
      for (const [tech, files] of Object.entries(man.tech || {})) out.tech[tech] = await get(files);
      bank = out;
    }).catch(() => { loading = null; });
    return loading;
  }
  // p: 0(아주 약하게) ~ 1(스매시). 샘플이 아직 없으면 false를 돌려줘서 합성음으로 대신함
  function play(p, tech) {
    if (!ctx || !bank) return false;
    const cat = p >= 0.7 ? 'strong' : p >= 0.4 ? 'mid' : 'soft';
    const list = tech && bank.tech[tech] && bank.tech[tech].length ? bank.tech[tech] : bank[cat] && bank[cat].length ? bank[cat] : bank.strong;
    if (!list || !list.length) return false;
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = list[Math.floor(Math.random() * list.length)];
    api.last = (src.buffer.__f || '?').replace(/^hit_|\.mp3$/g, '') + (list === bank.tech[tech] ? '' : ' (기본)');   // 폰 화면에 어떤 소리가 났는지 표시
    src.playbackRate.value = (p >= 0.95 ? 1.06 : 1) * (0.96 + Math.random() * 0.08);
    g.gain.value = Math.min(1, 0.55 + 0.45 * p) * (0.9 + Math.random() * 0.1);
    src.connect(g).connect(ctx.destination); src.start();
    return true;
  }
  const api = { load, play, last: '', failed: [], get ready() { return !!bank; } };
  return api;
})();
