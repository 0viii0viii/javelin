# Javelin

공책에 그날 할 일을 적고 하나씩 지우는 워크플로우를 옮긴 가볍고 컴팩트한 **데스크톱 할 일 앱**.
로그인하면 여러 기기에서 같은 데이터가 동기화된다.

이름은 창(javelin)에서 왔다 — 던지면 날아가 꽂힌다. 끝이 있는 일을 다루는 도구라는 뜻이다.

- **날짜별 저널** — 하루가 공책 한 페이지(오늘이 화면을 꽉 채움), 위로 스크롤하면 과거로
- **업무 / 일상** — 두 공간이 할 일·일정·개인정보를 각각 따로 가짐
- **리치 에디터** — 각 항목에 여러 줄·링크(TipTap)
- **이월(carry-over)** — 어제 못 끝낸 미완료는 오늘로 계속 넘어옴
- **캘린더** — 날짜별 일정. 여러 날·매년 반복(N주년 자동 계산)·한국 공휴일
- **개인정보** — 계정·주소·계좌를 카드로. **값은 기기에서 암호화**해 저장하고 서버는 내용을 모름
- **라이트 / 다크** — 각진 모서리와 헤어라인으로 짠 한 벌의 팔레트
- **트레이 상주** — 창을 닫아도 종료되지 않고 트레이/메뉴바에 남음

## 문서

- [`docs/architecture.md`](docs/architecture.md) — 구조 파악은 여기부터
- [`docs/data-model.md`](docs/data-model.md) — 테이블 · RLS · localStorage 키
- [`docs/product-spec.md`](docs/product-spec.md) — 만드는 것 / 안 만드는 것
- [`docs/release.md`](docs/release.md) — 배포 파이프라인
- [`docs/ui-invariants.md`](docs/ui-invariants.md) — 재설계해도 깨면 안 되는 동작
- [`CLAUDE.md`](CLAUDE.md) — 코드를 고칠 때 지켜야 할 규칙

## 다운로드

[**Releases**](https://github.com/0viii0viii/todo/releases) 에서 내려받으세요.

- **macOS**: `.dmg`
- **Windows**: `.exe`(NSIS) 또는 `.msi`

> 코드 서명이 없어 최초 실행 시 경고가 날 수 있습니다.
> macOS는 앱 우클릭 → **열기**, Windows는 SmartScreen에서 **추가 정보 → 실행**.

## 기술 스택

| 층 | 선택 |
|---|---|
| 데스크톱 셸 | Tauri 2 |
| 프론트엔드 | React + TypeScript + Vite |
| 에디터 | TipTap |
| 백엔드/DB/인증 | Supabase (Postgres + Auth, RLS) |

## 개발

요구: Node 20+, Rust(rustup).

```bash
npm install
cp .env.example .env   # Supabase URL / anon key 입력
npm run tauri dev      # 개발 실행
npm run tauri build    # 로컬 설치파일 빌드
```

Supabase 프로젝트를 만들고 `supabase/schema.sql` 을 SQL Editor에서 실행해 테이블·RLS·인덱스를 생성하세요.
`.env` 에는 anon(public) key만 넣습니다(서비스 롤 키 금지). 보안은 DB의 RLS가 강제합니다.

## 배포 (자동)

`v` 로 시작하는 태그를 push하면 GitHub Actions가 macOS·Windows 설치파일을 빌드해
[Releases](https://github.com/0viii0viii/todo/releases) 에 초안으로 올립니다.

```bash
git tag v0.1.0
git push origin v0.1.0
```

빌드 전, 리포지토리 **Settings → Secrets and variables → Actions** 에 다음을 등록하세요:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
