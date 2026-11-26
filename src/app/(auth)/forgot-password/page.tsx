import type { Metadata } from "next";
import { ForgotForm } from "./forgot-form";

export const metadata: Metadata = { title: "Восстановление пароля" };

export default function ForgotPasswordPage() {
  return (
    <>
      <div className="mb-8">
        <h1 className="font-display text-[1.75rem] font-semibold tracking-tight">Забыли пароль?</h1>
        <p className="mt-2 text-muted-foreground">Укажите e-mail учётной записи, и мы пришлём ссылку для сброса.</p>
      </div>
      <ForgotForm />
    </>
  );
}
