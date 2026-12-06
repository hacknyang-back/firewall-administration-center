# HackNyang FAC — Linux 네트워크/보안 엔진 조사 보고서

- 문서 목적: FAC(Firewall Administration Center)가 사용할 오픈소스 엔진을 공식 문서 기준으로 조사하고, 이미 구현된 FAC 백엔드(`backend/fac/`)가 문서와 맞는지 검증한다.
- 대상 플랫폼: VMware 위 Linux VM. 권장 OS는 **Ubuntu 24.04 LTS**, 대안은 Debian 12. 유료 구독이나 유료 API는 쓰지 않는다.
- 작성일 및 문헌 접근일: 2026-12-05

---

## 0. 결론 요약

| 구분 | 엔진 | 역할 |
|---|---|---|
| **Core (1단계, 이미 일부 구현)** | nftables, nf_conntrack + conntrack-tools, iproute2, tc(HTB + fq_codel, 선택적으로 cake), dnsmasq, WireGuard, tcpdump | 방화벽/NAT, 세션, 인터페이스/라우팅, QoS, DNS 필터와 DHCP, VPN, 패킷 캡처 |
| **Optional (2단계)** | Suricata(NFQUEUE inline IPS + EVE JSON), TShark(pcap 분석/교육), Unbound(RPZ 기반 DNS 필터, dnsmasq 대체 옵션), ulogd2(NFLOG → JSON 로그) | 침입 탐지/차단, 프로토콜 해부, 고급 DNS 필터, 구조화된 방화벽 로그 |
| **Later (3단계)** | Zeek(NSM 로그), ntopng Community 또는 nDPI(앱 식별/트래픽 가시성), CrowdSec(커뮤니티 차단목록), keepalived + conntrackd(HA), flowtable/XDP(성능) | 심화 가시성, 평판 기반 차단, 이중화, 가속 |

**가장 중요한 수정 사항(치명)**: 지금 컴파일러는 IPS 정책의 판정으로 `queue num N bypass`를 붙인다. 그런데 이 규칙은 forward 체인에서 `ct state established,related accept` **뒤에** 놓인다. 그래서 Suricata는 각 연결의 **첫 패킷(SYN)만** 받고, 이후 패킷은 검사하지 않고 모두 통과한다. ct mark와 별도 IPS 체인(priority filter+10)으로 바꿔야 한다. 자세한 내용은 §8의 F-01을 본다.

---

## 1. 조사 범위와 방법

1. 다음 공식 문서를 기준으로 했다: wiki.nftables.org, netfilter.org, docs.kernel.org, man7.org, manpages.ubuntu.com(noble), docs.suricata.io, docs.zeek.org, ntop.org, thekelleys.org.uk, unbound.docs.nlnetlabs.nl, wireguard.com, lartc.org, wireshark.org. 전체 URL은 §10에 있다.
2. 패키지 이름과 버전은 Ubuntu 24.04 컨테이너에서 `apt-cache policy`로 직접 확인했다. 라이선스는 `apt-get download`로 받은 각 패키지의 `/usr/share/doc/*/copyright`(DEP-5)에서 확인했다.
3. 실측 검증 환경: Ubuntu 24.04 컨테이너(root, 커널 6.18), `nft 1.0.9`, `conntrack 1.4.8`, `iproute2 6.1.0`, `tcpdump 4.99.4`. 별도 netns(`ip netns add t1`)에서 FAC가 생성한 룰셋을 `nft -c -f`와 `nft -f`로 검증했다.
   - 이 컨테이너 커널에는 `nft_queue`, `sch_fq_codel`, `sch_cake`, `cls_flower` 모듈이 없다. 그래서 해당 기능은 **문법 파서 수준**과 **공식 man 페이지**로만 확인했다. 표준 Ubuntu 24.04 generic 커널(6.8)은 이 모듈들을 제공한다. 다만 FAC는 모듈이 없을 때의 실패도 처리해야 한다(F-02).
4. Debian 12 버전은 참고용이다. bookworm 기준이며 이번 환경에서는 직접 확인하지 않았다. packages.debian.org에서 다시 확인해야 한다.

---

## 2. 엔진별 조사

각 엔진은 같은 순서로 정리한다: 목적 → 핵심 기능 → FAC 연동 방식 → 라이선스 → 패키지와 의존성 → 자원 비용 → 성숙도 → 함정.

### 2.1 nftables (방화벽 / NAT 코어)

- **목적**: 커널 netfilter의 패킷 분류 프레임워크로, iptables/ip6tables/arptables/ebtables를 대체한다. 사용자 공간 도구는 `nft`다.
- **핵심 기능**
  - `inet` 패밀리에서 IPv4와 IPv6를 한 테이블로 처리한다. inet 패밀리의 NAT는 **Linux 5.2부터** 지원된다(nftables wiki "Performing NAT").
  - 익명/명명 set과 map, verdict map, 동적 set(`add @set`), interval set, concatenation을 지원한다.
  - 한 파일(`nft -f`)이 하나의 netlink 트랜잭션으로 적용된다(원자적 교체).
  - `-c/--check`는 "Check commands validity without actually applying the changes"이다. 커널에 dry-run을 요청하므로 모듈 유무까지 검증된다.
  - `-j/--json`은 libnftables-json(5) 스키마로 출력한다.
  - `counter`, `log`(`prefix`, `level`, `group`, `snaplen`, `queue-threshold`), `limit`, `queue`(NFQUEUE), `ct mark`/`meta mark`, `meta priority`(tc 클래스 지정), `flowtable`(fastpath)을 쓸 수 있다.
  - 훅 우선순위(wiki "Netfilter hooks"): raw -300, mangle -150, dstnat -100, filter 0, security 50, srcnat 100. conntrack은 -200(prerouting/output)에서 동작한다.
  - 같은 훅의 여러 base chain 사이의 판정 규칙: "an accept verdict … isn't necessarily final". 반면 drop은 "take immediate effect, with no further rules or chains being evaluated"이다(wiki "Configuring chains").
- **FAC 연동**
  - 컴파일러가 `table inet fac` 스크립트를 생성하고, `nft -c -f`로 검증한 뒤 `nft -f`로 원자 적용한다.
  - 카운터는 `nft -j list table inet fac`로 읽는다. 각 규칙의 `comment "fac:<kind>:<id>"`를 정책 ID에 매핑한다.
  - 이벤트 감시에는 `nft monitor`(JSON: `nft -j monitor`)를 쓸 수 있다(이후 단계).
- **라이선스**: Debian copyright 기준 주 라이선스는 `GPL-2`이고 일부 파일은 `GPL-2+`이다. SPDX로는 GPL-2.0-only이며 일부 파일은 GPL-2.0-or-later다. FAC는 CLI를 별도 프로세스로 호출하므로 FAC 코드에 GPL 전파 영향은 없다.
- **패키지**: Ubuntu 24.04 `nftables 1.0.9-1ubuntu0.2`(main)는 `libnftables1`과 `libnftnl11`에 의존한다. Debian 12는 nftables 1.0.6(참고).
- **자원**: 규칙 수천 개도 set/map을 쓰면 O(1)에 가깝다. 메모리는 수 MB 수준이다.
- **성숙도**: 매우 높다. RHEL, Debian, Ubuntu의 기본 백엔드다.
- **함정**
  - 다른 테이블(ufw/iptables-nft, Docker, libvirt, firewalld)의 drop은 FAC의 accept보다 우선하는 효과가 있다(F-28).
  - `destroy table`은 "does not fail if it does not exist"이지만 nft 1.0.8 이상과 커널 6.3 이상이 필요하다. Debian 12(커널 6.1)에서는 안 된다.
  - 테이블을 삭제했다가 재생성하면 **카운터가 0으로 리셋된다**.
  - `log` 문은 rate limit 없이 쓰면 로그 폭주를 일으킨다.

### 2.2 conntrack (nf_conntrack + conntrack-tools)

- **목적**: 커널 연결 추적이다. stateful 필터(`ct state`), NAT, helper의 기반이 된다. conntrack-tools(`conntrack`, `conntrackd`)는 사용자 공간 조회/조작/동기화 도구다.
- **핵심 기능**
  - `conntrack -L` 목록, `-D` 삭제, `-E` 실시간 이벤트, `-C` 개수, `-S` 커널 통계.
  - 출력 형식은 `-o extended|xml|timestamp|id|ktimestamp|labels|userspace`이다. man(noble)에 따르면 extended는 "displays the layer 3 information"이다.
  - **`-f/--family`: "If this option is not passed, the default layer 3 protocol will be IPv4."** 즉 아무 옵션 없이 `-L`을 쓰면 IPv6 세션이 빠진다(F-13).
  - sysctl(docs.kernel.org "Netfilter Conntrack Sysfs variables")
    - `nf_conntrack_acct`: "Enable connection tracking flow accounting. 64-bit byte and packet counters per flow are added." **기본값은 0**이다. 켜지 않으면 `packets=`/`bytes=` 필드가 출력에 아예 없다. 이번 실측에서도 acct=0일 때 필드가 없었고, acct=1로 바꾼 뒤 생긴 새 연결부터 `packets=1 bytes=84`가 나타났다.
    - `nf_conntrack_max`의 기본값은 `nf_conntrack_buckets`와 같다. 버킷 수는 1024~262144 범위다.
    - `nf_conntrack_events`는 0/1/2(auto)이고, `nf_conntrack_timestamp`, `nf_conntrack_tcp_loose`(기본 활성)가 있다.
    - 이 sysctl들은 **netns마다 따로** 존재한다. 이번 실측에서 새 netns의 acct는 0이었다.
- **FAC 연동**: `conntrack -L -o extended` 텍스트를 파싱한다(`engine/system.py`). 세션 삭제는 `conntrack -D -p .. -s .. -d .. --sport --dport`이다. `conntrack -o xml`이나 ctnetlink(pyroute2 등)를 쓰면 더 견고하다. 대시보드 숫자에는 `/proc/sys/net/netfilter/nf_conntrack_count`와 `max`를 쓴다.
- **라이선스**: conntrack-tools는 `GPL-2+`(GPL-2.0-or-later)이고 커널 nf_conntrack은 GPL-2.0-only다.
- **패키지**: `conntrack 1:1.4.8-1ubuntu1`(universe), HA용 `conntrackd 1:1.4.8-1ubuntu1`.
- **자원**: 엔트리당 수백 바이트다. 테이블 전체를 `-L`로 덤프하면 수십만 건에서 무거우므로 필터(`-s`, `-p`)나 `-C`를 함께 쓴다.
- **함정**: IPv4 기본 동작, acct 기본 비활성, netns별 sysctl, `nf_conntrack` 모듈 로드 전에는 sysctl 키가 없어서 `sysctl.d`가 부팅 때 실패할 수 있다는 점(`/etc/modules-load.d/`에 `nf_conntrack` 추가).

### 2.3 iproute2 (`ip`, `ss`, `bridge`, `tc`)

- **목적**: 링크, 주소, 라우팅, 정책 라우팅(rule), netns, VLAN/bridge/veth/wireguard/ifb 링크를 관리한다.
- **핵심 기능**: `ip -j`(JSON)와 `-d`(상세), `ip route replace ... proto <id>`, `ip rule`, `ip netns exec`, `ip monitor`(이벤트), `ss -tanpi`(소켓).
- **FAC 연동**
  - `ip -j -d addr show`, `ip -j route show table all`, `ip -j route get <dst>`를 쓴다.
  - FAC 소유 경로는 `proto 250`으로 태깅하고 `ip route flush proto 250`으로 교체한다.
  - Lab은 netns + veth로 구성한다.
- **라이선스**: Debian copyright 기준 `GPL-2`(GPL-2.0)이다.
- **패키지**: `iproute2 6.1.0-1ubuntu6.4`(main). Debian 12는 6.1(참고).
- **함정**
  - netplan/systemd-networkd가 같은 인터페이스를 관리하면 재적용 때 FAC 설정을 덮어쓴다. FAC 관리 대상 인터페이스는 netplan에서 제외하거나 netplan YAML을 생성하는 방식을 검토해야 한다.
  - `ip` 명령은 비영속적이므로 부팅 시 재적용 서비스가 필요하다.

### 2.4 Linux Traffic Control — tc (HTB, fq_codel, cake, ingress/IFB)

- **목적**: egress 큐잉, 셰이핑, 스케줄링과 ingress 폴리싱/리다이렉트를 담당한다.
- **핵심 기능**
  - **HTB** (tc-htb(8)): 계층형 토큰 버킷이다. `rate`/`ceil`/`prio`가 있고, `default minor-id`는 "Unclassified traffic gets sent to the class with this minor-id"이다. `r2q`는 "Divisor used to calculate quantum values for classes"(기본 10)이고, `quantum`을 명시하면 r2q는 무시된다. 실측에서 100mbit 클래스는 `quantum of class ... is big. Consider r2q change.` 경고를 냈다.
  - **handle/classid의 minor 번호는 16진수로 해석된다.** 실측에서 `default 99`가 `tc -j qdisc`에 `"default":"0x99"`로 표시됐다. FAC는 classid도 같은 문자열(`1:99`)로 쓰므로 일관성은 유지된다.
  - **fq_codel**: 플로우 공정 큐와 CoDel AQM의 조합이다. Ubuntu 기본 qdisc다.
  - **cake** (tc-cake(8)): 셰이퍼, AQM, 공정 큐를 한 qdisc에 통합했다. `bandwidth RATE` 하나로 대부분 충분하다. `nat`은 "Performs a NAT lookup before flow isolation"이다. `ingress`는 다운링크용이다. `diffserv3`(기본)/`diffserv4`, `triple-isolate`(기본)/`dual-srchost`/`dual-dsthost`를 지원한다.
  - **flower** (tc-flower(8), noble): `dst_port { MASKED_NUMBER | MIN_VALUE-MAX_VALUE }`, 즉 **포트 범위를 지원한다**. 포트 매칭은 "Only available for ip_proto values udp, tcp and sctp which have to be specified in beforehand"이다.
  - **ingress/IFB**: `tc qdisc add dev X handle ffff: ingress`와 `mirred egress redirect dev ifb0`로 다운로드를 셰이핑한다. 실측에서 `ip link add ifb0 type ifb`와 ingress qdisc 생성이 성공했다.
- **FAC 연동**
  - `services.tc_commands()`가 HTB 루트, 클래스별 fq_codel, flower dst_port 필터를 생성한다.
  - 통계는 `tc -s -j qdisc show`로 읽는다. 실측 결과 **`tc -j class show`는 HTB 클래스를 JSON으로 출력하지 않고 텍스트로 출력했다(iproute2 6.1)**(F-22).
  - 대안으로 nft에서 `meta priority set 1:10`으로 분류할 수 있다. HTB는 skb->priority가 자신의 classid와 같으면 그 클래스로 넣는다. 이 방식이면 set, ct, 존 정보로 분류할 수 있다. 문법은 실측으로 확인했다.
- **라이선스**: iproute2와 같다(GPL-2.0). qdisc는 커널 모듈(GPL-2.0)이다.
- **함정**
  - egress만 셰이핑하므로 WAN egress는 업로드만 제어한다.
  - 대역폭은 실제 링크의 85~95%로 잡아야 bufferbloat를 통제할 수 있다.
  - root qdisc가 없을 때 `tc qdisc del ... root`는 `Error: Cannot delete qdisc with handle of zero.`, rc=2를 반환한다(실측, F-16).
  - `protocol ip` 필터는 IPv6를 분류하지 않는다(F-18).

### 2.5 Suricata (IDS/IPS)

- **목적**: 멀티스레드 시그니처 기반 IDS/IPS 겸 NSM이다. OISF가 개발한다.
- **핵심 기능**
  - 시그니처 엔진(Hyperscan)과 프로토콜 파서(HTTP, TLS, DNS, SMB, SSH, QUIC 등)를 갖췄고, 파일 추출과 Lua를 지원한다.
  - EVE JSON 출력의 `event_type`에는 alert, flow, http, dns, tls, anomaly, stats, drop 등이 있다.
  - **NFQUEUE inline 모드**(`-q <n>`, 여러 번 지정 가능).
- **IPS 설정 (docs "Setting up IPS/inline for Linux")**
  - 권장 구조는 방화벽 규칙 **뒤에** 평가되는 별도 체인이다: `add chain filter IPS { type filter hook forward priority 10;}` 다음에 `add rule filter IPS queue`.
  - `bypass`: "the queue rule behaves like ACCEPT if there is no program listening". 단점은 "the blocking feature will not be present"이다(Suricata가 꺼져 있으면 차단도 없음).
  - `fanout`과 범위 지정: `queue num 3-5 options fanout,bypass` + `suricata -q 3 -q 4 -q 5`. nftables wiki 문법은 `queue num 0-3 fanout,bypass`이고, nft 1.0.9는 새 문법 `queue flags bypass,fanout to 0-3`도 파싱한다(실측).
  - `nfq:` 설정
    - `mode: accept`이면 판정이 NF_ACCEPT라서 같은 base chain의 나머지 규칙은 보지 않는다. 같은 훅의 더 낮은 우선순위 base chain과 이후 훅은 계속 통과한다.
    - `repeat`는 mark를 붙여 재주입하므로 `repeat-mark`/`repeat-mask`가 필요하다. `route`는 다른 큐로 보내며 `route-queue`를 쓴다.
    - `bypass-mark`, `batchcount`, `fail-open`이 있다(패키지 yaml 확인).
    - `fail-open: yes`는 **커널 큐가 가득 찼을 때** 패킷을 통과시키는 설정이다(NFQA_CFG_F_FAIL_OPEN). nft의 `bypass`(리스너가 없을 때 통과)와는 다른 메커니즘이므로 둘 다 설정해야 진짜 fail-open이 된다.
  - **Exception policy (Suricata 7+)**
    - `exception-policy: auto`는 "In IPS mode, the default is drop-flow"이다. memcap 초과, 파서 오류 등에서 **fail-close**한다.
    - `stream.midstream: false`(기본)일 때 midstream 정책 auto는 drop-flow로 해석된다. 즉 **Suricata를 재시작하면 기존에 수립된 연결은 midstream 플로우로 보여 차단된다.**
- **FAC 연동**
  - 정책별 `ips: true` 플래그를 NFQUEUE로 보낸다.
  - `/var/log/suricata/eve.json`을 tail하여 alert를 파싱한다(`engine/ids.py`).
  - 규칙 관리는 `suricata-update`(ET Open 기본 소스)로 한다.
  - 런타임 제어는 `suricatasc -c reload-rules` 등 unix socket으로 한다.
- **라이선스**
  - Suricata 소스는 "version 2 of the GNU GPL"이고, Debian copyright `Files: *`는 `GPL-2`다. SPDX로는 **GPL-2.0-only**다.
  - 문서는 CC BY-NC 4.0이므로 FAC 교육 콘텐츠에 문서를 **그대로 복제하면 비상업 조건**을 받는다. 요약과 링크를 권장한다.
  - 별도 프로세스로 실행하므로 FAC 코드에 GPL은 전파되지 않는다.
- **ET Open 규칙 라이선스**
  - ET FAQ: "Free, as in BSD licensed, which allows you to do what you like with them."
  - 다만 규칙 파일 헤더에는 SID 대역별로 GPLv2 규칙이 섞여 있다고 알려져 있다(이번 조사에서는 rules.emergingthreats.net의 robots 제한으로 원문을 직접 확인하지 못함, 배포 시 헤더 재확인 필요). 그래서 FAC에 규칙을 **번들 배포하지 말고** 설치 후 `suricata-update`로 사용자가 받게 하는 것이 안전하다.
  - ET Pro는 유료이므로 쓰지 않는다.
- **패키지**
  - Ubuntu 24.04 `suricata 1:7.0.3-1build3`(universe)와 `suricata-update 1.3.0-2`.
  - 의존성: libhtp2, libhyperscan5, libnetfilter-queue1, libnetfilter-log1, libjansson4, libpcap, libmaxminddb, libluajit 등.
  - Debian 12는 6.0.x(참고)이고 7.x는 backports에 있다. 최신 7.x/8.x가 필요하면 OISF PPA를 쓴다(`ppa:oisf/suricata-stable`).
- **자원**: ET Open 전체 로드 시 RAM 1~2 GB 이상, 2 vCPU 이상을 권장한다. VM 총 RAM은 4 GB 이상이 좋다. 규칙 로드 시간은 수십 초다.
- **성숙도**: 매우 높다. 상용 NGFW와 Security Onion 등에서 널리 쓰인다.
- **함정**
  - (1) **Ubuntu의 `suricata.service`는 `ExecStart=/usr/bin/suricata -D --af-packet ...`로 IDS 모드로 기동한다.** `/etc/default/suricata`의 `LISTENMODE=nfqueue`는 systemd unit이 읽지 않는다(패키지 실측, F-03).
  - (2) 패키지 설치 직후에는 규칙이 없다. `default-rule-path: /var/lib/suricata/rules`이고 `suricata-update`를 실행해야 생긴다.
  - (3) ET 규칙은 대부분 `alert`이므로 **차단하려면 `drop.conf`/`modify.conf`로 drop 전환**이 필요하다.
  - (4) 위의 exception-policy 문제.
  - (5) VMware vmxnet3의 LRO/GRO는 af-packet IDS에서 문제를 일으킨다. NFQ 경로는 커널이 재조립된 skb를 넘기므로 영향이 적다.
  - (6) eve.json이 계속 커진다. Ubuntu 패키지에는 `/etc/logrotate.d/suricata`가 포함되어 있다(실측). FAC의 tail 로직이 회전된 파일을 따라가는지 확인해야 한다.

### 2.6 Zeek (NSM)

- **목적**: 프로토콜을 해석하여 구조화된 로그(conn, dns, http, ssl, files, notice, weird 등)를 생성하는 네트워크 보안 모니터링 플랫폼이다. 시그니처 IPS가 아니다.
- **핵심 기능**: 이벤트 기반 스크립트 언어, `conn.log`의 상태 요약(`conn_state`, `history`), JA3/JA4(패키지), Intel 프레임워크, 클러스터 모드, 로그 JSON 출력(`LogAscii::use_json=T`).
- **FAC 연동**: span이나 af-packet으로 수동 관찰한다(inline 아님). `/opt/zeek/logs/current/*.log`(JSON)를 tail한다. 교육용으로는 PCAP 재분석(`zeek -r file.pcap`)이 강력하다.
- **라이선스**: BSD-3-Clause.
- **패키지**: **Ubuntu 24.04 공식 저장소에는 없다**(`apt-cache policy zeek` → Candidate: none, 실측). docs.zeek.org "Installing Zeek"가 안내하는 openSUSE Build Service(`security:zeek`) 바이너리(`zeek`, `zeek-lts`, `/opt/zeek` 설치)를 쓰거나 소스로 빌드해야 한다. 현재 문서 버전은 9.0.x이고 LTS는 8.0.x다.
- **자원**: 워커당 RAM 1 GB 이상이고 트래픽에 비례한다. 스크립트가 많을수록 CPU 사용이 늘어난다.
- **성숙도**: 높다(연구와 대기업 SOC).
- **함정**: 외부 저장소에 의존하고 학습 곡선이 높다. Suricata EVE(flow/dns/http/tls)와 기능이 상당히 겹친다.

### 2.7 nDPI (DPI 라이브러리)

- **목적**: ntop의 DPI 라이브러리다. 수백 개 L7 프로토콜/앱(예: YouTube, Netflix, BitTorrent)을 분류하고 flow risk를 판정한다.
- **FAC 연동**
  - CLI `ndpiReader`(패키지 `libndpi-bin`)로 PCAP이나 인터페이스를 분석한다.
  - 라이브러리 바인딩을 쓸 수도 있다.
  - 커널 모듈 방식(xt_ndpi, 서드파티)은 nftables에 통합되지 않았으므로 **비권장**이다.
- **라이선스(중요 변경)**
  - 코어는 **LGPL-3.0**이다(GitHub, README.license.md; Debian copyright `LGPL-3.0+`).
  - ntop은 2026-08-23에 **DNS/QUIC/TLS dissector를 이중 라이선스로 전환한다고 공지했다.** not-for-profit 프로젝트는 무료이지만, "for-profit projects"는 LGPL 코어만 쓰거나 상용 라이선스를 받아야 한다. `ndpi_init_detection_module()`에는 용도를 명시하는 필수 파라미터가 추가됐다.
  - Ubuntu 24.04의 `libndpi-bin 4.2`는 변경 이전 버전이므로 전부 LGPL-3.0이다.
  - **FAC가 상용 배포될 가능성이 있다면 최신 nDPI 채택 전에 법적 검토가 필요하다.**
- **패키지**: `libndpi-bin 4.2-2.1build1`, `libndpi4.2t64`(universe). 4.2는 2022년 버전으로 오래되었다.
- **자원**: 라이브러리 자체는 가볍다(플로우당 수 KB).
- **함정**: 암호화 트래픽은 SNI/JA 기반의 추정이다. ECH 보급으로 정확도가 점점 떨어진다.

### 2.8 ntopng (트래픽 가시성 웹 UI)

- **목적**: nDPI 기반의 실시간 트래픽 분석 웹 UI다. 호스트, 플로우, 앱, 알림을 다룬다.
- **에디션**
  - Community는 "free to use and open source"다. Debian copyright는 `GPL-3+`(GPL-3.0-or-later)다.
  - Professional/Enterprise M/L/XL은 유료 라이선스다. LDAP/OIDC, 트래픽 프로파일, DB 플로우 export, 일부 알림 endpoint는 Pro 이상이고, SNMP는 Enterprise M 이상이다.
  - **FAC는 Community만 사용**한다. Pro 기능에 의존하는 UI/API를 만들면 안 된다.
- **FAC 연동**
  - REST API v2는 `/lua/rest/v2/get/interface/data.lua?ifid=1`, `/lua/rest/v2/get/host/active.lua` 같은 경로이고, 응답 봉투는 `{rc, rc_str, rsp}`다.
  - 인증은 HTTP 사용자/비밀번호(`curl -u`)를 쓰고 HTTPS를 권장한다. `/lua/pro/rest/v2/`는 유료다.
  - FAC GUI에 iframe으로 넣기보다 링크와 API 요약으로 연동한다.
- **패키지**: `ntopng 5.2.1+dfsg1-1ubuntu4`(universe). `libndpi4.2t64`, `redis`(필수 런타임, 별도 설치 필요), libmaxminddb, librrd, libzmq, libmysqlclient에 의존한다. ntop 공식 저장소(packages.ntop.org)는 최신 버전을 주지만 Community/Pro가 한 바이너리이고 라이선스 키로 구분된다.
- **자원**: Redis를 포함해 RAM 0.5~1 GB, 디스크는 RRD 시계열용이다.
- **함정**: 기본 3000/tcp 웹 UI를 FAC 관리 존으로 제한해야 한다. 업스트림 바이너리는 Pro 체험판 기능이 섞여 교육 사용자를 혼란스럽게 할 수 있다.

### 2.9 dnsmasq (DNS 포워더 + DHCP + 간단 DNS 필터)

- **목적**: 경량 DNS 포워더/캐시, DHCP(v4/v6), RA, TFTP를 제공한다.
- **핵심 기능(man)**
  - `--address=/<domain>/[<ip>]`: 주소 없이 쓰면 "one or more domains with no address returns a no-such-domain answer"이다. 해당 도메인과 **모든 하위 도메인**이 NXDOMAIN이 된다. `#`는 0.0.0.0/::을 응답한다.
  - `--interface`를 쓰면 "Dnsmasq automatically adds the loopback (local) interface"이다.
  - `--bind-dynamic`은 bind-interfaces와 기본 방식의 혼합이다.
  - `--log-queries`, `--log-facility=/path`(파일).
  - `--cache-size`: 기본 150, "huge cache size impacts performance".
  - `--no-resolv`, `--local-service`.
  - **`--nftset=/<domain>/4#inet#fac#allow_v4`**: 도메인을 해석한 IP를 nft set에 자동으로 넣는다. FQDN 정책 구현에 유용하다.
- **FAC 연동**: `services.dnsmasq_conf()`로 설정을 생성한다. `address=/dom/`으로 차단하고, 쿼리 로그로 "차단된 질의" 대시보드를 만든다.
- **라이선스**: `GPL-2 or GPL-3`이므로 SPDX는 **GPL-2.0-only OR GPL-3.0-only**다.
- **패키지**: `dnsmasq 2.91-0ubuntu0.24.04.2`(universe, systemd 서비스 포함)와 `dnsmasq-base`(main, 바이너리만). Debian 12는 2.89(참고).
- **자원**: 수 MB 수준으로 매우 가볍다.
- **함정**
  - Ubuntu의 systemd-resolved가 127.0.0.53:53을 점유한다. `bind-dynamic`/`bind-interfaces` 없이 와일드카드로 바인드하면 기동에 실패한다. FAC 설정은 `bind-dynamic`을 쓰므로 OK다.
  - 클라이언트가 다른 리졸버(8.8.8.8, DoH/DoT)를 쓰면 필터를 우회한다(F-24).
  - 대용량 차단목록(수십만 개)에서는 Unbound보다 느리고 메모리를 더 쓴다.

### 2.10 Unbound (검증형 재귀 리졸버 + RPZ)

- **목적**: NLnet Labs의 DNSSEC 검증 재귀/포워딩 리졸버다.
- **핵심 기능**
  - `local-zone: "example.com." always_nxdomain`(또는 `always_null`, `refuse`, `static`, `redirect`).
  - **RPZ**: `module-config: "respip validator iterator"`와 `rpz:` 절(`name`, `zonefile`, `url`, `rpz-action-override`, `rpz-log`, `rpz-log-name`)로 구성한다.
    - 트리거는 QNAME, Client IP, Response IP, NSDNAME, NSIP다.
    - 액션은 NXDOMAIN(`CNAME .`), NODATA(`CNAME *.`), PASSTHRU, DROP(`CNAME rpz-drop.`), TCP-Only, Local Data다.
  - `forward-zone`과 `forward-tls-upstream`(DoT 업스트림), `access-control`을 지원한다.
  - `unbound-control`로 런타임 제어가 가능하다(`local_zone`, `rpz` 리로드, 통계 `stats_noreset`).
- **FAC 연동**
  - 차단 카테고리별 RPZ 존 파일을 생성하고 `unbound-control reload`로 반영한다.
  - `rpz-log: yes`와 `rpz-log-name: fac-<category>`로 차단 로그를 남긴다.
  - 통계는 `unbound-control stats_noreset`(key=value)으로 읽는다.
- **라이선스**: Debian `Files: *`가 `BSD-3-NLnetLabs`이므로 SPDX는 **BSD-3-Clause**다.
- **패키지**: `unbound 1.19.2-1ubuntu3.12`(universe). Debian 12는 1.17.1(참고).
- **자원**: 기본 수십 MB다. 캐시 설정에 비례한다.
- **함정**: DHCP 기능이 없으므로 DHCP는 dnsmasq나 Kea가 따로 맡아야 한다. dnsmasq와 둘 다 53을 쓰므로 포트 충돌에 주의한다(Unbound를 127.0.0.1:5353에 두고 dnsmasq가 포워드하는 구성도 가능하다).

### 2.11 WireGuard (VPN)

- **목적**: 커널 내장(5.6 이상) 최신 VPN이다. Noise 프로토콜, Curve25519, ChaCha20-Poly1305를 쓴다.
- **핵심 기능(Quick Start)**
  - `ip link add dev wg0 type wireguard`, `wg setconf wg0 myconfig.conf`, `ip link set up dev wg0`.
  - `wg show`/`wg showconf`. `wg show wg0 dump`는 탭 구분이라 파싱에 적합하다.
  - 키는 `umask 077; wg genkey > privatekey; wg pubkey < privatekey`로 만든다.
  - `wg-quick`이 `Address`/`DNS`/`MTU`/`Table`/`PostUp`을 처리한다. `wg setconf`는 이런 wg-quick 전용 키를 받지 않는다.
- **FAC 연동**: `services.wireguard_conf()`가 `[Interface]`(ListenPort, PrivateKey)와 `[Peer]`를 생성한다. 적용은 `ip link add`, `wg setconf`, `ip address replace`, `ip link set up` 순서다. 상태 표시(마지막 핸드셰이크, rx/tx)는 `wg show all dump`에서 읽는다.
- **라이선스**: `wireguard-tools`는 `GPL-2`(GPL-2.0-only)이고 커널 모듈도 GPL-2.0-only다.
- **패키지**: `wireguard-tools 1.0.20210914-1ubuntu4`(main). 커널 모듈은 기본 커널에 포함되어 있다.
- **자원**: 매우 가볍다. 성능은 커널 데이터패스에서 나온다.
- **함정**: 개인키를 파일 권한 0600으로 보관해야 한다. 기본 MTU는 1420이다. wg0을 존에 포함하지 않으면 forward 정책이 매칭되지 않는다(F-25). 서버 측 Peer `AllowedIPs`는 /32로 지정해야 한다.

### 2.12 tcpdump / libpcap

- **목적**: BPF 필터 기반 패킷 캡처와 간단한 디코딩을 한다.
- **FAC 연동**: `timeout N tcpdump -i IF -nn -c COUNT -w file.pcap <bpf>`로 캡처하고 `tcpdump -nn -tttt -r`로 요약한다. pcap은 Wireshark/TShark로 내려받게 한다.
- **라이선스**: tcpdump와 libpcap은 BSD-3-Clause다(Debian copyright: "Licensed under the 3-clause BSD license", 일부 파일 4-clause).
- **패키지**: `tcpdump 4.99.4-3ubuntu4.24.04.1`(main).
- **함정(실측)**
  - Ubuntu tcpdump는 캡처 파일을 연 뒤 **`tcpdump` 사용자로 권한을 내린다.** 생성된 파일 소유자가 `tcpdump:tcpdump`였다. `-C`/`-G` 회전을 쓰면 권한을 내린 뒤 새 파일을 만들어야 하므로 root 전용 디렉터리에서 실패한다.
  - AppArmor 프로파일(`/etc/apparmor.d/usr.bin.tcpdump`)은 `/**.[pP][cC][aA][pP] rw` 등 **확장자 기반**으로만 쓰기를 허용한다. FAC는 `.pcap`을 쓰므로 OK다.
  - `-i any`는 LINUX_SLL2 링크타입이다.

### 2.13 TShark (Wireshark CLI)

- **목적**: Wireshark의 3000개 이상 디섹터를 CLI로 쓴다. 교육용 프로토콜 해부에 최적이다.
- **핵심 기능(man)**
  - `-T ek|fields|json|jsonraw|pdml|psml|tabs|text`, `-e field`, `-E` 출력 옵션, `-Y` 디스플레이 필터.
  - `-2` two-pass는 라이브 캡처에서 쓸 수 없다.
  - 통계 `-z conv,tcp`, `-z endpoints,ip`, `-z io,stat,1`, 필드 사전 `-G fields`.
- **FAC 연동**: tcpdump가 저장한 pcap을 `tshark -r f.pcap -T json -Y '<filter>'`로 분석한다. 패킷 상세 트리 뷰와 "이 패킷이 어떤 정책에 걸렸나" 교육에 쓴다. 라이브 캡처는 tcpdump에 맡긴다.
- **라이선스**: Wireshark는 `GPL-2+`(GPL-2.0-or-later)다.
- **패키지**: `tshark 4.2.2-1.1build3`(universe). 의존 패키지 `wireshark-common`의 debconf가 "non-root capture 허용" 여부를 묻는다. 서버에서는 비대화식(`DEBIAN_FRONTEND=noninteractive`)으로 설치한다. TUI 대안은 `termshark 2.4.0`이다.
- **자원**: 큰 pcap은 메모리를 많이 쓴다(디섹션 상태가 누적된다). 업로드나 분석 크기 제한이 필요하다.
- **함정**: 역사적으로 디섹터 CVE가 많다. 신뢰할 수 없는 pcap은 비root, 시간 제한, 메모리 제한 아래에서 분석해야 한다(systemd-run `MemoryMax=` 등).

### 2.14 기타 유용한 엔진(간략)

| 엔진 | 목적 / FAC 활용 | 라이선스(Debian copyright) | Ubuntu 24.04 패키지 |
|---|---|---|---|
| **ulogd2** (NFLOG) | nft `log group N`으로 받은 패킷 로그를 JSON 파일, PCAP, DB로 기록한다. 커널 로그(dmesg) 파싱보다 구조적이고 netns에 독립적이다(`nf_log_all_netns`가 필요 없음). | GPL-2 | `ulogd2 2.0.8-2build1` (universe) |
| **CrowdSec** (Community) | 로그(SSH, nginx, Suricata 등)를 분석해 공격 IP를 탐지하고, 커뮤니티 차단목록을 받는다. `crowdsec-firewall-bouncer`가 nft set으로 차단한다. 콘솔(SaaS)은 선택 사항이며 유료 플랜은 불필요하다. | Expat(MIT) | `crowdsec 1.4.6-6ubuntu0.24.04.2`, `crowdsec-firewall-bouncer 0.0.25` (universe, 업스트림 1.6.x보다 구버전) |
| **Kea DHCP** | ISC DHCP(EOL)의 후속이다. REST/JSON 설정 API(kea-ctrl-agent)와 리스 DB를 제공한다. 소규모 교육 환경에서는 dnsmasq DHCP로 충분하다. | MPL-2.0 | `kea-dhcp4-server 2.4.1-3ubuntu0.2` (main) |
| **nfacct** | nfnetlink_acct로 이름 붙인 카운터 객체를 관리한다. nft의 named counter(`counter name`)로 대체할 수 있으므로 우선순위는 낮다. | LGPL-2.1+ | `nfacct 1.0.2-4` (universe) |
| **ipset vs nft set** | ipset은 iptables 시대의 도구다. nftables는 네이티브 set/map(interval, timeout, dynamic, concat)을 지원하므로 **ipset은 쓰지 않는다**. dnsmasq는 `--nftset`을 지원한다. | ipset GPL-2+ | `ipset 7.19` |
| **eBPF / XDP** | XDP로 DDoS를 조기 drop하고 tc-bpf로 계측한다. 학습 곡선이 높고 VMware vmxnet3는 generic XDP에 가깝다. 3단계 이후 데모 용도로 적합하다. `xdp-tools 1.4.2`(universe), `bpfcc-tools 0.29.1`. | GPL-2.0 / LGPL-2.1 / BSD-2 혼합 | 위와 같음 |
| **nft flowtable** | `flow add @ft`로 established 플로우를 fastpath로 오프로드한다. 오프로드된 패킷은 forward 훅과 **NFQUEUE를 우회**하므로 IPS 대상 플로우에는 쓰면 안 된다. | 커널 GPL-2.0 | 커널 내장 |
| **keepalived + conntrackd** | VRRP로 VIP를 페일오버하고 conntrack 상태를 동기화하는 액티브/스탠바이 HA다. VMware 2-VM 실습 시나리오에 쓸 수 있다. | keepalived GPL-2+, conntrackd GPL-2+ | `keepalived 1:2.2.8`(main), `conntrackd 1:1.4.8`(universe) |
| **chrony** | NTP. 로그 타임스탬프, 인증서, 규칙 업데이트의 정확도에 필수다. 존 내부 NTP 서버로도 쓸 수 있다. | GPL-2 | `chrony 4.5-1ubuntu4.2`(main) |

---

## 3. 라이선스 종합

| 엔진 | SPDX(추정, 근거) | FAC 영향 |
|---|---|---|
| nftables | GPL-2.0-only (Debian: GPL-2 / 일부 GPL-2+) | CLI를 프로세스로 호출하므로 전파 없음 |
| conntrack-tools / conntrackd | GPL-2.0-or-later | 동일 |
| iproute2 / tc | GPL-2.0 (Debian: GPL-2) | 동일 |
| Suricata | GPL-2.0-only (OISF: "version 2 of the GNU GPL"; Debian GPL-2) | 동일. 문서는 CC BY-NC 4.0이므로 원문을 복제하지 않는다 |
| ET Open 규칙 | BSD(ET FAQ). 일부 레거시 SID는 GPLv2로 알려짐(헤더 재확인 필요) | 번들하지 않고 `suricata-update`로 받는다 |
| Zeek | BSD-3-Clause | 제약 없음 |
| nDPI | LGPL-3.0-or-later 코어. DNS/QUIC/TLS dissector는 2026-08부터 이중 라이선스 | **상용 배포 시 법무 검토 필요**. Ubuntu 4.2는 영향 없음 |
| ntopng Community | GPL-3.0-or-later (Debian: GPL-3+) | Pro/Enterprise 기능은 사용 금지(유료) |
| dnsmasq | GPL-2.0-only OR GPL-3.0-only | 프로세스 호출이므로 전파 없음 |
| Unbound | BSD-3-Clause (NLnet Labs) | 제약 없음 |
| WireGuard (tools/kernel) | GPL-2.0-only | 프로세스 호출 |
| tcpdump / libpcap | BSD-3-Clause | 제약 없음 |
| Wireshark / TShark | GPL-2.0-or-later | 프로세스 호출 |
| ulogd2 | GPL-2.0 | 프로세스 호출 |
| CrowdSec | MIT | 제약 없음. 콘솔 SaaS는 선택 |
| Kea | MPL-2.0 | 제약 없음(파일 단위 copyleft) |

> FAC 자체 코드는 위 도구를 **수정하거나 링크하지 않고 별도 프로세스(argv)로 실행**한다. 따라서 GPL 계열이 FAC 라이선스에 전파되지 않는다. 다만 FAC를 **ISO나 OVA 이미지로 배포**하면 포함된 GPL 바이너리의 소스 제공 의무(GPL-2 §3)가 생긴다. Ubuntu 저장소에서 설치하도록 하는 방식이 가장 단순하다.

---

## 4. Ubuntu 24.04 패키지 요약 (2026-12-05 `apt-cache policy` 실측)

| 패키지 | 버전 | 컴포넌트 | 비고 |
|---|---|---|---|
| nftables | 1.0.9-1ubuntu0.2 | main | `destroy` 지원(커널 6.3 이상 필요). Ubuntu 24.04 GA 커널 6.8이면 OK |
| conntrack | 1:1.4.8-1ubuntu1 | universe | |
| iproute2 | 6.1.0-1ubuntu6.4 | main | `tc -j class`(HTB)는 JSON 미지원(실측) |
| suricata / suricata-update | 1:7.0.3-1build3 / 1.3.0-2 | universe | 최신은 OISF PPA |
| zeek | **없음** | – | OBS `security:zeek` 사용 |
| ntopng | 5.2.1+dfsg1-1ubuntu4 | universe | redis 필요 |
| libndpi-bin | 4.2-2.1build1 | universe | 구버전 |
| dnsmasq / dnsmasq-base | 2.91-0ubuntu0.24.04.2 | universe / main | |
| unbound | 1.19.2-1ubuntu3.12 | universe | |
| wireguard-tools | 1.0.20210914-1ubuntu4 | main | |
| tcpdump | 4.99.4-3ubuntu4.24.04.1 | main | |
| tshark / termshark | 4.2.2-1.1build3 / 2.4.0 | universe | |
| ulogd2 | 2.0.8-2build1 | universe | |
| crowdsec / crowdsec-firewall-bouncer | 1.4.6 / 0.0.25 | universe | 업스트림 저장소가 더 최신 |
| kea-dhcp4-server | 2.4.1-3ubuntu0.2 | main | |
| keepalived / conntrackd | 1:2.2.8 / 1:1.4.8 | main / universe | |
| chrony | 4.5-1ubuntu4.2 | main | |
| xdp-tools / bpfcc-tools | 1.4.2 / 0.29.1 | universe / main | |

Debian 12(bookworm) 참고값(미검증): kernel 6.1, nftables 1.0.6, iproute2 6.1, suricata 6.0.x(backports 7.x), dnsmasq 2.89, unbound 1.17.1, ntopng 5.2.1, tshark 4.0.x. **Ubuntu 24.04를 1순위로 권장**한다. Suricata 7, nft 1.0.9, 커널 6.8을 얻을 수 있기 때문이다.

---

## 5. 중복 및 경합 분석

### 5.1 앱 식별 / 트래픽 분석: Suricata vs Zeek vs nDPI(ntopng)

| 관점 | Suricata | Zeek | nDPI / ntopng |
|---|---|---|---|
| 동작 위치 | **inline(NFQUEUE) 가능** | 수동(미러/af-packet) | 수동(pcap/af-packet) |
| 주 기능 | 시그니처 탐지/차단 + 프로토콜 로그(EVE) | 행위 로그와 스크립트 분석 | L7 앱 분류(수백 개)와 위험 점수 |
| app 식별 | `app_proto`(프로토콜 수준: http, tls, dns, ssh, quic 등) | 프로토콜 분석기와 DPD | **서비스/앱 수준**(YouTube, Netflix 등) |
| 차단 연동 | 직접 drop | 없음(외부 연동 필요) | 직접 차단 없음 |
| Ubuntu 패키지 | O (7.0.3) | X | O (구버전) |
| 라이선스 위험 | 낮음 | 낮음 | **nDPI 신규 이중 라이선스** |

결론
- 차단(IPS)과 프로토콜 로그는 **Suricata 하나로** 해결한다. EVE `flow`/`dns`/`tls`/`http`가 Zeek 로그의 80%를 대체한다.
- Zeek는 "NSM 교육" 심화 모듈로 3단계에 둔다.
- "앱 이름 기반 정책"(예: YouTube 차단)은 nDPI의 장점이다. 그러나 커널 inline 통합이 없고 라이선스가 변동 중이므로, FAC의 앱 정책은 **도메인(SNI/DNS) 기반**으로 구현한다: dnsmasq `--nftset`이나 Unbound RPZ로 하고, Suricata `tls.sni` 규칙으로 보완한다. ntopng Community는 선택적 가시성 도구로 3단계에 둔다.

### 5.2 dnsmasq vs Unbound

| 항목 | dnsmasq | Unbound |
|---|---|---|
| DHCP | **있음** | 없음 |
| 재귀/DNSSEC 검증 | 포워더 위주(DNSSEC 검증 옵션 있음) | **완전 재귀와 검증** |
| 차단 방식 | `address=/d/`(NXDOMAIN, 하위 포함) | `local-zone` 또는 **RPZ**(표준, 카테고리별 존, 로그 이름) |
| 대량 목록 | 수만 건은 무난, 수십만 건부터 부담 | 수십만~수백만 건 효율적 |
| nft 연동 | **`--nftset`** | 없음(RPZ 로그 기반 별도 처리) |
| 런타임 제어 | SIGHUP(일부만 재적재), 재시작 | `unbound-control`(무중단 reload, stats) |

결론: **1단계는 dnsmasq**다(DNS와 DHCP를 하나로 처리하고 이미 구현됨). 2단계에서 "고급 DNS 필터(카테고리, 대용량 목록, DoT 업스트림)"가 필요하면 **Unbound를 업스트림 리졸버로 추가**한다. 구성은 dnsmasq(53, LAN) → Unbound(127.0.0.1:5335, RPZ) 체인이다. 둘을 같은 포트에서 경쟁시키면 안 된다.

### 5.3 ntopng vs FAC 자체 통계

- FAC가 이미 가진 데이터: `/proc/net/dev`(인터페이스 bps/pps), nft 카운터(정책별), conntrack(세션; acct를 켜면 바이트까지), tc `-s -j qdisc`(QoS 드롭/백로그).
- 이 데이터로 "정책 히트, 세션 Top-N, 인터페이스 그래프"를 **자체 구현**하는 것이 교육적으로도 맞다(각 수치가 어떤 커널 명령에서 나오는지 보여줄 수 있다).
- ntopng는 앱 분류와 호스트 히스토리가 필요한 경우에 선택적으로 쓴다. Redis와 RAM 1 GB가 추가로 필요하다.

### 5.4 tcpdump vs TShark

- tcpdump는 **캡처를 담당**한다. 가볍고 BPF를 쓰며 AppArmor 프로파일이 있다.
- TShark는 **분석을 담당**한다. 디섹터 트리, `-T json/ek`, `-z` 통계를 제공한다.
- FAC에서는 `tcpdump -w`로 캡처하고 `tshark -r -T json`으로 상세를 보여준다. 라이브 캡처를 TShark(dumpcap)로 하면 의존성과 권한(wireshark 그룹)이 복잡해진다.

### 5.5 로그 경로: 커널 log(dmesg/journald) vs NFLOG(ulogd2)

- 현재 FAC는 `log prefix` → 커널 링버퍼 → `journalctl -k --grep FAC:`로 처리한다. 단순하지만 다음 단점이 있다.
  - (1) netns에서는 `nf_log_all_netns=1`이 필요하다.
  - (2) 호스트 커널 로그를 오염시킨다.
  - (3) 정규식 파싱에 의존한다.
- 2단계에서는 `log group 1` → ulogd2(JSON 출력)로 전환할 것을 권장한다. 이 방식은 netns에 무관하고 구조화되어 있으며 PCAP 저장도 가능하다.

---

## 6. 최종 엔진 선정

### 6.1 Core — 1단계(MVP, 필수)

| 엔진 | 선정 이유 |
|---|---|
| **nftables** (`table inet fac`) | 단일 테이블, 원자 적용, `-c` 검증, `-j` 카운터를 제공한다. iptables는 사용하지 않는다 |
| **nf_conntrack + conntrack-tools** | 세션 뷰, 세션 강제 종료, NAT 시각화에 쓴다. `nf_conntrack_acct=1`을 필수로 켠다 |
| **iproute2** | 인터페이스, VLAN, 라우팅, netns Lab, `ip -j` JSON |
| **tc** (HTB + fq_codel, 단순 모드는 cake) | QoS 교육(클래스, 우선순위)과 bufferbloat 데모 |
| **dnsmasq** | DNS 포워딩, 캐시, 차단(`address=`), DHCP, 이후 `--nftset` |
| **WireGuard** | 커널 내장 VPN, 단순 설정 |
| **tcpdump** | 경량 캡처와 pcap 다운로드 |

### 6.2 Optional — 2단계

| 엔진 | 조건/이유 |
|---|---|
| **Suricata 7** (NFQUEUE inline, ET Open, EVE JSON) | "IPS 켜기" 기능에 쓴다. F-01, F-03, F-04 수정 후 활성화한다. 시스템 요구는 RAM 4 GB 이상, 2 vCPU 이상 |
| **TShark** | pcap 상세 해부(교육 핵심) |
| **ulogd2** | 구조화된 방화벽 로그(JSON). netns 친화적 |
| **Unbound** | 대용량 또는 카테고리 DNS 필터(RPZ), DNSSEC, DoT 업스트림 |
| **chrony** | 시간 동기화(로그 정합성) |

### 6.3 Later — 3단계 이후

| 엔진 | 비고 |
|---|---|
| Zeek (OBS 저장소) | NSM 심화 교육, pcap 재분석 |
| ntopng Community / nDPI | 앱 가시성. nDPI 라이선스 변경 추적 필요 |
| CrowdSec + firewall-bouncer(nftables) | 커뮤니티 평판 차단. 업스트림 저장소 권장 |
| Kea DHCP | 대규모 DHCP와 API가 필요할 때 |
| keepalived + conntrackd | HA 실습(2 VM) |
| nft flowtable / XDP | 성능과 DDoS 데모(IPS 플로우와 상호 배제) |

### 6.4 사용하지 않는 것

- iptables-legacy, ipset: nftables로 대체한다.
- xt_ndpi 커널 모듈: 비공식이고 빌드 부담이 크다.
- ntopng Pro/Enterprise, ET Pro, CrowdSec 유료 플랜: 유료다.
- ISC DHCP: EOL이다.

---

## 7. 패킷 경로 다이어그램 (FAC 라우터 기준, IPv4/IPv6 inet)

```
                 (NIC: ens33 WAN / ens34 LAN / ens35 DMZ / wg0 VPN)
                                    |
                     [netdev ingress] ── tc ingress qdisc (ffff:)
                                    |      └─ (선택) mirred → ifb0 → HTB/cake (다운로드 셰이핑)
                                    |      └─ (later) XDP/eBPF 조기 drop
                                    v
  ┌───────────────────────── PREROUTING hook ─────────────────────────┐
  │ prio -300 raw      : (선택) notrack                               │
  │ prio -200 conntrack: nf_conntrack 조회/생성 → ct state 결정        │
  │ prio -150 mangle   : (선택) meta mark / ct mark                    │
  │ prio -100 dstnat   : table inet fac chain prerouting (type nat)    │
  │                      DNAT "fac:nat:<id>" (첫 패킷만 평가,          │
  │                      이후 패킷은 conntrack이 자동 변환)            │
  └──────────────────────────────┬────────────────────────────────────┘
                                 v
                        ┌─ Routing decision (ip rule / ip route, proto 250 = FAC) ─┐
                        |                                                          |
               dst = 방화벽 자신                                          dst = 다른 호스트
                        v                                                          v
  ┌──────────── INPUT hook ───────────┐           ┌──────────────── FORWARD hook ─────────────────┐
  │ prio 0 filter: chain input        │           │ prio 0  filter: chain forward (policy drop)   │
  │  est/related → accept             │           │   ct state est,related → accept               │
  │  invalid → drop                   │           │   ct state invalid → drop                     │
  │  mgmt(22/8443) ← 관리 존 한정     │           │   정책 "fac:pol:<id>" (first-match)           │
  │  DNS/DHCP(53/67) ← LAN 존         │           │     ips=true → ct mark |= 0x1, accept         │
  │  WireGuard udp/51820              │           │   default → (limit) log → drop                │
  │  default: log(limit) → drop       │           │                                               │
  └───────────────┬───────────────────┘           │ prio 10 filter: chain ips (권장 수정안)       │
                  v                               │   ct mark & 0x1 → queue num N [fanout,bypass] │
       로컬 프로세스                              └──────────────┬────────────────────────────────┘
   (dnsmasq/Unbound :53, DHCP :67,                               │  NFQUEUE N
    FAC GUI :8443, sshd :22,                                     v
    wg0 복호화 → 다시 PREROUTING)                   ┌──────────────────────────────┐
                  |                                 │  Suricata (-q N, mode accept) │
                  v                                 │  NF_ACCEPT / NF_DROP 판정     │
  ┌──────────── OUTPUT hook ──────────┐             │  → eve.json(alert/flow/dns..) │
  │ conntrack(-200), chain output(0)  │             └──────────────┬───────────────┘
  │ (FAC: policy accept)              │                            │ ACCEPT
  └───────────────┬───────────────────┘                            v
                  └──────────────────────────────┬─────────────────┘
                                                 v
  ┌──────────────────────── POSTROUTING hook ─────────────────────────┐
  │ prio -150 mangle : (선택 권장) meta priority set 1:<cls> → tc HTB  │
  │ prio 100 srcnat  : chain postrouting (type nat)                   │
  │                    masquerade / snat "fac:nat:<id>"               │
  │ conntrack confirm (테이블에 엔트리 확정)                           │
  └──────────────────────────────┬────────────────────────────────────┘
                                 v
              [tc egress] root HTB 1: → class 1:10.. (fq_codel) / default 1:99
              (분류: flower ip_proto/dst_port, 또는 skb->priority)
                                 v
                        [netdev egress] → NIC

  관찰(수동) 경로:
    tcpdump / TShark(dumpcap) ← AF_PACKET (tc ingress 이전 RX, tc egress 이후 TX를 봄)
    Zeek / ntopng(nDPI)       ← AF_PACKET 또는 미러 포트 (inline 아님)
    ulogd2                    ← nft "log group N" (NFLOG netlink)
    conntrack -E / -L         ← ctnetlink
    nft -j list / monitor     ← nf_tables netlink
```

포인트
- forward 훅은 **DNAT 이후, SNAT 이전**에 위치한다. 그래서 정책과 Suricata는 "실제 내부 서버 주소"와 "원래 클라이언트 사설 주소"를 본다(정책 30이 `172.16.10.10:8080`으로 매칭되는 이유).
- AF_PACKET(tcpdump)은 RX에서는 netfilter 이전에, TX에서는 SNAT 이후에 본다. 그래서 WAN에서 캡처하면 공인 IP로 변환된 패킷이 보인다.
- flowtable을 쓰면 오프로드된 플로우는 forward 훅과 NFQUEUE를 건너뛴다. 따라서 IPS 대상(ct mark 0x1)은 flowtable에서 제외해야 한다.

---

## 8. FAC 구현 검토 결과

표기 규칙: **OK**는 문서와 일치하고 실측으로도 확인한 것이다. **주의**는 동작하지만 운영상 위험이 있는 것이다. **수정 필요**는 버그이거나 문서와 어긋나는 것이다.
검증 방법: FAC 기본 설정에 정책 10 `ips=true`, WireGuard, QoS를 켜서 컴파일한 스크립트를 netns에서 `nft -c -f`와 `nft -f`로 실행했다.

### 8.1 nftables 컴파일러 (`compiler/nft.py`)

**F-01 [수정 필요 · 치명] IPS 큐 규칙이 established 이후 패킷을 받지 못함**
- 현재 상태: forward 체인이 `ct state established,related accept`로 시작하고, 정책 규칙의 판정이 `queue num 0 bypass`다. 그래서 각 연결의 **첫 패킷만** Suricata로 가고, 응답과 후속 패킷은 모두 검사 없이 accept된다. Suricata는 스트림 재조립도, 페이로드 검사도 할 수 없다.
- 수정안: Suricata 문서의 권장 구조(별도 체인, priority 10)와 ct mark를 쓴다. 정책은 mark만 찍고 accept하며, 큐잉은 연결 전체에 대해 수행한다. 아래 문법은 실측에서 `nft -c` 통과를 확인했다.
  ```
  # compile_policy(): ips 정책의 verdict
  ... counter ct mark set ct mark or 0x00000001 accept comment "fac:pol:10"
  # compile_config(): 새 base chain 추가 (filter 우선순위 +10)
  chain ips {
      type filter hook forward priority filter + 10; policy accept;
      ct mark and 0x00000001 == 0x00000001 counter queue num 0 bypass comment "fac:sys:ips"
  }
  ```
  - 코드 수정: `_verdict()`의 IPS 분기 반환값을 `"ct mark set ct mark or 0x00000001 accept"`로 바꾼다.
  - `compile_config()`의 parts에 `chain("ips", "forward", "filter + 10", "accept", [f'ct mark and 0x00000001 == 0x00000001 counter queue num {q}{" bypass" if fail_open else ""} comment "fac:sys:ips"'])`를 추가한다. IPS 정책이 하나 이상 있을 때만 추가한다.
  - 멀티코어라면 `queue num 0-3 fanout,bypass`와 `suricata -q 0 -q 1 -q 2 -q 3`을 쓴다.
  - 이후 flowtable을 도입하면 `ct mark and 0x1 == 0` 플로우만 offload한다.

**F-02 [수정 필요 · 중] `nft_queue` 모듈이 없으면 apply 전체가 실패함**
- 실측: 검증 컨테이너 커널에서 `queue` 규칙 하나 때문에 `Error: Could not process rule: No such file or directory`가 발생했고 트랜잭션 전체가 거부됐다. 원자성 덕분에 기존 룰은 유지됐다.
- 수정안: 엔진 상태 점검에 `modprobe -n -v nft_queue`나 `modinfo nft_queue` 확인을 추가한다. 모듈이 없으면 IPS 토글을 비활성화하고, 컴파일 단계 경고에 "커널에 nft_queue/nfnetlink_queue 모듈 없음(linux-modules 확인)"을 넣는다. Ubuntu generic 커널에는 모듈이 포함되어 있다.

**F-06 [OK] inet 패밀리 NAT**
- `dnat ip to A:P`, `snat ip to A`, `masquerade`, `priority dstnat/srcnat`은 문서와 일치한다. inet NAT는 커널 5.2 이상이며, Ubuntu 24.04(6.8)와 Debian 12(6.1) 모두 충족한다.
- 패밀리 지정자가 없으면 nft가 "specify `dnat ip' or 'dnat ip6' in inet table to disambiguate" 오류를 낸다(실측). FAC는 `ip`를 명시하므로 OK다.
- 4.18 이전 커널에서 필요했던 "pre/postrouting 체인 모두 등록" 요구도 FAC가 두 체인을 항상 생성하므로 충족한다.
- 개선(선택): 실측 bytecode를 보면 `dnat ip` 규칙에 `meta nfproto ipv4` 검사가 없다. IPv6 패킷도 이 규칙의 `counter`를 증가시키므로(NAT 자체는 커널이 패밀리 불일치 시 건너뜀), 카운터 정확도를 위해 NAT 규칙 앞에 `meta nfproto ipv4`를 추가하는 것을 권장한다. 문법은 실측으로 확인했다.

**F-07 [OK · 주의] 원자 교체 idiom `table inet fac` / `delete table inet fac` / `table inet fac { ... }`**
- 한 파일, 한 트랜잭션으로 처리되며 테이블이 없어도 실패하지 않는다(실측 LOAD_OK). wiki의 권장 방식은 `flush table`이다. 하지만 flush는 set을 비우지 않으므로 FAC 방식(삭제 후 재생성)이 더 깨끗하다.
- `destroy table`(nft 1.0.8 이상, 커널 6.3 이상)은 Debian 12에서 쓸 수 없으므로 현재 idiom을 유지하는 것이 맞다.
- 주의: 적용할 때마다 **모든 카운터가 0으로 리셋된다**. GUI에 "마지막 적용 이후" 기준임을 표시하거나, 적용 전 카운터를 스냅샷해 누적한다.

**F-08 [OK] `nft -c -f` 검증**
- 커널 dry-run이라 모듈과 기능 부재까지 잡는다(F-02 사례). CAP_NET_ADMIN이 필요하며, Lab에서는 netns 안에서 실행하므로 적절하다.

**F-09 [OK] `comment "fac:pol:<id>"`와 `nft -j list table inet fac` 카운터 매핑**
- JSON의 `rule.comment`와 `expr[].counter.{packets,bytes}` 구조가 libnftables-json과 일치한다. 한 정책이 여러 규칙(패밀리×서비스)으로 펼쳐지는 경우 합산하는 처리도 OK다.

**F-10 [수정 필요 · 중] `log` 문에 rate limit이 없음 (로그 폭주 / DoS)**
- 현재 `log prefix "FAC:IN:D " counter drop`이다. WAN 스캔 한 번으로 커널 링버퍼와 journald가 범람한다.
- 수정안: 로그 규칙과 판정 규칙을 분리한다. `limit ... log ... drop`을 한 규칙에 넣으면 limit을 초과한 패킷이 규칙에 매칭되지 않아 drop되지 않는다.
  ```
  limit rate 10/second burst 20 packets log prefix "FAC:IN:D " level warn
  counter drop comment "fac:sys:in-default"
  ```
  - 정책 로그(`FAC:P<id>:`)는 기존 규칙 앞에 `... match ... limit rate 10/second log prefix "..."`만 있는 규칙을 하나 더 두거나, 2단계에서 `log group 1`(ulogd2)로 전환한다. 문법은 실측으로 확인했다.

**F-12 [수정 필요 · 보안] 관리 포트(22, 8443)가 WAN에도 열림**
- `mgmt_zone`의 기본값이 `"any"`라서 `tcp dport { 22, 8443 } accept`가 인터페이스 조건 없이 생성된다. VMware NAT 밖으로 포트포워딩하면 바로 노출된다.
- 수정안
  - (a) `Settings.mgmt_zone` 기본값을 `"LAN"`(또는 role이 `mgmt`인 존)으로 바꾼다.
  - (b) `"any"`일 때도 WAN 역할 인터페이스는 제외한다: `iifname != { "ens33" } tcp dport { 22, 8443 } ...`.
  - (c) 컴파일 경고로 "관리 포트가 WAN 존에 노출됨"을 띄운다.

**F-28 [주의] 다른 nftables/iptables-nft 테이블과의 공존**
- accept는 최종 판정이 아니고 drop은 최종이다(wiki "Configuring chains"). ufw(Ubuntu), Docker(`FORWARD` DROP), libvirt, firewalld가 있으면 FAC 정책이 accept한 트래픽도 다른 테이블에서 drop될 수 있다.
- 권장: 엔진 점검에 `nft -j list tables`를 추가해 `inet fac` 이외 테이블을 경고하고, 설치 스크립트에서 `ufw disable`을 안내한다. Docker를 쓰지 않는 전용 VM을 권장한다.

**F-31 [OK] DNAT 후 forward 정책 매칭**
- forward 훅은 DNAT 이후이므로 정책 30(`ip daddr 172.16.10.10 tcp dport 8080`)이 맞다. 헤어핀 NAT(LAN→공인IP→DMZ)는 미지원이다. 교육 문서에 명시한다.

**F-32 [OK] `reject with icmpx admin-prohibited`**
- inet 패밀리에서 유효하다(로드 성공). 교육 효과를 위해 TCP에는 `reject with tcp reset`을 별도로 선택할 수 있게 하는 것이 좋다(선택).

**F-29 [수정 필요 · 중] `ip_forward`가 비영속적이고 IPv6 forwarding이 없음**
- `sysctl -w net.ipv4.ip_forward=1`은 재부팅하면 사라진다. 컴파일러는 IPv6 정책(`ip6 saddr`)을 만들지만 `net.ipv6.conf.all.forwarding`을 켜지 않는다.
- 수정안: `/etc/sysctl.d/90-fac.conf`를 생성한다(§9 참고). IPv6 정책이 있으면 `net.ipv6.conf.all.forwarding=1`도 적용한다. 단, 이 값을 켜면 해당 인터페이스의 RA 수신(`accept_ra`) 동작이 바뀐다.

**F-30 [주의] 자동 롤백 범위**
- confirm/rollback은 nft 테이블에만 적용된다. iproute2(주소/경로), tc, 서비스 설정의 변경은 롤백되지 않는다. 인터페이스 주소 변경으로 관리 접속이 끊기는 경우가 더 흔하므로, `network.apply`에도 스냅샷(`ip -j addr`, `ip -j route`)과 타이머를 적용하는 것이 좋다.

### 8.2 conntrack (`engine/system.py`)

**F-13 [수정 필요 · 중] `conntrack -L -o extended`가 IPv4만 출력**
- man(noble): "If this option is not passed, the default layer 3 protocol will be IPv4."
- 수정안: 두 번 호출해 합친다.
  ```python
  for fam in ("ipv4", "ipv6"):
      r = runner.run(["conntrack", "-L", "-f", fam, "-o", "extended"], ns=ns, record=False)
  ```
  - `/proc/net/nf_conntrack` 폴백은 두 패밀리를 모두 포함하므로 그대로 둔다.

**F-14 [수정 필요 · 중] `nf_conntrack_acct` 비활성 시 packets/bytes가 0으로 표시됨**
- 커널 기본값은 0이다. 실측에서 acct=0일 때 `packets=`/`bytes=` 필드가 아예 없어서 파서가 0을 보고했다. 값은 netns별이고, 켠 뒤 새로 생긴 연결부터 적용된다.
- 수정안
  - 호스트: `/etc/sysctl.d/90-fac.conf`에 `net.netfilter.nf_conntrack_acct = 1`을 넣고, `/etc/modules-load.d/fac.conf`에 `nf_conntrack`를 넣는다(모듈 로드 전에는 sysctl 키가 없음).
  - Lab: `lab.create()`에서 `runner.run(["sysctl","-w","net.netfilter.nf_conntrack_acct=1"], ns=FW)`를 실행한다.
  - API 응답에 `"accounting": <bool>` 필드를 넣어 GUI가 "바이트 집계 꺼짐"을 표시하게 한다.

**F-15 [OK] extended 형식 파싱과 `conntrack -D`**
- 실측 출력은 `ipv4 2 icmp 1 29 src=… dst=… type=8 code=0 id=… [packets=1 bytes=84] src=… … mark=0 use=1`이었다. 앞 두 토큰을 제거한 뒤의 TTL 위치와 orig/reply 순서 처리가 맞다.
- `-D -p tcp -s -d --sport --dport`는 original 튜플로 매칭하므로 OK다.
- 개선(선택): 수만 건 이상에서는 `conntrack -C`로 먼저 개수를 확인하고, 필터(`-s`/`-d`/`-p`)를 서버 측에서 적용한다. 장기적으로는 `-o xml` 파싱(실측으로 스키마 확인)이나 ctnetlink가 더 견고하다.

### 8.3 로그 / Lab

**F-11 [OK · 주의] `net.netfilter.nf_log_all_netns=1`**
- kernel 문서: "By default, only init_net namespace can log packets … to prevent containers from flooding host kernel log"이고 "This variable is only accessible from init_net"이다. FAC는 호스트(ns=None)에서 설정하므로 OK다.
- 주의: 호스트의 모든 컨테이너/netns 로그가 커널 로그로 흐른다. `lab.destroy()`에서 원래 값으로 복원하고(설정 전 값을 저장), 장기적으로는 ulogd2(NFLOG)로 전환해 이 sysctl이 필요 없게 한다.

### 8.4 QoS / tc (`compiler/services.py: tc_commands`)

**F-16 [수정 필요 · 하] 최초 적용 시 `tc qdisc del dev X root`가 실패함**
- 실측: `Error: Cannot delete qdisc with handle of zero.`, rc=2. 이 결과를 실패로 처리하면 적용이 중단된다.
- 수정안: 이 명령만 실패를 무시(benign)한다. 또는 `["tc","qdisc","replace","dev",dev,"root","handle","1:","htb","default","99"]`로 바꿔 del 단계를 없앤다. 단, replace는 같은 handle을 가진 기존 클래스와 필터를 남길 수 있으므로 del+add를 유지하고 오류를 무시하는 쪽이 명확하다.

**F-17 [수정 필요 · 하] 포트 범위를 건너뜀**
- 주석에는 "flower supports ranges on newer kernels only"라고 되어 있다. 그러나 iproute2 6.1(noble) man에는 `dst_port { MASKED_NUMBER | MIN_VALUE-MAX_VALUE }`가 명시되어 있고, 커널 6.8도 지원한다.
- 수정안: `if "-" in p: continue`를 삭제하고 `"dst_port", p`(예: `8000-8080`)를 그대로 전달한다. `ip_proto`가 먼저 와야 하는 조건은 이미 충족한다.

**F-18 [수정 필요 · 하] IPv6 트래픽이 분류되지 않음**
- 필터가 `protocol ip`만 있어서 IPv6는 모두 default 1:99로 간다.
- 수정안: 같은 필터를 `"protocol","ipv6","prio","2"`로 하나 더 생성한다. 또는 nft `postrouting` mangle 체인에서 `meta priority set 1:<cls>`로 분류해 inet 패밀리로 함께 처리한다(실측으로 문법 확인).

**F-19 [주의] HTB quantum 경고**
- 실측: `rate 100mbit` 클래스에서 `quantum of class 10001 is big. Consider r2q change.` 경고가 났다. 동작은 하지만 공정성이 떨어진다.
- 수정안: 클래스마다 `quantum`을 명시한다. 예: `max(1514, min(int(rate_bps/8/10), 200000))`. 또는 루트에 `r2q`를 대역폭에 맞게 지정한다(man: quantum을 명시하면 r2q는 무시).

**F-20 [주의] classid minor가 16진수이고 rate 합계를 검증하지 않음**
- `default 99`는 0x99로 해석된다(실측). FAC는 classid도 같은 문자열을 쓰므로 일관성은 OK다. 그러나 클래스가 90개 이상이면 `1:99`와 충돌하고, `1:10`~`1:1f` 같은 해석이 교육 자료와 혼동될 수 있다.
- 추가로 Σ rate(클래스 합 + default 1 mbit)가 `bandwidth_mbit`을 초과해도 검증하지 않는다.
- 수정안: 클래스 수를 89개 이하로 제한하고, 합계를 검증해 경고한다. GUI에 "tc의 minor ID는 16진수"라는 교육 노트를 붙인다.

**F-21 [주의] egress 전용**
- WAN egress HTB는 업로드만 셰이핑한다. 다운로드는 LAN 인터페이스 egress에서 셰이핑하거나 IFB(`ingress` + `mirred egress redirect dev ifb0`)를 쓴다. 단순 모드로는 `cake bandwidth Xmbit nat`(egress)와 `cake ... ingress`(IFB)를 제공한다.
- `bandwidth_mbit`은 실제 회선의 85~95%로 설정하라는 GUI 안내가 필요하다.

**F-22 [주의] `tc -j class show`가 JSON을 출력하지 않음 (iproute2 6.1, HTB)**
- 실측에서 텍스트로 출력됐다. 반면 `tc -s -j qdisc show`는 JSON(`bytes`, `packets`, `drops`, `overlimits`, `backlog`, `qlen`)을 정상 출력했다.
- 클래스별 통계는 `tc -s class show` 텍스트를 파싱하거나 qdisc(fq_codel 리프) 통계로 대체한다.

### 8.5 DNS 필터 (`dnsmasq_conf`)

**F-23 [OK] `address=/domain/`**
- man: 주소 없이 쓰면 NXDOMAIN이고, 하위 도메인까지 차단된다. 코드 주석과 일치한다.
- `no-resolv` + `server=`, `interface=` + `bind-dynamic` 조합도 man과 일치한다. lo가 자동으로 추가되지만 bind-dynamic이 개별 주소에 바인드하므로 systemd-resolved(127.0.0.53)와 충돌하지 않는다.

**F-24 [수정 필요 · 중] 우회 방지와 운영 옵션**
- (a) **우회**: LAN 클라이언트가 8.8.8.8:53, DoT(853), DoH로 직접 질의하면 필터를 우회한다. 수정안(문법은 실측 확인):
  ```
  chain prerouting { ... iifname { "ens34", "ens35" } meta l4proto { tcp, udp } th dport 53 counter redirect to :53 comment "fac:sys:dns-force" }
  # forward 체인 앞부분:
  iifname { "ens34", "ens35" } tcp dport 853 counter reject comment "fac:sys:dot-block"
  ```
  - DoH는 포트로 막을 수 없다. 알려진 DoH 도메인을 차단목록에 넣거나, Suricata `tls.sni` 규칙으로 보완한다.
- (b) `log-queries`는 syslog/journald를 범람시킨다. `log-facility=/var/log/fac/dnsmasq.log`와 logrotate를 추가한다.
- (c) 권장 옵션 `domain-needed`, `bogus-priv`(사설 역방향 질의를 업스트림으로 보내지 않음)를 추가한다.
- (d) 불일치: nft input의 `fac:sys:dns-dhcp`는 role이 `mgmt`인 존도 허용한다. 그러나 dnsmasq의 `interface=`에는 lan/dmz/guest만 들어가므로 둘을 맞춰야 한다.
- (e) 패키지: Ubuntu는 `dnsmasq`(universe)를 설치해야 systemd 서비스가 생긴다. FAC 설정 파일은 `/etc/dnsmasq.d/fac.conf`에 두고 `systemctl restart dnsmasq`로 반영한다. 현재는 미리보기만 하는 것으로 보인다(`app.py` 267-270행).

### 8.6 WireGuard (`wireguard_conf`, `wireguard_commands`)

**F-26 [OK] `wg setconf`용 설정에 `Address`를 넣지 않고 `ip address replace`로 분리한 것**
- Quick Start 절차(`ip link add … type wireguard` → `wg setconf` → `ip link set up`)와 일치한다. `#` 주석은 wg 파서가 허용한다.

**F-25 [수정 필요 · 중]**
- (a) 개인키가 없을 때 `PrivateKey = <generate with: wg genkey>` 자리표시자를 출력하므로 `wg setconf`가 실패한다. 적용 경로에서는 키가 없으면 `wg genkey`로 생성하고(umask 077) 저장하며 공개키만 GUI에 노출한다. 설정 파일 권한은 0600이다.
- (b) `ip link add wg0 type wireguard`는 재적용 시 "File exists"로 실패한다. network.py처럼 benign으로 처리하거나 `ip link show wg0`를 먼저 확인한다.
- (c) wg0이 어떤 존에도 속하지 않으면 forward 정책(iifname 기반)에 매칭되지 않아 VPN 트래픽이 default drop된다. WireGuard를 켜면 `VPN` 존(role `vpn`)을 자동 생성하거나, 존이 없을 때 컴파일 경고를 띄운다.
- (d) 서버 측 피어의 AllowedIPs가 겹치는지(/32 권장) 검증한다.

### 8.7 Suricata 연동 (`suricata_nfq_snippet`, `engine/ids.py`)

**F-03 [수정 필요 · 중] Ubuntu 패키지의 systemd unit이 IDS(af-packet) 모드로 기동됨**
- 패키지 실측: `ExecStart=/usr/bin/suricata -D --af-packet -c /etc/suricata/suricata.yaml --pidfile /run/suricata.pid`. `/etc/default/suricata`의 `LISTENMODE=nfqueue`는 systemd unit이 쓰지 않는다.
- 수정안: drop-in `/etc/systemd/system/suricata.service.d/fac-nfq.conf`를 만든다.
  ```
  [Service]
  ExecStart=
  ExecStart=/usr/bin/suricata -D -q 0 -c /etc/suricata/suricata.yaml --pidfile /run/suricata.pid
  ```
  - 이어서 `systemctl daemon-reload && systemctl restart suricata`를 실행한다. snippet의 "start:" 안내도 이 방식으로 바꾼다.

**F-04 [수정 필요 · 중] Suricata 7 exception-policy와 midstream이 fail-open 의도와 충돌함**
- 기본값은 `exception-policy: auto`이고, IPS 모드에서는 drop-flow(fail-close)다. `stream.midstream: false`이면 midstream 정책 auto가 drop-flow로 해석된다. 따라서 Suricata를 재시작하거나 리로드하면 **기존 established 연결이 모두 끊긴다**. memcap 초과 시에도 drop한다.
- 수정안: snippet에 fail-open 모드용 설정을 추가한다.
  ```yaml
  exception-policy: ignore       # ips_fail_open=yes 일 때 (fail-close 원하면 auto 유지)
  stream:
    midstream: true              # 재시작 후 기존 연결 픽업 (midstream-policy auto → ignore)
  ```
  - GUI 교육 노트에 "fail-open과 fail-close의 트레이드오프"를 설명한다.

**F-05 [OK · 명확화] `nfq: mode: accept`, `fail-open: yes` 그리고 nft `bypass`**
- 세 설정 모두 유효하다. 다만 의미가 다르다. `bypass`는 리스너(Suricata 프로세스)가 없을 때 accept하는 커널 nft 옵션이고, `fail-open`은 큐가 가득 찼을 때 accept하는 NFQUEUE 플래그다. 현재 snippet 주석은 bypass만 설명하므로 fail-open의 의미를 한 줄 추가한다.
- `mode: accept`는 NF_ACCEPT를 반환하므로 FAC의 별도 `ips` 체인(F-01) 뒤에 있는 postrouting(SNAT)도 정상 통과한다.

**F-34 [OK · 주의] EVE 파싱**
- `event_type == "alert"`, `alert.{action,signature_id,signature,category,severity}`, `src_ip`/`dest_ip`/`app_proto` 필드명이 EVE 형식 문서와 일치한다. 기본 경로 `/var/log/suricata/eve.json`도 패키지 기본값(`filename: eve.json`, default-log-dir)과 일치한다. `pgrep -x Suricata-Main`(메인 스레드 이름)도 유효하다.
- 주의
  - (1) 설치 직후에는 규칙 파일이 없다(`/var/lib/suricata/rules/suricata.rules`). `suricata-update` 실행 여부를 status에 포함한다.
  - (2) ET Open 규칙은 대부분 `alert`라서 inline이어도 차단하지 않는다(`alert.action: "allowed"`). 차단하려면 `/etc/suricata/drop.conf`(suricata-update)로 카테고리를 drop으로 전환해야 한다는 안내가 필요하다.
  - (3) EVE `drop` 이벤트(`event_type: drop`)와 `stats`도 수집하면 IPS 효과를 시각화할 수 있다.

### 8.8 패킷 캡처 (`engine/capture.py`)

**F-27 [OK · 주의] tcpdump 캡처**
- `timeout`, `-c`, `-w *.pcap`, BPF 화이트리스트 정규식, 인터페이스 이름 검증이 모두 적절하다. `.pcap` 확장자는 Ubuntu AppArmor 프로파일의 허용 패턴과 일치한다(실측 확인).
- 주의: tcpdump가 `tcpdump` 사용자로 권한을 내리므로 생성된 파일의 소유자는 `tcpdump`다(실측). 이후 FAC(root)가 읽고 삭제하는 데는 문제가 없다. 다만 `-C`/`-G`/`-W` 회전 옵션을 추가할 경우 캡처 디렉터리를 `tcpdump` 사용자가 쓸 수 있어야 한다. 또는 `-Z root`를 명시한다.
- 캡처 디렉터리 용량 제한(파일 수, 총 크기)도 필요하다.

### 8.9 iproute2 (`engine/network.py`)

**F-33 [OK · 주의]**
- `ip -j -d addr`, `ip -j route show table all`, `ip route replace … proto 250`, `ip route flush proto 250`은 모두 문서대로 동작한다. 숫자 프로토콜 ID라서 `/etc/iproute2/rt_protos` 등록 없이도 동작한다. 등록하면 `ip route` 출력에 `proto fac`으로 표시되는 교육 효과가 있다.
- 주의: Ubuntu 서버는 netplan/systemd-networkd가 같은 NIC를 관리하므로 링크가 재구성될 때 FAC 주소가 사라지거나 중복될 수 있다. FAC 관리 인터페이스는 netplan에서 제외(`optional: true`, 주소 미설정)하도록 설치 가이드에 명시한다.
- `ip route flush proto 250`은 main 테이블만 대상이다. 이후 정책 라우팅(`table N`)을 도입하면 `table all`을 고려해야 한다.

### 8.10 요약표

| ID | 영역 | 판정 | 한 줄 요약 |
|---|---|---|---|
| F-01 | nft/IPS | **수정 필요(치명)** | established 우선 accept로 Suricata가 첫 패킷만 봄. ct mark + `ips` 체인(prio filter+10)으로 변경 |
| F-02 | nft/IPS | **수정 필요** | nft_queue 모듈 부재 시 전체 apply 실패. 사전 점검과 IPS 비활성화 |
| F-03 | Suricata | **수정 필요** | Ubuntu unit이 `--af-packet`. systemd drop-in으로 `-q N` |
| F-04 | Suricata | **수정 필요** | exception-policy auto(drop-flow), midstream false. fail-open 모드용 설정 추가 |
| F-05 | Suricata | OK(명확화) | bypass와 fail-open 의미 차이를 주석에 추가 |
| F-06 | nft NAT | OK | inet NAT(5.2 이상), `dnat ip to` 정상. 선택적으로 `meta nfproto ipv4` 추가 |
| F-07 | nft | OK/주의 | 원자 교체 idiom 정상. 적용 시 카운터 리셋 |
| F-08 | nft | OK | `nft -c` 커널 dry-run |
| F-09 | nft | OK | comment ↔ JSON 카운터 매핑 |
| F-10 | nft log | **수정 필요** | 로그 rate limit 없음. `limit … log` 규칙을 분리 |
| F-11 | Lab | OK/주의 | nf_log_all_netns 사용 정상. destroy 시 복원, 이후 NFLOG 전환 |
| F-12 | nft input | **수정 필요(보안)** | mgmt_zone=any이면 22/8443이 WAN에 노출 |
| F-13 | conntrack | **수정 필요** | `-L` 기본 IPv4. `-f ipv4`와 `-f ipv6` 두 번 조회 |
| F-14 | conntrack | **수정 필요** | nf_conntrack_acct=0. sysctl.d, modules-load, Lab netns에 설정 |
| F-15 | conntrack | OK | extended 파싱과 -D 정상 |
| F-16 | tc | **수정 필요** | 최초 `qdisc del root`가 rc=2. 무시 처리 |
| F-17 | tc | **수정 필요** | flower 포트 범위 지원. skip 제거 |
| F-18 | tc | **수정 필요** | IPv6 미분류. `protocol ipv6` 필터 추가 또는 nft `meta priority` |
| F-19 | tc | 주의 | HTB quantum 경고. 클래스별 quantum 지정 |
| F-20 | tc | 주의 | minor ID 16진수, rate 합계 미검증 |
| F-21 | tc | 주의 | egress 전용. IFB/cake ingress 안내 |
| F-22 | tc | 주의 | `tc -j class` HTB JSON 미지원. qdisc JSON 또는 텍스트 파싱 |
| F-23 | dnsmasq | OK | `address=/d/` = NXDOMAIN(하위 포함) |
| F-24 | dnsmasq | **수정 필요** | DNS 우회 방지(redirect/853), log-facility, domain-needed/bogus-priv, 인터페이스 불일치 |
| F-25 | WireGuard | **수정 필요** | 자리표시자 키, link add 재적용 오류, wg0 존 부재 |
| F-26 | WireGuard | OK | setconf와 Address 분리 |
| F-27 | tcpdump | OK/주의 | 권한 하향(tcpdump 사용자), AppArmor `.pcap` OK |
| F-28 | nft | 주의 | 타 테이블(ufw/docker)의 drop이 최종 |
| F-29 | sysctl | **수정 필요** | ip_forward 비영속, IPv6 forwarding 없음 |
| F-30 | apply | 주의 | 롤백 범위가 nft뿐 |
| F-31 | nft | OK | DNAT 후 forward 매칭 정상 |
| F-32 | nft | OK | `reject with icmpx admin-prohibited` 유효 |
| F-33 | iproute2 | OK/주의 | netplan 충돌 주의 |
| F-34 | Suricata EVE | OK/주의 | 규칙 미설치, alert만 있어 차단 안 됨 |

---

## 9. 권장 시스템 설정 (설치 스크립트용)

```ini
# /etc/modules-load.d/fac.conf
nf_conntrack
nft_queue
nfnetlink_queue

# /etc/sysctl.d/90-fac.conf
net.ipv4.ip_forward = 1
# IPv6 정책 사용 시
net.ipv6.conf.all.forwarding = 1
net.netfilter.nf_conntrack_acct = 1
net.netfilter.nf_conntrack_timestamp = 1
# 메모리 4GB VM 기준 예시 (기본값은 buckets와 동일)
net.netfilter.nf_conntrack_max = 262144
# Lab(netns)에서 nft log 사용 시에만. NFLOG(ulogd2)로 전환하면 불필요
# net.netfilter.nf_log_all_netns = 1
```

- 위 sysctl은 **netns마다 별도**다. Lab의 `fac-fw` netns에는 `ip netns exec fac-fw sysctl -w ...`로 따로 적용한다(`nf_log_all_netns`는 init_net 전용).
- 최소 VM 사양
  - Core만: 2 vCPU, 2 GB RAM, 20 GB 디스크
  - Suricata 포함: 2~4 vCPU, 4~6 GB RAM
  - Zeek/ntopng 추가: 8 GB RAM 이상
  - NIC: vmxnet3 3개(ens33/34/35)

---

## 10. 참고 문헌 (접근일: 2026-12-05)

### nftables / netfilter
1. nftables wiki — Atomic rule replacement: https://wiki.nftables.org/wiki-nftables/index.php/Atomic_rule_replacement
2. nftables wiki — Performing Network Address Translation (NAT): https://wiki.nftables.org/wiki-nftables/index.php/Performing_Network_Address_Translation_(NAT)
3. nftables wiki — Netfilter hooks: https://wiki.nftables.org/wiki-nftables/index.php/Netfilter_hooks
4. nftables wiki — Configuring chains (Base chain priority): https://wiki.nftables.org/wiki-nftables/index.php/Configuring_chains#Base_chain_priority
5. nftables wiki — Queueing to userspace: https://wiki.nftables.org/wiki-nftables/index.php/Queueing_to_userspace
6. nftables wiki — Logging traffic: https://wiki.nftables.org/wiki-nftables/index.php/Logging_traffic
7. nftables wiki — Flowtables: https://wiki.nftables.org/wiki-nftables/index.php/Flowtables
8. nftables wiki — Connection Tracking System: https://wiki.nftables.org/wiki-nftables/index.php/Connection_Tracking_System
9. nftables wiki — Counters: https://wiki.nftables.org/wiki-nftables/index.php/Counters
10. nft(8) man page (netfilter.org): https://www.netfilter.org/projects/nftables/manpage.html
11. netfilter.org nftables project: https://netfilter.org/projects/nftables/

### conntrack / kernel
12. conntrack(8) — netfilter.org: https://netfilter.org/projects/conntrack-tools/conntrack-manpage.html
13. conntrack(8) — Ubuntu noble manpage: https://manpages.ubuntu.com/manpages/noble/man8/conntrack.8.html
14. Linux kernel — Netfilter Conntrack Sysfs variables: https://docs.kernel.org/networking/nf_conntrack-sysctl.html
15. Linux kernel — Netfilter Sysfs variables (nf_log_all_netns): https://docs.kernel.org/networking/netfilter-sysctl.html

### iproute2 / tc
16. tc-flower(8) — Ubuntu noble: https://manpages.ubuntu.com/manpages/noble/man8/tc-flower.8.html
17. tc-flower(8) — man7.org: https://man7.org/linux/man-pages/man8/tc-flower.8.html
18. tc-htb(8) — man7.org: https://man7.org/linux/man-pages/man8/tc-htb.8.html
19. tc-cake(8) — man7.org: https://www.man7.org/linux/man-pages/man8/tc-cake.8.html
20. tc(8) — man7.org: https://man7.org/linux/man-pages/man8/tc.8.html
21. tc-mirred(8) — man7.org: https://man7.org/linux/man-pages/man8/tc-mirred.8.html
22. LARTC HOWTO: https://www.lartc.org/lartc.html
23. LARTC HTB manpage: https://lartc.org/manpages/tc-htb.html
24. TLDP Traffic Control HOWTO — Classful qdiscs: https://tldp.org/HOWTO/Traffic-Control-HOWTO/classful-qdiscs.html

### Suricata / ET
25. Suricata — Setting up IPS/inline for Linux: https://docs.suricata.io/en/latest/ips/setting-up-ipsinline-for-linux.html
26. Suricata — Exception Policies: https://docs.suricata.io/en/latest/configuration/exception-policies.html
27. Suricata — suricata.yaml (6.0.20, NFQ 모드 설명): https://docs.suricata.io/en/suricata-6.0.20/configuration/suricata-yaml.html
28. Suricata — suricata.yaml (latest): https://docs.suricata.io/en/latest/configuration/suricata-yaml.html
29. Suricata — Eve JSON Output: https://docs.suricata.io/en/latest/output/eve/eve-json-output.html
30. Suricata — Eve JSON Format: https://docs.suricata.io/en/latest/output/eve/eve-json-format.html
31. Suricata — Licenses: https://docs.suricata.io/en/latest/_sources/licenses/index.rst.txt
32. Emerging Threats — FAQ (ET Open 라이선스): https://community.emergingthreats.net/t/frequently-asked-questions/56
33. Emerging Threats — Licensing of third-party rules: https://community.emergingthreats.net/t/licensing-of-third-party-rules/2396

### Zeek
34. Zeek — Installing Zeek: https://docs.zeek.org/en/current/install.html
35. Zeek — Log formats: https://docs.zeek.org/en/current/log-formats.html
36. Zeek — conn.log: https://docs.zeek.org/en/current/reference/logs/conn.html
37. Zeek — Logging Framework: https://docs.zeek.org/en/master/frameworks/logging.html

### ntop (nDPI, ntopng)
38. nDPI — product page: https://www.ntop.org/products/deep-packet-inspection/ndpi/
39. nDPI — GitHub: https://github.com/ntop/nDPI
40. nDPI — README.license.md: https://github.com/ntop/nDPI/blob/dev/README.license.md
41. ntop — Announcing nDPI Dual License Change: https://www.ntop.org/announcing-ndpi-dual-license-change
42. ntopng — Available Versions & Licensing: https://www.ntop.org/guides/ntopng/versions_and_licensing.html
43. ntopng — RESTful API v2: https://www.ntop.org/guides/ntopng/api/rest/api_v2.html
44. ntopng — Documentation: https://www.ntop.org/guides/ntopng/
45. ntopng — GitHub: https://github.com/ntop/ntopng

### DNS
46. dnsmasq man page: https://thekelleys.org.uk/dnsmasq/docs/dnsmasq-man.html
47. Unbound — Response Policy Zones: https://unbound.docs.nlnetlabs.nl/en/latest/topics/filtering/rpz.html
48. Unbound — unbound.conf(5): https://unbound.docs.nlnetlabs.nl/en/latest/manpages/unbound.conf.html
49. Unbound — unbound-control(8): https://unbound.docs.nlnetlabs.nl/en/latest/manpages/unbound-control.html

### WireGuard
50. WireGuard — Quick Start: https://www.wireguard.com/quickstart/
51. wg-quick(8) — man7.org: https://man7.org/linux/man-pages/man8/wg-quick.8.html
52. WireGuard — Routing & Network Namespaces: https://www.wireguard.com/netns/

### 캡처
53. tshark(1) — wireshark.org: https://www.wireshark.org/docs/man-pages/tshark.html

### 패키지 근거
54. Ubuntu 24.04 아카이브 — `apt-cache policy` 및 각 패키지 `/usr/share/doc/<pkg>/copyright`(DEP-5), 2026-12-05 컨테이너 실측(외부 URL 없음)
