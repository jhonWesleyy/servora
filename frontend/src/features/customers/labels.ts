import { z } from 'zod'

import type { ConsentChannel, CustomerSource, CustomerStatus } from '@/lib/types'

// Mesmos rótulos das opções em crm.models.
export const STATUS_LABELS: Record<CustomerStatus, string> = {
  active: 'Cliente',
  lead: 'Lead',
  inactive: 'Inativo',
}

export const STATUS_PILLS: Record<CustomerStatus, string> = {
  active: 'bg-confirmed-soft text-confirmed',
  lead: 'bg-brand-soft text-brand-fg',
  inactive: 'bg-ink/5 text-graphite',
}

export const SOURCE_LABELS: Record<CustomerSource, string> = {
  manual: 'Cadastro manual',
  walk_in: 'Balcão',
  phone: 'Telefone',
  whatsapp: 'WhatsApp',
  google: 'Google',
  instagram: 'Instagram',
  referral: 'Indicação',
  other: 'Outro',
}

export const CHANNEL_LABELS: Record<ConsentChannel, string> = {
  whatsapp: 'WhatsApp',
  sms: 'SMS',
  email: 'E-mail',
  instagram: 'Instagram',
}

/** Campos digitados pelo escritório; a API normaliza o telefone e tem a palavra final. */
export const customerSchema = z.object({
  full_name: z.string().trim().min(2, 'Informe o nome.').max(150),
  phone: z
    .string()
    .trim()
    .refine((value) => value === '' || value.replace(/\D/g, '').length >= 10, 'Telefone com DDD, ex.: (11) 98765-4321.'),
  email: z.union([z.literal(''), z.email('E-mail inválido.')]),
  birth_date: z.string(),
  status: z.enum(['active', 'lead', 'inactive']),
  source: z.enum(['manual', 'walk_in', 'phone', 'whatsapp', 'google', 'instagram', 'referral', 'other']),
  notes: z.string().max(2000),
})
export type CustomerForm = z.infer<typeof customerSchema>
