import { cn } from '@/lib/utils'

interface Option<T extends string> {
  value: T
  label: string
}

/**
 * Grupo de botões para escolher um filtro (situação, profissional). Cada botão
 * expõe `aria-pressed`, e o grupo rola na horizontal em telas estreitas.
 *
 * `tone`: 'ink' para filtros de lista, 'brand' para filtros dentro da agenda.
 */
export function ChoiceChips<T extends string>({
  legend,
  options,
  value,
  onChange,
  tone = 'ink',
  className,
}: {
  legend: string
  options: Option<T>[]
  value: T
  onChange: (value: T) => void
  tone?: 'ink' | 'brand'
  className?: string
}) {
  return (
    <fieldset className={cn('-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0', className)}>
      <legend className="sr-only">{legend}</legend>
      {options.map((option) => {
        const active = option.value === value
        return (
          <button
            key={option.value || 'all'}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              'h-8 shrink-0 rounded-full border px-3 text-sm',
              tone === 'ink'
                ? active
                  ? 'border-transparent bg-ink font-medium text-paper'
                  : 'border-rule-strong font-medium text-graphite hover:text-ink'
                : active
                  ? 'border-brand bg-brand text-on-brand'
                  : 'border-rule-strong bg-surface text-ink hover:border-brand-fg',
            )}
          >
            {option.label}
          </button>
        )
      })}
    </fieldset>
  )
}
