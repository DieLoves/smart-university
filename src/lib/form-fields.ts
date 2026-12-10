import { z } from "zod";
import { INT4_MAX } from "@/lib/ids";

/*
 * Общие zod-помощники для схем форм. Только серверные схемы (schemas.ts) и тесты: клиентские модули
 * zod не импортируют.
 * Поля приходят из FormData строками. Пустая строка значит «не указано», а не 0 — иначе
 * z.coerce.number() превратил бы её в ноль.
 */

export const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

/** Целое из строки формы; пустое или нечисловое → message. */
export const requiredInt = (message: string) =>
  z.preprocess(blankToUndefined, z.coerce.number({ error: message }).int(message));

/** id записи из скрытого поля или списка: целое больше нуля и не больше INT4_MAX. */
export const requiredId = (message: string) =>
  requiredInt(message).pipe(z.number().positive(message).max(INT4_MAX, message));

/** id в форме «создать или изменить»: нет id — создаём, есть — изменяем. */
export const optionalId = z.preprocess(blankToUndefined, z.coerce.number().int().positive().max(INT4_MAX).optional());

/** Целое в пределах min..max; пустое или нечисловое → empty, вне пределов → range. */
export const intInRange = (min: number, max: number, empty: string, range: string) =>
  z
    .preprocess(blankToUndefined, z.coerce.number({ error: empty }).int(range))
    .pipe(z.number().min(min, range).max(max, range));

/** Непустая строка без пробелов по краям не длиннее max. */
export const text = (max: number, empty = "Заполните поле", long = `Не длиннее ${max} символов`) =>
  z.string().trim().min(1, empty).max(max, long);

/** Удаление и архивирование записи: нужен только id. */
export const deleteSchema = z.object({ id: requiredId("Не выбрана запись") });
