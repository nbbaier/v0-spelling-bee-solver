/** Small stats helpers over a list of found words. */

export function tallyByLength(words: string[]): Record<number, number> {
  const tally: Record<number, number> = {};
  for (const word of words) {
    tally[word.length] = (tally[word.length] ?? 0) + 1;
  }
  return tally;
}

export function longestWords(words: string[], n: number): string[] | null {
  if (words.length === 0) {
    return null;
  }
  return [...words].sort((a, b) => b.length - a.length).slice(0, n);
}

export function groupByStart(words: string[]): Record<string, string[]> {
  const groups: Record<string, string[]> = {};
  for (const word of words) {
    const key = word[0]?.toUpperCase() ?? "";
    groups[key] = [...(groups[key] ?? []), word];
  }
  return groups;
}

export function loadWords(batch: string[]): Promise<string[]> {
  return Promise.resolve(batch.map((w) => w.trim().toLowerCase()));
}
