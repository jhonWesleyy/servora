import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { ErrorMessage, Spinner } from '@/components/ui/feedback'
import { Input, Select } from '@/components/ui/input'
import { ApiError } from '@/lib/api'
import { dayOf, formatTime, shiftDay } from '@/lib/datetime'
import { useCurrentTenant } from '@/lib/tenant'
import type { Appointment, Professional, Slot } from '@/lib/types'

import { useAvailability, useProfessionals, useRescheduleAppointment } from './api'
import { SlotPicker } from './SlotPicker'

interface Props {
  appointment: Appointment
  onBack: () => void
  onDone: (updated: Appointment) => void
}

/** Same service and customer; pick a new day, professional and free time. */
export function RescheduleForm({ appointment, onBack, onDone }: Props) {
  const { tenant, terms } = useCurrentTenant()
  const timeZone = tenant.timezone
  const professionals = useProfessionals()
  const reschedule = useRescheduleAppointment()

  const [day, setDay] = useState(() => dayOf(appointment.starts_at, timeZone))
  const [professionalId, setProfessionalId] = useState(appointment.professional)
  const [slot, setSlot] = useState<Slot | null>(null)
  const [error, setError] = useState<string | null>(null)

  const offering: Professional[] = (professionals.data ?? []).filter((p) => p.services.includes(appointment.service))
  // `exclude`: the appointment's own time counts as free, so it can move by a few minutes.
  const availability = useAvailability(appointment.service, day, professionalId, appointment.id)
  const slots = availability.data ?? []

  const save = async () => {
    if (!slot) return setError('Escolha o novo horário.')
    setError(null)
    try {
      const updated = await reschedule.mutateAsync({
        id: appointment.id,
        starts_at: slot.starts_at,
        professional: slot.professional,
      })
      onDone(updated)
    } catch (exception) {
      if (exception instanceof ApiError && exception.fieldErrors.starts_at) setSlot(null)
      setError(
        exception instanceof ApiError
          ? (exception.fieldErrors.starts_at ?? exception.message)
          : 'Sem conexão com o servidor. Tente de novo.',
      )
    }
  }

  return (
    <div className="mt-5 grid gap-4 border-t border-rule pt-4">
      <p className="text-sm text-graphite">
        Hoje marcado para {formatTime(appointment.starts_at, timeZone)} com {appointment.professional_name}.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={terms.professional}>
          <Select
            value={professionalId}
            onChange={(event) => {
              setProfessionalId(event.target.value)
              setSlot(null)
            }}
          >
            {offering.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Dia">
          <Input
            type="date"
            value={day}
            onChange={(event) => {
              setDay(event.target.value)
              setSlot(null)
            }}
          />
        </Field>
      </div>

      <fieldset className="grid gap-2">
        <legend className="mb-1.5 text-sm font-medium">Novo horário</legend>
        {availability.isPending ? (
          <Spinner label="Buscando horários" />
        ) : availability.isError ? (
          <ErrorMessage>Não foi possível carregar os horários. Tente outro dia.</ErrorMessage>
        ) : slots.length === 0 ? (
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <p className="text-sm text-graphite">Nenhum horário livre neste dia.</p>
            <Button
              variant="link"
              className="text-sm"
              onClick={() => {
                setDay(shiftDay(day, 1))
                setSlot(null)
              }}
            >
              Ver próximo dia
            </Button>
          </div>
        ) : (
          <SlotPicker
            slots={slots}
            selected={slot}
            onSelect={setSlot}
            timeZone={timeZone}
            professionals={offering}
            groupByProfessional={false}
          />
        )}
      </fieldset>

      <ErrorMessage>{error}</ErrorMessage>

      <div className="flex gap-2">
        <Button onClick={() => void save()} disabled={reschedule.isPending}>
          {reschedule.isPending ? 'Remarcando…' : 'Remarcar'}
        </Button>
        <Button variant="secondary" onClick={onBack}>
          Voltar
        </Button>
      </div>
    </div>
  )
}
