"use server";

import { adminAction } from "@/server/admin-action";
import type { FormState } from "@/server/forms";
import { assignmentSchema, deleteAssignmentSchema, reassignSchema } from "./schemas";
import { createAssignment, deleteAssignment, reassignTeacher } from "./service";

const REVALIDATE = ["/admin/assignments"];

export async function createAssignmentAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    operation: "save",
    schema: assignmentSchema,
    formData,
    run: async (actor, data) => {
      const { enrolled } = await createAssignment(actor, data);
      return `Назначено, записано студентов: ${enrolled}`;
    },
    success: "Назначено",
    unique: {
      teacher_subjects_subject_id_group_id_period_id_key: {
        field: "subjectId",
        message: "Эта дисциплина уже назначена группе в этом семестре",
      },
    },
    revalidate: REVALIDATE,
  });
}

export async function reassignTeacherAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    operation: "save",
    schema: reassignSchema,
    formData,
    run: (actor, { id, teacherId }) => reassignTeacher(actor, id, teacherId),
    success: "Преподаватель заменён",
    revalidate: REVALIDATE,
  });
}

export async function deleteAssignmentAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return adminAction({
    operation: "delete",
    schema: deleteAssignmentSchema,
    formData,
    run: (actor, { id }) => deleteAssignment(actor, id),
    success: "Назначение удалено",
    revalidate: REVALIDATE,
  });
}
