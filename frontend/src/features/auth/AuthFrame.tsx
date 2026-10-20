import type { ReactNode } from 'react'

/** Moldura das telas fora do painel (login, convite, senha, confirmação de e-mail). */
export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="w-full max-w-sm">
        <p className="text-[15px] font-semibold tracking-tight text-brand-fg">AtendePro</p>
        {children}
      </div>
    </main>
  )
}
