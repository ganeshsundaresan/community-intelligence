import type { Metadata } from "next";
import { AuthForm } from "@/components/auth-form";

export const metadata: Metadata = { title: "Create a workspace" };

export default function SignupPage() {
  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight text-mist-100">Create your workspace</h1>
      <p className="mt-1.5 mb-6 text-sm text-mist-500">
        Start with a free workspace. Connect a source or explore the labelled demo data.
      </p>
      <AuthForm mode="signup" />
      <p className="mt-5 text-center text-[11px] leading-relaxed text-mist-600">
        By creating an account you agree to use only authorised sources and to comply with each platform&apos;s terms.
      </p>
    </div>
  );
}
