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
import { dayOf, formatDayLong, formatTime, minutesOfDay, shiftDay } from '@/lib/datetime'
import { useCurrentTenant, useTenant } from '@/lib/tenant'
import type { Appointment, Customer, Professional, Service, Slot } from '@/lib/types'
import { formatPhone } from '@/lib/phone'
import { capitalize, formatMoney } from '@/lib/utils'

import { useAvailability, useCreateAppointment, useNextSlot } from './api'
import { useSaveCustomer } from '@/features/customers/api'
import { AddressPicker, DEFAULT_ADDRESS, useAddressPayload, type AddressChoice } from '@/features/customers/AddressPicker'
import { CustomerSearch } from '@/features/customers/CustomerSearch'
import { useOpenWorkOrders } from '@/features/documents/api'
import { WORK_ORDER_STATUS } from '@/features/documents/labels'

import { SlotPicker } from './SlotPicker'

export interface NewAppointmentDefaults {
  day: string
  professionalId?: string
  minutes?: number
  serviceId?: string
  /** Aberto pela ficha do cliente: o cliente já vem escolhido. */
  customer?: Customer
  /** Aberto pela OS ("Agendar visita"): a visita já vem ligada a ela. */
  workOrderId?: string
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

/**
 * Nova visita: serviço, técnico, dia, horário livre (vindo da API) e
 * cliente (busca ou cadastro rápido). Se o dia estiver cheio, sugere o próximo livre.
 */
export function NewAppointmentDialog({ open, onOpenChange, defaults, services, professionals, onCreated }: Props) {
  const { tenant } = useCurrentTenant()
  const timeZone = tenant.timezone

  // A página remonta esta janela a cada abertura (`key`), então o estado parte de `defaults`.
  const [serviceId, setServiceId] = useState(() => {
    if (defaults.serviceId) return defaults.serviceId
    const professional = professionals.find((p) => p.id === defaults.professionalId)
    return professional?.services.length === 1 ? professional.services[0] : ''
  })
  const [chosenProfessionalId, setProfessionalId] = useState(defaults.professionalId ?? '')
  const [day, setDay] = useState(defaults.day)
  const [chosenSlot, setSlot] = useState<Slot | null>(null)
  // O horário clicado na grade fica pré-selecionado até o usuário escolher outro.
  const [usePrefilledTime, setUsePrefilledTime] = useState(defaults.minutes !== undefined)
  const [customer, setCustomerState] = useState<Customer | null>(defaults.customer ?? null)
  const [creatingCustomer, setCreatingCustomer] = useState(false)
  const [address, setAddress] = useState<AddressChoice>(DEFAULT_ADDRESS)
  const [workOrderId, setWorkOrderIdState] = useState(defaults.workOrderId ?? '')
  // Endereço e OS pertencem ao cliente: trocar o cliente (ou a OS) volta o endereço ao padrão.
  const setCustomer = (next: Customer | null) => {
    setCustomerState(next)
    setWorkOrderIdState('')
    setAddress(DEFAULT_ADDRESS)
  }
  const setWorkOrderId = (next: string) => {
    setWorkOrderIdState(next)
    setAddress(DEFAULT_ADDRESS)
  }
  const { can } = useTenant()
  const workOrders = useOpenWorkOrders(customer?.id ?? null, can('work_orders.view'))
  const workOrder = workOrders.data?.find((order) => order.id === workOrderId)
  const addressPayload = useAddressPayload()
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [showErrors, setShowErrors] = useState(false)

  const availableProfessionals = useMemo(
    () => (serviceId ? professionals.filter((p) => p.services.includes(serviceId)) : professionals),
    [professionals, serviceId],
  )
  // Um profissional que não faz o serviço escolhido volta para "qualquer um".
  const professionalId = availableProfessionals.some((p) => p.id === chosenProfessionalId) ? chosenProfessionalId : ''

  const availability = useAvailability(serviceId, day, professionalId)
  const slots = useMemo(() => availability.data ?? [], [availability.data])
  // Só consultado quando o dia escolhido está cheio: o primeiro horário livre depois dele.
  const nextSlot = useNextSlot(serviceId, shiftDay(day, 1), professionalId, availability.isSuccess && slots.length === 0)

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
  const createCustomer = useSaveCustomer()
  const createAppointment = useCreateAppointment()
  const submitting = createCustomer.isPending || createAppointment.isPending
  const service = services.find((s) => s.id === serviceId)

  // Resumo do que já foi escolhido, para o rodapé nunca ficar vazio.
  const summaryProfessional = professionals.find((p) => p.id === (slot?.professional ?? professionalId))?.name
  const summary = service
    ? [
        service.name + (summaryProfessional ? ` com ${summaryProfessional}` : ''),
        slot && `${formatTime(slot.starts_at, timeZone)}–${formatTime(slot.ends_at, timeZone)}`,
        formatMoney(service.price),
      ]
        .filter(Boolean)
        .join(', ')
    : 'Escolha o serviço, o horário e o cliente.'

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
        // Sem `setCustomer`: o endereço digitado continua escolhido e é cadastrado logo abaixo.
        setCustomerState(chosen)
        setCreatingCustomer(false)
      }
      const addressId = await addressPayload(address, chosen!.id)
      if (address.kind === 'draft') setAddress(addressId ? { kind: 'saved', id: addressId } : DEFAULT_ADDRESS)
      const appointment = await createAppointment.mutateAsync({
        customer: chosen!.id,
        professional: slot.professional,
        service: serviceId,
        starts_at: slot.starts_at,
        notes,
        address: addressId,
        work_order: workOrderId || undefined,
      })
      onCreated(appointment)
      onOpenChange(false)
    } catch (exception) {
      if (exception instanceof ApiError) {
        const fields = exception.fieldErrors
        if (fields.phone) customerForm.setError('phone', { message: fields.phone })
        if (fields.starts_at) pickSlot(null)
        setError(fields.starts_at ?? fields.phone ?? fields.address ?? fields.work_order ?? exception.message)
      } else {
        setError('Sem conexão com o servidor. Tente de novo.')
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Nova visita" className="sm:max-w-2xl">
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
          <Field label="Técnico">
            <Select
              value={professionalId}
              onChange={(event) => {
                setProfessionalId(event.target.value)
                pickSlot(null)
              }}
            >
              <option value="">Qualquer técnico disponível</option>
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
            <NoSlotsThisDay
              next={nextSlot}
              timeZone={timeZone}
              professionals={professionals}
              onPick={(next) => {
                setDay(dayOf(next.starts_at, timeZone))
                pickSlot(next)
              }}
            />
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
          <legend className="mb-1.5 text-sm font-medium">Cliente</legend>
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
                Buscar um cliente cadastrado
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
              label="Cliente"
            />
          )}
        </fieldset>

        {(customer || creatingCustomer) && (
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
            <div className="grid content-start gap-4">
              <AddressPicker
                customerId={customer?.id ?? null}
                choice={address}
                onChange={setAddress}
                fallbackId={workOrder?.address}
              />
            </div>
            {customer && !!workOrders.data?.length && (
              <Field label="Ordem de serviço" hint="Opcional. A visita que executa a OS.">
                <Select value={workOrderId} onChange={(event) => setWorkOrderId(event.target.value)}>
                  <option value="">Sem OS</option>
                  {workOrders.data.map((order) => (
                    <option key={order.id} value={order.id}>
                      OS #{order.number} ({WORK_ORDER_STATUS[order.status].label.toLowerCase()})
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>
        )}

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

function NoSlotsThisDay({
  next,
  timeZone,
  professionals,
  onPick,
}: {
  next: ReturnType<typeof useNextSlot>
  timeZone: string
  professionals: Professional[]
  onPick: (slot: Slot) => void
}) {
  const slot = next.data?.slot
  return (
    <div className="grid gap-2 text-sm">
      <p className="text-graphite">Nenhum horário livre neste dia.</p>
      {next.isPending ? (
        <Spinner label="Procurando o próximo horário livre" />
      ) : next.isError ? null : slot ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-rule bg-paper px-3 py-2">
          <span>
            Próximo livre:{' '}
            <span className="font-medium">
              {capitalize(formatDayLong(dayOf(slot.starts_at, timeZone)))}, {formatTime(slot.starts_at, timeZone)}
            </span>
            {' '}com {professionals.find((p) => p.id === slot.professional)?.name}
          </span>
          <Button size="sm" variant="secondary" onClick={() => onPick(slot)}>
            Usar este horário
          </Button>
        </div>
      ) : (
        <p className="text-graphite">
          Nada livre nos próximos {next.data?.searched_days} dias. Confira o expediente em Configurações.
        </p>
      )}
    </div>
  )
}
