/** Telefones chegam só com dígitos e código do país (crm.models.normalize_phone), ex.: 5511987654321. */

/** 5511987654321 → (11) 98765-4321 */
export function formatPhone(digits: string) {
  const local = digits.startsWith('55') && digits.length >= 12 ? digits.slice(2) : digits
  const match = /^(\d{2})(\d{4,5})(\d{4})$/.exec(local)
  return match ? `(${match[1]}) ${match[2]}-${match[3]}` : digits
}

export function telHref(digits: string) {
  return `tel:+${digits}`
}

/** Abre uma conversa no WhatsApp (app ou web) com o número; nada é enviado automaticamente. */
export function whatsappHref(digits: string) {
  return `https://wa.me/${digits}`
}
