# REGRESSION_REPORT — 회귀 테스트 결과

- 기준 코드: 브랜치 `ui/enterprise-refresh`
- 감사 커밋: `50d9a19`(비 root 수정), `2b42d35`(root 1차 후 수정), `08ab081`(판정 수정·증거), 마무리 커밋(재확인 결과)
- 실행 일시: 2026-12-09
- 실행 환경: VMware VM(Ubuntu 22.04.5)

## 1. 비 root 실행 (Claude Code)

| 묶음 | 명령 | 감사 전 | 감사 후 |
|---|---|---|---|
| 백엔드 | `.venv/bin/python -m pytest tests/backend -q` | 145 passed, **2 failed**, 50 skipped | **154 passed, 0 failed**, 52 skipped |
| GUI·교육 e2e | `.venv/bin/python -m pytest tests/e2e -q` | 25 passed, 7 skipped | 25 passed, 7 skipped (AUD-11 수정 후 전체 실행). 추가한 1건은 `test_gui_smoke.py` 6 passed로 확인 |
| 교육 콘텐츠 | `pytest tests/test_content.py` | 187 passed | 187 passed |
| UI 전수 | `tests/e2e/ui_audit.py` (372화면) | 0 findings | 0 findings |
| GUI 기능 흐름(인증 켬) | `evidence/nonroot/gui_flows.py` | — | 19/19 PASS |
| doctor (root 없음) | `python -m fac.doctor` | traceback으로 종료 | 정상 보고("root 아님" FAIL 1건은 의도된 것) |

설명:
- 백엔드 통과 수가 늘어난 것은 재발 방지 테스트 9개 때문입니다. 기존 테스트는 지우거나 기준을 낮추지 않았습니다.
- 백엔드 skip 52개는 모두 root·netns 또는 `nft -c` 권한이 필요한 것입니다. 이들은 아래 root 실행에서 판정했습니다.
- e2e에 추가한 1개는 실제 커널 출력으로 룰셋 뷰어를 검사하는 테스트입니다. skip 7개는 root 전용입니다.
- 마지막 판정 수정(AUD-12) 뒤에는 관련 테스트만 다시 돌렸습니다:
  - 백엔드 전체 154 passed (8초)
  - `tests/e2e/test_gui_smoke.py` 6 passed
  - Node 테스트 2 passed
  - 콘텐츠 187 passed

### 재발 방지 테스트

| 테스트 | 문제 | 수정 전 코드에서 |
|---|---|---|
| `test_ruleset_read_failure_is_an_error_not_an_empty_firewall` | AUD-02 | 실패 |
| `test_unreadable_conntrack_is_not_stored_as_zero_sessions` | AUD-03 | 실패 |
| `test_discard_without_running_config_is_refused` | AUD-04 | 실패 |
| `test_net_verify_fails_when_target_state_is_unreadable` | AUD-05 | 실패 |
| `test_doctor_without_root_reports_unreadable_secrets_instead_of_crashing` | AUD-06 | 실패 |
| `test_simulator_predicts_lab_without_running_lab` | AUD-07 | 실패 |
| `test_unknown_revision_is_404_not_500` | AUD-08 | 실패(500) |
| `test_lab_observe_returns_this_connections_conntrack_entry_among_many` | AUD-10 | 실패 |
| `test_ruleset_viewer_sees_no_difference_when_only_nft_printing_differs` (Node) | AUD-11 | 실패 |
| `tests/e2e/test_gui_smoke.py::test_ruleset_viewer_with_real_kernel_output` | AUD-11/12 | 실패(변경 14줄) |

## 2. root 실행 (사용자 실행, 증거 보존)

| 단계 | 1차 `root-20261209-2249` (수정 전) | 2차 `root-20261209-2309` (수정 후) |
|---|---|---|
| 백엔드(커널·Lab·Suricata·dnsmasq·WireGuard·QoS 통합) | 389 passed, 2 skipped | **390 passed, 3 skipped** |
| e2e(실데이터 GUI, 엔진 화면, 교육 실습 전체) | 75 passed, **1 failed**(`udp-state`, AUD-10) | **76 passed** |
| VMware 점검 | V20·V21·V22·V24 PASS | V20 커널 WG / V21 iperf3 9.49 Mbit/s / V22 VLAN 롤백 / V24 10,001 세션 p50 314 ms: **PASS** |
| GUI/API ↔ 커널 대조 | 22/23(룰셋 칩: AUD-11 + 판정 오류) | 22/23(룰셋 칩: 판정 오류 AUD-12만) |
| doctor | 정상 32 / 경고 0 / 실패 0 | 정상 32 / 경고 0 / 실패 0 |
| 호스트 상태(nft 해시, 경로, 주소, ip_forward, netns) | netns `fs-*` 잔존(AUD-13) | **unchanged** |

### root skip 3건 사유

| 테스트 | 사유 | 처리 |
|---|---|---|
| `test_appctl_integration::test_dns_learning_fills_app_set_and_blocks` | Ubuntu dnsmasq 2.91이 `no-nftset`으로 빌드됨(`dnsmasq --version`) | OS 제한. BLOCKED(D-05)로 기록. doctor가 경고 표시 |
| `test_audit_fixes::test_ruleset_viewer_sees_no_difference_when_only_nft_printing_differs` | root의 PATH에 Node(nvm 설치)가 없음 | 일반 사용자 환경(Node v26.14.0)에서 실행 → **PASSED** |
| `test_content::test_references_json_is_fresh` | 같은 이유 | 일반 사용자 환경에서 실행 → **PASSED** |

### 최소 root 재확인 (판정 수정 뒤)

전체 스크립트는 다시 실행하지 않습니다. `audit_evidence.py`만 한 번 실행합니다(약 2분, Lab 접두사 `fe`, 호스트 대상 동작 없음).

이 실행에서 확인할 항목:
- 수정한 룰셋 판정(`gui.ruleset_identical_chip`)
- 이번에 처음 단언하는 5항목:
  - `sessions.kill_removes_conntrack_entry`
  - `fwlog.policy90_drop_logged`
  - `capture.real_packets_and_pcap`
  - `config.discard_to_running`
  - `revision.restore_to_candidate`

```bash
sudo PYTHONPATH=backend .venv/bin/python tests/vmware/audit_evidence.py docs/verification/evidence/root-20261209-2309-recheck
sudo chown -R "$USER": docs/verification/evidence/root-20261209-2309-recheck
```

결과(`root-20261209-2309-recheck/`): **28/28 PASS**. 판정 수정 검사와 새 5항목이 모두 통과했고, Lab 정리 후 남은 네임스페이스는 0입니다. 이에 따라 FUNCTIONAL_AUDIT의 A-11, A-12, F-03, G-02, G-03을 PASS로 판정했습니다.

## 3. 회귀 확인 항목 (요청서 13)

| 항목 | 결과 |
|---|---|
| 기존 자동화 테스트 전체 | 비 root 실패 0. root 2차: 백엔드 390 passed, e2e 76 passed |
| 설치·실행 스크립트 | `run.sh --doctor`(root 32/0/0, 비 root 정상 보고). `install.sh`는 재실행하지 않음(운영 서비스 재시작) |
| 관리자 로그인 | GUI 흐름, `test_every_api_route_requires_login` |
| 주요 페이지 접근 | ui_audit 372화면, root `test_every_route_theme_lang_no_console_errors` |
| 기존 API 호환성 | `/api/ruleset`은 `text`를 유지하고 `loaded`·`error`만 추가. discard(409)·revisions(404)는 오류 상황만 변경. 프로브 결과에 `local` 필드가 늘어난 것 외에는 기존 필드 유지 |
| 실제 엔진 연동 | root 2차 통합 테스트 전체 |
| 설정 저장·복구 | 자동·수동 롤백, 크래시 복구, 서버 재시작(root) |
| UI/UX 고도화 결과 유지 | ui_audit 0 findings, 사이드바·페이지네이션 e2e |
| 기존 CSP·보안 테스트 | `test_v02_hardening` 33건 통과. CSP 자체는 없음 → SEC-A1 |
| 코드 리뷰 | pr-review-toolkit 지적 2건 반영(root 테스트의 삭제된 함수 호출, e2e Lab 접두사) |

## 4. 실제 설치본

| 항목 | 결과 |
|---|---|
| `/opt/fac`와 저장소 비교 | 설치본 백엔드 = `f4c186f`. 감사 수정은 반영되지 않음 |
| 운영 서비스 | active, 8443 TLS 1.3, 인증 없는 API 401, 개발용 기본 비밀번호 거부 |
| 반영 방법 | `sudo ./install.sh` 재실행(사용자 판단) |

## 5. 남은 제한 사항

- **환경 제한**:
  - D-05: Ubuntu dnsmasq no-nftset
  - V3/V4: 호스트 대상 적용·롤백(관리망 보호를 위해 자동 실행하지 않음)
  - V5–V8, V18–V20: 실제 vNIC·클라이언트 VM
  - V23: 재부팅 복원
- **표시 문제(Low, 미수정)**:
  - OBS-03: QoS 비활성 시 기본 `eth0` 표시
  - OBS-05: Lab 접두사 사용 시 `fac-fw` 표시
- **설치본**: `/opt/fac`에 감사 수정 미반영(`sudo ./install.sh`로 반영, 운영 서비스 재시작이 따름)
- **5번 Security Assurance & Trust Center로 이관**: SEC-A1~A4

## 6. 기능 완성도 평가

- **방화벽 핵심 기능이 커널과 일치합니다.** 대상은 정책, 객체, NAT, 적용·확인·롤백·취소·리비전 복원, 카운터, 세션 조회·종료, 방화벽 로그, 패킷 캡처, 토폴로지입니다. Practice Lab에서 실제 패킷과 nft·conntrack 상태로 확인했습니다.
- **보안 엔진도 실제로 동작합니다.** Suricata IDS/인라인 IPS, 능동 차단과 해제, DNS 필터, 앱 제어, WireGuard, QoS 모두 실제 엔진이 가동하고, 그 결과가 GUI에 반영되는 것까지 확인했습니다. 예외는 OS 제한인 D-05 하나입니다.
- **교육 기능이 실제 엔진 결과와 맞습니다.** Easy Center 실습 25개(기본 16 + 엔진 9), Learning Center 레슨의 실제 실행 버튼 12개를 확인했습니다.
- **이번 감사의 주된 성과는 실패 처리입니다.** 실패하거나 읽지 못한 상태를 "정상·비어 있음·0·완료"로 보고하던 곳과, 실제와 다르게 표시하던 곳 11곳을 고쳤습니다(AUD-01~11). 모두 재발 방지 테스트가 있습니다.
- **실제 물리 NIC 경로와 호스트 적용은 검증 범위 밖입니다.** Lab의 veth/netns 결과가 실제 NIC에서도 같다는 것은 이번 감사에서 증명하지 않았습니다.
