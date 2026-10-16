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

/** Label + control + error, wired with ids so screen readers announce them together. */
export function Field({ label, error, hint, className, children }: FieldProps) {
  const id = useId()
  const messageId = `${id}-message`
  const control = cloneElement(children, {
    id,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error || hint ? messageId : undefined,
  })
  return (
    // content-start: in a row of fields, a hint under one field must not stretch the others' rows.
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
