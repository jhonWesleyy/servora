import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { termsFor } from '@/lib/terms'
import type { Customer } from '@/lib/types'

import { useCustomers } from './api'
import { CustomersPage } from './CustomersPage'

vi.mock('@/lib/tenant', () => ({
  useTenant: () => ({ can: () => true }),
  useCurrentTenant: () => ({ tenant: { timezone: 'America/Sao_Paulo' }, terms: termsFor('barbershop') }),
}))
vi.mock('@/components/ui/toast', () => ({ useToast: () => vi.fn() }))
vi.mock('./api', () => ({ useCustomers: vi.fn(), useSaveCustomer: () => ({ mutateAsync: vi.fn(), isPending: false }) }))

const customer = (overrides: Partial<Customer>): Customer => ({
  id: 'c1',
  full_name: 'Ana Souza',
  phone: '5511987654321',
  email: '',
  birth_date: null,
  status: 'active',
  source: 'manual',
  notes: '',
  tags: [],
  consents: [],
  last_visit_at: '2026-10-10T15:00:00Z',
  next_appointment_at: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  ...overrides,
})

function mockList(rows: Customer[]) {
  vi.mocked(useCustomers).mockReturnValue({
    isPending: false,
    isError: false,
    data: { pages: [{ count: rows.length, next: null, previous: null, results: rows }], pageParams: [1] },
    hasNextPage: false,
  } as unknown as ReturnType<typeof useCustomers>)
}

function Search() {
  return <output data-testid="search">{useLocation().search}</output>
}

function renderPage(url = '/clientes') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route
          path="/clientes"
          element={
            <>
              <CustomersPage />
              <Search />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  )
}

describe('CustomersPage', () => {
  beforeEach(() => vi.mocked(useCustomers).mockReset())

  it('lists customers with phone and last visit, marking leads', () => {
    mockList([customer({}), customer({ id: 'c2', full_name: 'Bruno', status: 'lead', phone: '', last_visit_at: null })])
    renderPage()

    expect(screen.getByRole('link', { name: 'Ana Souza' })).toHaveAttribute('href', '/clientes/c1')
    expect(screen.getAllByText('(11) 98765-4321').length).toBeGreaterThan(0)
    expect(screen.getByText('10 de out.')).toBeInTheDocument()
    expect(screen.getByText('Lead')).toBeInTheDocument()
    expect(screen.getByText('2 cadastros')).toBeInTheDocument()
  })

  it('keeps search and filter in the URL', async () => {
    mockList([])
    renderPage('/clientes?status=lead')

    expect(screen.getByRole('button', { name: 'Leads', pressed: true })).toBeInTheDocument()
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar clientes' }), 'ana')
    expect(screen.getByTestId('search')).toHaveTextContent('status=lead&busca=ana')

    await userEvent.click(screen.getByRole('button', { name: 'Todos' }))
    expect(screen.getByTestId('search')).toHaveTextContent('?busca=ana')
  })

  it('starts a new customer from the search text', async () => {
    mockList([])
    renderPage('/clientes?busca=Marcos')

    await userEvent.click(screen.getByRole('button', { name: 'Novo cliente' }))
    expect(screen.getByLabelText('Nome')).toHaveValue('Marcos')
  })
})
