// 선수 목소리 (12-13 사용자: "다이빙 할 때 으윽!, 지쳐가면 헥헥, 스매시 기합 핫!", 내 목표는 실제 게임 같아야 해)
//   나와 상대 둘 다. 성별에 맞는 목소리: 나는 스토리 모드에서 고른 그림(m/f), 상대는 선수마다 (VOICE_F)
//   상대는 코트 건너편이라 작고 먹먹하게(저역 통과). 같은 소리가 겹치지 않게 종류마다 쉬는 시간
//   파일: assets/voice/{m|f}_{dive|breath|kiai}{번호}.mp3 (출처: assets/voice/CREDITS.txt)
export const VOICE_N = { m: { dive: 2, breath: 2, kiai: 2 }, f: { dive: 2, breath: 1, kiai: 2 } };   // 파일 수 (12-13 사용자가 듣고 고른 것)
export const VOICE_F = new Set([2, 4, 7, 9]);   // 여자 선수 번호 (한유진, 서하늘, 최다온, 타카세 린)
const GAP = { dive: 0.9, kiai: 0.35, breath: 3.6 };   // 같은 사람이 같은 소리를 다시 내기까지 (초). 숨소리는 지친 정도에 따라 7초 ~ 3.6초
const VOL = { dive: 0.9, kiai: 0.75, breath: 0.6 };
// 숨소리 세기 (12-13 사용자: 너무 가쁘다, 체력에 따라 가쁜 정도를 다르게): amt = 지친 정도 0~1
//   조금 지침: 작고 느리고(재생 속도를 낮춤) 부드럽게(고음을 깎음), 드물게 / 녹초: 지금처럼 크고 빠르게, 자주
const breathShape = t => ({ vol: 0.3 + 0.7 * t, rate: 0.84 + 0.16 * t, lp: 1800 + 6000 * t * t, gap: 7 - 3.4 * t });

export function makeVoices(G) {   // G: { ctx() → AudioContext|null, base: URL }
  const buf = {}, loading = {}, last = {};
  let vol = 1, out = null;
  const ac = () => { const c = G.ctx(); return c && c.state === 'running' ? c : null; };
  function load(c, f) {
    if (buf[f] || loading[f]) return;
    loading[f] = fetch(new URL(f, G.base)).then(r => r.arrayBuffer()).then(a => c.decodeAudioData(a)).then(b => { buf[f] = b; }).catch(() => {}).finally(() => { loading[f] = null; });
  }
  function preload() {
    const c = ac(); if (!c) return;
    for (const g in VOICE_N) for (const k in VOICE_N[g]) for (let i = 1; i <= VOICE_N[g][k]; i++) load(c, `${g}_${k}${i}.mp3`);
  }
  function master(c) { if (!out || out.context !== c) { out = c.createGain(); out.connect(c.destination); } out.gain.value = vol; return out; }
  // who: 'me' | 'ai', g: 'm' | 'f', kind: dive | kiai | breath
  function play(who, g, kind, amt = 1) {
    const c = ac(); if (!c || !vol) return false;
    const n = VOICE_N[g] && VOICE_N[g][kind]; if (!n) return false;
    const key = who + kind, t = c.currentTime;
    const bs = kind === 'breath' ? breathShape(Math.max(0, Math.min(1, amt))) : null;
    if (last[key] && t - last[key] < (bs ? bs.gap : GAP[kind])) return false;
    // 같은 파일이 연달아 나오지 않게
    let i = 1 + Math.floor(Math.random() * n); if (n > 1 && last[key + 'i'] === i) i = (i % n) + 1;
    const f = `${g}_${kind}${i}.mp3`;
    if (!buf[f]) { load(c, f); return false; }
    last[key] = t; last[key + 'i'] = i;
    const s = c.createBufferSource(); s.buffer = buf[f];
    s.playbackRate.value = (bs ? bs.rate : 1) * (0.96 + Math.random() * 0.08);   // 매번 조금씩 다르게
    const gn = c.createGain(); gn.gain.value = VOL[kind] * (bs ? bs.vol : amt) * (who === 'me' ? 1 : 0.5);
    let node = s;
    if (bs) { const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = bs.lp; node.connect(lp); node = lp; }
    if (who !== 'me') { const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200; node.connect(lp); node = lp; }   // 건너편: 먹먹하게
    if (c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = who === 'me' ? -0.08 : 0.12; node.connect(p); node = p; }
    node.connect(gn); gn.connect(master(c)); s.start();
    return true;
  }
  return {
    preload, play,
    set vol(v) { vol = v; if (out) out.gain.setTargetAtTime(v, out.context.currentTime, 0.1); },
    get vol() { return vol; },
  };
}
