/** Applies the tenant's accent color (Tenant.settings.accent_color) to the CSS tokens. */

const DEFAULT_BRAND = '#2e5c8a'
const HEX = /^#[0-9a-f]{6}$/i

export function applyBrand(color: unknown) {
  // Only plain hex reaches the stylesheet: the value comes from tenant settings.
  const brand = typeof color === 'string' && HEX.test(color) ? color : DEFAULT_BRAND
  const root = document.documentElement.style
  root.setProperty('--color-brand', brand)
  root.setProperty('--color-on-brand', readableTextOn(brand))
}

export function resetBrand() {
  applyBrand(DEFAULT_BRAND)
}

/** White or ink, whichever has better contrast on `hex` (WCAG relative luminance). */
export function readableTextOn(hex: string) {
  const channel = (offset: number) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
  return luminance > 0.35 ? '#1b2430' : '#ffffff'
}
