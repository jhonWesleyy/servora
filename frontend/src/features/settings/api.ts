/**
 * Dados das telas de configuração: catálogo, profissionais, expediente,
 * bloqueios, empresa e equipe. Cada alteração recarrega também o que a agenda
 * deriva dela (por isso `availability` é sempre invalidada junto).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api'
import { useInvalidateTenantData, useTenantKey } from '@/lib/tenantQuery'
import type { Invitation, Member, Page, Professional, Role, Service, Tenant, TimeOff } from '@/lib/types'

const ALL = { page_size: 500 }

/** Invalida `groups` e a disponibilidade da agenda, que depende de quase tudo aqui. */
function useInvalidate(...groups: string[]) {
  const invalidate = useInvalidateTenantData()
  return () => invalidate(...groups, 'availability')
}

// --- Serviços --------------------------------------------------------------

/** Todos os serviços, inclusive inativos (o `useServices` da agenda esconde esses). */
export function useAllServices() {
  return useQuery({
    queryKey: useTenantKey('services'),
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

// --- Profissionais e expediente da semana ------------------------------------------

export function useAllProfessionals() {
  return useQuery({
    queryKey: useTenantKey('professionals'),
    queryFn: async () => (await api<Page<Professional>>('/scheduling/professionals/', { query: ALL })).results,
  })
}

export type ProfessionalInput = Pick<Professional, 'name' | 'services' | 'is_active' | 'membership'>

export function useSaveProfessional() {
  const invalidate = useInvalidate('professionals', 'members')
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
    queryKey: useTenantKey('working-hours', professionalId),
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

// --- Folgas e bloqueios -------------------------------------------------------------

export function useUpcomingTimeOff(fromDay: string) {
  return useQuery({
    queryKey: useTenantKey('time-off', 'from', fromDay),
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

// --- Empresa ----------------------------------------------------------------

export function useSaveTenant() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: Partial<Pick<Tenant, 'name' | 'segment' | 'timezone' | 'settings'>>) =>
      api<Tenant>('/tenant/', { method: 'PATCH', body }),
    onSuccess: (tenant) => queryClient.setQueryData(['tenant', tenant.id], tenant),
  })
}

// --- Equipe e convites -------------------------------------------------------------------

export function useMembers(enabled = true) {
  return useQuery({
    queryKey: useTenantKey('members'),
    queryFn: async () => (await api<Page<Member>>('/members/', { query: ALL })).results,
    enabled,
  })
}

export function useSaveMember() {
  const invalidate = useInvalidate('members')
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; role?: Role; is_active?: boolean }) =>
      api<Member>(`/members/${id}/`, { method: 'PATCH', body }),
    onSuccess: invalidate,
  })
}

export function useInvitations() {
  return useQuery({
    queryKey: useTenantKey('invitations'),
    queryFn: async () => (await api<Page<Invitation>>('/invitations/', { query: ALL })).results,
  })
}

/** A resposta traz o `token` do link uma única vez; a API nunca o mostra de novo. */
export type CreatedInvitation = Invitation & { token: string }

export function useCreateInvitation() {
  const invalidate = useInvalidate('invitations')
  return useMutation({
    mutationFn: (body: { email: string; role: Role }) =>
      api<CreatedInvitation>('/invitations/', { method: 'POST', body }),
    onSuccess: invalidate,
  })
}

export function useResendInvitation() {
  const invalidate = useInvalidate('invitations')
  return useMutation({
    mutationFn: (id: string) => api<CreatedInvitation>(`/invitations/${id}/resend/`, { method: 'POST' }),
    onSuccess: invalidate,
  })
}

export function useRevokeInvitation() {
  const invalidate = useInvalidate('invitations')
  return useMutation({
    mutationFn: (id: string) => api<void>(`/invitations/${id}/`, { method: 'DELETE' }),
    onSuccess: invalidate,
  })
}

/** Link público de aceite (`/convite/:token`) a partir do token devolvido na criação. */
export function invitationLink(token: string) {
  return `${window.location.origin}/convite/${token}`
}
