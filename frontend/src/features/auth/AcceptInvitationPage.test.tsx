import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'

import { AuthProvider } from '@/lib/auth'
import { TenantProvider } from '@/lib/tenant'

import { AcceptInvitationPage } from './AcceptInvitationPage'

const respond = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const preview = (hasAccount: boolean, unconfirmedAccount = false) => ({
  tenant_name: 'Barbearia Demo',
  email: 'nova@example.com',
  role: 'staff',
  has_account: hasAccount,
  unconfirmed_account: unconfirmedAccount,
  expires_at: '2026-10-24T12:00:00Z',
})

const me = {
  id: 'u1',
  email: 'nova@example.com',
  full_name: 'Nova',
  memberships: [{ tenant_id: 't1', tenant_name: 'Barbearia Demo', tenant_slug: 'demo', role: 'staff', permissions: [] }],
}

function renderPage(fetchMock: ReturnType<typeof vi.fn>, entry = '/convite/abc') {
  vi.stubGlobal('fetch', fetchMock)
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <TenantProvider>
          <MemoryRouter initialEntries={[entry]}>
            <Routes>
              <Route path="/convite/:token" element={<AcceptInvitationPage />} />
              <Route path="/agenda" element={<p>Agenda aberta</p>} />
            </Routes>
          </MemoryRouter>
        </TenantProvider>
      </AuthProvider>
    </QueryClientProvider>,
  )
}

describe('AcceptInvitationPage', () => {
  it('creates the account with the e-mail proof, logs in and opens the agenda', async () => {
    const accepted = vi.fn()
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/invitations/abc/?e=prova')) return respond(200, preview(false))
      if (url.endsWith('/auth/invitations/abc/accept/')) {
        accepted(JSON.parse(String(init?.body)))
        return respond(200, { access: 'token', tenant_id: 't1' })
      }
      if (url.endsWith('/me/')) return respond(200, me)
      if (url.endsWith('/tenant/')) return respond(200, { id: 't1', name: 'Barbearia Demo', settings: {} })
      return respond(401, {}) // no session on load
    })
    renderPage(fetchMock, '/convite/abc?e=prova')

    expect(await screen.findByRole('heading', { name: 'Entrar em Barbearia Demo' })).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Seu nome'), 'Nova Pessoa')
    await userEvent.type(screen.getByLabelText('Crie uma senha'), 's3nha-forte!')
    await userEvent.type(screen.getByLabelText('Repita a senha'), 'outra')
    await userEvent.click(screen.getByRole('button', { name: 'Criar acesso e entrar' }))
    expect(screen.getByText('As senhas não conferem.')).toBeInTheDocument()
    expect(accepted).not.toHaveBeenCalled()

    await userEvent.clear(screen.getByLabelText('Repita a senha'))
    await userEvent.type(screen.getByLabelText('Repita a senha'), 's3nha-forte!')
    await userEvent.click(screen.getByRole('button', { name: 'Criar acesso e entrar' }))

    expect(await screen.findByText('Agenda aberta')).toBeInTheDocument()
    expect(accepted).toHaveBeenCalledWith({ full_name: 'Nova Pessoa', password: 's3nha-forte!', email_proof: 'prova' })
  })

  it('asks an existing account only for its password and shows the server error', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/auth/invitations/abc/')) return respond(200, preview(true))
      if (url.endsWith('/accept/')) return respond(400, { password: ['Senha incorreta.'] })
      return respond(401, {})
    })
    renderPage(fetchMock)

    await userEvent.type(await screen.findByLabelText('Sua senha'), 'errada')
    expect(screen.queryByLabelText('Seu nome')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Aceitar e entrar' }))
    expect(await screen.findByText('Senha incorreta.')).toBeInTheDocument()
  })

  it('lets an unconfirmed account keep its other companies by using its current password', async () => {
    const accepted = vi.fn()
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/invitations/abc/?e=prova')) return respond(200, preview(false, true))
      if (url.endsWith('/accept/')) {
        accepted(JSON.parse(String(init?.body)))
        return respond(200, { access: 'token', tenant_id: 't1' })
      }
      if (url.endsWith('/me/')) return respond(200, me)
      if (url.endsWith('/tenant/')) return respond(200, { id: 't1', name: 'Barbearia Demo', settings: {} })
      return respond(401, {})
    })
    renderPage(fetchMock, '/convite/abc?e=prova')

    expect(await screen.findByText(/Criar uma nova senha desativa os acessos anteriores/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Usar minha senha atual' }))
    expect(screen.queryByLabelText('Seu nome')).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Sua senha'), 'senha-atual!')
    await userEvent.click(screen.getByRole('button', { name: 'Aceitar e entrar' }))

    expect(await screen.findByText('Agenda aberta')).toBeInTheDocument()
    expect(accepted).toHaveBeenCalledWith({ password: 'senha-atual!', email_proof: 'prova' })
  })

  it('explains an expired or used link', async () => {
    renderPage(vi.fn(async (url: string) => (url.endsWith('/auth/invitations/abc/') ? respond(404, {}) : respond(401, {}))))
    expect(await screen.findByRole('heading', { name: 'Convite indisponível' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ir para o login' })).toHaveAttribute('href', '/entrar')
  })
})
