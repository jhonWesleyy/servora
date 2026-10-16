import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { ErrorMessage } from '@/components/ui/feedback'
import { Input, Select } from '@/components/ui/input'
import { useToast } from '@/components/ui/toast'
import { ApiError } from '@/lib/api'
import { dayOf, formatDayLong, formatTime, shiftDay, todayIn, zonedInstant } from '@/lib/datetime'
import { useCurrentTenant } from '@/lib/tenant'
import type { TimeOff } from '@/lib/types'
import { capitalize } from '@/lib/utils'

import { useAllProfessionals, useCreateTimeOff, useDeleteTimeOff, useUpcomingTimeOff } from './api'
import { ListSkeleton } from './SettingsList'

export function TimeOffPage() {
  const { tenant, terms } = useCurrentTenant()
  const timeZone = tenant.timezone
  const today = todayIn(timeZone)
  const professionals = useAllProfessionals()
  const timeOff = useUpcomingTimeOff(today)
  const remove = useDeleteTimeOff()
  const toast = useToast()
  const [creating, setCreating] = useState(false)

  const names = new Map((professionals.data ?? []).map((p) => [p.id, p.name]))
  const blocks = [...(timeOff.data ?? [])].sort((a, b) => a.starts_at.localeCompare(b.starts_at))

  const describe = (block: TimeOff) => {
    const startDay = dayOf(block.starts_at, timeZone)
    const endDay = dayOf(block.ends_at, timeZone)
    const startTime = formatTime(block.starts_at, timeZone)
    const endTime = formatTime(block.ends_at, timeZone)
    if (startTime === '00:00' && endTime === '00:00') {
      const lastDay = shiftDay(endDay, -1)
      return lastDay === startDay
        ? `${capitalize(formatDayLong(startDay))}, dia inteiro`
        : `${capitalize(formatDayLong(startDay))} a ${formatDayLong(lastDay)}`
    }
    return startDay === endDay
      ? `${capitalize(formatDayLong(startDay))}, ${startTime}–${endTime}`
      : `${capitalize(formatDayLong(startDay))} ${startTime} a ${formatDayLong(endDay)} ${endTime}`
  }

  const deleteBlock = async (block: TimeOff) => {
    try {
      await remove.mutateAsync(block.id)
      toast({ message: `Bloqueio de ${names.get(block.professional) ?? ''} removido. O horário volta a ficar livre.` })
    } catch (exception) {
      toast({
        tone: 'error',
        message: exception instanceof ApiError ? exception.message : 'Sem conexão com o servidor. Tente de novo.',
      })
    }
  }

  return (
    <section aria-labelledby="time-off-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="time-off-title" className="text-lg font-semibold">
            Folgas e bloqueios
          </h2>
          <p className="text-sm text-graphite">
            Períodos em que um {terms.professional.toLowerCase()} não atende: férias, consultas, compromissos.
          </p>
        </div>
        <Button onClick={() => setCreating(true)} disabled={!professionals.data?.length}>
          <Plus aria-hidden />
          Novo bloqueio
        </Button>
      </div>

      <div className="mt-4">
        {timeOff.isPending || professionals.isPending ? (
          <ListSkeleton />
        ) : timeOff.isError ? (
          <ErrorMessage>Não foi possível carregar os bloqueios. Recarregue a página.</ErrorMessage>
        ) : blocks.length === 0 ? (
          <p className="rounded-lg border border-dashed border-rule-strong bg-surface px-4 py-8 text-center text-sm text-graphite">
            Nenhuma folga ou bloqueio a partir de hoje.
          </p>
        ) : (
          <ul className="divide-y divide-rule rounded-lg border border-rule bg-surface">
            {blocks.map((block) => (
              <li key={block.id} className="flex items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{names.get(block.professional) ?? 'Removido'}</span>
                  <span className="block text-sm text-graphite">
                    {describe(block)}
                    {block.reason && `. ${block.reason}`}
                  </span>
                </span>
                <Button variant="ghost" size="icon" onClick={() => void deleteBlock(block)} disabled={remove.isPending}>
                  <Trash2 aria-hidden />
                  <span className="sr-only">Remover bloqueio de {names.get(block.professional)}</span>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {creating && <NewTimeOffDialog onClose={() => setCreating(false)} />}
    </section>
  )
}

function NewTimeOffDialog({ onClose }: { onClose: () => void }) {
  const { tenant, terms } = useCurrentTenant()
  const timeZone = tenant.timezone
  const today = todayIn(timeZone)
  const professionals = (useAllProfessionals().data ?? []).filter((p) => p.is_active)
  const create = useCreateTimeOff()
  const toast = useToast()

  const [professional, setProfessional] = useState(professionals[0]?.id ?? '')
  const [allDay, setAllDay] = useState(true)
  const [startDay, setStartDay] = useState(today)
  const [endDay, setEndDay] = useState(today)
  const [startTime, setStartTime] = useState('12:00')
  const [endTime, setEndTime] = useState('13:00')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  const submit = async () => {
    setError(null)
    // Whole days run from midnight of the first day to midnight after the last one.
    const startsAt = zonedInstant(startDay, allDay ? '00:00' : startTime, timeZone)
    const endsAt = allDay ? zonedInstant(shiftDay(endDay, 1), '00:00', timeZone) : zonedInstant(endDay, endTime, timeZone)
    if (endsAt <= startsAt) return setError('O fim precisa ser depois do início.')
    try {
      await create.mutateAsync({ professional, starts_at: startsAt, ends_at: endsAt, reason: reason.trim() })
      toast({ message: 'Bloqueio criado. Esses horários não aparecem mais como livres.' })
      onClose()
    } catch (exception) {
      setError(exception instanceof ApiError ? exception.message : 'Sem conexão com o servidor. Tente de novo.')
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title="Novo bloqueio">
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <Field label={terms.professional}>
          <Select value={professional} onChange={(event) => setProfessional(event.target.value)}>
            {professionals.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>

        <label className="flex items-center gap-2.5 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-[var(--color-brand)]"
            checked={allDay}
            onChange={(event) => setAllDay(event.target.checked)}
          />
          Dia inteiro
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2">
            <Field label="Início">
              <Input
                type="date"
                value={startDay}
                min={today}
                onChange={(event) => {
                  setStartDay(event.target.value)
                  if (event.target.value > endDay) setEndDay(event.target.value)
                }}
              />
            </Field>
            {!allDay && (
              <Input type="time" step={300} aria-label="Hora de início" value={startTime} onChange={(event) => setStartTime(event.target.value)} />
            )}
          </div>
          <div className="grid gap-2">
            <Field label={allDay ? 'Último dia' : 'Fim'}>
              <Input type="date" value={endDay} min={startDay} onChange={(event) => setEndDay(event.target.value)} />
            </Field>
            {!allDay && (
              <Input type="time" step={300} aria-label="Hora de fim" value={endTime} onChange={(event) => setEndTime(event.target.value)} />
            )}
          </div>
        </div>

        <Field label="Motivo" hint="Opcional. Aparece na agenda para a equipe.">
          <Input value={reason} maxLength={200} onChange={(event) => setReason(event.target.value)} />
        </Field>

        <p className="text-[13px] text-graphite">Horários no fuso da empresa ({tenant.timezone}).</p>
        <ErrorMessage>{error}</ErrorMessage>

        <div className="flex justify-end gap-2 border-t border-rule pt-4">
          <Button variant="secondary" onClick={onClose}>
            Voltar
          </Button>
          <Button type="submit" disabled={create.isPending || !professional}>
            {create.isPending ? 'Criando…' : 'Criar bloqueio'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
