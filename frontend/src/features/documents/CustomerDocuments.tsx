import { Link } from 'react-router'

import { EmptyState } from '@/components/ui/feedback'
import { formatDateShort } from '@/lib/datetime'
import { useCurrentTenant, useTenant } from '@/lib/tenant'
import { formatMoney } from '@/lib/utils'

import { useCustomerDocuments } from './api'
import { StatusPill } from './DocumentParts'
import { QUOTE_STATUS, WORK_ORDER_STATUS } from './labels'

/** Últimos orçamentos e OS na ficha do cliente, com atalhos para criar novos. */
export function CustomerDocuments({ customerId }: { customerId: string }) {
  const { tenant } = useCurrentTenant()
  const { can } = useTenant()
  const enabled = { quotes: can('quotes.view'), workOrders: can('work_orders.view') }
  const { quotes, workOrders } = useCustomerDocuments(customerId, enabled)
  if (!enabled.quotes && !enabled.workOrders) return null

  const rows = [
    ...(quotes.data?.results ?? []).map((quote) => ({
      key: `q${quote.id}`,
      to: `/orcamentos/${quote.id}`,
      title: `Orçamento #${quote.number}`,
      status: QUOTE_STATUS[quote.status],
      total: quote.total,
      created: quote.created_at,
    })),
    ...(workOrders.data?.results ?? []).map((order) => ({
      key: `w${order.id}`,
      to: `/ordens/${order.id}`,
      title: `OS #${order.number}`,
      status: WORK_ORDER_STATUS[order.status],
      total: order.total,
      created: order.created_at,
    })),
  ].sort((a, b) => b.created.localeCompare(a.created))

  return (
    <section aria-labelledby="documents-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="documents-title" className="text-lg font-semibold">
          Orçamentos e ordens de serviço
        </h2>
        <div className="flex gap-3 text-sm">
          {can('quotes.manage') && (
            <Link to={`/orcamentos/novo?cliente=${customerId}`} className="font-medium text-brand-fg hover:underline">
              Novo orçamento
            </Link>
          )}
          {can('work_orders.manage') && (
            <Link to={`/ordens/nova?cliente=${customerId}`} className="font-medium text-brand-fg hover:underline">
              Nova OS
            </Link>
          )}
        </div>
      </div>
      {quotes.isPending && workOrders.isPending ? null : rows.length === 0 ? (
<EmptyState className="mt-3 py-6">Nenhum orçamento ou ordem de serviço.</EmptyState>
      ) : (
        <ul className="mt-3 divide-y divide-rule rounded-lg border border-rule bg-surface">
          {rows.map((row) => (
            <li key={row.key}>
              <Link to={row.to} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm hover:bg-paper">
                <span className="font-medium">{row.title}</span>
                <StatusPill status={row.status} />
                <span className="text-[13px] text-graphite">{formatDateShort(row.created, tenant.timezone)}</span>
                <span className="ml-auto tabular-nums">{formatMoney(row.total)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
