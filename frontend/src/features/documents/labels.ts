import type { QuoteStatus, WorkOrderStatus } from '@/lib/types'

// Mesmos rótulos de quotes.models.QuoteStatus e work_orders.models.WorkOrderStatus.
export const QUOTE_STATUS: Record<QuoteStatus, { label: string; pill: string }> = {
  draft: { label: 'Rascunho', pill: 'bg-ink/5 text-graphite' },
  sent: { label: 'Enviado', pill: 'bg-brand-soft text-brand-fg' },
  approved: { label: 'Aprovado', pill: 'bg-confirmed-soft text-confirmed' },
  rejected: { label: 'Recusado', pill: 'bg-danger-soft text-danger' },
  converted: { label: 'Virou OS', pill: 'bg-ink/5 text-graphite' },
}

export const WORK_ORDER_STATUS: Record<WorkOrderStatus, { label: string; pill: string }> = {
  open: { label: 'Aberta', pill: 'bg-brand-soft text-brand-fg' },
  in_progress: { label: 'Em execução', pill: 'bg-warn-soft text-warn' },
  on_hold: { label: 'Pausada', pill: 'bg-ink/5 text-graphite' },
  completed: { label: 'Concluída', pill: 'bg-confirmed-soft text-confirmed' },
  cancelled: { label: 'Cancelada', pill: 'bg-ink/5 text-graphite line-through' },
}
