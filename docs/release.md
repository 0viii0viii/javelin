# 배포

> **배포·푸시는 사람이 말할 때만 한다.** 작업이 끝나면 `npm run check` 까지만 하고 멈춘다.

`main` 에 푸시한다고 배포되지 않는다. 데스크톱과 웹 **둘 다 `v*` 태그에서만** 나가므로
태그 하나면 둘이 함께 배포된다.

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
