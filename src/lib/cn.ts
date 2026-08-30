import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * 클래스 합치기 — 뒤에 온 유틸리티가 앞의 같은 속성을 덮는다.
 * `src/components/ui/` 의 컴포넌트가 기본 클래스와 호출부의 className 을 합칠 때 쓴다.
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
