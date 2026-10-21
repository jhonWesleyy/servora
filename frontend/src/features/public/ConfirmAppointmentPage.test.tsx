import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'

import type { ConfirmationRow } from '@/lib/types'

import { confirmationMessage } from '../agenda/ConfirmationsPage'
import { ConfirmAppointmentPage } from './ConfirmAppointmentPage'

const respond = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const appointment = (overrides = {}) => ({
  business_name: 'Clima Demo',
  customer_first_name: 'Ana',
  service: 'Limpeza de split',
  professional: 'Carlos',
  starts_at: '2026-10-23T17:00:00Z',
  ends_at: '2026-10-23T17:30:00Z',
  timezone: 'America/Sao_Paulo',
  status: 'scheduled',
  can_respond: true,
  ...overrides,
})

function renderPage(fetchMock: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', fetchMock)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/confirmar/tok']}>
        <Routes>
          <Route path="/confirmar/:token" element={<ConfirmAppointmentPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('ConfirmAppointmentPage', () => {
  it('shows the appointment in the business timezone and confirms it', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) =>
      init?.method === 'POST' && url.endsWith('/confirm/')
        ? respond(200, appointment({ status: 'confirmed' }))
        : respond(200, appointment()),
    )
    renderPage(fetchMock)

    expect(await screen.findByText('Sexta-feira, 23 de outubro, às 14:00')).toBeInTheDocument()
    expect(screen.getByText('Limpeza de split com o técnico Carlos')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar visita' }))
    expect(await screen.findByText('Visita confirmada. O técnico chega no horário combinado.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Confirmar visita' })).not.toBeInTheDocument()
  })

  it('asks before cancelling', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) =>
      init?.method === 'POST' && url.endsWith('/cancel/')
        ? respond(200, appointment({ status: 'cancelled', can_respond: false }))
        : respond(200, appointment()),
    )
    renderPage(fetchMock)

    await userEvent.click(await screen.findByRole('button', { name: 'Não vou poder receber' }))
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
    await userEvent.click(screen.getByRole('button', { name: 'Sim, cancelar' }))
    expect(await screen.findByText(/Visita cancelada/)).toBeInTheDocument()
  })

  it('explains an invalid link', async () => {
    renderPage(vi.fn(async () => respond(404, { detail: 'Link inválido.' })))
    expect(await screen.findByRole('heading', { name: 'Link indisponível' })).toBeInTheDocument()
  })
})

describe('confirmationMessage', () => {
  it('builds the WhatsApp text with the link', () => {
    const row = {
      customer_name: 'Ana Souza',
      service_name: 'Limpeza de split',
      professional_name: 'Carlos',
      starts_at: '2026-10-23T17:00:00Z',
      confirmation_url: 'http://localhost:5173/confirmar/tok',
    } as ConfirmationRow
    expect(confirmationMessage(row, 'Clima Demo', 'America/Sao_Paulo')).toBe(
      'Olá, Ana! Lembrete da visita técnica de Clima Demo: Limpeza de split com o técnico Carlos, sexta-feira, 23 de outubro, às 14:00.\n\n' +
        'Confirme ou cancele por aqui: http://localhost:5173/confirmar/tok',
    )
  })
})
