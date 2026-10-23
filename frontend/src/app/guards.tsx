import { Navigate, Outlet, useLocation } from 'react-router'

import { FullPageSpinner } from '@/components/ui/feedback'
import { SelectTenantPage } from '@/features/tenants/SelectTenantPage'
import { useAuth } from '@/lib/auth'
import { useTenant } from '@/lib/tenant'

/** Depois de entrar, volta para a página que pediu o login (`state.from`, ex.: o link de
 * confirmação de e-mail) ou vai para o painel. */
export function RequireAnonymous() {
  const { state } = useAuth()
  const location = useLocation()
  if (state.status === 'loading') return <FullPageSpinner />
  const from = (location.state as { from?: unknown } | null)?.from
  const next = typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') ? from : '/'
  return state.status === 'authenticated' ? <Navigate to={next} replace /> : <Outlet />
}

export function RequireAuth() {
  const { state } = useAuth()
  if (state.status === 'loading') return <FullPageSpinner />
  return state.status === 'anonymous' ? <Navigate to="/entrar" replace /> : <Outlet />
}

/** Sem empresa escolhida, a única tela possível é a de escolha. */
export function RequireTenant() {
  const { membership, tenant } = useTenant()
  if (!membership) return <SelectTenantPage />
  if (!tenant) return <FullPageSpinner />
  return <Outlet />
}

/** Página inicial: quem tem um técnico ligado ao acesso abre nas visitas do dia; os demais, na agenda. */
export function HomeRedirect() {
  const { membership } = useTenant()
  return <Navigate to={membership?.professional_id ? '/hoje' : '/agenda'} replace />
}
