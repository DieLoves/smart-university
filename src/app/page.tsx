import { Suspense } from "react";
import { redirect } from "next/navigation";
import { dashboardPath, getCurrentUser } from "@/server/auth/session";

/** "/" has no page of its own: it sends the user to their dashboard, or to the login form. */
export default function HomePage() {
  // The session is request data, so with Cache Components it is read inside <Suspense>.
  return (
    <Suspense>
      <RedirectByRole />
    </Suspense>
  );
}

async function RedirectByRole(): Promise<null> {
  const user = await getCurrentUser();
  redirect(user ? dashboardPath(user.role) : "/login");
}
