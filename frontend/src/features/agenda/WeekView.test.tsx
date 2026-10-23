import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import type { Appointment, Professional, WorkingHours } from '@/lib/types'

import { WeekView, weekStartOf } from './WeekView'

const pro = (id: string, name: string): Professional => ({ id, name, membership: null, services: [], is_active: true })
const carlos = pro('1', 'Carlos')
const bruno = pro('2', 'Bruno')

const appointment = (id: string, professional: Professional, startsAt: string, customer: string): Appointment => ({
  id,
  customer: `c-${id}`,
  customer_name: customer,
  customer_phone: '',
  professional: professional.id,
  professional_name: professional.name,
  service: 's',
  service_name: 'Limpeza de split',
  starts_at: startsAt,
  ends_at: startsAt,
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

// Carlos works Monday to Saturday, Bruno only on Tuesday; nobody on Sunday.
const shifts: WorkingHours[] = [0, 1, 2, 3, 4, 5].map((weekday) => ({
  id: `w${weekday}`,
  professional: '1',
  weekday,
  start_time: '09:00:00',
  end_time: '18:00:00',
}))
shifts.push({ id: 'b', professional: '2', weekday: 1, start_time: '09:00:00', end_time: '18:00:00' })

function renderWeek(onOpenDay = vi.fn()) {
  render(
    <WeekView
      weekStart="2026-10-12"
      today="2026-10-14"
      professionals={[carlos, bruno]}
      appointments={[
        // 01:00 UTC on Wednesday is still Tuesday in São Paulo.
        appointment('a', carlos, '2026-10-14T01:00:00Z', 'Ana'),
        appointment('b', bruno, '2026-10-13T13:00:00Z', 'Bia'),
        appointment('c', carlos, '2026-10-16T12:00:00Z', 'Caio'),
      ]}
      workingHours={shifts}
      timeZone="America/Sao_Paulo"
      canBook
      onOpenDay={onOpenDay}
      onNewOnDay={vi.fn()}
      onSelectAppointment={vi.fn()}
    />,
  )
}

const column = (day: RegExp) => screen.getByRole('button', { name: day }).closest('li')!

describe('WeekView', () => {
  it('starts weeks on Monday', () => {
    expect(weekStartOf('2026-10-16')).toBe('2026-10-12')
    expect(weekStartOf('2026-10-18')).toBe('2026-10-12')
    expect(weekStartOf('2026-10-12')).toBe('2026-10-12')
  })

  it('puts appointments on the tenant-timezone day and marks closed days', () => {
    renderWeek()
    const tuesday = within(column(/13 de outubro, abrir/))
    expect(tuesday.getByText('Bia')).toBeInTheDocument()
    expect(tuesday.getByText('Ana')).toBeInTheDocument()
    expect(within(column(/18 de outubro, abrir/)).getByText('Fechado')).toBeInTheDocument()
    // Past days can't be booked; today and later can.
    expect(within(column(/12 de outubro, abrir/)).queryByRole('button', { name: /Agendar/ })).not.toBeInTheDocument()
    expect(within(column(/14 de outubro, abrir/)).getByRole('button', { name: /Agendar/ })).toBeInTheDocument()
  })

  it('filters by professional and opens a day', async () => {
    const onOpenDay = vi.fn()
    renderWeek(onOpenDay)
    await userEvent.click(screen.getByRole('button', { name: 'Bruno', pressed: false }))
    expect(screen.queryByText('Caio')).not.toBeInTheDocument()
    expect(screen.getByText('Bia')).toBeInTheDocument()
    // Bruno only works Tuesdays, so the rest of his week is closed.
    expect(within(column(/16 de outubro, abrir/)).getByText('Fechado')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /16 de outubro, abrir/ }))
    expect(onOpenDay).toHaveBeenCalledWith('2026-10-16')
  })
})
