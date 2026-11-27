# 하얀감염 (White Infection) — 공식 게임 소개서 · 웹 전술 체험판 · 독립 실행 패키지 (`V2.2.01`)

백화 포자로 봉쇄된 서울에서 4인 분대를 지휘해 자원을 회수하고 귀환하는 탑다운 전술 익스트랙션 슈터 **『하얀감염 (White Infection)』**의 공식 HTML 작전 설명서, 브라우저 내장 경량 미니게임, 제작 대화 기록, 그리고 Godot `4.7.2` + `100% Pure Rust` Windows 독립 실행파일 배포 저장소입니다.

### 🌐 바로 열람하기 (웹페이지)
- **공식 게임 설명서 & 바로 실행 미니게임**: https://hgsyyjh123.github.io/white-infection/
- **작가와 AI의 대화로 진화한 11단계 제작 일지**: https://hgsyyjh123.github.io/white-infection/devlog.html

---

## 1. 구성 내용

- **`index.html` + `assets/`**:
  - **공식 게임 소개 설명서**: 세계관, 6대 핵심 전술 메커니즘(이중 원 중첩 포메이션 AI, `2,160px` 장거리 감지 & `1.8초` 노출 딜레이, 자동 보충 없는 실물 탄창 순환, `5×5` 미세타일 타점, 빈사 아군 업기 & 쉘터 기지화, 2열 테트리스 드래그 파밍 & 비트맵 미니맵), 맵 규격표, 인게임 스크린샷 갤러리, 전체 조작키 교범 수록.
  - **브라우저 즉시 실행 플래시풍 전술 체험판 (`<canvas>`)**: 설치 없이 웹페이지 안에서 바로 클릭해 플레이할 수 있는 경량 전술 미니게임 내장.
- **`releases/WhiteInfection_V2.2.01_Win64_Standalone.zip` (`38.08 MB`)**:
  - Godot 엔진이나 Steam 설치 없이 일반 Windows 10/11 64-bit PC에서 압축만 풀고 `WhiteInfection_V2.2.01.exe`를 실행하면 즉시 구동되는 순정 본편 실행 패키지.
- **`.gitignore` + `SECURITY_GIT_POLICY.md` + `scripts/verify_git_security.py`**:
  - API Key, 인증 토큰, Steam 계정·세션 파일(`steam_api*.dll`, `steam_appid.txt`, `*.vdf`, `ssfn*`), 서명 인증서(`export_credentials.cfg`, `*.keystore`), 개인 로컬 경로 유출을 원천 차단하는 4중 보안 체계 및 자동 `pre-commit` 게이트키퍼.

---

## 2. GitHub 업로드 및 GitHub Pages 활성화 방법 (3단계)

1. GitHub에서 새 빈 저장소(예: `white-infection`)를 생성합니다.
2. 본 폴더(`13_깃허브_공식소개서_및_실행패키지`)에서 아래 명령어로 원격 주소를 연결하고 푸시합니다 (`푸시_GitHub_업로드도우미.bat` 실행으로도 동일하게 진행 가능):
   ```powershell
   python scripts/verify_git_security.py
   git remote add origin https://github.com/<계정명>/<저장소명>.git
   git push -u origin main
   ```
3. GitHub 저장소 상단 **`Settings` → `Pages` → `Build and deployment`**에서:
   - `Source`: **Deploy from a branch**
   - `Branch`: **`main` / `/ (root)`** 선택 후 **Save**를 누르면 약 1분 뒤 `https://<계정명>.github.io/<저장소명>/` 주소로 **HTML 공식 설명서 + 즉시 실행 웹 미니게임 + 본편 `.exe` 다운로드**가 동시에 공개됩니다.
