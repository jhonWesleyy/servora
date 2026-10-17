import { zodResolver } from '@hookform/resolvers/zod'
import { CalendarPlus, ChevronLeft, Mail, MessageCircle, Phone } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useParams } from 'react-router'

import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { ErrorMessage, Spinner } from '@/components/ui/feedback'
import { Input, Select, Textarea } from '@/components/ui/input'
import { useToast } from '@/components/ui/toast'
import { useProfessionals, useServices } from '@/features/agenda/api'
import { NewAppointmentDialog } from '@/features/agenda/NewAppointmentDialog'
import { CustomerDocuments } from '@/features/documents/CustomerDocuments'
import { PILL_STYLES, STATUS_LABELS as APPOINTMENT_STATUS_LABELS } from '@/features/agenda/status'
import { ApiError } from '@/lib/api'
import { dayOf, formatDateShort, formatDayLong, formatTime, todayIn } from '@/lib/datetime'
import { formatPhone, telHref, whatsappHref } from '@/lib/phone'
import { useCurrentTenant, useTenant } from '@/lib/tenant'
import type { ConsentChannel, Customer } from '@/lib/types'
import { cn, formatMoney } from '@/lib/utils'

import { useCustomer, useCustomerCount, useCustomerHistory, useSaveCustomer, useSetConsent } from './api'
import {
  CHANNEL_LABELS,
  SOURCE_LABELS,
  STATUS_LABELS,
  STATUS_PILLS,
  customerSchema,
  type CustomerForm,
} from './labels'

export function CustomerPage() {
  const { customerId = '' } = useParams()
  const { terms } = useCurrentTenant()
  const customer = useCustomer(customerId)

  return (
    <div className="px-4 py-5 md:px-8 md:py-7">
      <Link to=".." relative="path" className="inline-flex items-center gap-1 text-sm text-graphite hover:text-ink">
        <ChevronLeft className="size-4" aria-hidden />
        {terms.customers}
      </Link>
      {customer.isPending ? (
        <Spinner className="mt-6 flex" />
      ) : customer.isError ? (
        <ErrorMessage className="mt-6">
          {customer.error instanceof ApiError && customer.error.status === 404
            ? 'Não encontramos este cadastro. Confira o link ou procure na lista.'
            : 'Não foi possível carregar o cadastro. Recarregue a página.'}
        </ErrorMessage>
      ) : (
        <CustomerDetail customer={customer.data} />
      )}
    </div>
  )
}

function CustomerDetail({ customer }: { customer: Customer }) {
  const { tenant, terms } = useCurrentTenant()
  const { can } = useTenant()
  const toast = useToast()
  const [booking, setBooking] = useState(false)
  const services = useServices()
  const professionals = useProfessionals()
  const timeZone = tenant.timezone

  return (
    <>
      <header className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight md:text-[28px]">{customer.full_name}</h1>
            <span className={cn('rounded px-1.5 py-0.5 text-[12px] font-medium', STATUS_PILLS[customer.status])}>
              {STATUS_LABELS[customer.status]}
            </span>
          </div>
          <ContactLinks customer={customer} />
        </div>
        {can('scheduling.manage') && customer.status !== 'inactive' && (
          <Button onClick={() => setBooking(true)} disabled={!services.data || !professionals.data}>
            <CalendarPlus aria-hidden />
            {terms.newAppointment}
          </Button>
        )}
      </header>

      <div className="mt-6 grid max-w-6xl gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <div className="grid gap-8">
          <Summary customer={customer} />
          <History customerId={customer.id} />
          <CustomerDocuments customerId={customer.id} />
        </div>
        <div className="grid gap-8">
          <DataSection key={customer.updated_at} customer={customer} />
          <ConsentSection customer={customer} />
        </div>
      </div>

      {booking && services.data && professionals.data && (
        <NewAppointmentDialog
          open
          onOpenChange={(open) => !open && setBooking(false)}
          defaults={{ day: todayIn(timeZone), customer }}
          services={services.data}
          professionals={professionals.data}
          onCreated={(appointment) =>
            toast({
              message: `${terms.appointment} de ${customer.full_name} marcado para ${formatTime(appointment.starts_at, timeZone)}, ${formatDayLong(dayOf(appointment.starts_at, timeZone))}.`,
            })
          }
        />
      )}
    </>
  )
}

function ContactLinks({ customer }: { customer: Customer }) {
  if (!customer.phone && !customer.email) {
    return <p className="mt-1 text-sm text-graphite">Sem telefone ou e-mail cadastrado.</p>
  }
  return (
    <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
      {customer.phone && (
        <>
          <a href={telHref(customer.phone)} className="inline-flex items-center gap-1.5 tabular-nums hover:underline">
            <Phone className="size-3.5 text-graphite" aria-hidden />
            {formatPhone(customer.phone)}
          </a>
          <a
            href={whatsappHref(customer.phone)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 font-medium text-brand-fg hover:underline"
          >
            <MessageCircle className="size-3.5" aria-hidden />
            WhatsApp
            <span className="sr-only">(abre em nova aba)</span>
          </a>
        </>
      )}
      {customer.email && (
        <a href={`mailto:${customer.email}`} className="inline-flex items-center gap-1.5 hover:underline">
          <Mail className="size-3.5 text-graphite" aria-hidden />
          {customer.email}
        </a>
      )}
    </p>
  )
}

function Summary({ customer }: { customer: Customer }) {
  const { tenant, terms } = useCurrentTenant()
  const timeZone = tenant.timezone
  const visits = useCustomerCount(customer.id, 'completed')
  const noShows = useCustomerCount(customer.id, 'no_show')
  const next = customer.next_appointment_at

  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-rule bg-rule sm:grid-cols-4">
      <SummaryItem label={`Próximo ${terms.appointment.toLowerCase()}`}>
        {next ? (
          <Link to={`/agenda?dia=${dayOf(next, timeZone)}`} className="hover:underline">
            {formatDateShort(next, timeZone)}, {formatTime(next, timeZone)}
          </Link>
        ) : (
          <span className="text-graphite">Nenhum</span>
        )}
      </SummaryItem>
      <SummaryItem label="Última visita">
        {customer.last_visit_at ? formatDateShort(customer.last_visit_at, timeZone) : <span className="text-graphite">Nenhuma</span>}
      </SummaryItem>
      <SummaryItem label="Visitas">{visits.data ?? '…'}</SummaryItem>
      <SummaryItem label="Faltas">
        <span className={cn(noShows.data ? 'text-warn' : undefined)}>{noShows.data ?? '…'}</span>
      </SummaryItem>
    </dl>
  )
}

function SummaryItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="bg-surface px-4 py-3">
      <dt className="text-[13px] text-graphite">{label}</dt>
      <dd className="mt-0.5 font-medium tabular-nums">{children}</dd>
    </div>
  )
}

function History({ customerId }: { customerId: string }) {
  const { tenant, terms } = useCurrentTenant()
  const timeZone = tenant.timezone
  const history = useCustomerHistory(customerId)
  const rows = history.data?.pages.flatMap((page) => page.results) ?? []
  const total = history.data?.pages[0]?.count ?? 0

  return (
    <section aria-labelledby="history-title">
      <h2 id="history-title" className="text-lg font-semibold">
        Histórico
      </h2>
      <div className="mt-3">
        {history.isPending ? (
          <Spinner />
        ) : history.isError ? (
          <ErrorMessage>Não foi possível carregar o histórico. Recarregue a página.</ErrorMessage>
        ) : rows.length === 0 ? (
          <p className="rounded-lg border border-dashed border-rule-strong bg-surface px-4 py-8 text-center text-sm text-graphite">
            Nenhum {terms.appointment.toLowerCase()} ainda.
          </p>
        ) : (
          <>
            <ul className="divide-y divide-rule rounded-lg border border-rule bg-surface">
              {rows.map((appointment) => {
                const day = dayOf(appointment.starts_at, timeZone)
                const inactive = appointment.status === 'cancelled' || appointment.status === 'no_show'
                return (
                  <li key={appointment.id}>
                    <Link
                      to={`/agenda?dia=${day}`}
                      className="grid grid-cols-[6.5rem_1fr_auto] items-center gap-3 px-4 py-2.5 hover:bg-paper"
                    >
                      <span className="text-sm tabular-nums">
                        <span className="block font-medium">{formatDateShort(appointment.starts_at, timeZone)}</span>
                        <span className="block text-[13px] text-graphite">{formatTime(appointment.starts_at, timeZone)}</span>
                      </span>
                      <span className={cn('min-w-0 text-sm', inactive && 'text-graphite')}>
                        <span className="block truncate font-medium">{appointment.service_name}</span>
                        <span className="block truncate text-[13px] text-graphite">
                          com {appointment.professional_name}, {formatMoney(appointment.price)}
                        </span>
                      </span>
                      <span
                        className={cn('rounded px-1.5 py-0.5 text-[12px] font-medium whitespace-nowrap', PILL_STYLES[appointment.status])}
                      >
                        {APPOINTMENT_STATUS_LABELS[appointment.status]}
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
            {history.hasNextPage && (
              <Button
                variant="secondary"
                className="mt-3"
                disabled={history.isFetchingNextPage}
                onClick={() => void history.fetchNextPage()}
              >
                {history.isFetchingNextPage ? 'Carregando…' : `Mostrar mais (${total - rows.length} restantes)`}
              </Button>
            )}
          </>
        )}
      </div>
    </section>
  )
}

function DataSection({ customer }: { customer: Customer }) {
  const { tenant } = useCurrentTenant()
  const { can } = useTenant()
  const readOnly = !can('crm.manage')
  const toast = useToast()
  const save = useSaveCustomer()
  const [error, setError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    reset,
    setError: setFieldError,
    formState: { errors, isDirty },
  } = useForm<CustomerForm>({
    resolver: zodResolver(customerSchema),
    defaultValues: {
      full_name: customer.full_name,
      phone: customer.phone ? formatPhone(customer.phone) : '',
      email: customer.email,
      birth_date: customer.birth_date ?? '',
      status: customer.status,
      source: customer.source,
      notes: customer.notes,
    },
  })

  const onSubmit = handleSubmit(async ({ birth_date, ...values }) => {
    setError(null)
    try {
      await save.mutateAsync({ id: customer.id, ...values, birth_date: birth_date || null })
      toast({ message: `Dados de ${values.full_name} salvos.` })
    } catch (exception) {
      if (exception instanceof ApiError) {
        for (const [field, text] of Object.entries(exception.fieldErrors)) {
          if (field in customerSchema.shape) setFieldError(field as keyof CustomerForm, { message: text })
        }
        setError(exception.message)
      } else {
        setError('Sem conexão com o servidor. Tente de novo.')
      }
    }
  })

  return (
    <section aria-labelledby="data-title">
      <h2 id="data-title" className="text-lg font-semibold">
        Dados
      </h2>
      <form onSubmit={onSubmit} noValidate className="mt-3 rounded-lg border border-rule bg-surface p-4">
        <fieldset disabled={readOnly} className="grid gap-4">
          <Field label="Nome" error={errors.full_name?.message}>
            <Input autoComplete="off" {...register('full_name')} />
          </Field>
          <Field label="Telefone" error={errors.phone?.message}>
            <Input type="tel" inputMode="tel" autoComplete="off" {...register('phone')} />
          </Field>
          <Field label="E-mail" error={errors.email?.message}>
            <Input type="email" autoComplete="off" {...register('email')} />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Situação" error={errors.status?.message}>
              <Select {...register('status')}>
                {Object.entries(STATUS_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Nascimento" error={errors.birth_date?.message}>
              <Input type="date" max={todayIn(tenant.timezone)} {...register('birth_date')} />
            </Field>
          </div>
          <Field label="Como chegou" error={errors.source?.message}>
            <Select {...register('source')}>
              {Object.entries(SOURCE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Observações" hint="Só a equipe vê. Não anote dados de saúde ou documentos." error={errors.notes?.message}>
            <Textarea {...register('notes')} />
          </Field>

          <ErrorMessage>{error}</ErrorMessage>

          {!readOnly && (
            <div className="flex items-center justify-end gap-2 border-t border-rule pt-4">
              {isDirty && (
                <Button variant="ghost" onClick={() => reset()}>
                  Desfazer
                </Button>
              )}
              <Button type="submit" disabled={save.isPending || !isDirty}>
                {save.isPending ? 'Salvando…' : 'Salvar dados'}
              </Button>
            </div>
          )}
        </fieldset>
      </form>
    </section>
  )
}

const CHANNELS: ConsentChannel[] = ['whatsapp', 'sms', 'email', 'instagram']

function ConsentSection({ customer }: { customer: Customer }) {
  const { tenant } = useCurrentTenant()
  const { can } = useTenant()
  const toast = useToast()
  const setConsent = useSetConsent(customer.id)
  const [granting, setGranting] = useState<ConsentChannel | null>(null)
  const byChannel = new Map(customer.consents.map((consent) => [consent.channel, consent]))

  const revoke = async (channel: ConsentChannel) => {
    try {
      await setConsent.mutateAsync({ channel, granted: false, source: 'Revogado pela equipe' })
      toast({ message: `${customer.full_name} não recebe mais mensagens por ${CHANNEL_LABELS[channel]}.` })
    } catch (exception) {
      toast({
        tone: 'error',
        message: exception instanceof ApiError ? exception.message : 'Sem conexão com o servidor. Tente de novo.',
      })
    }
  }

  return (
    <section aria-labelledby="consent-title">
      <h2 id="consent-title" className="text-lg font-semibold">
        Comunicação
      </h2>
      <p className="text-sm text-graphite">Canais em que a pessoa aceitou receber lembretes e mensagens (LGPD).</p>
      <ul className="mt-3 divide-y divide-rule rounded-lg border border-rule bg-surface">
        {CHANNELS.map((channel) => {
          const consent = byChannel.get(channel)
          const granted = consent?.granted ?? false
          return (
            <li key={channel} className="flex items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1 text-sm">
                <span className="block font-medium">{CHANNEL_LABELS[channel]}</span>
                <span className="block text-[13px] text-graphite">
                  {consent
                    ? `${granted ? 'Autorizado' : 'Recusado'} em ${formatDateShort(consent.updated_at, tenant.timezone)}${consent.source ? `. ${consent.source}` : ''}`
                    : 'Sem autorização'}
                </span>
              </span>
              {can('crm.manage') && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={setConsent.isPending}
                  onClick={() => (granted ? void revoke(channel) : setGranting(channel))}
                >
                  {granted ? 'Revogar' : 'Registrar'}
                </Button>
              )}
            </li>
          )
        })}
      </ul>
      {granting && (
        <GrantConsentDialog customer={customer} channel={granting} onClose={() => setGranting(null)} />
      )}
    </section>
  )
}

const CONSENT_SOURCES = ['Pessoalmente, na recepção', 'Por mensagem no próprio canal', 'Por telefone', 'Ficha ou formulário assinado']

/** Granting needs to say how consent was obtained; it goes to the audit log. */
function GrantConsentDialog({
  customer,
  channel,
  onClose,
}: {
  customer: Customer
  channel: ConsentChannel
  onClose: () => void
}) {
  const toast = useToast()
  const setConsent = useSetConsent(customer.id)
  const [choice, setChoice] = useState(CONSENT_SOURCES[0])
  const [other, setOther] = useState('')
  const [error, setError] = useState<string | null>(null)
  const source = choice === 'other' ? other.trim() : choice

  const submit = async () => {
    if (!source) return setError('Descreva como a autorização foi obtida.')
    setError(null)
    try {
      await setConsent.mutateAsync({ channel, granted: true, source })
      toast({ message: `Autorização de ${customer.full_name} para ${CHANNEL_LABELS[channel]} registrada.` })
      onClose()
    } catch (exception) {
      setError(exception instanceof ApiError ? exception.message : 'Sem conexão com o servidor. Tente de novo.')
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Autorização para ${CHANNEL_LABELS[channel]}`}
      description={`Registre só se ${customer.full_name} aceitou receber mensagens por este canal.`}
    >
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <Field label="Como a autorização foi obtida">
          <Select value={choice} onChange={(event) => setChoice(event.target.value)}>
            {CONSENT_SOURCES.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
            <option value="other">Outro</option>
          </Select>
        </Field>
        {choice === 'other' && (
          <Field label="Descreva">
            <Input autoFocus maxLength={100} value={other} onChange={(event) => setOther(event.target.value)} />
          </Field>
        )}
        <ErrorMessage>{error}</ErrorMessage>
        <div className="flex justify-end gap-2 border-t border-rule pt-4">
          <Button variant="secondary" onClick={onClose}>
            Voltar
          </Button>
          <Button type="submit" disabled={setConsent.isPending}>
            {setConsent.isPending ? 'Registrando…' : 'Registrar autorização'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
