import { Plus, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { ErrorMessage } from '@/components/ui/feedback'
import { Input, Select, Textarea } from '@/components/ui/input'
import { useServices } from '@/features/agenda/api'
import { useSaveCustomer } from '@/features/customers/api'
import { AddressPicker, DEFAULT_ADDRESS, useAddressPayload, type AddressChoice } from '@/features/customers/AddressPicker'
import { CustomerSearch } from '@/features/customers/CustomerSearch'
import { ApiError } from '@/lib/api'
import { formatPhone } from '@/lib/phone'
import type { Customer, CustomerStatus, LineItem } from '@/lib/types'
import { cn, formatMoney } from '@/lib/utils'

import type { DocumentInput } from './api'

/** "49,90" ou "49.90" → 49.9; NaN quando não é número. */
export function parseDecimal(value: string) {
  const text = value.trim().replace(/\s/g, '').replace(',', '.')
  return /^\d+(\.\d{1,2})?$/.test(text) ? Number(text) : Number.NaN
}

/** O inverso, para os campos: "49.90" → "49,90". */
const toInput = (value: string) => value.replace('.', ',')

interface ItemDraft {
  key: number
  service: string
  description: string
  quantity: string
  unit_price: string
}

let nextKey = 0
const NO_ERRORS: { description?: string; quantity?: string; unit_price?: string } = {}
const draft = (item?: LineItem): ItemDraft => ({
  key: nextKey++,
  service: item?.service ?? '',
  description: item?.description ?? '',
  quantity: item ? toInput(item.quantity.replace(/\.00$/, '')) : '1',
  unit_price: item ? toInput(item.unit_price) : '',
})

export interface ChosenCustomer {
  id: string
  name: string
  phone: string
}

interface Props {
  /** `address` só existe ao editar: um documento novo deixa a API usar o endereço principal do cliente. */
  initial: { customer: ChosenCustomer | null; address?: string | null; notes: string; discount: string; items: LineItem[] }
  /** O cliente não pode ser trocado (ex.: OS gerada de um orçamento). */
  customerLocked?: boolean
  /** Situação de quem for cadastrado aqui: orçamento costuma ser para um lead. */
  newCustomerStatus: CustomerStatus
  /** Campos de cada tipo de documento (validade, responsável, data), exibidos abaixo do cliente. */
  extraFields?: ReactNode
  submitLabel: string
  submittingLabel: string
  onSubmit: (body: DocumentInput) => Promise<unknown>
  onCancel?: () => void
}

/**
 * Formulário comum a orçamentos e OS: cliente, itens, desconto e observações.
 * Os totais aqui são só prévia; quem calcula os valores de verdade é a API.
 */
export function DocumentEditor({
  initial,
  customerLocked,
  newCustomerStatus,
  extraFields,
  submitLabel,
  submittingLabel,
  onSubmit,
  onCancel,
}: Props) {
  const services = useServices()
  const createCustomer = useSaveCustomer()
  const [customer, setCustomerState] = useState<ChosenCustomer | null>(initial.customer)
  const [newCustomer, setNewCustomer] = useState<{ full_name: string; phone: string } | null>(null)
  const [address, setAddress] = useState<AddressChoice>(() =>
    initial.address === undefined ? DEFAULT_ADDRESS : initial.address ? { kind: 'saved', id: initial.address } : { kind: 'none' },
  )
  const addressPayload = useAddressPayload()
  // O endereço é do cliente: trocar o cliente volta para o endereço principal do novo.
  const setCustomer = (next: ChosenCustomer | null) => {
    setCustomerState(next)
    setAddress(DEFAULT_ADDRESS)
  }
  const [items, setItems] = useState<ItemDraft[]>(() => (initial.items.length ? initial.items.map(draft) : [draft()]))
  const [discount, setDiscount] = useState(initial.discount === '0.00' ? '' : toInput(initial.discount))
  const [notes, setNotes] = useState(initial.notes)
  const [showErrors, setShowErrors] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const update = (key: number, patch: Partial<ItemDraft>) =>
    setItems((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)))

  const rowErrors = items.map((item) => ({
    description: item.description.trim() ? undefined : 'Descreva o item.',
    quantity: parseDecimal(item.quantity) > 0 ? undefined : 'Quantidade inválida.',
    unit_price: parseDecimal(item.unit_price) >= 0 ? undefined : 'Preço inválido.',
  }))
  const subtotal = items.reduce((sum, item) => {
    const line = parseDecimal(item.quantity) * parseDecimal(item.unit_price)
    return Number.isNaN(line) ? sum : sum + line
  }, 0)
  const discountValue = discount.trim() ? parseDecimal(discount) : 0
  const customerError =
    !customer && !newCustomer
      ? 'Escolha o cliente.'
      : newCustomer && newCustomer.full_name.trim().length < 2
        ? 'Informe o nome.'
        : undefined

  const submit = async () => {
    setShowErrors(true)
    setError(null)
    const invalid =
      customerError ||
      rowErrors.some((row) => row.description || row.quantity || row.unit_price) ||
      Number.isNaN(discountValue)
    if (invalid) return
    setSubmitting(true)
    try {
      let customerId = customer?.id
      if (!customerId && newCustomer) {
        const created: Customer = await createCustomer.mutateAsync({
          full_name: newCustomer.full_name.trim(),
          phone: newCustomer.phone.trim(),
          status: newCustomerStatus,
        })
        // Sem `setCustomer`: o endereço digitado continua escolhido e é cadastrado logo abaixo.
        setCustomerState({ id: created.id, name: created.full_name, phone: created.phone })
        setNewCustomer(null)
        customerId = created.id
      }
      const addressId = await addressPayload(address, customerId!)
      if (address.kind === 'draft') setAddress(addressId ? { kind: 'saved', id: addressId } : DEFAULT_ADDRESS)
      await onSubmit({
        customer: customerId!,
        address: addressId,
        notes: notes.trim(),
        discount: discountValue.toFixed(2),
        items: items.map((item) => ({
          service: item.service || null,
          description: item.description.trim(),
          quantity: parseDecimal(item.quantity).toFixed(2),
          unit_price: parseDecimal(item.unit_price).toFixed(2),
        })),
      })
    } catch (exception) {
      if (exception instanceof ApiError) {
        const fields = exception.fieldErrors
        setError(fields.discount ?? fields.phone ?? fields.customer ?? fields.address ?? exception.message)
      } else {
        setError('Sem conexão com o servidor. Tente de novo.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form
      noValidate
      className="grid gap-6"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <div className="grid gap-4 rounded-lg border border-rule bg-surface p-4">
        <fieldset className="grid gap-2">
          <legend className="mb-1.5 text-sm font-medium">Cliente</legend>
          {customer ? (
            <div className="flex items-center justify-between gap-3 rounded-md border border-rule bg-paper px-3 py-2">
              <span>
                <span className="block text-sm font-medium">{customer.name}</span>
                {customer.phone && <span className="block text-[13px] text-graphite">{formatPhone(customer.phone)}</span>}
              </span>
              {!customerLocked && (
                <Button variant="ghost" size="sm" onClick={() => setCustomer(null)}>
                  Trocar
                </Button>
              )}
            </div>
          ) : newCustomer ? (
            <div className="grid gap-3 rounded-md border border-rule p-3 sm:grid-cols-2">
              <Field label="Nome" error={showErrors ? customerError : undefined}>
                <Input
                  autoComplete="off"
                  value={newCustomer.full_name}
                  onChange={(event) => setNewCustomer({ ...newCustomer, full_name: event.target.value })}
                />
              </Field>
              <Field label="Telefone" hint="Com DDD. Opcional.">
                <Input
                  type="tel"
                  inputMode="tel"
                  autoComplete="off"
                  value={newCustomer.phone}
                  onChange={(event) => setNewCustomer({ ...newCustomer, phone: event.target.value })}
                />
              </Field>
              <Button variant="link" className="justify-self-start sm:col-span-2" onClick={() => setNewCustomer(null)}>
                Buscar um cliente cadastrado
              </Button>
            </div>
          ) : (
            <CustomerSearch
              onSelect={(chosen) => setCustomer({ id: chosen.id, name: chosen.full_name, phone: chosen.phone })}
              onCreateNew={(name) => setNewCustomer({ full_name: name, phone: '' })}
              invalid={showErrors && !!customerError}
              label="Cliente"
            />
          )}
        </fieldset>
        {(customer || newCustomer) && (
          <AddressPicker customerId={customer?.id ?? null} choice={address} onChange={setAddress} label="Local do serviço" />
        )}
        {extraFields}
      </div>

      <fieldset className="grid gap-3">
        <legend className="mb-1.5 text-base font-semibold">Itens</legend>
        <ul className="grid gap-3">
          {items.map((item, index) => {
            const errors = showErrors ? rowErrors[index] : NO_ERRORS
            const line = parseDecimal(item.quantity) * parseDecimal(item.unit_price)
            return (
              <li
                key={item.key}
                className="grid gap-3 rounded-lg border border-rule bg-surface p-3 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_5.5rem_7.5rem_auto] sm:items-start"
              >
                <Field label="Serviço">
                  <Select
                    value={item.service}
                    onChange={(event) => {
                      const service = services.data?.find((s) => s.id === event.target.value)
                      update(item.key, {
                        service: event.target.value,
                        // Escolher um serviço preenche descrição e preço; os dois continuam editáveis.
                        ...(service && { description: service.name, unit_price: toInput(service.price) }),
                      })
                    }}
                  >
                    <option value="">Item avulso</option>
                    {services.data?.map((service) => (
                      <option key={service.id} value={service.id}>
                        {service.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Descrição" error={errors.description}>
                  <Input
                    maxLength={200}
                    value={item.description}
                    onChange={(event) => update(item.key, { description: event.target.value })}
                  />
                </Field>
                <Field label="Qtd." error={errors.quantity}>
                  <Input
                    inputMode="decimal"
                    value={item.quantity}
                    onChange={(event) => update(item.key, { quantity: event.target.value })}
                  />
                </Field>
                <Field label="Preço (R$)" error={errors.unit_price}>
                  <Input
                    inputMode="decimal"
                    placeholder="0,00"
                    value={item.unit_price}
                    onChange={(event) => update(item.key, { unit_price: event.target.value })}
                  />
                </Field>
                <div className="flex items-center justify-between gap-2 sm:grid sm:justify-items-end sm:gap-1.5">
                  <span className="text-sm font-medium sm:hidden">Total do item</span>
                  <span className="text-sm tabular-nums sm:pt-8">{Number.isNaN(line) ? '—' : formatMoney(line)}</span>
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={items.length === 1}
                    onClick={() => setItems((current) => current.filter((i) => i.key !== item.key))}
                  >
                    <Trash2 aria-hidden />
                    <span className="sr-only">Remover item {index + 1}</span>
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
        <Button variant="secondary" className="justify-self-start" onClick={() => setItems((current) => [...current, draft()])}>
          <Plus aria-hidden />
          Adicionar item
        </Button>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_16rem] sm:items-start">
        <Field label="Observações" hint="Condições, prazos, garantia. Aparece no documento.">
          <Textarea maxLength={2000} value={notes} onChange={(event) => setNotes(event.target.value)} />
        </Field>
        <dl className="grid gap-2 rounded-lg border border-rule bg-surface p-4 text-sm">
          <div className="flex justify-between">
            <dt className="text-graphite">Subtotal</dt>
            <dd className="tabular-nums">{formatMoney(subtotal)}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt>
              <label htmlFor="document-discount" className="text-graphite">
                Desconto (R$)
              </label>
            </dt>
            <dd>
              <Input
                id="document-discount"
                inputMode="decimal"
                placeholder="0,00"
                aria-invalid={showErrors && Number.isNaN(discountValue) ? true : undefined}
                value={discount}
                onChange={(event) => setDiscount(event.target.value)}
                className="h-8 w-24 text-right"
              />
            </dd>
          </div>
          <div className="flex justify-between border-t border-rule pt-2 text-base font-semibold">
            <dt>Total</dt>
            <dd className={cn('tabular-nums', discountValue > subtotal && 'text-danger')}>
              {formatMoney(Math.max(subtotal - (Number.isNaN(discountValue) ? 0 : discountValue), 0))}
            </dd>
          </div>
        </dl>
      </div>

      <ErrorMessage>{error}</ErrorMessage>

      <div className="flex justify-end gap-2 border-t border-rule pt-4">
        {onCancel && (
          <Button variant="secondary" onClick={onCancel}>
            Descartar alterações
          </Button>
        )}
        <Button type="submit" disabled={submitting}>
          {submitting ? submittingLabel : submitLabel}
        </Button>
      </div>
    </form>
  )
}
