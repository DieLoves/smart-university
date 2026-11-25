import { z } from "zod";

const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Введите корректный e-mail"));

const newPassword = z.string().min(8, "Пароль — не короче 8 символов").max(200, "Пароль слишком длинный");
const name = (label: string) =>
  z.string().trim().min(1, `Укажите ${label}`).max(100, `${label[0].toUpperCase()}${label.slice(1)} слишком длинное`);

const MISMATCH = "Пароли не совпадают";

export const loginSchema = z.object({
  email,
  password: z.string().min(1, "Введите пароль").max(200, "Пароль слишком длинный"),
});

export const registerSchema = z
  .object({
    email,
    password: newPassword,
    passwordConfirm: z.string(),
    role: z.enum(["student", "teacher"], "Выберите роль"),
    lastName: name("фамилию"),
    firstName: name("имя"),
    middleName: z
      .string()
      .trim()
      .max(100)
      .optional()
      .transform((v) => v || undefined),
    cardNo: z
      .string()
      .trim()
      .max(50)
      .optional()
      .transform((v) => v || undefined),
  })
  .superRefine((d, ctx) => {
    if (d.password !== d.passwordConfirm) {
      ctx.addIssue({ code: "custom", path: ["passwordConfirm"], message: MISMATCH });
    }
    if (d.role === "student" && !d.cardNo) {
      ctx.addIssue({ code: "custom", path: ["cardNo"], message: "Укажите номер студенческого билета" });
    }
  });

export const forgotSchema = z.object({ email });

export const resetSchema = z
  .object({ password: newPassword, passwordConfirm: z.string() })
  .refine((d) => d.password === d.passwordConfirm, { path: ["passwordConfirm"], message: MISMATCH });

export const changePasswordSchema = z
  .object({
    oldPassword: z.string().min(1, "Введите текущий пароль"),
    password: newPassword,
    passwordConfirm: z.string(),
  })
  .refine((d) => d.password === d.passwordConfirm, { path: ["passwordConfirm"], message: MISMATCH });
