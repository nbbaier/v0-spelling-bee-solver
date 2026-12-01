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

/**
 * Center-letter pills. A complete letter set is the puzzle's letters. Until
 * then the pills are the grid's start letters, which is what an incomplete
 * set is saved as.
 */
export function centerLetterChoices(
  letterSet: string,
  startLetters: readonly string[],
  complete: boolean
): string[] {
  if (complete && letterSet.length > 0) {
    return letterSet.split("");
  }
  return [...startLetters];
}

/** A saved date is opened. Recovery of a missing body always fetches. */
export function dateSelectAction(
  date: string,
  dates: readonly string[],
  recoverMissing: boolean
): "fetch" | "navigate" {
  if (recoverMissing || !dates.includes(date)) {
    return "fetch";
  }
  return "navigate";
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
