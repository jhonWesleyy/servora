/**
 * Empresa atual (tenant). O id vai no cabeçalho `X-Tenant-ID`; o servidor só o
 * aceita para vínculos ativos do usuário, então guardá-lo no navegador é seguro.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

import { api, setTenantId } from './api'
import { useAuth } from './auth'
import { applyBrand, resetBrand } from './brand'
import { termsFor, type Terms } from './terms'
import type { Membership, Tenant } from './types'

const STORAGE_KEY = 'atendepro.tenant'

interface TenantContextValue {
  memberships: Membership[]
  membership: Membership | null
  tenant: Tenant | null
  terms: Terms
  select: (tenantId: string) => void
  clear: () => void
  /** Para esconder o que o papel não permite; a API confere de qualquer jeito. */
  can: (permission: string) => boolean
}

const TenantContext = createContext<TenantContextValue | null>(null)

function readStored() {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

function writeStored(value: string | null) {
  try {
    if (value) localStorage.setItem(STORAGE_KEY, value)
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Modo privado ou armazenamento bloqueado: a escolha só não sobrevive a um recarregamento.
  }
}

/** Empresa escolhida, seus dados (nome, fuso, cor), vocabulário do segmento e permissões do papel. */
export function TenantProvider({ children }: { children: ReactNode }) {
  const { state } = useAuth()
  const queryClient = useQueryClient()
  const memberships = useMemo(() => state.me?.memberships ?? [], [state.me])
  const [selectedId, setSelectedId] = useState<string | null>(readStored)

  // O id guardado só vale se ainda for um dos vínculos do usuário;
  // com um vínculo só, não há o que escolher.
  const membership =
    memberships.find((m) => m.tenant_id === selectedId) ?? (memberships.length === 1 ? memberships[0] : null)
  const tenantId = membership?.tenant_id ?? null
  // Definido durante a renderização (idempotente) para que as consultas filhas, que rodam em efeitos, já enviem o cabeçalho.
  setTenantId(tenantId)

  const { data: tenant } = useQuery({
    queryKey: ['tenant', tenantId],
    queryFn: () => api<Tenant>('/tenant/'),
    enabled: !!tenantId,
    staleTime: 5 * 60_000,
  })

  useEffect(() => {
    if (tenant) applyBrand(tenant.settings?.accent_color)
    else resetBrand()
  }, [tenant])

  const select = useCallback(
    (id: string) => {
      // Nunca deixar dados em cache de uma empresa aparecerem em outra.
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== 'tenant' })
      writeStored(id)
      setSelectedId(id)
    },
    [queryClient],
  )

  const clear = useCallback(() => {
    writeStored(null)
    setSelectedId(null)
  }, [])

  const value = useMemo(
    () => ({
      memberships,
      membership,
      tenant: tenant && tenant.id === tenantId ? tenant : null,
      terms: termsFor(tenant?.niche),
      select,
      clear,
      can: (permission: string) => !!membership?.permissions.includes(permission),
    }),
    [memberships, membership, tenant, tenantId, select, clear],
  )
  return <TenantContext value={value}>{children}</TenantContext>
}

export function useTenant() {
  const context = useContext(TenantContext)
  if (!context) throw new Error('useTenant must be used inside <TenantProvider>')
  return context
}

/** Para telas que só renderizam com a empresa carregada (dentro de <RequireTenant>). */
export function useCurrentTenant() {
  const { tenant, membership, terms } = useTenant()
  if (!tenant || !membership) throw new Error('useCurrentTenant used before a tenant was loaded')
  return { tenant, membership, terms }
}
