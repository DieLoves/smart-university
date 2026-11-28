"use client";

/*
 * Поиск и фильтры списка. Состояние живёт в адресной строке (?q=…&faculty=…), а не в useState:
 * ссылкой можно поделиться, «Назад» возвращает прежний фильтр, а страница-сервер читает те же
 * параметры из searchParams и сама выбирает данные.
 *
 * useSearchParams требует <Suspense> вокруг компонента (так велит документация Next для Cache
 * Components), поэтому на странице: <Suspense fallback={…}><FilterBar … /></Suspense>.
 */

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export type FilterOption = { value: string; label: string };
export type Filter = { key: string; label: string; options: FilterOption[] };

type FilterBarProps = {
  /** Поле поиска пишет в параметр q. Не передали — поиска нет. */
  search?: { placeholder: string };
  filters: Filter[];
};

// Ждём паузу в наборе, чтобы не дёргать сервер на каждую букву.
const SEARCH_DELAY_MS = 300;

export function FilterBar({ search, filters }: FilterBarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // Меняет параметры в URL. Пустое значение удаляет параметр (в адресе не бывает «?q=»), а page
  // сбрасывается всегда: при новом фильтре нужна первая страница результатов.
  function apply(changes: Record<string, string | null>) {
    const next = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    next.delete("page");
    const query = next.toString();
    // replace, а не push: каждая буква поиска не должна становиться отдельным шагом «Назад».
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  // Текст поиска — в useState, чтобы поле откликалось сразу; в URL он попадает с задержкой.
  const [query, setQuery] = useState(searchParams.get("q") ?? "");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  function onSearchChange(value: string) {
    setQuery(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => apply({ q: value.trim() }), SEARCH_DELAY_MS);
  }

  return (
    <div role="search" className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
      {search ? (
        <div className="relative sm:w-72">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            aria-label="Поиск"
            placeholder={search.placeholder}
            className="h-9 bg-card pl-8"
            value={query}
            onChange={(event) => onSearchChange(event.target.value)}
          />
        </div>
      ) : null}

      {filters.map((filter) => {
        // Первый пункт — «все»: его значение "" убирает параметр из URL.
        const items = [{ value: "", label: `${filter.label}: все` }, ...filter.options];
        return (
          <Select
            key={filter.key}
            items={items}
            value={searchParams.get(filter.key) ?? ""}
            onValueChange={(value) => apply({ [filter.key]: value })}
          >
            <SelectTrigger aria-label={filter.label} className="h-9 w-full bg-card sm:w-auto sm:min-w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {items.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        );
      })}
    </div>
  );
}
