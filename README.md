<div align="center">
  <img src="docs/screenshots/readme/aegis.svg" width="120" alt="HackNyang FAC의 빨간색 마스코트 Aegis. 방패 문장과 터미널 바이저를 단 고양이 얼굴">
  <h1>HackNyang FAC</h1>
  <p><strong>Firewall Administration Center</strong></p>
  <p>Linux 커널 방화벽을 웹에서 운영하고, 정책이 실제 패킷에 남기는 결과를 직접 확인하는 보안 콘솔</p>
  <p>
    <img src="https://img.shields.io/badge/version-v0.2.1-D7263D" alt="v0.2.1">
    <img src="https://img.shields.io/badge/Ubuntu-22.04_%2F_24.04-E95420?logo=ubuntu&logoColor=white" alt="Ubuntu 22.04 / 24.04">
    <img src="https://img.shields.io/badge/Python-3.10+-3776AB?logo=python&logoColor=white" alt="Python 3.10+">
    <img src="https://img.shields.io/badge/FastAPI-REST-009688?logo=fastapi&logoColor=white" alt="FastAPI">
    <img src="https://img.shields.io/badge/nftables-table_inet_fac-B3202F" alt="nftables table inet fac">
    <img src="https://img.shields.io/badge/한국어_%2F_English-Light_%2F_Dark-E87532" alt="한국어와 영어, 라이트와 다크 테마">
  </p>
  <p><a href="#핵심-기능">핵심 기능</a> · <a href="#정책--시뮬레이션--nat">정책 흐름</a> · <a href="#화면-갤러리">화면 갤러리</a> · <a href="#교육-시스템">교육 시스템</a> · <a href="#아키텍처">아키텍처</a> · <a href="#빠른-시작">빠른 시작</a> · <a href="#버전과-검증-범위">검증 기록</a></p>
</div>

<br>

![빨간 Aegis 마스코트와 HackNyang FAC 제목 옆에 라이트 테마 한국어 대시보드와 다크 테마 영어 대시보드를 겹쳐 놓은 메인 배너](docs/screenshots/readme/hero.webp)

FAC는 존·주소·서비스 객체와 정책을 하나의 nftables 룰셋으로 컴파일해 Linux 커널에 적용합니다. 운영자는 콘솔에서 **어떤 규칙에 적중했는지**, **NAT가 주소와 포트를 어떻게 바꿨는지**, **적용 결과를 언제 확정해야 하는지** 확인할 수 있습니다. 학습자는 같은 콘솔에서 적용 대상을 **Practice Lab**으로 전환해 네임스페이스 안의 실제 트래픽으로 결과를 비교할 수 있습니다.

> [!NOTE]
> 이 README의 `docs/screenshots/readme/` 이미지는 2026-12-07 실행 중인 FAC v0.2.1 콘솔(한국어·다크 테마)을 읽기 전용으로 촬영했습니다. 촬영 시점에는 IDS/IPS, DNS 필터, VPN, QoS 엔진이 꺼져 있어 해당 화면은 빈 상태로 보입니다. 관리 인터페이스 주소와 MAC 주소는 흐리게 처리했습니다.

## 핵심 기능

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🛡️ 방화벽 정책</h3>
      존 간 허용·차단 정책을 위에서부터 평가하며, 처음 일치한 정책 하나만 적용합니다. 정책마다 nftables 적중 카운터와 로그 옵션이 붙고, <code>fac:pol:&lt;id&gt;</code> 주석으로 GUI·카운터·실습이 같은 규칙을 가리킵니다.
    </td>
    <td width="50%" valign="top">
      <h3>🔀 NAT와 세션</h3>
      DNAT(포트 포워딩)와 SNAT·마스커레이드를 편집하고, 변환 전후의 주소와 포트를 맵으로 봅니다. 세션 화면은 conntrack 테이블을 원래 방향과 응답 방향으로 나눠 보여 줍니다.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🚨 IDS / IPS와 위협 센터</h3>
      Suricata를 AF_PACKET 복사본 검사(IDS) 또는 NFQUEUE 인라인 검사(IPS)로 연결합니다. EVE 경보는 위협 센터에 모이고, 능동 대응은 nftables 차단 세트(<code>fac_block4/6</code>)에 주소를 넣습니다.
    </td>
    <td width="50%" valign="top">
      <h3>🌐 네트워크와 토폴로지</h3>
      iproute2에서 읽은 인터페이스·경로와 WAN·LAN·DMZ 토폴로지를 실시간으로 그립니다. 주소·MTU·VLAN·정적 경로 변경은 계획을 비교한 뒤 적용합니다.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🔐 WireGuard VPN · DNS 필터</h3>
      WireGuard 피어와 클라이언트 설정을 관리하고 핸드셰이크·전송량을 확인합니다. dnsmasq 기반 DNS 필터는 범주·사용자 목록 차단과 질의 로그, 도메인 테스트를 제공합니다.
    </td>
    <td width="50%" valign="top">
      <h3>⏱️ 검증 → 적용 → 자동 롤백</h3>
      모든 엔진이 같은 흐름을 탑니다. <code>nft -c</code> 등으로 검증하고 스냅샷을 만든 뒤 적용하며, 기본 60초 안에 확인하지 않으면 이전 상태로 되돌립니다. 앱 제어, QoS(tc HTB·IFB), 분석·보고서도 같은 콘솔에 있습니다.
    </td>
  </tr>
</table>

## 정책 → 시뮬레이션 → NAT

![방화벽 정책 목록, 패킷 흐름 시뮬레이터의 처리 파이프라인, DNAT·SNAT 전후 주소를 보여 주는 NAT 변환 맵을 순서대로 놓은 세 화면](docs/screenshots/readme/workflow.webp)

정책 목록에서 존 → 존 규칙과 순서를 정하고, 패킷 흐름 시뮬레이터에 출발지·목적지·포트를 넣어 **수신 → 연결 추적 → DNAT → 라우팅 → 필터 → SNAT → 송신** 단계별 판정을 미리 봅니다. 위 예시는 WAN에서 `203.0.113.1:80`으로 들어온 패킷이 DNAT 규칙 #100으로 DMZ 웹 서버 주소로 바뀌는 과정과, 그 결과 forward 단계에서 어떤 정책을 만나는지를 보여 줍니다. NAT 변환 맵은 규칙마다 변환 전후의 출발지·목적지를 나란히 표시합니다. Practice Lab을 대상으로 하면 같은 패킷을 실제로 보내 예측과 비교할 수 있습니다.

## 화면 갤러리

### 운영 한눈에

| 대시보드 | 네트워크 토폴로지 |
| --- | --- |
| [![처리량, 활성 세션, 차단 패킷, 보안 엔진 상태, 실시간 토폴로지, 위협 스트림을 한 화면에 모은 대시보드](docs/screenshots/readme/dashboard.webp)](docs/screenshots/readme/dashboard.webp) | [![FAC 방화벽을 중심으로 WAN·LAN·DMZ 존과 인터페이스별 처리량, 존 간 세션 매트릭스를 그린 네트워크 토폴로지](docs/screenshots/readme/topology.webp)](docs/screenshots/readme/topology.webp) |

### 정책과 NAT

| 방화벽 정책 | NAT 변환 맵 |
| --- | --- |
| [![순서, 출발·도착 존, 주소, 서비스, 동작, 로그, 적중 카운터가 있는 방화벽 정책 목록](docs/screenshots/readme/policies.webp)](docs/screenshots/readme/policies.webp) | [![Publish-Web DNAT와 Outbound-Masquerade 규칙의 변환 전후 주소를 보여 주는 NAT 화면](docs/screenshots/readme/nat.webp)](docs/screenshots/readme/nat.webp) |

### 보안 서비스

| IDS / IPS | DNS 필터 | WireGuard VPN |
| --- | --- | --- |
| [![수집·디코드·탐지·경보·대응·차단 집행 단계와 IDS 복사본 검사, IPS 인라인 검사 구조를 보여 주는 IDS/IPS 화면](docs/screenshots/readme/ids.webp)](docs/screenshots/readme/ids.webp) | [![dnsmasq 상태, 질의·차단 통계, 질의 로그와 도메인 테스트가 있는 DNS 필터 화면](docs/screenshots/readme/dns.webp)](docs/screenshots/readme/dns.webp) | [![WireGuard 서버 상태, 피어 수, 송수신량과 터널 지도가 있는 VPN 화면](docs/screenshots/readme/vpn.webp)](docs/screenshots/readme/vpn.webp) |

| 패킷 흐름 시뮬레이터 | 보고서 |
| --- | --- |
| [![패킷 입력과 처리 파이프라인, forward 정책 평가, NAT 전후 주소를 보여 주는 시뮬레이터](docs/screenshots/readme/simulator.webp)](docs/screenshots/readme/simulator.webp) | [![기간별 전송량, 최대 수신, 평균 세션, 처리량 그래프와 상위 항목을 보여 주는 보고서](docs/screenshots/readme/reports.webp)](docs/screenshots/readme/reports.webp) |

<details>
<summary>기존 개발·실습 환경에서 촬영한 화면 더 보기 (위협 센터, 앱 제어, QoS, 적용 확인 타이머)</summary>
<br>

| 위협 센터 | 앱 제어 |
| --- | --- |
| [![최근 이벤트와 심각도별 탐지 추이를 표시하는 위협 센터](docs/screenshots/v2-threats-dark-ko.png)](docs/screenshots/v2-threats-dark-ko.png) | [![앱 카탈로그와 허용·모니터·차단 정책을 구성하는 앱 제어](docs/screenshots/v2-appctrl-light-ko.png)](docs/screenshots/v2-appctrl-light-ko.png) |

| QoS | 적용 확인 타이머 |
| --- | --- |
| [![tc HTB 클래스별 대역폭과 통계를 보여 주는 QoS](docs/screenshots/v2-qos-light-ko.png)](docs/screenshots/v2-qos-light-ko.png) | [![엔진별 적용 결과와 변경 확정 타이머를 보여 주는 화면](docs/screenshots/v2-apply-countdown-dark-ko.png)](docs/screenshots/v2-apply-countdown-dark-ko.png) |

</details>

## 교육 시스템

| 영역 | 학습 흐름 |
| --- | --- |
| **Easy Center** | 미션 맵에서 **30개 실습**을 고르고, 결과를 예측한 뒤 실행·검증합니다. 이 중 **9개**는 IDS, DNS, VPN, QoS, 자동 롤백 등 엔진 및 운영 실습입니다. |
| **Learning Center** | **23개 레슨**에서 패킷 흐름, DNS, TLS SNI 등 개념을 애니메이션·퀴즈로 익힙니다. 지원 레슨에서는 엔진을 직접 조작하고 공식 레퍼런스를 확인할 수 있습니다. |
| **Practice Lab** | 한 VM 안의 Linux 네트워크 네임스페이스로 WAN·LAN·DMZ와 테스트 서버를 구성합니다. 접속 결과와 서버가 본 출발지 주소를 확인하며 정책·NAT의 효과를 검증합니다. |

| Easy Center · 미션 맵 | Learning Center · 레슨 목록 |
| --- | --- |
| [![방화벽 기초, NAT, 상태와 세션, 응용 계층 트랙으로 나뉜 Easy Center 미션 맵](docs/screenshots/readme/easy.webp)](docs/screenshots/readme/easy.webp) | [![네트워크 기초, 방화벽의 핵심, 보안 서비스, 운영과 분석 분야의 레슨을 고르는 Learning Center](docs/screenshots/readme/learn.webp)](docs/screenshots/readme/learn.webp) |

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
  <img src="docs/screenshots/readme/aegis.svg" width="40" alt=""><br><sub>Aegis가 지키는 HackNyang FAC · Product design by HackNyang</sub>
</div>
