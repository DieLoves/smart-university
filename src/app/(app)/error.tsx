"use client";

import { ErrorView } from "@/components/common/error-view";

// Граница ошибок кабинета: каркас (меню, шапка) остаётся, заменяется только содержимое страницы.
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorView error={error} retry={retry} />;
}
