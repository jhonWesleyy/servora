import { useQuery } from '@tanstack/react-query'
import { Link, useLocation, useParams } from 'react-router'

import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/feedback'
import { ApiError, api } from '@/lib/api'
import { useAuth } from '@/lib/auth'

import { AuthFrame } from './AuthFrame'

const linkClass = 'text-sm font-medium text-brand-fg hover:underline'

/** /confirmar-email/:token: confirma o e-mail de quem está conectado. A API exige a sessão da
 * própria conta, para que o dono do endereço nunca confirme uma conta que outra pessoa criou com
 * a senha dela; sem login, a página pede para entrar e volta para cá. */
export function ConfirmEmailPage() {
  const { state } = useAuth()
  const location = useLocation()

  if (state.status === 'loading') {
    return (
      <AuthFrame>
        <Spinner className="mt-6 flex" label="Abrindo link" />
      </AuthFrame>
    )
  }
  if (state.status === 'anonymous') {
    return (
      <AuthFrame>
        <h1 className="mt-6 text-2xl font-semibold tracking-tight">Entre para confirmar seu e-mail</h1>
        <p className="mt-2 text-sm text-graphite">
          Entre com a sua senha do AtendePro e o e-mail é confirmado em seguida.
        </p>
        <Button asChild className="mt-6 h-10 w-full">
          <Link to="/entrar" state={{ from: location.pathname }}>
            Entrar
          </Link>
        </Button>
        <p className="mt-6 text-sm text-graphite">
          Não criou esta conta ou não sabe a senha?{' '}
          <Link to="/esqueci-senha" className={linkClass}>
            Esqueci minha senha
          </Link>
        </p>
      </AuthFrame>
    )
  }
  return <Confirmation />
}

function Confirmation() {
  const { token = '' } = useParams()
  const { reloadMe } = useAuth()
  const confirmation = useQuery({
    queryKey: ['confirm-email', token],
    queryFn: async () => {
      const result = await api<{ email: string }>(`/auth/email/confirm/${encodeURIComponent(token)}/`, {
        method: 'POST',
      })
      // Tira o aviso de "confirme seu e-mail" do painel.
      await reloadMe()
      return result
    },
    retry: false,
    staleTime: Infinity,
  })

  return (
    <AuthFrame>
      {confirmation.isPending ? (
        <Spinner className="mt-6 flex" label="Confirmando e-mail" />
      ) : confirmation.isError ? (
        <>
          <h1 className="mt-6 text-2xl font-semibold tracking-tight">Link indisponível</h1>
          <p className="mt-2 text-sm text-graphite">
            {confirmation.error instanceof ApiError && [403, 404].includes(confirmation.error.status)
              ? confirmation.error.message
              : 'Não foi possível confirmar agora. Verifique a internet e recarregue a página.'}
          </p>
        </>
      ) : (
        <>
          <h1 className="mt-6 text-2xl font-semibold tracking-tight">E-mail confirmado</h1>
          <p className="mt-2 text-sm text-graphite">{confirmation.data.email} está confirmado na sua conta do AtendePro.</p>
        </>
      )}
      {!confirmation.isPending && (
        <Link to="/" className={`mt-6 inline-block ${linkClass}`}>
          Ir para o painel
        </Link>
      )}
    </AuthFrame>
  )
}
