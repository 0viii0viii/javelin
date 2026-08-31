import { Dialog as SheetPrimitive } from 'radix-ui';
import { cn } from '@/lib/cn';

/**
 * 바닥에서 올라오는 시트 — shadcn/ui 의 Sheet 를 세로(bottom) 하나로 줄인 것.
 * 바탕은 Radix Dialog 라 팝오버가 얻는 것(바깥 클릭·Escape·포털·포커스 복귀)을 그대로 받는다.
 *
 * **팝오버와 달리 여기는 `modal` 을 끄지 않는다.** 시트는 화면을 덮는 오버레이라
 * 포커스 트랩이 맞고, `modal` 이 바깥 포인터를 막아 시트 뒤가 같이 스크롤되지 않는다.
 * 기준은 docs/ui-invariants.md 8번 — 곁에 뜨는 메뉴·피커는 비모달, 화면을 덮으면 모달.
 *
 * 원본에서 뺀 것은 popover.tsx 와 같다 — `rounded-*`·`shadow-*` 는 theme.css 가 스케일을
 * 지웠고, `animate-in` 계열(tw-animate-css)은 쓰지 않는다. 대신 여닫힘은 theme.css 의
 * `--animate-sheet-*` 토큰으로 준다. transition 이 아니라 animation 이어야 하는 이유는
 * 그 토큰 주석에 적어뒀다.
 */

export const Sheet = SheetPrimitive.Root;
export const SheetTrigger = SheetPrimitive.Trigger;
export const SheetClose = SheetPrimitive.Close;

export function SheetContent({
  className,
  children,
  title,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Content> & { title: string }) {
  return (
    <SheetPrimitive.Portal>
      <SheetPrimitive.Overlay className="fixed inset-0 z-40 bg-scrim animate-scrim-in data-[state=closed]:animate-scrim-out motion-reduce:animate-none" />
      <SheetPrimitive.Content
        // 열자마자 첫 입력칸에 포커스가 가면 모바일에서 날짜를 누를 때마다 키보드가 올라온다.
        // 시트를 여는 건 '보려고'지 '적으려고'가 아니다 — 적을 때는 사용자가 입력칸을 누른다.
        onOpenAutoFocus={(e) => e.preventDefault()}
        // 설명문을 따로 두지 않는다. 없으면 Radix 가 콘솔에 경고를 남기므로 명시적으로 끈다.
        aria-describedby={undefined}
        className={cn(
          'fixed inset-x-0 bottom-0 z-50 max-h-[85dvh] overflow-y-auto border-t border-foreground bg-background px-6 pb-[calc(var(--sab)+1rem)] outline-none animate-sheet-in data-[state=closed]:animate-sheet-out motion-reduce:animate-none',
          className,
        )}
        {...props}
      >
        {/* 제목은 화면에 다시 그리지 않는다 — 시트 안의 날짜 머리가 이미 그 역할을 한다.
            그래도 Radix 는 Title 을 요구한다(없으면 스크린리더에 이름 없는 대화상자가 된다). */}
        <SheetPrimitive.Title className="sr-only">{title}</SheetPrimitive.Title>
        {/* 끌어내리는 손잡이. 시트를 실제로 끌지는 않지만, '아래로 닫는 것'이라는 표시는 필요하다 */}
        <div className="mx-auto mt-2 mb-1 h-0.5 w-9 bg-control" aria-hidden />
        {children}
      </SheetPrimitive.Content>
    </SheetPrimitive.Portal>
  );
}
