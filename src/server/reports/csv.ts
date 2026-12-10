/*
 * CSV для Excel: UTF-8 с BOM (иначе Excel открывает кириллицу как «РЎС‚СѓРґРµРЅС‚»), разделитель «;»
 * (русский Excel ждёт его, а не запятую), строки через CRLF. Без доступа к БД.
 */

export type CsvCell = string | number | null | undefined;

/** Таблица отчёта для выгрузки: заголовок раздела, шапка колонок и строки. */
export type CsvSection = { title: string; header: string[]; rows: CsvCell[][] };

const BOM = "\uFEFF";
const SEP = ";";
const EOL = "\r\n";

/** Значение ячейки: пусто → "", число → с десятичной запятой; «;», кавычка и перевод строки — в кавычках. */
export function csvCell(value: CsvCell): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "number" ? String(value).replace(".", ",") : value;
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const line = (cells: CsvCell[]) => cells.map(csvCell).join(SEP);

/** Один или несколько разделов подряд: название, шапка, строки, пустая строка между разделами. */
export function toCsv(sections: CsvSection[]): string {
  const blocks = sections.map((s) => [line([s.title]), line(s.header), ...s.rows.map(line)].join(EOL));
  return BOM + blocks.join(EOL + EOL) + EOL;
}
