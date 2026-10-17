import { zodResolver } from '@hookform/resolvers/zod'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router'

import { Button } from '@/components/ui/button'
import { ChoiceChips } from '@/components/ui/chips'
import { Dialog } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { EmptyState, ErrorMessage, LoadMore, Spinner } from '@/components/ui/feedback'
import { Input, Select } from '@/components/ui/input'
import { Pill } from '@/components/ui/pill'
import { SearchField } from '@/components/ui/search-field'
import { useToast } from '@/components/ui/toast'
import { ApiError } from '@/lib/api'
import { formatDateShort } from '@/lib/datetime'
import { formatPhone } from '@/lib/phone'
import { useCurrentTenant, useTenant } from '@/lib/tenant'
import type { Customer, CustomerStatus } from '@/lib/types'
import { useUrlFilters } from '@/lib/useUrlFilters'

import { useCustomers, useSaveCustomer } from './api'
import { STATUS_LABELS, STATUS_PILLS, customerSchema, type CustomerForm } from './labels'

const FILTERS: { value: CustomerStatus | ''; label: string }[] = [
  { value: '', label: 'Todos' },
  { value: 'active', label: STATUS_LABELS.active },
  { value: 'lead', label: 'Leads' },
  { value: 'inactive', label: 'Inativos' },
]
const STATUSES = FILTERS.map((f) => f.value).filter(Boolean)

/** Lista de clientes com busca e filtro por situação (guardados na URL) e cadastro rápido. */
export function CustomersPage() {
  const { terms } = useCurrentTenant()
  const { can } = useTenant()
  const filters = useUrlFilters(STATUSES)
  const status = filters.status as CustomerStatus | ''
  const [creating, setCreating] = useState(false)

  const customers = useCustomers(filters.debounced, status)
  const rows = customers.data?.pages.flatMap((page) => page.results) ?? []
  const total = customers.data?.pages[0]?.count ?? 0
  const searching = filters.debounced.trim().length > 0

  return (
    <div className="px-4 py-5 md:px-8 md:py-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight md:text-[28px]">{terms.customers}</h1>
        {can('crm.manage') && (
          <Button onClick={() => setCreating(true)}>
            <Plus aria-hidden />
            Novo {terms.customer.toLowerCase()}
          </Button>
        )}
      </div>

      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
        <SearchField
          label={`Buscar ${terms.customers.toLowerCase()}`}
          placeholder="Nome, telefone ou e-mail"
          value={filters.search}
          onChange={(value) => filters.update('busca', value)}
          className="sm:max-w-sm sm:flex-1"
        />
        <ChoiceChips
          legend="Filtrar por situação"
          options={FILTERS}
          value={status}
          onChange={(value) => filters.update('status', value)}
        />
      </div>

      <div className="mt-5 max-w-5xl">
        {customers.isPending ? (
          <Spinner />
        ) : customers.isError ? (
          <ErrorMessage>Não foi possível carregar a lista. Recarregue a página.</ErrorMessage>
        ) : rows.length === 0 ? (
          <EmptyState>
            {searching
              ? `Nenhum resultado para "${filters.debounced.trim()}". Confira a grafia ou busque pelo telefone.`
              : status
                ? 'Ninguém nesta situação.'
                : `Nenhum ${terms.customer.toLowerCase()} cadastrado. Quem for agendado pela agenda aparece aqui.`}
          </EmptyState>
        ) : (
          <>
            <p className="mb-2 text-[13px] text-graphite" aria-live="polite">
              {total === 1 ? '1 cadastro' : `${total} cadastros`}
            </p>
            <CustomerTable rows={rows} />
            <LoadMore query={customers} shown={rows.length} />
          </>
        )}
      </div>

      {creating && <NewCustomerDialog initialName={filters.search} onClose={() => setCreating(false)} />}
    </div>
  )
}

function CustomerTable({ rows }: { rows: Customer[] }) {
  const { tenant, terms } = useCurrentTenant()
  const navigate = useNavigate()
  const timeZone = tenant.timezone

  return (
    <div className="overflow-hidden rounded-lg border border-rule bg-surface">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-rule text-[13px] text-graphite">
          <tr>
            <th scope="col" className="px-4 py-2 font-medium">
              Nome
            </th>
            <th scope="col" className="hidden px-4 py-2 font-medium sm:table-cell">
              Telefone
            </th>
            <th scope="col" className="hidden px-4 py-2 font-medium md:table-cell">
              Última visita
            </th>
            <th scope="col" className="hidden px-4 py-2 font-medium md:table-cell">
              Próximo {terms.appointment.toLowerCase()}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-rule">
          {rows.map((customer) => (
            // O nome é o link de verdade (teclado, botão do meio); clicar na linha é um atalho de mouse.
            <tr key={customer.id} className="cursor-pointer hover:bg-paper" onClick={() => navigate(customer.id)}>
              <td className="px-4 py-2.5">
                <Link to={customer.id} className="font-medium hover:underline" onClick={(event) => event.stopPropagation()}>
                  {customer.full_name}
                </Link>
                {customer.status !== 'active' && (
                  <Pill className={`ml-2 ${STATUS_PILLS[customer.status]}`}>
                    {STATUS_LABELS[customer.status]}
                  </Pill>
                )}
                {customer.phone && (
                  <span className="block text-[13px] text-graphite tabular-nums sm:hidden">{formatPhone(customer.phone)}</span>
                )}
              </td>
              <td className="hidden px-4 py-2.5 text-graphite tabular-nums sm:table-cell">
                {customer.phone ? formatPhone(customer.phone) : '—'}
              </td>
              <td className="hidden px-4 py-2.5 text-graphite md:table-cell">
                {customer.last_visit_at ? formatDateShort(customer.last_visit_at, timeZone) : '—'}
              </td>
              <td className="hidden px-4 py-2.5 md:table-cell">
                {customer.next_appointment_at ? formatDateShort(customer.next_appointment_at, timeZone) : <span className="text-graphite">—</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Nome e contato; o resto (consentimento, observações) é preenchido na ficha do cliente. */
function NewCustomerDialog({ initialName, onClose }: { initialName: string; onClose: () => void }) {
  const { terms } = useCurrentTenant()
  const navigate = useNavigate()
  const toast = useToast()
  const save = useSaveCustomer()
  const [error, setError] = useState<string | null>(null)
  // Uma busca com cara de nome (sem dígitos) vira o nome inicial; com dígitos, o telefone.
  const startName = /\d/.test(initialName) ? '' : initialName.trim()
  const startPhone = /\d/.test(initialName) ? initialName.trim() : ''
  const {
    register,
    handleSubmit,
    setError: setFieldError,
    formState: { errors },
  } = useForm<CustomerForm>({
    resolver: zodResolver(customerSchema),
    defaultValues: {
      full_name: startName,
      phone: startPhone,
      email: '',
      birth_date: '',
      status: 'active',
      source: 'manual',
      notes: '',
    },
  })

  const onSubmit = handleSubmit(async ({ birth_date, ...values }) => {
    setError(null)
    try {
      const customer = await save.mutateAsync({ ...values, birth_date: birth_date || null })
      toast({ message: `${customer.full_name} cadastrado.` })
      navigate(customer.id)
    } catch (exception) {
      if (exception instanceof ApiError) {
        for (const [field, text] of Object.entries(exception.fieldErrors)) {
          if (field in customerSchema.shape) setFieldError(field as keyof CustomerForm, { message: text })
        }
        setError(exception.message)
      } else {
        setError('Sem conexão com o servidor. Tente de novo.')
      }
    }
  })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title={`Novo ${terms.customer.toLowerCase()}`}>
      <form onSubmit={onSubmit} noValidate className="grid gap-4">
        <Field label="Nome" error={errors.full_name?.message}>
          <Input autoFocus autoComplete="off" {...register('full_name')} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Telefone" hint="Com DDD." error={errors.phone?.message}>
            <Input type="tel" inputMode="tel" autoComplete="off" placeholder="(11) 98765-4321" {...register('phone')} />
          </Field>
          <Field label="Situação" error={errors.status?.message}>
            <Select {...register('status')}>
              <option value="active">Cliente</option>
              <option value="lead">Lead (ainda não atendido)</option>
            </Select>
          </Field>
        </div>
        <Field label="E-mail" hint="Opcional." error={errors.email?.message}>
          <Input type="email" autoComplete="off" {...register('email')} />
        </Field>

        <ErrorMessage>{error}</ErrorMessage>

        <div className="flex justify-end gap-2 border-t border-rule pt-4">
          <Button variant="secondary" onClick={onClose}>
            Voltar
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Cadastrando…' : 'Cadastrar'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
