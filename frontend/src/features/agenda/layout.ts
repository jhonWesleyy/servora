/**
 * Geometria da grade do dia. Tudo em minutos desde a meia-noite local (fuso da
 * empresa); o componente multiplica por PX_PER_MINUTE.
 *
 * O que pode ser agendado espelha a regra da API (scheduling/services.py::check_slot):
 * dentro do expediente do profissional naquele dia da semana e fora dos bloqueios.
 */

export const PX_PER_MINUTE = 1.6 // 30 min = 48px: cabem duas linhas de texto num bloco curto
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

/** Segunda=0 … domingo=6, igual a WorkingHours.weekday no Django. */
export function weekdayOf(day: string) {
  return (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7
}

export function overlaps(a: Interval, b: Interval) {
  return a.start < b.end && b.start < a.end
}

/** Cópia ordenada de `intervals`, com os que se tocam unidos. */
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

/** Partes de `base` que `cuts` não cobre. */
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

/** Janelas de trabalho de um profissional em `weekday`. */
export function workingWindows(shifts: Shift[], professionalId: string, weekday: number): Interval[] {
  return merge(
    shifts
      .filter((shift) => shift.professional === professionalId && shift.weekday === weekday)
      .map((shift) => ({ start: parseClock(shift.start_time), end: parseClock(shift.end_time) })),
  )
}

/**
 * Horas exibidas na grade: da abertura mais cedo ao fechamento mais tarde entre os
 * profissionais que trabalham no dia (08:00–20:00 quando ninguém trabalha),
 * alargadas em horas cheias para caber horários fora disso e o "agora" quando perto.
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
 * Faixas lado a lado para itens que se sobrepõem numa coluna. Horários em aberto
 * nunca se sobrepõem (o banco proíbe), mas uma falta libera o horário, então um
 * novo agendamento pode ficar por cima dela.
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
