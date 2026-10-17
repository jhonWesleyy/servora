import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query'
import { CircleAlert, LoaderCircle } from 'lucide-react'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/** Erro em destaque, anunciado a leitores de tela (`role="alert"`); não renderiza nada sem texto. */
export function ErrorMessage({ children, className }: { children: ReactNode; className?: string }) {
  if (!children) return null
  return (
    <div role="alert" className={cn('flex gap-2 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger', className)}>
      <CircleAlert className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </div>
  )
}

/** Indicador de carregamento com texto (lido por leitores de tela). */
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

/** Caixa tracejada de lista vazia ou sem resultado; o texto diz o que fazer a seguir. */
export function EmptyState({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p
      className={cn(
        'rounded-lg border border-dashed border-rule-strong bg-surface px-4 py-8 text-center text-sm text-graphite',
        className,
      )}
    >
      {children}
    </p>
  )
}

/** "Mostrar mais (N restantes)" para listas paginadas com `useInfiniteQuery`. */
export function LoadMore({
  query,
  shown,
}: {
  query: UseInfiniteQueryResult<InfiniteData<{ count: number }>>
  shown: number
}) {
  if (!query.hasNextPage) return null
  const total = query.data?.pages[0]?.count ?? shown
  return (
    <Button
      variant="secondary"
      className="mt-3"
      disabled={query.isFetchingNextPage}
      onClick={() => void query.fetchNextPage()}
    >
      {query.isFetchingNextPage ? 'Carregando…' : `Mostrar mais (${total - shown} restantes)`}
    </Button>
  )
}
