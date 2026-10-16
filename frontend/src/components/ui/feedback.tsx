import { CircleAlert, LoaderCircle } from 'lucide-react'
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

export function ErrorMessage({ children, className }: { children: ReactNode; className?: string }) {
  if (!children) return null
  return (
    <div role="alert" className={cn('flex gap-2 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger', className)}>
      <CircleAlert className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </div>
  )
}

export function Spinner({ label = 'Carregando', className }: { label?: string; className?: string }) {
  return (
    <output className={cn('inline-flex items-center gap-2 text-sm text-graphite', className)}>
      <LoaderCircle className="size-4 animate-spin" aria-hidden />
      {label}
    </output>
  )
}

export function FullPageSpinner() {
  return (
    <div className="grid min-h-dvh place-items-center">
      <Spinner />
    </div>
  )
}
