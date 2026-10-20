import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { ErrorMessage, Spinner } from '@/components/ui/feedback'
import { Input } from '@/components/ui/input'
import { ApiError, api, describeError } from '@/lib/api'
import { useAuth } from '@/lib/auth'

import { AuthFrame } from './AuthFrame'

const loginLink = (
  <Link to="/entrar" className="mt-6 inline-block text-sm font-medium text-brand-fg hover:underline">
    Voltar para o login
  </Link>
)

/** /esqueci-senha: pede o link de nova senha. A resposta é a mesma exista ou não a conta. */
export function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const request = useMutation({
    mutationFn: (address: string) =>
      api<{ detail: string }>('/auth/password/forgot/', {
        method: 'POST',
        body: { email: address },
        retryOnUnauthorized: false,
      }),
  })

  if (request.isSuccess) {
    return (
      <AuthFrame>
        <h1 className="mt-6 text-2xl font-semibold tracking-tight">Confira seu e-mail</h1>
        <p className="mt-2 text-sm text-graphite">
          Se {request.variables} tiver conta no AtendePro, enviamos um link para criar uma nova senha. Ele vale 2
          horas. Não chegou em alguns minutos? Confira a caixa de spam.
        </p>
        {loginLink}
      </AuthFrame>
    )
  }

  return (
    <AuthFrame>
      <h1 className="mt-6 text-2xl font-semibold tracking-tight">Esqueci minha senha</h1>
      <p className="mt-1 text-sm text-graphite">Informe o e-mail da sua conta para receber o link de nova senha.</p>
      <form
        noValidate
        className="mt-6 grid gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          const address = email.trim()
          if (!/^\S+@\S+\.\S+$/.test(address)) return setError('Informe um e-mail válido.')
          setError(null)
          request.mutate(address)
        }}
      >
        <Field label="E-mail" error={error ?? undefined}>
          <Input type="email" autoFocus autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} />
        </Field>
        <ErrorMessage>{request.isError ? describeError(request.error) : null}</ErrorMessage>
        <Button type="submit" disabled={request.isPending} className="mt-1 h-10">
          {request.isPending ? 'Enviando…' : 'Enviar link'}
        </Button>
      </form>
      {loginLink}
    </AuthFrame>
  )
}

/** /redefinir-senha/:token: cria a nova senha pelo link do e-mail e já entra. */
export function ResetPasswordPage() {
  const { token = '' } = useParams()
  const account = useQuery({
    queryKey: ['password-reset', token],
    queryFn: () =>
      api<{ email: string }>(`/auth/password/reset/${encodeURIComponent(token)}/`, { retryOnUnauthorized: false }),
    retry: false,
    staleTime: Infinity,
  })

  return (
    <AuthFrame>
      {account.isPending ? (
        <Spinner className="mt-6 flex" label="Abrindo link" />
      ) : account.isError ? (
        <>
          <h1 className="mt-6 text-2xl font-semibold tracking-tight">Link indisponível</h1>
          <p className="mt-2 text-sm text-graphite">
            {account.error instanceof ApiError && account.error.status === 404
              ? 'Este link expirou ou já foi usado. Peça outro em "Esqueci minha senha".'
              : 'Não foi possível abrir o link. Verifique a internet e recarregue a página.'}
          </p>
          <Link to="/esqueci-senha" className="mt-6 inline-block text-sm font-medium text-brand-fg hover:underline">
            Pedir outro link
          </Link>
        </>
      ) : (
        <ResetForm token={token} email={account.data.email} />
      )}
    </AuthFrame>
  )
}

function ResetForm({ token, email }: { token: string; email: string }) {
  const { resetPassword } = useAuth()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({})
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const submit = async () => {
    const found: typeof errors = {}
    if (!password) found.password = 'Informe a nova senha.'
    else if (password !== confirm) found.confirm = 'As senhas não conferem.'
    setErrors(found)
    setError(null)
    if (Object.keys(found).length) return

    setSubmitting(true)
    try {
      await resetPassword(token, password)
      navigate('/', { replace: true })
    } catch (exception) {
      if (exception instanceof ApiError && exception.fieldErrors.password) {
        setErrors({ password: exception.fieldErrors.password })
      } else {
        setError(describeError(exception))
      }
      setSubmitting(false)
    }
  }

  return (
    <>
      <h1 className="mt-6 text-2xl font-semibold tracking-tight">Criar nova senha</h1>
      <p className="mt-1 text-sm text-graphite">
        Ao salvar, você entra com a nova senha e as outras sessões desta conta são encerradas.
      </p>
      <form
        noValidate
        className="mt-6 grid gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <Field label="E-mail">
          <Input type="email" autoComplete="username" value={email} readOnly />
        </Field>
        <Field
          label="Nova senha"
          hint="Pelo menos 8 caracteres, sem ser só números ou uma senha comum."
          error={errors.password}
        >
          <Input
            type="password"
            autoFocus
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </Field>
        <Field label="Repita a senha" error={errors.confirm}>
          <Input type="password" autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} />
        </Field>
        <ErrorMessage>{error}</ErrorMessage>
        <Button type="submit" disabled={submitting} className="mt-1 h-10">
          {submitting ? 'Salvando…' : 'Salvar e entrar'}
        </Button>
      </form>
    </>
  )
}
