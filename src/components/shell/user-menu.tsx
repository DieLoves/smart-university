"use client";

import { useRef } from "react";
import Link from "next/link";
import { ChevronsUpDown, LogOut, UserRound } from "lucide-react";
import { logoutAction } from "@/server/auth/actions";
import type { RoleCode } from "@/server/db";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { roleLabel } from "./nav-config";

type UserMenuProps = { displayName: string; email: string; role: RoleCode };

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

export function UserMenu({ displayName, email, role }: UserMenuProps) {
  // The menu lives in a portal, so "Выйти" submits this form from the outside.
  const logoutForm = useRef<HTMLFormElement>(null);

  return (
    <>
      <form ref={logoutForm} action={logoutAction} hidden />
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button variant="ghost" className="h-10 gap-2.5 px-1.5 sm:pr-2.5" aria-label={`Меню пользователя: ${displayName}`} />
          }
        >
          <Avatar className="size-8">
            <AvatarFallback className="bg-secondary text-xs font-semibold text-primary">{initials(displayName)}</AvatarFallback>
          </Avatar>
          <span className="hidden max-w-48 flex-col items-start text-left leading-tight sm:flex">
            <span className="truncate text-sm font-medium">{displayName}</span>
            <span className="text-xs text-muted-foreground">{roleLabel[role]}</span>
          </span>
          <ChevronsUpDown aria-hidden className="hidden text-muted-foreground sm:block" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuGroup>
            <DropdownMenuLabel className="flex flex-col gap-0.5 px-2 py-1.5">
              <span className="truncate text-sm font-medium text-foreground">{displayName}</span>
              {/* Accounts without a student/teacher card show the e-mail as their name. */}
              {email !== displayName ? <span className="truncate font-normal">{email}</span> : null}
            </DropdownMenuLabel>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem render={<Link href="/profile" />}>
            <UserRound aria-hidden />
            Профиль
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => logoutForm.current?.requestSubmit()}>
            <LogOut aria-hidden />
            Выйти
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

export function UserMenuSkeleton() {
  return (
    <div className="flex items-center gap-2.5 px-1.5">
      <Skeleton className="size-8 rounded-full" />
      <Skeleton className="hidden h-4 w-28 sm:block" />
    </div>
  );
}
