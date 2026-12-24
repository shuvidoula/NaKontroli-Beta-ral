export const DEFAULT_SPACE_NAME = 'Мій простір'
export const SPACE_NAME_LIMIT = 40

/** Display text inside encrypted settings. Never used for lookup or key generation. */
export function normalizeSpaceName(value: unknown): string {
  if (typeof value !== 'string') return DEFAULT_SPACE_NAME
  const name = value.normalize('NFC')
    .replace(/[\p{Cc}\p{Bidi_Control}\u200B\uFEFF]/gu, ' ')
    .replace(/\s+/gu, ' ').trim()
  // Match input.maxLength (UTF-16) without retaining half a surrogate pair.
  return name.slice(0, SPACE_NAME_LIMIT).replace(/[\uD800-\uDFFF]$/u, '').trimEnd() || DEFAULT_SPACE_NAME
}
