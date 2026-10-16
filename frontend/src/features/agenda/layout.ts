/**
 * Geometry of the day grid. Everything is in minutes since local midnight
 * (tenant timezone); the component multiplies by PX_PER_MINUTE.
 *
 * Bookability mirrors the API's rule (scheduling/services.py::check_slot):
 * inside the professional's working hours for that weekday, outside time off.
 */

export const PX_PER_MINUTE = 1.6 // 30 min = 48px: two lines of text fit in a short block
export const SLOT_MINUTES = 30
const FALLBACK_START = 8 * 60
const FALLBACK_END = 20 * 60
const DAY_END = 24 * 60

export interface Interval {
  start: number
  end: number
}

/** "09:30:00" → 570 */
export function parseClock(value: string) {
  const [hours, minutes] = value.split(':').map(Number)
  return hours * 60 + minutes
}

/** Monday=0 … Sunday=6, matching Django's WorkingHours.weekday. */
export function weekdayOf(day: string) {
  return (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7
}

export function overlaps(a: Interval, b: Interval) {
  return a.start < b.end && b.start < a.end
}

/** Sorted, merged copy of `intervals`. */
export function merge(intervals: Interval[]): Interval[] {
  const sorted = [...intervals].filter((i) => i.end > i.start).sort((a, b) => a.start - b.start)
  const merged: Interval[] = []
  for (const interval of sorted) {
    const last = merged.at(-1)
    if (last && interval.start <= last.end) last.end = Math.max(last.end, interval.end)
    else merged.push({ ...interval })
  }
  return merged
}

/** Parts of `base` not covered by `cuts`. */
export function subtract(base: Interval[], cuts: Interval[]): Interval[] {
  const result: Interval[] = []
  const blocks = merge(cuts)
  for (const interval of merge(base)) {
    let cursor = interval.start
    for (const block of blocks) {
      if (block.end <= cursor || block.start >= interval.end) continue
      if (block.start > cursor) result.push({ start: cursor, end: block.start })
      cursor = Math.max(cursor, block.end)
    }
    if (cursor < interval.end) result.push({ start: cursor, end: interval.end })
  }
  return result
}

interface Shift {
  professional: string
  weekday: number
  start_time: string
  end_time: string
}

/** One professional's working windows on `weekday`. */
export function workingWindows(shifts: Shift[], professionalId: string, weekday: number): Interval[] {
  return merge(
    shifts
      .filter((shift) => shift.professional === professionalId && shift.weekday === weekday)
      .map((shift) => ({ start: parseClock(shift.start_time), end: parseClock(shift.end_time) })),
  )
}

/**
 * Hours shown on the grid: from the earliest opening to the latest closing among
 * the professionals working that day (08:00–20:00 when nobody works), widened to
 * whole hours around any appointment outside it and around "now" when close.
 */
export function visibleRange(items: Interval[], now?: number, windows: Interval[] = []): Interval {
  let start = FALLBACK_START
  let end = FALLBACK_END
  if (windows.length) {
    start = Math.min(...windows.map((w) => Math.floor(w.start / 60) * 60))
    end = Math.max(...windows.map((w) => Math.ceil(w.end / 60) * 60))
  }
  for (const item of items) {
    start = Math.min(start, Math.floor(item.start / 60) * 60)
    end = Math.max(end, Math.ceil(item.end / 60) * 60)
  }
  if (now !== undefined && now >= start - 60 && now <= end + 60) {
    start = Math.min(start, Math.floor(now / 60) * 60)
    end = Math.max(end, Math.ceil(now / 60) * 60)
  }
  return { start: Math.max(start, 0), end: Math.min(end, DAY_END) }
}

export interface Placed<T> {
  item: T
  lane: number
  lanes: number
}

/**
 * Side-by-side lanes for items that overlap in one column. Open appointments
 * never overlap (the database forbids it), but a "no-show" frees its slot, so
 * a new booking can sit on top of it.
 */
export function placeInLanes<T extends Interval>(items: T[]): Placed<T>[] {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end)
  const placed: Placed<T>[] = []
  let cluster: Placed<T>[] = []
  let clusterEnd = -Infinity
  let laneEnds: number[] = []

  const closeCluster = () => {
    for (const entry of cluster) entry.lanes = laneEnds.length
    cluster = []
    laneEnds = []
  }

  for (const item of sorted) {
    if (item.start >= clusterEnd) closeCluster()
    let lane = laneEnds.findIndex((laneEnd) => laneEnd <= item.start)
    if (lane === -1) {
      lane = laneEnds.length
      laneEnds.push(item.end)
    } else {
      laneEnds[lane] = item.end
    }
    const entry = { item, lane, lanes: 1 }
    cluster.push(entry)
    placed.push(entry)
    clusterEnd = Math.max(clusterEnd, item.end)
  }
  closeCluster()
  return placed
}
