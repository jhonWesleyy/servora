import { useSearchParams } from 'react-router'

import { useDebouncedValue } from './useDebouncedValue'

export interface UrlFilters {
  search: string
  /** `search` depois que o usuário para de digitar: é o que vai para a consulta. */
  debounced: string
  /** Situação escolhida, ou '' quando o valor da URL não é uma das opções. */
  status: string
  update: (key: 'busca' | 'status', value: string) => void
}

/**
 * Busca (`?busca=`) e filtro de situação (`?status=`) guardados na URL, para que
 * "voltar" de um registro devolva a lista exatamente como estava.
 */
export function useUrlFilters(statuses: readonly string[]): UrlFilters {
  const [params, setParams] = useSearchParams()
  const search = params.get('busca') ?? ''
  const statusParam = params.get('status') ?? ''
  const update = (key: 'busca' | 'status', value: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (value) next.set(key, value)
        else next.delete(key)
        return next
      },
      { replace: true },
    )
  return {
    search,
    debounced: useDebouncedValue(search),
    status: statuses.includes(statusParam) ? statusParam : '',
    update,
  }
}
