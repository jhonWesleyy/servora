import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

/** Lista simples de cadastros: uma linha por item, que abre o editor dele. */
export function SettingsList({ children }: { children: ReactNode }) {
  return <ul className="divide-y divide-rule overflow-hidden rounded-lg border border-rule bg-surface">{children}</ul>
}

interface ItemProps {
  title: string
  detail?: ReactNode
  inactive?: boolean
  onClick: () => void
}

export function SettingsListItem({ title, detail, inactive, onClick }: ItemProps) {
  return (
    <li>
      <button type="button" onClick={onClick} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-paper">
        <span className={cn('min-w-0 flex-1', inactive && 'text-graphite')}>
          <span className="block truncate font-medium">
            {title}
            {inactive && <span className="ml-2 rounded bg-ink/5 px-1.5 py-0.5 text-[12px] font-medium">Inativo</span>}
          </span>
          {detail && <span className="block truncate text-sm text-graphite">{detail}</span>}
        </span>
        <ChevronRight className="size-4 shrink-0 text-graphite" aria-hidden />
      </button>
    </li>
  )
}

export function ListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div aria-hidden className="animate-pulse divide-y divide-rule rounded-lg border border-rule bg-surface">
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className="px-4 py-3">
          <div className="h-3.5 w-40 rounded bg-rule" />
          <div className="mt-2 h-3 w-24 rounded bg-rule/70" />
        </div>
      ))}
    </div>
  )
}
