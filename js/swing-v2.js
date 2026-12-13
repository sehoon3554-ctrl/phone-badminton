// 스윙 감지기 v2 — 2026-12-10 실기기 기록(18케이스×5회, 갤럭시) 분석으로 만든 규칙
//
// v1의 문제: 백스윙(작은 가속)에서 먼저 발동 → 진짜 스윙은 0.45~0.9초 뒤 '중복'으로 나옴. 그래서 위아래/세기가 자주 틀림.
// v2:
//  1) 스윙 선택: 가속도 꼭짓점을 찾은 뒤 holdMs 동안 기다려서 '가장 큰 꼭짓점'을 진짜 스윙으로 고름 (백스윙은 평균 0.38배 크기)
//     - 정확 모드: 250ms 대기 (기록 데이터 88/88 정답)
//     - 빠름 모드: 확실한 스윙(회전축 z+ 이고 60↑, 또는 160↑)은 바로, 나머지는 150ms 대기 (80/88)
//     게임은 lagMs(꼭짓점→전송 지연)만큼 되돌려서 타이밍을 판정하므로 판정은 공정함
//  2) 위아래: 폰 방향(deviceorientation)으로 가속도를 지구 좌표로 바꿔, 꼭짓점 전 150ms~후 30ms의 수직 속도 부호 (100%)
//  3) 세기: 꼭짓점 가속도 크기 73 / 183 m/s² 경계 (81%)
//  4) 좌우: 꼭짓점 순간 '화면이 바라보는 수평 방향'을 보정값(정면 스윙 평균)과 비교. 위아래별로 기준이 다름 (올려 84%, 내려 96%)
//     올려치기 오른쪽은 이 사용자의 경우 화면이 왼쪽보다 더 많이 돌아감(백핸드처럼) → 순서가 오른쪽 < 왼쪽 < 가운데
//  5) 중복 방지: 발동 후 450ms 쿨다운 (팔로우스윙은 최대 0.65배, 250~350ms 뒤)
(function (root) {
  'use strict';
  const DEG = Math.PI / 180;
  const wrap = a => ((a % 360) + 540) % 360 - 180;

  const DEFAULTS = {
    game: 'badminton',     // 'badminton' | 'pingpong'
    pingpongLateral: 25,   // 탁구 좌우 기준(도) — 아직 탁구 데이터 없음, 임시값
    trigger: 22,           // 꼭짓점 후보 시작 (m/s²)
    mode: 'accurate',      // 'accurate' | 'fast'
    holdMs: { accurate: 250, fast: 150 },
    sureGz: 0.7, sureA: 60, sureBig: 160,  // 빠름 모드에서 바로 쏘는 조건
    cooldownMs: 450,
    // 반동 없이 스윽 미는 스윙(드롭·헤어핀·푸시·숏 서브): 가속이 trigger보다 작아도 softTrigger를 softMinMs 넘게 이어지면 약한 스윙(soft)으로
    //   0.25초 안에 진짜 스윙이 오면 그쪽이 이김(held). 게임은 칠 공이 판정 창 안에 있을 때만 받고 아니면 조용히 무시
    soft: true, softTrigger: 9, softMinMs: 80, softHoldMs: 350,
    // 강한 스윙 뒤 라켓을 제자리로 돌리는 작은 동작은 무시 (실전 기록: 강한 타구 0.7~1.3초 뒤 세기 23~41)
    recoveryMs: 1400, recoveryAfter: 130, recoveryBelow: 45,
    strength: [73, 183],
    lateral: {
      down: { left: -20, right: 25 },              // x<-20 왼쪽, x>25 오른쪽
      up: { right: -50, left: -20 },               // x<-50 오른쪽, x<-20 왼쪽, 나머지 가운데
    },
  };

  // W3C deviceorientation → 기기→지구 회전행렬 (지구: x=동, y=북, z=위)
  function rotM(al, be, ga) {
    const ca = Math.cos(al * DEG), sa = Math.sin(al * DEG), cb = Math.cos(be * DEG), sb = Math.sin(be * DEG), cg = Math.cos(ga * DEG), sg = Math.sin(ga * DEG);
    return [[ca * cg - sa * sb * sg, -cb * sa, ca * sg + cg * sa * sb],
            [cg * sa + ca * sb * sg, ca * cb, sa * sg - ca * cg * sb],
            [-cb * sg, sb, cb * cg]];
  }
  const mul = (M, v) => [M[0][0] * v[0] + M[0][1] * v[1] + M[0][2] * v[2], M[1][0] * v[0] + M[1][1] * v[1] + M[1][2] * v[2], M[2][0] * v[0] + M[2][1] * v[1] + M[2][2] * v[2]];

  function SwingV2(opts) {
    this.o = Object.assign({}, DEFAULTS, opts || {});
    this.calib = { up: null, down: null, fore: null, back: null };   // 정면 스윙의 화면 수평방향(도). 배드민턴: up/down, 탁구: fore/back
    this.onSwing = null;
    this.rows = [];      // [t, ax, ay, az, rx, ry, rz]  (최근 1초)
    this.orients = [];   // [t, alpha, beta, gamma]       (최근 1초)
    this.grav = null;
    this.st = 'idle'; this.pk = null; this.held = null; this.holdUntil = 0; this.cool = 0;
  }

  SwingV2.prototype.orient = function (t, alpha, beta, gamma) {
    if (alpha == null) return;
    this.orients.push([t, alpha, beta, gamma]);
    while (this.orients.length && t - this.orients[0][0] > 1000) this.orients.shift();
  };

  SwingV2.prototype._orientAt = function (t) {
    let best = null, bd = 1e9;
    for (const o of this.orients) { const d = Math.abs(o[0] - t); if (d < bd) { bd = d; best = o; } }
    return best;
  };

  // t: ms(단조 증가), a: 중력 뺀 가속도(없으면 null), g: 중력 포함, r: 회전속도 [beta, gamma, alpha] = 기기 x,y,z축
  SwingV2.prototype.motion = function (t, a, g, r) {
    const o = this.o;
    // 12-13 친구 아이폰: 오버헤드 스윙이 늘 '언더'로 잡힘 → 가속도 부호가 표준(안드로이드 크롬)과 반대인 기기가 있음(iOS 사파리).
    //   가만히 있을 때 중력 포함 가속도를 지구 기준으로 돌린 위쪽 성분은 표준이면 +9.8. 이게 계속 음수면 가속도 부호를 뒤집어 씀
    if (this.flip == null) { this.flip = 1; this.fz = 0; }
    const oq = this._orientAt(t), gm = Math.hypot(g[0], g[1], g[2]);
    if (oq && Math.abs(oq[0] - t) < 80 && gm > 8 && gm < 11.5) {   // 거의 가만히 있을 때만
      const ez = rotM(oq[1], oq[2], oq[3])[2], up = ez[0] * g[0] + ez[1] * g[1] + ez[2] * g[2];
      if (Math.abs(up) > 6) {
        this.fz = this.fz * 0.97 + 0.03 * Math.sign(up);
        const nf = this.fz < -0.5 ? -1 : this.fz > 0.5 ? 1 : this.flip;
        if (nf !== this.flip) { this.flip = nf; this.rows = []; this.grav = null; }
      }
    }
    if (this.flip < 0) { g = g.map(x => -x); if (a && a[0] != null) a = a.map(x => -x); }
    if (!this.grav) this.grav = g.slice();
    if (!a || a[0] == null) { const k = 0.08; this.grav = this.grav.map((x, i) => x + (g[i] - x) * k); a = g.map((x, i) => x - this.grav[i]); }
    this.rows.push([t, a[0], a[1], a[2], r[0], r[1], r[2], g[0] - a[0], g[1] - a[1], g[2] - a[2]]);   // 끝 3개 = 중력 방향(폰 기울기)
    while (this.rows.length && t - this.rows[0][0] > 1000) this.rows.shift();
    const mag = Math.hypot(a[0], a[1], a[2]);

    if (this.held && t >= this.holdUntil && this.st === 'idle') this._fire(this.held, t);
    if (t < this.cool) return;

    if (this.st === 'idle') {
      if (mag > o.trigger) { this.sp = null; this.st = 'rise'; this.pk = { t, a: mag, t0: t }; return; }
      if (o.soft && mag > o.softTrigger) { if (!this.sp) this.sp = { t, a: mag, t0: t }; else if (mag > this.sp.a) { this.sp.t = t; this.sp.a = mag; } }
      else if (this.sp) {
        const sp = this.sp; this.sp = null;
        if (t - sp.t0 >= o.softMinMs && !this.held) { sp.soft = true; this.held = sp; this.holdUntil = sp.t + o.softHoldMs; }   // 백스윙일 수 있어 진짜 스윙을 더 오래 기다림
      }
      return;
    }
    if (mag > this.pk.a) { this.pk.t = t; this.pk.a = mag; }
    if (mag < this.pk.a * 0.75 || t - this.pk.t0 > 120) {
      this.st = 'idle';
      const pk = this.pk;
      let sure = false;
      if (o.mode === 'fast') {
        let gs = [0, 0, 0];
        for (let i = this.rows.length - 1; i >= 0 && this.rows[i][0] > pk.t - 60; i--) for (let j = 0; j < 3; j++) gs[j] += this.rows[i][4 + j];
        const gz = gs[2] / (Math.hypot(gs[0], gs[1], gs[2]) || 1);
        sure = (gz > o.sureGz && pk.a >= o.sureA) || pk.a >= o.sureBig;
      }
      if (this.held && this.held.a >= pk.a && !sure) return;     // 들고 있는 게 더 크면 무시
      if (sure) this._fire(pk, t);
      else { this.held = pk; this.holdUntil = pk.t + o.holdMs[o.mode]; }
    }
  };

  SwingV2.prototype._fire = function (pk, now) {
    this.held = null;
    const o = this.o;
    if (this.lastStrongT != null && pk.t - this.lastStrongT < o.recoveryMs && pk.a < o.recoveryBelow) return;   // 제자리 동작
    if (pk.a >= o.recoveryAfter) this.lastStrongT = pk.t;
    if (!pk.soft) this.cool = now + o.cooldownMs;   // 약한 스윙 뒤에 바로 오는 진짜 스윙은 막지 않음
    const f = this.features(pk.t, now);
    const det = Object.assign({ peakT: pk.t, fireT: now, lagMs: Math.round(now - pk.t), peak: pk.a, soft: !!pk.soft }, f, this.classify(pk.a, f));
    if (this.onSwing) this.onSwing(det);
  };

  // 꼭짓점 주변 특징값
  SwingV2.prototype.features = function (tp, now) {
    let v = [0, 0, 0];
    // 기술 구분용(실전 기록 분석): pre = 꼭짓점 60ms 전까지의 최대 가속(백스윙·준비 동작 세기),
    // dur = 가속 30 넘는 시간(ms), gyroPk = 꼭짓점 근처 최대 회전속도, vMag = 휘두른 속도 크기
    // gpost = 꼭짓점 100~220ms 뒤 폰 x축의 중력 성분(팔로스루에서 폰이 어느 쪽으로 기울었나), pkG = 꼭짓점 주변 y축(gamma) 회전속도 꼭짓점(손목 회전)
    let pre = 0, dur = 0, gyroPk = 0, pkG = 0, gpS = 0, gpN = 0;
    for (let i = 1; i < this.rows.length; i++) {
      const r = this.rows[i], dtm = r[0] - this.rows[i - 1][0], am = Math.hypot(r[1], r[2], r[3]);
      if (r[0] >= tp - 250 && r[0] <= tp + 100 && Math.abs(r[5]) > Math.abs(pkG)) pkG = r[5];
      if (r[0] >= tp + 100 && r[0] <= tp + 220 && r[7] != null) { gpS += r[7] / 9.8; gpN++; }
      if (r[0] >= tp - 300 && r[0] < tp - 60 && am > pre) pre = am;
      if (r[0] >= tp - 300 && r[0] <= tp + 150 && am > 30) dur += dtm;
      if (r[0] >= tp - 80 && r[0] <= tp + 30) gyroPk = Math.max(gyroPk, Math.hypot(r[4], r[5], r[6]));
    }
    // 12-13 친구 아이폰 "화면을 왼쪽으로 두고 내려치면 스매시가 됨": 기울기 각도(deviceorientation)는 폰을 세워 들면(beta≈90°) 값이 튀어
    //   위아래가 쥐는 방향에 따라 바뀌었음 → 위쪽 방향은 폰이 주는 중력 방향(중력 포함 가속도 − 가속도)으로 바로 잼. 각도·부호 차이(iOS)와 무관
    let vG = 0, nG = 0, up = null;
    for (let i = 1; i < this.rows.length; i++) {
      const r = this.rows[i]; if (r[0] < tp - 150 || r[0] > Math.min(tp + 30, now)) continue;
      const gm = Math.hypot(r[7], r[8], r[9]);
      if (gm > 6 && gm < 13) up = [r[7] / gm, r[8] / gm, r[9] / gm];   // 센서가 꽉 찬 순간은 앞의 방향을 그대로
      if (up) { vG += (r[1] * up[0] + r[2] * up[1] + r[3] * up[2]) * (r[0] - this.rows[i - 1][0]) / 1000; nG++; }
    }
    for (let i = 1; i < this.rows.length; i++) {
      const r = this.rows[i]; if (r[0] < tp - 150 || r[0] > Math.min(tp + 30, now)) continue;
      const o = this._orientAt(r[0]); if (!o) continue;
      const aw = mul(rotM(o[1], o[2], o[3]), [r[1], r[2], r[3]]);
      const dt = (r[0] - this.rows[i - 1][0]) / 1000;
      v = [v[0] + aw[0] * dt, v[1] + aw[1] * dt, v[2] + aw[2] * dt];
    }
    const o = this._orientAt(tp);
    let scrH = null;
    if (o) { const z = mul(rotM(o[1], o[2], o[3]), [0, 0, 1]); scrH = Math.atan2(z[0], z[1]) / DEG; }
    // 방향 인식(12-11 기록 342번 분석): 꼭짓점 600ms·100ms 전부터 꼭짓점까지 화면 방향이 돈 양. 차이값이라 나침반 드리프트·보정과 무관
    const hAt = t => { const q = this._orientAt(t); if (!q || Math.abs(q[0] - t) > 40) return null; const z = mul(rotM(q[1], q[2], q[3]), [0, 0, 1]); return Math.atan2(z[0], z[1]) / DEG; };
    const h0 = hAt(tp), hA = hAt(tp - 600), hB = hAt(tp - 100);
    const dh600 = h0 == null || hA == null ? null : wrap(h0 - hA), dh100 = h0 == null || hB == null ? null : wrap(h0 - hB);
    // 포핸드/백핸드: 꼭짓점 주변 회전축의 기기 z 성분 부호.
    // 배드민턴 기록에서 포핸드 스윙은 z+ (88번 중 77번 ≈ +0.9), 백핸드처럼 친 올려치기-오른쪽은 z− (≈ −0.9) — 오른손 기준
    let gs = [0, 0, 0];
    for (const r of this.rows) if (r[0] > tp - 60 && r[0] <= tp + 20) { gs[0] += r[4]; gs[1] += r[5]; gs[2] += r[6]; }
    const gz = gs[2] / (Math.hypot(gs[0], gs[1], gs[2]) || 1);
    const gpost = gpN >= 3 && now >= tp + 215 ? gpS / gpN : null;   // 빨리 판정하는 모드에선 아직 없음
    return { vUp: nG >= 3 ? vG : v[2], vUpO: o ? v[2] : null, vH: Math.hypot(v[0], v[1]), vMag: Math.hypot(v[0], v[1], v[2]), pre, dur: Math.round(dur), gyroPk, pkG: Math.round(pkG), gpost: gpost == null ? null : Math.round(gpost * 1000) / 1000, scrH, dh600, dh100, hasOrient: !!o, gz, side: gz >= 0 ? 'fore' : 'back' };
  };

  // 배드민턴 기술: 게임이 아는 타점 높이 + 스윙 특징 (2026-12-10 실전 기록 3개, 멈춤 모드 314번)
  // high(≥1.9m): 세기<117 드롭. 클리어/스매시는 팔로스루 기울기(gpost)+손목 회전(pkG) 점수 ≥0.92면 스매시
  //   (세 기록 72번: 예전 규칙 60 → 64, 한 기록씩 빼고 검증 62. 오른손 기록만으로 만듦)
  //   gpost가 없으면(빠른 모드) 예전 규칙: 세기≥232 또는 준비동작≥115 스매시
  // mid(1.1~1.9m): 휘두른 속도≥6.4 드라이브, 아니면 푸시 (드라이브/푸시·클리어/스매시는 정답 라벨이 불확실 → 추가 수집 중) / low(<1.1m): 세기<63 헤어핀, 아니면 리프트
  // 서브: 세기<55 숏(실전 숏 27~32, 롱 76), 아니면 롱 / low 경계 63 → 115 (12-11 실전 기록)
  // 아래로 휘둘렀나: 감지기 결과는 vUp, 폰이 게임에 보내는 값은 vz(= vUp)
  const downV = f => { const v = f.vUp != null ? f.vUp : f.vz; return v != null ? v < 0 : f.d === 'down'; };
  SwingV2.isSmash = function (f) {
    // 12-11 실전 게임(사용자): 세게 내리친 스윙도 대부분 클리어로 나옴 → 경계를 낮춤 (0.92→0.6, 4.03→3.5, 232→205). 경기 기록(L)으로 다시 맞출 것
    if (f.gpost != null && f.pkG != null) return (f.gpost - 0.262) / 0.457 + (f.pkG - 732) / 777 >= 0.6;
    // 빠른 모드(gpost 없음, 실전 게임): 세게(≥183) 아래로 내리친 스윙은 스매시. 12-11 실전 기록: 백스윙이 작고 gz가 음수인 진짜 스매시가
    //   아래 점수로 0.2~3.35라 11번이 클리어로 나옴 → 11번 모두 스매시, 기존 스매시 23번 그대로, 중간 세기 클리어는 클리어
    //   (정확 모드는 gpost 점수 유지: 수집 기록에서 클리어 지시 40번 중 26번이 '세게 아래로'라 이 규칙을 쓰면 클리어가 스매시가 됨)
    if (f.peak != null && f.peak >= 183 && downV(f)) return true;
    // 준비동작(pre) + 라켓면 기울기(gz) 점수. 세 기록 45번: 예전 규칙 35 → 39, 기록 하나씩 빼고 검증 35 → 37
    if (f.pre != null && f.gz != null) return f.pre / 36 + f.gz / 0.71 >= 3.5;
    return f.peak >= 205 || f.pre >= 115;
  };
  // hitX: 내 베이스라인에서 타점까지(m, 네트 6.7). 없으면(수집 화면 등) 네트 앞으로 봄
  //   12-12 실전 기록 분석: 어깨 높이(1.5m↑) 공을 세게 내리친 18번이 모두 푸시·드라이브(납작한 공) → 네트 앞(x>4.5)은 네트 킬, 뒤는 스매시
  //   뒤쪽(x<4.5) 낮은 약한 스윙은 헤어핀으로 나와 2.6~3.1m까지 떴음 → 드롭(블록)으로 상대 앞쪽에
  SwingV2.badmintonTech = function (f, hitY, isServe, hitX) {
    if (isServe) return f.soft || f.peak < 55 ? 'shortServe' : 'longServe';
    const back = hitX != null && hitX < 4.5;
    if (f.soft) return hitY >= 1.9 ? 'drop' : hitY >= 1.1 ? 'push' : back ? 'drop' : 'hairpin';   // 반동 없이 스윽 민 스윙
    if (hitY >= 1.9) return f.peak < 117 ? 'drop' : SwingV2.isSmash(f) ? 'smash' : 'clear';
    if (hitY >= 1.5 && f.peak >= 183 && downV(f)) return back ? 'smash' : 'kill';
    if (hitY >= 1.1) return f.vMag >= 6.4 ? 'drive' : 'push';
    return f.peak < 115 ? (back ? 'drop' : 'hairpin') : 'lift';   // 12-11 실전 기록: 헤어핀 세기 27~100, 리프트 129~205 (예전 63은 실전 헤어핀 7개 중 3개만) → 세 기록 73번 중 71번
  };

  SwingV2.prototype.classify = function (peak, f) {
    const o = this.o;
    const s = peak < o.strength[0] ? 'weak' : peak < o.strength[1] ? 'mid' : 'strong';
    const d = f.vUp >= 0 ? 'up' : 'down';
    let h = 'center', lat = null;
    if (o.game === 'pingpong') {
      const ref = this.calib[f.side];
      if (ref != null && f.scrH != null) {
        lat = wrap(f.scrH - ref);
        h = lat < -o.pingpongLateral ? 'left' : lat > o.pingpongLateral ? 'right' : 'center';
      }
      return { s, d, h, lat, side: f.side };
    }
    const ref = this.calib[d];
    if (ref != null && f.scrH != null) {
      lat = wrap(f.scrH - ref);
      if (d === 'down') h = lat < o.lateral.down.left ? 'left' : lat > o.lateral.down.right ? 'right' : 'center';
      else h = lat < o.lateral.up.right ? 'right' : lat < o.lateral.up.left ? 'left' : 'center';
    }
    return { s, d, h, lat, side: f.side };
  };

  // 보정: 정면 스윙들의 화면 방향 원형 평균
  SwingV2.circMean = function (degs) {
    let sx = 0, sy = 0; degs.forEach(a => { sx += Math.cos(a * DEG); sy += Math.sin(a * DEG); });
    return Math.atan2(sy, sx) / DEG;
  };
  SwingV2.wrap = wrap;
  SwingV2.DEFAULTS = DEFAULTS;

  if (typeof module !== 'undefined' && module.exports) module.exports = SwingV2; else root.SwingV2 = SwingV2;
})(typeof window !== 'undefined' ? window : globalThis);
