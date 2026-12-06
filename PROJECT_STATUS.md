# PROJECT STATUS — HackNyang FAC v0.2.0

최종 갱신: 2026-12-05 · 요구사항별 상태는 `docs/REQUIREMENTS.md`(§7 v0.2.0 요약), 엔진별 상세는 `docs/dev-notes/*.md`.

## 1. 한눈에 보기

| 영역 | 상태 |
|---|---|
| 방화벽 코어 (nftables 정책·객체·NAT, conntrack, 시뮬레이터) | **실제 커널에서 검증** |
| 통합 적용 파이프라인 (7개 엔진 검증→적용→확인/자동 롤백, +60초 연장, 충돌 복구) | **실제 커널에서 검증** |
| Suricata IDS + 능동 차단, 앱 제어, 분석·보고서 | **Lab에서 실제 Suricata로 검증**, 인라인 NFQUEUE IPS는 VMware 필요 |
| DNS 필터, WireGuard, QoS, 인터페이스·라우팅 롤백 | **Lab에서 실제 엔진으로 검증**, 커널 WireGuard·VLAN·fq_codel은 VMware 필요 |
| 관리 GUI v2 (위협 센터, 엔진 화면, 실시간 토폴로지, 패킷 흐름, NAT 맵) | **Playwright e2e 통과**, 한/영 × Light/Dark 전 화면 확인 |
| 교육 (실습 30개, 레슨 23개, 용어집 80개) | **실습 전부 실제 Lab e2e 통과** |
| 설치·진단 (`install.sh --with-all`, `--uninstall`, `run.sh --doctor`) | 컨테이너에서 실행 검증, systemd·재부팅은 VMware 필요 |

## 2. 테스트 결과 (클라우드 Ubuntu 24.04 컨테이너, root, kernel 6.18)

```
./run.sh --test                                   → 418 passed, 3 skipped (FAC_EDU_LAB=1 전용)
FAC_EDU_LAB=1 pytest tests/e2e/test_edu_seclabs.py tests/e2e/test_edu_labs.py → 38 passed (실제 Lab)
```

| 묶음 | 개수 | 내용 |
|---|---|---|
| 백엔드 단위 (모델·컴파일러·파서·시뮬레이터·각 엔진) | 105 | 순수 함수, 설정 생성기, 파서 |
| API | 9 | 인증, CSRF, CRUD, DNS API |
| 커널 통합 (Lab) | 39 | 방화벽, Suricata, 앱 제어, DNS, WireGuard, QoS, 라우팅 |
| **엔진 교차 통합** | 10 | 전 엔진 동시 적용 → 실효 확인 → 수동/자동 롤백 시 모든 엔진 원상 복구, 중간 실패 주입, 멱등성, 재시작·충돌 복구 |
| 보안 회귀 | 33 | 코드 리뷰에서 찾은 25건 수정 사항 |
| GUI e2e | 22 | 전 화면 오류 0, 엔진 화면 실데이터, 차단/해제, QoS 실측, 적용 흐름 |
| 교육 e2e + 콘텐츠 | 200 | 콘텐츠 스키마 187, 교육 화면 13 (+ 실제 Lab 실습 38은 opt-in) |

## 3. 성능 (Lab 대상)

| 측정 | 결과 |
|---|---|
| 전 엔진 최초 적용 (Suricata 기동 포함) | 2.6초 |
| 동일 설정 재적용 (재시작 없음) | 0.19–0.21초 |
| 적용 후 전 엔진 롤백 | 2.2초 |
| `/api/dashboard` / 세션 2000개 시 | p50 49ms / 86ms |
| `/api/sessions` (세션 2000개, 685KB) | p50 127ms |

## 4. 기능별 검증 상태

**클라우드** = 실제 엔진/커널로 검증 · **부분** = 코드+단위 테스트, 대체 경로만 검증 · **VMware** = VM에서 검증 필요

| 영역 | 기능 | 상태 |
|---|---|---|
| 방화벽 | 존·정책·객체·NAT, 원자적 적용, 확인/자동 롤백 | 클라우드 |
| 방화벽 | 부팅 시 복원(`FAC_RESTORE_ON_START`), 재부팅 지속성 | VMware |
| IDS | Suricata AF_PACKET, `suricata -T` 검증, 룰 핫 리로드, EVE 수집, 웹 공격·C2 탐지 | 클라우드 |
| IPS | 능동 차단(출발지/목적지 집합, 타임아웃, 보호 주소) | 클라우드 |
| IPS | NFQUEUE 인라인 드롭, fail-open | **VMware** (이 커널에 nft_queue 없음, 대체 경고 확인) |
| IPS | ET Open 룰셋 다운로드·메모리 | **VMware** (프록시 차단, 실패 처리 확인) |
| 앱 제어 | IP/SNI/DNS 학습 차단, 모니터 모드, nDPI 보고서 | 클라우드 |
| 앱 제어 | 실제 인터넷 앱(YouTube, QUIC 차단) | VMware |
| DNS 필터 | 범주·사용자 목록, 우회 리다이렉트, DoT 차단, 통계 | 클라우드 |
| DNS 필터 | 호스트 `fac-dnsmasq.service`, 실제 목록 URL, 세이프서치 | 부분 / VMware |
| WireGuard | 키·피어·원격 사용자 실제 터널·롤백 (wireguard-go) | 클라우드 |
| WireGuard | 커널 모듈, 휴대폰/노트북 클라이언트 | VMware |
| QoS | HTB 송신·IFB 수신 셰이핑 실측, 클래스 통계, 롤백 | 클라우드 (pfifo·u32 대체 사용) |
| QoS | fq_codel / cake / flower | VMware |
| 네트워크 | 주소·MTU·라우트 변경, 검증, 자동 롤백 | 클라우드 |
| 네트워크 | VLAN, 관리 주소 보호(실제 NIC), netplan 공존 | VMware |
| 분석 | 샘플러, 상위 N, 위협 피드, 보고서 HTML/CSV | 클라우드 |
| 분석 | 24시간·7일 장기 보존, 1만+ 세션 부하 | VMware |
| 설치 | `--with-all`, 재실행 멱등, `--uninstall [--purge]`, `--doctor` | 클라우드 |
| 설치 | systemd 유닛 기동·자동 시작 | VMware |

VMware 검증 절차: `docs/USER_ACTIONS.md` §4 (V1~V24), 세부 단계 `docs/dev-notes/security-engines.md` §5, `docs/dev-notes/network-engines.md` §4.3.

## 5. 보안 리뷰 (v0.2.0)

코드 리뷰로 25건을 찾아 모두 수정하고 회귀 테스트를 추가했습니다 (`docs/dev-notes/qa.md` §3). 주요 항목:
- 패킷 캡처 필터를 통한 tcpdump 옵션 주입(루트 명령 실행 가능) 차단
- 사용자 Suricata 룰의 lua 스크립트·파일 읽기/쓰기 키워드 금지
- WireGuard 개인키 API 노출 차단, 키·주소 필드 줄바꿈 주입 차단
- DNS 목록 URL 가져오기 SSRF·크기 제한
- 능동 차단이 방화벽·게이트웨이·관리 주소를 막지 않도록 보호
- 확인 타이머·연장 경쟁 상태, 좀비 프로세스, 처리량 이중 집계 수정
- 앱 제어 DNS 경보가 클라이언트를 격리하던 오류 수정(앱 집합에는 서버 주소만)

## 6. 알려진 제한

- 능동 차단은 반응형이라 첫 공격 요청은 통과합니다. 첫 패킷부터 막으려면 VM에서 인라인 IPS(NFQUEUE)를 사용하세요.
- ECH 또는 QUIC 사용 시 SNI 기반 앱 식별이 어렵습니다(`block_quic` 옵션 제공).
- 사용자 Suricata 룰은 성능에 큰 영향을 줄 수 있습니다(관리자 전용 기능).
- 세션 조회 비용은 conntrack 크기에 비례합니다(2000개에서 127ms). 1만 개 이상은 VM에서 측정이 필요합니다.
- v0.1 형식의 인라인 WireGuard 개인키는 API에서는 가려지지만 설정 저장소에는 남아 있습니다. 해당 값을 지우면 0600 키 파일 방식으로 전환됩니다.
- 실습 Lab의 방화벽 로그는 커널 로그를 공유하므로 같은 머신의 다른 Lab 로그가 섞일 수 있습니다.

## 7. 다음 단계 (제안)

1. VMware 검증 V1~V24 실행 후 아래 표에 기록
2. 다중 사용자·역할(관리자/학습자), 로그인 시도 제한, 백업/복원
3. 리비전 간 구조적 비교, 정책 사용 현황(미사용/신규) 배지
4. 위협 인텔 목록(Spamhaus DROP 등) 자동 갱신과 라이선스 표기
5. 강사 모드(학생 진행 현황, IP 마스킹)

## 8. VMware 검증 기록

| # | 항목 | 결과 | 날짜/메모 |
|---|---|---|---|
| V1–V15 | v0.1 항목 (설치, 적용, 롤백, NAT, 로그, 캡처 등) | ☐ | |
| V16 | Suricata 인라인 IPS (NFQUEUE) 첫 패킷 차단 | ☐ | |
| V17 | ET Open 룰셋 다운로드·로드 시간·메모리 | ☐ | |
| V18 | 앱 제어: 실제 인터넷 앱 차단 | ☐ | |
| V19 | 호스트 DNS 필터 (`fac-dnsmasq.service`) + 우회 차단 | ☐ | |
| V20 | 커널 WireGuard + 실제 클라이언트 | ☐ | |
| V21 | QoS fq_codel/flower + iperf3 실측 | ☐ | |
| V22 | VLAN 트렁크 + 자동 롤백 | ☐ | |
| V23 | 재부팅 후 설정·엔진 자동 복원 | ☐ | |
| V24 | 1만+ 세션 부하에서 대시보드·샘플러 | ☐ | |
