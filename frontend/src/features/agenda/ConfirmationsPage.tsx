import { Check, ChevronLeft, ChevronRight, Copy, MessageCircle } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { Button } from '@/components/ui/button'
import { EmptyState, ErrorMessage, Spinner } from '@/components/ui/feedback'
import { Pill } from '@/components/ui/pill'
import { useToast } from '@/components/ui/toast'
import { describeError } from '@/lib/api'
import { dayOf, formatDayLong, formatTime, isValidDay, shiftDay, todayIn } from '@/lib/datetime'
import { formatPhone, whatsappHref } from '@/lib/phone'
import { useCurrentTenant } from '@/lib/tenant'
import type { ConfirmationRow } from '@/lib/types'
import { capitalize } from '@/lib/utils'

import { useAppointmentAction, useConfirmations } from './api'
import { PILL_STYLES, STATUS_LABELS } from './status'

/** Mensagem que a recepção envia do próprio WhatsApp, com o link para o cliente responder. */
export function confirmationMessage(row: ConfirmationRow, businessName: string, timeZone: string) {
  const firstName = row.customer_name.split(' ')[0]
  const when = `${formatDayLong(dayOf(row.starts_at, timeZone))}, às ${formatTime(row.starts_at, timeZone)}`
  return (
    `Olá, ${firstName}! Lembrete do seu horário em ${businessName}: ${row.service_name} com ` +
    `${row.professional_name}, ${when}.\n\nConfirme ou cancele por aqui: ${row.confirmation_url}`
  )
}

/**
 * Confirmações do dia (padrão: amanhã). A automação já pede a confirmação a quem tem
 * canal configurado; esta tela mostra quem respondeu e deixa a recepção cobrar o resto
 * pelo WhatsApp dela ou marcar como confirmado quem confirmou por telefone.
 */
export function ConfirmationsPage() {
  const { tenant, terms } = useCurrentTenant()
  const timeZone = tenant.timezone
  const tomorrow = shiftDay(todayIn(timeZone), 1)
  const [params, setParams] = useSearchParams()
  const dayParam = params.get('dia')
  const day = isValidDay(dayParam) ? dayParam : tomorrow
  const goTo = (next: string) => setParams(next === tomorrow ? {} : { dia: next })
  const confirmations = useConfirmations(day)
  const rows = confirmations.data?.results ?? []
  const confirmed = rows.filter((row) => row.status === 'confirmed').length

  return (
    <div className="max-w-4xl px-4 py-5 md:px-8 md:py-7">
      <Link to="/agenda" className="inline-flex items-center gap-1 text-sm text-graphite hover:text-ink">
        <ChevronLeft className="size-4" aria-hidden />
        Agenda
      </Link>
      <header className="mt-3 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight md:text-[28px]">Confirmações</h1>
          <p className="mt-1 text-sm text-graphite">
            {capitalize(formatDayLong(day))}
            {rows.length > 0 && `. ${confirmed} de ${rows.length} confirmados.`}
          </p>
        </div>
        <div className="flex items-center rounded-md border border-rule-strong bg-surface">
          <Button variant="ghost" size="icon" className="rounded-r-none" onClick={() => goTo(shiftDay(day, -1))}>
            <ChevronLeft aria-hidden />
            <span className="sr-only">Dia anterior</span>
          </Button>
          <Button variant="ghost" className="rounded-none border-x border-rule" disabled={day === tomorrow} onClick={() => goTo(tomorrow)}>
            Amanhã
          </Button>
          <Button variant="ghost" size="icon" className="rounded-l-none" onClick={() => goTo(shiftDay(day, 1))}>
            <ChevronRight aria-hidden />
            <span className="sr-only">Próximo dia</span>
          </Button>
        </div>
      </header>

      <div className="mt-6">
        {confirmations.isPending ? (
          <Spinner />
        ) : confirmations.isError ? (
          <ErrorMessage>{describeError(confirmations.error)}</ErrorMessage>
        ) : rows.length === 0 ? (
          <EmptyState>Nenhum {terms.appointment.toLowerCase()} em aberto neste dia.</EmptyState>
        ) : (
          <ul className="divide-y divide-rule rounded-lg border border-rule bg-surface">
            {rows.map((row) => (
              <ConfirmationItem key={row.id} row={row} />
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

function ConfirmationItem({ row }: { row: ConfirmationRow }) {
  const { tenant, terms } = useCurrentTenant()
  const toast = useToast()
  const action = useAppointmentAction()
  const [copied, setCopied] = useState(false)
  const timeZone = tenant.timezone
  const pending = row.status === 'scheduled'

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(row.confirmation_url)
      setCopied(true)
    } catch {
      toast({ tone: 'error', message: 'Não foi possível copiar. Use o botão do WhatsApp.' })
    }
  }

  const markConfirmed = () =>
    action
      .mutateAsync({ id: row.id, action: 'confirm' })
      .then(() => toast({ message: `${terms.appointment} de ${row.customer_name} confirmado.` }))
      .catch((exception: unknown) => toast({ tone: 'error', message: describeError(exception) }))

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <span className="w-12 text-[15px] font-semibold tabular-nums">{formatTime(row.starts_at, timeZone)}</span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <Link to={`/clientes/${row.customer}`} className="font-medium hover:underline">
            {row.customer_name}
          </Link>
          <Pill className={PILL_STYLES[row.status]}>{STATUS_LABELS[row.status]}</Pill>
        </span>
        <span className="block text-[13px] text-graphite">
          {row.service_name} com {row.professional_name}
          {row.customer_phone && `. ${formatPhone(row.customer_phone)}`}
          {pending && row.confirmation_requested_at
            ? `. Pedido automático enviado às ${formatTime(row.confirmation_requested_at, timeZone)}.`
            : ''}
        </span>
      </span>
      {pending && (
        <span className="flex flex-wrap gap-2">
          {row.customer_phone && (
            <Button asChild variant="secondary" size="sm">
              <a
                href={`${whatsappHref(row.customer_phone)}?text=${encodeURIComponent(confirmationMessage(row, tenant.name, timeZone))}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle aria-hidden />
                WhatsApp
                <span className="sr-only">(abre em nova aba)</span>
              </a>
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => void copy()}>
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
            {copied ? 'Link copiado' : 'Copiar link'}
          </Button>
          <Button variant="ghost" size="sm" disabled={action.isPending} onClick={() => void markConfirmed()}>
            Confirmou por telefone
          </Button>
        </span>
      )}
    </li>
  )
}
