/**
 * Niche vocabulary. The API and code always say "customer", "professional",
 * "appointment"; the screens use each business's own words. Add a niche here
 * when its first tenant arrives; missing words fall back to the generic ones.
 */
import type { Niche } from './types'

export interface Terms {
  customer: string
  customers: string
  professional: string
  professionals: string
  appointment: string
  appointments: string
  newAppointment: string
}

const generic: Terms = {
  customer: 'Cliente',
  customers: 'Clientes',
  professional: 'Profissional',
  professionals: 'Profissionais',
  appointment: 'Agendamento',
  appointments: 'Agendamentos',
  newAppointment: 'Novo agendamento',
}

const byNiche: Partial<Record<Niche, Partial<Terms>>> = {
  barbershop: {
    professional: 'Barbeiro',
    professionals: 'Barbeiros',
    appointment: 'Horário',
    appointments: 'Horários',
    newAppointment: 'Novo horário',
  },
}

export function termsFor(niche: Niche | undefined): Terms {
  return { ...generic, ...(niche ? byNiche[niche] : undefined) }
}
