import { MapPin, MessageCircle, Phone } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { ErrorMessage } from '@/components/ui/feedback'
import { Textarea } from '@/components/ui/input'
import { mapsHref } from '@/lib/address'
import { describeError } from '@/lib/api'
import { formatDayLong, formatTime, dayOf } from '@/lib/datetime'
import { useCurrentTenant, useTenant } from '@/lib/tenant'
import type { Appointment } from '@/lib/types'
import { formatPhone, telHref, whatsappHref } from '@/lib/phone'
import { capitalize, cn, formatMoney } from '@/lib/utils'

import { useAppointmentAction, type AppointmentAction } from './api'
import { RescheduleForm } from './RescheduleForm'
import { PILL_STYLES, STATUS_LABELS, isOpen } from './status'

const DONE_MESSAGES: Record<AppointmentAction, string> = {
  confirm: 'confirmada',
  complete: 'concluída',
  'no-show': 'registrada com cliente ausente',
  cancel: 'cancelada',
  'en-route': 'marcada como a caminho',
  start: 'iniciada',
}

interface Props {
  appointment: Appointment | null
  onClose: () => void
  onDone: (message: string) => void
  /** Cancelar tem retorno próprio: a página oferece "Desfazer". */
  onCancelled: (appointment: Appointment) => void
}

/** Detalhes de uma visita com as ações permitidas na situação atual (confirmar, concluir, cliente ausente, cancelar, remarcar). */
export function AppointmentDialog({ appointment, ...props }: Props) {
  // Com `key` pelo id, o formulário de cancelamento e os erros nunca passam para outra visita.
  return appointment ? <AppointmentDetails key={appointment.id} appointment={appointment} {...props} /> : null
}

function AppointmentDetails({ appointment, onClose, onDone, onCancelled }: Props & { appointment: Appointment }) {
  const { tenant } = useCurrentTenant()
  const { can } = useTenant()
  const action = useAppointmentAction()
  // Qual painel de ação está aberto abaixo dos detalhes.
  const [mode, setMode] = useState<'actions' | 'cancel' | 'reschedule'>('actions')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  const timeZone = tenant.timezone
  const open = isOpen(appointment.status)

  const run = async (name: AppointmentAction) => {
    setError(null)
    try {
      await action.mutateAsync({ id: appointment.id, action: name, reason })
      if (name === 'cancel') onCancelled(appointment)
      else onDone(`Visita de ${appointment.customer_name} ${DONE_MESSAGES[name]}.`)
      onClose()
    } catch (exception) {
      setError(describeError(exception))
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => !next && onClose()}
      title={appointment.customer_name}
      description={`${appointment.service_name} com ${appointment.professional_name}`}
    >
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
        <dt className="text-graphite">Quando</dt>
        <dd>
          {capitalize(formatDayLong(dayOf(appointment.starts_at, timeZone)))},{' '}
          <span className="tabular-nums">
            {formatTime(appointment.starts_at, timeZone)}–{formatTime(appointment.ends_at, timeZone)}
          </span>
        </dd>
        {appointment.address_summary && (
          <>
            <dt className="text-graphite">Endereço</dt>
            <dd>
              {appointment.address_summary}
              {appointment.address_reference && (
                <span className="block text-[13px] text-graphite">{appointment.address_reference}</span>
              )}
              <a
                href={mapsHref(appointment.address_summary)}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-0.5 flex w-fit items-center gap-1.5 font-medium text-brand-fg hover:underline"
              >
                <MapPin className="size-3.5" aria-hidden />
                Abrir no mapa
                <span className="sr-only">(abre em nova aba)</span>
              </a>
            </dd>
          </>
        )}
        {appointment.customer_phone && (
          <>
            <dt className="text-graphite">Contato</dt>
            <dd className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <a href={telHref(appointment.customer_phone)} className="inline-flex items-center gap-1.5 tabular-nums hover:underline">
                <Phone className="size-3.5 text-graphite" aria-hidden />
                {formatPhone(appointment.customer_phone)}
              </a>
              <a
                href={whatsappHref(appointment.customer_phone)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-medium text-brand-fg hover:underline"
              >
                <MessageCircle className="size-3.5" aria-hidden />
                WhatsApp
                <span className="sr-only">(abre em nova aba)</span>
              </a>
            </dd>
          </>
        )}
        {can('crm.view') && (
          <>
            <dt className="text-graphite">Cliente</dt>
            <dd>
              <Link to={`/clientes/${appointment.customer}`} className="font-medium text-brand-fg hover:underline">
                Ver ficha e histórico
              </Link>
            </dd>
          </>
        )}
        {appointment.work_order && (
          <>
            <dt className="text-graphite">OS</dt>
            <dd>
              {can('work_orders.view') ? (
                <Link to={`/ordens/${appointment.work_order}`} className="font-medium text-brand-fg hover:underline">
                  OS #{appointment.work_order_number}
                </Link>
              ) : (
                `OS #${appointment.work_order_number}`
              )}
            </dd>
          </>
        )}
        <dt className="text-graphite">Valor</dt>
        <dd className="tabular-nums">{formatMoney(appointment.price)}</dd>
        <dt className="text-graphite">Situação</dt>
        <dd>
          <span className={cn('rounded px-1.5 py-0.5 text-[13px] font-medium', PILL_STYLES[appointment.status])}>
            {STATUS_LABELS[appointment.status]}
          </span>
          {open && (appointment.started_at || appointment.en_route_at) && (
            <span className="ml-2 text-[13px] text-graphite">
              {appointment.started_at
                ? `Em atendimento desde ${formatTime(appointment.started_at, timeZone)}`
                : `Técnico a caminho desde ${formatTime(appointment.en_route_at!, timeZone)}`}
            </span>
          )}
        </dd>
        {appointment.notes && (
          <>
            <dt className="text-graphite">Observações</dt>
            <dd className="whitespace-pre-line">{appointment.notes}</dd>
          </>
        )}
        {appointment.cancellation_reason && (
          <>
            <dt className="text-graphite">Motivo</dt>
            <dd>{appointment.cancellation_reason}</dd>
          </>
        )}
      </dl>

      <ErrorMessage className="mt-4">{error}</ErrorMessage>

      {open && mode === 'actions' && (
        <div className="mt-5 flex flex-wrap gap-2 border-t border-rule pt-4">
          {appointment.status === 'scheduled' && (
            <Button onClick={() => void run('confirm')} disabled={action.isPending}>
              Confirmar
            </Button>
          )}
          <Button
            variant={appointment.status === 'scheduled' ? 'secondary' : 'primary'}
            onClick={() => void run('complete')}
            disabled={action.isPending}
          >
            Concluir
          </Button>
          <Button variant="secondary" onClick={() => setMode('reschedule')}>
            Remarcar
          </Button>
          {!appointment.started_at && (
            <Button variant="secondary" onClick={() => void run('no-show')} disabled={action.isPending}>
              Cliente ausente
            </Button>
          )}
          <Button variant="ghost" className="text-danger hover:text-danger sm:ml-auto" onClick={() => setMode('cancel')}>
            Cancelar visita
          </Button>
        </div>
      )}

      {open && mode === 'cancel' && (
        <div className="mt-5 grid gap-3 border-t border-rule pt-4">
          <Field label="Motivo do cancelamento" hint="Opcional. Fica no histórico.">
            <Textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={200} autoFocus />
          </Field>
          <div className="flex gap-2">
            <Button variant="danger" onClick={() => void run('cancel')} disabled={action.isPending}>
              Cancelar visita
            </Button>
            <Button variant="secondary" onClick={() => setMode('actions')}>
              Voltar
            </Button>
          </div>
        </div>
      )}

      {open && mode === 'reschedule' && (
        <RescheduleForm
          appointment={appointment}
          onBack={() => setMode('actions')}
          onDone={(updated) => {
            onDone(
              `Visita de ${updated.customer_name} remarcada para ${formatTime(updated.starts_at, timeZone)}, ${formatDayLong(dayOf(updated.starts_at, timeZone))}, com ${updated.professional_name}.`,
            )
            onClose()
          }}
        />
      )}
    </Dialog>
  )
}
