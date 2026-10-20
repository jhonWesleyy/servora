/**
 * Cliente HTTP do Django Core: único ponto de saída do frontend para a API.
 *
 * Modelo de autenticação (ver core_saas/identity/auth.py): o access token fica
 * só em memória aqui; o refresh token é um cookie httpOnly que o navegador envia
 * sozinho para /api/v1/auth/. Num 401 o cliente renova o token uma vez
 * (compartilhado entre requisições simultâneas) e tenta de novo; se não der,
 * avisa os ouvintes de que a sessão acabou.
 */

const BASE = '/api/v1'

let accessToken: string | null = null
let tenantId: string | null = null
let refreshing: Promise<string | null> | null = null
const sessionEndedListeners = new Set<() => void>()

export function setAccessToken(token: string | null) {
  accessToken = token
}

export function setTenantId(id: string | null) {
  tenantId = id
}

/** Avisa quando a sessão acabou sozinha (renovação falhou); devolve a função para cancelar o aviso. */
export function onSessionEnded(listener: () => void) {
  sessionEndedListeners.add(listener)
  return () => {
    sessionEndedListeners.delete(listener)
  }
}

export class ApiError extends Error {
  readonly status: number
  readonly data: unknown

  constructor(status: number, data: unknown) {
    super(errorMessage(status, data))
    this.status = status
    this.data = data
  }

  /** Erros por campo de um 400 do DRF, ex.: `{ phone: "Telefone inválido." }`. */
  get fieldErrors(): Record<string, string> {
    if (this.status !== 400 || !isRecord(this.data)) return {}
    return Object.fromEntries(
      Object.entries(this.data)
        .filter(([key]) => key !== 'detail' && key !== 'non_field_errors')
        .map(([key, value]) => [key, firstMessage(value) ?? 'Valor inválido.']),
    )
  }
}

/** Pede um novo access token usando o cookie de refresh. Chamadas simultâneas compartilham uma só requisição. */
export function refreshAccessToken(): Promise<string | null> {
  refreshing ??= fetch(`${BASE}/auth/refresh/`, { method: 'POST', credentials: 'include' })
    .then(async (response) => (response.ok ? ((await response.json()) as { access: string }).access : null))
    .catch(() => null)
    .then((token) => {
      accessToken = token
      return token
    })
    .finally(() => {
      refreshing = null
    })
  return refreshing
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  body?: unknown
  query?: Record<string, string | number | undefined | null>
  /** `false` nos endpoints em que 401 significa "credenciais erradas", e não "token expirado". */
  retryOnUnauthorized?: boolean
}

/**
 * Chamada à API com token, cabeçalho da empresa e renovação automática da sessão.
 * Lança `ApiError` em respostas de erro (com a mensagem pronta para o usuário).
 */
export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, query, retryOnUnauthorized = true } = options
  const url = BASE + path + queryString(query)

  const send = () => {
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`
    if (tenantId) headers['X-Tenant-ID'] = tenantId
    return fetch(url, {
      method,
      headers,
      credentials: 'include',
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  }

  let response = await send()
  if (response.status === 401 && retryOnUnauthorized) {
    if (await refreshAccessToken()) {
      response = await send()
    } else {
      sessionEndedListeners.forEach((listener) => listener())
    }
  }

  if (response.status === 204) return undefined as T
  const data: unknown = await response.json().catch(() => null)
  if (!response.ok) throw new ApiError(response.status, data)
  return data as T
}

function queryString(query: RequestOptions['query']) {
  if (!query) return ''
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value))
  }
  const text = params.toString()
  return text ? `?${text}` : ''
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function firstMessage(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return firstMessage(value[0])
  if (isRecord(value)) return firstMessage(Object.values(value)[0])
  return undefined
}

function errorMessage(status: number, data: unknown): string {
  if (status === 429) return 'Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.'
  if (status >= 500 || status === 0) return 'O servidor não respondeu como esperado. Tente de novo em instantes.'
  if (isRecord(data)) {
    const message = firstMessage(data.detail) ?? firstMessage(data.non_field_errors) ?? firstMessage(data)
    if (message) return message
  }
  const message = firstMessage(data)
  if (message) return message
  if (status === 403) return 'Você não tem permissão para esta ação.'
  if (status === 404) return 'Não encontrado.'
  return 'Não foi possível concluir a ação.'
}

/** Mensagem para o usuário a partir de qualquer falha: a do servidor, ou "sem conexão". */
export function describeError(exception: unknown) {
  return exception instanceof ApiError ? exception.message : 'Sem conexão com o servidor. Tente de novo.'
}

/** Próxima página de uma listagem paginada do DRF (lida do link `next`), para `useInfiniteQuery`. */
export function nextPageParam(page: { next: string | null }) {
  return page.next ? Number(new URL(page.next, window.location.origin).searchParams.get('page')) : undefined
}
