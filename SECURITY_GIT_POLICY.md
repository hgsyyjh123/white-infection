# 🛡️ 『하얀감염 (White Infection)』 GitHub 공개 배포 보안 대책서

본 저장소는 외부 공개 시 **API Key, Steam 계정·세션 정보, 코드서명 인증서, 개인 로컬 경로, 비공개 레퍼런스 데이터**가 단 1바이트도 유출·악용되지 않도록 **4중 방어 체계**를 선행 수립한 뒤 패키징되었습니다.

---

## 1. 4중 보안 방어 체계 요약

| 방어 계층 | 적용 대책 | 차단 대상 |
| :--- | :--- | :--- |
| **1계층: 물리적 저장소 격리** | 상위 작업 폴더 전체가 아닌 공개 배포 전용 클린 루트(`13_깃허브_공식소개서_및_실행패키지`)만 Git 초기화 | 읽기 전용 레퍼런스(`ZERO Sievert`), 휴지통(`90_Trash`), 개발 캐시(`target/`) 원천 분리 |
| **2계층: 강화 `.gitignore` 차단** | `rust-security-gitignore-guard` 17대 표준 + Steam·Godot·서명키·개인금고 전용 차단 패턴 60여 종 적용 | `.env*`, `*apikey*`, `*secret*`, `*token*`, `steam_appid.txt`, `steam_api*.dll`, `*.vdf`, `ssfn*`, `export_credentials.cfg`, `*.keystore`, `*.wisave` |
| **3계층: 무(無) Steam 순정 바이너리 빌드** | Steam 에디터 실행파일이 아닌 Godot 4.7.2 공식 순정 스탠드얼론 런타임 템플릿(`windows_release_x86_64.exe`)으로 패키징 | `steam_api64.dll` 미포함(`0`건), 작가님 로컬 Steam 세션과의 연결 고리 완전 제거 |
| **4계층: 전수 스캔 & `pre-commit` 자동 락** | `security_audit.py` + `scripts/verify_git_security.py` 및 `.git/hooks/pre-commit` 훅 자동 설치 | AWS/GitHub/AI API 키(`AKIA`, `ghp_`, `github_pat_`, `sk-`, `AIza`), 개인 계정 경로, Steam VDF/키 파일 스테이징 시 커밋 즉시 강제 차단(`EXIT=1`) |

---

## 2. 커밋·푸시 전 수동 재검증 명령어

새로운 파일을 추가한 뒤 GitHub에 푸시하기 전 언제든 아래 명령어로 무결성을 재확인할 수 있습니다:

```powershell
python scripts/verify_git_security.py
```

- 출력 결과가 **`[SECURITY_PASS] 0 leaks, 0 forbidden files tracked`**일 때만 `git push`를 수행합니다.
