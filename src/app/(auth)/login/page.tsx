import type { Metadata } from "next";
import { AuthForm } from "@/components/auth-form";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight text-mist-100">Welcome back</h1>
      <p className="mt-1.5 mb-6 text-sm text-mist-500">Sign in to your intelligence workspace.</p>
      <AuthForm mode="login" />
    </div>
  );
}
