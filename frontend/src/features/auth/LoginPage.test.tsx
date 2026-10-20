import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'

import { AuthProvider } from '@/lib/auth'

import { LoginPage } from './LoginPage'

function renderLogin(fetchMock: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', fetchMock)
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <MemoryRouter>
          <LoginPage />
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  )
}

const respond = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('LoginPage', () => {
  it('validates the form before calling the API', async () => {
    const fetchMock = vi.fn().mockResolvedValue(respond(401, {})) // session restore on load
    renderLogin(fetchMock)
    const calls = fetchMock.mock.calls.length

    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }))

    expect(await screen.findByText('Informe um e-mail válido.')).toBeInTheDocument()
    expect(screen.getByText('Informe a senha.')).toBeInTheDocument()
    expect(fetchMock.mock.calls.length).toBe(calls)
  })

  it('shows the server message on wrong credentials', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.endsWith('/auth/login/')
        ? respond(401, { detail: 'E-mail ou senha inválidos.' })
        : respond(401, { detail: 'Sessão expirada.' }),
    )
    renderLogin(fetchMock)

    await userEvent.type(screen.getByLabelText('E-mail'), 'ana@example.com')
    await userEvent.type(screen.getByLabelText('Senha'), 'errada')
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('E-mail ou senha inválidos.')
  })
})

describe('expired session', () => {
  it('tells the user why they are back on the login screen', async () => {
    const { api, setAccessToken } = await import('@/lib/api')
    // Restore on load succeeds, then the session dies on a later request.
    let refreshes = 0
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/auth/refresh/')) {
        refreshes += 1
        return refreshes === 1 ? respond(200, { access: 'token' }) : respond(401, {})
      }
      if (url.endsWith('/me/')) return refreshes === 1 ? respond(200, { id: '1', email: 'a@b.c', full_name: '', memberships: [] }) : respond(401, {})
      return respond(401, {})
    })
    renderLogin(fetchMock)
    // Let the initial restore (refresh + /me/) finish before the session dies.
    await vi.waitFor(() => expect(fetchMock.mock.calls.some(([url]) => url.endsWith('/me/'))).toBe(true))
    await new Promise((resolve) => setTimeout(resolve, 0))
    setAccessToken('token')

    await api('/qualquer/').catch(() => undefined)

    expect(await screen.findByText(/Sua sessão expirou/)).toBeInTheDocument()
  })
})
