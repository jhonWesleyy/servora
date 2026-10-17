import { ChevronLeft, Copy, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'

import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { ErrorMessage, Spinner } from '@/components/ui/feedback'
import { Input, Select } from '@/components/ui/input'
import { useToast } from '@/components/ui/toast'
import { ApiError } from '@/lib/api'
import { useCurrentTenant, useTenant } from '@/lib/tenant'
import type { Professional, Service } from '@/lib/types'
import { cn, formatMoney } from '@/lib/utils'

import {
  useAllProfessionals,
  useAllServices,
  useMembers,
  useProfessionalWeek,
  useSaveProfessional,
  useSaveWeek,
} from './api'
import type { WeekInterval } from './api'
import { WEEKDAYS, describeDay, validateWeek, weekFromApi, weekToApi, type Week } from './week'

export function ProfessionalPage() {
  const { professionalId = '' } = useParams()
  const { terms } = useCurrentTenant()
  const professionals = useAllProfessionals()
  const services = useAllServices()
  const week = useProfessionalWeek(professionalId)
  const professional = professionals.data?.find((p) => p.id === professionalId)

  return (
    <div className="grid gap-8">
      <Link to=".." relative="path" className="inline-flex items-center gap-1 text-sm text-graphite hover:text-ink">
        <ChevronLeft className="size-4" aria-hidden />
        {terms.professionals}
      </Link>
      {professionals.isPending || services.isPending ? (
        <Spinner />
      ) : !professional ? (
        <ErrorMessage>Não encontramos este cadastro. Ele pode ter sido removido.</ErrorMessage>
      ) : (
        <>
          <ProfileSection key={`profile-${professional.id}`} professional={professional} services={services.data ?? []} />
          {week.isPending ? (
            <Spinner label="Carregando expediente" />
          ) : week.isError ? (
            <ErrorMessage>Não foi possível carregar o expediente.</ErrorMessage>
          ) : (
            <WeekSection key={`week-${professional.id}`} professional={professional} initial={week.data} />
          )}
        </>
      )}
    </div>
  )
}

function ProfileSection({ professional, services }: { professional: Professional; services: Service[] }) {
  const { terms } = useCurrentTenant()
  const toast = useToast()
  const save = useSaveProfessional()
  const [name, setName] = useState(professional.name)
  const [chosen, setChosen] = useState(() => new Set(professional.services))
  const [membershipId, setMembershipId] = useState(professional.membership ?? '')
  const { can } = useTenant()
  const members = useMembers(can('members.view'))
  // Active logins not already linked to another professional.
  const linkable = (members.data ?? []).filter(
    (m) => (m.is_active || m.id === professional.membership) && (!m.professional || m.professional.id === professional.id),
  )
  const [error, setError] = useState<string | null>(null)
  const activeServices = services.filter((s) => s.is_active || chosen.has(s.id))

  const submit = async (body: Partial<Professional>, message: string) => {
    setError(null)
    try {
      await save.mutateAsync({ id: professional.id, ...body })
      toast({ message })
    } catch (exception) {
      setError(exception instanceof ApiError ? exception.message : 'Sem conexão com o servidor. Tente de novo.')
    }
  }

  return (
    <section aria-labelledby="profile-title" className="grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="profile-title" className="text-lg font-semibold">
          {professional.name}
        </h2>
        {!professional.is_active && (
          <span className="rounded bg-ink/5 px-1.5 py-0.5 text-[12px] font-medium text-graphite">Inativo</span>
        )}
      </div>
      <form
        noValidate
        className="grid gap-4 rounded-lg border border-rule bg-surface p-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (name.trim().length < 2) return setError('Informe o nome.')
          void submit(
            { name: name.trim(), services: [...chosen], ...(members.data && { membership: membershipId || null }) },
            `Dados de ${name.trim()} salvos.`,
          )
        }}
      >
        <Field label="Nome" className="sm:max-w-sm">
          <Input value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        {members.data && (
          <Field
            label="Acesso ao sistema"
            hint="O login de quem é este profissional. Convide a pessoa na aba Equipe para ela aparecer aqui."
            className="sm:max-w-sm"
          >
            <Select value={membershipId} onChange={(event) => setMembershipId(event.target.value)}>
              <option value="">Sem login vinculado</option>
              {linkable.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.full_name || member.email}
                  {member.full_name ? ` (${member.email})` : ''}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <fieldset>
          <legend className="text-sm font-medium">Serviços que realiza</legend>
          {activeServices.length === 0 ? (
            <p className="mt-1.5 text-sm text-graphite">Cadastre serviços antes, na aba Serviços.</p>
          ) : (
            <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
              {activeServices.map((service) => (
                <label key={service.id} className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-paper">
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--color-brand)]"
                    checked={chosen.has(service.id)}
                    onChange={(event) => {
                      const next = new Set(chosen)
                      if (event.target.checked) next.add(service.id)
                      else next.delete(service.id)
                      setChosen(next)
                    }}
                  />
                  <span className="flex-1">{service.name}</span>
                  <span className="text-[13px] text-graphite tabular-nums">
                    {service.duration_minutes} min, {formatMoney(service.price)}
                  </span>
                </label>
              ))}
            </div>
          )}
        </fieldset>
        <ErrorMessage>{error}</ErrorMessage>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-rule pt-4">
          <Button
            variant="ghost"
            className={cn('-ml-3', professional.is_active && 'text-danger hover:text-danger')}
            disabled={save.isPending}
            onClick={() =>
              void submit(
                { is_active: !professional.is_active },
                professional.is_active
                  ? `${professional.name} desativado. Não aparece mais na agenda nem para novos ${terms.appointments.toLowerCase()}.`
                  : `${professional.name} reativado.`,
              )
            }
          >
            {professional.is_active ? 'Desativar' : 'Reativar'}
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Salvando…' : 'Salvar dados'}
          </Button>
        </div>
      </form>
    </section>
  )
}

function WeekSection({ professional, initial }: { professional: Professional; initial: WeekInterval[] }) {
  const toast = useToast()
  const save = useSaveWeek(professional.id)
  const [week, setWeek] = useState<Week>(() => weekFromApi(initial))
  const [error, setError] = useState<string | null>(null)
  const [submitted, setSubmitted] = useState(false)
  const problems = validateWeek(week)
  const dirty = JSON.stringify(weekToApi(week)) !== JSON.stringify(weekToApi(weekFromApi(initial)))

  const update = (weekday: number, intervals: Week[number]) =>
    setWeek((current) => current.map((day, index) => (index === weekday ? intervals : day)))

  const copyMondayToWeekdays = () =>
    setWeek((current) => current.map((day, index) => (index >= 1 && index <= 4 ? current[0].map((i) => ({ ...i })) : day)))

  const submit = async () => {
    setSubmitted(true)
    if (Object.keys(problems).length) return
    setError(null)
    try {
      await save.mutateAsync(weekToApi(week))
      toast({ message: `Expediente de ${professional.name} salvo.` })
    } catch (exception) {
      setError(exception instanceof ApiError ? exception.message : 'Sem conexão com o servidor. Tente de novo.')
    }
  }

  return (
    <section aria-labelledby="week-title" className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="week-title" className="text-lg font-semibold">
            Expediente da semana
          </h2>
          <p className="text-sm text-graphite">
            Horários em que é possível agendar. Use mais de um intervalo para pausas, como o almoço.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={copyMondayToWeekdays} disabled={!week[0].length}>
          <Copy aria-hidden />
          Copiar segunda para terça a sexta
        </Button>
      </div>

      <ul className="divide-y divide-rule rounded-lg border border-rule bg-surface">
        {WEEKDAYS.map((label, weekday) => {
          const day = week[weekday]
          const problem = submitted ? problems[weekday] : undefined
          return (
            <li key={label} className="grid gap-2 px-4 py-3 sm:grid-cols-[7rem_1fr] sm:items-start">
              <div className="pt-1.5">
                <p className="text-sm font-medium">{label}</p>
                <p className="text-[13px] text-graphite sm:hidden">{describeDay(day)}</p>
              </div>
              <div className="grid gap-2">
                {day.length === 0 && <p className="pt-1.5 text-sm text-graphite">Não atende</p>}
                {day.map((interval, index) => (
                  <div key={index} className="flex flex-wrap items-center gap-2">
                    <Input
                      type="time"
                      step={300}
                      aria-label={`${label}, início do intervalo ${index + 1}`}
                      aria-invalid={problem ? true : undefined}
                      value={interval.start}
                      onChange={(event) =>
                        update(weekday, day.map((i, n) => (n === index ? { ...i, start: event.target.value } : i)))
                      }
                      className="w-28"
                    />
                    <span className="text-sm text-graphite">até</span>
                    <Input
                      type="time"
                      step={300}
                      aria-label={`${label}, fim do intervalo ${index + 1}`}
                      aria-invalid={problem ? true : undefined}
                      value={interval.end}
                      onChange={(event) =>
                        update(weekday, day.map((i, n) => (n === index ? { ...i, end: event.target.value } : i)))
                      }
                      className="w-28"
                    />
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => update(weekday, day.filter((_, n) => n !== index))}
                    >
                      <Trash2 aria-hidden />
                      <span className="sr-only">
                        Remover intervalo {index + 1} de {label.toLowerCase()}
                      </span>
                    </Button>
                  </div>
                ))}
                {problem && <p className="text-[13px] text-danger">{problem}</p>}
                <Button
                  variant="link"
                  className="justify-self-start text-sm"
                  onClick={() => {
                    const last = day.at(-1)
                    // A sensible next interval: after the last one, or a business-day default.
                    update(weekday, [...day, last ? { start: last.end, end: last.end < '18:00' ? '18:00' : '23:00' } : { start: '09:00', end: '18:00' }])
                  }}
                >
                  <Plus className="size-3.5" aria-hidden />
                  {day.length ? 'Adicionar intervalo' : 'Atende neste dia'}
                </Button>
              </div>
            </li>
          )
        })}
      </ul>

      <ErrorMessage>{error}</ErrorMessage>
      <div className="flex items-center justify-end gap-3">
        {dirty && <p className="text-sm text-graphite">Alterações não salvas.</p>}
        <Button onClick={() => void submit()} disabled={save.isPending || !dirty}>
          {save.isPending ? 'Salvando…' : 'Salvar expediente'}
        </Button>
      </div>
    </section>
  )
}
