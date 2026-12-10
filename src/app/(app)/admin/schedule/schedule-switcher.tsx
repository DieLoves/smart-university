"use client";

import type { ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { ScheduleView } from "@/server/schedule/queries";
import { FilterBar, type FilterOption } from "@/components/common/filter-bar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const VIEW_LABELS: Record<ScheduleView, string> = {
  group: "Группа",
  teacher: "Преподаватель",
  room: "Аудитория",
};

/*
 * Чьё расписание показать (задание F05). Всё живёт в адресе: ?view=teacher&id=7&week=2026-12-07.
 * Вид «Группа» — по умолчанию, параметра view у него нет; без id сервер берёт первый объект списка,
 * и выбор этого первого объекта тоже убирает id из адреса. Смена вида сбрасывает id (у другого вида
 * свои объекты), неделя остаётся. Переходы — push: «Назад» возвращает прежний выбор.
 */
export function ScheduleSwitcher({
  view,
  targets,
  children,
}: {
  view: ScheduleView;
  /** Объекты текущего вида (группы, преподаватели или аудитории); первый — по умолчанию. */
  targets: FilterOption[];
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function onViewChange(value: unknown) {
    const next = new URLSearchParams(searchParams.toString());
    if (value === "teacher" || value === "room") next.set("view", value);
    else next.delete("view");
    next.delete("id");
    const query = next.toString();
    router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  return (
    <Tabs value={view} onValueChange={onViewChange}>
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <TabsList aria-label="Чьё расписание">
          {(Object.keys(VIEW_LABELS) as ScheduleView[]).map((v) => (
            <TabsTrigger key={v} value={v}>
              {VIEW_LABELS[v]}
            </TabsTrigger>
          ))}
        </TabsList>
        {targets.length > 0 ? (
          <FilterBar
            filters={[{ key: "id", label: VIEW_LABELS[view], options: targets, defaultValue: targets[0].value }]}
          />
        ) : null}
      </div>
      {/* Данные выбранного вида читает сервер, поэтому панель одна — активная. */}
      <TabsContent value={view} className="pt-4">
        {children}
      </TabsContent>
    </Tabs>
  );
}
