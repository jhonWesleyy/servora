import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'

import { Button } from '@/components/ui/button'
import { ErrorMessage, Spinner } from '@/components/ui/feedback'
import { Input } from '@/components/ui/input'
import { dayOf, formatDayLong, formatTime, isValidDay, shiftDay, todayIn } from '@/lib/datetime'
import { useCurrentTenant } from '@/lib/tenant'
import type { Appointment } from '@/lib/types'

import { useAppointments, useProfessionals, useServices, useTimeOff, useWorkingHours } from './api'
import { AgendaGrid } from './AgendaGrid'
import { AppointmentDialog } from './AppointmentDialog'
import { weekdayOf } from './layout'
import { NewAppointmentDialog, type NewAppointmentDefaults } from './NewAppointmentDialog'

export function AgendaPage() {
  const { tenant, terms } = useCurrentTenant()
  const timeZone = tenant.timezone
  const today = todayIn(timeZone)

  const [params, setParams] = useSearchParams()
  const dayParam = params.get('dia')
  const day = isValidDay(dayParam) ? dayParam : today
  const goTo = (next: string) => setParams(next === today ? {} : { dia: next })

  const professionals = useProfessionals()
  const services = useServices()
  const appointments = useAppointments(day)
  const workingHours = useWorkingHours()
  const timeOff = useTimeOff(day)

  const [selected, setSelected] = useState<Appointment | null>(null)
  const [newDefaults, setNewDefaults] = useState<NewAppointmentDefaults | null>(null)
  const [announcement, setAnnouncement] = useState('')

  // Cancelled appointments free their slot, so they leave the grid and are listed below it.
  const { active, cancelled } = useMemo(() => {
    const all = appointments.data ?? []
    return {
      active: all.filter((a) => a.status !== 'cancelled'),
      cancelled: all.filter((a) => a.status === 'cancelled'),
    }
  }, [appointments.data])

  const queries = [professionals, services, appointments, workingHours, timeOff]
  const loading = queries.some((query) => query.isPending)
  const failed = queries.some((query) => query.isError)
  const count = active.length
  const activeIds = new Set(professionals.data?.map((p) => p.id))
  const nobodyWorks =
    !!workingHours.data &&
    !workingHours.data.some((shift) => shift.weekday === weekdayOf(day) && activeIds.has(shift.professional))

  return (
    <div className="px-4 py-5 md:px-8 md:py-7">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight first-letter:uppercase md:text-[28px]">
            {formatDayLong(day)}
          </h1>
          <p className="mt-1 text-sm text-graphite">
            {loading
              ? ' '
              : nobodyWorks && count === 0
                ? 'Ninguém atende neste dia.'
                : count === 0
                ? `Nenhum ${terms.appointment.toLowerCase()} marcado.`
                : `${count} ${count === 1 ? terms.appointment.toLowerCase() : terms.appointments.toLowerCase()} ${count === 1 ? 'marcado' : 'marcados'}.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-md border border-rule-strong bg-surface">
            <Button variant="ghost" size="icon" onClick={() => goTo(shiftDay(day, -1))} className="rounded-r-none">
              <ChevronLeft aria-hidden />
              <span className="sr-only">Dia anterior</span>
            </Button>
            <Button variant="ghost" onClick={() => goTo(today)} disabled={day === today} className="rounded-none border-x border-rule">
              Hoje
            </Button>
            <Button variant="ghost" size="icon" onClick={() => goTo(shiftDay(day, 1))} className="rounded-l-none">
              <ChevronRight aria-hidden />
              <span className="sr-only">Próximo dia</span>
            </Button>
          </div>
          <Input
            type="date"
            aria-label="Ir para o dia"
            value={day}
            onChange={(event) => isValidDay(event.target.value) && goTo(event.target.value)}
            className="w-auto"
          />
          <Button onClick={() => setNewDefaults({ day })} disabled={loading || failed}>
            <Plus aria-hidden />
            {terms.newAppointment}
          </Button>
        </div>
      </header>

      <output aria-live="polite" className="sr-only">
        {announcement}
      </output>

      <div className="mt-6">
        {failed ? (
          <ErrorMessage>Não foi possível carregar a agenda. Verifique a conexão e recarregue a página.</ErrorMessage>
        ) : loading || !professionals.data ? (
          <Spinner label="Carregando agenda" />
        ) : professionals.data.length === 0 ? (
          <div className="rounded-lg border border-dashed border-rule-strong bg-surface px-6 py-10 text-center">
            <p className="font-medium">Nenhum {terms.professional.toLowerCase()} cadastrado.</p>
            <p className="mt-1 text-sm text-graphite">
              Cadastre {terms.professionals.toLowerCase()}, serviços e horários de atendimento para começar a agendar.
            </p>
          </div>
        ) : (
          <AgendaGrid
            day={day}
            professionals={professionals.data}
            appointments={active}
            workingHours={workingHours.data ?? []}
            timeOff={timeOff.data ?? []}
            timeZone={timeZone}
            when={day < today ? 'past' : day === today ? 'today' : 'future'}
            onSelectAppointment={setSelected}
            onSelectSlot={(professional, minutes) => setNewDefaults({ day, professionalId: professional.id, minutes })}
          />
        )}
      </div>

      {cancelled.length > 0 && (
        <section className="mt-6">
          <h2 className="text-sm font-semibold">Cancelados neste dia</h2>
          <ul className="mt-2 divide-y divide-rule rounded-lg border border-rule bg-surface text-sm">
            {cancelled.map((appointment) => (
              <li key={appointment.id}>
                <button
                  type="button"
                  onClick={() => setSelected(appointment)}
                  className="flex w-full flex-wrap gap-x-3 px-3 py-2 text-left text-graphite hover:bg-paper"
                >
                  <span className="tabular-nums">{formatTime(appointment.starts_at, timeZone)}</span>
                  <span className="font-medium text-ink">{appointment.customer_name}</span>
                  <span>
                    {appointment.service_name} com {appointment.professional_name}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {newDefaults && services.data && professionals.data && (
        <NewAppointmentDialog
          // A fresh instance per opening: state starts from where the user clicked.
          key={JSON.stringify(newDefaults)}
          open
          onOpenChange={(open) => !open && setNewDefaults(null)}
          defaults={newDefaults}
          services={services.data}
          professionals={professionals.data}
          onCreated={(appointment) => {
            setAnnouncement(
              `${terms.appointment} de ${appointment.customer_name} às ${formatTime(appointment.starts_at, timeZone)} agendado.`,
            )
            const created = dayOf(appointment.starts_at, timeZone)
            if (created !== day) goTo(created)
          }}
        />
      )}

      <AppointmentDialog appointment={selected} onClose={() => setSelected(null)} onDone={setAnnouncement} />
    </div>
  )
}
