import { Check, CheckCheck, UserX, X, type LucideIcon } from 'lucide-react'

import type { AppointmentStatus } from '@/lib/types'

export const STATUS_LABELS: Record<AppointmentStatus, string> = {
  scheduled: 'Agendado',
  confirmed: 'Confirmado',
  completed: 'Concluído',
  cancelled: 'Cancelado',
  no_show: 'Não compareceu',
}

/** Estilos dos blocos na grade: a faixa à esquerda leva a cor da situação. */
export const STATUS_STYLES: Record<AppointmentStatus, string> = {
  scheduled: 'bg-surface border-rule-strong before:bg-brand-fg',
  confirmed: 'bg-confirmed-soft border-confirmed/30 before:bg-confirmed',
  completed: 'bg-paper border-rule text-graphite before:bg-graphite/50',
  no_show: 'bg-warn-soft border-warn/30 before:bg-warn',
  cancelled: 'bg-paper border-rule text-graphite line-through before:bg-rule-strong',
}

export const PILL_STYLES: Record<AppointmentStatus, string> = {
  scheduled: 'bg-brand-soft text-brand-fg',
  confirmed: 'bg-confirmed-soft text-confirmed',
  completed: 'bg-ink/5 text-graphite',
  no_show: 'bg-warn-soft text-warn',
  cancelled: 'bg-ink/5 text-graphite',
}

/** Agendado ou confirmado: o horário ainda pode mudar de situação. */
export function isOpen(status: AppointmentStatus) {
  return status === 'scheduled' || status === 'confirmed'
}

/** Ícones nos blocos, para a situação nunca depender só da cor. */
export const STATUS_ICONS: Partial<Record<AppointmentStatus, LucideIcon>> = {
  confirmed: Check,
  completed: CheckCheck,
  no_show: UserX,
  cancelled: X,
}
