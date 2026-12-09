# HackNyang FAC 보안 검증 현황 (Security & Trust)

> 이 문서는 `tests/security/build_trust_data.py`가 실제 검사 결과에서 만든 `frontend/data/security-trust.json`을 옮긴 것입니다. 콘솔 **시스템 › 보안 검증** 화면과 로그인 전 `/trust.html`이 같은 데이터를 보여 줍니다. 직접 고치지 말고 검사를 다시 실행해 만드세요.

이 기록은 안전을 보장하는 인증이 아닙니다. 무엇을 어떤 도구로 검사했고, 무엇을 고쳤으며, 무엇을 검사하지 못했는지 적은 것입니다.

## 요약

| 항목 | 값 |
|---|---|
| 제품 | HackNyang FAC 0.3.0 |
| 검증한 커밋 | `a96266f4eb01b53ad595c4baa155790b9b7191f1989c0a6ea92c70a147cf16c3` (2026-12-10) |
| 최종 검사 | 2026-12-10T00:39:19+09:00 |
| 배포 빌드 | v0.3.0 릴리스는 이 검증 커밋(당시 버전 표기 0.2.1)에서 제품 파일 backend/fac/__init__.py, frontend/css/app.css, frontend/js/pages/trust.js만 바꾼 빌드입니다. 버전 문자열과 이 화면의 문구·모바일 배치이며, 서버 인증·API·엔진 코드는 검증한 것과 같습니다. 릴리스 전체 파일의 SHA-256 목록은 GitHub Release에 따로 올립니다. |
| 공통 검사 실제 실행 | 10개 중 10개 |
| 상태별 개수 | PASS 9, ACCEPTED RISK 1 |
| 미해결 중대(Critical/High) 위험 | 없음 |
| 결과 유효 기간 | 검사일로부터 90일 (지나면 화면에 경고) |

## 검증 범위

검증 대상은 HackNyang FAC 소스 커밋 a96266f4eb01b53ad595c4baa155790b9b7191f1989c0a6ea92c70a147cf16c3(버전 표기 0.2.1, v0.3.0 릴리스의 기준)입니다. 정적 검사(Bandit, Semgrep), 의존성 검사(pip-audit), 비밀정보 검사(Gitleaks, 저장소 이력 12개 커밋), 악성코드 검사(ClamAV)는 이 커밋 전체를 대상으로 했습니다. 동적 검사(OWASP ZAP)와 네트워크·행위 관찰(tshark, strace)은 루프백만 있는 격리 네트워크 네임스페이스에서, 합성 데이터와 관리자 로그인 세션으로 띄운 FAC 서버를 대상으로 했습니다. 실제 호스트 방화벽, 관리망, 외부 시스템은 검사하거나 변경하지 않았습니다. 방화벽 데이터 경로는 기능 감사(2026-12-09)에서 Practice Lab(veth/netns)으로 검증했으며 실제 물리 NIC 경로는 검증하지 않았습니다.

## 공통 보안 검사 10개 분야

| ID | 검사 | 도구 | 결과 | 검증 일자 |
|---|---|---|---|---|
| 01 | SAST 정적 소스 검사 | Bandit 1.9.4, Semgrep 1.188.0 | **PASS** | 2026-12-10 |
| 02 | SCA 의존성 취약점 | pip-audit 2.10.1 | **PASS** | 2026-12-10 |
| 03 | 비밀정보 노출 검사 | Gitleaks 8.30.1 | **PASS** | 2026-12-10 |
| 04 | DAST 실행 중 웹·API 검사 | OWASP ZAP 2.17.1 | **ACCEPTED RISK** | 2026-12-10 |
| 05 | 악성코드 검사 | ClamAV 1.5.4 | **PASS** | 2026-12-10 |
| 06 | 네트워크 외부 통신 분석 | TShark 3.6.2, Playwright + Chrome | **PASS** | 2026-12-10 |
| 07 | 프로세스·파일 행위 분석 | strace 5.16 | **PASS** | 2026-12-10 |
| 08 | 무결성 검사 | SHA-256 (sha256sum) GNU coreutils | **PASS** | 2026-12-10 |
| 09 | 입력·명령·경로 검증 | pytest | **PASS** | 2026-12-10 |
| 10 | 인증·인가·권한 통제 | pytest | **PASS** | 2026-12-10 |

### 01 SAST 정적 소스 검사 — PASS

- **무엇을 검사했나**: 백엔드 Python 9337줄 전체(Bandit), 백엔드·프런트엔드 JavaScript·설치 스크립트 138개 파일(Semgrep 규칙 325개: python, javascript, security-audit, secrets).
- **실제 결과**: Bandit 경고 24건(High 0, Medium 12, Low 12), Semgrep 경고 3건. 모두 실행 경로를 확인했고 실제 취약점은 없었습니다.
- **발견한 문제**: SQL 문자열 조립(B608): 테이블 열·집계 함수가 코드 안 상수나 허용 목록에서만 오고 값은 모두 바인딩 변수 → 오탐. 0.0.0.0 바인딩(B104): Lab 네임스페이스 안 실습 에이전트와 포트 점검 → 의도된 동작. subprocess(B404/B603/B607): 모든 외부 명령이 셸 없이 argv 목록으로 실행됨(runner.py). /tmp 경로(B108): DNS 목록 가져오기 허용 경로로, 심볼릭 링크를 따라간 실제 경로를 다시 검사함. 0o700 권한(Semgrep): 오히려 제한적인 권한 → 오탐.
- **수정과 재검사**: 코드 수정이 필요한 SAST 경고는 없었습니다. root 실행 시 명령 검색 경로는 행위 분석에서 찾아 따로 고쳤습니다(SA-06).
- **검사하지 못한 부분**: 프런트엔드는 Bandit 대상이 아니며 Semgrep 공개 규칙만 썼습니다. 정적 분석은 논리 오류와 인가 누락을 모두 찾지 못하므로 접근 통제는 10번 검사로 따로 확인했습니다.
- **도구 공식 문서**: [Bandit](https://bandit.readthedocs.io/), [Semgrep](https://semgrep.dev/docs/)
- **공개 증거**: [bandit-findings.json](../frontend/data/evidence/20261210/bandit-findings.json), [semgrep-findings.json](../frontend/data/evidence/20261210/semgrep-findings.json)

### 02 SCA 의존성 취약점 — PASS

- **무엇을 검사했나**: 설치 시 들어가는 런타임 Python 패키지 15개(requirements.txt를 새 가상환경에 설치해 고정한 목록)와 개발·테스트 패키지 25개. 프런트엔드는 외부 JavaScript 패키지가 없습니다(빌드 단계·CDN 없음).
- **실제 결과**: 알려진 취약점: 런타임 0건, 개발 0건.
- **발견한 문제**: Python 패키지에는 없음. 검사 범위 밖의 OS 패키지에서 대기 중인 보안 업데이트를 찾았습니다(SA-10).
- **수정과 재검사**: 해당 없음.
- **검사하지 못한 부분**: nftables, Suricata, dnsmasq, WireGuard, tcpdump, OpenSSL, Python 인터프리터 같은 OS 패키지는 pip-audit 대상이 아닙니다. 설치 시점의 Ubuntu 보안 업데이트 적용 여부가 실제 위험을 좌우합니다.
- **도구 공식 문서**: [pip-audit](https://pypi.org/project/pip-audit/)
- **공개 증거**: [pip-audit-runtime.json](../frontend/data/evidence/20261210/pip-audit-runtime.json), [pip-audit-dev.json](../frontend/data/evidence/20261210/pip-audit-dev.json)

### 03 비밀정보 노출 검사 — PASS

- **무엇을 검사했나**: Git 이력 전체(12개 커밋)와 현재 작업 트리.
- **실제 결과**: 검토 후 예외 처리한 2건(같은 값의 이력·트리 위치)을 빼면 0건.
- **발견한 문제**: 1건: 테스트 코드의 WireGuard 키. wg(8) 매뉴얼에 실린 공개 예시 키로, 개인키를 API 응답에서 가리는지 확인하는 테스트 값입니다 → 오탐(SA-S1).
- **수정과 재검사**: .gitleaksignore에 그 지문만 등록했습니다. 다른 값은 계속 탐지됩니다.
- **검사하지 못한 부분**: 설치된 서버의 /etc/fac, 데이터 폴더(실제 비밀번호·키가 있는 곳)는 저장소 밖이라 검사 대상이 아닙니다.
- **도구 공식 문서**: [Gitleaks](https://github.com/gitleaks/gitleaks)
- **공개 증거**: [gitleaks-history.json](../frontend/data/evidence/20261210/gitleaks-history.json), [gitleaks-tree.json](../frontend/data/evidence/20261210/gitleaks-tree.json)

### 04 DAST 실행 중 웹·API 검사 — ACCEPTED RISK

- **무엇을 검사했나**: 격리 네임스페이스의 FAC 서버에 관리자 세션으로 접속해 OpenAPI의 API 118개와 GUI를 수집(spider)한 뒤 수동·능동 스캔(기본 정책, 최대 30분). 수정 후 요청 44848건 중 99.9%가 인증된 상태로 처리됐습니다.
- **실제 결과**: 수정 전(비인증 스캔): Medium 2종(CSP 없음, 클릭재킹 방어 헤더 없음), Low 2종. 수정 후(인증 스캔): High 1종, Medium 2종, Low 3종. High 1종 전부와 Medium 1종(Application Error Disclosure)은 오탐으로 확인했고, 남은 Medium 1종(CSP 인라인 스타일 허용)은 위험 수용입니다.
- **발견한 문제**: 실제 문제 3건: 보안 헤더 부재(SA-01), 아주 긴 캡처 파일 이름에 500 오류(SA-12), Lab 상태 읽기와 Lab 삭제가 겹칠 때 500 오류(SA-13). 뒤의 둘은 인증 재스캔에서 발견했습니다. 오탐: Path Traversal(iface는 인터페이스 이름 정규식으로 '/'를 거부하고 tcpdump 인자로만 쓰며 파일을 열지 않음), Spring4Shell(이전 재스캔에서만 나옴, Java 취약점이며 FAC는 Python), Application Error Disclosure(Suricata 설정 예시 주석의 'internal errors' 문구), JSON 응답의 XSS 약점(JSON 형식 + nosniff, GUI는 텍스트 노드로만 표시), 사설 IP(관리자 설정의 Lab 주소), 타임스탬프.
- **수정과 재검사**: CSP, X-Frame-Options, X-Content-Type-Options, Referrer-Policy를 모든 응답에 추가하고, 긴 이름은 404로, 동시 삭제 경쟁은 빈 상태로 처리했습니다. 같은 ZAP 계획으로 최종 커밋을 다시 스캔했습니다. 로그인 반복 시도는 429 응답 389건으로 제한됐습니다.
- **검사하지 못한 부분**: 1차 스캔은 세션 주입이 적용되지 않아 비인증 상태였습니다(수정 전 비교는 헤더 항목에 한정). 엔진이 실제 커널을 바꾸는 root 경로, 장시간·고강도 퍼징, 수동 침투 테스트는 하지 않았습니다. 로그아웃·비밀번호 변경 API는 세션 유지를 위해 능동 스캔에서 뺐습니다.
- **도구 공식 문서**: [OWASP ZAP](https://www.zaproxy.org/docs/automate/automation-framework/)
- **공개 증거**: [zap-before-alerts.json](../frontend/data/evidence/20261210/zap-before-alerts.json), [zap-after-alerts.json](../frontend/data/evidence/20261210/zap-after-alerts.json)

### 05 악성코드 검사 — PASS

- **무엇을 검사했나**: 이 커밋의 배포용 소스 묶음(tar.gz, 압축 안까지)과 풀린 파일, 그리고 설치본 /opt/fac(가상환경 포함). 시그니처 3628211개, daily DB 28206.
- **실제 결과**: 2803개 파일 검사, 감염 0건.
- **발견한 문제**: 없음.
- **수정과 재검사**: 해당 없음.
- **검사하지 못한 부분**: 시그니처 기반 검사라 알려지지 않은 악성코드는 찾지 못합니다. .deb·OVA 배포본은 아직 없어 검사하지 않았습니다.
- **도구 공식 문서**: [ClamAV](https://docs.clamav.net/)
- **공개 증거**: [clamscan-summary.txt](../frontend/data/evidence/20261210/clamscan-summary.txt)

### 06 네트워크 외부 통신 분석 — PASS

- **무엇을 검사했나**: 격리 네임스페이스에 더미 기본 경로를 두고, 밖으로 나가려는 모든 패킷을 tshark로 기록했습니다. 그동안 API 59개를 호출하고 GUI 32개 화면을 브라우저로 열었습니다.
- **실제 결과**: FAC 서버의 외부 연결 0건, GUI가 보낸 외부 요청 0건(외부 CDN·글꼴·분석 스크립트 없음).
- **발견한 문제**: 캡처에 보인 외부 DNS 질의는 Chrome 자체 기능(자동완성·gstatic)이고 FAC 요청이 아닙니다(서버 strace와 페이지 요청 기록으로 구분). 127.0.0.1:5037 연결 시도는 FAC가 캡처 인터페이스를 나열할 때 tshark의 Android 플러그인이 시도한 로컬 연결입니다.
- **수정과 재검사**: 해당 없음. Swagger UI(외부 CDN 스크립트)는 기본 비활성화했습니다(SA-05).
- **검사하지 못한 부분**: 사용자가 켜는 기능은 의도된 외부 통신을 합니다: DNS 차단 목록 URL 가져오기, 침입 방지 규칙 업데이트, VPN. 이 기능들의 통신은 이번 관찰에서 실행하지 않았습니다.
- **도구 공식 문서**: [TShark](https://www.wireshark.org/docs/man-pages/tshark.html), [Playwright + Chrome](https://playwright.dev/python/)
- **공개 증거**: [observe.json](../frontend/data/evidence/20261210/observe.json)

### 07 프로세스·파일 행위 분석 — PASS

- **무엇을 검사했나**: 6번과 같은 작업 동안 FAC 서버와 모든 하위 프로세스의 명령 실행, 파일 쓰기, 소켓 연결을 기록했습니다.
- **실제 결과**: 실행한 프로그램은 모두 시스템 경로의 정해진 도구였습니다: /usr/bin/cat, /usr/bin/journalctl, /usr/bin/pgrep, /usr/bin/suricata, /usr/bin/systemctl, /usr/bin/tcpdump, /usr/bin/tshark, /usr/bin/wg, /usr/lib/x86_64-linux-gnu/wireshark/extcap/ciscodump, /usr/lib/x86_64-linux-gnu/wireshark/extcap/sdjournal, /usr/lib/x86_64-linux-gnu/wireshark/extcap/udpdump, /usr/sbin/conntrack, /usr/sbin/dnsmasq, /usr/sbin/ip, /usr/sbin/nft, /usr/sbin/tc. 데이터 폴더와 임시 파일 밖에 쓴 파일은 없었습니다.
- **발견한 문제**: 명령을 찾을 때 PATH의 사용자 쓰기 가능 경로(~/.local/bin 등)부터 시도했습니다. root가 오염된 PATH로 FAC를 실행하면 가짜 명령이 실행될 수 있는 조건이었습니다(SA-06).
- **수정과 재검사**: root로 실행하면 PATH를 root 소유 시스템 경로로 고정하고 테스트로 확인했습니다.
- **검사하지 못한 부분**: root 권한으로 엔진이 실제 커널을 바꾸는 경로는 이 관찰에서 실행하지 않았습니다(기능 감사의 Lab 검증으로 대신함).
- **도구 공식 문서**: [strace](https://man7.org/linux/man-pages/man1/strace.1.html)
- **공개 증거**: [behaviour.json](../frontend/data/evidence/20261210/behaviour.json)

### 08 무결성 검사 — PASS

- **무엇을 검사했나**: 검증 커밋의 모든 파일 436개에 대한 SHA-256 목록과 배포용 소스 묶음의 SHA-256, 그리고 설치본 /opt/fac 대조.
- **실제 결과**: 목록 생성 완료(목록 자체의 SHA-256 942268724829cc268e172a6c3b29b8d392b66f1e2ed143c82df1eb2b11047f02). 설치본 대조: 225 of 436 files differ or are missing. 설치본은 이전 빌드입니다(위 '설치본' 참고).
- **발견한 문제**: 설치본과 검증 빌드가 다릅니다. 변조가 아니라 재설치 전이기 때문입니다. 설치본은 커밋 f4c186f 목록과 대조해 0 of 251 files differ or are missing입니다.
- **수정과 재검사**: 설치는 사용자 판단으로 남겼습니다. 설치 후 tests/security/integrity.sh check로 같은 목록에 대조할 수 있습니다.
- **검사하지 못한 부분**: 서명(GPG 등)은 없습니다. 목록은 저장소와 같은 경로로 배포되므로 저장소 자체가 바뀌면 함께 바뀔 수 있습니다.
- **도구 공식 문서**: [SHA-256 (sha256sum)](https://man7.org/linux/man-pages/man1/sha256sum.1.html)
- **공개 증거**: [SHA256SUMS](../frontend/data/evidence/20261210/SHA256SUMS), [summary.json](../frontend/data/evidence/20261210/summary.json)

### 09 입력·명령·경로 검증 — PASS

- **무엇을 검사했나**: 설정 모델 검증, 명령 인자 주입(tcpdump 필터, IPv6 scope id, Suricata 규칙, 인터페이스 이름), DNS 목록 가져오기 경로·크기 제한, 객체 이름의 셸·경로 문자, 캡처 파일 다운로드 경로 이탈.
- **실제 결과**: 68개 테스트 통과, 실패 0.
- **발견한 문제**: 새로 발견한 입력 검증 결함은 없습니다.
- **수정과 재검사**: API 경계 회귀 테스트(객체 이름 페이로드, 캡처 경로)를 추가했습니다.
- **검사하지 못한 부분**: 가능한 모든 입력을 시험하지 않았습니다. 퍼징은 ZAP 능동 스캔 범위에 한정됩니다.
- **도구 공식 문서**: [pytest](https://docs.pytest.org/)
- **공개 증거**: [summary.json](../frontend/data/evidence/20261210/summary.json)

### 10 인증·인가·권한 통제 — PASS

- **무엇을 검사했나**: OpenAPI에서 뽑은 API 118개 전부에 대해 로그인 없이 요청(401이어야 함), 로그인 후 CSRF 헤더 없이 변경 요청(403이어야 함), 로그인 시도 제한, 기본 비밀번호, 사용자 이름 시간차, 세션 쿠키 속성.
- **실제 결과**: 20개 테스트 통과, 실패 0. 로그인 없이 열리는 API는 login, logout, session 3개뿐입니다.
- **발견한 문제**: 로그인 시도 제한 없음(SA-02), 사용자 이름 시간차(SA-03), install.sh 없이 실행할 때의 기본 비밀번호(SA-04).
- **수정과 재검사**: 세 가지 모두 고치고 회귀 테스트를 추가했습니다.
- **검사하지 못한 부분**: 관리자 계정 하나와 관리자 역할 하나만 있습니다(역할 분리 미구현). 세션은 서버 메모리에 있어 재시작하면 모두 로그아웃됩니다.
- **도구 공식 문서**: [pytest](https://docs.pytest.org/)
- **공개 증거**: [summary.json](../frontend/data/evidence/20261210/summary.json)

## FAC 특화 검증

| ID | 검증 | 결과 | 일자 | 내용 |
|---|---|---|---|---|
| F1 | 규칙 적용 후 자동 롤백 (Lab) | **PASS** | 2026-12-09 | root 검증 3회(2026-12-09) 모두 자동 롤백 PASS. 실제 호스트 대상(관리망이 걸린 인터페이스)의 적용·롤백은 F2 참고. |
| F2 | 호스트 대상 적용·롤백 | **NOT TESTED** | – | 실행하지 않음. 검증 장비에는 관리용 NIC 하나뿐이라, 자동화로 호스트에 적용하면 관리 접속이 끊길 수 있습니다. 별도 NIC가 있는 VM에서 사용자가 직접 실행해야 합니다(V3/V4). |
| F3 | FAC 소유 테이블만 변경 | **PASS** | 2026-12-09 | root 검증 전후 호스트 nft 규칙 해시·경로·주소 동일.  |
| F4 | 명령 실행 경로 (셸 없음) | **PASS** | 2026-12-10 | shell=True·os.system 사용 0건(Bandit B602/B605 없음). 인자 주입 테스트 통과(9번).  |
| F5 | 자동 차단이 관리자를 막지 않음 | **PASS** | 2026-12-10 | test_active_response_never_blocks_protected_infrastructure 통과.  |
| F6 | 비밀 보관 (WireGuard 개인키) | **PASS** | 2026-12-10 | 관련 테스트 통과.  |

## 발견 사항과 보완 이력

공격 절차, 인증정보, 내부 경로는 싣지 않습니다.

| ID | 유형 | 위험도 | 처리 | 위험 | 재검사 | 남은 제한 |
|---|---|---|---|---|---|---|
| SA-01 | 보안 헤더 부재 | Medium | 수정됨 (`a96266f`) | 다른 사이트가 FAC 화면을 숨겨 넣어 클릭을 유도하거나(클릭재킹), 스크립트 주입 시 막을 장치가 없음. | ZAP 재스캔에서 해당 경고 0건, GUI 32개 화면 CSP 위반 0건, 헤더 테스트 통과. | 인라인 스타일은 허용(SA-07). |
| SA-02 | 로그인 시도 제한 없음 | Medium | 수정됨 (`a96266f`) | 비밀번호를 무제한으로 대입해 볼 수 있음. | 같은 주소에서 5분 안에 10번 실패하면 429. 테스트와 ZAP 재스캔에서 확인. | 주소를 바꿔 가며 시도하면 제한이 늦어집니다. 계정 잠금은 일부러 두지 않았습니다(관리자 잠금 방지). |
| SA-03 | 응답 시간으로 사용자 이름 추측 | Low | 수정됨 (`a96266f`) | 없는 사용자는 해시 계산을 건너뛰어 더 빨리 응답. | 있는·없는 사용자 모두 scrypt 1회 계산 테스트 통과. | 없음. |
| SA-04 | 기본 관리자 비밀번호 | High | 수정됨 (`a96266f`) | install.sh 없이 서버를 처음 실행하면 모두가 아는 기본 비밀번호의 관리자 계정이 만들어짐. 운영 모드는 모든 인터페이스에서 접속을 받음. | 기본값 제거: 처음 비밀번호를 무작위로 만들어 데이터 폴더에 0600 파일로 저장. 테스트 통과. | install.sh 경로는 원래 무작위 비밀번호를 썼습니다. 이미 만들어진 계정은 바뀌지 않으므로 기존 설치는 비밀번호를 바꿨는지 확인해야 합니다. |
| SA-05 | 외부 CDN 스크립트 (API 문서 화면) | Medium | 수정됨 (`a96266f`) | /api/docs와 /redoc이 무결성 검증 없이 외부 CDN 스크립트를 FAC 출처에서 실행. CDN이 오염되면 관리자 세션으로 방화벽을 조작할 수 있음. | 기본으로 꺼짐(FAC_API_DOCS=1일 때만 켜짐), /redoc 제거. 테스트 통과. | 켜면 같은 위험이 돌아옵니다. API 스키마는 /api/openapi.json으로 계속 제공됩니다. |
| SA-06 | root 실행 시 명령 검색 경로 | Low | 수정됨 (`a96266f`) | root가 사용자 쓰기 가능 경로를 포함한 PATH로 FAC를 실행하면 같은 이름의 가짜 명령이 root로 실행될 수 있음. systemd·sudo 기본 설정에서는 해당 없음. | root면 PATH를 시스템 경로로 고정. 테스트 통과. | 없음. |
| SA-12 | 처리되지 않은 오류 (캡처 다운로드) | Low | 수정됨 (`60f6432`) | 아주 긴 파일 이름을 주면 서버 내부 오류(500)로 응답. 로그인한 관리자만 호출 가능하고 응답에 내부 정보는 없었음. | 404로 처리. 회귀 테스트 추가, 최종 ZAP 재스캔에서 확인. | 없음. |
| SA-13 | 처리되지 않은 오류 (동시 요청 경쟁) | Low | 수정됨 (`a96266f`) | Lab 상태를 읽는 요청과 Lab 삭제 요청이 겹치면 파일이 사라져 서버 내부 오류(500). 가용성·안정성 문제이며 데이터 노출은 없음. | 파일을 한 번만 읽고 없거나 쓰는 중이면 빈 상태로 처리. 회귀 테스트 추가, 최종 ZAP 재스캔에서 500 응답 확인. | 없음. |
| SA-07 | CSP에서 인라인 스타일 허용 | Medium | 위험 수용 | 스타일 주입 여지가 남음. 스크립트는 FAC 자체 파일만 실행되므로 스크립트 주입은 막힘. | ZAP가 Medium('CSP: style-src unsafe-inline')으로 표시. GUI가 요소 스타일을 직접 설정하는 구조라 지금 막으면 화면이 깨짐. | 다음 UI 정리 때 인라인 스타일을 줄여 제거 검토. |
| SA-08 | 자체 서명 TLS 인증서 | Medium | 위험 수용 | 브라우저 경고에 익숙해진 사용자가 가짜 인증서를 받아들이면 중간자 공격에 노출. | 설치 시 서버마다 새 키를 만듭니다. 교실·기관 배포는 기관 인증서로 바꿔야 합니다(FAC_TLS_CERT, FAC_TLS_KEY). | HSTS는 자체 서명 인증서와 함께 쓰면 접속이 막힐 수 있어 넣지 않았습니다. |
| SA-09 | API 스키마 공개 | Info | 위험 수용 | /api/openapi.json은 로그인 없이 열림. 스키마는 공개 소스와 같고 비밀정보가 없음. | ZAP 'Private IP Disclosure'는 스키마 예시 주소(문서용 사설 주소)라 오탐. | 없음. |
| SA-10 | OS 보안 업데이트 대기 (환경) | Medium | 미해결 | 검증 장비의 python3.10 보안 업데이트(jammy-security 3.10.12-1~22.04.19, ssl·tarfile 관련 CVE 포함)가 적용되지 않음. Suricata는 Ubuntu universe의 6.0.4로 오래된 계열. | 제품 코드가 아니라 설치 환경 문제입니다. 적용은 운영자가 sudo apt upgrade로 합니다. | 설치 안내에 보안 업데이트 적용 권장 필요. |
| SA-11 | 단일 관리자 역할 | Info | 위험 수용 | 학습자와 관리자 권한을 나눌 수 없음(SYS-05 미구현). | 알려진 제품 범위 제한. | 교실에서는 학습자에게 관리자 계정을 주지 말아야 합니다. |
| SA-S1 | 비밀정보 검사 경고 | Info | 오탐 | 테스트의 WireGuard 키는 wg(8) 매뉴얼의 공개 예시 키. | 지문 1개만 예외 처리, 재검사 0건. | 없음. |

## 알려진 한계와 미검증 항목

- 이 기록은 '안전하다'는 보장이 아니라, 위 범위에서 위 도구로 검사한 결과입니다.
- 설치본(/opt/fac)은 이전 빌드라 이번 수정이 적용되지 않았습니다. 재설치(sudo ./install.sh)는 운영 서비스를 재시작하므로 사용자 판단으로 남겼습니다.
- 호스트 대상 적용·롤백, 실제 물리 NIC와 클라이언트 단말, 재부팅 후 복원은 검증하지 않았습니다(V3–V8, V18–V20, V23).
- 수동 침투 테스트, 외부 기관 감사, 코드 서명은 하지 않았습니다.
- OS 패키지(Suricata, dnsmasq, nftables, OpenSSL 등)의 취약점은 설치 환경의 업데이트 상태에 달려 있으며 이번 의존성 검사 범위 밖입니다.
- 새 취약점은 매일 공개됩니다. 검사일로부터 90일이 지나면 이 화면이 경고를 표시합니다.

## 상태 기준

| 상태 | 의미 |
|---|---|
| PASS | 정의된 범위에서 검증 기준 충족 |
| FAIL | 검사 기준 미충족 |
| NOT TESTED | 검사를 수행하지 않음 |
| N/A | 제품에 해당하지 않음(사유 확인) |
| BLOCKED | 환경 또는 자원 문제로 검사 불가 |
| RETEST REQUIRED | 수정 후 재검사 필요 |
| DEFERRED | 향후 검사 예정 |
| MITIGATED | 대체 방어 체계의 효과 검증 |
| ACCEPTED RISK | 잔여 위험을 평가 후 수용 — PASS 아님 |

## 직접 확인하는 방법

- 공개 증거: `frontend/data/evidence/` (화면에서는 각 검사를 펼쳐 링크로 열 수 있습니다)
- 무결성: 증거 폴더의 `SHA256SUMS`는 검증 커밋 기준입니다. 설치본은 GitHub Release의 `SHA256SUMS-v<버전>.txt`와 대조하세요: `tests/security/integrity.sh check SHA256SUMS-v<버전>.txt /opt/fac`
- 검사 다시 실행: `tests/security/run_static.sh`, `run_dast.sh`, `run_observe.sh` 다음 `build_trust_data.py` (sudo 불필요, 내부 보고서 참고)
