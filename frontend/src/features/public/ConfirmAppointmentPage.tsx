import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarCheck2, CalendarX2 } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router'

import { Button } from '@/components/ui/button'
import { ErrorMessage, Spinner } from '@/components/ui/feedback'
import { ApiError, api, describeError } from '@/lib/api'
import { dayOf, formatDayLong, formatTime } from '@/lib/datetime'
import type { PublicAppointment } from '@/lib/types'
import { capitalize } from '@/lib/utils'

/**
 * /confirmar/:token: página que o cliente final abre pelo link da mensagem de
 * confirmação. Sem login; o link vale só para aquele horário.
 */
export function ConfirmAppointmentPage() {
  const { token = '' } = useParams()
  const path = `/public/appointments/${encodeURIComponent(token)}/`
  const queryClient = useQueryClient()
  const appointment = useQuery({
    queryKey: ['public-appointment', token],
    queryFn: () => api<PublicAppointment>(path, { retryOnUnauthorized: false }),
    retry: false,
  })
  const respond = useMutation({
    mutationFn: (answer: 'confirm' | 'cancel') =>
      api<PublicAppointment>(`${path}${answer}/`, { method: 'POST', retryOnUnauthorized: false }),
    onSuccess: (data) => queryClient.setQueryData(['public-appointment', token], data),
  })
  const [askingCancel, setAskingCancel] = useState(false)

  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="w-full max-w-sm">
        {appointment.isPending ? (
          <Spinner className="flex" label="Abrindo seu horário" />
        ) : appointment.isError ? (
          <>
            <h1 className="text-2xl font-semibold tracking-tight">Link indisponível</h1>
            <p className="mt-2 text-sm text-graphite">
              {appointment.error instanceof ApiError && appointment.error.status === 404
                ? 'Este link não é válido. Peça um novo ao estabelecimento.'
                : 'Não foi possível abrir o link. Verifique a internet e recarregue a página.'}
            </p>
          </>
        ) : (
          <AppointmentCard
            appointment={appointment.data}
            busy={respond.isPending}
            error={respond.isError ? describeError(respond.error) : null}
            askingCancel={askingCancel}
            onAskCancel={setAskingCancel}
            onRespond={(answer) => {
              setAskingCancel(false)
              respond.mutate(answer)
            }}
          />
        )}
      </div>
    </main>
  )
}

function AppointmentCard({
  appointment,
  busy,
  error,
  askingCancel,
  onAskCancel,
  onRespond,
}: {
  appointment: PublicAppointment
  busy: boolean
  error: string | null
  askingCancel: boolean
  onAskCancel: (asking: boolean) => void
  onRespond: (answer: 'confirm' | 'cancel') => void
}) {
  const tz = appointment.timezone
  const when = `${capitalize(formatDayLong(dayOf(appointment.starts_at, tz)))}, às ${formatTime(appointment.starts_at, tz)}`

  return (
    <>
      <p className="text-[15px] font-semibold tracking-tight">{appointment.business_name}</p>
      <h1 className="mt-6 text-2xl font-semibold tracking-tight">Olá, {appointment.customer_first_name}</h1>
      <dl className="mt-4 grid gap-1 rounded-lg border border-rule bg-surface p-4 text-sm">
        <dt className="sr-only">Quando</dt>
        <dd className="text-base font-semibold">{when}</dd>
        <dt className="sr-only">Serviço</dt>
        <dd className="text-graphite">
          {appointment.service} com {appointment.professional}
        </dd>
      </dl>

      <div className="mt-6" aria-live="polite">
        {appointment.status === 'confirmed' && (
          <p className="flex items-center gap-2 font-medium text-confirmed">
            <CalendarCheck2 className="size-5" aria-hidden />
            Horário confirmado. Até lá!
          </p>
        )}
        {appointment.status === 'cancelled' && (
          <p className="flex items-center gap-2 font-medium">
            <CalendarX2 className="size-5" aria-hidden />
            Horário cancelado. Para remarcar, fale com o estabelecimento.
          </p>
        )}
        {!appointment.can_respond && appointment.status !== 'cancelled' && appointment.status !== 'confirmed' && (
          <p className="text-sm text-graphite">Este horário não pode mais ser alterado por aqui.</p>
        )}
      </div>

      {appointment.can_respond && (
        <div className="mt-4 grid gap-2">
          {appointment.status !== 'confirmed' && (
            <Button className="h-11" disabled={busy} onClick={() => onRespond('confirm')}>
              Confirmar presença
            </Button>
          )}
          {askingCancel ? (
            <div className="grid gap-2 rounded-lg border border-rule bg-surface p-3">
              <p className="text-sm">Cancelar este horário? Ele fica livre para outra pessoa.</p>
              <div className="flex gap-2">
                <Button variant="danger" disabled={busy} onClick={() => onRespond('cancel')}>
                  Sim, cancelar
                </Button>
                <Button variant="secondary" onClick={() => onAskCancel(false)}>
                  Voltar
                </Button>
              </div>
            </div>
          ) : (
            <Button variant="secondary" className="h-11" disabled={busy} onClick={() => onAskCancel(true)}>
              Não vou poder ir
            </Button>
          )}
        </div>
      )}
      <ErrorMessage className="mt-4">{error}</ErrorMessage>
    </>
  )
}
