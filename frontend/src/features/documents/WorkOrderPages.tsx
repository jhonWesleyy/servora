import { CalendarPlus } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'

import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { ErrorMessage, Spinner } from '@/components/ui/feedback'
import { Input, Select } from '@/components/ui/input'
import { Pill } from '@/components/ui/pill'
import { useToast } from '@/components/ui/toast'
import { useProfessionals, useServices, useWorkOrderVisits } from '@/features/agenda/api'
import { NewAppointmentDialog } from '@/features/agenda/NewAppointmentDialog'
import { PILL_STYLES, STATUS_LABELS as VISIT_STATUS } from '@/features/agenda/status'
import { useCustomer } from '@/features/customers/api'
import { ApiError, describeError } from '@/lib/api'
import { dayOf, formatDateShort, formatDayLong, formatDayShort, formatTime, todayIn } from '@/lib/datetime'
import { useCurrentTenant, useTenant } from '@/lib/tenant'
import { useUrlFilters } from '@/lib/useUrlFilters'
import type { WorkOrder } from '@/lib/types'

import { useSaveWorkOrder, useWorkOrder, useWorkOrderAction, useWorkOrders, type WorkOrderAction } from './api'
import { DocumentEditor, type ChosenCustomer } from './DocumentEditor'
import { DocumentList } from './DocumentList'
import { AddressLine, BackLink, ConfirmDialog, DocumentSummary, StatusPill, sentence } from './DocumentParts'
import { WORK_ORDER_STATUS } from './labels'


/** Lista de ordens de serviço. */
export function WorkOrdersPage() {
  const { can } = useTenant()
  const filters = useUrlFilters(Object.keys(WORK_ORDER_STATUS))
  const query = useWorkOrders(filters.debounced, filters.status as WorkOrder['status'] | '')
  return (
    <DocumentList<WorkOrder>
      title="Ordens de serviço"
      newLabel={can('work_orders.manage') ? 'Nova OS' : undefined}
      newPath="nova"
      statuses={WORK_ORDER_STATUS}
      statusOf={(order) => order.status}
      filters={filters}
      query={query}
      emptyMessage="Nenhuma ordem de serviço ainda. Abra uma direto ou a partir de um orçamento aprovado."
      columns={[
        { header: 'Técnico', from: 'sm', render: (order) => order.assigned_to_name ?? '—' },
        {
          header: 'Previsão',
          from: 'md',
          render: (order) => (order.scheduled_for ? formatDayShort(order.scheduled_for) : '—'),
        },
      ]}
    />
  )
}

function PlanningFields({
  assignedTo,
  scheduledFor,
  onChange,
}: {
  assignedTo: string
  scheduledFor: string
  onChange: (patch: { assignedTo?: string; scheduledFor?: string }) => void
}) {
  const professionals = useProfessionals()
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Responsável">
        <Select value={assignedTo} onChange={(event) => onChange({ assignedTo: event.target.value })}>
          <option value="">Sem responsável</option>
          {professionals.data?.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Previsão" hint="Dia combinado com o cliente. Opcional.">
        <Input type="date" value={scheduledFor} onChange={(event) => onChange({ scheduledFor: event.target.value })} />
      </Field>
    </div>
  )
}

/** Nova OS aberta direto (sem orçamento). */
export function NewWorkOrderPage() {
  const navigate = useNavigate()
  const toast = useToast()
  const save = useSaveWorkOrder()
  const [params] = useSearchParams()
  const customerId = params.get('cliente') ?? ''
  const customer = useCustomer(customerId)
  const [plan, setPlan] = useState({ assignedTo: '', scheduledFor: '' })

  if (customerId && customer.isPending) return <Spinner className="m-8 flex" />
  const chosen: ChosenCustomer | null = customer.data
    ? { id: customer.data.id, name: customer.data.full_name, phone: customer.data.phone }
    : null

  return (
    <div className="max-w-5xl px-4 py-5 md:px-8 md:py-7">
      <BackLink to="/ordens">Ordens de serviço</BackLink>
      <h1 className="mt-3 mb-6 text-2xl font-semibold tracking-tight md:text-[28px]">Nova ordem de serviço</h1>
      <DocumentEditor
        initial={{ customer: chosen, notes: '', discount: '0.00', items: [] }}
        newCustomerStatus="active"
        extraFields={
          <PlanningFields
            assignedTo={plan.assignedTo}
            scheduledFor={plan.scheduledFor}
            onChange={(patch) => setPlan((current) => ({ ...current, ...patch }))}
          />
        }
        submitLabel="Abrir OS"
        submittingLabel="Abrindo…"
        onSubmit={async (body) => {
          const order = await save.mutateAsync({
            ...body,
            assigned_to: plan.assignedTo || null,
            scheduled_for: plan.scheduledFor || null,
          })
          toast({ message: `OS #${order.number} aberta.` })
          navigate(`/ordens/${order.id}`, { replace: true })
        }}
      />
    </div>
  )
}

/** OS: edição enquanto aberta, mudanças de situação e o andamento. */
export function WorkOrderPage() {
  const { workOrderId = '' } = useParams()
  const order = useWorkOrder(workOrderId)
  return (
    <div className="max-w-6xl px-4 py-5 md:px-8 md:py-7">
      <BackLink to="/ordens">Ordens de serviço</BackLink>
      {order.isPending ? (
        <Spinner className="mt-6 flex" />
      ) : order.isError ? (
        <ErrorMessage className="mt-6">
          {order.error instanceof ApiError && order.error.status === 404
            ? 'Não encontramos esta ordem de serviço.'
            : 'Não foi possível carregar a ordem de serviço. Recarregue a página.'}
        </ErrorMessage>
      ) : (
        <WorkOrderDetail order={order.data} />
      )}
    </div>
  )
}

const DONE: Record<WorkOrderAction, string> = {
  start: 'em execução',
  hold: 'pausada',
  complete: 'concluída',
  cancel: 'cancelada',
}

function WorkOrderDetail({ order }: { order: WorkOrder }) {
  const { tenant } = useCurrentTenant()
  const { can } = useTenant()
  const toast = useToast()
  const save = useSaveWorkOrder()
  const act = useWorkOrderAction()
  const [plan, setPlan] = useState({ assignedTo: order.assigned_to ?? '', scheduledFor: order.scheduled_for ?? '' })
  const [dialog, setDialog] = useState<'hold' | 'cancel' | 'complete' | null>(null)
  const timeZone = tenant.timezone
  const manage = can('work_orders.manage')
  const closed = order.status === 'completed' || order.status === 'cancelled'

  const run = async (action: WorkOrderAction, note = '') => {
    await act.mutateAsync({ id: order.id, action, note })
    toast({ message: `OS #${order.number} ${DONE[action]}.` })
  }
  const start = () =>
    run('start').catch((exception: unknown) => toast({ tone: 'error', message: describeError(exception) }))

  return (
    <>
      <header className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight md:text-[28px]">OS #{order.number}</h1>
            <StatusPill status={WORK_ORDER_STATUS[order.status]} />
          </div>
          <p className="mt-1 text-sm">
            <Link to={`/clientes/${order.customer}`} className="font-medium text-brand-fg hover:underline">
              {order.customer_name}
            </Link>
            {order.quote && (
              <>
                <span className="text-graphite">. Do </span>
                <Link to={`/orcamentos/${order.quote}`} className="text-brand-fg hover:underline">
                  orçamento #{order.quote_number}
                </Link>
              </>
            )}
            <span className="text-graphite">
              {sentence(
                [
                  order.assigned_to_name && `Responsável: ${order.assigned_to_name}`,
                  order.scheduled_for && `Previsão: ${formatDayShort(order.scheduled_for)}`,
                ]
                  .filter(Boolean)
                  .map((part) => `. ${part}`)
                  .join(''),
              )}
            </span>
          </p>
          <AddressLine summary={order.address_summary} />
        </div>
        {manage && !closed && (
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" className="text-danger hover:text-danger" onClick={() => setDialog('cancel')}>
              Cancelar OS
            </Button>
            {order.status !== 'on_hold' && (
              <Button variant="secondary" onClick={() => setDialog('hold')}>
                Pausar
              </Button>
            )}
            {order.status !== 'in_progress' && (
              <Button variant={order.status === 'on_hold' ? 'primary' : 'secondary'} disabled={act.isPending} onClick={() => void start()}>
                {order.status === 'on_hold' ? 'Retomar' : 'Iniciar'}
              </Button>
            )}
            {order.status !== 'on_hold' && (
              <Button disabled={act.isPending} onClick={() => setDialog('complete')}>
                Concluir
              </Button>
            )}
          </div>
        )}
      </header>

      <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_17rem] lg:items-start">
        {manage && !closed ? (
          <DocumentEditor
            key={order.updated_at}
            initial={{
              customer: { id: order.customer, name: order.customer_name, phone: order.customer_phone },
              address: order.address,
              notes: order.notes,
              discount: order.discount,
              items: order.items,
            }}
            customerLocked={!!order.quote}
            newCustomerStatus="active"
            extraFields={
              <PlanningFields
                assignedTo={plan.assignedTo}
                scheduledFor={plan.scheduledFor}
                onChange={(patch) => setPlan((current) => ({ ...current, ...patch }))}
              />
            }
            submitLabel="Salvar OS"
            submittingLabel="Salvando…"
            onSubmit={async (body) => {
              await save.mutateAsync({
                id: order.id,
                ...body,
                assigned_to: plan.assignedTo || null,
                scheduled_for: plan.scheduledFor || null,
              })
              toast({ message: `OS #${order.number} salva.` })
            }}
          />
        ) : (
          <DocumentSummary
            items={order.items}
            subtotal={order.subtotal}
            discount={order.discount}
            total={order.total}
            notes={order.notes}
          />
        )}

        <div className="grid gap-8">
          <Visits order={order} />
          <section aria-labelledby="history-title">
            <h2 id="history-title" className="text-base font-semibold">
              Andamento
            </h2>
            <ol className="mt-3 grid gap-3 border-l border-rule pl-4">
              {order.history.map((entry, index) => (
                <li key={index} className="relative text-sm">
                  <span aria-hidden className="absolute top-1.5 -left-[1.3rem] size-2 rounded-full bg-rule-strong" />
                  <span className="font-medium">{WORK_ORDER_STATUS[entry.to_status]?.label ?? entry.to_status}</span>
                  <span className="block text-[13px] text-graphite">
                    {formatDateShort(entry.created_at, timeZone)}, {formatTime(entry.created_at, timeZone)}
                    {entry.actor && `, por ${entry.actor}`}
                  </span>
                  {entry.note && <span className="mt-0.5 block text-[13px]">{entry.note}</span>}
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>

      {dialog && (
        <ConfirmDialog
          title={
            dialog === 'cancel' ? `Cancelar a OS #${order.number}?` : dialog === 'hold' ? 'Pausar a OS' : `Concluir a OS #${order.number}?`
          }
          description={
            dialog === 'cancel'
              ? 'Depois de cancelada ela não pode ser reaberta nem editada.'
              : dialog === 'complete'
                ? 'Depois de concluída ela não pode mais ser editada.'
                : 'Use quando faltar peça, aprovação ou retorno do cliente.'
          }
          textLabel={dialog === 'complete' ? 'Observação' : 'Motivo'}
          confirmLabel={dialog === 'cancel' ? 'Cancelar OS' : dialog === 'hold' ? 'Pausar' : 'Concluir'}
          danger={dialog === 'cancel'}
          onConfirm={(note) => run(dialog, note)}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  )
}

/** Visitas que executam a OS, com o atalho para agendar mais uma (diagnóstico, execução, retorno). */
function Visits({ order }: { order: WorkOrder }) {
  const { tenant } = useCurrentTenant()
  const { can } = useTenant()
  const toast = useToast()
  const visits = useWorkOrderVisits(order.id)
  const services = useServices()
  const professionals = useProfessionals()
  const customer = useCustomer(order.customer)
  const [booking, setBooking] = useState(false)
  const timeZone = tenant.timezone
  const closed = order.status === 'completed' || order.status === 'cancelled'
  const canBook = can('scheduling.manage') && !closed

  return (
    <section aria-labelledby="visits-title">
      <div className="flex items-center justify-between gap-3">
        <h2 id="visits-title" className="text-base font-semibold">
          Visitas
        </h2>
        {canBook && (
          <Button
            variant="secondary"
            size="sm"
            disabled={!services.data || !professionals.data || !customer.data}
            onClick={() => setBooking(true)}
          >
            <CalendarPlus aria-hidden />
            Agendar visita
          </Button>
        )}
      </div>
      {visits.isPending ? (
        <Spinner className="mt-3 flex" />
      ) : visits.isError ? (
        <ErrorMessage className="mt-3">Não foi possível carregar as visitas. Recarregue a página.</ErrorMessage>
      ) : visits.data.length === 0 ? (
        <p className="mt-2 text-sm text-graphite">Nenhuma visita ligada a esta OS.</p>
      ) : (
        <ul className="mt-3 divide-y divide-rule rounded-lg border border-rule bg-surface">
          {visits.data.map((visit) => (
            <li key={visit.id}>
              <Link
                to={`/agenda?dia=${dayOf(visit.starts_at, timeZone)}`}
                className="flex items-center justify-between gap-3 px-3 py-2 text-sm hover:bg-paper"
              >
                <span className="min-w-0">
                  <span className="block font-medium tabular-nums">
                    {formatDateShort(visit.starts_at, timeZone)}, {formatTime(visit.starts_at, timeZone)}
                  </span>
                  <span className="block truncate text-[13px] text-graphite">{visit.professional_name}</span>
                </span>
                <Pill className={PILL_STYLES[visit.status]}>{VISIT_STATUS[visit.status]}</Pill>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {booking && services.data && professionals.data && customer.data && (
        <NewAppointmentDialog
          open
          onOpenChange={(open) => !open && setBooking(false)}
          defaults={{
            day: order.scheduled_for ?? todayIn(timeZone),
            professionalId: order.assigned_to ?? undefined,
            customer: customer.data,
            workOrderId: order.id,
          }}
          services={services.data}
          professionals={professionals.data}
          onCreated={(appointment) =>
            toast({
              message: `Visita da OS #${order.number} marcada para ${formatTime(appointment.starts_at, timeZone)}, ${formatDayLong(dayOf(appointment.starts_at, timeZone))}.`,
            })
          }
        />
      )}
    </section>
  )
}
