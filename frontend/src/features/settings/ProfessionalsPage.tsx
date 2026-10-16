import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'

import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { ErrorMessage } from '@/components/ui/feedback'
import { Input } from '@/components/ui/input'
import { useToast } from '@/components/ui/toast'
import { ApiError } from '@/lib/api'
import { useCurrentTenant } from '@/lib/tenant'

import { useAllProfessionals, useAllServices, useSaveProfessional } from './api'
import { ListSkeleton, SettingsList, SettingsListItem } from './SettingsList'

export function ProfessionalsPage() {
  const { terms } = useCurrentTenant()
  const navigate = useNavigate()
  const professionals = useAllProfessionals()
  const services = useAllServices()
  const [creating, setCreating] = useState(false)
  const [showInactive, setShowInactive] = useState(false)

  const serviceNames = new Map((services.data ?? []).map((s) => [s.id, s.name]))
  const all = professionals.data ?? []
  const visible = all.filter((p) => showInactive || p.is_active)
  const inactiveCount = all.length - all.filter((p) => p.is_active).length
  const singular = terms.professional.toLowerCase()

  return (
    <section aria-labelledby="professionals-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="professionals-title" className="text-lg font-semibold">
            {terms.professionals}
          </h2>
          <p className="text-sm text-graphite">Quem atende, os serviços que faz e o expediente da semana.</p>
        </div>
        <Button onClick={() => setCreating(true)}>
          <Plus aria-hidden />
          Novo {singular}
        </Button>
      </div>

      <div className="mt-4">
        {professionals.isPending ? (
          <ListSkeleton />
        ) : professionals.isError ? (
          <ErrorMessage>Não foi possível carregar a lista. Recarregue a página.</ErrorMessage>
        ) : visible.length === 0 ? (
          <p className="rounded-lg border border-dashed border-rule-strong bg-surface px-4 py-8 text-center text-sm text-graphite">
            Nenhum {singular} cadastrado ainda.
          </p>
        ) : (
          <SettingsList>
            {visible.map((professional) => (
              <SettingsListItem
                key={professional.id}
                onClick={() => navigate(professional.id)}
                title={professional.name}
                detail={
                  professional.services.length
                    ? professional.services.map((id) => serviceNames.get(id)).filter(Boolean).join(', ')
                    : 'Nenhum serviço escolhido'
                }
                inactive={!professional.is_active}
              />
            ))}
          </SettingsList>
        )}
        {inactiveCount > 0 && (
          <Button variant="link" className="mt-3 text-sm" onClick={() => setShowInactive((v) => !v)}>
            {showInactive ? 'Esconder inativos' : `Mostrar inativos (${inactiveCount})`}
          </Button>
        )}
      </div>

      {creating && <NewProfessionalDialog onClose={() => setCreating(false)} />}
    </section>
  )
}

/** Just the name; services and working hours are set on the next screen. */
function NewProfessionalDialog({ onClose }: { onClose: () => void }) {
  const { terms } = useCurrentTenant()
  const navigate = useNavigate()
  const toast = useToast()
  const save = useSaveProfessional()
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)

  const create = async () => {
    if (name.trim().length < 2) return setError('Informe o nome.')
    setError(null)
    try {
      const professional = await save.mutateAsync({ name: name.trim(), services: [], is_active: true })
      toast({ message: `${professional.name} cadastrado. Agora escolha os serviços e o expediente.` })
      navigate(professional.id)
    } catch (exception) {
      setError(exception instanceof ApiError ? exception.message : 'Sem conexão com o servidor. Tente de novo.')
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title={`Novo ${terms.professional.toLowerCase()}`}>
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          void create()
        }}
      >
        <Field label="Nome" error={error ?? undefined}>
          <Input autoFocus value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <div className="flex justify-end gap-2 border-t border-rule pt-4">
          <Button variant="secondary" onClick={onClose}>
            Voltar
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Criando…' : 'Continuar'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
