import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

/** Tailwind 类名合并的唯一入口：后写覆盖先写 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
