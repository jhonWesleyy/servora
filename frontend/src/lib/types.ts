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
