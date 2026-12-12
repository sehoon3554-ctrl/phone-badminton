# phone-badminton

폰을 라켓처럼 휘둘러 노트북 화면 속 셔틀콕을 치는 웹 게임 — **손맛·지연 테스트용 프로토타입**.

- 노트북: `index.html` (3D 배드민턴, QR 표시) · `collect.html` (실전 데이터 수집) · `pingpong.html` (3D 탁구) · `2d.html` (이전 2D 배드민턴)
- 폰: `phone.html#<방ID>` (라켓, QR로 자동 접속)
- 연결: WebRTC P2P (PeerJS, CDN). 3D는 Three.js(CDN). 빌드 없음, 정적 파일만.

## 배포 (GitHub Pages, 1회)
폰 센서는 HTTPS에서만 동작하므로 Pages로 올려서 테스트합니다.
1. 저장소 Settings → General → 맨 아래 Danger Zone → **Change visibility → Public**
   (GitHub Pro 이상이면 비공개 그대로 Pages 가능)
2. Settings → Pages → Source: **Deploy from a branch**, Branch: **main / (root)** → Save
3. 1~2분 뒤 https://sehoon3554-ctrl.github.io/phone-badminton/ 접속

## 로컬 개발
`python3 -m http.server` 후 `http://localhost:8000` — 노트북 화면은 키보드(↑/↓, 1·2·3)로 확인 가능.
폰 센서 테스트는 HTTPS(배포 주소)에서.

## 모델·소리 출처
- 3D 모델(`assets/models/*.glb`): 경기장·장비·관중·선수 모두 `blender/*.py` 스크립트로 직접 만듦. 남색 선수(`player_navy.glb`)는 이미지→3D로 만든 형상을 `blender/player_scan.py`로 뼈대에 맞춘 것이고, 텍스처는 사진 없이 `tools/paint_navy_kit.py`로 직접 칠함(처음엔 사진 기반 텍스처였으나 교체함).
- 소리: `assets/sounds/CREDITS.txt`
