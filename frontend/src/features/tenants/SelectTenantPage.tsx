import { Building2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'
import { useTenant } from '@/lib/tenant'
import type { Role } from '@/lib/types'

export const ROLE_LABELS: Record<Role, string> = {
  owner: 'Proprietário',
  admin: 'Administrador',
  staff: 'Equipe',
}

export function SelectTenantPage() {
  const { state, logout } = useAuth()
  const { memberships, select } = useTenant()

  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="w-full max-w-md">
        <p className="text-[15px] font-semibold tracking-tight text-brand-fg">AtendePro</p>
        {memberships.length === 0 ? (
          <>
            <h1 className="mt-6 text-2xl font-semibold tracking-tight">Nenhuma empresa vinculada</h1>
            <p className="mt-2 text-sm text-graphite">
              A conta {state.me?.email} ainda não tem acesso a nenhuma empresa. Peça ao responsável pela empresa para
              liberar o seu acesso.
            </p>
          </>
        ) : (
          <>
            <h1 className="mt-6 text-2xl font-semibold tracking-tight">Escolha a empresa</h1>
            <p className="mt-1 text-sm text-graphite">Você pode trocar depois, pelo menu lateral.</p>
            <ul className="mt-6 divide-y divide-rule overflow-hidden rounded-lg border border-rule bg-surface">
              {memberships.map((membership) => (
                <li key={membership.tenant_id}>
                  <button
                    type="button"
                    onClick={() => select(membership.tenant_id)}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-paper"
                  >
                    <Building2 className="size-5 shrink-0 text-graphite" aria-hidden />
                    <span className="flex-1">
                      <span className="block font-medium">{membership.tenant_name}</span>
                      <span className="block text-[13px] text-graphite">{ROLE_LABELS[membership.role]}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        <Button variant="ghost" className="mt-6 -ml-3" onClick={() => void logout()}>
          Sair
        </Button>
      </div>
    </main>
  )
}
