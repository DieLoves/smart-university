import type { FacultyNode } from "@/server/structure/queries";
import { specialtyLabel } from "@/lib/specialty-label";
import { EmptyState } from "@/components/common/empty-state";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { DeleteGroupButton, GroupDialog } from "./group-dialog";
import { DeleteSpecialtyButton, SpecialtyDialog } from "./specialty-dialog";

/*
 * Блок «Специальности и группы» — серверный компонент, как «Факультеты»: дерево пришло со страницы,
 * здесь его раскладывают по карточкам. Клиентские только диалоги и удаление; им передаём простые
 * данные (id, строки, списки выбора), посчитанные один раз здесь.
 */
export function SpecialtiesSection({ faculties }: { faculties: FacultyNode[] }) {
  const facultyOptions = faculties.map((f) => ({ value: String(f.id), label: f.name }));
  const specialtyOptions = faculties.flatMap((f) =>
    f.specialties.map((s) => ({ value: String(s.id), label: specialtyLabel(s) })),
  );

  return (
    <section aria-labelledby="specialties-heading" className="flex flex-col gap-4">
      <div>
        <h2 id="specialties-heading" className="text-lg font-semibold">
          Специальности и группы
        </h2>
        <p className="text-sm text-muted-foreground">
          Удалить можно специальность без групп и учебных планов и группу без студентов.
        </p>
      </div>

      {faculties.length === 0 ? (
        <EmptyState title="Факультетов пока нет" description="Сначала добавьте факультет, затем в нём появятся специальности." />
      ) : (
        faculties.map((faculty) => (
          <Card key={faculty.id}>
            <CardHeader className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-heading text-base leading-snug font-medium">{faculty.name}</h3>
              <SpecialtyDialog faculties={facultyOptions} facultyId={faculty.id} />
            </CardHeader>
            <CardContent>
              {faculty.specialties.length === 0 ? (
                <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
                  В этом факультете пока нет специальностей.
                </p>
              ) : (
                <ul className="flex flex-col divide-y">
                  {faculty.specialties.map((s) => {
                    const specialty = { id: s.id, name: s.name, code: s.code };
                    return (
                      <li key={s.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <span className="font-mono text-xs text-muted-foreground">{s.code}</span>
                            <p className="font-medium">{s.name}</p>
                          </div>
                          <div className="flex shrink-0 gap-1">
                            <SpecialtyDialog faculties={facultyOptions} facultyId={faculty.id} specialty={specialty} />
                            <DeleteSpecialtyButton specialty={specialty} />
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {s.groups.length === 0 ? (
                            <p className="text-sm text-muted-foreground">В этой специальности пока нет групп.</p>
                          ) : (
                            s.groups.map((g) => {
                              const group = { id: g.id, name: g.name, admissionYear: g.admissionYear };
                              return (
                                <div
                                  key={g.id}
                                  className="flex items-center gap-0.5 rounded-full bg-secondary py-0.5 pr-1 pl-3 text-sm text-secondary-foreground"
                                >
                                  <span aria-hidden className="tabular-nums">
                                    {g.name} · {g.studentsCount}
                                  </span>
                                  <span className="sr-only">
                                    {g.name}, студентов: {g.studentsCount}
                                  </span>
                                  <GroupDialog specialties={specialtyOptions} specialtyId={s.id} group={group} />
                                  <DeleteGroupButton group={group} />
                                </div>
                              );
                            })
                          )}
                          <GroupDialog specialties={specialtyOptions} specialtyId={s.id} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        ))
      )}
    </section>
  );
}
