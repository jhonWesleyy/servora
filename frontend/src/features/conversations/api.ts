/**
 * Dados do chat interno. O painel só fala com o Django, que repassa ao serviço de
 * Mensagens (ADR 0006). Sem WebSocket por enquanto: as telas consultam de tempos em tempos.
 */
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query'

import { api } from '@/lib/api'
import { useTenant } from '@/lib/tenant'
import { useInvalidateTenantData, useTenantKey } from '@/lib/tenantQuery'
import type { ChatMessage, Conversation, ConversationDetail } from '@/lib/types'

export type ConversationFilter = 'open' | 'closed' | ''

export function useConversations(status: ConversationFilter, search: string) {
  const q = search.trim()
  return useInfiniteQuery({
    queryKey: useTenantKey('conversations', 'list', status, q),
    queryFn: ({ pageParam }) =>
      api<{ count: number; results: Conversation[] }>('/conversations/', {
        query: { status: status || undefined, q: q || undefined, page: pageParam },
      }),
    initialPageParam: 1,
    // A API devolve só a contagem: há próxima página enquanto faltar conversa para mostrar.
    getNextPageParam: (last, pages) =>
      pages.reduce((shown, page) => shown + page.results.length, 0) < last.count ? pages.length + 1 : undefined,
    placeholderData: keepPreviousData,
    refetchInterval: 15_000,
  })
}

export function useConversation(id: string) {
  return useQuery({
    queryKey: useTenantKey('conversations', 'detail', id),
    queryFn: () => api<ConversationDetail>(`/conversations/${id}/`),
    enabled: !!id,
    refetchInterval: 5_000, // conversa aberta: novas mensagens aparecem em segundos
  })
}

/** Número de conversas com mensagem não lida, para o menu. */
export function useUnreadConversations() {
  const { can } = useTenant()
  return useQuery({
    queryKey: useTenantKey('conversations', 'unread'),
    queryFn: async () => (await api<{ count: number }>('/conversations/unread-count/')).count,
    enabled: can('conversations.view'),
    refetchInterval: 30_000,
    // O serviço de conversas fora do ar não deve encher a tela de erros: o número só some.
    retry: false,
  })
}

export function useReply(id: string) {
  const invalidate = useInvalidateTenantData()
  return useMutation({
    mutationFn: (text: string) => api<ChatMessage>(`/conversations/${id}/messages/`, { method: 'POST', body: { text } }),
    onSuccess: () => invalidate('conversations'),
  })
}

export function useMarkRead(id: string) {
  const invalidate = useInvalidateTenantData()
  return useMutation({
    mutationFn: () => api<void>(`/conversations/${id}/read/`, { method: 'POST' }),
    onSuccess: () => invalidate('conversations'),
  })
}

export function useSetConversationStatus(id: string) {
  const invalidate = useInvalidateTenantData()
  return useMutation({
    mutationFn: (status: 'open' | 'closed') =>
      api<Conversation>(`/conversations/${id}/status/`, { method: 'POST', body: { status } }),
    onSuccess: () => invalidate('conversations'),
  })
}
