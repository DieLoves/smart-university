"use client";

import type { ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export type ExamTabId = "questions" | "results";

/* Вкладка живёт в адресе: ?tab=results (у «Вопросов» параметра нет); переход — push, «Назад» возвращает вкладку. */
export function ExamTabs({ tab, children }: { tab: ExamTabId; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();

  return (
    <Tabs value={tab} onValueChange={(value) => router.push(value === "results" ? `${pathname}?tab=results` : pathname, { scroll: false })}>
      <TabsList>
        <TabsTrigger value="questions">Вопросы</TabsTrigger>
        <TabsTrigger value="results">Результаты</TabsTrigger>
      </TabsList>
      {/* Данные нужной вкладки читает сервер, поэтому панель одна — активная. */}
      <TabsContent value={tab} className="pt-4">
        {children}
      </TabsContent>
    </Tabs>
  );
}
