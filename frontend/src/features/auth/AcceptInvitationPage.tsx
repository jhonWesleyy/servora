import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { ErrorMessage, Spinner } from '@/components/ui/feedback'
import { Input } from '@/components/ui/input'
import { ROLE_LABELS } from '@/features/tenants/SelectTenantPage'
import { ApiError, api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { useTenant } from '@/lib/tenant'
import type { InvitationPreview } from '@/lib/types'

/** /convite/:token: create an account (or confirm an existing one) and join the company. */
export function AcceptInvitationPage() {
  const { token = '' } = useParams()
  const preview = useQuery({
    queryKey: ['invitation', token],
    queryFn: () =>
      api<InvitationPreview>(`/auth/invitations/${encodeURIComponent(token)}/`, { retryOnUnauthorized: false }),
    retry: false,
    staleTime: Infinity,
  })

  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="w-full max-w-sm">
        <p className="text-[15px] font-semibold tracking-tight text-brand-fg">AtendePro</p>
        {preview.isPending ? (
          <Spinner className="mt-6 flex" label="Abrindo convite" />
        ) : preview.isError ? (
          <>
            <h1 className="mt-6 text-2xl font-semibold tracking-tight">Convite indisponível</h1>
            <p className="mt-2 text-sm text-graphite">
              {preview.error instanceof ApiError && preview.error.status === 404
                ? 'Este link expirou, já foi usado ou foi cancelado. Peça um novo a quem convidou você.'
                : 'Não foi possível abrir o convite. Verifique a internet e recarregue a página.'}
            </p>
            <Link to="/entrar" className="mt-6 inline-block text-sm font-medium text-brand-fg hover:underline">
              Ir para o login
            </Link>
          </>
        ) : (
          <AcceptForm token={token} invitation={preview.data} />
        )}
      </div>
    </main>
  )
}

function AcceptForm({ token, invitation }: { token: string; invitation: InvitationPreview }) {
  const { state, acceptInvitation } = useAuth()
  const { select } = useTenant()
  const navigate = useNavigate()
  const [fullName, setFullName] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<{ full_name?: string; password?: string; confirm?: string }>({})
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const newAccount = !invitation.has_account
  const otherSession = state.status === 'authenticated' && state.me.email !== invitation.email

  const submit = async () => {
    const found: typeof errors = {}
    if (newAccount && fullName.trim().length < 2) found.full_name = 'Informe seu nome.'
    if (!password) found.password = 'Informe a senha.'
    if (newAccount && password && password !== confirm) found.confirm = 'As senhas não conferem.'
    setErrors(found)
    setError(null)
    if (Object.keys(found).length) return

    setSubmitting(true)
    try {
      const tenantId = await acceptInvitation(token, newAccount ? { full_name: fullName.trim(), password } : { password })
      select(tenantId)
      navigate('/agenda', { replace: true })
    } catch (exception) {
      if (exception instanceof ApiError) {
        const fields = exception.fieldErrors
        setErrors({ full_name: fields.full_name, password: fields.password })
        if (!fields.full_name && !fields.password) setError(exception.message)
      } else {
        setError('Sem conexão com o servidor. Verifique a internet.')
      }
      setSubmitting(false)
    }
  }

  return (
    <>
      <h1 className="mt-6 text-2xl font-semibold tracking-tight">Entrar em {invitation.tenant_name}</h1>
      <p className="mt-1 text-sm text-graphite">
        Você foi convidado como {ROLE_LABELS[invitation.role].toLowerCase()}.{' '}
        {newAccount ? 'Crie sua senha para começar.' : 'Você já tem conta no AtendePro: confirme sua senha.'}
      </p>
      {otherSession && (
        <p className="mt-4 rounded-md bg-brand-soft px-3 py-2 text-sm">
          Este navegador está conectado como {state.me.email}. Ao aceitar, ele passa a usar a conta de {invitation.email}.
        </p>
      )}

      <form
        noValidate
        className="mt-6 grid gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <Field label="E-mail">
          <Input type="email" autoComplete="username" value={invitation.email} readOnly />
        </Field>
        {newAccount && (
          <Field label="Seu nome" error={errors.full_name}>
            <Input autoFocus autoComplete="name" value={fullName} onChange={(event) => setFullName(event.target.value)} />
          </Field>
        )}
        <Field
          label={newAccount ? 'Crie uma senha' : 'Sua senha'}
          hint={
            newAccount
              ? 'Pelo menos 8 caracteres, sem ser só números ou uma senha comum. Se este e-mail já tinha uma senha criada por outro convite, ela deixa de valer e os acessos anteriores precisam ser liberados de novo.'
              : undefined
          }
          error={errors.password}
        >
          <Input
            type="password"
            autoFocus={!newAccount}
            autoComplete={newAccount ? 'new-password' : 'current-password'}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </Field>
        {newAccount && (
          <Field label="Repita a senha" error={errors.confirm}>
            <Input type="password" autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} />
          </Field>
        )}
        <ErrorMessage>{error}</ErrorMessage>
        <Button type="submit" disabled={submitting} className="mt-1 h-10">
          {submitting ? 'Entrando…' : newAccount ? 'Criar acesso e entrar' : 'Aceitar e entrar'}
        </Button>
      </form>
    </>
  )
}
