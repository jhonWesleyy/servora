/**
 * Dados de orçamentos e ordens de serviço. Os dois são "documentos com itens"
 * na API (`PricedDocument`): mesma forma de listar, buscar e salvar.
 */
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query'

import { api, nextPageParam } from '@/lib/api'
import { useInvalidateTenantData, useTenantKey } from '@/lib/tenantQuery'
import type { LineItem, Page, Quote, QuoteStatus, WorkOrder, WorkOrderStatus } from '@/lib/types'

type Kind = 'quotes' | 'work-orders'

function useDocuments<T>(kind: Kind, search: string, status: string) {
  const q = search.trim()
  return useInfiniteQuery({
    queryKey: useTenantKey(kind, 'list', q, status),
    queryFn: ({ pageParam }) =>
      api<Page<T>>(`/${kind}/`, { query: { q: q || undefined, status: status || undefined, page: pageParam } }),
    initialPageParam: 1,
    getNextPageParam: nextPageParam,
    placeholderData: keepPreviousData,
  })
}

function useDocument<T>(kind: Kind, id: string) {
  return useQuery({
    queryKey: useTenantKey(kind, 'detail', id),
    queryFn: () => api<T>(`/${kind}/${id}/`),
    enabled: !!id,
  })
}

/** Orçamentos, OS e a ficha do cliente mostram os mesmos documentos: recarregam juntos. */
function useInvalidateDocuments() {
  const invalidate = useInvalidateTenantData()
  return () => invalidate('quotes', 'work-orders', 'customers')
}

export interface DocumentInput {
  customer: string
  /** Omitido: a API usa o endereço principal do cliente. */
  address?: string | null
  notes: string
  discount: string
  items: LineItem[]
}

// --- Orçamentos ---------------------------------------------------------------

export const useQuotes = (search: string, status: QuoteStatus | '') => useDocuments<Quote>('quotes', search, status)
export const useQuote = (id: string) => useDocument<Quote>('quotes', id)

export type QuoteInput = DocumentInput & { valid_until: string | null }

export function useSaveQuote() {
  const invalidate = useInvalidateDocuments()
  return useMutation({
    mutationFn: ({ id, ...body }: QuoteInput & { id?: string }) =>
      id ? api<Quote>(`/quotes/${id}/`, { method: 'PATCH', body }) : api<Quote>('/quotes/', { method: 'POST', body }),
    onSuccess: invalidate,
  })
}

export type QuoteAction = 'send' | 'approve' | 'reject' | 'revise' | 'convert'

export function useQuoteAction() {
  const invalidate = useInvalidateDocuments()
  return useMutation({
    // `convert` responde com a OS criada; as outras ações, com o próprio orçamento.
    mutationFn: ({ id, action, reason }: { id: string; action: QuoteAction; reason?: string }) =>
      api<Quote | WorkOrder>(`/quotes/${id}/${action}/`, { method: 'POST', body: action === 'reject' ? { reason } : {} }),
    onSuccess: invalidate,
  })
}

export function useDeleteQuote() {
  const invalidate = useInvalidateDocuments()
  return useMutation({
    mutationFn: (id: string) => api<void>(`/quotes/${id}/`, { method: 'DELETE' }),
    onSuccess: invalidate,
  })
}

// --- Ordens de serviço ----------------------------------------------------------

export const useWorkOrders = (search: string, status: WorkOrderStatus | '') =>
  useDocuments<WorkOrder>('work-orders', search, status)
export const useWorkOrder = (id: string) => useDocument<WorkOrder>('work-orders', id)

export type WorkOrderInput = DocumentInput & { assigned_to: string | null; scheduled_for: string | null }

export function useSaveWorkOrder() {
  const invalidate = useInvalidateDocuments()
  return useMutation({
    mutationFn: ({ id, ...body }: Partial<WorkOrderInput> & { id?: string }) =>
      id
        ? api<WorkOrder>(`/work-orders/${id}/`, { method: 'PATCH', body })
        : api<WorkOrder>('/work-orders/', { method: 'POST', body }),
    onSuccess: invalidate,
  })
}

export type WorkOrderAction = 'start' | 'hold' | 'complete' | 'cancel'

export function useWorkOrderAction() {
  const invalidate = useInvalidateDocuments()
  return useMutation({
    mutationFn: ({ id, action, note }: { id: string; action: WorkOrderAction; note?: string }) =>
      api<WorkOrder>(`/work-orders/${id}/${action}/`, { method: 'POST', body: { note: note ?? '' } }),
    onSuccess: invalidate,
  })
}

/** Últimos orçamentos e OS de um cliente, para a ficha dele. */
export function useCustomerDocuments(customerId: string, enabled: { quotes: boolean; workOrders: boolean }) {
  const quotes = useQuery({
    queryKey: useTenantKey('quotes', 'customer', customerId),
    queryFn: () => api<Page<Quote>>('/quotes/', { query: { customer: customerId, page_size: 10 } }),
    enabled: enabled.quotes,
  })
  const workOrders = useQuery({
    queryKey: useTenantKey('work-orders', 'customer', customerId),
    queryFn: () => api<Page<WorkOrder>>('/work-orders/', { query: { customer: customerId, page_size: 10 } }),
    enabled: enabled.workOrders,
  })
  return { quotes, workOrders }
}

/** OS ainda abertas de um cliente, para ligar uma visita a uma delas. */
export function useOpenWorkOrders(customerId: string | null, enabled = true) {
  return useQuery({
    queryKey: useTenantKey('work-orders', 'open', customerId),
    queryFn: async () =>
      (await api<Page<WorkOrder>>('/work-orders/', { query: { customer: customerId!, page_size: 50 } })).results,
    select: (orders) => orders.filter((order) => order.status !== 'completed' && order.status !== 'cancelled'),
    enabled: enabled && !!customerId,
  })
}
