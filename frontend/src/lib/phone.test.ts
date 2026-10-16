import { describe, expect, it } from 'vitest'

import { formatPhone, telHref, whatsappHref } from './phone'

describe('phone', () => {
  it('formats Brazilian mobile and landline numbers', () => {
    expect(formatPhone('5511987654321')).toBe('(11) 98765-4321')
    expect(formatPhone('551133334444')).toBe('(11) 3333-4444')
    expect(formatPhone('447700900123')).toBe('447700900123') // foreign: left as is
  })

  it('builds call and WhatsApp links with the country code', () => {
    expect(telHref('5511987654321')).toBe('tel:+5511987654321')
    expect(whatsappHref('5511987654321')).toBe('https://wa.me/5511987654321')
  })
})
