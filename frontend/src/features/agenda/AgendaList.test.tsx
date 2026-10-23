import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import type { Appointment, Professional } from '@/lib/types'

import { AgendaList } from './AgendaList'

const pro = (id: string, name: string): Professional => ({ id, name, membership: null, services: [], is_active: true })

const appointment = (id: string, professional: Professional, start: string, customer: string): Appointment => ({
  id,
  customer: `c-${id}`,
  customer_name: customer,
  customer_phone: '',
  professional: professional.id,
  professional_name: professional.name,
  service: 's',
  service_name: 'Limpeza de split',
  starts_at: `2026-10-16T${start}:00-03:00`,
  ends_at: `2026-10-16T${start.slice(0, 2)}:59:00-03:00`,
  status: 'scheduled',
  price: '50.00',
  notes: '',
  confirmed_at: null,
  cancelled_at: null,
  cancellation_reason: '',
  address: null,
  address_summary: null,
  address_reference: null,
  work_order: null,
  work_order_number: null,
  confirmation_requested_at: null,
  en_route_at: null,
  started_at: null,
})

describe('AgendaList', () => {
  const carlos = pro('1', 'Carlos')
  const bruno = pro('2', 'Bruno')
  const items = [
    appointment('a', carlos, '14:00', 'Marcos'),
    appointment('b', bruno, '09:00', 'Ana'),
    appointment('c', carlos, '10:00', 'João'),
  ]

  it('lists the day in time order and filters by professional', async () => {
    render(
      <AgendaList
        professionals={[carlos, bruno]}
        appointments={items}
        timeZone="America/Sao_Paulo"
        pastUntil={null}
        emptyMessage="Nada"
        onSelectAppointment={vi.fn()}
      />,
    )
    const names = () => within(screen.getByRole('list')).getAllByRole('button').map((b) => b.textContent)
    expect(names().map((n) => n?.slice(0, 5))).toEqual(['09:00', '10:00', '14:00'])

    await userEvent.click(screen.getByRole('button', { name: 'Carlos', pressed: false }))
    expect(names()).toHaveLength(2)
    expect(names().every((n) => n?.includes('Carlos'))).toBe(true)
  })
})
