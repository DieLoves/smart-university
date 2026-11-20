import { Suspense } from "react";
import { requireRole } from "@/server/auth/session";
import { PageSkeleton } from "@/components/common/page-skeleton";

/** Every page under /student is for the "student" role only; anyone else goes to their own dashboard. */
export default function StudentLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <StudentGate>{children}</StudentGate>
    </Suspense>
  );
}

async function StudentGate({ children }: { children: React.ReactNode }) {
  await requireRole("student");
  return children;
}
