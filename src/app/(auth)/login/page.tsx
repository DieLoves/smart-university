import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { dashboardPath, getCurrentUser } from "@/server/auth/session";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Вход" };

export default function LoginPage() {
  return (
    <>
      {/* Already signed in? Go straight to the dashboard. Reads the cookie, so it sits in <Suspense>. */}
      <Suspense>
        <RedirectIfSignedIn />
      </Suspense>
      <div className="mb-8">
        <h1 className="font-display text-[1.75rem] font-semibold tracking-tight">Вход</h1>
        <p className="mt-2 text-muted-foreground">Войдите, чтобы открыть расписание, журнал и экзамены.</p>
      </div>
      <LoginForm />
    </>
  );
}

async function RedirectIfSignedIn(): Promise<null> {
  const user = await getCurrentUser();
  if (user) redirect(dashboardPath(user.role));
  return null;
}
