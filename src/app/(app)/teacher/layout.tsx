import { Suspense } from "react";
import { requireRole } from "@/server/auth/session";
import { PageSkeleton } from "@/components/common/page-skeleton";

/** Every page under /teacher is for the "teacher" role only; anyone else goes to their own dashboard. */
export default function TeacherLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TeacherGate>{children}</TeacherGate>
    </Suspense>
  );
}

async function TeacherGate({ children }: { children: React.ReactNode }) {
  await requireRole("teacher");
  return children;
}
