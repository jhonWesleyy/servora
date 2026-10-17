import { useEffect, useState } from 'react'

/** `value`, atualizado só depois de ficar `delay` ms sem mudar (ex.: busca enquanto digita). */
export function useDebouncedValue<T>(value: T, delay = 300) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return debounced
}
