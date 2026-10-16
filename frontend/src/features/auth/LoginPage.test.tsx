import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { AuthProvider } from '@/lib/auth'

import { LoginPage } from './LoginPage'

function renderLogin(fetchMock: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', fetchMock)
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <LoginPage />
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
