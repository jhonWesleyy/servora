import { MapPin, Plus } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { EmptyState, ErrorMessage, Spinner } from '@/components/ui/feedback'
import { Pill } from '@/components/ui/pill'
import { useToast } from '@/components/ui/toast'
import { formatPostalCode, mapsHref } from '@/lib/address'
import { describeError } from '@/lib/api'
import { useTenant } from '@/lib/tenant'
import type { Address, Customer } from '@/lib/types'
import { cn } from '@/lib/utils'

import { useAddresses, useSaveAddress } from './api'
import { AddressDialog } from './AddressDialog'

/** Endereços de atendimento na ficha do cliente. Endereços não são apagados, só desativados. */
export function AddressSection({ customer }: { customer: Customer }) {
  const { can } = useTenant()
  const manage = can('crm.manage')
  const addresses = useAddresses(customer.id)
  const save = useSaveAddress()
  const toast = useToast()
  // `null`: novo endereço; um endereço: edição dele.
  const [editing, setEditing] = useState<Address | null | undefined>(undefined)

  const change = async (address: Address, patch: { is_primary?: boolean; is_active?: boolean }, message: string) => {
    try {
      await save.mutateAsync({ id: address.id, ...patch })
      toast({ message })
    } catch (exception) {
      toast({ tone: 'error', message: describeError(exception) })
    }
  }
  const name = (address: Address) => address.label || 'Endereço'

  return (
    <section aria-labelledby="addresses-title">
      <div className="flex items-center justify-between gap-3">
        <h2 id="addresses-title" className="text-lg font-semibold">
          Endereços
        </h2>
        {manage && (
          <Button variant="secondary" size="sm" onClick={() => setEditing(null)}>
            <Plus aria-hidden />
            Adicionar
          </Button>
        )}
      </div>
      <div className="mt-3">
        {addresses.isPending ? (
          <Spinner />
        ) : addresses.isError ? (
          <ErrorMessage>Não foi possível carregar os endereços. Recarregue a página.</ErrorMessage>
        ) : addresses.data.length === 0 ? (
          <EmptyState>Nenhum endereço ainda. Cadastre onde o técnico vai atender.</EmptyState>
        ) : (
          <ul className="divide-y divide-rule rounded-lg border border-rule bg-surface">
            {addresses.data.map((address) => (
              <li key={address.id} className={cn('grid gap-1.5 px-4 py-3 text-sm', !address.is_active && 'text-graphite')}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{name(address)}</span>
                  {address.is_primary && <Pill className="bg-brand-soft text-brand-fg">Principal</Pill>}
                  {!address.is_active && <Pill className="bg-ink/5 text-graphite">Desativado</Pill>}
                </div>
                <p>
                  {address.summary}
                  {address.postal_code && (
                    <span className="text-graphite">. CEP {formatPostalCode(address.postal_code)}</span>
                  )}
                </p>
                {address.reference && <p className="text-[13px] text-graphite">{address.reference}</p>}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5">
                  <a
                    href={mapsHref(address.summary)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-[13px] font-medium text-brand-fg hover:underline"
                  >
                    <MapPin className="size-3.5" aria-hidden />
                    Abrir no mapa
                    <span className="sr-only">(abre em nova aba)</span>
                  </a>
                  {manage && address.is_active && (
                    <Button variant="link" className="text-[13px]" onClick={() => setEditing(address)}>
                      Editar
                    </Button>
                  )}
                  {manage && address.is_active && !address.is_primary && (
                    <Button
                      variant="link"
                      className="text-[13px]"
                      disabled={save.isPending}
                      onClick={() => void change(address, { is_primary: true }, `${name(address)} agora é o endereço principal.`)}
                    >
                      Tornar principal
                    </Button>
                  )}
                  {manage && (
                    <Button
                      variant="link"
                      className="text-[13px] text-graphite"
                      disabled={save.isPending}
                      onClick={() =>
                        void change(
                          address,
                          { is_active: !address.is_active },
                          address.is_active
                            ? `${name(address)} desativado. Visitas e documentos antigos continuam com ele.`
                            : `${name(address)} reativado.`,
                        )
                      }
                    >
                      {address.is_active ? 'Desativar' : 'Reativar'}
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {editing !== undefined && (
        <AddressDialog
          title={editing ? `Editar ${name(editing).toLowerCase()}` : 'Novo endereço'}
          description={editing ? 'A mudança aparece também nas visitas e documentos com este endereço.' : customer.full_name}
          initial={editing ?? undefined}
          submitLabel={editing ? 'Salvar endereço' : 'Cadastrar endereço'}
          onSubmit={async (values) => {
            await save.mutateAsync(editing ? { id: editing.id, ...values } : { customer: customer.id, ...values })
            toast({ message: editing ? 'Endereço salvo.' : `Endereço de ${customer.full_name} cadastrado.` })
          }}
          onClose={() => setEditing(undefined)}
        />
      )}
    </section>
  )
}
