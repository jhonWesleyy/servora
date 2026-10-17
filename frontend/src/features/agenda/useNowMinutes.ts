import { useEffect, useState } from 'react'

import { minutesOfDay } from '@/lib/datetime'

/** Minuto atual do dia em `timeZone`, renderizando de novo a cada 30 s enquanto `enabled`. */
export function useNowMinutes(timeZone: string, enabled: boolean) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!enabled) return
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [enabled])
  return enabled ? minutesOfDay(new Date(now), timeZone) : undefined
}
