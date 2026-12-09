# HackNyang FAC 보안 검증 보고서 (Security Assurance, 상세)

> 내부 상세 보고서로 작성했고, v0.3.0 공개 전에 검토해 공개 저장소에 포함했습니다. 비밀정보, 실제 사용자 경로, 미해결 취약점의 재현 절차는 없습니다(수정된 문제의 원인만 적음). 공개 요약은 `docs/SECURITY_AND_TRUST.md`입니다.

- 대상: HackNyang FAC 0.2.1, 최종 검증 커밋 `a96266f` (브랜치 `ui/enterprise-refresh`, 기준 `114fe70`. 수정 커밋 `b1427b6`, `60f6432`, `a96266f`)
- 수행: 2026-12-09 ~ 2026-12-10, 개발 VM (Ubuntu 22.04, 커널 6.8, 2 vCPU, 3 GB RAM)
- 공개용 요약: [SECURITY_AND_TRUST.md](SECURITY_AND_TRUST.md). 같은 데이터로 콘솔 **시스템 › 보안 검증** 화면과 `/trust.html`이 만들어집니다.
- 원칙: 실행하지 않은 검사는 PASS로 쓰지 않는다. 도구 경고는 실행 경로를 확인한 뒤 분류한다. 실제 호스트 방화벽, 관리망, 외부 시스템에는 검사 트래픽을 보내지 않는다.

## 1. 공격 표면과 위험

FAC는 root로 실행되는 방화벽 관리 서버입니다. 관리자 웹 세션을 얻으면 방화벽 규칙, NAT, VPN, IPS를 바꿀 수 있으므로 웹 인증과 브라우저 보안이 가장 큰 위험입니다.

| 표면 | 실제 구현 | 주요 위험 | 확인 방법 |
|---|---|---|---|
| 관리 웹 GUI·REST API | FastAPI, API 118개, 쿠키 세션, CSRF 헤더 | 인증 우회, CSRF, XSS, 클릭재킹, 무차별 대입 | 10번 접근 통제, 4번 DAST |
| 외부 명령 실행 | `runner.run` argv 목록, nft·tc·ip·tcpdump·suricata·wg·dnsmasq | 명령·인자 주입, 검색 경로 하이재킹 | 1번 SAST, 7번 행위, 9번 입력 |
| 파일 처리 | 캡처 다운로드, DNS 목록 가져오기, 설정·리비전 | 경로 이탈, 대용량 입력 | 9번 입력 |
| 비밀정보 | 관리자 비밀번호 해시, WireGuard 개인키, TLS 키 | 노출, 기본 자격 증명 | 3번 비밀정보, 10번, F6 |
| 방화벽 적용 | apply → confirm → 자동 롤백 | 관리 접속 차단, FAC 밖 규칙 훼손 | F1–F3 (기능 감사 증거) |
| 외부 통신 | DNS 목록 URL 가져오기, 규칙 업데이트 | SSRF, 의도치 않은 외부 통신 | 6번 네트워크 |
| 공급망 | Python 패키지 15개(런타임), OS 패키지, Swagger UI CDN | 알려진 취약점, 외부 스크립트 | 2번 SCA, 5번, SA-05 |

해당하지 않는 위험: 데이터베이스 서버, 원격 SSH 명령, 컨테이너, 모바일 수집은 FAC에 없습니다. 분석 데이터는 로컬 SQLite 하나이고 외부 접속이 없습니다.

## 2. 수행한 검사

도구는 모두 `~/.local/share/fac-sec/`(사용자 영역)에 설치했고 sudo를 쓰지 않았습니다. 내려받은 도구는 배포처의 SHA-256 값과 대조했습니다(Gitleaks 체크섬 파일, ZAP GitHub 릴리스 digest, Temurin JRE API 체크섬, ClamAV는 Ubuntu 서명 저장소 .deb).

| ID | 분야 | 도구·버전 | 대상 | 명령(요약) | 종료 코드 |
|---|---|---|---|---|---|
| 01 | SAST | Bandit 1.9.4, Semgrep 1.188.0 (규칙 325개) | backend 9,337줄, JS·HTML·셸 138개 파일 | `run_static.sh` | Bandit 1(경고 있음), Semgrep 0 |
| 02 | SCA | pip-audit 2.10.1 | 런타임 15, 개발 25 패키지 | `pip-audit -r freeze-*.txt` | 0 |
| 03 | 비밀정보 | Gitleaks 8.30.1 | 이력 12커밋 + 배포 트리(git archive) | `gitleaks git .`, `gitleaks dir <archive>` | 0, 0 |
| 04 | DAST | OWASP ZAP 2.17.1 (Temurin JRE 21) | 격리 netns의 FAC 서버, 관리자 세션 | `run_dast.sh` (`zap_plan.yaml`) | 0 |
| 05 | 악성코드 | ClamAV 1.5.4, daily 28206, 시그니처 3,628,211 | 배포 tar.gz, 풀린 파일, /opt/fac (2,803개 파일) | `clamscan -r --scan-archive` | 0 |
| 06 | 네트워크 | TShark 3.6.2 + Playwright/Chrome | 격리 netns, 더미 기본 경로 | `run_observe.sh` | 0 |
| 07 | 행위 | strace 5.16 | FAC 서버와 하위 프로세스 | `run_observe.sh` | 0 |
| 08 | 무결성 | sha256sum | 커밋 파일 전체, tar.gz, /opt/fac | `integrity.sh make/check` | 1 (설치본 불일치, 아래) |
| 09 | 입력 검증 | pytest | 모델·주입·경로 테스트 | `run_static.sh` | 0 |
| 10 | 접근 통제 | pytest (FastAPI TestClient로 실제 HTTP 처리 경로) | API 118개 전수, CSRF, 로그인 | `run_static.sh` | 0 |

격리 방식(04, 06, 07): `unshare -rn`으로 새 사용자·네트워크 네임스페이스를 만들고 그 안에서 FAC 서버와 스캐너를 함께 실행했습니다. 네임스페이스에는 루프백(04) 또는 루프백과 더미 인터페이스(06·07)만 있어 검사 트래픽이 호스트 네트워크, 관리망, 인터넷에 닿지 않습니다. 네임스페이스 안의 "root"는 호스트에서 일반 사용자(uid 1000) 권한이므로 실제 방화벽과 시스템 파일을 바꿀 수 없습니다. 데이터 폴더는 매번 새 임시 폴더, 관리자 비밀번호는 매번 무작위입니다.

## 3. 발견 사항과 위험 평가

### 3.1 실제 취약점 (수정)

| ID | 위험도 | 내용 | 악용 조건 | 수정 | 재검사 |
|---|---|---|---|---|---|
| SA-04 | High (조건부) | `FAC_ADMIN_PASSWORD` 없이 처음 실행하면 관리자 비밀번호가 코드에 박힌 기본값 | `install.sh` 없이 `run.sh` 운영 모드(0.0.0.0:8443)로 실행 | 기본값 제거, 무작위 비밀번호를 데이터 폴더 `initial-admin-password`(0600)에 저장 | `test_no_default_admin_password` |
| SA-01 | Medium | CSP·X-Frame-Options·nosniff 없음 (ZAP 수정 전 Medium 2종, Low 1종) | 다른 사이트의 프레임 삽입(클릭재킹), 스크립트 주입 시 2차 방어 없음 | 모든 응답에 헤더, 인라인 스크립트를 파일로 분리 | ZAP 재스캔, `test_security_headers`, GUI 32개 화면 CSP 위반 0 |
| SA-02 | Medium | 로그인 시도 제한 없음 | 네트워크에서 관리 포트 접근 가능 | 주소별 5분 10회 실패 → 429, 성공 시 초기화 | 테스트 3개, ZAP 재스캔에서 429 응답 확인 |
| SA-05 | Medium | `/api/docs`·`/redoc`이 무결성 검증 없는 외부 CDN 스크립트를 FAC 출처에서 실행(로그인 없이 열림) | CDN 또는 경로 오염 | Swagger UI는 `FAC_API_DOCS=1`일 때만, ReDoc 제거 | `test_swagger_ui_is_opt_in` |
| SA-03 | Low | 없는 사용자는 scrypt를 건너뛰어 응답이 빠름 | 응답 시간 측정 | 없는 사용자도 더미 솔트로 scrypt 1회 | `test_unknown_user_costs_one_scrypt` |
| SA-06 | Low (환경) | root 실행 시 PATH의 사용자 쓰기 가능 경로에서 명령을 찾음(strace에서 `~/.local/bin/nft` 등 시도 확인) | root가 오염된 PATH로 실행(`sudo -E` 등). systemd·sudo 기본값은 안전 | root면 PATH를 시스템 경로로 고정 | `test_root_command_lookup_ignores_user_path` |
| SA-12 | Low | `GET /api/captures/<아주 긴 이름>`이 `OSError ENAMETOOLONG`으로 500 | 로그인한 관리자 요청. 응답에 내부 정보 없음 | `OSError`를 404로 처리 | 매개변수 테스트(5,000자), 최종 ZAP |
| SA-13 | Low | `/api/dns/test`가 Lab PID 파일을 `exists()` 후 읽는 사이 동시 `/api/lab/destroy`가 파일을 지워 500 | 동시 요청 경쟁(ZAP 능동 스캔의 병렬 요청에서 재현) | 한 번만 읽고 없거나 쓰는 중이면 빈 상태 | `test_lab_pid_file_read_tolerates_concurrent_destroy`, 최종 ZAP |

### 3.2 오탐·해당 없음

| 도구 | 경고 | 판단 근거 |
|---|---|---|
| Bandit B608 (6건) | SQL 문자열 조립 | `analytics.py`: 열 이름은 허용 목록(`event_counts`), 집계 함수는 상수 사전, `step`은 `int()`, 값은 모두 `?` 바인딩 |
| Bandit B104 (5건), Semgrep bind-all (2건) | 0.0.0.0 바인딩 | `lab_agent.py`는 Lab 네임스페이스 안 실습 서버, `doctor.py`·`dnsfilter.py`는 포트 점검과 주소 문자열 비교 |
| Bandit B404/B603/B607 (6건) | subprocess | argv 목록, `shell=True` 없음. B607은 Lab 정리의 `ip` 호출 |
| Bandit B110 (5건) | try/except/pass | 정리·부가 작업의 의도된 무시 |
| Bandit B108 (1건) | /tmp | DNS 목록 가져오기 허용 경로. `resolve()` 후 다시 검사해 심볼릭 링크로 /etc/shadow 등 이탈 불가(`test_dns_engine`) |
| Semgrep insecure-file-permissions | `os.chmod(p, 0o700)` | 소유자 전용, 오히려 제한적 |
| Gitleaks generic-api-key | 테스트의 WireGuard 키 | wg(8) 매뉴얼 공개 예시 키. 지문 1개만 `.gitleaksignore` |
| ZAP Private IP Disclosure | `/api/openapi.json`의 192.168.10.10 | 스키마 예시 값(Lab 주소) |
| ZAP Suspicious Comments | `app.js` 주석 | 설명 주석, 비밀 없음 |

### 3.3 환경·설정에 따른 위험

- **SA-10 OS 보안 업데이트 대기**: python3.10 3.10.12-1~22.04.18 설치, jammy-security에 22.04.19 대기(`apt-get changelog`: ssl·tarfile 관련 CVE 포함). Suricata 6.0.4(Ubuntu universe)는 오래된 계열입니다. 제품 코드 문제가 아니며 운영자가 `sudo apt upgrade`로 적용합니다. 이번 작업에서는 시스템 패키지를 바꾸지 않았습니다.
- **SA-08 자체 서명 TLS**: 설치마다 새 키를 만들지만 브라우저가 신뢰하지 않습니다. 기관 인증서로 교체(`FAC_TLS_CERT`, `FAC_TLS_KEY`)를 권장합니다. HSTS는 자체 서명과 함께 쓰면 접속이 막힐 수 있어 넣지 않았습니다.
- 개발 모드(`run.sh --dev`)는 `FAC_AUTH=off`로 127.0.0.1에만 열립니다. 다른 주소에 열면 인증 없이 방화벽을 바꿀 수 있습니다(기존 문서화된 동작).

### 3.4 위험 수용

- **SA-07** CSP `style-src 'unsafe-inline'`: GUI가 요소 스타일을 직접 설정합니다. 스크립트는 `'self'`만 허용하므로 스크립트 주입은 막힙니다.
- **SA-09** `/api/openapi.json` 공개: 공개 소스와 같은 내용, 비밀 없음.
- **SA-11** 단일 관리자 역할(SYS-05 미구현).

### 3.5 검증하지 못한 위험

- 호스트 대상 적용·롤백(V3/V4), 실제 NIC·단말(V5–V8, V18–V20), 재부팅 복원(V23): 관리 NIC만 있는 장비라 자동화로 실행하지 않음.
- root 엔진 경로(실제 커널 변경)의 DAST·행위 관찰: 격리 네임스페이스 안 사용자 권한으로만 실행. 커널 동작은 기능 감사(2026-12-09)의 Lab 검증으로 대신함.
- 수동 침투 테스트, 장시간 퍼징, 외부 감사, 코드 서명.
- 설치본 `/opt/fac`에 대한 동적 검사: 검사 당시 설치본은 이전 빌드(`f4c186f`)였습니다. v0.3.0 설치 후에는 서비스 동작만 확인하고 동적 검사를 다시 하지 않았습니다.

## 4. 재검사

| 검사 | 수정 전 | 수정 후 |
|---|---|---|
| ZAP (`a96266f`) | 비인증 스캔: Medium 2종(CSP 없음, 클릭재킹 헤더 없음), Low 2종 | 인증 스캔(요청 44,848건, 인증 99.9%, 13분 52초): High 1종(오탐), Medium 2종(오탐 1, 위험 수용 1), Low 3종(오탐), 500 응답 0건 |
| 보안 헤더 테스트 | 헤더 없음 | 4개 경로 모두 CSP·XFO·nosniff·Referrer-Policy |
| GUI CSP 위반 (Chrome 콘솔, 32개 화면) | CSP 없음 | 0 |
| 로그인 10회 실패 후 | 계속 401 | 429 + Retry-After |
| 기본 비밀번호 로그인 | 성공(`install.sh` 없이) | 실패, 무작위 비밀번호 파일 0600 |
| `/api/docs`, `/redoc` | 200 (외부 CDN) | 404 (opt-in 시 `/api/docs`만 200) |
| root PATH | 상속 | 시스템 경로 고정 |

DAST 1차 스캔(수정 전)은 AF `replacer` 작업의 세션 쿠키가 적용되지 않아 비인증 상태였습니다(401 응답 40,073건). 원인을 고쳐 ZAP `-config replacer.full_list` 방식으로 세션과 CSRF 헤더를 넣었고, 수정 후 스캔은 인증 상태로 진행됐습니다. 따라서 수정 전후 비교는 비인증 화면에서도 보이는 헤더 경고에 한정됩니다.

중간 재스캔 기록: `b1427b6` 인증 스캔에서 SA-12(500)와 오탐 High 2종(Path Traversal, Spring4Shell)이 나왔고, `60f6432` 스캔에서 SA-13(500)이 나왔습니다. 둘 다 고친 뒤 `a96266f`에서 정적 검사·DAST·관찰을 처음부터 다시 실행했습니다. 오탐 확인은 직접 요청으로 했습니다: `iface`에 `../../etc/passwd`, `/etc/passwd`를 넣으면 400 "invalid interface", `class.module.classLoader` 매개변수는 무시되고 정상 응답과 같습니다.

## 5. 기능 회귀 검증

| 묶음 | 결과 |
|---|---|
| 백엔드 전체(비 root, `junit-backend.xml`) | 419개 중 367 통과, 0 실패, 52 skip(root·커널 필요) |
| 보안 회귀 테스트 `test_security_assurance.py` | 26개 통과 (입력 68개·접근 통제 20개 묶음에 포함) |
| GUI·교육 e2e (`test_gui_smoke.py`, `test_edu_smoke.py`, `test_trust.py`) | 22개 중 21 통과, 1 skip(root·실제 Lab 필요) |

root가 필요한 커널 통합 테스트(52개 skip)는 이번 수정이 닿지 않는 부분(nft·netns 엔진)이라 다시 실행하지 않았습니다. 바뀐 부분은 인증·헤더·PATH·프런트엔드이며 모두 비 root 테스트로 확인됩니다. 단, root로 실행할 때만 동작하는 SA-06 경로는 `geteuid`를 바꿔 끼운 단위 테스트로만 확인했습니다.

### 검증 커밋 이후 변경

최종 검사 대상은 `a96266f`입니다. v0.3.0 릴리스까지의 제품 파일 변경은 `backend/fac/__init__.py`(버전), `frontend/js/pages/trust.js`("배포 빌드" 문구), `frontend/css/app.css`(보안 검증 화면 모바일 배치) 3개이며 보안 동작과 무관합니다. 그 밖에는 생성된 데이터·문서, 검사 스크립트, 원격 `master`의 문서 커밋 병합입니다. 따라서 v0.3.0 설치본을 `a96266f` 기준 SHA-256 목록과 대조하면 이 파일들이 다르게 나오며, 릴리스 목록(`SHA256SUMS-v0.3.0.txt`, GitHub Release)과 대조해야 합니다. CSS 수정 뒤에는 `test_trust.py`를 다시 실행해 통과를 확인했습니다. ClamAV DB 버전(`clamav.version`)은 같은 DB로 검사 뒤에 다시 조회해 기록했습니다.

## 6. 증거 위치

| 구분 | 위치 | 공개 |
|---|---|---|
| 원본(도구 출력, pcap, strace, 서버 로그) | `.security/evidence/` (git 무시) | 아니오. pcap에 일회용 테스트 세션 쿠키가 있음(서버는 검사 후 삭제) |
| 공개 증거(비식별) | `frontend/data/evidence/<날짜>/` | 예. 사용자 경로를 `~`/`<repo>`로 바꿈, 비밀 문자열 검사 후 기록 |
| 화면 데이터 | `frontend/data/security-trust.json` | 예 |
| 검토된 판정 | `tests/security/assessment.json` | 예 |
| 검사 스크립트 | `tests/security/` | 예 |

다시 실행하는 순서(sudo 불필요):

```bash
tests/security/run_static.sh .security/evidence/<run>/static
tests/security/run_dast.sh ~/.local/share/fac-sec/ZAP_2.17.1 ~/.local/share/fac-sec/jre .security/evidence/<run>/zap
tests/security/run_observe.sh .security/evidence/<run>/observe
python3 tests/security/build_trust_data.py .security/evidence/<run>/static <zap-before> .security/evidence/<run>/zap .security/evidence/<run>/observe
```

`build_trust_data.py`는 검사 결과가 `assessment.json`의 검토 내용과 다르면(새 경고, 실패한 테스트, 인증되지 않은 DAST 등) 데이터를 만들지 않고 멈춥니다.

## 7. 배포 판단

- 중대한 인증 우회, 임의 명령 실행, 비밀정보 유출, 데이터 파괴 가능성: 이번 범위에서 미해결 건 없음.
- 남은 일: OS 보안 업데이트 적용, 호스트 대상 롤백(V3/V4) 실장비 검증, 기관 TLS 인증서.
- v0.3.0 공개와 설치본 반영 결과는 `VERIFICATION.md`와 GitHub Release에 기록합니다.
