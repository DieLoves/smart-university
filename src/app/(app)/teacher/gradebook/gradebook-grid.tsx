"use client";

/*
 * Сетка журнала «студенты × занятия». Первая колонка (ФИО) закреплена: на узком экране таблица
 * прокручивается вбок, а фамилии остаются на месте. Ячейка — кнопка (в порядке Tab) с плашкой оценки
 * и меткой посещаемости; клик открывает один общий диалог ячейки, а не по диалогу на каждую из сотен
 * ячеек. Дата в шапке открывает диалог темы занятия. Строки должников подсвечены цветом оценки 2.
 */

import { useRef, useState } from "react";
import type { GradebookCell } from "@/server/journal/queries";
import type { AttendanceStatus } from "@/server/journal/constants";
import { cn } from "@/lib/utils";
import { AttendanceMark, DebtBadge, GradePill } from "@/components/journal/marks";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CellDialog, type CellTarget } from "./cell-dialog";
import { TopicDialog } from "./topic-dialog";

export type GridLesson = {
  lessonId: number;
  /** Заголовок колонки: «03.12» (или «03.12 10:40», если в этот день два занятия). */
  header: string;
  /** Для подписей: «3 декабря» (или «3 декабря, 10:40»). */
  label: string;
  dateTime: string;
  topic: string | null;
};

export type GridStudent = {
  studentId: number;
  fullName: string;
  /** «Иванов И. И.» */
  shortName: string;
  /** Уже отформатированы на сервере: «4,25», «86 %» или «—». */
  avg: string;
  attendance: string;
  final: number | null;
  debt: boolean;
};

const ATTENDANCE_WORDS: Record<AttendanceStatus, string> = {
  present: "был",
  absent: "не был",
  late: "опоздал",
  excused: "уважительная причина",
};

/** «Иванов И. И., 3 декабря: оценка 4, был». */
function cellLabel(student: GridStudent, lesson: GridLesson, cell: GradebookCell | undefined): string {
  const grade = cell?.grade ? `оценка ${cell.grade}` : "без оценки";
  const attendance = cell?.attendance ? ATTENDANCE_WORDS[cell.attendance] : "не отмечено";
  const comment = cell?.comment ? ", есть комментарий" : "";
  return `${student.shortName}, ${lesson.label}: ${grade}, ${attendance}${comment}`;
}

export function GradebookGrid({
  courseId,
  subject,
  groupName,
  lessons,
  students,
  cells,
}: {
  courseId: number;
  subject: string;
  groupName: string;
  lessons: GridLesson[];
  students: GridStudent[];
  cells: Record<string, GradebookCell>;
}) {
  // Выбранная ячейка хранится отдельно от open: пока диалог закрывается (анимация), его текст не пропадает.
  const [selected, setSelected] = useState<{ studentId: number; lessonId: number } | null>(null);
  const [open, setOpen] = useState(false);
  // Куда вернуть фокус после закрытия диалога: на ячейку, с которой его открыли.
  const returnFocus = useRef<HTMLButtonElement | null>(null);

  const student = selected && students.find((s) => s.studentId === selected.studentId);
  const lesson = selected && lessons.find((l) => l.lessonId === selected.lessonId);
  const target: CellTarget | null =
    student && lesson
      ? {
          courseId,
          studentId: student.studentId,
          studentName: student.fullName,
          lessonId: lesson.lessonId,
          lessonLabel: lesson.label,
          topic: lesson.topic,
          cell: cells[`${student.studentId}:${lesson.lessonId}`] ?? null,
        }
      : null;

  return (
    <>
      <div className="min-w-0 rounded-xl border bg-card">
        <Table aria-label={`Журнал: ${subject}, ${groupName}`} className="w-max min-w-full">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead scope="col" className="sticky left-0 z-10 min-w-36 bg-card sm:min-w-52">
                Студент
              </TableHead>
              {lessons.map((l) => (
                <TableHead key={l.lessonId} scope="col" className="h-auto px-1 py-1 text-center">
                  <TopicDialog lesson={l} subject={subject} />
                </TableHead>
              ))}
              <TableHead scope="col" className="text-right">
                Средний
              </TableHead>
              <TableHead scope="col" className="text-right">
                Посещ.
              </TableHead>
              <TableHead scope="col" className="pr-4 text-center">
                Итог
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {students.map((s) => (
              <TableRow key={s.studentId} data-debt={s.debt ? true : undefined} className={cn(s.debt && "bg-grade-2-bg/40")}>
                <TableHead
                  scope="row"
                  className={cn(
                    "sticky left-0 z-10 bg-card font-normal",
                    // Закреплённая ячейка непрозрачна (под ней едут соседние), поэтому оттенок должника
                    // накладывается поверх фона карточки, а не вместо него.
                    s.debt && "bg-linear-to-r from-grade-2-bg/40 to-grade-2-bg/40",
                  )}
                >
                  <span className="flex items-center gap-2">
                    <span title={s.fullName}>{s.shortName}</span>
                    {s.debt ? <DebtBadge /> : null}
                  </span>
                </TableHead>
                {lessons.map((l) => {
                  const cell = cells[`${s.studentId}:${l.lessonId}`];
                  return (
                    <TableCell key={l.lessonId} className="px-1 py-1 text-center">
                      <button
                        type="button"
                        aria-label={cellLabel(s, l, cell)}
                        onClick={(event) => {
                          returnFocus.current = event.currentTarget;
                          setSelected({ studentId: s.studentId, lessonId: l.lessonId });
                          setOpen(true);
                        }}
                        className="relative mx-auto flex h-9 min-w-14 items-center justify-center gap-1 rounded-md px-1 outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
                      >
                        {cell?.grade ? <GradePill value={cell.grade} /> : null}
                        {cell?.attendance ? <AttendanceMark status={cell.attendance} /> : null}
                        {!cell?.grade && !cell?.attendance ? <span className="text-muted-foreground/60">·</span> : null}
                        {cell?.comment ? (
                          <span aria-hidden className="absolute top-1 right-1 size-1.5 rounded-full bg-primary" />
                        ) : null}
                      </button>
                    </TableCell>
                  );
                })}
                <TableCell data-slot="student-avg" className="text-right font-medium tabular-nums">
                  {s.avg}
                </TableCell>
                <TableCell className="text-right tabular-nums">{s.attendance}</TableCell>
                <TableCell className="pr-4 text-center">{s.final === null ? "—" : <GradePill value={s.final} />}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <p className="text-sm text-muted-foreground">
        «+» — был, <span className="text-absence">«н»</span> — не был, <span className="text-absence">«оп»</span> — опоздал,
        «у» — уважительная причина. Точка в углу ячейки — есть комментарий. «Итог» — итоговая оценка по курсу.
      </p>

      <CellDialog target={target} open={open} onOpenChange={setOpen} returnFocus={returnFocus} />
    </>
  );
}
