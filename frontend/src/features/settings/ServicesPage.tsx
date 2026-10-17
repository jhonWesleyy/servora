import { zodResolver } from '@hookform/resolvers/zod'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { EmptyState, ErrorMessage } from '@/components/ui/feedback'
import { Input, Textarea } from '@/components/ui/input'
import { useToast } from '@/components/ui/toast'
import { ApiError } from '@/lib/api'
import type { Service } from '@/lib/types'
import { cn, formatMoney } from '@/lib/utils'

import { useAllServices, useSaveService } from './api'
import { ListSkeleton, SettingsList, SettingsListItem } from './SettingsList'

/** Catálogo de serviços: nome, duração e preço. Serviços são desativados, nunca apagados. */
export function ServicesPage() {
  const services = useAllServices()
  const [showInactive, setShowInactive] = useState(false)
  const [editing, setEditing] = useState<Service | 'new' | null>(null)

  const all = services.data ?? []
  const visible = all.filter((s) => showInactive || s.is_active)
  const inactiveCount = all.filter((s) => !s.is_active).length

  return (
    <section aria-labelledby="services-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="services-title" className="text-lg font-semibold">
            Serviços
          </h2>
          <p className="text-sm text-graphite">O que pode ser agendado, com duração e preço.</p>
        </div>
        <Button onClick={() => setEditing('new')}>
          <Plus aria-hidden />
          Novo serviço
        </Button>
      </div>

      <div className="mt-4">
        {services.isPending ? (
          <ListSkeleton />
        ) : services.isError ? (
          <ErrorMessage>Não foi possível carregar os serviços. Recarregue a página.</ErrorMessage>
        ) : visible.length === 0 ? (
          <EmptyState>
            Nenhum serviço cadastrado. Crie o primeiro para começar a agendar.
          </EmptyState>
        ) : (
          <SettingsList>
            {visible.map((service) => (
              <SettingsListItem
                key={service.id}
                onClick={() => setEditing(service)}
                title={service.name}
                detail={`${service.duration_minutes} min, ${formatMoney(service.price)}`}
                inactive={!service.is_active}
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

      {editing && (
        <ServiceDialog
          key={editing === 'new' ? 'new' : editing.id}
          service={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  )
}

const schema = z.object({
  name: z.string().trim().min(2, 'Informe o nome.').max(100),
  description: z.string().max(1000),
  duration_minutes: z.coerce
    .number<string>()
    .int('Use minutos inteiros.')
    .min(5, 'Mínimo de 5 minutos.')
    .max(600, 'Máximo de 10 horas.'),
  price: z
    .string()
    .trim()
    .regex(/^\d{1,7}([.,]\d{1,2})?$/, 'Use um valor como 50 ou 49,90.'),
})
type FormValues = z.input<typeof schema>

function ServiceDialog({ service, onClose }: { service: Service | null; onClose: () => void }) {
  const toast = useToast()
  const save = useSaveService()
  const [error, setError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    setError: setFieldError,
    formState: { errors },
  } = useForm<FormValues, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: service?.name ?? '',
      description: service?.description ?? '',
      duration_minutes: String(service?.duration_minutes ?? 30),
      price: service ? service.price.replace('.', ',') : '',
    },
  })

  const submit = async (body: Partial<Service> & { id?: string }, message: string) => {
    setError(null)
    try {
      await save.mutateAsync(body)
      toast({ message })
      onClose()
    } catch (exception) {
      if (exception instanceof ApiError) {
        for (const [field, text] of Object.entries(exception.fieldErrors)) {
          if (field in schema.shape) setFieldError(field as keyof FormValues, { message: text })
        }
        setError(exception.message)
      } else {
        setError('Sem conexão com o servidor. Tente de novo.')
      }
    }
  }

  const onSubmit = handleSubmit((values) =>
    submit(
      { id: service?.id, ...values, price: values.price.replace(',', '.') },
      service ? `Serviço "${values.name}" salvo.` : `Serviço "${values.name}" criado.`,
    ),
  )

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title={service ? 'Editar serviço' : 'Novo serviço'}>
      <form onSubmit={onSubmit} noValidate className="grid gap-4">
        <Field label="Nome" error={errors.name?.message}>
          <Input autoFocus {...register('name')} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Duração (minutos)" error={errors.duration_minutes?.message}>
            <Input type="number" inputMode="numeric" min={5} step={5} {...register('duration_minutes')} />
          </Field>
          <Field label="Preço (R$)" error={errors.price?.message}>
            <Input inputMode="decimal" placeholder="0,00" {...register('price')} />
          </Field>
        </div>
        <Field label="Descrição" hint="Opcional. Aparece só para a equipe." error={errors.description?.message}>
          <Textarea {...register('description')} />
        </Field>

        <ErrorMessage>{error}</ErrorMessage>

        <div className="flex flex-col-reverse gap-2 border-t border-rule pt-4 sm:flex-row sm:items-center sm:justify-between">
          {service ? (
            <Button
              variant="ghost"
              className={cn(service.is_active ? 'text-danger hover:text-danger' : '', 'sm:-ml-3')}
              disabled={save.isPending}
              onClick={() =>
                void submit(
                  { id: service.id, is_active: !service.is_active },
                  service.is_active
                    ? `Serviço "${service.name}" desativado. Não aparece mais para novos agendamentos.`
                    : `Serviço "${service.name}" reativado.`,
                )
              }
            >
              {service.is_active ? 'Desativar serviço' : 'Reativar serviço'}
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>
              Voltar
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? 'Salvando…' : service ? 'Salvar' : 'Criar serviço'}
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  )
}
