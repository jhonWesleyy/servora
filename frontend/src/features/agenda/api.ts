/**
 * Dados da agenda: catálogo, expediente, bloqueios, horários e disponibilidade.
 *
 * A disponibilidade sempre vem da API (`check_slot` no Django é a regra final);
 * aqui só buscamos e invalidamos o cache depois de cada alteração.
 */
import { useMutation, useQuery } from '@tanstack/react-query'

import { api } from '@/lib/api'
import { useInvalidateTenantData, useTenantKey } from '@/lib/tenantQuery'
import type { Appointment, ConfirmationRow, Page, Professional, Service, Slot, TimeOff, WorkingHours } from '@/lib/types'

/** Listas curtas (catálogo, equipe) vêm inteiras numa página só. */
const ALL = { page_size: 500 }
/** Catálogo e expediente mudam pouco: 5 minutos de cache evitam recarregar a cada tela. */
const RARELY_CHANGES = 5 * 60_000

/** Profissionais ativos (as telas de configuração usam `useAllProfessionals`, que inclui inativos). */
export function useProfessionals() {
  return useQuery({
    queryKey: useTenantKey('professionals'),
    queryFn: async () => (await api<Page<Professional>>('/scheduling/professionals/', { query: ALL })).results,
    select: (professionals) => professionals.filter((p) => p.is_active),
    staleTime: RARELY_CHANGES,
  })
}

/** Serviços ativos, os únicos que podem ser agendados. */
export function useServices() {
  return useQuery({
    queryKey: useTenantKey('services'),
    queryFn: async () => (await api<Page<Service>>('/scheduling/services/', { query: ALL })).results,
    select: (services) => services.filter((s) => s.is_active),
    staleTime: RARELY_CHANGES,
  })
}

export function useWorkingHours() {
  return useQuery({
    queryKey: useTenantKey('working-hours'),
    queryFn: async () => (await api<Page<WorkingHours>>('/scheduling/working-hours/', { query: ALL })).results,
    staleTime: RARELY_CHANGES,
  })
}

export function useTimeOff(day: string) {
  return useQuery({
    queryKey: useTenantKey('time-off', day),
    queryFn: async () =>
      (await api<Page<TimeOff>>('/scheduling/time-off/', { query: { date_from: day, date_to: day, ...ALL } })).results,
  })
}

/** Horários de um dia (a lista se atualiza sozinha a cada minuto). */
export function useAppointments(day: string) {
  return useQuery({
    queryKey: useTenantKey('appointments', day),
    queryFn: async () =>
      (await api<Page<Appointment>>('/scheduling/appointments/', { query: { date_from: day, date_to: day, ...ALL } }))
        .results,
    refetchInterval: 60_000, // o escritório deixa esta tela aberta o dia todo
  })
}

/** Horários de um intervalo (a semana); segue a paginação para uma semana cheia nunca vir cortada. */
export function useAppointmentsRange(from: string, to: string) {
  return useQuery({
    queryKey: useTenantKey('appointments', from, to),
    queryFn: async () => {
      const all: Appointment[] = []
      for (let page = 1; ; page += 1) {
        const data = await api<Page<Appointment>>('/scheduling/appointments/', {
          query: { date_from: from, date_to: to, page, ...ALL },
        })
        all.push(...data.results)
        if (!data.next) return all
      }
    },
    refetchInterval: 60_000,
  })
}

/** Primeiro horário livre a partir de `fromDay` (a API procura até `searched_days` dias à frente). */
export function useNextSlot(serviceId: string, fromDay: string, professionalId: string, enabled = true) {
  return useQuery({
    queryKey: useTenantKey('availability', 'next', serviceId, fromDay, professionalId),
    queryFn: () =>
      api<{ slot: Slot | null; searched_days: number }>('/scheduling/availability/next/', {
        query: { service: serviceId, from: fromDay, professional: professionalId || undefined },
      }),
    enabled: enabled && !!serviceId,
  })
}

/** Horários livres de um dia; `excludeId` trata como livre o horário que está sendo remarcado. */
export function useAvailability(serviceId: string, day: string, professionalId: string, excludeId?: string) {
  return useQuery({
    queryKey: useTenantKey('availability', serviceId, day, professionalId, excludeId),
    queryFn: async () =>
      (
        await api<{ slots: Slot[] }>('/scheduling/availability/', {
          query: { service: serviceId, date: day, professional: professionalId || undefined, exclude: excludeId },
        })
      ).slots,
    enabled: !!serviceId && !!day,
  })
}

/** Depois de mexer num horário, tudo que depende dele é recarregado (clientes mostram última/próxima visita). */
function useInvalidateAgenda() {
  const invalidate = useInvalidateTenantData()
  return () => invalidate('appointments', 'availability', 'time-off', 'customers')
}

export interface NewAppointment {
  customer: string
  professional: string
  service: string
  starts_at: string
  notes: string
  /** Omitido: a API usa o endereço da OS ou o principal do cliente. */
  address?: string | null
  work_order?: string
}

export function useCreateAppointment() {
  const invalidate = useInvalidateAgenda()
  return useMutation({
    mutationFn: (body: NewAppointment) => api<Appointment>('/scheduling/appointments/', { method: 'POST', body }),
    onSuccess: invalidate,
  })
}

/** Visitas de uma OS, da mais antiga para a mais recente (no grupo 'appointments': a agenda as recarrega). */
export function useWorkOrderVisits(workOrderId: string) {
  return useQuery({
    queryKey: useTenantKey('appointments', 'work-order', workOrderId),
    queryFn: async () =>
      (await api<Page<Appointment>>('/scheduling/appointments/', { query: { work_order: workOrderId, ...ALL } })).results,
  })
}

/** Remarca um horário; a API confere o novo horário e recalcula o fim. */
export function useRescheduleAppointment() {
  const invalidate = useInvalidateAgenda()
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; starts_at: string; professional: string }) =>
      api<Appointment>(`/scheduling/appointments/${id}/`, { method: 'PATCH', body }),
    onSuccess: invalidate,
  })
}

export type AppointmentAction = 'confirm' | 'complete' | 'no-show' | 'cancel' | 'en-route' | 'start'

export function useAppointmentAction() {
  const invalidate = useInvalidateAgenda()
  const invalidateWorkOrders = useInvalidateTenantData()
  return useMutation({
    mutationFn: ({ id, action, reason }: { id: string; action: AppointmentAction; reason?: string }) =>
      api<Appointment>(`/scheduling/appointments/${id}/${action}/`, {
        method: 'POST',
        body: action === 'cancel' ? { reason: reason ?? '' } : {},
      }),
    // Iniciar a visita pode pôr a OS dela em execução.
    onSuccess: (_, { action }) => (action === 'start' ? Promise.all([invalidate(), invalidateWorkOrders('work-orders')]) : invalidate()),
  })
}

/** Horários em aberto de um dia com o link de confirmação de cada um (tela "Confirmações"). */
export function useConfirmations(day: string) {
  return useQuery({
    queryKey: useTenantKey('appointments', 'confirmations', day),
    queryFn: () =>
      api<{ date: string; results: ConfirmationRow[] }>('/scheduling/appointments/confirmations/', {
        query: { date: day },
      }),
    refetchInterval: 60_000, // respostas dos clientes chegam a qualquer momento
  })
}
