import { Suspense } from "react";
import type { Metadata } from "next";
import { requireUser } from "@/server/auth/session";
import { getProfile } from "@/server/users/queries";
import { formatShortDate } from "@/lib/format";
import { roleLabel } from "@/components/shell/nav-config";
import { PageHeader } from "@/components/common/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { ChangePasswordForm } from "./change-password-form";

export const metadata: Metadata = { title: "Профиль" };

export default function ProfilePage() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Профиль" description="Ваша учётная запись и смена пароля." />
      <Suspense fallback={<Skeleton className="h-72 max-w-md rounded-xl" />}>
        <ProfileContent />
      </Suspense>
    </div>
  );
}

async function ProfileContent() {
  const user = await requireUser();
  const profile = await getProfile(user.id);
  const rows = [
    { label: "Имя", value: user.displayName },
    { label: "E-mail", value: profile.email },
    { label: "Роль", value: roleLabel[user.role] },
    ...profile.details,
    { label: "Зарегистрирован", value: formatShortDate(profile.createdAt) },
  ];

  return (
    <div className="flex flex-col gap-8">
      <dl className="grid max-w-md grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
        {rows.map((r) => (
          <div key={r.label} className="contents">
            <dt className="text-muted-foreground">{r.label}</dt>
            <dd className="font-medium">{r.value}</dd>
          </div>
        ))}
      </dl>
      <section aria-labelledby="password-heading" className="flex flex-col gap-4">
        <h2 id="password-heading" className="text-lg font-semibold">
          Смена пароля
        </h2>
        <ChangePasswordForm />
      </section>
    </div>
  );
}
