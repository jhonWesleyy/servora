import { useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'

import { api, onSessionEnded, refreshAccessToken, setAccessToken, setTenantId } from './api'
import type { Me } from './types'

type AuthState =
  | { status: 'loading'; me: null }
  | { status: 'anonymous'; me: null }
  | { status: 'authenticated'; me: Me }

interface AuthContextValue {
  state: AuthState
  login: (email: string, password: string) => Promise<void>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [state, setState] = useState<AuthState>({ status: 'loading', me: null })

  const endSession = useCallback(() => {
    setAccessToken(null)
    setTenantId(null)
    queryClient.clear()
    setState({ status: 'anonymous', me: null })
  }, [queryClient])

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

  useEffect(() => onSessionEnded(endSession), [endSession])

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

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout/', { method: 'POST', retryOnUnauthorized: false })
    } finally {
      endSession()
    }
  }, [endSession])

  return <AuthContext value={{ state, login, logout }}>{children}</AuthContext>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>')
  return context
}
