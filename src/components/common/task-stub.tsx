import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

/** Assignments of the user (docs/tasks/). A route of an assignment shows this card until it is done. */
const TASKS: Record<string, { title: string; file: string }> = {
  F02: { title: "Карточка студента", file: "docs/tasks/F02-student-card.md" },
  F04: { title: "Специальности и группы", file: "docs/tasks/F04-specialties-groups.md" },
  F09: { title: "Дисциплины и аудитории", file: "docs/tasks/F09-subjects-classrooms.md" },
};

/**
 * embedded — заглушка стоит блоком на готовой странице (F04 на /admin/structure): заголовок h2
 * вместо h1 (h1 у страницы один) и без ссылки «На главную».
 */
export function TaskStub({ id, embedded = false }: { id: string; embedded?: boolean }) {
  const task = TASKS[id];
  const Heading = embedded ? "h2" : "h1";
  return (
    <Card className="gap-4 px-6 py-6">
      <span className="w-fit rounded-md bg-highlight px-2 py-0.5 text-xs font-semibold text-highlight-foreground">
        Задание {id}
      </span>
      <div>
        <Heading className="font-display text-xl font-semibold tracking-tight">
          {task?.title ?? `Задание ${id}`}
        </Heading>
        <p className="mt-2 text-muted-foreground">
          {embedded ? "Этот блок страницы делаете вы" : "Эту страницу делаете вы"}. Маршрут и серверная часть уже
          готовы, что сделать и как проверить — в карточке задания:
        </p>
      </div>
      <code className="w-fit max-w-full rounded-md bg-secondary px-2 py-1 font-mono text-sm break-all">
        {task?.file ?? "docs/tasks/README.md"}
      </code>
      {embedded ? null : (
        <Link href="/" className={buttonVariants({ variant: "outline", className: "w-fit" })}>
          На главную
        </Link>
      )}
    </Card>
  );
}
