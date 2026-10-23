import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Appointment } from '@/lib/types'

import { fieldStage, onTheWayMessage, TodayPage } from './TodayPage'

const visit = (overrides: Partial<Appointment> = {}): Appointment => ({
  id: 'v1',
  customer: 'c1',
  customer_name: 'Ana Souza',
  customer_phone: '5511987650001',
  professional: 'p1',
  professional_name: 'Carlos Mendes',
  service: 's1',
  service_name: 'Limpeza de split',
  address: 'a1',
  address_summary: 'Rua A, 1, São Paulo/SP',
  address_reference: 'Portaria 24h.',
  work_order: null,
  work_order_number: null,
  starts_at: '2026-10-23T14:00:00-03:00',
  ends_at: '2026-10-23T15:30:00-03:00',
  status: 'scheduled',
  price: '220.00',
  notes: '',
  confirmed_at: null,
  cancelled_at: null,
  cancellation_reason: '',
  confirmation_requested_at: null,
  en_route_at: null,
  started_at: null,
  ...overrides,
})

const mutateAsync = vi.fn()
let visits: Appointment[] = []

vi.mock('@/lib/tenant', () => ({
  useTenant: () => ({ can: () => true }),
  useCurrentTenant: () => ({
    tenant: { name: 'Clima Demo', timezone: 'America/Sao_Paulo' },
    membership: { professional_id: 'p1' },
  }),
}))
vi.mock('@/features/agenda/api', () => ({
  useAppointments: () => ({ isPending: false, isError: false, data: visits }),
  useProfessionals: () => ({ data: [] }),
  useAppointmentAction: () => ({ mutateAsync, isPending: false }),
}))
vi.mock('@/components/ui/toast', () => ({ useToast: () => vi.fn() }))

const renderPage = () =>
  render(
    <MemoryRouter>
      <TodayPage />
    </MemoryRouter>,
  )

describe('fieldStage', () => {
  it('follows the visit through the field steps', () => {
    expect(fieldStage(visit())).toBe('waiting')
    expect(fieldStage(visit({ en_route_at: '2026-10-23T13:30:00-03:00' }))).toBe('en_route')
    expect(fieldStage(visit({ started_at: '2026-10-23T14:05:00-03:00' }))).toBe('started')
    expect(fieldStage(visit({ status: 'completed' }))).toBe('closed')
  })
})

describe('onTheWayMessage', () => {
  it('uses first names, the business and the visit time', () => {
    expect(onTheWayMessage(visit(), 'Clima Demo', 'America/Sao_Paulo')).toBe(
      'Olá, Ana! Aqui é Carlos, técnico da Clima Demo. Estou a caminho para a visita das 14:00 (Limpeza de split).',
    )
  })
})

describe('TodayPage', () => {
  beforeEach(() => {
    mutateAsync.mockReset().mockResolvedValue(undefined)
  })

  it("shows only the linked technician's open visits, with the on-the-way WhatsApp link", async () => {
    visits = [
      visit(),
      visit({ id: 'v2', professional: 'p2', customer_name: 'Outro Técnico' }),
      visit({ id: 'v3', status: 'cancelled', customer_name: 'Cancelada' }),
    ]
    renderPage()

    expect(screen.getAllByRole('article')).toHaveLength(1)
    expect(screen.queryByText('Outro Técnico')).not.toBeInTheDocument()
    expect(screen.getByText('Portaria 24h.')).toBeInTheDocument()

    const onTheWay = screen.getByRole('link', { name: /A caminho/ })
    expect(onTheWay.getAttribute('href')).toContain('https://wa.me/5511987650001?text=Ol%C3%A1%2C%20Ana!')
    await userEvent.click(screen.getByRole('button', { name: 'Iniciar atendimento' }))
    expect(mutateAsync).toHaveBeenCalledWith({ id: 'v1', action: 'start' })
  })

  it('offers only "Concluir" once the visit started', async () => {
    visits = [visit({ started_at: '2026-10-23T14:05:00-03:00' })]
    renderPage()

    const card = within(screen.getByRole('article'))
    expect(card.getByText('Em atendimento desde 14:05')).toBeInTheDocument()
    expect(card.queryByRole('button', { name: 'Cliente ausente' })).not.toBeInTheDocument()
    await userEvent.click(card.getByRole('button', { name: 'Concluir visita' }))
    expect(mutateAsync).toHaveBeenCalledWith({ id: 'v1', action: 'complete' })
  })
})
