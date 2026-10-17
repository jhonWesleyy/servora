import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api'
import { useTenant } from '@/lib/tenant'
import type { Appointment, AppointmentStatus, Consent, ConsentChannel, Customer, CustomerStatus, Page } from '@/lib/types'

const PAGE_SIZE = 50

// Same rule as the agenda: every key starts with the tenant id.
function useKey(...parts: unknown[]) {
  return [useTenant().membership?.tenant_id, 'customers', ...parts]
}

/** Next page number from DRF's `next` link, or undefined at the end. */
function nextPage(page: Page<unknown>) {
  return page.next ? Number(new URL(page.next, window.location.origin).searchParams.get('page')) : undefined
}

export function useCustomers(search: string, status: CustomerStatus | '') {
  const q = search.trim()
  return useInfiniteQuery({
    queryKey: useKey('list', q, status),
    queryFn: ({ pageParam }) =>
      api<Page<Customer>>('/crm/customers/', {
        query: { q: q || undefined, status: status || undefined, page: pageParam, page_size: PAGE_SIZE },
      }),
    initialPageParam: 1,
    getNextPageParam: nextPage,
    placeholderData: keepPreviousData, // keep the list on screen while a new search loads
  })
}

export function useCustomer(id: string) {
  return useQuery({
    queryKey: useKey('detail', id),
    queryFn: () => api<Customer>(`/crm/customers/${id}/`),
    enabled: !!id,
  })
}

export type CustomerInput = Pick<
  Customer,
  'full_name' | 'phone' | 'email' | 'birth_date' | 'status' | 'source' | 'notes'
>

function useInvalidateCustomers() {
  const queryClient = useQueryClient()
  const tenantId = useTenant().membership?.tenant_id
  return () => queryClient.invalidateQueries({ queryKey: [tenantId, 'customers'] })
}

export function useSaveCustomer() {
  const invalidate = useInvalidateCustomers()
  return useMutation({
    mutationFn: ({ id, ...body }: Partial<CustomerInput> & { id?: string }) =>
      id
        ? api<Customer>(`/crm/customers/${id}/`, { method: 'PATCH', body })
        : api<Customer>('/crm/customers/', { method: 'POST', body }),
    onSuccess: invalidate,
  })
}

export function useSetConsent(customerId: string) {
  const invalidate = useInvalidateCustomers()
  return useMutation({
    mutationFn: (body: { channel: ConsentChannel; granted: boolean; source: string }) =>
      api<Consent>(`/crm/customers/${customerId}/consents/`, { method: 'POST', body }),
    onSuccess: invalidate,
  })
}

/** The customer's appointments, newest first. */
export function useCustomerHistory(customerId: string) {
  return useInfiniteQuery({
    queryKey: useKey('history', customerId),
    queryFn: ({ pageParam }) =>
      api<Page<Appointment>>('/scheduling/appointments/', {
        query: { customer: customerId, ordering: '-starts_at', page: pageParam, page_size: 20 },
      }),
    initialPageParam: 1,
    getNextPageParam: nextPage,
  })
}

/** How many appointments the customer has with a given status (only the count is fetched). */
export function useCustomerCount(customerId: string, status: AppointmentStatus) {
  return useQuery({
    queryKey: useKey('count', customerId, status),
    queryFn: async () =>
      (await api<Page<Appointment>>('/scheduling/appointments/', { query: { customer: customerId, status, page_size: 1 } }))
        .count,
  })
}
