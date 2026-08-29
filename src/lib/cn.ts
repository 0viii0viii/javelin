import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** 클래스 합치기 — 뒤에 온 유틸리티가 앞의 같은 속성을 덮는다. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
