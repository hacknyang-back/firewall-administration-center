# UI/UX 고도화 (2026-12-09)

기존 기능·API·보안 엔진 연동은 그대로 두고, 관리 콘솔과 교육 영역의 화면을 엔터프라이즈 보안 제품 수준으로 정리한 작업 기록입니다.
기술 스택(빌드 없는 ES 모듈 + 손으로 그린 SVG)은 유지했고, 프레임워크·CDN·외부 JS/CSS는 추가하지 않았습니다.

## 1. 개선 전 분석에서 찾은 문제

| 영역 | 문제 |
|---|---|
| 글꼴 | `Pretendard`를 지정했지만 저장소에 없어 실제로는 시스템 글꼴(Noto CJK 등)로 표시됨. 한글 글꼴이 없는 VM에서는 깨질 수 있음 |
| 사이드바 | 31개 메뉴가 항상 펼쳐져 스크롤 필요. 존·정책·IDS 아이콘이 모두 방패 모양이라 구분이 어려움 |
| 상단바 | 390–420px에서 가로 스크롤이 생기고 언어·테마 버튼이 화면 밖으로 밀림 |
| 이동 경로 | 이지/러닝 센터의 상위 분류가 "개요"로 잘못 표시됨 |
| 세션 | 커널 읽기 실패(권한 없음)를 회색 보조 문구로만 보여 주고 표에는 "추적 중인 세션이 없습니다"를 표시. 실패를 데이터 없음으로 오인하게 함 |
| 표 | 페이지 이동이 없음. 세션은 최대 800행을 한 번에 그림 |
| 상태 표시 | 제목 옆 초록 점(실시간)의 의미가 글자로 드러나지 않음. LED 안의 기호 문자가 대비 검사에서 120개 화면 경고 |
| 오류 상태 | 빈 상태와 오류 상태가 같은 고양이 그림이라 구분이 약함 |
| 드로어 | `.callout { display:flex }`가 `hidden` 속성을 이겨, 정책·객체 추가 드로어 상단에 빈 빨간 오류 상자가 항상 보임 |
| 차트 | 샘플이 적으면 처리량 차트 x축 눈금 세 개가 같은 시각으로 반복 표시 |
| 대시보드 | 같은 행 패널 높이가 제각각이라 격자가 들쭉날쭉. KPI의 글자 상태("Unapplied cha...")가 잘림 |
| 모바일 | QoS·VPN·보고서 등 인라인 `grid-template-columns`가 지정된 화면이 휴대폰에서도 2–5열로 눌림. 위협 스트림 미니 흐름의 "AF_PACKET copy" 라벨이 숫자와 겹침 |
| 교육 | 미션 맵의 RJ45 포트 그림이 작은 크기에서 빈 이미지처럼 보임. 잘못된 레슨 주소는 회색 한 줄만 표시 |

## 2. 변경 내역

### 기반
- **로컬 글꼴 번들** (`frontend/fonts/`): Pretendard Variable 1.3.9 (2.0 MB, 한글+라틴), JetBrains Mono Latin 부분집합 (40 KB). 둘 다 SIL OFL 1.1, 라이선스 전문 포함. `@font-face`는 `css/tokens.css`, 웹폰트 링크 없음.
- **상태 어휘 통일**: ok / warn / bad / info / off. 콜아웃·토스트에 상태별 왼쪽 막대와 아이콘 색을 추가해 색 면적만이 아니라 모양으로도 구분. 오류 토스트는 `role="alert"`.
- `[hidden] { display:none !important }` 전역 규칙(빈 오류 상자 버그의 근본 수정).

### 셸 (app.js, app.css)
- 사이드바 그룹 접기/펼치기(버튼 + `aria-expanded`, localStorage 저장). 현재 페이지의 그룹은 자동으로 펼침.
- 데스크톱 **아이콘 레일**(64px) 토글: 하단 버튼, 상태 저장, 모든 항목에 `title`·접근 가능한 이름 유지.
- 활성 메뉴: 주황 막대 + 주황 그라데이션 배경 + 주황 아이콘.
- 아이콘 정리: 존 = 겹친 영역, IDS/IPS = 돋보기+파형(정책의 방패와 구분).
- 상단바를 작업 묶음(적용 대상·커밋 표시기)과 환경 묶음(언어·테마·로그아웃)으로 나눔. ≤640px에서는 2줄, ≤420px에서는 커밋 표시기 문구를 숨기고 점+버튼만 표시. 가로 스크롤 제거.
- 모바일 드로어가 열리면 뒤 배경을 어둡게 처리.
- 이동 경로: 그룹 / 페이지 구분자, 교육 페이지는 "교육".

### 공용 컴포넌트
- **표 페이지 이동** (`components/table.js`): 기본 50행, 25/50/100/250 선택, "1–50 / 120" 범위 표시, 이전/다음. 검색·정렬·필터 시 1페이지로, 실시간 `update()`는 현재 페이지 유지. 25행 이하면 이동 도구를 숨김. footer가 없는 내장 표는 기존처럼 전체 표시.
- **페이지 헤더**: 실시간 점 → 글자가 있는 `실시간 / Live` 배지(설명 툴팁). 배지는 `<h1>` 밖에 두어 제목의 접근 가능한 이름을 바꾸지 않음.
- **오류 상태**: 고양이 + 빨간 경고 배지, 제목 빨강, 오류 원문은 고정폭 상자. `role="alert"`.
- KPI: 글자 상태는 작은 크기로 줄바꿈(잘림 없음), 휴대폰에서 2열.
- 휴대폰 터치 영역: 버튼 36px, 작은 버튼 32px, 아이콘 버튼 36px.

### 화면별
- 세션: 커널 읽기 실패 시 경고 콜아웃(원인 원문 표시)을 띄우고 빈 표를 숨김. 실제 데이터가 있을 때는 기존과 동일.
- 대시보드: 같은 행 패널 높이 정렬, 처리량 차트 x축 중복 라벨 제거, 미니 흐름 라벨 겹침 수정.
- 모든 페이지: ≤760px에서 페이지 그리드 1열.
- 대비: 누락 인터페이스 태그, NAT 화살표, 미니 흐름 라벨, 이동 경로 구분자를 WCAG 4.5:1 이상으로.

### 교육 영역
- 미션 맵 RJ45 포트에 금색 접점과 밝은 테두리를 넣어 "스위치 포트" 은유가 작은 크기에서도 읽히게 함.
- 잘못된 레슨/실습 주소: 회색 한 줄 → 경고 알림(색인은 그대로 아래에 표시).

## 3. 개선 전후 캡처

`before/`는 변경 전(커밋 f4c186f), `after/`는 변경 후. 같은 데이터·같은 조건(비 root 개발 서버, 대상 = 호스트)에서 촬영했습니다.

| 화면 | 전 | 후 |
|---|---|---|
| 대시보드 (ko, light, 1440) | ![](before/dashboard-ko-light-desktop.png) | ![](after/dashboard-ko-light-desktop.png) |
| 대시보드 (en, dark, 1440) | ![](before/dashboard-en-dark-desktop.png) | ![](after/dashboard-en-dark-desktop.png) |
| 방화벽 정책 (en, dark) | ![](before/policies-en-dark-desktop.png) | ![](after/policies-en-dark-desktop.png) |
| 세션 (ko, light) | ![](before/sessions-ko-light-desktop.png) | ![](after/sessions-ko-light-desktop.png) |
| IDS/IPS (ko, dark) | ![](before/ids-ko-dark-desktop.png) | ![](after/ids-ko-dark-desktop.png) |
| 위협 센터 (en, dark) | ![](before/threats-en-dark-desktop.png) | ![](after/threats-en-dark-desktop.png) |
| 이지 센터 (ko, light) | ![](before/easy-ko-light-desktop.png) | ![](after/easy-ko-light-desktop.png) |
| 러닝 센터 (en, light) | ![](before/learn-en-light-desktop.png) | ![](after/learn-en-light-desktop.png) |
| 대시보드 390px | ![](before/dashboard-ko-light-mobile.png) | ![](after/dashboard-ko-light-mobile.png) |
| 정책 390px | ![](before/policies-ko-light-mobile.png) | ![](after/policies-ko-light-mobile.png) |
| 위협 센터 390px | ![](before/threats-ko-light-mobile.png) | ![](after/threats-ko-light-mobile.png) |
| QoS 390px (dark) | ![](before/qos-ko-dark-mobile.png) | ![](after/qos-ko-dark-mobile.png) |

변경 후에만 있는 캡처: 420px(`*-420.png`), 아이콘 레일(`rail-sessions-en-dark-1440.png`), 정책 추가 드로어·명령 팔레트·적용 대화상자·모바일 메뉴 드로어(`flow-*.png`).

## 4. 검증 결과

환경: 이 개발 머신(Ubuntu, Chrome 헤드리스), **root 권한 없음**, 개발 서버 `FAC_AUTH=off`, 임시 데이터 디렉터리.

| 검사 | 변경 전 | 변경 후 |
|---|---|---|
| `tests/backend` | 145 통과, 2 실패, 50 건너뜀 | 145 통과, 2 실패, 50 건너뜀 (같은 2건) |
| `tests/e2e` | 23 통과, 7 건너뜀 | 25 통과, 7 건너뜀 (새 테스트 2건 포함) |
| `tests/e2e/ui_audit.py` (31개 경로 × ko/en × light/dark × 1440/1024/390 = 372 화면) | 120 화면에서 문제 | **0** (콘솔 오류·API 오류·잘림·대비·가로 넘침 없음) |

- 백엔드 실패 2건(`test_kernel_accepts_ruleset`, `test_kernel_accepts_qos_chain`)은 `nft -c`가 root 권한을 요구해서 생기며 변경 전후 동일합니다. 프론트엔드 변경과 무관합니다.
- 새 테스트: `test_table_pagination`(페이지 이동·실시간 갱신 시 페이지 유지·검색 시 초기화), `test_sidebar_groups_and_rail_persist`(그룹 접힘·레일 상태 저장, 닫힌 그룹 안 페이지로 이동 시 자동 펼침).
- 시각 검토는 3회 반복했습니다. 1차: 셸·폰트·상태 체계 적용 후 데스크톱/모바일 확인. 2차: 드로어 빈 오류 상자, 대시보드 행 정렬, KPI 잘림, QoS 모바일 다열, 라벨 겹침 발견·수정. 3차: 위협 센터 420px에서 제가 넣은 규칙이 대시보드형 격자를 1/12 폭으로 찌그러뜨린 회귀를 발견·수정(자동 감사는 이 문제를 잡지 못해 눈으로 확인한 캡처로 찾음).
- 변경 중 발견한 회귀 1건: 실시간 배지를 `<h1>` 안에 넣어 `test_language_and_theme_toggle`이 실패. 테스트를 고치지 않고 배지를 제목 밖으로 옮겨 해결했습니다.

## 5. 검증하지 못한 것 / 남은 문제

- **root 권한이 필요한 테스트는 실행하지 못했습니다**: `test_gui_viz.py`(3), `test_gui_engines.py`(1), `FAC_EDU_LAB=1` 교육 실습 테스트(3). 실습 랩과 실제 엔진 데이터가 채워진 화면(세션 수천 개, 실시간 토폴로지 입자, 위협 피드)은 이번에 눈으로 확인하지 못했습니다. VM에서 `sudo ./run.sh --test`와 `FAC_EDU_LAB=1` 테스트를 돌려 확인이 필요합니다.
- 캡처는 비 root 상태라 대부분의 실시간 값이 0이거나 "엔진 중지"입니다. 데이터가 많은 상태의 표 페이지 이동은 단위 수준(e2e에서 120행 합성 표)으로만 검증했습니다.
- 넓은 표(정책 등)는 휴대폰에서 가로 스크롤입니다. 카드형 행 레이아웃은 적용하지 않았습니다.
- 세션 화면은 여전히 최대 800행을 받아 표에 넘기고, 표가 50행씩 나눠 그립니다(서버 측 페이지 이동은 아님).
- 자동 감사는 390px로 돌렸고, 420px는 주요 화면만 별도 캡처해 확인했습니다.
- Pretendard 글꼴 파일이 2.0 MB라 첫 접속 때 한 번 내려받습니다(`font-display: swap`이라 글자는 바로 보임).
- 이 저장소에는 CSP 헤더가 원래 없습니다. 새 자원은 모두 같은 출처(`/fonts/`)라 이후 `default-src 'self'` 수준의 CSP를 넣어도 충돌하지 않습니다.
