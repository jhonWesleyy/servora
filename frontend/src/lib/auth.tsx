import { useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'

import { api, onSessionEnded, refreshAccessToken, setAccessToken, setTenantId } from './api'
import type { Me } from './types'

type AuthState =
  | { status: 'loading'; me: null }
  /** `expired`: the session ended on its own (refresh failed), not by logging out. */
  | { status: 'anonymous'; me: null; reason?: 'expired' }
  | { status: 'authenticated'; me: Me }

interface AuthContextValue {
  state: AuthState
  login: (email: string, password: string) => Promise<void>
  logout: () => Promise<void>
  /** Accepts an invitation link and logs in as that person; resolves to the tenant joined. */
  acceptInvitation: (token: string, body: { full_name?: string; password: string }) => Promise<string>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [state, setState] = useState<AuthState>({ status: 'loading', me: null })

  const endSession = useCallback(
    (reason?: 'expired') => {
      setAccessToken(null)
      setTenantId(null)
      queryClient.clear()
      setState({ status: 'anonymous', me: null, reason })
    },
    [queryClient],
  )

  // On page load the access token is gone (memory only); the refresh cookie restores the session.
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const token = await refreshAccessToken()
      if (cancelled) return
      if (!token) return setState({ status: 'anonymous', me: null })
      try {
        const me = await api<Me>('/me/')
        if (!cancelled) setState({ status: 'authenticated', me })
      } catch {
        if (!cancelled) setState({ status: 'anonymous', me: null })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => onSessionEnded(() => endSession('expired')), [endSession])

  const login = useCallback(async (email: string, password: string) => {
    const { access } = await api<{ access: string }>('/auth/login/', {
      method: 'POST',
      body: { email, password },
      retryOnUnauthorized: false,
    })
    setAccessToken(access)
    const me = await api<Me>('/me/')
    setState({ status: 'authenticated', me })
  }, [])

  const acceptInvitation = useCallback(
    async (token: string, body: { full_name?: string; password: string }) => {
      const { access, tenant_id } = await api<{ access: string; tenant_id: string }>(
        `/auth/invitations/${encodeURIComponent(token)}/accept/`,
        { method: 'POST', body, retryOnUnauthorized: false },
      )
      // Whoever was logged in on this browser before is replaced by the invited person.
      queryClient.clear()
      setAccessToken(access)
      const me = await api<Me>('/me/')
      setState({ status: 'authenticated', me })
      return tenant_id
    },
    [queryClient],
  )

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout/', { method: 'POST', retryOnUnauthorized: false })
    } finally {
      endSession()
    }
  }, [endSession])

  return <AuthContext value={{ state, login, logout, acceptInvitation }}>{children}</AuthContext>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>')
  return context
}
