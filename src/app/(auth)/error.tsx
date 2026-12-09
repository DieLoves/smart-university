"use client";

import { ErrorView } from "@/components/common/error-view";

export default function AuthError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorView error={error} retry={retry} />;
}
