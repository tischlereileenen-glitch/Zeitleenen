function parseHexColor(hex: string | null | undefined) {
  const clean = (hex ?? "").replace("#", "").trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function luminanceChannel(value: number) {
  const s = value / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** WCAG-orientierte Textfarbe für dynamische Mitarbeiter-Farben. */
export function getReadableTextColor(hex: string | null | undefined) {
  const rgb = parseHexColor(hex);
  if (!rgb) return "hsl(var(--foreground))";
  const lum = 0.2126 * luminanceChannel(rgb.r) + 0.7152 * luminanceChannel(rgb.g) + 0.0722 * luminanceChannel(rgb.b);
  return lum > 0.45 ? "hsl(var(--foreground))" : "hsl(var(--primary-foreground))";
}

/** Statusflächen sind hell getönt; dunkler Text bleibt dort am stabilsten lesbar. */
export function getTintedStatusTextColor() {
  return "hsl(var(--foreground))";
}