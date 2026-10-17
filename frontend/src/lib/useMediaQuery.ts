import { useSyncExternalStore } from 'react'

/** Resultado ao vivo de uma media query, ex.: useMediaQuery('(min-width: 768px)'). */
export function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (onChange) => {
      const media = window.matchMedia(query)
      media.addEventListener('change', onChange)
      return () => media.removeEventListener('change', onChange)
    },
    () => window.matchMedia(query).matches,
    () => true,
  )
}
