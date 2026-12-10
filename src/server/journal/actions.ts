"use server";

import { teacherAction } from "@/server/role-action";
import type { FormState } from "@/server/forms";
import { lessonTopicSchema, saveCellSchema } from "./schemas";
import { saveCell, setLessonTopic } from "./service";

const REVALIDATE = ["/teacher/gradebook", "/teacher/courses", "/student/grades", "/student"];

export async function saveCellAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return teacherAction({
    operation: "save",
    schema: saveCellSchema,
    formData,
    run: (actor, data) => saveCell(actor, data),
    success: "Сохранено",
    revalidate: REVALIDATE,
  });
}

export async function setLessonTopicAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return teacherAction({
    operation: "save",
    schema: lessonTopicSchema,
    formData,
    run: (actor, data) => setLessonTopic(actor, data),
    success: "Тема сохранена",
    revalidate: REVALIDATE,
  });
}
