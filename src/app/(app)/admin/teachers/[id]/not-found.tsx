import Link from "next/link";
import { EmptyState } from "@/components/common/empty-state";
import { buttonVariants } from "@/components/ui/button";

export default function TeacherNotFound() {
  return (
    <EmptyState
      title="Преподаватель не найден"
      description="Такого преподавателя нет: возможно, его удалили или в адресе опечатка."
      action={
        <Link href="/admin/teachers" className={buttonVariants({ variant: "outline" })}>
          К списку преподавателей
        </Link>
      }
    />
  );
}
