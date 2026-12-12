// 실제 배드민턴 타격음 샘플 재생 (Freesound CC0 녹음에서 잘라낸 것: assets/sounds/CREDITS.txt)
// 세기별 묶음: strong(스매시·클리어·리프트·롱서브) / mid(드라이브·푸시) / soft(드롭·헤어핀·숏서브)
// 같은 소리만 반복되지 않게 묶음 안에서 무작위로 고르고, 재생 속도·볼륨을 살짝 흔든다.
window.PBHitSound = (() => {
  const base = new URL('../assets/sounds/', document.currentScript ? document.currentScript.src : location.href);
  let ctx = null, bank = null, loading = null;
  // ---- 체육관 울림: 타격음과 나란히(병렬) 보내는 잔향. 마른 소리(탁)는 그대로 바로 나가고, 울림만 따로 더해짐 ----
  //  임펄스 응답은 코드로 만듦(라이선스 걱정 없음): 사전 지연 20ms → 초기 반사 몇 개 → 어두워지며 사라지는 잡음 꼬리(RT60 ≈0.95초)
  //  폰은 작은 스피커·손맛이 중요해서 옅게, 경기장(노트북) 화면은 풍성하게. 켜고 끄기: 노트북 메뉴(E) → 폰도 따라감
  const PHONE = /phone|sound-mapper/.test(location.pathname);
  const RT60 = 0.95, PRE = 0.02;
  const rooms = new WeakMap();   // AudioContext마다 한 번만 만듦
  let roomOn = true; try { roomOn = localStorage.getItem('pbRoom') !== '0'; } catch (e) {}   // 저장소가 막힌 브라우저(쿠키 차단)에서도 오류 없이
  function makeIR(c) {
    const sr = c.sampleRate, n = Math.ceil(sr * (PRE + RT60 * 1.15)), ir = c.createBuffer(2, n, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      // 초기 반사: 바닥·가까운 벽 (채널마다 조금 다르게 → 넓게 들림)
      for (const [ms, a] of [[0, 0.55], [7, 0.4], [13, 0.33], [22, 0.28], [31, 0.22], [43, 0.18], [58, 0.14], [74, 0.1]]) {
        const i = Math.floor(sr * (PRE + (ms + (ch ? 1.7 : 0) + Math.random() * 1.5) / 1000)); if (i < n) d[i] += a * (Math.random() < 0.5 ? -1 : 1);
      }
      // 꼬리: 지수 감쇠 잡음. 시간이 갈수록 저역통과를 낮춰 고음이 먼저 사라지게(체육관 꼬리는 어두움)
      let lp = 0;
      for (let i = Math.floor(sr * (PRE + 0.012)); i < n; i++) {
        const t = i / sr - PRE, env = Math.pow(10, -3 * t / RT60) * Math.min(1, t / 0.03);
        const fc = 6500 * Math.exp(-t * 2.2) + 900, k = 1 - Math.exp(-2 * Math.PI * fc / sr);
        lp += k * ((Math.random() * 2 - 1) - lp);
        d[i] += lp * env * 0.6;
      }
    }
    return ir;
  }
  function room(c) {
    let r = rooms.get(c);
    if (!r) {
      const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 220;   // 저역은 안 울림 (웅웅거림 방지)
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5000;
      const cv = c.createConvolver(); cv.buffer = makeIR(c);
      hp.connect(lp).connect(cv).connect(c.destination);
      r = { input: hp, cv }; rooms.set(c, r); api.rooms++;
    }
    return r;
  }
  // node의 소리를 울림으로도 보냄 (amt: 이 화면 기본 울림 양에 곱함, 발소리는 조금 덜)
  function roomSend(c, node, amt = 1) {
    if (!roomOn || !c || !node) return;
    const s = c.createGain(); s.gain.value = api.wet * amt; node.connect(s).connect(room(c).input);
  }
  function load(actx) {
    ctx = actx;
    try { room(ctx); } catch (e) {}   // 첫 타구 때 버벅이지 않게 미리 만듦
    if (loading) return loading;
    loading = fetch(new URL('manifest.json?v=20261210x3', base)).then(r => r.json()).then(async man => {
      const get = files => Promise.all(files.map(f => fetch(new URL(f, base)).then(r => r.arrayBuffer())
          .then(b => new Promise((ok, no) => { const pr = ctx.decodeAudioData(b, ok, no); if (pr && pr.catch) pr.catch(() => {}); })).then(buf => { buf.__f = f; return buf; }).catch(() => { api.failed.push(f); return null; }))).then(a => a.filter(Boolean));
      const out = { tech: {} };
      for (const [cat, files] of Object.entries(man)) if (Array.isArray(files) && files.every(f => typeof f === 'string')) out[cat] = await get(files);   // candidates(객체 목록, 사운드 고르기 페이지용)는 소리 파일이 아님 (이전: 'assets/sounds/[object Object]' 21번 404)
      // 기술별 소리(사운드 고르기 페이지에서 정한 것): { "tech": { "smash": ["a.mp3", ...], ... } }
      for (const [tech, files] of Object.entries(man.tech || {})) out.tech[tech] = await get(files);
      bank = out;
    }).catch(() => { loading = null; });
    return loading;
  }
  // p: 0(아주 약하게) ~ 1(스매시). 샘플이 아직 없으면 false를 돌려줘서 합성음으로 대신함
  // 사운드 고르기 페이지에 없는 기술 → 가장 가까운 기술의 소리 (네트 킬은 푸시와 같은 소리 — 사용자 12-11. 이전: 네트 킬은 고른 소리가 없어 기본 'mid' 묶음이 났음, 12-11 사용자 "선택하지 않은 소리가 네트 앞에서 세게 때릴 때")
  const ALIAS = { kill: 'push', block: 'drop', looseBlock: 'drop', net: 'hairpin', shortLift: 'lift' };
  const alias = tech => ALIAS[tech] || tech;
  function play(p, tech) {
    tech = alias(tech);
    if (!api.vol) return true;   // 설정에서 '끔': 합성음으로 대신하지도 않음
    if (!ctx || !bank) return false;
    const cat = p >= 0.7 ? 'strong' : p >= 0.4 ? 'mid' : 'soft';
    const list = tech && bank.tech[tech] && bank.tech[tech].length ? bank.tech[tech] : bank[cat] && bank[cat].length ? bank[cat] : bank.strong;
    if (!list || !list.length) return false;
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = list[Math.floor(Math.random() * list.length)];
    api.last = (src.buffer.__f || '?').replace(/^hit_|\.mp3$/g, '') + (list === bank.tech[tech] ? '' : ' (기본)');   // 폰 화면에 어떤 소리가 났는지 표시
    src.playbackRate.value = (p >= 0.95 ? 1.06 : 1) * (0.96 + Math.random() * 0.08);
    g.gain.value = api.vol * Math.min(1, 0.55 + 0.45 * p) * (0.9 + Math.random() * 0.1);   // vol: 메뉴 '타격음'
    src.connect(g).connect(ctx.destination); roomSend(ctx, g); src.start();   // 마른 소리는 바로, 울림은 나란히
    return true;
  }
  const api = { load, play, alias, roomSend, room, last: '', failed: [], rooms: 0, wet: PHONE ? 0.3 : 0.6, vol: 1,
    get roomOn() { return roomOn; }, set roomOn(v) { roomOn = !!v; try { localStorage.setItem('pbRoom', roomOn ? '1' : '0'); } catch (e) {} },
    get ready() { return !!bank; } };
  return api;
})();
