// 음성 피드백 (폰 라켓): 치면서 말한 불만·설명을 녹음 파일로 남기고, 동시에 브라우저 음성 인식으로 바로 글자로 바꿔 노트북에 보냄.
//  · 녹음 파일(webm/m4a)은 이 폰에만 저장됨 — 끄면 바로 내려받기. 나중에 정확히 글로 바꿔 분석하는 원본.
//  · 바로 변환한 글은 노트북 게임 화면에 잠깐 뜨고, 경기 기록(L)에 폰 시계 시각과 함께 들어감(확인용).
//  · 음성 인식은 크롬이 소리를 구글 서버로 보내 글자로 바꿈. 녹음 파일 자체는 어디에도 보내지 않음.
(function () {
  const $ = id => document.getElementById(id);
  const btn = $('voiceBtn'), heardEl = $('heard'), lvEl = $('voiceLv');
  if (!btn) return;
  const send = o => window.PBPhoneSend && window.PBPhoneSend(o);
  let on = false, stream = null, rec = null, chunks = [], startAt = 0, sr = null, srOk = true, ac = null, lvTimer = 0;

  const stamp = t => { const d = new Date(t), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };
  function show(text, dim) { heardEl.textContent = text; heardEl.classList.toggle('dim', !!dim); heardEl.classList.remove('hidden'); }
  function label() {
    btn.textContent = on ? '음성 끄고 녹음 저장' : '음성 피드백';
    btn.classList.toggle('rec', on);
    lvEl.classList.toggle('hidden', !on);
  }

  function startSR() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { srOk = false; show('이 브라우저는 바로 글자 변환이 안 돼요. 녹음만 해요', true); return; }
    sr = new SR(); sr.lang = 'ko-KR'; sr.continuous = true; sr.interimResults = false; sr.maxAlternatives = 1;
    sr.onresult = e => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]; if (!r.isFinal) continue;
        const text = (r[0].transcript || '').trim(); if (!text) continue;
        send({ t: 'voice', kind: 'text', text, conf: r[0].confidence, at: Date.now() });
        show('들은 말: ' + text);
      }
    };
    sr.onerror = e => {
      if (e.error === 'audio-capture' || e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        srOk = false; show('바로 글자 변환이 안 돼서 녹음만 해요 (' + e.error + ')', true);
        send({ t: 'voice', kind: 'srError', err: e.error, at: Date.now() });
      }
    };
    sr.onend = () => { if (on && srOk) setTimeout(() => { if (on) try { sr.start(); } catch (er) {} }, 200); };   // 말을 멈추면 끊김 → 다시 켬
    try { sr.start(); } catch (er) {}
  }

  // 마이크 소리 크기 막대: 말할 때 움직이지 않으면 녹음이 안 되는 것
  function startLevel() {
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      const an = ac.createAnalyser(); an.fftSize = 512; ac.createMediaStreamSource(stream).connect(an);
      const buf = new Uint8Array(an.fftSize), bar = lvEl.firstElementChild;
      lvTimer = setInterval(() => { an.getByteTimeDomainData(buf); let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v - 128)); bar.style.width = Math.min(100, m / 0.9) + '%'; }, 80);
    } catch (er) {}
  }

  async function start() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
    } catch (er) { show('마이크를 쓸 수 없어요: 브라우저 설정에서 마이크를 허용해 주세요', true); return; }
    const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
    try { rec = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 48000 } : undefined); }
    catch (er) { show('이 브라우저는 녹음이 안 돼요', true); stream.getTracks().forEach(t => t.stop()); return; }
    chunks = []; rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    rec.start(4000); startAt = Date.now(); on = true; srOk = true;
    send({ t: 'voice', kind: 'recStart', at: startAt, mime: rec.mimeType || mime });
    show('듣는 중이에요. 치면서 생각나는 대로 말해 주세요', true);
    startLevel(); startSR(); label();
  }

  function save() {
    if (!chunks.length) return;
    const type = (rec && rec.mimeType) || 'audio/webm', ext = /mp4/.test(type) ? 'm4a' : 'webm';
    const blob = new Blob(chunks, { type }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `phonminton-voice-${stamp(startAt)}.${ext}`;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    show(`녹음 저장: ${a.download} (${Math.round(blob.size / 1024)}KB)`, true);
  }

  function stop() {
    on = false; label();
    try { sr && sr.stop(); } catch (er) {}
    clearInterval(lvTimer); try { ac && ac.close(); } catch (er) {}
    send({ t: 'voice', kind: 'recStop', at: Date.now(), startAt });
    if (rec && rec.state !== 'inactive') { rec.onstop = () => { save(); stream && stream.getTracks().forEach(t => t.stop()); }; rec.stop(); }
    else stream && stream.getTracks().forEach(t => t.stop());
  }

  btn.addEventListener('click', () => { if (on) stop(); else start(); });
  addEventListener('pagehide', () => { if (on) stop(); });
  label();
})();
