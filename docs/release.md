# 배포

> **배포·푸시는 사람이 말할 때만 한다.** 작업이 끝나면 `npm run check` 까지만 하고 멈춘다.

`main` 푸시는 배포를 시작하지 않는다. `v*` 태그 하나가 데스크톱과 웹의 정규 배포를
함께 시작한다. Pages에는 웹 전용 수동 실행 경로도 있다.

## 태그 하나가 띄우는 두 파이프라인

```
git tag vX.Y.Z && git push origin vX.Y.Z
        │
        ├──► .github/workflows/release.yml
        │      create-release  ─ 초안 릴리즈를 '먼저 하나만' 만든다
        │                        + 지난 태그 이후 커밋으로 '이번 변경' 자동 작성
        │      release (matrix, max-parallel: 1)   ← 산출물 이름은 productName(Javelin)을 따른다
        │            macOS  → .dmg  (universal-apple-darwin)
        │            Windows→ .exe(NSIS) / .msi
        │                    + latest.json (업데이터 매니페스트) · .sig 서명
        │
        └──► .github/workflows/pages.yml
               build  → npm run build:web → dist 업로드
               deploy → github-pages → https://0viii0viii.github.io/javelin/
```

## 절차

1. 버전을 **5곳** 맞춘다
   - `package.json`
   - `package-lock.json` (최상위 두 자리 — `npm install` 이 아니라 손으로 고쳐도 된다)
   - `src-tauri/tauri.conf.json`
   - `src-tauri/Cargo.toml`
   - `src-tauri/Cargo.lock` (`javelin` 항목 — `cargo update -p javelin` 이 갱신한다)
2. 커밋 → `git push origin main`
3. `git tag vX.Y.Z && git push origin vX.Y.Z`
4. 빌드 성공 확인 후 `gh release edit vX.Y.Z --draft=false --latest`

웹은 태그를 밀면 자동으로 나간다. 데스크톱만 초안이라 사람이 공개한다.

## 반복 회차 RPC 배포와 복구

1. 백업 시점과 복구 경로를 확인한다. 기존 DB에서는 `supabase/schema.sql`의
   **반복 회차 전환** 블록 전체를 SQL Editor에서 실행한다. 같은 블록을 재실행해도 된다.
2. 스테이징에서 일반 사용자 세션으로 `set_todo_completion` 호출과 완료·해제·후속 회차 생성을
   확인한다. PostgREST가 함수를 찾지 못하면 스키마 캐시를 다시 불러온 뒤 확인한다.
3. 스키마 적용과 API 확인을 마친 뒤 웹·데스크톱을 배포한다. 탭과 설치본이 새 버전으로
   전환될 때까지 이전 앱의 기존 완료 경로도 함께 동작한다.

기존 완료 이력과 모든 행을 보존한다. 예전 앱에는 원본 ID가 없어서 과거 완료 행과
미완료 행을 연결하지 않는다. 이미 해제한 과거 회차나 과거 생성 실패 여부는 저장된
데이터만으로 판별할 수 없다. 구버전 앱은 별도 UPDATE와 INSERT로 후속 회차를 만들며,
동시성 보장은 새 RPC 호출에 적용된다. 두 버전의 완료가 오래 섞이지 않도록 새 버전으로
전환한다.

전환 SQL이 실패하면 해당 트랜잭션 전체를 롤백하고 원인을 수정한 뒤 같은 블록을 재실행한다.
앱 배포를 되돌릴 때는 이전 앱을 복원하고 스키마와 회차 데이터를 유지한다. 이미 커밋된
회차를 보존하려면 새 열이나 인덱스를 지우지 않는다. 응답 유실 시 같은 완료 요청을
다시 보내도 후속 회차가 중복되지 않는다. 구버전에서 생성이 누락된 행을 복구해야 하는
특수 사례는 사용자·원본 ID 기준으로 확인한 뒤 별도로 처리한다.

로컬 회귀 검증은 `python3 scripts/test-routine-db.py`로 실행한다. Docker로 임시
PostgreSQL·PostgREST와 테스트 사용자 두 명을 만들고 실행 후 정리한다.

## 워크플로우에 박힌 교훈

건드리기 전에 읽을 것. 전부 실제로 터졌던 것이다.

| 설정 | 이유 |
|---|---|
| `create-release` 를 별도 잡으로 분리 | 매트릭스에 맡기면 macOS·Windows 가 **각자 초안을 만들어** 릴리즈가 둘로 쪼개진다 (v0.7.0) |
| `max-parallel: 1` | 동시에 올리면 `latest.json` 을 서로 덮어써 **한쪽 플랫폼이 사라진다** |
| `fetch-depth: 0` | 얕게 받으면 태그가 안 딸려와 '지난 태그'를 못 찾는다 |
| pages `cancel-in-progress: false` | true 면 끊긴 배포가 그 커밋 SHA 로 '취소됨' 으로 남아, 같은 커밋 재배포가 즉시 실패한다 (v0.8.0) |
| github-pages 환경 브랜치 정책에 `v*` | 기본 정책이 태그 배포를 막는다 (v0.7.0 — deploy 단계만 실패) |

릴리즈 노트는 자동 생성이다. 지난 태그 이후 커밋 메시지를 모으고,
`…로 낸다` 로 끝나는 버전 범프 커밋은 걸러낸다.

**릴리즈 제목과 안내 문구는 `release.yml` 에 문자열로 박혀 있다** (`name:` 과 `body:`).
앱 이름을 바꾸면 여기도 같이 고쳐야 한다 — v0.13.0 이 `할 일 v0.13.0` 이라는 제목으로
나가고 나서야 발견했다.

## CI Secrets

| 이름 | 쓰이는 곳 |
|---|---|
| `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` | 두 워크플로우 모두 |
| `TAURI_SIGNING_PRIVATE_KEY` / `..._PASSWORD` | release.yml — 업데이터 `.sig` 서명 |

서명 **공개키**는 `src-tauri/tauri.conf.json` 의 `plugins.updater.pubkey` 에 박혀 있다.
개인키를 잃어버리면 기존 설치본이 자동 업데이트를 받지 못한다 — 재발급이 곧 단절이다.

## 코드 서명 상태

macOS 는 애드혹 서명(`signingIdentity: "-"`)이고 Apple 공증이 없다. 그래서 릴리즈 노트에
quarantine 해제 안내(`xattr -dr com.apple.quarantine`)와 Windows SmartScreen 안내가 들어간다.
