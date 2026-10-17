/**
 * Datas e horas. Os horários aparecem no fuso da empresa (Tenant.timezone), não no
 * do navegador: quem acessa de outro fuso continua vendo o dia do estabelecimento.
 * Dias trafegam como "AAAA-MM-DD", o formato dos filtros da API.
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

/** O dia de hoje em `timeZone`, como AAAA-MM-DD. */
export function todayIn(timeZone: string, now: Date = new Date()) {
  return parts(now, timeZone).day
}

/** O dia (AAAA-MM-DD) de um instante, em `timeZone`. */
export function dayOf(iso: string, timeZone: string) {
  return parts(new Date(iso), timeZone).day
}

/** Minutos desde a meia-noite local em `timeZone` (ex.: 09:30 → 570). */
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

/**
 * O instante em que o relógio local marca `day` `time` em `timeZone`, em ISO (UTC).
 * Usado para horários digitados no horário da empresa (ex.: bloqueios).
 */
export function zonedInstant(day: string, time: string, timeZone: string) {
  const [year, month, date] = day.split('-').map(Number)
  const [hour, minute] = time.split(':').map(Number)
  const wall = Date.UTC(year, month - 1, date, hour, minute)
  // Diferença do fuso num instante, em ms (relógio local menos UTC).
  const offsetAt = (instant: number) => {
    const { day: d, hour: h, minute: m } = parts(new Date(instant), timeZone)
    const [y, mo, da] = d.split('-').map(Number)
    return Date.UTC(y, mo - 1, da, h, m) - instant
  }
  let instant = wall - offsetAt(wall)
  instant = wall - offsetAt(instant) // a segunda passada acerta as mudanças de horário de verão
  return new Date(instant).toISOString()
}

/** "12 de out." em `timeZone`, com o ano quando não é o atual: "12 de out. de 2025". */
export function formatDateShort(iso: string, timeZone: string, now: Date = new Date()) {
  const sameYear = todayIn(timeZone, now).slice(0, 4) === dayOf(iso, timeZone).slice(0, 4)
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    day: 'numeric',
    month: 'short',
    year: sameYear ? undefined : 'numeric',
  }).format(new Date(iso))
}

/** "13 a 19 de outubro", "29 de setembro a 5 de outubro"; o ano só aparece quando muda. */
export function formatDayRange(first: string, last: string) {
  const a = parseISO(first)
  const b = parseISO(last)
  const sameYear = a.getFullYear() === b.getFullYear()
  const sameMonth = sameYear && a.getMonth() === b.getMonth()
  const end = format(b, "d 'de' MMMM", { locale: ptBR })
  if (sameMonth) return `${format(a, 'd')} a ${end}`
  if (sameYear) return `${format(a, "d 'de' MMMM", { locale: ptBR })} a ${end}`
  return `${format(a, "d 'de' MMMM 'de' yyyy", { locale: ptBR })} a ${format(b, "d 'de' MMMM 'de' yyyy", { locale: ptBR })}`
}

/**
 * Um dia sem horário (validade, previsão), como "30 de out." ou "30 de out. de 2025".
 * Formatado em UTC de propósito: a data não tem fuso, então não pode "virar" de dia.
 */
export function formatDayShort(day: string, now: Date = new Date()) {
  const sameYear = day.slice(0, 4) === String(now.getFullYear())
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: sameYear ? undefined : 'numeric',
  }).format(new Date(`${day}T00:00:00Z`))
}
