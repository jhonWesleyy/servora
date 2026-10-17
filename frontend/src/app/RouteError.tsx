import { isRouteErrorResponse, useRouteError } from 'react-router'

import { Button } from '@/components/ui/button'

/** Mostrada no lugar de uma página em branco quando uma tela falha ao carregar ou renderizar. */
export function RouteError() {
  const error = useRouteError()
  // Depois de uma publicação, uma aba aberta pode pedir um pacote de código que não existe mais.
  const outdated = error instanceof TypeError && /dynamically imported module|Failed to fetch/i.test(error.message)
  const notFound = isRouteErrorResponse(error) && error.status === 404

  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="w-full max-w-md">
        <p className="text-[15px] font-semibold tracking-tight text-brand-fg">AtendePro</p>
        <h1 className="mt-6 text-2xl font-semibold tracking-tight">
          {notFound ? 'Página não encontrada' : outdated ? 'O sistema foi atualizado' : 'Algo deu errado nesta tela'}
        </h1>
        <p className="mt-2 text-sm text-graphite">
          {notFound
            ? 'O endereço não existe. Volte para a agenda.'
            : outdated
              ? 'Recarregue a página para usar a versão nova.'
              : 'Recarregue a página. Se o problema continuar, avise o suporte informando o que você estava fazendo.'}
        </p>
        <div className="mt-6 flex gap-2">
          <Button onClick={() => window.location.reload()}>Recarregar</Button>
          <Button variant="secondary" onClick={() => window.location.assign('/agenda')}>
            Ir para a agenda
          </Button>
        </div>
      </div>
    </main>
  )
}
