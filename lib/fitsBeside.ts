/**
 * Whether text can sit in a column beside something else without a word being
 * split or the text running past its last line.
 *
 * `space` is the column's width; `longestWord` and `whole` are the text's widest
 * word and its full single-line width, both measured in the font on screen.
 * Wrapping at word boundaries leaves less than one word of slack per line, so
 * the text is known to fit when it does with that slack taken off every line
 * but the last. Unmeasured (zero) widths never fit.
 */
export function fitsBeside({
  space,
  longestWord,
  whole,
  lines,
}: {
  space: number;
  longestWord: number;
  whole: number;
  lines: number;
}): boolean {
  if (space <= 0 || longestWord <= 0 || whole <= 0) return false;
  if (longestWord > space) return false;
  return whole <= lines * space - (lines - 1) * longestWord;
}
