"use server";

import { revalidatePath } from "next/cache";
import { adminAction } from "@/server/admin-action";
import type { FormState } from "@/server/forms";
import { studentSchema } from "./schemas";
import { saveStudent } from "./service";

// Для useActionState: (prev, formData) => FormState. Без id запись создаётся, с id — изменяется.

export async function saveStudentAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    schema: studentSchema,
    formData,
    run: async (actor, data) => {
      await saveStudent(actor, data);
      // Карточка студента — динамический маршрут: сбрасываем её кэш по конкретному id.
      if (data.id) revalidatePath(`/admin/students/${data.id}`);
      return data.id ? "Студент сохранён" : "Студент добавлен";
    },
    success: "Студент сохранён",
    unique: { students_card_no_key: { field: "cardNo", message: "Студент с таким номером студбилета уже есть" } },
    revalidate: ["/admin/students"],
  });
}
