import { Skeleton } from "@/components/ui/skeleton";

/** Fallback of a page while the session and the page data are being read. */
export function PageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Загрузка страницы" className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <StatGridSkeleton />
    </div>
  );
}

export function StatGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className="h-[136px] rounded-xl" />
      ))}
    </div>
  );
}
