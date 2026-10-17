import * as LabelPrimitive from '@radix-ui/react-label'
import { useId, type ReactElement, cloneElement } from 'react'

import { cn } from '@/lib/utils'

interface FieldProps {
  label: string
  error?: string
  hint?: string
  className?: string
  children: ReactElement<Record<string, unknown>>
}

/** Rótulo + controle + erro, ligados por ids para que leitores de tela anunciem tudo junto. */
export function Field({ label, error, hint, className, children }: FieldProps) {
  const id = useId()
  const messageId = `${id}-message`
  const control = cloneElement(children, {
    id,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error || hint ? messageId : undefined,
  })
  return (
    // content-start: numa linha de campos, a dica sob um deles não pode esticar os outros.
    <div className={cn('grid content-start gap-1.5', className)}>
      <LabelPrimitive.Root htmlFor={id} className="text-sm font-medium text-ink">
        {label}
      </LabelPrimitive.Root>
      {control}
      {(error || hint) && (
        <p id={messageId} className={cn('text-[13px]', error ? 'text-danger' : 'text-graphite')}>
          {error ?? hint}
        </p>
      )}
    </div>
  )
}
