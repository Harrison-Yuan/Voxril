import { cn } from '@/lib/utils'

export type ButtonVariant = 'gradient' | 'outline' | 'ghost'
export type ButtonSize = 'sm' | 'md' | 'lg' | 'xl'

const base =
  'inline-flex items-center justify-center whitespace-nowrap font-medium transition-all duration-200 disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98]'

const variants: Record<ButtonVariant, string> = {
  gradient: 'bg-brand-gradient text-white hover:opacity-90 hover:shadow-glow',
  outline: 'border border-line-2 text-ink-primary hover:bg-surface-3 hover:border-line-3',
  ghost: 'text-ink-secondary hover:text-white hover:bg-surface-2',
}

const sizes: Record<ButtonSize, string> = {
  sm: 'h-9 rounded-full px-4 text-sm',
  md: 'h-10 rounded-full px-5 text-sm',
  lg: 'h-11 rounded-full px-7 text-sm',
  xl: 'h-12 rounded-full px-8 text-base',
}

/** 全站按钮/链接按钮的唯一外观出口 */
export function buttonVariants({
  variant = 'gradient',
  size = 'md',
}: {
  variant?: ButtonVariant
  size?: ButtonSize
} = {}) {
  return cn(base, variants[variant], sizes[size])
}
