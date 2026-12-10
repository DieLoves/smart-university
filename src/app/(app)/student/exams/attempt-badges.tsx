import { ATTEMPT_STATUS_LABELS, type AttemptStatus } from "@/server/exams/constants";
import { Badge } from "@/components/ui/badge";

/** «Идёт» — основной цвет, «Завершена» — нейтральный, «Время вышло» — контур. Без серверных зависимостей. */
export function AttemptStatusBadge({ status }: { status: AttemptStatus }) {
  const variant = status === "in_progress" ? "default" : status === "finished" ? "secondary" : "outline";
  return <Badge variant={variant}>{ATTEMPT_STATUS_LABELS[status]}</Badge>;
}

/** «Сдано» / «Не сдано» цветами оценок 5 и 2; null (попытка идёт) — прочерк. */
export function PassedBadge({ passed }: { passed: boolean | null }) {
  if (passed === null) return <span className="text-muted-foreground">—</span>;
  return (
    <Badge className={passed ? "bg-grade-5-bg text-grade-5" : "bg-grade-2-bg text-grade-2"}>{passed ? "Сдано" : "Не сдано"}</Badge>
  );
}
