/** Phones arrive as digits with country code (crm.models.normalize_phone), e.g. 5511987654321. */

/** 5511987654321 → (11) 98765-4321 */
export function formatPhone(digits: string) {
  const local = digits.startsWith('55') && digits.length >= 12 ? digits.slice(2) : digits
  const match = /^(\d{2})(\d{4,5})(\d{4})$/.exec(local)
  return match ? `(${match[1]}) ${match[2]}-${match[3]}` : digits
}

export function telHref(digits: string) {
  return `tel:+${digits}`
}

/** Opens a WhatsApp chat (app or web) with the number; nothing is sent automatically. */
export function whatsappHref(digits: string) {
  return `https://wa.me/${digits}`
}
