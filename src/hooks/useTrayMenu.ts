import { useEffect, useRef } from 'react';
import { Menu, MenuItem, PredefinedMenuItem } from '@tauri-apps/api/menu';
import { TrayIcon } from '@tauri-apps/api/tray';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { exit } from '@tauri-apps/plugin-process';
import type { TodoView } from '../lib/types';
import { isTauri } from '../lib/platform';

const MAX_ITEMS = 6;

/** HTML 본문 → 트레이에 넣을 한 줄 텍스트. */
function plainLine(html: string): string {
  const tmp = document.createElement('div');
  tmp.innerHTML = html;
  const text = (tmp.textContent || '').replace(/\s+/g, ' ').trim();
  return text.length > 42 ? `${text.slice(0, 42)}…` : text || '(빈 항목)';
}

async function showMain() {
  const w = await WebviewWindow.getByLabel('main');
  if (!w) return;
  await w.show();
  await w.unminimize();
  await w.setFocus();
}

/**
 * 트레이 메뉴에 '오늘 할 일'을 얹는다 — 창을 열지 않고 확인·체크하기 위한 것.
 * Rust 에서 만든 트레이(id: "main")의 메뉴를 JS 쪽에서 통째로 교체한다.
 */
export function useTrayMenu(
  items: TodoView[],
  onToggle: (todo: TodoView) => void,
  onQuickAdd: () => void,
) {
  // 실제로 보이는 내용이 바뀔 때만 메뉴를 다시 만든다.
  // 길이만 비교하면 '같은 길이로 오타 수정' 같은 변경을 놓쳐 메뉴가 낡은 채로 남는다.
  const signature = items
    .slice(0, MAX_ITEMS)
    .map((t) => `${t.id}:${t.content}`)
    .join('|');

  // Tauri 메뉴는 Rust 쪽 리소스라 GC 되지 않는다 — 교체할 때마다 이전 것을 직접 닫아준다.
  const prev = useRef<{ menu: Menu; items: (MenuItem | PredefinedMenuItem)[] } | null>(null);

  useEffect(() => {
    if (!isTauri) return; // 웹에는 트레이가 없다
    let cancelled = false;

    void (async () => {
      try {
        const tray = await TrayIcon.getById('main');
        if (!tray || cancelled) return;

        const todoItems = await Promise.all(
          items.slice(0, MAX_ITEMS).map((t) =>
            MenuItem.new({
              text: `○  ${plainLine(t.content)}`,
              action: () => onToggle(t),
            }),
          ),
        );

        const empty = todoItems.length
          ? []
          : [await MenuItem.new({ text: '오늘 할 일이 없어요', enabled: false })];

        // 주의: JS 메뉴 항목에 id 를 주면 Rust 의 전역 on_menu_event 와 충돌한다("quit" 등). id 없이 만든다.
        const menuItems = [
          ...empty,
          ...todoItems,
          await PredefinedMenuItem.new({ item: 'Separator' }),
          await MenuItem.new({ text: '빠른 추가…', action: onQuickAdd }),
          await MenuItem.new({ text: '열기', action: () => void showMain() }),
          await PredefinedMenuItem.new({ item: 'Separator' }),
          await MenuItem.new({ text: '종료', action: () => void exit(0) }),
        ];
        const menu = await Menu.new({ items: menuItems });

        if (cancelled) return;
        await tray.setMenu(menu);

        // 새 메뉴를 붙인 뒤에 이전 것을 정리한다
        const old = prev.current;
        prev.current = { menu, items: menuItems };
        if (old) {
          await old.menu.close().catch(() => {});
          await Promise.all(old.items.map((i) => i.close().catch(() => {})));
        }
      } catch (e) {
        console.error('트레이 메뉴 갱신 실패', e);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, onToggle, onQuickAdd]);
}
