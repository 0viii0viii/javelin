// 데스크톱 dev 를 띄운다. 포트는 DEV_PORT (기본 1420).
//
// vite 포트만 바꾸면 안 된다 — Tauri 는 devUrl 이 tauri.conf.json 에 박혀 있어서
// 포트가 어긋나면 에러 없이 빈 창이 뜬다. 그래서 둘을 여기 한 곳에서 같이 옮긴다.
import { spawn } from 'node:child_process';

const port = Number(process.env.DEV_PORT) || 1420;

// 기본 포트가 아니면 "워크트리를 두 개 동시에 띄우는 중"이다. 이때 identifier 를 갈라
// 앱 데이터 디렉터리(=웹뷰 localStorage)를 분리한다. 같이 쓰면 두 인스턴스가 알람의
// `fired` 키와 설정을 서로 덮어써서 알람이 두 번 울리거나 유실된다.
const isSecondary = port !== 1420;
const config = {
  build: { devUrl: `http://localhost:${port}` },
  ...(isSecondary ? { identifier: `com.heon.javelin.dev${port}` } : {}),
};

const child = spawn(
  'npm',
  ['exec', '--', 'tauri', 'dev', '--config', JSON.stringify(config)],
  { stdio: 'inherit', env: { ...process.env, DEV_PORT: String(port) } },
);
child.on('exit', (code, signal) => process.exit(signal ? 1 : (code ?? 1)));
