/** Сравнение строк по правилам русского алфавита (для .sort). */
export const byRu = (a: string, b: string) => a.localeCompare(b, "ru");
