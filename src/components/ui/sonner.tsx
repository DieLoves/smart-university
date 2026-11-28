"use client"

import { useSyncExternalStore } from "react"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from "lucide-react"

// Тема проекта — класс dark на <html> (layout.tsx, ThemeToggle), next-themes здесь нет.
// Следим за этим классом, чтобы тосты переключались вместе со страницей.
function subscribeToTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
  return () => observer.disconnect()
}

const currentTheme = (): ToasterProps["theme"] =>
  document.documentElement.classList.contains("dark") ? "dark" : "light"

const Toaster = ({ ...props }: ToasterProps) => {
  // На сервере темы не знаем: светлая по умолчанию, как и в layout.tsx.
  const theme = useSyncExternalStore<ToasterProps["theme"]>(subscribeToTheme, currentTheme, () => "light")

  return (
    <Sonner
      theme={theme}
      className="toaster group"
      icons={{
        success: (
          <CircleCheckIcon className="size-4" />
        ),
        info: (
          <InfoIcon className="size-4" />
        ),
        warning: (
          <TriangleAlertIcon className="size-4" />
        ),
        error: (
          <OctagonXIcon className="size-4" />
        ),
        loading: (
          <Loader2Icon className="size-4 animate-spin" />
        ),
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      // Подписи для экранного диктора — по-русски (по умолчанию в sonner английские).
      containerAriaLabel="Уведомления"
      toastOptions={{
        closeButtonAriaLabel: "Закрыть уведомление",
        classNames: {
          toast: "cn-toast",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
