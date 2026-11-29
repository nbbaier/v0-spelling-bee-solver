/**
 * Seeds the letter-set field from a hand-pasted grid once per distinct grid.
 * Clearing the field afterwards stays cleared: an empty field is only filled
 * when the parsed grid itself changes.
 */
export function seedLetterSet(
  current: string,
  parsedKey: string,
  seededKey: string
): { letterSet: string; seededKey: string } {
  if (parsedKey.length === 0 || parsedKey === seededKey) {
    return { letterSet: current, seededKey };
  }
  return {
    letterSet: current.length === 0 ? parsedKey : current,
    seededKey: parsedKey,
  };
}

/** The center letter shown and saved. A letter outside the current options is unset. */
export function visibleCenterLetter(
  center: string | null,
  options: readonly string[]
): string | null {
  if (!(center && options.includes(center))) {
    return null;
  }
  return center;
}
