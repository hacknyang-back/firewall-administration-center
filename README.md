<p align="center"><img src="frontend/img/hacknyang-cat.svg" width="96" alt="HackNyang"></p>

# HackNyang FAC — Firewall Administration Center

**Linux 오픈소스 엔진으로 만든 독립 NGFW 관리 소프트웨어 + 직접 만지며 배우는 네트워크 보안 교육 프로그램.**
Product Design: HackNyang · 대표 색 Firewall Orange `#E87532` · v0.2.0

- **진짜로 동작**: GUI의 정책이 nftables 규칙으로 컴파일되어 커널에 원자적으로 적용됩니다. 세션은 conntrack, 인터페이스·라우트는 iproute2, 캡처는 tcpdump에서 직접 읽습니다.
- **안전한 적용**: `nft -c` 사전 검증 → 적용 → 60초 안에 확인하지 않으면 자동 롤백 → 리비전 저장.
- **보이는 원리**: 패킷 흐름 시뮬레이터, NAT 전/후 IP:포트, 정책별 실시간 적중 카운터, 모든 버튼 뒤의 실제 CLI 명령.
- **VM 한 대로 실습**: Practice Lab이 네트워크 네임스페이스로 WAN/LAN/DMZ와 서버를 만들어 실제 트래픽으로 결과를 검증합니다.
- **보안 엔진(v0.2)**: Suricata IDS/IPS와 능동 차단, 애플리케이션 제어(38개 앱), DNS 필터(dnsmasq), WireGuard VPN, QoS(tc), 인터페이스·라우팅 변경 롤백, 트래픽 분석·보고서. 모든 엔진이 같은 검증 → 적용 → 확인/자동 롤백 흐름을 탑니다.
- **보이는 네트워크(v0.2)**: 실시간 WAN/LAN/DMZ 토폴로지, 패킷 흐름과 실제 결과, NAT 변환 맵, 위협 센터와 IDS/IPS 처리 과정, 앱 트래픽 분석.
- **교육**: Easy Center(실습 30종, 엔진 실습 9종, 미션 맵·배지) + Learning Center(23개 레슨, 실시간 엔진 버튼, 애니메이션, 퀴즈, 공식 레퍼런스).
- 한국어/English, Light/Dark. 구독·유료 API 없음, 오프라인 동작.

![Dashboard](docs/screenshots/v2-dashboard-dark-ko.png)

| 위협 센터 / IDS·IPS | 앱 제어 | 교육 미션 맵 |
|---|---|---|
| ![IDS](docs/screenshots/v2-ids-light-en.png) | ![App](docs/screenshots/v2-appctrl-light-ko.png) | ![Map](docs/screenshots/edu-v2-mission-map-ko-light.png) |

## 빠른 시작 (VMware Ubuntu 24.04 / 22.04)

```bash
git clone https://github.com/hacknyang-back/firewall-administration-center.git && cd firewall-administration-center
sudo ./install.sh            # 엔진 설치 + /opt/fac + systemd(fac.service)
# 옵션: --with-all (Suricata, dnsmasq, WireGuard, TShark, nDPI) / --no-service / --dev / --uninstall
sudo /opt/fac/run.sh --doctor   # 엔진·커널 기능 점검
```
브라우저에서 `https://<VM-IP>:8443` → `admin` / `sudo cat /etc/fac/initial-admin-password`

VM 네트워크 구성과 검증 체크리스트는 [docs/USER_ACTIONS.md](docs/USER_ACTIONS.md), 새 VM으로 옮기기·백업·복원은 [docs/RESTORE.md](docs/RESTORE.md)를 보세요.

## 개발 실행

```bash
pip install -r requirements-dev.txt
sudo ./run.sh --dev          # http://127.0.0.1:8080, 로그인 없음, 데이터 ./data
sudo ./run.sh --test         # 전체 테스트 (root면 커널 통합 테스트 포함)
```
API 문서: `/api/docs` (OpenAPI).

> ⚠️ 개발 중에는 상단 **적용 대상**을 **실습 랩**으로 두세요. **호스트**로 적용하면 실행 중인 머신의 방화벽이 바뀝니다.

## 구성

| 경로 | 내용 |
|---|---|
| `backend/fac/` | FastAPI 앱, 구성 모델, nftables 컴파일러와 조각, 엔진 적용 플러그인(`appliers/`), 기능 API(`api/`), 엔진 연동(suricata, appctl, dnsfilter, vpn, qos, network, analytics …) |
| `frontend/` | 빌드 없는 ES 모듈 GUI (`js/pages` 관리 콘솔, `js/edu` 교육 영역) |
| `tests/` | 단위, 커널 통합(netns), Playwright e2e, 콘텐츠 검사 |
| `deploy/` | systemd 유닛, sysctl 설정 |
| `docs/` | 요구사항, 아키텍처, 디자인, 연구, 레퍼런스, 콘텐츠 검증, 사용자 작업, 스크린샷 |

## 문서

| 문서 | 내용 |
|---|---|
| [PROJECT_STATUS.md](PROJECT_STATUS.md) | 구현/테스트/미구현/VMware 검증 항목 |
| [CHANGELOG.md](CHANGELOG.md) | 변경 이력 |
| [CLAUDE.md](CLAUDE.md) | Claude Code로 개발을 이어가기 위한 안내 |
| [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) | 요구사항(ID·우선순위·상태) |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | 구조, 적용 파이프라인, 생성 룰셋 |
| [docs/DESIGN_GUIDE.md](docs/DESIGN_GUIDE.md) | 브랜드, 토큰, 컴포넌트, 시각화 원칙 |
| [docs/PRODUCT_RESEARCH.md](docs/PRODUCT_RESEARCH.md) | FortiGate, Arista NG Firewall, OPNsense, pfSense, Sophos Firewall, ntopng 연구 |
| [docs/ENGINE_RESEARCH.md](docs/ENGINE_RESEARCH.md) | nftables, conntrack, Suricata, Zeek, nDPI 등 엔진 연구와 선정 |
| [docs/REFERENCE_MAPPING.md](docs/REFERENCE_MAPPING.md) | 구현 ↔ 공식 문서 |
| [docs/CONTENT_VERIFICATION.md](docs/CONTENT_VERIFICATION.md) | 교육 콘텐츠 사실 검증 |
| [docs/USER_ACTIONS.md](docs/USER_ACTIONS.md) | VMware에서 직접 할 일 |
| [docs/RESTORE.md](docs/RESTORE.md) | 새 Ubuntu에서 재설치, 운영 데이터 백업·복원 |
| [docs/dev-notes/](docs/dev-notes/) | 영역별 상세 설계·검증 노트(보안 엔진, 네트워크 엔진, UI, 교육, QA) |

## 라이선스와 상표

FAC 자체 라이선스는 아직 정하지 않았습니다(USER_ACTIONS §6). 연동 엔진은 각자의 라이선스를 따르며 FAC 패키지에 포함하지 않고 배포판 패키지로 설치합니다. 언급된 제품명은 각 소유자의 상표이며 FAC는 이들과 관련이 없습니다.
