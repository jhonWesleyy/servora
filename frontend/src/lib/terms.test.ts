import { describe, expect, it } from 'vitest'

import { readableTextOn } from './brand'
import { termsFor } from './terms'

describe('termsFor', () => {
  it('uses the niche vocabulary and falls back to generic words', () => {
    expect(termsFor('barbershop')).toMatchObject({ professional: 'Barbeiro', customer: 'Cliente' })
    expect(termsFor('clinic').professional).toBe('Profissional')
    expect(termsFor(undefined).appointment).toBe('Agendamento')
  })
})

describe('readableTextOn', () => {
  it('picks white on dark brands and ink on light ones', () => {
    expect(readableTextOn('#2e5c8a')).toBe('#ffffff')
    expect(readableTextOn('#f5d000')).toBe('#1b2430')
  })
})
