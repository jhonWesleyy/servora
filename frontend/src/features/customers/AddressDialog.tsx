import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'

import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { ErrorMessage } from '@/components/ui/feedback'
import { Input, Select } from '@/components/ui/input'
import { formatPostalCode } from '@/lib/address'
import { ApiError } from '@/lib/api'

import type { AddressInput } from './api'
import { STATES, addressSchema, type AddressForm } from './labels'

const EMPTY: AddressForm = {
  label: '',
  postal_code: '',
  street: '',
  number: '',
  complement: '',
  neighborhood: '',
  city: '',
  state: 'SP',
  reference: '',
}

interface Props {
  title: string
  description?: string
  initial?: AddressInput
  submitLabel: string
  /** Grava (ou só guarda, para um cliente ainda não cadastrado). Erros da API voltam para os campos. */
  onSubmit: (values: AddressInput) => Promise<unknown>
  onClose: () => void
}

/** Formulário de endereço de atendimento, usado na ficha do cliente e ao agendar ou orçar. */
export function AddressDialog({ title, description, initial, submitLabel, onSubmit, onClose }: Props) {
  const [error, setError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    setError: setFieldError,
    formState: { errors, isSubmitting },
  } = useForm<AddressForm>({
    resolver: zodResolver(addressSchema),
    defaultValues: initial
      ? { ...initial, postal_code: formatPostalCode(initial.postal_code), state: initial.state as AddressForm['state'] }
      : EMPTY,
  })

  const submit = handleSubmit(async (values) => {
    setError(null)
    try {
      await onSubmit({ ...values, postal_code: values.postal_code.replace(/\D/g, '') })
      onClose()
    } catch (exception) {
      if (exception instanceof ApiError) {
        for (const [field, text] of Object.entries(exception.fieldErrors)) {
          if (field in addressSchema.shape) setFieldError(field as keyof AddressForm, { message: text })
        }
        setError(exception.message)
      } else {
        setError('Sem conexão com o servidor. Tente de novo.')
      }
    }
  })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title={title} description={description} className="sm:max-w-xl">
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          // Pode abrir dentro de outro formulário (nova visita, orçamento): o envio não sobe para ele.
          event.stopPropagation()
          void submit(event)
        }}
      >
        <div className="grid gap-4 sm:grid-cols-[9rem_minmax(0,1fr)]">
          <Field label="CEP" error={errors.postal_code?.message} hint="Opcional.">
            <Input inputMode="numeric" autoComplete="off" placeholder="00000-000" {...register('postal_code')} />
          </Field>
          <Field label="Nome do local" error={errors.label?.message} hint="Ex.: Casa, Loja, Condomínio. Opcional.">
            <Input autoComplete="off" {...register('label')} />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_7rem]">
          <Field label="Rua" error={errors.street?.message}>
            <Input autoComplete="off" {...register('street')} />
          </Field>
          <Field label="Número" error={errors.number?.message} hint="Vazio: s/n.">
            <Input autoComplete="off" {...register('number')} />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Complemento" error={errors.complement?.message}>
            <Input autoComplete="off" placeholder="Apto, bloco, sala" {...register('complement')} />
          </Field>
          <Field label="Bairro" error={errors.neighborhood?.message}>
            <Input autoComplete="off" {...register('neighborhood')} />
          </Field>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-4">
          <Field label="Cidade" error={errors.city?.message}>
            <Input autoComplete="off" {...register('city')} />
          </Field>
          <Field label="UF" error={errors.state?.message}>
            <Select {...register('state')}>
              {STATES.map((state) => (
                <option key={state} value={state}>
                  {state}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field
          label="Referência e acesso"
          error={errors.reference?.message}
          hint="O que o técnico precisa para chegar e entrar: portaria, vaga, ponto de referência."
        >
          <Input autoComplete="off" maxLength={200} {...register('reference')} />
        </Field>

        <ErrorMessage>{error}</ErrorMessage>

        <div className="flex justify-end gap-2 border-t border-rule pt-4">
          <Button variant="secondary" onClick={onClose}>
            Voltar
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Salvando…' : submitLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
