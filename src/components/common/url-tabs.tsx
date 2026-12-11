"use client";

import type { ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export type UrlTab = { value: string; label: string };

/*
 * Вкладки, которые живут в адресе: первая — без параметра, остальные — ?tab=<value>. Переход — push,
 * «Назад» возвращает прежнюю вкладку. Данные активной вкладки читает сервер, поэтому панель одна.
 * Новая вкладка (например, «Задания») = ещё один элемент tabs и ветка на странице.
 */
export function UrlTabs({ value, tabs, children }: { value: string; tabs: UrlTab[]; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const first = tabs[0]?.value;

  return (
    <Tabs value={value} onValueChange={(next) => router.push(next === first ? pathname : `${pathname}?tab=${next}`, { scroll: false })}>
      <TabsList>
        {tabs.map((tab) => (
          <TabsTrigger key={tab.value} value={tab.value}>
            {tab.label}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value={value} className="pt-4">
        {children}
      </TabsContent>
    </Tabs>
  );
}
