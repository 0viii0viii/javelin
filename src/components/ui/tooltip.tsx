import { Tooltip as TooltipPrimitive } from 'radix-ui';
import { cn } from '@/lib/cn';

/**
 * shadcn/ui 의 Tooltip — Radix 위에 얇게 덮은 것. popover.tsx 와 같은 규칙으로 손봤다
 * (애니메이션·모서리·그림자 클래스 제거).
 *
 * 네이티브 `title` 을 대신한다. `title` 은 뜨기까지 1초 넘게 걸리고, 스타일을 줄 수 없고,
 * **키보드 포커스로는 아예 안 뜬다** — 이 앱은 아이콘만 있는 버튼이 46개라 그 차이가 크다.
 *
 * Provider 를 여기서 같이 감싼다. 앱 루트에 하나 두는 게 정석이지만, 이 앱의 툴팁은
 * 서로 멀리 떨어진 아이콘 버튼들이라 '연달아 열 때 지연 생략' 이득이 없다.
 */
export function Tooltip({
  label,
  children,
  side = 'top',
}: {
  label: string;
  children: React.ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
}) {
  return (
    <TooltipPrimitive.Provider delayDuration={400}>
      <TooltipPrimitive.Root>
        <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            side={side}
            sideOffset={5}
            collisionPadding={8}
            className={cn(
              'z-50 border border-input bg-popover px-1.5 py-0.5 text-2xs text-popover-foreground',
            )}
          >
            {label}
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  );
}
