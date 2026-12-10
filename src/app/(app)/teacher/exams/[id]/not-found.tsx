import Link from "next/link";
import { EmptyState } from "@/components/common/empty-state";
import { buttonVariants } from "@/components/ui/button";

export default function ExamNotFound() {
  return (
    <EmptyState
      title="Тест не найден"
      description="Такого теста нет среди ваших: возможно, его удалили или в адресе опечатка."
      action={
        <Link href="/teacher/exams" className={buttonVariants({ variant: "outline" })}>
          К списку тестов
        </Link>
      }
    />
  );
}
