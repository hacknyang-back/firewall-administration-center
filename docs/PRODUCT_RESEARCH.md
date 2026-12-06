# HackNyang FAC 제품 리서치 — 상용·오픈소스 NGFW 비교 분석

> **문서 목적**: HackNyang FAC(Firewall Administration Center)의 기능·정보구조·안전한 변경 절차를 설계할 때 참고하려고, 대표 NGFW/네트워크 보안 제품 6종의 **공식 문서**를 조사했습니다.
> **조사 대상**: Fortinet FortiGate(FortiOS), Arista NG Firewall(구 Untangle), OPNsense, pfSense, Sophos Firewall, ntopng
> **조사일 / 접근일**: 2026-12-05
> **인용 규칙**: 사실에 관한 서술에는 모두 `[F1]`, `[O3]` 같은 참조 태그를 붙였습니다. 태그는 문서 끝 「참고 문헌」의 URL을 가리킵니다. 공식 문서에서 확인하지 못한 내용은 **(공식 문서 미확인)**으로 표시하고 추정과 사실을 구분했습니다.
> **상표 고지**: FortiGate, FortiOS, FortiGuard, FortiView는 Fortinet의 상표이고, Sophos와 Xstream은 Sophos의 상표입니다. Arista, NG Firewall, Untangle은 Arista Networks의 상표이고, OPNsense는 Deciso B.V.의, pfSense와 Netgate는 Rubicon Communications(Netgate)의, ntop, ntopng, nDPI는 ntop의 상표입니다. FAC는 이들 제품과 관계가 없습니다. 이 문서는 **설계 개념**만 참고하며, FAC는 다른 제품의 이름·화면·아이콘·문구·트레이드 드레스를 복제하지 않습니다(§9 참조).

---

## 목차

0. [핵심 요약](#0-핵심-요약)
1. [조사 방법과 범위](#1-조사-방법과-범위)
2. [기준선: FAC의 현재 구현](#2-기준선-fac의-현재-구현)
3. [제품별 분석](#3-제품별-분석)
   - 3.1 [Fortinet FortiGate (FortiOS)](#31-fortinet-fortigate-fortios)
   - 3.2 [Arista NG Firewall (구 Untangle)](#32-arista-ng-firewall-구-untangle)
   - 3.3 [OPNsense](#33-opnsense)
   - 3.4 [pfSense (CE / Plus)](#34-pfsense-ce--plus)
   - 3.5 [Sophos Firewall (SFOS)](#35-sophos-firewall-sfos)
   - 3.6 [ntopng](#36-ntopng)
4. [비교 매트릭스](#4-비교-매트릭스)
5. [패킷 경로·NAT/필터 순서 비교 (시뮬레이터 정합성)](#5-패킷-경로natfilter-순서-비교-시뮬레이터-정합성)
6. [라이선스·구독 의존성과 FAC의 오픈소스 대체](#6-라이선스구독-의존성과-fac의-오픈소스-대체)
7. [What FAC adopts — FAC가 채택하는 설계 개념](#7-what-fac-adopts--fac가-채택하는-설계-개념)
8. [What FAC avoids — FAC가 피하는 것](#8-what-fac-avoids--fac가-피하는-것)
9. [클린룸 원칙: 이름·외관·상표](#9-클린룸-원칙-이름외관상표)
10. [교육(Easy Center / Learning Center) 관점의 시사점](#10-교육easy-center--learning-center-관점의-시사점)
11. [참고 문헌 (References)](#11-참고-문헌-references)

---

## 0. 핵심 요약

| # | 발견 | FAC에 주는 의미 |
|---|------|----------------|
| 1 | 조사한 제품 모두 정책을 **위에서 아래로 평가하고 처음 일치한 규칙을 적용(first-match)**하며, 일치하는 규칙이 없으면 **차단(implicit deny)**합니다[F1][S1][P2][O1][A4]. 다만 pfSense와 OPNsense는 floating rule에서 `quick`을 끄면 마지막 일치 규칙이 이기는 예외를 둡니다[P1][O1]. | FAC는 **단일 first-match 모델**을 유지하고, 예외적인 평가 순서는 만들지 않습니다. |
| 2 | **"이 패킷은 어떤 정책에 걸리는가?"**를 미리 확인하는 도구가 상용 제품의 핵심 UX입니다. FortiGate에는 Policy lookup[F2]과 debug flow[F9]가, Sophos에는 Policy tester[S4]가 있습니다. | FAC의 패킷 흐름 시뮬레이터와 Lab probe(실제 패킷)를 **"예측 → 실측" 2단계 학습 도구**로 키웁니다. |
| 3 | **변경 적용 안전장치**의 수준이 제품마다 크게 다릅니다. FortiGate는 저장하지 않으면 타임아웃 후 되돌리는 revert 모드를 제공합니다[F3]. pfSense와 OPNsense는 설정 이력·diff·수동 복원을 지원합니다[P3][O5]. Sophos는 펌웨어 안에 최신 백업 1개만 보관합니다[S10]. | FAC의 `validate(nft -c) → apply(원자적) → confirm 또는 자동 롤백` 방식은 조사한 제품 중 가장 엄격한 축에 속하며, FAC의 차별점으로 내세울 수 있습니다. |
| 4 | **NAT와 필터의 처리 순서**가 학습자가 가장 헷갈리는 지점입니다. 모든 제품이 DNAT를 라우팅과 필터보다 **먼저**, SNAT를 필터 **뒤에** 처리합니다[F4][P1][S2]. | 시뮬레이터 단계를 netfilter 훅(prerouting → forward → postrouting)과 일치시키고, Learning Center의 핵심 레슨으로 다룹니다. |
| 5 | 상용 NGFW의 IPS, 앱 제어, 웹 필터, AV는 거의 모두 **유료 구독**에 묶여 있습니다(FortiGuard[F6], Sophos 모듈[S6], Arista의 유료 OEM 엔진[A10]). | FAC는 Suricata, ET Open[X2], nDPI[N7], 공개 차단 목록(Spamhaus DROP[X3], abuse.ch[X4])으로 **구독 없이** 같은 개념을 가르칩니다. |
| 6 | 운영 화면에서 빠지지 않는 요소는 실시간 세션 표, 규칙 히트 카운터, "미사용/신규/변경" 규칙 상태 표시, 로그에서 해당 규칙으로 바로 이동하는 링크입니다[S1][S13][O1][O11][P9]. | FAC는 nft counter, conntrack, rule comment(`fac:pol:ID`)로 같은 경험을 구현할 수 있습니다. |

---

## 1. 조사 방법과 범위

- **소스 우선순위**: ① 벤더 공식 문서 포털(docs.fortinet.com, docs.sophos.com, docs.opnsense.org, docs.netgate.com, wiki.edge.arista.com / arista.com, ntop.org/guides) → ② 벤더 공식 데이터시트 → ③ 오픈소스 상류 프로젝트 공식 문서(Suricata, nftables, Emerging Threats, Spamhaus, abuse.ch). 블로그, 포럼, 서드파티 자료는 근거로 쓰지 않았습니다.
- **분석 축(제품마다 같은 순서)**: 개요/기능 → 메뉴(정보구조) → 아키텍처(OS·패킷 경로·엔진) → 정책 모델 → NAT → 실시간 트래픽·세션 → 보안 기능 → VPN → QoS → 대시보드 → 로깅·리포팅 → 설정 관리(커밋·롤백) → UX 강점·약점 → 라이선스 의존성.
- **한계**: 일부 FortiOS 페이지는 본문이 길어 일부 구간만 확인했습니다. 확인하지 못한 항목은 **(공식 문서 미확인)**으로 표시했습니다. 버전은 조사 시점에 공개된 문서(FortiOS 7.x/8.0, SFOS 19–23, OPNsense 26.x, pfSense latest, ntopng 6.7–7.1)를 기준으로 합니다.

---

## 2. 기준선: FAC의 현재 구현

비교의 기준점을 분명히 하려고, 조사 시점의 FAC 코드를 직접 확인했습니다(`/home/user/fac/backend/fac/`).

| 영역 | FAC 현재 구현 (코드 근거) |
|------|--------------------------|
| 데이터 평면 | nftables `table inet fac` 하나에 `input`, `forward`, `output`(filter), `prerouting`(dstnat), `postrouting`(srcnat) 체인을 둡니다(`compiler/nft.py`). |
| 정책 모델 | **Zone 기반** forward 정책을 위에서부터 평가하고 처음 일치한 정책을 적용합니다(first-match). 필드는 `src_zone/dst_zone`, `src/dst`(주소 객체), `service`, `action(accept/drop/reject)`, `log`, `ips`, `comment`입니다. 일치하는 정책이 없으면 `default_forward_policy`(기본값 drop)를 따릅니다(`models.py: Policy`, `Settings`). |
| 객체 | 주소 객체(host/network/range/group, 중첩 가능)와 서비스 객체(tcp/udp/icmp/icmpv6/any + 포트)(`models.py`). |
| Zone | `role`(wan/lan/dmz/guest/mgmt/vpn/custom)과 인터페이스 목록으로 구성합니다. 인터페이스가 없는 zone을 참조한 정책은 아무것도 매칭하지 않으며, 컴파일러가 이를 경고합니다. |
| NAT | `masquerade`, `snat`, `dnat` 규칙을 별도의 NAT 표에서 first-match로 처리합니다. DNAT 규칙은 있는데 forward 정책이 하나도 없으면 컴파일러가 경고합니다. |
| 관리 접근 | input 체인에서 `mgmt_zone`과 `allow_mgmt_ports`(기본 22, 8443)를 허용하고, 나머지는 기본 drop합니다. |
| 세션 | conntrack 목록 조회와 세션 kill(`engine/system.py`). |
| 카운터·룰셋 | nft counter를 JSON으로 파싱하고, 각 규칙에 `comment "fac:pol:ID"` / `"fac:nat:ID"` / `"fac:sys:*"` 태그를 붙입니다. |
| 로그 | 정책별 `log prefix "FAC:P{id}:{A/D/R}"`, 기본 차단 시 `FAC:FWD:D` / `FAC:IN:D`. |
| IPS | 정책의 `ips=true`가 verdict를 `queue num N [bypass]`(Suricata NFQUEUE)로 바꾸고, `ips_fail_open`이면 bypass를 붙입니다. Suricata `eve.json`에서 알림을 읽습니다(`engine/ids.py`). |
| QoS | tc HTB 트리를 만들고, 클래스마다 fq_codel을 달고, flower로 분류합니다(`compiler/services.py`). |
| DNS 필터 / VPN | dnsmasq 기반 DNS 차단과 WireGuard 설정을 생성하고, 적용 전에 CLI 미리보기를 보여줍니다. |
| 변경 관리 | candidate/running 분리, `validate`(컴파일 + `nft -c`) → `apply`(스냅샷 후 `nft -f` 원자적 로드) → `confirm`(번호가 붙은 revision 저장) 또는 타임아웃 시 **자동 롤백**, revision 복원, 감사 로그(`engine/apply.py`). |
| 교육 엔진 | 순수 Python **패킷 흐름 시뮬레이터**(ingress → conntrack → DNAT → routing → forward 정책 → SNAT → egress, 단계별 근거 포함)와 network namespace 기반 **실습 Lab**(실제 패킷 probe). 테스트는 시뮬레이터 예측과 커널 판정이 같은지 확인합니다(`engine/simulator.py`, `engine/lab.py`). |
| 패킷 캡처 | tcpdump 캡처와 줄 단위 파싱(`engine/capture.py`). |

---

## 3. 제품별 분석

### 3.1 Fortinet FortiGate (FortiOS)

#### 3.1.1 개요·기능
- FortiOS는 FortiGate 어플라이언스와 VM에서 동작하는 독자 OS입니다. 방화벽 정책, 보안 프로파일(AV, IPS, 웹 필터, 앱 제어 등), VPN, SD-WAN, 트래픽 셰이핑, 로깅을 하나의 GUI와 CLI로 관리합니다[F1][F4][F10][F12].
- 보안 기능은 두 방식으로 적용합니다. **Profile-based NGFW 모드**는 보안 프로파일을 만들어 정책에 붙이는 전통적인 방식입니다. **Policy-based NGFW 모드**에서는 애플리케이션과 URL 카테고리를 정책에 직접 지정합니다[F5].

#### 3.1.2 메뉴 구조(정보구조)
- 관리자 가이드에서 확인한 GUI 경로에는 `Policy & Objects`(정책 목록, Policy lookup)[F2]와 `Log & Report > Log Settings`[F12]가 있습니다. 관리자 가이드 목차는 Policies 아래에 Firewall policy, NGFW policy, Local-in policy, Interface policies, Source NAT, Destination NAT, Address objects를 두고, 이와 별도로 Security Profiles 장을 둡니다[F1].
- 정책 목록에는 **Interface Pair View**(입·출 인터페이스 쌍별 그룹, 기본값)와 **By Sequence**(평가 순서대로 평면 표시)라는 두 가지 보기가 있습니다. 정책에 `any`나 여러 인터페이스를 쓰면 Interface Pair View를 쓸 수 없고 By Sequence로 강제 전환됩니다[F2].

#### 3.1.3 아키텍처·패킷 경로
「Parallel Path Processing(Life of a Packet)」 문서는 패킷 경로를 다음 순서로 설명합니다[F4].
1. Ingress: DoS 정책 → IP 무결성 헤더 검사 → (IPsec이면) 복호화
2. Admission control(격리, 캡티브 포털)
3. 커널 pre-routing에서 **DNAT**("라우팅보다 먼저 DNAT해야 올바른 목적지로 라우팅할 수 있다")
4. 라우팅(SD-WAN 포함)
5. Stateful inspection
6. **Policy lookup**: 새 세션을 정책 표와 대조하고, allow이면 세션을 생성
7. 세션 관리와 session helper(SIP, FTP 등)
8. 사용자 인증, 디바이스 식별
9. 로컬 관리 트래픽
10. UTM/NGFW 검사: flow 엔진(IPS) 또는 proxy 엔진(WAD)
11. Egress에서 **SNAT**
12. IPsec 암호화 → 트래픽 셰이핑 → 송출
- UTM 처리가 필요 없는 트래픽의 상당 부분은 NP7 프로세서로 오프로드되고, IPsec은 CP9/CP10으로 가속됩니다[F4]. 오프로드된 트래픽은 flow 디버그로 볼 수 없습니다[F9].

#### 3.1.4 방화벽 정책 모델
- **매칭 기준**: 입력·출력 인터페이스, 출발지·목적지 주소(Virtual IP 포함), 사용자/그룹, 인터넷 서비스, 서비스(포트), 스케줄. 일치하는 정책이 없으면 트래픽을 거부합니다(implicit deny)[F1].
- **방향성**: 세션의 방향마다 정책이 따로 있어야 하고, 응답 트래픽은 허용된 세션에 속하므로 reverse-path 검사를 하지 않습니다[F1].
- **Zone**: Zone은 인터페이스를 묶는 그룹이며 라우팅에는 영향을 주지 않습니다. `intrazone deny`로 같은 zone 안의 트래픽을 기본 차단할 수 있습니다. Zone은 정책의 출발지·목적지 인터페이스 자리에 쓸 수 있지만, 같은 zone 안의 인터페이스끼리에 대한 정책은 만들 수 없습니다[F8].
- **Policy-based 모드**: SSL Inspection & Authentication 정책이 먼저 트래픽을 사전 매칭해 IPS 엔진으로 보내고, 그 뒤 Security policy가 애플리케이션·URL 카테고리로 Accept 또는 Deny를 결정합니다. 이 모드에서는 Central NAT가 항상 켜져 있습니다[F5].
- **검증 도구**: **Policy lookup**은 입력 인터페이스, 프로토콜, 출발지·목적지 주소, 포트를 입력받아 매칭되는 정책을 목록에서 하이라이트합니다. 투명 모드에서는 지원하지 않고, 라우트가 미리 있어야 합니다[F2]. **Debug flow**(`diagnose debug flow filter …`, `trace start`)로 패킷이 실제로 어떻게 처리되는지 추적할 수 있지만, 출력이 많으니 필요한 동안만 실행하라고 안내합니다[F9].

#### 3.1.5 NAT 모델
- 기본은 정책 단위 NAT(정책에서 NAT를 켜고 IP pool을 지정)입니다. **Central SNAT**을 켜면 정책의 NAT 옵션은 무시되고, 별도의 central SNAT 표가 위에서부터 first-match로 평가됩니다. 표는 입·출 인터페이스, 출발지·목적지, 프로토콜, 원래 포트로 매칭하며, NAT 정책은 보안 정책 **뒤에** 적용됩니다[F7].
- DNAT는 Virtual IP(VIP) 객체를 정책의 목적지로 지정해 구현합니다[F1].

#### 3.1.6 실시간 트래픽·세션 분석
- FortiView 모니터 계열(Sources, Sessions, Top Source/Destination Firewall Objects 등)은 관리자 가이드에 별도 장으로 있습니다[F13]. (세부 드릴다운 동작은 공식 문서 미확인)

#### 3.1.7 보안 기능
- AV, IPS, 웹 필터, 앱 제어, DLP 등을 flow 기반(단일 패스 IPS 엔진) 또는 proxy 기반(WAD)으로 검사합니다[F4][F5].

#### 3.1.8 VPN
- IPsec VPN 중심입니다. FortiOS 7.6.3부터 **SSL VPN 터널 모드가 GUI와 CLI에서 모두 제거**되고 IPsec VPN(TCP 443 지원)으로 대체되었습니다. 업그레이드할 때 설정이 이전되지 않으므로 업그레이드 전에 직접 옮겨야 합니다[F11].

#### 3.1.9 QoS
- **Traffic shaping policy**가 IP 헤더와 상위 계층 조건으로 트래픽을 매칭해 shaper, class ID, DSCP를 지정합니다. 위에서 아래로 매칭하며, 방화벽 정책 lookup이 **먼저** 수행됩니다. 방화벽 정책에 shaper를 직접 다는 레거시 방식은 권장하지 않으며, 두 방식을 섞지 말라고 안내합니다[F10].

#### 3.1.10 로깅·리포팅
- `Log & Report > Log Settings`에서 무엇을 기록할지, 어디에 저장할지(로컬 또는 원격), 얼마나 자주 저장할지를 설정합니다. 로컬 트래픽 로깅은 양이 많아서 기본으로 꺼져 있습니다[F12].

#### 3.1.11 설정 관리
- `cfg-save` 모드는 세 가지입니다[F3].
  - **automatic**(기본): 변경 즉시 메모리와 플래시에 저장
  - **manual**: 메모리에만 반영하고 플래시 저장은 관리자가 결정. 저장하지 않은 변경이 있으면 배너가 표시되고, 재부팅하면 되돌아갑니다.
  - **revert**: `cfg-revert-timeout` 안에 저장하지 않으면 마지막 저장 지점으로 **자동 복귀**합니다. 타임아웃 전에 경고 팝업이 뜨고 "1분 연장"을 고를 수 있습니다.
- → FAC의 confirm/auto-rollback과 개념이 같습니다. "연장" UX는 참고할 만합니다.

#### 3.1.12 UX 강점·약점 (FAC 관점)
- **강점**: Policy lookup의 "입력 → 정책 하이라이트" 흐름[F2], 인터페이스 쌍 보기[F2], 패킷 경로를 단계별로 설명한 공식 문서[F4], 타임아웃 기반 revert[F3].
- **약점**: Profile/Policy 두 NGFW 모드, 정책 단위 NAT와 Central NAT, 정책 내 shaper와 shaping policy처럼 **같은 일을 하는 방법이 여럿**이라 학습 비용이 큽니다[F5][F7][F10]. 하드웨어 오프로드 때문에 디버그 가시성이 제한됩니다[F9]. 주요 보안 기능은 구독이 필요합니다[F6].

#### 3.1.13 라이선스·구독 의존성
- AV와 IPS 엔진·시그니처 업데이트를 받으려면 **FortiGuard AV+IPS 라이선스**가 필요합니다. ATP 번들은 IPS, 안티멀웨어, 앱 제어를 포함하고, UTP 번들은 DNS·URL 필터링, 안티봇넷 등을 추가하며, EP 번들은 CASB, DLP 등을 더합니다[F6].

---

### 3.2 Arista NG Firewall (구 Untangle)

#### 3.2.1 개요·기능
- Linux 기반 오픈소스 플랫폼에 **앱(App)** 단위 모듈을 설치하는 구조입니다. 기능은 Protect(방화벽, 위협 차단, IPS, 피싱·바이러스 차단), Filter(광고 차단, 앱 제어, 스팸, HTTPS/SMTP 검사, 웹 필터), Perform(대역폭 제어, WAN 분산·페일오버, 웹 캐시), Connect(캡티브 포털, IPsec, OpenVPN, Tunnel VPN, WireGuard), Manage(디렉터리 연동, 정책 관리, 리포트)로 나뉩니다[A6].
- 자체 하드웨어, Arista 어플라이언스, 가상화, 클라우드에 배포할 수 있습니다[A6]. 배포 모드는 **Router**(엣지 장비)와 **Transparent Bridge**(기존 방화벽 뒤에 투명하게 설치) 두 가지입니다[A2].

#### 3.2.2 메뉴 구조
- 최상위 영역은 **Dashboard**, **Apps**, **Config**(네트워크 등 시스템 설정, 예: `Config > Network`), **Reports**입니다[A2]. 세션 뷰어(Sessions)와 호스트 뷰어(Hosts), 디바이스 뷰어(Devices)는 별도 문서로 있습니다[A8].
- 앱은 **Filter Application**(정책마다 1개 인스턴스: Web Filter, Virus Blocker, Application Control, Firewall, Intrusion Prevention, Threat Prevention, Bandwidth Control, SSL Inspector 등)과 **Service Application**(모든 정책에 공통: Reports, Policy Manager, Directory Connector, WAN Failover/Balancer, IPsec VPN, OpenVPN, WireGuard VPN, Configuration Backup 등)으로 나뉩니다[A5].

#### 3.2.3 아키텍처
- 상류 프로젝트로 Linux kernel, Debian, PostgreSQL, Java(JRE), libnetfilter-queue, libnetfilter-conntrack, Suricata(IPS), Emerging Threats(IPS 규칙), ClamAV(Virus Blocker Lite), SpamAssassin, OpenVPN, ExtJS(UI) 등을 씁니다. Spam Blocker, Virus Blocker, Web Filter, Application Control은 **유료 OEM 기술**을 사용합니다[A10].
- 즉, netfilter-queue로 사용자 공간(Java UVM)에 세션을 넘기고 앱들이 **파이프라인**으로 처리하는 구조로 보입니다. 세션 뷰어에는 스캔된 세션의 앱 처리 순서를 보여주는 "Pipeline" 열이 있습니다[A8].
- Firewall 앱의 규칙은 **iptables 규칙이 아닙니다**("Firewall has nothing to do with iptables")[A4].

#### 3.2.4 방화벽 정책 모델
- Firewall 앱은 장비를 **통과하는** TCP/UDP 세션만 다룹니다. 장비 자체로 향하는 트래픽은 `Config > Network > Advanced`의 Access Rules가 담당합니다[A4].
- 동작은 Pass, Block, **Flag**(로그에 표시만 하고 트래픽에는 영향 없음)입니다. 규칙은 위에서 아래로 **first-match**로 평가합니다. 앱 기본값은 "아무것도 차단하지 않음"이며, 라우터 모드에서는 NAT가, 브리지 모드에서는 상단 방화벽이 인바운드를 막는다는 전제입니다[A4].
- NAT가 관여할 때는 "가장 많은 정보를 얻을 수 있는 쪽" 주소로 매칭합니다[A4].
- **Policy Manager**: 정책마다 앱 묶음과 설정을 독립적으로 둡니다. 새 세션마다 규칙(사용자, 그룹, IP/서브넷 등)을 순서대로 평가해 어떤 정책으로 처리할지 정하고, 일치하는 것이 없으면 Default Policy를 씁니다. 부모-자식 상속을 지원하며, 상속된 앱은 회색으로 표시되고 자식에서 다시 설치하면 override됩니다[A3].

#### 3.2.5 NAT 모델
- 포트 포워딩은 `Config > Network > Port Forward Rules`에서 설정하며, Firewall 앱과는 별개입니다[A4].

#### 3.2.6 실시간 트래픽·세션
- **Sessions 뷰어**는 활성 세션을 한 줄에 하나씩 보여주며 자동 새로고침, 열 추가·제거, 열 기준 그룹핑과 필터를 지원합니다. 열에는 정책, NAT 전후의 클라이언트·서버 주소와 포트, 지리 정보, 속도, Application Control 분류(애플리케이션, 카테고리, 신뢰도, 위험도 등), Bandwidth Control 우선순위 등이 있습니다. 세션 kill 기능은 문서에 언급이 없습니다[A8].

#### 3.2.7 보안 기능
- **Intrusion Prevention**: Suricata 기반이며 시그니처는 4만 개가 넘습니다. 시그니처를 하나하나 관리하지 않고 **규칙(Recommended / Enable Log / Enable Block / Disable / Whitelist)**으로 묶어 관리하며, 어떤 규칙에도 해당하지 않는 시그니처는 비활성입니다. 오탐을 막으려고 대부분의 시그니처는 기본으로 차단하지 않습니다. 앱은 설치되어도 기본적으로 꺼져 있고 RAM 2GB 이상이 필요합니다. All Events 리포트에서 Log를 Block으로 바로 바꿀 수 있습니다[A7].
- **Application Control**: Procera의 NAVL 엔진으로 분류합니다. 보통 몇 패킷 안에 분류가 끝나며, 15 chunk 안에 끝나지 않으면 그때까지의 정보로 규칙을 평가합니다. 동작은 Block(TCP RST), **Tarpit**(상대가 응답하지 않는 것처럼 보이게 함), Flag입니다[A9].
- Virus Blocker는 Bitdefender 시그니처를 씁니다[A6].

#### 3.2.8 VPN·QoS·리포트
- IPsec VPN, OpenVPN, WireGuard VPN 앱이 있고, QoS는 Bandwidth Control 앱이 담당합니다[A5][A6].
- Reports는 온라인 조회, 이메일 요약, Google Drive 백업을 지원합니다[A1].

#### 3.2.9 설정 관리
- Configuration Backup 서비스 앱이 있습니다[A5]. commit-confirm이나 자동 롤백 방식은 **(공식 문서 미확인)**입니다.

#### 3.2.10 UX 강점·약점
- **강점**: "앱을 설치하면 기능이 생긴다"는 **모듈형 정신 모델**이 초보자에게 직관적입니다[A5]. IPS 규칙을 Recommended로 묶어 관리하는 방식[A7], 세션 뷰어에서 정책·파이프라인·NAT 전후 주소를 한눈에 보여주는 점[A8], Flag 동작(차단하지 않고 표시만)[A4].
- **약점**: Firewall 앱과 iptables, Access Rules, Port Forward가 분리되어 있어 **실제 커널 경로와 UI가 1:1로 대응하지 않습니다**[A4]. 핵심 분류·필터 엔진이 유료 OEM입니다[A10]. 세션 kill이 문서에 없습니다[A8].

#### 3.2.11 라이선스 의존성
- 일부 앱에는 무료 버전(Lite)이 있고, 일부는 플랫폼에 무료로 포함됩니다[A6]. Spam Blocker, Virus Blocker, Web Filter, Application Control은 유료 OEM 기술입니다[A10].

---

### 3.3 OPNsense

#### 3.3.1 개요·기능
- FreeBSD 기반의 오픈소스 방화벽·라우팅 플랫폼이며 Phalcon 기반 MVC 프레임워크를 씁니다[O6]. 기능으로는 stateful 방화벽, VLAN, 트래픽 셰이퍼, 캡티브 포털, 프록시, IPsec·OpenVPN, HA(설정 동기화·상태 동기화), IDS/IPS, NetFlow, DNS·DHCP, 암호화된 클라우드 백업, 플러그인을 제공합니다[O6].

#### 3.3.2 메뉴 구조
- 로고를 누르면 Lobby(대시보드)로 이동합니다. 메뉴는 카테고리 → 기능 → 설정의 3단계이고, 오른쪽 위에 **type-ahead 메뉴 검색**과 시스템 상태 표시(회색=정상, 빨강=오류, 노랑=경고, 파랑=정보)가 있습니다[O14]. 문서의 최상위 구분은 Reporting, System, Interfaces, Firewall, VPN, Services입니다[O14].

#### 3.3.3 아키텍처
- pf 기반입니다. IPS는 Suricata와 **netmap**을 사용합니다[O4]. NetFlow는 커널 netgraph(ng_netflow)로 구현합니다[O7]. 셰이퍼는 pipe와 queue(WF2Q+)를 씁니다[O9].

#### 3.3.4 방화벽 정책 모델
- **처리 순서**: 섹션별로 순차 처리하며 Floating → Interface group → Interface 순입니다. 시스템이 정의한 자동 규칙이 사용자 규칙의 앞뒤를 감쌉니다[O1][O3].
- **quick = first-match**: 규칙은 기본적으로 quick이라 첫 일치가 적용됩니다. quick이 아니면 "last match wins"이며, 기본 deny가 이 방식으로 동작합니다[O1].
- 기본은 stateful이고, 인바운드 기본 정책은 block입니다. 동작은 Pass, Block(조용히 버림), Reject(TCP RST 또는 ICMP unreachable)입니다[O1].
- **"NAT rules are always processed before filter rules!"**[O1]
- **Inspect** 버튼을 누르면 시스템 자동 규칙과 **규칙 통계**(카운터, 활성 상태 수)가 함께 표시됩니다[O1].
- 규칙을 바꾼 뒤에는 기존 상태가 새 정책을 따르도록 `Firewall ‣ Diagnostics ‣ States`에서 상태를 리셋해야 할 수 있습니다[O1].
- **Security Zones how-to**: Interface group을 zone처럼 쓰는 방법을 소개합니다. 패킷은 들어온 인터페이스로 zone이 정해지고, 그룹마다 `ZONE net` 별칭이 자동으로 생깁니다. 새 VLAN은 그룹에 넣기만 하면 기존 규칙이 자동으로 적용됩니다[O2].

#### 3.3.5 NAT 모델
- Destination NAT(Port Forward, 연동 필터 규칙 자동 생성 옵션 있음), One-to-one, Source NAT(Outbound: **Automatic / Hybrid / Manual / Disabled**), NPTv6. NAT 규칙은 섹션별 Sequence 순으로 평가합니다[O15].
- Automation 메뉴로 만든 Source NAT 규칙은 다른 규칙보다 **먼저** 매칭됩니다[O3].

#### 3.3.6 실시간 트래픽·세션 분석
- **Live View** 로그: 필드, 조건(contains/is/is not/does not contain), 값으로 필터를 조합하며 기본은 AND이고 OR로 바꿀 수 있습니다. 로그 줄의 `rid` 링크를 누르면 해당 규칙으로 이동하지만, 규칙이 바뀐 뒤의 과거 로그는 부정확할 수 있습니다. established 상태는 첫 패킷만 기록되므로 패킷 캡처를 함께 쓰라고 권합니다[O11].
- **Insight(NetFlow)**: 인터페이스별 상위 IP·포트, 패킷·바이트 수를 보여줍니다. 데이터는 5단계 해상도로 집계됩니다(최근 2시간은 30초 평균, 8시간은 5분, 1주는 1시간, 1개월과 1년은 24시간). CSV 내보내기를 지원합니다[O7].

#### 3.3.7 보안 기능(IDS/IPS)
- Suricata로 IDS 또는 IPS(netmap 인라인)를 운영합니다. 규칙의 action이 drop일 때만 차단합니다. ET Open은 무료지만 **"전체 범위를 다루는 룰셋이 아니다"**라고 경고하며, ETPro는 상용(oinkcode 필요)입니다. abuse.ch의 SSL Blacklist, Feodo Tracker, URLHaus 목록을 쓸 수 있습니다[O4].
- **Policies**로 규칙 동작을 일괄 변경하는 방식을 권장하며, 겹치는 정책은 우선순위 번호가 가장 낮은 첫 일치를 적용합니다[O4].
- 제약: WAN에서는 NAT된 트래픽만 보이므로 내부 인터페이스 쪽 검사를 권장합니다. IPS 모드는 netmap을 지원하는 실제 NIC가 필요하고 하드웨어 오프로딩을 꺼야 합니다[O4].

#### 3.3.8 VPN
- WireGuard는 instance와 peer로 구성합니다. 인터페이스를 할당하면 IPv4 Source NAT 규칙이 자동으로 생기고, MSS clamping 정규화 규칙(IPv4 1380, IPv6 1360)을 권장합니다[O13]. IPsec과 OpenVPN도 지원합니다[O6].

#### 3.3.9 QoS
- **Pipe**는 대역폭 상한(하드 리밋), **Queue**는 pipe 안의 가중치(WF2Q+), **Rule**은 트래픽을 분류하며 방화벽 규칙과 **독립적으로** 처리됩니다. VM에서는 `kern.hz`를 1000 이상으로 올리라고 권장합니다[O9].

#### 3.3.10 대시보드
- 위젯은 System Information, Memory, Disk, CPU, Gateways, Interface Statistics, Firewall(최근 로그에서 라이브 로그로 확장 가능), Traffic Graph, Services(시작·재시작·중지) 등입니다. 편집 모드에서 이동·크기 조절·추가·삭제를 하고, **Save를 눌러야 유지되며 사용자별로 저장**됩니다[O10].

#### 3.3.11 설정 관리
- **History**: 백업을 선택하면 이전 백업과 **unified diff**로 비교해 보여주고, 되돌리기·삭제·다운로드를 할 수 있습니다. 되돌려도 **서비스는 자동으로 재시작되지 않으므로** 재부팅이 필요할 수 있습니다. 보관 개수를 설정할 수 있고 sftp, Git, Nextcloud 백업을 지원합니다[O5].
- **Snapshots**(ZFS 필요): 위험한 변경 전에 `known-good` 스냅샷을 만들고 바로 활성화해 두면, 재부팅이나 전원 순환 시 자동으로 마지막 정상 상태로 돌아가는 안전장치가 됩니다[O12].
- 필터 API에는 `apply`(방화벽 리로드)가 있습니다[O8]. GUI 수준의 "적용 후 일정 시간 안에 확인하지 않으면 롤백"하는 기능은 **(공식 매뉴얼 미확인)**입니다.

#### 3.3.12 UX 강점·약점
- **강점**: Inspect로 자동 규칙과 통계를 투명하게 보여줌[O1], 로그에서 규칙으로 바로 이동[O11], 메뉴 type-ahead 검색[O14], 사용자별 위젯 대시보드[O10], 설정 diff[O5].
- **약점**: Floating, 그룹, 인터페이스, quick 여부가 얽힌 **평가 순서**가 학습자에게 어렵습니다[O1]. 규칙을 바꾼 뒤 상태를 직접 리셋해야 할 수 있습니다[O1]. 설정을 되돌릴 때 서비스 재시작을 직접 챙겨야 합니다[O5].

#### 3.3.13 라이선스 의존성
- 플랫폼은 오픈소스입니다[O6]. 구독이 필요한 부분은 ETPro 같은 선택 사항뿐입니다[O4].

---

### 3.4 pfSense (CE / Plus)

#### 3.4.1 개요·기능
- 방화벽·라우터 용도로 맞춘 FreeBSD 배포판이며, 2004년 m0n0wall에서 갈라져 나왔습니다. 방화벽, 라우팅, VPN, IDS/IPS(패키지), 패키지 시스템을 제공합니다[P11].
- 2021년에 상용 **pfSense Plus**가 나오면서 오픈소스판은 **Community Edition(CE)**이 되었습니다. Plus 전용 기능에는 ZFS Boot Environment GUI, OpenVPN DCO, IIMB/QAT 암호 가속, L2 필터 규칙, NetFlow/IPFIX 내보내기 등이 있습니다[P12].

#### 3.4.2 메뉴 구조
- 최상위 메뉴는 System, Interfaces, Firewall, Services, VPN, Status, Diagnostics입니다[P8]. Diagnostics에는 ARP/NDP Table, Backup & Restore, Command Prompt, DNS Lookup, Limiter Info, Packet Capture, pfInfo, pfTop, Ping, Routes, **States**, States Summary, System Activity, Tables, **Test Port**, Traceroute 등 25개 항목이 있습니다[P8].

#### 3.4.3 방화벽 정책 모델
- Stateful이라 응답 트래픽은 자동으로 허용되며, **트래픽이 들어오는 인터페이스에만** pass 규칙이 있으면 됩니다(ingress 필터링)[P2].
- 인터페이스 탭 규칙은 **first-match**이므로 "가장 허용적인 규칙은 아래쪽에" 두라고 안내합니다. Ethernet 규칙과 Floating 규칙은 예외입니다[P2].
- 처리 순서: Ethernet(L2) 규칙 → (인바운드) NAT → Floating → Interface group → Interface 탭 규칙 → 자동 VPN 규칙. **quick이 없는 Floating 규칙은 last-match wins**입니다[P1].
- Block은 조용히 버리고 Reject는 응답을 보냅니다. WAN에는 block, 내부에는 reject를 권장합니다[P2].

#### 3.4.4 NAT 모델
- "인터페이스로 **들어올 때는 NAT가 방화벽 규칙보다 먼저**, **나갈 때도 outbound NAT가 방화벽 규칙보다 먼저**" 적용됩니다[P1].
- Outbound NAT 모드는 **Automatic**(기본), **Hybrid**(수동 규칙을 먼저 보고 나머지는 자동), **Manual**, **Disabled**입니다. Automatic 모드에서는 Outbound NAT 목록의 규칙이 무시됩니다. Static Port는 원래 소스 포트를 유지합니다(IPsec non-NAT-T, SIP/RTP 등)[P6].

#### 3.4.5 실시간 트래픽·세션
- **Diagnostics > States**: 인터페이스, 프로토콜, 출발지·목적지(NAT 변환은 괄호로 표시), 상태(예: ESTABLISHED:ESTABLISHED), 패킷과 바이트 수를 보여줍니다. 모든 열을 대상으로 텍스트 필터를 쓸 수 있고, 행 단위로 kill하거나 IP·서브넷으로 검색한 뒤 **Kill States**로 한꺼번에 끊을 수 있습니다. "Require State Filter" 옵션을 켜면 필터를 걸기 전에는 표를 보여주지 않습니다[P9].
- pfTop과 Packet Capture GUI도 제공합니다[P8].

#### 3.4.6 보안 기능
- IDS/IPS는 Snort와 Suricata **패키지**로 제공하며, 두 패키지는 설계가 비슷합니다[P4].
- **pfBlockerNG** 패키지는 여러 IP 목록 URL(Spamhaus DROP/EDROP, DShield 등)을 하나의 별칭(alias)으로 묶어 정책에 쓰거나, GeoIP로 국가 단위 차단을 할 수 있습니다. 규칙 순서를 직접 정하려면 "Alias only"로 두고 규칙을 직접 작성하라고 권장합니다[P5].

#### 3.4.7 QoS
- **ALTQ**(pf와 NIC 드라이버에 강하게 묶임, 켜면 처리량이 크게 떨어짐)와 **Limiters**(그룹, IP, 네트워크 단위 하드 리밋, 보통 방향별로 한 쌍)가 있으며, ALTQ용 마법사를 제공합니다[P7].

#### 3.4.8 대시보드
- 위젯은 System Information, Interfaces, Interface Statistics, Gateways, Firewall Logs, Traffic Graphs, Services Status, OpenVPN, IPsec, CARP Status, S.M.A.R.T., Thermal Sensors 등입니다[P10].

#### 3.4.9 설정 관리
- 기본으로 **직전 설정 30개**와 현재 설정을 Config History에 보관하며, 개수는 바꿀 수 있습니다. 항목마다 누가 무엇을 바꿨는지 설명이 붙습니다. 두 항목을 골라 **Diff**로 비교하고 undo 아이콘으로 복원합니다. 큰 변경을 복원하면 재부팅이 필요할 수 있고, 콘솔 메뉴 15번(Restore Recent Configuration)으로도 복원할 수 있습니다[P3].
- 자동 롤백 타이머는 **(공식 문서 미확인)**입니다.

#### 3.4.10 UX 강점·약점
- **강점**: 처리 순서를 공식 문서에서 명확히 설명합니다[P1]. 상태 표의 일괄 kill[P9], 변경 설명이 붙는 설정 이력[P3], 풍부한 Diagnostics 도구 모음[P8].
- **약점**: Floating 규칙의 예외 의미론[P1], ALTQ의 성능 저하와 드라이버 의존성[P7], 복원할 때 재부팅이 필요할 수 있음[P3], 핵심 보안 기능이 서드파티 패키지에 기대는 점[P4][P5].

#### 3.4.11 라이선스 의존성
- CE는 오픈소스입니다[P11]. Plus 전용 기능이 있고[P12], Snort의 상용 규칙 같은 패키지별 규칙 소스가 따로 있습니다(세부는 공식 문서 미확인).

---

### 3.5 Sophos Firewall (SFOS)

#### 3.5.1 개요·기능
- XGS 어플라이언스, VM, 클라우드에서 동작합니다. 방화벽, IPS, 웹·앱 제어, 이메일, WAF, VPN, Zero-day 분석, Active threat response 등을 제공합니다[S6][S12].

#### 3.5.2 메뉴 구조
- 관리자 도움말의 최상위 구분은 다음과 같습니다[S12].
  - **Monitor & analyze**: Control center, Current activities, Reports, Zero-day protection, Diagnostics, Config Studio, Object usage
  - **Protect**: Rules and policies, Intrusion prevention, Web, Applications, Wireless, Email, Web server, Active threat response
  - **Configure**: Remote access VPN, Site-to-site VPN, Network, Routing, Authentication, System services
  - **System**: Sophos Fusion(구 Central), Profiles, Hosts and services, Administration, Backup and firmware, Certificates, Logs 등
- → **"관찰 → 보호 → 구성 → 시스템"으로 나눈 업무 흐름형 정보구조**가 특징입니다.

#### 3.5.3 아키텍처
- **Xstream 아키텍처**: SlowPath(커널 방화벽 스택, 사용자 공간 모듈, offload 모듈)가 연결 초기의 패킷을 본 뒤 오프로드 여부를 정합니다. 오프로드된 흐름은 **FastPath**가 처리하며, XGS에서는 전용 Xstream Flow Processor(NPU)가 처리합니다. **단일 DPI 엔진**이 L4 이상을 스트리밍 방식으로 검사하면서 TLS 복호화, IPS, 앱 식별, 웹 필터, AV를 수행합니다. IPS, 웹, AV, 앱 제어가 걸리지 않은 트래픽은 핸드셰이크 뒤에 오프로드되고, 앱 제어 대상은 약 8패킷 뒤에 오프로드됩니다[S3].

#### 3.5.4 방화벽 정책 모델
- 방화벽 규칙은 **zone과 네트워크 사이**의 트래픽을 제어합니다. 규칙마다 출발지·목적지 zone을 지정하며, 평가는 **위에서 아래로 처음 일치**하는 규칙을 찾습니다. Rule group은 정리용일 뿐 평가 단위가 아닙니다[S1].
- 맨 아래에는 수정, 삭제, 이동이 모두 불가능한 **"Drop all" 규칙(#0)**이 있습니다. 자동 생성된 규칙(MTA, IPsec 등)은 맨 위에 놓이므로, 새 규칙을 맨 위에 두면 이 자동 규칙을 의도치 않게 가로챌 수 있다고 경고합니다[S1].
- 규칙 하나에 웹·앱 정책, IPS, 프록시 필터링과 복호화, Zero-day 분석, 악성코드 검사, Security Heartbeat, 대역폭, DSCP, 로깅을 모두 붙입니다[S1].
- **규칙 상태 배지**: Unused(24시간 동안 일치 없음), Disabled, Changed(24시간 안에 변경), New(24시간 안에 생성). 사용 카운트와 "Feature and service" 아이콘 열이 있고, 모든 파라미터로 필터할 수 있습니다[S1].
- **Zone**: "zone은 인터페이스의 그룹"이며 유형은 LAN, DMZ, WAN, VPN, WiFi입니다. **LAN 간 트래픽도 기본 차단**이라 LAN-to-LAN 규칙이 있어야 합니다. Zone마다 관리 서비스 접근(Device access)도 지정합니다[S5].
- **Policy tester**: URL, 사용자, 시간과 요일, 출발지 IP, 출발지 zone(자동 감지 가능)을 입력하면 일치하는 방화벽 규칙, SSL/TLS 규칙, 웹 정책을 하이퍼링크로 보여줍니다. SD-WAN 경로는 반영하지 않고, MAC 기반 규칙은 매칭하지 못합니다[S4].

#### 3.5.5 NAT 모델
- 방화벽 규칙이 먼저입니다. NAT는 허용된 트래픽만 변환하며, NAT 규칙은 **변환 전(original)** 출발지, 목적지, 서비스와 입·출 인터페이스로 매칭합니다[S2].
- 나가는 트래픽은 방화벽 규칙을 적용한 뒤 SNAT를 적용합니다. 들어오는 트래픽은 **DNAT를 먼저 조회해 변환 후 목적지를 정하고**, 그 목적지의 zone으로 방화벽 규칙을 매칭합니다. 예를 들어 DMZ 웹서버로 DNAT하면 방화벽 규칙의 목적지 zone은 DMZ여야 합니다[S2].
- NAT는 **연결의 첫 패킷에만** 적용되므로 규칙을 바꿔도 기존 연결에는 영향이 없습니다[S2].
- **Linked NAT**: 특정 방화벽 규칙과 연결된 SNAT 규칙입니다. 연결을 끊으면 독립적으로 편집할 수 있습니다[S1].

#### 3.5.6 실시간 트래픽·세션
- **Live connections**: 애플리케이션, 출발지 IP, 사용자 이름으로 그룹핑합니다. 열은 업로드·다운로드 전송량, 상·하행 대역폭, 특성, 연결 수입니다. 상세 보기에는 시작 시각, 입·출 인터페이스, IP와 포트, **방화벽 규칙 ID와 NAT 규칙 ID**가 나옵니다. 시스템이 생성한 트래픽의 규칙 ID는 0입니다[S13].

#### 3.5.7 대시보드(Control center)
- 위젯은 System(서비스 실시간 상태), Traffic insight(최근 24시간), User & device insights, Active threat response, Active firewall rules(활성 규칙 수와 일치 트래픽), Reports, Messages입니다[S7].
- Traffic insight는 웹 활동, 클라우드 앱, 허용·차단된 앱 카테고리 상위 5개, 네트워크 공격 상위 5개 호스트, 웹 카테고리 상위 5개를 보여주며, **클릭하면 필터가 걸린 리포트로 이동**합니다[S11].

#### 3.5.8 로깅·리포팅
- **Log viewer**: 모듈, 시간, 필드·조건·값, 자유 텍스트로 필터하고, 로그 값을 클릭하면 바로 필터에 추가됩니다. 표준 보기와 상세 보기(NAT 변환 주소 `src_trans_ip`)를 제공합니다. 일시정지와 CSV 내보내기가 되고, 로그 항목에서 **방화벽 규칙, 웹 정책, SSL/TLS 규칙을 바로 수정**할 수 있습니다. 데이터 익명화(사용자, IP, MAC 마스킹)는 권한이 있어야 해제할 수 있습니다[S9].

#### 3.5.9 설정 관리
- 예약 백업의 대상은 로컬, FTP, 이메일이며 비밀번호로 암호화됩니다. 장비에는 **최신 백업 1개만 보관**합니다. 복원하면 현재 설정을 대체하고 **방화벽을 재시작**하며, 날짜·시간 커스텀 설정은 복원되지 않습니다[S10].
- **Config Studio**: 내보낸 `Entities.xml`을 브라우저에서 로컬로 분석하는 도구입니다. 정책 테스트, 객체 사용처 추적, **섀도·중복 규칙 검사**, 두 설정을 추가·삭제·변경·동일로 나눠 비교하는 기능을 제공합니다[S8].
- commit-confirm 방식의 자동 롤백은 **(공식 문서 미확인)**입니다.

#### 3.5.10 UX 강점·약점
- **강점**: 업무 흐름형 메뉴[S12], 규칙 상태 배지와 사용 카운트[S1], Policy tester[S4], 로그에서 규칙 편집으로 이어지는 동선[S9], 세션 상세의 규칙 ID와 NAT ID[S13], 섀도 규칙 검사[S8].
- **약점**: 규칙 하나에 기능이 지나치게 많이 얽혀 있습니다[S1]. 장비 내 백업 보관이 1개뿐입니다[S10]. 대부분의 보안 기능이 구독 모듈에 묶여 있습니다[S6]. NAT와 방화벽의 zone 해석(post-NAT zone)이 직관적이지 않습니다[S2].

#### 3.5.11 라이선스 의존성
- Base License는 stateful 방화벽, VPN, 무선, HA를 제공합니다. **Network Protection**(IPS, 위협 피드), **Web Protection**(웹 필터, 앱 제어, 웹 악성코드), **Zero-day Protection**, Email Protection, Webserver Protection(WAF), Central Orchestration은 별도 구독이며, Xstream/Standard 번들로 묶어 판매합니다[S6].

---

### 3.6 ntopng

#### 3.6.1 개요·성격
- ntopng는 **방화벽이 아니라 트래픽 가시성·분석 도구**입니다. 정책을 인라인으로 집행하는 일은 nEdge와 nFW가 담당합니다[N4][N5].
- 패킷은 libpcap이나 PF_RING으로 직접 캡처하며 미러 포트나 TAP도 쓸 수 있습니다. 플로 수집은 nProbe와 ZeroMQ로 연동하고, 과거 플로는 ClickHouse로 내보냅니다[N5].
- **nDPI**(LGPLv3)로 450개가 넘는 L7 프로토콜을 식별하고, 56종이 넘는 flow risk와 암호화 트래픽 분석(TLS 인증서·지문)을 지원합니다[N7].

#### 3.6.2 메뉴 구조
- 사용자 가이드의 최상위 구분은 Network Interface(Dashboard, Monitoring, Alerts, Flows, Hosts, Maps, Interface), System Interface(Health), Alerts, Monitoring, Policies, Settings, Developer, Help입니다[N3].

#### 3.6.3 실시간 트래픽 분석
- **Active Flows**: 애플리케이션(nDPI, 식별하지 못하면 Unknown), L4 프로토콜, 클라이언트와 서버(국가 플래그 포함), 지속 시간, **방향별 Breakdown 바**, 실시간 처리량, 총 바이트를 보여줍니다. 적용된 필터는 표 위에 표시되고 하나씩 지울 수 있습니다. 플로 상세는 몇 초마다 갱신되며 TLS, SSH(HASSH), DNS 정보를 포함합니다[N2].
- **Hosts**: 10초마다 자동 새로고침합니다. 열은 IP, 이름, 플로·알림 수, **score**("높을수록 의심스러움"), 송수신 트래픽, 처리량입니다. 필터 상태가 URL에 남아 북마크할 수 있습니다. 호스트 상세 탭에는 Traffic, Packets, Ports, ICMP, Applications, DNS, TLS(JA3), SSH(HASSH), HTTP, Flows, Geomap, 차트 등이 있습니다[N8].

#### 3.6.4 탐지(Behavioural checks)
- Flow check는 라이브 플로에 대해 Blacklisted Flow, TLS Cert Issues, DGA 도메인 의심, Remote-to-Local 비보안 프로토콜(RDP 등), ACL 위반 등을 검사합니다. ACL 위반은 **차단하지 않고 알림만** 보냅니다. 범주는 Network, Cybersecurity, Internals로 나뉩니다[N6].
- Suricata 같은 IDS 이벤트도 받아들일 수 있습니다[N5].

#### 3.6.5 설정 관리·대시보드
- 방화벽 설정을 커밋하는 개념은 없습니다(해당 없음). 시계열(RRD 등)과 과거 데이터 기능은 에디션마다 다릅니다[N1][N5].

#### 3.6.6 UX 강점·약점
- **강점**: 플로·호스트·애플리케이션을 오가는 **드릴다운 동선**[N2][N8], 하나의 score로 위험도를 요약하는 방식[N8], 방향별 breakdown 바[N2], URL에 남는 필터 상태[N8].
- **약점**: 집행 기능이 없고[N4], 상당수 기능이 Pro/Enterprise 전용입니다[N1].

#### 3.6.7 라이선스
- Community는 무료 오픈소스(GPLv3)지만 **활성 호스트 256개, 플로 128K, 인터페이스 8개, host pool 3개** 등의 제한이 있습니다. Pro, Enterprise M/L/XL은 서버 단위 영구 라이선스와 1년 유지보수 계약 방식입니다[N1].

---

## 4. 비교 매트릭스

### 4.1 기본 정보

| 항목 | FortiGate | Arista NG FW | OPNsense | pfSense | Sophos FW | ntopng | **FAC** |
|------|-----------|--------------|----------|---------|-----------|--------|---------|
| 기반 OS | FortiOS(독자) [F4] | Linux/Debian [A10] | FreeBSD [O6] | FreeBSD [P11] | SFOS(독자) [S3] | Linux 등 [N5] | **Linux (VMware VM)** |
| 패킷 필터 엔진 | 커널 + NP 오프로드 [F4] | netfilter-queue + Java UVM 앱 파이프라인 [A8][A10] | pf [O1] | pf [P1] | 커널 스택 + FastPath [S3] | (집행 없음) [N4] | **nftables `inet fac`** |
| L7/IPS 엔진 | flow 엔진(IPS)/proxy(WAD) [F4] | Suricata, NAVL(유료) [A7][A9] | Suricata + netmap [O4] | Snort/Suricata 패키지 [P4] | 단일 DPI 엔진 [S3] | nDPI [N7] | **Suricata(NFQUEUE)**, nDPI(계획) |
| 소스 공개 | 아니오 | 일부(상류 OSS + 유료 OEM) [A10] | 예 [O6] | CE 예 / Plus 상용 [P12] | 아니오 | Community GPLv3 [N1] | 예(교육용) |
| 배포 형태 | 어플라이언스, VM | SW, 어플라이언스, VM, 클라우드 [A6] | SW/VM | SW/VM/어플라이언스 | 어플라이언스, VM, 클라우드 | SW | **VMware Linux VM** |

### 4.2 정책·NAT 모델

| 항목 | FortiGate | Arista NG FW | OPNsense | pfSense | Sophos FW | **FAC** |
|------|-----------|--------------|----------|---------|-----------|---------|
| 정책 단위 | 인터페이스/zone 쌍 [F1][F8] | 앱별 규칙 + Policy Manager [A3][A4] | 인터페이스, 그룹, floating [O1] | 인터페이스, 그룹, floating [P1] | zone 쌍 [S1] | **zone 쌍 (forward)** |
| 평가 방식 | top-down, implicit deny [F1] | first-match, 기본 통과 [A4] | quick이면 first-match, 아니면 last-match [O1] | 인터페이스는 first-match, floating은 예외 [P1][P2] | top-down first-match, Drop all #0 [S1] | **단일 first-match + 기본 drop** |
| 같은 zone 내부 | intrazone allow/deny [F8] | — | 해당 없음 | 해당 없음 | LAN-LAN 기본 차단 [S5] | 정책으로 명시(같은 zone 쌍) |
| 객체 | 주소, VIP, 서비스, 인터넷 서비스, 스케줄 [F1] | IP/CIDR/범위 직접 입력 [A4] | alias(중첩) [O1] | alias, pfBlockerNG 테이블 [P5] | 호스트/서비스 객체 [S12] | **주소(중첩 그룹), 서비스** |
| 장비 자체 보호 | Local-in policy [F1] | Access Rules [A4] | 자동 규칙 [O1] | 자동 규칙 [P1] | zone별 Device access [S5] | **input 체인, mgmt_zone/포트** |
| SNAT 모델 | 정책 단위 또는 Central SNAT(first-match) [F7] | 라우터 모드 NAT [A4] | Outbound Auto/Hybrid/Manual/Disabled [O15] | 동일 4모드 + Static Port [P6] | Linked/독립 SNAT [S1][S2] | **별도 NAT 표(masq/snat)** |
| DNAT 모델 | VIP 객체 [F1] | Port Forward Rules [A4] | Port forward(연동 규칙) [O15] | Port forward [P1] | DNAT 규칙(post-NAT zone 매칭) [S2] | **dnat 규칙 + forward 정책 필요** |
| 사전 검증 도구 | Policy lookup, debug flow [F2][F9] | — | Inspect(통계) [O1] | Test Port 등 [P8] | Policy tester, Config Studio [S4][S8] | **시뮬레이터 + Lab probe + nft -c** |

### 4.3 가시성·운영

| 항목 | FortiGate | Arista | OPNsense | pfSense | Sophos | ntopng | **FAC** |
|------|-----------|--------|----------|---------|--------|--------|---------|
| 세션 표 | FortiView Sessions [F13] | Sessions 뷰어(NAT 전후, 파이프라인) [A8] | States 진단 [O1] | States(일괄 kill) [P9] | Live connections(규칙·NAT ID) [S13] | Active Flows [N2] | **conntrack + kill** |
| 규칙 히트 | (미확인) | 리포트 [A4] | Inspect 통계 [O1] | (미확인) | 사용 카운트, 상태 배지 [S1] | — | **nft counter** |
| 로그→규칙 링크 | — | — | `rid` 링크 [O11] | — | 로그에서 규칙 편집 [S9] | 알림→플로 [N6] | **`fac:pol:ID` 태그(구현 가능)** |
| 흐름 집계 | FortiView [F13] | Reports [A1] | Insight 5단계 해상도 [O7] | (Plus NetFlow) [P12] | Traffic insight 24h [S11] | 시계열 [N5] | throughput(/proc/net/dev) |
| 패킷 캡처 | debug flow [F9] | — | Packet capture [O11] | Packet Capture GUI [P8] | 로그에서 PCAP 열기 [S9] | pcap 다운로드 [N8] | **tcpdump** |
| 대시보드 | FortiView 위젯 [F13] | Dashboard [A2] | 사용자별 위젯 [O10] | 위젯 [P10] | Control center [S7] | Dashboard [N3] | 대시보드 API(위젯화 예정) |

### 4.4 보안 기능·라이선스

| 기능 | FortiGate | Arista | OPNsense | pfSense | Sophos | **FAC (구독 없음)** |
|------|-----------|--------|----------|---------|--------|----------------------|
| IPS | FortiGuard AV+IPS 라이선스 [F6] | Suricata(무료 앱) [A7][A10] | Suricata, ET Open 무료 / ETPro 유료 [O4] | Snort/Suricata 패키지 [P4] | Network Protection 구독 [S6] | **Suricata + ET Open [X1][X2]** |
| 앱 제어 | ATP 번들 [F6] | NAVL(유료 OEM) / Lite [A9][A10] | (플러그인) | (패키지) | Web Protection 구독 [S6] | **nDPI(LGPLv3) 기반 가시화** [N7] |
| 웹/DNS 필터 | UTP 번들 [F6] | Web Filter(유료 OEM) [A10] | 프록시, 블랙리스트 [O6] | pfBlockerNG [P5] | Web Protection [S6] | **dnsmasq + 공개 차단 목록** |
| AV | AV+IPS 라이선스 [F6] | Bitdefender / ClamAV Lite [A6][A10] | (플러그인) | (패키지) | Web/Email Protection [S6] | 범위 밖(개념 레슨만) |
| IP 평판 | 번들(안티봇넷) [F6] | Threat Prevention 앱 [A5] | abuse.ch 목록 [O4] | pfBlockerNG(Spamhaus 등) [P5] | 위협 피드 [S6] | **Spamhaus DROP, Feodo Tracker [X3][X4]** |

### 4.5 설정 관리(안전한 변경)

| 항목 | FortiGate | Arista | OPNsense | pfSense | Sophos | **FAC** |
|------|-----------|--------|----------|---------|--------|---------|
| 적용 모델 | 즉시 반영, 저장 모드 선택 [F3] | 저장 즉시(미확인) | 규칙 편집 후 Apply [O8] | 편집 후 Apply(미확인) | 저장 즉시(미확인) | **candidate → validate → apply → confirm** |
| 사전 검증 | (미확인) | — | — | — | Config Studio(오프라인) [S8] | **컴파일 + `nft -c` [X6]** |
| 원자적 적용 | (미확인) | — | pf 리로드 [O8] | pf 리로드 | — | **`nft -f` 한 트랜잭션 [X5]** |
| 자동 롤백 | **revert 모드 + 타임아웃** [F3] | (미확인) | ZFS 스냅샷(재부팅 시) [O12] | (미확인) | (미확인) | **confirm 타임아웃 시 스냅샷 복원** |
| 이력·diff | (미확인) | Configuration Backup 앱 [A5] | History + unified diff [O5] | 30개 보관 + Diff + 설명 [P3] | 최신 1개, Config Studio 비교 [S8][S10] | **번호 revision + 감사 로그** (diff UI 예정) |
| 되돌리기 영향 | 복귀 중 잠시 응답 없음 [F3] | — | 서비스 재시작 안 함 [O5] | 재부팅 필요할 수 있음 [P3] | 재시작 [S10] | **재부팅 없이 nft 재적재** |

---

## 5. 패킷 경로·NAT/필터 순서 비교 (시뮬레이터 정합성)

공식 문서가 설명하는 순서를 netfilter 훅과 나란히 놓으면 다음과 같습니다.

| 단계 | Linux netfilter (FAC) | FortiGate [F4] | pfSense [P1] | OPNsense [O1] | Sophos [S2] |
|------|----------------------|----------------|--------------|---------------|-------------|
| 1 | ingress, conntrack 조회 | ingress, DoS, 무결성 | Ethernet 규칙 | — | — |
| 2 | **prerouting: DNAT** | **커널 pre-routing DNAT** | **인바운드 NAT(port forward)** | **NAT가 필터보다 먼저** | **DNAT 조회 먼저** |
| 3 | 라우팅 결정 | 라우팅/SD-WAN | — | — | (post-NAT 목적지의 zone 결정) |
| 4 | **forward: 정책(first-match)** | policy lookup → 세션 생성 | 인터페이스 규칙(first-match) | 규칙(quick) | 방화벽 규칙(post-NAT zone) |
| 5 | (NFQUEUE → Suricata) | UTM/NGFW 검사 | (패키지 IPS) | (netmap IPS) | DPI 엔진 [S3] |
| 6 | **postrouting: SNAT/masquerade** | **egress SNAT** | **outbound NAT(필터보다 먼저)** | outbound NAT | **SNAT(방화벽 규칙 다음)** |
| 7 | egress (tc 셰이핑) | IPsec 암호화 → 셰이핑 | 아웃바운드 floating 규칙 | — | — |

**해석과 FAC 시사점**
1. 조사한 제품 모두 **DNAT 후의 주소로 정책을 매칭**합니다. FAC 시뮬레이터도 DNAT 이후의 `cur` 패킷으로 정책을 평가하므로(`simulator.py`) 업계 모델과 일치합니다. Learning Center에는 "DNAT 규칙만으로는 통신되지 않고, 변환된 목적지(내부 서버)를 허용하는 forward 정책이 있어야 한다"는 레슨을 핵심으로 넣습니다. 이 내용은 Sophos[S2], OPNsense[O1], pfSense[P1] 문서에 공통으로 나옵니다.
2. pfSense는 아웃바운드 방향에서도 NAT를 필터보다 먼저 처리한다고 설명합니다[P1]. 반면 netfilter에서는 SNAT가 postrouting, 즉 forward 필터 **뒤**에 일어납니다. FAC 레슨은 "제품마다 순서 표현이 다르지만, FAC(netfilter)에서는 정책이 SNAT 이전 원래 출발지 주소를 본다"는 점을 분명히 해야 합니다.
3. NAT는 연결의 **첫 패킷**에만 평가되고 이후에는 conntrack 엔트리를 따릅니다[S2]. OPNsense는 규칙을 바꾼 뒤 상태를 리셋하라고 안내합니다[O1]. → FAC는 apply 후에 "영향받는 기존 세션 N개: 끊을까요?"라고 제안하는 UX를 검토합니다(conntrack kill은 이미 구현됨).

---

## 6. 라이선스·구독 의존성과 FAC의 오픈소스 대체

| 상용 기능 / 구독 | 근거 | FAC의 오픈소스 대체 | 비고 |
|------------------|------|---------------------|------|
| FortiGuard AV+IPS, ATP 번들 IPS | [F6] | **Suricata** IPS(NFQUEUE 인라인) [X1] + **ET Open** 규칙(BSD 라이선스, 무료) [X2] | ET Open은 "전체 범위 룰셋이 아니다"라는 경고를 교재에 그대로 반영합니다[O4]. |
| Sophos Network Protection(IPS, 위협 피드) | [S6] | Suricata + ET Open + **Feodo Tracker Suricata 룰셋/IP 목록** [X4] | Feodo 목록은 5분마다 생성되며 15분 이상 간격으로 갱신하라고 권장합니다. 오탐이 많은 "aggressive" 버전은 쓰지 않습니다[X4]. |
| FortiGuard 앱 제어 / Sophos Web Protection 앱 제어 / Arista NAVL | [F6][S6][A9][A10] | **nDPI**(LGPLv3, 450개 이상 프로토콜) [N7]: 1단계는 **가시화**(세션에 L7 라벨), 2단계는 nftables mark 연동을 검토 | 우회 탐지 같은 고급 기능은 목표가 아닙니다. 교육용 범위로 제한합니다. |
| FortiGuard 웹/DNS 필터(UTP) / Sophos Web Protection / Arista Web Filter | [F6][S6][A10] | **dnsmasq 기반 DNS 차단**(FAC `DnsFilter`) + 공개 도메인 목록 | 카테고리 DB는 상용 의존이 크므로 FAC는 "사용자 정의 + 공개 목록"으로 한정합니다. |
| 안티봇넷 / IP 평판 | [F6][S6] | **Spamhaus DROP**(무료, 귀속 표시, 1시간에 1회 이하로 가져오기, JSON 권장) [X3] → nft set | 라이선스 조건(출처 표시 등)을 UI와 문서에 명시합니다. |
| 클라우드 샌드박스 / Zero-day | [F6][S6] | 범위 밖. Learning Center에서 개념만 다룹니다. | — |
| ntopng Pro/Enterprise(과거 리포트 등) | [N1] | FAC 자체 경량 시계열(다단계 다운샘플링, OPNsense Insight 개념 참고 [O7]) | ntopng Community를 함께 설치하는 것은 선택 사항입니다(GPLv3이므로 코드 결합에 주의). |
| 하드웨어 가속(NP7, Xstream NPU) | [F4][S3] | 해당 없음(VM 대상). 오프로드가 가시성을 해친다는 점을 개념 레슨으로 다룹니다[F9]. | — |

> **원칙**: FAC는 오프라인과 무구독 환경에서도 모든 실습이 돌아가야 합니다. 외부 목록(ET Open, DROP, Feodo)은 **선택적 다운로드**로 두고, 기본 실습은 내장 샘플 규칙과 목록으로 진행합니다.

---

## 7. What FAC adopts — FAC가 채택하는 설계 개념

> 아래 내용은 모두 **개념 수준의 차용**입니다. 이름, 레이아웃, 아이콘, 색상, 문구는 FAC가 독자적으로 정합니다(브랜드 컬러 Firewall Orange `#E87532`). "참고 제품" 열은 개념의 출처를 밝히려는 것일 뿐, 해당 UI를 재현한다는 뜻이 아닙니다.

### 7.1 정책 설계와 검증

| # | 차용 개념 | 참고 제품 (근거) | FAC 기능 매핑 | 상태 |
|---|-----------|------------------|---------------|------|
| A1 | **"이 트래픽은 어느 정책에 걸리나?" 사전 판정** | FortiGate Policy lookup [F2], Sophos Policy tester [S4] | **정책 판정기**: 시뮬레이터 결과로 정책 목록에서 해당 행을 하이라이트하고, 평가된 정책마다 "불일치 사유"를 표시 | 시뮬레이터 구현됨(`/api/simulate`, `evaluated[].why`). 목록 하이라이트는 예정 |
| A2 | **단계별 패킷 추적** | FortiGate debug flow [F9], Life of a Packet 문서 [F4] | **흐름 추적 타임라인**: ingress → conntrack → DNAT → routing → forward → SNAT → egress 단계 카드. Lab에서는 실제 커널 판정과 나란히 비교 | 구현됨(단계 데이터). nft trace 연동은 계획 |
| A3 | **시뮬레이터의 한계를 명시** | Sophos Policy tester의 "SD-WAN 경로 미반영" 주의 [S4] | 시뮬레이터 결과에 "가정"(기존 세션 없음, 정책 라우팅 미반영 등)을 고정 표시 | 계획 |
| A4 | **zone = 인터페이스 그룹** | FortiGate zone [F8], Sophos zone [S5], OPNsense 그룹 [O2] | FAC Zone(`role`, `interfaces`). 새 인터페이스를 zone에 넣으면 기존 정책이 자동 적용 | 구현됨 |
| A5 | **같은 zone 내부 트래픽 기본 차단 + 명시적 허용** | FortiGate intrazone deny [F8], Sophos LAN-LAN 기본 차단 [S5] | zone 설정에 "zone 내부 허용" 토글(기본 차단). 시뮬레이터와 Learning Center 레슨에 반영 | 계획 |
| A6 | **zone 쌍 보기 / 순서 보기 전환** | FortiGate Interface Pair View vs By Sequence [F2] | 정책 표를 "zone 쌍 그룹"과 "평가 순서(전역)"로 볼 수 있게 함. **편집과 순서 변경은 전역 순서 보기에서만** 가능하게 해서 first-match 오해를 막음 | 계획 |
| A7 | **섀도·중복 규칙 탐지** | Sophos Config Studio [S8] | 컴파일러 lint: 위쪽 정책이 아래 정책을 완전히 덮으면 경고("정책 #12는 #5에 가려 절대 매칭되지 않음") | 계획(현재는 빈 zone 경고만) |
| A8 | **규칙 상태 배지(미사용/신규/변경) + 사용 카운트** | Sophos [S1], OPNsense Inspect 통계 [O1] | nft counter와 revision 시간으로 "24시간 미사용", "이번 변경에서 추가·수정됨" 배지 표시 | 카운터 구현됨, 배지 계획 |
| A9 | **자동·시스템 규칙 투명화** | OPNsense Inspect(자동 규칙 표시) [O1], Sophos 자동 규칙 상단 배치 경고 [S1] | "생성된 nft 보기"에서 `fac:sys:*` 규칙(established, invalid, mgmt, dns-dhcp, default drop)을 회색으로 함께 표시 | 구현됨(`/api/compile`, `/api/ruleset`). UI 강조는 계획 |
| A10 | **Flag(차단 없이 표시) 동작** | Arista Firewall Flag [A4], ntopng ACL 위반 알림 [N6] | 교육용 "관찰 모드" 정책: accept + log(접두사 구분)로 "막았다면 어떤 트래픽이 막혔을지" 학습 | 계획(log 플래그로 구현 가능) |

### 7.2 NAT

| # | 차용 개념 | 참고 (근거) | FAC 매핑 | 상태 |
|---|-----------|-------------|----------|------|
| B1 | **정책과 분리된 중앙 NAT 표(first-match)** | FortiGate Central SNAT [F7] | FAC NAT 표(masquerade/snat/dnat), 정책과 독립 | 구현됨 |
| B2 | **Outbound NAT 모드(자동/혼합/수동)** | pfSense [P6], OPNsense [O15] | "자동 masquerade": role=wan인 zone의 인터페이스로 나가는 내부 zone 트래픽에 masquerade를 제안·생성하고, 수동 규칙을 우선 적용(혼합) | 계획 |
| B3 | **NAT와 연결된 정책 상호 링크** | Sophos Linked NAT [S1], OPNsense Port forward의 연동 규칙 옵션 [O15] | 병합은 하지 않음. DNAT 규칙 화면에 "이 변환을 허용하는 정책: #7"을 표시하고, 없으면 "정책 만들기" 바로가기 제공 | 경고는 구현됨, 링크는 계획 |
| B4 | **NAT는 첫 패킷에만 적용** 교육 | Sophos [S2] | Learning Center 레슨과 Lab: NAT 규칙을 바꿔도 기존 conntrack은 유지됨을 실습으로 확인 | 계획 |

### 7.3 실시간 가시성

| # | 차용 개념 | 참고 (근거) | FAC 매핑 | 상태 |
|---|-----------|-------------|----------|------|
| C1 | **세션 표: NAT 전후 주소, 적용 규칙 ID** | Arista Sessions [A8], Sophos Live connections(규칙·NAT ID) [S13], pfSense States(괄호 표기) [P9] | conntrack original/reply 튜플로 NAT 전후 표시. 규칙 ID는 nft `ct mark`에 정책 ID를 기록하는 방식으로 확장 검토 | 세션 표·kill 구현됨, 규칙 ID는 계획 |
| C2 | **필터로 일괄 세션 kill** | pfSense Kill States [P9] | 세션 표 필터 결과에 "N개 세션 종료" 버튼(확인 대화상자 포함) | 단건 kill 구현됨 |
| C3 | **그룹핑(출발지/앱/사용자)** | Sophos Live connections [S13], Arista 열 그룹핑 [A8] | 세션 표 그룹핑: 출발지 IP, 목적지 포트, zone 쌍, (nDPI 적용 시) 애플리케이션 | 계획 |
| C4 | **필터 없으면 대량 표 숨김** | pfSense Require State Filter [P9] | 세션이 수천 개를 넘으면 먼저 필터를 요구(브라우저 성능 보호) | 계획(API에 `limit` 있음) |
| C5 | **방향별 breakdown 바, 위험 점수** | ntopng Flows/Hosts [N2][N8] | 세션과 호스트 행에 송수신 비율 바. 교육용 "의심 점수"(IPS 알림, 차단 로그, 비보안 프로토콜 사용으로 산정) | 계획 |
| C6 | **로그 → 규칙 바로가기, 클릭 필터** | OPNsense `rid` [O11], Sophos log viewer [S9] | FAC 로그 접두사 `FAC:P{id}`와 nft comment `fac:pol:{id}`로 로그 행에서 정책 편집 화면으로 이동. 값을 클릭하면 필터에 추가 | 태그 구현됨, UI 계획 |
| C7 | **AND/OR 로그 필터** | OPNsense Live View [O11] | 로그 뷰어 필터 조합기 | 계획 |
| C8 | **다단계 해상도 시계열** | OPNsense Insight(30초/5분/1시간/24시간) [O7] | throughput과 카운터 시계열을 링 버퍼 + 다운샘플링으로 저장(외부 DB 없이) | 계획 |
| C9 | **로그에서 패킷 캡처로 이동** | Sophos Open PCAP [S9], OPNsense가 권하는 패킷 캡처 병행 [O11] | 로그나 세션 행에서 "이 흐름 캡처"를 누르면 tcpdump BPF를 자동으로 채움 | 캡처 구현됨, 연동 계획 |

### 7.4 보안 엔진

| # | 차용 개념 | 참고 (근거) | FAC 매핑 | 상태 |
|---|-----------|-------------|----------|------|
| D1 | **정책 단위 IPS 적용** | Sophos(규칙에 IPS 부착) [S1], FortiGate(정책에 프로파일) [F5] | 정책의 `ips` 플래그로 해당 트래픽만 NFQUEUE에 보냄 | 구현됨 |
| D2 | **IPS 장애 시 동작 선택(fail-open/closed)** | Suricata NFQ `bypass` [X1] | `ips_fail_open`이면 `queue ... bypass` | 구현됨 |
| D3 | **시그니처를 규칙 묶음으로 관리, "권장 동작" 기본** | Arista IPS Recommended [A7], OPNsense IPS Policies [O4] | Suricata 규칙 프로파일: "탐지만"(기본) → "권장 차단" → "엄격"의 3단계. 개별 SID 예외 | 계획 |
| D4 | **알림에서 차단으로 승격** | Arista All Events의 Block 버튼 [A7] | IPS 알림 행에서 "이 SID를 drop으로" 버튼을 누르면 candidate 변경으로 쌓이고, 정상 apply/confirm 흐름을 탐 | 계획 |
| D5 | **IP 목록을 집합 객체로** | pfBlockerNG alias [P5], OPNsense abuse.ch [O4] | 외부 목록을 nft named set으로 만든 "동적 주소 객체". 정책에서 일반 객체처럼 참조 | 계획 |
| D6 | **내부 인터페이스 쪽 검사 권장** | OPNsense IPS 문서(WAN은 NAT 뒤 주소만 보임) [O4] | NFQUEUE를 forward 정책 매칭 이후에 둠(이미 NAT 전후 주소를 모두 볼 수 있는 위치). 레슨에서 위치별 차이 설명 | 구현됨(구조), 레슨 계획 |

### 7.5 설정 관리·안전한 변경

| # | 차용 개념 | 참고 (근거) | FAC 매핑 | 상태 |
|---|-----------|-------------|----------|------|
| E1 | **확인하지 않으면 자동 복귀** | FortiGate revert 모드 + 타임아웃 [F3] | `apply` 후 `confirm_timeout_sec`(기본 60초) 안에 확인하지 않으면 스냅샷 복원 | 구현됨 |
| E2 | **타임아웃 경고 + 연장** | FortiGate의 "1분 연장" 선택 [F3] | 확인 대기 배너에 카운트다운과 "+60초 연장" 버튼 | 계획 |
| E3 | **미저장 변경 배너** | FortiGate manual 모드 배너 [F3] | candidate ≠ running이면 전역 배너("적용 대기 중 변경 N건: 보기 / 검증 / 적용 / 폐기") | 계획(API 있음: `/api/config/discard`) |
| E4 | **변경 이력 + diff + 작성자·설명** | pfSense Config History(30개, 설명) [P3], OPNsense unified diff [O5] | revision마다 user, message, 시각을 저장하고, 구조적 diff(정책·객체 단위 추가/삭제/변경)와 생성된 nft diff를 함께 표시 | revision과 감사 로그 구현됨, diff UI 계획 |
| E5 | **추가/삭제/변경/동일 분류 비교** | Sophos Config Studio [S8] | revision 비교 화면에서 4분류 색상 태그(FAC 팔레트) | 계획 |
| E6 | **원자적 적용** | nftables 단일 트랜잭션 [X5] | `nft -f`로 전체 테이블을 교체 | 구현됨 |
| E7 | **사전 커널 검증** | `nft -c` [X6] | validate 단계 | 구현됨 |
| E8 | **알려진 정상 상태 스냅샷** | OPNsense Snapshots [O12], pfSense Plus ZFS BE [P12] | FAC 범위 밖인 OS 수준 롤백은 **VMware 스냅샷 사용 가이드**로 대체(설치 문서) | 문서화 계획 |
| E9 | **적용 후 기존 세션 처리 안내** | OPNsense의 상태 리셋 안내 [O1], Sophos NAT 첫 패킷 [S2] | confirm 직후 "새 정책과 맞지 않는 기존 세션 N개" 목록과 선택적 종료 | 계획 |

### 7.6 정보구조·UX

| # | 차용 개념 | 참고 (근거) | FAC 매핑 | 상태 |
|---|-----------|-------------|----------|------|
| F1 | **업무 흐름형 최상위 구분** | Sophos의 관찰/보호/구성/시스템 [S12] | FAC 최상위: **현황(대시보드·세션·로그) / 정책(zone·객체·정책·NAT) / 엔진(IPS·QoS·DNS·VPN) / 시스템(인터페이스·라우팅·변경 이력)** + 교육 영역(Easy Center, Learning Center). 명칭과 아이콘은 FAC 고유 | 계획 |
| F2 | **메뉴 즉시 검색** | OPNsense type-ahead 검색 [O14] | 전역 명령 팔레트(Ctrl+K): 메뉴, 정책 ID, 객체 이름 검색 | 계획 |
| F3 | **헤더 상태 표시등** | OPNsense 상태 표시 색상 [O14] | 헤더 상태 칩: 엔진 상태(nft, Suricata, dnsmasq), 확인 대기 카운트다운. Firewall Orange는 "주의 필요"에만 사용 | 계획 |
| F4 | **사용자별 위젯 대시보드(편집 → 저장)** | OPNsense [O10] | 위젯: 처리량, 세션 수, 정책 히트 상위, 차단 상위, IPS 알림, 엔진 상태, 진행 중인 학습. 사용자별 레이아웃 저장 | 계획 |
| F5 | **위젯 클릭 → 필터된 상세** | Sophos Traffic insight [S11] | 위젯 항목을 클릭하면 해당 필터가 걸린 로그나 세션 화면으로 이동 | 계획 |
| F6 | **필터 상태를 URL에 보존** | ntopng Hosts [N8] | 세션·로그·정책 필터를 쿼리스트링으로 유지해 교재 링크를 공유 | 계획 |
| F7 | **모듈형 정신 모델** | Arista 앱 구조 [A5] | "엔진" 페이지에서 엔진별 설치·실행 상태와 켜기/끄기(`/api/engines`). 단, 데이터 평면은 하나의 nft 테이블로 유지 | 엔진 상태 API 구현됨 |
| F8 | **데이터 익명화 토글** | Sophos log viewer [S9] | 강의·스크린샷용 "주소 마스킹" 표시 모드(교육 현장에서 IP 노출 방지) | 계획 |

---

## 8. What FAC avoids — FAC가 피하는 것

| # | 피할 것 | 관찰 근거 | FAC의 대응 |
|---|---------|-----------|-----------|
| X1 | **평가 순서 예외**(quick 없는 floating = last-match) | pfSense/OPNsense [P1][O1] | 전역 단일 first-match만 사용합니다. "어디에 규칙을 넣어야 먼저 평가되나"라는 질문이 생기지 않게 합니다. |
| X2 | **같은 일을 하는 여러 방법**(profile/policy 모드, 정책 NAT/Central NAT, 정책 내 shaper/셰이핑 정책) | FortiGate [F5][F7][F10] | 기능마다 한 가지 경로만 둡니다. NAT는 NAT 표, QoS는 QoS 클래스, IPS는 정책 플래그입니다. |
| X3 | **UI 규칙과 커널 규칙의 불일치** | Arista "Firewall has nothing to do with iptables" [A4] | FAC는 모든 UI 객체를 **사람이 읽을 수 있는 nft 스크립트로 1:1 컴파일**해 보여줍니다(`comment` 태그로 역추적). |
| X4 | **한 규칙에 너무 많은 기능 부착** | Sophos 규칙의 기능 목록 [S1] | 정책은 L3/L4 판정, `log`, `ips`만 담당합니다. 웹, DNS, QoS는 별도 엔진 화면에서 다룹니다. |
| X5 | **구독과 클라우드에 의존하는 핵심 기능** | FortiGuard [F6], Sophos 모듈 [S6], 유료 OEM [A10] | 모든 실습이 오프라인과 무구독으로 동작해야 합니다. 외부 목록은 선택 사항입니다(§6). |
| X6 | **TLS 가로채기(MITM 복호화) 기본 탑재** | FortiGate SSL inspection [F5], Sophos DPI 복호화 [S3] | 법·윤리·인증서 관리 부담이 커서 제공하지 않습니다. Learning Center에서 개념과 위험만 다룹니다. |
| X7 | **하드웨어 오프로드를 전제한 설계** | NP7 [F4], Xstream NPU [S3]. 오프로드되면 디버그 불가 [F9] | VM 대상이므로 모든 패킷이 관찰 가능한 경로에 있어야 합니다(교육 가치 우선). |
| X8 | **재부팅이나 서비스 재시작이 필요한 되돌리기** | pfSense [P3], OPNsense [O5], Sophos [S10] | nft 원자적 재적재로 즉시 복원합니다. 보조 엔진(tc, dnsmasq, Suricata)도 revision 단위로 재생성합니다. |
| X9 | **백업을 1개만 보관** | Sophos [S10] | revision을 N개 보관하고(설정 가능), 내보내기와 가져오기를 지원합니다. |
| X10 | **저장 즉시 운영 반영(검증·확인 단계 없음)** | FortiGate automatic 모드는 즉시 저장 [F3] | 항상 candidate → validate → apply → confirm을 거칩니다. |
| X11 | **netmap처럼 NIC 의존성이 큰 인라인 방식** | OPNsense IPS 제약(netmap NIC, 오프로딩 비활성 필요) [O4] | NFQUEUE를 사용합니다(가상 NIC에서도 동작)[X1]. |
| X12 | **ALTQ처럼 처리량을 크게 떨어뜨리는 셰이퍼** | pfSense [P7] | Linux tc HTB + fq_codel을 씁니다. 교육용으로 egress 셰이핑의 한계(ingress는 IFB 필요)를 설명합니다. |
| X13 | **기능 제한 Community판에 기대는 구조** | ntopng Community 한도(호스트 256개 등) [N1] | 분석 기능은 FAC 자체 기능과 nDPI 라이브러리(LGPLv3)로 구성합니다. ntopng는 선택적 외부 도구로만 안내합니다. |
| X14 | **타사 명칭·외관 복제** | 상표 고지(문서 머리말) | §9 클린룸 원칙. |

---

## 9. 클린룸 원칙: 이름·외관·상표

1. **명칭**: 타사 기능명(예: 특정 벤더의 대시보드, 모니터, 가속 엔진, 정책 관리자 명칭)을 FAC UI, 코드 식별자, 문서 제목에 쓰지 않습니다. FAC 고유 용어를 사용합니다(예: "정책 판정기", "흐름 추적", "변경 확정", "세션 탐색기", "엔진 상태").
2. **외관**: 레이아웃, 아이콘, 색상 체계, 위젯 모양을 따라 하지 않습니다. FAC 디자인 시스템(Firewall Orange `#E87532` 강조, 자체 아이콘 세트)을 씁니다.
3. **문구**: 공식 문서의 문장을 UI나 교재에 옮기지 않습니다. 이 리서치 문서에서 짧게 인용한 것은 출처를 밝힌 연구 목적의 인용입니다.
4. **비교 표기**: 교재에서 타사를 언급해야 하면 "상용 NGFW 일반"처럼 일반화하고, 꼭 필요할 때만 제품명과 출처를 밝힙니다.
5. **데이터**: 상용 시그니처, 카테고리 DB, 앱 시그니처를 수집하거나 재배포하지 않습니다. 오픈 라이선스 데이터(ET Open: BSD[X2], Spamhaus DROP: 출처 표시 조건[X3], abuse.ch: 이용약관[X4])만 쓰고, 각 조건을 UI에 표시합니다.

---

## 10. 교육(Easy Center / Learning Center) 관점의 시사점

리서치에서 얻은 "제품들이 공식 문서에서 특히 강조한 함정"을 실습과 레슨 소재로 정리합니다.

| 학습 주제 | 근거가 된 관찰 | Easy Center 실습(단계형) | Learning Center 레슨 |
|-----------|----------------|--------------------------|----------------------|
| first-match와 정책 순서 | 모든 제품의 top-down 평가 [F1][S1][P2] | 허용적인 정책을 위에 둬서 차단 정책이 무력화되는 상황을 만들고 → 시뮬레이터로 원인 확인 → 순서 교정 | "구체적인 규칙은 위로, 허용적인 규칙은 아래로" |
| 기본 차단(implicit deny) | [F1][S1][O1] | 정책이 없을 때 시뮬레이터 결과가 `fac:sys:fwd-default`임을 확인 | 화이트리스트 사고방식 |
| DNAT만으로는 부족 | [S2][O1][P1] | 포트 포워딩만 추가하고 → Lab probe 실패 → forward 정책 추가 → 성공 | 패킷 경로와 NAT 순서(§5) |
| SNAT/masquerade | [P6][O15] | 내부에서 외부로 나가는 트래픽의 출발지 변환을 Lab 캡처로 확인 | Outbound NAT 모드 개념 |
| zone 설계 | [F8][S5][O2] | zone에 인터페이스를 추가하면 기존 정책이 자동 적용되는지 확인 | zone, 인터페이스, 그룹의 차이 |
| 상태 추적과 기존 세션 | [S2][O1][P9] | 정책을 바꾼 뒤에도 기존 세션이 유지되는 것을 관찰 → 세션 kill | conntrack과 첫 패킷 원칙 |
| 안전한 변경 | [F3][P3][O5] | 관리 포트를 막는 정책을 일부러 적용 → 확인하지 않음 → 자동 롤백 체험 | commit-confirm과 롤백 설계 |
| IPS 단계적 도입 | [A7][O4][X1] | 탐지만 하는 모드로 ET Open 알림을 관찰한 뒤 특정 SID를 drop으로 승격 | IDS와 IPS, fail-open과 fail-closed |
| 평판 목록 | [X3][X4][P5] | DROP 샘플 목록을 동적 객체로 만들고 차단 결과 확인 | 평판 기반 차단의 장단점(오탐, 갱신 주기) |
| 트래픽 가시성 | [N2][N8][O7] | 세션 그룹핑과 breakdown으로 대역폭을 가장 많이 쓰는 호스트 찾기 | 플로, 세션, 패킷의 차이와 DPI 개념 |
| QoS | [O9][P7][F10] | HTB 클래스로 특정 서비스 대역폭을 제한하고 측정 | 셰이핑과 폴리싱, egress의 한계 |

---

## 11. 참고 문헌 (References)

모든 URL의 접근일은 **2026-12-05**입니다.

### Fortinet FortiGate / FortiOS
| ID | 제목 | URL |
|----|------|-----|
| F1 | FortiOS Administration Guide – Firewall policy | https://docs.fortinet.com/document/fortigate/7.6.2/administration-guide/656084/firewall-policy |
| F2 | FortiOS Administration Guide – Policy views and policy lookup | https://docs.fortinet.com/document/fortigate/7.0.4/administration-guide/497952/policy-views-and-policy-lookup |
| F3 | FortiOS Administration Guide – Using configuration save mode | https://docs.fortinet.com/document/fortigate/7.6.6/administration-guide/228450/using-configuration-save-mode |
| F4 | Parallel Path Processing (Life of a Packet) | https://docs.fortinet.com/document/fortigate/7.6.0/parallel-path-processing-life-of-a-packet/364543/parallel-path-processing |
| F5 | Profile-based NGFW vs policy-based NGFW | https://docs.fortinet.com/document/fortigate/7.0.1/administration-guide/978598/profile-based-ngfw-vs-policy-based-ngfw |
| F6 | NGFW/ATP Deployment Guide – Services and licensing | https://docs.fortinet.com/document/fortigate/7.4.4/ngfw-atp-deployment-guide/758568/services-and-licensing |
| F7 | FortiOS Administration Guide – Central SNAT | https://docs.fortinet.com/document/fortigate/7.0.0/administration-guide/421028/central-snat |
| F8 | FortiOS Administration Guide – Zone | https://docs.fortinet.com/document/fortigate/7.6.4/administration-guide/116821/zone |
| F9 | FortiOS Administration Guide – Debugging the packet flow | https://docs.fortinet.com/document/fortigate/7.6.5/administration-guide/54688/debugging-the-packet-flow |
| F10 | FortiOS Administration Guide – Traffic shaping policies | https://docs.fortinet.com/document/fortigate/7.6.4/administration-guide/673634/traffic-shaping-policies |
| F11 | FortiOS 7.6.6 Release Notes – SSL VPN tunnel mode replaced with IPsec VPN | https://docs.fortinet.com/document/fortigate/7.6.6/fortios-release-notes/173430/ssl-vpn-tunnel-mode-replaced-with-ipsec-vpn |
| F12 | FortiOS Administration Guide – Log settings and targets | https://docs.fortinet.com/document/fortigate/7.6.6/administration-guide/250999/log-settings-and-targets |
| F13 | FortiOS Administration Guide – Using the FortiView interface | https://docs.fortinet.com/document/fortigate/7.6.5/administration-guide/96300/using-the-fortiview-interface |

### Arista NG Firewall (Edge Threat Management)
| ID | 제목 | URL |
|----|------|-----|
| A1 | ETM NG Firewall User Guide – NG Firewall Manage Apps | https://www.arista.com/en/ug-etm-ngf/etm-ngf-ng-firewall-manage-apps |
| A2 | ETM NG Firewall User Guide – Getting Started | https://www.arista.com/en/ug-etm-ngf/etm-ngf-getting-started |
| A3 | Edge Threat Management Wiki – Policy Manager | https://wiki.edge.arista.com/index.php/Racks |
| A4 | Edge Threat Management Wiki – Firewall | https://wiki.edge.arista.com/index.php/Firewall |
| A5 | Edge Threat Management Wiki – Applications | https://wiki.edge.arista.com/index.php/Applications |
| A6 | Arista ETM NG Firewall Data Sheet | https://edge.arista.com/wp-content/uploads/website-PDFs/Arista-ETM-NG-Firewall-Data-Sheet.pdf |
| A7 | Edge Threat Management Wiki – Intrusion Prevention | https://wiki.edge.arista.com/index.php/Intrusion_Prevention |
| A8 | Edge Threat Management Wiki – Sessions | https://wiki.edge.arista.com/index.php?title=Sessions |
| A9 | Edge Threat Management Wiki – Application Control | https://wiki.edge.arista.com/index.php/Application_Control |
| A10 | Edge Threat Management Wiki – Upstream Projects | https://wiki.edge.arista.com/index.php/Upstream_Projects |

### OPNsense
| ID | 제목 | URL |
|----|------|-----|
| O1 | OPNsense documentation – Rules | https://docs.opnsense.org/manual/firewall.html |
| O2 | OPNsense documentation – Security Zones | https://docs.opnsense.org/manual/how-tos/security-zones.html |
| O3 | OPNsense documentation – Automation | https://docs.opnsense.org/manual/firewall_automation.html |
| O4 | OPNsense documentation – Intrusion Prevention System | https://docs.opnsense.org/manual/ips.html |
| O5 | OPNsense documentation – Configuration (Backups/History) | https://docs.opnsense.org/manual/backups.html |
| O6 | OPNsense documentation – Introduction | https://docs.opnsense.org/intro.html |
| O7 | OPNsense documentation – Netflow Export & Analyses | https://docs.opnsense.org/manual/netflow.html |
| O8 | OPNsense documentation – Firewall API | https://docs.opnsense.org/development/api/core/firewall.html |
| O9 | OPNsense documentation – Traffic Shaping | https://docs.opnsense.org/manual/shaping.html |
| O10 | OPNsense documentation – Dashboard | https://docs.opnsense.org/manual/dashboard.html |
| O11 | OPNsense documentation – Log Files (firewall) | https://docs.opnsense.org/manual/logging_firewall.html |
| O12 | OPNsense documentation – Snapshots | https://docs.opnsense.org/manual/snapshots.html |
| O13 | OPNsense documentation – WireGuard Road Warrior Setup | https://docs.opnsense.org/manual/how-tos/wireguard-client.html |
| O14 | OPNsense documentation – General User Interface | https://docs.opnsense.org/manual/gui.html |
| O15 | OPNsense documentation – Network Address Translation | https://docs.opnsense.org/manual/nat.html |

### pfSense (Netgate)
| ID | 제목 | URL |
|----|------|-----|
| P1 | Ordering of NAT and Firewall Processing | https://docs.netgate.com/pfsense/en/latest/firewall/firewall-rule-processing-order.html |
| P2 | Firewall Fundamentals | https://docs.netgate.com/pfsense/en/latest/firewall/firewall-rule-basics.html |
| P3 | Restoring from Backups (Config History) | https://docs.netgate.com/pfsense/en/latest/backup/restore.html |
| P4 | IDS / IPS (Snort, Suricata packages) | https://docs.netgate.com/pfsense/en/latest/packages/snort/index.html |
| P5 | pfBlocker-NG Package | https://docs.netgate.com/pfsense/en/latest/packages/pfblocker.html |
| P6 | Outbound NAT | https://docs.netgate.com/pfsense/en/latest/nat/outbound.html |
| P7 | Traffic Shaper | https://docs.netgate.com/pfsense/en/latest/trafficshaper/index.html |
| P8 | Menu Guide – Diagnostics | https://docs.netgate.com/pfsense/en/latest/menuguide/diagnostics.html |
| P9 | Viewing Firewall States in the GUI | https://docs.netgate.com/pfsense/en/latest/monitoring/status/firewall-states-gui.html |
| P10 | Available Widgets | https://docs.netgate.com/pfsense/en/latest/monitoring/dashboard-widgets.html |
| P11 | Introduction (What is pfSense software) | https://docs.netgate.com/pfsense/en/latest/general/index.html |
| P12 | What is pfSense Plus Software? | https://docs.netgate.com/pfsense/en/latest/general/plus.html |

### Sophos Firewall
| ID | 제목 | URL |
|----|------|-----|
| S1 | Firewall rules (v22.0) | https://docs.sophos.com/nsg/sophos-firewall/22.0/Help/en-us/webhelp/onlinehelp/AdministratorHelp/RulesAndPolicies/FirewallRules/index.html |
| S2 | How NAT configurations are processed (v20.0) | https://docs.sophos.com/nsg/sophos-firewall/20.0/Help/en-us/webhelp/onlinehelp/AdministratorHelp/RulesAndPolicies/NATRules/NATTrafficProcessing/index.html |
| S3 | Architecture (Xstream / FastPath, v19.0) | https://docs.sophos.com/nsg/sophos-firewall/19.0/Help/en-us/webhelp/onlinehelp/AdministratorHelp/GettingStarted/Architecture/index.html |
| S4 | Policy tester (v20.0) | https://docs.sophos.com/nsg/sophos-firewall/20.0/Help/en-us/webhelp/onlinehelp/AdministratorHelp/Diagnostics/Tools/PolicyTest/index.html |
| S5 | Zones (v20.0) | https://docs.sophos.com/nsg/sophos-firewall/20.0/Help/en-us/webhelp/onlinehelp/AdministratorHelp/Network/Zones/index.html |
| S6 | Licensing info (v22.0) | https://docs.sophos.com/nsg/sophos-firewall/22.0/Help/en-us/webhelp/onlinehelp/AdministratorHelp/Administration/Licensing/AdministrationLicensing/index.html |
| S7 | Control center (v21.0) | https://docs.sophos.com/nsg/sophos-firewall/21.0/Help/en-us/webhelp/onlinehelp/AdministratorHelp/ControlCenter/index.html |
| S8 | Config Studio (v22.0) | https://docs.sophos.com/nsg/sophos-firewall/22.0/help/en-us/webhelp/onlinehelp/AdministratorHelp/ConfigurationViewer/index.html |
| S9 | Log viewer (v20.0) | https://docs.sophos.com/nsg/sophos-firewall/20.0/Help/en-us/webhelp/onlinehelp/AdministratorHelp/Logs/LogViewer/index.html |
| S10 | Create and restore a backup (v22.0) | https://docs.sophos.com/nsg/sophos-firewall/22.0/Help/en-us/webhelp/onlinehelp/AdministratorHelp/BackupAndFirmware/BackupAndRestore/BackupAndRestoreCreateRestore/index.html |
| S11 | Traffic insight (v20.0) | https://docs.sophos.com/nsg/sophos-firewall/20.0/Help/en-us/webhelp/onlinehelp/AdministratorHelp/ControlCenter/ControlCenterTrafficInsight/index.html |
| S12 | Administrator help – Introduction (v23.0) | https://docs.sophos.com/nsg/Sophos-firewall/23.0/help/en-us/webhelp/onlinehelp/AdministratorHelp/index.html |
| S13 | Live connections (v22.0) | https://docs.sophos.com/nsg/sophos-firewall/22.0/Help/en-us/webhelp/onlinehelp/AdministratorHelp/CurrentActivities/LiveConnectionsIPv4IPv6/index.html |

### ntop (ntopng / nDPI)
| ID | 제목 | URL |
|----|------|-----|
| N1 | ntopng – Available Versions & Licensing | https://www.ntop.org/guides/ntopng/versions_and_licensing.html |
| N2 | ntopng – Flows | https://www.ntop.org/guides/ntopng/user_interface/network_interface/flows/flows.html |
| N3 | ntopng – User Interface Guide | https://www.ntop.org/guides/ntopng/user_interface/index.html |
| N4 | ntopng – Bridging and Traffic Policing | https://www.ntop.org/guides/ntopng/advanced_features/bridging_and_policing.html |
| N5 | ntopng product page | https://www.ntop.org/products/traffic-analysis/ntopng/ |
| N6 | ntopng – Flow Behavioural Checks | https://www.ntop.org/guides/ntopng/user_interface/shared/alerts/others/flow_checks.html |
| N7 | nDPI product page | https://www.ntop.org/products/deep-packet-inspection/ndpi/ |
| N8 | ntopng – Hosts | https://www.ntop.org/guides/ntopng/user_interface/network_interface/hosts/hosts.html |

### 오픈소스 대체 구성요소 (상류 공식 문서)
| ID | 제목 | URL |
|----|------|-----|
| X1 | Suricata – Setting up IPS/inline for Linux | https://docs.suricata.io/en/latest/ips/setting-up-ipsinline-for-linux.html |
| X2 | Emerging Threats – Frequently Asked Questions (ET Open/ET Pro) | https://community.emergingthreats.net/t/frequently-asked-questions/56 |
| X3 | The Spamhaus Project – DROP | https://www.spamhaus.org/drop/ |
| X4 | abuse.ch Feodo Tracker – Blocklist | https://feodotracker.abuse.ch/blocklist/ |
| X5 | nftables wiki – Atomic rule replacement | https://wiki.nftables.org/wiki-nftables/index.php/Atomic_rule_replacement |
| X6 | nft(8) manual page | https://netfilter.org/projects/nftables/manpage.html |

[F1]: https://docs.fortinet.com/document/fortigate/7.6.2/administration-guide/656084/firewall-policy
[F2]: https://docs.fortinet.com/document/fortigate/7.0.4/administration-guide/497952/policy-views-and-policy-lookup
[F3]: https://docs.fortinet.com/document/fortigate/7.6.6/administration-guide/228450/using-configuration-save-mode
[F4]: https://docs.fortinet.com/document/fortigate/7.6.0/parallel-path-processing-life-of-a-packet/364543/parallel-path-processing
[F5]: https://docs.fortinet.com/document/fortigate/7.0.1/administration-guide/978598/profile-based-ngfw-vs-policy-based-ngfw
[F6]: https://docs.fortinet.com/document/fortigate/7.4.4/ngfw-atp-deployment-guide/758568/services-and-licensing
[F7]: https://docs.fortinet.com/document/fortigate/7.0.0/administration-guide/421028/central-snat
[F8]: https://docs.fortinet.com/document/fortigate/7.6.4/administration-guide/116821/zone
[F9]: https://docs.fortinet.com/document/fortigate/7.6.5/administration-guide/54688/debugging-the-packet-flow
[F10]: https://docs.fortinet.com/document/fortigate/7.6.4/administration-guide/673634/traffic-shaping-policies
[F11]: https://docs.fortinet.com/document/fortigate/7.6.6/fortios-release-notes/173430/ssl-vpn-tunnel-mode-replaced-with-ipsec-vpn
[F12]: https://docs.fortinet.com/document/fortigate/7.6.6/administration-guide/250999/log-settings-and-targets
[F13]: https://docs.fortinet.com/document/fortigate/7.6.5/administration-guide/96300/using-the-fortiview-interface
[A1]: https://www.arista.com/en/ug-etm-ngf/etm-ngf-ng-firewall-manage-apps
[A2]: https://www.arista.com/en/ug-etm-ngf/etm-ngf-getting-started
[A3]: https://wiki.edge.arista.com/index.php/Racks
[A4]: https://wiki.edge.arista.com/index.php/Firewall
[A5]: https://wiki.edge.arista.com/index.php/Applications
[A6]: https://edge.arista.com/wp-content/uploads/website-PDFs/Arista-ETM-NG-Firewall-Data-Sheet.pdf
[A7]: https://wiki.edge.arista.com/index.php/Intrusion_Prevention
[A8]: https://wiki.edge.arista.com/index.php?title=Sessions
[A9]: https://wiki.edge.arista.com/index.php/Application_Control
[A10]: https://wiki.edge.arista.com/index.php/Upstream_Projects
[O1]: https://docs.opnsense.org/manual/firewall.html
[O2]: https://docs.opnsense.org/manual/how-tos/security-zones.html
[O3]: https://docs.opnsense.org/manual/firewall_automation.html
[O4]: https://docs.opnsense.org/manual/ips.html
[O5]: https://docs.opnsense.org/manual/backups.html
[O6]: https://docs.opnsense.org/intro.html
[O7]: https://docs.opnsense.org/manual/netflow.html
[O8]: https://docs.opnsense.org/development/api/core/firewall.html
[O9]: https://docs.opnsense.org/manual/shaping.html
[O10]: https://docs.opnsense.org/manual/dashboard.html
[O11]: https://docs.opnsense.org/manual/logging_firewall.html
[O12]: https://docs.opnsense.org/manual/snapshots.html
[O13]: https://docs.opnsense.org/manual/how-tos/wireguard-client.html
[O14]: https://docs.opnsense.org/manual/gui.html
[O15]: https://docs.opnsense.org/manual/nat.html
[P1]: https://docs.netgate.com/pfsense/en/latest/firewall/firewall-rule-processing-order.html
[P2]: https://docs.netgate.com/pfsense/en/latest/firewall/firewall-rule-basics.html
[P3]: https://docs.netgate.com/pfsense/en/latest/backup/restore.html
[P4]: https://docs.netgate.com/pfsense/en/latest/packages/snort/index.html
[P5]: https://docs.netgate.com/pfsense/en/latest/packages/pfblocker.html
[P6]: https://docs.netgate.com/pfsense/en/latest/nat/outbound.html
[P7]: https://docs.netgate.com/pfsense/en/latest/trafficshaper/index.html
[P8]: https://docs.netgate.com/pfsense/en/latest/menuguide/diagnostics.html
[P9]: https://docs.netgate.com/pfsense/en/latest/monitoring/status/firewall-states-gui.html
[P10]: https://docs.netgate.com/pfsense/en/latest/monitoring/dashboard-widgets.html
[P11]: https://docs.netgate.com/pfsense/en/latest/general/index.html
[P12]: https://docs.netgate.com/pfsense/en/latest/general/plus.html
[S1]: https://docs.sophos.com/nsg/sophos-firewall/22.0/Help/en-us/webhelp/onlinehelp/AdministratorHelp/RulesAndPolicies/FirewallRules/index.html
[S2]: https://docs.sophos.com/nsg/sophos-firewall/20.0/Help/en-us/webhelp/onlinehelp/AdministratorHelp/RulesAndPolicies/NATRules/NATTrafficProcessing/index.html
[S3]: https://docs.sophos.com/nsg/sophos-firewall/19.0/Help/en-us/webhelp/onlinehelp/AdministratorHelp/GettingStarted/Architecture/index.html
[S4]: https://docs.sophos.com/nsg/sophos-firewall/20.0/Help/en-us/webhelp/onlinehelp/AdministratorHelp/Diagnostics/Tools/PolicyTest/index.html
[S5]: https://docs.sophos.com/nsg/sophos-firewall/20.0/Help/en-us/webhelp/onlinehelp/AdministratorHelp/Network/Zones/index.html
[S6]: https://docs.sophos.com/nsg/sophos-firewall/22.0/Help/en-us/webhelp/onlinehelp/AdministratorHelp/Administration/Licensing/AdministrationLicensing/index.html
[S7]: https://docs.sophos.com/nsg/sophos-firewall/21.0/Help/en-us/webhelp/onlinehelp/AdministratorHelp/ControlCenter/index.html
[S8]: https://docs.sophos.com/nsg/sophos-firewall/22.0/help/en-us/webhelp/onlinehelp/AdministratorHelp/ConfigurationViewer/index.html
[S9]: https://docs.sophos.com/nsg/sophos-firewall/20.0/Help/en-us/webhelp/onlinehelp/AdministratorHelp/Logs/LogViewer/index.html
[S10]: https://docs.sophos.com/nsg/sophos-firewall/22.0/Help/en-us/webhelp/onlinehelp/AdministratorHelp/BackupAndFirmware/BackupAndRestore/BackupAndRestoreCreateRestore/index.html
[S11]: https://docs.sophos.com/nsg/sophos-firewall/20.0/Help/en-us/webhelp/onlinehelp/AdministratorHelp/ControlCenter/ControlCenterTrafficInsight/index.html
[S12]: https://docs.sophos.com/nsg/Sophos-firewall/23.0/help/en-us/webhelp/onlinehelp/AdministratorHelp/index.html
[S13]: https://docs.sophos.com/nsg/sophos-firewall/22.0/Help/en-us/webhelp/onlinehelp/AdministratorHelp/CurrentActivities/LiveConnectionsIPv4IPv6/index.html
[N1]: https://www.ntop.org/guides/ntopng/versions_and_licensing.html
[N2]: https://www.ntop.org/guides/ntopng/user_interface/network_interface/flows/flows.html
[N3]: https://www.ntop.org/guides/ntopng/user_interface/index.html
[N4]: https://www.ntop.org/guides/ntopng/advanced_features/bridging_and_policing.html
[N5]: https://www.ntop.org/products/traffic-analysis/ntopng/
[N6]: https://www.ntop.org/guides/ntopng/user_interface/shared/alerts/others/flow_checks.html
[N7]: https://www.ntop.org/products/deep-packet-inspection/ndpi/
[N8]: https://www.ntop.org/guides/ntopng/user_interface/network_interface/hosts/hosts.html
[X1]: https://docs.suricata.io/en/latest/ips/setting-up-ipsinline-for-linux.html
[X2]: https://community.emergingthreats.net/t/frequently-asked-questions/56
[X3]: https://www.spamhaus.org/drop/
[X4]: https://feodotracker.abuse.ch/blocklist/
[X5]: https://wiki.nftables.org/wiki-nftables/index.php/Atomic_rule_replacement
[X6]: https://netfilter.org/projects/nftables/manpage.html
