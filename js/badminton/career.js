// 스토리 모드 (메인 모드, 코드 이름 career): 가상 선수 10명을 차례로 이기는 사다리. 모두 가상의 인물 (실존 선수, 유명인, 팀, 브랜드와 겹치지 않게)
//   데이터(PERSONAS) + 진행 저장(localStorage 'pbCareer', game3d.js의 LS 감싸개로만) + 선수 화면(한 명씩, 12-13 사용자) + 닉네임 화면
//   난이도: 상대마다 기본 난이도(diff) + 성향(mod). game3d.js는 PM()으로 mod를 읽어 몇 곳(범실, 이동, 구질 배합, 수비, 빠른 공)에만 곱함
//   mod 값: err 범실 배율, spd 이동 속도 배율, rt 첫발 반응 더하기(초), reach 팔 길이 더하기(m), def 못 받을 확률 배율(작을수록 수비가 단단),
//     w 구질 무게 배율 {구질: 배}, oh 머리 위 공 배합 [스매시, 드롭, 클리어] (난이도 표 대신), jump 점프 스매시 확률, fast 빠른 공(킬, 푸시, 드라이브) 속도 배율,
//     aim 코스 흩어짐 배율(작을수록 정확), fat 지치는 정도 배율
//     fav 주무기 [구질, 확률]: 그 구질을 칠 수 있는 상황이면 고른 구질을 이 확률로 주무기로 바꿈 (game3d.js pmFav, 12-19 사용자 "상대들이 주무기를 더 자주")
//       clear 머리 위 공은 클리어, 낮은 공은 리프트 / drop 머리 위 공은 드롭, 네트 앞 낮은 공은 헤어핀 / smash 머리 위 공은 스매시, 네트 위로 뜬 공은 킬
//       net 네트 앞 낮은 공은 헤어핀, 머리 위 공은 드롭 / drive 가슴 높이 공과 미드 코트 어깨 위 공은 드라이브, 네트 앞 공은 푸시 / lift 낮은 공은 리프트, 머리 위 공은 클리어
export const CAREER_N = 10;
// 12-13 사용자: 선수 화면은 한 명씩. 정보(단계, 직업, 성격, 키, 몸무게, 주특기)는 이긴 뒤 도감처럼 공개. 배운 기술 줄은 12-13 사용자 요청으로 뺌 (learn 값은 남김)
//   mod.lt: 이 상대에게 배울 내 기술(그 기술로 친 공은 지쳐도 범실이 덜 남), mod.feed: [종류, 확률] 그 기술을 칠 수 있는 공을 조금 더 줌 (game3d.js pmFeed)
//   rank: 실력 단계 (12-13 사용자 "국내 1등, 세계 1등처럼 단계가 보이게"). '동네, 전국, 세계' 같은 묶음 말은 안 씀
const P = (n, name, age, rank, role, quote, style, diff, mod, look, info) => ({ n, id: n, name, age, rank, stage: rank, role, quote, style, diff, mod, look, ...info });
// 선수 화면 버튼 그림 (12-13 사용자: 튜토리얼, 닉네임 앞에 기호, 홈으로는 왼쪽 아래 크게)
const IC_HELP = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M9.2 9.3a2.9 2.9 0 1 1 4.2 2.6c-.9.5-1.4 1.1-1.4 2.1v.6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="17.6" r="1.5" fill="currentColor"/></svg>';
const IC_PEN = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4.6L15.6 4.8a2 2 0 0 1 2.8 0l.8.8a2 2 0 0 1 0 2.8L8.6 19 4 20z" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linejoin="round"/><path d="M13.8 6.6l3.6 3.6" stroke="currentColor" stroke-width="2.3"/></svg>';
const IC_BACK = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4l-8 8 8 8" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
export const PERSONAS = [
  P(1, '박만석', 59, '체육관 터줏대감', '새벽 클럽 회장', '하하 체육관에 나 모르는 사람 있으면 나와보라 그래', ['높고 긴 클리어', '발이 느림', '범실 많음'], 'easy',
    { err: 1.15, spd: 0.9, rt: 0.05, reach: -0.1, def: 1.4, oh: [0, 4, 96], w: { clear: 2.5, lift: 1.8, drop: 0.25, net: 0.5, push: 0.5, drive: 0.5 }, aim: 1.4, fav: ['clear', 0.8], lt: 'clear' },
    { height: 1.68, build: 'heavy', hair: 'thin_short', hairColor: '#4a4a4a', skin: 'medium', shirt: '#e8772e', trim: '#ffffff', shorts: '#2a3550', acc: ['headband'] },
    { job: '철물점 사장', trait: '호탕하고 잔소리가 많음', cm: 165, kg: 78, best: '높고 긴 클리어', learn: '클리어' }),
  P(2, '한유진', 22, '대학 동아리 에이스', '대학 배드민턴 동아리 에이스', '드롭 하나는 자신 있어요', ['드롭', '짧은 공'], 'easy',
    { err: 1.25, spd: 0.92, rt: 0.04, def: 1.25, oh: [0, 70, 30], w: { drop: 2.2, net: 1.8, lift: 0.7 }, fav: ['drop', 0.55], lt: 'drop', feed: ['deep', 0.25] },
    { height: 1.63, build: 'slim', hair: 'ponytail', hairColor: '#6b4226', skin: 'light', shirt: '#59b7e8', trim: '#ffffff', shorts: '#eeeeee', acc: [] },
    { job: '체육교육과 3학년', trait: '밝고 승부욕이 강함', cm: 163, kg: 52, best: '얄미운 드롭', learn: '드롭' }),
  P(3, '오태풍', 35, '직장인 리그 1등', '직장인 리그 스매시 맨', '올라오면 무조건 때린다', ['스매시 많음', '수비 약함'], 'easy',
    { err: 0.6, spd: 1.05, def: 0.8, oh: [72, 6, 22], jump: 0.25, w: { kill: 1.5, push: 1.3, block: 0.7 }, fav: ['smash', 0.55], lt: 'smash', feed: ['short', 0.22] },
    { height: 1.80, build: 'muscle', hair: 'buzz', hairColor: '#111111', skin: 'medium', shirt: '#d9363e', trim: '#1c1c22', shorts: '#1c1c22', acc: ['wristband'] },
    { job: '회사원 (영업팀)', trait: '단순하고 화끈함', cm: 180, kg: 82, best: '쉬지 않는 스매시', learn: '스매시' }),
  P(4, '서하늘', 28, '구청장배 우승', '구청장배 대회 우승자', '네트 앞은 내 구역', ['헤어핀', '네트 플레이', '짧게 끊음'], 'normal',
    { err: 3.0, spd: 0.9, def: 2.6, oh: [15, 55, 30], w: { net: 2.4, drop: 1.6, lift: 0.6, clear: 0.7 }, fav: ['net', 0.7], lt: 'hairpin' },
    { height: 1.66, build: 'avg', hair: 'bob', hairColor: '#111111', skin: 'light', shirt: '#3cc7a6', trim: '#ffffff', shorts: '#eeeeee', acc: ['hairpin'] },
    { job: '초등학교 교사', trait: '침착하고 꼼꼼함', cm: 166, kg: 55, best: '네트 앞 헤어핀', learn: '헤어핀' }),
  P(5, '강철민', 32, '시 대표', '시 대표 선수', '최고의 공격은 수비', ['수비 벽', '긴 랠리'], 'normal',
    { err: 1.3, def: 1.05, reach: 0.05, fat: 0.8, oh: [18, 27, 55], w: { lift: 1.5, clear: 1.4, block: 1.3, kill: 0.7 }, fav: ['lift', 0.45] },
    { height: 1.85, build: 'big', hair: 'crew', hairColor: '#111111', skin: 'medium', shirt: '#8a93a3', trim: '#1c1c22', shorts: '#1c1c22', acc: ['kneepad'] },
    { job: '소방관', trait: '묵묵하고 끈질김', cm: 185, kg: 90, best: '벽 같은 수비', learn: '긴 랠리' }),
  P(6, '윤미르', 25, '실업팀 신인왕', '실업팀 신인', '배드민턴의 재미는 속도!', ['빠른 드라이브', '푸시', '납작한 랠리'], 'normal',
    { err: 1.05, spd: 1.04, fast: 1.08, def: 0.95, oh: [20, 25, 55], w: { drive: 2.4, push: 2.0, kill: 1.3, lift: 0.6, clear: 0.7, drop: 0.6 }, fav: ['drive', 0.75], lt: 'drive', feed: ['drive', 0.3] },
    { height: 1.74, build: 'slim', hair: 'fringe', hairColor: '#e6cf8f', skin: 'light', shirt: '#d8f03a', trim: '#1c1c22', shorts: '#1c1c22', acc: [] },
    { job: '실업팀 선수', trait: '성격 급하고 자신감 넘침', cm: 174, kg: 66, best: '빠른 드라이브', learn: '드라이브' }),
  P(7, '최다온', 30, '국내 1등', '전국체전 금메달', '저에게 빈틈을 보이지 마세요', ['올라운더', '빈 곳 공략'], 'hard',
    { err: 3.4, spd: 0.92, def: 2.8, aim: 0.9, lt: 'push', feed: ['loose', 0.18] },
    { height: 1.70, build: 'avg', hair: 'high_ponytail', hairColor: '#111111', skin: 'medium', shirt: '#7a4fd6', trim: '#ffffff', shorts: '#eeeeee', acc: ['headband'] },
    { job: '국가대표 후보', trait: '차분하고 눈치가 빠름', cm: 170, kg: 60, best: '빈 곳 찌르기', learn: '푸시' }),
  P(8, '마테오 리바스', 27, '국제 오픈 우승', '국제 오픈 대회 단골', '세계 최강 점프 스매시를 보여줄게', ['점프 스매시', '강한 공격'], 'hard',
    { err: 2.2, def: 1.7, oh: [75, 15, 10], jump: 0.85, fast: 1.05, w: { kill: 1.4, push: 1.2 }, fav: ['smash', 0.5] },
    { height: 1.83, build: 'muscle', hair: 'curly', hairColor: '#3b2416', skin: 'olive', shirt: '#ffffff', trim: '#c8283a', shorts: '#c8283a', acc: ['wristband'] },
    { job: '프로 선수', trait: '쇼맨십이 넘침', cm: 183, kg: 80, best: '점프 스매시', learn: '스매시 받기' }),
  P(9, '타카세 린', 24, '아시아 1등', '아시아 투어 신성', '방심은 금물!', ['빠른 발', '수비 뒤 역습'], 'hard',
    { err: 1.05, spd: 1.06, rt: -0.01, def: 0.85, reach: 0.05, w: { lift: 1.3, block: 1.2 }, fav: ['lift', 0.3] },
    { height: 1.72, build: 'slim', hair: 'middle_part', hairColor: '#111111', skin: 'light', shirt: '#1f3f8f', trim: '#ffffff', shorts: '#eeeeee', acc: [] },
    { job: '프로 선수', trait: '조용하고 끈기 있음', cm: 172, kg: 58, best: '수비 뒤 역습', learn: '앞뒤 흔들기' }),
  P(10, '빅토르 헤일', 32, '세계 1등', '세계 랭킹 1위 챔피언', '살아있는 전설, living legend!', ['약점 없음', '범실 아주 적음'], 'hard',
    { err: 0.7, spd: 1.08, rt: -0.01, def: 0.8, aim: 0.7, fat: 0.8 },
    { height: 1.88, build: 'big', hair: 'undercut', hairColor: '#ece3c8', skin: 'light', shirt: '#15161c', trim: '#d4a63a', shorts: '#15161c', acc: ['gold_wristband'] },
    { job: '세계 챔피언', trait: '냉정하고 빈틈없음', cm: 188, kg: 86, best: '약점 없음', learn: '모든 기술' }),
];
export const persona = n => PERSONAS[n - 1] || null;
export const portrait = n => `assets/img/opp/${String(n).padStart(2, '0')}.webp?v=20261213t1`;   // 12-13 고화질 768
// 내 캐릭터 (출시 전 사용자): 닉네임 카드에서 6명 중 하나를 고름. 목록과 그림 경로는 여기 한 곳에서만 정함
//   g: 성별 (목소리 등은 prog.look = g 를 씀). t: 고르기 칸 글씨, 읽기 프로그램 이름
//   그림 assets/img/me/{id}.webp. 아직 없으면 ME_ART_READY = false 동안 성별 그림(m.webp, f.webp)으로 대신 보임
export const ME_CHARS = [
  { id: 'm1', g: 'm', t: '20대 대학생' }, { id: 'm2', g: 'm', t: '30대 직장인' }, { id: 'm3', g: 'm', t: '50대' },
  { id: 'f1', g: 'f', t: '20대' }, { id: 'f2', g: 'f', t: '30대' }, { id: 'f3', g: 'f', t: '40대' },
];
const ME_ART_READY = true;
export const meChar = id => ME_CHARS.find(c => c.id === id) || (id === 'm' || id === 'f' ? ME_CHARS.find(c => c.id === id + '1') : null) || null;   // 예전 저장값(성별만)도 받음
export const meImg = id => { const c = meChar(id); return c ? `assets/img/me/${ME_ART_READY ? c.id : c.g}.webp` : null; };
export const silhouette = n => `assets/img/opp/sil${String(n).padStart(2, '0')}.webp`;   // 아직 못 만난 선수 (같은 자세의 흰 실루엣)

// ---- 진행 저장: { unlocked: 열린 마지막 번호(0 = 튜토리얼 전), beaten: [이긴 번호], lost: [진 적 있는 번호], tutDone, introSeen 첫 이야기, name 닉네임, ch 내 캐릭터 id (ME_CHARS), look 그 캐릭터의 성별 'm' | 'f' | null (목소리 등) } ----
const KEY = 'pbCareer';
// 닉네임 (12-13 사용자, 다른 게임 조사 뒤): 한글 2칸, 영어와 숫자 1칸, 20칸까지 (한글 10자, 영어 20자). 한글, 영어, 숫자만
export const NAME_UNITS = 20;
export const nameUnits = v => Array.from(String(v)).reduce((a, c) => a + (/[가-힣ㄱ-ㅎㅏ-ㅣ]/.test(c) ? 2 : 1), 0);
export const nameBad = v => !/^[가-힣a-zA-Z0-9]+( [가-힣a-zA-Z0-9]+)*$/.test(v);   // 12-13 사용자: 사이 띄어쓰기 한 칸 허용
const trimName = v => { let out = '', u = 0; for (const c of Array.from(String(v))) { const k = /[가-힣]/.test(c) ? 2 : 1; if (u + k > NAME_UNITS) break; out += c; u += k; } return out; };
export function loadProg(LS) {
  let o = null; try { o = JSON.parse(LS.get(KEY) || 'null'); } catch (e) { o = null; }
  const ok = o && typeof o === 'object' && !Array.isArray(o);
  const beaten = ok && Array.isArray(o.beaten) ? [...new Set(o.beaten.filter(n => Number.isInteger(n) && n >= 1 && n <= CAREER_N))].sort((a, b) => a - b) : [];
  const tutDone = !!(ok && o.tutDone);
  let unlocked = ok && Number.isInteger(o.unlocked) ? Math.min(CAREER_N, Math.max(0, o.unlocked)) : 0;
  unlocked = Math.max(unlocked, tutDone ? 1 : 0, ...beaten.map(n => Math.min(CAREER_N, n + 1)));
  const lost = ok && Array.isArray(o.lost) ? [...new Set(o.lost.filter(n => Number.isInteger(n) && n >= 1 && n <= CAREER_N))] : [];
  const name = ok && typeof o.name === 'string' ? trimName(o.name) : null;
  const c = ok ? meChar(o.ch) || meChar(o.look) : null;   // 예전 저장값: look 'm' → m1, 'f' → f1
  return { unlocked, beaten, lost, tutDone, introSeen: !!(ok && o.introSeen), name, ch: c ? c.id : null, look: c ? c.g : null };
}
export const saveProg = (LS, p) => LS.set(KEY, JSON.stringify({ unlocked: p.unlocked, beaten: p.beaten, lost: p.lost, tutDone: p.tutDone, introSeen: p.introSeen, name: p.name, ch: p.ch, look: p.look }));

const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// 초상: 그림(assets/img/opp/NN.webp). 출시 전: 코드로 그린 기본 실루엣은 sil 그림과 겹쳐 보여서 뺌 (그림을 못 받으면 빈 칸)
export function faceHtml(p, locked = false) {
  return locked ? `<span class="face lk"><img class="sh" alt="" src="${silhouette(p.n)}" loading="lazy"></span>`
    : `<span class="face"><img alt="" src="${portrait(p.n)}" loading="lazy"></span>`;
}
// 그림을 받으면 실루엣 위에 덮고, 못 받으면 그대로 둠
export function wireFaces(root) { root.querySelectorAll('.face img').forEach(im => { const on = () => im.classList.add('vis'); if (im.complete && im.naturalWidth) on(); else { im.addEventListener('load', on, { once: true }); im.addEventListener('error', () => im.remove(), { once: true }); } }); }

const CSS = `
div.car { position: fixed; inset: 0; z-index: 5; overflow-y: auto; overflow-x: hidden; font-family: var(--bc-kr); color: var(--ink);
  background: radial-gradient(ellipse at 28% 30%, rgb(20,36,84), rgb(4,6,12) 70%); }
div.car .sl { position: fixed; top: -10%; bottom: -10%; transform: skewX(-18deg); pointer-events: none; }
div.car .sl.a { left: 58%; width: 9%; background: rgba(61,111,214,.13); } div.car .sl.b { left: 69%; width: 1.2%; background: rgba(61,111,214,.3); }
div.car .in { position: relative; box-sizing: border-box; max-width: 1400px; min-height: 100%; margin: 0 auto; padding: clamp(70px, 9vh, 96px) clamp(18px, 3.6vw, 56px) clamp(18px, 4vh, 40px); display: flex; flex-direction: column; gap: clamp(12px, 2.4vh, 24px); animation: eaIn .4s cubic-bezier(.2,.8,.2,1); }
div.car .kick { display: flex; align-items: center; gap: 10px; font: 800 15px var(--bc-kr); color: var(--dim); }
div.car .kick i { width: 40px; height: 5px; background: var(--hot); transform: skewX(-30deg); flex: none; }
div.car h2 { margin: 6px 0 0; font: italic 900 clamp(40px, 5.4vw, 72px)/.95 var(--bc-kr); letter-spacing: -.06em; transform: skewX(-7deg); padding: .04em .2em 4px 2px; color: #fff; }
div.car .btn { display: inline-flex; align-items: center; justify-content: center; gap: 10px; min-height: 48px; padding: 0 24px; border: 0; background: rgba(255,255,255,.12); color: #fff; font: 800 16px var(--bc-kr); cursor: pointer; clip-path: polygon(12px 0, 100% 0, calc(100% - 12px) 100%, 0 100%); }
div.car .btn:hover { background: rgba(255,255,255,.2); }
div.car .btn.pri { min-height: 64px; padding: 0 40px 0 34px; background: #fff; color: #0a0e18; font: italic 900 26px var(--bc-kr); letter-spacing: -.04em; clip-path: polygon(18px 0, 100% 0, calc(100% - 18px) 100%, 0 100%); }
div.car .btn.pri:hover { background: #eef2fb; }
div.car .btn.pri[disabled] { background: rgba(255,255,255,.14); color: rgba(255,255,255,.45); cursor: default; }
div.car .btn.sm { min-height: 44px; padding: 0 18px; font-size: 15px; }
div.car .btn .ic { width: 20px; height: 20px; flex: none; }
#carLadder .btn.tl { background: rgba(255,255,255,.18); min-height: 48px; padding: 0 20px 0 18px; font-size: 16px; gap: 8px; }
#carLadder .btn.tl:hover { background: rgba(255,255,255,.28); }
div.car .btn.back { position: absolute; left: 32px; bottom: 26px; z-index: 3; min-height: 60px; padding: 0 32px 0 24px; gap: 10px; background: rgba(255,255,255,.18); font: italic 900 22px var(--bc-kr); letter-spacing: -.03em; }
div.car .btn.back .ic { width: 24px; height: 24px; }
div.car .btn.back:hover { background: rgba(255,255,255,.28); }
div.car .btn:focus-visible { outline: 3px solid var(--me-hi); outline-offset: -3px; clip-path: none; }
/* 선수 화면: 한 명씩 */
#carLadder .top { display: flex; align-items: center; gap: 10px 16px; flex-wrap: wrap; }
#carLadder .top h2 { font-size: clamp(30px, 3.4vw, 46px); margin: 0; }
#carLadder .top .cnt { font: 800 15px var(--bc-kr); color: var(--dim); } #carLadder .top .cnt b { font: italic 900 28px/1 var(--bc-num); color: #fff; margin: 0 3px; }
#carLadder .top .sp { flex: 1; }
#carLadder .me { display: inline-flex; align-items: center; gap: 12px; min-height: 56px; max-width: min(360px, 100%); padding: 6px 8px 6px 6px; border: 0; background: rgba(255,255,255,.1); color: #fff; cursor: pointer; clip-path: polygon(10px 0, 100% 0, calc(100% - 10px) 100%, 0 100%); }
#carLadder .me:hover { background: rgba(255,255,255,.2); }
#carLadder .me:focus-visible { outline: 3px solid var(--me-hi); outline-offset: -3px; clip-path: none; }
#carLadder .me .mi { flex: none; width: 44px; height: 44px; margin-left: 6px; border-radius: 8px; object-fit: cover; object-position: 50% 12%; background: #24304f; }
#carLadder .me b { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: italic 900 24px/1.1 var(--bc-kr); letter-spacing: -.03em; padding-right: .1em; }
#carLadder .me .pen { flex: none; display: grid; place-items: center; width: 44px; height: 44px; background: rgba(255,255,255,.14); clip-path: polygon(6px 0, 100% 0, calc(100% - 6px) 100%, 0 100%); }
#carLadder .me:hover .pen { background: var(--me); }
#carLadder .me .pen .ic { width: 20px; height: 20px; }
#carLadder .stage { position: relative; display: grid; grid-template-columns: 56px minmax(0, 5fr) minmax(0, 6fr) 56px; align-items: stretch; gap: clamp(10px, 2vw, 28px); flex: 1; min-height: 0; }
#carLadder .ar { align-self: center; width: 56px; height: 96px; border: 0; background: rgba(255,255,255,.08); color: #fff; font: 900 30px var(--bc-num); cursor: pointer; clip-path: polygon(14px 0, 100% 0, calc(100% - 14px) 100%, 0 100%); }
#carLadder .ar:hover { background: rgba(255,255,255,.18); } #carLadder .ar[disabled] { opacity: .2; cursor: default; }
#carLadder .ar:focus-visible { outline: 3px solid var(--me-hi); outline-offset: -3px; clip-path: none; }
#carLadder .pic { position: relative; aspect-ratio: 4 / 5; max-height: 66vh; justify-self: center; width: 100%; overflow: hidden; background: linear-gradient(180deg, #24304f, #121828); box-shadow: inset 0 -8px 0 var(--me); clip-path: polygon(0 0, 100% 0, 100% calc(100% - 28px), calc(100% - 28px) 100%, 0 100%); }
#carLadder .pic img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: center 18%; }
#carLadder .pic img.sh { opacity: .28; }   /* 실루엣 그림도 얼굴 그림과 같은 자리, 크기 (같은 자세라 공개될 때 겹침. 라켓 끝은 조금 잘려도 됨) */
#carLadder .pic.lk img.sh { opacity: .12; }
#carLadder .pic .q { position: absolute; left: 0; right: 0; top: 38%; text-align: center; font: italic 900 clamp(60px, 8vw, 120px)/1 var(--bc-num); color: rgba(255,255,255,.35); }
#carLadder .pic.won { box-shadow: inset 0 -8px 0 var(--op); }
/* 출시 전 (사용자): 이긴 상대는 완료 도장과 같은 라임색 테두리를 사진 전체에. 방금 이긴 상대면 도장과 같이 나타남 */
#carLadder .pic.won::after { content: ''; position: absolute; inset: 0; z-index: 2; pointer-events: none; border: 5px solid var(--op); clip-path: polygon(0 0, 100% 0, 100% calc(100% - 28px), calc(100% - 28px) 100%, 0 100%); }
#carLadder .pic.won::before { content: ''; position: absolute; right: 0; bottom: 0; z-index: 2; width: 40px; height: 40px; pointer-events: none; background: linear-gradient(135deg, transparent calc(50% - 3.6px), var(--op) calc(50% - 3.6px)); clip-path: polygon(100% 0, 100% 12px, 12px 100%, 0 100%); }
#carLadder.fresh .pic.won::after, #carLadder.fresh .pic.won::before { animation: frameIn .55s cubic-bezier(.2,1.6,.4,1) .35s both; }
@keyframes frameIn { 0% { opacity: 0; } 100% { opacity: 1; } }
#carLadder .no { position: absolute; left: 14px; top: 12px; z-index: 2; font: italic 900 46px/1 var(--bc-num); color: #fff; text-shadow: 0 3px 12px rgba(0,0,0,.7); }
#carLadder .stamp { position: absolute; right: 8%; bottom: 10%; z-index: 3; padding: 6px 22px 6px 18px; border: 5px solid var(--op); color: var(--op); font: italic 900 clamp(34px, 3.6vw, 52px)/1 var(--bc-kr); letter-spacing: -.04em; transform: rotate(-12deg); background: rgba(5,8,16,.55); box-shadow: 0 0 0 3px rgba(5,8,16,.5); }
#carLadder.fresh .stamp { animation: stampIn .55s cubic-bezier(.2,1.6,.4,1) .35s both; }
@keyframes stampIn { 0% { opacity: 0; transform: rotate(-12deg) scale(2.6); } 100% { opacity: 1; transform: rotate(-12deg) scale(1); } }
#carLadder.fresh .pic img.face { animation: faceIn .8s ease-out both; }
@keyframes faceIn { 0% { opacity: 0; filter: brightness(3) saturate(0); } 100% { opacity: 1; filter: none; } }
#carLadder .info { display: flex; flex-direction: column; justify-content: center; gap: clamp(8px, 1.6vh, 14px); min-width: 0; }
#carLadder .tag { align-self: flex-start; padding: 3px 16px 3px 12px; background: var(--hot); color: #fff; font: 900 15px var(--bc-kr); clip-path: polygon(0 0, 100% 0, calc(100% - 8px) 100%, 0 100%); }
#carLadder .tag.won { background: var(--op); color: #0f1b33; } #carLadder .tag.lk { background: rgba(255,255,255,.14); color: var(--dim); }
#carLadder .rank { font: 800 18px var(--bc-kr); color: var(--op); }
#carLadder .nm { margin: 0; font: italic 900 clamp(40px, 5vw, 72px)/1 var(--bc-kr); letter-spacing: -.05em; color: #fff; transform: skewX(-6deg); }
#carLadder .rl { font: 700 18px var(--bc-kr); color: var(--dim); }
#carLadder dl { display: grid; grid-template-columns: auto 1fr; gap: 6px 18px; margin: 4px 0 0; padding: 14px 18px; background: rgba(10,14,26,.7); border-left: 4px solid var(--me); font: 700 17px var(--bc-kr); }
#carLadder dt { color: var(--dim); } #carLadder dd { margin: 0; color: #fff; }
#carLadder dd.qq { color: rgba(255,255,255,.35); }
#carLadder.fresh dl > * { animation: rowIn .35s ease-out both; }
${Array.from({ length: 12 }, (_, i) => `#carLadder.fresh dl > :nth-child(${i + 1}) { animation-delay: ${(0.9 + i * 0.07).toFixed(2)}s; }`).join('\n')}
@keyframes rowIn { 0% { opacity: 0; transform: translateX(-14px); } 100% { opacity: 1; transform: none; } }
#carLadder blockquote { margin: 0; font: italic 800 20px/1.4 var(--bc-kr); color: #fff; }
#carLadder blockquote::before { content: '“'; color: var(--op); margin-right: 4px; } #carLadder blockquote::after { content: '”'; color: var(--op); margin-left: 4px; }
#carLadder .go { display: flex; align-items: center; gap: 14px 18px; flex-wrap: wrap; margin-top: 6px; }
#carLadder .hint { display: flex; align-items: center; gap: 10px; font: 800 15px var(--bc-kr); color: var(--dim); }
#carLadder .hint svg { width: 30px; height: 30px; flex: none; }
#carLadder .hint.arm { color: var(--op); }
/* 두 번 휘두르기 (출시 전, 사용자): 첫 스윙이면 큰 버튼 자체가 라임색으로 바뀌고 한 번 튐. 2.5초 지나거나 누르면 원래대로 */
div.car .btn.pri.armed, div.car .btn.pri.armed:hover { background: #c9e03a; color: #1a2204; animation: carArm .35s cubic-bezier(.2,.8,.2,1); }
@keyframes carArm { 0% { transform: scale(1); } 40% { transform: scale(1.06); } 100% { transform: scale(1); } }
#carLadder .dots { display: flex; justify-content: center; gap: 8px; }
#carLadder .dots button { width: 34px; height: 34px; padding: 0; border: 0; background: rgba(255,255,255,.1); color: rgba(255,255,255,.6); font: italic 800 15px var(--bc-num); cursor: pointer; clip-path: polygon(6px 0, 100% 0, calc(100% - 6px) 100%, 0 100%); }
#carLadder .dots button.won { background: var(--op); color: #0f1b33; } #carLadder .dots button.nx { background: var(--hot); color: #fff; }
#carLadder .dots button.on { outline: 3px solid #fff; outline-offset: -3px; }
@media (max-width: 900px) { #carLadder .in { padding-bottom: 112px; } #carLadder .stage { grid-template-columns: 44px minmax(0, 1fr) 44px; } #carLadder .info { grid-column: 1 / -1; grid-row: 2; } #carLadder .ar { width: 44px; } #carLadder .pic { max-height: 46vh; } }
/* 닉네임 정하기 */
#carName .in { justify-content: center; max-width: 760px; }
#carName label { display: block; margin-top: 26px; font: 800 18px var(--bc-kr); color: #fff; }
#carName label span { margin-left: 8px; font: 700 15px var(--bc-kr); color: rgba(220,228,245,.86); }   /* 안내 글 대비 4.5:1 이상 */
#carName input { display: block; width: 100%; box-sizing: border-box; margin-top: 8px; height: 72px; padding: 0 22px; border: 0; border-left: 6px solid var(--me); background: rgba(16,21,36,.95); color: #fff; font: italic 900 36px var(--bc-kr); letter-spacing: -.03em; outline: none; }
#carName input::placeholder { color: rgba(255,255,255,.6); }
#carName input:focus { border-left-color: var(--op); box-shadow: inset 0 -3px 0 var(--me-hi); }
#carName .lkq { margin: 22px 0 0; font: 800 18px var(--bc-kr); color: #fff; }
/* 내 캐릭터: 남성/여성 칸을 고르면 그 3명이 크게. 고른 칸은 라임 테두리와 체크 */
#carName .lkg { display: flex; gap: 8px; margin-top: 18px; }
#carName .lkg button { min-width: 112px; height: 48px; padding: 0 22px; border: 0; background: rgba(16,21,36,.95); color: rgba(255,255,255,.78); font: italic 900 19px var(--bc-kr); cursor: pointer; box-shadow: inset 0 0 0 2px rgba(255,255,255,.14); clip-path: polygon(8px 0, 100% 0, calc(100% - 8px) 100%, 0 100%); }
#carName .lkg button:hover { color: #fff; }
#carName .lkg button[aria-pressed="true"] { background: #fff; color: #0e1424; box-shadow: none; }
#carName .lkg button:focus-visible { outline: 3px solid var(--me-hi); outline-offset: 2px; clip-path: none; }
#carName .lk { display: grid; grid-template-columns: repeat(3, minmax(0, min(220px, 22vh))); gap: 14px; margin-top: 12px; }
#carName .lk button[hidden] { display: none; }
#carName .lk button { position: relative; display: flex; flex-direction: column; min-width: 0; padding: 0; border: 0; background: rgba(16,21,36,.95); color: rgba(255,255,255,.78); font: 800 14px/1.2 var(--bc-kr); cursor: pointer; box-shadow: inset 0 0 0 2px rgba(255,255,255,.12); overflow: hidden; }
#carName .lk button img { display: block; width: 100%; aspect-ratio: 1; object-fit: cover; object-position: 50% 10%; background: #2c3140; }
#carName .lk button:hover { color: #fff; box-shadow: inset 0 0 0 2px rgba(255,255,255,.4); }
#carName .lk button[aria-checked="true"] { color: #fff; }
#carName .lk button[aria-checked="true"]::before { content: ''; position: absolute; inset: 0; z-index: 1; border: 5px solid var(--op); pointer-events: none; }
#carName .lk button[aria-checked="true"]::after { content: '✓'; position: absolute; z-index: 2; right: 6px; top: 6px; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 50%; background: var(--op); color: #1a2204; font: 900 17px/1 var(--bc-kr); }
#carName .ft .btn[aria-disabled="true"] { background: rgba(255,255,255,.08); color: rgba(255,255,255,.35); box-shadow: none; filter: none; cursor: not-allowed; }
#carName .lk button:focus-visible { outline: 3px solid var(--me-hi); outline-offset: -3px; clip-path: none; }
#carName .err { min-height: 1.5em; margin: 14px 0 0; font: 800 16px var(--bc-kr); color: #ffb4a3; }
#carName .ft { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-top: 8px; }
#carName .in { padding-bottom: 112px; }
@media (max-height: 780px) { #carName .in { gap: 8px; padding-bottom: 92px; } #carName .lkg { margin-top: 8px; } #carName label { margin-top: 12px; } #carName input { height: 60px; font-size: 30px; } }
/* '뒤로'를 선수 화면 '홈으로'와 같은 화면 x 자리에: 이 카드(.in, 가운데 760px)의 왼쪽만큼 빼 줌. 세로는 카드 맨 아래 (내용이 길면 그 밑) */
#carName .btn.back { left: calc(max(32px, (100vw - 1400px) / 2 + 32px) - max(0px, (100vw - 760px) / 2)); }
@media (prefers-reduced-motion: reduce) { div.car .in, #carLadder.fresh *, #carLadder.fresh .stamp, #carLadder.fresh .pic.won::after, #carLadder.fresh .pic.won::before, div.car .btn.pri.armed { animation: none !important; } }
`;
// 라켓 그림 (휘두르기 안내 옆, 12-13 사용자: 폰과 점점점 그림이 뭔지 모르겠다 → 단순한 라켓)
const RACKET = '<svg viewBox="0 0 32 32" aria-hidden="true"><ellipse cx="19" cy="11" rx="8" ry="9.5" transform="rotate(35 19 11)" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M13.5 18.5 5 28" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>';
const ARM_S = 2.5;   // 두 번 휘두르기: 첫 스윙 뒤 이 시간 안에 한 번 더

// G: { LS, onPick(p) 이 상대와 경기(대사부터), onFree() 홈으로, startTutorial(done, skip), playIntro(done) 첫 이야기, need(f) 라켓 없으면 QR 창, onName(이름), now() 초 }
export function makeCareer(G) {
  if (!document.getElementById('carCss')) { const st = document.createElement('style'); st.id = 'carCss'; st.textContent = CSS; document.head.append(st); }
  let prog = loadProg(G.LS);
  const save = () => saveProg(G.LS, prog);
  const mk = (id, label) => { const e = document.createElement('div'); e.id = id; e.className = 'car hidden'; e.setAttribute('role', 'dialog'); e.setAttribute('aria-modal', 'true'); e.setAttribute('aria-label', label); document.body.append(e); return e; };
  const ladder = mk('carLadder', '스토리 모드'), nameEl = mk('carName', '닉네임');
  const isBeaten = n => prog.beaten.includes(n), isOpen = n => n <= prog.unlocked;
  const myName = () => prog.name || '나';
  const target = () => { if (!prog.tutDone) return 1; for (let n = 1; n <= CAREER_N; n++) if (isOpen(n) && !isBeaten(n)) return n; return CAREER_N; };   // 지금 깨야 할 상대 (다 깼으면 마지막)
  let cur = 1, fresh = 0, armAt = -1;
  const now = () => (G.now ? G.now() : performance.now() / 1000);
  // 이 선수 화면에서 휘두르기(또는 큰 버튼)가 하는 일: 아직 못 이긴 열린 상대 → 대결, 이긴 상대 → 다음 선수로 (12-13 사용자)
  function mainAct(n = cur) {
    if (!prog.tutDone && n === 1) return { a: 'tut', label: '튜토리얼 시작' };
    if (isOpen(n) && !isBeaten(n)) return { a: 'fight', label: prog.lost.includes(n) ? '다시 대결' : '대결하기' };
    if (isBeaten(n)) return n < CAREER_N ? { a: 'next', label: '다음 선수' } : { a: 'again', label: '다시 대결' };
    return { a: null, label: '앞 선수를 먼저 이겨요' };
  }
  // 내 닉네임 줄 (출시 전 사용자): 내 사진 + 닉네임 크게 + 연필. 줄 전체가 버튼 → 닉네임 카드
  function meBtn() {
    const im = meImg(prog.ch);
    return `<button type="button" class="me" data-a="name" aria-label="닉네임 바꾸기" aria-describedby="carMeN">${im ? `<img class="mi" alt="" src="${esc(im)}">` : '<span class="mi"></span>'}<b id="carMeN">${esc(prog.name || '닉네임 없음')}</b><span class="pen">${IC_PEN}</span></button>`;
  }
  function renderLadder() {
    const p = persona(cur), won = isBeaten(cur), open = isOpen(cur), mine = open && !won, m = mainAct();
    const tag = won ? '<span class="tag won">완료</span>' : mine ? '<span class="tag">다음 상대</span>' : '<span class="tag lk">잠김</span>';
    const pic = won ? `<img class="face" alt="" src="${portrait(cur)}"><span class="stamp">완료</span>` : `<img class="sh" alt="" src="${silhouette(cur)}"><span class="q">?</span>`;
    const row = (k, v) => `<dt>${k}</dt><dd${won ? '' : ' class="qq"'}>${won ? esc(v) : '???'}</dd>`;
    const sub = !prog.tutDone && cur === 1 ? '처음이면 치는 법부터 익혀요' : '';
    ladder.innerHTML = `<div class="sl a"></div><div class="sl b"></div><div class="in">
      <div class="top"><h2>스토리 모드</h2><span class="cnt">이긴 상대<b>${prog.beaten.length}</b>/ ${CAREER_N}</span><span class="sp"></span>
        <button type="button" class="btn sm tl" data-a="tut">${IC_HELP}튜토리얼</button>${meBtn()}</div>
      <button type="button" class="btn back" data-a="free">${IC_BACK}홈으로</button>
      <div class="stage">
        <button type="button" class="ar" data-a="prev" aria-label="이전 선수"${cur > 1 ? '' : ' disabled'}>‹</button>
        <div class="pic${won ? ' won' : open ? '' : ' lk'}"><span class="no">${cur}</span>${pic}</div>
        <div class="info">${tag}<span class="rank">${esc(p.rank)}</span>
          <h3 class="nm">${won ? esc(p.name) : '???'}</h3>
          ${won ? `<span class="rl">${esc(p.role)}</span>` : ''}
          <dl>${row('나이', `${p.age}세`)}${row('직업', p.job)}${row('성격', p.trait)}${row('키', `${p.cm}cm`)}${row('몸무게', `${p.kg}kg`)}${row('주특기', p.best)}</dl>
          ${won ? `<blockquote>${esc(p.quote)}</blockquote>` : ''}
          <div class="go"><button type="button" class="btn pri" data-a="main"${m.a ? '' : ' disabled'}>${m.label}</button>
            ${m.a ? `<span class="hint">${RACKET}<span>누르거나 라켓을 두 번 휘두르세요</span></span>` : ''}${sub ? `<span class="hint">${esc(sub)}</span>` : ''}${won ? '<button type="button" class="btn sm" data-a="again">다시 대결</button>' : ''}</div>
        </div>
        <button type="button" class="ar" data-a="nextp" aria-label="다음 선수"${cur < CAREER_N ? '' : ' disabled'}>›</button>
      </div>
      <div class="dots" role="group" aria-label="선수 번호">${Array.from({ length: CAREER_N }, (_, i) => i + 1).map(n => `<button type="button" data-n="${n}" class="${isBeaten(n) ? 'won' : isOpen(n) ? 'nx' : ''}${n === cur ? ' on' : ''}" aria-label="${n}번${isBeaten(n) ? ', 완료' : isOpen(n) ? ', 다음 상대' : ', 잠김'}">${n}</button>`).join('')}</div></div>`;
    ladder.classList.toggle('fresh', fresh === cur);
    armAt = -1;
  }
  ladder.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (armAt >= 0) disarm();
    if (b.dataset.n) { go(+b.dataset.n); return; }
    act(b.dataset.a);
  });
  document.addEventListener('keydown', e => { if (ladder.classList.contains('hidden') || e.repeat || /INPUT|TEXTAREA/.test((e.target && e.target.tagName) || '')) return; if (e.key === 'ArrowLeft') { go(cur - 1); e.preventDefault(); } else if (e.key === 'ArrowRight') { go(cur + 1); e.preventDefault(); } });   // 잠긴 선수에선 큰 버튼이 꺼져 포커스가 빠지므로 문서 전체에서 받음
  function go(n) { n = Math.max(1, Math.min(CAREER_N, n)); if (n === cur) return; cur = n; fresh = 0; renderLadder(); const b = ladder.querySelector('[data-a="main"]'); if (b) b.focus({ preventScroll: true }); }
  // 버튼. 경기, 튜토리얼로 가는 것은 라켓부터: 없으면 QR 창(G.need), 연결되면 이어서 (12-13 사용자: QR은 대결 시작할 때)
  function act(a) {
    if (a === 'main') a = mainAct().a;
    if (!a) return;
    if (a === 'prev') { go(cur - 1); return; }
    if (a === 'nextp' || a === 'next') { go(cur + 1); return; }
    if (a === 'free') { hideLadder(); G.onFree(); return; }
    if (a === 'name') { showName(showLadder, 'ladder'); return; }
    if (G.need && G.need(() => { if (!ladder.classList.contains('hidden')) act(a); })) return;
    if (a === 'fight' || a === 'again') { pick(persona(cur)); return; }
    if (a === 'tut') { hideLadder(); if (!(G.startTutorial && G.startTutorial(tutDone, tutDone))) tutDone(); }   // 튜토리얼이 아직 없으면 끝낸 것으로
  }
  // 라켓 스윙 (game3d.js onSwing): 선수 화면이 떠 있으면 두 번 휘두르기 = 큰 버튼. true면 스윙은 여기서 끝
  function swing() {
    if (ladder.classList.contains('hidden')) return false;
    const m = mainAct(); if (!m.a) return true;
    const t = now(), h = ladder.querySelector('.hint');
    if (armAt >= 0 && t - armAt >= 0.25 && t - armAt <= ARM_S) { disarm(); act('main'); return true; }
    armAt = t; if (h) { h.classList.add('arm'); h.lastElementChild.textContent = `한 번 더 휘두르면 ${m.label}`; }
    const mb = ladder.querySelector('[data-a="main"]'); if (mb) { mb.classList.remove('armed'); void mb.offsetWidth; mb.classList.add('armed'); }   // 첫 스윙: 큰 버튼이 라임색으로 (다시 휘두르면 튀는 움직임도 다시)
    setTimeout(() => { if (armAt === t) disarm(); }, ARM_S * 1000);
    return true;
  }
  function disarm() {   // 두 번 휘두르기 표시를 원래대로 (시간이 지나거나, 두 번째 스윙, 버튼을 누름)
    armAt = -1;
    const h2 = ladder.querySelector('.hint'); if (h2) { h2.classList.remove('arm'); h2.lastElementChild.textContent = '누르거나 라켓을 두 번 휘두르세요'; }
    const mb = ladder.querySelector('[data-a="main"]'); if (mb) mb.classList.remove('armed');
  }
  function tutDone() {   // 튜토리얼을 마치거나 건너뜀 → 1번 열림, 선수 화면 (12-13 사용자: 바로 경기로 가지 말고 스토리 화면에서 만나러 감)
    prog.tutDone = true; prog.unlocked = Math.max(prog.unlocked, 1); save();
    showLadder();
  }
  // opt.fresh: 방금 이긴 선수 → 그 선수 화면에서 완료 도장과 정보 공개
  function showLadder(opt) {
    prog = loadProg(G.LS);
    fresh = opt && opt.fresh ? opt.fresh : 0;
    cur = fresh || (opt && opt.n) || target();
    renderLadder(); nameEl.classList.add('hidden'); ladder.classList.remove('hidden'); ladder.scrollTop = 0;
  }
  function hideLadder() { ladder.classList.add('hidden'); }
  // 스토리 모드로 들어옴 (12-13 사용자): 닉네임 → 라켓 줍는 이야기(라켓 없이) → 튜토리얼(라켓 연결) → 선수 화면 → 박만석
  function enter() {
    prog = loadProg(G.LS);
    if (prog.name === null) showName(enter);
    else if (!prog.introSeen) { prog.introSeen = true; save(); hideAll(); G.playIntro(() => { if (!prog.tutDone) { showLadder(); act('tut'); } else showLadder(); }); }
    else showLadder();
  }
  // 닉네임 (12-13 사용자): 한글 10자, 영어 20자까지, 특수 기호 없이. 내 캐릭터(6명)를 고르고 '다음'
  // back: '뒤로' 버튼이 갈 곳 ('ladder' 선수 화면 | 'home' 홈). 출시 전: 닉네임 화면에 나가는 길이 없었음
  function showName(then, back = 'home') {
    nameEl.innerHTML = `<div class="sl a"></div><div class="sl b"></div><div class="in"><h2>캐릭터 만들기</h2>
      <div class="lkg"><button type="button" data-g="m" aria-pressed="false">남성</button><button type="button" data-g="f" aria-pressed="false">여성</button></div><div class="lk" role="radiogroup" aria-label="내 캐릭터">${ME_CHARS.map(c => `<button type="button" role="radio" data-k="${c.id}" data-g="${c.g}" aria-label="${c.g === 'm' ? '남자' : '여자'} ${c.id.slice(1)}"><img alt="" src="${esc(meImg(c.id))}"></button>`).join('')}</div>
      <label for="carNameIn">닉네임 <span>한글 10자, 영문 20자까지 (특수 기호 없이, 띄어쓰기 가능)</span></label><input id="carNameIn" maxlength="${NAME_UNITS}" autocomplete="off" spellcheck="false" placeholder="닉네임">
      <p class="err" role="alert"></p><div class="ft"><button type="button" class="btn pri" data-a="ok">다음</button></div><button type="button" class="btn back" data-a="back">${IC_BACK}뒤로</button></div>`;
    const inp = nameEl.querySelector('input'), err = nameEl.querySelector('.err'); inp.value = prog.name || '';
    let look = prog.ch;
    const marks = () => nameEl.querySelectorAll('.lk button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.k === look)));
    nameEl.querySelectorAll('.lk button').forEach(b => b.addEventListener('click', () => { look = b.dataset.k; marks(); if (err.textContent.includes('캐릭터')) err.textContent = ''; })); marks();
    // 12-13 사용자: 남성/여성 칸을 눌러 그 성별 3명만 크게 보여 줌 (고른 캐릭터는 칸을 바꿔도 그대로)
    let gsel = (meChar(look) || {}).g || 'm';
    const showG = () => { nameEl.querySelectorAll('.lkg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.g === gsel))); nameEl.querySelectorAll('.lk button').forEach(b => { b.hidden = b.dataset.g !== gsel; }); };
    nameEl.querySelectorAll('.lkg button').forEach(b => b.addEventListener('click', () => { gsel = b.dataset.g; showG(); })); showG();
    const check = v => !look ? '캐릭터를 골라 주세요' : !v ? '닉네임을 적어 주세요' : nameBad(v) ? '한글, 영문, 숫자만 쓸 수 있어요' : nameUnits(v) > NAME_UNITS ? '조금 짧게 해 주세요 (한글 10자, 영문 20자까지)' : '';
    inp.addEventListener('input', () => { const v = inp.value.trim().replace(/\s+/g, ' '); err.textContent = v && (nameBad(v) || nameUnits(v) > NAME_UNITS) ? check(v) : ''; });
    const ok = () => { const v = inp.value.trim().replace(/\s+/g, ' '), e = check(v); if (e) { err.textContent = e; (e.includes('캐릭터') ? nameEl.querySelector('.lk button:not([hidden])') : inp).focus(); return; } prog.name = v; prog.ch = look; prog.look = meChar(look).g; save(); G.onName && G.onName(prog.name); then(); };   // 이름 카드는 then이 닫음
    // 12-13 사용자: 닉네임과 캐릭터가 다 되기 전엔 '다음'이 눌리지 않을 것처럼 흐리게 (눌러도 무엇이 빠졌는지 안내)
    const okBtn = nameEl.querySelector('[data-a="ok"]'), updOk = () => okBtn.setAttribute('aria-disabled', String(!!check(inp.value.trim().replace(/\s+/g, ' '))));
    inp.addEventListener('input', updOk); nameEl.querySelectorAll('.lk button').forEach(b => b.addEventListener('click', updOk)); updOk();
    okBtn.addEventListener('click', ok);
    nameEl.querySelector('[data-a="back"]').addEventListener('click', () => { if (back === 'ladder') showLadder(); else { hideAll(); G.onFree(); } });
    inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); ok(); } });
    ladder.classList.add('hidden'); nameEl.classList.remove('hidden');
    setTimeout(() => (nameEl.querySelector('.lkg [aria-pressed="true"]') || inp).focus(), 30);   // 캐릭터를 먼저 고름
  }
  function pick(p) {
    if (!p || !isOpen(p.n)) { showLadder(); return; }
    hideAll(); G.onPick(p);
  }
  function hideAll() { ladder.classList.add('hidden'); nameEl.classList.add('hidden'); }

  // 경기가 끝남: 이기면 저장하고 다음 상대를 엶, 지면 '진 적 있음'(다음엔 again 대사). 결과 화면에 넘길 정보
  function finish(n, win) {
    const p = persona(n), nx = persona(n + 1);
    const fresh1 = win && !isBeaten(n);
    if (win) { if (!prog.beaten.includes(n)) prog.beaten.push(n); prog.beaten.sort((a, b) => a - b); prog.unlocked = Math.max(prog.unlocked, Math.min(CAREER_N, n + 1)); }
    else if (!prog.lost.includes(n)) prog.lost.push(n);
    save();
    return { win, n, of: CAREER_N, name: p.name, rank: p.rank, role: p.role, quote: p.quote, img: portrait(n), learn: p.learn, fresh: fresh1, next: win && nx ? { n: nx.n, rank: nx.rank } : null, last: win && !nx, all: prog.beaten.length };
  }
  return {
    get prog() { return prog; }, myName, meImg: () => meImg(prog.ch), enter, showLadder, hideLadder, showName, pick, finish, hideAll, act, swing,
    tutMark: () => { prog.tutDone = true; prog.unlocked = Math.max(prog.unlocked, 1); save(); },
    lostTo: n => prog.lost.includes(n) && !isBeaten(n),
    met: n => prog.lost.includes(n) || isBeaten(n),   // 얼굴을 이미 본 상대 (대사에서 실루엣 없이)
    ladderEl: ladder, nameEl,
    cur: () => cur || 1, ladderOn: () => !ladder.classList.contains('hidden'), nameOn: () => !nameEl.classList.contains('hidden'),
    reload: () => { prog = loadProg(G.LS); },
  };
}
