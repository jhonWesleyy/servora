import { zodResolver } from '@hookform/resolvers/zod'
import { useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { ErrorMessage, Spinner } from '@/components/ui/feedback'
import { Input, Select, Textarea } from '@/components/ui/input'
import { ApiError } from '@/lib/api'
import { formatTime, minutesOfDay, shiftDay } from '@/lib/datetime'
import { useCurrentTenant } from '@/lib/tenant'
import type { Appointment, Customer, Professional, Service, Slot } from '@/lib/types'
import { cn, formatMoney } from '@/lib/utils'

import { useAvailability, useCreateAppointment, useCreateCustomer, useCustomerSearch } from './api'

export interface NewAppointmentDefaults {
  day: string
  professionalId?: string
  minutes?: number
}

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  defaults: NewAppointmentDefaults
  services: Service[]
  professionals: Professional[]
  onCreated: (appointment: Appointment) => void
}

const newCustomerSchema = z.object({
  full_name: z.string().trim().min(2, 'Informe o nome.'),
  phone: z
    .string()
    .trim()
    .refine((value) => value === '' || value.replace(/\D/g, '').length >= 10, 'Telefone com DDD, ex.: (11) 98765-4321.'),
})
type NewCustomer = z.infer<typeof newCustomerSchema>

export function NewAppointmentDialog({ open, onOpenChange, defaults, services, professionals, onCreated }: Props) {
  const { tenant, terms } = useCurrentTenant()
  const timeZone = tenant.timezone

  // The parent remounts this dialog per opening (`key`), so state starts from `defaults`.
  const [serviceId, setServiceId] = useState(() => {
    const professional = professionals.find((p) => p.id === defaults.professionalId)
    return professional?.services.length === 1 ? professional.services[0] : ''
  })
  const [chosenProfessionalId, setProfessionalId] = useState(defaults.professionalId ?? '')
  const [day, setDay] = useState(defaults.day)
  const [chosenSlot, setSlot] = useState<Slot | null>(null)
  // The clicked grid time stays preselected until the user picks something else.
  const [usePrefilledTime, setUsePrefilledTime] = useState(defaults.minutes !== undefined)
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [creatingCustomer, setCreatingCustomer] = useState(false)
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [showErrors, setShowErrors] = useState(false)

  const availableProfessionals = useMemo(
    () => (serviceId ? professionals.filter((p) => p.services.includes(serviceId)) : professionals),
    [professionals, serviceId],
  )
  // A professional who doesn't offer the chosen service falls back to "anyone".
  const professionalId = availableProfessionals.some((p) => p.id === chosenProfessionalId) ? chosenProfessionalId : ''

  const availability = useAvailability(serviceId, day, professionalId)
  const slots = useMemo(() => availability.data ?? [], [availability.data])

  const prefilledSlot = usePrefilledTime
    ? (slots.find(
        (s) =>
          minutesOfDay(s.starts_at, timeZone) === defaults.minutes &&
          (!defaults.professionalId || s.professional === defaults.professionalId),
      ) ?? null)
    : null
  const slot = chosenSlot ?? prefilledSlot
  const pickSlot = (next: Slot | null) => {
    setSlot(next)
    setUsePrefilledTime(false)
  }

  const customerForm = useForm<NewCustomer>({ resolver: zodResolver(newCustomerSchema), defaultValues: { full_name: '', phone: '' } })
  const createCustomer = useCreateCustomer()
  const createAppointment = useCreateAppointment()
  const submitting = createCustomer.isPending || createAppointment.isPending
  const service = services.find((s) => s.id === serviceId)

  // Running summary of what has been chosen so far, so the footer is never empty.
  const summaryProfessional = professionals.find((p) => p.id === (slot?.professional ?? professionalId))?.name
  const summary = service
    ? [
        service.name + (summaryProfessional ? ` com ${summaryProfessional}` : ''),
        slot && `${formatTime(slot.starts_at, timeZone)}–${formatTime(slot.ends_at, timeZone)}`,
        formatMoney(service.price),
      ]
        .filter(Boolean)
        .join(', ')
    : `Escolha o serviço, o horário e o ${terms.customer.toLowerCase()}.`

  const submit = async () => {
    setError(null)
    setShowErrors(true)
    if (!serviceId || !slot) return
    let chosen = customer
    if (creatingCustomer) {
      const valid = await customerForm.trigger()
      if (!valid) return
    } else if (!chosen) {
      return
    }
    try {
      if (creatingCustomer) {
        chosen = await createCustomer.mutateAsync(customerForm.getValues())
        setCustomer(chosen)
        setCreatingCustomer(false)
      }
      const appointment = await createAppointment.mutateAsync({
        customer: chosen!.id,
        professional: slot.professional,
        service: serviceId,
        starts_at: slot.starts_at,
        notes,
      })
      onCreated(appointment)
      onOpenChange(false)
    } catch (exception) {
      if (exception instanceof ApiError) {
        const fields = exception.fieldErrors
        if (fields.phone) customerForm.setError('phone', { message: fields.phone })
        if (fields.starts_at) pickSlot(null)
        setError(fields.starts_at ?? fields.phone ?? exception.message)
      } else {
        setError('Sem conexão com o servidor. Tente de novo.')
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={terms.newAppointment} className="sm:max-w-2xl">
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
        className="grid gap-4"
      >
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto]">
          <Field
            label="Serviço"
            error={showErrors && !serviceId ? 'Escolha o serviço.' : undefined}
            hint={service ? `${service.duration_minutes} min, ${formatMoney(service.price)}` : undefined}
          >
            <Select
              value={serviceId}
              onChange={(event) => {
                setServiceId(event.target.value)
                setSlot(null)
              }}
            >
              <option value="">Escolha…</option>
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={terms.professional}>
            <Select
              value={professionalId}
              onChange={(event) => {
                setProfessionalId(event.target.value)
                pickSlot(null)
              }}
            >
              <option value="">Qualquer um</option>
              {availableProfessionals.map((p) => (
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
                pickSlot(null)
              }}
            />
          </Field>
        </div>

        <fieldset className="grid gap-2">
          <legend className="mb-1.5 text-sm font-medium">Horário livre</legend>
          {!serviceId ? (
            <p className="text-sm text-graphite">Escolha o serviço para ver os horários livres.</p>
          ) : availability.isPending ? (
            <Spinner label="Buscando horários" />
          ) : availability.isError ? (
            <ErrorMessage>Não foi possível carregar os horários. Tente outro dia.</ErrorMessage>
          ) : slots.length === 0 ? (
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <p className="text-sm text-graphite">
                Nenhum horário livre neste dia. Tente outro dia ou outro {terms.professional.toLowerCase()}.
              </p>
              <Button
                variant="link"
                className="text-sm"
                onClick={() => {
                  setDay(shiftDay(day, 1))
                  pickSlot(null)
                }}
              >
                Ver próximo dia
              </Button>
            </div>
          ) : (
            <SlotPicker
              slots={slots}
              selected={slot}
              onSelect={pickSlot}
              timeZone={timeZone}
              professionals={professionals}
              groupByProfessional={!professionalId}
            />
          )}
          {showErrors && serviceId && !slot && slots.length > 0 && (
            <p className="text-[13px] text-danger">Escolha um horário.</p>
          )}
        </fieldset>

        <fieldset className="grid gap-2">
          <legend className="mb-1.5 text-sm font-medium">{terms.customer}</legend>
          {customer ? (
            <div className="flex items-center justify-between gap-3 rounded-md border border-rule bg-paper px-3 py-2">
              <span>
                <span className="block text-sm font-medium">{customer.full_name}</span>
                {customer.phone && <span className="block text-[13px] text-graphite">{formatPhone(customer.phone)}</span>}
              </span>
              <Button variant="ghost" size="sm" onClick={() => setCustomer(null)}>
                Trocar
              </Button>
            </div>
          ) : creatingCustomer ? (
            <div className="grid gap-3 rounded-md border border-rule p-3 sm:grid-cols-2">
              <Field label="Nome" error={customerForm.formState.errors.full_name?.message}>
                <Input autoComplete="off" {...customerForm.register('full_name')} />
              </Field>
              <Field label="Telefone" error={customerForm.formState.errors.phone?.message}>
                <Input type="tel" inputMode="tel" autoComplete="off" {...customerForm.register('phone')} />
              </Field>
              <Button variant="link" className="justify-self-start sm:col-span-2" onClick={() => setCreatingCustomer(false)}>
                Buscar um {terms.customer.toLowerCase()} cadastrado
              </Button>
            </div>
          ) : (
            <CustomerSearch
              onSelect={setCustomer}
              onCreateNew={(name) => {
                customerForm.reset({ full_name: name, phone: '' })
                setCreatingCustomer(true)
              }}
              invalid={showErrors}
              label={terms.customer}
            />
          )}
        </fieldset>

        <Field label="Observações">
          <Textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={1000} />
        </Field>

        <ErrorMessage>{error}</ErrorMessage>

        <div className="flex flex-col-reverse gap-2 border-t border-rule pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-graphite">{summary}</p>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Voltar
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Agendando…' : 'Agendar'}
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  )
}

function SlotPicker({
  slots,
  selected,
  onSelect,
  timeZone,
  professionals,
  groupByProfessional,
}: {
  slots: Slot[]
  selected: Slot | null
  onSelect: (slot: Slot) => void
  timeZone: string
  professionals: Professional[]
  groupByProfessional: boolean
}) {
  const groups = groupByProfessional
    ? professionals
        .map((p) => ({ name: p.name, slots: slots.filter((s) => s.professional === p.id) }))
        .filter((group) => group.slots.length)
    : [{ name: '', slots }]

  return (
    <div className="grid max-h-56 gap-3 overflow-y-auto pr-1">
      {groups.map((group) => (
        <div key={group.name || 'all'}>
          {group.name && <p className="mb-1.5 text-[13px] font-medium text-graphite">{group.name}</p>}
          <div className="flex flex-wrap gap-1.5">
            {group.slots.map((slot) => {
              const active = selected?.starts_at === slot.starts_at && selected.professional === slot.professional
              return (
                <button
                  key={slot.professional + slot.starts_at}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelect(slot)}
                  className={cn(
                    'h-8 rounded-md border px-2.5 text-sm tabular-nums',
                    active ? 'border-brand bg-brand text-on-brand' : 'border-rule-strong bg-surface hover:border-brand hover:text-brand-fg',
                  )}
                >
                  {formatTime(slot.starts_at, timeZone)}
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

function CustomerSearch({
  onSelect,
  onCreateNew,
  invalid,
  label,
}: {
  onSelect: (customer: Customer) => void
  onCreateNew: (name: string) => void
  invalid: boolean
  label: string
}) {
  const [term, setTerm] = useState('')
  const search = useCustomerSearch(term)
  const results = term.trim().length >= 2 ? (search.data ?? []) : []
  const looksLikeName = /[a-zà-ú]/i.test(term)

  return (
    <div className="grid gap-2">
      <Input
        type="search"
        placeholder="Nome ou telefone"
        aria-label={`Buscar ${label.toLowerCase()}`}
        aria-invalid={invalid || undefined}
        value={term}
        onChange={(event) => setTerm(event.target.value)}
      />
      {results.length > 0 && (
        <ul className="divide-y divide-rule overflow-hidden rounded-md border border-rule">
          {results.map((customer) => (
            <li key={customer.id}>
              <button
                type="button"
                onClick={() => onSelect(customer)}
                className="flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left hover:bg-paper"
              >
                <span className="text-sm font-medium">{customer.full_name}</span>
                <span className="text-[13px] text-graphite tabular-nums">{formatPhone(customer.phone)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {term.trim().length >= 2 && !search.isFetching && results.length === 0 && (
        <p className="text-sm text-graphite">Nenhum cadastro encontrado.</p>
      )}
      <Button variant="link" className="justify-self-start" onClick={() => onCreateNew(looksLikeName ? term.trim() : '')}>
        Cadastrar novo {label.toLowerCase()}
      </Button>
      {invalid && <p className="text-[13px] text-danger">Escolha ou cadastre o {label.toLowerCase()}.</p>}
    </div>
  )
}

/** 5511987654321 → (11) 98765-4321 */
export function formatPhone(digits: string) {
  const local = digits.startsWith('55') && digits.length >= 12 ? digits.slice(2) : digits
  const match = /^(\d{2})(\d{4,5})(\d{4})$/.exec(local)
  return match ? `(${match[1]}) ${match[2]}-${match[3]}` : digits
}
