import { Suspense } from "react";
import { requireUser } from "@/server/auth/session";
import { AppSidebar, AppSidebarNav, AppSidebarNavSkeleton, Brand } from "@/components/shell/app-sidebar";
import { NotificationBell } from "@/components/notifications/bell";
import { ThemeToggle } from "@/components/shell/theme-toggle";
import { UserMenu, UserMenuSkeleton } from "@/components/shell/user-menu";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";

/**
 * Shell of every signed-in page: sidebar menu of the role + top bar.
 * The frame is static and prerendered; only the parts that need the session (menu, user menu)
 * read it, each behind its own <Suspense>, so the frame shows instantly on every navigation.
 * Access to the pages themselves is checked by the role layouts (admin/teacher/student).
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <SidebarProvider>
      <a
        href="#content"
        className="sr-only z-50 rounded-lg bg-primary px-3 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Перейти к содержимому
      </a>
      <AppSidebar>
        <Suspense fallback={<AppSidebarNavSkeleton />}>
          <SessionNav />
        </Suspense>
      </AppSidebar>
      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-10 flex h-14 print:hidden shrink-0 items-center gap-2 border-b bg-background/90 px-3 backdrop-blur-sm sm:px-4">
          <SidebarTrigger className="size-9" />
          <div className="md:hidden">
            <Brand />
          </div>
          <div className="ml-auto flex items-center gap-1">
            <Suspense fallback={null}>
              <NotificationBell />
            </Suspense>
            <ThemeToggle />
            <Suspense fallback={<UserMenuSkeleton />}>
              <SessionUserMenu />
            </Suspense>
          </div>
        </header>
        <div id="content" tabIndex={-1} className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 outline-none sm:px-6 lg:px-8">
          {children}
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}

async function SessionNav() {
  const user = await requireUser();
  return <AppSidebarNav role={user.role} />;
}

async function SessionUserMenu() {
  const user = await requireUser();
  return <UserMenu displayName={user.displayName} email={user.email} role={user.role} />;
}
