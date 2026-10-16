import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api'
import { useTenant } from '@/lib/tenant'
import type { Page, Professional, Service, Tenant, TimeOff } from '@/lib/types'

const ALL = { page_size: 500 }

function useTenantKey() {
  return useTenant().membership?.tenant_id
}

/** After a settings change, refresh everything the agenda derives from it. */
function useInvalidate(...groups: string[]) {
  const queryClient = useQueryClient()
  const tenantId = useTenantKey()
  return () =>
    Promise.all(
      [...groups, 'availability'].map((group) => queryClient.invalidateQueries({ queryKey: [tenantId, group] })),
    )
}

// --- Services --------------------------------------------------------------

/** All services, including inactive ones (the agenda's useServices hides those). */
export function useAllServices() {
  return useQuery({
    queryKey: [useTenantKey(), 'services'],
    queryFn: async () => (await api<Page<Service>>('/scheduling/services/', { query: ALL })).results,
  })
}

export type ServiceInput = Pick<Service, 'name' | 'description' | 'duration_minutes' | 'price' | 'is_active'>

export function useSaveService() {
  const invalidate = useInvalidate('services')
  return useMutation({
    mutationFn: ({ id, ...body }: Partial<ServiceInput> & { id?: string }) =>
      id
        ? api<Service>(`/scheduling/services/${id}/`, { method: 'PATCH', body })
        : api<Service>('/scheduling/services/', { method: 'POST', body }),
    onSuccess: invalidate,
  })
}

// --- Professionals and their week ------------------------------------------

export function useAllProfessionals() {
  return useQuery({
    queryKey: [useTenantKey(), 'professionals'],
    queryFn: async () => (await api<Page<Professional>>('/scheduling/professionals/', { query: ALL })).results,
  })
}

export type ProfessionalInput = Pick<Professional, 'name' | 'services' | 'is_active'>

export function useSaveProfessional() {
  const invalidate = useInvalidate('professionals')
  return useMutation({
    mutationFn: ({ id, ...body }: Partial<ProfessionalInput> & { id?: string }) =>
      id
        ? api<Professional>(`/scheduling/professionals/${id}/`, { method: 'PATCH', body })
        : api<Professional>('/scheduling/professionals/', { method: 'POST', body }),
    onSuccess: invalidate,
  })
}

export interface WeekInterval {
  weekday: number
  start_time: string
  end_time: string
}

export function useProfessionalWeek(professionalId: string) {
  return useQuery({
    queryKey: [useTenantKey(), 'working-hours', professionalId],
    queryFn: () => api<WeekInterval[]>(`/scheduling/professionals/${professionalId}/working-hours/`),
  })
}

export function useSaveWeek(professionalId: string) {
  const invalidate = useInvalidate('working-hours')
  return useMutation({
    mutationFn: (intervals: WeekInterval[]) =>
      api<WeekInterval[]>(`/scheduling/professionals/${professionalId}/working-hours/`, {
        method: 'PUT',
        body: { intervals },
      }),
    onSuccess: invalidate,
  })
}

// --- Time off -------------------------------------------------------------

export function useUpcomingTimeOff(fromDay: string) {
  return useQuery({
    queryKey: [useTenantKey(), 'time-off', 'from', fromDay],
    queryFn: async () =>
      (await api<Page<TimeOff>>('/scheduling/time-off/', { query: { date_from: fromDay, ...ALL } })).results,
  })
}

export function useCreateTimeOff() {
  const invalidate = useInvalidate('time-off')
  return useMutation({
    mutationFn: (body: Omit<TimeOff, 'id'>) => api<TimeOff>('/scheduling/time-off/', { method: 'POST', body }),
    onSuccess: invalidate,
  })
}

export function useDeleteTimeOff() {
  const invalidate = useInvalidate('time-off')
  return useMutation({
    mutationFn: (id: string) => api<void>(`/scheduling/time-off/${id}/`, { method: 'DELETE' }),
    onSuccess: invalidate,
  })
}

// --- Company ----------------------------------------------------------------

export function useSaveTenant() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: Partial<Pick<Tenant, 'name' | 'timezone' | 'settings'>>) =>
      api<Tenant>('/tenant/', { method: 'PATCH', body }),
    onSuccess: (tenant) => queryClient.setQueryData(['tenant', tenant.id], tenant),
  })
}
