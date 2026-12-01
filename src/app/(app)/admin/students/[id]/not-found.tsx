import Link from "next/link";
import { EmptyState } from "@/components/common/empty-state";
import { buttonVariants } from "@/components/ui/button";

export default function StudentNotFound() {
  return (
    <EmptyState
      title="Студент не найден"
      description="Такого студента нет: возможно, его удалили или в адресе опечатка."
      action={
        <Link href="/admin/students" className={buttonVariants({ variant: "outline" })}>
          К списку студентов
        </Link>
      }
    />
  );
}
