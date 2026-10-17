/** Rótulos e descrições dos papéis (os códigos de permissão vêm do backend em `/me/`). */
import type { Role } from './types'

export const ROLE_LABELS: Record<Role, string> = {
  owner: 'Proprietário',
  admin: 'Administrador',
  staff: 'Equipe',
}

export const ROLE_HINTS: Record<Role, string> = {
  owner: 'Tudo, inclusive dar e tirar acesso de outros proprietários.',
  admin: 'Agenda, clientes, configurações e a equipe (menos proprietários).',
  staff: 'Agenda, clientes, orçamentos e ordens de serviço. Não altera configurações.',
}
