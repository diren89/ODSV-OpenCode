// WCAG-2.x-Kontrast für Hex-Farben (#rgb, #rrggbb, #rrggbbaa; Alpha wird über `over` auf den Grund gerechnet).

const channel = (value: number) => {
  const s = value / 255
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}

export function parse(hex: string): { r: number; g: number; b: number; a: number } {
  const raw = hex.replace("#", "")
  const full = raw.length === 3 ? raw.replace(/./g, (c) => c + c) : raw
  if (!/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(full)) throw new Error(`Keine Hex-Farbe: ${hex}`)
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
    a: full.length === 8 ? parseInt(full.slice(6, 8), 16) / 255 : 1,
  }
}

/** Legt `top` (mit Alpha) auf den deckenden Grund `base`. */
export function over(top: string, base: string): string {
  const t = parse(top)
  const b = parse(base)
  const mix = (x: number, y: number) => Math.round(x * t.a + y * (1 - t.a))
  return `#${[mix(t.r, b.r), mix(t.g, b.g), mix(t.b, b.b)].map((v) => v.toString(16).padStart(2, "0")).join("")}`
}

export function luminance(hex: string): number {
  const { r, g, b } = parse(hex)
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

export function contrast(foreground: string, background: string): number {
  const a = luminance(over(foreground, background))
  const b = luminance(background)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}
