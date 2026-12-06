<div align="center">
  <img src="frontend/img/hacknyang-cat.svg" width="88" alt="HackNyang FAC 로고">
  <h1>HackNyang FAC</h1>
  <p><strong>Firewall Administration Center</strong></p>
  <p>Linux 방화벽을 웹에서 운영하고, 정책이 실제 패킷에 미치는 영향을 실습하는 콘솔</p>
  <p><code>v0.2.1</code> · Linux · 한국어 / English · Light / Dark</p>
  <p><a href="#주요-기능">주요 기능</a> · <a href="#교육-시스템">교육 시스템</a> · <a href="#아키텍처">아키텍처</a> · <a href="#빠른-시작">빠른 시작</a> · <a href="#버전과-검증-범위">검증 기록</a></p>
</div>

![한국어 다크 테마의 FAC 대시보드. 처리량, 세션, WAN·LAN·DMZ 토폴로지와 최근 이벤트를 한 화면에 표시한다.](docs/screenshots/v2-dashboard-dark-ko.png)

*저장소에 보관된 FAC 대시보드 캡처. 아래 화면도 기존 개발·실습 환경에서 촬영했습니다.*

FAC는 존·주소·서비스 객체와 정책을 하나의 nftables 룰셋으로 컴파일해 Linux 커널에 적용합니다. 운영자는 콘솔에서 **어떤 규칙에 적중했는지**, **NAT가 주소와 포트를 어떻게 바꿨는지**, **적용 결과를 언제 확정해야 하는지** 확인할 수 있습니다. 학습자는 같은 콘솔에서 적용 대상을 **Practice Lab**으로 전환해 네임스페이스 안의 실제 트래픽으로 결과를 비교할 수 있습니다.

## 주요 기능

### 정책과 패킷 흐름

존 간 접근 정책과 SNAT·DNAT를 편집하고, 정책별 적중 카운터와 conntrack 세션으로 결과를 확인합니다. 패킷 흐름 시뮬레이터는 새 연결이 거칠 NAT와 정책 판정을 보여줍니다. Practice Lab의 프로브와 패킷 캡처로 예측을 실제 결과와 비교할 수 있습니다.

| 실시간 토폴로지 | NAT 변환 맵 |
| --- | --- |
| [![WAN·LAN·DMZ 연결과 인터페이스 상태를 표시하는 FAC 토폴로지](docs/screenshots/v2-topology-dark-en.png)](docs/screenshots/v2-topology-dark-en.png) | [![DNAT·SNAT 적용 전후의 주소와 포트를 표시하는 NAT 변환 맵](docs/screenshots/v2-nat-light-en.png)](docs/screenshots/v2-nat-light-en.png) |

### 위협 탐지와 트래픽 제어

위협 센터는 Suricata EVE 이벤트와 탐지 추이를 집계합니다. IDS의 경보는 nftables 능동 차단에 연결할 수 있으며, 커널이 NFQUEUE를 지원하면 인라인 IPS를 구성할 수 있습니다. 능동 차단은 탐지 후 동작합니다.

[![최근 이벤트와 심각도별 탐지 추이를 표시하는 위협 센터](docs/screenshots/v2-threats-dark-ko.png)](docs/screenshots/v2-threats-dark-ko.png)

| 기능 | 콘솔에서 할 수 있는 일 |
| --- | --- |
| [IDS / IPS](docs/screenshots/v2-ids-light-en.png) | 탐지 모드, 로컬·ET Open 룰, SID별 적용 상태와 차단 목록을 관리합니다. |
| [앱 제어](docs/screenshots/v2-appctrl-light-ko.png) | 38개 앱 카탈로그에서 허용·모니터·차단 정책을 구성합니다. 식별은 IP·포트, TLS SNI, HTTP Host, 지원 환경의 DNS 학습을 사용합니다. |
| [DNS 필터](docs/screenshots/v2-dns-light-ko.png) | dnsmasq에서 범주·사용자 목록을 적용하고 질의 통계와 차단 내역을 확인합니다. |
| [WireGuard VPN](docs/screenshots/v2-vpn-dark-en.png) | 피어를 관리하고 클라이언트 설정, 핸드셰이크와 전송량을 확인합니다. |
| [QoS](docs/screenshots/v2-qos-light-ko.png) | Linux `tc`의 HTB와 IFB로 송수신 대역폭을 제어하고 클래스별 통계를 봅니다. |
| [인터페이스·라우팅](docs/screenshots/v2-routes-plan-dark-ko.png) | 주소·MTU·VLAN·정적 경로 변경 계획을 검토하고 적용합니다. |
| [분석·보고서](docs/screenshots/v2-reports-dark-ko.png) | 기간별 트래픽, 상위 항목, 위협 이벤트를 살펴보고 JSON·인쇄용 HTML·CSV 보고서를 내보냅니다. |

### 검증, 적용, 자동 롤백

후보 구성을 검증하고 엔진별 스냅샷을 만든 뒤 적용합니다. nftables 룰셋은 `nft -c`로 검사한 뒤 원자적으로 교체합니다. 화면에 엔진별 결과와 확인 타이머가 표시됩니다. 기본 60초 안에 확인하면 구성 리비전을 저장하고, 시간이 지나면 스냅샷으로 복구합니다.

[![엔진별 적용 결과와 변경 확정 타이머를 보여주는 화면](docs/screenshots/v2-apply-countdown-dark-ko.png)](docs/screenshots/v2-apply-countdown-dark-ko.png)

## 교육 시스템

| 영역 | 학습 흐름 |
| --- | --- |
| **Easy Center** | 미션 맵에서 **30개 실습**을 고르고, 결과를 예측한 뒤 실행·검증합니다. 이 중 **9개**는 IDS, DNS, VPN, QoS, 자동 롤백 등 엔진 및 운영 실습입니다. |
| **Learning Center** | **23개 레슨**에서 패킷 흐름, DNS, TLS SNI 등 개념을 애니메이션·퀴즈로 익힙니다. 지원 레슨에서는 엔진을 직접 조작하고 공식 레퍼런스를 확인할 수 있습니다. |
| **Practice Lab** | 한 VM 안의 Linux 네트워크 네임스페이스로 WAN·LAN·DMZ와 테스트 서버를 구성합니다. 접속 결과와 서버가 본 출발지 주소를 확인하며 정책·NAT의 효과를 검증합니다. |

| Easy Center · 미션 맵 | Learning Center · 레슨 목록 |
| --- | --- |
| [![실습 순서와 진행 상황이 표시된 Easy Center 미션 맵](docs/screenshots/edu-v2-mission-map-ko-light.png)](docs/screenshots/edu-v2-mission-map-ko-light.png) | [![분야별 레슨을 고르는 Learning Center](docs/screenshots/edu-v2-learn-index-en-light.png)](docs/screenshots/edu-v2-learn-index-en-light.png) |

[실습 러너 화면](docs/screenshots/edu-lab-runner-en-dark.png) · [교육 콘텐츠 검증](docs/CONTENT_VERIFICATION.md)

## 아키텍처

```mermaid
flowchart TD
    UI["웹 콘솔 · 교육 센터<br/>JavaScript ES 모듈"] -->|"HTTPS · REST"| API["FastAPI<br/>세션 인증 · 구성 검증"]
    API --> APPLY["적용 관리자<br/>검증 → 스냅샷 → 적용 → 확인 또는 복구"]
    APPLY --> TARGET{"적용 대상"}
    TARGET --> HOST["Host · VM의 실제 네트워크"]
    TARGET --> LAB["Lab · 격리된 WAN / LAN / DMZ"]
    HOST --> ENGINES["nftables · iproute2 · tc<br/>Suricata · dnsmasq · WireGuard"]
    LAB --> ENGINES
    API --> STORE["후보·확정 구성 및 리비전 · JSON<br/>트래픽 샘플 · SQLite"]
```

관리 콘솔은 빌드 과정 없이 정적 ES 모듈로 제공됩니다. 백엔드는 엔진별 적용 플러그인을 통해 Linux 네트워크를 제어하며, 실시간 상태는 conntrack·iproute2·nftables 등에서 읽습니다. 분석 샘플러는 트래픽과 이벤트를 SQLite에 저장합니다. 설치형 서비스는 커널과 엔진을 관리하기 위해 root 권한으로 동작합니다. [아키텍처 상세](docs/ARCHITECTURE.md#10-v02-엔진-플러그인-구조)

## 빠른 시작

전용 VMware VM에서 시작합니다. **Ubuntu Server 22.04.5 LTS**는 v0.2.1 통합 검증 환경입니다. Ubuntu Server 24.04 LTS 구성과 WAN·LAN·DMZ 어댑터 예시는 [VM 준비 안내](docs/USER_ACTIONS.md#1-vm-준비)를 참고하세요. ET Open을 사용하는 경우 RAM 4 GB 이상을 권장합니다.

### 1. 설치와 환경 진단

```bash
git clone --branch v0.2.1 https://github.com/hacknyang-back/firewall-administration-center.git
cd firewall-administration-center
sudo ./install.sh --with-all
sudo /opt/fac/run.sh --doctor
```

`--with-all`은 Suricata, dnsmasq, WireGuard 등의 선택 엔진을 함께 설치합니다. 기본 설치 경로는 `/opt/fac`, systemd 서비스는 `fac.service`입니다. [설치 옵션과 백업·복원](docs/RESTORE.md)

### 2. 최초 로그인

브라우저에서 `https://<VM-IP>:8443`를 열고 **`admin`**으로 로그인합니다. 기본 설치는 자체 서명 인증서를 사용합니다. 새 설치에서 생성한 무작위 초기 비밀번호는 FAC VM에서 다음 명령으로 확인합니다.

```bash
sudo cat /etc/fac/initial-admin-password
```

로그인 후 **시스템 → 관리자**에서 비밀번호를 변경하고 초기 비밀번호 파일을 삭제합니다.

> [!IMPORTANT]
> 정책을 처음 적용할 때는 상단 **적용 대상 → 실습 랩**을 선택하세요. **호스트**로 적용하면 VM의 실제 방화벽과 네트워크 설정이 바뀔 수 있습니다.

## 버전과 검증 범위

**v0.2.1**은 Ubuntu 22.04 호환성과 운영 안정성을 다듬은 버전입니다. 아래는 **2026-12-06 VMware Ubuntu 22.04.5** 환경에서 기록한 결과입니다. [변경 이력](CHANGELOG.md) · [상세 검증 및 V1–V24 결과](PROJECT_STATUS.md#8-vmware-검증-기록)

| 범위 | 기록 |
| --- | --- |
| 통합 테스트 | **417 통과 · 5 건너뜀**. 반복 실행 중 보고서 테스트에서 간헐 실패 1건이 있었고 해당 모듈을 다시 실행해 통과했습니다. |
| 교육 E2E | **52 통과**. 동시 부하에서 간헐 실패한 UDP 실습은 단독 재실행에서 통과했습니다. |
| UI 감사 | **372뷰** (31개 화면 × 한/영 × Light/Dark × 화면 폭 3종). 감사 기록상 콘솔·API 오류와 가로 넘침은 0건이며, 일부 작은 라벨과 장식 기호에 대비 미달이 남았습니다. |
| 설치 및 진단 | systemd 서비스 기동과 HTTPS 로그인 확인. 사전 진단 **정상 31 · 경고 0 · 실패 0**. |
| 엔진 실측 | 격리 Lab에서 **NFQUEUE 인라인 IPS, 커널 WireGuard 터널, QoS 셰이핑, VLAN 자동 롤백**을 확인했습니다. ET Open 다운로드·룰 로드와 conntrack 10,001개 조회도 기록했습니다. |
| 미검증 범위 | 호스트 적용·자동 롤백, 재부팅 복원, 실제 인터넷 앱 제어, 호스트 DNS 필터, 휴대폰 VPN 클라이언트, 실제 VLAN 트렁크. |

검증에 사용한 Ubuntu 22.04의 dnsmasq 빌드는 `nftset`을 지원하지 않아 앱 제어의 DNS 학습이 비활성화됩니다. Suricata 6은 지원하는 프로토콜의 앱 룰만 생성합니다. [호환성 및 알려진 제한](PROJECT_STATUS.md#6-알려진-제한)

## 문서

| 문서 | 내용 |
| --- | --- |
| [VM 준비와 사용자 작업](docs/USER_ACTIONS.md) · [복원 가이드](docs/RESTORE.md) | VMware 구성, 설치 옵션, 검증 절차, 데이터 백업·복원 |
| [아키텍처](docs/ARCHITECTURE.md) · [개발 노트](docs/dev-notes/) · [개발 환경](CLAUDE.md) | 적용 관리자, 엔진 연동, UI와 교육 구조, 테스트 방법 |
| [프로젝트 상태](PROJECT_STATUS.md) · [변경 이력](CHANGELOG.md) | 구현 현황과 버전별 검증 근거 |
| [요구사항](docs/REQUIREMENTS.md) · [설계 가이드](docs/DESIGN_GUIDE.md) | 제품 범위와 UI 원칙 |
| [제품 연구](docs/PRODUCT_RESEARCH.md) · [엔진 연구](docs/ENGINE_RESEARCH.md) · [레퍼런스 매핑](docs/REFERENCE_MAPPING.md) | 설계 근거와 공식 자료 |

FAC 자체 라이선스는 미정입니다. 연동 엔진은 배포판 패키지로 설치되며 각 엔진의 라이선스를 따릅니다.

<div align="center">
  <sub>Product design by HackNyang</sub>
</div>
