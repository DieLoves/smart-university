"use client";

import type { ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export type CurriculaTabId = "subjects" | "plans";

/*
 * Переключатель вкладок. Активная вкладка живёт в адресе: ?tab=plans (у «Дисциплин» параметра
 * нет). Переход — push, поэтому «Назад» возвращает предыдущую вкладку. Выбранную специальность
 * при переключении оставляем в адресе, пустые параметры не пишем.
 */
export function CurriculaTabs({ tab, children }: { tab: CurriculaTabId; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function onChange(value: unknown) {
    const next = new URLSearchParams(searchParams.toString());
    if (value === "plans") next.set("tab", "plans");
    else next.delete("tab");
    const query = next.toString();
    router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  return (
    <Tabs value={tab} onValueChange={onChange}>
      <TabsList>
        <TabsTrigger value="subjects">Дисциплины</TabsTrigger>
        <TabsTrigger value="plans">Учебные планы</TabsTrigger>
      </TabsList>
      {/* Данные нужной вкладки читает сервер, поэтому панель одна — активная. */}
      <TabsContent value={tab} className="pt-4">
        {children}
      </TabsContent>
    </Tabs>
  );
}
