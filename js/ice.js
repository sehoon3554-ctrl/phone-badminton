// 연결 길 찾기 설정 (12-14 사용자 "연결 문제가 계속 생김": 카페 와이파이, 라켓 폰 핫스팟, 회사나 학교 망)
//   PeerJS 기본값은 주소 확인 서버(STUN) 1개 + 무료 중계 서버(TURN, 유럽·미국) UDP만 썼음
//   - 주소 확인 서버를 2곳으로 (한 곳이 막히거나 느려도 다른 곳으로)
//   - 무료 중계 서버에 TCP 길도 추가 (UDP를 막는 와이파이에서도 중계 서버까지 닿을 수 있게)
//   - 믿을 만한 중계 서버를 나중에 붙일 자리: PB_TURN 배열에 넣으면 앞에 붙음
//   - 시험용: 주소 끝에 relay(화면 ?relay, 라켓 #ID&relay)를 붙이면 중계 서버로만 연결 (중계 서버가 되는지 확인할 때)
(function () {
  const PEERJS_TURN = { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478', 'turn:eu-0.turn.peerjs.com:3478?transport=tcp', 'turn:us-0.turn.peerjs.com:3478?transport=tcp'], username: 'peerjs', credential: 'peerjsp' };
  const PB_TURN = [];   // 나중에 믿을 만한 중계 서버 { urls, username, credential }
  let relay = false;
  try { relay = /(^|[?&#])relay(=1)?($|[&#])/.test(location.search + '&' + location.hash.replace(/^#[^?&]*/, '')); } catch (e) {}
  const cfg = {
    iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }, ...PB_TURN, PEERJS_TURN],
    sdpSemantics: 'unified-plan',
  };
  if (relay) cfg.iceTransportPolicy = 'relay';
  window.PB_ICE = cfg;
  window.PB_RELAY_ONLY = relay;
  window.PB_PEER_OPT = () => ({ debug: 1, config: cfg });
})();
