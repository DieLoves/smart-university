import { EXAM_STATUS_LABELS, type ExamStatus } from "@/server/exams/constants";
import { Badge } from "@/components/ui/badge";

/** «Черновик» — нейтральный, «Опубликован» — основной цвет. Без серверных зависимостей. */
export function ExamStatusBadge({ status }: { status: ExamStatus }) {
  return <Badge variant={status === "published" ? "default" : "secondary"}>{EXAM_STATUS_LABELS[status]}</Badge>;
}
