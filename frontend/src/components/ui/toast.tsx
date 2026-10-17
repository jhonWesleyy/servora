/**
 * Confirmações curtas ("Horário agendado") no canto inferior direito, anunciadas
 * por leitores de tela. Um aviso pode ter uma ação, ex.: "Desfazer".
 */
import { CircleAlert, CircleCheck, X } from 'lucide-react'
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'

import { cn } from '@/lib/utils'

interface ToastInput {
  message: string
  tone?: 'success' | 'error'
  action?: { label: string; onClick: () => void }
}

interface Toast extends ToastInput {
  id: number
}

const DURATION_MS = 6000

const ToastContext = createContext<((toast: ToastInput) => void) | null>(null)

/** Fornece `useToast()` às telas e desenha os avisos. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const nextId = useRef(0)

  const dismiss = useCallback((id: number) => setToasts((current) => current.filter((t) => t.id !== id)), [])

  const show = useCallback(
    (toast: ToastInput) => {
      const id = ++nextId.current
      setToasts((current) => [...current.slice(-2), { ...toast, id }])
      window.setTimeout(() => dismiss(id), DURATION_MS)
    },
    [dismiss],
  )

  return (
    <ToastContext value={show}>
      {children}
      <section
        aria-label="Avisos"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 bottom-4 z-[60] flex flex-col items-end gap-2 sm:left-auto"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className="pointer-events-auto flex w-full max-w-sm items-start gap-2.5 rounded-lg border border-rule-strong bg-surface px-3.5 py-3 text-sm shadow-lg"
          >
            {toast.tone === 'error' ? (
              <CircleAlert className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
            ) : (
              <CircleCheck className="mt-0.5 size-4 shrink-0 text-confirmed" aria-hidden />
            )}
            <p className="flex-1">{toast.message}</p>
            {toast.action && (
              <button
                type="button"
                onClick={() => {
                  toast.action?.onClick()
                  dismiss(toast.id)
                }}
                className={cn('font-medium text-brand-fg hover:underline')}
              >
                {toast.action.label}
              </button>
            )}
            <button
              type="button"
              onClick={() => dismiss(toast.id)}
              className="-m-1 rounded p-1 text-graphite hover:text-ink"
            >
              <X className="size-4" aria-hidden />
              <span className="sr-only">Fechar aviso</span>
            </button>
          </div>
        ))}
      </section>
    </ToastContext>
  )
}

/** `toast({ message, tone?, action? })`: mostra um aviso curto. */
export function useToast() {
  const show = useContext(ToastContext)
  if (!show) throw new Error('useToast must be used inside <ToastProvider>')
  return show
}
