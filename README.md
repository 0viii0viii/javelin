# Javelin

공책에 그날 할 일을 적고 하나씩 지우는 워크플로우를 옮긴 가볍고 컴팩트한 **할 일 앱**.
React 하나로 **Tauri 데스크톱**과 **PWA** 두 껍데기를 돌린다. 로그인하면 둘이 같은 데이터를 본다.

- **날짜별 저널** — 하루가 공책 한 페이지(오늘이 화면을 꽉 채움), 위로 스크롤하면 과거로
- **업무 / 일상** — 두 공간이 할 일·일정·개인정보를 각각 따로 가짐
- **리치 에디터** — 각 항목에 여러 줄·링크(TipTap)
- **이월(carry-over)** — 어제 못 끝낸 미완료는 오늘로 계속 넘어옴
- **캘린더** — 날짜별 일정. 여러 날·매년 반복(N주년 자동 계산)·한국 공휴일
- **개인정보** — 계정·주소·계좌를 카드로. **값은 기기에서 암호화**해 저장하고 서버는 내용을 모름
- **라이트 / 다크** — 각진 모서리와 헤어라인으로 짠 한 벌의 팔레트
- **트레이 상주** — 창을 닫아도 종료되지 않고 트레이/메뉴바에 남음 (데스크톱)
- **좌측 LNB** — 타이틀바를 없앤 창에 사이드바 하나로 공간·뷰·설정. 좁은 화면은 하단 탭바로 바뀜

## 문서

- [`docs/architecture.md`](docs/architecture.md) — 구조 파악은 여기부터
- [`docs/data-model.md`](docs/data-model.md) — 테이블 · RLS · localStorage 키
- [`docs/product-spec.md`](docs/product-spec.md) — 만드는 것 / 안 만드는 것
- [`docs/release.md`](docs/release.md) — 배포 파이프라인
- [`docs/ui-invariants.md`](docs/ui-invariants.md) — 재설계해도 깨면 안 되는 동작
- [`CLAUDE.md`](CLAUDE.md) — 코드를 고칠 때 지켜야 할 규칙

## 쓰는 법

**웹 (PWA)** — <https://0viii0viii.github.io/javelin/>
브라우저에서 바로 쓰거나, 홈 화면에 추가하면 앱처럼 뜹니다.

**데스크톱** — [**Releases**](https://github.com/0viii0viii/javelin/releases) 에서 내려받으세요.

- **macOS**: `.dmg`
- **Windows**: `.exe`(NSIS) 또는 `.msi`

> 코드 서명이 없어 최초 실행 시 경고가 날 수 있습니다.
> macOS는 앱 우클릭 → **열기**, Windows는 SmartScreen에서 **추가 정보 → 실행**.

트레이 상주·전역 단축키·빠른 추가 창·자동 실행은 데스크톱에만 있습니다.
웹에서는 알람이 브라우저 알림으로 대체됩니다.

## 기술 스택

| 층 | 선택 |
|---|---|
| 데스크톱 셸 | Tauri 2 (타이틀바 없는 창 + 트레이) |
| 웹 셸 | PWA (vite-plugin-pwa · GitHub Pages) |
| 프론트엔드 | React + TypeScript + Vite |
| 스타일 | Tailwind 4 (토큰 잠금) + shadcn/ui (popover · tooltip · button) |
| 에디터 | TipTap |
| 백엔드/DB/인증 | Supabase (Postgres + Auth, RLS) |

## 개발

요구: Node 22.12+, Rust(rustup).

```bash
npm install
cp .env.example .env   # Supabase URL / anon key 입력
npm run tauri dev      # 데스크톱 개발 실행
npm run dev            # 웹만 (브라우저)
npm run tauri build    # 로컬 설치파일 빌드
npm run check          # 타입 + 규칙 가드 + 데스크톱/웹 빌드 — 변경 검증은 이것 하나
```

Supabase 프로젝트를 만들고 `supabase/schema.sql` 을 SQL Editor에서 실행해 테이블·RLS·인덱스를 생성하세요.
`.env` 에는 anon(public) key만 넣습니다(서비스 롤 키 금지). 보안은 DB의 RLS가 강제합니다.

## 배포 (자동)

`v` 로 시작하는 태그를 push하면 **데스크톱과 웹이 함께** 나갑니다. `main` 에 푸시하는 것만으로는
아무것도 배포되지 않습니다.

- `release.yml` — macOS·Windows 설치파일을 빌드해 [Releases](https://github.com/0viii0viii/javelin/releases) 에 **초안**으로 올림 (공개는 사람이)
- `pages.yml` — `npm run build:web` 결과를 GitHub Pages 에 배포 (바로 공개)

```bash
git tag v0.1.0
git push origin v0.1.0
```

버전을 맞춰야 하는 곳과 CI 함정은 [`docs/release.md`](docs/release.md).

빌드 전, 리포지토리 **Settings → Secrets and variables → Actions** 에 다음을 등록하세요:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
