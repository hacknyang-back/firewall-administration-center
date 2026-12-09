# REMEDIATION_REPORT — 발견 문제와 수정

기능 전수 검증([FUNCTIONAL_AUDIT.md](FUNCTIONAL_AUDIT.md))에서 찾은 문제입니다. 공통 원인은 하나입니다. **읽기나 실행이 실패했는데 화면과 API가 "비어 있음", "0", "정상", "완료"로 보고**했습니다. 수정은 모두 기존 구조 안에서 작게 했고, 각 수정에 재발 방지 테스트를 붙였습니다(`tests/backend/test_audit_fixes.py`). 수정 전 코드에서 새 테스트가 실패하고 수정 후 통과하는 것도 확인했습니다(`git stash`로 수정만 되돌려 실행).

Critical·High 문제는 발견되지 않았습니다.

| ID | 등급 | 메뉴 / 기능 | 상태 |
|---|---|---|---|
| AUD-01 | Low | 테스트 하네스 / `nft -c` 커널 수락 테스트 | FIXED |
| AUD-02 | Medium | 도구 › 룰셋 뷰어 | FIXED |
| AUD-03 | Medium | 모니터 › 트래픽(분석 샘플러) | FIXED |
| AUD-04 | Medium | 시스템 › 구성 › 변경 취소 | FIXED |
| AUD-05 | Medium | 네트워크 › 인터페이스 › 검증 | FIXED |
| AUD-06 | Low | `run.sh --doctor` | FIXED |
| AUD-07 | Medium | 도구 › 패킷 흐름 시뮬레이터(Lab 대상) | FIXED |
| AUD-08 | Low | 시스템 › 구성 › 리비전 | FIXED |
| AUD-09 | Low | API 공통 미들웨어 | FIXED |

---

### AUD-01 · Low · `nft -c` 테스트가 root가 아닐 때 건너뛰지 않고 실패

- **재현 조건**: root가 아닌 사용자로 `pytest tests/backend`
- **실제 결과**: `test_compiler.py::test_kernel_accepts_ruleset`, `test_qos_engine.py::test_kernel_accepts_qos_chain` 2건 FAIL(`AssertionError` + 빈 stderr)
- **기대 결과**: 권한이 없으면 skip, root면 실제 커널 수락을 검사
- **관련 코드**: `tests/backend/test_compiler.py`, `tests/backend/test_qos_engine.py`
- **원인**: skip 조건이 stderr의 "Operation not permitted"였는데, nft 1.0.2(Ubuntu 22.04)는 `-c`를 권한 없이 실행하면 **rc=1에 stderr가 비어 있음**
- **수정**: "Operation not permitted" 또는 (root가 아니고 stderr가 빈 경우)에만 skip. root에서는 기존과 똑같이 `returncode == 0`을 단언(기준 완화 없음)
- **재검증**: 비 root 2 skipped. root 실행은 `functional_audit_root.sh`에서 확인
- **남은 제한**: 실제 커널 수락은 root 결과로만 판단

### AUD-02 · Medium · 룰셋을 읽지 못해도 "inet fac 테이블이 없습니다"로 표시

- **재현 조건**: 권한 없이(또는 Lab 네임스페이스가 없을 때) 도구 › 룰셋 뷰어 열기
- **실제 결과**: `/api/ruleset`이 `{"text": ""}`를 반환하고, 화면은 "대상에 inet fac 테이블이 없습니다 / 구성을 적용하세요"와 함께 후보 전체를 `+` 변경으로 표시. 방화벽이 비어 있는 것처럼 보임
- **기대 결과**: "읽지 못함"과 "테이블 없음"을 구분
- **관련 코드**: `backend/fac/engine/system.py` `get_ruleset_text` → `get_ruleset`, `backend/fac/app.py` `/api/ruleset`, `frontend/js/pages/tools.js` `renderRuleset`
- **원인**: `r.stdout if r.ok else ""`로 stderr를 버림
- **수정**:
  - API가 `{"text", "loaded", "error"}`를 반환합니다. nft 자신의 `Error: No such file or directory`(테이블 없음)만 `loaded:false, error:null`로 보고합니다. 권한 오류(`Operation not permitted (you must be root)`)와 네임스페이스 오류(`Cannot open network namespace ...`)는 `error`로 보냅니다.
  - 화면은 오류가 있으면 "실행 중 룰셋을 읽지 못해 비교할 수 없습니다. 방화벽이 비어 있다는 뜻이 아닙니다."와 원문 오류를 보여 줍니다. 이때 거짓 diff는 표시하지 않습니다. 문구는 ko/en 모두 있습니다.
  - root 전용 통합 테스트 6곳의 호출을 `get_ruleset(ns)["text"]`로 바꿨습니다.
- **수정 전후**:
  - 전: 경고 칩 "테이블 없음"과 전체 `+` diff
  - 후: 빨간 오류 콜아웃 "읽지 못해 비교할 수 없습니다"와 `Operation not permitted (you must be root)`
  - GUI 흐름 `ruleset.read_failure_shown` PASS
- **재발 방지**: `test_ruleset_read_failure_is_an_error_not_an_empty_firewall`. 다섯 가지 경우를 검사합니다: loaded, absent, no root, no netns, 빈 stderr.
- **남은 제한**: root에서 테이블이 없을 때의 실제 nft 문구는 `audit_evidence.py`의 `ruleset.absent_before_apply`로 확인합니다.

### AUD-03 · Medium · conntrack을 읽지 못하면 세션 0개를 측정값으로 저장

- **재현 조건**: conntrack을 읽을 수 없는 대상(권한 없음, Lab 정지 직후)에서 분석 샘플러가 동작
- **실제 결과**: `sessions=0`, `nat.sessions=0`이 시계열에 저장되어 그래프와 보고서의 "평균 세션"을 낮춤. `/api/analytics/live`도 `sessions: 0`
- **기대 결과**: 측정하지 못한 구간은 빈 구간으로 남기고, 오류를 상태에 기록
- **관련 코드**: `backend/fac/engine/analytics.py` `Sampler.sample`, `run_once`
- **원인**:
  - `get_sessions()`의 `error`를 확인하지 않았습니다.
  - `run_once`는 샘플 **후에** 오류를 지워서, 샘플 중 기록한 오류가 사라졌습니다.
- **수정**:
  - 읽기 오류가 있고 세션이 없으면 세션 행을 저장하지 않습니다. 대신 `errors[target]`에 기록하고, live 응답에는 `null`을 줍니다.
  - 오류 초기화는 샘플 **전으로** 옮겼습니다.
  - 읽을 수 있는 데이터(인터페이스 처리량 등)는 그대로 저장합니다.
- **재발 방지**: `test_unreadable_conntrack_is_not_stored_as_zero_sessions`
- **남은 제한**: 없음

### AUD-04 · Medium · 실행 설정이 없을 때 "변경을 취소했습니다"라고 거짓 성공

- **재현 조건**: 한 번도 적용하지 않은 대상(새 설치, 비 root 개발 환경)에서 시스템 › 구성 › 변경 취소
- **실제 결과**: API `{"ok": true}`, 토스트 "변경을 취소했습니다". 그러나 후보는 그대로이고 `dirty: true`
- **기대 결과**: 되돌릴 기준이 없다는 사실을 알림
- **관련 코드**: `backend/fac/app.py` `POST /api/config/discard`
- **원인**: `store.running(target)`이 없으면 아무것도 하지 않고 성공 반환
- **수정**: 409 `nothing has been applied to <target> yet, so there is no running configuration to discard to`. 프런트는 기존 오류 토스트로 그대로 표시합니다.
- **재검증**: GUI 흐름 `config.discard_without_running_is_reported` PASS(토스트에 원인 표시, 후보 유지)
- **재발 방지**: `test_discard_without_running_config_is_refused`
- **남은 제한**: 정상 경로(적용 후 취소)는 root 적용이 필요

### AUD-05 · Medium · 대상 상태를 못 읽어도 네트워크 검증이 `ok: true`

- **재현 조건**: Lab이 없을 때 `POST /api/net/verify {"target":"lab"}`. GUI 네트워크 계획 패널과 Learning Center 엔진 블록에서도 사용합니다.
- **실제 결과**: `{"ok": true, "checks": []}`. 기본 구성에는 관리 인터페이스가 없으므로 검사 0개가 곧 "통과"
- **기대 결과**: 읽지 못한 상태는 실패한 검사로 보고
- **관련 코드**: `backend/fac/engine/network.py` `read_state`, `verify`
- **원인**: `read_state`가 `ip` 명령 실패를 빈 목록으로 바꿔 숨김
- **수정**: `read_state`가 실패한 명령의 stderr를 `error`로 반환하고, `verify`는 이 경우 실패 항목 하나(`read interface/route state`)를 돌려줌. 다른 호출자는 `error` 키를 쓰지 않으므로 영향 없음
- **재검증**: 호스트(읽기 가능)에서는 `error=None`이고 기존 동작 그대로(오탐 없음)
- **재발 방지**: `test_net_verify_fails_when_target_state_is_unreadable`
- **남은 제한**: 없음

### AUD-06 · Low · `run.sh --doctor`가 root가 아니면 traceback으로 종료

- **재현 조건**: 일반 사용자로 `./run.sh --doctor`. `run.sh`는 이 모드를 root 없이 실행하도록 허용합니다.
- **실제 결과**: `PermissionError: [Errno 13] Permission denied: '/var/lib/fac/users.json'`로 종료
- **기대 결과**: 확인할 수 없는 항목을 "확인하지 못함"으로 보고하고 나머지 점검 계속
- **관련 코드**: `backend/fac/doctor.py` 권한 점검
- **원인**: `Path.exists()`가 EACCES에서 예외를 던짐
- **수정**:
  - 비밀 파일을 읽을 수 없으면 INFO "root가 아니라 확인하지 못함: …"으로 보고합니다.
  - 아무것도 확인하지 못했으면 "비밀 파일 권한 0600 (0개 확인)" OK를 내지 않습니다.
  - `/etc/fac/fac.env`를 읽지 못해 생기던 "TLS 인증서 미설정" 오탐 경고도 같은 INFO로 바꿨습니다.
  - 맨 위의 "root가 아닙니다" FAIL은 그대로 둡니다(종료 코드 1).
- **재발 방지**: `test_doctor_without_root_reports_unreadable_secrets_instead_of_crashing`
- **남은 제한**: 없음

### AUD-07 · Medium · Lab이 꺼져 있으면 Lab 대상 시뮬레이션이 모두 "drop: no route"

- **재현 조건**: 대상 Lab, Lab 미생성 상태에서 도구 › 시뮬레이터 실행. 예: LAN→인터넷 443
- **실제 결과**: 모든 프리셋이 `verdict: drop, reason: no route`. 정책과 무관한 잘못된 예측입니다. 이 화면은 Lab이 꺼져 있을 때 "실행(예측)"을 주 버튼으로 제공합니다.
- **기대 결과**: Lab 토폴로지는 고정이므로 Lab 없이도 정책 기준 예측
- **관련 코드**: `backend/fac/app.py` `/api/simulate`(`route_lookup`), `backend/fac/engine/lab.py` `HOSTS`
- **원인**: 경로 계산이 대상 네임스페이스의 링크·경로와 `cfg.interfaces`에만 의존합니다. 그런데 Lab이 없으면 링크가 0개이고, 기본 구성에는 인터페이스 주소가 없습니다.
- **수정**:
  - 대상이 Lab이고 네임스페이스를 읽지 못할 때만 `lab.create`가 만드는 고정 토폴로지를 경로 계산에 씁니다: ens33 203.0.113.1/24, ens34 192.168.10.1/24, ens35 172.16.10.1/24.
  - 구성에 적힌 인터페이스가 우선합니다.
  - Lab이 켜져 있으면 기존처럼 실제 커널 경로를 씁니다.
- **수정 전후**:

  | 경우 | 수정 전 | 수정 후 |
  |---|---|---|
  | LAN→인터넷 443 | drop | accept |
  | DMZ→LAN 22 | drop(no route) | drop(정책 90) |
  | WAN→fw:80 | drop | accept, DNAT 172.16.10.10 |

- **재발 방지**: `test_simulator_predicts_lab_without_running_lab`
- **남은 제한**: Lab이 켜졌을 때의 커널 대조는 root의 `test_simulator_agrees_with_kernel`로 확인합니다.

### AUD-08 · Low · 없는 리비전 조회·복원이 500

- **재현 조건**: `GET /api/revisions/999`, `POST /api/revisions/999/restore`
- **실제 결과**: `500 Internal Server Error` (`FileNotFoundError`)
- **기대 결과**: 404
- **관련 코드**: `backend/fac/app.py` revisions 엔드포인트
- **수정**: 리비전 파일이 없으면 404 `revision N not found`
- **재발 방지**: `test_unknown_revision_is_404_not_500`

### AUD-09 · Low · `Cache-Control` 미들웨어 중복

- **내용**: `app.py`에 `_no_store` 미들웨어가 두 개 있었습니다. 첫 번째는 무조건 덮어쓰고, 두 번째는 값이 없을 때만 설정했습니다. 그래서 핸들러가 지정한 `Cache-Control`이 무시될 수 있었습니다.
- **수정**: 첫 번째를 삭제했습니다. `/api/` 응답의 `no-store`는 남은 미들웨어가 계속 설정합니다(리뷰에서 확인).

---

## 관찰 사항(수정하지 않음)

| ID | 내용 | 판단 |
|---|---|---|
| OBS-01 | 대상 테이블이 없을 때 차단 추가는 409로 실패합니다. 그래도 차단 목록에는 `applied:false`와 오류가 함께 남습니다. | 실패를 숨기지 않으므로 결함 아님. 다음 적용 때 재반영되는지는 root 실행으로 확인 필요 |
| OBS-02 | 실패 경로 점검 중 `rules.update`가 실제로 rules.emergingthreats.net에서 ET Open을 내려받았습니다(임시 데이터 디렉터리). | 제품 기능의 정상 동작. 외부 시스템 진단·공격 아님 |
| OBS-03 | QoS를 쓰지 않을 때 계획 화면이 모델 기본값 `eth0`의 정리 명령을 보여 줍니다. | 표시 문제(Low). 동작 영향은 root 결과로 확인 후 판단 |
| OBS-04 | `/opt/fac` 설치본에는 이번 수정이 없습니다. | 반영은 사용자가 `sudo ./install.sh` 재실행(운영 서비스 재시작이 따름) |

## Security Assurance 단계로 넘기는 항목

이번 범위(기능 검증)에서는 고치지 않고 기록만 합니다.

- **SEC-A1**: CSP, `X-Frame-Options`, `X-Content-Type-Options` 헤더가 없습니다. 운영 서버 응답의 보안 헤더는 `cache-control: no-store`뿐입니다(기존 CSP 미구현 사항).
- **SEC-A2**: 로그인 시도 제한(잠금·지연)이 없습니다.
- **SEC-A3**: 없는 사용자 이름은 scrypt 계산을 건너뜁니다. 응답 시간으로 사용자 이름을 추측할 수 있습니다.
- **SEC-A4**: 운영 TLS는 자체 서명 인증서(CN=호스트 이름)입니다. 교실 배포 시 인증서 배포 방식이 필요합니다.
