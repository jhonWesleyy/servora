import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'

import { Button } from '@/components/ui/button'
import { ChoiceChips } from '@/components/ui/chips'
import { EmptyState, ErrorMessage, LoadMore, Spinner } from '@/components/ui/feedback'
import { Pill } from '@/components/ui/pill'
import { SearchField } from '@/components/ui/search-field'
import type { Page } from '@/lib/types'
import type { UrlFilters } from '@/lib/useUrlFilters'
import { cn, formatMoney } from '@/lib/utils'

/** Coluna extra da tabela (a primeira, número e cliente, e a última, total, são fixas). */
export interface Column<T> {
  header: string
  render: (row: T) => ReactNode
  /** Esconde a coluna abaixo deste tamanho de tela. */
  from?: 'sm' | 'md'
}

type DocumentRow = { id: string; number: number; customer_name: string; total: string }

interface Props<T extends DocumentRow> {
  title: string
  /** Rótulo do botão de criar; ausente quando o papel não pode criar. */
  newLabel?: string
  newPath?: string
  statuses: Record<string, { label: string; pill: string }>
  statusOf: (row: T) => string
  columns: Column<T>[]
  emptyMessage: string
  filters: UrlFilters
  query: UseInfiniteQueryResult<InfiniteData<Page<T>>>
}

const HIDDEN_BELOW = { sm: 'hidden sm:table-cell', md: 'hidden md:table-cell' }

/**
 * Tela de lista comum a orçamentos e ordens de serviço. Cada página faz a própria
 * consulta e entrega aqui os dados e os filtros (busca e situação, na URL).
 */
export function DocumentList<T extends DocumentRow>({
  title,
  newLabel,
  newPath = 'novo',
  statuses,
  statusOf,
  columns,
  emptyMessage,
  filters,
  query,
}: Props<T>) {
  const navigate = useNavigate()
  const rows = query.data?.pages.flatMap((page) => page.results) ?? []
  const searched = filters.debounced.trim()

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
        <SearchField
          label={`Buscar em ${title.toLowerCase()}`}
          placeholder="Número, nome ou telefone"
          value={filters.search}
          onChange={(value) => filters.update('busca', value)}
          className="lg:w-80"
        />
        <ChoiceChips
          legend="Filtrar por situação"
          options={[{ value: '', label: 'Todos' }, ...Object.entries(statuses).map(([value, s]) => ({ value, label: s.label }))]}
          value={filters.status}
          onChange={(value) => filters.update('status', value)}
        />
      </div>

      <div className="mt-5 max-w-5xl">
        {query.isPending ? (
          <Spinner />
        ) : query.isError ? (
          <ErrorMessage>Não foi possível carregar a lista. Recarregue a página.</ErrorMessage>
        ) : rows.length === 0 ? (
          <EmptyState>
            {searched ? `Nada encontrado para "${searched}".` : filters.status ? 'Nada nesta situação.' : emptyMessage}
          </EmptyState>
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
                      <th
                        key={column.header}
                        scope="col"
                        className={cn('px-4 py-2 font-medium', column.from && HIDDEN_BELOW[column.from])}
                      >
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
                      // O número é o link de verdade (teclado, botão do meio); clicar na linha é um atalho de mouse.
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
                            {state && <Pill className={state.pill}>{state.label}</Pill>}
                          </span>
                          <span className="block truncate text-[13px] text-graphite">{row.customer_name}</span>
                        </td>
                        {columns.map((column) => (
                          <td
                            key={column.header}
                            className={cn('px-4 py-2.5 text-graphite', column.from && HIDDEN_BELOW[column.from])}
                          >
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
            <LoadMore query={query} shown={rows.length} />
          </>
        )}
      </div>
    </div>
  )
}
