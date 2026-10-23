import { Link2, MessageCircle } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'

import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { ErrorMessage, Spinner } from '@/components/ui/feedback'
import { Input } from '@/components/ui/input'
import { useToast } from '@/components/ui/toast'
import { useCustomer } from '@/features/customers/api'
import { ApiError, describeError } from '@/lib/api'
import { formatDateShort, formatDayShort, shiftDay, todayIn } from '@/lib/datetime'
import { whatsappHref } from '@/lib/phone'
import { useCurrentTenant, useTenant } from '@/lib/tenant'
import { useUrlFilters } from '@/lib/useUrlFilters'
import type { Quote, WorkOrder } from '@/lib/types'
import { formatMoney } from '@/lib/utils'

import { useDeleteQuote, useQuote, useQuoteAction, useQuotes, useSaveQuote, type QuoteAction } from './api'
import { DocumentEditor, type ChosenCustomer } from './DocumentEditor'
import { DocumentList } from './DocumentList'
import { AddressLine, BackLink, ConfirmDialog, DocumentSummary, StatusPill, sentence } from './DocumentParts'
import { QUOTE_STATUS } from './labels'


/** Lista de orçamentos. */
export function QuotesPage() {
  const { tenant } = useCurrentTenant()
  const { can } = useTenant()
  const filters = useUrlFilters(Object.keys(QUOTE_STATUS))
  const query = useQuotes(filters.debounced, filters.status as Quote['status'] | '')
  return (
    <DocumentList<Quote>
      title="Orçamentos"
      newLabel={can('quotes.manage') ? 'Novo orçamento' : undefined}
      statuses={QUOTE_STATUS}
      statusOf={(quote) => quote.status}
      filters={filters}
      query={query}
      emptyMessage="Nenhum orçamento ainda. Crie o primeiro para enviar ao cliente."
      columns={[
        {
          header: 'Validade',
          from: 'sm',
          render: (quote) =>
            quote.is_expired ? (
              <span className="text-warn">Vencido</span>
            ) : quote.valid_until ? (
              formatDayShort(quote.valid_until)
            ) : (
              '—'
            ),
        },
        { header: 'Criado em', from: 'md', render: (quote) => formatDateShort(quote.created_at, tenant.timezone) },
      ]}
    />
  )
}

function ValidityField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <Field label="Válido até" hint="Depois desta data o orçamento não pode ser aprovado sem revisão." className="sm:max-w-56">
      <Input type="date" value={value} onChange={(event) => onChange(event.target.value)} />
    </Field>
  )
}

/** Novo orçamento (nasce como rascunho, com validade sugerida de 15 dias). */
export function NewQuotePage() {
  const { tenant } = useCurrentTenant()
  const navigate = useNavigate()
  const toast = useToast()
  const save = useSaveQuote()
  // Aberto pela ficha do cliente: /orcamentos/novo?cliente=<id>.
  const [params] = useSearchParams()
  const customerId = params.get('cliente') ?? ''
  const customer = useCustomer(customerId)
  const [validUntil, setValidUntil] = useState(() => shiftDay(todayIn(tenant.timezone), 15))

  if (customerId && customer.isPending) return <Spinner className="m-8 flex" />
  const chosen: ChosenCustomer | null = customer.data
    ? { id: customer.data.id, name: customer.data.full_name, phone: customer.data.phone }
    : null

  return (
    <div className="max-w-5xl px-4 py-5 md:px-8 md:py-7">
      <BackLink to="/orcamentos">Orçamentos</BackLink>
      <h1 className="mt-3 mb-6 text-2xl font-semibold tracking-tight md:text-[28px]">Novo orçamento</h1>
      <DocumentEditor
        initial={{ customer: chosen, notes: '', discount: '0.00', items: [] }}
        newCustomerStatus="lead"
        extraFields={<ValidityField value={validUntil} onChange={setValidUntil} />}
        submitLabel="Criar rascunho"
        submittingLabel="Criando…"
        onSubmit={async (body) => {
          const quote = await save.mutateAsync({ ...body, valid_until: validUntil || null })
          toast({ message: `Orçamento #${quote.number} criado como rascunho. Revise e envie ao cliente.` })
          navigate(`/orcamentos/${quote.id}`, { replace: true })
        }}
      />
    </div>
  )
}

/** Orçamento: edição enquanto rascunho e as ações de cada situação (enviar, aprovar, recusar, gerar OS). */
export function QuotePage() {
  const { quoteId = '' } = useParams()
  const quote = useQuote(quoteId)
  return (
    <div className="max-w-5xl px-4 py-5 md:px-8 md:py-7">
      <BackLink to="/orcamentos">Orçamentos</BackLink>
      {quote.isPending ? (
        <Spinner className="mt-6 flex" />
      ) : quote.isError ? (
        <ErrorMessage className="mt-6">
          {quote.error instanceof ApiError && quote.error.status === 404
            ? 'Não encontramos este orçamento. Ele pode ter sido excluído.'
            : 'Não foi possível carregar o orçamento. Recarregue a página.'}
        </ErrorMessage>
      ) : (
        <QuoteDetail quote={quote.data} />
      )}
    </div>
  )
}

/** Mensagem para o cliente, enviada pelo WhatsApp da própria empresa (nada é enviado automaticamente),
 * com o link para ele aprovar ou recusar sozinho. */
export function quoteMessage(quote: Quote, companyName: string) {
  const lines = quote.items.map(
    (item) => `• ${item.quantity.replace(/\.00$/, '').replace('.', ',')} x ${item.description}: ${formatMoney(item.total ?? 0)}`,
  )
  return [
    `Orçamento nº ${quote.number} de ${companyName}`,
    '',
    ...lines,
    '',
    ...(Number(quote.discount) > 0 ? [`Desconto: ${formatMoney(quote.discount)}`] : []),
    `Total: ${formatMoney(quote.total)}`,
    // O mês abreviado já termina em ponto ("30 de out.").
    ...(quote.valid_until ? [`Válido até ${formatDayShort(quote.valid_until)}`] : []),
    ...(quote.notes ? ['', quote.notes] : []),
    ...(quote.approval_url ? ['', `Para aprovar ou recusar, use este link: ${quote.approval_url}`] : []),
  ].join('\n')
}

function QuoteDetail({ quote }: { quote: Quote }) {
  const { tenant } = useCurrentTenant()
  const { can } = useTenant()
  const navigate = useNavigate()
  const toast = useToast()
  const save = useSaveQuote()
  const act = useQuoteAction()
  const remove = useDeleteQuote()
  const [validUntil, setValidUntil] = useState(quote.valid_until ?? '')
  const [dialog, setDialog] = useState<'reject' | 'delete' | null>(null)
  const [copied, setCopied] = useState(false)
  const timeZone = tenant.timezone
  const manage = can('quotes.manage')
  const status = QUOTE_STATUS[quote.status]

  const run = async (action: QuoteAction, message: string, reason?: string) => {
    const result = await act.mutateAsync({ id: quote.id, action, reason })
    if (action === 'convert') {
      const workOrder = result as WorkOrder
      toast({ message: `Ordem de serviço #${workOrder.number} aberta a partir deste orçamento.` })
      navigate(`/ordens/${workOrder.id}`)
    } else {
      toast({ message })
    }
  }
  const copyLink = async () => {
    if (!quote.approval_url) return
    try {
      await navigator.clipboard.writeText(quote.approval_url)
      setCopied(true)
    } catch {
      toast({ tone: 'error', message: 'Não foi possível copiar. Use o botão do WhatsApp.' })
    }
  }
  const tryRun = (action: QuoteAction, message: string) =>
    run(action, message).catch((exception: unknown) => toast({ tone: 'error', message: describeError(exception) }))

  const dates = [
    `Criado em ${formatDateShort(quote.created_at, timeZone)}`,
    quote.sent_at && `enviado em ${formatDateShort(quote.sent_at, timeZone)}`,
    quote.decided_at && `${quote.status === 'rejected' ? 'recusado' : 'aprovado'} em ${formatDateShort(quote.decided_at, timeZone)}`,
    quote.valid_until && `válido até ${formatDayShort(quote.valid_until)}`,
  ].filter(Boolean)

  return (
    <>
      <header className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight md:text-[28px]">Orçamento #{quote.number}</h1>
            <StatusPill status={status} />
            {quote.is_expired && <StatusPill status={{ label: 'Vencido', pill: 'bg-warn-soft text-warn' }} />}
          </div>
          <p className="mt-1 text-sm">
            <Link to={`/clientes/${quote.customer}`} className="font-medium text-brand-fg hover:underline">
              {quote.customer_name}
            </Link>
            <span className="text-graphite">. {sentence(dates.join(', '))}</span>
          </p>
          <AddressLine summary={quote.address_summary} />
          {quote.rejection_reason && <p className="mt-1 text-sm text-graphite">Motivo da recusa: {quote.rejection_reason}</p>}
        </div>

        <div className="flex flex-wrap gap-2">
          {(quote.status === 'sent' || quote.status === 'approved') && (
            <Button asChild variant="secondary">
              <a
                href={`${quote.customer_phone ? whatsappHref(quote.customer_phone) : 'https://wa.me/'}?text=${encodeURIComponent(quoteMessage(quote, tenant.name))}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle aria-hidden />
                Enviar pelo WhatsApp
                <span className="sr-only">(abre em nova aba)</span>
              </a>
            </Button>
          )}
          {quote.approval_url && (
            <Button variant="secondary" onClick={() => void copyLink()}>
              <Link2 aria-hidden />
              {copied ? 'Link copiado' : 'Copiar link'}
            </Button>
          )}
          {manage && quote.status === 'draft' && (
            <>
              <Button variant="ghost" className="text-danger hover:text-danger" onClick={() => setDialog('delete')}>
                Excluir
              </Button>
              <Button
                disabled={act.isPending}
                onClick={() =>
                  void tryRun('send', `Orçamento #${quote.number} pronto. Envie pelo WhatsApp para o cliente aprovar pelo link.`)
                }
              >
                Gerar link para o cliente
              </Button>
            </>
          )}
          {manage && quote.status === 'sent' && (
            <>
              <Button variant="ghost" disabled={act.isPending} onClick={() => void tryRun('revise', 'Orçamento voltou para rascunho.')}>
                Editar
              </Button>
              <Button variant="secondary" onClick={() => setDialog('reject')}>
                Recusado
              </Button>
              <Button
                variant="secondary"
                disabled={act.isPending || quote.is_expired}
                title={
                  quote.is_expired
                    ? 'Vencido: edite e envie de novo com outra validade.'
                    : 'Para quando o cliente aprovou por telefone ou pessoalmente.'
                }
                onClick={() => void tryRun('approve', `Orçamento #${quote.number} aprovado.`)}
              >
                Aprovado
              </Button>
            </>
          )}
          {manage && quote.status === 'rejected' && (
            <Button variant="secondary" disabled={act.isPending} onClick={() => void tryRun('revise', 'Orçamento reaberto como rascunho.')}>
              Reabrir como rascunho
            </Button>
          )}
          {manage && quote.status === 'approved' && can('work_orders.manage') && (
            <Button disabled={act.isPending} onClick={() => void tryRun('convert', '')}>
              Abrir ordem de serviço
            </Button>
          )}
          {quote.work_order && (
            <Button asChild variant="secondary">
              <Link to={`/ordens/${quote.work_order}`}>Ver OS #{quote.work_order_number}</Link>
            </Button>
          )}
        </div>
      </header>

      {quote.status === 'sent' && !quote.is_expired && (
        <p className="mt-4 rounded-md bg-brand-soft px-3 py-2 text-sm">
          Esperando o cliente. Quando ele aprovar pelo link, a ordem de serviço é aberta sozinha. Se ele responder por
          telefone, registre com "Aprovado" ou "Recusado".
        </p>
      )}
      {quote.is_expired && manage && (
        <p className="mt-4 rounded-md bg-warn-soft px-3 py-2 text-sm text-warn">
          A validade passou. Use "Editar", ajuste a data e gere um novo link para o cliente.
        </p>
      )}

      <div className="mt-6">
        {manage && quote.status === 'draft' ? (
          <DocumentEditor
            key={quote.updated_at}
            initial={{
              customer: { id: quote.customer, name: quote.customer_name, phone: quote.customer_phone },
              address: quote.address,
              notes: quote.notes,
              discount: quote.discount,
              items: quote.items,
            }}
            newCustomerStatus="lead"
            extraFields={<ValidityField value={validUntil} onChange={setValidUntil} />}
            submitLabel="Salvar rascunho"
            submittingLabel="Salvando…"
            onSubmit={async (body) => {
              await save.mutateAsync({ id: quote.id, ...body, valid_until: validUntil || null })
              toast({ message: 'Rascunho salvo.' })
            }}
          />
        ) : (
          <DocumentSummary
            items={quote.items}
            subtotal={quote.subtotal}
            discount={quote.discount}
            total={quote.total}
            notes={quote.notes}
          />
        )}
      </div>

      {dialog === 'reject' && (
        <ConfirmDialog
          title="Orçamento recusado"
          description="Registre que o cliente não aceitou. Dá para reabrir depois como rascunho."
          textLabel="Motivo"
          confirmLabel="Registrar recusa"
          onConfirm={(reason) => run('reject', 'Recusa registrada.', reason)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'delete' && (
        <ConfirmDialog
          title={`Excluir o orçamento #${quote.number}?`}
          description="Só rascunhos podem ser excluídos. O número não é reaproveitado."
          confirmLabel="Excluir rascunho"
          danger
          onConfirm={async () => {
            await remove.mutateAsync(quote.id)
            toast({ message: `Orçamento #${quote.number} excluído.` })
            navigate('/orcamentos', { replace: true })
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  )
}
