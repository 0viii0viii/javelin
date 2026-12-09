import { useCallback, useEffect, useRef, useState } from 'react';
import { register, unregister, isRegistered } from '@tauri-apps/plugin-global-shortcut';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { isTauri } from '../lib/platform';
import { isMac } from '../lib/keys';

export const HOTKEY_KEY = 'javelin.hotkey';

/**
 * 기본값은 OS 가 선점하지 않는 조합으로 고른다.
 * - macOS: ⌘Space(스포트라이트) · ⌃Space(입력 소스) · ⌃⌘Space(이모지) · ⌥⌘Space(파인더 검색) 회피
 * - Windows: Alt+Space(창 시스템 메뉴) · Win+* 회피
 */
export const DEFAULT_HOTKEY = 'Control+Alt+Space';

export type HotkeyStatus = 'off' | 'ok' | 'conflict';

/** 빠른 추가 창을 띄운다. 이미 있으면 다시 보여주기만(생성 비용 회피). */
export async function openQuickWindow() {
  if (!isTauri) return; // 웹에는 별도 창이 없다
  const existing = await WebviewWindow.getByLabel('quick');
  if (existing) {
    await existing.show();
    await existing.setFocus();
    return;
  }
  const w = new WebviewWindow('quick', {
    url: 'quick.html',
    width: 560,
    height: 112,
    center: true,
    alwaysOnTop: true,
    decorations: false,
    transparent: true,
    resizable: false,
    skipTaskbar: true,
    focus: true,
    shadow: false,
    title: '빠른 추가',
  });
  w.once('tauri://error', (e) => console.error('빠른 추가 창 생성 실패', e));
  // macOS 는 창 '생성' 만으로는 앱을 활성화하지 않는다(activateIgnoringOtherApps 가 호출되지 않음).
  // 그대로 두면 창은 떠 있는데 키 입력이 직전 앱으로 들어간다 → 생성 직후 명시적으로 포커스.
  w.once('tauri://created', () => {
    void w.show().then(() => w.setFocus());
  });
}

/**
 * 전역 단축키 — 사용자가 직접 지정하고, 다른 앱이 이미 점유했으면 conflict 로 알린다.
 * (등록 자체가 실패하지 않아도 Raycast 처럼 키를 가로채는 앱이 먼저 먹을 수 있어, 실패 감지가 만능은 아니다.)
 */
export function useHotkey() {
  const [hotkey, setHotkeyState] = useState<string>(
    () => localStorage.getItem(HOTKEY_KEY) || DEFAULT_HOTKEY,
  );
  const [status, setStatus] = useState<HotkeyStatus>('off');
  const [error, setError] = useState<string | null>(null);
  const current = useRef<string | null>(null);

  /**
   * 등록·해제를 한 줄로 세운다.
   *
   * `isRegistered` 검사만으로는 StrictMode 를 못 막는다 — effect 가 두 번 돌면 둘 다 검사를
   * 통과한 뒤 둘 다 register 를 부르고, 먼저 성공한 쪽 때문에 나중 쪽이 '이미 등록됨' 으로
   * 실패한다. 키는 멀쩡히 동작하는데 화면만 충돌로 뜬다. 검사와 등록 사이를 벌리지 않아야 한다.
   */
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const gen = useRef(0);
  const enqueue = useCallback((job: () => Promise<void>) => {
    // 앞이 실패해도 줄은 계속 간다 (then 의 양쪽에 같은 job)
    chain.current = chain.current.then(job, job);
    return chain.current;
  }, []);

  const apply = useCallback(
    (accel: string) => {
      if (!isTauri) {
        setStatus('off'); // 웹에서는 전역 단축키 자체가 불가능
        return Promise.resolve();
      }
      const mine = ++gen.current;
      return enqueue(async () => {
        if (mine !== gen.current) return; // 더 최신 요청이 뒤에 있다 — 이건 버린다
        if (current.current) {
          await unregister(current.current).catch(() => {});
          current.current = null;
        }
        if (!accel) {
          setStatus('off');
          setError(null);
          return;
        }
        setError(null);
        try {
          // 이전 세션이 남긴 등록을 정리하고 시작한다
          if (await isRegistered(accel)) {
            await unregister(accel).catch(() => {});
          }
          await register(accel, (e: { state: string }) => {
            if (e.state === 'Pressed') void openQuickWindow();
          });
          current.current = accel;
          setStatus('ok');
        } catch (e) {
          // 원인을 삼키지 않는다 — 권한 거부와 조합 충돌은 대처가 다르다
          const msg = e instanceof Error ? e.message : String(e);
          console.error('전역 단축키 등록 실패', msg);
          setError(msg);
          setStatus('conflict');
        }
      });
    },
    [enqueue],
  );

  useEffect(() => {
    void apply(hotkey);
    return () => {
      // 진행 중인 등록을 무효로 만들고, 줄 맨 뒤에서 해제한다.
      // 곧바로 unregister 하면 아직 등록 전이라 current 가 비어 있어 아무것도 못 푼다.
      const mine = ++gen.current;
      void enqueue(async () => {
        if (mine !== gen.current) return; // 뒤에 새 등록이 붙었다 — 그쪽이 알아서 한다
        if (current.current) {
          await unregister(current.current).catch(() => {});
          current.current = null;
        }
      });
    };
  }, [hotkey, apply, enqueue]);

  const setHotkey = useCallback((accel: string) => {
    localStorage.setItem(HOTKEY_KEY, accel);
    setHotkeyState(accel);
  }, []);

  return { hotkey, setHotkey, status, error, openQuickWindow };
}

/** 키 이벤트 → Tauri 액셀러레이터 문자열. 조합키만 눌린 상태면 null. */
export function toAccelerator(e: KeyboardEvent | React.KeyboardEvent): string | null {
  const mods: string[] = [];
  if (e.ctrlKey) mods.push('Control');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (e.metaKey) mods.push('Command');

  const code = (e as KeyboardEvent).code || '';
  let key = '';
  if (code.startsWith('Key')) key = code.slice(3);
  else if (code.startsWith('Digit')) key = code.slice(5);
  else if (code.startsWith('Numpad')) key = code;
  else if (/^F\d{1,2}$/.test(code)) key = code;
  else if (code === 'Space') key = 'Space';
  else if (code === 'Enter') key = 'Enter';
  else if (code === 'Backquote') key = '`';
  else if (code === 'Minus') key = '-';
  else if (code === 'Equal') key = '=';
  else if (code === 'BracketLeft') key = '[';
  else if (code === 'BracketRight') key = ']';
  else if (code === 'Semicolon') key = ';';
  else if (code === 'Quote') key = "'";
  else if (code === 'Comma') key = ',';
  else if (code === 'Period') key = '.';
  else if (code === 'Slash') key = '/';
  else if (code === 'Backslash') key = '\\';
  else if (code.startsWith('Arrow')) key = code.slice(5);

  if (!key || !mods.length) return null; // 조합키 없는 단일 키는 전역 단축키로 부적절
  return [...mods, key].join('+');
}

/** 보기 좋은 표기 (⌃⌥Space 처럼). */
export function prettyAccelerator(accel: string): string {
  if (!isMac) return accel.replace(/\+/g, ' + ').replace('Command', 'Win');
  return accel
    .split('+')
    .map((p) =>
      p === 'Control' ? '⌃' : p === 'Alt' ? '⌥' : p === 'Shift' ? '⇧' : p === 'Command' ? '⌘' : p,
    )
    .join('');
}
