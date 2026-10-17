import { Navigate, NavLink, Outlet } from 'react-router'

import { NoAccess } from '@/components/RequirePermission'
import { useCurrentTenant, useTenant } from '@/lib/tenant'
import { cn } from '@/lib/utils'

/** Settings tabs and who may see them (the API enforces the same codes). */
export function useSettingsTabs() {
  const { can } = useTenant()
  const { terms } = useCurrentTenant()
  return [
    { to: 'servicos', label: 'Serviços', allowed: can('scheduling.configure') },
    { to: 'profissionais', label: terms.professionals, allowed: can('scheduling.configure') },
    { to: 'bloqueios', label: 'Folgas e bloqueios', allowed: can('scheduling.manage') },
    { to: 'equipe', label: 'Equipe', allowed: can('members.view') },
    { to: 'empresa', label: 'Empresa', allowed: can('tenant.manage') },
  ].filter((tab) => tab.allowed)
}

export function SettingsLayout() {
  const tabs = useSettingsTabs()
  return (
    <div className="px-4 py-5 md:px-8 md:py-7">
      <h1 className="text-2xl font-semibold tracking-tight md:text-[28px]">Configurações</h1>
      <nav aria-label="Seções de configuração" className="mt-4 -mx-4 overflow-x-auto border-b border-rule px-4 md:mx-0 md:px-0">
        <ul className="flex gap-1">
          {tabs.map((tab) => (
            <li key={tab.to}>
              <NavLink
                to={tab.to}
                className={({ isActive }) =>
                  cn(
                    '-mb-px block border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap',
                    isActive ? 'border-brand-fg text-ink' : 'border-transparent text-graphite hover:text-ink',
                  )
                }
              >
                {tab.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <div className="mt-6 max-w-4xl">
        <Outlet />
      </div>
    </div>
  )
}

/** /configuracoes → the first section this user can open. */
export function SettingsIndex() {
  const tabs = useSettingsTabs()
  return tabs.length ? <Navigate to={tabs[0].to} replace /> : <NoAccess />
}
