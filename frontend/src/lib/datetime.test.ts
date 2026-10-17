import { describe, expect, it } from 'vitest'

import { dayOf, formatDateShort, formatDayShort, formatDayLong, formatDayRange, formatTime, isValidDay, minutesOfDay, shiftDay, todayIn, zonedInstant } from './datetime'

const SP = 'America/Sao_Paulo'

describe('datetime', () => {
  it('reads times in the tenant timezone, not the browser', () => {
    // 12:30 UTC is 09:30 in São Paulo (UTC-3)
    expect(minutesOfDay('2026-10-16T12:30:00Z', SP)).toBe(9 * 60 + 30)
    expect(formatTime('2026-10-16T12:30:00Z', SP)).toBe('09:30')
    expect(minutesOfDay('2026-10-16T12:30:00Z', 'America/Manaus')).toBe(8 * 60 + 30)
  })

  it('knows the calendar day in the tenant timezone', () => {
    // 02:00 UTC on the 17th is still the 16th in São Paulo
    expect(dayOf('2026-10-17T02:00:00Z', SP)).toBe('2026-10-16')
    expect(todayIn(SP, new Date('2026-10-17T02:00:00Z'))).toBe('2026-10-16')
  })

  it('moves between days and formats them in Portuguese', () => {
    expect(shiftDay('2026-10-31', 1)).toBe('2026-11-01')
    expect(shiftDay('2026-03-01', -1)).toBe('2026-02-28')
    expect(formatDayLong('2026-10-16')).toBe('sexta-feira, 16 de outubro')
  })

  it('validates day strings from the URL', () => {
    expect(isValidDay('2026-10-16')).toBe(true)
    expect(isValidDay('16/10/2026')).toBe(false)
    expect(isValidDay(null)).toBe(false)
  })

  it('describes a range of days without repeating month or year', () => {
    expect(formatDayRange('2026-10-12', '2026-10-18')).toBe('12 a 18 de outubro')
    expect(formatDayRange('2026-09-28', '2026-10-04')).toBe('28 de setembro a 4 de outubro')
    expect(formatDayRange('2026-12-28', '2027-01-03')).toBe('28 de dezembro de 2026 a 3 de janeiro de 2027')
  })

  it('shows a date-only day without shifting it', () => {
    const now = new Date('2026-10-16T12:00:00Z')
    expect(formatDayShort('2026-10-30', now)).toBe('30 de out.')
    expect(formatDayShort('2027-01-01', now)).toBe('1 de jan. de 2027')
  })

  it('shows short dates with the year only when it differs', () => {
    const now = new Date('2026-10-16T12:00:00Z')
    expect(formatDateShort('2026-10-12T15:00:00Z', SP, now)).toBe('12 de out.')
    expect(formatDateShort('2025-10-12T15:00:00Z', SP, now)).toBe('12 de out. de 2025')
    // 01:00 UTC on Jan 1st is still Dec 31st in São Paulo
    expect(formatDateShort('2026-01-01T01:00:00Z', SP, now)).toBe('31 de dez. de 2025')
  })
})

describe('zonedInstant', () => {
  it('reads a local wall time in the tenant timezone', () => {
    expect(zonedInstant('2026-10-16', '09:00', SP)).toBe('2026-10-16T12:00:00.000Z')
    expect(zonedInstant('2026-10-16', '23:30', 'America/Manaus')).toBe('2026-10-17T03:30:00.000Z')
    expect(zonedInstant('2026-10-16', '00:00', 'UTC')).toBe('2026-10-16T00:00:00.000Z')
  })
})
