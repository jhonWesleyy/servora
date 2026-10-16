import { describe, expect, it } from 'vitest'

import { merge, placeInLanes, subtract, visibleRange, weekdayOf, workingWindows } from './layout'

describe('visibleRange', () => {
  it('defaults to 08:00-20:00 and widens to whole hours', () => {
    expect(visibleRange([])).toEqual({ start: 480, end: 1200 })
    expect(visibleRange([{ start: 7 * 60 + 30, end: 21 * 60 + 10 }])).toEqual({ start: 420, end: 22 * 60 })
  })
})

describe('placeInLanes', () => {
  it('keeps back-to-back items in one lane', () => {
    const placed = placeInLanes([
      { start: 540, end: 570 },
      { start: 570, end: 600 },
    ])
    expect(placed.map((p) => [p.lane, p.lanes])).toEqual([
      [0, 1],
      [0, 1],
    ])
  })

  it('puts overlapping items side by side', () => {
    const placed = placeInLanes([
      { start: 540, end: 600 }, // no-show
      { start: 555, end: 585 }, // new booking on top of it
      { start: 660, end: 690 }, // later, alone
    ])
    expect(placed.map((p) => [p.item.start, p.lane, p.lanes])).toEqual([
      [540, 0, 2],
      [555, 1, 2],
      [660, 0, 1],
    ])
  })
})

describe('working hours', () => {
  const shifts = [
    { professional: 'carlos', weekday: 0, start_time: '09:00:00', end_time: '12:00:00' },
    { professional: 'carlos', weekday: 0, start_time: '13:00:00', end_time: '19:00:00' },
    { professional: 'bruno', weekday: 0, start_time: '10:00:00', end_time: '20:00:00' },
    { professional: 'carlos', weekday: 1, start_time: '07:00:00', end_time: '11:00:00' },
  ]

  it('uses Monday=0 like Django', () => {
    expect(weekdayOf('2026-10-19')).toBe(0) // Monday
    expect(weekdayOf('2026-10-18')).toBe(6) // Sunday
  })

  it('picks one professional on one weekday', () => {
    expect(workingWindows(shifts, 'carlos', 0)).toEqual([
      { start: 540, end: 720 },
      { start: 780, end: 1140 },
    ])
    expect(workingWindows(shifts, 'carlos', 6)).toEqual([])
  })

  it('shows from the earliest opening to the latest closing', () => {
    const windows = [...workingWindows(shifts, 'carlos', 0), ...workingWindows(shifts, 'bruno', 0)]
    expect(visibleRange([], undefined, windows)).toEqual({ start: 540, end: 1200 })
    // A shop opening at 07:00 is not cut at 08:00
    expect(visibleRange([], undefined, workingWindows(shifts, 'carlos', 1))).toEqual({ start: 420, end: 660 })
  })

  it('removes time off from bookable time', () => {
    const windows = [
      { start: 600, end: 840 },
      { start: 900, end: 1200 },
    ]
    expect(subtract(windows, [{ start: 1020, end: 1080 }])).toEqual([
      { start: 600, end: 840 },
      { start: 900, end: 1020 },
      { start: 1080, end: 1200 },
    ])
    expect(subtract([{ start: 480, end: 1200 }], windows)).toEqual([
      { start: 480, end: 600 },
      { start: 840, end: 900 },
    ])
  })

  it('merges overlapping shifts', () => {
    expect(
      merge([
        { start: 600, end: 700 },
        { start: 650, end: 800 },
      ]),
    ).toEqual([{ start: 600, end: 800 }])
  })
})
