import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/cn';

/**
 * shadcn/ui 의 Button 이되, **variant 목록은 shadcn 기본값이 아니라 이 앱에 실제로 있던 모양**이다.
 * default/destructive/outline/secondary/ghost/link 를 그대로 받으면 우리 화면에 쓸 것이 하나도 없다.
 * 아래 셋은 각각 클래스 문자열이 5~6번씩 반복되던 자리를 그대로 옮긴 것이다.
 *
 *   icon   아이콘만 있는 작은 버튼 (복사·삭제·닫기 …)
 *   chip   테두리만 있는 작은 알약 (오늘·내일·매주 …)
 *   row    팝오버 안의 전폭 메뉴 줄
 *
 * `selected` 는 고른 칩(반복 주기·일정 종류·공간 전환처럼 하나를 고르는 자리)에 쓴다.
 *
 * 새 모양이 필요하면 variant 를 추가한다 — 호출부에 className 을 길게 다는 쪽으로 돌아가지 않는다.
 * (초점 표시는 theme.css 의 :focus-visible 이 전역으로 준다.)
 */
const button = cva('', {
  variants: {
    variant: {
      icon: 'grid place-items-center text-faint hover:text-foreground',
      chip: 'border border-input text-muted-foreground hover:border-foreground hover:text-foreground disabled:opacity-30 disabled:hover:border-input',
      row: 'flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm text-foreground hover:bg-accent disabled:opacity-40 disabled:hover:bg-transparent',
    },
    size: {
      sm: '',
      md: '',
    },
    /** 고른 상태. hover:text-foreground 가 그대로 남으면 foreground 위 foreground 가 되어 글자가 사라진다. */
    selected: {
      true: 'border-foreground bg-foreground text-background hover:border-foreground hover:text-background',
      false: '',
    },
  },
  compoundVariants: [
    { variant: 'icon', size: 'sm', class: 'size-5' },
    { variant: 'icon', size: 'md', class: 'size-6' },
    { variant: 'chip', size: 'sm', class: 'px-2 py-0.5 text-2xs' },
    { variant: 'chip', size: 'md', class: 'px-2 py-1 text-2xs' },
  ],
  defaultVariants: { variant: 'chip', size: 'md', selected: false },
});

export function Button({
  className,
  variant,
  size,
  selected,
  ...props
}: React.ComponentProps<'button'> & VariantProps<typeof button>) {
  return (
    <button type="button" className={cn(button({ variant, size, selected }), className)} {...props} />
  );
}
