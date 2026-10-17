import type { ComponentProps } from 'react'

import { cn } from '@/lib/utils'

export const fieldClasses =
  'w-full rounded-md border border-rule-strong bg-surface px-3 text-sm text-ink placeholder:text-graphite/70 aria-invalid:border-danger disabled:opacity-60'

/** Campos de formulário com o mesmo visual; `aria-invalid` pinta a borda de erro. */
export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input className={cn(fieldClasses, 'h-9', className)} {...props} />
}

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return <textarea className={cn(fieldClasses, 'min-h-20 py-2', className)} {...props} />
}

export function Select({ className, ...props }: ComponentProps<'select'>) {
  return <select className={cn(fieldClasses, 'h-9 pr-8', className)} {...props} />
}
