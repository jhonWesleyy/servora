import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router'
import { z } from 'zod'

import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { ErrorMessage } from '@/components/ui/feedback'
import { Input } from '@/components/ui/input'
import { ApiError } from '@/lib/api'
import { useAuth } from '@/lib/auth'

import { AuthFrame } from './AuthFrame'

const schema = z.object({
  email: z.email('Informe um e-mail válido.'),
  password: z.string().min(1, 'Informe a senha.'),
})

type FormValues = z.infer<typeof schema>

/** Login por e-mail e senha; explica quando a pessoa voltou aqui porque a sessão expirou. */
export function LoginPage() {
  const { login, state } = useAuth()
  const expired = state.status === 'anonymous' && state.reason === 'expired'
  const [error, setError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) })

  const onSubmit = handleSubmit(async ({ email, password }) => {
    setError(null)
    try {
      await login(email, password)
    } catch (exception) {
      setError(exception instanceof ApiError ? exception.message : 'Sem conexão com o servidor. Verifique a internet.')
    }
  })

  return (
    <AuthFrame>
      <h1 className="mt-6 text-2xl font-semibold tracking-tight">Entrar</h1>
      <p className="mt-1 text-sm text-graphite">Use o e-mail e a senha da sua conta.</p>
      {expired && (
        <p className="mt-4 rounded-md bg-brand-soft px-3 py-2 text-sm">
          Sua sessão expirou. Entre de novo para continuar de onde parou.
        </p>
      )}

      <form onSubmit={onSubmit} noValidate className="mt-6 grid gap-4">
        <Field label="E-mail" error={errors.email?.message}>
          <Input type="email" autoComplete="username" autoFocus {...register('email')} />
        </Field>
        <Field label="Senha" error={errors.password?.message}>
          <Input type="password" autoComplete="current-password" {...register('password')} />
        </Field>
        <ErrorMessage>{error}</ErrorMessage>
        <Button type="submit" disabled={isSubmitting} className="mt-1 h-10">
          {isSubmitting ? 'Entrando…' : 'Entrar'}
        </Button>
      </form>
      <Link to="/esqueci-senha" className="mt-4 inline-block text-sm font-medium text-brand-fg hover:underline">
        Esqueci minha senha
      </Link>
    </AuthFrame>
  )
}
