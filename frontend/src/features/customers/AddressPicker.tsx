import { useState } from 'react'

import { Field } from '@/components/ui/field'
import { Select } from '@/components/ui/input'
import { mapsHref } from '@/lib/address'
import type { Address } from '@/lib/types'

import { useAddresses, useSaveAddress, type AddressInput } from './api'
import { AddressDialog } from './AddressDialog'

/**
 * Escolha do endereço de uma visita ou documento.
 * - `default`: não manda nada e a API usa o padrão (o endereço da OS ou o principal do cliente);
 * - `none`: sem endereço;
 * - `saved`: um endereço cadastrado;
 * - `draft`: digitado para um cliente que ainda vai ser cadastrado junto com o formulário.
 */
export type AddressChoice =
  | { kind: 'default' }
  | { kind: 'none' }
  | { kind: 'saved'; id: string }
  | { kind: 'draft'; input: AddressInput }

export const DEFAULT_ADDRESS: AddressChoice = { kind: 'default' }

const NONE = 'none'
const ADD = 'add'
const DRAFT = 'draft'

/** Prévia de um endereço ainda não gravado; o texto definitivo vem da API (`summary`). */
function draftSummary(input: AddressInput) {
  const street = `${input.street}, ${input.number || 's/n'}`
  return [street, input.complement, input.neighborhood].filter(Boolean).join(' - ') + `, ${input.city}/${input.state}`
}

const optionText = (address: Address) => (address.label ? `${address.label}: ${address.summary}` : address.summary)

interface Props {
  /** Cliente já cadastrado; `null` enquanto ele é cadastrado junto com o formulário. */
  customerId: string | null
  choice: AddressChoice
  onChange: (choice: AddressChoice) => void
  /** O endereço que a API usaria sem escolha (ex.: o da OS da visita), se não for o principal. */
  fallbackId?: string | null
  label?: string
}

export function AddressPicker({ customerId, choice, onChange, fallbackId, label = 'Endereço do atendimento' }: Props) {
  const addresses = useAddresses(customerId, { activeOnly: true })
  const save = useSaveAddress()
  const [adding, setAdding] = useState(false)
  const list = addresses.data ?? []

  const defaultId = list.find((a) => a.id === fallbackId)?.id ?? list.find((a) => a.is_primary)?.id
  const loading = !!customerId && addresses.isPending
  const value = loading
    ? ''
    : choice.kind === 'saved' ? choice.id : choice.kind === 'draft' ? DRAFT : choice.kind === 'none' ? NONE : (defaultId ?? NONE)
  const selected = list.find((a) => a.id === value)

  return (
    <>
      <Field
        label={label}
        hint={
          selected?.reference ||
          (customerId && addresses.isSuccess && list.length === 0 ? 'Nenhum endereço cadastrado para este cliente.' : undefined)
        }
      >
        <Select
          value={value}
          disabled={loading}
          onChange={(event) => {
            const next = event.target.value
            if (next === ADD) setAdding(true)
            else if (next === NONE) onChange({ kind: 'none' })
            else if (next !== DRAFT) onChange({ kind: 'saved', id: next })
          }}
        >
          {loading && <option value="">Carregando…</option>}
          {list.map((address) => (
            <option key={address.id} value={address.id}>
              {optionText(address)}
            </option>
          ))}
          {choice.kind === 'draft' && <option value={DRAFT}>Novo: {draftSummary(choice.input)}</option>}
          <option value={NONE}>Sem endereço</option>
          <option value={ADD}>Cadastrar outro endereço…</option>
        </Select>
      </Field>
      {selected && (
        <a
          href={mapsHref(selected.summary)}
          target="_blank"
          rel="noopener noreferrer"
          className="-mt-2 justify-self-start text-[13px] font-medium text-brand-fg hover:underline"
        >
          Conferir no mapa
          <span className="sr-only"> (abre em nova aba)</span>
        </a>
      )}
      {adding && (
        <AddressDialog
          title="Novo endereço"
          initial={choice.kind === 'draft' ? choice.input : undefined}
          submitLabel={customerId ? 'Cadastrar e usar' : 'Usar este endereço'}
          onSubmit={async (input) => {
            if (customerId) {
              const created = await save.mutateAsync({ customer: customerId, ...input })
              onChange({ kind: 'saved', id: created.id })
            } else {
              onChange({ kind: 'draft', input })
            }
          }}
          onClose={() => setAdding(false)}
        />
      )}
    </>
  )
}

/**
 * O valor de `address` para a API a partir da escolha: `undefined` deixa a API decidir;
 * um rascunho é cadastrado agora, no cliente recém-criado.
 */
export function useAddressPayload() {
  const save = useSaveAddress()
  return async (choice: AddressChoice, customerId: string): Promise<string | null | undefined> => {
    switch (choice.kind) {
      case 'default':
        return undefined
      case 'none':
        return null
      case 'saved':
        return choice.id
      case 'draft':
        return (await save.mutateAsync({ customer: customerId, ...choice.input })).id
    }
  }
}
