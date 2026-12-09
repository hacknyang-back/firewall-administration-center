# REGRESSION_REPORT — 회귀 테스트 결과

기준 코드: 브랜치 `ui/enterprise-refresh`, 커밋 `6b2448e` 위에 이번 감사 수정을 더한 상태. 모두 2026-12-09에 VMware VM(Ubuntu 22.04.5)에서 실행했습니다.

## 1. 비 root 실행(Claude Code가 직접 실행)

| 묶음 | 명령 | 감사 전 | 감사 후 |
|---|---|---|---|
| 백엔드 | `.venv/bin/python -m pytest tests/backend -q` | 145 passed, **2 failed**, 50 skipped | **152 passed, 0 failed**, 52 skipped |
| GUI·교육 e2e | `.venv/bin/python -m pytest tests/e2e -q` | 25 passed, 7 skipped | 25 passed, 7 skipped |
| 교육 콘텐츠 | `pytest tests/test_content.py` | 187 passed | 187 passed |
| UI 전수 | `tests/e2e/ui_audit.py` (372화면) | 0 findings | **0 findings** |
| GUI 기능 흐름(인증 켬) | `evidence/nonroot/gui_flows.py` | — | **19/19 PASS** |
| doctor | `PYTHONPATH=backend python -m fac.doctor` | traceback으로 종료 | 정상 보고. "root 아님" FAIL 1건(의도), 읽지 못한 항목은 INFO로 표시 |

해석:
- 백엔드 실패 2건(`nft -c`)은 AUD-01로 고쳐 skip이 되었습니다. 이 두 테스트의 커널 수락 검사는 root 실행에서만 판정합니다.
- 백엔드 통과 수가 145에서 152로 늘어난 것은 새 재발 방지 테스트 7개 때문입니다. 기존 테스트는 지우거나 조건을 완화하지 않았습니다.
- 백엔드 skip 52개의 내역:
  - root·netns 필요 49개
  - `nft -c` 권한 2개
  - root+nft 1개
- e2e skip 7개는 모두 root 전용입니다(Lab 데이터 화면, 엔진 화면, 교육 실습).

### 새 재발 방지 테스트 (`tests/backend/test_audit_fixes.py`)

| 테스트 | 문제 | 수정 전 코드 |
|---|---|---|
| `test_ruleset_read_failure_is_an_error_not_an_empty_firewall` | AUD-02 | 실패 |
| `test_unreadable_conntrack_is_not_stored_as_zero_sessions` | AUD-03 | 실패 |
| `test_discard_without_running_config_is_refused` | AUD-04 | 실패 |
| `test_net_verify_fails_when_target_state_is_unreadable` | AUD-05 | 실패 (검사 0개) |
| `test_doctor_without_root_reports_unreadable_secrets_instead_of_crashing` | AUD-06 | 실패 |
| `test_simulator_predicts_lab_without_running_lab` | AUD-07 | 실패 |
| `test_unknown_revision_is_404_not_500` | AUD-08 | 실패 (500) |

### 회귀 확인 항목(요청서 13)

| 항목 | 결과 |
|---|---|
| 기존 자동화 테스트 전체 | 위 표. 실패 0 |
| 관리자 로그인·비밀번호 변경·로그아웃 | GUI 흐름 PASS. 기존 `test_v02_hardening` 포함 통과 |
| 주요 페이지 접근 | ui_audit 31경로 × 12조합 오류 0 |
| 기존 API 호환성 | `/api/ruleset`은 `text` 필드를 유지하고 `loaded`·`error`만 더했습니다. discard와 revisions는 오류 상황의 상태 코드만 바뀌었습니다. 나머지 118개 경로는 변경 없음 |
| 설정 저장·복구 | GUI 흐름(후보 저장, 취소), 리비전 404 |
| UI/UX 고도화 결과 유지 | ui_audit 0 findings, 사이드바·페이지네이션 e2e 통과 |
| 기존 CSP·보안 테스트 | `test_v02_hardening`(CSRF 헤더, 쿠키, 경로 검증) 통과. CSP 자체는 없음 → SEC-A1 |
| 코드 리뷰 | pr-review-toolkit code-reviewer가 지적 2건(이번 변경이 만든 문제) → 모두 반영. 지적 내용은 아래 |

리뷰 지적 반영 내용:
1. `get_ruleset_text`를 없앴는데 root 전용 통합 테스트 6곳이 아직 이 함수를 호출하고 있었습니다. 비 root 환경에서는 이 테스트들이 건너뛰어져 드러나지 않았습니다. 호출을 `get_ruleset(ns)["text"]`로 바꿨습니다.
2. root 스크립트의 e2e 단계에 Lab 접두사가 없었습니다. 그대로 두면 설치된 서비스의 `fac-*` Lab과 충돌할 수 있었습니다. 이 단계에 `FAC_LAB_PREFIX=fs`를 지정했습니다.

## 2. root 실행(사용자 실행 대기)

```bash
sudo bash tests/vmware/functional_audit_root.sh
```

| 단계 | 내용 | Lab 접두사 |
|---|---|---|
| 1 | 환경 기록, 호스트 상태 스냅샷(`nft list ruleset` 해시, 라우팅, 주소, `ip_forward`, netns), doctor JSON | — |
| 2 | `pytest tests/backend tests/test_content.py`(커널·Lab·Suricata·dnsmasq·WireGuard·QoS 통합) | `fa` |
| 3 | `FAC_EDU_LAB=1 pytest tests/e2e`(실데이터 GUI, 엔진 화면, 교육 실습 전체, 스크린샷) | `fs`(교육 실습 모듈은 자체 `edu`/`edu2`, 엔진 `ge`, 시각화 `gv`) |
| 4 | `tests/vmware/verify_vm.py`(WireGuard 모드, QoS+iperf3, VLAN 자동 롤백, 세션 1만 개) | `fv` |
| 5 | `tests/vmware/audit_evidence.py`(GUI/API ↔ 커널 대조) | `fe` |
| 6 | 호스트 상태 재측정과 비교 → `host_diff.txt` | — |

`audit_evidence.py`가 확인하는 항목:
- 적용 후 `/api/ruleset`이 `nft list table inet fac`와 같은지
- GUI 정책 순서·동작과 커널 forward 체인이 같은지
- NAT 규칙이 커널에 있는지, 기본 차단이 있는지
- 실제 프로브 4종(허용, DNAT, 정책 차단, 기본 차단)의 결과와 해당 카운터 증가
- API 카운터와 커널 카운터가 같은지
- API 세션 수와 conntrack 수, DNAT 세션 표시
- 격리 추가·해제가 nft set에 반영되는지
- Lab 실데이터 화면 스크린샷 6장
- 미확인 적용의 자동 롤백
- 비상 해제 후 "테이블 없음" 표시
- Lab 정리

호스트 대상 적용·해제는 하지 않습니다. 결과는 `docs/verification/evidence/root-<날짜>/`에 저장되고 소유자가 실행 사용자로 바뀝니다. 예상 소요 시간은 25–40분입니다.

**상태: 사용자 실행 대기.** 실행 후 이 절과 FUNCTIONAL_AUDIT의 BLOCKED 항목을 결과로 갱신합니다.

## 3. 실제 설치본 검증

| 항목 | 결과 |
|---|---|
| `/opt/fac` ↔ 저장소 | 설치본 백엔드 = `f4c186f`. 이번 수정 5개 파일과 UI 커밋은 미반영 |
| 운영 서비스 | `fac.service` active(root, `run.sh --prod`), 8443 TLS 1.3, `/` 200, 인증 없는 `/api/config` 401, 개발용 기본 비밀번호 거부 |
| 반영 방법 | `sudo ./install.sh` 재실행(운영 서비스 재시작이 따르므로 사용자 판단) |

## 4. 남은 문제

- root 실행 결과(위 2절)
- 실제 장비 필요(사용자 작업):
  - V3/V4 호스트 적용·롤백
  - V5–V8 실제 vNIC
  - V18–V20 실제 클라이언트
  - V23 재부팅 복원
- OBS-03 QoS 기본 인터페이스 표시
- Security Assurance로 넘기는 항목: SEC-A1~A4(CSP 등 보안 헤더, 로그인 시도 제한, 사용자 열거 타이밍, 자체 서명 TLS)

## 5. 기능 완성도 평가(현재 시점)

- **설정 관리·정책·객체·NAT 생성, 컴파일, 시뮬레이터, 보고서, 감사 로그, VPN 키 처리, 로그인**: 비 root에서 실제 실행으로 확인했습니다. 발견한 결함은 모두 고쳤습니다.
- **실패 처리**: 이번 감사의 핵심 성과입니다. 권한 부족·대상 없음·기록 없음 상황에서 "정상/비어 있음/완료"로 잘못 보고하던 7곳을 고쳤습니다. 이제 원인 문구를 그대로 보여 줍니다.
- **커널·엔진 연동(nftables 적용, conntrack, Suricata, dnsmasq, WireGuard, tc, Lab)**: 이번 감사에서는 아직 판정하지 않았습니다(BLOCKED). 2026-12-06 VMware 검증 기록(`PROJECT_STATUS.md` §0, root 417 passed)이 있지만, 이번 수정 이후 코드로 root 스크립트를 실행해 다시 확인해야 합니다.
