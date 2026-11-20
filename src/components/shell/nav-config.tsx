import type { LucideIcon } from "lucide-react";
import {
  Award,
  Bell,
  BookOpen,
  CalendarDays,
  CalendarRange,
  ChartColumn,
  ClipboardCheck,
  DoorOpen,
  GraduationCap,
  History,
  LayoutDashboard,
  Link2,
  Network,
  NotebookPen,
  Presentation,
  ScrollText,
  UserCheck,
  Users,
} from "lucide-react";
import type { RoleCode } from "@/server/db";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** The section is a front-end assignment of the user (docs/tasks/F##-*.md). */
  taskId?: string;
  /** The section arrives in a later wave: shown in the menu, not clickable yet. */
  soon?: true;
};

/** Sidebar menu of each role. Future sections are already listed, so the menu does not jump later. */
export const navConfig: Record<RoleCode, NavItem[]> = {
  admin: [
    { href: "/admin", label: "Обзор", icon: LayoutDashboard },
    { href: "/admin/users", label: "Пользователи", icon: UserCheck, soon: true },
    { href: "/admin/students", label: "Студенты", icon: GraduationCap, soon: true },
    { href: "/admin/teachers", label: "Преподаватели", icon: Presentation, taskId: "F03", soon: true },
    { href: "/admin/structure", label: "Структура", icon: Network, taskId: "F04", soon: true },
    { href: "/admin/curricula", label: "Дисциплины и планы", icon: BookOpen, soon: true },
    { href: "/admin/assignments", label: "Назначения", icon: Link2, soon: true },
    { href: "/admin/classrooms", label: "Аудитории", icon: DoorOpen, soon: true },
    { href: "/admin/schedule", label: "Расписание", icon: CalendarRange, taskId: "F05", soon: true },
    { href: "/admin/reports", label: "Отчёты", icon: ChartColumn, taskId: "F08", soon: true },
    { href: "/admin/audit", label: "Журнал входов и действий", icon: ScrollText, soon: true },
    { href: "/admin/notifications", label: "Рассылка уведомлений", icon: Bell, soon: true },
  ],
  teacher: [
    { href: "/teacher", label: "Обзор", icon: LayoutDashboard },
    { href: "/teacher/schedule", label: "Моё расписание", icon: CalendarDays, soon: true },
    { href: "/teacher/courses", label: "Курсы и студенты", icon: Users, soon: true },
    { href: "/teacher/gradebook", label: "Журнал", icon: NotebookPen, soon: true },
    { href: "/teacher/exams", label: "Тесты и экзамены", icon: ClipboardCheck, soon: true },
    { href: "/teacher/notifications", label: "Уведомления", icon: Bell, soon: true },
  ],
  student: [
    { href: "/student", label: "Кабинет", icon: LayoutDashboard, taskId: "F06" },
    { href: "/student/schedule", label: "Расписание", icon: CalendarDays, soon: true },
    { href: "/student/grades", label: "Оценки и посещаемость", icon: Award, soon: true },
    { href: "/student/exams", label: "Экзамены", icon: ClipboardCheck, soon: true },
    { href: "/student/attempts", label: "История попыток", icon: History, taskId: "F07", soon: true },
    { href: "/student/notifications", label: "Уведомления", icon: Bell, soon: true },
  ],
};

export const roleLabel: Record<RoleCode, string> = {
  admin: "Администратор",
  teacher: "Преподаватель",
  student: "Студент",
};
