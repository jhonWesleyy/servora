import { Plus } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { dayOf, formatMinutes, formatTime, minutesOfDay } from '@/lib/datetime'
import type { Appointment, Professional, TimeOff, WorkingHours } from '@/lib/types'
import { cn } from '@/lib/utils'

import {
  PX_PER_MINUTE,
  SLOT_MINUTES,
  overlaps,
  placeInLanes,
  subtract,
  visibleRange,
  weekdayOf,
  workingWindows,
  type Interval,
} from './layout'
import { STATUS_ICONS, STATUS_LABELS, STATUS_STYLES } from './status'
import { useNowMinutes } from './useNowMinutes'

// Breathing room above the first and below the last line, so the edge hour
// labels (centered on their lines) are not cut by the scroll box.
const EDGE_PADDING = 14 // px
// A cell is clickable only if at least this much of it can still be booked
// (the API offers start times every 15 minutes, never in the past).
const MIN_BOOKABLE_MINUTES = 15
// Hour labels this close to the "now" marker are hidden so the two don't overlap.
const NOW_LABEL_CLEARANCE = 12
// On today's agenda, open scrolled so "now" sits about an hour below the top.
const SCROLL_CONTEXT_MINUTES = 60

interface AgendaGridProps {
  day: string
  professionals: Professional[]
  appointments: Appointment[]
  workingHours: WorkingHours[]
  timeOff: TimeOff[]
  timeZone: string
  /** Where `day` sits relative to today in the tenant's timezone. */
  when: 'past' | 'today' | 'future'
  onSelectAppointment: (appointment: Appointment) => void
  onSelectSlot: (professional: Professional, minutes: number) => void
}

/** Minutes of `day` covered by an instant range, clipped to that day (blocks may span midnight). */
function clipToDay(startsAt: string, endsAt: string, day: string, timeZone: string): Interval {
  const start = dayOf(startsAt, timeZone) < day ? 0 : minutesOfDay(startsAt, timeZone)
  const end = dayOf(endsAt, timeZone) > day ? 24 * 60 : minutesOfDay(endsAt, timeZone)
  return { start, end }
}

export function AgendaGrid({
  day,
  professionals,
  appointments,
  workingHours,
  timeOff,
  timeZone,
  when,
  onSelectAppointment,
  onSelectSlot,
}: AgendaGridProps) {
  const now = useNowMinutes(timeZone, when === 'today')
  // Everything before this minute is in the past: shown dimmed and not bookable.
  const pastUntil = when === 'past' ? 24 * 60 : (now ?? 0)

  const timed = useMemo(
    () =>
      appointments.map((appointment) => ({
        appointment,
        ...clipToDay(appointment.starts_at, appointment.ends_at, day, timeZone),
      })),
    [appointments, day, timeZone],
  )

  // Per professional: when they work this weekday, which of that is blocked, and what is left to book.
  const columns = useMemo(() => {
    const weekday = weekdayOf(day)
    return professionals.map((professional) => {
      const windows = workingWindows(workingHours, professional.id, weekday)
      const blocks = timeOff
        .filter((block) => block.professional === professional.id)
        .map((block) => ({ block, ...clipToDay(block.starts_at, block.ends_at, day, timeZone) }))
      return { professional, windows, blocks, bookable: subtract(windows, blocks) }
    })
  }, [professionals, workingHours, timeOff, day, timeZone])

  const range = visibleRange(
    timed,
    now,
    columns.flatMap((column) => column.windows),
  )
  const height = (range.end - range.start) * PX_PER_MINUTE + 2 * EDGE_PADDING
  const top = (minutes: number) => EDGE_PADDING + (Math.max(minutes, range.start) - range.start) * PX_PER_MINUTE
  const span = (interval: Interval) =>
    (Math.min(interval.end, range.end) - Math.max(interval.start, range.start)) * PX_PER_MINUTE

  const slots: number[] = []
  for (let minutes = range.start; minutes < range.end; minutes += SLOT_MINUTES) slots.push(minutes)
  const labels = [...slots, range.end]
  const showNow = now !== undefined && now >= range.start && now <= range.end
  const pastBand = { start: range.start, end: Math.min(pastUntil, range.end) }

  // The parent remounts the grid per day (`key`), so this is read once per day:
  // later "now" ticks must not yank the scroll away from where the user is.
  const scrollRef = useRef<HTMLDivElement>(null)
  const [initialScrollTop] = useState(() =>
    showNow ? Math.max(0, top(now - SCROLL_CONTEXT_MINUTES) - EDGE_PADDING) : 0,
  )
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: initialScrollTop })
  }, [initialScrollTop])

  const gridColumns = `4.5rem repeat(${professionals.length}, minmax(10.5rem, 1fr))`

  return (
    // Scrolls inside its own box so the names row and the hours column stay visible.
    <div ref={scrollRef} className="max-h-[calc(100dvh-11rem)] overflow-auto rounded-lg border border-rule bg-surface">
      <div className="min-w-fit" style={{ display: 'grid', gridTemplateColumns: gridColumns }}>
        {/* Header row. Stacking: corner 40 > names 30 > hours column 20 > blocks 10. */}
        <div className="sticky top-0 left-0 z-40 border-b border-rule bg-surface" />
        {columns.map(({ professional, windows }) => (
          <div
            key={professional.id}
            className="sticky top-0 z-30 border-b border-l border-rule bg-surface px-3 py-2 text-sm"
          >
            <span className="block truncate font-semibold">{professional.name}</span>
            <span className="block truncate text-[13px] text-graphite tabular-nums">
              {windows.length
                ? windows.map((w) => `${formatMinutes(w.start)}–${formatMinutes(w.end)}`).join(', ')
                : 'Não atende neste dia'}
            </span>
          </div>
        ))}

        {/* Time gutter: the hours are the one typographic accent of the screen */}
        <div className="sticky left-0 z-20 bg-surface" style={{ height }} aria-hidden>
          {labels
            .filter((minutes) => !showNow || Math.abs(minutes - now) >= NOW_LABEL_CLEARANCE)
            .map((minutes) => (
              <div key={minutes} className="absolute right-3 -translate-y-1/2 tabular-nums" style={{ top: top(minutes) }}>
                {minutes % 60 === 0 ? (
                  <span className="text-[15px] font-semibold text-ink">{formatMinutes(minutes)}</span>
                ) : (
                  <span className="text-xs text-graphite">{formatMinutes(minutes).slice(3)}</span>
                )}
              </div>
            ))}
          {showNow && (
            <div
              className="absolute right-1 z-10 -translate-y-1/2 rounded bg-brand-fg px-1 text-[11px] font-semibold text-paper tabular-nums"
              style={{ top: top(now) }}
            >
              {formatMinutes(now)}
            </div>
          )}
        </div>

        {columns.map(({ professional, windows, blocks, bookable }) => {
          const placed = placeInLanes(timed.filter((t) => t.appointment.professional === professional.id))
          const closed = subtract([range], windows)
          const open = subtract(bookable, [{ start: 0, end: pastUntil }])
          return (
            <div key={professional.id} className="relative border-l border-rule" style={{ height }}>
              {/* Outside working hours: shaded, nothing to click. */}
              {closed.map((interval) => (
                <div
                  key={`closed-${interval.start}`}
                  aria-hidden
                  className="hatch absolute inset-x-0 bg-paper"
                  style={{ top: top(interval.start), height: span(interval) }}
                />
              ))}
              {pastBand.end > pastBand.start && (
                <div
                  aria-hidden
                  // The page background recedes in both themes (an ink tint would brighten in dark mode).
                  className="absolute inset-x-0 bg-paper/60"
                  style={{ top: top(pastBand.start), height: span(pastBand) }}
                />
              )}

              {/* Grid lines, then a button on every cell that has bookable time. */}
              {slots.map((minutes) => {
                const cell = { start: minutes, end: minutes + SLOT_MINUTES }
                const lineClass = minutes % 60 === 0 ? 'border-rule' : 'border-dashed border-rule/70'
                const style = { top: top(minutes), height: SLOT_MINUTES * PX_PER_MINUTE }
                const free = open
                  .filter((interval) => overlaps(interval, cell))
                  .reduce((total, i) => total + Math.min(i.end, cell.end) - Math.max(i.start, cell.start), 0)
                if (free < MIN_BOOKABLE_MINUTES) {
                  return <div key={minutes} aria-hidden className={cn('absolute inset-x-0 border-t', lineClass)} style={style} />
                }
                return (
                  <button
                    key={minutes}
                    type="button"
                    onClick={() => onSelectSlot(professional, minutes)}
                    className={cn(
                      'group absolute inset-x-0 flex items-start justify-end border-t p-1 text-brand-fg hover:bg-brand-soft',
                      lineClass,
                    )}
                    style={style}
                  >
                    <Plus className="size-3.5 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden />
                    <span className="sr-only">
                      Agendar com {professional.name} às {formatMinutes(minutes)}
                    </span>
                  </button>
                )
              })}
              <div aria-hidden className="absolute inset-x-0 border-t border-rule" style={{ top: top(range.end) }} />

              {/* Time off: shown so nobody wonders why the slot is not offered. */}
              {blocks
                .filter((interval) => interval.end > range.start && interval.start < range.end)
                .map(({ block, ...interval }) => (
                  <div
                    key={block.id}
                    className="hatch-strong absolute inset-x-[3px] z-[5] overflow-hidden rounded-md border border-rule-strong bg-paper px-2 py-1 text-[13px] leading-tight text-graphite"
                    style={{ top: top(interval.start) + 1, height: Math.max(span(interval) - 2, 20) }}
                  >
                    <span className="font-medium text-ink">Bloqueado</span>
                    {block.reason && <span className="block truncate">{block.reason}</span>}
                  </div>
                ))}

              {placed.map(({ item, lane, lanes }) => {
                const { appointment, start, end } = item
                const blockHeight = Math.max((end - start) * PX_PER_MINUTE - 2, 22)
                const compact = blockHeight < 44
                const startTime = formatTime(appointment.starts_at, timeZone)
                const endTime = formatTime(appointment.ends_at, timeZone)
                const StatusIcon = STATUS_ICONS[appointment.status]
                const over = end <= pastUntil
                return (
                  <button
                    key={appointment.id}
                    type="button"
                    onClick={() => onSelectAppointment(appointment)}
                    title={`${appointment.customer_name}, ${startTime}–${endTime}, ${appointment.service_name} (${STATUS_LABELS[appointment.status]})`}
                    className={cn(
                      'absolute z-10 overflow-hidden rounded-md border py-1 pr-1.5 pl-3 text-left text-[13px] leading-tight',
                      'before:absolute before:inset-y-0 before:left-0 before:w-1 hover:shadow-sm',
                      STATUS_STYLES[appointment.status],
                      // Finished ones recede so the next appointment stands out.
                      over && 'opacity-60 hover:opacity-100 focus-visible:opacity-100',
                    )}
                    style={{
                      top: top(start) + 1,
                      height: blockHeight,
                      left: `calc(${(lane / lanes) * 100}% + 3px)`,
                      width: `calc(${100 / lanes}% - 6px)`,
                    }}
                  >
                    <span className={cn('block truncate font-semibold', compact && 'inline')}>
                      {StatusIcon && <StatusIcon className="mr-1 inline size-3.5 align-[-2px]" aria-hidden />}
                      {appointment.customer_name}
                    </span>
                    <span className={cn('block truncate text-graphite', compact && 'ml-1.5 inline')}>
                      <span className="tabular-nums">{compact ? startTime : `${startTime}–${endTime}`}</span>{' '}
                      {appointment.service_name}
                    </span>
                    <span className="sr-only">, {STATUS_LABELS[appointment.status]}</span>
                  </button>
                )
              })}

              {showNow && (
                <div className="pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-brand-fg" style={{ top: top(now) }} />
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
