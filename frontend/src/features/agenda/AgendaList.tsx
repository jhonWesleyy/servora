import { useState } from 'react'

import { ChoiceChips } from '@/components/ui/chips'
import { EmptyState } from '@/components/ui/feedback'
import { formatTime, minutesOfDay } from '@/lib/datetime'
import type { Appointment, Professional } from '@/lib/types'
import { cn } from '@/lib/utils'

import { PILL_STYLES, STATUS_ICONS, STATUS_LABELS } from './status'

interface Props {
  professionals: Professional[]
  appointments: Appointment[]
  timeZone: string
  /** Minuto do dia antes do qual os horários já passaram (null quando o dia é futuro). */
  pastUntil: number | null
  emptyMessage: string
  onSelectAppointment: (appointment: Appointment) => void
}

/** Versão para celular: o dia como lista em ordem de horário, com filtro por profissional. */
export function AgendaList({ professionals, appointments, timeZone, pastUntil, emptyMessage, onSelectAppointment }: Props) {
  const [professionalId, setProfessionalId] = useState<string>('')
  const visible = appointments
    .filter((a) => !professionalId || a.professional === professionalId)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))

  return (
    <div className="grid gap-3">
      {professionals.length > 1 && (
        <ChoiceChips
          legend="Filtrar por técnico"
          tone="brand"
          options={[{ value: '', label: 'Todos' }, ...professionals.map((p) => ({ value: p.id, label: p.name }))]}
          value={professionalId}
          onChange={setProfessionalId}
        />
      )}

      {visible.length === 0 ? (
        <EmptyState>{emptyMessage}</EmptyState>
      ) : (
        <ul className="divide-y divide-rule overflow-hidden rounded-lg border border-rule bg-surface">
          {visible.map((appointment) => {
            const Icon = STATUS_ICONS[appointment.status]
            const over = pastUntil !== null && minutesOfDay(appointment.ends_at, timeZone) <= pastUntil
            return (
              <li key={appointment.id}>
                <button
                  type="button"
                  onClick={() => onSelectAppointment(appointment)}
                  className={cn('flex w-full gap-3 px-4 py-3 text-left hover:bg-paper', over && 'opacity-60')}
                >
                  <span className="w-12 shrink-0 pt-0.5 text-[15px] font-semibold tabular-nums">
                    {formatTime(appointment.starts_at, timeZone)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{appointment.customer_name}</span>
                    <span className="block truncate text-sm text-graphite">
                      {appointment.service_name} com {appointment.professional_name}
                    </span>
                    {appointment.address_summary && (
                      <span className="block truncate text-[13px] text-graphite">{appointment.address_summary}</span>
                    )}
                  </span>
                  <span
                    className={cn(
                      'inline-flex h-6 shrink-0 items-center gap-1 self-center rounded px-1.5 text-[12px] font-medium',
                      PILL_STYLES[appointment.status],
                    )}
                  >
                    {Icon && <Icon className="size-3.5" aria-hidden />}
                    {STATUS_LABELS[appointment.status]}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
