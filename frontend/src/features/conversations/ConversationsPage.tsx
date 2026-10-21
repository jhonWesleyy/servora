import { CheckCheck, ChevronLeft, Clock, CircleAlert, Send } from 'lucide-react'
import { useEffect, useState, type KeyboardEvent } from 'react'
import { Link, useLocation, useParams } from 'react-router'

import { Button } from '@/components/ui/button'
import { ChoiceChips } from '@/components/ui/chips'
import { EmptyState, ErrorMessage, LoadMore, Spinner } from '@/components/ui/feedback'
import { Textarea } from '@/components/ui/input'
import { Pill } from '@/components/ui/pill'
import { SearchField } from '@/components/ui/search-field'
import { useToast } from '@/components/ui/toast'
import { describeError } from '@/lib/api'
import { dayOf, formatDateShort, formatDayLong, formatTime, todayIn } from '@/lib/datetime'
import { formatPhone } from '@/lib/phone'
import { useCurrentTenant, useTenant } from '@/lib/tenant'
import type { ChatMessage, Conversation } from '@/lib/types'
import { useUrlFilters } from '@/lib/useUrlFilters'
import { capitalize, cn } from '@/lib/utils'

import {
  useConversation,
  useConversations,
  useMarkRead,
  useReply,
  useSetConversationStatus,
  type ConversationFilter,
} from './api'

const CHANNEL_LABELS: Record<Conversation['channel'], string> = {
  generic: 'Chat interno',
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
}

// Na URL: nada = abertas (o que o escritório quer ver quase sempre).
const FILTERS = [
  { value: '', label: 'Abertas', api: 'open' },
  { value: 'closed', label: 'Encerradas', api: 'closed' },
  { value: 'all', label: 'Todas', api: '' },
] as const

/** Nome que a equipe reconhece: o do cadastro, o informado no canal ou o telefone. */
function displayName(conversation: Conversation) {
  return (
    conversation.customer?.name ||
    conversation.contact_name ||
    formatPhone(conversation.contact_external_id) ||
    conversation.contact_external_id
  )
}

/**
 * Chat interno: conversas da empresa em todos os canais. No computador, lista e conversa
 * lado a lado; no celular, uma de cada vez (a URL `/conversas/:id` decide qual aparece).
 */
export function ConversationsPage() {
  const { conversationId = '' } = useParams()

  return (
    // No celular o menu fica no topo (cerca de 3.5rem); no computador ele é a coluna lateral.
    <div className="grid h-[calc(100dvh-3.5rem)] md:h-dvh md:grid-cols-[22rem_minmax(0,1fr)]">
      <div className={cn('min-h-0 border-rule md:border-r', conversationId && 'hidden md:block')}>
        <ConversationList activeId={conversationId} />
      </div>
      <div className={cn('min-h-0', !conversationId && 'hidden md:block')}>
        {conversationId ? (
          <ConversationThread key={conversationId} id={conversationId} />
        ) : (
          <div className="grid h-full place-items-center px-6 text-center text-sm text-graphite">
            Escolha uma conversa para ler e responder.
          </div>
        )}
      </div>
    </div>
  )
}

function ConversationList({ activeId }: { activeId: string }) {
  const { tenant } = useCurrentTenant()
  const location = useLocation()
  const filters = useUrlFilters(['closed', 'all'])
  const filter = FILTERS.find((f) => f.value === filters.status) ?? FILTERS[0]
  const conversations = useConversations(filter.api as ConversationFilter, filters.debounced)
  const rows = conversations.data?.pages.flatMap((page) => page.results) ?? []

  return (
    <div className="flex h-full flex-col">
      <div className="grid gap-3 border-b border-rule px-4 py-4">
        <h1 className="text-2xl font-semibold tracking-tight">Conversas</h1>
        <SearchField
          label="Buscar conversas"
          placeholder="Nome ou telefone"
          value={filters.search}
          onChange={(value) => filters.update('busca', value)}
        />
        <ChoiceChips
          legend="Filtrar conversas"
          options={FILTERS.map(({ value, label }) => ({ value, label }))}
          value={filter.value}
          onChange={(value) => filters.update('status', value)}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {conversations.isPending ? (
          <Spinner className="m-4 flex" />
        ) : conversations.isError ? (
          <ErrorMessage className="m-4">{describeError(conversations.error)}</ErrorMessage>
        ) : rows.length === 0 ? (
          <EmptyState className="m-4">
            {filters.debounced.trim()
              ? 'Nenhuma conversa encontrada.'
              : 'Nenhuma conversa aqui. Mensagens dos clientes aparecem nesta lista.'}
          </EmptyState>
        ) : (
          <ul className="divide-y divide-rule">
            {rows.map((conversation) => (
              <li key={conversation.id}>
                <Link
                  to={`/conversas/${conversation.id}${location.search}`}
                  aria-current={conversation.id === activeId ? 'page' : undefined}
                  className={cn(
                    'flex gap-3 px-4 py-3 hover:bg-paper',
                    conversation.id === activeId && 'bg-brand-soft hover:bg-brand-soft',
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={cn('truncate', conversation.unread ? 'font-semibold' : 'font-medium')}>
                        {displayName(conversation)}
                      </span>
                      {conversation.last_message_at && (
                        <span className="shrink-0 text-[12px] text-graphite tabular-nums">
                          {shortWhen(conversation.last_message_at, tenant.timezone)}
                        </span>
                      )}
                    </span>
                    <span className="flex items-center gap-2">
                      <span className={cn('min-w-0 flex-1 truncate text-[13px]', conversation.unread ? 'text-ink' : 'text-graphite')}>
                        {conversation.last_message_direction === 'outbound' && 'Você: '}
                        {conversation.last_message_text ?? CHANNEL_LABELS[conversation.channel]}
                      </span>
                      {conversation.unread && (
                        <span className="size-2.5 shrink-0 rounded-full bg-brand">
                          <span className="sr-only">Não lida</span>
                        </span>
                      )}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <div className="px-4 pb-4">
          <LoadMore query={conversations} shown={rows.length} />
        </div>
      </div>
    </div>
  )
}

/** "14:05" hoje; "12 de out." em outros dias. */
function shortWhen(iso: string, timeZone: string) {
  return dayOf(iso, timeZone) === todayIn(timeZone) ? formatTime(iso, timeZone) : formatDateShort(iso, timeZone)
}

function ConversationThread({ id }: { id: string }) {
  const { tenant } = useCurrentTenant()
  const { can } = useTenant()
  const location = useLocation()
  const toast = useToast()
  const detail = useConversation(id)
  const markRead = useMarkRead(id)
  const setStatus = useSetConversationStatus(id)
  const conversation = detail.data?.conversation
  const messages = detail.data?.messages ?? []
  const lastMessageId = messages.at(-1)?.id

  // Abrir a conversa é lê-la: some do contador de não lidas.
  const unread = conversation?.unread
  const { mutate: read } = markRead
  useEffect(() => {
    if (unread) read()
  }, [unread, read])

  if (detail.isPending) return <Spinner className="m-6 flex" />
  if (detail.isError || !conversation) {
    return <ErrorMessage className="m-6">{describeError(detail.error)}</ErrorMessage>
  }

  const closed = conversation.status === 'closed'
  const toggleStatus = () =>
    setStatus
      .mutateAsync(closed ? 'open' : 'closed')
      .then(() => toast({ message: closed ? 'Conversa reaberta.' : 'Conversa encerrada.' }))
      .catch((exception: unknown) => toast({ tone: 'error', message: describeError(exception) }))

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-rule px-4 py-3">
        <Link
          to={`/conversas${location.search}`}
          className="-ml-1 rounded-md p-1 text-graphite hover:bg-ink/5 md:hidden"
        >
          <ChevronLeft className="size-5" aria-hidden />
          <span className="sr-only">Voltar para a lista</span>
        </Link>
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-semibold">{displayName(conversation)}</h2>
          <p className="truncate text-[13px] text-graphite">
            {CHANNEL_LABELS[conversation.channel]}. {formatPhone(conversation.contact_external_id)}
            {conversation.customer && (
              <>
                {'. '}
                <Link to={`/clientes/${conversation.customer.id}`} className="text-brand-fg hover:underline">
                  Ver ficha
                </Link>
              </>
            )}
          </p>
        </div>
        {closed && <Pill className="bg-ink/5 text-graphite">Encerrada</Pill>}
        {can('conversations.reply') && (
          <Button variant="secondary" size="sm" disabled={setStatus.isPending} onClick={() => void toggleStatus()}>
            {closed ? 'Reabrir' : 'Encerrar'}
          </Button>
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto bg-paper px-4 py-4">
        {detail.data.has_older && (
          <p className="mb-3 text-center text-[12px] text-graphite">Mostrando as 50 mensagens mais recentes.</p>
        )}
        {messages.length === 0 ? (
          <p className="text-center text-sm text-graphite">Nenhuma mensagem ainda.</p>
        ) : (
          <ol className="grid gap-2">
            {messages.map((message, index) => {
              const day = dayOf(message.created_at, tenant.timezone)
              const newDay = index === 0 || dayOf(messages[index - 1].created_at, tenant.timezone) !== day
              return (
                <li key={message.id} className="grid gap-2">
                  {newDay && (
                    <p className="my-2 text-center text-[12px] font-medium text-graphite">
                      {capitalize(formatDayLong(day))}
                    </p>
                  )}
                  <Bubble message={message} timeZone={tenant.timezone} />
                </li>
              )
            })}
          </ol>
        )}
        {/* Remontado a cada mensagem nova (key), rola a conversa até ela. */}
        <div key={lastMessageId} ref={(node) => node?.scrollIntoView({ block: 'end' })} />
      </div>

      {can('conversations.reply') && <Composer id={id} />}
    </div>
  )
}

const DELIVERY: Partial<Record<ChatMessage['status'], { label: string; icon: typeof Clock; className?: string }>> = {
  queued: { label: 'Enviando', icon: Clock },
  sent: { label: 'Enviada', icon: CheckCheck },
  failed: { label: 'Não enviada', icon: CircleAlert, className: 'text-danger' },
  undeliverable: { label: 'Não entregue: o canal não tem envio configurado', icon: CircleAlert, className: 'text-danger' },
}

function Bubble({ message, timeZone }: { message: ChatMessage; timeZone: string }) {
  const outbound = message.direction === 'outbound'
  const delivery = outbound ? DELIVERY[message.status] : undefined
  const author = message.kind === 'staff_reply' ? message.author_name : outbound ? 'Automático' : null

  return (
    <div className={cn('flex', outbound ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'max-w-[min(32rem,85%)] rounded-lg px-3 py-2 text-sm',
          outbound ? 'bg-brand-soft text-ink' : 'border border-rule bg-surface',
        )}
      >
        {author && <p className="mb-0.5 text-[12px] font-medium text-graphite">{author}</p>}
        <p className="whitespace-pre-line [overflow-wrap:anywhere]">{message.text}</p>
        <p className="mt-1 flex items-center justify-end gap-1 text-[11px] text-graphite tabular-nums">
          {formatTime(message.created_at, timeZone)}
          {delivery && (
            <span className={cn('inline-flex items-center', delivery.className)} title={delivery.label}>
              <delivery.icon className="size-3.5" aria-hidden />
              <span className="sr-only">{delivery.label}</span>
            </span>
          )}
        </p>
      </div>
    </div>
  )
}

/** Campo de resposta: Enter envia, Shift+Enter quebra a linha. */
function Composer({ id }: { id: string }) {
  const toast = useToast()
  const reply = useReply(id)
  const [text, setText] = useState('')

  const send = () => {
    const message = text.trim()
    if (!message || reply.isPending) return
    reply.mutate(message, {
      onSuccess: () => setText(''),
      onError: (exception) => toast({ tone: 'error', message: describeError(exception) }),
    })
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      send()
    }
  }

  return (
    <form
      className="flex items-end gap-2 border-t border-rule bg-surface px-4 py-3"
      onSubmit={(event) => {
        event.preventDefault()
        send()
      }}
    >
      <Textarea
        aria-label="Mensagem"
        placeholder="Escreva uma resposta"
        rows={1}
        maxLength={4000}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        className="max-h-40 min-h-9 flex-1 resize-none"
      />
      <Button type="submit" disabled={!text.trim() || reply.isPending}>
        <Send aria-hidden />
        <span className="sr-only sm:not-sr-only">Enviar</span>
      </Button>
    </form>
  )
}
