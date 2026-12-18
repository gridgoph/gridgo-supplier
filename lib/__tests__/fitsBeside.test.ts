import { fitsBeside } from "@/lib/fitsBeside";

it("never fits a word wider than the column", () => {
  expect(fitsBeside({ space: 84, longestWord: 122, whole: 210, lines: 2 })).toBe(false);
});

it("fits text that wraps at word boundaries within its lines", () => {
  expect(fitsBeside({ space: 200, longestWord: 61, whole: 105, lines: 2 })).toBe(true);
  expect(fitsBeside({ space: 120, longestWord: 61, whole: 170, lines: 2 })).toBe(true);
  // Two lines of 120 less one word of slack leave 179: 190 may not fit.
  expect(fitsBeside({ space: 120, longestWord: 61, whole: 190, lines: 2 })).toBe(false);
});

it("does not fit before anything is measured", () => {
  expect(fitsBeside({ space: 0, longestWord: 10, whole: 10, lines: 1 })).toBe(false);
  expect(fitsBeside({ space: 100, longestWord: 0, whole: 0, lines: 1 })).toBe(false);
});
