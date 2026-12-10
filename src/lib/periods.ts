/** «Осень 2026» — учебный год начинается осенью; «Весна 2027» — весна следующего календарного года. */
export function periodLabel(yearStart: number, term: string): string {
  return term === "fall" ? `Осень ${yearStart}` : `Весна ${yearStart + 1}`;
}
