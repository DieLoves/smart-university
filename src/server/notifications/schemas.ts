import { z } from "zod";
import { blankToUndefined, optionalId, requiredId, text } from "@/lib/form-fields";
import { AUDIENCES, type Audience } from "./constants";

const message = {
  title: text(120, "Укажите тему"),
  body: text(2000, "Напишите текст уведомления"),
};

export const teacherSendSchema = z.object({
  groupId: requiredId("Выберите группу"),
  ...message,
});

export const adminSendSchema = z
  .object({
    audience: z.enum(Object.keys(AUDIENCES) as [Audience, ...Audience[]], "Выберите получателей"),
    groupId: optionalId,
    email: z.preprocess(blankToUndefined, z.string().trim().toLowerCase().max(254).optional()),
    ...message,
  })
  .superRefine((v, ctx) => {
    if (v.audience === "group" && !v.groupId) ctx.addIssue({ code: "custom", path: ["groupId"], message: "Выберите группу" });
    if (v.audience === "user" && !v.email) ctx.addIssue({ code: "custom", path: ["email"], message: "Укажите e-mail получателя" });
  });

export const markReadSchema = z.object({
  id: z.union([z.literal("all"), requiredId("Не выбрано уведомление")]),
});

export type TeacherSendInput = z.output<typeof teacherSendSchema>;
export type AdminSendInput = z.output<typeof adminSendSchema>;
