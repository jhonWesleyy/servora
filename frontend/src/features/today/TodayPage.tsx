import { MapPin, MessageCircle, Phone } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'

import { Button } from '@/components/ui/button'
import { ChoiceChips } from '@/components/ui/chips'
import { EmptyState, ErrorMessage, Spinner } from '@/components/ui/feedback'
import { Pill } from '@/components/ui/pill'
import { useToast } from '@/components/ui/toast'
import { useAppointmentAction, useAppointments, useProfessionals, type AppointmentAction } from '@/features/agenda/api'
import { PILL_STYLES, STATUS_LABELS, isOpen } from '@/features/agenda/status'
import { mapsHref } from '@/lib/address'
import { describeError } from '@/lib/api'
import { formatDayLong, formatTime, shiftDay, todayIn } from '@/lib/datetime'
import { telHref, whatsappHref } from '@/lib/phone'
import { useCurrentTenant, useTenant } from '@/lib/tenant'
import type { Appointment } from '@/lib/types'
import { capitalize, cn } from '@/lib/utils'

/** Em que ponto do dia de campo a visita está; decide os botões do cartão. */
export type FieldStage = 'closed' | 'waiting' | 'en_route' | 'started'

export function fieldStage(visit: Appointment): FieldStage {
  if (!isOpen(visit.status)) return 'closed'
  if (visit.started_at) return 'started'
  return visit.en_route_at ? 'en_route' : 'waiting'
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name

/** Aviso de "a caminho" que o técnico manda do próprio WhatsApp (nada sai automaticamente). */
export function onTheWayMessage(visit: Appointment, businessName: string, timeZone: string) {
  return (
    `Olá, ${firstName(visit.customer_name)}! Aqui é ${firstName(visit.professional_name)}, técnico da ${businessName}. ` +
    `Estou a caminho para a visita das ${formatTime(visit.starts_at, timeZone)} (${visit.service_name}).`
  )
}

const DONE: Partial<Record<AppointmentAction, string>> = {
  'en-route': 'marcada como a caminho',
  start: 'iniciada',
  complete: 'concluída',
  'no-show': 'registrada com cliente ausente',
}

/**
 * Tela do técnico no celular: as visitas do dia em ordem, com endereço, contato e os
 * passos do atendimento (a caminho, iniciar, concluir). Quem tem um técnico ligado ao
 * acesso vê só as próprias visitas; o escritório escolhe o técnico.
 */
export function TodayPage() {
  const { tenant, membership } = useCurrentTenant()
  const [params, setParams] = useSearchParams()
  const timeZone = tenant.timezone
  const today = todayIn(timeZone)
  const tomorrow = params.get('dia') === 'amanha'
  const day = tomorrow ? shiftDay(today, 1) : today
  const mine = membership.professional_id
  const professionalId = mine ?? params.get('tecnico') ?? ''
  const professionals = useProfessionals()
  const appointments = useAppointments(day)

  // Canceladas saem da lista: o técnico não vai mais lá.
  const visits = (appointments.data ?? []).filter(
    (visit) => visit.status !== 'cancelled' && (!professionalId || visit.professional === professionalId),
  )
  const done = visits.filter((visit) => visit.status === 'completed' || visit.status === 'no_show').length
  const setParam = (key: string, value: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (value) next.set(key, value)
        else next.delete(key)
        return next
      },
      { replace: true },
    )

  return (
    <div className="mx-auto max-w-2xl px-4 py-5 md:px-8 md:py-7">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{tomorrow ? 'Amanhã' : 'Hoje'}</h1>
        <p className="text-sm text-graphite">
          {capitalize(formatDayLong(day))}
          {visits.length > 0 && `. ${done} de ${visits.length} ${visits.length === 1 ? 'visita feita' : 'visitas feitas'}.`}
        </p>
      </header>

      <div className="mt-4 grid gap-2">
        <ChoiceChips
          legend="Dia"
          tone="brand"
          options={[
            { value: '', label: 'Hoje' },
            { value: 'amanha', label: 'Amanhã' },
          ]}
          value={tomorrow ? 'amanha' : ''}
          onChange={(value) => setParam('dia', value)}
        />
        {!mine && professionals.data && professionals.data.length > 1 && (
          <ChoiceChips
            legend="Técnico"
            options={[{ value: '', label: 'Todos' }, ...professionals.data.map((p) => ({ value: p.id, label: p.name }))]}
            value={professionalId}
            onChange={(value) => setParam('tecnico', value)}
          />
        )}
      </div>

      <div className="mt-4">
        {appointments.isPending ? (
          <Spinner />
        ) : appointments.isError ? (
          <ErrorMessage>Não foi possível carregar as visitas. Confira a conexão e recarregue a página.</ErrorMessage>
        ) : visits.length === 0 ? (
          <EmptyState>
            {mine ? 'Nenhuma visita sua' : 'Nenhuma visita'} {tomorrow ? 'amanhã' : 'hoje'}.
          </EmptyState>
        ) : (
          <ol className="grid gap-3">
            {visits.map((visit) => (
              <li key={visit.id}>
                <VisitCard visit={visit} showProfessional={!professionalId} canAct={!tomorrow} />
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  )
}

function VisitCard({ visit, showProfessional, canAct }: { visit: Appointment; showProfessional: boolean; canAct: boolean }) {
  const { tenant } = useCurrentTenant()
  const { can } = useTenant()
  const toast = useToast()
  const action = useAppointmentAction()
  const timeZone = tenant.timezone
  const stage = fieldStage(visit)
  const manage = can('scheduling.manage') && canAct

  const run = async (name: AppointmentAction) => {
    try {
      await action.mutateAsync({ id: visit.id, action: name })
      toast({ message: `Visita de ${visit.customer_name} ${DONE[name]}.` })
    } catch (exception) {
      toast({ tone: 'error', message: describeError(exception) })
    }
  }

  return (
    <article
      className={cn(
        'rounded-lg border bg-surface p-4',
        stage === 'started' ? 'border-brand' : 'border-rule',
        stage === 'closed' && 'opacity-70',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-lg font-semibold tabular-nums">
          {formatTime(visit.starts_at, timeZone)}
          <span className="text-sm font-normal text-graphite">–{formatTime(visit.ends_at, timeZone)}</span>
        </p>
        <StagePill visit={visit} stage={stage} />
      </div>
      <h2 className="mt-1 text-base font-semibold">
        {can('crm.view') ? (
          <Link to={`/clientes/${visit.customer}`} className="hover:underline">
            {visit.customer_name}
          </Link>
        ) : (
          visit.customer_name
        )}
      </h2>
      <p className="text-sm text-graphite">
        {visit.service_name}
        {showProfessional && ` com ${visit.professional_name}`}
        {visit.work_order && (
          <>
            {'. '}
            {can('work_orders.view') ? (
              <Link to={`/ordens/${visit.work_order}`} className="font-medium text-brand-fg hover:underline">
                OS #{visit.work_order_number}
              </Link>
            ) : (
              `OS #${visit.work_order_number}`
            )}
          </>
        )}
      </p>

      {visit.address_summary ? (
        <div className="mt-3 text-sm">
          <p>{visit.address_summary}</p>
          {visit.address_reference && <p className="text-[13px] text-graphite">{visit.address_reference}</p>}
        </div>
      ) : (
        <p className="mt-3 text-sm text-graphite">Sem endereço cadastrado. Confirme com o escritório ou com o cliente.</p>
      )}
      {visit.notes && <p className="mt-2 rounded-md bg-paper px-3 py-2 text-sm whitespace-pre-line">{visit.notes}</p>}

      {/* Atalhos grandes para usar com uma mão: mapa, ligação e WhatsApp. */}
      <div className="mt-3 grid grid-cols-3 gap-2">
        {visit.address_summary ? (
          <Button asChild variant="secondary">
            <a href={mapsHref(visit.address_summary)} target="_blank" rel="noopener noreferrer">
              <MapPin aria-hidden />
              Mapa
              <span className="sr-only">(abre em nova aba)</span>
            </a>
          </Button>
        ) : (
          <Button variant="secondary" disabled>
            <MapPin aria-hidden />
            Mapa
          </Button>
        )}
        {visit.customer_phone ? (
          <>
            <Button asChild variant="secondary">
              <a href={telHref(visit.customer_phone)}>
                <Phone aria-hidden />
                Ligar
              </a>
            </Button>
            <Button asChild variant="secondary">
              <a href={whatsappHref(visit.customer_phone)} target="_blank" rel="noopener noreferrer">
                <MessageCircle aria-hidden />
                WhatsApp
                <span className="sr-only">(abre em nova aba)</span>
              </a>
            </Button>
          </>
        ) : (
          <p className="col-span-2 self-center text-[13px] text-graphite">Cliente sem telefone cadastrado.</p>
        )}
      </div>

      {manage && stage !== 'closed' && (
        <div className="mt-3 flex flex-wrap gap-2 border-t border-rule pt-3">
          {stage === 'waiting' &&
            (visit.customer_phone ? (
              // Abre o WhatsApp com o aviso pronto e registra o "a caminho" ao mesmo tempo.
              <Button asChild variant="secondary" className="flex-1">
                <a
                  href={`${whatsappHref(visit.customer_phone)}?text=${encodeURIComponent(onTheWayMessage(visit, tenant.name, timeZone))}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => void run('en-route')}
                >
                  A caminho
                  <span className="sr-only">(avisa o cliente pelo WhatsApp, em nova aba)</span>
                </a>
              </Button>
            ) : (
              <Button variant="secondary" className="flex-1" disabled={action.isPending} onClick={() => void run('en-route')}>
                A caminho
              </Button>
            ))}
          {stage !== 'started' ? (
            <Button className="flex-1" disabled={action.isPending} onClick={() => void run('start')}>
              Iniciar atendimento
            </Button>
          ) : (
            <Button className="flex-1" disabled={action.isPending} onClick={() => void run('complete')}>
              Concluir visita
            </Button>
          )}
          {stage !== 'started' && (
            <Button variant="ghost" disabled={action.isPending} onClick={() => void run('no-show')}>
              Cliente ausente
            </Button>
          )}
        </div>
      )}
    </article>
  )
}

function StagePill({ visit, stage }: { visit: Appointment; stage: FieldStage }) {
  const { tenant } = useCurrentTenant()
  if (stage === 'started') {
    return (
      <Pill className="bg-brand text-on-brand">Em atendimento desde {formatTime(visit.started_at!, tenant.timezone)}</Pill>
    )
  }
  if (stage === 'en_route') return <Pill className="bg-warn-soft text-warn">A caminho</Pill>
  return <Pill className={PILL_STYLES[visit.status]}>{STATUS_LABELS[visit.status]}</Pill>
}
