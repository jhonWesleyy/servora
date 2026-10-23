import { ChevronLeft, MapPin } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'

import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { ErrorMessage } from '@/components/ui/feedback'
import { Textarea } from '@/components/ui/input'
import { Pill } from '@/components/ui/pill'
import { mapsHref } from '@/lib/address'
import { describeError } from '@/lib/api'
import type { LineItem } from '@/lib/types'
import { formatMoney } from '@/lib/utils'


/** Termina `text` com ponto, a não ser que já termine ("30 de out." fica com um ponto só). */
export const sentence = (text: string) => (text.endsWith('.') ? text : `${text}.`)

export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="inline-flex items-center gap-1 text-sm text-graphite hover:text-ink">
      <ChevronLeft className="size-4" aria-hidden />
      {children}
    </Link>
  )
}

export function StatusPill({ status }: { status: { label: string; pill: string } }) {
  return <Pill className={status.pill}>{status.label}</Pill>
}

/** Local do serviço no cabeçalho do documento, com o link para o mapa. */
export function AddressLine({ summary }: { summary: string | null }) {
  if (!summary) return null
  return (
    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm">
      <span>
        <span className="text-graphite">Local: </span>
        {summary}
      </span>
      <a
        href={mapsHref(summary)}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 text-[13px] font-medium text-brand-fg hover:underline"
      >
        <MapPin className="size-3.5" aria-hidden />
        Abrir no mapa
        <span className="sr-only">(abre em nova aba)</span>
      </a>
    </p>
  )
}

const quantity = (value: string) => value.replace(/\.00$/, '').replace('.', ',')

/** Itens, totais e observações só para leitura (documento que não pode mais ser editado, ou papel sem permissão). */
export function DocumentSummary({
  items,
  subtotal,
  discount,
  total,
  notes,
}: {
  items: LineItem[]
  subtotal: string
  discount: string
  total: string
  notes: string
}) {
  return (
    <div className="grid gap-4">
      <div className="overflow-hidden rounded-lg border border-rule bg-surface">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-rule text-[13px] text-graphite">
            <tr>
              <th scope="col" className="px-4 py-2 font-medium">
                Item
              </th>
              <th scope="col" className="hidden px-4 py-2 text-right font-medium sm:table-cell">
                Qtd.
              </th>
              <th scope="col" className="hidden px-4 py-2 text-right font-medium sm:table-cell">
                Preço
              </th>
              <th scope="col" className="px-4 py-2 text-right font-medium">
                Total
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule">
            {items.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-4 text-graphite">
                  Nenhum item.
                </td>
              </tr>
            )}
            {items.map((item, index) => (
              <tr key={item.id ?? index}>
                <td className="px-4 py-2.5">
                  {item.description}
                  <span className="block text-[13px] text-graphite sm:hidden">
                    {quantity(item.quantity)} × {formatMoney(item.unit_price)}
                  </span>
                </td>
                <td className="hidden px-4 py-2.5 text-right tabular-nums sm:table-cell">{quantity(item.quantity)}</td>
                <td className="hidden px-4 py-2.5 text-right tabular-nums sm:table-cell">{formatMoney(item.unit_price)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{formatMoney(item.total ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_16rem] sm:items-start">
        <div>
          {notes && (
            <>
              <h3 className="text-sm font-medium">Observações</h3>
              <p className="mt-1 text-sm whitespace-pre-line text-graphite">{notes}</p>
            </>
          )}
        </div>
        <dl className="grid gap-2 rounded-lg border border-rule bg-surface p-4 text-sm">
          <div className="flex justify-between">
            <dt className="text-graphite">Subtotal</dt>
            <dd className="tabular-nums">{formatMoney(subtotal)}</dd>
          </div>
          {Number(discount) > 0 && (
            <div className="flex justify-between">
              <dt className="text-graphite">Desconto</dt>
              <dd className="tabular-nums">−{formatMoney(discount)}</dd>
            </div>
          )}
          <div className="flex justify-between border-t border-rule pt-2 text-base font-semibold">
            <dt>Total</dt>
            <dd className="tabular-nums">{formatMoney(total)}</dd>
          </div>
        </dl>
      </div>
    </div>
  )
}

/** Confirma uma ação, pedindo opcionalmente um texto curto (motivo da recusa, observação). */
export function ConfirmDialog({
  title,
  description,
  textLabel,
  confirmLabel,
  danger,
  onConfirm,
  onClose,
}: {
  title: string
  description?: string
  textLabel?: string
  confirmLabel: string
  danger?: boolean
  onConfirm: (text: string) => Promise<unknown>
  onClose: () => void
}) {
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title={title} description={description}>
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          setBusy(true)
          setError(null)
          onConfirm(text.trim())
            .then(onClose, (exception: unknown) => setError(describeError(exception)))
            .finally(() => setBusy(false))
        }}
      >
        {textLabel && (
          <Field label={textLabel} hint="Opcional.">
            <Textarea autoFocus maxLength={200} value={text} onChange={(event) => setText(event.target.value)} />
          </Field>
        )}
        <ErrorMessage>{error}</ErrorMessage>
        <div className="flex justify-end gap-2 border-t border-rule pt-4">
          <Button variant="secondary" onClick={onClose}>
            Voltar
          </Button>
          <Button type="submit" variant={danger ? 'danger' : 'primary'} disabled={busy}>
            {confirmLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
