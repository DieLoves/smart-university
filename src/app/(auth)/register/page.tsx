import type { Metadata } from "next";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = { title: "Регистрация" };

export default function RegisterPage() {
  return (
    <>
      <div className="mb-8">
        <h1 className="font-display text-[1.75rem] font-semibold tracking-tight">Регистрация</h1>
        <p className="mt-2 text-muted-foreground">
          Заполните заявку. Войти можно будет после того, как администратор её подтвердит.
        </p>
      </div>
      <RegisterForm />
    </>
  );
}
