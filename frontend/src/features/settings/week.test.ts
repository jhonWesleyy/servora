import { describe, expect, it } from 'vitest'

import { describeDay, validateWeek, weekFromApi, weekToApi } from './week'

describe('week model', () => {
  const api = [
    { weekday: 0, start_time: '13:00:00', end_time: '19:00:00' },
    { weekday: 0, start_time: '09:00:00', end_time: '12:00:00' },
    { weekday: 5, start_time: '09:00:00', end_time: '13:00:00' },
  ]

  it('round-trips the API format, sorted per day', () => {
    const week = weekFromApi(api)
    expect(week[0]).toEqual([
      { start: '09:00', end: '12:00' },
      { start: '13:00', end: '19:00' },
    ])
    expect(week[6]).toEqual([])
    expect(weekToApi(week)).toEqual([
      { weekday: 0, start_time: '09:00', end_time: '12:00' },
      { weekday: 0, start_time: '13:00', end_time: '19:00' },
      { weekday: 5, start_time: '09:00', end_time: '13:00' },
    ])
  })

  it('explains what is wrong on each day', () => {
    const week = weekFromApi(api)
    expect(validateWeek(week)).toEqual({})
    week[0].push({ start: '11:00', end: '14:00' })
    week[1] = [{ start: '18:00', end: '09:00' }]
    week[2] = [{ start: '', end: '12:00' }]
    expect(validateWeek(week)).toEqual({
      0: 'Há intervalos sobrepostos neste dia.',
      1: 'O fim precisa ser depois do início.',
      2: 'Preencha início e fim de todos os intervalos.',
    })
  })

  it('summarizes a day', () => {
    expect(describeDay([])).toBe('Não atende')
    expect(describeDay(weekFromApi(api)[0])).toBe('09:00–12:00, 13:00–19:00')
  })
})
