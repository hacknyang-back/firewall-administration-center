# FUNCTIONAL_AUDIT — HackNyang FAC (Aegis) 기능 전수 검증

- 대상: HackNyang FAC v0.2.1 + UI 고도화(`6b2448e`), 브랜치 `ui/enterprise-refresh`
- 환경: VMware VM, Ubuntu 22.04.5, 커널 6.8.0-149, Python 3.10.12, nftables 1.0.2, Suricata 6.0.4, dnsmasq 2.91, wireguard-tools, NIC는 관리용 `ens32` 1개(192.168.111.100/24)
- 기간: 2026-12-09
- 관련 문서: [REMEDIATION_REPORT.md](REMEDIATION_REPORT.md) (발견 문제와 수정), [REGRESSION_REPORT.md](REGRESSION_REPORT.md) (회귀 결과)

## 1. 검증 범위와 원칙

| 구분 | 내용 |
|---|---|
| 제품 범위 | GUI 31개 화면(7개 메뉴 그룹 + 교육 2개), REST API 118개 경로, 적용 엔진 6종(network, nftables, vpn, appctl, dns/ips, qos), Practice Lab(netns), 교육 콘텐츠(Easy Center 실습, Learning Center 레슨) |
| 비 root (Claude Code 직접 실행) | GUI 실제 조작(Playwright, 인증 켬), API 호출, 컴파일 결과 대조, 호스트 읽기 전용 상태 대조, 실패 경로(권한 없음·네임스페이스 없음·잘못된 입력), 전체 자동 테스트 |
| root (사용자가 실행) | 커널 적용, Practice Lab 트래픽, conntrack, Suricata, dnsmasq, WireGuard, tc, 자동 롤백. Claude Code에는 sudo를 주지 않고 `tests/vmware/functional_audit_root.sh` 한 개만 사용자에게 실행을 요청 |
| 호스트 보호 | 호스트(`ens32`, 관리망)에는 아무것도 적용하지 않음. root 스크립트는 Lab 전용 접두사(`fa`, `fv`, `fe`)만 사용하고 실행 전후의 `nft list ruleset` 해시, 라우팅, 주소, `ip_forward`, netns를 비교 |
| 제외 | 호스트 대상 적용·롤백(V3/V4), 실제 클라이언트 VM·추가 vNIC가 필요한 항목, 재부팅 복원, AI/MCP 연동 |

검증 수준(요청서 05): L1 화면 표시 · L2 조작→API 전달 · L3 실제 엔진 실행 · L4 실제 시스템 상태 · L5 GUI/로그/통계 반영 · L6 실패·복구.

상태: **PASS** 실제 실행·결과 확인 · **FIXED** 결함 발견 후 수정·재검증 · **PARTIAL** 일부 수준만 확인 · **BLOCKED** 이번 감사에서 환경·권한 때문에 아직 실행하지 못함 · **N/A** 해당 없음.
이전(2026-12-06 v0.2.1 VMware 검증, `PROJECT_STATUS.md` §0/§8)에 통과한 항목이라도 이번 감사에서 다시 실행하지 않았으면 PASS로 적지 않았습니다.

## 2. 근거 자료

| 근거 | 위치 | 내용 |
|---|---|---|
| GUI 흐름 | `evidence/nonroot/gui_flows.py`, `gui_flows.json` | 인증 켠 임시 서버에서 브라우저로 로그인→정책 생성·이동·비활성·삭제→객체 검증→시뮬레이터→룰셋 뷰어→후보 취소→CSV 보고서→비밀번호 변경→감사 로그. 19/19 |
| API 실패 경로 | `evidence/nonroot/failpaths.py`, `failpaths.json` | root 없이 모든 엔진 엔드포인트 호출: 실패가 실패로 보고되는지 확인 |
| API 추가 점검 | `evidence/nonroot/api_more.py`, `api_more.json` | VPN 개인키 비저장, 리비전, 시뮬레이터, DNS 분류, QoS 계획, 올바른 본문으로 재호출 |
| 호스트 읽기 전용 대조 | `evidence/nonroot/host_readonly.txt` | `/api/interfaces`·`/api/routes`·`/api/system`과 `ip -j addr`·`ip route`·`/proc` 일치 |
| UI 전수 | `evidence/nonroot/ui_audit_report.json` | 31경로 × ko/en × light/dark × 1440/1024/390 = 372화면, 콘솔·API 오류·잘림·넘침 0 |
| 자동 테스트 | [REGRESSION_REPORT.md](REGRESSION_REPORT.md) | 백엔드 152 passed, e2e 25 passed, 콘텐츠 187 passed |
| root 증거 (대기) | `evidence/root-*/` | `functional_audit_root.sh` 실행 결과(백엔드·e2e·교육 실습 root 실행, `verify_vm.py`, `audit_evidence.py` GUI/API↔커널 대조, 호스트 상태 비교) |

## 3. 기능 인벤토리

### A. 네트워크 및 방화벽

| ID | 메뉴 | 기능 | API | 실제 엔진 | 검증 방법 | 상태 |
|---|---|---|---|---|---|---|
| A-01 | 네트워크 › 인터페이스 | 실제 인터페이스 인식, 상태, IP | `GET /api/interfaces`, `/api/net/state` | iproute2 `ip -j -d addr` | L1 ui_audit, L3–L5 호스트 API↔`ip -j addr` 이름·상태·IPv4 일치 | PASS |
| A-02 | 네트워크 › 인터페이스 | 인터페이스·VLAN 설정 적용, 검증 | `POST /api/net/plan`, `/api/network/apply`, `/api/net/verify` | iproute2 diff/apply/verify | L2 plan 응답, L6 대상 상태를 못 읽을 때 검증 결과 | FIXED (AUD-05) · 커널 적용은 BLOCKED(root) |
| A-03 | 네트워크 › 존 | 존 CRUD, 인터페이스 매핑 | `/api/config/zones` | 컴파일러(iifname/oifname) | L1, L2 CRUD, 컴파일 결과에 ens33/34/35 반영 | PASS |
| A-04 | 정책 › 주소·서비스 객체 | 객체 CRUD, 입력 검증, 참조 중 삭제 거부 | `/api/config/addresses`, `/services` | pydantic `FacConfig._refs` | L2 GUI 서랍에서 `999.1.1.1` 거부·오류 표시, 사용 중 `LAN_NET` 삭제 422 | PASS |
| A-05 | 정책 › 방화벽 정책 | 생성·수정·삭제·활성 토글 | `/api/config/policies` | 컴파일러 → `fac:pol:<id>` | L2 GUI 생성→후보 저장→컴파일에 `iifname "ens34" oifname "ens35" counter drop comment "fac:pol:50"`, 비활성 시 규칙 제거, 삭제 | PASS |
| A-06 | 정책 › 방화벽 정책 | 정책 순서 이동 | `POST /api/policies/move` | 컴파일 순서 | L2 GUI ↑ 버튼 → `[10,20,30,90,50]`→`[10,20,30,50,90]`, 컴파일 출력 순서 동일 | PASS · 커널 순서 L4는 BLOCKED(root, `audit_evidence` policy.order_matches_kernel) |
| A-07 | 시스템 › 구성 | 정책 검증(`nft -c`) | `POST /api/validate` | `nft -c -f` | L6 root 없음 → `ok:false stage kernel` 정직 보고. 커널 수락은 root 테스트 | PARTIAL (root 대기) |
| A-08 | 도구 › 룰셋 뷰어 | 생성 룰셋 vs 실행 룰셋 비교 | `GET /api/compile`, `/api/ruleset` | `nft list table inet fac` | L6 읽기 실패가 "테이블 없음"으로 표시되던 결함 수정, L5 커널 텍스트 일치는 root | FIXED (AUD-02) · L5 BLOCKED(root) |
| A-09 | 정책 | 실제 커널 적용, 허용·차단 | `POST /api/apply` | nft | Lab 적용 후 실제 프로브(허용·DNAT·정책 차단·기본 차단) + 카운터 증가 | BLOCKED (root) |
| A-10 | 정책 | 정책 적중 카운터 | `GET /api/counters` | `nft -j list table` | L6 root 없음 → `error` 반환·GUI 표시. API↔커널 카운터 일치는 root | PARTIAL (root 대기) |
| A-11 | 모니터 › 세션 | 세션·연결 추적 | `GET /api/sessions`, `POST /api/sessions/kill` | conntrack | L6 권한 없음 → 경고 콜아웃, 표 숨김(UI 단계에서 수정). API 수↔conntrack 수, kill은 root | PARTIAL (root 대기) |
| A-12 | 모니터 › 방화벽 로그 | 로그와 실제 트래픽 | `GET /api/logs/firewall` | journalctl/dmesg (`FAC:` prefix) | L6 읽기 불가 → 오류 메시지. 실제 로그 일치는 root e2e | PARTIAL (root 대기) |

### B. 라우팅 및 NAT

| ID | 메뉴 | 기능 | API | 실제 엔진 | 검증 방법 | 상태 |
|---|---|---|---|---|---|---|
| B-01 | 네트워크 › 라우팅 | 라우팅 조회 | `GET /api/routes` | `ip -j route` | L3–L5 호스트 API↔`ip route` 일치(IPv6 경로 추가 표시) | PASS |
| B-02 | 네트워크 › 라우팅 | 경로 설정·게이트웨이 검증 | `/api/config/routes`, `/api/net/verify` | iproute2 `proto` 태그 | 커널 적용은 Lab root 테스트 | BLOCKED (root) |
| B-03 | 대시보드/시스템 | IPv4 포워딩 상태 | `GET /api/system` | `/proc/sys/net/ipv4/ip_forward` | API `ip_forward:true` = `/proc` 1 | PASS |
| B-04 | 정책 › NAT | DNAT·SNAT·Masquerade 규칙 생성 | `/api/config/nat` | 컴파일러 `fac:nat:<id>` | L2 기본 구성의 NAT 100(DNAT 80→172.16.10.10:8080) 컴파일 | PASS |
| B-05 | 정책 › NAT | 실제 주소 변환, conntrack 반영 | `/api/lab/probe`, `/api/sessions` | nft nat + conntrack | Lab WAN→fw:80 → DMZ 웹, conntrack reply src 172.16.10.10 | BLOCKED (root) |
| B-06 | 도구 › 시뮬레이터 | 패킷 흐름 예측(DNAT·라우팅·정책·SNAT) | `POST /api/simulate` | `engine/simulator.py` | L2 GUI 실행, L6 Lab 꺼짐 상태에서 모든 예측이 "no route"이던 결함 수정. 커널 대조(`test_simulator_agrees_with_kernel`)는 root | FIXED (AUD-07) · 커널 대조 BLOCKED |
| B-07 | 네트워크 › 토폴로지 | 실시간 토폴로지 | `/api/lab`, `/api/sessions` | netns + conntrack | L1 ui_audit. 실제 세션 표시는 root 스크린샷 | PARTIAL (root 대기) |

### C. IDS/IPS 및 보안 서비스

| ID | 메뉴 | 기능 | API | 실제 엔진 | 검증 방법 | 상태 |
|---|---|---|---|---|---|---|
| C-01 | 보안 › IDS/IPS | 설치 상태·버전 | `GET /api/security/status`, `/ids/status` | `suricata -V` | `installed:true, version 6.0.4` = 실제 바이너리 | PASS |
| C-02 | 보안 › IDS/IPS | 시작·중지·재적재 | `POST /api/security/ids/start|stop|reload` | Suricata 프로세스, unix socket | L6 root 없음: start `ok:false "suricata did not become ready"`+로그, reload 409 "not running". 실제 가동은 root | PARTIAL (root 대기) |
| C-03 | 보안 › IDS/IPS | 룰셋 갱신(ET Open) | `POST /api/security/rules/update` | suricata-update 방식 다운로드 | 실제 다운로드 69,602개 중 53,624개 활성(임시 데이터 디렉터리) | PASS |
| C-04 | 보안 › IDS/IPS | 경보 수집, 안전한 테스트 트래픽 탐지, EVE 일치 | `/api/security/alerts`, `/eve/events` | EVE JSON 폴러 | root 통합 테스트(test_ips_integration) | BLOCKED (root) |
| C-05 | 보안 › IDS/IPS | NFQUEUE 인라인 IPS | `/api/apply` (policy `ips:true`) | nft `queue` + Suricata NFQ | root 통합 테스트 | BLOCKED (root) |
| C-06 | 보안 › 위협 센터 | 격리(차단) 추가·해제 | `POST/DELETE /api/security/blocks` | nft set `fac_block4/6` | L6 테이블 없음 → 409 + 목록 `applied:false`·오류 표시. 커널 set 반영은 root(`block.add_and_remove_in_kernel`) | PARTIAL (root 대기) |

### D. DNS 및 애플리케이션 제어

| ID | 메뉴 | 기능 | API | 실제 엔진 | 검증 방법 | 상태 |
|---|---|---|---|---|---|---|
| D-01 | 보안 › DNS 필터 | 카테고리·목록·허용 도메인, 분류 | `/api/dns/categories`, `/lists`, `/check` | blocklist 인덱스 | `www.example.com` → `blocked:false`, 카테고리 목록 응답 | PASS |
| D-02 | 보안 › DNS 필터 | dnsmasq 관리, 실제 질의 결과·로그 | `/api/dns/status`, `/test`, `/queries` | dnsmasq (Lab fw netns) | L6 Lab 꺼짐 → 409 "practice lab is not running". 실제 질의는 root | PARTIAL (root 대기) |
| D-03 | 보안 › 앱 제어 | SNI/HTTP Host 규칙 | `PUT /api/security/apps/rules` | Suricata 앱 룰 / nft | root 통합 테스트(test_appctl_integration) | BLOCKED (root) |
| D-04 | 보안 › 앱 제어 | nDPI 프로토콜 분석 | `POST /api/security/apps/ndpi` | `ndpiReader` | root 통합 테스트 | BLOCKED (root) |
| D-05 | 보안 › DNS/앱 제어 | OS 호환성 제한 표시 | `/api/security/apps/dnsmasq`, doctor | dnsmasq 빌드 옵션 | Ubuntu 22.04 dnsmasq no-nftset → 앱 DNS 학습 꺼짐 경고(기존 기록, 가장하지 않음) | PASS (제한 표시) |

### E. VPN 및 QoS

| ID | 메뉴 | 기능 | API | 실제 엔진 | 검증 방법 | 상태 |
|---|---|---|---|---|---|---|
| E-01 | 서비스 › VPN | 피어 추가·수정·삭제, 클라이언트 설정 | `/api/vpn/peers*` | `wg genkey` | 개인키는 응답에 한 번만 포함, 데이터 디렉터리 전체에 미저장, 재다운로드 설정에는 자리표시자만 | PASS |
| E-02 | 서비스 › VPN | 서버 키 교체 | `POST /api/vpn/keys/rotate` | `wg genkey/pubkey` | 새 공개키 반환, "apply to activate" 안내 | PASS |
| E-03 | 서비스 › VPN | 터널 상태, 실제 통신(Lab 원격 사용자) | `/api/vpn/status`, `/lab/road/*` | WireGuard(kernel) | root 통합 테스트 + `verify_vm.py` V20 | BLOCKED (root) |
| E-04 | 서비스 › QoS | 정책 → tc 계획 | `GET /api/qos/plan` | tc 명령 생성 | 계획 응답(비활성 상태). 기본 인터페이스 `eth0` 표시 관찰(OBS-03) | PARTIAL |
| E-05 | 서비스 › QoS | tc 적용, 커널 상태 일치, 통계, 해제 | `/api/apply`, `/api/qos/status|stats` | tc HTB/IFB, iperf3 | root `verify_vm.py` V21 + test_network_integration | BLOCKED (root) |

### F. 모니터링 및 보고서

| ID | 메뉴 | 기능 | API | 실제 엔진 | 검증 방법 | 상태 |
|---|---|---|---|---|---|---|
| F-01 | 대시보드 | 실시간 상태 | `GET /api/dashboard` | system readers | L1 ui_audit 372화면 오류 0 | PARTIAL (실데이터 L5는 root) |
| F-02 | 모니터 › 트래픽 | 통계·차트·집계 | `/api/analytics/*`, `/api/throughput` | SQLite 샘플러 | L6 conntrack 읽기 실패를 세션 0으로 저장하던 결함 수정 | FIXED (AUD-03) |
| F-03 | 도구 › 패킷 캡처 | tcpdump 캡처, pcap 다운로드 | `POST /api/capture`, `GET /api/captures/{name}` | tcpdump | L6 권한 없음·없는 인터페이스 → `ok:false`+stderr. 실제 캡처는 root e2e | PARTIAL (root 대기) |
| F-04 | 보안 › 위협 센터 | 보안 이벤트 | `/api/security/alerts/summary` | EVE | C-04와 같음 | BLOCKED (root) |
| F-05 | 모니터 › 감사 로그 | 사용자 조작 기록 | `GET /api/logs/audit` | `audit.log` | GUI 흐름 후 login(실패 포함)·password·policies.add/move/update/delete 기록 확인 | PASS |
| F-06 | 모니터 › 보고서 | HTML·CSV·JSON 보고서 | `/api/reports/*` | 분석 DB | GUI CSV 다운로드(`section,key,value,extra`), HTML 응답 | PASS (실트래픽 수치 L5는 root) |
| F-07 | 도구 › CLI 콘솔 | 실제 실행 명령 기록(읽기 전용) | `GET /api/cli/history` | runner 기록 | L1·L2 화면과 API | PASS |

### G. 설정 관리 및 복구

| ID | 메뉴 | 기능 | API | 실제 엔진 | 검증 방법 | 상태 |
|---|---|---|---|---|---|---|
| G-01 | 시스템 › 구성 | 후보 설정 저장 | `PUT /api/config`, `/config/{section}` | `candidate.json` | GUI 흐름에서 저장·재조회 일치 | PASS |
| G-02 | 시스템 › 구성 | 변경 취소(discard) | `POST /api/config/discard` | 후보 ← 실행 설정 | 실행 설정이 없을 때 "취소했습니다"라고 거짓 성공하던 결함 수정 | FIXED (AUD-04) |
| G-03 | 시스템 › 구성 | 리비전 조회·복원 | `/api/revisions*` | `revisions/*.json` | 없는 리비전 500 → 404 수정. 정상 복원은 root 적용 후 생성되는 리비전으로 검증 | FIXED (AUD-08) · 정상 경로 BLOCKED |
| G-04 | 시스템 › 구성 | 적용·확인·자동 롤백·연장 | `/api/apply`, `/confirm`, `/confirm/extend`, `/rollback` | ApplyManager + 엔진 스냅샷 | L6 Lab 없음 → `ok:false stage kernel`. 실제 롤백은 root(`apply.auto_rollback`, test_v02_integration) | PARTIAL (root 대기) |
| G-05 | 시스템 › 구성 | 비상 해제 | `POST /api/disable` | `nft delete table inet fac` | L6 대상 없음 → `ok:false`+오류, 감사 로그 `ok:false` | PARTIAL (root 대기) |
| G-06 | 시스템 | 서비스 재시작 후 설정 유지, 크래시 복구 | — | systemd, 마커 파일 | root test_v02_integration(서버 재시작·크래시 복구) | BLOCKED (root) |
| G-07 | 시스템 › 엔진 | doctor 환경 점검 | `run.sh --doctor` | 각 엔진 | root 없이 실행하면 traceback으로 종료하던 결함 수정 | FIXED (AUD-06) |
| G-08 | 시스템 › 관리 | 로그인, 비밀번호 변경, 로그아웃 | `/api/login`, `/password`, `/logout` | scrypt, 세션 쿠키 | 잘못된 비밀번호 거부, 변경 후 이전 비밀번호 거부·새 비밀번호 로그인, CSRF 헤더 없는 변경 요청 거부(기존 테스트) | PASS |

### H. Learning Center 및 Practice Lab

| ID | 메뉴 | 기능 | API | 실제 엔진 | 검증 방법 | 상태 |
|---|---|---|---|---|---|---|
| H-01 | 교육 › Learning Center | 학습 주제, 용어집, 애니메이션 | 없음(정적) | — | 콘텐츠 테스트 187 passed, e2e 교육 스모크, ui_audit. L3–L4 N/A | PASS |
| H-02 | 교육 › Learning Center | 레슨 안 실제 실행(probe·simulate 등) | `/api/lab/*`, `/api/simulate` | netns | Lab이 꺼져 있으면 실행 전 안내(코드 확인). 실제 실행은 root `FAC_EDU_LAB=1` | BLOCKED (root) |
| H-03 | 교육 › Easy Center | 미션 시작·진행·종료, 초기화 | `/api/lab/*`, `/api/apply` | netns + nft | root `test_edu_labs.py`, `test_edu_seclabs.py` | BLOCKED (root) |
| H-04 | 네트워크 › 실습 랩 | Lab 생성·삭제·상태 | `POST /api/lab/create|destroy`, `GET /api/lab` | `ip netns`, veth | L6 root 없음 → 단계별 오류(`mount --make-shared /run/netns failed`)와 `ok:false`. 실제 생성·정리는 root(`lab.destroyed_cleanly`) | PARTIAL (root 대기) |
| H-05 | 교육 | 교육 시뮬레이션과 실제 커널 구분 | — | — | 시뮬레이터는 "예측", Lab 실행은 "실제 실행"으로 분리 표시. AUD-07로 Lab 꺼짐 시 고정 토폴로지 예측 | PASS |

### S. 공통·보안 관찰(수정 범위 밖, Security Assurance 단계로 이관)

| ID | 항목 | 현재 상태 | 근거 |
|---|---|---|---|
| SEC-A1 | CSP, X-Frame-Options, X-Content-Type-Options | 없음(응답 헤더는 `cache-control: no-store`뿐) | `/opt/fac` 운영 서버(8443) 읽기 전용 요청 |
| SEC-A2 | 로그인 시도 제한 | 없음 | `backend/fac/auth.py`, `app.py` login |
| SEC-A3 | 사용자 열거 타이밍 | 없는 사용자는 scrypt를 건너뜀 | `backend/fac/auth.py` |
| SEC-A4 | 세션 쿠키 | HttpOnly, SameSite=strict, TLS일 때 Secure. 운영 설치는 TLS 1.3(자체 서명) | 운영 서버 확인 |

## 4. 설치본(/opt/fac) 일치

- 설치본 백엔드는 커밋 `f4c186f`와 동일, 프런트엔드는 UI 고도화 커밋(`6b2448e`) 이전 상태입니다.
- 이번 감사의 수정(백엔드 5개 파일, `tools.js`)은 아직 설치본에 없습니다. 반영하려면 사용자가 `sudo ./install.sh`를 다시 실행해야 합니다(운영 서비스 재시작이 따르므로 자동 실행하지 않음).
- 운영 서비스: `fac.service` active, `run.sh --prod`, 0.0.0.0:8443 TLS 1.3, 버전 0.2.1. 인증 없는 `/api/config`는 401, 개발용 기본 비밀번호는 거부(설치 시 임의 비밀번호 사용 중).

## 5. 기술적 제한 사항

| 제한 | 영향 | 기록 |
|---|---|---|
| NIC가 관리용 `ens32` 1개 | 실제 LAN/DMZ/WAN 경로, 실제 클라이언트, 호스트 적용(V3–V8, V18–V20 실제 단말) 검증 불가 | 모든 데이터 경로 검증은 Practice Lab(veth/netns) 기준 |
| Claude Code에 root 없음(의도) | 커널 적용·트래픽·엔진 가동은 사용자 실행 스크립트로만 | `tests/vmware/functional_audit_root.sh` |
| Ubuntu 22.04 dnsmasq no-nftset | DNS 기반 앱 학습(nftset) 꺼짐 | doctor 경고, `test_dns_learning_fills_app_set_and_blocks` skip |
| wireguard-go가 PATH에 없음 | 사용자 공간 모드 대신 커널 모듈 사용 | `wireguard_go_bin()`이 `wireguard` 이름도 탐지 |
| 재부팅 복원(V23) | 재부팅 필요 | 사용자 작업 |
