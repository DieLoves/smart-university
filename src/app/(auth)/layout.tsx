import { Brand } from "@/components/shell/app-sidebar";
import { ThemeToggle } from "@/components/shell/theme-toggle";

/** Login, registration and password pages: the form on the left, a glimpse of the product on the right. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-svh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex flex-col px-4 py-5 sm:px-8">
        <header className="flex items-center justify-between">
          <Brand />
          <ThemeToggle />
        </header>
        <main className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-sm">{children}</div>
        </main>
      </div>
      <aside className="hidden p-3 lg:block">
        <div className="flex h-full flex-col justify-center gap-14 rounded-[1.75rem] bg-sidebar px-12 py-12 text-sidebar-foreground xl:px-16">
          <div className="max-w-xl">
            <p className="font-display text-[2.5rem] leading-[1.1] font-semibold tracking-tight text-balance">
              Расписание, журнал и экзамены в одном месте
            </p>
            <p className="mt-4 max-w-md text-muted-foreground">
              Для студентов, преподавателей и деканата: оценки и посещаемость видны сразу после занятия.
            </p>
          </div>
          <JournalPreview />
        </div>
      </aside>
    </div>
  );
}

// A static, decorative piece of the gradebook: what the teacher fills in after each lesson.
const DAYS = ["30.10", "06.11", "13.11", "20.11"];
const TODAY = 3;
const ROWS: { name: string; marks: string[] }[] = [
  { name: "Ахметова А.", marks: ["5", "4", "5", "5"] },
  { name: "Ким Д.", marks: ["4", "н", "3", "4"] },
  { name: "Новиков И.", marks: ["3", "4", "оп", "2"] },
  { name: "Сейтова М.", marks: ["5", "5", "4", "5"] },
];

const MARK_STYLE: Record<string, string> = {
  "5": "bg-grade-5-bg text-grade-5",
  "4": "bg-grade-4-bg text-grade-4",
  "3": "bg-grade-3-bg text-grade-3",
  "2": "bg-grade-2-bg text-grade-2",
  н: "text-absence",
  оп: "text-absence",
};

function JournalPreview() {
  return (
    <div aria-hidden className="max-w-xl rounded-2xl bg-card p-5 text-card-foreground shadow-[0_1px_2px_rgb(27_24_48/0.06)] ring-1 ring-sidebar-border">
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <p className="font-medium">Базы данных</p>
        <p className="text-sm text-muted-foreground">ИВТ-261</p>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_repeat(4,3.75rem)] text-sm">
        <span />
        {DAYS.map((day, i) => (
          <span
            key={day}
            className={`py-2 text-center text-xs tabular-nums text-muted-foreground ${i === TODAY ? "rounded-t-lg bg-accent font-medium text-foreground" : ""}`}
          >
            {i === TODAY ? "сегодня" : day}
          </span>
        ))}
        {ROWS.map((row, r) => (
          <div key={row.name} className="contents">
            <span className="flex h-11 items-center truncate border-t">{row.name}</span>
            {row.marks.map((mark, i) => (
              <span
                key={i}
                className={`flex h-11 items-center justify-center border-t ${i === TODAY ? "bg-accent" : ""} ${i === TODAY && r === ROWS.length - 1 ? "rounded-b-lg" : ""}`}
              >
                <span className={`grid h-7 min-w-7 place-items-center rounded-sm px-1 font-medium tabular-nums ${MARK_STYLE[mark]}`}>
                  {mark}
                </span>
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
