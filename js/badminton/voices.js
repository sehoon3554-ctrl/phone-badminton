// 선수 목소리 (12-13 사용자: "다이빙 할 때 으윽!, 지쳐가면 헥헥, 스매시 기합 핫!", 내 목표는 실제 게임 같아야 해)
//   나와 상대 둘 다. 캐릭터마다 목소리를 고정 (12-13 사용자: 계속 다른 소리가 나면 이상하다)
//     목소리 세트(SETS) = 한 사람이 녹음한 소리 묶음. 선수마다 세트 하나와 목소리 높이(재생 속도) 하나를 정해 둠 (CHAR)
//     나는 스토리 모드에서 고른 그림(m/f)으로, 상대와 같은 세트면 상대 쪽 높이를 바꿔 구분
//   숨소리는 지친 정도에 따라 세 단계 녹음 (조금 지침 / 꽤 지침 / 녹초)
//   상대는 코트 건너편이라 작고 먹먹하게(저역 통과). 같은 소리가 겹치지 않게 종류마다 쉬는 시간
//   파일: assets/voice/*.mp3 (출처: assets/voice/CREDITS.txt, 12-13 사용자가 듣고 고른 것)
const M_BR = { light: ['m_breath_light1'], mid: ['m_breath_mid1'] }, F_BR = { light: ['f_breath_light1'], mid: ['f_breath_mid1'], heavy: ['f_breath_heavy1', 'f_breath_heavy2'] };
export const SETS = {
  M1: { dive: ['m_dive_ar1', 'm_dive_ar2', 'm_dive_ar3'], kiai: ['m_kiai_al1', 'm_kiai_al2', 'm_kiai_al3'], breath: { ...M_BR, heavy: ['m_breath_heavy_al1'] } },   // 기합, 숨소리: Alba MacKenna
  M2: { dive: ['m_dive_ar1', 'm_dive_ar2', 'm_dive_ar3'], kiai: ['m_kiai_hah1'], breath: { ...M_BR, heavy: ['m_breath_heavy_nx1'] } },   // 짧고 날카로운 "하!"
  F1: { dive: ['f_dive_cc1', 'f_dive_cc2'], kiai: ['f_kiai_cc1', 'f_kiai_cc2'], breath: F_BR },   // Cici Fyre Type 3
  F2: { dive: ['f_dive_re1'], kiai: ['f_kiai_re1'], breath: F_BR },   // Reitanna
  F3: { dive: ['f_dive_ke1'], kiai: ['f_kiai_t2'], breath: F_BR },
  F4: { dive: ['f_dive_ma1'], kiai: ['f_kiai_t1'], breath: F_BR },   // 밝고 어린 목소리
};
// 스토리 선수 번호 → [세트, 목소리 높이]. 나이와 덩치에 맞춰 높이를 정함
export const CHAR = {
  1: ['M2', 0.86],   // 박만석 58세
  2: ['F4', 1.04],   // 한유진 21세
  3: ['M2', 0.96],   // 오태풍
  4: ['F1', 1.0],    // 서하늘
  5: ['M1', 0.92],   // 강철민 (큰 덩치)
  6: ['M2', 1.06],   // 윤미르 24세
  7: ['F3', 0.98],   // 최다온
  8: ['M1', 1.02],   // 마테오 리바스
  9: ['F2', 1.03],   // 타카세 린
  10: ['M1', 0.9],   // 빅토르 헤일
};
export const VOICE_F = new Set(Object.keys(CHAR).filter(n => CHAR[n][0][0] === 'F').map(Number));   // 여자 선수 번호
export const ME_VOICE = { m: ['M1', 1.0], f: ['F1', 1.0] };
export const OPP_DEFAULT = ['M2', 1.0];   // 연습 상대, 한 화면 대전의 P2
const GAP = { dive: 0.9, kiai: 0.35 };   // 같은 사람이 같은 소리를 다시 내기까지 (초). 숨소리는 breathShape
const VOL = { dive: 0.9, kiai: 0.75, breath: 0.6 };
// 숨소리 (12-13 사용자: 너무 가쁘다, 체력에 따라 가쁜 정도를 다르게): t = 지친 정도 0~1 → 녹음 단계, 크기, 쉬는 시간
const breathShape = t => ({ lv: t < 0.4 ? 'light' : t < 0.75 ? 'mid' : 'heavy', vol: 0.45 + 0.55 * t, lp: 2400 + 5600 * t, gap: 7 - 3.4 * t });

export function makeVoices(G) {   // G: { ctx() → AudioContext|null, base: URL }
  const buf = {}, loading = {}, last = {};
  let vol = 1, out = null;
  const ac = () => { const c = G.ctx(); return c && c.state === 'running' ? c : null; };
  function load(c, f) {
    if (buf[f] || loading[f]) return;
    loading[f] = fetch(new URL(f + '.mp3', G.base)).then(r => r.arrayBuffer()).then(a => c.decodeAudioData(a)).then(b => { buf[f] = b; }).catch(() => {}).finally(() => { loading[f] = null; });
  }
  const files = set => { const s = SETS[set]; return s ? [...s.dive, ...s.kiai, ...Object.values(s.breath).flat()] : []; };
  function preload(sets) { const c = ac(); if (!c) return; for (const id of sets || Object.keys(SETS)) for (const f of files(id)) load(c, f); }
  function master(c) { if (!out || out.context !== c) { out = c.createGain(); out.connect(c.destination); } out.gain.value = vol; return out; }
  // who: 'me' | 'ai', v: [세트, 높이], kind: dive | kiai | breath, amt: 숨소리는 지친 정도 0~1
  function play(who, v, kind, amt = 1) {
    const c = ac(); if (!c || !vol) return false;
    const set = SETS[v && v[0]]; if (!set) return false;
    const bs = kind === 'breath' ? breathShape(Math.max(0, Math.min(1, amt))) : null;
    const list = bs ? set.breath[bs.lv] : set[kind]; if (!list || !list.length) return false;
    const key = who + kind, t = c.currentTime;
    if (last[key] && t - last[key] < (bs ? bs.gap : GAP[kind])) return false;
    let i = Math.floor(Math.random() * list.length); if (list.length > 1 && last[key + 'f'] === list[i]) i = (i + 1) % list.length;   // 같은 파일이 연달아 나오지 않게
    const f = list[i];
    if (!buf[f]) { load(c, f); return false; }
    last[key] = t; last[key + 'f'] = f;
    const s = c.createBufferSource(); s.buffer = buf[f];
    s.playbackRate.value = (v[1] || 1) * (0.99 + Math.random() * 0.02);   // 캐릭터 목소리 높이 (아주 조금만 흔듦)
    const gn = c.createGain(); gn.gain.value = VOL[kind] * (bs ? bs.vol : amt) * (who === 'me' ? 1 : 0.5);
    let node = s;
    if (bs) { const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = bs.lp; node.connect(lp); node = lp; }
    if (who !== 'me') { const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200; node.connect(lp); node = lp; }   // 건너편: 먹먹하게
    if (c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = who === 'me' ? -0.08 : 0.12; node.connect(p); node = p; }
    node.connect(gn); gn.connect(master(c)); s.start();
    return f;
  }
  return {
    preload, play,
    set vol(v) { vol = v; if (out) out.gain.setTargetAtTime(v, out.context.currentTime, 0.1); },
    get vol() { return vol; },
  };
}
