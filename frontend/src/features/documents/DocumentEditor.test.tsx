import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import type { Quote } from '@/lib/types'

import { DocumentEditor, parseDecimal } from './DocumentEditor'
import { quoteMessage } from './QuotePages'

vi.mock('@/lib/tenant', () => ({
  useTenant: () => ({ can: () => true }),
  useCurrentTenant: () => ({ tenant: { name: 'Alfa Climatização', timezone: 'America/Sao_Paulo' } }),
}))
vi.mock('@/features/agenda/api', () => ({
  useServices: () => ({ data: [{ id: 's1', name: 'Troca de óleo', price: '120.00', duration_minutes: 30 }] }),
}))
vi.mock('@/features/customers/api', () => ({
  useSaveCustomer: () => ({ mutateAsync: vi.fn() }),
  useCustomerSearch: () => ({ data: [], isFetching: false }),
}))

const ana = { id: 'c1', name: 'Ana', phone: '' }

describe('parseDecimal', () => {
  it('accepts Brazilian and dotted decimals only', () => {
    expect(parseDecimal('49,90')).toBe(49.9)
    expect(parseDecimal('1.5')).toBe(1.5)
    expect(parseDecimal('1,234')).toBeNaN()
    expect(parseDecimal('abc')).toBeNaN()
  })
})

describe('DocumentEditor', () => {
  it('previews totals, validates rows and sends API-formatted values', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    render(
      <DocumentEditor
        initial={{ customer: ana, notes: '', discount: '0.00', items: [] }}
        newCustomerStatus="lead"
        submitLabel="Salvar"
        submittingLabel="Salvando…"
        onSubmit={onSubmit}
      />,
    )

    // Picking a service fills description and price.
    await userEvent.selectOptions(screen.getByLabelText('Serviço'), 's1')
    expect(screen.getByLabelText('Descrição')).toHaveValue('Troca de óleo')
    expect(screen.getByLabelText('Preço (R$)')).toHaveValue('120,00')
    await userEvent.clear(screen.getByLabelText('Qtd.'))
    await userEvent.type(screen.getByLabelText('Qtd.'), '2')

    // A second, free-text item left incomplete blocks saving.
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar item' }))
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(screen.getByText('Descreva o item.')).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()

    const second = within(screen.getAllByRole('listitem')[1])
    await userEvent.type(second.getByLabelText('Descrição'), 'Filtro')
    await userEvent.type(second.getByLabelText('Preço (R$)'), '35,90')
    await userEvent.type(screen.getByLabelText('Desconto (R$)'), '5,90')
    expect(screen.getByText('Subtotal').nextSibling).toHaveTextContent('R$ 275,90')
    expect(screen.getByText('Total').nextSibling).toHaveTextContent('R$ 270,00')

    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(onSubmit).toHaveBeenCalledWith({
      customer: 'c1',
      notes: '',
      discount: '5.90',
      items: [
        { service: 's1', description: 'Troca de óleo', quantity: '2.00', unit_price: '120.00' },
        { service: null, description: 'Filtro', quantity: '1.00', unit_price: '35.90' },
      ],
    })
  })
})

describe('quoteMessage', () => {
  it('summarizes the quote for WhatsApp with the approval link', () => {
    const quote = {
      number: 7,
      items: [{ service: null, description: 'Limpeza de split', quantity: '2.00', unit_price: '50.00', total: '100.00' }],
      discount: '10.00',
      total: '90.00',
      valid_until: '2026-10-30',
      notes: 'Pagamento na entrega.',
      approval_url: 'http://localhost:5173/orcamento/tok',
    } as Quote
    // Intl puts a no-break space after R$.
    expect(quoteMessage(quote, 'Clima Demo').replace(/\u00a0/g, ' ')).toBe(
      [
        'Orçamento nº 7 de Clima Demo',
        '',
        '• 2 x Limpeza de split: R$ 100,00',
        '',
        'Desconto: R$ 10,00',
        'Total: R$ 90,00',
        'Válido até 30 de out.',
        '',
        'Pagamento na entrega.',
        '',
        'Para aprovar ou recusar, use este link: http://localhost:5173/orcamento/tok',
      ].join('\n'),
    )
  })
})
