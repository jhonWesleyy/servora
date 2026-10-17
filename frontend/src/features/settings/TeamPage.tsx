import { Check, Copy, MessageCircle, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { ErrorMessage } from '@/components/ui/feedback'
import { Input, Select } from '@/components/ui/input'
import { useToast } from '@/components/ui/toast'
import { ROLE_LABELS } from '@/features/tenants/SelectTenantPage'
import { ApiError } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDateShort } from '@/lib/datetime'
import { useCurrentTenant, useTenant } from '@/lib/tenant'
import type { Invitation, Member, Role } from '@/lib/types'
import { cn } from '@/lib/utils'

import {
  invitationLink,
  useCreateInvitation,
  useInvitations,
  useMembers,
  useResendInvitation,
  useRevokeInvitation,
  useSaveMember,
  type CreatedInvitation,
} from './api'
import { ListSkeleton } from './SettingsList'

const ROLE_HINTS: Record<Role, string> = {
  owner: 'Tudo, inclusive dar e tirar acesso de outros proprietários.',
  admin: 'Agenda, clientes, configurações e a equipe (menos proprietários).',
  staff: 'Agenda, clientes, orçamentos e ordens de serviço. Não altera configurações.',
}

const failure = (exception: unknown) =>
  exception instanceof ApiError ? exception.message : 'Sem conexão com o servidor. Tente de novo.'

export function TeamPage() {
  const { can } = useTenant()
  const manage = can('members.manage')
  const members = useMembers()
  const invitations = useInvitations()
  const [inviting, setInviting] = useState(false)
  const [link, setLink] = useState<CreatedInvitation | null>(null)
  const [showInactive, setShowInactive] = useState(false)

  const all = members.data ?? []
  const visible = all.filter((m) => showInactive || m.is_active)
  const inactiveCount = all.filter((m) => !m.is_active).length

  return (
    <section aria-labelledby="team-title" className="grid gap-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="team-title" className="text-lg font-semibold">
            Equipe
          </h2>
          <p className="text-sm text-graphite">Quem entra no sistema e o que cada pessoa pode fazer.</p>
        </div>
        {manage && (
          <Button onClick={() => setInviting(true)}>
            <Plus aria-hidden />
            Convidar pessoa
          </Button>
        )}
      </div>

      <div>
        {members.isPending ? (
          <ListSkeleton />
        ) : members.isError ? (
          <ErrorMessage>Não foi possível carregar a equipe. Recarregue a página.</ErrorMessage>
        ) : (
          <ul className="divide-y divide-rule rounded-lg border border-rule bg-surface">
            {visible.map((member) => (
              <MemberRow key={member.id} member={member} manage={manage} />
            ))}
          </ul>
        )}
        {inactiveCount > 0 && (
          <Button variant="link" className="mt-3 text-sm" onClick={() => setShowInactive((v) => !v)}>
            {showInactive ? 'Esconder acessos desativados' : `Mostrar acessos desativados (${inactiveCount})`}
          </Button>
        )}
      </div>

      {(invitations.data?.length ?? 0) > 0 && (
        <section aria-labelledby="invitations-title">
          <h3 id="invitations-title" className="text-base font-semibold">
            Convites
          </h3>
          <ul className="mt-3 divide-y divide-rule rounded-lg border border-rule bg-surface">
            {invitations.data!.map((invitation) => (
              <InvitationRow key={invitation.id} invitation={invitation} manage={manage} onNewLink={setLink} />
            ))}
          </ul>
        </section>
      )}

      <dl className="grid gap-2 text-sm sm:grid-cols-[9rem_1fr]">
        {(Object.keys(ROLE_HINTS) as Role[]).map((role) => (
          <div key={role} className="contents">
            <dt className="font-medium">{ROLE_LABELS[role]}</dt>
            <dd className="text-graphite">{ROLE_HINTS[role]}</dd>
          </div>
        ))}
      </dl>

      {inviting && (
        <InviteDialog
          onClose={() => setInviting(false)}
          onCreated={(created) => {
            setInviting(false)
            setLink(created)
          }}
        />
      )}
      {link && <LinkDialog invitation={link} onClose={() => setLink(null)} />}
    </section>
  )
}

function MemberRow({ member, manage }: { member: Member; manage: boolean }) {
  const { state } = useAuth()
  const { membership } = useCurrentTenant()
  const toast = useToast()
  const save = useSaveMember()
  const name = member.full_name || member.email
  const isMe = member.email === state.me?.email
  // Same rules the API enforces: nobody edits their own access; owners are managed by owners.
  const editable = manage && !isMe && (member.role !== 'owner' || membership.role === 'owner')

  const update = async (body: { role?: Role; is_active?: boolean }, message: string) => {
    try {
      await save.mutateAsync({ id: member.id, ...body })
      toast({ message })
    } catch (exception) {
      toast({ tone: 'error', message: failure(exception) })
    }
  }

  return (
    <li className={cn('flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3', !member.is_active && 'text-graphite')}>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">
          {name}
          {isMe && <span className="ml-2 rounded bg-ink/5 px-1.5 py-0.5 text-[12px] font-medium text-graphite">Você</span>}
          {!member.is_active && (
            <span className="ml-2 rounded bg-ink/5 px-1.5 py-0.5 text-[12px] font-medium">Desativado</span>
          )}
        </span>
        <span className="block truncate text-[13px] text-graphite">
          {member.full_name ? member.email : null}
          {member.full_name && member.professional ? '. ' : null}
          {member.professional ? `Atende como ${member.professional.name}` : null}
        </span>
      </span>
      {editable && member.is_active ? (
        <Select
          aria-label={`Papel de ${name}`}
          value={member.role}
          disabled={save.isPending}
          onChange={(event) => {
            const role = event.target.value as Role
            void update({ role }, `${name} agora é ${ROLE_LABELS[role].toLowerCase()}.`)
          }}
          className="w-auto"
        >
          {(Object.keys(ROLE_LABELS) as Role[])
            .filter((role) => role !== 'owner' || membership.role === 'owner')
            .map((role) => (
              <option key={role} value={role}>
                {ROLE_LABELS[role]}
              </option>
            ))}
        </Select>
      ) : (
        <span className="text-sm text-graphite">{ROLE_LABELS[member.role]}</span>
      )}
      {editable && (
        <Button
          variant="ghost"
          size="sm"
          className={cn(member.is_active && 'text-danger hover:text-danger')}
          disabled={save.isPending}
          onClick={() =>
            void update(
              { is_active: !member.is_active },
              member.is_active
                ? `${name} não acessa mais a empresa. O histórico continua guardado.`
                : `Acesso de ${name} reativado.`,
            )
          }
        >
          {member.is_active ? 'Desativar acesso' : 'Reativar'}
        </Button>
      )}
    </li>
  )
}

function InvitationRow({
  invitation,
  manage,
  onNewLink,
}: {
  invitation: Invitation
  manage: boolean
  onNewLink: (invitation: CreatedInvitation) => void
}) {
  const { tenant } = useCurrentTenant()
  const toast = useToast()
  const resend = useResendInvitation()
  const revoke = useRevokeInvitation()
  const expired = invitation.status === 'expired'

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{invitation.email}</span>
        <span className={cn('block text-[13px]', expired ? 'text-warn' : 'text-graphite')}>
          {ROLE_LABELS[invitation.role]}.{' '}
          {expired
            ? 'Link expirado.'
            : `Aguardando aceite, link vale até ${formatDateShort(invitation.expires_at, tenant.timezone)}.`}
        </span>
      </span>
      {manage && (
        <>
          <Button
            variant="secondary"
            size="sm"
            disabled={resend.isPending}
            onClick={() =>
              resend.mutateAsync(invitation.id).then(onNewLink, (exception: unknown) =>
                toast({ tone: 'error', message: failure(exception) }),
              )
            }
          >
            Gerar novo link
          </Button>
          <Button
            variant="ghost"
            size="icon"
            disabled={revoke.isPending}
            onClick={() =>
              revoke.mutateAsync(invitation.id).then(
                () => toast({ message: `Convite de ${invitation.email} cancelado. O link não funciona mais.` }),
                (exception: unknown) => toast({ tone: 'error', message: failure(exception) }),
              )
            }
          >
            <Trash2 aria-hidden />
            <span className="sr-only">Cancelar convite de {invitation.email}</span>
          </Button>
        </>
      )}
    </li>
  )
}

function InviteDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (invitation: CreatedInvitation) => void }) {
  const { membership } = useCurrentTenant()
  const create = useCreateInvitation()
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('staff')
  const [error, setError] = useState<string | null>(null)

  const submit = async () => {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Informe um e-mail válido.')
    setError(null)
    try {
      onCreated(await create.mutateAsync({ email: email.trim(), role }))
    } catch (exception) {
      setError(failure(exception))
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title="Convidar pessoa">
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <Field label="E-mail" hint="A pessoa entra com este e-mail. Se já usa o AtendePro, entra com a senha que já tem.">
          <Input type="email" autoFocus autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} />
        </Field>
        <Field label="Papel" hint={ROLE_HINTS[role]}>
          <Select value={role} onChange={(event) => setRole(event.target.value as Role)}>
            {(Object.keys(ROLE_LABELS) as Role[])
              .filter((option) => option !== 'owner' || membership.role === 'owner')
              .map((option) => (
                <option key={option} value={option}>
                  {ROLE_LABELS[option]}
                </option>
              ))}
          </Select>
        </Field>
        <ErrorMessage>{error}</ErrorMessage>
        <div className="flex justify-end gap-2 border-t border-rule pt-4">
          <Button variant="secondary" onClick={onClose}>
            Voltar
          </Button>
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? 'Criando…' : 'Criar link de convite'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

/** The link exists only now (the API keeps just a hash), so this is the moment to copy or share it. */
function LinkDialog({ invitation, onClose }: { invitation: CreatedInvitation; onClose: () => void }) {
  const { tenant } = useCurrentTenant()
  const [copied, setCopied] = useState(false)
  const url = invitationLink(invitation.token)
  const message = `Você foi convidado para acessar ${tenant.name} no AtendePro. Crie seu acesso por este link (vale 7 dias): ${url}`

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch {
      // Clipboard blocked (permissions, insecure origin): the field below is selectable.
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Link de convite pronto"
      description={`Envie para ${invitation.email}. O link vale 7 dias, funciona uma vez e não aparece de novo depois que você fechar esta janela.`}
    >
      <div className="grid gap-4">
        <Input readOnly aria-label="Link de convite" value={url} onFocus={(event) => event.target.select()} />
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void copy()}>
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
            {copied ? 'Link copiado' : 'Copiar link'}
          </Button>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(message)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-9 items-center gap-2 rounded-md border border-rule-strong bg-surface px-3.5 text-sm font-medium hover:bg-paper [&_svg]:size-4"
          >
            <MessageCircle aria-hidden />
            Enviar pelo WhatsApp
            <span className="sr-only">(abre em nova aba)</span>
          </a>
        </div>
        <div className="flex justify-end border-t border-rule pt-4">
          <Button variant="secondary" onClick={onClose}>
            Concluir
          </Button>
        </div>
      </div>
    </Dialog>
  )
}
