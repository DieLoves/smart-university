import { cn } from "@/lib/utils";
import { ATTENDANCE_LABELS, type AttendanceStatus } from "@/server/journal/constants";

/*
 * Отметки журнала по design-direction.md: плашка оценки цветом своей оценки, метки посещаемости
 * «н» и «оп» цветом пропуска, «у» и «+» вторичным текстом, бейдж «долг» цветом оценки 2.
 * Без серверных зависимостей: годится и для серверных страниц, и для клиентской сетки журнала.
 */

const GRADE_STYLE: Record<number, string> = {
  5: "bg-grade-5-bg text-grade-5",
  4: "bg-grade-4-bg text-grade-4",
  3: "bg-grade-3-bg text-grade-3",
  2: "bg-grade-2-bg text-grade-2",
};

export function GradePill({ value, className }: { value: number; className?: string }) {
  return (
    <span
      className={cn(
        "inline-grid h-7 min-w-7 place-items-center rounded-sm px-1 font-medium tabular-nums",
        GRADE_STYLE[value] ?? "bg-muted",
        className,
      )}
    >
      {value}
    </span>
  );
}

const ATTENDANCE_STYLE: Record<AttendanceStatus, string> = {
  present: "text-muted-foreground",
  absent: "text-absence",
  late: "text-absence",
  excused: "text-muted-foreground",
};

export function AttendanceMark({ status, className }: { status: AttendanceStatus; className?: string }) {
  return <span className={cn("text-sm font-medium", ATTENDANCE_STYLE[status], className)}>{ATTENDANCE_LABELS[status]}</span>;
}

export function DebtBadge() {
  return <span className="rounded-sm bg-grade-2-bg px-1.5 py-0.5 text-xs font-medium text-grade-2">долг</span>;
}
