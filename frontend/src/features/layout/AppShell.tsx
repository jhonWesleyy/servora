import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import {
  CalendarDays,
  Check,
  ChevronsUpDown,
  ClipboardList,
  FileText,
  ListChecks,
  LogOut,
  MessagesSquare,
  Settings,
  Users,
} from 'lucide-react'
import { useMutation } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { NavLink, Outlet } from 'react-router'

import { Button } from '@/components/ui/button'
import { useToast } from '@/components/ui/toast'
import { ROLE_LABELS } from '@/lib/roles'
import { useUnreadConversations } from '@/features/conversations/api'
import { api, describeError } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { useCurrentTenant, useTenant } from '@/lib/tenant'
import { cn } from '@/lib/utils'

/**
 * Moldura das telas logadas: barra lateral (empresa, menu, usuário) e o conteúdo.
 * Cada item do menu só aparece para quem tem a permissão correspondente.
 */
export function AppShell() {
  const { can } = useTenant()
  const canConfigure = ['scheduling.configure', 'scheduling.manage', 'tenant.manage', 'members.view'].some(can)
  const unread = useUnreadConversations().data ?? 0

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15rem_1fr]">
      <aside className="flex flex-wrap items-center gap-2 border-b border-rule bg-surface px-3 py-2 md:sticky md:top-0 md:h-dvh md:flex-col md:items-stretch md:gap-0 md:border-r md:border-b-0 md:px-3 md:py-4">
        <p className="hidden px-2 text-[15px] font-semibold tracking-tight text-brand-fg md:block">AtendePro</p>
        <TenantSwitcher />
        {/* No celular: empresa e "Sair" na primeira linha, e o menu, que rola na horizontal, embaixo. */}
        <nav
          aria-label="Principal"
          className="order-last -mx-3 w-[calc(100%+1.5rem)] overflow-x-auto px-3 md:order-none md:mx-0 md:mt-6 md:w-auto md:flex-1 md:overflow-visible md:px-0"
        >
          <ul className="flex gap-1 md:flex-col">
            <li>
              <NavItem to="/hoje" icon={<ListChecks />} label="Hoje" />
            </li>
            <li>
              <NavItem to="/agenda" icon={<CalendarDays />} label="Agenda" />
            </li>
            {can('conversations.view') && (
              <li>
                <NavItem to="/conversas" icon={<MessagesSquare />} label="Conversas" badge={unread} />
              </li>
            )}
            {can('crm.view') && (
              <li>
                <NavItem to="/clientes" icon={<Users />} label="Clientes" />
              </li>
            )}
            {can('quotes.view') && (
              <li>
                <NavItem to="/orcamentos" icon={<FileText />} label="Orçamentos" />
              </li>
            )}
            {can('work_orders.view') && (
              <li>
                <NavItem to="/ordens" icon={<ClipboardList />} label="Ordens de serviço" />
              </li>
            )}
            {canConfigure && (
              <li>
                <NavItem to="/configuracoes" icon={<Settings />} label="Configurações" />
              </li>
            )}
          </ul>
        </nav>
        <UserMenu />
      </aside>
      <main className="min-w-0">
        <ConfirmEmailBanner />
        <Outlet />
      </main>
    </div>
  )
}

/** Aviso para quem entrou por um link de convite copiado e ainda não confirmou o e-mail. */
function ConfirmEmailBanner() {
  const { state } = useAuth()
  const toast = useToast()
  const resend = useMutation({
    mutationFn: () => api('/me/email-confirmation/', { method: 'POST' }),
    onSuccess: () => toast({ message: 'Enviamos o link de confirmação. Confira também a caixa de spam.' }),
    onError: (exception) => toast({ tone: 'error', message: describeError(exception) }),
  })
  if (state.status !== 'authenticated' || state.me.email_confirmed) return null

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-rule bg-brand-soft px-4 py-2 text-sm md:px-8">
      <span>Confirme seu e-mail ({state.me.email}) pelo link que enviamos para proteger sua conta.</span>
      <Button variant="link" disabled={resend.isPending} onClick={() => resend.mutate()}>
        Reenviar e-mail
      </Button>
    </div>
  )
}

/** Item do menu; `badge` mostra um número (ex.: conversas não lidas) quando maior que zero. */
function NavItem({ to, icon, label, badge = 0 }: { to: string; icon: ReactNode; label: string; badge?: number }) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        cn(
          'flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm font-medium whitespace-nowrap [&_svg]:size-4',
          isActive ? 'bg-brand-soft text-brand-fg' : 'text-graphite hover:bg-ink/5 hover:text-ink',
        )
      }
    >
      {icon}
      <span className="flex-1">{label}</span>
      {badge > 0 && (
        <span className="rounded-full bg-brand px-1.5 text-[11px] leading-5 font-semibold text-on-brand tabular-nums">
          {badge > 99 ? '99+' : badge}
          <span className="sr-only"> não lidas</span>
        </span>
      )}
    </NavLink>
  )
}

/** Nome da empresa e papel; vira um seletor quando a pessoa tem acesso a mais de uma. */
function TenantSwitcher() {
  const { membership, tenant } = useCurrentTenant()
  const { memberships, select } = useTenant()
  const name = tenant.name

  if (memberships.length < 2) {
    return (
      <div className="min-w-0 flex-1 px-2 md:mt-4 md:flex-none">
        <p className="truncate text-sm font-semibold">{name}</p>
        <p className="text-[13px] text-graphite">{ROLE_LABELS[membership.role]}</p>
      </div>
    )
  }

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-ink/5 md:mt-4 md:flex-none">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{name}</span>
          <span className="block text-[13px] text-graphite">{ROLE_LABELS[membership.role]}</span>
        </span>
        <ChevronsUpDown className="size-4 shrink-0 text-graphite" aria-hidden />
        <span className="sr-only">Trocar de empresa</span>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={4}
          className="z-50 min-w-56 rounded-lg border border-rule bg-surface p-1 shadow-lg"
        >
          <DropdownMenu.Label className="px-2 py-1.5 text-[13px] text-graphite">Trocar de empresa</DropdownMenu.Label>
          {memberships.map((item) => (
            <DropdownMenu.Item
              key={item.tenant_id}
              onSelect={() => select(item.tenant_id)}
              className="flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-paper"
            >
              <span className="flex-1">{item.tenant_name}</span>
              {item.tenant_id === membership.tenant_id && <Check className="size-4 text-brand-fg" aria-label="Atual" />}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

function UserMenu() {
  const { state, logout } = useAuth()
  const me = state.me
  return (
    <div className="flex items-center gap-2 md:border-t md:border-rule md:pt-3">
      <p className="hidden min-w-0 flex-1 px-2 md:block">
        <span className="block truncate text-sm font-medium">{me?.full_name || me?.email}</span>
        {me?.full_name && <span className="block truncate text-[13px] text-graphite">{me.email}</span>}
      </p>
      <button
        type="button"
        onClick={() => void logout()}
        className="rounded-md p-2 text-graphite hover:bg-ink/5 hover:text-ink"
      >
        <LogOut className="size-4" aria-hidden />
        <span className="sr-only">Sair</span>
      </button>
    </div>
  )
}
