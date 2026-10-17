import type { ComponentType } from 'react'
import { Navigate, Outlet, createBrowserRouter } from 'react-router'

import { RouteError } from '@/app/RouteError'
import { FullPageSpinner } from '@/components/ui/feedback'
import { LoginPage } from '@/features/auth/LoginPage'
import { AppShell } from '@/features/layout/AppShell'
import { SelectTenantPage } from '@/features/tenants/SelectTenantPage'
import { useAuth } from '@/lib/auth'
import { useTenant } from '@/lib/tenant'

function RequireAnonymous() {
  const { state } = useAuth()
  if (state.status === 'loading') return <FullPageSpinner />
  return state.status === 'authenticated' ? <Navigate to="/" replace /> : <Outlet />
}

function RequireAuth() {
  const { state } = useAuth()
  if (state.status === 'loading') return <FullPageSpinner />
  return state.status === 'anonymous' ? <Navigate to="/entrar" replace /> : <Outlet />
}

/** Without a chosen company there is nothing to show but the chooser. */
function RequireTenant() {
  const { membership, tenant } = useTenant()
  if (!membership) return <SelectTenantPage />
  if (!tenant) return <FullPageSpinner />
  return <Outlet />
}

type SettingsModule = typeof import('@/features/settings/routes')

/** Settings screens share one lazily loaded chunk. */
function settings(pick: (module: SettingsModule) => ComponentType) {
  return async () => ({ Component: pick(await import('@/features/settings/routes')) })
}

type DocumentsModule = typeof import('@/features/documents/routes')

/** Quotes and work orders share one lazily loaded chunk. */
function documents(pick: (module: DocumentsModule) => ComponentType) {
  return async () => ({ Component: pick(await import('@/features/documents/routes')) })
}

type CustomersModule = typeof import('@/features/customers/routes')

function customers(pick: (module: CustomersModule) => ComponentType) {
  return async () => ({ Component: pick(await import('@/features/customers/routes')) })
}

export const router = createBrowserRouter([
  {
    // One error screen for every route below, instead of a blank page.
    errorElement: <RouteError />,
    children: [
      {
        // Works logged in or not: accepting logs in as the invited person.
        path: '/convite/:token',
        lazy: async () => ({ Component: (await import('@/features/auth/AcceptInvitationPage')).AcceptInvitationPage }),
      },
      {
        element: <RequireAnonymous />,
        children: [{ path: '/entrar', element: <LoginPage /> }],
      },
      {
        element: <RequireAuth />,
        children: [
          {
            element: <RequireTenant />,
            children: [
              {
                element: <AppShell />,
                children: [
                  { index: true, element: <Navigate to="/agenda" replace /> },
                  // Loaded on demand: the login screen doesn't pay for the agenda code.
                  {
                    path: '/agenda',
                    lazy: async () => ({ Component: (await import('@/features/agenda/AgendaPage')).AgendaPage }),
                  },
                  {
                    path: '/clientes',
                    lazy: customers((m) => m.CustomersRoute),
                  },
                  {
                    path: '/clientes/:customerId',
                    lazy: customers((m) => m.CustomerRoute),
                  },
                  { path: '/orcamentos', lazy: documents((m) => m.QuotesRoute) },
                  { path: '/orcamentos/novo', lazy: documents((m) => m.NewQuoteRoute) },
                  { path: '/orcamentos/:quoteId', lazy: documents((m) => m.QuoteRoute) },
                  { path: '/ordens', lazy: documents((m) => m.WorkOrdersRoute) },
                  { path: '/ordens/nova', lazy: documents((m) => m.NewWorkOrderRoute) },
                  { path: '/ordens/:workOrderId', lazy: documents((m) => m.WorkOrderRoute) },
                  {
                    path: '/configuracoes',
                    lazy: settings((m) => m.SettingsLayout),
                    children: [
                      { index: true, lazy: settings((m) => m.SettingsIndex) },
                      { path: 'servicos', lazy: settings((m) => m.ServicesRoute) },
                      { path: 'profissionais', lazy: settings((m) => m.ProfessionalsRoute) },
                      { path: 'profissionais/:professionalId', lazy: settings((m) => m.ProfessionalRoute) },
                      { path: 'bloqueios', lazy: settings((m) => m.TimeOffRoute) },
                      { path: 'equipe', lazy: settings((m) => m.TeamRoute) },
                      { path: 'empresa', lazy: settings((m) => m.CompanyRoute) },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
])
