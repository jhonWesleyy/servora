import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'

import { QuoteApprovalPage } from './QuoteApprovalPage'

const respond = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const quote = (overrides = {}) => ({
  business_name: 'Clima Demo',
  customer_first_name: 'Ana',
  number: 12,
  items: [
    { description: 'Limpeza e higienização de split', quantity: '2.00', unit_price: '220.00', total: '440.00' },
    { description: 'Gás R-410A (kg)', quantity: '1.50', unit_price: '60.00', total: '90.00' },
  ],
  subtotal: '530.00',
  discount: '30.00',
  total: '500.00',
  valid_until: '2026-10-30',
  notes: 'Inclui higienização da bandeja.',
  status: 'sent',
  is_expired: false,
  decided_at: null,
  can_respond: true,
  ...overrides,
})

function renderPage(fetchMock: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', fetchMock)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/orcamento/tok']}>
        <Routes>
          <Route path="/orcamento/:token" element={<QuoteApprovalPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

// Intl separates "R$" from the value with a no-break space.
const money = (text: string) => (_: string, element: Element | null) =>
  element?.tagName === 'DD' && element.textContent?.replace(/ /g, ' ') === text

describe('QuoteApprovalPage', () => {
  it('shows the items and approves after a confirmation step', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) =>
      init?.method === 'POST' && url.endsWith('/approve/')
        ? respond(200, quote({ status: 'approved', can_respond: false }))
        : respond(200, quote()),
    )
    renderPage(fetchMock)

    expect(await screen.findByRole('heading', { name: 'Orçamento nº 12' })).toBeInTheDocument()
    expect(screen.getByText('Limpeza e higienização de split')).toBeInTheDocument()
    expect(screen.getByText(/1,5 ×/)).toBeInTheDocument()
    expect(screen.getByText(money('R$ 500,00'))).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Aprovar orçamento' }))
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
    await userEvent.click(screen.getByRole('button', { name: 'Sim, aprovar' }))

    expect(await screen.findByText(/Orçamento aprovado. Clima Demo vai entrar em contato/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Aprovar orçamento' })).not.toBeInTheDocument()
  })

  it('sends the optional reason when rejecting', async () => {
    const sent = vi.fn()
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST' && url.endsWith('/reject/')) {
        sent(JSON.parse(String(init.body)))
        return respond(200, quote({ status: 'rejected', can_respond: false }))
      }
      return respond(200, quote())
    })
    renderPage(fetchMock)

    await userEvent.click(await screen.findByRole('button', { name: 'Recusar' }))
    await userEvent.type(screen.getByLabelText('Quer contar o motivo?'), 'Achei caro.')
    await userEvent.click(screen.getByRole('button', { name: 'Recusar orçamento' }))

    expect(await screen.findByText(/Orçamento recusado/)).toBeInTheDocument()
    expect(sent).toHaveBeenCalledWith({ reason: 'Achei caro.' })
  })

  it('does not offer answers for an expired quote', async () => {
    renderPage(vi.fn(async () => respond(200, quote({ is_expired: true, can_respond: false }))))
    expect(await screen.findByText(/A validade passou/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Aprovar orçamento' })).not.toBeInTheDocument()
  })

  it('explains a link from an older version', async () => {
    renderPage(vi.fn(async () => respond(404, { detail: 'Link inválido.' })))
    expect(await screen.findByRole('heading', { name: 'Link indisponível' })).toBeInTheDocument()
    expect(screen.getByText(/Peça o link atual à empresa/)).toBeInTheDocument()
  })
})
