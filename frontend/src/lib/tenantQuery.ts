/**
 * Chaves do TanStack Query isoladas por empresa.
 *
 * Toda chave começa com o id da empresa atual: ao trocar de empresa, nada em
 * cache de uma aparece na outra. Use estes hooks em vez de montar chaves à mão.
 */
import { useQueryClient } from '@tanstack/react-query'

import { useTenant } from './tenant'

/** `[idDaEmpresa, ...partes]`, a chave de qualquer consulta de dados da empresa. */
export function useTenantKey(...parts: unknown[]) {
  return [useTenant().membership?.tenant_id, ...parts]
}

/** Devolve uma função que invalida os grupos de dados da empresa atual (ex.: 'customers'). */
export function useInvalidateTenantData() {
  const queryClient = useQueryClient()
  const tenantId = useTenant().membership?.tenant_id
  return (...groups: string[]) =>
    Promise.all(groups.map((group) => queryClient.invalidateQueries({ queryKey: [tenantId, group] })))
}
