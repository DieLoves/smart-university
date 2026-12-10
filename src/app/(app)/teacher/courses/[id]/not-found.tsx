import Link from "next/link";
import { EmptyState } from "@/components/common/empty-state";
import { buttonVariants } from "@/components/ui/button";

export default function CourseNotFound() {
  return (
    <EmptyState
      title="Курс не найден"
      description="Такого курса нет среди ваших: возможно, его передали другому преподавателю или в адресе опечатка."
      action={
        <Link href="/teacher/courses" className={buttonVariants({ variant: "outline" })}>
          К моим курсам
        </Link>
      }
    />
  );
}
