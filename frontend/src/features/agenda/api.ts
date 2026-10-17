import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api'
import { useTenant } from '@/lib/tenant'
import type { Appointment, Customer, CustomerStatus, Page, Professional, Service, Slot, TimeOff, WorkingHours } from '@/lib/types'

// Every key starts with the tenant id, so cached data can never cross companies.
function useKey(...parts: unknown[]) {
  const { membership } = useTenant()
  return [membership?.tenant_id, ...parts]
}

const ALL = { page_size: 500 }

export function useProfessionals() {
  return useQuery({
    queryKey: useKey('professionals'),
    queryFn: async () => (await api<Page<Professional>>('/scheduling/professionals/', { query: ALL })).results,
    select: (professionals) => professionals.filter((p) => p.is_active),
    staleTime: 5 * 60_000,
  })
}

export function useServices() {
  return useQuery({
    queryKey: useKey('services'),
    queryFn: async () => (await api<Page<Service>>('/scheduling/services/', { query: ALL })).results,
    select: (services) => services.filter((s) => s.is_active),
    staleTime: 5 * 60_000,
  })
}

export function useWorkingHours() {
  return useQuery({
    queryKey: useKey('working-hours'),
    queryFn: async () => (await api<Page<WorkingHours>>('/scheduling/working-hours/', { query: ALL })).results,
    staleTime: 5 * 60_000,
  })
}

export function useTimeOff(day: string) {
  return useQuery({
    queryKey: useKey('time-off', day),
    queryFn: async () =>
      (await api<Page<TimeOff>>('/scheduling/time-off/', { query: { date_from: day, date_to: day, ...ALL } })).results,
  })
}

export function useAppointments(day: string) {
  return useQuery({
    queryKey: useKey('appointments', day),
    queryFn: async () =>
      (await api<Page<Appointment>>('/scheduling/appointments/', { query: { date_from: day, date_to: day, ...ALL } }))
        .results,
    refetchInterval: 60_000, // the front desk keeps this screen open all day
  })
}

/** A week (or any range) of appointments; follows pagination so a busy week is never cut short. */
export function useAppointmentsRange(from: string, to: string) {
  return useQuery({
    queryKey: useKey('appointments', from, to),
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

/** Earliest free slot from `fromDay` on (the API looks up to `searched_days` ahead). */
export function useNextSlot(serviceId: string, fromDay: string, professionalId: string, enabled = true) {
  return useQuery({
    queryKey: useKey('availability', 'next', serviceId, fromDay, professionalId),
    queryFn: () =>
      api<{ slot: Slot | null; searched_days: number }>('/scheduling/availability/next/', {
        query: { service: serviceId, from: fromDay, professional: professionalId || undefined },
      }),
    enabled: enabled && !!serviceId,
  })
}

export function useAvailability(serviceId: string, day: string, professionalId: string, excludeId?: string) {
  return useQuery({
    queryKey: useKey('availability', serviceId, day, professionalId, excludeId),
    queryFn: async () =>
      (
        await api<{ slots: Slot[] }>('/scheduling/availability/', {
          query: { service: serviceId, date: day, professional: professionalId || undefined, exclude: excludeId },
        })
      ).slots,
    enabled: !!serviceId && !!day,
  })
}

export function useCustomerSearch(term: string) {
  const query = term.trim()
  return useQuery({
    queryKey: useKey('customer-search', query),
    queryFn: async () => (await api<Page<Customer>>('/crm/customers/', { query: { q: query, page_size: 8 } })).results,
    enabled: query.length >= 2,
    placeholderData: (previous) => previous,
  })
}

function useInvalidateAgenda() {
  const queryClient = useQueryClient()
  const { membership } = useTenant()
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: [membership?.tenant_id, 'appointments'] }),
      queryClient.invalidateQueries({ queryKey: [membership?.tenant_id, 'availability'] }),
      queryClient.invalidateQueries({ queryKey: [membership?.tenant_id, 'time-off'] }),
      // Customers show their last visit and next appointment.
      queryClient.invalidateQueries({ queryKey: [membership?.tenant_id, 'customers'] }),
    ])
}

export interface NewAppointment {
  customer: string
  professional: string
  service: string
  starts_at: string
  notes: string
}

export function useCreateAppointment() {
  const invalidate = useInvalidateAgenda()
  return useMutation({
    mutationFn: (body: NewAppointment) => api<Appointment>('/scheduling/appointments/', { method: 'POST', body }),
    onSuccess: invalidate,
  })
}

/** Move an appointment; the API re-checks the slot and recomputes the end time. */
export function useRescheduleAppointment() {
  const invalidate = useInvalidateAgenda()
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; starts_at: string; professional: string }) =>
      api<Appointment>(`/scheduling/appointments/${id}/`, { method: 'PATCH', body }),
    onSuccess: invalidate,
  })
}

export type AppointmentAction = 'confirm' | 'complete' | 'no-show' | 'cancel'

export function useAppointmentAction() {
  const invalidate = useInvalidateAgenda()
  return useMutation({
    mutationFn: ({ id, action, reason }: { id: string; action: AppointmentAction; reason?: string }) =>
      api<Appointment>(`/scheduling/appointments/${id}/${action}/`, {
        method: 'POST',
        body: action === 'cancel' ? { reason: reason ?? '' } : {},
      }),
    onSuccess: invalidate,
  })
}

export function useCreateCustomer() {
  const queryClient = useQueryClient()
  const { membership } = useTenant()
  return useMutation({
    mutationFn: (body: { full_name: string; phone: string; status?: CustomerStatus }) =>
      api<Customer>('/crm/customers/', { method: 'POST', body: { ...body, source: 'manual' } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [membership?.tenant_id, 'customers'] }),
  })
}
