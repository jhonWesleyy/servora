import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleCheck, CircleX } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router'

import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { ErrorMessage, Spinner } from '@/components/ui/feedback'
import { Textarea } from '@/components/ui/input'
import { ApiError, api, describeError } from '@/lib/api'
import { formatDayShort } from '@/lib/datetime'
import type { PublicQuote } from '@/lib/types'
import { formatMoney } from '@/lib/utils'

type Decision = { kind: 'approve' } | { kind: 'reject'; reason: string }

/**
 * /orcamento/:token: o cliente final abre pelo link do WhatsApp, confere o orçamento e
 * aprova ou recusa. Sem login; o link vale só para aquele envio do orçamento. Aprovado,
 * a ordem de serviço é aberta na hora pela API.
 */
export function QuoteApprovalPage() {
  const { token = '' } = useParams()
  const path = `/public/quotes/${encodeURIComponent(token)}/`
  const queryClient = useQueryClient()
  const quote = useQuery({
    queryKey: ['public-quote', token],
    queryFn: () => api<PublicQuote>(path, { retryOnUnauthorized: false }),
    retry: false,
  })
  const decide = useMutation({
    mutationFn: (decision: Decision) =>
      api<PublicQuote>(`${path}${decision.kind}/`, {
        method: 'POST',
        body: decision.kind === 'reject' ? { reason: decision.reason } : {},
        retryOnUnauthorized: false,
      }),
    onSuccess: (data) => queryClient.setQueryData(['public-quote', token], data),
  })

  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="w-full max-w-md">
        {quote.isPending ? (
          <Spinner className="flex" label="Abrindo o orçamento" />
        ) : quote.isError ? (
          <>
            <h1 className="text-2xl font-semibold tracking-tight">Link indisponível</h1>
            <p className="mt-2 text-sm text-graphite">
              {quote.error instanceof ApiError && quote.error.status === 404
                ? 'Este link não vale mais: o orçamento pode ter sido atualizado. Peça o link atual à empresa.'
                : 'Não foi possível abrir o orçamento. Verifique a internet e recarregue a página.'}
            </p>
          </>
        ) : (
          <QuoteCard
            quote={quote.data}
            busy={decide.isPending}
            error={decide.isError ? describeError(decide.error) : null}
            onDecide={(decision) => decide.mutate(decision)}
          />
        )}
      </div>
    </main>
  )
}

function QuoteCard({
  quote,
  busy,
  error,
  onDecide,
}: {
  quote: PublicQuote
  busy: boolean
  error: string | null
  onDecide: (decision: Decision) => void
}) {
  const [step, setStep] = useState<'choose' | 'approve' | 'reject'>('choose')
  const [reason, setReason] = useState('')
  const hasDiscount = Number(quote.discount) > 0

  return (
    <>
      <p className="text-[15px] font-semibold tracking-tight">{quote.business_name}</p>
      <h1 className="mt-6 text-2xl font-semibold tracking-tight">Orçamento nº {quote.number}</h1>
      <p className="mt-1 text-sm text-graphite">
        Olá, {quote.customer_first_name}. Confira os serviços e os valores e responda por aqui.
      </p>

      <div className="mt-4 rounded-lg border border-rule bg-surface p-4 text-sm">
        <ul className="grid gap-3">
          {quote.items.map((item, index) => (
            <li key={index} className="flex items-start justify-between gap-4">
              <div>
                <p className="font-medium">{item.description}</p>
                <p className="text-graphite">
                  {quantityLabel(item.quantity)} × {formatMoney(item.unit_price)}
                </p>
              </div>
              <p className="tabular-nums">{formatMoney(item.total)}</p>
            </li>
          ))}
        </ul>
        <dl className="mt-4 grid gap-1 border-t border-rule pt-3">
          {hasDiscount && (
            <>
              <div className="flex justify-between text-graphite">
                <dt>Subtotal</dt>
                <dd className="tabular-nums">{formatMoney(quote.subtotal)}</dd>
              </div>
              <div className="flex justify-between text-graphite">
                <dt>Desconto</dt>
                <dd className="tabular-nums">− {formatMoney(quote.discount)}</dd>
              </div>
            </>
          )}
          <div className="flex justify-between text-base font-semibold">
            <dt>Total</dt>
            <dd className="tabular-nums">{formatMoney(quote.total)}</dd>
          </div>
        </dl>
        {quote.valid_until && (
          <p className="mt-3 text-graphite">
            {quote.is_expired ? 'Venceu em' : 'Válido até'} {formatDayShort(quote.valid_until)}
          </p>
        )}
        {quote.notes && <p className="mt-3 whitespace-pre-line border-t border-rule pt-3">{quote.notes}</p>}
      </div>

      <div className="mt-6" aria-live="polite">
        {quote.status === 'approved' && (
          <p className="flex items-start gap-2 font-medium text-confirmed">
            <CircleCheck className="mt-0.5 size-5 shrink-0" aria-hidden />
            Orçamento aprovado. {quote.business_name} vai entrar em contato para agendar a visita.
          </p>
        )}
        {quote.status === 'rejected' && (
          <p className="flex items-start gap-2 font-medium">
            <CircleX className="mt-0.5 size-5 shrink-0" aria-hidden />
            Orçamento recusado. Se mudar de ideia, fale com a empresa.
          </p>
        )}
        {quote.status === 'sent' && quote.is_expired && (
          <p className="text-sm text-graphite">A validade passou. Peça uma versão atualizada à empresa.</p>
        )}
      </div>

      {quote.can_respond && step === 'choose' && (
        <div className="mt-2 grid gap-2">
          <Button className="h-11" disabled={busy} onClick={() => setStep('approve')}>
            Aprovar orçamento
          </Button>
          <Button variant="secondary" className="h-11" disabled={busy} onClick={() => setStep('reject')}>
            Recusar
          </Button>
        </div>
      )}
      {quote.can_respond && step === 'approve' && (
        <div className="mt-2 grid gap-3 rounded-lg border border-rule bg-surface p-3">
          <p className="text-sm">
            Aprovar o orçamento de {formatMoney(quote.total)}? A empresa recebe a aprovação na hora e combina a visita
            com você.
          </p>
          <div className="flex gap-2">
            <Button disabled={busy} onClick={() => onDecide({ kind: 'approve' })}>
              Sim, aprovar
            </Button>
            <Button variant="secondary" onClick={() => setStep('choose')}>
              Voltar
            </Button>
          </div>
        </div>
      )}
      {quote.can_respond && step === 'reject' && (
        <div className="mt-2 grid gap-3 rounded-lg border border-rule bg-surface p-3">
          <Field label="Quer contar o motivo?" hint="Opcional. Ajuda a empresa a fazer uma proposta melhor.">
            <Textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={200} />
          </Field>
          <div className="flex gap-2">
            <Button variant="danger" disabled={busy} onClick={() => onDecide({ kind: 'reject', reason })}>
              Recusar orçamento
            </Button>
            <Button variant="secondary" onClick={() => setStep('choose')}>
              Voltar
            </Button>
          </div>
        </div>
      )}
      <ErrorMessage className="mt-4">{error}</ErrorMessage>
    </>
  )
}

/** "2" para quantidades inteiras, "1,5" para frações (a API manda "2.00", "1.50"). */
function quantityLabel(quantity: string) {
  return Number(quantity).toLocaleString('pt-BR', { maximumFractionDigits: 2 })
}
