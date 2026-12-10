/*
 * Разница между old_data и new_data записи журнала действий. Без доступа к БД.
 *   UPDATE — только изменившиеся поля;
 *   INSERT — все заполненные поля новой записи (from = undefined);
 *   DELETE — все заполненные поля удалённой записи (to = undefined).
 */

export type FieldChange = { field: string; from: unknown; to: unknown };

type Row = Record<string, unknown> | null;

/** Служебные поля, которые меняются при любой правке и ничего не говорят человеку. */
const NOISE = new Set(["updated_at"]);

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export function diffRows(oldData: Row, newData: Row): FieldChange[] {
  if (oldData && newData) {
    const keys = [...new Set([...Object.keys(oldData), ...Object.keys(newData)])];
    return keys
      .filter((k) => !NOISE.has(k) && !same(oldData[k], newData[k]))
      .map((field) => ({ field, from: oldData[field], to: newData[field] }));
  }
  if (newData) {
    return Object.entries(newData)
      .filter(([k, v]) => !NOISE.has(k) && v !== null)
      .map(([field, to]) => ({ field, from: undefined, to }));
  }
  if (oldData) {
    return Object.entries(oldData)
      .filter(([k, v]) => !NOISE.has(k) && v !== null)
      .map(([field, from]) => ({ field, from, to: undefined }));
  }
  return [];
}
