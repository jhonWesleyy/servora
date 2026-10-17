import type { ReactNode } from 'react'

import { useTenant } from '@/lib/tenant'

/** Route guard for the UI only; the API checks the same permission code on every call. */
export function RequirePermission({ permission, children }: { permission: string; children: ReactNode }) {
  const { can } = useTenant()
  return can(permission) ? children : <NoAccess />
}

export function NoAccess() {
  return (
    <p className="rounded-lg border border-dashed border-rule-strong bg-surface px-4 py-8 text-center text-sm text-graphite">
      Seu papel nesta empresa não permite abrir esta tela. Fale com o proprietário ou um administrador.
    </p>
  )
}
