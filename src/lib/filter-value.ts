/**
 * Что показать в фильтре, если в адресе значение ?key=…: значение, которого нет в options (устаревшая
 * ссылка, опечатка), считается отсутствующим, иначе список остался бы пустым, а не «Все».
 * Без значения по умолчанию отсутствующее значение — "" (пункт «все»).
 */
export function resolveFilterValue(
  raw: string | null,
  options: { value: string }[],
  defaultValue?: string,
): string {
  if (raw !== null && options.some((o) => o.value === raw)) return raw;
  return defaultValue ?? "";
}
