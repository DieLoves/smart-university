import Link from "next/link";
import { EmptyState } from "@/components/common/empty-state";
import { buttonVariants } from "@/components/ui/button";

export default function StudentCourseNotFound() {
  return (
    <EmptyState
      title="Курс не найден"
      description="Такого курса нет среди ваших: возможно, вас с него отчислили или в адресе опечатка."
      action={
        <Link href="/student/courses" className={buttonVariants({ variant: "outline" })}>
          К моим курсам
        </Link>
      }
    />
  );
}
