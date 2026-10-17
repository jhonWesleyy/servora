/**
 * Vocabulário por segmento. A API e o código dizem sempre "customer",
 * "professional", "appointment"; as telas usam as palavras de cada negócio.
 * Inclua um segmento aqui quando chegar a primeira empresa dele; o que faltar
 * usa os termos genéricos.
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

/** Vocabulário do segmento, completando com os termos genéricos. */
export function termsFor(niche: Niche | undefined): Terms {
  return { ...generic, ...(niche ? byNiche[niche] : undefined) }
}
