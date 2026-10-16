import { useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { ErrorMessage } from '@/components/ui/feedback'
import { Input, Select } from '@/components/ui/input'
import { useToast } from '@/components/ui/toast'
import { ApiError } from '@/lib/api'
import { applyBrand, readableTextOn } from '@/lib/brand'
import { useCurrentTenant } from '@/lib/tenant'
import { cn } from '@/lib/utils'

import { useSaveTenant } from './api'

// Brazilian zones first; the current value is always offered even if not listed.
const TIMEZONES = [
  ['America/Sao_Paulo', 'Brasília (SP, RJ, MG, Sul, Nordeste, GO, DF)'],
  ['America/Manaus', 'Amazonas (Manaus)'],
  ['America/Cuiaba', 'Mato Grosso (Cuiabá)'],
  ['America/Campo_Grande', 'Mato Grosso do Sul (Campo Grande)'],
  ['America/Porto_Velho', 'Rondônia (Porto Velho)'],
  ['America/Boa_Vista', 'Roraima (Boa Vista)'],
  ['America/Rio_Branco', 'Acre (Rio Branco)'],
  ['America/Noronha', 'Fernando de Noronha'],
] as const

// Distinct, readable with white text, none of them a "default AI" accent.
const SWATCHES = ['#2E5C8A', '#1E7A6A', '#6B4FA0', '#B04A5A', '#A8650A', '#3D5A3A', '#1B2430']
const HEX = /^#[0-9a-f]{6}$/i

const NICHE_LABELS: Record<string, string> = {
  barbershop: 'Barbearia',
  clinic: 'Clínica',
  salon: 'Salão',
  aesthetics: 'Estética',
  workshop: 'Oficina',
  consulting: 'Consultoria',
  school: 'Escola',
  other: 'Outro',
}

export function CompanyPage() {
  const { tenant } = useCurrentTenant()
  const save = useSaveTenant()
  const toast = useToast()
  const savedAccent = typeof tenant.settings.accent_color === 'string' ? tenant.settings.accent_color : '#2E5C8A'

  const [name, setName] = useState(tenant.name)
  const [timezone, setTimezone] = useState(tenant.timezone)
  const [accent, setAccent] = useState(savedAccent)
  const [error, setError] = useState<string | null>(null)

  // Leaving without saving puts the saved accent back (the preview below changes the live page).
  useEffect(() => () => applyBrand(savedAccent), [savedAccent])

  // Live preview of the accent.
  const preview = (color: string) => {
    setAccent(color)
    if (HEX.test(color)) applyBrand(color)
  }

  const submit = async () => {
    setError(null)
    if (name.trim().length < 2) return setError('Informe o nome da empresa.')
    if (!HEX.test(accent)) return setError('Escolha uma cor válida.')
    try {
      // `settings` is replaced as a whole: keep keys this screen doesn't edit.
      await save.mutateAsync({ name: name.trim(), timezone, settings: { ...tenant.settings, accent_color: accent } })
      toast({ message: 'Dados da empresa salvos.' })
    } catch (exception) {
      setError(exception instanceof ApiError ? exception.message : 'Sem conexão com o servidor. Tente de novo.')
    }
  }

  const zones: readonly (readonly [string, string])[] = TIMEZONES.some(([zone]) => zone === tenant.timezone)
    ? TIMEZONES
    : [[tenant.timezone, tenant.timezone], ...TIMEZONES]

  return (
    <section aria-labelledby="company-title">
      <h2 id="company-title" className="text-lg font-semibold">
        Empresa
      </h2>
      <p className="text-sm text-graphite">Como a empresa aparece no sistema e em que fuso a agenda funciona.</p>

      <form
        noValidate
        className="mt-4 grid gap-5 rounded-lg border border-rule bg-surface p-4"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nome">
            <Input value={name} onChange={(event) => setName(event.target.value)} />
          </Field>
          <Field label="Segmento" hint="Define os termos usados nas telas. Para mudar, fale com o suporte.">
            <Input value={NICHE_LABELS[tenant.niche] ?? tenant.niche} disabled />
          </Field>
        </div>

        <Field
          label="Fuso horário"
          hint="A agenda, o expediente e os bloqueios usam este fuso, mesmo para quem acessa de outro lugar."
          className="sm:max-w-md"
        >
          <Select value={timezone} onChange={(event) => setTimezone(event.target.value)}>
            {zones.map(([zone, label]) => (
              <option key={zone} value={zone}>
                {label}
              </option>
            ))}
          </Select>
        </Field>

        <fieldset>
          <legend className="text-sm font-medium">Cor de destaque</legend>
          <p className="text-[13px] text-graphite">Usada em botões, seleção e na linha do horário atual.</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {SWATCHES.map((color) => (
              <button
                key={color}
                type="button"
                aria-pressed={accent.toLowerCase() === color.toLowerCase()}
                onClick={() => preview(color)}
                className={cn(
                  'size-8 rounded-full border-2 border-transparent',
                  accent.toLowerCase() === color.toLowerCase() && 'ring-2 ring-ink ring-offset-2 ring-offset-surface',
                )}
                style={{ backgroundColor: color }}
              >
                <span className="sr-only">Cor {color}</span>
              </button>
            ))}
            <label className="ml-2 flex items-center gap-2 text-sm">
              <input
                type="color"
                value={HEX.test(accent) ? accent : '#2e5c8a'}
                onChange={(event) => preview(event.target.value)}
                className="size-8 cursor-pointer rounded border border-rule-strong bg-surface p-0.5"
              />
              Outra cor
            </label>
          </div>
          <div className="mt-3 flex items-center gap-3">
            <span
              className="inline-flex h-9 items-center rounded-md px-3.5 text-sm font-medium"
              style={{ backgroundColor: accent, color: readableTextOn(HEX.test(accent) ? accent : '#2e5c8a') }}
            >
              Exemplo de botão
            </span>
          </div>
        </fieldset>

        <ErrorMessage>{error}</ErrorMessage>

        <div className="flex justify-end gap-2 border-t border-rule pt-4">
          <Button
            variant="secondary"
            onClick={() => {
              setName(tenant.name)
              setTimezone(tenant.timezone)
              preview(savedAccent)
            }}
          >
            Desfazer alterações
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Salvando…' : 'Salvar'}
          </Button>
        </div>
      </form>
    </section>
  )
}
