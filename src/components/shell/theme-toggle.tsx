"use client";

import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";

// Same key as THEME_SCRIPT in src/app/layout.tsx.
const THEME_STORAGE_KEY = "theme";

/**
 * Light theme is the default; dark is only an explicit choice. The choice lives in localStorage
 * and is applied before the first paint by the inline script in src/app/layout.tsx.
 * The icon is picked by CSS (`dark:`), so server and client render the same markup.
 */
export function ThemeToggle() {
  function toggle() {
    const dark = document.documentElement.classList.toggle("dark");
    try {
      localStorage.setItem(THEME_STORAGE_KEY, dark ? "dark" : "light");
    } catch {
      // Storage may be unavailable (private mode): the theme still switches for this page.
    }
  }

  return (
    <Button variant="ghost" size="icon" onClick={toggle} aria-label="Сменить тему" title="Сменить тему">
      <Moon aria-hidden className="dark:hidden" />
      <Sun aria-hidden className="hidden dark:block" />
    </Button>
  );
}
