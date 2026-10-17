import { CalendarCheck2, ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { Button } from '@/components/ui/button'
import { ErrorMessage } from '@/components/ui/feedback'
import { useToast } from '@/components/ui/toast'
import { Input } from '@/components/ui/input'
import { ApiError } from '@/lib/api'
import { dayOf, formatDayLong, formatDayRange, formatTime, isValidDay, shiftDay, todayIn } from '@/lib/datetime'
import { useCurrentTenant, useTenant } from '@/lib/tenant'
import type { Appointment } from '@/lib/types'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { capitalize, cn } from '@/lib/utils'

import {
  useAppointments,
  useAppointmentsRange,
  useCreateAppointment,
  useProfessionals,
  useServices,
  useTimeOff,
  useWorkingHours,
} from './api'
import { AgendaGrid } from './AgendaGrid'
import { AgendaList } from './AgendaList'
import { AgendaSkeleton } from './AgendaSkeleton'
import { AppointmentDialog } from './AppointmentDialog'
import { weekdayOf } from './layout'
import { NewAppointmentDialog, type NewAppointmentDefaults } from './NewAppointmentDialog'
import { useNowMinutes } from './useNowMinutes'
import { WeekView, weekStartOf } from './WeekView'

/**
 * Tela principal da recepção: agenda do dia (grade ou lista no celular) ou da
 * semana, com navegação por dia, atalhos de teclado e criação de horários.
 */
export function AgendaPage() {
  const { tenant, terms } = useCurrentTenant()
  const timeZone = tenant.timezone
  const today = todayIn(timeZone)

  const [params, setParams] = useSearchParams()
  const dayParam = params.get('dia')
  const day = isValidDay(dayParam) ? dayParam : today
  const week = params.get('visao') === 'semana'
  const weekStart = weekStartOf(day)
  const weekEnd = shiftDay(weekStart, 6)
  // `dia` ancora as duas visões; a semanal mostra a semana que contém esse dia.
  const show = (next: string, asWeek = week) =>
    setParams({ ...(next !== today && { dia: next }), ...(asWeek && { visao: 'semana' }) })
  const goTo = (next: string) => show(next)
  const step = week ? 7 : 1
  const { can } = useTenant()

  const professionals = useProfessionals()
  const services = useServices()
  const appointments = useAppointments(day)
  const weekAppointments = useAppointmentsRange(weekStart, weekEnd)
  const workingHours = useWorkingHours()
  const timeOff = useTimeOff(day)

  const [selected, setSelected] = useState<Appointment | null>(null)
  const [newDefaults, setNewDefaults] = useState<NewAppointmentDefaults | null>(null)
  const toast = useToast()
  const restore = useCreateAppointment()

  // "Desfazer" depois de cancelar agenda de novo o mesmo horário (um cancelado não
  // pode ser reaberto, então o histórico guarda o cancelamento e o novo agendamento).
  const handleCancelled = (appointment: Appointment) => {
    toast({
      message: `${terms.appointment} de ${appointment.customer_name} cancelado.`,
      action: {
        label: 'Desfazer',
        onClick: () => {
          restore
            .mutateAsync({
              customer: appointment.customer,
              professional: appointment.professional,
              service: appointment.service,
              starts_at: appointment.starts_at,
              notes: appointment.notes,
            })
            .then(() => toast({ message: `${terms.appointment} de ${appointment.customer_name} restaurado.` }))
            .catch((error: unknown) =>
              toast({
                tone: 'error',
                message: `Não foi possível desfazer: ${error instanceof ApiError ? error.message : 'sem conexão com o servidor.'}`,
              }),
            )
        },
      },
    })
  }

  // Cancelados liberam o horário: saem da grade e são listados abaixo dela.
  const { active, cancelled } = useMemo(() => {
    const all = appointments.data ?? []
    return {
      active: all.filter((a) => a.status !== 'cancelled'),
      cancelled: all.filter((a) => a.status === 'cancelled'),
    }
  }, [appointments.data])

  const queries = week ? [professionals, services, weekAppointments, workingHours] : [professionals, services, appointments, workingHours, timeOff]
  const loading = queries.some((query) => query.isPending)
  const failed = queries.some((query) => query.isError)
  const weekActive = useMemo(
    () => (weekAppointments.data ?? []).filter((a) => a.status !== 'cancelled'),
    [weekAppointments.data],
  )
  const count = week ? weekActive.length : active.length
  const activeIds = new Set(professionals.data?.map((p) => p.id))
  const nobodyWorks =
    !!workingHours.data &&
    !workingHours.data.some((shift) => shift.weekday === weekdayOf(day) && activeIds.has(shift.professional))

  const when = day < today ? 'past' : day === today ? 'today' : 'future'
  const now = useNowMinutes(timeZone, when === 'today')
  const wide = useMediaQuery('(min-width: 768px)')

  // Atalhos para o uso o dia inteiro: N novo, ←/→ dia (ou semana) anterior/seguinte, H hoje, D/S visão.
  const dialogOpen = !!newDefaults || !!selected
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (dialogOpen || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      const key = event.key.toLowerCase()
      if (key === 'n' && !loading && !failed) setNewDefaults({ day })
      else if (key === 'arrowleft') goTo(shiftDay(day, -step))
      else if (key === 'arrowright') goTo(shiftDay(day, step))
      else if (key === 'h') goTo(today)
      else if (key === 'd') show(day, false)
      else if (key === 's') show(day, true)
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  return (
    <div className="px-4 py-5 md:px-8 md:py-7">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xl font-semibold tracking-tight md:text-[28px]">
            {week ? capitalize(formatDayRange(weekStart, weekEnd)) : capitalize(formatDayLong(day))}
            {!week && relativeDay(day, today) && (
              <span className="rounded-md bg-brand-soft px-2 py-0.5 text-sm font-medium tracking-normal text-brand-fg">
                {relativeDay(day, today)}
              </span>
            )}
          </h1>
          <p className="mt-1 text-sm text-graphite">
            {loading
              ? ' '
              : week
                ? count === 0
                  ? `Nenhum ${terms.appointment.toLowerCase()} nesta semana.`
                  : `${count} ${count === 1 ? terms.appointment.toLowerCase() : terms.appointments.toLowerCase()} na semana.`
                : nobodyWorks && count === 0
                ? 'Ninguém atende neste dia.'
                : count === 0
                ? `Nenhum ${terms.appointment.toLowerCase()} marcado.`
                : `${count} ${count === 1 ? terms.appointment.toLowerCase() : terms.appointments.toLowerCase()} ${count === 1 ? 'marcado' : 'marcados'}.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <fieldset className="flex rounded-md border border-rule-strong bg-surface p-0.5">
            <legend className="sr-only">Visualização</legend>
            {[
              { label: 'Dia', asWeek: false, key: 'D' },
              { label: 'Semana', asWeek: true, key: 'S' },
            ].map((view) => (
              <button
                key={view.label}
                type="button"
                aria-pressed={week === view.asWeek}
                aria-keyshortcuts={view.key}
                title={`${view.label} (${view.key})`}
                onClick={() => show(day, view.asWeek)}
                className={cn(
                  'h-8 rounded px-3 text-sm font-medium',
                  week === view.asWeek ? 'bg-ink text-paper' : 'text-graphite hover:text-ink',
                )}
              >
                {view.label}
              </button>
            ))}
          </fieldset>
          <div className="flex items-center rounded-md border border-rule-strong bg-surface">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => goTo(shiftDay(day, -step))}
              className="rounded-r-none"
              title={week ? 'Semana anterior (←)' : 'Dia anterior (←)'}
              aria-keyshortcuts="ArrowLeft"
            >
              <ChevronLeft aria-hidden />
              <span className="sr-only">{week ? 'Semana anterior' : 'Dia anterior'}</span>
            </Button>
            <Button
              variant="ghost"
              onClick={() => goTo(today)}
              disabled={week ? weekStart === weekStartOf(today) : day === today}
              className="rounded-none border-x border-rule"
              title="Hoje (H)"
              aria-keyshortcuts="H"
            >
              Hoje
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => goTo(shiftDay(day, step))}
              className="rounded-l-none"
              title={week ? 'Próxima semana (→)' : 'Próximo dia (→)'}
              aria-keyshortcuts="ArrowRight"
            >
              <ChevronRight aria-hidden />
              <span className="sr-only">{week ? 'Próxima semana' : 'Próximo dia'}</span>
            </Button>
          </div>
          <Input
            type="date"
            aria-label="Ir para o dia"
            value={day}
            onChange={(event) => isValidDay(event.target.value) && goTo(event.target.value)}
            className="w-auto"
          />
          {can('scheduling.manage') && (
            <Button asChild variant="secondary">
              <Link to="/confirmacoes">
                <CalendarCheck2 aria-hidden />
                Confirmações
              </Link>
            </Button>
          )}
          <Button
            onClick={() => setNewDefaults({ day })}
            disabled={loading || failed}
            title={`${terms.newAppointment} (N)`}
            aria-keyshortcuts="N"
          >
            <Plus aria-hidden />
            {terms.newAppointment}
          </Button>
        </div>
      </header>

      <div className="mt-6">
        {failed ? (
          <ErrorMessage>Não foi possível carregar a agenda. Verifique a conexão e recarregue a página.</ErrorMessage>
        ) : loading || !professionals.data ? (
          <>
            <AgendaSkeleton />
            <output className="sr-only">Carregando agenda</output>
          </>
        ) : professionals.data.length === 0 ? (
          <div className="rounded-lg border border-dashed border-rule-strong bg-surface px-6 py-10 text-center">
            <p className="font-medium">Nenhum {terms.professional.toLowerCase()} cadastrado.</p>
            <p className="mt-1 text-sm text-graphite">
              Cadastre {terms.professionals.toLowerCase()}, serviços e horários de atendimento para começar a agendar.
            </p>
          </div>
        ) : week ? (
          <WeekView
            weekStart={weekStart}
            today={today}
            professionals={professionals.data}
            appointments={weekActive}
            workingHours={workingHours.data ?? []}
            timeZone={timeZone}
            canBook={can('scheduling.manage')}
            onOpenDay={(next) => show(next, false)}
            onNewOnDay={(next) => setNewDefaults({ day: next })}
            onSelectAppointment={setSelected}
          />
        ) : !wide ? (
          <AgendaList
            professionals={professionals.data}
            appointments={active}
            timeZone={timeZone}
            pastUntil={when === 'past' ? 24 * 60 : when === 'today' ? (now ?? 0) : null}
            emptyMessage={nobodyWorks ? 'Ninguém atende neste dia.' : `Nenhum ${terms.appointment.toLowerCase()} marcado.`}
            onSelectAppointment={setSelected}
          />
        ) : (
          <AgendaGrid
            // Uma instância por dia, para abrir rolada no lugar certo (ver AgendaGrid).
            key={day}
            day={day}
            professionals={professionals.data}
            appointments={active}
            workingHours={workingHours.data ?? []}
            timeOff={timeOff.data ?? []}
            timeZone={timeZone}
            when={when}
            onSelectAppointment={setSelected}
            onSelectSlot={(professional, minutes) => setNewDefaults({ day, professionalId: professional.id, minutes })}
          />
        )}
      </div>

      {!week && cancelled.length > 0 && (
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
          // Uma instância nova a cada abertura: o estado começa de onde o usuário clicou.
          key={JSON.stringify(newDefaults)}
          open
          onOpenChange={(open) => !open && setNewDefaults(null)}
          defaults={newDefaults}
          services={services.data}
          professionals={professionals.data}
          onCreated={(appointment) => {
            toast({
              message: `${terms.appointment} de ${appointment.customer_name} às ${formatTime(appointment.starts_at, timeZone)} agendado.`,
            })
            const created = dayOf(appointment.starts_at, timeZone)
            const visible = week ? created >= weekStart && created <= weekEnd : created === day
            if (!visible) goTo(created)
          }}
        />
      )}

      <AppointmentDialog
        appointment={selected}
        onClose={() => setSelected(null)}
        onDone={(message) => toast({ message })}
        onCancelled={handleCancelled}
      />
    </div>
  )
}

function relativeDay(day: string, today: string) {
  if (day === today) return 'Hoje'
  if (day === shiftDay(today, 1)) return 'Amanhã'
  if (day === shiftDay(today, -1)) return 'Ontem'
  return null
}
