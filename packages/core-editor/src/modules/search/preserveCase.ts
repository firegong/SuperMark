/**
 * Preserves the casing pattern of `original` when applying `replacement` (VS Code style):
 * - ALL CAPS -> ALL CAPS
 * - all lower -> all lower
 * - Capitalized -> Capitalized (first letter upper, rest lower)
 * - camelCase (starts lower, has upper) -> lower-first replacement
 */
export function applyPreserveCase(original: string, replacement: string): string {
  if (replacement.length === 0 || original.length === 0) {
    return replacement;
  }

  const hasUpper = /\p{Lu}/u.test(original);
  const hasLower = /\p{Ll}/u.test(original);

  if (hasUpper && !hasLower) {
    return replacement.toLocaleUpperCase();
  }
  if (hasLower && !hasUpper) {
    return replacement.toLocaleLowerCase();
  }

  const first = original[0];
  const rest = original.slice(1);
  if (/\p{Lu}/u.test(first) && !/\p{Lu}/u.test(rest)) {
    return replacement[0].toLocaleUpperCase() + replacement.slice(1).toLocaleLowerCase();
  }
  if (/\p{Ll}/u.test(first) && /\p{Lu}/u.test(rest)) {
    return replacement[0].toLocaleLowerCase() + replacement.slice(1);
  }

  return replacement;
}
