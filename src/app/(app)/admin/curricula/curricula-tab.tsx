import { getCurricula, listSubjectsForSelect } from "@/server/catalog/queries";
import { listSpecialtiesForSelect } from "@/server/structure/queries";
import { specialtyLabel } from "@/lib/specialty-label";
import { formatCount } from "@/lib/format";
import { EmptyState } from "@/components/common/empty-state";
import { FilterBar } from "@/components/common/filter-bar";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { CurriculumSubjectDialog, DeleteCurriculumSubjectButton } from "./curriculum-subject-dialog";

/*
 * Вкладка «Учебные планы»: выбор специальности (?specialty=) и сетка из 8 семестров. Серверный
 * компонент: данные читает сам, диалоги и подтверждение удаления — клиентские.
 */
export async function CurriculaTab({ specialtyParam }: { specialtyParam: string | undefined }) {
  const specialties = await listSpecialtiesForSelect();
  const specialtyId = specialties.find((s) => String(s.id) === specialtyParam)?.id;

  return (
    <div className="flex flex-col gap-5">
      <FilterBar
        filters={[
          {
            key: "specialty",
            label: "Специальность",
            options: specialties.map((s) => ({ value: String(s.id), label: specialtyLabel(s) })),
          },
        ]}
      />
      {specialtyId === undefined ? (
        <EmptyState
          title="Выберите специальность"
          description="Откроется её учебный план: дисциплины по восьми семестрам."
        />
      ) : (
        <Semesters specialtyId={specialtyId} />
      )}
    </div>
  );
}

async function Semesters({ specialtyId }: { specialtyId: number }) {
  const [plan, subjects] = await Promise.all([getCurricula(specialtyId), listSubjectsForSelect()]);

  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {plan.map((semester) => {
        const hours = semester.items.reduce((sum, i) => sum + i.hours, 0);
        const credits = semester.items.reduce((sum, i) => sum + i.credits, 0);
        const scope = { specialtyId, semesterNo: semester.semesterNo };
        return (
          <li key={semester.semesterNo}>
            <Card role="group" className="h-full" aria-labelledby={`semester-${semester.semesterNo}`}>
              <CardHeader>
                <CardTitle id={`semester-${semester.semesterNo}`} className="text-base">
                  Семестр {semester.semesterNo}
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-3">
                {semester.items.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Дисциплин пока нет.</p>
                ) : (
                  <ul className="flex flex-col divide-y">
                    {semester.items.map((item) => (
                      <li key={item.id} className="flex items-start justify-between gap-2 py-2 first:pt-0">
                        <div className="min-w-0">
                          <p className="font-medium">{item.subjectName}</p>
                          <p className="text-xs text-muted-foreground tabular-nums">
                            {item.hours} ч · {item.credits} з.е.
                          </p>
                          <Badge variant="secondary" className="mt-1">
                            {item.controlForm}
                          </Badge>
                        </div>
                        <div className="flex shrink-0">
                          <CurriculumSubjectDialog scope={scope} subjects={subjects} row={item} />
                          <DeleteCurriculumSubjectButton row={item} semesterNo={semester.semesterNo} />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-auto">
                  <CurriculumSubjectDialog scope={scope} subjects={subjects} />
                </div>
              </CardContent>
              <CardFooter className="justify-between text-sm text-muted-foreground tabular-nums">
                <span>Итого за семестр</span>
                <span>
                  {formatCount(hours)} ч · {formatCount(credits)} з.е.
                </span>
              </CardFooter>
            </Card>
          </li>
        );
      })}
    </ul>
  );
}
