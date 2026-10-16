import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError, api, onSessionEnded, setAccessToken, setTenantId } from './api'

function json(status: number, body: unknown) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('api', () => {
  beforeEach(() => {
    setAccessToken('old-token')
    setTenantId('tenant-1')
  })

  it('sends the bearer token and tenant header', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, { ok: true }))
    vi.stubGlobal('fetch', fetchMock)

    await api('/me/')

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/me/')
    expect(init.headers.Authorization).toBe('Bearer old-token')
    expect(init.headers['X-Tenant-ID']).toBe('tenant-1')
    expect(init.credentials).toBe('include')
  })

  it('refreshes once on 401 and retries with the new token', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json(401, { detail: 'expired' }))
      .mockResolvedValueOnce(json(200, { access: 'new-token' }))
      .mockResolvedValueOnce(json(200, { id: 1 }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(api('/me/')).resolves.toEqual({ id: 1 })
    expect(fetchMock.mock.calls[1][0]).toBe('/api/v1/auth/refresh/')
    expect(fetchMock.mock.calls[2][1].headers.Authorization).toBe('Bearer new-token')
  })

  it('shares one refresh between concurrent 401s', async () => {
    let refreshCalls = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        if (url.endsWith('/auth/refresh/')) {
          refreshCalls += 1
          return json(200, { access: 'new-token' })
        }
        const auth = (init.headers as Record<string, string>).Authorization
        return auth === 'Bearer new-token' ? json(200, { ok: true }) : json(401, {})
      }),
    )

    await Promise.all([api('/a/'), api('/b/'), api('/c/')])
    expect(refreshCalls).toBe(1)
  })

  it('ends the session when the refresh fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(json(401, {})).mockResolvedValueOnce(json(401, { detail: 'expired' })),
    )
    const ended = vi.fn()
    const unsubscribe = onSessionEnded(ended)

    await expect(api('/me/')).rejects.toBeInstanceOf(ApiError)
    expect(ended).toHaveBeenCalledOnce()
    unsubscribe()
  })

  it('does not refresh when asked not to (wrong password is not an expired session)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(401, { detail: 'E-mail ou senha inválidos.' }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(api('/auth/login/', { method: 'POST', body: {}, retryOnUnauthorized: false })).rejects.toThrow(
      'E-mail ou senha inválidos.',
    )
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('turns DRF errors into readable messages and field errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(400, { phone: ['Telefone inválido.'] })))
    const error = (await api('/crm/customers/', { method: 'POST', body: {} }).catch((e: unknown) => e)) as ApiError
    expect(error.message).toBe('Telefone inválido.')
    expect(error.fieldErrors).toEqual({ phone: 'Telefone inválido.' })
  })

  it('explains throttling', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(429, { detail: 'Request was throttled.' })))
    await expect(api('/x/')).rejects.toThrow('Muitas tentativas seguidas')
  })
})
