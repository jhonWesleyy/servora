/** Dados de clientes: lista, ficha, consentimentos (LGPD) e histórico de horários. */
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query'

import { api, nextPageParam } from '@/lib/api'
import { useInvalidateTenantData, useTenantKey } from '@/lib/tenantQuery'
import type {
  Address,
  Appointment,
  AppointmentStatus,
  Consent,
  ConsentChannel,
  Customer,
  CustomerStatus,
  Page,
} from '@/lib/types'

const PAGE_SIZE = 50

export function useCustomers(search: string, status: CustomerStatus | '') {
  const q = search.trim()
  return useInfiniteQuery({
    queryKey: useTenantKey('customers', 'list', q, status),
    queryFn: ({ pageParam }) =>
      api<Page<Customer>>('/crm/customers/', {
        query: { q: q || undefined, status: status || undefined, page: pageParam, page_size: PAGE_SIZE },
      }),
    initialPageParam: 1,
    getNextPageParam: nextPageParam,
    placeholderData: keepPreviousData, // mantém a lista na tela enquanto a nova busca carrega
  })
}

/** Busca rápida (a partir de 2 letras) para escolher o cliente num formulário. */
export function useCustomerSearch(term: string) {
  const query = term.trim()
  return useQuery({
    queryKey: useTenantKey('customers', 'search', query),
    queryFn: async () => (await api<Page<Customer>>('/crm/customers/', { query: { q: query, page_size: 8 } })).results,
    enabled: query.length >= 2,
    placeholderData: (previous) => previous,
  })
}

export function useCustomer(id: string) {
  return useQuery({
    queryKey: useTenantKey('customers', 'detail', id),
    queryFn: () => api<Customer>(`/crm/customers/${id}/`),
    enabled: !!id,
  })
}

export type CustomerInput = Pick<Customer, 'full_name' | 'phone' | 'email' | 'birth_date' | 'status' | 'source' | 'notes'>

export function useSaveCustomer() {
  const invalidate = useInvalidateTenantData()
  return useMutation({
    mutationFn: ({ id, ...body }: Partial<CustomerInput> & { id?: string }) =>
      id
        ? api<Customer>(`/crm/customers/${id}/`, { method: 'PATCH', body })
        : api<Customer>('/crm/customers/', { method: 'POST', body: { source: 'manual', ...body } }),
    onSuccess: () => invalidate('customers'),
  })
}

export function useSetConsent(customerId: string) {
  const invalidate = useInvalidateTenantData()
  return useMutation({
    mutationFn: (body: { channel: ConsentChannel; granted: boolean; source: string }) =>
      api<Consent>(`/crm/customers/${customerId}/consents/`, { method: 'POST', body }),
    onSuccess: () => invalidate('customers'),
  })
}

/** Horários do cliente, do mais recente para o mais antigo. */
export function useCustomerHistory(customerId: string) {
  return useInfiniteQuery({
    queryKey: useTenantKey('customers', 'history', customerId),
    queryFn: ({ pageParam }) =>
      api<Page<Appointment>>('/scheduling/appointments/', {
        query: { customer: customerId, ordering: '-starts_at', page: pageParam, page_size: 20 },
      }),
    initialPageParam: 1,
    getNextPageParam: nextPageParam,
  })
}

/** Quantos horários o cliente tem numa situação (busca só a contagem, com página de 1 item). */
export function useCustomerCount(customerId: string, status: AppointmentStatus) {
  return useQuery({
    queryKey: useTenantKey('customers', 'count', customerId, status),
    queryFn: async () =>
      (await api<Page<Appointment>>('/scheduling/appointments/', { query: { customer: customerId, status, page_size: 1 } }))
        .count,
  })
}

/** Endereços do cliente, o principal primeiro. `activeOnly` para escolher um endereço num formulário. */
export function useAddresses(customerId: string | null, { activeOnly = false } = {}) {
  return useQuery({
    queryKey: useTenantKey('customers', 'addresses', customerId, activeOnly),
    queryFn: async () =>
      (
        await api<Page<Address>>('/crm/addresses/', {
          query: { customer: customerId!, active: activeOnly ? '1' : undefined, page_size: 100 },
        })
      ).results,
    enabled: !!customerId,
  })
}

export type AddressInput = Pick<
  Address,
  'label' | 'postal_code' | 'street' | 'number' | 'complement' | 'neighborhood' | 'city' | 'state' | 'reference'
>

export function useSaveAddress() {
  const invalidate = useInvalidateTenantData()
  return useMutation({
    mutationFn: ({ id, ...body }: Partial<AddressInput & Pick<Address, 'is_primary' | 'is_active'>> & { id?: string; customer?: string }) =>
      id
        ? api<Address>(`/crm/addresses/${id}/`, { method: 'PATCH', body })
        : api<Address>('/crm/addresses/', { method: 'POST', body }),
    // Visitas e documentos mostram o texto do endereço: recarregam junto.
    onSuccess: () => invalidate('customers', 'appointments', 'quotes', 'work-orders'),
  })
}
