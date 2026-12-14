// 온라인 대전(노트북 두 대) 메시지: 방 코드, 받은 메시지 검사·범위 제한.
//   상대 노트북이 보낸 값은 믿지 않음 — 종류·범위·길이를 모두 확인하고, 글은 textContent로만 씀(HTML 금지)

// 방 코드: 헷갈리는 글자(0·O·1·I·L) 뺀 대문자·숫자 5자리
export const ROOM_ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_LEN = 5;
export const ROOM_PREFIX = 'phonminton-v1-room-';   // PeerJS 서버에서 다른 앱 ID와 겹치지 않게
export function makeCode(rnd = Math.random) { let s = ''; for (let i = 0; i < ROOM_LEN; i++) s += ROOM_ALPHA[Math.floor(rnd() * ROOM_ALPHA.length) % ROOM_ALPHA.length]; return s; }
// 사용자가 친 코드: 소문자·공백·하이픈 허용, 헷갈리는 글자는 비슷한 글자로 (O→0은 없으니 0→O 대신 그대로 거절)
export function normCode(t) {
  const s = String(t ?? '').toUpperCase().replace(/[\s-]/g, '');
  return s.length === ROOM_LEN && [...s].every(c => ROOM_ALPHA.includes(c)) ? s : null;
}
export const roomPeerId = code => ROOM_PREFIX + code;

// ---- 값 검사 ----
export const num = (v, lo, hi, d = 0) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
export const numOrNull = (v, lo, hi) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);
export const int = (v, lo, hi, d = 0) => Math.round(num(v, lo, hi, d));
export const str = (v, max, d = '') => (typeof v === 'string' ? v.slice(0, max) : d);
export const oneOf = (v, list, d = null) => (list.includes(v) ? v : d);
export const bool = v => v === true || v === 1;
const SIDES = ['me', 'ai'];
export const side = (v, d = null) => oneOf(v, SIDES, d);

// 폰 스윙 정보(meta): 짧은 이름의 숫자·참거짓·짧은 글만 40개까지
export function cleanMeta(m) {
  const o = {};
  if (!m || typeof m !== 'object' || Array.isArray(m)) return o;
  let n = 0;
  for (const k of Object.keys(m)) {
    if (n >= 40) break;
    if (!/^[A-Za-z][A-Za-z0-9_]{0,15}$/.test(k) || k === 't' || k === '__proto__') continue;
    const v = m[k];
    if (typeof v === 'number' && isFinite(v)) o[k] = Math.min(1e7, Math.max(-1e7, v));
    else if (typeof v === 'boolean' || v === null) o[k] = v;
    else if (typeof v === 'string') o[k] = v.slice(0, 24);
    else continue;
    n++;
  }
  return o;
}

// 손님 → 방장: 스윙 (vg = 손님 화면이 그때 보여 주던 경기 시각)
export function cleanSwing(m) {
  return {
    s: oneOf(m.s, ['weak', 'mid', 'strong'], 'mid'), d: oneOf(m.d, ['up', 'down'], 'down'), h: oneOf(m.h, ['left', 'center', 'right'], 'center'),
    vg: numOrNull(m.vg, -1, 1e7), kb: bool(m.kb), m: cleanMeta(m.m),
  };
}

// 방장 → 손님: 경기 장면 한 장 (셔틀·두 선수)
export const ST = ['serveMe', 'serveAI', 'toMe', 'toAI', 'landing', 'dead', 'over'];
export const HIT_KINDS = ['over', 'back', 'drive', 'under', 'serve'];
const P = (v, lo = -40, hi = 55) => num(v, lo, hi, 0);
const pt3 = a => (Array.isArray(a) && a.length === 3 ? { x: P(a[0]), y: num(a[1], -1, 30, 0), z: P(a[2], -20, 20) } : null);
function cleanPose(o, g) {
  o = o && typeof o === 'object' ? o : {};
  const T = v => numOrNull(v, g - 60, g + 60);
  const d = Array.isArray(o.d) && o.d.length === 6 ? { t0: T(o.d[0]) ?? g, sx: P(o.d[1]), sz: P(o.d[2]), dx: num(o.d[3], -5, 5), dz: num(o.d[4], -5, 5), dist: num(o.d[5], 0, 6) } : null;
  return { x: P(o.x), z: P(o.z, -20, 20), tx: P(o.tx), tz: P(o.tz, -20, 20), w: bool(o.w), c: T(o.c), k: oneOf(o.k, HIT_KINDS, null), h: pt3(o.h), d, l: T(o.l) };
}
export function cleanSnap(m) {
  const g = num(m.g, 0, 1e7, 0);
  const s = Array.isArray(m.sh) && m.sh.length === 6 ? m.sh : [];
  return {
    g, n: int(m.n, 0, 1e9), st: oneOf(m.st, ST, 'dead'), run: bool(m.run), pz: bool(m.pz),
    sh: { x: P(s[0]), y: num(s[1], -1, 40, 0), z: P(s[2], -20, 20), vx: num(s[3], -150, 150), vy: num(s[4], -150, 150), vz: num(s[5], -150, 150) },
    id: numOrNull(m.id, g - 60, g + 60), le: numOrNull(m.le, g - 60, g + 60), ou: numOrNull(m.ou, g - 60, g + 60), rd: bool(m.rd), ls: side(m.ls, 'me'), ss: m.ss === -1 ? -1 : 1,
    me: cleanPose(m.me, g), ai: cleanPose(m.ai, g),
    fa: Array.isArray(m.fa) && m.fa.length === 2 ? [num(m.fa[0], 0, 1, 1), num(m.fa[1], 0, 1, 1)] : null,
  };
}

// 점수판
export function cleanScore(m, diffKeys) {
  const mg = Array.isArray(m.mg) ? m.mg.slice(0, 3).map(a => [int(a && a[0], 0, 99), int(a && a[1], 0, 99)]) : [];
  return {
    s: [int(m.s && m.s[0], 0, 99), int(m.s && m.s[1], 0, 99)], gm: [int(m.gm && m.gm[0], 0, 3), int(m.gm && m.gm[1], 0, 3)],
    sv: side(m.sv, 'me'), mg, r: int(m.r, 0, 9999), ng: oneOf(m.ng, ['game', 'match'], false), ov: bool(m.ov), df: oneOf(m.df, diffKeys, null),
  };
}

// 스토리 모드 상대 (경기장 → 라켓): { t:'opp', on, n, of, name } → 라켓 위쪽에 'vs 박만석 (1/10)'. 이름은 짧은 글로만 (textContent)
export const cleanOpp = m => {
  if (!m || typeof m !== 'object' || m.t !== 'opp') return null;
  if (m.on !== true) return { on: false };
  const name = str(m.name, 12).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim();
  const of = int(m.of, 1, 20, 10);
  return name ? { on: true, n: int(m.n, 1, of, 1), of, name } : { on: false };
};
export const oppText = o => (o && o.on ? `vs ${o.name} (${o.n}/${o.of})` : '');
// 스토리 모드 대사 (경기장 → 라켓): { t:'line', on, who: 'op'|'me'|'nar', name, t: 대사, i, n } → 라켓에 지금 대사를 크게 (textContent로만)
//   라켓 → 경기장: { t:'lineSkip' } 장면 건너뛰기 (넘기기는 보통 스윙)
const LINE_CUT = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;
export const cleanLine = m => {
  if (!m || typeof m !== 'object' || m.t !== 'line') return null;
  if (m.on !== true) return { on: false };
  const t = str(m.text, 160).replace(LINE_CUT, ' ').trim(); if (!t) return { on: false };
  const n = int(m.n, 1, 99, 1);
  return { on: true, who: oneOf(m.who, ['op', 'me', 'nar'], 'nar'), name: str(m.name, 12).replace(LINE_CUT, '').trim(), text: t, i: int(m.i, 1, n, 1), n };
};
export const cleanLineSkip = m => !!(m && typeof m === 'object' && m.t === 'lineSkip');

// 자막(showToast) 인자
export function cleanToast(a) {
  if (!Array.isArray(a)) return null;
  const o = a[4] && typeof a[4] === 'object' ? a[4] : {};
  const opt = {};
  if (o.k === null || typeof o.k === 'string') opt.k = o.k === null ? null : o.k.slice(0, 20);
  if (typeof o.en === 'string') opt.en = o.en.slice(0, 20);
  if (typeof o.unit === 'string') opt.unit = o.unit.slice(0, 8);
  if (side(o.who)) opt.who = o.who;
  if (o.hot) opt.hot = true;
  if (typeof o.prev === 'number') opt.prev = int(o.prev, 0, 999);
  return [str(a[0], 40), null, typeof a[2] === 'string' ? a[2].slice(0, 60) : undefined, num(a[3], 0.2, 5, 1.6), opt];
}
export const cleanSet = r => (r && typeof r === 'object' ? { winner: side(r.winner, 'me'), me: int(r.me, 0, 99), ai: int(r.ai, 0, 99), gme: int(r.gme, 0, 3), gai: int(r.gai, 0, 3), n: int(r.n, 1, 3, 1) } : null);
// srv: 다음 서브를 넣는 선수 (점수 알림 띠 안의 'P1 서브' 줄, 서브 띠 {t:'ui', f:'srv'}에도 같은 검사를 씀)
export const cleanPt = d => (d && typeof d === 'object' ? { me: int(d.me, 0, 99), ai: int(d.ai, 0, 99), who: oneOf(d.who, ['me', 'ai'], 'me'), by: oneOf(d.by, ['me', 'ai'], null), why: oneOf(d.why, ['in', 'out', 'net', 'fault'], 'in'), rl: str(d.rl, 40) } : null);   // 득점 카드 (12-13)
export const cleanFlash = f => (f && typeof f === 'object' ? { me: int(f.me, 0, 99), ai: int(f.ai, 0, 99), gold: bool(f.gold), pt: oneOf(f.pt, ['gp', 'mp'], null), who: oneOf(f.who, ['me', 'ai'], 'me'), srv: oneOf(f.srv, ['me', 'ai'], null) } : null);

// 결과 화면: 이름·기술 이름·난이도 목록은 손님 쪽 것을 씀. 숫자만 받음
export function cleanResult(d, techKeys) {
  if (!d || typeof d !== 'object') return null;
  const st = d.stats && typeof d.stats === 'object' ? d.stats : {};
  const techs = {}; if (st.techs && typeof st.techs === 'object') for (const k of techKeys) if (typeof st.techs[k] === 'number') techs[k] = int(st.techs[k], 0, 9999);
  const pp = s => { const q = st.p && st.p[s] && typeof st.p[s] === 'object' ? st.p[s] : {}; return { hits: int(q.hits, 0, 9999), misses: int(q.misses, 0, 9999), maxSpeed: num(q.maxSpeed, 0, 999) }; };
  const games = Array.isArray(d.games) ? d.games.slice(0, 3).map(a => [int(a && a[0], 0, 99), int(a && a[1], 0, 99)]) : [];
  return {
    winner: side(d.winner, 'me'), games,
    stats: { games, hits: int(st.hits, 0, 99999), misses: int(st.misses, 0, 99999), rally: 0, longest: int(st.longest, 0, 9999), maxSpeed: num(st.maxSpeed, 0, 999), techs, p: { me: pp('me'), ai: pp('ai') } },
  };
}

// ---- 글자 채팅 (온라인 대전만) ----
//   노트북끼리·라켓 → 노트북: { t:'chat', k:'text', v:'글' } · { t:'chat', k:'emo', v: 이모지 번호 }
//   글은 제어문자·방향 바꾸는 보이지 않는 문자를 빼고 40자(코드 포인트 기준)까지. 이모지는 아래 목록의 번호로만 주고받음
export const CHAT_MAX = 40;
export const CHAT_EMO = ['👍', '👎', '😄', '😢', '😠', '😮'];   // 굿, 배드, 웃음, 슬픔, 화남, 놀람
export const CHAT_EMO_NAME = ['좋아요', '별로예요', '웃음', '슬픔', '화남', '놀람'];
// 빠른 말: 라켓 화면 버튼과 같은 목록, 같은 순서 (js/phone.js CHAT_QUICK). 경기장 빠른 말 버튼(chat.js)도 이 순서. 받는 쪽은 목록과 상관없이 글(cleanChat)로 받음
export const CHAT_QUICK = ['좋은 경기!', '파이팅!', '나이스!', '아깝다', '미안!', 'ㅋㅋㅋ', '잠깐만', '한 판 더?'];   // 경기 흐름 순서
// 경기장 화면 → 라켓 채팅 켬/끔 {t:'chatOn', on, mode}: mode = 'onl' 온라인 | 'ai' 컴퓨터와 | '2p' 한 화면 2인 (각 라켓에)
export const CHAT_MODES = ['onl', 'ai', '2p'];
export const chatMode = v => oneOf(v, CHAT_MODES, 'onl');   // 받는 쪽 검사: 모르는 값이면 온라인으로
export function chatText(v) {
  if (typeof v !== 'string') return '';
  const s = v.slice(0, 400).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff\ufff9-\ufffb]/g, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(s).slice(0, CHAT_MAX).join('').trim();
}
export function cleanChat(m) {
  if (!m || typeof m !== 'object') return null;
  if (m.k === 'emo') { const i = m.v; return Number.isInteger(i) && i >= 0 && i < CHAT_EMO.length ? { k: 'emo', v: i } : null; }
  if (m.k === 'text') { const v = chatText(m.v); return v ? { k: 'text', v } : null; }
  return null;
}
// 보내는 빈도 제한: 사이가 gap(ms) 넘게, win(ms) 동안 n개까지. ok()가 true면 하나 쓴 것으로 셈
export function makeLimiter(gap = 1000, n = 5, win = 10000) {
  const at = [];
  return {
    ok(now = Date.now()) {
      while (at.length && now - at[0] > win) at.shift();
      if ((at.length && now - at[at.length - 1] < gap) || at.length >= n) return false;
      at.push(now); return true;
    },
  };
}
// 타구 속도(km/h): 정수 0~500만
export const kmhOf = v => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 500 ? Math.round(v) : null);

// ---- 라켓 시험 (경기장 화면 → 라켓): 공마다 할 일 카드와 스윙마다 맞았는지 ----
//   { t:'drill', k:'intro' } 시작 안내 · { t:'drill', k:'card', n, N, side, ou, pw, tech, dir } 이번 공 · { t:'drill', k:'fb', n, N, r, ok:{ hit, ou, side, dir, pw } } 방금 스윙
//   { t:'drill', k:'end' } 끝(결과는 경기장 화면) · { t:'drill', k:'off' } 닫기. 글은 보내지 않음: 받는 쪽이 아래 정해진 말(drillText)로 만듦
export const DRILL_K = ['intro', 'card', 'fb', 'end', 'off'];
export const DRILL_SIDE = ['fore', 'back'], DRILL_OU = ['over', 'under'], DRILL_PW = ['weak', 'mid', 'strong'], DRILL_DIR = ['cross', 'center', 'straight'];
export const DRILL_TECH = { over: ['smash', 'clear', 'drop'], under: ['lift', 'hairpin'] };   // 오버 공엔 오버 기술만, 언더 공엔 언더 기술만
export const DRILL_R = ['hit', 'early', 'late', 'miss'];
export const DRILL_NAME = {
  side: { fore: '포핸드', back: '백핸드' }, ou: { over: '오버', under: '언더' }, pw: { weak: '약하게', mid: '중간 세기', strong: '강하게' },
  pwS: { weak: '약', mid: '중', strong: '강' }, tech: { smash: '스매시', clear: '클리어', drop: '드롭', lift: '리프트', hairpin: '헤어핀' },
  dir: { cross: '크로스', center: '가운데', straight: '직선' }, when: { cross: '일찍', center: '제때', straight: '늦게' },
};
const drillNo = (v, hi) => (Number.isInteger(v) && v >= 1 && v <= hi ? v : null);
const tri = v => (v === true ? true : v === false ? false : null);
export function cleanDrill(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m) || m.t !== 'drill') return null;
  const k = oneOf(m.k, DRILL_K);
  if (!k) return null;
  if (k === 'intro' || k === 'end' || k === 'off') return { t: 'drill', k };
  const N = drillNo(m.N, 99), n = N && drillNo(m.n, N);
  if (!n) return null;
  if (k === 'card') {
    const side = oneOf(m.side, DRILL_SIDE), ou = oneOf(m.ou, DRILL_OU), pw = oneOf(m.pw, DRILL_PW), dir = oneOf(m.dir, DRILL_DIR);
    const tech = ou ? oneOf(m.tech, DRILL_TECH[ou]) : null;
    return side && ou && pw && dir && tech ? { t: 'drill', k, n, N, side, ou, pw, tech, dir } : null;
  }
  const r = oneOf(m.r, DRILL_R), o = m.ok && typeof m.ok === 'object' && !Array.isArray(m.ok) ? m.ok : null;
  if (!r || !o) return null;
  return { t: 'drill', k, n, N, r, ok: { hit: r === 'hit', ou: tri(o.ou), side: tri(o.side), dir: r === 'hit' ? tri(o.dir) : null, pw: tri(o.pw) } };
}
// 카드 글: head '포핸드 오버', how '강하게', tech '스매시', dir '크로스', when '일찍', line '포핸드 오버로 강하게, 크로스(일찍)'
export function drillText(c) {
  const N = DRILL_NAME, head = `${N.side[c.side]} ${N.ou[c.ou]}`;
  return { head, how: N.pw[c.pw], tech: N.tech[c.tech], dir: N.dir[c.dir], when: N.when[c.dir], line: `${head}로 ${N.pw[c.pw]}, ${N.dir[c.dir]}(${N.when[c.dir]})` };
}

// ---- 튜토리얼 (처음 하는 사람, js/badminton/tutorial.js → 라켓 js/phone-tut.js) ----
//   경기장 → 라켓: { t:'tut', k:'card', l, L, ph, ask, ok, need, n, more } 지금 단계 · { t:'tut', k:'fb', l, L, good, why, ok, need, n, more } 방금 스윙
//     { t:'tut', k:'end', done, pass } 끝(done: 끝까지 함, pass: 통과한 단계 수) · { t:'tut', k:'off' } 닫기
//     ph: 'ex' 설명(휘두르면 시작) | 'demo' 보기만 | 'go' 공 받기 | 'pass' 통과. 글은 보내지 않음: 받는 쪽이 아래 정해진 말로 만듦
//   라켓 → 경기장: { t:'tut', k:'skip' } 건너뛰기(라켓에서 한 번 더 물어본 뒤) · { t:'tut', k:'next' } 다음 단계로(8번 넘게 못 했을 때만 받음)
export const TUT_K = ['card', 'fb', 'end', 'off'];
export const TUT_PH = ['ex', 'demo', 'go', 'pass'];
export const TUT_IDS = ['ready', 'serve', 'clear', 'drop', 'smash', 'hairpin', 'lift', 'dir'];
//   name: 단계 이름, line: 한 줄 설명, go: 공 받을 때 한 줄
export const TUT_L = {
  ready: { name: '준비', line: '손잡이 쪽을 라켓처럼 쥐고 경기장 화면을 보고 서요', go: '가볍게 두 번 휘둘러 보세요' },
  serve: { name: '서브', line: '살짝 툭 치면 숏 서브, 크게 올리면 롱 서브', go: '화면에 뜬 서브를 넣어요' },
  clear: { name: '클리어', line: '원 색을 봐요. 초록 원은 머리 위에서, 주황 원은 아래에서 쳐요. 초록 원에서 크게 휘둘러 멀리 보내요', go: '초록 원에서 크게' },
  drop: { name: '드롭', line: '초록 원에서 힘을 빼고 살짝 쳐서 네트 앞에 떨어뜨려요', go: '초록 원에서 살짝' },
  smash: { name: '스매시', line: '초록 원에서 위에서 아래로 세게 내리쳐요', go: '초록 원에서 세게 내리치기' },
  hairpin: { name: '헤어핀', line: '주황 원이면 아래에서 쳐요. 네트 앞 낮은 공을 살짝 들어 넘겨요', go: '주황 원에서 살짝' },
  lift: { name: '리프트', line: '주황 원에서 아래에서 위로 크게 퍼 올려 멀리 보내요', go: '주황 원에서 크게 퍼 올리기' },
  dir: { name: '좌우 방향', line: '일찍 치면 크로스, 늦게 치면 직선이에요. 늦어도 손목을 크게 돌리면 크로스로 가요. 빨간 원으로 보내요', go: '빨간 원으로' },
};
export const TUT_ASK = { short: '백핸드 숏 서브', long: '백핸드 롱 서브', fshort: '포핸드 숏 서브', flong: '포핸드 롱 서브', sshort: '숏 서브', slong: '롱 서브', cross: '크로스', straight: '직선' };   // 12-13 사용자: 백핸드 숏, 롱 → 포핸드 숏, 롱 (레슨). sshort, slong: 튜토리얼 서브 (12-14 사용자: 포핸드, 백핸드 한 번씩은 뺌. 뒤 단계에서 어차피 하게 됨)
export const TUT_ASK_SUB = { short: '라켓 등으로 살짝 툭', long: '라켓 등으로 크게 올려', fshort: '라켓 앞면으로 살짝 툭', flong: '라켓 앞면으로 아래에서 크게 올려', sshort: '살짝 툭', slong: '아래에서 크게 올려', cross: '일찍 쳐요', straight: '늦게 쳐요' };
export const TUT_WHY = {
  early: '빨랐어요. 원이 더 작아지면 쳐요', late: '늦었어요. 조금 더 일찍 쳐요', none: '공이 지나갔어요. 원이 작아질 때 휘둘러요',
  needOver: '초록 원이에요. 머리 위에서 아래로 휘둘러요', needUnder: '주황 원이에요. 아래에서 위로 휘둘러요',
  toSmash: '너무 세서 스매시가 됐어요', hardClear: '너무 세서 클리어가 됐어요', softClear: '조금 약해서 클리어가 됐어요. 더 세게',
  toDrop: '너무 약해서 드롭이 됐어요', toLift: '너무 세서 리프트가 됐어요. 살짝만', toHairpin: '너무 약해서 헤어핀이 됐어요. 크게 퍼 올려요',
  other: '다른 기술이 됐어요. 원 색을 보고 다시', srvLong: '너무 세서 롱 서브가 됐어요. 살짝 툭', srvShort: '너무 약해서 숏 서브가 됐어요. 크게 올려요',
  centerE: '가운데로 갔어요. 조금 더 일찍', centerL: '가운데로 갔어요. 조금 더 늦게', straightE: '직선으로 갔어요. 더 일찍 쳐요', crossL: '크로스로 갔어요. 더 늦게 쳐요',
  toPush: '약해서 푸시가 됐어요. 더 세게', midDown: '내리치지 말고 앞으로 밀어 쳐요',   // 레슨 드라이브
};
// 레슨 (연습 모드의 '레슨'): 기술 하나를 골라 그 공만 계속 받음. 튜토리얼 엔진을 그대로 쓰고 끝이 없음 (그만하기로 나감)
//   경기장 → 라켓: { t:'tut', k:'card', ls, ph, ask, ok, n }, { t:'tut', k:'fb', ls, good, why, ok, n }. ls가 있으면 레슨 (l, L, need, more 없음)
//     ph: 'ex' 설명(휘두르면 시작) | 'go' 공 받기. 라켓의 '그만하기'는 튜토리얼 건너뛰기와 같은 { t:'tut', k:'skip' }
export const LES_IDS = ['clear', 'drop', 'smash', 'hairpin', 'lift', 'drive', 'serve'];
export const LES_PH = ['ex', 'go'];
// 튜토리얼에 없는 기술의 글 (나머지는 TUT_L 그대로)
export const LES_L = {
  drive: { name: '드라이브', line: '가슴 높이로 빠르게 오는 공을 앞으로 세게 밀어 쳐요', go: '가슴 높이에서 세게 밀기' },
};
export const lesText = id => LES_L[id] || TUT_L[id];
const lesNo = v => (Number.isInteger(v) && v >= 0 && v <= 9999 ? v : null);
function cleanLes(m, k) {
  const ls = oneOf(m.ls, LES_IDS), ok = lesNo(m.ok), n = lesNo(m.n);
  if (!ls || ok === null || n === null || ok > n) return null;
  const base = { t: 'tut', k, ls, ok, n };
  if (k === 'card') {
    const ph = oneOf(m.ph, LES_PH), ask = m.ask === null || m.ask === undefined ? null : Object.keys(TUT_ASK).includes(m.ask) ? m.ask : undefined;
    return ph && ask !== undefined ? { ...base, ph, ask } : null;
  }
  const why = m.why === null || m.why === undefined ? null : Object.keys(TUT_WHY).includes(m.why) ? m.why : undefined;
  return why !== undefined && typeof m.good === 'boolean' && !(m.good && why) ? { ...base, good: m.good, why } : null;
}
const tutNo = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);
export function cleanTut(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m) || m.t !== 'tut') return null;
  const k = oneOf(m.k, TUT_K);
  if (!k) return null;
  if (k === 'off') return { t: 'tut', k };
  if (m.ls !== undefined) return k === 'card' || k === 'fb' ? cleanLes(m, k) : null;   // 레슨
  if (k === 'end') { const pass = tutNo(m.pass, 0, TUT_IDS.length); return pass === null ? null : { t: 'tut', k, done: m.done === true, pass }; }
  const L = tutNo(m.L, 1, TUT_IDS.length), l = L && tutNo(m.l, 1, L), need = tutNo(m.need, 1, 9), ok = need && tutNo(m.ok, 0, need), n = tutNo(m.n, 0, 999);
  if (!l || ok === null || n === null) return null;
  const base = { t: 'tut', k, l, L, ok, need, n, more: m.more === true };
  if (k === 'card') {
    const ph = oneOf(m.ph, TUT_PH), ask = m.ask === null || m.ask === undefined ? null : Object.keys(TUT_ASK).includes(m.ask) ? m.ask : undefined;
    return ph && ask !== undefined ? { ...base, ph, ask } : null;
  }
  const why = m.why === null || m.why === undefined ? null : Object.keys(TUT_WHY).includes(m.why) ? m.why : undefined;
  return why !== undefined && typeof m.good === 'boolean' && !(m.good && why) ? { ...base, good: m.good, why } : null;
}
export function cleanTutUp(m) {
  return m && typeof m === 'object' && !Array.isArray(m) && m.t === 'tut' && (m.k === 'skip' || m.k === 'next') ? { t: 'tut', k: m.k } : null;
}

// ---- 라켓 설정 (라켓 타임 화면의 '설정', 12-16 사용자: 화면 메뉴에 가지 않고 라켓에서 소리, 난이도 등을 바꿈) ----
//   경기장 → 라켓: { t:'cfg', on, keys:[바꿀 수 있는 것], diff, spd, cam, camOpts, qual, hud, shoe, hit, vib, room, sndAt }
//     on:false면 이 라켓에는 설정을 보이지 않음 (1인 모드의 쉬는 두 번째 라켓, 수집 모드)
//   라켓 → 경기장: { t:'cfgSet', k, v } 한 번에 하나. reset은 v:true (라켓에서 한 번 더 물어본 뒤에만 보냄)
//   QR 코드, 대전 모드, 관전 모드, 전체화면, 경기 기록 저장은 경기장 화면에만 있음 (라켓에서 못 바꿈)
export const CFG_KEYS = ['diff', 'spd', 'cam', 'qual', 'hud', 'shoe', 'hit', 'vib', 'room', 'sndAt', 'reset'];
export const CFG_DIFF = ['easy', 'normal', 'hard'];
export const CFG_CAM = ['tv', 'zoom', 'fp', 'behind'];
export const CFG_QUAL = ['auto', 1, 2, 3, 4];
export const CFG_SND_AT = ['split', 'racket', 'screen'];
export const CFG_SPD = [0.5, 1.5];
const lv03 = v => (Number.isInteger(v) && v >= 0 && v <= 3 ? v : null);
const spdOk = v => (typeof v === 'number' && isFinite(v) && v >= CFG_SPD[0] - 1e-9 && v <= CFG_SPD[1] + 1e-9 ? Math.round(v * 10) / 10 : null);
// 값 하나 검사: 맞으면 다듬은 값, 아니면 undefined (값이 null일 수는 없음)
function cfgVal(k, v) {
  let r = null;
  switch (k) {
    case 'diff': r = oneOf(v, CFG_DIFF); break;
    case 'spd': r = spdOk(v); break;
    case 'cam': r = oneOf(v, CFG_CAM); break;
    case 'qual': r = oneOf(v, CFG_QUAL); break;
    case 'hud': case 'room': r = typeof v === 'boolean' ? v : null; break;
    case 'shoe': case 'hit': case 'vib': r = lv03(v); break;
    case 'sndAt': r = oneOf(v, CFG_SND_AT); break;
    case 'reset': r = v === true ? true : null; break;
    default: r = null;
  }
  return r === null ? undefined : r;
}
// 라켓 → 경기장: 모르는 키·범위 밖 값은 통째로 버림(null). 걸러 주지 않고 거절
export function cleanCfgSet(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m) || m.t !== 'cfgSet' || typeof m.k !== 'string' || !CFG_KEYS.includes(m.k)) return null;
  const v = cfgVal(m.k, m.v);
  return v === undefined ? null : { k: m.k, v };
}
// 경기장 → 라켓: 알려 준 값 중 맞는 것만. keys·camOpts는 정해진 목록 안에서만
export function cleanCfg(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m) || m.t !== 'cfg') return null;
  if (m.on !== true) return { on: false, keys: [] };
  const o = { on: true, keys: Array.isArray(m.keys) ? CFG_KEYS.filter(k => m.keys.includes(k)) : [] };
  for (const k of CFG_KEYS) { if (k === 'reset') continue; const v = cfgVal(k, m[k]); if (v !== undefined) o[k] = v; else o.keys = o.keys.filter(x => x !== k); }
  o.camOpts = Array.isArray(m.camOpts) ? CFG_CAM.filter(c => m.camOpts.includes(c)) : [];
  if (!o.camOpts.length) o.keys = o.keys.filter(x => x !== 'cam');
  return o;
}
