import { formatTime } from '@/lib/datetime'
import type { Professional, Slot } from '@/lib/types'
import { cn } from '@/lib/utils'

/** Inícios livres como botões de escolha, agrupados por profissional quando nenhum foi escolhido. */
export function SlotPicker({
  slots,
  selected,
  onSelect,
  timeZone,
  professionals,
  groupByProfessional,
}: {
  slots: Slot[]
  selected: Slot | null
  onSelect: (slot: Slot) => void
  timeZone: string
  professionals: Professional[]
  groupByProfessional: boolean
}) {
  const groups = groupByProfessional
    ? professionals
        .map((p) => ({ name: p.name, slots: slots.filter((s) => s.professional === p.id) }))
        .filter((group) => group.slots.length)
    : [{ name: '', slots }]

  return (
    <div className="grid max-h-56 gap-3 overflow-y-auto pr-1">
      {groups.map((group) => (
        <div key={group.name || 'all'}>
          {group.name && <p className="mb-1.5 text-[13px] font-medium text-graphite">{group.name}</p>}
          <div className="flex flex-wrap gap-1.5">
            {group.slots.map((slot) => {
              const active = selected?.starts_at === slot.starts_at && selected.professional === slot.professional
              return (
                <button
                  key={slot.professional + slot.starts_at}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelect(slot)}
                  className={cn(
                    'h-8 rounded-md border px-2.5 text-sm tabular-nums',
                    active ? 'border-brand bg-brand text-on-brand' : 'border-rule-strong bg-surface hover:border-brand hover:text-brand-fg',
                  )}
                >
                  {formatTime(slot.starts_at, timeZone)}
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}
