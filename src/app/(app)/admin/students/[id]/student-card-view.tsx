import type { StudentCard } from "@/server/students/queries";
import { STUDENT_STATUSES } from "@/server/students/constants";
import { formatDateTime, formatGpa } from "@/lib/format";
import { DataTable } from "@/components/common/data-table";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { StatCard } from "@/components/common/stat-card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StudentDialog } from "../student-dialog";
import { StudentActions } from "./student-actions";

/*
 * Карточка студента (серверный компонент): считает строки и форматирует даты — APP_TIMEZONE
 * живёт только на сервере. Клиентские только диалоги и подтверждения (student-actions.tsx).
 */

const debtReasons: Record<StudentCard["debts"][number]["reason"], string> = {
  low_grade: "Низкий балл",
  low_attendance: "Низкая посещаемость",
  exam_failed: "Экзамен не сдан",
};

const percentFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });
const formatPercent = (value: number) => `${percentFormat.format(value)} %`;

/** Дата рождения приходит как Date в UTC: «04.03.2006». */
function formatBirthDate(date: Date) {
  const [y, m, d] = date.toISOString().slice(0, 10).split("-");
  return `${d}.${m}.${y}`;
}

export function StudentCardView({ card, groups }: { card: StudentCard; groups: { id: number; name: string; facultyId: number }[] }) {
  const s = card.card;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={s.fullName}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span>Группа {s.groupName}</span>
            <span className="flex flex-wrap gap-1">
              <Badge variant={s.status === "studying" ? "secondary" : s.status === "expelled" ? "destructive" : "outline"}>
                {STUDENT_STATUSES[s.status]}
              </Badge>
              {s.isArchived ? <Badge variant="outline">В архиве</Badge> : null}
            </span>
          </span>
        }
        actions={
          <StudentActions
            studentId={s.studentId}
            fullName={s.fullName}
            groupId={s.groupId}
            groupName={s.groupName}
            status={s.status}
            isArchived={s.isArchived}
            groups={groups.map((g) => ({ id: g.id, name: g.name }))}
          />
        }
      />

      <Tabs defaultValue="data">
        <TabsList activateOnFocus>
          <TabsTrigger value="data">Данные</TabsTrigger>
          <TabsTrigger value="performance">Успеваемость</TabsTrigger>
          <TabsTrigger value="history">История</TabsTrigger>
        </TabsList>

        <TabsContent value="data" className="pt-4">
          <section aria-labelledby="student-data-heading" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="student-data-heading" className="text-lg font-semibold">
                Данные студента
              </h2>
              <StudentDialog
                student={{
                  id: s.studentId,
                  lastName: s.lastName,
                  firstName: s.firstName,
                  middleName: s.middleName,
                  birthDate: s.birthDate.toISOString().slice(0, 10),
                  phone: s.phone,
                  email: s.email,
                  cardNo: s.cardNo,
                  admissionYear: s.admissionYear,
                }}
              />
            </div>
            <dl className="grid max-w-2xl gap-x-6 gap-y-3 rounded-xl border bg-card p-5 text-sm sm:grid-cols-[10rem_1fr]">
              <dt className="text-muted-foreground">№ студбилета</dt>
              <dd>{s.cardNo}</dd>
              <dt className="text-muted-foreground">Группа</dt>
              <dd>{s.groupName}</dd>
              <dt className="text-muted-foreground">Специальность</dt>
              <dd>{s.specialtyName}</dd>
              <dt className="text-muted-foreground">Факультет</dt>
              <dd>{s.facultyName}</dd>
              <dt className="text-muted-foreground">Год поступления</dt>
              <dd>{s.admissionYear}</dd>
              <dt className="text-muted-foreground">Дата рождения</dt>
              <dd>{formatBirthDate(s.birthDate)}</dd>
              <dt className="text-muted-foreground">Телефон</dt>
              <dd>{s.phone}</dd>
              <dt className="text-muted-foreground">E-mail</dt>
              <dd className="break-all">{s.email}</dd>
            </dl>
          </section>
        </TabsContent>

        <TabsContent value="performance" className="flex flex-col gap-6 pt-4">
          <div className="max-w-xs">
            <StatCard
              label="Средний балл"
              value={card.gpa === null ? "—" : formatGpa(card.gpa)}
              hint={card.gpa === null ? "Оценок пока нет" : "По всем курсам"}
            />
          </div>

          <section aria-labelledby="student-courses-heading" className="flex flex-col gap-3">
            <h2 id="student-courses-heading" className="text-lg font-semibold">
              Курсы
            </h2>
            <DataTable
              label="Курсы студента"
              columns={[
                { key: "subject", header: "Дисциплина" },
                { key: "avg", header: "Средний балл", className: "text-right tabular-nums" },
                { key: "attendance", header: "Посещаемость", className: "hidden text-right tabular-nums sm:table-cell" },
                { key: "final", header: "Итоговая", className: "text-right tabular-nums" },
              ]}
              rows={card.performance.map((p) => ({
                id: p.courseId,
                cells: {
                  subject: (
                    <div className="py-1.5 whitespace-normal">
                      <p className="font-medium">{p.subjectName}</p>
                      <p className="text-xs text-muted-foreground sm:hidden">
                        Посещаемость: {p.attendancePercent === null ? "—" : formatPercent(p.attendancePercent)}
                      </p>
                    </div>
                  ),
                  avg: p.avgGrade === null ? "—" : formatGpa(p.avgGrade),
                  attendance: p.attendancePercent === null ? "—" : formatPercent(p.attendancePercent),
                  final: p.finalGrade ?? "—",
                },
              }))}
              empty={<EmptyState title="Курсов пока нет" description="У группы студента ещё нет курсов в текущем семестре." />}
            />
          </section>

          <section aria-labelledby="student-debts-heading" className="flex flex-col gap-3">
            <h2 id="student-debts-heading" className="text-lg font-semibold">
              Долги
            </h2>
            {card.debts.length === 0 ? (
              <EmptyState title="Долгов нет" description="Низких баллов, пропусков и несданных экзаменов не найдено." />
            ) : (
              <ul className="flex flex-wrap gap-2">
                {card.debts.map((d) => (
                  <li key={`${d.subjectName}:${d.reason}`}>
                    <Badge variant="destructive" className="h-auto py-1 whitespace-normal">
                      {d.subjectName}: {debtReasons[d.reason]}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </TabsContent>

        <TabsContent value="history" className="pt-4">
          <section aria-labelledby="student-history-heading" className="flex flex-col gap-3">
            <h2 id="student-history-heading" className="text-lg font-semibold">
              История изменений
            </h2>
            {card.history.length === 0 ? (
              <EmptyState title="История пуста" description="Переводы, смены статуса и архив появятся здесь." />
            ) : (
              <ol className="max-w-2xl divide-y rounded-xl border bg-card text-sm">
                {card.history.map((h, i) => (
                  <li key={i} className="flex flex-col gap-0.5 px-5 py-3 sm:flex-row sm:gap-6">
                    <time className="shrink-0 text-muted-foreground tabular-nums sm:w-44" dateTime={h.at.toISOString()}>
                      {formatDateTime(h.at)}
                    </time>
                    <span>{h.text}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </TabsContent>
      </Tabs>
    </div>
  );
}
