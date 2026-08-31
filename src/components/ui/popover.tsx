import { Popover as PopoverPrimitive } from 'radix-ui';
import { cn } from '@/lib/cn';

/**
 * shadcn/ui 의 Popover — Radix 위에 얇게 덮은 것. 우리 저장소에 복사해 두고 직접 고쳐 쓴다
 * (그게 shadcn 의 배포 방식이다).
 *
 * 손으로 짜던 팝오버가 놓치던 것들을 Radix 가 맡는다:
 *   바깥 클릭·Escape · **닫을 때 트리거로 포커스 복귀** · 포털(조상의 overflow 에 안 잘림)
 *   · 트리거 기준 위치 계산과 화면 밖 충돌 회피
 *
 * `modal` 은 켜지 않는다(기본 false). 켜면 포커스 트랩이 생기지만 react-remove-scroll 이
 * **문서 스크롤을 잠근다** — 저널이 문서 스크롤에 얹혀 있어서(ui-invariants 1번) 열 때마다
 * 스크롤이 흔들린다. 트랩보다 그쪽이 크다.
 *
 * 원본에서 뺀 것:
 * - `animate-in` 계열 — tw-animate-css 를 안 쓴다. 클래스가 생성되지 않아 어차피 죽은 채로 남는다.
 * - `rounded-md`·`shadow-md` — theme.css 가 그 스케일을 지웠다. 남겨도 무시되지만, 근거 없는
 *   클래스를 두면 "왜 안 먹지"를 다음 사람이 다시 확인하게 된다.
 *
 * 이 폴더만 `@/` 별칭을 쓴다. `shadcn add` 가 그 형태로 파일을 뱉으므로, 상대 경로로 바꿔두면
 * 컴포넌트를 하나 받을 때마다 손으로 고쳐야 한다. 나머지 코드는 상대 경로 그대로다.
 */

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;

export function PopoverContent({
  className,
  align = 'center',
  sideOffset = 6,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        align={align}
        sideOffset={sideOffset}
        // 좁은 화면에서 화면 밖으로 나가지 않게 Radix 가 재는 가용 폭을 상한으로 쓴다.
        // 예전에는 이걸 max-sm:fixed + inset-x 로 흉내 냈고, 노치가 생기자 top 값을 손으로 고쳐야 했다.
        collisionPadding={10}
        // ⚠️ overflow-y-auto 는 좁은 화면에만 건다.
        // 스크롤 박스는 WebKit 이 별도 레이어로 합성하는데, 그 레이어는 웹뷰 배율이 정수배가
        // 아닐 때 다시 그려지지 않고 확대만 된다 — 125% 에서 팝오버 글자만 뭉갠다(100%·200%는 멀쩡).
        // 데스크톱은 창이 넉넉해서 스크롤이 필요 없다. 손수 짜던 시절에도 max-sm 에만 걸려 있었다.
        className={cn(
          'z-50 max-w-[var(--radix-popover-content-available-width)] border border-input bg-popover p-1.5 text-popover-foreground outline-none max-sm:max-h-[var(--radix-popover-content-available-height)] max-sm:overflow-y-auto',
          className,
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}
