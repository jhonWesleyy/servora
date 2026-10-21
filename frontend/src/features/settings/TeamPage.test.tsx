import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import type { Member } from '@/lib/types'

import { TeamPage } from './TeamPage'

const member = (id: string, role: Member['role'], email: string, extra: Partial<Member> = {}): Member => ({
  id,
  email,
  full_name: '',
  role,
  is_active: true,
  professional: null,
  created_at: '2026-01-01T00:00:00Z',
  ...extra,
})

const createInvitation = vi.fn()
const query = <T,>(data: T) => ({ data, isPending: false, isError: false })
const mutation = (mutateAsync = vi.fn()) => ({ mutateAsync, isPending: false })

vi.mock('@/lib/auth', () => ({ useAuth: () => ({ state: { me: { email: 'admin@x.com' } } }) }))
vi.mock('@/lib/tenant', () => ({
  useTenant: () => ({ can: () => true }),
  useCurrentTenant: () => ({ membership: { role: 'admin' }, tenant: { name: 'Clima Demo', timezone: 'America/Sao_Paulo' } }),
}))
vi.mock('@/components/ui/toast', () => ({ useToast: () => vi.fn() }))
vi.mock('./api', () => ({
  useMembers: () =>
    query([
      member('1', 'owner', 'dono@x.com'),
      member('2', 'admin', 'admin@x.com'),
      member('3', 'staff', 'carlos@x.com', { full_name: 'Carlos', professional: { id: 'p', name: 'Carlos' } }),
    ]),
  useInvitations: () => query([]),
  useSaveMember: () => mutation(),
  useCreateInvitation: () => mutation(createInvitation),
  useResendInvitation: () => mutation(),
  useRevokeInvitation: () => mutation(),
  invitationLink: (token: string) => `http://app/convite/${token}`,
}))

const row = (text: string) => within(screen.getByText(text).closest('li')!)

describe('TeamPage', () => {
  it('lets an admin manage staff but not themselves or the owner', () => {
    render(<TeamPage />)
    expect(row('dono@x.com').queryByRole('combobox')).not.toBeInTheDocument()
    expect(row('admin@x.com').getByText('Você')).toBeInTheDocument()
    expect(row('admin@x.com').queryByRole('button')).not.toBeInTheDocument()

    const carlos = row('Carlos')
    expect(carlos.getByText('carlos@x.com. Atende como Carlos')).toBeInTheDocument()
    const roles = carlos.getByRole('combobox', { name: 'Papel de Carlos' })
    expect(within(roles).queryByRole('option', { name: 'Proprietário' })).not.toBeInTheDocument()
    expect(carlos.getByRole('button', { name: 'Desativar acesso' })).toBeInTheDocument()
  })

  it('confirms the e-mail and shows the one-time link after creating an invitation', async () => {
    createInvitation.mockResolvedValue({ id: 'i', email: 'nova@x.com', role: 'staff', token: 'tok123' })
    render(<TeamPage />)
    await userEvent.click(screen.getByRole('button', { name: 'Convidar pessoa' }))
    await userEvent.type(screen.getByLabelText('E-mail'), 'nova@x.com')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar convite' }))
    expect(await screen.findByText(/Enviamos o convite para nova@x.com/)).toBeInTheDocument()

    expect(createInvitation).toHaveBeenCalledWith({ email: 'nova@x.com', role: 'staff' })
    expect(await screen.findByLabelText('Link de convite')).toHaveValue('http://app/convite/tok123')
    expect(screen.getByRole('link', { name: /Enviar pelo WhatsApp/ })).toHaveAttribute(
      'href',
      expect.stringContaining(encodeURIComponent('http://app/convite/tok123')),
    )
  })
})
