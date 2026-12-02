import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { aiEngineName } from "@/lib/ai";
import { getWorkspace } from "@/lib/auth";
import { unreadNotificationCount } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const workspace = await getWorkspace();
  if (!workspace.project) redirect("/onboarding");
  const unread = await unreadNotificationCount(workspace.organisation.id);

  return (
    <AppShell
      user={{ name: workspace.user.name, email: workspace.user.email }}
      organisation={{
        id: workspace.organisation.id,
        name: workspace.organisation.name,
        role: workspace.organisation.role,
      }}
      organisations={workspace.organisations.map((o) => ({ id: o.id, name: o.name }))}
      projects={workspace.projects}
      projectId={workspace.project.id}
      unread={unread}
      aiEngine={aiEngineName()}
    >
      {children}
    </AppShell>
  );
}
