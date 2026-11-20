"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { RoleCode } from "@/server/db";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { navConfig, roleLabel, type NavItem } from "./nav-config";

/** Brand mark + wordmark; links to "/", which sends the user to their own dashboard. */
export function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2.5 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
      <span
        aria-hidden
        className="grid size-8 place-items-center rounded-lg bg-primary font-display text-[11px] font-semibold text-primary-foreground"
      >
        SU
      </span>
      <span className="font-display text-sm font-semibold tracking-tight">Smart University</span>
    </Link>
  );
}

/** Static frame of the sidebar; the role-dependent menu comes in as children. */
export function AppSidebar({ children }: { children: ReactNode }) {
  return (
    <Sidebar>
      <SidebarHeader className="h-14 justify-center px-4">
        <Brand />
      </SidebarHeader>
      <SidebarContent className="pt-2">{children}</SidebarContent>
    </Sidebar>
  );
}

// Overrides through tokens only: the active item is the solid accent of the design direction.
const ACTIVE =
  "h-9 focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar data-active:bg-sidebar-primary data-active:text-sidebar-primary-foreground data-active:hover:bg-sidebar-primary data-active:hover:text-sidebar-primary-foreground";

function isActive(pathname: string, href: string) {
  // A dashboard ("/admin") is active only on itself; a section also on its nested pages.
  return href.split("/").length === 2 ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

function TaskBadge({ id }: { id: string }) {
  return (
    <SidebarMenuBadge className="top-2! bg-highlight text-[11px] font-semibold text-highlight-foreground peer-data-active/menu-button:text-highlight-foreground">
      <span className="sr-only">задание </span>
      {id}
    </SidebarMenuBadge>
  );
}

export function AppSidebarNav({ role }: { role: RoleCode }) {
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  const items = navConfig[role];
  const ready = items.filter((item) => !item.soon);
  const soon = items.filter((item) => item.soon);

  return (
    <>
      <SidebarGroup>
        <SidebarGroupLabel>{roleLabel[role]}</SidebarGroupLabel>
        <SidebarGroupContent>
          <SidebarMenu>
            {ready.map((item) => {
              const active = isActive(pathname, item.href);
              return (
                <SidebarMenuItem key={item.href}>
                  <SidebarMenuButton
                    isActive={active}
                    className={item.taskId ? `${ACTIVE} pr-12` : ACTIVE}
                    render={
                      <Link
                        href={item.href}
                        aria-current={active ? "page" : undefined}
                        onClick={() => setOpenMobile(false)}
                      />
                    }
                  >
                    <item.icon aria-hidden />
                    <span>{item.label}</span>
                  </SidebarMenuButton>
                  {item.taskId ? <TaskBadge id={item.taskId} /> : null}
                </SidebarMenuItem>
              );
            })}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
      {soon.length > 0 ? <SoonGroup items={soon} /> : null}
    </>
  );
}

/** Sections of later waves: visible so the menu does not change shape, but not links yet. */
function SoonGroup({ items }: { items: NavItem[] }) {
  return (
    <SidebarGroup>
      <SidebarGroupLabel>Скоро появятся</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {items.map((item) => (
            <SidebarMenuItem key={item.href}>
              <div
                aria-disabled="true"
                className={`flex h-9 items-center gap-2 rounded-md px-2 text-sm text-sidebar-foreground/55 [&>svg]:size-4 [&>svg]:shrink-0 ${item.taskId ? "pr-12" : ""}`}
              >
                <item.icon aria-hidden />
                <span className="truncate">{item.label}</span>
              </div>
              {item.taskId ? <TaskBadge id={item.taskId} /> : null}
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

const SKELETON_WIDTHS = ["w-24", "w-32", "w-28", "w-36", "w-20"];

export function AppSidebarNavSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-1 p-2">
      <Skeleton className="mx-2 my-2 h-3 w-24" />
      {SKELETON_WIDTHS.map((width) => (
        <div key={width} className="flex h-9 items-center gap-2 px-2">
          <Skeleton className="size-4 rounded-md" />
          <Skeleton className={`h-4 ${width}`} />
        </div>
      ))}
    </div>
  );
}
