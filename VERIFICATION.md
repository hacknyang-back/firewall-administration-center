# VERIFICATION — HackNyang FAC

이 문서는 v0.3.0까지 실행한 검증을 **단계별로, 실행한 날짜와 커밋 그대로** 모은 색인입니다. 각 줄의 결과는 그 커밋에 대한 것이며, 서로 다른 날짜와 커밋에서 나온 수치를 합쳐 하나의 최종 빌드 결과로 읽으면 안 됩니다.

공통 환경: VMware VM, Ubuntu 22.04.5, 커널 6.8.0-149, 2 vCPU, 관리 NIC `ens32` 1개. 관리 NIC 하나뿐이라 호스트 대상 적용은 자동화로 실행하지 않았습니다.

## 단계별 결과

| 단계 | 일자 | 대상 커밋 | 결과 | 근거 |
| --- | --- | --- | --- | --- |
| v0.2.1 VMware 통합 검증 | 2026-12-06 | `f4c186f` (v0.2.1) | root 통합 417 통과·5 skip, 교육 e2e 52 통과, doctor 정상 31 | [PROJECT_STATUS.md §0](PROJECT_STATUS.md), §8 |
| 03 UI/UX 화면 감사 | 2026-12-09 | `6b2448e` | `tests/e2e/ui_audit.py` 372개 화면(31개 경로 × 한/영 × Light/Dark × 1440/1024/390px), 문제 120 → 0 화면 | [docs/ui/README.md](docs/ui/README.md) |
| 04 기능 전수 검증 | 2026-12-09 | `50d9a19`, `2b42d35`, `08ab081`, `114fe70` | 인벤토리 55개 중 54개 실측 검증, 1개 BLOCKED(Ubuntu dnsmasq nftset 미지원). 결함 13건(AUD-01~13) 수정, Critical·High 없음 | [FUNCTIONAL_AUDIT.md](docs/verification/FUNCTIONAL_AUDIT.md), [REMEDIATION_REPORT.md](docs/verification/REMEDIATION_REPORT.md) |
| 04 root 통합 (수정 후 2차) | 2026-12-09 | `2b42d35` 수정 반영 | 백엔드(커널·Lab·Suricata·dnsmasq·WireGuard·QoS) 390 통과·3 skip, e2e(GUI·교육 실습 전체) 76/76 | [REGRESSION_REPORT.md](docs/verification/REGRESSION_REPORT.md), `docs/verification/evidence/root-20261209-2309/` |
| 04 GUI/API ↔ 커널 대조 | 2026-12-09 | `08ab081` | 28/28 PASS, Lab 정리 후 남은 네임스페이스 0 | `docs/verification/evidence/root-20261209-2309-recheck/` |
| 05 보안 검증 | 2026-12-10 | `a96266f` | 공통 검사 10개 분야 실행, PASS 9·ACCEPTED RISK 1, 보안 문제 8건 수정, ZAP 인증 스캔 요청 44,848건, 비 root 백엔드 419개 중 367 통과·0 실패·52 skip, GUI·교육·Trust e2e 21 통과·1 skip | [SECURITY_AND_TRUST.md](docs/SECURITY_AND_TRUST.md), [SECURITY_ASSURANCE_REPORT.md](docs/SECURITY_ASSURANCE_REPORT.md) |

## v0.3.0 릴리스와 검증 커밋의 관계

- **보안 검사 대상**: `a96266f` (2026-12-10 00:36 커밋, 00:39 검사 완료). 공개 증거의 `frontend/data/evidence/20261210/SHA256SUMS`는 이 커밋의 파일 436개 목록입니다.
- **v0.3.0 릴리스(태그 `v0.3.0`)**: `a96266f`에 다음만 더한 빌드입니다.
  - 제품 파일 3개: `backend/fac/__init__.py`(버전 0.3.0), `frontend/js/pages/trust.js`(보안 검증 화면의 "배포 빌드" 문구), `frontend/css/app.css`(보안 검증 화면 모바일 1열 배치)
  - 생성된 공개 데이터(`frontend/data/`), 문서, 스크린샷, `VERSION`, 테스트·검사 스크립트
  - 원격 `master`의 문서 커밋 4개 병합(README, `docs/RESTORE.md`, `.gitignore`, 테스트 skip 조건)
- 제품 파일 목록은 `tests/security/build_trust_data.py`가 `git diff`로 계산하고, 검토 목록(`assessment.json`)과 다르면 공개 데이터를 만들지 않습니다.
- 릴리스 전체 파일의 SHA-256 목록은 GitHub Release의 `SHA256SUMS-v0.3.0.txt`입니다. 검증 커밋 목록과 섞어 쓰지 않습니다.

## v0.3.0 릴리스 회귀 (2026-12-10)

전체 root 테스트와 전체 보안 검사는 다시 실행하지 않았습니다. 바뀐 범위(버전 문자열, 보안 검증 화면, 문서, 병합된 테스트 skip 조건)에 해당하는 검사만 실행했습니다.

| 검사 | 결과 |
| --- | --- |
| 비 root 백엔드 전체 `pytest tests/backend` | 181 통과, 0 실패, 52 skip(root·커널 필요). 05단계보다 26개(보안 회귀)·1개(`test_version`) 늘어난 수 |
| GUI·교육·Trust e2e (`test_gui_smoke.py`, `test_edu_smoke.py`, `test_trust.py`) | 22개 중 21 통과, 1 skip(root·실제 Lab 필요) |
| 공개 대상 비밀정보 검사 (Gitleaks, 원격 `master` 이후 커밋 범위와 릴리스 트리) | Gitleaks 8.30.1: 원격 `master` 이후 커밋 범위와 릴리스 트리 모두 0건. 추가로 키·pcap·`.env`·사용자 데이터 파일 0개. 기능 감사 증거(`docs/verification/evidence/`)의 테스트 로그에는 개발 VM의 홈 경로, 호스트명, 관리망 주소(192.168.111.0/24, 이미 v0.2.1 문서에 공개)가 있으며 비밀정보는 없음 |

## 설치본 반영 검증

v0.3.0 태그를 만든 뒤 설치본 `/opt/fac`에 반영하고 확인한 결과는 릴리스 이후 커밋과 [GitHub Release](https://github.com/hacknyang-back/firewall-administration-center/releases/tag/v0.3.0) 설명에 기록합니다.

## 검증하지 않은 항목

- 호스트 대상 적용·자동 롤백(V3/V4), 실제 NIC·VLAN 트렁크(V5–V8), 실제 클라이언트·휴대폰 VPN(V18–V20), 재부팅 후 복원(V23)
- root 엔진 경로에 대한 DAST·행위 관찰(격리 네임스페이스 안 사용자 권한으로만 실행)
- 수동 침투 테스트, 장시간 퍼징, 외부 감사, 코드 서명
