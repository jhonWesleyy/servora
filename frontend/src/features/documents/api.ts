import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api'
import { useTenant } from '@/lib/tenant'
import type { LineItem, Page, Quote, QuoteStatus, WorkOrder, WorkOrderStatus } from '@/lib/types'

type Kind = 'quotes' | 'work-orders'

function useTenantId() {
  return useTenant().membership?.tenant_id
}

function nextPage(page: Page<unknown>) {
  return page.next ? Number(new URL(page.next, window.location.origin).searchParams.get('page')) : undefined
}

function useDocuments<T>(kind: Kind, search: string, status: string) {
  const q = search.trim()
  return useInfiniteQuery({
    queryKey: [useTenantId(), kind, 'list', q, status],
    queryFn: ({ pageParam }) =>
      api<Page<T>>(`/${kind}/`, { query: { q: q || undefined, status: status || undefined, page: pageParam } }),
    initialPageParam: 1,
    getNextPageParam: nextPage,
    placeholderData: keepPreviousData,
  })
}

function useDocument<T>(kind: Kind, id: string) {
  return useQuery({
    queryKey: [useTenantId(), kind, 'detail', id],
    queryFn: () => api<T>(`/${kind}/${id}/`),
    enabled: !!id,
  })
}

/** Quotes, work orders and customer pages all show document data: refresh them together. */
function useInvalidateDocuments() {
  const queryClient = useQueryClient()
  const tenantId = useTenantId()
  return () =>
    Promise.all(
      ['quotes', 'work-orders', 'customers'].map((group) => queryClient.invalidateQueries({ queryKey: [tenantId, group] })),
    )
}

export interface DocumentInput {
  customer: string
  notes: string
  discount: string
  items: LineItem[]
}

// --- Quotes ---------------------------------------------------------------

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
    // `convert` answers with the new work order, the others with the quote.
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

// --- Work orders ----------------------------------------------------------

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

/** A customer's latest quotes and work orders, for their page. */
export function useCustomerDocuments(customerId: string, enabled: { quotes: boolean; workOrders: boolean }) {
  const tenantId = useTenantId()
  const quotes = useQuery({
    queryKey: [tenantId, 'quotes', 'customer', customerId],
    queryFn: () => api<Page<Quote>>('/quotes/', { query: { customer: customerId, page_size: 10 } }),
    enabled: enabled.quotes,
  })
  const workOrders = useQuery({
    queryKey: [tenantId, 'work-orders', 'customer', customerId],
    queryFn: () => api<Page<WorkOrder>>('/work-orders/', { query: { customer: customerId, page_size: 10 } }),
    enabled: enabled.workOrders,
  })
  return { quotes, workOrders }
}
