import { describe, expect, it } from "vitest";
import { assignmentSchema, deleteAssignmentSchema, reassignSchema } from "@/server/assignments/schemas";
import { curriculumSubjectSchema, deleteSchema as catalogDelete } from "@/server/catalog/schemas";
import { studentIdSchema, studentStatusSchema, transferSchema } from "@/server/students/schemas";
import { deleteSchema as structureDelete, groupSchema, specialtySchema } from "@/server/structure/schemas";
import { deleteSchema as teachersDelete } from "@/server/teachers/schemas";

// Идентификаторы в БД — int4: всё, что больше, должно быть ошибкой формы, а не аварией PostgreSQL (22003).
const BIG = "3000000000";
const MAX = "2147483647";

describe("id fields are capped at int4", () => {
  it.each([
    ["structure delete", () => structureDelete.safeParse({ id: BIG }), () => structureDelete.safeParse({ id: MAX })],
    ["catalog delete", () => catalogDelete.safeParse({ id: BIG }), () => catalogDelete.safeParse({ id: MAX })],
    ["teachers delete", () => teachersDelete.safeParse({ id: BIG }), () => teachersDelete.safeParse({ id: MAX })],
    ["student id", () => studentIdSchema.safeParse({ id: BIG }), () => studentIdSchema.safeParse({ id: MAX })],
    [
      "student status",
      () => studentStatusSchema.safeParse({ id: BIG, status: "studying" }),
      () => studentStatusSchema.safeParse({ id: MAX, status: "studying" }),
    ],
    [
      "transfer groupId",
      () => transferSchema.safeParse({ id: "1", groupId: BIG }),
      () => transferSchema.safeParse({ id: "1", groupId: MAX }),
    ],
    ["assignment delete", () => deleteAssignmentSchema.safeParse({ id: BIG }), () => deleteAssignmentSchema.safeParse({ id: MAX })],
    [
      "reassign",
      () => reassignSchema.safeParse({ id: "1", teacherId: BIG }),
      () => reassignSchema.safeParse({ id: "1", teacherId: MAX }),
    ],
  ])("%s", (_name, big, max) => {
    expect(big().success).toBe(false);
    expect(max().success).toBe(true);
  });

  it("optional ids and required ids in create forms", () => {
    expect(groupSchema.safeParse({ id: BIG, name: "ИВТ-21", specialtyId: "1", admissionYear: "2021" }).success).toBe(false);
    expect(
      specialtySchema.safeParse({ id: "", code: "09.03.01", name: "Информатика", facultyId: BIG, durationYears: "4" }).success,
    ).toBe(false);
    const r = curriculumSubjectSchema.safeParse({
      id: BIG,
      specialtyId: "1",
      semesterNo: "1",
      subjectId: "1",
      hours: "72",
      credits: "3",
      controlForm: "зачёт",
    });
    expect(r.success).toBe(false);
    expect(
      assignmentSchema.safeParse({ teacherId: BIG, courseId: "1", groupId: "1", subjectId: "1", periodId: "1", hours: "10" }).success,
    ).toBe(false);
  });
});
