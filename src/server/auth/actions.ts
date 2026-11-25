"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { forgotSchema, loginSchema, registerSchema, resetSchema } from "./schemas";
import { authenticate, registerUser, requestPasswordReset, resetPassword } from "./service";
import { dashboardPath, endSession, getRequestMeta, startSession } from "./session";

export type FormState = {
  ok?: boolean;
  message?: string;
  fieldErrors?: Record<string, string[]>;
};

const fieldErrorsOf = (error: z.ZodError): FormState => ({
  ok: false,
  fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[]>,
});

const raw = (formData: FormData) => Object.fromEntries(formData);

const LOGIN_FAILURES = {
  invalid: "Неверный e-mail или пароль",
  pending: "Учётная запись ожидает активации администратором",
  blocked: "Учётная запись заблокирована",
} as const;

export async function loginAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = loginSchema.safeParse(raw(formData));
  if (!parsed.success) return fieldErrorsOf(parsed.error);

  const result = await authenticate(parsed.data.email, parsed.data.password, await getRequestMeta());
  if (!result.ok) return { ok: false, message: LOGIN_FAILURES[result.reason] };

  if (!(await startSession(result.userId, result.credential))) {
    return { ok: false, message: LOGIN_FAILURES.invalid };
  }
  redirect(dashboardPath(result.role));
}

export async function registerAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = registerSchema.safeParse(raw(formData));
  if (!parsed.success) return fieldErrorsOf(parsed.error);

  const result = await registerUser(parsed.data);
  if (!result.ok) return { ok: false, fieldErrors: { email: ["Этот e-mail уже зарегистрирован"] } };
  return { ok: true, message: "Заявка отправлена. Войти можно после подтверждения администратором." };
}

export async function forgotPasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = forgotSchema.safeParse(raw(formData));
  if (!parsed.success) return fieldErrorsOf(parsed.error);

  await requestPasswordReset(parsed.data.email);
  // Same answer whether or not the e-mail exists.
  return { ok: true, message: "Если такой e-mail зарегистрирован, ссылка для сброса пароля отправлена." };
}

export async function resetPasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = resetSchema.safeParse(raw(formData));
  if (!parsed.success) return fieldErrorsOf(parsed.error);

  const token = String(formData.get("token") ?? "");
  const result = await resetPassword(token, parsed.data.password);
  if (result === "expired") return { ok: false, message: "Ссылка устарела. Запросите сброс пароля заново." };
  if (result === "invalid") return { ok: false, message: "Ссылка недействительна или уже использована." };
  return { ok: true, message: "Пароль изменён. Теперь можно войти." };
}

export async function logoutAction(): Promise<void> {
  await endSession();
  redirect("/login");
}
