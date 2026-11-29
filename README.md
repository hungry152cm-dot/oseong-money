# 오성머니 — 가족 가계부

휴대폰 브라우저로 쓰는 가족 가계부입니다. 엄마·아빠가 같은 주소, 같은 PIN 4자리로 들어와 함께 씁니다.

## 기능
- **PIN 4자리** 잠금, 처음 PIN은 `0313` (설정 › PIN 변경으로 바꾸기). 한 번 맞추면 그 기기에서는 기억함, 설정 › 잠그기로 해제)
- 지출: **엄마 / 아빠 / 공통**, 수입: **엄마 / 아빠**
- **주기**: 한 번 · 매주 · 매월 · 매년 → 반복 항목은 다음 달에도 **자동으로 들어감**
  - 수정할 때 "이번 달만" / "이번 달부터 계속" 선택 (과거 달 기록은 그대로)
  - 삭제할 때 "이번 달만 빼기" / "이번 달부터 그만" / "전부 삭제"
- **고정 / 일반** 구분, 고정지출 합계 따로 표시
- **중요도 컬러 도트** 5단계 (없음·낮음·보통·높음·심각), 중요도별 합계와 필터
- 월별 남는 돈, 사람별 지출/수입 요약
- JSON 백업 다운로드, 홈 화면에 추가 가능(PWA)

## 1. 가족이 함께 쓰도록 설정 (Supabase, 무료)
`config.js`가 비어 있으면 **이 기기에만 저장되는 테스트 모드**로 돌아갑니다.

1. https://supabase.com 가입 → New project 생성
2. 왼쪽 **SQL Editor** → `supabase/schema.sql` 내용을 붙여넣기
   → **Run** (처음 PIN은 `0313`, 앱의 설정 › PIN 변경에서 바꿀 수 있음)
3. **Project Settings › API**에서 `Project URL`, `anon public` 키를 복사해 `config.js`에 붙여넣기

> anon 키는 공개되어도 괜찮습니다. 테이블은 직접 읽을 수 없게 막혀 있고, PIN을 받는 DB 함수로만 읽고 씁니다.
> PIN 5번 틀리면 5분간 잠깁니다. 다만 숫자 4자리는 은행 수준의 보안은 아니니, 주소는 가족끼리만 공유하세요.

## 2. 웹에 공개 (GitHub Pages, 무료)
1. GitHub 저장소 **Settings › Pages**
2. Source: *Deploy from a branch* → 브랜치 선택, 폴더 `/ (root)` → Save
3. 1~2분 뒤 `https://<아이디>.github.io/oseong-money/` 주소가 생깁니다. 이 주소를 남편분께 보내면 끝.
   (Netlify, Vercel, Cloudflare Pages에 폴더째 올려도 됩니다. 빌드 과정 없음)

## 파일 구성
| 파일 | 내용 |
|---|---|
| `index.html` | 화면 뼈대 |
| `styles.css` | 디자인 (맨 위 `:root` 색상·모서리 토큰만 바꾸면 전체 톤 변경) |
| `app.js` | 앱 로직 (반복 지출 계산, 저장, 화면) |
| `config.js` | Supabase 연결 정보 |
| `supabase/schema.sql` | DB 테이블과 PIN 확인 함수 |

로컬에서 보기: `python3 -m http.server` 후 http://localhost:8000
