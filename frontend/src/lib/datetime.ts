/**
 * Date helpers. Agenda times are shown in the tenant's timezone (Tenant.timezone),
 * not the browser's, so a receptionist in another zone still sees the shop's day.
 * Calendar days travel as "YYYY-MM-DD" strings, the format the API filters use.
 */
import { addDays, format, parseISO } from 'date-fns'
import { ptBR } from 'date-fns/locale'

function parts(date: Date, timeZone: string) {
  const values = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)
  const get = (type: Intl.DateTimeFormatPartTypes) => values.find((part) => part.type === type)?.value ?? '00'
  return { day: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')), minute: Number(get('minute')) }
}

/** Today's calendar day in `timeZone`, as YYYY-MM-DD. */
export function todayIn(timeZone: string, now: Date = new Date()) {
  return parts(now, timeZone).day
}

/** Calendar day (YYYY-MM-DD) of an instant, in `timeZone`. */
export function dayOf(iso: string, timeZone: string) {
  return parts(new Date(iso), timeZone).day
}

/** Minutes since local midnight in `timeZone` (e.g. 09:30 → 570). */
export function minutesOfDay(value: string | Date, timeZone: string) {
  const { hour, minute } = parts(typeof value === 'string' ? new Date(value) : value, timeZone)
  return hour * 60 + minute
}

export function formatTime(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat('pt-BR', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(
    new Date(iso),
  )
}

export function formatMinutes(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

export function shiftDay(day: string, amount: number) {
  return format(addDays(parseISO(day), amount), 'yyyy-MM-dd')
}

/** "quinta-feira, 16 de outubro" */
export function formatDayLong(day: string) {
  return format(parseISO(day), "EEEE, d 'de' MMMM", { locale: ptBR })
}

export function isValidDay(value: string | null): value is string {
  return !!value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(parseISO(value).getTime())
}
