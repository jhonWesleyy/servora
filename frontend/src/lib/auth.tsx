import { useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

import { api, onSessionEnded, refreshAccessToken, setAccessToken, setTenantId } from './api'
import type { Me } from './types'

type AuthState =
  | { status: 'loading'; me: null }
  /** `expired`: a sessão acabou sozinha (a renovação falhou), não por "Sair". */
  | { status: 'anonymous'; me: null; reason?: 'expired' }
  | { status: 'authenticated'; me: Me }

interface AuthContextValue {
  state: AuthState
  login: (email: string, password: string) => Promise<void>
  logout: () => Promise<void>
  /** Aceita um convite e entra como a pessoa convidada; devolve o id da empresa em que ela entrou. */
  acceptInvitation: (
    token: string,
    body: { full_name?: string; password: string; email_proof?: string },
  ) => Promise<string>
  /** Cria a nova senha pelo link do e-mail e entra com ela. */
  resetPassword: (token: string, password: string) => Promise<void>
  /** Relê `/me/` (ex.: depois de confirmar o e-mail). */
  reloadMe: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

/** Estado da sessão (carregando, anônimo ou autenticado) e as ações de entrar, sair e aceitar convite. */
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

  // Ao abrir a página o access token não existe (só vive em memória); o cookie de refresh restaura a sessão.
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

  /** Troca quem está conectado neste navegador pela conta do novo access token. */
  const startSession = useCallback(
    async (access: string) => {
      queryClient.clear()
      setAccessToken(access)
      const me = await api<Me>('/me/')
      setState({ status: 'authenticated', me })
    },
    [queryClient],
  )

  const acceptInvitation = useCallback(
    async (token: string, body: { full_name?: string; password: string; email_proof?: string }) => {
      const { access, tenant_id } = await api<{ access: string; tenant_id: string }>(
        `/auth/invitations/${encodeURIComponent(token)}/accept/`,
        { method: 'POST', body, retryOnUnauthorized: false },
      )
      await startSession(access)
      return tenant_id
    },
    [startSession],
  )

  const resetPassword = useCallback(
    async (token: string, password: string) => {
      const { access } = await api<{ access: string }>(`/auth/password/reset/${encodeURIComponent(token)}/`, {
        method: 'POST',
        body: { password },
        retryOnUnauthorized: false,
      })
      await startSession(access)
    },
    [startSession],
  )

  const reloadMe = useCallback(async () => {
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

  // Valor memorizado: sem isso, cada renderização daqui renderizaria de novo todas as telas que usam `useAuth`.
  const value = useMemo(
    () => ({ state, login, logout, acceptInvitation, resetPassword, reloadMe }),
    [state, login, logout, acceptInvitation, resetPassword, reloadMe],
  )
  return <AuthContext value={value}>{children}</AuthContext>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth precisa estar dentro de <AuthProvider>')
  return context
}
