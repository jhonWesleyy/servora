import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'

import { RequireAnonymous } from '@/app/guards'
import { AuthProvider } from '@/lib/auth'

import { ConfirmEmailPage } from './ConfirmEmailPage'
import { LoginPage } from './LoginPage'
import { ForgotPasswordPage, ResetPasswordPage } from './PasswordPages'

const respond = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const me = { id: 'u1', email: 'ana@example.com', full_name: 'Ana', email_confirmed: true, memberships: [] }

function renderAt(entry: string, fetchMock: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', fetchMock)
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route path="/esqueci-senha" element={<ForgotPasswordPage />} />
            <Route path="/redefinir-senha/:token" element={<ResetPasswordPage />} />
            <Route path="/confirmar-email/:token" element={<ConfirmEmailPage />} />
            <Route element={<RequireAnonymous />}>
              <Route path="/entrar" element={<LoginPage />} />
            </Route>
            <Route path="/" element={<p>Painel aberto</p>} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  )
}

describe('password and e-mail pages', () => {
  it('asks for the reset link without telling whether the account exists', async () => {
    const sent = vi.fn()
    renderAt(
      '/esqueci-senha',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith('/auth/password/forgot/')) {
          sent(JSON.parse(String(init?.body)))
          return respond(202, { detail: 'ok' })
        }
        return respond(401)
      }),
    )
    await userEvent.type(screen.getByLabelText('E-mail'), 'ana@example.com')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar link' }))

    expect(await screen.findByRole('heading', { name: 'Confira seu e-mail' })).toBeInTheDocument()
    expect(screen.getByText(/Se ana@example.com tiver conta/)).toBeInTheDocument()
    expect(sent).toHaveBeenCalledWith({ email: 'ana@example.com' })
  })

  it('sets the new password and signs in', async () => {
    const saved = vi.fn()
    renderAt(
      '/redefinir-senha/tok',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith('/auth/password/reset/tok/') && init?.method === 'POST') {
          saved(JSON.parse(String(init.body)))
          return respond(200, { access: 'token' })
        }
        if (url.endsWith('/auth/password/reset/tok/')) return respond(200, { email: 'ana@example.com' })
        if (url.endsWith('/me/')) return respond(200, me)
        return respond(401)
      }),
    )
    expect(await screen.findByLabelText('E-mail')).toHaveValue('ana@example.com')
    await userEvent.type(screen.getByLabelText('Nova senha'), 'nova-senha-forte!')
    await userEvent.type(screen.getByLabelText('Repita a senha'), 'nova-senha-forte!')
    await userEvent.click(screen.getByRole('button', { name: 'Salvar e entrar' }))

    expect(await screen.findByText('Painel aberto')).toBeInTheDocument()
    expect(saved).toHaveBeenCalledWith({ password: 'nova-senha-forte!' })
  })

  it('explains a used or expired reset link', async () => {
    renderAt('/redefinir-senha/velho', vi.fn(async () => respond(404)))
    expect(await screen.findByRole('heading', { name: 'Link indisponível' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Pedir outro link' })).toHaveAttribute('href', '/esqueci-senha')
  })

  it('asks to sign in before confirming, and comes back to the link afterwards', async () => {
    const confirmed = vi.fn()
    let signedIn = false
    renderAt(
      '/confirmar-email/tok',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith('/auth/login/')) {
          signedIn = true
          return respond(200, { access: 'token' })
        }
        if (url.endsWith('/me/')) return signedIn ? respond(200, me) : respond(401)
        if (url.endsWith('/auth/email/confirm/tok/') && init?.method === 'POST') {
          confirmed()
          return respond(200, { email: 'ana@example.com' })
        }
        return respond(401)
      }),
    )
    expect(await screen.findByRole('heading', { name: 'Entre para confirmar seu e-mail' })).toBeInTheDocument()
    expect(confirmed).not.toHaveBeenCalled()
    expect(screen.getByRole('link', { name: 'Esqueci minha senha' })).toHaveAttribute('href', '/esqueci-senha')

    await userEvent.click(screen.getByRole('link', { name: 'Entrar' }))
    await userEvent.type(await screen.findByLabelText('E-mail'), 'ana@example.com')
    await userEvent.type(screen.getByLabelText('Senha'), 's3nha-forte!')
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }))

    expect(await screen.findByRole('heading', { name: 'E-mail confirmado' })).toBeInTheDocument()
    expect(confirmed).toHaveBeenCalledOnce()
  })

  it('shows why a link from another account does not confirm', async () => {
    renderAt(
      '/confirmar-email/tok',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith('/auth/refresh/')) return respond(200, { access: 'token' })
        if (url.endsWith('/me/')) return respond(200, me)
        if (url.endsWith('/auth/email/confirm/tok/') && init?.method === 'POST') {
          return respond(403, { detail: 'Este link é de outra conta. Saia e entre com a conta que recebeu o e-mail.' })
        }
        return respond(401)
      }),
    )
    expect(await screen.findByText(/Este link é de outra conta/)).toBeInTheDocument()
  })
})
