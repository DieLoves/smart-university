import type { Metadata } from "next";
import { Onest, Unbounded } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

// Onest — the interface; Unbounded — page titles and big numbers only (docs/specs/design-direction.md).
const onest = Onest({ variable: "--font-onest", subsets: ["latin", "cyrillic"] });
const unbounded = Unbounded({ variable: "--font-unbounded", subsets: ["latin", "cyrillic"] });

export const metadata: Metadata = {
  title: { default: "Smart University", template: "%s — Smart University" },
  description: "Учебный процесс университета: студенты, расписание, журнал, экзамены и отчёты.",
};

// Light is the default. A saved "dark" choice (ThemeToggle) is applied before the first paint, so
// the page never flashes light first. The server always renders light, hence suppressHydrationWarning.
const THEME_SCRIPT = `(function(){try{if(localStorage.getItem("theme")==="dark")document.documentElement.classList.add("dark")}catch(e){}})()`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ru" className={`${onest.variable} ${unbounded.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-full">
        {children}
        {/* Уведомления о результате действий (toast.success в FormDialog / ConfirmAction). Цвета — из
            токенов темы (см. components/ui/sonner.tsx), поэтому без richColors. */}
        <Toaster richColors={false} />
      </body>
    </html>
  );
}
