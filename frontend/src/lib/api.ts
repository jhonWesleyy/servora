/**
 * HTTP client for the Django Core API.
 *
 * Auth model (see core_saas/identity/auth.py): the access token lives only in
 * memory here; the refresh token is an httpOnly cookie the browser sends to
 * /api/v1/auth/ by itself. On a 401 the client refreshes once (shared by all
 * concurrent requests) and retries; if that fails, listeners are told the
 * session is over.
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

  /** Field errors from a DRF 400, e.g. `{ phone: "Telefone inválido." }`. */
  get fieldErrors(): Record<string, string> {
    if (this.status !== 400 || !isRecord(this.data)) return {}
    return Object.fromEntries(
      Object.entries(this.data)
        .filter(([key]) => key !== 'detail' && key !== 'non_field_errors')
        .map(([key, value]) => [key, firstMessage(value) ?? 'Valor inválido.']),
    )
  }
}

/** Ask for a new access token using the refresh cookie. Concurrent callers share one request. */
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
  /** Set to false for endpoints where a 401 means "wrong credentials", not "token expired". */
  retryOnUnauthorized?: boolean
}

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
  if (status === 429) return 'Muitas tentativas seguidas. Aguarde um minuto e tente de novo.'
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
