import "server-only";
import type { z } from "zod";
import { roleAction, type RoleActionOptions } from "@/server/role-action";

/* Действие администратора: roleAction("admin", …). Описание общего пути и пример — в role-action.ts. */
export function adminAction<S extends z.ZodType>(opts: RoleActionOptions<S>) {
  return roleAction("admin", opts);
}
