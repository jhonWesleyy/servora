import { zodResolver } from '@hookform/resolvers/zod'
import { Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate, useSearchParams } from 'react-router'

import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { ErrorMessage, Spinner } from '@/components/ui/feedback'
import { Input, Select } from '@/components/ui/input'
import { useToast } from '@/components/ui/toast'
import { ApiError } from '@/lib/api'
import { formatDateShort } from '@/lib/datetime'
import { formatPhone } from '@/lib/phone'
import { useCurrentTenant, useTenant } from '@/lib/tenant'
import type { Customer, CustomerStatus } from '@/lib/types'
import { useDebouncedValue } from '@/lib/useDebouncedValue'
import { cn } from '@/lib/utils'

import { useCustomers, useSaveCustomer } from './api'
import { STATUS_LABELS, STATUS_PILLS, customerSchema, type CustomerForm } from './labels'

const FILTERS: { value: CustomerStatus | ''; label: string }[] = [
  { value: '', label: 'Todos' },
  { value: 'active', label: STATUS_LABELS.active },
  { value: 'lead', label: 'Leads' },
  { value: 'inactive', label: 'Inativos' },
]

export function CustomersPage() {
  const { terms } = useCurrentTenant()
  const { can } = useTenant()
  // Search and filter live in the URL, so "back" from a customer returns to the same list.
  const [params, setParams] = useSearchParams()
  const search = params.get('busca') ?? ''
  const statusParam = params.get('status') ?? ''
  const status = FILTERS.some((f) => f.value === statusParam) ? (statusParam as CustomerStatus | '') : ''
  const [creating, setCreating] = useState(false)

  const update = (key: string, value: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (value) next.set(key, value)
        else next.delete(key)
        return next
      },
      { replace: true },
    )

  const debouncedSearch = useDebouncedValue(search)
  const customers = useCustomers(debouncedSearch, status)
  const rows = customers.data?.pages.flatMap((page) => page.results) ?? []
  const total = customers.data?.pages[0]?.count ?? 0
  const searching = debouncedSearch.trim().length > 0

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
        <div className="relative sm:max-w-sm sm:flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-graphite" aria-hidden />
          <Input
            type="search"
            aria-label={`Buscar ${terms.customers.toLowerCase()}`}
            placeholder="Nome, telefone ou e-mail"
            value={search}
            onChange={(event) => update('busca', event.target.value)}
            className="pl-9"
          />
        </div>
        <fieldset className="flex gap-1">
          <legend className="sr-only">Filtrar por situação</legend>
          {FILTERS.map((filter) => (
            <button
              key={filter.value}
              type="button"
              aria-pressed={status === filter.value}
              onClick={() => update('status', filter.value)}
              className={cn(
                'rounded-full border px-3 py-1 text-sm font-medium',
                status === filter.value
                  ? 'border-transparent bg-ink text-paper'
                  : 'border-rule-strong text-graphite hover:text-ink',
              )}
            >
              {filter.label}
            </button>
          ))}
        </fieldset>
      </div>

      <div className="mt-5 max-w-5xl">
        {customers.isPending ? (
          <Spinner />
        ) : customers.isError ? (
          <ErrorMessage>Não foi possível carregar a lista. Recarregue a página.</ErrorMessage>
        ) : rows.length === 0 ? (
          <p className="rounded-lg border border-dashed border-rule-strong bg-surface px-4 py-8 text-center text-sm text-graphite">
            {searching
              ? `Nenhum resultado para "${debouncedSearch.trim()}". Confira a grafia ou busque pelo telefone.`
              : status
                ? 'Ninguém nesta situação.'
                : `Nenhum ${terms.customer.toLowerCase()} cadastrado. Quem for agendado pela agenda aparece aqui.`}
          </p>
        ) : (
          <>
            <p className="mb-2 text-[13px] text-graphite" aria-live="polite">
              {total === 1 ? '1 cadastro' : `${total} cadastros`}
            </p>
            <CustomerTable rows={rows} />
            {customers.hasNextPage && (
              <Button
                variant="secondary"
                className="mt-3"
                disabled={customers.isFetchingNextPage}
                onClick={() => void customers.fetchNextPage()}
              >
                {customers.isFetchingNextPage ? 'Carregando…' : `Mostrar mais (${total - rows.length} restantes)`}
              </Button>
            )}
          </>
        )}
      </div>

      {creating && <NewCustomerDialog initialName={search} onClose={() => setCreating(false)} />}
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
            // The name is the real link (keyboard, middle click); the row click is a mouse shortcut.
            <tr key={customer.id} className="cursor-pointer hover:bg-paper" onClick={() => navigate(customer.id)}>
              <td className="px-4 py-2.5">
                <Link to={customer.id} className="font-medium hover:underline" onClick={(event) => event.stopPropagation()}>
                  {customer.full_name}
                </Link>
                {customer.status !== 'active' && (
                  <span className={cn('ml-2 rounded px-1.5 py-0.5 text-[12px] font-medium', STATUS_PILLS[customer.status])}>
                    {STATUS_LABELS[customer.status]}
                  </span>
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

/** Name and contact; the rest (consent, notes) is filled on the customer's page. */
function NewCustomerDialog({ initialName, onClose }: { initialName: string; onClose: () => void }) {
  const { terms } = useCurrentTenant()
  const navigate = useNavigate()
  const toast = useToast()
  const save = useSaveCustomer()
  const [error, setError] = useState<string | null>(null)
  // A search that looks like a name (no digits) becomes the starting name.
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
