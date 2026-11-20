import { Suspense } from "react";
import { requireRole } from "@/server/auth/session";
import { PageSkeleton } from "@/components/common/page-skeleton";

/** Every page under /admin is for the "admin" role only; anyone else goes to their own dashboard. */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AdminGate>{children}</AdminGate>
    </Suspense>
  );
}

async function AdminGate({ children }: { children: React.ReactNode }) {
  await requireRole("admin");
  return children;
}
