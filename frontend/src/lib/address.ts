/** Endereços: link de mapa e máscara de CEP. O texto do endereço vem pronto da API (`summary`). */

/** Abre o endereço no app de mapas do aparelho (Google Maps no navegador); não precisa de chave de API. */
export function mapsHref(summary: string) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(summary)}`
}

/** 01310100 → 01310-100 */
export function formatPostalCode(digits: string) {
  return /^\d{8}$/.test(digits) ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits
}
