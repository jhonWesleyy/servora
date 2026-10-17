import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useCustomerSearch } from '@/features/agenda/api'
import { formatPhone } from '@/lib/phone'
import type { Customer } from '@/lib/types'

/** Find a customer by name or phone, or start a new one (`onCreateNew` gets the typed name). */
export function CustomerSearch({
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
