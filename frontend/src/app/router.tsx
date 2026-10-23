import type { ComponentType } from 'react'
import { Navigate, createBrowserRouter } from 'react-router'

import { HomeRedirect, RequireAnonymous, RequireAuth, RequireTenant } from '@/app/guards'
import { RouteError } from '@/app/RouteError'
import { LoginPage } from '@/features/auth/LoginPage'
import { AppShell } from '@/features/layout/AppShell'

type SettingsModule = typeof import('@/features/settings/routes')

/** As telas de configuração dividem um único pacote carregado sob demanda. */
function settings(pick: (module: SettingsModule) => ComponentType) {
  return async () => ({ Component: pick(await import('@/features/settings/routes')) })
}

type DocumentsModule = typeof import('@/features/documents/routes')

/** Orçamentos e ordens de serviço dividem um único pacote carregado sob demanda. */
function documents(pick: (module: DocumentsModule) => ComponentType) {
  return async () => ({ Component: pick(await import('@/features/documents/routes')) })
}

type CustomersModule = typeof import('@/features/customers/routes')

function customers(pick: (module: CustomersModule) => ComponentType) {
  return async () => ({ Component: pick(await import('@/features/customers/routes')) })
}

export const router = createBrowserRouter([
  {
    // Uma tela de erro para todas as rotas abaixo, em vez de uma página em branco.
    errorElement: <RouteError />,
    children: [
      {
        // Página do cliente final (sem login): confirmar ou cancelar a visita pelo link recebido.
        path: '/confirmar/:token',
        lazy: async () => ({
          Component: (await import('@/features/public/ConfirmAppointmentPage')).ConfirmAppointmentPage,
        }),
      },
      {
        // Página do cliente final (sem login): aprovar ou recusar o orçamento pelo link recebido.
        path: '/orcamento/:token',
        lazy: async () => ({
          Component: (await import('@/features/public/QuoteApprovalPage')).QuoteApprovalPage,
        }),
      },
      {
        // Funciona com ou sem login: aceitar o convite entra como a pessoa convidada.
        path: '/convite/:token',
        lazy: async () => ({ Component: (await import('@/features/auth/AcceptInvitationPage')).AcceptInvitationPage }),
      },
      // Links recebidos por e-mail: funcionam com ou sem login.
      {
        path: '/confirmar-email/:token',
        lazy: async () => ({ Component: (await import('@/features/auth/ConfirmEmailPage')).ConfirmEmailPage }),
      },
      {
        path: '/esqueci-senha',
        lazy: async () => ({ Component: (await import('@/features/auth/PasswordPages')).ForgotPasswordPage }),
      },
      {
        path: '/redefinir-senha/:token',
        lazy: async () => ({ Component: (await import('@/features/auth/PasswordPages')).ResetPasswordPage }),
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
                  { index: true, element: <HomeRedirect /> },
                  {
                    path: '/hoje',
                    lazy: async () => ({ Component: (await import('@/features/today/TodayPage')).TodayPage }),
                  },
                  // Carregada sob demanda: a tela de login não paga pelo código da agenda.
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
                  {
                    // `:conversationId` opcional: sem ele, só a lista (no celular) ou o aviso para escolher.
                    path: '/conversas/:conversationId?',
                    lazy: async () => ({ Component: (await import('@/features/conversations/routes')).ConversationsRoute }),
                  },
                  {
                    path: '/confirmacoes',
                    lazy: async () => ({ Component: (await import('@/features/agenda/routes')).ConfirmationsRoute }),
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
                      { path: 'tecnicos', lazy: settings((m) => m.ProfessionalsRoute) },
                      { path: 'tecnicos/:professionalId', lazy: settings((m) => m.ProfessionalRoute) },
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
