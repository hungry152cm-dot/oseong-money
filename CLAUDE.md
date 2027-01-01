# 오성머니 작업 규칙

## 새 세션에서 이어서 작업할 때 (먼저 읽기)
- 가족(엄마·아빠·지원)이 같이 쓰는 모바일 가계부 웹앱. 사용자는 비개발자 → **한국어로, 쉬운 말로, 한 단계씩**. 할 수 있는 건 묻지 말고 직접 하고, 화면 캡처로 안내.
- 실제 주소: https://hungry152cm-dot.github.io/oseong-money/ (PIN 처음 `0313`)
- 작업 브랜치: `claude/eager-babbage-drjiw4` (여기서 바로 GitHub Pages 배포. 저장소는 public)
- DB: Supabase 프로젝트 `ndqmpguitahiklnxjnaf` (서울). 테이블 직접 접근 막힘, `ledger_*` RPC 함수로만 읽기/쓰기 (`supabase/schema.sql`). publishable 키는 `config.js`.
- 클라우드 환경 `oseong-money`에 `ndqmpguitahiklnxjnaf.supabase.co`, `hungry152cm-dot.github.io` 접속 허용돼 있음. 테스트로 실제 DB에 쓰면 반드시 지울 것 (가능하면 Playwright `route`로 가짜 서버).
- 구조: `index.html` + `styles.css`(토큰·컴포넌트) + `app.js`(전부) + `config.js`. 빌드 없음.
- 속도: 서버 요청은 로그인·저장·새로고침(당기기, 메뉴, 30초 자동)뿐. 줄 펼치기·탭 바꾸기는 화면만 다시 그림. 카테고리 그림은 로그인 때 미리 받음(`preloadIcons`), 자동 새로고침은 바뀐 게 없으면 다시 그리지 않음(`reload`).
- 화면: 아래 탭 홈·통계(베타)·자산·내역·설정(`state.view`, `renderTabbar`). 설정(`settingsHTML`)은 적금·비상금 관리(`ACC_CATS`, `savingAccounts(cat)`, `openAccount`, 기록은 `_assets.accounts{이름:{cat,owner,end,memo,hidden}}`) + 앱 설정. 청약은 엄마 청약·아빠 청약(`housingName`). 묶인 자산은 `_assets.locked{종류:이름:bool}`(`isLocked`), 자산 탑바 스위치 `state.withLocked`. `_assets`는 통째로 저장하니 쓰기 전에 `reload(true)`로 최신을 받음. 자산(`assetsHTML`)은 승인한 돈만 쌓임: 달마다 저금을 승인(`approveAssets`)하거나 "자산 추가하기"로 직접 넣음(`openAssetForm`). 기록은 내역 목록의 특별한 줄 `id:'_assets'`(kind meta, 날짜 9999-12-01이라 어느 달에도 안 나옴)의 `approved{YYYY-MM:{'사람:종류':금액}}`, `seen{YYYY-MM:{...}}`은 그 달 저금 중 이미 물어보고 정리한 금액(다시 안 묻게. 없으면 예전 방식 approved−`manual`). 기존 자산(시작 전부터 있던 돈)은 달 대신 키 `base`. 직접 입력한 종류는 `c_이름`(`assetCatName`). 자산 키에 이름을 붙이면 `사람:종류:이름`(적금은 통장 이름별, `akRest`/`akName`). 수정해서 추가(`openApproveEdit`), 넣은 자산 고치기·삭제(`openAssetEdit`). 위쪽 월·사람 탭은 세 화면이 같이 씀. 아래 탭은 메뉴 스위치 하나로 켜고 끔(`state.tabbar`, `om.tabbar`).
- 가계부 시작 달은 2026년 12월(`app.js`의 `START_YM`). 그 앞 달은 볼 수도(월 이동·년·월 고르기 막힘) 입력할 수도(날짜 `min`, 저장 때 막음) 없음.
- 통계: 연도별(기본, 앱을 열 때마다) / 월별(`state.statsMode`). 통계 화면에서 월 글씨를 눌러 나오는 년·월 고르기 시트 맨 위 토글로 고름(`openMonthPicker`). 연도별이면 월 이동이 1년씩.
- 데이터: 내역 1개 = `{id, kind(expense|saving|income), category, owner(mom|dad|jiwon|common), title, amount, date, cycle(once|weekly|monthly|yearly), monthDay, level, memo, pay(card|cash, 지출만·선택), overrides{YYYY-MM:{amount,title,level,memo,pay,skip}}, endMonth, times(반복 횟수, 시작일부터 몇 번. 없으면 계속)}`. 반복은 한 번만 저장하고 달마다 계산(`occurrences`). 저장 번호(level 등)는 바꾸지 말 것.

## 디자인
- **요청은 웬만하면 디자인 시스템으로 반영한다.** 비슷한 값·컴포넌트가 이미 있으면 그걸 먼저 제안해서 쓰고, 없을 때만 토큰·컴포넌트를 추가한 뒤 `DESIGN.md`를 고친다.
- 디자인 시스템: **토스풍**. 토큰은 `styles.css` 맨 위 `:root`, 쓰임새 설명은 `DESIGN.md`.
- 수정 요청이 오면 새 색·글자 크기·굵기·모서리·높이·여백 값을 만들지 말고, 먼저 기존 토큰에서 맞는 것을 찾아 쓴다.
  - 색 예: "옅은 푸른색" → `--primary-weak`, "그보다 한 톤 진한 파랑" → `--primary-weak-2`, "회색 배경" → `--bg`, "경고/빨강" → `--danger`
  - 높이 예: "버튼 더 크게" → 한 단계 위 `--control-h-*`, 누르는 요소는 최소 `--control-h-s`(44px)
  - 여백: `--space-*`만 사용. 가까운 관계일수록 작은 여백 (`DESIGN.md`의 화면별 위계 참고)
  - 글자 예: "제목 크기" → `--fs-title`, "작은 설명 글씨" → `--fs-caption`, "글씨 좀 키워줘" → 한 단계 위 토큰
- 정말 맞는 토큰이 없을 때만 `:root`에 토큰을 새로 추가하고 `DESIGN.md` 표도 같이 고친다. 컴포넌트에는 토큰으로만 쓴다.
- 새 화면·요소는 `DESIGN.md` 3장 컴포넌트를 먼저 재사용한다. 새 컴포넌트를 만들면 표에 추가한다.
- 누를 수 있는 요소에는 항상 호버를 넣는다 (`DESIGN.md`의 호버 색 규칙).
- 첫 화면은 가운데 정렬이 기본.
- **화면 구조(홈 금액 칸, 목록 줄 모양 등)를 바꾸면 스켈레톤(`skeletonHTML`, `.skel-*`)도 같은 자리·크기로 같이 고친다.** 스켈레톤은 진짜 요소의 클래스 안에 `.skel` 막대만 넣는 방식이라, 진짜 구조와 같은 클래스로 맞추면 됨.
- 움직임은 `prefers-reduced-motion`이면 끈다. (`styles.css` 끝의 공통 규칙이 CSS 움직임을 모두 끔. JS 움직임은 `reduceMotion()`으로 확인)

## 배포
- 푸시하기 전에 **항상 `scripts/bump-version.sh` 실행**. 그래야 가족 폰에 열려 있는 앱이 새 버전을 알아채고 바로 바뀜 (GitHub Pages 10분 캐시 우회).
- 실제 주소: https://hungry152cm-dot.github.io/oseong-money/ (브랜치 `claude/eager-babbage-drjiw4`에서 배포)

## 기타
- 가계부는 PIN을 한 번 맞게 입력하면 이 브라우저가 기억함(`localStorage`의 `om.pin`). 다른 앱에 갔다 와도 안 잠김. 메뉴 › 잠그기나 PIN이 틀리면(다른 기기에서 바꿈) 지우고 잠금 화면. 새 버전으로 바뀔 때는 `sessionStorage`의 `om.pin.once`로도 넘겨줌.
- 메뉴 "다른 앱"에 🏠 홈패드(`kids/`, 원본 코드는 oseong-kids 저장소, 그쪽 `scripts/deploy.sh`로 배포)
- 처음 PIN은 `0313` (`app.js`의 `DEFAULT_PIN`, `supabase/schema.sql`), 앱 메뉴(☰) › 비밀번호 변경에서 바꿀 수 있음.
