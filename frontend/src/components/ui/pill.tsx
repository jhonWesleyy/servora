import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

/** Etiqueta curta de situação ("Rascunho", "Lead", "Você"); a cor vem em `className`. */
export function Pill({ className, children }: { className?: string; children: ReactNode }) {
  return <span className={cn('rounded px-1.5 py-0.5 text-[12px] font-medium whitespace-nowrap', className)}>{children}</span>
}
