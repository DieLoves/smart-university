"use client";

import { ErrorView } from "@/components/common/error-view";
import "./globals.css";

// Ошибка в самом корневом layout: он заменяется целиком, поэтому нужны свои <html> и <body>.
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="ru" className="h-full antialiased">
      <body className="min-h-full bg-background text-foreground">
        <ErrorView error={error} retry={retry} />
      </body>
    </html>
  );
}
