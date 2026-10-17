import { format, parseISO } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { Plus } from 'lucide-react'
import { useState } from 'react'

import { ChoiceChips } from '@/components/ui/chips'
import { dayOf, formatTime, shiftDay } from '@/lib/datetime'
import type { Appointment, Professional, WorkingHours } from '@/lib/types'
import { cn } from '@/lib/utils'

import { weekdayOf } from './layout'
import { STATUS_ICONS, STATUS_LABELS } from './status'

/** Segunda-feira da semana de `day` (semanas de segunda a domingo, como WorkingHours). */
export function weekStartOf(day: string) {
  return shiftDay(day, -weekdayOf(day))
}

interface Props {
  weekStart: string
  today: string
  professionals: Professional[]
  /** Horários da semana, já sem os cancelados. */
  appointments: Appointment[]
  workingHours: WorkingHours[]
  timeZone: string
  canBook: boolean
  onOpenDay: (day: string) => void
  onNewOnDay: (day: string) => void
  onSelectAppointment: (appointment: Appointment) => void
}

/** A semana em sete colunas de horários (empilhadas em telas pequenas), com filtro por profissional. */
export function WeekView({
  weekStart,
  today,
  professionals,
  appointments,
  workingHours,
  timeZone,
  canBook,
  onOpenDay,
  onNewOnDay,
  onSelectAppointment,
}: Props) {
  const [professionalId, setProfessionalId] = useState('')
  const shown = professionalId ? professionals.filter((p) => p.id === professionalId) : professionals
  const shownIds = new Set(shown.map((p) => p.id))
  const days = Array.from({ length: 7 }, (_, index) => shiftDay(weekStart, index))
  const byDay = new Map<string, Appointment[]>()
  for (const appointment of appointments) {
    if (!shownIds.has(appointment.professional)) continue
    const day = dayOf(appointment.starts_at, timeZone)
    byDay.set(day, [...(byDay.get(day) ?? []), appointment])
  }

  return (
    <div className="grid gap-3">
      {professionals.length > 1 && (
        <ChoiceChips
          legend="Filtrar por profissional"
          tone="brand"
          options={[{ value: '', label: 'Todos' }, ...professionals.map((p) => ({ value: p.id, label: p.name }))]}
          value={professionalId}
          onChange={setProfessionalId}
        />
      )}

      <ol className="grid gap-px overflow-hidden rounded-lg border border-rule bg-rule sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        {days.map((day) => {
          const items = (byDay.get(day) ?? []).sort((a, b) => a.starts_at.localeCompare(b.starts_at))
          const open = workingHours.some((shift) => shift.weekday === weekdayOf(day) && shownIds.has(shift.professional))
          const past = day < today
          const date = parseISO(day)
          return (
            <li key={day} className={cn('flex min-h-40 flex-col bg-surface', !open && 'bg-paper')}>
              <button
                type="button"
                onClick={() => onOpenDay(day)}
                className={cn(
                  'flex items-baseline justify-between gap-2 border-b border-rule px-3 py-2 text-left hover:bg-paper',
                  day === today && 'bg-brand-soft hover:bg-brand-soft',
                )}
              >
                <span>
                  <span className={cn('text-[13px] capitalize', day === today ? 'text-brand-fg' : 'text-graphite')}>
                    {format(date, 'EEEEEE', { locale: ptBR })}
                  </span>{' '}
                  <span className={cn('text-lg font-semibold tabular-nums', day === today && 'text-brand-fg')}>
                    {format(date, 'd')}
                  </span>{' '}
                  <span className="sr-only">{format(date, "'de' MMMM", { locale: ptBR })}, abrir o dia.</span>
                </span>
                <span className="text-[13px] text-graphite">{items.length ? items.length : open ? '' : 'Fechado'}</span>
              </button>

              <ul className={cn('grid flex-1 content-start gap-1 p-1.5', past && 'opacity-60')}>
                {items.map((appointment) => {
                  const Icon = STATUS_ICONS[appointment.status]
                  return (
                    <li key={appointment.id}>
                      <button
                        type="button"
                        onClick={() => onSelectAppointment(appointment)}
                        className="w-full rounded-md px-1.5 py-1 text-left hover:bg-paper"
                      >
                        <span className="flex items-center gap-1.5 text-[13px]">
                          <span className="font-semibold tabular-nums">{formatTime(appointment.starts_at, timeZone)}</span>
                          <span className="min-w-0 flex-1 truncate font-medium">{appointment.customer_name}</span>
                          {Icon && <Icon className="size-3.5 shrink-0 text-graphite" aria-hidden />}
                          <span className="sr-only">{STATUS_LABELS[appointment.status]}</span>
                        </span>
                        <span className="block truncate text-[12px] text-graphite">
                          {appointment.service_name}
                          {!professionalId && professionals.length > 1 && `, ${appointment.professional_name}`}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>

              {canBook && open && day >= today && (
                <button
                  type="button"
                  onClick={() => onNewOnDay(day)}
                  className="m-1.5 mt-0 flex items-center justify-center gap-1 rounded-md py-1 text-[13px] text-graphite hover:bg-paper hover:text-ink"
                >
                  <Plus className="size-3.5" aria-hidden />
                  Agendar
                  <span className="sr-only">em {format(date, "d 'de' MMMM", { locale: ptBR })}</span>
                </button>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
