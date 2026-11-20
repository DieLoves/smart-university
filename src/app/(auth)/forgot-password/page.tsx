import type { Metadata } from "next";
import { TaskStub } from "@/components/common/task-stub";

export const metadata: Metadata = { title: "Восстановление пароля" };

// Assignment F01 (docs/tasks/F01-register-forgot.md): the user builds this page.
export default function ForgotPasswordPage() {
  return <TaskStub id="F01" />;
}
