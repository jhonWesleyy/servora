// Shapes returned by the Django Core API (/api/v1/). Keep in sync with the serializers.

export type Role = 'owner' | 'admin' | 'staff'

export type Niche =
  | 'barbershop'
  | 'clinic'
  | 'salon'
  | 'aesthetics'
  | 'workshop'
  | 'consulting'
  | 'school'
  | 'other'

export interface Membership {
  tenant_id: string
  tenant_name: string
  tenant_slug: string
  role: Role
  /** Permission codes for this role (e.g. "scheduling.configure"); the API still checks every call. */
  permissions: string[]
}

export interface Me {
  id: string
  email: string
  full_name: string
  memberships: Membership[]
}

/** A login with access to the current tenant (GET /members/). */
export interface Member {
  id: string
  email: string
  full_name: string
  role: Role
  is_active: boolean
  /** The professional this login is linked to, if any. */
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

/** Public preview of an invitation link (no login needed). */
export interface InvitationPreview {
  tenant_name: string
  email: string
  role: Role
  /** The e-mail already has an AtendePro account: accepting asks for its password. */
  has_account: boolean
  expires_at: string
}

export interface Tenant {
  id: string
  name: string
  slug: string
  niche: Niche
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
  starts_at: string
  ends_at: string
  status: AppointmentStatus
  price: string
  notes: string
  confirmed_at: string | null
  cancelled_at: string | null
  cancellation_reason: string
}

export interface Slot {
  professional: string
  starts_at: string
  ends_at: string
}

export type CustomerStatus = 'lead' | 'active' | 'inactive'
export type CustomerSource = 'manual' | 'walk_in' | 'whatsapp' | 'instagram' | 'referral' | 'other'
export type ConsentChannel = 'whatsapp' | 'instagram' | 'email' | 'sms'

/** Current LGPD consent for one channel; no row means no consent. */
export interface Consent {
  channel: ConsentChannel
  granted: boolean
  source: string
  updated_at: string
}

export interface Customer {
  id: string
  full_name: string
  /** Digits with country code, or "" */
  phone: string
  email: string
  birth_date: string | null
  status: CustomerStatus
  source: CustomerSource
  notes: string
  tags: string[]
  consents: Consent[]
  /** Start of the latest completed appointment (null on create/update responses). */
  last_visit_at: string | null
  /** Start of the next scheduled/confirmed appointment. */
  next_appointment_at: string | null
  created_at: string
  updated_at: string
}

/** Weekly shift. `weekday` is Monday=0 … Sunday=6 (Python's convention); times are "HH:MM:SS". */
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

/** A priced line on a quote or work order; `total` is computed by the API. */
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
  /** Sent and past `valid_until`: can't be approved until revised. */
  is_expired: boolean
  sent_at: string | null
  decided_at: string | null
  rejection_reason: string
  work_order: string | null
  work_order_number: number | null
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
