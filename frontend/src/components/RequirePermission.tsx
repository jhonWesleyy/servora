import type { ReactNode } from 'react'

import { useTenant } from '@/lib/tenant'
import { EmptyState } from '@/components/ui/feedback'

/** Guarda de rota só para a interface; a API confere o mesmo código de permissão em toda chamada. */
export function RequirePermission({ permission, children }: { permission: string; children: ReactNode }) {
  const { can } = useTenant()
  return can(permission) ? children : <NoAccess />
}

/** Aviso de acesso negado, no lugar da tela que o papel não pode abrir. */
export function NoAccess() {
  return (
    <EmptyState>
      Seu papel nesta empresa não permite abrir esta tela. Fale com o proprietário ou um administrador.
    </EmptyState>
  )
}
