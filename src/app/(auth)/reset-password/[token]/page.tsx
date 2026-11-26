import { Suspense } from "react";
import type { Metadata } from "next";
import { ResetForm } from "./reset-form";

export const metadata: Metadata = { title: "Новый пароль" };

export default function ResetPasswordPage({ params }: PageProps<"/reset-password/[token]">) {
  return (
    <>
      <div className="mb-8">
        <h1 className="font-display text-[1.75rem] font-semibold tracking-tight">Новый пароль</h1>
        <p className="mt-2 text-muted-foreground">Придумайте новый пароль для входа в Smart University.</p>
      </div>
      {/* params динамического маршрута читаются внутри <Suspense> (Cache Components). */}
      <Suspense>
        <ResetSection params={params} />
      </Suspense>
    </>
  );
}

async function ResetSection({ params }: Pick<PageProps<"/reset-password/[token]">, "params">) {
  const { token } = await params;
  return <ResetForm token={token} />;
}
