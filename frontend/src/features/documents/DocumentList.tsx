import type { UseInfiniteQueryResult, InfiniteData } from '@tanstack/react-query'
import { Plus, Search } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'

import { Button } from '@/components/ui/button'
import { ErrorMessage, Spinner } from '@/components/ui/feedback'
import { Input } from '@/components/ui/input'
import { useDebouncedValue } from '@/lib/useDebouncedValue'
import type { Page } from '@/lib/types'
import { cn, formatMoney } from '@/lib/utils'

export interface Column<T> {
  header: string
  render: (row: T) => ReactNode
  /** Hidden below this breakpoint. */
  from?: 'sm' | 'md'
}

interface Props<T extends { id: string; number: number; customer_name: string; total: string }> {
  title: string
  newLabel?: string
  newPath?: string
  statuses: Record<string, { label: string; pill: string }>
  /** Status of a row; the pill sits next to the number. */
  statusOf: (row: T) => string
  columns: Column<T>[]
  emptyMessage: string
  params: ListParams
  query: UseInfiniteQueryResult<InfiniteData<Page<T>>>
}

export interface ListParams {
  search: string
  /** `search` after the user stops typing: what the query uses. */
  debounced: string
  status: string
  update: (key: 'busca' | 'status', value: string) => void
}

/** Search and status filter kept in the URL, so "back" from a document returns to the same list. */
export function useListParams(statuses: Record<string, unknown>): ListParams {
  const [params, setParams] = useSearchParams()
  const search = params.get('busca') ?? ''
  const statusParam = params.get('status') ?? ''
  const update = (key: 'busca' | 'status', value: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (value) next.set(key, value)
        else next.delete(key)
        return next
      },
      { replace: true },
    )
  return { search, debounced: useDebouncedValue(search), status: statusParam in statuses ? statusParam : '', update }
}

/** List screen shared by quotes and work orders (each page runs its own query). */
export function DocumentList<T extends { id: string; number: number; customer_name: string; total: string }>({
  title,
  newLabel,
  newPath = 'novo',
  statuses,
  statusOf,
  columns,
  emptyMessage,
  params: { search, debounced, status, update },
  query,
}: Props<T>) {
  const navigate = useNavigate()
  const rows = query.data?.pages.flatMap((page) => page.results) ?? []
  const total = query.data?.pages[0]?.count ?? 0
  const hidden = (from?: 'sm' | 'md') => (from === 'sm' ? 'hidden sm:table-cell' : from === 'md' ? 'hidden md:table-cell' : '')

  return (
    <div className="px-4 py-5 md:px-8 md:py-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight md:text-[28px]">{title}</h1>
        {newLabel && (
          <Button onClick={() => navigate(newPath)}>
            <Plus aria-hidden />
            {newLabel}
          </Button>
        )}
      </div>

      <div className="mt-5 flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative lg:w-80">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-graphite" aria-hidden />
          <Input
            type="search"
            aria-label={`Buscar em ${title.toLowerCase()}`}
            placeholder="Número, nome ou telefone"
            value={search}
            onChange={(event) => update('busca', event.target.value)}
            className="pl-9"
          />
        </div>
        <fieldset className="-mx-4 flex gap-1 overflow-x-auto px-4 lg:mx-0 lg:px-0">
          <legend className="sr-only">Filtrar por situação</legend>
          {[['', 'Todos'] as const, ...Object.entries(statuses).map(([value, s]) => [value, s.label] as const)].map(
            ([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={status === value}
                onClick={() => update('status', value)}
                className={cn(
                  'shrink-0 rounded-full border px-3 py-1 text-sm font-medium',
                  status === value ? 'border-transparent bg-ink text-paper' : 'border-rule-strong text-graphite hover:text-ink',
                )}
              >
                {label}
              </button>
            ),
          )}
        </fieldset>
      </div>

      <div className="mt-5 max-w-5xl">
        {query.isPending ? (
          <Spinner />
        ) : query.isError ? (
          <ErrorMessage>Não foi possível carregar a lista. Recarregue a página.</ErrorMessage>
        ) : rows.length === 0 ? (
          <p className="rounded-lg border border-dashed border-rule-strong bg-surface px-4 py-8 text-center text-sm text-graphite">
            {debounced.trim() ? `Nada encontrado para "${debounced.trim()}".` : status ? 'Nada nesta situação.' : emptyMessage}
          </p>
        ) : (
          <>
            <div className="overflow-hidden rounded-lg border border-rule bg-surface">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-rule text-[13px] text-graphite">
                  <tr>
                    <th scope="col" className="px-4 py-2 font-medium">
                      Nº e cliente
                    </th>
                    {columns.map((column) => (
                      <th key={column.header} scope="col" className={cn('px-4 py-2 font-medium', hidden(column.from))}>
                        {column.header}
                      </th>
                    ))}
                    <th scope="col" className="px-4 py-2 text-right font-medium">
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {rows.map((row) => {
                    const state = statuses[statusOf(row)]
                    return (
                      // The number is the real link; the row click is a mouse shortcut.
                      <tr key={row.id} className="cursor-pointer hover:bg-paper" onClick={() => navigate(row.id)}>
                        <td className="px-4 py-2.5">
                          <span className="flex flex-wrap items-center gap-x-2">
                            <Link
                              to={row.id}
                              onClick={(event) => event.stopPropagation()}
                              className="font-medium tabular-nums hover:underline"
                            >
                              #{row.number}
                            </Link>
                            <span className={cn('rounded px-1.5 py-0.5 text-[12px] font-medium', state?.pill)}>
                              {state?.label}
                            </span>
                          </span>
                          <span className="block truncate text-[13px] text-graphite">{row.customer_name}</span>
                        </td>
                        {columns.map((column) => (
                          <td key={column.header} className={cn('px-4 py-2.5 text-graphite', hidden(column.from))}>
                            {column.render(row)}
                          </td>
                        ))}
                        <td className="px-4 py-2.5 text-right font-medium tabular-nums">{formatMoney(row.total)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {query.hasNextPage && (
              <Button
                variant="secondary"
                className="mt-3"
                disabled={query.isFetchingNextPage}
                onClick={() => void query.fetchNextPage()}
              >
                {query.isFetchingNextPage ? 'Carregando…' : `Mostrar mais (${total - rows.length} restantes)`}
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  )
}
