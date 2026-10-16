/**
 * Current company (tenant). The id travels as `X-Tenant-ID`; the server only
 * accepts it for the user's active memberships, so storing it locally is safe.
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
  /** Hide what the user can't do; the API enforces it regardless. */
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
    // Private mode / blocked storage: the choice just won't survive a reload.
  }
}

export function TenantProvider({ children }: { children: ReactNode }) {
  const { state } = useAuth()
  const queryClient = useQueryClient()
  const memberships = useMemo(() => state.me?.memberships ?? [], [state.me])
  const [selectedId, setSelectedId] = useState<string | null>(readStored)

  // A stored id is only honored if it is still one of the user's memberships;
  // with a single membership there is nothing to choose.
  const membership =
    memberships.find((m) => m.tenant_id === selectedId) ?? (memberships.length === 1 ? memberships[0] : null)
  const tenantId = membership?.tenant_id ?? null
  // Set during render (idempotent) so child queries, which run in effects, already send the header.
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
      // Never let one company's cached data show up under another.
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

/** For screens rendered only after a tenant is loaded (inside <RequireTenant>). */
export function useCurrentTenant() {
  const { tenant, membership, terms } = useTenant()
  if (!tenant || !membership) throw new Error('useCurrentTenant used before a tenant was loaded')
  return { tenant, membership, terms }
}
