import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { OnboardingForm } from "@/components/onboarding-form";
import { getCurrentUser, listOrganisations } from "@/lib/auth";

export const metadata: Metadata = { title: "Set up your workspace" };
export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const orgs = await listOrganisations(user.id);
  if (orgs.length > 0) redirect("/app");

  return (
    <div className="flex min-h-screen items-center justify-center px-5">
      <div className="card w-full max-w-md p-6 sm:p-8">
        <p className="label mb-2">Step 1 of 2</p>
        <h1 className="text-xl font-semibold tracking-tight text-mist-100">Set up your intelligence workspace</h1>
        <p className="mt-1.5 mb-6 text-sm text-mist-500">
          Hi {user.name.split(" ")[0]} — name your workspace and first project. Next, connect a community source.
        </p>
        <OnboardingForm defaultName={`${user.name.split(" ")[0]}'s workspace`} />
      </div>
    </div>
  );
}
