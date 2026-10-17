/**
 * Modelo do editor de expediente semanal: uma lista de intervalos "HH:MM" por dia
 * (segunda=0, como no Django). A validação espelha o WeekSerializer da API para
 * explicar problemas antes de salvar; a API continua com a palavra final.
 */
import type { WeekInterval } from './api'

export const WEEKDAYS = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo']

export interface DraftInterval {
  start: string
  end: string
}

export type Week = DraftInterval[][]

export function emptyWeek(): Week {
  return WEEKDAYS.map(() => [])
}

export function weekFromApi(intervals: WeekInterval[]): Week {
  const week = emptyWeek()
  for (const interval of intervals) {
    week[interval.weekday].push({ start: interval.start_time.slice(0, 5), end: interval.end_time.slice(0, 5) })
  }
  return week.map((day) => day.sort((a, b) => a.start.localeCompare(b.start)))
}

export function weekToApi(week: Week): WeekInterval[] {
  return week.flatMap((day, weekday) => day.map((i) => ({ weekday, start_time: i.start, end_time: i.end })))
}

/** Problemas por dia da semana (índice → mensagem); vazio quando a semana pode ser salva. */
export function validateWeek(week: Week): Record<number, string> {
  const problems: Record<number, string> = {}
  week.forEach((day, weekday) => {
    if (day.some((i) => !i.start || !i.end)) {
      problems[weekday] = 'Preencha início e fim de todos os intervalos.'
      return
    }
    if (day.some((i) => i.start >= i.end)) {
      problems[weekday] = 'O fim precisa ser depois do início.'
      return
    }
    const sorted = [...day].sort((a, b) => a.start.localeCompare(b.start))
    if (sorted.some((i, index) => index > 0 && i.start < sorted[index - 1].end)) {
      problems[weekday] = 'Há intervalos sobrepostos neste dia.'
    }
  })
  return problems
}

/** "09:00–12:00, 13:00–19:00" ou "Não atende". */
export function describeDay(day: DraftInterval[]) {
  return day.length ? day.map((i) => `${i.start}–${i.end}`).join(', ') : 'Não atende'
}
