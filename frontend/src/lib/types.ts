// Formatos devolvidos pela API do Django Core (/api/v1/). Manter em sincronia com os serializers.

export type Role = 'owner' | 'admin' | 'staff'

/** Ramo de serviço técnico da empresa (ADR 0008). Não muda os textos das telas. */
export type Segment =
  | 'hvac'
  | 'appliance_repair'
  | 'pest_control'
  | 'maintenance'
  | 'electrical'
  | 'plumbing'
  | 'other'

export interface Membership {
  tenant_id: string
  tenant_name: string
  tenant_slug: string
  role: Role
  /** Códigos de permissão do papel (ex.: "scheduling.configure"); a API confere em toda chamada. */
  permissions: string[]
  /** Técnico ativo ligado a este acesso: a tela "Hoje" abre nas visitas dele. */
  professional_id: string | null
}

export interface Me {
  id: string
  email: string
  full_name: string
  /** False para quem entrou por um link de convite copiado e ainda não confirmou o e-mail. */
  email_confirmed: boolean
  memberships: Membership[]
}

/** Um login com acesso à empresa atual (GET /members/). */
export interface Member {
  id: string
  email: string
  full_name: string
  role: Role
  is_active: boolean
  /** O profissional ligado a este login, se houver. */
  professional: { id: string; name: string } | null
  created_at: string
}

export interface Invitation {
  id: string
  email: string
  role: Role
  status: 'pending' | 'expired'
  invited_by: string
  expires_at: string
  created_at: string
}

/** Prévia pública de um link de convite (sem login). */
export interface InvitationPreview {
  tenant_name: string
  email: string
  role: Role
  /** O e-mail já tem conta no AtendePro: o aceite pede a senha dela (a não ser que a conta não
   * esteja confirmada e o link tenha vindo do e-mail, quando o dono do endereço cria a senha). */
  has_account: boolean
  /** Conta não confirmada aberta pelo link do e-mail: dá para entrar com a senha atual (mantém os
   * outros acessos) ou criar uma nova (retoma a conta e desativa os acessos anteriores). */
  unconfirmed_account: boolean
  expires_at: string
}

export interface Tenant {
  id: string
  name: string
  slug: string
  segment: Segment
  timezone: string
  settings: { accent_color?: string; [key: string]: unknown }
}

export interface Page<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

export interface Service {
  id: string
  name: string
  description: string
  duration_minutes: number
  price: string
  is_active: boolean
}

export interface Professional {
  id: string
  name: string
  membership: string | null
  services: string[]
  is_active: boolean
}

export type AppointmentStatus = 'scheduled' | 'confirmed' | 'completed' | 'cancelled' | 'no_show'

export interface Appointment {
  id: string
  customer: string
  customer_name: string
  customer_phone: string
  professional: string
  professional_name: string
  service: string
  service_name: string
  /** Onde o técnico vai (null em visitas sem endereço cadastrado). */
  address: string | null
  address_summary: string | null
  /** Ponto de referência e instruções de acesso do endereço. */
  address_reference: string | null
  /** A OS que esta visita executa, se houver. */
  work_order: string | null
  work_order_number: number | null
  starts_at: string
  ends_at: string
  status: AppointmentStatus
  price: string
  notes: string
  confirmed_at: string | null
  cancelled_at: string | null
  cancellation_reason: string
  /** Quando a automação pediu a confirmação ao cliente (null se ainda não pediu). */
  confirmation_requested_at: string | null
  /** Andamento em campo (tela "Hoje"): o técnico saiu para o local e começou o serviço. */
  en_route_at: string | null
  started_at: string | null
}

/** Horário na tela "Confirmações", com o link público que o cliente usa para responder. */
export interface ConfirmationRow extends Appointment {
  confirmation_url: string
}

/** O que a página pública do link mostra (sem dados sensíveis do cliente). */
export interface PublicAppointment {
  business_name: string
  customer_first_name: string
  service: string
  professional: string
  starts_at: string
  ends_at: string
  timezone: string
  status: AppointmentStatus
  can_respond: boolean
}

export interface Slot {
  professional: string
  starts_at: string
  ends_at: string
}

export type CustomerStatus = 'lead' | 'active' | 'inactive'
export type CustomerSource = 'manual' | 'walk_in' | 'phone' | 'whatsapp' | 'google' | 'instagram' | 'referral' | 'other'
export type ConsentChannel = 'whatsapp' | 'instagram' | 'email' | 'sms'

/** Consentimento atual (LGPD) para um canal; sem registro significa sem consentimento. */
export interface Consent {
  channel: ConsentChannel
  granted: boolean
  source: string
  updated_at: string
}

export interface Customer {
  id: string
  full_name: string
  /** Dígitos com código do país, ou "" */
  phone: string
  email: string
  birth_date: string | null
  status: CustomerStatus
  source: CustomerSource
  notes: string
  tags: string[]
  consents: Consent[]
  /** Início do último horário concluído (null nas respostas de criação/edição). */
  last_visit_at: string | null
  /** Início do próximo horário agendado ou confirmado. */
  next_appointment_at: string | null
  created_at: string
  updated_at: string
}

/** Local de atendimento do cliente. Nunca é apagado: visitas e documentos apontam para ele. */
export interface Address {
  id: string
  customer: string
  /** Ex.: Casa, Loja. */
  label: string
  /** CEP só com dígitos, ou "". */
  postal_code: string
  street: string
  number: string
  complement: string
  neighborhood: string
  city: string
  state: string
  /** Ponto de referência e instruções de acesso (portaria, vaga, chave). */
  reference: string
  /** No máximo um por cliente, sempre ativo: o padrão de visitas e documentos. */
  is_primary: boolean
  is_active: boolean
  /** Endereço numa linha, montado pela API. */
  summary: string
  created_at: string
  updated_at: string
}

/** Expediente semanal. `weekday` vai de segunda=0 a domingo=6 (convenção do Python); horas em "HH:MM:SS". */
export interface WorkingHours {
  id: string
  professional: string
  weekday: number
  start_time: string
  end_time: string
}

export interface TimeOff {
  id: string
  professional: string
  starts_at: string
  ends_at: string
  reason: string
}

/** Linha com preço num orçamento ou OS; o `total` é calculado pela API. */
export interface LineItem {
  id?: string
  service: string | null
  description: string
  quantity: string
  unit_price: string
  total?: string
}

interface PricedDocument {
  id: string
  number: number
  customer: string
  customer_name: string
  customer_phone: string
  address: string | null
  address_summary: string | null
  notes: string
  items: LineItem[]
  subtotal: string
  discount: string
  total: string
  created_at: string
  updated_at: string
}

export type QuoteStatus = 'draft' | 'sent' | 'approved' | 'rejected' | 'converted'

export interface Quote extends PricedDocument {
  status: QuoteStatus
  valid_until: string | null
  /** Enviado e com `valid_until` vencido: não pode ser aprovado sem revisão. */
  is_expired: boolean
  sent_at: string | null
  decided_at: string | null
  rejection_reason: string
  work_order: string | null
  work_order_number: number | null
  /** Link para o cliente aprovar ou recusar sozinho; só existe enquanto o orçamento está enviado. */
  approval_url: string | null
}

/** O orçamento como o cliente o vê no link de aprovação (`/public/quotes/<token>/`). */
export interface PublicQuote {
  business_name: string
  customer_first_name: string
  number: number
  items: { description: string; quantity: string; unit_price: string; total: string }[]
  subtotal: string
  discount: string
  total: string
  valid_until: string | null
  notes: string
  /** Aprovado e convertido em OS aparecem os dois como `approved`; um orçamento revisado invalida o link. */
  status: 'sent' | 'approved' | 'rejected'
  is_expired: boolean
  decided_at: string | null
  can_respond: boolean
}

export type WorkOrderStatus = 'open' | 'in_progress' | 'on_hold' | 'completed' | 'cancelled'

export interface WorkOrder extends PricedDocument {
  status: WorkOrderStatus
  quote: string | null
  quote_number: number | null
  assigned_to: string | null
  assigned_to_name: string | null
  scheduled_for: string | null
  started_at: string | null
  completed_at: string | null
  cancelled_at: string | null
  history: { from_status: string; to_status: WorkOrderStatus; note: string; actor: string | null; created_at: string }[]
}

/** Conversa do chat interno (dona: serviço de Mensagens; `customer` vem do Core). */
export interface Conversation {
  id: string
  channel: 'generic' | 'whatsapp' | 'instagram'
  channel_account_name: string
  contact_external_id: string
  contact_name: string | null
  customer_id: string | null
  /** Cliente cadastrado desta empresa ligado à conversa, se houver. */
  customer: { id: string; name: string } | null
  status: 'open' | 'handoff' | 'closed'
  last_message_at: string | null
  last_message_text?: string | null
  last_message_direction?: 'inbound' | 'outbound' | null
  unread: boolean
}

export interface ChatMessage {
  id: string
  direction: 'inbound' | 'outbound'
  text: string | null
  /** Saídas automáticas têm tipo (ex.: pedido de confirmação); as da equipe, `staff_reply`. */
  kind: string | null
  status: 'received' | 'queued' | 'sent' | 'failed' | 'undeliverable'
  author_name: string | null
  created_at: string
  sent_at: string | null
}

export interface ConversationDetail {
  conversation: Conversation
  messages: ChatMessage[]
  has_older: boolean
}
