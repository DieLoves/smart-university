import Link from "next/link";
import { EmptyState } from "@/components/common/empty-state";
import { buttonVariants } from "@/components/ui/button";

export default function AttemptNotFound() {
  return (
    <EmptyState
      title="Попытка не найдена"
      description="Такой попытки нет среди ваших: возможно, в адресе опечатка."
      action={
        <Link href="/student/courses" className={buttonVariants({ variant: "outline" })}>
          К моим курсам
        </Link>
      }
    />
  );
}
