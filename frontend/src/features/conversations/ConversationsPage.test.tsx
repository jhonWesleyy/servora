import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ChatMessage, Conversation } from '@/lib/types'

import { useConversation, useConversations } from './api'
import { ConversationsPage } from './ConversationsPage'

const reply = vi.fn()
const read = vi.fn()

vi.mock('@/lib/tenant', () => ({
  useTenant: () => ({ can: () => true }),
  useCurrentTenant: () => ({ tenant: { timezone: 'America/Sao_Paulo' } }),
}))
vi.mock('@/components/ui/toast', () => ({ useToast: () => vi.fn() }))
vi.mock('./api', () => ({
  useConversations: vi.fn(),
  useConversation: vi.fn(),
  useReply: () => ({ mutate: reply, isPending: false }),
  useMarkRead: () => ({ mutate: read }),
  useSetConversationStatus: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

const conversation = (overrides: Partial<Conversation> = {}): Conversation => ({
  id: 'c1',
  channel: 'generic',
  channel_account_name: 'Chat',
  contact_external_id: '5511987654321',
  contact_name: 'Ana (WhatsApp)',
  customer_id: 'k1',
  customer: { id: 'k1', name: 'Ana Souza' },
  status: 'open',
  last_message_at: '2026-10-19T13:00:00Z',
  last_message_text: 'Tem horário amanhã?',
  last_message_direction: 'inbound',
  unread: true,
  ...overrides,
})

const message = (overrides: Partial<ChatMessage>): ChatMessage => ({
  id: Math.random().toString(),
  direction: 'inbound',
  text: 'Tem horário amanhã?',
  kind: null,
  status: 'received',
  author_name: null,
  created_at: '2026-10-19T13:00:00Z',
  sent_at: null,
  ...overrides,
})

function renderAt(url: string) {
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/conversas/:conversationId?" element={<ConversationsPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('ConversationsPage', () => {
  beforeEach(() => {
    reply.mockReset()
    read.mockReset()
    vi.mocked(useConversations).mockReturnValue({
      isPending: false,
      isError: false,
      hasNextPage: false,
      data: { pages: [{ count: 1, results: [conversation()] }], pageParams: [1] },
    } as unknown as ReturnType<typeof useConversations>)
    vi.mocked(useConversation).mockReturnValue({
      isPending: false,
      isError: false,
      data: {
        conversation: conversation(),
        has_older: false,
        messages: [
          message({}),
          message({ direction: 'outbound', kind: 'confirmation_request', text: 'Lembrete...', status: 'sent' }),
          message({ direction: 'outbound', kind: 'staff_reply', author_name: 'Paula', text: 'Temos às 10h.', status: 'queued' }),
        ],
      },
    } as unknown as ReturnType<typeof useConversation>)
  })

  it('lists conversations by the customer name with an unread marker', () => {
    renderAt('/conversas')
    const link = screen.getByRole('link', { name: /Ana Souza/ })
    expect(link).toHaveAttribute('href', '/conversas/c1')
    expect(within(link).getByText('Não lida')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Abertas', pressed: true })).toBeInTheDocument()
    expect(screen.getByText('Escolha uma conversa para ler e responder.')).toBeInTheDocument()
  })

  it('shows who wrote each message, marks the conversation read and sends with Enter', async () => {
    renderAt('/conversas/c1')
    expect(read).toHaveBeenCalled()
    expect(screen.getByText('Automático')).toBeInTheDocument()
    expect(screen.getByText('Paula')).toBeInTheDocument()
    expect(screen.getByText('Enviando')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver ficha' })).toHaveAttribute('href', '/clientes/k1')

    const box = screen.getByRole('textbox', { name: 'Mensagem' })
    await userEvent.type(box, 'Pode ser às 10h{Shift>}{Enter}{/Shift}obrigada')
    expect(reply).not.toHaveBeenCalled()
    await userEvent.type(box, '{Enter}')
    expect(reply).toHaveBeenCalledWith('Pode ser às 10h\nobrigada', expect.anything())
  })
})
